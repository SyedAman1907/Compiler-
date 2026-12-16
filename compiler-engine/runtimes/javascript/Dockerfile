FROM node:22-alpine

RUN addgroup -g 10001 runner && adduser -D -u 10001 -G runner runner \
    && mkdir -p /workspace && chown runner:runner /workspace

ENV NODE_ENV=production

WORKDIR /workspace
USER runner
