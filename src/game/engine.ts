import {
  ALL_FEVER_DURATION_MS,
  AUTO_COSTS,
  AUTO_INTERVALS_MS,
  AUTO_SENSOR_SYNC_COST,
  BET_COUNTS,
  BET_COUNT_COSTS,
  CABINET_SLOTS,
  COIN_TIERS,
  COLLECTION_STAGES,
  COMBO_COSTS,
  DEFAULT_PLAYER_POSE,
  EMERGENCY_FLOOR_COIN_INTERVAL_MS,
  FEVER_DURATION_MS,
  FEVER_WIN_MULTIPLIER,
  FLOOR_COIN_MIN_SEPARATION,
  FLOOR_COIN_SPAWN_INTERVAL_MS,
  FLOOR_COIN_SPAWN_ZONES,
  INITIAL_CASH,
  INITIAL_DEBT,
  INITIAL_FLOOR_COINS,
  INITIAL_YAKUZA_FUNDS,
  LUCKY_AUTO_CATCH_COST,
  LUCKY_AUTO_CATCH_DELAY_MS,
  LUCKY_EVENT_DURATION_MS,
  LUCKY_INITIAL_SPAWN_MS,
  LUCKY_SPAWN_MAX_MS,
  LUCKY_SPAWN_MIN_MS,
  MACHINE_PURCHASE_COSTS,
  MAX_FLOOR_COINS,
  MAX_MACHINES,
  PILLAR_OBSTACLE_BOXES,
  ROOM_WALK_BOUNDS,
  ROULETTE_SKIP_COST,
  ROULETTE_SPECS,
  ROULETTE_WEDGES,
  SENSOR_COSTS,
  SENSOR_SPECS,
  TERMINAL_OBSTACLE_BOX,
} from "./constants";
import type {
  CollectionEvent,
  FloorCoin,
  FloorCoinCollectResult,
  FloorCoinKind,
  GameState,
  Hand,
  LuckyClaimResult,
  LuckyEventState,
  MachineState,
  ObstacleBox,
  Outcome,
  PlayerPose,
  PlayResult,
  SensorHint,
  UpgradeKind,
} from "./types";

const HANDS: readonly Hand[] = ["rock", "scissors", "paper"];

export function isValidHand(hand: unknown): hand is Hand {
  return hand === "rock" || hand === "scissors" || hand === "paper";
}

const ZONE_AREAS = FLOOR_COIN_SPAWN_ZONES.map(
  (z) => (z.maxX - z.minX) * (z.maxZ - z.minZ),
);
const TOTAL_ZONE_AREA = ZONE_AREAS.reduce((sum, a) => sum + a, 0);

function normalizeZero(value: number): number {
  return value === 0 ? 0 : value;
}

function clampNumber(value: number, min: number, max: number): number {
  if (typeof value !== "number" || Number.isNaN(value)) {
    return normalizeZero(min);
  }
  if (value === -Infinity) return normalizeZero(min);
  if (value === Infinity) return normalizeZero(max);
  return normalizeZero(Math.max(min, Math.min(max, value)));
}

function clampRouletteLevel(level: number): number {
  const maxLevel = ROULETTE_SPECS.length - 1;
  if (typeof level !== "number" || Number.isNaN(level)) return 0;
  if (level === Infinity) return maxLevel;
  if (level === -Infinity) return 0;
  return clampNumber(Math.floor(level), 0, maxLevel);
}

export function buildSensorHint(
  cpuHand: Hand,
  sensorLevel: number,
  rng: () => number = Math.random,
): SensorHint | null {
  const spec = SENSOR_SPECS[sensorLevel];
  if (!spec || spec.mode === null) return null;

  const isAccurate = rng() * 100 < spec.accuracy;
  const others = HANDS.filter((h) => h !== cpuHand);

  if (spec.mode === "exclude") {
    const hintedHand = isAccurate
      ? others[Math.floor(rng() * others.length)]
      : cpuHand;
    return {
      mode: "exclude",
      hand: hintedHand,
      accuracyPercent: spec.accuracy,
    };
  }

  const hintedHand = isAccurate
    ? cpuHand
    : others[Math.floor(rng() * others.length)];
  return {
    mode: "predict",
    hand: hintedHand,
    accuracyPercent: spec.accuracy,
  };
}

export function rollNextCpuState(
  machine: MachineState,
  rng: () => number = Math.random,
): void {
  machine.nextCpuHand = HANDS[Math.floor(rng() * 3)];
  machine.nextHint = buildSensorHint(
    machine.nextCpuHand,
    machine.sensorLevel,
    rng,
  );
}

export function createMachine(
  id: number,
  rng: () => number = Math.random,
): MachineState {
  const nextCpuHand = HANDS[Math.floor(rng() * 3)];
  return {
    id,
    name: `${id}号機`,
    coinTier: 0,
    betCountLevel: 0,
    rouletteLevel: 0,
    autoLevel: 0,
    comboLevel: 0,
    sensorLevel: 0,
    autoSensorSync: false,
    rouletteSkip: false,
    winStreak: 0,
    feverGauge: 0,
    feverRemainingMs: 0,
    autoCooldownMs: 0,
    nextCpuHand,
    nextHint: null,
    totalEarned: 0,
    totalPlays: 0,
    lastResult: null,
  };
}

export function createInitialGameState(
  rng: () => number = Math.random,
): GameState {
  const state: GameState = {
    cash: INITIAL_CASH,
    peakCash: INITIAL_CASH,
    debt: INITIAL_DEBT,
    initialDebt: INITIAL_DEBT,
    yakuzaFunds: INITIAL_YAKUZA_FUNDS,
    initialYakuzaFunds: INITIAL_YAKUZA_FUNDS,
    totalRepaid: 0,
    totalPickedUpYen: 0,
    collectionCount: 0,
    machines: [createMachine(1, rng)],
    selectedMachineId: 1,
    floorCoins: [],
    floorCoinSpawnCooldownMs: FLOOR_COIN_SPAWN_INTERVAL_MS,
    luckyEvent: null,
    luckySpawnCooldownMs: LUCKY_INITIAL_SPAWN_MS,
    luckyAutoCatchLevel: 0,
    luckyEventsClaimed: 0,
    elapsedMs: 0,
    storySeen: false,
    debtClearedSeen: false,
    endingSeen: false,
    muted: false,
    playerPose: { ...DEFAULT_PLAYER_POSE },
  };

  for (let i = 0; i < INITIAL_FLOOR_COINS; i++) {
    spawnFloorCoin(state, rng);
  }

  return state;
}

export function updatePeakCash(state: GameState): void {
  if (state.cash > state.peakCash) {
    state.peakCash = state.cash;
  }
}

export function isUpgradeUnlocked(
  peakCash: number,
  cost: number | null,
  currentLevel: number,
): boolean {
  if (currentLevel > 0) return true;
  if (cost === null) return true;
  return peakCash >= Math.floor(cost * 0.25);
}

export function getMachineBet(machine: MachineState): number {
  const coin = COIN_TIERS[machine.coinTier]?.value ?? 1;
  const count = BET_COUNTS[machine.betCountLevel] ?? 1;
  return coin * count;
}

export function getMinPlayableBet(state: GameState): number {
  if (state.machines.length === 0) return 1;
  return Math.min(...state.machines.map(getMachineBet));
}

export function getRouletteEffectiveMultiplier(
  wedgeValue: number,
  baseBoost: number,
): number {
  return Math.round(wedgeValue * baseBoost * 100) / 100;
}

export function getRouletteEffectiveEV(rouletteLevel: number): number {
  const level = clampRouletteLevel(rouletteLevel);
  const spec = ROULETTE_SPECS[level];
  let weightedSum = 0;
  for (let i = 0; i < ROULETTE_WEDGES.length; i++) {
    const mult = getRouletteEffectiveMultiplier(
      ROULETTE_WEDGES[i],
      spec.baseBoost,
    );
    weightedSum += (spec.weights[i] ?? 0) * mult;
  }
  return weightedSum / 1000;
}

export function pickWeightedRouletteIndex(
  rouletteLevel: number,
  rng: () => number = Math.random,
): number {
  const level = clampRouletteLevel(rouletteLevel);
  const weights = ROULETTE_SPECS[level].weights;
  let r = rng() * 1000;
  for (let i = 0; i < weights.length; i++) {
    r -= weights[i];
    if (r <= 0) return i;
  }
  return weights.length - 1;
}

export function getMachineExpectedWinPayout(machine: MachineState): number {
  const bet = getMachineBet(machine);
  return bet * getRouletteEffectiveEV(machine.rouletteLevel);
}

export function getUpgradeCost(
  machine: MachineState,
  kind: UpgradeKind,
): number | null {
  switch (kind) {
    case "coinTier": {
      const next = machine.coinTier + 1;
      return next >= 0 && next < COIN_TIERS.length
        ? COIN_TIERS[next].upgradeCost
        : null;
    }
    case "betCountLevel": {
      const next = machine.betCountLevel + 1;
      return next >= 0 && next < BET_COUNT_COSTS.length
        ? BET_COUNT_COSTS[next]
        : null;
    }
    case "rouletteLevel": {
      const next = machine.rouletteLevel + 1;
      return next >= 0 && next < ROULETTE_SPECS.length
        ? (ROULETTE_SPECS[next].cost ?? null)
        : null;
    }
    case "autoLevel": {
      const next = machine.autoLevel + 1;
      return next >= 0 && next < AUTO_COSTS.length ? AUTO_COSTS[next] : null;
    }
    case "comboLevel": {
      const next = machine.comboLevel + 1;
      return next >= 0 && next < COMBO_COSTS.length ? COMBO_COSTS[next] : null;
    }
    case "sensorLevel": {
      const next = machine.sensorLevel + 1;
      return next >= 0 && next < SENSOR_COSTS.length
        ? SENSOR_COSTS[next]
        : null;
    }
    default:
      return null;
  }
}

export function getNextMachineCost(state: GameState): number | null {
  const count = state.machines.length;
  if (count >= MAX_MACHINES) return null;
  return MACHINE_PURCHASE_COSTS[count] ?? null;
}

export function getCurrentCollectionRule(state: GameState): {
  threshold: number;
  collect: number;
} | null {
  if (state.debt <= 0) return null;
  const stage =
    COLLECTION_STAGES.find((s) => state.totalRepaid < s.maxRepaid) ??
    COLLECTION_STAGES[COLLECTION_STAGES.length - 1];
  return {
    threshold: stage.threshold,
    collect: Math.min(stage.collect, state.debt),
  };
}

export function judgeHand(player: Hand, cpu: Hand): Outcome {
  if (player === cpu) return "draw";
  if (
    (player === "rock" && cpu === "scissors") ||
    (player === "scissors" && cpu === "paper") ||
    (player === "paper" && cpu === "rock")
  ) {
    return "win";
  }
  return "lose";
}

export function checkAndApplyCollection(
  state: GameState,
): CollectionEvent | null {
  const rule = getCurrentCollectionRule(state);
  if (!rule) return null;
  if (state.cash < rule.threshold) return null;

  const actualCollect = Math.min(rule.collect, state.debt, state.cash);
  if (actualCollect <= 0) return null;

  state.cash -= actualCollect;
  state.debt -= actualCollect;
  state.totalRepaid += actualCollect;
  state.collectionCount += 1;

  const nextRule = getCurrentCollectionRule(state);
  return {
    amount: actualCollect,
    remainingDebt: state.debt,
    debtCleared: state.debt === 0,
    nextThreshold: nextRule ? nextRule.threshold : null,
  };
}

export function pickUpYen(
  state: GameState,
  amount = 1,
): CollectionEvent | null {
  state.cash += amount;
  state.totalPickedUpYen += amount;
  updatePeakCash(state);
  return checkAndApplyCollection(state);
}

function pickSpawnPoint(
  existingCoins: readonly FloorCoin[],
  rng: () => number,
): { x: number; z: number } {
  let bestX = 0;
  let bestZ = 0;
  let bestMinDist = -1;

  for (let attempt = 0; attempt < 12; attempt++) {
    let target = rng() * TOTAL_ZONE_AREA;
    let zone = FLOOR_COIN_SPAWN_ZONES[0];
    for (let i = 0; i < FLOOR_COIN_SPAWN_ZONES.length; i++) {
      target -= ZONE_AREAS[i];
      if (target <= 0) {
        zone = FLOOR_COIN_SPAWN_ZONES[i];
        break;
      }
    }

    const x = zone.minX + rng() * (zone.maxX - zone.minX);
    const z = zone.minZ + rng() * (zone.maxZ - zone.minZ);

    if (existingCoins.length === 0) {
      return { x, z };
    }

    let minDist = Infinity;
    for (const c of existingCoins) {
      const dist = Math.hypot(x - c.x, z - c.z);
      if (dist < minDist) minDist = dist;
    }

    if (minDist >= FLOOR_COIN_MIN_SEPARATION) {
      return { x, z };
    }
    if (minDist > bestMinDist) {
      bestMinDist = minDist;
      bestX = x;
      bestZ = z;
    }
  }

  return { x: bestX, z: bestZ };
}

export function spawnFloorCoin(
  state: GameState,
  rng: () => number = Math.random,
  forceEmergency = false,
): FloorCoin | null {
  if (state.floorCoins.length >= MAX_FLOOR_COINS) {
    return null;
  }

  const minPlayableBet = getMinPlayableBet(state);
  const isEmergency = forceEmergency || state.cash < minPlayableBet;

  let kind: FloorCoinKind;
  let value: number;
  if (isEmergency) {
    kind = "emergency_drop";
    const maxDrop = Math.max(1, Math.ceil(minPlayableBet / 10));
    value = 1;
    for (const tier of COIN_TIERS) {
      if (tier.value <= maxDrop) {
        value = tier.value;
      }
    }
  } else {
    const roll = rng();
    if (roll < 0.85) {
      kind = "yen_1";
      value = 1;
    } else if (roll < 0.97) {
      kind = "pile_5";
      value = 5;
    } else {
      kind = "pile_10";
      value = 10;
    }
  }

  const { x, z } = pickSpawnPoint(state.floorCoins, rng);
  const maxExistingId = state.floorCoins.reduce(
    (maxId, coin) => Math.max(maxId, coin.id),
    0,
  );
  let nextId = Math.max(
    maxExistingId + 1,
    state.floorCoins.length + Math.max(0, Math.floor(state.totalPickedUpYen)) + 1,
  );
  if (
    !Number.isSafeInteger(nextId) ||
    state.floorCoins.some((c) => c.id === nextId)
  ) {
    nextId = 1;
    while (state.floorCoins.some((c) => c.id === nextId)) {
      nextId += 1;
    }
  }

  const coin: FloorCoin = {
    id: nextId,
    kind,
    value,
    x,
    z,
    yaw: rng() * Math.PI * 2,
    spawnedAtMs: state.elapsedMs,
  };
  state.floorCoins.push(coin);
  return coin;
}

export function collectFloorCoin(
  state: GameState,
  coinId: number,
  rng: () => number = Math.random,
): FloorCoinCollectResult | null {
  const idx = state.floorCoins.findIndex((c) => c.id === coinId);
  if (idx === -1) return null;

  const [coin] = state.floorCoins.splice(idx, 1);
  state.cash += coin.value;
  state.totalPickedUpYen += coin.value;
  updatePeakCash(state);
  const collection = checkAndApplyCollection(state);

  // Stage 1 取り立て後など所持金が最小ベット未満かつ床小銭ゼロなら即時救済スポーン
  if (state.cash < getMinPlayableBet(state) && state.floorCoins.length === 0) {
    spawnFloorCoin(state, rng, true);
    spawnFloorCoin(state, rng, true);
    state.floorCoinSpawnCooldownMs = EMERGENCY_FLOOR_COIN_INTERVAL_MS;
  }

  return { coin, collection };
}

export function playMachine(
  state: GameState,
  machineId: number,
  playerHand?: Hand,
  rng: () => number = Math.random,
  isAuto: boolean = playerHand === undefined,
): { result: PlayResult | null; collection: CollectionEvent | null } {
  if (playerHand !== undefined && !isValidHand(playerHand)) {
    return { result: null, collection: null };
  }

  const machine = state.machines.find((m) => m.id === machineId);
  if (!machine) return { result: null, collection: null };

  const bet = getMachineBet(machine);
  if (state.cash < bet) {
    return { result: null, collection: null };
  }

  const alreadyCleared = isGameCleared(state);
  state.cash -= bet;
  machine.totalPlays += 1;

  const chosenHand = playerHand ?? HANDS[Math.floor(rng() * 3)];
  const isFever = machine.feverRemainingMs > 0;

  let cpuHand: Hand;
  if (playerHand !== undefined) {
    // 手動プレイ・AIオート連動ともに事前抽選済み nextCpuHand を使用（センサー予測と整合）
    cpuHand = machine.nextCpuHand;
  } else if (isFever && rng() < 0.45) {
    // オートプレイ（非AI連動）＋FEVER中は勝率アップ補正
    cpuHand =
      chosenHand === "rock"
        ? "scissors"
        : chosenHand === "scissors"
          ? "paper"
          : "rock";
  } else {
    cpuHand = machine.nextCpuHand;
  }

  const outcome = judgeHand(chosenHand, cpuHand);
  const level = clampRouletteLevel(machine.rouletteLevel);
  const spec = ROULETTE_SPECS[level];

  let rouletteIndex = -1;
  let rouletteWedgeValue = 0;
  let rouletteBaseBoost = 0;
  let rouletteMultiplier = 0;
  let comboMultiplier = 1;
  const feverMultiplier = outcome === "win" && isFever ? FEVER_WIN_MULTIPLIER : 1;
  let payout = 0;

  if (outcome === "win") {
    const safeWinStreak = Number.isFinite(machine.winStreak)
      ? Math.max(0, Math.floor(machine.winStreak))
      : 0;
    machine.winStreak = safeWinStreak + 1;
    rouletteIndex = pickWeightedRouletteIndex(level, rng);
    rouletteWedgeValue = ROULETTE_WEDGES[rouletteIndex];
    rouletteBaseBoost = spec.baseBoost;
    rouletteMultiplier = getRouletteEffectiveMultiplier(
      rouletteWedgeValue,
      rouletteBaseBoost,
    );
    const streakSteps = Math.min(machine.winStreak - 1, 10);
    const safeComboLevel = Number.isFinite(machine.comboLevel)
      ? Math.max(0, machine.comboLevel)
      : 0;
    const rawComboMultiplier = 1 + streakSteps * (safeComboLevel * 0.05);
    const multScaled = Math.round(rouletteMultiplier * 100);
    const comboScaled = Math.round(rawComboMultiplier * 100);
    comboMultiplier = comboScaled / 100;

    payout = Math.floor(
      (bet * multScaled * comboScaled * feverMultiplier) / 10_000,
    );
    state.cash += payout;
    state.yakuzaFunds = Math.max(0, state.yakuzaFunds - payout);
    machine.totalEarned += payout;

    if (machine.comboLevel > 0 && !isFever) {
      const safeGauge = Number.isFinite(machine.feverGauge)
        ? Math.max(0, machine.feverGauge)
        : 0;
      machine.feverGauge = Math.min(100, safeGauge + 20);
      if (machine.feverGauge >= 100) {
        machine.feverGauge = 0;
        machine.feverRemainingMs = FEVER_DURATION_MS;
      }
    }
  } else if (outcome === "draw") {
    payout = bet;
    state.cash += bet;
  } else {
    machine.winStreak = 0;
    if (!alreadyCleared) {
      state.yakuzaFunds += bet;
    }
  }

  const result: PlayResult = {
    machineId: machine.id,
    playerHand: chosenHand,
    cpuHand,
    outcome,
    bet,
    rouletteIndex,
    rouletteWedgeValue,
    rouletteBaseBoost,
    rouletteMultiplier,
    comboMultiplier,
    feverMultiplier,
    payout,
    netProfit: payout - bet,
    isAuto,
    timestamp: Date.now(),
  };

  machine.lastResult = result;
  updatePeakCash(state);
  rollNextCpuState(machine, rng);
  const collection = checkAndApplyCollection(state);

  return { result, collection };
}

export function upgradeMachine(
  state: GameState,
  machineId: number,
  kind: UpgradeKind,
  rng: () => number = Math.random,
): boolean {
  const machine = state.machines.find((m) => m.id === machineId);
  if (!machine) return false;

  const cost = getUpgradeCost(machine, kind);
  if (cost === null || !Number.isFinite(cost) || state.cash < cost) {
    return false;
  }

  state.cash -= cost;
  machine[kind] += 1;
  if (kind === "autoLevel" && machine.autoLevel === 1) {
    machine.autoCooldownMs = AUTO_INTERVALS_MS[1] ?? 4000;
  }
  if (kind === "sensorLevel") {
    machine.nextHint = buildSensorHint(
      machine.nextCpuHand,
      machine.sensorLevel,
      rng,
    );
  }
  return true;
}

export function upgradeAutoSensorSync(
  state: GameState,
  machineId: number,
): boolean {
  const machine = state.machines.find((m) => m.id === machineId);
  if (!machine) return false;
  if (machine.autoSensorSync) return false;
  if (machine.autoLevel < 1 || machine.sensorLevel < 1) return false;
  if (state.cash < AUTO_SENSOR_SYNC_COST) return false;

  state.cash -= AUTO_SENSOR_SYNC_COST;
  machine.autoSensorSync = true;
  return true;
}

export function upgradeRouletteSkip(
  state: GameState,
  machineId: number,
): boolean {
  const machine = state.machines.find((m) => m.id === machineId);
  if (!machine) return false;
  if (machine.rouletteSkip) return false;
  if (state.cash < ROULETTE_SKIP_COST) return false;

  state.cash -= ROULETTE_SKIP_COST;
  machine.rouletteSkip = true;
  return true;
}

export function getCounterHand(hand: Hand): Hand {
  if (hand === "rock") return "paper";
  if (hand === "scissors") return "rock";
  return "scissors";
}

export function getSafeHandAgainstExclude(excluded: Hand): Hand {
  if (excluded === "rock") return "scissors";
  if (excluded === "scissors") return "paper";
  return "rock";
}

export function upgradeLuckyAutoCatch(state: GameState): boolean {
  if (state.luckyAutoCatchLevel >= 1) return false;
  if (state.cash < LUCKY_AUTO_CATCH_COST) return false;
  state.cash -= LUCKY_AUTO_CATCH_COST;
  state.luckyAutoCatchLevel = 1;
  if (state.luckyEvent && state.luckyEvent.autoCatchRemainingMs === null) {
    state.luckyEvent.autoCatchRemainingMs = LUCKY_AUTO_CATCH_DELAY_MS;
  }
  return true;
}

export function getLuckyMedalPosition(ev: LuckyEventState): {
  x: number;
  y: number;
  z: number;
} {
  return {
    x: ev.orbitCenterX + Math.cos(ev.orbitAngle) * ev.orbitRadius,
    y: ev.orbitHeight + Math.sin(ev.orbitAngle * 2) * 0.18,
    z: ev.orbitCenterZ + Math.sin(ev.orbitAngle) * ev.orbitRadius,
  };
}

export function spawnLuckyEvent(
  state: GameState,
  rng: () => number = Math.random,
): LuckyEventState {
  const kind = rng() < 0.7 ? "jackpot_cash" : "all_fever";
  const ev: LuckyEventState = {
    id: Math.floor(state.elapsedMs) + Math.floor(rng() * 10_000) + 1,
    kind,
    orbitCenterX: 0,
    orbitCenterZ: -0.5,
    orbitHeight: 2.1 + rng() * 0.55,
    orbitRadius: 1.8 + rng() * 1.2,
    orbitAngle: rng() * Math.PI * 2,
    orbitSpeed: 0.85 + rng() * 0.5,
    remainingMs: LUCKY_EVENT_DURATION_MS,
    maxMs: LUCKY_EVENT_DURATION_MS,
    autoCatchRemainingMs:
      state.luckyAutoCatchLevel >= 1 ? LUCKY_AUTO_CATCH_DELAY_MS : null,
  };
  state.luckyEvent = ev;
  return ev;
}

export function claimLuckyEvent(
  state: GameState,
  autoCollected = false,
  rng: () => number = Math.random,
): LuckyClaimResult | null {
  void rng;
  if (!state.luckyEvent) return null;
  const kind = state.luckyEvent.kind;
  state.luckyEvent = null;
  state.luckyEventsClaimed += 1;

  let cashGained = 0;
  if (kind === "jackpot_cash") {
    const totalExpected = state.machines.reduce(
      (sum, m) => sum + getMachineExpectedWinPayout(m),
      0,
    );
    cashGained = Math.max(50, Math.floor(totalExpected * 15));
    state.cash += cashGained;
    state.yakuzaFunds = Math.max(0, state.yakuzaFunds - cashGained);
  } else {
    for (const m of state.machines) {
      m.feverRemainingMs = Math.max(m.feverRemainingMs, ALL_FEVER_DURATION_MS);
    }
  }

  updatePeakCash(state);
  const collection = checkAndApplyCollection(state);
  return {
    kind,
    cashGained,
    autoCollected,
    collection,
  };
}

export function purchaseNewMachine(
  state: GameState,
  rng: () => number = Math.random,
): MachineState | null {
  const cost = getNextMachineCost(state);
  if (cost === null || state.cash < cost) return null;

  state.cash -= cost;
  const nextId = state.machines.length + 1;
  const newMachine = createMachine(nextId, rng);
  state.machines.push(newMachine);
  state.selectedMachineId = nextId;
  return newMachine;
}

export interface TickGameOptions {
  skipAutoMachineIds?: ReadonlySet<number>;
}

export function tickGame(
  state: GameState,
  deltaMs: number,
  rng: () => number = Math.random,
  options?: TickGameOptions,
): {
  plays: PlayResult[];
  collections: CollectionEvent[];
  luckyClaims: LuckyClaimResult[];
} {
  const plays: PlayResult[] = [];
  const collections: CollectionEvent[] = [];
  const luckyClaims: LuckyClaimResult[] = [];
  const safeDelta = Number.isFinite(deltaMs) ? Math.max(0, deltaMs) : 0;
  if (safeDelta <= 0) {
    return { plays, collections, luckyClaims };
  }

  const cleared = isGameCleared(state);
  if (!cleared) {
    const safeElapsed = Number.isFinite(state.elapsedMs)
      ? Math.max(0, state.elapsedMs)
      : 0;
    state.elapsedMs = normalizeZero(safeElapsed + safeDelta);

    // 床小銭スポーン & 文無し緊急救済ドロップ
    const isBroke = state.cash < getMinPlayableBet(state);
    if (isBroke && state.floorCoins.length === 0) {
      spawnFloorCoin(state, rng, true);
      spawnFloorCoin(state, rng, true);
      state.floorCoinSpawnCooldownMs = EMERGENCY_FLOOR_COIN_INTERVAL_MS;
    }

    const spawnInterval = isBroke
      ? EMERGENCY_FLOOR_COIN_INTERVAL_MS
      : FLOOR_COIN_SPAWN_INTERVAL_MS;

    if (!Number.isFinite(state.floorCoinSpawnCooldownMs)) {
      state.floorCoinSpawnCooldownMs = spawnInterval;
    }

    if (isBroke) {
      state.floorCoinSpawnCooldownMs = normalizeZero(
        Math.min(
          state.floorCoinSpawnCooldownMs,
          EMERGENCY_FLOOR_COIN_INTERVAL_MS,
        ),
      );
    }

    if (state.floorCoins.length < MAX_FLOOR_COINS) {
      state.floorCoinSpawnCooldownMs = normalizeZero(
        state.floorCoinSpawnCooldownMs - safeDelta,
      );
      let floorGuard = 0;
      while (
        state.floorCoinSpawnCooldownMs <= 0 &&
        state.floorCoins.length < MAX_FLOOR_COINS &&
        floorGuard < 5
      ) {
        state.floorCoinSpawnCooldownMs += spawnInterval;
        spawnFloorCoin(state, rng, isBroke);
        floorGuard += 1;
      }
      if (state.floorCoinSpawnCooldownMs < 0) {
        state.floorCoinSpawnCooldownMs = spawnInterval;
      } else {
        state.floorCoinSpawnCooldownMs = normalizeZero(
          state.floorCoinSpawnCooldownMs,
        );
      }
    } else {
      state.floorCoinSpawnCooldownMs = normalizeZero(
        Math.min(state.floorCoinSpawnCooldownMs, spawnInterval),
      );
    }
  }

  // ラッキーイベント（空中ゴールデンメダル & 900ms 天井レーザーロックオン）
  if (state.luckyEvent) {
    const safeOrbitAngle = Number.isFinite(state.luckyEvent.orbitAngle)
      ? state.luckyEvent.orbitAngle
      : 0;
    const safeOrbitSpeed = Number.isFinite(state.luckyEvent.orbitSpeed)
      ? state.luckyEvent.orbitSpeed
      : 1.0;
    state.luckyEvent.orbitAngle = normalizeZero(
      (safeOrbitAngle + safeOrbitSpeed * (safeDelta / 1000)) % (Math.PI * 2),
    );

    if (state.luckyAutoCatchLevel >= 1) {
      if (
        state.luckyEvent.autoCatchRemainingMs === null ||
        !Number.isFinite(state.luckyEvent.autoCatchRemainingMs)
      ) {
        state.luckyEvent.autoCatchRemainingMs = LUCKY_AUTO_CATCH_DELAY_MS;
      }
      state.luckyEvent.autoCatchRemainingMs = normalizeZero(
        state.luckyEvent.autoCatchRemainingMs - safeDelta,
      );
      // ロックオン中は期限切れにしない
      if (state.luckyEvent.autoCatchRemainingMs <= 0) {
        const claim = claimLuckyEvent(state, true, rng);
        if (claim) {
          luckyClaims.push(claim);
          if (claim.collection) collections.push(claim.collection);
        }
      }
    } else {
      if (!Number.isFinite(state.luckyEvent.remainingMs)) {
        state.luckyEvent.remainingMs = LUCKY_EVENT_DURATION_MS;
      }
      state.luckyEvent.remainingMs = normalizeZero(
        state.luckyEvent.remainingMs - safeDelta,
      );
      if (state.luckyEvent.remainingMs <= 0) {
        state.luckyEvent = null;
      }
    }
  } else if (!cleared) {
    if (!Number.isFinite(state.luckySpawnCooldownMs)) {
      state.luckySpawnCooldownMs = LUCKY_INITIAL_SPAWN_MS;
    }
    state.luckySpawnCooldownMs = normalizeZero(
      state.luckySpawnCooldownMs - safeDelta,
    );
    if (state.luckySpawnCooldownMs <= 0) {
      spawnLuckyEvent(state, rng);
      state.luckySpawnCooldownMs =
        LUCKY_SPAWN_MIN_MS +
        rng() * (LUCKY_SPAWN_MAX_MS - LUCKY_SPAWN_MIN_MS);
    }
  }

  // 各筐体のFEVER時間とオート連打進行
  for (const machine of state.machines) {
    if (!Number.isFinite(machine.feverRemainingMs)) {
      machine.feverRemainingMs = 0;
    } else if (machine.feverRemainingMs > 0) {
      machine.feverRemainingMs = normalizeZero(
        Math.max(0, machine.feverRemainingMs - safeDelta),
      );
    } else {
      machine.feverRemainingMs = 0;
    }

    if (cleared || isGameCleared(state)) continue;
    if (options?.skipAutoMachineIds?.has(machine.id)) continue;

    const interval = AUTO_INTERVALS_MS[machine.autoLevel];
    if (interval === null || interval === undefined) continue;

    if (!Number.isFinite(machine.autoCooldownMs)) {
      machine.autoCooldownMs = interval;
    }
    machine.autoCooldownMs = normalizeZero(machine.autoCooldownMs - safeDelta);
    let guard = 0;
    while (machine.autoCooldownMs <= 0 && guard < 5) {
      machine.autoCooldownMs += interval;
      guard += 1;
      if (isGameCleared(state)) break;
      let autoHand: Hand | undefined = undefined;
      if (machine.autoSensorSync && machine.nextHint) {
        autoHand =
          machine.nextHint.mode === "predict"
            ? getCounterHand(machine.nextHint.hand)
            : getSafeHandAgainstExclude(machine.nextHint.hand);
      }
      const { result, collection } = playMachine(
        state,
        machine.id,
        autoHand,
        rng,
        true,
      );
      if (result) plays.push(result);
      if (collection) collections.push(collection);
    }
    if (machine.autoCooldownMs < 0) {
      machine.autoCooldownMs = interval;
    } else {
      machine.autoCooldownMs = normalizeZero(machine.autoCooldownMs);
    }
  }

  return { plays, collections, luckyClaims };
}

export function isGameCleared(state: GameState): boolean {
  return state.debt <= 0 && state.yakuzaFunds <= 0;
}

export function formatYen(amount: number): string {
  const safeAmount = Number.isFinite(amount) ? normalizeZero(amount) : 0;
  const abs = Math.abs(Math.floor(safeAmount));
  const sign = safeAmount < 0 ? "-" : "";
  if (abs >= 100_000_000) {
    const oku = Math.floor(abs / 100_000_000);
    const man = Math.floor((abs % 100_000_000) / 10_000);
    return man > 0
      ? `${sign}${oku.toLocaleString()}億${man.toLocaleString()}万円`
      : `${sign}${oku.toLocaleString()}億円`;
  }
  if (abs >= 10_000) {
    const man = Math.floor(abs / 10_000);
    const rem = abs % 10_000;
    return rem > 0
      ? `${sign}${man.toLocaleString()}万${rem.toLocaleString()}円`
      : `${sign}${man.toLocaleString()}万円`;
  }
  return `${sign}${abs.toLocaleString()}円`;
}

export function formatDuration(ms: number): string {
  const safeMs = Number.isFinite(ms) ? ms : 0;
  const totalSec = Math.max(0, Math.floor(safeMs / 1000));
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  if (h > 0) {
    return `${h}時間${String(m).padStart(2, "0")}分${String(s).padStart(2, "0")}秒`;
  }
  return `${String(m).padStart(2, "0")}分${String(s).padStart(2, "0")}秒`;
}

const OBSTACLE_PUSH_EPS = 0.001;

function isInsidePaddedObstacleBox(
  x: number,
  z: number,
  radius: number,
  box: ObstacleBox,
): boolean {
  return (
    x > box.minX - radius &&
    x < box.maxX + radius &&
    z > box.minZ - radius &&
    z < box.maxZ + radius
  );
}

function isOutsideAllPaddedObstacles(
  x: number,
  z: number,
  radius: number,
  obstacles: readonly ObstacleBox[],
): boolean {
  for (const box of obstacles) {
    if (isInsidePaddedObstacleBox(x, z, radius, box)) {
      return false;
    }
  }
  return true;
}

function pushOutOfObstacleBox(
  x: number,
  z: number,
  radius: number,
  box: ObstacleBox,
): { x: number; z: number } {
  const closestX = clampNumber(x, box.minX, box.maxX);
  const closestZ = clampNumber(z, box.minZ, box.maxZ);
  const dx = x - closestX;
  const dz = z - closestZ;
  const distSq = dx * dx + dz * dz;

  if (distSq >= radius * radius) {
    return { x, z };
  }

  if (distSq > 1e-9) {
    const dist = Math.sqrt(distSq);
    const push = radius - dist + OBSTACLE_PUSH_EPS;
    return {
      x: x + (dx / dist) * push,
      z: z + (dz / dist) * push,
    };
  }

  // 点(x, z)がAABB内部にある場合、最も浅い辺へ押し出す
  const penLeft = x - box.minX;
  const penRight = box.maxX - x;
  const penBack = z - box.minZ;
  const penFront = box.maxZ - z;
  const minPen = Math.min(penLeft, penRight, penBack, penFront);

  if (minPen === penLeft) return { x: box.minX - radius - OBSTACLE_PUSH_EPS, z };
  if (minPen === penRight) return { x: box.maxX + radius + OBSTACLE_PUSH_EPS, z };
  if (minPen === penBack) return { x, z: box.minZ - radius - OBSTACLE_PUSH_EPS };
  return { x, z: box.maxZ + radius + OBSTACLE_PUSH_EPS };
}

export function clampPlayerPose(
  pose: Partial<PlayerPose> | undefined,
  activeMachineCount = 1,
): PlayerPose {
  const safeCount = clampNumber(
    Math.floor(activeMachineCount),
    0,
    CABINET_SLOTS.length,
  );
  let x =
    typeof pose?.x === "number" && Number.isFinite(pose.x)
      ? normalizeZero(pose.x)
      : DEFAULT_PLAYER_POSE.x;
  let z =
    typeof pose?.z === "number" && Number.isFinite(pose.z)
      ? normalizeZero(pose.z)
      : DEFAULT_PLAYER_POSE.z;
  const yaw =
    typeof pose?.yaw === "number" && Number.isFinite(pose.yaw)
      ? normalizeZero(pose.yaw)
      : DEFAULT_PLAYER_POSE.yaw;
  const pitch = clampNumber(
    typeof pose?.pitch === "number" && Number.isFinite(pose.pitch)
      ? pose.pitch
      : DEFAULT_PLAYER_POSE.pitch,
    ROOM_WALK_BOUNDS.minPitch,
    ROOM_WALK_BOUNDS.maxPitch,
  );

  const radius = ROOM_WALK_BOUNDS.playerRadius;
  const obstacles: ObstacleBox[] = [
    ...PILLAR_OBSTACLE_BOXES,
    TERMINAL_OBSTACLE_BOX,
    ...CABINET_SLOTS.slice(0, safeCount).map((slot) => ({
      minX: slot.x - slot.halfX,
      maxX: slot.x + slot.halfX,
      minZ: slot.z - slot.halfZ,
      maxZ: slot.z + slot.halfZ,
    })),
  ];

  // 1次パス：円-AABB押し出し
  for (let pass = 0; pass < 3; pass++) {
    x = clampNumber(x, ROOM_WALK_BOUNDS.minX, ROOM_WALK_BOUNDS.maxX);
    z = clampNumber(z, ROOM_WALK_BOUNDS.minZ, ROOM_WALK_BOUNDS.maxZ);
    for (const box of obstacles) {
      const resolved = pushOutOfObstacleBox(x, z, radius, box);
      x = resolved.x;
      z = resolved.z;
    }
    x = clampNumber(x, ROOM_WALK_BOUNDS.minX, ROOM_WALK_BOUNDS.maxX);
    z = clampNumber(z, ROOM_WALK_BOUNDS.minZ, ROOM_WALK_BOUNDS.maxZ);
  }

  // 2次パス：狭いZ隙間（端末-6号機間、隣接筐体間など）での挟み込みや
  // パディング済みAABB角部の重なりを通路X軸優先で反復解消
  const maxResolveIters = obstacles.length * 2 + 4;
  for (let iter = 0; iter < maxResolveIters; iter++) {
    const overlapping = obstacles.find((box) =>
      isInsidePaddedObstacleBox(x, z, radius, box),
    );
    if (!overlapping) break;

    const leftX = overlapping.minX - radius - OBSTACLE_PUSH_EPS;
    const rightX = overlapping.maxX + radius + OBSTACLE_PUSH_EPS;
    const backZ = overlapping.minZ - radius - OBSTACLE_PUSH_EPS;
    const frontZ = overlapping.maxZ + radius + OBSTACLE_PUSH_EPS;

    const candidates: Array<{ cx: number; cz: number; isX: boolean }> = [];
    if (leftX >= ROOM_WALK_BOUNDS.minX && leftX <= ROOM_WALK_BOUNDS.maxX) {
      candidates.push({ cx: leftX, cz: z, isX: true });
    }
    if (rightX >= ROOM_WALK_BOUNDS.minX && rightX <= ROOM_WALK_BOUNDS.maxX) {
      candidates.push({ cx: rightX, cz: z, isX: true });
    }
    if (backZ >= ROOM_WALK_BOUNDS.minZ && backZ <= ROOM_WALK_BOUNDS.maxZ) {
      candidates.push({ cx: x, cz: backZ, isX: false });
    }
    if (frontZ >= ROOM_WALK_BOUNDS.minZ && frontZ <= ROOM_WALK_BOUNDS.maxZ) {
      candidates.push({ cx: x, cz: frontZ, isX: false });
    }

    const clearAll = candidates.filter((c) =>
      isOutsideAllPaddedObstacles(c.cx, c.cz, radius, obstacles),
    );
    const pool =
      clearAll.length > 0 ? clearAll : candidates.filter((c) => c.isX);

    if (pool.length > 0) {
      pool.sort((a, b) => {
        const distA = Math.hypot(a.cx - x, a.cz - z);
        const distB = Math.hypot(b.cx - x, b.cz - z);
        if (Math.abs(distA - distB) > 1e-6) return distA - distB;
        return Math.abs(a.cx) - Math.abs(b.cx);
      });
      x = pool[0].cx;
      z = pool[0].cz;
    } else {
      x = x >= 0 ? Math.max(0, x - 0.5) : Math.min(0, x + 0.5);
    }

    x = clampNumber(x, ROOM_WALK_BOUNDS.minX, ROOM_WALK_BOUNDS.maxX);
    z = clampNumber(z, ROOM_WALK_BOUNDS.minZ, ROOM_WALK_BOUNDS.maxZ);
  }

  if (!isOutsideAllPaddedObstacles(x, z, radius, obstacles)) {
    x = 0;
    z = clampNumber(z, ROOM_WALK_BOUNDS.minZ, ROOM_WALK_BOUNDS.maxZ);
  }

  return {
    x: normalizeZero(x),
    y: ROOM_WALK_BOUNDS.eyeHeight,
    z: normalizeZero(z),
    yaw: normalizeZero(yaw),
    pitch: normalizeZero(pitch),
  };
}
