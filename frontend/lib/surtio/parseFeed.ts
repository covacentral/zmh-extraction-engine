import type { ProductDTO } from '../ecometri/types';
import type { LiveProduct } from '../ecometri/semantic/types';
import { isAllowedSurtioHost, isValidSurtioHandle, normalizeSurtioBaseUrl } from './allowedHost';
import { centsToCop, parseFormattedCopText } from './money';
import { SURTIO_SKU_RE, SURTIO_UUID_RE } from './types';

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  aacute: 'á',
  eacute: 'é',
  iacute: 'í',
  oacute: 'ó',
  uacute: 'ú',
  ntilde: 'ñ',
  Aacute: 'Á',
  Eacute: 'É',
  Iacute: 'Í',
  Oacute: 'Ó',
  Uacute: 'Ú',
  Ntilde: 'Ñ',
};

export function decodeHtmlEntities(input: string): string {
  if (!input || !input.includes('&')) return input;
  return input.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (full, entity: string) => {
    if (entity.startsWith('#x') || entity.startsWith('#X')) {
      const code = Number.parseInt(entity.slice(2), 16);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : full;
    }
    if (entity.startsWith('#')) {
      const code = Number.parseInt(entity.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : full;
    }
    return Object.prototype.hasOwnProperty.call(NAMED_ENTITIES, entity)
      ? NAMED_ENTITIES[entity]
      : full;
  });
}

function cleanPlainText(raw: string | undefined): string {
  if (!raw) return '';
  return decodeHtmlEntities(raw.replace(/<[^>]*>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Linear O(N) HTML tag attribute parser (zero regex backtracking).
 */
function parseTagAttributes(openTag: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const len = openTag.length;
  let i = openTag.indexOf(' ');
  if (i < 0) return attrs;

  while (i < len) {
    while (i < len && /[\s/>]/.test(openTag[i])) i++;
    if (i >= len) break;

    const nameStart = i;
    while (i < len && !/[\s=/>]/.test(openTag[i])) i++;
    const name = openTag.slice(nameStart, i).toLowerCase();
    if (!name) break;

    while (i < len && /\s/.test(openTag[i])) i++;
    if (i >= len || openTag[i] !== '=') {
      attrs[name] = '';
      continue;
    }
    i++; // skip '='
    while (i < len && /\s/.test(openTag[i])) i++;
    if (i >= len) {
      attrs[name] = '';
      break;
    }

    const quote = openTag[i];
    if (quote === '"' || quote === "'") {
      i++;
      const valStart = i;
      const closeIdx = openTag.indexOf(quote, valStart);
      if (closeIdx < 0) {
        attrs[name] = decodeHtmlEntities(openTag.slice(valStart));
        break;
      }
      attrs[name] = decodeHtmlEntities(openTag.slice(valStart, closeIdx));
      i = closeIdx + 1;
    } else {
      const valStart = i;
      while (i < len && !/[\s>]/.test(openTag[i])) i++;
      attrs[name] = decodeHtmlEntities(openTag.slice(valStart, i));
    }
  }

  return attrs;
}

export function extractSurtioImageKey(
  rawImgUrl: string | null | undefined,
  baseUrl: string
): string | null {
  if (typeof rawImgUrl !== 'string' || !rawImgUrl.trim()) return null;
  if (!isAllowedSurtioHost(rawImgUrl, baseUrl, { allowLegacySurtioImage: true })) return null;

  const candidate = rawImgUrl.trim().startsWith('//')
    ? `https:${rawImgUrl.trim()}`
    : rawImgUrl.trim();
  try {
    const parsed = new URL(candidate);
    const segments = parsed.pathname.split('/').filter(Boolean);
    if (segments.length !== 2 || segments[0] !== 'i') return null;
    const uuid = segments[1];
    if (!SURTIO_UUID_RE.test(uuid)) return null;
    return uuid.toLowerCase();
  } catch {
    return null;
  }
}

export function buildSurtioImageUrl(
  imageKey: string | null | undefined,
  baseUrl: string,
  width: number = 600
): string | null {
  const canonicalBase = normalizeSurtioBaseUrl(baseUrl);
  if (!canonicalBase || typeof imageKey !== 'string') return null;
  const cleanKey = imageKey.trim().toLowerCase();
  if (!SURTIO_UUID_RE.test(cleanKey)) return null;
  const safeWidth = Math.max(64, Math.min(1024, Math.round(width)));
  return `${canonicalBase}/i/${cleanKey}?w=${safeWidth}`;
}

function extractFirstImgSrc(fragment: string): string | null {
  const imgIdx = fragment.toLowerCase().indexOf('<img');
  if (imgIdx < 0) return null;
  const closeIdx = fragment.indexOf('>', imgIdx);
  if (closeIdx < 0) return null;
  const attrs = parseTagAttributes(fragment.slice(imgIdx, closeIdx + 1));
  return attrs.src || attrs['data-print-src'] || null;
}

function inferBaseUrlFromHtml(html: string): string | null {
  const customMatch = html.match(
    /https:\/\/(?:www\.)?bodegamayoristamtr\.com(?=\/productos\/)/i
  );
  if (customMatch) {
    return normalizeSurtioBaseUrl(customMatch[0]);
  }
  const marker = '.surtio.app/productos/';
  const idx = html.indexOf(marker);
  if (idx < 0) return null;
  const windowStart = Math.max(0, idx - 80);
  const prefix = html.slice(windowStart, idx + '.surtio.app'.length);
  const m = prefix.match(/https:\/\/[a-z0-9-]+(?:\.[a-z0-9-]+)*\.surtio\.app$/i);
  return m ? normalizeSurtioBaseUrl(m[0]) : null;
}

/**
 * Pure, defensive parser for Surtio `/catalogos/all?view=pdf&page=<N>` HTML (D5).
 * - Never throws on malformed/hostile HTML.
 * - Discards cover card (`data-handle="all"`) and any item lacking a valid `/productos/<handle>` URL.
 * - Deduplicates by `handle` while preserving distinct handles sharing a duplicate `data-ref` SKU.
 * - Maps `data-unpriced="true"` to `priceCop: null, inStock: false` (never `$ 0`).
 */
export function parseSurtioFeedPage(
  html: string,
  baseUrl?: string
): { items: LiveProduct[]; isEmpty: boolean } {
  try {
    if (typeof html !== 'string' || !html) {
      return { items: [], isEmpty: true };
    }

    const resolvedBase =
      normalizeSurtioBaseUrl(baseUrl) ?? inferBaseUrlFromHtml(html);
    if (!resolvedBase) {
      return { items: [], isEmpty: true };
    }

    const items: LiveProduct[] = [];
    const seenHandles = new Set<string>();
    const marker = 'data-zzp-card';
    let searchFrom = 0;

    while (searchFrom < html.length) {
      const markerIdx = html.indexOf(marker, searchFrom);
      if (markerIdx < 0) break;

      const openStart = html.lastIndexOf('<div', markerIdx);
      const openEnd = html.indexOf('>', markerIdx);
      if (openStart < 0 || openEnd < 0 || markerIdx - openStart > 400 || openEnd - openStart > 2500) {
        searchFrom = markerIdx + marker.length;
        continue;
      }

      const nextMarkerIdx = html.indexOf(marker, openEnd + 1);
      const sliceEnd =
        nextMarkerIdx >= 0
          ? Math.min(nextMarkerIdx, openEnd + 6000)
          : Math.min(html.length, openEnd + 6000);
      searchFrom = openEnd + 1;

      const attrs = parseTagAttributes(html.slice(openStart, openEnd + 1));
      const handle = (attrs['data-handle'] || '').trim().toLowerCase();
      if (!isValidSurtioHandle(handle) || seenHandles.has(handle)) {
        continue;
      }

      const rawUrl = (attrs['data-url'] || '').trim();
      if (!rawUrl || !isAllowedSurtioHost(rawUrl, resolvedBase)) {
        continue;
      }
      let validDataUrl = false;
      try {
        const parsedDataUrl = new URL(rawUrl.startsWith('//') ? `https:${rawUrl}` : rawUrl);
        validDataUrl =
          parsedDataUrl.origin === resolvedBase &&
          parsedDataUrl.pathname.startsWith('/productos/');
      } catch {
        validDataUrl = false;
      }
      if (!validDataUrl) {
        continue;
      }

      const title = cleanPlainText(attrs['data-title']);
      if (!title) {
        continue;
      }

      const rawRef = (attrs['data-ref'] || '').trim();
      const sku = rawRef && SURTIO_SKU_RE.test(rawRef) ? rawRef : null;

      const isUnpriced = (attrs['data-unpriced'] || '').trim().toLowerCase() === 'true';
      const minNum = Number.parseInt((attrs['data-min'] || '').trim(), 10);
      const rawDetalCop = isUnpriced ? null : centsToCop(attrs['data-unit-detal']);
      const rawUnitCop = isUnpriced ? null : centsToCop(attrs['data-unit']);
      const hasWholesale =
        !isUnpriced &&
        rawUnitCop !== null &&
        Number.isSafeInteger(minNum) &&
        minNum >= 2;
      // Only fall back to data-unit as detal when data-min is 1 (or absent), never conflating wholesale min>=2 with 1-unit detal
      const detalCop = rawDetalCop ?? (hasWholesale ? null : rawUnitCop);

      const bodyFragment = html.slice(openEnd + 1, sliceEnd);
      const rawImgSrc = extractFirstImgSrc(bodyFragment);
      const imageKey = extractSurtioImageKey(rawImgSrc, resolvedBase);
      const imageUrl = buildSurtioImageUrl(imageKey, resolvedBase, 600);

      // Limitation per D5: listing feed does not expose stock counts; assume inStock=true unless unpriced
      const inStock = !isUnpriced && (detalCop !== null || hasWholesale);

      seenHandles.add(handle);
      items.push({
        id: handle,
        ecometriId: handle,
        slug: handle,
        title,
        sku,
        priceCop: detalCop,
        wholesalePrice: hasWholesale ? rawUnitCop : null,
        wholesaleMin: hasWholesale ? minNum : null,
        inStock,
        active: true,
        imageKey,
        imageUrl,
        description: null,
        productUrl: `${resolvedBase}/productos/${handle}`,
      });
    }

    return { items, isEmpty: items.length === 0 };
  } catch {
    return { items: [], isEmpty: true };
  }
}

/**
 * Defensive fallback parser for Surtio `/search?q=<term>&type=product` SSR HTML (D6).
 * Used ONLY when the in-memory live catalog feed is unavailable. Never throws.
 */
export function parseSurtioSearchHtml(html: string, baseUrl: string): ProductDTO[] {
  try {
    if (typeof html !== 'string' || !html) return [];
    const resolvedBase = normalizeSurtioBaseUrl(baseUrl);
    if (!resolvedBase) return [];

    const out: ProductDTO[] = [];
    const seen = new Set<string>();
    const marker = 'data-product-handle=';
    let cursor = 0;

    while (cursor < html.length) {
      const mIdx = html.indexOf(marker, cursor);
      if (mIdx < 0) break;

      const openStart = html.lastIndexOf('<div', mIdx);
      const openEnd = html.indexOf('>', mIdx);
      if (openStart < 0 || openEnd < 0 || mIdx - openStart > 300 || openEnd - openStart > 1500) {
        cursor = mIdx + marker.length;
        continue;
      }

      const nextIdx = html.indexOf(marker, openEnd + 1);
      const cardEnd =
        nextIdx >= 0
          ? Math.min(nextIdx, openEnd + 7000)
          : Math.min(html.length, openEnd + 7000);
      cursor = openEnd + 1;

      const attrs = parseTagAttributes(html.slice(openStart, openEnd + 1));
      const handle = (attrs['data-product-handle'] || '').trim().toLowerCase();
      if (!isValidSurtioHandle(handle) || seen.has(handle)) continue;

      const fragment = html.slice(openEnd + 1, cardEnd);
      const titleMatch = fragment.match(
        /<h3[^>]*class=["'][^"']*product-card__title[^"']*["'][^>]*>([\s\S]{1,300}?)<\/h3>/i
      );
      const title = cleanPlainText(titleMatch?.[1]);
      if (!title) continue;

      const rawImgSrc = extractFirstImgSrc(fragment);
      const imageKey = extractSurtioImageKey(rawImgSrc, resolvedBase);
      const imageUrl = buildSurtioImageUrl(imageKey, resolvedBase, 600);

      const detalSliceIdx = fragment.search(/data-zz-price-mode=["']detal["']/i);
      const detalWindow =
        detalSliceIdx >= 0 ? fragment.slice(detalSliceIdx, detalSliceIdx + 600) : '';
      const detalMatch = detalWindow.match(
        /class=["'][^"']*zz-price__value[^"']*["'][^>]*>([^<]{1,40})</i
      );
      const priceCop = parseFormattedCopText(detalMatch?.[1]);

      let wholesalePrice: number | null = null;
      let wholesaleMin: number | null = null;
      const mayoristaSliceIdx = fragment.search(/data-zz-price-mode=["']mayorista["']/i);
      if (mayoristaSliceIdx >= 0) {
        const mayoristaWindow = fragment.slice(mayoristaSliceIdx, mayoristaSliceIdx + 700);
        const valM = mayoristaWindow.match(/zz-price__value[^>]*>([^<]{1,40})</i);
        const minM = mayoristaWindow.match(/Desde\s+(\d+)\s+unidad/i);
        const parsedWs = parseFormattedCopText(valM?.[1]);
        const parsedMin = minM ? Number.parseInt(minM[1], 10) : 0;
        if (parsedWs !== null && Number.isSafeInteger(parsedMin) && parsedMin >= 2) {
          wholesalePrice = parsedWs;
          wholesaleMin = parsedMin;
        }
      }

      // Extract trailing 5-8 digit SKU from handle when present (e.g. "...-801545")
      const skuTail = handle.match(/-(\d{5,8})$/);
      const sku = skuTail ? skuTail[1] : null;

      seen.add(handle);
      out.push({
        id: handle,
        slug: handle,
        title,
        sku,
        priceCop,
        wholesalePrice,
        wholesaleMin,
        inStock: priceCop !== null,
        imageUrl,
        description: null,
        productUrl: `${resolvedBase}/productos/${handle}`,
      });
    }

    return out;
  } catch {
    return [];
  }
}
