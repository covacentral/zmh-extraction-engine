import assert from 'node:assert/strict';
import { toPublicHubData } from '../lib/commerce/publicHub';
import { CANONICAL_SITE_ORIGIN, PRIMARY_COMMERCE_ID } from '../lib/commerce/tenant';
import {
  buildHubJsonLd,
  buildProductJsonLd,
  buildProductMetaDescription,
  buildRobotsConfig,
  buildSitemapEntries,
  buildWhatsappLink,
  MAX_META_DESCRIPTION_CHARS,
  type BridgeProduct,
} from '../lib/seo';

async function main(): Promise<void> {
  const sampleHub = toPublicHubData(
    {
      businessName: 'BODEGA MAYORISTA MONTERIA',
      city: 'Monteria, Cordoba',
      avatarJid: '573137450028',
      location: {
        label: 'CENTRO CR 3 N33-77 LOCAL 3 LA DE LA PALMERA. MONTERIA, CORDOBA',
        lat: '8.759164',
        lng: '-75.883712',
      },
      buttons: [
        {
          name: 'Asesor Mayorista',
          role: 'Ventas',
          type: 'whatsapp',
          phone: '573137450028',
          url: 'https://wa.me/573137450028',
        },
        {
          name: 'Instagram',
          type: 'instagram',
          url: 'https://instagram.com/bodegamayoristamtr',
        },
      ],
      catalog: { provider: 'surtio' },
      surtio: {
        baseUrl: 'https://www.bodegamayoristamtr.com',
        semanticIndexEnabled: true,
        visualSearchEnabled: true,
      },
    },
    { id: PRIMARY_COMMERCE_ID }
  );

  const hubJsonLdRaw = buildHubJsonLd(sampleHub);
  assert.equal(hubJsonLdRaw.includes('</script>'), false);
  const hubGraph = JSON.parse(hubJsonLdRaw) as {
    '@context': string;
    '@graph': Array<Record<string, unknown>>;
  };
  assert.equal(hubGraph['@context'], 'https://schema.org');
  assert.equal(hubGraph['@graph'].length, 2);
  assert.equal(hubGraph['@graph'][0]['@type'], 'WholesaleStore');
  assert.equal(hubGraph['@graph'][1]['@type'], 'WebSite');
  assert.equal('potentialAction' in hubGraph['@graph'][1], false);

  const sampleProduct: BridgeProduct = {
    handle: 'maquina-afeitar-vgr-v-949',
    displayTitle: 'Maquina Afeitar Inalambrica VGR V-949 </script>',
    brand: 'VGR',
    modelRef: 'V-949',
    description:
      'Maquina recargable USB con cuchillas de acero inoxidable para acabado profesional y uso diario.',
    priceCop: 65000,
    wholesalePrice: 52000,
    wholesaleMin: 3,
    availability: 'InStock',
    imageUrl: 'https://www.bodegamayoristamtr.com/i/a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d?w=600',
    sku: '202315',
    externalUrl: 'https://www.bodegamayoristamtr.com/productos/maquina-afeitar-vgr-v-949',
  };

  const canonical = `${CANONICAL_SITE_ORIGIN}/p/${sampleProduct.handle}`;
  const productJsonLdRaw = buildProductJsonLd(sampleProduct, canonical);
  assert.equal(productJsonLdRaw.includes('</script>'), false);
  const parsedProduct = JSON.parse(productJsonLdRaw) as Record<string, unknown>;
  assert.equal(parsedProduct['@type'], 'Product');
  assert.equal(parsedProduct.sku, '202315');
  assert.equal(parsedProduct.url, canonical);
  const offers = parsedProduct.offers as Record<string, unknown>;
  assert.equal(offers['@type'], 'AggregateOffer');
  assert.equal(offers.priceCurrency, 'COP');
  assert.equal(offers.lowPrice, 52000);
  assert.equal(offers.highPrice, 65000);

  const metaDesc = buildProductMetaDescription(sampleProduct);
  assert.ok(metaDesc.length > 0 && metaDesc.length <= MAX_META_DESCRIPTION_CHARS);

  const waUrl = buildWhatsappLink(sampleHub.waChats[0], {
    displayTitle: sampleProduct.displayTitle,
    sku: sampleProduct.sku,
    url: canonical,
  });
  assert.ok(waUrl.startsWith('https://wa.me/573137450028?text='));

  const robots = buildRobotsConfig();
  assert.equal(robots.sitemap, `${CANONICAL_SITE_ORIGIN}/sitemap.xml`);

  const sitemapEntries = await buildSitemapEntries({
    nowFn: () => 1_765_000_000_000,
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
      getOrFetch: async () => [
        {
          id: sampleProduct.handle,
          ecometriId: sampleProduct.handle,
          slug: sampleProduct.handle,
          title: sampleProduct.displayTitle,
          sku: sampleProduct.sku,
          priceCop: sampleProduct.priceCop,
          inStock: true,
          active: true,
          imageKey: null,
          imageUrl: sampleProduct.imageUrl,
          description: null,
          productUrl: sampleProduct.externalUrl,
        },
      ],
      clear: () => {},
    },
  });
  assert.equal(sitemapEntries.length, 2);
  assert.equal(sitemapEntries[0].url, CANONICAL_SITE_ORIGIN);
  assert.equal(sitemapEntries[1].url, canonical);

  console.log(
    JSON.stringify({
      ok: true,
      validated: [
        'WholesaleStore+WebSite JSON-LD',
        'Product+AggregateOffer JSON-LD',
        'MetaDescription<=160',
        'WhatsAppBridgeLink',
        'Robots+Sitemap',
      ],
    })
  );
}

main().catch((err) => {
  console.error('[validate-seo-output] FAILED:', err);
  process.exit(1);
});
