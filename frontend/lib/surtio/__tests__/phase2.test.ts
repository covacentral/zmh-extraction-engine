import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { formatCop } from '../../ecometri/normalize';
import {
  createSurtioLiveStore,
  fetchSurtioCatalog,
  fetchSurtioImage,
  SURTIO_MAX_PAGES,
  SURTIO_VISION_ACCEPT_HEADER,
} from '../liveCatalog';
import { parseSurtioFeedPage } from '../parseFeed';
import { createSurtioProductHandler } from '../productHandler';
import {
  createSurtioSearchHandler,
  SURTIO_MAX_QUERY_CHARS,
} from '../searchHandler';

const BASE_URL = 'https://bodegamayorista.surtio.app';
const FRONTEND_DIR = join(__dirname, '..', '..', '..');
const FIXTURES_DIR = join(__dirname, 'fixtures');

function buildSyntheticFeedHtml(
  items: Array<{
    handle: string;
    title: string;
    sku: string;
    detalCents?: number;
    wholesaleCents?: number;
    minQty?: number;
    unpriced?: boolean;
  }>,
  includeCover: boolean = false
): string {
  const cover = includeCover
    ? `<div class="zzp__card" data-zzp-card data-handle="all" data-title="Portada" data-url="${BASE_URL}/catalogos/all"></div>`
    : '';
  const cards = items
    .map((it, idx) => {
      const uuid = `00000000-0000-4000-8000-${String(idx + 1).padStart(12, '0')}`;
      return `<div class="zzp__card" data-zzp-card data-handle="${it.handle}" data-title="${it.title}" data-ref="${it.sku}" data-unit="${it.wholesaleCents ?? 0}" data-min="${it.minQty ?? 3}" data-unit-detal="${it.detalCents ?? 0}" data-min-detal="1" data-unpriced="${it.unpriced ? 'true' : 'false'}" data-url="${BASE_URL}/productos/${it.handle}">
        <img src="//bodegamayorista.surtio.app/i/${uuid}?w=720" />
      </div>`;
    })
    .join('\n');
  return `<!doctype html><html><body>${cover}${cards}</body></html>`;
}

test('fetchSurtioCatalog downloads 11 pages + stops on empty page 12, and enforces hard 40-page ceiling', async () => {
  const requestedPages: number[] = [];
  const mockFetch: typeof fetch = async (input, init) => {
    assert.equal(init?.redirect, 'error');
    const url = new URL(String(input));
    const p = Number(url.searchParams.get('page'));
    requestedPages.push(p);

    if (p >= 1 && p <= 10) {
      const batch = Array.from({ length: 48 }, (_, i) => {
        const n = (p - 1) * 48 + i + 1;
        return {
          handle: `producto-lote-${n}`,
          title: `Producto Mayorista ${n}`,
          sku: String(800000 + n),
          detalCents: 5000000,
          wholesaleCents: 4000000,
          minQty: 3,
        };
      });
      return new Response(buildSyntheticFeedHtml(batch, p === 1), { status: 200 });
    }
    if (p === 11) {
      const batch = Array.from({ length: 32 }, (_, i) => {
        const n = 480 + i + 1;
        return {
          handle: `producto-lote-${n}`,
          title: `Producto Mayorista ${n}`,
          sku: String(800000 + n),
          detalCents: 5000000,
          wholesaleCents: 4000000,
          minQty: 3,
        };
      });
      return new Response(buildSyntheticFeedHtml(batch, false), { status: 200 });
    }
    return new Response('<!doctype html><html><body></body></html>', { status: 200 });
  };

  const catalog = await fetchSurtioCatalog({
    baseUrl: BASE_URL,
    fetchFn: mockFetch,
  });

  assert.equal(catalog.length, 512);
  assert.ok(requestedPages.includes(12));
  assert.equal(
    requestedPages.some((p) => p > 18),
    false,
    'Bounded worker pool must stop promptly once empty page 12 is observed'
  );

  // Hard cap of 40 pages when upstream never returns an empty page
  let infiniteCalls = 0;
  const capped = await fetchSurtioCatalog({
    baseUrl: BASE_URL,
    fetchFn: async (input) => {
      infiniteCalls += 1;
      const p = Number(new URL(String(input)).searchParams.get('page'));
      return new Response(
        buildSyntheticFeedHtml([
          {
            handle: `inf-item-${p}`,
            title: `Item ${p}`,
            sku: String(900000 + p),
            detalCents: 1000000,
          },
        ]),
        { status: 200 }
      );
    },
  });
  assert.equal(infiniteCalls, SURTIO_MAX_PAGES);
  assert.equal(capped.length, SURTIO_MAX_PAGES);
});

test('createSurtioLiveStore single-flight: 20 concurrent stampede requests trigger 1 download round', async () => {
  let pageFetches = 0;
  let page1Fetches = 0;
  const mockFetch: typeof fetch = async (input) => {
    const p = Number(new URL(String(input)).searchParams.get('page'));
    pageFetches += 1;
    if (p === 1) page1Fetches += 1;
    await new Promise((r) => setTimeout(r, 15));
    if (p === 1) {
      return new Response(
        buildSyntheticFeedHtml([
          {
            handle: 'bateria-vizzon-801545',
            title: 'Bateria Portatil Vizzon',
            sku: '801545',
            detalCents: 5000000,
            wholesaleCents: 4000000,
            minQty: 3,
          },
        ]),
        { status: 200 }
      );
    }
    return new Response('<html></html>', { status: 200 });
  };

  const store = createSurtioLiveStore({ fetchFn: mockFetch, concurrency: 2 });
  const results = await Promise.all(
    Array.from({ length: 20 }, () => store.getOrFetch('bmm', BASE_URL))
  );

  for (const res of results) {
    assert.equal(res.length, 1);
    assert.equal(res[0].sku, '801545');
  }
  // Single-flight: page 1 is fetched exactly ONCE across all 20 concurrent callers (<= 3 total probes vs 40+ without single-flight)
  assert.equal(page1Fetches, 1);
  assert.ok(pageFetches <= 3, `Expected <= 3 fetches in 1 round, got ${pageFetches}`);
});

test('fetchSurtioImage negotiates JPEG/PNG Accept header and rejects image/avif (D8)', async () => {
  const validKey = 'a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d';
  let observedAccept = '';

  const jpegImg = await fetchSurtioImage(validKey, 600, BASE_URL, {
    meta: { ecometriId: 'prod-1', sku: '801545', rawTitle: 'Power Bank' },
    fetchFn: async (_input, init) => {
      observedAccept = String((init?.headers as Record<string, string>)?.Accept || '');
      return new Response(Uint8Array.from([0xff, 0xd8, 0xff, 0xd9]), {
        status: 200,
        headers: { 'content-type': 'image/jpeg' },
      });
    },
  });

  assert.equal(observedAccept, SURTIO_VISION_ACCEPT_HEADER);
  assert.ok(jpegImg);
  assert.equal(jpegImg.mimeType, 'image/jpeg');

  const avifImg = await fetchSurtioImage(validKey, 600, BASE_URL, {
    fetchFn: async () =>
      new Response(Uint8Array.from([0x00, 0x00, 0x00, 0x1c]), {
        status: 200,
        headers: { 'content-type': 'image/avif' },
      }),
  });
  assert.equal(avifImg, null);
});

test('parseSurtioFeedPage does not confuse wholesale-only price (data-min>=2, missing data-unit-detal) with 1-unit detal', () => {
  const html = buildSyntheticFeedHtml([
    {
      handle: 'solo-mayorista-item',
      title: 'Lote Solo Mayorista',
      sku: '777111',
      detalCents: 0,
      wholesaleCents: 4000000,
      minQty: 6,
    },
  ]);
  const { items } = parseSurtioFeedPage(html, BASE_URL);
  assert.equal(items.length, 1);
  assert.equal(items[0].priceCop, null);
  assert.equal(formatCop(items[0].priceCop), 'Consultar precio');
  assert.equal(items[0].wholesalePrice, 40000);
  assert.equal(items[0].wholesaleMin, 6);
  assert.equal(items[0].inStock, true);
});

test('surtio-search: exact SKU 801460 first, page/limit=5/inStock-first contract, 128-char query truncated to 80, and zero Firestore reads when semanticIndexEnabled=false', async () => {
  const feedItems = [
    {
      handle: 'cable-801460-accesorio',
      title: 'Cable Auxiliar Serie 8014600',
      sku: '8014600',
      detalCents: 1200000,
      wholesaleCents: 900000,
      minQty: 3,
    },
    {
      handle: 'parlante-exacto-801460',
      title: 'Parlante Karaoke Bluetooth',
      sku: '801460',
      detalCents: 8000000,
      wholesaleCents: 7000000,
      minQty: 3,
    },
    ...Array.from({ length: 6 }, (_, idx) => ({
      handle: `parlante-extra-${idx + 1}`,
      title: `Parlante Bluetooth Modelo ${idx + 1}`,
      sku: String(500100 + idx),
      detalCents: idx === 0 ? 0 : 4500000,
      wholesaleCents: idx === 0 ? 0 : 3800000,
      minQty: 3,
      unpriced: idx === 0, // unpriced -> inStock=false -> sorted AFTER all inStock=true items!
    })),
  ];

  const liveStore = createSurtioLiveStore({
    concurrency: 1,
    fetchFn: async (input) => {
      const p = Number(new URL(String(input)).searchParams.get('page'));
      if (p === 1) return new Response(buildSyntheticFeedHtml(feedItems), { status: 200 });
      return new Response('<html></html>', { status: 200 });
    },
  });

  const handler = createSurtioSearchHandler({
    resolveCommerceFn: async (id) => ({
      commerceId: id,
      isAlias: false,
      data: {
        catalog: { provider: 'surtio' },
        surtio: {
          baseUrl: BASE_URL,
          semanticIndexEnabled: false,
          visualSearchEnabled: true,
        },
      },
    }),
    liveStore,
    semanticStoreFactory: () => {
      throw new Error('FORBIDDEN_SEMANTIC_STORE_READ_WHEN_DISABLED');
    },
    bypassRateLimit: true,
  });

  // 1. Exact SKU 801460 ranks #1 ahead of prefix SKU 8014600
  const skuRes = await handler({ commerce: 'bmm', term: '801460', page: '1' });
  assert.equal(skuRes.status, 200);
  const skuBody = skuRes.body as { items: Array<{ sku: string; priceCop: number | null; wholesalePrice?: number | null }> };
  assert.equal(skuBody.items[0].sku, '801460');
  assert.equal(skuBody.items[0].priceCop, 80000);
  assert.equal(skuBody.items[0].wholesalePrice, 70000);

  // 2. Global inStock-first + limit=5 pagination across 7 matching "Parlante" items (6 inStock + 1 unpriced/out-of-stock)
  const p1 = await handler({ commerce: 'bmm', term: 'parlante', page: '1' });
  const p2 = await handler({ commerce: 'bmm', term: 'parlante', page: '2' });
  assert.equal(p1.status, 200);
  assert.equal(p2.status, 200);
  const b1 = p1.body as { items: Array<{ inStock: boolean; priceCop: number | null }>; total: number; hasMore: boolean };
  const b2 = p2.body as { items: Array<{ inStock: boolean; priceCop: number | null }>; total: number; hasMore: boolean };
  assert.equal(b1.total, 7);
  assert.equal(b1.items.length, 5);
  assert.equal(b1.hasMore, true);
  assert.equal(b1.items.every((i) => i.inStock === true), true);
  assert.equal(b2.items.length, 2);
  assert.equal(b2.hasMore, false);
  assert.equal(b2.items[1].inStock, false);
  assert.equal(b2.items[1].priceCop, null);
});

test('surtio-search degrades to upstream /search when live feed fails and truncates 128-char query to 80 chars', async () => {
  const searchFixture = readFileSync(join(FIXTURES_DIR, 'search-results.html'), 'utf8');
  let capturedFallbackUrl = '';

  const failingFeedAndFallbackFetch: typeof fetch = async (input) => {
    const url = String(input);
    if (url.includes('/catalogos/all')) {
      return new Response('Upstream error', { status: 503 });
    }
    capturedFallbackUrl = url;
    return new Response(searchFixture, { status: 200 });
  };

  const handler = createSurtioSearchHandler({
    resolveCommerceFn: async (id) => ({
      commerceId: id,
      isAlias: false,
      data: {
        catalog: { provider: 'surtio' },
        surtio: {
          baseUrl: BASE_URL,
          semanticIndexEnabled: false,
          visualSearchEnabled: false,
        },
      },
    }),
    fetchFn: failingFeedAndFallbackFetch,
    liveStore: createSurtioLiveStore({ fetchFn: failingFeedAndFallbackFetch, concurrency: 1 }),
    bypassRateLimit: true,
  });

  const longQuery = 'bateria portatil vizzon carga rapida '.repeat(4); // > 128 chars
  assert.ok(longQuery.length > 128);

  const res = await handler({ commerce: 'bmm', term: longQuery, page: '1' });
  assert.equal(res.status, 200);
  const parsedUrl = new URL(capturedFallbackUrl);
  const qSent = parsedUrl.searchParams.get('q') || '';
  assert.ok(qSent.length <= SURTIO_MAX_QUERY_CHARS);
  const body = res.body as { items: Array<{ sku: string }> };
  assert.equal(body.items.length, 1);
  assert.equal(body.items[0].sku, '801545');
});

test('surtio-product validates handle anti-SSRF and extracts JSON-LD detal + mayorista; UI strips surtio.baseUrl', async () => {
  const detailFixture = readFileSync(join(FIXTURES_DIR, 'product-detail.html'), 'utf8');
  const productHandler = createSurtioProductHandler({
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
    fetchFn: async (_input, init) => {
      assert.equal(init?.redirect, 'error');
      return new Response(detailFixture, { status: 200 });
    },
    bypassRateLimit: true,
  });

  assert.equal((await productHandler({ commerce: 'bmm', slug: 'all' })).status, 400);
  assert.equal((await productHandler({ commerce: 'bmm', slug: '../etc/passwd' })).status, 400);

  const okRes = await productHandler({
    commerce: 'bmm',
    slug: 'bateria-portatil-vizzon-801545',
  });
  assert.equal(okRes.status, 200);
  assert.deepEqual(okRes.body, {
    sku: '801545',
    inStock: true,
    description:
      'Batería portátil de carga rápida con cables integrados USB-C y Lightning. Ideal para viajes y uso diario.',
    priceCop: 50000,
    wholesalePrice: 40000,
    wholesaleMin: 3,
  });

  // Verify page.tsx strips raw `surtio` (so `baseUrl` never leaks to client props) and wholesale row exists ONLY in ProductQuickView
  const pageSrc = readFileSync(join(FRONTEND_DIR, 'app', '[comercio]', 'page.tsx'), 'utf8');
  const quickViewSrc = readFileSync(
    join(FRONTEND_DIR, 'app', '[comercio]', 'ProductQuickView.tsx'),
    'utf8'
  );
  const resultsSrc = readFileSync(
    join(FRONTEND_DIR, 'app', '[comercio]', 'EcometriResults.tsx'),
    'utf8'
  );
  const visualPanelSrc = readFileSync(
    join(FRONTEND_DIR, 'app', '[comercio]', 'VisualSearchPanel.tsx'),
    'utf8'
  );

  assert.match(pageSrc, /catalog:\s*toClientCatalogConfig\(data\)/);
  assert.match(pageSrc, /surtio:\s*undefined/);
  assert.match(quickViewSrc, /Al por mayor/);
  assert.equal(/wholesalePrice|Al por mayor/i.test(resultsSrc), false);
  assert.equal(/wholesalePrice|Al por mayor/i.test(visualPanelSrc), false);
});
