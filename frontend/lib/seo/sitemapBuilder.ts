import {
  resolveCatalogProvider,
  resolveValidSurtioConfig,
} from '../catalog/resolve';
import type { CommerceDoc } from '../catalog/types';
import { CANONICAL_SITE_ORIGIN, PRIMARY_COMMERCE_ID } from '../commerce/tenant';
import type { ResolvedCommerce } from '../commerceResolver';
import { safeLog } from '../security';
import { isValidSurtioHandle } from '../surtio/allowedHost';
import { defaultSurtioLiveStore, type SurtioLiveStore } from '../surtio/liveCatalog';

export const MAX_SITEMAP_URLS = 5_000;

export interface SitemapEntry {
  url: string;
  lastModified: Date;
}

export interface BuildSitemapDeps {
  resolveCommerceFn?: (slugOrAlias: string) => Promise<ResolvedCommerce | null>;
  liveStore?: SurtioLiveStore;
  nowFn?: () => number;
  maxUrls?: number;
}

export function buildRobotsConfig() {
  return {
    rules: {
      userAgent: '*',
      allow: '/',
      disallow: ['/api/'],
    },
    sitemap: `${CANONICAL_SITE_ORIGIN}/sitemap.xml`,
  };
}

/**
 * Builds deterministic sitemap entries (`/` + `/p/<handle>`) up to `MAX_SITEMAP_URLS` (5000).
 * Uses honest `lastModified` (time of catalog read) and degrades cleanly to `['/']` on any error (D9).
 */
export async function buildSitemapEntries(
  deps: BuildSitemapDeps = {}
): Promise<SitemapEntry[]> {
  const resolveCommerceFn =
    deps.resolveCommerceFn ??
    (async (id: string) => {
      const mod = await import('../commerceResolver');
      return mod.resolveCommerce(id);
    });
  const liveStore = deps.liveStore ?? defaultSurtioLiveStore;
  const nowFn = deps.nowFn ?? Date.now;
  const maxUrls = Math.max(1, Math.min(MAX_SITEMAP_URLS, deps.maxUrls ?? MAX_SITEMAP_URLS));

  const readTimestamp = new Date(nowFn());
  const rootEntry: SitemapEntry = {
    url: CANONICAL_SITE_ORIGIN,
    lastModified: readTimestamp,
  };

  try {
    const resolved = await resolveCommerceFn(PRIMARY_COMMERCE_ID);
    if (!resolved || resolveCatalogProvider(resolved.data as CommerceDoc) !== 'surtio') {
      return [rootEntry];
    }

    const surtioCfg = resolveValidSurtioConfig(resolved.data.surtio);
    if (!surtioCfg) {
      return [rootEntry];
    }

    const liveItems = await liveStore.getOrFetch(PRIMARY_COMMERCE_ID, surtioCfg.baseUrl, {
      nowFn,
    });

    const entries: SitemapEntry[] = [rootEntry];
    const seen = new Set<string>();

    for (const item of liveItems) {
      if (entries.length >= maxUrls) break;
      const handle = item.slug || item.id;
      if (!isValidSurtioHandle(handle) || seen.has(handle)) continue;
      seen.add(handle);
      entries.push({
        url: `${CANONICAL_SITE_ORIGIN}/p/${handle}`,
        lastModified: readTimestamp,
      });
    }

    return entries;
  } catch (err) {
    safeLog('seo.sitemap', err);
    return [rootEntry];
  }
}
