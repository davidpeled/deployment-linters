# drop-all-capabilities

Require every container to drop ALL Linux capabilities, and to add back only allowed ones.

**Kubernetes, CI and admission.** Conftest runs it on rendered manifests; the generated Gatekeeper ConstraintTemplate `DeployLintDropAllCapabilities` enforces the same Rego in the cluster.

## Rule details

Container runtimes grant a default set of capabilities (`NET_RAW`, `CHOWN`, `SETUID` ...) that most
services never use. Dropping `ALL` removes them; a service that needs one, such as `NET_BIND_SERVICE` to bind a
port below 1024, adds it back explicitly.

The rule reports a container whose `securityContext.capabilities.drop` does not contain `ALL` (any case), and
any capability in `capabilities.add` that is not in `allowedAddedCapabilities` (with or without the `CAP_`
prefix). Checked for `containers` and `initContainers`.

Examples of **incorrect** configuration:

```yaml
securityContext:
  capabilities:
    drop: ["NET_RAW"]
    add: ["SYS_ADMIN"]
```

Examples of **correct** configuration:

```yaml
securityContext:
  capabilities:
    drop: ["ALL"]
    add: ["NET_BIND_SERVICE"]
```

## Settings

Set in `settings:` of `deploy-lint.yaml` (CI) and in the constraint's `parameters` (Gatekeeper; `deploy-lint gatekeeper` copies them).

| Setting                    | Default              | What                                   |
| -------------------------- | -------------------- | -------------------------------------- |
| `allowedAddedCapabilities` | `[NET_BIND_SERVICE]` | Capabilities a container may add back. |

## Exceptions

An annotation on the workload or its pod template (`container=` is optional):

```yaml
metadata:
  annotations:
    policy.deploy-lint/ignore: rule=drop-all-capabilities, container=api, until=2027-03-01, reason=<why, and the ticket that fixes it>
```

It must name a date within `maxExceptionDays` and a reason, and fails the build once it expires. See
[exceptions](../exceptions.md).
