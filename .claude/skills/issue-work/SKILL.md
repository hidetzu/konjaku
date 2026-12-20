---
name: issue-work
description: konjaku の Issue 番号を指定して、取得・計画・実装・検査・自己レビュー・PR まで通す。Issue に沿って実装するとき、「#&lt;番号&gt; をやって」のように Issue 番号が出てきたときに使う。
---

# Issue から PR まで

引数は Issue 番号（`#` は付いていてもいなくてもよい）。番号が無いときは、
何番をやるか聞く。勝手に選ばない。

**各段の結果を出してから次へ進む。** 黙って通しで走らない。

---

## 1. Issue とコメントを取る

```bash
gh issue view <N> --json number,title,body,labels,state,assignees
gh issue view <N> --comments
```

- **コメントは全部読む。** 本文より**後のコメントが正**。
  作業中に Owner の判断が入ったとき、コメントにしか書かれていないことがある
- `state` が `CLOSED` なら、そのまま進めずに確認する

## 2. きまりを読む

```
CLAUDE.md          このリポジトリでの作業のきまり
docs/SPEC.md       いま何ができて、何をどこまで言えるか（「掟」の節）
docs/adr/          その判断になった経緯
```

Issue が触る範囲に関係する ADR があれば、それも読む。

## 3. Owner Decisions と Non-goals を抜き出す

Issue 本文の節から、次を**そのまま書き出して**確認する。

- **Owner Decisions** … 最優先。ここに書かれたことを独自判断で変えない
- **Non-goals** … この外へ変更を広げない
- **Acceptance Criteria** … 完了の判断はこれで行う
- **Constraints / UX / Data Semantics** … Issue 固有の制約

⚠ コメントで上書きされていたら、コメント側を採る。
⚠ 本文とコメントが食い違っていて、どちらが正か決められないときは**聞く**。

## 4. 計画を出す

実装の前に、次を短く出して**承認を取る**。

- 触るファイルと、それぞれ何をするか
- Acceptance Criteria の各項目を、**何で確かめるか**（どの検査／どう測るか）
- **Owner の判断が要る点**があれば、ここで先に出す
- 測ってから決めるべきことがあれば、先に測って数字を出す
  （CLAUDE.md「磨くより先に測る」）

見せ方に迷ったら、実装前に利用者に確認することも選択肢に入れる。

## 5. 実装

- 目的を満たす**最小範囲**。Issue に直接関係しない大規模リファクタリングをしない
- 既存のコードを読んでから書く。同じ問いに答える実装を2つ作らない
- 内部状態をそのまま画面に出さない。人が読める言葉にする
- コードを変えたら、**コメント・検査・`docs/SPEC.md` も一緒に**直す
  （古いコメントはコードより強く誤誘導する）

## 6. 検査

⚠ **回し方は [`verify`](../verify/SKILL.md) にある。**ここには書かない
（掟: 同じ問いに答える実装を2つ持たない。⚠ 2 か所に書くと、片方だけ古くなる）。

`verify` が持っているもの: 入口の一覧と実測の速さ ／ Inner Loop と Final Gate ／
⚠ **落ちたのがこちらの不具合か外部かの切り分け** ／ `PASS` `FAIL` `NOT-VERIFIED`。

この Issue の作業として、ここで果たすのは次の 2 つ。

- ⚠ **Final Gate まで通してから PR を出す。**Inner Loop で緑でも「通った」と言わない
- ⚠ **この Issue で直した不具合を、検査として残す。**
  同じことがもう一度起きたら止まる形にする。
  ⚠ **足したら、わざと壊して、本当に落ちることを確かめる**
  （⚠ 落ちた理由の文言が、狙った主張になっているかまで読む）

## 7. 自己レビュー

⚠ **見るところは [`change-review`](../change-review/SKILL.md) にある。**ここには書かない
（掟: 同じ問いに答える実装を2つ持たない）。

`change-review` が持っているもの: 範囲（AC・Out of Scope・1 PR = 1 つの理由）／
掟（取れなかった ≠ 無い・分母・データの意味）／後始末（死にコード・⚠ 古いコメント）／
`PASS` `NEEDS-FIX` `HUMAN-DECISION`。

⚠ **画面を変えたなら [`ui-ux-review`](../ui-ux-review/SKILL.md) も回す。**
⚠ **要約を読むだけでは指摘が出ない。**触って、px で測る。

## 8. コミット

- Conventional Commits（`<type>(<scope>): <subject>`）
- **変更を出した理由ごとに分ける。** `git add -A` で他の作業を巻き込まない
- `main` に直接コミットしない。ブランチを切る（`<type>/<短い名前>`）
- 本文に、**なぜそうしたか**と**測った数字**を書く

## 9. PR

- **`git push` と PR 作成の許可は [`git.md`](../../rules/git.md) のとおりに取る**
- PR 本文は `.github/PULL_REQUEST_TEMPLATE.md` に沿って書く

- `Closes #<N>` を入れる
- **⚠ `外部リンク` の検査は PR ではスキップされ、`main` にマージされてから走る。**
  マージ後の CI も見る

## 10. 報告

Issue に `Completion Report` をコメントとして残す。
判断が要るものがあれば、**そこで止めて聞く**。勝手に決めない。

```
Summary                  何をしたか
Changed                  変えたもの
Verification Results     検査の結果
Remaining Issues         残したこと
Owner Decision Required  判断が要るもの
```
