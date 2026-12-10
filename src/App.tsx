import { Sparkles } from "lucide-react";

export default function App() {
  return (
    <main className="min-h-screen flex items-center justify-center p-6">
      <div className="max-w-md w-full rounded-2xl border border-slate-800 bg-slate-900/70 p-8 text-center shadow-xl">
        <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-sky-500/15 text-sky-400">
          <Sparkles className="h-6 w-6" />
        </div>
        <h1 className="text-xl font-bold tracking-tight">Hermes-Agent-Test3</h1>
        <p className="mt-2 text-sm text-slate-400">
          初期構成のセットアップが完了しました。
        </p>
      </div>
    </main>
  );
}
