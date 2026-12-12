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

export interface RouletteSpec {
  cost: number | null;
  weights: readonly number[];
  baseBoost: number;
  label: string;
}

export type FloorCoinKind = "yen_1" | "pile_5" | "pile_10" | "emergency_drop";

export interface FloorCoin {
  id: number;
  kind: FloorCoinKind;
  value: number;
  x: number;
  z: number;
  yaw: number;
  spawnedAtMs: number;
}

export type LuckyRewardKind = "jackpot_cash" | "all_fever";

export interface LuckyEventState {
  id: number;
  kind: LuckyRewardKind;
  orbitCenterX: number;
  orbitCenterZ: number;
  orbitHeight: number;
  orbitRadius: number;
  orbitAngle: number;
  orbitSpeed: number;
  remainingMs: number;
  maxMs: number;
  autoCatchRemainingMs: number | null;
}

export interface LuckyClaimResult {
  kind: LuckyRewardKind;
  cashGained: number;
  autoCollected: boolean;
  collection: CollectionEvent | null;
}

export interface PlayerPose {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
}

export interface PlayResult {
  machineId: number;
  playerHand: Hand;
  cpuHand: Hand;
  outcome: Outcome;
  bet: number;
  rouletteIndex: number; // 0..11 on win, -1 on draw/lose
  rouletteWedgeValue: number;
  rouletteBaseBoost: number;
  rouletteMultiplier: number;
  comboMultiplier: number;
  feverMultiplier: number;
  payout: number;
  netProfit: number;
  isAuto: boolean;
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
  winStreak: number;
  feverGauge: number;
  feverRemainingMs: number;
  autoCooldownMs: number;
  nextCpuHand: Hand;
  nextHint: SensorHint | null;
  totalEarned: number;
  totalPlays: number;
  lastResult: PlayResult | null;
}

export interface CollectionEvent {
  amount: number;
  remainingDebt: number;
  debtCleared: boolean;
  nextThreshold: number | null;
}

export interface FloorCoinCollectResult {
  coin: FloorCoin;
  collection: CollectionEvent | null;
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
  floorCoins: FloorCoin[];
  floorCoinSpawnCooldownMs: number;
  luckyEvent: LuckyEventState | null;
  luckySpawnCooldownMs: number;
  luckyAutoCatchLevel: number;
  luckyEventsClaimed: number;
  elapsedMs: number;
  storySeen: boolean;
  debtClearedSeen: boolean;
  endingSeen: boolean;
  muted: boolean;
  playerPose: PlayerPose;
}

export type PersistedGameStateV1 = GameState & {
  saveVersion: 1;
};

export interface RectZone {
  name: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface ObstacleBox {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface CabinetSlot {
  id: number;
  x: number;
  y: number;
  z: number;
  rotY: number;
  halfX: number;
  halfZ: number;
}
