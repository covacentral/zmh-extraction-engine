import type { ResolvedCommerce } from '../commerceResolver';
import { normalizeSurtioBaseUrl } from '../surtio/allowedHost';
import type { SurtioConfig } from '../surtio/types';
import type {
  CatalogProviderId,
  ClientCatalogConfig,
  CommerceDoc,
} from './types';

export function resolveValidSurtioConfig(
  raw?: Partial<SurtioConfig> | null
): SurtioConfig | null {
  if (!raw || typeof raw !== 'object') return null;
  const canonicalBase = normalizeSurtioBaseUrl(raw.baseUrl);
  if (!canonicalBase) return null;
  return {
    baseUrl: canonicalBase,
    semanticIndexEnabled: raw.semanticIndexEnabled === true,
    visualSearchEnabled: raw.visualSearchEnabled === true,
  };
}

/**
 * Resolves the active mutually-exclusive catalog provider for a commerce (D2).
 * - If `commerce.catalog` explicitly declares `provider`:
 *   * `'surtio'` -> active iff `surtio.baseUrl` is a valid `https://*.surtio.app` origin.
 *   * `'ecometri'` -> active iff `ecometri.enabled === true`.
 *   * `null` / anything else -> `null` (hibernated).
 * - Retrocompatible derivation when `commerce.catalog` is absent:
 *   * `'ecometri'` iff `ecometri?.enabled === true`, otherwise `null`.
 */
export function resolveCatalogProvider(
  commerce?: CommerceDoc | null
): CatalogProviderId | null {
  if (!commerce || typeof commerce !== 'object') return null;

  if (commerce.catalog && typeof commerce.catalog === 'object' && 'provider' in commerce.catalog) {
    const explicit = commerce.catalog.provider;
    if (explicit === 'surtio') {
      return resolveValidSurtioConfig(commerce.surtio) ? 'surtio' : null;
    }
    if (explicit === 'ecometri') {
      return commerce.ecometri?.enabled === true ? 'ecometri' : null;
    }
    return null;
  }

  if (commerce.ecometri?.enabled === true) {
    return 'ecometri';
  }

  return null;
}

/**
 * Builds the safe client-serializable catalog config (`{ provider, visualSearchEnabled }`).
 * Strictly strips `baseUrl`, `storeId`, and `storeBaseUrl` (D2 + D3).
 */
export function toClientCatalogConfig(
  commerce?: CommerceDoc | null
): ClientCatalogConfig | null {
  const provider = resolveCatalogProvider(commerce);
  if (!provider || !commerce) return null;

  if (provider === 'surtio') {
    const surtioCfg = resolveValidSurtioConfig(commerce.surtio);
    if (!surtioCfg) return null;
    return {
      provider: 'surtio',
      visualSearchEnabled: surtioCfg.visualSearchEnabled,
    };
  }

  return {
    provider: 'ecometri',
    visualSearchEnabled: commerce.ecometri?.visualSearchEnabled === true,
  };
}

/**
 * Enforces D2 hard rule on `/api/ecometri-*` routes without editing `lib/ecometri/**`:
 * Whenever `resolveCatalogProvider(resolved.data) !== 'ecometri'` (e.g. `'surtio'` or `null`),
 * strips `ecometri` before the handler runs so `/api/ecometri-*` returns `404` immediately
 * with zero Gemini, Ecometri network, or Firestore `semantic_index` reads.
 */
export function guardEcometriCommerceResolver(
  resolveCommerceFn: (slugOrAlias: string) => Promise<ResolvedCommerce | null>
): (slugOrAlias: string) => Promise<ResolvedCommerce | null> {
  return async function resolveGuardedForEcometri(
    slugOrAlias: string
  ): Promise<ResolvedCommerce | null> {
    const resolved = await resolveCommerceFn(slugOrAlias);
    if (!resolved) return null;

    if (resolveCatalogProvider(resolved.data as CommerceDoc) !== 'ecometri') {
      return {
        ...resolved,
        data: {
          ...resolved.data,
          ecometri: undefined,
        },
      };
    }

    return resolved;
  };
}
