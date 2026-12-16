#!/usr/bin/env bash
set -euo pipefail

# Hardened UFW firewall for dedicated CYNEX Docker Compiler Linux host
sudo ufw default deny incoming
sudo ufw default allow outgoing
sudo ufw allow 22/tcp
sudo ufw allow 443/tcp
# Port 4000 (compiler-engine) and Docker daemon remain bound to 127.0.0.1 only
sudo ufw --force enable
sudo ufw status verbose
