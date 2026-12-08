---
name: verify-before-push
description: SousChef でコミット・push する前の品質ゲート。CI と同じ検査を手元で流し、流せなかった検査を報告する。コミット・push・PR 作成の前に必ず使う
---

# push の前の品質ゲート

CI が落ちる原因の多くは「CI だけが流す検査を手元で流していない」こと（#45: `vitest` と `tsc` だけ流して、CI の lint（oxlint `--deny-warnings`）で落ちた）。

## 手順

1. `npm run check` を流す（format:check → lint → typecheck → test。CI の `check` ジョブと同じ）。**終了コードで判断**し、出力の grep で済ませない
2. Docker が使える環境なら `npm run verify`（統合テスト・E2E・build まで）を流す。使えない環境では、流せなかった検査（統合・E2E）を PR の本文と報告に名指しで書く
3. 失敗したら直して 1 からやり直す。Prettier の差は `npx prettier --write <変更したファイル>` で直す
4. 実装の PR なら、仕様書の「6. 実装待ち」から実装した項目を消したか確かめる（`docs/dev-process.md` 段階 B の 4）
5. コミット・push する

## 落とし穴

- 「この環境に lint がない」と書かない。`npm run lint`（oxlint）がある。`npx eslint` は使わない
- oxlint の `react-hooks` 系の警告で `--deny-warnings` により落ちる。よくあるのは「効果（`useEffect`）の本体での同期的な `setState`」。状態の消去は効果の後始末（cleanup の戻り値）か、イベントの受け口に移す
- 仕様書・`docs/` を直したら `npx prettier --check docs` も流す（`npm run check` に含まれる）
