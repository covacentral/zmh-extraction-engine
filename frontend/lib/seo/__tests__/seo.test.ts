import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import { toPublicHubData } from '../../commerce/publicHub';
import { CANONICAL_SITE_ORIGIN, PRIMARY_COMMERCE_ID } from '../../commerce/tenant';
import {
  buildHubJsonLd,
  buildProductJsonLd,
  buildProductMetaDescription,
  buildRobotsConfig,
  buildSitemapEntries,
  buildWhatsappLink,
  loadBridgeProduct,
  MAX_META_DESCRIPTION_CHARS,
  type BridgeProduct,
} from '../index';

const FRONTEND_ROOT = path.resolve(__dirname, '..', '..', '..');
const EMOJI_RE = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;

test('buildProductJsonLd emits valid Product/Offer/AggregateOffer, omits offers on null price, omits unverified availability, and escapes </script>', () => {
  const canonical = 'https://www.1-a.store/p/bateria-portatil-vizzon-vn19-801545';

  // 1. Detal + Wholesale -> AggregateOffer, availability omitted when null, hostile </script> escaped
  const withWholesale: BridgeProduct = {
    handle: 'bateria-portatil-vizzon-vn19-801545',
    displayTitle: 'Bateria Portatil Vizzon VN19 </script><script>alert(1)</script>',
    brand: 'Vizzon',
    modelRef: 'VN19',
    description: 'Bateria de carga rapida con cables integrados.',
    priceCop: 50000,
    wholesalePrice: 40000,
    wholesaleMin: 3,
    availability: null,
    imageUrl: 'https://www.bodegamayoristamtr.com/i/a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d?w=600',
    sku: '801545',
    externalUrl: 'https://www.bodegamayoristamtr.com/productos/bateria-portatil-vizzon-vn19-801545',
  };

  const rawAgg = buildProductJsonLd(withWholesale, canonical);
  assert.equal(rawAgg.includes('</script>'), false);
  const parsedAgg = JSON.parse(rawAgg) as Record<string, unknown>;
  assert.equal(parsedAgg['@type'], 'Product');
  assert.equal(parsedAgg.sku, '801545');
  assert.equal(parsedAgg.url, canonical);

  const aggOffers = parsedAgg.offers as Record<string, unknown>;
  assert.equal(aggOffers['@type'], 'AggregateOffer');
  assert.equal(aggOffers.priceCurrency, 'COP');
  assert.equal(aggOffers.lowPrice, 40000);
  assert.equal(aggOffers.highPrice, 50000);
  assert.equal('availability' in aggOffers, false);
  for (const sub of aggOffers.offers as Array<Record<string, unknown>>) {
    assert.equal('availability' in sub, false);
  }

  // 2. Single detal price + verified InStock -> Offer with availability
  const detalOnly: BridgeProduct = {
    ...withWholesale,
    wholesalePrice: null,
    wholesaleMin: null,
    availability: 'InStock',
  };
  const parsedDetal = JSON.parse(buildProductJsonLd(detalOnly, canonical)) as Record<
    string,
    unknown
  >;
  const singleOffer = parsedDetal.offers as Record<string, unknown>;
  assert.equal(singleOffer['@type'], 'Offer');
  assert.equal(singleOffer.priceCurrency, 'COP');
  assert.equal(singleOffer.price, 50000);
  assert.equal(singleOffer.availability, 'https://schema.org/InStock');

  // 3. Unpriced (priceCop === null && wholesalePrice === null) -> offers omitted completely (never price: 0)
  const unpriced: BridgeProduct = {
    ...withWholesale,
    priceCop: null,
    wholesalePrice: null,
    wholesaleMin: null,
  };
  const rawUnpriced = buildProductJsonLd(unpriced, canonical);
  const parsedUnpriced = JSON.parse(rawUnpriced) as Record<string, unknown>;
  assert.equal('offers' in parsedUnpriced, false);
  assert.equal(rawUnpriced.includes('"price":0'), false);
});

test('buildHubJsonLd emits WholesaleStore + WebSite without fake SearchAction, and buildProductMetaDescription stays <= 160 plain chars', () => {
  const hub = toPublicHubData(
    {
      businessName: 'BODEGA MAYORISTA MONTERIA',
      location: {
        label: 'CENTRO CR 3 N33-77 LOCAL 3 LA DE LA PALMERA. MONTERIA, CORDOBA',
        lat: '8.759164',
        lng: '-75.883712',
      },
      buttons: [
        {
          name: 'Asesor 1',
          type: 'whatsapp',
          phone: '573137450028',
          url: 'https://wa.me/573137450028',
        },
      ],
    },
    { id: PRIMARY_COMMERCE_ID }
  );

  const rawHub = buildHubJsonLd(hub);
  const parsedHub = JSON.parse(rawHub) as { '@graph': Array<Record<string, unknown>> };
  assert.equal(parsedHub['@graph'][0]['@type'], 'WholesaleStore');
  assert.deepEqual(parsedHub['@graph'][0].geo, {
    '@type': 'GeoCoordinates',
    latitude: 8.759164,
    longitude: -75.883712,
  });
  assert.equal(parsedHub['@graph'][1]['@type'], 'WebSite');
  assert.equal('potentialAction' in parsedHub['@graph'][1], false);

  const longDescProduct: BridgeProduct = {
    handle: 'parlante-cabina-doble-801999',
    displayTitle: 'Parlante Cabina Doble Recargable Alta Potencia con Microfono Inalambrico',
    brand: 'Vizzon',
    modelRef: 'VZ-8800',
    description:
      '<b>Sonido</b> envolvente con bateria de larga duracion, entrada auxiliar, radio FM y luces integradas para eventos comerciales y familiares en exteriores.',
    priceCop: 280000,
    wholesalePrice: 245000,
    wholesaleMin: 3,
    availability: 'InStock',
    imageUrl: null,
    sku: '801999',
    externalUrl: 'https://www.bodegamayoristamtr.com/productos/parlante-cabina-doble-801999',
  };

  const meta = buildProductMetaDescription(longDescProduct);
  assert.ok(meta.length <= MAX_META_DESCRIPTION_CHARS);
  assert.equal(meta.includes('<b>'), false);
  assert.equal(EMOJI_RE.test(meta), false);
});

test('buildWhatsappLink encodes text safely, truncates long titles, blocks param injection, and returns empty without advisor', () => {
  const link = buildWhatsappLink(
    { name: 'Asesor', phone: '+57 (313) 745-0028' },
    {
      displayTitle:
        'Producto & Oferta Especial ?phone=999999#inject ' + 'X'.repeat(200),
      sku: '202315&evil=1',
      url: 'https://www.1-a.store/p/maquina-afeitar-vgr-v-949',
    }
  );

  assert.ok(link.startsWith('https://wa.me/573137450028?text='));
  const parsed = new URL(link);
  // Only a single `text` query parameter may exist — zero parameter injection
  assert.deepEqual(Array.from(parsed.searchParams.keys()), ['text']);
  const decodedText = parsed.searchParams.get('text') || '';
  assert.ok(decodedText.includes('202315&evil=1'));
  assert.ok(decodedText.includes('https://www.1-a.store/p/maquina-afeitar-vgr-v-949'));
  assert.ok(decodedText.length < 320);

  // Without valid advisor -> returns empty string (never invents phone number)
  assert.equal(
    buildWhatsappLink(null, {
      displayTitle: 'Item',
      sku: '1',
      url: CANONICAL_SITE_ORIGIN,
    }),
    ''
  );
  assert.equal(
    buildWhatsappLink(
      { name: 'Invalid', url: 'https://instagram.com/store' },
      { displayTitle: 'Item', sku: '1', url: CANONICAL_SITE_ORIGIN }
    ),
    ''
  );
});

test('buildSitemapEntries preserves deterministic order, enforces 5000 cap, and degrades to ["/"] on upstream failure', async () => {
  const robots = buildRobotsConfig();
  assert.deepEqual(robots, {
    rules: { userAgent: '*', allow: '/', disallow: ['/api/'] },
    sitemap: 'https://www.1-a.store/sitemap.xml',
  });

  const fixedNow = 1_765_100_000_000;
  const mockItems = Array.from({ length: 12 }, (_, idx) => ({
    id: `item-handle-${idx + 1}`,
    ecometriId: `item-handle-${idx + 1}`,
    slug: `item-handle-${idx + 1}`,
    title: `Item ${idx + 1}`,
    sku: String(10000 + idx),
    priceCop: 20000,
    inStock: true,
    active: true,
    imageKey: null,
    imageUrl: null,
    description: null,
    productUrl: `https://www.bodegamayoristamtr.com/productos/item-handle-${idx + 1}`,
  }));

  const capped = await buildSitemapEntries({
    nowFn: () => fixedNow,
    maxUrls: 5,
    resolveCommerceFn: async () => ({
      commerceId: PRIMARY_COMMERCE_ID,
      isAlias: false,
      data: {
        catalog: { provider: 'surtio' },
        surtio: {
          baseUrl: 'https://www.bodegamayoristamtr.com',
          semanticIndexEnabled: true,
          visualSearchEnabled: true,
        },
      },
    }),
    liveStore: {
      getOrFetch: async () => mockItems,
      clear: () => {},
    },
  });

  assert.equal(capped.length, 5);
  assert.deepEqual(
    capped.map((e) => e.url),
    [
      'https://www.1-a.store',
      'https://www.1-a.store/p/item-handle-1',
      'https://www.1-a.store/p/item-handle-2',
      'https://www.1-a.store/p/item-handle-3',
      'https://www.1-a.store/p/item-handle-4',
    ]
  );

  // Degrade to ['/'] when upstream throws
  const degraded = await buildSitemapEntries({
    nowFn: () => fixedNow,
    resolveCommerceFn: async () => ({
      commerceId: PRIMARY_COMMERCE_ID,
      isAlias: false,
      data: {
        catalog: { provider: 'surtio' },
        surtio: {
          baseUrl: 'https://www.bodegamayoristamtr.com',
          semanticIndexEnabled: true,
          visualSearchEnabled: true,
        },
      },
    }),
    liveStore: {
      getOrFetch: async () => {
        throw new Error('UPSTREAM_DOWN');
      },
      clear: () => {},
    },
  });
  assert.equal(degraded.length, 1);
  assert.equal(degraded[0].url, 'https://www.1-a.store');
});

test('loadBridgeProduct rejects invalid or unindexed handles with ZERO upstream detail fetches, and merges v3.0 semantic fields', async () => {
  let detailCalls = 0;
  const deps = {
    resolveCommerceFn: async () => ({
      commerceId: PRIMARY_COMMERCE_ID,
      isAlias: false,
      data: {
        catalog: { provider: 'surtio' as const },
        surtio: {
          baseUrl: 'https://www.bodegamayoristamtr.com',
          semanticIndexEnabled: true,
          visualSearchEnabled: true,
        },
      },
    }),
    liveStore: {
      getOrFetch: async () => [
        {
          id: 'bateria-portatil-vizzon-801545',
          ecometriId: 'bateria-portatil-vizzon-801545',
          slug: 'bateria-portatil-vizzon-801545',
          title: 'BATERIA PORTATIL VIZZON',
          sku: '801545',
          priceCop: 50000,
          wholesalePrice: 40000,
          wholesaleMin: 3,
          inStock: true,
          active: true,
          imageKey: 'a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d',
          imageUrl:
            'https://www.bodegamayoristamtr.com/i/a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d?w=600',
          description: null,
          productUrl:
            'https://www.bodegamayoristamtr.com/productos/bateria-portatil-vizzon-801545',
        },
      ],
      clear: () => {},
    },
    semanticStoreFactory: () => null,
    loadSemanticIndexFn: async () => ({
      commerceId: PRIMARY_COMMERCE_ID,
      gen: 27,
      loadedAt: Date.now(),
      byId: new Map([
        [
          'bateria-portatil-vizzon-801545',
          {
            schemaVersion: 3 as const,
            status: 'ok' as const,
            ecometriId: 'bateria-portatil-vizzon-801545',
            sku: '801545',
            rawTitle: 'BATERIA PORTATIL VIZZON',
            displayTitle: 'Bateria Portatil Vizzon VN19 10000mAh',
            visualSummary: 'Bateria portatil compacta con cables integrados USB-C y Lightning.',
            keywords: ['powerbank', 'vizzon', 'vn19'],
            aliases: [],
            category: 'tecnologia',
            brand: 'Vizzon',
            modelRef: 'VN19',
            colors: ['negro'],
            imageKey: 'a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d',
            source: 'vision+text' as const,
            updatedAt: '2026-11-28T00:00:00Z',
          },
        ],
      ]),
    }),
    fetchDetailFn: async () => {
      detailCalls += 1;
      return {
        sku: '801545',
        inStock: null,
        description: 'Descripcion upstream',
        priceCop: 50000,
        wholesalePrice: 40000,
        wholesaleMin: 3,
      };
    },
  };

  for (const badSlug of ['../secret', 'MAYUSCULAS', 'a'.repeat(121), 'all', '-bad', 'bad-']) {
    assert.equal(await loadBridgeProduct(badSlug, deps), null);
  }
  assert.equal(await loadBridgeProduct('slug-no-existente-en-catalogo', deps), null);
  assert.equal(detailCalls, 0);

  const loaded = await loadBridgeProduct('bateria-portatil-vizzon-801545', deps);
  assert.ok(loaded);
  assert.equal(detailCalls, 1);
  assert.equal(loaded.displayTitle, 'Bateria Portatil Vizzon VN19 10000mAh');
  assert.equal(loaded.brand, 'Vizzon');
  assert.equal(loaded.modelRef, 'VN19');
  assert.equal(loaded.availability, null);
  assert.equal(
    loaded.description,
    'Bateria portatil compacta con cables integrados USB-C y Lightning.'
  );
});

test('static zero-ecommerce & zero-emoji audit across all new SEO, bridge, and hub files', () => {
  const targetFiles = [
    path.join(FRONTEND_ROOT, 'app', 'layout.tsx'),
    path.join(FRONTEND_ROOT, 'app', 'page.tsx'),
    path.join(FRONTEND_ROOT, 'app', 'robots.ts'),
    path.join(FRONTEND_ROOT, 'app', 'sitemap.ts'),
    path.join(FRONTEND_ROOT, 'app', 'p', '[slug]', 'page.tsx'),
    path.join(FRONTEND_ROOT, 'app', '[comercio]', 'ProductQuickView.tsx'),
    path.join(FRONTEND_ROOT, 'lib', 'commerce', 'renderHubPage.tsx'),
    path.join(FRONTEND_ROOT, 'lib', 'seo', 'types.ts'),
    path.join(FRONTEND_ROOT, 'lib', 'seo', 'whatsapp.ts'),
    path.join(FRONTEND_ROOT, 'lib', 'seo', 'jsonLd.ts'),
    path.join(FRONTEND_ROOT, 'lib', 'seo', 'bridgeProduct.ts'),
    path.join(FRONTEND_ROOT, 'lib', 'seo', 'sitemapBuilder.ts'),
  ];

  const bannedEcommerceRe = /\b(?:carrito|checkout|addToCart)\b/i;

  for (const file of targetFiles) {
    const src = fs.readFileSync(file, 'utf8');
    assert.equal(
      bannedEcommerceRe.test(src),
      false,
      `Forbidden e-commerce pattern found in ${file}`
    );
    assert.equal(EMOJI_RE.test(src), false, `Forbidden emoji found in ${file}`);
  }

  const rootLayout = fs.readFileSync(path.join(FRONTEND_ROOT, 'app', 'layout.tsx'), 'utf8');
  assert.match(rootLayout, /<html\s+lang="es-CO"/);

  const bridgePage = fs.readFileSync(
    path.join(FRONTEND_ROOT, 'app', 'p', '[slug]', 'page.tsx'),
    'utf8'
  );
  assert.match(bridgePage, /rel="noopener noreferrer nofollow"/);
  assert.equal(bridgePage.includes('generateStaticParams'), false);
  // Verify SSR visible content parity with JSON-LD (image, availability, brand, modelRef, sku, detal, wholesale, description)
  assert.match(bridgePage, /product\.imageUrl/);
  assert.match(bridgePage, /product\.availability/);
  assert.match(bridgePage, /product\.brand/);
  assert.match(bridgePage, /product\.modelRef/);
  assert.match(bridgePage, /product\.sku/);
  assert.match(bridgePage, /formatCop\(product\.priceCop\)/);
  assert.match(bridgePage, /formatCop\(product\.wholesalePrice\)/);
  assert.match(bridgePage, /product\.description/);

  // ADR amendment (D9): Hub page must NOT render any trailing "Productos destacados" list; discovery relies on /sitemap.xml
  const hubRenderSrc = fs.readFileSync(
    path.join(FRONTEND_ROOT, 'lib', 'commerce', 'renderHubPage.tsx'),
    'utf8'
  );
  assert.equal(hubRenderSrc.includes('Productos destacados'), false);
  assert.equal(hubRenderSrc.includes('/p/'), false);
});
