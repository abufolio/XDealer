import { beforeEach, describe, expect, it, vi } from 'vitest';

import { Prisma } from '../generated/prisma/client.js';
import { AuditActorType } from '../generated/prisma/enums.js';
import type { AuditLog } from '../generated/prisma/client.js';
import type { AuditRepository } from './audit.repository.js';
import { AuditService } from './audit.service.js';
import type { AuditRecordInput } from './audit.types.js';

const ACTOR_ID = '11111111-1111-4111-8111-111111111111';
const COMPANY_ID = '22222222-2222-4222-8222-222222222222';
const ENTITY_ID = '33333333-3333-4333-8333-333333333333';
const IP_HASH = 'a'.repeat(64);

const AUDIT_ROW = {
  id: 'audit-1',
  actorUserId: ACTOR_ID,
  actorType: AuditActorType.user,
  companyId: COMPANY_ID,
  action: 'dealer.verified',
  entityType: 'Company',
  entityId: ENTITY_ID,
  before: null,
  after: null,
  ipHash: null,
  userAgent: null,
  requestId: null,
  createdAt: new Date('2026-01-01T00:00:00.000Z'),
} as unknown as AuditLog;

function makeRepository(): { create: ReturnType<typeof vi.fn> } {
  return { create: vi.fn() };
}

function tx(): Prisma.TransactionClient {
  return { marker: 'caller-transaction' } as unknown as Prisma.TransactionClient;
}

function makeInput(overrides: Partial<AuditRecordInput> = {}): AuditRecordInput {
  return {
    actorUserId: ACTOR_ID,
    actorType: AuditActorType.user,
    action: 'dealer.verified',
    entityType: 'Company',
    ...overrides,
  };
}

describe('AuditService', () => {
  let repository: { create: ReturnType<typeof vi.fn> };
  let service: AuditService;

  beforeEach(() => {
    repository = makeRepository();
    service = new AuditService(repository as unknown as AuditRepository);
  });

  it('maps every audit field and generates an id', async () => {
    repository.create.mockResolvedValue(AUDIT_ROW);
    const transaction = tx();
    const input: AuditRecordInput = {
      actorUserId: ACTOR_ID,
      actorType: AuditActorType.user,
      companyId: COMPANY_ID,
      action: 'dealer.verified',
      entityType: 'Company',
      entityId: ENTITY_ID,
      ipHash: IP_HASH,
      userAgent: 'Mozilla/5.0',
      requestId: 'req-1',
    };

    const result = await service.record(transaction, input);

    expect(result).toBe(AUDIT_ROW);
    expect(repository.create).toHaveBeenCalledOnce();
    const [calledTx, data] = repository.create.mock.calls[0] as [unknown, Record<string, unknown>];
    expect(calledTx).toBe(transaction);
    expect(data).toMatchObject({
      actorUserId: ACTOR_ID,
      actorType: AuditActorType.user,
      companyId: COMPANY_ID,
      action: 'dealer.verified',
      entityType: 'Company',
      entityId: ENTITY_ID,
      ipHash: IP_HASH,
      userAgent: 'Mozilla/5.0',
      requestId: 'req-1',
    });
    expect(typeof data['id']).toBe('string');
    expect(data['id']).not.toBe('');
  });

  it('redacts before/after and userAgent without mutating caller objects', async () => {
    repository.create.mockResolvedValue(AUDIT_ROW);
    const before = Object.freeze({
      contactPhone: '+998 90 123 4567',
      pwd: 'plain-secret',
      tokenHash: 'b'.repeat(64),
      safe: 'visible',
      nested: Object.freeze({ accessToken: 'nested-secret' }),
    });
    const after = Object.freeze({ note: 'token: marker-colon' });

    await service.record(
      tx(),
      makeInput({
        before,
        after,
        userAgent: 'Mozilla/5.0 Bearer marker-ua token: marker-ua-colon',
      }),
    );

    const [, data] = repository.create.mock.calls[0] as [unknown, Record<string, unknown>];
    const serialized = JSON.stringify({
      before: data['before'],
      after: data['after'],
      userAgent: data['userAgent'],
    });

    expect(serialized).not.toContain('plain-secret');
    expect(serialized).not.toContain('b'.repeat(64));
    expect(serialized).not.toContain('nested-secret');
    expect(serialized).not.toContain('marker-colon');
    expect(serialized).not.toContain('+998');
    expect(serialized).not.toContain('marker-ua');
    expect(serialized).not.toContain('marker-ua-colon');
    expect(data['before']).toMatchObject({
      contactPhone: '***4567',
      pwd: '[REDACTED]',
      tokenHash: '[REDACTED]',
      safe: 'visible',
      nested: { accessToken: '[REDACTED]' },
    });
    expect(before.contactPhone).toBe('+998 90 123 4567');
    expect(before.pwd).toBe('plain-secret');
    expect(before.nested.accessToken).toBe('nested-secret');
    expect(after.note).toBe('token: marker-colon');
  });

  it('omits undefined before/after and maps null JSON payloads to Prisma.JsonNull', async () => {
    repository.create.mockResolvedValue(AUDIT_ROW);

    await service.record(tx(), makeInput());
    const [, omitted] = repository.create.mock.calls[0] as [unknown, Record<string, unknown>];
    expect('before' in omitted).toBe(false);
    expect('after' in omitted).toBe(false);

    await service.record(tx(), makeInput({ before: null, after: null }));
    const [, nulled] = repository.create.mock.calls[1] as [unknown, Record<string, unknown>];
    expect(nulled['before']).toBe(Prisma.JsonNull);
    expect(nulled['after']).toBe(Prisma.JsonNull);
  });

  it('accepts exact schema boundaries and opaque ipHash encodings', async () => {
    repository.create.mockResolvedValue(AUDIT_ROW);

    await expect(
      service.record(
        tx(),
        makeInput({
          action: 'a'.repeat(80),
          entityType: 'e'.repeat(60),
          ipHash: 'f'.repeat(64),
          requestId: 'r'.repeat(64),
          userAgent: 'u'.repeat(255),
        }),
      ),
    ).resolves.toBe(AUDIT_ROW);

    await expect(
      service.record(tx(), makeInput({ ipHash: 'A'.repeat(43) })),
    ).resolves.toBe(AUDIT_ROW);

    expect(repository.create).toHaveBeenCalledTimes(2);
  });

  it('accepts emoji and combining character boundaries by character count', async () => {
    repository.create.mockResolvedValue(AUDIT_ROW);

    await expect(
      service.record(
        tx(),
        makeInput({
          action: '😀'.repeat(80),
          entityType: '😀'.repeat(60),
          ipHash: 'a'.repeat(64),
          requestId: '😀'.repeat(64),
          userAgent: '😀'.repeat(255),
        }),
      ),
    ).resolves.toBe(AUDIT_ROW);

    await expect(
      service.record(
        tx(),
        makeInput({
          action: 'e\u0301'.repeat(40),
          entityType: 'e\u0301'.repeat(30),
          requestId: 'e\u0301'.repeat(32),
          userAgent: 'e\u0301'.repeat(127) + 'e',
        }),
      ),
    ).resolves.toBe(AUDIT_ROW);

    expect(repository.create).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['action over 80', { action: 'a'.repeat(81) }],
    ['action over 80 emoji', { action: '😀'.repeat(81) }],
    ['action over 80 combining', { action: 'e\u0301'.repeat(41) }],
    ['entityType over 60', { entityType: 'e'.repeat(61) }],
    ['entityType over 60 emoji', { entityType: '😀'.repeat(61) }],
    ['entityType over 60 combining', { entityType: 'e\u0301'.repeat(31) }],
    ['requestId over 64', { requestId: 'r'.repeat(65) }],
    ['requestId over 64 emoji', { requestId: '😀'.repeat(65) }],
    ['requestId over 64 combining', { requestId: 'e\u0301'.repeat(33) }],
    ['userAgent over 255', { userAgent: 'u'.repeat(256) }],
    ['userAgent over 255 emoji', { userAgent: '😀'.repeat(256) }],
    ['userAgent over 255 combining', { userAgent: 'e\u0301'.repeat(128) }],
    ['ipHash empty', { ipHash: '' }],
    ['ipHash over 64', { ipHash: 'a'.repeat(65) }],
    ['ipHash with spaces', { ipHash: 'a'.repeat(63) + ' ' }],
    ['ipHash raw IPv4', { ipHash: '192.168.1.10' }],
    ['ipHash raw IPv6', { ipHash: '2001:db8::1' }],
    ['ipHash with emoji', { ipHash: '😀'.repeat(64) }],
    ['ipHash with combining characters', { ipHash: 'e\u0301'.repeat(32) }],
  ] as const)('rejects %s', async (_name, overrides) => {
    await expect(service.record(tx(), makeInput(overrides))).rejects.toThrow();
    expect(repository.create).not.toHaveBeenCalled();
  });

  it.each([
    ['companyId malformed', { companyId: 'company-1' }],
    ['companyId whitespace padded', { companyId: ` ${COMPANY_ID} ` }],
    ['companyId empty', { companyId: '' }],
    ['entityId malformed', { entityId: 'entity-1' }],
    ['entityId whitespace padded', { entityId: ` ${ENTITY_ID} ` }],
  ] as const)('rejects %s before persistence', async (_name, overrides) => {
    await expect(service.record(tx(), makeInput(overrides))).rejects.toThrow();
    expect(repository.create).not.toHaveBeenCalled();
  });

  it('rejects invalid user and system actors', async () => {
    await expect(
      service.record(tx(), {
        actorType: AuditActorType.user,
        action: 'dealer.verified',
        entityType: 'Company',
      }),
    ).rejects.toThrow('Audit user actor requires a UUID actorUserId.');

    await expect(
      service.record(tx(), makeInput({ actorUserId: '   ' })),
    ).rejects.toThrow('Audit user actor requires a UUID actorUserId.');

    await expect(
      service.record(tx(), makeInput({ actorUserId: 'user-1' })),
    ).rejects.toThrow('Audit user actor requires a UUID actorUserId.');

    await expect(
      service.record(tx(), makeInput({ actorType: AuditActorType.system })),
    ).rejects.toThrow('Audit system actor must not include actorUserId.');

    await expect(
      service.record(
        tx(),
        makeInput({ actorType: 'unknown' as AuditActorType }),
      ),
    ).rejects.toThrow('Unknown audit actor type.');

    expect(repository.create).not.toHaveBeenCalled();
  });

  it.each([
    ['Buffer', { binary: Buffer.from('secret-bytes') }, /Unsupported audit payload value type: Buffer\./],
    ['Map', { map: new Map([['password', 'secret']]) }, /Unsupported audit payload value type: Map\./],
    ['NaN', { number: Number.NaN }, /Unsupported audit payload number: NaN\./],
    ['Infinity', { number: Number.POSITIVE_INFINITY }, /Unsupported audit payload number: Infinity\./],
  ] as const)(
    'rejects unsupported %s payloads before persistence',
    async (_name, before, expected) => {
      await expect(service.record(tx(), makeInput({ before }))).rejects.toThrow(expected);
      expect(repository.create).not.toHaveBeenCalled();
    },
  );

  it('shares one payload node budget across before and after', async () => {
    repository.create.mockResolvedValue(AUDIT_ROW);
    const before = Object.fromEntries(
      Array.from({ length: 999 }, (_, index) => [`key${index}`, index]),
    );
    const after = { visible: true };

    await service.record(tx(), makeInput({ before, after }));

    const [, data] = repository.create.mock.calls[0] as [unknown, Record<string, unknown>];
    expect(Object.keys(data['before'] as Record<string, unknown>)).toHaveLength(999);
    expect((data['before'] as Record<string, unknown>)['[TRUNCATED]']).toBeUndefined();
    expect(data['after']).toBe('[TRUNCATED: global node limit 1000 exceeded]');
  });

  it('normalizes undefined payload values before persistence', async () => {
    repository.create.mockResolvedValue(AUDIT_ROW);

    await service.record(
      tx(),
      makeInput({
        before: {
          list: [1, undefined, [undefined, { keep: 1, drop: undefined }]],
        },
      }),
    );

    const [, data] = repository.create.mock.calls[0] as [unknown, Record<string, unknown>];
    expect(data['before']).toEqual({ list: [1, null, [null, { keep: 1 }]] });
    expect(JSON.stringify(data['before'])).not.toContain('undefined');
  });

  it('replaces unsupported values under sensitive keys without rejecting the audit write', async () => {
    repository.create.mockResolvedValue(AUDIT_ROW);

    await service.record(
      tx(),
      makeInput({ before: { password: new Map([['x', 'y']]) } }),
    );

    const [, data] = repository.create.mock.calls[0] as [unknown, Record<string, unknown>];
    expect(data['before']).toEqual({ password: '[REDACTED]' });
  });

  it('propagates a repository write failure unchanged', async () => {
    const failure = new Error('audit insert failed');
    repository.create.mockRejectedValue(failure);

    await expect(service.record(tx(), makeInput())).rejects.toBe(failure);
  });

  it('bounds a 255-code-point userAgent after redaction markers expand it', async () => {
    repository.create.mockResolvedValue(AUDIT_ROW);
    const parts = Array.from({ length: 26 }, (_, index) => `token:S${index}`);
    const userAgent = `${parts.join(' ')}abcdef`;
    expect([...userAgent]).toHaveLength(255);

    await expect(service.record(tx(), makeInput({ userAgent }))).resolves.toBe(AUDIT_ROW);

    const [, data] = repository.create.mock.calls[0] as [unknown, Record<string, unknown>];
    const redacted = data['userAgent'] as string;
    expect([...redacted].length).toBeLessThanOrEqual(255);
    expect(redacted).not.toMatch(/S\d+/);
    expect(redacted).not.toContain('token:S');
    expect(redacted).toContain('[REDACTED]');
    expect(redacted.split('[REDACTED]').join('')).not.toContain('[REDACTED');
    expect(JSON.stringify(redacted)).not.toContain('S0');
  });

  it('still rejects a 256-code-point userAgent before redaction', async () => {
    const parts = Array.from({ length: 26 }, (_, index) => `token:S${index}`);
    const userAgent = `${parts.join(' ')}abcdefg`;
    expect([...userAgent]).toHaveLength(256);

    await expect(service.record(tx(), makeInput({ userAgent }))).rejects.toThrow(
      'Audit userAgent must be at most 255 characters.',
    );
    expect(repository.create).not.toHaveBeenCalled();
  });

  it('shares one node budget across large adversarial before and after payloads', async () => {
    repository.create.mockResolvedValue(AUDIT_ROW);
    const oversized = 'k'.repeat(300);
    const before: Record<string, unknown> = Object.fromEntries(
      Array.from({ length: 600 }, (_, index) => [`before${index}`, `visible-${index}`]),
    );
    before['password'] = 'service-secret';
    before[oversized] = 'oversized-secret';
    const after: Record<string, unknown> = Object.fromEntries(
      Array.from({ length: 600 }, (_, index) => [
        `after${index}`,
        index % 2 === 0 ? `after-value-${index}` : 'token=after-secret',
      ]),
    );

    await service.record(tx(), makeInput({ before, after }));

    const [, data] = repository.create.mock.calls[0] as [unknown, Record<string, unknown>];
    const beforeResult = data['before'] as Record<string, unknown>;
    const afterResult = data['after'] as Record<string, unknown>;
    const serialized = JSON.stringify({ before: beforeResult, after: afterResult });

    expect(Object.keys(beforeResult)).toHaveLength(602);
    expect(beforeResult['password']).toBe('[REDACTED]');
    expect(beforeResult['[REDACTED: key exceeds max length 128]']).toBe('[REDACTED]');
    const afterKeys = Object.keys(afterResult);
    expect(afterKeys).toHaveLength(397);
    expect(afterKeys).toContain('[TRUNCATED]');
    expect(afterResult['[TRUNCATED]']).toBe(
      '[TRUNCATED: global node limit 1000 exceeded; remaining object keys omitted]',
    );
    expect(serialized).not.toContain('service-secret');
    expect(serialized).not.toContain('oversized-secret');
    expect(serialized).not.toContain('after-secret');
    expect(serialized).not.toContain(oversized);
  });
});
