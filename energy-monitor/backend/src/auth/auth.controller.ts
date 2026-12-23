import type { AuthStatus } from '@energy-monitor/shared';
import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpException,
  HttpStatus,
  Post,
  Req,
  Res,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { Public } from './auth.guard.js';
import { AuthService } from './auth.service.js';
import { SESSION_COOKIE } from './session.js';

function isHttps(req: Request): boolean {
  const proto = req.headers['x-forwarded-proto'];
  return (
    req.secure ||
    (typeof proto === 'string' && proto.split(',')[0].trim() === 'https')
  );
}

@Controller('auth')
@Public()
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Get('status')
  status(@Req() req: Request): AuthStatus {
    return {
      enabled: this.auth.enabled,
      authenticated: this.auth.isAuthenticatedRequest(req),
    };
  }

  @Post('login')
  @HttpCode(HttpStatus.NO_CONTENT)
  login(
    @Body() body: { password?: unknown },
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): void {
    if (!this.auth.enabled) return;
    const password = typeof body?.password === 'string' ? body.password : '';
    const result = this.auth.login(
      password,
      req.ip ?? req.socket.remoteAddress ?? 'ismeretlen',
    );
    if (!result.ok) {
      if (result.retryAfterMs > 0) {
        res.setHeader(
          'Retry-After',
          String(Math.ceil(result.retryAfterMs / 1000)),
        );
        throw new HttpException(
          'Túl sok sikertelen próbálkozás, próbáld később',
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
      throw new UnauthorizedException('Hibás jelszó');
    }
    res.cookie(SESSION_COOKIE, result.token, {
      httpOnly: true,
      sameSite: 'strict',
      secure: isHttps(req),
      path: '/',
      maxAge: this.auth.sessionMaxAgeSeconds * 1000,
    });
  }

  @Post('logout')
  @HttpCode(HttpStatus.NO_CONTENT)
  logout(@Req() req: Request, @Res({ passthrough: true }) res: Response): void {
    res.clearCookie(SESSION_COOKIE, {
      httpOnly: true,
      sameSite: 'strict',
      secure: isHttps(req),
      path: '/',
    });
  }
}
