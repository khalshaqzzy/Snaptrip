import type { Runtime } from './runtime.js';

/**
 * Answers kept in memory for a while. Requests for the same key at the same time share one call.
 * For content that may not be stored, this is the only place it stays in.
 */
export class Memo<T> {
  private readonly entries = new Map<string, { until: number; value: Promise<T> }>();

  constructor(
    private readonly runtime: Runtime,
    private readonly maxEntries: number,
  ) {}

  /** `keepMs` can depend on the answer, so a failure is asked again sooner. */
  get(key: string, load: () => Promise<T>, keepMs: (value: T) => number): Promise<T> {
    const known = this.peek(key);
    if (known) return known;
    const entry = { until: Infinity, value: load() };
    this.put(key, entry);
    entry.value.then(
      (value) => (entry.until = this.runtime.now().getTime() + keepMs(value)),
      () => this.entries.get(key) === entry && this.entries.delete(key),
    );
    return entry.value;
  }

  /** What is there, without asking anyone. */
  peek(key: string): Promise<T> | undefined {
    const entry = this.entries.get(key);
    if (!entry) return undefined;
    if (entry.until > this.runtime.now().getTime()) return entry.value;
    this.entries.delete(key);
    return undefined;
  }

  private put(key: string, entry: { until: number; value: Promise<T> }): void {
    this.entries.set(key, entry);
    // The oldest goes first.
    if (this.entries.size > this.maxEntries) {
      this.entries.delete(this.entries.keys().next().value!);
    }
  }
}

/** Runs at most `max` calls at a time; the others wait their turn. */
export class Lane {
  private running = 0;
  private readonly waiting: (() => void)[] = [];

  constructor(private readonly max: number) {}

  async run<T>(work: () => Promise<T>): Promise<T> {
    if (this.running >= this.max) await new Promise<void>((next) => this.waiting.push(next));
    else this.running += 1;
    try {
      return await work();
    } finally {
      const next = this.waiting.shift();
      if (next) next();
      else this.running -= 1;
    }
  }
}
