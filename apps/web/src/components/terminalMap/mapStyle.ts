/** OpenFreeMap styles (checked 2026-12-11: positron, bright, liberty, dark and fiord answer 200). */
export const MAP_STYLE_LIGHT = "https://tiles.openfreemap.org/styles/positron";
export const MAP_STYLE_DARK = "https://tiles.openfreemap.org/styles/dark";

export function mapStyleUrl(dark: boolean): string {
  return dark ? MAP_STYLE_DARK : MAP_STYLE_LIGHT;
}
