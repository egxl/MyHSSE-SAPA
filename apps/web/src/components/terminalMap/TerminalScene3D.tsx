import { useEffect, useLayoutEffect, useMemo, useRef, useState, type MutableRefObject } from "react";
import { Canvas, useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import { Edges, OrbitControls } from "@react-three/drei";
import { Color, DoubleSide, Object3D, Vector3, type Group, type InstancedMesh, type Mesh, type MeshBasicMaterial } from "three";
import type { MapPalette } from "./palette";
import { seededRandom, workerDotPositions, type HeatLevel, type MapZone } from "./zoneLayout";

/**
 * Lazy chunk: three.js + r3f + drei load only when the HSSE dashboard shows the map on a
 * WebGL-capable device without reduced motion. Everything spatial comes from zoneLayout.ts.
 */
export interface TerminalSceneProps {
  zones: MapZone[];
  palette: MapPalette;
  selectedId: string | null;
  onSelect: (zoneId: string) => void;
}

/** Camera: fixed pitch, yaw limited to ±30°, clamped zoom, no pan or free fly. */
const POLAR = 0.95;
const YAW_LIMIT = Math.PI / 6;
const BASE_DISTANCE = 22;
const FOCUS_DISTANCE = 18;
const FOCUS_MS = 800;
const TILE_H = 0.24;
const WATER_EDGE_Z = -8.6;

export default function TerminalScene3D({ zones, palette, selectedId, onSelect }: TerminalSceneProps) {
  const focus = zones.find((zone) => zone.zoneId === selectedId)?.layout ?? null;
  const labels = useRef(new Map<string, HTMLDivElement>());
  return (
    <div className="absolute inset-0">
      <Canvas
        shadows
        flat
        dpr={[1, 2]}
        camera={{ fov: 40, near: 0.5, far: 120, position: [0, BASE_DISTANCE * Math.cos(POLAR), BASE_DISTANCE * Math.sin(POLAR)] }}
        gl={{ antialias: true, alpha: true }}
        aria-hidden="true"
      >
        <hemisphereLight args={["#ffffff", palette.ground, palette.dark ? 0.75 : 1.1]} />
        <directionalLight
          position={[8, 16, 9]}
          intensity={palette.dark ? 1.25 : 1.7}
          castShadow
          shadow-mapSize={[1024, 1024]}
          shadow-camera-left={-14}
          shadow-camera-right={14}
          shadow-camera-top={14}
          shadow-camera-bottom={-14}
          shadow-bias={-0.0004}
        />
        <Ground palette={palette} />
        {zones.map((zone) => (
          <ZoneTile key={zone.zoneId} zone={zone} palette={palette} selected={zone.zoneId === selectedId} onSelect={onSelect} />
        ))}
        <Containers zones={zones} palette={palette} />
        <Equipment zones={zones} palette={palette} />
        <Workers zones={zones} palette={palette} />
        {zones.filter((zone) => zone.stopWork).map((zone) => (
          <Beacon key={zone.zoneId} zone={zone} palette={palette} />
        ))}
        <OrbitControls
          makeDefault
          enablePan={false}
          enableDamping
          dampingFactor={0.12}
          minPolarAngle={POLAR}
          maxPolarAngle={POLAR}
          minAzimuthAngle={-YAW_LIMIT}
          maxAzimuthAngle={YAW_LIMIT}
          minDistance={13}
          maxDistance={32}
        />
        <CameraRig focusX={focus ? focus.x : null} focusZ={focus ? focus.z : null} />
        <LabelProjector zones={zones} labels={labels} />
      </Canvas>
      {/* Zone labels are plain DOM (crisp text, no extra React roots), placed each frame by LabelProjector. */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
        {zones.map((zone) => (
          <div
            key={zone.zoneId}
            ref={(el) => {
              if (el) labels.current.set(zone.zoneId, el);
              else labels.current.delete(zone.zoneId);
            }}
            className="absolute left-0 top-0 whitespace-nowrap rounded-md px-1.5 py-0.5 text-[11px] font-semibold leading-tight opacity-0 shadow-sm"
            style={{
              background: "color-mix(in srgb, var(--bg-surface) 84%, transparent)",
              color: "var(--text-primary)",
              outline: zone.zoneId === selectedId ? "1.5px solid var(--tint-primary)" : undefined,
              willChange: "transform",
            }}
          >
            {zone.name} · <span className="apple-tabular">{zone.value}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

/** Low zones stay quiet so the hot ones stand out. */
const TILE_TINT: Record<HeatLevel, number> = { low: 0.28, mid: 0.5, high: 0.68 };

/** Mix in sRGB (like CSS color-mix), so the 3D tiles match the flat map and the zone list. */
function mixHex(from: string, to: string, t: number): string {
  const a = new Color(from).getHexString();
  const b = new Color(to).getHexString();
  const channel = (i: number) => {
    const x = parseInt(a.slice(i, i + 2), 16);
    const y = parseInt(b.slice(i, i + 2), 16);
    return Math.round(x + (y - x) * t).toString(16).padStart(2, "0");
  };
  return `#${channel(0)}${channel(2)}${channel(4)}`;
}

function levelColor(palette: MapPalette, level: HeatLevel): string {
  return level === "high" ? palette.danger : level === "mid" ? palette.warn : palette.safe;
}

function Ground({ palette }: { palette: MapPalette }) {
  return (
    <group>
      <mesh rotation-x={-Math.PI / 2} position={[0, 0, 0]} receiveShadow>
        <planeGeometry args={[70, 50]} />
        <meshStandardMaterial color={palette.road} roughness={1} />
      </mesh>
      <mesh rotation-x={-Math.PI / 2} position={[0, 0.02, WATER_EDGE_Z - 15]}>
        <planeGeometry args={[70, 30]} />
        <meshStandardMaterial color={palette.water} roughness={0.3} metalness={0.1} />
      </mesh>
      {/* Quay wall along the water edge. */}
      <mesh position={[0, 0.16, WATER_EDGE_Z + 0.1]} receiveShadow castShadow>
        <boxGeometry args={[22, 0.32, 0.25]} />
        <meshStandardMaterial color={palette.tileBase} roughness={0.9} />
      </mesh>
      {/* Paved terminal apron under the zones. */}
      <mesh rotation-x={-Math.PI / 2} position={[0, 0.01, -0.3]} receiveShadow>
        <planeGeometry args={[22, 16.6]} />
        <meshStandardMaterial color={palette.ground} roughness={1} />
      </mesh>
    </group>
  );
}

function ZoneTile({ zone, palette, selected, onSelect }: { zone: MapZone; palette: MapPalette; selected: boolean; onSelect: (zoneId: string) => void }) {
  const [hovered, setHovered] = useState(false);
  const { x, z, w, d } = zone.layout;
  const color = useMemo(
    () => mixHex(palette.tileBase, levelColor(palette, zone.level), TILE_TINT[zone.level]),
    [palette, zone.level],
  );
  useEffect(() => () => {
    document.body.style.cursor = "";
  }, []);

  const handleClick = (event: ThreeEvent<MouseEvent>) => {
    event.stopPropagation();
    onSelect(zone.zoneId);
  };

  return (
    <group>
      <mesh
        position={[x, TILE_H / 2, z]}
        receiveShadow
        onClick={handleClick}
        onPointerOver={(event) => {
          event.stopPropagation();
          setHovered(true);
          document.body.style.cursor = "pointer";
        }}
        onPointerOut={() => {
          setHovered(false);
          document.body.style.cursor = "";
        }}
      >
        <boxGeometry args={[w - 0.3, TILE_H, d - 0.3]} />
        <meshStandardMaterial
          color={color}
          roughness={0.85}
          emissive={selected ? palette.tint : hovered ? "#ffffff" : "#000000"}
          emissiveIntensity={selected ? 0.35 : hovered ? 0.08 : 0}
        />
        {selected && <Edges color={palette.tint} />}
      </mesh>
    </group>
  );
}

interface Box {
  x: number;
  y: number;
  z: number;
  sx: number;
  sy: number;
  sz: number;
  color: number;
}

const CONTAINER = { l: 1.2, h: 0.46, w: 0.5 } as const;

/** Container stacks on yards, blocks and the two moored ships, drawn as one instanced mesh. */
function buildContainers(zones: MapZone[]): Box[] {
  const boxes: Box[] = [];
  const stack = (rand: () => number, cx: number, cz: number, baseY: number, maxTier: number) => {
    const tiers = 1 + Math.floor(rand() * maxTier);
    for (let t = 0; t < tiers; t++) {
      boxes.push({ x: cx, y: baseY + CONTAINER.h / 2 + t * CONTAINER.h, z: cz, sx: CONTAINER.l, sy: CONTAINER.h - 0.03, sz: CONTAINER.w - 0.04, color: Math.floor(rand() * 6) });
    }
  };
  for (const zone of zones) {
    const { kind, x, z, w, d } = zone.layout;
    if (kind !== "yard" && kind !== "block") continue;
    const rand = seededRandom(`stacks:${zone.code}`);
    // Blocks keep a lane free for the RTG crane; yards are denser.
    const cols = Math.floor((w - 1.2) / (CONTAINER.l + 0.15));
    const rows = Math.floor((d - 0.9) / (CONTAINER.w + 0.08));
    for (let c = 0; c < cols; c++) {
      if (kind === "block" && c === 2) continue;
      for (let r = 0; r < rows; r++) {
        if (rand() < (kind === "yard" ? 0.22 : 0.15)) continue;
        const cx = x - w / 2 + 0.75 + CONTAINER.l / 2 + c * (CONTAINER.l + 0.15);
        const cz = z - d / 2 + 0.55 + CONTAINER.w / 2 + r * (CONTAINER.w + 0.08);
        stack(rand, cx, cz, TILE_H, kind === "block" ? 4 : 3);
      }
    }
  }
  for (const shipX of [-7, 7]) {
    const rand = seededRandom(`ship:${shipX}`);
    for (let c = 0; c < 3; c++) {
      for (let r = 0; r < 2; r++) stack(rand, shipX - 1.5 + c * 1.35, -10.6 + r * 0.55, 0.75, 2);
    }
  }
  return boxes;
}

function Containers({ zones, palette }: { zones: MapZone[]; palette: MapPalette }) {
  const layoutKey = zones.map((zone) => zone.code).join("|");
  // Stacks depend on the floor plan only, not on the counts, so key the memo on zone codes.
  const boxes = useMemo(() => buildContainers(zones), [layoutKey]);
  const ref = useRef<InstancedMesh>(null);
  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const dummy = new Object3D();
    const color = new Color();
    boxes.forEach((box, i) => {
      dummy.position.set(box.x, box.y, box.z);
      dummy.scale.set(box.sx, box.sy, box.sz);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      mesh.setColorAt(i, color.set(palette.containers[box.color]));
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }, [boxes, palette]);

  return (
    <instancedMesh key={boxes.length} ref={ref} args={[undefined, undefined, boxes.length]} castShadow receiveShadow>
      <boxGeometry />
      <meshStandardMaterial roughness={0.75} />
    </instancedMesh>
  );
}

function Beam({ position, size, color }: { position: [number, number, number]; size: [number, number, number]; color: string }) {
  return (
    <mesh position={position} castShadow>
      <boxGeometry args={size} />
      <meshStandardMaterial color={color} roughness={0.6} />
    </mesh>
  );
}

/** Ship-to-shore cranes on the docks, RTG cranes over the blocks, gate canopies, the rest building. */
function Equipment({ zones, palette }: { zones: MapZone[]; palette: MapPalette }) {
  return (
    <group>
      {zones.map(({ zoneId, layout: { kind, x, z, w, d } }) => {
        if (kind === "dock") {
          return (
            <group key={zoneId}>
              {[-1.5, 1.5].map((dx) => (
                <group key={dx} position={[x + dx, TILE_H, z]}>
                  {[-0.45, 0.45].flatMap((lx) =>
                    [-0.7, 0.7].map((lz) => <Beam key={`${lx}${lz}`} position={[lx, 1.3, lz]} size={[0.12, 2.6, 0.12]} color={palette.crane} />),
                  )}
                  <Beam position={[0, 2.65, -1.6]} size={[0.22, 0.2, 5.4]} color={palette.crane} />
                  <Beam position={[0, 2.95, 0.4]} size={[0.6, 0.45, 0.7]} color={palette.tileBase} />
                </group>
              ))}
            </group>
          );
        }
        if (kind === "block") {
          const cx = x - w / 2 + 0.75 + 2 * (CONTAINER.l + 0.15) + CONTAINER.l / 2;
          return (
            <group key={zoneId} position={[cx, TILE_H, z]}>
              {[-0.55, 0.55].flatMap((lx) =>
                [-(d / 2 - 0.35), d / 2 - 0.35].map((lz) => <Beam key={`${lx}${lz}`} position={[lx, 1.05, lz]} size={[0.14, 2.1, 0.14]} color={palette.rtg} />),
              )}
              {[-0.55, 0.55].map((lx) => (
                <Beam key={lx} position={[lx, 2.12, 0]} size={[0.16, 0.16, d - 0.5]} color={palette.rtg} />
              ))}
              <Beam position={[0, 2.25, 0]} size={[1.3, 0.12, 0.4]} color={palette.rtg} />
            </group>
          );
        }
        if (kind === "gate") {
          return (
            <group key={zoneId} position={[x, TILE_H, z]}>
              {[-1.2, 1.2].flatMap((lx) =>
                [-0.6, 0.6].map((lz) => <Beam key={`${lx}${lz}`} position={[lx, 0.6, lz]} size={[0.1, 1.2, 0.1]} color={palette.tileBase} />),
              )}
              <Beam position={[0, 1.25, 0]} size={[2.8, 0.1, 1.6]} color={palette.tint} />
              <Beam position={[0, 0.3, 0]} size={[0.45, 0.6, 0.45]} color={palette.tileBase} />
              <Beam position={[0.75, 0.45, 0.4]} size={[1.1, 0.06, 0.06]} color={palette.danger} />
            </group>
          );
        }
        if (kind === "rest") {
          return (
            <group key={zoneId} position={[x, TILE_H, z]}>
              <Beam position={[-0.6, 0.35, -0.1]} size={[1.8, 0.7, 1.1]} color={palette.tileBase} />
              <Beam position={[-0.6, 0.75, -0.1]} size={[2, 0.08, 1.3]} color={palette.tint} />
            </group>
          );
        }
        return null;
      })}
      {/* Two moored ships north of the quay. */}
      {[-7, 7].map((shipX) => (
        <mesh key={shipX} position={[shipX, 0.4, -10.35]} castShadow>
          <boxGeometry args={[5.4, 0.7, 1.7]} />
          <meshStandardMaterial color={palette.dark ? "#2c3a4c" : "#3b4b60"} roughness={0.7} />
        </mesh>
      ))}
    </group>
  );
}

/** People on site: one hi-vis dot per person (capped), drifting slowly inside their zone. */
function Workers({ zones, palette }: { zones: MapZone[]; palette: MapPalette }) {
  const dots = useMemo(() => zones.flatMap(workerDotPositions), [zones]);
  const ref = useRef<InstancedMesh>(null);
  const dummy = useMemo(() => new Object3D(), []);

  useFrame(({ clock }) => {
    const mesh = ref.current;
    if (!mesh) return;
    const t = clock.getElapsedTime();
    dots.forEach((dot, i) => {
      dummy.position.set(dot.x + Math.sin(t * 0.5 + dot.phase) * 0.22, TILE_H + 0.16, dot.z + Math.cos(t * 0.4 + dot.phase * 1.3) * 0.16);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
  });

  if (dots.length === 0) return null;
  return (
    <instancedMesh key={dots.length} ref={ref} args={[undefined, undefined, dots.length]} castShadow>
      <sphereGeometry args={[0.14, 12, 10]} />
      <meshStandardMaterial color={palette.worker} emissive={palette.worker} emissiveIntensity={0.45} roughness={0.4} />
    </instancedMesh>
  );
}

/** Stop Work beacon: red column + pulsing ground ring while active; a quieter amber column once cleared. */
function Beacon({ zone, palette }: { zone: MapZone; palette: MapPalette }) {
  const active = zone.stopWork === "active";
  const color = active ? palette.danger : palette.warn;
  const group = useRef<Group>(null);
  const column = useRef<Mesh>(null);
  const ring = useRef<Mesh>(null);

  useFrame(({ clock }, delta) => {
    const t = clock.getElapsedTime();
    // Rise out of the ground once when it appears.
    if (group.current && group.current.scale.y < 1) {
      group.current.scale.y = Math.min(1, group.current.scale.y + delta * 2.2);
    }
    if (column.current) {
      (column.current.material as MeshBasicMaterial).opacity = active ? 0.3 + 0.12 * Math.sin(t * 4) : 0.2;
    }
    if (ring.current) {
      const p = (t % 1.6) / 1.6;
      ring.current.scale.setScalar(1 + p * 2.4);
      (ring.current.material as MeshBasicMaterial).opacity = 0.75 * (1 - p);
    }
  });

  return (
    <group ref={group} position={[zone.layout.x, 0, zone.layout.z]} scale={[1, 0.001, 1]}>
      <mesh ref={column} position={[0, 3.7, 0]}>
        <cylinderGeometry args={[0.32, 0.55, 7, 28, 1, true]} />
        <meshBasicMaterial color={color} transparent opacity={0.3} depthWrite={false} side={DoubleSide} />
      </mesh>
      <mesh position={[0, 7.3, 0]}>
        <sphereGeometry args={[0.34, 20, 16]} />
        <meshBasicMaterial color={color} />
      </mesh>
      {active && (
        <mesh ref={ring} rotation-x={-Math.PI / 2} position={[0, TILE_H + 0.04, 0]}>
          <ringGeometry args={[0.85, 1.05, 48]} />
          <meshBasicMaterial color={color} transparent depthWrite={false} side={DoubleSide} />
        </mesh>
      )}
      <pointLight color={color} intensity={active ? 14 : 6} distance={7} position={[0, 1.6, 0]} />
    </group>
  );
}

/** Pins each zone label to the front edge of its tile by projecting it into screen space. */
function LabelProjector({ zones, labels }: { zones: MapZone[]; labels: MutableRefObject<Map<string, HTMLDivElement>> }) {
  const point = useMemo(() => new Vector3(), []);
  useFrame(({ camera, size }) => {
    for (const zone of zones) {
      const el = labels.current.get(zone.zoneId);
      if (!el) continue;
      const { x, z, d } = zone.layout;
      point.set(x, TILE_H + 0.05, z + d / 2 - 0.2).project(camera);
      const sx = (point.x * 0.5 + 0.5) * size.width;
      const sy = (-point.y * 0.5 + 0.5) * size.height;
      el.style.transform = `translate(${sx}px, ${sy}px) translate(-50%, -50%)`;
      el.style.opacity = "1";
    }
  });
  return null;
}

interface OrbitLike {
  target: Vector3;
  update: () => void;
}

/** Eases the orbit target (and zoom) toward the focused zone over 800 ms; back to the overview when nothing is selected. */
function CameraRig({ focusX, focusZ }: { focusX: number | null; focusZ: number | null }) {
  const camera = useThree((state) => state.camera);
  const controls = useThree((state) => state.controls) as unknown as OrbitLike | null;
  const anim = useRef<{ start: number; fromT: Vector3; toT: Vector3; fromD: number; toD: number } | null>(null);

  useEffect(() => {
    if (!controls) return;
    const toT = focusX === null || focusZ === null ? new Vector3(0, 0, 0.4) : new Vector3(focusX * 0.7, 0, focusZ * 0.7);
    anim.current = {
      start: performance.now(),
      fromT: controls.target.clone(),
      toT,
      fromD: camera.position.distanceTo(controls.target),
      toD: focusX === null ? BASE_DISTANCE : FOCUS_DISTANCE,
    };
  }, [camera, controls, focusX, focusZ]);

  useFrame(() => {
    const a = anim.current;
    if (!a || !controls) return;
    const t = Math.min(1, (performance.now() - a.start) / FOCUS_MS);
    const eased = 1 - Math.pow(1 - t, 4);
    const direction = camera.position.clone().sub(controls.target).normalize();
    controls.target.lerpVectors(a.fromT, a.toT, eased);
    camera.position.copy(controls.target).addScaledVector(direction, a.fromD + (a.toD - a.fromD) * eased);
    controls.update();
    if (t >= 1) anim.current = null;
  });

  return null;
}
