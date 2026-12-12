# run-as-non-root

Require every container to run as a non-root user.

**Kubernetes, CI and admission.** Conftest runs it on rendered manifests; the generated Gatekeeper ConstraintTemplate `DeployLintRunAsNonRoot` enforces the same Rego in the cluster.

## Rule details

A process running as root inside a container is one kernel or runtime bug away from root on the node.
`runAsNonRoot: true` makes the kubelet refuse to start a container whose image would run as UID 0.

The rule reads the effective value: the container's `securityContext.runAsNonRoot` when set, otherwise the
pod's. It also reports an effective `runAsUser: 0`, which contradicts `runAsNonRoot`.

Examples of **incorrect** configuration:

```yaml
spec:
  containers:
    - name: api
      image: ghcr.io/acme/api@sha256:...
      securityContext:
        runAsUser: 0
```

Examples of **correct** configuration:

```yaml
spec:
  securityContext:
    runAsNonRoot: true # for every container of the pod
    runAsUser: 10001
  containers:
    - name: api
      image: ghcr.io/acme/api@sha256:...
```

## Exceptions

An annotation on the workload or its pod template (`container=` is optional):

```yaml
metadata:
  annotations:
    policy.deploy-lint/ignore: rule=run-as-non-root, container=api, until=2027-03-01, reason=<why, and the ticket that fixes it>
```

It must name a date within `maxExceptionDays` and a reason, and fails the build once it expires. See
[exceptions](../exceptions.md).
