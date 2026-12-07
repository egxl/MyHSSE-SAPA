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
      manifest: {
        name: "SAPA — Saling Peduli, Aman!",
        short_name: "SAPA",
        description: "Modul gamifikasi K3 di dalam MyHSSE Pelindo",
        theme_color: "#00529B",
        background_color: "#F2F4F7",
        display: "standalone",
      },
    }),
  ],
  server: {
    proxy: {
      "/api": {
        target: "http://127.0.0.1:8787",
        changeOrigin: true,
      },
    },
  },
});
