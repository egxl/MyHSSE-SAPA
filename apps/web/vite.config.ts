import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { VitePWA } from "vite-plugin-pwa";

export default defineConfig({
  plugins: [
    tailwindcss(),
    react(),
    VitePWA({
      registerType: "autoUpdate",
      includeAssets: ["favicon-32x32.png", "apple-touch-icon.png"],
      workbox: {
        // The map is lazy and heavy: keep MapLibre and its chunks out of the install precache.
        globIgnores: ["**/GeoTerminalMap-*", "**/GeoMiniMap-*", "**/maplibre*", "**/geo-*.{js,css}"],
        runtimeCaching: [
          {
            urlPattern: ({ url }) => url.hostname === "tiles.openfreemap.org",
            handler: "CacheFirst",
            options: {
              cacheName: "openfreemap-tiles",
              expiration: { maxEntries: 500, maxAgeSeconds: 7 * 24 * 60 * 60 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
          {
            // Map code is cached on first use so the map still opens offline afterwards.
            urlPattern: ({ url }) => /\/assets\/(GeoTerminalMap|GeoMiniMap|maplibre|geo)[^/]*\.(js|css|mjs)$/.test(url.pathname),
            handler: "CacheFirst",
            options: { cacheName: "map-code", expiration: { maxEntries: 20 } },
          },
        ],
      },
      manifest: {
        name: "SAPA — Saling Peduli, Aman!",
        short_name: "SAPA",
        description: "Modul gamifikasi K3 di dalam MyHSSE Pelindo",
        theme_color: "#F2F2F7",
        background_color: "#F2F2F7",
        display: "standalone",
        icons: [
          { src: "/pwa-192x192.png", sizes: "192x192", type: "image/png" },
          { src: "/pwa-512x512.png", sizes: "512x512", type: "image/png" },
          { src: "/pwa-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
        ],
      },
    }),
  ],
  // MapLibre v6 spawns its worker via new URL(import.meta.url); pre-bundling breaks that path.
  optimizeDeps: { exclude: ["maplibre-gl"] },
  server: {
    proxy: {
      "/api": {
        target: "http://127.0.0.1:8787",
        changeOrigin: true,
      },
    },
  },
});
