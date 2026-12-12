import path from "node:path";
import type { HelmTarget, KustomizeTarget, ManifestTarget } from "./config.js";
import { findFiles, readText } from "./files.js";
import { runTool, ToolFailedError, ToolMissingError, type Runner } from "./tools.js";

export interface Rendered {
  target: string;
  /** Multi-document YAML: what `helm template`, `kustomize build` or the files produce. */
  yaml: string;
}

export class RenderError extends Error {}

export function helmArgs(helm: HelmTarget, root: string): string[] {
  const chart = path.resolve(root, helm.chart);
  const args = ["template", helm.release ?? path.basename(chart), chart];
  if (helm.namespace) args.push("--namespace", helm.namespace);
  for (const values of helm.values ?? []) args.push("--values", path.resolve(root, values));
  for (const [key, value] of Object.entries(helm.set ?? {}))
    args.push("--set", `${key}=${String(value)}`);
  if (helm.dependencyUpdate) args.push("--dependency-update");
  if (helm.kubeVersion) args.push("--kube-version", helm.kubeVersion);
  for (const api of helm.apiVersions ?? []) args.push("--api-versions", api);
  return args;
}

async function renderKustomize(
  kustomize: KustomizeTarget,
  root: string,
  runner: Runner,
): Promise<string> {
  const dir = path.resolve(root, kustomize.path);
  const flags = kustomize.enableHelm ? ["--enable-helm"] : [];
  try {
    const result = await runTool(runner, "kustomize", ["build", dir, ...flags]);
    if (result.code !== 0)
      throw new ToolFailedError("kustomize", result, `build ${kustomize.path}`);
    return result.stdout;
  } catch (error) {
    if (!(error instanceof ToolMissingError)) throw error;
    // kubectl ships kustomize as `kubectl kustomize`.
    const result = await runTool(runner, "kubectl", ["kustomize", dir, ...flags]).catch(
      (e: unknown) => {
        throw e instanceof ToolMissingError ? error : e;
      },
    );
    if (result.code !== 0)
      throw new ToolFailedError("kubectl", result, `kustomize ${kustomize.path}`);
    return result.stdout;
  }
}

/** Renders one target: lints what gets deployed, not the templates. */
export async function render(
  target: ManifestTarget,
  root: string,
  runner: Runner,
): Promise<Rendered> {
  if (target.helm) {
    const result = await runTool(runner, "helm", helmArgs(target.helm, root));
    if (result.code !== 0)
      throw new ToolFailedError("helm", result, `template ${target.helm.chart}`);
    return { target: target.name, yaml: result.stdout };
  }
  if (target.kustomize) {
    return { target: target.name, yaml: await renderKustomize(target.kustomize, root, runner) };
  }
  const files = findFiles(root, target.files ?? []);
  if (files.length === 0)
    throw new RenderError(`${target.name}: no files match ${(target.files ?? []).join(", ")}`);
  return { target: target.name, yaml: files.map(readText).join("\n---\n") };
}
