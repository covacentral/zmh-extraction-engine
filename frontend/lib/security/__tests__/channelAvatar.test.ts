import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import { resolveButtonAvatarUrl } from '../../../components/hub/icons';
import { AVATAR_MAX_BYTES, createAvatarGetHandler } from '../avatarHandler';
import {
  extractSafeChannelOgImageUrl,
  extractWhatsappChannelCode,
  fetchWhatsappChannelOgImage,
  isChannelCodeOwnedByButtons,
  parseChannelAvatarKey,
} from '../channelAvatar';
import { parseWhatsappJid } from '../index';

const FRONTEND_ROOT = path.resolve(__dirname, '..', '..', '..');

test('parseChannelAvatarKey accepts strict channel-<code> keys, rejects hostile/malformed inputs, and leaves parseWhatsappJid unchanged', () => {
  assert.equal(parseChannelAvatarKey('channel-ABC123_-'), 'ABC123_-');
  assert.equal(
    parseChannelAvatarKey('channel-0029VbC0FFA0QeacfZUGEJ2U'),
    '0029VbC0FFA0QeacfZUGEJ2U'
  );
  assert.equal(parseChannelAvatarKey(`channel-${'a'.repeat(64)}`), 'a'.repeat(64));

  const rejected = [
    '',
    'channel-',
    'channel-a',
    'channel-12345',
    `channel-${'a'.repeat(65)}`,
    'channel-%2e%2e',
    'channel-a/b',
    'channel-a\\b',
    'channel-a.b',
    'Channel-ABC123',
    'CHANNEL-ABC123',
    ' channel-ABC123 ',
    '0029VbC0FFA0QeacfZUGEJ2U',
  ];
  for (const input of rejected) {
    assert.equal(parseChannelAvatarKey(input), null, `Expected null for "${input}"`);
  }

  // Existing invariant preserved byte-for-byte
  assert.equal(parseWhatsappJid('0029VaChannelInviteCode'), null);
  assert.equal(parseWhatsappJid('channel-ABC123_-'), null);
});

test('extractWhatsappChannelCode, isChannelCodeOwnedByButtons, and extractSafeChannelOgImageUrl enforce exact ownership and origin allowlist', () => {
  assert.equal(
    extractWhatsappChannelCode('https://whatsapp.com/channel/0029VbC0FFA0QeacfZUGEJ2U'),
    '0029VbC0FFA0QeacfZUGEJ2U'
  );
  assert.equal(
    extractWhatsappChannelCode('https://www.whatsapp.com/channel/0029VbC0FFA0QeacfZUGEJ2U/'),
    '0029VbC0FFA0QeacfZUGEJ2U'
  );
  assert.equal(
    extractWhatsappChannelCode('https://evil.whatsapp.com/channel/0029VbC0FFA0QeacfZUGEJ2U'),
    null
  );
  assert.equal(
    extractWhatsappChannelCode('http://whatsapp.com/channel/0029VbC0FFA0QeacfZUGEJ2U'),
    null
  );
  assert.equal(
    extractWhatsappChannelCode('https://whatsapp.com:8443/channel/0029VbC0FFA0QeacfZUGEJ2U'),
    null
  );

  const buttons = [
    { url: 'https://whatsapp.com/channel/0029VbC0FFA0QeacfZUGEJ2U' },
    { url: 'https://wa.me/573137450028' },
  ];
  assert.equal(isChannelCodeOwnedByButtons('0029VbC0FFA0QeacfZUGEJ2U', buttons), true);
  // Exact equality only (never substring/includes)
  assert.equal(isChannelCodeOwnedByButtons('0029VbC0FF', buttons), false);
  assert.equal(isChannelCodeOwnedByButtons('OTHER_CHANNEL_999', buttons), false);

  const validHtml =
    '<head><meta property="og:image" content="https://mmg.whatsapp.net/m1/v/t24/pic.jpg?oh=1&amp;oe=2" /></head>';
  assert.equal(
    extractSafeChannelOgImageUrl(validHtml),
    'https://mmg.whatsapp.net/m1/v/t24/pic.jpg?oh=1&oe=2'
  );
  const reverseOrderHtml =
    '<head><meta content="https://pps.whatsapp.net/v/t61/avatar.jpg" property="og:image" /></head>';
  assert.equal(
    extractSafeChannelOgImageUrl(reverseOrderHtml),
    'https://pps.whatsapp.net/v/t61/avatar.jpg'
  );
  // Foreign hosts, HTTP, ports, and credentials are rejected
  assert.equal(
    extractSafeChannelOgImageUrl(
      '<meta property="og:image" content="https://evil.tld/steal.jpg" />'
    ),
    null
  );
  assert.equal(
    extractSafeChannelOgImageUrl(
      '<meta property="og:image" content="http://mmg.whatsapp.net/pic.jpg" />'
    ),
    null
  );
  assert.equal(
    extractSafeChannelOgImageUrl(
      '<meta property="og:image" content="https://mmg.whatsapp.net:8443/pic.jpg" />'
    ),
    null
  );
  assert.equal(
    extractSafeChannelOgImageUrl(
      '<meta property="og:image" content="https://user:pass@mmg.whatsapp.net/pic.jpg" />'
    ),
    null
  );
});

test('fetchWhatsappChannelOgImage enforces redirect:error, cache:no-store, and 64KB HTML read cap', async () => {
  const seenInits: RequestInit[] = [];
  const hugePadding = 'x'.repeat(70 * 1024);
  const lateOgHtml = `${hugePadding}<meta property="og:image" content="https://mmg.whatsapp.net/too-late.jpg" />`;

  const lateResult = await fetchWhatsappChannelOgImage(
    '0029VbC0FFA0QeacfZUGEJ2U',
    async (_url, init) => {
      seenInits.push(init || {});
      return new Response(lateOgHtml, { status: 200 });
    }
  );
  assert.equal(lateResult, null);
  assert.equal(seenInits[0].redirect, 'error');
  assert.equal(seenInits[0].cache, 'no-store');
});

test('createAvatarGetHandler channel branch: non-owned -> 404 (0 fetches), foreign host -> short SVG fallback, valid PNG/JPEG -> 200 nosniff s-maxage=86400, oversized/bad magic -> short SVG fallback', async () => {
  let fetchCalls = 0;
  let lookupCalls = 0;
  const seenInits: RequestInit[] = [];
  const validPng = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);

  // 1. Non-owned channel code -> 404 with ZERO lookup & ZERO fetch calls
  const ownedSet = new Set(['0029VbC0FFA0QeacfZUGEJ2U']);
  const handler = createAvatarGetHandler({
    isOwnedChannelCode: async (code) => ownedSet.has(code),
    lookupChannelAvatarUrl: async (code) => {
      lookupCalls += 1;
      if (code === '0029VbC0FFA0QeacfZUGEJ2U') {
        return 'https://mmg.whatsapp.net/m1/v/t24/valid-channel.png';
      }
      return null;
    },
    fetchFn: async (_url, init) => {
      fetchCalls += 1;
      seenInits.push(init || {});
      return new Response(validPng, {
        status: 200,
        headers: { 'Content-Type': 'application/octet-stream' },
      });
    },
  });

  const unownedRes = await handler({
    rawJid: 'channel-NOT_OWNED_99999',
    clientIp: '198.51.100.10',
  });
  assert.equal(unownedRes.status, 404);
  assert.equal(lookupCalls, 0);
  assert.equal(fetchCalls, 0);

  // 2. Valid owned channel + valid PNG magic bytes -> 200 image/png, nosniff, s-maxage=86400, redirect:error
  const okRes = await handler({
    rawJid: 'channel-0029VbC0FFA0QeacfZUGEJ2U',
    clientIp: '198.51.100.10',
  });
  assert.equal(okRes.status, 200);
  assert.equal(okRes.headers['Content-Type'], 'image/png');
  assert.equal(okRes.headers['X-Content-Type-Options'], 'nosniff');
  assert.match(okRes.headers['Cache-Control'], /s-maxage=86400/);
  assert.equal(fetchCalls, 1);
  assert.equal(seenInits[0].redirect, 'error');
  assert.equal(seenInits[0].cache, 'no-store');

  // 3. Lookup returns host outside allowlist -> 0 fetch calls, safe SVG fallback with short s-maxage=3600
  let foreignFetchCalls = 0;
  const foreignHandler = createAvatarGetHandler({
    isOwnedChannelCode: async () => true,
    lookupChannelAvatarUrl: async () => 'https://evil.attacker.tld/ssrf.jpg',
    fetchFn: async () => {
      foreignFetchCalls += 1;
      return new Response(validPng, { status: 200 });
    },
  });
  const foreignRes = await foreignHandler({
    rawJid: 'channel-0029VbC0FFA0QeacfZUGEJ2U',
    clientIp: '198.51.100.11',
  });
  assert.equal(foreignFetchCalls, 0);
  assert.equal(foreignRes.status, 200);
  assert.match(foreignRes.headers['Content-Type'], /^image\/svg\+xml/);
  assert.match(foreignRes.headers['Cache-Control'], /s-maxage=3600/);
  assert.equal(foreignRes.headers['Cache-Control'].includes('86400'), false);

  // 4. Oversized > 512KB -> safe SVG fallback with short s-maxage=3600
  const oversized = new Uint8Array(AVATAR_MAX_BYTES + 2048);
  oversized[0] = 0xff;
  oversized[1] = 0xd8;
  oversized[2] = 0xff;
  const bigHandler = createAvatarGetHandler({
    isOwnedChannelCode: async () => true,
    lookupChannelAvatarUrl: async () => 'https://mmg.whatsapp.net/m1/v/t24/big.jpg',
    fetchFn: async () => new Response(oversized, { status: 200 }),
  });
  const bigRes = await bigHandler({
    rawJid: 'channel-0029VbC0FFA0QeacfZUGEJ2U',
    clientIp: '198.51.100.12',
  });
  assert.equal(bigRes.status, 200);
  assert.match(bigRes.headers['Content-Type'], /^image\/svg\+xml/);
  assert.match(bigRes.headers['Cache-Control'], /s-maxage=3600/);

  // 5. Invalid magic bytes (camouflaged HTML) -> safe SVG fallback with short s-maxage=3600
  const spoofHandler = createAvatarGetHandler({
    isOwnedChannelCode: async () => true,
    lookupChannelAvatarUrl: async () => 'https://pps.whatsapp.net/v/t61/spoof.jpg',
    fetchFn: async () =>
      new Response('<html><script>alert(1)</script></html>', {
        status: 200,
        headers: { 'Content-Type': 'image/jpeg' },
      }),
  });
  const spoofRes = await spoofHandler({
    rawJid: 'channel-0029VbC0FFA0QeacfZUGEJ2U',
    clientIp: '198.51.100.13',
  });
  assert.equal(spoofRes.status, 200);
  assert.match(spoofRes.headers['Content-Type'], /^image\/svg\+xml/);
  assert.match(spoofRes.headers['Cache-Control'], /s-maxage=3600/);
  assert.equal(String(spoofRes.body).includes('<script>'), false);
});

test('resolveButtonAvatarUrl routes WhatsApp channels to same-origin /api/avatar/channel-<code>, preserves non-channel behavior, and HubNewsRail/renderHubPage follow ADR', () => {
  const channelBtn = {
    name: 'Cacharros',
    role: '',
    type: 'channel',
    url: 'https://whatsapp.com/channel/0029VbC0FFA0QeacfZUGEJ2U',
    phone: '',
    scrapedImage: 'https://mmg.whatsapp.net/m1/v/t24/old-blocked.jpg',
  };
  assert.equal(
    resolveButtonAvatarUrl(channelBtn, ''),
    '/api/avatar/channel-0029VbC0FFA0QeacfZUGEJ2U'
  );

  // Non-channel advisor preserves existing JID behavior
  const advisorBtn = {
    name: 'Asesor 1',
    role: 'ventas',
    type: 'whatsapp',
    url: 'https://wa.me/573137450028',
    phone: '573137450028',
    scrapedImage: null,
  };
  assert.equal(resolveButtonAvatarUrl(advisorBtn, ''), '/api/avatar/573137450028');

  // Verify SSR no longer blocks on scrapeChannelOgImage & HubNewsRail checks pre-hydration broken images
  const renderHubSrc = fs.readFileSync(
    path.join(FRONTEND_ROOT, 'lib', 'commerce', 'renderHubPage.tsx'),
    'utf8'
  );
  assert.equal(renderHubSrc.includes('scrapeChannelOgImage'), false);

  const newsRailSrc = fs.readFileSync(
    path.join(FRONTEND_ROOT, 'components', 'hub', 'HubNewsRail.tsx'),
    'utf8'
  );
  assert.match(newsRailSrc, /img\.complete\s*&&\s*img\.naturalWidth\s*===\s*0/);
  assert.match(newsRailSrc, /onError=/);
  assert.match(newsRailSrc, /<WhatsappMonoIcon\s+size=\{22\}\s+accented\s*\/>/);
});
