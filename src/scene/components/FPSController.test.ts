// @vitest-environment jsdom
import { act, createElement, StrictMode } from "react";
import { createRoot } from "react-dom/client";
import * as THREE from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { retroAudio } from "../../game/audio";
import {
  createInitialGameState,
  getLuckyMedalPosition,
} from "../../game/engine";
import {
  cleanupStoreTimers,
  cloneGameState,
  gameAnimationBus,
  type TargetedEntity,
  useGameStore,
} from "../../state/useGameStore";
import {
  CABINET_BUTTON_LOCAL_OFFSETS,
  CABINET_DIMENSIONS,
  CABINET_SLOTS,
  computeCabinetButtonWorldPosition,
  DEFAULT_PLAYER_POSE,
  RAYCAST_MEDAL_RANGE,
  RAYCAST_PICKUP_RANGE,
  ROOM_DIMENSIONS,
  TERMINAL_POSE,
} from "../layout";

const r3fTestState = {
  camera: new THREE.PerspectiveCamera(68, 1280 / 720, 0.08, 120),
  gl: { domElement: document.createElement("canvas") },
  scene: new THREE.Scene(),
  frameCallbacks: [] as Array<(state: unknown, delta: number) => void>,
};

vi.mock("@react-three/fiber", () => ({
  useThree: (selector: (state: typeof r3fTestState) => unknown) =>
    selector(r3fTestState),
  useFrame: (cb: (state: unknown, delta: number) => void) => {
    r3fTestState.frameCallbacks.push(cb);
  },
}));

import { FloorCoins3D } from "./FloorCoins3D";
import {
  canUseTerminalKeyEFallback,
  FPSController,
  isPlayerInFrontOfCabinet,
  isPlayerInFrontOfTerminal,
  isTerminalWithinPickupRange,
  reconcileNonPlayingTarget,
  reconcilePlayingTarget,
  resolveCabinetIdForHotkey,
  resolveTargetFromHits,
  type TargetRaycastHit,
} from "./FPSController";

function buildWallTerminalRaycastRig(): {
  root: THREE.Group;
  screen: THREE.Mesh;
  bezel: THREE.Mesh;
  desk: THREE.Mesh;
  keyboard: THREE.Mesh;
  mouse: THREE.Mesh;
  partition: THREE.Mesh;
  dispose: () => void;
} {
  const root = new THREE.Group();
  root.position.set(TERMINAL_POSE.x, TERMINAL_POSE.y, TERMINAL_POSE.z);
  root.rotation.set(0, TERMINAL_POSE.rotY, 0);

  const geometries: THREE.BufferGeometry[] = [];
  const material = new THREE.MeshBasicMaterial();

  const makeBox = (
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    interactable: boolean,
  ): THREE.Mesh => {
    const geo = new THREE.BoxGeometry(w, h, d);
    geometries.push(geo);
    const mesh = new THREE.Mesh(geo, material);
    mesh.position.set(x, y, z);
    mesh.layers.enable(1);
    if (interactable) {
      mesh.userData.interactTarget = { kind: "terminal" } as const;
    }
    return mesh;
  };

  // Matches WallTerminalPC.tsx: partition is Layer-1 occluder with isTerminalPartition (no interactTarget)
  const partition = makeBox(0.84, 2.24, 0.12, 0, 1.12, -0.2, false);
  partition.userData.isTerminalPartition = true;
  const desk = makeBox(0.82, 0.05, 0.4, 0, 0.74, 0.04, true);

  const monitorGroup = new THREE.Group();
  monitorGroup.position.set(0, TERMINAL_POSE.interactY, -0.02);
  monitorGroup.rotation.set(-0.08, 0, 0);

  const bezel = makeBox(0.58, 0.44, 0.14, 0, 0, 0, true);
  const screenGeo = new THREE.PlaneGeometry(0.5, 0.36);
  geometries.push(screenGeo);
  const screen = new THREE.Mesh(screenGeo, material);
  screen.position.set(0, 0, 0.072);
  screen.layers.enable(1);
  screen.userData.interactTarget = { kind: "terminal" } as const;
  monitorGroup.add(bezel, screen);

  const keyboard = makeBox(0.38, 0.025, 0.14, -0.06, 0.78, 0.15, true);
  const mouse = makeBox(0.07, 0.022, 0.1, 0.21, 0.78, 0.15, true);

  root.add(partition, desk, monitorGroup, keyboard, mouse);
  root.updateMatrixWorld(true);

  return {
    root,
    screen,
    bezel,
    desk,
    keyboard,
    mouse,
    partition,
    dispose: () => {
      for (const geo of geometries) geo.dispose();
      material.dispose();
    },
  };
}

function raycastTerminal(
  rig: ReturnType<typeof buildWallTerminalRaycastRig>,
  origin: THREE.Vector3,
  aimPoint: THREE.Vector3,
): THREE.Intersection[] {
  const raycaster = new THREE.Raycaster();
  raycaster.layers.set(1);
  raycaster.near = 0.05;
  raycaster.far = RAYCAST_MEDAL_RANGE;
  const dir = aimPoint.clone().sub(origin).normalize();
  raycaster.set(origin, dir);
  return raycaster.intersectObject(rig.root, true);
}

describe("FPSController pure target resolution & store reconciliation", () => {
  beforeEach(() => {
    vi.spyOn(window.HTMLMediaElement.prototype, "play").mockResolvedValue(
      undefined,
    );
    localStorage.clear();
    retroAudio.muted = true;
    useGameStore.getState().resetGame({ preserveMuted: false, openStory: false });
  });

  afterEach(() => {
    cleanupStoreTimers();
    vi.restoreAllMocks();
    retroAudio.muted = false;
  });

  it("blocks WallTerminalPC targeting from spawn even when mesh edge hit.distance < 3.2m, and allows approach poses", () => {
    const rig = buildWallTerminalRaycastRig();
    const game = createInitialGameState(() => 0.5);

    try {
      const spawnPose = {
        x: DEFAULT_PLAYER_POSE.x,
        y: DEFAULT_PLAYER_POSE.y,
        z: DEFAULT_PLAYER_POSE.z,
      };
      expect(isTerminalWithinPickupRange(spawnPose)).toBe(false);

      // Aiming directly at TERMINAL_POSE center from spawn hits screen/bezel at < 3.2m surface distance,
      // yet resolveTargetFromHits MUST reject it because 3D distance to TERMINAL_POSE exceeds 3.2m.
      const spawnOrigin = new THREE.Vector3(spawnPose.x, spawnPose.y, spawnPose.z);
      const terminalCenter = new THREE.Vector3(
        TERMINAL_POSE.x,
        TERMINAL_POSE.interactY,
        TERMINAL_POSE.z,
      );
      const spawnHits = raycastTerminal(rig, spawnOrigin, terminalCenter);
      expect(spawnHits.length).toBeGreaterThan(0);
      expect(spawnHits[0].distance).toBeLessThan(RAYCAST_PICKUP_RANGE);
      expect(resolveTargetFromHits(spawnHits, game, spawnPose)).toBeNull();

      // Even hitting the nearest edge of desk/partition from spawn stays blocked
      const deskWorld = rig.desk.getWorldPosition(new THREE.Vector3());
      const spawnDeskHits = raycastTerminal(rig, spawnOrigin, deskWorld);
      expect(spawnDeskHits.length).toBeGreaterThan(0);
      expect(resolveTargetFromHits(spawnDeskHits, game, spawnPose)).toBeNull();

      // Standing behind the steel partition within 3.2m hits partition (Layer-1 occluder) and returns null
      const behindPose = { x: 2.9, y: 1.52, z: 2.35 };
      expect(isTerminalWithinPickupRange(behindPose)).toBe(true);
      const behindHits = raycastTerminal(
        rig,
        new THREE.Vector3(behindPose.x, behindPose.y, behindPose.z),
        terminalCenter,
      );
      expect(behindHits.length).toBeGreaterThan(0);
      expect(behindHits[0].object).toBe(rig.partition);
      expect(resolveTargetFromHits(behindHits, game, behindPose)).toBeNull();

      // Approach poses target screen, bezel, desk, keyboard, and mouse cleanly
      const approachPoses = [
        { x: 1.0, y: 1.52, z: 3.4 },
        { x: 1.189, y: 1.52, z: 3.4 },
        { x: 1.3, y: 1.52, z: 3.55 },
      ];
      const frontMeshes = [
        rig.screen,
        rig.bezel,
        rig.desk,
        rig.keyboard,
        rig.mouse,
      ];

      for (const pose of approachPoses) {
        expect(isTerminalWithinPickupRange(pose)).toBe(true);
        const origin = new THREE.Vector3(pose.x, pose.y, pose.z);
        for (const mesh of frontMeshes) {
          const aim = mesh.getWorldPosition(new THREE.Vector3());
          const hits = raycastTerminal(rig, origin, aim);
          expect(hits.length).toBeGreaterThan(0);
          expect(resolveTargetFromHits(hits, game, pose)).toEqual({
            kind: "terminal",
          });
        }
      }
    } finally {
      rig.dispose();
    }
  });

  it("handles button, floor_coin, golden_medal ranges and occlusion in resolveTargetFromHits", () => {
    const game = createInitialGameState(() => 0.5);
    const coin = game.floorCoins[0];

    const occluder = new THREE.Mesh();
    const buttonMesh = new THREE.Mesh();
    buttonMesh.userData.interactTarget = {
      kind: "button",
      machineId: 1,
      hand: "rock",
    };
    const medalMesh = new THREE.Mesh();
    medalMesh.userData.interactTarget = { kind: "golden_medal" };
    const coinPool = new THREE.Mesh();
    coinPool.userData.isFloorCoinPool = true;

    const occludedHits: TargetRaycastHit[] = [
      { distance: 1.1, object: occluder },
      { distance: 1.5, object: buttonMesh },
    ];
    expect(resolveTargetFromHits(occludedHits, game)).toBeNull();

    expect(
      resolveTargetFromHits(
        [{ distance: RAYCAST_PICKUP_RANGE, object: buttonMesh }],
        game,
      ),
    ).toEqual({ kind: "button", machineId: 1, hand: "rock" });
    expect(
      resolveTargetFromHits(
        [{ distance: RAYCAST_PICKUP_RANGE + 0.01, object: buttonMesh }],
        game,
      ),
    ).toBeNull();

    expect(
      resolveTargetFromHits(
        [{ distance: 1.8, object: coinPool, instanceId: 0 }],
        game,
      ),
    ).toEqual({ kind: "floor_coin", coinId: coin.id, value: coin.value });

    expect(
      resolveTargetFromHits(
        [{ distance: RAYCAST_MEDAL_RANGE, object: medalMesh }],
        game,
      ),
    ).toEqual({ kind: "golden_medal" });
    expect(
      resolveTargetFromHits(
        [{ distance: RAYCAST_MEDAL_RANGE + 0.1, object: medalMesh }],
        game,
      ),
    ).toBeNull();
  });

  it("reconciles targetedEntity immediately on next frame after rapid KeyE->Escape / openTerminal->closeTerminal / modal / reset transitions", async () => {
    const lastSentRef: { current: TargetedEntity } = { current: null };
    const terminalTarget: TargetedEntity = { kind: "terminal" };

    // Initial frame while aiming at terminal
    reconcilePlayingTarget(
      useGameStore.getState(),
      lastSentRef,
      terminalTarget,
      useGameStore.getState,
    );
    await Promise.resolve();
    expect(useGameStore.getState().targetedEntity).toEqual({ kind: "terminal" });

    // Rapid openTerminal() -> closeTerminal() within <16ms (no non-playing frame runs)
    useGameStore.getState().openTerminal();
    expect(useGameStore.getState().targetedEntity).toBeNull();
    useGameStore.getState().closeTerminal();
    expect(useGameStore.getState().uiMode).toBe("playing");
    expect(useGameStore.getState().targetedEntity).toBeNull();

    reconcilePlayingTarget(
      useGameStore.getState(),
      lastSentRef,
      terminalTarget,
      useGameStore.getState,
    );
    await Promise.resolve();
    expect(useGameStore.getState().targetedEntity).toEqual({ kind: "terminal" });

    // Rapid openModal("story") -> dismissModal() within <16ms
    useGameStore.getState().openModal("story");
    useGameStore.getState().dismissModal();
    reconcilePlayingTarget(
      useGameStore.getState(),
      lastSentRef,
      terminalTarget,
      useGameStore.getState,
    );
    await Promise.resolve();
    expect(useGameStore.getState().targetedEntity).toEqual({ kind: "terminal" });

    // Rapid requestReset() -> dismissModal() within <16ms
    useGameStore.getState().requestReset();
    useGameStore.getState().dismissModal();
    reconcilePlayingTarget(
      useGameStore.getState(),
      lastSentRef,
      terminalTarget,
      useGameStore.getState,
    );
    await Promise.resolve();
    expect(useGameStore.getState().targetedEntity).toEqual({ kind: "terminal" });

    // Rapid setUiMode("modal") -> setUiMode("playing")
    useGameStore.getState().setUiMode("modal");
    useGameStore.getState().setUiMode("playing");
    reconcilePlayingTarget(
      useGameStore.getState(),
      lastSentRef,
      terminalTarget,
      useGameStore.getState,
    );
    await Promise.resolve();
    expect(useGameStore.getState().targetedEntity).toEqual({ kind: "terminal" });

    // resetGame({ openStory: false }) clears targetedEntity synchronously without non-playing frame
    useGameStore.getState().resetGame({ preserveMuted: false, openStory: false });
    expect(useGameStore.getState().targetedEntity).toBeNull();
    reconcilePlayingTarget(
      useGameStore.getState(),
      lastSentRef,
      terminalTarget,
      useGameStore.getState,
    );
    await Promise.resolve();
    expect(useGameStore.getState().targetedEntity).toEqual({ kind: "terminal" });
  });

  it("guards stale microtasks against mode switches, pose snaps, and non-playing transitions", async () => {
    const lastSentRef: { current: TargetedEntity } = { current: null };
    const terminalTarget: TargetedEntity = { kind: "terminal" };

    // Case 1: playing frame queues microtask for terminal, then openTerminal() runs before microtask drains
    reconcilePlayingTarget(
      useGameStore.getState(),
      lastSentRef,
      terminalTarget,
      useGameStore.getState,
    );
    useGameStore.getState().openTerminal();
    await Promise.resolve();
    expect(useGameStore.getState().uiMode).toBe("terminal");
    expect(useGameStore.getState().targetedEntity).toBeNull();

    // Case 2: non-playing reconciliation clears both ref and stale store target
    useGameStore.setState({ targetedEntity: terminalTarget });
    lastSentRef.current = terminalTarget;
    reconcileNonPlayingTarget(
      useGameStore.getState(),
      lastSentRef,
      useGameStore.getState,
    );
    expect(lastSentRef.current).toBeNull();
    await Promise.resolve();
    expect(useGameStore.getState().targetedEntity).toBeNull();

    // Case 3: playing frame queues microtask for terminal, then pose snap clears lastSentRef before flush
    useGameStore.getState().closeTerminal();
    reconcilePlayingTarget(
      useGameStore.getState(),
      lastSentRef,
      terminalTarget,
      useGameStore.getState,
    );
    lastSentRef.current = null;
    await Promise.resolve();
    expect(useGameStore.getState().targetedEntity).toBeNull();
  });

  it("blocks side-edge raycast leaks at (3.10, 1.52, 2.30) across a dense 360x161 yaw/pitch sweep and rejects all behind-partition poses", () => {
    const rig = buildWallTerminalRaycastRig();
    const game = createInitialGameState(() => 0.5);

    try {
      const frontPoses = [
        { x: 1.0, y: 1.52, z: 3.4 },
        { x: 1.2, y: 1.52, z: 3.4 },
        { x: 1.3, y: 1.52, z: 3.55 },
        { x: 1.45, y: 1.52, z: 2.5 },
        { x: 0.3, y: 1.52, z: 5.05 },
        { x: 0.03, y: 1.52, z: 5.16 },
      ];
      for (const pose of frontPoses) {
        expect(isPlayerInFrontOfTerminal(pose)).toBe(true);
      }

      const behindPoses = [
        { x: 3.15, y: 1.52, z: 2.95 },
        { x: 3.15, y: 1.52, z: 2.75 },
        { x: 3.15, y: 1.52, z: 2.25 },
        { x: 2.7, y: 1.52, z: 3.72 },
        { x: 3.1, y: 1.52, z: 2.3 },
        { x: 2.9, y: 1.52, z: 2.35 },
        { x: 3.081, y: 1.52, z: 3.247 },
      ];
      for (const pose of behindPoses) {
        expect(isPlayerInFrontOfTerminal(pose)).toBe(false);
        expect(
          resolveTargetFromHits(
            [{ distance: 1.0, object: rig.desk }],
            game,
            pose,
          ),
        ).toBeNull();
      }

      expect(
        isPlayerInFrontOfTerminal({ x: Number.NaN, z: Number.NEGATIVE_INFINITY }),
      ).toBe(false);

      // Dense 1-deg yaw/pitch sweep at (3.10, 1.52, 2.30) must yield 0/57960 terminal leaks
      const sweepPose = { x: 3.1, y: 1.52, z: 2.3 };
      const origin = new THREE.Vector3(sweepPose.x, sweepPose.y, sweepPose.z);
      const sweepRaycaster = new THREE.Raycaster();
      sweepRaycaster.layers.set(1);
      sweepRaycaster.near = 0.05;
      sweepRaycaster.far = RAYCAST_MEDAL_RANGE;
      const dir = new THREE.Vector3();
      const euler = new THREE.Euler(0, 0, 0, "YXZ");
      let leakCount = 0;

      for (let yawDeg = 0; yawDeg < 360; yawDeg++) {
        const yawRad = (yawDeg * Math.PI) / 180;
        for (let pitchDeg = -80; pitchDeg <= 80; pitchDeg++) {
          const pitchRad = (pitchDeg * Math.PI) / 180;
          euler.set(pitchRad, yawRad, 0, "YXZ");
          dir.set(0, 0, -1).applyEuler(euler).normalize();
          sweepRaycaster.set(origin, dir);
          const hits = sweepRaycaster.intersectObject(rig.root, true);
          const resolved = resolveTargetFromHits(hits, game, sweepPose);
          if (resolved?.kind === "terminal") {
            leakCount += 1;
          }
        }
      }
      expect(leakCount).toBe(0);
    } finally {
      rig.dispose();
    }
  });

  it("guards KeyE fallback and mounted <FPSController /> against behind-partition poses, Cabinet #6 occlusion, and spawn while allowing front approaches", () => {
    const rig = buildWallTerminalRaycastRig();
    const cabinetSlot6 = CABINET_SLOTS[5];
    const cabinetGeo = new THREE.BoxGeometry(
      CABINET_DIMENSIONS.width,
      CABINET_DIMENSIONS.height,
      CABINET_DIMENSIONS.depth,
    );
    const cabinetMat = new THREE.MeshBasicMaterial();
    const cabinet6Mesh = new THREE.Mesh(cabinetGeo, cabinetMat);
    cabinet6Mesh.position.set(
      cabinetSlot6.x,
      CABINET_DIMENSIONS.height * 0.5,
      cabinetSlot6.z,
    );
    cabinet6Mesh.rotation.set(0, cabinetSlot6.rotY, 0);
    cabinet6Mesh.layers.enable(1);
    cabinet6Mesh.userData.cabinetId = 6;
    cabinet6Mesh.updateMatrixWorld(true);

    r3fTestState.scene.clear();
    r3fTestState.frameCallbacks.length = 0;
    r3fTestState.scene.add(rig.root, cabinet6Mesh);
    r3fTestState.camera = new THREE.PerspectiveCamera(68, 1280 / 720, 0.08, 120);
    r3fTestState.camera.rotation.order = "YXZ";

    // Deterministic clean floor state so KeyE does not collect a random floor coin
    const cleanSetup = cloneGameState(useGameStore.getState().game);
    cleanSetup.floorCoins = [];
    useGameStore.setState({ game: cleanSetup });

    (
      globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true;
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    const aimYawPitch = (
      from: { x: number; y: number; z: number },
      to: { x: number; y: number; z: number },
    ) => {
      const dx = to.x - from.x;
      const dy = to.y - from.y;
      const dz = to.z - from.z;
      const horiz = Math.hypot(dx, dz);
      return {
        yaw: Math.atan2(-dx, -dz),
        pitch: Math.atan2(dy, horiz),
      };
    };

    const terminalCenter = {
      x: TERMINAL_POSE.x,
      y: TERMINAL_POSE.interactY,
      z: TERMINAL_POSE.z,
    };

    const raycaster = new THREE.Raycaster();
    raycaster.layers.set(1);
    raycaster.near = 0.05;
    raycaster.far = RAYCAST_MEDAL_RANGE;

    const getCenterHits = (pose: {
      x: number;
      y: number;
      z: number;
      yaw: number;
      pitch: number;
    }) => {
      r3fTestState.camera.position.set(pose.x, pose.y, pose.z);
      r3fTestState.camera.rotation.set(pose.pitch, pose.yaw, 0, "YXZ");
      r3fTestState.camera.updateMatrixWorld(true);
      raycaster.setFromCamera(new THREE.Vector2(0, 0), r3fTestState.camera);
      return raycaster.intersectObjects([rig.root, cabinet6Mesh], true);
    };

    try {
      act(() => {
        root.render(createElement(StrictMode, null, createElement(FPSController)));
      });

      // 1. All walkable behind-partition poses: pure helper AND real KeyE refuse to open Terminal
      const walkableBehindPoses = [
        { x: 3.15, y: 1.52, z: 2.95 },
        { x: 3.15, y: 1.52, z: 2.75 },
        { x: 3.15, y: 1.52, z: 2.25 },
        { x: 2.7, y: 1.52, z: 3.72 },
        { x: 3.1, y: 1.52, z: 2.3 },
      ];
      for (const base of walkableBehindPoses) {
        const aimed = aimYawPitch(base, terminalCenter);
        for (const pitch of [aimed.pitch, -0.06]) {
          const pose = { ...base, yaw: aimed.yaw, pitch };
          const hits = getCenterHits(pose);
          expect(
            resolveTargetFromHits(hits, useGameStore.getState().game, pose),
          ).toBeNull();
          expect(
            canUseTerminalKeyEFallback(
              r3fTestState.scene,
              r3fTestState.camera,
              pose,
              hits,
            ),
          ).toBe(false);

          act(() => {
            useGameStore.getState().setPlayerPose(pose);
            window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyE" }));
          });
          expect(useGameStore.getState().uiMode).toBe("playing");
          expect(useGameStore.getState().targetedEntity).toBeNull();
        }
      }

      // 2. Cabinet #6 (1.629, 1.52, 1.20) facing East (yaw = -pi/2) at both eye-level pitch=0 and faceplate pitch=-0.35
      for (const pitch of [0, -0.35]) {
        const cab6FrontPose = {
          x: 1.629,
          y: 1.52,
          z: 1.2,
          yaw: -Math.PI / 2,
          pitch,
        };
        const cab6Hits = getCenterHits(cab6FrontPose);
        if (pitch < 0) {
          expect(cab6Hits.length).toBeGreaterThan(0);
          expect(cab6Hits[0].object).toBe(cabinet6Mesh);
        }
        expect(
          canUseTerminalKeyEFallback(
            r3fTestState.scene,
            r3fTestState.camera,
            cab6FrontPose,
            cab6Hits,
          ),
        ).toBe(false);
        act(() => {
          useGameStore.getState().setPlayerPose(cab6FrontPose);
          window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyE" }));
        });
        expect(useGameStore.getState().uiMode).toBe("playing");
      }

      // Behind Cabinet #6 looking directly toward Terminal through Cabinet #6 (dot ~ 1, occluded by Layer-1 cabinet)
      const behindCab6Base = { x: 2.35, y: 1.52, z: 0.45 };
      const behindCab6Aim = aimYawPitch(behindCab6Base, terminalCenter);
      const behindCab6Pose = { ...behindCab6Base, ...behindCab6Aim };
      const behindCab6Hits = getCenterHits(behindCab6Pose);
      expect(behindCab6Hits.length).toBeGreaterThan(0);
      expect(behindCab6Hits[0].object).toBe(cabinet6Mesh);
      expect(
        canUseTerminalKeyEFallback(
          r3fTestState.scene,
          r3fTestState.camera,
          behindCab6Pose,
          behindCab6Hits,
        ),
      ).toBe(false);
      act(() => {
        useGameStore.getState().setPlayerPose(behindCab6Pose);
        window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyE" }));
      });
      expect(useGameStore.getState().uiMode).toBe("playing");

      // 3. Spawn (0, 1.52, 5.20) aimed at terminal stays blocked for both raycast and KeyE
      const spawnAim = aimYawPitch(DEFAULT_PLAYER_POSE, terminalCenter);
      const spawnPose = {
        x: DEFAULT_PLAYER_POSE.x,
        y: DEFAULT_PLAYER_POSE.y,
        z: DEFAULT_PLAYER_POSE.z,
        ...spawnAim,
      };
      const spawnHits = getCenterHits(spawnPose);
      expect(
        resolveTargetFromHits(spawnHits, useGameStore.getState().game, spawnPose),
      ).toBeNull();
      expect(
        canUseTerminalKeyEFallback(
          r3fTestState.scene,
          r3fTestState.camera,
          spawnPose,
          spawnHits,
        ),
      ).toBe(false);
      act(() => {
        useGameStore.getState().setPlayerPose(spawnPose);
        window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyE" }));
      });
      expect(useGameStore.getState().uiMode).toBe("playing");

      // 4. Unobstructed front approach poses: pure helper AND mounted KeyE open Terminal cleanly
      const frontApproaches = [
        { x: 1.0, y: 1.52, z: 3.4 },
        { x: 1.2, y: 1.52, z: 3.4 },
        { x: 1.3, y: 1.52, z: 3.55 },
        { x: 1.45, y: 1.52, z: 2.5 },
      ];
      for (const base of frontApproaches) {
        const aimed = aimYawPitch(base, terminalCenter);
        const aimedPose = { ...base, ...aimed };
        const aimedHits = getCenterHits(aimedPose);
        expect(
          resolveTargetFromHits(aimedHits, useGameStore.getState().game, aimedPose),
        ).toEqual({ kind: "terminal" });
        expect(
          canUseTerminalKeyEFallback(
            r3fTestState.scene,
            r3fTestState.camera,
            aimedPose,
            aimedHits,
          ),
        ).toBe(true);

        // Horizontal eye-level pitch (-0.06) relies on KeyE proximity fallback (passes over bezel onto partition/void)
        const horizPose = { ...base, yaw: aimed.yaw, pitch: -0.06 };
        const horizHits = getCenterHits(horizPose);
        expect(
          canUseTerminalKeyEFallback(
            r3fTestState.scene,
            r3fTestState.camera,
            horizPose,
            horizHits,
          ),
        ).toBe(true);

        // Mounted <FPSController /> KeyE opens terminal at both aimed and horizontal eye-level pitch
        for (const pitch of [aimed.pitch, -0.06]) {
          act(() => {
            useGameStore.getState().setPlayerPose({ ...base, yaw: aimed.yaw, pitch });
            window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyE" }));
          });
          expect(useGameStore.getState().uiMode).toBe("terminal");
          act(() => {
            useGameStore.getState().closeTerminal();
          });
          expect(useGameStore.getState().uiMode).toBe("playing");
        }
      }
    } finally {
      act(() => {
        root.unmount();
      });
      container.remove();
      r3fTestState.scene.clear();
      r3fTestState.frameCallbacks.length = 0;
      cabinetGeo.dispose();
      cabinetMat.dispose();
      rig.dispose();
    }
  });

  it("prevents F-01 stale targetedEntity bypass on ceiling/floor look and 9m displacement for terminal, button, and golden_medal", async () => {
    const rig = buildWallTerminalRaycastRig();
    const disposables: Array<{ dispose: () => void }> = [];
    const worldMat = new THREE.MeshBasicMaterial();
    disposables.push(worldMat);

    // Full CasinoRoom floor/ceiling (non-Layer-1) + Layer-1 walls
    const floorGeo = new THREE.PlaneGeometry(
      ROOM_DIMENSIONS.width,
      ROOM_DIMENSIONS.depth,
    );
    disposables.push(floorGeo);
    const floorMesh = new THREE.Mesh(floorGeo, worldMat);
    floorMesh.rotation.x = -Math.PI / 2;

    const ceilingGeo = new THREE.PlaneGeometry(
      ROOM_DIMENSIONS.width,
      ROOM_DIMENSIONS.depth,
    );
    disposables.push(ceilingGeo);
    const ceilingMesh = new THREE.Mesh(ceilingGeo, worldMat);
    ceilingMesh.rotation.x = Math.PI / 2;
    ceilingMesh.position.y = ROOM_DIMENSIONS.height;

    const wallNSGeo = new THREE.PlaneGeometry(
      ROOM_DIMENSIONS.width,
      ROOM_DIMENSIONS.height,
    );
    const wallEWGeo = new THREE.PlaneGeometry(
      ROOM_DIMENSIONS.depth,
      ROOM_DIMENSIONS.height,
    );
    disposables.push(wallNSGeo, wallEWGeo);

    const northWall = new THREE.Mesh(wallNSGeo, worldMat);
    northWall.position.set(0, ROOM_DIMENSIONS.height * 0.5, -ROOM_DIMENSIONS.depth * 0.5);
    northWall.layers.enable(1);

    const southWall = new THREE.Mesh(wallNSGeo, worldMat);
    southWall.position.set(0, ROOM_DIMENSIONS.height * 0.5, ROOM_DIMENSIONS.depth * 0.5);
    southWall.rotation.y = Math.PI;
    southWall.layers.enable(1);

    const westWall = new THREE.Mesh(wallEWGeo, worldMat);
    westWall.position.set(-ROOM_DIMENSIONS.width * 0.5, ROOM_DIMENSIONS.height * 0.5, 0);
    westWall.rotation.y = Math.PI / 2;
    westWall.layers.enable(1);

    const eastWall = new THREE.Mesh(wallEWGeo, worldMat);
    eastWall.position.set(ROOM_DIMENSIONS.width * 0.5, ROOM_DIMENSIONS.height * 0.5, 0);
    eastWall.rotation.y = -Math.PI / 2;
    eastWall.layers.enable(1);

    // Cabinet #1 chassis + 3 buttons matching App.tsx M2CabinetStandboxes
    const slot1 = CABINET_SLOTS[0];
    const cab1Group = new THREE.Group();
    cab1Group.position.set(slot1.x, slot1.y, slot1.z);
    cab1Group.rotation.set(0, slot1.rotY, 0);

    const chassisShape = new THREE.Shape();
    chassisShape.moveTo(-0.28, 0);
    chassisShape.lineTo(0.22, 0);
    chassisShape.lineTo(0.22, 0.815);
    chassisShape.lineTo(0.3, 0.815);
    chassisShape.lineTo(0.3, 0.85);
    chassisShape.lineTo(0.14, 0.85);
    chassisShape.lineTo(0.14, 1.48);
    chassisShape.lineTo(-0.28, 1.48);
    chassisShape.closePath();
    const cabGeo = new THREE.ExtrudeGeometry(chassisShape, {
      steps: 1,
      depth: 0.54,
      bevelEnabled: false,
    });
    cabGeo.translate(0, 0, -0.27);
    cabGeo.rotateY(-Math.PI / 2);
    cabGeo.computeVertexNormals();

    const btnGeo = new THREE.CylinderGeometry(0.034, 0.038, 0.028, 16);
    disposables.push(cabGeo, btnGeo);

    const cabChassis = new THREE.Mesh(cabGeo, worldMat);
    cabChassis.layers.enable(1);
    cabChassis.userData.cabinetId = 1;
    cab1Group.add(cabChassis);

    for (const hand of ["rock", "scissors", "paper"] as const) {
      const offset = CABINET_BUTTON_LOCAL_OFFSETS[hand];
      const btn = new THREE.Mesh(btnGeo, worldMat);
      btn.position.set(offset.lx, offset.ly, offset.lz);
      btn.layers.enable(1);
      btn.userData.cabinetId = 1;
      btn.userData.interactTarget = { kind: "button", machineId: 1, hand };
      cab1Group.add(btn);
    }

    // GoldenMedal3D hit sphere matching GoldenMedal3D.tsx
    const medalGeo = new THREE.SphereGeometry(0.42, 12, 10);
    disposables.push(medalGeo);
    const medalMesh = new THREE.Mesh(medalGeo, worldMat);
    medalMesh.layers.enable(1);
    medalMesh.userData.interactTarget = { kind: "golden_medal" } as const;

    // FloorCoins3D InstancedMesh matching FloorCoins3D.tsx
    const coinGeo = new THREE.CylinderGeometry(0.085, 0.085, 0.02, 14);
    disposables.push(coinGeo);
    const coinPool = new THREE.InstancedMesh(coinGeo, worldMat, 1);
    coinPool.layers.enable(1);
    coinPool.userData.isFloorCoinPool = true;
    const coinDummy = new THREE.Object3D();
    coinDummy.position.set(-2.5, 0.095, 4.3);
    coinDummy.rotation.set(0.52, 0, 0);
    coinDummy.updateMatrix();
    coinPool.setMatrixAt(0, coinDummy.matrix);
    coinPool.count = 1;
    coinPool.instanceMatrix.needsUpdate = true;
    coinPool.computeBoundingSphere();

    r3fTestState.scene.clear();
    r3fTestState.frameCallbacks.length = 0;
    r3fTestState.scene.add(
      floorMesh,
      ceilingMesh,
      northWall,
      southWall,
      westWall,
      eastWall,
      rig.root,
      cab1Group,
      medalMesh,
      coinPool,
    );
    r3fTestState.scene.updateMatrixWorld(true);

    r3fTestState.camera = new THREE.PerspectiveCamera(68, 1280 / 720, 0.08, 120);
    r3fTestState.camera.rotation.order = "YXZ";
    const dom = r3fTestState.gl.domElement;
    dom.getBoundingClientRect = () =>
      ({
        left: 0,
        top: 0,
        right: 1280,
        bottom: 720,
        width: 1280,
        height: 720,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      }) as DOMRect;
    document.body.appendChild(dom);

    let pointerLockTarget: Element | null = null;
    const origPointerLockDesc = Object.getOwnPropertyDescriptor(
      document,
      "pointerLockElement",
    );
    Object.defineProperty(document, "pointerLockElement", {
      configurable: true,
      get: () => pointerLockTarget,
    });

    const setPointerLock = (locked: boolean) => {
      pointerLockTarget = locked ? dom : null;
      document.dispatchEvent(new Event("pointerlockchange"));
    };

    const dispatchLockedMouseMove = (movementY: number) => {
      const ev = new MouseEvent("mousemove", { bubbles: true });
      Object.defineProperty(ev, "movementX", { value: 0 });
      Object.defineProperty(ev, "movementY", { value: movementY });
      document.dispatchEvent(ev);
    };

    const dispatchUnlockedDrag = (deltaY: number) => {
      const startX = 640;
      const startY = 360;
      dom.dispatchEvent(
        new MouseEvent("pointerdown", {
          bubbles: true,
          button: 0,
          clientX: startX,
          clientY: startY,
        }),
      );
      window.dispatchEvent(
        new MouseEvent("pointermove", {
          bubbles: true,
          button: 0,
          clientX: startX,
          clientY: startY + deltaY,
        }),
      );
      window.dispatchEvent(
        new MouseEvent("pointerup", {
          bubbles: true,
          button: 0,
          clientX: startX,
          clientY: startY + deltaY,
        }),
      );
    };

    const dispatchLockedClick = () => {
      dom.dispatchEvent(
        new MouseEvent("pointerdown", {
          bubbles: true,
          button: 0,
          clientX: 640,
          clientY: 360,
        }),
      );
    };

    const advanceFrame = async (dt = 1 / 60) => {
      act(() => {
        for (const cb of r3fTestState.frameCallbacks) {
          cb({ camera: r3fTestState.camera, scene: r3fTestState.scene }, dt);
        }
      });
      await act(async () => {
        await Promise.resolve();
      });
    };

    const aimYawPitch = (
      from: { x: number; y: number; z: number },
      to: { x: number; y: number; z: number },
    ) => {
      const dx = to.x - from.x;
      const dy = to.y - from.y;
      const dz = to.z - from.z;
      return {
        yaw: Math.atan2(-dx, -dz),
        pitch: Math.atan2(dy, Math.hypot(dx, dz)),
      };
    };

    const cleanGame = cloneGameState(useGameStore.getState().game);
    cleanGame.floorCoins = [
      {
        id: 901,
        kind: "yen_1",
        value: 1,
        x: -2.5,
        z: 4.3,
        yaw: 0,
        spawnedAtMs: 0,
      },
    ];
    cleanGame.cash = 1000;
    cleanGame.luckyEvent = {
      id: 77,
      kind: "jackpot_cash",
      orbitCenterX: 0,
      orbitCenterZ: -1.0,
      orbitHeight: 2.35,
      orbitRadius: 1.8,
      orbitAngle: Math.PI * 0.5,
      orbitSpeed: 0,
      remainingMs: 8000,
      maxMs: 10_000,
      autoCatchRemainingMs: null,
    };
    useGameStore.setState({ game: cleanGame });

    const medalPos = getLuckyMedalPosition(cleanGame.luckyEvent);
    medalMesh.position.set(medalPos.x, medalPos.y, medalPos.z);
    medalMesh.updateMatrixWorld(true);

    (
      globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true;
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    const terminalCenter = {
      x: TERMINAL_POSE.x,
      y: TERMINAL_POSE.interactY,
      z: TERMINAL_POSE.z,
    };
    const rockBtnPos = computeCabinetButtonWorldPosition(slot1, "rock");

    try {
      act(() => {
        root.render(createElement(StrictMode, null, createElement(FPSController)));
      });

      // 1A. Terminal: PointerLock mousemove to ceiling & floor WITHOUT advancing frame
      const termPose = {
        x: 1.2,
        y: 1.52,
        z: 3.4,
        ...aimYawPitch({ x: 1.2, y: 1.52, z: 3.4 }, terminalCenter),
      };
      for (const movementY of [-1200, 1200]) {
        act(() => {
          setPointerLock(true);
          useGameStore.getState().setPlayerPose(termPose);
        });
        await advanceFrame();
        expect(useGameStore.getState().targetedEntity).toEqual({
          kind: "terminal",
        });

        act(() => {
          dispatchLockedMouseMove(movementY);
          // Do NOT advance frame: store.targetedEntity is still stale { kind: "terminal" }
          window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyE" }));
          window.dispatchEvent(new KeyboardEvent("keydown", { code: "Space" }));
          dispatchLockedClick();
        });
        expect(useGameStore.getState().uiMode).toBe("playing");
        setPointerLock(false);
      }

      // 1B. Terminal: unlocked drag to ceiling & floor WITHOUT advancing frame
      for (const dragY of [-350, 350]) {
        act(() => {
          useGameStore.getState().setPlayerPose(termPose);
        });
        await advanceFrame();
        expect(useGameStore.getState().targetedEntity).toEqual({
          kind: "terminal",
        });

        act(() => {
          dispatchUnlockedDrag(dragY);
          window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyE" }));
          window.dispatchEvent(new KeyboardEvent("keydown", { code: "Space" }));
        });
        expect(useGameStore.getState().uiMode).toBe("playing");
      }

      // 1C. Button: PointerLock mousemove to floor & unlocked drag to ceiling WITHOUT advancing frame
      const btnOrigin = { x: -1.629, y: 1.52, z: 1.24 };
      const btnPose = { ...btnOrigin, ...aimYawPitch(btnOrigin, rockBtnPos) };
      act(() => {
        setPointerLock(true);
        useGameStore.getState().setPlayerPose(btnPose);
      });
      await advanceFrame();
      expect(useGameStore.getState().targetedEntity).toEqual({
        kind: "button",
        machineId: 1,
        hand: "rock",
      });

      act(() => {
        dispatchLockedMouseMove(1200);
        dispatchLockedClick();
        window.dispatchEvent(new KeyboardEvent("keydown", { code: "Space" }));
        window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyE" }));
      });
      expect(useGameStore.getState().game.machines[0].totalPlays).toBe(0);
      setPointerLock(false);

      act(() => {
        useGameStore.getState().setPlayerPose(btnPose);
      });
      await advanceFrame();
      expect(useGameStore.getState().targetedEntity).toEqual({
        kind: "button",
        machineId: 1,
        hand: "rock",
      });
      act(() => {
        dispatchUnlockedDrag(-350);
        window.dispatchEvent(new KeyboardEvent("keydown", { code: "Space" }));
      });
      expect(useGameStore.getState().game.machines[0].totalPlays).toBe(0);

      // 1D. Golden Medal: PointerLock mousemove to ceiling & unlocked drag to floor WITHOUT advancing frame
      const medalOrigin = { x: 0, y: 1.52, z: 2.2 };
      const medalPose = { ...medalOrigin, ...aimYawPitch(medalOrigin, medalPos) };
      act(() => {
        setPointerLock(true);
        useGameStore.getState().setPlayerPose(medalPose);
      });
      await advanceFrame();
      expect(useGameStore.getState().targetedEntity).toEqual({
        kind: "golden_medal",
      });

      act(() => {
        dispatchLockedMouseMove(-1200);
        dispatchLockedClick();
        window.dispatchEvent(new KeyboardEvent("keydown", { code: "Space" }));
        window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyE" }));
      });
      expect(useGameStore.getState().game.luckyEventsClaimed).toBe(0);
      expect(useGameStore.getState().game.luckyEvent).not.toBeNull();
      setPointerLock(false);

      act(() => {
        useGameStore.getState().setPlayerPose(medalPose);
      });
      await advanceFrame();
      act(() => {
        dispatchUnlockedDrag(400);
        window.dispatchEvent(new KeyboardEvent("keydown", { code: "Space" }));
      });
      expect(useGameStore.getState().game.luckyEventsClaimed).toBe(0);

      // 1D-bis. Floor Coin: PointerLock mousemove to ceiling & unlocked drag to floor WITHOUT advancing frame
      const coinOrigin = { x: -0.5, y: 1.52, z: 4.3 };
      const coinPose = {
        ...coinOrigin,
        ...aimYawPitch(coinOrigin, { x: -2.5, y: 0.095, z: 4.3 }),
      };
      act(() => {
        setPointerLock(true);
        useGameStore.getState().setPlayerPose(coinPose);
      });
      await advanceFrame();
      expect(useGameStore.getState().targetedEntity).toEqual({
        kind: "floor_coin",
        coinId: 901,
        value: 1,
      });

      act(() => {
        dispatchLockedMouseMove(-1200);
        dispatchLockedClick();
        window.dispatchEvent(new KeyboardEvent("keydown", { code: "Space" }));
        window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyE" }));
      });
      expect(useGameStore.getState().game.floorCoins).toHaveLength(1);
      expect(useGameStore.getState().game.cash).toBe(1000);
      setPointerLock(false);

      // 1E. Move player >9m away + pitch to ceiling before useFrame updates store.targetedEntity
      const farPose = { x: -6.0, y: 1.52, z: -4.5, yaw: 0, pitch: 1.35 };
      const staleCases: Array<{ pose: typeof termPose; target: TargetedEntity }> = [
        { pose: btnPose, target: { kind: "button", machineId: 1, hand: "rock" } },
        { pose: medalPose, target: { kind: "golden_medal" } },
        { pose: coinPose, target: { kind: "floor_coin", coinId: 901, value: 1 } },
        { pose: termPose, target: { kind: "terminal" } },
      ];
      for (const item of staleCases) {
        act(() => {
          setPointerLock(true);
          useGameStore.getState().setPlayerPose(item.pose);
        });
        await advanceFrame();
        expect(useGameStore.getState().targetedEntity).toEqual(item.target);

        // Simulate instant pre-useFrame displacement >9m away + ceiling pitch (store.targetedEntity remains stale)
        act(() => {
          gameAnimationBus.livePlayerPose = { ...farPose };
          r3fTestState.camera.position.set(farPose.x, farPose.y, farPose.z);
          r3fTestState.camera.rotation.set(farPose.pitch, farPose.yaw, 0, "YXZ");
          r3fTestState.camera.updateMatrixWorld(true);
          window.dispatchEvent(new KeyboardEvent("keydown", { code: "Space" }));
          window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyE" }));
          window.dispatchEvent(new KeyboardEvent("keydown", { code: "Digit1" }));
          dispatchLockedClick();
        });
        expect(useGameStore.getState().uiMode).toBe("playing");
        expect(useGameStore.getState().game.machines[0].totalPlays).toBe(0);
        expect(useGameStore.getState().game.floorCoins).toHaveLength(1);
        expect(useGameStore.getState().game.luckyEventsClaimed).toBe(0);
        setPointerLock(false);
      }
    } finally {
      if (origPointerLockDesc) {
        Object.defineProperty(document, "pointerLockElement", origPointerLockDesc);
      } else {
        delete (document as unknown as Record<string, unknown>)
          .pointerLockElement;
      }
      act(() => {
        root.unmount();
      });
      dom.remove();
      container.remove();
      r3fTestState.scene.clear();
      r3fTestState.frameCallbacks.length = 0;
      for (const item of disposables) item.dispose();
      rig.dispose();
    }
  });

  it("exempts ONLY userData.isTerminalPartition in canUseTerminalKeyEFallback and rejects non-partition walls/cabinets behind terminal plane", () => {
    const rig = buildWallTerminalRaycastRig();
    const adjacentGeo = new THREE.BoxGeometry(0.45, 1.8, 0.45);
    const adjacentMat = new THREE.MeshBasicMaterial();
    const adjacentCabinet = new THREE.Mesh(adjacentGeo, adjacentMat);
    // Placed behind the terminal plane (localZ < 0) past the North edge of the terminal
    adjacentCabinet.position.set(2.415, 1.35, 2.349);
    adjacentCabinet.layers.enable(1);
    adjacentCabinet.userData.cabinetId = 9;
    adjacentCabinet.updateMatrixWorld(true);

    r3fTestState.scene.clear();
    r3fTestState.frameCallbacks.length = 0;
    r3fTestState.scene.add(rig.root, adjacentCabinet);
    r3fTestState.camera = new THREE.PerspectiveCamera(68, 1280 / 720, 0.08, 120);
    r3fTestState.camera.rotation.order = "YXZ";

    const cleanGame = cloneGameState(useGameStore.getState().game);
    cleanGame.floorCoins = [];
    useGameStore.setState({ game: cleanGame });

    (
      globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true;
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    const raycaster = new THREE.Raycaster();
    raycaster.layers.set(1);
    raycaster.near = 0.05;
    raycaster.far = RAYCAST_MEDAL_RANGE;

    const getCenterHits = (pose: {
      x: number;
      y: number;
      z: number;
      yaw: number;
      pitch: number;
    }) => {
      r3fTestState.camera.position.set(pose.x, pose.y, pose.z);
      r3fTestState.camera.rotation.set(pose.pitch, pose.yaw, 0, "YXZ");
      r3fTestState.camera.updateMatrixWorld(true);
      raycaster.setFromCamera(new THREE.Vector2(0, 0), r3fTestState.camera);
      return raycaster.intersectObjects([rig.root, adjacentCabinet], true);
    };

    const aimYawPitch = (
      from: { x: number; y: number; z: number },
      to: { x: number; y: number; z: number },
    ) => {
      const dx = to.x - from.x;
      const dy = to.y - from.y;
      const dz = to.z - from.z;
      return {
        yaw: Math.atan2(-dx, -dz),
        pitch: Math.atan2(dy, Math.hypot(dx, dz)),
      };
    };

    try {
      act(() => {
        root.render(createElement(StrictMode, null, createElement(FPSController)));
      });

      // 1. Front horizontal -0.06 approach hitting WallTerminalPC's partition (isTerminalPartition === true) opens Terminal
      const frontBase = { x: 1.45, y: 1.52, z: 2.5 };
      const termCenter = {
        x: TERMINAL_POSE.x,
        y: TERMINAL_POSE.interactY,
        z: TERMINAL_POSE.z,
      };
      const horizPose = {
        ...frontBase,
        yaw: aimYawPitch(frontBase, termCenter).yaw,
        pitch: -0.06,
      };
      const partHits = getCenterHits(horizPose);
      expect(partHits.length).toBeGreaterThan(0);
      expect(partHits[0].object).toBe(rig.partition);
      expect(partHits[0].object.userData.isTerminalPartition).toBe(true);
      expect(
        resolveTargetFromHits(partHits, useGameStore.getState().game, horizPose),
      ).toBeNull();
      expect(
        canUseTerminalKeyEFallback(
          r3fTestState.scene,
          r3fTestState.camera,
          horizPose,
          partHits,
        ),
      ).toBe(true);

      act(() => {
        useGameStore.getState().setPlayerPose(horizPose);
        window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyE" }));
      });
      expect(useGameStore.getState().uiMode).toBe("terminal");
      act(() => {
        useGameStore.getState().closeTerminal();
      });
      expect(useGameStore.getState().uiMode).toBe("playing");

      // 2. Front approach aiming past North edge onto non-partition cabinet OR wall behind terminal plane (dot >= 0.65, dist <= termDist + 0.35) MUST be rejected
      const clampedFront = { x: 1.189, y: 1.52, z: 2.5 };
      const edgeAim = aimYawPitch(clampedFront, {
        x: 2.415,
        y: 1.35,
        z: 2.349,
      });
      const edgePose = { ...clampedFront, ...edgeAim };
      const edgeHits = getCenterHits(edgePose);
      expect(edgeHits.length).toBeGreaterThan(0);
      expect(edgeHits[0].object).toBe(adjacentCabinet);
      expect(edgeHits[0].object.userData.isTerminalPartition).toBeUndefined();
      const termDist = Math.hypot(
        TERMINAL_POSE.x - clampedFront.x,
        TERMINAL_POSE.z - clampedFront.z,
      );
      expect(edgeHits[0].distance).toBeLessThanOrEqual(termDist + 0.35);
      expect(
        canUseTerminalKeyEFallback(
          r3fTestState.scene,
          r3fTestState.camera,
          edgePose,
          edgeHits,
        ),
      ).toBe(false);

      // Explicitly verify even with isTerminalPartition = false on a non-partition wall behind terminal plane
      adjacentCabinet.userData.isTerminalPartition = false;
      expect(
        canUseTerminalKeyEFallback(
          r3fTestState.scene,
          r3fTestState.camera,
          edgePose,
          edgeHits,
        ),
      ).toBe(false);
      adjacentCabinet.userData.isTerminalPartition = undefined;

      act(() => {
        useGameStore.getState().setPlayerPose(edgePose);
        window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyE" }));
      });
      expect(useGameStore.getState().uiMode).toBe("playing");

      // 3. Steeply pitched up (+0.70 -> ceiling) or down (-1.20 -> concrete floor) inside 2.4m range (hits = []) MUST be rejected by KeyE fallback
      const nearFront = { x: 1.2, y: 1.52, z: 3.4 };
      const nearYaw = aimYawPitch(nearFront, termCenter).yaw;
      for (const badPitch of [0.7, -1.2]) {
        const badPose = { ...nearFront, yaw: nearYaw, pitch: badPitch };
        const badHits = getCenterHits(badPose);
        expect(badHits).toHaveLength(0);
        expect(
          canUseTerminalKeyEFallback(
            r3fTestState.scene,
            r3fTestState.camera,
            badPose,
            badHits,
          ),
        ).toBe(false);
        act(() => {
          useGameStore.getState().setPlayerPose(badPose);
          window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyE" }));
        });
        expect(useGameStore.getState().uiMode).toBe("playing");
      }
    } finally {
      act(() => {
        root.unmount();
      });
      container.remove();
      r3fTestState.scene.clear();
      r3fTestState.frameCallbacks.length = 0;
      adjacentGeo.dispose();
      adjacentMat.dispose();
      rig.dispose();
    }
  });

  it("Defect 1: syncs <FloorCoins3D /> InstancedMesh immediately on mount & synchronous store mutation and rejects stale/mismatched floor_coin hits", async () => {
    const r3f = await vi.importActual<typeof import("@react-three/fiber")>(
      "@react-three/fiber",
    );
    r3f.extend(THREE as unknown as Parameters<typeof r3f.extend>[0]);

    const setup = cloneGameState(useGameStore.getState().game);
    setup.cash = 1000;
    setup.totalPickedUpYen = 0;
    setup.floorCoins = [
      {
        id: 501,
        kind: "yen_1",
        value: 1,
        x: 0,
        z: 3.5,
        yaw: 0,
        spawnedAtMs: 0,
      },
      {
        id: 502,
        kind: "pile_10",
        value: 10,
        x: -6.5,
        z: -4.5,
        yaw: 0,
        spawnedAtMs: 0,
      },
    ];
    useGameStore.setState({ game: setup });

    r3fTestState.scene.clear();
    r3fTestState.frameCallbacks.length = 0;
    r3fTestState.camera = new THREE.PerspectiveCamera(68, 1280 / 720, 0.08, 120);
    r3fTestState.camera.rotation.order = "YXZ";

    const dom = r3fTestState.gl.domElement;
    dom.getBoundingClientRect = () =>
      ({
        left: 0,
        top: 0,
        right: 1280,
        bottom: 720,
        width: 1280,
        height: 720,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      }) as DOMRect;
    document.body.appendChild(dom);

    let pointerLockTarget: Element | null = null;
    const origPointerLockDesc = Object.getOwnPropertyDescriptor(
      document,
      "pointerLockElement",
    );
    Object.defineProperty(document, "pointerLockElement", {
      configurable: true,
      get: () => pointerLockTarget,
    });

    const fakeGl = {
      domElement: dom,
      render: () => {},
      setSize: () => {},
      setPixelRatio: () => {},
      dispose: () => {},
      shadowMap: { enabled: false, type: THREE.PCFShadowMap },
      xr: {
        enabled: false,
        isPresenting: false,
        addEventListener: () => {},
        removeEventListener: () => {},
        setAnimationLoop: () => {},
      },
    } as unknown as THREE.WebGLRenderer;

    const r3fRoot = r3f.createRoot(dom);
    await r3fRoot.configure({
      gl: fakeGl,
      camera: r3fTestState.camera,
      scene: r3fTestState.scene,
      size: { width: 1280, height: 720, top: 0, left: 0 },
      frameloop: "never",
      dpr: 1,
    });

    const advanceFrame = async (dt = 1 / 60) => {
      act(() => {
        for (const cb of r3fTestState.frameCallbacks) {
          cb({ camera: r3fTestState.camera, scene: r3fTestState.scene }, dt);
        }
      });
      await act(async () => {
        await Promise.resolve();
      });
    };

    try {
      await r3f.act(async () => {
        r3fRoot.render(
          createElement(
            StrictMode,
            null,
            createElement(FloorCoins3D),
            createElement(FPSController),
          ),
        );
      });

      const coinPool = r3fTestState.scene.getObjectByName(
        "floor-coins-pool",
      ) as THREE.InstancedMesh | undefined;
      expect(coinPool).toBeDefined();
      expect(coinPool?.isInstancedMesh).toBe(true);
      // Synced immediately in useLayoutEffect before any useFrame executes
      expect(coinPool?.count).toBe(2);
      expect(coinPool?.visible).toBe(true);

      // Pure resolveTargetFromHits guards against stale instanceId / hit.point / distant playerPose
      if (coinPool) {
        expect(
          resolveTargetFromHits(
            [
              {
                distance: 1.8,
                object: coinPool,
                instanceId: 1,
                point: new THREE.Vector3(0, 0.095, 3.5),
              },
            ],
            useGameStore.getState().game,
            { x: 0, y: 1.52, z: 4.9 },
          ),
        ).toBeNull();

        expect(
          resolveTargetFromHits(
            [
              {
                distance: 1.8,
                object: coinPool,
                instanceId: 0,
                point: new THREE.Vector3(0, 0.65, 3.5),
              },
            ],
            useGameStore.getState().game,
            { x: 0, y: 1.52, z: 4.9 },
          ),
        ).toBeNull();

        expect(
          resolveTargetFromHits(
            [{ distance: 1.8, object: coinPool, instanceId: 1 }],
            useGameStore.getState().game,
            { x: 0, y: 1.52, z: 4.9 },
          ),
        ).toBeNull();
      }

      const aimDx = 0 - 0;
      const aimDy = 0.095 - 1.52;
      const aimDz = 3.5 - 4.9;
      const aimPose = {
        x: 0,
        y: 1.52,
        z: 4.9,
        yaw: Math.atan2(-aimDx, -aimDz),
        pitch: Math.atan2(aimDy, Math.hypot(aimDx, aimDz)),
      };

      act(() => {
        pointerLockTarget = dom;
        document.dispatchEvent(new Event("pointerlockchange"));
        useGameStore.getState().setPlayerPose(aimPose);
      });
      await advanceFrame();
      expect(useGameStore.getState().targetedEntity).toEqual({
        kind: "floor_coin",
        coinId: 501,
        value: 1,
      });

      // Same-frame KeyE + locked pointerdown BEFORE useFrame runs:
      // KeyE collects 501, Zustand subscriber immediately syncs InstancedMesh to [502],
      // and pointerdown does NOT steal 502 from 10.3m away.
      act(() => {
        window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyE" }));
        dom.dispatchEvent(
          new MouseEvent("pointerdown", {
            bubbles: true,
            button: 0,
            clientX: 640,
            clientY: 360,
          }),
        );
      });

      const afterSameFrame = useGameStore.getState().game;
      expect(afterSameFrame.floorCoins).toHaveLength(1);
      expect(afterSameFrame.floorCoins[0].id).toBe(502);
      expect(afterSameFrame.cash).toBe(1001);
      expect(afterSameFrame.totalPickedUpYen).toBe(1);
      expect(coinPool?.count).toBe(1);
    } finally {
      if (origPointerLockDesc) {
        Object.defineProperty(
          document,
          "pointerLockElement",
          origPointerLockDesc,
        );
      } else {
        delete (document as unknown as Record<string, unknown>)
          .pointerLockElement;
      }
      await r3f.act(async () => {
        r3fRoot.unmount();
      });
      dom.remove();
      r3fTestState.scene.clear();
      r3fTestState.frameCallbacks.length = 0;
    }
  });

  it("Defect 2: syncs poseDirty before unlocked drag and capture-phase PointerLock mousemove after resetGame without clobbering active rotations", async () => {
    r3fTestState.scene.clear();
    r3fTestState.frameCallbacks.length = 0;
    r3fTestState.camera = new THREE.PerspectiveCamera(68, 1280 / 720, 0.08, 120);
    r3fTestState.camera.rotation.order = "YXZ";

    const dom = r3fTestState.gl.domElement;
    dom.getBoundingClientRect = () =>
      ({
        left: 0,
        top: 0,
        right: 1280,
        bottom: 720,
        width: 1280,
        height: 720,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      }) as DOMRect;
    document.body.appendChild(dom);

    let pointerLockTarget: Element | null = null;
    const origPointerLockDesc = Object.getOwnPropertyDescriptor(
      document,
      "pointerLockElement",
    );
    Object.defineProperty(document, "pointerLockElement", {
      configurable: true,
      get: () => pointerLockTarget,
    });

    (
      globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true;
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    const advanceFrame = async (dt = 1 / 60) => {
      act(() => {
        for (const cb of r3fTestState.frameCallbacks) {
          cb({ camera: r3fTestState.camera, scene: r3fTestState.scene }, dt);
        }
      });
      await act(async () => {
        await Promise.resolve();
      });
    };

    try {
      act(() => {
        root.render(createElement(StrictMode, null, createElement(FPSController)));
      });

      // 1. Aim at Cabinet #1 Rock button (yaw = pi/2, pitch = -0.97)
      act(() => {
        useGameStore.getState().setPlayerPose({
          x: -1.629,
          y: 1.52,
          z: 1.24,
          yaw: Math.PI / 2,
          pitch: -0.97,
        });
      });
      await advanceFrame();
      expect(r3fTestState.camera.rotation.y).toBeCloseTo(Math.PI / 2, 4);
      expect(r3fTestState.camera.rotation.x).toBeCloseTo(-0.97, 4);

      // resetGame sets poseDirty = true without calling onPoseSnap
      act(() => {
        useGameStore
          .getState()
          .resetGame({ preserveMuted: false, openStory: false });
      });
      expect(gameAnimationBus.poseDirty).toBe(true);

      // Unlocked drag before useFrame must apply delta relative to DEFAULT_PLAYER_POSE, NOT stale pre-reset quaternion
      act(() => {
        dom.dispatchEvent(
          new MouseEvent("pointerdown", {
            bubbles: true,
            button: 0,
            clientX: 640,
            clientY: 360,
          }),
        );
        window.dispatchEvent(
          new MouseEvent("pointermove", {
            bubbles: true,
            button: 0,
            clientX: 660,
            clientY: 360,
          }),
        );
        window.dispatchEvent(
          new MouseEvent("pointerup", {
            bubbles: true,
            button: 0,
            clientX: 660,
            clientY: 360,
          }),
        );
      });

      expect(gameAnimationBus.poseDirty).toBe(false);
      expect(gameAnimationBus.livePlayerPose.x).toBeCloseTo(
        DEFAULT_PLAYER_POSE.x,
        5,
      );
      expect(gameAnimationBus.livePlayerPose.y).toBeCloseTo(
        DEFAULT_PLAYER_POSE.y,
        5,
      );
      expect(gameAnimationBus.livePlayerPose.z).toBeCloseTo(
        DEFAULT_PLAYER_POSE.z,
        5,
      );
      expect(gameAnimationBus.livePlayerPose.yaw).toBeCloseTo(-0.08, 4);
      expect(gameAnimationBus.livePlayerPose.pitch).toBeCloseTo(-0.06, 4);

      await advanceFrame();
      expect(r3fTestState.camera.position.x).toBeCloseTo(0, 5);
      expect(r3fTestState.camera.position.y).toBeCloseTo(1.52, 5);
      expect(r3fTestState.camera.position.z).toBeCloseTo(5.2, 5);
      expect(r3fTestState.camera.rotation.y).toBeCloseTo(-0.08, 4);
      expect(r3fTestState.camera.rotation.x).toBeCloseTo(-0.06, 4);

      // Active drag when poseDirty === false preserves rotation (non-clobber)
      act(() => {
        dom.dispatchEvent(
          new MouseEvent("pointerdown", {
            bubbles: true,
            button: 0,
            clientX: 640,
            clientY: 360,
          }),
        );
        window.dispatchEvent(
          new MouseEvent("pointermove", {
            bubbles: true,
            button: 0,
            clientX: 650,
            clientY: 360,
          }),
        );
        window.dispatchEvent(
          new MouseEvent("pointerup", {
            bubbles: true,
            button: 0,
            clientX: 650,
            clientY: 360,
          }),
        );
      });
      expect(gameAnimationBus.livePlayerPose.yaw).toBeCloseTo(-0.12, 4);

      // 2. Capture-phase locked mousemove after resetGame before useFrame
      act(() => {
        pointerLockTarget = dom;
        document.dispatchEvent(new Event("pointerlockchange"));
        useGameStore.getState().setPlayerPose({
          x: -1.629,
          y: 1.52,
          z: 1.24,
          yaw: Math.PI / 2,
          pitch: -0.97,
        });
      });
      await advanceFrame();

      act(() => {
        useGameStore
          .getState()
          .resetGame({ preserveMuted: false, openStory: false });
      });
      expect(gameAnimationBus.poseDirty).toBe(true);

      act(() => {
        const ev = new MouseEvent("mousemove", { bubbles: true });
        Object.defineProperty(ev, "movementX", { value: 25 });
        Object.defineProperty(ev, "movementY", { value: 0 });
        document.dispatchEvent(ev);
      });

      expect(gameAnimationBus.poseDirty).toBe(false);
      await advanceFrame();
      expect(r3fTestState.camera.position.z).toBeCloseTo(5.2, 5);
      // 25 * 0.002 = 0.05 rad relative to DEFAULT_PLAYER_POSE.yaw = 0
      expect(r3fTestState.camera.rotation.y).toBeCloseTo(-0.05, 4);
      expect(r3fTestState.camera.rotation.x).toBeCloseTo(-0.06, 4);
    } finally {
      if (origPointerLockDesc) {
        Object.defineProperty(
          document,
          "pointerLockElement",
          origPointerLockDesc,
        );
      } else {
        delete (document as unknown as Record<string, unknown>)
          .pointerLockElement;
      }
      act(() => {
        root.unmount();
      });
      dom.remove();
      container.remove();
      r3fTestState.scene.clear();
      r3fTestState.frameCallbacks.length = 0;
    }
  });

  it("Defect 3: blocks Cab #6 chassis, +/-41 deg wall turns, and -0.35 floor misses in canUseTerminalKeyEFallback while keeping all 5 valid front poses", () => {
    const rig = buildWallTerminalRaycastRig();
    const disposables: Array<{ dispose: () => void }> = [];
    const worldMat = new THREE.MeshBasicMaterial();
    disposables.push(worldMat);

    // Full room 4 Layer-1 walls matching CasinoRoom.tsx
    const wallNSGeo = new THREE.PlaneGeometry(
      ROOM_DIMENSIONS.width,
      ROOM_DIMENSIONS.height,
    );
    const wallEWGeo = new THREE.PlaneGeometry(
      ROOM_DIMENSIONS.depth,
      ROOM_DIMENSIONS.height,
    );
    disposables.push(wallNSGeo, wallEWGeo);

    const northWall = new THREE.Mesh(wallNSGeo, worldMat);
    northWall.position.set(0, ROOM_DIMENSIONS.height * 0.5, -ROOM_DIMENSIONS.depth * 0.5);
    northWall.layers.enable(1);

    const southWall = new THREE.Mesh(wallNSGeo, worldMat);
    southWall.position.set(0, ROOM_DIMENSIONS.height * 0.5, ROOM_DIMENSIONS.depth * 0.5);
    southWall.rotation.y = Math.PI;
    southWall.layers.enable(1);

    const westWall = new THREE.Mesh(wallEWGeo, worldMat);
    westWall.position.set(-ROOM_DIMENSIONS.width * 0.5, ROOM_DIMENSIONS.height * 0.5, 0);
    westWall.rotation.y = Math.PI / 2;
    westWall.layers.enable(1);

    const eastWall = new THREE.Mesh(wallEWGeo, worldMat);
    eastWall.position.set(ROOM_DIMENSIONS.width * 0.5, ROOM_DIMENSIONS.height * 0.5, 0);
    eastWall.rotation.y = -Math.PI / 2;
    eastWall.layers.enable(1);

    // Cabinet #6 standbox matching App.tsx M2CabinetStandboxes
    const slot6 = CABINET_SLOTS[5];
    const cab6Group = new THREE.Group();
    cab6Group.position.set(slot6.x, slot6.y, slot6.z);
    cab6Group.rotation.set(0, slot6.rotY, 0);
    const chassisShape = new THREE.Shape();
    chassisShape.moveTo(-0.28, 0);
    chassisShape.lineTo(0.22, 0);
    chassisShape.lineTo(0.22, 0.815);
    chassisShape.lineTo(0.3, 0.815);
    chassisShape.lineTo(0.3, 0.85);
    chassisShape.lineTo(0.14, 0.85);
    chassisShape.lineTo(0.14, 1.48);
    chassisShape.lineTo(-0.28, 1.48);
    chassisShape.closePath();
    const cabGeo = new THREE.ExtrudeGeometry(chassisShape, {
      steps: 1,
      depth: 0.54,
      bevelEnabled: false,
    });
    cabGeo.translate(0, 0, -0.27);
    cabGeo.rotateY(-Math.PI / 2);
    cabGeo.computeVertexNormals();
    disposables.push(cabGeo);

    const cab6Chassis = new THREE.Mesh(cabGeo, worldMat);
    cab6Chassis.layers.enable(1);
    cab6Chassis.userData.cabinetId = 6;
    cab6Group.add(cab6Chassis);

    r3fTestState.scene.clear();
    r3fTestState.frameCallbacks.length = 0;
    r3fTestState.scene.add(
      northWall,
      southWall,
      westWall,
      eastWall,
      rig.root,
      cab6Group,
    );
    r3fTestState.scene.updateMatrixWorld(true);
    r3fTestState.camera = new THREE.PerspectiveCamera(68, 1280 / 720, 0.08, 120);
    r3fTestState.camera.rotation.order = "YXZ";

    // Seed 6 machines and empty floor coins
    const setup = createInitialGameState(() => 0.5);
    setup.cash = 1_000_000_000;
    setup.peakCash = 1_000_000_000;
    setup.floorCoins = [];
    setup.machines = Array.from({ length: 6 }, (_, i) => ({
      ...setup.machines[0],
      id: i + 1,
      name: `${i + 1}号機`,
    }));
    useGameStore.setState({ game: setup });

    (
      globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true;
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    const raycaster = new THREE.Raycaster();
    raycaster.layers.set(1);
    raycaster.near = 0.05;
    raycaster.far = RAYCAST_MEDAL_RANGE;

    const getCenterHits = (pose: {
      x: number;
      y: number;
      z: number;
      yaw: number;
      pitch: number;
    }) => {
      r3fTestState.camera.position.set(pose.x, pose.y, pose.z);
      r3fTestState.camera.rotation.set(pose.pitch, pose.yaw, 0, "YXZ");
      r3fTestState.camera.updateMatrixWorld(true);
      raycaster.setFromCamera(new THREE.Vector2(0, 0), r3fTestState.camera);
      return raycaster.intersectObjects(
        [northWall, southWall, westWall, eastWall, rig.root, cab6Group],
        true,
      );
    };

    const aimYawPitch = (
      from: { x: number; y: number; z: number },
      to: { x: number; y: number; z: number },
    ) => {
      const dx = to.x - from.x;
      const dy = to.y - from.y;
      const dz = to.z - from.z;
      return {
        yaw: Math.atan2(-dx, -dz),
        pitch: Math.atan2(dy, Math.hypot(dx, dz)),
      };
    };

    const terminalCenter = {
      x: TERMINAL_POSE.x,
      y: TERMINAL_POSE.interactY,
      z: TERMINAL_POSE.z,
    };

    try {
      act(() => {
        root.render(createElement(StrictMode, null, createElement(FPSController)));
      });

      // 1. (1.189, 1.52, 3.40) aimed directly at Cab #6 chassis (2.35, 1.25, 1.20) MUST NOT open Terminal
      const cab6AimBase = { x: 1.189, y: 1.52, z: 3.4 };
      const cab6AimPose = {
        ...cab6AimBase,
        ...aimYawPitch(cab6AimBase, { x: 2.35, y: 1.25, z: 1.2 }),
      };
      const cab6AimHits = getCenterHits(cab6AimPose);
      expect(cab6AimHits.length).toBeGreaterThan(0);
      expect(cab6AimHits[0].object.userData.cabinetId).toBe(6);
      expect(
        canUseTerminalKeyEFallback(
          r3fTestState.scene,
          r3fTestState.camera,
          cab6AimPose,
          cab6AimHits,
        ),
      ).toBe(false);
      act(() => {
        useGameStore.getState().setPlayerPose(cab6AimPose);
        window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyE" }));
      });
      expect(useGameStore.getState().uiMode).toBe("playing");

      // 2. +/- 0.72 rad (+/-41 deg) wall looks (pitch=0/-0.06) and -0.35 floor misses MUST NOT open Terminal
      for (const base of [
        { x: 1.2, y: 1.52, z: 3.4 },
        { x: 1.189, y: 1.52, z: 2.5 },
      ]) {
        const termYaw = aimYawPitch(base, terminalCenter).yaw;
        for (const yawOffset of [-0.72, 0.72]) {
          for (const pitch of [0, -0.06, -0.35]) {
            const pose = { ...base, yaw: termYaw + yawOffset, pitch };
            const hits = getCenterHits(pose);
            expect(
              canUseTerminalKeyEFallback(
                r3fTestState.scene,
                r3fTestState.camera,
                pose,
                hits,
              ),
            ).toBe(false);
            act(() => {
              useGameStore.getState().setPlayerPose(pose);
              window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyE" }));
            });
            expect(useGameStore.getState().uiMode).toBe("playing");
          }
        }
      }

      // 3. All 5 legitimate front poses at aimed, -0.06, and 0 pitch MUST open Terminal cleanly
      const validFrontPoses = [
        { x: 1.0, y: 1.52, z: 3.4 },
        { x: 1.189, y: 1.52, z: 3.4 },
        { x: 1.2, y: 1.52, z: 3.4 },
        { x: 1.3, y: 1.52, z: 3.55 },
        { x: 1.45, y: 1.52, z: 2.5 },
      ];
      for (const base of validFrontPoses) {
        const aimed = aimYawPitch(base, terminalCenter);
        for (const pitch of [aimed.pitch, -0.06, 0]) {
          const pose = { ...base, yaw: aimed.yaw, pitch };
          const hits = getCenterHits(pose);
          expect(
            canUseTerminalKeyEFallback(
              r3fTestState.scene,
              r3fTestState.camera,
              pose,
              hits,
            ),
          ).toBe(true);
          act(() => {
            useGameStore.getState().setPlayerPose(pose);
            window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyE" }));
          });
          expect(useGameStore.getState().uiMode).toBe("terminal");
          act(() => {
            useGameStore.getState().closeTerminal();
          });
          expect(useGameStore.getState().uiMode).toBe("playing");
        }
      }
    } finally {
      act(() => {
        root.unmount();
      });
      container.remove();
      r3fTestState.scene.clear();
      r3fTestState.frameCallbacks.length = 0;
      for (const d of disposables) d.dispose();
      rig.dispose();
    }
  });

  it("Defect 4: blocks ceiling/behind/occluded KeyE coin pickup and rayTarget failure fallthrough while allowing forward downward floor-coin pickup", async () => {
    const rig = buildWallTerminalRaycastRig();
    const disposables: Array<{ dispose: () => void }> = [];
    const mat = new THREE.MeshBasicMaterial();
    disposables.push(mat);

    const slot1 = CABINET_SLOTS[0];
    const cab1Group = new THREE.Group();
    cab1Group.position.set(slot1.x, slot1.y, slot1.z);
    cab1Group.rotation.set(0, slot1.rotY, 0);
    const btnGeo = new THREE.CylinderGeometry(0.034, 0.038, 0.028, 16);
    disposables.push(btnGeo);
    const offset = CABINET_BUTTON_LOCAL_OFFSETS.rock;
    const rockBtn = new THREE.Mesh(btnGeo, mat);
    rockBtn.position.set(offset.lx, offset.ly, offset.lz);
    rockBtn.layers.enable(1);
    rockBtn.userData.cabinetId = 1;
    rockBtn.userData.interactTarget = {
      kind: "button",
      machineId: 1,
      hand: "rock",
    } as const;
    cab1Group.add(rockBtn);

    // Layer-1 occluder wall to test LOS-blocked floor coin
    const blockerGeo = new THREE.BoxGeometry(0.9, 1.8, 0.16);
    disposables.push(blockerGeo);
    const blockerMesh = new THREE.Mesh(blockerGeo, mat);
    blockerMesh.position.set(4.0, 0.9, 1.2);
    blockerMesh.layers.enable(1);

    const coinGeo = new THREE.CylinderGeometry(0.085, 0.085, 0.02, 14);
    disposables.push(coinGeo);
    const coinPool = new THREE.InstancedMesh(coinGeo, mat, 3);
    coinPool.layers.enable(1);
    coinPool.userData.isFloorCoinPool = true;
    const dummy = new THREE.Object3D();
    const coinCoords: Array<[number, number]> = [
      [-0.5, 3.5], // 901: 1.414m front of (0.5, 4.5)
      [0.5, 5.89], // 902: 1.39m behind (0.5, 4.5) facing North
      [4.0, 0.5], // 903: behind blockerMesh at z=1.2 from (4.0, 1.9)
    ];
    coinCoords.forEach(([cx, cz], idx) => {
      dummy.position.set(cx, 0.095, cz);
      dummy.rotation.set(0.52, 0, 0);
      dummy.updateMatrix();
      coinPool.setMatrixAt(idx, dummy.matrix);
    });
    coinPool.count = 3;
    coinPool.instanceMatrix.needsUpdate = true;
    coinPool.computeBoundingSphere();

    r3fTestState.scene.clear();
    r3fTestState.frameCallbacks.length = 0;
    r3fTestState.scene.add(rig.root, cab1Group, blockerMesh, coinPool);
    r3fTestState.scene.updateMatrixWorld(true);
    r3fTestState.camera = new THREE.PerspectiveCamera(68, 1280 / 720, 0.08, 120);
    r3fTestState.camera.rotation.order = "YXZ";

    const dom = r3fTestState.gl.domElement;
    dom.getBoundingClientRect = () =>
      ({
        left: 0,
        top: 0,
        right: 1280,
        bottom: 720,
        width: 1280,
        height: 720,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      }) as DOMRect;
    document.body.appendChild(dom);

    let pointerLockTarget: Element | null = null;
    const origPointerLockDesc = Object.getOwnPropertyDescriptor(
      document,
      "pointerLockElement",
    );
    Object.defineProperty(document, "pointerLockElement", {
      configurable: true,
      get: () => pointerLockTarget,
    });

    const setup = cloneGameState(useGameStore.getState().game);
    setup.cash = 100;
    setup.floorCoins = [
      { id: 901, kind: "yen_1", value: 1, x: -0.5, z: 3.5, yaw: 0, spawnedAtMs: 0 },
      { id: 902, kind: "yen_1", value: 1, x: 0.5, z: 5.89, yaw: 0, spawnedAtMs: 0 },
      { id: 903, kind: "yen_1", value: 1, x: 4.0, z: 0.5, yaw: 0, spawnedAtMs: 0 },
    ];
    useGameStore.setState({ game: setup });

    (
      globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true;
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    const advanceFrame = async (dt = 1 / 60) => {
      act(() => {
        for (const cb of r3fTestState.frameCallbacks) {
          cb({ camera: r3fTestState.camera, scene: r3fTestState.scene }, dt);
        }
      });
      await act(async () => {
        await Promise.resolve();
      });
    };

    const aimYawPitch = (
      from: { x: number; y: number; z: number },
      to: { x: number; y: number; z: number },
    ) => {
      const dx = to.x - from.x;
      const dy = to.y - from.y;
      const dz = to.z - from.z;
      return {
        yaw: Math.atan2(-dx, -dz),
        pitch: Math.atan2(dy, Math.hypot(dx, dz)),
      };
    };

    try {
      act(() => {
        root.render(createElement(StrictMode, null, createElement(FPSController)));
      });

      // 1. Aim at Coin 901 (1.414m away) -> PointerLock mousemove to ceiling (+1.45) -> KeyE MUST NOT collect
      const playerCoinBase = { x: 0.5, y: 1.52, z: 4.5 };
      const aimCoin = aimYawPitch(playerCoinBase, { x: -0.5, y: 0.095, z: 3.5 });
      act(() => {
        pointerLockTarget = dom;
        document.dispatchEvent(new Event("pointerlockchange"));
        useGameStore.getState().setPlayerPose({ ...playerCoinBase, ...aimCoin });
      });
      await advanceFrame();
      expect(useGameStore.getState().targetedEntity).toEqual({
        kind: "floor_coin",
        coinId: 901,
        value: 1,
      });

      act(() => {
        const ev = new MouseEvent("mousemove", { bubbles: true });
        Object.defineProperty(ev, "movementX", { value: 0 });
        Object.defineProperty(ev, "movementY", { value: -1200 });
        document.dispatchEvent(ev);
        window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyE" }));
      });
      expect(useGameStore.getState().game.floorCoins).toHaveLength(3);
      expect(useGameStore.getState().game.cash).toBe(100);

      // 2. Looking downward at empty space in front while Coin 902 is 1.39m behind -> MUST NOT collect Coin 902
      act(() => {
        pointerLockTarget = null;
        document.dispatchEvent(new Event("pointerlockchange"));
        useGameStore.getState().setPlayerPose({
          x: 0.5,
          y: 1.52,
          z: 4.5,
          yaw: 0,
          pitch: -0.78,
        });
        window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyE" }));
      });
      expect(useGameStore.getState().game.floorCoins).toHaveLength(3);

      // 3. Coin 903 occluded behind Layer-1 wall -> KeyE MUST NOT collect Coin 903
      act(() => {
        useGameStore.getState().setPlayerPose({
          x: 4.0,
          y: 1.52,
          z: 1.9,
          yaw: 0,
          pitch: -0.78,
        });
        window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyE" }));
      });
      expect(useGameStore.getState().game.floorCoins).toHaveLength(3);

      // 4. Aim at Cab #1 Rock button with cash = 0 and a coin 1.36m behind -> KeyE MUST NOT fall through to collect coin
      const rockPos = computeCabinetButtonWorldPosition(slot1, "rock");
      const btnBase = { x: -1.629, y: 1.52, z: 1.24 };
      const btnPose = { ...btnBase, ...aimYawPitch(btnBase, rockPos) };
      const zeroCashGame = cloneGameState(useGameStore.getState().game);
      zeroCashGame.cash = 0;
      zeroCashGame.floorCoins = [
        ...zeroCashGame.floorCoins,
        { id: 904, kind: "yen_1", value: 1, x: -0.269, z: 1.24, yaw: 0, spawnedAtMs: 0 },
      ];
      useGameStore.setState({ game: zeroCashGame });
      act(() => {
        useGameStore.getState().setPlayerPose(btnPose);
        window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyE" }));
      });
      expect(useGameStore.getState().game.floorCoins).toHaveLength(4);
      expect(useGameStore.getState().uiMode).toBe("playing");

      // 5. Legitimate downward look (-0.78, slightly off-center so center ray misses tiny cylinder) at Coin 901 -> collects cleanly
      act(() => {
        useGameStore.getState().setPlayerPose({
          x: 0.5,
          y: 1.52,
          z: 4.5,
          yaw: aimCoin.yaw + 0.16,
          pitch: -0.78,
        });
        window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyE" }));
      });
      expect(
        useGameStore.getState().game.floorCoins.some((c) => c.id === 901),
      ).toBe(false);
      expect(useGameStore.getState().game.cash).toBe(1);
    } finally {
      if (origPointerLockDesc) {
        Object.defineProperty(
          document,
          "pointerLockElement",
          origPointerLockDesc,
        );
      } else {
        delete (document as unknown as Record<string, unknown>)
          .pointerLockElement;
      }
      act(() => {
        root.unmount();
      });
      dom.remove();
      container.remove();
      r3fTestState.scene.clear();
      r3fTestState.frameCallbacks.length = 0;
      for (const d of disposables) d.dispose();
      rig.dispose();
    }
  });

  it("Defect 5 (C2-01): guards Digit1/2/3 against floor, ceiling, facing-away, behind-cabinet, and Terminal aim while preserving valid front plays", async () => {
    const rig = buildWallTerminalRaycastRig();
    const disposables: Array<{ dispose: () => void }> = [];
    const mat = new THREE.MeshBasicMaterial();
    disposables.push(mat);

    const chassisShape = new THREE.Shape();
    chassisShape.moveTo(-0.28, 0);
    chassisShape.lineTo(0.22, 0);
    chassisShape.lineTo(0.22, 0.815);
    chassisShape.lineTo(0.3, 0.815);
    chassisShape.lineTo(0.3, 0.85);
    chassisShape.lineTo(0.14, 0.85);
    chassisShape.lineTo(0.14, 1.48);
    chassisShape.lineTo(-0.28, 1.48);
    chassisShape.closePath();
    const cabGeo = new THREE.ExtrudeGeometry(chassisShape, {
      steps: 1,
      depth: 0.54,
      bevelEnabled: false,
    });
    cabGeo.translate(0, 0, -0.27);
    cabGeo.rotateY(-Math.PI / 2);
    cabGeo.computeVertexNormals();
    const btnGeo = new THREE.CylinderGeometry(0.034, 0.038, 0.028, 16);
    disposables.push(cabGeo, btnGeo);

    const buildCabinetMesh = (machineId: number) => {
      const slot = CABINET_SLOTS[machineId - 1];
      const group = new THREE.Group();
      group.position.set(slot.x, slot.y, slot.z);
      group.rotation.set(0, slot.rotY, 0);

      const chassis = new THREE.Mesh(cabGeo, mat);
      chassis.layers.enable(1);
      chassis.userData.cabinetId = machineId;
      group.add(chassis);

      for (const hand of ["rock", "scissors", "paper"] as const) {
        const off = CABINET_BUTTON_LOCAL_OFFSETS[hand];
        const btn = new THREE.Mesh(btnGeo, mat);
        btn.position.set(off.lx, off.ly, off.lz);
        btn.layers.enable(1);
        btn.userData.cabinetId = machineId;
        btn.userData.interactTarget = {
          kind: "button",
          machineId,
          hand,
        } as const;
        group.add(btn);
      }
      return group;
    };

    const cab1 = buildCabinetMesh(1);
    const cab2 = buildCabinetMesh(2);
    const cab6 = buildCabinetMesh(6);

    r3fTestState.scene.clear();
    r3fTestState.frameCallbacks.length = 0;
    r3fTestState.scene.add(rig.root, cab1, cab2, cab6);
    r3fTestState.scene.updateMatrixWorld(true);
    r3fTestState.camera = new THREE.PerspectiveCamera(68, 1280 / 720, 0.08, 120);
    r3fTestState.camera.rotation.order = "YXZ";

    const dom = r3fTestState.gl.domElement;
    dom.getBoundingClientRect = () =>
      ({
        left: 0,
        top: 0,
        right: 1280,
        bottom: 720,
        width: 1280,
        height: 720,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      }) as DOMRect;
    document.body.appendChild(dom);

    let pointerLockTarget: Element | null = null;
    const origPointerLockDesc = Object.getOwnPropertyDescriptor(
      document,
      "pointerLockElement",
    );
    Object.defineProperty(document, "pointerLockElement", {
      configurable: true,
      get: () => pointerLockTarget,
    });

    const setup = createInitialGameState(() => 0.5);
    setup.cash = 1_000_000_000;
    setup.peakCash = 1_000_000_000;
    setup.floorCoins = [];
    setup.machines = Array.from({ length: 6 }, (_, i) => ({
      ...setup.machines[0],
      id: i + 1,
      name: `${i + 1}号機`,
      rouletteSkip: true,
    }));
    useGameStore.setState({ game: setup });

    (
      globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true;
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    const advanceFrame = async (dt = 1 / 60) => {
      act(() => {
        for (const cb of r3fTestState.frameCallbacks) {
          cb({ camera: r3fTestState.camera, scene: r3fTestState.scene }, dt);
        }
      });
      await act(async () => {
        await Promise.resolve();
      });
    };

    const aimYawPitch = (
      from: { x: number; y: number; z: number },
      to: { x: number; y: number; z: number },
    ) => {
      const dx = to.x - from.x;
      const dy = to.y - from.y;
      const dz = to.z - from.z;
      return {
        yaw: Math.atan2(-dx, -dz),
        pitch: Math.atan2(dy, Math.hypot(dx, dz)),
      };
    };

    const totalAllPlays = () =>
      useGameStore
        .getState()
        .game.machines.reduce((acc, m) => acc + m.totalPlays, 0);

    try {
      act(() => {
        root.render(createElement(StrictMode, null, createElement(FPSController)));
      });

      expect(
        isPlayerInFrontOfCabinet({ x: -1.629, z: 1.24 }, CABINET_SLOTS[0]),
      ).toBe(true);
      expect(
        isPlayerInFrontOfCabinet({ x: -3.07, z: 1.2 }, CABINET_SLOTS[0]),
      ).toBe(false);

      const rockPos = computeCabinetButtonWorldPosition(CABINET_SLOTS[0], "rock");
      const btnBase = { x: -1.629, y: 1.52, z: 1.24 };
      const btnPose = { ...btnBase, ...aimYawPitch(btnBase, rockPos) };

      // 1A. PointerLock mousemove to floor (-1.45) from Rock button -> Digit1/2/3 MUST NOT play
      act(() => {
        pointerLockTarget = dom;
        document.dispatchEvent(new Event("pointerlockchange"));
        useGameStore.getState().setPlayerPose(btnPose);
      });
      await advanceFrame();
      act(() => {
        const ev = new MouseEvent("mousemove", { bubbles: true });
        Object.defineProperty(ev, "movementX", { value: 0 });
        Object.defineProperty(ev, "movementY", { value: 1200 });
        document.dispatchEvent(ev);
        window.dispatchEvent(new KeyboardEvent("keydown", { code: "Digit1" }));
        window.dispatchEvent(new KeyboardEvent("keydown", { code: "Digit2" }));
        window.dispatchEvent(new KeyboardEvent("keydown", { code: "Digit3" }));
      });
      expect(totalAllPlays()).toBe(0);

      // 1B. Unlocked drag to floor (-1.45) from Rock button -> Digit1/2/3 MUST NOT play
      act(() => {
        pointerLockTarget = null;
        document.dispatchEvent(new Event("pointerlockchange"));
        useGameStore.getState().setPlayerPose(btnPose);
      });
      await advanceFrame();
      act(() => {
        dom.dispatchEvent(
          new MouseEvent("pointerdown", {
            bubbles: true,
            button: 0,
            clientX: 640,
            clientY: 360,
          }),
        );
        window.dispatchEvent(
          new MouseEvent("pointermove", {
            bubbles: true,
            button: 0,
            clientX: 640,
            clientY: 720,
          }),
        );
        window.dispatchEvent(
          new MouseEvent("pointerup", {
            bubbles: true,
            button: 0,
            clientX: 640,
            clientY: 720,
          }),
        );
        window.dispatchEvent(new KeyboardEvent("keydown", { code: "Digit1" }));
      });
      expect(totalAllPlays()).toBe(0);

      // 1C. Steep kickplate pitch (-1.20) hitting lower chassis -> Digit1 MUST NOT play
      act(() => {
        useGameStore.getState().setPlayerPose({
          x: -1.629,
          y: 1.52,
          z: 1.24,
          yaw: Math.PI / 2,
          pitch: -1.2,
        });
        window.dispatchEvent(new KeyboardEvent("keydown", { code: "Digit1" }));
      });
      expect(totalAllPlays()).toBe(0);

      // 2. Ceiling (+1.45) via PointerLock mousemove -> Digit1 MUST NOT play
      act(() => {
        pointerLockTarget = dom;
        document.dispatchEvent(new Event("pointerlockchange"));
        useGameStore.getState().setPlayerPose(btnPose);
      });
      await advanceFrame();
      act(() => {
        const ev = new MouseEvent("mousemove", { bubbles: true });
        Object.defineProperty(ev, "movementX", { value: 0 });
        Object.defineProperty(ev, "movementY", { value: -1200 });
        document.dispatchEvent(ev);
        window.dispatchEvent(new KeyboardEvent("keydown", { code: "Digit1" }));
      });
      expect(totalAllPlays()).toBe(0);
      act(() => {
        pointerLockTarget = null;
        document.dispatchEvent(new Event("pointerlockchange"));
      });

      // 3. 180 deg away East (yaw = -pi/2) -> Digit1/2/3 MUST NOT play
      act(() => {
        useGameStore.getState().setPlayerPose({
          x: -1.629,
          y: 1.52,
          z: 1.24,
          yaw: -Math.PI / 2,
          pitch: 0,
        });
        window.dispatchEvent(new KeyboardEvent("keydown", { code: "Digit1" }));
      });
      expect(totalAllPlays()).toBe(0);

      // 4. Behind Cab #1 (-3.07, 1.52, 1.20) facing West (+pi/2) AND East (-pi/2, pitch=-0.35 back chassis) -> MUST NOT play
      for (const pose of [
        { x: -3.07, y: 1.52, z: 1.2, yaw: Math.PI / 2, pitch: 0 },
        { x: -3.07, y: 1.52, z: 1.2, yaw: -Math.PI / 2, pitch: -0.35 },
      ]) {
        act(() => {
          useGameStore.getState().setPlayerPose(pose);
          window.dispatchEvent(new KeyboardEvent("keydown", { code: "Digit1" }));
        });
        expect(totalAllPlays()).toBe(0);
      }

      // 5. Aiming at WallTerminalPC (1.189, 3.40) and over-terminal -0.06 (1.30, 3.55) -> Digit1 MUST NOT play Cab #6
      const termCenter = {
        x: TERMINAL_POSE.x,
        y: TERMINAL_POSE.interactY,
        z: TERMINAL_POSE.z,
      };
      for (const termPose of [
        {
          x: 1.189,
          y: 1.52,
          z: 3.4,
          ...aimYawPitch({ x: 1.189, y: 1.52, z: 3.4 }, termCenter),
        },
        {
          x: 1.3,
          y: 1.52,
          z: 3.55,
          yaw: aimYawPitch({ x: 1.3, y: 1.52, z: 3.55 }, termCenter).yaw,
          pitch: -0.06,
        },
      ]) {
        act(() => {
          useGameStore.getState().setPlayerPose(termPose);
          expect(
            resolveCabinetIdForHotkey(
              r3fTestState.scene,
              r3fTestState.camera,
              useGameStore.getState().game,
            ),
          ).toBeNull();
          window.dispatchEvent(new KeyboardEvent("keydown", { code: "Digit1" }));
          window.dispatchEvent(new KeyboardEvent("keydown", { code: "Digit2" }));
          window.dispatchEvent(new KeyboardEvent("keydown", { code: "Digit3" }));
        });
        expect(totalAllPlays()).toBe(0);
      }

      // 6. Legitimate poses MUST continue playing cleanly
      // 6A. FACING_MACHINE_1_POSE (-1.20, 1.52, 1.20, yaw=pi/2, pitch=-0.22) -> Digit1 plays Cab #1
      act(() => {
        useGameStore.getState().setPlayerPose({
          x: -1.2,
          y: 1.52,
          z: 1.2,
          yaw: Math.PI / 2,
          pitch: -0.22,
        });
        window.dispatchEvent(new KeyboardEvent("keydown", { code: "Digit1" }));
      });
      expect(useGameStore.getState().game.machines[0].totalPlays).toBe(1);

      // 6B. Cab #2 pose (-1.20, 1.52, -0.05, yaw=pi/2, pitch=-0.20) -> Digit2 plays Cab #2
      act(() => {
        useGameStore.getState().setPlayerPose({
          x: -1.2,
          y: 1.52,
          z: -0.05,
          yaw: Math.PI / 2,
          pitch: -0.2,
        });
        window.dispatchEvent(new KeyboardEvent("keydown", { code: "Digit2" }));
      });
      expect(useGameStore.getState().game.machines[1].totalPlays).toBe(1);

      // 6C. Close front (-1.629, 1.52, 1.20, yaw=pi/2) at pitch = 0 and -0.06 -> Digit3 plays Cab #1
      act(() => {
        useGameStore.getState().setPlayerPose({
          x: -1.629,
          y: 1.52,
          z: 1.2,
          yaw: Math.PI / 2,
          pitch: 0,
        });
        window.dispatchEvent(new KeyboardEvent("keydown", { code: "Digit3" }));
      });
      expect(useGameStore.getState().game.machines[0].totalPlays).toBe(2);

      act(() => {
        useGameStore.getState().setPlayerPose({
          x: -1.629,
          y: 1.52,
          z: 1.2,
          yaw: Math.PI / 2,
          pitch: -0.06,
        });
        window.dispatchEvent(new KeyboardEvent("keydown", { code: "Digit3" }));
      });
      expect(useGameStore.getState().game.machines[0].totalPlays).toBe(3);
    } finally {
      if (origPointerLockDesc) {
        Object.defineProperty(
          document,
          "pointerLockElement",
          origPointerLockDesc,
        );
      } else {
        delete (document as unknown as Record<string, unknown>)
          .pointerLockElement;
      }
      act(() => {
        root.unmount();
      });
      dom.remove();
      container.remove();
      r3fTestState.scene.clear();
      r3fTestState.frameCallbacks.length = 0;
      for (const d of disposables) d.dispose();
      rig.dispose();
    }
  });

  it("Iter 6 Fix 1: rejects +/-23 deg, -25.8 deg, and under-desk -0.35 partition hits in canUseTerminalKeyEFallback while keeping valid front poses", () => {
    const rig = buildWallTerminalRaycastRig();
    const disposables: Array<{ dispose: () => void }> = [];
    const worldMat = new THREE.MeshBasicMaterial();
    disposables.push(worldMat);

    const wallNSGeo = new THREE.PlaneGeometry(
      ROOM_DIMENSIONS.width,
      ROOM_DIMENSIONS.height,
    );
    const wallEWGeo = new THREE.PlaneGeometry(
      ROOM_DIMENSIONS.depth,
      ROOM_DIMENSIONS.height,
    );
    disposables.push(wallNSGeo, wallEWGeo);

    const northWall = new THREE.Mesh(wallNSGeo, worldMat);
    northWall.position.set(0, ROOM_DIMENSIONS.height * 0.5, -ROOM_DIMENSIONS.depth * 0.5);
    northWall.layers.enable(1);

    const southWall = new THREE.Mesh(wallNSGeo, worldMat);
    southWall.position.set(0, ROOM_DIMENSIONS.height * 0.5, ROOM_DIMENSIONS.depth * 0.5);
    southWall.rotation.y = Math.PI;
    southWall.layers.enable(1);

    const westWall = new THREE.Mesh(wallEWGeo, worldMat);
    westWall.position.set(-ROOM_DIMENSIONS.width * 0.5, ROOM_DIMENSIONS.height * 0.5, 0);
    westWall.rotation.y = Math.PI / 2;
    westWall.layers.enable(1);

    const eastWall = new THREE.Mesh(wallEWGeo, worldMat);
    eastWall.position.set(ROOM_DIMENSIONS.width * 0.5, ROOM_DIMENSIONS.height * 0.5, 0);
    eastWall.rotation.y = -Math.PI / 2;
    eastWall.layers.enable(1);

    r3fTestState.scene.clear();
    r3fTestState.frameCallbacks.length = 0;
    r3fTestState.scene.add(northWall, southWall, westWall, eastWall, rig.root);
    r3fTestState.scene.updateMatrixWorld(true);
    r3fTestState.camera = new THREE.PerspectiveCamera(68, 1280 / 720, 0.08, 120);
    r3fTestState.camera.rotation.order = "YXZ";

    const setup = createInitialGameState(() => 0.5);
    setup.floorCoins = [];
    useGameStore.setState({ game: setup });

    (
      globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true;
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    const raycaster = new THREE.Raycaster();
    raycaster.layers.set(1);
    raycaster.near = 0.05;
    raycaster.far = RAYCAST_MEDAL_RANGE;

    const getCenterHits = (pose: {
      x: number;
      y: number;
      z: number;
      yaw: number;
      pitch: number;
    }) => {
      r3fTestState.camera.position.set(pose.x, pose.y, pose.z);
      r3fTestState.camera.rotation.set(pose.pitch, pose.yaw, 0, "YXZ");
      r3fTestState.camera.updateMatrixWorld(true);
      raycaster.setFromCamera(new THREE.Vector2(0, 0), r3fTestState.camera);
      return raycaster.intersectObjects(
        [northWall, southWall, westWall, eastWall, rig.root],
        true,
      );
    };

    const aimYawPitch = (
      from: { x: number; y: number; z: number },
      to: { x: number; y: number; z: number },
    ) => {
      const dx = to.x - from.x;
      const dy = to.y - from.y;
      const dz = to.z - from.z;
      return {
        yaw: Math.atan2(-dx, -dz),
        pitch: Math.atan2(dy, Math.hypot(dx, dz)),
      };
    };

    const terminalCenter = {
      x: TERMINAL_POSE.x,
      y: TERMINAL_POSE.interactY,
      z: TERMINAL_POSE.z,
    };

    try {
      act(() => {
        root.render(createElement(StrictMode, null, createElement(FPSController)));
      });

      // 1. (1.189, 1.52, 3.40) turned +/-23 deg (+/-0.402 rad) and -25.8 deg (-0.45 rad) across pitches [-0.57, -0.35, 0, +0.34]
      const clampedPose = { x: 1.189, y: 1.52, z: 3.4 };
      const clampedYaw = aimYawPitch(clampedPose, terminalCenter).yaw;
      for (const yawOffset of [-0.45, -0.402, 0.402]) {
        for (const pitch of [-0.57, -0.35, 0, 0.34]) {
          const pose = { ...clampedPose, yaw: clampedYaw + yawOffset, pitch };
          const hits = getCenterHits(pose);
          expect(
            canUseTerminalKeyEFallback(
              r3fTestState.scene,
              r3fTestState.camera,
              pose,
              hits,
            ),
          ).toBe(false);
          act(() => {
            useGameStore.getState().setPlayerPose(pose);
            window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyE" }));
          });
          expect(useGameStore.getState().uiMode).toBe("playing");
        }
      }

      // 2. (1.45, 1.52, 2.50): +23 deg (+0.402 rad) at partition-miss pitches [0, +0.34] and +/-25.8 deg (+/-0.45 rad) across all 4 pitches
      const closeFront = { x: 1.45, y: 1.52, z: 2.5 };
      const closeYaw = aimYawPitch(closeFront, terminalCenter).yaw;
      for (const yawOffset of [-0.45, 0.45]) {
        for (const pitch of [-0.57, -0.35, 0, 0.34]) {
          const pose = { ...closeFront, yaw: closeYaw + yawOffset, pitch };
          const hits = getCenterHits(pose);
          expect(
            resolveTargetFromHits(hits, useGameStore.getState().game, pose),
          ).toBeNull();
          expect(
            canUseTerminalKeyEFallback(
              r3fTestState.scene,
              r3fTestState.camera,
              pose,
              hits,
            ),
          ).toBe(false);
          act(() => {
            useGameStore.getState().setPlayerPose(pose);
            window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyE" }));
          });
          expect(useGameStore.getState().uiMode).toBe("playing");
        }
      }
      for (const pitch of [-0.57, -0.35, 0, 0.34]) {
        const pose = { ...closeFront, yaw: closeYaw + 0.402, pitch };
        const hits = getCenterHits(pose);
        const directTarget = resolveTargetFromHits(
          hits,
          useGameStore.getState().game,
          pose,
        );
        if (directTarget === null) {
          expect(
            canUseTerminalKeyEFallback(
              r3fTestState.scene,
              r3fTestState.camera,
              pose,
              hits,
            ),
          ).toBe(false);
          act(() => {
            useGameStore.getState().setPlayerPose(pose);
            window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyE" }));
          });
          expect(useGameStore.getState().uiMode).toBe("playing");
        } else {
          expect(hits[0].object).toBe(rig.bezel);
          expect(directTarget).toEqual({ kind: "terminal" });
          expect(
            canUseTerminalKeyEFallback(
              r3fTestState.scene,
              r3fTestState.camera,
              pose,
              [],
            ),
          ).toBe(false);
        }
      }

      // 3. (0.30, 1.52, 3.90) under-desk partition miss (pitch=-0.50 clears desk onto partition at y~0.20m) + explicit y=0.68m / y=2.15m partition bounds
      const farFront = { x: 0.3, y: 1.52, z: 3.9 };
      const farYaw = aimYawPitch(farFront, terminalCenter).yaw;
      const underDeskPose = { ...farFront, yaw: farYaw, pitch: -0.5 };
      const underDeskHits = getCenterHits(underDeskPose);
      expect(underDeskHits.length).toBeGreaterThan(0);
      expect(underDeskHits[0].object).toBe(rig.partition);
      expect(underDeskHits[0].point.y).toBeLessThan(0.95);
      expect(
        canUseTerminalKeyEFallback(
          r3fTestState.scene,
          r3fTestState.camera,
          underDeskPose,
          underDeskHits,
        ),
      ).toBe(false);
      act(() => {
        useGameStore.getState().setPlayerPose(underDeskPose);
        window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyE" }));
      });
      expect(useGameStore.getState().uiMode).toBe("playing");

      // Partition point-height guard at y=0.68m (under desk) and y=2.15m (above monitor)
      const levelFrontPose = { x: 1.189, y: 1.52, z: 3.4, yaw: clampedYaw, pitch: -0.06 };
      r3fTestState.camera.position.set(levelFrontPose.x, levelFrontPose.y, levelFrontPose.z);
      r3fTestState.camera.rotation.set(levelFrontPose.pitch, levelFrontPose.yaw, 0, "YXZ");
      r3fTestState.camera.updateMatrixWorld(true);
      for (const badY of [0.68, 2.15]) {
        expect(
          canUseTerminalKeyEFallback(
            r3fTestState.scene,
            r3fTestState.camera,
            levelFrontPose,
            [
              {
                distance: 1.25,
                object: rig.partition,
                point: new THREE.Vector3(TERMINAL_POSE.x, badY, TERMINAL_POSE.z),
              },
            ],
          ),
        ).toBe(false);
      }

      // 4. All 5 valid front poses at aimed, -0.06, and 0 open Terminal cleanly
      const validFrontPoses = [
        { x: 1.0, y: 1.52, z: 3.4 },
        { x: 1.189, y: 1.52, z: 3.4 },
        { x: 1.2, y: 1.52, z: 3.4 },
        { x: 1.3, y: 1.52, z: 3.55 },
        { x: 1.45, y: 1.52, z: 2.5 },
      ];
      for (const base of validFrontPoses) {
        const aimed = aimYawPitch(base, terminalCenter);
        for (const pitch of [aimed.pitch, -0.06, 0]) {
          const pose = { ...base, yaw: aimed.yaw, pitch };
          const hits = getCenterHits(pose);
          expect(
            canUseTerminalKeyEFallback(
              r3fTestState.scene,
              r3fTestState.camera,
              pose,
              hits,
            ),
          ).toBe(true);
          act(() => {
            useGameStore.getState().setPlayerPose(pose);
            window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyE" }));
          });
          expect(useGameStore.getState().uiMode).toBe("terminal");
          act(() => {
            useGameStore.getState().closeTerminal();
          });
          expect(useGameStore.getState().uiMode).toBe("playing");
        }
      }
    } finally {
      act(() => {
        root.unmount();
      });
      container.remove();
      r3fTestState.scene.clear();
      r3fTestState.frameCallbacks.length = 0;
      for (const d of disposables) d.dispose();
      rig.dispose();
    }
  });

  it("Iter 6 Fix 2: prevents FloorCoins3D magnet queueMicrotask from collecting during openTerminal or stealing Coin #1 after resetGame", async () => {
    const r3f = await vi.importActual<typeof import("@react-three/fiber")>(
      "@react-three/fiber",
    );
    r3f.extend(THREE as unknown as Parameters<typeof r3f.extend>[0]);

    const setup = cloneGameState(useGameStore.getState().game);
    setup.cash = 100;
    setup.totalPickedUpYen = 0;
    setup.floorCoins = [
      {
        id: 1,
        kind: "yen_1",
        value: 1,
        x: 0,
        z: 4.7,
        yaw: 0,
        spawnedAtMs: 0,
      },
    ];
    useGameStore.setState({ game: setup });

    r3fTestState.scene.clear();
    r3fTestState.frameCallbacks.length = 0;
    r3fTestState.camera = new THREE.PerspectiveCamera(68, 1280 / 720, 0.08, 120);
    r3fTestState.camera.rotation.order = "YXZ";

    const dom = r3fTestState.gl.domElement;
    dom.getBoundingClientRect = () =>
      ({
        left: 0,
        top: 0,
        right: 1280,
        bottom: 720,
        width: 1280,
        height: 720,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      }) as DOMRect;
    document.body.appendChild(dom);

    const fakeGl = {
      domElement: dom,
      render: () => {},
      setSize: () => {},
      setPixelRatio: () => {},
      dispose: () => {},
      shadowMap: { enabled: false, type: THREE.PCFShadowMap },
      xr: {
        enabled: false,
        isPresenting: false,
        addEventListener: () => {},
        removeEventListener: () => {},
        setAnimationLoop: () => {},
      },
    } as unknown as THREE.WebGLRenderer;

    const r3fRoot = r3f.createRoot(dom);
    await r3fRoot.configure({
      gl: fakeGl,
      camera: r3fTestState.camera,
      scene: r3fTestState.scene,
      size: { width: 1280, height: 720, top: 0, left: 0 },
      frameloop: "never",
      dpr: 1,
    });

    const stepFrameSync = (dt = 1 / 60) => {
      for (const cb of r3fTestState.frameCallbacks) {
        cb({ camera: r3fTestState.camera, scene: r3fTestState.scene }, dt);
      }
    };

    try {
      await r3f.act(async () => {
        r3fRoot.render(
          createElement(
            StrictMode,
            null,
            createElement(FloorCoins3D),
            createElement(FPSController),
          ),
        );
      });

      // 1. Magnet triggers on Coin 1 (0.5m from spawn), openTerminal() fires BEFORE microtask drains
      act(() => {
        useGameStore.getState().setPlayerPose({ x: 0, y: 1.52, z: 5.2, yaw: 0, pitch: -0.06 });
        stepFrameSync();
        useGameStore.getState().openTerminal();
      });
      await act(async () => {
        await Promise.resolve();
      });
      expect(useGameStore.getState().uiMode).toBe("terminal");
      expect(useGameStore.getState().game.cash).toBe(100);
      expect(useGameStore.getState().game.totalPickedUpYen).toBe(0);
      expect(useGameStore.getState().game.floorCoins).toHaveLength(1);

      // Returning to playing collects Coin 1 cleanly on the next frame (pendingPickupsRef was cleared)
      act(() => {
        useGameStore.getState().closeTerminal();
        stepFrameSync();
      });
      await act(async () => {
        await Promise.resolve();
      });
      expect(useGameStore.getState().game.cash).toBe(101);
      expect(useGameStore.getState().game.floorCoins).toHaveLength(0);

      // 2. Magnet triggers on Coin 1, resetGame({ openStory: true }) fires BEFORE microtask drains
      const preReset = cloneGameState(useGameStore.getState().game);
      preReset.cash = 200;
      preReset.floorCoins = [
        {
          id: 1,
          kind: "yen_1",
          value: 1,
          x: 0,
          z: 4.7,
          yaw: 0,
          spawnedAtMs: 50,
        },
      ];
      useGameStore.setState({ game: preReset });

      act(() => {
        useGameStore.getState().setPlayerPose({ x: 0, y: 1.52, z: 5.2, yaw: 0, pitch: -0.06 });
        stepFrameSync();
        useGameStore
          .getState()
          .resetGame({ preserveMuted: false, openStory: true });
      });
      await act(async () => {
        await Promise.resolve();
      });
      expect(useGameStore.getState().uiMode).toBe("modal");
      expect(useGameStore.getState().activeModal).toBe("story");
      expect(useGameStore.getState().game.cash).toBe(10);
      expect(useGameStore.getState().game.totalPickedUpYen).toBe(0);
      expect(useGameStore.getState().game.floorCoins).toHaveLength(8);
      expect(useGameStore.getState().game.floorCoins[0].id).toBe(1);

      // 3. Magnet triggers on Coin 1, resetGame({ openStory: false }) fires BEFORE microtask drains -> runEpoch blocks stealing new Coin 1
      act(() => {
        useGameStore.getState().dismissModal();
      });
      const preResetPlay = cloneGameState(useGameStore.getState().game);
      preResetPlay.cash = 300;
      preResetPlay.floorCoins = [
        {
          id: 1,
          kind: "yen_1",
          value: 1,
          x: 0,
          z: 4.7,
          yaw: 0,
          spawnedAtMs: 123,
        },
      ];
      useGameStore.setState({ game: preResetPlay });

      act(() => {
        useGameStore.getState().setPlayerPose({ x: 0, y: 1.52, z: 5.2, yaw: 0, pitch: -0.06 });
        stepFrameSync();
        useGameStore
          .getState()
          .resetGame({ preserveMuted: false, openStory: false });
      });
      await act(async () => {
        await Promise.resolve();
      });
      expect(useGameStore.getState().uiMode).toBe("playing");
      expect(useGameStore.getState().game.cash).toBe(10);
      expect(useGameStore.getState().game.totalPickedUpYen).toBe(0);
      expect(useGameStore.getState().game.floorCoins).toHaveLength(8);
      expect(useGameStore.getState().game.floorCoins[0].id).toBe(1);
    } finally {
      await r3f.act(async () => {
        r3fRoot.unmount();
      });
      dom.remove();
      r3fTestState.scene.clear();
      r3fTestState.frameCallbacks.length = 0;
    }
  });

  it("Iter 6 Fix 3: clears pointerDown/dragged across openTerminal->closeTerminal and resetGame without pointerup (zero ghost drag)", () => {
    r3fTestState.scene.clear();
    r3fTestState.frameCallbacks.length = 0;
    r3fTestState.camera = new THREE.PerspectiveCamera(68, 1280 / 720, 0.08, 120);
    r3fTestState.camera.rotation.order = "YXZ";

    const dom = r3fTestState.gl.domElement;
    dom.getBoundingClientRect = () =>
      ({
        left: 0,
        top: 0,
        right: 1280,
        bottom: 720,
        width: 1280,
        height: 720,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      }) as DOMRect;
    document.body.appendChild(dom);

    (
      globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true;
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      act(() => {
        root.render(createElement(StrictMode, null, createElement(FPSController)));
      });

      // A. pointerdown -> openTerminal() -> closeTerminal() -> bare pointermove (no pointerup)
      act(() => {
        useGameStore.getState().setPlayerPose({ x: 0, y: 1.52, z: 5.2, yaw: 0, pitch: -0.06 });
        dom.dispatchEvent(
          new MouseEvent("pointerdown", {
            bubbles: true,
            button: 0,
            clientX: 640,
            clientY: 360,
          }),
        );
        useGameStore.getState().openTerminal();
        useGameStore.getState().closeTerminal();
        window.dispatchEvent(
          new MouseEvent("pointermove", {
            bubbles: true,
            button: 0,
            clientX: 700,
            clientY: 360,
          }),
        );
      });
      expect(gameAnimationBus.livePlayerPose.yaw).toBe(0);
      expect(gameAnimationBus.livePlayerPose.pitch).toBeCloseTo(-0.06, 5);
      expect(r3fTestState.camera.rotation.y).toBe(0);

      // B. pointerdown -> resetGame({ openStory: true }) -> dismissModal() -> bare pointermove (no pointerup)
      act(() => {
        dom.dispatchEvent(
          new MouseEvent("pointerdown", {
            bubbles: true,
            button: 0,
            clientX: 640,
            clientY: 360,
          }),
        );
        useGameStore
          .getState()
          .resetGame({ preserveMuted: false, openStory: true });
        useGameStore.getState().dismissModal();
        window.dispatchEvent(
          new MouseEvent("pointermove", {
            bubbles: true,
            button: 0,
            clientX: 700,
            clientY: 360,
          }),
        );
      });
      expect(gameAnimationBus.poseDirty).toBe(false);
      expect(gameAnimationBus.livePlayerPose.yaw).toBe(0);
      expect(gameAnimationBus.livePlayerPose.pitch).toBeCloseTo(-0.06, 5);
      expect(r3fTestState.camera.rotation.y).toBe(0);

      // C. pointerdown -> resetGame({ openStory: false }) -> bare pointermove (no pointerup)
      act(() => {
        dom.dispatchEvent(
          new MouseEvent("pointerdown", {
            bubbles: true,
            button: 0,
            clientX: 640,
            clientY: 360,
          }),
        );
        useGameStore
          .getState()
          .resetGame({ preserveMuted: false, openStory: false });
        window.dispatchEvent(
          new MouseEvent("pointermove", {
            bubbles: true,
            button: 0,
            clientX: 700,
            clientY: 360,
          }),
        );
      });
      expect(gameAnimationBus.poseDirty).toBe(false);
      expect(gameAnimationBus.livePlayerPose.yaw).toBe(0);
      expect(gameAnimationBus.livePlayerPose.pitch).toBeCloseTo(-0.06, 5);
      expect(r3fTestState.camera.rotation.y).toBe(0);

      // D. Normal post-dismiss drag still rotates cleanly
      act(() => {
        dom.dispatchEvent(
          new MouseEvent("pointerdown", {
            bubbles: true,
            button: 0,
            clientX: 640,
            clientY: 360,
          }),
        );
        window.dispatchEvent(
          new MouseEvent("pointermove", {
            bubbles: true,
            button: 0,
            clientX: 660,
            clientY: 360,
          }),
        );
        window.dispatchEvent(
          new MouseEvent("pointerup", {
            bubbles: true,
            button: 0,
            clientX: 660,
            clientY: 360,
          }),
        );
      });
      expect(gameAnimationBus.livePlayerPose.yaw).toBeCloseTo(-0.08, 4);
      expect(r3fTestState.camera.rotation.y).toBeCloseTo(-0.08, 4);
    } finally {
      act(() => {
        root.unmount();
      });
      dom.remove();
      container.remove();
      r3fTestState.scene.clear();
      r3fTestState.frameCallbacks.length = 0;
    }
  });

  it("Iter 6 Fix 4: blocks Digit1/2/3 side-wall plays at localZ=+0.01m while keeping legitimate front plays working", () => {
    const disposables: Array<{ dispose: () => void }> = [];
    const mat = new THREE.MeshBasicMaterial();
    disposables.push(mat);

    const chassisShape = new THREE.Shape();
    chassisShape.moveTo(-0.28, 0);
    chassisShape.lineTo(0.22, 0);
    chassisShape.lineTo(0.22, 0.815);
    chassisShape.lineTo(0.3, 0.815);
    chassisShape.lineTo(0.3, 0.85);
    chassisShape.lineTo(0.14, 0.85);
    chassisShape.lineTo(0.14, 1.48);
    chassisShape.lineTo(-0.28, 1.48);
    chassisShape.closePath();
    const cabGeo = new THREE.ExtrudeGeometry(chassisShape, {
      steps: 1,
      depth: 0.54,
      bevelEnabled: false,
    });
    cabGeo.translate(0, 0, -0.27);
    cabGeo.rotateY(-Math.PI / 2);
    cabGeo.computeVertexNormals();
    const btnGeo = new THREE.CylinderGeometry(0.034, 0.038, 0.028, 16);
    disposables.push(cabGeo, btnGeo);

    const buildCabinetMesh = (machineId: number) => {
      const slot = CABINET_SLOTS[machineId - 1];
      const group = new THREE.Group();
      group.position.set(slot.x, slot.y, slot.z);
      group.rotation.set(0, slot.rotY, 0);

      const chassis = new THREE.Mesh(cabGeo, mat);
      chassis.layers.enable(1);
      chassis.userData.cabinetId = machineId;
      group.add(chassis);

      for (const hand of ["rock", "scissors", "paper"] as const) {
        const off = CABINET_BUTTON_LOCAL_OFFSETS[hand];
        const btn = new THREE.Mesh(btnGeo, mat);
        btn.position.set(off.lx, off.ly, off.lz);
        btn.layers.enable(1);
        btn.userData.cabinetId = machineId;
        btn.userData.interactTarget = {
          kind: "button",
          machineId,
          hand,
        } as const;
        group.add(btn);
      }
      return group;
    };

    const cab1 = buildCabinetMesh(1);
    const cab5 = buildCabinetMesh(5);
    const cab6 = buildCabinetMesh(6);

    r3fTestState.scene.clear();
    r3fTestState.frameCallbacks.length = 0;
    r3fTestState.scene.add(cab1, cab5, cab6);
    r3fTestState.scene.updateMatrixWorld(true);
    r3fTestState.camera = new THREE.PerspectiveCamera(68, 1280 / 720, 0.08, 120);
    r3fTestState.camera.rotation.order = "YXZ";

    const setup = createInitialGameState(() => 0.5);
    setup.cash = 1_000_000_000;
    setup.peakCash = 1_000_000_000;
    setup.floorCoins = [];
    setup.machines = Array.from({ length: 6 }, (_, i) => ({
      ...setup.machines[0],
      id: i + 1,
      name: `${i + 1}号機`,
      rouletteSkip: true,
    }));
    useGameStore.setState({ game: setup });

    (
      globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true;
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    const totalAllPlays = () =>
      useGameStore
        .getState()
        .game.machines.reduce((acc, m) => acc + m.totalPlays, 0);

    try {
      act(() => {
        root.render(createElement(StrictMode, null, createElement(FPSController)));
      });

      // Pure front-cone boundary checks
      expect(
        isPlayerInFrontOfCabinet({ x: -2.34, z: 1.95 }, CABINET_SLOTS[0]),
      ).toBe(false);
      expect(
        isPlayerInFrontOfCabinet({ x: -2.34, z: 2.3 }, CABINET_SLOTS[0]),
      ).toBe(false);
      expect(
        isPlayerInFrontOfCabinet({ x: -2.34, z: -4.55 }, CABINET_SLOTS[4]),
      ).toBe(false);
      expect(
        isPlayerInFrontOfCabinet({ x: 2.34, z: 0.45 }, CABINET_SLOTS[5]),
      ).toBe(false);
      expect(
        isPlayerInFrontOfCabinet({ x: -1.629, z: 1.2 }, CABINET_SLOTS[0]),
      ).toBe(true);
      expect(
        isPlayerInFrontOfCabinet({ x: 1.629, z: 1.2 }, CABINET_SLOTS[5]),
      ).toBe(true);

      // Side-wall poses (localZ = +0.01m) MUST NOT play via Digit1/2/3
      const sideWallPoses = [
        { x: -2.34, y: 1.52, z: 1.95, yaw: 0, pitch: -0.25 },
        { x: -2.34, y: 1.52, z: 2.3, yaw: 0, pitch: -0.25 },
        { x: -2.34, y: 1.52, z: -4.55, yaw: Math.PI, pitch: -0.25 },
        { x: 2.34, y: 1.52, z: 0.45, yaw: Math.PI, pitch: -0.25 },
      ];
      for (const pose of sideWallPoses) {
        act(() => {
          useGameStore.getState().setPlayerPose(pose);
          expect(
            resolveCabinetIdForHotkey(
              r3fTestState.scene,
              r3fTestState.camera,
              useGameStore.getState().game,
            ),
          ).toBeNull();
          window.dispatchEvent(new KeyboardEvent("keydown", { code: "Digit1" }));
          window.dispatchEvent(new KeyboardEvent("keydown", { code: "Digit2" }));
          window.dispatchEvent(new KeyboardEvent("keydown", { code: "Digit3" }));
        });
        expect(totalAllPlays()).toBe(0);
      }

      // Valid front poses still play cleanly
      act(() => {
        useGameStore.getState().setPlayerPose({
          x: -1.2,
          y: 1.52,
          z: 1.2,
          yaw: Math.PI / 2,
          pitch: -0.22,
        });
        window.dispatchEvent(new KeyboardEvent("keydown", { code: "Digit1" }));
      });
      expect(useGameStore.getState().game.machines[0].totalPlays).toBe(1);

      act(() => {
        useGameStore.getState().setPlayerPose({
          x: 1.629,
          y: 1.52,
          z: 1.2,
          yaw: -Math.PI / 2,
          pitch: -0.06,
        });
        window.dispatchEvent(new KeyboardEvent("keydown", { code: "Digit2" }));
      });
      expect(useGameStore.getState().game.machines[5].totalPlays).toBe(1);
    } finally {
      act(() => {
        root.unmount();
      });
      container.remove();
      r3fTestState.scene.clear();
      r3fTestState.frameCallbacks.length = 0;
      for (const d of disposables) d.dispose();
    }
  });

  it("Iter 7: enforces WallTerminalPC front depth (localZ >= 0.30), front cone (ratio >= 0.28/0.30), face normals, and wall-hit vertical bounds", () => {
    const rig = buildWallTerminalRaycastRig();
    const disposables: Array<{ dispose: () => void }> = [];
    const worldMat = new THREE.MeshBasicMaterial();
    disposables.push(worldMat);

    const wallNSGeo = new THREE.PlaneGeometry(
      ROOM_DIMENSIONS.width,
      ROOM_DIMENSIONS.height,
    );
    const wallEWGeo = new THREE.PlaneGeometry(
      ROOM_DIMENSIONS.depth,
      ROOM_DIMENSIONS.height,
    );
    disposables.push(wallNSGeo, wallEWGeo);

    const northWall = new THREE.Mesh(wallNSGeo, worldMat);
    northWall.position.set(0, ROOM_DIMENSIONS.height * 0.5, -ROOM_DIMENSIONS.depth * 0.5);
    northWall.layers.enable(1);

    const southWall = new THREE.Mesh(wallNSGeo, worldMat);
    southWall.position.set(0, ROOM_DIMENSIONS.height * 0.5, ROOM_DIMENSIONS.depth * 0.5);
    southWall.rotation.y = Math.PI;
    southWall.layers.enable(1);

    const westWall = new THREE.Mesh(wallEWGeo, worldMat);
    westWall.position.set(-ROOM_DIMENSIONS.width * 0.5, ROOM_DIMENSIONS.height * 0.5, 0);
    westWall.rotation.y = Math.PI / 2;
    westWall.layers.enable(1);

    const eastWall = new THREE.Mesh(wallEWGeo, worldMat);
    eastWall.position.set(ROOM_DIMENSIONS.width * 0.5, ROOM_DIMENSIONS.height * 0.5, 0);
    eastWall.rotation.y = -Math.PI / 2;
    eastWall.layers.enable(1);

    r3fTestState.scene.clear();
    r3fTestState.frameCallbacks.length = 0;
    r3fTestState.scene.add(northWall, southWall, westWall, eastWall, rig.root);
    r3fTestState.scene.updateMatrixWorld(true);
    r3fTestState.camera = new THREE.PerspectiveCamera(68, 1280 / 720, 0.08, 120);
    r3fTestState.camera.rotation.order = "YXZ";

    const setup = createInitialGameState(() => 0.5);
    setup.floorCoins = [];
    useGameStore.setState({ game: setup });

    (
      globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true;
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    const raycaster = new THREE.Raycaster();
    raycaster.layers.set(1);
    raycaster.near = 0.05;
    raycaster.far = RAYCAST_MEDAL_RANGE;

    const getCenterHits = (pose: {
      x: number;
      y: number;
      z: number;
      yaw: number;
      pitch: number;
    }) => {
      r3fTestState.camera.position.set(pose.x, pose.y, pose.z);
      r3fTestState.camera.rotation.set(pose.pitch, pose.yaw, 0, "YXZ");
      r3fTestState.camera.updateMatrixWorld(true);
      raycaster.setFromCamera(new THREE.Vector2(0, 0), r3fTestState.camera);
      return raycaster.intersectObjects(
        [northWall, southWall, westWall, eastWall, rig.root],
        true,
      );
    };

    const aimYawPitch = (
      from: { x: number; y: number; z: number },
      to: { x: number; y: number; z: number },
    ) => {
      const dx = to.x - from.x;
      const dy = to.y - from.y;
      const dz = to.z - from.z;
      return {
        yaw: Math.atan2(-dx, -dz),
        pitch: Math.atan2(dy, Math.hypot(dx, dz)),
      };
    };

    const terminalCenter = {
      x: TERMINAL_POSE.x,
      y: TERMINAL_POSE.interactY,
      z: TERMINAL_POSE.z,
    };
    const aboveMonitorTarget = {
      x: TERMINAL_POSE.x,
      y: 1.58,
      z: TERMINAL_POSE.z,
    };
    const bezelRightWorld = new THREE.Vector3(0.29, 0, 0).applyMatrix4(
      rig.bezel.matrixWorld,
    );
    const bezelLeftWorld = new THREE.Vector3(-0.29, 0, 0).applyMatrix4(
      rig.bezel.matrixWorld,
    );
    const deskRightWorld = new THREE.Vector3(0.41, 0, 0).applyMatrix4(
      rig.desk.matrixWorld,
    );
    const deskLeftWorld = new THREE.Vector3(-0.41, 0, 0).applyMatrix4(
      rig.desk.matrixWorld,
    );

    try {
      act(() => {
        root.render(createElement(StrictMode, null, createElement(FPSController)));
      });

      // 1. North & South localZ < 0.30 side/behind-screen poses: all blocked across monitor, above-monitor, and side-face rays
      const sideEdgePoses = [
        // North side (walkable for machines 1..5)
        { x: 2.55, y: 1.52, z: 1.85 },
        { x: 2.53, y: 1.52, z: 1.88 },
        { x: 2.52, y: 1.52, z: 1.88 },
        { x: 2.45, y: 1.52, z: 1.8 },
        { x: 2.3, y: 1.52, z: 1.88 },
        { x: 2.25, y: 1.52, z: 1.88 },
        // South side (walkable for machines 1..10)
        { x: 1.61, y: 1.52, z: 3.67 },
        { x: 1.6, y: 1.52, z: 3.68 },
        { x: 1.58, y: 1.52, z: 3.7 },
        { x: 1.55, y: 1.52, z: 3.68 },
        { x: 1.45, y: 1.52, z: 3.68 },
        { x: 1.39, y: 1.52, z: 3.68 },
        { x: 1.3, y: 1.52, z: 3.68 },
      ];

      for (const base of sideEdgePoses) {
        expect(isPlayerInFrontOfTerminal(base)).toBe(false);
        const centerAim = aimYawPitch(base, terminalCenter);
        const aboveAim = aimYawPitch(base, aboveMonitorTarget);
        const bezelSideTarget =
          base.z < TERMINAL_POSE.z ? bezelLeftWorld : bezelRightWorld;
        const deskSideTarget =
          base.z < TERMINAL_POSE.z ? deskLeftWorld : deskRightWorld;
        const bezelSideAim = aimYawPitch(base, bezelSideTarget);
        const deskSideAim = aimYawPitch(base, deskSideTarget);

        const testOrientations = [
          centerAim,
          aboveAim,
          { yaw: centerAim.yaw, pitch: 0.05 },
          bezelSideAim,
          deskSideAim,
        ];

        for (const orient of testOrientations) {
          const pose = { ...base, ...orient };
          const hits = getCenterHits(pose);
          expect(
            resolveTargetFromHits(hits, useGameStore.getState().game, pose),
          ).toBeNull();
          expect(
            canUseTerminalKeyEFallback(
              r3fTestState.scene,
              r3fTestState.camera,
              pose,
              hits,
            ),
          ).toBe(false);

          act(() => {
            const actual = useGameStore.getState().setPlayerPose(pose);
            expect(actual.x).toBeCloseTo(base.x, 4);
            expect(actual.z).toBeCloseTo(base.z, 4);
            window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyE" }));
          });
          expect(useGameStore.getState().uiMode).toBe("playing");
        }
      }

      // 2. 75°-79° oblique poses (localZ >= 0.30, ratio in [0.19, 0.26)): targeting and KeyE both blocked
      const obliquePoses = [
        { x: 0.8, y: 1.52, z: 4.42 },
        { x: 1.2, y: 1.52, z: 3.8 },
        { x: 2.5, y: 1.52, z: 1.2 },
        { x: 0.3, y: 1.52, z: 5.05 },
      ];

      for (const base of obliquePoses) {
        expect(isPlayerInFrontOfTerminal(base)).toBe(true);
        const centerAim = aimYawPitch(base, terminalCenter);
        const aboveAim = aimYawPitch(base, aboveMonitorTarget);
        const bezelSideTarget =
          base.z < TERMINAL_POSE.z ? bezelLeftWorld : bezelRightWorld;
        const deskSideTarget =
          base.z < TERMINAL_POSE.z ? deskLeftWorld : deskRightWorld;

        for (const orient of [
          centerAim,
          aboveAim,
          { yaw: centerAim.yaw, pitch: 0.05 },
          aimYawPitch(base, bezelSideTarget),
          aimYawPitch(base, deskSideTarget),
        ]) {
          const pose = { ...base, ...orient };
          const hits = getCenterHits(pose);
          expect(
            resolveTargetFromHits(hits, useGameStore.getState().game, pose),
          ).toBeNull();
          expect(
            canUseTerminalKeyEFallback(
              r3fTestState.scene,
              r3fTestState.camera,
              pose,
              hits,
            ),
          ).toBe(false);

          act(() => {
            const actual = useGameStore.getState().setPlayerPose(pose);
            expect(actual.x).toBeCloseTo(base.x, 4);
            expect(actual.z).toBeCloseTo(base.z, 4);
            window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyE" }));
          });
          expect(useGameStore.getState().uiMode).toBe("playing");
        }
      }

      // 3. Side-face & back-face normal rejection even from legitimate front poses (1.00, 3.40) and (1.189, 3.40)
      const normalMatrix = new THREE.Matrix3();
      const termFrontX = Math.sin(TERMINAL_POSE.rotY);
      const termFrontZ = Math.cos(TERMINAL_POSE.rotY);

      for (const frontBase of [
        { x: 1.0, y: 1.52, z: 3.4 },
        { x: 1.189, y: 1.52, z: 3.4 },
      ]) {
        for (const sideCheck of [
          { mesh: rig.desk, target: deskRightWorld },
          { mesh: rig.bezel, target: bezelRightWorld },
        ]) {
          const pose = {
            ...frontBase,
            ...aimYawPitch(frontBase, sideCheck.target),
          };
          const hits = getCenterHits(pose);
          expect(hits.length).toBeGreaterThan(0);
          expect(hits[0].object).toBe(sideCheck.mesh);
          expect(hits[0].face).toBeDefined();
          normalMatrix.getNormalMatrix(hits[0].object.matrixWorld);
          const worldNormal = hits[0].face!.normal
            .clone()
            .applyMatrix3(normalMatrix)
            .normalize();
          const frontDot =
            worldNormal.x * termFrontX + worldNormal.z * termFrontZ;
          expect(frontDot).toBeLessThanOrEqual(0.25);
          expect(worldNormal.y).toBeLessThanOrEqual(0.5);

          expect(
            resolveTargetFromHits(hits, useGameStore.getState().game, pose),
          ).toBeNull();
          expect(
            canUseTerminalKeyEFallback(
              r3fTestState.scene,
              r3fTestState.camera,
              pose,
              hits,
            ),
          ).toBe(false);

          act(() => {
            useGameStore.getState().setPlayerPose(pose);
            window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyE" }));
          });
          expect(useGameStore.getState().uiMode).toBe("playing");
        }
      }

      // Synthetic back-face hit rejection on bezel from front pose
      const frontPose = { x: 1.189, y: 1.52, z: 3.4 };
      const backFaceHit: TargetRaycastHit = {
        distance: 1.1,
        object: rig.bezel,
        face: {
          a: 0,
          b: 1,
          c: 2,
          normal: new THREE.Vector3(0, 0, -1),
          materialIndex: 0,
        },
      };
      expect(
        resolveTargetFromHits(
          [backFaceHit],
          useGameStore.getState().game,
          frontPose,
        ),
      ).toBeNull();
      r3fTestState.camera.position.set(frontPose.x, frontPose.y, frontPose.z);
      const frontAim = aimYawPitch(frontPose, terminalCenter);
      r3fTestState.camera.rotation.set(frontAim.pitch, frontAim.yaw, 0, "YXZ");
      r3fTestState.camera.updateMatrixWorld(true);
      expect(
        canUseTerminalKeyEFallback(
          r3fTestState.scene,
          r3fTestState.camera,
          frontPose,
          [backFaceHit],
        ),
      ).toBe(false);

      // 4. High bare-wall aim rejection from (1.30, 3.55) at pitch = +0.15 (rayYAtTerm > 1.56)
      const edgeFront = { x: 1.3, y: 1.52, z: 3.55 };
      const edgeFrontYaw = aimYawPitch(edgeFront, terminalCenter).yaw;
      const highWallPose = { ...edgeFront, yaw: edgeFrontYaw, pitch: 0.15 };
      const highWallHits = getCenterHits(highWallPose);
      expect(highWallHits.length).toBeGreaterThan(0);
      expect(highWallHits[0].object).toBe(eastWall);
      expect(
        resolveTargetFromHits(
          highWallHits,
          useGameStore.getState().game,
          highWallPose,
        ),
      ).toBeNull();
      expect(
        canUseTerminalKeyEFallback(
          r3fTestState.scene,
          r3fTestState.camera,
          highWallPose,
          highWallHits,
        ),
      ).toBe(false);
      act(() => {
        useGameStore.getState().setPlayerPose(highWallPose);
        window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyE" }));
      });
      expect(useGameStore.getState().uiMode).toBe("playing");

      // 5. All 5 validFrontPoses at [aimed.pitch, -0.06, 0] and all 5 frontMeshes continue working cleanly
      const validFrontPoses = [
        { x: 1.0, y: 1.52, z: 3.4 },
        { x: 1.189, y: 1.52, z: 3.4 },
        { x: 1.2, y: 1.52, z: 3.4 },
        { x: 1.3, y: 1.52, z: 3.55 },
        { x: 1.45, y: 1.52, z: 2.5 },
      ];
      const frontMeshes = [
        rig.screen,
        rig.bezel,
        rig.desk,
        rig.keyboard,
        rig.mouse,
      ];
      for (const base of validFrontPoses) {
        const origin = new THREE.Vector3(base.x, base.y, base.z);
        for (const mesh of frontMeshes) {
          const aimWorld = mesh.getWorldPosition(new THREE.Vector3());
          const hits = raycastTerminal(rig, origin, aimWorld);
          expect(hits.length).toBeGreaterThan(0);
          expect(
            resolveTargetFromHits(hits, useGameStore.getState().game, base),
          ).toEqual({ kind: "terminal" });
        }

        const aimed = aimYawPitch(base, terminalCenter);
        for (const pitch of [aimed.pitch, -0.06, 0]) {
          const pose = { ...base, yaw: aimed.yaw, pitch };
          const hits = getCenterHits(pose);
          expect(
            canUseTerminalKeyEFallback(
              r3fTestState.scene,
              r3fTestState.camera,
              pose,
              hits,
            ),
          ).toBe(true);
          act(() => {
            useGameStore.getState().setPlayerPose(pose);
            window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyE" }));
          });
          expect(useGameStore.getState().uiMode).toBe("terminal");
          act(() => {
            useGameStore.getState().closeTerminal();
          });
          expect(useGameStore.getState().uiMode).toBe("playing");
        }
      }
    } finally {
      act(() => {
        root.unmount();
      });
      container.remove();
      r3fTestState.scene.clear();
      r3fTestState.frameCallbacks.length = 0;
      for (const d of disposables) d.dispose();
      rig.dispose();
    }
  });

  it("Iter 8: blocks ceiling-void / high-upward WallTerminalPC KeyE bypasses both without and with Layer-1 ceiling while preserving isTerminalPartition, validFrontPoses, and GoldenMedal3D hits", () => {
    const rig = buildWallTerminalRaycastRig();
    const disposables: Array<{ dispose: () => void }> = [];
    const worldMat = new THREE.MeshBasicMaterial();
    disposables.push(worldMat);

    const wallNSGeo = new THREE.PlaneGeometry(
      ROOM_DIMENSIONS.width,
      ROOM_DIMENSIONS.height,
    );
    const wallEWGeo = new THREE.PlaneGeometry(
      ROOM_DIMENSIONS.depth,
      ROOM_DIMENSIONS.height,
    );
    const ceilingGeo = new THREE.PlaneGeometry(
      ROOM_DIMENSIONS.width,
      ROOM_DIMENSIONS.depth,
    );
    const medalGeo = new THREE.SphereGeometry(0.42, 12, 10);
    disposables.push(wallNSGeo, wallEWGeo, ceilingGeo, medalGeo);

    const northWall = new THREE.Mesh(wallNSGeo, worldMat);
    northWall.position.set(0, ROOM_DIMENSIONS.height * 0.5, -ROOM_DIMENSIONS.depth * 0.5);
    northWall.layers.enable(1);

    const southWall = new THREE.Mesh(wallNSGeo, worldMat);
    southWall.position.set(0, ROOM_DIMENSIONS.height * 0.5, ROOM_DIMENSIONS.depth * 0.5);
    southWall.rotation.y = Math.PI;
    southWall.layers.enable(1);

    const westWall = new THREE.Mesh(wallEWGeo, worldMat);
    westWall.position.set(-ROOM_DIMENSIONS.width * 0.5, ROOM_DIMENSIONS.height * 0.5, 0);
    westWall.rotation.y = Math.PI / 2;
    westWall.layers.enable(1);

    const eastWall = new THREE.Mesh(wallEWGeo, worldMat);
    eastWall.position.set(ROOM_DIMENSIONS.width * 0.5, ROOM_DIMENSIONS.height * 0.5, 0);
    eastWall.rotation.y = -Math.PI / 2;
    eastWall.layers.enable(1);

    const ceilingMesh = new THREE.Mesh(ceilingGeo, worldMat);
    ceilingMesh.rotation.x = Math.PI / 2;
    ceilingMesh.position.set(0, ROOM_DIMENSIONS.height, 0);

    const medalMesh = new THREE.Mesh(medalGeo, worldMat);
    medalMesh.position.set(0, 2.53, -1.0);
    medalMesh.layers.enable(1);
    medalMesh.userData.interactTarget = { kind: "golden_medal" } as const;

    r3fTestState.scene.clear();
    r3fTestState.frameCallbacks.length = 0;
    r3fTestState.scene.add(
      northWall,
      southWall,
      westWall,
      eastWall,
      ceilingMesh,
      rig.root,
      medalMesh,
    );
    r3fTestState.scene.updateMatrixWorld(true);
    r3fTestState.camera = new THREE.PerspectiveCamera(68, 1280 / 720, 0.08, 120);
    r3fTestState.camera.rotation.order = "YXZ";

    const setup = createInitialGameState(() => 0.5);
    setup.floorCoins = [];
    useGameStore.setState({ game: setup });

    (
      globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true;
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    const raycaster = new THREE.Raycaster();
    raycaster.layers.set(1);
    raycaster.near = 0.05;
    raycaster.far = RAYCAST_MEDAL_RANGE;

    const getCenterHits = (pose: {
      x: number;
      y: number;
      z: number;
      yaw: number;
      pitch: number;
    }) => {
      r3fTestState.camera.position.set(pose.x, pose.y, pose.z);
      r3fTestState.camera.rotation.set(pose.pitch, pose.yaw, 0, "YXZ");
      r3fTestState.camera.updateMatrixWorld(true);
      raycaster.setFromCamera(new THREE.Vector2(0, 0), r3fTestState.camera);
      return raycaster.intersectObjects(
        [northWall, southWall, westWall, eastWall, ceilingMesh, rig.root, medalMesh],
        true,
      );
    };

    const aimYawPitch = (
      from: { x: number; y: number; z: number },
      to: { x: number; y: number; z: number },
    ) => {
      const dx = to.x - from.x;
      const dy = to.y - from.y;
      const dz = to.z - from.z;
      return {
        yaw: Math.atan2(-dx, -dz),
        pitch: Math.atan2(dy, Math.hypot(dx, dz)),
      };
    };

    const terminalCenter = {
      x: TERMINAL_POSE.x,
      y: TERMINAL_POSE.interactY,
      z: TERMINAL_POSE.z,
    };

    const ceilingRepros: Array<{
      base: { x: number; y: number; z: number };
      yawOffset: number;
      pitches: readonly number[];
    }> = [
      { base: { x: 1.15, y: 1.52, z: 3.7 }, yawOffset: 0, pitches: [0.28, 0.3, 0.34] },
      { base: { x: 1.15, y: 1.52, z: 3.67 }, yawOffset: 0.15, pitches: [0.27, 0.3] },
      { base: { x: 1.15, y: 1.52, z: 3.67 }, yawOffset: 0, pitches: [0.27, 0.3] },
      { base: { x: 1.0, y: 1.52, z: 3.4 }, yawOffset: 0.1, pitches: [0.28, 0.3] },
      { base: { x: 1.189, y: 1.52, z: 3.4 }, yawOffset: 0.1, pitches: [0.28, 0.3] },
      { base: { x: 1.2947, y: 1.52, z: 3.5553 }, yawOffset: 0, pitches: [0.25, 0.28, 0.3] },
      { base: { x: 1.3, y: 1.52, z: 3.55 }, yawOffset: 0, pitches: [0.25, 0.28, 0.3] },
      { base: { x: 1.189, y: 1.52, z: 3.5553 }, yawOffset: 0.15, pitches: [0.25, 0.28, 0.3] },
      { base: { x: 1.189, y: 1.52, z: 3.5553 }, yawOffset: 0, pitches: [0.3] },
    ];

    try {
      act(() => {
        root.render(createElement(StrictMode, null, createElement(FPSController)));
      });

      // 1. Verify all ceiling-void / high-upward reproductions are blocked BOTH without and with Layer-1 ceiling
      for (const enableCeilingLayer1 of [false, true]) {
        if (enableCeilingLayer1) {
          ceilingMesh.layers.enable(1);
        } else {
          ceilingMesh.layers.disable(1);
        }

        for (const repro of ceilingRepros) {
          const aimed = aimYawPitch(repro.base, terminalCenter);
          for (const pitch of repro.pitches) {
            const pose = {
              ...repro.base,
              yaw: aimed.yaw + repro.yawOffset,
              pitch,
            };
            const hits = getCenterHits(pose);
            expect(
              resolveTargetFromHits(hits, useGameStore.getState().game, pose),
            ).toBeNull();
            expect(
              canUseTerminalKeyEFallback(
                r3fTestState.scene,
                r3fTestState.camera,
                pose,
                hits,
              ),
            ).toBe(false);

            act(() => {
              useGameStore.getState().setPlayerPose(pose);
              window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyE" }));
            });
            expect(useGameStore.getState().uiMode).toBe("playing");
            expect(useGameStore.getState().targetedEntity).toBeNull();
          }
        }
      }

      // Explicitly assert Layer-1 ceiling intercepts upward ceiling-void ray at (1.15, 1.52, 3.70) pitch=+0.30
      ceilingMesh.layers.enable(1);
      const ceilVerifyBase = { x: 1.15, y: 1.52, z: 3.7 };
      const ceilVerifyPose = {
        ...ceilVerifyBase,
        yaw: aimYawPitch(ceilVerifyBase, terminalCenter).yaw,
        pitch: 0.3,
      };
      const ceilVerifyHits = getCenterHits(ceilVerifyPose);
      expect(ceilVerifyHits.length).toBeGreaterThan(0);
      expect(ceilVerifyHits[0].object).toBe(ceilingMesh);

      // 2. Legitimate direct isTerminalPartition hit at y=1.80 (y in [0.95, 2.0]) opens Terminal cleanly
      const partFrontBase = { x: 1.189, y: 1.52, z: 3.4 };
      const partitionWorldPos = rig.partition.getWorldPosition(new THREE.Vector3());
      const upperPartitionAim = aimYawPitch(partFrontBase, {
        x: partitionWorldPos.x,
        y: 1.8,
        z: partitionWorldPos.z,
      });
      const upperPartitionPose = { ...partFrontBase, ...upperPartitionAim };
      const upperPartitionHits = getCenterHits(upperPartitionPose);
      expect(upperPartitionHits.length).toBeGreaterThan(0);
      expect(upperPartitionHits[0].object).toBe(rig.partition);
      expect(upperPartitionHits[0].object.userData.isTerminalPartition).toBe(true);
      expect(upperPartitionHits[0].point.y).toBeGreaterThanOrEqual(0.95);
      expect(upperPartitionHits[0].point.y).toBeLessThanOrEqual(2.0);
      expect(
        canUseTerminalKeyEFallback(
          r3fTestState.scene,
          r3fTestState.camera,
          upperPartitionPose,
          upperPartitionHits,
        ),
      ).toBe(true);
      act(() => {
        useGameStore.getState().setPlayerPose(upperPartitionPose);
        window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyE" }));
      });
      expect(useGameStore.getState().uiMode).toBe("terminal");
      act(() => {
        useGameStore.getState().closeTerminal();
      });
      expect(useGameStore.getState().uiMode).toBe("playing");

      // 3. All 5 validFrontPoses at [aimed.pitch, -0.06, 0] continue opening Terminal cleanly with Layer-1 ceiling
      const validFrontPoses = [
        { x: 1.0, y: 1.52, z: 3.4 },
        { x: 1.189, y: 1.52, z: 3.4 },
        { x: 1.2, y: 1.52, z: 3.4 },
        { x: 1.3, y: 1.52, z: 3.55 },
        { x: 1.45, y: 1.52, z: 2.5 },
      ];
      for (const base of validFrontPoses) {
        const aimed = aimYawPitch(base, terminalCenter);
        for (const pitch of [aimed.pitch, -0.06, 0]) {
          const pose = { ...base, yaw: aimed.yaw, pitch };
          const hits = getCenterHits(pose);
          expect(
            canUseTerminalKeyEFallback(
              r3fTestState.scene,
              r3fTestState.camera,
              pose,
              hits,
            ),
          ).toBe(true);
          act(() => {
            useGameStore.getState().setPlayerPose(pose);
            window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyE" }));
          });
          expect(useGameStore.getState().uiMode).toBe("terminal");
          act(() => {
            useGameStore.getState().closeTerminal();
          });
          expect(useGameStore.getState().uiMode).toBe("playing");
        }
      }

      // 4. GoldenMedal3D and WallTerminalPC rays still hit cleanly below y=4.0 with Layer-1 ceiling active
      const medalViewOrigin = { x: 0, y: 1.52, z: 2.2 };
      const medalViewPose = {
        ...medalViewOrigin,
        ...aimYawPitch(medalViewOrigin, { x: 0, y: 2.53, z: -1.0 }),
      };
      const medalHits = getCenterHits(medalViewPose);
      expect(medalHits.length).toBeGreaterThan(0);
      expect(medalHits[0].object).toBe(medalMesh);
      expect(
        resolveTargetFromHits(medalHits, useGameStore.getState().game, medalViewPose),
      ).toEqual({ kind: "golden_medal" });

      const termViewPose = {
        ...partFrontBase,
        ...aimYawPitch(partFrontBase, terminalCenter),
      };
      const termHits = getCenterHits(termViewPose);
      expect(termHits.length).toBeGreaterThan(0);
      expect(
        resolveTargetFromHits(termHits, useGameStore.getState().game, termViewPose),
      ).toEqual({ kind: "terminal" });
    } finally {
      act(() => {
        root.unmount();
      });
      container.remove();
      r3fTestState.scene.clear();
      r3fTestState.frameCallbacks.length = 0;
      for (const d of disposables) d.dispose();
      rig.dispose();
    }
  });
});
