// Installs the pinned engines (and, for developing this repo, opa and gator) into .tools/bin:
//
//   npm run tools              every tool
//   npm run tools -- --skip helm
//
// Uses `deploy-lint tools install` from the built package, so the versions and checksums live in one place
// (packages/deploy-lint/src/install.ts). Builds the package first when needed.
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const cli = path.join(root, "packages", "deploy-lint", "dist", "bin.js");
if (!existsSync(cli))
  execFileSync("npm", ["run", "build", "-w", "deploy-lint"], { cwd: root, stdio: "inherit" });
execFileSync(
  process.execPath,
  [
    cli,
    "tools",
    "install",
    "--dev",
    "--dir",
    path.join(root, ".tools", "bin"),
    ...process.argv.slice(2),
  ],
  { cwd: root, stdio: "inherit" },
);
