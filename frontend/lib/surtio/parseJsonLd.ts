import { sanitizeDescription } from '../ecometri/normalize';
import type { ProductDetailDTO } from '../ecometri/types';
import { decodeHtmlEntities } from './parseFeed';
import { SURTIO_SKU_RE } from './types';

function parseSchemaAvailability(raw: unknown): boolean | null {
  if (typeof raw !== 'string') return null;
  if (/InStock$/i.test(raw)) return true;
  if (/OutOfStock$|SoldOut$|Discontinued$/i.test(raw)) return false;
  return null;
}

function parsePositiveCopOfferPrice(raw: unknown): number | null {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) && raw > 0 ? Math.round(raw) : null;
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!/^\d+(?:\.\d+)?$/.test(trimmed)) return null;
    const n = Number(trimmed);
    return Number.isFinite(n) && n > 0 ? Math.round(n) : null;
  }
  return null;
}

function parseEligibleMinQty(offer: Record<string, unknown>): number | null {
  const eq = offer.eligibleQuantity;
  if (!eq || typeof eq !== 'object' || Array.isArray(eq)) return null;
  const mv = (eq as Record<string, unknown>).minValue;
  const num = typeof mv === 'number' ? mv : typeof mv === 'string' ? Number(mv) : NaN;
  return Number.isSafeInteger(num) && num >= 1 ? num : null;
}

function extractProductNode(node: unknown): Record<string, unknown> | null {
  if (!node || typeof node !== 'object') return null;
  if (Array.isArray(node)) {
    for (const item of node) {
      const found = extractProductNode(item);
      if (found) return found;
    }
    return null;
  }

  const obj = node as Record<string, unknown>;
  const nodeType = obj['@type'];
  if (
    nodeType === 'Product' ||
    (Array.isArray(nodeType) && nodeType.includes('Product'))
  ) {
    return obj;
  }

  if (Array.isArray(obj['@graph'])) {
    for (const child of obj['@graph']) {
      const found = extractProductNode(child);
      if (found) return found;
    }
  }

  return null;
}

/**
 * Defensive JSON-LD extractor for Surtio `/productos/<handle>` SSR HTML (D7).
 * - Never throws on malformed HTML or invalid JSON-LD blocks.
 * - Extracts `sku` (numeric or alphanumeric), normalized plain-text `description`,
 *   detal offer (`priceCop`, `inStock`), and wholesale offer (`wholesalePrice`, `wholesaleMin`).
 * - Degrades field-by-field to `null`; returns `null` only if no `@type: "Product"` node exists.
 */
export function parseSurtioJsonLd(html: string): ProductDetailDTO | null {
  try {
    if (typeof html !== 'string' || !html) return null;

    let productNode: Record<string, unknown> | null = null;
    let cursor = 0;
    const lowerHtml = html.toLowerCase();

    while (cursor < html.length) {
      const scriptStart = lowerHtml.indexOf('<script', cursor);
      if (scriptStart < 0) break;
      const openEnd = html.indexOf('>', scriptStart);
      if (openEnd < 0) break;
      const closeStart = lowerHtml.indexOf('</script>', openEnd + 1);
      if (closeStart < 0) break;
      cursor = closeStart + 9;

      const openTag = lowerHtml.slice(scriptStart, openEnd + 1);
      if (!openTag.includes('application/ld+json')) continue;

      const rawJson = html.slice(openEnd + 1, closeStart).trim();
      if (!rawJson || rawJson.length > 500_000) continue;

      try {
        const parsed = JSON.parse(rawJson);
        const candidate = extractProductNode(parsed);
        if (candidate) {
          productNode = candidate;
          break;
        }
      } catch {
        // Ignore malformed JSON-LD script and continue scanning
      }
    }

    if (!productNode) return null;

    const rawSku =
      typeof productNode.sku === 'string'
        ? productNode.sku.trim()
        : typeof productNode.sku === 'number'
          ? String(productNode.sku)
          : '';
    const sku = rawSku && SURTIO_SKU_RE.test(rawSku) ? rawSku : null;

    const rawDesc =
      typeof productNode.description === 'string'
        ? decodeHtmlEntities(productNode.description)
        : productNode.description;
    const description = sanitizeDescription(rawDesc);

    const rawOffers = productNode.offers;
    const offerList: Array<Record<string, unknown>> = Array.isArray(rawOffers)
      ? rawOffers.filter(
          (o): o is Record<string, unknown> =>
            Boolean(o && typeof o === 'object' && !Array.isArray(o))
        )
      : rawOffers && typeof rawOffers === 'object'
        ? [rawOffers as Record<string, unknown>]
        : [];

    let priceCop: number | null = null;
    let inStock: boolean | null = null;
    let wholesalePrice: number | null = null;
    let wholesaleMin: number | null = null;

    for (const offer of offerList) {
      const minQty = parseEligibleMinQty(offer);
      const offerName = typeof offer.name === 'string' ? offer.name : '';
      const isWholesale = (minQty !== null && minQty >= 2) || /mayor/i.test(offerName);
      const offerPrice = parsePositiveCopOfferPrice(offer.price);
      const avail = parseSchemaAvailability(offer.availability);

      if (inStock === null && avail !== null) {
        inStock = avail;
      }

      if (isWholesale) {
        if (wholesalePrice === null && offerPrice !== null) {
          wholesalePrice = offerPrice;
          wholesaleMin = minQty !== null && minQty >= 2 ? minQty : null;
        }
      } else if (priceCop === null && offerPrice !== null) {
        priceCop = offerPrice;
      }
    }

    return {
      sku,
      inStock,
      description,
      priceCop,
      wholesalePrice,
      wholesaleMin,
    };
  } catch {
    return null;
  }
}
