/**
 * PROVISIONAL audit action names and payload snapshots.
 *
 * The Owner decision register fixes that grant and revoke operations are
 * audited, but it does not approve final event names or payload semantics.
 * These constants are internal and provisional until that decision is recorded.
 * A later contract change must not be treated as a breaking API promise.
 */
export const PROVISIONAL_ADMIN_AUDIT_ACTIONS = {
  platformRoleGranted: 'admin.platform_role.granted',
  platformRoleRevoked: 'admin.platform_role.revoked',
  permissionGranted: 'admin.user_permission.granted',
  permissionRevoked: 'admin.user_permission.revoked',
  roleCreated: 'admin.role.created',
  permissionCreated: 'admin.permission.created',
  rolePermissionMapped: 'admin.role_permission.mapped',
} as const;

export interface UserRoleAuditSnapshot {
  readonly id: string;
  readonly userId: string;
  readonly roleId: string;
  readonly grantedBy: string | null;
  readonly revokedAt: Date | null;
  readonly revokedBy: string | null;
  readonly createdAt: Date;
}

export interface UserPermissionAuditSnapshot {
  readonly id: string;
  readonly userId: string;
  readonly permissionId: string;
  readonly companyId: string | null;
  readonly grantedBy: string;
  readonly reason: string;
  readonly expiresAt: Date;
  readonly revokedAt: Date | null;
  readonly revokedBy: string | null;
  readonly createdAt: Date;
}
