<script lang="ts">
  import {
    Bot,
    CircleDollarSign,
    Disc3,
    Eye,
    FastForward,
    Flame,
    Layers,
    Radar,
    Wrench,
  } from "lucide-svelte";
  import {
    AUTO_INTERVALS_MS,
    AUTO_SENSOR_SYNC_COST,
    BET_COUNTS,
    COIN_TIERS,
    LUCKY_AUTO_CATCH_COST,
    ROULETTE_SKIP_COST,
    ROULETTE_TABLES,
    SENSOR_SPECS,
  } from "../game/constants";
  import { formatYen, getUpgradeCost } from "../game/engine";
  import type { MachineState, UpgradeKind } from "../game/types";

  interface Props {
    machine: MachineState;
    cash: number;
    luckyAutoCatchLevel: number;
    onUpgrade: (kind: UpgradeKind) => void;
    onUpgradeAutoSensorSync: () => void;
    onUpgradeRouletteSkip: () => void;
    onUpgradeLuckyAuto: () => void;
  }

  let {
    machine,
    cash,
    luckyAutoCatchLevel,
    onUpgrade,
    onUpgradeAutoSensorSync,
    onUpgradeRouletteSkip,
    onUpgradeLuckyAuto,
  }: Props = $props();

  const coin = $derived(COIN_TIERS[machine.coinTier] ?? COIN_TIERS[0]);
  const nextCoin = $derived(COIN_TIERS[machine.coinTier + 1] ?? null);
  const betCount = $derived(BET_COUNTS[machine.betCountLevel] ?? 1);
  const nextBetCount = $derived(BET_COUNTS[machine.betCountLevel + 1] ?? null);
  const autoMs = $derived(AUTO_INTERVALS_MS[machine.autoLevel] ?? null);
  const nextAutoMs = $derived(AUTO_INTERVALS_MS[machine.autoLevel + 1] ?? null);

  interface UpgradeRow {
    kind: UpgradeKind;
    title: string;
    current: string;
    next: string | null;
    cost: number | null;
    icon: "coin" | "bet" | "roulette" | "auto" | "combo" | "sensor";
  }

  const sensorSpec = $derived(SENSOR_SPECS[machine.sensorLevel] ?? SENSOR_SPECS[0]);
  const nextSensorSpec = $derived(SENSOR_SPECS[machine.sensorLevel + 1] ?? null);

  const rows = $derived<UpgradeRow[]>([
    {
      kind: "coinTier",
      title: "投入硬貨グレード",
      current: coin.label,
      next: nextCoin ? nextCoin.label : null,
      cost: getUpgradeCost(machine, "coinTier"),
      icon: "coin",
    },
    {
      kind: "betCountLevel",
      title: "1回の投入枚数",
      current: `${betCount}枚`,
      next: nextBetCount ? `${nextBetCount}枚` : null,
      cost: getUpgradeCost(machine, "betCountLevel"),
      icon: "bet",
    },
    {
      kind: "rouletteLevel",
      title: "外周ルーレット魔改造",
      current: `Lv.${machine.rouletteLevel} (最大×${Math.max(...ROULETTE_TABLES[machine.rouletteLevel])})`,
      next:
        machine.rouletteLevel + 1 < ROULETTE_TABLES.length
          ? `Lv.${machine.rouletteLevel + 1} (最大×${Math.max(...ROULETTE_TABLES[machine.rouletteLevel + 1])})`
          : null,
      cost: getUpgradeCost(machine, "rouletteLevel"),
      icon: "roulette",
    },
    {
      kind: "autoLevel",
      title: "オート連打アーム",
      current: autoMs ? `${(autoMs / 1000).toFixed(2)}秒/回` : "手動のみ",
      next: nextAutoMs ? `${(nextAutoMs / 1000).toFixed(2)}秒/回` : null,
      cost: getUpgradeCost(machine, "autoLevel"),
      icon: "auto",
    },
    {
      kind: "comboLevel",
      title: "連勝コンボ & FEVER",
      current: `Lv.${machine.comboLevel} (+${machine.comboLevel * 10}%/連勝)`,
      next:
        getUpgradeCost(machine, "comboLevel") !== null
          ? `Lv.${machine.comboLevel + 1} (+${(machine.comboLevel + 1) * 10}%/連勝)`
          : null,
      cost: getUpgradeCost(machine, "comboLevel"),
      icon: "combo",
    },
    {
      kind: "sensorLevel",
      title: "基盤解析センサー（次手予測）",
      current: sensorSpec.label,
      next: nextSensorSpec ? nextSensorSpec.label : null,
      cost: getUpgradeCost(machine, "sensorLevel"),
      icon: "sensor",
    },
  ]);
</script>

<aside
  class="flex flex-col gap-3 rounded-2xl border border-slate-800 bg-slate-900/75 p-3.5"
>
  <div class="flex items-center justify-between border-b border-slate-800 pb-2">
    <h2 class="inline-flex items-center gap-1.5 text-sm font-bold text-amber-300">
      <Wrench class="h-4 w-4" />
      {machine.name} の魔改造
    </h2>
    <span class="text-[11px] text-slate-400">個別強化</span>
  </div>

  <div class="flex flex-col gap-2">
    {#each rows as row (row.kind)}
      {@const affordable = row.cost !== null && cash >= row.cost}
      <div
        class="rounded-xl border border-slate-800 bg-slate-950/70 p-2.5"
      >
        <div class="flex items-center justify-between">
          <span class="inline-flex items-center gap-1.5 text-xs font-bold text-slate-200">
            {#if row.icon === "coin"}
              <CircleDollarSign class="h-4 w-4 text-amber-400" />
            {:else if row.icon === "bet"}
              <Layers class="h-4 w-4 text-sky-400" />
            {:else if row.icon === "roulette"}
              <Disc3 class="h-4 w-4 text-rose-400" />
            {:else if row.icon === "auto"}
              <Bot class="h-4 w-4 text-emerald-400" />
            {:else if row.icon === "sensor"}
              <Radar class="h-4 w-4 text-cyan-400" />
            {:else}
              <Flame class="h-4 w-4 text-orange-400" />
            {/if}
            {row.title}
          </span>
          <span class="text-[11px] text-slate-400">{row.current}</span>
        </div>

        {#if row.cost !== null && row.next !== null}
          <button
            type="button"
            disabled={!affordable}
            onclick={() => onUpgrade(row.kind)}
            class="mt-2 flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-xs font-bold transition cursor-pointer {affordable
              ? 'bg-amber-500 text-slate-950 hover:bg-amber-400'
              : 'bg-slate-800 text-slate-500 cursor-not-allowed'}"
          >
            <span>→ {row.next}</span>
            <span>{formatYen(row.cost)}</span>
          </button>
        {:else}
          <div
            class="mt-2 rounded-lg bg-slate-900 px-2.5 py-1 text-center text-[11px] font-bold text-emerald-400"
          >
            MAX 改造済み
          </div>
        {/if}
      </div>
    {/each}

    <!-- 最終オプション: AIオート連動 -->
    <div class="rounded-xl border border-cyan-500/40 bg-slate-950/80 p-2.5">
      <div class="flex items-center justify-between">
        <span class="inline-flex items-center gap-1.5 text-xs font-bold text-cyan-300">
          <Bot class="h-4 w-4 text-cyan-400" />
          AIオート連動（最終改造）
        </span>
        <span class="text-[11px] text-slate-400">
          {machine.autoSensorSync ? "連動中" : "未搭載"}
        </span>
      </div>
      <p class="mt-1 text-[11px] text-slate-400">
        オート連打がセンサー予測を読んで最適手を自動選択します（要: オートLv1 &amp; センサーLv1）。
      </p>
      {#if machine.autoSensorSync}
        <div
          class="mt-2 rounded-lg bg-cyan-950/60 px-2.5 py-1 text-center text-[11px] font-bold text-cyan-300"
        >
          AI連動稼働中
        </div>
      {:else}
        {@const reqMet = machine.autoLevel >= 1 && machine.sensorLevel >= 1}
        {@const canBuySync = reqMet && cash >= AUTO_SENSOR_SYNC_COST}
        <button
          type="button"
          disabled={!canBuySync}
          onclick={onUpgradeAutoSensorSync}
          class="mt-2 flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-xs font-bold transition cursor-pointer {canBuySync
            ? 'bg-cyan-500 text-slate-950 hover:bg-cyan-400'
            : 'bg-slate-800 text-slate-500 cursor-not-allowed'}"
        >
          <span>{reqMet ? "連動チップ搭載" : "条件未達 (オート+センサー)"}</span>
          <span>{formatYen(AUTO_SENSOR_SYNC_COST)}</span>
        </button>
      {/if}
    </div>

    <!-- ルーレット演出スキップ -->
    <div class="rounded-xl border border-amber-500/30 bg-slate-950/80 p-2.5">
      <div class="flex items-center justify-between">
        <span class="inline-flex items-center gap-1.5 text-xs font-bold text-amber-300">
          <FastForward class="h-4 w-4 text-amber-400" />
          ルーレット演出スキップ
        </span>
        <span class="text-[11px] text-slate-400">
          {machine.rouletteSkip ? "スキップON" : "通常演出"}
        </span>
      </div>
      <p class="mt-1 text-[11px] text-slate-400">
        勝利時のルーレット焦らし回転をカットして即座に配当確定します。
      </p>
      {#if machine.rouletteSkip}
        <div
          class="mt-2 rounded-lg bg-amber-950/60 px-2.5 py-1 text-center text-[11px] font-bold text-amber-300"
        >
          高速処理チップ搭載済み
        </div>
      {:else}
        <button
          type="button"
          disabled={cash < ROULETTE_SKIP_COST}
          onclick={onUpgradeRouletteSkip}
          class="mt-2 flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-xs font-bold transition cursor-pointer {cash >=
          ROULETTE_SKIP_COST
            ? 'bg-amber-500 text-slate-950 hover:bg-amber-400'
            : 'bg-slate-800 text-slate-500 cursor-not-allowed'}"
        >
          <span>演出スキップを搭載</span>
          <span>{formatYen(ROULETTE_SKIP_COST)}</span>
        </button>
      {/if}
    </div>
  </div>

  <!-- 店舗共通の裏改造 -->
  <div class="mt-1 border-t border-slate-800 pt-3">
    <h3 class="mb-2 text-xs font-bold text-fuchsia-300">
      裏カジノ設備（全店舗共通）
    </h3>
    <div class="rounded-xl border border-fuchsia-500/30 bg-slate-950/70 p-2.5">
      <div class="flex items-center justify-between">
        <span class="inline-flex items-center gap-1.5 text-xs font-bold text-slate-200">
          <Eye class="h-4 w-4 text-fuchsia-400" />
          ラッキー自動キャッチ
        </span>
        <span class="text-[11px] text-slate-400">
          {luckyAutoCatchLevel >= 1 ? "稼働中" : "未導入"}
        </span>
      </div>
      <p class="mt-1 text-[11px] text-slate-400">
        出現した「黄金の闇金メダル」を自動で回収する監視ハック装置。
      </p>
      {#if luckyAutoCatchLevel === 0}
        <button
          type="button"
          disabled={cash < LUCKY_AUTO_CATCH_COST}
          onclick={onUpgradeLuckyAuto}
          class="mt-2 flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-xs font-bold transition cursor-pointer {cash >=
          LUCKY_AUTO_CATCH_COST
            ? 'bg-fuchsia-500 text-white hover:bg-fuchsia-400'
            : 'bg-slate-800 text-slate-500 cursor-not-allowed'}"
        >
          <span>導入する</span>
          <span>{formatYen(LUCKY_AUTO_CATCH_COST)}</span>
        </button>
      {:else}
        <div
          class="mt-2 rounded-lg bg-fuchsia-950/60 px-2.5 py-1 text-center text-[11px] font-bold text-fuchsia-300"
        >
          自動化済み（逃さず自動獲得）
        </div>
      {/if}
    </div>
  </div>
</aside>
