/**
 * Simple circuit breaker for external service calls (Judge0, AI providers, SMTP).
 * States: CLOSED (healthy) -> OPEN (failing, short-circuit) -> HALF_OPEN (testing recovery).
 */
export type CircuitState = "CLOSED" | "OPEN" | "HALF_OPEN";

interface BreakerOptions {
  failureThreshold: number;      // consecutive failures to open
  resetTimeoutMs: number;        // time before trying half-open
}

const DEFAULT_OPTIONS: BreakerOptions = {
  failureThreshold: 5,
  resetTimeoutMs: 30_000,
};

export class CircuitBreaker {
  private state: CircuitState = "CLOSED";
  private failures = 0;
  private lastFailureTime = 0;
  private readonly options: BreakerOptions;
  private readonly name: string;

  constructor(name: string, options: Partial<BreakerOptions> = {}) {
    this.name = name;
    this.options = { ...DEFAULT_OPTIONS, ...options };
  }

  getState(): CircuitState {
    this.maybeReset();
    return this.state;
  }

  isOpen(): boolean {
    return this.getState() === "OPEN";
  }

  async execute<T>(fn: () => Promise<T>): Promise<T> {
    if (this.isOpen()) {
      throw new Error(`Circuit breaker ${this.name} is OPEN (service unavailable)`);
    }

    try {
      const result = await fn();
      this.onSuccess();
      return result;
    } catch (err) {
      this.onFailure();
      throw err;
    }
  }

  private maybeReset() {
    if (this.state === "OPEN" && Date.now() - this.lastFailureTime > this.options.resetTimeoutMs) {
      this.state = "HALF_OPEN";
    }
  }

  private onSuccess() {
    this.failures = 0;
    this.state = "CLOSED";
  }

  private onFailure() {
    this.failures += 1;
    this.lastFailureTime = Date.now();
    if (this.failures >= this.options.failureThreshold) {
      this.state = "OPEN";
    }
  }
}

/** Registry of named circuit breakers for external services. */
const breakers = new Map<string, CircuitBreaker>();

export function getCircuitBreaker(name: string, options?: Partial<BreakerOptions>): CircuitBreaker {
  let b = breakers.get(name);
  if (!b) {
    b = new CircuitBreaker(name, options);
    breakers.set(name, b);
  }
  return b;
}

export function getAllBreakerStates() {
  const out: Record<string, CircuitState> = {};
  for (const [name, b] of breakers) {
    out[name] = b.getState();
  }
  return out;
}

export function resetBreaker(name: string) {
  const b = breakers.get(name);
  if (b) {
    (b as any).state = "CLOSED";
    (b as any).failures = 0;
  }
}
