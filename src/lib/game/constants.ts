export const INITIAL_CASH = 10;
export const INITIAL_DEBT = 10_000_000; // 1,000万円
export const INITIAL_YAKUZA_FUNDS = 10_000_000_000; // 100億円
export const MAX_MACHINES = 10;

export const COIN_TIERS = [
  { value: 1, label: "1円玉", color: "slate", upgradeCost: 0 },
  { value: 5, label: "5円玉", color: "amber", upgradeCost: 80 },
  { value: 10, label: "10円玉", color: "orange", upgradeCost: 600 },
  { value: 50, label: "50円玉", color: "zinc", upgradeCost: 8_000 },
  { value: 100, label: "100円玉", color: "sky", upgradeCost: 90_000 },
  { value: 500, label: "500円玉", color: "yellow", upgradeCost: 1_800_000 },
] as const;

export const BET_COUNTS = [1, 2, 3, 5, 10, 20, 30, 50, 100] as const;
export const BET_COUNT_COSTS = [
  0, 50, 250, 1_500, 9_000, 60_000, 400_000, 2_500_000, 15_000_000,
] as const;

// 外周ルーレット8マスの倍率テーブル（Lv0〜Lv10）
// 12時(idx=0)から時計回りに配置し、一番下(idx=4)に最大倍率を置いて大小を散らす
// Lv0は期待値ややマイナス（貧乏時は容赦なく渋く、床の1円拾いが必要になる）
export const ROULETTE_TABLES: readonly (readonly number[])[] = [
  [1, 2, 0, 3, 4, 1, 2, 2], // Lv0: avg 1.875x (期待値マイナス)
  [1, 3, 2, 4, 5, 1, 2, 2], // Lv1: avg 2.5x (プラス転換)
  [1, 4, 2, 5, 6, 2, 3, 3], // Lv2: avg 3.25x
  [2, 5, 3, 6, 8, 2, 4, 3], // Lv3: avg 4.125x
  [2, 6, 3, 8, 12, 3, 5, 4], // Lv4: avg 5.375x
  [3, 8, 5, 12, 16, 4, 10, 6], // Lv5: avg 8.0x
  [4, 10, 6, 18, 25, 5, 14, 8], // Lv6: avg 11.25x
  [5, 15, 8, 25, 35, 6, 20, 12], // Lv7: avg 15.75x
  [6, 18, 10, 28, 36, 8, 22, 14], // Lv8: avg 17.75x
  [8, 22, 14, 36, 48, 10, 28, 18], // Lv9: avg 23.0x
  [10, 30, 18, 48, 64, 14, 38, 24], // Lv10: avg 30.75x
];

export const ROULETTE_COSTS = [
  0, 20, 120, 750, 4_500, 30_000, 200_000, 1_200_000, 7_500_000, 40_000_000,
  200_000_000,
] as const;

// オート連打間隔（ms）。Lv0は手動のみ
export const AUTO_INTERVALS_MS: readonly (number | null)[] = [
  null,
  3500,
  2400,
  1600,
  1100,
  750,
  520,
  360,
  250,
];

export const AUTO_COSTS = [
  0, 100, 600, 3_500, 20_000, 120_000, 750_000, 4_500_000, 25_000_000,
] as const;

// 連勝コンボ＆FEVERチップ（Lv0〜Lv6）
export const COMBO_COSTS = [
  0, 300, 2_500, 25_000, 250_000, 2_500_000, 25_000_000,
] as const;

// 基盤解析センサー（CPUの次手予測、Lv0〜Lv4）
export const SENSOR_COSTS = [0, 100, 1_500, 25_000, 400_000] as const;
export const AUTO_SENSOR_SYNC_COST = 5_000_000;
export const ROULETTE_SKIP_COST = 15_000;
export const SENSOR_SPECS = [
  { accuracy: 0, mode: null, label: "未搭載" },
  { accuracy: 65, mode: "exclude", label: "消去法 (65%)" },
  { accuracy: 80, mode: "predict", label: "予測 (80%)" },
  { accuracy: 92, mode: "predict", label: "先読み (92%)" },
  { accuracy: 100, mode: "predict", label: "完全先読み (100%)" },
] as const;

export const FEVER_DURATION_MS = 10_000;
export const FEVER_WIN_MULTIPLIER = 2;

// ラッキーイベント（ゴールデンメダル）設定
export const LUCKY_EVENT_DURATION_MS = 10_000;
export const LUCKY_SPAWN_MIN_MS = 45_000;
export const LUCKY_SPAWN_MAX_MS = 85_000;
export const LUCKY_AUTO_CATCH_COST = 2_000_000; // 中盤で解放できる自動回収魔改造

// 新台（2〜10台目）購入コスト
export const MACHINE_PURCHASE_COSTS = [
  0, // 1台目（初期所持）
  3_000, // 2台目
  40_000, // 3台目
  400_000, // 4台目
  3_500_000, // 5台目
  25_000_000, // 6台目
  150_000_000, // 7台目
  700_000_000, // 8台目
  2_500_000_000, // 9台目
  8_000_000_000, // 10台目
] as const;

// 取り立て（バースト）段階：累計返済額に応じてライン・徴収額が上昇
export const COLLECTION_STAGES = [
  { maxRepaid: 500_000, threshold: 100_000, collect: 100_000 },
  { maxRepaid: 2_000_000, threshold: 300_000, collect: 250_000 },
  { maxRepaid: 5_000_000, threshold: 800_000, collect: 650_000 },
  { maxRepaid: Infinity, threshold: 2_000_000, collect: 1_500_000 },
] as const;
