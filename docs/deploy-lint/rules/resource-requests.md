# resource-requests

Require every container to set CPU and memory requests.

**Kubernetes, CI and admission.** Conftest runs it on rendered manifests; the generated Gatekeeper ConstraintTemplate `DeployLintResourceRequests` enforces the same Rego in the cluster.

## Rule details

The scheduler places pods by their requests. Without them a pod lands on a node that cannot run it, and in a
crunch it is the first to be evicted (QoS class BestEffort). Requests are also what the cluster autoscaler and
the HPA (for utilization targets) read.

Checked for `containers` and `initContainers`.

Examples of **incorrect** configuration:

```yaml
resources:
  limits:
    memory: 256Mi
```

Examples of **correct** configuration:

```yaml
resources:
  requests:
    cpu: 100m
    memory: 128Mi
```

## Settings

Set in `settings:` of `deploy-lint.yaml` (CI) and in the constraint's `parameters` (Gatekeeper; `deploy-lint gatekeeper` copies them).

| Setting            | Default         | What                                                                        |
| ------------------ | --------------- | --------------------------------------------------------------------------- |
| `requiredRequests` | `[cpu, memory]` | Which requests every container sets (add `ephemeral-storage`, for example). |

## Exceptions

An annotation on the workload or its pod template (`container=` is optional):

```yaml
metadata:
  annotations:
    policy.deploy-lint/ignore: rule=resource-requests, container=api, until=2027-03-01, reason=<why, and the ticket that fixes it>
```

It must name a date within `maxExceptionDays` and a reason, and fails the build once it expires. See
[exceptions](../exceptions.md).
