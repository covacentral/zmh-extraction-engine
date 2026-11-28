import {
  createCatalogIndexStore,
  type CatalogIndexStore,
} from '../ecometri/catalogIndex';
import {
  MAX_HTML_BYTES,
  MAX_SLUG_LENGTH,
  normalizeProductDetail,
  PRODUCT_SLUG_RE,
  PRODUCT_TIMEOUT_MS,
} from '../ecometri/productDetail';
import { fetchThumbnailAsBase64, type ImageInput } from '../ecometri/semantic/enrichBatch';
import { toLiveProduct } from '../ecometri/semantic/searchJoin';
import type { LiveProduct } from '../ecometri/semantic/types';
import type { EcometriConfig, ProductDetailDTO } from '../ecometri/types';
import type { CatalogProvider, DetailDeps, ImageDeps, LiveDeps } from './types';

/**
 * Thin, zero-regression `CatalogProvider` adapter wrapping the existing `lib/ecometri/**` modules (D1).
 */
export function createEcometriCatalogProvider(
  cfg: EcometriConfig,
  indexStore?: CatalogIndexStore
): CatalogProvider {
  const store = indexStore ?? createCatalogIndexStore();
  const cleanHost = (cfg.allowedImageHost || '').trim().toLowerCase();

  return {
    id: 'ecometri',

    async loadLive(deps: LiveDeps): Promise<LiveProduct[]> {
      const controller = new AbortController();
      const signal = deps.signal ?? controller.signal;
      const items = await store.getOrFetch(deps.commerceId, cfg, signal);
      if (!items) return [];
      return items.map(toLiveProduct);
    },

    async fetchDetail(
      handle: string,
      deps: DetailDeps
    ): Promise<ProductDetailDTO | null> {
      if (!handle || handle.length > MAX_SLUG_LENGTH || !PRODUCT_SLUG_RE.test(handle)) {
        return null;
      }
      const baseUrl = (cfg.storeBaseUrl || '').trim().replace(/\/+$/, '');
      if (!baseUrl || !/^https:\/\//i.test(baseUrl)) return null;

      const fetchFn = deps.fetchFn ?? fetch;
      const timeoutMs = deps.timeoutMs ?? PRODUCT_TIMEOUT_MS;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      const onParentAbort = () => controller.abort();
      if (deps.signal) {
        deps.signal.addEventListener('abort', onParentAbort, { once: true });
      }

      try {
        const resp = await fetchFn(`${baseUrl}/${handle}/`, {
          method: 'GET',
          signal: controller.signal,
          redirect: 'error',
          headers: { Accept: 'text/html' },
        });
        if (!resp.ok) return null;
        const html = await resp.text();
        if (html.length > MAX_HTML_BYTES) return null;
        return normalizeProductDetail(html);
      } catch {
        return null;
      } finally {
        clearTimeout(timer);
        if (deps.signal) {
          deps.signal.removeEventListener('abort', onParentAbort);
        }
      }
    },

    async fetchImage(
      imageKey: string,
      width: 160 | 600,
      deps: ImageDeps
    ): Promise<ImageInput | null> {
      const url = this.buildThumbUrl(imageKey, width);
      if (!url) return null;
      const thumb = await fetchThumbnailAsBase64(url, cleanHost, {
        fetchFn: deps.fetchFn,
        timeoutMs: deps.timeoutMs,
        signal: deps.signal,
      });
      if (!thumb) return null;
      return {
        ecometriId: deps.meta?.ecometriId || imageKey,
        sku: deps.meta?.sku || '',
        rawTitle: deps.meta?.rawTitle || '',
        imageKey,
        imageBase64: thumb.base64,
        mimeType: thumb.mimeType,
      };
    },

    buildThumbUrl(imageKey: string, width: number): string {
      const cleanKey = (imageKey || '').trim().replace(/^\/+/, '');
      if (!cleanHost || !cleanKey || cleanKey.includes('..') || /[\s<>"]/.test(cleanKey)) {
        return '';
      }
      const safeW = Math.max(64, Math.min(1024, Math.round(width)));
      return `https://${cleanHost}/fit-in/${safeW}x${safeW}/${encodeURI(cleanKey)}`;
    },
  };
}
