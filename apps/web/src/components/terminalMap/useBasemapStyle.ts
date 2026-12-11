import { useCallback, useMemo, useState } from "react";
import type { StyleSpecification } from "maplibre-gl";
import type { MapPalette } from "./palette";
import { mapStyleUrl } from "./mapStyle";

/**
 * Basemap style that degrades offline: if the style document can't be fetched (tile host down,
 * blocked or no network) the map swaps to a blank background style so zone polygons, markers
 * and dots still draw. Tile errors after the style has loaded are ignored (cached/partial tiles).
 */
export function useBasemapStyle(palette: MapPalette) {
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);

  const blank = useMemo<StyleSpecification>(
    () => ({
      version: 8,
      sources: {},
      layers: [{ id: "blank-bg", type: "background", paint: { "background-color": palette.ground } }],
    }),
    [palette.ground],
  );

  const onError = useCallback(
    (event: { sourceId?: string } | { error?: unknown }) => {
      if (!loaded && !("sourceId" in event && event.sourceId)) setFailed(true);
    },
    [loaded],
  );
  const onLoad = useCallback(() => setLoaded(true), []);

  return {
    mapStyle: failed ? blank : mapStyleUrl(palette.dark),
    offline: failed,
    onError,
    onLoad,
  };
}
