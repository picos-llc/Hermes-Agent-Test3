// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { retroAudio } from "../game/audio";
import { FLOOR_COIN_MAGNET_RADIUS } from "../game/constants";
import { isGameCleared } from "../game/engine";
import { STORAGE_KEY_3D } from "../game/storage";
import type { Hand, UpgradeKind } from "../game/types";
import {
  cleanupStoreTimers,
  cloneGameState,
  gameAnimationBus,
  useGameStore,
} from "./useGameStore";

describe("Jankenman 3D Store & Bridge Hardening", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(window.HTMLMediaElement.prototype, "play").mockResolvedValue(
      undefined,
    );
    localStorage.clear();
    retroAudio.muted = true;
    useGameStore.getState().resetGame({ preserveMuted: false, openStory: false });
  });

  afterEach(() => {
    cleanupStoreTimers();
    vi.useRealTimers();
    vi.restoreAllMocks();
    retroAudio.muted = false;
  });

  it("1. Bridge #1: 手動ルーレットスピン中に tick() が回っても同一筐体のオート連打が rouletteChases を上書き破壊しない", () => {
    const store = useGameStore.getState();
    const setup = cloneGameState(store.game);
    setup.cash = 1_000_000;
    setup.debt = 0;
    setup.machines[0].autoLevel = 8;
    setup.machines[0].autoCooldownMs = 10;
    setup.machines[0].rouletteSkip = false;
    setup.machines[0].nextCpuHand = "scissors";
    useGameStore.setState({ game: setup });

    expect(useGameStore.getState().purchaseNewMachineAction()).toBe(true);
    const withTwo = cloneGameState(useGameStore.getState().game);
    withTwo.machines[0].autoCooldownMs = 10;
    withTwo.machines[0].nextCpuHand = "scissors";
    withTwo.machines[1].autoLevel = 8;
    withTwo.machines[1].autoCooldownMs = 10;
    withTwo.machines[1].nextCpuHand = "scissors";
    useGameStore.setState({ game: withTwo });

    const playOutcome = useGameStore.getState().playMachineAction(1, "rock");
    expect(playOutcome.ok).toBe(true);
    expect(playOutcome.result?.outcome).toBe("win");
    expect(useGameStore.getState().spinningMachineIds[1]).toBeDefined();

    const chaseBeforeTick = gameAnimationBus.rouletteChases[1];
    expect(chaseBeforeTick?.active).toBe(true);
    const expectedTargetWedge = chaseBeforeTick?.targetWedge;
    const m1PlaysWhileSpinning = useGameStore.getState().game.machines[0].totalPlays;

    // スピン中に tick(50) を複数回呼んでも1号機は自動発火せず chase.active が維持され、2号機のみ自動進行する
    useGameStore.getState().tick(50);
    useGameStore.getState().tick(50);

    expect(useGameStore.getState().spinningMachineIds[1]).toBeDefined();
    expect(gameAnimationBus.rouletteChases[1]?.active).toBe(true);
    expect(gameAnimationBus.rouletteChases[1]?.targetWedge).toBe(expectedTargetWedge);
    expect(useGameStore.getState().game.machines[0].totalPlays).toBe(
      m1PlaysWhileSpinning,
    );
    expect(useGameStore.getState().game.machines[1].totalPlays).toBeGreaterThan(0);

    // スピンタイマー完走後は通常どおりオート連打が再開する
    vi.runAllTimers();
    expect(useGameStore.getState().spinningMachineIds[1]).toBeUndefined();
    expect(gameAnimationBus.rouletteChases[1]?.active).toBe(false);

    useGameStore.getState().tick(50);
    expect(useGameStore.getState().game.machines[0].totalPlays).toBeGreaterThan(
      m1PlaysWhileSpinning,
    );
  });

  it("2. Bridge #2/#3: tick(NaN/Infinity) と不正 UpgradeKind が状態を NaN 汚染しない", () => {
    const before = useGameStore.getState().game;
    const elapsedBefore = before.elapsedMs;
    const floorCdBefore = before.floorCoinSpawnCooldownMs;

    useGameStore.getState().tick(Number.NaN);
    useGameStore.getState().tick(Number.POSITIVE_INFINITY);
    useGameStore.getState().tick(Number.NEGATIVE_INFINITY);

    const afterTick = useGameStore.getState().game;
    expect(afterTick.elapsedMs).toBe(elapsedBefore);
    expect(afterTick.floorCoinSpawnCooldownMs).toBe(floorCdBefore);
    expect(Number.isFinite(afterTick.luckySpawnCooldownMs)).toBe(true);

    const cashBefore = afterTick.cash;
    const upgraded = useGameStore
      .getState()
      .upgradeMachineAction(1, "invalidUpgradeKind" as UpgradeKind);
    expect(upgraded).toBe(false);
    expect(useGameStore.getState().game.cash).toBe(cashBefore);
  });

  it("3. Bridge Minor Hardening: interact() 厳密構文検証と modal/terminal 状態遷移ガード", () => {
    const bridge = window.__JANKEN_3D__;
    expect(bridge).toBeDefined();
    if (!bridge) return;

    // 不正フォーマットの button / floor_coin ターゲットを厳密拒否
    expect(bridge.interact("button:1:rock:extra")).toEqual({
      ok: false,
      reason: "invalid_button_id",
    });
    expect(bridge.interact("button::rock")).toEqual({
      ok: false,
      reason: "invalid_button_id",
    });
    expect(bridge.interact("floor_coin:")).toEqual({
      ok: false,
      reason: "invalid_coin_id",
    });
    expect(bridge.interact("floor_coin:   ")).toEqual({
      ok: false,
      reason: "invalid_coin_id",
    });

    // story モーダル表示中は openTerminal() / interact("terminal") を拒否し、モーダルを勝手に消さない
    useGameStore.getState().resetGame({ preserveMuted: false, openStory: true });
    expect(useGameStore.getState().uiMode).toBe("modal");
    expect(useGameStore.getState().activeModal).toBe("story");

    useGameStore.getState().openTerminal();
    expect(useGameStore.getState().uiMode).toBe("modal");
    expect(useGameStore.getState().activeModal).toBe("story");
    expect(bridge.interact("terminal")).toEqual({
      ok: false,
      reason: "modal_open",
    });

    // dismissModal() で story を閉じた後のみ terminal が開き、terminal 中の dismissModal() は無効果
    useGameStore.getState().dismissModal();
    expect(useGameStore.getState().uiMode).toBe("playing");
    expect(useGameStore.getState().activeModal).toBe("none");
    expect(useGameStore.getState().game.storySeen).toBe(true);

    expect(bridge.interact("terminal")).toEqual({ ok: true, kind: "terminal" });
    expect(useGameStore.getState().uiMode).toBe("terminal");

    useGameStore.getState().dismissModal();
    expect(useGameStore.getState().uiMode).toBe("terminal");

    useGameStore.getState().closeTerminal();
    expect(useGameStore.getState().uiMode).toBe("playing");
  });

  it("4. Bridge Hand検証 & N-02/N-03 Store回帰: playCabinet 不正手拒否・zero-cooldown NaN/0 tick無動作・クリア後手動敗北の永続維持", () => {
    const bridge = window.__JANKEN_3D__;
    expect(bridge).toBeDefined();
    if (!bridge) return;

    const initialCash = useGameStore.getState().game.cash;
    const initialYakuza = useGameStore.getState().game.yakuzaFunds;
    const initialPlays = useGameStore.getState().game.machines[0].totalPlays;

    expect(bridge.playCabinet(1, "spock" as unknown as Hand)).toEqual({
      ok: false,
      reason: "invalid_hand",
    });
    expect(
      useGameStore.getState().playMachineAction(1, "lizard" as unknown as Hand),
    ).toEqual({
      ok: false,
      reason: "invalid_hand",
    });
    expect(useGameStore.getState().game.cash).toBe(initialCash);
    expect(useGameStore.getState().game.yakuzaFunds).toBe(initialYakuza);
    expect(useGameStore.getState().game.machines[0].totalPlays).toBe(initialPlays);

    // Zero-cooldown store tick with NaN / -100 / 0 must be a complete no-op
    const zeroSetup = cloneGameState(useGameStore.getState().game);
    zeroSetup.cash = 5_000;
    zeroSetup.floorCoins = [];
    zeroSetup.floorCoinSpawnCooldownMs = 0;
    zeroSetup.luckyEvent = null;
    zeroSetup.luckySpawnCooldownMs = 0;
    zeroSetup.machines[0].autoLevel = 8;
    zeroSetup.machines[0].autoCooldownMs = 0;
    useGameStore.setState({ game: zeroSetup });

    useGameStore.getState().tick(Number.NaN);
    useGameStore.getState().tick(-100);
    useGameStore.getState().tick(0);

    const afterZeroTicks = useGameStore.getState().game;
    expect(afterZeroTicks.floorCoins).toHaveLength(0);
    expect(afterZeroTicks.luckyEvent).toBeNull();
    expect(afterZeroTicks.machines[0].totalPlays).toBe(0);
    expect(afterZeroTicks.elapsedMs).toBe(0);

    // Post-clear manual play loss via bridge keeps isGameCleared === true
    const clearedSetup = cloneGameState(useGameStore.getState().game);
    clearedSetup.cash = 5_000;
    clearedSetup.debt = 0;
    clearedSetup.yakuzaFunds = 0;
    clearedSetup.endingSeen = true;
    clearedSetup.machines[0].nextCpuHand = "paper";
    useGameStore.setState({
      game: clearedSetup,
      uiMode: "playing",
      activeModal: "none",
    });

    const lossOutcome = bridge.playCabinet(1, "rock");
    expect(lossOutcome.ok).toBe(true);
    expect(lossOutcome.result?.outcome).toBe("lose");
    expect(useGameStore.getState().game.yakuzaFunds).toBe(0);
    expect(isGameCleared(useGameStore.getState().game)).toBe(true);
  });

  it("5. T1-F01-1: uiMode が modal / terminal の間は tick() が至近距離の床小銭をマグネット回収せず、playing 復帰後に回収する", () => {
    useGameStore.getState().resetGame({ preserveMuted: false, openStory: true });
    expect(useGameStore.getState().uiMode).toBe("modal");
    expect(useGameStore.getState().activeModal).toBe("story");

    const pose = gameAnimationBus.livePlayerPose;
    const setup = cloneGameState(useGameStore.getState().game);
    setup.cash = 10;
    setup.totalPickedUpYen = 0;
    setup.floorCoins = [
      {
        id: 901,
        kind: "pile_5",
        value: 5,
        x: pose.x + 0.35,
        z: pose.z - 0.35,
        yaw: 0,
        spawnedAtMs: 0,
      },
    ];
    expect(Math.hypot(0.35, -0.35)).toBeLessThan(FLOOR_COIN_MAGNET_RADIUS);
    useGameStore.setState({ game: setup });

    // Story modal 表示中は複数回 tick() しても回収されない
    useGameStore.getState().tick(100);
    useGameStore.getState().tick(100);
    useGameStore.getState().tick(100);

    const duringStory = useGameStore.getState();
    expect(duringStory.uiMode).toBe("modal");
    expect(duringStory.game.cash).toBe(10);
    expect(duringStory.game.totalPickedUpYen).toBe(0);
    expect(duringStory.game.floorCoins.some((c) => c.id === 901)).toBe(true);

    // terminal モード中もマグネット回収されない
    useGameStore.getState().dismissModal();
    expect(useGameStore.getState().uiMode).toBe("playing");
    useGameStore.getState().openTerminal();
    expect(useGameStore.getState().uiMode).toBe("terminal");

    useGameStore.getState().tick(100);
    expect(useGameStore.getState().game.cash).toBe(10);
    expect(useGameStore.getState().game.totalPickedUpYen).toBe(0);
    expect(useGameStore.getState().game.floorCoins.some((c) => c.id === 901)).toBe(true);

    // playing に戻ると次の tick() で即マグネット回収される
    useGameStore.getState().closeTerminal();
    expect(useGameStore.getState().uiMode).toBe("playing");

    useGameStore.getState().tick(100);
    const afterPlayingTick = useGameStore.getState();
    expect(afterPlayingTick.game.cash).toBe(15);
    expect(afterPlayingTick.game.totalPickedUpYen).toBe(5);
    expect(afterPlayingTick.game.floorCoins.some((c) => c.id === 901)).toBe(false);
  });

  it("6. runEpoch increments strictly by +1 on resetGame and is never persisted to localStorage", () => {
    const epochBefore = useGameStore.getState().runEpoch;
    expect(Number.isInteger(epochBefore)).toBe(true);

    useGameStore.getState().resetGame({ preserveMuted: true, openStory: false });
    expect(useGameStore.getState().runEpoch).toBe(epochBefore + 1);

    useGameStore.getState().resetGame({ preserveMuted: false, openStory: true });
    expect(useGameStore.getState().runEpoch).toBe(epochBefore + 2);

    useGameStore.getState().saveNow();
    const rawSaved = localStorage.getItem(STORAGE_KEY_3D);
    expect(rawSaved).not.toBeNull();
    const parsed = JSON.parse(rawSaved ?? "{}") as Record<string, unknown>;
    expect("runEpoch" in parsed).toBe(false);
  });
});
