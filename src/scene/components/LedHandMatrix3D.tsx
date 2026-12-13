import { useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import type { Hand, MachineState, Outcome } from "../../game/types";

export const LED_GRID_SIZE = 21;
export const LED_ACTIVE_BULB_COUNT = 305;
export const DEFAULT_LED_DISPLAY_RADIUS = 0.088;
export const LED_BANK_CAPACITY = 10;

export const LED_PATTERNS: Record<Hand | "idle", readonly string[]> = {
  rock: [
    ".....................",
    ".....................",
    "......###.###........",
    ".....#...#...###.....",
    "....#....#...#..#....",
    "...#.#...#...#..#.#..",
    "...#.#...#...#..#..#.",
    "...#.#...#...#..#..#.",
    "...#.########...#..#.",
    "...#.#.......#..#..#.",
    "...#.#.......#.....#.",
    "...#.#########.....#.",
    "...#...............#.",
    "....#.............#..",
    "....#............#...",
    ".....#..........#....",
    "......#........#.....",
    "......#........#.....",
    ".......########......",
    ".....................",
    ".....................",
  ],
  scissors: [
    ".....................",
    "......##.....##......",
    ".....#..#...#..#.....",
    "....#..#....#..#.....",
    ".....#..#..#..#......",
    ".....#..#..#..#......",
    "......#..##..#.......",
    "......#......####....",
    "....###......#..#.#..",
    "...#...#.....#..#..#.",
    "...#...######...#..#.",
    "...#..#......#.....#.",
    "...#..#......#.....#.",
    "....#..######.....#..",
    "....#............#...",
    ".....#..........#....",
    "......#........#.....",
    "......#........#.....",
    ".......########......",
    ".....................",
    ".....................",
  ],
  paper: [
    ".....................",
    ".........##..........",
    ".....##.#..#.##......",
    "....#..##..##..#.....",
    "....#..#....#..#.#...",
    "....#..#....#..##.#..",
    "....#..#....#..#..#..",
    ".##.#..#....#..#..#..",
    ".#.##.............#..",
    ".#..#.............#..",
    "..#...............#..",
    "...#.............#...",
    "....#............#...",
    "....#...........#....",
    ".....#..........#....",
    ".....#.........#.....",
    "......#.......#......",
    "......#.......#......",
    ".......#######.......",
    ".....................",
    ".....................",
  ],
  idle: [
    ".....................",
    ".....................",
    ".......#######.......",
    ".....##.......##.....",
    "....#...........#....",
    "....#...........#....",
    "..............##.#...",
    "............##..#....",
    "..........##.........",
    ".........#...........",
    ".........#...........",
    ".........#...........",
    ".....................",
    ".........#...........",
    ".........#...........",
    ".....................",
    ".....................",
    ".....................",
    ".....................",
    ".....................",
    ".....................",
  ],
};

export interface LedBulbCoord {
  gridX: number;
  gridY: number;
  localX: number;
  localY: number;
}

export function buildLedBulbCoords(
  displayRadius: number = DEFAULT_LED_DISPLAY_RADIUS,
): LedBulbCoord[] {
  const coords: LedBulbCoord[] = [];
  const maxDistSq = 99 * 99;
  for (let y = 0; y < LED_GRID_SIZE; y++) {
    const dy = 10 * y + 5 - 105;
    for (let x = 0; x < LED_GRID_SIZE; x++) {
      const dx = 10 * x + 5 - 105;
      if (dx * dx + dy * dy <= maxDistSq) {
        coords.push({
          gridX: x,
          gridY: y,
          localX: (dx / 105) * displayRadius,
          localY: (-dy / 105) * displayRadius, // flip Y so fingertips point +Y and thumb points -X
        });
      }
    }
  }
  return coords;
}

export type LedVisualMode = "idle" | Outcome;

export interface LedVisualState {
  hand: Hand | undefined;
  mode: LedVisualMode;
}

export function resolveLedVisualState(
  machine: Pick<MachineState, "lastResult"> | null | undefined,
): LedVisualState {
  if (!machine?.lastResult) {
    return { hand: undefined, mode: "idle" };
  }
  return {
    hand: machine.lastResult.cpuHand,
    mode: machine.lastResult.outcome,
  };
}

const COLOR_LED_OFF = new THREE.Color("#1a1d26");
const COLOR_LED_RED = new THREE.Color("#ff2222").multiplyScalar(1.2);
const COLOR_LED_AMBER = new THREE.Color("#ffb000").multiplyScalar(1.15);

const SCRATCH_OBJ = new THREE.Object3D();
const SCRATCH_MATRIX = new THREE.Matrix4();

export interface LedHandMatrix3DProps {
  hand?: Hand;
  mode?: LedVisualMode;
  displayRadius?: number;
  showBacking?: boolean;
  showLens?: boolean;
  position?: [number, number, number];
  rotation?: [number, number, number];
  name?: string;
}

export function LedHandMatrix3D({
  hand,
  mode = "idle",
  displayRadius = DEFAULT_LED_DISPLAY_RADIUS,
  showBacking = true,
  showLens = true,
  position,
  rotation,
  name = "led-hand-matrix",
}: LedHandMatrix3DProps) {
  const safeRadius =
    Number.isFinite(displayRadius) && displayRadius > 0
      ? displayRadius
      : DEFAULT_LED_DISPLAY_RADIUS;
  const bulbsRef = useRef<THREE.InstancedMesh>(null);
  const lastSigRef = useRef<string>("");
  const lastRadiusRef = useRef<number>(-1);

  const coords = useMemo(
    () => buildLedBulbCoords(safeRadius),
    [safeRadius],
  );
  const bulbRadius = safeRadius * 0.036;

  useLayoutEffect(() => {
    const mesh = bulbsRef.current;
    if (!mesh) return;

    if (lastRadiusRef.current !== safeRadius) {
      lastRadiusRef.current = safeRadius;
      lastSigRef.current = "";
      for (let i = 0; i < coords.length; i++) {
        const c = coords[i];
        SCRATCH_OBJ.position.set(c.localX, c.localY, -0.012);
        SCRATCH_OBJ.rotation.set(Math.PI / 2, 0, 0);
        SCRATCH_OBJ.scale.setScalar(1);
        SCRATCH_OBJ.updateMatrix();
        mesh.setMatrixAt(i, SCRATCH_OBJ.matrix);
        mesh.setColorAt(i, COLOR_LED_OFF);
      }
      mesh.count = coords.length;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) {
        mesh.instanceColor.needsUpdate = true;
      }
      mesh.computeBoundingSphere();
    }

    const effectiveHand = hand;
    const effectiveMode: LedVisualMode = effectiveHand ? mode : "idle";
    const sig = `${effectiveHand ?? "idle"}:${effectiveMode}`;
    if (sig !== lastSigRef.current) {
      lastSigRef.current = sig;
      const pattern = LED_PATTERNS[effectiveHand ?? "idle"];
      const litColor =
        effectiveHand === undefined || effectiveMode === "draw"
          ? COLOR_LED_AMBER
          : COLOR_LED_RED;

      for (let i = 0; i < coords.length; i++) {
        const c = coords[i];
        const isLit = pattern[c.gridY]?.[c.gridX] === "#";
        mesh.setColorAt(i, isLit ? litColor : COLOR_LED_OFF);
      }
      if (mesh.instanceColor) {
        mesh.instanceColor.needsUpdate = true;
      }
    }
  }, [coords, safeRadius, hand, mode]);

  useLayoutEffect(() => {
    return () => {
      lastSigRef.current = "";
      lastRadiusRef.current = -1;
    };
  }, []);

  return (
    <group name={name} position={position} rotation={rotation}>
      {showBacking && (
        <mesh
          position={[0, 0, -0.014]}
          castShadow={false}
          receiveShadow={false}
        >
          <circleGeometry args={[safeRadius * 1.04, 24]} />
          <meshBasicMaterial color="#050609" />
        </mesh>
      )}

      <instancedMesh
        ref={bulbsRef}
        args={[undefined, undefined, coords.length]}
        castShadow={false}
        receiveShadow={false}
      >
        <sphereGeometry
          args={[bulbRadius, 6, 2, 0, Math.PI * 2, 0, Math.PI * 0.5]}
        />
        <meshBasicMaterial color="#ffffff" toneMapped={false} />
      </instancedMesh>

      {showLens && (
        <mesh
          position={[0, 0, 0.002]}
          castShadow={false}
          receiveShadow={false}
        >
          <circleGeometry args={[safeRadius * 1.05, 24]} />
          <meshStandardMaterial
            color="#07090e"
            roughness={0.14}
            metalness={0.15}
            transparent
            opacity={0.24}
            depthWrite={false}
            side={THREE.FrontSide}
          />
        </mesh>
      )}
    </group>
  );
}

export interface LedMatrixCabinetAnchor {
  machine: MachineState;
  worldMatrix: THREE.Matrix4;
}

export interface LedHandMatrixBank3DProps {
  anchors: readonly LedMatrixCabinetAnchor[];
  displayRadius?: number;
  showBacking?: boolean;
  showLens?: boolean;
  capacity?: number;
}

export function LedHandMatrixBank3D({
  anchors,
  displayRadius = DEFAULT_LED_DISPLAY_RADIUS,
  showBacking = false,
  showLens = true,
  capacity = LED_BANK_CAPACITY,
}: LedHandMatrixBank3DProps) {
  const safeCap = Number.isFinite(capacity)
    ? Math.max(1, Math.min(LED_BANK_CAPACITY, Math.floor(capacity)))
    : LED_BANK_CAPACITY;
  const safeRadius =
    Number.isFinite(displayRadius) && displayRadius > 0
      ? displayRadius
      : DEFAULT_LED_DISPLAY_RADIUS;

  const bulbsRef = useRef<THREE.InstancedMesh>(null);
  const lensRef = useRef<THREE.InstancedMesh>(null);
  const backingRef = useRef<THREE.InstancedMesh>(null);

  const lastSigsRef = useRef<string[]>([]);
  const lastMatrixHashRef = useRef<string>("");

  const coords = useMemo(
    () => buildLedBulbCoords(safeRadius),
    [safeRadius],
  );
  const maxBulbs = safeCap * coords.length;
  const bulbRadius = safeRadius * 0.036;

  useLayoutEffect(() => {
    const bulbs = bulbsRef.current;
    if (!bulbs) return;

    // Initialize full capacity on mount so USE_INSTANCING_COLOR compiles immediately
    if (lastSigsRef.current.length !== safeCap) {
      lastSigsRef.current = Array.from({ length: safeCap }, () => "");
      lastMatrixHashRef.current = "";
      SCRATCH_OBJ.position.set(0, -100, 0);
      SCRATCH_OBJ.rotation.set(Math.PI / 2, 0, 0);
      SCRATCH_OBJ.scale.setScalar(1);
      SCRATCH_OBJ.updateMatrix();
      for (let i = 0; i < maxBulbs; i++) {
        bulbs.setMatrixAt(i, SCRATCH_OBJ.matrix);
        bulbs.setColorAt(i, COLOR_LED_OFF);
      }
      bulbs.instanceMatrix.needsUpdate = true;
      if (bulbs.instanceColor) {
        bulbs.instanceColor.needsUpdate = true;
      }
    }

    const activeCount = Math.min(anchors.length, safeCap);

    // Update instance transforms only when cabinet slot transforms or count change
    let matrixHash = `${activeCount}|${safeRadius}`;
    for (let c = 0; c < activeCount; c++) {
      const m = anchors[c].worldMatrix.elements;
      matrixHash += `|${m[0].toFixed(3)},${m[2].toFixed(3)},${m[5].toFixed(3)},${m[10].toFixed(3)},${m[12].toFixed(3)},${m[13].toFixed(3)},${m[14].toFixed(3)}`;
    }

    if (matrixHash !== lastMatrixHashRef.current) {
      lastMatrixHashRef.current = matrixHash;
      for (let c = 0; c < activeCount; c++) {
        const cabWorld = anchors[c].worldMatrix;
        const baseIdx = c * coords.length;
        for (let i = 0; i < coords.length; i++) {
          const coord = coords[i];
          SCRATCH_OBJ.position.set(coord.localX, coord.localY, -0.012);
          SCRATCH_OBJ.rotation.set(Math.PI / 2, 0, 0);
          SCRATCH_OBJ.scale.setScalar(1);
          SCRATCH_OBJ.updateMatrix();
          SCRATCH_MATRIX.multiplyMatrices(cabWorld, SCRATCH_OBJ.matrix);
          bulbs.setMatrixAt(baseIdx + i, SCRATCH_MATRIX);
        }

        if (lensRef.current) {
          SCRATCH_OBJ.position.set(0, 0, 0.002);
          SCRATCH_OBJ.rotation.set(0, 0, 0);
          SCRATCH_OBJ.scale.setScalar(1);
          SCRATCH_OBJ.updateMatrix();
          SCRATCH_MATRIX.multiplyMatrices(cabWorld, SCRATCH_OBJ.matrix);
          lensRef.current.setMatrixAt(c, SCRATCH_MATRIX);
        }

        if (backingRef.current) {
          SCRATCH_OBJ.position.set(0, 0, -0.014);
          SCRATCH_OBJ.rotation.set(0, 0, 0);
          SCRATCH_OBJ.scale.setScalar(1);
          SCRATCH_OBJ.updateMatrix();
          SCRATCH_MATRIX.multiplyMatrices(cabWorld, SCRATCH_OBJ.matrix);
          backingRef.current.setMatrixAt(c, SCRATCH_MATRIX);
        }
      }

      bulbs.count = activeCount * coords.length;
      bulbs.visible = activeCount > 0;
      bulbs.instanceMatrix.needsUpdate = true;
      bulbs.computeBoundingSphere();

      if (lensRef.current) {
        lensRef.current.count = activeCount;
        lensRef.current.visible = activeCount > 0;
        lensRef.current.instanceMatrix.needsUpdate = true;
        lensRef.current.computeBoundingSphere();
      }
      if (backingRef.current) {
        backingRef.current.count = activeCount;
        backingRef.current.visible = activeCount > 0;
        backingRef.current.instanceMatrix.needsUpdate = true;
        backingRef.current.computeBoundingSphere();
      }
    }

    for (let c = activeCount; c < safeCap; c++) {
      lastSigsRef.current[c] = "";
    }

    let colorsDirty = false;
    for (let c = 0; c < activeCount; c++) {
      const visual = resolveLedVisualState(anchors[c].machine);
      const sig = `${visual.hand ?? "idle"}:${visual.mode}`;
      if (sig === lastSigsRef.current[c]) continue;
      lastSigsRef.current[c] = sig;
      colorsDirty = true;

      const pattern = LED_PATTERNS[visual.hand ?? "idle"];
      const litColor =
        visual.hand === undefined || visual.mode === "draw"
          ? COLOR_LED_AMBER
          : COLOR_LED_RED;
      const baseIdx = c * coords.length;
      for (let i = 0; i < coords.length; i++) {
        const coord = coords[i];
        const isLit = pattern[coord.gridY]?.[coord.gridX] === "#";
        bulbs.setColorAt(baseIdx + i, isLit ? litColor : COLOR_LED_OFF);
      }
    }

    if (colorsDirty && bulbs.instanceColor) {
      bulbs.instanceColor.needsUpdate = true;
    }
  }, [anchors, safeCap, coords, safeRadius, maxBulbs]);

  useLayoutEffect(() => {
    return () => {
      lastSigsRef.current = [];
      lastMatrixHashRef.current = "";
    };
  }, []);

  return (
    <group name="led-hand-matrix-bank">
      {showBacking && (
        <instancedMesh
          ref={backingRef}
          args={[undefined, undefined, safeCap]}
          castShadow={false}
          receiveShadow={false}
          frustumCulled={false}
        >
          <circleGeometry args={[safeRadius * 1.04, 24]} />
          <meshBasicMaterial color="#050609" />
        </instancedMesh>
      )}

      <instancedMesh
        ref={bulbsRef}
        args={[undefined, undefined, maxBulbs]}
        castShadow={false}
        receiveShadow={false}
        frustumCulled={false}
      >
        <sphereGeometry
          args={[bulbRadius, 6, 2, 0, Math.PI * 2, 0, Math.PI * 0.5]}
        />
        <meshBasicMaterial color="#ffffff" toneMapped={false} />
      </instancedMesh>

      {showLens && (
        <instancedMesh
          ref={lensRef}
          args={[undefined, undefined, safeCap]}
          castShadow={false}
          receiveShadow={false}
          frustumCulled={false}
        >
          <circleGeometry args={[safeRadius * 1.05, 24]} />
          <meshStandardMaterial
            color="#07090e"
            roughness={0.14}
            metalness={0.15}
            transparent
            opacity={0.24}
            depthWrite={false}
            side={THREE.FrontSide}
          />
        </instancedMesh>
      )}
    </group>
  );
}
