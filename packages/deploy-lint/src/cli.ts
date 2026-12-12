import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { check, fileNameFor } from "./check.js";
import { CONFIG_FILE, ConfigError, loadConfig } from "./config.js";
import { generateGatekeeper, type EnforcementAction } from "./gatekeeper.js";
import { installTools, TOOLS } from "./install.js";
import { packageRoot, policiesDir } from "./paths.js";
import { render, RenderError } from "./render.js";
import { format, FORMATS, type Format } from "./report.js";
import { RULES } from "./rules.js";
import { ToolFailedError, ToolMissingError, type Runner } from "./tools.js";

const HELP = `deploy-lint: lint Dockerfiles and rendered Kubernetes manifests, in CI and at admission

Usage:
  deploy-lint check [--config deploy-lint.yaml] [--format text|json|github] [--keep-rendered <dir>]
  deploy-lint render [--config deploy-lint.yaml] [--target <name>]
  deploy-lint gatekeeper --out <dir> [--config deploy-lint.yaml] [--enforcement-action deny|dryrun|warn]
  deploy-lint rules
  deploy-lint policies
  deploy-lint tools install [--dir .tools/bin] [--only a,b] [--skip a,b] [--dev]
  deploy-lint tools list

check       Render every manifest target (helm template, kustomize build or plain files), then run hadolint,
            Conftest (the deploy-lint Rego policies) and kube-linter. Exits 1 when anything fails.
render      Print what check lints for each target (or one target).
gatekeeper  Write Gatekeeper ConstraintTemplates and Constraints built from the same Rego, with the settings
            of deploy-lint.yaml (when there is one) as constraint parameters.
rules       List the rules.
policies    Print the path of the bundled Rego policies (for conftest test -p).
tools       Install the pinned engine versions (linux-x64), or list them.

Exit codes: 0 passed, 1 findings, 2 usage, configuration or tool error.
See https://github.com/davidpeled/deployment-linters#readme`;

export interface Io {
  out: (text: string) => void;
  err: (text: string) => void;
  cwd: string;
  runner: Runner;
}

const version = (): string =>
  (JSON.parse(readFileSync(path.join(packageRoot, "package.json"), "utf8")) as { version: string })
    .version;

const list = (value: string | undefined): string[] | undefined =>
  value === undefined
    ? undefined
    : value
        .split(",")
        .map((v) => v.trim())
        .filter(Boolean);

class UsageError extends Error {}

function configFor(file: string | undefined, io: Io, optional = false) {
  try {
    return loadConfig(file ?? CONFIG_FILE, io.cwd);
  } catch (error) {
    if (
      optional &&
      file === undefined &&
      error instanceof ConfigError &&
      /not found/.test(error.message)
    )
      return undefined;
    throw error;
  }
}

export async function main(argv: string[], io: Io): Promise<number> {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      config: { type: "string", short: "c" },
      format: { type: "string", short: "f", default: "text" },
      "keep-rendered": { type: "string" },
      target: { type: "string" },
      out: { type: "string", short: "o" },
      "enforcement-action": { type: "string", default: "deny" },
      dir: { type: "string", default: ".tools/bin" },
      only: { type: "string" },
      skip: { type: "string" },
      dev: { type: "boolean", default: false },
      help: { type: "boolean", short: "h", default: false },
      version: { type: "boolean", short: "v", default: false },
    },
  });
  const [command, sub] = positionals;
  if (values.version) {
    io.out(version());
    return 0;
  }
  if (values.help || !command) {
    io.out(HELP);
    return values.help ? 0 : 2;
  }

  switch (command) {
    case "check": {
      if (!FORMATS.includes(values.format as Format))
        throw new UsageError(`--format must be one of ${FORMATS.join(", ")}`);
      const config = configFor(values.config, io)!;
      const result = await check(config, {
        runner: io.runner,
        keepRendered: values["keep-rendered"],
      });
      io.out(format(result, values.format as Format));
      return result.findings.some((f) => f.severity === "error") ? 1 : 0;
    }
    case "render": {
      const config = configFor(values.config, io)!;
      const targets = values.target
        ? config.manifests.filter((t) => t.name === values.target)
        : config.manifests;
      if (targets.length === 0)
        throw new UsageError(
          values.target
            ? `no target named "${values.target}" (targets: ${config.manifests.map((t) => t.name).join(", ")})`
            : "deploy-lint.yaml has no manifests",
        );
      for (const target of targets) {
        const output = await render(target, config.root, io.runner);
        io.out(
          `# deploy-lint target: ${target.name} (${fileNameFor(target.name)}.yaml)\n${output.yaml.trimEnd()}`,
        );
      }
      return 0;
    }
    case "gatekeeper": {
      if (!values.out) throw new UsageError("gatekeeper needs --out <dir>");
      const action = values["enforcement-action"] as EnforcementAction;
      if (!["deny", "dryrun", "warn"].includes(action))
        throw new UsageError("--enforcement-action must be deny, dryrun or warn");
      const config = configFor(values.config, io, true);
      const files = generateGatekeeper({ settings: config?.settings, enforcementAction: action });
      const out = path.resolve(io.cwd, values.out);
      for (const [file, content] of files) {
        mkdirSync(path.dirname(path.join(out, file)), { recursive: true });
        writeFileSync(path.join(out, file), content);
      }
      io.out(
        `Wrote ${files.size} files to ${path.relative(io.cwd, out) || "."}. Apply templates/ first, then constraints/:\n` +
          `  kubectl apply -k ${path.join(path.relative(io.cwd, out) || ".", "templates")}\n` +
          `  kubectl apply -k ${path.join(path.relative(io.cwd, out) || ".", "constraints")}`,
      );
      return 0;
    }
    case "rules": {
      const width = Math.max(...RULES.map((r) => r.id.length));
      io.out(
        RULES.map((r) => `${r.id.padEnd(width)}  ${r.target.padEnd(11)} ${r.description}`).join(
          "\n",
        ),
      );
      return 0;
    }
    case "policies":
      io.out(policiesDir);
      return 0;
    case "tools": {
      if (sub === "list") {
        io.out(TOOLS.map((t) => `${t.name} ${t.version}${t.dev ? " (dev)" : ""}`).join("\n"));
        return 0;
      }
      if (sub !== "install") throw new UsageError("tools needs install or list");
      await installTools({
        dir: path.resolve(io.cwd, values.dir),
        only: list(values.only),
        skip: list(values.skip),
        dev: values.dev,
        runner: io.runner,
        log: io.out,
      });
      return 0;
    }
    default:
      throw new UsageError(`unknown command "${command}". Run deploy-lint --help.`);
  }
}

/** Runs main, turning expected errors into a message and exit code 2. */
export async function cli(argv: string[], io: Io): Promise<number> {
  try {
    return await main(argv, io);
  } catch (error) {
    const known = [UsageError, ConfigError, RenderError, ToolMissingError, ToolFailedError].some(
      (type) => error instanceof type,
    );
    if (known || (error as { code?: string }).code?.startsWith("ERR_PARSE_ARGS")) {
      io.err(`deploy-lint: ${(error as Error).message}`);
      return 2;
    }
    throw error;
  }
}
