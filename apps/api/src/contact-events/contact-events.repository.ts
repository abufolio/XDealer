import { Inject, Injectable } from '@nestjs/common';

import { Prisma } from '../generated/prisma/client.js';
import type {
  Company,
  Dealer,
  DealerOffer,
  Product,
} from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';

export interface ContactOfferTarget {
  readonly id: string;
  readonly companyId: string;
  readonly productId: string;
}

export interface LockedStoreCompany {
  readonly id: string;
  readonly type: string;
  readonly regionId: string | null;
  readonly deletedAt: Date | null;
}

export interface LockedStoreMembership {
  readonly id: string;
  readonly status: string;
}

export interface CreateContactEventData {
  readonly id: string;
  readonly storeUserId: string;
  readonly storeCompanyId: string;
  readonly offerId: string;
  readonly channel: string;
  readonly occurredAt: Date;
}

export interface ContactEventRecord {
  readonly id: string;
  readonly offerId: string;
  readonly channel: string;
  readonly occurredAt: Date;
}

@Injectable()
export class ContactEventsRepository {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  transaction<T>(operation: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    return this.prisma.$transaction((tx) => operation(tx), {
      isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
    });
  }

  async lockStoreCompany(
    tx: Prisma.TransactionClient,
    companyId: string,
  ): Promise<LockedStoreCompany | null> {
    const rows = await tx.$queryRaw<
      Array<{
        id: string;
        type: string;
        region_id: string | null;
        deleted_at: Date | null;
      }>
    >`
      SELECT "id", "type"::text AS "type", "region_id", "deleted_at"
      FROM "companies"
      WHERE "id" = ${companyId}::uuid
      FOR UPDATE
    `;
    const row = rows[0];
    if (row === undefined) {
      return null;
    }
    return {
      id: row.id,
      type: row.type,
      regionId: row.region_id,
      deletedAt: row.deleted_at,
    };
  }

  async lockStoreMembership(
    tx: Prisma.TransactionClient,
    companyId: string,
    userId: string,
  ): Promise<LockedStoreMembership | null> {
    const rows = await tx.$queryRaw<
      Array<{ id: string; status: string }>
    >`
      SELECT "id", "status"::text AS "status"
      FROM "company_members"
      WHERE "company_id" = ${companyId}::uuid
        AND "user_id" = ${userId}::uuid
      FOR UPDATE
    `;
    const row = rows[0];
    if (row === undefined) {
      return null;
    }
    return { id: row.id, status: row.status };
  }

  async findOfferTarget(
    tx: Prisma.TransactionClient,
    offerId: string,
  ): Promise<ContactOfferTarget | null> {
    return tx.dealerOffer.findUnique({
      where: { id: offerId },
      select: { id: true, companyId: true, productId: true },
    });
  }

  async lockDealerCompany(
    tx: Prisma.TransactionClient,
    companyId: string,
  ): Promise<boolean> {
    const rows = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT "id"
      FROM "companies"
      WHERE "id" = ${companyId}::uuid
      FOR SHARE
    `;
    return rows.length > 0;
  }

  async lockProduct(tx: Prisma.TransactionClient, productId: string): Promise<boolean> {
    const rows = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT "id"
      FROM "products"
      WHERE "id" = ${productId}::uuid
      FOR SHARE
    `;
    return rows.length > 0;
  }

  async lockOffer(tx: Prisma.TransactionClient, offerId: string): Promise<boolean> {
    const rows = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT "id"
      FROM "dealer_offers"
      WHERE "id" = ${offerId}::uuid
      FOR SHARE
    `;
    return rows.length > 0;
  }

  async lockDealerProfile(
    tx: Prisma.TransactionClient,
    dealerCompanyId: string,
  ): Promise<boolean> {
    const rows = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT "id"
      FROM "dealers"
      WHERE "company_id" = ${dealerCompanyId}::uuid
      FOR SHARE
    `;
    return rows.length > 0;
  }

  loadOffer(tx: Prisma.TransactionClient, offerId: string): Promise<DealerOffer | null> {
    return tx.dealerOffer.findUnique({ where: { id: offerId } });
  }

  loadProduct(tx: Prisma.TransactionClient, productId: string): Promise<Product | null> {
    return tx.product.findUnique({ where: { id: productId } });
  }

  loadCompany(tx: Prisma.TransactionClient, companyId: string): Promise<Company | null> {
    return tx.company.findUnique({ where: { id: companyId } });
  }

  loadDealer(tx: Prisma.TransactionClient, companyId: string): Promise<Dealer | null> {
    return tx.dealer.findUnique({ where: { companyId } });
  }

  createContactEvent(
    tx: Prisma.TransactionClient,
    data: CreateContactEventData,
  ): Promise<ContactEventRecord> {
    return tx.contactEvent.create({
      data: {
        id: data.id,
        storeUserId: data.storeUserId,
        storeCompanyId: data.storeCompanyId,
        offerId: data.offerId,
        channel: data.channel as never,
        occurredAt: data.occurredAt,
      },
      select: {
        id: true,
        offerId: true,
        channel: true,
        occurredAt: true,
      },
    });
  }
}
