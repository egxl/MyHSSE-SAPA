import { useEffect, useState } from "react";

/** Concrete colours for the map. WebGL can't read CSS variables, so they're resolved here and re-read on theme change. */
export interface MapPalette {
  dark: boolean;
  safe: string;
  warn: string;
  danger: string;
  tint: string;
  ground: string;
  road: string;
  water: string;
  tileBase: string;
  crane: string;
  rtg: string;
  worker: string;
  label: string;
  containers: readonly string[];
}

function readVar(style: CSSStyleDeclaration, name: string, fallback: string): string {
  return style.getPropertyValue(name).trim() || fallback;
}

function isDarkSurface(hex: string): boolean {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return false;
  const n = parseInt(m[1], 16);
  const lum = 0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255);
  return lum < 110;
}

export function readMapPalette(): MapPalette {
  const style = getComputedStyle(document.documentElement);
  const dark = isDarkSurface(readVar(style, "--bg-surface", "#ffffff"));
  return {
    dark,
    safe: readVar(style, "--k3-safe", "#248A3D"),
    warn: readVar(style, "--k3-warn", "#B25000"),
    danger: readVar(style, "--k3-danger", "#D70015"),
    tint: readVar(style, "--tint-primary", "#00529B"),
    ground: dark ? "#1f2329" : "#d9dee5",
    road: dark ? "#2b3038" : "#c4cad3",
    water: dark ? "#0d2740" : "#9cc3e3",
    tileBase: dark ? "#323843" : "#eef1f5",
    crane: dark ? "#5aa9ff" : "#0b5cad",
    rtg: "#e2b33c",
    worker: "#f4ff52",
    label: dark ? "#f2f2f7" : "#1c1c1e",
    containers: dark
      ? ["#a8513f", "#3f6f9f", "#b98a35", "#4d8a5c", "#7d838d", "#6d5394"]
      : ["#c2604c", "#4f80b3", "#d2a14a", "#5d9c6b", "#98a0aa", "#8569ad"],
  };
}

/** Palette that follows the app's light/dark switch (data-theme attribute or OS setting). */
export function useMapPalette(): MapPalette {
  const [palette, setPalette] = useState(readMapPalette);
  useEffect(() => {
    const update = () => setPalette(readMapPalette());
    const observer = new MutationObserver(update);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "class"] });
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    media.addEventListener("change", update);
    return () => {
      observer.disconnect();
      media.removeEventListener("change", update);
    };
  }, []);
  return palette;
}

let webglSupport: boolean | undefined;

export function hasWebGL(): boolean {
  if (webglSupport !== undefined) return webglSupport;
  try {
    const canvas = document.createElement("canvas");
    webglSupport = Boolean(canvas.getContext("webgl2") ?? canvas.getContext("webgl"));
  } catch {
    webglSupport = false;
  }
  return webglSupport;
}
