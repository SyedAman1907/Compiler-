import { env } from "../config/env";

class EngineMetricsService {
  private paused = !env.COMPILER_EXECUTION_ENABLED;
  private activeContainers = 0;
  private completedExecutions = 0;
  private failedExecutions = 0;
  private totalExecTimeMs = 0;
  private lastSuccessfulExecutionAt: string | null = null;
  private languageCounts: Record<string, number> = {
    C: 0,
    CPP: 0,
    JAVA: 0,
    PYTHON: 0,
    JAVASCRIPT: 0,
  };

  isExecutionEnabled(): boolean {
    return !this.paused;
  }

  pause(): void {
    this.paused = true;
  }

  resume(): void {
    this.paused = false;
  }

  incrementActive(): boolean {
    if (this.activeContainers >= env.COMPILER_MAX_CONCURRENT_CONTAINERS) {
      return false;
    }
    this.activeContainers++;
    return true;
  }

  decrementActive(): void {
    this.activeContainers = Math.max(0, this.activeContainers - 1);
  }

  recordExecution(language: string, success: boolean, executionTimeMs: number): void {
    if (success) {
      this.completedExecutions++;
      this.lastSuccessfulExecutionAt = new Date().toISOString();
    } else {
      this.failedExecutions++;
    }
    this.totalExecTimeMs += Math.max(0, executionTimeMs);
    this.languageCounts[language] = (this.languageCounts[language] || 0) + 1;
  }

  getSnapshot() {
    const total = this.completedExecutions + this.failedExecutions;
    return {
      executionEnabled: this.isExecutionEnabled(),
      paused: this.paused,
      activeContainers: this.activeContainers,
      maxConcurrentContainers: env.COMPILER_MAX_CONCURRENT_CONTAINERS,
      completedExecutions: this.completedExecutions,
      failedExecutions: this.failedExecutions,
      averageExecutionTimeMs: total > 0 ? Math.round(this.totalExecTimeMs / total) : 0,
      lastSuccessfulExecutionAt: this.lastSuccessfulExecutionAt,
      languageCounts: { ...this.languageCounts },
    };
  }
}

export const metricsService = new EngineMetricsService();
