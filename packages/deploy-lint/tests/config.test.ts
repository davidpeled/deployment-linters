import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ConfigError, effectiveSettings, loadConfig, parseConfig } from "../src/config.js";

const parse = (text: string) => parseConfig(text, "/repo");

describe("parseConfig", () => {
  it("fills in defaults", () => {
    const config = parse("");
    expect(config).toMatchObject({
      root: "/repo",
      dockerfiles: [],
      manifests: [],
      engines: { hadolint: true, conftest: true, kubeLinter: true },
      settings: {},
      hadolint: { failureThreshold: "warning" },
      conftest: { policies: [] },
    });
  });

  it("reads every target kind and names them", () => {
    const config = parse(`
dockerfiles: Dockerfile
manifests:
  - helm: charts/api
  - name: api-prod
    helm:
      chart: charts/api
      release: api
      namespace: prod
      values: values-prod.yaml
      set: { replicas: 3, debug: false }
      dependencyUpdate: true
      kubeVersion: "1.34.0"
      apiVersions: [monitoring.coreos.com/v1]
  - kustomize: deploy/overlays/prod
  - kustomize: { path: deploy/helm, enableHelm: true }
  - files: k8s/*.yaml
engines: { kubeLinter: false }
settings: { exceptionAnnotation: policy.acme.io/ignore, maxExceptionDays: 90, requiredLimits: [memory] }
hadolint: { config: .hadolint.yaml, failureThreshold: error }
kubeLinter: { config: .kube-linter.yaml }
conftest: { policies: policy }
`);
    expect(config.dockerfiles).toEqual(["Dockerfile"]);
    expect(config.manifests.map((t) => t.name)).toEqual([
      "charts/api",
      "api-prod",
      "deploy/overlays/prod",
      "deploy/helm",
      "k8s/*.yaml",
    ]);
    expect(config.manifests[1]!.helm).toEqual({
      chart: "charts/api",
      release: "api",
      namespace: "prod",
      values: ["values-prod.yaml"],
      set: { replicas: 3, debug: false },
      dependencyUpdate: true,
      kubeVersion: "1.34.0",
      apiVersions: ["monitoring.coreos.com/v1"],
    });
    expect(config.manifests[3]!.kustomize).toEqual({ path: "deploy/helm", enableHelm: true });
    expect(config.engines.kubeLinter).toBe(false);
    expect(config.hadolint).toEqual({ config: ".hadolint.yaml", failureThreshold: "error" });
    expect(config.kubeLinter.config).toBe(".kube-linter.yaml");
    expect(config.conftest.policies).toEqual(["policy"]);
    expect(effectiveSettings(config)).toMatchObject({
      exceptionAnnotation: "policy.acme.io/ignore",
      maxExceptionDays: 90,
      requiredLimits: ["memory"],
      requiredRequests: ["cpu", "memory"],
    });
  });

  it.each([
    ["- a", "expected a YAML mapping"],
    ["a: [", "not valid YAML"],
    ["colour: red", 'unknown key "colour"'],
    ["manifests: {}", "manifests: expected a list"],
    ["manifests: [x]", "expected an object with helm, kustomize or files"],
    ["manifests: [{}]", "set exactly one of helm, kustomize or files (found 0)"],
    ["manifests: [{helm: a, files: b}]", "found 2"],
    ["manifests: [{helm: a}, {helm: a}]", 'two targets are named "a"'],
    ["manifests: [{helm: 3}]", "helm: expected a chart path or an object"],
    ["manifests: [{helm: {}}]", "helm.chart: required"],
    ["manifests: [{helm: {chart: a, set: [1]}}]", "helm.set: expected a map"],
    ["manifests: [{helm: {chart: a, extra: 1}}]", 'unknown key "extra"'],
    ["manifests: [{helm: {chart: a, dependencyUpdate: yes please}}]", "expected true or false"],
    ["manifests: [{helm: {chart: a, values: [1]}}]", "expected a string or a list of strings"],
    ["manifests: [{helm: {chart: ''}}]", "expected a non-empty string"],
    ["manifests: [{kustomize: 1}]", "kustomize: expected a path or an object"],
    ["manifests: [{kustomize: {}}]", "kustomize.path: required"],
    ["manifests: [{files: []}]", "list at least one file"],
    ["engines: 1", "engines: expected a map"],
    ["settings: 1", "settings: expected a map"],
    ["settings: {nope: 1}", 'unknown setting "nope"'],
    ["settings: {maxExceptionDays: -1}", "expected a whole number"],
    ["settings: {exceptionAnnotation: ''}", "expected a string"],
    ["settings: {requiredLimits: cpu}", "expected a list of strings"],
    ["hadolint: 1", "hadolint: expected a map"],
    ["hadolint: {failureThreshold: fatal}", "failureThreshold: expected one of"],
    ["kubeLinter: 1", "kubeLinter: expected a map"],
    ["conftest: 1", "conftest: expected a map"],
  ])("rejects %j", (text, message) => {
    expect(() => parse(text)).toThrow(ConfigError);
    expect(() => parse(text)).toThrow(message);
  });
});

describe("loadConfig", () => {
  it("reads the file relative to cwd and resolves paths from its directory", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "deploy-lint-config-"));
    writeFileSync(path.join(dir, "deploy-lint.yaml"), "dockerfiles: [Dockerfile]\n");
    expect(loadConfig(undefined, dir)).toMatchObject({ root: dir, dockerfiles: ["Dockerfile"] });
  });

  it("names the file in errors", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "deploy-lint-config-"));
    writeFileSync(path.join(dir, "lint.yaml"), "bad: 1\n");
    expect(() => loadConfig("lint.yaml", dir)).toThrow('lint.yaml: config: unknown key "bad"');
    expect(() => loadConfig("missing.yaml", dir)).toThrow("missing.yaml not found");
  });
});
