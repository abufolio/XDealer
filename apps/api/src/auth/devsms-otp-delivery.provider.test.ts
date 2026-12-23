import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';

import { DevSmsOtpDeliveryProvider } from './devsms-otp-delivery.provider.js';

const CONFIG = { apiToken: 'secret-token', serviceName: 'XDealer' };

describe('DevSmsOtpDeliveryProvider', () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('sends a universal OTP and resolves accepted on success', async () => {
    fetchMock.mockResolvedValue({
      status: 200,
      json: async () => ({ success: true, message: 'ok', data: { id: 1, status: 'sent' } }),
    });

    const provider = new DevSmsOtpDeliveryProvider(CONFIG);
    const result = await provider.send('+998901234567', '123456', '11111111-1111-4111-8111-111111111111');

    expect(result.outcome).toBe('accepted');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('https://devsms.uz/api/v1/sms');
    expect(init.method).toBe('POST');
    expect(init.headers.Authorization).toBe('Bearer secret-token');
    expect(init.headers['Idempotency-Key']).toBe('11111111-1111-4111-8111-111111111111');
    const body = JSON.parse(init.body);
    expect(body).toEqual({
      phone: '+998901234567',
      otp: { template_type: 4, service_name: 'XDealer', code: '123456' },
    });
  });

  it('returns rejected for a definite 4xx rejection', async () => {
    fetchMock.mockResolvedValue({
      status: 403,
      json: async () => ({ success: false, error: 'blocked', charged: false }),
    });

    const provider = new DevSmsOtpDeliveryProvider(CONFIG);
    const result = await provider.send('+998901234567', '123456', '22222222-2222-4222-8222-222222222222');

    expect(result.outcome).toBe('rejected');
  });

  it('returns unknown for 502 provider_outcome_unknown', async () => {
    fetchMock.mockResolvedValue({
      status: 502,
      json: async () => ({ success: false, error_code: 'provider_outcome_unknown' }),
    });

    const provider = new DevSmsOtpDeliveryProvider(CONFIG);
    const result = await provider.send('+998901234567', '123456', '33333333-3333-4333-8333-333333333333');

    expect(result.outcome).toBe('unknown');
  });

  it('returns unknown for a 400 charged result', async () => {
    fetchMock.mockResolvedValue({
      status: 400,
      json: async () => ({ success: false, error: "SMS yuborish natijasi noma'lum", charged: true }),
    });

    const provider = new DevSmsOtpDeliveryProvider(CONFIG);
    const result = await provider.send('+998901234567', '123456', '44444444-4444-4444-8444-444444444444');

    expect(result.outcome).toBe('unknown');
  });

  it('returns unknown on timeout', async () => {
    fetchMock.mockImplementation((_url: string, init: { signal: AbortSignal }) =>
      new Promise((_resolve, reject) => {
        init.signal.addEventListener('abort', () => reject(new Error('aborted')));
      }),
    );

    const provider = new DevSmsOtpDeliveryProvider(CONFIG, 50);
    const result = await provider.send('+998901234567', '123456', '55555555-5555-4555-8555-555555555555');

    expect(result.outcome).toBe('unknown');
    expect(result.reason).toBe('network_error');
  });

  it('returns unknown for malformed JSON', async () => {
    fetchMock.mockResolvedValue({
      status: 200,
      json: async () => {
        throw new Error('bad json');
      },
    });

    const provider = new DevSmsOtpDeliveryProvider(CONFIG);
    const result = await provider.send('+998901234567', '123456', '66666666-6666-4666-8666-666666666666');

    expect(result.outcome).toBe('unknown');
  });

  it('returns unknown for an unexpected response shape', async () => {
    fetchMock.mockResolvedValue({
      status: 200,
      json: async () => ({ success: true }),
    });

    const provider = new DevSmsOtpDeliveryProvider(CONFIG);
    const result = await provider.send('+998901234567', '123456', '77777777-7777-4777-8777-777777777777');

    expect(result.outcome).toBe('unknown');
  });

  it('uses the same idempotency key when called again with the same key', async () => {
    fetchMock.mockResolvedValue({
      status: 200,
      json: async () => ({ success: true, data: { id: 1 } }),
    });

    const provider = new DevSmsOtpDeliveryProvider(CONFIG);
    const key = '88888888-8888-4888-8888-888888888888';
    await provider.send('+998901234567', '123456', key);
    await provider.send('+998901234567', '123456', key);

    expect(fetchMock.mock.calls[0]![1].headers['Idempotency-Key']).toBe(key);
    expect(fetchMock.mock.calls[1]![1].headers['Idempotency-Key']).toBe(key);
  });
});
