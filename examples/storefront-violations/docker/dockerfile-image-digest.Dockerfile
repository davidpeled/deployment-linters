# expect: dockerfile-image-digest
# A base image pinned by tag only.
FROM node:22.21.1-bookworm-slim
USER node
CMD ["node", "server.js"]
