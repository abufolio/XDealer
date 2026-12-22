import type { ContactChannelValue } from './dto/create-contact-event.dto.js';

export interface ContactInitiationView {
  readonly id: string;
  readonly offerId: string;
  readonly channel: ContactChannelValue;
  readonly destination: string;
  readonly occurredAt: string;
}

export interface ContactInitiationEnvelope {
  readonly data: ContactInitiationView;
}
