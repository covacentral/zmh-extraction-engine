import fs from 'node:fs';
import path from 'node:path';
import { resolveValidSurtioConfig } from '../lib/catalog/resolve';
import { createHttpGeminiClient, type GeminiClient } from '../lib/ecometri/geminiClient';
import {
  createRateLimiter,
  DEFAULT_ENRICH_RPM,
  MAX_ENRICH_BATCH_SIZE,
  type ImageInput,
  type RateLimiter,
} from '../lib/ecometri/semantic/enrichBatch';
import { FirestoreSemanticStore } from '../lib/ecometri/semantic/firestoreStore';
import { InMemorySemanticStore } from '../lib/ecometri/semantic/shards';
import {
  runCatalogEnrichmentSync,
  type SyncExecutionSummary,
} from '../lib/ecometri/semantic/syncCore';
import type {
  LiveProduct,
  SemanticItem,
  SemanticStore,
} from '../lib/ecometri/semantic/types';
import { normalizeSurtioBaseUrl } from '../lib/surtio/allowedHost';
import {
  fetchSurtioCatalog,
  fetchSurtioImage,
} from '../lib/surtio/liveCatalog';
import { SURTIO_SEMANTIC_COLLECTION } from '../lib/surtio/searchHandler';
import type { SurtioConfig } from '../lib/surtio/types';

export interface SurtioCliArgs {
  commerce: string;
  dryRun: boolean;
  retryFailed: boolean;
  baseUrl?: string;
}

export function parseSurtioCliArgs(argv: string[]): SurtioCliArgs {
  let commerce = '';
  let dryRun = false;
  let retryFailed = false;
  let baseUrl: string | undefined;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--dry-run') {
      dryRun = true;
    } else if (arg === '--retry-failed') {
      retryFailed = true;
    } else if (arg === '--commerce' && argv[i + 1]) {
      commerce = argv[++i].trim();
    } else if (arg.startsWith('--commerce=')) {
      commerce = arg.slice('--commerce='.length).trim();
    } else if (arg === '--base-url' && argv[i + 1]) {
      baseUrl = argv[++i].trim();
    } else if (arg.startsWith('--base-url=')) {
      baseUrl = arg.slice('--base-url='.length).trim();
    }
  }

  if (!commerce) {
    throw new Error(
      'Usage: npx tsx scripts/enrich-surtio-catalog.ts --commerce <slugOrId> [--dry-run] [--retry-failed] [--base-url <https://*.surtio.app>]'
    );
  }

  return { commerce, dryRun, retryFailed, baseUrl };
}

export function getSurtioCheckpointFilePath(
  commerceKey: string,
  checkpointsDir?: string
): string {
  const safeKey = commerceKey.replace(/[^a-z0-9_-]/gi, '_');
  const dir = checkpointsDir ?? path.resolve(process.cwd(), '..', '.checkpoints');
  return path.join(dir, `semantic_surtio_${safeKey}.json`);
}

export function readSurtioCheckpoint(filePath: string): SemanticItem[] {
  try {
    if (!fs.existsSync(filePath)) return [];
    const raw = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    return Array.isArray(raw?.items) ? (raw.items as SemanticItem[]) : [];
  } catch {
    return [];
  }
}

export function writeSurtioCheckpoint(
  filePath: string,
  items: SemanticItem[]
): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.tmp`;
  fs.writeFileSync(
    tmpPath,
    JSON.stringify({ updatedAt: new Date().toISOString(), items }, null, 2),
    'utf8'
  );
  fs.renameSync(tmpPath, filePath);
}

export function buildSurtioImageInputFetcher(
  baseUrl: string,
  fetchFn: typeof fetch = fetch
): (liveProd: LiveProduct) => Promise<ImageInput> {
  return async function fetchSurtioBatchImageInput(
    liveProd: LiveProduct
  ): Promise<ImageInput> {
    if (!liveProd.imageKey) {
      return {
        ecometriId: liveProd.ecometriId,
        sku: liveProd.sku || '',
        rawTitle: liveProd.title,
        imageKey: null,
        imageBase64: null,
        mimeType: null,
      };
    }

    const fetched = await fetchSurtioImage(liveProd.imageKey, 600, baseUrl, {
      fetchFn,
      meta: {
        ecometriId: liveProd.ecometriId,
        sku: liveProd.sku || '',
        rawTitle: liveProd.title,
      },
    });

    if (!fetched) {
      return {
        ecometriId: liveProd.ecometriId,
        sku: liveProd.sku || '',
        rawTitle: liveProd.title,
        imageKey: liveProd.imageKey,
        imageBase64: null,
        mimeType: null,
      };
    }

    return fetched;
  };
}

export async function runSurtioBackfillWithCheckpoint(params: {
  baseUrl: string;
  liveProducts: LiveProduct[];
  store: SemanticStore;
  checkpointPath: string;
  dryRun: boolean;
  retryFailed?: boolean;
  geminiClient?: GeminiClient;
  limiter?: RateLimiter;
  fetchFn?: typeof fetch;
  batchSize?: number;
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
}): Promise<SyncExecutionSummary> {
  const checkpointItems = readSurtioCheckpoint(params.checkpointPath);

  const summary = await runCatalogEnrichmentSync({
    liveProducts: params.liveProducts,
    store: params.store,
    geminiClient: params.geminiClient,
    limiter: params.limiter,
    checkpointItems,
    batchSize: params.batchSize ?? MAX_ENRICH_BATCH_SIZE,
    retryFailed: params.retryFailed === true,
    dryRun: params.dryRun,
    fetchFn: params.fetchFn,
    fetchImageInputFn: buildSurtioImageInputFetcher(params.baseUrl, params.fetchFn),
    unusableImagePolicy: 'text-only',
    sleep: params.sleep,
    onCheckpoint: (items) => {
      writeSurtioCheckpoint(params.checkpointPath, items);
    },
  });

  if (!params.dryRun && summary.backlog === 0 && fs.existsSync(params.checkpointPath)) {
    fs.unlinkSync(params.checkpointPath);
  }

  return summary;
}

async function resolveSurtioConfigForCli(args: SurtioCliArgs): Promise<{
  commerceId: string;
  cfg: SurtioConfig;
  hasFirestore: boolean;
}> {
  if (process.env.FIREBASE_SERVICE_ACCOUNT) {
    try {
      const { resolveCommerce } = await import('../lib/commerceResolver');
      const resolved = await resolveCommerce(args.commerce);
      const validCfg = resolveValidSurtioConfig(resolved?.data?.surtio);
      if (resolved && validCfg) {
        return {
          commerceId: resolved.commerceId,
          cfg: validCfg,
          hasFirestore: true,
        };
      }
      if (resolved && args.baseUrl) {
        const canonical = normalizeSurtioBaseUrl(args.baseUrl);
        if (canonical) {
          return {
            commerceId: resolved.commerceId,
            cfg: {
              baseUrl: canonical,
              semanticIndexEnabled: true,
              visualSearchEnabled: true,
            },
            hasFirestore: true,
          };
        }
      }
    } catch {
      // Fall through to --base-url when firebase-admin is unavailable locally
    }
  }

  if (args.dryRun && args.baseUrl) {
    const canonical = normalizeSurtioBaseUrl(args.baseUrl);
    if (canonical) {
      return {
        commerceId: args.commerce,
        cfg: {
          baseUrl: canonical,
          semanticIndexEnabled: true,
          visualSearchEnabled: true,
        },
        hasFirestore: false,
      };
    }
  }

  throw new Error(
    `Could not resolve Surtio config for "${args.commerce}". Set FIREBASE_SERVICE_ACCOUNT or pass --base-url https://<subdominio>.surtio.app with --dry-run.`
  );
}

async function main(): Promise<void> {
  const args = parseSurtioCliArgs(process.argv.slice(2));
  const { commerceId, cfg, hasFirestore } = await resolveSurtioConfigForCli(args);
  const checkpointPath = getSurtioCheckpointFilePath(commerceId);

  const liveProducts = await fetchSurtioCatalog({ baseUrl: cfg.baseUrl });
  const store = hasFirestore
    ? new FirestoreSemanticStore(commerceId, undefined, SURTIO_SEMANTIC_COLLECTION)
    : new InMemorySemanticStore();

  if (args.dryRun) {
    const summary = await runSurtioBackfillWithCheckpoint({
      baseUrl: cfg.baseUrl,
      liveProducts,
      store,
      checkpointPath,
      dryRun: true,
      retryFailed: args.retryFailed,
    });
    console.log(JSON.stringify(summary, null, 2));
    return;
  }

  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is required when running without --dry-run.');
  }

  const ownerId = `cli-surtio-${process.pid}-${Date.now()}`;
  const locked = await store.acquireLock(
    ownerId,
    15 * 60_000,
    new Date().toISOString()
  );
  if (!locked) {
    throw new Error(
      `Lock is currently held on ${SURTIO_SEMANTIC_COLLECTION}/meta for ${commerceId}.`
    );
  }

  try {
    const geminiClient = createHttpGeminiClient(apiKey);
    const limiter = createRateLimiter(DEFAULT_ENRICH_RPM);
    const summary = await runSurtioBackfillWithCheckpoint({
      baseUrl: cfg.baseUrl,
      liveProducts,
      store,
      checkpointPath,
      dryRun: false,
      retryFailed: args.retryFailed,
      geminiClient,
      limiter,
    });
    console.log(JSON.stringify(summary, null, 2));
  } finally {
    await store.releaseLock(ownerId);
  }
}

const isDirectExecution =
  typeof process !== 'undefined' &&
  Array.isArray(process.argv) &&
  process.argv[1] &&
  process.argv[1].replace(/\\/g, '/').endsWith('/scripts/enrich-surtio-catalog.ts');

if (isDirectExecution) {
  main().catch((err) => {
    console.error(
      '[enrich-surtio-catalog] ERROR:',
      err instanceof Error ? err.message : err
    );
    process.exit(1);
  });
}
