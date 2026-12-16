import type { HostConfig } from "dockerode";
import { env } from "../config/env";

export interface ContainerPolicyOptions {
  memoryLimitMb: number;
  maxProcesses: number;
  cpuCores?: number;
}

/**
 * Builds hardened Docker HostConfig for untrusted student code execution.
 * Enforces:
 * - Disabled networking (NetworkMode: "none")
 * - Read-only root filesystem (ReadonlyRootfs: true)
 * - Restricted writable tmpfs for /workspace (exec allowed for compiled binaries) and /tmp
 * - Dropped Linux capabilities + no-new-privileges
 * - CPU, memory, swap, and PID limits
 * - Never mounts host directories or Docker socket
 */
export function buildHardenedHostConfig(opts: ContainerPolicyOptions): HostConfig {
  const memoryBytes = Math.max(64, opts.memoryLimitMb) * 1024 * 1024;
  const nanoCpus = Math.round((opts.cpuCores ?? 0.5) * 1e9);

  // In production, never allow disabling network isolation silently
  const networkDisabled = env.NODE_ENV === "production" ? true : env.COMPILER_NETWORK_DISABLED;

  const hostConfig: HostConfig = {
    NetworkMode: networkDisabled ? "none" : "bridge",
    ReadonlyRootfs: true,
    CapDrop: ["ALL"],
    SecurityOpt: ["no-new-privileges:true"],
    Privileged: false,
    PidsLimit: Math.max(16, opts.maxProcesses),
    Memory: memoryBytes,
    MemorySwap: memoryBytes, // Disable swap expansion
    NanoCpus: nanoCpus,
    AutoRemove: false, // Explicit cleanup in finally block after reading stats/artifacts
    Tmpfs: {
      "/workspace": "rw,exec,nosuid,nodev,size=64m,uid=10001,gid=10001",
      "/tmp": "rw,noexec,nosuid,nodev,size=32m,uid=10001,gid=10001",
    },
  };

  if (env.DOCKER_RUNTIME) {
    hostConfig.Runtime = env.DOCKER_RUNTIME;
  }

  return hostConfig;
}
