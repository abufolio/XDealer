import {
  apiClient,
  type ApiClient,
  type ApiMethodOptions,
} from './client';
import type { CompanyStatus, PageEnvelope } from './contracts';

export interface AdminCompany {
  readonly id: string;
  readonly name: string;
  readonly type: 'dealer';
  readonly status: CompanyStatus;
  readonly regionId: string | null;
  readonly logoUrl: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface AdminCompanyListMeta {
  readonly page: number;
  readonly limit: number;
  readonly total: number;
  readonly totalPages: number;
}

export type AdminCompanySortField = 'createdAt' | 'updatedAt' | 'name';
export type AdminCompanySortOrder = 'asc' | 'desc';

export interface ListAdminCompaniesQuery {
  readonly page?: number;
  readonly limit?: number;
  readonly q?: string;
  readonly status?: CompanyStatus;
  readonly regionId?: string;
  readonly sortBy?: AdminCompanySortField;
  readonly sortOrder?: AdminCompanySortOrder;
}

export type AdminCompanyListResponse = PageEnvelope<AdminCompany>;

function resolveClient(options?: ApiMethodOptions): ApiClient {
  return options?.client ?? apiClient;
}

export async function listAdminCompanies(
  query: ListAdminCompaniesQuery = {},
  options?: ApiMethodOptions,
): Promise<AdminCompanyListResponse> {
  const client = resolveClient(options);
  const queryParams: Record<string, string | number | undefined> = {
    page: query.page,
    limit: query.limit,
    q: query.q,
    status: query.status,
    regionId: query.regionId,
    sortBy: query.sortBy,
    sortOrder: query.sortOrder,
  };
  return client.request<AdminCompanyListResponse>('/admin/companies', {
    method: 'GET',
    query: queryParams,
    signal: options?.signal,
  });
}
