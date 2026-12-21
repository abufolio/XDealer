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
