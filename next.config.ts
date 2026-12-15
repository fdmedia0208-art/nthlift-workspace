import type { NextConfig } from 'next';

const supabaseHost = process.env.NEXT_PUBLIC_SUPABASE_URL ? new URL(process.env.NEXT_PUBLIC_SUPABASE_URL).hostname : undefined;

const nextConfig: NextConfig = {
  poweredByHeader: false,
  serverExternalPackages: ['web-push'],
  experimental: {
    serverActions: { bodySizeLimit: '4mb' },
    // Re-opening a screen you visited in the last 30s is instant (live updates still refresh it)
    staleTimes: { dynamic: 30, static: 180 },
  },
  images: supabaseHost ? { remotePatterns: [{ protocol: 'https', hostname: supabaseHost }] } : undefined,
  async headers() {
    return [{
      source: '/sw.js',
      headers: [
        { key: 'Cache-Control', value: 'no-cache, no-store, must-revalidate' },
        { key: 'Service-Worker-Allowed', value: '/' },
      ],
    }, {
      // Storage file previews (PDFs) are shown inside the app's own preview window
      source: '/api/storage/files/:id',
      headers: [{ key: 'X-Frame-Options', value: 'SAMEORIGIN' }],
    }, {
      source: '/((?!api/storage/files/).*)',
      headers: [
        { key: 'X-Frame-Options', value: 'DENY' },
        { key: 'X-Content-Type-Options', value: 'nosniff' },
        { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
        { key: 'Permissions-Policy', value: 'camera=(), microphone=(self), geolocation=()' },
      ],
    }, {
      source: '/api/storage/files/:id',
      headers: [
        { key: 'X-Content-Type-Options', value: 'nosniff' },
        { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
      ],
    }];
  },
};
export default nextConfig;
