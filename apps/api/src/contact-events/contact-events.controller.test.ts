import 'reflect-metadata';

import { describe, expect, it, vi } from 'vitest';
import { ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';

import { attachAuthContext } from '../common/auth-context.js';
import { REQUIRE_PERMISSION_KEY } from '../common/permissions.decorator.js';
import { PermissionsGuard } from '../auth/permissions.guard.js';
import { ContactEventsController } from './contact-events.controller.js';
import type { ContactEventsService } from './contact-events.service.js';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const COMPANY_ID = '22222222-2222-4222-8222-222222222222';
const OFFER_ID = '33333333-3333-4333-8333-333333333333';
const SESSION_ID = '44444444-4444-4444-8444-444444444444';

describe('ContactEventsController', () => {
  it('marks POST contact as company-scoped contact:create', () => {
    expect(
      Reflect.getMetadata(
        REQUIRE_PERMISSION_KEY,
        ContactEventsController.prototype.createContact,
      ),
    ).toEqual({
      permission: 'contact:create',
      scope: 'company',
      companyParam: 'companyId',
    });
  });

  it('delegates with the authenticated user, route ids and validated body', async () => {
    const service = {
      createContact: vi.fn().mockResolvedValue({ data: { id: 'event-1' } }),
    } as unknown as ContactEventsService;
    const controller = new ContactEventsController(service);
    const body = { channel: 'phone' } as const;

    await controller.createContact(
      { userId: USER_ID, sessionId: SESSION_ID },
      COMPANY_ID,
      OFFER_ID,
      body,
    );

    expect(service.createContact).toHaveBeenCalledWith(
      COMPANY_ID,
      OFFER_ID,
      USER_ID,
      body,
    );
  });

  it('calls the authorization provider with contact:create and the route companyId', async () => {
    const authorize = vi.fn().mockResolvedValue({ allowed: true });
    const guard = new PermissionsGuard(new Reflector(), { authorize } as never);
    const request: Record<PropertyKey, unknown> = {
      params: { companyId: COMPANY_ID, offerId: OFFER_ID },
    };
    attachAuthContext(request, { userId: USER_ID, sessionId: SESSION_ID });
    const context = {
      getType: () => 'http',
      getHandler: () => ContactEventsController.prototype.createContact,
      getClass: () => ContactEventsController,
      switchToHttp: () => ({ getRequest: () => request }),
    } as never;

    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(authorize).toHaveBeenCalledWith({
      actorUserId: USER_ID,
      permission: 'contact:create',
      companyId: COMPANY_ID,
    });
  });

  it('fails closed when contact:create is not granted', async () => {
    const authorize = vi.fn().mockResolvedValue({ allowed: false });
    const guard = new PermissionsGuard(new Reflector(), { authorize } as never);
    const request: Record<PropertyKey, unknown> = {
      params: { companyId: COMPANY_ID, offerId: OFFER_ID },
    };
    attachAuthContext(request, { userId: USER_ID, sessionId: SESSION_ID });
    const context = {
      getType: () => 'http',
      getHandler: () => ContactEventsController.prototype.createContact,
      getClass: () => ContactEventsController,
      switchToHttp: () => ({ getRequest: () => request }),
    } as never;

    await expect(guard.canActivate(context)).rejects.toBeInstanceOf(ForbiddenException);
  });
});
