# CYNEX CodeArena — Dedicated Linux Compiler Host Deployment

1. **Provision Linux Host (Ubuntu 24.04 LTS, 4+ vCPU, 8+ GB RAM)** and install Docker Engine + build all 6 runtime images:
   ```bash
   bash scripts/install-docker-linux.sh
   ```
2. **(Recommended Production Isolation) Install gVisor (`runsc`)** and set `DOCKER_RUNTIME=runsc` in `compiler-engine/.env`.
3. **Configure `compiler-engine/.env`** with `NODE_ENV=production`, `COMPILER_ENGINE_API_KEY=<32-byte-secret>`, `COMPILER_MAX_CONCURRENT_CONTAINERS=2`, `COMPILER_NETWORK_DISABLED=true`, and `COMPILER_EXECUTION_ENABLED=false` initially.
4. **Start the Compiler Engine** (bound strictly to `127.0.0.1:4000`):
   ```bash
   docker compose -f docker-compose.production.yml up -d --build
   ```
5. **Configure HTTPS & Firewall**:
   - Install `deploy/nginx-compiler.conf` with Certbot TLS.
   - Run `bash deploy/setup-firewall.sh` (allows only `22` and `443`).
6. **Connect Railway Backend**:
   - Set `COMPILER_PROVIDER=docker`, `COMPILER_ENGINE_URL=https://compiler.yourdomain.edu`, `COMPILER_ENGINE_API_KEY=<same-secret>`, and `COMPILER_EXECUTION_ENABLED=true` only after verifying `/health` and security tests.
