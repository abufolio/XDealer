/**
 * Safe construction of contact destinations.
 *
 * Destinations come from the backend only after a successful contact
 * initiation. They are displayed as text and turned into links only after
 * strict validation. No arbitrary URI schemes or untrusted values are used.
 */

const PHONE_PATTERN = /^\+?[\d\s().-]{7,}$/;
const TELEGRAM_PATTERN = /^@?[A-Za-z0-9_]{1,64}$/;

export function isValidPhoneDestination(value: string): boolean {
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > 64 || !PHONE_PATTERN.test(trimmed)) {
    return false;
  }
  const normalized = trimmed.replace(/[^\d+]/g, '');
  return /^\+?\d{7,}$/.test(normalized);
}

export function safePhoneHref(value: string): string | null {
  if (!isValidPhoneDestination(value)) {
    return null;
  }
  const normalized = value.trim().replace(/[^\d+]/g, '');
  return `tel:${normalized}`;
}

export function isValidTelegramDestination(value: string): boolean {
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > 65) {
    return false;
  }
  const body = trimmed.startsWith('@') ? trimmed.slice(1) : trimmed;
  return body.length > 0 && body.length <= 64 && /^[A-Za-z0-9_]+$/.test(body);
}

export function safeTelegramUrl(value: string): string | null {
  if (!isValidTelegramDestination(value)) {
    return null;
  }
  const body = value.trim().startsWith('@')
    ? value.trim().slice(1)
    : value.trim();
  try {
    const url = new URL(`https://t.me/${body}`);
    return url.protocol === 'https:' && url.hostname === 't.me'
      ? url.toString()
      : null;
  } catch {
    return null;
  }
}

// Compatibility aliases for callers and tests.
export const safePhoneLink = safePhoneHref;
export const buildSafePhoneHref = safePhoneHref;
export const buildPhoneHref = safePhoneHref;
export const safeTelegramLink = safeTelegramUrl;
export const buildSafeTelegramUrl = safeTelegramUrl;
export const buildTelegramUrl = safeTelegramUrl;
export const isValidPhone = isValidPhoneDestination;
export const isValidTelegramUsername = isValidTelegramDestination;