<script lang="ts">
  import { onMount } from "svelte";
  import {
    AlertTriangle,
    Award,
    Building2,
    Coins,
    HandCoins,
    RotateCcw,
    Volume2,
    VolumeX,
  } from "lucide-svelte";
  import JankenCabinet from "./lib/components/JankenCabinet.svelte";
  import MachineList from "./lib/components/MachineList.svelte";
  import UpgradeShop from "./lib/components/UpgradeShop.svelte";
  import { retroAudio } from "./lib/game/audio";
  import {
    claimLuckyEvent,
    createInitialGameState,
    formatYen,
    getCurrentCollectionRule,
    getNextMachineCost,
    isGameCleared,
    pickUpYen,
    playMachine,
    purchaseNewMachine,
    tickGame,
    upgradeAutoSensorSync,
    upgradeLuckyAutoCatch,
    upgradeMachine,
    upgradeRouletteSkip,
  } from "./lib/game/engine";
  import { clearGameState, loadGameState, saveGameState } from "./lib/game/storage";
  import type {
    CollectionEvent,
    GameState,
    Hand,
    LuckyClaimResult,
    UpgradeKind,
  } from "./lib/game/types";

  const baseUrl = import.meta.env.BASE_URL || "/";

  let game = $state<GameState>(loadGameState());
  let toastMessage = $state<{
    title: string;
    detail: string;
    tone: "danger" | "lucky" | "info";
  } | null>(null);
  let toastTimer: ReturnType<typeof setTimeout> | null = null;

  // ルーレット焦らし回転演出ステート
  let isSpinning = $state(false);
  let spinIndex = $state<number | null>(null);
  let spinTimer: ReturnType<typeof setTimeout> | null = null;
  let floatingPop = $state<{
    id: number;
    text: string;
    tone: "win" | "lose" | "draw";
  } | null>(null);

  let storyDialogEl: HTMLDialogElement | undefined;
  let debtClearedDialogEl: HTMLDialogElement | undefined;
  let endingDialogEl: HTMLDialogElement | undefined;

  const selectedMachine = $derived(
    game.machines.find((m) => m.id === game.selectedMachineId) ?? game.machines[0],
  );
  const collectionRule = $derived(getCurrentCollectionRule(game));
  const nextMachineCost = $derived(getNextMachineCost(game));

  const collectionProgress = $derived(
    collectionRule
      ? Math.min(100, (game.cash / collectionRule.threshold) * 100)
      : 0,
  );
  const debtProgress = $derived(
    ((game.initialDebt - game.debt) / game.initialDebt) * 100,
  );
  const yakuzaProgress = $derived(
    ((game.initialYakuzaFunds - game.yakuzaFunds) / game.initialYakuzaFunds) * 100,
  );

  function triggerPop(text: string, tone: "win" | "lose" | "draw") {
    floatingPop = { id: Date.now() + Math.random(), text, tone };
  }

  function showToast(
    title: string,
    detail: string,
    tone: "danger" | "lucky" | "info" = "info",
  ) {
    toastMessage = { title, detail, tone };
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toastMessage = null;
    }, 4500);
  }

  function handleCollections(collections: CollectionEvent[]) {
    if (collections.length === 0) return;
    const last = collections[collections.length - 1];
    const total = collections.reduce((s, c) => s + c.amount, 0);
    retroAudio.playCollection();
    showToast(
      `闇金が取り立てに来た！ -${formatYen(total)}`,
      last.debtCleared
        ? "借金1,000万円を完済した！あとは闇金の100億円をむしり取れ！"
        : `残り借金: ${formatYen(last.remainingDebt)}（次のライン: ${last.nextThreshold ? formatYen(last.nextThreshold) : "-"}）`,
      "danger",
    );
    if (last.debtCleared && !game.debtClearedSeen) {
      game.debtClearedSeen = true;
      debtClearedDialogEl?.showModal();
    }
  }

  function handleLuckyClaims(claims: LuckyClaimResult[]) {
    if (claims.length === 0) return;
    retroAudio.playLucky();
    for (const c of claims) {
      const prefix = c.autoCollected ? "[自動回収] " : "";
      if (c.kind === "jackpot_cash") {
        showToast(
          `${prefix}黄金の闇金メダル獲得！`,
          `闇金から ${formatYen(c.cashGained)} を強奪した！`,
          "lucky",
        );
      } else {
        showToast(
          `${prefix}黄金の闇金メダル獲得！`,
          "全筐体が一斉に MAX FEVER 突入！",
          "lucky",
        );
      }
    }
  }

  function checkEnding() {
    if (isGameCleared(game) && !game.endingSeen) {
      game.endingSeen = true;
      retroAudio.playLucky();
      endingDialogEl?.showModal();
    }
  }

  function handlePickUp() {
    retroAudio.playPickUp();
    const ev = pickUpYen(game, 1);
    if (ev) handleCollections([ev]);
    saveGameState(game);
  }

  function startRouletteSpin(
    targetIndex: number,
    payout: number,
    multiplier: number,
    collection: CollectionEvent | null,
  ) {
    if (spinTimer) clearTimeout(spinTimer);
    isSpinning = true;
    // 2周前後(12〜19ステップ)回ってtargetIndexにピタッと止まるように計算
    const baseSteps = 12 + ((targetIndex - (spinIndex ?? 0) + 8) % 8);
    const totalSteps = baseSteps;
    let step = 0;
    let current = ((targetIndex - totalSteps) % 8 + 8) % 8;

    function tickStep() {
      current = (current + 1) % 8;
      spinIndex = current;
      step += 1;

      if (step >= totalSteps) {
        isSpinning = false;
        spinIndex = null;
        retroAudio.playRouletteStop();
        retroAudio.playWin(multiplier >= 10);
        triggerPop(`+${formatYen(payout)} (×${multiplier})`, "win");
        if (collection) handleCollections([collection]);
        checkEnding();
        saveGameState(game);
        return;
      }

      retroAudio.playRouletteTick();
      // 後半になるほど徐々に減速して焦らす
      const progress = step / totalSteps;
      const delay = Math.round(45 + progress * progress * 210);
      spinTimer = setTimeout(tickStep, delay);
    }

    tickStep();
  }

  function handlePlay(hand: Hand) {
    if (isSpinning) return;
    retroAudio.playButton();
    const { result, collection } = playMachine(game, selectedMachine.id, hand);
    if (!result) return;

    if (result.outcome === "win") {
      if (!selectedMachine.rouletteSkip) {
        startRouletteSpin(
          result.rouletteIndex,
          result.payout,
          result.rouletteMultiplier,
          collection,
        );
        return;
      }
      retroAudio.playWin(result.rouletteMultiplier >= 10);
      triggerPop(`+${formatYen(result.payout)} (×${result.rouletteMultiplier})`, "win");
    } else if (result.outcome === "draw") {
      retroAudio.playDraw();
      triggerPop("アイコ！（返還）", "draw");
    } else {
      retroAudio.playLose();
      triggerPop(`ズコッ -${formatYen(result.bet)}`, "lose");
    }

    if (collection) handleCollections([collection]);
    checkEnding();
    saveGameState(game);
  }

  function handleUpgrade(kind: UpgradeKind) {
    if (upgradeMachine(game, selectedMachine.id, kind)) {
      retroAudio.playUpgrade();
      saveGameState(game);
    }
  }

  function handleUpgradeAutoSensorSync() {
    if (upgradeAutoSensorSync(game, selectedMachine.id)) {
      retroAudio.playUpgrade();
      showToast(
        `${selectedMachine.name} AIオート連動 完了！`,
        "オート連打がセンサーの予測を使って最適手を選びます。",
        "lucky",
      );
      saveGameState(game);
    }
  }

  function handleUpgradeRouletteSkip() {
    if (upgradeRouletteSkip(game, selectedMachine.id)) {
      retroAudio.playUpgrade();
      showToast(
        `${selectedMachine.name} ルーレットスキップ搭載！`,
        "勝利時の焦らし演出をスキップして高速周回できます。",
        "info",
      );
      saveGameState(game);
    }
  }

  function handleUpgradeLuckyAuto() {
    if (upgradeLuckyAutoCatch(game)) {
      retroAudio.playUpgrade();
      showToast(
        "監視ハック装置 導入完了！",
        "今後出現する黄金の闇金メダルを自動で回収します。",
        "lucky",
      );
      saveGameState(game);
    }
  }

  function handleBuyMachine() {
    const added = purchaseNewMachine(game);
    if (added) {
      retroAudio.playUpgrade();
      showToast(
        `${added.name} を増設！`,
        "初期状態（1円玉）から魔改造して育てよう！",
        "info",
      );
      saveGameState(game);
    }
  }

  function handleClaimLucky() {
    const res = claimLuckyEvent(game, false);
    if (res) {
      handleLuckyClaims([res]);
      if (res.collection) handleCollections([res.collection]);
      checkEnding();
      saveGameState(game);
    }
  }

  function handleResetGame() {
    if (!confirm("セーブデータを初期化して最初からやり直しますか？")) return;
    if (spinTimer) clearTimeout(spinTimer);
    isSpinning = false;
    spinIndex = null;
    clearGameState();
    game = createInitialGameState();
    storyDialogEl?.showModal();
  }

  function toggleMute() {
    game.muted = !game.muted;
    retroAudio.muted = game.muted;
    saveGameState(game);
  }

  function formatDuration(ms: number): string {
    const totalSec = Math.floor(ms / 1000);
    const h = Math.floor(totalSec / 3600);
    const m = Math.floor((totalSec % 3600) / 60);
    const s = totalSec % 60;
    if (h > 0) {
      return `${h}時間${String(m).padStart(2, "0")}分${String(s).padStart(2, "0")}秒`;
    }
    return `${String(m).padStart(2, "0")}分${String(s).padStart(2, "0")}秒`;
  }

  function enableDialogLightDismiss(dialog: HTMLDialogElement | undefined) {
    if (!dialog || "closedBy" in HTMLDialogElement.prototype) return;
    dialog.addEventListener("click", (event) => {
      if (event.target !== dialog) return;
      const rect = dialog.getBoundingClientRect();
      const inside =
        rect.top <= event.clientY &&
        event.clientY <= rect.top + rect.height &&
        rect.left <= event.clientX &&
        event.clientX <= rect.left + rect.width;
      if (!inside) dialog.close();
    });
  }

  onMount(() => {
    retroAudio.muted = game.muted;
    enableDialogLightDismiss(storyDialogEl);
    enableDialogLightDismiss(debtClearedDialogEl);
    enableDialogLightDismiss(endingDialogEl);

    if (!game.storySeen) {
      storyDialogEl?.showModal();
    }

    let lastTime = performance.now();
    const intervalId = setInterval(() => {
      const now = performance.now();
      const delta = Math.min(now - lastTime, 1000);
      lastTime = now;

      const { collections, luckyClaims } = tickGame(game, delta);
      if (luckyClaims.length > 0) handleLuckyClaims(luckyClaims);
      if (collections.length > 0) handleCollections(collections);
      checkEnding();
    }, 100);

    const saveId = setInterval(() => {
      saveGameState(game);
    }, 3000);

    return () => {
      clearInterval(intervalId);
      clearInterval(saveId);
      if (spinTimer) clearTimeout(spinTimer);
      saveGameState(game);
    };
  });
</script>

<div class="relative min-h-screen overflow-x-hidden bg-slate-950 text-slate-100">
  <!-- 裏ゲーセン背景ビジュアル -->
  <div
    aria-hidden="true"
    class="pointer-events-none fixed inset-0 z-0 bg-cover bg-center opacity-25"
    style="background-image: url('{baseUrl}images/casino-bg.webp');"
  ></div>
  <div
    aria-hidden="true"
    class="pointer-events-none fixed inset-0 z-0 bg-gradient-to-b from-slate-950/80 via-slate-950/65 to-slate-950/95"
  ></div>

  <!-- 上部ステータスバー（電光掲示板風） -->
  <header class="relative z-10 bg-gradient-to-b from-black/95 to-zinc-950/85 px-6 py-3 shadow-[0_8px_30px_rgba(0,0,0,0.8)] backdrop-blur-md">
    <div class="mx-auto flex w-full flex-wrap items-center justify-between gap-4">
      <div>
        <div class="flex items-center gap-2.5">
          <h1 class="text-xl font-black tracking-wider text-yellow-400 drop-shadow-[0_2px_0_#450a0a]">
            ジャンケンマン 闇金逆襲エディション
          </h1>
          <span class="rounded bg-black/70 px-2.5 py-0.5 font-mono text-xs font-bold text-amber-300 shadow-inner">
            {formatDuration(game.elapsedMs)}
          </span>
        </div>
      </div>

      <!-- 借金 & 闇金資金ゲージ -->
      <div class="flex flex-1 flex-wrap items-center justify-end gap-5">
        <div class="min-w-52 flex-1 max-w-xs">
          <div class="flex justify-between text-xs font-black">
            <span class="text-rose-400">借金残高</span>
            <span class="font-mono">{game.debt === 0 ? "完済！" : formatYen(game.debt)}</span>
          </div>
          <div class="mt-1 h-2.5 w-full overflow-hidden rounded-full bg-black/80 shadow-inner">
            <div
              class="h-full bg-gradient-to-r from-rose-500 to-emerald-400 transition-all"
              style="width: {debtProgress}%"
            ></div>
          </div>
        </div>

        <div class="flex min-w-64 flex-1 max-w-sm items-center gap-3">
          <img
            src="{baseUrl}images/yakuza-boss.webp"
            alt="闇金オーナー"
            class="h-11 w-11 shrink-0 rounded-full object-cover ring-2 ring-fuchsia-500 shadow-[0_0_15px_rgba(217,70,239,0.55)]"
          />
          <div class="flex-1">
            <div class="flex justify-between text-xs font-black">
              <span class="inline-flex items-center gap-1 text-fuchsia-400">
                <Building2 class="h-3.5 w-3.5" />
                闇金の総資金
              </span>
              <span class="font-mono">{game.yakuzaFunds === 0 ? "廃業！" : formatYen(game.yakuzaFunds)}</span>
            </div>
            <div class="mt-1 h-2.5 w-full overflow-hidden rounded-full bg-black/80 shadow-inner">
              <div
                class="h-full bg-gradient-to-r from-fuchsia-500 to-amber-400 transition-all"
                style="width: {100 - yakuzaProgress}%"
              ></div>
            </div>
          </div>
        </div>

        <div class="flex items-center gap-2">
          <button
            type="button"
            onclick={toggleMute}
            aria-label={game.muted ? "音声をオンにする" : "音声をミュートする"}
            class="rounded-lg bg-zinc-800/90 p-2 text-slate-300 shadow hover:bg-zinc-700 cursor-pointer"
          >
            {#if game.muted}
              <VolumeX class="h-4 w-4" />
            {:else}
              <Volume2 class="h-4 w-4" />
            {/if}
          </button>
          <button
            type="button"
            onclick={handleResetGame}
            aria-label="最初からやり直す"
            class="rounded-lg bg-zinc-800/90 p-2 text-slate-300 shadow hover:bg-zinc-700 cursor-pointer"
          >
            <RotateCcw class="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  </header>

  <!-- メイン3カラム（PC画面全体を大きく使用） -->
  <main
    class="relative z-10 grid w-full grid-cols-1 items-start gap-5 px-6 py-4 lg:grid-cols-[290px_minmax(520px,1fr)_370px]"
  >
    <!-- 左: 所有台リスト -->
    <MachineList
      machines={game.machines}
      selectedMachineId={selectedMachine.id}
      cash={game.cash}
      peakCash={game.peakCash}
      {nextMachineCost}
      onSelect={(id) => (game.selectedMachineId = id)}
      onBuyMachine={handleBuyMachine}
    />

    <!-- 中央: 所持金カウンター + メイン筐体 -->
    <div class="flex flex-col items-center gap-3">
      <div
        class="grid w-full max-w-[580px] grid-cols-1 gap-3 border-2 border-zinc-700 bg-gradient-to-r from-zinc-900/95 to-neutral-950/95 px-5 py-3 shadow-[0_12px_30px_rgba(0,0,0,0.75)] sm:grid-cols-[1fr_auto]"
      >
        <div>
          <div class="flex items-baseline gap-2.5">
            <span class="text-xs font-bold text-slate-400">手持ち現金</span>
            <span class="font-mono text-2xl font-black tracking-tight text-amber-300">
              {formatYen(game.cash)}
            </span>
          </div>

          {#if collectionRule}
            <div class="mt-1.5">
              <div class="flex items-center justify-between text-[11px]">
                <span class="inline-flex items-center gap-1 font-bold {collectionProgress >= 80 ? 'text-rose-400' : 'text-slate-400'}">
                  <AlertTriangle class="h-3.5 w-3.5" />
                  取り立てライン ({formatYen(collectionRule.threshold)} → -{formatYen(collectionRule.collect)})
                </span>
                <span class="font-mono text-slate-300">{collectionProgress.toFixed(0)}%</span>
              </div>
              <div class="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-black/80">
                <div
                  class="h-full transition-all {collectionProgress >= 80
                    ? 'bg-rose-500'
                    : 'bg-amber-500'}"
                  style="width: {collectionProgress}%"
                ></div>
              </div>
            </div>
          {:else}
            <p class="mt-1.5 text-xs font-black text-emerald-400">
              借金完済！100億円を根こそぎ奪い尽くせ！
            </p>
          {/if}
        </div>

        <button
          type="button"
          onclick={handlePickUp}
          class="flex items-center justify-center gap-2 bg-gradient-to-b from-slate-200 to-slate-400 px-4 py-2.5 text-sm font-black text-slate-900 shadow-[0_4px_0_#475569] hover:brightness-105 active:translate-y-0.5 active:shadow-none transition cursor-pointer"
        >
          <HandCoins class="h-5 w-5 text-slate-800" />
          床の1円を拾う
        </button>
      </div>

      <JankenCabinet
        machine={selectedMachine}
        cash={game.cash}
        {isSpinning}
        {spinIndex}
        {floatingPop}
        onPlay={handlePlay}
      />
    </div>

    <!-- 右: 選択中の台の魔改造ショップ -->
    <UpgradeShop
      machine={selectedMachine}
      cash={game.cash}
      peakCash={game.peakCash}
      luckyAutoCatchLevel={game.luckyAutoCatchLevel}
      onUpgrade={handleUpgrade}
      onUpgradeAutoSensorSync={handleUpgradeAutoSensorSync}
      onUpgradeRouletteSkip={handleUpgradeRouletteSkip}
      onUpgradeLuckyAuto={handleUpgradeLuckyAuto}
    />
  </main>

  <!-- ラッキーイベント（黄金の闇金メダル） -->
  {#if game.luckyEvent}
    <button
      type="button"
      onclick={handleClaimLucky}
      style="left: {game.luckyEvent.xPercent}%; top: {game.luckyEvent.yPercent}%;"
      class="fixed z-40 -translate-x-1/2 -translate-y-1/2 flex flex-col items-center gap-1 rounded-2xl border-2 border-yellow-300 bg-slate-950/90 px-3 py-2 text-yellow-200 shadow-[0_0_30px_rgba(250,204,21,0.9)] hover:scale-110 active:scale-95 transition-transform cursor-pointer"
    >
      <img
        src="{baseUrl}images/golden-medal.webp"
        alt="黄金の闇金メダル"
        class="h-12 w-12 rounded-full object-cover"
      />
      <span class="text-xs font-black whitespace-nowrap text-yellow-300">黄金の闇金メダル！</span>
      <span class="rounded bg-yellow-400/20 px-1.5 py-0.5 font-mono text-[10px] font-bold text-yellow-200">
        あと {(game.luckyEvent.remainingMs / 1000).toFixed(1)}s
      </span>
    </button>
  {/if}

  <!-- トースト通知 -->
  {#if toastMessage}
    <div
      class="fixed bottom-4 right-4 z-50 flex max-w-sm items-center gap-3 rounded-xl border px-4 py-3 shadow-2xl {toastMessage.tone ===
      'danger'
        ? 'border-rose-500 bg-rose-950/95 text-rose-100'
        : toastMessage.tone === 'lucky'
          ? 'border-yellow-400 bg-amber-950/95 text-yellow-100'
          : 'border-sky-500 bg-slate-900/95 text-slate-100'}"
    >
      {#if toastMessage.tone === "danger"}
        <img
          src="{baseUrl}images/yakuza-boss.webp"
          alt="取り立て"
          class="h-11 w-11 shrink-0 rounded-full border-2 border-rose-400 object-cover"
        />
      {:else if toastMessage.tone === "lucky"}
        <img
          src="{baseUrl}images/golden-medal.webp"
          alt="黄金メダル"
          class="h-10 w-10 shrink-0 rounded-full border border-yellow-300 object-cover"
        />
      {/if}
      <div>
        <div class="text-sm font-black">{toastMessage.title}</div>
        <div class="mt-0.5 text-xs opacity-90">{toastMessage.detail}</div>
      </div>
    </div>
  {/if}

  <!-- ストーリー導入ダイアログ -->
  <dialog
    bind:this={storyDialogEl}
    closedby="any"
    aria-labelledby="story-title"
    onclose={() => {
      game.storySeen = true;
      saveGameState(game);
    }}
    class="m-auto max-w-lg rounded-2xl border border-amber-500/40 bg-slate-900 p-6 text-slate-100 shadow-2xl backdrop:bg-black/75 backdrop:backdrop-blur-xs"
  >
    <div class="flex items-center gap-4">
      <img
        src="{baseUrl}images/yakuza-boss.webp"
        alt="闇金オーナー"
        class="h-16 w-16 shrink-0 rounded-2xl border-2 border-fuchsia-500 object-cover shadow-lg"
      />
      <div>
        <h2 id="story-title" class="flex items-center gap-2 text-xl font-black text-amber-400">
          <Coins class="h-5 w-5" />
          闇金逆襲ストーリー
        </h2>
        <p class="text-xs text-slate-400">「返せるもんなら返してみな！」</p>
      </div>
    </div>
    <div class="mt-4 space-y-2.5 text-sm leading-relaxed text-slate-300">
      <p>
        悪質な罠にはめられ、あなたは <strong>1,000万円</strong> の借金を背負わされた。
      </p>
      <p>
        闇金業者が裏で経営する違法カジノの隅に置かれた、ボロい
        <strong>「ジャンケンマン」</strong>（1円玉専用）。
      </p>
      <ul class="list-disc space-y-1 pl-5 text-xs text-slate-300">
        <li>金が尽きたら <strong>床の1円を拾って</strong> 食いつなげ。</li>
        <li>
          手持ちが <strong>取り立てライン（最初は10万円）</strong> を超えると即座に強制徴収されるぞ！うまく魔改造に逃がせ。
        </li>
        <li>
          最大 <strong>10台</strong> まで台を増やして500円玉仕様へ魔改造し、闇金の総資金
          <strong>100億円</strong> をすべてむしり取って廃業させろ！
        </li>
      </ul>
    </div>
    <form method="dialog" class="mt-5 flex justify-end">
      <button
        type="submit"
        class="rounded-xl bg-amber-500 px-5 py-2.5 text-sm font-black text-slate-950 hover:bg-amber-400 cursor-pointer"
      >
        反撃開始！
      </button>
    </form>
  </dialog>

  <!-- 借金完済ダイアログ -->
  <dialog
    bind:this={debtClearedDialogEl}
    closedby="any"
    aria-labelledby="debt-cleared-title"
    class="m-auto max-w-md rounded-2xl border border-emerald-400/50 bg-slate-900 p-6 text-slate-100 shadow-2xl backdrop:bg-black/75"
  >
    <h2 id="debt-cleared-title" class="text-xl font-black text-emerald-400">
      借金 1,000万円 完済！！
    </h2>
    <p class="mt-3 text-sm text-slate-300">
      ついに借金をすべて返し終えた！もう闇金の取り立てに怯える必要はない。
      あとは闇金会社の総資金（残り {formatYen(game.yakuzaFunds)}）を根こそぎむしり取って廃業に追い込むだけだ！
    </p>
    <form method="dialog" class="mt-5 flex justify-end">
      <button
        type="submit"
        class="rounded-xl bg-emerald-500 px-5 py-2.5 text-sm font-black text-slate-950 hover:bg-emerald-400 cursor-pointer"
      >
        100億円を奪い尽くす！
      </button>
    </form>
  </dialog>

  <!-- エンディングダイアログ -->
  <dialog
    bind:this={endingDialogEl}
    closedby="any"
    aria-labelledby="ending-title"
    class="m-auto max-w-lg rounded-2xl border border-yellow-400 bg-slate-900 p-6 text-slate-100 shadow-2xl backdrop:bg-black/80"
  >
    <div class="flex items-center gap-4">
      <img
        src="{baseUrl}images/yakuza-boss.webp"
        alt="破産した闇金オーナー"
        class="h-16 w-16 shrink-0 rounded-2xl border-2 border-slate-600 object-cover grayscale"
      />
      <h2 id="ending-title" class="flex items-center gap-2 text-2xl font-black text-yellow-300">
        <Award class="h-7 w-7" />
        完全勝利！闇金会社 廃業！！
      </h2>
    </div>
    <p class="mt-3 text-sm text-slate-200">
      借金1,000万円を完済したうえ、闇金会社の総資金100億円をすべてむしり取り、見事廃業に追い込んだ！
    </p>
    <div class="mt-4 space-y-1.5 rounded-xl bg-slate-950 p-4 text-xs text-slate-300">
      <div>クリアタイム: <strong class="text-amber-300">{formatDuration(game.elapsedMs)}</strong></div>
      <div>稼働筐体数: <strong class="text-amber-300">{game.machines.length}台</strong></div>
      <div>床から拾った1円: <strong class="text-amber-300">{game.totalPickedUpYen.toLocaleString()}枚</strong></div>
      <div>受けた取り立て回数: <strong class="text-amber-300">{game.collectionCount}回</strong></div>
      <div>獲得した黄金メダル: <strong class="text-amber-300">{game.luckyEventsClaimed}個</strong></div>
    </div>
    <div class="mt-5 flex justify-end gap-2">
      <button
        type="button"
        onclick={() => {
          endingDialogEl?.close();
          handleResetGame();
        }}
        class="rounded-xl border border-slate-700 bg-slate-800 px-4 py-2 text-xs font-bold text-slate-200 hover:bg-slate-700 cursor-pointer"
      >
        最初から遊ぶ
      </button>
      <form method="dialog">
        <button
          type="submit"
          class="rounded-xl bg-yellow-400 px-5 py-2 text-sm font-black text-slate-950 hover:bg-yellow-300 cursor-pointer"
        >
          このまま眺める
        </button>
      </form>
    </div>
  </dialog>
</div>
