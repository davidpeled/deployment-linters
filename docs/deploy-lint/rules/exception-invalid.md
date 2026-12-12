# exception-invalid

Reject exceptions that do not name a known rule, an expiry date and a reason.

**Every target, CI and admission.** It runs wherever exceptions are read: Conftest on rendered manifests and Dockerfiles, and the generated `DeployLintExceptions` ConstraintTemplate in the cluster. It cannot be excepted.

## Rule details

An exception is a promise to fix something by a date, so it must say what, until when and why. Each entry of
the exception annotation (or Dockerfile comment) must have:

- `rule=`: a deploy-lint rule id, a hadolint code (`DL3008`, `SC2086`) or `kube-linter/<check>`,
- `until=`: a `YYYY-MM-DD` date no more than `maxExceptionDays` from today,
- `reason=`: a non-empty reason, last (so it may contain commas),
- optionally `container=`: limit it to one container.

Anything else (unknown keys, words without `=`, a missing field) makes the entry invalid. An invalid entry covers
nothing, and fails the build on its own.

kube-linter's own `ignore-check.kube-linter.io/<check>` annotations never expire, so this rule reports them
too: use `rule=kube-linter/<check>` in the deploy-lint annotation instead. For the same reason deploy-lint runs
hadolint with `--disable-ignore-pragma`, which turns `# hadolint ignore=` comments off.

Examples of **incorrect** configuration:

```yaml
metadata:
  annotations:
    policy.deploy-lint/ignore: rule=image-digest, until=next quarter
    ignore-check.kube-linter.io/privileged-container: "needed for the agent"
```

Examples of **correct** configuration:

```yaml
metadata:
  annotations:
    policy.deploy-lint/ignore: >-
      rule=image-digest, until=2027-03-01, reason=Vendor image has no digest yet, see OPS-123
```

## Settings

Set in `settings:` of `deploy-lint.yaml` (CI) and in the constraint's `parameters` (Gatekeeper; `deploy-lint gatekeeper` copies them).

| Setting               | Default                     | What                                                       |
| --------------------- | --------------------------- | ---------------------------------------------------------- |
| `exceptionAnnotation` | `policy.deploy-lint/ignore` | Annotation and comment key.                                |
| `maxExceptionDays`    | `180`                       | Longest an exception may run from today; `0` for no limit. |
