import {
  type CanActivate,
  type ExecutionContext,
  Injectable,
  SetMetadata,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { AuthService } from './auth.service.js';

const PUBLIC_KEY = 'energy:public';

/** Belépés nélkül is elérhető végpont (állapot, belépés). */
export const Public = () => SetMetadata(PUBLIC_KEY, true);

/** Bekapcsolt jelszóvédelemnél minden API-végpont belépést kér, kivéve a @Public jelűeket. */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly auth: AuthService,
    private readonly reflector: Reflector,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    if (!this.auth.enabled || context.getType() !== 'http') return true;
    const isPublic = this.reflector.getAllAndOverride<boolean>(PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;
    const request = context.switchToHttp().getRequest<Request>();
    if (this.auth.isAuthenticatedRequest(request)) return true;
    throw new UnauthorizedException('Belépés szükséges');
  }
}
