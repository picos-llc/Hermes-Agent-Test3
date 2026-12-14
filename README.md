# ジャンケンマン 闇金逆襲エディション 3D (`Hermes-Agent-Test3`)

昭和〜平成の駄菓子屋・ゲームセンター筐体「ジャンケンマン」を実機写真準拠の 3D モデルで再現し、薄暗い地下の違法裏カジノを一人称（FPS）で歩き回りながら稼いで闇金に逆襲するブラウザ 3D インクリメンタルゲームです。

- **公開 URL (GitHub Pages)**: https://picos-llc.github.io/Hermes-Agent-Test3/

---

## ゲーム概要

- **ストーリー**: 罠にはめられて背負った借金 **1,000万円** を返済し、裏カジノに置かれたジャンケンマンを物理パーツごと魔改造・増設（最大 **10台**）して、闇金組織の総資金 **100億円** をすべてむしり取り廃業に追い込む。
- **一人称 FPS 操作**:
  - `WASD` 移動 / `Shift` 走り / マウス視点回転（画面クリックで Pointer Lock、矢印キー・ドラッグ操作にも対応）
  - 筐体に近づいて黄色ボタンをクリックまたは `1`（グー）・`2`（チョキ）・`3`（パー）で勝負
  - 壁端末 PC まで歩いて `E` またはクリックで魔改造・新台増設コンソールを開く
- **実機準拠 3D ジャンケンマン筐体**:
  - クリーム白スチール筐体・21×21 円形 305 球赤色 LED ドットの手・スモークドーム・四隅 `かち/まけ/あいこ` ランプ・ハザード柄操作デッキ・丸型凸ボタン 3 連・排出口コインシャワー
  - 12 分割ルーレット固定倍率 `[50, 1, 2, 7, 4, 2, 16, 1, 2, 7, 4, 2]`（強化により確率分布と基礎倍率が向上）
- **物理合体する魔改造（8 種類 + 天井監視ハック）**:
  - 投入硬貨（1円〜500円玉プレート換装）・投入枚数（アクリルホッパー積載）・ルーレット発光リング・オート連打ソレノイドアーム・解析センサー（側面基板・屋根レーダー・ヒント液晶）・AI オート連動（シアン光ファイバー）・ルーレットスキップ・連勝 FEVER パトランプ
- **空間イベント**:
  - 床の小銭湧き（近づいて磁力回収 / 狙って `E`・クリック、金欠時の緊急ドロップで詰み防止）
  - 部屋を周回する「黄金の闇金メダル」（狙撃・クリック回収、または天井監視砲台ハッキングによる 900ms レーザー自動回収）
  - バースト取り立て発生時の赤い回転灯・北壁の闇金社長モニター警告・カメラシェイク

---

## 技術スタック

- **UI / 状態管理**: React 19 + TypeScript (~6.0) + Zustand v5 + Tailwind CSS v4 + lucide-react
- **3D レンダリング**: Three.js (`^0.187.0`) + `@react-three/fiber` (`^9.8.2`) + `@react-three/drei` (`^10.7.9`)
- **サウンド**: 11 種 MP3（距離減衰付き）＋ Web Audio API オシレーターフォールバック
- **ビルド・テスト**: Vite v8（`base: "/Hermes-Agent-Test3/"`, `outDir: "docs"`）・Vitest・Playwright (WebGL 2.0)

---

## ディレクトリ構成

```text
├── index.html
├── package.json
├── vite.config.ts                    # GitHub Pages 用設定 (outDir: "docs")
├── CONTRIBUTING.md                   # Issue → ブランチ → PR → Merge 運用ルール
├── public/
│   ├── images/                       # golden-medal.webp, yakuza-boss.webp, casino-bg.webp
│   └── sounds/                       # 11 種の効果音 MP3
├── docs/                             # GitHub Pages 配信用ビルド出力先
├── src/
│   ├── main.tsx                      # React 19 エントリポイント
│   ├── App.tsx                       # ゲームループ(100ms)・自動保存(3s)・キーボード統括
│   ├── index.css                     # Tailwind CSS v4 スタイル定義
│   ├── game/                         # React / Three 非依存の純粋シミュレーション層
│   │   ├── types.ts                  # 型定義
│   │   ├── constants.ts              # 硬貨・枚数・ルーレット・取り立て・座標定数
│   │   ├── engine.ts                 # ジャンケン判定・配当・強化・取り立て・空間イベント
│   │   ├── storage.ts                # localStorage 永続化 (jankenman_yakuza_3d_save_v1)
│   │   └── audio.ts                  # レトロ音声管理（BASE_URL 対応・距離フィルタ）
│   ├── state/
│   │   └── useGameStore.ts           # Zustand ストア・60fps命令バス・デバッグブリッジ
│   ├── scene/
│   │   ├── layout.ts                 # ルーム境界・10台スロット・AABB衝突判定
│   │   ├── CasinoCanvas.tsx          # R3F <Canvas>・ワールド統合・GPU メトリクス計測
│   │   ├── textures/
│   │   │   ├── roomTextures.ts       # カジノ床・壁・社長モニター・端末画面テクスチャ
│   │   │   ├── sharedResources.ts    # 部屋共有ジオメトリ・マテリアル管理
│   │   │   └── cabinetTextures.ts    # 実機盤面・2048×1024筐体アトラス・ヒントLCD
│   │   └── components/
│   │       ├── CasinoRoom.tsx        # 16×12×4m 裏カジノ空間・照明・柱・配線
│   │       ├── FPSController.tsx     # PointerLock・WASD衝突・Layer-1レイキャスト
│   │       ├── JankenCabinet3D.tsx   # 実機忠実3D筐体・12分割ルーレット・3ボタン
│   │       ├── LedHandMatrix3D.tsx   # 21×21 (305球) InstancedMesh LED手表示
│   │       ├── CabinetMods3D.tsx     # 8種の物理合体魔改造パーツ
│   │       ├── CoinBurstPool3D.tsx   # 排出口コインシャワー InstancedMesh プール
│   │       ├── FloorCoins3D.tsx      # 床小銭 InstancedMesh & 磁力回収
│   │       ├── GoldenMedal3D.tsx     # 周回黄金メダル・天井監視砲台＆レーザー
│   │       ├── WallTerminalPC.tsx    # 壁端末 PC キオスク
│   │       └── YakuzaBossMonitor.tsx # 北壁巨大モニター＆赤い回転灯
│   └── components/                   # Canvas 外 DOM オーバーレイ UI
│       ├── FpsHud.tsx                # クロスヘア・経済バー・戦術パネル・トースト
│       ├── TerminalModal.tsx         # 1-10台管理・魔改造ボード・12マス期待値表示
│       └── StoryModals.tsx           # 序章・借金完済・完全勝利サマリー・初期化確認
└── tests/e2e/                        # Playwright WebGL 2.0 Opaque-Box E2E テスト群
```

---

## 開発コマンド

```bash
npm install
npm run dev        # 開発サーバー起動
npm run typecheck  # TypeScript 型検査
npm test           # Vitest 単体・バランスシミュレーションテスト実行
npm run build      # 型検査 + 本番ビルド (docs/ へ出力)
```
