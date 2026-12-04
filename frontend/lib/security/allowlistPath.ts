import { isTenantSlug } from '../commerce/tenant';
import { isValidSurtioHandle } from '../surtio/allowedHost';

const EXACT_ALLOWED_PATHS = new Set<string>([
  '/',
  '/robots.txt',
  '/sitemap.xml',
  '/favicon.ico',
  '/api/health',
  '/api/surtio-search',
  '/api/surtio-product',
  '/api/surtio-visual-search',
  '/api/surtio-sync',
  '/api/ecometri-search',
  '/api/ecometri-product',
  '/api/ecometri-visual-search',
  '/api/ecometri-sync',
]);

/**
 * Positive edge path allowlist (D1 Layer 1).
 * Anything not explicitly matched here is rejected with HTTP 404 at the edge.
 */
export function isAllowedPath(pathname: string): boolean {
  if (typeof pathname !== 'string' || !pathname.startsWith('/')) return false;
  if (pathname.length > 256) return false;
  if (
    pathname.includes('\0') ||
    pathname.includes('\\') ||
    pathname.includes('//') ||
    pathname.includes('..')
  ) {
    return false;
  }

  if (EXACT_ALLOWED_PATHS.has(pathname)) {
    return true;
  }

  // Next.js internal static/image bundles
  if (pathname.startsWith('/_next/static/') || pathname.startsWith('/_next/image')) {
    return true;
  }

  const segments = pathname.slice(1).split('/');

  // Single-segment tenant masks: /bmm, /bodega-mayorista-monteria, etc.
  if (segments.length === 1) {
    return isTenantSlug(segments[0]);
  }

  // SEO Bridge Product Pages: /p/<slug>
  if (segments.length === 2 && segments[0] === 'p') {
    return isValidSurtioHandle(segments[1]);
  }

  // Hardened WhatsApp Avatar endpoint: /api/avatar/<jid> (single segment; deep validation happens in route)
  if (segments.length === 3 && segments[0] === 'api' && segments[1] === 'avatar') {
    return segments[2].length >= 1 && segments[2].length <= 120;
  }

  return false;
}
