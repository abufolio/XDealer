import { Controller, Get, Inject } from '@nestjs/common';
import type { LivenessResponse, ReadinessResponse } from '@xdealer/shared';

import { Public } from '../auth/public.decorator.js';
import { PassthroughHttpException } from '../common/passthrough.exception.js';
import { PrismaService } from '../prisma/prisma.service.js';

/** Upper bound for the readiness ping so a probe returns instead of hanging. */
export const READINESS_QUERY_TIMEOUT_MS = 1000;

/**
 * Liveness and readiness probes.
 *
 * `GET /api/v1/health` reports process liveness only and never touches a
 * dependency. `GET /health/ready` checks the database only, with a bounded
 * `READINESS_QUERY_TIMEOUT_MS` ping. Storage is reported as an optional
 * capability and never blocks core readiness. The contract is documented in
 * `docs/infrastructure/DEPLOYMENT.md` §6.
 */
@Public()
@Controller()
export class HealthController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  @Get('health')
  liveness(): LivenessResponse {
    return { status: 'ok', service: 'xdealer-api' };
  }

  @Get('health/ready')
  async readiness(): Promise<ReadinessResponse> {
    const database = (await this.databaseReachable()) ? 'ok' : 'unavailable';
    const body: ReadinessResponse = {
      status: database === 'ok' ? 'ready' : 'not_ready',
      // Storage is reported separately and never blocks core readiness.
      dependencies: { database, storage: 'not_configured' },
    };
    if (database !== 'ok') {
      // The body is a fixed machine contract, so the error envelope is skipped.
      throw new PassthroughHttpException(body, 503);
    }
    return body;
  }

  private async databaseReachable(): Promise<boolean> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const query = this.prisma.$queryRaw`SELECT 1`.then(
        () => true,
        () => false,
      );
      const timeout = new Promise<boolean>((resolve) => {
        timer = setTimeout(() => resolve(false), READINESS_QUERY_TIMEOUT_MS);
        timer.unref();
      });
      return await Promise.race([query, timeout]);
    } finally {
      if (timer !== undefined) {
        clearTimeout(timer);
      }
    }
  }
}
