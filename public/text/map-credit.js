// 地図と絵の右下に、いつも出す出典。字と、行き先。
//   その場で読み込む地理院タイルは、出典の字と、一覧へのリンクの両方が利用の条件。
//
// 環境: ブラウザと Node。import で読む

/** どの絵の上でも同じ物 @typedef {{ label: string, href: string }} Credit */
const tileCredit = Object.freeze({ label: "出典 国土地理院", href: "https://maps.gsi.go.jp/development/ichiran.html" });

/** 地図がいま見せている物の出典。何も見せていなければ null。 @param {{ hasPhoto: boolean, hasColors?: boolean, hasBase?: boolean }} shown @returns {Credit | null} */
const toMapCredit = ({ hasPhoto, hasColors = false, hasBase = false }) => (hasPhoto || hasColors || hasBase ? tileCredit : null);

export { tileCredit, toMapCredit };
