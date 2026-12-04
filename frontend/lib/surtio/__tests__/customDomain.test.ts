import assert from 'node:assert/strict';
import test from 'node:test';

import {
  assertConfiguredBaseUrl,
  isAllowedSurtioHost,
  normalizeSurtioBaseUrl,
} from '../allowedHost';
import {
  createSurtioLiveStore,
  fetchSurtioCatalog,
  fetchSurtioDetail,
  fetchSurtioImage,
} from '../liveCatalog';
import { parseSurtioFeedPage } from '../parseFeed';
import { createSurtioProductHandler } from '../productHandler';

const CUSTOM_ORIGIN = 'https://www.bodegamayoristamtr.com';
const SAMPLE_UUID = 'a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d';

function buildFeedCardHtml(opts: {
  handle: string;
  title: string;
  sku: string;
  dataUrl: string;
  imgUrl: string;
  detalCents?: number;
  mayoristaCents?: number;
  min?: number;
}): string {
  const detal = opts.detalCents ?? 4500000;
  const mayorista = opts.mayoristaCents ?? 3800000;
  const min = opts.min ?? 3;
  return `<div data-zzp-card data-handle="${opts.handle}" data-title="${opts.title}" data-ref="${opts.sku}" data-url="${opts.dataUrl}" data-unit-detal="${detal}" data-unit="${mayorista}" data-min="${min}"><img src="${opts.imgUrl}" /></div>`;
}

test('assertConfiguredBaseUrl and isAllowedSurtioHost enforce exact HTTPS origin and reject spoofing/ports/credentials', () => {
  const parsed = assertConfiguredBaseUrl('https://www.bodegamayoristamtr.com/');
  assert.equal(parsed.origin, CUSTOM_ORIGIN);
  assert.equal(normalizeSurtioBaseUrl('https://www.bodegamayoristamtr.com/'), CUSTOM_ORIGIN);

  const rejectedConfigs = [
    'http://www.bodegamayoristamtr.com',
    'https://www.bodegamayoristamtr.com:8443',
    'https://www.bodegamayoristamtr.com:443',
    'https://user:pass@www.bodegamayoristamtr.com',
    'https://www.bodegamayoristamtr.com@evil.tld',
    'https://www.bodegamayoristamtr.com.evil.tld',
    'https://www.bodegamayoristamtr.com/productos',
    'https://www.bodegamayoristamtr.com?x=1',
    'https://169.254.169.254',
    'https://localhost',
    'https://evil.example.com',
  ];

  for (const bad of rejectedConfigs) {
    assert.throws(() => assertConfiguredBaseUrl(bad), /SURTIO_INVALID_BASE_URL/, `Should reject ${bad}`);
    assert.equal(normalizeSurtioBaseUrl(bad), null);
  }

  // Exact origin check on target URLs
  assert.equal(
    isAllowedSurtioHost(`${CUSTOM_ORIGIN}/productos/cable-usb-202315`, CUSTOM_ORIGIN),
    true
  );
  assert.equal(
    isAllowedSurtioHost('https://www.bodegamayoristamtr.com.evil.tld/productos/x', CUSTOM_ORIGIN),
    false
  );
  assert.equal(
    isAllowedSurtioHost('https://bodegamayoristamtr.com@evil.tld/productos/x', CUSTOM_ORIGIN),
    false
  );
  assert.equal(
    isAllowedSurtioHost('https://www.bodegamayoristamtr.com:8443/productos/x', CUSTOM_ORIGIN),
    false
  );
  assert.equal(
    isAllowedSurtioHost('http://www.bodegamayoristamtr.com/productos/x', CUSTOM_ORIGIN),
    false
  );
  assert.equal(
    isAllowedSurtioHost('https://admin:123@www.bodegamayoristamtr.com/productos/x', CUSTOM_ORIGIN),
    false
  );

  // Legacy *.surtio.app host is rejected for HTML/data-url, accepted ONLY with allowLegacySurtioImage on /i/<uuid>
  assert.equal(
    isAllowedSurtioHost(
      `https://bodegamayorista.surtio.app/i/${SAMPLE_UUID}?w=600`,
      CUSTOM_ORIGIN
    ),
    false
  );
  assert.equal(
    isAllowedSurtioHost(
      `https://bodegamayorista.surtio.app/i/${SAMPLE_UUID}?w=600`,
      CUSTOM_ORIGIN,
      { allowLegacySurtioImage: true }
    ),
    true
  );
  assert.equal(
    isAllowedSurtioHost(
      'https://bodegamayorista.surtio.app/productos/cable-usb-202315',
      CUSTOM_ORIGIN,
      { allowLegacySurtioImage: true }
    ),
    false
  );
});

test('parseSurtioFeedPage discards items with foreign data-url origin while fetchSurtioImage accepts legacy *.surtio.app/i/<uuid>', async () => {
  const html = [
    buildFeedCardHtml({
      handle: 'maquina-afeitar-vgr-v-949',
      title: 'Maquina Afeitar VGR V-949',
      sku: '202315',
      dataUrl: `${CUSTOM_ORIGIN}/productos/maquina-afeitar-vgr-v-949`,
      imgUrl: `https://bodegamayorista.surtio.app/i/${SAMPLE_UUID}?w=600`,
    }),
    buildFeedCardHtml({
      handle: 'foreign-origin-card',
      title: 'Foreign Origin Card',
      sku: '999991',
      dataUrl: 'https://bodegamayorista.surtio.app/productos/foreign-origin-card',
      imgUrl: `${CUSTOM_ORIGIN}/i/${SAMPLE_UUID}?w=600`,
    }),
    buildFeedCardHtml({
      handle: 'spoofed-evil-card',
      title: 'Spoofed Evil Card',
      sku: '999992',
      dataUrl: 'https://www.bodegamayoristamtr.com.evil.tld/productos/spoofed-evil-card',
      imgUrl: `${CUSTOM_ORIGIN}/i/${SAMPLE_UUID}?w=600`,
    }),
  ].join('\n');

  const parsed = parseSurtioFeedPage(html, CUSTOM_ORIGIN);
  assert.equal(parsed.items.length, 1);
  assert.equal(parsed.items[0].slug, 'maquina-afeitar-vgr-v-949');
  assert.equal(parsed.items[0].imageKey, SAMPLE_UUID);
  assert.equal(parsed.items[0].productUrl, `${CUSTOM_ORIGIN}/productos/maquina-afeitar-vgr-v-949`);

  // Verify fetchSurtioImage accepts legacy *.surtio.app/i/<uuid> with cache:'no-store' and redirect:'error'
  const imageFetchCalls: Array<{ url: string; init?: RequestInit }> = [];
  const imgResult = await fetchSurtioImage(
    `https://bodegamayorista.surtio.app/i/${SAMPLE_UUID}?w=720`,
    160,
    CUSTOM_ORIGIN,
    {
      fetchFn: async (input, init) => {
        imageFetchCalls.push({ url: String(input), init });
        return new Response(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]), {
          status: 200,
          headers: { 'Content-Type': 'image/jpeg' },
        });
      },
    }
  );
  assert.ok(imgResult);
  assert.equal(imageFetchCalls.length, 1);
  assert.equal(
    imageFetchCalls[0].url,
    `https://bodegamayorista.surtio.app/i/${SAMPLE_UUID}?w=160`
  );
  assert.equal(imageFetchCalls[0].init?.cache, 'no-store');
  assert.equal(imageFetchCalls[0].init?.redirect, 'error');

  // Foreign image host in fetchSurtioImage is rejected with 0 network calls
  let foreignCalls = 0;
  const rejectedImg = await fetchSurtioImage(
    `https://evil.example.com/i/${SAMPLE_UUID}?w=600`,
    160,
    CUSTOM_ORIGIN,
    {
      fetchFn: async () => {
        foreignCalls += 1;
        return new Response(new Uint8Array([0xff, 0xd8, 0xff]), { status: 200 });
      },
    }
  );
  assert.equal(rejectedImg, null);
  assert.equal(foreignCalls, 0);
});

test('fetchSurtioCatalog loads 12 pages (571 items) + empty page 13 with cache:no-store & redirect:error, and fails closed on 301', async () => {
  const seenRequests: Array<{ url: string; init?: RequestInit }> = [];

  const items = await fetchSurtioCatalog({
    baseUrl: CUSTOM_ORIGIN,
    fetchFn: async (input, init) => {
      const url = String(input);
      seenRequests.push({ url, init });
      const u = new URL(url);
      const page = Number(u.searchParams.get('page') || '1');
      if (page >= 13) {
        return new Response('<html><body>Sin mas productos</body></html>', { status: 200 });
      }
      const count = page === 12 ? 43 : 48;
      const startIdx = (page - 1) * 48;
      const cards: string[] = [];
      for (let i = 0; i < count; i++) {
        const n = startIdx + i + 1;
        const handle = `producto-mayorista-${n}`;
        cards.push(
          buildFeedCardHtml({
            handle,
            title: `Producto Mayorista ${n}`,
            sku: String(200000 + n),
            dataUrl: `${CUSTOM_ORIGIN}/productos/${handle}`,
            imgUrl: `${CUSTOM_ORIGIN}/i/${SAMPLE_UUID}?w=600`,
          })
        );
      }
      return new Response(cards.join('\n'), { status: 200 });
    },
  });

  assert.equal(items.length, 571);
  assert.ok(seenRequests.length >= 13);
  for (const req of seenRequests) {
    assert.equal(new URL(req.url).origin, CUSTOM_ORIGIN);
    assert.equal(req.init?.cache, 'no-store');
    assert.equal(req.init?.redirect, 'error');
  }

  // Simulated 301 redirect toward an unconfigured third-party host fails closed without following Location
  const warnings: Array<{ msg: string; meta?: Record<string, unknown> }> = [];
  const redirectUrlsSeen: string[] = [];
  await assert.rejects(
    () =>
      fetchSurtioCatalog({
        baseUrl: 'https://bodegamayorista.surtio.app',
        concurrency: 1,
        logger: {
          warn: (msg, meta) => warnings.push({ msg, meta }),
        },
        fetchFn: async (input, init) => {
          redirectUrlsSeen.push(String(input));
          assert.equal(init?.redirect, 'error');
          assert.equal(init?.cache, 'no-store');
          // With redirect:'error', fetch throws TypeError on 301 or returns non-ok 301 without following Location
          return new Response(null, {
            status: 301,
            headers: { Location: 'https://untrusted-third-party.example.org/' },
          });
        },
      }),
    /SURTIO_FEED_HTTP_301/
  );
  assert.equal(
    redirectUrlsSeen.some((u) => u.includes('untrusted-third-party')),
    false
  );
  assert.ok(
    warnings.some((w) => w.meta?.expectedOrigin === 'https://bodegamayorista.surtio.app')
  );

  // Also verify fetchSurtioDetail sends cache:'no-store' and redirect:'error'
  let detailInit: RequestInit | undefined;
  await fetchSurtioDetail('producto-mayorista-1', CUSTOM_ORIGIN, {
    fetchFn: async (_u, init) => {
      detailInit = init;
      return new Response('<script type="application/ld+json">{"@type":"Product","sku":"200001"}</script>', {
        status: 200,
      });
    },
  });
  assert.equal(detailInit?.cache, 'no-store');
  assert.equal(detailInit?.redirect, 'error');
});

test('surtio-product returns 200 for handle in live catalog and 404 with ZERO detail network calls for unknown handle', async () => {
  const feedHtml = buildFeedCardHtml({
    handle: 'memoria-usb-kingston-128gb',
    title: 'Memoria USB 128 GB Kingston',
    sku: '202499',
    dataUrl: `${CUSTOM_ORIGIN}/productos/memoria-usb-kingston-128gb`,
    imgUrl: `${CUSTOM_ORIGIN}/i/${SAMPLE_UUID}?w=600`,
  });

  const liveStore = createSurtioLiveStore({
    fetchFn: async (input, init) => {
      assert.equal(init?.cache, 'no-store');
      assert.equal(init?.redirect, 'error');
      const page = Number(new URL(String(input)).searchParams.get('page') || '1');
      return new Response(page === 1 ? feedHtml : '<html></html>', { status: 200 });
    },
  });

  const detailCalls: Array<{ url: string; init?: RequestInit }> = [];
  const productHandler = createSurtioProductHandler({
    resolveCommerceFn: async (id) => ({
      commerceId: id,
      isAlias: false,
      data: {
        catalog: { provider: 'surtio' },
        surtio: {
          baseUrl: CUSTOM_ORIGIN,
          semanticIndexEnabled: true,
          visualSearchEnabled: true,
        },
      },
    }),
    liveStore,
    bypassRateLimit: true,
    fetchFn: async (input, init) => {
      detailCalls.push({ url: String(input), init });
      return new Response(
        `<script type="application/ld+json">{"@type":"Product","name":"Memoria USB 128 GB","sku":"202499","description":"Almacenamiento USB 3.2 de alta velocidad.","offers":[{"@type":"Offer","price":32000,"availability":"https://schema.org/InStock"},{"@type":"Offer","price":27000,"eligibleQuantity":{"minValue":3}}]}</script>`,
        { status: 200 }
      );
    },
  });

  // Unknown handle -> 404 with ZERO detail network calls!
  const missingRes = await productHandler({
    commerce: 'bmm',
    slug: 'handle-inexistente-999999',
  });
  assert.equal(missingRes.status, 404);
  assert.equal(detailCalls.length, 0);

  // Known handle -> 200 with cache:'no-store' and redirect:'error'
  const knownRes = await productHandler({
    commerce: 'bmm',
    slug: 'memoria-usb-kingston-128gb',
  });
  assert.equal(knownRes.status, 200);
  assert.equal(detailCalls.length, 1);
  assert.equal(
    detailCalls[0].url,
    `${CUSTOM_ORIGIN}/productos/memoria-usb-kingston-128gb`
  );
  assert.equal(detailCalls[0].init?.cache, 'no-store');
  assert.equal(detailCalls[0].init?.redirect, 'error');
  assert.deepEqual(knownRes.body, {
    sku: '202499',
    inStock: true,
    description: 'Almacenamiento USB 3.2 de alta velocidad.',
    priceCop: 32000,
    wholesalePrice: 27000,
    wholesaleMin: 3,
  });
});
