import { afterEach, describe, expect, it, vi } from "vitest";
import { retroAudio } from "./audio";
import {
  AUTO_SENSOR_SYNC_COST,
  CABINET_SLOTS,
  FLOOR_COIN_SPAWN_ZONES,
  INITIAL_DEBT,
  INITIAL_FLOOR_COINS,
  INITIAL_YAKUZA_FUNDS,
  LUCKY_AUTO_CATCH_COST,
  LUCKY_AUTO_CATCH_DELAY_MS,
  MAX_FLOOR_COINS,
  MAX_MACHINES,
  PILLAR_OBSTACLE_BOXES,
  ROOM_WALK_BOUNDS,
  ROULETTE_SKIP_COST,
  ROULETTE_SPECS,
  ROULETTE_WEDGES,
  TERMINAL_OBSTACLE_BOX,
} from "./constants";
import {
  claimLuckyEvent,
  collectFloorCoin,
  createInitialGameState,
  formatDuration,
  formatYen,
  getCounterHand,
  getMachineBet,
  getNextMachineCost,
  getRouletteEffectiveEV,
  getRouletteEffectiveMultiplier,
  getUpgradeCost,
  isGameCleared,
  isUpgradeUnlocked,
  pickWeightedRouletteIndex,
  playMachine,
  purchaseNewMachine,
  spawnFloorCoin,
  spawnLuckyEvent,
  tickGame,
  upgradeAutoSensorSync,
  upgradeLuckyAutoCatch,
  upgradeMachine,
  upgradeRouletteSkip,
} from "./engine";
import type { GameState, Hand, UpgradeKind } from "./types";

function makeRng(seedInit: number): () => number {
  let seed = seedInit >>> 0;
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

function isOutsideAllObstacles(x: number, z: number): boolean {
  if (
    x < ROOM_WALK_BOUNDS.minX ||
    x > ROOM_WALK_BOUNDS.maxX ||
    z < ROOM_WALK_BOUNDS.minZ ||
    z > ROOM_WALK_BOUNDS.maxZ
  ) {
    return false;
  }
  if (Math.abs(x) > 8 - 0.6 || Math.abs(z) > 6 - 0.6) {
    return false;
  }
  for (const pillar of PILLAR_OBSTACLE_BOXES) {
    if (
      x >= pillar.minX - 0.3 &&
      x <= pillar.maxX + 0.3 &&
      z >= pillar.minZ - 0.3 &&
      z <= pillar.maxZ + 0.3
    ) {
      return false;
    }
  }
  if (
    x >= TERMINAL_OBSTACLE_BOX.minX - 0.25 &&
    x <= TERMINAL_OBSTACLE_BOX.maxX + 0.25 &&
    z >= TERMINAL_OBSTACLE_BOX.minZ - 0.25 &&
    z <= TERMINAL_OBSTACLE_BOX.maxZ + 0.25
  ) {
    return false;
  }
  for (const slot of CABINET_SLOTS) {
    if (
      x >= slot.x - slot.halfX - 0.1 &&
      x <= slot.x + slot.halfX + 0.1 &&
      z >= slot.z - slot.halfZ - 0.1 &&
      z <= slot.z + slot.halfZ + 0.1
    ) {
      return false;
    }
  }
  return true;
}

function runFpsSimulation(
  seed: number,
  profile: "active" | "casual",
): { cleared: boolean; minutes: number; machines: number; state: GameState } {
  const rng = makeRng(seed);
  const state = createInitialGameState(rng);

  const upgradeOrder: UpgradeKind[] = [
    "rouletteLevel",
    "coinTier",
    "betCountLevel",
    "sensorLevel",
    "autoLevel",
    "comboLevel",
  ];

  const stepMs = 100;
  const maxSteps = (90 * 60 * 1000) / stepMs;
  const shopCadenceSteps = profile === "active" ? 100 : 250; // 10s vs 25s
  const manualCadenceSteps = profile === "active" ? 12 : 20; // 1.2s vs 2.0s
  const pickupCadenceSteps = profile === "active" ? 15 : 30;
  const medalReactionMs = profile === "active" ? 2000 : 3500;
  const medalAimSuccessRate = profile === "active" ? 1.0 : 0.7;

  let trackedMedalId: number | null = null;
  let willClaimMedal = false;

  for (let step = 0; step < maxSteps; step++) {
    if (isGameCleared(state)) break;

    const minBet = Math.min(...state.machines.map(getMachineBet));
    // 所持金不足なら床のコインを優先回収、それ以外は移動ついでに拾う
    if (
      state.floorCoins.length > 0 &&
      (state.cash < minBet || step % pickupCadenceSteps === 0)
    ) {
      collectFloorCoin(state, state.floorCoins[0].id, rng);
    }

    // 1号機が未オートの間は手動操作
    if (state.machines[0].autoLevel === 0 && step % manualCadenceSteps === 0) {
      const m0 = state.machines[0];
      let hand: Hand | undefined;
      if (m0.nextHint?.mode === "predict") {
        hand = getCounterHand(m0.nextHint.hand);
      }
      playMachine(state, 1, hand, rng, false);
    }

    // 空中ゴールデンメダル手動射撃（自動キャッチ未導入時）
    if (state.luckyEvent) {
      if (trackedMedalId !== state.luckyEvent.id) {
        trackedMedalId = state.luckyEvent.id;
        willClaimMedal = rng() < medalAimSuccessRate;
      }
      if (
        state.luckyAutoCatchLevel === 0 &&
        willClaimMedal &&
        state.luckyEvent.remainingMs <=
          state.luckyEvent.maxMs - medalReactionMs
      ) {
        claimLuckyEvent(state, false, rng);
        trackedMedalId = null;
      }
    } else {
      trackedMedalId = null;
    }

    tickGame(state, stepMs, rng);

    // 壁端末PCへ歩いて魔改造・増設投資
    if (step % shopCadenceSteps === 0) {
      if (
        state.luckyAutoCatchLevel === 0 &&
        state.cash >= LUCKY_AUTO_CATCH_COST
      ) {
        upgradeLuckyAutoCatch(state);
      }

      const nextMachineCost = getNextMachineCost(state);
      if (nextMachineCost !== null && state.cash >= nextMachineCost) {
        purchaseNewMachine(state, rng);
      }

      for (const m of state.machines) {
        if (
          !m.autoSensorSync &&
          m.autoLevel >= 1 &&
          m.sensorLevel >= 1 &&
          state.cash >= AUTO_SENSOR_SYNC_COST
        ) {
          upgradeAutoSensorSync(state, m.id);
        }
        if (!m.rouletteSkip && state.cash >= ROULETTE_SKIP_COST) {
          upgradeRouletteSkip(state, m.id);
        }
        for (const kind of upgradeOrder) {
          const cost = getUpgradeCost(m, kind);
          if (cost !== null && state.cash >= cost) {
            upgradeMachine(state, m.id, kind, rng);
          }
        }
      }
    }
  }

  return {
    cleared: isGameCleared(state),
    minutes: state.elapsedMs / 60_000,
    machines: state.machines.length,
    state,
  };
}

describe("Jankenman 3D Core Engine", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    retroAudio.muted = false;
    retroAudio.resetThrottleForTest();
  });

  it("1. 初期状態が3D仕様どおり（10円・借金1000万・闇金100億・1号機・床コイン8枚・初期姿勢）かつフォーマットが正しい", () => {
    const rng = makeRng(42);
    const state = createInitialGameState(rng);

    expect(state.cash).toBe(10);
    expect(state.peakCash).toBe(10);
    expect(state.debt).toBe(INITIAL_DEBT);
    expect(state.yakuzaFunds).toBe(INITIAL_YAKUZA_FUNDS);
    expect(state.machines).toHaveLength(1);
    expect(state.machines[0].name).toBe("1号機");
    expect(state.machines[0].coinTier).toBe(0);
    expect(state.machines[0].rouletteLevel).toBe(0);
    expect(state.floorCoins).toHaveLength(INITIAL_FLOOR_COINS);
    expect(state.playerPose).toEqual({
      x: 0,
      y: 1.52,
      z: 5.2,
      yaw: 0,
      pitch: -0.06,
    });

    for (const coin of state.floorCoins) {
      const inSomeZone = FLOOR_COIN_SPAWN_ZONES.some(
        (z) =>
          coin.x >= z.minX &&
          coin.x <= z.maxX &&
          coin.z >= z.minZ &&
          coin.z <= z.maxZ,
      );
      expect(inSomeZone).toBe(true);
      expect(isOutsideAllObstacles(coin.x, coin.z)).toBe(true);
    }

    expect(formatYen(1)).toBe("1円");
    expect(formatYen(100_000)).toBe("10万円");
    expect(formatYen(10_000_000)).toBe("1,000万円");
    expect(formatYen(10_000_000_000)).toBe("100億円");
    expect(formatYen(-500)).toBe("-500円");

    expect(formatDuration(0)).toBe("00分00秒");
    expect(formatDuration((5 * 60 + 9) * 1000)).toBe("05分09秒");
    expect(formatDuration((3600 + 2 * 60 + 3) * 1000)).toBe("1時間02分03秒");
  });

  it("2. 固定12マスルーレットの確率重み合計=1000・期待値単調増加・Lv0負期待値・IEEE754整数切り捨て精度", () => {
    expect(ROULETTE_WEDGES).toEqual([50, 1, 2, 7, 4, 2, 16, 1, 2, 7, 4, 2]);
    expect(ROULETTE_WEDGES).toHaveLength(12);
    expect(ROULETTE_SPECS).toHaveLength(11);

    let prevEv = 0;
    for (let lv = 0; lv < ROULETTE_SPECS.length; lv++) {
      const spec = ROULETTE_SPECS[lv];
      expect(spec.weights).toHaveLength(12);
      const weightSum = spec.weights.reduce((a, b) => a + b, 0);
      expect(weightSum).toBe(1000);

      const ev = getRouletteEffectiveEV(lv);
      expect(ev).toBeGreaterThan(prevEv);
      prevEv = ev;
    }

    // Lv0 期待値は (1.870 - 2) / 3 < 0
    const lv0Ev = getRouletteEffectiveEV(0);
    expect(lv0Ev).toBeCloseTo(1.87, 5);
    expect((lv0Ev - 2) / 3).toBeLessThan(0);
    expect(getRouletteEffectiveEV(10)).toBeCloseTo(54.735, 5);

    // 範囲外レベルクランプ
    expect(getRouletteEffectiveEV(-5)).toBe(getRouletteEffectiveEV(0));
    expect(getRouletteEffectiveEV(99)).toBe(getRouletteEffectiveEV(10));
    expect(pickWeightedRouletteIndex(-1, () => 0)).toBe(0);
    expect(pickWeightedRouletteIndex(99, () => 0.9999)).toBe(11);

    // IEEE-754 精度検証:
    // 7 * 1.85 = 12.950000000000001 -> exact 12.95
    expect(getRouletteEffectiveMultiplier(7, 1.85)).toBe(12.95);

    // bet=100, Lv8(baseBoost=1.85), wedge=7 (cumWeight=390 -> r=0.300 => index 3),
    // comboLevel=3, winStreak=1->2 (comboMult=1.15)
    const state = createInitialGameState(makeRng(1));
    state.cash = 1_000;
    const m = state.machines[0];
    m.coinTier = 4; // 100円玉
    m.betCountLevel = 0; // 1枚 => bet=100
    m.rouletteLevel = 8; // baseBoost=1.85
    m.comboLevel = 3;
    m.winStreak = 1; // 次勝利で winStreak=2 => comboMult = 1 + 1*(3*0.05) = 1.15
    m.nextCpuHand = "scissors";

    // r=0.300 -> weights[0..2]=220+15+23=258 <= 300 < 258+119=377 => index 3 (wedge=7)
    const { result } = playMachine(state, 1, "rock", () => 0.3, false);
    expect(result).not.toBeNull();
    expect(result?.outcome).toBe("win");
    expect(result?.rouletteIndex).toBe(3);
    expect(result?.rouletteWedgeValue).toBe(7);
    expect(result?.rouletteBaseBoost).toBe(1.85);
    expect(result?.rouletteMultiplier).toBe(12.95);
    expect(result?.comboMultiplier).toBe(1.15);
    expect(result?.payout).toBe(Math.floor(100 * 12.95 * 1.15 + 1e-9));

    // 100 * 1.15 === 114.99999999999999 対策検証 (Lv0 wedge=1)
    m.rouletteLevel = 0;
    m.winStreak = 1;
    m.nextCpuHand = "scissors";
    const exact115 = playMachine(state, 1, "rock", () => 0.1, false);
    expect(exact115.result?.rouletteWedgeValue).toBe(1);
    expect(exact115.result?.payout).toBe(115);
  });

  it("3. じゃんけん勝敗・コンボ・FEVER・センサー・AI連動・段階アンロック・最大10台増設が厳密に動作する", () => {
    const rng = makeRng(7);
    const state = createInitialGameState(rng);
    state.cash = 1_000;

    // 25% peakCash 段階アンロック
    expect(isUpgradeUnlocked(10, 25, 0)).toBe(true);
    expect(isUpgradeUnlocked(10, 120, 0)).toBe(false);
    expect(isUpgradeUnlocked(30, 120, 0)).toBe(true);
    expect(isUpgradeUnlocked(0, 1000, 1)).toBe(true);

    // Draw はベット返金・連勝維持、Lose は連勝リセット・闇金資金増加
    const m = state.machines[0];
    m.comboLevel = 2;
    m.winStreak = 3;
    m.nextCpuHand = "rock";
    const fundsBeforeDraw = state.yakuzaFunds;
    const drawRes = playMachine(state, 1, "rock", rng, false);
    expect(drawRes.result?.outcome).toBe("draw");
    expect(drawRes.result?.rouletteIndex).toBe(-1);
    expect(drawRes.result?.isAuto).toBe(false);
    expect(m.winStreak).toBe(3);
    expect(state.yakuzaFunds).toBe(fundsBeforeDraw);

    m.nextCpuHand = "paper";
    const cashBeforeLose = state.cash;
    const loseRes = playMachine(state, 1, "rock", rng, false);
    expect(loseRes.result?.outcome).toBe("lose");
    expect(loseRes.result?.payout).toBe(0);
    expect(m.winStreak).toBe(0);
    expect(state.cash).toBe(cashBeforeLose - 1);
    expect(state.yakuzaFunds).toBe(fundsBeforeDraw + 1);

    state.debt = 0;
    state.cash = 200_000_000;

    // Sensor Lv4 100%予測 & AIオート連動前提チェック
    expect(upgradeAutoSensorSync(state, 1)).toBe(false);
    expect(upgradeMachine(state, 1, "autoLevel", rng)).toBe(true);
    expect(upgradeAutoSensorSync(state, 1)).toBe(false);
    for (let i = 0; i < 4; i++) {
      expect(upgradeMachine(state, 1, "sensorLevel", makeRng(100 + i))).toBe(
        true,
      );
    }
    expect(m.sensorLevel).toBe(4);
    expect(m.nextHint?.mode).toBe("predict");
    expect(m.nextHint?.accuracyPercent).toBe(100);
    expect(upgradeAutoSensorSync(state, 1)).toBe(true);

    // AIオート連動実行時も PlayResult.isAuto === true
    m.autoCooldownMs = 10;
    const tickRes = tickGame(state, 50, rng);
    expect(tickRes.plays).toHaveLength(1);
    expect(tickRes.plays[0].outcome).toBe("win");
    expect(tickRes.plays[0].isAuto).toBe(true);

    // FEVER 発動 (5勝でゲージ100)
    m.feverGauge = 80;
    m.feverRemainingMs = 0;
    m.nextCpuHand = "scissors";
    playMachine(state, 1, "rock", rng, false);
    expect(m.feverGauge).toBe(0);
    expect(m.feverRemainingMs).toBeGreaterThan(0);
    m.nextCpuHand = "scissors";
    const feverPlay = playMachine(state, 1, "rock", rng, false);
    expect(feverPlay.result?.feverMultiplier).toBe(2);

    // 最大10台まで増設可能、各新台はLv0から開始
    state.cash = 100_000_000_000;
    for (let id = 2; id <= MAX_MACHINES; id++) {
      const added = purchaseNewMachine(state, rng);
      expect(added).not.toBeNull();
      expect(added?.id).toBe(id);
      expect(added?.name).toBe(`${id}号機`);
      expect(added?.coinTier).toBe(0);
      expect(added?.rouletteLevel).toBe(0);
    }
    expect(state.machines).toHaveLength(MAX_MACHINES);
    expect(getNextMachineCost(state)).toBeNull();
    expect(purchaseNewMachine(state, rng)).toBeNull();
  });

  it("4. Stage 1取り立てで所持金0になっても緊急床コインで<=10秒以内に復旧し、500個のスポーン地点が全て安全圏内", () => {
    const rng = makeRng(123);
    const state = createInitialGameState(rng);
    state.cash = 99_999;
    state.floorCoins = [
      {
        id: 99,
        kind: "yen_1",
        value: 1,
        x: 0,
        z: 0,
        yaw: 0,
        spawnedAtMs: 0,
      },
    ];
    // 1号機を500円玉へ強化 -> minPlayableBet = 500
    state.machines[0].coinTier = 5;
    expect(getMachineBet(state.machines[0])).toBe(500);

    const picked = collectFloorCoin(state, 99, rng);
    expect(picked?.collection).toMatchObject({
      amount: 100_000,
      remainingDebt: INITIAL_DEBT - 100_000,
    });
    expect(state.cash).toBe(0);
    // 即時2枚の緊急ドロップ（50円）が床に出現
    expect(state.floorCoins.length).toBe(2);
    expect(state.floorCoins.every((c) => c.kind === "emergency_drop")).toBe(
      true,
    );
    expect(state.floorCoins.every((c) => c.value === 50)).toBe(true);

    // 10秒間の tickGame 進行と回収で 500円以上回復できる
    for (let sec = 0; sec < 10; sec++) {
      tickGame(state, 1000, rng);
      while (state.floorCoins.length > 0) {
        collectFloorCoin(state, state.floorCoins[0].id, rng);
        if (state.cash >= 500) break;
      }
      if (state.cash >= 500) break;
    }
    expect(state.cash).toBeGreaterThanOrEqual(500);
    expect(state.floorCoins.length).toBeLessThanOrEqual(MAX_FLOOR_COINS);

    // 500個の床コインスポーン空間不変条件テスト
    const spatialRng = makeRng(777);
    const dummyState = createInitialGameState(spatialRng);
    for (let i = 0; i < 500; i++) {
      dummyState.floorCoins = [];
      const coin = spawnFloorCoin(dummyState, spatialRng);
      expect(coin).not.toBeNull();
      if (!coin) continue;
      expect(isOutsideAllObstacles(coin.x, coin.z)).toBe(true);
    }
  });

  it("5. 監視ハック900ms天井レーザーロックオン・期限延長・手動ショット先取（二重獲得なし）", () => {
    const rng = makeRng(99);
    const state = createInitialGameState(rng);
    state.cash = LUCKY_AUTO_CATCH_COST;
    expect(upgradeLuckyAutoCatch(state)).toBe(true);

    // スポーン直後のtickでは即獲得せず 900ms ロックオンに入る
    state.luckySpawnCooldownMs = 50;
    const t0 = tickGame(state, 100, () => 0.1);
    expect(t0.luckyClaims).toHaveLength(0);
    expect(state.luckyEvent).not.toBeNull();
    expect(state.luckyEvent?.autoCatchRemainingMs).toBe(
      LUCKY_AUTO_CATCH_DELAY_MS,
    );

    // 800ms 経過 -> まだ残り 100ms
    const t800 = tickGame(state, 800, rng);
    expect(t800.luckyClaims).toHaveLength(0);
    expect(state.luckyEvent?.autoCatchRemainingMs).toBe(100);

    // 残り 100ms 経過 -> 自動獲得完了
    const t900 = tickGame(state, 100, rng);
    expect(t900.luckyClaims).toHaveLength(1);
    expect(t900.luckyClaims[0].autoCollected).toBe(true);
    expect(state.luckyEventsClaimed).toBe(1);
    expect(state.luckyEvent).toBeNull();

    // 残り寿命 200ms でもロックオン開始後は 900ms 完走まで失効しない
    spawnLuckyEvent(state, () => 0.2);
    if (state.luckyEvent) {
      state.luckyEvent.remainingMs = 200;
      state.luckyEvent.autoCatchRemainingMs = 900;
    }
    const midLock = tickGame(state, 500, rng);
    expect(midLock.luckyClaims).toHaveLength(0);
    expect(state.luckyEvent).not.toBeNull();
    const endLock = tickGame(state, 400, rng);
    expect(endLock.luckyClaims).toHaveLength(1);
    expect(state.luckyEventsClaimed).toBe(2);

    // ロックオン中に手動クリックした場は即獲得し、次tickで二重獲得しない
    spawnLuckyEvent(state, () => 0.2);
    if (state.luckyEvent) {
      state.luckyEvent.autoCatchRemainingMs = 450;
    }
    const manual = claimLuckyEvent(state, false, rng);
    expect(manual).not.toBeNull();
    expect(manual?.autoCollected).toBe(false);
    expect(state.luckyEvent).toBeNull();
    expect(state.luckyEventsClaimed).toBe(3);

    const afterManual = tickGame(state, 500, rng);
    expect(afterManual.luckyClaims).toHaveLength(0);
    expect(state.luckyEventsClaimed).toBe(3);
  });

  it("6. 15シード FPS バランスシミュレーション（Active & Casual 共に 25〜45分で全15シードクリア）", () => {
    const seeds = [
      1, 7, 13, 21, 42, 77, 99, 123, 256, 512, 777, 1024, 1234, 2025, 9999,
    ];

    const activeTimes: number[] = [];
    const casualTimes: number[] = [];

    for (const seed of seeds) {
      const active = runFpsSimulation(seed, "active");
      expect(active.cleared).toBe(true);
      expect(active.minutes).toBeGreaterThanOrEqual(25);
      expect(active.minutes).toBeLessThanOrEqual(45);
      activeTimes.push(active.minutes);

      const casual = runFpsSimulation(seed, "casual");
      expect(casual.cleared).toBe(true);
      expect(casual.minutes).toBeGreaterThanOrEqual(25);
      expect(casual.minutes).toBeLessThanOrEqual(45);
      casualTimes.push(casual.minutes);
    }

    const avg = (arr: number[]) =>
      arr.reduce((sum, v) => sum + v, 0) / arr.length;
    console.log(
      `[FPS Sim 15-seed] Active=${Math.min(...activeTimes).toFixed(1)}-${Math.max(...activeTimes).toFixed(1)}m (avg ${avg(activeTimes).toFixed(1)}m), Casual=${Math.min(...casualTimes).toFixed(1)}-${Math.max(...casualTimes).toFixed(1)}m (avg ${avg(casualTimes).toFixed(1)}m)`,
    );
  });

  it("7. オーディオ3.5m距離ゲート・強制再生・ミュート・全11種MP3パス解決が正しく動作する", () => {
    const playedUrls: Array<{ src: string; volume: number }> = [];
    const playSpy = vi.fn().mockResolvedValue(undefined);

    class MockAudio {
      public src: string;
      public preload = "none";
      public volume = 1;
      public play: () => Promise<void> = playSpy;
      constructor(src: string) {
        this.src = src;
      }
      cloneNode(): MockAudio {
        const clone = new MockAudio(this.src);
        clone.play = () => {
          playedUrls.push({ src: clone.src, volume: clone.volume });
          return playSpy();
        };
        return clone;
      }
    }

    vi.stubGlobal("Audio", MockAudio);
    retroAudio.resetThrottleForTest();
    retroAudio.muted = false;

    // 3.5m 超の非強制再生はスキップ
    expect(retroAudio.play("win", { distanceMeters: 3.6 })).toBe(false);
    expect(playedUrls).toHaveLength(0);

    // 3.5m 以内は距離減衰付きで再生
    expect(retroAudio.play("win", { distanceMeters: 3.4 })).toBe(true);
    expect(playedUrls).toHaveLength(1);
    expect(playedUrls[0].volume).toBeLessThan(0.4);

    // force: true なら距離に関係なくフル音量で再生
    retroAudio.resetThrottleForTest();
    expect(retroAudio.play("win", { distanceMeters: 10, force: true })).toBe(
      true,
    );
    expect(playedUrls).toHaveLength(2);
    expect(playedUrls[1].volume).toBeCloseTo(0.4, 5);

    // ミュート時は強制でも再生しない
    retroAudio.muted = true;
    expect(retroAudio.play("button", { force: true })).toBe(false);
    expect(playedUrls).toHaveLength(2);

    // 全11種のMP3 + 2つのキャメルケースエイリアスを検証
    retroAudio.muted = false;
    retroAudio.resetThrottleForTest();
    const allKeys = [
      "alert",
      "bigwin",
      "button",
      "coin",
      "draw",
      "fanfare",
      "lose",
      "roulette-stop",
      "roulette-tick",
      "upgrade",
      "win",
      "rouletteTick",
      "rouletteStop",
    ] as const;

    for (const key of allKeys) {
      retroAudio.resetThrottleForTest();
      expect(retroAudio.play(key, { force: true })).toBe(true);
      expect(retroAudio.resolveSoundUrl(key)).toMatch(/\/sounds\/.+\.mp3$/);
    }
  });
});
