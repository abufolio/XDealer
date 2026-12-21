import {
  Body,
  Controller,
  Get,
  Inject,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';

import { CurrentAuth } from '../common/auth-context.js';
import type { AuthContext } from '../common/auth-context.js';
import { RequirePermission } from '../common/permissions.decorator.js';
import { DealerOffersService } from './dealer-offers.service.js';
import { CreateOfferDto } from './dto/create-offer.dto.js';
import { ListOffersQueryDto } from './dto/list-offers-query.dto.js';
import { UpdateOfferDto } from './dto/update-offer.dto.js';
import type { OfferDetailEnvelope, OfferListEnvelope } from './dealer-offers.types.js';

@Controller('companies/:companyId/offers')
export class DealerOffersController {
  constructor(@Inject(DealerOffersService) private readonly offers: DealerOffersService) {}

  @RequirePermission('offer:read', { scope: 'company', companyParam: 'companyId' })
  @Get()
  list(
    @CurrentAuth() auth: AuthContext,
    @Param('companyId', ParseUUIDPipe) companyId: string,
    @Query() query: ListOffersQueryDto,
  ): Promise<OfferListEnvelope> {
    return this.offers.listOffers(companyId, auth.userId, query);
  }

  @RequirePermission('offer:read', { scope: 'company', companyParam: 'companyId' })
  @Get(':offerId')
  get(
    @CurrentAuth() auth: AuthContext,
    @Param('companyId', ParseUUIDPipe) companyId: string,
    @Param('offerId', ParseUUIDPipe) offerId: string,
  ): Promise<OfferDetailEnvelope> {
    return this.offers.getOffer(companyId, offerId, auth.userId);
  }

  @RequirePermission('offer:create', { scope: 'company', companyParam: 'companyId' })
  @Post()
  create(
    @CurrentAuth() auth: AuthContext,
    @Param('companyId', ParseUUIDPipe) companyId: string,
    @Body() body: CreateOfferDto,
  ): Promise<OfferDetailEnvelope> {
    return this.offers.createOffer(companyId, auth.userId, body);
  }

  @RequirePermission('offer:update', { scope: 'company', companyParam: 'companyId' })
  @Patch(':offerId')
  update(
    @CurrentAuth() auth: AuthContext,
    @Param('companyId', ParseUUIDPipe) companyId: string,
    @Param('offerId', ParseUUIDPipe) offerId: string,
    @Body() body: UpdateOfferDto,
  ): Promise<OfferDetailEnvelope> {
    return this.offers.updateOffer(companyId, offerId, auth.userId, body);
  }

  @RequirePermission('offer:archive', { scope: 'company', companyParam: 'companyId' })
  @Post(':offerId/archive')
  archive(
    @CurrentAuth() auth: AuthContext,
    @Param('companyId', ParseUUIDPipe) companyId: string,
    @Param('offerId', ParseUUIDPipe) offerId: string,
  ): Promise<OfferDetailEnvelope> {
    return this.offers.archiveOffer(companyId, offerId, auth.userId);
  }

  @RequirePermission('offer:update', { scope: 'company', companyParam: 'companyId' })
  @Post(':offerId/confirm')
  confirm(
    @CurrentAuth() auth: AuthContext,
    @Param('companyId', ParseUUIDPipe) companyId: string,
    @Param('offerId', ParseUUIDPipe) offerId: string,
  ): Promise<OfferDetailEnvelope> {
    return this.offers.confirmOffer(companyId, offerId, auth.userId);
  }
}
