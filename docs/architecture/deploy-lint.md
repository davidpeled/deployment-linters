# deploy-lint: design

`deploy-lint` checks that what a team deploys to Kubernetes is safe to run: images pinned by digest, containers
that run as non-root on a read-only root filesystem with no capabilities, CPU and memory requests and limits,
and probes that match how the service starts. It checks Dockerfiles (what is built) and rendered manifests (what
is deployed), and enforces the same rules again when the manifests reach the cluster.

## Engines

| Engine                          | Lints                           | Where   | Role                                                                    |
| ------------------------------- | ------------------------------- | ------- | ----------------------------------------------------------------------- |
| Conftest + the deploy-lint Rego | Rendered manifests, Dockerfiles | CI      | The core rules and the exceptions                                       |
| OPA Gatekeeper + the same Rego  | Admission requests              | Cluster | The core Kubernetes rules and the exceptions, again                     |
| hadolint                        | Dockerfiles                     | CI      | Dockerfile best practices (pinned packages, COPY not ADD, ShellCheck)   |
| kube-linter                     | Rendered manifests              | CI      | Hygiene checks beyond the core: privileged, host namespaces, mounts ... |

## Decisions

- **Rego is the core, kube-linter is the extra.** kube-linter is fast and has good checks, but its checks are Go
  code: they cannot run at admission, and its ignore annotation (`ignore-check.kube-linter.io/<check>`) has no
  expiry. The spec needs the same rules in CI and the cluster and exceptions that fail once expired, which only a
  policy language that both Conftest and Gatekeeper run gives us. So the core rules are Rego, and kube-linter
  runs next to them in CI with only the checks the Rego does not cover (see `config/kube-linter.yaml`); its
  overlapping checks (latest-tag, run-as-non-root, no-read-only-root-fs, unset-_-requirements, no-_-probe) are
  off, so a problem is reported once.
- **Render first.** Helm templates and kustomize bases are not what gets deployed; values, overlays and patches
  change them. `deploy-lint check` runs `helm template` (with the target's release, namespace, values and `--set`)
  or `kustomize build` (falling back to `kubectl kustomize`), writes the output to a file, and lints that file.
  `--keep-rendered <dir>` keeps the files, for CI artifacts or to debug a finding.
- **One Rego library for CI and admission.** Rules live in `policies/lib/deploylint/` (Gatekeeper requires
  libraries under `data.lib`). `core.rego` is the only place that knows where the object comes from
  (`input` for Conftest, `input.review.object` for Gatekeeper) and where settings come from (a
  `data.lib.deploylint_settings` document written by the CLI, or the constraint's `parameters`). Each rule
  produces `findings`; the Conftest entrypoint (`policies/deploylint/main.rego`) and the generated Gatekeeper
  entrypoints only filter findings through `exceptions.covered`. The Rego is written in Rego v1 without
  `import rego.v1`, which Gatekeeper's v1 code engine rejects.
- **Generated ConstraintTemplates, one per rule.** `deploy-lint gatekeeper` embeds `core.rego`,
  `exceptions.rego` and the rule's file as `libs` of a ConstraintTemplate, so admins can roll rules out (dryrun,
  warn, deny) one at a time. The generated files are committed in `admission/gatekeeper/`, a test fails when they
  are stale, and another runs `gator verify` on every example so Gatekeeper must report exactly the Kubernetes
  rules Conftest reports.
- **Exceptions are data in the manifest, with a date and a reason.** An annotation (or a Dockerfile comment)
  `rule=..., until=YYYY-MM-DD, reason=...`. The reason comes last so it can contain commas. Exceptions expire at
  the end of their day in UTC, must not run longer than `maxExceptionDays` (180 by default), and an expired one
  fails the build on its own (`exception-expired`) as well as letting the finding through again. Invalid ones
  (no reason, unknown rule, bad date) fail too: an exception nobody can read is not an exception.
- **Exceptions are validated in one place.** The Rego validates every exception, including the ones that name
  hadolint codes or kube-linter checks. The CLI parses them again in TypeScript only to apply the active ones to
  hadolint and kube-linter results, which cannot read them; `tests/exceptions.test.ts` runs the same cases
  through both parsers.
- **No silent ignores.** hadolint runs with `--disable-ignore-pragma`, and the Rego reports kube-linter's own
  ignore annotations as `exception-invalid`, so every exception has an expiry.
- **Controllers' children are skipped at admission.** Any object with `ownerReferences` (pods of a Deployment,
  its ReplicaSets, Jobs of a CronJob) is not checked: its owner was, with the same exceptions. Without this, an
  expiring exception would block the controller from creating pods for a workload that is already running; with
  it, an expiry blocks the next apply, which is a human in the loop.
- **Probes only where they make sense.** Readiness, liveness and startup probes are required on the containers of
  long-running workloads: not Jobs, CronJobs, Pods with `restartPolicy` `Never`/`OnFailure`, or init
  containers. A startup probe is required for "slow" containers, which the Rego can only recognise from the
  manifest: a liveness/readiness `initialDelaySeconds` of `slowStartSeconds` (30) or more (the usual workaround
  that a startup probe replaces), or an explicit slow-start annotation.
- **Digest, not "no latest".** `image-digest` requires `@sha256:<64 hex>` on every container image, and
  `dockerfile-image-digest` on every `FROM` (with build stages, `scratch` and ARG defaults handled). hadolint's
  DL3006 (always tag) is off, since a digest is stricter.
- **Every default is a setting.** Required requests and limits, allowed added capabilities, the slow-start
  threshold and annotation, the exception annotation key, its maximum length and warning window are settings,
  the same in `deploy-lint.yaml` and in constraint parameters. Rules can be turned off in CI (`disabledRules`)
  or left out at admission (do not apply the constraint).
- **Pinned engine versions.** `deploy-lint tools install` installs the versions the release was tested with
  and checks their SHA-256 (pinned for linux-x64, Helm against its published checksum), so CI is reproducible.
- **One runtime dependency.** The CLI depends only on `yaml` (ISC, no dependencies); everything else is Node's
  standard library and the engines, which run as separate processes without a shell.

## Layout

```
packages/deploy-lint/
  policies/lib/deploylint/core.rego         Object, settings, workloads, containers, messages
  policies/lib/deploylint/exceptions.rego   Exception parsing, validation, expiry
  policies/lib/deploylint/rules/*.rego      One file per rule, each with `findings`
  policies/deploylint/main.rego             Conftest entrypoint (deny, warn)
  admission/gatekeeper/                     Generated ConstraintTemplates and Constraints
  config/                                   Bundled hadolint and kube-linter configs
  src/                                      CLI: config, render, engines, report, Gatekeeper generator, tool installer
  tests/policies/*_test.rego                Rego unit tests (opa test, 100% coverage)
  tests/*.test.ts                           CLI tests, examples, Gatekeeper parity (gator verify)
```
