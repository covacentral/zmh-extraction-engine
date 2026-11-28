import { SURTIO_HANDLE_RE } from './types';

const SURTIO_HOST_RE = /^[a-z0-9-]+(?:\.[a-z0-9-]+)*\.surtio\.app$/i;

/**
 * Validates and canonicalizes a Surtio `baseUrl` strictly against `https://*.surtio.app`
 * with no credentials, non-default ports, queries, or paths.
 */
export function normalizeSurtioBaseUrl(baseUrl: string | null | undefined): string | null {
  if (typeof baseUrl !== 'string') return null;
  const trimmed = baseUrl.trim().replace(/\/+$/, '');
  if (!trimmed) return null;

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return null;
    if (parsed.username || parsed.password || parsed.port) return null;
    if (parsed.pathname !== '/' && parsed.pathname !== '') return null;
    if (parsed.search || parsed.hash) return null;

    const host = parsed.hostname.toLowerCase();
    if (!SURTIO_HOST_RE.test(host) || host === 'surtio.app') return null;
    return `https://${host}`;
  } catch {
    return null;
  }
}

/**
 * Anti-SSRF host validator (D2, D7, D8):
 * Accepts `https://...` or protocol-relative `//...` URLs ONLY when their hostname
 * matches the validated `baseUrl` (`*.surtio.app`) byte-for-byte.
 */
export function isAllowedSurtioHost(url: string, baseUrl: string): boolean {
  if (typeof url !== 'string' || typeof baseUrl !== 'string') return false;
  const canonicalBase = normalizeSurtioBaseUrl(baseUrl);
  if (!canonicalBase) return false;

  const raw = url.trim();
  if (!raw) return false;
  const normalizedCandidate = raw.startsWith('//') ? `https:${raw}` : raw;

  try {
    const target = new URL(normalizedCandidate);
    const expected = new URL(canonicalBase);
    if (target.protocol !== 'https:') return false;
    if (target.username || target.password || target.port) return false;
    return target.hostname.toLowerCase() === expected.hostname.toLowerCase();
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
