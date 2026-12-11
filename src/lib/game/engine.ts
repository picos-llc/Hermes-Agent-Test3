import {
  AUTO_COSTS,
  AUTO_INTERVALS_MS,
  AUTO_SENSOR_SYNC_COST,
  BET_COUNTS,
  BET_COUNT_COSTS,
  COIN_TIERS,
  COLLECTION_STAGES,
  COMBO_COSTS,
  FEVER_DURATION_MS,
  FEVER_WIN_MULTIPLIER,
  INITIAL_CASH,
  INITIAL_DEBT,
  INITIAL_YAKUZA_FUNDS,
  LUCKY_AUTO_CATCH_COST,
  LUCKY_EVENT_DURATION_MS,
  LUCKY_SPAWN_MAX_MS,
  LUCKY_SPAWN_MIN_MS,
  MACHINE_PURCHASE_COSTS,
  MAX_MACHINES,
  ROULETTE_COSTS,
  ROULETTE_SKIP_COST,
  ROULETTE_TABLES,
  SENSOR_COSTS,
  SENSOR_SPECS,
} from "./constants";
import type {
  CollectionEvent,
  GameState,
  Hand,
  LuckyClaimResult,
  LuckyEventState,
  MachineState,
  Outcome,
  PlayResult,
  SensorHint,
  UpgradeKind,
} from "./types";

const HANDS: readonly Hand[] = ["rock", "scissors", "paper"];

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

export function createMachine(id: number): MachineState {
  const nextCpuHand = HANDS[Math.floor(Math.random() * 3)];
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
    nextCpuHand,
    nextHint: null,
    winStreak: 0,
    feverGauge: 0,
    feverRemainingMs: 0,
    autoCooldownMs: 0,
    lastResult: null,
    totalEarned: 0,
    totalPlays: 0,
  };
}

export function createInitialGameState(): GameState {
  return {
    cash: INITIAL_CASH,
    peakCash: INITIAL_CASH,
    debt: INITIAL_DEBT,
    initialDebt: INITIAL_DEBT,
    yakuzaFunds: INITIAL_YAKUZA_FUNDS,
    initialYakuzaFunds: INITIAL_YAKUZA_FUNDS,
    totalRepaid: 0,
    totalPickedUpYen: 0,
    collectionCount: 0,
    machines: [createMachine(1)],
    selectedMachineId: 1,
    luckyEvent: null,
    luckySpawnCooldownMs: 40_000,
    luckyAutoCatchLevel: 0,
    luckyEventsClaimed: 0,
    elapsedMs: 0,
    storySeen: false,
    debtClearedSeen: false,
    endingSeen: false,
    muted: false,
  };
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

export function getMachineExpectedWinPayout(machine: MachineState): number {
  const bet = getMachineBet(machine);
  const table = ROULETTE_TABLES[machine.rouletteLevel] ?? ROULETTE_TABLES[0];
  const avgMult = table.reduce((a, b) => a + b, 0) / table.length;
  return bet * avgMult;
}

export function getUpgradeCost(
  machine: MachineState,
  kind: UpgradeKind,
): number | null {
  switch (kind) {
    case "coinTier": {
      const next = machine.coinTier + 1;
      return next < COIN_TIERS.length ? COIN_TIERS[next].upgradeCost : null;
    }
    case "betCountLevel": {
      const next = machine.betCountLevel + 1;
      return next < BET_COUNT_COSTS.length ? BET_COUNT_COSTS[next] : null;
    }
    case "rouletteLevel": {
      const next = machine.rouletteLevel + 1;
      return next < ROULETTE_COSTS.length ? ROULETTE_COSTS[next] : null;
    }
    case "autoLevel": {
      const next = machine.autoLevel + 1;
      return next < AUTO_COSTS.length ? AUTO_COSTS[next] : null;
    }
    case "comboLevel": {
      const next = machine.comboLevel + 1;
      return next < COMBO_COSTS.length ? COMBO_COSTS[next] : null;
    }
    case "sensorLevel": {
      const next = machine.sensorLevel + 1;
      return next < SENSOR_COSTS.length ? SENSOR_COSTS[next] : null;
    }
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

export function pickUpYen(state: GameState, amount = 1): CollectionEvent | null {
  state.cash += amount;
  state.totalPickedUpYen += amount;
  updatePeakCash(state);
  return checkAndApplyCollection(state);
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

export function playMachine(
  state: GameState,
  machineId: number,
  playerHand?: Hand,
  rng: () => number = Math.random,
): { result: PlayResult | null; collection: CollectionEvent | null } {
  const machine = state.machines.find((m) => m.id === machineId);
  if (!machine) return { result: null, collection: null };

  const bet = getMachineBet(machine);
  if (state.cash < bet) {
    return { result: null, collection: null };
  }

  state.cash -= bet;
  machine.totalPlays += 1;

  const chosenHand = playerHand ?? HANDS[Math.floor(rng() * 3)];
  const isFever = machine.feverRemainingMs > 0;

  let cpuHand: Hand;
  if (playerHand !== undefined) {
    // 手動プレイ時は事前抽選済みの nextCpuHand を使う（センサー予測と整合）
    cpuHand = machine.nextCpuHand;
  } else if (isFever && rng() < 0.45) {
    // オートプレイ＋FEVER中は勝率アップ補正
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
  const table = ROULETTE_TABLES[machine.rouletteLevel] ?? ROULETTE_TABLES[0];
  let rouletteIndex = Math.floor(rng() * table.length);
  let rouletteMultiplier = 0;
  let comboMultiplier = 1;
  let payout = 0;

  if (outcome === "win") {
    machine.winStreak += 1;
    rouletteMultiplier = table[rouletteIndex];
    const streakSteps = Math.min(machine.winStreak - 1, 10);
    comboMultiplier = 1 + streakSteps * (machine.comboLevel * 0.05);
    const feverMult = isFever ? FEVER_WIN_MULTIPLIER : 1;

    payout = Math.floor(bet * rouletteMultiplier * comboMultiplier * feverMult);
    state.cash += payout;
    state.yakuzaFunds = Math.max(0, state.yakuzaFunds - payout);
    machine.totalEarned += payout;

    if (machine.comboLevel > 0 && !isFever) {
      machine.feverGauge = Math.min(100, machine.feverGauge + 20);
      if (machine.feverGauge >= 100) {
        machine.feverGauge = 0;
        machine.feverRemainingMs = FEVER_DURATION_MS;
      }
    }
  } else if (outcome === "draw") {
    payout = bet;
    state.cash += bet;
    rouletteIndex = -1;
  } else {
    machine.winStreak = 0;
    state.yakuzaFunds += bet;
    rouletteIndex = -1;
  }

  const result: PlayResult = {
    machineId: machine.id,
    playerHand: chosenHand,
    cpuHand,
    outcome,
    bet,
    rouletteIndex,
    rouletteMultiplier,
    comboMultiplier,
    isFever,
    payout,
    netProfit: payout - bet,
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
): boolean {
  const machine = state.machines.find((m) => m.id === machineId);
  if (!machine) return false;

  const cost = getUpgradeCost(machine, kind);
  if (cost === null || state.cash < cost) return false;

  state.cash -= cost;
  machine[kind] += 1;
  if (kind === "autoLevel" && machine.autoLevel === 1) {
    machine.autoCooldownMs = AUTO_INTERVALS_MS[1] ?? 3000;
  }
  if (kind === "sensorLevel") {
    machine.nextHint = buildSensorHint(
      machine.nextCpuHand,
      machine.sensorLevel,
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
  return true;
}

export function spawnLuckyEvent(
  state: GameState,
  rng: () => number = Math.random,
): LuckyEventState {
  const kind = rng() < 0.7 ? "jackpot_cash" : "all_fever";
  const ev: LuckyEventState = {
    id: Date.now() + Math.floor(rng() * 10000),
    kind,
    xPercent: 15 + rng() * 70,
    yPercent: 18 + rng() * 64,
    remainingMs: LUCKY_EVENT_DURATION_MS,
    maxMs: LUCKY_EVENT_DURATION_MS,
  };
  state.luckyEvent = ev;
  return ev;
}

export function claimLuckyEvent(
  state: GameState,
  autoCollected = false,
): LuckyClaimResult | null {
  if (!state.luckyEvent) return null;
  const kind = state.luckyEvent.kind;
  state.luckyEvent = null;
  state.luckyEventsClaimed += 1;

  let cashGained = 0;
  if (kind === "jackpot_cash") {
    // 全台の合計期待勝利配当 × 15回分（最低50円）を闇金から奪う！
    const totalExpected = state.machines.reduce(
      (sum, m) => sum + getMachineExpectedWinPayout(m),
      0,
    );
    cashGained = Math.max(50, Math.floor(totalExpected * 15));
    state.cash += cashGained;
    state.yakuzaFunds = Math.max(0, state.yakuzaFunds - cashGained);
  } else {
    // 全台一斉 FEVER!
    for (const m of state.machines) {
      m.feverRemainingMs = Math.max(m.feverRemainingMs, FEVER_DURATION_MS * 1.5);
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

export function purchaseNewMachine(state: GameState): MachineState | null {
  const cost = getNextMachineCost(state);
  if (cost === null || state.cash < cost) return null;

  state.cash -= cost;
  const nextId = state.machines.length + 1;
  const newMachine = createMachine(nextId);
  state.machines.push(newMachine);
  state.selectedMachineId = nextId;
  return newMachine;
}

export function tickGame(
  state: GameState,
  deltaMs: number,
  rng: () => number = Math.random,
): {
  plays: PlayResult[];
  collections: CollectionEvent[];
  luckyClaims: LuckyClaimResult[];
} {
  const plays: PlayResult[] = [];
  const collections: CollectionEvent[] = [];
  const luckyClaims: LuckyClaimResult[] = [];

  if (!isGameCleared(state)) {
    state.elapsedMs += deltaMs;
  }

  // ラッキーイベントの更新・出現・自動キャッチ
  if (state.luckyEvent) {
    state.luckyEvent.remainingMs -= deltaMs;
    if (state.luckyAutoCatchLevel >= 1) {
      const claim = claimLuckyEvent(state, true);
      if (claim) {
        luckyClaims.push(claim);
        if (claim.collection) collections.push(claim.collection);
      }
    } else if (state.luckyEvent.remainingMs <= 0) {
      state.luckyEvent = null;
    }
  } else if (!isGameCleared(state)) {
    state.luckySpawnCooldownMs -= deltaMs;
    if (state.luckySpawnCooldownMs <= 0) {
      spawnLuckyEvent(state, rng);
      state.luckySpawnCooldownMs =
        LUCKY_SPAWN_MIN_MS +
        rng() * (LUCKY_SPAWN_MAX_MS - LUCKY_SPAWN_MIN_MS);
      if (state.luckyAutoCatchLevel >= 1) {
        const claim = claimLuckyEvent(state, true);
        if (claim) {
          luckyClaims.push(claim);
          if (claim.collection) collections.push(claim.collection);
        }
      }
    }
  }

  for (const machine of state.machines) {
    if (machine.feverRemainingMs > 0) {
      machine.feverRemainingMs = Math.max(0, machine.feverRemainingMs - deltaMs);
    }

    const interval = AUTO_INTERVALS_MS[machine.autoLevel];
    if (interval === null || interval === undefined) continue;

    machine.autoCooldownMs -= deltaMs;
    let guard = 0;
    while (machine.autoCooldownMs <= 0 && guard < 5) {
      machine.autoCooldownMs += interval;
      guard += 1;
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
      );
      if (result) plays.push(result);
      if (collection) collections.push(collection);
    }
    if (machine.autoCooldownMs < 0) {
      machine.autoCooldownMs = interval;
    }
  }

  return { plays, collections, luckyClaims };
}

export function isGameCleared(state: GameState): boolean {
  return state.debt <= 0 && state.yakuzaFunds <= 0;
}

export function formatYen(amount: number): string {
  const abs = Math.abs(Math.floor(amount));
  const sign = amount < 0 ? "-" : "";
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
