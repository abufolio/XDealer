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

/** Detail DTO is the explicit allowlisted read contract (ADMIN-04/ADMIN-08). */
export interface AdminCompanyDetail extends AdminCompany {
  readonly maskedPhone: string | null;
  readonly maskedStir: string | null;
}

export interface AdminCompanyListMeta {
  readonly page: number;
  readonly limit: number;
  readonly total: number;
  readonly totalPages: number;
}

export type AdminCompanySortField = 'createdAt' | 'updatedAt' | 'name';
export type AdminCompanySortOrder = 'asc' | 'desc';

export type AdminModerationAction =
  | 'approve'
  | 'reject'
  | 'suspend'
  | 'restore'
  | 'reconsider';

/** Minimal mutation response contract: `{ data: { id, status } }`. */
export interface AdminModerationResult {
  readonly id: string;
  readonly status: CompanyStatus;
}

export interface AdminModerationOptions extends ApiMethodOptions {
  readonly reason?: string | undefined;
}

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

/** `GET /admin/companies/:companyId` — platform `dealer:read`. */
export async function getAdminCompany(
  companyId: string,
  options?: ApiMethodOptions,
): Promise<{ readonly data: AdminCompanyDetail }> {
  const client = resolveClient(options);
  return client.request<{ readonly data: AdminCompanyDetail }>(
    `/admin/companies/${encodeURIComponent(companyId)}`,
    {
      method: 'GET',
      signal: options?.signal,
    },
  );
}

/**
 * `POST /admin/companies/:companyId/:action` — platform `dealer:moderate`.
 *
 * `reject` and `suspend` require a reason (1–255 characters after trimming).
 * `approve`, `restore` and `reconsider` accept an optional reason; when none is
 * given no request body is sent.
 */
export async function moderateAdminCompany(
  companyId: string,
  action: AdminModerationAction,
  options?: AdminModerationOptions,
): Promise<{ readonly data: AdminModerationResult }> {
  const client = resolveClient(options);
  const body =
    options?.reason === undefined ? undefined : { reason: options.reason };
  return client.request<{ readonly data: AdminModerationResult }>(
    `/admin/companies/${encodeURIComponent(companyId)}/${action}`,
    {
      method: 'POST',
      ...(body === undefined ? {} : { body }),
      signal: options?.signal,
    },
  );
}
