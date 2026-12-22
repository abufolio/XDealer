import { IsIn, IsString } from 'class-validator';

export const CONTACT_CHANNELS = ['phone', 'telegram'] as const;

export type ContactChannelValue = (typeof CONTACT_CHANNELS)[number];

export class CreateContactEventDto {
  @IsString()
  @IsIn(CONTACT_CHANNELS)
  channel!: ContactChannelValue;
}
