import {
  BOSS_MONITOR_POSE,
  CABINET_BUTTON_LOCAL_OFFSETS,
  CABINET_SLOTS,
  DEFAULT_PLAYER_POSE,
  FLOOR_COIN_MAGNET_RADIUS,
  FLOOR_COIN_SPAWN_ZONES,
  MAX_FLOOR_COINS,
  MAX_MACHINES,
  PILLAR_OBSTACLE_BOXES,
  RAYCAST_MEDAL_RANGE,
  RAYCAST_PICKUP_RANGE,
  ROOM_DIMENSIONS,
  ROOM_WALK_BOUNDS,
  TERMINAL_OBSTACLE_BOX,
  TERMINAL_POSE,
  TURRET_POSE,
} from "../game/constants";
import { clampPlayerPose } from "../game/engine";
import type {
  CabinetSlot,
  Hand,
  ObstacleBox,
} from "../game/types";

export {
  BOSS_MONITOR_POSE,
  CABINET_BUTTON_LOCAL_OFFSETS,
  CABINET_SLOTS,
  DEFAULT_PLAYER_POSE,
  FLOOR_COIN_MAGNET_RADIUS,
  FLOOR_COIN_SPAWN_ZONES,
  MAX_FLOOR_COINS,
  MAX_MACHINES,
  PILLAR_OBSTACLE_BOXES,
  RAYCAST_MEDAL_RANGE,
  RAYCAST_PICKUP_RANGE,
  ROOM_DIMENSIONS,
  ROOM_WALK_BOUNDS,
  TERMINAL_OBSTACLE_BOX,
  TERMINAL_POSE,
  TURRET_POSE,
};

export const CABINET_DIMENSIONS = {
  width: 0.54,
  height: 1.48,
  depth: 0.58,
} as const;

export const PILLAR_DIMENSIONS = {
  width: 0.6,
  height: 4.0,
  depth: 0.6,
} as const;

export interface PillarPose {
  id: string;
  x: number;
  y: number;
  z: number;
  width: number;
  height: number;
  depth: number;
}

const PILLAR_IDS = ["sw", "se", "nw", "ne"] as const;

export const PILLAR_POSES: readonly PillarPose[] = PILLAR_OBSTACLE_BOXES.map(
  (box, index) => ({
    id: PILLAR_IDS[index] ?? `pillar-${index}`,
    x: (box.minX + box.maxX) * 0.5,
    y: PILLAR_DIMENSIONS.height * 0.5,
    z: (box.minZ + box.maxZ) * 0.5,
    width: box.maxX - box.minX,
    height: PILLAR_DIMENSIONS.height,
    depth: box.maxZ - box.minZ,
  }),
);

export const BOSS_MONITOR_SIZE = {
  width: 4.8,
  height: 2.5,
  depth: 0.22,
} as const;

export interface PatrolBeaconPose {
  id: string;
  x: number;
  y: number;
  z: number;
  phase: number;
}

export const PATROL_BEACON_POSES: readonly PatrolBeaconPose[] = [
  { id: "nw", x: -2.65, y: 3.65, z: -5.6, phase: 0 },
  { id: "ne", x: 2.65, y: 3.65, z: -5.6, phase: Math.PI * 0.5 },
  { id: "mw", x: -3.5, y: 3.85, z: 0.4, phase: Math.PI },
  { id: "me", x: 3.5, y: 3.85, z: 0.4, phase: Math.PI * 1.5 },
] as const;

export interface FluorescentFixturePose {
  id: string;
  x: number;
  y: number;
  z: number;
  rotY: number;
  length: number;
}

export const FLUORESCENT_FIXTURE_POSES: readonly FluorescentFixturePose[] = [
  {
    id: "west-front",
    x: -2.35,
    y: 3.88,
    z: 0.55,
    rotY: Math.PI / 2,
    length: 2.2,
  },
  {
    id: "west-back",
    x: -2.35,
    y: 3.88,
    z: -2.55,
    rotY: Math.PI / 2,
    length: 2.2,
  },
  {
    id: "east-front",
    x: 2.35,
    y: 3.88,
    z: 0.55,
    rotY: Math.PI / 2,
    length: 2.2,
  },
  {
    id: "east-back",
    x: 2.35,
    y: 3.88,
    z: -2.55,
    rotY: Math.PI / 2,
    length: 2.2,
  },
  { id: "center-north", x: 0, y: 3.88, z: -4.45, rotY: 0, length: 2.2 },
  { id: "center-south", x: 0, y: 3.88, z: 3.35, rotY: 0, length: 2.2 },
] as const;

export type CableCurvePoints = readonly [
  readonly [number, number, number],
  readonly [number, number, number],
  readonly [number, number, number],
];

export const CEILING_CABLE_CURVES: readonly CableCurvePoints[] = [
  [
    [-7.8, 3.84, 1.8],
    [-5.4, 3.3, 1.4],
    [-3.1, 3.92, 0.9],
  ],
  [
    [7.8, 3.84, 1.8],
    [5.4, 3.34, 1.3],
    [3.1, 3.92, 0.9],
  ],
  [
    [-4.8, 3.88, -2.9],
    [-2.5, 3.26, -3.5],
    [-0.45, 3.92, -3.9],
  ],
  [
    [4.8, 3.88, -2.9],
    [2.5, 3.28, -3.5],
    [0.45, 3.92, -3.9],
  ],
  [
    [-4.8, 3.88, 2.6],
    [-2.4, 3.22, 3.1],
    [-0.6, 3.92, 3.35],
  ],
  [
    [4.8, 3.88, 2.6],
    [2.7, 3.24, 2.95],
    [0.6, 3.92, 3.35],
  ],
] as const;

export const PLAYER_MOVEMENT = {
  walkSpeed: 4.5,
  sprintSpeed: 6.8,
  keyYawSpeed: 2.0,
  keyPitchSpeed: 1.5,
} as const;

const OBSTACLE_PUSH_EPS = 0.001;
const MAX_SUBSTEP_DIST = 0.14;
const MAX_SUBSTEPS = 2000;
const MAX_TRAVEL_DIST = MAX_SUBSTEPS * MAX_SUBSTEP_DIST;

function normalizeZero(value: number): number {
  return value === 0 ? 0 : value;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function sanitizeActiveMachineCount(activeMachineCount: number): number {
  if (
    typeof activeMachineCount !== "number" ||
    Number.isNaN(activeMachineCount)
  ) {
    return 0;
  }
  if (activeMachineCount === -Infinity) return 0;
  if (activeMachineCount === Infinity) return CABINET_SLOTS.length;
  return clamp(Math.floor(activeMachineCount), 0, CABINET_SLOTS.length);
}

function slotToObstacleBox(slot: CabinetSlot): ObstacleBox {
  return {
    minX: slot.x - slot.halfX,
    maxX: slot.x + slot.halfX,
    minZ: slot.z - slot.halfZ,
    maxZ: slot.z + slot.halfZ,
  };
}

export function getActiveObstacles(activeMachineCount: number): ObstacleBox[] {
  const safeCount = sanitizeActiveMachineCount(activeMachineCount);
  return [
    ...PILLAR_OBSTACLE_BOXES,
    TERMINAL_OBSTACLE_BOX,
    ...CABINET_SLOTS.slice(0, safeCount).map(slotToObstacleBox),
  ];
}

export function computeCabinetButtonWorldPosition(
  slot: CabinetSlot,
  hand: Hand,
): { x: number; y: number; z: number } {
  const { lx, ly, lz } = CABINET_BUTTON_LOCAL_OFFSETS[hand];
  const cos = Math.cos(slot.rotY);
  const sin = Math.sin(slot.rotY);
  return {
    x: normalizeZero(slot.x + lx * cos + lz * sin),
    y: normalizeZero(ly),
    z: normalizeZero(slot.z - lx * sin + lz * cos),
  };
}

function isInsidePaddedBox(
  x: number,
  z: number,
  radius: number,
  box: ObstacleBox,
): boolean {
  return (
    x > box.minX - radius &&
    x < box.maxX + radius &&
    z > box.minZ - radius &&
    z < box.maxZ + radius
  );
}

function isClearOfAllBoxes(
  x: number,
  z: number,
  radius: number,
  obstacles: readonly ObstacleBox[],
): boolean {
  for (const box of obstacles) {
    if (isInsidePaddedBox(x, z, radius, box)) {
      return false;
    }
  }
  return true;
}

function pushOutOfBox(
  x: number,
  z: number,
  radius: number,
  box: ObstacleBox,
): { x: number; z: number } {
  const closestX = clamp(x, box.minX, box.maxX);
  const closestZ = clamp(z, box.minZ, box.maxZ);
  const dx = x - closestX;
  const dz = z - closestZ;
  const distSq = dx * dx + dz * dz;

  if (distSq >= radius * radius) {
    return { x, z };
  }

  if (distSq > 1e-9) {
    const dist = Math.sqrt(distSq);
    const push = radius - dist + OBSTACLE_PUSH_EPS;
    return {
      x: x + (dx / dist) * push,
      z: z + (dz / dist) * push,
    };
  }

  const penLeft = x - box.minX;
  const penRight = box.maxX - x;
  const penBack = z - box.minZ;
  const penFront = box.maxZ - z;
  const minPen = Math.min(penLeft, penRight, penBack, penFront);

  if (minPen === penLeft) {
    return { x: box.minX - radius - OBSTACLE_PUSH_EPS, z };
  }
  if (minPen === penRight) {
    return { x: box.maxX + radius + OBSTACLE_PUSH_EPS, z };
  }
  if (minPen === penBack) {
    return { x, z: box.minZ - radius - OBSTACLE_PUSH_EPS };
  }
  return { x, z: box.maxZ + radius + OBSTACLE_PUSH_EPS };
}

function tryResolveCandidate(
  tx: number,
  tz: number,
  radius: number,
  obstacles: readonly ObstacleBox[],
): { x: number; z: number; clear: boolean } {
  let rx = clamp(tx, ROOM_WALK_BOUNDS.minX, ROOM_WALK_BOUNDS.maxX);
  let rz = clamp(tz, ROOM_WALK_BOUNDS.minZ, ROOM_WALK_BOUNDS.maxZ);

  for (let pass = 0; pass < 3; pass++) {
    for (const box of obstacles) {
      const pushed = pushOutOfBox(rx, rz, radius, box);
      rx = clamp(pushed.x, ROOM_WALK_BOUNDS.minX, ROOM_WALK_BOUNDS.maxX);
      rz = clamp(pushed.z, ROOM_WALK_BOUNDS.minZ, ROOM_WALK_BOUNDS.maxZ);
    }
  }

  return {
    x: rx,
    z: rz,
    clear: isClearOfAllBoxes(rx, rz, radius, obstacles),
  };
}

export function resolvePlayerMovement(
  x: number,
  z: number,
  dx: number,
  dz: number,
  activeMachineCount = 1,
): { x: number; z: number } {
  const safeCount = sanitizeActiveMachineCount(activeMachineCount);
  const safeX = Number.isFinite(x) ? x : DEFAULT_PLAYER_POSE.x;
  const safeZ = Number.isFinite(z) ? z : DEFAULT_PLAYER_POSE.z;
  const safeDx = Number.isFinite(dx) ? dx : 0;
  const safeDz = Number.isFinite(dz) ? dz : 0;

  const obstacles = getActiveObstacles(safeCount);
  const radius = ROOM_WALK_BOUNDS.playerRadius;

  let curX = clamp(safeX, ROOM_WALK_BOUNDS.minX, ROOM_WALK_BOUNDS.maxX);
  let curZ = clamp(safeZ, ROOM_WALK_BOUNDS.minZ, ROOM_WALK_BOUNDS.maxZ);

  if (!isClearOfAllBoxes(curX, curZ, radius, obstacles)) {
    const recovered = clampPlayerPose({ x: curX, z: curZ }, safeCount);
    curX = recovered.x;
    curZ = recovered.z;
  }

  let effDx = safeDx;
  let effDz = safeDz;
  const maxAbs = Math.max(Math.abs(effDx), Math.abs(effDz));
  if (maxAbs > 0) {
    let dist = Math.hypot(effDx, effDz);
    if (!Number.isFinite(dist) || dist > MAX_TRAVEL_DIST) {
      const nx = effDx / maxAbs;
      const nz = effDz / maxAbs;
      const norm = Math.hypot(nx, nz);
      effDx = (nx / norm) * MAX_TRAVEL_DIST;
      effDz = (nz / norm) * MAX_TRAVEL_DIST;
      dist = MAX_TRAVEL_DIST;
    }
    const substeps = Math.max(1, Math.ceil(dist / MAX_SUBSTEP_DIST));
    const sx = effDx / substeps;
    const sz = effDz / substeps;

    for (let step = 0; step < substeps; step++) {
      const prevX = curX;
      const prevZ = curZ;
      const combined = tryResolveCandidate(
        curX + sx,
        curZ + sz,
        radius,
        obstacles,
      );
      if (combined.clear) {
        curX = combined.x;
        curZ = combined.z;
      } else {
        const xOnly =
          Math.abs(sx) > 1e-9
            ? tryResolveCandidate(curX + sx, curZ, radius, obstacles)
            : null;
        const zOnly =
          Math.abs(sz) > 1e-9
            ? tryResolveCandidate(curX, curZ + sz, radius, obstacles)
            : null;

        if (xOnly?.clear && zOnly?.clear) {
          const moveX = Math.hypot(xOnly.x - curX, xOnly.z - curZ);
          const moveZ = Math.hypot(zOnly.x - curX, zOnly.z - curZ);
          if (moveX >= moveZ) {
            curX = xOnly.x;
            curZ = xOnly.z;
          } else {
            curX = zOnly.x;
            curZ = zOnly.z;
          }
        } else if (xOnly?.clear) {
          curX = xOnly.x;
          curZ = xOnly.z;
        } else if (zOnly?.clear) {
          curX = zOnly.x;
          curZ = zOnly.z;
        }
      }

      if (curX === prevX && curZ === prevZ) {
        break;
      }
    }
  }

  if (
    !isClearOfAllBoxes(curX, curZ, radius, obstacles) ||
    curX < ROOM_WALK_BOUNDS.minX ||
    curX > ROOM_WALK_BOUNDS.maxX ||
    curZ < ROOM_WALK_BOUNDS.minZ ||
    curZ > ROOM_WALK_BOUNDS.maxZ
  ) {
    const clamped = clampPlayerPose({ x: curX, z: curZ }, safeCount);
    curX = clamped.x;
    curZ = clamped.z;
  }

  return {
    x: normalizeZero(curX),
    z: normalizeZero(curZ),
  };
}
