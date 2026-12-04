import { NextRequest, NextResponse } from 'next/server';
import { isAllowedPath } from './lib/security/allowlistPath';

const NOT_FOUND_HEADERS = {
  'Content-Type': 'text/plain; charset=utf-8',
  'X-Content-Type-Options': 'nosniff',
  'Cache-Control': 'public, max-age=60, s-maxage=300',
};

/**
 * Positive Edge Perimeter Allowlist (D1 Layer 1).
 * Rejects Server Action invocations (`next-action`) and any route outside the
 * single-tenant allowlist with HTTP 404 before reaching serverless functions.
 */
export function middleware(request: NextRequest) {
  if (request.headers.has('next-action')) {
    return new NextResponse('Not Found', {
      status: 404,
      headers: NOT_FOUND_HEADERS,
    });
  }

  if (!isAllowedPath(request.nextUrl.pathname)) {
    return new NextResponse('Not Found', {
      status: 404,
      headers: NOT_FOUND_HEADERS,
    });
  }

  return NextResponse.next();
}

export const config = {
  matcher: ['/:path*'],
};
