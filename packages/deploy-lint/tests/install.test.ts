import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  installTools,
  isInstalled,
  selectTools,
  sha256,
  TOOLS,
  type ToolRelease,
} from "../src/install.js";
import { fakeRunner } from "./helpers.js";

const content = "#!/bin/sh\necho fake\n";
const hash = createHash("sha256").update(content).digest("hex");

/** A runner whose curl writes `content` (and checksum files with `sum`) and whose tar does nothing. */
function downloader(sum = hash) {
  return fakeRunner((call) => {
    if (call.command === "curl") {
      const out = call.args[call.args.indexOf("-o") + 1]!;
      writeFileSync(out, out.endsWith(".sha256") ? `${sum}  file.tar.gz\n` : content);
      return {};
    }
    if (call.command === "tar") {
      const dir = call.args[call.args.indexOf("-C") + 1]!;
      writeFileSync(path.join(dir, call.args.at(-1)!), content);
      return {};
    }
    return { code: 1, stderr: "unexpected" };
  });
}

const fake = (over: Partial<ToolRelease>): ToolRelease => ({
  name: "fake",
  version: "1.0.0",
  url: "https://example.invalid/fake",
  sha256: hash,
  ...over,
});

describe("selectTools", () => {
  it("installs the user tools by default and dev tools on request", () => {
    expect(selectTools({}).map((t) => t.name)).toEqual([
      "hadolint",
      "conftest",
      "kube-linter",
      "kustomize",
      "helm",
    ]);
    expect(selectTools({ dev: true })).toHaveLength(TOOLS.length);
    expect(selectTools({ only: ["opa"], skip: [] }).map((t) => t.name)).toEqual(["opa"]);
    expect(selectTools({ skip: ["helm"] }).map((t) => t.name)).not.toContain("helm");
    expect(() => selectTools({ skip: ["vim"] })).toThrow('unknown tool "vim"');
  });
});

describe("installTools", () => {
  it("downloads, verifies and installs bare binaries and archives", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "deploy-lint-install-"));
    const { runner } = downloader();
    const lines: string[] = [];
    const installed = await installTools({
      dir,
      runner,
      platform: "linux",
      arch: "x64",
      log: (l) => lines.push(l),
      tools: [
        fake({ name: "bare" }),
        fake({ name: "packed", url: "https://example.invalid/packed.tar.gz", member: "packed" }),
        fake({
          name: "published",
          sha256: "published",
          checksumUrl: "https://example.invalid/sum",
        }),
      ],
    });
    expect(installed.map((f) => path.basename(f))).toEqual(["bare", "packed", "published"]);
    expect(readFileSync(path.join(dir, "packed"), "utf8")).toBe(content);
    expect(isInstalled(dir, "bare")).toBe(true);
    expect(lines[0]).toContain("✓ bare 1.0.0");
  });

  it("refuses a download whose hash does not match", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "deploy-lint-install-"));
    const { runner } = downloader("0".repeat(64));
    await expect(
      installTools({
        dir,
        runner,
        platform: "linux",
        arch: "x64",
        tools: [fake({ sha256: "published", checksumUrl: "x" })],
      }),
    ).rejects.toThrow("SHA-256 mismatch");
    expect(existsSync(path.join(dir, "fake"))).toBe(false);
  });

  it("reports failed downloads and extractions", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "deploy-lint-install-"));
    const curlFails = fakeRunner(() => ({ code: 22, stderr: "404" })).runner;
    await expect(
      installTools({ dir, runner: curlFails, platform: "linux", arch: "x64", tools: [fake({})] }),
    ).rejects.toThrow("download failed");
    const tarFails = fakeRunner((call) => {
      if (call.command === "curl") writeFileSync(call.args[call.args.indexOf("-o") + 1]!, content);
      return call.command === "tar" ? { code: 2, stderr: "not in archive" } : {};
    }).runner;
    await expect(
      installTools({
        dir,
        runner: tarFails,
        platform: "linux",
        arch: "x64",
        tools: [fake({ member: "x" })],
      }),
    ).rejects.toThrow("cannot extract x");
  });

  it("points other platforms to their package manager", async () => {
    await expect(
      installTools({ dir: "/tmp/x", platform: "darwin", arch: "arm64" }),
    ).rejects.toThrow("brew install");
  });

  it("hashes files", async () => {
    const file = path.join(mkdtempSync(path.join(tmpdir(), "deploy-lint-install-")), "f");
    writeFileSync(file, content);
    await expect(sha256(file)).resolves.toBe(hash);
  });
});
