# liveness-probe

Require a livenessProbe on every container of a long-running workload.

**Kubernetes, CI and admission.** Conftest runs it on rendered manifests; the generated Gatekeeper ConstraintTemplate `DeployLintLivenessProbe` enforces the same Rego in the cluster.

## Rule details

A process can hang without exiting: a deadlock, an exhausted connection pool. Without a liveness probe the
kubelet never restarts it, and the pod sits there failing readiness forever.

Same scope as [`readiness-probe`](readiness-probe.md): long-running workloads, not Jobs, CronJobs,
run-to-completion Pods or init containers. Point it at a cheap endpoint that only checks the process itself, not
its dependencies, or a database outage restarts every pod.

Examples of **incorrect** configuration:

```yaml
containers:
  - name: api
    readinessProbe:
      httpGet: { path: /ready, port: http }
```

Examples of **correct** configuration:

```yaml
containers:
  - name: api
    livenessProbe:
      httpGet: { path: /healthz, port: http }
      periodSeconds: 20
```

## Exceptions

An annotation on the workload or its pod template (`container=` is optional):

```yaml
metadata:
  annotations:
    policy.deploy-lint/ignore: rule=liveness-probe, container=api, until=2027-03-01, reason=<why, and the ticket that fixes it>
```

It must name a date within `maxExceptionDays` and a reason, and fails the build once it expires. See
[exceptions](../exceptions.md).
