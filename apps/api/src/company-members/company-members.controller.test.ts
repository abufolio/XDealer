import { describe, expect, it, vi } from 'vitest';

import { UnauthorizedException } from '@nestjs/common';

import type { CompanyMember } from '../generated/prisma/client.js';
import { requireAuthContext } from '../common/auth-context.js';
import { CompanyMembersController } from './company-members.controller.js';
import type { CompanyMembersService } from './company-members.service.js';
import type { AddCompanyMemberDto } from './dto/add-company-member.dto.js';
import type { ListCompanyMembersQueryDto } from './dto/list-company-members-query.dto.js';

function makeService() {
  return {
    addMember: vi.fn(),
    listMembers: vi.fn(),
    revokeMembership: vi.fn(),
  } as unknown as CompanyMembersService;
}

const AUTH = {
  userId: '11111111-1111-4111-8111-111111111111',
  sessionId: '22222222-2222-4222-8222-222222222222',
};

describe('CompanyMembersController', () => {
  it('adds a member through the authenticated user', async () => {
    const service = makeService();
    const controller = new CompanyMembersController(service);
    const member = { id: 'member-1' } as unknown as CompanyMember;
    (service.addMember as ReturnType<typeof vi.fn>).mockResolvedValue(member);
    const body = { userId: 'user-2', roleId: 'role-1' } as AddCompanyMemberDto;

    const result = await controller.add(AUTH, 'company-1', body);

    expect(service.addMember).toHaveBeenCalledWith('company-1', AUTH.userId, body);
    expect(result).toEqual({ data: member });
  });

  it('returns a paginated member list', async () => {
    const service = makeService();
    const controller = new CompanyMembersController(service);
    const page = {
      data: [],
      meta: { page: 1, limit: 20, total: 0, totalPages: 0 },
    };
    (service.listMembers as ReturnType<typeof vi.fn>).mockResolvedValue(page);
    const query = { page: 1, limit: 20 } as ListCompanyMembersQueryDto;

    const result = await controller.list(AUTH, 'company-1', query);

    expect(service.listMembers).toHaveBeenCalledWith('company-1', AUTH.userId, query);
    expect(result).toBe(page);
  });

  it('revokes a membership', async () => {
    const service = makeService();
    const controller = new CompanyMembersController(service);
    const member = { id: 'member-1', status: 'removed' } as unknown as CompanyMember;
    (service.revokeMembership as ReturnType<typeof vi.fn>).mockResolvedValue(member);

    const result = await controller.revoke(AUTH, 'company-1', 'user-2');

    expect(service.revokeMembership).toHaveBeenCalledWith('company-1', 'user-2', AUTH.userId);
    expect(result).toEqual({ data: member });
  });
});

describe('requireAuthContext', () => {
  it('rejects a request without an auth context', () => {
    try {
      requireAuthContext({});
      throw new Error('expected rejection');
    } catch (caught) {
      expect(caught).toBeInstanceOf(UnauthorizedException);
    }
  });
});