import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { parse, parseAllDocuments, stringify } from "yaml";
import { check } from "../src/check.js";
import { loadConfig } from "../src/config.js";
import { generateGatekeeper, templates } from "../src/gatekeeper.js";
import { RULES } from "../src/rules.js";
import { examplesDir, packageDir, requireTool } from "./helpers.js";

const committed = path.join(packageDir, "admission", "gatekeeper");

describe("generateGatekeeper", () => {
  it("matches the committed admission/gatekeeper (run `npm run gatekeeper -w deploy-lint`)", () => {
    const files = generateGatekeeper();
    const onDisk = ["templates", "constraints"].flatMap((dir) =>
      readdirSync(path.join(committed, dir)).map((f) => `${dir}/${f}`),
    );
    expect([...files.keys()].sort()).toEqual(onDisk.sort());
    for (const [file, content] of files)
      expect(readFileSync(path.join(committed, file), "utf8"), file).toBe(content);
  });

  it("has a template per Kubernetes rule plus one for the exceptions", () => {
    expect(templates().map((t) => t.name)).toEqual([
      ...RULES.filter((r) => r.target === "kubernetes").map((r) => r.id),
      "exceptions",
    ]);
  });

  it("bakes settings the template accepts into the constraint parameters", () => {
    const files = generateGatekeeper({
      settings: { requiredLimits: ["memory"], maxExceptionDays: 30, slowStartSeconds: 60 },
      enforcementAction: "dryrun",
      excludedNamespaces: ["kube-system"],
    });
    const limits = parse(files.get("constraints/resource-limits.yaml")!) as {
      spec: Record<string, unknown>;
    };
    expect(limits.spec).toMatchObject({
      enforcementAction: "dryrun",
      parameters: { requiredLimits: ["memory"], maxExceptionDays: 30 },
      match: { excludedNamespaces: ["kube-system"] },
    });
    const digest = parse(files.get("constraints/image-digest.yaml")!) as {
      spec: Record<string, unknown>;
    };
    expect(digest.spec.parameters).toEqual({ maxExceptionDays: 30 });
    const plain = parse(generateGatekeeper().get("constraints/image-digest.yaml")!) as {
      spec: Record<string, unknown>;
    };
    expect(plain.spec.parameters).toBeUndefined();
  });
});

/** Every example object, by the rules CI reports for it; Gatekeeper must report the same Kubernetes rules. */
describe("Gatekeeper enforces what CI enforces", () => {
  it("agrees with Conftest on every example (gator verify)", async () => {
    requireTool("gator");
    requireTool("conftest");
    const suiteDir = mkdtempSync(path.join(tmpdir(), "deploy-lint-gator-"));
    for (const [file, content] of generateGatekeeper()) {
      mkdirSync(path.dirname(path.join(suiteDir, file)), { recursive: true });
      writeFileSync(path.join(suiteDir, file), content);
    }

    // Objects: every document of the passing storefront, and every violation file.
    const objects: { name: string; doc: unknown; rules: Set<string> }[] = [];
    const storefront = await check(
      {
        ...loadConfig("deploy-lint.yaml", examplesDir),
        engines: { conftest: false, hadolint: false, kubeLinter: false },
      },
      {},
    );
    for (const rendered of storefront.rendered) {
      for (const [i, doc] of parseAllDocuments(rendered.yaml).entries()) {
        const js: unknown = doc.toJS();
        if (js) objects.push({ name: `${rendered.target}-${i}`, doc: js, rules: new Set() });
      }
    }
    const violations = path.join(examplesDir, "storefront-violations", "k8s");
    for (const file of readdirSync(violations)) {
      const text = readFileSync(path.join(violations, file), "utf8");
      const expected = /^# expect: (.+)$/m
        .exec(text)![1]!
        .split(",")
        .map((r) => r.trim());
      objects.push({ name: file, doc: parse(text), rules: new Set(expected) });
    }

    const cases = templates().map((t) => {
      const ruleIds =
        t.name === "exceptions" ? ["exception-invalid", "exception-expired"] : [t.name];
      return {
        name: t.name,
        template: `templates/${t.name}.yaml`,
        constraint: `constraints/${t.name}.yaml`,
        cases: objects.map((o) => {
          const objectFile = `objects/${o.name.replace(/[^a-z0-9.-]+/gi, "-")}.yaml`;
          mkdirSync(path.join(suiteDir, "objects"), { recursive: true });
          writeFileSync(path.join(suiteDir, objectFile), stringify(o.doc));
          return {
            name: o.name,
            object: objectFile,
            assertions: [{ violations: ruleIds.some((r) => o.rules.has(r)) ? "yes" : "no" }],
          };
        }),
      };
    });
    writeFileSync(
      path.join(suiteDir, "suite.yaml"),
      stringify({ kind: "Suite", apiVersion: "test.gatekeeper.sh/v1alpha1", tests: cases }),
    );
    let output: string;
    try {
      output = execFileSync("gator", ["verify", suiteDir], {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
      });
    } catch (error) {
      const e = error as { stdout?: string; stderr?: string };
      throw new Error(`gator verify failed:\n${e.stdout ?? ""}${e.stderr ?? ""}`, { cause: error });
    }
    expect(output).toContain("ok");
    expect(
      RULES.filter((r) => r.target === "kubernetes").every((r) =>
        objects.some((o) => o.rules.has(r.id)),
      ),
    ).toBe(true);
  });
});
