import { writeFileSync } from "node:fs";
import path from "node:path";
import type { Finding } from "../findings.js";
import { policiesDir } from "../paths.js";
import { runTool, ToolFailedError, type Runner } from "../tools.js";

export interface ConftestInput {
  /** Files to test, with the name to report them under. */
  files: { file: string; source: string }[];
  parser: "yaml" | "dockerfile";
  settings: Record<string, unknown>;
  /** Extra policy directories (conftest.policies in deploy-lint.yaml). */
  extraPolicies: string[];
  workDir: string;
}

interface ConftestResult {
  filename: string;
  failures?: { msg: string; metadata?: { rule?: string } }[];
  warnings?: { msg: string; metadata?: { rule?: string } }[];
}

/** The settings, as the data document the policies read (`data.lib.deploylint_settings`). */
export function writeSettings(settings: Record<string, unknown>, workDir: string): string {
  const file = path.join(workDir, "deploy-lint-settings.json");
  writeFileSync(file, JSON.stringify({ lib: { deploylint_settings: settings } }));
  return file;
}

export async function runConftest(input: ConftestInput, runner: Runner): Promise<Finding[]> {
  if (input.files.length === 0) return [];
  const args = [
    "test",
    "--no-color",
    "--output",
    "json",
    "--parser",
    input.parser,
    "--namespace",
    "deploylint",
    "--policy",
    policiesDir,
    ...input.extraPolicies.flatMap((dir) => ["--policy", dir]),
    "--data",
    writeSettings(input.settings, input.workDir),
    ...input.files.map((f) => f.file),
  ];
  const result = await runTool(runner, "conftest", args);
  let parsed: ConftestResult[];
  try {
    parsed = JSON.parse(result.stdout) as ConftestResult[];
  } catch {
    throw new ToolFailedError("conftest", result, "test");
  }
  if (result.code !== 0 && result.code !== 1) throw new ToolFailedError("conftest", result, "test");
  const sources = new Map(input.files.map((f) => [path.resolve(f.file), f.source]));
  return parsed.flatMap((entry) => {
    const source = sources.get(path.resolve(entry.filename)) ?? entry.filename;
    const toFinding =
      (severity: Finding["severity"]) =>
      (r: { msg: string; metadata?: { rule?: string } }): Finding => ({
        engine: "conftest",
        severity,
        rule: r.metadata?.rule ?? "policy",
        message: r.msg,
        source,
      });
    return [
      ...(entry.failures ?? []).map(toFinding("error")),
      ...(entry.warnings ?? []).map(toFinding("warning")),
    ];
  });
}
