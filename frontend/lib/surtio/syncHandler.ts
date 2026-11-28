import crypto from 'crypto';
import {
  resolveCatalogProvider,
  resolveValidSurtioConfig,
} from '../catalog/resolve';
import type { CommerceDoc } from '../catalog/types';
import type { ResolvedCommerce } from '../commerceResolver';
import { createHttpGeminiClient, type GeminiClient } from '../ecometri/geminiClient';
import {
  createRateLimiter,
  DEFAULT_ENRICH_RPM,
  MAX_ENRICH_BATCH_SIZE,
  type ImageInput,
  type RateLimiter,
} from '../ecometri/semantic/enrichBatch';
import { FirestoreSemanticStore } from '../ecometri/semantic/firestoreStore';
import { clearDefaultSemanticIndexCache } from '../ecometri/semantic/loadIndex';
import { runCatalogEnrichmentSync } from '../ecometri/semantic/syncCore';
import {
  verifyBearerSecretConstantTime,
  type SyncResponseBody,
} from '../ecometri/semantic/syncHandler';
import type { LiveProduct, SemanticStore } from '../ecometri/semantic/types';
import { normalizeSurtioBaseUrl } from './allowedHost';
import { fetchSurtioCatalog, fetchSurtioImage } from './liveCatalog';
import { SURTIO_SEMANTIC_COLLECTION } from './searchHandler';
import type { SurtioConfig } from './types';

export const MAX_SURTIO_SYNC_ITEMS_PER_RUN = 40;
export const SURTIO_SYNC_BUDGET_MS = 45_000;
export const SURTIO_SYNC_LOCK_TTL_MS = 90_000;

export interface SurtioProviderCutoverPayload {
  baseUrl: string;
  catalogButtonUrl?: string;
  semanticIndexEnabled: boolean;
  visualSearchEnabled: boolean;
}

export interface SurtioSyncRequestInput {
  authorizationHeader: string | null;
  commerce: string | null;
  enableSemantic?: boolean | null;
  retryFailed?: boolean | null;
  activateProvider?: boolean | null;
  baseUrl?: string | null;
  catalogButtonUrl?: string | null;
}

export interface SurtioSyncHandlerResult {
  status: number;
  body:
    | (SyncResponseBody & { providerActivated?: boolean })
    | { skipped: 'provider-inactive' }
    | { activated: true; provider: 'surtio'; baseUrl: string; catalogButtonUrl?: string }
    | { error: string };
}

export interface SurtioSyncHandlerDeps {
  getCronSecret?: () => string | undefined;
  resolveCommerceFn: (slugOrAlias: string) => Promise<ResolvedCommerce | null>;
  semanticStoreFactory?: (commerceId: string) => SemanticStore;
  geminiClientFactory?: () => GeminiClient | null;
  limiterFactory?: () => RateLimiter;
  fetchLiveCatalogFn?: (
    cfg: SurtioConfig,
    fetchFn: typeof fetch,
    signal?: AbortSignal
  ) => Promise<LiveProduct[]>;
  fetchFn?: typeof fetch;
  nowFn?: () => number;
  sleepFn?: (ms: number, signal?: AbortSignal) => Promise<void>;
  updateSemanticFlagFn?: (commerceId: string, enabled: boolean) => Promise<void>;
  activateSurtioProviderFn?: (
    commerceId: string,
    payload: SurtioProviderCutoverPayload
  ) => Promise<void>;
  maxItemsPerRun?: number;
  budgetMs?: number;
  lockTtlMs?: number;
}

function buildSyncImageInputFetcher(
  baseUrl: string,
  fetchFn: typeof fetch
): (liveProd: LiveProduct) => Promise<ImageInput> {
  return async function fetchOne(liveProd: LiveProduct): Promise<ImageInput> {
    if (!liveProd.imageKey) {
      return {
        ecometriId: liveProd.ecometriId,
        sku: liveProd.sku || '',
        rawTitle: liveProd.title,
        imageKey: null,
        imageBase64: null,
        mimeType: null,
      };
    }
    const fetched = await fetchSurtioImage(liveProd.imageKey, 600, baseUrl, {
      fetchFn,
      meta: {
        ecometriId: liveProd.ecometriId,
        sku: liveProd.sku || '',
        rawTitle: liveProd.title,
      },
    });
    if (!fetched) {
      return {
        ecometriId: liveProd.ecometriId,
        sku: liveProd.sku || '',
        rawTitle: liveProd.title,
        imageKey: liveProd.imageKey,
        imageBase64: null,
        mimeType: null,
      };
    }
    return fetched;
  };
}

async function defaultUpdateSurtioSemanticFlag(
  commerceId: string,
  enabled: boolean
): Promise<void> {
  const { db } = await import('../firebaseAdmin');
  if (!db) throw new Error('FIRESTORE_UNAVAILABLE');
  await db
    .collection('comercios')
    .doc(commerceId)
    .set({ surtio: { semanticIndexEnabled: enabled } }, { merge: true });
}

/**
 * Atomically switches `comercios/{commerceId}` to Surtio while preserving
 * all legacy `ecometri.*` credentials (`storeId`, `storeBaseUrl`, `allowedImageHost`)
 * untouched in Firestore (`ecometri.enabled = false`) for 1-step reversibility (D2, D11).
 */
async function defaultActivateSurtioProvider(
  commerceId: string,
  payload: SurtioProviderCutoverPayload
): Promise<void> {
  const { db } = await import('../firebaseAdmin');
  if (!db) throw new Error('FIRESTORE_UNAVAILABLE');

  const updateFields: Record<string, unknown> = {
    catalog: { provider: 'surtio' },
    'ecometri.enabled': false,
    surtio: {
      baseUrl: payload.baseUrl,
      semanticIndexEnabled: payload.semanticIndexEnabled,
      visualSearchEnabled: payload.visualSearchEnabled,
    },
  };
  if (payload.catalogButtonUrl) {
    updateFields.catalogButtonUrl = payload.catalogButtonUrl;
  }

  await db.collection('comercios').doc(commerceId).update(updateFields);
}

export function createSurtioSyncHandler({
  getCronSecret = () => process.env.CRON_SECRET,
  resolveCommerceFn,
  semanticStoreFactory = (id) =>
    new FirestoreSemanticStore(id, undefined, SURTIO_SEMANTIC_COLLECTION),
  geminiClientFactory = () => {
    const key = (process.env.GEMINI_API_KEY || '').trim();
    return key ? createHttpGeminiClient(key) : null;
  },
  limiterFactory = () => createRateLimiter(DEFAULT_ENRICH_RPM),
  fetchLiveCatalogFn = (cfg, fn, signal) =>
    fetchSurtioCatalog({ baseUrl: cfg.baseUrl, fetchFn: fn, signal }),
  fetchFn = fetch,
  nowFn = () => Date.now(),
  sleepFn,
  updateSemanticFlagFn = defaultUpdateSurtioSemanticFlag,
  activateSurtioProviderFn = defaultActivateSurtioProvider,
  maxItemsPerRun = MAX_SURTIO_SYNC_ITEMS_PER_RUN,
  budgetMs = SURTIO_SYNC_BUDGET_MS,
  lockTtlMs = SURTIO_SYNC_LOCK_TTL_MS,
}: SurtioSyncHandlerDeps) {
  return async function executeSurtioSync(
    input: SurtioSyncRequestInput
  ): Promise<SurtioSyncHandlerResult> {
    // 1. Constant-time CRON_SECRET gate BEFORE touching Firestore, Surtio, or Gemini
    if (!verifyBearerSecretConstantTime(input.authorizationHeader, getCronSecret())) {
      return {
        status: 401,
        body: { error: 'No autorizado.' },
      };
    }

    const commerceParam = (input.commerce || '').trim();
    if (!commerceParam || commerceParam.length > 128) {
      return {
        status: 400,
        body: { error: 'Parametro commerce requerido.' },
      };
    }

    const resolved = await resolveCommerceFn(commerceParam);
    if (!resolved) {
      return {
        status: 404,
        body: { error: 'Comercio no encontrado.' },
      };
    }

    // Optional authenticated cutover action (requires CRON_SECRET + whitelisted *.surtio.app URL)
    if (input.activateProvider === true) {
      const candidateBase = normalizeSurtioBaseUrl(
        input.baseUrl || resolved.data.surtio?.baseUrl
      );
      if (!candidateBase) {
        return {
          status: 400,
          body: { error: 'baseUrl de Surtio invalida o fuera de whitelist (*.surtio.app).' },
        };
      }

      let safeButtonUrl: string | undefined;
      if (input.catalogButtonUrl) {
        const normalizedBtn = normalizeSurtioBaseUrl(input.catalogButtonUrl);
        if (!normalizedBtn) {
          return {
            status: 400,
            body: { error: 'catalogButtonUrl fuera de whitelist (*.surtio.app).' },
          };
        }
        safeButtonUrl = `${normalizedBtn}/`;
      }

      await activateSurtioProviderFn(resolved.commerceId, {
        baseUrl: candidateBase,
        catalogButtonUrl: safeButtonUrl,
        semanticIndexEnabled: input.enableSemantic !== false,
        visualSearchEnabled: true,
      });

      return {
        status: 200,
        body: {
          activated: true,
          provider: 'surtio',
          baseUrl: candidateBase,
          ...(safeButtonUrl ? { catalogButtonUrl: safeButtonUrl } : {}),
        },
      };
    }

    if (resolveCatalogProvider(resolved.data as CommerceDoc) !== 'surtio') {
      return {
        status: 200,
        body: { skipped: 'provider-inactive' },
      };
    }

    const cfg = resolveValidSurtioConfig(resolved.data.surtio);
    if (!cfg) {
      return {
        status: 404,
        body: { error: 'Configuracion Surtio invalida para sincronizacion.' },
      };
    }

    if (input.enableSemantic === false) {
      await updateSemanticFlagFn(resolved.commerceId, false);
      clearDefaultSemanticIndexCache(resolved.commerceId, SURTIO_SEMANTIC_COLLECTION);
      return {
        status: 200,
        body: {
          processed: 0,
          reused: 0,
          failed: 0,
          removed: 0,
          backlog: 0,
          gen: 0,
          semanticIndexEnabled: false,
        },
      };
    }

    const geminiClient = geminiClientFactory();
    if (!geminiClient) {
      return {
        status: 503,
        body: { error: 'Cliente de enriquecimiento IA no configurado.' },
      };
    }

    const store = semanticStoreFactory(resolved.commerceId);
    const ownerId = `surtio-sync-${nowFn()}-${crypto.randomBytes(4).toString('hex')}`;
    const nowIso = new Date(nowFn()).toISOString();

    let lockAcquired = false;
    try {
      lockAcquired = await store.acquireLock(ownerId, lockTtlMs, nowIso);
    } catch {
      return {
        status: 503,
        body: { error: 'Almacen semantico Surtio no disponible.' },
      };
    }

    if (!lockAcquired) {
      return {
        status: 409,
        body: { error: 'Sincronizacion Surtio en curso para este comercio.' },
      };
    }

    try {
      const feedController = new AbortController();
      const feedTimer = setTimeout(
        () => feedController.abort(),
        Math.min(12_000, budgetMs)
      );
      let liveProducts: LiveProduct[];
      try {
        liveProducts = await fetchLiveCatalogFn(cfg, fetchFn, feedController.signal);
      } finally {
        clearTimeout(feedTimer);
      }

      const summary = await runCatalogEnrichmentSync({
        liveProducts,
        store,
        geminiClient,
        limiter: limiterFactory(),
        batchSize: MAX_ENRICH_BATCH_SIZE,
        maxVisionItems: maxItemsPerRun,
        budgetMs,
        retryFailed: input.retryFailed === true,
        dryRun: false,
        now: nowFn,
        fetchFn,
        fetchImageInputFn: buildSyncImageInputFetcher(cfg.baseUrl, fetchFn),
        unusableImagePolicy: 'text-only',
        sleep: sleepFn,
      });

      clearDefaultSemanticIndexCache(resolved.commerceId, SURTIO_SEMANTIC_COLLECTION);

      const responseBody: SyncResponseBody = {
        processed: summary.processed,
        reused: summary.reused,
        failed: summary.failed,
        removed: summary.removed,
        backlog: summary.backlog,
        gen: summary.gen,
      };

      if (input.enableSemantic === true && summary.backlog === 0 && summary.gen > 0) {
        await updateSemanticFlagFn(resolved.commerceId, true);
        responseBody.semanticIndexEnabled = true;
      }

      return {
        status: 200,
        body: responseBody,
      };
    } catch {
      return {
        status: 502,
        body: { error: 'Fallo durante la sincronizacion incremental de Surtio.' },
      };
    } finally {
      await store.releaseLock(ownerId).catch(() => undefined);
    }
  };
}
