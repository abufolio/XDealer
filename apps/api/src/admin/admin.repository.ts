import { Inject, Injectable } from '@nestjs/common';

import { Prisma } from '../generated/prisma/client.js';
import type {
  Company,
  Permission,
  Role,
  UserPermission,
  UserRole,
} from '../generated/prisma/client.js';
import { CompanyStatus, CompanyType } from '../generated/prisma/enums.js';
import type {
  DealerCompanyDetailRow,
  DealerCompanySummaryRow,
} from './dto/dealer-company-read.dto.js';
import { PrismaService } from '../prisma/prisma.service.js';

export interface DealerCompanyListQuery {
  readonly status?: CompanyStatus;
  readonly regionId?: string;
  readonly q?: string;
  readonly skip: number;
  readonly take: number;
  readonly sortBy: 'createdAt' | 'updatedAt' | 'name';
  readonly sortOrder: 'asc' | 'desc';
}

export interface DealerCompanyListPage {
  readonly items: DealerCompanySummaryRow[];
  readonly total: number;
}

export interface MembershipLockRow {
  readonly id: string;
  readonly status: string;
}

interface UserRoleRow {
  readonly id: string;
  readonly userId: string;
  readonly roleId: string;
  readonly grantedBy: string | null;
  readonly revokedAt: Date | string | null;
  readonly revokedBy: string | null;
  readonly createdAt: Date | string;
}

interface UserPermissionRow {
  readonly id: string;
  readonly userId: string;
  readonly permissionId: string;
  readonly companyId: string | null;
  readonly grantedBy: string;
  readonly reason: string;
  readonly expiresAt: Date | string;
  readonly revokedAt: Date | string | null;
  readonly revokedBy: string | null;
  readonly createdAt: Date | string;
}

function toDate(value: Date | string): Date {
  return value instanceof Date ? value : new Date(value);
}

function toNullableDate(value: Date | string | null): Date | null {
  return value === null ? null : toDate(value);
}

function mapUserRole(row: UserRoleRow): UserRole {
  return {
    id: row.id,
    userId: row.userId,
    roleId: row.roleId,
    grantedBy: row.grantedBy,
    revokedAt: toNullableDate(row.revokedAt),
    revokedBy: row.revokedBy,
    createdAt: toDate(row.createdAt),
  };
}

function mapUserPermission(row: UserPermissionRow): UserPermission {
  return {
    id: row.id,
    userId: row.userId,
    permissionId: row.permissionId,
    companyId: row.companyId,
    grantedBy: row.grantedBy,
    reason: row.reason,
    expiresAt: toDate(row.expiresAt),
    revokedAt: toNullableDate(row.revokedAt),
    revokedBy: row.revokedBy,
    createdAt: toDate(row.createdAt),
  };
}

/**
 * Persistence for AdminModule grant tables.
 *
 * AdminModule is the sole writer of `user_roles` and `user_permissions`.
 * `company_members` is only read and locked here; CompanyMembersModule owns its
 * lifecycle. Row locks use parameterized queries because Prisma's model API
 * has no FOR SHARE / FOR UPDATE primitive. No query is executed by tests.
 *
 * Task 02.48-B2 (M-4): every interactive transaction opened here sets the
 * isolation level explicitly to READ COMMITTED. The locking rules of this
 * module rely on READ COMMITTED semantics (a locked row is re-read after the
 * lock is granted and a WHERE filter that no longer matches drops the row).
 */
@Injectable()
export class AdminRepository {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  transaction<T>(operation: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    return this.prisma.$transaction((tx) => operation(tx), {
      isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
    });
  }

  /**
   * Current database-clock time through the caller's transaction client.
   *
   * Used after locks are acquired so an expiry decision never reuses a
   * timestamp captured before a possible lock wait, and so app/database clock
   * skew does not change the decision.
   *
   * Uses `clock_timestamp()`, not `now()`. PostgreSQL `now()` returns the
   * transaction start timestamp and does not advance after a lock wait;
   * `clock_timestamp()` reads the wall clock at statement execution.
   */
  async currentDatabaseTime(tx: Prisma.TransactionClient): Promise<Date> {
    const rows = await tx.$queryRaw<{ now: Date | string }[]>`SELECT clock_timestamp() AS "now"`;
    const row = rows[0];
    if (row === undefined) {
      throw new Error('Database time query returned no row.');
    }
    return toDate(row.now);
  }

  findRoleById(tx: Prisma.TransactionClient, id: string): Promise<Role | null> {
    return tx.role.findFirst({ where: { id } });
  }

  findPermissionById(tx: Prisma.TransactionClient, id: string): Promise<Permission | null> {
    return tx.permission.findFirst({ where: { id } });
  }

  findUserById(
    tx: Prisma.TransactionClient,
    id: string,
  ): Promise<{ id: string; status: string; deletedAt: Date | null } | null> {
    return tx.user.findFirst({
      where: { id },
      select: { id: true, status: true, deletedAt: true },
    });
  }

  async hasActivePlatformRoleManageAuthority(
    tx: Prisma.TransactionClient,
  ): Promise<boolean> {
    const rows = await tx.userRole.findMany({
      where: {
        revokedAt: null,
        role: {
          scope: 'platform',
          rolePermissions: {
            some: { permission: { code: 'role:manage' } },
          },
        },
      },
      select: { id: true },
      take: 1,
    });
    return rows.length > 0;
  }

  findUserRole(
    tx: Prisma.TransactionClient,
    userId: string,
    roleId: string,
  ): Promise<{ id: string } | null> {
    return tx.userRole.findFirst({
      where: { userId, roleId, revokedAt: null },
      select: { id: true },
    });
  }

  async lockBootstrapAuthority(tx: Prisma.TransactionClient): Promise<void> {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(741852963)`;
  }

  async lockCatalogProvisioning(tx: Prisma.TransactionClient): Promise<void> {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(741852964)`;
  }

  findRoleByCode(tx: Prisma.TransactionClient, code: string): Promise<Role | null> {
    return tx.role.findFirst({ where: { code } });
  }

  findPermissionByCode(
    tx: Prisma.TransactionClient,
    code: string,
  ): Promise<Permission | null> {
    return tx.permission.findFirst({ where: { code } });
  }

  createRole(
    tx: Prisma.TransactionClient,
    data: Prisma.RoleUncheckedCreateInput,
  ): Promise<Role> {
    return tx.role.create({ data });
  }

  createPermission(
    tx: Prisma.TransactionClient,
    data: Prisma.PermissionUncheckedCreateInput,
  ): Promise<Permission> {
    return tx.permission.create({ data });
  }

  findRolePermission(
    tx: Prisma.TransactionClient,
    roleId: string,
    permissionId: string,
  ): Promise<{ roleId: string; permissionId: string } | null> {
    return tx.rolePermission.findFirst({
      where: { roleId, permissionId },
      select: { roleId: true, permissionId: true },
    });
  }

  async findRolePermissionCodes(
    tx: Prisma.TransactionClient,
    roleId: string,
  ): Promise<string[]> {
    const rows = await tx.rolePermission.findMany({
      where: { roleId },
      select: { permission: { select: { code: true } } },
    });
    return rows.map((row) => row.permission.code);
  }

  createRolePermission(
    tx: Prisma.TransactionClient,
    data: Prisma.RolePermissionUncheckedCreateInput,
  ): Promise<{ roleId: string; permissionId: string }> {
    return tx.rolePermission.create({ data });
  }

  findUserPermissionById(
    tx: Prisma.TransactionClient,
    id: string,
  ): Promise<UserPermission | null> {
    return tx.userPermission.findFirst({ where: { id } });
  }

  async lockMembership(
    tx: Prisma.TransactionClient,
    companyId: string,
    userId: string,
    mode: 'share' | 'update',
  ): Promise<MembershipLockRow | null> {
    const rows =
      mode === 'share'
        ? await tx.$queryRaw<MembershipLockRow[]>`
            SELECT "id", "status"::text AS "status"
            FROM "company_members"
            WHERE "company_id" = ${companyId}::uuid
              AND "user_id" = ${userId}::uuid
            FOR SHARE
          `
        : await tx.$queryRaw<MembershipLockRow[]>`
            SELECT "id", "status"::text AS "status"
            FROM "company_members"
            WHERE "company_id" = ${companyId}::uuid
              AND "user_id" = ${userId}::uuid
            FOR UPDATE
          `;
    return rows[0] ?? null;
  }

  async lockActivePlatformRole(
    tx: Prisma.TransactionClient,
    userId: string,
    roleId: string,
  ): Promise<UserRole | null> {
    const rows = await tx.$queryRaw<UserRoleRow[]>`
      SELECT "id", "user_id" AS "userId", "role_id" AS "roleId",
             "granted_by" AS "grantedBy", "revoked_at" AS "revokedAt",
             "revoked_by" AS "revokedBy", "created_at" AS "createdAt"
      FROM "user_roles"
      WHERE "user_id" = ${userId}::uuid
        AND "role_id" = ${roleId}::uuid
        AND "revoked_at" IS NULL
      FOR UPDATE
    `;
    const row = rows[0];
    return row === undefined ? null : mapUserRole(row);
  }

  async lockActiveUserPermissionForTuple(
    tx: Prisma.TransactionClient,
    userId: string,
    permissionId: string,
    companyId: string | null,
  ): Promise<UserPermission | null> {
    const rows =
      companyId === null
        ? await tx.$queryRaw<UserPermissionRow[]>`
            SELECT "id", "user_id" AS "userId", "permission_id" AS "permissionId",
                   "company_id" AS "companyId", "granted_by" AS "grantedBy",
                   "reason", "expires_at" AS "expiresAt", "revoked_at" AS "revokedAt",
                   "revoked_by" AS "revokedBy", "created_at" AS "createdAt"
            FROM "user_permissions"
            WHERE "user_id" = ${userId}::uuid
              AND "permission_id" = ${permissionId}::uuid
              AND "company_id" IS NULL
              AND "revoked_at" IS NULL
            FOR UPDATE
          `
        : await tx.$queryRaw<UserPermissionRow[]>`
            SELECT "id", "user_id" AS "userId", "permission_id" AS "permissionId",
                   "company_id" AS "companyId", "granted_by" AS "grantedBy",
                   "reason", "expires_at" AS "expiresAt", "revoked_at" AS "revokedAt",
                   "revoked_by" AS "revokedBy", "created_at" AS "createdAt"
            FROM "user_permissions"
            WHERE "user_id" = ${userId}::uuid
              AND "permission_id" = ${permissionId}::uuid
              AND "company_id" = ${companyId}::uuid
              AND "revoked_at" IS NULL
            FOR UPDATE
          `;
    const row = rows[0];
    return row === undefined ? null : mapUserPermission(row);
  }

  async lockActiveUserPermissionById(
    tx: Prisma.TransactionClient,
    id: string,
  ): Promise<UserPermission | null> {
    const rows = await tx.$queryRaw<UserPermissionRow[]>`
      SELECT "id", "user_id" AS "userId", "permission_id" AS "permissionId",
             "company_id" AS "companyId", "granted_by" AS "grantedBy",
             "reason", "expires_at" AS "expiresAt", "revoked_at" AS "revokedAt",
             "revoked_by" AS "revokedBy", "created_at" AS "createdAt"
      FROM "user_permissions"
      WHERE "id" = ${id}::uuid
        AND "revoked_at" IS NULL
      FOR UPDATE
    `;
    const row = rows[0];
    return row === undefined ? null : mapUserPermission(row);
  }

  /**
   * Read the ids of applicable active company-scoped grants in ascending order.
   *
   * Task 02.48-B2 (M-2): this read takes no row lock. A single
   * `ORDER BY id ASC FOR UPDATE` statement does not prove ascending lock
   * acquisition order, so the caller locks each returned id separately with
   * `lockUserPermissionById` in ascending id order.
   */
  async findActiveCompanyScopedGrantIds(
    tx: Prisma.TransactionClient,
    userId: string,
    companyId: string,
  ): Promise<string[]> {
    const rows = await tx.$queryRaw<{ id: string }[]>`
      SELECT "id"
      FROM "user_permissions"
      WHERE "user_id" = ${userId}::uuid
        AND "company_id" = ${companyId}::uuid
        AND "revoked_at" IS NULL
      ORDER BY "id" ASC
    `;
    return rows.map((row) => row.id);
  }

  /**
   * Lock one grant row FOR UPDATE by id, without a revoked filter.
   *
   * The caller re-checks `revokedAt`, `userId` and `companyId` after the lock
   * is granted, so a row that became revoked while waiting is not treated as
   * active. The id is a bound parameter.
   */
  async lockUserPermissionById(
    tx: Prisma.TransactionClient,
    id: string,
  ): Promise<UserPermission | null> {
    const rows = await tx.$queryRaw<UserPermissionRow[]>`
      SELECT "id", "user_id" AS "userId", "permission_id" AS "permissionId",
             "company_id" AS "companyId", "granted_by" AS "grantedBy",
             "reason", "expires_at" AS "expiresAt", "revoked_at" AS "revokedAt",
             "revoked_by" AS "revokedBy", "created_at" AS "createdAt"
      FROM "user_permissions"
      WHERE "id" = ${id}::uuid
      FOR UPDATE
    `;
    const row = rows[0];
    return row === undefined ? null : mapUserPermission(row);
  }

  createUserRole(
    tx: Prisma.TransactionClient,
    data: Prisma.UserRoleUncheckedCreateInput,
  ): Promise<UserRole> {
    return tx.userRole.create({ data });
  }

  updateUserRole(
    tx: Prisma.TransactionClient,
    id: string,
    data: Prisma.UserRoleUncheckedUpdateInput,
  ): Promise<UserRole> {
    return tx.userRole.update({ where: { id }, data });
  }

  createUserPermission(
    tx: Prisma.TransactionClient,
    data: Prisma.UserPermissionUncheckedCreateInput,
  ): Promise<UserPermission> {
    return tx.userPermission.create({ data });
  }

  updateUserPermission(
    tx: Prisma.TransactionClient,
    id: string,
    data: Prisma.UserPermissionUncheckedUpdateInput,
  ): Promise<UserPermission> {
    return tx.userPermission.update({ where: { id }, data });
  }

  findCompanyById(
    tx: Prisma.TransactionClient,
    id: string,
  ): Promise<Company | null> {
    return tx.company.findFirst({ where: { id } });
  }

  async lockCompanyById(
    tx: Prisma.TransactionClient,
    id: string,
  ): Promise<{
    id: string;
    type: string;
    status: string;
    primaryUserId: string;
    verifiedAt: Date | null;
    verifiedBy: string | null;
    suspendedAt: Date | null;
    suspendedReason: string | null;
    deletedAt: Date | null;
  } | null> {
    const rows = await tx.$queryRaw<
      {
        id: string;
        type: string;
        status: string;
        primaryUserId: string;
        verifiedAt: Date | string | null;
        verifiedBy: string | null;
        suspendedAt: Date | string | null;
        suspendedReason: string | null;
        deletedAt: Date | string | null;
      }[]
    >`
      SELECT "id", "type"::text AS "type", "status"::text AS "status",
             "primary_user_id" AS "primaryUserId",
             "verified_at" AS "verifiedAt", "verified_by" AS "verifiedBy",
             "suspended_at" AS "suspendedAt", "suspended_reason" AS "suspendedReason",
             "deleted_at" AS "deletedAt"
      FROM "companies"
      WHERE "id" = ${id}::uuid
      FOR UPDATE
    `;
    const row = rows[0];
    if (row === undefined) {
      return null;
    }
    return {
      id: row.id,
      type: row.type,
      status: row.status,
      primaryUserId: row.primaryUserId,
      verifiedAt:
        row.verifiedAt === null
          ? null
          : row.verifiedAt instanceof Date
            ? row.verifiedAt
            : new Date(row.verifiedAt),
      verifiedBy: row.verifiedBy,
      suspendedAt:
        row.suspendedAt === null
          ? null
          : row.suspendedAt instanceof Date
            ? row.suspendedAt
            : new Date(row.suspendedAt),
      suspendedReason: row.suspendedReason,
      deletedAt:
        row.deletedAt === null
          ? null
          : row.deletedAt instanceof Date
            ? row.deletedAt
            : new Date(row.deletedAt),
    };
  }

  async findActiveCompanyMembership(
    tx: Prisma.TransactionClient,
    companyId: string,
    userId: string,
  ): Promise<{ id: string; status: string } | null> {
    const rows = await tx.$queryRaw<{ id: string; status: string }[]>`
      SELECT "id", "status"::text AS "status"
      FROM "company_members"
      WHERE "company_id" = ${companyId}::uuid
        AND "user_id" = ${userId}::uuid
        AND "status" = 'active'
      FOR SHARE
    `;
    return rows[0] ?? null;
  }

  updateCompany(
    tx: Prisma.TransactionClient,
    id: string,
    data: Prisma.CompanyUncheckedUpdateInput,
  ): Promise<Company> {
    return tx.company.update({ where: { id }, data });
  }

  /**
   * Bounded dealer-only list query for admin reads (ADMIN-04).
   *
   * Eligibility filters (dealer type, non-deleted) and the count query share
   * the same `where` object. The list projection does not select phone, STIR,
   * moderation or internal columns. Sorting is allowlisted and always ends with
   * the unique `id` tie-breaker.
   */
  async findDealerCompanies(
    query: DealerCompanyListQuery,
  ): Promise<DealerCompanyListPage> {
    const where: Prisma.CompanyWhereInput = {
      type: CompanyType.dealer,
      deletedAt: null,
    };
    if (query.status !== undefined) {
      where.status = query.status;
    }
    if (query.regionId !== undefined) {
      where.regionId = query.regionId;
    }
    if (query.q !== undefined) {
      where.name = { contains: query.q, mode: 'insensitive' };
    }

    const orderBy = [
      { [query.sortBy]: query.sortOrder },
      { id: 'asc' },
    ] as Prisma.CompanyOrderByWithRelationInput[];

    const listSelect = {
      id: true,
      name: true,
      type: true,
      status: true,
      regionId: true,
      logoUrl: true,
      createdAt: true,
      updatedAt: true,
    } as const;

    const [items, total] = await Promise.all([
      this.prisma.company.findMany({
        where,
        orderBy,
        skip: query.skip,
        take: query.take,
        select: listSelect,
      }),
      this.prisma.company.count({ where }),
    ]);
    return { items, total };
  }

  /**
   * Single dealer-only detail query for admin reads (ADMIN-04).
   *
   * Dealer type and non-deleted eligibility are part of the query, so a store,
   * distributor, deleted or missing company resolves to null. One query loads
   * the optional dealer phone; no separate N+1 lookup is made.
   */
  findDealerCompanyById(id: string): Promise<DealerCompanyDetailRow | null> {
    return this.prisma.company.findFirst({
      where: {
        id,
        type: CompanyType.dealer,
        deletedAt: null,
      },
      select: {
        id: true,
        name: true,
        type: true,
        status: true,
        regionId: true,
        logoUrl: true,
        createdAt: true,
        updatedAt: true,
        stir: true,
        dealer: { select: { phone: true } },
      },
    });
  }
}
