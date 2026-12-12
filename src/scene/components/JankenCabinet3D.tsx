import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import * as BufferGeometryUtils from "three/addons/utils/BufferGeometryUtils.js";
import {
  CABINET_BUTTON_LOCAL_OFFSETS,
  CABINET_SLOTS,
} from "../../game/constants";
import type { Hand, MachineState } from "../../game/types";
import {
  gameAnimationBus,
  type RouletteChaseState,
  type TargetedEntity,
  useGameStore,
} from "../../state/useGameStore";
import {
  acquireCabinetTextures,
  BODY_ATLAS_PAD_NORM,
  FACEPLATE_LAMP_SPECS,
  FACEPLATE_ROULETTE_CENTER_LOCAL,
  FACEPLATE_ROULETTE_INNER_RADIUS,
  FACEPLATE_ROULETTE_OUTER_RADIUS,
  FACEPLATE_SIZE_METERS,
  getRouletteWedgeAngles,
  releaseCabinetTextures,
} from "../textures/cabinetTextures";
import {
  CABINET_FACEPLATE_ANCHOR,
  CabinetModsBank3D,
} from "./CabinetMods3D";
import type { SlotTransform } from "./CoinBurstPool3D";
import {
  DEFAULT_LED_DISPLAY_RADIUS,
  LedHandMatrixBank3D,
  type LedMatrixCabinetAnchor,
} from "./LedHandMatrix3D";

export const CABINET_BANK_CAPACITY = 10;

export const DECK_SLOPE_RAD = (16 * Math.PI) / 180;
export const FACE_SLOPE_RAD = (27.8 * Math.PI) / 180;

const DECK_ARC_END = Math.PI / 2 - DECK_SLOPE_RAD;
const BULLNOSE_CX = 0.292;
const BULLNOSE_CY = 0.822;
const BULLNOSE_R = 0.018;
const DECK_FRONT_Z = BULLNOSE_CX + BULLNOSE_R * Math.cos(DECK_ARC_END);
const DECK_FRONT_Y = BULLNOSE_CY + BULLNOSE_R * Math.sin(DECK_ARC_END);
const CREASE_Z = 0.185;
const CREASE_Y =
  DECK_FRONT_Y + (DECK_FRONT_Z - CREASE_Z) * Math.tan(DECK_SLOPE_RAD);

const TOP_R = 0.045;
const TOP_CY = 1.48 - TOP_R;
const TOP_TAN_Y = TOP_CY + TOP_R * Math.sin(FACE_SLOPE_RAD);
const TOP_TAN_Z =
  CREASE_Z - (TOP_TAN_Y - CREASE_Y) * Math.tan(FACE_SLOPE_RAD);
const TOP_CX = TOP_TAN_Z - TOP_R * Math.cos(FACE_SLOPE_RAD);

const HANDS_ORDER: readonly Hand[] = ["rock", "scissors", "paper"];

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function makeSolidColoredPart(
  geo: THREE.BufferGeometry,
  hexColor: string,
): THREE.BufferGeometry {
  const nonIndexed = geo.index ? geo.toNonIndexed() : geo.clone();
  if (geo !== nonIndexed) geo.dispose();
  if (!nonIndexed.attributes.normal) {
    nonIndexed.computeVertexNormals();
  }
  const pos = nonIndexed.attributes.position;
  if (!nonIndexed.attributes.uv) {
    nonIndexed.setAttribute(
      "uv",
      new THREE.BufferAttribute(new Float32Array(pos.count * 2), 2),
    );
  }
  const color = new THREE.Color(hexColor);
  const colors = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    colors[i * 3 + 0] = color.r;
    colors[i * 3 + 1] = color.g;
    colors[i * 3 + 2] = color.b;
  }
  nonIndexed.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  return nonIndexed;
}

function remapQuadrantUv(
  geo: THREE.BufferGeometry,
  u0: number,
  u1: number,
  v0: number,
  v1: number,
): THREE.BufferGeometry {
  const nonIndexed = geo.index ? geo.toNonIndexed() : geo.clone();
  if (geo !== nonIndexed) geo.dispose();
  const uv = nonIndexed.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) {
    const u = u0 + clamp01(uv.getX(i)) * (u1 - u0);
    const v = v0 + clamp01(uv.getY(i)) * (v1 - v0);
    uv.setXY(i, u, v);
  }
  uv.needsUpdate = true;
  return nonIndexed;
}

export function buildCabinetChassisGeometry(): THREE.BufferGeometry {
  const shapePed = new THREE.Shape();
  shapePed.moveTo(-0.27, 0);
  shapePed.lineTo(0.22, 0);
  shapePed.lineTo(0.22, 0.796);
  shapePed.lineTo(-0.27, 0.796);
  shapePed.closePath();

  const shapeHead = new THREE.Shape();
  shapeHead.moveTo(-0.27, 0.802);
  shapeHead.lineTo(BULLNOSE_CX, 0.802);
  shapeHead.absarc(
    BULLNOSE_CX,
    BULLNOSE_CY,
    BULLNOSE_R,
    -Math.PI / 2,
    DECK_ARC_END,
    false,
  );
  shapeHead.lineTo(CREASE_Z, CREASE_Y);
  shapeHead.lineTo(TOP_TAN_Z, TOP_TAN_Y);
  shapeHead.absarc(
    TOP_CX,
    TOP_CY,
    TOP_R,
    FACE_SLOPE_RAD,
    Math.PI / 2,
    false,
  );
  shapeHead.lineTo(-0.27, 1.48);
  shapeHead.closePath();

  const pedGeo = new THREE.ExtrudeGeometry(shapePed, {
    steps: 1,
    depth: 0.54,
    bevelEnabled: false,
    curveSegments: 8,
  });
  const headGeo = new THREE.ExtrudeGeometry(shapeHead, {
    steps: 1,
    depth: 0.54,
    bevelEnabled: false,
    curveSegments: 8,
  });

  const merged = BufferGeometryUtils.mergeGeometries([pedGeo, headGeo], false);
  pedGeo.dispose();
  headGeo.dispose();

  if (!merged) {
    throw new Error("Failed to merge cabinet chassis geometries");
  }

  merged.translate(0, 0, -0.27);
  merged.rotateY(-Math.PI / 2);
  merged.computeVertexNormals();
  merged.computeBoundingBox();

  // Rewrite ExtrudeGeometry WorldUVGenerator meter coordinates into cream-ivory steel TL quadrant [0.02..0.48, 0.52..0.98]
  const pos = merged.attributes.position as THREE.BufferAttribute;
  const norm = merged.attributes.normal as THREE.BufferAttribute;
  const uv = merged.attributes.uv as THREE.BufferAttribute;

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const nx = Math.abs(norm.getX(i));
    const ny = Math.abs(norm.getY(i));

    let uNorm: number;
    let vNorm: number;
    if (nx > 0.5) {
      uNorm = (z + 0.27) / 0.58;
      vNorm = y / 1.48;
    } else if (ny > 0.7) {
      uNorm = (x + 0.27) / 0.54;
      vNorm = (z + 0.27) / 0.58;
    } else {
      uNorm = (x + 0.27) / 0.54;
      vNorm = y / 1.48;
    }

    const u = 0.02 + clamp01(uNorm) * 0.46;
    const v = 0.52 + clamp01(vNorm) * 0.46;
    uv.setXY(i, u, v);
  }
  uv.needsUpdate = true;

  return merged;
}

export function buildCabinetPaintedPanelsGeometry(): THREE.BufferGeometry {
  const pad = BODY_ATLAS_PAD_NORM * 0.5; // 0.01 in full-atlas UV space (2% of 0.5 quadrant)

  // 1. Control Deck [TR quadrant u: 0.5..1.0, v: 0.5..1.0]
  const deckGeo = remapQuadrantUv(
    new THREE.PlaneGeometry(0.5, 0.112),
    0.5 + pad,
    1.0 - pad,
    0.5 + pad,
    1.0 - pad,
  );
  deckGeo.rotateX(-(Math.PI / 2 - DECK_SLOPE_RAD));
  deckGeo.translate(
    0,
    0.8555 + 0.0015 * Math.cos(DECK_SLOPE_RAD),
    0.241 + 0.0015 * Math.sin(DECK_SLOPE_RAD),
  );

  // 2. Lower Service Door [BL quadrant u: 0..0.5, v: 0..0.5]
  const doorGeo = remapQuadrantUv(
    new THREE.PlaneGeometry(0.45, 0.68),
    0.0 + pad,
    0.5 - pad,
    0.0 + pad,
    0.5 - pad,
  );
  doorGeo.translate(0, 0.405, 0.221);

  // 3. Right-Side Exterior Teal Inspection Seal (upper-rear BR sub-rect)
  const sealGeo = remapQuadrantUv(
    new THREE.PlaneGeometry(0.11, 0.11),
    0.52,
    0.72,
    0.32,
    0.48,
  );
  sealGeo.rotateY(Math.PI / 2);
  sealGeo.translate(0.271, 1.31, -0.17);

  // 4. Right-Side Exterior Serial/Rating Plates (lower-rear BR sub-rect)
  const platesGeo = remapQuadrantUv(
    new THREE.PlaneGeometry(0.14, 0.22),
    0.52,
    0.7,
    0.02,
    0.2,
  );
  platesGeo.rotateY(Math.PI / 2);
  platesGeo.translate(0.271, 0.24, -0.17);

  const parts = [deckGeo, doorGeo, sealGeo, platesGeo];
  const merged = BufferGeometryUtils.mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  if (!merged) {
    throw new Error("Failed to merge cabinet painted panels geometry");
  }
  return merged;
}

export function buildCabinetStaticTrimGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const addBox = (
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    hex: string,
    rx = 0,
    rz = 0,
  ) => {
    const g = new THREE.BoxGeometry(w, h, d);
    if (rx !== 0) g.rotateX(rx);
    if (rz !== 0) g.rotateZ(rz);
    g.translate(x, y, z);
    parts.push(makeSolidColoredPart(g, hex));
  };

  // Pedestal-to-head recessed dark neck seam
  addBox(0.532, 0.008, 0.484, 0, 0.799, -0.025, "#1f2430");

  // Lower-left open payout chute pocket (recessed black cavity + metallic lip surround)
  addBox(0.104, 0.078, 0.018, -0.11, 0.19, 0.214, "#06080c");
  addBox(0.122, 0.012, 0.016, -0.11, 0.233, 0.224, "#64748b"); // top lip
  addBox(0.122, 0.012, 0.02, -0.11, 0.147, 0.225, "#64748b"); // bottom tray
  addBox(0.012, 0.088, 0.016, -0.165, 0.19, 0.224, "#64748b"); // left lip
  addBox(0.012, 0.088, 0.016, -0.055, 0.19, 0.224, "#64748b"); // right lip

  // Single coin mech backing plate (left) + selector dial + vertical coin slot + return cup
  addBox(0.11, 0.14, 0.01, -0.11, 0.57, 0.223, "#94a3b8");
  const dialGeo = new THREE.CylinderGeometry(0.016, 0.016, 0.008, 12);
  dialGeo.rotateX(Math.PI / 2);
  dialGeo.translate(-0.11, 0.612, 0.238);
  parts.push(makeSolidColoredPart(dialGeo, "#e2e8f0"));
  addBox(0.004, 0.022, 0.006, -0.11, 0.612, 0.241, "#0f172a");
  addBox(0.014, 0.044, 0.006, -0.11, 0.562, 0.238, "#475569");
  addBox(0.005, 0.032, 0.006, -0.11, 0.562, 0.241, "#06080c");
  addBox(0.028, 0.024, 0.008, -0.11, 0.518, 0.238, "#cbd5e1");

  // Twin coin mech plate (right) + 2 slots + 2 angled levers + 2 return flaps
  addBox(0.15, 0.17, 0.012, 0.08, 0.56, 0.224, "#cbd5e1");
  addBox(0.01, 0.036, 0.008, 0.045, 0.605, 0.231, "#0f172a");
  addBox(0.01, 0.036, 0.008, 0.115, 0.605, 0.231, "#0f172a");
  addBox(0.012, 0.044, 0.014, 0.045, 0.555, 0.232, "#475569", 0, -0.35);
  addBox(0.012, 0.044, 0.014, 0.115, 0.555, 0.232, "#475569", 0, -0.35);
  addBox(0.036, 0.036, 0.008, 0.045, 0.505, 0.231, "#94a3b8");
  addBox(0.036, 0.036, 0.008, 0.115, 0.505, 0.231, "#94a3b8");

  // Door cam lock (left mid) + right piano hinge
  const lockGeo = new THREE.CylinderGeometry(0.014, 0.014, 0.012, 10);
  lockGeo.rotateX(Math.PI / 2);
  lockGeo.translate(-0.195, 0.41, 0.224);
  parts.push(makeSolidColoredPart(lockGeo, "#cbd5e1"));
  addBox(0.014, 0.64, 0.008, 0.222, 0.405, 0.223, "#94a3b8");

  // Perforated speaker bezel ring
  const spkRing = new THREE.TorusGeometry(0.07, 0.005, 6, 20);
  spkRing.translate(0.1, 0.34, 0.224);
  parts.push(makeSolidColoredPart(spkRing, "#64748b"));

  // Control deck dark steel button collars at exact CABINET_BUTTON_LOCAL_OFFSETS
  for (const hand of HANDS_ORDER) {
    const off = CABINET_BUTTON_LOCAL_OFFSETS[hand];
    const collar = new THREE.CylinderGeometry(0.03, 0.033, 0.008, 14);
    collar.rotateX(DECK_SLOPE_RAD);
    collar.translate(off.lx, off.ly - 0.004, off.lz);
    parts.push(makeSolidColoredPart(collar, "#1e293b"));
  }

  // Dark LED cavity backing disc in faceplate space (lets LedHandMatrixBank3D skip showBacking and save 10 calls)
  const cavityGeo = new THREE.CircleGeometry(
    DEFAULT_LED_DISPLAY_RADIUS * 1.05,
    24,
  );
  cavityGeo.translate(
    FACEPLATE_ROULETTE_CENTER_LOCAL.x,
    FACEPLATE_ROULETTE_CENTER_LOCAL.y,
    0.001,
  );
  cavityGeo.rotateX(CABINET_FACEPLATE_ANCHOR.tiltX);
  cavityGeo.translate(
    CABINET_FACEPLATE_ANCHOR.x,
    CABINET_FACEPLATE_ANCHOR.y,
    CABINET_FACEPLATE_ANCHOR.z,
  );
  parts.push(makeSolidColoredPart(cavityGeo, "#050609"));

  const merged = BufferGeometryUtils.mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  if (!merged) {
    throw new Error("Failed to merge cabinet static trim geometry");
  }
  return merged;
}

export function buildConvexButtonGeometry(): THREE.BufferGeometry {
  const stem = new THREE.CylinderGeometry(0.025, 0.026, 0.012, 16);
  const dome = new THREE.SphereGeometry(
    0.025,
    16,
    6,
    0,
    Math.PI * 2,
    0,
    Math.PI * 0.5,
  );
  dome.translate(0, 0.006, 0);

  const nonIdxStem = stem.toNonIndexed();
  const nonIdxDome = dome.toNonIndexed();
  stem.dispose();
  dome.dispose();

  const merged = BufferGeometryUtils.mergeGeometries(
    [nonIdxStem, nonIdxDome],
    false,
  );
  nonIdxStem.dispose();
  nonIdxDome.dispose();

  if (!merged) {
    throw new Error("Failed to merge convex button geometry");
  }
  merged.rotateX(DECK_SLOPE_RAD);
  merged.computeVertexNormals();
  return merged;
}

export function buildRouletteWedgeGeometry(): THREE.RingGeometry {
  return new THREE.RingGeometry(
    FACEPLATE_ROULETTE_INNER_RADIUS,
    FACEPLATE_ROULETTE_OUTER_RADIUS,
    4,
    1,
    -Math.PI / 12,
    Math.PI / 6,
  );
}

export function resolveCabinetActiveWedge(
  machine: Pick<MachineState, "lastResult">,
  chase: RouletteChaseState | undefined,
  isSpinning: boolean,
): number {
  if (chase?.active) {
    return ((Math.floor(chase.currentWedge) % 12) + 12) % 12;
  }
  if (
    !isSpinning &&
    machine.lastResult?.outcome === "win" &&
    machine.lastResult.rouletteIndex >= 0 &&
    machine.lastResult.rouletteIndex < 12
  ) {
    return machine.lastResult.rouletteIndex;
  }
  return -1;
}

export function resolveCabinetOutcomeLamps(
  machine: Pick<MachineState, "lastResult">,
  chase: RouletteChaseState | undefined,
  isSpinning: boolean,
): { win: boolean; lose: boolean; draw: boolean } {
  if (chase?.active || isSpinning || !machine.lastResult) {
    return { win: false, lose: false, draw: false };
  }
  return {
    win: machine.lastResult.outcome === "win",
    lose: machine.lastResult.outcome === "lose",
    draw: machine.lastResult.outcome === "draw",
  };
}

const SCRATCH_OBJ = new THREE.Object3D();
const SCRATCH_CAB_MAT = new THREE.Matrix4();
const SCRATCH_FACE_MAT = new THREE.Matrix4();
const SCRATCH_LOCAL_MAT = new THREE.Matrix4();
const SCRATCH_WORLD_MAT = new THREE.Matrix4();

const COLOR_WEDGE_OFF = new THREE.Color("#000000");
const COLOR_WEDGE_JP = new THREE.Color("#fde047").multiplyScalar(0.95);
const COLOR_WEDGE_RED = new THREE.Color("#ff4444").multiplyScalar(0.85);
const COLOR_WEDGE_YELLOW = new THREE.Color("#fef08a").multiplyScalar(0.75);
const COLOR_LAMP_OFF = new THREE.Color("#000000");
const COLOR_LAMP_WIN = new THREE.Color("#f59e0b").multiplyScalar(0.55);
const COLOR_LAMP_LOSE = new THREE.Color("#dc2626").multiplyScalar(0.55);
const COLOR_LAMP_DRAW = new THREE.Color("#0ea5e9").multiplyScalar(0.55);

interface CabinetBankResources {
  chassisGeo: THREE.BufferGeometry;
  panelsGeo: THREE.BufferGeometry;
  trimGeo: THREE.BufferGeometry;
  faceplateGeo: THREE.PlaneGeometry;
  buttonGeo: THREE.BufferGeometry;
  wedgeGeo: THREE.RingGeometry;
  lampGeo: THREE.PlaneGeometry;
  chassisMat: THREE.MeshStandardMaterial;
  panelsMat: THREE.MeshStandardMaterial;
  trimMat: THREE.MeshStandardMaterial;
  faceplateMat: THREE.MeshStandardMaterial;
}

function buildFaceplateWorldMatrix(slot: SlotTransform): THREE.Matrix4 {
  SCRATCH_OBJ.position.set(slot.x, slot.y, slot.z);
  SCRATCH_OBJ.rotation.set(0, slot.rotY, 0);
  SCRATCH_OBJ.scale.setScalar(1);
  SCRATCH_OBJ.updateMatrix();
  SCRATCH_CAB_MAT.copy(SCRATCH_OBJ.matrix);

  SCRATCH_OBJ.position.set(
    CABINET_FACEPLATE_ANCHOR.x,
    CABINET_FACEPLATE_ANCHOR.y,
    CABINET_FACEPLATE_ANCHOR.z,
  );
  SCRATCH_OBJ.rotation.set(CABINET_FACEPLATE_ANCHOR.tiltX, 0, 0);
  SCRATCH_OBJ.scale.setScalar(1);
  SCRATCH_OBJ.updateMatrix();

  const out = new THREE.Matrix4();
  out.multiplyMatrices(SCRATCH_CAB_MAT, SCRATCH_OBJ.matrix);
  return out;
}

export interface JankenCabinetBank3DProps {
  machines: readonly MachineState[];
  targetedEntity?: TargetedEntity;
  slotOverrides?: Partial<Record<number, SlotTransform>>;
  includeLedAndMods?: boolean;
  capacity?: number;
}

export function JankenCabinetBank3D({
  machines,
  targetedEntity = null,
  slotOverrides,
  includeLedAndMods = true,
  capacity = CABINET_BANK_CAPACITY,
}: JankenCabinetBank3DProps) {
  const safeCap = Math.max(1, Math.min(CABINET_BANK_CAPACITY, Math.floor(capacity)));
  const [resources, setResources] = useState<CabinetBankResources | null>(null);

  const chassisRef = useRef<THREE.InstancedMesh>(null);
  const panelsRef = useRef<THREE.InstancedMesh>(null);
  const trimRef = useRef<THREE.InstancedMesh>(null);
  const wedgeGlowRef = useRef<THREE.InstancedMesh>(null);
  const outcomeLampRef = useRef<THREE.InstancedMesh>(null);
  const buttonMeshesRef = useRef<Record<string, THREE.Mesh | null>>({});

  useEffect(() => {
    const texBundle = acquireCabinetTextures();
    const chassisGeo = buildCabinetChassisGeometry();
    const panelsGeo = buildCabinetPaintedPanelsGeometry();
    const trimGeo = buildCabinetStaticTrimGeometry();
    const faceplateGeo = new THREE.PlaneGeometry(
      FACEPLATE_SIZE_METERS,
      FACEPLATE_SIZE_METERS,
    );
    const buttonGeo = buildConvexButtonGeometry();
    const wedgeGeo = buildRouletteWedgeGeometry();
    const lampGeo = new THREE.PlaneGeometry(1, 1);

    const chassisMat = new THREE.MeshStandardMaterial({
      color: "#ffffff",
      map: texBundle.bodyAtlasTexture,
      roughness: 0.58,
      metalness: 0.16,
    });
    const panelsMat = new THREE.MeshStandardMaterial({
      color: "#ffffff",
      map: texBundle.bodyAtlasTexture,
      roughness: 0.45,
      metalness: 0.14,
    });
    const trimMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.34,
      metalness: 0.72,
    });
    const faceplateMat = new THREE.MeshStandardMaterial({
      color: "#ffffff",
      map: texBundle.faceplateTexture,
      roughness: 0.28,
      metalness: 0.08,
    });

    setResources({
      chassisGeo,
      panelsGeo,
      trimGeo,
      faceplateGeo,
      buttonGeo,
      wedgeGeo,
      lampGeo,
      chassisMat,
      panelsMat,
      trimMat,
      faceplateMat,
    });

    return () => {
      chassisGeo.dispose();
      panelsGeo.dispose();
      trimGeo.dispose();
      faceplateGeo.dispose();
      buttonGeo.dispose();
      wedgeGeo.dispose();
      lampGeo.dispose();
      chassisMat.map = null;
      panelsMat.map = null;
      faceplateMat.map = null;
      chassisMat.dispose();
      panelsMat.dispose();
      trimMat.dispose();
      faceplateMat.dispose();
      releaseCabinetTextures();
    };
  }, []);

  const activeMachines = useMemo(
    () => machines.slice(0, safeCap),
    [machines, safeCap],
  );

  const ledAnchors = useMemo<LedMatrixCabinetAnchor[]>(() => {
    const list: LedMatrixCabinetAnchor[] = [];
    for (const machine of activeMachines) {
      const slot = slotOverrides?.[machine.id] ?? CABINET_SLOTS[machine.id - 1];
      if (!slot) continue;
      const faceMat = buildFaceplateWorldMatrix(slot);
      SCRATCH_OBJ.position.set(
        FACEPLATE_ROULETTE_CENTER_LOCAL.x,
        FACEPLATE_ROULETTE_CENTER_LOCAL.y,
        0.015,
      );
      SCRATCH_OBJ.rotation.set(0, 0, 0);
      SCRATCH_OBJ.scale.setScalar(1);
      SCRATCH_OBJ.updateMatrix();
      const ledWorld = new THREE.Matrix4().multiplyMatrices(
        faceMat,
        SCRATCH_OBJ.matrix,
      );
      list.push({ machine, worldMatrix: ledWorld });
    }
    return list;
  }, [activeMachines, slotOverrides]);

  useLayoutEffect(() => {
    if (!resources) return;

    // Chassis enables Layer 1 WITHOUT userData.cabinetId / userData.interactTarget
    // so cabinet walls/back occlude rear/side raycasts cleanly via FPSController line 426.
    if (chassisRef.current) {
      chassisRef.current.layers.enable(1);
    }

    const activeCount = activeMachines.length;
    for (let i = 0; i < activeCount; i++) {
      const machine = activeMachines[i];
      const slot = slotOverrides?.[machine.id] ?? CABINET_SLOTS[machine.id - 1];
      if (!slot) continue;

      SCRATCH_OBJ.position.set(slot.x, slot.y, slot.z);
      SCRATCH_OBJ.rotation.set(0, slot.rotY, 0);
      SCRATCH_OBJ.scale.setScalar(1);
      SCRATCH_OBJ.updateMatrix();

      chassisRef.current?.setMatrixAt(i, SCRATCH_OBJ.matrix);
      panelsRef.current?.setMatrixAt(i, SCRATCH_OBJ.matrix);
      trimRef.current?.setMatrixAt(i, SCRATCH_OBJ.matrix);
    }

    for (const mesh of [chassisRef.current, panelsRef.current, trimRef.current]) {
      if (!mesh) continue;
      mesh.count = activeCount;
      mesh.visible = activeCount > 0;
      if (activeCount > 0) {
        mesh.instanceMatrix.needsUpdate = true;
        mesh.computeBoundingSphere();
      }
    }

    // Initialize AdditiveBlending wedge & lamp instanceColor buffers before frame 1
    if (wedgeGlowRef.current && wedgeGlowRef.current.instanceColor === null) {
      const maxWedges = safeCap * 12;
      SCRATCH_OBJ.position.set(0, -100, 0);
      SCRATCH_OBJ.rotation.set(0, 0, 0);
      SCRATCH_OBJ.scale.setScalar(1);
      SCRATCH_OBJ.updateMatrix();
      for (let i = 0; i < maxWedges; i++) {
        wedgeGlowRef.current.setMatrixAt(i, SCRATCH_OBJ.matrix);
        wedgeGlowRef.current.setColorAt(i, COLOR_WEDGE_OFF);
      }
      wedgeGlowRef.current.count = 0;
      wedgeGlowRef.current.visible = false;
      wedgeGlowRef.current.instanceMatrix.needsUpdate = true;
      const wedgeColorAttr = wedgeGlowRef.current
        .instanceColor as THREE.InstancedBufferAttribute | null;
      if (wedgeColorAttr) {
        wedgeColorAttr.needsUpdate = true;
      }
    }

    if (outcomeLampRef.current && outcomeLampRef.current.instanceColor === null) {
      const maxLamps = safeCap * 4;
      SCRATCH_OBJ.position.set(0, -100, 0);
      SCRATCH_OBJ.rotation.set(0, 0, 0);
      SCRATCH_OBJ.scale.setScalar(1);
      SCRATCH_OBJ.updateMatrix();
      for (let i = 0; i < maxLamps; i++) {
        outcomeLampRef.current.setMatrixAt(i, SCRATCH_OBJ.matrix);
        outcomeLampRef.current.setColorAt(i, COLOR_LAMP_OFF);
      }
      outcomeLampRef.current.count = 0;
      outcomeLampRef.current.visible = false;
      outcomeLampRef.current.instanceMatrix.needsUpdate = true;
      const lampColorAttr = outcomeLampRef.current
        .instanceColor as THREE.InstancedBufferAttribute | null;
      if (lampColorAttr) {
        lampColorAttr.needsUpdate = true;
      }
    }
  }, [activeMachines, resources, safeCap, slotOverrides]);

  useFrame(() => {
    if (!resources) return;
    const now = typeof performance !== "undefined" ? performance.now() : Date.now();
    const store = useGameStore.getState();
    const spinningMap = store.spinningMachineIds;

    let wedgeCount = 0;
    let lampCount = 0;

    const wedgeMesh = wedgeGlowRef.current;
    const lampMesh = outcomeLampRef.current;

    for (let i = 0; i < activeMachines.length; i++) {
      const machine = activeMachines[i];
      const slot = slotOverrides?.[machine.id] ?? CABINET_SLOTS[machine.id - 1];
      if (!slot) continue;

      // 1. Button press depression along local deck normal (~16 deg) for 180ms
      const press = gameAnimationBus.buttonPresses[machine.id];
      const isActivePress = Boolean(
        press &&
          now - press.triggeredAtMs >= 0 &&
          now - press.triggeredAtMs < 180,
      );
      for (let h = 0; h < HANDS_ORDER.length; h++) {
        const hand = HANDS_ORDER[h];
        const btnMesh = buttonMeshesRef.current[`${machine.id}:${hand}`];
        if (!btnMesh) continue;
        const off = CABINET_BUTTON_LOCAL_OFFSETS[hand];
        if (isActivePress && press?.hand === hand) {
          btnMesh.position.set(
            off.lx,
            off.ly - 0.012 * Math.cos(DECK_SLOPE_RAD),
            off.lz - 0.012 * Math.sin(DECK_SLOPE_RAD),
          );
        } else {
          btnMesh.position.set(off.lx, off.ly, off.lz);
        }
      }

      const chase = gameAnimationBus.rouletteChases[machine.id];
      const isSpinning = Boolean(spinningMap[machine.id]);
      const litWedge = resolveCabinetActiveWedge(machine, chase, isSpinning);
      const lamps = resolveCabinetOutcomeLamps(machine, chase, isSpinning);

      if (litWedge >= 0 || lamps.win || lamps.lose || lamps.draw) {
        SCRATCH_OBJ.position.set(slot.x, slot.y, slot.z);
        SCRATCH_OBJ.rotation.set(0, slot.rotY, 0);
        SCRATCH_OBJ.scale.setScalar(1);
        SCRATCH_OBJ.updateMatrix();
        SCRATCH_CAB_MAT.copy(SCRATCH_OBJ.matrix);

        SCRATCH_OBJ.position.set(
          CABINET_FACEPLATE_ANCHOR.x,
          CABINET_FACEPLATE_ANCHOR.y,
          CABINET_FACEPLATE_ANCHOR.z,
        );
        SCRATCH_OBJ.rotation.set(CABINET_FACEPLATE_ANCHOR.tiltX, 0, 0);
        SCRATCH_OBJ.scale.setScalar(1);
        SCRATCH_OBJ.updateMatrix();
        SCRATCH_FACE_MAT.multiplyMatrices(SCRATCH_CAB_MAT, SCRATCH_OBJ.matrix);
      }

      // 2. Lit Roulette Wedge Glow
      if (litWedge >= 0 && wedgeMesh) {
        const { threeRotZRad } = getRouletteWedgeAngles(litWedge);
        SCRATCH_OBJ.position.set(
          FACEPLATE_ROULETTE_CENTER_LOCAL.x,
          FACEPLATE_ROULETTE_CENTER_LOCAL.y,
          0.004,
        );
        SCRATCH_OBJ.rotation.set(0, 0, threeRotZRad);
        SCRATCH_OBJ.scale.setScalar(1);
        SCRATCH_OBJ.updateMatrix();
        SCRATCH_WORLD_MAT.multiplyMatrices(SCRATCH_FACE_MAT, SCRATCH_OBJ.matrix);
        wedgeMesh.setMatrixAt(wedgeCount, SCRATCH_WORLD_MAT);

        const wedgeColor =
          litWedge === 0
            ? COLOR_WEDGE_JP
            : litWedge % 2 === 0
              ? COLOR_WEDGE_RED
              : COLOR_WEDGE_YELLOW;
        wedgeMesh.setColorAt(wedgeCount, wedgeColor);
        wedgeCount += 1;
      }

      // 3. Lit Corner Outcome Lamps (OFF during spin!)
      if (lampMesh && (lamps.win || lamps.lose || lamps.draw)) {
        for (let l = 0; l < FACEPLATE_LAMP_SPECS.length; l++) {
          const spec = FACEPLATE_LAMP_SPECS[l];
          const shouldLight =
            (spec.outcome === "win" && lamps.win) ||
            (spec.outcome === "lose" && lamps.lose) ||
            (spec.outcome === "draw" && lamps.draw);
          if (!shouldLight) continue;

          SCRATCH_OBJ.position.set(spec.localX, spec.localY, 0.003);
          SCRATCH_OBJ.rotation.set(0, 0, 0);
          SCRATCH_OBJ.scale.set(spec.width, spec.height, 1);
          SCRATCH_OBJ.updateMatrix();
          SCRATCH_LOCAL_MAT.copy(SCRATCH_OBJ.matrix);
          SCRATCH_WORLD_MAT.multiplyMatrices(SCRATCH_FACE_MAT, SCRATCH_LOCAL_MAT);

          lampMesh.setMatrixAt(lampCount, SCRATCH_WORLD_MAT);
          const color =
            spec.outcome === "win"
              ? COLOR_LAMP_WIN
              : spec.outcome === "lose"
                ? COLOR_LAMP_LOSE
                : COLOR_LAMP_DRAW;
          lampMesh.setColorAt(lampCount, color);
          lampCount += 1;
        }
      }
    }

    if (wedgeMesh) {
      wedgeMesh.count = wedgeCount;
      wedgeMesh.visible = wedgeCount > 0;
      if (wedgeCount > 0) {
        wedgeMesh.instanceMatrix.needsUpdate = true;
        if (wedgeMesh.instanceColor) wedgeMesh.instanceColor.needsUpdate = true;
        wedgeMesh.computeBoundingSphere();
      }
    }

    if (lampMesh) {
      lampMesh.count = lampCount;
      lampMesh.visible = lampCount > 0;
      if (lampCount > 0) {
        lampMesh.instanceMatrix.needsUpdate = true;
        if (lampMesh.instanceColor) lampMesh.instanceColor.needsUpdate = true;
        lampMesh.computeBoundingSphere();
      }
    }
  });

  if (!resources) return null;

  return (
    <group name="janken-cabinet-bank">
      {/* 1. Extruded Steel Chassis (InstancedMesh, Layer 1 occluder WITHOUT cabinetId) */}
      <instancedMesh
        ref={chassisRef}
        name="janken-cabinet-chassis-pool"
        args={[resources.chassisGeo, resources.chassisMat, safeCap]}
        castShadow
        receiveShadow
        frustumCulled={false}
      />

      {/* 2. Control Deck, Lower Door & Right-Side Decals (1 InstancedMesh sharing bodyAtlasTexture) */}
      <instancedMesh
        ref={panelsRef}
        name="janken-cabinet-panels-pool"
        args={[resources.panelsGeo, resources.panelsMat, safeCap]}
        castShadow={false}
        receiveShadow
        frustumCulled={false}
      />

      {/* 3. Merged Metallic/Dark Static Trim (1 InstancedMesh, vertexColors: true with explicit color attribute) */}
      <instancedMesh
        ref={trimRef}
        name="janken-cabinet-trim-pool"
        args={[resources.trimGeo, resources.trimMat, safeCap]}
        castShadow={false}
        receiveShadow
        frustumCulled={false}
      />

      {/* 4. Individual Layer-1 Faceplates (userData.cabinetId for 1/2/3 hotkeys) & 3 Convex Yellow Buttons */}
      {activeMachines.map((machine) => {
        const slot = slotOverrides?.[machine.id] ?? CABINET_SLOTS[machine.id - 1];
        if (!slot) return null;

        return (
          <group
            key={machine.id}
            name={`janken-cabinet-${machine.id}`}
            position={[slot.x, slot.y, slot.z]}
            rotation={[0, slot.rotY, 0]}
          >
            {/* Sloped Acrylic Faceplate (Layer 1 + cabinetId, NO interactTarget) */}
            <mesh
              geometry={resources.faceplateGeo}
              material={resources.faceplateMat}
              position={[
                CABINET_FACEPLATE_ANCHOR.x,
                CABINET_FACEPLATE_ANCHOR.y,
                CABINET_FACEPLATE_ANCHOR.z,
              ]}
              rotation={[CABINET_FACEPLATE_ANCHOR.tiltX, 0, 0]}
              castShadow={false}
              receiveShadow={false}
              ref={(el) => {
                if (!el) return;
                el.layers.enable(1);
                el.userData.cabinetId = machine.id;
              }}
            />

            {/* 3 Convex Yellow Arcade Buttons at exact CABINET_BUTTON_LOCAL_OFFSETS */}
            {HANDS_ORDER.map((hand) => {
              const off = CABINET_BUTTON_LOCAL_OFFSETS[hand];
              const isTargeted =
                targetedEntity?.kind === "button" &&
                targetedEntity.machineId === machine.id &&
                targetedEntity.hand === hand;

              return (
                <mesh
                  key={hand}
                  geometry={resources.buttonGeo}
                  position={[off.lx, off.ly, off.lz]}
                  castShadow={false}
                  receiveShadow={false}
                  ref={(el) => {
                    buttonMeshesRef.current[`${machine.id}:${hand}`] = el;
                    if (!el) return;
                    el.layers.enable(1);
                    el.userData.cabinetId = machine.id;
                    el.userData.interactTarget = {
                      kind: "button",
                      machineId: machine.id,
                      hand,
                    };
                  }}
                >
                  <meshStandardMaterial
                    color={isTargeted ? "#fef08a" : "#facc15"}
                    emissive={isTargeted ? "#eab308" : "#854d0e"}
                    emissiveIntensity={isTargeted ? 0.9 : 0.22}
                    roughness={0.28}
                    metalness={0.12}
                  />
                </mesh>
              );
            })}
          </group>
        );
      })}

      {/* 5. 12-Wedge Roulette Glow Overlay (AdditiveBlending, fog=false) */}
      <instancedMesh
        ref={wedgeGlowRef}
        name="janken-roulette-glow-pool"
        args={[resources.wedgeGeo, undefined, safeCap * 12]}
        castShadow={false}
        receiveShadow={false}
        frustumCulled={false}
      >
        <meshBasicMaterial
          color="#ffffff"
          transparent
          opacity={0.78}
          blending={THREE.AdditiveBlending}
          depthWrite={false}
          fog={false}
          toneMapped={false}
          side={THREE.FrontSide}
        />
      </instancedMesh>

      {/* 6. 4-Corner Outcome Lamps (AdditiveBlending, fog=false) */}
      <instancedMesh
        ref={outcomeLampRef}
        name="janken-outcome-lamps-pool"
        args={[resources.lampGeo, undefined, safeCap * 4]}
        castShadow={false}
        receiveShadow={false}
        frustumCulled={false}
      >
        <meshBasicMaterial
          color="#ffffff"
          transparent
          opacity={0.38}
          blending={THREE.AdditiveBlending}
          depthWrite={false}
          fog={false}
          toneMapped={false}
          side={THREE.FrontSide}
        />
      </instancedMesh>

      {/* 7. Pooled 21x21 LED Hand Dot-Matrix Bank & Physical 8-Module 魔改造 Bank */}
      {includeLedAndMods && (
        <>
          <LedHandMatrixBank3D
            anchors={ledAnchors}
            displayRadius={DEFAULT_LED_DISPLAY_RADIUS}
            showBacking={false}
            showLens={true}
            capacity={safeCap}
          />
          <CabinetModsBank3D
            machines={activeMachines}
            slotOverrides={slotOverrides}
            capacity={safeCap}
          />
        </>
      )}
    </group>
  );
}

export interface JankenCabinet3DProps {
  machine: MachineState;
  targetedEntity?: TargetedEntity;
  slotOverride?: SlotTransform;
  includeLedAndMods?: boolean;
}

export function JankenCabinet3D({
  machine,
  targetedEntity = null,
  slotOverride,
  includeLedAndMods = true,
}: JankenCabinet3DProps) {
  const machines = useMemo(() => [machine], [machine]);
  const slotOverrides = useMemo(
    () => (slotOverride ? { [machine.id]: slotOverride } : undefined),
    [machine.id, slotOverride],
  );

  return (
    <JankenCabinetBank3D
      machines={machines}
      targetedEntity={targetedEntity}
      slotOverrides={slotOverrides}
      includeLedAndMods={includeLedAndMods}
      capacity={1}
    />
  );
}
