export interface OtpDeliveryProvider {
  send(phone: string, code: string): Promise<void>;
}

export class DisabledOtpDeliveryProvider implements OtpDeliveryProvider {
  async send(): Promise<void> {
    throw new Error('OTP delivery is not configured.');
  }
}

export class FakeOtpDeliveryProvider implements OtpDeliveryProvider {
  public readonly sent: Array<{ phone: string; code: string }> = [];

  async send(phone: string, code: string): Promise<void> {
    this.sent.push({ phone, code });
  }
}
