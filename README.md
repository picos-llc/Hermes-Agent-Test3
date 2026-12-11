# ジャンケンマン 闇金逆襲エディション (`Hermes-Agent-Test3`)

PC向けインクリメンタルゲーム「ジャンケンマン 闇金逆襲エディション」のリポジトリです。

- **公開URL**: https://picos-llc.github.io/Hermes-Agent-Test3/

## ゲーム概要

- **ストーリー**: 罠にはめられて背負った借金 **1,000万円** を返済し、闇金業者の違法カジノに置かれたジャンケンマシンを魔改造して、闇金の総資金 **100億円** をすべてむしり取り廃業に追い込む。
- **床の1円拾い**: 文無しになったときは「床の1円を拾う」で地道に資金を稼ぐ。
- **バースト取り立て**: 所持金が取り立てライン（初期10万円〜段階的に高額化）以上になった瞬間に闇金が強制徴収（借金返済に充当）。
- **台ごとの魔改造（最大10台）**: 2台目以降も初期状態（1円玉ボロ台）からスタートし、投入硬貨（1円→5円→10円→50円→100円→500円）・投入枚数・外周ルーレット・オート連打・連勝FEVERを台ごとに育成。
- **ラッキーイベント**: 稀に出現する「黄金の闇金メダル」をクリックで大量獲得（魔改造で自動回収も可能）。

## 技術スタック

- Svelte 5 + TypeScript + Vite
- Tailwind CSS v4
- lucide-svelte
- Web Audio API
- Vitest

## ディレクトリ構成

- `src/App.svelte` — メイン画面・ゲームループ・ダイアログ演出
- `src/lib/game/` — コアゲームエンジン
  - `types.ts` — 型定義
  - `constants.ts` — 硬貨6段階・ルーレット・取り立て段階・コスト定数
  - `engine.ts` — じゃんけん判定・配当・魔改造・取り立て・ラッキーイベント
  - `storage.ts` — `localStorage` 永続化
  - `audio.ts` — Web Audio API レトロ効果音
  - `engine.test.ts` — 単体テスト＆1時間クリアバランスシミュレーション
- `src/lib/components/` — UIコンポーネント
  - `JankenCabinet.svelte` — ジャンケンマン筐体・外周ルーレット・4ボタン
  - `MachineList.svelte` — 所有台一覧（最大10台）＆新台購入
  - `UpgradeShop.svelte` — 台ごと魔改造ショップ＆裏カジノ設備
- `docs/` — GitHub Pages 配信用のビルド出力先（`vite.config.ts` で `outDir: "docs"` 指定）

## 開発コマンド

```bash
npm install
npm run dev
npm run build
npm test
```
