// Runs an engine binary for the repo's own scripts and Nx targets:
//
//   node scripts/tool.mjs <tool> [args...]     e.g. node scripts/tool.mjs opa test policies
//   node scripts/tool.mjs --versions           the versions on PATH (an Nx cache input)
//
// Prefers .tools/bin (installed by `npm run tools`), then PATH, so every developer and CI job runs the pinned
// versions when they are installed.
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const bin = path.join(root, ".tools", "bin");
const env = { ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH ?? ""}` };
const [tool, ...args] = process.argv.slice(2);

if (tool === "--versions") {
  const version = (name, flag) => {
    try {
      return execFileSync(name, [flag], {
        env,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
      }).split("\n")[0];
    } catch {
      return "missing";
    }
  };
  console.log(
    [
      ["opa", "version"],
      ["conftest", "--version"],
      ["hadolint", "--version"],
      ["kube-linter", "version"],
      ["kustomize", "version"],
      ["helm", "version"],
      ["gator", "--version"],
    ]
      .map(([name, flag]) => `${name}: ${version(name, flag)}`)
      .join("\n"),
  );
  process.exit(0);
}

if (!tool) {
  console.error("Usage: node scripts/tool.mjs <tool> [args...]");
  process.exit(2);
}
const result = spawnSync(tool, args, { env, stdio: "inherit" });
if (result.error) {
  const hint = existsSync(bin)
    ? ""
    : " Run `npm run tools` at the repo root to install the pinned engines.";
  console.error(`${tool}: ${result.error.message}.${hint}`);
  process.exit(127);
}
process.exit(result.status ?? 1);
