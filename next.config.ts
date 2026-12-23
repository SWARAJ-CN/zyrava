import type { NextConfig } from "next";
import { randomUUID } from "node:crypto";
import { lstatSync, realpathSync } from "node:fs";
import { dirname, join } from "node:path";

// Next evaluates this file again in separate compiler and prerender workers.
// Generate once in the parent so all workers inherit the same release ID.
process.env.NEXT_PUBLIC_APP_BUILD ??= process.env.VERCEL_DEPLOYMENT_ID || randomUUID();

/** Where the account API runs. Reached through this app, never from the page. */
const accountApi = (process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:5000").replace(/\/+$/, "");

// Turbopack needs the parent of a linked node_modules to resolve sibling packages.
const modules = join(__dirname, "node_modules");
const linkedModules = lstatSync(modules, { throwIfNoEntry: false })?.isSymbolicLink();

const nextConfig: NextConfig = {
  reactStrictMode: true,
  experimental: {
    globalNotFound: true,
    ...(linkedModules && {
      turbopackAdditionalRoots: { dependencies: { path: dirname(realpathSync(modules)) } },
    }),
  },
  serverExternalPackages: ["shazamio-api", "shazamio-core"],
  poweredByHeader: false,
  compress: true,
  images: {
    /*
     * Artwork is served straight from the music CDNs.
     *
     * Routing covers through /_next/image put every tile behind Vercel's Image
     * Optimization quota; when that quota ran out the optimizer answered
     * 402 Payment Required and the affected covers rendered as broken images
     * even though the CDN file itself was healthy. The catalogue already hands
     * us pre-sized 150x150 / 500x500 JPEGs, so there is nothing to optimise —
     * letting the browser fetch them directly keeps artwork loading.
     */
    unoptimized: true,
    // Kept for documentation / future re-enablement of the optimizer: catalogue
    // artwork comes from the `*.saavncdn.com` tile hosts, `*.scdn.co` and the
    // source site's own fallback images.
    remotePatterns: [
      { protocol: "https", hostname: "*.saavncdn.com" },
      { protocol: "https", hostname: "*.scdn.co" },
      { protocol: "https", hostname: "www.jiosaavn.com" },
    ],
  },
  async headers() {
    return [{
      source: "/:path*",
      headers: [
        { key: "Content-Security-Policy", value: "base-uri 'self'; object-src 'none'; frame-ancestors 'none'" },
        { key: "X-Frame-Options", value: "DENY" },
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        { key: "Permissions-Policy", value: "camera=(self), microphone=(self), geolocation=(self)" },
      ],
    }, {
      source: "/sw.js",
      headers: [{ key: "Cache-Control", value: "no-cache, no-store, must-revalidate" }],
    }];
  },
  async rewrites() {
    /*
     * Auth is proxied rather than called cross-origin. The session and CSRF
     * cookies then belong to this site, which is the only way they survive
     * Safari and Firefox — those browsers refuse third-party cookies, so a
     * direct call to the API host made every sign-in fail with a bad CSRF
     * token. The path is kept identical so the API's own cookie paths match.
     */
    return [
      { source: "/api/media/:path*", destination: `${accountApi}/api/media/:path*` },
      { source: "/api/home-feed/:path*", destination: `${accountApi}/api/home-feed/:path*` },
      { source: "/api/push/:path*", destination: `${accountApi}/api/push/:path*` },
      { source: "/api/profile/:path*", destination: `${accountApi}/api/profile/:path*` },
      { source: "/api/appearance", destination: `${accountApi}/api/appearance` },
      { source: "/api/auth/:path*", destination: `${accountApi}/api/auth/:path*` },
      { source: "/api/library/:path*", destination: `${accountApi}/api/library/:path*` },
      // The community's reads and writes are same-origin for the same reason
      // auth is: the CSRF and session cookies have to belong to this site.
      { source: "/api/community/:path*", destination: `${accountApi}/api/community/:path*` },
      { source: "/api/customization/:path*", destination: `${accountApi}/api/customization/:path*` },
      // Arrival is recorded same-origin too: a cross-origin JSON POST would
      // need a preflight, and a visitor's first request should not be one.
      { source: "/api/visits", destination: `${accountApi}/api/visits` },
    ];
  },
};

export default nextConfig;
