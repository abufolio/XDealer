import { Inject, Injectable, NotFoundException } from '@nestjs/common';

import type { CompanyMember, Prisma, Role } from '../generated/prisma/client.js';
import { Prisma as PrismaNamespace } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';

export interface CompanyMemberPageParams {
  readonly skip: number;
  readonly take: number;
}

export interface CompanyMemberPage {
  readonly items: CompanyMember[];
  readonly total: number;
}

/**
 * Persistence for `company_members`.
 *
 * CompanyMembersModule is the sole writer of this table. Reads are scoped by
 * `company_id`; pagination is deterministic. Membership removal runs in one
 * caller-owned transaction so the status change and the AdminModule grant
 * cleanup commit or roll back together. Task 02.48-B2 (M-4): that transaction
 * sets READ COMMITTED explicitly and owns the isolation level for every
 * cleanup operation that receives its client.
 */
@Injectable()
export class CompanyMembersRepository {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  private client(tx?: Prisma.TransactionClient): PrismaService | Prisma.TransactionClient {
    return tx ?? this.prisma;
  }

  create(
    data: Prisma.CompanyMemberUncheckedCreateInput,
    tx?: Prisma.TransactionClient,
  ): Promise<CompanyMember> {
    return this.client(tx).companyMember.create({ data });
  }

  findMembership(
    companyId: string,
    userId: string,
    tx?: Prisma.TransactionClient,
  ): Promise<CompanyMember | null> {
    return this.client(tx).companyMember.findFirst({
      where: { companyId, userId },
    });
  }

  findRoleById(id: string, tx?: Prisma.TransactionClient): Promise<Role | null> {
    return this.client(tx).role.findFirst({ where: { id } });
  }

  findRoleByCode(code: string, tx?: Prisma.TransactionClient): Promise<Role | null> {
    return this.client(tx).role.findFirst({ where: { code } });
  }

  async findPageForCompany(
    companyId: string,
    params: CompanyMemberPageParams,
  ): Promise<CompanyMemberPage> {
    const where: Prisma.CompanyMemberWhereInput = { companyId };
    const [items, total] = await Promise.all([
      this.prisma.companyMember.findMany({
        where,
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        skip: params.skip,
        take: params.take,
      }),
      this.prisma.companyMember.count({ where }),
    ]);
    return { items, total };
  }

  transaction<T>(operation: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    return this.prisma.$transaction((tx) => operation(tx), {
      isolationLevel: PrismaNamespace.TransactionIsolationLevel.ReadCommitted,
    });
  }

  /**
   * Mark the active membership removed. The UPDATE takes the membership row
   * `FOR UPDATE` lock before the caller invokes AdminModule grant cleanup.
   */
  async markMembershipRemoved(
    tx: Prisma.TransactionClient,
    companyId: string,
    userId: string,
  ): Promise<CompanyMember> {
    const updated = await tx.companyMember.updateMany({
      where: { companyId, userId, status: 'active' },
      data: { status: 'removed' },
    });

    if (updated.count !== 1) {
      throw new NotFoundException();
    }

    const member = await tx.companyMember.findFirst({
      where: { companyId, userId },
    });

    if (member === null) {
      throw new NotFoundException();
    }

    return member;
  }
}