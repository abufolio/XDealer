import { describe, expect, it, vi } from 'vitest';

import { UnauthorizedException } from '@nestjs/common';

import type { SessionRepository } from './session.repository.js';
import { SessionService } from './session.service.js';

const NOW = new Date('2026-12-21T12:00:00.000Z');
const ALICE = '11111111-1111-4111-8111-111111111111';
const SESSION_ONE = '22222222-2222-4222-8222-222222222222';
const SESSION_TWO = '33333333-3333-4333-8333-333333333333';

function makeHarness(clock: () => Date = () => NOW) {
  const tx = { marker: 'caller-owned-transaction' };
  const repository = {
    transaction: vi.fn(async (operation: (client: unknown) => Promise<unknown>) =>
      operation(tx),
    ),
    revokeOwnedSession: vi.fn(async () => undefined),
    revokeAllOwnedSessions: vi.fn(async () => undefined),
  };
  const service = new SessionService(
    repository as unknown as SessionRepository,
    clock,
  );
  return { service, repository, tx };
}

describe('SessionService (controlled doubles)', () => {
  it('logs out the current session through a caller-owned transaction', async () => {
    const { service, repository, tx } = makeHarness();

    await service.logoutCurrentSession(ALICE.toUpperCase(), SESSION_ONE.toUpperCase());

    expect(repository.transaction).toHaveBeenCalledOnce();
    expect(repository.revokeOwnedSession).toHaveBeenCalledWith(tx, ALICE, SESSION_ONE, NOW);
    expect(repository.revokeAllOwnedSessions).not.toHaveBeenCalled();
  });

  it('revokes one named session only for the authenticated actor', async () => {
    const { service, repository, tx } = makeHarness();

    await service.revokeOwnedSession(ALICE, SESSION_TWO);

    expect(repository.transaction).toHaveBeenCalledOnce();
    expect(repository.revokeOwnedSession).toHaveBeenCalledWith(tx, ALICE, SESSION_TWO, NOW);
  });

  it('revokes all sessions only for the authenticated actor', async () => {
    const { service, repository, tx } = makeHarness();

    await service.revokeAllSessions(ALICE);

    expect(repository.transaction).toHaveBeenCalledOnce();
    expect(repository.revokeAllOwnedSessions).toHaveBeenCalledWith(tx, ALICE, NOW);
    expect(repository.revokeOwnedSession).not.toHaveBeenCalled();
  });

  it('rejects a malformed actor or session identity with 401 before any write', async () => {
    const { service, repository } = makeHarness();

    for (const action of [
      () => service.logoutCurrentSession('not-a-uuid', SESSION_ONE),
      () => service.logoutCurrentSession(ALICE, 'not-a-uuid'),
      () => service.revokeOwnedSession('not-a-uuid', SESSION_ONE),
      () => service.revokeAllSessions('not-a-uuid'),
    ]) {
      await expect(action()).rejects.toBeInstanceOf(UnauthorizedException);
    }

    expect(repository.transaction).not.toHaveBeenCalled();
    expect(repository.revokeOwnedSession).not.toHaveBeenCalled();
    expect(repository.revokeAllOwnedSessions).not.toHaveBeenCalled();
  });

  it('does not open a transaction when the clock is invalid', async () => {
    const { service, repository } = makeHarness(() => new Date(Number.NaN));

    await expect(service.logoutCurrentSession(ALICE, SESSION_ONE)).rejects.toThrow(
      'Invalid clock value.',
    );
    expect(repository.transaction).not.toHaveBeenCalled();
  });

  it('propagates a repository failure while using the transaction pass-through', async () => {
    const { service, repository, tx } = makeHarness();
    repository.revokeAllOwnedSessions.mockRejectedValueOnce(new Error('rollback marker'));

    await expect(service.revokeAllSessions(ALICE)).rejects.toThrow('rollback marker');
    expect(repository.revokeAllOwnedSessions).toHaveBeenCalledWith(tx, ALICE, NOW);
  });
});
