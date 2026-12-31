// 見出しと 2 行目の字を決める。v0.1.0 だけのもの。
//
// なぜ words.js に置かないか:
//   words.js は β 版から運んできたもので、36 区分の言い換え（GROUND_GLOSS）を持つ。
//   そこへ v0.1.0 だけの都合を書くと、区分の言い換えと画面の都合が同じ器に混ざる。
//   区分の言い換えは words.js から借りる。ここでは作らない。
//
// 何を決めるか:
//   名乗り「この土地は、昔なんだったのか？」に、いちばん大きい字で答える。
//   前は「確実性の高い順」だった（docs/adr/0030）。常に取れる地形分類が見出しで、
//   明治期はその下の小さい行だった。
//   実測（2026-08-30・利用者役 5 名中 3 名。実在の利用者ではない）:
//     春日部と軽井沢で「これは昔の答えではない」と読まれた。
//     春日部は「明治期は 田」を既に出していた。見出しでなかっただけ。
//   順を変えても、出典と確かさの扱いは弱めない。名乗りも変えない。
//
// DOM も地図も持たない。Node から呼べるので、検査がブラウザ抜きで回せる。
(function (g) {
  "use strict";

  // 出典の名前。見出しの上に小さく置き、「なぜそう言える？」の行の見出しと同じ語を使う。
  //   2 つの資料が独立に同じことを言っているのが価値なのに、
  //   出典を名乗らないと、見出しと 2 行目が「同じことの繰り返し」に読まれた
  //   （利用者役 5 名中 3 名。2026-08-31。実在の利用者ではない）。
  //   ラベルに出すと、見出しから出典名が抜けて短くなる。
  //   実測（375×667）: 豊洲の見出しが 2 行 → 1 行、カード 315 → 303px。
  const SOURCE = { meiji: "明治期の地図", landform: "いまの地形" };

  // 文の終わりの、途中で折り返さない所。答えの 結び に入れて返し、画面は字を見て探さない。
  const ending = "でした";

  // 明治期が答えを出せない 3 つの状態。混ぜない（docs/adr/0056）。
  //   1 文にまとめない。「取れなかった」と「無い」は別のこと。
  //   主語は上のラベル（明治期の地図）が補う。だから字の中で繰り返さない。
  //   同じ字を、見出しと「なぜそう言える？」の両方で使う。
  //   2 か所に別の字を持つと、片方だけ古くなる。
  //
  //   「作られていません」をやめた（2026-08-31。Owner 指示）。
  //   否定された動作は「まだ作っていない」「壊れている」に読まれる
  //   （利用者役 5 名中 2 名が「アプリが壊れているか、自分の通信のせいかと思った」）。
  //   資料が どこを対象にしているか の事実として言う。CLAUDE.md §4 が例に挙げている形。
  //   限界は消していない。順番と主語と時制だけを変えた（§4-1）。
  //
  //   さらに「対象の範囲の外です」もやめた（2026-09-01。Owner 指示）。
  //   仮想利用者 6 名中 3 名が、資料ではなくアプリ全体の話に読んだ
  //   （「ここでは使えません」「エラーっぽい」「このアプリで軽井沢を調べられない」）。
  //   「対象」の持ち主が、字の中に無かった。
  //
  //   3 つとも主語を「この地図」にした。上のラベル（明治期の地図）を受ける形。
  //   ラベルと字が親子になり、何の話かが字の中で閉じる。
  //   ラベルの語をそのまま繰り返さない（画面で同じ字が 2 回並ぶ）。
  //   3 つは別の字のまま（ADR 0056。無い・区分が無い・読めなかったは別）。
  //
  // 主語を差し替えられる形で持つ（2026-09-06。hidetzu/konjaku#495）。
  //   見出しに置くときは「この地図」。ラベルが「明治期の地図」と名乗っているので、
  //   語を繰り返さない。
  //   答えの下の断りに置くときは「明治期の地図」。ラベルが「いまの地形」に変わるので、
  //   「この地図」のままだと、背景に見えている地図のことだと読まれる。
  //   実測（2026-09-06・利用者役 3 名。実在の利用者ではない）: 3/3 が
  //   「この地図」をサイト全体のことだと最初に読んだ。主語を書いた案では 3 名とも迷わなかった。
  // 主語の入る所が状態ごとに違うので、文ごと持つ。
  const MEIJI_NONE_PARTS = {
    absent:      (subject) => `このあたりは、${subject}の範囲の外です`,
    noClass:     (subject) => `${subject}では、この場所に色が付いていません`,
    unreachable: (subject) => `${subject}を、うまく読み込めません${ending}`,
    // ⚠ **読み取れなかった**（2026-10-03。Owner が決めた字。`docs/adr/0109`）。
    //   ⚠ **`noClass`（色が付いていません）と混ぜない。**⚠ **あちらは「無い」と言っている。**
    //   ⚠ **こちらは「読み取れなかった」**（掟 §1。⚠ 取れなかった ≠ 無い）。
    //   ⚠ **内部語（区分を特定できず）は出さない。**
    unmatched:   (subject) => `${subject}からは、この場所の区分を読み取れません${ending}`,
  };
  const meijiNone = (none, subject = "この地図") => MEIJI_NONE_PARTS[none]?.(subject) ?? "";
  const absentEnding = (none) => none === "unreachable" || none === "unmatched" ? ending : "";
  const MEIJI_NONE = Object.fromEntries(
    Object.keys(MEIJI_NONE_PARTS).map((k) => [k, meijiNone(k)]));

  // 深掘りの「この一帯は」で、割合を出せないときの字。割合を出せるときは ""（2026-12-30。Owner 判断）。
  //   a は land.js の meijiArea の返り。tiles は { ok, absent, unreachable } の枚数。
  //   割 は land.js の 一帯の割合(a)。線で描かれたもの（堤防）は、分母に入っていない。
  //   読めないタイルが 1 枚でもあれば、割合を出さない。欠けた所に何があったかは分からず、
  //   割合がどれだけずれているかを言えない（枚数を添えても同じ）。
  //   404 が混じっていても、読めないタイルがあるうちは「範囲の外です」と言わない（掟 §1）。
  const areaNote = (a, shares) => {
    const { ok, absent, unreachable } = a.tiles;
    if (unreachable) return ok
      ? `${meijiGapNote(ok)}。割合は出していません`
      : meijiNone("unreachable", SOURCE.meiji);
    if (shares.denominator) return "";
    // 堤防だけが描かれている。地図は読めているので、「範囲の外です」「色が付いていません」とは言わない。
    //   色の無い所と 404 には、何も描かれていない。混じっていても「だけです」は本当。
    //   凡例に当てはまらない色が在るときは、ほかの何かが描かれている。「だけです」と言わず、割合の下と同じ字にする。
    if (shares.line.length)
      return (shares.line.length === 1 && !a.unknownPixels && MEIJI_DRAWN_ONLY[shares.line[0]]) || areaLineNote(shares.line);
    // 404 と、読めたが色の無いタイルが混じる所の字は、まだ決めていない。前の字のままにしてある
    if (absent) return MEIJI_NONE.absent;
    return a.unknownPixels ? MEIJI_NONE.unmatched : MEIJI_NONE.noClass;
  };

  // 線で描かれたもの（land.js の kind: "structure"）を、描かれていると言う字
  //   （2026-12-30。Owner が決めた字。docs/adr/0109 の追記）。
  //   地図は読めていて、そこに描かれている。「色が付いていません」とも「○○ でした」とも言わない。
  //   ⚠ 土地の区分は推定しない。線の種類ごとに持つ（凡例で線型なのは、いまは堤防だけ）。
  //   主語を差し替えられる形で持つのは、MEIJI_NONE と同じ理由。
  const MEIJI_DRAWN_PARTS = { "堤防": "では、この場所に堤防が描かれています" };
  const meijiDrawn = (name, subject = "この地図") => MEIJI_DRAWN_PARTS[name] ? `${subject}${MEIJI_DRAWN_PARTS[name]}` : "";
  const MEIJI_DRAWN = Object.fromEntries(
    Object.keys(MEIJI_DRAWN_PARTS).map((k) => [k, meijiDrawn(k)]));

  // 「この一帯は」の範囲に、線で描かれたものがあるときの字（2026-12-30。Owner が決めた字）。
  //   割合に入れていないことを、割合の下で言う。無ければ ""。
  const MEIJI_DRAWN_AROUND = {
    "堤防": "堤防も描かれています。線なので、割合に入れていません。" };
  // 範囲に描かれているのが、線だけのときの字（2026-12-30。Owner が決めた字）。割合を出さない理由も言う。
  const MEIJI_DRAWN_ONLY = {
    "堤防": "描かれているのは、堤防だけです。線なので、割合は出していません。" };
  const areaLineNote = (line) => line.map((name) => MEIJI_DRAWN_AROUND[name] ?? "").join("");

  // 詳細版が整備されていない土地では、広い区分で答えている（hidetzu/konjaku#495）。
  //   「整備されていないため」から書き始めない（CLAUDE.md §4-1）。
  //   実測（2026-09-06・利用者役 3 名。実在の利用者ではない）:
  //   3/3 が「〜していません」で始まる見出しを「サイト全体が対応していない」と読んだ。
  //   だから、このあたりの話だと先に言い、何が在るか（おおまかな区分）で終える。
  const COARSE_NOTE = "このあたりは、まだおおまかな区分しかありません";
  //   明治期の断りの後ろに並ぶときは、主語を替える。「このあたりは」が続くと、同じ話の繰り返しに読める。
  const COARSE_NOTE_NEXT = "いまの地形は、まだおおまかな区分しかありません";
  const joinNotes = (before, isCoarseClass) => !isCoarseClass ? before : before ? `${before}。${COARSE_NOTE_NEXT}` : COARSE_NOTE;

  // 並べた写真の下の断り。何が写っているかは、見る人が読む。
  const PHOTO_NOTE = "何が写っているかは、調べていません。";

  // 地形分類そのものが「昔の姿」を名指す区分か。明治期が無くても、見出しに使える。どの区分かは domain/land/display-keys.js。
  //   違いが出るのは、区分名を添えるとき（地図画面）だけ。添えない画面は表を読まないが、答えは同じ。
  const namesPast = (landform) => {
    const names = g.KonjakuLandformKeys, table = g.KonjakuDisplayKeys;
    return !!names && !!table && !!table.findLandDisplay(table.findDisplayKey(names.findLandformKey(landform)))?.namesPast;
  };

  // 順番は「問いへの近さ」。
  //   1 明治期に区分がある      「明治期、ここは 田 でした」
  //   2 地形分類が昔を名指す    その字をそのまま（新しく書かない）
  //   3 どちらも無い            なぜ無いかを、状態ごとに言い分ける
  //
  // meiji は { value } か { none }。null / undefined は「まだ来ていない」。
  //   来ていないうちは呼ばない（呼ぶ側が待つ）。ここで「取れなかった」に倒さない。
  // 2 行目は地形分類の成り立ち。見出しが地形分類そのもののときは重ねない。
  // 返すのは label / head / sub の 3 つ。label は出典の名前で、見出しの上に置く。
  //   2 行目は自分の出典を字の中に持つ（いまの地形は、…）ので、ラベルは付けない。
  //   両方にラベルを付ける版も測ったが、カードが 春日部で 337 → 372px になった。
  //   ラベル 1 つなら 豊洲 315 → 303px・軽井沢 280 → 268px で、むしろ縮む。
  // 区分名と、その説明は 1 対。割って置かない（hidetzu/konjaku#362。Owner 決定 1）。
  //   前は 2 行目が説明だけを言い、区分名（旧水部）は「なぜそう言える？」の中と凡例にしか無かった。
  //   実測（2026-09-02・main = 97df702・豊洲・375×667）: 説明が y413、区分名が y572。
  //   間に別の出典の答えが挟まり、7 名中 7 名が「同じことを何度も読んだ」と言った。
  //   添えると 2 行目が 1 行 → 2 行になり、カードが 19px 高くなる（375・320 の実測）。
  //   768 と 1280 では 1 行のまま。4 幅とも横スクロールは 0。
  //
  // 返す 出した は、カードが字として出した区分名。呼ぶ側が「なぜそう言える？」で
  //   繰り返さないために使う（Owner 決定 3）。ここで DOM は触らない。
  //
  // 区分名を添えるかは、呼ぶ側が決める（既定は添えない）。
  //   深掘り画面は「国土地理院の区分：旧水部」を別に持っているので、
  //   ここでも添えると、あちらで同じ区分名が 2 か所になる（この Issue と同じ問題を移すだけ）。
  //   実測（2026-09-02・豊洲・375×667）: 添えた版の /deep は 旧水部 が 2 枠に出た。
  const lines = ({ landform, meiji, isCoarseClass = false }, { shouldIncludeClassName = false } = {}) => {
    const gloss = g.KonjakuWords.groundGloss(landform);
    // 見出しを「…」で切ってよいのは、切ると言ったときだけ。読めない・分からないを言う字は、何も言わないので切られない。
    const canTruncate = g.KonjakuWords.glossCuttable(landform);
    const formation = !gloss ? ""
      : shouldIncludeClassName ? `${SOURCE.landform}は ${landform}（${gloss}）`
      : `${SOURCE.landform}は、${gloss}`;
    // ⚠ **代表回答に使えるのは「面の分類」だけ**（2026-10-03。`docs/adr/0109`）。
    //   ⚠ **線型（堤防）は、⚠ 土地が何だったかの答えではない**（⚠ 公式の凡例で「線型データ」）。
    //   ⚠ **読み取れなかったとき（unmatched）も、⚠ ここには来ない。**
    //   ⚠ **`kind` は land.js が決める。**⚠ **ここで生の返りを解釈しない。**
    if (meiji && meiji.kind === "area" && meiji.value)
      return { label: SOURCE.meiji, head: `ここは ${meiji.value} ${ending}`, ending, canTruncate: true, sub: formation, note: joinNotes("", isCoarseClass),
               shownNames: shouldIncludeClassName && formation ? [meiji.value, landform] : [meiji.value] };
    // 地形分類そのものが昔を名指す。出典は 2 行目と同じなので、ラベルはそちらに任せない。
    //   見出しが地形分類の字そのものなので、ラベルもそう名乗る。
    //   ⚠ ここは見出しが説明そのもので、区分名を字として出していない。
    //     だから 出した は空。区分名は「なぜそう言える？」が名乗る（消さない）。
    // ⚠ **明治期の限界は、⚠ どの見出しでも同じところに置く**（2026-10-03。`docs/adr/0109` の残件）。
    //   ⚠ **前は、⚠ ここ（昔を名指す区分）だけ断りを出していなかった。**
    //   ⚠ **読み取れなかったことが、⚠ 画面のどこにも出なかった**（掟 §1）。
    //   ⚠ **理由はどこにも書かれていなかった**（⚠ `docs/adr/0101` は「変えていない」とだけ）。
    //   ⚠ **下の枝と同じ字・同じ場所にする。**⚠ **同じ事実を答える判断を 2 通りに分けない。**
    // 線（堤防）が描かれている所でも、同じ所で言う（2026-12-30。Owner が決めた字）。
    //   黙ると、明治期の地図を読めているのに、何も分からなかったように見える。
    const meijiNote = meiji && meiji.kind === "structure"
      ? meijiDrawn(meiji.value, SOURCE.meiji) : meijiNone(meiji && meiji.reason, SOURCE.meiji);
    if (namesPast(landform))
      return { label: SOURCE.landform, head: `ここは、${gloss}`, canTruncate: canTruncate, sub: "",
               note: joinNotes(meijiNote, isCoarseClass), shownNames: [] };

    // 3 どちらも無い。
    //   2026-09-06 に、ここだけ順番を入れ替えた（Owner 判断。hidetzu/konjaku#495）。
    //   前は「なぜ無いか」を見出しにしていた。地形分類は読めていて 2 行目に出ているのに、
    //   いちばん大きい字が「含んでいません」だった。
    //   実測（2026-09-06・利用者役 3 名。実在の利用者ではない）:
    //     3/3 が「サイト全体がこの場所に対応していない」と読み、2 名が「閉じそうになった」。
    //     順を入れ替えた案を、3 名とも 1 位に選んだ。
    //   ⚠ 無いことは消さない（CLAUDE.md §1）。主語を付けて、答えの下へ移すだけ。
    if (gloss)
      return { label: SOURCE.landform,
               head: shouldIncludeClassName ? `ここは ${landform}（${gloss}）` : `ここは、${gloss}`, canTruncate: canTruncate,
               sub: "", note: joinNotes(meijiNote, isCoarseClass),
               shownNames: shouldIncludeClassName ? [landform] : [] };
    // 地形分類も読めていない。言えるのは、なぜ無いかだけ。
    return { label: SOURCE.meiji, head: MEIJI_NONE[meiji && meiji.reason] ?? "", ending: absentEnding(meiji && meiji.reason), sub: "", note: joinNotes("", isCoarseClass),
             shownNames: [] };
  };

  // いまの地形を言えないわけ。gap は "absent"（区分が無い）か "unread"（読めなかった）。
  //   読めなかったときの字は、色の説明の断り（landformUnread）と同じ。読めない を true にして、重ねない。
  const landformGap = (gap) => gap === "unread"
    ? { label: "", head: landformUnread(false), ending, failed: true, sub: "", note: "" }
    : { label: "", head: MAP.noLandClass, sub: "", note: "" };
  // そのときの見出し。明治期の地図の区分が在ればそれを出し、地形のことは下で言う。無ければ、読めなかった資料の名か、区分が無いこと。
  //   「この場所を調べられない」とは言わない。写真や碑は、読めて出ていることがある。
  const linesWithoutLandform = (gap, meiji) => {
    const landform = landformGap(gap);
    if (meiji?.kind === "area" && meiji.value) return { ...lines({ landform: null, meiji }), note: landform.head };
    if (meiji && meiji.reason !== "unreachable") return landform;
    return gap === "unread" ? { ...landform, head: MAP.failed, failed: false }
      : { ...landform, note: meijiNone("unreachable", SOURCE.meiji) };
  };

  // 国土地理院の区分名の名乗り。説明を大きく出したときに、下に小さく添える。
  const landTerm = (landform) => `国土地理院の区分：${landform}`;

  // 狭い幅の「成り立ち」の答え。いまの地形だけを言う（明治期の話は混ぜない）。
  const landLines = ({ landform, isCoarseClass = false }) => {
    const gloss = g.KonjakuWords.groundGloss(landform);
    return { label: SOURCE.landform, head: gloss ? `ここは、${gloss}` : `ここは ${landform}`,
             canTruncate: g.KonjakuWords.glossCuttable(landform),
             sub: gloss ? landTerm(landform) : "", note: joinNotes("", isCoarseClass) };
  };

  // 区分の成り立ちと、起こりうること。t は land.js の landform。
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
      ] : t.artificialUnread ? [{ type: "unread", sentence: g.KonjakuWords.ARTIFICIAL_UNREAD }] : []),
      { type: "none", sentence: !t.why && !t.risk ? "この区分には、成り立ちの説明が書かれていません"
        : !t.risk ? "この区分には、起こりうることが書かれていません" : "" },
    ].filter((r) => r.sentence);
  };

  // 狭い幅の「明治期」の答え。m は land.js の meijiAnswer。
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
    failed: `昔の土地の資料を、うまく読み込めません${ending}`,   // 地形分類も、明治期の地図も
    tryLater: "少し待って、もう一度お試しください",
    noLandClass: "この場所の地形は、まだ分類できていません",
    nothingNearby: "この近くに、災害の碑も土地の境目もありません",
    monumentsUnreadable: "災害の碑を、うまく読み込めませんでした",
    retry: "もう一度調べる",
    arrowKeys: "矢印キーで動きます",   // 広い幅だけ。地図の読み上げの名（index.html の aria-label）のあとに付ける
  };

  // 「なぜそう言える？」の表で、区分名のうしろに添える字（2026-12-30。Owner 判断）。
  //   表は、どの資料が何と言ったかの一覧なので、答えと同じ区分名でも出す。ほかの所では繰り返さない。
  const WHY = {
    landform:     "（国土地理院）",
    entrySource: "（この答えの出どころ）",
  };

  // 保存一覧で、保存したときの明治期の区分を言う 1 行（2026-11-21。Owner 判断。`docs/adr/0122`）。
  //   出典を名乗る。すぐ下にいまの地形の区分が並ぶので、名乗らないとどちらが昔の話か読めない
  //   （「ここは 田 でした」と「氾濫平野・海岸平野」が並ぶ）。
  //   区分が無ければ null。⚠ 「無かった」とは言わない（控えていないだけ）。
  //   ⚠ 名乗りと区分名を分けて返す。⚠ 320px では 1 行に収まらない
  //     （実測 2026-11-21: 使える幅 178px に対し、「河川・湖沼・海面」の行は 211px）。
  //     ⚠ 折り返すなら名乗りのあとで折り、⚠ 区分名の途中では折らない（画面がそう組む）。
  const savedPast = (meiji) => typeof meiji === "string" && meiji
    ? { sourceLabel: `${SOURCE.meiji}では `, landClass: meiji } : null;

  // 保存のボタンと、押した直後の 1 行（2026-12-30。Owner 判断）。
  //   同じ字を index.html（はじめの字）・saved.html・privacy.html も持つ。そろっているかは静的検査が見る。
  //   読めない は、地図・一覧・受け取り口の 3 つが使う。控えが壊れているときに「無い」「0 件」と言わない。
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
  };

  // リンクを写したとき。地図の「この場所を共有」と、一覧の 2 つの口が使う。
  // 「別の端末に共有」の板の字。押すと送るのは「合言葉で共有」だけで、開いただけでは何も送らない。
  //   ボタンの名は /take・/privacy・/about の案内にも出る。同じ字であることは静的検査が見る。
  //   「5 分」はサーバの既定（handoff.js の ttlSec）。同じ数であることも、静的検査が見る。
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
  //   前は、どの場合でも「いまいる場所」と書いていた。
  //   実測（2026-09-02・本番）: 初回・共有リンク・地図を動かしたあとの 3 通りとも
  //   同じ字が出ていた。位置情報は 1 度も求めていないのに、いる場所だと名乗っていた。
  //   取れなかったことと、そこに居ることを取り違えさせない。
  //
  //   既定だけ「まずは」を付ける。まだ何も選んでいない、と言うため。
  //
  //   名乗りは、送ると同じ行に置く。だから字数に上限がある（測ったときは、保存も同じ行だった）。
  //   実測（2026-09-02・豊洲・暗い色み）: 器は 375px で 177px・320px で 131px。
  //   一度「まずは東京・豊洲を表示しています」（16 字 192px）にしたが、
  //   375 / 344 / 320 の 3 幅とも切れた（「…表示して…」）。
  //   行を分ける形も測ったが、320 と 344 で 3 手の帯と板が 8px 重なり、
  //   送ると保存が上下に割れた。だから字のほうを短くしている。
  //   「共有されたリンクの場所」（11 字 132px）も同じ理由で 320px に入らず、縮めた。
  //   「まずは東京・豊洲から」（10 字 120px）も、320px で 1px 足りずに切れた。
  //   そのとき「送る」まで一緒に潰れた（行 278px ＝ 名乗り 120 ＋ 66 ＋ 71 ＋ 印と隔て 20）。
  //   ここを長くするときは、320px で押すものごと入るかを先に測る（実描画が見ている）。
  const WHERE = {
    default: "まずは東京・豊洲",
    link:    "共有リンクの場所",
    map:     "地図から選んだ場所",
    search:  "検索した場所",
    here:    "いまいる場所",
    // 保存の一覧から開いたとき。開き方はリンクと同じなので、出どころの名前ではなく、字だけの鍵。
    saved:   "保存した場所",
    // 覚えていた場所を出していて、選び方が現在地のとき（docs/adr/0125）。
    //   選んだのは前なので、いまもそこに居るとは言えない。出どころの名前ではなく、字だけの鍵。
    kept:    "現在地で選んだ場所",
  };

  // 現在地が取れなかったときに、「では、いま出ているのは何か」を言う形。
  //   出ている答えは消さない（2026-09-02。Owner 判断）。消すと画面が空になる。
  //   かわりに、残っている答えがどこのものかを、その場で言い直す。
  //   地図は動いていないので、出どころは変わっていない。
  //   出どころを見ずに「東京・豊洲」と書くと、渋谷を見ている人に嘘を言う。
  //   断りのあとに続く字なので、こちらは「まずは」を付けない。
  const WHERE_STILL = {
    ...Object.fromEntries(Object.entries(WHERE).map(([k, name]) => [k, `${name}を表示しています`])),
    default: "東京・豊洲を表示しています",
  };

  // 現在地が取れなかったとき。断りと、いま出ているものを続ける。
  const whereFailed = (from) => `現在地を取得できませんでした。${WHERE_STILL[from]}`;

  // この一帯の地盤と揺れ（J-SHIS）。数と意味は ground.js が持ち、ここは字だけ。
  //
  //   丸めると 0% になる値がある。軽井沢の震度6強以上は 0.000261 で、
  //   小数第 1 位で丸めると 0.0%。「0%」は「起きない」と読まれる。だから数にしない。
  //   同じ理由で 99.5% 以上も「100%」にしない。
  //   境目は ground.js が持つ（ここで持ち直さない）。
  const formatProbability = (v) => {
    const G = g.KonjakuGround;
    if (v >= G.nearlyCertain) return "ほぼ確実";
    if (v < G.negligible) return "ごくわずか";   // 「無い」とは書かない
    return `${(v * 100).toFixed(v < 0.1 ? 1 : 0)}%`;
  };

  const intensityLevels = { T30_I45_PS: "5弱", T30_I50_PS: "5強", T30_I55_PS: "6弱", T30_I60_PS: "6強" };
  const GROUND = {
    heading: "地盤と揺れ",
    // 範囲を字の中に入れる。実測（2026-09-02）で、240m 動くと区分の名前が変わった。
    range: "防災科学技術研究所 J-SHIS の、この一帯（約 250m 四方）の値です。",
    microLandform: "微地形区分",
    amplification: "地盤の揺れやすさ（増幅率）",
    // 増幅率が何に対する比かを、出典の定義の言葉で言う（hidetzu/konjaku#362 の読み直し・論点2）。
    //   利用者役 5 名中 2 名が「2.26 が大きいのか小さいのか分からない」と言った。
    //   こちらで「危険／安全」の判定は作らない。読む足場だけを置く。
    amplificationScale: "工学的基盤に対する、地表の揺れの大きさの比です。1.0 が基準になります",
    valueWithReading: "揺れやすさの値と、読み方",
    // 期間と、何の確率かを見出しの中に入れる。「今後30年間に」だけでは何の話か分からない。
    forecast: "今後 30 年に、この強さの揺れが起きる見込み",
    intensity: (key) => `震度${intensityLevels[key]}以上`,   // key は ground.js の 段
    // 低い値を「安全」と読ませない。この 2 文は削らない（一帯の値であることは、上の 範囲 が言う）。
    note: "少し離れると、別の区分になることがあります。"
        + "低い値も「揺れない」という意味ではありません。",
    // どの版を読んだかを出す。無いと、あとで突き合わせられない。版は ground.js の URL とそろえる
    credit: "出典 防災科学技術研究所 J-SHIS（表層地盤 V2 ／ 確率論的地震動予測地図 2024 年版）",
    // 取れなかったとき。「無い」と言わない（docs/adr/0056 と同じ 3 状態）。
    absent: {
      soil: "この資料は、この場所の地盤を含んでいません",
      forecast: "この資料は、この場所の揺れの見込みを含んでいません",
    },
    failed: {
      soil: "この資料を、うまく読み込めませんでした",
      forecast: "この資料を、うまく読み込めませんでした",
    },
  };

  // 公式のハザードマップへ渡す（hidetzu/konjaku#446。2026-09-03。Owner 判断。docs/adr/0090）。
  //   洪水・津波・高潮・土砂災害は、今昔では判定しない。公式のほうが凡例も断りも整っている。
  //   ⚠ タイルの 200/404 で出し分けない（Owner 判断）。
  //     出し分けると「404 だった＝その災害の想定が無い」に読まれる。
  //     取れなかったことと、想定が無いことは別（掟 §1）。だから、その地点で何が出るかは言わない。
  //   ⚠ 渡すのは、いま見ている場所だけ。何が出るかは、開いた先で読む。
  const HAZARD = {
    viewLink: "洪水・津波・高潮・土砂災害を、公式のハザードマップで見る",
    suffix: "国土交通省の「重ねるハザードマップ」が、この場所で開きます。"
        + "想定の有無は、開いた先で確かめてください",
    // β 版が渡していた形と同じ（z=15）。座標のほかは何も渡さない。
    url: ({ lat, lon }) => `https://disaportal.gsi.go.jp/maps/index.html?ll=${lat},${lon}&z=15`,
  };

  // ---- 区分が変わるところ（2026-09-05。v0.3.0）----
  // ⚠ **「次に歩く」とは言わない。** 実測（2026-09-04・17 地点）で 9〜283m・中央値 100m。
  //   ⚠ 多くの土地で、境目はすぐそこにある。「歩いて向かう場所」ではない。
  //   ⚠ **9m でも 283m でも嘘にならない言い方にする**（2026-09-05。Owner 判断）。
  //
  // ⚠ **ここは Display。** 距離と方角は Domain（border.js）が出す。ここは字だけ。
  //   距離はメートル、方角は 8 つのキーで受け取る。「すぐそば」の文と、数で言う文は、別々に 1 文ずつ持つ。
  const BORDER = {
    // ⚠ **「地面」とも「土地が変わる」とも言わない**（2026-09-05。Owner 指摘）。
    //   ⚠ 向こうが「水部」のことがある（実測: 春日部 20m 北東・豊洲 140m 北）。
    //   ⚠ 水部は土地ではない。「土地が水部に変わる」は、日本語として矛盾する。
    //   ⚠ 「変わる」ではなく「境目がある」と言う。散歩中の画面（/）と同じ形にそろえた。
    // ⚠ **「確かめられる」までにする。** 何が見えるかは言えない（現地を見ていない）。
    sentence: (from, to) => `${from}と${to}の境目です`,
    directionText: ({ bearing, m }) => isTooClose(m) ? rightHere : `${toward(bearing)}${roundDistance(m)}`,
    // 読み物の「近くにあるもの」で、番号のとなりに出す短い名。
    name: (to) => `${to}との境目`,
    failed: "土地の境目を、うまく読み込めませんでした",
    // ⚠ **散歩中の画面（`/`）は、⚠ 見出しを持たない**（2026-09-05。Owner 判断）。
    //   ⚠ **1 行だけで意味が通ること。**⚠ **何が変わるのかを、⚠ その行が言う。**
    //   ⚠ **`/deep` は詳しい提示、⚠ `/` は気づきだけ**（⚠ 役割を分ける）。
    //
    // ⚠ **「土地が 水部 に変わります」はやめた**（2026-09-05。Owner 指示）。
    //   ⚠ **水部は土地ではない。**⚠ **日本語として矛盾していた。**
    //   ⚠ **見出しから「地面」を外したのと同じ問題が、⚠ 文の中に残っていた。**
    //   ⚠ **「変わる」ではなく「境目がある」と言う。**⚠ **主語を土地にしない。**
    oneLine: ({ bearing, m, landClass }) => isTooClose(m)
      ? `すぐそばに、${landClass}との境目があります`
      : `${toward(bearing)}${roundDistance(m)}に、${landClass}との境目があります`,
    // ⚠ **地図の上の区分の境目**であって、現地の見た目の境目ではない。
    //   ⚠ ここを落とすと「行けば何か見える」と読まれる。
    note: "地図の上で区分が変わる場所です。現地の見た目が変わるとは限りません。",
    credit: "出典 国土地理院「地形分類（ベクトルタイル提供実験）」",
  };

  // 距離の書き方。どの画面も、ここから引く。⚠ **10m 単位まで。**⚠ 1km を超えたら km。
  //   10m 単位に丸めると 0m になる近さは、数でも方角でも言わない（2026-12-30。Owner 判断）。
  //   ⚠ **所要時間は出さない**（実測していない。⚠ 歩く速さも道のりも知らない）。
  const rightHere = "すぐそば";
  const isTooClose = (m) => m < 5;
  //   文に入れるのは 距離の数。距離の字 は、それだけで出すとき。「すぐそば」を文に差し込まない（分けて 1 文ずつ持つ）。
  //   995m からは、丸めると 1000m になるので「1.0km」。
  const roundDistance = (m) => m >= 995 ? `${(m / 1000).toFixed(1)}km` : `${Math.round(m / 10) * 10}m`;
  // 「○以内」の範囲は、測った距離ではなく、こちらで決めた数。ちょうどの km なら「5km」と言い、「5.0km」と言わない。
  const roundRange = (m) => m >= 1000 && m % 1000 === 0 ? `${m / 1000}km` : roundDistance(m);
  const formatDistance = (m) => isTooClose(m) ? rightHere : roundDistance(m);
  // キーは、domain/displacement.js の directionBetween が返す物
  const bearingNames = { N: "北", NE: "北東", E: "東", SE: "南東", S: "南", SW: "南西", W: "西", NW: "北西" };
  // 「東へ 」。距離の前に置く。知らないキーなら空にして、距離だけを言う（版を戻した直後は、開いたままの画面に前の部品が届き、番号が来る）
  const toward = (direction) => Object.hasOwn(bearingNames, direction) ? `${bearingNames[direction]}へ ` : "";

  // 災害の碑を出すとき、必ず添える断り。地図の「近く」と読み物が、同じ字を使う。
  const MONUMENT_NOTE = "碑があっても、この場所が被災したとは限りません。";
  // 碑の、ほかの字。これも地図の「近く」と読み物が使う。
  const MONUMENT = {
    fromHere: (m) => isTooClose(m) ? rightHere : `ここから ${roundDistance(m)}`,
    absent: (rangeM) => `${roundRange(rangeM)}以内に、この資料の碑はありません`,
    builtYear: (year) => `碑が建てられたのは ${year} 年`,
    // 碑の説明の行。災害の名と、碑の建立年（災害の年ではない。混同させない）。後 は、災害の名に続ける字。
    //   災害の名の <br> は改行の印。消すと 2 つの文がつながるので、空白にする。
    description: (monument, after = "") => [monument.disasterName.replace(/<br>/g, " ").trim() + after,
      ...(monument.builtYear ? [MONUMENT.builtYear(monument.builtYear)] : [])],
    credit: "出典 国土地理院「自然災害伝承碑」",
  };

  // esc.js が届かなかったときの代わり。タグや属性になる字を取り除く（esc.js のように書き替えはしない）。
  //   ここに置くのは、answer.js が無ければ、使う画面（top.js・deep.js・saved-page.js）も動かないから。
  //   どちらも無いのに、字だけが出ることは無い。読むファイルも増えない。
  const withoutMarkup = (v) => String(v ?? "").replace(/[&<>"']/g, "");

  g.KonjakuAnswer = { landformUnread, landformGap, linesWithoutLandform, withoutMarkup, SOURCE, BORDER, MONUMENT_NOTE, MONUMENT, isTooClose, roundDistance, roundRange, formatDistance, bearingNames, toward, MEIJI_NONE, MEIJI_DRAWN, meijiNone, MEIJI_DRAWN_AROUND, MEIJI_DRAWN_ONLY, areaLineNote, areaNote, COARSE_NOTE, COARSE_NOTE_NEXT, PHOTO_NOTE, lines, landTerm, landLines, humanMadeLabel, landStory, meijiLines, oldWaterLine, meijiGapNote, photoNow, MAP, WHY, savedPast, SAVE, SHARE, COPY, WHERE, WHERE_STILL, whereFailed, HAZARD,
                      GROUND, formatProbability };
})(typeof window === "undefined" ? globalThis : window);
