# deploy-lint

## 0.1.0

### Minor Changes

- First release. `deploy-lint check` renders Helm charts (`helm template`), kustomizations (`kustomize build`) and plain manifests, then runs Conftest with the deploy-lint Rego (`image-digest`, `run-as-non-root`, `read-only-root-filesystem`, `drop-all-capabilities`, `resource-requests`, `resource-limits`, `readiness-probe`, `liveness-probe`, `startup-probe`, `dockerfile-image-digest`, `dockerfile-non-root-user`), hadolint and kube-linter. Exceptions are an annotation or Dockerfile comment with a rule, an expiry date and a reason (`exception-invalid`, `exception-expired`). `deploy-lint gatekeeper` generates Gatekeeper ConstraintTemplates from the same Rego, and `deploy-lint tools install` installs the pinned engines.
