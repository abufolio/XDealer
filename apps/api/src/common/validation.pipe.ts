/**
 * Global validation foundation.
 *
 * `class-validator` DTOs are the documented contract
 * (`docs/api/API_CONVENTIONS.md` §7, `docs/architecture/BACKEND_ARCHITECTURE.md`
 * §4). This file only configures the pipe and maps validator errors onto the
 * shared envelope; it adds no DTO and no business module.
 *
 * Error mapping (`docs/backend/ERROR_HANDLING.md` §4):
 *   { code: 'VALIDATION_FAILED', message: 'Request validation failed.',
 *     details: [{ field: 'phone', issue: 'pattern' }] }
 *
 * The `issue` is the class-validator constraint name, not its message, so a
 * submitted value cannot reach the client through the message.
 */

import { BadRequestException, ValidationPipe } from '@nestjs/common';
import type { ValidationError } from 'class-validator';

import { VALIDATION_ERROR_CODE, VALIDATION_ERROR_MESSAGE } from './api-error.js';
import type { ApiErrorDetail } from './api-error.js';

const MAX_DETAILS = 20;
const SAFE_FIELD = /^[A-Za-z0-9_[\]-][A-Za-z0-9_.\[\]-]{0,119}$/;
const SAFE_ISSUE = /^[A-Za-z0-9_-]{1,64}$/;

export function toValidationDetails(
  errors: readonly ValidationError[],
  limit = MAX_DETAILS,
): ApiErrorDetail[] {
  const details: ApiErrorDetail[] = [];

  const walk = (error: ValidationError, parent: string): void => {
    if (details.length >= limit) {
      return;
    }
    const property = typeof error.property === 'string' ? error.property : '';
    const field = parent === '' ? property : `${parent}.${property}`;

    for (const issue of Object.keys(error.constraints ?? {})) {
      if (details.length >= limit) {
        return;
      }
      if (SAFE_FIELD.test(field) && SAFE_ISSUE.test(issue)) {
        details.push({ field, issue });
      }
    }

    for (const child of error.children ?? []) {
      walk(child, field);
    }
  };

  for (const error of errors) {
    walk(error, '');
  }

  return details;
}

export function createValidationPipe(): ValidationPipe {
  return new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
    // Values are never echoed: no `target`, no `value`, no raw constraint text.
    validationError: { target: false, value: false },
    transformOptions: { enableImplicitConversion: false },
    errorFormat: 'list',
    exceptionFactory: (errors: ValidationError[]) => {
      const details = toValidationDetails(errors);
      return new BadRequestException({
        code: VALIDATION_ERROR_CODE,
        message: VALIDATION_ERROR_MESSAGE,
        ...(details.length === 0 ? {} : { details }),
      });
    },
  });
}
