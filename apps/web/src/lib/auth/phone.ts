/**
 * Uzbek-friendly phone formatting and backend-compatible normalization.
 *
 * `normalizePhone` mirrors the backend `normalizePhone` contract so the
 * frontend never invents a phone shape the API does not accept.
 */

export function normalizePhone(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  if (trimmed === '') {
    return null;
  }
  let digits = trimmed.replace(/[^0-9+]/g, '');
  if (!digits.startsWith('+')) {
    digits = `+${digits.replace(/\+/g, '')}`;
  } else {
    digits = `+${digits.slice(1).replace(/\+/g, '')}`;
  }
  if (!/^\+[1-9][0-9]{7,14}$/.test(digits)) {
    return null;
  }
  return digits;
}

function localUzbekDigits(value: string): string {
  let digits = value.replace(/\D/g, '');
  if (digits.startsWith('998')) {
    digits = digits.slice(3);
  }
  return digits.slice(0, 9);
}

/** Format input for display as `+998 90 123 45 67` while typing. */
export function formatUzbekPhoneInput(value: string): string {
  const digits = localUzbekDigits(value);
  if (digits.length === 0) {
    return '';
  }
  let formatted = '+998';
  if (digits.length > 0) formatted += ` ${digits.slice(0, 2)}`;
  if (digits.length > 2) formatted += ` ${digits.slice(2, 5)}`;
  if (digits.length > 5) formatted += ` ${digits.slice(5, 7)}`;
  if (digits.length > 7) formatted += ` ${digits.slice(7, 9)}`;
  return formatted;
}

/**
 * Return an E.164 Uzbek number accepted by the backend, or null when the
 * local part is incomplete.
 */
export function normalizeUzbekPhone(value: string): string | null {
  const digits = localUzbekDigits(value);
  if (digits.length !== 9) {
    return null;
  }
  return normalizePhone(`+998${digits}`);
}
