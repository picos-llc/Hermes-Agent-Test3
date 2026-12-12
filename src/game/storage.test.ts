// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { retroAudio } from "./audio";
import {
  AUTO_INTERVALS_MS,
  CABINET_SLOTS,
  MAX_FLOOR_COINS,
  PILLAR_OBSTACLE_BOXES,
  ROOM_WALK_BOUNDS,
  TERMINAL_OBSTACLE_BOX,
  TERMINAL_POSE,
} from "./constants";
import { createInitialGameState } from "./engine";
import {
  clearGameState,
  loadGameState,
  sanitizeLastResult,
  saveGameState,
  STORAGE_KEY_3D,
} from "./storage";

const LEGACY_2D_KEY = "jankenman_yakuza_revenge_save_v1";

describe("Jankenman 3D Storage Persistence", () => {
  beforeEach(() => {
    localStorage.clear();
    retroAudio.muted = false;
  });

  it("1. 3Dセーブキーでラウンドトリップ保存・復元し、retroAudio.muted と同期する", () => {
    const state = createInitialGameState(() => 0.25);
    state.cash = 123_456;
    state.peakCash = 500_000;
    state.debt = 9_500_000;
    state.yakuzaFunds = 9_999_000_000;
    state.machines[0].coinTier = 3;
    state.machines[0].rouletteLevel = 4;
    state.machines[0].rouletteSkip = true;
    state.floorCoins = [
      {
        id: 77,
        kind: "pile_5",
        value: 5,
        x: 0.5,
        z: 1.2,
        yaw: 1.1,
        spawnedAtMs: 3200,
      },
    ];
    state.luckyEvent = {
      id: 55,
      kind: "all_fever",
      orbitCenterX: 0,
      orbitCenterZ: -0.5,
      orbitHeight: 2.3,
      orbitRadius: 2.0,
      orbitAngle: 1.25,
      orbitSpeed: 1.1,
      remainingMs: 7500,
      maxMs: 10000,
      autoCatchRemainingMs: null,
    };
    state.playerPose = { x: -1.1, y: 1.52, z: 1.8, yaw: 0.9, pitch: -0.1 };
    state.muted = true;
    state.storySeen = true;

    saveGameState(state);
    const raw = localStorage.getItem(STORAGE_KEY_3D);
    expect(raw).not.toBeNull();
    expect(JSON.parse(raw!).saveVersion).toBe(1);

    retroAudio.muted = false;
    const loaded = loadGameState();
    expect(loaded.cash).toBe(123_456);
    expect(loaded.peakCash).toBe(500_000);
    expect(loaded.debt).toBe(9_500_000);
    expect(loaded.machines[0].coinTier).toBe(3);
    expect(loaded.machines[0].rouletteLevel).toBe(4);
    expect(loaded.machines[0].rouletteSkip).toBe(true);
    expect(loaded.floorCoins).toEqual(state.floorCoins);
    expect(loaded.luckyEvent).toEqual(state.luckyEvent);
    expect(loaded.playerPose).toEqual(state.playerPose);
    expect(loaded.muted).toBe(true);
    expect(retroAudio.muted).toBe(true);
  });

  it("2. 旧2Dセーブデータと完全に分離され、読み書き・初期化で2Dセーブを破壊しない", () => {
    const legacyPayload = JSON.stringify({
      cash: 999_999,
      debt: 1,
      yakuzaFunds: 1,
      machines: [{ id: 1, name: "1号機", coinTier: 5 }],
    });
    localStorage.setItem(LEGACY_2D_KEY, legacyPayload);

    const loaded = loadGameState();
    expect(loaded.cash).toBe(10);
    expect(loaded.floorCoins).toHaveLength(8);
    expect(loaded.playerPose).toEqual({
      x: 0,
      y: 1.52,
      z: 5.2,
      yaw: 0,
      pitch: -0.06,
    });
    expect(localStorage.getItem(LEGACY_2D_KEY)).toBe(legacyPayload);

    saveGameState(loaded);
    clearGameState();
    expect(localStorage.getItem(STORAGE_KEY_3D)).toBeNull();
    expect(localStorage.getItem(LEGACY_2D_KEY)).toBe(legacyPayload);
  });

  it("3. 破損JSON・必須配列欠落・NaNデータでも例外を出さず安全に初期状態へ復旧する", () => {
    localStorage.setItem(STORAGE_KEY_3D, "{broken_json");
    expect(loadGameState().cash).toBe(10);

    localStorage.setItem(
      STORAGE_KEY_3D,
      JSON.stringify({ cash: 500, debt: 1000, yakuzaFunds: 1000, machines: [] }),
    );
    expect(loadGameState().machines).toHaveLength(1);

    localStorage.setItem(
      STORAGE_KEY_3D,
      JSON.stringify({
        cash: null,
        debt: "bad",
        yakuzaFunds: 1000,
        machines: [{ id: 1 }],
      }),
    );
    const recovered = loadGameState();
    expect(recovered.cash).toBe(10);
    expect(recovered.machines).toHaveLength(1);
  });

  it("4. 範囲外レベル・床コイン上限・部屋境界外姿勢をクランプし、筐体/端末/柱の中から外へ押し出す", () => {
    const oobCoins = Array.from({ length: 20 }, (_, i) => ({
      id: i + 1,
      kind: "yen_1",
      value: 1,
      x: 999,
      z: -999,
      yaw: 0,
      spawnedAtMs: 0,
    }));

    localStorage.setItem(
      STORAGE_KEY_3D,
      JSON.stringify({
        cash: 1000,
        debt: 5000,
        yakuzaFunds: 5000,
        machines: [
          {
            id: 1,
            coinTier: -5,
            betCountLevel: 999,
            rouletteLevel: 99,
            autoLevel: 0,
            sensorLevel: 3,
            autoSensorSync: true,
            feverGauge: 500,
          },
        ],
        floorCoins: oobCoins,
        playerPose: { x: 999, y: 10, z: -999, yaw: 1.2, pitch: 10 },
      }),
    );

    const clamped = loadGameState();
    expect(clamped.machines[0].coinTier).toBe(0);
    expect(clamped.machines[0].betCountLevel).toBe(8);
    expect(clamped.machines[0].rouletteLevel).toBe(10);
    expect(clamped.machines[0].autoSensorSync).toBe(false);
    expect(clamped.machines[0].feverGauge).toBe(100);
    expect(clamped.floorCoins.length).toBeLessThanOrEqual(MAX_FLOOR_COINS);
    for (const c of clamped.floorCoins) {
      expect(c.x).toBeLessThanOrEqual(ROOM_WALK_BOUNDS.maxX);
      expect(c.z).toBeGreaterThanOrEqual(ROOM_WALK_BOUNDS.minZ);
    }
    expect(clamped.playerPose.x).toBeLessThanOrEqual(ROOM_WALK_BOUNDS.maxX);
    expect(clamped.playerPose.z).toBeGreaterThanOrEqual(ROOM_WALK_BOUNDS.minZ);
    expect(clamped.playerPose.y).toBe(ROOM_WALK_BOUNDS.eyeHeight);
    expect(clamped.playerPose.pitch).toBe(ROOM_WALK_BOUNDS.maxPitch);

    // 1号機の内部座標 -> 押し出し検証
    const m1 = CABINET_SLOTS[0];
    localStorage.setItem(
      STORAGE_KEY_3D,
      JSON.stringify({
        cash: 100,
        debt: 1000,
        yakuzaFunds: 1000,
        machines: [{ id: 1 }],
        playerPose: { x: m1.x, y: 1.52, z: m1.z, yaw: 0, pitch: 0 },
      }),
    );
    const pushedM1 = loadGameState().playerPose;
    expect(
      Math.abs(pushedM1.x - m1.x) >= m1.halfX ||
        Math.abs(pushedM1.z - m1.z) >= m1.halfZ,
    ).toBe(true);

    // 壁端末PCの内部座標 -> 押し出し検証
    localStorage.setItem(
      STORAGE_KEY_3D,
      JSON.stringify({
        cash: 100,
        debt: 1000,
        yakuzaFunds: 1000,
        machines: [{ id: 1 }],
        playerPose: { x: 2.1, y: 1.52, z: 2.75, yaw: 0, pitch: 0 },
      }),
    );
    const pushedTerm = loadGameState().playerPose;
    const insideTerminal =
      pushedTerm.x > TERMINAL_OBSTACLE_BOX.minX &&
      pushedTerm.x < TERMINAL_OBSTACLE_BOX.maxX &&
      pushedTerm.z > TERMINAL_OBSTACLE_BOX.minZ &&
      pushedTerm.z < TERMINAL_OBSTACLE_BOX.maxZ;
    expect(insideTerminal).toBe(false);

    // 構造柱の内部座標 -> 押し出し検証
    const pillar = PILLAR_OBSTACLE_BOXES[1];
    localStorage.setItem(
      STORAGE_KEY_3D,
      JSON.stringify({
        cash: 100,
        debt: 1000,
        yakuzaFunds: 1000,
        machines: [{ id: 1 }],
        playerPose: { x: 4.8, y: 1.52, z: 2.6, yaw: 0, pitch: 0 },
      }),
    );
    const pushedPillar = loadGameState().playerPose;
    const insidePillar =
      pushedPillar.x > pillar.minX &&
      pushedPillar.x < pillar.maxX &&
      pushedPillar.z > pillar.minZ &&
      pushedPillar.z < pillar.maxZ;
    expect(insidePillar).toBe(false);
  });

  it("5. F-07: 破損した lastResult を null に正規化し、-0 をすべて +0 へ変換する", () => {
    expect(sanitizeLastResult("bad")).toBeNull();
    expect(sanitizeLastResult([])).toBeNull();
    expect(sanitizeLastResult({ payout: null })).toBeNull();
    expect(
      sanitizeLastResult({
        machineId: 1,
        playerHand: "rock",
        cpuHand: "scissors",
        outcome: "win",
        bet: 10,
        rouletteIndex: -1, // win なのに -1 は不正
        rouletteWedgeValue: 1,
        rouletteBaseBoost: 1,
        rouletteMultiplier: 1,
        comboMultiplier: 1,
        feverMultiplier: 1,
        payout: 10,
        netProfit: 0,
        isAuto: false,
        timestamp: 100,
      }),
    ).toBeNull();

    const validLastResult = {
      machineId: 1,
      playerHand: "rock" as const,
      cpuHand: "scissors" as const,
      outcome: "win" as const,
      bet: 10,
      rouletteIndex: 2,
      rouletteWedgeValue: 2,
      rouletteBaseBoost: 1,
      rouletteMultiplier: 2,
      comboMultiplier: 1,
      feverMultiplier: 1,
      payout: 20,
      netProfit: 10,
      isAuto: false,
      timestamp: 1234,
    };

    const rawJsonWithNegativeZero = `{
      "cash": -0,
      "peakCash": -0,
      "debt": 1000,
      "yakuzaFunds": 1000,
      "totalRepaid": -0,
      "totalPickedUpYen": -0,
      "elapsedMs": -0,
      "machines": [
        { "id": 1, "lastResult": "bad" },
        { "id": 2, "lastResult": { "payout": null, "machineId": 2 } },
        { "id": 3, "lastResult": ${JSON.stringify(validLastResult)} }
      ],
      "floorCoins": [
        { "id": 1, "kind": "yen_1", "value": 1, "x": -0, "z": -0, "yaw": -0, "spawnedAtMs": -0 }
      ],
      "luckyEvent": {
        "id": 1,
        "kind": "jackpot_cash",
        "orbitCenterX": -0,
        "orbitCenterZ": -0,
        "orbitHeight": 2.3,
        "orbitRadius": 2.0,
        "orbitAngle": -0,
        "orbitSpeed": 1.0,
        "remainingMs": 5000,
        "maxMs": 10000
      },
      "playerPose": { "x": -0, "y": 1.52, "z": -0, "yaw": -0, "pitch": -0 }
    }`;

    localStorage.setItem(STORAGE_KEY_3D, rawJsonWithNegativeZero);
    const loaded = loadGameState();

    expect(loaded.machines[0].lastResult).toBeNull();
    expect(loaded.machines[1].lastResult).toBeNull();
    expect(loaded.machines[2].lastResult).toEqual(validLastResult);

    expect(Object.is(loaded.cash, -0)).toBe(false);
    expect(Object.is(loaded.totalRepaid, -0)).toBe(false);
    expect(Object.is(loaded.elapsedMs, -0)).toBe(false);
    expect(Object.is(loaded.floorCoins[0].x, -0)).toBe(false);
    expect(Object.is(loaded.floorCoins[0].z, -0)).toBe(false);
    expect(Object.is(loaded.floorCoins[0].yaw, -0)).toBe(false);
    expect(Object.is(loaded.floorCoins[0].spawnedAtMs, -0)).toBe(false);
    expect(Object.is(loaded.luckyEvent?.orbitAngle, -0)).toBe(false);
    expect(Object.is(loaded.playerPose.x, -0)).toBe(false);
    expect(Object.is(loaded.playerPose.z, -0)).toBe(false);
    expect(Object.is(loaded.playerPose.yaw, -0)).toBe(false);
    expect(Object.is(loaded.playerPose.pitch, -0)).toBe(false);
  });

  it("6. F-04(Storage): 10台稼働セーブ復元時に端末・1号機オフセンター座標が全パディングAABB外へ押し出される", () => {
    const r = ROOM_WALK_BOUNDS.playerRadius;
    const allObstacles = [
      ...PILLAR_OBSTACLE_BOXES,
      TERMINAL_OBSTACLE_BOX,
      ...CABINET_SLOTS.map((slot) => ({
        minX: slot.x - slot.halfX,
        maxX: slot.x + slot.halfX,
        minZ: slot.z - slot.halfZ,
        maxZ: slot.z + slot.halfZ,
      })),
    ];

    const poses = [
      { x: TERMINAL_POSE.x, y: 1.52, z: TERMINAL_POSE.z, yaw: 0, pitch: 0 },
      { x: -2.35, y: 1.52, z: 1.15, yaw: 0, pitch: 0 },
    ];

    for (const pose of poses) {
      localStorage.setItem(
        STORAGE_KEY_3D,
        JSON.stringify({
          cash: 1000,
          debt: 1000,
          yakuzaFunds: 1000,
          machines: Array.from({ length: 10 }, (_, idx) => ({ id: idx + 1 })),
          playerPose: pose,
        }),
      );
      const restored = loadGameState().playerPose;
      for (const box of allObstacles) {
        const insidePadded =
          restored.x > box.minX - r &&
          restored.x < box.maxX + r &&
          restored.z > box.minZ - r &&
          restored.z < box.maxZ + r;
        expect(insidePadded).toBe(false);
      }
    }
  });

  it("7. N-01/N-02: 重複1e20床コインIDで無限ループせず安全整数IDを割り当て、autoLevel>0の欠損autoCooldownMsを既定間隔で復元する", () => {
    const duplicateHugeCoins = [
      { id: 1e20, kind: "yen_1", value: 1, x: 0, z: 0, yaw: 0, spawnedAtMs: 0 },
      { id: 1e20, kind: "pile_5", value: 5, x: 0.5, z: 0.5, yaw: 0, spawnedAtMs: 0 },
      { id: Number.MAX_SAFE_INTEGER, kind: "pile_10", value: 10, x: -0.5, z: 0.5, yaw: 0, spawnedAtMs: 0 },
      { id: 1e20, kind: "yen_1", value: 1, x: 1.0, z: -0.5, yaw: 0, spawnedAtMs: 0 },
      { id: -0, kind: "yen_1", value: 1, x: -1.0, z: -0.5, yaw: 0, spawnedAtMs: 0 },
    ];

    localStorage.setItem(
      STORAGE_KEY_3D,
      JSON.stringify({
        cash: 1000,
        debt: 1000,
        yakuzaFunds: 1000,
        machines: [
          { id: 1, autoLevel: 4 },
          { id: 2, autoLevel: 6, autoCooldownMs: null },
          { id: 3, autoLevel: 0 },
          { id: 4, autoLevel: 2, autoCooldownMs: -0 },
        ],
        floorCoins: duplicateHugeCoins,
      }),
    );

    const loaded = loadGameState();
    expect(loaded.floorCoins).toHaveLength(5);
    const ids = loaded.floorCoins.map((c) => c.id);
    expect(new Set(ids).size).toBe(5);
    for (const id of ids) {
      expect(Number.isSafeInteger(id)).toBe(true);
      expect(id).toBeGreaterThanOrEqual(1);
      expect(id).toBeLessThanOrEqual(Number.MAX_SAFE_INTEGER);
      expect(Object.is(id, -0)).toBe(false);
    }

    expect(loaded.machines[0].autoCooldownMs).toBe(AUTO_INTERVALS_MS[4]);
    expect(loaded.machines[1].autoCooldownMs).toBe(AUTO_INTERVALS_MS[6]);
    expect(loaded.machines[2].autoCooldownMs).toBe(0);
    expect(Object.is(loaded.machines[2].autoCooldownMs, -0)).toBe(false);
    expect(loaded.machines[3].autoCooldownMs).toBe(0);
    expect(Object.is(loaded.machines[3].autoCooldownMs, -0)).toBe(false);
  });
});

