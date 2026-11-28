import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import type { EnrichPromptCandidate } from '../../ecometri/geminiClient';
import { createRateLimiter } from '../../ecometri/semantic/enrichBatch';
import { InMemorySemanticStore } from '../../ecometri/semantic/shards';
import {
  createEcometriSyncHandler,
  type SyncResponseBody,
} from '../../ecometri/semantic/syncHandler';
import type { LiveProduct } from '../../ecometri/semantic/types';
import { createSurtioSyncHandler } from '../syncHandler';

const BASE_URL = 'https://bodegamayorista.surtio.app';
const FRONTEND_DIR = join(__dirname, '..', '..', '..');

function mkSurtioLive(
  idx: number,
  overrides?: Partial<LiveProduct>
): LiveProduct {
  const uuid = `20000000-3000-4000-8000-${String(idx).padStart(12, '0')}`;
  const handle = `articulo-surtio-${idx}`;
  return {
    id: handle,
    ecometriId: handle,
    slug: handle,
    title: `Articulo Mayorista ${idx}`,
    sku: String(810000 + idx),
    priceCop: 45000,
    wholesalePrice: 38000,
    wholesaleMin: 3,
    inStock: true,
    active: true,
    imageKey: uuid,
    imageUrl: `${BASE_URL}/i/${uuid}?w=600`,
    description: null,
    productUrl: `${BASE_URL}/productos/${handle}`,
    ...overrides,
  };
}

const mockJpegFetch: typeof fetch = async () =>
  new Response(Uint8Array.from([0xff, 0xd8, 0xff, 0xd9]), {
    status: 200,
    headers: { 'content-type': 'image/jpeg' },
  });

test('surtio-sync auth gate: returns 401 without secret or wrong secret in constant time with zero I/O', async () => {
  let touched = false;
  const handler = createSurtioSyncHandler({
    getCronSecret: () => 'surtio-cron-secret-999',
    resolveCommerceFn: async () => {
      touched = true;
      return null;
    },
    fetchFn: async () => {
      touched = true;
      throw new Error('FORBIDDEN');
    },
  });

  const r1 = await handler({ authorizationHeader: null, commerce: 'bmm' });
  const r2 = await handler({ authorizationHeader: 'Bearer invalid', commerce: 'bmm' });
  assert.equal(r1.status, 401);
  assert.equal(r2.status, 401);
  assert.deepEqual(r1.body, r2.body);
  assert.equal(touched, false);
});

test('surtio-sync lock: returns 409 when lock is active (zero work) and recovers after expiration', async () => {
  const store = new InMemorySemanticStore();
  let nowMs = Date.parse('2026-11-28T10:00:00.000Z');
  let feedFetches = 0;

  await store.acquireLock('worker-other', 90_000, new Date(nowMs).toISOString());

  const handler = createSurtioSyncHandler({
    getCronSecret: () => 'sec-lock',
    resolveCommerceFn: async () => ({
      commerceId: 'bmm',
      isAlias: false,
      data: {
        catalog: { provider: 'surtio' },
        surtio: {
          baseUrl: BASE_URL,
          semanticIndexEnabled: true,
          visualSearchEnabled: true,
        },
      },
    }),
    semanticStoreFactory: () => store,
    geminiClientFactory: () => ({
      async analyze() {
        throw new Error('unused');
      },
      async rerank() {
        return null;
      },
      async enrichCatalogBatch(candidates) {
        return candidates.map((c) => ({
          id: c.id,
          displayTitle: `Curado ${c.rawTitle}`,
          article: 'articulo',
          ocrBoxText: c.rawTitle,
          colors: ['negro'],
          keywords: ['mayorista'],
          visualSummary: 'Articulo mayorista de alta rotacion para comercio diario.',
        }));
      },
    }),
    limiterFactory: () => createRateLimiter(6000, { now: () => 0, sleep: async () => {} }),
    fetchLiveCatalogFn: async () => {
      feedFetches += 1;
      return [mkSurtioLive(1)];
    },
    fetchFn: mockJpegFetch,
    nowFn: () => nowMs,
  });

  const lockedRes = await handler({
    authorizationHeader: 'Bearer sec-lock',
    commerce: 'bmm',
  });
  assert.equal(lockedRes.status, 409);
  assert.equal(feedFetches, 0);

  nowMs += 95_000;
  const okRes = await handler({
    authorizationHeader: 'Bearer sec-lock',
    commerce: 'bmm',
  });
  assert.equal(okRes.status, 200);
  assert.equal(feedFetches, 1);
  assert.equal((okRes.body as SyncResponseBody).processed, 1);
  assert.equal((okRes.body as SyncResponseBody).gen, 1);
});

test('surtio-sync 40-item cap drains 95 dirty products (40 -> 40 -> 15) and typical daily delta uses < 3 Gemini calls', async () => {
  const store = new InMemorySemanticStore();
  let liveFeed: LiveProduct[] = Array.from({ length: 95 }, (_, idx) =>
    mkSurtioLive(idx + 1)
  );
  let geminiCalls: EnrichPromptCandidate[][] = [];

  const handler = createSurtioSyncHandler({
    getCronSecret: () => 'sec-drain',
    resolveCommerceFn: async () => ({
      commerceId: 'bmm',
      isAlias: false,
      data: {
        catalog: { provider: 'surtio' },
        surtio: {
          baseUrl: BASE_URL,
          semanticIndexEnabled: true,
          visualSearchEnabled: true,
        },
      },
    }),
    semanticStoreFactory: () => store,
    geminiClientFactory: () => ({
      async analyze() {
        throw new Error('unused');
      },
      async rerank() {
        return null;
      },
      async enrichCatalogBatch(candidates) {
        geminiCalls.push(candidates);
        return candidates.map((c) => ({
          id: c.id,
          displayTitle: `Curado ${c.rawTitle}`,
          article: 'articulo',
          ocrBoxText: c.rawTitle,
          colors: ['blanco'],
          keywords: ['catalogo'],
          visualSummary: 'Producto mayorista verificado para venta al detal y por mayor.',
        }));
      },
    }),
    limiterFactory: () => createRateLimiter(6000, { now: () => 0, sleep: async () => {} }),
    fetchLiveCatalogFn: async () => liveFeed,
    fetchFn: mockJpegFetch,
  });

  const r1 = await handler({ authorizationHeader: 'Bearer sec-drain', commerce: 'bmm' });
  assert.deepEqual(r1.body, { processed: 40, reused: 0, failed: 0, removed: 0, backlog: 55, gen: 1 });

  const r2 = await handler({ authorizationHeader: 'Bearer sec-drain', commerce: 'bmm' });
  assert.deepEqual(r2.body, { processed: 40, reused: 0, failed: 0, removed: 0, backlog: 15, gen: 2 });

  const r3 = await handler({ authorizationHeader: 'Bearer sec-drain', commerce: 'bmm' });
  assert.deepEqual(r3.body, { processed: 15, reused: 0, failed: 0, removed: 0, backlog: 0, gen: 3 });

  // Typical daily run: 40 price changes (detal + mayorista) + 3 deletions + 5 new items + 2 photo changes = 7 dirty -> 2 Gemini batches (< 3 calls!)
  geminiCalls = [];
  const keptWithPriceAndPhotoEdits = liveFeed.slice(0, 92).map((item, idx) => {
    if (idx < 2) {
      const nextUuid = `99999999-8888-4777-8666-${String(idx + 1).padStart(12, '0')}`;
      return {
        ...item,
        imageKey: nextUuid,
        imageUrl: `${BASE_URL}/i/${nextUuid}?w=600`,
      };
    }
    if (idx < 42) {
      return {
        ...item,
        priceCop: 59000,
        wholesalePrice: 49000,
      };
    }
    return item;
  });
  const fiveNew = Array.from({ length: 5 }, (_, idx) => mkSurtioLive(200 + idx));
  liveFeed = [...keptWithPriceAndPhotoEdits, ...fiveNew];

  const daily = await handler({ authorizationHeader: 'Bearer sec-drain', commerce: 'bmm' });
  assert.equal(daily.status, 200);
  assert.ok(geminiCalls.length < 3, `Expected < 3 Gemini calls, got ${geminiCalls.length}`);
  assert.deepEqual(daily.body, {
    processed: 7,
    reused: 0,
    failed: 0,
    removed: 3,
    backlog: 0,
    gen: 4,
  });
});

test('D11 provider-inactive safety net: ecometri-sync returns 200 {skipped:"provider-inactive"} with ZERO network/Gemini/Firestore calls when Surtio is active, and vercel.json points to surtio-sync', async () => {
  const forbiddenStoreFactory = () => {
    throw new Error('FORBIDDEN_SEMANTIC_STORE');
  };
  const forbiddenFetch: typeof fetch = async () => {
    throw new Error('FORBIDDEN_NETWORK');
  };

  const ecometriSync = createEcometriSyncHandler({
    getCronSecret: () => 'sec-hibernated',
    resolveCommerceFn: async () => ({
      commerceId: 'bodega-mayorista-monteria',
      isAlias: false,
      data: {
        catalog: { provider: 'surtio' },
        ecometri: {
          enabled: false,
          storeId: 'legacy-uuid',
          storeBaseUrl: 'https://bodegamayoristamtr.ecometri.shop/3217535900',
          allowedImageHost: 'd1b50uin55dq3m.cloudfront.net',
        },
        surtio: {
          baseUrl: BASE_URL,
          semanticIndexEnabled: true,
          visualSearchEnabled: true,
        },
      },
    }),
    semanticStoreFactory: forbiddenStoreFactory,
    geminiClientFactory: () => {
      throw new Error('FORBIDDEN_GEMINI');
    },
    fetchLiveCatalogFn: async () => {
      throw new Error('FORBIDDEN_FEED');
    },
    fetchFn: forbiddenFetch,
  });

  const ecometriRes = await ecometriSync({
    authorizationHeader: 'Bearer sec-hibernated',
    commerce: 'bodega-mayorista-monteria',
  });
  assert.equal(ecometriRes.status, 200);
  assert.deepEqual(ecometriRes.body, { skipped: 'provider-inactive' });

  // Symmetric check on surtio-sync when provider is ecometri
  const surtioSync = createSurtioSyncHandler({
    getCronSecret: () => 'sec-hibernated',
    resolveCommerceFn: async () => ({
      commerceId: 'otro-comercio',
      isAlias: false,
      data: {
        catalog: { provider: 'ecometri' },
        ecometri: {
          enabled: true,
          storeId: 'uuid',
          storeBaseUrl: 'https://tienda.ecometri.shop/123',
          allowedImageHost: 'd1b50uin55dq3m.cloudfront.net',
        },
      },
    }),
    semanticStoreFactory: forbiddenStoreFactory,
    fetchFn: forbiddenFetch,
  });
  const surtioRes = await surtioSync({
    authorizationHeader: 'Bearer sec-hibernated',
    commerce: 'otro-comercio',
  });
  assert.equal(surtioRes.status, 200);
  assert.deepEqual(surtioRes.body, { skipped: 'provider-inactive' });

  // Verify vercel.json cron points exclusively to /api/surtio-sync?commerce=bodega-mayorista-monteria
  const vercelJson = JSON.parse(
    readFileSync(join(FRONTEND_DIR, 'vercel.json'), 'utf8')
  ) as { crons: Array<{ path: string; schedule: string }> };
  assert.equal(vercelJson.crons.length, 1);
  assert.equal(
    vercelJson.crons[0].path,
    '/api/surtio-sync?commerce=bodega-mayorista-monteria'
  );
  assert.equal(vercelJson.crons[0].schedule, '0 8 * * *');
});
