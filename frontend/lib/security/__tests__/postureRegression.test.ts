import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import { PUBLIC_HUB_ALLOWED_KEYS, toPublicHubData } from '../../commerce/publicHub';
import { PRIMARY_COMMERCE_ID, TENANT_ALIASES } from '../../commerce/tenant';
import { createAvatarGetHandler } from '../avatarHandler';
import { isAllowedPath } from '../index';
import { verifySecurityPosture } from '../postureAudit';

const FRONTEND_ROOT = path.resolve(__dirname, '..', '..', '..');

test('consolidated route matrix: expected 200/allowed perimeter vs 404/denied legacy & hostile routes', () => {
  const routeMatrix: Array<{ path: string; expectedAllowed: boolean }> = [
    { path: '/', expectedAllowed: true },
    ...TENANT_ALIASES.map((alias) => ({ path: `/${alias}`, expectedAllowed: true })),
    { path: '/p/maquina-afeitar-vgr-v-949', expectedAllowed: true },
    { path: '/p/memoria-usb-kingston-128gb', expectedAllowed: true },
    { path: '/robots.txt', expectedAllowed: true },
    { path: '/sitemap.xml', expectedAllowed: true },
    { path: '/favicon.ico', expectedAllowed: true },
    { path: '/api/health', expectedAllowed: true },
    { path: '/api/avatar/573137450028', expectedAllowed: true },
    { path: '/api/surtio-search', expectedAllowed: true },
    { path: '/api/surtio-product', expectedAllowed: true },
    { path: '/api/surtio-visual-search', expectedAllowed: true },
    { path: '/api/surtio-sync', expectedAllowed: true },
    { path: '/api/ecometri-search', expectedAllowed: true },
    { path: '/api/ecometri-product', expectedAllowed: true },
    { path: '/api/ecometri-visual-search', expectedAllowed: true },
    { path: '/api/ecometri-sync', expectedAllowed: true },
    { path: '/_next/static/chunks/webpack.js', expectedAllowed: true },
    { path: '/_next/image', expectedAllowed: true },
    // Everything else MUST die with 404 at the edge:
    { path: '/management', expectedAllowed: false },
    { path: '/management/token123', expectedAllowed: false },
    { path: '/bmm/superadmin', expectedAllowed: false },
    { path: '/bmm/superadmin/token123', expectedAllowed: false },
    { path: '/bmm/inventory/token123', expectedAllowed: false },
    { path: '/bmm/caja/token123', expectedAllowed: false },
    { path: '/bmm/analytics/token123', expectedAllowed: false },
    { path: '/bmm/catalogo', expectedAllowed: false },
    { path: '/bmm/producto/abc', expectedAllowed: false },
    { path: '/bodega-mayorista-monteria/catalogo', expectedAllowed: false },
    { path: '/otro-comercio', expectedAllowed: false },
    { path: '/tienda-falsa', expectedAllowed: false },
    { path: '/api/check-doc', expectedAllowed: false },
    { path: '/api/fix-images', expectedAllowed: false },
    { path: '/api/dispatch', expectedAllowed: false },
    { path: '/api/catalog/573137450028', expectedAllowed: false },
    { path: '/p/all', expectedAllowed: false },
    { path: '/p/../bmm', expectedAllowed: false },
    { path: '/p/SLUG-CON-MAYUSCULAS', expectedAllowed: false },
    { path: '/api/avatar/https://evil.tld/x.jpg', expectedAllowed: false },
    { path: '//bmm', expectedAllowed: false },
    { path: '/bmm\\..\\management', expectedAllowed: false },
  ];

  for (const row of routeMatrix) {
    assert.equal(
      isAllowedPath(row.path),
      row.expectedAllowed,
      `Route "${row.path}" expected allowed=${row.expectedAllowed}`
    );
  }

  // Verify middleware.ts blocks `next-action` Server Action header with 404
  const middlewareSrc = fs.readFileSync(path.join(FRONTEND_ROOT, 'middleware.ts'), 'utf8');
  assert.match(middlewareSrc, /request\.headers\.has\(['"]next-action['"]\)/);
  assert.match(middlewareSrc, /status:\s*404/);
});

test('consolidated avatar hostile regression: SSRF schemes, redirect:error, MIME spoofing, and rate limit', async () => {
  let networkHits = 0;
  let tick = 10_000;
  let count = 0;

  const handler = createAvatarGetHandler({
    botServerUrl: 'https://bot.example.com',
    rateLimiter: () => {
      count += 1;
      return count <= 2;
    },
    lookupCachedAvatarUrl: async () => 'http://169.254.169.254/latest/meta-data/',
    fetchFn: async (_url, init) => {
      networkHits += 1;
      assert.equal(init?.redirect, 'error');
      assert.equal(init?.cache, 'no-store');
      // Upstream lies with Content-Type: image/png while body is HTML XSS
      return new Response('<html><script>alert(1)</script></html>', {
        status: 200,
        headers: { 'Content-Type': 'image/png' },
      });
    },
  });

  // 1. All SSRF/traversal JID payloads return 400 with 0 network calls
  for (const bad of [
    'http://127.0.0.1:8080',
    'https://evil.tld/x.png',
    'file:///etc/passwd',
    '//evil.tld/a',
    '573137450028@evil.tld',
    '573137450028/../admin',
  ]) {
    const r = await handler({ rawJid: bad, clientIp: '203.0.113.50' });
    assert.equal(r.status, 400);
  }
  assert.equal(networkHits, 0);

  // 2. Cached metadata IP URL is ignored; camouflaged HTML body from bot is rejected -> safe internal SVG
  const safeSvgRes = await handler({ rawJid: '573137450028', clientIp: '203.0.113.50' });
  assert.equal(safeSvgRes.status, 200);
  assert.equal(networkHits, 1);
  assert.match(safeSvgRes.headers['Content-Type'], /^image\/svg\+xml/);
  assert.match(safeSvgRes.headers['Content-Security-Policy'], /default-src 'none'/);
  assert.equal(safeSvgRes.headers['X-Content-Type-Options'], 'nosniff');
  assert.equal(String(safeSvgRes.body).includes('<script>'), false);

  // 3. Rate limit triggers 429 on 3rd valid JID call
  await handler({ rawJid: '573137450028', clientIp: '203.0.113.50' });
  const rateLimited = await handler({ rawJid: '573137450028', clientIp: '203.0.113.50' });
  assert.equal(rateLimited.status, 429);
  assert.ok(tick > 0);
});

test('consolidated RSC payload & full verifySecurityPosture audit pass with zero violations', async () => {
  const dirtyDoc = {
    businessName: 'BODEGA MAYORISTA MONTERIA',
    surtio: {
      baseUrl: 'https://www.bodegamayoristamtr.com',
      semanticIndexEnabled: true,
      visualSearchEnabled: true,
    },
    ecometri: {
      enabled: false,
      storeId: 'priv-store-id',
      baseUrl: 'https://priv.ecometri.app',
    },
    adminSecret: 'top-secret',
    sessionToken: 'tok-999',
    apiKey: 'key-999',
  };

  const projected = toPublicHubData(dirtyDoc, { id: PRIMARY_COMMERCE_ID });
  for (const k of Object.keys(projected)) {
    assert.equal(PUBLIC_HUB_ALLOWED_KEYS.has(k), true);
  }
  const json = JSON.stringify(projected);
  for (const sub of ['token', 'secret', 'baseUrl', 'storeId', 'apiKey']) {
    assert.equal(json.toLowerCase().includes(sub.toLowerCase()), false);
  }

  const posture = await verifySecurityPosture(FRONTEND_ROOT);
  assert.deepEqual(posture.violations, []);
  assert.equal(posture.ok, true);
});
