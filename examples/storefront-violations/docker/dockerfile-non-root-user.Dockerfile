# expect: dockerfile-non-root-user
# No USER in the final stage: the container runs as root.
FROM node:22.21.1-bookworm-slim@sha256:3f1c2b0a9d8e7f6a5b4c3d2e1f0a9b8c7d6e5f4a3b2c1d0e9f8a7b6c5d4e3f2a
CMD ["node", "server.js"]
