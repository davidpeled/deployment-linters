# readiness-probe

Require a readinessProbe on every container of a long-running workload.

**Kubernetes, CI and admission.** Conftest runs it on rendered manifests; the generated Gatekeeper ConstraintTemplate `DeployLintReadinessProbe` enforces the same Rego in the cluster.

## Rule details

Without a readiness probe, a pod gets traffic the moment its process starts, before it has loaded its
configuration or connected to its database, and keeps getting it while it is overloaded. Rolling updates also
cannot tell whether the new version works.

Long-running workloads are Deployments, StatefulSets, DaemonSets, ReplicaSets, ReplicationControllers and Pods
with `restartPolicy: Always` (the default). Jobs, CronJobs and run-to-completion Pods are exempt, as are init
containers.

Examples of **incorrect** configuration:

```yaml
containers:
  - name: api
    livenessProbe:
      httpGet: { path: /healthz, port: http }
```

Examples of **correct** configuration:

```yaml
containers:
  - name: api
    readinessProbe:
      httpGet: { path: /ready, port: http }
```

## Exceptions

An annotation on the workload or its pod template (`container=` is optional):

```yaml
metadata:
  annotations:
    policy.deploy-lint/ignore: rule=readiness-probe, container=api, until=2027-03-01, reason=<why, and the ticket that fixes it>
```

It must name a date within `maxExceptionDays` and a reason, and fails the build once it expires. See
[exceptions](../exceptions.md).
