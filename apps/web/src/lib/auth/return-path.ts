/**
 * Validate a post-login return path.
 *
 * Only same-origin local paths are accepted. Protocol-relative URLs,
 * backslashes, control characters, external URLs, unsafe schemes, and the
 * login route itself are rejected to prevent open redirects and loops.
 */

const DUMMY_ORIGIN = 'https://xdealer.local';

export function validateReturnPath(raw: string | null | undefined): string | null {
  if (typeof raw !== 'string') {
    return null;
  }
  const trimmed = raw.trim();
  if (trimmed === '' || trimmed.length > 2048) {
    return null;
  }
  if (!trimmed.startsWith('/') || trimmed.startsWith('//')) {
    return null;
  }
  if (trimmed.includes('\\')) {
    return null;
  }
  if (/[\u0000-\u001f\u007f]/.test(trimmed)) {
    return null;
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed, DUMMY_ORIGIN);
  } catch {
    return null;
  }
  if (parsed.origin !== DUMMY_ORIGIN) {
    return null;
  }

  let decoded: string;
  try {
    decoded = decodeURIComponent(trimmed);
  } catch {
    return null;
  }
  if (decoded.startsWith('//') || decoded.includes('\\')) {
    return null;
  }

  if (parsed.pathname === '/login' || parsed.pathname.startsWith('/login/')) {
    return null;
  }

  return `${parsed.pathname}${parsed.search}${parsed.hash}`;
}
