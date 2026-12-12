# startup-probe

Require a startupProbe on slow-starting containers, instead of a long initialDelaySeconds.

**Kubernetes, CI and admission.** Conftest runs it on rendered manifests; the generated Gatekeeper ConstraintTemplate `DeployLintStartupProbe` enforces the same Rego in the cluster.

## Rule details

A service that needs a minute to start is often given `initialDelaySeconds: 60` on its liveness probe. That
delays every restart by a minute, and the day startup takes 61 seconds the pod is killed in a loop. A startup
probe instead holds off the liveness and readiness probes only until the service has started, with a generous
budget (`failureThreshold` x `periodSeconds`).

A container counts as slow when its liveness or readiness probe has `initialDelaySeconds` at or above
`slowStartSeconds`, or when the workload or its pod template is annotated with `slowStartAnnotation: "true"`
(for services you know are slow but that do not use a delay). Same scope as the other probe rules.

Examples of **incorrect** configuration:

```yaml
livenessProbe:
  httpGet: { path: /healthz, port: http }
  initialDelaySeconds: 90
```

Examples of **correct** configuration:

```yaml
startupProbe:
  httpGet: { path: /healthz, port: http }
  periodSeconds: 5
  failureThreshold: 24 # up to 2 minutes to start
livenessProbe:
  httpGet: { path: /healthz, port: http }
```

## Settings

Set in `settings:` of `deploy-lint.yaml` (CI) and in the constraint's `parameters` (Gatekeeper; `deploy-lint gatekeeper` copies them).

| Setting               | Default                         | What                                                               |
| --------------------- | ------------------------------- | ------------------------------------------------------------------ |
| `slowStartSeconds`    | `30`                            | An initialDelaySeconds at or above this marks a container as slow. |
| `slowStartAnnotation` | `policy.deploy-lint/slow-start` | Annotation that marks a workload as slow (`"true"`).               |

## Exceptions

An annotation on the workload or its pod template (`container=` is optional):

```yaml
metadata:
  annotations:
    policy.deploy-lint/ignore: rule=startup-probe, container=api, until=2027-03-01, reason=<why, and the ticket that fixes it>
```

It must name a date within `maxExceptionDays` and a reason, and fails the build once it expires. See
[exceptions](../exceptions.md).
