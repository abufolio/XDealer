import { beforeEach, describe, expect, it } from 'vitest';

import { NotFoundException } from '@nestjs/common';

import { Prisma as PrismaNamespace } from '../generated/prisma/client.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { SessionRepository } from './session.repository.js';

const NOW = new Date('2026-12-21T12:00:00.000Z');
const LATER = new Date('2026-12-21T12:05:00.000Z');
const ALICE = '11111111-1111-4111-8111-111111111111';
const BOB = '22222222-2222-4222-8222-222222222222';
const SESSION_A1 = 'a0000000-0000-4000-8000-000000000001';
const SESSION_A2 = 'a0000000-0000-4000-8000-000000000002';
const SESSION_B1 = 'a0000000-0000-4000-8000-000000000003';

interface SessionRow {
  id: string;
  userId: string;
  revokedAt: Date | null;
}

interface TokenRow {
  id: string;
  userId: string;
  sessionId: string;
  tokenHash: string;
  revokedAt: Date | null;
}

interface State {
  sessions: Map<string, SessionRow>;
  tokens: Map<string, TokenRow>;
}

function seed(): State {
  return {
    sessions: new Map([
      [SESSION_A1, { id: SESSION_A1, userId: ALICE, revokedAt: null }],
      [SESSION_A2, { id: SESSION_A2, userId: ALICE, revokedAt: null }],
      [SESSION_B1, { id: SESSION_B1, userId: BOB, revokedAt: null }],
    ]),
    tokens: new Map([
      [
        'token-a1-1',
        { id: 'token-a1-1', userId: ALICE, sessionId: SESSION_A1, tokenHash: 'hash-a1-1', revokedAt: null },
      ],
      [
        'token-a1-2',
        { id: 'token-a1-2', userId: ALICE, sessionId: SESSION_A1, tokenHash: 'hash-a1-2', revokedAt: NOW },
      ],
      [
        'token-a2-1',
        { id: 'token-a2-1', userId: ALICE, sessionId: SESSION_A2, tokenHash: 'hash-a2-1', revokedAt: null },
      ],
      [
        'token-b1-1',
        { id: 'token-b1-1', userId: BOB, sessionId: SESSION_B1, tokenHash: 'hash-b1-1', revokedAt: null },
      ],
    ]),
  };
}

interface Where {
  id?: string;
  userId?: string;
  sessionId?: string;
  revokedAt?: Date | null;
}

interface DelegateArgs {
  where?: Where;
  data?: { revokedAt?: Date };
  select?: Record<string, boolean>;
}

/**
 * Controlled in-memory Prisma double. It models updateMany predicates and
 * snapshot/restore rollback. It does not model PostgreSQL locking, isolation
 * anomalies or concurrency.
 */
function makeFakePrisma(initial: State) {
  let state: State = initial;
  let failNextTokenUpdate = false;

  const matches = (row: { id?: string; userId: string; sessionId?: string; revokedAt: Date | null }, where: Where = {}) => {
    if (where.id !== undefined && row.id !== where.id) return false;
    if (where.userId !== undefined && row.userId !== where.userId) return false;
    if (where.sessionId !== undefined && row.sessionId !== where.sessionId) return false;
    if (where.revokedAt === null && row.revokedAt !== null) return false;
    if (where.revokedAt instanceof Date && row.revokedAt?.getTime() !== where.revokedAt.getTime()) {
      return false;
    }
    return true;
  };

  const delegates = {
    userSession: {
      updateMany: async (args: DelegateArgs) => {
        let count = 0;
        for (const session of state.sessions.values()) {
          if (matches(session, args.where)) {
            session.revokedAt = args.data?.revokedAt ?? session.revokedAt;
            count += 1;
          }
        }
        return { count };
      },
      findFirst: async (args: DelegateArgs) => {
        for (const session of state.sessions.values()) {
          if (matches(session, args.where)) {
            return args.select?.id === true ? { id: session.id } : { ...session };
          }
        }
        return null;
      },
    },
    refreshToken: {
      updateMany: async (args: DelegateArgs) => {
        if (failNextTokenUpdate) {
          failNextTokenUpdate = false;
          throw new Error('injected token update failure');
        }
        let count = 0;
        for (const token of state.tokens.values()) {
          if (matches(token, args.where)) {
            token.revokedAt = args.data?.revokedAt ?? token.revokedAt;
            count += 1;
          }
        }
        return { count };
      },
    },
  };

  const snapshot = (): State => ({
    sessions: new Map(
      [...state.sessions.values()].map((row) => [row.id, { ...row }]),
    ),
    tokens: new Map(
      [...state.tokens.values()].map((row) => [row.id, { ...row }]),
    ),
  });

  const transaction = async (
    operation: (tx: typeof delegates) => Promise<unknown>,
    options?: unknown,
  ) => {
    expect(options).toEqual({
      isolationLevel: PrismaNamespace.TransactionIsolationLevel.ReadCommitted,
    });
    const before = snapshot();
    try {
      return await operation(delegates);
    } catch (error) {
      state = before;
      throw error;
    }
  };

  return {
    prisma: { ...delegates, $transaction: transaction } as unknown as PrismaService,
    state: () => state,
    failNextTokenUpdate: () => {
      failNextTokenUpdate = true;
    },
    transaction,
  };
}

describe('SessionRepository (controlled Prisma doubles, not PostgreSQL verification)', () => {
  let seeded: State;
  let fake: ReturnType<typeof makeFakePrisma>;
  let repository: SessionRepository;

  beforeEach(() => {
    seeded = seed();
    fake = makeFakePrisma(seeded);
    repository = new SessionRepository(fake.prisma);
  });

  it('revokes an owned session and only the active tokens of that session', async () => {
    await repository.transaction((tx) =>
      repository.revokeOwnedSession(tx, ALICE, SESSION_A1, NOW),
    );

    const state = fake.state();
    expect(state.sessions.get(SESSION_A1)?.revokedAt).toEqual(NOW);
    expect(state.sessions.get(SESSION_A2)?.revokedAt).toBeNull();
    expect(state.sessions.get(SESSION_B1)?.revokedAt).toBeNull();
    expect(state.tokens.get('token-a1-1')?.revokedAt).toEqual(NOW);
    // Already revoked token keeps its original timestamp.
    expect(state.tokens.get('token-a1-2')?.revokedAt).toEqual(NOW);
    expect(state.tokens.get('token-a2-1')?.revokedAt).toBeNull();
    expect(state.tokens.get('token-b1-1')?.revokedAt).toBeNull();
    // Token hashes are neither read nor modified by revocation.
    expect(state.tokens.get('token-a1-1')?.tokenHash).toBe('hash-a1-1');
    expect(fake.state().tokens.get('token-a1-2')?.revokedAt).toBe(NOW);
  });

  it('is idempotent for repeated revocation by the owning user', async () => {
    await repository.transaction((tx) =>
      repository.revokeOwnedSession(tx, ALICE, SESSION_A1, NOW),
    );

    await expect(
      repository.transaction((tx) =>
        repository.revokeOwnedSession(tx, ALICE, SESSION_A1, LATER),
      ),
    ).resolves.toBeUndefined();

    const state = fake.state();
    expect(state.sessions.get(SESSION_A1)?.revokedAt).toEqual(NOW);
    expect(state.tokens.get('token-a1-1')?.revokedAt).toEqual(NOW);
    expect(state.tokens.get('token-a2-1')?.revokedAt).toBeNull();
  });

  it('rejects a foreign session with 404 and makes no change', async () => {
    await expect(
      repository.transaction((tx) =>
        repository.revokeOwnedSession(tx, ALICE, SESSION_B1, NOW),
      ),
    ).rejects.toBeInstanceOf(NotFoundException);

    const state = fake.state();
    expect(state.sessions.get(SESSION_B1)?.revokedAt).toBeNull();
    expect(state.tokens.get('token-b1-1')?.revokedAt).toBeNull();
  });

  it('rejects an unknown session with 404', async () => {
    await expect(
      repository.transaction((tx) =>
        repository.revokeOwnedSession(tx, ALICE, SESSION_A2.replace(/2$/, '9'), NOW),
      ),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('revokes all owned sessions and tokens without touching another user', async () => {
    await repository.transaction((tx) =>
      repository.revokeAllOwnedSessions(tx, ALICE, NOW),
    );

    const state = fake.state();
    expect(state.sessions.get(SESSION_A1)?.revokedAt).toEqual(NOW);
    expect(state.sessions.get(SESSION_A2)?.revokedAt).toEqual(NOW);
    expect(state.sessions.get(SESSION_B1)?.revokedAt).toBeNull();
    expect(state.tokens.get('token-a1-1')?.revokedAt).toEqual(NOW);
    expect(state.tokens.get('token-a2-1')?.revokedAt).toEqual(NOW);
    expect(state.tokens.get('token-b1-1')?.revokedAt).toBeNull();
  });

  it('is idempotent for repeated revoke-all without changing prior timestamps', async () => {
    await repository.transaction((tx) =>
      repository.revokeAllOwnedSessions(tx, ALICE, NOW),
    );

    await expect(
      repository.transaction((tx) =>
        repository.revokeAllOwnedSessions(tx, ALICE, LATER),
      ),
    ).resolves.toBeUndefined();

    const state = fake.state();
    expect(state.sessions.get(SESSION_A1)?.revokedAt).toEqual(NOW);
    expect(state.sessions.get(SESSION_A2)?.revokedAt).toEqual(NOW);
    expect(state.tokens.get('token-a1-1')?.revokedAt).toEqual(NOW);
  });

  it('rolls back the session update when the token update fails in the controlled transaction', async () => {
    fake.failNextTokenUpdate();

    await expect(
      repository.transaction((tx) =>
        repository.revokeOwnedSession(tx, ALICE, SESSION_A1, NOW),
      ),
    ).rejects.toThrow('injected token update failure');

    const state = fake.state();
    expect(state.sessions.get(SESSION_A1)?.revokedAt).toBeNull();
    expect(state.tokens.get('token-a1-1')?.revokedAt).toBeNull();
  });
});
