# syntax=docker/dockerfile:1
# Storefront API image. Digests in these examples are placeholders: pin real ones with
# `docker buildx imagetools inspect <image>:<tag>` (or let Renovate/Dependabot keep them current).
FROM node:22.21.1-bookworm-slim@sha256:3f1c2b0a9d8e7f6a5b4c3d2e1f0a9b8c7d6e5f4a3b2c1d0e9f8a7b6c5d4e3f2a AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY src ./src

FROM gcr.io/distroless/nodejs22-debian12:nonroot@sha256:9a8b7c6d5e4f3a2b1c0d9e8f7a6b5c4d3e2f1a0b9c8d7e6f5a4b3c2d1e0f9a8b
WORKDIR /app
COPY --from=build /app /app
USER 65532:65532
EXPOSE 8080
CMD ["src/server.js"]
