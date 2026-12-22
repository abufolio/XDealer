import { Module } from '@nestjs/common';

import { CLOCK, systemClock } from '../common/clock.js';
import { PrismaModule } from '../prisma/prisma.module.js';
import { StoreSearchModule } from '../store-search/store-search.module.js';
import { ContactEventsController } from './contact-events.controller.js';
import { ContactEventsRepository } from './contact-events.repository.js';
import { ContactEventsService } from './contact-events.service.js';
import { ContactRateLimiter } from './contact-rate-limiter.js';

@Module({
  imports: [PrismaModule, StoreSearchModule],
  controllers: [ContactEventsController],
  providers: [
    ContactEventsRepository,
    ContactRateLimiter,
    ContactEventsService,
    { provide: CLOCK, useValue: systemClock },
  ],
  exports: [ContactEventsService],
})
export class ContactEventsModule {}
