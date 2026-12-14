import {
  Bot,
  CircleDollarSign,
  Cpu,
  Disc3,
  Eye,
  FastForward,
  Flame,
  Layers,
  Plus,
  Radar,
  Wrench,
} from "lucide-react";
import {
  AUTO_INTERVALS_MS,
  AUTO_SENSOR_SYNC_COST,
  BET_COUNTS,
  COIN_TIERS,
  LUCKY_AUTO_CATCH_COST,
  MAX_MACHINES,
  ROULETTE_SKIP_COST,
  ROULETTE_SPECS,
  ROULETTE_WEDGES,
  SENSOR_SPECS,
} from "../game/constants";
import {
  formatYen,
  getMachineBet,
  getMachineExpectedWinPayout,
  getNextMachineCost,
  getRouletteEffectiveEV,
  getUpgradeCost,
  isUpgradeUnlocked,
} from "../game/engine";
import type { UpgradeKind } from "../game/types";
import { useGameStore } from "../state/useGameStore";

interface UpgradeCardSpec {
  kind: UpgradeKind;
  title: string;
  current: string;
  next: string | null;
  cost: number | null;
  level: number;
}

export function TerminalModal() {
  const uiMode = useGameStore((s) => s.uiMode);
  const game = useGameStore((s) => s.game);
  const closeTerminal = useGameStore((s) => s.closeTerminal);
  const selectMachine = useGameStore((s) => s.selectMachine);
  const purchaseNewMachineAction = useGameStore(
    (s) => s.purchaseNewMachineAction,
  );
  const upgradeMachineAction = useGameStore((s) => s.upgradeMachineAction);
  const upgradeAutoSensorSyncAction = useGameStore(
    (s) => s.upgradeAutoSensorSyncAction,
  );
  const upgradeRouletteSkipAction = useGameStore(
    (s) => s.upgradeRouletteSkipAction,
  );
  const upgradeLuckyAutoCatchAction = useGameStore(
    (s) => s.upgradeLuckyAutoCatchAction,
  );

  if (uiMode !== "terminal") return null;

  const selectedMachine =
    game.machines.find((m) => m.id === game.selectedMachineId) ??
    game.machines[0];
  if (!selectedMachine) return null;

  const nextMachineCost = getNextMachineCost(game);
  const showBuyMachine =
    nextMachineCost !== null &&
    (game.machines.length >= 2 ||
      isUpgradeUnlocked(game.peakCash, nextMachineCost, 0));

  const coin = COIN_TIERS[selectedMachine.coinTier] ?? COIN_TIERS[0];
  const nextCoin = COIN_TIERS[selectedMachine.coinTier + 1] ?? null;
  const betCount = BET_COUNTS[selectedMachine.betCountLevel] ?? 1;
  const nextBetCount = BET_COUNTS[selectedMachine.betCountLevel + 1] ?? null;
  const autoMs = AUTO_INTERVALS_MS[selectedMachine.autoLevel] ?? null;
  const nextAutoMs = AUTO_INTERVALS_MS[selectedMachine.autoLevel + 1] ?? null;
  const sensorSpec = SENSOR_SPECS[selectedMachine.sensorLevel] ?? SENSOR_SPECS[0];
  const nextSensorSpec = SENSOR_SPECS[selectedMachine.sensorLevel + 1] ?? null;

  const rouletteSpec =
    ROULETTE_SPECS[selectedMachine.rouletteLevel] ?? ROULETTE_SPECS[0];
  const nextRouletteSpec =
    ROULETTE_SPECS[selectedMachine.rouletteLevel + 1] ?? null;
  const currentRouletteEv = getRouletteEffectiveEV(selectedMachine.rouletteLevel);
  const nextRouletteEv = nextRouletteSpec
    ? getRouletteEffectiveEV(selectedMachine.rouletteLevel + 1)
    : null;

  const leveledCards: UpgradeCardSpec[] = [
    {
      kind: "coinTier",
      title: "投入硬貨",
      current: coin.label,
      next: nextCoin ? nextCoin.label : null,
      cost: getUpgradeCost(selectedMachine, "coinTier"),
      level: selectedMachine.coinTier,
    },
    {
      kind: "betCountLevel",
      title: "投入枚数",
      current: `${betCount}枚`,
      next: nextBetCount ? `${nextBetCount}枚` : null,
      cost: getUpgradeCost(selectedMachine, "betCountLevel"),
      level: selectedMachine.betCountLevel,
    },
    {
      kind: "rouletteLevel",
      title: "ルーレット盤面",
      current: `Lv.${selectedMachine.rouletteLevel} (基礎×${rouletteSpec.baseBoost.toFixed(2)})`,
      next: nextRouletteSpec
        ? `Lv.${selectedMachine.rouletteLevel + 1} (${nextRouletteSpec.label})`
        : null,
      cost: getUpgradeCost(selectedMachine, "rouletteLevel"),
      level: selectedMachine.rouletteLevel,
    },
    {
      kind: "autoLevel",
      title: "オート連打アーム",
      current: autoMs ? `${(autoMs / 1000).toFixed(2)}秒/回` : "手動のみ",
      next: nextAutoMs ? `${(nextAutoMs / 1000).toFixed(2)}秒/回` : null,
      cost: getUpgradeCost(selectedMachine, "autoLevel"),
      level: selectedMachine.autoLevel,
    },
    {
      kind: "comboLevel",
      title: "連勝コンボ",
      current: `Lv.${selectedMachine.comboLevel} (+${selectedMachine.comboLevel * 5}%/連)`,
      next:
        getUpgradeCost(selectedMachine, "comboLevel") !== null
          ? `Lv.${selectedMachine.comboLevel + 1} (+${(selectedMachine.comboLevel + 1) * 5}%/連)`
          : null,
      cost: getUpgradeCost(selectedMachine, "comboLevel"),
      level: selectedMachine.comboLevel,
    },
    {
      kind: "sensorLevel",
      title: "基盤解析センサー",
      current: sensorSpec.label,
      next: nextSensorSpec ? nextSensorSpec.label : null,
      cost: getUpgradeCost(selectedMachine, "sensorLevel"),
      level: selectedMachine.sensorLevel,
    },
  ];

  const visibleCards = leveledCards.filter((card) =>
    isUpgradeUnlocked(game.peakCash, card.cost, card.level),
  );
  const showAutoSync =
    selectedMachine.autoSensorSync ||
    isUpgradeUnlocked(game.peakCash, AUTO_SENSOR_SYNC_COST, 0);
  const showRouletteSkip =
    selectedMachine.rouletteSkip ||
    isUpgradeUnlocked(game.peakCash, ROULETTE_SKIP_COST, 0);
  const showLuckyAuto =
    game.luckyAutoCatchLevel >= 1 ||
    isUpgradeUnlocked(game.peakCash, LUCKY_AUTO_CATCH_COST, 0);

  const reqSyncMet =
    selectedMachine.autoLevel >= 1 && selectedMachine.sensorLevel >= 1;
  const canBuySync =
    reqSyncMet &&
    !selectedMachine.autoSensorSync &&
    game.cash >= AUTO_SENSOR_SYNC_COST;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="魔改造・増設端末"
      className="absolute inset-0 z-20 flex items-center justify-center bg-slate-950/85 p-3 sm:p-5 backdrop-blur-sm"
    >
      <div className="flex max-h-[92vh] w-full max-w-5xl flex-col border-2 border-emerald-500/70 bg-zinc-950 shadow-[0_24px_60px_rgba(0,0,0,0.9)]">
        {/* ヘッダー */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800 bg-zinc-900/90 px-4 py-3">
          <div className="flex items-center gap-3">
            <h2 className="text-base font-black tracking-wide text-emerald-300">
              壁端末PC — 魔改造・増設コンソール
            </h2>
            <span className="border border-zinc-700 bg-black/70 px-2.5 py-0.5 font-mono text-xs text-slate-300">
              手持ち現金:{" "}
              <strong className="text-emerald-400">
                {formatYen(game.cash)}
              </strong>
            </span>
          </div>
          <button
            type="button"
            onClick={closeTerminal}
            className="border border-emerald-500/70 bg-emerald-950/60 px-3 py-1 text-xs font-black text-emerald-200 transition hover:bg-emerald-900/80"
          >
            [ESC] でカジノに戻る
          </button>
        </div>

        {/* 本体2ペイン */}
        <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 overflow-hidden p-4 md:grid-cols-12">
          {/* 左ペイン：シマ稼働台一覧 & 増設 */}
          <aside className="flex min-h-0 flex-col gap-2.5 overflow-y-auto border border-zinc-800 bg-zinc-900/60 p-3 md:col-span-5">
            <div className="flex items-center justify-between border-b border-zinc-800 pb-2">
              <h3 className="text-sm font-black tracking-wide text-amber-400">
                シマ稼働台 ({game.machines.length}/{MAX_MACHINES})
              </h3>
              <span className="bg-black/60 px-2 py-0.5 text-[10px] font-bold text-slate-400">
                台ごとの個体改造
              </span>
            </div>

            <div className="flex flex-col gap-2">
              {game.machines.map((m) => {
                const isSelected = m.id === selectedMachine.id;
                const mCoin = COIN_TIERS[m.coinTier] ?? COIN_TIERS[0];
                const mBetCount = BET_COUNTS[m.betCountLevel] ?? 1;
                const mAutoMs = AUTO_INTERVALS_MS[m.autoLevel] ?? null;

                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => selectMachine(m.id)}
                    className={`flex w-full items-center justify-between gap-2 p-2.5 text-left transition ${
                      isSelected
                        ? "border-l-4 border-amber-400 bg-amber-500/20"
                        : "border border-zinc-800 bg-black/50 hover:bg-black/75"
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-black text-slate-100">
                          {m.name}
                        </span>
                        {m.feverRemainingMs > 0 && (
                          <span className="inline-flex items-center gap-0.5 bg-amber-500/25 px-1.5 py-0.5 text-[10px] font-black text-amber-300">
                            <Flame className="h-3 w-3" />
                            MAX FEVER
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 font-mono text-[11px] text-slate-400">
                        {mCoin.label}×{mBetCount}枚 / 累計{" "}
                        {formatYen(m.totalEarned)}
                      </div>
                    </div>

                    <div className="shrink-0">
                      {mAutoMs !== null ? (
                        <span
                          className={`inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-black ${
                            m.autoSensorSync
                              ? "bg-cyan-500/25 text-cyan-300"
                              : "bg-emerald-500/25 text-emerald-300"
                          }`}
                        >
                          <Cpu className="h-3 w-3" />
                          {m.autoSensorSync ? "AI連動" : "AUTO"}
                        </span>
                      ) : (
                        <span className="bg-zinc-800 px-1.5 py-0.5 text-[10px] font-bold text-slate-400">
                          手動
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>

            {showBuyMachine && nextMachineCost !== null && (
              <div className="mt-1 border border-amber-700/60 bg-amber-950/25 p-2.5">
                <h4 className="text-xs font-black text-amber-300">新台増設</h4>
                <button
                  type="button"
                  disabled={game.cash < nextMachineCost}
                  onClick={purchaseNewMachineAction}
                  className={`mt-1.5 flex w-full items-center justify-between px-3 py-2 text-xs font-black transition ${
                    game.cash >= nextMachineCost
                      ? "bg-amber-400 text-slate-950 hover:bg-amber-300"
                      : "cursor-not-allowed bg-zinc-800 text-slate-500"
                  }`}
                >
                  <span className="inline-flex items-center gap-1">
                    <Plus className="h-3.5 w-3.5" />
                    {game.machines.length + 1}号機を増設
                  </span>
                  <span className="font-mono">{formatYen(nextMachineCost)}</span>
                </button>
              </div>
            )}

            {nextMachineCost === null && (
              <div className="mt-1 border border-emerald-800/60 bg-emerald-950/30 p-2 text-center text-xs font-black text-emerald-300">
                全10台フル稼働中
              </div>
            )}
          </aside>

          {/* 右ペイン：選択台の魔改造ボード */}
          <section className="flex min-h-0 flex-col gap-2.5 overflow-y-auto border border-zinc-800 bg-zinc-900/60 p-3 md:col-span-7">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800 pb-2">
              <h3 className="inline-flex items-center gap-1.5 text-sm font-black tracking-wide text-amber-400">
                <Wrench className="h-4 w-4" />
                {selectedMachine.name} 魔改造ボード
              </h3>
              <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] text-slate-300">
                <span>
                  1プレイ賭け金:{" "}
                  <strong className="text-amber-300">
                    {formatYen(getMachineBet(selectedMachine))}
                  </strong>
                </span>
                <span>
                  勝利期待配当:{" "}
                  <strong className="text-emerald-300">
                    {formatYen(
                      Math.round(getMachineExpectedWinPayout(selectedMachine)),
                    )}
                  </strong>
                </span>
                <span>累計: {selectedMachine.totalPlays}回</span>
              </div>
            </div>

            <div className="flex flex-col gap-2">
              {visibleCards.map((card) => {
                const affordable = card.cost !== null && game.cash >= card.cost;
                return (
                  <div
                    key={card.kind}
                    className="border border-zinc-800 bg-black/55 p-2.5"
                  >
                    <div className="flex items-center justify-between">
                      <h4 className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-200">
                        {card.kind === "coinTier" && (
                          <CircleDollarSign className="h-4 w-4 text-amber-400" />
                        )}
                        {card.kind === "betCountLevel" && (
                          <Layers className="h-4 w-4 text-sky-400" />
                        )}
                        {card.kind === "rouletteLevel" && (
                          <Disc3 className="h-4 w-4 text-rose-400" />
                        )}
                        {card.kind === "autoLevel" && (
                          <Bot className="h-4 w-4 text-emerald-400" />
                        )}
                        {card.kind === "comboLevel" && (
                          <Flame className="h-4 w-4 text-orange-400" />
                        )}
                        {card.kind === "sensorLevel" && (
                          <Radar className="h-4 w-4 text-cyan-400" />
                        )}
                        {card.title}
                      </h4>
                      <span className="font-mono text-[11px] font-bold text-slate-400">
                        {card.current}
                      </span>
                    </div>

                    {/* ルーレットカード内 12マス固定・期待値プレビュー */}
                    {card.kind === "rouletteLevel" && (
                      <div className="mt-2 border border-zinc-800 bg-zinc-950/90 p-2">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                          <span className="font-mono text-slate-300">
                            12マス固定 [50, 1, 2, 7, 4, 2, 16, 1, 2, 7, 4, 2]
                          </span>
                          <span className="font-mono font-black text-amber-300">
                            期待値: ×{currentRouletteEv.toFixed(2)}
                            {nextRouletteEv !== null &&
                              ` → ×${nextRouletteEv.toFixed(2)}`}
                          </span>
                        </div>
                        <div className="mt-1 font-mono text-[10px] text-slate-400">
                          50倍: {(rouletteSpec.weights[0] / 10).toFixed(1)}% /
                          16倍: {(rouletteSpec.weights[6] / 10).toFixed(1)}%
                        </div>
                        <div className="mt-1.5 grid grid-cols-6 gap-1 sm:grid-cols-12">
                          {ROULETTE_WEDGES.map((wedge, idx) => (
                            <div
                              key={idx}
                              className={`border px-1 py-0.5 text-center font-mono text-[10px] ${
                                wedge >= 16
                                  ? "border-amber-500/60 bg-amber-950/40 text-amber-300"
                                  : "border-zinc-800 bg-zinc-900 text-slate-300"
                              }`}
                            >
                              <div className="font-black">×{wedge}</div>
                              <div className="text-[9px] text-slate-400">
                                {(rouletteSpec.weights[idx] / 10).toFixed(1)}%
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {card.cost !== null && card.next !== null ? (
                      <button
                        type="button"
                        disabled={!affordable}
                        onClick={() =>
                          upgradeMachineAction(selectedMachine.id, card.kind)
                        }
                        className={`mt-2 flex w-full items-center justify-between px-2.5 py-1.5 text-xs font-black transition ${
                          affordable
                            ? "bg-amber-400 text-slate-950 hover:bg-amber-300"
                            : "cursor-not-allowed bg-zinc-800 text-slate-500"
                        }`}
                      >
                        <span>→ {card.next}</span>
                        <span className="shrink-0 whitespace-nowrap font-mono">
                          {formatYen(card.cost)}
                        </span>
                      </button>
                    ) : (
                      <div className="mt-2 bg-emerald-950/60 px-2.5 py-1 text-center text-[11px] font-black text-emerald-400">
                        MAX 改造済み
                      </div>
                    )}
                  </div>
                );
              })}

              {/* AIオート連動チップ */}
              {showAutoSync && (
                <div className="border border-cyan-800/60 bg-cyan-950/25 p-2.5">
                  <div className="flex items-center justify-between">
                    <h4 className="inline-flex items-center gap-1.5 text-xs font-black text-cyan-300">
                      <Bot className="h-4 w-4 text-cyan-400" />
                      AIオート連動
                    </h4>
                    <span className="text-[11px] text-slate-400">
                      {selectedMachine.autoSensorSync ? "連動中" : "未搭載"}
                    </span>
                  </div>
                  {selectedMachine.autoSensorSync ? (
                    <div className="mt-1.5 bg-cyan-900/50 px-2.5 py-1 text-center text-[11px] font-black text-cyan-200">
                      AI連動稼働中
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={!canBuySync}
                      onClick={() =>
                        upgradeAutoSensorSyncAction(selectedMachine.id)
                      }
                      className={`mt-1.5 flex w-full items-center justify-between px-2.5 py-1.5 text-xs font-black transition ${
                        canBuySync
                          ? "bg-cyan-400 text-slate-950 hover:bg-cyan-300"
                          : "cursor-not-allowed bg-zinc-800 text-slate-500"
                      }`}
                    >
                      <span>
                        {reqSyncMet
                          ? "センサー連動チップ"
                          : "要: オート+センサー"}
                      </span>
                      <span className="shrink-0 whitespace-nowrap font-mono">
                        {formatYen(AUTO_SENSOR_SYNC_COST)}
                      </span>
                    </button>
                  )}
                </div>
              )}

              {/* ルーレットスキップ */}
              {showRouletteSkip && (
                <div className="border border-amber-800/50 bg-amber-950/20 p-2.5">
                  <div className="flex items-center justify-between">
                    <h4 className="inline-flex items-center gap-1.5 text-xs font-black text-amber-300">
                      <FastForward className="h-4 w-4 text-amber-400" />
                      ルーレットスキップ
                    </h4>
                    <span className="text-[11px] text-slate-400">
                      {selectedMachine.rouletteSkip ? "高速ON" : "通常演出"}
                    </span>
                  </div>
                  {selectedMachine.rouletteSkip ? (
                    <div className="mt-1.5 bg-amber-900/40 px-2.5 py-1 text-center text-[11px] font-black text-amber-200">
                      高速処理チップ搭載
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={game.cash < ROULETTE_SKIP_COST}
                      onClick={() =>
                        upgradeRouletteSkipAction(selectedMachine.id)
                      }
                      className={`mt-1.5 flex w-full items-center justify-between px-2.5 py-1.5 text-xs font-black transition ${
                        game.cash >= ROULETTE_SKIP_COST
                          ? "bg-amber-400 text-slate-950 hover:bg-amber-300"
                          : "cursor-not-allowed bg-zinc-800 text-slate-500"
                      }`}
                    >
                      <span>演出カットを搭載</span>
                      <span className="shrink-0 whitespace-nowrap font-mono">
                        {formatYen(ROULETTE_SKIP_COST)}
                      </span>
                    </button>
                  )}
                </div>
              )}

              {/* 全店共通：ラッキー自動キャッチ */}
              {showLuckyAuto && (
                <div className="border border-fuchsia-800/60 bg-fuchsia-950/25 p-2.5">
                  <div className="flex items-center justify-between">
                    <h4 className="inline-flex items-center gap-1.5 text-xs font-black text-fuchsia-300">
                      <Eye className="h-4 w-4 text-fuchsia-400" />
                      ラッキー自動キャッチ（全店）
                    </h4>
                    <span className="text-[11px] text-slate-400">
                      {game.luckyAutoCatchLevel >= 1 ? "稼働中" : "未導入"}
                    </span>
                  </div>
                  {game.luckyAutoCatchLevel >= 1 ? (
                    <div className="mt-1.5 bg-fuchsia-900/40 px-2.5 py-1 text-center text-[11px] font-black text-fuchsia-200">
                      黄金メダル自動回収中
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={game.cash < LUCKY_AUTO_CATCH_COST}
                      onClick={upgradeLuckyAutoCatchAction}
                      className={`mt-1.5 flex w-full items-center justify-between px-2.5 py-1.5 text-xs font-black transition ${
                        game.cash >= LUCKY_AUTO_CATCH_COST
                          ? "bg-fuchsia-500 text-white hover:bg-fuchsia-400"
                          : "cursor-not-allowed bg-zinc-800 text-slate-500"
                      }`}
                    >
                      <span>監視ハック導入</span>
                      <span className="shrink-0 whitespace-nowrap font-mono">
                        {formatYen(LUCKY_AUTO_CATCH_COST)}
                      </span>
                    </button>
                  )}
                </div>
              )}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
