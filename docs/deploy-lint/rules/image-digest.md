# image-digest

Require every container image to be pinned by digest, not only by tag.

**Kubernetes, CI and admission.** Conftest runs it on rendered manifests; the generated Gatekeeper ConstraintTemplate `DeployLintImageDigest` enforces the same Rego in the cluster.

## Rule details

A tag is a pointer that anyone with push access can move: `nginx:1.27` today and `nginx:1.27` next week can
be different images, and `:latest` is different on every pull. Forbidding `latest` is not enough. A digest
(`@sha256:...`) names exactly one image, so what was scanned and tested is what runs, and a rollback really goes
back.

Every image is checked: `containers`, `initContainers` and `ephemeralContainers` of Pods, Deployments,
StatefulSets, DaemonSets, ReplicaSets, ReplicationControllers, Jobs and CronJobs. Keep the tag for readers:
`image:tag@sha256:...` is fine (the digest wins). Tools such as Renovate and Dependabot keep digests current.

Examples of **incorrect** configuration:

```yaml
containers:
  - name: api
    image: ghcr.io/acme/api:1.4.2
  - name: proxy
    image: envoyproxy/envoy:latest
```

Examples of **correct** configuration:

```yaml
containers:
  - name: api
    image: ghcr.io/acme/api:1.4.2@sha256:5e4d3c2b1a0f9e8d7c6b5a4f3e2d1c0b9a8f7e6d5c4b3a2f1e0d9c8b7a6f5e4d
```

## Exceptions

An annotation on the workload or its pod template (`container=` is optional):

```yaml
metadata:
  annotations:
    policy.deploy-lint/ignore: rule=image-digest, container=api, until=2027-03-01, reason=<why, and the ticket that fixes it>
```

It must name a date within `maxExceptionDays` and a reason, and fails the build once it expires. See
[exceptions](../exceptions.md).
