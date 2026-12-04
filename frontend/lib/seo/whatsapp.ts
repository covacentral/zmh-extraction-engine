import { CANONICAL_SITE_ORIGIN } from '../commerce/tenant';
import type { WaChat } from './types';

const STRICT_PHONE_DIGITS_RE = /^\d{7,20}$/;

function cleanInlineText(raw: unknown, maxLen: number): string {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

export function extractAdvisorPhoneDigits(chat: WaChat | null | undefined): string | null {
  if (!chat || typeof chat !== 'object') return null;

  if (typeof chat.phone === 'string' && chat.phone.trim()) {
    const digits = chat.phone.replace(/\D/g, '');
    if (STRICT_PHONE_DIGITS_RE.test(digits)) {
      return digits;
    }
  }

  if (typeof chat.url === 'string' && chat.url.trim()) {
    const rawUrl = chat.url.trim();
    try {
      const parsed = new URL(rawUrl.startsWith('http') ? rawUrl : `https://${rawUrl}`);
      const host = parsed.hostname.toLowerCase();
      if (host === 'wa.me' || host === 'www.wa.me') {
        const seg = parsed.pathname.replace(/^\/+/, '').split('/')[0] || '';
        const digits = seg.replace(/\D/g, '');
        if (STRICT_PHONE_DIGITS_RE.test(digits)) return digits;
      }
      if (host === 'api.whatsapp.com' || host === 'web.whatsapp.com') {
        const phoneParam = (parsed.searchParams.get('phone') || '').replace(/\D/g, '');
        if (STRICT_PHONE_DIGITS_RE.test(phoneParam)) return phoneParam;
      }
    } catch {
      return null;
    }
  }

  return null;
}

function sanitizeCanonicalRefUrl(rawUrl: string): string {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) return CANONICAL_SITE_ORIGIN;
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password) {
      return CANONICAL_SITE_ORIGIN;
    }
    return parsed.toString().slice(0, 220);
  } catch {
    return CANONICAL_SITE_ORIGIN;
  }
}

/**
 * Builds a pre-filled WhatsApp advisor link (`https://wa.me/<digits>?text=...`)
 * using strict `encodeURIComponent` encoding and length caps (D8).
 * Returns `''` when no valid advisor phone exists (never invents a fallback number).
 */
export function buildWhatsappLink(
  chat: WaChat | null | undefined,
  p: { displayTitle: string; sku: string | null; url: string }
): string {
  const phone = extractAdvisorPhoneDigits(chat);
  if (!phone) return '';

  const title = cleanInlineText(p.displayTitle, 110) || 'Producto del catalogo';
  const sku = p.sku ? cleanInlineText(p.sku, 36) : '';
  const safeUrl = sanitizeCanonicalRefUrl(p.url);

  const skuSegment = sku ? ` (Ref: ${sku})` : '';
  const message = `Hola, quiero consultar disponibilidad de: ${title}${skuSegment}. Ficha: ${safeUrl}`;

  return `https://wa.me/${phone}?text=${encodeURIComponent(message)}`;
}
