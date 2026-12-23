export type OtpDeliveryOutcome = 'accepted' | 'rejected' | 'unknown';

export interface OtpDeliveryResult {
  readonly outcome: OtpDeliveryOutcome;
  readonly reason?: string;
}

export interface OtpDeliveryProvider {
  send(phone: string, code: string, idempotencyKey: string): Promise<OtpDeliveryResult>;
}

export class DisabledOtpDeliveryProvider implements OtpDeliveryProvider {
  async send(): Promise<OtpDeliveryResult> {
    return { outcome: 'rejected', reason: 'disabled' };
  }
}

export class FakeOtpDeliveryProvider implements OtpDeliveryProvider {
  public readonly sent: Array<{ phone: string; code: string; idempotencyKey: string }> = [];

  async send(phone: string, code: string, idempotencyKey: string): Promise<OtpDeliveryResult> {
    this.sent.push({ phone, code, idempotencyKey });
    return { outcome: 'accepted' };
  }
}
