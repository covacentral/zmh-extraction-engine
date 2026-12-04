import { SURTIO_HANDLE_RE } from './types';

const SURTIO_HOST_RE = /^[a-z0-9-]+(?:\.[a-z0-9-]+)*\.surtio\.app$/i;
const EXPLICIT_PORT_IN_AUTHORITY_RE = /^https:\/\/[^/?#]*:\d+(?:[/?#]|$)/i;

export const ALLOWED_CUSTOM_SURTIO_HOSTS: ReadonlySet<string> = new Set([
  'www.bodegamayoristamtr.com',
  'bodegamayoristamtr.com',
]);

export interface AllowedSurtioHostOptions {
  allowLegacySurtioImage?: boolean;
}

/**
 * Validates a server-configured Surtio `baseUrl` (D7):
 * - Must use `https:` with zero credentials, zero non-standard/explicit ports,
 *   zero path/query/hash, and belong to the single-tenant custom domain allowlist
 *   or a valid `<tenant>.surtio.app` subdomain (rejecting bare `surtio.app`, IPs, and lookalikes).
 * - Throws `Error('SURTIO_INVALID_BASE_URL')` on any violation.
 */
export function assertConfiguredBaseUrl(baseUrl: string): URL {
  if (typeof baseUrl !== 'string') {
    throw new Error('SURTIO_INVALID_BASE_URL');
  }

  const trimmed = baseUrl.trim().replace(/\/+$/, '');
  if (!trimmed || EXPLICIT_PORT_IN_AUTHORITY_RE.test(trimmed)) {
    throw new Error('SURTIO_INVALID_BASE_URL');
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('SURTIO_INVALID_BASE_URL');
  }

  if (parsed.protocol !== 'https:') {
    throw new Error('SURTIO_INVALID_BASE_URL');
  }
  if (parsed.username || parsed.password || parsed.port) {
    throw new Error('SURTIO_INVALID_BASE_URL');
  }
  if (parsed.pathname !== '/' && parsed.pathname !== '') {
    throw new Error('SURTIO_INVALID_BASE_URL');
  }
  if (parsed.search || parsed.hash) {
    throw new Error('SURTIO_INVALID_BASE_URL');
  }

  const host = parsed.hostname.toLowerCase();
  if (
    !host ||
    host === 'localhost' ||
    host === 'surtio.app' ||
    host.includes(':') ||
    /^\d+\.\d+\.\d+\.\d+$/.test(host) ||
    host.includes('.surtio.app.')
  ) {
    throw new Error('SURTIO_INVALID_BASE_URL');
  }

  const isCustomAllowed = ALLOWED_CUSTOM_SURTIO_HOSTS.has(host);
  const isLegacySurtioSubdomain = SURTIO_HOST_RE.test(host) && host !== 'surtio.app';
  if (!isCustomAllowed && !isLegacySurtioSubdomain) {
    throw new Error('SURTIO_INVALID_BASE_URL');
  }

  return new URL(parsed.origin);
}

/**
 * Safe non-throwing wrapper around `assertConfiguredBaseUrl` returning canonical `origin` (`https://<host>`).
 */
export function normalizeSurtioBaseUrl(baseUrl: string | null | undefined): string | null {
  if (typeof baseUrl !== 'string') return null;
  try {
    return assertConfiguredBaseUrl(baseUrl).origin;
  } catch {
    return null;
  }
}

/**
 * Anti-SSRF origin validator (D7):
 * - Compares `new URL().origin === expected.origin` strictly (defeating `.evil.tld` and `@evil.tld`).
 * - Accepts `https://<subdomain>.surtio.app/i/...` ONLY when `opts.allowLegacySurtioImage === true`
 *   and the configured `baseUrl` is on the custom domain.
 */
export function isAllowedSurtioHost(
  url: string,
  baseUrl: string,
  opts?: AllowedSurtioHostOptions
): boolean {
  if (typeof url !== 'string' || typeof baseUrl !== 'string') return false;

  let expected: URL;
  try {
    expected = assertConfiguredBaseUrl(baseUrl);
  } catch {
    return false;
  }

  const raw = url.trim();
  if (!raw) return false;
  const normalizedCandidate = raw.startsWith('//') ? `https:${raw}` : raw;
  if (EXPLICIT_PORT_IN_AUTHORITY_RE.test(normalizedCandidate)) {
    return false;
  }

  try {
    const target = new URL(normalizedCandidate);
    if (target.protocol !== 'https:') return false;
    if (target.username || target.password || target.port) return false;

    if (target.origin === expected.origin) {
      return true;
    }

    if (
      opts?.allowLegacySurtioImage === true &&
      ALLOWED_CUSTOM_SURTIO_HOSTS.has(expected.hostname.toLowerCase())
    ) {
      const targetHost = target.hostname.toLowerCase();
      if (
        SURTIO_HOST_RE.test(targetHost) &&
        targetHost !== 'surtio.app' &&
        !targetHost.includes('.surtio.app.') &&
        target.pathname.startsWith('/i/')
      ) {
        return true;
      }
    }

    return false;
  } catch {
    return false;
  }
}

export function isValidSurtioHandle(handle: unknown): handle is string {
  if (typeof handle !== 'string') return false;
  const h = handle.trim();
  if (!h || h === 'all' || h.startsWith('-') || h.endsWith('-')) return false;
  return SURTIO_HANDLE_RE.test(h);
}
