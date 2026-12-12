# resource-limits

Require every container to set CPU and memory limits.

**Kubernetes, CI and admission.** Conftest runs it on rendered manifests; the generated Gatekeeper ConstraintTemplate `DeployLintResourceLimits` enforces the same Rego in the cluster.

## Rule details

Without a memory limit, one leaking container can push a node into memory pressure and get its neighbours
killed. A CPU limit keeps one busy container from starving the others. Some teams deliberately run without CPU
limits; set `requiredLimits: [memory]` for that, rather than an exception on every workload.

Checked for `containers` and `initContainers`.

Examples of **incorrect** configuration:

```yaml
resources:
  requests:
    cpu: 100m
    memory: 128Mi
```

Examples of **correct** configuration:

```yaml
resources:
  requests:
    cpu: 100m
    memory: 128Mi
  limits:
    cpu: 500m
    memory: 256Mi
```

## Settings

Set in `settings:` of `deploy-lint.yaml` (CI) and in the constraint's `parameters` (Gatekeeper; `deploy-lint gatekeeper` copies them).

| Setting          | Default         | What                               |
| ---------------- | --------------- | ---------------------------------- |
| `requiredLimits` | `[cpu, memory]` | Which limits every container sets. |

## Exceptions

An annotation on the workload or its pod template (`container=` is optional):

```yaml
metadata:
  annotations:
    policy.deploy-lint/ignore: rule=resource-limits, container=api, until=2027-03-01, reason=<why, and the ticket that fixes it>
```

It must name a date within `maxExceptionDays` and a reason, and fails the build once it expires. See
[exceptions](../exceptions.md).
