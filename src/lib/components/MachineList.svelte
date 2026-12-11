<script lang="ts">
  import { Plus, Cpu, Flame } from "lucide-svelte";
  import {
    AUTO_INTERVALS_MS,
    BET_COUNTS,
    COIN_TIERS,
    MAX_MACHINES,
  } from "../game/constants";
  import { formatYen, getMachineBet } from "../game/engine";
  import type { MachineState } from "../game/types";

  interface Props {
    machines: MachineState[];
    selectedMachineId: number;
    cash: number;
    nextMachineCost: number | null;
    onSelect: (id: number) => void;
    onBuyMachine: () => void;
  }

  let {
    machines,
    selectedMachineId,
    cash,
    nextMachineCost,
    onSelect,
    onBuyMachine,
  }: Props = $props();
</script>

<aside
  class="flex flex-col gap-2.5 rounded-2xl border border-slate-800 bg-slate-900/75 p-3.5"
>
  <div class="flex items-center justify-between">
    <h2 class="text-sm font-bold text-slate-200">
      所有台 ({machines.length} / {MAX_MACHINES})
    </h2>
    <span class="text-[11px] text-slate-400">台ごとに魔改造可能</span>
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
        class="w-full rounded-xl border p-2.5 text-left transition cursor-pointer {selected
          ? 'border-amber-400 bg-amber-500/15 shadow-[0_0_12px_rgba(245,158,11,0.2)]'
          : 'border-slate-800 bg-slate-950/60 hover:border-slate-700'}"
      >
        <div class="flex items-center justify-between">
          <span class="text-sm font-bold text-slate-100">{m.name}</span>
          <div class="flex items-center gap-1">
            {#if m.feverRemainingMs > 0}
              <Flame class="h-3.5 w-3.5 text-yellow-400" />
            {/if}
            {#if autoMs !== null}
              <span
                class="inline-flex items-center gap-0.5 rounded {m.autoSensorSync ? 'bg-cyan-500/20 text-cyan-300' : 'bg-emerald-500/20 text-emerald-300'} px-1.5 py-0.5 text-[10px] font-bold"
              >
                <Cpu class="h-3 w-3" />
                {m.autoSensorSync ? "AI連動" : "AUTO"}
              </span>
            {:else}
              <span
                class="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-400"
              >
                手動
              </span>
            {/if}
          </div>
        </div>
        <div class="mt-1 flex items-center justify-between text-xs text-slate-400">
          <span>{coin.label} × {betCount} ({formatYen(getMachineBet(m))})</span>
          <span>盤面Lv.{m.rouletteLevel}</span>
        </div>
        <div class="mt-1 text-[11px] text-amber-300/90">
          稼ぎ: {formatYen(m.totalEarned)}
        </div>
      </button>
    {/each}
  </div>

  {#if nextMachineCost !== null}
    <button
      type="button"
      disabled={cash < nextMachineCost}
      onclick={onBuyMachine}
      class="mt-1 flex items-center justify-between rounded-xl border border-fuchsia-500/50 bg-fuchsia-500/15 px-3 py-2.5 text-left text-xs font-bold text-fuchsia-200 hover:bg-fuchsia-500/25 disabled:cursor-not-allowed disabled:opacity-40 transition cursor-pointer"
    >
      <span class="inline-flex items-center gap-1.5">
        <Plus class="h-4 w-4 shrink-0" />
        {machines.length + 1}号機を増設（初期状態）
      </span>
      <span class="shrink-0 whitespace-nowrap text-amber-300">{formatYen(nextMachineCost)}</span>
    </button>
  {:else}
    <div
      class="mt-1 rounded-xl border border-slate-800 bg-slate-950/60 px-3 py-2 text-center text-xs font-semibold text-amber-400"
    >
      全10台コンプリート！
    </div>
  {/if}
</aside>
