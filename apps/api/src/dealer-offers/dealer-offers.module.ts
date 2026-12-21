import { Module } from '@nestjs/common';

import { CLOCK, systemClock } from '../common/clock.js';
import { PrismaModule } from '../prisma/prisma.module.js';
import { AuditModule } from '../audit/audit.module.js';
import { DealerOffersController } from './dealer-offers.controller.js';
import { DealerOffersRepository } from './dealer-offers.repository.js';
import { DealerOffersService } from './dealer-offers.service.js';

@Module({
  imports: [PrismaModule, AuditModule],
  controllers: [DealerOffersController],
  providers: [
    DealerOffersRepository,
    DealerOffersService,
    { provide: CLOCK, useValue: systemClock },
  ],
  exports: [DealerOffersService],
})
export class DealerOffersModule {}
