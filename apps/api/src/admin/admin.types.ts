import type { Prisma } from '../generated/prisma/client.js';

export interface GrantPlatformRoleInput {
  readonly userId: string;
  readonly roleId: string;
}

export interface RevokePlatformRoleInput {
  readonly userId: string;
  readonly roleId: string;
}

export interface GrantPermissionInput {
  readonly userId: string;
  readonly permissionId: string;
  readonly companyId?: string | null;
  readonly reason: string;
  readonly expiresAt: Date;
}

/**
 * Internal handoff transaction type.
 *
 * The caller owns the transaction. AdminModule never opens, commits or rolls
 * back a transaction on this path.
 */
export type AdminTransaction = Prisma.TransactionClient;
