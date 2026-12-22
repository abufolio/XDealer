import {
  Body,
  Controller,
  Inject,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';

import { CurrentAuth } from '../common/auth-context.js';
import type { AuthContext } from '../common/auth-context.js';
import { RequirePermission } from '../common/permissions.decorator.js';
import { ContactEventsService } from './contact-events.service.js';
import { CreateContactEventDto } from './dto/create-contact-event.dto.js';
import type { ContactInitiationEnvelope } from './contact-events.types.js';

@Controller('companies/:companyId/offers/:offerId')
export class ContactEventsController {
  constructor(
    @Inject(ContactEventsService) private readonly service: ContactEventsService,
  ) {}

  @RequirePermission('contact:create', {
    scope: 'company',
    companyParam: 'companyId',
  })
  @Post('contact')
  createContact(
    @CurrentAuth() auth: AuthContext,
    @Param('companyId', ParseUUIDPipe) companyId: string,
    @Param('offerId', ParseUUIDPipe) offerId: string,
    @Body() body: CreateContactEventDto,
  ): Promise<ContactInitiationEnvelope> {
    return this.service.createContact(companyId, offerId, auth.userId, body);
  }
}
