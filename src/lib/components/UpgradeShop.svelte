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
  import { formatYen, getUpgradeCost, isUpgradeUnlocked } from "../game/engine";
  import type { MachineState, UpgradeKind } from "../game/types";

  interface Props {
    machine: MachineState;
    cash: number;
    peakCash: number;
    luckyAutoCatchLevel: number;
    onUpgrade: (kind: UpgradeKind) => void;
    onUpgradeAutoSensorSync: () => void;
    onUpgradeRouletteSkip: () => void;
    onUpgradeLuckyAuto: () => void;
  }

  let {
    machine,
    cash,
    peakCash,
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
    level: number;
    icon: "coin" | "bet" | "roulette" | "auto" | "combo" | "sensor";
  }

  const sensorSpec = $derived(SENSOR_SPECS[machine.sensorLevel] ?? SENSOR_SPECS[0]);
  const nextSensorSpec = $derived(SENSOR_SPECS[machine.sensorLevel + 1] ?? null);

  const rows = $derived<UpgradeRow[]>([
    {
      kind: "coinTier",
      title: "投入硬貨",
      current: coin.label,
      next: nextCoin ? nextCoin.label : null,
      cost: getUpgradeCost(machine, "coinTier"),
      level: machine.coinTier,
      icon: "coin",
    },
    {
      kind: "betCountLevel",
      title: "投入枚数",
      current: `${betCount}枚`,
      next: nextBetCount ? `${nextBetCount}枚` : null,
      cost: getUpgradeCost(machine, "betCountLevel"),
      level: machine.betCountLevel,
      icon: "bet",
    },
    {
      kind: "rouletteLevel",
      title: "ルーレット盤面",
      current: `Lv.${machine.rouletteLevel} (最大×${Math.max(...ROULETTE_TABLES[machine.rouletteLevel])})`,
      next:
        machine.rouletteLevel + 1 < ROULETTE_TABLES.length
          ? `Lv.${machine.rouletteLevel + 1} (最大×${Math.max(...ROULETTE_TABLES[machine.rouletteLevel + 1])})`
          : null,
      cost: getUpgradeCost(machine, "rouletteLevel"),
      level: machine.rouletteLevel,
      icon: "roulette",
    },
    {
      kind: "autoLevel",
      title: "オート連打アーム",
      current: autoMs ? `${(autoMs / 1000).toFixed(2)}秒/回` : "手動のみ",
      next: nextAutoMs ? `${(nextAutoMs / 1000).toFixed(2)}秒/回` : null,
      cost: getUpgradeCost(machine, "autoLevel"),
      level: machine.autoLevel,
      icon: "auto",
    },
    {
      kind: "comboLevel",
      title: "連勝コンボ & FEVER",
      current: `Lv.${machine.comboLevel} (+${machine.comboLevel * 5}%/連)`,
      next:
        getUpgradeCost(machine, "comboLevel") !== null
          ? `Lv.${machine.comboLevel + 1} (+${(machine.comboLevel + 1) * 5}%/連)`
          : null,
      cost: getUpgradeCost(machine, "comboLevel"),
      level: machine.comboLevel,
      icon: "combo",
    },
    {
      kind: "sensorLevel",
      title: "基盤解析センサー",
      current: sensorSpec.label,
      next: nextSensorSpec ? nextSensorSpec.label : null,
      cost: getUpgradeCost(machine, "sensorLevel"),
      level: machine.sensorLevel,
      icon: "sensor",
    },
  ]);

  const visibleRows = $derived(
    rows.filter((r) => isUpgradeUnlocked(peakCash, r.cost, r.level)),
  );
  const showAutoSync = $derived(
    machine.autoSensorSync || isUpgradeUnlocked(peakCash, AUTO_SENSOR_SYNC_COST, 0),
  );
  const showRouletteSkip = $derived(
    machine.rouletteSkip || isUpgradeUnlocked(peakCash, ROULETTE_SKIP_COST, 0),
  );
  const showLuckyAuto = $derived(
    luckyAutoCatchLevel >= 1 || isUpgradeUnlocked(peakCash, LUCKY_AUTO_CATCH_COST, 0),
  );
</script>

<!-- 裏メカニックの魔改造基板ボード -->
<aside
  class="flex flex-col gap-3 border-2 border-zinc-700 bg-gradient-to-b from-zinc-900/95 to-neutral-950/95 p-4 shadow-[0_16px_40px_rgba(0,0,0,0.8)]"
>
  <div class="flex items-center justify-between border-b border-zinc-800 pb-2">
    <h2 class="inline-flex items-center gap-1.5 text-sm font-black tracking-wider text-amber-400">
      <Wrench class="h-4 w-4" />
      {machine.name} 魔改造ボード
    </h2>
    <span class="bg-black/60 px-2 py-0.5 text-[10px] font-bold text-slate-400">
      個別パーツ
    </span>
  </div>

  <div class="flex flex-col gap-2">
    {#each visibleRows as row (row.kind)}
      {@const affordable = row.cost !== null && cash >= row.cost}
      <div class="border border-zinc-800 bg-black/55 p-2.5 shadow-inner">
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
          <span class="text-[11px] font-bold text-slate-400">{row.current}</span>
        </div>

        {#if row.cost !== null && row.next !== null}
          <button
            type="button"
            disabled={!affordable}
            onclick={() => onUpgrade(row.kind)}
            class="mt-1.5 flex w-full items-center justify-between px-2.5 py-1.5 text-xs font-black transition cursor-pointer {affordable
              ? 'bg-gradient-to-r from-amber-400 to-yellow-500 text-slate-950 shadow-[0_3px_0_#92400e] hover:brightness-110 active:translate-y-0.5 active:shadow-none'
              : 'bg-slate-800/80 text-slate-500 cursor-not-allowed'}"
          >
            <span>→ {row.next}</span>
            <span class="shrink-0 whitespace-nowrap">{formatYen(row.cost)}</span>
          </button>
        {:else}
          <div class="mt-1.5 bg-emerald-950/60 px-2.5 py-1 text-center text-[11px] font-black text-emerald-400">
            MAX 改造済み
          </div>
        {/if}
      </div>
    {/each}

    <!-- AIオート連動 -->
    {#if showAutoSync}
      <div class="border border-cyan-800/60 bg-cyan-950/35 p-2.5 shadow-inner">
        <div class="flex items-center justify-between">
          <span class="inline-flex items-center gap-1.5 text-xs font-black text-cyan-300">
            <Bot class="h-4 w-4 text-cyan-400" />
            AIオート連動（最終改造）
          </span>
          <span class="text-[11px] text-slate-400">
            {machine.autoSensorSync ? "連動中" : "未搭載"}
          </span>
        </div>
        {#if machine.autoSensorSync}
          <div class="mt-1.5 bg-cyan-900/50 px-2.5 py-1 text-center text-[11px] font-black text-cyan-200">
            AI連動稼働中
          </div>
        {:else}
          {@const reqMet = machine.autoLevel >= 1 && machine.sensorLevel >= 1}
          {@const canBuySync = reqMet && cash >= AUTO_SENSOR_SYNC_COST}
          <button
            type="button"
            disabled={!canBuySync}
            onclick={onUpgradeAutoSensorSync}
            class="mt-1.5 flex w-full items-center justify-between px-2.5 py-1.5 text-xs font-black transition cursor-pointer {canBuySync
              ? 'bg-gradient-to-r from-cyan-400 to-sky-500 text-slate-950 shadow-[0_3px_0_#155e75]'
              : 'bg-slate-800/80 text-slate-500 cursor-not-allowed'}"
          >
            <span>{reqMet ? "センサー連動チップ" : "要: オート+センサー"}</span>
            <span class="shrink-0 whitespace-nowrap">{formatYen(AUTO_SENSOR_SYNC_COST)}</span>
          </button>
        {/if}
      </div>
    {/if}

    <!-- ルーレット演出スキップ -->
    {#if showRouletteSkip}
      <div class="border border-amber-800/50 bg-amber-950/25 p-2.5 shadow-inner">
        <div class="flex items-center justify-between">
          <span class="inline-flex items-center gap-1.5 text-xs font-black text-amber-300">
            <FastForward class="h-4 w-4 text-amber-400" />
            ルーレットスキップ
          </span>
          <span class="text-[11px] text-slate-400">
            {machine.rouletteSkip ? "高速ON" : "通常演出"}
          </span>
        </div>
        {#if machine.rouletteSkip}
          <div class="mt-1.5 bg-amber-900/40 px-2.5 py-1 text-center text-[11px] font-black text-amber-200">
            高速処理チップ搭載
          </div>
        {:else}
          <button
            type="button"
            disabled={cash < ROULETTE_SKIP_COST}
            onclick={onUpgradeRouletteSkip}
            class="mt-1.5 flex w-full items-center justify-between px-2.5 py-1.5 text-xs font-black transition cursor-pointer {cash >=
            ROULETTE_SKIP_COST
              ? 'bg-gradient-to-r from-amber-400 to-orange-500 text-slate-950 shadow-[0_3px_0_#9a3412]'
              : 'bg-slate-800/80 text-slate-500 cursor-not-allowed'}"
          >
            <span>演出カットを搭載</span>
            <span class="shrink-0 whitespace-nowrap">{formatYen(ROULETTE_SKIP_COST)}</span>
          </button>
        {/if}
      </div>
    {/if}
  </div>

  <!-- 店舗共通の裏改造 -->
  {#if showLuckyAuto}
    <div class="mt-1 border border-fuchsia-800/50 bg-fuchsia-950/30 p-2.5 shadow-inner">
      <div class="flex items-center justify-between">
        <span class="inline-flex items-center gap-1.5 text-xs font-black text-fuchsia-300">
          <Eye class="h-4 w-4 text-fuchsia-400" />
          ラッキー自動キャッチ（全店）
        </span>
        <span class="text-[11px] text-slate-400">
          {luckyAutoCatchLevel >= 1 ? "稼働中" : "未導入"}
        </span>
      </div>
      {#if luckyAutoCatchLevel === 0}
        <button
          type="button"
          disabled={cash < LUCKY_AUTO_CATCH_COST}
          onclick={onUpgradeLuckyAuto}
          class="mt-1.5 flex w-full items-center justify-between px-2.5 py-1.5 text-xs font-black transition cursor-pointer {cash >=
          LUCKY_AUTO_CATCH_COST
            ? 'bg-gradient-to-r from-fuchsia-500 to-purple-600 text-white shadow-[0_3px_0_#701a75]'
            : 'bg-slate-800/80 text-slate-500 cursor-not-allowed'}"
        >
          <span>監視ハック導入</span>
          <span class="shrink-0 whitespace-nowrap">{formatYen(LUCKY_AUTO_CATCH_COST)}</span>
        </button>
      {:else}
        <div class="mt-1.5 bg-fuchsia-900/40 px-2.5 py-1 text-center text-[11px] font-black text-fuchsia-200">
          黄金メダル自動回収中
        </div>
      {/if}
    </div>
  {/if}
</aside>
