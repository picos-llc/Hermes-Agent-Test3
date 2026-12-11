<script lang="ts">
  import { Coins } from "lucide-svelte";

  let yen = $state(0);
</script>

<main class="min-h-screen flex items-center justify-center p-6">
  <div class="max-w-md w-full rounded-2xl border border-amber-500/30 bg-slate-900/80 p-8 text-center shadow-xl">
    <div class="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-amber-500/15 text-amber-400">
      <Coins class="h-6 w-6" />
    </div>
    <h1 class="text-xl font-bold tracking-tight">ジャンケンマン 闇金逆襲エディション</h1>
    <p class="mt-2 text-sm text-slate-400">
      Svelte 5 基盤のセットアップ完了。所持金: {yen.toLocaleString()}円
    </p>
    <button
      type="button"
      onclick={() => (yen += 1)}
      class="mt-5 rounded-lg bg-amber-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-amber-400 transition cursor-pointer"
    >
      床の1円を拾う (+1円)
    </button>
  </div>
</main>
