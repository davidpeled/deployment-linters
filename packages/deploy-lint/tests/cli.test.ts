import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { cli, type Io } from "../src/cli.js";
import { policiesDir } from "../src/paths.js";
import type { Runner } from "../src/tools.js";
import { enoent, fakeRunner } from "./helpers.js";

function io(cwd: string, runner: Runner = fakeRunner(() => ({})).runner) {
  const out: string[] = [];
  const err: string[] = [];
  const value: Io = { out: (t) => out.push(t), err: (t) => err.push(t), cwd, runner };
  return { io: value, out, err };
}

function project(config: string): string {
  const dir = mkdtempSync(path.join(tmpdir(), "deploy-lint-cli-"));
  writeFileSync(path.join(dir, "deploy-lint.yaml"), config);
  writeFileSync(path.join(dir, "app.yaml"), "kind: Service\nmetadata: {name: s}\n");
  return dir;
}

const conftestFailing = fakeRunner((call) =>
  call.command === "conftest"
    ? {
        code: 1,
        stdout: JSON.stringify([
          {
            filename: "x",
            failures: [{ msg: "image-digest: bad", metadata: { rule: "image-digest" } }],
          },
        ]),
      }
    : { stdout: '{"Reports":[]}' },
).runner;

describe("deploy-lint", () => {
  it("prints help and the version", async () => {
    const help = io("/");
    expect(await cli(["--help"], help.io)).toBe(0);
    expect(help.out[0]).toContain("Usage:");
    const none = io("/");
    expect(await cli([], none.io)).toBe(2);
    const version = io("/");
    expect(await cli(["--version"], version.io)).toBe(0);
    expect(version.out[0]).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it("check exits 1 on findings and 0 when clean", async () => {
    const dir = project(
      "manifests: [{name: app, files: [app.yaml]}]\nengines: {hadolint: false}\n",
    );
    const failing = io(dir, conftestFailing);
    expect(await cli(["check"], failing.io)).toBe(1);
    expect(failing.out[0]).toContain("image-digest: bad");
    const clean = io(
      dir,
      fakeRunner((c) =>
        c.command === "conftest" ? { stdout: "[]" } : { stdout: '{"Reports":[]}' },
      ).runner,
    );
    expect(await cli(["check", "--format", "json"], clean.io)).toBe(0);
    expect(JSON.parse(clean.out[0]!)).toMatchObject({ findings: [], targets: ["app"] });
  });

  it("check reports usage, configuration and tool errors with exit 2", async () => {
    const dir = project("manifests: [{name: app, files: [app.yaml]}]\n");
    const badFormat = io(dir);
    expect(await cli(["check", "--format", "xml"], badFormat.io)).toBe(2);
    expect(badFormat.err[0]).toContain("--format must be one of");
    const missing = io(dir);
    expect(await cli(["check", "--config", "nope.yaml"], missing.io)).toBe(2);
    const noTool = io(dir, fakeRunner(() => enoent()).runner);
    expect(await cli(["check"], noTool.io)).toBe(2);
    expect(noTool.err[0]).toContain("conftest is not installed");
    const unknownFlag = io(dir);
    expect(await cli(["check", "--bogus"], unknownFlag.io)).toBe(2);
    const unknownCommand = io(dir);
    expect(await cli(["lint"], unknownCommand.io)).toBe(2);
  });

  it("rethrows unexpected errors", async () => {
    const dir = project("manifests: [{name: app, files: [app.yaml]}]\n");
    const boom = io(dir, fakeRunner(() => new Error("boom")).runner);
    await expect(cli(["check"], boom.io)).rejects.toThrow("boom");
  });

  it("render prints every target or one", async () => {
    const dir = project(
      "manifests: [{name: app, files: [app.yaml]}, {name: other, files: [app.yaml]}]\n",
    );
    const all = io(dir);
    expect(await cli(["render"], all.io)).toBe(0);
    expect(all.out).toHaveLength(2);
    expect(all.out[0]).toContain("# deploy-lint target: app (app.yaml)\nkind: Service");
    const one = io(dir);
    expect(await cli(["render", "--target", "other"], one.io)).toBe(0);
    expect(one.out).toHaveLength(1);
    const missing = io(dir);
    expect(await cli(["render", "--target", "nope"], missing.io)).toBe(2);
    expect(missing.err[0]).toContain('no target named "nope" (targets: app, other)');
    const empty = io(project(""));
    expect(await cli(["render"], empty.io)).toBe(2);
  });

  it("gatekeeper writes templates and constraints with the config's settings", async () => {
    const dir = project("settings: {requiredLimits: [memory]}\n");
    const run = io(dir);
    expect(await cli(["gatekeeper", "--out", "gk", "--enforcement-action", "warn"], run.io)).toBe(
      0,
    );
    expect(run.out[0]).toContain("kubectl apply -k gk/templates");
    const constraint = readFileSync(
      path.join(dir, "gk", "constraints", "resource-limits.yaml"),
      "utf8",
    );
    expect(constraint).toContain("enforcementAction: warn");
    expect(constraint).toContain("- memory");
    expect(await cli(["gatekeeper"], io(dir).io)).toBe(2);
    expect(
      await cli(["gatekeeper", "--out", "x", "--enforcement-action", "audit"], io(dir).io),
    ).toBe(2);
    const noConfig = mkdtempSync(path.join(tmpdir(), "deploy-lint-cli-"));
    expect(await cli(["gatekeeper", "--out", "."], io(noConfig).io)).toBe(0);
    expect(existsSync(path.join(noConfig, "templates", "image-digest.yaml"))).toBe(true);
    const badConfig = project("nope: 1\n");
    expect(await cli(["gatekeeper", "--out", "."], io(badConfig).io)).toBe(2);
  });

  it("rules, policies and tools list print what they know", async () => {
    const rules = io("/");
    expect(await cli(["rules"], rules.io)).toBe(0);
    expect(rules.out[0]).toContain("image-digest");
    const policies = io("/");
    expect(await cli(["policies"], policies.io)).toBe(0);
    expect(policies.out[0]).toBe(policiesDir);
    const tools = io("/");
    expect(await cli(["tools", "list"], tools.io)).toBe(0);
    expect(tools.out[0]).toContain("hadolint 2.16.1");
    expect(tools.out[0]).toContain("opa 1.23.2 (dev)");
    expect(await cli(["tools"], io("/").io)).toBe(2);
  });

  it("tools install passes its options through", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "deploy-lint-cli-"));
    const run = io(dir);
    // Unknown tool names are rejected before anything is downloaded.
    await expect(cli(["tools", "install", "--only", "nope"], run.io)).rejects.toThrow(
      'unknown tool "nope"',
    );
  });
});
