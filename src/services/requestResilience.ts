export interface RetryPolicy {
  maxRetries: number;
  delaysMs: readonly number[];
  random?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

export async function retryTransient<T>(
  operation: () => Promise<T>,
  isTransient: (error: unknown) => boolean,
  policy: RetryPolicy
): Promise<T> {
  const random = policy.random ?? Math.random;
  const sleep =
    policy.sleep ?? ((ms) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  let retries = 0;

  for (;;) {
    try {
      return await operation();
    } catch (error) {
      if (retries >= policy.maxRetries || !isTransient(error)) throw error;
      const baseDelay = policy.delaysMs[retries] ?? policy.delaysMs.at(-1) ?? 1000;
      const jitteredDelay = Math.round(baseDelay * (0.75 + random() * 0.5));
      retries += 1;
      await sleep(jitteredDelay);
    }
  }
}

/** Deduplicates concurrent work and latches failures until an explicit reset. */
export class RetryCircuit<T> {
  private pending: Promise<T> | null = null;
  private failure: unknown = null;

  get isOpen(): boolean {
    return this.failure !== null;
  }

  run(
    operation: () => Promise<T>,
    isTransient: (error: unknown) => boolean,
    policy: RetryPolicy,
    onFailure?: (error: unknown) => void
  ): Promise<T> {
    if (this.failure !== null) return Promise.reject(this.failure);
    if (this.pending) return this.pending;

    this.pending = retryTransient(operation, isTransient, policy)
      .catch((error: unknown) => {
        this.failure = error;
        onFailure?.(error);
        throw error;
      })
      .finally(() => {
        this.pending = null;
      });
    return this.pending;
  }

  trip(error: unknown): void {
    this.failure = error;
  }

  reset(): void {
    if (this.pending) return;
    this.failure = null;
  }
}
