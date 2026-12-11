# 開発ワークフロー・運用ガイド (`Hermes-Agent-Test3`)

> **⚠️ ルール：`main` ブランチへの直接 push は禁止です。**
> すべての変更は必ず作業用ブランチを作成し、Pull Request 経由でマージしてください。

## 1. 基本フロー（Issue → ブランチ → PR → マージ）

1. **Issue 作成**: 機能追加・バグ報告・調査タスクはまず Issue を起票します（`.github/ISSUE_TEMPLATE/` を利用）。
2. **ブランチ作成**: `main` から作業用ブランチを作成します（例：`feat/...`, `fix/...`, `docs/...`, `chore/...`）。
3. **実装・検証**: 変更を加え、必要なチェック・ビルド（`npm run build`）・動作確認を行います。
4. **Pull Request**: `.github/pull_request_template.md` に沿って PR を作成し、本文に `Closes #<Issue番号>` を記載します。
5. **マージ・共有**: レビュー・確認後に `main` へマージし、Issue / PR / デプロイ URL を Discord チャットへ共有します。

---

## 2. GitHub Pages 配信方針と環境制約

- **公開 URL**: https://picos-llc.github.io/Hermes-Agent-Test3/
- **配信元**: `main` ブランチの `/docs` ディレクトリ（GitHub Pages legacy build）

### Bot トークンの制約について
- 開発支援 Bot（`picos-agent-bot`）の OAuth スコープは `gist, read:org, repo` であり、`workflow` / `admin` 権限を持ちません。
- そのため、**`.github/workflows/` 配下のワークフロー定義の push や、リポジトリ設定 API による Pages 設定変更は Bot からは行えません**。
- ビルド成果物は `vite.config.ts` の `outDir: 'docs'` により `docs/` に出力・コミットし、`main` マージで GitHub Pages へ反映される構成を採用しています。

---

## 3. デプロイ確認ルール

- `main` マージ後は GitHub Pages のビルド完了を待ち、公開 URL（https://picos-llc.github.io/Hermes-Agent-Test3/）で HTTP 200 が返ることを確認したうえでチャットに URL を共有してください。
- 開発が一段落したら、実際のディレクトリ構成と照合して `README.md` を最新化してください。
