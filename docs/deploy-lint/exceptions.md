# Exceptions

Sometimes a rule cannot be met yet: a vendor image has no digest, a legacy service writes to its root
filesystem. deploy-lint lets you say so in the manifest, with a reason and a date, and fails the build once the
date has passed. Nothing is ignored forever.

## Kubernetes: an annotation

Put the annotation on the workload (`metadata.annotations`) or on its pod template
(`spec.template.metadata.annotations`; for a CronJob `spec.jobTemplate.spec.template.metadata.annotations`):

```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: billing
  annotations:
    policy.deploy-lint/ignore: |
      rule=image-digest, container=vendor-agent, until=2027-03-01, reason=Vendor publishes no digests yet, see OPS-123
      rule=resource-limits, until=2027-01-15, reason=Sizing the new workers this sprint, see OPS-130
```

With Helm, set it from the chart's values (`podAnnotations` or `annotations`); with kustomize, from a patch or
`commonAnnotations` in the overlay. The rendered output is what deploy-lint reads.

## Dockerfiles: a comment

```dockerfile
# policy.deploy-lint/ignore: rule=DL3008, until=2027-03-01, reason=apt pins break on Debian security updates, see OPS-140
FROM debian:bookworm-slim@sha256:...
```

The comment covers the rule in the whole file. hadolint codes (`DL3008`, `SC2086`) and the Dockerfile rules
(`dockerfile-image-digest`, `dockerfile-non-root-user`) can both be excepted this way. `# hadolint ignore=` pragmas
are turned off, because they never expire.

## Format

Each entry is `rule=<id>[, container=<name>], until=<YYYY-MM-DD>, reason=<text>`.

| Field        | Required | Meaning                                                                                                    |
| ------------ | -------- | ---------------------------------------------------------------------------------------------------------- |
| `rule=`      | yes      | A deploy-lint rule, a hadolint code (`DL3008`) or a kube-linter check (`kube-linter/privileged-container`) |
| `container=` | no       | Only this container (Kubernetes); without it, every container of the workload                              |
| `until=`     | yes      | Last day the exception covers (UTC), at most `maxExceptionDays` (default 180) from today                   |
| `reason=`    | yes      | Why, and ideally the ticket that removes the exception. Comes last, so it may contain commas               |

Entries are separated by new lines (a `|` block in YAML) or `;`.

## What happens when

| When                                                                                | Result                                                                                              |
| ----------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| The entry is valid and `until` is today or later                                    | The finding is not reported                                                                         |
| `until` is within `expiryWarningDays` (14)                                          | `deploy-lint check` prints a warning; the build passes                                              |
| The day after `until`                                                               | The finding is reported again and [`exception-expired`](rules/exception-expired.md) fails the build |
| The entry is malformed, has no reason, names an unknown rule or a date too far away | [`exception-invalid`](rules/exception-invalid.md) fails the build; the entry covers nothing         |

At admission, Gatekeeper reads the same annotation with the same Rego: an expired exception blocks the next
`kubectl apply` / `helm upgrade` / Argo CD sync of that workload. Pods and ReplicaSets the cluster creates for a
workload that is already running are not re-checked, so an expiry never blocks scaling or restarts.

## Settings

| Setting               | Default                     | What                                                         |
| --------------------- | --------------------------- | ------------------------------------------------------------ |
| `exceptionAnnotation` | `policy.deploy-lint/ignore` | The annotation and comment key, e.g. `policy.acme.io/ignore` |
| `maxExceptionDays`    | `180`                       | Longest an exception may run from today; `0` for no limit    |
| `expiryWarningDays`   | `14`                        | Warn this many days before expiry (CI)                       |

Set them in `settings:` of `deploy-lint.yaml`, and run `deploy-lint gatekeeper` to copy them into the
constraints, so CI and the cluster agree.
