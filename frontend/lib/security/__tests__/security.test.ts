import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import {
  AVATAR_MAX_BYTES,
  createAvatarGetHandler,
} from '../avatarHandler';
import {
  createRateLimiter,
  detectImageMime,
  escapeXml,
  isAllowedPath,
  parseWhatsappJid,
  safeJsonLd,
} from '../index';

const FRONTEND_ROOT = path.resolve(__dirname, '..', '..', '..');
const REPO_ROOT = path.resolve(FRONTEND_ROOT, '..');

test('parseWhatsappJid accepts strict WhatsApp JIDs and rejects SSRF / traversal / URLs', () => {
  assert.equal(parseWhatsappJid('573137450028'), '573137450028');
  assert.equal(
    parseWhatsappJid('573137450028@s.whatsapp.net'),
    '573137450028@s.whatsapp.net'
  );
  assert.equal(
    parseWhatsappJid('573137450028%40s.whatsapp.net'),
    '573137450028@s.whatsapp.net'
  );
  assert.equal(parseWhatsappJid('120363049999@g.us'), '120363049999@g.us');
  assert.equal(parseWhatsappJid('120363049999@newsletter'), '120363049999@newsletter');

  const hostileInputs = [
    '',
    '12345',
    '123456789012345678901',
    'http://evil.tld/avatar.jpg',
    'https://169.254.169.254/latest/meta-data/',
    '//evil.tld/a',
    '../etc/passwd',
    '573137450028/../admin',
    'file:///etc/passwd',
    '169.254.169.254',
    '573137450028@evil.tld',
    '573137450028@s.whatsapp.net.evil.tld',
    '573137450028%2540s.whatsapp.net',
    ' 573137450028 ',
    '<svg/onload=alert(1)>',
    '0029VaChannelInviteCode',
  ];

  for (const raw of hostileInputs) {
    assert.equal(parseWhatsappJid(raw), null, `Expected null for "${raw}"`);
  }
});

test('detectImageMime derives type strictly from magic bytes and rejects camouflaged SVG/HTML', () => {
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
  const webp = new Uint8Array([
    0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50,
  ]);

  assert.equal(detectImageMime(jpeg), 'image/jpeg');
  assert.equal(detectImageMime(png), 'image/png');
  assert.equal(detectImageMime(webp), 'image/webp');

  const camouflagedSvg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
  const camouflagedHtml = new TextEncoder().encode('<!DOCTYPE html><html><body>xss</body></html>');
  const gif = new TextEncoder().encode('GIF89a');

  assert.equal(detectImageMime(camouflagedSvg), null);
  assert.equal(detectImageMime(camouflagedHtml), null);
  assert.equal(detectImageMime(gif), null);
  assert.equal(detectImageMime(new Uint8Array([0xff, 0xd8])), null);
});

test('escapeXml and safeJsonLd neutralize XML/script breakouts cleanly', () => {
  assert.equal(
    escapeXml('<script attr="x" single=\'y\'>&test\u0000</script>'),
    '&lt;script attr=&quot;x&quot; single=&#39;y&#39;&gt;&amp;test&lt;/script&gt;'
  );

  const hostilePayload = {
    '@context': 'https://schema.org',
    name: ' Termo </script><script>alert("xss")</script> & Cafetera \u2028\u2029 ',
  };
  const serialized = safeJsonLd(hostilePayload);
  assert.equal(serialized.includes('</script>'), false);
  assert.equal(serialized.includes('<script>'), false);
  assert.equal(serialized.includes('\u2028'), false);
  assert.equal(serialized.includes('\u2029'), false);
  assert.deepEqual(JSON.parse(serialized), hostilePayload);
});

test('createRateLimiter enforces window quota with injected clock', () => {
  let now = 1_000_000;
  const allow = createRateLimiter({
    windowMs: 60_000,
    max: 3,
    now: () => now,
  });

  assert.equal(allow('203.0.113.10'), true);
  assert.equal(allow('203.0.113.10'), true);
  assert.equal(allow('203.0.113.10'), true);
  assert.equal(allow('203.0.113.10'), false);

  // Independent IP still allowed
  assert.equal(allow('198.51.100.7'), true);

  // Advance clock past window
  now += 60_001;
  assert.equal(allow('203.0.113.10'), true);
});

test('isAllowedPath enforces positive allowlist and blocks all dead/legacy routes', () => {
  const allowed = [
    '/',
    '/bmm',
    '/bodega-mayorista-monteria',
    '/bodegamayoristamonteria',
    '/bodegamayorista',
    '/bodega',
    '/p/audifonos-inalambricos-m10',
    '/robots.txt',
    '/sitemap.xml',
    '/favicon.ico',
    '/api/health',
    '/api/surtio-search',
    '/api/surtio-product',
    '/api/surtio-visual-search',
    '/api/surtio-sync',
    '/api/ecometri-search',
    '/api/ecometri-product',
    '/api/ecometri-visual-search',
    '/api/ecometri-sync',
    '/api/avatar/573137450028',
    '/_next/static/chunks/app/page.js',
    '/_next/image',
  ];

  for (const p of allowed) {
    assert.equal(isAllowedPath(p), true, `Expected "${p}" to be allowed`);
  }

  const denied = [
    '',
    '/management',
    '/management/dashboard',
    '/bmm/superadmin',
    '/bmm/inventory',
    '/bmm/caja',
    '/bmm/analytics',
    '/bmm/catalogo',
    '/bmm/producto/123',
    '/bodega-mayorista-monteria/superadmin',
    '/otro-comercio',
    '/cc-bodega-mayorista',
    '/BMM',
    '/bmm/../management',
    '//bmm',
    '/p/UPPERCASE-SLUG',
    '/p/../bmm',
    '/api/check-doc',
    '/api/fix-images',
    '/api/dispatch',
    '/api/catalog',
    '/api/unknown',
    '/api/avatar/http://evil.tld/x',
    '/api/avatar/573137450028/extra',
  ];

  for (const p of denied) {
    assert.equal(isAllowedPath(p), false, `Expected "${p}" to be denied`);
  }
});

test('createAvatarGetHandler blocks SSRF, enforces redirect:error & 512KB cap, and ignores upstream Content-Type', async () => {
  let fetchCalls = 0;
  const seenInits: RequestInit[] = [];

  // 1. Invalid JID -> 400 with zero fetch calls
  const handler = createAvatarGetHandler({
    botServerUrl: 'https://bot.example.com',
    fetchFn: async (_url, init) => {
      fetchCalls += 1;
      seenInits.push(init || {});
      return new Response(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]), {
        status: 200,
        headers: { 'Content-Type': 'image/jpeg' },
      });
    },
  });

  const badRes = await handler({
    rawJid: 'https://169.254.169.254/latest/meta-data',
    clientIp: '198.51.100.1',
  });
  assert.equal(badRes.status, 400);
  assert.equal(fetchCalls, 0);

  // 2. Valid JID with verified JPEG magic bytes -> 200 image/jpeg + redirect:'error' + cache:'no-store'
  const okRes = await handler({
    rawJid: '573137450028',
    clientIp: '198.51.100.1',
  });
  assert.equal(okRes.status, 200);
  assert.equal(okRes.headers['Content-Type'], 'image/jpeg');
  assert.equal(okRes.headers['X-Content-Type-Options'], 'nosniff');
  assert.equal(fetchCalls, 1);
  assert.equal(seenInits[0].redirect, 'error');
  assert.equal(seenInits[0].cache, 'no-store');

  // 3. Camouflaged SVG pretending to be image/jpeg + foreign cached host -> rejected, serves safe internal SVG
  const seenUrls: string[] = [];
  const hostileHandler = createAvatarGetHandler({
    botServerUrl: 'https://bot.example.com',
    lookupCachedAvatarUrl: async () => 'https://evil.attacker.tld/ssrf.jpg',
    fetchFn: async (url) => {
      seenUrls.push(String(url));
      const fakeSvg = new TextEncoder().encode('<svg onload="alert(1)"></svg>');
      return new Response(fakeSvg, {
        status: 200,
        headers: { 'Content-Type': 'image/jpeg' },
      });
    },
  });

  const safeFallback = await hostileHandler({
    rawJid: '573137450028',
    clientIp: '198.51.100.2',
  });
  assert.deepEqual(seenUrls, ['https://bot.example.com/api/avatar/573137450028']);
  assert.equal(safeFallback.status, 200);
  assert.match(safeFallback.headers['Content-Type'], /^image\/svg\+xml/);
  assert.match(safeFallback.headers['Content-Security-Policy'], /default-src 'none'/);
  assert.equal(String(safeFallback.body).includes('onload'), false);

  // 4. Oversized > 512KB stream is aborted and falls back to internal SVG
  const oversizedChunk = new Uint8Array(AVATAR_MAX_BYTES + 1024);
  oversizedChunk[0] = 0xff;
  oversizedChunk[1] = 0xd8;
  oversizedChunk[2] = 0xff;
  const bigHandler = createAvatarGetHandler({
    botServerUrl: 'https://bot.example.com',
    fetchFn: async () =>
      new Response(oversizedChunk, {
        status: 200,
        headers: { 'Content-Type': 'image/jpeg' },
      }),
  });
  const bigRes = await bigHandler({
    rawJid: '573137450028',
    clientIp: '198.51.100.3',
  });
  assert.equal(bigRes.status, 200);
  assert.match(bigRes.headers['Content-Type'], /^image\/svg\+xml/);
});

test('static perimeter audit: dead routes/files are physically absent and zero compromised secrets remain', () => {
  const deletedTargets = [
    path.join(FRONTEND_ROOT, 'app', 'management'),
    path.join(FRONTEND_ROOT, 'app', '[comercio]', 'superadmin'),
    path.join(FRONTEND_ROOT, 'app', '[comercio]', 'inventory'),
    path.join(FRONTEND_ROOT, 'app', '[comercio]', 'caja'),
    path.join(FRONTEND_ROOT, 'app', '[comercio]', 'analytics'),
    path.join(FRONTEND_ROOT, 'app', '[comercio]', 'catalogo'),
    path.join(FRONTEND_ROOT, 'app', '[comercio]', 'producto'),
    path.join(FRONTEND_ROOT, 'app', 'actions'),
    path.join(FRONTEND_ROOT, 'app', 'api', 'check-doc'),
    path.join(FRONTEND_ROOT, 'app', 'api', 'fix-images'),
    path.join(FRONTEND_ROOT, 'app', 'api', 'dispatch'),
    path.join(FRONTEND_ROOT, 'app', 'api', 'catalog'),
    path.join(FRONTEND_ROOT, 'lib', 'superAdminAuth.ts'),
    path.join(FRONTEND_ROOT, 'lib', 'firebaseClient.ts'),
  ];

  for (const target of deletedTargets) {
    assert.equal(
      fs.existsSync(target),
      false,
      `Deleted dead-code path must not exist: ${target}`
    );
  }

  const bannedSecretA = ['zmh', 'master', 'key', '9981'].join('_');
  const bannedSecretB = ['zmh', 'super', 'admin', '2026', 'secure'].join('_');

  function walkFiles(dir: string, out: string[] = []): string[] {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === 'node_modules' || entry.name === '.next' || entry.name === '.git') {
        continue;
      }
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walkFiles(full, out);
      } else if (/\.(?:ts|tsx|js|mjs|json|rules)$/i.test(entry.name)) {
        out.push(full);
      }
    }
    return out;
  }

  const files = [
    ...walkFiles(FRONTEND_ROOT),
    path.join(REPO_ROOT, 'firestore.rules'),
  ];

  for (const file of files) {
    const content = fs.readFileSync(file, 'utf8');
    assert.equal(
      content.includes(bannedSecretA),
      false,
      `Compromised literal A found in ${file}`
    );
    assert.equal(
      content.includes(bannedSecretB),
      false,
      `Compromised literal B found in ${file}`
    );
    assert.equal(
      /from\s+['"]firebase\/(?:firestore|app|auth|storage)['"]/.test(content),
      false,
      `Client Firebase SDK import found in ${file}`
    );
  }

  const firestoreRules = fs.readFileSync(path.join(REPO_ROOT, 'firestore.rules'), 'utf8');
  assert.match(firestoreRules, /allow\s+read,\s*write:\s*if\s+false\s*;/);

  // ADR (FASE_1): dangerouslySetInnerHTML is strictly forbidden outside JSON-LD components using safeJsonLd
  for (const file of files) {
    if (
      file.includes('__tests__') ||
      file.endsWith('verify-security-posture.ts') ||
      file.endsWith('postureAudit.ts')
    ) {
      continue;
    }
    const content = fs.readFileSync(file, 'utf8');
    if (content.includes('dangerouslySetInnerHTML')) {
      assert.match(
        content,
        /safeJsonLd\(/,
        `File ${file} uses dangerouslySetInnerHTML without safeJsonLd`
      );
      assert.match(
        content,
        /application\/ld\+json/,
        `File ${file} uses dangerouslySetInnerHTML outside <script type="application/ld+json">`
      );
    }
  }
});

test('next.config.mjs enforces poweredByHeader:false, HSTS, framing/sniffing blocks, and exact wildcard-free CSP per ADR', async () => {
  const nextConfigUrl = new URL('../../../next.config.mjs', import.meta.url).href;
  const mod = (await import(nextConfigUrl)) as {
    default: {
      poweredByHeader?: boolean;
      headers?: () => Promise<Array<{ source: string; headers: Array<{ key: string; value: string }> }>>;
    };
  };
  const cfg = mod.default;
  assert.equal(cfg.poweredByHeader, false);
  assert.equal(typeof cfg.headers, 'function');

  const rules = await cfg.headers!();
  assert.equal(rules.length, 1);
  assert.equal(rules[0].source, '/:path*');

  const headerMap = new Map(rules[0].headers.map((h) => [h.key, h.value]));
  assert.equal(
    headerMap.get('Strict-Transport-Security'),
    'max-age=63072000; includeSubDomains; preload'
  );
  assert.equal(headerMap.get('X-Frame-Options'), 'DENY');
  assert.equal(headerMap.get('X-Content-Type-Options'), 'nosniff');
  assert.equal(headerMap.get('Referrer-Policy'), 'strict-origin-when-cross-origin');
  assert.equal(
    headerMap.get('Permissions-Policy'),
    'camera=(self), microphone=(), geolocation=()'
  );

  const csp = headerMap.get('Content-Security-Policy') || '';
  assert.ok(csp.length > 0, 'CSP header must be non-empty');
  assert.equal(csp.includes('*'), false, 'CSP must not contain any wildcard (*)');
  assert.equal(csp.includes('unsafe-eval'), false, 'CSP must not allow unsafe-eval');

  const directives = new Map(
    csp.split(';').map((d) => {
      const parts = d.trim().split(/\s+/);
      return [parts[0], parts.slice(1).join(' ')];
    })
  );

  assert.equal(directives.get('default-src'), "'self'");
  assert.equal(
    directives.get('script-src'),
    "'self' 'unsafe-inline' https://va.vercel-scripts.com"
  );
  assert.equal(directives.get('script-src')?.includes('data:'), false);
  assert.equal(directives.get('style-src'), "'self' 'unsafe-inline'");
  assert.equal(
    directives.get('img-src'),
    "'self' data: blob: https://www.bodegamayoristamtr.com https://bodegamayorista.surtio.app https://d1b50uin55dq3m.cloudfront.net https://pps.whatsapp.net https://mmg.whatsapp.net https://ui-avatars.com"
  );
  assert.equal(directives.get('font-src'), "'self' data:");
  assert.equal(
    directives.get('connect-src'),
    "'self' https://vitals.vercel-insights.com https://va.vercel-scripts.com"
  );
  assert.equal(
    directives.get('frame-src'),
    'https://maps.google.com https://www.google.com'
  );
  assert.equal(directives.get('frame-ancestors'), "'none'");
  assert.equal(directives.get('base-uri'), "'self'");
  assert.equal(directives.get('form-action'), "'self'");
  assert.equal(directives.get('object-src'), "'none'");

  // Verify @vercel/analytics is actively installed and mounted, justifying va.vercel-scripts.com
  const pkgJson = JSON.parse(
    fs.readFileSync(path.join(FRONTEND_ROOT, 'package.json'), 'utf8')
  ) as { dependencies?: Record<string, string> };
  assert.ok(pkgJson.dependencies?.['@vercel/analytics']);
  const rootLayout = fs.readFileSync(path.join(FRONTEND_ROOT, 'app', 'layout.tsx'), 'utf8');
  assert.match(rootLayout, /<Analytics\s*\/>/);
});
