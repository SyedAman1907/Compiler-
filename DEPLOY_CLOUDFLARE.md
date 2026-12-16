# CYNEX CodeArena — Cloudflare Tunnel Setup (Restricted Demonstration)

Connects the Railway-hosted backend (`https://compiler-production-91fef1f5.up.railway.app`) to the local Docker compiler engine (`http://127.0.0.1:4000`) over HTTPS without a VPS, credit card, router port forwarding, or exposing the Docker daemon.

```text
Student → Railway Frontend → Railway Backend → Cloudflare Tunnel → Local Docker Compiler → Execution Result
```

## Security Controls
- `compiler-engine` binds strictly to `127.0.0.1:4000`.
- Only `/health` (sanitized) and authenticated `/execute`, `/metrics`, `/pause`, `/resume`, `/cleanup` (`x-compiler-api-key`) are exposed through the tunnel; PostgreSQL, Redis, and the Docker socket are never exposed.
- Railway backend enforces `COMPILER_DEMO_ALLOWLIST` so only authorized demonstration accounts (`24091A0501`, `admin@rgmcet.edu.in`, `EMP1001`, `faculty.test@rgmcet.edu.in`) can execute code; all other accounts receive HTTP `403`.
- Max `2` concurrent containers, non-root `UID 10001`, `ReadonlyRootfs: true`, `NetworkMode: "none"`, `CapDrop: ["ALL"]`, `no-new-privileges`, `PidsLimit: 64`, `Memory` caps, and automatic container destruction.

## Tunnel Failover Priority
1. **Primary**: Cloudflare Quick Tunnel (`cloudflared` → `https://*.trycloudflare.com`), verified via DoH DNS + HTTPS `/health`.
2. **Secondary Fallback**: `localhost.run` OpenSSH reverse tunnel (`ssh -R 80:127.0.0.1:4000 nokey@localhost.run` → `https://*.lhr.life`), automatically activated if `trycloudflare.com` DNS or HTTPS is unavailable.
3. **Final Fallback**: Railway `COMPILER_EXECUTION_ENABLED=false` (returns HTTP `503` cleanly without affecting login or dashboards).

## Startup & Shutdown Commands
- **Start Tunnel (with automatic failover & Railway sync)**: `powershell -ExecutionPolicy Bypass -File .\scripts\start-compiler-tunnel.ps1`
- **Start Tunnel (force SSH fallback)**: `powershell -ExecutionPolicy Bypass -File .\scripts\start-compiler-tunnel.ps1 -PreferSshFallback`
- **Watchdog (bounded auto-reconnect & failover)**: `powershell -ExecutionPolicy Bypass -File .\scripts\watch-compiler-tunnel.ps1`
- **Check Status**: `powershell -ExecutionPolicy Bypass -File .\scripts\compiler-tunnel-status.ps1`
- **Restart Tunnel**: `powershell -ExecutionPolicy Bypass -File .\scripts\restart-compiler-tunnel.ps1`
- **Stop Tunnel Safely (Disables Execution First)**: `powershell -ExecutionPolicy Bypass -File .\scripts\stop-compiler-tunnel.ps1`

> **Note**: Quick Tunnel and `localhost.run` URLs rotate on restart; `start-compiler-tunnel.ps1` automatically detects the new URL and updates Railway `COMPILER_ENGINE_URL` only when changed.
