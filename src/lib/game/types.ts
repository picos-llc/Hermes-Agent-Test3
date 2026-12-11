export type Hand = "rock" | "scissors" | "paper";

export type Outcome = "win" | "draw" | "lose";

export type UpgradeKind =
  | "coinTier"
  | "betCountLevel"
  | "rouletteLevel"
  | "autoLevel"
  | "comboLevel"
  | "sensorLevel";

export interface SensorHint {
  mode: "exclude" | "predict";
  hand: Hand;
  accuracyPercent: number;
}

export type LuckyRewardKind = "jackpot_cash" | "all_fever";

export interface LuckyEventState {
  id: number;
  kind: LuckyRewardKind;
  xPercent: number;
  yPercent: number;
  remainingMs: number;
  maxMs: number;
}

export interface LuckyClaimResult {
  kind: LuckyRewardKind;
  cashGained: number;
  autoCollected: boolean;
  collection: CollectionEvent | null;
}

export interface PlayResult {
  machineId: number;
  playerHand: Hand;
  cpuHand: Hand;
  outcome: Outcome;
  bet: number;
  rouletteIndex: number;
  rouletteMultiplier: number;
  comboMultiplier: number;
  isFever: boolean;
  payout: number;
  netProfit: number;
  timestamp: number;
}

export interface MachineState {
  id: number;
  name: string;
  coinTier: number;
  betCountLevel: number;
  rouletteLevel: number;
  autoLevel: number;
  comboLevel: number;
  sensorLevel: number;
  autoSensorSync: boolean;
  rouletteSkip: boolean;
  nextCpuHand: Hand;
  nextHint: SensorHint | null;
  winStreak: number;
  feverGauge: number;
  feverRemainingMs: number;
  autoCooldownMs: number;
  lastResult: PlayResult | null;
  totalEarned: number;
  totalPlays: number;
}

export interface CollectionEvent {
  amount: number;
  remainingDebt: number;
  debtCleared: boolean;
  nextThreshold: number | null;
}

export interface GameState {
  cash: number;
  peakCash: number;
  debt: number;
  initialDebt: number;
  yakuzaFunds: number;
  initialYakuzaFunds: number;
  totalRepaid: number;
  totalPickedUpYen: number;
  collectionCount: number;
  machines: MachineState[];
  selectedMachineId: number;
  luckyEvent: LuckyEventState | null;
  luckySpawnCooldownMs: number;
  luckyAutoCatchLevel: number; // 0: 手動のみ, 1: 自動キャッチ解放
  luckyEventsClaimed: number;
  elapsedMs: number;
  storySeen: boolean;
  debtClearedSeen: boolean;
  endingSeen: boolean;
  muted: boolean;
}
