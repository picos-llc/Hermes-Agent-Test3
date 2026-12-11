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

// 外周ルーレット8マスの倍率テーブル（Lv0〜Lv10）
// 12時(idx=0)から時計回りに配置し、一番下(idx=4)に最大倍率を置いて大小を散らす
// Lv0は期待値ややマイナス（貧乏時は容赦なく渋く、床の1円拾いが必要になる）
export const ROULETTE_TABLES: readonly (readonly number[])[] = [
  [1, 2, 0, 3, 4, 1, 2, 2], // Lv0: avg 1.875x (期待値マイナス)
  [1, 3, 2, 4, 5, 1, 2, 2], // Lv1: avg 2.5x (プラス転換)
  [1, 4, 2, 5, 6, 2, 3, 3], // Lv2: avg 3.25x
  [2, 5, 3, 6, 8, 2, 4, 3], // Lv3: avg 4.125x
  [2, 6, 3, 8, 10, 3, 5, 4], // Lv4: avg 5.125x
  [3, 7, 4, 10, 14, 4, 8, 5], // Lv5: avg 6.875x
  [4, 9, 5, 14, 18, 5, 10, 6], // Lv6: avg 8.875x
  [5, 11, 7, 16, 22, 6, 14, 9], // Lv7: avg 11.25x
  [6, 14, 9, 20, 28, 8, 16, 11], // Lv8: avg 14.0x
  [8, 18, 11, 25, 34, 10, 20, 14], // Lv9: avg 17.5x
  [10, 22, 14, 32, 44, 12, 26, 16], // Lv10: avg 22.0x
];

export const ROULETTE_COSTS = [
  0, 25, 180, 1_200, 9_000, 75_000, 600_000, 4_500_000, 30_000_000,
  180_000_000, 1_000_000_000,
] as const;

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
export const FEVER_WIN_MULTIPLIER = 2;

// ラッキーイベント（ゴールデンメダル）設定
export const LUCKY_EVENT_DURATION_MS = 10_000;
export const LUCKY_SPAWN_MIN_MS = 45_000;
export const LUCKY_SPAWN_MAX_MS = 85_000;
export const LUCKY_AUTO_CATCH_COST = 15_000_000; // 中盤で解放できる自動回収魔改造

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
