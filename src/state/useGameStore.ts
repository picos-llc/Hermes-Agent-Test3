import { create } from "zustand";
import { retroAudio } from "../game/audio";
import {
  CABINET_BUTTON_LOCAL_OFFSETS,
  CABINET_SLOTS,
  FLOOR_COIN_MAGNET_RADIUS,
  TERMINAL_POSE,
} from "../game/constants";
import {
  clampPlayerPose,
  claimLuckyEvent,
  collectFloorCoin,
  createInitialGameState,
  formatYen,
  getLuckyMedalPosition,
  isGameCleared,
  isValidHand,
  playMachine,
  purchaseNewMachine,
  tickGame,
  upgradeAutoSensorSync,
  upgradeLuckyAutoCatch,
  upgradeMachine,
  upgradeRouletteSkip,
} from "../game/engine";
import {
  clearGameState,
  loadGameState,
  saveGameState,
} from "../game/storage";
import type {
  CollectionEvent,
  FloorCoin,
  GameState,
  Hand,
  LuckyClaimResult,
  LuckyRewardKind,
  MachineState,
  PlayerPose,
  PlayResult,
  UpgradeKind,
} from "../game/types";

export type UiMode = "playing" | "terminal" | "modal";
export type ActiveModalKind =
  | "none"
  | "story"
  | "debt_cleared"
  | "ending"
  | "reset_confirm";

export type TargetedEntity =
  | null
  | { kind: "button"; machineId: number; hand: Hand }
  | { kind: "floor_coin"; coinId: number; value: number }
  | { kind: "terminal" }
  | { kind: "golden_medal" };

export interface SpinningMachineState {
  startedAtMs: number;
  durationMs: number;
  targetWedge: number;
  result: PlayResult;
}

export interface ToastMessage {
  id: number;
  title: string;
  detail: string;
  tone: "danger" | "lucky" | "info";
}

export interface FloatingPopup {
  id: number;
  text: string;
  tone: "win" | "lose" | "draw" | "coin" | "lucky";
  machineId?: number;
  createdAtMs: number;
}

export interface ButtonPressEvent {
  machineId: number;
  hand: Hand;
  triggeredAtMs: number;
  isAuto: boolean;
}

export interface CoinBurstEvent {
  id: number;
  machineId: number;
  amount: number;
  coinCount: number;
  coinTier: number;
  triggeredAtMs: number;
}

export interface RouletteChaseState {
  machineId: number;
  active: boolean;
  currentWedge: number;
  targetWedge: number;
  step: number;
  totalSteps: number;
  startedAtMs: number;
}

export interface RenderMetrics {
  calls: number;
  triangles: number;
  lines: number;
  points: number;
  geometries: number;
  textures: number;
  programs: number;
  width: number;
  height: number;
  dpr: number;
  contextLost: boolean;
  updatedAtMs: number;
}

export interface ImperativeAnimationBus {
  buttonPresses: Record<number, ButtonPressEvent | undefined>;
  coinBursts: CoinBurstEvent[];
  rouletteChases: Record<number, RouletteChaseState | undefined>;
  collectionFlashMs: number;
  cameraShakeMs: number;
  cameraShakeIntensity: number;
  renderMetrics: RenderMetrics;
  livePlayerPose: PlayerPose;
  poseDirty: boolean;
  cameraDistanceToMachine: (machineId: number) => number;
}

export interface SceneHooks {
  onPoseSnap?: (pose: PlayerPose) => void;
  clampWalkablePose?: (pose: PlayerPose) => PlayerPose;
  onUnlockPointer?: () => void;
}

export interface ActionOutcome {
  ok: boolean;
  reason?: string;
  result?: PlayResult | null;
  collection?: CollectionEvent | null;
  coin?: FloorCoin | null;
  claim?: LuckyClaimResult | null;
  kind?: string;
}

export interface Janken3DBridge {
  getState: () => {
    game: GameState;
    uiMode: UiMode;
    activeModal: ActiveModalKind;
    targetedEntity: TargetedEntity;
    isPointerLocked: boolean;
    spinningMachineIds: Record<number, SpinningMachineState>;
    player: PlayerPose & {
      isLocked: boolean;
      nearTarget: TargetedEntity;
      activeModal: ActiveModalKind;
    };
  };
  setPlayerPose: (pose: Partial<PlayerPose>) => PlayerPose;
  getInteractables: () => {
    cabinets: Array<{
      id: number;
      name: string;
      x: number;
      y: number;
      z: number;
      rotY: number;
      buttons: Record<Hand, { x: number; y: number; z: number }>;
    }>;
    terminal: { id: "terminal"; x: number; y: number; z: number; rotY: number };
    floorCoins: Array<{
      id: number;
      kind: FloorCoin["kind"];
      value: number;
      x: number;
      y: number;
      z: number;
      yaw: number;
    }>;
    goldenMedal: null | {
      id: number;
      kind: LuckyRewardKind;
      x: number;
      y: number;
      z: number;
      remainingMs: number;
      autoCatchRemainingMs: number | null;
    };
  };
  interact: (targetId?: string) => ActionOutcome;
  playCabinet: (machineId: number, hand: Hand) => ActionOutcome;
  collectFloorCoin: (coinId: number) => ActionOutcome;
  claimLucky: () => ActionOutcome;
  openTerminal: () => void;
  closeTerminal: () => void;
  getRenderMetrics: () => RenderMetrics;
}

declare global {
  interface Window {
    __JANKEN_3D__?: Janken3DBridge;
  }
}

const MAX_COIN_BURSTS = 32;
const MAX_POPUPS = 12;

function createEmptyRenderMetrics(): RenderMetrics {
  return {
    calls: 0,
    triangles: 0,
    lines: 0,
    points: 0,
    geometries: 0,
    textures: 0,
    programs: 0,
    width: 0,
    height: 0,
    dpr: 1,
    contextLost: false,
    updatedAtMs: 0,
  };
}

function cloneMachine(m: MachineState): MachineState {
  return {
    ...m,
    nextHint: m.nextHint ? { ...m.nextHint } : null,
    lastResult: m.lastResult ? { ...m.lastResult } : null,
  };
}

export function cloneGameState(game: GameState): GameState {
  return {
    ...game,
    machines: game.machines.map(cloneMachine),
    floorCoins: game.floorCoins.map((c) => ({ ...c })),
    luckyEvent: game.luckyEvent ? { ...game.luckyEvent } : null,
    playerPose: { ...game.playerPose },
  };
}

function isSameTarget(a: TargetedEntity, b: TargetedEntity): boolean {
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

const initialLoadedGame = loadGameState();

export const gameAnimationBus: ImperativeAnimationBus = {
  buttonPresses: {},
  coinBursts: [],
  rouletteChases: {},
  collectionFlashMs: 0,
  cameraShakeMs: 0,
  cameraShakeIntensity: 0,
  renderMetrics: createEmptyRenderMetrics(),
  livePlayerPose: { ...initialLoadedGame.playerPose },
  poseDirty: false,
  cameraDistanceToMachine(machineId: number): number {
    const slot = CABINET_SLOTS[machineId - 1];
    if (!slot) return Infinity;
    return Math.hypot(
      gameAnimationBus.livePlayerPose.x - slot.x,
      gameAnimationBus.livePlayerPose.z - slot.z,
    );
  },
};

function resetAnimationBus(pose: PlayerPose): void {
  gameAnimationBus.buttonPresses = {};
  gameAnimationBus.coinBursts.length = 0;
  gameAnimationBus.rouletteChases = {};
  gameAnimationBus.collectionFlashMs = 0;
  gameAnimationBus.cameraShakeMs = 0;
  gameAnimationBus.cameraShakeIntensity = 0;
  gameAnimationBus.livePlayerPose = { ...pose };
  gameAnimationBus.poseDirty = true;
}

function pushCoinBurst(event: Omit<CoinBurstEvent, "id">): void {
  nextCoinBurstSeq += 1;
  gameAnimationBus.coinBursts.push({
    ...event,
    id: nextCoinBurstSeq,
  });
  while (gameAnimationBus.coinBursts.length > MAX_COIN_BURSTS) {
    gameAnimationBus.coinBursts.shift();
  }
}

function unlockPointerSafely(): void {
  sceneHooks.onUnlockPointer?.();
  if (typeof document !== "undefined" && document.pointerLockElement) {
    try {
      document.exitPointerLock?.();
    } catch {
      // ignore exitPointerLock failures in restricted environments
    }
  }
}

let sceneHooks: SceneHooks = {};
let nextToastSeq = 0;
let nextPopupSeq = 0;
let nextCoinBurstSeq = 0;
let runEpoch = 0;

const spinTimers = new Map<number, ReturnType<typeof setTimeout>>();
let toastTimer: ReturnType<typeof setTimeout> | null = null;
let collectionAlertTimer: ReturnType<typeof setTimeout> | null = null;
const popupTimers = new Map<number, ReturnType<typeof setTimeout>>();

export function registerSceneHooks(hooks: SceneHooks): () => void {
  sceneHooks = hooks;
  return () => {
    if (sceneHooks === hooks) {
      sceneHooks = {};
    }
  };
}

export function clearAllStoreTimers(): void {
  for (const timer of spinTimers.values()) {
    clearTimeout(timer);
  }
  spinTimers.clear();

  if (toastTimer !== null) {
    clearTimeout(toastTimer);
    toastTimer = null;
  }

  if (collectionAlertTimer !== null) {
    clearTimeout(collectionAlertTimer);
    collectionAlertTimer = null;
  }

  for (const timer of popupTimers.values()) {
    clearTimeout(timer);
  }
  popupTimers.clear();
}

export function cleanupStoreTimers(): void {
  runEpoch += 1;
  clearAllStoreTimers();
}

export interface GameStoreState {
  game: GameState;
  uiMode: UiMode;
  activeModal: ActiveModalKind;
  targetedEntity: TargetedEntity;
  isPointerLocked: boolean;
  spinningMachineIds: Record<number, SpinningMachineState>;
  toast: ToastMessage | null;
  floatingPopups: FloatingPopup[];
  collectionAlertActive: boolean;
  runEpoch: number;

  tick: (deltaMs: number) => void;
  playMachineAction: (machineId: number, hand: Hand) => ActionOutcome;
  collectFloorCoinAction: (coinId: number) => ActionOutcome;
  claimLuckyAction: (isAuto?: boolean) => ActionOutcome;
  selectMachine: (machineId: number) => void;
  purchaseNewMachineAction: () => boolean;
  upgradeMachineAction: (machineId: number, kind: UpgradeKind) => boolean;
  upgradeAutoSensorSyncAction: (machineId: number) => boolean;
  upgradeRouletteSkipAction: (machineId: number) => boolean;
  upgradeLuckyAutoCatchAction: () => boolean;
  setUiMode: (mode: UiMode) => void;
  openTerminal: () => void;
  closeTerminal: () => void;
  openModal: (kind: Exclude<ActiveModalKind, "none">) => void;
  dismissModal: () => void;
  setTargetedEntity: (target: TargetedEntity) => void;
  setPointerLocked: (locked: boolean) => void;
  setPlayerPose: (pose: Partial<PlayerPose>) => PlayerPose;
  toggleMute: () => void;
  requestReset: () => void;
  resetGame: (options?: {
    preserveMuted?: boolean;
    openStory?: boolean;
  }) => void;
  saveNow: () => void;
  showToast: (
    title: string,
    detail: string,
    tone?: ToastMessage["tone"],
  ) => void;
  clearToast: () => void;
}

export const useGameStore = create<GameStoreState>((set, get) => {
  const addFloatingPopup = (
    text: string,
    tone: FloatingPopup["tone"],
    machineId?: number,
  ) => {
    nextPopupSeq += 1;
    const id = nextPopupSeq;
    const createdAtMs =
      typeof performance !== "undefined" ? performance.now() : Date.now();
    set((state) => ({
      floatingPopups: [
        ...state.floatingPopups.slice(-(MAX_POPUPS - 1)),
        { id, text, tone, machineId, createdAtMs },
      ],
    }));
    const timer = setTimeout(() => {
      popupTimers.delete(id);
      set((state) => ({
        floatingPopups: state.floatingPopups.filter((p) => p.id !== id),
      }));
    }, 1250);
    popupTimers.set(id, timer);
  };

  const handleCollections = (collections: CollectionEvent[]) => {
    if (collections.length === 0) return;
    const last = collections[collections.length - 1];
    const total = collections.reduce((sum, c) => sum + c.amount, 0);

    retroAudio.playCollection({ force: true });
    gameAnimationBus.collectionFlashMs = 3500;
    gameAnimationBus.cameraShakeMs = 450;
    gameAnimationBus.cameraShakeIntensity = 0.045;

    set({ collectionAlertActive: true });
    if (collectionAlertTimer !== null) {
      clearTimeout(collectionAlertTimer);
    }
    collectionAlertTimer = setTimeout(() => {
      collectionAlertTimer = null;
      set({ collectionAlertActive: false });
    }, 3500);

    get().showToast(
      `闇金が取り立てに来た！ -${formatYen(total)}`,
      last.debtCleared
        ? "借金1,000万円を完済した！あとは闇金の100億円をむしり取れ！"
        : `残り借金: ${formatYen(last.remainingDebt)}（次のライン: ${last.nextThreshold ? formatYen(last.nextThreshold) : "-"}）`,
      "danger",
    );

    if (last.debtCleared && !get().game.debtClearedSeen) {
      set((state) => {
        const nextGame = cloneGameState(state.game);
        nextGame.debtClearedSeen = true;
        return {
          game: nextGame,
          uiMode: "modal",
          activeModal: "debt_cleared",
          targetedEntity: null,
        };
      });
      unlockPointerSafely();
    }
  };

  const handleLuckyClaims = (claims: LuckyClaimResult[]) => {
    if (claims.length === 0) return;
    retroAudio.playLucky({ force: true });
    for (const c of claims) {
      const prefix = c.autoCollected ? "[自動回収] " : "";
      if (c.kind === "jackpot_cash") {
        addFloatingPopup(`+${formatYen(c.cashGained)}`, "lucky");
        get().showToast(
          `${prefix}黄金の闇金メダル獲得！`,
          `闇金から ${formatYen(c.cashGained)} を強奪した！`,
          "lucky",
        );
      } else {
        addFloatingPopup("ALL FEVER!", "lucky");
        get().showToast(
          `${prefix}黄金の闇金メダル獲得！`,
          "全筐体が一斉に MAX FEVER 突入！",
          "lucky",
        );
      }
    }
  };

  const checkEnding = () => {
    const state = get();
    if (isGameCleared(state.game) && !state.game.endingSeen) {
      retroAudio.playLucky({ force: true });
      set((s) => {
        const nextGame = cloneGameState(s.game);
        nextGame.endingSeen = true;
        return {
          game: nextGame,
          uiMode: "modal",
          activeModal: "ending",
          targetedEntity: null,
        };
      });
      unlockPointerSafely();
    }
  };

  const startMachineSpin = (
    machineId: number,
    coinTier: number,
    result: PlayResult,
    collection: CollectionEvent | null,
  ) => {
    const prevTimer = spinTimers.get(machineId);
    if (prevTimer !== undefined) {
      clearTimeout(prevTimer);
      spinTimers.delete(machineId);
    }

    const capturedEpoch = runEpoch;
    const targetWedge =
      result.rouletteIndex >= 0 && result.rouletteIndex < 12
        ? result.rouletteIndex
        : 0;
    const prevChase = gameAnimationBus.rouletteChases[machineId];
    const startWedge = prevChase ? prevChase.currentWedge % 12 : 0;
    const totalSteps = 24 + ((targetWedge - startWedge + 12) % 12);

    let estimatedDurationMs = 0;
    for (let s = 1; s < totalSteps; s++) {
      const progress = s / totalSteps;
      estimatedDurationMs += Math.round(22 + progress * progress * 105);
    }

    const startedAtMs =
      typeof performance !== "undefined" ? performance.now() : Date.now();
    let step = 0;
    let current = ((targetWedge - totalSteps) % 12 + 12) % 12;

    gameAnimationBus.rouletteChases[machineId] = {
      machineId,
      active: true,
      currentWedge: startWedge,
      targetWedge,
      step: 0,
      totalSteps,
      startedAtMs,
    };

    set((state) => ({
      spinningMachineIds: {
        ...state.spinningMachineIds,
        [machineId]: {
          startedAtMs,
          durationMs: estimatedDurationMs,
          targetWedge,
          result,
        },
      },
    }));

    const tickStep = () => {
      if (capturedEpoch !== runEpoch) return;

      current = (current + 1) % 12;
      step += 1;

      const chase = gameAnimationBus.rouletteChases[machineId];
      if (chase) {
        chase.currentWedge = current;
        chase.step = step;
      }

      if (step >= totalSteps) {
        spinTimers.delete(machineId);
        if (chase) {
          chase.active = false;
          chase.currentWedge = targetWedge;
        }

        set((state) => {
          const nextSpinning = { ...state.spinningMachineIds };
          delete nextSpinning[machineId];
          return { spinningMachineIds: nextSpinning };
        });

        retroAudio.playRouletteStop({ force: true });
        retroAudio.playWin(result.rouletteMultiplier >= 10, { force: true });

        pushCoinBurst({
          machineId,
          amount: result.payout,
          coinCount: Math.min(
            24,
            Math.max(4, Math.round(Math.log10(Math.max(10, result.payout)) * 4)),
          ),
          coinTier,
          triggeredAtMs:
            typeof performance !== "undefined" ? performance.now() : Date.now(),
        });

        addFloatingPopup(
          `+${formatYen(result.payout)} (×${result.rouletteMultiplier})`,
          "win",
          machineId,
        );
        if (collection) handleCollections([collection]);
        checkEnding();
        get().saveNow();
        return;
      }

      retroAudio.playRouletteTick({ force: true });
      const progress = step / totalSteps;
      const delay = Math.round(22 + progress * progress * 105);
      const timer = setTimeout(tickStep, delay);
      spinTimers.set(machineId, timer);
    };

    tickStep();
  };

  return {
    game: initialLoadedGame,
    uiMode: initialLoadedGame.storySeen ? "playing" : "modal",
    activeModal: initialLoadedGame.storySeen ? "none" : "story",
    targetedEntity: null,
    isPointerLocked: false,
    spinningMachineIds: {},
    toast: null,
    floatingPopups: [],
    collectionAlertActive: false,
    runEpoch: 0,

    showToast: (title, detail, tone = "info") => {
      nextToastSeq += 1;
      const id = nextToastSeq;
      set({ toast: { id, title, detail, tone } });
      if (toastTimer !== null) {
        clearTimeout(toastTimer);
      }
      toastTimer = setTimeout(() => {
        toastTimer = null;
        set((state) => (state.toast?.id === id ? { toast: null } : {}));
      }, 4500);
    },

    clearToast: () => {
      if (toastTimer !== null) {
        clearTimeout(toastTimer);
        toastTimer = null;
      }
      set({ toast: null });
    },

    tick: (deltaMs) => {
      const safeDelta = Number.isFinite(deltaMs)
        ? Math.max(0, Math.min(deltaMs, 1000))
        : 0;
      if (safeDelta <= 0) {
        return;
      }
      const draft = cloneGameState(get().game);
      draft.playerPose = { ...gameAnimationBus.livePlayerPose };

      const magnetCollected: FloorCoin[] = [];
      const magnetCollections: CollectionEvent[] = [];

      if (get().uiMode === "playing" && !isGameCleared(draft)) {
        const px = gameAnimationBus.livePlayerPose.x;
        const pz = gameAnimationBus.livePlayerPose.z;
        const nearbyIds: number[] = [];
        for (const coin of draft.floorCoins) {
          if (Math.hypot(px - coin.x, pz - coin.z) <= FLOOR_COIN_MAGNET_RADIUS) {
            nearbyIds.push(coin.id);
          }
        }
        for (const id of nearbyIds) {
          const picked = collectFloorCoin(draft, id);
          if (picked) {
            magnetCollected.push(picked.coin);
            if (picked.collection) magnetCollections.push(picked.collection);
          }
        }
      }

      const spinningKeys = Object.keys(get().spinningMachineIds);
      const skipAutoMachineIds =
        spinningKeys.length > 0
          ? new Set(spinningKeys.map((k) => Number(k)).filter(Number.isFinite))
          : undefined;

      const { plays, collections, luckyClaims } = tickGame(
        draft,
        safeDelta,
        Math.random,
        skipAutoMachineIds ? { skipAutoMachineIds } : undefined,
      );
      set({ game: draft });

      if (magnetCollected.length > 0) {
        retroAudio.playPickUp({ force: true });
        for (const c of magnetCollected) {
          addFloatingPopup(`+${formatYen(c.value)}`, "coin");
        }
      }

      const nowMs =
        typeof performance !== "undefined" ? performance.now() : Date.now();
      const activeSpinning = get().spinningMachineIds;
      for (const play of plays) {
        const isMachineSpinning = Boolean(activeSpinning[play.machineId]);
        if (!isMachineSpinning) {
          gameAnimationBus.buttonPresses[play.machineId] = {
            machineId: play.machineId,
            hand: play.playerHand,
            triggeredAtMs: nowMs,
            isAuto: true,
          };
        }

        const dist = gameAnimationBus.cameraDistanceToMachine(play.machineId);
        if (play.outcome === "win") {
          const m = draft.machines.find((item) => item.id === play.machineId);
          if (!isMachineSpinning) {
            gameAnimationBus.rouletteChases[play.machineId] = {
              machineId: play.machineId,
              active: false,
              currentWedge: Math.max(0, play.rouletteIndex),
              targetWedge: Math.max(0, play.rouletteIndex),
              step: 0,
              totalSteps: 0,
              startedAtMs: nowMs,
            };
          }
          pushCoinBurst({
            machineId: play.machineId,
            amount: play.payout,
            coinCount: Math.min(
              18,
              Math.max(3, Math.round(Math.log10(Math.max(10, play.payout)) * 3)),
            ),
            coinTier: m?.coinTier ?? 0,
            triggeredAtMs: nowMs,
          });
          retroAudio.playWin(play.rouletteMultiplier >= 10, {
            distanceMeters: dist,
          });
        } else if (play.outcome === "draw") {
          retroAudio.playDraw({ distanceMeters: dist });
        } else {
          retroAudio.playLose({ distanceMeters: dist });
        }
      }

      if (luckyClaims.length > 0) {
        handleLuckyClaims(luckyClaims);
      }

      const allCollections = [...magnetCollections, ...collections];
      if (allCollections.length > 0) {
        handleCollections(allCollections);
      }

      checkEnding();
    },

    playMachineAction: (machineId, hand) => {
      if (!isValidHand(hand)) {
        return { ok: false, reason: "invalid_hand" };
      }

      const currentState = get();
      if (currentState.spinningMachineIds[machineId]) {
        return { ok: false, reason: "spinning" };
      }

      const draft = cloneGameState(currentState.game);
      draft.playerPose = { ...gameAnimationBus.livePlayerPose };

      const targetMachine = draft.machines.find((m) => m.id === machineId);
      if (!targetMachine) {
        return { ok: false, reason: "machine_not_found" };
      }

      const { result, collection } = playMachine(
        draft,
        machineId,
        hand,
        Math.random,
        false,
      );
      if (!result) {
        return { ok: false, reason: "insufficient_cash" };
      }

      draft.selectedMachineId = machineId;
      set({ game: draft });

      retroAudio.playButton({ force: true });
      const nowMs =
        typeof performance !== "undefined" ? performance.now() : Date.now();
      gameAnimationBus.buttonPresses[machineId] = {
        machineId,
        hand,
        triggeredAtMs: nowMs,
        isAuto: false,
      };

      if (result.outcome === "win") {
        if (!targetMachine.rouletteSkip) {
          get().saveNow();
          startMachineSpin(
            machineId,
            targetMachine.coinTier,
            result,
            collection,
          );
          return { ok: true, result, collection };
        }

        retroAudio.playWin(result.rouletteMultiplier >= 10, { force: true });
        pushCoinBurst({
          machineId,
          amount: result.payout,
          coinCount: Math.min(
            24,
            Math.max(4, Math.round(Math.log10(Math.max(10, result.payout)) * 4)),
          ),
          coinTier: targetMachine.coinTier,
          triggeredAtMs: nowMs,
        });
        addFloatingPopup(
          `+${formatYen(result.payout)} (×${result.rouletteMultiplier})`,
          "win",
          machineId,
        );
      } else if (result.outcome === "draw") {
        retroAudio.playDraw({ force: true });
        addFloatingPopup("アイコ！（返還）", "draw", machineId);
      } else {
        retroAudio.playLose({ force: true });
        addFloatingPopup(
          `ズコッ -${formatYen(result.bet)}`,
          "lose",
          machineId,
        );
      }

      if (collection) handleCollections([collection]);
      checkEnding();
      get().saveNow();
      return { ok: true, result, collection };
    },

    collectFloorCoinAction: (coinId) => {
      const draft = cloneGameState(get().game);
      draft.playerPose = { ...gameAnimationBus.livePlayerPose };
      const picked = collectFloorCoin(draft, coinId);
      if (!picked) {
        return { ok: false, reason: "coin_not_found" };
      }

      set({ game: draft });
      retroAudio.playPickUp({ force: true });
      addFloatingPopup(`+${formatYen(picked.coin.value)}`, "coin");
      if (picked.collection) handleCollections([picked.collection]);
      checkEnding();
      get().saveNow();
      return { ok: true, coin: picked.coin, collection: picked.collection };
    },

    claimLuckyAction: (isAuto = false) => {
      const draft = cloneGameState(get().game);
      draft.playerPose = { ...gameAnimationBus.livePlayerPose };
      const claim = claimLuckyEvent(draft, isAuto);
      if (!claim) {
        return { ok: false, reason: "no_lucky_event" };
      }

      set({ game: draft });
      handleLuckyClaims([claim]);
      if (claim.collection) handleCollections([claim.collection]);
      checkEnding();
      get().saveNow();
      return { ok: true, claim, collection: claim.collection };
    },

    selectMachine: (machineId) => {
      set((state) => {
        if (!state.game.machines.some((m) => m.id === machineId)) {
          return {};
        }
        const nextGame = cloneGameState(state.game);
        nextGame.selectedMachineId = machineId;
        return { game: nextGame };
      });
    },

    purchaseNewMachineAction: () => {
      const draft = cloneGameState(get().game);
      const added = purchaseNewMachine(draft);
      if (!added) return false;

      set({ game: draft });
      retroAudio.playUpgrade({ force: true });
      get().showToast(
        `${added.name} を増設！`,
        "初期状態（1円玉）から魔改造して育てよう！",
        "info",
      );
      get().saveNow();
      return true;
    },

    upgradeMachineAction: (machineId, kind) => {
      const draft = cloneGameState(get().game);
      if (!upgradeMachine(draft, machineId, kind)) return false;

      set({ game: draft });
      retroAudio.playUpgrade({ force: true });
      get().saveNow();
      return true;
    },

    upgradeAutoSensorSyncAction: (machineId) => {
      const draft = cloneGameState(get().game);
      if (!upgradeAutoSensorSync(draft, machineId)) return false;

      const machine = draft.machines.find((m) => m.id === machineId);
      set({ game: draft });
      retroAudio.playUpgrade({ force: true });
      get().showToast(
        `${machine?.name ?? `${machineId}号機`} AIオート連動 完了！`,
        "オート連打がセンサーの予測を使って最適手を選びます。",
        "lucky",
      );
      get().saveNow();
      return true;
    },

    upgradeRouletteSkipAction: (machineId) => {
      const draft = cloneGameState(get().game);
      if (!upgradeRouletteSkip(draft, machineId)) return false;

      const machine = draft.machines.find((m) => m.id === machineId);
      set({ game: draft });
      retroAudio.playUpgrade({ force: true });
      get().showToast(
        `${machine?.name ?? `${machineId}号機`} ルーレットスキップ搭載！`,
        "勝利時の焦らし演出をスキップして高速周回できます。",
        "info",
      );
      get().saveNow();
      return true;
    },

    upgradeLuckyAutoCatchAction: () => {
      const draft = cloneGameState(get().game);
      if (!upgradeLuckyAutoCatch(draft)) return false;

      set({ game: draft });
      retroAudio.playUpgrade({ force: true });
      get().showToast(
        "監視ハック装置 導入完了！",
        "今後出現する黄金の闇金メダルを天井レーザーで自動回収します。",
        "lucky",
      );
      get().saveNow();
      return true;
    },

    setUiMode: (mode) => {
      if (mode !== "playing") {
        unlockPointerSafely();
      }
      set((state) => ({
        uiMode: mode,
        activeModal: mode === "modal" ? state.activeModal : "none",
        targetedEntity: mode === "playing" ? state.targetedEntity : null,
      }));
    },

    openTerminal: () => {
      const current = get();
      if (current.activeModal !== "none" || current.uiMode === "modal") {
        return;
      }
      unlockPointerSafely();
      set({
        uiMode: "terminal",
        activeModal: "none",
        targetedEntity: null,
      });
    },

    closeTerminal: () => {
      set((state) =>
        state.uiMode === "terminal"
          ? { uiMode: "playing", activeModal: "none" }
          : {},
      );
    },

    openModal: (kind) => {
      unlockPointerSafely();
      set({
        uiMode: "modal",
        activeModal: kind,
        targetedEntity: null,
      });
    },

    dismissModal: () => {
      const current = get();
      if (current.uiMode !== "modal" || current.activeModal === "none") {
        return;
      }
      if (current.activeModal === "story" && !current.game.storySeen) {
        const draft = cloneGameState(current.game);
        draft.storySeen = true;
        set({
          game: draft,
          uiMode: "playing",
          activeModal: "none",
        });
        get().saveNow();
        return;
      }

      set({
        uiMode: "playing",
        activeModal: "none",
      });
    },

    setTargetedEntity: (target) => {
      if (isSameTarget(get().targetedEntity, target)) return;
      set({ targetedEntity: target });
    },

    setPointerLocked: (locked) => {
      if (get().isPointerLocked === locked) return;
      set({ isPointerLocked: locked });
    },

    setPlayerPose: (pose) => {
      const state = get();
      const baseClamped = clampPlayerPose(
        { ...gameAnimationBus.livePlayerPose, ...pose },
        state.game.machines.length,
      );
      const clamped = sceneHooks.clampWalkablePose
        ? sceneHooks.clampWalkablePose(baseClamped)
        : baseClamped;

      gameAnimationBus.livePlayerPose = { ...clamped };
      gameAnimationBus.poseDirty = true;
      sceneHooks.onPoseSnap?.({ ...clamped });

      set((s) => {
        const nextGame = cloneGameState(s.game);
        nextGame.playerPose = { ...clamped };
        return { game: nextGame };
      });

      return { ...clamped };
    },

    toggleMute: () => {
      const draft = cloneGameState(get().game);
      draft.muted = !draft.muted;
      retroAudio.muted = draft.muted;
      set({ game: draft });
      get().saveNow();
    },

    requestReset: () => {
      get().openModal("reset_confirm");
    },

    resetGame: (options) => {
      const prevMuted = get().game.muted;
      const preserveMuted = options?.preserveMuted ?? true;
      const openStory = options?.openStory ?? true;

      runEpoch += 1;
      clearAllStoreTimers();
      clearGameState();

      const fresh = createInitialGameState();
      if (preserveMuted) {
        fresh.muted = prevMuted;
      }
      if (!openStory) {
        fresh.storySeen = true;
      }
      retroAudio.muted = fresh.muted;

      resetAnimationBus(fresh.playerPose);

      if (openStory) {
        unlockPointerSafely();
      }

      set((state) => ({
        game: fresh,
        uiMode: openStory ? "modal" : "playing",
        activeModal: openStory ? "story" : "none",
        targetedEntity: null,
        spinningMachineIds: {},
        toast: null,
        floatingPopups: [],
        collectionAlertActive: false,
        runEpoch: state.runEpoch + 1,
      }));
    },

    saveNow: () => {
      const state = get();
      const toSave = cloneGameState(state.game);
      toSave.playerPose = { ...gameAnimationBus.livePlayerPose };
      saveGameState(toSave);
    },
  };
});

function computeButtonWorldPosition(
  slot: (typeof CABINET_SLOTS)[number],
  hand: Hand,
): { x: number; y: number; z: number } {
  const { lx, ly, lz } = CABINET_BUTTON_LOCAL_OFFSETS[hand];
  const cos = Math.cos(slot.rotY);
  const sin = Math.sin(slot.rotY);
  return {
    x: slot.x + lx * cos + lz * sin,
    y: ly,
    z: slot.z - lx * sin + lz * cos,
  };
}

function registerWindowBridge(): void {
  if (typeof window === "undefined") return;

  const bridge: Janken3DBridge = {
    getState() {
      const s = useGameStore.getState();
      const snapshot = cloneGameState(s.game);
      snapshot.playerPose = { ...gameAnimationBus.livePlayerPose };
      return {
        game: snapshot,
        uiMode: s.uiMode,
        activeModal: s.activeModal,
        targetedEntity: s.targetedEntity,
        isPointerLocked: s.isPointerLocked,
        spinningMachineIds: { ...s.spinningMachineIds },
        player: {
          ...gameAnimationBus.livePlayerPose,
          isLocked: s.isPointerLocked,
          nearTarget: s.targetedEntity,
          activeModal: s.activeModal,
        },
      };
    },

    setPlayerPose(pose) {
      return useGameStore.getState().setPlayerPose(pose);
    },

    getInteractables() {
      const s = useGameStore.getState();
      const cabinets = s.game.machines
        .map((m) => {
          const slot = CABINET_SLOTS[m.id - 1];
          if (!slot) return null;
          return {
            id: m.id,
            name: m.name,
            x: slot.x,
            y: slot.y,
            z: slot.z,
            rotY: slot.rotY,
            buttons: {
              rock: computeButtonWorldPosition(slot, "rock"),
              scissors: computeButtonWorldPosition(slot, "scissors"),
              paper: computeButtonWorldPosition(slot, "paper"),
            },
          };
        })
        .filter((item): item is NonNullable<typeof item> => item !== null);

      const floorCoins = s.game.floorCoins.map((c) => ({
        id: c.id,
        kind: c.kind,
        value: c.value,
        x: c.x,
        y: 0.02,
        z: c.z,
        yaw: c.yaw,
      }));

      const goldenMedal = s.game.luckyEvent
        ? {
            id: s.game.luckyEvent.id,
            kind: s.game.luckyEvent.kind,
            ...getLuckyMedalPosition(s.game.luckyEvent),
            remainingMs: s.game.luckyEvent.remainingMs,
            autoCatchRemainingMs: s.game.luckyEvent.autoCatchRemainingMs,
          }
        : null;

      return {
        cabinets,
        terminal: {
          id: "terminal" as const,
          x: TERMINAL_POSE.x,
          y: TERMINAL_POSE.interactY,
          z: TERMINAL_POSE.z,
          rotY: TERMINAL_POSE.rotY,
        },
        floorCoins,
        goldenMedal,
      };
    },

    interact(targetId) {
      const s = useGameStore.getState();
      if (!targetId) {
        const target = s.targetedEntity;
        if (!target) {
          return { ok: false, reason: "no_target" };
        }
        if (target.kind === "terminal") {
          if (s.activeModal !== "none" || s.uiMode === "modal") {
            return { ok: false, reason: "modal_open" };
          }
          s.openTerminal();
          return { ok: true, kind: "terminal" };
        }
        if (target.kind === "golden_medal") {
          return s.claimLuckyAction(false);
        }
        if (target.kind === "floor_coin") {
          return s.collectFloorCoinAction(target.coinId);
        }
        if (target.kind === "button") {
          return s.playMachineAction(target.machineId, target.hand);
        }
        return { ok: false, reason: "unknown_target" };
      }

      if (targetId === "terminal") {
        if (s.activeModal !== "none" || s.uiMode === "modal") {
          return { ok: false, reason: "modal_open" };
        }
        s.openTerminal();
        return { ok: true, kind: "terminal" };
      }
      if (targetId === "golden_medal") {
        return s.claimLuckyAction(false);
      }
      if (targetId.startsWith("floor_coin:")) {
        const rawId = targetId.slice("floor_coin:".length);
        if (rawId.trim().length === 0) {
          return { ok: false, reason: "invalid_coin_id" };
        }
        const coinId = Number(rawId);
        if (!Number.isFinite(coinId)) {
          return { ok: false, reason: "invalid_coin_id" };
        }
        return s.collectFloorCoinAction(coinId);
      }
      if (targetId.startsWith("button:")) {
        const parts = targetId.split(":");
        if (parts.length !== 3 || parts[1].trim().length === 0) {
          return { ok: false, reason: "invalid_button_id" };
        }
        const machineId = Number(parts[1]);
        const hand = parts[2] as Hand;
        if (
          !Number.isFinite(machineId) ||
          (hand !== "rock" && hand !== "scissors" && hand !== "paper")
        ) {
          return { ok: false, reason: "invalid_button_id" };
        }
        return s.playMachineAction(machineId, hand);
      }
      return { ok: false, reason: "unknown_target" };
    },

    playCabinet(machineId, hand) {
      return useGameStore.getState().playMachineAction(machineId, hand);
    },

    collectFloorCoin(coinId) {
      return useGameStore.getState().collectFloorCoinAction(coinId);
    },

    claimLucky() {
      return useGameStore.getState().claimLuckyAction(false);
    },

    openTerminal() {
      useGameStore.getState().openTerminal();
    },

    closeTerminal() {
      useGameStore.getState().closeTerminal();
    },

    getRenderMetrics() {
      return { ...gameAnimationBus.renderMetrics };
    },
  };

  window.__JANKEN_3D__ = bridge;
}

registerWindowBridge();
