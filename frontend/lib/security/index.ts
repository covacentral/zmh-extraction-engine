const STRICT_WA_JID_RE = /^\d{6,20}(?:@(?:s\.whatsapp\.net|g\.us|newsletter))?$/;

/**
 * Strict WhatsApp JID parser (D4).
 * Decodes percent-encoding at most once, rejects double-encoding, URLs, IPs,
 * slashes, colons, dots outside the 3 official suffixes, and path traversal.
 */
export function parseWhatsappJid(raw: string): string | null {
  if (typeof raw !== 'string' || !raw || raw.length > 120) return null;

  let decoded: string;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    return null;
  }

  // Block double-encoded payloads (e.g. %252e%252e) or surrounding whitespace/control chars
  if (decoded.includes('%') || decoded !== decoded.trim()) {
    return null;
  }

  if (!STRICT_WA_JID_RE.test(decoded)) {
    return null;
  }

  return decoded;
}

export type SafeImageMime = 'image/jpeg' | 'image/png' | 'image/webp';

/**
 * Derives image MIME type strictly from binary magic bytes (D4).
 * Upstream `Content-Type` headers are never trusted; camouflaged HTML/SVG/XML returns `null`.
 */
export function detectImageMime(bytes: Uint8Array): SafeImageMime | null {
  if (!(bytes instanceof Uint8Array) || bytes.byteLength < 4) {
    return null;
  }

  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes.byteLength >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return 'image/png';
  }

  // WEBP: "RIFF" .... "WEBP"
  if (
    bytes.byteLength >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'image/webp';
  }

  return null;
}

/**
 * Escapes untrusted strings for safe inclusion inside XML/SVG text or attributes (D4).
 */
export function escapeXml(s: string): string {
  if (typeof s !== 'string' || !s) return '';
  return s
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Safe JSON-LD serializer for `<script type="application/ld+json">` (D5).
 * Escapes `<`, `>`, `&`, U+2028, and U+2029 so `</script>` or HTML comments can never break out.
 */
export function safeJsonLd(obj: unknown): string {
  const json = JSON.stringify(obj);
  if (typeof json !== 'string') return '{}';
  return json
    .replace(/&/g, '\\u0026')
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

export interface SimpleRateLimiterOptions {
  windowMs: number;
  max: number;
  now?: () => number;
  maxKeys?: number;
}

/**
 * Best-effort bounded in-memory rate limiter per serverless instance (D4).
 */
export function createRateLimiter(
  opts: SimpleRateLimiterOptions
): (key: string) => boolean {
  const windowMs = Math.max(1_000, opts.windowMs);
  const max = Math.max(1, opts.max);
  const nowFn = opts.now ?? Date.now;
  const maxKeys = opts.maxKeys ?? 2_000;
  const hits = new Map<string, { count: number; resetAt: number }>();

  return function allowRequest(rawKey: string): boolean {
    const key = (rawKey || 'unknown').trim().slice(0, 128) || 'unknown';
    const now = nowFn();
    const existing = hits.get(key);

    if (!existing || existing.resetAt <= now) {
      if (hits.size >= maxKeys) {
        // Evict expired entries first; if still full, drop oldest key
        hits.forEach((v, k) => {
          if (v.resetAt <= now) hits.delete(k);
        });
        if (hits.size >= maxKeys) {
          const firstKey = hits.keys().next().value;
          if (firstKey !== undefined) hits.delete(firstKey);
        }
      }
      hits.set(key, { count: 1, resetAt: now + windowMs });
      return true;
    }

    if (existing.count >= max) {
      return false;
    }

    existing.count += 1;
    return true;
  };
}

/**
 * Redacting structured error logger for public routes (D10).
 * Never prints full error objects, stacks, or query-string secrets.
 */
export function safeLog(scope: string, err: unknown): void {
  const safeScope = String(scope || 'app').replace(/[^a-zA-Z0-9._:-]/g, '').slice(0, 60);
  let code = 'UNKNOWN';
  let message = 'error';

  if (err && typeof err === 'object') {
    const e = err as { code?: unknown; name?: unknown; message?: unknown };
    if (typeof e.code === 'string' && e.code) {
      code = e.code.slice(0, 40);
    } else if (typeof e.name === 'string' && e.name) {
      code = e.name.slice(0, 40);
    }
    if (typeof e.message === 'string' && e.message) {
      message = e.message
        .replace(/https?:\/\/[^\s]+/gi, '[url]')
        .replace(/[\r\n\t]+/g, ' ')
        .trim()
        .slice(0, 160);
    }
  } else if (typeof err === 'string') {
    message = err.replace(/[\r\n\t]+/g, ' ').trim().slice(0, 160);
  }

  console.warn(JSON.stringify({ scope: safeScope, code, message }));
}

export { isAllowedPath } from './allowlistPath';
