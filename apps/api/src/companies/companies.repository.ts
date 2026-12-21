import { Inject, Injectable } from '@nestjs/common';

import type { Company, Prisma } from '../generated/prisma/client.js';
import { Prisma as PrismaNamespace } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';

export interface CompanyPageParams {
  readonly skip: number;
  readonly take: number;
}

export interface CompanyPage {
  readonly items: Company[];
  readonly total: number;
}

/**
 * Tenant-scoped Company persistence.
 *
 * Access is limited to the owner (`primary_user_id`) or an active membership
 * row. `company_members` is read only here; this module never writes it.
 * Partial-unique inputs are not used: lookups use `findFirst` with explicit
 * predicates and updates include the same scope in `where`.
 */
function accessWhere(userId: string): Prisma.CompanyWhereInput {
  return {
    deletedAt: null,
    OR: [
      { primaryUserId: userId },
      { members: { some: { userId, status: 'active' } } },
    ],
  };
}

@Injectable()
export class CompaniesRepository {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  private client(tx?: Prisma.TransactionClient): PrismaService | Prisma.TransactionClient {
    return tx ?? this.prisma;
  }

  transaction<T>(operation: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    return this.prisma.$transaction((tx) => operation(tx), {
      isolationLevel: PrismaNamespace.TransactionIsolationLevel.ReadCommitted,
    });
  }

  create(data: Prisma.CompanyUncheckedCreateInput, tx?: Prisma.TransactionClient): Promise<Company> {
    return this.client(tx).company.create({ data });
  }

  findByIdForUser(userId: string, id: string): Promise<Company | null> {
    return this.prisma.company.findFirst({
      where: { id, ...accessWhere(userId) },
    });
  }

  async findPageForUser(userId: string, params: CompanyPageParams): Promise<CompanyPage> {
    const where: Prisma.CompanyWhereInput = accessWhere(userId);
    const [items, total] = await Promise.all([
      this.prisma.company.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        skip: params.skip,
        take: params.take,
      }),
      this.prisma.company.count({ where }),
    ]);
    return { items, total };
  }

  updateForUser(
    userId: string,
    id: string,
    data: Prisma.CompanyUncheckedUpdateInput,
  ): Promise<Company> {
    return this.prisma.company.update({
      where: { id, ...accessWhere(userId) } as Prisma.CompanyWhereUniqueInput,
      data,
    });
  }
}
