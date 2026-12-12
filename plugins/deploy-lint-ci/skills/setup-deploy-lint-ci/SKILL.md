---
name: setup-deploy-lint-ci
description: Add deploy-lint to a repository's CI. Find its Dockerfiles, Helm charts, kustomizations and plain manifests, write deploy-lint.yaml so the rendered output (helm template, kustomize build) is linted with hadolint, Conftest/OPA and kube-linter, add a CI job, and set whether findings fail the build (error, recommended) or only report (warn). Use when the user wants to lint Dockerfiles or Kubernetes deployments, pin image digests, require non-root, read-only filesystems, resource limits or probes, or add expiring policy exceptions.
argument-hint: "[error|warn]"
---

# Set up deploy-lint in CI

[`deploy-lint`](https://www.npmjs.com/package/deploy-lint) lints Dockerfiles and the Kubernetes manifests a
repository actually deploys: it renders Helm charts and kustomizations first, then runs hadolint, Conftest with
its Rego policies, and kube-linter. Core rules: image digests, `runAsNonRoot`, read-only root filesystem, drop
ALL capabilities, CPU and memory requests and limits, readiness, liveness and startup probes. Exceptions are an
annotation with a reason and an expiry date. Full docs:
https://github.com/davidpeled/deployment-linters/tree/main/packages/deploy-lint

Work through the steps in order. Every step should leave the repository's CI working.

## 1. Choose the severity

If the user already named a level (in their request or as an argument: `error` or `warn`), use it. Otherwise
ask once, and recommend **error**:

| Level             | What happens                                                               | When to pick it                                          |
| ----------------- | -------------------------------------------------------------------------- | -------------------------------------------------------- |
| `error` (default) | `deploy-lint check` exits 1 on any finding, so the CI job fails.           | Recommended: a rule only holds if it is enforced.        |
| `warn`            | The job runs and annotates the PR but does not fail (`continue-on-error`). | Adopting deploy-lint in a repository with many findings. |

With either level, the user can add exceptions (step 5) or turn rules off in CI with `settings.disabledRules`.

## 2. Inspect the repository

Before changing anything, find:

- **Dockerfiles**: `Dockerfile`, `*.Dockerfile`, `Dockerfile.*`, `Containerfile`.
- **Helm charts**: directories with `Chart.yaml`, and the values files each environment uses (`values-prod.yaml`,
  values in a `helmfile.yaml`, an Argo CD `Application`, or the CI deploy script). Note the release name and
  namespace the deploy uses.
- **Kustomizations**: directories with `kustomization.yaml`. Prefer the overlays that are deployed
  (`overlays/prod`), not the bases. Note `helmCharts:` (needs `enableHelm: true`).
- **Plain manifests**: YAML with `apiVersion` and `kind` that is neither a chart template nor part of a
  kustomization.
- **CI system**: `.github/workflows/`, `.gitlab-ci.yml`, `Jenkinsfile`, `azure-pipelines.yml` ...
- Whether the repo already uses a `policy.<company>/...` annotation convention; if so, use it for
  `exceptionAnnotation`.

Lint what is deployed: one target per chart and environment that matters (at least production).

## 3. Write `deploy-lint.yaml`

At the repository root, with paths relative to it:

```yaml
dockerfiles:
  - "**/Dockerfile"

manifests:
  - name: api-prod
    helm:
      chart: charts/api
      release: api
      namespace: shop
      values: [charts/api/values-prod.yaml]
  - name: worker-prod
    kustomize: deploy/overlays/prod
  - name: platform
    files: ["k8s/**/*.yaml"]

settings: {} # see the settings table in the README; leave out what keeps its default
```

Then check it locally (install the engines first: `npx deploy-lint tools install` on linux-x64, or
`brew install hadolint conftest kube-linter kustomize helm` on macOS, with `.tools/bin` on `PATH`):

```sh
npx deploy-lint render          # each target must render; fix values or chart dependencies first
npx deploy-lint check
```

Add `.tools/` (and `rendered/` if you use `--keep-rendered rendered`) to `.gitignore`.

## 4. Add the CI job

**GitHub Actions**: add `.github/workflows/deploy-lint.yml`. Pin the action to the commit of a release tag
(`deploy-lint@<version>` in https://github.com/davidpeled/deployment-linters/tags):

```yaml
name: deploy-lint
on:
  pull_request:
  push:
    branches: [main]
permissions:
  contents: read
jobs:
  deploy-lint:
    runs-on: ubuntu-latest
    # warn level only: continue-on-error: true
    steps:
      - uses: actions/checkout@v6
        with:
          persist-credentials: false
      - uses: davidpeled/deployment-linters@<commit-sha> # deploy-lint@<version>
        with:
          config: deploy-lint.yaml
```

**Other CI systems** (any linux-x64 image with Node 22.18+ and curl):

```sh
npx --yes deploy-lint@<version> tools install --dir .tools/bin
export PATH="$PWD/.tools/bin:$PATH"
npx --yes deploy-lint@<version> check --keep-rendered rendered   # exit 1 fails the job
```

For the warn level, let the job fail without failing the pipeline (GitLab `allow_failure: true`, Jenkins
`catchError(buildResult: 'SUCCESS')` ...).

## 5. Handle the first findings

Run `npx deploy-lint check` and go through the findings with the user. For each one, fix the manifest (pin the
digest, add the securityContext, requests, limits or probes; see the rule's doc page linked in the README) or,
when the user decides it cannot be fixed yet, add an exception on the workload or its pod template:

```yaml
metadata:
  annotations:
    policy.deploy-lint/ignore: rule=<rule>, container=<name>, until=<YYYY-MM-DD>, reason=<why, ticket>
```

In a Dockerfile, the same as a comment: `# policy.deploy-lint/ignore: rule=DL3008, until=..., reason=...`.
Every exception needs a date within `maxExceptionDays` (180 by default) and a reason, and fails the build once it
expires. Do not use `# hadolint ignore=` or `ignore-check.kube-linter.io/*`: deploy-lint rejects them because
they never expire. Never add an exception without the user agreeing to its reason and date.

## 6. Report back

Tell the user which targets are linted, the level you set, the findings you fixed, every exception you added with
its date, and how to run `npx deploy-lint check` locally. Mention that the same rules can be enforced in the
cluster with the `deploy-lint-admission` plugin.
