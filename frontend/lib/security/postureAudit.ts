import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export interface PostureAuditResult {
  ok: boolean;
  checkedFiles: number;
  checks: string[];
  violations: string[];
}

const DEAD_PATHS_RELATIVE_TO_FRONTEND = [
  'app/management',
  'app/[comercio]/superadmin',
  'app/[comercio]/inventory',
  'app/[comercio]/caja',
  'app/[comercio]/analytics',
  'app/[comercio]/catalogo',
  'app/[comercio]/producto',
  'app/actions',
  'app/api/check-doc',
  'app/api/fix-images',
  'app/api/dispatch',
  'app/api/catalog',
  'lib/superAdminAuth.ts',
  'lib/firebaseClient.ts',
];

const RSC_NO_SPREAD_FILES = [
  'app/page.tsx',
  'app/[comercio]/page.tsx',
  'app/p/[slug]/page.tsx',
  'lib/commerce/publicHub.ts',
  'lib/commerce/renderHubPage.tsx',
];

function walkSourceFiles(dir: string, out: string[] = []): string[] {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === '.next' || entry.name === '.git') {
      continue;
    }
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkSourceFiles(full, out);
    } else if (/\.(?:ts|tsx|js|mjs|json|rules)$/i.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');
}

/**
 * Pure filesystem & configuration security posture audit (FASE_4 Task 2).
 * Executes zero network calls and fails closed on any policy violation.
 */
export async function verifySecurityPosture(
  frontendRoot: string
): Promise<PostureAuditResult> {
  const repoRoot = path.resolve(frontendRoot, '..');
  const violations: string[] = [];
  const checks: string[] = [];

  // 1. Dead/legacy routes and files must NOT exist
  for (const rel of DEAD_PATHS_RELATIVE_TO_FRONTEND) {
    const abs = path.join(frontendRoot, ...rel.split('/'));
    if (fs.existsSync(abs)) {
      violations.push(`DEAD_ROUTE_EXISTS: ${rel}`);
    }
  }
  checks.push('dead_routes_absent');

  // 2. Walk source tree for compromised secrets, client Firebase SDK, dangerouslySetInnerHTML, and redirect policy
  const allFiles = [
    ...walkSourceFiles(frontendRoot),
    path.join(repoRoot, 'firestore.rules'),
  ].filter((f) => fs.existsSync(f));

  const secretA = ['zmh', 'master', 'key', '9981'].join('_');
  const secretB = ['zmh', 'super', 'admin', '2026', 'secure'].join('_');

  for (const file of allFiles) {
    const raw = fs.readFileSync(file, 'utf8');
    const rel = path.relative(repoRoot, file).replace(/\\/g, '/');

    if (raw.includes(secretA) || raw.includes(secretB)) {
      violations.push(`COMPROMISED_SECRET_LITERAL: ${rel}`);
    }

    if (/from\s+['"]firebase\/(?:firestore|app|auth|storage)['"]/.test(raw)) {
      violations.push(`CLIENT_FIREBASE_SDK_IMPORT: ${rel}`);
    }

    const isTestOrScript =
      rel.includes('__tests__') ||
      rel.endsWith('postureAudit.ts') ||
      rel.endsWith('verify-security-posture.ts');

    if (!isTestOrScript) {
      // Occurrence-level check: EVERY dangerouslySetInnerHTML must wrap safeJsonLd(...)
      const codeOnly = stripComments(raw);
      const innerHtmlOccurrences = codeOnly.match(/dangerouslySetInnerHTML[\s\S]{0,120}/g) || [];
      for (const snippet of innerHtmlOccurrences) {
        if (!/^dangerouslySetInnerHTML=\{\{\s*__html:\s*safeJsonLd\(/.test(snippet)) {
          violations.push(`UNSAFE_DANGEROUSLY_SET_INNER_HTML: ${rel}`);
        }
      }

      // Ban explicit redirect:'follow' or redirect:'manual' everywhere
      if (/redirect\s*:\s*['"](?:follow|manual)['"]/.test(codeOnly)) {
        violations.push(`NON_ERROR_REDIRECT_MODE: ${rel}`);
      }
    }
  }
  checks.push('secrets_absent');
  checks.push('client_firebase_absent');
  checks.push('dangerouslySetInnerHTML_occurrence_level_safeJsonLd');

  // 3. Verify zero `...data` / `...doc` / `...rawDoc` spread in RSC hub & projector files
  for (const rel of RSC_NO_SPREAD_FILES) {
    const abs = path.join(frontendRoot, ...rel.split('/'));
    if (!fs.existsSync(abs)) {
      violations.push(`MISSING_EXPECTED_RSC_FILE: ${rel}`);
      continue;
    }
    const codeOnly = stripComments(fs.readFileSync(abs, 'utf8'));
    if (/\.\.\.\s*(?:data|doc|rawDoc|resolved\.data)\b/.test(codeOnly)) {
      violations.push(`RAW_DATA_SPREAD_IN_RSC: ${rel}`);
    }
  }
  checks.push('rsc_payload_no_spread');

  // 4. Verify every upstream server fetch in active non-client modules sets `redirect: 'error'`
  const upstreamScanDirs = [
    path.join(frontendRoot, 'app'),
    path.join(frontendRoot, 'lib', 'surtio'),
    path.join(frontendRoot, 'lib', 'security'),
    path.join(frontendRoot, 'lib', 'commerce'),
    path.join(frontendRoot, 'lib', 'catalog'),
  ];

  for (const dir of upstreamScanDirs) {
    for (const file of walkSourceFiles(dir)) {
      if (file.includes('__tests__') || file.endsWith('postureAudit.ts')) continue;
      const raw = fs.readFileSync(file, 'utf8');
      if (/^\s*['"]use client['"]/.test(raw)) continue;
      const codeOnly = stripComments(raw);
      const rel = path.relative(frontendRoot, file).replace(/\\/g, '/');

      const callRegex = /\b(?:await\s+)?(?:fetch|fetchFn|effectiveFetch)\s*\(([\s\S]{0,360}?)\)/g;
      let match: RegExpExecArray | null;
      while ((match = callRegex.exec(codeOnly)) !== null) {
        const argsBody = match[1];
        // Skip function type/signature declarations or bare identifier pass-throughs without RequestInit
        if (!argsBody.includes('{')) continue;
        if (!/redirect\s*:\s*['"]error['"]/.test(argsBody)) {
          violations.push(`UPSTREAM_FETCH_MISSING_REDIRECT_ERROR: ${rel}`);
        }
      }
    }
  }
  checks.push('upstream_fetch_redirect_error');

  // 5. Verify firestore.rules global deny-all
  const rulesPath = path.join(repoRoot, 'firestore.rules');
  if (!fs.existsSync(rulesPath)) {
    violations.push('MISSING_FIRESTORE_RULES');
  } else {
    const rulesSrc = fs.readFileSync(rulesPath, 'utf8');
    if (!/allow\s+read,\s*write:\s*if\s+false\s*;/.test(rulesSrc)) {
      violations.push('FIRESTORE_RULES_NOT_DENY_ALL');
    }
  }
  checks.push('firestore_rules_deny_all');

  // 6. Verify next.config.mjs security headers & wildcard-free CSP
  const nextCfgPath = path.join(frontendRoot, 'next.config.mjs');
  const nextMod = (await import(pathToFileURL(nextCfgPath).href)) as {
    default: {
      poweredByHeader?: boolean;
      headers?: () => Promise<Array<{ source: string; headers: Array<{ key: string; value: string }> }>>;
    };
  };
  if (nextMod.default?.poweredByHeader !== false) {
    violations.push('NEXT_CONFIG_POWERED_BY_NOT_FALSE');
  }
  const headerRules = nextMod.default?.headers ? await nextMod.default.headers() : [];
  const headerMap = new Map(
    (headerRules[0]?.headers || []).map((h) => [h.key, h.value])
  );
  const csp = headerMap.get('Content-Security-Policy') || '';
  if (!csp || csp.includes('*') || csp.includes('unsafe-eval')) {
    violations.push('NEXT_CONFIG_CSP_WEAK_OR_WILDCARD');
  }
  if (headerMap.get('X-Frame-Options') !== 'DENY') {
    violations.push('NEXT_CONFIG_MISSING_X_FRAME_DENY');
  }
  if (headerMap.get('X-Content-Type-Options') !== 'nosniff') {
    violations.push('NEXT_CONFIG_MISSING_NOSNIFF');
  }
  checks.push('next_config_headers_and_csp');

  return {
    ok: violations.length === 0,
    checkedFiles: allFiles.length,
    checks,
    violations,
  };
}
