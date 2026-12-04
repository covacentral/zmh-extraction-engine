import { NextRequest, NextResponse } from 'next/server';
import { resolveCommerce } from '../../../lib/commerceResolver';
import { safeLog } from '../../../lib/security';
import { defaultSurtioLiveStore } from '../../../lib/surtio/liveCatalog';
import { createSurtioProductHandler } from '../../../lib/surtio/productHandler';

export const dynamic = 'force-dynamic';

const executeProductDetail = createSurtioProductHandler({
  resolveCommerceFn: resolveCommerce,
  fetchFn: fetch,
  liveStore: defaultSurtioLiveStore,
  logger: {
    warn: (msg, meta) => safeLog(msg, meta ? JSON.stringify(meta) : msg),
  },
});

function getClientIp(request: NextRequest): string {
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) return forwarded.split(',')[0].trim() || 'unknown';
  return request.headers.get('x-real-ip') || 'unknown';
}

export async function GET(request: NextRequest): Promise<NextResponse> {
  const sp = request.nextUrl.searchParams;
  const result = await executeProductDetail({
    commerce: sp.get('c'),
    slug: sp.get('slug'),
    clientIp: getClientIp(request),
  });

  return NextResponse.json(result.body, {
    status: result.status,
    headers: result.headers,
  });
}
