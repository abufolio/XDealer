import type { Prisma } from '../generated/prisma/client.js';

export const COMPANY_OWNER_MEMBERSHIP_PROVISIONER = Symbol(
  'xdealer.companyOwnerMembershipProvisioner',
);

export interface CompanyOwnerMembershipProvisioner {
  provisionOwnerMembership(
    tx: Prisma.TransactionClient,
    companyId: string,
    userId: string,
  ): Promise<void>;
}