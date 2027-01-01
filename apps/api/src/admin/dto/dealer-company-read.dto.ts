import type { CompanyStatus } from '../../generated/prisma/enums.js';
import { maskPhone, maskStir } from '../../common/data-masking.js';

export interface DealerCompanySummaryDto {
  readonly id: string;
  readonly name: string;
  readonly type: 'dealer';
  readonly status: CompanyStatus;
  readonly regionId: string | null;
  readonly logoUrl: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface DealerCompanyDetailDto extends DealerCompanySummaryDto {
  readonly maskedPhone: string | null;
  readonly maskedStir: string | null;
}

export interface DealerCompanyListMetaDto {
  readonly page: number;
  readonly limit: number;
  readonly total: number;
  readonly totalPages: number;
}

export interface DealerCompanyListEnvelope {
  readonly data: DealerCompanySummaryDto[];
  readonly meta: DealerCompanyListMetaDto;
}

export interface DealerCompanyDetailEnvelope {
  readonly data: DealerCompanyDetailDto;
}

/** Repository projection for the list query. Sensitive columns are not selected. */
export interface DealerCompanySummaryRow {
  readonly id: string;
  readonly name: string;
  readonly type: string;
  readonly status: CompanyStatus;
  readonly regionId: string | null;
  readonly logoUrl: string | null;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

/** Repository projection for the detail query. Only needed columns are selected. */
export interface DealerCompanyDetailRow extends DealerCompanySummaryRow {
  readonly stir: string | null;
  readonly dealer: { readonly phone: string | null } | null;
}

function toIsoTimestamp(value: Date): string {
  if (!(value instanceof Date) || !Number.isFinite(value.getTime())) {
    throw new Error('Invalid company timestamp.');
  }
  return value.toISOString();
}

/**
 * Explicit allowlisted mapper. No object spread and no raw entity fields.
 */
export function toDealerCompanySummaryDto(
  row: DealerCompanySummaryRow,
): DealerCompanySummaryDto {
  return {
    id: row.id,
    name: row.name,
    type: 'dealer',
    status: row.status,
    regionId: row.regionId,
    logoUrl: row.logoUrl,
    createdAt: toIsoTimestamp(row.createdAt),
    updatedAt: toIsoTimestamp(row.updatedAt),
  };
}

export function toDealerCompanyDetailDto(
  row: DealerCompanyDetailRow,
): DealerCompanyDetailDto {
  return {
    id: row.id,
    name: row.name,
    type: 'dealer',
    status: row.status,
    regionId: row.regionId,
    logoUrl: row.logoUrl,
    createdAt: toIsoTimestamp(row.createdAt),
    updatedAt: toIsoTimestamp(row.updatedAt),
    maskedPhone: maskPhone(row.dealer?.phone ?? null),
    maskedStir: maskStir(row.stir),
  };
}
