import {
  createRateLimiter,
  detectImageMime,
  escapeXml,
  parseWhatsappJid,
  safeLog,
  type SafeImageMime,
} from './index';
import { parseChannelAvatarKey } from './channelAvatar';

export const AVATAR_MAX_BYTES = 512 * 1024;
export const AVATAR_FETCH_TIMEOUT_MS = 5_000;
export const ALLOWED_WHATSAPP_CDN_HOSTS: ReadonlySet<string> = new Set([
  'pps.whatsapp.net',
  'mmg.whatsapp.net',
]);

const DEFAULT_BOT_SERVER_URL = 'https://botwhatsappbeily-333769495786.us-west1.run.app';
const AVATAR_CACHE_HEADER = 'public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800';
const CHANNEL_FALLBACK_CACHE_HEADER = 'public, max-age=600, s-maxage=3600';
const SVG_CSP_HEADER = "default-src 'none'; style-src 'unsafe-inline'";
const CIRCLE_SVG_CSP_HEADER = "default-src 'none'; style-src 'unsafe-inline'; img-src data:";

export interface AvatarHandlerDeps {
  fetchFn?: typeof fetch;
  lookupCachedAvatarUrl?: (jid: string) => Promise<string | null>;
  isOwnedChannelCode?: (channelCode: string) => Promise<boolean>;
  lookupChannelAvatarUrl?: (channelCode: string) => Promise<string | null>;
  botServerUrl?: string;
  rateLimiter?: (key: string) => boolean;
}

export interface AvatarHandlerInput {
  rawJid: string;
  shape?: string | null;
  clientIp?: string | null;
}

export interface AvatarHandlerResult {
  status: number;
  headers: Record<string, string>;
  body: Uint8Array | string;
}

export function isAllowedAvatarUpstreamUrl(
  rawUrl: string,
  allowedBotOrigin: string | null
): boolean {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) return false;
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.port) {
      return false;
    }
    const host = parsed.hostname.toLowerCase();
    if (ALLOWED_WHATSAPP_CDN_HOSTS.has(host)) {
      return true;
    }
    if (allowedBotOrigin && parsed.origin === allowedBotOrigin) {
      return parsed.pathname.startsWith('/api/avatar/');
    }
    return false;
  } catch {
    return false;
  }
}

function normalizeBotOrigin(rawBotUrl: string | undefined): string | null {
  const candidate = (rawBotUrl || DEFAULT_BOT_SERVER_URL).trim();
  if (!candidate) return null;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.port) {
      return null;
    }
    return parsed.origin;
  } catch {
    return null;
  }
}

export function generateSafeFallbackSvg(labelSeed: string): string {
  const isWhatsappId = /^\d/.test(labelSeed) || labelSeed.includes('@');
  if (isWhatsappId) {
    return [
      '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200" viewBox="0 0 200 200">',
      '<defs><linearGradient id="waGrad" x1="0%" y1="0%" x2="100%" y2="100%">',
      '<stop offset="0%" stop-color="#128C7E"/><stop offset="100%" stop-color="#25D366"/>',
      '</linearGradient></defs>',
      '<rect width="200" height="200" rx="100" fill="url(#waGrad)"/>',
      '<g fill="#ffffff" transform="translate(46, 46) scale(4.5)">',
      '<path d="M12 2C6.48 2 2 6.48 2 12c0 1.82.49 3.53 1.35 5L2 22l5.14-1.33c1.42.82 3.07 1.33 4.86 1.33 5.52 0 10-4.48 10-10S17.52 2 12 2zm0 18c-1.57 0-3.03-.45-4.28-1.23l-.31-.19-3.17.82.85-3.08-.2-.32C4.06 14.77 3.6 13.43 3.6 12c0-4.63 3.77-8.4 8.4-8.4 4.63 0 8.4 3.77 8.4 8.4 0 4.63-3.77 8.4-8.4 8.4z"/>',
      '<path d="M15.5 13.3c-.2-.1-1.2-.6-1.4-.7-.2-.1-.3-.1-.4.1-.1.2-.5.7-.6.8-.1.1-.2.1-.4 0-.2-.1-.8-.3-1.6-1-.6-.5-1-1.2-1.1-1.4-.1-.2 0-.3.1-.4.1-.1.2-.2.3-.3.1-.1.1-.2.2-.3 0-.1 0-.2 0-.3-.1-.1-.4-1.1-.6-1.5-.2-.4-.3-.4-.4-.4h-.4c-.1 0-.4.1-.6.3-.2.2-.7.7-.7 1.7s.7 2 1 2.4c.2.3 1.8 2.7 4.3 3.8.6.3 1.1.4 1.4.5.6.2 1.1.2 1.5.1.5-.1 1.4-.6 1.6-1.1.2-.6.2-1.1.1-1.2-.1-.1-.3-.2-.5-.3z"/>',
      '</g></svg>',
    ].join('');
  }

  const initials = escapeXml(
    labelSeed.replace(/[^a-zA-Z0-9]/g, '').slice(0, 2).toUpperCase() || 'WA'
  );
  return [
    '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200" viewBox="0 0 200 200">',
    '<rect width="200" height="200" rx="100" fill="#1C1917"/>',
    `<text x="50%" y="54%" font-family="system-ui, sans-serif" font-size="72" font-weight="700" fill="#FAF7F2" text-anchor="middle" dominant-baseline="middle">${initials}</text>`,
    '</svg>',
  ].join('');
}

async function readStreamWithLimit(
  resp: Response,
  maxBytes: number
): Promise<Uint8Array | null> {
  const declaredLen = resp.headers.get('content-length');
  if (declaredLen !== null) {
    const parsedLen = Number(declaredLen);
    if (Number.isFinite(parsedLen) && parsedLen > maxBytes) {
      return null;
    }
  }

  if (!resp.body) {
    const ab = await resp.arrayBuffer();
    if (ab.byteLength > maxBytes) return null;
    return new Uint8Array(ab);
  }

  const reader = resp.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        return null;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return merged;
}

async function fetchVerifiedImage(
  targetUrl: string,
  allowedBotOrigin: string | null,
  fetchFn: typeof fetch
): Promise<{ bytes: Uint8Array; mime: SafeImageMime } | null> {
  if (!isAllowedAvatarUpstreamUrl(targetUrl, allowedBotOrigin)) {
    return null;
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), AVATAR_FETCH_TIMEOUT_MS);

  try {
    const resp = await fetchFn(targetUrl, {
      redirect: 'error',
      cache: 'no-store',
      signal: controller.signal,
    });
    if (!resp.ok) return null;

    const bytes = await readStreamWithLimit(resp, AVATAR_MAX_BYTES);
    if (!bytes) return null;

    // Upstream Content-Type is strictly ignored; derive MIME from magic bytes only (D4)
    const mime = detectImageMime(bytes);
    if (!mime) return null;

    return { bytes, mime };
  } catch (err) {
    safeLog('avatar.upstream', err);
    return null;
  } finally {
    clearTimeout(timeoutId);
  }
}

function formatVerifiedImageResponse(
  bytes: Uint8Array,
  mime: SafeImageMime,
  isCircle: boolean
): AvatarHandlerResult {
  if (isCircle) {
    const base64 = Buffer.from(bytes).toString('base64');
    const circleSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200" viewBox="0 0 200 200"><defs><clipPath id="c"><circle cx="100" cy="100" r="100"/></clipPath></defs><image href="data:${mime};base64,${base64}" width="200" height="200" preserveAspectRatio="xMidYMid slice" clip-path="url(#c)"/></svg>`;
    return {
      status: 200,
      headers: {
        'Content-Type': 'image/svg+xml; charset=utf-8',
        'Content-Security-Policy': CIRCLE_SVG_CSP_HEADER,
        'X-Content-Type-Options': 'nosniff',
        'Content-Disposition': 'inline',
        'Cache-Control': AVATAR_CACHE_HEADER,
      },
      body: circleSvg,
    };
  }

  return {
    status: 200,
    headers: {
      'Content-Type': mime,
      'Content-Security-Policy': "default-src 'none'",
      'X-Content-Type-Options': 'nosniff',
      'Content-Disposition': 'inline',
      'Cache-Control': AVATAR_CACHE_HEADER,
    },
    body: bytes,
  };
}

/**
 * Pure hardened WhatsApp JID avatar handler factory (D4).
 * - Rejects non-JIDs with HTTP 400 (no open http(s):// proxy branch).
 * - Best-effort in-memory IP rate limit (60 req / 60s per serverless instance;
 *   primary protection is CDN `s-maxage=86400` caching + zero SSRF surface).
 * - Whitelisted upstreams only (`pps.whatsapp.net`, `mmg.whatsapp.net`, configured bot origin),
 *   `redirect: 'error'`, 5s timeout, 512 KB streamed cap, magic-byte MIME detection.
 */
export function createAvatarGetHandler(deps: AvatarHandlerDeps = {}) {
  const fetchFn = deps.fetchFn ?? fetch;
  const allowedBotOrigin = normalizeBotOrigin(deps.botServerUrl);
  const allowRequest =
    deps.rateLimiter ??
    createRateLimiter({
      windowMs: 60_000,
      max: 60,
    });

  return async function handleAvatarGet(
    input: AvatarHandlerInput
  ): Promise<AvatarHandlerResult> {
    const channelCode = parseChannelAvatarKey(input.rawJid);
    const validJid = channelCode ? null : parseWhatsappJid(input.rawJid);

    if (!channelCode && !validJid) {
      return {
        status: 400,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'X-Content-Type-Options': 'nosniff',
          'Cache-Control': 'public, max-age=300, s-maxage=3600',
        },
        body: JSON.stringify({ error: 'invalid_jid' }),
      };
    }

    const clientKey = (input.clientIp || 'unknown').split(',')[0].trim() || 'unknown';
    if (!allowRequest(clientKey)) {
      return {
        status: 429,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'X-Content-Type-Options': 'nosniff',
          'Retry-After': '60',
          'Cache-Control': 'no-store',
        },
        body: JSON.stringify({ error: 'rate_limited' }),
      };
    }

    const isCircle = input.shape === 'circle';

    if (channelCode) {
      if (!deps.lookupChannelAvatarUrl) {
        return {
          status: 404,
          headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'X-Content-Type-Options': 'nosniff',
            'Cache-Control': 'public, max-age=60, s-maxage=300',
          },
          body: JSON.stringify({ error: 'channel_not_found' }),
        };
      }

      if (deps.isOwnedChannelCode) {
        let owned = false;
        try {
          owned = await deps.isOwnedChannelCode(channelCode);
        } catch (err) {
          safeLog('avatar.channelOwnership', err);
        }
        if (!owned) {
          return {
            status: 404,
            headers: {
              'Content-Type': 'application/json; charset=utf-8',
              'X-Content-Type-Options': 'nosniff',
              'Cache-Control': 'public, max-age=60, s-maxage=300',
            },
            body: JSON.stringify({ error: 'channel_not_found' }),
          };
        }
      }

      let channelImgUrl: string | null = null;
      try {
        channelImgUrl = await deps.lookupChannelAvatarUrl(channelCode);
      } catch (err) {
        safeLog('avatar.channelLookup', err);
      }

      if (!deps.isOwnedChannelCode && channelImgUrl === null) {
        return {
          status: 404,
          headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'X-Content-Type-Options': 'nosniff',
            'Cache-Control': 'public, max-age=60, s-maxage=300',
          },
          body: JSON.stringify({ error: 'channel_not_found' }),
        };
      }

      if (channelImgUrl) {
        // Channel images MUST come strictly from ALLOWED_WHATSAPP_CDN_HOSTS (never bot origin)
        const verified = await fetchVerifiedImage(channelImgUrl, null, fetchFn);
        if (verified) {
          return formatVerifiedImageResponse(verified.bytes, verified.mime, isCircle);
        }
      }

      return {
        status: 200,
        headers: {
          'Content-Type': 'image/svg+xml; charset=utf-8',
          'Content-Security-Policy': SVG_CSP_HEADER,
          'X-Content-Type-Options': 'nosniff',
          'Content-Disposition': 'inline',
          'Cache-Control': CHANNEL_FALLBACK_CACHE_HEADER,
        },
        body: generateSafeFallbackSvg(`${channelCode}@newsletter`),
      };
    }

    const safeJid = validJid as string;

    if (deps.lookupCachedAvatarUrl) {
      try {
        const cachedUrl = await deps.lookupCachedAvatarUrl(safeJid);
        if (cachedUrl) {
          const verified = await fetchVerifiedImage(cachedUrl, allowedBotOrigin, fetchFn);
          if (verified) {
            return formatVerifiedImageResponse(verified.bytes, verified.mime, isCircle);
          }
        }
      } catch (err) {
        safeLog('avatar.cacheLookup', err);
      }
    }

    if (allowedBotOrigin) {
      const botAvatarUrl = `${allowedBotOrigin}/api/avatar/${encodeURIComponent(safeJid)}`;
      const verified = await fetchVerifiedImage(botAvatarUrl, allowedBotOrigin, fetchFn);
      if (verified) {
        return formatVerifiedImageResponse(verified.bytes, verified.mime, isCircle);
      }
    }

    return {
      status: 200,
      headers: {
        'Content-Type': 'image/svg+xml; charset=utf-8',
        'Content-Security-Policy': SVG_CSP_HEADER,
        'X-Content-Type-Options': 'nosniff',
        'Content-Disposition': 'inline',
        'Cache-Control': AVATAR_CACHE_HEADER,
      },
      body: generateSafeFallbackSvg(safeJid),
    };
  };
}
