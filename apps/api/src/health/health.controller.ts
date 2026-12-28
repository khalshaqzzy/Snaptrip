import { Controller, Get, Inject, Res } from '@nestjs/common';
import { createTrip } from '@snaptrip/shared';
import type { Response } from 'express';
import { Readiness } from './readiness.js';

@Controller('api')
export class HealthController {
  constructor(@Inject(Readiness) private readonly readiness: Readiness) {}

  /** The process answers and can load the shared engine. */
  @Get('health')
  health() {
    const ids = { id: 'health', mutationId: 'health', newId: () => 'day' };
    const { schemaVersion } = createTrip(ids);
    return { status: 'ok', release: this.readiness.release, tripSchemaVersion: schemaVersion };
  }

  /** The database can be reached and has every migration of this release, unchanged. */
  @Get('ready')
  async ready(@Res() res: Response): Promise<void> {
    const problem = await this.readiness.check();
    const { release } = this.readiness;
    res.setHeader('Cache-Control', 'no-store');
    res
      .status(problem ? 503 : 200)
      .json(
        problem ? { status: 'not ready', reason: problem, release } : { status: 'ok', release },
      );
  }
}
