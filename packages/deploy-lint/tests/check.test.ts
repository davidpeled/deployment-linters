import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { check, fileNameFor } from "../src/check.js";
import { parseConfig } from "../src/config.js";
import { bundledConfig } from "../src/paths.js";
import { fakeRunner } from "./helpers.js";

function project(): string {
  const dir = mkdtempSync(path.join(tmpdir(), "deploy-lint-check-"));
  writeFileSync(path.join(dir, "Dockerfile"), "FROM x\n");
  writeFileSync(path.join(dir, "app.yaml"), "kind: Service\nmetadata: {name: s}\n");
  return dir;
}

describe("fileNameFor", () => {
  it("makes a file name from a target name", () => {
    expect(fileNameFor("charts/api (prod)")).toBe("charts-api-prod");
    expect(fileNameFor("///")).toBe("manifests");
  });
});

describe("check", () => {
  it("runs every engine with the bundled configs and sorts findings", async () => {
    const dir = project();
    const config = parseConfig(
      "dockerfiles: [Dockerfile]\nmanifests: [{name: app, files: [app.yaml]}]\nconftest: {policies: [policy]}\n",
      dir,
    );
    const { runner, calls } = fakeRunner((call) => {
      if (call.command === "conftest") {
        const files = call.args.slice(
          call.args.lastIndexOf(call.args.find((a) => a.endsWith(".json"))!) + 1,
        );
        return {
          code: 1,
          stdout: JSON.stringify(
            files.map((filename) => ({
              filename,
              failures: [
                { msg: `rule-b: ${path.basename(filename)}`, metadata: { rule: "rule-b" } },
              ],
              warnings: [{ msg: "expiring", metadata: { rule: "exception-expiring" } }],
            })),
          ),
        };
      }
      if (call.command === "hadolint")
        return {
          stdout: JSON.stringify([
            { code: "DL3007", level: "warning", line: 1, message: "latest", file: "Dockerfile" },
          ]),
        };
      return { stdout: JSON.stringify({ Reports: [] }) };
    });
    const result = await check(config, { runner, now: new Date("2026-12-12") });
    expect(result.dockerfiles).toEqual(["Dockerfile"]);
    expect(result.rendered).toEqual([
      { target: "app", yaml: "kind: Service\nmetadata: {name: s}\n" },
    ]);
    expect(result.findings.map((f) => `${f.source} ${f.severity} ${f.rule}`)).toEqual([
      "app error rule-b",
      "app warning exception-expiring",
      "Dockerfile error rule-b",
      "Dockerfile error DL3007",
      "Dockerfile warning exception-expiring",
    ]);
    expect(calls.map((c) => c.command)).toEqual([
      "conftest",
      "conftest",
      "hadolint",
      "kube-linter",
    ]);
    expect(calls[2]!.args).toContain(bundledConfig.hadolint);
    expect(calls[3]!.args).toContain(bundledConfig.kubeLinter);
    expect(calls[0]!.args).toContain(path.join(dir, "policy"));
  });

  it("uses the configured engine configs, skips turned-off engines and keeps rendered output", async () => {
    const dir = project();
    const keep = path.join(dir, "rendered");
    const config = parseConfig(
      [
        "dockerfiles: [Dockerfile]",
        "manifests: [{name: app/prod, files: [app.yaml]}]",
        "engines: {conftest: false}",
        "hadolint: {config: hadolint.yaml}",
        "kubeLinter: {config: kube-linter.yaml}",
      ].join("\n"),
      dir,
    );
    const { runner, calls } = fakeRunner((call) =>
      call.command === "hadolint" ? { stdout: "[]" } : { stdout: '{"Reports":[]}' },
    );
    const result = await check(config, { runner, keepRendered: keep });
    expect(result.findings).toEqual([]);
    expect(calls.map((c) => c.command)).toEqual(["hadolint", "kube-linter"]);
    expect(calls[0]!.args).toContain(path.join(dir, "hadolint.yaml"));
    expect(calls[1]!.args).toContain(path.join(dir, "kube-linter.yaml"));
    expect(readFileSync(path.join(keep, "app-prod.yaml"), "utf8")).toContain("kind: Service");
  });

  it("runs nothing with every engine off", async () => {
    const dir = project();
    const config = parseConfig(
      "manifests: [{name: app, files: [app.yaml]}]\nengines: {conftest: false, hadolint: false, kubeLinter: false}",
      dir,
    );
    const { runner, calls } = fakeRunner(() => ({}));
    const result = await check(config, { runner });
    expect(calls).toEqual([]);
    expect(result.rendered).toHaveLength(1);
  });
});
