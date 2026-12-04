import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { BANNED_COPY, HUB_COPY } from '../microcopy';

const FRONTEND_ROOT = path.resolve(process.cwd());
const EMOJI_RE = /\p{Extended_Pictographic}/u;

const EXPECTED_HUB_TOKENS = {
  '--hub-bg-deep': '#141210',
  '--hub-carbon': '#1C1A19',
  '--hub-cream': '#FAF7F2',
  '--hub-stone': '#EFEBE3',
  '--hub-ink': '#1C1917',
  '--hub-ink-2': '#57534E',
  '--hub-ink-on-dark-2': '#B8B0A6',
  '--hub-available': '#047857',
  '--hub-hairline-dark': 'rgba(255, 255, 255, 0.08)',
} as const;

const RETIRED_BOXY_TOKENS = [
  '#857D73',
  '#DED7CB',
  '#E5DFD4',
  '#D6CFC4',
  '#E6E2DC',
  'hub-cream-input-box',
  'hub-cream-results-box',
] as const;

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
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

test('Part A.1 — globals.css declares exact D1 --hub-* tokens, required utilities, and zero shimmer/@keyframes/box-shadow/retired tokens', () => {
  const globalsCss = fs.readFileSync(
    path.join(FRONTEND_ROOT, 'app', 'globals.css'),
    'utf8'
  );

  assert.equal(EMOJI_RE.test(globalsCss), false, 'globals.css must contain zero emojis');
  assert.equal(
    /shimmer|@keyframes|box-shadow/i.test(globalsCss),
    false,
    'globals.css must never contain shimmer, @keyframes, or box-shadow'
  );

  for (const retired of RETIRED_BOXY_TOKENS) {
    assert.equal(
      globalsCss.toUpperCase().includes(retired.toUpperCase()),
      false,
      `Retired token "${retired}" must not appear in globals.css`
    );
  }

  // Verify exact 9 --hub-* custom properties declared in :root (no extra invented --hub-* variables)
  const declaredVarMatches: RegExpExecArray[] = [];
  const varRe = /(--hub-[a-z0-9-]+)\s*:\s*([^;]+);/g;
  let varMatch: RegExpExecArray | null;
  while ((varMatch = varRe.exec(globalsCss)) !== null) {
    declaredVarMatches.push(varMatch);
  }
  const declaredMap = Object.fromEntries(
    declaredVarMatches.map((m: RegExpExecArray) => [m[1], m[2].trim()])
  );
  assert.deepEqual(declaredMap, EXPECTED_HUB_TOKENS);

  // Verify required surface, row, pill, link, tab, and rail classes exist
  const requiredSelectors = [
    '.hub-section',
    '.hub-section-cream',
    '.hub-divider',
    '.hub-row',
    '.hub-pill',
    '.hub-pill-primary',
    '.hub-link-quiet',
    '.hub-tab',
    '.hub-tab[aria-selected="true"]',
    '.hub-rail',
  ];
  for (const sel of requiredSelectors) {
    assert.ok(globalsCss.includes(sel), `Expected selector ${sel} in globals.css`);
  }

  // Verify rail native snap + overscroll containment
  assert.match(globalsCss, /\.hub-rail\s*\{[\s\S]*?scroll-snap-type:\s*x mandatory;/);
  assert.match(globalsCss, /\.hub-rail\s*\{[\s\S]*?overscroll-behavior-x:\s*contain;/);
  assert.match(globalsCss, /\.hub-rail\s*>\s*\*\s*\{[\s\S]*?scroll-snap-align:\s*start;/);

  // Verify forced-colors and prefers-reduced-motion coverage
  const forcedBlock = globalsCss.split('@media (forced-colors: active)')[1] || '';
  assert.match(forcedBlock, /background-color:\s*Canvas;/);
  assert.match(forcedBlock, /color:\s*CanvasText;/);
  assert.match(forcedBlock, /border:\s*1px solid ButtonText;/);
  assert.match(forcedBlock, /\.hub-tab\[aria-selected="true"\][\s\S]*?background-color:\s*Highlight;/);
  assert.match(forcedBlock, /\.hub-tab\[aria-selected="true"\][\s\S]*?color:\s*HighlightText;/);
  assert.match(forcedBlock, /outline:\s*2px solid Highlight;/);

  const reducedMotionBlock = globalsCss.split('@media (prefers-reduced-motion: reduce)')[1] || '';
  assert.match(reducedMotionBlock, /scroll-behavior:\s*auto;/);
  assert.match(reducedMotionBlock, /transition:\s*none;/);
});

test('Part A.2 — WCAG 2.1 contrast verification across all real token pairs and dual-focus ADR ruling', () => {
  const T = EXPECTED_HUB_TOKENS;

  // Text pairs (>= 4.5:1)
  assert.ok(wcagContrast(T['--hub-cream'], T['--hub-bg-deep']) >= 4.5);
  assert.ok(wcagContrast(T['--hub-ink-on-dark-2'], T['--hub-bg-deep']) >= 4.5);
  assert.ok(wcagContrast(T['--hub-cream'], T['--hub-carbon']) >= 4.5);
  assert.ok(wcagContrast(T['--hub-ink-on-dark-2'], T['--hub-carbon']) >= 4.5);
  assert.ok(wcagContrast(T['--hub-ink'], T['--hub-cream']) >= 4.5);
  assert.ok(wcagContrast(T['--hub-ink-2'], T['--hub-cream']) >= 4.5);
  assert.ok(wcagContrast(T['--hub-ink'], T['--hub-stone']) >= 4.5);
  assert.ok(wcagContrast(T['--hub-ink-2'], T['--hub-stone']) >= 4.5);

  // Active tab & pill text contrast (>= 4.5:1) + active tab surface boundary vs carbon (>= 3.0:1)
  assert.ok(wcagContrast(T['--hub-ink'], T['--hub-cream']) >= 4.5);
  assert.ok(wcagContrast(T['--hub-cream'], T['--hub-ink']) >= 4.5);
  assert.ok(wcagContrast(T['--hub-cream'], T['--hub-carbon']) >= 3.0);

  // Availability token: >= 4.5:1 on cream (text + dot); >= 3.0:1 on carbon/bg-deep (dot only, < 4.5 for text)
  assert.ok(wcagContrast(T['--hub-available'], T['--hub-cream']) >= 4.5);
  assert.ok(wcagContrast(T['--hub-available'], T['--hub-carbon']) >= 3.0);
  assert.ok(wcagContrast(T['--hub-available'], T['--hub-bg-deep']) >= 3.0);
  assert.ok(
    wcagContrast(T['--hub-available'], T['--hub-carbon']) < 4.5,
    '--hub-available on carbon is exclusively a non-text indicator dot (never text)'
  );

  // Focus ring pairs (>= 3.0:1): --hub-cream on dark surfaces, --brand-safe / --hub-ink on cream
  assert.ok(wcagContrast(T['--hub-cream'], T['--hub-carbon']) >= 3.0);
  assert.ok(wcagContrast(T['--hub-cream'], T['--hub-bg-deep']) >= 3.0);
  assert.ok(wcagContrast(T['--hub-ink'], T['--hub-cream']) >= 3.0);
  // Worst-case --brand-safe allowed by resolveSafeBrandAccent (4.5:1 vs #FFFFFF -> luminance <= 0.1833)
  const worstBrandSafeContrastOnCream = (hexLuminance(T['--hub-cream']) + 0.05) / (0.18334 + 0.05);
  assert.ok(worstBrandSafeContrastOnCream >= 3.0);

  // Explicitly register brand-safe fallback (#1C1917) on carbon (#1C1A19) as FORBIDDEN (< 3.0:1)
  assert.ok(
    wcagContrast(T['--hub-ink'], T['--hub-carbon']) < 1.5,
    'Fallback --brand-safe (#1C1917) has 1.01:1 contrast on carbon and is forbidden for dark focus/state'
  );

  // Negative CSS test: no :focus-visible rule outside .hub-section-cream may reference --brand-safe
  const globalsCss = fs.readFileSync(
    path.join(FRONTEND_ROOT, 'app', 'globals.css'),
    'utf8'
  );
  const baseCss = globalsCss.split('@media (prefers-contrast: more)')[0];
  const ruleBlocks = baseCss.match(/[^{}]+\{[^{}]*\}/g) || [];
  for (const block of ruleBlocks) {
    const [rawSelectors, rawBody] = block.split('{');
    if (!rawSelectors.includes(':focus-visible')) continue;
    const selectors = rawSelectors
      .split(',')
      .map((s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').trim())
      .filter(Boolean);
    const allInsideCream = selectors.every((s: string) =>
      s.startsWith('.hub-section-cream ')
    );
    if (!allInsideCream) {
      assert.equal(
        rawBody.includes('--brand-safe'),
        false,
        `Dark/base :focus-visible selector "${selectors.join(', ')}" must not reference --brand-safe`
      );
    }
  }
});

test('Part A.3 — HUB_COPY and BANNED_COPY match exact D5 closed microcopy contract', () => {
  assert.deepEqual(HUB_COPY, {
    catalogCta: 'Ver todo el catalogo',
    viewInCatalog: 'Ver en el catalogo',
    whatsapp: 'Escribir por WhatsApp',
    advisors: 'Asesores',
    links: 'Enlaces',
    website: 'Sitio web',
    news: 'Novedades',
    location: 'Donde estamos',
    directions: 'Como llegar',
    noImage: 'Sin imagen',
  });

  for (const val of Object.values(HUB_COPY)) {
    assert.equal(EMOJI_RE.test(val), false);
    assert.equal(/[&→]|->/.test(val), false, `HUB_COPY value "${val}" must not contain & or arrows`);
  }

  assert.equal(BANNED_COPY.length, 14);
  assert.ok(BANNED_COPY.includes('Concentrador oficial'));
  assert.ok(BANNED_COPY.includes('Abrir ficha compartible'));
  assert.ok(BANNED_COPY.includes('Buscar mas productos y ver asesores en 1-a.store'));
  assert.ok(BANNED_COPY.includes('Ver referencia en catalogo externo'));
});

const BANNED_UTILITIES_RE =
  /(?:pink|blue|red|indigo|green|purple|sky|emerald)-\d+|\bbg-black\b|\bbg-zinc-950\b|\bshadow-|\bblur-\[/;
const BANNED_ECOMMERCE_RE = /\b(?:carrito|checkout|addToCart)\b/i;

function extractCatalogCardBlock(clientPageSource: string): string {
  const startMarker = '{/* ── OPTION B: SEAMLESS DUAL-TRAY CATALOG & SEARCH CARD ── */}';
  const startIdx = clientPageSource.indexOf(startMarker);
  assert.ok(startIdx !== -1, 'Could not locate .hub-catalog-card marker in ClientPage.tsx');
  const openDivIdx = clientPageSource.indexOf('<div className="hub-catalog-card', startIdx);
  assert.ok(openDivIdx !== -1, 'Could not locate <div className="hub-catalog-card');

  let depth = 0;
  const tagRe = /<\/?div\b[^>]*>/g;
  tagRe.lastIndex = openDivIdx;
  let m: RegExpExecArray | null;
  while ((m = tagRe.exec(clientPageSource)) !== null) {
    const token = m[0];
    if (token.startsWith('</div')) {
      depth -= 1;
      if (depth === 0) {
        return clientPageSource
          .slice(startIdx, m.index + token.length)
          .replace(/\r\n/g, '\n');
      }
    } else if (!token.endsWith('/>')) {
      depth += 1;
    }
  }
  assert.fail('Unbalanced <div> inside .hub-catalog-card');
}

test('Part B — Hub modules & ClientPage enforce D1/D3/D4/D5/D6: zero neon/shadow/blur, zero BANNED_COPY, border depth <= 1, Pick<PublicHubData> props, and protected files untouched', () => {
  const hubComponentNames = [
    'HubHeader.tsx',
    'HubSocialRow.tsx',
    'HubNewsRail.tsx',
    'HubAdvisors.tsx',
    'HubLinks.tsx',
    'HubLocation.tsx',
  ];

  const fase2Files = [
    path.join(FRONTEND_ROOT, 'app', '[comercio]', 'ClientPage.tsx'),
    path.join(FRONTEND_ROOT, 'app', 'layout.tsx'),
    path.join(FRONTEND_ROOT, 'lib', 'commerce', 'renderHubPage.tsx'),
    path.join(FRONTEND_ROOT, 'components', 'hub', 'icons.tsx'),
    ...hubComponentNames.map((name) => path.join(FRONTEND_ROOT, 'components', 'hub', name)),
  ];

  for (const filePath of fase2Files) {
    const src = fs.readFileSync(filePath, 'utf8');
    const rel = path.relative(FRONTEND_ROOT, filePath);

    assert.equal(
      BANNED_UTILITIES_RE.test(src),
      false,
      `Forbidden color/shadow/blur utility found in ${rel}`
    );
    assert.equal(EMOJI_RE.test(src), false, `Forbidden emoji found in ${rel}`);
    assert.equal(
      BANNED_ECOMMERCE_RE.test(src),
      false,
      `Forbidden e-commerce term found in ${rel}`
    );

    const normalizedText = src.replace(/&amp;/g, '&').toLowerCase();
    for (const phrase of BANNED_COPY) {
      assert.equal(
        normalizedText.includes(phrase.toLowerCase()),
        false,
        `Banned phrase "${phrase}" found in ${rel}`
      );
    }

    // Zero dangerouslySetInnerHTML except safeJsonLd
    const dangerousMatches = src.match(/dangerouslySetInnerHTML[\s\S]{0,60}/g) || [];
    for (const dm of dangerousMatches) {
      assert.match(
        dm,
        /dangerouslySetInnerHTML=\{\{\s*__html:\s*safeJsonLd\(/,
        `Unsanitized dangerouslySetInnerHTML in ${rel}`
      );
    }

    // Zero spread of data prop
    assert.equal(
      /\.\.\.\s*data\b/.test(src),
      false,
      `Object spread of data is forbidden in ${rel}`
    );
  }

  // Verify each of the 6 components uses Pick<PublicHubData, K> and zero Tailwind border classes (max border depth <= 1)
  for (const name of hubComponentNames) {
    const compPath = path.join(FRONTEND_ROOT, 'components', 'hub', name);
    const compSrc = fs.readFileSync(compPath, 'utf8');
    assert.match(
      compSrc,
      /Pick<\s*PublicHubData\s*,/,
      `${name} must type its data prop via Pick<PublicHubData, K>`
    );
    assert.equal(
      /\bborder(?:-[tblrxy])?(?:-\S+)?\b/.test(compSrc),
      false,
      `${name} must not add nested Tailwind border classes (surface/divider depth <= 1)`
    );
    assert.equal(
      /#[0-9a-fA-F]{3,6}\b/.test(compSrc),
      false,
      `${name} must consume --hub-* CSS classes, not inline hex literals`
    );
  }

  // Verify HubNewsRail has no "Canal" badge pill and uses .hub-rail
  const newsSrc = fs.readFileSync(
    path.join(FRONTEND_ROOT, 'components', 'hub', 'HubNewsRail.tsx'),
    'utf8'
  );
  assert.match(newsSrc, /\bhub-rail\b/);
  assert.match(newsSrc, /HUB_COPY\.news/);
  assert.equal(/>\s*Canal\s*</i.test(newsSrc), false);

  // Verify HUB_COPY consumption in HubAdvisors, HubLinks, HubLocation
  const advisorsSrc = fs.readFileSync(
    path.join(FRONTEND_ROOT, 'components', 'hub', 'HubAdvisors.tsx'),
    'utf8'
  );
  assert.match(advisorsSrc, /HUB_COPY\.advisors/);
  assert.match(advisorsSrc, /HUB_COPY\.whatsapp/);
  assert.match(advisorsSrc, /\bhub-tab\b/);
  assert.match(advisorsSrc, /\bhub-row\b/);

  const linksSrc = fs.readFileSync(
    path.join(FRONTEND_ROOT, 'components', 'hub', 'HubLinks.tsx'),
    'utf8'
  );
  assert.match(linksSrc, /HUB_COPY\.links/);
  assert.match(linksSrc, /HUB_COPY\.website/);

  const locSrc = fs.readFileSync(
    path.join(FRONTEND_ROOT, 'components', 'hub', 'HubLocation.tsx'),
    'utf8'
  );
  assert.match(locSrc, /HUB_COPY\.location/);
  assert.match(locSrc, /HUB_COPY\.directions/);

  // Verify protected files have zero git diff vs HEAD, and .hub-catalog-card in ClientPage.tsx is byte-identical to HEAD
  const repoRoot = path.resolve(FRONTEND_ROOT, '..');
  const protectedPaths = [
    'frontend/app/[comercio]/EcometriResults.tsx',
    'frontend/app/[comercio]/VisualSearchTrigger.tsx',
    'frontend/app/[comercio]/VisualSearchPanel.tsx',
    'frontend/lib/commerce/publicHub.ts',
    'frontend/next.config.mjs',
    'frontend/middleware.ts',
  ];
  const diffOut = execFileSync(
    'git',
    ['diff', '--name-only', 'HEAD', '--', ...protectedPaths],
    { cwd: repoRoot, encoding: 'utf8' }
  ).trim();
  assert.equal(diffOut, '', `Protected files must have zero git diff, got: ${diffOut}`);

  const headClientPage = execFileSync(
    'git',
    ['show', 'HEAD:frontend/app/[comercio]/ClientPage.tsx'],
    { cwd: repoRoot, encoding: 'utf8' }
  );
  const currentClientPage = fs.readFileSync(
    path.join(FRONTEND_ROOT, 'app', '[comercio]', 'ClientPage.tsx'),
    'utf8'
  );
  assert.equal(
    extractCatalogCardBlock(currentClientPage),
    extractCatalogCardBlock(headClientPage),
    '.hub-catalog-card block in ClientPage.tsx must remain byte-identical to HEAD'
  );
});

function walkSourceFiles(dir: string, acc: string[] = []): string[] {
  if (!fs.existsSync(dir)) return acc;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === '__tests__' || entry.name === 'node_modules' || entry.name === '.next') {
        continue;
      }
      walkSourceFiles(full, acc);
    } else if (/\.(?:ts|tsx)$/.test(entry.name) && entry.name !== 'microcopy.ts') {
      acc.push(full);
    }
  }
  return acc;
}

test('Part D — tailwind.config.js content globs scan every directory that holds JSX with utility classes', () => {
  const tailwindCfg = fs.readFileSync(path.join(FRONTEND_ROOT, 'tailwind.config.js'), 'utf8');
  assert.match(tailwindCfg, /\.\/app\/\*\*\/\*\.\{[^}]*tsx[^}]*\}/);
  assert.match(
    tailwindCfg,
    /\.\/components\/\*\*\/\*\.\{[^}]*tsx[^}]*\}/,
    'components/** must be scanned or hub utility classes (w-*, h-*, flex) are purged and avatars render at intrinsic size'
  );

  // Every dir under frontend/ (excluding tooling) that contains .tsx files must be covered by a content glob
  const dirsWithTsx = new Set<string>();
  for (const entry of fs.readdirSync(FRONTEND_ROOT, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    if (['node_modules', '.next', 'scripts', 'public'].includes(entry.name)) continue;
    const stack = [path.join(FRONTEND_ROOT, entry.name)];
    while (stack.length) {
      const cur = stack.pop() as string;
      for (const e of fs.readdirSync(cur, { withFileTypes: true })) {
        const full = path.join(cur, e.name);
        if (e.isDirectory()) {
          if (e.name !== 'node_modules' && e.name !== '__tests__') stack.push(full);
        } else if (e.name.endsWith('.tsx')) {
          dirsWithTsx.add(entry.name);
        }
      }
    }
  }
  for (const dir of Array.from(dirsWithTsx)) {
    if (dir === 'lib') continue; // lib/commerce/renderHubPage.tsx renders only <script> + ClientPage (no utility classes)
    assert.ok(
      tailwindCfg.includes(`./${dir}/**/*`),
      `tailwind.config.js content must include ./${dir}/**/* (contains .tsx files)`
    );
  }
});

test('Part C — ProductQuickView and /p/[slug] share Option B cream surface system, reduce QuickView actions to 2, preserve D6 invariants, and leave zero BANNED_COPY repo-wide', () => {
  const quickViewPath = path.join(FRONTEND_ROOT, 'app', '[comercio]', 'ProductQuickView.tsx');
  const bridgePagePath = path.join(FRONTEND_ROOT, 'app', 'p', '[slug]', 'page.tsx');
  const quickViewSrc = fs.readFileSync(quickViewPath, 'utf8');
  const bridgePageSrc = fs.readFileSync(bridgePagePath, 'utf8');

  const sharedClasses = [
    'hub-section-cream',
    'hub-surface-stone',
    'hub-divider',
    'hub-pill-primary',
    'hub-link-quiet',
  ];

  for (const cls of sharedClasses) {
    assert.ok(
      quickViewSrc.includes(cls),
      `ProductQuickView.tsx must use shared surface/control class "${cls}"`
    );
    assert.ok(
      bridgePageSrc.includes(cls),
      `app/p/[slug]/page.tsx must use shared surface/control class "${cls}"`
    );
  }

  for (const [label, src] of [
    ['ProductQuickView.tsx', quickViewSrc],
    ['app/p/[slug]/page.tsx', bridgePageSrc],
  ] as const) {
    assert.match(src, /<dl\b/, `${label} must render specs/details as a <dl> definition list`);
    assert.match(src, /HUB_COPY\.whatsapp/, `${label} must consume HUB_COPY.whatsapp`);
    assert.match(src, /HUB_COPY\.viewInCatalog/, `${label} must consume HUB_COPY.viewInCatalog`);
    assert.match(src, /HUB_COPY\.noImage/, `${label} must consume HUB_COPY.noImage`);
    assert.equal(BANNED_UTILITIES_RE.test(src), false, `Banned utility in ${label}`);
    assert.equal(/\bzinc-9\d{2}\b|\bwhite\//.test(src), false, `Legacy dark zinc/white alpha in ${label}`);
    assert.equal(/#[0-9a-fA-F]{3,6}\b/.test(src), false, `Inline hex literal in ${label}`);
    assert.equal(
      /\bborder(?:-[tblrxy])?(?:-\S+)?\b/.test(src),
      false,
      `${label} must not nest bordered boxes`
    );
    assert.equal(EMOJI_RE.test(src), false, `Emoji found in ${label}`);
    assert.equal(BANNED_ECOMMERCE_RE.test(src), false, `E-commerce term found in ${label}`);
  }

  assert.match(bridgePageSrc, /HUB_COPY\.catalogCta/);

  // D6 invariants on ProductQuickView.tsx
  assert.match(quickViewSrc, /<dialog\b/);
  assert.match(quickViewSrc, /\.showModal\(\)/);
  assert.match(quickViewSrc, /closedby:\s*'any'/);
  assert.match(quickViewSrc, /'closedBy' in HTMLDialogElement\.prototype/);
  assert.match(quickViewSrc, /Al por mayor/);
  assert.match(quickViewSrc, /buildWhatsappLink/);
  assert.equal(quickViewSrc.includes('dangerouslySetInnerHTML'), false);
  assert.equal(/<Link\b/.test(quickViewSrc), false, 'QuickView must not render a duplicate Link button to /p/<slug>');
  assert.equal(quickViewSrc.includes('Abrir ficha compartible'), false);

  // D6 invariants on app/p/[slug]/page.tsx
  assert.match(bridgePageSrc, /export const revalidate = 3600;/);
  assert.equal(bridgePageSrc.includes('generateStaticParams'), false);
  assert.match(bridgePageSrc, /dangerouslySetInnerHTML=\{\{\s*__html:\s*safeJsonLd\(/);
  assert.match(bridgePageSrc, /rel="noopener noreferrer nofollow"/);
  assert.match(bridgePageSrc, /product\.imageUrl/);
  assert.match(bridgePageSrc, /product\.availability/);
  assert.match(bridgePageSrc, /product\.brand/);
  assert.match(bridgePageSrc, /product\.modelRef/);
  assert.match(bridgePageSrc, /product\.sku/);
  assert.match(bridgePageSrc, /formatCop\(product\.priceCop\)/);
  assert.match(bridgePageSrc, /formatCop\(product\.wholesalePrice\)/);
  assert.match(bridgePageSrc, /product\.description/);

  // Repo-wide sweep: ZERO BANNED_COPY across all non-test frontend source files
  const allSrcFiles = [
    ...walkSourceFiles(path.join(FRONTEND_ROOT, 'app')),
    ...walkSourceFiles(path.join(FRONTEND_ROOT, 'components')),
    ...walkSourceFiles(path.join(FRONTEND_ROOT, 'lib')),
  ];
  for (const f of allSrcFiles) {
    const content = fs.readFileSync(f, 'utf8').replace(/&amp;/g, '&').toLowerCase();
    const rel = path.relative(FRONTEND_ROOT, f);
    for (const banned of BANNED_COPY) {
      assert.equal(
        content.includes(banned.toLowerCase()),
        false,
        `Banned copy "${banned}" found in ${rel}`
      );
    }
  }
});
