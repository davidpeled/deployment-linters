# expect: DL3008
# `# hadolint ignore=` never expires, so deploy-lint turns it off: use an expiring exception instead.
FROM debian:bookworm-slim@sha256:3f1c2b0a9d8e7f6a5b4c3d2e1f0a9b8c7d6e5f4a3b2c1d0e9f8a7b6c5d4e3f2a
# hadolint ignore=DL3008
RUN apt-get update && apt-get install -y --no-install-recommends curl && rm -rf /var/lib/apt/lists/*
USER 10001
