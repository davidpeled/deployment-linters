import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { effectiveSettings, type Config } from "./config.js";
import { runConftest } from "./engines/conftest.js";
import { runHadolint } from "./engines/hadolint.js";
import { runKubeLinter } from "./engines/kube-linter.js";
import { findFiles } from "./files.js";
import type { Finding } from "./findings.js";
import { bundledConfig } from "./paths.js";
import { render, type Rendered } from "./render.js";
import { run, type Runner } from "./tools.js";

export interface CheckOptions {
  runner?: Runner;
  /** Keep the rendered manifests in this directory (one <target>.yaml each). */
  keepRendered?: string;
  /** The clock for hadolint and kube-linter exceptions (the policies read the real clock). */
  now?: Date;
}

export interface CheckResult {
  findings: Finding[];
  dockerfiles: string[];
  rendered: Rendered[];
}

/** A file name for a target: "charts/api" -> "charts-api". */
export const fileNameFor = (target: string): string =>
  target.replace(/[^a-zA-Z0-9._-]+/g, "-").replace(/^-+|-+$/g, "") || "manifests";

const order = (a: Finding, b: Finding): number =>
  a.source.localeCompare(b.source) ||
  (a.severity === b.severity ? 0 : a.severity === "error" ? -1 : 1) ||
  (a.line ?? 0) - (b.line ?? 0) ||
  a.message.localeCompare(b.message);

/** Renders every manifest target, then runs every enabled engine on the Dockerfiles and rendered manifests. */
export async function check(config: Config, options: CheckOptions = {}): Promise<CheckResult> {
  const runner = options.runner ?? run;
  const now = options.now ?? new Date();
  const settings = effectiveSettings(config);
  const key = settings.exceptionAnnotation as string;
  const workDir = mkdtempSync(path.join(tmpdir(), "deploy-lint-"));
  const renderDir = options.keepRendered ? path.resolve(options.keepRendered) : workDir;
  mkdirSync(renderDir, { recursive: true });

  try {
    const dockerfiles = findFiles(config.root, config.dockerfiles);
    const relative = (file: string) => path.relative(config.root, file) || file;

    const rendered: Rendered[] = [];
    const renderedFiles: { file: string; source: string; yaml: string }[] = [];
    for (const target of config.manifests) {
      const output = await render(target, config.root, runner);
      const file = path.join(renderDir, `${fileNameFor(target.name)}.yaml`);
      writeFileSync(file, output.yaml);
      rendered.push(output);
      renderedFiles.push({ file, source: target.name, yaml: output.yaml });
    }

    const findings: Finding[] = [];
    const extraPolicies = config.conftest.policies.map((p) => path.resolve(config.root, p));
    if (config.engines.conftest) {
      findings.push(
        ...(await runConftest(
          { files: renderedFiles, parser: "yaml", settings, extraPolicies, workDir },
          runner,
        )),
        ...(await runConftest(
          {
            files: dockerfiles.map((file) => ({ file, source: relative(file) })),
            parser: "dockerfile",
            settings,
            extraPolicies,
            workDir,
          },
          runner,
        )),
      );
    }
    if (config.engines.hadolint) {
      const hadolintConfig = config.hadolint.config
        ? path.resolve(config.root, config.hadolint.config)
        : bundledConfig.hadolint;
      for (const file of dockerfiles) {
        findings.push(
          ...(await runHadolint(
            {
              file,
              source: relative(file),
              config: hadolintConfig,
              failureThreshold: config.hadolint.failureThreshold,
              exceptionAnnotation: key,
              now,
            },
            runner,
          )),
        );
      }
    }
    if (config.engines.kubeLinter) {
      const kubeLinterConfig = config.kubeLinter.config
        ? path.resolve(config.root, config.kubeLinter.config)
        : bundledConfig.kubeLinter;
      for (const target of renderedFiles) {
        findings.push(
          ...(await runKubeLinter(
            { ...target, config: kubeLinterConfig, exceptionAnnotation: key, now },
            runner,
          )),
        );
      }
    }
    return { findings: findings.sort(order), dockerfiles: dockerfiles.map(relative), rendered };
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
}
