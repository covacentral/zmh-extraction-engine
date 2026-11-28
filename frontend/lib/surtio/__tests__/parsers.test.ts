import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { formatCop } from '../../ecometri/normalize';
import { deduplicateGhostTwins } from '../../ecometri/semantic/twins';
import {
  isAllowedSurtioHost,
  isValidSurtioHandle,
  normalizeSurtioBaseUrl,
} from '../allowedHost';
import { centsToCop, parseFormattedCopText } from '../money';
import {
  buildSurtioImageUrl,
  extractSurtioImageKey,
  parseSurtioFeedPage,
  parseSurtioSearchHtml,
} from '../parseFeed';
import { parseSurtioJsonLd } from '../parseJsonLd';

const FIXTURES_DIR = join(__dirname, 'fixtures');
const BASE_URL = 'https://bodegamayorista.surtio.app';

test('centsToCop converts centavos to positive COP integers and rejects 0/negative/invalid', () => {
  assert.equal(centsToCop('8000000'), 80000);
  assert.equal(centsToCop('5000000'), 50000);
  assert.equal(centsToCop(2400000), 24000);
  assert.equal(centsToCop('0'), null);
  assert.equal(centsToCop(0), null);
  assert.equal(centsToCop('-10000'), null);
  assert.equal(centsToCop(''), null);
  assert.equal(centsToCop(null), null);
  assert.equal(centsToCop('abc'), null);
  assert.equal(parseFormattedCopText('$50.000'), 50000);
  assert.equal(parseFormattedCopText('$ 0'), null);
});

test('parseSurtioFeedPage parses real fixture: discards cover "all", preserves Boombox4 & duplicate SKUs, maps unpriced to null', () => {
  const html = readFileSync(join(FIXTURES_DIR, 'feed-page.html'), 'utf8');
  const { items, isEmpty } = parseSurtioFeedPage(html);

  assert.equal(isEmpty, false);
  // 5 valid items: 801460, Boombox4, 2x 201389, 1x unpriced MacBook (cover "all", ssrf-card, empty-title discarded)
  assert.equal(items.length, 5);
  assert.equal(
    items.some((i) => i.slug === 'all'),
    false
  );

  const speaker = items.find((i) => i.slug === 'parlante-bluetooth-karaoke-801460');
  assert.ok(speaker);
  assert.equal(speaker.sku, '801460');
  assert.equal(speaker.priceCop, 80000);
  assert.equal(speaker.wholesalePrice, 70000);
  assert.equal(speaker.wholesaleMin, 3);
  assert.equal(speaker.inStock, true);
  assert.equal(speaker.title, 'Parlante Bluetooth & Karaoke RGB');
  assert.equal(speaker.imageKey, 'a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d');
  assert.equal(
    speaker.imageUrl,
    'https://bodegamayorista.surtio.app/i/a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d?w=600'
  );

  const boombox = items.find((i) => i.slug === 'parlante-portatil-boombox-4');
  assert.ok(boombox);
  assert.equal(boombox.sku, 'Boombox4');
  assert.equal(boombox.priceCop, 210000);
  assert.equal(boombox.wholesalePrice, 185000);

  const dupMice = items.filter((i) => i.sku === '201389');
  assert.equal(dupMice.length, 2);
  assert.deepEqual(
    dupMice.map((m) => m.slug),
    ['mouse-inalambrico-negro-201389', 'mouse-inalambrico-blanco-201389']
  );
  // Both active in-stock handles must also survive deduplicateGhostTwins
  assert.equal(deduplicateGhostTwins(dupMice).length, 2);

  const unpriced = items.find((i) => i.slug === 'macbook-air-m2-corporativo');
  assert.ok(unpriced);
  assert.equal(unpriced.priceCop, null);
  assert.equal(unpriced.wholesalePrice, null);
  assert.equal(unpriced.inStock, false);
  assert.equal(formatCop(unpriced.priceCop), 'Consultar precio');
});

test('parseSurtioJsonLd extracts detal + mayorista + HTML-decoded description and degrades field-by-field', () => {
  const html = readFileSync(join(FIXTURES_DIR, 'product-detail.html'), 'utf8');
  const detail = parseSurtioJsonLd(html);

  assert.ok(detail);
  assert.equal(detail.sku, '801545');
  assert.equal(detail.priceCop, 50000);
  assert.equal(detail.wholesalePrice, 40000);
  assert.equal(detail.wholesaleMin, 3);
  assert.equal(detail.inStock, true);
  assert.ok(detail.description?.includes('USB-C y Lightning'));
  assert.equal(detail.description?.includes('<p>'), false);

  // Field-by-field degradation when SKU, wholesale, or description are absent / OutOfStock
  const partialHtml = `<script type="application/ld+json">
    {"@type":"Product","name":"Item Parcial","sku":"Boombox4","description":"Sin descripcion","offers":{"@type":"Offer","price":35000,"availability":"https://schema.org/OutOfStock"}}
  </script>`;
  const degraded = parseSurtioJsonLd(partialHtml);
  assert.deepEqual(degraded, {
    sku: 'Boombox4',
    inStock: false,
    description: null,
    priceCop: 35000,
    wholesalePrice: null,
    wholesaleMin: null,
  });

  assert.equal(parseSurtioJsonLd('<html><body>Sin JSON-LD</body></html>'), null);
});

test('parseSurtioSearchHtml parses fallback SSR search cards accurately', () => {
  const html = readFileSync(join(FIXTURES_DIR, 'search-results.html'), 'utf8');
  const results = parseSurtioSearchHtml(html, BASE_URL);
  assert.equal(results.length, 1);
  assert.equal(results[0].slug, 'bateria-portatil-vizzon-801545');
  assert.equal(results[0].sku, '801545');
  assert.equal(results[0].priceCop, 50000);
  assert.equal(results[0].wholesalePrice, 40000);
  assert.equal(results[0].wholesaleMin, 3);
  assert.equal(
    results[0].imageUrl,
    'https://bodegamayorista.surtio.app/i/b2c3d4e5-f6a7-4b8c-9d0e-1f2a3b4c5d6e?w=600'
  );
});

test('pure Surtio parsers never throw on hostile, truncated, or non-string inputs', () => {
  const hostileInputs: unknown[] = [
    '',
    null,
    undefined,
    12345,
    {},
    '<div data-zzp-card '.repeat(500),
    '<script type="application/ld+json">' + '{'.repeat(2000),
    '<div data-product-handle="test"' + 'a='.repeat(1000),
  ];

  for (const input of hostileInputs) {
    assert.doesNotThrow(() => {
      const feed = parseSurtioFeedPage(input as string, BASE_URL);
      assert.ok(Array.isArray(feed.items));
      parseSurtioJsonLd(input as string);
      const search = parseSurtioSearchHtml(input as string, BASE_URL);
      assert.ok(Array.isArray(search));
    });
  }
});

test('whitelist & anti-SSRF validators reject non-surtio hosts, ports, credentials, and invalid handles', () => {
  assert.equal(normalizeSurtioBaseUrl('https://bodegamayorista.surtio.app/'), BASE_URL);
  assert.equal(normalizeSurtioBaseUrl('http://bodegamayorista.surtio.app'), null);
  assert.equal(normalizeSurtioBaseUrl('https://surtio.app'), null);
  assert.equal(normalizeSurtioBaseUrl('https://bodegamayorista.surtio.app:8443'), null);
  assert.equal(normalizeSurtioBaseUrl('https://user:pass@bodegamayorista.surtio.app'), null);
  assert.equal(normalizeSurtioBaseUrl('https://bodegamayorista.surtio.app.evil.com'), null);

  assert.equal(
    isAllowedSurtioHost('//bodegamayorista.surtio.app/i/a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d?w=720', BASE_URL),
    true
  );
  assert.equal(
    isAllowedSurtioHost('https://otracuenta.surtio.app/i/a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d', BASE_URL),
    false
  );
  assert.equal(
    isAllowedSurtioHost('https://evil.com/i/a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d', BASE_URL),
    false
  );

  assert.equal(isValidSurtioHandle('bateria-portatil-vizzon-801545'), true);
  assert.equal(isValidSurtioHandle('cable-usb--tipo-c-123'), true);
  assert.equal(isValidSurtioHandle('all'), false);
  assert.equal(isValidSurtioHandle('-leading'), false);
  assert.equal(isValidSurtioHandle('trailing-'), false);
  assert.equal(isValidSurtioHandle('../secret'), false);
  assert.equal(isValidSurtioHandle('Mayusculas'), false);

  assert.equal(
    extractSurtioImageKey('https://evil.com/i/a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d', BASE_URL),
    null
  );
  assert.equal(buildSurtioImageUrl('not-a-uuid', BASE_URL, 160), null);
});
