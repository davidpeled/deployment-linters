import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import type { RunResult, Runner } from "../src/tools.js";

export const repoRoot = fileURLToPath(new URL("../../../", import.meta.url));
export const examplesDir = fileURLToPath(new URL("../../../examples/", import.meta.url));
export const packageDir = fileURLToPath(new URL("../", import.meta.url));

/** Whether a tool is on the PATH (after tests/setup.ts). The integration tests need them: `npm run tools`. */
export function requireTool(name: string): void {
  try {
    execFileSync(name, ["--help"], { stdio: "ignore" });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT")
      throw new Error(`${name} is not installed. Run \`npm run tools\` at the repo root first.`, {
        cause: error,
      });
  }
}

export interface Call {
  command: string;
  args: readonly string[];
}

/** A Runner that records calls and answers from `respond`. */
export function fakeRunner(respond: (call: Call) => Partial<RunResult> | Error): {
  runner: Runner;
  calls: Call[];
} {
  const calls: Call[] = [];
  const runner: Runner = (command, args) => {
    const call = { command, args };
    calls.push(call);
    const answer = respond(call);
    if (answer instanceof Error) return Promise.reject(answer);
    return Promise.resolve({ code: 0, stdout: "", stderr: "", ...answer });
  };
  return { runner, calls };
}

export const enoent = (): Error => Object.assign(new Error("spawn ENOENT"), { code: "ENOENT" });
