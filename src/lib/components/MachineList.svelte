<script lang="ts">
  import { Cpu, Flame, Plus } from "lucide-svelte";
  import {
    AUTO_INTERVALS_MS,
    BET_COUNTS,
    COIN_TIERS,
    MAX_MACHINES,
  } from "../game/constants";
  import { formatYen, getMachineBet, isUpgradeUnlocked } from "../game/engine";
  import type { MachineState } from "../game/types";

  interface Props {
    machines: MachineState[];
    selectedMachineId: number;
    cash: number;
    peakCash: number;
    nextMachineCost: number | null;
    onSelect: (id: number) => void;
    onBuyMachine: () => void;
  }

  let {
    machines,
    selectedMachineId,
    cash,
    peakCash,
    nextMachineCost,
    onSelect,
    onBuyMachine,
  }: Props = $props();

  const showBuyMachine = $derived(
    nextMachineCost !== null &&
      (machines.length >= 2 || isUpgradeUnlocked(peakCash, nextMachineCost, 0)),
  );
</script>

<!-- ゲーセンのシマ（設置筐体セレクターラック） -->
<aside
  class="flex flex-col gap-3 border-2 border-zinc-700 bg-gradient-to-b from-zinc-900/95 to-neutral-950/95 p-4 shadow-[0_16px_40px_rgba(0,0,0,0.8)]"
>
  <div class="flex items-center justify-between border-b border-zinc-800 pb-2">
    <h2 class="text-sm font-black tracking-wider text-amber-400">
      シマ稼働台 ({machines.length}/{MAX_MACHINES})
    </h2>
    <span class="bg-black/60 px-2 py-0.5 text-[10px] font-bold text-slate-400">
      個別チューニング
    </span>
  </div>

  <div class="flex flex-col gap-2">
    {#each machines as m (m.id)}
      {@const selected = m.id === selectedMachineId}
      {@const coin = COIN_TIERS[m.coinTier] ?? COIN_TIERS[0]}
      {@const betCount = BET_COUNTS[m.betCountLevel] ?? 1}
      {@const autoMs = AUTO_INTERVALS_MS[m.autoLevel]}
      <button
        type="button"
        onclick={() => onSelect(m.id)}
        class="group relative flex w-full items-center gap-3 p-2.5 text-left transition cursor-pointer {selected
          ? 'border-l-4 border-amber-400 bg-gradient-to-r from-amber-500/25 via-amber-500/10 to-transparent shadow-[0_0_20px_rgba(245,158,11,0.2)]'
          : 'border border-zinc-800 bg-black/50 hover:bg-black/75'}"
      >
        <!-- ミニ筐体シルエットアイコン -->
        <div
          class="flex h-11 w-9 shrink-0 flex-col items-center justify-between border-2 {selected
            ? 'border-yellow-400 bg-gradient-to-b from-rose-600 via-amber-500 to-amber-600'
            : 'border-slate-700 bg-gradient-to-b from-slate-700 to-slate-800'} p-1 shadow"
        >
          <div class="h-3.5 w-full bg-black/85"></div>
          <div class="flex gap-0.5">
            <span class="h-1 w-1 rounded-full bg-rose-400"></span>
            <span class="h-1 w-1 rounded-full bg-sky-400"></span>
            <span class="h-1 w-1 rounded-full bg-emerald-400"></span>
          </div>
        </div>

        <div class="min-w-0 flex-1">
          <div class="flex items-center justify-between">
            <span class="text-sm font-black text-slate-100">{m.name}</span>
            <div class="flex items-center gap-1">
              {#if m.feverRemainingMs > 0}
                <Flame class="h-3.5 w-3.5 text-yellow-400" />
              {/if}
              {#if autoMs !== null}
                <span
                  class="inline-flex items-center gap-0.5 rounded {m.autoSensorSync
                    ? 'bg-cyan-500/25 text-cyan-300'
                    : 'bg-emerald-500/25 text-emerald-300'} px-1.5 py-0.5 text-[10px] font-black"
                >
                  <Cpu class="h-3 w-3" />
                  {m.autoSensorSync ? "AI連動" : "AUTO"}
                </span>
              {:else}
                <span class="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] font-bold text-slate-400">
                  手動
                </span>
              {/if}
            </div>
          </div>

          <div class="mt-0.5 flex items-center justify-between text-[11px] text-slate-400">
            <span>{coin.label}×{betCount} ({formatYen(getMachineBet(m))})</span>
            <span>盤面Lv.{m.rouletteLevel}</span>
          </div>
          <div class="mt-0.5 text-[11px] font-bold text-amber-300/90">
            {formatYen(m.totalEarned)}
          </div>
        </div>
      </button>
    {/each}
  </div>

  {#if showBuyMachine && nextMachineCost !== null}
    <button
      type="button"
      disabled={cash < nextMachineCost}
      onclick={onBuyMachine}
      class="mt-1 flex items-center justify-between bg-gradient-to-r from-fuchsia-700/80 to-purple-800/80 px-3.5 py-3 text-left text-xs font-black text-white shadow-lg hover:from-fuchsia-600 hover:to-purple-700 disabled:cursor-not-allowed disabled:opacity-40 transition cursor-pointer"
    >
      <span class="inline-flex items-center gap-1.5">
        <Plus class="h-4 w-4 shrink-0" />
        {machines.length + 1}号機を増設（1円玉）
      </span>
      <span class="shrink-0 whitespace-nowrap text-yellow-300">{formatYen(nextMachineCost)}</span>
    </button>
  {:else if nextMachineCost === null}
    <div class="mt-1 bg-amber-500/15 px-3 py-2 text-center text-xs font-black text-amber-300">
      全10台フル稼働！
    </div>
  {/if}
</aside>
