import type { OtpDeliveryResult } from './otp-delivery.js';

export interface DevSmsOtpDeliveryConfig {
  readonly apiToken: string;
  readonly serviceName: string;
}

export class DevSmsOtpDeliveryProvider {
  private readonly endpoint = 'https://devsms.uz/api/v1/sms';

  constructor(
    private readonly config: DevSmsOtpDeliveryConfig,
    private readonly timeoutMs: number = 10_000,
  ) {}

  async send(
    phone: string,
    code: string,
    idempotencyKey: string,
  ): Promise<OtpDeliveryResult> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const response = await fetch(this.endpoint, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.config.apiToken}`,
          'Content-Type': 'application/json',
          'Idempotency-Key': idempotencyKey,
        },
        body: JSON.stringify({
          phone,
          otp: {
            template_type: 4,
            service_name: this.config.serviceName,
            code,
          },
        }),
        signal: controller.signal,
      });

      let payload: unknown;
      try {
        payload = await response.json();
      } catch {
        payload = undefined;
      }

      if (response.status === 502 || response.status >= 500) {
        return { outcome: 'unknown', reason: 'provider_server_error' };
      }
      if (response.status === 408 || response.status === 409 || response.status === 429) {
        return { outcome: 'unknown', reason: `http_${response.status}` };
      }
      if (response.status === 400 && isOutcomeUnknown(payload)) {
        return { outcome: 'unknown', reason: 'provider_outcome_unknown' };
      }
      if (response.status < 200 || response.status >= 300) {
        return { outcome: 'rejected', reason: `http_${response.status}` };
      }
      if (!isAccepted(payload)) {
        return { outcome: 'unknown', reason: 'malformed_response' };
      }
      return { outcome: 'accepted' };
    } catch {
      return { outcome: 'unknown', reason: 'network_error' };
    } finally {
      clearTimeout(timer);
    }
  }
}

function isOutcomeUnknown(payload: unknown): boolean {
  if (typeof payload !== 'object' || payload === null) {
    return false;
  }
  const value = payload as Record<string, unknown>;
  if (value.charged === true) {
    return true;
  }
  if (value.error_code === 'provider_outcome_unknown') {
    return true;
  }
  if (typeof value.error === 'string' && /outcome unknown|natija noma'lum/i.test(value.error)) {
    return true;
  }
  return false;
}

function isAccepted(payload: unknown): boolean {
  if (typeof payload !== 'object' || payload === null) {
    return false;
  }
  const value = payload as Record<string, unknown>;
  if (value.success !== true) {
    return false;
  }
  return typeof value.data === 'object' && value.data !== null;
}
