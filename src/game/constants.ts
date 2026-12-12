import type {
  CabinetSlot,
  Hand,
  ObstacleBox,
  PlayerPose,
  RectZone,
  RouletteSpec,
} from "./types";

export const INITIAL_CASH = 10;
export const INITIAL_DEBT = 10_000_000; // 1,000万円
export const INITIAL_YAKUZA_FUNDS = 10_000_000_000; // 100億円
export const MAX_MACHINES = 10;

export const COIN_TIERS = [
  { value: 1, label: "1円玉", color: "slate", upgradeCost: 0 },
  { value: 5, label: "5円玉", color: "amber", upgradeCost: 120 },
  { value: 10, label: "10円玉", color: "orange", upgradeCost: 1_200 },
  { value: 50, label: "50円玉", color: "zinc", upgradeCost: 25_000 },
  { value: 100, label: "100円玉", color: "sky", upgradeCost: 400_000 },
  { value: 500, label: "500円玉", color: "yellow", upgradeCost: 12_000_000 },
] as const;

export const BET_COUNTS = [1, 2, 3, 5, 10, 20, 30, 50, 100] as const;
export const BET_COUNT_COSTS = [
  0, 80, 500, 3_500, 25_000, 200_000, 1_500_000, 10_000_000, 60_000_000,
] as const;

// 実機外周12マス倍率（12時位置 idx=0 から時計回りに固定表示）
export const ROULETTE_WEDGES = [50, 1, 2, 7, 4, 2, 16, 1, 2, 7, 4, 2] as const;

// Lv0〜Lv10：各マス抽選重み（合計1000）＋基礎倍率ブースト
export const ROULETTE_SPECS: readonly RouletteSpec[] = [
  {
    cost: 0,
    weights: [2, 290, 82, 13, 28, 82, 8, 290, 82, 13, 28, 82],
    baseBoost: 1.0,
    label: "Lv0 (純正・期待値マイナス)",
  },
  {
    cost: 25,
    weights: [10, 184, 93, 40, 68, 93, 34, 184, 93, 40, 68, 93],
    baseBoost: 1.0,
    label: "Lv1 (確率チューン)",
  },
  {
    cost: 180,
    weights: [30, 120, 85, 65, 90, 85, 80, 120, 85, 65, 90, 85],
    baseBoost: 1.0,
    label: "Lv2 (中倍率強化)",
  },
  {
    cost: 1_200,
    weights: [55, 75, 70, 90, 105, 70, 125, 75, 70, 90, 105, 70],
    baseBoost: 1.05,
    label: "Lv3 (×1.05 ブースト)",
  },
  {
    cost: 9_000,
    weights: [80, 50, 58, 104, 105, 58, 170, 50, 58, 104, 105, 58],
    baseBoost: 1.15,
    label: "Lv4 (×1.15 ブースト)",
  },
  {
    cost: 75_000,
    weights: [120, 35, 48, 109, 100, 48, 200, 35, 48, 109, 100, 48],
    baseBoost: 1.25,
    label: "Lv5 (×1.25 ブースト)",
  },
  {
    cost: 600_000,
    weights: [150, 25, 38, 114, 95, 38, 230, 25, 38, 114, 95, 38],
    baseBoost: 1.4,
    label: "Lv6 (×1.40 ブースト)",
  },
  {
    cost: 4_500_000,
    weights: [180, 20, 30, 120, 85, 30, 250, 20, 30, 120, 85, 30],
    baseBoost: 1.6,
    label: "Lv7 (×1.60 ブースト)",
  },
  {
    cost: 30_000_000,
    weights: [220, 15, 23, 119, 75, 23, 270, 15, 23, 119, 75, 23],
    baseBoost: 1.85,
    label: "Lv8 (×1.85 ブースト)",
  },
  {
    cost: 180_000_000,
    weights: [260, 10, 18, 119, 65, 18, 280, 10, 18, 119, 65, 18],
    baseBoost: 2.15,
    label: "Lv9 (×2.15 ブースト)",
  },
  {
    cost: 1_000_000_000,
    weights: [300, 8, 14, 109, 55, 14, 300, 8, 14, 109, 55, 14],
    baseBoost: 2.5,
    label: "Lv10 (極・×2.50 ブースト)",
  },
];

export const ROULETTE_COSTS = ROULETTE_SPECS.map((spec) => spec.cost ?? 0);

// オート連打間隔（ms）。Lv0は手動のみ
export const AUTO_INTERVALS_MS: readonly (number | null)[] = [
  null,
  4000,
  2800,
  2000,
  1400,
  1000,
  700,
  500,
  380,
];

export const AUTO_COSTS = [
  0, 150, 1_200, 8_000, 60_000, 450_000, 3_500_000, 20_000_000, 120_000_000,
] as const;

// 連勝コンボ＆FEVERチップ（Lv0〜Lv6）
export const COMBO_COSTS = [
  0, 500, 5_000, 50_000, 600_000, 8_000_000, 100_000_000,
] as const;

// 基盤解析センサー（CPUの次手予測、Lv0〜Lv4）
export const SENSOR_COSTS = [0, 150, 3_000, 60_000, 1_500_000] as const;
export const AUTO_SENSOR_SYNC_COST = 30_000_000;
export const ROULETTE_SKIP_COST = 50_000;
export const SENSOR_SPECS = [
  { accuracy: 0, mode: null, label: "未搭載" },
  { accuracy: 65, mode: "exclude", label: "消去法 (65%)" },
  { accuracy: 80, mode: "predict", label: "予測 (80%)" },
  { accuracy: 92, mode: "predict", label: "先読み (92%)" },
  { accuracy: 100, mode: "predict", label: "完全先読み (100%)" },
] as const;

export const FEVER_DURATION_MS = 10_000;
export const ALL_FEVER_DURATION_MS = 15_000;
export const FEVER_WIN_MULTIPLIER = 2;

// ラッキーイベント（ゴールデンメダル）設定
export const LUCKY_EVENT_DURATION_MS = 10_000;
export const LUCKY_INITIAL_SPAWN_MS = 40_000;
export const LUCKY_SPAWN_MIN_MS = 45_000;
export const LUCKY_SPAWN_MAX_MS = 85_000;
export const LUCKY_AUTO_CATCH_COST = 15_000_000;
export const LUCKY_AUTO_CATCH_DELAY_MS = 900;

// 新台（2〜10台目）購入コスト
export const MACHINE_PURCHASE_COSTS = [
  0, // 1台目（初期所持）
  5_000, // 2台目
  80_000, // 3台目
  1_000_000, // 4台目
  10_000_000, // 5台目
  50_000_000, // 6台目
  130_000_000, // 7台目
  300_000_000, // 8台目
  650_000_000, // 9台目
  1_200_000_000, // 10台目
] as const;

// 取り立て（バースト）段階：累計返済額に応じてライン・徴収額が上昇
export const COLLECTION_STAGES = [
  { maxRepaid: 500_000, threshold: 100_000, collect: 100_000 },
  { maxRepaid: 2_000_000, threshold: 300_000, collect: 250_000 },
  { maxRepaid: 5_000_000, threshold: 800_000, collect: 650_000 },
  { maxRepaid: Infinity, threshold: 2_000_000, collect: 1_500_000 },
] as const;

// 3D空間レイアウト定数（src/scene/layout.ts と共通利用・Three.js非依存）
export const ROOM_DIMENSIONS = {
  width: 16,
  depth: 12,
  height: 4,
} as const;

export const DEFAULT_PLAYER_POSE: PlayerPose = {
  x: 0,
  y: 1.52,
  z: 5.2,
  yaw: 0,
  pitch: -0.06,
};

export const ROOM_WALK_BOUNDS = {
  minX: -7.45,
  maxX: 7.45,
  minZ: -5.45,
  maxZ: 5.45,
  eyeHeight: 1.52,
  minPitch: -1.45,
  maxPitch: 1.45,
  playerRadius: 0.36,
} as const;

export const PILLAR_OBSTACLE_BOXES: readonly ObstacleBox[] = [
  { minX: -5.1, maxX: -4.5, minZ: 2.3, maxZ: 2.9 },
  { minX: 4.5, maxX: 5.1, minZ: 2.3, maxZ: 2.9 },
  { minX: -5.1, maxX: -4.5, minZ: -3.5, maxZ: -2.9 },
  { minX: 4.5, maxX: 5.1, minZ: -3.5, maxZ: -2.9 },
];

export const TERMINAL_OBSTACLE_BOX: ObstacleBox = {
  minX: 1.55,
  maxX: 2.7,
  minZ: 2.25,
  maxZ: 3.3,
};

const AISLE_Z_POSITIONS = [1.2, -0.05, -1.3, -2.55, -3.8] as const;

export const CABINET_SLOTS: readonly CabinetSlot[] = [
  ...AISLE_Z_POSITIONS.map((z, index) => ({
    id: index + 1,
    x: -2.35,
    y: 0,
    z,
    rotY: Math.PI / 2,
    halfX: 0.36,
    halfZ: 0.36,
  })),
  ...AISLE_Z_POSITIONS.map((z, index) => ({
    id: index + 6,
    x: 2.35,
    y: 0,
    z,
    rotY: -Math.PI / 2,
    halfX: 0.36,
    halfZ: 0.36,
  })),
];

export const TERMINAL_POSE = {
  x: 2.1,
  y: 0,
  z: 2.75,
  rotY: -2.04,
  interactY: 1.18,
} as const;

export const BOSS_MONITOR_POSE = {
  x: 0,
  y: 2.35,
  z: -5.82,
} as const;

export const TURRET_POSE = {
  x: 0,
  y: 3.72,
  z: -1.0,
} as const;

export const CABINET_BUTTON_LOCAL_OFFSETS: Record<
  Hand,
  { lx: number; ly: number; lz: number }
> = {
  rock: { lx: -0.04, ly: 0.855, lz: 0.265 },
  scissors: { lx: 0.07, ly: 0.855, lz: 0.265 },
  paper: { lx: 0.18, ly: 0.855, lz: 0.265 },
};

// 筐体・端末・柱・壁から十分離れた6つの床小銭出現ゾーン
export const FLOOR_COIN_SPAWN_ZONES: readonly RectZone[] = [
  { name: "center_aisle", minX: -1.55, maxX: 1.55, minZ: -4.3, maxZ: 1.9 },
  { name: "front_lobby", minX: -3.9, maxX: 1.15, minZ: 1.95, maxZ: 4.7 },
  { name: "south_east_lobby", minX: 1.15, maxX: 4.1, minZ: 3.7, maxZ: 4.9 },
  { name: "north_gallery", minX: -3.9, maxX: 3.9, minZ: -5.25, maxZ: -4.4 },
  { name: "west_outer_aisle", minX: -4.05, maxX: -3.0, minZ: -4.3, maxZ: 1.9 },
  { name: "east_outer_aisle", minX: 3.1, maxX: 4.05, minZ: -4.3, maxZ: 3.6 },
];

export const MAX_FLOOR_COINS = 12;
export const INITIAL_FLOOR_COINS = 8;
export const FLOOR_COIN_SPAWN_INTERVAL_MS = 2_500;
export const EMERGENCY_FLOOR_COIN_INTERVAL_MS = 1_000;
export const FLOOR_COIN_MIN_SEPARATION = 0.65;
export const FLOOR_COIN_MAGNET_RADIUS = 1.05;
export const RAYCAST_PICKUP_RANGE = 3.2;
export const RAYCAST_MEDAL_RANGE = 18.0;
export const AUDIO_PROXIMITY_MAX_METERS = 3.5;
