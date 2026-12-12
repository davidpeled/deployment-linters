import type { HadolintLevel } from "../config.js";
import { covers, dockerfileExceptions } from "../exceptions.js";
import type { Finding } from "../findings.js";
import { readText } from "../files.js";
import { runTool, ToolFailedError, type Runner } from "../tools.js";

interface HadolintResult {
  code: string;
  level: HadolintLevel | "ignore";
  line: number;
  message: string;
  file: string;
}

const RANK: Record<string, number> = { error: 0, warning: 1, info: 2, style: 3, ignore: 4 };

export interface HadolintInput {
  file: string;
  source: string;
  config: string;
  failureThreshold: HadolintLevel;
  exceptionAnnotation: string;
  now: Date;
}

/**
 * Runs hadolint on one Dockerfile. `# hadolint ignore=` pragmas are turned off (they never expire); the
 * file's deploy-lint exception comments cover hadolint codes instead. Findings at or above the failure
 * threshold are errors, the rest are dropped.
 */
export async function runHadolint(input: HadolintInput, runner: Runner): Promise<Finding[]> {
  const args = [
    "--no-color",
    "--format",
    "json",
    "--disable-ignore-pragma",
    "--config",
    input.config,
    input.file,
  ];
  const result = await runTool(runner, "hadolint", args);
  let parsed: HadolintResult[];
  try {
    parsed = JSON.parse(result.stdout || "[]") as HadolintResult[];
  } catch {
    throw new ToolFailedError("hadolint", result, input.source);
  }
  const exceptions = dockerfileExceptions(readText(input.file), input.exceptionAnnotation);
  const threshold = RANK[input.failureThreshold] ?? 1;
  return parsed
    .filter((r) => (RANK[r.level] ?? 4) <= threshold)
    .filter((r) => !covers(exceptions, r.code, undefined, input.now))
    .map((r) => ({
      engine: "hadolint",
      severity: "error",
      rule: r.code,
      message: `${r.code}: ${r.message}`,
      source: input.source,
      line: r.line,
    }));
}
