import assert from 'node:assert/strict';
import test from 'node:test';

import {
  PUBLIC_HUB_ALLOWED_KEYS,
  toPublicHubData,
} from '../publicHub';
import {
  isTenantSlug,
  PRIMARY_COMMERCE_ID,
  resolveTenantId,
  TENANT_ALIASES,
} from '../tenant';

function collectAllObjectKeys(val: unknown, out: Set<string> = new Set()): Set<string> {
  if (!val || typeof val !== 'object') return out;
  if (Array.isArray(val)) {
    for (const item of val) collectAllObjectKeys(item, out);
    return out;
  }
  for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
    out.add(k);
    collectAllObjectKeys(v, out);
  }
  return out;
}

test('isTenantSlug and resolveTenantId accept the 5 official aliases and reject everything else', () => {
  assert.equal(TENANT_ALIASES.length, 5);
  for (const alias of TENANT_ALIASES) {
    assert.equal(isTenantSlug(alias), true, `Expected alias "${alias}" to pass`);
    assert.equal(resolveTenantId(alias), PRIMARY_COMMERCE_ID);
  }

  const invalidSlugs = [
    '',
    ' ',
    'BMM',
    'Bodega',
    'bmm/../x',
    '../bmm',
    'bmm/superadmin',
    'otro-comercio',
    'cc-bodega-mayorista',
    'ccbm',
    '%62mm',
    'bmm?x=1',
  ];

  for (const bad of invalidSlugs) {
    assert.equal(isTenantSlug(bad), false, `Expected "${bad}" to fail`);
    assert.equal(resolveTenantId(bad), null);
  }
});

test('toPublicHubData enforces strict allowlist and strips internal secrets, tokens, baseUrl, and storeId', () => {
  const seededDoc = {
    businessName: 'BODEGA MAYORISTA MONTERIA',
    city: 'Monteria, Cordoba',
    themeHex: '#FF3DB8',
    avatarJid: '573137450028',
    catalogButtonUrl: 'https://bodegamayorista.surtio.app/?token=leak123&utm_source=hub',
    catalogButtonText: 'Ver catalogo mayorista',
    location: {
      label: 'CENTRO CR 3 N33-77 LOCAL 3 LA DE LA PALMERA. MONTERIA, CORDOBA',
      lat: '8.759164',
      lng: '-75.883712',
      internalGeohash: 'd34x9',
    },
    buttons: [
      {
        name: 'Asesor Mayorista 1',
        role: 'Ventas Mayoristas',
        type: 'whatsapp',
        phone: '+57 313 745 0028',
        url: 'https://wa.me/573137450028?apiKey=should_strip',
        internalNote: 'private-advisor-note',
      },
      {
        name: 'Canal Oficial',
        type: 'channel',
        url: 'https://whatsapp.com/channel/0029VaExample123',
        scrapedImage: 'https://pps.whatsapp.net/v/t61.24694-24/avatar.jpg',
      },
      {
        name: 'Instagram Oficial',
        type: 'instagram',
        url: 'https://instagram.com/bodegamayoristamtr',
      },
      {
        name: 'XSS Button',
        type: 'web',
        url: 'javascript:alert(document.cookie)',
      },
    ],
    promos: ['573137450028', 'https://evil.tld/ssrf.jpg'],
    catalog: {
      provider: 'surtio' as const,
    },
    surtio: {
      baseUrl: 'https://bodegamayorista.surtio.app',
      semanticIndexEnabled: true,
      visualSearchEnabled: true,
    },
    ecometri: {
      enabled: false,
      storeId: 'secret-store-id-999',
      baseUrl: 'https://internal.ecometri.app',
      storeBaseUrl: 'https://store.ecometri.app',
      allowedImageHost: 'd111.cloudfront.net',
      visualSearchEnabled: true,
    },
    internalToken: 'secret-internal-token-xyz',
    apiKey: 'AIzaSySecretKey000',
    webhookSecret: 'whsec_999',
    baileysSession: { noiseKey: 'private' },
  };

  const hub = toPublicHubData(seededDoc, { id: PRIMARY_COMMERCE_ID });
  const serialized = JSON.stringify(hub);

  // 1. Every single emitted key (top-level + nested) must belong to PUBLIC_HUB_ALLOWED_KEYS
  const emittedKeys = collectAllObjectKeys(hub);
  for (const key of emittedKeys) {
    assert.equal(
      PUBLIC_HUB_ALLOWED_KEYS.has(key),
      true,
      `Unexpected non-allowlisted key "${key}" leaked into PublicHubData`
    );
  }

  // 2. Forbidden substrings must NEVER appear anywhere in serialized RSC payload
  for (const forbidden of ['token', 'secret', 'baseUrl', 'storeId', 'apiKey', 'javascript:']) {
    assert.equal(
      serialized.toLowerCase().includes(forbidden.toLowerCase()),
      false,
      `Forbidden substring "${forbidden}" leaked in serialized PublicHubData: ${serialized}`
    );
  }

  // 3. Functional projections remain intact
  assert.equal(hub.id, PRIMARY_COMMERCE_ID);
  assert.equal(hub.businessName, 'BODEGA MAYORISTA MONTERIA');
  assert.equal(hub.avatarJid, '573137450028');
  assert.equal(hub.waChats.length, 1);
  assert.equal(hub.channels.length, 1);
  assert.equal(hub.socialLinks.length, 1);
  assert.equal(hub.buttons.length, 3); // javascript: button stripped
  assert.deepEqual(hub.promos, ['573137450028']); // SSRF URL promo stripped
  assert.equal(hub.location?.lat, 8.759164);
  assert.equal(hub.location?.lng, -75.883712);
  assert.deepEqual(hub.catalog, { provider: 'surtio', visualSearchEnabled: true });
  assert.equal(hub.visualSearchEnabled, true);
  assert.equal(hub.catalogButtonUrl, 'https://bodegamayorista.surtio.app/?utm_source=hub');
});
