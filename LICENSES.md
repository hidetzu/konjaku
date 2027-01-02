# ライセンスと出典

このリポジトリには、**ライセンスの違うものが混ざっている**。
`LICENSE`（MIT）が全部に及ぶわけではない。ここで区分を明示する。

⚠ **データにはそれぞれ別の条件がある。** コードが MIT でも、データは出典側の条件に従う。

---

## 1. 自分たちが書いたもの — MIT

`LICENSE` のとおり。

- `public/` の自前スクリプト（`index.html` / `peel.html` / `verify.js` / `infra/place/gsi-address-search.js` /
  `events.js` / `peel3d.js` / `share.js` / `escape-html.js` / `sw.js`）
- `server/worker.js`、`scripts/serve.mjs`、`scripts/` の前処理スクリプト
- `scripts/` の取り込み・書き出し・検査
- `.github/workflows/`

## 2. 文書 — MIT（コードと同じ）

`README.md` / `CLAUDE.md` / `docs/SPEC.md`。

⚠ **ただし、引用している他者の記述は別**（下の 4 を見ること）。
とくに `docs/SPEC.md` と画面に出る「成因」「災害リスク」の文は、
**国土地理院の記述をそのまま使っている**。こちらで書き換えていない。

## 3. 名称・ロゴ・アイコン

⚠ **MIT ライセンスは、名称やロゴといったブランド表示の使用許諾を含まない。**
コードを MIT で使えることと、名前やロゴを使ってよいことは別。

対象:

- 「今昔」「konjaku」という名称
- `public/favicon.svg` / `apple-touch-icon.png` / `ogp.png`

⚠ **2026-10-10 に、⚠ 実在する画像へ追随させた。**
⚠ **`icon-192.png` / `icon-512.png` / `icon-maskable.png` / `ogp-peel.png` は
2026-09-01 の v0.1.0 取り込みで落ち、⚠ 代わりに `apple-touch-icon.png` が入っている**
（hidetzu/konjaku#438）。⚠ **対象を狭めたのではなく、⚠ 画像が入れ替わった。**

これらの**画像そのものの転載・改変・fork での利用**を含めて、条件は
[`TRADEMARKS.md`](TRADEMARKS.md) に書いてある。

## 4. 同梱している第三者のコード

| 何 | ライセンス | 場所 |
|---|---|---|
| Noto Sans CJK JP（OGP用の文字だけを収録） | **SIL Open Font License 1.1** | `assets/ogp/NotoSansCJKjp-Bold.subset.otf` |
| pmtiles・@mapbox/vector-tile・pbf（下地のベクトルタイルを読む部品） | **BSD-3-Clause** | `public/vendor/vector-tile-reader.js` |
| @mapbox/point-geometry（同上） | **ISC** | 同上 |
| fflate（同上） | **MIT** | 同上 |

**全文は [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md) に同梱してある。**

Noto Sans CJK JP のライセンス全文は
[`assets/ogp/NotoSansCJKjp-LICENSE.txt`](assets/ogp/NotoSansCJKjp-LICENSE.txt) に同梱してある。

> Copyright 2014-2021 Adobe (http://www.adobe.com/).  
> Noto is a trademark of Google Inc.

この表示は元フォントのメタデータから引き継いでおり、文字を絞った同梱フォントにも保持している。

⚠ **MapLibre GL JS は、いまは同梱していない**（2026-10-10 に表から外した）。
⚠ **β 版 `/peel` が使っていたもので、⚠ 2026-09-01 の v0.1.0 取り込みで
`public/vendor/` ごと落ちた**（hidetzu/konjaku#438）。
⚠ **いまの地図は自前で組んでいる**（下地は `public/map/basemap.js`、ほかは `public/pages/top.js`）。
⚠ **条文は `THIRD_PARTY_NOTICES.md` に残してある**（⚠ また同梱するときに要る）。

⚠ **以下は、⚠ 同梱していたときの記録。**
⚠ 同梱ファイルの先頭にあるのは**種別と URL だけ**で、全文は入っていなかった。
⚠ **単一のライセンスではない。** MapLibre 本体（BSD-3-Clause）に加えて、
同梱されている第三者コードの表示が含まれる（Mapbox / Evan Wallace / Mike Bostock）。
取得元: <https://github.com/maplibre/maplibre-gl-js/blob/v5.24.0/LICENSE.txt>

npm の依存は `package.json` を見ること。`devDependencies` は検査で使う道具だけで、
配信物には入らない。検査で使う Playwright は CI のときだけ入れており、
配信物にも `package.json` にも入らない。

## 5. 配っているデータ

`public/data/` に置いてあるものは、**ほとんどが他者のデータから作った**。
こちらが作ったのは「どう束ねたか」だけで、中身の権利は出典側にある。

⚠ **件数はここに書かない。** 取り込みのたびに変わるので、書くと必ず古くなる。
現在の件数は `docs/SPEC.md` を出どころとする。

⚠ **この表は `test/check.mjs` が `public/data/` の実体と突き合わせる。**
⚠ **載せ忘れも、消したデータの行が残ることも、機械が捕まえる**
（⚠ 実際に両方ずれていた。2026-08-22 に直した）。

| 置き場所 | 何 | 出どころ | 条件 |
|---|---|---|---|
| `data/landform.json` | 地形分類の凡例 | **国土地理院**（地理院地図の `style.js`） | 下記。⚠ **成因・災害リスクの文は地理院の記述そのまま** |
| `data/swale-legend.json` | 明治期の低湿地の凡例（14 区分） | **国土地理院**（[明治期の低湿地データ](https://www.gsi.go.jp/bousaichiri/lc_meiji_00001.html)） | 下記。⚠ **名称・解説文は出典の字のまま**。⚠ **要約しない**（掟 3） |
| `data/monument/` | 自然災害伝承碑（全国で 1 つの `all.json`） | **国土地理院**（`disaster_lore_all`） | 下記。今昔が、項目を選んで並べ直した。⚠ **碑の名前・災害名・種別は出典の字のまま**。⚠ **碑があることと被災は別**（画面がそう言う） |
| `data/muni.json` | 市区町村コードから名前を引く表 | **国土地理院**（地理院地図の `muni.js`） | 下記 |
| `data/town/` | いまの街の建物の、底の形と高さ | **国土交通省**「3D都市モデル（Project PLATEAU）」江東区・中央区・墨田区（2025年度） | 下記。公共データ利用規約（第1.0版）。今昔が、底の形と高さだけを取り出し、四角ごとに分けて加工した。建物の番号・名・用途・住所は入れていない |
| `data/walk.json` | 散歩道の目印の名前と位置 | **国土地理院**（[国土地理院最適化ベクトルタイル](https://github.com/gsi-cyberjapan/optimal_bvmap)の注記。2026-12-30 に取得） | 下記。今昔が選んで順を付け、名前と位置を一部直した（位置は国土地理院の空中写真を見て直した）。出典と、加工したことを画面にも出す |

### ⚠ 取り込むのは、商用利用できるデータだけ

⚠ **2026-08-22 の Owner 判断**（[ADR 0032](https://github.com/hidetzu/konjaku/blob/3d03bec4845ae5a3235ad62d43a9bb6ce47b4c30/docs/adr/0032-取り込むのは商用利用できるデータだけ.md)）。

⚠ **理由は「いつか稼ぐかもしれないから」ではない。**⚠ **いまの形と噛み合わないから。**

- ⚠ **非商用のデータは「複製物の再配布」を除いていることがある。**
  ⚠ 国土数値情報の旧約款はこう書いている（原文）:
  「（ｂ）『非商用』＝出典・加工者等表示のうえ、原著作者等の許諾上、
  **非商用目的のみでの利用（ただし複製物の再配布を除く）**が可能なもの」。
  ⚠ **konjaku は `public/data/` で配っている。**⚠ 無料で運営していても引っかかる
- ⚠ **あとから外すのが高い。**⚠ 共有カード・OGP・README まで届く（CLAUDE.md §6）

⚠ **迷ったら入れない。**⚠ 判定できるのは配布元で、こちらではない。
⚠ **入れたいときは、先に配布元へ問い合わせる**（約款自身が「不明な点は問い合わせよ」と書いている）。

⚠ **この規則は `test/check.mjs` が見張る。**⚠ 上の表の「条件」に
`非商用` のような語が入ったら落ちる。

### 国土地理院

実行時にも次を直接読んでいる（配っていない。利用者のブラウザが取りに行く）。

- 空中写真（年代別）／明治期の低湿地／地形分類（提供実験のベクトルタイル）／DEM（`dem5a`、`dem`、`dem_png`）
- 地図の下地（国土地理院最適化ベクトルタイル。読めないときは淡色地図）
- 住所検索（`msearch.gsi.go.jp`）

**下地は、利用者のブラウザが読んで、その場で描いている。**データは配っていない。
色・線の太さ・字の大きさと、出す字の種類は、今昔が選んだもの（`public/map/basemap-vector.js`）。
だから地図の画面には、最適化ベクトルタイルの名前と、加工したことを出す。
このタイルは試験公開で、置き場・構成・属性が予告なく変わることがある
（<https://github.com/gsi-cyberjapan/optimal_bvmap>。2026-12-30 に確認）。

条件:

- **出典表示が要る**（画面のフッターと根拠パネルに出している）
- **加工したときは、加工したことの表示が要る**
- 第三者が権利を持つレイヤーは、個別の条件を確認すること
- ⚠ 測量成果の利用のしかたによっては、**測量法上の手続きが要る場合がある**

利用規約:
<https://www.gsi.go.jp/kikakuchousei/kikakuchousei40182.html> /
<https://maps.gsi.go.jp/help/termsofuse.html>

⚠ **住所検索は公開 API ではない。** 主に地理院地図からの利用を想定した機能で、
仕様変更・停止がありうる（`docs/SPEC.md` §7）。

### 防災科学技術研究所 J-SHIS

`/deep` を開いたときに、次を直接読んでいる（配っていない。利用者のブラウザが取りに行く）。

- 表層地盤（V2）／確率論的地震動予測地図（2024 年版）。どちらも J-SHIS Web API

条件（J-SHIS利用規約。2026-12-19 に確認）:

- **転載・引用したときは、その旨と、出典元が J-SHIS であることの明示が要る**（第4条。
  `/deep` の地盤と揺れの節に出典を出している）
- ⚠ **表層地盤データの転載・引用には、「表層地盤データ記述ファイル規約」に記載された
  参考文献の引用も求められている**（第4条）。
  ⚠ **いま公開されている規約が載せているのは V3 の参考文献だけ**で、`/deep` が読む V2 のものは確認できていない
- 編集・加工した成果物は、頒布・譲渡・貸与できる。⚠ **販売を予定するときは問い合わせが要る**（第5条）
- ⚠ **地震動予測地図データを、そのまま複製して第三者に頒布・譲渡してはいけない**（第5条）

⚠ **Owner が決めた使い方**（hidetzu/konjaku#441）: 生の応答をそのまま第三者へ再配信しない。
必要な項目だけを使い、画面では今昔の文脈に加工して出す。

利用規約:
<https://www.j-shis.bosai.go.jp/agreement> /
<https://www.j-shis.bosai.go.jp/map/JSHIS2/data/DOC/DataFileRule/Z-RULES.pdf>

### 国土交通省 3D都市モデル（Project PLATEAU）

公共データ利用規約（第1.0版）。CC BY 4.0 でも使える。出典と、加工したことを書く。区ごとの資料の頁は `data/town/index.json` に在る。

出典: 「3D都市モデル（Project PLATEAU）」（国土交通省）を今昔が加工して作成

### OpenStreetMap

**ODbL**。© OpenStreetMap contributors。<https://www.openstreetmap.org/copyright>

⚠ 派生データベースを配るときは ODbL の継承条件がかかる。
`public/data/bl/` は OSM から作ったものなので、**ODbL が適用されるものとして扱う**。
⚠ 法的な区分（派生データベースか、生成物か）は**こちらで判断していない**。

### Wikidata

**CC0**。項目ごとの出典URLを画面に出している。

⚠ Wikidata は誰でも編集できる。**こちらは中身を保証しない**。
だから外から来た文字列は HTML として実行させない（`public/text/escape-html.js`）。

---

## ⚠ 分かっていないこと

このファイルは**法律の助言ではない**。

- 測量成果の再配布、有料での提供、商標の登録に踏み込む段階では、
  **対象データと提供のしかたを特定したうえで、専門家に確認すること**
- 上の区分は、いまの実装と各出典の公開条件を読んで整理したもので、
  **法的な判断を経ていない**
