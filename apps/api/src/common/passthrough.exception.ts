import { HttpException } from '@nestjs/common';

/**
 * Exception whose body is already a client contract and must not be wrapped in
 * the error envelope.
 *
 * Today only the readiness probe uses it: `GET /health/ready` answers 503 with
 * `{ status: 'not_ready', dependencies: {...} }`, a fixed machine body that a
 * load balancer reads. The status and body stay exactly as before.
 */
export class PassthroughHttpException extends HttpException {}
