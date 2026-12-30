# 今昔 — この土地は、昔なんだったのか？

[![検査](https://github.com/hidetzu/konjaku/actions/workflows/check.yml/badge.svg?branch=main)](https://github.com/hidetzu/konjaku/actions/workflows/check.yml?query=branch%3Amain)

場所を選ぶと、その土地が昔なんだったかを、国土地理院などの資料と一緒に見せるウェブサービスです。

## コンセプト

街を歩いていて「ここ、昔は何だった？」と思ったら、その場で分かる。
気になった場所は残しておいて、あとから PC でじっくり読む。

**[今昔を開く](https://konjaku.hidetzu.work/)**

![今昔の画面](public/ogp.png)

## できること

- 地名や駅名で探す。地図を動かして選ぶ
- その場所が昔なんだったかを、見出しで読む
- 明治期の地図や、残っている年代の空中写真と見くらべる
- 「なぜそう言える？」で、読んだ資料と限界を確かめる
- 「深掘り」で、成り立ち、地盤と揺れ、近くの災害の記録まで読む
- 保存した場所を、合言葉で別の端末に共有する

資料を読めなかったときに、「無い」とは言いません。

## 見ている場所の扱い

保存した場所は、お使いの端末に残ります。サーバに置くのは、ほかの端末でも見るために、自分でボタンを押したときだけです。
Cookie は使いません。使われ方は、1 日で替わる印と一緒に数えていますが、座標も町名も記録に入れません。見ている場所は、次のところに届きます。

- **国土地理院** — 地図、写真、住所、町名を読むとき
- **防災科学技術研究所 J-SHIS** — 「深掘り」を開いたとき
- **重ねるハザードマップ（国土交通省）** — リンクを押したとき

調べた場所は、アドレス欄（URL）にも入ります。
その URL を開くと、配信元（Cloudflare）に届きます。こちらの記録には残りません。
くわしくは[プライバシーポリシー](https://konjaku.hidetzu.work/privacy)へ。

## もっと知る

- [仕様](docs/SPEC.md) — 何を言い、何を言わないか
- [次に作るもの](https://github.com/hidetzu/konjaku/milestones) — 次の版で変わることと、できたと言える条件
- [手を入れるときに](CONTRIBUTING.md) — 動かし方、Issue、PR
- [脆弱性の報告](SECURITY.md)

いまは **v0.3.0** です。コードは [MIT License](LICENSE)。
[データ](LICENSES.md)、[第三者のコード](THIRD_PARTY_NOTICES.md)、[名前とロゴ](TRADEMARKS.md)には、別の条件があります。
