import { useEffect, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { PointerLockControls } from "three/addons/controls/PointerLockControls.js";
import type { GameState, Hand, PlayerPose } from "../../game/types";
import {
  gameAnimationBus,
  registerSceneHooks,
  type TargetedEntity,
  useGameStore,
} from "../../state/useGameStore";
import {
  CABINET_SLOTS,
  PLAYER_MOVEMENT,
  RAYCAST_MEDAL_RANGE,
  RAYCAST_PICKUP_RANGE,
  resolvePlayerMovement,
  ROOM_WALK_BOUNDS,
  TERMINAL_POSE,
} from "../layout";

const POINTER_LOCK_COOLDOWN_MS = 1200;
const DRAG_THRESHOLD_PX = 5;
const DRAG_LOOK_SENSITIVITY = 0.004;

const RAYCASTER = new THREE.Raycaster();
const LAYER_1_MASK = new THREE.Layers();
LAYER_1_MASK.set(1);

const CENTER_NDC = new THREE.Vector2(0, 0);
const POINTER_NDC = new THREE.Vector2();
const HIT_BUFFER: THREE.Intersection[] = [];
const PICKABLES_BUFFER: THREE.Object3D[] = [];
const TRAVERSE_STACK: THREE.Object3D[] = [];
const SCRATCH_EULER = new THREE.Euler(0, 0, 0, "YXZ");
const SCRATCH_LOOK_DIR = new THREE.Vector3();
const LOS_RAYCASTER = new THREE.Raycaster();
const LOS_ORIGIN = new THREE.Vector3();
const LOS_DIR = new THREE.Vector3();
const LOS_PICKABLES_BUFFER: THREE.Object3D[] = [];
const LOS_HIT_BUFFER: THREE.Intersection[] = [];
const TERMINAL_FRONT_X = Math.sin(TERMINAL_POSE.rotY);
const TERMINAL_FRONT_Z = Math.cos(TERMINAL_POSE.rotY);
const SCRATCH_TERM_NORMAL = new THREE.Vector3();
const SCRATCH_NORMAL_MATRIX = new THREE.Matrix3();

function normalizeZero(value: number): number {
  return value === 0 ? 0 : value;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function isSameTarget(a: TargetedEntity, b: TargetedEntity): boolean {
  if (a === b) return true;
  if (!a || !b || a.kind !== b.kind) return false;
  switch (a.kind) {
    case "button":
      return (
        b.kind === "button" &&
        a.machineId === b.machineId &&
        a.hand === b.hand
      );
    case "floor_coin":
      return (
        b.kind === "floor_coin" &&
        a.coinId === b.coinId &&
        a.value === b.value
      );
    case "terminal":
    case "golden_medal":
      return true;
  }
}

export interface TargetStoreLike {
  uiMode: "playing" | "terminal" | "modal";
  targetedEntity: TargetedEntity;
  setTargetedEntity: (target: TargetedEntity) => void;
}

const getLatestGameStore = (): TargetStoreLike => useGameStore.getState();

export function reconcileNonPlayingTarget(
  store: TargetStoreLike,
  lastSentTargetRef: { current: TargetedEntity },
  getLatestStore: () => TargetStoreLike = getLatestGameStore,
): void {
  if (lastSentTargetRef.current !== null || store.targetedEntity !== null) {
    lastSentTargetRef.current = null;
    if (store.targetedEntity !== null) {
      queueMicrotask(() => {
        const latest = getLatestStore();
        if (latest.uiMode !== "playing" && latest.targetedEntity !== null) {
          latest.setTargetedEntity(null);
        }
      });
    }
  }
}

export function reconcilePlayingTarget(
  store: TargetStoreLike,
  lastSentTargetRef: { current: TargetedEntity },
  nextTarget: TargetedEntity,
  getLatestStore: () => TargetStoreLike = getLatestGameStore,
): void {
  if (
    !isSameTarget(store.targetedEntity, nextTarget) ||
    !isSameTarget(lastSentTargetRef.current, nextTarget)
  ) {
    lastSentTargetRef.current = nextTarget;
    if (!isSameTarget(store.targetedEntity, nextTarget)) {
      queueMicrotask(() => {
        const latest = getLatestStore();
        if (
          latest.uiMode === "playing" &&
          isSameTarget(lastSentTargetRef.current, nextTarget)
        ) {
          latest.setTargetedEntity(nextTarget);
        }
      });
    }
  }
}

function isTypingElement(target: EventTarget | null): boolean {
  if (!target || typeof HTMLElement === "undefined") return false;
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return (
    tag === "INPUT" ||
    tag === "TEXTAREA" ||
    tag === "SELECT" ||
    target.isContentEditable
  );
}

function collectVisibleLayer1Objects(
  root: THREE.Object3D,
  out: THREE.Object3D[],
): void {
  out.length = 0;
  TRAVERSE_STACK.length = 0;
  TRAVERSE_STACK.push(root);
  while (TRAVERSE_STACK.length > 0) {
    const node = TRAVERSE_STACK.pop()!;
    if (!node.visible) continue;
    if (node.layers.test(LAYER_1_MASK)) {
      out.push(node);
    }
    const children = node.children;
    for (let i = children.length - 1; i >= 0; i--) {
      TRAVERSE_STACK.push(children[i]);
    }
  }
}

function performLayer1Raycast(
  scene: THREE.Scene,
  camera: THREE.Camera,
  ndc: THREE.Vector2,
): THREE.Intersection[] {
  collectVisibleLayer1Objects(scene, PICKABLES_BUFFER);
  RAYCASTER.layers.set(1);
  RAYCASTER.near = 0.05;
  RAYCASTER.far = RAYCAST_MEDAL_RANGE;
  RAYCASTER.setFromCamera(ndc, camera);
  HIT_BUFFER.length = 0;
  RAYCASTER.intersectObjects(PICKABLES_BUFFER, false, HIT_BUFFER);
  return HIT_BUFFER;
}

export type TargetRaycastHit = Pick<
  THREE.Intersection,
  "distance" | "object" | "instanceId"
> & {
  point?: THREE.Vector3;
  face?: THREE.Intersection["face"];
};

function getTerminalLocalFrontMetrics(
  playerPose: Pick<PlayerPose, "x" | "z">,
): { localZ: number; distXZ: number; ratio: number } | null {
  if (!Number.isFinite(playerPose.x) || !Number.isFinite(playerPose.z)) {
    return null;
  }
  const dx = playerPose.x - TERMINAL_POSE.x;
  const dz = playerPose.z - TERMINAL_POSE.z;
  const localZ = dx * TERMINAL_FRONT_X + dz * TERMINAL_FRONT_Z;
  const distXZ = Math.hypot(dx, dz);
  if (
    !Number.isFinite(localZ) ||
    !Number.isFinite(distXZ) ||
    distXZ <= 1e-4
  ) {
    return null;
  }
  return { localZ, distXZ, ratio: localZ / distXZ };
}

function isFrontOrTopTerminalHit(hit: TargetRaycastHit): boolean {
  if (!hit.face) return true;
  SCRATCH_NORMAL_MATRIX.getNormalMatrix(hit.object.matrixWorld);
  SCRATCH_TERM_NORMAL.copy(hit.face.normal)
    .applyMatrix3(SCRATCH_NORMAL_MATRIX)
    .normalize();
  const frontDot =
    SCRATCH_TERM_NORMAL.x * TERMINAL_FRONT_X +
    SCRATCH_TERM_NORMAL.z * TERMINAL_FRONT_Z;
  return frontDot > 0.25 || SCRATCH_TERM_NORMAL.y > 0.5;
}

export function isPlayerInFrontOfTerminal(
  playerPose: Pick<PlayerPose, "x" | "z">,
): boolean {
  const metrics = getTerminalLocalFrontMetrics(playerPose);
  return metrics !== null && metrics.localZ >= 0.3 && metrics.ratio >= 0.19;
}

export function isTerminalWithinPickupRange(
  playerPose: Pick<PlayerPose, "x" | "y" | "z">,
): boolean {
  const centerDist = Math.hypot(
    TERMINAL_POSE.x - playerPose.x,
    TERMINAL_POSE.interactY - playerPose.y,
    TERMINAL_POSE.z - playerPose.z,
  );
  return centerDist <= RAYCAST_PICKUP_RANGE;
}

export function canUseTerminalKeyEFallback(
  scene: THREE.Object3D,
  camera: THREE.Camera,
  playerPose: Pick<PlayerPose, "x" | "y" | "z">,
  centerHits: readonly TargetRaycastHit[] = [],
): boolean {
  const terminalMetrics = getTerminalLocalFrontMetrics(playerPose);
  if (
    !isPlayerInFrontOfTerminal(playerPose) ||
    terminalMetrics === null ||
    terminalMetrics.ratio < 0.3
  ) {
    return false;
  }

  const termDx = TERMINAL_POSE.x - playerPose.x;
  const termDz = TERMINAL_POSE.z - playerPose.z;
  const termDist = Math.hypot(termDx, termDz);
  if (!Number.isFinite(termDist) || termDist > 2.4) {
    return false;
  }

  camera.updateMatrixWorld();
  camera.getWorldDirection(SCRATCH_LOOK_DIR);
  const dot =
    (termDx * SCRATCH_LOOK_DIR.x + termDz * SCRATCH_LOOK_DIR.z) /
    Math.max(1e-4, termDist);
  if (!Number.isFinite(dot) || dot < 0.65) {
    return false;
  }

  const firstHit = centerHits.length > 0 ? centerHits[0] : null;
  const firstKind = firstHit?.object.userData?.interactTarget?.kind;
  const isTerminalPartition = Boolean(
    firstHit?.object.userData?.isTerminalPartition,
  );

  if (
    firstKind === "terminal" &&
    firstHit &&
    !isFrontOrTopTerminalHit(firstHit)
  ) {
    return false;
  }

  if (
    firstKind !== "terminal" &&
    (SCRATCH_LOOK_DIR.y > 0.35 || SCRATCH_LOOK_DIR.y < -0.58)
  ) {
    return false;
  }

  if (firstHit && firstKind !== "terminal" && !isTerminalPartition) {
    if (
      firstKind !== undefined ||
      firstHit.object.userData?.cabinetId !== undefined
    ) {
      return false;
    }
    if (firstHit.distance <= termDist + 0.35) {
      return false;
    }
  }

  if (firstKind !== "terminal") {
    if (
      isTerminalPartition &&
      firstHit?.point &&
      (firstHit.point.y < 0.95 || firstHit.point.y > 2.0)
    ) {
      return false;
    }
    const maxLookDirY = isTerminalPartition ? 0.35 : 0.05;
    const maxRayYAtTerm = isTerminalPartition ? 2.0 : 1.56;
    if (
      SCRATCH_LOOK_DIR.y < -0.18 ||
      SCRATCH_LOOK_DIR.y > maxLookDirY ||
      dot < 0.94
    ) {
      return false;
    }
    const horizLen = Math.hypot(SCRATCH_LOOK_DIR.x, SCRATCH_LOOK_DIR.z);
    if (horizLen < 1e-4) {
      return false;
    }
    const hx = SCRATCH_LOOK_DIR.x / horizLen;
    const hz = SCRATCH_LOOK_DIR.z / horizLen;
    const proj = termDx * hx + termDz * hz;
    const perpXZ = Math.abs(termDx * hz - termDz * hx);
    const rayYAtTerm = playerPose.y + SCRATCH_LOOK_DIR.y * (proj / horizLen);
    if (
      proj <= 0 ||
      perpXZ > 0.26 ||
      rayYAtTerm < 0.95 ||
      rayYAtTerm > maxRayYAtTerm
    ) {
      return false;
    }
  }

  LOS_ORIGIN.set(playerPose.x, playerPose.y, playerPose.z);
  LOS_DIR.set(
    TERMINAL_POSE.x - playerPose.x,
    TERMINAL_POSE.interactY - playerPose.y,
    TERMINAL_POSE.z - playerPose.z,
  );
  const centerDist3D = LOS_DIR.length();
  if (!Number.isFinite(centerDist3D) || centerDist3D < 1e-4) {
    return false;
  }
  LOS_DIR.divideScalar(centerDist3D);

  collectVisibleLayer1Objects(scene, LOS_PICKABLES_BUFFER);
  LOS_RAYCASTER.layers.set(1);
  LOS_RAYCASTER.near = 0.05;
  LOS_RAYCASTER.far = centerDist3D + 0.35;
  LOS_RAYCASTER.set(LOS_ORIGIN, LOS_DIR);
  LOS_HIT_BUFFER.length = 0;
  LOS_RAYCASTER.intersectObjects(LOS_PICKABLES_BUFFER, false, LOS_HIT_BUFFER);

  if (
    LOS_HIT_BUFFER.length > 0 &&
    LOS_HIT_BUFFER[0].object.userData?.interactTarget?.kind !== "terminal"
  ) {
    return false;
  }

  return true;
}

export function resolveTargetFromHits(
  hits: readonly TargetRaycastHit[],
  game: GameState,
  playerPose: Pick<PlayerPose, "x" | "y" | "z"> = gameAnimationBus.livePlayerPose,
): TargetedEntity {
  for (let i = 0; i < hits.length; i++) {
    const hit = hits[i];
    const data = hit.object.userData;

    if (data?.isFloorCoinPool) {
      if (hit.instanceId !== undefined) {
        const coin = game.floorCoins[hit.instanceId];
        if (coin && hit.distance <= RAYCAST_PICKUP_RANGE) {
          const playerDistXZ = Math.hypot(
            coin.x - playerPose.x,
            coin.z - playerPose.z,
          );
          const hitMatchesCoin =
            !hit.point ||
            (Math.hypot(coin.x - hit.point.x, coin.z - hit.point.z) <= 0.35 &&
              Math.abs(hit.point.y - 0.095) <= 0.35);
          if (playerDistXZ <= RAYCAST_PICKUP_RANGE + 0.35 && hitMatchesCoin) {
            return {
              kind: "floor_coin",
              coinId: coin.id,
              value: coin.value,
            };
          }
        }
      }
      continue;
    }

    const interactTarget = data?.interactTarget as TargetedEntity | undefined;
    if (interactTarget) {
      if (interactTarget.kind === "golden_medal") {
        return hit.distance <= RAYCAST_MEDAL_RANGE
          ? { kind: "golden_medal" }
          : null;
      }
      if (interactTarget.kind === "terminal") {
        const terminalMetrics = getTerminalLocalFrontMetrics(playerPose);
        return hit.distance <= RAYCAST_PICKUP_RANGE &&
          isPlayerInFrontOfTerminal(playerPose) &&
          terminalMetrics !== null &&
          terminalMetrics.ratio >= 0.28 &&
          isTerminalWithinPickupRange(playerPose) &&
          isFrontOrTopTerminalHit(hit)
          ? { kind: "terminal" }
          : null;
      }
      if (interactTarget.kind === "button") {
        return hit.distance <= RAYCAST_PICKUP_RANGE
          ? {
              kind: "button",
              machineId: interactTarget.machineId,
              hand: interactTarget.hand,
            }
          : null;
      }
    }

    // 他の不透明レイヤー1オブジェクト（壁・柱・筐体本体）で視線遮蔽
    return null;
  }
  return null;
}

function resolveInteractionTarget(
  hits: readonly TargetRaycastHit[],
  game: GameState,
  playerPose: Pick<PlayerPose, "x" | "y" | "z">,
): TargetedEntity {
  return resolveTargetFromHits(hits, game, playerPose);
}

function syncDirtyPoseIfNeeded(obj: THREE.Object3D): boolean {
  if (!gameAnimationBus.poseDirty) return false;
  const live = gameAnimationBus.livePlayerPose;
  obj.position.set(live.x, live.y, live.z);
  obj.rotation.set(live.pitch, live.yaw, 0, "YXZ");
  obj.updateMatrixWorld();
  gameAnimationBus.poseDirty = false;
  return true;
}

export function isPlayerInFrontOfCabinet(
  playerPose: Pick<PlayerPose, "x" | "z">,
  slot: (typeof CABINET_SLOTS)[number],
): boolean {
  if (!Number.isFinite(playerPose.x) || !Number.isFinite(playerPose.z)) {
    return false;
  }
  const dx = playerPose.x - slot.x;
  const dz = playerPose.z - slot.z;
  const localZ = dx * Math.sin(slot.rotY) + dz * Math.cos(slot.rotY);
  const distXZ = Math.hypot(dx, dz);
  return (
    Number.isFinite(localZ) &&
    Number.isFinite(distXZ) &&
    localZ >= 0.3 &&
    distXZ > 1e-4 &&
    localZ / distXZ >= 0.5
  );
}

export function resolveCabinetIdForHotkey(
  scene: THREE.Scene,
  camera: THREE.Camera,
  game: GameState,
): number | null {
  const live = gameAnimationBus.livePlayerPose;
  const hits = performLayer1Raycast(scene, camera, CENTER_NDC);
  for (let i = 0; i < hits.length; i++) {
    const hit = hits[i];
    if (hit.object.userData?.isFloorCoinPool) continue;
    if (hit.distance > RAYCAST_PICKUP_RANGE) break;

    const interact = hit.object.userData?.interactTarget as
      | TargetedEntity
      | undefined;
    if (interact?.kind === "button") {
      const slot = CABINET_SLOTS[interact.machineId - 1];
      return slot && isPlayerInFrontOfCabinet(live, slot)
        ? interact.machineId
        : null;
    }
    const cabinetId = hit.object.userData?.cabinetId;
    if (typeof cabinetId === "number" && Number.isFinite(cabinetId)) {
      const slot = CABINET_SLOTS[cabinetId - 1];
      if (!slot || !isPlayerInFrontOfCabinet(live, slot)) {
        return null;
      }
      if (hit.point && hit.point.y < 0.55) {
        return null;
      }
      return cabinetId;
    }
    return null;
  }

  if (canUseTerminalKeyEFallback(scene, camera, live, hits)) {
    return null;
  }

  // 視線付近・正面側・遮蔽なし・操作射程内で最も近い筐体を選択
  camera.updateMatrixWorld();
  camera.getWorldDirection(SCRATCH_LOOK_DIR);
  if (SCRATCH_LOOK_DIR.y > 0.35 || SCRATCH_LOOK_DIR.y < -0.58) {
    return null;
  }

  const horizLen = Math.hypot(SCRATCH_LOOK_DIR.x, SCRATCH_LOOK_DIR.z);
  if (horizLen < 1e-4) {
    return null;
  }
  const hx = SCRATCH_LOOK_DIR.x / horizLen;
  const hz = SCRATCH_LOOK_DIR.z / horizLen;

  let bestId: number | null = null;
  let bestScore = Infinity;
  let losPickablesReady = false;

  for (const machine of game.machines) {
    const slot = CABINET_SLOTS[machine.id - 1];
    if (!slot || !isPlayerInFrontOfCabinet(live, slot)) continue;

    const dx = slot.x - live.x;
    const dz = slot.z - live.z;
    const dist = Math.hypot(dx, dz);
    if (dist > RAYCAST_PICKUP_RANGE) continue;

    const inv = dist > 1e-4 ? 1 / dist : 0;
    const forwardDot = (dx * hx + dz * hz) * inv;
    if (forwardDot < 0.65) continue;

    const dy = 1.16 - live.y;
    const dist3D = Math.hypot(dx, dy, dz);
    if (!Number.isFinite(dist3D) || dist3D < 1e-4) continue;

    if (!losPickablesReady) {
      collectVisibleLayer1Objects(scene, LOS_PICKABLES_BUFFER);
      losPickablesReady = true;
    }
    LOS_ORIGIN.set(live.x, live.y, live.z);
    LOS_DIR.set(dx, dy, dz).divideScalar(dist3D);
    LOS_RAYCASTER.layers.set(1);
    LOS_RAYCASTER.near = 0.05;
    LOS_RAYCASTER.far = dist3D + 0.35;
    LOS_RAYCASTER.set(LOS_ORIGIN, LOS_DIR);
    LOS_HIT_BUFFER.length = 0;
    LOS_RAYCASTER.intersectObjects(
      LOS_PICKABLES_BUFFER,
      false,
      LOS_HIT_BUFFER,
    );

    let firstNonCoinHit: THREE.Intersection | null = null;
    for (let j = 0; j < LOS_HIT_BUFFER.length; j++) {
      if (!LOS_HIT_BUFFER[j].object.userData?.isFloorCoinPool) {
        firstNonCoinHit = LOS_HIT_BUFFER[j];
        break;
      }
    }
    if (firstNonCoinHit) {
      const hitCabinetId = firstNonCoinHit.object.userData?.cabinetId;
      const hitInteract = firstNonCoinHit.object.userData?.interactTarget as
        | TargetedEntity
        | undefined;
      const belongsToMachine =
        hitCabinetId === machine.id ||
        (hitInteract?.kind === "button" &&
          hitInteract.machineId === machine.id);
      if (!belongsToMachine) {
        continue;
      }
    }

    const score = dist - forwardDot * 0.85;
    if (score < bestScore) {
      bestScore = score;
      bestId = machine.id;
    }
  }
  return bestId;
}

function executeTargetAction(target: TargetedEntity): boolean {
  if (!target) return false;
  const store = useGameStore.getState();
  switch (target.kind) {
    case "terminal":
      store.openTerminal();
      return true;
    case "golden_medal":
      return store.claimLuckyAction(false).ok;
    case "floor_coin":
      return store.collectFloorCoinAction(target.coinId).ok;
    case "button":
      return store.playMachineAction(target.machineId, target.hand).ok;
  }
}

export function FPSController() {
  const camera = useThree((state) => state.camera);
  const gl = useThree((state) => state.gl);
  const scene = useThree((state) => state.scene);

  const controlsRef = useRef<PointerLockControls | null>(null);
  const pressedKeysRef = useRef<Set<string>>(new Set());
  const latchedKeysRef = useRef<Set<string>>(new Set());
  const lastUnlockAtRef = useRef<number>(-POINTER_LOCK_COOLDOWN_MS);
  const lastSentTargetRef = useRef<TargetedEntity>(null);
  const shakePhaseRef = useRef(0);

  useEffect(() => {
    const dom = gl.domElement;
    const doc = dom.ownerDocument;
    camera.rotation.order = "YXZ";

    const handleLockedMouseMoveCapture = () => {
      const currentControls = controlsRef.current;
      if (!currentControls || !currentControls.isLocked) return;
      if (useGameStore.getState().uiMode !== "playing") return;
      syncDirtyPoseIfNeeded(currentControls.object);
    };
    doc.addEventListener("mousemove", handleLockedMouseMoveCapture, true);

    const controls = new PointerLockControls(camera, dom);
    controls.minPolarAngle = Math.PI / 2 - ROOM_WALK_BOUNDS.maxPitch;
    controls.maxPolarAngle = Math.PI / 2 - ROOM_WALK_BOUNDS.minPitch;
    controlsRef.current = controls;

    // Three r187 PointerLockControls の console.error 出力リスナーを解除して独自ハンドリングに置換
    const internalControls = controls as unknown as {
      _onPointerlockError?: EventListener;
    };
    if (internalControls._onPointerlockError) {
      doc.removeEventListener(
        "pointerlockerror",
        internalControls._onPointerlockError,
      );
    }

    const snapCameraFromPose = (pose: PlayerPose) => {
      const obj = controls.object;
      obj.position.set(pose.x, pose.y, pose.z);
      obj.rotation.set(pose.pitch, pose.yaw, 0, "YXZ");
      obj.updateMatrixWorld();
      gameAnimationBus.poseDirty = false;
    };

    snapCameraFromPose(gameAnimationBus.livePlayerPose);

    // ドラッグ視点 & クリック操作（PointerLock 未取得時のフォールバック含む）
    let pointerDown = false;
    let dragged = false;
    let downX = 0;
    let downY = 0;
    let lastX = 0;
    let lastY = 0;

    const cancelActiveDrag = () => {
      pointerDown = false;
      dragged = false;
    };

    const unsubscribeDragGuard = useGameStore.subscribe((state, prevState) => {
      if (state.uiMode !== "playing" || state.runEpoch !== prevState.runEpoch) {
        cancelActiveDrag();
      }
    });

    const unregisterHooks = registerSceneHooks({
      onPoseSnap: (pose) => {
        cancelActiveDrag();
        snapCameraFromPose(pose);
        const store = useGameStore.getState();
        if (store.uiMode === "playing") {
          const hits = performLayer1Raycast(
            scene,
            controls.object as THREE.Camera,
            CENTER_NDC,
          );
          const nextTarget = resolveTargetFromHits(hits, store.game);
          lastSentTargetRef.current = nextTarget;
          store.setTargetedEntity(nextTarget);
        } else {
          lastSentTargetRef.current = null;
          store.setTargetedEntity(null);
        }
      },
      clampWalkablePose: (pose) => {
        const count = useGameStore.getState().game.machines.length;
        const resolved = resolvePlayerMovement(pose.x, pose.z, 0, 0, count);
        return {
          ...pose,
          x: normalizeZero(resolved.x),
          y: ROOM_WALK_BOUNDS.eyeHeight,
          z: normalizeZero(resolved.z),
        };
      },
      onUnlockPointer: () => {
        if (doc.pointerLockElement) {
          try {
            doc.exitPointerLock?.();
          } catch {
            // ignore restricted environments
          }
        }
      },
    });

    const requestPointerLockSafely = () => {
      const store = useGameStore.getState();
      if (store.uiMode !== "playing") return;
      if (controls.isLocked || doc.pointerLockElement === dom) return;
      if (performance.now() - lastUnlockAtRef.current < POINTER_LOCK_COOLDOWN_MS) {
        return;
      }
      try {
        const result = dom.requestPointerLock?.() as unknown;
        if (
          result &&
          typeof (result as Promise<void>).catch === "function"
        ) {
          (result as Promise<void>).catch(() => {
            // headless / rapid-relock SecurityError を安全に無視
          });
        }
      } catch {
        // ignore synchronous pointer lock rejections
      }
    };

    const handleLock = () => {
      cancelActiveDrag();
      useGameStore.getState().setPointerLocked(true);
    };

    const handleUnlock = () => {
      lastUnlockAtRef.current = performance.now();
      useGameStore.getState().setPointerLocked(false);
    };

    const handlePointerLockError = () => {
      useGameStore.getState().setPointerLocked(false);
    };

    controls.addEventListener("lock", handleLock);
    controls.addEventListener("unlock", handleUnlock);
    doc.addEventListener("pointerlockerror", handlePointerLockError);

    const handlePointerDown = (event: PointerEvent) => {
      if (event.button !== 0) return;
      if (
        doc.activeElement instanceof HTMLElement &&
        doc.activeElement !== doc.body &&
        doc.activeElement !== dom
      ) {
        doc.activeElement.blur();
      }
      const store = useGameStore.getState();
      if (store.uiMode !== "playing") return;

      syncDirtyPoseIfNeeded(controls.object);

      if (controls.isLocked) {
        controls.object.updateMatrixWorld();
        const hits = performLayer1Raycast(
          scene,
          controls.object as THREE.Camera,
          CENTER_NDC,
        );
        const target = resolveInteractionTarget(
          hits,
          store.game,
          gameAnimationBus.livePlayerPose,
        );
        executeTargetAction(target);
        return;
      }

      pointerDown = true;
      dragged = false;
      downX = event.clientX;
      downY = event.clientY;
      lastX = event.clientX;
      lastY = event.clientY;
    };

    const handlePointerMove = (event: PointerEvent) => {
      if (controls.isLocked) {
        cancelActiveDrag();
        return;
      }
      if (syncDirtyPoseIfNeeded(controls.object)) {
        cancelActiveDrag();
        return;
      }
      if (!pointerDown) return;
      if (useGameStore.getState().uiMode !== "playing") {
        cancelActiveDrag();
        return;
      }

      const travel = Math.hypot(event.clientX - downX, event.clientY - downY);
      if (travel > DRAG_THRESHOLD_PX) {
        dragged = true;
      }

      if (dragged) {
        const dx = event.clientX - lastX;
        const dy = event.clientY - lastY;
        const obj = controls.object;
        SCRATCH_EULER.setFromQuaternion(obj.quaternion, "YXZ");
        SCRATCH_EULER.y -= dx * DRAG_LOOK_SENSITIVITY;
        SCRATCH_EULER.x = clamp(
          SCRATCH_EULER.x - dy * DRAG_LOOK_SENSITIVITY,
          ROOM_WALK_BOUNDS.minPitch,
          ROOM_WALK_BOUNDS.maxPitch,
        );
        obj.quaternion.setFromEuler(SCRATCH_EULER);
        obj.updateMatrixWorld();
        gameAnimationBus.livePlayerPose.yaw = normalizeZero(SCRATCH_EULER.y);
        gameAnimationBus.livePlayerPose.pitch = normalizeZero(SCRATCH_EULER.x);
      }

      lastX = event.clientX;
      lastY = event.clientY;
    };

    const handlePointerUp = (event: PointerEvent) => {
      if (event.button !== 0 || !pointerDown) return;
      const wasDragged = dragged;
      cancelActiveDrag();
      if (controls.isLocked) return;

      const store = useGameStore.getState();
      if (store.uiMode !== "playing" || wasDragged) return;

      const rect = dom.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      if (
        event.clientX < rect.left ||
        event.clientX > rect.right ||
        event.clientY < rect.top ||
        event.clientY > rect.bottom
      ) {
        return;
      }

      POINTER_NDC.set(
        ((event.clientX - rect.left) / rect.width) * 2 - 1,
        -((event.clientY - rect.top) / rect.height) * 2 + 1,
      );
      syncDirtyPoseIfNeeded(controls.object);
      controls.object.updateMatrixWorld();
      const hits = performLayer1Raycast(
        scene,
        controls.object as THREE.Camera,
        POINTER_NDC,
      );
      const hitTarget = resolveTargetFromHits(hits, store.game);
      if (hitTarget) {
        executeTargetAction(hitTarget);
        return;
      }

      requestPointerLockSafely();
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (isTypingElement(event.target)) return;
      const store = useGameStore.getState();
      if (store.uiMode !== "playing") {
        pressedKeysRef.current.clear();
        latchedKeysRef.current.clear();
        return;
      }

      pressedKeysRef.current.add(event.code);
      if (!event.repeat) {
        latchedKeysRef.current.add(event.code);
      }

      if (event.repeat || event.ctrlKey || event.metaKey || event.altKey) {
        return;
      }

      const handByCode: Record<string, Hand | undefined> = {
        Digit1: "rock",
        Digit2: "scissors",
        Digit3: "paper",
      };
      const hand = handByCode[event.code];
      if (hand) {
        syncDirtyPoseIfNeeded(controls.object);
        controls.object.updateMatrixWorld();
        const machineId = resolveCabinetIdForHotkey(
          scene,
          controls.object as THREE.Camera,
          store.game,
        );
        if (machineId !== null) {
          store.playMachineAction(machineId, hand);
        }
        return;
      }

      if (event.code === "KeyE" || event.code === "Space") {
        if (
          event.code === "Space" &&
          doc.activeElement instanceof HTMLElement &&
          doc.activeElement !== doc.body &&
          doc.activeElement !== dom
        ) {
          return;
        }
        if (event.code === "Space") {
          event.preventDefault();
        }

        syncDirtyPoseIfNeeded(controls.object);
        controls.object.updateMatrixWorld();
        const hits = performLayer1Raycast(
          scene,
          controls.object as THREE.Camera,
          CENTER_NDC,
        );
        const rayTarget = resolveInteractionTarget(
          hits,
          store.game,
          gameAnimationBus.livePlayerPose,
        );
        if (rayTarget !== null) {
          executeTargetAction(rayTarget);
          return;
        }

        if (event.code === "KeyE") {
          const live = gameAnimationBus.livePlayerPose;
          if (
            canUseTerminalKeyEFallback(
              scene,
              controls.object as THREE.Camera,
              live,
              hits,
            )
          ) {
            store.openTerminal();
            return;
          }

          controls.object.updateMatrixWorld();
          controls.object.getWorldDirection(SCRATCH_LOOK_DIR);
          if (SCRATCH_LOOK_DIR.y <= -0.15) {
            const horizLen = Math.hypot(SCRATCH_LOOK_DIR.x, SCRATCH_LOOK_DIR.z);
            let nearestCoinId: number | null = null;
            let nearestDist = 1.65;
            let losPickablesReady = false;

            for (const coin of store.game.floorCoins) {
              const cdx = coin.x - live.x;
              const cdz = coin.z - live.z;
              const d = Math.hypot(cdx, cdz);
              if (d > nearestDist) continue;

              const xzDot = cdx * SCRATCH_LOOK_DIR.x + cdz * SCRATCH_LOOK_DIR.z;
              if (xzDot <= 0) continue;
              if (
                horizLen >= 0.1 &&
                xzDot / (Math.max(1e-4, d) * horizLen) < 0.75
              ) {
                continue;
              }

              const cdy = 0.095 - live.y;
              const dist3D = Math.hypot(cdx, cdy, cdz);
              const dot3D =
                (cdx * SCRATCH_LOOK_DIR.x +
                  cdy * SCRATCH_LOOK_DIR.y +
                  cdz * SCRATCH_LOOK_DIR.z) /
                Math.max(1e-4, dist3D);
              if (dot3D < 0.8) continue;

              if (
                hits.length > 0 &&
                !hits[0].object.userData?.isFloorCoinPool &&
                hits[0].distance < dist3D - 0.15
              ) {
                continue;
              }

              if (!losPickablesReady) {
                collectVisibleLayer1Objects(scene, LOS_PICKABLES_BUFFER);
                losPickablesReady = true;
              }
              LOS_ORIGIN.set(live.x, live.y, live.z);
              LOS_DIR.set(cdx, cdy, cdz).divideScalar(Math.max(1e-4, dist3D));
              LOS_RAYCASTER.layers.set(1);
              LOS_RAYCASTER.near = 0.05;
              LOS_RAYCASTER.far = Math.max(0.05, dist3D - 0.15);
              LOS_RAYCASTER.set(LOS_ORIGIN, LOS_DIR);
              LOS_HIT_BUFFER.length = 0;
              LOS_RAYCASTER.intersectObjects(
                LOS_PICKABLES_BUFFER,
                false,
                LOS_HIT_BUFFER,
              );

              let blockedByObstacle = false;
              for (let j = 0; j < LOS_HIT_BUFFER.length; j++) {
                if (!LOS_HIT_BUFFER[j].object.userData?.isFloorCoinPool) {
                  blockedByObstacle = true;
                  break;
                }
              }
              if (blockedByObstacle) continue;

              nearestDist = d;
              nearestCoinId = coin.id;
            }
            if (nearestCoinId !== null) {
              store.collectFloorCoinAction(nearestCoinId);
            }
          }
        }
      }
    };

    const handleKeyUp = (event: KeyboardEvent) => {
      pressedKeysRef.current.delete(event.code);
    };

    const handleWindowBlur = () => {
      pressedKeysRef.current.clear();
      latchedKeysRef.current.clear();
      cancelActiveDrag();
    };

    dom.addEventListener("pointerdown", handlePointerDown);
    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerup", handlePointerUp);
    window.addEventListener("pointercancel", cancelActiveDrag);
    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("keyup", handleKeyUp);
    window.addEventListener("blur", handleWindowBlur);

    return () => {
      unsubscribeDragGuard();
      unregisterHooks();
      doc.removeEventListener("mousemove", handleLockedMouseMoveCapture, true);
      controls.removeEventListener("lock", handleLock);
      controls.removeEventListener("unlock", handleUnlock);
      doc.removeEventListener("pointerlockerror", handlePointerLockError);
      dom.removeEventListener("pointerdown", handlePointerDown);
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", handlePointerUp);
      window.removeEventListener("pointercancel", cancelActiveDrag);
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("keyup", handleKeyUp);
      window.removeEventListener("blur", handleWindowBlur);
      controls.dispose();
      controlsRef.current = null;
      lastSentTargetRef.current = null;
      pressedKeysRef.current.clear();
      latchedKeysRef.current.clear();
    };
  }, [camera, gl, scene]);

  useFrame((_, rawDelta) => {
    const controls = controlsRef.current;
    if (!controls) return;

    const dt = Math.min(rawDelta, 0.05);
    const obj = controls.object;
    const live = gameAnimationBus.livePlayerPose;

    if (gameAnimationBus.poseDirty) {
      obj.position.set(live.x, live.y, live.z);
      obj.rotation.set(live.pitch, live.yaw, 0, "YXZ");
      obj.updateMatrixWorld();
      gameAnimationBus.poseDirty = false;
    }

    const store = useGameStore.getState();
    if (store.uiMode !== "playing") {
      if (pressedKeysRef.current.size > 0) {
        pressedKeysRef.current.clear();
      }
      if (latchedKeysRef.current.size > 0) {
        latchedKeysRef.current.clear();
      }
      if (gameAnimationBus.cameraShakeMs > 0) {
        gameAnimationBus.cameraShakeMs = 0;
        obj.position.set(live.x, live.y, live.z);
      }
      reconcileNonPlayingTarget(store, lastSentTargetRef, getLatestGameStore);
      return;
    }

    SCRATCH_EULER.setFromQuaternion(obj.quaternion, "YXZ");
    let yaw = SCRATCH_EULER.y;
    let pitch = clamp(
      SCRATCH_EULER.x,
      ROOM_WALK_BOUNDS.minPitch,
      ROOM_WALK_BOUNDS.maxPitch,
    );

    const keys = pressedKeysRef.current;
    const latched = latchedKeysRef.current;
    const hasKey = (code: string): boolean =>
      keys.has(code) || latched.has(code);

    const yawDir =
      Number(hasKey("ArrowLeft")) - Number(hasKey("ArrowRight"));
    const pitchDir =
      Number(hasKey("ArrowUp")) - Number(hasKey("ArrowDown"));

    if (yawDir !== 0 || pitchDir !== 0) {
      yaw += yawDir * PLAYER_MOVEMENT.keyYawSpeed * dt;
      pitch = clamp(
        pitch + pitchDir * PLAYER_MOVEMENT.keyPitchSpeed * dt,
        ROOM_WALK_BOUNDS.minPitch,
        ROOM_WALK_BOUNDS.maxPitch,
      );
      obj.rotation.set(pitch, yaw, 0, "YXZ");
    } else if (Math.abs(pitch - SCRATCH_EULER.x) > 1e-6) {
      obj.rotation.set(pitch, yaw, 0, "YXZ");
    }

    live.yaw = normalizeZero(yaw);
    live.pitch = normalizeZero(pitch);

    const moveForward = Number(hasKey("KeyW")) - Number(hasKey("KeyS"));
    const moveRight = Number(hasKey("KeyD")) - Number(hasKey("KeyA"));
    if (moveForward !== 0 || moveRight !== 0) {
      const len = Math.hypot(moveForward, moveRight);
      const nf = moveForward / len;
      const nr = moveRight / len;
      const isSprinting =
        hasKey("ShiftLeft") || hasKey("ShiftRight");
      const speed = isSprinting
        ? PLAYER_MOVEMENT.sprintSpeed
        : PLAYER_MOVEMENT.walkSpeed;

      const fx = -Math.sin(yaw);
      const fz = -Math.cos(yaw);
      const rx = Math.cos(yaw);
      const rz = -Math.sin(yaw);

      const dx = (fx * nf + rx * nr) * speed * dt;
      const dz = (fz * nf + rz * nr) * speed * dt;

      const resolved = resolvePlayerMovement(
        live.x,
        live.z,
        dx,
        dz,
        store.game.machines.length,
      );
      live.x = resolved.x;
      live.y = ROOM_WALK_BOUNDS.eyeHeight;
      live.z = resolved.z;
    }
    latched.clear();

    // gameAnimationBus.cameraShakeMs の唯一の減算オーナー
    let shakeX = 0;
    let shakeY = 0;
    if (gameAnimationBus.cameraShakeMs > 0) {
      const shakeDt = Math.min(rawDelta, 0.25);
      gameAnimationBus.cameraShakeMs = Math.max(
        0,
        gameAnimationBus.cameraShakeMs - shakeDt * 1000,
      );
      if (gameAnimationBus.cameraShakeMs > 0) {
        shakePhaseRef.current += dt * 42;
        const ratio = Math.min(1, gameAnimationBus.cameraShakeMs / 450);
        const amp = gameAnimationBus.cameraShakeIntensity * ratio;
        shakeX = Math.sin(shakePhaseRef.current * 1.7) * amp;
        shakeY = Math.cos(shakePhaseRef.current * 2.3) * amp;
      }
    }

    obj.position.set(live.x + shakeX, live.y + shakeY, live.z);
    obj.updateMatrixWorld();

    const hits = performLayer1Raycast(
      scene,
      obj as THREE.Camera,
      CENTER_NDC,
    );
    const nextTarget = resolveTargetFromHits(hits, store.game);
    reconcilePlayingTarget(
      store,
      lastSentTargetRef,
      nextTarget,
      getLatestGameStore,
    );
  });

  return null;
}
