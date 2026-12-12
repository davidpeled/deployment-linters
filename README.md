# Deployment Linters

[![CI](https://github.com/davidpeled/deployment-linters/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/davidpeled/deployment-linters/actions/workflows/ci.yml)
[![Security](https://github.com/davidpeled/deployment-linters/actions/workflows/security.yml/badge.svg?branch=main)](https://github.com/davidpeled/deployment-linters/actions/workflows/security.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

A monorepo of linting packages that make **Dockerfiles** and **Kubernetes deployments** safe to ship: images
pinned by digest, containers that run as non-root on a read-only root filesystem with every capability dropped,
CPU and memory requests and limits, and readiness, liveness and startup probes. It lints what you actually deploy
(the output of `helm template` and `kustomize build`), lets you except a rule only with a reason and an expiry
date, and runs the same Rego policies in CI and as cluster admission rules, so nothing slips past CI.

| Package                               | Lints                              | Version                                                                                       | Changelog                                      | Description                                       |
| ------------------------------------- | ---------------------------------- | --------------------------------------------------------------------------------------------- | ---------------------------------------------- | ------------------------------------------------- |
| [`deploy-lint`](packages/deploy-lint) | Dockerfiles, Helm, kustomize, YAML | [![npm](https://img.shields.io/npm/v/deploy-lint)](https://www.npmjs.com/package/deploy-lint) | [CHANGELOG](packages/deploy-lint/CHANGELOG.md) | CLI, Rego policies and Gatekeeper admission rules |

The package is **pre-1.0** (0.x). Until 1.0, a minor version may change what a rule reports or rename a
setting, and the changelog says so; a patch version only fixes bugs. Rule names do not change. See
[CONTRIBUTING.md](CONTRIBUTING.md#versioning).

## How it works

```
Dockerfile ───────────────────────────────┬─> hadolint                 ─┐
                                          └─> Conftest + deploy-lint Rego ─┤
helm template / kustomize build / *.yaml ─┬─> Conftest + deploy-lint Rego ─┼─> deploy-lint check (CI)
                                          └─> kube-linter               ─┘
kubectl apply / helm upgrade / Argo CD ───> Gatekeeper + the same Rego ───> admission (cluster)
```

- **hadolint** for Dockerfiles, **Conftest/OPA Rego** as the core policy layer for manifests (and the two
  Dockerfile rules), **kube-linter** for extra hygiene checks in CI, and **Gatekeeper** running the same Rego at
  admission. Why Rego is the core rather than kube-linter: [the design doc](docs/architecture/deploy-lint.md#decisions).
- **Render first**: `deploy-lint check` renders every Helm chart and kustomization in `deploy-lint.yaml`, and
  lints the rendered output.
- **Exceptions expire**: `policy.deploy-lint/ignore: rule=x, until=2027-03-01, reason=...` on a workload (or a
  Dockerfile comment) covers a rule until its date and fails the build from the day after.

## What it checks

| Rule                                                                               | Kubernetes | Dockerfile | Admission | Catches                                                                |
| ---------------------------------------------------------------------------------- | :--------: | :--------: | :-------: | ---------------------------------------------------------------------- |
| [`image-digest`](docs/deploy-lint/rules/image-digest.md)                           |     ✓      |            |     ✓     | `image: nginx:1.27`, `image: app:latest`                               |
| [`run-as-non-root`](docs/deploy-lint/rules/run-as-non-root.md)                     |     ✓      |            |     ✓     | no `runAsNonRoot: true`, `runAsUser: 0`                                |
| [`read-only-root-filesystem`](docs/deploy-lint/rules/read-only-root-filesystem.md) |     ✓      |            |     ✓     | no `readOnlyRootFilesystem: true`                                      |
| [`drop-all-capabilities`](docs/deploy-lint/rules/drop-all-capabilities.md)         |     ✓      |            |     ✓     | no `drop: [ALL]`, `add: [SYS_ADMIN]`                                   |
| [`resource-requests`](docs/deploy-lint/rules/resource-requests.md)                 |     ✓      |            |     ✓     | no CPU or memory request                                               |
| [`resource-limits`](docs/deploy-lint/rules/resource-limits.md)                     |     ✓      |            |     ✓     | no CPU or memory limit                                                 |
| [`readiness-probe`](docs/deploy-lint/rules/readiness-probe.md)                     |     ✓      |            |     ✓     | a Deployment container without `readinessProbe`                        |
| [`liveness-probe`](docs/deploy-lint/rules/liveness-probe.md)                       |     ✓      |            |     ✓     | a Deployment container without `livenessProbe`                         |
| [`startup-probe`](docs/deploy-lint/rules/startup-probe.md)                         |     ✓      |            |     ✓     | `initialDelaySeconds: 90` instead of a `startupProbe`                  |
| [`dockerfile-image-digest`](docs/deploy-lint/rules/dockerfile-image-digest.md)     |            |     ✓      |           | `FROM node:22`                                                         |
| [`dockerfile-non-root-user`](docs/deploy-lint/rules/dockerfile-non-root-user.md)   |            |     ✓      |           | no `USER`, `USER root`                                                 |
| [`exception-invalid`](docs/deploy-lint/rules/exception-invalid.md)                 |     ✓      |     ✓      |     ✓     | an exception without a date or reason, `ignore-check.kube-linter.io/*` |
| [`exception-expired`](docs/deploy-lint/rules/exception-expired.md)                 |     ✓      |     ✓      |     ✓     | `until=2026-01-31` on 2026-02-01                                       |

Plus every hadolint rule (DL/SC codes) on Dockerfiles and a curated set of kube-linter checks (privileged
containers, host namespaces, sensitive mounts, secrets in env vars, selectors that match nothing) on manifests.
Setup: [packages/deploy-lint/README.md](packages/deploy-lint/README.md#usage).

## AI assistant plugins

This repository is also a plugin marketplace for [Claude Code](https://code.claude.com/docs/en/discover-plugins)
and [GitHub Copilot](https://docs.github.com/en/copilot/how-tos/copilot-cli/customize-copilot/plugins-finding-installing).
Each plugin has a skill that sets deploy-lint up for you. The CI skill finds your Dockerfiles, Helm charts and
kustomizations, writes `deploy-lint.yaml` and a CI job, and asks how strict to be (recommended: fail the build).
The admission skill generates the Gatekeeper rules with your settings and rolls them out in `dryrun` first.

| Plugin                  | Skill                         | Sets up                                                                      |
| ----------------------- | ----------------------------- | ---------------------------------------------------------------------------- |
| `deploy-lint-ci`        | `setup-deploy-lint-ci`        | `deploy-lint.yaml`, the engines and a CI job (GitHub Actions, GitLab CI ...) |
| `deploy-lint-admission` | `setup-deploy-lint-admission` | Gatekeeper ConstraintTemplates and Constraints from the same Rego            |

**Claude Code.** Add the marketplace once, then install the plugin you need:

```sh
/plugin marketplace add davidpeled/deployment-linters
/plugin install deploy-lint-ci@deployment-linters
/plugin install deploy-lint-admission@deployment-linters
```

The same works from a shell with `claude plugin marketplace add ...` and `claude plugin install ...`. Then ask
"set up deploy-lint in this repository", or run the skill directly: `/deploy-lint-ci:setup-deploy-lint-ci error`.

To offer the marketplace to everyone working in a repository, add it to that repository's
`.claude/settings.json`:

```json
{
  "extraKnownMarketplaces": {
    "deployment-linters": {
      "source": { "source": "github", "repo": "davidpeled/deployment-linters" }
    }
  },
  "enabledPlugins": { "deploy-lint-ci@deployment-linters": true }
}
```

**GitHub Copilot CLI.** Copilot reads the same marketplace file:

```sh
copilot plugin marketplace add davidpeled/deployment-linters
copilot plugin install deploy-lint-ci@deployment-linters
```

**GitHub Copilot in VS Code.** Run **Chat: Manage Plugin Marketplaces** from the Command Palette, choose
**Add Marketplace...** and enter `davidpeled/deployment-linters`. Then open the chat customizations, search for
`deploy-lint` and install the plugin you need.

The marketplace is `.claude-plugin/marketplace.json` and the plugins are in [`plugins/`](plugins);
`npm run check:marketplace` checks that they agree.

## Requirements

- Node.js 22.18+ (the current LTS is recommended; `.nvmrc` points nvm/fnm at it)
- npm 10+ (ships with Node)
- The engines: `npm run tools` installs the pinned versions into `.tools/bin` on linux-x64 (hadolint, conftest,
  kube-linter, kustomize, helm, plus opa and gator for this repo's tests). On macOS, `brew install hadolint
conftest kube-linter kustomize helm opa` and `gator` from the [Gatekeeper releases](https://github.com/open-policy-agent/gatekeeper/releases).

## Getting started

```sh
npm install
npm run tools   # the pinned engines, into .tools/bin
npm run check   # build, package size, format, lint, typecheck, Rego tests, tests + coverage
```

The repo is an [Nx](https://nx.dev) workspace: each package is an Nx project (`project.json`) with the same
targets (`format-check`, `lint`, `typecheck`, `build`, `test`, `package`, `bench`). `npx nx affected -t test`
runs only the tests a change reaches, and results are cached locally. See [CONTRIBUTING.md](CONTRIBUTING.md#nx).

## Scripts

| Command                     | What it does                                                            |
| --------------------------- | ----------------------------------------------------------------------- |
| `npm run tools`             | Install the pinned engines into `.tools/bin`                            |
| `npm run build`             | Build the CLI to `dist/`                                                |
| `npm run test`              | Rego tests (100% coverage) and the CLI's tests with coverage (Vitest)   |
| `npm run typecheck`         | Type-check the CLI                                                      |
| `npm run lint` / `lint:fix` | Lint the TypeScript, scripts and Rego (`opa check --strict`, `opa fmt`) |
| `npm run affected`          | Run the checks of every package a change reaches (Nx)                   |
| `npm run graph`             | Show the Nx project graph                                               |
| `npm run format`            | Format with Prettier and `opa fmt`                                      |
| `npm run new-rule <name>`   | Scaffold a new Rego rule (policy, tests, doc, registry)                 |
| `npm run bench`             | Benchmark the policies on generated manifests                           |
| `npm run audit`             | Check dependencies for known vulnerabilities (CVEs)                     |
| `npm run check:licenses`    | Check dependency licenses against the allow-lists                       |
| `npm run check:size`        | Check the npm package size budget (after a build)                       |
| `npm run check:changelogs`  | Check every package's CHANGELOG.md against its version                  |
| `npm run check:marketplace` | Check the AI assistant plugin marketplace and its skills                |
| `npm run changeset`         | Record a release note for a package change                              |
| `npm run release`           | Build and publish changed packages to npm                               |

## Layout

```
action.yml           GitHub Action: install the engines and run deploy-lint check
docs/
  architecture/      Design docs (deploy-lint.md)
  deploy-lint/       deploy-lint docs (rules/: one page per rule; exceptions.md; admission.md)
examples/
  storefront/        Dockerfile, Helm chart, kustomize overlay and plain manifests that pass every rule
  storefront-violations/  One file per rule that breaks it (k8s/, docker/)
plugins/             Claude Code and GitHub Copilot plugins (CI and admission setup skills), listed in .claude-plugin/
packages/
  deploy-lint/       CLI, Rego policies, Gatekeeper templates (npm workspace)
scripts/             Repo-level gates: licenses, package size, changelogs, marketplace, CI affected-job selection, tools
.changeset/          Versioning and changelogs (Changesets)
.github/workflows/   CI (checks on Node 22 and 24, benchmark), Security (npm audit, dependency review, CodeQL, licenses, OSV), Release (Changesets + npm publish)
```

New packages go in `packages/<name>` and are picked up automatically by the `workspaces` field in the root
`package.json`. Add a reference to the root `tsconfig.json` for each new TypeScript package.

## Releasing

`deploy-lint` is versioned in `packages/deploy-lint/package.json`, gets its changelog entries from changesets
(`npm run changeset`) and is released to npm by merging the "chore: version packages" PR. The release also tags
`deploy-lint@<version>`, which is the ref for the GitHub Action and the Gatekeeper kustomizations. See
[CONTRIBUTING.md](CONTRIBUTING.md#release-process) for the steps and the one-time setup.

## Architecture

The engines, the render step, how one Rego library serves Conftest and Gatekeeper, and the decisions behind each
rule are in [docs/architecture/deploy-lint.md](docs/architecture/deploy-lint.md).

## Next goals

What is planned, roughly in order. Pick an unchecked item, open an issue to say you are on it, and
tick it in the PR that finishes it.

### TODO: publish to npm

`deploy-lint` 0.1.0 is built and tested but **not published yet**.

- [ ] Create the GitHub repository `davidpeled/deployment-linters` and push `main`.
- [ ] Do the one-time setup in [CONTRIBUTING.md](CONTRIBUTING.md#one-time-setup-maintainers): workflow
      permissions, the `main` ruleset, the `npm` environment with an `NPM_TOKEN` for the first publish.
- [ ] Push to `main`; the Release workflow publishes 0.1.0 (the version is not on npm yet).
- [ ] Switch npm to trusted publishing and revoke the token.
- [ ] Check `npx deploy-lint check` on a real Helm chart and kustomize overlay, and the generated Gatekeeper
      rules on a kind cluster with Gatekeeper installed.

### Rules

- [ ] `no-privilege-escalation` in Rego (today a kube-linter check, CI only), so it is enforced at admission too.
- [ ] `seccomp-profile`: `RuntimeDefault` or `Localhost` on every pod (Pod Security "restricted").
- [ ] `image-registry`: images only from allowed registries, a setting.
- [ ] `pod-disruption-budget`: Deployments with more than one replica have a matching PodDisruptionBudget (needs
      a cross-resource pass over the rendered output).
- [ ] Verify image signatures and provenance (cosign) for pinned digests.

### More inputs

- [ ] Argo CD and Flux: render `Application` and `HelmRelease` sources.
- [ ] Docker Compose files, with the same image and user rules.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for setup, adding rules, CI and the release process.
Everyone taking part is expected to follow the [Code of Conduct](CODE_OF_CONDUCT.md).

## Author

Created and maintained by David ([@davidpeled](https://github.com/davidpeled)). See [AUTHORS.md](AUTHORS.md)
for contributors and [NOTICE](NOTICE) for third-party acknowledgements.

## License

[MIT](LICENSE) © 2026 David
