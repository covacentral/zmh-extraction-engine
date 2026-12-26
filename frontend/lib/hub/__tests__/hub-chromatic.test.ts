import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  RING_CLASS,
  TINT_CLASS,
  ringClass,
  tintClass,
  type TintKey,
} from '../glass';
import { BANNED_COPY } from '../microcopy';

const FRONTEND_ROOT = path.resolve(process.cwd());
const PRE_GLASS_BASELINE_COMMIT = '3571bcaf';
const PROTECTED_BLOCK_SHA256 =
  '8c843126987b16e3da2330ea2f76ed9a80e3e32d924eb2569a693f1d3e1dc3e0';

const EXPECTED_HUB_TOKEN_KEYS = [
  '--hub-available',
  '--hub-bg-deep',
  '--hub-carbon',
  '--hub-cream',
  '--hub-hairline-dark',
  '--hub-ink',
  '--hub-ink-2',
  '--hub-ink-on-dark-2',
  '--hub-stone',
];

function hexLuminance(hex: string): number {
  const clean = hex.trim().replace(/^#/, '');
  assert.match(clean, /^[0-9a-fA-F]{6}$/, `Invalid hex color: ${hex}`);
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  const toLinear = (v: number) => {
    const s = v / 255;
    return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

function wcagContrast(hexA: string, hexB: string): number {
  const l1 = hexLuminance(hexA);
  const l2 = hexLuminance(hexB);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

function blendHex(bgHex: string, fgHex: string, alpha: number): string {
  const parse = (h: string, i: number) =>
    parseInt(h.replace('#', '').slice(i, i + 2), 16);
  const channels = [0, 2, 4].map((i) =>
    Math.round(parse(bgHex, i) * (1 - alpha) + parse(fgHex, i) * alpha)
      .toString(16)
      .padStart(2, '0')
  );
  return `#${channels.join('').toUpperCase()}`;
}

test('Chromatic v2 (a, f, g) — .hub-page distributes >= 4 radial-gradient halos across all 4 Y bands in oklab, confines blur(20px) saturate(1.3) to 2 selectors, adds zero --hub-* tokens, and preserves D7 SHA-256', () => {
  const globalsCss = fs.readFileSync(
    path.join(FRONTEND_ROOT, 'app', 'globals.css'),
    'utf8'
  );

  // Zero forbidden shadow/animation tokens & zero in oklch
  assert.equal(
    /shimmer|@keyframes|box-shadow|drop-shadow\(|text-shadow/i.test(globalsCss),
    false
  );
  assert.equal(/in oklch/i.test(globalsCss), false);

  // Zero new --hub-* tokens
  const hubVarNames = Array.from(
    globalsCss.matchAll(/(--hub-[a-z0-9-]+)\s*:/g),
    (m) => m[1]
  ).sort();
  assert.deepEqual(hubVarNames, EXPECTED_HUB_TOKEN_KEYS);

  // .hub-page scroll attachment (never fixed) + 100% 100% sizing
  assert.match(
    globalsCss,
    /\.hub-page\s*\{[\s\S]*?background-attachment:\s*scroll;[\s\S]*?background-size:\s*100%\s+100%;/
  );
  assert.equal(/background-attachment:\s*fixed/i.test(globalsCss), false);

  // Locate @supports (color: color-mix(in oklab, red, blue)) .hub-page rule and inspect all radial-gradient Y positions & fade stops
  const supportsPageMatch = globalsCss.match(
    /@supports\s*\(color:\s*color-mix\(in oklab,\s*red,\s*blue\)\)\s*\{\s*\.hub-page\s*\{([\s\S]*?)\}\s*\}/
  );
  assert.ok(supportsPageMatch, 'Missing @supports color-mix(in oklab) .hub-page block');
  const pageGradientsBlock = supportsPageMatch[1];

  const radialMatches = Array.from(
    pageGradientsBlock.matchAll(
      /radial-gradient\(\s*ellipse\s+\d+%\s+\d+%\s+at\s+(\d+)%\s+(\d+)%\s+var\(--in-oklab\),\s*color-mix\(in oklab,[\s\S]*?\)\s*0%,\s*transparent\s+(\d+)%\s*\)/g
    )
  );
  assert.ok(
    radialMatches.length >= 4,
    `Expected >= 4 oklab radial-gradient halos on .hub-page, found ${radialMatches.length}`
  );

  const yPositions = radialMatches.map((m) => Number(m[2]));
  const fadeStops = radialMatches.map((m) => Number(m[3]));

  // Verify distribution across all 4 vertical scroll bands: <20%, 20-50%, 50-80%, >80%
  assert.ok(yPositions.some((y) => y < 20), `Missing halo in top band (<20%): ${yPositions}`);
  assert.ok(
    yPositions.some((y) => y >= 20 && y <= 50),
    `Missing halo in upper-mid band (20-50%): ${yPositions}`
  );
  assert.ok(
    yPositions.some((y) => y > 50 && y <= 80),
    `Missing halo in lower-mid band (50-80%): ${yPositions}`
  );
  assert.ok(yPositions.some((y) => y > 80), `Missing halo in bottom band (>80%): ${yPositions}`);

  // Every halo must fall to transparent before 70% radius (D2)
  for (const stop of fadeStops) {
    assert.ok(stop < 70, `Halo fade stop ${stop}% must be < 70%`);
  }

  // D3: diagonal specular sheen + brand corner tint on .hub-section / .hub-glass-header, and backdrop-filter confined strictly to those 2 selectors
  assert.match(globalsCss, /--glass-blur:\s*20px;/);
  assert.match(globalsCss, /--glass-saturate:\s*1\.3;/);
  assert.match(globalsCss, /linear-gradient\(\s*135deg\s+var\(--in-oklab\),\s*var\(--glass-sheen\)\s+0%/);
  assert.match(globalsCss, /color-mix\(in oklab,\s*var\(--brand-safe,\s*#57534E\)\s+8%,\s*transparent\)/);

  const blurRuleRe = /([^{}]+)\{([^{}]*backdrop-filter\s*:[^}]+)\}/gi;
  let blurMatch: RegExpExecArray | null;
  while ((blurMatch = blurRuleRe.exec(globalsCss)) !== null) {
    const selectors = blurMatch[1]
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    for (const sel of selectors) {
      assert.ok(
        sel === '.hub-section' || sel === '.hub-glass-header',
        `backdrop-filter leaked onto forbidden selector "${sel}"`
      );
    }
  }

  // (g) D7 protected block byte-identical by SHA-256 and pre-glass commit 3571bcaf
  const normCss = globalsCss.replace(/\r\n/g, '\n');
  const curProtected = normCss.slice(
    normCss.indexOf('dialog.product-quickview[open]'),
    normCss.indexOf('/* ── Warm Glassmorphism Hub Surfaces, Controls & Rails ── */')
  );
  assert.equal(
    createHash('sha256').update(curProtected, 'utf8').digest('hex'),
    PROTECTED_BLOCK_SHA256
  );

  const repoRoot = path.resolve(FRONTEND_ROOT, '..');
  const baselineCss = execFileSync(
    'git',
    ['show', `${PRE_GLASS_BASELINE_COMMIT}:frontend/app/globals.css`],
    { cwd: repoRoot, encoding: 'utf8' }
  ).replace(/\r\n/g, '\n');
  const baselineProtected = baselineCss.slice(
    baselineCss.indexOf('dialog.product-quickview[open]'),
    baselineCss.indexOf('/* ── Option B Unified Hub Surfaces, Controls & Rails ── */')
  );
  assert.equal(curProtected, baselineProtected);
});

test('Chromatic v2 (b, c, d, e, h) — WCAG >= 4.5:1 worst-stop math across bright (#767676), fallback (#1C1917), and live (#C2328C) brand colors, dark focus ring safety, D5 fallbacks, and tintClass/ringClass helpers', () => {
  const globalsCss = fs.readFileSync(
    path.join(FRONTEND_ROOT, 'app', 'globals.css'),
    'utf8'
  );

  // Extract actual CSS percentages & tokens directly from globals.css so CSS intensity edits cannot bypass test math
  const extractMaxMixPct = (source: string, pattern: RegExp): number => {
    const matches = Array.from(source.matchAll(pattern), (m) => Number(m[1]));
    assert.ok(matches.length > 0, `Could not extract CSS percentage for ${pattern}`);
    return Math.max(...matches) / 100;
  };
  const pageSupportsBlock =
    (globalsCss.match(
      /@supports\s*\(color:\s*color-mix\(in oklab,\s*red,\s*blue\)\)\s*\{\s*\.hub-page\s*\{([\s\S]*?)\}\s*\}/
    ) || [])[1] || '';
  const brandHaloMaxAlpha = extractMaxMixPct(
    pageSupportsBlock,
    /color-mix\(in oklab,\s*var\(--brand-safe,\s*#57534E\)\s+(\d+)%,\s*var\(--hub-bg-deep\)\)/g
  );
  const warmHaloMaxAlpha = extractMaxMixPct(
    pageSupportsBlock,
    /color-mix\(in oklab,\s*var\(--glass-warm\)\s+(\d+)%,\s*var\(--hub-bg-deep\)\)/g
  );
  const waPillAlpha = extractMaxMixPct(
    globalsCss,
    /\.hub-pill-wa,\s*\.hub-section:not\(\.hub-section-cream\)\s*\.hub-pill\.hub-pill-wa\s*\{\s*background-color:\s*color-mix\(in oklab,\s*var\(--accent-whatsapp\)\s+(\d+)%,\s*transparent\)/g
  );
  const brandPillAlpha = extractMaxMixPct(
    globalsCss,
    /\.hub-pill-brand,\s*\.hub-section:not\(\.hub-section-cream\)\s*\.hub-pill\.hub-pill-brand\s*\{\s*background-color:\s*color-mix\(in oklab,\s*var\(--brand-safe,\s*#57534E\)\s+(\d+)%,\s*var\(--hub-bg-deep\)\)/g
  );
  const activeTabAlpha = extractMaxMixPct(
    globalsCss,
    /\.hub-tab\[aria-selected="true"\]\s*\{\s*background-color:\s*color-mix\(in oklab,\s*var\(--brand-safe,\s*#57534E\)\s+(\d+)%,\s*var\(--hub-bg-deep\)\)/g
  );
  const sheenAlphaMatch = globalsCss.match(/--glass-sheen:\s*rgba\(255,\s*255,\s*255,\s*([0-9.]+)\);/);
  const fillAlphaMatch = globalsCss.match(/--glass-fill:\s*rgba\(255,\s*255,\s*255,\s*([0-9.]+)\);/);
  assert.ok(sheenAlphaMatch && fillAlphaMatch, 'Missing --glass-sheen or --glass-fill rgba alpha');
  const sheenAlpha = Number(sheenAlphaMatch[1]);
  const fillAlpha = Number(fillAlphaMatch[1]);

  // Verify D2 intensity ranges (brand: 26%..34%, warm: 20%..28%)
  assert.ok(brandHaloMaxAlpha >= 0.26 && brandHaloMaxAlpha <= 0.34);
  assert.ok(warmHaloMaxAlpha >= 0.20 && warmHaloMaxAlpha <= 0.28);

  const bgDeep = '#141210';
  const glassInk = (globalsCss.match(/--glass-ink:\s*(#[0-9a-fA-F]{6});/) || [])[1] || '#F5F1EA';
  const glassInk2 = (globalsCss.match(/--glass-ink-2:\s*(#[0-9a-fA-F]{6});/) || [])[1] || '#D8D1C7';
  const glassWarm = (globalsCss.match(/--glass-warm:\s*(#[0-9a-fA-F]{6});/) || [])[1] || '#9E472A';
  const whatsappHex = (globalsCss.match(/--accent-whatsapp:\s*(#[0-9a-fA-F]{6});/) || [])[1] || '#25D366';

  for (const brandSafe of ['#767676', '#1C1917', '#C2328C']) {
    const strongestBrandHalo = blendHex(bgDeep, brandSafe, brandHaloMaxAlpha);
    const strongestWarmHalo = blendHex(bgDeep, glassWarm, warmHaloMaxAlpha);
    const worstHaloStop =
      hexLuminance(strongestBrandHalo) >= hexLuminance(strongestWarmHalo)
        ? strongestBrandHalo
        : strongestWarmHalo;

    if (brandSafe === '#1C1917') {
      assert.equal(worstHaloStop, strongestWarmHalo);
      assert.ok(hexLuminance(strongestWarmHalo) > hexLuminance(bgDeep));
    }

    const glassBody = blendHex(worstHaloStop, '#FFFFFF', fillAlpha);
    const glassSheenPeak = blendHex(glassBody, '#FFFFFF', sheenAlpha);

    assert.ok(
      wcagContrast(glassInk, glassBody) >= 4.5,
      `--glass-ink failed on glassBody for ${brandSafe}`
    );
    assert.ok(
      wcagContrast(glassInk2, glassBody) >= 4.5,
      `--glass-ink-2 failed on glassBody for ${brandSafe}`
    );
    assert.ok(
      wcagContrast(glassInk, glassSheenPeak) >= 4.5,
      `--glass-ink failed on glassSheenPeak for ${brandSafe}`
    );
    assert.ok(
      wcagContrast(glassInk2, glassSheenPeak) >= 4.5,
      `--glass-ink-2 failed on glassSheenPeak for ${brandSafe}`
    );

    const waPillBgOverWorst = blendHex(glassSheenPeak, whatsappHex, waPillAlpha);
    const brandPillBg = blendHex(bgDeep, brandSafe, brandPillAlpha);
    const activeTabBg = blendHex(bgDeep, brandSafe, activeTabAlpha);

    assert.ok(
      wcagContrast(glassInk, waPillBgOverWorst) >= 4.5,
      `.hub-pill-wa text contrast < 4.5 for ${brandSafe}`
    );
    assert.ok(
      wcagContrast(glassInk, brandPillBg) >= 4.5,
      `.hub-pill-brand text contrast < 4.5 for ${brandSafe}`
    );
    assert.ok(
      wcagContrast(glassInk, activeTabBg) >= 4.5,
      `.hub-tab[aria-selected="true"] text contrast < 4.5 for ${brandSafe}`
    );
  }

  // (d) --brand-safe strictly absent from every :focus-visible rule outside .hub-section-cream
  const baseCss = globalsCss.split('@media (prefers-reduced-transparency: reduce)')[0];
  const ruleBlocks = baseCss.match(/[^{}]+\{[^{}]*\}/g) || [];
  for (const block of ruleBlocks) {
    const [rawSel, rawBody] = block.split('{');
    if (!rawSel.includes(':focus-visible')) continue;
    const selectors = rawSel
      .split(',')
      .map((s) => s.replace(/\/\*[\s\S]*?\*\//g, '').trim())
      .filter(Boolean);
    const allInsideCream = selectors.every((s) => s.startsWith('.hub-section-cream '));
    if (!allInsideCream) {
      assert.equal(
        rawBody.includes('--brand-safe'),
        false,
        `Forbidden --brand-safe in dark :focus-visible rule: ${selectors.join(', ')}`
      );
    }
  }

  // (e) D5 fallbacks present for every new class across @supports not, prefers-reduced-transparency/prefers-contrast, and forced-colors
  assert.match(
    globalsCss,
    /@supports\s*\(not\s*\(-webkit-backdrop-filter:\s*blur\(1px\)\)\)\s*and\s*\(not\s*\(backdrop-filter:\s*blur\(1px\)\)\)[\s\S]*?background-color:\s*var\(--glass-fallback\);[\s\S]*?background-image:\s*none;/
  );

  const reducedTransBlock =
    globalsCss.split('@media (prefers-reduced-transparency: reduce), (prefers-contrast: more)')[1]?.split('@media (prefers-contrast: more)')[0] || '';
  assert.match(reducedTransBlock, /background-image:\s*none;/);
  for (const cls of ['.hub-ring-brand', '.hub-ring-wa', '.hub-pill-wa', '.hub-pill-brand', '.hub-tab[aria-selected="true"]']) {
    assert.ok(
      reducedTransBlock.includes(cls),
      `Missing ${cls} fallback in prefers-reduced-transparency / prefers-contrast`
    );
  }

  const forcedBlock =
    globalsCss.split('@media (forced-colors: active)')[1]?.split('@media (prefers-reduced-motion: reduce)')[0] || '';
  assert.match(forcedBlock, /\.hub-page[\s\S]*?background-image:\s*none;/);
  assert.match(
    forcedBlock,
    /\.hub-ink-on-dark,[\s\S]*?\.hub-ink-on-dark-muted\s*\{\s*color:\s*CanvasText;\s*\}/
  );
  for (const cls of ['.hub-ring-brand', '.hub-ring-wa', '.hub-pill-wa', '.hub-pill-brand', '.hub-tab[aria-selected="true"]']) {
    assert.ok(forcedBlock.includes(cls), `Missing ${cls} fallback in forced-colors: active`);
  }

  // (h) Pure helpers tintClass / ringClass
  const keys: TintKey[] = ['brand', 'whatsapp'];
  for (const k of keys) {
    assert.equal(tintClass(k), TINT_CLASS[k]);
    assert.equal(ringClass(k), RING_CLASS[k]);
  }
  assert.equal(tintClass('brand'), 'hub-pill-brand');
  assert.equal(tintClass('whatsapp'), 'hub-pill-wa');
  assert.equal(ringClass('brand'), 'hub-ring-brand');
  assert.equal(ringClass('whatsapp'), 'hub-ring-wa');
});

const BANNED_UTILITIES_RE =
  /(?:pink|blue|red|indigo|green|purple|sky|emerald)-\d+|\bbg-black\b|\bbg-zinc-950\b|\bshadow-|\bblur-\[/;
const EMOJI_RE = /\p{Extended_Pictographic}/u;
const BANNED_ECOMMERCE_RE = /\b(?:carrito|checkout|addToCart)\b/i;

test('Chromatic v2 FASE_2 (Part B ampliada) — HubHeader/HubNewsRail/HubAdvisors/HubLocation consume ringClass & tintClass without Tailwind border-*, hex, or color utilities, keep depth <= 1, and leave protected Option B components with zero diff', () => {
  const hubDir = path.join(FRONTEND_ROOT, 'components', 'hub');
  const moduleNames = [
    'HubHeader.tsx',
    'HubSocialRow.tsx',
    'HubNewsRail.tsx',
    'HubAdvisors.tsx',
    'HubLinks.tsx',
    'HubLocation.tsx',
  ];

  // Semantic ring & pill class consumption
  assert.match(
    fs.readFileSync(path.join(hubDir, 'HubHeader.tsx'), 'utf8'),
    /ringClass\('brand'\)/
  );
  assert.match(
    fs.readFileSync(path.join(hubDir, 'HubNewsRail.tsx'), 'utf8'),
    /ringClass\('whatsapp'\)/
  );
  assert.match(
    fs.readFileSync(path.join(hubDir, 'HubAdvisors.tsx'), 'utf8'),
    /tintClass\('whatsapp'\)/
  );
  assert.match(
    fs.readFileSync(path.join(hubDir, 'HubLocation.tsx'), 'utf8'),
    /tintClass\('brand'\)/
  );

  for (const file of ['icons.tsx', ...moduleNames]) {
    const src = fs.readFileSync(path.join(hubDir, file), 'utf8');
    assert.equal(BANNED_UTILITIES_RE.test(src), false, `Forbidden Tailwind utility in ${file}`);
    const classAttrs = (src.match(/className=(?:"[^"]*"|\{`[^`]*`\})/g) || []).join(' ');
    assert.equal(
      /\bborder(?:-[tblrxy])?(?:-[a-zA-Z0-9[\]/.-]+)?\b/.test(classAttrs),
      false,
      `Forbidden Tailwind border utility in className of ${file}`
    );
    assert.equal(/#[0-9a-fA-F]{3,6}\b/.test(src), false, `Forbidden hex literal in ${file}`);
    assert.equal(EMOJI_RE.test(src), false, `Forbidden emoji in ${file}`);
    assert.equal(BANNED_ECOMMERCE_RE.test(src), false, `Forbidden e-commerce term in ${file}`);
    assert.equal(
      (src.match(/style=\{\{[^}]*\bcolor\s*:[^}]*\}\}/g) || []).length,
      0,
      `Forbidden inline color style in ${file}`
    );

    const lower = src.replace(/&amp;/g, '&').toLowerCase();
    for (const banned of BANNED_COPY) {
      assert.equal(lower.includes(banned.toLowerCase()), false, `Banned copy "${banned}" in ${file}`);
    }

    const dangerMatches = src.match(/dangerouslySetInnerHTML[\s\S]{0,60}/g) || [];
    for (const dm of dangerMatches) {
      assert.match(dm, /dangerouslySetInnerHTML=\{\{\s*__html:\s*safeJsonLd\(/);
    }

    if (file !== 'icons.tsx') {
      assert.equal(/\bstyle=/.test(src), false, `${file} must not pass inline style to containers or labels`);
      assert.match(src, /Pick<\s*PublicHubData\s*,/);
      assert.equal(/\.\.\.\s*data\b/.test(src), false);
    }
  }

  // Protected Option B components must have zero diff against pre-v2 HEAD
  const repoRoot = path.resolve(FRONTEND_ROOT, '..');
  if (fs.existsSync(path.join(repoRoot, '.git'))) {
    const protectedDiff = execFileSync(
      'git',
      [
        'diff',
        'HEAD',
        '--',
        'frontend/app/[comercio]/EcometriResults.tsx',
        'frontend/app/[comercio]/VisualSearchTrigger.tsx',
        'frontend/app/[comercio]/VisualSearchPanel.tsx',
      ],
      { cwd: repoRoot, encoding: 'utf8' }
    ).trim();
    assert.equal(protectedDiff, '', 'Protected Option B components must have zero git diff');
  }
});

test('Chromatic v2 FASE_3 — ProductQuickView and /p/[slug] preserve .hub-section-cream without backdrop-filter or glass sheen, share .hub-pill-primary over .hub-page, and keep revalidate=3600 & safeJsonLd intact', () => {
  const globalsCss = fs.readFileSync(
    path.join(FRONTEND_ROOT, 'app', 'globals.css'),
    'utf8'
  );
  const quickViewSrc = fs.readFileSync(
    path.join(FRONTEND_ROOT, 'app', '[comercio]', 'ProductQuickView.tsx'),
    'utf8'
  );
  const bridgeSrc = fs.readFileSync(
    path.join(FRONTEND_ROOT, 'app', 'p', '[slug]', 'page.tsx'),
    'utf8'
  );

  // .hub-section-cream disables glass background-image sheen, declares zero backdrop-filter, and aligns border/radius
  assert.match(
    globalsCss,
    /\.hub-section-cream\s*\{\s*background-color:\s*var\(--hub-cream\);\s*background-image:\s*none;\s*color:\s*var\(--hub-ink\);\s*border-radius:\s*1\.25rem;\s*border:\s*1px solid var\(--glass-border\);/
  );
  assert.equal(/\.hub-section-cream[^}]*backdrop-filter/i.test(globalsCss), false);

  for (const [label, src] of [
    ['ProductQuickView.tsx', quickViewSrc],
    ['app/p/[slug]/page.tsx', bridgeSrc],
  ] as const) {
    assert.equal(
      /backdrop-filter|backdrop-blur|\bhub-section\b(?![-a-z])|\bhub-glass-header\b/.test(src),
      false,
      `${label} must not declare backdrop-filter or glass blur classes`
    );
    assert.match(src, /\bhub-section-cream\b/);
    assert.match(src, /\bhub-pill-primary\b/);
    assert.match(src, /<WhatsappMonoIcon[^>]*\baccented\b/);
  }

  // /p/[slug] renders .hub-section-cream over the new .hub-page chromatic backdrop with ISR revalidate=3600 & safeJsonLd
  assert.match(bridgeSrc, /<main className="hub-page\b/);
  assert.match(bridgeSrc, /export const revalidate = 3600;/);
  assert.match(bridgeSrc, /dangerouslySetInnerHTML=\{\{\s*__html:\s*safeJsonLd\(/);
  assert.equal(quickViewSrc.includes('dangerouslySetInnerHTML'), false);
});
