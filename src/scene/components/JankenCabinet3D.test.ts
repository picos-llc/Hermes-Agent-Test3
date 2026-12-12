import * as THREE from "three";
import { afterEach, describe, expect, it } from "vitest";
import {
  CABINET_BUTTON_LOCAL_OFFSETS,
  CABINET_SLOTS,
} from "../../game/constants";
import { createInitialGameState, createMachine } from "../../game/engine";
import type { PlayResult } from "../../game/types";
import { gameAnimationBus } from "../../state/useGameStore";
import { CABINET_DIMENSIONS } from "../layout";
import {
  FACEPLATE_SIZE_METERS,
  getRouletteWedgeAngles,
} from "../textures/cabinetTextures";
import {
  CABINET_FACEPLATE_ANCHOR,
  CABINET_MOD_SPECS,
  getActiveModBoundingBoxes,
  type ModBoundingBox,
} from "./CabinetMods3D";
import {
  CHUTE_EXIT_LOCAL,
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
  resolveCabinetActiveWedge,
  resolveCabinetOutcomeLamps,
} from "./JankenCabinet3D";
import {
  buildLedBulbCoords,
  LED_ACTIVE_BULB_COUNT,
  LED_PATTERNS,
  resolveLedVisualState,
} from "./LedHandMatrix3D";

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

function boxesOverlapStrictly(a: ModBoundingBox, b: ModBoundingBox): boolean {
  const eps = 1e-6;
  const ox = a.min[0] < b.max[0] - eps && a.max[0] > b.min[0] + eps;
  const oy = a.min[1] < b.max[1] - eps && a.max[1] > b.min[1] + eps;
  const oz = a.min[2] < b.max[2] - eps && a.max[2] > b.min[2] + eps;
  return ox && oy && oz;
}

describe("JankenCabinet3D, LedHandMatrix3D, CoinBurstPool3D & CabinetMods3D", () => {
  const disposables: THREE.BufferGeometry[] = [];
  const origLivePose = { ...gameAnimationBus.livePlayerPose };

  afterEach(() => {
    while (disposables.length > 0) {
      disposables.pop()?.dispose();
    }
    gameAnimationBus.livePlayerPose = { ...origLivePose };
  });

  it("builds extruded chassis with exact CABINET_DIMENSIONS AABB and clamped steel atlas UVs", () => {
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

      // Expected clockwise angle from +Y (12 o'clock): idx * 30 deg
      const expectedClockDeg = idx * 30;
      const actualClockDeg =
        ((Math.atan2(cx, cy) * 180) / Math.PI + 360) % 360;
      const diff = Math.abs(actualClockDeg - expectedClockDeg);
      const wrappedDiff = Math.min(diff, 360 - diff);
      expect(wrappedDiff).toBeLessThan(1.0);
    }
  });

  it("resolves lit roulette wedge and outcome lamps cleanly for active spins, normal wins, and rouletteSkip wins", () => {
    const machine = createMachine(1, () => 0.5);
    machine.rouletteSkip = true;
    machine.lastResult = makeSamplePlayResult({
      outcome: "win",
      rouletteIndex: 6,
    });

    // Active chase overrides and keeps corner lamps off while spinning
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
    expect(resolveCabinetOutcomeLamps(machine, activeChase, true)).toEqual({
      win: false,
      lose: false,
      draw: false,
    });

    // rouletteSkip === true win has NO chase entry -> resolves machine.lastResult.rouletteIndex!
    expect(resolveCabinetActiveWedge(machine, undefined, false)).toBe(6);
    expect(resolveCabinetOutcomeLamps(machine, undefined, false)).toEqual({
      win: true,
      lose: false,
      draw: false,
    });

    // Lose / Draw clear wedge and light matching corner lamps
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

  it("generates exactly 305 circularly-masked LED sockets with Y-up / thumb-left orientation", () => {
    const coords = buildLedBulbCoords(0.088);
    expect(coords).toHaveLength(LED_ACTIVE_BULB_COUNT);
    expect(LED_ACTIVE_BULB_COUNT).toBe(305);

    for (const c of coords) {
      const dx = 10 * c.gridX + 5 - 105;
      const dy = 10 * c.gridY + 5 - 105;
      expect(dx * dx + dy * dy).toBeLessThanOrEqual(99 * 99);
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

  it("keeps all 8 physical CabinetMods3D attachments non-overlapping and strictly inside halfX/halfZ = 0.36", () => {
    const maxed = createMachine(1, () => 0.5);
    maxed.coinTier = 5;
    maxed.betCountLevel = 8;
    maxed.rouletteLevel = 10;
    maxed.autoLevel = 8;
    maxed.sensorLevel = 4;
    maxed.autoSensorSync = true;
    maxed.rouletteSkip = true;
    maxed.comboLevel = 6;
    maxed.feverRemainingMs = 10000;

    const activeMods = getActiveModBoundingBoxes(maxed);
    expect(activeMods).toHaveLength(CABINET_MOD_SPECS.length);

    for (const mod of activeMods) {
      expect(mod.min[0]).toBeGreaterThanOrEqual(-0.36);
      expect(mod.max[0]).toBeLessThanOrEqual(0.36);
      expect(mod.min[2]).toBeGreaterThanOrEqual(-0.36);
      expect(mod.max[2]).toBeLessThanOrEqual(0.36);
    }

    // Check pairwise non-overlap across all 10 discrete module boxes (excluding autoSensorSync routing envelope)
    const discreteMods = activeMods.filter((m) => m.id !== "autoSensorSync");
    for (let i = 0; i < discreteMods.length; i++) {
      for (let j = i + 1; j < discreteMods.length; j++) {
        expect(
          boxesOverlapStrictly(discreteMods[i], discreteMods[j]),
        ).toBe(false);
      }
    }
  });

  it("preserves FPSController Layer-1 button raycasts, rear chassis occlusion, and 1/2/3 faceplate hotkeys without autoLevel arm interference", () => {
    const slot1 = CABINET_SLOTS[0];
    const game = createInitialGameState(() => 0.5);
    const scene = new THREE.Scene();

    const chassisGeo = buildCabinetChassisGeometry();
    const faceGeo = new THREE.PlaneGeometry(
      FACEPLATE_SIZE_METERS,
      FACEPLATE_SIZE_METERS,
    );
    const btnGeo = buildConvexButtonGeometry();
    const armGeo = new THREE.BoxGeometry(0.03, 0.06, 0.03);
    const mat = new THREE.MeshBasicMaterial();
    disposables.push(chassisGeo, faceGeo, btnGeo, armGeo);

    const cabGroup = new THREE.Group();
    cabGroup.position.set(slot1.x, slot1.y, slot1.z);
    cabGroup.rotation.set(0, slot1.rotY, 0);

    // Layer-1 occluder chassis WITHOUT cabinetId or interactTarget
    const chassisMesh = new THREE.Mesh(chassisGeo, mat);
    chassisMesh.layers.enable(1);
    cabGroup.add(chassisMesh);

    // Layer-1 faceplate WITH cabinetId (NO interactTarget)
    const faceMesh = new THREE.Mesh(faceGeo, mat);
    faceMesh.position.set(
      CABINET_FACEPLATE_ANCHOR.x,
      CABINET_FACEPLATE_ANCHOR.y,
      CABINET_FACEPLATE_ANCHOR.z,
    );
    faceMesh.rotation.set(CABINET_FACEPLATE_ANCHOR.tiltX, 0, 0);
    faceMesh.layers.enable(1);
    faceMesh.userData.cabinetId = 1;
    cabGroup.add(faceMesh);

    // Layer-1 rock button at exact CABINET_BUTTON_LOCAL_OFFSETS
    const rockOff = CABINET_BUTTON_LOCAL_OFFSETS.rock;
    const rockBtn = new THREE.Mesh(btnGeo, mat);
    rockBtn.position.set(rockOff.lx, rockOff.ly, rockOff.lz);
    rockBtn.layers.enable(1);
    rockBtn.userData.cabinetId = 1;
    rockBtn.userData.interactTarget = {
      kind: "button",
      machineId: 1,
      hand: "rock",
    } as const;
    cabGroup.add(rockBtn);

    // Non-Layer-1 autoLevel striker arm directly overlapping button airspace (must NOT block button raycast!)
    const armMesh = new THREE.Mesh(armGeo, mat);
    armMesh.position.set(rockOff.lx, rockOff.ly + 0.05, rockOff.lz);
    cabGroup.add(armMesh);

    scene.add(cabGroup);
    scene.updateMatrixWorld(true);

    const raycaster = new THREE.Raycaster();
    raycaster.layers.set(1);
    const layer1Objects: THREE.Object3D[] = [chassisMesh, faceMesh, rockBtn];

    // 1. Front aim at rock button succeeds through non-Layer-1 autoLevel arm
    const frontPose = { x: -1.45, y: 1.52, z: 1.24 };
    gameAnimationBus.livePlayerPose = { ...frontPose, yaw: 0, pitch: 0 };
    const rockWorld = rockBtn.getWorldPosition(new THREE.Vector3());
    const frontDir = rockWorld
      .clone()
      .sub(new THREE.Vector3(frontPose.x, frontPose.y, frontPose.z))
      .normalize();
    raycaster.set(
      new THREE.Vector3(frontPose.x, frontPose.y, frontPose.z),
      frontDir,
    );
    const frontHits = raycaster.intersectObjects(layer1Objects, false);
    expect(resolveTargetFromHits(frontHits, game, frontPose)).toEqual({
      kind: "button",
      machineId: 1,
      hand: "rock",
    });

    // 2. Rear aim from behind cabinet (-X side) is occluded by Layer-1 chassis
    const rearPose = { x: -3.2, y: 0.855, z: 1.24 };
    const rearDir = rockWorld
      .clone()
      .sub(new THREE.Vector3(rearPose.x, rearPose.y, rearPose.z))
      .normalize();
    raycaster.set(
      new THREE.Vector3(rearPose.x, rearPose.y, rearPose.z),
      rearDir,
    );
    const rearHits = raycaster.intersectObjects(layer1Objects, false);
    expect(rearHits.length).toBeGreaterThan(0);
    expect(resolveTargetFromHits(rearHits, game, rearPose)).toBeNull();

    // 3. Hotkey 1/2/3 aiming at sloped faceplate returns cabinetId=1 from front, null from rear
    const cam = new THREE.PerspectiveCamera(68, 1280 / 720, 0.08, 120);
    cam.position.set(frontPose.x, frontPose.y, frontPose.z);
    cam.lookAt(faceMesh.getWorldPosition(new THREE.Vector3()));
    cam.updateMatrixWorld(true);
    expect(resolveCabinetIdForHotkey(scene, cam, game)).toBe(1);

    gameAnimationBus.livePlayerPose = { ...rearPose, yaw: 0, pitch: 0 };
    cam.position.set(rearPose.x, rearPose.y, rearPose.z);
    cam.lookAt(faceMesh.getWorldPosition(new THREE.Vector3()));
    cam.updateMatrixWorld(true);
    expect(resolveCabinetIdForHotkey(scene, cam, game)).toBeNull();

    mat.dispose();
  });
});
