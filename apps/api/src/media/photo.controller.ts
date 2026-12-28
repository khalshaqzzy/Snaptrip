import { Controller, Get, Inject, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { Sessions } from '../auth/sessions.js';
import { callerOf } from '../http/router.js';
import { Photos } from './photos.js';

/** Pictures of a draft. They have no public address until the story is published. */
@Controller('api/photos')
export class PhotoController {
  constructor(
    @Inject(Sessions) private readonly sessions: Sessions,
    @Inject(Photos) private readonly photos: Photos,
  ) {}

  @Get(':photoId/preview')
  async preview(@Req() req: Request, @Res() res: Response): Promise<void> {
    const caller = callerOf(req, await this.sessions.read(req.headers.cookie), res);
    const picture = await this.photos.preview(caller.userId, String(req.params.photoId));
    res.writeHead(200, {
      'Content-Type': 'image/webp',
      'Content-Length': picture.length,
      // Its bytes never change, but the next person at this browser must not find them.
      'Cache-Control': 'private, no-cache',
      'X-Content-Type-Options': 'nosniff',
    });
    res.end(picture);
  }
}
