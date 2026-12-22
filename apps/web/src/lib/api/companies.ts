import {
  apiClient,
  type ApiClient,
  type ApiMethodOptions,
} from './client';
import type {
  CompanyStatus,
  CompanyType,
  DataEnvelope,
  PageEnvelope,
} from './contracts';

/** Wire shape of a company row returned by the Companies controller. */
export interface Company {
  readonly id: string;
  readonly type: CompanyType;
  readonly name: string;
  readonly stir: string | null;
  readonly legalAddress: string | null;
  readonly regionId: string | null;
  readonly districtId: string | null;
  readonly logoUrl: string | null;
  readonly description: string | null;
  readonly status: CompanyStatus;
  readonly verifiedAt: string | null;
  readonly verifiedBy: string | null;
  readonly suspendedAt: string | null;
  readonly suspendedReason: string | null;
  readonly primaryUserId: string;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly deletedAt: string | null;
}

export interface ListCompaniesQuery {
  readonly page?: number | undefined;
  readonly limit?: number | undefined;
}

export interface CreateCompanyInput {
  readonly type: CompanyType;
  readonly name: string;
  readonly stir?: string | undefined;
  readonly legalAddress?: string | null | undefined;
  readonly regionId?: string | null | undefined;
  readonly districtId?: string | null | undefined;
  readonly logoUrl?: string | null | undefined;
  readonly description?: string | null | undefined;
}

function resolveClient(options?: ApiMethodOptions): ApiClient {
  return options?.client ?? apiClient;
}

/** `GET /companies` — authenticated; scoped to companies owned by the caller. */
export async function listCompanies(
  query: ListCompaniesQuery = {},
  options?: ApiMethodOptions,
): Promise<PageEnvelope<Company>> {
  const client = resolveClient(options);
  return client.request<PageEnvelope<Company>>('/companies', {
    method: 'GET',
    query: { page: query.page, limit: query.limit },
    signal: options?.signal,
  });
}

/** `GET /companies/:id` — authenticated; returns 404 outside the caller's scope. */
export async function getCompany(
  companyId: string,
  options?: ApiMethodOptions,
): Promise<Company> {
  const client = resolveClient(options);
  const response = await client.request<DataEnvelope<Company>>(
    `/companies/${encodeURIComponent(companyId)}`,
    { method: 'GET', signal: options?.signal },
  );
  return response.data;
}

/**
 * `POST /companies` — authenticated. Returns 201 with the created company.
 * New companies start in the server-managed `pending` status.
 */
export async function createCompany(
  input: CreateCompanyInput,
  options?: ApiMethodOptions,
): Promise<Company> {
  const client = resolveClient(options);
  const body: Record<string, unknown> = {
    type: input.type,
    name: input.name,
  };
  if (input.stir !== undefined) body['stir'] = input.stir;
  if (input.legalAddress !== undefined) body['legalAddress'] = input.legalAddress;
  if (input.regionId !== undefined) body['regionId'] = input.regionId;
  if (input.districtId !== undefined) body['districtId'] = input.districtId;
  if (input.logoUrl !== undefined) body['logoUrl'] = input.logoUrl;
  if (input.description !== undefined) body['description'] = input.description;

  const response = await client.request<DataEnvelope<Company>>('/companies', {
    method: 'POST',
    body,
    signal: options?.signal,
  });
  return response.data;
}
