import { retroAudio } from "./audio";
import {
  ALL_FEVER_DURATION_MS,
  AUTO_COSTS,
  AUTO_INTERVALS_MS,
  BET_COUNT_COSTS,
  COIN_TIERS,
  COMBO_COSTS,
  FLOOR_COIN_SPAWN_INTERVAL_MS,
  LUCKY_AUTO_CATCH_DELAY_MS,
  LUCKY_EVENT_DURATION_MS,
  LUCKY_INITIAL_SPAWN_MS,
  LUCKY_SPAWN_MAX_MS,
  MAX_FLOOR_COINS,
  MAX_MACHINES,
  ROOM_WALK_BOUNDS,
  ROULETTE_SPECS,
  ROULETTE_WEDGES,
  SENSOR_COSTS,
} from "./constants";
import {
  buildSensorHint,
  clampPlayerPose,
  createInitialGameState,
  createMachine,
} from "./engine";
import type {
  FloorCoin,
  FloorCoinKind,
  GameState,
  Hand,
  LuckyEventState,
  MachineState,
  Outcome,
  PersistedGameStateV1,
  PlayResult,
} from "./types";

export const STORAGE_KEY_3D = "jankenman_yakuza_3d_save_v1";

const VALID_HANDS = new Set<Hand>(["rock", "scissors", "paper"]);
const VALID_OUTCOMES = new Set<Outcome>(["win", "draw", "lose"]);
const VALID_FLOOR_COIN_KINDS = new Set<FloorCoinKind>([
  "yen_1",
  "pile_5",
  "pile_10",
  "emergency_drop",
]);

function normalizeZero(value: number): number {
  return value === 0 ? 0 : value;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  if (!isFiniteNumber(value)) return normalizeZero(fallback);
  return normalizeZero(Math.max(min, Math.min(max, Math.floor(value))));
}

function clampFinite(
  value: unknown,
  min: number,
  max: number,
  fallback: number,
): number {
  if (!isFiniteNumber(value)) return normalizeZero(fallback);
  return normalizeZero(Math.max(min, Math.min(max, value)));
}

export function sanitizeLastResult(raw: unknown): PlayResult | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const candidate = raw as Partial<PlayResult>;

  if (
    !isFiniteNumber(candidate.machineId) ||
    !Number.isInteger(candidate.machineId) ||
    candidate.machineId < 1 ||
    candidate.machineId > MAX_MACHINES ||
    !candidate.playerHand ||
    !VALID_HANDS.has(candidate.playerHand) ||
    !candidate.cpuHand ||
    !VALID_HANDS.has(candidate.cpuHand) ||
    !candidate.outcome ||
    !VALID_OUTCOMES.has(candidate.outcome) ||
    !isFiniteNumber(candidate.bet) ||
    candidate.bet < 1 ||
    !isFiniteNumber(candidate.rouletteIndex) ||
    !Number.isInteger(candidate.rouletteIndex) ||
    candidate.rouletteIndex < -1 ||
    candidate.rouletteIndex >= ROULETTE_WEDGES.length ||
    !isFiniteNumber(candidate.rouletteWedgeValue) ||
    candidate.rouletteWedgeValue < 0 ||
    !isFiniteNumber(candidate.rouletteBaseBoost) ||
    candidate.rouletteBaseBoost < 0 ||
    !isFiniteNumber(candidate.rouletteMultiplier) ||
    candidate.rouletteMultiplier < 0 ||
    !isFiniteNumber(candidate.comboMultiplier) ||
    candidate.comboMultiplier < 0 ||
    !isFiniteNumber(candidate.feverMultiplier) ||
    candidate.feverMultiplier < 1 ||
    !isFiniteNumber(candidate.payout) ||
    candidate.payout < 0 ||
    !isFiniteNumber(candidate.netProfit) ||
    typeof candidate.isAuto !== "boolean" ||
    !isFiniteNumber(candidate.timestamp) ||
    candidate.timestamp < 0
  ) {
    return null;
  }

  if (candidate.outcome === "win" && candidate.rouletteIndex < 0) {
    return null;
  }
  if (candidate.outcome !== "win" && candidate.rouletteIndex !== -1) {
    return null;
  }

  return {
    machineId: normalizeZero(candidate.machineId),
    playerHand: candidate.playerHand,
    cpuHand: candidate.cpuHand,
    outcome: candidate.outcome,
    bet: normalizeZero(candidate.bet),
    rouletteIndex: normalizeZero(candidate.rouletteIndex),
    rouletteWedgeValue: normalizeZero(candidate.rouletteWedgeValue),
    rouletteBaseBoost: normalizeZero(candidate.rouletteBaseBoost),
    rouletteMultiplier: normalizeZero(candidate.rouletteMultiplier),
    comboMultiplier: normalizeZero(candidate.comboMultiplier),
    feverMultiplier: normalizeZero(candidate.feverMultiplier),
    payout: normalizeZero(candidate.payout),
    netProfit: normalizeZero(candidate.netProfit),
    isAuto: candidate.isAuto,
    timestamp: normalizeZero(candidate.timestamp),
  };
}

function sanitizeMachine(raw: Partial<MachineState>, index: number): MachineState {
  const id = index + 1;
  const defaults = createMachine(id);

  const coinTier = clampInt(raw.coinTier, 0, COIN_TIERS.length - 1, 0);
  const betCountLevel = clampInt(
    raw.betCountLevel,
    0,
    BET_COUNT_COSTS.length - 1,
    0,
  );
  const rouletteLevel = clampInt(
    raw.rouletteLevel,
    0,
    ROULETTE_SPECS.length - 1,
    0,
  );
  const autoLevel = clampInt(raw.autoLevel, 0, AUTO_COSTS.length - 1, 0);
  const comboLevel = clampInt(raw.comboLevel, 0, COMBO_COSTS.length - 1, 0);
  const sensorLevel = clampInt(raw.sensorLevel, 0, SENSOR_COSTS.length - 1, 0);

  const autoSensorSync =
    Boolean(raw.autoSensorSync) && autoLevel >= 1 && sensorLevel >= 1;
  const rouletteSkip = Boolean(raw.rouletteSkip);

  const nextCpuHand =
    raw.nextCpuHand && VALID_HANDS.has(raw.nextCpuHand)
      ? raw.nextCpuHand
      : defaults.nextCpuHand;

  const nextHint =
    sensorLevel === 0
      ? null
      : raw.nextHint &&
          (raw.nextHint.mode === "exclude" || raw.nextHint.mode === "predict") &&
          VALID_HANDS.has(raw.nextHint.hand) &&
          typeof raw.nextHint.accuracyPercent === "number" &&
          Number.isFinite(raw.nextHint.accuracyPercent)
        ? {
            mode: raw.nextHint.mode,
            hand: raw.nextHint.hand,
            accuracyPercent: normalizeZero(raw.nextHint.accuracyPercent),
          }
        : buildSensorHint(nextCpuHand, sensorLevel);

  const defaultAutoCooldownMs =
    autoLevel > 0 ? (AUTO_INTERVALS_MS[autoLevel] ?? 0) : 0;

  return {
    id,
    name: typeof raw.name === "string" && raw.name.trim() ? raw.name : `${id}号機`,
    coinTier,
    betCountLevel,
    rouletteLevel,
    autoLevel,
    comboLevel,
    sensorLevel,
    autoSensorSync,
    rouletteSkip,
    winStreak: clampInt(raw.winStreak, 0, 1_000_000, 0),
    feverGauge: clampFinite(raw.feverGauge, 0, 100, 0),
    feverRemainingMs: clampFinite(
      raw.feverRemainingMs,
      0,
      ALL_FEVER_DURATION_MS,
      0,
    ),
    autoCooldownMs: clampFinite(
      raw.autoCooldownMs,
      0,
      60_000,
      defaultAutoCooldownMs,
    ),
    nextCpuHand,
    nextHint,
    totalEarned: clampFinite(raw.totalEarned, 0, Number.MAX_SAFE_INTEGER, 0),
    totalPlays: clampInt(raw.totalPlays, 0, Number.MAX_SAFE_INTEGER, 0),
    lastResult: sanitizeLastResult(raw.lastResult),
  };
}

function sanitizeFloorCoins(raw: unknown): FloorCoin[] {
  if (!Array.isArray(raw)) return [];
  const result: FloorCoin[] = [];
  const usedIds = new Set<number>();

  for (const item of raw) {
    if (result.length >= MAX_FLOOR_COINS) break;
    if (!item || typeof item !== "object") continue;
    const candidate = item as Partial<FloorCoin>;
    if (
      typeof candidate.id !== "number" ||
      !Number.isFinite(candidate.id) ||
      typeof candidate.value !== "number" ||
      !Number.isFinite(candidate.value) ||
      candidate.value <= 0 ||
      typeof candidate.x !== "number" ||
      !Number.isFinite(candidate.x) ||
      typeof candidate.z !== "number" ||
      !Number.isFinite(candidate.z) ||
      !candidate.kind ||
      !VALID_FLOOR_COIN_KINDS.has(candidate.kind)
    ) {
      continue;
    }

    const maxCoinId = Number.MAX_SAFE_INTEGER - MAX_FLOOR_COINS;
    let coinId = clampInt(candidate.id, 1, maxCoinId, 1);
    let guard = 0;
    while (usedIds.has(coinId) && guard < MAX_FLOOR_COINS) {
      coinId = coinId >= Number.MAX_SAFE_INTEGER ? 1 : coinId + 1;
      guard += 1;
    }
    if (usedIds.has(coinId)) {
      continue;
    }
    usedIds.add(coinId);

    result.push({
      id: coinId,
      kind: candidate.kind,
      value: normalizeZero(Math.floor(candidate.value)),
      x: clampFinite(candidate.x, ROOM_WALK_BOUNDS.minX, ROOM_WALK_BOUNDS.maxX, 0),
      z: clampFinite(candidate.z, ROOM_WALK_BOUNDS.minZ, ROOM_WALK_BOUNDS.maxZ, 0),
      yaw: isFiniteNumber(candidate.yaw) ? normalizeZero(candidate.yaw) : 0,
      spawnedAtMs: clampFinite(
        candidate.spawnedAtMs,
        0,
        Number.MAX_SAFE_INTEGER,
        0,
      ),
    });
  }

  return result;
}

function sanitizeLuckyEvent(
  raw: unknown,
  luckyAutoCatchLevel: number,
): LuckyEventState | null {
  if (!raw || typeof raw !== "object") return null;
  const candidate = raw as Partial<LuckyEventState>;
  if (
    candidate.kind !== "jackpot_cash" &&
    candidate.kind !== "all_fever"
  ) {
    return null;
  }
  const remainingMs = clampFinite(
    candidate.remainingMs,
    0,
    LUCKY_EVENT_DURATION_MS,
    0,
  );
  if (remainingMs <= 0 && luckyAutoCatchLevel < 1) {
    return null;
  }

  return {
    id: clampInt(candidate.id, 1, Number.MAX_SAFE_INTEGER, 1),
    kind: candidate.kind,
    orbitCenterX: clampFinite(candidate.orbitCenterX, -4, 4, 0),
    orbitCenterZ: clampFinite(candidate.orbitCenterZ, -4, 4, -0.5),
    orbitHeight: clampFinite(candidate.orbitHeight, 1.8, 3.2, 2.3),
    orbitRadius: clampFinite(candidate.orbitRadius, 1.0, 4.0, 2.2),
    orbitAngle: isFiniteNumber(candidate.orbitAngle)
      ? normalizeZero(candidate.orbitAngle)
      : 0,
    orbitSpeed: clampFinite(candidate.orbitSpeed, 0.2, 3.0, 1.0),
    remainingMs: Math.max(1, remainingMs),
    maxMs: clampFinite(
      candidate.maxMs,
      1000,
      LUCKY_EVENT_DURATION_MS,
      LUCKY_EVENT_DURATION_MS,
    ),
    autoCatchRemainingMs:
      luckyAutoCatchLevel >= 1
        ? clampFinite(
            candidate.autoCatchRemainingMs,
            1,
            LUCKY_AUTO_CATCH_DELAY_MS,
            LUCKY_AUTO_CATCH_DELAY_MS,
          )
        : null,
  };
}

export function saveGameState(state: GameState): void {
  try {
    const payload: PersistedGameStateV1 = {
      saveVersion: 1,
      ...state,
    };
    localStorage.setItem(STORAGE_KEY_3D, JSON.stringify(payload));
  } catch {
    // localStorage quota exceeded or unavailable
  }
}

export function loadGameState(): GameState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_3D);
    if (!raw) {
      const initial = createInitialGameState();
      retroAudio.muted = initial.muted;
      return initial;
    }

    const parsed = JSON.parse(raw) as Partial<PersistedGameStateV1>;
    if (
      !parsed ||
      typeof parsed !== "object" ||
      typeof parsed.cash !== "number" ||
      !Number.isFinite(parsed.cash) ||
      typeof parsed.debt !== "number" ||
      !Number.isFinite(parsed.debt) ||
      typeof parsed.yakuzaFunds !== "number" ||
      !Number.isFinite(parsed.yakuzaFunds) ||
      !Array.isArray(parsed.machines) ||
      parsed.machines.length === 0
    ) {
      const initial = createInitialGameState();
      retroAudio.muted = initial.muted;
      return initial;
    }

    const defaults = createInitialGameState();
    const machines = parsed.machines
      .slice(0, MAX_MACHINES)
      .map((m, i) => sanitizeMachine(m ?? {}, i));

    const cash = clampFinite(parsed.cash, 0, Number.MAX_SAFE_INTEGER, defaults.cash);
    const peakCash = Math.max(
      cash,
      clampFinite(parsed.peakCash, 0, Number.MAX_SAFE_INTEGER, cash),
    );
    const initialDebt = clampFinite(
      parsed.initialDebt,
      1,
      Number.MAX_SAFE_INTEGER,
      defaults.initialDebt,
    );
    const debt = clampFinite(parsed.debt, 0, initialDebt, defaults.debt);
    const initialYakuzaFunds = clampFinite(
      parsed.initialYakuzaFunds,
      1,
      Number.MAX_SAFE_INTEGER,
      defaults.initialYakuzaFunds,
    );
    const yakuzaFunds = clampFinite(
      parsed.yakuzaFunds,
      0,
      Number.MAX_SAFE_INTEGER,
      defaults.yakuzaFunds,
    );
    const luckyAutoCatchLevel = clampInt(parsed.luckyAutoCatchLevel, 0, 1, 0);
    const floorCoins = Array.isArray(parsed.floorCoins)
      ? sanitizeFloorCoins(parsed.floorCoins)
      : defaults.floorCoins;

    const restored: GameState = {
      cash,
      peakCash,
      debt,
      initialDebt,
      yakuzaFunds,
      initialYakuzaFunds,
      totalRepaid: clampFinite(
        parsed.totalRepaid,
        0,
        Number.MAX_SAFE_INTEGER,
        0,
      ),
      totalPickedUpYen: clampFinite(
        parsed.totalPickedUpYen,
        0,
        Number.MAX_SAFE_INTEGER,
        0,
      ),
      collectionCount: clampInt(
        parsed.collectionCount,
        0,
        Number.MAX_SAFE_INTEGER,
        0,
      ),
      machines,
      selectedMachineId: clampInt(
        parsed.selectedMachineId,
        1,
        machines.length,
        1,
      ),
      floorCoins,
      floorCoinSpawnCooldownMs: clampFinite(
        parsed.floorCoinSpawnCooldownMs,
        0,
        FLOOR_COIN_SPAWN_INTERVAL_MS,
        FLOOR_COIN_SPAWN_INTERVAL_MS,
      ),
      luckyEvent: sanitizeLuckyEvent(parsed.luckyEvent, luckyAutoCatchLevel),
      luckySpawnCooldownMs: clampFinite(
        parsed.luckySpawnCooldownMs,
        0,
        LUCKY_SPAWN_MAX_MS,
        LUCKY_INITIAL_SPAWN_MS,
      ),
      luckyAutoCatchLevel,
      luckyEventsClaimed: clampInt(
        parsed.luckyEventsClaimed,
        0,
        Number.MAX_SAFE_INTEGER,
        0,
      ),
      elapsedMs: clampFinite(parsed.elapsedMs, 0, Number.MAX_SAFE_INTEGER, 0),
      storySeen: Boolean(parsed.storySeen),
      debtClearedSeen: Boolean(parsed.debtClearedSeen),
      endingSeen: Boolean(parsed.endingSeen),
      muted: Boolean(parsed.muted),
      playerPose: clampPlayerPose(parsed.playerPose, machines.length),
    };

    retroAudio.muted = restored.muted;
    return restored;
  } catch {
    const initial = createInitialGameState();
    retroAudio.muted = initial.muted;
    return initial;
  }
}

export function clearGameState(): void {
  try {
    localStorage.removeItem(STORAGE_KEY_3D);
  } catch {
    // ignore
  }
}
