import {
  resolveCatalogProvider,
  resolveValidSurtioConfig,
} from '../catalog/resolve';
import type { CommerceDoc } from '../catalog/types';
import type { ResolvedCommerce } from '../commerceResolver';
import { PAGE_SIZE, sortAndPaginateProducts } from '../ecometri/normalize';
import {
  CACHE_CONTROL_HEADER,
  MAX_PAGE,
  MIN_TERM_LENGTH,
  type SearchHandlerResult,
  type SearchRequestInput,
} from '../ecometri/searchHandler';
import { FirestoreSemanticStore } from '../ecometri/semantic/firestoreStore';
import {
  loadSemanticIndex,
  type SemanticLoaderDeps,
} from '../ecometri/semantic/loadIndex';
import {
  mergeLiveAndSemantic,
  scoreTextQuery,
  toLiveProduct,
  toPublicProductDTO,
} from '../ecometri/semantic/searchJoin';
import type { SemanticIndex, SemanticStore } from '../ecometri/semantic/types';
import {
  createSurtioLiveStore,
  type SurtioLiveStore,
} from './liveCatalog';
import { parseSurtioSearchHtml } from './parseFeed';

export const SURTIO_SEMANTIC_COLLECTION = 'semantic_index_surtio';
export const SURTIO_MAX_QUERY_CHARS = 80;
export const SURTIO_SEARCH_TIMEOUT_MS = 8_500;
export const SURTIO_FALLBACK_TIMEOUT_MS = 4_500;

const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_REQUESTS = 45;
const surtioSearchIpHits = new Map<string, { count: number; resetAt: number }>();

function checkSurtioRateLimit(ip: string, now: number = Date.now()): boolean {
  const entry = surtioSearchIpHits.get(ip);
  if (!entry || entry.resetAt <= now) {
    surtioSearchIpHits.set(ip, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
    return true;
  }
  if (entry.count >= RATE_LIMIT_MAX_REQUESTS) {
    return false;
  }
  entry.count += 1;
  return true;
}

function parsePageParam(rawPage: string | null): number | null {
  if (rawPage === null || rawPage === '') return 1;
  if (!/^\d+$/.test(rawPage)) return null;
  const parsed = Number.parseInt(rawPage, 10);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > MAX_PAGE) {
    return null;
  }
  return parsed;
}

export interface SurtioSearchHandlerDeps {
  resolveCommerceFn: (slugOrAlias: string) => Promise<ResolvedCommerce | null>;
  fetchFn?: typeof fetch;
  timeoutMs?: number;
  bypassRateLimit?: boolean;
  liveStore?: SurtioLiveStore;
  semanticStoreFactory?: (commerceId: string) => SemanticStore | null;
  loadSemanticIndexFn?: (
    commerceId: string,
    deps: SemanticLoaderDeps
  ) => Promise<SemanticIndex | null>;
  nowFn?: () => number;
}

/**
 * Local-first Surtio search handler with upstream `/search` degradation (D3, D4, D6, D9):
 * - Truncates queries to 80 chars and encodes via `encodeURIComponent`.
 * - Returns 404 immediately if active catalog provider is not `'surtio'`.
 * - Executes zero Firestore semantic reads when `surtio.semanticIndexEnabled !== true`.
 * - Reuses `scoreTextQuery`, `mergeLiveAndSemantic`, and `sortAndPaginateProducts` (`page 1..50`, `limit=5`, `inStock`-first).
 * - Falls back to `GET ${baseUrl}/search?q=<term>&type=product` ONLY when the live feed fails.
 */
export function createSurtioSearchHandler({
  resolveCommerceFn,
  fetchFn,
  timeoutMs = SURTIO_SEARCH_TIMEOUT_MS,
  bypassRateLimit = false,
  liveStore,
  semanticStoreFactory = (id) =>
    new FirestoreSemanticStore(id, undefined, SURTIO_SEMANTIC_COLLECTION),
  loadSemanticIndexFn = loadSemanticIndex,
  nowFn = () => Date.now(),
}: SurtioSearchHandlerDeps) {
  const effectiveFetch = fetchFn ?? fetch;
  const sharedLiveStore =
    liveStore ?? createSurtioLiveStore({ fetchFn: effectiveFetch, nowFn });

  return async function executeSurtioSearch(
    input: SearchRequestInput
  ): Promise<SearchHandlerResult> {
    if (!bypassRateLimit) {
      const ip = (input.clientIp || 'unknown').trim() || 'unknown';
      if (!checkSurtioRateLimit(ip, nowFn())) {
        return {
          status: 429,
          body: { error: 'Demasiadas solicitudes. Intenta nuevamente en unos segundos.' },
        };
      }
    }

    const commerceParam = (input.commerce || '').trim();
    const rawTerm = (input.term || '').trim();
    const termParam = rawTerm.slice(0, SURTIO_MAX_QUERY_CHARS).trim();
    const page = parsePageParam(input.page);

    if (!commerceParam || commerceParam.length > 128) {
      return { status: 400, body: { error: 'Parametro de comercio invalido.' } };
    }

    if (termParam.length < MIN_TERM_LENGTH) {
      return {
        status: 400,
        body: { error: 'El termino de busqueda debe tener al menos 2 caracteres.' },
      };
    }

    if (page === null) {
      return {
        status: 400,
        body: { error: 'El parametro page debe ser un entero entre 1 y 50.' },
      };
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

    const rootController = new AbortController();
    const rootTimer = setTimeout(() => rootController.abort(), timeoutMs);

    try {
      const semanticPromise: Promise<SemanticIndex | null> =
        surtioCfg.semanticIndexEnabled === true
          ? (() => {
              const store = semanticStoreFactory(resolved.commerceId);
              if (!store) return Promise.resolve(null);
              return loadSemanticIndexFn(resolved.commerceId, {
                store,
                now: nowFn,
                collectionName: SURTIO_SEMANTIC_COLLECTION,
              }).catch(() => null);
            })()
          : Promise.resolve(null);

      try {
        const [liveCatalog, semanticIndex] = await Promise.all([
          sharedLiveStore.getOrFetch(resolved.commerceId, surtioCfg.baseUrl, {
            ...(fetchFn ? { fetchFn } : {}),
            nowFn,
            signal: rootController.signal,
          }),
          semanticPromise,
        ]);

        clearTimeout(rootTimer);

        const enriched = mergeLiveAndSemantic(liveCatalog, semanticIndex);
        const scoredMatches = enriched
          .map((item) => ({ item, score: scoreTextQuery(termParam, item) }))
          .filter((entry) => entry.score > 0);

        scoredMatches.sort((a, b) => {
          if (a.item.inStock !== b.item.inStock) {
            return a.item.inStock ? -1 : 1;
          }
          if (b.score !== a.score) {
            return b.score - a.score;
          }
          return a.item.id.localeCompare(b.item.id);
        });

        const orderedDtos = scoredMatches.map((m) => toPublicProductDTO(m.item));
        const paginated = sortAndPaginateProducts(orderedDtos, page, PAGE_SIZE);
        return {
          status: 200,
          body: paginated,
          headers: {
            'Cache-Control': CACHE_CONTROL_HEADER,
          },
        };
      } catch {
        // Live catalog feed unavailable -> mandatory degradation to upstream `/search` (D6)
        const semanticIndex = await semanticPromise;
        const fallbackController = new AbortController();
        const fallbackTimer = setTimeout(
          () => fallbackController.abort(),
          SURTIO_FALLBACK_TIMEOUT_MS
        );

        try {
          const searchUrl = `${surtioCfg.baseUrl}/search?q=${encodeURIComponent(
            termParam
          )}&type=product`;
          const resp = await effectiveFetch(searchUrl, {
            method: 'GET',
            signal: fallbackController.signal,
            redirect: 'error',
            cache: 'no-store',
            headers: { Accept: 'text/html' },
          });
          clearTimeout(fallbackTimer);
          clearTimeout(rootTimer);

          if (!resp.ok) {
            return {
              status: 502,
              body: { error: 'Resultados en vivo no disponibles temporalmente.' },
            };
          }

          const html = await resp.text();
          const parsedFallback = parseSurtioSearchHtml(html, surtioCfg.baseUrl);
          const finalDtos = semanticIndex
            ? mergeLiveAndSemantic(
                parsedFallback.map(toLiveProduct),
                semanticIndex,
                { deduplicateTwins: false }
              ).map(toPublicProductDTO)
            : parsedFallback;

          const paginated = sortAndPaginateProducts(finalDtos, page, PAGE_SIZE);
          return {
            status: 200,
            body: paginated,
            headers: {
              'Cache-Control': CACHE_CONTROL_HEADER,
            },
          };
        } catch (fallbackErr: unknown) {
          clearTimeout(fallbackTimer);
          clearTimeout(rootTimer);
          const isAbort =
            (fallbackErr instanceof Error && fallbackErr.name === 'AbortError') ||
            fallbackController.signal.aborted ||
            rootController.signal.aborted;
          return {
            status: isAbort ? 504 : 502,
            body: {
              error: isAbort
                ? 'Tiempo de espera agotado al consultar el catalogo.'
                : 'Resultados en vivo no disponibles temporalmente.',
            },
          };
        }
      }
    } finally {
      clearTimeout(rootTimer);
    }
  };
}
