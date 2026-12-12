# dockerfile-image-digest

Require every FROM in a Dockerfile to pin its base image by digest.

**Dockerfiles, CI.** Conftest runs it on every Dockerfile in `dockerfiles:` (with hadolint next to it).

## Rule details

The Kubernetes rule [`image-digest`](image-digest.md) pins what you deploy; this one pins what you build on.
A `FROM node:22` today and next week are different images, so the same commit builds different images.

References to an earlier build stage (`FROM build`) and `scratch` are exempt. A `FROM ${BASE}` is checked
against the default of `ARG BASE=...` declared before it; without a default it cannot be verified and is
reported. hadolint's own tag rule (DL3006) is turned off in the bundled hadolint config in favor of this one.

Examples of **incorrect** configuration:

```dockerfile
FROM node:22-bookworm-slim AS build
FROM gcr.io/distroless/nodejs22-debian12
```

Examples of **correct** configuration:

```dockerfile
ARG NODE=node:22-bookworm-slim@sha256:5e4d3c2b1a0f9e8d7c6b5a4f3e2d1c0b9a8f7e6d5c4b3a2f1e0d9c8b7a6f5e4d
FROM ${NODE} AS build
FROM gcr.io/distroless/nodejs22-debian12@sha256:5e4d3c2b1a0f9e8d7c6b5a4f3e2d1c0b9a8f7e6d5c4b3a2f1e0d9c8b7a6f5e4d
```

## Exceptions

A comment anywhere in the Dockerfile:

```dockerfile
# policy.deploy-lint/ignore: rule=dockerfile-image-digest, until=2027-03-01, reason=<why, and the ticket that fixes it>
```

It must name a date within `maxExceptionDays` and a reason, and fails the build once it expires. See
[exceptions](../exceptions.md).
