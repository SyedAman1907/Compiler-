FROM alpine:3.21

RUN apk add --no-cache gcc musl-dev \
    && addgroup -g 10001 runner && adduser -D -u 10001 -G runner runner \
    && mkdir -p /workspace && chown runner:runner /workspace

WORKDIR /workspace
USER runner
