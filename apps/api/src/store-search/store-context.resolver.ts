import {
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';

import { canonicalUuid } from '../common/uuid.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { StoreContext } from './store-search.types.js';

/**
 * Explicit store company context resolution.
 *
 * Resolves the route company from persisted data and requires an active
 * membership for the authenticated user. It never uses the CompaniesRepository
 * owner shortcut (`primary_user_id`) and never reads a client-provided region.
 */
@Injectable()
export class StoreContextResolver {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async resolve(userIdRaw: unknown, companyIdRaw: unknown): Promise<StoreContext> {
    const userId = canonicalUuid(userIdRaw);
    const companyId = canonicalUuid(companyIdRaw);
    if (userId === null || companyId === null) {
      throw new UnprocessableEntityException();
    }

    const company = await this.prisma.company.findFirst({
      where: { id: companyId },
      select: { id: true, type: true, regionId: true, deletedAt: true },
    });
    if (company === null || company.deletedAt !== null) {
      throw new NotFoundException();
    }

    const membership = await this.prisma.companyMember.findFirst({
      where: { companyId, userId, status: 'active' },
      select: { id: true },
    });
    if (membership === null) {
      throw new ForbiddenException();
    }

    if (company.type !== 'store') {
      throw new ForbiddenException();
    }
    if (company.regionId === null || company.regionId === undefined) {
      throw new UnprocessableEntityException();
    }

    return Object.freeze({
      companyId: company.id,
      regionId: company.regionId,
    });
  }
}
