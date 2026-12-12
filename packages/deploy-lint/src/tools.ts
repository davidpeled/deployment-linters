import { execFile } from "node:child_process";

export interface RunResult {
  code: number;
  stdout: string;
  stderr: string;
}

export interface RunOptions {
  cwd?: string;
  input?: string;
}

/** Runs a program without a shell. Resolves with its exit code; rejects only when it cannot start. */
export type Runner = (
  command: string,
  args: readonly string[],
  options?: RunOptions,
) => Promise<RunResult>;

export type Tool = "hadolint" | "conftest" | "kube-linter" | "helm" | "kustomize" | "kubectl";

export class ToolMissingError extends Error {
  constructor(readonly tool: Tool) {
    super(
      `${tool} is not installed (or not on PATH). Install it with \`deploy-lint tools install\`, set ` +
        `${toolEnv(tool)} to its path, or turn its engine off in deploy-lint.yaml.`,
    );
  }
}

export class ToolFailedError extends Error {
  constructor(
    readonly tool: Tool,
    readonly result: RunResult,
    what: string,
  ) {
    super(
      `${tool} ${what} failed (exit ${result.code}):\n${(result.stderr || result.stdout).trim()}`,
    );
  }
}

/** DEPLOY_LINT_HADOLINT, DEPLOY_LINT_KUBE_LINTER ... */
export const toolEnv = (tool: Tool): string =>
  `DEPLOY_LINT_${tool.toUpperCase().replace(/-/g, "_")}`;

/** The command for `tool`: its environment variable when set, else its name on PATH. */
export const toolCommand = (tool: Tool, env: NodeJS.ProcessEnv = process.env): string =>
  env[toolEnv(tool)] || tool;

export const run: Runner = (command, args, options = {}) =>
  new Promise((resolve, reject) => {
    const child = execFile(
      command,
      [...args],
      { cwd: options.cwd, maxBuffer: 256 * 1024 * 1024, encoding: "utf8" },
      (error, stdout, stderr) => {
        if (error && typeof error.code === "string") {
          const failure: Error = error;
          reject(failure);
          return;
        }
        resolve({ code: error ? Number(error.code ?? 1) : 0, stdout, stderr });
      },
    );
    if (options.input !== undefined) child.stdin?.end(options.input);
  });

/** Runs `tool`, turning "not found" into a ToolMissingError. */
export async function runTool(
  runner: Runner,
  tool: Tool,
  args: readonly string[],
  options?: RunOptions,
): Promise<RunResult> {
  try {
    return await runner(toolCommand(tool), args, options);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") throw new ToolMissingError(tool);
    throw error;
  }
}
