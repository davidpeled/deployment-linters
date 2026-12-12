# Deployment Linters

Monorepo of linting packages that make Dockerfiles and Kubernetes deployments safe to ship, in CI and at admission.

- `packages/deploy-lint`: `deploy-lint`, a CLI (TypeScript, ESM, npm workspace) that renders Helm charts and
  kustomizations, then runs Conftest with the bundled Rego policies, hadolint and kube-linter, plus the Rego
  library itself and Gatekeeper ConstraintTemplates generated from it. Design and decisions:
  `docs/architecture/deploy-lint.md`.

The repo is an Nx workspace: every package has a `project.json` with the same target names (`format-check`,
`lint`, `typecheck`, `build`, `test`, `package`, `bench`), and the root `project.json` (project `workspace`)
holds the repo-wide checks. `npm run affected` runs every check a change reaches; `npx nx run <project>:<target>`
runs one. See CONTRIBUTING.md#nx. The engines (opa, conftest, hadolint, kube-linter, kustomize, helm, gator) must
be installed: `npm run tools` puts the pinned versions in `.tools/bin`.

Read the design doc before changing a rule's behavior.

## Layout

| Path                                                           | What                                                                                                |
| -------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| `packages/deploy-lint/policies/lib/deploylint/core.rego`       | The object under review, settings and defaults, workloads, containers, messages, rule ids           |
| `packages/deploy-lint/policies/lib/deploylint/exceptions.rego` | Exception parsing, validation and expiry; `covered(f)`                                              |
| `packages/deploy-lint/policies/lib/deploylint/rules/`          | One Rego file per rule, each defining `findings`                                                    |
| `packages/deploy-lint/policies/deploylint/main.rego`           | Conftest entrypoint (`deny`, `warn`)                                                                |
| `packages/deploy-lint/admission/gatekeeper/`                   | Generated ConstraintTemplates and Constraints (never edit; `npm run gatekeeper -w deploy-lint`)     |
| `packages/deploy-lint/config/`                                 | Bundled hadolint and kube-linter configs                                                            |
| `packages/deploy-lint/src/rules.ts`                            | Rule list and settings (with defaults) as the CLI, generator and docs see them                      |
| `packages/deploy-lint/src/exceptions.ts`                       | TypeScript twin of the exception parser, used only for hadolint and kube-linter results             |
| `packages/deploy-lint/src/render.ts`, `src/engines/`           | `helm template` / `kustomize build`, and the Conftest, hadolint and kube-linter runners             |
| `packages/deploy-lint/src/gatekeeper.ts`                       | ConstraintTemplate and Constraint generator                                                         |
| `packages/deploy-lint/src/install.ts`                          | Pinned engine versions and SHA-256s (`deploy-lint tools install`)                                   |
| `packages/deploy-lint/tests/policies/`                         | `opa test` suites (100% coverage gate) and `fixtures.rego` builders                                 |
| `packages/deploy-lint/tests/`                                  | Vitest suites: CLI, examples, Rego/TS parser agreement, Gatekeeper parity (`gator verify`)          |
| `packages/deploy-lint/bench/`                                  | Policy benchmark and its baseline                                                                   |
| `docs/deploy-lint/rules/`                                      | One doc page per rule; `docs/deploy-lint/exceptions.md`, `admission.md`                             |
| `docs/architecture/`                                           | Design docs                                                                                         |
| `examples/storefront/`                                         | Dockerfile, Helm chart, kustomize overlay, plain manifests that pass every rule                     |
| `examples/storefront-violations/`                              | One file per rule that breaks it, headed `# expect: <rule>[, <rule>]`                               |
| `action.yml`                                                   | The GitHub Action users run                                                                         |
| `scripts/`                                                     | Repo-level gates: licenses, package size, changelogs, marketplace, CI affected-job selection, tools |
| `nx.json`, `project.json`, `packages/*/project.json`           | Nx workspace: targets, their inputs (what `nx affected` diffs) and caching                          |
| `.claude-plugin/marketplace.json`, `plugins/`                  | Claude Code and Copilot plugin marketplace: CI and admission setup skills                           |

## Rules when editing this repo

- `npm run check` must pass before you finish: build, package size, changelogs, marketplace, format, lint (zero
  warnings, `opa check --strict`, `opa fmt`), typecheck, Rego tests at 100% coverage, Vitest with coverage
  thresholds.
- Add rules with `npm run new-rule <kebab-name>`, then fill in the rule, its `opa test` cases (passing and
  failing) and its doc, and add it to the rules table in `packages/deploy-lint/README.md` and the root `README.md`.
- Rules read the resource only through `data.lib.deploylint.core` (never `input`), so the same Rego runs in
  Conftest and Gatekeeper. Rules produce `findings`; never apply exceptions inside a rule.
- Keep Rego v1 without `import rego.v1` (Gatekeeper's v1 engine rejects the import), and keep every rule package
  under `data.lib` (Gatekeeper only allows library refs there).
- After changing anything under `policies/lib`, run `npm run gatekeeper -w deploy-lint` and commit
  `admission/gatekeeper/`; the tests fail on stale output.
- Exceptions are validated only in Rego. `src/exceptions.ts` must parse the same way: add a case to
  `tests/fixtures/exception-cases.json` for any format change; it runs through both parsers.
- Each new rule needs a violation file in `examples/storefront-violations/` (the examples test checks every rule
  is covered), and the storefront must keep passing every engine.
- Every default (required requests and limits, capabilities, slow-start threshold and annotation, the exception
  annotation and its limits) is a setting in both `default_settings` (core.rego) and `SETTINGS` (src/rules.ts);
  a test keeps them equal.
- No silent ignores: keep hadolint's `--disable-ignore-pragma`, and keep kube-linter's ignore annotations
  rejected. Every exception has a date and a reason.
- Engines run through `runTool` without a shell; nothing in a linted file becomes an argument.
- Bump an engine in `src/install.ts` with its new SHA-256 in the same change, and re-run the full check.
- Re-run `npm run bench` after adding or changing a rule and compare with `packages/deploy-lint/bench/BASELINE.md`.
- Add a changeset (`npm run changeset`) for any user-facing package change; CI fails a PR that changes a package's
  `published` files (project.json) without one. The package is pre-1.0; the version policy is in
  CONTRIBUTING.md#versioning.
- Do not lower coverage thresholds (Vitest's or the 100% Rego gate), the package size budget or the benchmark
  budget to get a change through; raise them only with a stated reason.
- TypeScript is pinned to 6.0.x because typescript-eslint does not support TypeScript 7 yet.
- The examples are linted by `tests/examples.test.ts` and `tests/gatekeeper.test.ts`, and ignored by the repo's
  own ESLint config. Helm templates are excluded from Prettier.
- Keep the author fields, LICENSE and NOTICE in sync. Author: David (https://github.com/davidpeled).
- Keep secrets out of this repo.
- A target that reads files outside its package (examples, docs) lists them in its `inputs` in `project.json`,
  or `nx affected` skips it when only those files change.

## CI

- `ci.yml`: the `Workspace` job (format, changelogs, marketplace, changeset present, a changelog entry for every
  package whose `published` files change unless the PR has the `no-changelog` label) runs
  `scripts/ci-affected.mjs`, which asks `nx affected` which package jobs the change reaches; those jobs install
  the pinned engines (`.github/actions/tools`) and run only their affected Nx tasks through `.github/actions/nx`:
  deploy-lint on Node 22 and 24, and the policy benchmark. A change to `nx.json` or `ci.yml` runs everything. The
  `PR checks` job aggregates them for branch protection (`.github/rulesets/main.json`); a skipped job passes.
- `security.yml`: npm audit, signatures, license check, dependency review, CodeQL, OSV. See SECURITY.md.
- `release.yml`: Changesets version PR, then npm publish of `deploy-lint` with provenance (trusted publishing,
  `npm` environment). See CONTRIBUTING.md.

## Rules when editing the AI assistant plugins

- `.claude-plugin/marketplace.json` lists every folder in `plugins/`; each plugin's `.claude-plugin/plugin.json`
  repeats its entry's `name`, `version` and `description`. `npm run check:marketplace` checks this, and
  `claude plugin validate .` checks the schema.
- A skill tells users how to install and configure the package, so when its install steps, config keys, settings
  or rule names change, update `plugins/deploy-lint-*/skills/*/SKILL.md` in the same PR, and bump the plugin's
  version in both files.
