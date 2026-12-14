import { Flame, Radar, RotateCcw, Sparkles, Volume2, VolumeX } from "lucide-react";
import {
  BET_COUNTS,
  CABINET_SLOTS,
  COIN_TIERS,
  MAX_MACHINES,
  SENSOR_SPECS,
} from "../game/constants";
import {
  formatDuration,
  formatYen,
  getCurrentCollectionRule,
  getMachineBet,
} from "../game/engine";
import type { Hand, MachineState } from "../game/types";
import {
  gameAnimationBus,
  type TargetedEntity,
  useGameStore,
} from "../state/useGameStore";

const HAND_LABELS: Record<Hand, string> = {
  rock: "グー",
  scissors: "チョキ",
  paper: "パー",
};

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

function resolveFocusedMachine(
  machines: readonly MachineState[],
  targetedEntity: TargetedEntity,
  selectedMachineId: number,
  px: number,
  pz: number,
): MachineState | null {
  if (machines.length === 0) return null;

  if (targetedEntity?.kind === "button") {
    const aimed = machines.find((m) => m.id === targetedEntity.machineId);
    if (aimed) return aimed;
  }

  let closest: MachineState | null = null;
  let minDist = 3.5;
  for (const m of machines) {
    const slot = CABINET_SLOTS[m.id - 1];
    if (!slot) continue;
    const dist = Math.hypot(px - slot.x, pz - slot.z);
    if (dist <= minDist) {
      minDist = dist;
      closest = m;
    }
  }
  if (closest) return closest;

  return (
    machines.find((m) => m.id === selectedMachineId) ?? machines[0] ?? null
  );
}

export function FpsHud() {
  const game = useGameStore((s) => s.game);
  const uiMode = useGameStore((s) => s.uiMode);
  const targetedEntity = useGameStore((s) => s.targetedEntity);
  const isPointerLocked = useGameStore((s) => s.isPointerLocked);
  const toast = useGameStore((s) => s.toast);
  const floatingPopups = useGameStore((s) => s.floatingPopups);
  const collectionAlertActive = useGameStore((s) => s.collectionAlertActive);
  const toggleMute = useGameStore((s) => s.toggleMute);
  const requestReset = useGameStore((s) => s.requestReset);

  const collectionRule = getCurrentCollectionRule(game);
  const debtRepaidRatio = Math.max(
    0,
    Math.min(
      100,
      ((game.initialDebt - game.debt) / Math.max(1, game.initialDebt)) * 100,
    ),
  );
  const yakuzaRemainingRatio = Math.max(
    0,
    Math.min(
      100,
      (game.yakuzaFunds / Math.max(1, game.initialYakuzaFunds)) * 100,
    ),
  );
  const collectionFillRatio = collectionRule
    ? Math.max(0, Math.min(100, (game.cash / collectionRule.threshold) * 100))
    : 0;

  const latestPopup =
    floatingPopups.length > 0
      ? floatingPopups[floatingPopups.length - 1]
      : null;

  const crosshairPrompt =
    uiMode === "playing" ? formatCrosshairPrompt(targetedEntity) : null;

  const livePose = gameAnimationBus.livePlayerPose ?? game.playerPose;
  const focusedMachine = resolveFocusedMachine(
    game.machines,
    targetedEntity,
    game.selectedMachineId,
    livePose.x,
    livePose.z,
  );

  const focusedCoin = focusedMachine
    ? (COIN_TIERS[focusedMachine.coinTier] ?? COIN_TIERS[0])
    : COIN_TIERS[0];
  const focusedBetCount = focusedMachine
    ? (BET_COUNTS[focusedMachine.betCountLevel] ?? 1)
    : 1;
  const focusedSensorSpec = focusedMachine
    ? (SENSOR_SPECS[focusedMachine.sensorLevel] ?? SENSOR_SPECS[0])
    : SENSOR_SPECS[0];

  return (
    <>
      {/* 取り立て赤フラッシュビネット */}
      {collectionAlertActive && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 border-8 border-red-600/75 bg-red-950/20 shadow-[inset_0_0_80px_rgba(220,38,38,0.55)]"
        />
      )}

      {/* DOM HUD オーバーレイ（Canvas外） */}
      <div className="pointer-events-none absolute inset-0 flex flex-col justify-between p-3 sm:p-4">
        <header className="flex flex-wrap items-center justify-between gap-3 border border-zinc-800 bg-slate-950/85 px-3.5 py-2 shadow-lg backdrop-blur-sm">
          <div className="flex items-center gap-3">
            <h1 className="text-sm font-black tracking-wide text-amber-300 sm:text-base">
              ジャンケンマン 闇金逆襲エディション 3D
            </h1>
            <span className="border border-zinc-800 bg-black/60 px-2 py-0.5 font-mono text-xs font-bold text-slate-200">
              {formatDuration(game.elapsedMs)}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-4 text-xs sm:text-sm">
            {/* 所持現金 ＋ 取り立てゲージ */}
            <div className="min-w-[130px]">
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-xs text-slate-400">現金</span>
                <span className="font-mono font-black text-emerald-400">
                  {formatYen(game.cash)}
                </span>
              </div>
              {game.debt > 0 && collectionRule && (
                <div className="mt-1">
                  <div className="h-1 w-full bg-zinc-800">
                    <div
                      className="h-full bg-rose-500 transition-all duration-150"
                      style={{ width: `${collectionFillRatio}%` }}
                    />
                  </div>
                  <div className="mt-0.5 font-mono text-[10px] text-rose-300/90">
                    取立ライン: {formatYen(collectionRule.threshold)}
                  </div>
                </div>
              )}
            </div>

            {/* 借金残高 */}
            <div className="min-w-[130px]">
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-xs text-slate-400">借金残高</span>
                <span className="font-mono font-black text-rose-400">
                  {formatYen(game.debt)}
                </span>
              </div>
              <div className="mt-1 h-1 w-full bg-zinc-800">
                <div
                  className="h-full bg-emerald-400 transition-all duration-200"
                  style={{ width: `${debtRepaidRatio}%` }}
                />
              </div>
            </div>

            {/* 闇金総資金 */}
            <div className="min-w-[135px]">
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-xs text-slate-400">闇金総資金</span>
                <span className="font-mono font-black text-amber-300">
                  {formatYen(game.yakuzaFunds)}
                </span>
              </div>
              <div className="mt-1 h-1 w-full bg-zinc-800">
                <div
                  className="h-full bg-amber-400 transition-all duration-200"
                  style={{ width: `${yakuzaRemainingRatio}%` }}
                />
              </div>
            </div>
          </div>

          <div className="pointer-events-auto flex items-center gap-2">
            <button
              type="button"
              onClick={toggleMute}
              aria-label={game.muted ? "ミュート解除" : "ミュート"}
              className="flex items-center gap-1 border border-zinc-700 bg-zinc-900 px-2.5 py-1 text-xs font-bold text-slate-200 transition hover:border-amber-400"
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
              className="flex items-center gap-1 border border-zinc-700 bg-zinc-900 px-2.5 py-1 text-xs font-bold text-slate-200 transition hover:border-rose-400"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>初期化</span>
            </button>
          </div>
        </header>

        {/* 中央クロスヘア & 対象プロンプト & 結果ポップアップ & ラッキーバナー */}
        <div className="relative flex flex-1 items-center justify-center">
          {game.luckyEvent !== null && uiMode === "playing" && (
            <div className="absolute top-3 left-1/2 -translate-x-1/2 flex items-center gap-2 border border-amber-400/80 bg-amber-950/90 px-3.5 py-1.5 text-xs font-black text-amber-200 shadow-lg">
              <Sparkles className="h-4 w-4 text-amber-300" />
              <span>
                黄金の闇金メダル出現中！ 残り{" "}
                {(game.luckyEvent.remainingMs / 1000).toFixed(1)}秒
              </span>
              {game.luckyEvent.autoCatchRemainingMs !== null && (
                <span className="border border-fuchsia-400/70 bg-fuchsia-950/90 px-1.5 py-0.5 text-[10px] text-fuchsia-200">
                  レーザー自動捕捉中
                </span>
              )}
            </div>
          )}

          <div
            className={`rounded-full transition-transform ${
              crosshairPrompt
                ? "h-2.5 w-2.5 scale-110 bg-emerald-300 shadow-[0_0_8px_rgba(52,211,153,0.95)]"
                : "h-1.5 w-1.5 bg-amber-300/90 shadow-[0_0_6px_rgba(251,191,36,0.9)]"
            }`}
          />

          {crosshairPrompt && (
            <div className="absolute left-1/2 top-1/2 translate-y-4 -translate-x-1/2 whitespace-nowrap border border-emerald-500/70 bg-slate-950/90 px-3 py-1 font-mono text-xs font-bold text-emerald-300 shadow-lg">
              {crosshairPrompt}
            </div>
          )}

          {latestPopup && (
            <div
              key={latestPopup.id}
              className={`animate-float-pop absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-10 border px-3 py-1 font-mono text-sm font-black shadow ${
                latestPopup.tone === "win"
                  ? "border-amber-400 bg-slate-950/95 text-amber-300"
                  : latestPopup.tone === "lucky"
                    ? "border-fuchsia-400 bg-fuchsia-950/95 text-amber-200"
                    : latestPopup.tone === "coin"
                      ? "border-emerald-400 bg-slate-950/95 text-emerald-300"
                      : latestPopup.tone === "draw"
                        ? "border-sky-400 bg-slate-950/95 text-sky-300"
                        : "border-rose-500 bg-slate-950/95 text-rose-300"
              }`}
            >
              {latestPopup.text}
            </div>
          )}
        </div>

        {/* 下部 左:近傍筐体戦術パネル + 操作ガイド / 右: トースト */}
        <footer className="flex flex-wrap items-end justify-between gap-4">
          <div className="flex flex-col gap-2">
            {focusedMachine && uiMode === "playing" && (
              <div className="w-72 border border-zinc-700/90 bg-slate-950/88 px-3 py-2 shadow-lg backdrop-blur-sm">
                <div className="flex items-center justify-between border-b border-zinc-800 pb-1">
                  <span className="text-xs font-black text-amber-300">
                    {focusedMachine.name}
                  </span>
                  <div className="flex items-center gap-1.5 text-[10px] font-bold">
                    <span className="text-slate-300">
                      {focusedCoin.label}×{focusedBetCount}枚 (
                      {formatYen(getMachineBet(focusedMachine))})
                    </span>
                    <span
                      className={`px-1.5 py-0.5 ${
                        focusedMachine.autoSensorSync
                          ? "bg-cyan-500/25 text-cyan-300"
                          : focusedMachine.autoLevel > 0
                            ? "bg-emerald-500/25 text-emerald-300"
                            : "bg-zinc-800 text-slate-400"
                      }`}
                    >
                      {focusedMachine.autoSensorSync
                        ? "AI連動"
                        : focusedMachine.autoLevel > 0
                          ? "AUTO"
                          : "手動"}
                    </span>
                  </div>
                </div>

                {/* センサー予測表示（手名の直前に他手を挟まない契約） */}
                <div className="mt-1.5 flex items-center justify-between text-xs">
                  <span className="inline-flex items-center gap-1 font-bold text-cyan-300">
                    <Radar className="h-3.5 w-3.5 shrink-0 text-cyan-400" />
                    {focusedMachine.sensorLevel === 0 ||
                    !focusedMachine.nextHint ? (
                      <span className="text-slate-400">センサー未搭載</span>
                    ) : focusedMachine.nextHint.mode === "exclude" ? (
                      <span>
                        {focusedSensorSpec.label}:{" "}
                        {HAND_LABELS[focusedMachine.nextHint.hand]}以外
                      </span>
                    ) : (
                      <span>
                        {focusedSensorSpec.label}:{" "}
                        {HAND_LABELS[focusedMachine.nextHint.hand]}
                      </span>
                    )}
                  </span>
                  {focusedMachine.winStreak > 0 && (
                    <span className="font-mono text-[11px] font-bold text-amber-300">
                      {focusedMachine.winStreak}連勝
                    </span>
                  )}
                </div>

                {/* FEVER ステータス表示（非アクティブ時は必ず「FEVERゲージ:」表記） */}
                <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px]">
                  {focusedMachine.feverRemainingMs > 0 ? (
                    <span className="inline-flex items-center gap-1 bg-amber-500 px-2 py-0.5 font-black text-slate-950">
                      <Flame className="h-3.5 w-3.5" />
                      MAX FEVER!{" "}
                      {(focusedMachine.feverRemainingMs / 1000).toFixed(1)}秒
                      (×2)
                    </span>
                  ) : (
                    <div className="flex w-full items-center gap-2">
                      <span className="shrink-0 font-mono text-slate-300">
                        FEVERゲージ: {focusedMachine.feverGauge}%
                      </span>
                      <div className="h-1.5 flex-1 bg-zinc-800">
                        <div
                          className="h-full bg-amber-400 transition-all duration-150"
                          style={{
                            width: `${Math.max(0, Math.min(100, focusedMachine.feverGauge))}%`,
                          }}
                        />
                      </div>
                    </div>
                  )}
                </div>

                <div className="mt-1.5 border-t border-zinc-800/80 pt-1 font-mono text-[10px] text-slate-400">
                  操作: [1]グー [2]チョキ [3]パー
                </div>
              </div>
            )}

            <div className="flex flex-col gap-1">
              {uiMode === "playing" && (
                <div className="border border-zinc-800 bg-slate-950/80 px-3 py-1 font-mono text-[11px] text-slate-300">
                  {isPointerLocked
                    ? "FPS視点ロック中 [ESCで解除] | WASD移動 / Shift走り / 1-3・E・クリック操作"
                    : "画面クリックでFPS視点 / 矢印・ドラッグで視点回転 | WASD移動 / Eで操作"}
                </div>
              )}
              <div className="border border-zinc-800 bg-slate-950/85 px-3 py-1 font-mono text-xs text-slate-300">
                <span>
                  筐体: {game.machines.length}/{MAX_MACHINES}
                </span>
                <span className="mx-2 text-slate-600">|</span>
                <span>床コイン: {game.floorCoins.length}</span>
                {collectionRule && (
                  <>
                    <span className="mx-2 text-slate-600">|</span>
                    <span>
                      取立ライン: {formatYen(collectionRule.threshold)}
                    </span>
                  </>
                )}
              </div>
            </div>
          </div>

          {toast && (
            <div
              role="status"
              className={`max-w-sm border px-3.5 py-2.5 text-xs shadow-xl ${
                toast.tone === "danger"
                  ? "border-rose-500 bg-rose-950/95 text-rose-100"
                  : toast.tone === "lucky"
                    ? "border-amber-400 bg-amber-950/95 text-amber-100"
                    : "border-cyan-500 bg-slate-900/95 text-slate-100"
              }`}
            >
              <div className="font-black">{toast.title}</div>
              <div className="mt-0.5 text-slate-200">{toast.detail}</div>
            </div>
          )}
        </footer>
      </div>
    </>
  );
}
