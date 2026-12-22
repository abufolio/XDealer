import {
  apiClient,
  type ApiClient,
  type ApiMethodOptions,
} from './client';
import type { ContactChannel, DataEnvelope } from './contracts';

export interface InitiateContactInput {
  readonly channel: ContactChannel;
}

/**
 * Returned only after contact initiation succeeds. The destination is a
 * sensitive value and must not be logged or persisted by the client.
 */
export interface ContactInitiationView {
  readonly id: string;
  readonly offerId: string;
  readonly channel: ContactChannel;
  readonly destination: string;
  readonly occurredAt: string;
}

function resolveClient(options?: ApiMethodOptions): ApiClient {
  return options?.client ?? apiClient;
}

/**
 * `POST /companies/:companyId/offers/:offerId/contact` — company-scoped
 * contact intent. Returns 201 with the destination only on success.
 */
export async function initiateContact(
  companyId: string,
  offerId: string,
  input: InitiateContactInput,
  options?: ApiMethodOptions,
): Promise<ContactInitiationView> {
  const client = resolveClient(options);
  const response = await client.request<DataEnvelope<ContactInitiationView>>(
    `/companies/${encodeURIComponent(companyId)}/offers/${encodeURIComponent(offerId)}/contact`,
    {
      method: 'POST',
      body: { channel: input.channel },
      signal: options?.signal,
    },
  );
  return response.data;
}
