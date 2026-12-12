# exception-expired

Fail the build when an exception is past its until date.

**Every target, CI and admission.** It runs wherever exceptions are read: Conftest on rendered manifests and Dockerfiles, and the generated `DeployLintExceptions` ConstraintTemplate in the cluster. It cannot be excepted.

## Rule details

An exception covers its rule through the end of its `until` day (UTC). From the next day it covers nothing:
the finding it hid is reported again, and this rule reports the exception itself, so the build fails until
someone fixes the finding (and deletes the exception) or renews it with a new date and a new reason.

Fourteen days before (`expiryWarningDays`), `deploy-lint check` warns about the exception, without failing.

At admission, the cluster rejects new applies of a workload with an expired exception. Pods, ReplicaSets and Jobs
that a controller creates for an already running workload are not re-checked (they carry `ownerReferences`), so
an expiry never stops the cluster from scaling or restarting what is already deployed.

Examples of **incorrect** configuration:

```yaml
metadata:
  annotations:
    policy.deploy-lint/ignore: rule=image-digest, until=2026-01-31, reason=Vendor image had no digest
```

Examples of **correct** configuration:

```yaml
# Fixed: the image is pinned, and the exception is gone.
containers:
  - name: api
    image: vendor/api:3.2@sha256:...
```

## Settings

Set in `settings:` of `deploy-lint.yaml` (CI) and in the constraint's `parameters` (Gatekeeper; `deploy-lint gatekeeper` copies them).

| Setting             | Default | What                                                       |
| ------------------- | ------- | ---------------------------------------------------------- |
| `expiryWarningDays` | `14`    | Warn this many days before an exception expires (CI only). |
