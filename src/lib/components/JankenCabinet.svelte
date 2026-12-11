<script lang="ts">
  import { Flame, Radar, Zap } from "lucide-svelte";
  import {
    AUTO_INTERVALS_MS,
    BET_COUNTS,
    COIN_TIERS,
    ROULETTE_TABLES,
  } from "../game/constants";
  import { formatYen, getMachineBet } from "../game/engine";
  import type { Hand, MachineState } from "../game/types";
  import HandIcon from "./HandIcon.svelte";
  import LedHandDisplay from "./LedHandDisplay.svelte";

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

  function wedgePath(idx: number): string {
    const startDeg = idx * 45 - 112.5;
    const endDeg = startDeg + 45;
    const toRad = (deg: number) => (deg * Math.PI) / 180;
    const rOut = 164;
    const rIn = 98;
    const cx = 180;
    const cy = 180;

    const x1 = cx + rOut * Math.cos(toRad(startDeg));
    const y1 = cy + rOut * Math.sin(toRad(startDeg));
    const x2 = cx + rOut * Math.cos(toRad(endDeg));
    const y2 = cy + rOut * Math.sin(toRad(endDeg));
    const x3 = cx + rIn * Math.cos(toRad(endDeg));
    const y3 = cy + rIn * Math.sin(toRad(endDeg));
    const x4 = cx + rIn * Math.cos(toRad(startDeg));
    const y4 = cy + rIn * Math.sin(toRad(startDeg));

    return `M ${x1} ${y1} A ${rOut} ${rOut} 0 0 1 ${x2} ${y2} L ${x3} ${y3} A ${rIn} ${rIn} 0 0 0 ${x4} ${y4} Z`;
  }

  function wedgeLabelPos(idx: number): { x: number; y: number } {
    const midDeg = idx * 45 - 90;
    const rad = (midDeg * Math.PI) / 180;
    const r = 131;
    return {
      x: 180 + r * Math.cos(rad),
      y: 180 + r * Math.sin(rad),
    };
  }

  function coinVisualClass(tier: number): string {
    switch (tier) {
      case 0:
        return "border-slate-400 bg-gradient-to-b from-slate-100 to-slate-300 text-slate-800";
      case 1:
        return "border-amber-700 bg-gradient-to-b from-amber-200 to-amber-400 text-amber-950";
      case 2:
        return "border-orange-900 bg-gradient-to-b from-orange-300 to-orange-500 text-orange-950";
      case 3:
        return "border-zinc-500 bg-gradient-to-b from-zinc-100 to-zinc-300 text-zinc-900 ring-2 ring-inset ring-zinc-500/40";
      case 4:
        return "border-slate-500 bg-gradient-to-b from-white to-slate-200 text-slate-900";
      default:
        return "border-yellow-600 bg-gradient-to-b from-yellow-200 to-amber-500 text-slate-950 ring-2 ring-inset ring-slate-100/70";
    }
  }

  function handName(hand: Hand): string {
    if (hand === "rock") return "グー";
    if (hand === "scissors") return "チョキ";
    return "パー";
  }

  const ledMode = $derived<"idle" | "win" | "lose" | "draw">(
    lastResult?.outcome ?? "idle",
  );

  const handButtons: { hand: Hand; label: string; bg: string }[] = [
    {
      hand: "rock",
      label: "グー",
      bg: "from-rose-400 via-rose-600 to-red-700 ring-rose-300/60",
    },
    {
      hand: "scissors",
      label: "チョキ",
      bg: "from-sky-400 via-sky-600 to-blue-700 ring-sky-300/60",
    },
    {
      hand: "paper",
      label: "パー",
      bg: "from-emerald-400 via-emerald-600 to-green-700 ring-emerald-300/60",
    },
  ];
</script>

<!-- 現実の『ジャンケンマン』筐体を模倣したフィジカル・キャビネット -->
<section
  class="relative mx-auto flex w-full max-w-[580px] flex-col rounded-[28px] border-4 border-amber-700 bg-gradient-to-b from-yellow-400 via-amber-500 to-amber-600 p-4 text-slate-950 shadow-[0_28px_70px_rgba(0,0,0,0.9),inset_0_2px_4px_rgba(255,255,255,0.6)] {isFever
    ? 'ring-4 ring-yellow-300 shadow-[0_0_60px_rgba(250,204,21,0.6)]'
    : ''}"
>
  <!-- 1. マーキー（上部電飾看板） -->
  <div
    class="relative overflow-hidden rounded-2xl border-4 border-slate-900 bg-gradient-to-b from-rose-600 via-fuchsia-700 to-purple-900 px-5 py-2.5 text-center shadow-[inset_0_3px_12px_rgba(0,0,0,0.65)]"
  >
    <div class="flex items-center justify-between text-[11px] font-black text-amber-200/90">
      <span class="rounded bg-black/50 px-2 py-0.5 tracking-wider">{machine.name}</span>
      <span class="rounded bg-black/50 px-2 py-0.5 font-mono">
        {autoInterval
          ? `${machine.autoSensorSync ? "AI-AUTO" : "AUTO"} ${(autoInterval / 1000).toFixed(2)}s`
          : "MANUAL"}
      </span>
    </div>
    <h2
      class="mt-0.5 text-2xl font-black tracking-widest text-yellow-300 drop-shadow-[0_3px_0_#450a0a]"
    >
      ジャンケンマン ★ 闇金アタック
    </h2>
    {#if isFever}
      <div class="mt-1 inline-flex items-center gap-1 rounded-full bg-yellow-300 px-3 py-0.5 text-xs font-black text-red-900 shadow">
        <Flame class="h-3.5 w-3.5" />
        MAX FEVER {(machine.feverRemainingMs / 1000).toFixed(1)}s
      </div>
    {/if}
  </div>

  <!-- 2. メインガラス盤面 -->
  <div
    class="relative mt-3 rounded-2xl border-[6px] border-red-700 bg-gradient-to-b from-slate-900 via-neutral-950 to-black p-4 text-slate-50 shadow-[inset_0_8px_24px_rgba(0,0,0,0.95)]"
  >
    {#if floatingPop}
      {#key floatingPop.id}
        <div
          class="animate-float-pop pointer-events-none absolute left-1/2 top-24 z-30 rounded-full border-2 px-4 py-1 text-base font-black shadow-2xl whitespace-nowrap {floatingPop.tone ===
          'win'
            ? 'border-yellow-200 bg-emerald-600 text-yellow-100'
            : floatingPop.tone === 'lose'
              ? 'border-rose-300 bg-rose-900 text-rose-100'
              : 'border-sky-300 bg-sky-900 text-sky-100'}"
        >
          {floatingPop.text}
        </div>
      {/key}
    {/if}

    <!-- 盤面四隅の「かち / あいこ / まけ」バックライトランプ -->
    <div class="relative mx-auto flex aspect-square w-full max-w-[390px] items-center justify-center">
      <div
        class="absolute left-1 top-1 z-10 rounded-lg border-2 px-3 py-1 text-sm font-black tracking-widest transition-all {!isSpinning &&
        lastResult?.outcome === 'win'
          ? 'border-yellow-200 bg-emerald-500 text-white shadow-[0_0_20px_#34d399]'
          : 'border-emerald-800/70 bg-emerald-950/60 text-emerald-500/70'}"
      >
        かち
      </div>
      <div
        class="absolute right-1 top-1 z-10 rounded-lg border-2 px-3 py-1 text-sm font-black tracking-widest transition-all {!isSpinning &&
        lastResult?.outcome === 'win'
          ? 'border-yellow-200 bg-emerald-500 text-white shadow-[0_0_20px_#34d399]'
          : 'border-emerald-800/70 bg-emerald-950/60 text-emerald-500/70'}"
      >
        かち
      </div>
      <div
        class="absolute bottom-1 left-1 z-10 rounded-lg border-2 px-3 py-1 text-sm font-black tracking-widest transition-all {!isSpinning &&
        lastResult?.outcome === 'lose'
          ? 'border-rose-200 bg-rose-600 text-white shadow-[0_0_20px_#f43f5e]'
          : 'border-rose-800/70 bg-rose-950/60 text-rose-500/70'}"
      >
        まけ
      </div>
      <div
        class="absolute bottom-1 right-1 z-10 rounded-lg border-2 px-2.5 py-1 text-sm font-black tracking-widest transition-all {!isSpinning &&
        lastResult?.outcome === 'draw'
          ? 'border-sky-200 bg-sky-500 text-white shadow-[0_0_20px_#38bdf8]'
          : 'border-sky-800/70 bg-sky-950/60 text-sky-500/70'}"
      >
        あいこ
      </div>

      <!-- 外周8分割 扇形バックライト・ルーレット盤 -->
      <svg viewBox="0 0 360 360" class="h-full w-full drop-shadow-[0_0_12px_rgba(0,0,0,0.9)]">
        <circle cx="180" cy="180" r="170" fill="#18181b" stroke="#f59e0b" stroke-width="4" />

        {#each rouletteTable as mult, idx}
          {@const isSpinActive = isSpinning && spinIndex === idx}
          {@const isHit =
            !isSpinning &&
            lastResult?.outcome === "win" &&
            lastResult.rouletteIndex === idx}
          {@const isMaxSlot = idx === 4}
          {@const pos = wedgeLabelPos(idx)}

          <path
            d={wedgePath(idx)}
            fill={isSpinActive
              ? "#fef08a"
              : isHit
                ? "#facc15"
                : mult === 0
                  ? "#1e293b"
                  : isMaxSlot
                    ? "#991b1b"
                    : idx % 2 === 0
                      ? "#b45309"
                      : "#374151"}
            stroke="#09090b"
            stroke-width="3"
            class="transition-colors duration-75"
          />

          <text
            x={pos.x}
            y={pos.y}
            text-anchor="middle"
            dominant-baseline="central"
            fill={isSpinActive || isHit
              ? "#09090b"
              : mult === 0
                ? "#64748b"
                : "#fef3c7"}
            font-size={mult >= 100 ? "16" : "19"}
            font-weight="900"
          >
            {mult === 0 ? "×0" : `×${mult}`}
          </text>
        {/each}

        <circle cx="180" cy="180" r="95" fill="#050608" stroke="#dc2626" stroke-width="5" />
      </svg>

      <!-- 中央 立体LEDドット集合ランプ -->
      <div class="pointer-events-none absolute inset-0 flex items-center justify-center">
        <LedHandDisplay
          hand={lastResult?.cpuHand}
          mode={ledMode}
          sizeClass="h-[176px] w-[176px] rounded-full"
        />
      </div>
    </div>

    <!-- 下部デジタル窓＆センサー予測窓 -->
    <div class="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
      <div
        class="flex items-center justify-between rounded-lg bg-black px-3 py-1.5 font-mono text-xs shadow-[inset_0_2px_6px_rgba(0,0,0,0.9)]"
      >
        <span class="text-slate-400">配当</span>
        {#if isSpinning}
          <span class="font-bold text-yellow-300">回転中…</span>
        {:else if lastResult?.outcome === "win"}
          <span class="font-black text-emerald-400">
            +{formatYen(lastResult.payout)} (×{lastResult.rouletteMultiplier})
          </span>
        {:else if lastResult?.outcome === "draw"}
          <span class="font-bold text-sky-400">あいこ（返還）</span>
        {:else if lastResult?.outcome === "lose"}
          <span class="font-bold text-rose-500">-{formatYen(lastResult.bet)}</span>
        {:else}
          <span class="text-amber-400">待機中</span>
        {/if}
      </div>

      <div
        class="flex items-center justify-between rounded-lg bg-black px-3 py-1.5 text-xs shadow-[inset_0_2px_6px_rgba(0,0,0,0.9)]"
      >
        {#if machine.nextHint}
          <span class="inline-flex items-center gap-1 font-bold text-cyan-300">
            <Radar class="h-3.5 w-3.5 text-cyan-400" />
            {#if machine.nextHint.mode === "exclude"}
              次: <HandIcon hand={machine.nextHint.hand} sizeClass="h-3.5 w-3.5 inline" /> {handName(machine.nextHint.hand)}以外 ({machine.nextHint.accuracyPercent}%)
            {:else}
              予測: <HandIcon hand={machine.nextHint.hand} sizeClass="h-3.5 w-3.5 inline" /> {handName(machine.nextHint.hand)} ({machine.nextHint.accuracyPercent}%)
            {/if}
          </span>
        {:else}
          <span class="text-slate-500">センサー未搭載</span>
        {/if}

        {#if machine.winStreak > 0}
          <span class="inline-flex items-center gap-0.5 font-black text-amber-300">
            <Zap class="h-3.5 w-3.5" />
            {machine.winStreak}連
          </span>
        {/if}
      </div>
    </div>

    {#if machine.comboLevel > 0}
      <div class="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-900">
        <div
          class="h-full bg-gradient-to-r from-amber-500 to-yellow-300 transition-all"
          style="width: {isFever
            ? (machine.feverRemainingMs / 10000) * 100
            : machine.feverGauge}%"
        ></div>
      </div>
    {/if}
  </div>

  <!-- 3. 操作デッキ -->
  <div
    class="mt-3 rounded-2xl border-4 border-slate-900 bg-gradient-to-b from-amber-200 to-amber-400 p-3 shadow-[inset_0_2px_6px_rgba(255,255,255,0.65)]"
  >
    <div class="grid grid-cols-[94px_1fr_1fr_1fr] gap-2.5">
      <div
        class="flex flex-col items-center justify-center rounded-xl border-2 border-slate-800 bg-gradient-to-b from-slate-200 to-slate-400 p-1.5 text-center shadow-inner"
      >
        <div class="mb-1 h-1.5 w-8 rounded-full bg-slate-900 shadow-inner"></div>
        <div
          class="flex h-8 w-8 items-center justify-center rounded-full border-2 text-xs font-black shadow {coinVisualClass(machine.coinTier)}"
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
          class="group flex flex-col items-center justify-center rounded-2xl border-2 border-slate-900 bg-gradient-to-b {btn.bg} py-2.5 text-white ring-2 shadow-[0_6px_0_#0f172a,0_8px_14px_rgba(0,0,0,0.45)] active:translate-y-1 active:shadow-[0_2px_0_#0f172a] disabled:cursor-not-allowed disabled:opacity-45 transition cursor-pointer"
        >
          <HandIcon hand={btn.hand} sizeClass="h-8 w-8 drop-shadow" />
          <span class="mt-0.5 text-xs font-black tracking-wider drop-shadow">{btn.label}</span>
        </button>
      {/each}
    </div>
    {#if !canAfford && !isSpinning}
      <p class="mt-2 text-center text-xs font-black text-red-900">
        メダル不足！（必要: {formatYen(totalBet)}）床の1円を拾おう！
      </p>
    {/if}
  </div>

  <!-- 4. 下部サービス扉（スピーカーグリル & メダルでぐち） -->
  <div
    class="mt-3 flex items-center justify-between rounded-xl border-2 border-slate-900 bg-gradient-to-b from-amber-500 to-amber-600 px-4 py-2 text-xs font-black text-slate-950 shadow-inner"
  >
    <div class="flex items-center gap-2">
      <div class="grid grid-cols-4 gap-0.5 rounded bg-slate-900/80 p-1.5">
        {#each Array(12) as _}
          <span class="h-1 w-1 rounded-full bg-slate-600"></span>
        {/each}
      </div>
      <span>累計: {formatYen(machine.totalEarned)}</span>
    </div>

    <div class="flex items-center gap-2">
      <span class="rounded bg-rose-600 px-1.5 py-0.5 text-[10px] text-white">メダルでぐち</span>
      <span class="rounded border border-slate-700 bg-slate-900 px-2.5 py-0.5 font-mono text-amber-300">
        {machine.totalPlays.toLocaleString()} PLAY
      </span>
    </div>
  </div>
</section>
