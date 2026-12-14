import { formatDuration } from "../game/engine";
import { useGameStore } from "../state/useGameStore";

export function StoryModals() {
  const uiMode = useGameStore((s) => s.uiMode);
  const activeModal = useGameStore((s) => s.activeModal);
  const game = useGameStore((s) => s.game);
  const dismissModal = useGameStore((s) => s.dismissModal);
  const resetGame = useGameStore((s) => s.resetGame);

  if (uiMode !== "modal" || activeModal === "none") return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="absolute inset-0 z-30 flex items-center justify-center bg-slate-950/85 p-4 backdrop-blur-sm"
    >
      <div className="w-full max-w-lg border-2 border-amber-500/70 bg-zinc-900 p-6 shadow-2xl">
        {activeModal === "story" && (
          <>
            <h2 className="text-lg font-black text-amber-300">
              闇金逆襲ストーリー
            </h2>
            <p className="mt-3 text-sm leading-relaxed text-slate-200">
              罠にはめられ、借金
              <strong className="text-rose-400">1,000万円</strong>
              を背負わされた地下の違法裏カジノ。手元にあるのはわずか
              <strong className="text-emerald-300">10円</strong>
              と古びた1号機だけだ。
            </p>
            <p className="mt-2 text-sm leading-relaxed text-slate-300">
              床の小銭とジャンケン勝負で稼ぎ、壁端末PCで筐体を魔改造・最大10台まで増設して、闇金組織の総資金
              <strong className="text-amber-300">100億円</strong>
              を根こそぎ奪い取れ！
            </p>
            <div className="mt-3 border border-zinc-800 bg-black/50 p-3 font-mono text-xs text-slate-300">
              <div>・移動: WASD / 走り: Shift / 視点: 画面クリック(FPS) or ドラッグ</div>
              <div>・操作: [1]グー [2]チョキ [3]パー / 端末・小銭・メダル: E またはクリック</div>
            </div>
            <div className="mt-5 flex justify-end">
              <button
                type="button"
                onClick={dismissModal}
                className="bg-amber-500 px-5 py-2 text-sm font-black text-slate-950 transition hover:bg-amber-400"
              >
                反撃開始！
              </button>
            </div>
          </>
        )}

        {activeModal === "debt_cleared" && (
          <>
            <h2 className="text-lg font-black text-emerald-300">
              借金 1,000万円 完済！！
            </h2>
            <p className="mt-3 text-sm leading-relaxed text-slate-200">
              ついに借金1,000万円をすべて返済した！もう闇金の取り立てに怯える必要はない。
            </p>
            <p className="mt-2 text-sm leading-relaxed text-amber-200">
              ここからが本番だ。魔改造したジャンケンマン軍団で闇金会社の総資金100億円を完全に枯渇させろ！
            </p>
            <div className="mt-5 flex justify-end">
              <button
                type="button"
                onClick={dismissModal}
                className="bg-emerald-500 px-5 py-2 text-sm font-black text-slate-950 transition hover:bg-emerald-400"
              >
                反撃続行
              </button>
            </div>
          </>
        )}

        {activeModal === "ending" && (
          <>
            <h2 className="text-lg font-black text-amber-300">
              完全勝利！闇金会社 廃業！！
            </h2>
            <p className="mt-2 text-sm text-slate-200">
              借金を完済したうえ、闇金組織の総資金100億円を完全にむしり取った！
            </p>

            <div className="mt-4 grid grid-cols-1 gap-2 border border-zinc-800 bg-black/55 p-3 text-xs sm:grid-cols-2">
              <div className="flex items-center justify-between border-b border-zinc-800/70 pb-1">
                <span className="text-slate-400">クリアタイム</span>
                <span className="font-mono font-black text-amber-300">
                  {formatDuration(game.elapsedMs)}
                </span>
              </div>
              <div className="flex items-center justify-between border-b border-zinc-800/70 pb-1">
                <span className="text-slate-400">最終稼働台数</span>
                <span className="font-mono font-black text-emerald-300">
                  {game.machines.length}台
                </span>
              </div>
              <div className="flex items-center justify-between border-b border-zinc-800/70 pb-1">
                <span className="text-slate-400">床から拾った小銭</span>
                <span className="font-mono font-black text-slate-100">
                  {game.totalPickedUpYen.toLocaleString()}円
                </span>
              </div>
              <div className="flex items-center justify-between border-b border-zinc-800/70 pb-1">
                <span className="text-slate-400">闇金取り立て回数</span>
                <span className="font-mono font-black text-rose-300">
                  {game.collectionCount}回
                </span>
              </div>
              <div className="flex items-center justify-between sm:col-span-2">
                <span className="text-slate-400">黄金メダル獲得数</span>
                <span className="font-mono font-black text-fuchsia-300">
                  {game.luckyEventsClaimed}個
                </span>
              </div>
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={dismissModal}
                className="border border-zinc-700 bg-zinc-800 px-4 py-2 text-xs font-bold text-slate-200 transition hover:border-amber-400"
              >
                このまま眺める
              </button>
              <button
                type="button"
                onClick={() => resetGame({ preserveMuted: true, openStory: true })}
                className="bg-amber-500 px-4 py-2 text-xs font-black text-slate-950 transition hover:bg-amber-400"
              >
                最初からやり直す
              </button>
            </div>
          </>
        )}

        {activeModal === "reset_confirm" && (
          <>
            <h2 className="text-lg font-black text-rose-300">
              セーブデータ初期化の確認
            </h2>
            <p className="mt-2 text-sm text-slate-200">
              現在の3Dセーブデータを初期化して最初からやり直しますか？
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={dismissModal}
                className="border border-zinc-700 bg-zinc-800 px-4 py-2 text-xs font-bold text-slate-200 transition hover:border-slate-500"
              >
                キャンセル
              </button>
              <button
                type="button"
                onClick={() => resetGame({ preserveMuted: true, openStory: true })}
                className="bg-rose-600 px-4 py-2 text-xs font-black text-white transition hover:bg-rose-500"
              >
                初期化する
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
