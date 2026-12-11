import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { ACCENT_TOKEN, accentForNetwork, accentStyle, type AccentKey } from '../glass';

const FRONTEND_ROOT = path.resolve(process.cwd());
const PRE_GLASS_BASELINE_COMMIT = '3571bcaf';
const PROTECTED_BLOCK_SHA256 =
  '8c843126987b16e3da2330ea2f76ed9a80e3e32d924eb2569a693f1d3e1dc3e0';

const EXPECTED_GLASS_TOKENS = {
  '--glass-fill': 'rgba(255, 255, 255, 0.06)',
  '--glass-fill-strong': 'rgba(255, 255, 255, 0.10)',
  '--glass-border': 'rgba(255, 255, 255, 0.14)',
  '--glass-border-top': 'rgba(255, 255, 255, 0.24)',
  '--glass-blur': '20px',
  '--glass-saturate': '1.3',
  '--glass-fallback': 'var(--hub-carbon)',
  '--glass-ink': '#F5F1EA',
  '--glass-ink-2': '#D8D1C7',
  '--glass-warm': '#9E472A',
  '--glass-sheen': 'rgba(255, 255, 255, 0.14)',
  '--glass-tint-brand': 'rgba(139, 58, 98, 0.38)',
  '--glass-tint-wa': 'rgba(37, 211, 102, 0.16)',
} as const;

const EXPECTED_ACCENT_TOKENS: Record<`--accent-${AccentKey}`, string> = {
  '--accent-whatsapp': '#25D366',
  '--accent-instagram': '#F26B9A',
  '--accent-facebook': '#5C9DFF',
  '--accent-youtube': '#FF6666',
  '--accent-pinterest': '#F26D78',
  '--accent-x': '#E7E5E4',
  '--accent-tiktok': '#EDEDED',
  '--accent-web': '#93A5FD',
};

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

test('Part E.1 — globals.css declares exact D4/D5 --glass-* and --accent-* tokens, bans shadow strings, confines backdrop-filter to .hub-section & .hub-glass-header, and preserves protected block byte-for-byte', () => {
  const globalsCss = fs.readFileSync(
    path.join(FRONTEND_ROOT, 'app', 'globals.css'),
    'utf8'
  );

  // D1: zero forbidden shadow/animation tokens
  assert.equal(
    /shimmer|@keyframes|box-shadow|drop-shadow\(|text-shadow/i.test(globalsCss),
    false,
    'globals.css must not contain box-shadow, drop-shadow(, text-shadow, shimmer, or @keyframes'
  );

  // Verify exact --glass-* and --accent-* declarations
  const extractVars = (prefix: string) => {
    const out: Record<string, string> = {};
    const re = new RegExp(`(--${prefix}-[a-z0-9-]+)\\s*:\\s*([^;]+);`, 'g');
    let m: RegExpExecArray | null;
    while ((m = re.exec(globalsCss)) !== null) {
      out[m[1]] = m[2].trim();
    }
    return out;
  };
  assert.deepEqual(extractVars('glass'), EXPECTED_GLASS_TOKENS);
  assert.deepEqual(extractVars('accent'), EXPECTED_ACCENT_TOKENS);

  // D3 + Visual-Effects guidance: in oklab interpolation + no in oklch on neutrals + --in-oklab @supports detection
  assert.match(globalsCss, /@supports\s*\(background:\s*linear-gradient\(in oklab,\s*red,\s*blue\)\)/);
  assert.equal(/in oklch/i.test(globalsCss), false, 'Must never use in oklch when mixing with neutrals');
  assert.match(globalsCss, /color-mix\(in oklab,\s*var\(--brand-safe/);

  // D2: backdrop-filter confined strictly to .hub-section and .hub-glass-header (never nested on child selectors)
  const blurRuleRe = /([^{}]+)\{([^{}]*backdrop-filter\s*:[^}]+)\}/gi;
  let blurMatch: RegExpExecArray | null;
  const blurRuleSelectors: string[] = [];
  while ((blurMatch = blurRuleRe.exec(globalsCss)) !== null) {
    const rawSel = blurMatch[1].replace(/\/\*[\s\S]*?\*\//g, '').trim();
    const parts = rawSel
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    for (const part of parts) {
      blurRuleSelectors.push(part);
      assert.ok(
        part === '.hub-section' || part === '.hub-glass-header',
        `backdrop-filter must only be declared on .hub-section or .hub-glass-header, found "${part}"`
      );
    }
  }
  assert.ok(blurRuleSelectors.includes('.hub-section'));
  assert.ok(blurRuleSelectors.includes('.hub-glass-header'));

  // D6: Required degradation blocks
  assert.match(
    globalsCss,
    /@supports\s*\(not\s*\(-webkit-backdrop-filter:\s*blur\(1px\)\)\)\s*and\s*\(not\s*\(backdrop-filter:\s*blur\(1px\)\)\)[\s\S]*?background-color:\s*var\(--glass-fallback\)/
  );
  assert.match(
    globalsCss,
    /@media\s*\(prefers-reduced-transparency:\s*reduce\),\s*\(prefers-contrast:\s*more\)[\s\S]*?backdrop-filter:\s*none;[\s\S]*?background-color:\s*var\(--glass-fallback\);[\s\S]*?border-color:\s*rgba\(255,\s*255,\s*255,\s*0\.4\)/
  );
  assert.match(
    globalsCss,
    /@media\s*\(forced-colors:\s*active\)[\s\S]*?backdrop-filter:\s*none;[\s\S]*?background-color:\s*Canvas;[\s\S]*?border:\s*1px solid ButtonText;/
  );

  // Binding ADR: pill styling separated between .hub-section:not(.hub-section-cream) .hub-pill and .hub-section-cream .hub-pill
  assert.match(
    globalsCss,
    /\.hub-section:not\(\.hub-section-cream\)\s*\.hub-pill\s*\{[\s\S]*?background-color:\s*var\(--glass-fill-strong\);[\s\S]*?color:\s*var\(--glass-ink\);[\s\S]*?border:\s*1px solid var\(--glass-border\);/
  );
  assert.match(
    globalsCss,
    /\.hub-section-cream\s*\.hub-pill-primary\s*\{[\s\S]*?background-color:\s*var\(--hub-ink\);/
  );

  // D7: protected block (lines 18..197 of pre-glass globals.css) must be byte-identical to immutable baseline 3571bcaf & SHA-256
  const repoRoot = path.resolve(FRONTEND_ROOT, '..');
  const curGlobals = globalsCss.replace(/\r\n/g, '\n');

  const protectedStartMarker = 'dialog.product-quickview[open]';
  const marker = '/* ── Option B: Seamless Continuous Dual-Tray Catalog Card ── */';
  const baselineEndMarker = '/* ── Option B Unified Hub Surfaces, Controls & Rails ── */';
  const glassEndMarker = '/* ── Warm Glassmorphism Hub Surfaces, Controls & Rails ── */';

  const curStartIdx = curGlobals.indexOf(protectedStartMarker);
  const curEndIdx = curGlobals.indexOf(glassEndMarker);
  assert.ok(curStartIdx !== -1 && curEndIdx > curStartIdx, 'Protected block markers must exist in globals.css');

  const curProtected = curGlobals.slice(curStartIdx, curEndIdx);
  assert.ok(curProtected.includes(marker));

  const curProtectedSha256 = createHash('sha256').update(curProtected, 'utf8').digest('hex');
  assert.equal(
    curProtectedSha256,
    PROTECTED_BLOCK_SHA256,
    'Protected Option B catalog card block in globals.css must match pinned pre-glass SHA-256 byte-for-byte'
  );

  // Self-verify 1-byte sensitivity: flipping a single byte MUST break the hash
  const mutatedProtected =
    (curProtected[0] === 'd' ? 'D' : 'd') + curProtected.slice(1);
  assert.notEqual(
    createHash('sha256').update(mutatedProtected, 'utf8').digest('hex'),
    PROTECTED_BLOCK_SHA256
  );

  const baselineGlobals = execFileSync(
    'git',
    ['show', `${PRE_GLASS_BASELINE_COMMIT}:frontend/app/globals.css`],
    {
      cwd: repoRoot,
      encoding: 'utf8',
    }
  ).replace(/\r\n/g, '\n');
  const baseStartIdx = baselineGlobals.indexOf(protectedStartMarker);
  const baseEndIdx = baselineGlobals.indexOf(baselineEndMarker);
  assert.ok(baseStartIdx !== -1 && baseEndIdx > baseStartIdx, 'Baseline commit markers missing');
  const baselineProtected = baselineGlobals.slice(baseStartIdx, baseEndIdx);
  assert.equal(
    curProtected,
    baselineProtected,
    `Protected Option B catalog card block in globals.css must be byte-identical to pre-glass commit ${PRE_GLASS_BASELINE_COMMIT}`
  );
});

test('Part E.2 — WCAG 2.1 worst-stop math for --glass-ink*, all 8 --accent-* icons vs slotOverWorst, WhatsApp >= 4.5:1 on glassOverWorst & cream pill, and lib/hub/glass.ts mapping', () => {
  // Worst allowed --brand-safe has luminance <= 0.1833 (neutral equivalent ~#767676)
  const bgDeep = '#141210';
  const worstBrandSafe = '#767676';
  assert.ok(1.05 / (hexLuminance(worstBrandSafe) + 0.05) >= 4.5);

  // D3 max 22% stop mixed with bgDeep, then D4 6% white glass, then 10% glass/slot hover
  const worstStop = blendHex(bgDeep, worstBrandSafe, 0.22);
  const glassOverWorst = blendHex(worstStop, '#FFFFFF', 0.06);
  const slotOverWorst = blendHex(glassOverWorst, '#FFFFFF', 0.10);

  // Ink pairs >= 4.5:1 over worst glass stop
  assert.ok(wcagContrast(EXPECTED_GLASS_TOKENS['--glass-ink'], glassOverWorst) >= 4.5);
  assert.ok(wcagContrast(EXPECTED_GLASS_TOKENS['--glass-ink-2'], glassOverWorst) >= 4.5);

  // Every --accent-* must clear >= 3.0:1 against worst real icon-slot background (slotOverWorst)
  for (const [token, hex] of Object.entries(EXPECTED_ACCENT_TOKENS)) {
    const ratio = wcagContrast(hex, slotOverWorst);
    assert.ok(
      ratio >= 3.0,
      `${token} (${hex}) contrast vs worst icon slot (${slotOverWorst}) is ${ratio.toFixed(2)} (< 3.0)`
    );
  }

  // WhatsApp green must clear >= 4.5:1 over glassOverWorst AND inside cream primary button (#1C1917)
  assert.ok(wcagContrast(EXPECTED_ACCENT_TOKENS['--accent-whatsapp'], glassOverWorst) >= 4.5);
  assert.ok(wcagContrast(EXPECTED_ACCENT_TOKENS['--accent-whatsapp'], '#1C1917') >= 4.5);

  // Pure helper contract: all 8 AccentKeys mapped + fallback to 'web'
  const expectedCases: Array<[string, AccentKey]> = [
    ['whatsapp', 'whatsapp'],
    ['Canal WhatsApp', 'whatsapp'],
    ['Instagram', 'instagram'],
    ['Facebook', 'facebook'],
    ['YouTube', 'youtube'],
    ['Pinterest', 'pinterest'],
    ['twitter', 'x'],
    ['X', 'x'],
    ['TikTok', 'tiktok'],
    ['Tienda Online', 'web'],
    ['https://box.com/share/abc', 'web'],
    ['https://dropbox.com/s/xyz', 'web'],
    ['https://x.com/bodegamtr', 'x'],
    ['', 'web'],
  ];
  for (const [input, expected] of expectedCases) {
    assert.equal(accentForNetwork(input), expected);
    assert.deepEqual(accentStyle(expected), { color: `var(${ACCENT_TOKEN[expected]})` });
  }
});

const BANNED_D8_UTILITIES_RE =
  /(?:pink|blue|red|indigo|green|purple|sky|emerald)-\d+|\bbg-black\b|\bbg-zinc-950\b|\bshadow-|\bblur-\[/;
const EMOJI_RE = /\p{Extended_Pictographic}/u;
const BANNED_ECOMMERCE_RE = /\b(?:carrito|checkout|addToCart)\b/i;

test('Part F — Header/modules/promos apply .hub-glass-header and .hub-section, isolate accentStyle to <svg> only, keep container depth <= 1, and preserve D6/D7/D8 invariants', () => {
  const hubDir = path.join(FRONTEND_ROOT, 'components', 'hub');
  const componentFiles = [
    'icons.tsx',
    'HubHeader.tsx',
    'HubSocialRow.tsx',
    'HubNewsRail.tsx',
    'HubAdvisors.tsx',
    'HubLinks.tsx',
    'HubLocation.tsx',
  ].map((f) => path.join(hubDir, f));

  const clientPagePath = path.join(FRONTEND_ROOT, 'app', '[comercio]', 'ClientPage.tsx');
  const allFase2Targets = [...componentFiles, clientPagePath];

  for (const filePath of allFase2Targets) {
    const src = fs.readFileSync(filePath, 'utf8');
    const rel = path.relative(FRONTEND_ROOT, filePath);

    assert.equal(BANNED_D8_UTILITIES_RE.test(src), false, `Banned utility in ${rel}`);
    assert.equal(EMOJI_RE.test(src), false, `Forbidden emoji in ${rel}`);
    assert.equal(BANNED_ECOMMERCE_RE.test(src), false, `Forbidden e-commerce term in ${rel}`);
    assert.equal(/backdrop-blur/i.test(src), false, `Tailwind backdrop-blur forbidden in ${rel} (use .hub-section/.hub-glass-header)`);

    // Zero inline style color outside accentStyle(...) (allow ClientPage <main> CSS custom property root map `--theme`/`--brand-safe`)
    const styleColorMatches = src.match(/style=\{\{[^}]*\bcolor\s*:[^}]*\}\}/g) || [];
    assert.equal(
      styleColorMatches.length,
      0,
      `Inline color style literal forbidden in ${rel}: use accentStyle(...) only`
    );

    // Zero Tailwind border classes or hex literals inside components/hub/*
    if (filePath.startsWith(hubDir)) {
      assert.equal(/#[0-9a-fA-F]{3,6}\b/.test(src), false, `Inline hex literal forbidden in ${rel}`);
      assert.equal(/\bborder(?:-[tblrxy])?(?:-\S+)?\b/.test(src), false, `Border utility forbidden in ${rel}`);
    }

    // Zero dangerouslySetInnerHTML outside safeJsonLd
    const dangerMatches = src.match(/dangerouslySetInnerHTML[\s\S]{0,60}/g) || [];
    for (const dm of dangerMatches) {
      assert.match(dm, /dangerouslySetInnerHTML=\{\{\s*__html:\s*safeJsonLd\(/);
    }
  }

  // Every accentStyle(...) call inside icons.tsx MUST live inside an <svg ...> opening tag (never on <span>, <a>, <div>, <p>, <button>)
  const iconsSrc = fs.readFileSync(path.join(hubDir, 'icons.tsx'), 'utf8');
  const accentOccurrences = Array.from(iconsSrc.matchAll(/accentStyle\(/g));
  assert.ok(accentOccurrences.length >= 4, 'icons.tsx must apply accentStyle across WhatsApp/Globe/Pin/Social SVGs');
  for (const match of accentOccurrences) {
    const idx = match.index ?? 0;
    const tagStart = iconsSrc.lastIndexOf('<', idx);
    assert.ok(
      iconsSrc.slice(tagStart, tagStart + 4) === '<svg',
      `accentStyle(...) in icons.tsx must attach strictly to <svg>, found near "${iconsSrc.slice(tagStart, tagStart + 30)}"`
    );
  }

  // Ensure none of the 6 module JSX files pass style={...} to text/container elements
  for (const name of [
    'HubHeader.tsx',
    'HubSocialRow.tsx',
    'HubNewsRail.tsx',
    'HubAdvisors.tsx',
    'HubLinks.tsx',
    'HubLocation.tsx',
  ]) {
    const src = fs.readFileSync(path.join(hubDir, name), 'utf8');
    assert.equal(/\bstyle=/.test(src), false, `${name} should delegate icon colors to icons.tsx <svg>, not style containers/labels`);
    assert.match(src, /Pick<\s*PublicHubData\s*,/, `${name} must narrow props via Pick<PublicHubData, ...>`);
    assert.equal(/\.\.\.\s*data\b/.test(src), false, `${name} must not spread data`);
  }

  assert.match(fs.readFileSync(path.join(hubDir, 'HubHeader.tsx'), 'utf8'), /\bhub-glass-header\b/);
  for (const secFile of ['HubSocialRow.tsx', 'HubNewsRail.tsx', 'HubAdvisors.tsx', 'HubLinks.tsx', 'HubLocation.tsx']) {
    assert.match(fs.readFileSync(path.join(hubDir, secFile), 'utf8'), /\bhub-section\b/);
  }
  assert.match(fs.readFileSync(path.join(hubDir, 'HubNewsRail.tsx'), 'utf8'), /accented/);
  assert.match(fs.readFileSync(path.join(hubDir, 'HubAdvisors.tsx'), 'utf8'), /accented/);
  assert.match(fs.readFileSync(path.join(hubDir, 'HubLocation.tsx'), 'utf8'), /accented/);
  assert.match(fs.readFileSync(path.join(hubDir, 'HubLinks.tsx'), 'utf8'), /accentForNetwork/);
});

test('Part G — ProductQuickView and /p/[slug] keep cream surfaces without backdrop-filter blur, align radius/border & ::backdrop with --glass-border/--hub-bg-deep, accent only WhatsApp <svg>, and preserve D6', () => {
  const quickViewSrc = fs.readFileSync(
    path.join(FRONTEND_ROOT, 'app', '[comercio]', 'ProductQuickView.tsx'),
    'utf8'
  );
  const bridgeSrc = fs.readFileSync(
    path.join(FRONTEND_ROOT, 'app', 'p', '[slug]', 'page.tsx'),
    'utf8'
  );
  const globalsCss = fs.readFileSync(
    path.join(FRONTEND_ROOT, 'app', 'globals.css'),
    'utf8'
  );

  // Cream section aligned with glass radius & --glass-border; dialog backdrop uses translucent --hub-bg-deep without blur
  assert.match(
    globalsCss,
    /\.hub-section-cream\s*\{[\s\S]*?border-radius:\s*1\.25rem;[\s\S]*?border:\s*1px solid var\(--glass-border\);/
  );
  assert.match(
    globalsCss,
    /dialog\.product-quickview::backdrop\s*\{\s*background-color:\s*rgba\(20,\s*18,\s*16,\s*0\.84\);/
  );
  assert.equal(
    /\.hub-section-cream[^}]*backdrop-filter/i.test(globalsCss),
    false,
    '.hub-section-cream must never declare backdrop-filter'
  );
  assert.equal(
    /backdrop\s*\{[^}]*backdrop-filter/i.test(globalsCss),
    false,
    'dialog ::backdrop must not declare backdrop-filter'
  );

  for (const [name, src] of [
    ['ProductQuickView.tsx', quickViewSrc],
    ['app/p/[slug]/page.tsx', bridgeSrc],
  ] as const) {
    assert.match(src, /\bhub-section-cream\b/, `${name} missing .hub-section-cream`);
    assert.match(src, /\bhub-pill-primary\b/, `${name} missing .hub-pill-primary`);
    assert.match(src, /\bhub-link-quiet\b/, `${name} missing .hub-link-quiet`);
    assert.match(src, /<WhatsappMonoIcon[^>]*\baccented\b/, `${name} WhatsApp primary CTA must pass accented to <WhatsappMonoIcon>`);
    assert.equal(/backdrop-blur|backdrop-filter|\bhub-section\b(?![-a-z])|\bhub-glass-header\b/.test(src), false, `${name} must not apply blur classes on cream cards`);
    assert.equal(BANNED_D8_UTILITIES_RE.test(src), false, `Forbidden D8 utility in ${name}`);
    assert.equal(EMOJI_RE.test(src), false, `Emoji found in ${name}`);
    assert.equal(BANNED_ECOMMERCE_RE.test(src), false, `E-commerce term found in ${name}`);
    assert.equal(/\bstyle=/.test(src), false, `${name} must delegate SVG accent via icons.tsx, no inline style`);
  }

  // Background around /p/[slug] uses .hub-page warm halo
  assert.match(bridgeSrc, /\bhub-page\b/);

  // D6 invariants re-verified directly in Part G
  assert.match(quickViewSrc, /<dialog\b/);
  assert.match(quickViewSrc, /\.showModal\(\)/);
  assert.match(quickViewSrc, /closedby:\s*'any'/);
  assert.match(quickViewSrc, /'closedBy' in HTMLDialogElement\.prototype/);
  assert.match(quickViewSrc, /Al por mayor/);
  assert.match(quickViewSrc, /buildWhatsappLink/);
  assert.equal(quickViewSrc.includes('dangerouslySetInnerHTML'), false);

  assert.match(bridgeSrc, /export const revalidate = 3600;/);
  assert.equal(bridgeSrc.includes('generateStaticParams'), false);
  assert.match(bridgeSrc, /dangerouslySetInnerHTML=\{\{\s*__html:\s*safeJsonLd\(/);
  assert.match(bridgeSrc, /rel="noopener noreferrer nofollow"/);
});
