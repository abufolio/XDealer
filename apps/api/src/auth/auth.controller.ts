import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Inject,
  Optional,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  UnauthorizedException,
} from '@nestjs/common';

import { CurrentAuth } from '../common/auth-context.js';
import type { AuthContext } from '../common/auth-context.js';
import { AuthenticatedOnly } from '../common/permissions.decorator.js';
import { AuthProfileService } from './auth-profile.service.js';
import { CredentialIssuanceService } from './credential-issuance.service.js';
import { OtpAuthService } from './otp.service.js';
import { Public } from './public.decorator.js';
import { OtpRequestDto } from './dto/otp-request.dto.js';
import { OtpVerifyDto } from './dto/otp-verify.dto.js';
import { CompleteRegistrationDto } from './dto/complete-registration.dto.js';
import { SessionService } from './session.service.js';

function invalidToken(): never {
  throw new UnauthorizedException({ code: 'AUTH_INVALID_TOKEN' });
}

/**
 * Read the refresh token from the JSON body only. The value is an opaque
 * non-browser credential; cookie transport is not implemented in this
 * milestone. Malformed input maps to the normalized 401 response.
 */
function extractRefreshToken(body: unknown): unknown {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    invalidToken();
  }
  const descriptor = Object.getOwnPropertyDescriptor(body, 'refreshToken');
  if (
    descriptor === undefined ||
    !Object.hasOwn(descriptor, 'value') ||
    typeof descriptor.value !== 'string'
  ) {
    invalidToken();
  }
  return descriptor.value;
}

/**
 * Session control and refresh routes.
 *
 * Logout routes require the global AuthGuard. The refresh route is public only
 * because the caller has no access token yet: it accepts only an opaque
 * refresh token in the body and validates it inside the service. Responses
 * never include token hashes, session internals, key ids or crypto errors.
 */
@Controller('auth')
export class AuthController {
  constructor(
    @Inject(SessionService) private readonly sessions: SessionService,
    @Optional()
    @Inject(CredentialIssuanceService)
    private readonly credentials?: CredentialIssuanceService,
    @Optional()
    @Inject(OtpAuthService)
    private readonly otp?: OtpAuthService,
    @Optional()
    @Inject(AuthProfileService)
    private readonly profile?: AuthProfileService,
  ) {}

  /**
   * Minimal self-profile and effective platform capabilities (ODR-ADMIN-10).
   * The user id comes only from the trusted authenticated principal.
   */
  @AuthenticatedOnly()
  @Get('me')
  @Header('Cache-Control', 'no-store')
  @Header('Pragma', 'no-cache')
  async me(@CurrentAuth() auth: AuthContext): Promise<{
    data: { id: string; permissions: string[] };
  }> {
    if (this.profile === undefined) {
      throw new ForbiddenException();
    }
    return { data: await this.profile.getCurrentProfile(auth.userId) };
  }

  /** Request an OTP for phone authentication. */
  @Public()
  @Post('otp/request')
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  async requestOtp(
    @Body() body: OtpRequestDto,
    @Req() request: { ip?: string; headers?: Record<string, unknown> },
  ): Promise<{ data: { expiresIn: number } }> {
    if (this.otp === undefined) {
      invalidToken();
    }
    const userAgent = typeof request.headers?.['user-agent'] === 'string' ? request.headers['user-agent'] : undefined;
    const result = await this.otp.requestOtp({
      phone: body.phone,
      ...(request.ip === undefined ? {} : { ip: request.ip }),
      ...(userAgent === undefined ? {} : { userAgent }),
    });
    return { data: result };
  }

  /** Verify an OTP and receive a short-lived verification grant. */
  @Public()
  @Post('otp/verify')
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  async verifyOtp(
    @Body() body: OtpVerifyDto,
    @Req() request: { ip?: string; headers?: Record<string, unknown> },
  ): Promise<{ data: { grant: string; expiresIn: number } }> {
    if (this.otp === undefined) {
      invalidToken();
    }
    const userAgent = typeof request.headers?.['user-agent'] === 'string' ? request.headers['user-agent'] : undefined;
    const result = await this.otp.verifyOtp({
      phone: body.phone,
      code: body.code,
      ...(request.ip === undefined ? {} : { ip: request.ip }),
      ...(userAgent === undefined ? {} : { userAgent }),
    });
    return { data: result };
  }

  /** Complete registration or login using a verification grant. */
  @Public()
  @Post('complete')
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  async complete(
    @Body() body: CompleteRegistrationDto,
    @Req() request: { ip?: string; headers?: Record<string, unknown> },
  ): Promise<{
    data: { accessToken: string; refreshToken: string; tokenType: 'Bearer'; expiresIn: number };
  }> {
    if (this.otp === undefined) {
      invalidToken();
    }
    const userAgent = typeof request.headers?.['user-agent'] === 'string' ? request.headers['user-agent'] : undefined;
    const result = await this.otp.complete({
      grant: body.grant,
      ...(body.fullName === undefined ? {} : { fullName: body.fullName }),
      ...(request.ip === undefined ? {} : { ip: request.ip }),
      ...(userAgent === undefined ? {} : { userAgent }),
    });
    return { data: result };
  }

  /**
   * Rotate a refresh token. This contract is for non-browser clients and a
   * future server-side BFF; browser cookie transport is not implemented.
   */
  @Public()
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  @Header('Pragma', 'no-cache')
  async refresh(@Body() body: unknown): Promise<{
    data: {
      accessToken: string;
      refreshToken: string;
      tokenType: 'Bearer';
      expiresIn: number;
    };
  }> {
    const token = extractRefreshToken(body);
    if (this.credentials === undefined) {
      invalidToken();
    }
    const issued = await this.credentials.rotateRefreshToken(token);
    return {
      data: {
        accessToken: issued.accessToken,
        refreshToken: issued.refreshToken,
        tokenType: issued.tokenType,
        expiresIn: issued.expiresIn,
      },
    };
  }

  /** Revoke the current session (and its refresh-token family). */
  @AuthenticatedOnly()
  @Post('logout')
  @HttpCode(HttpStatus.NO_CONTENT)
  async logout(@CurrentAuth() auth: AuthContext): Promise<void> {
    await this.sessions.logoutCurrentSession(auth.userId, auth.sessionId);
  }

  /** Revoke every active session owned by the authenticated user. */
  @AuthenticatedOnly()
  @Post('logout-all')
  @HttpCode(HttpStatus.NO_CONTENT)
  async logoutAll(@CurrentAuth() auth: AuthContext): Promise<void> {
    await this.sessions.revokeAllSessions(auth.userId);
  }

  /** Revoke one named session only when it belongs to the caller. */
  @AuthenticatedOnly()
  @Delete('sessions/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  async revokeSession(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) sessionId: string,
  ): Promise<void> {
    await this.sessions.revokeOwnedSession(auth.userId, sessionId);
  }
}
