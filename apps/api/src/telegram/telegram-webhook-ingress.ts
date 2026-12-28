import type { Readable } from 'node:stream';

import {
  TELEGRAM_WEBHOOK_MAX_BODY_BYTES,
  inspectTelegramDeclaredContentLength,
  readTelegramWebhookBody,
} from './telegram-webhook-body.js';
import { decodeTelegramStrictJson } from './telegram-strict-json.js';
import { normalizeTelegramUpdate } from './telegram-update-normalizer.js';
import { authorizeTelegramOwnerUpdate } from './telegram-owner-policy.js';
import {
  validateTelegramWebhookSecret,
} from './telegram-webhook-secret.js';
import type {
  TelegramIgnoredUpdate,
  TelegramNormalizedEvent,
  TelegramWebhookSecretResult,
} from './telegram.types.js';

export const TELEGRAM_WEBHOOK_PATH = '/api/v1/telegram/webhook' as const;
export const TELEGRAM_WEBHOOK_SECRET_HEADER = 'X-Telegram-Bot-Api-Secret-Token' as const;
export { TELEGRAM_WEBHOOK_MAX_BODY_BYTES };

export type TelegramWebhookResponseBody =
  | { readonly ok: true }
  | {
      readonly error: {
        readonly code:
          | 'TELEGRAM_UPDATE_INVALID'
          | 'TELEGRAM_WEBHOOK_UNAUTHORIZED'
          | 'TELEGRAM_PAYLOAD_TOO_LARGE'
          | 'TELEGRAM_UNSUPPORTED_MEDIA_TYPE'
          | 'TELEGRAM_ACCEPTANCE_UNAVAILABLE';
        readonly message: string;
      };
    };

export interface TelegramWebhookResponseContract {
  readonly status: 200 | 400 | 401 | 413 | 415 | 503;
  readonly body: TelegramWebhookResponseBody;
}

function freezeResponse(
  status: TelegramWebhookResponseContract['status'],
  body: TelegramWebhookResponseBody,
): TelegramWebhookResponseContract {
  const frozenBody = 'ok' in body
    ? Object.freeze({ ok: true as const })
    : Object.freeze({ error: Object.freeze({ ...body.error }) });
  return Object.freeze({ status, body: frozenBody });
}

/** Exact safe webhook response contracts from the canonical specification. */
export const TELEGRAM_WEBHOOK_RESPONSES = Object.freeze({
  ok: freezeResponse(200, { ok: true }),
  invalidUpdate: freezeResponse(400, {
    error: { code: 'TELEGRAM_UPDATE_INVALID', message: 'Invalid update.' },
  }),
  unauthorized: freezeResponse(401, {
    error: { code: 'TELEGRAM_WEBHOOK_UNAUTHORIZED', message: 'Unauthorized.' },
  }),
  payloadTooLarge: freezeResponse(413, {
    error: { code: 'TELEGRAM_PAYLOAD_TOO_LARGE', message: 'Payload too large.' },
  }),
  unsupportedMediaType: freezeResponse(415, {
    error: { code: 'TELEGRAM_UNSUPPORTED_MEDIA_TYPE', message: 'Unsupported media type.' },
  }),
  acceptanceUnavailable: freezeResponse(503, {
    error: { code: 'TELEGRAM_ACCEPTANCE_UNAVAILABLE', message: 'Service unavailable.' },
  }),
} as const);

export type TelegramWebhookIngressRejectionReason =
  | 'authentication_failed'
  | 'unsupported_media_type'
  | 'payload_too_large'
  | 'invalid_request'
  | 'invalid_json'
  | 'invalid_update';

export type TelegramWebhookDurablyAcceptableResult = Extract<
  TelegramWebhookIngressResult,
  { readonly kind: 'accepted' | 'ignored' }
>;

export type TelegramWebhookIngressResult =
  | {
      readonly kind: 'accepted';
      readonly event: TelegramNormalizedEvent;
      readonly response: TelegramWebhookResponseContract;
    }
  | {
      readonly kind: 'ignored';
      readonly ignored: TelegramIgnoredUpdate;
      readonly response: TelegramWebhookResponseContract;
    }
  | {
      readonly kind: 'unauthorized';
      readonly response: TelegramWebhookResponseContract;
    }
  | {
      readonly kind: 'rejected';
      readonly status: 400 | 401 | 413 | 415;
      readonly reason: TelegramWebhookIngressRejectionReason;
      readonly response: TelegramWebhookResponseContract;
    };

export interface TelegramWebhookIngressInput {
  readonly rawHeaders: readonly string[];
  readonly body: Readable;
  readonly configuredSecret: string | undefined;
  readonly ownerUserId?: unknown;
}

type RawHeaderCollection =
  | { readonly ok: true; readonly values: readonly string[] }
  | { readonly ok: false };

function collectRawHeaderValues(
  rawHeaders: readonly string[],
  headerName: string,
): RawHeaderCollection {
  if (!Array.isArray(rawHeaders) || rawHeaders.length % 2 !== 0) {
    return { ok: false };
  }
  const wanted = headerName.toLowerCase();
  const values: string[] = [];
  for (let index = 0; index < rawHeaders.length; index += 2) {
    const name = rawHeaders[index];
    if (typeof name === 'string' && name.toLowerCase() === wanted) {
      const value = rawHeaders[index + 1];
      values.push(typeof value === 'string' ? value : '');
    }
  }
  return { ok: true, values };
}

/**
 * Inspect raw header occurrences before framework normalization.
 *
 * Header names are compared case-insensitively. Exactly one occurrence is
 * required. The value is passed unchanged to the Phase 1A validator: no trim,
 * lowercase or other normalization is applied to the secret. Duplicate raw
 * occurrences cannot be recovered after an upstream proxy merges them; real
 * Nginx verification remains a Phase 1B.3B requirement.
 */
export function validateTelegramRawSecretHeader(
  configuredSecret: string | undefined,
  rawHeaders: readonly string[],
): TelegramWebhookSecretResult {
  const collected = collectRawHeaderValues(rawHeaders, TELEGRAM_WEBHOOK_SECRET_HEADER);
  if (!collected.ok) {
    return validateTelegramWebhookSecret(configuredSecret, ['', '']);
  }
  if (collected.values.length === 0) {
    return validateTelegramWebhookSecret(configuredSecret, undefined);
  }
  if (collected.values.length > 1) {
    return validateTelegramWebhookSecret(configuredSecret, [...collected.values]);
  }
  return validateTelegramWebhookSecret(configuredSecret, collected.values[0]);
}

type MediaFailureReason =
  | 'invalid_content_type'
  | 'unsupported_media_type'
  | 'invalid_content_encoding'
  | 'unsupported_content_encoding';

export type TelegramWebhookMediaResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly reason: MediaFailureReason };

function parseContentType(value: string): boolean {
  const parts = value.split(';');
  const mediaType = (parts[0] ?? '').trim().toLowerCase();
  if (mediaType !== 'application/json') {
    return false;
  }
  let seenCharset = false;
  for (const rawParameter of parts.slice(1)) {
    const parameter = rawParameter.trim();
    if (parameter.length === 0) {
      return false;
    }
    const equals = parameter.indexOf('=');
    if (equals <= 0) {
      return false;
    }
    const name = parameter.slice(0, equals).trim().toLowerCase();
    let parameterValue = parameter.slice(equals + 1).trim();
    if (name !== 'charset' || seenCharset) {
      return false;
    }
    seenCharset = true;
    if (parameterValue.length >= 2 && parameterValue.startsWith('"') && parameterValue.endsWith('"')) {
      parameterValue = parameterValue.slice(1, -1);
    }
    if (parameterValue.includes('"') || parameterValue.includes('\\')) {
      return false;
    }
    if (parameterValue.toLowerCase() !== 'utf-8') {
      return false;
    }
  }
  return true;
}

/**
 * Validate Content-Type and Content-Encoding from raw headers.
 * Allowed Content-Type: application/json with optional UTF-8 charset.
 * Allowed Content-Encoding: absent or a single identity value.
 */
export function validateTelegramWebhookMediaHeaders(
  rawHeaders: readonly string[],
): TelegramWebhookMediaResult {
  const contentType = collectRawHeaderValues(rawHeaders, 'content-type');
  if (!contentType.ok) {
    return { ok: false, reason: 'invalid_content_type' };
  }
  if (contentType.values.length !== 1) {
    return { ok: false, reason: 'invalid_content_type' };
  }
  if (!parseContentType(contentType.values[0] ?? '')) {
    return { ok: false, reason: 'unsupported_media_type' };
  }

  const contentEncoding = collectRawHeaderValues(rawHeaders, 'content-encoding');
  if (!contentEncoding.ok) {
    return { ok: false, reason: 'invalid_content_encoding' };
  }
  if (contentEncoding.values.length > 1) {
    return { ok: false, reason: 'unsupported_content_encoding' };
  }
  if (contentEncoding.values.length === 1) {
    const value = (contentEncoding.values[0] ?? '').trim().toLowerCase();
    if (value !== 'identity') {
      return { ok: false, reason: 'unsupported_content_encoding' };
    }
  }
  return { ok: true };
}

function rejected(
  status: 400 | 401 | 413 | 415,
  response: TelegramWebhookResponseContract,
  reason: TelegramWebhookIngressRejectionReason,
): TelegramWebhookIngressResult {
  return { kind: 'rejected', status, reason, response };
}

/**
 * Independently callable webhook ingress validation.
 *
 * Precedence: authentication (401), media type/encoding (415), body limit
 * (413), then strict JSON/normalization (400). It performs no database write
 * and does not register a route. Phase 1B.3B must emit HTTP 200 only after
 * durable inbox acceptance.
 */
export async function validateTelegramWebhookIngress(
  input: TelegramWebhookIngressInput,
): Promise<TelegramWebhookIngressResult> {
  const secret = validateTelegramRawSecretHeader(input.configuredSecret, input.rawHeaders);
  if (!secret.ok) {
    return rejected(401, TELEGRAM_WEBHOOK_RESPONSES.unauthorized, 'authentication_failed');
  }

  const media = validateTelegramWebhookMediaHeaders(input.rawHeaders);
  if (!media.ok) {
    return rejected(
      415,
      TELEGRAM_WEBHOOK_RESPONSES.unsupportedMediaType,
      'unsupported_media_type',
    );
  }

  const declaredLength = inspectTelegramDeclaredContentLength(input.rawHeaders);
  if (!declaredLength.ok) {
    if (declaredLength.reason === 'payload_too_large') {
      return rejected(413, TELEGRAM_WEBHOOK_RESPONSES.payloadTooLarge, 'payload_too_large');
    }
    return rejected(400, TELEGRAM_WEBHOOK_RESPONSES.invalidUpdate, 'invalid_request');
  }

  const bodyResult = await readTelegramWebhookBody(input.body, {
    declaredLength: declaredLength.length,
    maxBytes: TELEGRAM_WEBHOOK_MAX_BODY_BYTES,
  });
  if (!bodyResult.ok) {
    if (bodyResult.reason === 'payload_too_large') {
      return rejected(413, TELEGRAM_WEBHOOK_RESPONSES.payloadTooLarge, 'payload_too_large');
    }
    if (bodyResult.reason === 'invalid_content_length') {
      return rejected(400, TELEGRAM_WEBHOOK_RESPONSES.invalidUpdate, 'invalid_request');
    }
    return rejected(400, TELEGRAM_WEBHOOK_RESPONSES.invalidUpdate, 'invalid_request');
  }

  const decoded = decodeTelegramStrictJson(bodyResult.bytes);
  if (!decoded.ok) {
    if (decoded.reason === 'payload_too_large') {
      return rejected(413, TELEGRAM_WEBHOOK_RESPONSES.payloadTooLarge, 'payload_too_large');
    }
    return rejected(400, TELEGRAM_WEBHOOK_RESPONSES.invalidUpdate, 'invalid_json');
  }

  const normalization = normalizeTelegramUpdate(decoded.value);
  if (normalization.status === 'accepted') {
    if (input.ownerUserId !== undefined) {
      const event = normalization.event;
      const identityInput =
        event.updateType === 'callback_query'
          ? {
              callback_query: {
                from: { id: event.telegramUserId, is_bot: false },
                message: { chat: { id: event.chatId, type: 'private' } },
              },
            }
          : {
              message: {
                from: { id: event.telegramUserId, is_bot: false },
                chat: { id: event.chatId, type: 'private' },
              },
            };
      const authorization = authorizeTelegramOwnerUpdate(identityInput, input.ownerUserId);
      if (!authorization.allowed) {
        return {
          kind: 'unauthorized',
          response: TELEGRAM_WEBHOOK_RESPONSES.ok,
        };
      }
    }
    return {
      kind: 'accepted',
      event: normalization.event,
      response: TELEGRAM_WEBHOOK_RESPONSES.ok,
    };
  }
  if (normalization.status === 'ignored') {
    return {
      kind: 'ignored',
      ignored: normalization,
      response: TELEGRAM_WEBHOOK_RESPONSES.ok,
    };
  }
  return rejected(400, TELEGRAM_WEBHOOK_RESPONSES.invalidUpdate, 'invalid_update');
}
