import type { Db, Tx } from './db.js';

/** One transaction, and what may only happen once it is stored. */
export interface Unit {
  tx: Tx;
  /** For announcing or starting what was written. Runs in order, after the commit. */
  onCommit(action: () => void): void;
}

export class Units {
  constructor(private readonly db: Db) {}

  /** Never call a provider or a model in here: the traveler's own edits wait for the same lock. */
  async run<T>(work: (unit: Unit) => Promise<T>): Promise<T> {
    const actions: (() => void)[] = [];
    const result = await this.db
      .transaction()
      .execute((tx) => work({ tx, onCommit: (action) => void actions.push(action) }));
    for (const action of actions) action();
    return result;
  }
}
