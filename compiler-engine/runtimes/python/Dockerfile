FROM python:3.12-slim-bookworm

RUN groupadd -g 10001 runner && useradd -u 10001 -g 10001 -m -s /bin/sh runner \
    && mkdir -p /workspace && chown runner:runner /workspace

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1

WORKDIR /workspace
USER runner
