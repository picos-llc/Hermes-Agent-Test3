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
    onPlay: (hand: Hand) => void;
  }

  let { machine, cash, onPlay }: Props = $props();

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

  function handEmoji(hand: Hand | undefined): string {
    if (hand === "rock") return "✊";
    if (hand === "scissors") return "✌️";
    if (hand === "paper") return "✋";
    return "❓";
  }

  function handName(hand: Hand): string {
    if (hand === "rock") return "グー";
    if (hand === "scissors") return "チョキ";
    return "パー";
  }

  function outcomeLabel(): { text: string; cls: string } {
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

  // 外周8マスの座標計算（円周上）
  function segmentPos(idx: number) {
    const angle = (idx / 8) * Math.PI * 2 - Math.PI / 2;
    const radius = 104;
    const x = Math.cos(angle) * radius;
    const y = Math.sin(angle) * radius;
    return { x, y };
  }

  const handButtons: { hand: Hand; emoji: string; label: string; color: string }[] = [
    { hand: "rock", emoji: "✊", label: "グー", color: "bg-rose-500 hover:bg-rose-400 text-white" },
    { hand: "scissors", emoji: "✌️", label: "チョキ", color: "bg-sky-500 hover:bg-sky-400 text-white" },
    { hand: "paper", emoji: "✋", label: "パー", color: "bg-emerald-500 hover:bg-emerald-400 text-white" },
  ];
</script>

<section
  class="relative mx-auto w-full max-w-md rounded-3xl border-4 {isFever
    ? 'border-yellow-400 shadow-[0_0_40px_rgba(250,204,21,0.45)]'
    : 'border-fuchsia-500/80 shadow-[0_12px_40px_rgba(0,0,0,0.6)]'} bg-gradient-to-b from-amber-400 via-amber-500 to-yellow-600 p-3 text-slate-950 transition-shadow"
>
  <!-- マーキー（上部看板） -->
  <div
    class="rounded-2xl border-2 border-slate-900 bg-gradient-to-r from-fuchsia-700 via-rose-600 to-fuchsia-700 px-4 py-2.5 text-center shadow-inner"
  >
    <div class="flex items-center justify-between text-[11px] font-bold text-amber-200">
      <span>{machine.name}</span>
      <span class="rounded bg-black/40 px-2 py-0.5">
        {autoInterval
          ? `${machine.autoSensorSync ? "AI-AUTO" : "AUTO"} ${(autoInterval / 1000).toFixed(2)}s`
          : "MANUAL"}
      </span>
    </div>
    <h2
      class="mt-0.5 text-lg font-black tracking-wider text-yellow-300 drop-shadow-[0_2px_0_rgba(0,0,0,0.8)]"
    >
      ジャンケンマン ★ 闇金アタック
    </h2>
  </div>

  <!-- 盤面（電飾＆外周ルーレット） -->
  <div
    class="mt-3 rounded-2xl border-4 border-slate-900 bg-slate-950 p-4 text-slate-50 shadow-inner"
  >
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
        class="absolute inset-4 rounded-full border-2 border-dashed border-amber-500/30"
      ></div>

      <!-- 8マスの倍率ランプ -->
      {#each rouletteTable as mult, idx}
        {@const pos = segmentPos(idx)}
        {@const isHit =
          lastResult?.outcome === "win" && lastResult.rouletteIndex === idx}
        <div
          style="transform: translate({pos.x}px, {pos.y}px)"
          class="absolute flex h-11 w-11 items-center justify-center rounded-full border-2 text-xs font-black transition-transform {isHit
            ? 'scale-125 border-yellow-300 bg-yellow-400 text-slate-950 shadow-[0_0_16px_rgba(250,204,21,0.95)]'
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
      class="mt-2 rounded-xl border border-slate-800 bg-black/80 px-3 py-2 text-center font-mono text-sm font-bold {statusText.cls}"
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
    class="mt-3 rounded-2xl border-2 border-slate-900 bg-amber-300/90 p-3 shadow-inner"
  >
    <div class="grid grid-cols-4 gap-2">
      <div
        class="flex flex-col items-center justify-center rounded-xl border-2 border-slate-900 bg-yellow-400 p-2 text-center shadow"
      >
        <span class="text-[10px] font-bold text-slate-800">投入硬貨</span>
        <span class="text-sm font-black text-slate-950">{coin.label}</span>
        <span class="text-[10px] font-bold text-slate-700">×{betCount}</span>
      </div>

      {#each handButtons as btn (btn.hand)}
        <button
          type="button"
          disabled={!canAfford}
          onclick={() => onPlay(btn.hand)}
          class="flex flex-col items-center justify-center rounded-xl border-2 border-slate-900 py-2 font-black shadow-[0_4px_0_#0f172a] active:translate-y-0.5 active:shadow-none disabled:cursor-not-allowed disabled:opacity-45 transition cursor-pointer {btn.color}"
        >
          <HandIcon hand={btn.hand} sizeClass="h-7 w-7" />
          <span class="mt-1 text-xs">{btn.label}</span>
        </button>
      {/each}
    </div>
    {#if !canAfford}
      <p class="mt-2 text-center text-xs font-bold text-rose-900">
        所持金不足！（必要: {formatYen(totalBet)}）床の1円を拾って稼ごう！
      </p>
    {/if}
  </div>

  <!-- 下部パネル（メダル投入口・でぐち風） -->
  <div
    class="mt-2.5 flex items-center justify-between rounded-xl border-2 border-slate-900 bg-slate-900/90 px-3 py-1.5 text-[11px] text-slate-300"
  >
    <span>累計稼ぎ: <strong class="text-amber-300">{formatYen(machine.totalEarned)}</strong></span>
    <span>プレイ数: <strong class="text-slate-100">{machine.totalPlays.toLocaleString()}</strong></span>
  </div>
</section>
