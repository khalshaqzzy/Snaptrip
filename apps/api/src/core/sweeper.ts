import type { OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import type { Log } from './log.js';
import { HOUR_MS } from './runtime.js';

export interface Sweep {
  name: string;
  run: () => Promise<void>;
}

/** Deletes what has passed its time, once at the start and then every hour. */
export class Sweeper implements OnApplicationBootstrap, OnApplicationShutdown {
  private timer: NodeJS.Timeout | undefined;

  constructor(
    private readonly log: Log,
    private readonly sweeps: SweepList,
  ) {}

  onApplicationBootstrap(): void {
    void this.sweep();
    this.timer = setInterval(() => void this.sweep(), HOUR_MS);
    this.timer.unref();
  }

  onApplicationShutdown(): void {
    clearInterval(this.timer);
  }

  async sweep(): Promise<void> {
    for (const { name, run } of this.sweeps.all) {
      try {
        await run();
      } catch (error) {
        this.log.error('sweep failed', error, { sweep: name });
      }
    }
  }
}

export class SweepList {
  constructor(readonly all: readonly Sweep[]) {}
}
