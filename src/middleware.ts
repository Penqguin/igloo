import { defineMiddleware } from 'astro:middleware';

// Workers applies public/_headers only to static files. Protect Worker responses here.
const policy = [
  "default-src 'self'",
  "base-uri 'self'",
  "object-src 'none'",
  "frame-ancestors 'none'",
  "form-action 'self'",
  "script-src 'self' 'unsafe-inline' https://static.cloudflareinsights.com https://cdn.jsdelivr.net/npm/maplibre-gl@5.24.2/dist/maplibre-gl.js",
  "style-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net/npm/maplibre-gl@5.24.2/dist/maplibre-gl.css",
  "worker-src 'self' blob:",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data:",
  "connect-src 'self' https://abacus.jsn.cam https://static.cloudflareinsights.com https://tiles.openfreemap.org https://raw.githubusercontent.com",
].join('; ');

export const onRequest = defineMiddleware(async ({ url }, next) => {
  // All gallery and project assets are served directly from public/.
  const response = url.pathname === '/_image' ? new Response(null, { status: 404 }) : await next();
  if (import.meta.env.PROD) response.headers.set('Content-Security-Policy', policy);
  response.headers.set('X-Content-Type-Options', 'nosniff');
  response.headers.set('X-Frame-Options', 'DENY');
  response.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  return response;
});
