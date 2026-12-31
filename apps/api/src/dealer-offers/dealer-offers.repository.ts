import { Inject, Injectable } from '@nestjs/common';

import type { Company, CompanyMember, DealerOffer, Prisma, Product } from '../generated/prisma/client.js';
import { Prisma as PrismaNamespace } from '../generated/prisma/client.js';
import type { AvailabilityStatus, OfferStatus } from '../generated/prisma/enums.js';
import { PrismaService } from '../prisma/prisma.service.js';

export interface DealerOfferListQuery {
  readonly page: number;
  readonly limit: number;
  readonly status?: OfferStatus;
  readonly availabilityStatus?: AvailabilityStatus;
  readonly productId?: string;
}

export interface DealerOfferPage {
  readonly items: Array<DealerOffer & { product: Product }>;
  readonly total: number;
}

@Injectable()
export class DealerOffersRepository {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  private client(tx?: Prisma.TransactionClient): PrismaService | Prisma.TransactionClient {
    return tx ?? this.prisma;
  }

  transaction<T>(operation: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    return this.prisma.$transaction((tx) => operation(tx), {
      isolationLevel: PrismaNamespace.TransactionIsolationLevel.ReadCommitted,
    });
  }

  findCompanyById(id: string, tx?: Prisma.TransactionClient): Promise<Company | null> {
    return this.client(tx).company.findUnique({ where: { id } });
  }

  /**
   * Lock the company row for the duration of the caller's transaction.
   *
   * Used by offer mutations so company state cannot change after authorization.
   */
  async lockCompany(
    tx: Prisma.TransactionClient,
    id: string,
  ): Promise<Company | null> {
    const rows = await tx.$queryRaw<
      Array<{ id: string; type: string; status: string; deleted_at: Date | null }>
    >`SELECT "id", "type", "status", "deleted_at" FROM "companies" WHERE "id" = ${id}::uuid FOR UPDATE`;
    if (rows.length === 0) {
      return null;
    }
    const row = rows[0]!;
    return {
      id: row.id,
      type: row.type,
      status: row.status,
      deletedAt: row.deleted_at,
    } as unknown as Company;
  }

  /**
   * Lock the actor's membership row for the duration of the caller's transaction.
   *
   * Used by offer mutations so revocation serializes against the mutation.
   */
  async lockMembership(
    tx: Prisma.TransactionClient,
    companyId: string,
    userId: string,
  ): Promise<CompanyMember | null> {
    const rows = await tx.$queryRaw<
      Array<{ id: string; company_id: string; user_id: string; status: string }>
    >`SELECT "id", "company_id", "user_id", "status" FROM "company_members" WHERE "company_id" = ${companyId}::uuid AND "user_id" = ${userId}::uuid FOR UPDATE`;
    if (rows.length === 0) {
      return null;
    }
    const row = rows[0]!;
    return {
      id: row.id,
      companyId: row.company_id,
      userId: row.user_id,
      status: row.status,
    } as unknown as CompanyMember;
  }

  findActiveMembership(
    companyId: string,
    userId: string,
    tx?: Prisma.TransactionClient,
  ): Promise<CompanyMember | null> {
    return this.client(tx).companyMember.findFirst({
      where: { companyId, userId, status: 'active' },
    });
  }

  findProductById(id: string, tx?: Prisma.TransactionClient): Promise<Product | null> {
    return this.client(tx).product.findUnique({ where: { id } });
  }

  findOfferById(id: string, tx?: Prisma.TransactionClient): Promise<DealerOffer | null> {
    return this.client(tx).dealerOffer.findUnique({ where: { id } });
  }

  /**
   * Lock the offer row for the duration of the caller's transaction, then
   * return its current state. Serializes edit, confirm and archive mutations
   * on the same offer so a stale active check cannot win a race.
   */
  async lockAndFindOffer(
    id: string,
    tx: Prisma.TransactionClient,
  ): Promise<DealerOffer | null> {
    const rows = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT "id" FROM "dealer_offers" WHERE "id" = ${id}::uuid FOR UPDATE
    `;
    if (rows.length === 0) {
      return null;
    }
    return tx.dealerOffer.findUnique({ where: { id } });
  }

  findActiveOffer(
    companyId: string,
    productId: string,
    tx?: Prisma.TransactionClient,
  ): Promise<DealerOffer | null> {
    return this.client(tx).dealerOffer.findFirst({
      where: { companyId, productId, status: 'active' },
    });
  }

  async listOffers(
    companyId: string,
    query: DealerOfferListQuery,
    tx?: Prisma.TransactionClient,
  ): Promise<DealerOfferPage> {
    const where: Prisma.DealerOfferWhereInput = { companyId };
    if (query.status !== undefined) {
      where.status = query.status;
    }
    if (query.availabilityStatus !== undefined) {
      where.availabilityStatus = query.availabilityStatus;
    }
    if (query.productId !== undefined) {
      where.productId = query.productId;
    }

    const client = this.client(tx);
    const [items, total] = await Promise.all([
      client.dealerOffer.findMany({
        where,
        include: { product: true },
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      client.dealerOffer.count({ where }),
    ]);

    return { items, total };
  }

  createOffer(
    tx: Prisma.TransactionClient,
    data: Prisma.DealerOfferUncheckedCreateInput,
  ): Promise<DealerOffer> {
    return tx.dealerOffer.create({ data });
  }

  updateOffer(
    tx: Prisma.TransactionClient,
    id: string,
    data: Prisma.DealerOfferUncheckedUpdateInput,
  ): Promise<DealerOffer> {
    return tx.dealerOffer.update({ where: { id }, data });
  }
}
