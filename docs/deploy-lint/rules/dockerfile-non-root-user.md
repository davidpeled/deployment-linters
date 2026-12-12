# dockerfile-non-root-user

Require the final stage of a Dockerfile to set a non-root USER.

**Dockerfiles, CI.** Conftest runs it on every Dockerfile in `dockerfiles:` (with hadolint next to it).

## Rule details

An image without `USER` runs as root unless every deployment overrides it. Setting a non-root user in the
image makes [`run-as-non-root`](run-as-non-root.md) easy to satisfy and protects every place the image runs, not
only your cluster.

Only the final stage counts (build stages may need root). The last `USER` of that stage must not be `root`, `0`
or `0:<group>`. Prefer a numeric UID: `runAsNonRoot` can only verify numeric users.

Examples of **incorrect** configuration:

```dockerfile
FROM debian:bookworm-slim@sha256:...
COPY app /app
CMD ["/app"]
```

Examples of **correct** configuration:

```dockerfile
FROM debian:bookworm-slim@sha256:...
COPY app /app
USER 10001
CMD ["/app"]
```

## Exceptions

A comment anywhere in the Dockerfile:

```dockerfile
# policy.deploy-lint/ignore: rule=dockerfile-non-root-user, until=2027-03-01, reason=<why, and the ticket that fixes it>
```

It must name a date within `maxExceptionDays` and a reason, and fails the build once it expires. See
[exceptions](../exceptions.md).
