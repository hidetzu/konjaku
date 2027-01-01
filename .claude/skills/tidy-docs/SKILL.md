---
name: tidy-docs
description: README と、README が案内する文書を、いまの画面とコードに合わせて短くする。版を出す前と、オーナーが「文書を整理して」と言ったときだけ使う。ふだんの PR では使わない。コードのコメントだけをまとめて短くするときは、「コメントを短くする」の節を使う。
---

# 文書を整理する

相手は README と、README が案内する文書。1 つのことは 1 か所にだけ書く。

## 手順

1. 相手の文書を読み、1 文ずつ、実際の画面とコードに合っているかを見る。画面は動かして見る。
2. 足す前に消す。古い文、2 か所に在る文、コードのすぐ横に書けば足りる文を外す。
3. 外す文は 1 行ずつ「何を、いまどこに在るか、または要らない理由」を書く。書けない文は外さない。
4. 足りない決めを足す。閉じた Issue の決めが SPEC に入っているかを見る。決めたことと理由を、合わせて 1〜2 文で書く。実装が済んでいない決めは SPEC に書かない。
5. 前の版と 1 文ずつ照らし、利用者への約束と、資料の利用条件が残っているかを見る。短く言い換えた文も見る。言える範囲が広がっていたら戻す。
6. 検査を回す。「減った。控えを直せる」と出たら、`node test/check/comment-files.mjs --write` で控えを合わせ、もう一度回す。
7. 1 画面の要約で返す。外したもの、変えたもの、判断が要るもの、の順。

## コメントを短くする

残すものと消すものはコードの決まりの「コメントと、そろえて直すもの」。もう無い文書にしか無かった理由は、番号でなく短い文で書く。
約束（プライバシー、期限、秘密の扱い）に関わる理由は落とさない。前と後を表にして見せる。
コメントの字を読んでいる検査が無いかも見る。

動くコードが変わっていないことは、構文木と字句の並びを比べて確かめる（先に `npm ci --ignore-scripts`。`main` は比べる相手）。
字面で `//` を外して比べない。文字列や正規表現の中の `//` を取り違える。

```bash
node -e '
const { parse } = require("acorn"), [base, ...files] = process.argv.slice(1);
const shape = (code) => {
  const read = (sourceType) => { const tokens = [];
    const tree = parse(code, { ecmaVersion: "latest", sourceType, onToken: (t) => tokens.push(code.slice(t.start, t.end)) });
    return JSON.stringify([tokens, tree], (k, v) => k === "start" || k === "end" ? undefined : typeof v === "bigint" ? `${v}n` : v); };
  try { return read("module"); } catch { return read("script"); }
};
for (const f of files) {
  const before = require("child_process").execFileSync("git", ["show", `${base}:${f}`], { encoding: "utf8", maxBuffer: 1e8 });
  const same = shape(before) === shape(require("fs").readFileSync(f, "utf8"));
  console.log(same ? "同じ" : "違う", f); if (!same) process.exitCode = 1;
}' main <直したファイル>...
```

## しないこと

次はオーナーに返す。

- 文書の種類を増やす。字数の上限を上げる
- 約束と利用条件を消す、弱める
- 権利、プライバシー、安全の文書を変える（README が案内していても、読むだけ）

古い実測値を、いまの値として書かない。終わったと確かめていないことを、終わったと書かない。
