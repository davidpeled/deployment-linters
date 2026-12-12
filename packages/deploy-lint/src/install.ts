import { createHash } from "node:crypto";
import {
  chmodSync,
  copyFileSync,
  createReadStream,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { run, type Runner } from "./tools.js";

/**
 * Engine versions this release is tested with. `deploy-lint tools install` downloads them from their GitHub
 * releases (Helm from get.helm.sh) and checks each file's SHA-256 before installing it. Hashes are pinned for
 * linux-x64, the platform of CI runners and containers; on other platforms install the same versions with
 * your package manager (see the README).
 */
export interface ToolRelease {
  name: string;
  version: string;
  url: string;
  /** Pinned SHA-256 of the download, or "published" to check against the release's own checksum file. */
  sha256: string;
  /** URL of the published checksum file, when sha256 is "published". */
  checksumUrl?: string;
  /** Path of the binary inside a .tar.gz, or undefined for a bare binary. */
  member?: string;
  /** Only needed to develop deploy-lint itself (`--dev`). */
  dev?: boolean;
}

const gh = (repo: string, tag: string, asset: string): string =>
  `https://github.com/${repo}/releases/download/${tag}/${asset}`;

export const TOOLS: readonly ToolRelease[] = [
  {
    name: "hadolint",
    version: "2.16.1",
    url: gh("hadolint/hadolint", "v2.16.1", "hadolint-linux-x86_64"),
    sha256: "a61d39d96e6567f80066a978f37374116392ebae7024f1e09130eb1c96402244",
  },
  {
    name: "conftest",
    version: "0.71.1",
    url: gh("open-policy-agent/conftest", "v0.71.1", "conftest_0.71.1_Linux_x86_64.tar.gz"),
    sha256: "c3f6b2a753bd56e377a1e51a95ae3e057f926f2e9139f7d5b5dfbbaf810f7985",
    member: "conftest",
  },
  {
    name: "kube-linter",
    version: "0.8.3",
    url: gh("stackrox/kube-linter", "v0.8.3", "kube-linter-linux.tar.gz"),
    sha256: "1a6d8419b11971372971fdbc22682b684ebfb7cf1c39591662d1b6ca736c41df",
    member: "kube-linter",
  },
  {
    name: "kustomize",
    version: "5.8.3",
    url: gh(
      "kubernetes-sigs/kustomize",
      "kustomize%2Fv5.8.3",
      "kustomize_v5.8.3_linux_amd64.tar.gz",
    ),
    sha256: "cb9e31198d3f63b44848bd0afc4c8efc56e6cfef9c93a4a39a211940e6decd61",
    member: "kustomize",
  },
  {
    name: "helm",
    version: "4.3.3",
    url: "https://get.helm.sh/helm-v4.3.3-linux-amd64.tar.gz",
    sha256: "published",
    checksumUrl: "https://get.helm.sh/helm-v4.3.3-linux-amd64.tar.gz.sha256sum",
    member: "linux-amd64/helm",
  },
  {
    name: "opa",
    version: "1.23.2",
    url: gh("open-policy-agent/opa", "v1.23.2", "opa_linux_amd64_static"),
    sha256: "287fd4055e516c612d6beaf04d29413cdea2c3bcbac57d8e0b385f83ec025c5b",
    dev: true,
  },
  {
    name: "gator",
    version: "3.24.0",
    url: gh("open-policy-agent/gatekeeper", "v3.24.0", "gator-v3.24.0-linux-amd64.tar.gz"),
    sha256: "64d7400649d2d48bcd31943ac9d050cdefd83eb128dadbe76e9595e9eada18f9",
    member: "gator",
    dev: true,
  },
];

export interface InstallOptions {
  dir: string;
  /** Names to install; default every non-dev tool (plus dev tools with `dev`). */
  only?: string[];
  skip?: string[];
  dev?: boolean;
  platform?: string;
  arch?: string;
  runner?: Runner;
  log?: (line: string) => void;
  /** The release table (tests replace it). */
  tools?: readonly ToolRelease[];
}

export function sha256(file: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = createHash("sha256");
    createReadStream(file)
      .on("data", (chunk) => hash.update(chunk))
      .on("error", reject)
      .on("end", () => resolve(hash.digest("hex")));
  });
}

export function selectTools(
  options: Pick<InstallOptions, "only" | "skip" | "dev" | "tools">,
): ToolRelease[] {
  const tools = options.tools ?? TOOLS;
  const known = new Set(tools.map((t) => t.name));
  for (const name of [...(options.only ?? []), ...(options.skip ?? [])]) {
    if (!known.has(name))
      throw new Error(`unknown tool "${name}" (expected ${[...known].join(", ")})`);
  }
  return tools
    .filter((tool) => (options.only ? options.only.includes(tool.name) : options.dev || !tool.dev))
    .filter((tool) => !(options.skip ?? []).includes(tool.name));
}

async function curl(runner: Runner, url: string, out: string): Promise<void> {
  const result = await runner("curl", ["-fsSL", "--retry", "3", "-o", out, url]);
  if (result.code !== 0) throw new Error(`download failed: ${url}\n${result.stderr.trim()}`);
}

/** Downloads, verifies and installs the selected tools into `dir`. Returns the installed paths. */
export async function installTools(options: InstallOptions): Promise<string[]> {
  const platform = options.platform ?? process.platform;
  const arch = options.arch ?? process.arch;
  if (platform !== "linux" || arch !== "x64") {
    throw new Error(
      `deploy-lint tools install supports linux-x64 (CI runners, containers); this is ${platform}-${arch}. ` +
        "Install the same versions with your package manager, e.g. `brew install hadolint conftest kube-linter kustomize helm` " +
        "(versions: `deploy-lint tools list`).",
    );
  }
  const runner = options.runner ?? run;
  const log = options.log ?? (() => {});
  mkdirSync(options.dir, { recursive: true });
  const work = mkdtempSync(path.join(tmpdir(), "deploy-lint-tools-"));
  const installed: string[] = [];
  try {
    for (const tool of selectTools(options)) {
      const download = path.join(work, path.basename(new URL(tool.url).pathname));
      await curl(runner, tool.url, download);
      let expected = tool.sha256;
      if (expected === "published" && tool.checksumUrl) {
        const sumFile = `${download}.sha256`;
        await curl(runner, tool.checksumUrl, sumFile);
        expected = readFileSync(sumFile, "utf8").trim().split(/\s+/)[0] ?? "";
      }
      const actual = await sha256(download);
      if (actual !== expected) {
        throw new Error(
          `${tool.name} ${tool.version}: SHA-256 mismatch (expected ${expected}, got ${actual})`,
        );
      }
      const target = path.join(options.dir, tool.name);
      if (tool.member) {
        const result = await runner("tar", ["-xzf", download, "-C", work, tool.member]);
        if (result.code !== 0)
          throw new Error(`${tool.name}: cannot extract ${tool.member}\n${result.stderr}`);
        copyFileSync(path.join(work, tool.member), target);
      } else {
        copyFileSync(download, target);
      }
      chmodSync(target, 0o755);
      installed.push(target);
      log(`✓ ${tool.name} ${tool.version} -> ${target}`);
    }
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
  return installed;
}

export const isInstalled = (dir: string, name: string): boolean => existsSync(path.join(dir, name));
