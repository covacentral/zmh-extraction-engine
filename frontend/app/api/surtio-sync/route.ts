import { NextRequest, NextResponse } from 'next/server';
import { resolveCommerce } from '../../../lib/commerceResolver';
import { createSurtioSyncHandler } from '../../../lib/surtio/syncHandler';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const executeSurtioSync = createSurtioSyncHandler({
  resolveCommerceFn: resolveCommerce,
  fetchFn: fetch,
});

function parseOptionalBool(raw: string | null): boolean | null {
  if (raw === 'true' || raw === '1') return true;
  if (raw === 'false' || raw === '0') return false;
  return null;
}

async function handleSyncRequest(request: NextRequest): Promise<NextResponse> {
  let commerce =
    request.nextUrl.searchParams.get('commerce') ||
    request.nextUrl.searchParams.get('c');
  let enableSemantic = parseOptionalBool(
    request.nextUrl.searchParams.get('enableSemantic')
  );
  let retryFailed = parseOptionalBool(
    request.nextUrl.searchParams.get('retryFailed')
  );
  let activateProvider = parseOptionalBool(
    request.nextUrl.searchParams.get('activateProvider')
  );
  let baseUrl = request.nextUrl.searchParams.get('baseUrl');
  let catalogButtonUrl = request.nextUrl.searchParams.get('catalogButtonUrl');

  if (request.method === 'POST') {
    try {
      const body = (await request.json()) as {
        commerce?: string;
        commerceId?: string;
        enableSemantic?: boolean;
        retryFailed?: boolean;
        activateProvider?: boolean;
        baseUrl?: string;
        catalogButtonUrl?: string;
      } | null;
      if (!commerce) {
        commerce = body?.commerce || body?.commerceId || null;
      }
      if (enableSemantic === null && typeof body?.enableSemantic === 'boolean') {
        enableSemantic = body.enableSemantic;
      }
      if (retryFailed === null && typeof body?.retryFailed === 'boolean') {
        retryFailed = body.retryFailed;
      }
      if (activateProvider === null && typeof body?.activateProvider === 'boolean') {
        activateProvider = body.activateProvider;
      }
      if (!baseUrl && typeof body?.baseUrl === 'string') {
        baseUrl = body.baseUrl;
      }
      if (!catalogButtonUrl && typeof body?.catalogButtonUrl === 'string') {
        catalogButtonUrl = body.catalogButtonUrl;
      }
    } catch {
      // Allow empty POST body when query params are used
    }
  }

  const result = await executeSurtioSync({
    authorizationHeader: request.headers.get('authorization'),
    commerce,
    enableSemantic,
    retryFailed,
    activateProvider,
    baseUrl,
    catalogButtonUrl,
  });

  return NextResponse.json(result.body, { status: result.status });
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  return handleSyncRequest(request);
}

export async function GET(request: NextRequest): Promise<NextResponse> {
  return handleSyncRequest(request);
}
