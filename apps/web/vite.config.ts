import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: "autoUpdate",
      manifest: {
        name: "SAPA — Saling Peduli, Aman!",
        short_name: "SAPA",
        description: "Modul gamifikasi K3 di dalam MyHSSE Pelindo",
        theme_color: "#0f172a",
        background_color: "#ffffff",
        display: "standalone",
      },
    }),
  ],
});
