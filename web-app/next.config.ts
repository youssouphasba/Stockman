import type { NextConfig } from "next";

// Seule la page d'aperçu peut être intégrée, et uniquement par l'éditeur visuel du même domaine.
const contentSecurityPolicy = (frameAncestors: string) => [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://apis.google.com https://accounts.google.com https://*.firebaseapp.com https://*.googleapis.com https://www.gstatic.com",
  "script-src-elem 'self' 'unsafe-inline' https://apis.google.com https://accounts.google.com https://*.firebaseapp.com https://*.googleapis.com https://www.gstatic.com",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://accounts.google.com https://www.gstatic.com",
  "style-src-elem 'self' 'unsafe-inline' https://fonts.googleapis.com https://accounts.google.com https://www.gstatic.com",
  "font-src 'self' https://fonts.gstatic.com",
  "img-src 'self' data: blob: https:",
  "media-src 'self' blob: data:",
  "connect-src 'self' https://stockman-production-149d.up.railway.app https://*.googleapis.com https://*.firebaseio.com https://accounts.google.com wss://*.firebaseio.com",
  // La carte Denkma (choix de la position ou du point relais) s'affiche dans la vitrine.
  "frame-src 'self' https://stockman.pro https://accounts.google.com https://*.firebaseapp.com https://api.denkma.com",
  `frame-ancestors ${frameAncestors}`,
].join('; ');

const nextConfig: NextConfig = {
  allowedDevOrigins: ['*.trycloudflare.com', '192.168.1.141'],
  experimental: {
    externalDir: true,
  },
  typescript: {
    ignoreBuildErrors: false,
  },
  async rewrites() {
    const apiOrigin = (process.env.API_PROXY_TARGET || 'https://stockman-production-149d.up.railway.app').replace(/\/$/, '');
    return [
      {
        source: '/api/:path*',
        destination: `${apiOrigin}/api/:path*`,
      },
      // Découverte OAuth du connecteur IA : les clients MCP lisent ces adresses
      // à la racine du domaine, elles sont servies par le backend.
      {
        source: '/.well-known/oauth-protected-resource/:path*',
        destination: `${apiOrigin}/.well-known/oauth-protected-resource/:path*`,
      },
      {
        source: '/.well-known/oauth-protected-resource',
        destination: `${apiOrigin}/.well-known/oauth-protected-resource`,
      },
      {
        source: '/.well-known/oauth-authorization-server/:path*',
        destination: `${apiOrigin}/.well-known/oauth-authorization-server/:path*`,
      },
      {
        source: '/.well-known/oauth-authorization-server',
        destination: `${apiOrigin}/.well-known/oauth-authorization-server`,
      },
      {
        source: '/__/auth/:path*',
        destination: 'https://stockman-8a6aa.firebaseapp.com/__/auth/:path*',
      },
    ];
  },
  async headers() {
    return [
      {
        source: '/__/auth/:path*',
        headers: [
          { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
        ],
      },
      {
        source: '/((?!__/auth).*)',
        headers: [
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          // Seule la carte Denkma intégrée peut demander la position, après accord du visiteur.
          { key: 'Permissions-Policy', value: 'camera=(self), microphone=(self), geolocation=(self "https://api.denkma.com")' },
          { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains; preload' },
          { key: 'Content-Security-Policy', value: contentSecurityPolicy("'none'") },
        ],
      },
      {
        source: '/preview',
        headers: [
          { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
          { key: 'Content-Security-Policy', value: contentSecurityPolicy("'self'") },
          { key: 'X-Robots-Tag', value: 'noindex, nofollow, noarchive' },
          { key: 'Cache-Control', value: 'no-store' },
        ],
      },
    ];
  },
};

export default nextConfig;
