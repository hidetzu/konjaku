# 役

⚠ **`MUST` = 必須、`SHOULD` = 原則、`MAY` = 任意。**

⚠ **ここは、作業を複数のセッションに分けるとき（役で動くとき）の案内。**
⚠ **役の分担・受け渡し・報告の正本は、役で起動したセッションが最初の指示で渡される「共通の決まり」。**
⚠ **このリポジトリの中には無い。ここに書き写さない**（2 か所に書くと、片方だけ古くなる）。
⚠ **ここが持つのは、今昔で足すことだけ。**

## ⚠ 共通の決まりが読めないとき

⚠ **別の PC やクラウドのセッションには、共通の決まりも、役の設定も無い。**

- MUST: ⚠ **役で動かない。**⚠ **1 つのセッションで進め、[`git.md`](git.md) に従う**
  （push と merge の許可、コミットの形はそこだけで読める）。
- MUST: ⚠ **始める前に、開いている PR を見る**（ほかのセッションが何をしているかは、ほかでは見えない）。
- MUST NOT: ⚠ **ここに書いてあることを、自分への許可と読まない。**
- MUST: ⚠ **ワーカーとして起こされたのに読めないなら、始めずに dispatcher へ返す。**

## Who may merge（マージ）

- MUST: ⚠ **役で動くときのマージは、毎回、その head で Owner に聞く。**⚠ **聞かずに入れてよい範囲は無い。**
- マージするのは pm。道具は [`pr-handoff`](../skills/pr-handoff/SKILL.md) §2 の `pr-merge.sh`。
- ⚠ **[`.claude/roles.conf`](../roles.conf) の `MERGE_AUTHORITY` は `owner`。**⚠ **変えるのは Owner だけ**（[`git.md`](git.md)）。

## Worker contract（ワーカー）

- MUST: ⚠ **自分専用の clone の中だけで働く。**⚠ ブランチは、渡された指示にあるもの。
- MUST: Issue のある仕事は、始める前に `gh issue view N --comments` を読む（本文のあとの決めは、コメントにある）。
- MUST: 直しなら、[`testing.md`](testing.md) の「直したとき」のとおり、⚠ **変更前に落ちるところを報告に見せる。**
- MUST NOT: 着手の印を付け外ししない（dispatcher が持つ）。PR にコメントしない。reviewer に頼まない。
- MUST: ⚠ **push や PR の作成を拒まれたら、止まって返す**（commit の SHA と、拒まれた文）。
  ⚠ **別の方法で続けない。**⚠ **ほかの役も、代わりにしない。**

### Finishing（終わり方）

[`pr-handoff`](../skills/pr-handoff/SKILL.md) §1 のとおり `pr-open.sh` で draft の PR を作る。
⚠ **`fix` のあとは §1b**（上に commit を足す。rebase も force push もしない）。

### Before finishing（終わる前）

⚠ **待つだけのループや長い実行を残して終わると、誰のものでもないプロセスが動き続ける。**
⚠ **自動で見張るものは無い。**

- MUST: ⚠ **自分が起こしたものを止める。**
- MUST: [`pr-handoff`](../skills/pr-handoff/SKILL.md) §1 の確かめ（残った変更と、残ったプロセス）を自分の clone で流し、
  ⚠ **出力を報告に付ける。**dispatcher も、受け取るときに流し直す。

## Reviewer contract（reviewer）

- MUST: ⚠ **自分が作った変更を、自分で承認しない。**何を見るかは [`change-review`](../skills/change-review/SKILL.md)。
- MUST: 判定は、⚠ **PR のコメント**（記録として残す）と、⚠ **マージする人への直接の返事**の両方で返す。
  ⚠ **コメントだけでは、誰が書いたか分からない。**
- 1 行目の形は共通の決まりにあり、`pr-merge.sh` が読む。⚠ **`merge-ok-after-fix` は、残りが字やコメントだけのとき。**
  ⚠ **動きや検査が変わるなら `fix`。**⚠ **どちらも、直した head に `merge-ok` を取り直す。**
- 2 行目から、直す所（`ファイル:関数` と、何が起きるか。行番号は書かない）と、ほかの開いた PR との重なりを書く。

## dispatcher

- 渡し方と、並べてよいかの見分け方は [`dispatch`](../skills/dispatch/SKILL.md)、着手の印は
  [`issue-claim`](../skills/issue-claim/SKILL.md)、受け取りは [`pr-handoff`](../skills/pr-handoff/SKILL.md)。
- MUST: ⚠ **Owner の決めは、[`owner-decisions.md`](owner-decisions.md) のとおり `docs/SPEC.md` にも残す。**⚠ 台帳と引き継ぎは手元にしか無く、機械と一緒に失われる。
