export interface SurtioConfig {
  baseUrl: string;
  semanticIndexEnabled: boolean;
  visualSearchEnabled: boolean;
}

export const SURTIO_HANDLE_RE = /^[a-z0-9-]{1,120}$/;
export const SURTIO_UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const SURTIO_SKU_RE = /^[A-Za-z0-9._-]{1,40}$/;
