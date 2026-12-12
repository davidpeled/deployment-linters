import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { runConftest } from "../src/engines/conftest.js";
import { runHadolint } from "../src/engines/hadolint.js";
import { exceptionsByObject, runKubeLinter } from "../src/engines/kube-linter.js";
import { ToolFailedError } from "../src/tools.js";
import { fakeRunner } from "./helpers.js";

const now = new Date("2026-12-12T12:00:00Z");
const work = () => mkdtempSync(path.join(tmpdir(), "deploy-lint-engines-"));

describe("runConftest", () => {
  it("does nothing without files", async () => {
    const { runner, calls } = fakeRunner(() => ({}));
    await expect(
      runConftest(
        { files: [], parser: "yaml", settings: {}, extraPolicies: [], workDir: work() },
        runner,
      ),
    ).resolves.toEqual([]);
    expect(calls).toEqual([]);
  });

  it("passes the policies, settings and parser, and maps failures and warnings", async () => {
    const dir = work();
    const output = [
      {
        filename: path.join(dir, "api.yaml"),
        failures: [{ msg: "image-digest: Deployment api ...", metadata: { rule: "image-digest" } }],
        warnings: [
          { msg: "Deployment api: the exception ...", metadata: { rule: "exception-expiring" } },
        ],
      },
      { filename: "other.yaml", failures: [{ msg: "custom" }] },
    ];
    const { runner, calls } = fakeRunner(() => ({ code: 1, stdout: JSON.stringify(output) }));
    const findings = await runConftest(
      {
        files: [{ file: path.join(dir, "api.yaml"), source: "api" }],
        parser: "yaml",
        settings: { maxExceptionDays: 30 },
        extraPolicies: ["/repo/policy"],
        workDir: dir,
      },
      runner,
    );
    expect(findings).toEqual([
      {
        engine: "conftest",
        severity: "error",
        rule: "image-digest",
        message: "image-digest: Deployment api ...",
        source: "api",
      },
      {
        engine: "conftest",
        severity: "warning",
        rule: "exception-expiring",
        message: "Deployment api: the exception ...",
        source: "api",
      },
      {
        engine: "conftest",
        severity: "error",
        rule: "policy",
        message: "custom",
        source: "other.yaml",
      },
    ]);
    const args = calls[0]!.args;
    expect(args).toContain("--namespace");
    expect(args[args.indexOf("--parser") + 1]).toBe("yaml");
    expect(args.filter((a) => a === "--policy")).toHaveLength(2);
    const settingsFile = args[args.indexOf("--data") + 1]!;
    expect(JSON.parse(readFileSync(settingsFile, "utf8"))).toEqual({
      lib: { deploylint_settings: { maxExceptionDays: 30 } },
    });
  });

  it("fails on unreadable output or an unexpected exit code", async () => {
    const input = {
      files: [{ file: "a", source: "a" }],
      parser: "yaml" as const,
      settings: {},
      extraPolicies: [],
      workDir: work(),
    };
    await expect(
      runConftest(input, fakeRunner(() => ({ code: 2, stdout: "Error: bad policy" })).runner),
    ).rejects.toThrow(ToolFailedError);
    await expect(
      runConftest(input, fakeRunner(() => ({ code: 2, stdout: "[]" })).runner),
    ).rejects.toThrow("conftest test failed (exit 2)");
  });
});

describe("runHadolint", () => {
  const dockerfile = (source: string): string => {
    const file = path.join(work(), "Dockerfile");
    writeFileSync(file, source);
    return file;
  };
  const results = [
    {
      code: "DL3008",
      level: "warning",
      line: 3,
      message: "Pin versions in apt get install",
      file: "Dockerfile",
    },
    {
      code: "DL3059",
      level: "info",
      line: 4,
      message: "Multiple consecutive RUN",
      file: "Dockerfile",
    },
    {
      code: "DL3020",
      level: "error",
      line: 5,
      message: "Use COPY instead of ADD",
      file: "Dockerfile",
    },
  ];

  it("keeps findings at or above the threshold and turns off ignore pragmas", async () => {
    const { runner, calls } = fakeRunner(() => ({ code: 1, stdout: JSON.stringify(results) }));
    const findings = await runHadolint(
      {
        file: dockerfile("FROM x\n"),
        source: "Dockerfile",
        config: "/cfg.yaml",
        failureThreshold: "warning",
        exceptionAnnotation: "policy.deploy-lint/ignore",
        now,
      },
      runner,
    );
    expect(findings.map((f) => [f.rule, f.line])).toEqual([
      ["DL3008", 3],
      ["DL3020", 5],
    ]);
    expect(calls[0]!.args).toContain("--disable-ignore-pragma");
  });

  it("drops findings an active exception comment covers", async () => {
    const { runner } = fakeRunner(() => ({ code: 1, stdout: JSON.stringify(results) }));
    const findings = await runHadolint(
      {
        file: dockerfile(
          "# policy.deploy-lint/ignore: rule=DL3008, until=2027-01-01, reason=security updates\nFROM x\n",
        ),
        source: "Dockerfile",
        config: "/cfg.yaml",
        failureThreshold: "style",
        exceptionAnnotation: "policy.deploy-lint/ignore",
        now,
      },
      runner,
    );
    expect(findings.map((f) => f.rule)).toEqual(["DL3059", "DL3020"]);
  });

  it("treats empty output as no findings and rejects garbage", async () => {
    const input = {
      file: dockerfile("FROM x\n"),
      source: "Dockerfile",
      config: "/cfg.yaml",
      failureThreshold: "warning" as const,
      exceptionAnnotation: "k",
      now,
    };
    await expect(runHadolint(input, fakeRunner(() => ({ stdout: "" })).runner)).resolves.toEqual(
      [],
    );
    await expect(
      runHadolint(input, fakeRunner(() => ({ code: 1, stdout: "hadolint: parse error" })).runner),
    ).rejects.toThrow(ToolFailedError);
  });
});

describe("runKubeLinter", () => {
  const yaml = `apiVersion: apps/v1
kind: Deployment
metadata:
  name: api
  namespace: shop
  annotations:
    policy.deploy-lint/ignore: rule=kube-linter/env-var-secret, container=web, until=2027-01-01, reason=legacy
spec:
  template:
    metadata:
      annotations:
        policy.deploy-lint/ignore: rule=kube-linter/dangling-service, until=2026-01-01, reason=expired
---
apiVersion: batch/v1
kind: CronJob
metadata: { name: nightly }
spec:
  jobTemplate:
    spec:
      template:
        metadata:
          annotations:
            policy.deploy-lint/ignore: rule=kube-linter/host-network, until=2027-01-01, reason=node agent
---
# just a comment
---
kind: List
`;
  const report = (
    check: string,
    kind: string,
    namespace: string,
    name: string,
    message: string,
  ) => ({
    Check: check,
    Diagnostic: { Message: message },
    Remediation: "Fix it.",
    Object: { K8sObject: { Namespace: namespace, Name: name, GroupVersionKind: { Kind: kind } } },
  });

  it("indexes exceptions by object, from metadata and pod templates", () => {
    const map = exceptionsByObject(yaml, "policy.deploy-lint/ignore");
    expect([...map.keys()]).toEqual(["Deployment/shop/api", "CronJob//nightly"]);
    expect(map.get("Deployment/shop/api")!.map((e) => e.fields.rule)).toEqual([
      "kube-linter/env-var-secret",
      "kube-linter/dangling-service",
    ]);
  });

  it("drops covered checks and formats the rest", async () => {
    const output = {
      Reports: [
        report("env-var-secret", "Deployment", "shop", "api", 'container "web" uses a secret.'),
        report("env-var-secret", "Deployment", "shop", "api", 'container "sidecar" uses a secret'),
        report("dangling-service", "Deployment", "shop", "api", "no service"),
        report("host-network", "CronJob", "", "nightly", "uses the host network"),
      ],
    };
    const { runner } = fakeRunner(() => ({ code: 1, stdout: JSON.stringify(output) }));
    const findings = await runKubeLinter(
      {
        file: "/tmp/api.yaml",
        source: "api",
        yaml,
        config: "/cfg.yaml",
        exceptionAnnotation: "policy.deploy-lint/ignore",
        now,
      },
      runner,
    );
    expect(findings.map((f) => f.message)).toEqual([
      'kube-linter/env-var-secret: Deployment shop/api container "sidecar" uses a secret. Fix it.',
      "kube-linter/dangling-service: Deployment shop/api no service. Fix it.",
    ]);
  });

  it("handles no reports and garbage output", async () => {
    const input = { file: "f", source: "s", yaml: "", config: "c", exceptionAnnotation: "k", now };
    await expect(
      runKubeLinter(input, fakeRunner(() => ({ stdout: '{"Reports":null}' })).runner),
    ).resolves.toEqual([]);
    await expect(
      runKubeLinter(input, fakeRunner(() => ({ code: 1, stdout: "Error: x" })).runner),
    ).rejects.toThrow(ToolFailedError);
  });
});
