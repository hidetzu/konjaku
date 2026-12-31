// 「取得の結末」を、画面に出す言葉にする、ただ1か所。
//
// ここに DOM も地図も無い。状態を渡すと字が返るだけ。
//   だから Node からそのまま呼べて、検査がブラウザを立てずに全組み合わせを回せる
//   （land-cover-classes.js / ground.js / verify.js と同じ作り）。
//
// なぜ切り出したか（2026-08-20 に実測）:
//   同じ字が 4 ファイルに散っていた。
//     「記録なし」      index.html / verify.js / share.js   … 3 か所
//     「判定できません」 index.html / verify.js / peel3d.js  … 5 か所
//   片方だけ直すと、同じ状態に 2 通りの言い方ができる。
//   実際に踏んでいる: 「まだ提供していない」に 2 通りあり、20 秒のあいだに
//     入れ替わっていた（prov.js の冒頭に記録があった。いまは git 履歴にしかない）。
//
// 持ち主の分担（docs/DOMAIN.md §5 が正。ここは在りかの索引）
//     ここ            取得の結末の語・空中写真の字・地形分類の言い換え（GROUND_GLOSS）
//     見出しの部品    見出しと 2 行目の字
//     answer.js       そのほかの、画面が共通で使う字
//     land-cover-classes.js        明治期の 14 区分
//     verify.js       年代の定義
//     application/nearby/find-nearby.js     災害の碑
//     saved-places.js        保存した場所の控え
//     when.js         時刻の言い方
//     land.js         同じ土地について「もう取ってあるもの」
//
// 2026-10-10 に直した。前は prov.js / peel3d.js / index.html の TOPWORD を
//   挙げていたが、どれも β 版（/peel）のもので、2026-09-01 の v0.1.0 取り込みで
//   落ちている（hidetzu/konjaku#438。docs/adr/0080）。
//
// 字面ではなく、状態の名前で呼ぶこと。
//   `words.meijiBadge(none)` のように状態を渡す。呼ぶ側で字を書かない。

// 取得の結末は 5 つ（docs/DOMAIN.md §3）。混ぜない。
//
//   ok          読めた                    … その値
//   ok かつ 0 件 読めて、該当が無い          … 「記録なし」
//   absent      その資料がこの土地を対象にしていない … 「整備対象外」
//   unreachable こちらが読めなかった        … 「読み込めませんでした」
//   notyet      こちらがまだ用意していない  … 「まだ提供していません」
//
// 「ok かつ 0 件」に「判定できません」を使わない。読めているのだから、「答えを出せなかった」ではない。
const S = {
  // 読めたうえで 0 件。「無い」ではなく「記録が無い」。資料の話に留める
  noRecord: "記録なし",
  // 答えを出せない。0 件とは別。混ぜると 0.0% を実測値として出してしまう
  cantTell: "判定できません",
};

// 「読めて 0 件」と「答えを出せない」を、1 つの語に潰さない。
// 根拠カードの明治期の行。index.html・verify.js・share.js が同じ字を書いていた
const meijiBadge = (none) => `明治期: ${none ? S.noRecord : S.cantTell}`;

// 読めていないものを「読んだ値」と言わない
const UNREAD = "読み込めませんでした";

// 人の手が入った地形（盛土・埋立・切土）だけを読めなかったとき。
//   黙ると、読めなかったのか、手が入っていないのかを見分けられない。
//   自然の地形は読めている。「地形分類を読めなかった」とは言わない。
const ARTIFICIAL_UNREAD = "盛土・埋立・切土のデータは、うまく読み込めませんでした。";

// ============================================================
// 地図に敷いた写真が届いていないときに、何と言うか
//
// 状態を決めるのは photo.js、置き方は画面。ここは字だけ。
//   fail    全部が落ちたのを観測した。理由は絵からは分からないので言わない
//   late    まだ分からない。「読み込めませんでした」と言わない
//   ほか    何も言わない（待つあいだに言うと、押すたびに光る）
const photoSay = (kind) => kind === "late" ? "この年代の写真は、まだ出ていません"
  : kind === "fail" ? "この年代の写真を読み込めませんでした" : "";

// 地図の右下の出典に出す、下地の元。加工して描いているときは、そう言うのが利用の条件。
const basemapCredits = { vector: "国土地理院最適化ベクトルタイルを加工して作成", raster: "国土地理院の淡色地図" };

// 昔の写真に重ねた名を、昔の名と間違えないように。出典の前に出す。
const photoLabelNote = "名前は、いまのもの";

/**
 * 地図の右下の出典を押すと開く板の行。いま見えている物を渡すと、書くべきことを上から順に全部返す。
 *   札の字と、一覧へのリンクは、いつも同じなので、画面の HTML が持つ。
 *   加工したと言うことは、利用の条件。札は言わないので、返した行を省かない。
 * @param {object} shown
 * @param {"vector" | "raster" | null} shown.basemap  見えている下地か、写真に重ねた名の元。どちらも無ければ null
 * @param {boolean} shown.showsPhoto  空中写真を敷いている。まだ届いていないあいだも
 * @param {boolean} shown.showsPhotoLabels  写真の上に、いまの名を重ねている
 * @param {boolean} shown.showsHeight  土地の高さの色が見えている
 * @returns {string[]}  名の断り、下地、写真、標高の順。1 つの資料が 1 行
 */
const describeMapCredit = ({ basemap, showsPhoto, showsPhotoLabels, showsHeight }) => {
  if (basemap !== null && !Object.hasOwn(basemapCredits, basemap)) throw new RangeError(`知らない下地: ${basemap}`);
  return [
    showsPhotoLabels ? photoLabelNote : "",
    basemap ? basemapCredits[basemap] : "",
    showsPhoto ? "国土地理院の空中写真" : "",
    showsHeight ? "国土地理院の標高タイルを加工して作成" : "",
  ].filter(Boolean);
};

// 住所検索の候補を出せないときの断り。相手が返した字は、画面に出さない。断られたときだけ、番号を言う。
const ADDRESS_UNREAD = {
  badResponse: "応答が一覧の形をしていません",
  timeout: "時間切れ",
  noConnection: "通信できません",
};
const addressNote = ({ state, errorCode, evidence }) => {
  if (state === "empty") return "その名前では見つかりませんでした";
  return evidence?.status >= 300 ? `サーバが ${evidence.status} を返しました` : ADDRESS_UNREAD[errorCode];
};

// ---- 土地の答えの文 ----
//
// 主語は「この土地は」に統一する（「この場所」は、別の物と読まれる）。
// 「もとは」を使わない（明治期の話と取り違えられる）。
// 成因と人工改変は行を分ける（1 行に混ぜると「もとから埋立地だった」に読める）。
// 原典の語をそのまま出す。意味は別の行（下の GROUND_GLOSS）が持ち、この行には混ぜない。
//
// 行で返す。1 本の文字列にして返すと、受け取る側が割り方を決めることになり、画面ごとに割れ方が変わる。
// em は区分名の強め方。強めるかどうかは見た目の話なので、呼ぶ側が決める。
const ground1Lines = (name, artificial, em) => {
  const b = em ?? ((s) => s);
  const out = [`この土地は ${b(name)}`];
  if (artificial) out.push(`人の手で ${b(artificial)} になっています`);
  return out;
};

// 1 本にまとめて読む相手（共有カードの文・読み上げ）のための形。行の作り方は上の 1 か所。ここは繋ぎ方だけを決める。
const ground1Text = (name, artificial) =>
  ground1Lines(name, artificial).join("。") + "。";

// ---- 区分名の、平易な補助説明 ----
//
// 押さなくても、答えの主語が読めるようにする（「旧水部」は、初めての人には意味が分からない）。
//
// 原典の置き換えではない。
//   原典は landform.json の why で、根拠パネルが出典つきで出す。消さない。
//   ここが持つのは意味だけ。厳密な定義・成因・災害リスクは持たない。
//   強めない・弱めない。原典が「比較的新しい」なら、ここも「比較的新しい」。短くするために断定へ寄せると、原典より強い主張になる。
//
// 1 行・18 字まで。2 行になると、答えより説明のほうが長くなる。
//   字数は検査が数える。
// 答えに出うる区分は全部持つ（36 区分）。
//   「分かりにくいものだけ」にすると、説明の有る無しの差が、利用者には意味を持って見える。
//   明治期の 14 区分（land-cover-classes.js）は、答えに出る区分ではない。
//     取りこぼしは check.mjs が landform.json と突き合わせて捕まえる。
const GROUND_GLOSS = {
  // ---- 詳細版（z14〜16 が整備されている土地） ----
  "山地斜面等":       "尾根や谷がつくる、傾斜の急な土地",
  "崖･段丘崖":        "山地や台地の縁の、極めて急な斜面",
  "地すべり地形":     "斜面が重力で滑り動いてできた土地",
  "台地･段丘":        "周囲より階段状に高い、平らな土地",
  "山麓堆積地形":     "山のふもとに土砂がたまってできた土地",
  "扇状地":           "谷の出口に土砂が扇状に広がった土地",
  "自然堤防":         "川沿いに土砂がたまり少し高い土地",
  "天井川等":         "周りの土地より高い位置を流れる川",
  "砂州・砂丘":       "波や風が運んだ砂がたまった高まり",
  "凹地・浅い谷":     "まわりよりわずかに低い、くぼんだ土地",
  "氾濫平野・海岸平野": "川や海が運んだ土砂でできた低い平地",
  "後背低地･湿地":    "周囲よりわずかに低い、泥の土地",
  "旧河道":           "かつて川が流れていた、低い土地",
  "落堀":             "洪水の水が地面をえぐってできたくぼ地",
  "河川敷･浜":        "川原や浜辺、岩礁にあたる土地",
  "水部":             "海や川、湖などの水面にあたる場所",
  "旧水部":           "かつて水面で、その後陸地にされた土地",
  "切土地":           "斜面を切り取って造成した土地",
  "農耕平坦化地":     "山などを切り開いて整地した農地",
  "干拓地":           "水面を堤防で仕切り、水を抜いた土地",
  "盛土地･埋立地":    "土を盛ったり、埋め立てたりした土地",
  "改変工事中":       "資料をつくった時点で工事中だった土地",
  // ---- 広い区分（詳細版が整備されていない土地。判定カードがそう名乗る） ----
  "山地":             "起伏の大きい尾根と谷からなる地形",
  "残丘状地形":       "周りから孤立して突き出た岩の高まり",
  "カルスト地形":     "雨水が石灰岩を溶かしてできた地形",
  "丘陵・小起伏地":   "起伏の小さい尾根と谷からなる地形",
  "火山地形（明瞭）": "火山がつくった、比較的新しい急斜面",
  "火山地形（やや不明瞭）": "侵食で削られた、比較的古い火山の斜面",
  "火山性丘陵":       "火山の土砂が侵食されてできた地形",
  "火山麓地形":       "火山の土砂がつくる、緩やかな斜面",
  "台地・段丘":       "隆起して、まわりより高くなった平地",
  "低地":             "水の流れがつくった、平らな低い土地",
  "砂丘":             "風が運んだ砂が小高く積もった地形",
  "湖":               "自然のはたらきでできた湖",
  "山地・丘陵":       "尾根と谷が続く地形",
  "火山地形":         "火山の噴出物や土砂でできた地形",
};
// 説明を途中で切ると、逆の意味や、いまのことの言い切りに読める区分名（字を大きくしたときに切れる）。
//   名前を増やすとき、切った形を読んで、変わるならここへ足す。
const GLOSS_WHOLE = new Set(["干拓地", "改変工事中", "地すべり地形", "天井川等", "凹地・浅い谷"]);
const glossCuttable = (name) => !!GROUND_GLOSS[name] && !GLOSS_WHOLE.has(name);

// 知らない区分名には、何も返さない。こちらで作らない。空なら、画面は補助説明の行そのものを置かない。
const groundGloss = (name) => GROUND_GLOSS[name] ?? "";

// 空中写真が残っているかを言う字。地図・読み物・verify.js の note が、ここだけを使う。
//   渡すのは { 残る, 読めず, 明治期 }。
//     残る    残っていた年代の数
//     読めず  読めなかった年代の数。1 つも確かめられなかったときは null（数を言えない）
//     明治期  明治期の地図を見せているか。見せていないのに「明治期の地図と」と言わない
//   返すのは { 見出し, ほか, 結び }。結び は見出しの終わりの、途中で折り返さない所（無ければ空）。ほかは、読めた年代を並べるとき、すぐそばに添える 1 行（要らなければ空）。
//   読めなかった年代が 1 つでもあれば「残っていません」と言わない。
const ending = "でした", PHOTO_UNREADABLE = `うまく読み込めません${ending}`;
const photo = ({ remaining = 0, failedCount = null, meiji: hasMeiji = false }) => {
  const others = remaining && failedCount ? `ほかの ${failedCount} 年代は、${PHOTO_UNREADABLE}` : "";
  if (remaining) return { others, ending: others && ending, heading: `${hasMeiji ? "明治期の地図と、" : ""}${remaining} 年代の空中写真が残っています`
    + (others && `。ほかの ${failedCount} 年代は、${PHOTO_UNREADABLE}`) };
  return { others, ending: failedCount === 0 ? "" : ending, heading: failedCount === 0 ? "この場所には、昔の空中写真が残っていません"
    : `昔の空中写真を、${PHOTO_UNREADABLE}` };
};
// 読み取りの記録の「空中写真」の行。行の名が「空中写真」なので、字では繰り返さない。
//   確かめた数に、読めなかった年代を入れない。1 年代も読めなければ「0 年代」と言わない。
const photoRecord = ({ remaining, failedCount, all }) => failedCount === all ? [PHOTO_UNREADABLE]
  : [`${remaining} 年代が残っていました（${all - failedCount} 年代を確かめました）`,
    ...(failedCount ? [`ほかの ${failedCount} 年代は、${PHOTO_UNREADABLE}`] : [])];

// 市区町村と町名を、住所の順につなぐ。片方だけなら、在るほう。どちらも無ければ空
const joinPlaceName = (placeName) => [placeName?.municipality, placeName?.town].filter(Boolean).join(" ");

export { joinPlaceName, photo, photoRecord, meijiBadge, UNREAD, ARTIFICIAL_UNREAD, photoSay, basemapCredits, photoLabelNote, describeMapCredit, addressNote,
  ground1Lines, ground1Text, GROUND_GLOSS, groundGloss, glossCuttable };
globalThis.KonjakuWords = { joinPlaceName, photo, photoRecord, meijiBadge, UNREAD, ARTIFICIAL_UNREAD, photoSay, basemapCredits, photoLabelNote, describeMapCredit, addressNote,
  ground1Lines, ground1Text, GROUND_GLOSS, groundGloss, glossCuttable };   // まだ import していない側のための橋
