import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { policiesDir } from "../src/paths.js";
import { isExternalRule, RULES, ruleIds, SETTINGS } from "../src/rules.js";
import { packageDir, repoRoot, requireTool } from "./helpers.js";

function opaEval<T>(query: string): T {
  requireTool("opa");
  const output = execFileSync("opa", ["eval", "--format", "json", "--data", policiesDir, query], {
    encoding: "utf8",
  });
  return (JSON.parse(output) as { result: { expressions: { value: T }[] }[] }).result[0]!
    .expressions[0]!.value;
}

describe("the rule list", () => {
  it("matches core.rego's rule_ids", () => {
    expect(opaEval<string[]>("data.lib.deploylint.core.rule_ids").sort()).toEqual(ruleIds().sort());
  });

  it("matches core.rego's default_settings", () => {
    const defaults = Object.fromEntries(
      Object.entries(SETTINGS).map(([name, info]) => [name, info.default]),
    );
    expect(opaEval<Record<string, unknown>>("data.lib.deploylint.core.default_settings")).toEqual(
      defaults,
    );
  });

  it("has a policy file for every Kubernetes and Dockerfile rule", () => {
    for (const rule of RULES.filter((r) => r.target !== "exceptions")) {
      expect(
        existsSync(
          path.join(
            policiesDir,
            "lib",
            "deploylint",
            "rules",
            `${rule.id.replace(/-/g, "_")}.rego`,
          ),
        ),
        rule.id,
      ).toBe(true);
    }
  });

  it("names only known settings", () => {
    for (const rule of RULES)
      for (const name of rule.settings) expect(SETTINGS[name], `${rule.id}: ${name}`).toBeDefined();
  });

  it("recognizes hadolint and kube-linter rule names", () => {
    expect(isExternalRule("DL3008")).toBe(true);
    expect(isExternalRule("SC2086")).toBe(true);
    expect(isExternalRule("kube-linter/latest-tag")).toBe(true);
    expect(isExternalRule("image-digest")).toBe(false);
  });
});

describe("docs", () => {
  const readme = readFileSync(path.join(packageDir, "README.md"), "utf8");
  const rootReadme = readFileSync(path.join(repoRoot, "README.md"), "utf8");

  it.each(RULES.map((r) => r.id))("%s has a doc page and is in both READMEs", (id) => {
    expect(existsSync(path.join(repoRoot, "docs", "deploy-lint", "rules", `${id}.md`))).toBe(true);
    expect(readme).toContain(`[\`${id}\`]`);
    expect(rootReadme).toContain(`[\`${id}\`]`);
  });

  it("documents every setting in the package README", () => {
    for (const name of Object.keys(SETTINGS)) expect(readme, name).toContain(`\`${name}\``);
  });
});
