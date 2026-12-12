import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { parse } from "yaml";
import { SETTINGS, type SettingInfo } from "./rules.js";

export interface HelmTarget {
  chart: string;
  release?: string;
  namespace?: string;
  values?: string[];
  set?: Record<string, string | number | boolean>;
  /** `--dependency-update`: build chart dependencies first. */
  dependencyUpdate?: boolean;
  /** `--kube-version` for charts that check the cluster version. */
  kubeVersion?: string;
  /** `--api-versions` for charts that check for CRDs. */
  apiVersions?: string[];
}

export interface KustomizeTarget {
  path: string;
  /** `--enable-helm`, for kustomizations with `helmCharts`. */
  enableHelm?: boolean;
}

export interface ManifestTarget {
  name: string;
  helm?: HelmTarget;
  kustomize?: KustomizeTarget;
  /** Plain manifests (globs). */
  files?: string[];
}

export type HadolintLevel = "error" | "warning" | "info" | "style";

export interface Config {
  /** Directory of the config file; every path is relative to it. */
  root: string;
  dockerfiles: string[];
  manifests: ManifestTarget[];
  engines: { hadolint: boolean; conftest: boolean; kubeLinter: boolean };
  /** Settings of the Rego policies (see SETTINGS); unset ones keep their defaults. */
  settings: Record<string, unknown>;
  hadolint: { config?: string; failureThreshold: HadolintLevel };
  kubeLinter: { config?: string };
  conftest: { policies: string[] };
}

export class ConfigError extends Error {}

export const CONFIG_FILE = "deploy-lint.yaml";

const HADOLINT_LEVELS: HadolintLevel[] = ["error", "warning", "info", "style"];

type Json = Record<string, unknown>;

const isObject = (value: unknown): value is Json =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function onlyKeys(where: string, value: Json, keys: string[]): void {
  for (const key of Object.keys(value)) {
    if (!keys.includes(key))
      throw new ConfigError(`${where}: unknown key "${key}" (expected ${keys.join(", ")})`);
  }
}

function stringList(where: string, value: unknown): string[] {
  if (value === undefined) return [];
  if (typeof value === "string") return [value];
  if (Array.isArray(value) && value.every((v) => typeof v === "string")) return value;
  throw new ConfigError(`${where}: expected a string or a list of strings`);
}

function optionalString(where: string, value: unknown): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value === "string" && value !== "") return value;
  throw new ConfigError(`${where}: expected a non-empty string`);
}

function optionalBoolean(where: string, value: unknown, fallback: boolean): boolean {
  if (value === undefined) return fallback;
  if (typeof value === "boolean") return value;
  throw new ConfigError(`${where}: expected true or false`);
}

function checkSetting(name: string, info: SettingInfo, value: unknown): void {
  const ok =
    info.type === "string"
      ? typeof value === "string" && value !== ""
      : info.type === "integer"
        ? Number.isInteger(value) && (value as number) >= 0
        : Array.isArray(value) && value.every((v) => typeof v === "string");
  if (!ok) {
    const expected = {
      string: "a string",
      integer: "a whole number >= 0",
      "string[]": "a list of strings",
    };
    throw new ConfigError(`settings.${name}: expected ${expected[info.type]}`);
  }
}

function parseTarget(raw: unknown, index: number): ManifestTarget {
  const where = `manifests[${index}]`;
  if (!isObject(raw))
    throw new ConfigError(`${where}: expected an object with helm, kustomize or files`);
  onlyKeys(where, raw, ["name", "helm", "kustomize", "files"]);
  const kinds = ["helm", "kustomize", "files"].filter((k) => raw[k] !== undefined);
  if (kinds.length !== 1)
    throw new ConfigError(
      `${where}: set exactly one of helm, kustomize or files (found ${kinds.length})`,
    );

  const target: ManifestTarget = { name: optionalString(`${where}.name`, raw.name) ?? "" };
  if (raw.helm !== undefined) {
    const helm = typeof raw.helm === "string" ? { chart: raw.helm } : raw.helm;
    if (!isObject(helm)) throw new ConfigError(`${where}.helm: expected a chart path or an object`);
    onlyKeys(`${where}.helm`, helm, [
      "chart",
      "release",
      "namespace",
      "values",
      "set",
      "dependencyUpdate",
      "kubeVersion",
      "apiVersions",
    ]);
    const chart = optionalString(`${where}.helm.chart`, helm.chart);
    if (!chart) throw new ConfigError(`${where}.helm.chart: required`);
    if (helm.set !== undefined && !isObject(helm.set))
      throw new ConfigError(`${where}.helm.set: expected a map of key: value`);
    target.helm = {
      chart,
      release: optionalString(`${where}.helm.release`, helm.release),
      namespace: optionalString(`${where}.helm.namespace`, helm.namespace),
      values: stringList(`${where}.helm.values`, helm.values),
      set: helm.set as HelmTarget["set"],
      dependencyUpdate: optionalBoolean(
        `${where}.helm.dependencyUpdate`,
        helm.dependencyUpdate,
        false,
      ),
      kubeVersion: optionalString(`${where}.helm.kubeVersion`, helm.kubeVersion),
      apiVersions: stringList(`${where}.helm.apiVersions`, helm.apiVersions),
    };
    target.name ||= chart;
  } else if (raw.kustomize !== undefined) {
    const kustomize = typeof raw.kustomize === "string" ? { path: raw.kustomize } : raw.kustomize;
    if (!isObject(kustomize))
      throw new ConfigError(`${where}.kustomize: expected a path or an object`);
    onlyKeys(`${where}.kustomize`, kustomize, ["path", "enableHelm"]);
    const dir = optionalString(`${where}.kustomize.path`, kustomize.path);
    if (!dir) throw new ConfigError(`${where}.kustomize.path: required`);
    target.kustomize = {
      path: dir,
      enableHelm: optionalBoolean(`${where}.kustomize.enableHelm`, kustomize.enableHelm, false),
    };
    target.name ||= dir;
  } else {
    const files = stringList(`${where}.files`, raw.files);
    if (files.length === 0) throw new ConfigError(`${where}.files: list at least one file or glob`);
    target.files = files;
    target.name ||= files.join(", ");
  }
  return target;
}

/** Parses a deploy-lint.yaml document. `root` is the directory paths are relative to. */
export function parseConfig(text: string, root: string): Config {
  let raw: unknown;
  try {
    raw = parse(text) ?? {};
  } catch (error) {
    throw new ConfigError(`not valid YAML: ${(error as Error).message}`);
  }
  if (!isObject(raw)) throw new ConfigError("expected a YAML mapping at the top level");
  onlyKeys("config", raw, [
    "dockerfiles",
    "manifests",
    "engines",
    "settings",
    "hadolint",
    "kubeLinter",
    "conftest",
  ]);

  if (raw.manifests !== undefined && !Array.isArray(raw.manifests))
    throw new ConfigError("manifests: expected a list");
  const manifests = ((raw.manifests as unknown[] | undefined) ?? []).map(parseTarget);
  const names = new Set<string>();
  for (const target of manifests) {
    if (names.has(target.name))
      throw new ConfigError(`manifests: two targets are named "${target.name}"`);
    names.add(target.name);
  }

  const engines = raw.engines ?? {};
  if (!isObject(engines)) throw new ConfigError("engines: expected a map");
  onlyKeys("engines", engines, ["hadolint", "conftest", "kubeLinter"]);

  const settings = raw.settings ?? {};
  if (!isObject(settings)) throw new ConfigError("settings: expected a map");
  for (const [name, value] of Object.entries(settings)) {
    const info = SETTINGS[name];
    if (!info)
      throw new ConfigError(
        `settings: unknown setting "${name}" (expected ${Object.keys(SETTINGS).join(", ")})`,
      );
    checkSetting(name, info, value);
  }

  const hadolint = raw.hadolint ?? {};
  if (!isObject(hadolint)) throw new ConfigError("hadolint: expected a map");
  onlyKeys("hadolint", hadolint, ["config", "failureThreshold"]);
  const threshold = hadolint.failureThreshold ?? "warning";
  if (!HADOLINT_LEVELS.includes(threshold as HadolintLevel))
    throw new ConfigError(
      `hadolint.failureThreshold: expected one of ${HADOLINT_LEVELS.join(", ")}`,
    );

  const kubeLinter = raw.kubeLinter ?? {};
  if (!isObject(kubeLinter)) throw new ConfigError("kubeLinter: expected a map");
  onlyKeys("kubeLinter", kubeLinter, ["config"]);

  const conftest = raw.conftest ?? {};
  if (!isObject(conftest)) throw new ConfigError("conftest: expected a map");
  onlyKeys("conftest", conftest, ["policies"]);

  return {
    root,
    dockerfiles: stringList("dockerfiles", raw.dockerfiles),
    manifests,
    engines: {
      hadolint: optionalBoolean("engines.hadolint", engines.hadolint, true),
      conftest: optionalBoolean("engines.conftest", engines.conftest, true),
      kubeLinter: optionalBoolean("engines.kubeLinter", engines.kubeLinter, true),
    },
    settings,
    hadolint: {
      config: optionalString("hadolint.config", hadolint.config),
      failureThreshold: threshold as HadolintLevel,
    },
    kubeLinter: { config: optionalString("kubeLinter.config", kubeLinter.config) },
    conftest: { policies: stringList("conftest.policies", conftest.policies) },
  };
}

/** Reads deploy-lint.yaml (or `file`). */
export function loadConfig(file: string = CONFIG_FILE, cwd: string = process.cwd()): Config {
  const full = path.resolve(cwd, file);
  if (!existsSync(full))
    throw new ConfigError(
      `${path.relative(cwd, full) || full} not found. Create one (see the README) or pass --config.`,
    );
  try {
    return parseConfig(readFileSync(full, "utf8"), path.dirname(full));
  } catch (error) {
    if (error instanceof ConfigError) throw new ConfigError(`${file}: ${error.message}`);
    throw error;
  }
}

/** The settings the policies see: the defaults with the config's settings on top. */
export function effectiveSettings(config: Pick<Config, "settings">): Record<string, unknown> {
  return {
    ...Object.fromEntries(Object.entries(SETTINGS).map(([name, info]) => [name, info.default])),
    ...config.settings,
  };
}
