export const PRIMARY_COMMERCE_ID = 'bodega-mayorista-monteria' as const;
export const CANONICAL_SITE_ORIGIN = 'https://www.1-a.store' as const;

export const TENANT_ALIASES: readonly string[] = Object.freeze([
  'bmm',
  'bodega-mayorista-monteria',
  'bodegamayoristamonteria',
  'bodegamayorista',
  'bodega',
]);

const TENANT_ALIAS_SET = new Set<string>(TENANT_ALIASES);
const STRICT_TENANT_SEGMENT_RE = /^[a-z0-9-]+$/;

/**
 * Closed single-tenant slug validator (D1 Layer 2).
 * Accepts ONLY the exact lowercase aliases of `bodega-mayorista-monteria`;
 * rejects path traversal, uppercase, whitespace, percent-encoding, or unknown slugs.
 */
export function isTenantSlug(segment: string): boolean {
  if (typeof segment !== 'string' || !segment) return false;
  if (!STRICT_TENANT_SEGMENT_RE.test(segment)) return false;
  return TENANT_ALIAS_SET.has(segment);
}

export function resolveTenantId(
  segment: string
): typeof PRIMARY_COMMERCE_ID | null {
  return isTenantSlug(segment) ? PRIMARY_COMMERCE_ID : null;
}
