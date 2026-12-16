FROM eclipse-temurin:21-jdk-jammy

RUN groupadd -g 10001 runner && useradd -u 10001 -g 10001 -m -s /bin/sh runner \
    && mkdir -p /workspace && chown runner:runner /workspace

WORKDIR /workspace
USER runner
