import {
  resolveCatalogProvider,
  resolveValidSurtioConfig,
} from '../catalog/resolve';
import type { CommerceDoc } from '../catalog/types';
import type { ResolvedCommerce } from '../commerceResolver';
import type { GeminiClient } from '../ecometri/geminiClient';
import { FirestoreSemanticStore } from '../ecometri/semantic/firestoreStore';
import {
  loadSemanticIndex,
  type SemanticLoaderDeps,
} from '../ecometri/semantic/loadIndex';
import type { SemanticIndex, SemanticStore } from '../ecometri/semantic/types';
import type { ProductDTO } from '../ecometri/types';
import type { CircuitBreaker, VisualRateLimiter } from '../ecometri/visualSearch';
import {
  createVisualSearchHandler,
  ECOMETRI_QUERY_TIMEOUT_MS,
} from '../ecometri/visualSearchHandler';
import {
  createSurtioCatalogProvider,
  createSurtioLiveStore,
  type SurtioLiveStore,
} from './liveCatalog';
import { parseSurtioSearchHtml } from './parseFeed';
import {
  SURTIO_MAX_QUERY_CHARS,
  SURTIO_SEMANTIC_COLLECTION,
} from './searchHandler';

export interface SurtioVisualSearchHandlerDeps {
  resolveCommerceFn: (slugOrAlias: string) => Promise<ResolvedCommerce | null>;
  geminiClient: GeminiClient | null;
  fetchFn?: typeof fetch;
  liveStore?: SurtioLiveStore;
  semanticStoreFactory?: (commerceId: string) => SemanticStore;
  loadSemanticIndexFn?: (
    commerceId: string,
    deps: SemanticLoaderDeps
  ) => Promise<SemanticIndex | null>;
  rateLimiter?: VisualRateLimiter;
  circuitBreaker?: CircuitBreaker;
  nowFn?: () => number;
  totalBudgetMs?: number;
}

/**
 * Reuses the audited `createVisualSearchHandler` engine (9.2s budget, 350 KB JPEG validation,
 * authoritative quota, neutral similarity order, Stage 2 rerank + `rankSimilar` degradation)
 * by injecting the Surtio `CatalogProvider` and isolated `semantic_index_surtio` namespace (D1, D8, D9).
 */
export function createSurtioVisualSearchHandler({
  resolveCommerceFn,
  geminiClient,
  fetchFn,
  liveStore,
  semanticStoreFactory = (id) =>
    new FirestoreSemanticStore(id, undefined, SURTIO_SEMANTIC_COLLECTION),
  loadSemanticIndexFn = loadSemanticIndex,
  rateLimiter,
  circuitBreaker,
  nowFn = () => Date.now(),
  totalBudgetMs,
}: SurtioVisualSearchHandlerDeps) {
  const effectiveFetch = fetchFn ?? fetch;
  const sharedLiveStore =
    liveStore ?? createSurtioLiveStore({ fetchFn: effectiveFetch, nowFn });

  return createVisualSearchHandler({
    resolveCommerceFn,
    geminiClient,
    fetchFn: effectiveFetch,
    semanticStoreFactory,
    loadSemanticIndexFn,
    rateLimiter,
    circuitBreaker,
    nowFn,
    totalBudgetMs,
    resolveCustomProviderFn(resolved) {
      if (!resolved || resolveCatalogProvider(resolved.data as CommerceDoc) !== 'surtio') {
        return null;
      }
      const surtioCfg = resolveValidSurtioConfig(resolved.data.surtio);
      if (!surtioCfg || surtioCfg.visualSearchEnabled !== true) {
        return null;
      }

      const provider = createSurtioCatalogProvider(surtioCfg, sharedLiveStore);
      return {
        commerceId: resolved.commerceId,
        provider,
        semanticIndexEnabled: surtioCfg.semanticIndexEnabled === true,
        semanticCollectionName: SURTIO_SEMANTIC_COLLECTION,
        async fallbackQueriesFn(queries, parentSignal, activeFetch): Promise<ProductDTO[][]> {
          return Promise.all(
            queries.map(async (q): Promise<ProductDTO[]> => {
              const bounded = q.trim().slice(0, SURTIO_MAX_QUERY_CHARS);
              if (bounded.length < 2) return [];
              const controller = new AbortController();
              const onAbort = () => controller.abort();
              if (parentSignal.aborted) controller.abort();
              else parentSignal.addEventListener('abort', onAbort, { once: true });
              const timer = setTimeout(() => controller.abort(), ECOMETRI_QUERY_TIMEOUT_MS);
              try {
                const resp = await activeFetch(
                  `${surtioCfg.baseUrl}/search?q=${encodeURIComponent(bounded)}&type=product`,
                  {
                    method: 'GET',
                    signal: controller.signal,
                    redirect: 'error',
                    headers: { Accept: 'text/html' },
                  }
                );
                if (!resp.ok) return [];
                const html = await resp.text();
                return parseSurtioSearchHtml(html, surtioCfg.baseUrl);
              } catch {
                return [];
              } finally {
                clearTimeout(timer);
                parentSignal.removeEventListener('abort', onAbort);
              }
            })
          );
        },
      };
    },
  });
}
