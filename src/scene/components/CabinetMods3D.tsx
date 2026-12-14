import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import {
  CABINET_BUTTON_LOCAL_OFFSETS,
  CABINET_SLOTS,
} from "../../game/constants";
import type { Hand, MachineState } from "../../game/types";
import { gameAnimationBus } from "../../state/useGameStore";
import {
  acquireCabinetTextures,
  FACEPLATE_ROULETTE_CENTER_LOCAL,
  getHintCellUvRect,
  HINT_LCD_MAX_SLOTS,
  HintLcdAtlasCanvas,
  releaseCabinetTextures,
} from "../textures/cabinetTextures";
import type { SlotTransform } from "./CoinBurstPool3D";

export const CABINET_FACEPLATE_ANCHOR = {
  x: 0,
  y: 1.1377,
  z: 0.0469,
  tiltX: -(27.8 * Math.PI) / 180,
} as const;

export const MOD_BANK_CAPACITY = 10;
const BOXES_PER_CABINET = 23;
const CYLS_PER_CABINET = 12;
const UNLIT_BOXES_PER_CABINET = 9;

export interface ModBoundingBox {
  id:
    | "coinTier"
    | "betCountLevel"
    | "rouletteLevel"
    | "autoLevel"
    | "sensorPcb"
    | "sensorRadar"
    | "sensorLcd"
    | "autoSensorSync"
    | "rouletteSkip"
    | "comboStrobe"
    | "comboGauge";
  min: readonly [number, number, number];
  max: readonly [number, number, number];
}

export const CABINET_MOD_SPECS: readonly ModBoundingBox[] = [
  { id: "coinTier", min: [-0.164, 0.501, 0.22], max: [-0.056, 0.639, 0.2377] },
  { id: "betCountLevel", min: [0.268, 0.247, 0.023], max: [0.342, 0.673, 0.097] },
  { id: "rouletteLevel", min: [-0.221, 0.9422, -0.0562], max: [0.221, 1.3388, 0.1606] },
  { id: "autoLevel", min: [-0.0555, 0.853, 0.222], max: [0.268, 0.963, 0.308] },
  { id: "sensorPcb", min: [-0.297, 0.97, -0.22], max: [-0.271, 1.15, -0.03] },
  { id: "sensorRadar", min: [-0.2117, 1.48, -0.2667], max: [-0.0883, 1.6617, -0.1433] },
  { id: "sensorLcd", min: [-0.235, 1.4571, -0.178], max: [-0.045, 1.5529, -0.0987] },
  { id: "autoSensorSync", min: [-0.2985, 0.8824, -0.2647], max: [0.3007, 1.5057, 0.2637] },
  { id: "rouletteSkip", min: [0.27, 0.9925, -0.2175], max: [0.32, 1.1675, -0.062] },
  { id: "comboStrobe", min: [0.122, 1.48, -0.243], max: [0.198, 1.582, -0.167] },
  { id: "comboGauge", min: [-0.22, 1.0683, 0.0315], max: [-0.196, 1.1728, 0.0917] },
] as const;

export function getActiveModBoundingBoxes(
  machine: Pick<
    MachineState,
    | "coinTier"
    | "betCountLevel"
    | "rouletteLevel"
    | "autoLevel"
    | "sensorLevel"
    | "autoSensorSync"
    | "rouletteSkip"
    | "comboLevel"
  >,
): ModBoundingBox[] {
  const active: ModBoundingBox[] = [];
  const push = (id: ModBoundingBox["id"]) => {
    const found = CABINET_MOD_SPECS.find((s) => s.id === id);
    if (found) active.push(found);
  };
  if (machine.coinTier >= 0) push("coinTier");
  if (machine.betCountLevel >= 1) push("betCountLevel");
  if (machine.rouletteLevel >= 1) push("rouletteLevel");
  if (machine.autoLevel >= 1) push("autoLevel");
  if (machine.sensorLevel >= 1) {
    push("sensorPcb");
    push("sensorRadar");
    push("sensorLcd");
  }
  if (machine.autoSensorSync) push("autoSensorSync");
  if (machine.rouletteSkip) push("rouletteSkip");
  if (machine.comboLevel >= 1) {
    push("comboStrobe");
    push("comboGauge");
  }
  return active;
}

const COIN_TIER_HEX: readonly string[] = [
  "#64748b", // 0: 1円 スレート
  "#d97706", // 1: 5円 真鍮
  "#c2410c", // 2: 10円 銅
  "#cbd5e1", // 3: 50円 白銅
  "#e2e8f0", // 4: 100円 クローム
  "#facc15", // 5: 500円 ゴールド
];

const COLOR_SCRATCH = new THREE.Color();
const COLOR_PCB = new THREE.Color("#15803d");
const COLOR_IC = new THREE.Color("#111827");
const COLOR_ALUMINUM = new THREE.Color("#cbd5e1");
const COLOR_DARK_STEEL = new THREE.Color("#1f2937");
const COLOR_BRASS = new THREE.Color("#d97706");
const COLOR_COPPER = new THREE.Color("#b45309");
const COLOR_GOLD = new THREE.Color("#facc15");
const COLOR_CYAN = new THREE.Color("#22d3ee");
const COLOR_ORANGE = new THREE.Color("#fb923c");
const COLOR_EMERALD = new THREE.Color("#10b981");
const COLOR_AMBER_LED = new THREE.Color("#fbbf24");
const COLOR_FEVER_OFF = new THREE.Color("#1e293b");
const COLOR_FEVER_ON = new THREE.Color("#fde047").multiplyScalar(1.15);
const COLOR_FEVER_HOT = new THREE.Color("#fb7185").multiplyScalar(1.2);
const COLOR_REFLECTOR = new THREE.Color("#fffbeb");

const SCRATCH_CAB_MATRIX = new THREE.Matrix4();
const SCRATCH_LOCAL_MATRIX = new THREE.Matrix4();
const SCRATCH_WORLD_MATRIX = new THREE.Matrix4();
const SCRATCH_FACE_MATRIX = new THREE.Matrix4();
const SCRATCH_OBJ = new THREE.Object3D();
const SCRATCH_FACE_OBJ = new THREE.Object3D();

const HAND_X_MAP: Record<Hand, number> = {
  rock: CABINET_BUTTON_LOCAL_OFFSETS.rock.lx,
  scissors: CABINET_BUTTON_LOCAL_OFFSETS.scissors.lx,
  paper: CABINET_BUTTON_LOCAL_OFFSETS.paper.lx,
};

function composeCabinetWorldMatrix(
  slot: SlotTransform,
  target: THREE.Matrix4,
): void {
  SCRATCH_OBJ.position.set(slot.x, slot.y, slot.z);
  SCRATCH_OBJ.rotation.set(0, slot.rotY, 0);
  SCRATCH_OBJ.scale.setScalar(1);
  SCRATCH_OBJ.updateMatrix();
  target.copy(SCRATCH_OBJ.matrix);
}

function composeFaceplateWorldMatrix(
  cabWorld: THREE.Matrix4,
  target: THREE.Matrix4,
): void {
  SCRATCH_FACE_OBJ.position.set(
    CABINET_FACEPLATE_ANCHOR.x,
    CABINET_FACEPLATE_ANCHOR.y,
    CABINET_FACEPLATE_ANCHOR.z,
  );
  SCRATCH_FACE_OBJ.rotation.set(CABINET_FACEPLATE_ANCHOR.tiltX, 0, 0);
  SCRATCH_FACE_OBJ.scale.setScalar(1);
  SCRATCH_FACE_OBJ.updateMatrix();
  target.multiplyMatrices(cabWorld, SCRATCH_FACE_OBJ.matrix);
}

function createRadarDishGeometry(): THREE.LatheGeometry {
  const pts = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.018, 0.004),
    new THREE.Vector2(0.036, 0.013),
    new THREE.Vector2(0.052, 0.026),
    new THREE.Vector2(0.055, 0.028),
  ];
  const geo = new THREE.LatheGeometry(pts, 14);
  geo.rotateX(Math.PI * 0.35);
  geo.computeVertexNormals();
  return geo;
}

export function createFiberConduitGeometry(): THREE.TubeGeometry {
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.285, 1.12, -0.125),
    new THREE.Vector3(-0.288, 1.445, -0.235),
    new THREE.Vector3(-0.286, 1.494, -0.252),
    new THREE.Vector3(-0.23, 1.496, -0.256),
    new THREE.Vector3(0.0, 1.496, -0.256),
    new THREE.Vector3(0.23, 1.496, -0.256),
    new THREE.Vector3(0.288, 1.494, -0.254),
    new THREE.Vector3(0.292, 1.445, -0.244),
    new THREE.Vector3(0.292, 1.24, -0.24),
    new THREE.Vector3(0.292, 0.96, -0.228),
    new THREE.Vector3(0.288, 0.9, -0.05),
    new THREE.Vector3(0.284, 0.892, 0.14),
    new THREE.Vector3(0.272, 0.89, 0.245),
    new THREE.Vector3(0.258, 0.89, 0.258),
  ]);
  return new THREE.TubeGeometry(curve, 32, 0.008, 6, false);
}

function createHintLcdAtlasGeometry(capacity: number): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  const vertCount = capacity * 4;
  const positions = new Float32Array(vertCount * 3);
  const normals = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const indices: number[] = [];

  for (let i = 0; i < capacity; i++) {
    const uvRect = getHintCellUvRect(i);
    const uvBase = i * 8;
    // Quad order: TL, TR, BL, BR
    uvs[uvBase + 0] = uvRect.uMin;
    uvs[uvBase + 1] = uvRect.vMax;
    uvs[uvBase + 2] = uvRect.uMax;
    uvs[uvBase + 3] = uvRect.vMax;
    uvs[uvBase + 4] = uvRect.uMin;
    uvs[uvBase + 5] = uvRect.vMin;
    uvs[uvBase + 6] = uvRect.uMax;
    uvs[uvBase + 7] = uvRect.vMin;

    const vBase = i * 4;
    indices.push(vBase + 0, vBase + 2, vBase + 1);
    indices.push(vBase + 1, vBase + 2, vBase + 3);
  }

  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geo.setAttribute("normal", new THREE.BufferAttribute(normals, 3));
  geo.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

const LCD_LOCAL_CORNERS: readonly THREE.Vector3[] = [
  new THREE.Vector3(-0.086, 0.042, 0.008),
  new THREE.Vector3(0.086, 0.042, 0.008),
  new THREE.Vector3(-0.086, -0.042, 0.008),
  new THREE.Vector3(0.086, -0.042, 0.008),
];
const LCD_LOCAL_NORMAL = new THREE.Vector3(0, 0, 1);
const SCRATCH_VEC = new THREE.Vector3();
const SCRATCH_NORM = new THREE.Vector3();
const SCRATCH_NORM_MAT = new THREE.Matrix3();

function updateHintLcdGeometry(
  geo: THREE.BufferGeometry,
  machines: readonly MachineState[],
  safeCap: number,
  slotOverrides?: Partial<Record<number, SlotTransform>>,
): void {
  const posAttr = geo.attributes.position as THREE.BufferAttribute;
  const normAttr = geo.attributes.normal as THREE.BufferAttribute;
  const lcdObj = SCRATCH_FACE_OBJ;
  const activeLimit = Math.min(machines.length, safeCap, HINT_LCD_MAX_SLOTS);

  for (let i = 0; i < HINT_LCD_MAX_SLOTS; i++) {
    const machine = i < activeLimit ? machines[i] : undefined;
    const slot = machine
      ? slotOverrides?.[machine.id] ?? CABINET_SLOTS[machine.id - 1]
      : undefined;

    if (!machine || !slot || machine.sensorLevel <= 0) {
      for (let v = 0; v < 4; v++) {
        posAttr.setXYZ(i * 4 + v, 0, 0, 0);
        normAttr.setXYZ(i * 4 + v, 0, 1, 0);
      }
      continue;
    }

    composeCabinetWorldMatrix(slot, SCRATCH_CAB_MATRIX);
    lcdObj.position.set(-0.14, 1.505, -0.115);
    lcdObj.rotation.set(-0.2, 0, 0);
    lcdObj.scale.setScalar(1);
    lcdObj.updateMatrix();
    SCRATCH_WORLD_MATRIX.multiplyMatrices(SCRATCH_CAB_MATRIX, lcdObj.matrix);
    SCRATCH_NORM_MAT.getNormalMatrix(SCRATCH_WORLD_MATRIX);

    SCRATCH_NORM.copy(LCD_LOCAL_NORMAL)
      .applyMatrix3(SCRATCH_NORM_MAT)
      .normalize();

    for (let v = 0; v < 4; v++) {
      SCRATCH_VEC.copy(LCD_LOCAL_CORNERS[v]).applyMatrix4(SCRATCH_WORLD_MATRIX);
      posAttr.setXYZ(i * 4 + v, SCRATCH_VEC.x, SCRATCH_VEC.y, SCRATCH_VEC.z);
      normAttr.setXYZ(i * 4 + v, SCRATCH_NORM.x, SCRATCH_NORM.y, SCRATCH_NORM.z);
    }
  }

  posAttr.needsUpdate = true;
  normAttr.needsUpdate = true;
  geo.computeBoundingSphere();
}

interface ModBankResources {
  radarDishGeo: THREE.LatheGeometry;
  fiberTubeGeo: THREE.TubeGeometry;
  hintLcdGeo: THREE.BufferGeometry;
  hintLcdMaterial: THREE.MeshBasicMaterial;
  hintAtlas: HintLcdAtlasCanvas;
  feverHaloTex: THREE.CanvasTexture;
}

interface AutoAnimSlot {
  machineId: number;
  slot: SlotTransform;
  carriageBoxIdx: number;
  plungerBoxIdx: number;
  ledUnlitIdx: number;
  autoSensorSync: boolean;
  currentArmX: number;
  lastDipOffset: number;
}

interface RadarAnimSlot {
  instanceIdx: number;
  slot: SlotTransform;
  sensorLevel: number;
  angle: number;
}

interface PcbBlinkSlot {
  unlitIdx: number;
  phaseOffset: number;
  autoSensorSync: boolean;
}

interface StrobeAnimSlot {
  instanceIdx: number;
  unlitReflectorIdx: number;
  slot: SlotTransform;
  isFever: boolean;
  angle: number;
}

interface FeverHaloAnimSlot {
  instanceIdx: number;
  faceWorldMatrix: THREE.Matrix4;
}

interface FeverGaugeAnimSlot {
  machineId: number;
  baseUnlitIdx: number;
}

export interface CabinetModsBank3DProps {
  machines: readonly MachineState[];
  slotOverrides?: Partial<Record<number, SlotTransform>>;
  capacity?: number;
}

export function CabinetModsBank3D({
  machines,
  slotOverrides,
  capacity = MOD_BANK_CAPACITY,
}: CabinetModsBank3DProps) {
  const safeCap = Number.isFinite(capacity)
    ? Math.max(1, Math.min(HINT_LCD_MAX_SLOTS, Math.floor(capacity)))
    : MOD_BANK_CAPACITY;
  const [resources, setResources] = useState<ModBankResources | null>(null);

  const metalBoxRef = useRef<THREE.InstancedMesh>(null);
  const metalCylRef = useRef<THREE.InstancedMesh>(null);
  const unlitBoxRef = useRef<THREE.InstancedMesh>(null);
  const hopperGlassRef = useRef<THREE.InstancedMesh>(null);
  const rouletteTorusRef = useRef<THREE.InstancedMesh>(null);
  const radarDishRef = useRef<THREE.InstancedMesh>(null);
  const fiberTubeRef = useRef<THREE.InstancedMesh>(null);
  const strobeDomeRef = useRef<THREE.InstancedMesh>(null);
  const feverHaloRef = useRef<THREE.InstancedMesh>(null);

  const autoAnimSlotsRef = useRef<AutoAnimSlot[]>([]);
  const radarAnimSlotsRef = useRef<RadarAnimSlot[]>([]);
  const pcbBlinkSlotsRef = useRef<PcbBlinkSlot[]>([]);
  const strobeAnimSlotsRef = useRef<StrobeAnimSlot[]>([]);
  const feverHaloSlotsRef = useRef<FeverHaloAnimSlot[]>([]);
  const feverGaugeSlotsRef = useRef<FeverGaugeAnimSlot[]>([]);
  const elapsedRef = useRef(0);

  const maxBoxes = safeCap * BOXES_PER_CABINET;
  const maxCyls = safeCap * CYLS_PER_CABINET;
  const maxUnlitBoxes = safeCap * UNLIT_BOXES_PER_CABINET;

  useEffect(() => {
    const texBundle = acquireCabinetTextures();
    const hintAtlas = new HintLcdAtlasCanvas();
    const hintLcdMaterial = new THREE.MeshBasicMaterial({
      color: "#ffffff",
      map: hintAtlas.texture,
      toneMapped: false,
    });
    const res: ModBankResources = {
      radarDishGeo: createRadarDishGeometry(),
      fiberTubeGeo: createFiberConduitGeometry(),
      hintLcdGeo: createHintLcdAtlasGeometry(HINT_LCD_MAX_SLOTS),
      hintLcdMaterial,
      hintAtlas,
      feverHaloTex: texBundle.feverHaloTexture,
    };
    setResources(res);

    return () => {
      hintLcdMaterial.map = null;
      hintLcdMaterial.dispose();
      res.radarDishGeo.dispose();
      res.fiberTubeGeo.dispose();
      res.hintLcdGeo.dispose();
      res.hintAtlas.dispose();
      releaseCabinetTextures();
    };
  }, []);

  useLayoutEffect(() => {
    if (!resources) return;

    resources.hintAtlas.updateMachines(machines, safeCap);
    updateHintLcdGeometry(resources.hintLcdGeo, machines, safeCap, slotOverrides);

    // Ensure all InstancedMesh color attributes are initialized synchronously before frame 1
    const ensureColorsInit = (mesh: THREE.InstancedMesh | null, cap: number) => {
      if (!mesh || mesh.instanceColor !== null) return;
      SCRATCH_OBJ.position.set(0, -100, 0);
      SCRATCH_OBJ.rotation.set(0, 0, 0);
      SCRATCH_OBJ.scale.setScalar(1);
      SCRATCH_OBJ.updateMatrix();
      for (let i = 0; i < cap; i++) {
        mesh.setMatrixAt(i, SCRATCH_OBJ.matrix);
        mesh.setColorAt(i, COLOR_ALUMINUM);
      }
      mesh.instanceMatrix.needsUpdate = true;
      const colorAttr = mesh.instanceColor as THREE.InstancedBufferAttribute | null;
      if (colorAttr) {
        colorAttr.needsUpdate = true;
      }
    };

    ensureColorsInit(metalBoxRef.current, maxBoxes);
    ensureColorsInit(metalCylRef.current, maxCyls);
    ensureColorsInit(unlitBoxRef.current, maxUnlitBoxes);
    ensureColorsInit(rouletteTorusRef.current, safeCap);
    ensureColorsInit(feverHaloRef.current, safeCap);

    let boxCount = 0;
    let cylCount = 0;
    let unlitCount = 0;
    let hopperCount = 0;
    let torusCount = 0;
    let radarCount = 0;
    let fiberCount = 0;
    let strobeCount = 0;
    let haloCount = 0;

    const autoSlots: AutoAnimSlot[] = [];
    const radarSlots: RadarAnimSlot[] = [];
    const pcbSlots: PcbBlinkSlot[] = [];
    const strobeSlots: StrobeAnimSlot[] = [];
    const haloSlots: FeverHaloAnimSlot[] = [];
    const gaugeSlots: FeverGaugeAnimSlot[] = [];

    const pushBox = (
      cabMat: THREE.Matrix4,
      x: number,
      y: number,
      z: number,
      sx: number,
      sy: number,
      sz: number,
      color: THREE.Color,
      rx = 0,
    ): number => {
      const mesh = metalBoxRef.current;
      if (!mesh || boxCount >= maxBoxes) return -1;
      const idx = boxCount++;
      SCRATCH_OBJ.position.set(x, y, z);
      SCRATCH_OBJ.rotation.set(rx, 0, 0);
      SCRATCH_OBJ.scale.set(sx, sy, sz);
      SCRATCH_OBJ.updateMatrix();
      SCRATCH_LOCAL_MATRIX.multiplyMatrices(cabMat, SCRATCH_OBJ.matrix);
      mesh.setMatrixAt(idx, SCRATCH_LOCAL_MATRIX);
      mesh.setColorAt(idx, color);
      return idx;
    };

    const pushCyl = (
      cabMat: THREE.Matrix4,
      x: number,
      y: number,
      z: number,
      radius: number,
      height: number,
      color: THREE.Color,
      rx = 0,
    ): number => {
      const mesh = metalCylRef.current;
      if (!mesh || cylCount >= maxCyls) return -1;
      const idx = cylCount++;
      SCRATCH_OBJ.position.set(x, y, z);
      SCRATCH_OBJ.rotation.set(rx, 0, 0);
      SCRATCH_OBJ.scale.set(radius, height, radius);
      SCRATCH_OBJ.updateMatrix();
      SCRATCH_LOCAL_MATRIX.multiplyMatrices(cabMat, SCRATCH_OBJ.matrix);
      mesh.setMatrixAt(idx, SCRATCH_LOCAL_MATRIX);
      mesh.setColorAt(idx, color);
      return idx;
    };

    const pushUnlitBox = (
      cabMat: THREE.Matrix4,
      x: number,
      y: number,
      z: number,
      sx: number,
      sy: number,
      sz: number,
      color: THREE.Color,
      rx = 0,
    ): number => {
      const mesh = unlitBoxRef.current;
      if (!mesh || unlitCount >= maxUnlitBoxes) return -1;
      const idx = unlitCount++;
      SCRATCH_OBJ.position.set(x, y, z);
      SCRATCH_OBJ.rotation.set(rx, 0, 0);
      SCRATCH_OBJ.scale.set(sx, sy, sz);
      SCRATCH_OBJ.updateMatrix();
      SCRATCH_LOCAL_MATRIX.multiplyMatrices(cabMat, SCRATCH_OBJ.matrix);
      mesh.setMatrixAt(idx, SCRATCH_LOCAL_MATRIX);
      mesh.setColorAt(idx, color);
      return idx;
    };

    const activeMachines = Math.min(machines.length, safeCap);
    for (let mIdx = 0; mIdx < activeMachines; mIdx++) {
      const machine = machines[mIdx];
      const slot = slotOverrides?.[machine.id] ?? CABINET_SLOTS[machine.id - 1];
      if (!slot) continue;

      composeCabinetWorldMatrix(slot, SCRATCH_CAB_MATRIX);
      composeFaceplateWorldMatrix(SCRATCH_CAB_MATRIX, SCRATCH_FACE_MATRIX);

      const tierColorHex = COIN_TIER_HEX[machine.coinTier] ?? COIN_TIER_HEX[0];

      // Mod 1: coinTier (0..5) coin-mech plate at (-0.11, 0.57, +0.228)
      COLOR_SCRATCH.set(tierColorHex);
      pushBox(SCRATCH_CAB_MATRIX, -0.11, 0.57, 0.228, 0.108, 0.138, 0.016, COLOR_SCRATCH);
      if (machine.coinTier >= 4) {
        // Gold slit frame below selector dial (y_dial >= 0.596) and clear of slot bezel (z <= 0.2377)
        pushBox(SCRATCH_CAB_MATRIX, -0.11, 0.562, 0.2369, 0.026, 0.048, 0.0016, COLOR_GOLD);
      }

      // Mod 2: betCountLevel (1..8) right-side acrylic coin hopper at (+0.305, 0.46, +0.06)
      if (machine.betCountLevel >= 1) {
        if (hopperGlassRef.current && hopperCount < safeCap) {
          SCRATCH_OBJ.position.set(0.305, 0.46, 0.06);
          SCRATCH_OBJ.rotation.set(0, 0, 0);
          SCRATCH_OBJ.scale.setScalar(1);
          SCRATCH_OBJ.updateMatrix();
          SCRATCH_LOCAL_MATRIX.multiplyMatrices(SCRATCH_CAB_MATRIX, SCRATCH_OBJ.matrix);
          hopperGlassRef.current.setMatrixAt(hopperCount++, SCRATCH_LOCAL_MATRIX);
        }
        // Brass top/bottom caps + mounting standoffs
        pushCyl(SCRATCH_CAB_MATRIX, 0.305, 0.255, 0.06, 0.037, 0.016, COLOR_BRASS);
        pushCyl(SCRATCH_CAB_MATRIX, 0.305, 0.665, 0.06, 0.037, 0.016, COLOR_BRASS);
        pushBox(SCRATCH_CAB_MATRIX, 0.28, 0.29, 0.06, 0.02, 0.018, 0.024, COLOR_DARK_STEEL);
        pushBox(SCRATCH_CAB_MATRIX, 0.28, 0.63, 0.06, 0.02, 0.018, 0.024, COLOR_DARK_STEEL);

        // Inner coin stack height proportional to betCountLevel (1..8), colored by coinTier
        const stackH = 0.04 + Math.min(8, machine.betCountLevel) * (0.34 / 8);
        COLOR_SCRATCH.set(tierColorHex);
        pushCyl(
          SCRATCH_CAB_MATRIX,
          0.305,
          0.264 + stackH * 0.5,
          0.06,
          0.026,
          stackH,
          COLOR_SCRATCH,
        );
      }

      // Mod 3: rouletteLevel (1..10) faceplate glow ring + Lv5+ corner studs
      if (machine.rouletteLevel >= 1) {
        if (rouletteTorusRef.current && torusCount < safeCap) {
          SCRATCH_OBJ.position.set(
            FACEPLATE_ROULETTE_CENTER_LOCAL.x,
            FACEPLATE_ROULETTE_CENTER_LOCAL.y,
            0.008,
          );
          SCRATCH_OBJ.rotation.set(0, 0, 0);
          SCRATCH_OBJ.scale.setScalar(1);
          SCRATCH_OBJ.updateMatrix();
          SCRATCH_LOCAL_MATRIX.multiplyMatrices(SCRATCH_FACE_MATRIX, SCRATCH_OBJ.matrix);
          rouletteTorusRef.current.setMatrixAt(torusCount, SCRATCH_LOCAL_MATRIX);

          const ringColor =
            machine.rouletteLevel >= 8
              ? COLOR_GOLD
              : machine.rouletteLevel >= 5
                ? COLOR_ORANGE
                : COLOR_CYAN;
          rouletteTorusRef.current.setColorAt(torusCount, ringColor);
          torusCount += 1;
        }

        if (machine.rouletteLevel >= 5) {
          const studOffsets: readonly [number, number][] = [
            [-0.212, 0.212],
            [0.212, 0.212],
            [-0.212, -0.212],
            [0.212, -0.212],
          ];
          for (const [sx, sy] of studOffsets) {
            pushCyl(
              SCRATCH_FACE_MATRIX,
              sx,
              sy,
              0.006,
              0.009,
              0.012,
              COLOR_GOLD,
              Math.PI / 2,
            );
          }
        }
      }

      // Mod 4: autoLevel (1..8) servo housing, mast, gantry rail, Lv5+ coils, articulated striker arm
      if (machine.autoLevel >= 1) {
        pushBox(SCRATCH_CAB_MATRIX, 0.25, 0.888, 0.265, 0.036, 0.052, 0.06, COLOR_DARK_STEEL);
        pushBox(SCRATCH_CAB_MATRIX, 0.25, 0.935, 0.265, 0.022, 0.048, 0.028, COLOR_ALUMINUM);
        pushBox(SCRATCH_CAB_MATRIX, 0.102, 0.955, 0.265, 0.315, 0.016, 0.018, COLOR_ALUMINUM);

        if (machine.autoLevel >= 5) {
          pushCyl(SCRATCH_CAB_MATRIX, 0.25, 0.89, 0.236, 0.014, 0.042, COLOR_COPPER);
          pushCyl(SCRATCH_CAB_MATRIX, 0.25, 0.89, 0.294, 0.014, 0.042, COLOR_COPPER);
        }

        const ledColor = machine.autoSensorSync ? COLOR_CYAN : COLOR_EMERALD;
        const ledUnlitIdx = pushUnlitBox(
          SCRATCH_CAB_MATRIX,
          0.25,
          0.918,
          0.292,
          0.012,
          0.012,
          0.01,
          ledColor,
        );

        const prevAnim = autoAnimSlotsRef.current.find(
          (item) => item.machineId === machine.id,
        );
        const startX = prevAnim ? prevAnim.currentArmX : 0.215;
        const startDip = prevAnim ? prevAnim.lastDipOffset : 0;

        const carriageBoxIdx = pushBox(
          SCRATCH_CAB_MATRIX,
          startX,
          0.946,
          0.265,
          0.028,
          0.024,
          0.026,
          COLOR_DARK_STEEL,
        );
        const plungerBoxIdx = pushBox(
          SCRATCH_CAB_MATRIX,
          startX,
          0.922 + startDip,
          0.265,
          0.014,
          0.048,
          0.014,
          COLOR_GOLD,
        );

        autoSlots.push({
          machineId: machine.id,
          slot,
          carriageBoxIdx,
          plungerBoxIdx,
          ledUnlitIdx,
          autoSensorSync: machine.autoSensorSync,
          currentArmX: startX,
          lastDipOffset: startDip,
        });
      }

      // Mod 5: sensorLevel (1..4) Left PCB + Roof Radar Dish + Brow Hint LCD bracket/bezel
      if (machine.sensorLevel >= 1) {
        // 5a Left PCB (-0.281, 1.06, -0.125)
        pushBox(SCRATCH_CAB_MATRIX, -0.281, 1.06, -0.125, 0.02, 0.18, 0.19, COLOR_PCB);
        pushBox(SCRATCH_CAB_MATRIX, -0.292, 1.09, -0.15, 0.008, 0.042, 0.045, COLOR_IC);
        pushBox(SCRATCH_CAB_MATRIX, -0.292, 1.03, -0.09, 0.008, 0.036, 0.055, COLOR_IC);
        pushBox(SCRATCH_CAB_MATRIX, -0.292, 1.11, -0.07, 0.008, 0.024, 0.03, COLOR_IC);
        const pcbLedIdx = pushUnlitBox(
          SCRATCH_CAB_MATRIX,
          -0.293,
          1.13,
          -0.19,
          0.008,
          0.014,
          0.014,
          machine.autoSensorSync ? COLOR_CYAN : COLOR_EMERALD,
        );
        pcbSlots.push({
          unlitIdx: pcbLedIdx,
          phaseOffset: machine.id * 1.1,
          autoSensorSync: machine.autoSensorSync,
        });

        // 5b Roof Radar Mast + Dish (-0.15, 1.48..1.60, -0.205)
        pushCyl(SCRATCH_CAB_MATRIX, -0.15, 1.53, -0.205, 0.014, 0.10, COLOR_DARK_STEEL);
        pushCyl(SCRATCH_CAB_MATRIX, -0.15, 1.585, -0.205, 0.02, 0.022, COLOR_ALUMINUM);
        if (radarDishRef.current && radarCount < safeCap) {
          const prevRadar = radarAnimSlotsRef.current[radarCount];
          const initAngle = prevRadar ? prevRadar.angle : machine.id * 0.7;
          SCRATCH_OBJ.position.set(-0.15, 1.6, -0.205);
          SCRATCH_OBJ.rotation.set(0, initAngle, 0);
          SCRATCH_OBJ.scale.setScalar(1);
          SCRATCH_OBJ.updateMatrix();
          SCRATCH_LOCAL_MATRIX.multiplyMatrices(SCRATCH_CAB_MATRIX, SCRATCH_OBJ.matrix);
          radarDishRef.current.setMatrixAt(radarCount, SCRATCH_LOCAL_MATRIX);
          radarSlots.push({
            instanceIdx: radarCount,
            slot,
            sensorLevel: machine.sensorLevel,
            angle: initAngle,
          });
          radarCount += 1;
        }

        // 5c Brow Hint LCD bracket + housing (-0.14, 1.505, -0.115) — bracket clears radar mast (z=-0.191)
        pushBox(SCRATCH_CAB_MATRIX, -0.14, 1.488, -0.147, 0.04, 0.022, 0.062, COLOR_DARK_STEEL);
        pushBox(
          SCRATCH_CAB_MATRIX,
          -0.14,
          1.505,
          -0.115,
          0.19,
          0.095,
          0.014,
          COLOR_DARK_STEEL,
          -0.2,
        );
      }

      // Mod 6: autoSensorSync cyan fiber-optic conduit
      if (machine.autoSensorSync && fiberTubeRef.current && fiberCount < safeCap) {
        fiberTubeRef.current.setMatrixAt(fiberCount++, SCRATCH_CAB_MATRIX);
      }

      // Mod 7: rouletteSkip upper-right heatsink + 5 fins + switch + SKIP ON LED
      if (machine.rouletteSkip) {
        pushBox(SCRATCH_CAB_MATRIX, 0.278, 1.08, -0.14, 0.016, 0.175, 0.155, COLOR_ALUMINUM);
        for (let f = 0; f < 5; f++) {
          const fz = -0.196 + f * 0.028;
          pushBox(SCRATCH_CAB_MATRIX, 0.302, 1.08, fz, 0.036, 0.165, 0.01, COLOR_ALUMINUM);
        }
        pushBox(SCRATCH_CAB_MATRIX, 0.292, 1.13, -0.075, 0.024, 0.028, 0.026, COLOR_DARK_STEEL);
        pushUnlitBox(SCRATCH_CAB_MATRIX, 0.308, 1.148, -0.075, 0.014, 0.016, 0.016, COLOR_AMBER_LED);
      }

      // Mod 8: comboLevel (1..6) & FEVER (Roof Strobe + 5-Seg Gauge + Additive Halo)
      if (machine.comboLevel >= 1) {
        // 8a Roof Strobe (+0.16, 1.48..1.61, -0.205)
        pushCyl(SCRATCH_CAB_MATRIX, 0.16, 1.495, -0.205, 0.038, 0.03, COLOR_DARK_STEEL);
        if (strobeDomeRef.current && strobeCount < safeCap) {
          SCRATCH_OBJ.position.set(0.16, 1.546, -0.205);
          SCRATCH_OBJ.rotation.set(0, 0, 0);
          SCRATCH_OBJ.scale.setScalar(1);
          SCRATCH_OBJ.updateMatrix();
          SCRATCH_LOCAL_MATRIX.multiplyMatrices(SCRATCH_CAB_MATRIX, SCRATCH_OBJ.matrix);
          strobeDomeRef.current.setMatrixAt(strobeCount, SCRATCH_LOCAL_MATRIX);

          const prevStrobe = strobeAnimSlotsRef.current[strobeCount];
          const initAngle = prevStrobe ? prevStrobe.angle : machine.id * 0.9;
          const reflectorIdx = pushUnlitBox(
            SCRATCH_CAB_MATRIX,
            0.16,
            1.542,
            -0.205,
            0.032,
            0.044,
            0.01,
            COLOR_REFLECTOR,
          );
          strobeSlots.push({
            instanceIdx: strobeCount,
            unlitReflectorIdx: reflectorIdx,
            slot,
            isFever: machine.feverRemainingMs > 0,
            angle: initAngle,
          });
          strobeCount += 1;
        }

        // 8b 5-Segment FEVER Gauge on faceplate left (-0.208, -0.022, +0.007)
        pushBox(
          SCRATCH_FACE_MATRIX,
          -0.208,
          FACEPLATE_ROULETTE_CENTER_LOCAL.y,
          0.005,
          0.024,
          0.114,
          0.008,
          COLOR_DARK_STEEL,
        );
        const litSegments =
          machine.feverRemainingMs > 0
            ? 5
            : Math.min(5, Math.ceil(machine.feverGauge / 20));
        const baseGaugeIdx = unlitCount;
        for (let seg = 0; seg < 5; seg++) {
          const segY = FACEPLATE_ROULETTE_CENTER_LOCAL.y - 0.042 + seg * 0.021;
          const isLit = seg < litSegments;
          pushUnlitBox(
            SCRATCH_FACE_MATRIX,
            -0.208,
            segY,
            0.009,
            0.017,
            0.015,
            0.006,
            isLit ? COLOR_FEVER_ON : COLOR_FEVER_OFF,
          );
        }
        gaugeSlots.push({ machineId: machine.id, baseUnlitIdx: baseGaugeIdx });
      }

      // 8c Additive FEVER Aura (NO pointLight/spotLight!)
      if (machine.feverRemainingMs > 0 && feverHaloRef.current && haloCount < safeCap) {
        SCRATCH_OBJ.position.set(0, 0.02, -0.008);
        SCRATCH_OBJ.rotation.set(0, 0, 0);
        SCRATCH_OBJ.scale.setScalar(1);
        SCRATCH_OBJ.updateMatrix();
        SCRATCH_LOCAL_MATRIX.multiplyMatrices(SCRATCH_FACE_MATRIX, SCRATCH_OBJ.matrix);
        feverHaloRef.current.setMatrixAt(haloCount, SCRATCH_LOCAL_MATRIX);
        feverHaloRef.current.setColorAt(haloCount, COLOR_FEVER_ON);
        haloSlots.push({
          instanceIdx: haloCount,
          faceWorldMatrix: SCRATCH_FACE_MATRIX.clone(),
        });
        haloCount += 1;
      }
    }

    autoAnimSlotsRef.current = autoSlots;
    radarAnimSlotsRef.current = radarSlots;
    pcbBlinkSlotsRef.current = pcbSlots;
    strobeAnimSlotsRef.current = strobeSlots;
    feverHaloSlotsRef.current = haloSlots;
    feverGaugeSlotsRef.current = gaugeSlots;

    const finalize = (
      mesh: THREE.InstancedMesh | null,
      count: number,
      hasColor: boolean,
    ) => {
      if (!mesh) return;
      mesh.count = count;
      mesh.visible = count > 0;
      if (count > 0) {
        mesh.instanceMatrix.needsUpdate = true;
        if (hasColor && mesh.instanceColor) {
          mesh.instanceColor.needsUpdate = true;
        }
        mesh.computeBoundingSphere();
      }
    };

    finalize(metalBoxRef.current, boxCount, true);
    finalize(metalCylRef.current, cylCount, true);
    finalize(unlitBoxRef.current, unlitCount, true);
    finalize(hopperGlassRef.current, hopperCount, false);
    finalize(rouletteTorusRef.current, torusCount, true);
    finalize(radarDishRef.current, radarCount, false);
    finalize(fiberTubeRef.current, fiberCount, false);
    finalize(strobeDomeRef.current, strobeCount, false);
    finalize(feverHaloRef.current, haloCount, true);
  }, [machines, resources, safeCap, slotOverrides, maxBoxes, maxCyls, maxUnlitBoxes]);

  useFrame((_, rawDelta) => {
    if (!resources) return;
    const dt = Math.min(Math.max(rawDelta, 0), 0.05);
    elapsedRef.current += dt;
    const t = elapsedRef.current;
    const now = typeof performance !== "undefined" ? performance.now() : Date.now();

    // 1. Animate Mod 4 autoLevel striker arms (WITHOUT touching Layer 1!)
    const boxMesh = metalBoxRef.current;
    if (boxMesh && autoAnimSlotsRef.current.length > 0) {
      let boxMoved = false;
      for (let i = 0; i < autoAnimSlotsRef.current.length; i++) {
        const slotAnim = autoAnimSlotsRef.current[i];
        const press = gameAnimationBus.buttonPresses[slotAnim.machineId];
        const elapsedSincePress = press ? now - press.triggeredAtMs : Infinity;
        const isPressing = elapsedSincePress >= 0 && elapsedSincePress < 180;
        const targetX =
          elapsedSincePress >= 0 && elapsedSincePress < 650 && press
            ? HAND_X_MAP[press.hand]
            : 0.215;

        const nextX = THREE.MathUtils.lerp(
          slotAnim.currentArmX,
          targetX,
          Math.min(1, dt * 18),
        );
        const dipOffset = isPressing
          ? -0.045 * Math.sin((elapsedSincePress / 180) * Math.PI)
          : 0;

        if (
          Math.abs(nextX - slotAnim.currentArmX) > 1e-4 ||
          isPressing ||
          dipOffset !== slotAnim.lastDipOffset
        ) {
          slotAnim.currentArmX = nextX;
          slotAnim.lastDipOffset = dipOffset;
          composeCabinetWorldMatrix(slotAnim.slot, SCRATCH_CAB_MATRIX);

          if (slotAnim.carriageBoxIdx >= 0) {
            SCRATCH_OBJ.position.set(nextX, 0.946, 0.265);
            SCRATCH_OBJ.rotation.set(0, 0, 0);
            SCRATCH_OBJ.scale.set(0.028, 0.024, 0.026);
            SCRATCH_OBJ.updateMatrix();
            SCRATCH_LOCAL_MATRIX.multiplyMatrices(SCRATCH_CAB_MATRIX, SCRATCH_OBJ.matrix);
            boxMesh.setMatrixAt(slotAnim.carriageBoxIdx, SCRATCH_LOCAL_MATRIX);
          }
          if (slotAnim.plungerBoxIdx >= 0) {
            SCRATCH_OBJ.position.set(nextX, 0.922 + dipOffset, 0.265);
            SCRATCH_OBJ.rotation.set(0, 0, 0);
            SCRATCH_OBJ.scale.set(0.014, 0.048, 0.014);
            SCRATCH_OBJ.updateMatrix();
            SCRATCH_LOCAL_MATRIX.multiplyMatrices(SCRATCH_CAB_MATRIX, SCRATCH_OBJ.matrix);
            boxMesh.setMatrixAt(slotAnim.plungerBoxIdx, SCRATCH_LOCAL_MATRIX);
          }
          boxMoved = true;
        }
      }
      if (boxMoved) {
        boxMesh.instanceMatrix.needsUpdate = true;
      }
    }

    // 2. Spin Mod 5b radar dishes
    const radarMesh = radarDishRef.current;
    if (radarMesh && radarAnimSlotsRef.current.length > 0) {
      for (let i = 0; i < radarAnimSlotsRef.current.length; i++) {
        const r = radarAnimSlotsRef.current[i];
        r.angle += dt * (1.2 + r.sensorLevel * 0.45);
        composeCabinetWorldMatrix(r.slot, SCRATCH_CAB_MATRIX);
        SCRATCH_OBJ.position.set(-0.15, 1.6, -0.205);
        SCRATCH_OBJ.rotation.set(0, r.angle, 0);
        SCRATCH_OBJ.scale.setScalar(1);
        SCRATCH_OBJ.updateMatrix();
        SCRATCH_LOCAL_MATRIX.multiplyMatrices(SCRATCH_CAB_MATRIX, SCRATCH_OBJ.matrix);
        radarMesh.setMatrixAt(r.instanceIdx, SCRATCH_LOCAL_MATRIX);
      }
      radarMesh.instanceMatrix.needsUpdate = true;
    }

    // 3. Spin Mod 8a strobe reflectors & blink Mod 5a PCB LEDs + FEVER pulsing
    const unlitMesh = unlitBoxRef.current;
    if (unlitMesh && unlitMesh.visible) {
      let unlitMatrixDirty = false;
      let unlitColorDirty = false;

      for (let i = 0; i < strobeAnimSlotsRef.current.length; i++) {
        const st = strobeAnimSlotsRef.current[i];
        st.angle += dt * (st.isFever ? 14 : 2.5);
        if (st.unlitReflectorIdx >= 0) {
          composeCabinetWorldMatrix(st.slot, SCRATCH_CAB_MATRIX);
          SCRATCH_OBJ.position.set(0.16, 1.542, -0.205);
          SCRATCH_OBJ.rotation.set(0, st.angle, 0);
          SCRATCH_OBJ.scale.set(0.032, 0.044, 0.01);
          SCRATCH_OBJ.updateMatrix();
          SCRATCH_LOCAL_MATRIX.multiplyMatrices(SCRATCH_CAB_MATRIX, SCRATCH_OBJ.matrix);
          unlitMesh.setMatrixAt(st.unlitReflectorIdx, SCRATCH_LOCAL_MATRIX);
          unlitMatrixDirty = true;
        }
      }

      const blinkOn = Math.sin(t * 7.5) > 0;
      for (let i = 0; i < pcbBlinkSlotsRef.current.length; i++) {
        const pcb = pcbBlinkSlotsRef.current[i];
        if (pcb.unlitIdx < 0) continue;
        const on = Math.sin(t * 6.5 + pcb.phaseOffset) > 0;
        if (on) {
          unlitMesh.setColorAt(
            pcb.unlitIdx,
            pcb.autoSensorSync ? COLOR_CYAN : COLOR_EMERALD,
          );
        } else {
          unlitMesh.setColorAt(pcb.unlitIdx, COLOR_FEVER_OFF);
        }
        unlitColorDirty = true;
      }

      if (feverGaugeSlotsRef.current.length > 0 && machines.length > 0) {
        for (let i = 0; i < feverGaugeSlotsRef.current.length; i++) {
          const g = feverGaugeSlotsRef.current[i];
          const m = machines.find((item) => item.id === g.machineId);
          if (!m || m.feverRemainingMs <= 0) continue;
          const hot = blinkOn ? COLOR_FEVER_HOT : COLOR_FEVER_ON;
          for (let s = 0; s < 5; s++) {
            unlitMesh.setColorAt(g.baseUnlitIdx + s, hot);
          }
          unlitColorDirty = true;
        }
      }

      if (unlitMatrixDirty) unlitMesh.instanceMatrix.needsUpdate = true;
      if (unlitColorDirty && unlitMesh.instanceColor) {
        unlitMesh.instanceColor.needsUpdate = true;
      }
    }

    // 4. Pulse FEVER additive halo
    const haloMesh = feverHaloRef.current;
    if (haloMesh && feverHaloSlotsRef.current.length > 0) {
      const pulseScale = 0.96 + 0.1 * Math.sin(t * 10);
      for (let i = 0; i < feverHaloSlotsRef.current.length; i++) {
        const h = feverHaloSlotsRef.current[i];
        SCRATCH_OBJ.position.set(0, 0.02, -0.008);
        SCRATCH_OBJ.rotation.set(0, 0, 0);
        SCRATCH_OBJ.scale.setScalar(pulseScale);
        SCRATCH_OBJ.updateMatrix();
        SCRATCH_LOCAL_MATRIX.multiplyMatrices(h.faceWorldMatrix, SCRATCH_OBJ.matrix);
        haloMesh.setMatrixAt(h.instanceIdx, SCRATCH_LOCAL_MATRIX);
      }
      haloMesh.instanceMatrix.needsUpdate = true;
    }
  });

  if (!resources) return null;

  return (
    <group name="cabinet-mods-bank">
      {/* 1. Metallic/dielectric boxes pool (coinTier, PCB, heatsink, gantry, arm, brackets) */}
      <instancedMesh
        ref={metalBoxRef}
        args={[undefined, undefined, maxBoxes]}
        castShadow={false}
        receiveShadow={false}
        frustumCulled={false}
      >
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial color="#ffffff" roughness={0.35} metalness={0.72} />
      </instancedMesh>

      {/* 2. Metallic cylinders pool (coin stack, brass caps, coils, studs, masts, strobe base) */}
      <instancedMesh
        ref={metalCylRef}
        args={[undefined, undefined, maxCyls]}
        castShadow={false}
        receiveShadow={false}
        frustumCulled={false}
      >
        <cylinderGeometry args={[1, 1, 1, 12]} />
        <meshStandardMaterial color="#ffffff" roughness={0.28} metalness={0.85} />
      </instancedMesh>

      {/* 3. Unlit LEDs, FEVER gauge segments & strobe reflectors */}
      <instancedMesh
        ref={unlitBoxRef}
        args={[undefined, undefined, maxUnlitBoxes]}
        castShadow={false}
        receiveShadow={false}
        frustumCulled={false}
      >
        <boxGeometry args={[1, 1, 1]} />
        <meshBasicMaterial color="#ffffff" toneMapped={false} />
      </instancedMesh>

      {/* 4. Mod 2 betCountLevel acrylic hopper tubes (single-pass opacity glass) */}
      <instancedMesh
        ref={hopperGlassRef}
        args={[undefined, undefined, safeCap]}
        castShadow={false}
        receiveShadow={false}
        frustumCulled={false}
      >
        <cylinderGeometry args={[0.034, 0.034, 0.4, 14]} />
        <meshStandardMaterial
          color="#e0f2fe"
          roughness={0.14}
          metalness={0.12}
          transparent
          opacity={0.34}
          depthWrite={false}
          side={THREE.FrontSide}
        />
      </instancedMesh>

      {/* 5. Mod 3 rouletteLevel glowing bezel torus */}
      <instancedMesh
        ref={rouletteTorusRef}
        args={[undefined, undefined, safeCap]}
        castShadow={false}
        receiveShadow={false}
        frustumCulled={false}
      >
        <torusGeometry args={[0.154, 0.0055, 6, 28]} />
        <meshBasicMaterial color="#ffffff" toneMapped={false} />
      </instancedMesh>

      {/* 6. Mod 5b sensorLevel spinning parabolic radar dish */}
      <instancedMesh
        ref={radarDishRef}
        args={[resources.radarDishGeo, undefined, safeCap]}
        castShadow={false}
        receiveShadow={false}
        frustumCulled={false}
      >
        <meshStandardMaterial
          color="#cbd5e1"
          roughness={0.3}
          metalness={0.78}
          side={THREE.DoubleSide}
        />
      </instancedMesh>

      {/* 7. Mod 6 autoSensorSync glowing cyan fiber conduit */}
      <instancedMesh
        ref={fiberTubeRef}
        args={[resources.fiberTubeGeo, undefined, safeCap]}
        castShadow={false}
        receiveShadow={false}
        frustumCulled={false}
      >
        <meshBasicMaterial color="#22d3ee" toneMapped={false} />
      </instancedMesh>

      {/* 8. Mod 8a comboLevel amber strobe dome */}
      <instancedMesh
        ref={strobeDomeRef}
        args={[undefined, undefined, safeCap]}
        castShadow={false}
        receiveShadow={false}
        frustumCulled={false}
      >
        <cylinderGeometry args={[0.029, 0.034, 0.072, 12]} />
        <meshStandardMaterial
          color="#f59e0b"
          emissive="#d97706"
          emissiveIntensity={0.75}
          roughness={0.22}
          metalness={0.12}
          transparent
          opacity={0.72}
          depthWrite={false}
          side={THREE.FrontSide}
        />
      </instancedMesh>

      {/* 9. Mod 8c Additive FEVER halo aura (ZERO pointLight/spotLight) */}
      <instancedMesh
        ref={feverHaloRef}
        args={[undefined, undefined, safeCap]}
        castShadow={false}
        receiveShadow={false}
        frustumCulled={false}
      >
        <planeGeometry args={[0.82, 0.82]} />
        <meshBasicMaterial
          color="#ffffff"
          map={resources.feverHaloTex}
          transparent
          opacity={0.55}
          blending={THREE.AdditiveBlending}
          depthWrite={false}
          fog={false}
          toneMapped={false}
          side={THREE.FrontSide}
        />
      </instancedMesh>

      {/* 10. Mod 5c Brow Hint LCD Atlas mesh (1 call, 1 512x640 texture across all 10 cabinets) */}
      <mesh
        geometry={resources.hintLcdGeo}
        material={resources.hintLcdMaterial}
        castShadow={false}
        receiveShadow={false}
        frustumCulled={false}
      />
    </group>
  );
}

export interface CabinetMods3DProps {
  machine: MachineState;
  slotOverride?: SlotTransform;
}

export function CabinetMods3D({ machine, slotOverride }: CabinetMods3DProps) {
  const machines = useMemo(() => [machine], [machine]);
  const slotOverrides = useMemo(
    () => (slotOverride ? { [machine.id]: slotOverride } : undefined),
    [machine.id, slotOverride],
  );
  return (
    <CabinetModsBank3D
      machines={machines}
      slotOverrides={slotOverrides}
      capacity={1}
    />
  );
}
