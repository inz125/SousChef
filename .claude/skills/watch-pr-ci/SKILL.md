---
name: watch-pr-ci
description: PR を作った・push したあとに CI が通るまで見届ける手順。CI が落ちたと言われたとき、PR を作った直後に使う
---

# PR の CI を通るまで見る

PR は作って終わりではない。CI が緑になって初めて利用者に報告する（マージは利用者が行う）。

1. PR を作ったら `subscribe_pr_activity` で購読する。待つために `sleep` で繰り返し確認しない（結果は通知で届く）
2. 落ちていたら、最新の head の失敗した check-run を調べる
   - 一覧: `gh api repos/inz125/SousChef/commits/<sha>/check-runs --jq '.check_runs[] | [.name,.status,.conclusion,.id] | @tsv'`
   - 注釈（lint などの理由）: `gh api repos/inz125/SousChef/check-runs/<id>/annotations --jq '.[].message'`
   - ログ: `gh api repos/inz125/SousChef/actions/jobs/<id>/logs | tail -60`
   - `gh pr` 系は使えない（GraphQL が拒否される）。`gh api` の REST を使う
3. 原因を手元で再現してから直す（失敗した検査を流して Red、直して Green を見る）。`verify-before-push` の手順で `npm run check` を通して 1 回だけ push する
4. 緑になるまで 2〜3 を繰り返す。テストの skip・無効化や空コミットで通さない
5. 緑になったら、通ったことを利用者に報告する。マージが先に行われた場合は、最後に確認できた状態を正直に伝える
