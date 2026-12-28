import { Controller, Get, Inject, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { SignIn } from './sign-in.js';

@Controller('api/auth/google')
export class CallbackController {
  constructor(@Inject(SignIn) private readonly signIn: SignIn) {}

  @Get('callback')
  async callback(@Req() req: Request, @Res() res: Response): Promise<void> {
    await this.signIn.comeBack(req, res);
  }
}
