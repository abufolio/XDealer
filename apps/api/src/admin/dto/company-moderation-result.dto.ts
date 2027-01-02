import type { Company } from '../../generated/prisma/client.js';
import type { CompanyStatus } from '../../generated/prisma/enums.js';

/**
 * Minimal allowlisted response for the five moderation mutations
 * (`ODR-ADMIN-04`, `ODR-ADMIN-11`).
 *
 * Only the company id and the resulting status leave the HTTP boundary. Every
 * field is copied explicitly, so new Prisma fields are never serialized by
 * default and raw `Company` entities and their sensitive fields are never
 * returned.
 */
export interface CompanyModerationResultDto {
  readonly id: string;
  readonly status: CompanyStatus;
}

export interface CompanyModerationResponseDto {
  readonly data: CompanyModerationResultDto;
}

export function toCompanyModerationResponse(
  company: Pick<Company, 'id' | 'status'>,
): CompanyModerationResponseDto {
  const data: CompanyModerationResultDto = {
    id: company.id,
    status: company.status,
  };
  return { data };
}
