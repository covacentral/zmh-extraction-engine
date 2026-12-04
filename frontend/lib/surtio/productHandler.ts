import {
  resolveCatalogProvider,
  resolveValidSurtioConfig,
} from '../catalog/resolve';
import type { CommerceDoc } from '../catalog/types';
import type { ResolvedCommerce } from '../commerceResolver';
import {
  MAX_HTML_BYTES,
  PRODUCT_CACHE_CONTROL,
  PRODUCT_TIMEOUT_MS,
  type ProductDetailHandlerResult,
  type ProductDetailRequestInput,
} from '../ecometri/productDetail';
import type { ProductDetailDTO } from '../ecometri/types';
import { isValidSurtioHandle } from './allowedHost';
import type { SurtioLiveStore } from './liveCatalog';
import { parseSurtioJsonLd } from './parseJsonLd';

const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_REQUESTS = 45;
const surtioProductIpHits = new Map<string, { count: number; resetAt: number }>();

function checkProductRateLimit(ip: string, now: number = Date.now()): boolean {
  const entry = surtioProductIpHits.get(ip);
  if (!entry || entry.resetAt <= now) {
    surtioProductIpHits.set(ip, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
    return true;
  }
  if (entry.count >= RATE_LIMIT_MAX_REQUESTS) {
    return false;
  }
  entry.count += 1;
  return true;
}

const EMPTY_DETAIL: ProductDetailDTO = {
  sku: null,
  inStock: null,
  description: null,
  priceCop: null,
  wholesalePrice: null,
  wholesaleMin: null,
};

export interface SurtioProductHandlerDeps {
  resolveCommerceFn: (slugOrAlias: string) => Promise<ResolvedCommerce | null>;
  fetchFn?: typeof fetch;
  liveStore?: SurtioLiveStore;
  timeoutMs?: number;
  bypassRateLimit?: boolean;
  logger?: { warn: (msg: string, meta?: Record<string, unknown>) => void };
}

/**
 * Product QuickView detail handler for Surtio (`GET /api/surtio-product?c=<id>&slug=<handle>`, D7).
 * - Anti-SSRF: validates `handle` against `^[a-z0-9-]{1,120}$` (excluding `'all'`), verifies membership
 *   in the in-memory live catalog when `liveStore` is bound (returning 404 with zero detail network calls
 *   on unknown handles), and builds the upstream URL strictly from server `baseUrl`.
 * - Enforces `redirect: 'error'` and `cache: 'no-store'`, logging expected origin on failure.
 */
export function createSurtioProductHandler({
  resolveCommerceFn,
  fetchFn = fetch,
  liveStore,
  timeoutMs = PRODUCT_TIMEOUT_MS,
  bypassRateLimit = false,
  logger = console,
}: SurtioProductHandlerDeps) {
  return async function executeSurtioProductDetail(
    input: ProductDetailRequestInput
  ): Promise<ProductDetailHandlerResult> {
    if (!bypassRateLimit) {
      const ip = (input.clientIp || 'unknown').trim() || 'unknown';
      if (!checkProductRateLimit(ip)) {
        return {
          status: 429,
          body: { error: 'Demasiadas solicitudes.' },
        };
      }
    }

    const commerceParam = (input.commerce || '').trim();
    const rawSlug = (input.slug ?? '').trim();

    if (!commerceParam || commerceParam.length > 128) {
      return { status: 400, body: { error: 'Parametro de comercio invalido.' } };
    }

    if (!isValidSurtioHandle(rawSlug)) {
      return { status: 400, body: { error: 'Handle de producto invalido.' } };
    }

    const resolved = await resolveCommerceFn(commerceParam);
    if (!resolved || resolveCatalogProvider(resolved.data as CommerceDoc) !== 'surtio') {
      return {
        status: 404,
        body: { error: 'Integracion Surtio no habilitada para este comercio.' },
      };
    }

    const surtioCfg = resolveValidSurtioConfig(resolved.data.surtio);
    if (!surtioCfg) {
      return {
        status: 404,
        body: { error: 'Configuracion Surtio invalida para este comercio.' },
      };
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

    try {
      if (liveStore) {
        const liveCatalog = await liveStore.getOrFetch(
          resolved.commerceId,
          surtioCfg.baseUrl,
          { signal: controller.signal }
        );
        const existsInCatalog = liveCatalog.some(
          (item) => item.slug === rawSlug || item.id === rawSlug
        );
        if (!existsInCatalog) {
          clearTimeout(timeoutId);
          return {
            status: 404,
            body: { error: 'Producto no encontrado en el catalogo activo.' },
          };
        }
      }

      const upstreamUrl = `${surtioCfg.baseUrl}/productos/${rawSlug}`;
      const resp = await fetchFn(upstreamUrl, {
        method: 'GET',
        signal: controller.signal,
        redirect: 'error',
        cache: 'no-store',
        headers: { Accept: 'text/html' },
      });
      clearTimeout(timeoutId);

      if (!resp.ok) {
        logger.warn('[surtio-product] upstream_non_ok', {
          expectedOrigin: surtioCfg.baseUrl,
          status: resp.status,
          slug: rawSlug,
        });
        return { status: 502, body: EMPTY_DETAIL };
      }

      const contentLength = Number(resp.headers.get('content-length') || '0');
      if (Number.isFinite(contentLength) && contentLength > MAX_HTML_BYTES) {
        return {
          status: 200,
          body: EMPTY_DETAIL,
          headers: { 'Cache-Control': PRODUCT_CACHE_CONTROL },
        };
      }

      const html = await resp.text();
      if (html.length > MAX_HTML_BYTES) {
        return {
          status: 200,
          body: EMPTY_DETAIL,
          headers: { 'Cache-Control': PRODUCT_CACHE_CONTROL },
        };
      }

      const detail = parseSurtioJsonLd(html) ?? EMPTY_DETAIL;
      if (detail.sku === null) {
        logger.warn('[surtio-product] parse_miss', {
          commerceId: resolved.commerceId,
          slug: rawSlug,
        });
      }

      return {
        status: 200,
        body: detail,
        headers: { 'Cache-Control': PRODUCT_CACHE_CONTROL },
      };
    } catch (err: unknown) {
      clearTimeout(timeoutId);
      logger.warn('[surtio-product] upstream_fetch_failed', {
        expectedOrigin: surtioCfg.baseUrl,
        slug: rawSlug,
        reason: err instanceof Error ? err.message.slice(0, 120) : 'network_or_redirect_error',
      });
      const isAbort =
        (err instanceof Error && err.name === 'AbortError') || controller.signal.aborted;
      return {
        status: isAbort ? 504 : 502,
        body: EMPTY_DETAIL,
      };
    }
  };
}
