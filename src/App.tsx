import { useEffect, useRef, useState } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { RotateCcw, Volume2, VolumeX } from "lucide-react";
import * as THREE from "three";
import { retroAudio } from "./game/audio";
import {
  CABINET_BUTTON_LOCAL_OFFSETS,
  CABINET_SLOTS,
} from "./game/constants";
import {
  formatDuration,
  formatYen,
  getCurrentCollectionRule,
} from "./game/engine";
import type { Hand } from "./game/types";
import { CasinoRoom } from "./scene/components/CasinoRoom";
import { FloorCoins3D } from "./scene/components/FloorCoins3D";
import { FPSController } from "./scene/components/FPSController";
import { GoldenMedal3D } from "./scene/components/GoldenMedal3D";
import { WallTerminalPC } from "./scene/components/WallTerminalPC";
import { YakuzaBossMonitor } from "./scene/components/YakuzaBossMonitor";
import {
  cleanupStoreTimers,
  gameAnimationBus,
  type TargetedEntity,
  useGameStore,
} from "./state/useGameStore";

const HANDS_ORDER: readonly Hand[] = ["rock", "scissors", "paper"];

const HAND_LABELS: Record<Hand, string> = {
  rock: "グー",
  scissors: "チョキ",
  paper: "パー",
};

function createStandboxChassisGeometry(): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(-0.28, 0);
  shape.lineTo(0.22, 0);
  shape.lineTo(0.22, 0.815);
  shape.lineTo(0.3, 0.815);
  shape.lineTo(0.3, 0.85);
  shape.lineTo(0.14, 0.85);
  shape.lineTo(0.14, 1.48);
  shape.lineTo(-0.28, 1.48);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    steps: 1,
    depth: 0.54,
    bevelEnabled: false,
  });
  geo.translate(0, 0, -0.27);
  geo.rotateY(-Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

function CanvasMetricsReporter() {
  const gl = useThree((state) => state.gl);

  useEffect(() => {
    const canvas = gl.domElement;
    const onLost = (event: Event) => {
      event.preventDefault();
      gameAnimationBus.renderMetrics.contextLost = true;
    };
    const onRestored = () => {
      gameAnimationBus.renderMetrics.contextLost = false;
    };

    canvas.addEventListener("webglcontextlost", onLost);
    canvas.addEventListener("webglcontextrestored", onRestored);
    return () => {
      canvas.removeEventListener("webglcontextlost", onLost);
      canvas.removeEventListener("webglcontextrestored", onRestored);
    };
  }, [gl]);

  useFrame((state) => {
    const metrics = gameAnimationBus.renderMetrics;
    metrics.calls = state.gl.info.render.calls;
    metrics.triangles = state.gl.info.render.triangles;
    metrics.lines = state.gl.info.render.lines;
    metrics.points = state.gl.info.render.points;
    metrics.geometries = state.gl.info.memory.geometries;
    metrics.textures = state.gl.info.memory.textures;
    metrics.programs = state.gl.info.programs?.length ?? 0;
    metrics.width = state.size.width;
    metrics.height = state.size.height;
    metrics.dpr = state.viewport.dpr;
    metrics.contextLost = state.gl.getContext().isContextLost();
    metrics.updatedAtMs = performance.now();
  });

  return null;
}

interface StandboxGeometries {
  chassis: THREE.ExtrudeGeometry;
  faceplate: THREE.BoxGeometry;
  button: THREE.CylinderGeometry;
}

function M2CabinetStandboxes() {
  const machines = useGameStore((s) => s.game.machines);
  const targetedEntity = useGameStore((s) => s.targetedEntity);
  const spinningMachineIds = useGameStore((s) => s.spinningMachineIds);

  const [geometries, setGeometries] = useState<StandboxGeometries | null>(null);
  const buttonMeshesRef = useRef<Record<string, THREE.Mesh | null>>({});

  useEffect(() => {
    const bundle: StandboxGeometries = {
      chassis: createStandboxChassisGeometry(),
      faceplate: new THREE.BoxGeometry(0.38, 0.42, 0.02),
      button: new THREE.CylinderGeometry(0.034, 0.038, 0.028, 16),
    };
    setGeometries(bundle);
    return () => {
      bundle.chassis.dispose();
      bundle.faceplate.dispose();
      bundle.button.dispose();
    };
  }, []);

  useFrame(() => {
    const now = performance.now();
    const state = useGameStore.getState();
    for (const machine of state.game.machines) {
      const press = gameAnimationBus.buttonPresses[machine.id];
      const isActivePress = Boolean(press && now - press.triggeredAtMs < 180);
      for (const hand of HANDS_ORDER) {
        const mesh = buttonMeshesRef.current[`${machine.id}:${hand}`];
        if (!mesh) continue;
        const baseY = CABINET_BUTTON_LOCAL_OFFSETS[hand].ly;
        mesh.position.y =
          isActivePress && press?.hand === hand ? baseY - 0.012 : baseY;
      }
    }
  });

  if (!geometries) return null;

  return (
    <group name="m2-cabinet-standboxes">
      {machines.map((machine) => {
        const slot = CABINET_SLOTS[machine.id - 1];
        if (!slot) return null;

        const isSpinning = Boolean(spinningMachineIds[machine.id]);
        const isFever = machine.feverRemainingMs > 0;
        const faceplateColor = isFever
          ? "#451a03"
          : isSpinning
            ? "#083344"
            : "#111827";
        const faceplateEmissive = isFever
          ? "#f59e0b"
          : isSpinning
            ? "#06b6d4"
            : "#1e293b";

        return (
          <group
            key={machine.id}
            name={`cabinet-standbox-${machine.id}`}
            position={[slot.x, slot.y, slot.z]}
            rotation={[0, slot.rotY, 0]}
          >
            {/* クリームホワイト実機サイズ分離筐体（下部台座＋制御デッキ＋上部ヘッド） */}
            <mesh
              geometry={geometries.chassis}
              castShadow
              receiveShadow
              ref={(el) => {
                if (!el) return;
                el.layers.enable(1);
                el.userData.cabinetId = machine.id;
              }}
            >
              <meshStandardMaterial
                color="#ebe5d5"
                roughness={0.55}
                metalness={0.14}
              />
            </mesh>

            {/* 正面スモーク状態パネル */}
            <mesh
              geometry={geometries.faceplate}
              position={[0, 1.16, 0.15]}
              ref={(el) => {
                if (!el) return;
                el.layers.enable(1);
                el.userData.cabinetId = machine.id;
              }}
            >
              <meshStandardMaterial
                color={faceplateColor}
                emissive={faceplateEmissive}
                emissiveIntensity={isFever ? 0.75 : isSpinning ? 0.65 : 0.2}
                roughness={0.25}
                metalness={0.35}
              />
            </mesh>

            {/* 黄色3連押しボタン（CABINET_BUTTON_LOCAL_OFFSETS 厳密一致） */}
            {HANDS_ORDER.map((hand) => {
              const offset = CABINET_BUTTON_LOCAL_OFFSETS[hand];
              const isTargeted =
                targetedEntity?.kind === "button" &&
                targetedEntity.machineId === machine.id &&
                targetedEntity.hand === hand;

              return (
                <mesh
                  key={hand}
                  geometry={geometries.button}
                  position={[offset.lx, offset.ly, offset.lz]}
                  ref={(el) => {
                    buttonMeshesRef.current[`${machine.id}:${hand}`] = el;
                    if (!el) return;
                    el.layers.enable(1);
                    el.userData.cabinetId = machine.id;
                    el.userData.interactTarget = {
                      kind: "button",
                      machineId: machine.id,
                      hand,
                    };
                  }}
                >
                  <meshStandardMaterial
                    color={isTargeted ? "#fef08a" : "#facc15"}
                    emissive={isTargeted ? "#eab308" : "#854d0e"}
                    emissiveIntensity={isTargeted ? 0.9 : 0.25}
                    roughness={0.3}
                    metalness={0.15}
                  />
                </mesh>
              );
            })}
          </group>
        );
      })}
    </group>
  );
}

function CasinoWorldScene() {
  const machineCount = useGameStore((s) => s.game.machines.length);

  return (
    <>
      <CasinoRoom activeMachineCount={machineCount} />
      <YakuzaBossMonitor />
      <WallTerminalPC />
      <FloorCoins3D />
      <GoldenMedal3D />
      <M2CabinetStandboxes />
      <FPSController />
      <CanvasMetricsReporter />
    </>
  );
}

function formatCrosshairPrompt(target: TargetedEntity): string | null {
  if (!target) return null;
  switch (target.kind) {
    case "button":
      return `[クリック / 1-3] ${target.machineId}号機 ${HAND_LABELS[target.hand]}`;
    case "terminal":
      return "[E / クリック] 魔改造・増設端末を開く";
    case "floor_coin":
      return `[E / クリック] 床の小銭を拾う (+${formatYen(target.value)})`;
    case "golden_medal":
      return "[E / クリック] 黄金の闇金メダル獲得！";
  }
}

export default function App() {
  const game = useGameStore((s) => s.game);
  const uiMode = useGameStore((s) => s.uiMode);
  const activeModal = useGameStore((s) => s.activeModal);
  const targetedEntity = useGameStore((s) => s.targetedEntity);
  const isPointerLocked = useGameStore((s) => s.isPointerLocked);
  const toast = useGameStore((s) => s.toast);
  const floatingPopups = useGameStore((s) => s.floatingPopups);
  const collectionAlertActive = useGameStore((s) => s.collectionAlertActive);
  const toggleMute = useGameStore((s) => s.toggleMute);
  const requestReset = useGameStore((s) => s.requestReset);
  const resetGame = useGameStore((s) => s.resetGame);
  const dismissModal = useGameStore((s) => s.dismissModal);
  const closeTerminal = useGameStore((s) => s.closeTerminal);

  useEffect(() => {
    retroAudio.muted = useGameStore.getState().game.muted;

    let lastTime = performance.now();
    const tickId = setInterval(() => {
      const now = performance.now();
      const delta = Math.min(now - lastTime, 1000);
      lastTime = now;
      useGameStore.getState().tick(delta);
    }, 100);

    const saveId = setInterval(() => {
      useGameStore.getState().saveNow();
    }, 3000);

    const handleBeforeUnload = () => {
      useGameStore.getState().saveNow();
    };
    window.addEventListener("beforeunload", handleBeforeUnload);

    return () => {
      clearInterval(tickId);
      clearInterval(saveId);
      window.removeEventListener("beforeunload", handleBeforeUnload);
      useGameStore.getState().saveNow();
      cleanupStoreTimers();
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      const state = useGameStore.getState();
      if (state.uiMode === "terminal") {
        state.closeTerminal();
      } else if (state.activeModal === "reset_confirm") {
        state.dismissModal();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const collectionRule = getCurrentCollectionRule(game);
  const latestPopup =
    floatingPopups.length > 0
      ? floatingPopups[floatingPopups.length - 1]
      : null;
  const crosshairPrompt =
    uiMode === "playing" ? formatCrosshairPrompt(targetedEntity) : null;

  return (
    <div className="relative h-full w-full overflow-hidden bg-slate-950 text-slate-100">
      <Canvas
        shadows="percentage"
        dpr={[1, 2]}
        frameloop="always"
        camera={{ fov: 68, near: 0.08, far: 120, position: [0, 1.52, 5.2] }}
        gl={{ antialias: true, powerPreference: "high-performance" }}
        onCreated={({ gl, size, viewport }) => {
          gl.setClearColor("#0b0910");
          const metrics = gameAnimationBus.renderMetrics;
          metrics.width = size.width;
          metrics.height = size.height;
          metrics.dpr = viewport.dpr;
          metrics.contextLost = gl.getContext().isContextLost();
        }}
      >
        <CasinoWorldScene />
      </Canvas>

      {/* 取り立て赤フラッシュビネット */}
      {collectionAlertActive && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 border-8 border-red-600/70 bg-red-950/15"
        />
      )}

      {/* DOM HUD オーバーレイ（Canvas外） */}
      <div className="pointer-events-none absolute inset-0 flex flex-col justify-between p-3 sm:p-4">
        <header className="flex flex-wrap items-center justify-between gap-2 rounded border border-slate-800/90 bg-slate-950/80 px-3 py-2 backdrop-blur-sm">
          <div className="flex items-center gap-3">
            <h1 className="text-sm font-black tracking-wide text-amber-300 sm:text-base">
              ジャンケンマン 闇金逆襲エディション 3D
            </h1>
            <span className="font-mono text-xs text-slate-300">
              {formatDuration(game.elapsedMs)}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-4 text-xs sm:text-sm">
            <div>
              <span className="text-slate-400">現金: </span>
              <span className="font-mono font-bold text-emerald-400">
                {formatYen(game.cash)}
              </span>
            </div>
            <div>
              <span className="text-slate-400">借金残高: </span>
              <span className="font-mono font-bold text-rose-400">
                {formatYen(game.debt)}
              </span>
            </div>
            <div>
              <span className="text-slate-400">闇金総資金: </span>
              <span className="font-mono font-bold text-amber-300">
                {formatYen(game.yakuzaFunds)}
              </span>
            </div>
          </div>

          <div className="pointer-events-auto flex items-center gap-2">
            <button
              type="button"
              onClick={toggleMute}
              aria-label={game.muted ? "ミュート解除" : "ミュート"}
              className="flex items-center gap-1 rounded border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs font-bold text-slate-200 hover:border-amber-400"
            >
              {game.muted ? (
                <VolumeX className="h-3.5 w-3.5 text-rose-400" />
              ) : (
                <Volume2 className="h-3.5 w-3.5 text-emerald-400" />
              )}
              <span>{game.muted ? "消音" : "音声"}</span>
            </button>
            <button
              type="button"
              onClick={requestReset}
              aria-label="ゲーム初期化"
              className="flex items-center gap-1 rounded border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs font-bold text-slate-200 hover:border-rose-400"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>初期化</span>
            </button>
          </div>
        </header>

        {/* 中央クロスヘア & 対象プロンプト & 結果ポップアップ */}
        <div className="relative flex flex-1 items-center justify-center">
          <div
            className={`rounded-full transition-transform ${
              crosshairPrompt
                ? "h-2.5 w-2.5 scale-110 bg-emerald-300 shadow-[0_0_8px_rgba(52,211,153,0.95)]"
                : "h-1.5 w-1.5 bg-amber-300/90 shadow-[0_0_6px_rgba(251,191,36,0.9)]"
            }`}
          />
          {crosshairPrompt && (
            <div className="absolute left-1/2 top-1/2 translate-y-4 -translate-x-1/2 whitespace-nowrap rounded border border-emerald-500/60 bg-slate-950/90 px-3 py-1 font-mono text-xs font-bold text-emerald-300 shadow-lg">
              {crosshairPrompt}
            </div>
          )}
          {latestPopup && (
            <div
              key={latestPopup.id}
              className="animate-float-pop absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-10 rounded bg-slate-950/90 px-3 py-1 font-mono text-sm font-black text-amber-300 shadow"
            >
              {latestPopup.text}
            </div>
          )}
        </div>

        {/* 下部ステータスピル & 操作ヒント & トースト */}
        <footer className="flex flex-wrap items-end justify-between gap-4">
          <div className="flex flex-col gap-1.5">
            {uiMode === "playing" && (
              <div className="rounded border border-slate-800/80 bg-slate-950/75 px-3 py-1 font-mono text-[11px] text-slate-300">
                {isPointerLocked
                  ? "FPS視点ロック中 [ESCで解除] | WASD移動 / Shiftダッシュ / 1-3・E・クリック操作"
                  : "画面クリックでFPS視点 / 矢印キー・ドラッグでも回転可 | WASD移動"}
              </div>
            )}
            <div className="rounded border border-slate-800/90 bg-slate-950/80 px-3 py-1.5 font-mono text-xs text-slate-300">
              <span>mode={uiMode}</span>
              <span className="mx-2 text-slate-600">|</span>
              <span>筐体: {game.machines.length}/10</span>
              <span className="mx-2 text-slate-600">|</span>
              <span>床コイン: {game.floorCoins.length}</span>
              {collectionRule && (
                <>
                  <span className="mx-2 text-slate-600">|</span>
                  <span>取立ライン: {formatYen(collectionRule.threshold)}</span>
                </>
              )}
            </div>
          </div>

          {toast && (
            <div
              role="status"
              className={`max-w-sm rounded border px-3 py-2 text-xs shadow-lg ${
                toast.tone === "danger"
                  ? "border-rose-500 bg-rose-950/90 text-rose-100"
                  : toast.tone === "lucky"
                    ? "border-amber-400 bg-amber-950/90 text-amber-100"
                    : "border-cyan-500 bg-slate-900/95 text-slate-100"
              }`}
            >
              <div className="font-bold">{toast.title}</div>
              <div className="mt-0.5 text-slate-200">{toast.detail}</div>
            </div>
          )}
        </footer>
      </div>

      {/* 壁端末PCオーバーレイ（M4で本格TerminalModalへ置換） */}
      {uiMode === "terminal" && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="魔改造・増設端末"
          className="absolute inset-0 z-20 flex items-center justify-center bg-slate-950/85 p-4 backdrop-blur-sm"
        >
          <div className="w-full max-w-xl rounded border border-emerald-500/70 bg-slate-900 p-5 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <h2 className="text-base font-black text-emerald-300">
                壁端末PC — 魔改造・増設コンソール
              </h2>
              <button
                type="button"
                onClick={closeTerminal}
                className="rounded border border-slate-700 bg-slate-800 px-3 py-1 text-xs font-bold text-slate-200 hover:border-emerald-400"
              >
                閉じる [ESC]
              </button>
            </div>
            <p className="mt-3 text-xs text-slate-300">
              稼働台数: {game.machines.length}/10台 / 手持ち現金:{" "}
              <span className="font-mono font-bold text-emerald-400">
                {formatYen(game.cash)}
              </span>
            </p>
          </div>
        </div>
      )}

      {/* ストーリー・達成・初期化確認モーダル */}
      {uiMode === "modal" && activeModal !== "none" && (
        <div
          role="dialog"
          aria-modal="true"
          className="absolute inset-0 z-30 flex items-center justify-center bg-slate-950/85 p-4 backdrop-blur-sm"
        >
          <div className="w-full max-w-md rounded border border-amber-500/70 bg-slate-900 p-5 shadow-2xl">
            {activeModal === "story" && (
              <>
                <h2 className="text-lg font-black text-amber-300">
                  闇金逆襲ストーリー
                </h2>
                <p className="mt-2 text-sm leading-relaxed text-slate-200">
                  借金1,000万円を背負わされた裏カジノの一室。まずは床の小銭や1号機で資金を稼ぎ、筐体を魔改造して闇金の総資金100億円をすべてむしり取れ！
                </p>
                <div className="mt-4 flex justify-end">
                  <button
                    type="button"
                    onClick={dismissModal}
                    className="rounded bg-amber-500 px-4 py-2 text-sm font-black text-slate-950 hover:bg-amber-400"
                  >
                    反撃開始！
                  </button>
                </div>
              </>
            )}

            {activeModal === "debt_cleared" && (
              <>
                <h2 className="text-lg font-black text-emerald-300">
                  借金 1,000万円 完済！！
                </h2>
                <p className="mt-2 text-sm leading-relaxed text-slate-200">
                  ついに借金を完済した！もう取り立ては来ない。このまま闇金の総資金100億円を根こそぎ奪い取れ！
                </p>
                <div className="mt-4 flex justify-end">
                  <button
                    type="button"
                    onClick={dismissModal}
                    className="rounded bg-emerald-500 px-4 py-2 text-sm font-black text-slate-950 hover:bg-emerald-400"
                  >
                    反撃続行
                  </button>
                </div>
              </>
            )}

            {activeModal === "ending" && (
              <>
                <h2 className="text-lg font-black text-amber-300">
                  完全勝利！闇金会社 廃業！！
                </h2>
                <p className="mt-2 text-sm text-slate-200">
                  クリアタイム:{" "}
                  <span className="font-mono font-bold text-amber-300">
                    {formatDuration(game.elapsedMs)}
                  </span>
                </p>
                <div className="mt-4 flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={dismissModal}
                    className="rounded border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-bold text-slate-200 hover:border-amber-400"
                  >
                    空間を見渡す
                  </button>
                  <button
                    type="button"
                    onClick={() => resetGame({ preserveMuted: true, openStory: true })}
                    className="rounded bg-amber-500 px-4 py-2 text-xs font-black text-slate-950 hover:bg-amber-400"
                  >
                    最初からやり直す
                  </button>
                </div>
              </>
            )}

            {activeModal === "reset_confirm" && (
              <>
                <h2 className="text-lg font-black text-rose-300">
                  セーブデータ初期化の確認
                </h2>
                <p className="mt-2 text-sm text-slate-200">
                  現在の3Dセーブデータを初期化して最初からやり直しますか？
                </p>
                <div className="mt-4 flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={dismissModal}
                    className="rounded border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-bold text-slate-200 hover:border-slate-500"
                  >
                    キャンセル
                  </button>
                  <button
                    type="button"
                    onClick={() => resetGame({ preserveMuted: true, openStory: true })}
                    className="rounded bg-rose-600 px-4 py-2 text-xs font-black text-white hover:bg-rose-500"
                  >
                    初期化する
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
