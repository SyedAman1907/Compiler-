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

## Startup & Shutdown Commands
- **Start Tunnel & Sync Railway URL**: `powershell -ExecutionPolicy Bypass -File .\scripts\start-compiler-tunnel.ps1`
- **Check Status**: `powershell -ExecutionPolicy Bypass -File .\scripts\compiler-tunnel-status.ps1`
- **Restart Tunnel**: `powershell -ExecutionPolicy Bypass -File .\scripts\restart-compiler-tunnel.ps1`
- **Stop Tunnel Safely (Disables Execution First)**: `powershell -ExecutionPolicy Bypass -File .\scripts\stop-compiler-tunnel.ps1`

> **Note**: Cloudflare Quick Tunnel URLs (`https://*.trycloudflare.com`) change whenever `cloudflared` restarts; `start-compiler-tunnel.ps1` automatically detects the new URL and updates Railway `COMPILER_ENGINE_URL`.
