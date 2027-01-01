---
paths:
  - "public/**/*.css"
  - "public/**/*.html"
---

# CSS

`MUST` = 必須、`MUST NOT` = 禁止、`SHOULD` = 原則、`AVOID` = 避ける。

新しく作るものから適用する。前からある `#id` セレクタなどは、一括で書き換えず、触った範囲だけ寄せる。「ついでの改名」で範囲を広げない。
件数はここに書かない。要るなら、先に数え方をコードにする（言うことと言葉の「数字の書き方」）。

## 名前とセレクタ

- 新しく作る部品の class は、BEM に近い形（`component`、`component__element`、`component--modifier`）。MUST: 名前は、見た目でなく役割を表す。SHOULD: 状態は modifier で表す。
- AVOID: `.box` / `.area` / `.big` / `.small` / `.left` / `.right` / `.text1` / `.panel2`。
- MUST NOT: 新しい CSS で `#id` セレクタを使わない。CSS のためだけに `id` を足さない。
- SHOULD: `id` は、一意の識別・`aria-*` の紐づけ・アンカーに限る。
- 字をそのまま移しただけのファイルは「新しい CSS」ではない。移すのと改名を同時にやらず、その旨をファイルの冒頭に書く。
- MUST NOT: 理由なく `!important` を足さない。消すときは、何を上書きしていたかを確かめる。
- MUST: PC とスマホで同じ概念なら、同じ名前。
- SHOULD: `.foo-pc` / `.foo-sp` を作らず、media query で差を出す。

## 部品

- MUST: `components/` に在る部品の見た目は、幅の違いも状態も `public/components/<名>/<名>.css` の 1 か所に書く。画面の CSS は、部品をどこに置くかと、いつ出すかだけ。
- MUST: 部品の内側の余白は、部品が決める。画面ごとに変えるときは、部品が名を決めた変数（例 `--button-padding`）で渡し、部品の中を画面の CSS から書き替えない。

## Token

値と、使い分けの説明は `public/pages/theme.css`。

- MUST: 値ではなく意味で名づける（`--gap-row`。`--8px` ではない）。
- SHOULD: グローバルにするのは、複数の画面で意味が共有される値だけ。1 つの部品だけの値は、その中へ閉じる。役割の名前は、同じ意味のものが 2 つ現れてから足す（コードの決まりの「足す前に答えること」）。
- MUST: 縦の間は `--gap-sub` / `--gap-row` / `--gap-block`、文字の大きさは `--text-*` から選ぶ。段に無い値を書かない（部品は検査が見る）。要るなら、段のほうを見直す合図。
- MUST: `--pad-sm` / `--pad-md` に在る値を、規則へ直に書かない。`padding` の段は増やさない（測って、そろえる根拠が無かった）。
- MUST: 余白の段は `rem`（文字の設定に追いてくる）。`--tap` だけは `px`（指の大きさは、文字の設定と連動しない）。

## 色

- MUST: 色の値は `public/pages/theme.css` にしか書かない（検査が落とす）。
- MUST: 1 つの token が、明るい色みと暗い色みの両方を持つ（`light-dark(明, 暗)`）。`@media` で分けず、`[data-theme]` に色を書かない。`[data-theme]` が切り替えるのは `color-scheme` だけ。既定は端末の設定に従う。
- MUST: 色みで変えない色は、理由と一緒に検査の一覧へ書く（書き忘れと区別がつかなくなる）。
- MUST: 濃さ違いは、その色から作る: `color-mix(in srgb, var(--evidence) 9%, transparent)`。この形でだけ、元の `rgba()` と同じ画素になる（`in oklab` は値が変わる）。
- MUST NOT: 半透明の token に `color-mix` を掛けない。透明度が掛け算になる。
- MUST: 影とスクリムは `--shadow` に濃さを指定する。色みで反転しない。
- MUST NOT: `mask-image` の中の色を、色みへ寄せない（「隠す／出す」の指定。検査も見ない）。
- MUST: 色の帯の上の文字は、その色のための `--<色>-ink`。`--ink` を流用しない。
- MUST: 枠は 2 つから選ぶ。押せるもの・入力・箱の輪郭は `--line-strong`（3.0 以上。検査が落とす）、面と面の境目は `--line`（下限は求めない）。迷ったら `--line-strong`。
- MUST: 文字の灰は `--ink` > `--ink-2` > `--ink-3`、面は `--bg` / `--surface` / `--surface-2` から選ぶ。新しい中間色を作らない。
- MUST: `theme-color`（いまは使っていない）を足すなら、色みごとに `media` を付ける。

## 幅

狭い幅が既定。広い幅は `@media (min-width:700px)` で足す。既定に書いたものは PC にも効き、打ち消し忘れると PC で消える（2 回踏んだ）。

- MUST: 打ち消しは、同じ形のセレクタで書く（詳細度をそろえる）。`#a.open ~ #b` は `#a ~ #b` では戻せない。消えたことに気づけるのは、実描画だけ。
- MUST: 押せるものは 44×44 を割らない（測り方は `ui-ux-review` §3）。
- MUST NOT: レスポンシブのためだけに、同じ責務の DOM を 2 つ持たない。

## 変えるとき

- MUST NOT: 対象と無関係な CSS を、一括で整形・改名しない。
- MUST: JavaScript が参照している `id` / class を変える前に、参照箇所を見る。
