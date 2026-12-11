import "./maplibreWorker";
import "maplibre-gl/dist/maplibre-gl.css";
import { useEffect, useMemo, useRef, useState } from "react";
import MapGL, { Layer, Marker, Source, type MapLayerMouseEvent, type MapRef } from "react-map-gl/maplibre";
import type { CircleLayerSpecification, FillLayerSpecification, LineLayerSpecification } from "maplibre-gl";
import { CalibrateOverlay } from "./CalibrateOverlay";
import { useBasemapStyle } from "./useBasemapStyle";
import { layoutBounds, layoutToGeoJSON, worldToLngLat, zoneCentroid } from "./geo";
import type { MapPalette } from "./palette";
import { HEAT_LEVEL_VAR, seededRandom, workerDotPositions, type MapZone } from "./zoneLayout";

export const OSM_ATTRIBUTION = '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> contributors';

export { MAP_STYLE_DARK, MAP_STYLE_LIGHT, mapStyleUrl } from "./mapStyle";

/** A hazard report pin: one per pending report group, placed deterministically inside its zone. */
export interface MapReportPin {
  id: string;
  zoneId: string;
  label: string;
}

export interface GeoTerminalMapProps {
  zones: MapZone[];
  reports?: MapReportPin[];
  /** Slow idle camera orbit (kiosk / autoplay). */
  orbit?: boolean;
  selectedId: string | null;
  onSelect: (zoneId: string) => void;
  palette: MapPalette;
}

const LEVEL_COLOR = (palette: MapPalette) => ({ low: palette.safe, mid: palette.warn, high: palette.danger });

export default function GeoTerminalMap({ zones, reports = [], orbit = false, selectedId, onSelect, palette }: GeoTerminalMapProps) {
  const mapRef = useRef<MapRef>(null);
  const basemap = useBasemapStyle(palette);
  const calibrate = import.meta.env.DEV && new URLSearchParams(window.location.search).get("calibrate") === "1";
  const [satellite, setSatellite] = useState(false);
  const [anchorVersion, setAnchorVersion] = useState(0);
  // The map mounts lazily: a zone selected before it exists (demo ?focus=) is flown to on load.
  const [mapReady, setMapReady] = useState(false);

  const layouts = useMemo(() => Object.fromEntries(zones.map((zone) => [zone.zoneId, zone.layout])), [zones]);
  const bounds = useMemo(() => layoutBounds(layouts), [layouts]);

  const geojson = useMemo(() => {
    const colors = LEVEL_COLOR(palette);
    const byId = new Map(zones.map((zone) => [zone.zoneId, zone]));
    const collection = layoutToGeoJSON(layouts);
    return {
      ...collection,
      features: collection.features.map((feature) => {
        const zone = byId.get(feature.properties.code)!;
        return {
          ...feature,
          properties: {
            ...feature.properties,
            color: colors[zone.level],
            selected: zone.zoneId === selectedId ? 1 : 0,
            stopWork: zone.stopWork === "active" ? 1 : 0,
          },
        };
      }),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layouts, zones, palette, selectedId, anchorVersion]);

  // Selecting a zone eases the camera to it.
  useEffect(() => {
    const zone = zones.find((candidate) => candidate.zoneId === selectedId);
    if (!zone || !mapRef.current) return;
    const [lng, lat] = zoneCentroid(zone.layout);
    mapRef.current.easeTo({ center: [lng, lat], zoom: Math.max(mapRef.current.getZoom(), 16.5), duration: 700 });
  }, [selectedId, zones, mapReady]);

  // People: one dot per person per zone, fixed positions inside the polygon.
  const peopleGeoJSON = useMemo(
    () => ({
      type: "FeatureCollection" as const,
      features: zones.flatMap((zone) =>
        workerDotPositions(zone).map((dot, index) => ({
          type: "Feature" as const,
          properties: { code: zone.code, index },
          geometry: { type: "Point" as const, coordinates: worldToLngLat(dot.x, dot.z) },
        })),
      ),
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [zones, anchorVersion],
  );

  const reportPins = useMemo(() => {
    const byId = new Map(zones.map((zone) => [zone.zoneId, zone]));
    return reports.flatMap((report) => {
      const zone = byId.get(report.zoneId);
      if (!zone) return [];
      const rand = seededRandom(`report:${report.id}`);
      const { x, z, w, d } = zone.layout;
      const [lng, lat] = worldToLngLat(x + (rand() - 0.5) * (w - 1.2), z + (rand() - 0.5) * (d - 1));
      return [{ ...report, lng, lat }];
    });
  }, [reports, zones]);

  const stopWorkZones = useMemo(() => zones.filter((zone) => zone.stopWork === "active"), [zones]);

  // Idle orbit: slow bearing drift until the user touches the map or orbit is turned off.
  useEffect(() => {
    if (!orbit) return;
    const map = mapRef.current;
    if (!map) return;
    let frame = 0;
    let last = performance.now();
    const tick = (now: number) => {
      map.setBearing(map.getBearing() + ((now - last) / 1000) * 4);
      last = now;
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [orbit]);

  const peopleLayer: Omit<CircleLayerSpecification, "source"> = {
    id: "people-dots",
    type: "circle",
    paint: {
      "circle-radius": 3.5,
      "circle-color": "#FFD60A",
      "circle-stroke-color": palette.dark ? "#000" : "#fff",
      "circle-stroke-width": 1,
    },
  };

  const fill: Omit<FillLayerSpecification, "source"> = {
    id: "zones-fill",
    type: "fill",
    paint: { "fill-color": ["get", "color"], "fill-opacity": ["case", ["==", ["get", "selected"], 1], 0.7, 0.45] },
  };
  const outline: Omit<LineLayerSpecification, "source"> = {
    id: "zones-line",
    type: "line",
    paint: {
      "line-color": ["case", ["==", ["get", "selected"], 1], palette.tint, ["get", "color"]],
      "line-width": ["case", ["==", ["get", "selected"], 1], 3, 1.5],
    },
  };

  const handleClick = (event: MapLayerMouseEvent) => {
    const id = event.features?.[0]?.properties?.code;
    if (typeof id === "string") onSelect(id);
  };

  return (
    <>
    {calibrate && <CalibrateOverlay onChange={() => setAnchorVersion((value) => value + 1)} satellite={satellite} onSatelliteChange={setSatellite} />}
    <MapGL
      ref={mapRef}
      mapStyle={basemap.mapStyle}
      onError={basemap.onError}
      onLoad={() => {
        basemap.onLoad();
        setMapReady(true);
      }}
      initialViewState={{ bounds, fitBoundsOptions: { padding: 36 } }}
      interactiveLayerIds={["zones-fill"]}
      onClick={handleClick}
      cursor="pointer"
      attributionControl={{ compact: false, customAttribution: OSM_ATTRIBUTION }}
      style={{ position: "absolute", inset: 0 }}
      maxPitch={60}
    >
      {calibrate && satellite && (
        <Source
          id="calibration-imagery"
          type="raster"
          tiles={["https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"]}
          tileSize={256}
          maxzoom={19}
          attribution="Imagery © Esri and contributors"
        >
          <Layer id="calibration-imagery" type="raster" beforeId="zones-fill" />
        </Source>
      )}
      <Source id="zones" type="geojson" data={geojson}>
        <Layer {...fill} />
        <Layer {...outline} />
      </Source>
      <Source id="people" type="geojson" data={peopleGeoJSON}>
        <Layer {...peopleLayer} />
      </Source>
      {reportPins.map((pin) => (
        <Marker key={pin.id} longitude={pin.lng} latitude={pin.lat} anchor="bottom" style={{ pointerEvents: "none" }}>
          <span
            role="img"
            aria-label={`Laporan bahaya: ${pin.label}`}
            className="block rounded-full border-2 border-white px-1.5 py-0.5 text-[10px] font-bold leading-none text-white shadow"
            style={{ background: "var(--k3-warn)" }}
          >
            !
          </span>
        </Marker>
      ))}
      {stopWorkZones.map((zone) => {
        const [lng, lat] = zoneCentroid(zone.layout);
        return (
          <Marker key={`sw-${zone.zoneId}`} longitude={lng} latitude={lat} anchor="center" style={{ pointerEvents: "none" }}>
            <span data-testid="stop-work-marker" role="img" aria-label={`Stop Work aktif di ${zone.name}`} className="relative block h-9 w-9">
              <span className="absolute inset-0 animate-ping rounded-full" style={{ background: "var(--k3-danger)", opacity: 0.5 }} />
              <span
                className="absolute inset-1.5 flex items-center justify-center rounded-full border-2 border-white text-[11px] font-black text-white"
                style={{ background: "var(--k3-danger)" }}
              >
                ✋
              </span>
            </span>
          </Marker>
        );
      })}
      {zones.map((zone) => {
        const [lng, lat] = zoneCentroid(zone.layout);
        return (
          <Marker key={zone.zoneId} longitude={lng} latitude={lat} anchor="center" style={{ pointerEvents: "none" }}>
            <span
              className="rounded-md px-1.5 py-0.5 text-[10px] font-semibold leading-none"
              style={{ background: palette.dark ? "rgba(0,0,0,.55)" : "rgba(255,255,255,.8)", color: palette.label }}
            >
              {zone.code}
              <span className="ml-1 apple-tabular" style={{ color: HEAT_LEVEL_VAR[zone.level] }}>
                {zone.density}
              </span>
            </span>
          </Marker>
        );
      })}
    </MapGL>
    </>
  );
}
