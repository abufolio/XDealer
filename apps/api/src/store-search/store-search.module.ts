import { Module } from '@nestjs/common';

import { CLOCK, systemClock } from '../common/clock.js';
import { PrismaModule } from '../prisma/prisma.module.js';
import { StoreContextResolver } from './store-context.resolver.js';
import { StoreSearchController } from './store-search.controller.js';
import { StoreSearchRepository } from './store-search.repository.js';
import { StoreSearchService } from './store-search.service.js';

@Module({
  imports: [PrismaModule],
  controllers: [StoreSearchController],
  providers: [
    StoreContextResolver,
    StoreSearchRepository,
    StoreSearchService,
    { provide: CLOCK, useValue: systemClock },
  ],
  exports: [StoreSearchService, StoreContextResolver],
})
export class StoreSearchModule {}
