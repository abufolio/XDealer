import { randomUUID } from 'node:crypto';

import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';

import { Prisma } from '../generated/prisma/client.js';
import type { Company, Dealer, DealerOffer, Product } from '../generated/prisma/client.js';
import { normalizePhone } from '../auth/phone-normalization.js';
import { CLOCK, type Clock } from '../common/clock.js';
import { canonicalUuid } from '../common/uuid.js';
import { isOfferPubliclyEligible } from '../dealer-offers/dealer-offers.types.js';
import { StoreContextResolver } from '../store-search/store-context.resolver.js';
import {
  ContactEventsRepository,
  type CreateContactEventData,
  type LockedStoreCompany,
  type LockedStoreMembership,
} from './contact-events.repository.js';
import { ContactRateLimiter } from './contact-rate-limiter.js';
import type {
  ContactInitiationEnvelope,
  ContactInitiationView,
} from './contact-events.types.js';
import type {
  ContactChannelValue,
  CreateContactEventDto,
} from './dto/create-contact-event.dto.js';

function requireUuid(value: unknown): string {
  const canonical = canonicalUuid(value);
  if (canonical === null) {
    throw new BadRequestException({ code: 'VALIDATION_FAILED' });
  }
  return canonical;
}

function parseChannel(value: unknown): ContactChannelValue {
  if (value !== 'phone' && value !== 'telegram') {
    throw new BadRequestException({ code: 'VALIDATION_FAILED' });
  }
  return value;
}

function mapPersistenceError(error: unknown): never {
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === 'P2025' || error.code === 'P2003') {
      throw new NotFoundException();
    }
    if (error.code === 'P2002') {
      throw new NotFoundException();
    }
  }
  if (error instanceof Prisma.PrismaClientInitializationError) {
    throw new ServiceUnavailableException();
  }
  throw error;
}

function validateStoreContext(
  company: LockedStoreCompany | null,
  membership: LockedStoreMembership | null,
): { companyId: string; regionId: string } {
  if (company === null || company.deletedAt !== null) {
    throw new NotFoundException();
  }
  if (membership === null || membership.status !== 'active') {
    throw new ForbiddenException();
  }
  if (company.type !== 'store') {
    throw new ForbiddenException();
  }
  if (company.regionId === null || company.regionId === undefined) {
    throw new UnprocessableEntityException();
  }
  return { companyId: company.id, regionId: company.regionId };
}

function validPhone(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  if (trimmed.length === 0 || normalizePhone(trimmed) === null) {
    return null;
  }
  return trimmed;
}

function validTelegramUsername(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > 64) {
    return null;
  }
  const body = trimmed.startsWith('@') ? trimmed.slice(1) : trimmed;
  if (body.length === 0 || !/^[A-Za-z0-9_]+$/.test(body)) {
    return null;
  }
  return trimmed;
}

function selectDestination(
  channel: ContactChannelValue,
  dealer: Dealer | null,
): string | null {
  if (dealer === null) {
    return null;
  }
  if (channel === 'phone') {
    return validPhone(dealer.phone);
  }
  return validTelegramUsername(dealer.telegramUsername);
}

function toIsoDateTime(value: Date): string {
  return value.toISOString();
}

@Injectable()
export class ContactEventsService {
  constructor(
    @Inject(StoreContextResolver) private readonly contextResolver: StoreContextResolver,
    @Inject(ContactEventsRepository) private readonly repository: ContactEventsRepository,
    @Inject(ContactRateLimiter) private readonly rateLimiter: ContactRateLimiter,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  private now(): Date {
    const value = this.clock();
    if (!(value instanceof Date) || !Number.isFinite(value.getTime())) {
      throw new Error('Invalid clock value.');
    }
    return value;
  }

  async createContact(
    companyIdRaw: unknown,
    offerIdRaw: unknown,
    userIdRaw: unknown,
    dto: CreateContactEventDto,
  ): Promise<ContactInitiationEnvelope> {
    const companyId = requireUuid(companyIdRaw);
    const offerId = requireUuid(offerIdRaw);
    const userId = requireUuid(userIdRaw);
    const channel = parseChannel(dto?.channel);

    this.rateLimiter.consume(userId);

    await this.contextResolver.resolve(userId, companyId);

    const now = this.now();

    try {
      const result = await this.repository.transaction(async (tx) => {
        const lockedCompany = await this.repository.lockStoreCompany(tx, companyId);
        const lockedMembership = await this.repository.lockStoreMembership(
          tx,
          companyId,
          userId,
        );
        const store = validateStoreContext(lockedCompany, lockedMembership);

        const target = await this.repository.findOfferTarget(tx, offerId);
        if (target === null) {
          throw new NotFoundException();
        }

        await this.repository.lockDealerCompany(tx, target.companyId);
        await this.repository.lockProduct(tx, target.productId);
        await this.repository.lockOffer(tx, offerId);
        await this.repository.lockDealerProfile(tx, target.companyId);

        const offer: DealerOffer | null = await this.repository.loadOffer(tx, offerId);
        const product: Product | null = await this.repository.loadProduct(
          tx,
          target.productId,
        );
        const dealerCompany: Company | null = await this.repository.loadCompany(
          tx,
          target.companyId,
        );
        const dealer: Dealer | null = await this.repository.loadDealer(
          tx,
          target.companyId,
        );

        if (
          offer === null ||
          offer.companyId !== target.companyId ||
          offer.productId !== target.productId
        ) {
          throw new NotFoundException();
        }

        if (
          !isOfferPubliclyEligible(
            offer,
            product,
            dealerCompany,
            store.regionId,
            now,
            dealer,
          )
        ) {
          throw new NotFoundException();
        }

        const destination = selectDestination(channel, dealer);
        if (destination === null) {
          throw new UnprocessableEntityException();
        }

        const eventInput: CreateContactEventData = {
          id: randomUUID(),
          storeUserId: userId,
          storeCompanyId: store.companyId,
          offerId,
          channel,
          occurredAt: now,
        };
        const event = await this.repository.createContactEvent(tx, eventInput);
        return { event, destination };
      });

      const view: ContactInitiationView = {
        id: result.event.id,
        offerId: result.event.offerId,
        channel: String(result.event.channel) as ContactChannelValue,
        destination: result.destination,
        occurredAt: toIsoDateTime(result.event.occurredAt),
      };
      return { data: view };
    } catch (error) {
      mapPersistenceError(error);
    }
  }
}
