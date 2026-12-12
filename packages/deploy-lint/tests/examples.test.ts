import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { check } from "../src/check.js";
import { loadConfig, parseConfig } from "../src/config.js";
import { RULES } from "../src/rules.js";
import { examplesDir, requireTool } from "./helpers.js";

const violations = path.join(examplesDir, "storefront-violations");

/** `# expect: a, b` -> ["a", "b"] */
const expected = (file: string): string[] =>
  /^# expect: (.+)$/m
    .exec(readFileSync(file, "utf8"))![1]!
    .split(",")
    .map((r) => r.trim())
    .sort();

describe("examples", () => {
  it("the storefront passes every rule of every engine (helm, kustomize, files, Dockerfile)", async () => {
    for (const tool of ["conftest", "hadolint", "kube-linter", "helm", "kustomize"])
      requireTool(tool);
    const result = await check(loadConfig("deploy-lint.yaml", examplesDir));
    expect(result.findings).toEqual([]);
    expect(result.dockerfiles).toHaveLength(1);
    expect(result.rendered.map((r) => r.target)).toEqual([
      "storefront-helm-prod",
      "storefront-kustomize-prod",
      "storefront-k8s",
    ]);
    // Render first: the chart's templates are linted as helm renders them, not as raw templates.
    expect(result.rendered[0]!.yaml).toContain("# Source: storefront/templates/deployment.yaml");
  });

  it("every violation file breaks exactly the rules it names", async () => {
    const k8s = readdirSync(path.join(violations, "k8s")).map((f) => `k8s/${f}`);
    const docker = readdirSync(path.join(violations, "docker")).map((f) => `docker/${f}`);
    const config = parseConfig(
      [
        `dockerfiles: [${docker.join(", ")}]`,
        "manifests:",
        ...k8s.map((f) => `  - {name: ${f}, files: [${f}]}`),
      ].join("\n"),
      violations,
    );
    const result = await check(config);
    for (const file of [...k8s, ...docker]) {
      const rules = [
        ...new Set(result.findings.filter((f) => f.source === file).map((f) => f.rule)),
      ].sort();
      expect(rules, file).toEqual(expected(path.join(violations, file)));
    }
  });

  it("every rule has a violation file", () => {
    const files = ["k8s", "docker"].flatMap((dir) =>
      readdirSync(path.join(violations, dir)).map((f) => path.join(violations, dir, f)),
    );
    const covered = new Set(files.flatMap(expected));
    for (const rule of RULES) expect(covered.has(rule.id), rule.id).toBe(true);
  });
});
