import { MAX_ENRICH_BATCH_SIZE } from '../ecometri/semantic/enrichBatch';
import { fetchSurtioCatalog } from './liveCatalog';

export interface SurtioDryRunReport {
  baseUrl: string;
  totalItems: number;
  withImages: number;
  uniqueImageKeys: number;
  textOnlyItems: number;
  unpricedItems: number;
  estimatedGeminiBatches: number;
}

/**
 * Pure read-only dry-run estimator for Surtio catalog enrichment (CHECKPOINT 2).
 * Makes zero Gemini calls and zero Firestore reads/writes.
 */
export async function buildSurtioBackfillDryRunReport(
  baseUrl: string,
  fetchFn: typeof fetch = fetch
): Promise<SurtioDryRunReport> {
  const items = await fetchSurtioCatalog({ baseUrl, fetchFn });
  const uniqueKeys = new Set<string>();
  let withImages = 0;
  let textOnlyItems = 0;
  let unpricedItems = 0;

  for (const item of items) {
    if (item.priceCop === null && !item.wholesalePrice) {
      unpricedItems += 1;
    }
    if (item.imageKey) {
      withImages += 1;
      uniqueKeys.add(item.imageKey);
    } else {
      textOnlyItems += 1;
    }
  }

  // `computeDelta` reuses enrichment across identical `imageKey`s, so Gemini vision batches scale with uniqueImageKeys
  const estimatedGeminiBatches = Math.ceil(uniqueKeys.size / MAX_ENRICH_BATCH_SIZE);

  return {
    baseUrl,
    totalItems: items.length,
    withImages,
    uniqueImageKeys: uniqueKeys.size,
    textOnlyItems,
    unpricedItems,
    estimatedGeminiBatches,
  };
}
