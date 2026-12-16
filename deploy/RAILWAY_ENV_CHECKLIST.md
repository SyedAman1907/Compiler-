# Railway Backend Environment Variables for Docker Compiler Engine

Configure these variables on the Railway `Compiler-` service (`accomplished-peace` → `production`) once the dedicated Linux Docker host is live:

- `COMPILER_PROVIDER=docker`
- `COMPILER_ENGINE_URL=https://compiler.yourdomain.edu`
- `COMPILER_ENGINE_API_KEY=<same 64-char key from compiler-engine/.env>`
- `COMPILER_EXECUTION_ENABLED=false` *(keep `false` until VPS `/health` and security checks pass, then set `true`)*
- `COMPILER_MAX_CONCURRENT_CONTAINERS=2`
- `COMPILER_RUN_TIMEOUT_MS=5000`
- `COMPILER_COMPILE_TIMEOUT_MS=15000`
- `COMPILER_MEMORY_LIMIT_MB=256`
- `COMPILER_ML_MEMORY_LIMIT_MB=512`
- `COMPILER_MAX_OUTPUT_BYTES=65536`
- `COMPILER_MAX_SOURCE_BYTES=65536`
- `COMPILER_MAX_PROCESSES=64`
- `COMPILER_NETWORK_DISABLED=true`

Remove legacy variables from Railway if present: `RAILWAY_TOKEN`, `RAILWAY_API_TOKEN`, `PISTON_API_URL`, `JUDGE0_API_URL`, `JUDGE0_API_KEY`.
