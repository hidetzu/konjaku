# 画面の部品

`MUST` = 必須、`SHOULD` = 原則、`MAY` = 任意。

ここが持つのは、`public/components/` に置くものの境目だけ。
[`javascript.md`](javascript.md) と [`css.md`](css.md) の決まりは、部品にもかかる。

DOM を持つ部品を認めるかわりに、条件を強くする（オーナーの判断）。満たせないものは `components/` に置かない。

## 何を単位にするか

- MUST: 画面の上の箱ではなく、責務で切る。「この部品は何をするか」を 1 文で言えること。
- AVOID: `Hud` / `Panel` / `Footer` のような、置き場所の名前。

## 満たすこと

- MUST: 渡された `root` の中の DOM だけを持つ。地図、URL、通信に触らない。要るものは画面から受け取る。ESLint が見る。
- MUST: 正本（選んだ場所、年代、URL）は画面が持つ。部品は、渡されたものを描くだけ。
- MUST: 入力は `update(…)`、出力は渡された関数を呼ぶことだけ。自分の変更を自分で拾い直さない。
- MUST: 画面の字を決めない。字は渡されたものを出す（置き場は [`domain.md`](domain.md)）。

## 置き方

```text
public/components/<name>/<name>.js      window.create<Name>
public/components/<name>/<name>.css
```

- MUST: 最初の答えのあとに要る部品は、`public/map/near-late.js` の一覧に足す。画面の HTML に書かない（最初の答えが遅くなる）。
- MUST: 外の最上位の宣言や、外の reset（`box-sizing` など）に頼らない。実物の画面では動いてしまい、単体で開いて初めて落ちる（2 つとも踏んだ）。
- MAY: 見た目だけの部品は、CSS だけでよい。字と動きは、いままでどおり画面が持つ。

## 検査

- MUST: 部品だけを、地図も外の通信も無しで開く検査を持つ（いまの例は `test/render/nearby-parts.mjs`）。
- MUST: 境目を静的検査でも見る（`test/check/near.mjs` の部品の名の並びに足す）。
- MUST NOT: 部品の内部の状態を、検査の的にしない。見るのは、部品が返す値と、出した結果。
  内部の値を見ていた検査は、返す処理を丸ごと消しても緑のままだった。

## 移すとき

- MUST: 見た目を変えない。改名や、`#id` を class へ寄せる直しを、移すのと一緒にしない。
