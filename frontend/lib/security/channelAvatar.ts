const CHANNEL_CODE_RE = /^[A-Za-z0-9_-]{6,64}$/;
const CHANNEL_PATH_RE = /^\/channel\/([A-Za-z0-9_-]{6,64})\/?$/;
const CHANNEL_AVATAR_KEY_RE = /^channel-([A-Za-z0-9_-]{6,64})$/;
const CHANNEL_HTML_MAX_BYTES = 64 * 1024;
const CHANNEL_FETCH_TIMEOUT_MS = 3_000;

export const ALLOWED_CHANNEL_IMAGE_ORIGINS: ReadonlySet<string> = new Set([
  'https://pps.whatsapp.net',
  'https://mmg.whatsapp.net',
]);

/**
 * Strict parser for `/api/avatar/channel-<code>` keys.
 * Anchored `^...$`, zero extra decoding, rejects `%`, `/`, `.`, `\`, and uppercase prefix.
 */
export function parseChannelAvatarKey(raw: string): string | null {
  if (typeof raw !== 'string' || !raw || raw.length > 72) return null;
  if (
    raw.includes('%') ||
    raw.includes('/') ||
    raw.includes('.') ||
    raw.includes('\\') ||
    raw !== raw.trim()
  ) {
    return null;
  }
  const match = raw.match(CHANNEL_AVATAR_KEY_RE);
  return match ? match[1] : null;
}

/**
 * Canonical extractor for official WhatsApp Channel invite codes from a button URL.
 * Shared between `icons.tsx` (client URL builder) and `route.ts` (server ownership check).
 */
export function extractWhatsappChannelCode(rawUrl: unknown): string | null {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) return null;
  const trimmed = rawUrl.trim();
  const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(candidate);
    if (
      parsed.protocol !== 'https:' ||
      parsed.username ||
      parsed.password ||
      parsed.port
    ) {
      return null;
    }
    const host = parsed.hostname.toLowerCase();
    if (host !== 'whatsapp.com' && host !== 'www.whatsapp.com') {
      return null;
    }
    const match = parsed.pathname.match(CHANNEL_PATH_RE);
    return match ? match[1] : null;
  } catch {
    return null;
  }
}

/**
 * Verifies exact membership of `channelCode` in the primary commerce's configured buttons.
 * Uses canonical extraction + exact equality (never `includes`).
 */
export function isChannelCodeOwnedByButtons(
  channelCode: string,
  rawButtons: unknown
): boolean {
  if (!CHANNEL_CODE_RE.test(channelCode) || !Array.isArray(rawButtons)) {
    return false;
  }
  for (const item of rawButtons) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const url = (item as { url?: unknown }).url;
    const code = extractWhatsappChannelCode(url);
    if (code !== null && code === channelCode) {
      return true;
    }
  }
  return false;
}

/**
 * Extracts and validates `og:image` from untrusted WhatsApp channel HTML.
 * Enforces exact `https:` origin in `ALLOWED_CHANNEL_IMAGE_ORIGINS` without credentials or port.
 */
export function extractSafeChannelOgImageUrl(html: string): string | null {
  if (typeof html !== 'string' || !html) return null;
  const bounded = html.slice(0, CHANNEL_HTML_MAX_BYTES);
  const imageMatch =
    bounded.match(/<meta[^>]*property="og:image"[^>]*content="([^"]+)"/i) ||
    bounded.match(/<meta[^>]*content="([^"]+)"[^>]*property="og:image"/i);
  if (!imageMatch || !imageMatch[1]) return null;

  const candidate = imageMatch[1].replace(/&amp;/g, '&').trim();
  try {
    const parsed = new URL(candidate);
    if (
      parsed.protocol !== 'https:' ||
      parsed.username ||
      parsed.password ||
      parsed.port
    ) {
      return null;
    }
    if (!ALLOWED_CHANNEL_IMAGE_ORIGINS.has(parsed.origin)) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

async function readTextHeadWithCap(
  resp: Response,
  maxBytes: number
): Promise<string> {
  if (!resp.body) {
    return (await resp.text()).slice(0, maxBytes);
  }
  const reader = resp.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let out = '';
  let total = 0;
  try {
    while (total < maxBytes) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      const remaining = maxBytes - total;
      const slice = value.byteLength > remaining ? value.subarray(0, remaining) : value;
      out += decoder.decode(slice, { stream: true });
      total += slice.byteLength;
      if (total >= maxBytes) {
        await reader.cancel().catch(() => {});
        break;
      }
    }
    out += decoder.decode();
  } finally {
    reader.releaseLock();
  }
  return out;
}

/**
 * Fetches the channel page `og:image` URL with strict SSRF & budget guardrails:
 * `redirect: 'error'`, `cache: 'no-store'`, 3s timeout, 64 KB HTML cap, origin allowlist.
 * Caller MUST verify channel ownership via `isChannelCodeOwnedByButtons` before calling.
 */
export async function fetchWhatsappChannelOgImage(
  channelCode: string,
  fetchFn: typeof fetch = fetch
): Promise<string | null> {
  if (!CHANNEL_CODE_RE.test(channelCode)) return null;
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), CHANNEL_FETCH_TIMEOUT_MS);
  const channelUrl = `https://www.whatsapp.com/channel/${encodeURIComponent(channelCode)}`;
  try {
    const resp = await fetchFn(channelUrl, {
      redirect: 'error',
      cache: 'no-store',
      signal: controller.signal,
    });
    if (!resp.ok) return null;
    const htmlHead = await readTextHeadWithCap(resp, CHANNEL_HTML_MAX_BYTES);
    return extractSafeChannelOgImageUrl(htmlHead);
  } catch {
    return null;
  } finally {
    clearTimeout(timeoutId);
  }
}
