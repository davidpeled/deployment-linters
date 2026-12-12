# Examples

Test fixtures for deploy-lint, and a reference for what passing manifests look like. Digests are placeholders.

| Path                                  | What                                                                                      |
| ------------------------------------- | ----------------------------------------------------------------------------------------- |
| `deploy-lint.yaml`                    | Config for the storefront: one Dockerfile, a Helm chart, a kustomize overlay, plain files |
| `storefront/Dockerfile`               | Multi-stage build, both bases pinned by digest, non-root distroless final stage           |
| `storefront/charts/storefront/`       | Helm chart: API Deployment with startup, readiness and liveness probes, Service, CronJob  |
| `storefront/kustomize/overlays/prod/` | kustomize overlay of a slow-starting worker (annotated `policy.deploy-lint/slow-start`)   |
| `storefront/k8s/`                     | Plain manifests                                                                           |
| `storefront-violations/k8s/`          | One manifest per Kubernetes rule that breaks it, headed `# expect: <rule>`                |
| `storefront-violations/docker/`       | One Dockerfile per Dockerfile rule (and a hadolint example), headed `# expect: <rule>`    |

```sh
npx deploy-lint check --config examples/deploy-lint.yaml                         # passes
npx deploy-lint check --config examples/storefront-violations/deploy-lint.yaml   # fails, one file per rule
npx deploy-lint render --config examples/deploy-lint.yaml --target storefront-helm-prod
```

`packages/deploy-lint/tests/examples.test.ts` checks that the storefront passes every engine, that each
violation file breaks exactly the rules in its `# expect:` line, and that every rule has a violation file.
`tests/gatekeeper.test.ts` runs every example through the generated Gatekeeper rules with `gator verify` and
expects the same Kubernetes findings.
