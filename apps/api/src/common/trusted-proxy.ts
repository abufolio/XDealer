/**
 * Trusted-proxy helpers.
 *
 * Trust is decided from the actual TCP socket peer only. Forwarded headers
 * never decide trust. IPv4-mapped IPv6 addresses are normalized to IPv4 before
 * use.
 */

import ipaddr from 'ipaddr.js';

/** Normalize an IP address string, converting IPv4-mapped IPv6 to IPv4. */
export function normalizeIp(value: string | undefined): string | undefined {
  if (value === undefined) {
    return undefined;
  }
  const trimmed = value.trim();
  if (trimmed === '') {
    return undefined;
  }
  try {
    return ipaddr.process(trimmed).toString();
  } catch {
    return trimmed;
  }
}

/**
 * Strictly parse and canonicalize a client IP for rate-limit identity.
 *
 * Returns null for missing, malformed, whitespace-padded or zone-scoped input.
 * IPv4-mapped IPv6 becomes IPv4. IPv6 textual forms become the canonical
 * compressed lowercase form, so equivalent forms produce the same identity.
 */
export function canonicalizeClientIp(value: string | undefined): string | null {
  if (typeof value !== 'string' || value.length === 0 || value.trim() !== value) {
    return null;
  }
  if (value.includes('%')) {
    return null;
  }
  try {
    return ipaddr.process(value).toString();
  } catch {
    return null;
  }
}

/** Whether a socket peer address is in the trusted CIDR allowlist. */
export function isTrustedPeer(
  peer: string | undefined,
  trustedCidrs: readonly string[],
): boolean {
  if (peer === undefined || trustedCidrs.length === 0) {
    return false;
  }
  const normalizedPeer = normalizeIp(peer);
  if (normalizedPeer === undefined) {
    return false;
  }

  let peerAddr: ipaddr.IPv4 | ipaddr.IPv6;
  try {
    peerAddr = ipaddr.parse(normalizedPeer);
  } catch {
    return false;
  }

  for (const cidr of trustedCidrs) {
    try {
      let netAddr: ipaddr.IPv4 | ipaddr.IPv6;
      let prefix: number;
      if (cidr.includes('/')) {
        const parsed = ipaddr.parseCIDR(cidr);
        netAddr = parsed[0];
        prefix = parsed[1];
      } else {
        netAddr = ipaddr.parse(cidr);
        prefix = netAddr.kind() === 'ipv6' ? 128 : 32;
      }
      if (peerAddr.kind() !== netAddr.kind()) {
        // Allow IPv4 peer against IPv4-mapped IPv6 subnet only when the
        // subnet itself is mapped; otherwise families must match.
        if (netAddr.kind() === 'ipv6' && (netAddr as ipaddr.IPv6).isIPv4MappedAddress()) {
          // peer is IPv4: convert to mapped for comparison
          if (peerAddr.kind() !== 'ipv4') {
            continue;
          }
          const mapped = (peerAddr as ipaddr.IPv4).toIPv4MappedAddress();
          if ((mapped as unknown as { match: (a: unknown, b: number) => boolean }).match(netAddr as ipaddr.IPv6, prefix)) {
            return true;
          }
          continue;
        }
        continue;
      }
      if ((peerAddr as unknown as { match: (a: unknown, b: number) => boolean }).match(netAddr, prefix)) {
        return true;
      }
    } catch {
      // Skip malformed entries defensively; validation should have rejected them.
      continue;
    }
  }
  return false;
}

/**
 * Express `trust proxy` setting. Only the socket peer (index 0) may be trusted,
 * and only when it is in the allowlist. Every forwarded hop beyond the first is
 * untrusted, so a client cannot inject identity by appending entries.
 */
export function createTrustProxyFunction(
  trustedCidrs: readonly string[],
): (addr: string, index: number) => boolean {
  return (addr: string, index: number): boolean => {
    if (index !== 0) {
      return false;
    }
    return isTrustedPeer(addr, trustedCidrs);
  };
}

/** Normalize the Express-computed client IP list. */
export function normalizeClientIps(values: readonly string[]): string[] {
  const result: string[] = [];
  for (const value of values) {
    const normalized = normalizeIp(value);
    if (normalized !== undefined) {
      result.push(normalized);
    }
  }
  return result;
}
