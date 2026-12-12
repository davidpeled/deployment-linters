# read-only-root-filesystem

Require every container to set `readOnlyRootFilesystem: true`.

**Kubernetes, CI and admission.** Conftest runs it on rendered manifests; the generated Gatekeeper ConstraintTemplate `DeployLintReadOnlyRootFilesystem` enforces the same Rego in the cluster.

## Rule details

A writable root filesystem lets an attacker (or a bug) change binaries and configuration inside a running
container, and lets the container fill the node's disk. With a read-only root filesystem, everything that must be
written goes to a volume you chose and can size: an `emptyDir` for `/tmp` or caches.

Checked for `containers` and `initContainers` (ephemeral debug containers are exempt).

Examples of **incorrect** configuration:

```yaml
securityContext:
  readOnlyRootFilesystem: false
```

Examples of **correct** configuration:

```yaml
containers:
  - name: api
    securityContext:
      readOnlyRootFilesystem: true
    volumeMounts:
      - name: tmp
        mountPath: /tmp
volumes:
  - name: tmp
    emptyDir: {}
```

## Exceptions

An annotation on the workload or its pod template (`container=` is optional):

```yaml
metadata:
  annotations:
    policy.deploy-lint/ignore: rule=read-only-root-filesystem, container=api, until=2027-03-01, reason=<why, and the ticket that fixes it>
```

It must name a date within `maxExceptionDays` and a reason, and fails the build once it expires. See
[exceptions](../exceptions.md).
