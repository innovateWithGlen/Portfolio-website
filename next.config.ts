import type { NextConfig } from 'next';

// Static export is opt-in (used by scripts/build-static.mjs for Cloudflare Pages).
// The normal build keeps the API routes (health check + local-only admin) working.
const isStaticExport = process.env.NEXT_OUTPUT === 'export';
// The static export is served by Cloudflare Pages, which applies public/_headers.
// For `next start` / Vercel deployments we mirror those headers here. Skipped in
// development so the local admin dashboard can preview arbitrary remote images.
const applyServerHeaders = process.env.NODE_ENV === 'production' && !isStaticExport;

const securityHeaders = [
  {
    key: 'Content-Security-Policy',
    value: [
      "default-src 'self'",
      "script-src 'self' 'unsafe-inline' https://cal.com https://*.cal.com",
      "style-src 'self' 'unsafe-inline' https://cal.com https://*.cal.com",
      "img-src 'self' data: blob: https://cal.com https://*.cal.com",
      "font-src 'self' data:",
      "connect-src 'self' https://cal.com https://*.cal.com",
      "frame-src https://cal.com https://*.cal.com",
      "worker-src 'self' blob:",
      "manifest-src 'self'",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      "frame-ancestors 'none'",
      'upgrade-insecure-requests',
    ].join('; '),
  },
  { key: 'Cross-Origin-Opener-Policy', value: 'same-origin-allow-popups' },
  {
    key: 'Permissions-Policy',
    value: 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
  },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'DENY' },
];

const nextConfig: NextConfig = {
  output: isStaticExport ? 'export' : undefined,
  // Don't advertise the framework in responses (server builds; Cloudflare
  // Pages serves the static export without this header anyway).
  poweredByHeader: false,
  images: {
    unoptimized: true,
  },
  ...(applyServerHeaders
    ? {
        async headers() {
          return [
            { source: '/(.*)', headers: securityHeaders },
            {
              source: '/_next/static/(.*)',
              headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }],
            },
            {
              source: '/images/(.*)',
              headers: [{ key: 'Cache-Control', value: 'public, max-age=604800' }],
            },
            {
              source: '/icons/(.*)',
              headers: [{ key: 'Cache-Control', value: 'public, max-age=604800' }],
            },
          ];
        },
      }
    : {}),
};

export default nextConfig;
