'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  EcometriSearchResponse,
  ProductDTO,
} from '../ecometri/types';
import type {
  EcometriSearchStatus,
  UseEcometriSearchResult,
} from '../ecometri/useEcometriSearch';
import type { CatalogProviderId } from './types';

const DEBOUNCE_MS = 350;
const MIN_CHARS = 2;
const SURTIO_CLIENT_QUERY_MAX = 80;

export function resolveSearchEndpoint(provider: CatalogProviderId): string {
  return provider === 'surtio' ? '/api/surtio-search' : '/api/ecometri-search';
}

export function resolveProductEndpoint(provider: CatalogProviderId): string {
  return provider === 'surtio' ? '/api/surtio-product' : '/api/ecometri-product';
}

export function resolveVisualSearchEndpoint(provider: CatalogProviderId): string {
  return provider === 'surtio'
    ? '/api/surtio-visual-search'
    : '/api/ecometri-visual-search';
}

export function useCatalogSearch(
  commerceId: string,
  term: string,
  provider: CatalogProviderId = 'ecometri',
  enabled: boolean = true
): UseEcometriSearchResult {
  const [items, setItems] = useState<ProductDTO[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [status, setStatus] = useState<EcometriSearchStatus>('idle');
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [error, setError] = useState<string | undefined>(undefined);

  const abortRef = useRef<AbortController | null>(null);
  const activeTermRef = useRef<string>('');
  const loadingMoreRef = useRef<boolean>(false);

  const fetchPage = useCallback(
    async (targetTerm: string, targetPage: number, append: boolean) => {
      if (abortRef.current) {
        abortRef.current.abort();
      }
      const controller = new AbortController();
      abortRef.current = controller;

      if (append) {
        loadingMoreRef.current = true;
        setIsLoadingMore(true);
      } else {
        setStatus('loading');
        setError(undefined);
      }

      try {
        const endpoint = resolveSearchEndpoint(provider);
        const boundedTerm =
          provider === 'surtio'
            ? targetTerm.slice(0, SURTIO_CLIENT_QUERY_MAX)
            : targetTerm;
        const url = `${endpoint}?c=${encodeURIComponent(
          commerceId
        )}&term=${encodeURIComponent(boundedTerm)}&page=${targetPage}`;

        const resp = await fetch(url, {
          method: 'GET',
          signal: controller.signal,
          headers: { Accept: 'application/json' },
        });

        if (!resp.ok) {
          throw new Error(`HTTP_${resp.status}`);
        }

        const data = (await resp.json()) as EcometriSearchResponse;
        if (controller.signal.aborted || activeTermRef.current !== targetTerm) {
          return;
        }

        const incoming = Array.isArray(data.items) ? data.items : [];

        setItems((prev: ProductDTO[]) => {
          if (!append) return incoming;
          const seen = new Set(prev.map((p: ProductDTO) => p.id));
          const merged = [...prev];
          for (const item of incoming) {
            if (!seen.has(item.id)) {
              seen.add(item.id);
              merged.push(item);
            }
          }
          return merged;
        });

        setTotal(typeof data.total === 'number' ? data.total : incoming.length);
        setPage(typeof data.page === 'number' ? data.page : targetPage);
        setHasMore(Boolean(data.hasMore));
        setStatus('ok');
        setError(undefined);
      } catch (err: unknown) {
        if (
          controller.signal.aborted ||
          (err instanceof Error && err.name === 'AbortError')
        ) {
          return;
        }
        if (!append) {
          setItems([]);
          setTotal(0);
          setHasMore(false);
          setStatus('error');
        }
        setError('Resultados en vivo no disponibles temporalmente.');
      } finally {
        if (append) {
          loadingMoreRef.current = false;
          setIsLoadingMore(false);
        }
      }
    },
    [commerceId, provider]
  );

  useEffect(() => {
    const clean = term.trim();
    activeTermRef.current = clean;

    if (!enabled || !commerceId || clean.length < MIN_CHARS) {
      if (abortRef.current) {
        abortRef.current.abort();
        abortRef.current = null;
      }
      loadingMoreRef.current = false;
      setItems([]);
      setTotal(0);
      setPage(1);
      setHasMore(false);
      setIsLoadingMore(false);
      setStatus('idle');
      setError(undefined);
      return;
    }

    const timer = setTimeout(() => {
      setPage(1);
      setHasMore(false);
      void fetchPage(clean, 1, false);
    }, DEBOUNCE_MS);

    return () => {
      clearTimeout(timer);
    };
  }, [commerceId, term, enabled, provider, fetchPage]);

  useEffect(() => {
    return () => {
      if (abortRef.current) {
        abortRef.current.abort();
      }
    };
  }, []);

  const loadMore = useCallback(() => {
    const clean = activeTermRef.current;
    if (
      !enabled ||
      !hasMore ||
      status !== 'ok' ||
      loadingMoreRef.current ||
      clean.length < MIN_CHARS
    ) {
      return;
    }
    void fetchPage(clean, page + 1, true);
  }, [enabled, hasMore, status, page, fetchPage]);

  return {
    items,
    total,
    page,
    hasMore,
    status,
    isLoadingMore,
    error,
    loadMore,
  };
}
