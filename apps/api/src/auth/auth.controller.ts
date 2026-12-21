import {
  Body,
  Controller,
  Delete,
  Header,
  HttpCode,
  HttpStatus,
  Inject,
  Optional,
  Param,
  ParseUUIDPipe,
  Post,
  UnauthorizedException,
} from '@nestjs/common';

import { CurrentAuth } from '../common/auth-context.js';
import type { AuthContext } from '../common/auth-context.js';
import { AuthenticatedOnly } from '../common/permissions.decorator.js';
import { CredentialIssuanceService } from './credential-issuance.service.js';
import { Public } from './public.decorator.js';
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
  ) {}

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
