import type { EcometriConfig, ProductDetailDTO } from '../ecometri/types';
import type { ImageInput } from '../ecometri/semantic/enrichBatch';
import type { LiveProduct } from '../ecometri/semantic/types';
import type { SurtioConfig } from '../surtio/types';

export type CatalogProviderId = 'ecometri' | 'surtio';

export interface LiveDeps {
  commerceId: string;
  fetchFn?: typeof fetch;
  nowFn?: () => number;
  signal?: AbortSignal;
  bypassCache?: boolean;
}

export interface DetailDeps {
  fetchFn?: typeof fetch;
  signal?: AbortSignal;
  timeoutMs?: number;
}

export interface ImageDeps {
  fetchFn?: typeof fetch;
  signal?: AbortSignal;
  timeoutMs?: number;
  meta?: {
    ecometriId?: string;
    sku?: string;
    rawTitle?: string;
  };
}

export interface CatalogProvider {
  id: CatalogProviderId;
  loadLive(deps: LiveDeps): Promise<LiveProduct[]>;
  fetchDetail(handle: string, deps: DetailDeps): Promise<ProductDetailDTO | null>;
  fetchImage(
    imageKey: string,
    width: 160 | 600,
    deps: ImageDeps
  ): Promise<ImageInput | null>;
  buildThumbUrl(imageKey: string, width: number): string;
}

/**
 * Sanitized client-facing catalog configuration.
 * NEVER includes `baseUrl`, `storeBaseUrl`, or `storeId` (D2 + D3).
 */
export interface ClientCatalogConfig {
  provider: CatalogProviderId;
  visualSearchEnabled: boolean;
}

export interface CommerceDoc {
  catalog?: {
    provider?: CatalogProviderId | string | null;
  } | null;
  ecometri?: Partial<EcometriConfig> | null;
  surtio?: Partial<SurtioConfig> | null;
  [key: string]: unknown;
}
