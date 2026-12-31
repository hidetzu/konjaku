# 手を入れるときに

Issue も PR も、日本語で構いません。
個人が作っているので、対応の期限は約束できません。受け取ったことと採否は、必ずお返しします。

## まず読むもの

- [`docs/SPEC.md`](docs/SPEC.md) — 画面と動き。**「掟」の節は、先に読んでください**
- [`docs/SOURCES.md`](docs/SOURCES.md) — 何を言い、何を言わないか
- [`CLAUDE.md`](CLAUDE.md) と [`.claude/rules/`](.claude/rules/) — 作業のきまり

コードのコメントにある `docs/adr/` の番号と、DOMAIN、sync-api という文書は、昔の記録です。いまは外してあり、[git の履歴（66081c1）](https://github.com/hidetzu/konjaku/tree/66081c13b9dc6d152bf689eff8272e06b4f36cd2/docs)で読めます。
いまの決めは、理由と一緒に SPEC か SOURCES に書きます。小さい直しの理由は、PR に書きます。

## 動かす

Node.js 22 以上で動きます。[mise](https://mise.jdx.dev/) なら `mise install` で、CI と同じ版が入ります。

```
npm run serve         # http://localhost:8081
npm run check         # 静的な検査。速い
npm run lint          # 名前と書き方の決まり。先に npm ci --ignore-scripts
npm run check-search  # 検索の並び。外へは出ない
npm run render        # 実際に描いて確かめる。数分かかる
```

`render` には Playwright が要ります。CI と同じ版を入れてください。

```
npm i --no-save playwright@1.62.1 && npx playwright install chromium
```

不具合の多くは `render` が見つけます。ただし、国土地理院のタイルを実際に読むので、くり返し回さないでください。

公開してはいけない物（鍵、`.env`、手元のパス、AI の作業セッションの URL）を、commit と push の前に止められます。clone ごとに 1 回打ちます。

```
npm run hooks           # やめるときは npm run hooks -- off
```

どの検査が何を見るかは `test/check/` の各ファイルの先頭に、配るデータの作り直し方は `scripts/` の `build-*.mjs` と `ingest-monuments.mjs` の先頭にあります。CI の Action を更新するときに見る所は、`test/check/deliver.mjs` にあります。

## 変えるとき

- 1 つの理由につき、1 つの PR にする
- 直した不具合は、検査として残す。わざと壊して、落ちることも確かめる
- 数字には、分母と、測った日と条件を添える
- 外への通信を増やすなら、落ちたときの動きまで書く
- 配るデータを足したら、[`LICENSES.md`](LICENSES.md) の表にも足す
- 見た目を変えるときは、いまと案の絵を並べる（`scripts/visual-decision.mjs`）

**fork からの PR では、`render` と外部リンクの検査が走りません。** 緑でも、すべてを確かめた意味ではありません。足りない分は、取り込む側で確かめ、差し戻すことがあります。

## Issue と脆弱性

不具合と提案は、Issue のテンプレートから送ってください。
**脆弱性は、公開の Issue に書かないでください。** [`SECURITY.md`](SECURITY.md) の方法で、非公開で報告できます。

## 名前とロゴ、ふるまい

MIT License は、名前とロゴの使用を含みません。派生版を公開するときは [`TRADEMARKS.md`](TRADEMARKS.md) を見てください。
行動規範は、守る約束ができないので置いていません。ただし、敬意を欠くやり取りには応じません。
