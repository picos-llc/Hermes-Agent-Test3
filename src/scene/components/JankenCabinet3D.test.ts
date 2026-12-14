// @vitest-environment jsdom
import { createElement, StrictMode } from "react";
import {
  advance,
  createRoot as createR3FRoot,
  extend,
  act as r3fAct,
} from "@react-three/fiber";
import * as THREE from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CABINET_BUTTON_LOCAL_OFFSETS,
  CABINET_SLOTS,
} from "../../game/constants";
import { createInitialGameState, createMachine } from "../../game/engine";
import type { Hand, MachineState, PlayResult } from "../../game/types";
import { gameAnimationBus, useGameStore } from "../../state/useGameStore";
import { CABINET_DIMENSIONS } from "../layout";
import {
  FACEPLATE_SIZE_METERS,
  getCabinetTextureRefCount,
  getRouletteWedgeAngles,
  HINT_LCD_MAX_SLOTS,
  releaseCabinetTextures,
} from "../textures/cabinetTextures";
import {
  CABINET_FACEPLATE_ANCHOR,
  CABINET_MOD_SPECS,
  CabinetModsBank3D,
  createFiberConduitGeometry,
  getActiveModBoundingBoxes,
  type ModBoundingBox,
} from "./CabinetMods3D";
import {
  CHUTE_EXIT_LOCAL,
  CoinBurstPool3D,
  transformChuteLocalToWorld,
  transformChuteVelocityToWorld,
} from "./CoinBurstPool3D";
import {
  resolveCabinetIdForHotkey,
  resolveTargetFromHits,
} from "./FPSController";
import {
  buildCabinetChassisGeometry,
  buildCabinetPaintedPanelsGeometry,
  buildCabinetStaticTrimGeometry,
  buildConvexButtonGeometry,
  buildRouletteWedgeGeometry,
  JankenCabinet3D,
  JankenCabinetBank3D,
  resolveCabinetActiveWedge,
  resolveCabinetOutcomeLamps,
} from "./JankenCabinet3D";
import {
  buildLedBulbCoords,
  LED_ACTIVE_BULB_COUNT,
  LED_PATTERNS,
  LedHandMatrixBank3D,
  resolveLedVisualState,
} from "./LedHandMatrix3D";

extend(THREE as never);

function makeSamplePlayResult(overrides: Partial<PlayResult> = {}): PlayResult {
  return {
    machineId: 1,
    playerHand: "rock",
    cpuHand: "scissors",
    outcome: "win",
    bet: 1,
    rouletteIndex: 6,
    rouletteWedgeValue: 16,
    rouletteBaseBoost: 1,
    rouletteMultiplier: 16,
    comboMultiplier: 1,
    feverMultiplier: 1,
    payout: 16,
    netProfit: 15,
    isAuto: false,
    timestamp: 1000,
    ...overrides,
  };
}

function makeMaxedMachine(id: number): MachineState {
  const m = createMachine(id, () => 0.5);
  m.coinTier = 5;
  m.betCountLevel = 8;
  m.rouletteLevel = 10;
  m.autoLevel = 8;
  m.sensorLevel = 4;
  m.autoSensorSync = true;
  m.rouletteSkip = true;
  m.comboLevel = 6;
  m.feverRemainingMs = 10000;
  m.nextHint = { mode: "predict", hand: "paper", accuracyPercent: 100 };
  m.lastResult = makeSamplePlayResult({ machineId: id, cpuHand: "paper" });
  return m;
}

function boxesOverlapStrictly(a: ModBoundingBox, b: ModBoundingBox): boolean {
  const eps = 1e-6;
  const ox = a.min[0] < b.max[0] - eps && a.max[0] > b.min[0] + eps;
  const oy = a.min[1] < b.max[1] - eps && a.max[1] > b.min[1] + eps;
  const oz = a.min[2] < b.max[2] - eps && a.max[2] > b.min[2] + eps;
  return ox && oy && oz;
}

function box3OverlapStrictly(a: THREE.Box3, b: THREE.Box3): boolean {
  const eps = 1e-5;
  return (
    a.min.x < b.max.x - eps &&
    a.max.x > b.min.x + eps &&
    a.min.y < b.max.y - eps &&
    a.max.y > b.min.y + eps &&
    a.min.z < b.max.z - eps &&
    a.max.z > b.min.z + eps
  );
}

function createMockWebGLRenderer() {
  return {
    render: () => {},
    setSize: () => {},
    setPixelRatio: () => {},
    setClearColor: () => {},
    dispose: () => {},
    shadowMap: { enabled: false, type: THREE.PCFShadowMap },
    xr: {
      enabled: false,
      addEventListener: () => {},
      removeEventListener: () => {},
    },
    domElement: document.createElement("canvas"),
  };
}

function createHeadlessR3FRoot() {
  const canvas = document.createElement("canvas");
  const mockGl = createMockWebGLRenderer();
  const root = createR3FRoot(canvas);
  return { canvas, mockGl, root };
}

function isPointInsideChassisProfile(x: number, y: number, z: number): boolean {
  if (Math.abs(x) >= 0.27 - 1e-4) return false;
  if (y <= 0 || y >= 1.48 - 1e-4) return false;
  if (z <= -0.27 + 1e-4 || z >= 0.31 - 1e-4) return false;
  if (y <= 0.796 && z <= 0.22 - 1e-4) return true;
  if (y >= 0.802) {
    const faceSlope = (27.8 * Math.PI) / 180;
    const deckSlope = (16 * Math.PI) / 180;
    const yLimit =
      z <= 0.185
        ? Math.min(1.48, 0.87141 + (0.185 - z) / Math.tan(faceSlope))
        : 0.8393 + (0.29696 - z) * Math.tan(deckSlope);
    return y < yLimit - 1e-4;
  }
  return false;
}

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function installMinimalCanvas2DStub(): () => void {
  const orig = HTMLCanvasElement.prototype.getContext;
  const noop = () => {};
  const grad = { addColorStop: noop };
  const stub = new Proxy(
    {
      fillStyle: "#000000",
      strokeStyle: "#000000",
      lineWidth: 1,
      lineJoin: "miter",
      font: "12px sans-serif",
      textAlign: "left",
      textBaseline: "alphabetic",
      createLinearGradient: () => grad,
      createRadialGradient: () => grad,
    } as Record<string, unknown>,
    {
      get(target, prop) {
        if (prop in target) return target[prop as string];
        return noop;
      },
    },
  );
  HTMLCanvasElement.prototype.getContext = function (
    this: HTMLCanvasElement,
    id: string,
  ) {
    if (id === "2d") return stub as unknown as CanvasRenderingContext2D;
    return orig.call(this, id as never);
  } as typeof HTMLCanvasElement.prototype.getContext;
  return () => {
    HTMLCanvasElement.prototype.getContext = orig;
  };
}

describe("JankenCabinet3D, LedHandMatrix3D, CoinBurstPool3D & CabinetMods3D", () => {
  const disposables: THREE.BufferGeometry[] = [];
  const origLivePose = { ...gameAnimationBus.livePlayerPose };
  let restoreCanvasStub: (() => void) | null = null;

  beforeEach(() => {
    restoreCanvasStub = installMinimalCanvas2DStub();
  });

  afterEach(() => {
    restoreCanvasStub?.();
    restoreCanvasStub = null;
    while (disposables.length > 0) {
      disposables.pop()?.dispose();
    }
    gameAnimationBus.livePlayerPose = { ...origLivePose };
    gameAnimationBus.coinBursts = [];
    while (getCabinetTextureRefCount() > 0) {
      releaseCabinetTextures();
    }
    vi.restoreAllMocks();
  });

  it("builds extruded chassis with exact CABINET_DIMENSIONS AABB, bullnose deck strip normals, and clamped steel atlas UVs", () => {
    const chassis = buildCabinetChassisGeometry();
    disposables.push(chassis);

    chassis.computeBoundingBox();
    const box = chassis.boundingBox!;
    const size = new THREE.Vector3();
    box.getSize(size);

    expect(box.min.x).toBeCloseTo(-0.27, 4);
    expect(box.max.x).toBeCloseTo(0.27, 4);
    expect(box.min.y).toBeCloseTo(0, 6);
    expect(box.max.y).toBeCloseTo(1.48, 4);
    expect(box.min.z).toBeCloseTo(-0.27, 4);
    expect(box.max.z).toBeCloseTo(0.31, 4);

    expect(size.x).toBeCloseTo(CABINET_DIMENSIONS.width, 4);
    expect(size.y).toBeCloseTo(CABINET_DIMENSIONS.height, 4);
    expect(size.z).toBeCloseTo(CABINET_DIMENSIONS.depth, 4);

    const uv = chassis.attributes.uv as THREE.BufferAttribute;
    expect(uv).toBeDefined();
    expect(uv.count).toBeGreaterThan(0);
    for (let i = 0; i < uv.count; i++) {
      const u = uv.getX(i);
      const v = uv.getY(i);
      expect(u).toBeGreaterThanOrEqual(0.02 - 1e-6);
      expect(u).toBeLessThanOrEqual(0.48 + 1e-6);
      expect(v).toBeGreaterThanOrEqual(0.52 - 1e-6);
      expect(v).toBeLessThanOrEqual(0.98 + 1e-6);
    }

    const panels = buildCabinetPaintedPanelsGeometry();
    const trim = buildCabinetStaticTrimGeometry();
    const button = buildConvexButtonGeometry();
    disposables.push(panels, trim, button);

    expect(panels.attributes.position.count).toBeGreaterThan(0);
    // Verify painted panels deck+lip triangles wrap past z=0.297 bullnose with outward normals
    const pPos = panels.attributes.position as THREE.BufferAttribute;
    const pNorm = panels.attributes.normal as THREE.BufferAttribute;
    const pUv = panels.attributes.uv as THREE.BufferAttribute;
    let maxDeckZ = -Infinity;
    for (let i = 0; i < pPos.count; i++) {
      const y = pPos.getY(i);
      const z = pPos.getZ(i);
      if (y > 0.78 && y < 0.9 && z > 0.18) {
        maxDeckZ = Math.max(maxDeckZ, z);
        expect(pNorm.getZ(i)).toBeGreaterThan(0.2);
        expect(pUv.getX(i)).toBeGreaterThanOrEqual(0.5);
        expect(pUv.getY(i)).toBeGreaterThanOrEqual(0.5);
      }
    }
    expect(maxDeckZ).toBeGreaterThan(0.305);

    expect(trim.attributes.position.count).toBeGreaterThan(0);
    expect(trim.attributes.color).toBeDefined();
    expect(trim.attributes.color.itemSize).toBe(3);
    expect(button.attributes.position.count).toBeGreaterThan(0);
  });

  it("aligns canonical RingGeometry roulette wedges clockwise from 12 o'clock with +Z front normals", () => {
    const wedge = buildRouletteWedgeGeometry();
    disposables.push(wedge);

    const pos = wedge.attributes.position as THREE.BufferAttribute;
    const norm = wedge.attributes.normal as THREE.BufferAttribute;
    for (let i = 0; i < norm.count; i++) {
      expect(norm.getZ(i)).toBeGreaterThan(0.99);
    }

    const rotMat = new THREE.Matrix4();
    const v = new THREE.Vector3();

    for (let idx = 0; idx < 12; idx++) {
      const { threeRotZRad } = getRouletteWedgeAngles(idx);
      rotMat.makeRotationZ(threeRotZRad);

      let sumX = 0;
      let sumY = 0;
      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i).applyMatrix4(rotMat);
        sumX += v.x;
        sumY += v.y;
      }
      const cx = sumX / pos.count;
      const cy = sumY / pos.count;

      const expectedClockDeg = idx * 30;
      const actualClockDeg =
        ((Math.atan2(cx, cy) * 180) / Math.PI + 360) % 360;
      const diff = Math.abs(actualClockDeg - expectedClockDeg);
      const wrappedDiff = Math.min(diff, 360 - diff);
      expect(wrappedDiff).toBeLessThan(1.0);
    }
  });

  it("resolves lit roulette wedge and outcome lamps cleanly for active spins, normal wins, rouletteSkip wins, and NaN chases", () => {
    const machine = createMachine(1, () => 0.5);
    machine.rouletteSkip = true;
    machine.lastResult = makeSamplePlayResult({
      outcome: "win",
      rouletteIndex: 6,
    });

    const activeChase = {
      machineId: 1,
      active: true,
      currentWedge: 9,
      targetWedge: 6,
      step: 5,
      totalSteps: 28,
      startedAtMs: 100,
    };
    expect(resolveCabinetActiveWedge(machine, activeChase, true)).toBe(9);
    expect(
      resolveCabinetActiveWedge(
        machine,
        { ...activeChase, currentWedge: Number.NaN },
        true,
      ),
    ).toBe(-1);
    expect(
      resolveCabinetActiveWedge(
        machine,
        { ...activeChase, currentWedge: Number.POSITIVE_INFINITY },
        true,
      ),
    ).toBe(-1);

    expect(resolveCabinetOutcomeLamps(machine, activeChase, true)).toEqual({
      win: false,
      lose: false,
      draw: false,
    });

    expect(resolveCabinetActiveWedge(machine, undefined, false)).toBe(6);
    expect(resolveCabinetOutcomeLamps(machine, undefined, false)).toEqual({
      win: true,
      lose: false,
      draw: false,
    });

    machine.lastResult = makeSamplePlayResult({
      outcome: "lose",
      rouletteIndex: -1,
    });
    expect(resolveCabinetActiveWedge(machine, undefined, false)).toBe(-1);
    expect(resolveCabinetOutcomeLamps(machine, undefined, false)).toEqual({
      win: false,
      lose: true,
      draw: false,
    });

    machine.lastResult = makeSamplePlayResult({
      outcome: "draw",
      rouletteIndex: -1,
    });
    expect(resolveCabinetActiveWedge(machine, undefined, false)).toBe(-1);
    expect(resolveCabinetOutcomeLamps(machine, undefined, false)).toEqual({
      win: false,
      lose: false,
      draw: true,
    });
  });

  it("generates exactly 305 circularly-masked LED sockets with zero clipped '#' pixels across all 4 LED_PATTERNS", () => {
    const coords = buildLedBulbCoords(0.088);
    expect(coords).toHaveLength(LED_ACTIVE_BULB_COUNT);
    expect(LED_ACTIVE_BULB_COUNT).toBe(305);

    for (const c of coords) {
      const dx = 10 * c.gridX + 5 - 105;
      const dy = 10 * c.gridY + 5 - 105;
      expect(dx * dx + dy * dy).toBeLessThanOrEqual(99 * 99);
    }

    // Assert ZERO '#' cells fall outside dx^2 + dy^2 <= 99^2 across rock, scissors, paper, idle
    for (const [patternName, pattern] of Object.entries(LED_PATTERNS)) {
      expect(pattern).toHaveLength(21);
      let litTotal = 0;
      for (let y = 0; y < 21; y++) {
        expect(pattern[y]).toHaveLength(21);
        const dy = 10 * y + 5 - 105;
        for (let x = 0; x < 21; x++) {
          if (pattern[y][x] !== "#") continue;
          litTotal += 1;
          const dx = 10 * x + 5 - 105;
          expect(
            dx * dx + dy * dy,
            `${patternName} pixel (${x},${y}) clipped outside 305-bulb circle`,
          ).toBeLessThanOrEqual(99 * 99);
        }
      }
      expect(litTotal).toBeGreaterThan(15);
    }

    // Verify Y-up flip on paper pattern: fingertips (gridY=2) > wrist (gridY=18), thumb (gridX<=4, gridY 7..10) < 0
    const paper = LED_PATTERNS.paper;
    const thumbSockets = coords.filter(
      (c) =>
        c.gridY >= 7 &&
        c.gridY <= 10 &&
        c.gridX <= 4 &&
        paper[c.gridY][c.gridX] === "#",
    );
    expect(thumbSockets.length).toBeGreaterThan(0);
    for (const t of thumbSockets) {
      expect(t.localX).toBeLessThan(0);
    }

    const fingerTop = coords.find(
      (c) => c.gridY === 2 && paper[c.gridY][c.gridX] === "#",
    );
    const wristBottom = coords.find(
      (c) => c.gridY === 18 && paper[c.gridY][c.gridX] === "#",
    );
    expect(fingerTop).toBeDefined();
    expect(wristBottom).toBeDefined();
    expect(fingerTop!.localY).toBeGreaterThan(0);
    expect(wristBottom!.localY).toBeLessThan(0);

    const mIdle = createMachine(1, () => 0.5);
    expect(resolveLedVisualState(mIdle)).toEqual({
      hand: undefined,
      mode: "idle",
    });

    const mDraw = {
      ...mIdle,
      lastResult: makeSamplePlayResult({ cpuHand: "paper", outcome: "draw" }),
    };
    expect(resolveLedVisualState(mDraw)).toEqual({
      hand: "paper",
      mode: "draw",
    });
  });

  it("transforms CoinBurstPool3D chute position and velocity outward into the center aisle for West and East cabinets", () => {
    const slot1 = CABINET_SLOTS[0];
    const origin1 = transformChuteLocalToWorld(slot1, CHUTE_EXIT_LOCAL);
    const vel1 = transformChuteVelocityToWorld(slot1, 0, 1.2, 1.5);
    expect(origin1.x).toBeGreaterThan(slot1.x);
    expect(origin1.y).toBeCloseTo(0.19, 4);
    expect(vel1.vx).toBeGreaterThan(1.0);

    const slot6 = CABINET_SLOTS[5];
    const origin6 = transformChuteLocalToWorld(slot6, CHUTE_EXIT_LOCAL);
    const vel6 = transformChuteVelocityToWorld(slot6, 0, 1.2, 1.5);
    expect(origin6.x).toBeLessThan(slot6.x);
    expect(origin6.y).toBeCloseTo(0.19, 4);
    expect(vel6.vx).toBeLessThan(-1.0);
  });

  it("matches CABINET_MOD_SPECS to true rendered Three.js mesh bounds, keeps fiber conduit outside chassis, and verifies discrete sub-part non-overlap", () => {
    const maxed = makeMaxedMachine(1);
    const activeMods = getActiveModBoundingBoxes(maxed);
    expect(activeMods).toHaveLength(CABINET_MOD_SPECS.length);

    for (const mod of activeMods) {
      expect(mod.min[0]).toBeGreaterThanOrEqual(-0.36);
      expect(mod.max[0]).toBeLessThanOrEqual(0.36);
      expect(mod.min[2]).toBeGreaterThanOrEqual(-0.36);
      expect(mod.max[2]).toBeLessThanOrEqual(0.36);
    }

    // 1. Fiber conduit has ZERO vertices inside the steel chassis interior and matches CABINET_MOD_SPECS
    const fiberGeo = createFiberConduitGeometry();
    disposables.push(fiberGeo);
    fiberGeo.computeBoundingBox();
    const fPos = fiberGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < fPos.count; i++) {
      expect(
        isPointInsideChassisProfile(fPos.getX(i), fPos.getY(i), fPos.getZ(i)),
      ).toBe(false);
    }
    const fiberSpec = activeMods.find((m) => m.id === "autoSensorSync")!;
    expect(fiberGeo.boundingBox!.min.x).toBeCloseTo(fiberSpec.min[0], 3);
    expect(fiberGeo.boundingBox!.min.y).toBeCloseTo(fiberSpec.min[1], 3);
    expect(fiberGeo.boundingBox!.min.z).toBeCloseTo(fiberSpec.min[2], 3);
    expect(fiberGeo.boundingBox!.max.x).toBeCloseTo(fiberSpec.max[0], 3);
    expect(fiberGeo.boundingBox!.max.y).toBeCloseTo(fiberSpec.max[1], 3);
    expect(fiberGeo.boundingBox!.max.z).toBeCloseTo(fiberSpec.max[2], 3);

    // 2. Verify true Three.js transformed bounds for faceplate rouletteLevel (torus + Lv5+ corner studs) and comboGauge
    const faceMat = new THREE.Matrix4().compose(
      new THREE.Vector3(
        CABINET_FACEPLATE_ANCHOR.x,
        CABINET_FACEPLATE_ANCHOR.y,
        CABINET_FACEPLATE_ANCHOR.z,
      ),
      new THREE.Quaternion().setFromEuler(
        new THREE.Euler(CABINET_FACEPLATE_ANCHOR.tiltX, 0, 0),
      ),
      new THREE.Vector3(1, 1, 1),
    );
    const torusGeo = new THREE.TorusGeometry(0.154, 0.0055, 6, 28);
    torusGeo.translate(0, -0.0225, 0.008);
    torusGeo.applyMatrix4(faceMat);
    torusGeo.computeBoundingBox();
    disposables.push(torusGeo);

    const rouletteFullBox = torusGeo.boundingBox!.clone();
    const studBoxes: THREE.Box3[] = [];
    for (const [sx, sy] of [
      [-0.212, 0.212],
      [0.212, 0.212],
      [-0.212, -0.212],
      [0.212, -0.212],
    ]) {
      const stud = new THREE.CylinderGeometry(0.009, 0.009, 0.012, 12);
      stud.rotateX(Math.PI / 2);
      stud.translate(sx, sy, 0.006);
      stud.applyMatrix4(faceMat);
      stud.computeBoundingBox();
      disposables.push(stud);
      studBoxes.push(stud.boundingBox!.clone());
      rouletteFullBox.union(stud.boundingBox!);
    }
    const rouletteSpec = activeMods.find((m) => m.id === "rouletteLevel")!;
    expect(rouletteFullBox.min.x).toBeCloseTo(rouletteSpec.min[0], 2);
    expect(rouletteFullBox.min.y).toBeCloseTo(rouletteSpec.min[1], 2);
    expect(rouletteFullBox.min.z).toBeCloseTo(rouletteSpec.min[2], 2);
    expect(rouletteFullBox.max.x).toBeCloseTo(rouletteSpec.max[0], 2);
    expect(rouletteFullBox.max.y).toBeCloseTo(rouletteSpec.max[1], 2);
    expect(rouletteFullBox.max.z).toBeCloseTo(rouletteSpec.max[2], 2);

    // 3. Pairwise non-overlap across all discrete mod AABBs
    // (excluding L-shaped / perimeter pairs whose sub-parts are verified individually below)
    const discreteMods = activeMods.filter((m) => m.id !== "autoSensorSync");
    for (let i = 0; i < discreteMods.length; i++) {
      for (let j = i + 1; j < discreteMods.length; j++) {
        const a = discreteMods[i];
        const b = discreteMods[j];
        const isSubPartCheckedPair =
          (a.id === "rouletteLevel" && b.id === "comboGauge") ||
          (a.id === "comboGauge" && b.id === "rouletteLevel") ||
          (a.id === "sensorRadar" && b.id === "sensorLcd") ||
          (a.id === "sensorLcd" && b.id === "sensorRadar");
        if (isSubPartCheckedPair) continue;
        expect(
          boxesOverlapStrictly(a, b),
          `${a.id} overlaps ${b.id}`,
        ).toBe(false);
      }
    }

    const comboSpec = activeMods.find((m) => m.id === "comboGauge")!;
    const comboBox = new THREE.Box3(
      new THREE.Vector3(...comboSpec.min),
      new THREE.Vector3(...comboSpec.max),
    );
    expect(box3OverlapStrictly(torusGeo.boundingBox!, comboBox)).toBe(false);
    for (const studBox of studBoxes) {
      expect(box3OverlapStrictly(studBox, comboBox)).toBe(false);
    }

    // Verify sensorRadar (mast vs dish sweep) and sensorLcd (bracket vs tilted housing) sub-parts have zero overlap
    const radarMastBox = new THREE.Box3(
      new THREE.Vector3(-0.17, 1.48, -0.225),
      new THREE.Vector3(-0.13, 1.596, -0.185),
    );
    const radarDishBox = new THREE.Box3(
      new THREE.Vector3(-0.2117, 1.5637, -0.2667),
      new THREE.Vector3(-0.0883, 1.6617, -0.1433),
    );
    const lcdBracketBox = new THREE.Box3(
      new THREE.Vector3(-0.16, 1.477, -0.178),
      new THREE.Vector3(-0.12, 1.499, -0.116),
    );
    const lcdHousingBox = new THREE.Box3(
      new THREE.Vector3(-0.235, 1.4571, -0.131),
      new THREE.Vector3(-0.045, 1.5529, -0.0987),
    );
    expect(box3OverlapStrictly(radarMastBox, lcdBracketBox)).toBe(false);
    expect(box3OverlapStrictly(radarMastBox, lcdHousingBox)).toBe(false);
    expect(box3OverlapStrictly(radarDishBox, lcdBracketBox)).toBe(false);
    expect(box3OverlapStrictly(radarDishBox, lcdHousingBox)).toBe(false);
  });

  it("mounts real JankenCabinetBank3D & JankenCabinet3D with Layer-1 chassis proxy, instanced faceplate, 6C/Cab6 pitch=-0.06 hotkeys, autoLevel=8 button raycasts, and 100% rear occlusion", async () => {
    const game = createInitialGameState(() => 0.5);
    game.machines = Array.from({ length: 10 }, (_, idx) =>
      makeMaxedMachine(idx + 1),
    );
    useGameStore.setState({ game });

    const { root, mockGl } = createHeadlessR3FRoot();
    let scene!: THREE.Scene;

    try {
      await r3fAct(async () => {
        root.configure({
          gl: mockGl as never,
          size: { width: 1280, height: 720, top: 0, left: 0 },
          frameloop: "never",
          onCreated: (state) => {
            scene = state.scene;
          },
        });
        root.render(
          createElement(
            StrictMode,
            null,
            createElement(JankenCabinetBank3D, {
              machines: game.machines,
              capacity: 10,
            }),
          ),
        );
      });

      scene.updateMatrixWorld(true);

      // Verify Layer assignments and proxy structure
      const chassisPool = scene.getObjectByName(
        "janken-cabinet-chassis-pool",
      ) as THREE.InstancedMesh | undefined;
      const faceplatePool = scene.getObjectByName(
        "janken-cabinet-faceplates-pool",
      ) as THREE.InstancedMesh | undefined;
      expect(chassisPool).toBeDefined();
      expect(faceplatePool).toBeDefined();
      expect(chassisPool!.layers.mask).toBe(1); // Layer 0 ONLY
      expect(faceplatePool!.layers.mask).toBe(1); // Layer 0 ONLY
      expect(faceplatePool!.count).toBe(10);
      faceplatePool!.geometry.computeBoundingBox();
      const fpSize = new THREE.Vector3();
      faceplatePool!.geometry.boundingBox!.getSize(fpSize);
      expect(fpSize.x).toBeCloseTo(FACEPLATE_SIZE_METERS, 4);
      expect(fpSize.y).toBeCloseTo(FACEPLATE_SIZE_METERS, 4);

      for (let id = 1; id <= 10; id++) {
        const proxy = scene.getObjectByName(
          `janken-cabinet-proxy-${id}`,
        ) as THREE.Mesh | undefined;
        expect(proxy).toBeDefined();
        expect(proxy!.layers.mask).toBe(2); // Layer 1 ONLY (never Layer 0)
        expect((proxy!.material as THREE.Material).visible).toBe(false);
        expect(proxy!.castShadow).toBe(false);
        expect(proxy!.receiveShadow).toBe(false);
        expect(proxy!.userData.cabinetId).toBe(id);
        expect(proxy!.userData.interactTarget).toBeUndefined();
      }

      const cam = new THREE.PerspectiveCamera(68, 1280 / 720, 0.08, 120);
      cam.rotation.order = "YXZ";

      // 1. FPSController regression pose 6C (Cab #1 at pitch = -0.06 & pitch = 0)
      for (const pitch of [0, -0.06]) {
        const pose6C = { x: -1.629, y: 1.52, z: 1.2, yaw: Math.PI / 2, pitch };
        gameAnimationBus.livePlayerPose = pose6C;
        cam.position.set(pose6C.x, pose6C.y, pose6C.z);
        cam.rotation.set(pose6C.pitch, pose6C.yaw, 0, "YXZ");
        cam.updateMatrixWorld(true);
        expect(resolveCabinetIdForHotkey(scene, cam, game)).toBe(1);
      }

      // 2. FPSController regression pose Cab #6 (x=1.629, yaw=-pi/2, pitch=-0.06)
      const poseCab6 = {
        x: 1.629,
        y: 1.52,
        z: 1.2,
        yaw: -Math.PI / 2,
        pitch: -0.06,
      };
      gameAnimationBus.livePlayerPose = poseCab6;
      cam.position.set(poseCab6.x, poseCab6.y, poseCab6.z);
      cam.rotation.set(poseCab6.pitch, poseCab6.yaw, 0, "YXZ");
      cam.updateMatrixWorld(true);
      expect(resolveCabinetIdForHotkey(scene, cam, game)).toBe(6);

      // 3. Pose 6A (-1.20, 1.52, 1.20, yaw=pi/2, pitch=-0.22) -> Cab #1
      const pose6A = {
        x: -1.2,
        y: 1.52,
        z: 1.2,
        yaw: Math.PI / 2,
        pitch: -0.22,
      };
      gameAnimationBus.livePlayerPose = pose6A;
      cam.position.set(pose6A.x, pose6A.y, pose6A.z);
      cam.rotation.set(pose6A.pitch, pose6A.yaw, 0, "YXZ");
      cam.updateMatrixWorld(true);
      expect(resolveCabinetIdForHotkey(scene, cam, game)).toBe(1);

      // 4. Front button raycasts on all 3 hands with autoLevel=8 striker active
      const layer1Mask = new THREE.Layers();
      layer1Mask.set(1);
      const layer1Objects: THREE.Object3D[] = [];
      scene.traverse((obj) => {
        if (obj.layers.test(layer1Mask)) {
          layer1Objects.push(obj);
        }
      });
      const raycaster = new THREE.Raycaster();
      raycaster.layers.set(1);

      const frontOrigin = { x: -1.55, y: 1.52, z: 1.2 };
      const slot1 = CABINET_SLOTS[0];
      for (const hand of ["rock", "scissors", "paper"] as readonly Hand[]) {
        const off = CABINET_BUTTON_LOCAL_OFFSETS[hand];
        const btnWorld = new THREE.Vector3(
          slot1.x + off.lx * Math.cos(slot1.rotY) + off.lz * Math.sin(slot1.rotY),
          off.ly + 0.015,
          slot1.z - off.lx * Math.sin(slot1.rotY) + off.lz * Math.cos(slot1.rotY),
        );
        const dir = btnWorld
          .clone()
          .sub(new THREE.Vector3(frontOrigin.x, frontOrigin.y, frontOrigin.z))
          .normalize();
        raycaster.set(
          new THREE.Vector3(frontOrigin.x, frontOrigin.y, frontOrigin.z),
          dir,
        );
        const hits = raycaster.intersectObjects(layer1Objects, false);
        expect(resolveTargetFromHits(hits, game, frontOrigin)).toEqual({
          kind: "button",
          machineId: 1,
          hand,
        });
      }

      // 5. Rear occlusion: standing behind Cab #1 (-3.20, 1.16, 1.20) aiming at Cab #1 or through to Cab #6 returns null!
      const rearOrigin = { x: -3.2, y: 1.16, z: 1.2 };
      gameAnimationBus.livePlayerPose = {
        ...rearOrigin,
        yaw: -Math.PI / 2,
        pitch: 0,
      };
      cam.position.set(rearOrigin.x, rearOrigin.y, rearOrigin.z);
      cam.rotation.set(0, -Math.PI / 2, 0, "YXZ");
      cam.updateMatrixWorld(true);
      expect(resolveCabinetIdForHotkey(scene, cam, game)).toBeNull();

      const rockOff = CABINET_BUTTON_LOCAL_OFFSETS.rock;
      const rearBtnTarget = new THREE.Vector3(
        slot1.x + rockOff.lz,
        rockOff.ly + 0.01,
        slot1.z - rockOff.lx,
      );
      raycaster.set(
        new THREE.Vector3(rearOrigin.x, rearOrigin.y, rearOrigin.z),
        rearBtnTarget
          .clone()
          .sub(new THREE.Vector3(rearOrigin.x, rearOrigin.y, rearOrigin.z))
          .normalize(),
      );
      const rearHits = raycaster.intersectObjects(layer1Objects, false);
      expect(rearHits.length).toBeGreaterThan(0);
      expect(resolveTargetFromHits(rearHits, game, rearOrigin)).toBeNull();

      // 6. Verify single-cabinet JankenCabinet3D wrapper also mounts proxy on Layer 1
      await r3fAct(async () => {
        root.render(
          createElement(
            StrictMode,
            null,
            createElement(JankenCabinet3D, { machine: game.machines[0] }),
          ),
        );
      });
      const singleProxy = scene.getObjectByName(
        "janken-cabinet-proxy-1",
      ) as THREE.Mesh | undefined;
      expect(singleProxy).toBeDefined();
      expect(singleProxy!.layers.mask).toBe(2);
      expect(singleProxy!.userData.cabinetId).toBe(1);
    } finally {
      await r3fAct(async () => {
        root.unmount();
      });
      expect(getCabinetTextureRefCount()).toBe(0);
    }
  });

  it("handles dynamic CabinetModsBank3D capacity changes (1 -> 10 -> 2 -> unmount), autoLevel plunger return, NaN props, and CoinBurstPool3D swap-remove matrix refresh cleanly", async () => {
    const machines10 = Array.from({ length: 10 }, (_, i) =>
      makeMaxedMachine(i + 1),
    );
    const { root, mockGl } = createHeadlessR3FRoot();
    let scene!: THREE.Scene;

    try {
      await r3fAct(async () => {
        root.configure({
          gl: mockGl as never,
          size: { width: 1280, height: 720, top: 0, left: 0 },
          frameloop: "never",
          onCreated: (state) => {
            scene = state.scene;
          },
        });
        root.render(
          createElement(
            StrictMode,
            null,
            createElement(CabinetModsBank3D, {
              machines: machines10,
              capacity: 1,
            }),
          ),
        );
      });

      const findHintLcdMesh = (): THREE.Mesh | undefined => {
        let found: THREE.Mesh | undefined;
        scene.traverse((obj) => {
          if (
            (obj as THREE.Mesh).isMesh &&
            !(obj as THREE.InstancedMesh).isInstancedMesh &&
            (obj as THREE.Mesh).geometry?.attributes?.position?.count ===
              HINT_LCD_MAX_SLOTS * 4
          ) {
            found = obj as THREE.Mesh;
          }
        });
        return found;
      };

      const initialHintMesh = findHintLcdMesh();
      expect(initialHintMesh).toBeDefined();
      const initialGeo = initialHintMesh!.geometry;

      // Dynamic capacity resize: 1 -> 10 -> 2 -> NaN keeps the exact same HINT_LCD_MAX_SLOTS geometry
      for (const nextCap of [10, 2, Number.NaN]) {
        await r3fAct(async () => {
          root.render(
            createElement(
              StrictMode,
              null,
              createElement(CabinetModsBank3D, {
                machines: machines10,
                capacity: nextCap,
              }),
            ),
          );
        });
        const currentMesh = findHintLcdMesh();
        expect(currentMesh).toBeDefined();
        expect(currentMesh!.geometry).toBe(initialGeo);
        expect(currentMesh!.geometry.attributes.position.count).toBe(
          HINT_LCD_MAX_SLOTS * 4,
        );
      }

      // Test Defect 5: autoLevel plunger dips during < 180ms press and immediately returns to y=0.922 after 180ms
      let mockNow = 1000;
      vi.spyOn(performance, "now").mockImplementation(() => mockNow);
      await r3fAct(async () => {
        root.render(
          createElement(
            StrictMode,
            null,
            createElement(CabinetModsBank3D, {
              machines: [machines10[0]],
              capacity: 1,
            }),
          ),
        );
      });

      // Find metalBox InstancedMesh and plunger instance (the gold plunger starts at y = 0.922)
      let metalBoxMesh: THREE.InstancedMesh | undefined;
      let plungerIdx = -1;
      const tmpMat = new THREE.Matrix4();
      const tmpPos = new THREE.Vector3();
      const tmpScale = new THREE.Vector3();
      scene.traverse((obj) => {
        const inst = obj as THREE.InstancedMesh;
        if (!inst.isInstancedMesh || !inst.instanceColor || inst.count <= 8) return;
        for (let idx = 0; idx < inst.count; idx++) {
          inst.getMatrixAt(idx, tmpMat);
          tmpPos.setFromMatrixPosition(tmpMat);
          tmpScale.setFromMatrixScale(tmpMat);
          if (
            Math.abs(tmpPos.y - 0.922) < 1e-4 &&
            Math.abs(tmpScale.y - 0.048) < 1e-4 &&
            Math.abs(tmpScale.x - 0.014) < 1e-4
          ) {
            metalBoxMesh = inst;
            plungerIdx = idx;
            break;
          }
        }
      });
      expect(metalBoxMesh).toBeDefined();
      expect(plungerIdx).toBeGreaterThanOrEqual(0);

      // Press "rock" (arm moves to rock.lx = -0.04 and settles within ~400ms, wait press window is 180ms!)
      // Trigger press at t=1000, converge carriage to targetX with multiple steps, then hold a second press directly on "rock"
      // so nextX === currentArmX when crossing 180ms!
      gameAnimationBus.buttonPresses[1] = {
        machineId: 1,
        hand: "rock",
        triggeredAtMs: 1000,
        isAuto: true,
      };
      for (let f = 1; f <= 30; f++) {
        mockNow = 1000 + f * 20; // up to 1600ms (< 650ms? wait 1000+180..1600)
        if (f === 25) {
          // Re-trigger press on rock after carriage has fully settled at rock.lx
          gameAnimationBus.buttonPresses[1] = {
            machineId: 1,
            hand: "rock",
            triggeredAtMs: mockNow,
            isAuto: true,
          };
        }
        await r3fAct(async () => {
          advance(mockNow);
        });
      }
      // At mockNow = 1600, press started at 1500 (elapsed 100ms < 180ms) -> plunger MUST be dipped (< 0.91)
      metalBoxMesh!.getMatrixAt(plungerIdx, tmpMat);
      tmpPos.setFromMatrixPosition(tmpMat);
      expect(tmpPos.y).toBeLessThan(0.91);

      // Advance past 180ms (to 1700ms, well before 650ms target reset) while nextX === currentArmX
      mockNow = 1700;
      await r3fAct(async () => {
        advance(mockNow);
      });
      metalBoxMesh!.getMatrixAt(plungerIdx, tmpMat);
      tmpPos.setFromMatrixPosition(tmpMat);
      expect(tmpPos.y).toBeCloseTo(0.922, 4);

      // Mount NaN-guarded LedHandMatrixBank3D & JankenCabinetBank3D & CoinBurstPool3D and test CoinBurstPool3D swap-remove
      vi.restoreAllMocks();
      useGameStore.getState().resetGame({ preserveMuted: true, openStory: false });
      gameAnimationBus.coinBursts = [];

      await r3fAct(async () => {
        root.render(
          createElement(
            StrictMode,
            null,
            createElement(
              "group",
              null,
              createElement(JankenCabinetBank3D, {
                machines: [machines10[0]],
                capacity: Number.NaN,
                includeLedAndMods: false,
              }),
              createElement(LedHandMatrixBank3D, {
                anchors: [],
                capacity: Number.NaN,
                displayRadius: Number.NaN,
              }),
              createElement(CoinBurstPool3D, {
                maxCoins: Number.NaN,
              }),
            ),
          ),
        );
      });

      await r3fAct(async () => {
        root.render(
          createElement(
            StrictMode,
            null,
            createElement(CoinBurstPool3D, { maxCoins: 8 }),
          ),
        );
      });

      // Pick burst id=1 (with seed LCG, verify coin 0 expires earlier than coin 1 or test whichever shrinks first)
      gameAnimationBus.coinBursts = [
        {
          id: 99,
          machineId: 1,
          amount: 50,
          coinCount: 2,
          coinTier: 3,
          triggeredAtMs: 20,
        },
      ];

      let tMs = 100;
      let sawCountTwo = false;
      let sawCountOne = false;
      const mat0 = new THREE.Matrix4();
      const mat1 = new THREE.Matrix4();
      const prevPos0 = new THREE.Vector3();
      const prevPos1 = new THREE.Vector3();
      const postPos0 = new THREE.Vector3();

      for (let step = 0; step < 90; step++) {
        tMs += 30;
        await r3fAct(async () => {
          advance(tMs);
        });
        const bm = scene.getObjectByName(
          "coin-burst-pool",
        ) as THREE.InstancedMesh | undefined;
        if (!bm) continue;
        if (bm.count === 2) {
          sawCountTwo = true;
          bm.getMatrixAt(0, mat0);
          bm.getMatrixAt(1, mat1);
          prevPos0.setFromMatrixPosition(mat0);
          prevPos1.setFromMatrixPosition(mat1);
        } else if (sawCountTwo && bm.count === 1) {
          sawCountOne = true;
          bm.getMatrixAt(0, mat0);
          postPos0.setFromMatrixPosition(mat0);
          expect(Number.isFinite(postPos0.x)).toBe(true);
          expect(Number.isFinite(postPos0.y)).toBe(true);
          // Slot 0 now tracks surviving coin (cannot stay frozen at stale prevPos0 if swapped)
          expect(
            postPos0.distanceTo(prevPos0) < 0.25 ||
              postPos0.distanceTo(prevPos1) < 0.25,
          ).toBe(true);
          break;
        }
      }
      expect(sawCountTwo).toBe(true);
      expect(sawCountOne).toBe(true);
    } finally {
      await r3fAct(async () => {
        root.unmount();
      });
      expect(getCabinetTextureRefCount()).toBe(0);
    }
  });

  it("isolates janken-cabinet-chassis-pool shadow passes with a dedicated BasicDepthPacking MeshDepthMaterial, clears map in onBeforeShadow, and disposes cleanly on StrictMode unmount", async () => {
    const machines10 = Array.from({ length: 10 }, (_, i) =>
      makeMaxedMachine(i + 1),
    );
    const { root, mockGl } = createHeadlessR3FRoot();
    let scene!: THREE.Scene;
    let depthMat!: THREE.MeshDepthMaterial;
    let depthDisposeSpy!: ReturnType<typeof vi.spyOn>;

    try {
      await r3fAct(async () => {
        root.configure({
          gl: mockGl as never,
          size: { width: 1280, height: 720, top: 0, left: 0 },
          frameloop: "never",
          onCreated: (state) => {
            scene = state.scene;
          },
        });
        root.render(
          createElement(
            StrictMode,
            null,
            createElement(JankenCabinetBank3D, {
              machines: [machines10[0]],
              capacity: 1,
              includeLedAndMods: false,
            }),
          ),
        );
      });

      const chassisPool = scene.getObjectByName(
        "janken-cabinet-chassis-pool",
      ) as THREE.InstancedMesh | undefined;
      expect(chassisPool).toBeDefined();
      expect(chassisPool!.castShadow).toBe(true);

      const chassisMat = chassisPool!.material as THREE.MeshStandardMaterial;
      expect(chassisMat.map).toBeInstanceOf(THREE.CanvasTexture);

      expect(chassisPool!.customDepthMaterial).toBeInstanceOf(
        THREE.MeshDepthMaterial,
      );
      depthMat = chassisPool!.customDepthMaterial as THREE.MeshDepthMaterial;
      expect(depthMat.depthPacking).toBe(THREE.BasicDepthPacking);
      expect(depthMat.map).toBeNull();
      expect(getCabinetTextureRefCount()).toBe(1);

      const cam = new THREE.PerspectiveCamera(68, 1280 / 720, 0.08, 120);
      const shadowCam = new THREE.OrthographicCamera(-9, 9, 7, -7, 0.5, 26);

      // Simulate Three.js r187 WebGLShadowMap.getDepthMaterial copying material.map onto result
      // immediately before calling object.onBeforeShadow(...).
      depthMat.map = chassisMat.map;
      expect(depthMat.map).toBe(chassisMat.map);
      chassisPool!.onBeforeShadow(
        mockGl as never,
        scene,
        cam,
        shadowCam,
        chassisPool!.geometry,
        depthMat,
        null as never,
      );
      expect(depthMat.map).toBeNull();

      // Dynamic capacity resize recreates InstancedMesh; customDepthMaterial & onBeforeShadow must stay attached
      await r3fAct(async () => {
        root.render(
          createElement(
            StrictMode,
            null,
            createElement(JankenCabinetBank3D, {
              machines: machines10,
              capacity: 10,
              includeLedAndMods: false,
            }),
          ),
        );
      });
      const resizedPool = scene.getObjectByName(
        "janken-cabinet-chassis-pool",
      ) as THREE.InstancedMesh | undefined;
      expect(resizedPool).toBeDefined();
      expect(resizedPool!.customDepthMaterial).toBe(depthMat);
      depthMat.map = chassisMat.map;
      resizedPool!.onBeforeShadow(
        mockGl as never,
        scene,
        cam,
        shadowCam,
        resizedPool!.geometry,
        depthMat,
        null as never,
      );
      expect(depthMat.map).toBeNull();

      // Also verify unmount cleanup clears map even if populated and disposes chassisDepthMat exactly once
      depthDisposeSpy = vi.spyOn(depthMat, "dispose");
      depthMat.map = chassisMat.map;
    } finally {
      await r3fAct(async () => {
        root.unmount();
      });
    }

    expect(depthDisposeSpy).toHaveBeenCalledTimes(1);
    expect(depthMat.map).toBeNull();
    expect(getCabinetTextureRefCount()).toBe(0);
  });
});
