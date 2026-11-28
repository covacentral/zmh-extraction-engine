import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import type { GeminiClient } from '../../ecometri/geminiClient';
import { createRateLimiter } from '../../ecometri/semantic/enrichBatch';
import {
  FirestoreSemanticStore,
  type FirestoreDbLike,
  type FirestoreDocRefLike,
  type FirestoreDocSnapLike,
} from '../../ecometri/semantic/firestoreStore';
import { createSemanticIndexLoader } from '../../ecometri/semantic/loadIndex';
import { parseEnrichment } from '../../ecometri/semantic/parseEnrichment';
import { InMemorySemanticStore } from '../../ecometri/semantic/shards';
import type { LiveProduct } from '../../ecometri/semantic/types';
import { createSurtioLiveStore } from '../liveCatalog';
import {
  createSurtioSearchHandler,
  SURTIO_SEMANTIC_COLLECTION,
} from '../searchHandler';
import { createSurtioVisualSearchHandler } from '../visualSearchHandler';
import {
  getSurtioCheckpointFilePath,
  readSurtioCheckpoint,
  runSurtioBackfillWithCheckpoint,
} from '../../../scripts/enrich-surtio-catalog';

const BASE_URL = 'https://bodegamayorista.surtio.app';
const VALID_JPEG_BASE64 = Buffer.from([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0xff, 0xd9,
]).toString('base64');

function createGuardedFirestoreMock(): {
  db: FirestoreDbLike;
  surtioDocs: Map<string, Record<string, unknown>>;
} {
  const surtioDocs = new Map<string, Record<string, unknown>>();

  const makeRef = (docId: string): FirestoreDocRefLike => ({
    async get(): Promise<FirestoreDocSnapLike> {
      const val = surtioDocs.get(docId);
      return {
        exists: val !== undefined,
        data: () => (val ? { ...val } : undefined),
      };
    },
    async set(data: unknown) {
      surtioDocs.set(docId, JSON.parse(JSON.stringify(data)));
    },
    async delete() {
      surtioDocs.delete(docId);
    },
  });

  const db: FirestoreDbLike = {
    collection(rootPath: string) {
      assert.equal(rootPath, 'comercios');
      return {
        doc(_commerceId: string) {
          return {
            collection(sub: string) {
              if (sub === 'semantic_index') {
                throw new Error('FORBIDDEN_ECOMETRI_SEMANTIC_INDEX_TOUCHED');
              }
              assert.equal(sub, SURTIO_SEMANTIC_COLLECTION);
              return {
                doc(docId: string) {
                  return makeRef(docId);
                },
              };
            },
          };
        },
      };
    },
    async runTransaction(updateFn) {
      return updateFn({
        async get(ref) {
          return ref.get();
        },
        set(ref, data, options) {
          if (options?.merge) {
            void ref.get().then((snap) => {
              const merged = { ...(snap.data() || {}), ...(data as Record<string, unknown>) };
              void ref.set(merged);
            });
          } else {
            void ref.set(data);
          }
        },
      });
    },
  };

  return { db, surtioDocs };
}

function makeLiveProduct(idx: number, overrides?: Partial<LiveProduct>): LiveProduct {
  const uuid = `10000000-2000-4000-8000-${String(idx).padStart(12, '0')}`;
  const handle = `producto-surtio-${idx}`;
  return {
    id: handle,
    ecometriId: handle,
    slug: handle,
    title: `Bateria Portatil Modelo ${idx}`,
    sku: String(801500 + idx),
    priceCop: 50000,
    wholesalePrice: 40000,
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

test('D9 namespace isolation: FirestoreSemanticStore with semantic_index_surtio NEVER reads, writes, or deletes Ecometri semantic_index', async () => {
  const { db, surtioDocs } = createGuardedFirestoreMock();
  const store = new FirestoreSemanticStore('bmm', db, SURTIO_SEMANTIC_COLLECTION);

  const live = [makeLiveProduct(1)];
  const mockGemini: GeminiClient = {
    async analyze() {
      throw new Error('unused');
    },
    async rerank() {
      throw new Error('unused');
    },
    async enrichCatalogBatch(items) {
      return [
        {
          id: items[0].id,
          displayTitle: 'Bateria Portatil Vizzon VN19 5000mAh',
          article: 'bateria portatil',
          brand: 'Vizzon',
          ocrBoxText: 'VIZZON POWER BANK MODEL VN19 5000mAh',
          modelRef: 'VN19',
          colors: ['negro'],
          keywords: ['powerbank', 'cargador portatil'],
          visualSummary: 'Bateria portatil compacta con puertos de carga rapida para uso diario.',
        },
      ];
    },
  };

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'surtio-ns-'));
  try {
    const ckPath = getSurtioCheckpointFilePath('bmm', tmpDir);
    const summary = await runSurtioBackfillWithCheckpoint({
      baseUrl: BASE_URL,
      liveProducts: live,
      store,
      checkpointPath: ckPath,
      dryRun: false,
      geminiClient: mockGemini,
      limiter: createRateLimiter(6000),
      sleep: async () => {},
      fetchFn: async () =>
        new Response(Uint8Array.from([0xff, 0xd8, 0xff, 0xd9]), {
          status: 200,
          headers: { 'content-type': 'image/jpeg' },
        }),
    });

    assert.equal(summary.gen, 1);
    assert.equal(summary.processed, 1);
    assert.ok(surtioDocs.has('meta'));
    assert.ok(surtioDocs.has('gen_1_shard_0'));

    // Also verify runtime search joins `semantic_index_surtio` (finding box modelRef "VN19"!) without ever touching `semantic_index`
    const loader = createSemanticIndexLoader();
    const liveStore = createSurtioLiveStore({
      concurrency: 1,
      fetchFn: async (input) => {
        const p = Number(new URL(String(input)).searchParams.get('page'));
        if (p === 1) {
          return new Response(
            `<div class="zzp__card" data-zzp-card data-handle="producto-surtio-1" data-title="Bateria Portatil Modelo 1" data-ref="801501" data-unit="4000000" data-min="3" data-unit-detal="5000000" data-url="${BASE_URL}/productos/producto-surtio-1"><img src="${BASE_URL}/i/10000000-2000-4000-8000-000000000001?w=720" /></div>`,
            { status: 200 }
          );
        }
        return new Response('<html></html>', { status: 200 });
      },
    });

    const searchHandler = createSurtioSearchHandler({
      resolveCommerceFn: async (id) => ({
        commerceId: id,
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
      liveStore,
      semanticStoreFactory: (id) => new FirestoreSemanticStore(id, db, SURTIO_SEMANTIC_COLLECTION),
      loadSemanticIndexFn: loader.load,
      bypassRateLimit: true,
    });

    const vn19Res = await searchHandler({ commerce: 'bmm', term: 'VN19', page: '1' });
    assert.equal(vn19Res.status, 200);
    const body = vn19Res.body as { items: Array<{ sku: string; displayTitle?: string; attributes?: { modelRef: string | null } }> };
    assert.equal(body.items.length, 1);
    assert.equal(body.items[0].sku, '801501');
    assert.equal(body.items[0].displayTitle, 'Bateria Portatil Vizzon VN19 5000mAh');
    assert.equal(body.items[0].attributes?.modelRef, 'VN19');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('resumable Surtio backfill checkpoint: resumes after interruption without repeating completed batches', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'surtio-ck-'));
  const ckPath = getSurtioCheckpointFilePath('bmm', tmpDir);
  const baseStore = new InMemorySemanticStore();
  let crashBeforeFirestoreFlip = true;
  const crashingStore: InMemorySemanticStore = Object.assign(
    Object.create(Object.getPrototypeOf(baseStore)),
    baseStore,
    {
      async readMeta() {
        return baseStore.readMeta();
      },
      async readShards(gen: number, count: number) {
        return baseStore.readShards(gen, count);
      },
      async writeGeneration(
        nextGen: number,
        shards: Parameters<InMemorySemanticStore['writeGeneration']>[1],
        meta: Parameters<InMemorySemanticStore['writeGeneration']>[2]
      ) {
        if (crashBeforeFirestoreFlip) {
          throw new Error('SIMULATED_PROCESS_INTERRUPT_BEFORE_FLIP');
        }
        return baseStore.writeGeneration(nextGen, shards, meta);
      },
    }
  );

  const liveAll = Array.from({ length: 8 }, (_, idx) => makeLiveProduct(idx + 1));
  const enrichedBatchIds: string[][] = [];

  const mockGemini: GeminiClient = {
    async analyze() {
      throw new Error('unused');
    },
    async rerank() {
      throw new Error('unused');
    },
    async enrichCatalogBatch(items) {
      enrichedBatchIds.push(items.map((x) => x.id));
      return items.map((x) => ({
        id: x.id,
        displayTitle: x.rawTitle,
        article: 'bateria portatil',
        brand: null,
        ocrBoxText: '',
        modelRef: null,
        colors: [],
        keywords: ['bateria'],
        visualSummary: 'Bateria portatil compacta para recarga movil diaria.',
      }));
    },
  };

  const mockImageFetch: typeof fetch = async () =>
    new Response(Uint8Array.from([0xff, 0xd8, 0xff, 0xd9]), {
      status: 200,
      headers: { 'content-type': 'image/jpeg' },
    });

  try {
    // Run 1: processes first 6 items, writes disk checkpoint, then crashes before Firestore meta flip
    await assert.rejects(
      () =>
        runSurtioBackfillWithCheckpoint({
          baseUrl: BASE_URL,
          liveProducts: liveAll.slice(0, 6),
          store: crashingStore,
          checkpointPath: ckPath,
          dryRun: false,
          batchSize: 6,
          geminiClient: mockGemini,
          limiter: createRateLimiter(6000),
          sleep: async () => {},
          fetchFn: mockImageFetch,
        }),
      /SIMULATED_PROCESS_INTERRUPT_BEFORE_FLIP/
    );

    const savedAfterCrash = readSurtioCheckpoint(ckPath);
    assert.equal(savedAfterCrash.length, 6);
    assert.equal(await baseStore.readMeta(), null);

    // Run 2: resumes across all 8 live items -> ONLY the remaining 2 items are sent to Gemini!
    crashBeforeFirestoreFlip = false;
    enrichedBatchIds.length = 0;

    const summary2 = await runSurtioBackfillWithCheckpoint({
      baseUrl: BASE_URL,
      liveProducts: liveAll,
      store: crashingStore,
      checkpointPath: ckPath,
      dryRun: false,
      batchSize: 6,
      geminiClient: mockGemini,
      limiter: createRateLimiter(6000),
      sleep: async () => {},
      fetchFn: mockImageFetch,
    });

    assert.equal(enrichedBatchIds.length, 1);
    assert.equal(enrichedBatchIds[0].length, 2);
    assert.equal(summary2.backlog, 0);
    assert.equal(summary2.gen, 1);
    assert.equal(fs.existsSync(ckPath), false, 'Completed backfill cleans up checkpoint file');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('D8 + adr-82a4991e: image/avif produces source="text-only" (0 failed), and modelRef outside ocrBoxText is rejected', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'surtio-avif-'));
  const ckPath = getSurtioCheckpointFilePath('bmm', tmpDir);
  const store = new InMemorySemanticStore();
  const avifProd = makeLiveProduct(99, { title: 'Mouse Optico Recargable' });

  let geminiCalls = 0;
  const mockGemini: GeminiClient = {
    async analyze() {
      throw new Error('unused');
    },
    async rerank() {
      throw new Error('unused');
    },
    async enrichCatalogBatch() {
      geminiCalls += 1;
      return '[]';
    },
  };

  try {
    const summary = await runSurtioBackfillWithCheckpoint({
      baseUrl: BASE_URL,
      liveProducts: [avifProd],
      store,
      checkpointPath: ckPath,
      dryRun: false,
      geminiClient: mockGemini,
      limiter: createRateLimiter(6000),
      sleep: async () => {},
      fetchFn: async () =>
        new Response(Uint8Array.from([0x00, 0x00, 0x00, 0x1c]), {
          status: 200,
          headers: { 'content-type': 'image/avif' },
        }),
    });

    assert.equal(geminiCalls, 0);
    assert.equal(summary.failed, 0);
    assert.equal(summary.processed, 1);
    const shards = await store.readShards(1, 1);
    assert.equal(shards[0].items[0].source, 'text-only');
    assert.equal(shards[0].items[0].status, 'ok');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  // Verify adr-82a4991e: modelRef not present in ocrBoxText or rawTitle is stripped to null
  const parsedUnbacked = parseEnrichment(
    {
      id: 'producto-surtio-1',
      displayTitle: 'Bateria Portatil Vizzon',
      article: 'bateria portatil',
      brand: 'Vizzon',
      ocrBoxText: 'VIZZON POWER BANK 5000mAh',
      modelRef: 'VN99',
      colors: ['negro'],
      keywords: ['powerbank'],
      visualSummary: 'Bateria portatil compacta con carga rapida USB.',
    },
    {
      ecometriId: 'producto-surtio-1',
      sku: '801545',
      rawTitle: 'Bateria Portatil Vizzon',
      imageKey: '10000000-2000-4000-8000-000000000001',
      promptVersion: 'v3.0',
      nowIso: new Date().toISOString(),
    }
  );
  assert.ok(parsedUnbacked);
  assert.equal(parsedUnbacked.modelRef, null);
});

test('surtio-visual-search: enforces opt-in 404, degrades cleanly when semantic_index_surtio is absent, negotiates w=160 JPEG, and preserves quota & server order', async () => {
  const { db } = createGuardedFirestoreMock();
  const liveItemsHtml = `<div class="zzp__card" data-zzp-card data-handle="mouse-gamer-201389" data-title="Mouse Inalambrico Gamer RGB" data-ref="201389" data-unit="2000000" data-min="3" data-unit-detal="2400000" data-url="${BASE_URL}/productos/mouse-gamer-201389"><img src="${BASE_URL}/i/22222222-3333-4444-8555-666666666666?w=720" /></div>
  <div class="zzp__card" data-zzp-card data-handle="teclado-usb-201400" data-title="Teclado USB Oficina" data-ref="201400" data-unit="2500000" data-min="3" data-unit-detal="3000000" data-url="${BASE_URL}/productos/teclado-usb-201400"><img src="${BASE_URL}/i/33333333-4444-4555-8666-777777777777?w=720" /></div>`;

  const observedThumbUrls: string[] = [];
  const mockFetch: typeof fetch = async (input) => {
    const url = String(input);
    if (url.includes('/catalogos/all')) {
      const p = Number(new URL(url).searchParams.get('page'));
      return new Response(p === 1 ? liveItemsHtml : '<html></html>', { status: 200 });
    }
    if (url.includes('/i/')) {
      observedThumbUrls.push(url);
      return new Response(Uint8Array.from([0xff, 0xd8, 0xff, 0xd9]), {
        status: 200,
        headers: { 'content-type': 'image/jpeg' },
      });
    }
    throw new Error(`UNEXPECTED_URL_${url}`);
  };

  const mockGemini: GeminiClient = {
    async analyze() {
      return {
        label: 'Mouse inalambrico',
        exactTerms: ['mouse inalambrico', 'mouse gamer'],
        functionalTerms: ['raton optico'],
        broadRoots: ['mouse'],
      };
    },
    async rerank(_userImg, candidates) {
      assert.ok(candidates.length >= 1);
      return {
        exactIds: ['mouse-gamer-201389'],
        similarIds: ['teclado-usb-201400'],
      };
    },
    async enrichCatalogBatch() {
      return '[]';
    },
  };

  // 1. Opt-in 404 when provider is ecometri (zero Gemini/network calls)
  const disabledHandler = createSurtioVisualSearchHandler({
    resolveCommerceFn: async (id) => ({
      commerceId: id,
      isAlias: false,
      data: { catalog: { provider: 'ecometri' }, ecometri: { enabled: true } },
    }),
    geminiClient: {
      async analyze() {
        throw new Error('FORBIDDEN');
      },
      async rerank() {
        throw new Error('FORBIDDEN');
      },
      async enrichCatalogBatch() {
        throw new Error('FORBIDDEN');
      },
    },
    fetchFn: async () => {
      throw new Error('FORBIDDEN');
    },
  });
  const res404 = await disabledHandler({
    rawBody: { commerceId: 'bmm', imageBase64: VALID_JPEG_BASE64, mimeType: 'image/jpeg' },
    clientIp: '10.0.0.1',
  });
  assert.equal(res404.status, 404);
  assert.ok('quota' in res404.body);

  // 2. Active Surtio visual search with ABSENT semantic_index_surtio degrades cleanly via live catalog + Stage 2 w=160 thumbs
  const activeHandler = createSurtioVisualSearchHandler({
    resolveCommerceFn: async (id) => ({
      commerceId: id,
      isAlias: false,
      data: {
        catalog: { provider: 'surtio' },
        surtio: {
          baseUrl: BASE_URL,
          semanticIndexEnabled: true, // enabled, yet meta doc does not exist -> degrades cleanly!
          visualSearchEnabled: true,
        },
      },
    }),
    geminiClient: mockGemini,
    fetchFn: mockFetch,
    liveStore: createSurtioLiveStore({ fetchFn: mockFetch, concurrency: 1 }),
    semanticStoreFactory: (id) => new FirestoreSemanticStore(id, db, SURTIO_SEMANTIC_COLLECTION),
  });

  const res200 = await activeHandler({
    rawBody: { commerceId: 'bmm', imageBase64: VALID_JPEG_BASE64, mimeType: 'image/jpeg' },
    clientIp: '10.0.0.2',
    deviceId: 'device-abc12345',
  });
  assert.equal(res200.status, 200);
  const body = res200.body as {
    items: Array<{ id: string; matchType?: string; priceCop: number | null; wholesalePrice?: number | null }>;
    quota: { remaining: number; limit: number };
  };
  assert.equal(body.items[0].id, 'mouse-gamer-201389');
  assert.equal(body.items[0].matchType, 'exact');
  assert.equal(body.items[0].priceCop, 24000);
  assert.equal(body.items[0].wholesalePrice, 20000);
  assert.equal(body.items[1].id, 'teclado-usb-201400');
  assert.equal(body.items[1].matchType, 'similar');
  assert.equal(body.quota.remaining, body.quota.limit - 1);
  assert.ok(observedThumbUrls.some((u) => u.includes('?w=160')));
});
