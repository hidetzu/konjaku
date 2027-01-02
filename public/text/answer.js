// 画面が共通で使う字。資料の名、言えないわけ、成り立ちと明治期の見かたの答え、保存、共有など。
//   地図画面とくわしく画面の見出しは headline.js、地形の区分の説明と空中写真の字は words.js が持つ。
// DOM も地図も持たない。検査がブラウザ抜きで回せる。

// 出典の名前。見出しの上に小さく置き、「なぜそう言える？」の行の見出しと同じ語を使う。
//   2 つの資料が独立に同じことを言っているのが価値なので、出典を名乗らないと、見出しと 2 行目が同じことの繰り返しに読まれる。
import { NEARLY_CERTAIN, NEGLIGIBLE } from "../domain/land/ground.js";
import * as KonjakuWords from "./words.js";

const SOURCE = { meiji: "明治期の地図", landform: "いまの地形" };

// 文の終わりの、途中で折り返さない所。答えの 結び に入れて返し、画面は字を見て探さない。
const ending = "でした";

// 明治期が答えを出せない 3 つの状態。無い・区分が無い・読めなかったは別のことなので、字も分け、1 文にまとめない。
//   「作られていません」「対象の範囲の外です」は使わない。アプリが壊れている、アプリが対応していない、と読まれる。
//   資料がどこを対象にしているかの事実として言い、何の話かが字の中で閉じるように、主語を書く。
//   主語は置き場で替える。見出しは、ラベルが「明治期の地図」なので「この地図」。
//   答えの下の断りは、ラベルが「いまの地形」なので「明治期の地図」。「この地図」だと、背景に見えている地図やサイト全体に読まれる。
//   主語の入る所が状態ごとに違うので、文ごと持つ。
const MEIJI_NONE_PARTS = {
  absent:      (subject) => `このあたりは、${subject}の範囲の外です`,
  noClass:     (subject) => `${subject}では、この場所に色が付いていません`,
  unreachable: (subject) => `${subject}を、うまく読み込めません${ending}`,
  // 読み取れなかった。noClass（色が付いていません）と混ぜない。あちらは「無い」と言っている。
  //   内部語（区分を特定できず）は出さない。
  unmatched:   (subject) => `${subject}からは、この場所の区分を読み取れません${ending}`,
};
const meijiNone = (none, subject = "この地図") => MEIJI_NONE_PARTS[none]?.(subject) ?? "";
const absentEnding = (none) => none === "unreachable" || none === "unmatched" ? ending : "";
const MEIJI_NONE = Object.fromEntries(
  Object.keys(MEIJI_NONE_PARTS).map((k) => [k, meijiNone(k)]));

// くわしく画面の「この一帯は」で、割合を出せないときの字。割合を出せるときは ""。
//   area は、範囲の集計。tiles は { ok, absent, unreachable } の枚数。pixelCount に、線で描かれたもの（堤防）は入っていない。
//   読めないタイルが 1 枚でもあれば、割合を出さない。欠けた所に何があったかは分からず、割合がどれだけずれているかを言えない。
//   404 が混じっていても、読めないタイルがあるうちは「範囲の外です」と言わない。
const areaNote = ({ tiles: { ok, absent, unreachable }, pixelCount, lines, unknownColorCount }) => {
  if (unreachable) return ok
    ? `${meijiGapNote(ok)}。割合は出していません`
    : meijiNone("unreachable", SOURCE.meiji);
  if (pixelCount) return "";
  // 堤防だけが描かれている。地図は読めているので、「範囲の外です」「色が付いていません」とは言わない。
  //   色の無い所と 404 には、何も描かれていない。混じっていても「だけです」は本当。
  //   凡例に当てはまらない色が在るときは、ほかの何かが描かれている。「だけです」と言わず、割合の下と同じ字にする。
  if (lines.length)
    return (lines.length === 1 && !unknownColorCount && MEIJI_DRAWN_ONLY[lines[0].landCover.key]) || areaLineNote(lines);
  // 404 と、読めたが色の無いタイルが混じる所の字は、まだ決めていない
  if (absent) return meijiNone("absent", SOURCE.meiji);
  return unknownColorCount ? MEIJI_NONE.unmatched : MEIJI_NONE.noClass;
};

// 線で描かれたもの（kind: "structure"）を、描かれていると言う字。
//   地図は読めていて、そこに描かれている。「色が付いていません」とも「○○ でした」とも言わない。
//   土地の区分は推定しない。線の種類ごとに持つ（凡例で線型なのは、いまは堤防だけ）。
const MEIJI_DRAWN_PARTS = { "堤防": "では、この場所に堤防が描かれています" };
const meijiDrawn = (name, subject = "この地図") => MEIJI_DRAWN_PARTS[name] ? `${subject}${MEIJI_DRAWN_PARTS[name]}` : "";
const MEIJI_DRAWN = Object.fromEntries(
  Object.keys(MEIJI_DRAWN_PARTS).map((k) => [k, meijiDrawn(k)]));

// 「この一帯は」の範囲に、線で描かれたものがあるときの字。割合に入れていないことを、割合の下で言う。無ければ ""。
const MEIJI_DRAWN_AROUND = {
  levee: "堤防も描かれています。線なので、割合に入れていません。" };
// 範囲に描かれているのが、線だけのときの字。割合を出さない理由も言う。
const MEIJI_DRAWN_ONLY = {
  levee: "描かれているのは、堤防だけです。線なので、割合は出していません。" };
const areaLineNote = (lines) => lines.map(({ landCover }) => MEIJI_DRAWN_AROUND[landCover.key] ?? "").join("");
// くわしく画面が数える範囲（片側 600m × 400m）の広さ。替えるときは、両方を替える。
const AREA_SIZE = "約 1.2km × 0.8km";
// 割合を出したときの、下の断り。数えた広さを必ず書く。割合に入れていない所も、省いた区分も隠さない。
//   色の付いていない所と、地図の無い所（404）と、凡例に当てはまらない色は、別のこと。混ぜない
const areaCountNote = ({ lines, pixelCount, noClassCount, unknownColorCount, tiles }, { omittedCount, blank, minPercent }) =>
  `${AREA_SIZE} を数えた割合です。`
  + (blank === "shown" ? "色の付いていない所は、何も無かったという意味ではありません。" : blank === "omitted" ? `色の付いていない所は、${minPercent}% 未満なので省いています。` : "")
  + (omittedCount ? `${minPercent}% 未満の ${omittedCount} 区分は、省いています。` : "")
  + (tiles.absent ? "この地図が作られていない所は、数えていません。" : "")
  + (unknownColorCount && unknownColorCount * 100 >= (pixelCount + noClassCount + unknownColorCount) * minPercent ? "区分を読み取れない色の所は、数えていません。" : "")
  + areaLineNote(lines);

// 詳細版が整備されていない土地では、広い区分で答えている。
//   「〜していません」で始めると、サイト全体が対応していないと読まれる。このあたりの話だと先に言い、何が在るかで終える。
const COARSE_NOTE = "このあたりは、まだおおまかな区分しかありません";

// 並べた写真の下の断り。何が写っているかは、見る人が読む。
const PHOTO_NOTE = "何が写っているかは、調べていません。";

// いまの地形を言えないわけ。gap は "absent"（区分が無い）か "unread"（読めなかった）。
//   読めなかったときの字は、色の説明の断り（landformUnread）と同じ。読めない を true にして、重ねない。
const landformGap = (gap) => gap === "unread"
  ? { label: "", head: landformUnread(false), ending, failed: true, sub: "", note: "" }
  : { label: "", head: MAP.noLandClass, sub: "", note: "" };

// 国土地理院の区分名の名乗り。説明を大きく出したときに、下に小さく添える。
const landTerm = (landform) => `国土地理院の区分：${landform}`;

// 狭い幅の「成り立ち」の答え。いまの地形だけを言う（明治期の話は混ぜない）。
const landLines = ({ landform, isCoarseClass = false }) => {
  const gloss = KonjakuWords.groundGloss(landform);
  return { label: SOURCE.landform, head: gloss ? `ここは、${gloss}` : `ここは ${landform}`,
           canTruncate: KonjakuWords.glossCuttable(landform),
           sub: gloss ? landTerm(landform) : "", note: isCoarseClass ? COARSE_NOTE : "" };
};

// 区分の成り立ちと、起こりうること。t は toLandformView の返り。
//   文は国土地理院の記述そのもの。要約しない・言い換えない。
//   人工地形（盛土地･埋立地など）は別の資料なので、在るときだけ足す。読めなかったときは、そう言う
//   （自然の地形だけを出すと、手が入っていない土地に見える）。
//   risk は書かれていない区分がある。「無い」と言わず、「書かれていない」と言う。
//   返すのは { 種, 見出し, 文, 相手, 人工 }。人工は、人工地形の行だけ true。見出しの無いものは、こちらの断り。
//   人工地形の呼び名は 1 つ。名が分からないとき（読めなかったとき）は、かっこを付けない。
const humanMadeLabel = (name) => `人の手が入った土地${name ? `（${name}）` : ""}`;
const landStory = (t) => {
  const agencyName = "国土地理院";
  return [
    { type: "why", heading: "この土地の成り立ち", sentence: t.why, provider: agencyName },
    { type: "risk", heading: "起こりうること", sentence: t.risk, provider: agencyName },
    ...(t.artificial ? [
      { type: "why", heading: humanMadeLabel(t.artificial), sentence: t.artificialWhy, provider: agencyName, isArtificial: true },
      { type: "risk", heading: "そこで起こりうること", sentence: t.artificialRisk, provider: agencyName, isArtificial: true },
    ] : t.artificialUnread ? [{ type: "unread", sentence: KonjakuWords.ARTIFICIAL_UNREAD }] : []),
    { type: "none", sentence: !t.why && !t.risk ? "この区分には、成り立ちの説明が書かれていません"
      : !t.risk ? "この区分には、起こりうることが書かれていません" : "" },
  ].filter((r) => r.sentence);
};

// 狭い幅の「明治期」の答え。m は toLandCoverView の返り。
//   言い切れないときは、文が資料の名前を持つので、上の出典の行は出さない（同じ字が 2 回並ぶ）。
//   資料を読めなかったときは、読めない を true にする。凡例が、同じ断りを重ねないために使う。
//   nearestWater は、「ここ」に色が無いときの、いちばん近い昔の水面 { 方角, m }。言えないときは渡さない。
const oldWaterLine = ({ bearing, m }) => isTooClose(m)
  ? "すぐそばに、明治期の水面があります"
  : `${toward(bearing)}${roundDistance(m)}に、明治期の水面があります`;
const meijiLines = (m, nearestWater = null) => m?.kind === "area" && m.value
  ? { label: SOURCE.meiji, head: `ここは ${m.value} ${ending}`, ending, canTruncate: true, sub: "", note: "" }
  : m?.kind === "structure" ? { label: "", head: meijiDrawn(m.value, SOURCE.meiji), sub: "", note: "" }
  : { ...absentAnswer(m?.reason ?? "unreachable"), sub: nearestWater ? oldWaterLine(nearestWater) : "" };
const absentAnswer = (none) => ({ label: "", head: meijiNone(none, SOURCE.meiji), ending: absentEnding(none), failed: none === "unreachable", sub: "", note: "" });

// いま出している空中写真の名乗り。広い幅は画面に出す。狭い幅では、画面は年代の帯が示し、これは読み上げだけが言う。
const photoNow = (era) => `空中写真 ${era.label}${era.sub ? `（${era.sub}）` : ""}`;

// 明治期の地図の、画面に映る範囲に読めない所があるときの字。読 は、読めた枚数。
//   黙ると、色の無い所が「区分が無い」に見える。
const meijiGapNote = (loadedCount) => loadedCount ? `${SOURCE.meiji}の一部を、うまく読み込めませんでした` : meijiNone("unreachable", SOURCE.meiji);

// 「成り立ち」の色で、画面に映る範囲に読めない所があるときの字。isPartial は、読めた所も在るか。
const landformUnread = (isPartial) => isPartial ? "地形分類の一部を、うまく読み込めませんでした" : "地形分類を、うまく読み込めませんでした";

// 地図の画面の、場所の答えのほかの字。
const MAP = {
  guidance:   "地図を動かすと、その場所を調べます",
  loading:   "この場所を調べています",
  tryLater: "少し待って、もう一度お試しください",
  noLandClass: "この場所の地形は、まだ分類できていません",
  noPast: "この場所には、昔の地図も空中写真もありません",
  nothingNearby: "この近くに、災害の碑も土地の境目もありません",
  monumentsUnreadable: "災害の碑を、うまく読み込めませんでした",
  retry: "もう一度調べる",
  arrowKeys: "矢印キーで動きます",   // 広い幅だけ。地図の読み上げの名（index.html の aria-label）のあとに付ける
};

// 「なぜそう言える？」の表で、区分名のうしろに添える字。
//   表は、どの資料が何と言ったかの一覧なので、答えと同じ区分名でも出す。ほかの所では繰り返さない。
const WHY = {
  landform:     "（国土地理院）",
  // 行の名が「いまの地形」なので、何をかは言わない。鍵は toLandformView の state
  landformNone: { absent: "まだ分類できていません", unreachable: "読めませんでした" },
  entrySource: "（この答えの出どころ）",
};

// 保存一覧で、保存したときの明治期の区分を言う 1 行。
//   出典を名乗る。すぐ下にいまの地形の区分が並ぶので、名乗らないとどちらが昔の話か読めない。
//   区分が無ければ null。「無かった」とは言わない（控えていないだけ）。
//   名乗りと区分名を分けて返す。狭い画面では 1 行に収まらないので、区分名の途中でなく、名乗りのあとで折る。
const savedPast = (meiji) => typeof meiji === "string" && meiji
  ? { sourceLabel: `${SOURCE.meiji}では `, landClass: meiji } : null;

// 保存のボタンと、押した直後の 1 行。
//   同じ字を index.html（はじめの字）・saved.html・privacy.html も持つ。そろっているかは静的検査が見る。
//   読めなかったときの字は、地図・一覧・受け取り口の 3 つが使う。控えが壊れているときに「無い」「0 件」と言わない。
const SAVE = {
  name:     "保存",           // 押したあとも同じ字。残したかは、星の形と押した状態（aria-pressed）が言う
  done:   "この端末に保存しました",
  viewLink:   "保存した場所を見る →",
  removed: "保存した場所から外しました",
  restore:   "元に戻す",
  remove: "削除",           // 一覧の 1 件ごとに置く。押すと「外した」と「戻す」に替わる
  cannotSave: "この端末に保存できませんでした",
  cannotRemove: "この端末から外せませんでした",
  failed: "この端末に保存した場所を、読めませんでした",
  cannotRemember: "この端末には、保存できません（ブラウザの設定によります）。",
  // 送る・受け取るが、うまくいかなかったとき。先にあった控えは減っていない。
  asIs: "保存した場所は、そのままです。",
  // 受け取ったあと、一覧で言う 1 行。0 件のときも黙らない（「押したのに何も起きない」に見える）。
  received: ({ added, duplicated }) => added
    ? `${added} 件を足しました。` + (duplicated ? `${duplicated} 件は、もう保存してありました。` : "")
    : duplicated ? `${duplicated} 件とも、もう保存してありました。` : "足すものがありませんでした。",
};

// リンクを写したとき。地図の「この場所を共有」と、一覧の 2 つの口が使う。
// 「別の端末に共有」の板の字。押すと送るのは「合言葉で共有」だけで、開いただけでは何も送らない。
//   ボタンの名は /take・/privacy・/about の案内にも出る。同じ字であることは静的検査が見る。
//   「5 分」はサーバの既定（server/handoff.js の ttlSec）。同じ数であることも、静的検査が見る。
const SHARE = {
  name:         "別の端末に共有",
  byHandoffCode:   "合言葉で共有",
  handoffCodeHelp: "サーバに送り、5 分だけ使える合言葉を出します",
  byLink:   "リンクを送る",
  linkHelp: "サーバには送りません。長いリンクを、自分あてに送ります",
  copy:     "リンクをコピー",
  copied: "コピーしました",
  preparing:       "用意しています",
  address:       "別の端末で、この住所を開いて",
  insert:     "この合言葉を入れる",
  close:     "閉じる",
  // 1 分を切ったら、秒だけ
  remaining: (seconds) => `あと ${seconds >= 60 ? `${Math.floor(seconds / 60)} 分 ` : ""}${seconds % 60} 秒使えます`,
  reissued: "保存した場所が変わったので、新しい合言葉を出しました。",
  changed:   "保存した場所が変わりました。もう一度「合言葉で共有」を押してください。",
  expired:     "この合言葉は、時間を過ぎたので使えません。",
  cannotIssue:   "合言葉を出せませんでした。「リンクを送る」は使えます。",
  codeFailedNoLink: "合言葉を出せませんでした。保存した場所が多く、リンクでも渡せないので、少したってから、もう一度お試しください。",
  tooManyForLink: "保存した場所が多いので、リンクでは渡せません。合言葉をお試しください。",
  tooManyForBoth: "保存した場所が多いので、合言葉でもリンクでも渡せません。保存した場所は、この端末に残っています。",
};

const COPY = { done: "写しました", failed: "この端末では写せません" };

// いま出している場所が、どこから来たか。画面が板の 1 行目に出す字。
//   位置情報を求めていないのに「いまいる場所」と名乗らない。
//   既定だけ「まずは」を付ける。まだ何も選んでいない、と言うため。
//   名乗りは「送る」と同じ行に置くので、字数に上限がある。10 字でも、幅 320px では切れて「送る」まで潰れた。
//   長くするときは、320px で押すものごと入るかを先に測る（画面の検査が見ている）。
const WHERE = {
  default: "まずは東京・豊洲",
  link:    "共有リンクの場所",
  opened:  "リンクで開いた場所",   // 共有の印が無いリンク。だれかが共有したとは言えない
  map:     "地図から選んだ場所",
  search:  "検索した場所",
  here:    "いまいる場所",
  // 保存の一覧から開いたとき。計測に送る入口は、リンクと同じ。
  saved:   "保存した場所",
  // 覚えていた場所を出していて、選び方が現在地のとき。
  //   選んだのは前なので、いまもそこに居るとは言えない。計測に送る入口は、現在地と同じ。
  hereEarlier: "現在地で選んだ場所",
};

// 現在地が取れなかったときに、いま出ているのは何かを言う形。
//   出ている答えは消さない（画面が空になる）。かわりに、残っている答えがどこのものかを言い直す。
//   出どころを見ずに「東京・豊洲」と書くと、渋谷を見ている人に嘘を言う。
//   断りのあとに続く字なので、「まずは」を付けない。
const WHERE_STILL = {
  ...Object.fromEntries(Object.entries(WHERE).map(([k, name]) => [k, `${name}を表示しています`])),
  default: "東京・豊洲を表示しています",
};

// 現在地が取れなかったとき。断りと、いま出ているものを続ける。
const whereFailed = (from) => `現在地を取得できませんでした。${WHERE_STILL[from]}`;

// この一帯の地盤と揺れ（J-SHIS）。ここは字だけ。数で言わない境目は、借りる（ここで持ち直さない）。
const formatProbability = (v) => {
  if (v >= NEARLY_CERTAIN) return "ほぼ確実";
  if (v < NEGLIGIBLE) return "ごくわずか";   // 「無い」とは書かない
  return `${(v * 100).toFixed(v < 0.1 ? 1 : 0)}%`;
};

const intensityLevels = { lower5: "5弱", upper5: "5強", lower6: "6弱", upper6: "6強" };
const GROUND = {
  heading: "地盤と揺れ",
  // 範囲を字の中に入れる。240m 動くと区分の名前が変わる所がある。
  range: "防災科学技術研究所 J-SHIS の、この一帯（約 250m 四方）の値です。",
  microLandform: "微地形区分",
  amplification: "地盤の揺れやすさ（増幅率）",
  // 増幅率が何に対する比かを、出典の定義の言葉で言う。
  //   「危険／安全」の判定は作らない。読む足場だけを置く。
  amplificationScale: "工学的基盤に対する、地表の揺れの大きさの比です。1.0 が基準になります",
  valueWithReading: "揺れやすさの値と、読み方",
  // 期間と、何の確率かを見出しの中に入れる。「今後30年間に」だけでは何の話か分からない。
  forecast: "今後 30 年に、この強さの揺れが起きる見込み",
  intensity: (name) => `震度${intensityLevels[name]}以上`,
  // 低い値を「安全」と読ませない。この 2 文は削らない（一帯の値であることは、上の 範囲 が言う）。
  note: "少し離れると、別の区分になることがあります。"
      + "低い値も「揺れない」という意味ではありません。",
  // どの版を読んだかを出す。無いと、あとで突き合わせられない。版は ground.js の URL とそろえる
  credit: "出典 防災科学技術研究所 J-SHIS（表層地盤 V2 ／ 確率論的地震動予測地図 2024 年版）",
};

// 公式のハザードマップへ渡す。
//   洪水・津波・高潮・土砂災害は、今昔では判定しない。公式のほうが凡例も断りも整っている。
//   タイルの 200/404 で出し分けない。「404 だった＝その災害の想定が無い」に読まれる。
//   渡すのは、いま見ている場所だけ。何が出るかは、開いた先で読む。
const HAZARD = {
  viewLink: "洪水・津波・高潮・土砂災害を、公式のハザードマップで見る",
  suffix: "国土交通省の「重ねるハザードマップ」が、この場所で開きます。"
      + "想定の有無は、開いた先で確かめてください",
  // 座標のほかは何も渡さない。
  url: ({ lat, lon }) => `https://disaportal.gsi.go.jp/maps/index.html?ll=${lat},${lon}&z=15`,
};

// ---- 区分が変わるところ ----
// 「次に歩く」とは言わない。境目は 9m のことも 283m のこともあり、多くの土地ではすぐそこにある。どちらでも嘘にならない言い方にする。
//   ここは字だけ。距離はメートル、方角は 8 つのキーで受け取る。「すぐそば」の文と、数で言う文は、別々に 1 文ずつ持つ。
const BORDER = {
  // 「地面」とも「土地が変わる」とも言わない。向こうが水部のことがあり、水部は土地ではない。「境目がある」と言う。
  // 「確かめられる」までにする。何が見えるかは言えない（現地を見ていない）。
  sentence: (from, to) => `${from}と${to}の境目です`,
  directionText: ({ bearing, m }) => isTooClose(m) ? rightHere : `${toward(bearing)}${roundDistance(m)}`,
  failed: "土地の境目を、うまく読み込めませんでした",
  // 地図の画面は見出しを持たないので、1 行だけで意味が通ること。何が変わるのかを、その行が言う。
  //   くわしく画面は詳しい提示、地図の画面は気づきだけ。
  oneLine: ({ bearing, m, landClass }) => isTooClose(m)
    ? `すぐそばに、${landClass}との境目があります`
    : `${toward(bearing)}${roundDistance(m)}に、${landClass}との境目があります`,
  // 地図の上の区分の境目であって、現地の見た目の境目ではない。ここを落とすと「行けば何か見える」と読まれる。
  note: "地図の上で区分が変わる場所です。現地の見た目が変わるとは限りません。",
  credit: "出典 国土地理院「地形分類（ベクトルタイル提供実験）」",
};

// 距離の書き方。どの画面も、ここから引く。10m 単位まで。1km を超えたら km。
//   10m 単位に丸めると 0m になる近さは、数でも方角でも言わない。
//   所要時間は出さない（歩く速さも道のりも知らない）。
const rightHere = "すぐそば";
const isTooClose = (m) => m < 5;
//   文に入れるのは 距離の数。距離の字 は、それだけで出すとき。「すぐそば」を文に差し込まない（分けて 1 文ずつ持つ）。
//   995m からは、丸めると 1000m になるので「1.0km」。
const roundDistance = (m) => m >= 995 ? `${(m / 1000).toFixed(1)}km` : `${Math.round(m / 10) * 10}m`;
// 「○以内」の範囲は、測った距離ではなく、こちらで決めた数。ちょうどの km なら「5km」と言い、「5.0km」と言わない。
const roundRange = (m) => m >= 1000 && m % 1000 === 0 ? `${m / 1000}km` : roundDistance(m);
const formatDistance = (m) => isTooClose(m) ? rightHere : roundDistance(m);
// キーは、directionBetween が返す物
const bearingNames = { N: "北", NE: "北東", E: "東", SE: "南東", S: "南", SW: "南西", W: "西", NW: "北西" };
// 「東へ 」。距離の前に置く。知らないキーなら空にして、距離だけを言う
const toward = (direction) => Object.hasOwn(bearingNames, direction) ? `${bearingNames[direction]}へ ` : "";

// "2026-08-31" を「2026年8月31日」にする。Date を通すと、時差で前の日になる所が在る
const formatDate = (date) => { const [year, month, day] = date.split("-").map(Number); return `${year}年${month}月${day}日`; };

// 災害の碑を出すとき、必ず添える断り。地図の「近く」と読み物が、同じ字を使う。
const MONUMENT_NOTE = "碑があっても、この場所が被災したとは限りません。";
// 碑の名と災害の名は、国土地理院の字のまま。<br> は改行の印。消すと 2 つの文がつながるので、空白にする。
const withoutBreaks = (text) => text.replace(/<br>/g, " ").trim();
// 碑の、ほかの字。これも地図の「近く」と読み物が使う。
const MONUMENT = {
  // asOf は取り込んだ日。そのあとに登録された碑は、まだ知らない
  absent: ({ rangeM, asOf }) => `${roundRange(rangeM)}以内に、国土地理院に登録された碑はありません（${formatDate(asOf)}時点）`,
  builtYear: (year) => `碑が建てられたのは ${year} 年`,
  // 碑の説明の行。災害の名と、碑の建立年（災害の年ではない。混同させない）。後 は、災害の名に続ける字。
  description: (monument, after = "") => [withoutBreaks(monument.disasterName) + after,
    ...(monument.builtYear ? [MONUMENT.builtYear(monument.builtYear)] : [])],
  credit: "出典 国土地理院「自然災害伝承碑」",
};

// escape-html.js が届かなかったときの代わり。タグや属性になる字を取り除く（escape-html.js のように書き替えはしない）。
//   ここに置くのは、answer.js が無ければ、使う画面（top.js・deep.js・saved-page.js）も動かないから。
//   どちらも無いのに、字だけが出ることは無い。読むファイルも増えない。
const withoutMarkup = (v) => String(v ?? "").replace(/[&<>"']/g, "");

export { AREA_SIZE, withoutBreaks, landformUnread, landformGap, withoutMarkup, SOURCE, BORDER, MONUMENT_NOTE, MONUMENT, isTooClose, roundDistance, roundRange, formatDistance, bearingNames, toward, MEIJI_NONE, MEIJI_DRAWN, meijiNone, MEIJI_DRAWN_AROUND, MEIJI_DRAWN_ONLY, areaLineNote, areaCountNote, areaNote, COARSE_NOTE, PHOTO_NOTE, landTerm, landLines, humanMadeLabel, landStory, meijiLines, oldWaterLine, meijiGapNote, photoNow, MAP, WHY, savedPast, SAVE, SHARE, COPY, WHERE, WHERE_STILL, whereFailed, HAZARD, GROUND, formatProbability };
globalThis.KonjakuAnswer = { AREA_SIZE, withoutBreaks, landformUnread, landformGap, withoutMarkup, SOURCE, BORDER, MONUMENT_NOTE, MONUMENT, isTooClose, roundDistance, roundRange, formatDistance, bearingNames, toward, MEIJI_NONE, MEIJI_DRAWN, meijiNone, MEIJI_DRAWN_AROUND, MEIJI_DRAWN_ONLY, areaLineNote, areaCountNote, areaNote, COARSE_NOTE, PHOTO_NOTE, landTerm, landLines, humanMadeLabel, landStory, meijiLines, oldWaterLine, meijiGapNote, photoNow, MAP, WHY, savedPast, SAVE, SHARE, COPY, WHERE, WHERE_STILL, whereFailed, HAZARD,
  GROUND, formatProbability };   // まだ globalThis から引いている側（画面の検査）のための橋
