import type { Company } from '../generated/prisma/client.js';

export interface CompanyEnvelope {
  readonly data: Company;
}

export interface CompanyListMeta {
  readonly page: number;
  readonly limit: number;
  readonly total: number;
  readonly totalPages: number;
}

export interface CompanyListEnvelope {
  readonly data: Company[];
  readonly meta: CompanyListMeta;
}
