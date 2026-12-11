/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_ENABLE_DEMO_SIM?: string;
  /** "lng,lat,bearingDeg,metersPerUnit" of the terminal layout origin. */
  readonly VITE_TERMINAL_ANCHOR?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
