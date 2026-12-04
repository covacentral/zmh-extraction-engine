import {
  resolveCatalogProvider,
  resolveValidSurtioConfig,
} from '../catalog/resolve';
import type { CommerceDoc } from '../catalog/types';
import { PRIMARY_COMMERCE_ID } from '../commerce/tenant';
import type { ResolvedCommerce } from '../commerceResolver';
import { formatCop, sanitizeDescription } from '../ecometri/normalize';
import { FirestoreSemanticStore } from '../ecometri/semantic/firestoreStore';
import {
  loadSemanticIndex,
  type SemanticLoaderDeps,
} from '../ecometri/semantic/loadIndex';
import { mergeLiveAndSemantic } from '../ecometri/semantic/searchJoin';
import type { LiveProduct, SemanticIndex, SemanticStore } from '../ecometri/semantic/types';
import type { ProductDetailDTO } from '../ecometri/types';
import { safeLog } from '../security';
import { isAllowedSurtioHost, isValidSurtioHandle } from '../surtio/allowedHost';
import {
  defaultSurtioLiveStore,
  fetchSurtioDetail,
  type SurtioLiveStore,
} from '../surtio/liveCatalog';
import { SURTIO_SEMANTIC_COLLECTION } from '../surtio/searchHandler';
import type { BridgeProduct, FeaturedBridgeLink } from './types';

export const MAX_META_DESCRIPTION_CHARS = 160;
export const DEFAULT_FEATURED_PRODUCTS_LIMIT = 24;

function stripToPlainSingleLine(raw: string | null | undefined): string {
  if (!raw || typeof raw !== 'string') return '';
  return raw
    .replace(/<[^>]*>/g, ' ')
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Generates a plain-text SEO meta description guaranteed `<= 160` characters (D8).
 */
export function buildProductMetaDescription(p: BridgeProduct): string {
  const parts: string[] = [p.displayTitle];
  if (p.brand) parts.push(`Marca ${p.brand}`);
  if (p.modelRef) parts.push(`Ref ${p.modelRef}`);
  if (p.priceCop !== null) {
    parts.push(`Detal ${formatCop(p.priceCop)}`);
  }
  if (p.wholesalePrice !== null) {
    const minTxt = p.wholesaleMin && p.wholesaleMin >= 2 ? ` desde ${p.wholesaleMin} unid.` : '';
    parts.push(`Mayorista${minTxt} ${formatCop(p.wholesalePrice)}`);
  }
  if (p.description) {
    parts.push(p.description);
  } else {
    parts.push('Disponible en Bodega Mayorista Monteria. Consulta con asesor por WhatsApp.');
  }

  const joined = stripToPlainSingleLine(parts.join('. '));
  if (joined.length <= MAX_META_DESCRIPTION_CHARS) {
    return joined;
  }
  return `${joined.slice(0, MAX_META_DESCRIPTION_CHARS - 3).trimEnd()}...`;
}

export interface LoadBridgeProductDeps {
  resolveCommerceFn?: (slugOrAlias: string) => Promise<ResolvedCommerce | null>;
  liveStore?: SurtioLiveStore;
  fetchDetailFn?: (handle: string, baseUrl: string) => Promise<ProductDetailDTO | null>;
  semanticStoreFactory?: (commerceId: string) => SemanticStore | null;
  loadSemanticIndexFn?: (
    commerceId: string,
    deps: SemanticLoaderDeps
  ) => Promise<SemanticIndex | null>;
  nowFn?: () => number;
}

/**
 * Loads a single SSR Bridge Product (`/p/[slug]`, D8):
 * - Validates `slug` against `isValidSurtioHandle` (`^[a-z0-9-]{1,120}$`, excluding `'all'`).
 * - Anti-SSRF gate: verifies `slug` exists in the cached live catalog BEFORE calling `fetchDetailFn`.
 * - Merges live detal/mayorista prices with curated v3.0 semantic `displayTitle`, `brand`, `modelRef`,
 *   and commercial `description`.
 * - Never invents `availability`: emits `'InStock' | 'OutOfStock'` ONLY when `detail.inStock` is a boolean.
 */
export async function loadBridgeProduct(
  slug: string,
  deps: LoadBridgeProductDeps = {}
): Promise<BridgeProduct | null> {
  if (!isValidSurtioHandle(slug)) {
    return null;
  }

  const resolveCommerceFn =
    deps.resolveCommerceFn ??
    (async (id: string) => {
      const mod = await import('../commerceResolver');
      return mod.resolveCommerce(id);
    });
  const liveStore = deps.liveStore ?? defaultSurtioLiveStore;
  const fetchDetailFn = deps.fetchDetailFn ?? ((h, base) => fetchSurtioDetail(h, base));
  const semanticStoreFactory =
    deps.semanticStoreFactory ??
    ((id) => new FirestoreSemanticStore(id, undefined, SURTIO_SEMANTIC_COLLECTION));
  const loadSemanticIndexFn = deps.loadSemanticIndexFn ?? loadSemanticIndex;
  const nowFn = deps.nowFn ?? Date.now;

  let resolved: ResolvedCommerce | null = null;
  try {
    resolved = await resolveCommerceFn(PRIMARY_COMMERCE_ID);
  } catch (err) {
    safeLog('bridge.resolveCommerce', err);
    return null;
  }

  if (!resolved || resolveCatalogProvider(resolved.data as CommerceDoc) !== 'surtio') {
    return null;
  }

  const surtioCfg = resolveValidSurtioConfig(resolved.data.surtio);
  if (!surtioCfg) {
    return null;
  }

  let liveCatalog: LiveProduct[];
  try {
    liveCatalog = await liveStore.getOrFetch(PRIMARY_COMMERCE_ID, surtioCfg.baseUrl, {
      nowFn,
    });
  } catch (err) {
    safeLog('bridge.liveCatalog', err);
    return null;
  }

  const liveItem = liveCatalog.find((item) => item.slug === slug || item.id === slug);
  if (!liveItem) {
    return null;
  }

  const semanticPromise: Promise<SemanticIndex | null> =
    surtioCfg.semanticIndexEnabled === true
      ? (() => {
          const store = semanticStoreFactory(PRIMARY_COMMERCE_ID);
          if (!store && !deps.loadSemanticIndexFn) return Promise.resolve(null);
          return loadSemanticIndexFn(PRIMARY_COMMERCE_ID, {
            store: store as SemanticStore,
            now: nowFn,
            collectionName: SURTIO_SEMANTIC_COLLECTION,
          }).catch(() => null);
        })()
      : Promise.resolve(null);

  const [semanticIndex, detail] = await Promise.all([
    semanticPromise,
    fetchDetailFn(slug, surtioCfg.baseUrl).catch((err) => {
      safeLog('bridge.fetchDetail', err);
      return null;
    }),
  ]);

  const [enrichedItem] = mergeLiveAndSemantic([liveItem], semanticIndex, {
    deduplicateTwins: false,
  });

  const displayTitle =
    stripToPlainSingleLine(enrichedItem?.displayTitle || liveItem.title) || liveItem.title;
  const brand = stripToPlainSingleLine(enrichedItem?.attributes?.brand) || null;
  const modelRef = stripToPlainSingleLine(enrichedItem?.attributes?.modelRef) || null;

  const curatedDesc =
    enrichedItem?.descriptionSource === 'ai'
      ? sanitizeDescription(enrichedItem.description)
      : null;
  const detailDesc = sanitizeDescription(detail?.description);
  const rawPlainDesc = curatedDesc ?? detailDesc ?? sanitizeDescription(liveItem.description);
  const description = rawPlainDesc ? stripToPlainSingleLine(rawPlainDesc) : null;

  const priceCop = detail?.priceCop ?? liveItem.priceCop ?? null;
  const wholesalePrice = detail?.wholesalePrice ?? liveItem.wholesalePrice ?? null;
  const wholesaleMin = detail?.wholesaleMin ?? liveItem.wholesaleMin ?? null;

  const availability: BridgeProduct['availability'] =
    detail?.inStock === true
      ? 'InStock'
      : detail?.inStock === false
        ? 'OutOfStock'
        : null;

  const skuRaw = stripToPlainSingleLine(detail?.sku ?? liveItem.sku ?? '');
  const sku = skuRaw ? skuRaw : null;

  const candidateImg = liveItem.imageUrl ?? null;
  const imageUrl =
    candidateImg &&
    isAllowedSurtioHost(candidateImg, surtioCfg.baseUrl, { allowLegacySurtioImage: true })
      ? candidateImg
      : null;

  return {
    handle: slug,
    displayTitle,
    brand,
    modelRef,
    description,
    priceCop,
    wholesalePrice,
    wholesaleMin,
    availability,
    imageUrl,
    sku,
    externalUrl: `${surtioCfg.baseUrl}/productos/${slug}`,
  };
}

/**
 * Loads the first `limit` (default 24) deterministic featured products for SSR internal linking on `/` (D9).
 * Degrades to `[]` if upstream fails so the hub never fails to render.
 */
export async function loadFeaturedBridgeLinks(
  deps: Omit<LoadBridgeProductDeps, 'fetchDetailFn'> & { limit?: number } = {}
): Promise<FeaturedBridgeLink[]> {
  const limit = Math.max(1, Math.min(48, deps.limit ?? DEFAULT_FEATURED_PRODUCTS_LIMIT));
  const resolveCommerceFn =
    deps.resolveCommerceFn ??
    (async (id: string) => {
      const mod = await import('../commerceResolver');
      return mod.resolveCommerce(id);
    });
  const liveStore = deps.liveStore ?? defaultSurtioLiveStore;
  const semanticStoreFactory =
    deps.semanticStoreFactory ??
    ((id) => new FirestoreSemanticStore(id, undefined, SURTIO_SEMANTIC_COLLECTION));
  const loadSemanticIndexFn = deps.loadSemanticIndexFn ?? loadSemanticIndex;
  const nowFn = deps.nowFn ?? Date.now;

  try {
    const resolved = await resolveCommerceFn(PRIMARY_COMMERCE_ID);
    if (!resolved || resolveCatalogProvider(resolved.data as CommerceDoc) !== 'surtio') {
      return [];
    }
    const surtioCfg = resolveValidSurtioConfig(resolved.data.surtio);
    if (!surtioCfg) return [];

    const [liveCatalog, semanticIndex] = await Promise.all([
      liveStore.getOrFetch(PRIMARY_COMMERCE_ID, surtioCfg.baseUrl, { nowFn }),
      surtioCfg.semanticIndexEnabled === true
        ? (() => {
            const store = semanticStoreFactory(PRIMARY_COMMERCE_ID);
            if (!store) return Promise.resolve(null);
            return loadSemanticIndexFn(PRIMARY_COMMERCE_ID, {
              store,
              now: nowFn,
              collectionName: SURTIO_SEMANTIC_COLLECTION,
            }).catch(() => null);
          })()
        : Promise.resolve(null),
    ]);

    const slice = liveCatalog
      .filter((item) => item.inStock && item.slug && isValidSurtioHandle(item.slug))
      .slice(0, limit);

    const enriched = mergeLiveAndSemantic(slice, semanticIndex, {
      deduplicateTwins: false,
    });

    return enriched.slice(0, limit).map((item) => ({
      handle: item.slug as string,
      displayTitle: stripToPlainSingleLine(item.displayTitle || item.title) || item.title,
      priceCop: item.priceCop,
    }));
  } catch (err) {
    safeLog('hub.featuredLinks', err);
    return [];
  }
}
