<script lang="ts">
  import { Flame, Radar, Sparkles, Zap } from "lucide-svelte";
  import {
    AUTO_INTERVALS_MS,
    BET_COUNTS,
    COIN_TIERS,
    ROULETTE_TABLES,
  } from "../game/constants";
  import { formatYen, getMachineBet } from "../game/engine";
  import type { Hand, MachineState } from "../game/types";
  import HandIcon from "./HandIcon.svelte";

  interface Props {
    machine: MachineState;
    cash: number;
    isSpinning?: boolean;
    spinIndex?: number | null;
    floatingPop?: { id: number; text: string; tone: "win" | "lose" | "draw" } | null;
    onPlay: (hand: Hand) => void;
  }

  let {
    machine,
    cash,
    isSpinning = false,
    spinIndex = null,
    floatingPop = null,
    onPlay,
  }: Props = $props();

  const coin = $derived(COIN_TIERS[machine.coinTier] ?? COIN_TIERS[0]);
  const betCount = $derived(BET_COUNTS[machine.betCountLevel] ?? 1);
  const totalBet = $derived(getMachineBet(machine));
  const canAfford = $derived(cash >= totalBet);
  const rouletteTable = $derived(
    ROULETTE_TABLES[machine.rouletteLevel] ?? ROULETTE_TABLES[0],
  );
  const autoInterval = $derived(AUTO_INTERVALS_MS[machine.autoLevel] ?? null);
  const isFever = $derived(machine.feverRemainingMs > 0);
  const lastResult = $derived(machine.lastResult);

  function coinVisualClass(tier: number): string {
    switch (tier) {
      case 0:
        return "border-slate-300 bg-slate-200 text-slate-800"; // 1円
      case 1:
        return "border-amber-600 bg-amber-300 text-amber-950"; // 5円
      case 2:
        return "border-orange-800 bg-orange-400 text-orange-950"; // 10円
      case 3:
        return "border-zinc-400 bg-zinc-200 text-zinc-900 ring-2 ring-inset ring-zinc-500/40"; // 50円
      case 4:
        return "border-slate-400 bg-slate-100 text-slate-900"; // 100円
      default:
        return "border-yellow-500 bg-gradient-to-br from-yellow-300 to-amber-400 text-slate-950 ring-2 ring-inset ring-slate-200/70"; // 500円
    }
  }

  function handName(hand: Hand): string {
    if (hand === "rock") return "グー";
    if (hand === "scissors") return "チョキ";
    return "パー";
  }

  function outcomeLabel(): { text: string; cls: string } {
    if (isSpinning) {
      return { text: "ルーレット回転中…どこに止まる！？", cls: "text-yellow-300" };
    }
    if (!lastResult) {
      return { text: "ジャンケン…ポン！", cls: "text-amber-300" };
    }
    if (lastResult.outcome === "win") {
      return {
        text: `ヤッター！ +${formatYen(lastResult.payout)} (×${lastResult.rouletteMultiplier})`,
        cls: "text-emerald-300",
      };
    }
    if (lastResult.outcome === "draw") {
      return { text: "アイコ！（ベット返還）", cls: "text-sky-300" };
    }
    return {
      text: `ズコッ… -${formatYen(lastResult.bet)}`,
      cls: "text-rose-400",
    };
  }

  const statusText = $derived(outcomeLabel());

  function segmentPos(idx: number) {
    const angle = (idx / 8) * Math.PI * 2 - Math.PI / 2;
    const radius = 104;
    const x = Math.cos(angle) * radius;
    const y = Math.sin(angle) * radius;
    return { x, y };
  }

  const handButtons: { hand: Hand; label: string; color: string }[] = [
    { hand: "rock", label: "グー", color: "bg-rose-500 hover:bg-rose-400 text-white" },
    { hand: "scissors", label: "チョキ", color: "bg-sky-500 hover:bg-sky-400 text-white" },
    { hand: "paper", label: "パー", color: "bg-emerald-500 hover:bg-emerald-400 text-white" },
  ];
</script>

<section
  class="relative mx-auto w-full max-w-md rounded-3xl border-4 {isFever
    ? 'border-yellow-400 shadow-[0_0_40px_rgba(250,204,21,0.5)]'
    : 'border-fuchsia-500/80 shadow-[0_14px_45px_rgba(0,0,0,0.75)]'} bg-gradient-to-b from-amber-400 via-amber-500 to-yellow-600 p-3 text-slate-950 transition-shadow"
>
  <!-- マーキー（上部看板） -->
  <div
    class="rounded-2xl border-2 border-slate-900 bg-gradient-to-r from-fuchsia-800 via-rose-600 to-fuchsia-800 px-4 py-2.5 text-center shadow-inner"
  >
    <!-- 飾り電飾ドット -->
    <div class="mb-1 flex justify-center gap-2">
      {#each Array(9) as _, i}
        <span
          class="h-1.5 w-1.5 rounded-full {i % 2 === 0
            ? 'bg-yellow-300 shadow-[0_0_6px_#fde047]'
            : 'bg-rose-300 shadow-[0_0_6px_#fda4af]'}"
        ></span>
      {/each}
    </div>
    <div class="flex items-center justify-between text-[11px] font-bold text-amber-200">
      <span>{machine.name}</span>
      <span class="rounded bg-black/45 px-2 py-0.5">
        {autoInterval
          ? `${machine.autoSensorSync ? "AI-AUTO" : "AUTO"} ${(autoInterval / 1000).toFixed(2)}s`
          : "MANUAL"}
      </span>
    </div>
    <h2
      class="mt-0.5 text-lg font-black tracking-wider text-yellow-300 drop-shadow-[0_2px_0_rgba(0,0,0,0.85)]"
    >
      ジャンケンマン ★ 闇金アタック
    </h2>
  </div>

  <!-- 盤面（電飾＆外周ルーレット） -->
  <div
    class="relative mt-3 rounded-2xl border-4 border-slate-900 bg-slate-950 p-4 text-slate-50 shadow-inner"
  >
    <!-- フローティング報酬ポップアップ -->
    {#if floatingPop}
      {#key floatingPop.id}
        <div
          class="animate-float-pop pointer-events-none absolute left-1/2 top-20 z-30 rounded-full border px-3 py-1 text-sm font-black shadow-lg whitespace-nowrap {floatingPop.tone ===
          'win'
            ? 'border-yellow-300 bg-emerald-600/95 text-yellow-100'
            : floatingPop.tone === 'lose'
              ? 'border-rose-400 bg-rose-900/95 text-rose-100'
              : 'border-sky-400 bg-sky-900/95 text-sky-100'}"
        >
          {floatingPop.text}
        </div>
      {/key}
    {/if}

    <!-- ステータスバー -->
    <div class="mb-2 flex items-center justify-between text-xs">
      <div class="flex items-center gap-1.5">
        <span class="rounded-md bg-slate-800 px-2 py-0.5 font-bold text-amber-300">
          {coin.label} × {betCount}枚
        </span>
        <span class="text-slate-400">({formatYen(totalBet)}/回)</span>
      </div>
      {#if isFever}
        <span
          class="inline-flex items-center gap-1 rounded-full bg-yellow-400 px-2.5 py-0.5 text-[11px] font-black text-slate-950"
        >
          <Flame class="h-3.5 w-3.5" />
          MAX FEVER {(machine.feverRemainingMs / 1000).toFixed(1)}s
        </span>
      {:else if machine.winStreak > 0}
        <span class="inline-flex items-center gap-1 text-emerald-400 font-bold">
          <Zap class="h-3.5 w-3.5" />
          {machine.winStreak}連勝
        </span>
      {/if}
    </div>

    <!-- 中央ルーレット円盤 -->
    <div class="relative mx-auto my-2 flex h-64 w-64 items-center justify-center">
      <!-- 外周リング -->
      <div
        class="absolute inset-4 rounded-full border-2 border-dashed border-amber-500/35"
      ></div>

      <!-- 8マスの倍率ランプ -->
      {#each rouletteTable as mult, idx}
        {@const pos = segmentPos(idx)}
        {@const isSpinActive = isSpinning && spinIndex === idx}
        {@const isHit =
          !isSpinning &&
          lastResult?.outcome === "win" &&
          lastResult.rouletteIndex === idx}
        <div
          style="transform: translate({pos.x}px, {pos.y}px)"
          class="absolute flex h-11 w-11 items-center justify-center rounded-full border-2 text-xs font-black transition-transform duration-75 {isSpinActive
            ? 'scale-125 border-cyan-200 bg-cyan-400 text-slate-950 shadow-[0_0_18px_rgba(34,211,238,0.95)]'
            : isHit
              ? 'scale-125 border-yellow-200 bg-yellow-400 text-slate-950 shadow-[0_0_20px_rgba(250,204,21,0.95)]'
              : mult === 0
                ? 'border-slate-700 bg-slate-900 text-slate-500'
                : 'border-rose-500/60 bg-slate-900 text-amber-300'}"
        >
          {mult === 0 ? "×0" : `×${mult}`}
        </div>
      {/each}

      <!-- 中央のじゃんけんランプ -->
      <div
        class="relative z-10 flex h-32 w-32 flex-col items-center justify-center rounded-full border-4 {lastResult?.outcome ===
        'win'
          ? 'border-emerald-400 bg-emerald-950/60 shadow-[0_0_24px_rgba(52,211,153,0.5)] text-emerald-300'
          : lastResult?.outcome === 'lose'
            ? 'border-rose-500 bg-rose-950/50 text-rose-300'
            : 'border-amber-400 bg-slate-900 text-amber-300'} transition-colors"
      >
        <span class="text-[10px] font-bold tracking-widest text-slate-400">
          CPU
        </span>
        <HandIcon hand={lastResult?.cpuHand} sizeClass="h-14 w-14 my-0.5" />
        {#if lastResult}
          <span class="inline-flex items-center gap-1 text-[11px] text-slate-300">
            あなた: <HandIcon hand={lastResult.playerHand} sizeClass="h-4 w-4" />
          </span>
        {/if}
      </div>
    </div>

    <!-- センサー予測バー（基盤解析センサー搭載時） -->
    {#if machine.nextHint}
      <div
        class="mt-2 flex items-center justify-between rounded-xl border border-cyan-500/40 bg-cyan-950/50 px-3 py-1.5 text-xs text-cyan-200"
      >
        <span class="inline-flex items-center gap-1.5 font-bold">
          <Radar class="h-4 w-4 text-cyan-400" />
          {#if machine.nextHint.mode === "exclude"}
            次は <HandIcon hand={machine.nextHint.hand} sizeClass="h-4 w-4 inline" /> {handName(machine.nextHint.hand)} 以外が濃厚
          {:else}
            次手予測: <HandIcon hand={machine.nextHint.hand} sizeClass="h-4 w-4 inline" /> {handName(machine.nextHint.hand)}
          {/if}
        </span>
        <span class="rounded bg-cyan-900/70 px-1.5 py-0.5 text-[10px] font-bold text-cyan-300">
          精度 {machine.nextHint.accuracyPercent}%
        </span>
      </div>
    {/if}

    <!-- 7セグ風メッセージウィンドウ -->
    <div
      class="mt-2 rounded-xl border border-slate-800 bg-black/85 px-3 py-2 text-center font-mono text-sm font-bold {statusText.cls}"
    >
      {statusText.text}
    </div>

    <!-- FEVERゲージ（コンボ解放時） -->
    {#if machine.comboLevel > 0}
      <div class="mt-2.5">
        <div class="mb-1 flex justify-between text-[11px] text-slate-400">
          <span class="inline-flex items-center gap-1">
            <Sparkles class="h-3 w-3 text-yellow-400" />
            FEVERゲージ
          </span>
          <span>{isFever ? "発動中！" : `${machine.feverGauge}%`}</span>
        </div>
        <div class="h-2 w-full overflow-hidden rounded-full bg-slate-800">
          <div
            class="h-full bg-gradient-to-r from-amber-500 to-yellow-300 transition-all"
            style="width: {isFever
              ? (machine.feverRemainingMs / 10000) * 100
              : machine.feverGauge}%"
          ></div>
        </div>
      </div>
    {/if}
  </div>

  <!-- 操作デッキ（4ボタン風） -->
  <div
    class="mt-3 rounded-2xl border-2 border-slate-900 bg-amber-300/95 p-3 shadow-inner"
  >
    <div class="grid grid-cols-4 gap-2">
      <div
        class="flex flex-col items-center justify-center rounded-xl border-2 border-slate-900 bg-yellow-400 p-1.5 text-center shadow"
      >
        <div
          class="flex h-8 w-8 items-center justify-center rounded-full border-2 text-[11px] font-black shadow-inner {coinVisualClass(machine.coinTier)}"
        >
          {coin.value}
        </div>
        <span class="mt-0.5 text-[10px] font-black text-slate-900">
          {coin.label}×{betCount}
        </span>
      </div>

      {#each handButtons as btn (btn.hand)}
        <button
          type="button"
          disabled={!canAfford || isSpinning}
          onclick={() => onPlay(btn.hand)}
          class="flex flex-col items-center justify-center rounded-xl border-2 border-slate-900 py-2 font-black shadow-[0_4px_0_#0f172a] active:translate-y-0.5 active:shadow-none disabled:cursor-not-allowed disabled:opacity-45 transition cursor-pointer {btn.color}"
        >
          <HandIcon hand={btn.hand} sizeClass="h-7 w-7" />
          <span class="mt-1 text-xs">{btn.label}</span>
        </button>
      {/each}
    </div>
    {#if !canAfford && !isSpinning}
      <p class="mt-2 text-center text-xs font-bold text-rose-900">
        所持金不足！（必要: {formatYen(totalBet)}）床の1円を拾って稼ごう！
      </p>
    {/if}
  </div>

  <!-- 下部パネル（メダル投入口・でぐち風） -->
  <div
    class="mt-2.5 flex items-center justify-between rounded-xl border-2 border-slate-900 bg-slate-900/95 px-3 py-1.5 text-[11px] text-slate-300"
  >
    <span>累計稼ぎ: <strong class="text-amber-300">{formatYen(machine.totalEarned)}</strong></span>
    <span>プレイ数: <strong class="text-slate-100">{machine.totalPlays.toLocaleString()}</strong></span>
  </div>
</section>
