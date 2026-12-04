import type { CatalogProvider, DetailDeps, ImageDeps, LiveDeps } from '../catalog/types';
import { MAX_HTML_BYTES, PRODUCT_TIMEOUT_MS } from '../ecometri/productDetail';
import type { ImageInput } from '../ecometri/semantic/enrichBatch';
import type { LiveProduct } from '../ecometri/semantic/types';
import type { ProductDetailDTO } from '../ecometri/types';
import {
  assertConfiguredBaseUrl,
  isAllowedSurtioHost,
  isValidSurtioHandle,
  normalizeSurtioBaseUrl,
} from './allowedHost';
import { buildSurtioImageUrl, extractSurtioImageKey, parseSurtioFeedPage } from './parseFeed';
import { parseSurtioJsonLd } from './parseJsonLd';
import type { SurtioConfig } from './types';

export const SURTIO_CACHE_TTL_MS = 5 * 60_000;
export const SURTIO_PAGE_CONCURRENCY = 6;
export const SURTIO_PAGE_TIMEOUT_MS = 8_000;
export const SURTIO_MAX_PAGES = 40;
export const SURTIO_IMAGE_TIMEOUT_MS = 6_000;
export const SURTIO_MAX_IMAGE_BYTES = 1_500_000;
export const SURTIO_VISION_ACCEPT_HEADER = 'image/jpeg,image/png;q=0.9';

const ALLOWED_VISION_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
]);

function createScopedAbort(
  parentSignal: AbortSignal | undefined,
  timeoutMs: number
): { signal: AbortSignal; cleanup: () => void } {
  const controller = new AbortController();
  const onParentAbort = () => controller.abort();
  if (parentSignal) {
    if (parentSignal.aborted) {
      controller.abort();
    } else {
      parentSignal.addEventListener('abort', onParentAbort, { once: true });
    }
  }
  const timer = setTimeout(() => controller.abort(), Math.max(25, timeoutMs));
  return {
    signal: controller.signal,
    cleanup: () => {
      clearTimeout(timer);
      if (parentSignal) {
        parentSignal.removeEventListener('abort', onParentAbort);
      }
    },
  };
}

export interface FetchSurtioCatalogDeps {
  baseUrl: string;
  fetchFn?: typeof fetch;
  signal?: AbortSignal;
  pageTimeoutMs?: number;
  concurrency?: number;
  maxPages?: number;
  logger?: { warn: (msg: string, meta?: Record<string, unknown>) => void };
}

/**
 * Downloads Surtio `/catalogos/all?view=pdf&page=1..N` with bounded concurrency (default 6),
 * 8s per-page timeout, `redirect: 'error'` and `cache: 'no-store'`, stopping at the first
 * empty page with a hard cap of 40 pages (D5, D7).
 */
export async function fetchSurtioCatalog(
  deps: FetchSurtioCatalogDeps
): Promise<LiveProduct[]> {
  let expectedUrl: URL;
  try {
    expectedUrl = assertConfiguredBaseUrl(deps.baseUrl);
  } catch {
    throw new Error('SURTIO_INVALID_BASE_URL');
  }
  const canonicalBase = expectedUrl.origin;

  const fetchFn = deps.fetchFn ?? fetch;
  const pageTimeoutMs = deps.pageTimeoutMs ?? SURTIO_PAGE_TIMEOUT_MS;
  const concurrency = Math.max(1, Math.min(12, deps.concurrency ?? SURTIO_PAGE_CONCURRENCY));
  const maxPages = Math.max(1, Math.min(SURTIO_MAX_PAGES, deps.maxPages ?? SURTIO_MAX_PAGES));
  const logger = deps.logger ?? console;

  const pageResults = new Map<number, { items: LiveProduct[]; isEmpty: boolean }>();
  let firstEmptyPage: number | null = null;
  let nextPageToQueue = 1;
  let fatalError: Error | null = null;

  const fetchSinglePage = async (pageNum: number): Promise<void> => {
    if (fatalError !== null) return;
    if (firstEmptyPage !== null && pageNum > firstEmptyPage) return;

    const scoped = createScopedAbort(deps.signal, pageTimeoutMs);
    const url = `${canonicalBase}/catalogos/all?view=pdf&page=${pageNum}`;
    try {
      const resp = await fetchFn(url, {
        method: 'GET',
        signal: scoped.signal,
        redirect: 'error',
        cache: 'no-store',
        headers: { Accept: 'text/html,application/xhtml+xml' },
      });

      if (!resp.ok) {
        throw new Error(`SURTIO_FEED_HTTP_${resp.status}_PAGE_${pageNum}`);
      }

      const html = await resp.text();
      const parsed = parseSurtioFeedPage(html, canonicalBase);
      pageResults.set(pageNum, parsed);

      if (parsed.isEmpty) {
        if (firstEmptyPage === null || pageNum < firstEmptyPage) {
          firstEmptyPage = pageNum;
        }
      }
    } catch (err: unknown) {
      if (firstEmptyPage !== null && pageNum > firstEmptyPage) {
        return;
      }
      logger.warn('[surtio-catalog] page_fetch_failed', {
        expectedOrigin: canonicalBase,
        page: pageNum,
        reason: err instanceof Error ? err.message.slice(0, 120) : 'network_or_redirect_error',
      });
      fatalError =
        err instanceof Error ? err : new Error('SURTIO_FEED_NETWORK_ERROR');
    } finally {
      scoped.cleanup();
    }
  };

  const workers = Array.from({ length: concurrency }, async () => {
    while (fatalError === null) {
      if (firstEmptyPage !== null && nextPageToQueue > firstEmptyPage) {
        break;
      }
      if (nextPageToQueue > maxPages) {
        break;
      }
      const p = nextPageToQueue++;
      await fetchSinglePage(p);
    }
  });

  await Promise.all(workers);

  if (fatalError) {
    let hasPreTerminatorGap = false;
    const stopExclusive = firstEmptyPage ?? maxPages + 1;
    for (let p = 1; p < stopExclusive; p++) {
      if (!pageResults.has(p)) {
        hasPreTerminatorGap = true;
        break;
      }
    }
    if (hasPreTerminatorGap) {
      throw fatalError;
    }
  }

  const stopAt = firstEmptyPage ?? maxPages + 1;
  const deduped: LiveProduct[] = [];
  const seenHandles = new Set<string>();

  for (let p = 1; p < stopAt; p++) {
    const pageData = pageResults.get(p);
    if (!pageData || pageData.isEmpty) break;
    for (const item of pageData.items) {
      if (!seenHandles.has(item.id)) {
        seenHandles.add(item.id);
        deduped.push(item);
      }
    }
  }

  if (deduped.length === 0) {
    logger.warn('[surtio-catalog] feed_returned_zero_items', {
      expectedOrigin: canonicalBase,
    });
  }

  return deduped;
}

export async function fetchSurtioDetail(
  handle: string,
  baseUrl: string,
  deps: DetailDeps & {
    logger?: { warn: (msg: string, meta?: Record<string, unknown>) => void };
  } = {}
): Promise<ProductDetailDTO | null> {
  if (!isValidSurtioHandle(handle)) return null;
  const canonicalBase = normalizeSurtioBaseUrl(baseUrl);
  if (!canonicalBase) return null;

  const fetchFn = deps.fetchFn ?? fetch;
  const timeoutMs = deps.timeoutMs ?? PRODUCT_TIMEOUT_MS;
  const scoped = createScopedAbort(deps.signal, timeoutMs);

  try {
    const resp = await fetchFn(`${canonicalBase}/productos/${handle}`, {
      method: 'GET',
      signal: scoped.signal,
      redirect: 'error',
      cache: 'no-store',
      headers: { Accept: 'text/html' },
    });
    if (!resp.ok) return null;

    const declaredLen = Number(resp.headers.get('content-length') || '0');
    if (Number.isFinite(declaredLen) && declaredLen > MAX_HTML_BYTES) {
      return null;
    }

    const html = await resp.text();
    if (html.length > MAX_HTML_BYTES) return null;
    return parseSurtioJsonLd(html);
  } catch (err: unknown) {
    deps.logger?.warn('[surtio-detail] fetch_failed', {
      expectedOrigin: canonicalBase,
      handle,
      reason: err instanceof Error ? err.message.slice(0, 120) : 'network_or_redirect_error',
    });
    return null;
  } finally {
    scoped.cleanup();
  }
}

function resolveSafeSurtioImageTarget(
  imageKeyOrUrl: string,
  width: 160 | 600,
  canonicalBase: string
): { targetUrl: string; resolvedKey: string } | null {
  if (typeof imageKeyOrUrl !== 'string' || !imageKeyOrUrl.trim()) return null;
  const trimmed = imageKeyOrUrl.trim();

  if (trimmed.startsWith('https://') || trimmed.startsWith('//')) {
    if (!isAllowedSurtioHost(trimmed, canonicalBase, { allowLegacySurtioImage: true })) {
      return null;
    }
    const extractedUuid = extractSurtioImageKey(trimmed, canonicalBase);
    if (!extractedUuid) return null;
    const parsed = new URL(trimmed.startsWith('//') ? `https:${trimmed}` : trimmed);
    return {
      targetUrl: `${parsed.origin}/i/${extractedUuid}?w=${width}`,
      resolvedKey: extractedUuid,
    };
  }

  const built = buildSurtioImageUrl(trimmed, canonicalBase, width);
  if (!built) return null;
  return {
    targetUrl: built,
    resolvedKey: trimmed.toLowerCase(),
  };
}

/**
 * Controlled MIME negotiation image downloader for Surtio `/i/<uuid>?w=<160|600>` (D7, D8).
 * Always sends `Accept: image/jpeg,image/png;q=0.9`, enforces 6s timeout, `redirect: 'error'`,
 * `cache: 'no-store'`, and accepts `*.surtio.app/i/<uuid>` legacy image URLs while rejecting `image/avif`.
 */
export async function fetchSurtioImage(
  imageKey: string,
  width: 160 | 600,
  baseUrl: string,
  deps: ImageDeps = {}
): Promise<ImageInput | null> {
  const canonicalBase = normalizeSurtioBaseUrl(baseUrl);
  if (!canonicalBase) return null;

  const resolvedTarget = resolveSafeSurtioImageTarget(imageKey, width, canonicalBase);
  if (!resolvedTarget) return null;

  const fetchFn = deps.fetchFn ?? fetch;
  const timeoutMs = deps.timeoutMs ?? SURTIO_IMAGE_TIMEOUT_MS;
  const scoped = createScopedAbort(deps.signal, timeoutMs);

  try {
    const resp = await fetchFn(resolvedTarget.targetUrl, {
      method: 'GET',
      signal: scoped.signal,
      redirect: 'error',
      cache: 'no-store',
      headers: {
        Accept: SURTIO_VISION_ACCEPT_HEADER,
      },
    });
    if (!resp.ok) return null;

    const rawMime = (resp.headers.get('content-type') || '')
      .split(';')[0]
      .trim()
      .toLowerCase();
    if (!ALLOWED_VISION_MIME_TYPES.has(rawMime)) {
      return null;
    }

    const cl = Number(resp.headers.get('content-length') || '0');
    if (Number.isFinite(cl) && cl > SURTIO_MAX_IMAGE_BYTES) {
      return null;
    }

    const buf = await resp.arrayBuffer();
    if (buf.byteLength === 0 || buf.byteLength > SURTIO_MAX_IMAGE_BYTES) {
      return null;
    }

    return {
      ecometriId: deps.meta?.ecometriId || resolvedTarget.resolvedKey,
      sku: deps.meta?.sku || '',
      rawTitle: deps.meta?.rawTitle || '',
      imageKey: resolvedTarget.resolvedKey,
      imageBase64: Buffer.from(buf).toString('base64'),
      mimeType: rawMime,
    };
  } catch {
    return null;
  } finally {
    scoped.cleanup();
  }
}

export interface SurtioLiveStore {
  getOrFetch(
    commerceId: string,
    baseUrl: string,
    deps?: Omit<LiveDeps, 'commerceId'>
  ): Promise<LiveProduct[]>;
  clear(commerceId?: string): void;
}

export function createSurtioLiveStore(defaults?: {
  fetchFn?: typeof fetch;
  nowFn?: () => number;
  ttlMs?: number;
  concurrency?: number;
  pageTimeoutMs?: number;
  logger?: { warn: (msg: string, meta?: Record<string, unknown>) => void };
}): SurtioLiveStore {
  const ttlMs = defaults?.ttlMs ?? SURTIO_CACHE_TTL_MS;
  const cache = new Map<string, { items: LiveProduct[]; expiresAt: number }>();
  const inFlight = new Map<string, Promise<LiveProduct[]>>();

  return {
    async getOrFetch(commerceId, baseUrl, deps) {
      const canonicalBase = normalizeSurtioBaseUrl(baseUrl);
      if (!canonicalBase) {
        throw new Error('SURTIO_INVALID_BASE_URL');
      }

      const key = `${commerceId}:${canonicalBase}`;
      const now = (deps?.nowFn ?? defaults?.nowFn ?? Date.now)();

      if (!deps?.bypassCache) {
        const hit = cache.get(key);
        if (hit && hit.expiresAt > now) {
          return hit.items;
        }
      }

      const pending = inFlight.get(key);
      if (pending) {
        return pending;
      }

      const promise = fetchSurtioCatalog({
        baseUrl: canonicalBase,
        fetchFn: deps?.fetchFn ?? defaults?.fetchFn ?? fetch,
        signal: deps?.signal,
        concurrency: defaults?.concurrency,
        pageTimeoutMs: defaults?.pageTimeoutMs,
        logger: defaults?.logger,
      })
        .then((items) => {
          const completedAt = (deps?.nowFn ?? defaults?.nowFn ?? Date.now)();
          cache.set(key, {
            items,
            expiresAt: completedAt + ttlMs,
          });
          inFlight.delete(key);
          return items;
        })
        .catch((err) => {
          inFlight.delete(key);
          throw err;
        });

      inFlight.set(key, promise);
      return promise;
    },

    clear(commerceId?: string) {
      if (!commerceId) {
        cache.clear();
        inFlight.clear();
        return;
      }
      Array.from(cache.keys()).forEach((k) => {
        if (k.startsWith(`${commerceId}:`)) cache.delete(k);
      });
    },
  };
}

export const defaultSurtioLiveStore = createSurtioLiveStore();

export function createSurtioCatalogProvider(
  cfg: SurtioConfig,
  liveStore: SurtioLiveStore = defaultSurtioLiveStore
): CatalogProvider {
  const canonicalBase = normalizeSurtioBaseUrl(cfg.baseUrl) || '';

  return {
    id: 'surtio',

    async loadLive(deps: LiveDeps): Promise<LiveProduct[]> {
      return liveStore.getOrFetch(deps.commerceId, canonicalBase, deps);
    },

    async fetchDetail(
      handle: string,
      deps: DetailDeps
    ): Promise<ProductDetailDTO | null> {
      return fetchSurtioDetail(handle, canonicalBase, deps);
    },

    async fetchImage(
      imageKey: string,
      width: 160 | 600,
      deps: ImageDeps
    ): Promise<ImageInput | null> {
      return fetchSurtioImage(imageKey, width, canonicalBase, deps);
    },

    buildThumbUrl(imageKey: string, width: number): string {
      return buildSurtioImageUrl(imageKey, canonicalBase, width) || '';
    },
  };
}
