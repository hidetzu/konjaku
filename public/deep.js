// 帰宅後の深掘り画面（/deep）。
//
// 散歩中の画面（top.js）とは、問いも時間も違う（docs/adr/0048）。
//   散歩中  ここは昔なんだった？  5 秒   地図が主役
//   帰宅後  なぜこうなった？      10 分  読み物
//
// ⚠ 地図を持たない。ここは読む画面。場所は URL から受け取る。
// ⚠ 取得は land.js / verify.js の 1 か所から。作り直さない（CLAUDE.md §3）。
//
// 1 つの読み物は、1 つの器（<article>）と 1 つの場所で決まる。
//   使うのは 2 か所。この画面（/deep）と、広い幅の /saved の右側（read-wide.js）。
//   場所を替えるときは、器ごと新しくする。遅れて届いた前の場所の答えは、
//   外した器にしか書けないので、いまの場所に混ざらない。
//   器の外（document・URL）には触らない。計測も、知らせるだけで、送るかは呼び手が決める。
globalThis.KonjakuDeep = function (root, arg, 口) {
  "use strict";
  const { 戻る道, 境目を数える } = 口 ?? {};

  const $ = (id) => root.querySelector(`#${id}`);
  const { esc } = window.KonjakuEsc ?? { esc: (s) => s };
  const backEl = $("back"), placeEl = $("place"), glossEl = $("gloss"), termEl = $("term");
  const glossSrcEl = $("glossSrc"), glossSubEl = $("glossSub"), glossNoteEl = $("glossNote");
  const monSec = $("monSec"), monLead = $("monLead"), monEl = $("mon"), monCite = $("monCite");
  const whySec = $("whySec"), whyEl = $("why");
  const groundSec = $("groundSec"), groundH = $("groundH"), groundScope = $("groundScope");
  const groundEl = $("ground"), groundFrom = $("groundFrom"), groundNote = $("groundNote");
  const tocSec = $("toc"), tocL = $("tocL");
  const borderSec = $("borderSec"), borderH = $("borderH"), borderLine = $("borderLine");
  const borderDir = $("borderDir"), borderTo = $("borderTo"), borderFar = $("borderFar");
  const borderNote = $("borderNote"), borderFrom = $("borderFrom");
  const nearSec = $("nearSec"), nearLead = $("nearLead"), yearsEl = $("years");
  const nearNote = $("nearNote"), nearFrom = $("nearFrom");
  const readSec = $("readSec"), readEl = $("read");
  const timeSec = $("timeSec"), timeLead = $("timeLead");
  const framesEl = $("frames"), timeNote = $("timeNote");
  const aroundEl = $("around"), aroundLead = $("aroundLead");
  const sharesEl = $("shares"), aroundNote = $("aroundNote");

  // 戻る道。入口が 3 つあるので、行き先を名指しできない。
  //   地図 → ここ         地図へ戻るのが自然
  //   保存の一覧 → ここ   一覧へ戻るのが自然
  //   共有リンクで直接    どちらでもない。「もどる」は嘘になる
  //
  // 同じサイトから来たかは document.referrer で分かる。history.length では分からない
  //   （実測 2026-08-30: 直接ひらいても 2 になる）。
  // 戻る道。同じ形を保存の一覧も持つので、back.js の 1 か所に出した（2026-09-01）。
  const 地図へ = (() => {
    let 覚え = null;
    try { 覚え = sessionStorage.getItem(KonjakuPlaceArg.MEMORY); } catch { /* 使えない端末では、場所つきで戻す */ }
    return KonjakuPlaceArg.mapUrl(arg, 覚え);
  })();
  戻る道?.(backEl, 地図へ);

  // 保存した控えから、この地点の名前を引く。控えの形は saved.js が持つ。
  //   名前が無いこともある（地理院に聞けなかった保存）。そのときは黙る。
  function nameOf(lon, lat) {
    try {
      const r = KonjakuSaved.load(localStorage);
      const hit = r.ok ? KonjakuSaved.findAt(r.list, lon, lat) : null;
      return hit?.name ?? null;
    } catch { return null; }
  }

  async function draw() {
    if (arg.state !== "ok") {
      // 場所が無い／読めない。どちらも「その場所が存在しない」ではない（place-arg.js）
      glossEl.textContent = arg.state === "bad"
        ? "この住所は読み取れませんでした"
        : "深掘りする場所が選ばれていません";
      placeEl.textContent = "";
      whySec.hidden = true;
      return;
    }
    const { lon, lat } = arg;
    const 名 = nameOf(lon, lat);
    placeEl.textContent = 名 ?? "地図から選んだ場所";

    // 見出しは「問いへの近さ」順（docs/adr/0075）。散歩中の画面と同じ規則を使う。
    //   同じ場所で、トップは「ここは 田 でした」、ここは「ここは、川や海が…」だった。
    //   land.js が覚えているので、取りに行く回数は増えない。
    // ⚠ 正規化済みを受け取る（2026-10-03。`docs/adr/0109`）。⚠ ここで生の返りを解釈しない
    const 明治期の約束 = KonjakuLand.meijiAnswer(lon, lat);
    const t = await KonjakuLand.terrain(lon, lat).catch(() => null);
    if (!t || t.state === Konjaku.STATE.UNREACHABLE) {
      glossEl.textContent = "いま、この場所を調べられません";
      whySec.hidden = true;
      return;
    }
    if (!t.ok || !t.value) {
      glossEl.textContent = "この場所の地形は、まだ分類できていません";
      whySec.hidden = true;
      return;
    }
    // 言葉は answer.js / words.js から借りる。ここで書かない（domain.md）
    // ⚠ 何に落とすかは land.js が決めている（掟 6。⚠ 前はここと top.js の 2 か所にあった）
    const meiji = await 明治期の約束;
    const { label, head, sub, 断り } =
      KonjakuAnswer.lines({ terrain: t.value, meiji, 広い区分: !t.fine });
    glossSrcEl.textContent = label; glossSrcEl.hidden = !label;
    glossEl.textContent = head;
    glossSubEl.textContent = sub; glossSubEl.hidden = !sub;
    // 答えの限界。字は answer.js が持つ（ここでは書かない）。
    glossNoteEl.textContent = 断り; glossNoteEl.hidden = !断り;
    termEl.textContent = `国土地理院の区分：${t.value}`;
    drawTime(lon, lat);
    drawWhy(t, meiji);
    drawElev(lon, lat, t);
    drawGround(lon, lat);
    drawBorder(lon, lat);
    drawToc();
    drawAround(lon, lat);
    drawNear(lon, lat);
    drawRead(lon, lat, t);
    drawMonuments(lon, lat);
  }

  // この画面の目次。
  //   節が 7 つ・6〜9 画面ぶんあるので、飛べるようにする（実測 2026-09-05・本番）。
  //   字は節の見出しから借りる。2 か所で別の字にしない。
  //   出せる節だけを並べる。hidden の節へ飛ばすと、押しても何も起きない。
  //   節が 1 つしか出ないなら、目次そのものを出さない（飛ぶ先が無い）。
  //   節は非同期で出てくるので、そのつど作り直す。
  function drawToc() {
    const 節 = [...root.querySelectorAll(":scope > section.sec")]
      .filter((s) => !s.hidden && s.id && s.querySelector("h2"));
    tocL.innerHTML = "";
    if (節.length < 2) { if (!tocSec.hidden) tocSec.hidden = true; return; }
    for (const s of 節) {
      const li = document.createElement("li");
      const a = document.createElement("a");
      a.href = `#${s.id}`;
      a.textContent = (s.querySelector("h2").textContent || "").trim();
      li.append(a);
      tocL.append(li);
    }
    if (tocSec.hidden) tocSec.hidden = false;
  }

  // 節は非同期で出てくる（地盤・境目・碑は、相手先から返ってから）。
  //   1 度だけ作ると、そのとき隠れていた節が目次に入らない。実際にそうなった。
  //   hidden が変わったら作り直す。器ではなく、結果を見る。
  //
  //   見るのは節だけ。目次そのものも #doc の中に在るので、
  //   自分の hidden を変えたら自分を呼び直して止まらなくなる。実際に止まらなくなった。
  new MutationObserver((ms) => {
    if (ms.some((m) => m.target instanceof Element
      && m.target.matches("article > section.sec"))) drawToc();
  }).observe(root,
    { subtree: true, attributes: true, attributeFilter: ["hidden"] });

  // この先で、土地が変わる（2026-09-05。v0.3.0）。
  //   読んだ答えを、足で確かめられる唯一の場所。出すのは 1 地点だけ。
  //
  //   ⚠ 「次に歩く」とは言わない。実測（2026-09-04・17 地点）で 9〜283m・中央値 100m。
  //     多くの土地で、境目はすぐそこにある。歩いて向かう場所ではない。
  //   ⚠ 地形分類が無い土地では、節ごと出さない（2026-09-05）。
  //     出せない理由を書くと、できないことから書き始めることになる。
  //   ⚠ 所要時間は出さない。実測していない（歩く速さも道のりも知らない）。
  // 1 回の深掘りで 1 回だけ数える（⚠ 同じ地点を数え直さない）。
  //   ⚠ 画面が再描画されても、⚠ 分母が水増しされないようにする。
  let 数えた = false;
  const 数える = (判定) => {
    if (数えた) return;
    数えた = true;
    境目を数える?.(判定);
  };

  async function drawBorder(lon, lat) {
    borderSec.hidden = true;
    const W = KonjakuAnswer.BORDER;
    const r = await Konjaku.border(lon, lat).catch(() => null);
    // どの土地で成立するかを数える（2026-09-30。hidetzu/konjaku#481）。
    //   ⚠ 出せたときだけ数えると、分母が作れない。出せなかったときも送る。
    //   ⚠ 送るのは 5 通りのどれか、だけ。座標も距離も区分名も送らない。
    //   ⚠ 判定は ok でも区分名が引けないことがある（対照表が読めなかったとき）。
    //     そのときは画面に何も出ないので、成立したとは数えない。
    //   ⚠ 計測のために画面を壊さない（.claude/rules/javascript.md）。参照は ?. で通す。
    //     ⚠ ただし measure.js ごと読めないときは、measure-send.js が先に落ちる（実測 2026-09-30）。
    //       ここが守るのは「一覧だけが欠けたとき」で、そちらは別の話。
    数える(!r ? "読めなかった"
      : r.ok ? (r.value && r.from ? "ok" : "読めなかった")
      : (r.why && globalThis.KonjakuMeasure?.BORDERS?.has(r.why)) ? r.why
      : "読めなかった");
    // 読めなかったときも、節ごと出さない。ここは補助であって、答えではない。
    //   ⚠ 「取れなかった」を「無い」と書かないので、そもそも何も書かない
    if (!r?.ok || !r.value || !r.from) return;

    borderH.textContent = W.見出し;
    borderLine.textContent = W.文(r.from, r.value);
    borderDir.textContent = r.方角;
    borderTo.textContent = r.value;
    borderFar.textContent = W.的(r.方角, KonjakuAnswer.距離の字(r.m));
    borderNote.textContent = W.断り;
    borderFrom.textContent = W.出典;
    borderSec.hidden = false;
  }

  // ⚠ **凡例は自分の配信物。**⚠ **落ちても節は出す**（⚠ 解説が添わないだけ）。
  //   ⚠ **出典の字をそのまま。**⚠ **見出しは出典の名称**（⚠ swale.js の字と 4 件違う）。
  async function 明治期の解説(区分) {
    const l = await Konjaku.swaleLegend().catch(() => null);
    const c = l?.classes?.[区分];
    if (!c?.gloss) return;
    const 枠 = document.createElement("div");
    枠.className = "why__item";
    枠.innerHTML = `<p class="why__k"></p><p class="why__v"></p><p class="why__from"></p>`;
    枠.children[0].textContent = c.name;
    枠.children[1].textContent = c.gloss;
    枠.children[2].textContent = "— 国土地理院";
    whyEl.appendChild(枠);
  }

  // 近くに残る災害の記録（自然災害伝承碑）。
  //   散歩中の画面には出さない（2026-08-31。Owner 判断）。
  //   全国に存在するが、現在地に対して提示できるほど高密度ではなかった。
  //   実測（分母 15 地点）: 半径 1000m で 0 件、2000m で 3 件、5000m で 8 件。
  //   だから PC / Deep の「周辺に残る歴史資料」として扱う。
  //
  //   碑があることと、この場所が被災したことは別。
  //   言えるのは「この近くに、その災害を伝える碑が残っている」まで。
  //   だから断りを必ず添える。碑が 1 つも無いときも黙らない（掟 §1）。
  //
  //   災害の名と種別は、出典の字をそのまま出す。要約も言い換えもしない。
  //   年を 1 つに丸めない（「(1884、他)」「(不明)」もある）。
  //   取り出した年（derived）は検索・並び替え用で、ここには出さない。
  async function drawMonuments(lon, lat) {
    monSec.hidden = true;
    monEl.innerHTML = ""; monCite.hidden = true;
    // 取りに行くのは static-json.js の 1 か所（hidetzu/konjaku#99）。時間切れもそこが持つ。
    //   monument.js は「拒まれたら unreachable」で組んであるので、その形のまま渡す。
    const 取る = (p) => KonjakuStatic.取る(p)
      .then((r) => (r.state === "ok" ? r.data : Promise.reject(new Error(r.why))));
    const r = await KonjakuMonument.nearby(lon, lat, 取る).catch(() => ({ state: "unreachable", items: [] }));
    monSec.hidden = false;
    const km = (m) => (m < 1000 ? `${Math.round(m / 10) * 10}m` : `${(m / 1000).toFixed(1)}km`);
    if (r.state === "unreachable") {
      // 取れなかった。黙ると、碑が無い場所と見分けられない
      monLead.textContent = "いま読み込めませんでした。この近くに碑が在るかどうかは分かっていません";
      return;
    }
    if (!r.items.length) {
      monLead.textContent =
        `${km(KonjakuMonument.半径M)}以内に、この資料の碑はありません`;
      monCite.hidden = false;
      monCite.textContent = "出典 国土地理院「自然災害伝承碑」";
      return;
    }
    monLead.textContent =
      `${km(KonjakuMonument.半径M)}以内に残っている碑です。`
      + "碑があることと、この場所が被災したことは別です。";
    for (const it of r.items) {
      const li = document.createElement("li");
      li.className = "mon__item";
      const 行 = (cls, t) => { const e = document.createElement("p"); e.className = cls; e.textContent = t; li.append(e); };
      行("mon__where", `現在地から ${km(it.distM)}`);
      行("mon__name", it.name);
      // 出典の字。<br> は改行として出す（消すと 2 つの文がつながる）
      行("mon__what", `${it.disasterName.replace(/<br>/g, " ")}　［${it.disasterKind}］`);
      // 碑の建立年。災害の年ではない（混同させない）
      if (it.builtYear) 行("mon__built", `碑が建てられたのは ${it.builtYear} 年`);
      monEl.append(li);
    }
    monCite.hidden = false;
    monCite.textContent = "出典 国土地理院「自然災害伝承碑」";
  }

  // この一帯の地盤と揺れ（J-SHIS）。
  //   微地形と揺れの見込みを、因果でつながない。別々の項目として並べるだけ。
  //   低い値を「安全」と読ませない。断りは必ず添える（削らない）。
  //   「無い」と「取れなかった」を分ける（docs/adr/0056）。
  async function drawGround(lon, lat) {
    groundSec.hidden = true;
    groundEl.innerHTML = "";
    const W = KonjakuAnswer.GROUND;
    // 404 を投げ分ける。ground.js が「無い」と「取れなかった」を分けるのに要る。
    const 取る = (u) => fetch(u).then((r) => {
      if (r.ok) return r.json();
      const e = new Error(String(r.status)); e.status = r.status; throw e;
    });
    const r = await KonjakuGround.nearby(lon, lat, 取る)
      .catch(() => ({ 地盤: { state: "unreachable" }, 見込み: { state: "unreachable" },
                      版: KonjakuGround.版 }));
    // どちらも無いなら、節ごと出さない（海の上がこれ）。黙るのではなく、
    //   そこはそもそも「この資料の対象範囲」ではない。
    if (r.地盤.state === "absent" && r.見込み.state === "absent") return;

    groundH.textContent = W.見出し;
    groundScope.textContent = W.範囲;
    groundSec.hidden = false;

    const 項 = (k, v, 弱い) => {
      const d = document.createElement("div"); d.className = "why__item";
      const a = document.createElement("p"); a.className = "why__k"; a.textContent = k;
      const b = document.createElement("p");
      b.className = 弱い ? "why__v why__none" : "why__v"; b.textContent = v;
      d.append(a, b); groundEl.append(d); return d;
    };

    if (r.地盤.state === "ok") {
      if (r.地盤.微地形) 項(W.微地形, r.地盤.微地形);
      if (r.地盤.増幅率 !== null) {
        const d = 項(W.増幅率, String(r.地盤.増幅率));
        // 数字の右に、同じ行のまま目盛りを置く（行が増えない）。
        //   1.0 を基準の目印にする。目盛りの端は 3.0（J-SHIS の表層地盤で見る範囲の上）。
        //   ⚠ ここで「危険／安全」の判定はしない。値をそのまま長さにするだけ。
        const 目盛 = document.createElement("span");
        目盛.className = "scale"; 目盛.setAttribute("aria-hidden", "true");
        目盛.style.setProperty("--p", Math.max(0, Math.min(1, r.地盤.増幅率 / 3)));
        目盛.style.setProperty("--base", 1 / 3);
        d.querySelector(".why__v").append(目盛);
        // 何に対する比かを、出典の定義の言葉で言う（読み方の足場）。
        const 物差し = document.createElement("p");
        物差し.className = "scale__note"; 物差し.textContent = W.増幅率の物差し;
        d.append(物差し);
      }
    } else {
      項(W.微地形, r.地盤.state === "absent" ? W.無い.地盤 : W.読めない.地盤, true);
    }

    if (r.見込み.state === "ok") {
      const d = 項(W.見込み, "");
      d.querySelector(".why__v").remove();
      const ul = document.createElement("ul"); ul.className = "ground__list";
      for (const x of r.見込み.段) {
        const li = document.createElement("li");
        const k = document.createElement("span"); k.className = "ground__k";
        k.textContent = W.震度(x.震度);
        const v = document.createElement("span"); v.className = "ground__v";
        v.textContent = KonjakuAnswer.確率の字(x.確率);
        // 4 つの値を見くらべられるようにする。字と字のあいだの空きに置くので、行は増えない。
        //   ⚠ 読み上げからは外す（隣に同じ値の字がある）。⚠ 長さは確率そのもの。
        const 帯 = document.createElement("span");
        帯.className = "ground__bar"; 帯.setAttribute("aria-hidden", "true");
        帯.style.setProperty("--p", Math.max(0, Math.min(1, x.確率)));
        li.append(k, 帯, v); ul.append(li);
      }
      d.append(ul);
    } else {
      項(W.見込み, r.見込み.state === "absent" ? W.無い.見込み : W.読めない.見込み, true);
    }

    groundFrom.textContent = W.出典(r.版);
    groundNote.textContent = W.断り;

    // 公式のハザードマップへ渡す（hidetzu/konjaku#446。docs/adr/0090）。
    //   洪水・津波・高潮・土砂災害は、こちらでは判定しない。
    //   ⚠ この節を出すときだけ置く（押しても何も無い導線を作らない。docs/adr/0026）。
    //   ⚠ 座標が読めていないときは置かない（渡す場所が無い）。
    if (!$("hazard") && arg.state === "ok") {
      const H = KonjakuAnswer.HAZARD;
      const a = document.createElement("a");
      a.id = "hazard"; a.className = "hazard";
      a.href = H.url(arg.lat, arg.lon);
      a.target = "_blank"; a.rel = "noopener";
      const k = document.createElement("span"); k.className = "hazard__k"; k.textContent = H.見る;
      const v = document.createElement("span"); v.className = "hazard__v"; v.textContent = H.添え;
      a.append(k, v);
      groundSec.append(a);
    }

    // 液状化のしやすさ（成因の節）と、揺れやすさ（この節）は、利用者には 1 つの問い。
    //   節はまとめない（国土地理院の「成り立ち → 起こりうること」の対応が切れる）。
    //   行き先だけを置く。⚠ この節を出すときだけ置く（押しても何も無い導線を作らない）。
    if (!$("toGround")) {
      const a = document.createElement("a");
      a.id = "toGround"; a.className = "why__to"; a.href = "#groundSec";
      a.textContent = `${W.見にいく} →`;
      whySec.append(a);
    }
  }

  // 標高。散歩中は出さないと決めてある（docs/adr/0059）。
  //   その 1 行に紙面を割く値打ちが、散歩中の判断には無かった。
  //   帰宅後は前提が違う。「なぜ液状化のリスクがあるのか」に直接効く（2026-08-29。Owner 判断）。
  //   3 状態を言い分ける。取れなかったことを「無い」と言わない。
  async function drawElev(lon, lat, t) {
    const e = await KonjakuLand.elevation(lon, lat).catch(() => null);
    const p = document.createElement("p");
    p.className = "elev";
    if (!e || e.state === Konjaku.STATE.UNREACHABLE) {
      p.innerHTML = `<span class="why__none">標高は、いま読み込めませんでした</span>`;
    } else if (!e.ok || !Number.isFinite(e.value)) {
      p.innerHTML = `<span class="why__none">この場所の標高は、記録されていません</span>`;
    } else {
      // 海面より低いかどうかは、そのまま言う。言い換えない
      const 低い = e.value < 0;
      p.innerHTML =
        `標高 <span class="v">${esc(e.value.toFixed(2))}m</span>`
        + (低い ? "（海面より低い）" : "")
        + `<span class="from">${esc(e.evidence?.source ?? "国土地理院")}から読んだ 1 点の値です。`
        + `まわりの高さではありません</span>`;
    }
    // 起こりうることの直後に置く。risk の文と噛み合う
    whyEl.appendChild(p);
  }

  // この画面が読んだ資料。どこから引いたのかを、読んだ人がたどれるようにする。
  //   「読んだもの」だと、何を読んだ話なのかが伝わらなかった（2026-08-29。Owner 指摘）。
  //   β 版も同じものを出していた。読み物としては重いので、いちばん下に置く。
  //   ⚠ 取れなかったものは、取れなかったと書く。空欄にしない（掟 §1）。
  async function drawRead(lon, lat, t) {
    const 行 = [];
    const 足す = (名, 中身) => 行.push(
      `<div><dt>${esc(名)}</dt><dd>${中身}</dd></div>`);
    // 生の URL を並べない（2026-09-01。Owner 指示）。
    //   仮想利用者 6 名のうち 1 名が「生 URL そのものではなく、資料名を押すと
    //   出典に行ける形だと使いやすい」と答えた。行き先は変えていないので、
    //   出典へ直接行けること（別の 1 名が挙げた利点）は失っていない。
    //
    //   資料名は、こちらで要約しない。verify.js が実際に読んでいるタイルの
    //   名乗りをそのまま書く（LFC_NAT / LFC_ART / swale / dem）。
    const リンク = (u, 名) => `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(名)}</a>`;

    // 読めなかった行は、消さずにそう言う。資料が無い（404）ときは、これまでどおり言わない（掟 §1）。
    const 読めなかった = `いま${esc(KonjakuWords.UNREAD)}`;

    const ev = t.evidence ?? {};
    if (ev.tile) 足す("いまの地形分類", `${リンク(ev.tile, "国土地理院「地形分類（自然地形）」")}<br>区分コード ${esc(String(ev.code ?? "—"))}`
      + (ev.detail ? `・${esc(ev.detail)}` : ""));
    if (ev.artificialTile) 足す("人の手が入った地形",
      `${リンク(ev.artificialTile, "国土地理院「地形分類（人工地形）」")}<br>区分コード ${esc(String(ev.artificialCode ?? "—"))}`);
    else if (t.artificialUnread) 足す("人の手が入った地形", 読めなかった);

    const m = await KonjakuLand.meijiPoint(lon, lat).catch(() => null);
    if (m?.evidence?.tile) {
      const px = m.evidence.pixel;
      足す("明治期の低湿地", `${リンク(m.evidence.tile, "国土地理院「明治期の低湿地」")}`
        + (px ? `<br>タイル ${esc(String(px[0]))}/${esc(String(px[1]))} の画素 (${esc(String(px[2]))}, ${esc(String(px[3]))})` : ""));
    } else if (KonjakuLand.明治期の答え(m).reason === "unreachable") 足す("明治期の低湿地", 読めなかった);
    const e = await KonjakuLand.elevation(lon, lat).catch(() => null);
    if (e?.evidence?.tile) 足す("標高", `${リンク(e.evidence.tile, "国土地理院「標高タイル」")}`
      + (e.evidence.source ? `<br>${esc(e.evidence.source)}` : ""));
    else if (!e || e.state === Konjaku.STATE.UNREACHABLE) 足す("標高", 読めなかった);

    const f = await KonjakuLand.photos(lon, lat).catch(() => null);
    if (f?.eras?.length) {
      const 残る = f.eras.filter((x) => x.state === Konjaku.STATE.OK && !x.blank);
      const 読めず = f.eras.filter((x) => x.state === Konjaku.STATE.UNREACHABLE);
      // 確かめた数に、読めなかった年代を入れない。1 年代も読めなければ「0 年代」と言わない（掟 §1）
      const 確かめた = f.eras.length - 読めず.length;
      足す("空中写真", 確かめた
        ? `${残る.length} 年代が残っていました（${確かめた} 年代を確かめました）`
          + (読めず.length ? `<br>ほかの ${読めず.length} 年代は、いま読み込めませんでした` : "")
        : "いま読み込めませんでした。残っているかどうかは分かっていません");
    }
    if (!行.length) return;
    readSec.hidden = false;
    readEl.innerHTML = 行.join("");
  }

  // この一帯の明治期。点ではなく面で数える。
  //   点は「ここは何だったか」、面は「まわりはどうだったか」。混ぜない（ADR 0030）。
  //   散歩中の画面は点しか出していない。帰宅後は「一帯」まで広げる。
  //
  //   ⚠ 割合には、必ず分母を添える（CLAUDE.md §6）。
  //     数えられなかった画素（透明）がある。実測（2026-08-29）: 春日部で 313,326 数えて
  //     276,498 が透明だった。分母を書かないと、透明を「無い」と読ませてしまう。
  //   範囲はメートルで持ち、地点を真ん中に置く。度で持つと、広さが緯度で変わる
  //   （前の ±0.006 度は、東京で 1.08km、札幌で 0.98km だった）。
  const AROUND = { 東西m: 600, 南北m: 400 };   // 地点から片側。合わせて約 1.2km × 0.8km

  async function drawAround(lon, lat) {
    aroundEl.hidden = true;
    const 度 = 180 / Math.PI / 6378137;              // 1m ぶんの緯度
    const dLat = AROUND.南北m * 度, dLon = AROUND.東西m * 度 / Math.cos(lat * Math.PI / 180);
    const a = await KonjakuLand.meijiArea({
      w: lon - dLon, s: lat - dLat, e: lon + dLon, n: lat + dLat,
    }).catch(() => null);
    if (!a) return;                                  // 取れなかった。黙る（年表のほうは出る）
    // 土地の区分だけの割合。堤防は線なので入っていない（land.js）
    const 割 = KonjakuLand.一帯の割合(a);
    // 読めないタイルがある／この地域では作られていない／土地の区分の画素が無い
    const 断り = KonjakuAnswer.一帯の断り(a, 割);
    if (断り) {
      aroundEl.hidden = false;
      nearSec.hidden = false;
      // 字は answer.js の 1 か所から借りる。ここで書かない。
      //   2026-08-31 に踏んだ: トップだけ言い直したら、ここが古い字のまま残った。
      aroundLead.innerHTML = `<span class="why__none">${esc(断り)}</span>`;
      sharesEl.innerHTML = ""; aroundNote.textContent = "";
      return;
    }
    // 0% に丸まるものは出さない。出すと「在るのに 0」に見える。
    //   下の断りの数も、ここから作る。別に書くと、切る所と字がずれる（1% と書いていた）
    const 出す下限 = 0.005;
    const 出す = 割.並び.filter(([, n]) => n / 割.分母 >= 出す下限);
    aroundEl.hidden = false;
    nearSec.hidden = false;
    aroundLead.textContent = "明治期、この一帯はこうでした";
    sharesEl.innerHTML = 出す.map(([名, n]) => {
      const pc = Math.round(n / 割.分母 * 100);
      return `<li><span class="bar"><i style="width:${pc}%"></i></span>`
        + `<span class="pc">${pc}%</span><span class="nm">${esc(名)}</span></li>`;
    }).join("");
    // 分母を必ず書く。数えられなかったぶんも隠さない
    const 残り = 割.並び.length - 出す.length;
    aroundNote.textContent =
      `約 1.2km × 0.8km の範囲で、${割.分母.toLocaleString()} 画素を数えたうちの割合です。`
      + (a.transparentPixels
        ? `この範囲には、資料に色が付いていない画素が ${a.transparentPixels.toLocaleString()} ありました。`
          + `それは「何も無かった」という意味ではありません。`
        : "")
      + (残り ? `${出す下限 * 100}% に満たない区分が ${残り} つあり、ここには出していません。` : "")
      + KonjakuAnswer.一帯の線(割.線);
  }

  // まわり ── この一帯について、公式資料から言えること。
  //   散歩中は 1 件だけ出している（3 件並べると、どれもこの場所の話ではないので
  //   なぜその 3 件なのかを説明できなかった。docs/adr/0062）。
  //   帰宅後は全部出す。読み物として、年表で読める。
  //   ⚠ この地点の記録ではないことは、散歩中と同じくいちばん先に言う。
  //     利用者役 3 名中 1 名が、1 件でも年をこの地点のものとして読んだ。

  // 記録の印。⚠ 種類ごとに形を変える（飾りではない）。⚠ 字は answer.js が持つ。
  //   線だけの小さな形にする。色は文字の色を継ぐので、色みが変わっても一緒に動く。
  const 印 = (d) => `<svg viewBox="0 0 16 16" width="14" height="14" fill="none"`
    + ` stroke="currentColor" stroke-width="1.4" stroke-linecap="round"`
    + ` stroke-linejoin="round">${d}</svg>`;
  const RECORD_ICON = {
    開港:   印('<path d="M8 3v10M4.5 5.5h7"/><path d="M2.5 9c1.5 3 9.5 3 11 0"/>'),
    完成:   印('<path d="M2.5 13h11"/><path d="M4.5 13V6l3.5-3 3.5 3v7"/><path d="M7 13v-3h2v3"/>'),
    工事:   印('<path d="M3 13.5h10"/><path d="M4.5 13.5V3.5h7"/><path d="M11.5 3.5v3"/><path d="M4.5 6l4-2.5"/>'),
    接収:   印('<path d="M4 14V2"/><path d="M4 3h8l-2 2.5L12 8H4"/>'),
    制度:   印('<path d="M3.5 2.5h6l3 3v8h-9z"/><path d="M9.2 2.5v3.3h3.3"/><path d="M5.5 9h5M5.5 11h5"/>'),
    計画:   印('<path d="M2.5 4.5h11v7h-11z"/><path d="M2.5 7h11"/><path d="M5.5 9.5h5"/>'),
    その他: 印('<circle cx="8" cy="8" r="2.5"/>'),
  };
  async function drawNear(lon, lat) {
    nearSec.hidden = true;
    // 取りに行くのは static-json.js の 1 か所（hidetzu/konjaku#99）。時間切れもそこが持つ。
    const got = await KonjakuStatic.取る("./data/area-record.json");
    const j = got.state === "ok" ? got.data : null;
    if (!j) {
      // 読めなかった。黙ると、その地域の資料が無い場所と見分けられない（掟 §1）
      nearSec.hidden = false;
      nearLead.textContent =
        "いま読み込めませんでした。この周辺の記録が在るかどうかは分かっていません";
      yearsEl.innerHTML = ""; nearNote.textContent = ""; nearFrom.textContent = "";
      return;
    }
    const a = (j.areas ?? []).find((x) => {
      const b = x.bbox;
      return b && lon >= b.w && lon <= b.e && lat >= b.s && lat <= b.n;
    });
    if (!a) return;   // その地域の資料が無い。黙る（空の節を出すと「無い」の主張に読まれる）

    nearSec.hidden = false;
    yearsEl.hidden = false;
    nearLead.textContent = `${a.label}に残っている、公式の記録`;
    // 古い順。年表として読むので、時の流れの向きに並べる。
    //   散歩中は新しい順に 1 件だけ出しているが、あちらは「1 件を選ぶ」話で、
    //   ここは「並べて読む」話。目的が違うので並びも違ってよい。
    const 並び = [...(a.records ?? [])].sort((x, y) => x.year - y.year);
    // 出来事の種類を、記録の文から見分ける（字と語は answer.js が持つ）。
    //   ⚠ 当たらない記録には何も付けない。⚠ 付けたことは、下の読み方に書く。
    //   印は年の左の細い列に置く。年と同じ行なので、縦は増えない。
    yearsEl.innerHTML = 並び.map((r) => {
      const k = KonjakuAnswer.recordKind(r.text);
      return `<li class="rec ${r.year === a.shown ? "shown" : ""}">`
        + `<span class="rec__mark" aria-hidden="true">${RECORD_ICON[k ? k.kind : "その他"]}</span>`
        + `<p class="rec__t"><b class="rec__y">${esc(String(r.year))}年</b>`
        + (k ? `<span class="rec__kind">${esc(k.label)}</span>` : "")
        + `${esc(r.text)}</p></li>`;
    }).join("");
    // 断りは本文に埋めず、まとめて 1 か所に出す（字は answer.js）。
    const N = KonjakuAnswer.RECORD_NOTE;
    nearNote.innerHTML =
      `<b class="note__k">${esc(N.見出し)}</b>`
      + `<span class="note__list">`
      + [...N.行, ...(a.place_note ? [a.place_note] : [])]
          .map((t) => `<span class="note__row">${esc(t)}</span>`).join("")
      + `</span>`;
    nearFrom.innerHTML =
      `出典：<a href="${esc(a.source.url)}" target="_blank" rel="noopener">`
      + `${esc(a.source.name)}</a>（${esc(a.source.retrieved_at)} に読んだもの）`;
  }

  // どう変わったか。この画面の主役。
  //   明治期の地図 → 空中写真の年代 → いま を、時の流れの向きに並べる。
  //   1 枚ずつ切り替えるのではなく、並べる。切り替えると、前の絵を覚えていないと比べられない。
  //
  //   ⚠ 絵の中身は読まない。「この年代に何が写っているか」はこちらでは言わない。
  //     判定にすると、推定を実測のように見せることになる（掟 §1）。
  //     言うのは「いつの絵か」までで、読むのは利用者。
  const WIN = 160;   // 切り取る広さ（タイルの px）。この地点を真ん中に置く

  // タイルを 2×2 並べて、その地点が真ん中に来るように寄せる。
  //   1 枚だと、地点がタイルの端にあるとき窓が欠ける。
  //   切り取る広さは 160px なので、どこに落ちても 2×2 で足りる。
  //   ⚠ 置く位置と大きさは、窓に対する割合（%）で書く。窓の幅は画面で変わる（88〜300px ほど）。
  //     px で書くと、窓が 160px でないとき、真ん中の印がこの地点からずれる（実際にずれていた）。
  function 窓(base, z, x, y, px, py, ext) {
    const 左 = px - WIN / 2, 上 = py - WIN / 2;
    const dx = 左 < 0 ? -1 : 0, dy = 上 < 0 ? -1 : 0;
    const 割合 = (v) => `${(v / WIN) * 100}%`;
    const out = [];
    for (let i = 0; i <= 1; i++) for (let j = 0; j <= 1; j++) {
      const tx = x + dx + i, ty = y + dy + j;
      const ox = (dx + i) * 256 - 左, oy = (dy + j) * 256 - 上;
      // その地点が乗っている 1 枚に印を付ける。絵が届いたかは、この 1 枚で見る（届きを見る）
      const 地点 = tx === x && ty === y ? " data-point" : "";
      out.push(`<img src="${esc(`${base}/${z}/${tx}/${ty}.${ext}`)}" alt="" loading="lazy"${地点}`
        + ` style="left:${割合(ox)};top:${割合(oy)};width:${割合(256)};height:${割合(256)}">`);
    }
    return out.join("");
  }

  // 空中写真の見出し。言うのは、確かめられた数だけ。
  //   ⚠ 読めなかった年代を「残っていません」に入れない（掟 §1）。
  //   ⚠ 読めた分がどれも無くても、読めない年代があるうちは「残っていません」と言わない。
  //   ⚠ 明治期の地図が作られていない地域（absent）と、読めなかったとき（unreachable）は、
  //     「明治期から今まで」と言わない（明治期を見せていない。docs/adr/0109 の追記）。
  //     地図は在るが、この点に区分が無い・読み取れない・線（堤防）のときは、地図を見せているので言う。
  function 写真の見出し(f, 明治期の理由) {
    const eras = f?.eras ?? [];
    const 残る = eras.filter((e) => e.state === Konjaku.STATE.OK && !e.blank).length;
    const 読めず = eras.filter((e) => e.state === Konjaku.STATE.UNREACHABLE).length;
    const 明治期が無い = 明治期の理由 === "absent" || 明治期の理由 === "unreachable";
    if (残る) return `${明治期が無い ? "" : "明治期から今まで、"}${残る} 年代の空中写真が残っています`
      + (読めず ? `。ほかの ${読めず} 年代は、いま読み込めませんでした。残っているかどうかは分かっていません` : "");
    return !eras.length || 読めず
      ? "空中写真を、いま読み込めませんでした。残っているかどうかは分かっていません"
      : "この場所の空中写真は、残っていません";
  }

  // 絵の出典。どの絵の右下にも、いつも出す（地図の画面と同じ置き場所）。
  const 出典の札 = `<span class="frame__cite">出典 国土地理院</span>`;

  // 絵を読めなかった枠の、窓の中身。
  const 読めない窓 = () => `<p class="frame__miss">${esc(KonjakuWords.UNREAD)}</p>`;

  // 並べた絵が届いたかを、枠ごとに見る。
  //   残っていると確かめたあとでも、絵は届かないことがある。空の枠のままだと、写真があるように見える。
  //   見るのはその地点の 1 枚だけ。まわりの 3 枚は窓の外に出ることがあり、届いても絵は見えない。
  //   届くまでは「絵の無い枠」（破線）。届いたら外す。読めなかったら、枠は残して字で言う
  //     （枠ごと隠すと、残っている年代まで消える）。
  //   ⚠ <img> の失敗からは、404 か通信かが分からない。「無い」とは言わない。
  function 届きを見る() {
    for (const img of framesEl.querySelectorAll("img[data-point]")) {
      const win = img.closest(".frame__win"), frame = img.closest(".frame");
      img.addEventListener("load", () => frame.classList.remove("frame--none"));
      img.addEventListener("error", () => {
        frame.classList.add("frame--unread");
        win.innerHTML = 読めない窓();
      });
    }
  }

  async function drawTime(lon, lat) {
    timeSec.hidden = true;
    const 枠 = [];

    // ① 明治期の地図。タイルの URL は verify.js が控えている
    const m = await KonjakuLand.meijiPoint(lon, lat).catch(() => null);
    const a = KonjakuLand.明治期の答え(m);
    // 画素の位置まで控えているときだけ絵を出す。
    //   資料が作られていない地域では、タイルは控えていても画素が無い（実際に踏んだ）。
    if (m?.evidence?.tile && Array.isArray(m.evidence.pixel) && m.evidence.pixel.length === 4) {
      const px = m.evidence.pixel;   // [x, y, px, py]
      const base = m.evidence.tile.replace(/\/\d+\/\d+\/\d+\.\w+$/, "");
      const z = Number(m.evidence.tile.match(/\/(\d+)\/\d+\/\d+\.\w+$/)?.[1] ?? 16);
      // ⚠ **ここも断定していた**（2026-10-03。`docs/adr/0109`）。
      //   ⚠ **読み取れなかったときと、⚠ 線型（堤防）のときに、⚠ 「○○ でした」と書いていた。**
      //   ⚠ **面の分類のときだけ言い切る。**⚠ **ほかは、なぜ言えないかを字にする。**
      //   線（堤防）は、描かれているとだけ言う（字は answer.js。字を決めていない線は、前のまま）。
      枠.push({ 絵: 窓(base, z, px[0], px[1], px[2], px[3], "png"),
                年: "明治期",
                説: a.kind === "area" ? `${a.value} でした`
                  : (a.kind === "structure" && KonjakuAnswer.MEIJI_DRAWN[a.value])
                    || (KonjakuAnswer.MEIJI_NONE[a.reason] ?? KonjakuAnswer.MEIJI_NONE.noClass) });
    } else {
      // 絵を出せないときも、枠は消さない。「含んでいない（404）」と「読めなかった」は別の字で言う。
      //   前は読めなかったときに枠ごと消えていて、明治期の資料が無い画面に見えた。
      枠.push({ 絵: null, 読めず: a.reason === "unreachable", 年: "明治期",
                説: KonjakuAnswer.MEIJI_NONE[a.reason] ?? "" });
    }

    // ② 空中写真。残っている年代だけ。古い順は verify.js が並べ替えている
    const f = await KonjakuLand.photos(lon, lat).catch(() => null);
    const 残る = (f?.eras ?? []).filter((e) => e.state === Konjaku.STATE.OK && !e.blank);
    for (const e of 残る) {
      const base = e.tile.replace(/\/\d+\/\d+\/\d+\.\w+$/, "");
      const t = Konjaku.tileOf(lon, lat, e.z);
      枠.push({ 絵: 窓(base, e.z, t.x, t.y, t.px, t.py, e.ext),
                年: e.label, 説: e.sub || "空中写真" });
    }

    // ③ いま。最新の空中写真（verify.js の LATEST）
    const L = Konjaku.LATEST;
    if (L) {
      const z = Math.min(Math.max(16, L.min), L.max);
      const t = Konjaku.tileOf(lon, lat, z);
      枠.push({ 絵: 窓(`${Konjaku.GSI}/${L.id}`, z, t.x, t.y, t.px, t.py, L.ext),
                年: L.label, 説: L.sub });
    }

    if (!枠.length) return;
    timeSec.hidden = false;
    timeLead.textContent = 写真の見出し(f, a.reason);
    framesEl.innerHTML = 枠.map((k) =>
      `<figure class="frame frame--none${k.読めず ? " frame--unread" : ""}">`
      + `<div class="frame__win">${k.絵 ? k.絵 + 出典の札 : k.読めず ? 読めない窓() : ""}</div>`
      + `<figcaption><p class="frame__y">${esc(k.年)}</p>`
      + `<p class="frame__t">${esc(k.説)}</p></figcaption></figure>`).join("");
    届きを見る();
    // 絵の読み方は、こちらでは言わない。何が写っているかは利用者が読む
    timeNote.textContent =
      "どれも同じ場所を、同じ広さで切り取っています。真ん中の点がこの地点です。"
      + KonjakuAnswer.PHOTO_NOTE;
  }

  // 成因と、起こりうること。
  //   どちらも国土地理院の記述そのもの。要約しない・言い換えない（CLAUDE.md §5）。
  //   36 区分すべてに why があるが、risk は 0 字の区分がある。
  //   そのとき「無い」と言わない。「この区分には書かれていない」と言う（掟 §1）。
  //
  //   人工地形（盛土地･埋立地など）は、自然の区分とは別の資料。
  //   在るときだけ足す。混ぜない。読めなかったときは、そう言う（無いときは言わない）。
  // ⚠ **明治期の区分の解説も、⚠ ここへ添える**（2026-10-03。`docs/adr/0110`）。
  //   ⚠ **地形分類は 36 区分すべてが説明を持つのに、⚠ 明治期の 14 区分は 1 つも持たなかった。**
  //   ⚠ **字は出典のまま**（`public/data/swale-legend.json`）。⚠ **こちらで短くしない**（掟 3）。
  //   ⚠ **見出しは出典の名称そのもの。**⚠ **新しい字を作らない。**
  //   ⚠ **面の分類が読めたときだけ**（⚠ 線型・読み取れずのときは出さない）。
  function drawWhy(t, meiji) {
    const 段 = [];
    const 出す = (見出し, 文, 相手, cls) => {
      if (!文) return;
      段.push(
        `<div class="why__item ${cls ?? ""}">`
        + `<p class="why__k">${esc(見出し)}</p>`
        + `<p class="why__v">${esc(文)}</p>`
        + `<p class="why__from">— ${esc(相手)}</p></div>`);
    };
    出す("この土地の成り立ち", t.why, "国土地理院", "");
    if (meiji?.kind === "area" && meiji.value) 明治期の解説(meiji.value);
    出す("起こりうること", t.risk, "国土地理院", "why--risk");
    if (t.artificial) {
      出す(`人の手が入っている（${t.artificial}）`, t.artificialWhy, "国土地理院", "");
      出す(`そこで起こりうること`, t.artificialRisk, "国土地理院", "why--risk");
    } else if (t.artificialUnread) {
      // 読めなかったことを黙らない。自然の地形だけを出すと、手が入っていない土地に見える（掟 §1）
      段.push(`<div class="why__item"><p class="why__v why__none">${esc(KonjakuWords.ARTIFICIAL_UNREAD)}</p></div>`);
    }
    // 書かれていない区分がある。黙って空にしない
    if (!t.why && !t.risk)
      段.push(`<p class="why__v why__none">この区分には、成り立ちの説明が書かれていません</p>`);
    else if (!t.risk)
      段.push(`<p class="why__v why__none">この区分には、起こりうることが書かれていません</p>`);
    whySec.hidden = false;
    whyEl.innerHTML = 段.join("");
  }

  // 答えまで描けたら終わる約束を返す。続く節は、届いた順にあとから出る。
  return draw();
};

// ---- /deep の画面 ----
//   場所は URL から。読む口は place-arg.js の 1 か所（同じ問いに答える実装を 2 つ持たない）。
//   器が HTML に在るのは /deep だけ。/saved では、read-wide.js が器を作って呼ぶ。
(() => {
  const root = document.getElementById("doc");
  if (!root) return;
  const arg = KonjakuPlaceArg.readPlace(new URLSearchParams(location.search));
  KonjakuDeep(root, arg, {
    戻る道: (el, 行き先) => {
      KonjakuBack.wire(el, 行き先, "この場所を地図で見る");
      document.getElementById("phoneBack").href = 行き先;   // 狭い幅の「← 地図」（上の帯）
    },
    境目を数える: (判定) => globalThis.Konjaku計測?.起こす("border_judged", { 境目: 判定 }),
  });
  // ---- 計測 ----
  //   ⚠ **深掘りを開いたことだけ数える。**⚠ **どこを深掘りしたかは送らない。**
  //   ⚠ **出どころも一緒に送る**（⚠ 共有リンクから来たのか、⚠ 地図から来たのか）。
  Konjaku計測.起こす("page_load", { page: "deep", 入口: arg.state === "ok" ? "link" : "default" });
})();
