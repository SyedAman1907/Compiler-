#!/usr/bin/env bash
set -euo pipefail

# Production Linux Docker Engine & Compose Setup Script for CYNEX Compiler Host
if ! command -v docker >/dev/null 2>&1; then
  curl -fsSL https://get.docker.com | sudo sh
  sudo systemctl enable --now docker
fi

docker --version
docker compose version

echo "Building CYNEX Compiler Runtime Images..."
for lang in c cpp java python javascript ml; do
  docker build -t "cynex-compiler-${lang}:latest" "./compiler-engine/runtimes/${lang}"
done

echo "All runtime images built successfully."
