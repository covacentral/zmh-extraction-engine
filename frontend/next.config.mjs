const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  // ADR (FASE_1): Next.js 14 App Router hydration requires 'unsafe-inline' to preserve ISR
  // (revalidate=30 on / and revalidate=3600 on /p/[slug]) without per-request dynamic nonces.
  // https://va.vercel-scripts.com is scoped strictly to @vercel/analytics & speed-insights in app/layout.tsx.
  "script-src 'self' 'unsafe-inline' https://va.vercel-scripts.com",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https://www.bodegamayoristamtr.com https://bodegamayorista.surtio.app https://d1b50uin55dq3m.cloudfront.net https://pps.whatsapp.net https://mmg.whatsapp.net https://ui-avatars.com",
  "font-src 'self' data:",
  "connect-src 'self' https://vitals.vercel-insights.com https://va.vercel-scripts.com",
  "frame-src https://maps.google.com https://www.google.com",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
].join('; ');

const SECURITY_HEADERS = [
  {
    key: 'Strict-Transport-Security',
    value: 'max-age=63072000; includeSubDomains; preload',
  },
  {
    key: 'X-Frame-Options',
    value: 'DENY',
  },
  {
    key: 'X-Content-Type-Options',
    value: 'nosniff',
  },
  {
    key: 'Referrer-Policy',
    value: 'strict-origin-when-cross-origin',
  },
  {
    key: 'Permissions-Policy',
    value: 'camera=(self), microphone=(), geolocation=()',
  },
  {
    key: 'Content-Security-Policy',
    value: CONTENT_SECURITY_POLICY,
  },
];

/** @type {import('next').NextConfig} */
const nextConfig = {
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: '/:path*',
        headers: SECURITY_HEADERS,
      },
    ];
  },
};

export default nextConfig;
