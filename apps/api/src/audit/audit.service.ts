import { randomUUID } from 'node:crypto';

import { Inject, Injectable } from '@nestjs/common';

import { AuditActorType } from '../generated/prisma/enums.js';
import { Prisma } from '../generated/prisma/client.js';
import type { AuditLog } from '../generated/prisma/client.js';
import { AuditRepository } from './audit.repository.js';
import {
  createAuditRedactionBudget,
  redactAuditPayload,
  redactAuditStringWithinLimit,
  type AuditRedactionBudget,
} from './audit.redaction.js';
import type { AuditRecordInput } from './audit.types.js';

type AuditJsonInput = Prisma.InputJsonValue | Prisma.NullableJsonNullValueInput;

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// Approved documents fix varchar(64) for a salted hash, but do not fix the
// hash algorithm, encoding, minimum length, salt/HMAC key management or
// rotation. Accept common opaque encodings without allowing raw IPv4 (dots)
// or IPv6 (colons). Those choices remain owner decisions.
const IP_HASH_PATTERN = /^[A-Za-z0-9+/=_-]+$/;

// Limits come from apps/api/prisma/schema.prisma AuditLog model.
const ACTION_MAX_LENGTH = 80;
const ENTITY_TYPE_MAX_LENGTH = 60;
const IP_HASH_MAX_LENGTH = 64;
const REQUEST_ID_MAX_LENGTH = 64;
const USER_AGENT_MAX_LENGTH = 255;

/**
 * Public audit write contract.
 *
 * `record` must run inside a caller-owned transaction. It never opens, commits
 * or rolls back a transaction. Any persistence failure propagates unchanged so
 * the caller's whole transaction rolls back.
 */
@Injectable()
export class AuditService {
  constructor(@Inject(AuditRepository) private readonly repository: AuditRepository) {}

  async record(tx: Prisma.TransactionClient, input: AuditRecordInput): Promise<AuditLog> {
    validateActor(input);
    validateOptionalUuid('companyId', input.companyId);
    validateOptionalUuid('entityId', input.entityId);
    assertMaxLength('action', input.action, ACTION_MAX_LENGTH);
    assertMaxLength('entityType', input.entityType, ENTITY_TYPE_MAX_LENGTH);

    if (input.requestId !== undefined && input.requestId !== null) {
      assertMaxLength('requestId', input.requestId, REQUEST_ID_MAX_LENGTH);
    }

    const ipHash = input.ipHash ?? null;
    if (ipHash !== null) {
      validateIpHash(ipHash);
    }

    // Validate the original input first. Redaction can expand markers, so a
    // valid original is bounded after redaction instead of being rejected.
    if (input.userAgent !== undefined && input.userAgent !== null) {
      assertMaxLength('userAgent', input.userAgent, USER_AGENT_MAX_LENGTH);
    }
    const userAgent =
      input.userAgent === undefined || input.userAgent === null
        ? input.userAgent ?? null
        : redactAuditStringWithinLimit(input.userAgent, USER_AGENT_MAX_LENGTH);
    if (userAgent !== null) {
      assertMaxLength('userAgent', userAgent, USER_AGENT_MAX_LENGTH);
    }

    const data: Prisma.AuditLogUncheckedCreateInput = {
      id: randomUUID(),
      actorUserId: input.actorUserId ?? null,
      actorType: input.actorType,
      companyId: input.companyId ?? null,
      action: input.action,
      entityType: input.entityType,
      entityId: input.entityId ?? null,
      ipHash,
      userAgent,
      requestId: input.requestId ?? null,
    };

    const redactionBudget = createAuditRedactionBudget();
    if (input.before !== undefined) {
      data.before = toAuditJson(input.before, redactionBudget);
    }
    if (input.after !== undefined) {
      data.after = toAuditJson(input.after, redactionBudget);
    }

    return this.repository.create(tx, data);
  }
}

function validateActor(input: AuditRecordInput): void {
  if (input.actorType === AuditActorType.user) {
    if (
      input.actorUserId === undefined ||
      input.actorUserId === null ||
      input.actorUserId.trim() === '' ||
      !UUID_PATTERN.test(input.actorUserId)
    ) {
      throw new Error('Audit user actor requires a UUID actorUserId.');
    }
    return;
  }

  if (input.actorType === AuditActorType.system) {
    if (input.actorUserId !== undefined && input.actorUserId !== null) {
      throw new Error('Audit system actor must not include actorUserId.');
    }
    return;
  }

  throw new Error('Unknown audit actor type.');
}

function validateOptionalUuid(field: string, value: string | null | undefined): void {
  if (value === undefined || value === null) {
    return;
  }
  if (value.trim() === '' || !UUID_PATTERN.test(value)) {
    throw new Error(`Audit ${field} must be a UUID when supplied.`);
  }
}

function assertMaxLength(field: string, value: string, maxLength: number): void {
  if ([...value].length > maxLength) {
    throw new Error(`Audit ${field} must be at most ${maxLength} characters.`);
  }
}

function validateIpHash(value: string): void {
  const length = [...value].length;
  if (length === 0 || length > IP_HASH_MAX_LENGTH || !IP_HASH_PATTERN.test(value)) {
    throw new Error(
      'Audit ipHash must be a non-empty opaque hash of at most 64 characters and must not be a raw IP address.',
    );
  }
}

function toAuditJson(value: unknown, budget: AuditRedactionBudget): AuditJsonInput {
  const redacted = redactAuditPayload(value, budget);
  if (redacted === null) {
    return Prisma.JsonNull;
  }
  return redacted as Prisma.InputJsonValue;
}
