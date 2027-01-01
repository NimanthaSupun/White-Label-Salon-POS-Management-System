import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import type { ApiEnvironment } from '../config/environment';
import {
  hasCapability,
  publicRouteKey,
  requiredCapabilityKey,
  type Capability,
} from './access';
import { AuthService, type AuthUser } from './auth.service';
import {
  csrfTokenFor,
  matchesCsrfToken,
  readSessionToken,
  sessionCookie,
} from './session-token';

export interface AuthRequest extends Request {
  auth?: {
    id: string;
    user: AuthUser & { expenseEntry?: boolean };
    csrfToken: string;
    expiresAt: Date;
  };
}

export function authenticatedSession(request: AuthRequest) {
  if (!request.auth) throw new UnauthorizedException('Authentication required');
  return request.auth;
}

const safeMethods = new Set(['GET', 'HEAD', 'OPTIONS']);

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly config: ConfigService<ApiEnvironment, true>,
    private readonly reflector: Reflector,
    private readonly authService: AuthService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthRequest>();
    const origin = this.config.get('APP_ORIGIN', { infer: true });
    const writes = !safeMethods.has(request.method);
    if (writes && request.header('Origin') !== origin) {
      throw new ForbiddenException('Request origin is not allowed');
    }

    const target = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(publicRouteKey, target))
      return true;

    const token = readSessionToken(
      request.headers.cookie,
      sessionCookie(origin).name,
    );
    if (!token) throw new UnauthorizedException('Authentication required');
    const session = await this.authService.findActiveSession(token);
    if (!session) throw new UnauthorizedException('Authentication required');

    const csrfToken = csrfTokenFor(token);
    if (
      writes &&
      !matchesCsrfToken(request.header('X-CSRF-Token'), csrfToken)
    ) {
      throw new ForbiddenException('CSRF token is invalid or missing');
    }
    const capability = this.reflector.getAllAndOverride<Capability>(
      requiredCapabilityKey,
      target,
    );
    if (
      !capability ||
      !hasCapability(session.user.role, capability, session.user.expenseEntry)
    ) {
      throw new ForbiddenException('Permission denied');
    }

    request.auth = { ...session, csrfToken };
    return true;
  }
}
