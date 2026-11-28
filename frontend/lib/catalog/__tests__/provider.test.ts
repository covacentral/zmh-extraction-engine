import assert from 'node:assert/strict';
import test from 'node:test';
import { createEcometriCatalogProvider } from '../ecometriAdapter';
import {
  guardEcometriCommerceResolver,
  resolveCatalogProvider,
  toClientCatalogConfig,
} from '../resolve';
import type { CommerceDoc } from '../types';
import { createEcometriProductHandler } from '../../ecometri/productDetail';
import { createEcometriSearchHandler } from '../../ecometri/searchHandler';
import { createVisualSearchHandler } from '../../ecometri/visualSearchHandler';
import type { GeminiClient } from '../../ecometri/geminiClient';

const VALID_JPEG_BASE64 = Buffer.from([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0xff, 0xd9,
]).toString('base64');

test('resolveCatalogProvider derives provider retrocompatibly and enforces explicit provider config', () => {
  // Legacy doc without `catalog` field -> active when ecometri.enabled === true
  const legacyActive: CommerceDoc = {
    ecometri: {
      enabled: true,
      storeId: 'store-uuid-123',
      storeBaseUrl: 'https://tienda.ecometri.app/57300',
      allowedImageHost: 'd1b50uin55dq3m.cloudfront.net',
    },
  };
  assert.equal(resolveCatalogProvider(legacyActive), 'ecometri');

  // Legacy doc disabled
  assert.equal(resolveCatalogProvider({ ecometri: { enabled: false } }), null);
  assert.equal(resolveCatalogProvider({}), null);
  assert.equal(resolveCatalogProvider(null), null);

  // Explicit Surtio provider (even if legacy ecometri block remains in doc)
  const surtioDoc: CommerceDoc = {
    catalog: { provider: 'surtio' },
    ecometri: { enabled: false, storeId: 'store-uuid-123' },
    surtio: {
      baseUrl: 'https://bodegamayorista.surtio.app/',
      semanticIndexEnabled: true,
      visualSearchEnabled: true,
    },
  };
  assert.equal(resolveCatalogProvider(surtioDoc), 'surtio');

  // Rejects Surtio if baseUrl is non-whitelisted
  assert.equal(
    resolveCatalogProvider({
      catalog: { provider: 'surtio' },
      surtio: {
        baseUrl: 'https://evil.example.com',
        semanticIndexEnabled: true,
        visualSearchEnabled: true,
      },
    }),
    null
  );

  // Explicit null hibernates everything even if ecometri.enabled was true
  assert.equal(
    resolveCatalogProvider({
      catalog: { provider: null },
      ecometri: { enabled: true },
    }),
    null
  );
});

test('toClientCatalogConfig never exposes baseUrl, storeId, storeBaseUrl, or allowedImageHost', () => {
  const surtioClient = toClientCatalogConfig({
    catalog: { provider: 'surtio' },
    ecometri: {
      enabled: false,
      storeId: 'secret-store-uuid',
      storeBaseUrl: 'https://tienda.ecometri.app/57300',
      allowedImageHost: 'd1b50uin55dq3m.cloudfront.net',
    },
    surtio: {
      baseUrl: 'https://bodegamayorista.surtio.app',
      semanticIndexEnabled: true,
      visualSearchEnabled: true,
    },
  });

  assert.deepEqual(surtioClient, {
    provider: 'surtio',
    visualSearchEnabled: true,
  });
  assert.equal('baseUrl' in (surtioClient as Record<string, unknown>), false);
  assert.equal('storeId' in (surtioClient as Record<string, unknown>), false);
  assert.equal(JSON.stringify(surtioClient).includes('surtio.app'), false);
  assert.equal(JSON.stringify(surtioClient).includes('secret-store-uuid'), false);

  const ecometriClient = toClientCatalogConfig({
    ecometri: {
      enabled: true,
      storeId: 'secret-store-uuid',
      storeBaseUrl: 'https://tienda.ecometri.app/57300',
      allowedImageHost: 'd1b50uin55dq3m.cloudfront.net',
      visualSearchEnabled: false,
    },
  });
  assert.deepEqual(ecometriClient, {
    provider: 'ecometri',
    visualSearchEnabled: false,
  });
});

test('D2 hard rule: /api/ecometri-* handlers return 404 with ZERO Gemini, network, or Firestore calls when provider is surtio', async () => {
  const rawResolver = async (slug: string) => ({
    commerceId: slug,
    isAlias: false,
    data: {
      businessName: 'Bodega Mayorista',
      catalog: { provider: 'surtio' as const },
      // Even if ecometri.enabled were accidentally left true, catalog.provider='surtio' wins!
      ecometri: {
        enabled: true,
        storeId: 'legacy-store-id',
        storeBaseUrl: 'https://bodegamayoristamonteria.ecometri.app/57300',
        allowedImageHost: 'd1b50uin55dq3m.cloudfront.net',
        semanticIndexEnabled: true,
        visualSearchEnabled: true,
      },
      surtio: {
        baseUrl: 'https://bodegamayorista.surtio.app',
        semanticIndexEnabled: true,
        visualSearchEnabled: true,
      },
    },
  });

  const guardedResolve = guardEcometriCommerceResolver(rawResolver);

  const forbiddenFetch: typeof fetch = async () => {
    throw new Error('FORBIDDEN_NETWORK_CALL');
  };

  const forbiddenSemanticFactory = () => {
    throw new Error('FORBIDDEN_FIRESTORE_SEMANTIC_ACCESS');
  };

  const forbiddenGemini: GeminiClient = {
    async analyze() {
      throw new Error('FORBIDDEN_GEMINI_ANALYZE');
    },
    async rerank() {
      throw new Error('FORBIDDEN_GEMINI_RERANK');
    },
    async enrichCatalogBatch() {
      throw new Error('FORBIDDEN_GEMINI_ENRICH');
    },
  };

  const searchHandler = createEcometriSearchHandler({
    resolveCommerceFn: guardedResolve,
    fetchFn: forbiddenFetch,
    semanticStoreFactory: forbiddenSemanticFactory,
    bypassRateLimit: true,
  });
  const searchRes = await searchHandler({
    commerce: 'bodega-mayorista-monteria',
    term: '801545',
    page: '1',
  });
  assert.equal(searchRes.status, 404);

  const productHandler = createEcometriProductHandler({
    resolveCommerceFn: guardedResolve,
    fetchFn: forbiddenFetch,
    bypassRateLimit: true,
  });
  const productRes = await productHandler({
    commerce: 'bodega-mayorista-monteria',
    slug: 'bateria-portatil-vizzon',
  });
  assert.equal(productRes.status, 404);

  const visualHandler = createVisualSearchHandler({
    resolveCommerceFn: guardedResolve,
    geminiClient: forbiddenGemini,
    fetchFn: forbiddenFetch,
    semanticStoreFactory: forbiddenSemanticFactory,
  });
  const visualRes = await visualHandler({
    rawBody: {
      commerceId: 'bodega-mayorista-monteria',
      imageBase64: VALID_JPEG_BASE64,
      mimeType: 'image/jpeg',
    },
    clientIp: '127.0.0.1',
  });
  assert.equal(visualRes.status, 404);
});

test('createEcometriCatalogProvider wraps existing Ecometri primitives without regression', async () => {
  const provider = createEcometriCatalogProvider(
    {
      enabled: true,
      storeId: 'store-1',
      storeBaseUrl: 'https://tienda.ecometri.app/57300',
      allowedImageHost: 'd1b50uin55dq3m.cloudfront.net',
    },
    {
      async getOrFetch() {
        return [
          {
            id: 'prod-1',
            slug: 'cable-usb',
            title: 'Cable USB',
            sku: '100200',
            priceCop: 15000,
            inStock: true,
            imageUrl: 'https://d1b50uin55dq3m.cloudfront.net/fit-in/600x600/abc-123.jpg',
            description: null,
            productUrl: 'https://tienda.ecometri.app/57300/cable-usb/',
          },
        ];
      },
      clear() {},
    }
  );

  assert.equal(provider.id, 'ecometri');
  assert.equal(
    provider.buildThumbUrl('abc-123.jpg', 160),
    'https://d1b50uin55dq3m.cloudfront.net/fit-in/160x160/abc-123.jpg'
  );
  const live = await provider.loadLive({ commerceId: 'bmm' });
  assert.equal(live.length, 1);
  assert.equal(live[0].ecometriId, 'prod-1');
  assert.equal(live[0].imageKey, 'abc-123.jpg');
});
