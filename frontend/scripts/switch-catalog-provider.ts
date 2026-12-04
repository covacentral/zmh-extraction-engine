import { normalizeSurtioBaseUrl } from '../lib/surtio/allowedHost';

interface SwitchArgs {
  commerce: string;
  provider: 'surtio' | 'ecometri';
  baseUrl?: string;
  catalogButtonUrl?: string;
  dryRun: boolean;
}

function parseSwitchArgs(argv: string[]): SwitchArgs {
  let commerce = '';
  let provider: 'surtio' | 'ecometri' | '' = '';
  let baseUrl: string | undefined;
  let catalogButtonUrl: string | undefined;
  let dryRun = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--dry-run') dryRun = true;
    else if (arg === '--commerce' && argv[i + 1]) commerce = argv[++i].trim();
    else if (arg === '--provider' && argv[i + 1]) {
      const p = argv[++i].trim();
      if (p === 'surtio' || p === 'ecometri') provider = p;
    } else if (arg === '--base-url' && argv[i + 1]) baseUrl = argv[++i].trim();
    else if (arg === '--catalog-button-url' && argv[i + 1]) {
      catalogButtonUrl = argv[++i].trim();
    }
  }

  if (!commerce || !provider) {
    throw new Error(
      'Usage: npx tsx scripts/switch-catalog-provider.ts --commerce <id> --provider <surtio|ecometri> [--base-url https://www.bodegamayoristamtr.com] [--catalog-button-url <url>] [--dry-run]'
    );
  }

  return { commerce, provider, baseUrl, catalogButtonUrl, dryRun };
}

async function main(): Promise<void> {
  const args = parseSwitchArgs(process.argv.slice(2));

  let plannedUpdate: Record<string, unknown>;
  if (args.provider === 'surtio') {
    const canonicalBase = normalizeSurtioBaseUrl(
      args.baseUrl || 'https://www.bodegamayoristamtr.com'
    );
    if (!canonicalBase) {
      throw new Error('Invalid Surtio --base-url (must match an allowed HTTPS Surtio origin)');
    }
    const normalizedBtn = args.catalogButtonUrl
      ? normalizeSurtioBaseUrl(args.catalogButtonUrl)
      : canonicalBase;
    if (!normalizedBtn) {
      throw new Error('Invalid --catalog-button-url (must match an allowed HTTPS Surtio origin)');
    }
    plannedUpdate = {
      catalog: { provider: 'surtio' },
      'ecometri.enabled': false,
      surtio: {
        baseUrl: canonicalBase,
        semanticIndexEnabled: true,
        visualSearchEnabled: true,
      },
      catalogButtonUrl: `${normalizedBtn}/`,
    };
  } else {
    plannedUpdate = {
      catalog: { provider: 'ecometri' },
      'ecometri.enabled': true,
      ...(args.catalogButtonUrl ? { catalogButtonUrl: args.catalogButtonUrl } : {}),
    };
  }

  if (args.dryRun) {
    console.log(
      JSON.stringify({ dryRun: true, commerce: args.commerce, plannedUpdate }, null, 2)
    );
    return;
  }

  const { db } = await import('../lib/firebaseAdmin');
  if (!db) {
    throw new Error('FIRESTORE_UNAVAILABLE: set FIREBASE_SERVICE_ACCOUNT');
  }
  await db.collection('comercios').doc(args.commerce).update(plannedUpdate);
  console.log(
    JSON.stringify({ updated: true, commerce: args.commerce, plannedUpdate }, null, 2)
  );
}

main().catch((err) => {
  console.error(
    '[switch-catalog-provider] ERROR:',
    err instanceof Error ? err.message : err
  );
  process.exit(1);
});
