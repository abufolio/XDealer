import type { CompanyMember } from '../generated/prisma/client.js';

export interface CompanyMemberEnvelope {
  data: CompanyMember;
}

export interface CompanyMemberListEnvelope {
  data: CompanyMember[];
  meta: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}