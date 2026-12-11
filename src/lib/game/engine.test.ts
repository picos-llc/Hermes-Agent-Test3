import { describe, expect, it } from "vitest";
import {
  AUTO_SENSOR_SYNC_COST,
  INITIAL_DEBT,
  INITIAL_YAKUZA_FUNDS,
  LUCKY_AUTO_CATCH_COST,
  MAX_MACHINES,
} from "./constants";
import {
  claimLuckyEvent,
  createInitialGameState,
  formatYen,
  getNextMachineCost,
  getUpgradeCost,
  isGameCleared,
  isUpgradeUnlocked,
  pickUpYen,
  playMachine,
  purchaseNewMachine,
  spawnLuckyEvent,
  tickGame,
  upgradeAutoSensorSync,
  upgradeLuckyAutoCatch,
  upgradeMachine,
} from "./engine";
import type { UpgradeKind } from "./types";

describe("Jankenman Core Engine", () => {
  it("初期状態は所持金10円・借金1000万円・闇金100億円・1号機のみ", () => {
    const state = createInitialGameState();
    expect(state.cash).toBe(10);
    expect(state.debt).toBe(INITIAL_DEBT);
    expect(state.yakuzaFunds).toBe(INITIAL_YAKUZA_FUNDS);
    expect(state.machines).toHaveLength(1);
    expect(state.machines[0].coinTier).toBe(0);
  });

  it("手持ちが10万円を超えると取り立てが発生し借金が減る", () => {
    const state = createInitialGameState();
    state.cash = 99_999;
    expect(pickUpYen(state, 1)).toMatchObject({
      amount: 100_000,
      remainingDebt: INITIAL_DEBT - 100_000,
    });
    expect(state.cash).toBe(0);
    expect(state.collectionCount).toBe(1);
  });

  it("新台は最大10台まで購入でき、2台目以降は初期状態から始まる", () => {
    const state = createInitialGameState();
    state.cash = 100_000_000_000;
    upgradeMachine(state, 1, "coinTier");
    expect(state.machines[0].coinTier).toBe(1);

    for (let i = 2; i <= MAX_MACHINES; i++) {
      const m = purchaseNewMachine(state);
      expect(m).not.toBeNull();
      expect(m?.coinTier).toBe(0);
      expect(m?.rouletteLevel).toBe(0);
    }
    expect(state.machines).toHaveLength(MAX_MACHINES);
    expect(getNextMachineCost(state)).toBeNull();
    expect(purchaseNewMachine(state)).toBeNull();
  });

  it("ラッキーイベントを手動クリック・魔改造で自動キャッチできる", () => {
    const state = createInitialGameState();
    spawnLuckyEvent(state, () => 0.1); // jackpot_cash
    expect(state.luckyEvent).not.toBeNull();

    const manual = claimLuckyEvent(state, false);
    expect(manual).not.toBeNull();
    expect(manual?.autoCollected).toBe(false);
    expect(state.luckyEventsClaimed).toBe(1);
    expect(state.cash).toBeGreaterThan(10);

    // 自動キャッチの魔改造
    state.cash = LUCKY_AUTO_CATCH_COST;
    expect(upgradeLuckyAutoCatch(state)).toBe(true);
    expect(state.luckyAutoCatchLevel).toBe(1);

    state.luckySpawnCooldownMs = 50;
    const tickRes = tickGame(state, 100, () => 0.1);
    expect(tickRes.luckyClaims).toHaveLength(1);
    expect(tickRes.luckyClaims[0].autoCollected).toBe(true);
  });

  it("基盤解析センサーをLv4まで強化すると100%次手を予測でき、手動で必ず勝てる", () => {
    const state = createInitialGameState();
    state.cash = 10_000_000;
    for (let i = 0; i < 4; i++) {
      expect(upgradeMachine(state, 1, "sensorLevel")).toBe(true);
    }
    const m = state.machines[0];
    expect(m.sensorLevel).toBe(4);
    expect(m.nextHint?.mode).toBe("predict");
    expect(m.nextHint?.accuracyPercent).toBe(100);

    const predicted = m.nextHint!.hand;
    const counter =
      predicted === "rock" ? "paper" : predicted === "scissors" ? "rock" : "scissors";
    const { result } = playMachine(state, 1, counter);
    expect(result?.outcome).toBe("win");
  });

  it("AIオート連動を搭載するとオート連打がセンサー予測を使って最適手を選ぶ", () => {
    const state = createInitialGameState();
    state.cash = 100_000_000;
    // オートLv1 & センサーLv4 を搭載
    expect(upgradeMachine(state, 1, "autoLevel")).toBe(true);
    for (let i = 0; i < 4; i++) {
      expect(upgradeMachine(state, 1, "sensorLevel")).toBe(true);
    }
    expect(upgradeAutoSensorSync(state, 1)).toBe(true);
    expect(state.machines[0].autoSensorSync).toBe(true);

    state.machines[0].autoCooldownMs = 10;
    const { plays } = tickGame(state, 50);
    expect(plays).toHaveLength(1);
    expect(plays[0].outcome).toBe("win");
  });

  it("段階アンロック: peakCashがコストの25%未満の未取得アップデートは非表示、超えると出現する", () => {
    const state = createInitialGameState();
    expect(state.peakCash).toBe(10);
    // ルーレットLv1(25円)は 25*0.25=6 <= 10 なので最初から表示
    expect(isUpgradeUnlocked(state.peakCash, 25, 0)).toBe(true);
    // 投入硬貨5円(120円)は 120*0.25=30 > 10 なので最初は非表示
    expect(isUpgradeUnlocked(state.peakCash, 120, 0)).toBe(false);

    // 1円を20枚拾ってpeakCash=30にするとアンロック
    for (let i = 0; i < 20; i++) pickUpYen(state, 1);
    expect(state.peakCash).toBe(30);
    expect(isUpgradeUnlocked(state.peakCash, 120, 0)).toBe(true);
    // すでにLv1以上ならpeakCashに関わらず表示
    expect(isUpgradeUnlocked(0, 1000, 1)).toBe(true);
  });

  it("金額フォーマットが億・万単位で正しく表示される", () => {
    expect(formatYen(1)).toBe("1円");
    expect(formatYen(100_000)).toBe("10万円");
    expect(formatYen(10_000_000)).toBe("1,000万円");
    expect(formatYen(10_000_000_000)).toBe("100億円");
  });

  it("バランスシミュレーション: ガチプレイヤー相当(センサー＋AI連動＋即投資)で約45〜65分でクリアできる", () => {
    const state = createInitialGameState();
    let seed = 42;
    const rng = () => {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return seed / 4294967296;
    };

    const upgradeOrder: UpgradeKind[] = [
      "rouletteLevel",
      "coinTier",
      "betCountLevel",
      "sensorLevel",
      "autoLevel",
      "comboLevel",
    ];

    const stepMs = 100;
    const maxSteps = (120 * 60 * 1000) / stepMs;

    for (let step = 0; step < maxSteps; step++) {
      if (isGameCleared(state)) break;

      // 文無しなら床の1円を拾う（1秒に3回）
      if (state.cash < 5 && step % 3 === 0) {
        pickUpYen(state, 1);
      }

      // 1号機を手動で回す（0.5秒に1回、センサーがあれば活用）
      if (state.machines[0].autoLevel === 0 && step % 5 === 0) {
        const m0 = state.machines[0];
        let hand: "rock" | "scissors" | "paper" | undefined;
        if (m0.nextHint?.mode === "predict") {
          hand =
            m0.nextHint.hand === "rock"
              ? "paper"
              : m0.nextHint.hand === "scissors"
                ? "rock"
                : "scissors";
        }
        playMachine(state, 1, hand, rng);
      }

      // ラッキーイベントが出たら2秒後にクリック
      if (state.luckyEvent && state.luckyEvent.remainingMs <= 8000) {
        claimLuckyEvent(state, false);
      }

      tickGame(state, stepMs, rng);

      // 2秒ごとに買えるものを積極投資
      if (step % 20 === 0) {
        if (
          state.luckyAutoCatchLevel === 0 &&
          state.cash >= LUCKY_AUTO_CATCH_COST
        ) {
          upgradeLuckyAutoCatch(state);
        }

        const nextMachineCost = getNextMachineCost(state);
        if (nextMachineCost !== null && state.cash >= nextMachineCost) {
          purchaseNewMachine(state);
        }

        for (const m of state.machines) {
          if (!m.autoSensorSync && m.autoLevel >= 1 && m.sensorLevel >= 1 && state.cash >= AUTO_SENSOR_SYNC_COST) {
            upgradeAutoSensorSync(state, m.id);
          }
          for (const kind of upgradeOrder) {
            const cost = getUpgradeCost(m, kind);
            if (cost !== null && state.cash >= cost) {
              upgradeMachine(state, m.id, kind);
            }
          }
        }
      }
    }

    const clearMinutes = state.elapsedMs / 60_000;
    console.log(
      `[Sim] Cleared=${isGameCleared(state)}, Time=${clearMinutes.toFixed(1)}min, Machines=${state.machines.length}, Debt=${state.debt}, YakuzaFunds=${state.yakuzaFunds}`,
    );

    expect(isGameCleared(state)).toBe(true);
    expect(clearMinutes).toBeGreaterThanOrEqual(40);
    expect(clearMinutes).toBeLessThanOrEqual(75);
  });
});
