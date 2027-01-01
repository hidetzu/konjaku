// 地図と絵の右下に、いつも出す出典。
//   その場で読み込む地理院タイルは、出典の字と、一覧へのリンクの両方が利用の条件。
//
// 環境: ブラウザと Node。import で読む

/** どの絵の上でも同じ物。見た目は、使う画面の CSS */
const creditTag = '<a class="frame__cite" href="https://maps.gsi.go.jp/development/ichiran.html"'
  + ' target="_blank" rel="noopener"><span class="frame__citeText">出典 国土地理院</span></a>';

/** 地図がいま見せている物の出典。何も見せていなければ、空。 @param {{ hasPhoto: boolean }} shown */
const toMapCredit = ({ hasPhoto }) => (hasPhoto ? creditTag : "");

export { creditTag, toMapCredit };
