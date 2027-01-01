import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Post,
  Req,
  Res,
  UnsupportedMediaTypeException,
  UseGuards,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ThrottlerGuard } from '@nestjs/throttler';
import type { Response } from 'express';
import type { ApiEnvironment } from '../config/environment';
import { capabilitiesFor, Public, RequireCapability } from './access';
import { authenticatedSession, type AuthRequest } from './auth.guard';
import { AuthService } from './auth.service';
import { isPasswordInput, normalizeEmail } from './credentials';
import { csrfTokenFor, readSessionToken, sessionCookie } from './session-token';

@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly config: ConfigService<ApiEnvironment, true>,
  ) {}

  @Post('login')
  @Public()
  @UseGuards(ThrottlerGuard)
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  async login(
    @Body() input: unknown,
    @Req() request: AuthRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    if (!request.is('application/json')) {
      throw new UnsupportedMediaTypeException(
        'Use an application/json request',
      );
    }
    if (!input || typeof input !== 'object') {
      throw new BadRequestException('A valid email and password are required');
    }
    const { email: emailInput, password } = input as Record<string, unknown>;
    const email = normalizeEmail(emailInput);
    if (!email || !isPasswordInput(password)) {
      throw new BadRequestException('A valid email and password are required');
    }

    const cookie = sessionCookie(
      this.config.get('APP_ORIGIN', { infer: true }),
    );
    const previousToken = readSessionToken(request.headers.cookie, cookie.name);
    const { user, token, expiresAt } = await this.auth.login(
      email,
      password,
      previousToken,
    );
    response.cookie(cookie.name, token, {
      ...cookie.options,
      expires: expiresAt,
    });
    return { user, expiresAt, csrfToken: csrfTokenFor(token) };
  }

  @Get('me')
  @RequireCapability('session:read')
  @Header('Cache-Control', 'no-store')
  me(@Req() request: AuthRequest) {
    const { user, expiresAt, csrfToken } = authenticatedSession(request);
    return {
      user: { id: user.id, email: user.email, role: user.role },
      expiresAt,
      csrfToken,
      capabilities: capabilitiesFor(user.role, user.expenseEntry),
    };
  }

  @Post('logout')
  @RequireCapability('session:revoke-own')
  @HttpCode(204)
  @Header('Cache-Control', 'no-store')
  async logout(
    @Req() request: AuthRequest,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    const { id, user } = authenticatedSession(request);
    await this.auth.logout(id, user.id);
    const cookie = sessionCookie(
      this.config.get('APP_ORIGIN', { infer: true }),
    );
    response.clearCookie(cookie.name, cookie.options);
  }
}
