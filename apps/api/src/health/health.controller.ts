import { Controller, Get } from '@nestjs/common';
import type { LivenessResponse, ReadinessResponse } from '@xdealer/shared';

import { PassthroughHttpException } from '../common/passthrough.exception.js';

@Controller()
export class HealthController {
  @Get('health')
  liveness(): LivenessResponse {
    return { status: 'ok', service: 'xdealer-api' };
  }

  @Get('health/ready')
  readiness(): ReadinessResponse {
    // Stage 1 bootstrap: no database client exists yet, so readiness cannot be
    // claimed. Storage is reported separately and never blocks core readiness.
    // The body is a fixed machine contract, so the error envelope is skipped.
    const body: ReadinessResponse = {
      status: 'not_ready',
      dependencies: { database: 'not_configured', storage: 'not_configured' },
    };
    throw new PassthroughHttpException(body, 503);
  }
}
