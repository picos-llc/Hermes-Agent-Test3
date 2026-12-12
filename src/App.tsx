import { useEffect, useRef } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { RotateCcw, Volume2, VolumeX } from "lucide-react";
import type { Mesh } from "three";
import { retroAudio } from "./game/audio";
import {
  formatDuration,
  formatYen,
  getCurrentCollectionRule,
} from "./game/engine";
import {
  cleanupStoreTimers,
  gameAnimationBus,
  useGameStore,
} from "./state/useGameStore";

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

function PlaceholderCasinoScene() {
  const markerRef = useRef<Mesh>(null);

  useFrame((_, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    if (markerRef.current) {
      markerRef.current.rotation.y += dt * 1.1;
    }
  });

  return (
    <>
      <color attach="background" args={["#0b0910"]} />
      <fogExp2 attach="fog" args={["#0b0910", 0.055]} />
      <ambientLight intensity={0.45} />
      <hemisphereLight args={["#ffddb0", "#111522", 0.35]} />
      <directionalLight
        position={[4, 7, 5]}
        intensity={2.2}
        castShadow
        shadow-mapSize={[1024, 1024]}
        shadow-normalBias={0.02}
        shadow-bias={-0.0001}
        shadow-camera-near={0.5}
        shadow-camera-far={30}
        shadow-camera-left={-10}
        shadow-camera-right={10}
        shadow-camera-top={10}
        shadow-camera-bottom={-10}
      />

      {/* カジノ床面（M2で本格コンクリート質感に置換） */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[16, 12]} />
        <meshStandardMaterial color="#1a1f2b" roughness={0.85} metalness={0.1} />
      </mesh>

      {/* 1号機スロット仮筐体（M3で実機準拠3Dメッシュへ置換） */}
      <mesh
        position={[-2.35, 0.74, 1.2]}
        rotation={[0, Math.PI / 2, 0]}
        castShadow
        receiveShadow
      >
        <boxGeometry args={[0.54, 1.48, 0.58]} />
        <meshStandardMaterial color="#eae5d6" roughness={0.55} metalness={0.15} />
      </mesh>

      {/* 黄金メダル仮オーブ */}
      <mesh ref={markerRef} position={[0, 1.25, 0]} castShadow>
        <octahedronGeometry args={[0.35, 0]} />
        <meshStandardMaterial
          color="#facc15"
          emissive="#854d0e"
          emissiveIntensity={0.6}
          roughness={0.3}
          metalness={0.75}
        />
      </mesh>

      <CanvasMetricsReporter />
    </>
  );
}

export default function App() {
  const game = useGameStore((s) => s.game);
  const uiMode = useGameStore((s) => s.uiMode);
  const activeModal = useGameStore((s) => s.activeModal);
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
        <PlaceholderCasinoScene />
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

        {/* 中央クロスヘア & 結果ポップアップ */}
        <div className="relative flex flex-1 items-center justify-center">
          <div className="h-1.5 w-1.5 rounded-full bg-amber-300/90 shadow-[0_0_6px_rgba(251,191,36,0.9)]" />
          {latestPopup && (
            <div
              key={latestPopup.id}
              className="animate-float-pop absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-10 rounded bg-slate-950/90 px-3 py-1 font-mono text-sm font-black text-amber-300 shadow"
            >
              {latestPopup.text}
            </div>
          )}
        </div>

        {/* 下部ステータスピル & トースト */}
        <footer className="flex items-end justify-between gap-4">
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
