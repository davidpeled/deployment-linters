# deploy-lint

[![npm](https://img.shields.io/npm/v/deploy-lint)](https://www.npmjs.com/package/deploy-lint)
[![CI](https://github.com/davidpeled/deployment-linters/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/davidpeled/deployment-linters/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](https://github.com/davidpeled/deployment-linters/blob/main/LICENSE)

Lint Dockerfiles and the Kubernetes manifests you actually deploy (the output of `helm template` and
`kustomize build`, not the templates) with [hadolint](https://github.com/hadolint/hadolint),
[Conftest](https://www.conftest.dev)/OPA Rego and [kube-linter](https://github.com/stackrox/kube-linter):
images pinned by digest, non-root, read-only root filesystem, all capabilities dropped, CPU and memory requests
and limits, readiness, liveness and startup probes. Exceptions carry a reason and an expiry date and fail the
build once they expire. The same Rego runs in the cluster as [Gatekeeper](https://open-policy-agent.github.io/gatekeeper/)
admission rules, so nothing slips past CI.

> **Pre-1.0.** Until 1.0, a minor version may change what a rule reports or rename a setting (the
> [changelog](https://github.com/davidpeled/deployment-linters/blob/main/packages/deploy-lint/CHANGELOG.md) says so); a patch version only fixes bugs. Rule names stay the same.

## Install

```sh
npm install --save-dev deploy-lint     # or run it with npx deploy-lint
npx deploy-lint tools install          # hadolint, conftest, kube-linter, kustomize, helm into .tools/bin (linux-x64)
export PATH="$PWD/.tools/bin:$PATH"
```

Requires Node.js 22.18+. The engines run as separate programs: `tools install` downloads the versions this
release is tested with and checks their SHA-256. On macOS, install them with
`brew install hadolint conftest kube-linter kustomize helm` (`npx deploy-lint tools list` prints the versions).
Each engine can also be pointed at a binary with `DEPLOY_LINT_HADOLINT`, `DEPLOY_LINT_CONFTEST`,
`DEPLOY_LINT_KUBE_LINTER`, `DEPLOY_LINT_HELM`, `DEPLOY_LINT_KUSTOMIZE` or `DEPLOY_LINT_KUBECTL`.

## Usage

Create `deploy-lint.yaml` at the root of the repository:

```yaml
dockerfiles:
  - "**/Dockerfile"

manifests:
  # helm template <release> <chart> --namespace ... --values ...
  - name: api-prod
    helm:
      chart: charts/api
      release: api
      namespace: shop
      values: [charts/api/values-prod.yaml]
      set: { image.tag: "1.4.2" }
  # kustomize build (or kubectl kustomize)
  - name: worker-prod
    kustomize: deploy/overlays/prod
  # plain manifests
  - name: platform
    files: ["k8s/**/*.yaml"]

# Optional. Defaults shown in the Settings table below.
settings:
  exceptionAnnotation: policy.acme.io/ignore
  requiredLimits: [memory]
```

```sh
npx deploy-lint check                          # exit 1 on any error
npx deploy-lint check --format github          # annotations on the pull request
npx deploy-lint check --keep-rendered rendered # keep what was linted
npx deploy-lint render --target api-prod       # print what check lints
```

Example output:

```
charts/api (api-prod)
  error   image-digest: Deployment shop/api container "api" uses "ghcr.io/acme/api:1.4.2", which is not pinned by digest. Use ghcr.io/acme/api:1.4.2@sha256:<digest>. [conftest]
  error   startup-probe: Deployment shop/api container "api" waits 90s before its livenessProbe but has no startupProbe. Add one, and drop the long initialDelaySeconds. [conftest]
  warning Deployment shop/api: the exception for resource-limits expires on 2026-12-20 (Sizing in progress, see OPS-130) [conftest]

✗ 1 Dockerfile and 3 manifest targets checked: 2 errors, 1 warning
```

### GitHub Actions

```yaml
- uses: actions/checkout@v6
# Pin the commit of a release tag (deploy-lint@0.1.0); the action runs the deploy-lint version of that commit.
- uses: davidpeled/deployment-linters@<commit-sha> # deploy-lint@0.1.0
  with:
    config: deploy-lint.yaml
```

The action installs Helm and the pinned engines, then runs `deploy-lint check --format github` and uploads the
rendered manifests as an artifact when it fails. See
[action.yml](https://github.com/davidpeled/deployment-linters/blob/main/action.yml) for its inputs.

### `deploy-lint.yaml`

| Key                         | Default        | What                                                                                                    |
| --------------------------- | -------------- | ------------------------------------------------------------------------------------------------------- |
| `dockerfiles`               | `[]`           | Globs of Dockerfiles (relative to the config file)                                                      |
| `manifests[].name`          | the chart/path | Name the findings are reported under                                                                    |
| `manifests[].helm`          |                | A chart path, or `{chart, release, namespace, values, set, dependencyUpdate, kubeVersion, apiVersions}` |
| `manifests[].kustomize`     |                | A kustomization directory, or `{path, enableHelm}`                                                      |
| `manifests[].files`         |                | Globs of plain manifests                                                                                |
| `engines`                   | all `true`     | `{hadolint, conftest, kubeLinter}`: turn an engine off                                                  |
| `settings`                  |                | Policy settings (below), shared with Gatekeeper                                                         |
| `hadolint.config`           | bundled        | Your own [hadolint config](https://github.com/hadolint/hadolint#configure)                              |
| `hadolint.failureThreshold` | `warning`      | Lowest hadolint level that fails: `error`, `warning`, `info`, `style`                                   |
| `kubeLinter.config`         | bundled        | Your own [kube-linter config](https://docs.kubelinter.io/#/configuring-kubelinter)                      |
| `conftest.policies`         | `[]`           | Extra Rego directories, run with the `deploylint` namespace                                             |

## Rules

<!-- Keep this table in sync with src/rules.ts (tests/rules.test.ts checks it). -->

| Rule                                                                                     | Checks                                                                          | Where            |
| ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- | ---------------- |
| [`image-digest`](../../docs/deploy-lint/rules/image-digest.md)                           | Every container image is pinned by digest (`image@sha256:...`), not only by tag | CI and admission |
| [`run-as-non-root`](../../docs/deploy-lint/rules/run-as-non-root.md)                     | `runAsNonRoot: true` (container or pod), never `runAsUser: 0`                   | CI and admission |
| [`read-only-root-filesystem`](../../docs/deploy-lint/rules/read-only-root-filesystem.md) | `readOnlyRootFilesystem: true`                                                  | CI and admission |
| [`drop-all-capabilities`](../../docs/deploy-lint/rules/drop-all-capabilities.md)         | `capabilities.drop: [ALL]`, and only allowed capabilities added back            | CI and admission |
| [`resource-requests`](../../docs/deploy-lint/rules/resource-requests.md)                 | CPU and memory requests                                                         | CI and admission |
| [`resource-limits`](../../docs/deploy-lint/rules/resource-limits.md)                     | CPU and memory limits                                                           | CI and admission |
| [`readiness-probe`](../../docs/deploy-lint/rules/readiness-probe.md)                     | A readinessProbe on long-running workloads                                      | CI and admission |
| [`liveness-probe`](../../docs/deploy-lint/rules/liveness-probe.md)                       | A livenessProbe on long-running workloads                                       | CI and admission |
| [`startup-probe`](../../docs/deploy-lint/rules/startup-probe.md)                         | A startupProbe on slow services, instead of a long `initialDelaySeconds`        | CI and admission |
| [`dockerfile-image-digest`](../../docs/deploy-lint/rules/dockerfile-image-digest.md)     | Every `FROM` pinned by digest                                                   | CI               |
| [`dockerfile-non-root-user`](../../docs/deploy-lint/rules/dockerfile-non-root-user.md)   | A non-root `USER` in the final stage                                            | CI               |
| [`exception-invalid`](../../docs/deploy-lint/rules/exception-invalid.md)                 | Exceptions name a known rule, a date within `maxExceptionDays` and a reason     | CI and admission |
| [`exception-expired`](../../docs/deploy-lint/rules/exception-expired.md)                 | No exception is past its date                                                   | CI and admission |

Plus, in CI, every [hadolint rule](https://github.com/hadolint/hadolint#rules) at or above
`hadolint.failureThreshold` and the [kube-linter checks](https://docs.kubelinter.io/#/generated/checks) in
[config/kube-linter.yaml](config/kube-linter.yaml): privileged containers, privilege escalation, host network,
PID and IPC, docker.sock and sensitive host mounts, secrets in environment variables, selectors and service ports
that match nothing.

The Kubernetes rules apply to Pods, Deployments, StatefulSets, DaemonSets, ReplicaSets, ReplicationControllers,
Jobs and CronJobs (every container list: `containers`, `initContainers`, `ephemeralContainers`; probes only on
`containers` of long-running workloads).

## Settings

Under `settings:` in `deploy-lint.yaml`, and the `parameters` of the Gatekeeper constraints
(`deploy-lint gatekeeper` copies them):

| Setting                    | Default                         | What                                                                                |
| -------------------------- | ------------------------------- | ----------------------------------------------------------------------------------- |
| `exceptionAnnotation`      | `policy.deploy-lint/ignore`     | Annotation (and Dockerfile comment) key that holds exceptions                       |
| `maxExceptionDays`         | `180`                           | Longest an exception may run from today; `0` for no limit                           |
| `expiryWarningDays`        | `14`                            | Warn about exceptions that expire this soon (CI)                                    |
| `requiredRequests`         | `[cpu, memory]`                 | Requests every container sets                                                       |
| `requiredLimits`           | `[cpu, memory]`                 | Limits every container sets                                                         |
| `allowedAddedCapabilities` | `[NET_BIND_SERVICE]`            | Capabilities a container may add back after dropping ALL                            |
| `slowStartSeconds`         | `30`                            | A liveness or readiness `initialDelaySeconds` at or above this needs a startupProbe |
| `slowStartAnnotation`      | `policy.deploy-lint/slow-start` | Annotation (`"true"`) that marks a workload as slow to start                        |
| `disabledRules`            | `[]`                            | Rules not to report in CI (at admission, do not apply their constraint)             |

## Exceptions

```yaml
metadata:
  annotations:
    policy.deploy-lint/ignore: |
      rule=image-digest, container=vendor-agent, until=2027-03-01, reason=Vendor publishes no digests yet, see OPS-123
```

```dockerfile
# policy.deploy-lint/ignore: rule=DL3008, until=2027-03-01, reason=apt pins break on security updates, see OPS-140
```

An exception needs a rule (a deploy-lint rule, a hadolint code or `kube-linter/<check>`), an `until` date at
most `maxExceptionDays` away and a reason. It covers the finding through its `until` day; from the next day the
build fails. Malformed exceptions fail too, and the never-expiring `# hadolint ignore=` and
`ignore-check.kube-linter.io/*` are rejected. Details: [docs/deploy-lint/exceptions.md](../../docs/deploy-lint/exceptions.md).

## Admission (Gatekeeper)

```sh
npx deploy-lint gatekeeper --out gatekeeper/ --enforcement-action dryrun
kubectl apply -k gatekeeper/templates
kubectl apply -k gatekeeper/constraints
```

One ConstraintTemplate per Kubernetes rule plus one for exceptions, generated from the same Rego as CI, with
your settings as parameters. The defaults are also committed in [admission/gatekeeper](admission/gatekeeper).
Rollout and matching: [docs/deploy-lint/admission.md](../../docs/deploy-lint/admission.md).

## Using the policies directly

```sh
conftest test --namespace deploylint -p "$(npx deploy-lint policies)" rendered.yaml
conftest test --namespace deploylint --parser dockerfile -p "$(npx deploy-lint policies)" Dockerfile
```

Settings go in a data file: `{"lib": {"deploylint_settings": {"requiredLimits": ["memory"]}}}` (`--data`).

## Programmatic use

```ts
import { check, format, loadConfig } from "deploy-lint";

const result = await check(loadConfig("deploy-lint.yaml"));
console.log(format(result, "text"));
```

## Development

```sh
npm run tools                 # from the repo root: engines + opa and gator into .tools/bin
npm test                      # Vitest (CLI, examples, Gatekeeper parity) and opa test (100% Rego coverage)
npm run new-rule <rule-name>  # scaffold a Rego rule, its tests and its doc
npm run gatekeeper            # regenerate admission/gatekeeper after changing the Rego
npm run bench                 # policy evaluation time on generated manifests
```

## Structure

```
policies/lib/deploylint/   Rego library: core.rego, exceptions.rego, rules/<rule>.rego
policies/deploylint/       Conftest entrypoint
admission/gatekeeper/      Generated ConstraintTemplates and Constraints
config/                    Bundled hadolint and kube-linter configs
src/                       CLI (check, render, gatekeeper, rules, policies, tools) and its library
tests/policies/            opa test suites
tests/                     Vitest suites
scripts/new-rule.ts        Rule generator
bench/                     Policy benchmark
```

## Author and license

Created by David ([@davidpeled](https://github.com/davidpeled)). [MIT](LICENSE). Third-party notices:
[NOTICE](NOTICE).
