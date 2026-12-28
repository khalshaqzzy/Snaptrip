import { Controller, Get, Inject, Req, Res } from '@nestjs/common';
import { encodeRunEvent, SnaptripError } from '@snaptrip/shared';
import type { Request, Response } from 'express';
import { Sessions } from '../auth/sessions.js';
import { callerOf } from '../http/router.js';
import { Runs } from './runs.js';

const SILENCE_MS = 8_000;

@Controller('api/runs')
export class RunStreamController {
  constructor(
    @Inject(Sessions) private readonly sessions: Sessions,
    @Inject(Runs) private readonly runs: Runs,
  ) {}

  /** Server-sent events of one run. Reading them again gives the same ones. */
  @Get(':runId/events')
  async events(@Req() req: Request, @Res() res: Response): Promise<void> {
    const caller = callerOf(req, await this.sessions.read(req.headers.cookie), res);
    const after = Number(req.headers['last-event-id'] ?? req.query.afterSeq ?? 0);
    if (!Number.isSafeInteger(after) || after < 0) {
      throw new SnaptripError('VALIDATION', 'This place in the conversation does not exist');
    }
    const runId = String(req.params.runId);
    const events = await this.runs.stream(caller.userId, runId, after, caller.signal);
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Accel-Buffering': 'no',
      'X-Content-Type-Options': 'nosniff',
    });
    // Shows at once that the connection works, before the first event.
    res.write(': connected\n\n');
    let beat = setInterval(ping, SILENCE_MS);
    function ping() {
      res.write(': still here\n\n');
    }
    try {
      for await (const event of events) {
        clearInterval(beat);
        beat = setInterval(ping, SILENCE_MS);
        if (!res.write(encodeRunEvent(event))) {
          await new Promise<void>((resolve) => {
            res.once('drain', resolve);
            res.once('close', resolve);
          });
        }
      }
    } finally {
      clearInterval(beat);
      res.end();
    }
  }
}
