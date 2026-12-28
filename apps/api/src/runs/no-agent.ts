import { SnaptripError } from '@snaptrip/shared';
import { Agent } from './agent.js';

/** Stands in until a model is configured, so that everything done by hand still works. */
export class NoAgent extends Agent {
  async work(): Promise<never> {
    throw new SnaptripError(
      'UPSTREAM_DEGRADED',
      'Koper is not available right now. You can still edit the plan by hand',
    );
  }
}
