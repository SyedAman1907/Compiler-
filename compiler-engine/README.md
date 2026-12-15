# CYNEX CodeArena - Compiler Engine (Piston)

This directory contains the self-hosted Piston code execution engine integration for CYNEX CodeArena.

## Overview

Piston is a high-performance, open-source code execution engine licensed under the MIT License.
Source: https://github.com/engineer-man/piston

Piston uses **Isolate sandbox inside Docker** for secure execution of untrusted code. It is **never**
executed inside the Express/Node.js backend process.

## Directory Structure

```
compiler-engine/
├── piston/           # Piston runtime packages (mounted into container)
├── docker-compose.yml # Docker Compose for Piston deployment
├── scripts/           # Setup and management scripts
├── configuration/     # Piston configuration files
└── README.md          # This file
```

## Supported Languages

Piston supports 70+ programming languages. CYNEX officially supports:

| Language | Piston ID | File Extension |
|----------|-----------|----------------|
| C | `c` | `.c` |
| C++ | `cpp` | `.cpp` |
| Java | `java` | `.java` |
| Python | `python` | `.py` |
| JavaScript | `js` | `.js` |
| TypeScript | `typescript` | `.ts` |
| Go | `go` | `.go` |
| Rust | `rust` | `.rs` |
| C# | `csharp` | `.cs` |
| SQL (SQLite) | `sqlite3` | `.sql` |

## Deployment

Piston must be deployed on a **dedicated Linux server or VM** with Docker and cgroup v2.
It does **not** run on Railway due to cgroup/privileged container restrictions.

### Option 1: Docker Compose (Recommended)

```bash
# From the cynex-codearena directory
docker compose -f compiler-engine/docker-compose.yml up -d

# Check health
curl http://localhost:2000/api/v2/runtimes
```

### Option 2: Docker Run

```bash
docker run \
    --privileged \
    -v $PWD/compiler-engine/piston:/piston \
    -dit \
    -p 2000:2000 \
    --name cynex-piston \
    ghcr.io/engineer-man/piston
```

## Configuration

Add to `server/.env`:

```env
PISTON_API_URL=http://<piston-host>:2000
PISTON_TIMEOUT_MS=20000
PISTON_WORKER_CONCURRENCY=2
PISTON_MAX_SOURCE_BYTES=65536
PISTON_RUN_TIMEOUT_MS=3000
PISTON_COMPILE_TIMEOUT_MS=10000
PISTON_MEMORY_LIMIT_MB=256
```

No API key is required - Piston is self-hosted and open source.

## Security

- Code execution happens in Isolate sandbox inside Docker
- Linux namespaces, chroot, cgroups for resource limiting
- Outgoing network disabled by default
- Process count capped at 256
- File count capped at 2048
- Temporary space cleaned after each execution
- Each submission runs as a different unprivileged user
- Each submission has isolated Linux namespaces
- Runtime capped at 3 seconds (CPU and wall time)
- Memory limit configurable (default 256 MB)
- Stdout capped to prevent output bombs

## License

Piston is licensed under the MIT License.
See: https://github.com/engineer-man/piston/blob/master/license

## Windows Development

On Windows, Docker Desktop with WSL2 backend is required to run Piston locally.
If Docker is not available, configure `PISTON_API_URL` to point to a remote
self-hosted Piston server. Do not attempt local execution without Docker.
