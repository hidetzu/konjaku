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
import * as KonjakuBounds from "../domain/bounds.js";
import * as KonjakuNearMap from "../domain/nearby/map-range.js";
import * as KonjakuPlaceArg from "../domain/place/url.js";
import * as KonjakuPoint from "../domain/point.js";
import * as KonjakuBack from "./back.js";
import * as KonjakuLand from "../source/land.js";
import * as KonjakuGround from "../source/land/ground.js";
import * as KonjakuMeasure from "../source/measure/measure.js";
import * as KonjakuMonument from "../source/nearby/monuments.js";
import * as KonjakuSaved from "../source/saved/saved-places.js";
import * as KonjakuStatic from "../source/static-json.js";
import * as Konjaku from "../source/verify.js";
import * as KonjakuAnswer from "../text/answer.js";
import * as KonjakuEsc from "../text/escape-html.js";
import * as KonjakuHeadline from "../text/headline.js";
import * as KonjakuWords from "../text/words.js";

// 読み物を描く関数を作る。部品（答える関数）は、入口の deep-entry.js が渡す
const createDeepPage = (parts) => (root, arg, host) => {
  "use strict";
  const { backLink, countBorder } = host ?? {};

  const $ = (id) => root.querySelector(`#${id}`);
  const { esc } = KonjakuEsc;
  const backEl = $("back"), placeEl = $("place"), glossEl = $("gloss"), termEl = $("term");
  const glossSrcEl = $("glossSrc"), glossSubEl = $("glossSub"), glossNoteEl = $("glossNote");
  const whySec = $("whySec"), whyEl = $("why");
  const groundSec = $("groundSec"), groundH = $("groundH"), groundScope = $("groundScope");
  const groundEl = $("ground"), groundFrom = $("groundFrom"), groundNote = $("groundNote");
  const groundMore = $("groundMore");
  const nearSec = $("nearSec"), nearEl = $("near"), nearMap = $("nearMap"), nearItems = $("nearItems");
  const borderNote = $("borderNote"), monLead = $("monLead"), nearFrom = $("nearFrom");
  const farFold = $("farFold"), farLead = $("farLead"), farItems = $("farItems"), farNote = $("farNote");
  const readSec = $("readSec"), readEl = $("read"), readMiss = $("readMiss");
  const timeSec = $("timeSec"), timeLead = $("timeLead"), timeNote = $("timeNote"), timeMiss = $("timeMiss");
  const photo = $("photo"), photoThen = $("photoThen"), photoNow = $("photoNow"), photoEras = $("photoEras");
  const aroundFold = $("aroundFold"), aroundLead = $("aroundLead"), aroundMiss = $("aroundMiss");
  const sharesEl = $("shares"), aroundNote = $("aroundNote");

  // 1 行を出す。空なら、行ごと隠す（中身の無い枠を残さない）。
  const say = (el, text) => { el.textContent = text; el.hidden = !text; };
  // 押すと開く 1 段。見出しは、読まなくても中身が分かる字にする。
  const fold = (heading, contents) => {
    const d = document.createElement("details"); d.className = "fold";
    const s = document.createElement("summary"); s.textContent = heading;
    d.append(s, ...contents);
    return d;
  };

  // 戻る道。入口が 3 つあるので、行き先を名指しできない。
  //   地図 → ここ         地図へ戻るのが自然
  //   保存の一覧 → ここ   一覧へ戻るのが自然
  //   共有リンクで直接    どちらでもない。「もどる」は嘘になる
  //
  // 同じサイトから来たかは document.referrer で分かる。history.length では分からない
  //   （実測 2026-08-30: 直接ひらいても 2 になる）。
  // 戻る道。同じ形を保存の一覧も持つので、back.js の 1 か所に出した（2026-09-01）。
  const toMap = (() => {
    let remembered = null;
    try { remembered = sessionStorage.getItem(KonjakuPlaceArg.MEMORY); } catch { /* 使えない端末では、場所つきで戻す */ }
    return KonjakuPlaceArg.mapUrl(arg, remembered);
  })();
  backLink?.(backEl, toMap);

  // 保存した控えから、この地点の名前を引く。控えの形は saved-places.js が持つ。
  //   名前が無いこともある（地理院に聞けなかった保存）。そのときは黙る。
  function nameOf(point) {
    try {
      const r = KonjakuSaved.load(localStorage);
      const hit = r.ok ? KonjakuSaved.findAt(r.list, point) : null;
      return hit?.name ?? null;
    } catch { return null; }
  }

  async function draw() {
    if (arg.state !== "ok") {
      // 場所が無い／読めない。どちらも「その場所が存在しない」ではない（domain/place/url.js）
      glossEl.textContent = arg.state === "bad"
        ? "この住所は読み取れませんでした"
        : "場所が選ばれていません";
      placeEl.textContent = "";
      whySec.hidden = true;
      return;
    }
    const { point } = arg;
    const name = nameOf(point);
    placeEl.textContent = name ?? KonjakuAnswer.WHERE.map;

    // 見出しは「問いへの近さ」順（docs/adr/0075）。散歩中の画面と同じ規則を使う。
    //   同じ場所で、トップは「ここは 田 でした」、ここは「ここは、川や海が…」だった。
    //   land.js が覚えているので、取りに行く回数は増えない。
    // ⚠ 正規化済みを受け取る（2026-10-03。`docs/adr/0109`）。⚠ ここで生の返りを解釈しない
    const meijiPromise = parts.meijiAnswer(point);
    const t = await parts.landform(point).catch(() => null);
    // いまの地形を言えなくても、ほかの資料は読む。1 つ読めないだけで、画面を止めない
    const landform = t?.ok ? t.value : null;
    // 言葉は answer.js / words.js から借りる。ここで書かない（domain.md）
    // ⚠ 何に落とすかは land.js が決めている（掟 6。⚠ 前はここと top.js の 2 か所にあった）
    const meiji = await meijiPromise;
    const cannotIssue = landform ? "" : t?.state === Konjaku.STATE.ABSENT ? "absent" : "unread";
    const { label, head, sub, note, ending } =
      KonjakuHeadline.composeHeadline(KonjakuHeadline.toHeadlineAnswers({ landform, cannotIssue, isCoarseClass: !t?.fine, meiji }));
    glossSrcEl.textContent = label; glossSrcEl.hidden = !label;
    glossEl.replaceChildren(head.slice(0, head.length - ending.length));
    if (ending) {   // 「でした」の途中で折らない（地図の答えと同じ）
      const b = document.createElement("span");
      b.className = "ans__end"; b.textContent = ending;
      glossEl.append(b);
    }
    glossSubEl.textContent = sub; glossSubEl.hidden = !sub;
    // 答えの限界。字は answer.js が持つ（ここでは書かない）。
    glossNoteEl.textContent = note; glossNoteEl.hidden = !note;
    termEl.textContent = landform ? KonjakuAnswer.landTerm(landform) : ""; termEl.hidden = !landform;
    drawTime(point);
    drawWhy(point, t, meiji);
    drawGround(point);
    drawNear(point, t);
    drawAround(point);
    drawRead(point, t);
  }

  // 1 回の深掘りで 1 回だけ数える（⚠ 同じ地点を数え直さない）。
  //   ⚠ 画面が再描画されても、⚠ 分母が水増しされないようにする。
  let isCounted = false;
  const tally = (verdict) => {
    if (isCounted) return;
    isCounted = true;
    countBorder?.(verdict);
  };

  // 近くにあるもの ── 土地の境目と、災害の碑。
  //   小さい地図に番号で示し、下に同じ番号で、名前と、ここからの距離を言う。
  //   地図に入らない碑は「少し遠い碑」に畳む。
  //
  //   ⚠ 碑があることと、この場所が被災したことは別。だから断りを必ず添える。
  //     碑が 1 つも無いときも黙らない（掟 §1）。
  //   ⚠ 地形分類が無い土地では、境目は何も言わない（2026-09-05。できないことから書き始めない）。
  //   ⚠ 災害の名と種別は、出典の字をそのまま出す。年を 1 つに丸めない（「(1884、他)」もある）。
  //   ⚠ 距離は、選んだ場所から測っている。「現在地から」とは言わない。
  const disasterNote = KonjakuAnswer.MONUMENT_NOTE;
  const numberedMap = { z: 16, width: 480, height: 360, margin: 24 };   // 東京で約 930m × 700m

  async function drawNear(point, landform) {
    const fetchFile = (p) => KonjakuStatic.fetchFile(p)
      .then((r) => (r.state === "ok" ? r.data : Promise.reject(new Error(r.why))));
    const [b, m] = await Promise.all([
      parts.border(point).catch(() => null),
      KonjakuMonument.nearby(point, fetchFile).catch(() => ({ state: "unreachable", items: [] })),
    ]);
    // どの土地で成立するかを数える（2026-09-30。hidetzu/konjaku#481）。
    //   ⚠ 出せたときだけ数えると、分母が作れない。出せなかったときも送る。
    //   ⚠ 送るのは 5 通りのどれか、だけ。座標も距離も区分名も送らない。
    //   ⚠ 判定は ok でも区分名が引けないことがある（対照表が読めなかったとき）。
    tally(!b ? "読めなかった"
      : b.ok ? (b.value && b.from ? "ok" : "読めなかった")
      : (b.why && KonjakuMeasure.BORDERS?.has(b.why)) ? b.why
      : "読めなかった");

    const B = KonjakuAnswer.BORDER;
    const border = b?.ok && b.value && b.from
      ? { point: b.point, m: b.m, name: B.name(b.value), rows: [B.directionText(b)] } : null;
    const monumentList = m.items.map((it) => ({
      point: KonjakuPoint.createPoint(it), m: it.distM, name: it.name,
      rows: [KonjakuAnswer.MONUMENT.fromHere(it.distM),
        ...KonjakuAnswer.MONUMENT.description(it, `　［${it.disasterKind}］`)],
    }));

    const { fits, doesNotFit, frame } = fitToMap(point, [...(border ? [border] : []), ...monumentList].sort((x, y) => x.m - y.m));
    // 境目は畳まない。地図に入らないときは、番号なしで並べる
    nearItems.replaceChildren(...fits.map((x, i) => surroundingRows(x, i + 1)),
      ...doesNotFit.filter((x) => x === border).map((x) => surroundingRows(x)));
    const farMonuments = doesNotFit.filter((x) => x !== border);
    nearEl.hidden = !nearItems.children.length;
    nearMap.hidden = !fits.length;
    if (fits.length) nearMap.innerHTML = layImage({ base: `${Konjaku.GSI}/pale`, ext: "png", ...frame })
      + placeNumbers(fits, frame.point)
      + `<span class="near__here" style="left:${frame.point.left}%;top:${frame.point.top}%"></span>`
      + creditTag;
    farFold.hidden = !farMonuments.length;
    farLead.textContent = `少し遠い碑（${farMonuments.length} つ）`;
    farItems.replaceChildren(...farMonuments.map((x) => surroundingRows(x)));

    // 区分の境目であって、現地の見た目の境目ではない。読めなかったときは、そう言う。
    //   境目は足元の区分から測るので、足元の地形を読めなければ、境目も読めない（地図の「近く」と同じ）
    const isLandformUnread = !landform || landform.state === Konjaku.STATE.UNREACHABLE;
    say(borderNote, border ? B.note
      : isLandformUnread || !b || b.ok || b.state === Konjaku.STATE.UNREACHABLE ? B.failed : "");
    say(monLead, m.state === "unreachable"
      ? KonjakuAnswer.MAP.monumentsUnreadable
      : !monumentList.length ? KonjakuAnswer.MONUMENT.absent(KonjakuMonument.RADIUS_M)
      : monumentList.length > farMonuments.length ? disasterNote : "");
    // 断りは、碑の在る所に置く。碑が「少し遠い碑」にだけ在るときは、その中で言う
    say(farNote, monumentList.length && monumentList.length === farMonuments.length ? disasterNote : "");
    say(nearFrom, [border ? B.credit : "",
      m.state === "unreachable" ? "" : KonjakuAnswer.MONUMENT.credit].filter(Boolean).join("　"));
    nearSec.hidden = false;
  }

  // 番号と、ずらしたときに元の場所と結ぶ線。どちらへずらすかは map-range.js が決める。
  function placeNumbers(items, here) {
    const { width, height } = numberedMap;
    // 地図の px で測る。地図がいちばん狭い（約 296px）ときの大きさで見れば、広いときも重ならない
    const rem = parseFloat(getComputedStyle(root.ownerDocument.documentElement).fontSize) * width / 296;
    const gap = 1.5, toMapPx = (p) => [p.left / 100 * width, p.top / 100 * height];
    const directions = KonjakuNearMap.placeNumbers(items.map(toMapPx), toMapPx(here), { gap, labelSize: 1.75, rem });
    const offset = (n) => `${(n * gap).toFixed(3)}rem`;
    const lines = items.map((x, i) => directions[i]
      && `<span class="near__lead" style="left:${x.left}%;top:${x.top}%;transform:rotate(${Math.atan2(directions[i][1], directions[i][0]).toFixed(3)}rad)"></span>`);
    const numbers = items.map((x, i) => {
      const [u, v] = directions[i] ?? [0, 0];
      return `<span class="near__no" style="--x:calc(${x.left}% + ${offset(u)});--y:calc(${x.top}% + ${offset(v)})">${i + 1}</span>`;
    });
    return lines.filter(Boolean).join("") + numbers.join("");
  }

  const surroundingRows = (x, numberLabels) => {
    const li = document.createElement("li"); li.className = "near__item";
    if (numberLabels) {
      const n = document.createElement("span"); n.className = "near__no"; n.textContent = numberLabels;
      li.append(n);
    }
    const bodyEl = document.createElement("div"); bodyEl.className = "near__body";
    const add = (cls, t) => { const p = document.createElement("p"); p.className = cls; p.textContent = t; bodyEl.append(p); };
    add("near__name", x.name);
    for (const t of x.rows) add("near__line", t);
    li.append(bodyEl);
    return li;
  };

  // どれを地図に入れるか、地図をどこに置くかは map-range.js が決める。
  function fitToMap(point, items) {
    const { z, width, height, margin } = numberedMap;
    const fit = KonjakuNearMap.fitPlaces(point, items.map((x) => x.point ?? null),
      { zoom: z, width: width, height: height, margin: margin });
    return { fits: fit.inside.map(({ index, left, top }) => ({ ...items[index], left: left, top: top })),
      doesNotFit: fit.outside.map((index) => items[index]),
      frame: { z, x0: fit.x0, y0: fit.y0, width, height, point: { left: fit.here.left, top: fit.here.top } } };
  }

  // この一帯の地盤と揺れ（J-SHIS）。
  //   微地形と揺れの見込みを、因果でつながない。別々の項目として並べるだけ。
  //   低い値を「安全」と読ませない。断りは必ず添える（削らない）。
  //   「無い」と「取れなかった」を分ける（docs/adr/0056）。
  async function drawGround(point) {
    groundSec.hidden = true;
    groundEl.innerHTML = ""; groundMore.replaceChildren();
    const W = KonjakuAnswer.GROUND;
    // 失敗は、番号と中身を付けて投げる。ground.js が「無い」と「取れなかった」を分けるのに要る。
    const fetchFile = async (u) => {
      const r = await fetch(u, { signal: AbortSignal.timeout(Konjaku.TIMEOUT_MS) });
      if (r.ok) return r.json();
      throw Object.assign(new Error(String(r.status)), { status: r.status, content: await r.json().catch(() => null) });
    };
    const r = await KonjakuGround.nearby(point, fetchFile)
      .catch(() => ({ soil: { state: "unreachable" }, forecast: { state: "unreachable" } }));
    // どちらも無いなら、節ごと出さない（海の上がこれ）。黙るのではなく、
    //   そこはそもそも「この資料の対象範囲」ではない。
    if (r.soil.state === "absent" && r.forecast.state === "absent") return;

    groundH.textContent = W.heading;
    groundScope.textContent = W.range;
    groundSec.hidden = false;

    const appendTerm = (k, v, weak, offsetPoint = groundEl) => {
      const d = document.createElement("div"); d.className = "why__item";
      const a = document.createElement("p"); a.className = "why__k"; a.textContent = k;
      const b = document.createElement("p");
      b.className = weak ? "why__v why__none" : "why__v"; b.textContent = v;
      d.append(a, b); offsetPoint.append(d); return d;
    };

    // 揺れやすさの値は、押すと開く。読めなかった・資料が無いときは、畳まずに言う。
    if (r.soil.state === "ok") {
      const contents = document.createElement("div"); contents.className = "why";
      if (r.soil.microLandform) appendTerm(W.microLandform, r.soil.microLandform, false, contents);
      if (r.soil.amplification !== null) {
        const d = appendTerm(W.amplification, String(r.soil.amplification), false, contents);
        // 数字の右に、同じ行のまま目盛りを置く（行が増えない）。
        //   1.0 を基準の目印にする。目盛りの端は 3.0（J-SHIS の表層地盤で見る範囲の上）。
        //   ⚠ ここで「危険／安全」の判定はしない。値をそのまま長さにするだけ。
        const tick = document.createElement("span");
        tick.className = "scale"; tick.setAttribute("aria-hidden", "true");
        tick.style.setProperty("--p", Math.max(0, Math.min(1, r.soil.amplification / 3)));
        tick.style.setProperty("--base", 1 / 3);
        d.querySelector(".why__v").append(tick);
        // 何に対する比かを、出典の定義の言葉で言う（読み方の足場）。
        const scale = document.createElement("p");
        scale.className = "scale__note"; scale.textContent = W.amplificationScale;
        d.append(scale);
      }
      if (contents.children.length) groundMore.append(fold(W.valueWithReading, [contents]));
    } else {
      appendTerm(W.microLandform, r.soil.state === "absent" ? W.absent.soil : W.failed.soil, true);
    }

    if (r.forecast.state === "ok") {
      const d = appendTerm(W.forecast, "");
      d.querySelector(".why__v").remove();
      const ul = document.createElement("ul"); ul.className = "ground__list";
      for (const x of r.forecast.level) {
        const li = document.createElement("li");
        const k = document.createElement("span"); k.className = "ground__k";
        k.textContent = W.intensity(x.key);
        const v = document.createElement("span"); v.className = "ground__v";
        v.textContent = KonjakuAnswer.formatProbability(x.probability);
        // 4 つの値を見くらべられるようにする。字と字のあいだの空きに置くので、行は増えない。
        //   ⚠ 読み上げからは外す（隣に同じ値の字がある）。⚠ 長さは確率そのもの。
        const band = document.createElement("span");
        band.className = "ground__bar"; band.setAttribute("aria-hidden", "true");
        band.style.setProperty("--p", Math.max(0, Math.min(1, x.probability)));
        li.append(k, band, v); ul.append(li);
      }
      d.append(ul);
    } else {
      appendTerm(W.forecast, r.forecast.state === "absent" ? W.absent.forecast : W.failed.forecast, true);
    }

    // 値の断りと出典は、値を 1 つでも出したときだけ
    const hasValue = r.soil.state === "ok" || r.forecast.state === "ok";
    groundFrom.textContent = hasValue ? W.credit : "";
    groundNote.textContent = hasValue ? W.note : "";
    groundFrom.hidden = groundNote.hidden = !hasValue;

    // 公式のハザードマップへ渡す（hidetzu/konjaku#446。docs/adr/0090）。
    //   洪水・津波・高潮・土砂災害は、こちらでは判定しない。
    //   ⚠ この節を出すときだけ置く（押しても何も無い導線を作らない。docs/adr/0026）。
    //   ⚠ 座標が読めていないときは置かない（渡す場所が無い）。
    if (!$("hazard") && arg.state === "ok") {
      const H = KonjakuAnswer.HAZARD;
      const a = document.createElement("a");
      a.id = "hazard"; a.className = "hazard";
      a.href = H.url(arg.point);
      a.target = "_blank"; a.rel = "noopener";
      const k = document.createElement("span"); k.className = "hazard__k"; k.textContent = H.viewLink;
      const v = document.createElement("span"); v.className = "hazard__v"; v.textContent = H.suffix;
      a.append(k, v);
      groundSec.append(a);
    }
  }

  // 標高。散歩中は出さないと決めてある（docs/adr/0059）。
  //   その 1 行に紙面を割く値打ちが、散歩中の判断には無かった。
  //   帰宅後は前提が違う。「なぜ液状化のリスクがあるのか」に直接効く（2026-08-29。Owner 判断）。
  //   3 状態を言い分ける。取れなかったことを「無い」と言わない。
  //   値は畳んだ中に置く。読めなかったこと、記録が無いことは、畳まずに言う。
  const elevationRow = (e) => {
    const p = document.createElement("p");
    p.className = "elev";
    if (!e || e.state === Konjaku.STATE.UNREACHABLE) {
      p.innerHTML = `<span class="why__none">標高は、うまく読み込めませんでした</span>`;
      return { p, present: false };
    }
    if (!e.ok || !Number.isFinite(e.value)) {
      p.innerHTML = `<span class="why__none">この場所の標高は、記録されていません</span>`;
      return { p, present: false };
    }
    // 海面より低いかどうかは、そのまま言う。言い換えない
    const isBelowSea = e.value < 0;
    p.innerHTML =
      `標高 <span class="v">${esc(e.value.toFixed(2))}m</span>`
      + (isBelowSea ? "（海面より低い）" : "")
      + `<span class="from">${esc(e.evidence?.source ?? "国土地理院")}から読んだ、この 1 点だけの値です</span>`;
    return { p, present: true };
  };

  // この画面が読んだ資料。どこから引いたのかを、読んだ人がたどれるようにする。
  //   「読んだもの」だと、何を読んだ話なのかが伝わらなかった（2026-08-29。Owner 指摘）。
  //   β 版も同じものを出していた。読み物としては重いので、いちばん下に置く。
  //   ⚠ 取れなかったものは、取れなかったと書く。空欄にしない（掟 §1）。
  async function drawRead(point, t) {
    const rowList = [];
    let hasFailed = false;   // 読めなかった資料が 1 つでも在るか
    const add = (name, content) => rowList.push(
      `<div><dt>${esc(name)}</dt><dd>${content}</dd></div>`);
    // 生の URL を並べない（2026-09-01。Owner 指示）。
    //   仮想利用者 6 名のうち 1 名が「生 URL そのものではなく、資料名を押すと
    //   出典に行ける形だと使いやすい」と答えた。行き先は変えていないので、
    //   出典へ直接行けること（別の 1 名が挙げた利点）は失っていない。
    //
    //   資料名は、こちらで要約しない。verify.js が実際に読んでいるタイルの
    //   名乗りをそのまま書く（LFC_NAT / LFC_ART / swale / dem）。
    const link = (u, name) => `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(name)}</a>`;

    // 読めなかった行は、消さずにそう言う。資料が無い（404）ときは、これまでどおり言わない（掟 §1）。
    const couldNotRead = (name) => { hasFailed = true; add(name, `うまく${esc(KonjakuWords.UNREAD)}`); };

    const ev = t?.evidence ?? {};
    if (!t || t.state === Konjaku.STATE.UNREACHABLE) couldNotRead("いまの地形分類");
    else if (t.value && ev.tile) add("いまの地形分類", `${link(ev.tile, "国土地理院「地形分類（自然地形）」")}<br>区分コード ${esc(String(ev.code ?? "—"))}`
      + (ev.detail ? `・${esc(ev.detail)}` : ""));
    if (ev.artificialTile) add(KonjakuAnswer.humanMadeLabel(t.artificial),
      `${link(ev.artificialTile, "国土地理院「地形分類（人工地形）」")}<br>区分コード ${esc(String(ev.artificialCode ?? "—"))}`);
    else if (t?.artificialUnread) couldNotRead(KonjakuAnswer.humanMadeLabel());

    const m = await KonjakuLand.meijiPoint(point).catch(() => null);
    if (m?.evidence?.tile) {
      const px = m.evidence.pixel;
      add("明治期の低湿地", `${link(m.evidence.tile, "国土地理院「明治期の低湿地」")}`
        + (px ? `<br>タイル ${esc(String(px[0]))}/${esc(String(px[1]))} の画素 (${esc(String(px[2]))}, ${esc(String(px[3]))})` : ""));
    } else if (KonjakuLand.toMeijiAnswer(m).reason === "unreachable") couldNotRead("明治期の低湿地");
    const e = await KonjakuLand.elevation(point).catch(() => null);
    if (e?.evidence?.tile) add("標高", `${link(e.evidence.tile, "国土地理院「標高タイル」")}`
      + (e.evidence.source ? `<br>${esc(e.evidence.source)}` : ""));
    else if (!e || e.state === Konjaku.STATE.UNREACHABLE) couldNotRead("標高");

    const f = await KonjakuLand.photos(point).catch(() => null);
    if (f?.eras?.length) {
      const remaining = KonjakuLand.remainingEras(f);
      const failedCount = KonjakuLand.unreadableEras(f);
      if (failedCount.length) hasFailed = true;
      add("空中写真", KonjakuWords.photoRecord({ remaining: remaining.length, failedCount: failedCount.length, all: f.eras.length })
        .map(esc).join("<br>"));
    }
    if (!rowList.length) return;
    // 読めなかった資料が在ることは、畳んだままでも分かるようにする。
    //   数は言わない。ここに並ぶのは画面が読む資料の一部で、碑や揺れの値は入っていない。
    say(readMiss, hasFailed ? "うまく読み込めなかったものがあります" : "");
    readSec.hidden = false;
    readEl.innerHTML = rowList.join("");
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
  const AROUND = { eastWest: 600, northSouth: 400 };   // 地点から片側。合わせて約 1.2km × 0.8km

  async function drawAround(point) {
    aroundFold.hidden = true; say(aroundMiss, "");
    const bounds = KonjakuBounds.createBoundsAround(point, AROUND);
    const a = bounds && await KonjakuLand.meijiArea(bounds).catch(() => null);
    if (!a) return;                                  // 取れなかったか、地球の端で範囲を作れない。黙る
    // 1 枚も見ていない。前の verify.js は範囲の形が違い、何も頼まずに返す。「色が付いていません」と言わない
    if (!Object.values(a.tiles).some(Boolean)) return;
    // 土地の区分だけの割合。堤防は線なので入っていない（land.js）
    const shares = KonjakuLand.areaShares(a);
    // 読めないタイルがある／この地域では作られていない／土地の区分の画素が無い
    const note = KonjakuAnswer.areaNote(a, shares);
    if (note) {
      // 字は answer.js の 1 か所から借りる。畳まずに言う。
      //   2026-08-31 に踏んだ: トップだけ言い直したら、ここが古い字のまま残った。
      //   読めなかったときの字は、自分で「明治期の地図」と名乗る。ほかの字は名乗らないので、頭に付ける。
      say(aroundMiss, a.tiles.unreachable ? note : `明治期の一帯: ${note}`);
      nearSec.hidden = false;
      return;
    }
    // 0% に丸まるものは出さない。出すと「在るのに 0」に見える。
    //   下の断りの数も、ここから作る。別に書くと、切る所と字がずれる（1% と書いていた）
    const MIN_SHOWN = 0.005;
    const shownShares = shares.items.filter(([, n]) => n / shares.denominator >= MIN_SHOWN);
    aroundFold.hidden = false;
    nearSec.hidden = false;
    aroundLead.textContent = "明治期、この一帯はどうだったか";
    sharesEl.innerHTML = shownShares.map(([name, n]) => {
      const pc = Math.round(n / shares.denominator * 100);
      return `<li><span class="bar"><i style="width:${pc}%"></i></span>`
        + `<span class="pc">${pc}%</span><span class="nm">${esc(name)}</span></li>`;
    }).join("");
    // 分母を必ず書く。数えられなかったぶんも隠さない
    const rest = shares.items.length - shownShares.length;
    aroundNote.textContent =
      `約 1.2km × 0.8km で数えた ${shares.denominator.toLocaleString()} 画素の割合です。`
      + (a.transparentPixels
        ? `ほかに、色の付いていない画素が ${a.transparentPixels.toLocaleString()} ありました。`
          + `「何も無かった」という意味ではありません。`
        : "")
      + (rest ? `${MIN_SHOWN * 100}% 未満の ${rest} 区分は、省いています。` : "")
      + KonjakuAnswer.areaLineNote(shares.line);
  }

  // どう変わったか。この画面の主役。
  //   大きい 1 枚に、年代のボタン。幅があるときは、右に「現在」を並べて見くらべる（deep.css）。
  //   読むのは、いま見せている絵だけ。ほかの年代は、押されてから読む。
  //
  //   ⚠ 絵の中身は読まない。「この年代に何が写っているか」はこちらでは言わない。
  //     判定にすると、推定を実測のように見せることになる（掟 §1）。
  //     言うのは「いつの絵か」までで、読むのは利用者。
  const photoWindow = { width: 320, height: 240 };   // 切り取る広さ（タイルの px）。東京で約 620m × 460m

  // タイルを、窓に掛かるぶんだけ敷く。x0・y0 は、窓の左上（その縮尺の、世界の px）。
  //   ⚠ 置く位置と大きさは、窓に対する割合（%）で書く。窓の幅は画面で変わる。
  //     px で書くと、真ん中の印がこの地点からずれる（実際にずれていた）。
  function layImage({ base, ext, z, x0, y0, width, height, pointTile }) {
    const out = [];
    for (let x = Math.floor(x0 / 256); x * 256 < x0 + width; x++)
      for (let y = Math.floor(y0 / 256); y * 256 < y0 + height; y++) {
        // その地点が乗っている 1 枚に印を付ける。絵が届いたかは、この 1 枚で見る（届きを見る）
        const site = pointTile && x === pointTile.x && y === pointTile.y ? " data-point" : "";
        out.push(`<img src="${esc(`${base}/${z}/${x}/${y}.${ext}`)}" alt="" loading="lazy"${site}`
          + ` style="left:${(x * 256 - x0) / width * 100}%;top:${(y * 256 - y0) / height * 100}%;`
          + `width:${256 / width * 100}%;height:${256 / height * 100}%">`);
      }
    return out.join("");
  }
  // この地点を真ん中に置いた、写真の窓
  const createPhotoPane = (base, z, x, y, px, py, ext) => layImage({ base, ext, z, ...photoWindow, pointTile: { x, y },
    x0: x * 256 + px - photoWindow.width / 2, y0: y * 256 + py - photoWindow.height / 2 });

  // 空中写真の見出し。数えるだけ。字は words.js の 写真。
  //   ⚠ 明治期の地図が作られていない地域（absent）と、読めなかったとき（unreachable）は、
  //     明治期を見せていない。地図は在るが、この点に区分が無い・読み取れない・線（堤防）のときは、見せている。
  function photoHeading(f, meijiReason) {
    const eras = f?.eras ?? [];
    return KonjakuWords.photo({
      remaining: KonjakuLand.remainingEras(f).length,
      failedCount: eras.length ? KonjakuLand.unreadableEras(f).length : null,
      meiji: meijiReason !== "absent" && meijiReason !== "unreachable",
    }).heading;
  }

  // 絵の出典。どの絵の右下にも、いつも出す（地図の画面と同じ置き場所）。
  //   その場で読み込む地理院タイルは、出典の字と、一覧へのリンクの両方が利用の条件。
  const creditTag = `<a class="frame__cite" href="https://maps.gsi.go.jp/development/ichiran.html"`
    + ` target="_blank" rel="noopener"><span class="frame__citeText">出典 国土地理院</span></a>`;

  // 絵を読めなかった枠の、窓の中身。
  const unreadableWindow = () => `<p class="frame__miss">${esc(KonjakuWords.UNREAD)}</p>`;

  // 並べた絵が届いたかを、枠ごとに見る。
  //   残っていると確かめたあとでも、絵は届かないことがある。空の枠のままだと、写真があるように見える。
  //   見るのはその地点の 1 枚だけ。まわりの 3 枚は窓の外に出ることがあり、届いても絵は見えない。
  //   届くまでは「絵の無い枠」（破線）。届いたら外す。読めなかったら、枠は残して字で言う
  //     （枠ごと隠すと、残っている年代まで消える）。
  //   ⚠ <img> の失敗からは、404 か通信かが分からない。「無い」とは言わない。
  function watchArrival(frame) {
    for (const img of frame.querySelectorAll("img[data-point]")) {
      const win = img.closest(".frame__win");
      // 枠は使い回す。続けて選ばれたときに、前の絵の返事で、いまの絵の枠を書き替えない
      const isCurrentImage = () => frame.contains(img);
      img.addEventListener("load", () => { if (isCurrentImage()) frame.classList.remove("frame--none"); });
      img.addEventListener("error", () => {
        if (!isCurrentImage()) return;
        frame.classList.add("frame--unread");
        // いつの絵かは残す。絵が無いので、出典は外す
        for (const e of win.querySelectorAll("img, .frame__cite")) e.remove();
        win.insertAdjacentHTML("afterbegin", unreadableWindow());
      });
    }
  }

  async function drawTime(point) {
    timeSec.hidden = true;
    const frame = [];
    let absent = "";

    // ① 明治期の地図。タイルの URL は verify.js が控えている
    const m = await KonjakuLand.meijiPoint(point).catch(() => null);
    const a = KonjakuLand.toMeijiAnswer(m);
    // 画素の位置まで控えているときだけ絵を出す。
    //   資料が作られていない地域では、タイルは控えていても画素が無い（実際に踏んだ）。
    if (m?.evidence?.tile && Array.isArray(m.evidence.pixel) && m.evidence.pixel.length === 4) {
      const px = m.evidence.pixel;   // [x, y, px, py]
      const base = Konjaku.tileSource(m.evidence.tile);
      const z = Number(m.evidence.tile.match(/\/(\d+)\/\d+\/\d+\.\w+$/)?.[1] ?? 16);
      // ⚠ **ここも断定していた**（2026-10-03。`docs/adr/0109`）。
      //   ⚠ **読み取れなかったときと、⚠ 線型（堤防）のときに、⚠ 「○○ でした」と書いていた。**
      //   ⚠ **面の分類のときだけ言い切る。**⚠ **ほかは、なぜ言えないかを字にする。**
      //   線（堤防）は、描かれているとだけ言う（字は answer.js。字を決めていない線は、前のまま）。
      frame.push({ image: createPhotoPane(base, z, px[0], px[1], px[2], px[3], "png"),
                year: "明治期",
                explanation: a.kind === "area" ? `${a.value} でした`
                  : (a.kind === "structure" && KonjakuAnswer.MEIJI_DRAWN[a.value])
                    || (KonjakuAnswer.MEIJI_NONE[a.reason] ?? KonjakuAnswer.MEIJI_NONE.noClass) });
    } else {
      // 絵を出せないときも、枠は消さない。「含んでいない（404）」と「読めなかった」は別の字で言う。
      //   前は読めなかったときに枠ごと消えていて、明治期の資料が無い画面に見えた。
      //   絵が無いので、ボタンは作らない。なぜ無いかを、下に 1 行で言う。
      absent = KonjakuAnswer.MEIJI_NONE[a.reason] ? `明治期: ${KonjakuAnswer.MEIJI_NONE[a.reason]}` : "";
    }

    // ② 空中写真。残っている年代だけ。古い順は verify.js が並べ替えている
    const f = await KonjakuLand.photos(point).catch(() => null);
    const remaining = KonjakuLand.remainingEras(f);
    for (const e of remaining) {
      const base = Konjaku.tileSource(e.tile);
      const t = Konjaku.tileOf(point, e.z);
      frame.push({ image: createPhotoPane(base, e.z, t.x, t.y, t.px, t.py, e.ext),
                year: e.label, explanation: e.sub || "空中写真" });
    }

    // ③ いま。最新の空中写真（verify.js の LATEST）
    const L = Konjaku.LATEST;
    if (L) {
      const z = Math.min(Math.max(16, L.min), L.max);
      const t = Konjaku.tileOf(point, z);
      frame.push({ image: createPhotoPane(`${Konjaku.GSI}/${L.id}`, z, t.x, t.y, t.px, t.py, L.ext),
                year: L.label, explanation: L.sub });
    }

    if (!frame.length) return;
    timeSec.hidden = false;
    timeLead.textContent = photoHeading(f, a.reason);
    say(timeMiss, absent);

    const toImage = (frame, k) => {
      frame.className = "frame frame--none" + (frame === photoNow ? " photo__now" : "");
      frame.innerHTML = `<div class="frame__win">${k.image + creditTag}<p class="frame__y">${esc(k.year)}</p></div>`
        + `<figcaption class="frame__t">${esc(k.explanation)}</figcaption>`;
      watchArrival(frame);
    };
    const current = L ? frame.at(-1) : null;
    const select = (k) => {
      toImage(photoThen, k);
      photo.classList.toggle("photo--now", k === current);   // 幅があるとき、同じ絵を 2 枚並べない
      for (const [b, x] of buttons) b.setAttribute("aria-pressed", String(x === k));
    };
    const buttons = frame.map((k) => {
      const b = document.createElement("button");
      b.type = "button"; b.textContent = k.year;
      b.className = "photo__era" + (k === current ? " photo__era--now" : "");
      b.addEventListener("click", () => select(k));
      return [b, k];
    });
    // 選べる絵が 1 つなら、ボタンは出さない（押しても何も変わらない）
    photoEras.replaceChildren(...(frame.length > 1 ? buttons.map(([b]) => b) : []));
    photoEras.hidden = frame.length < 2;
    if (current) toImage(photoNow, current);
    select(frame[0]);
    // 絵の読み方は、こちらでは言わない。何が写っているかは利用者が読む
    timeNote.textContent =
      "どれも同じ場所、同じ広さです。真ん中の点が、この地点です。"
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
  //
  // 開いたままにするのは、いまの地形の成り立ちと「起こりうること」。
  //   人の手が入った地形の説明、明治期の区分の説明、標高は、押すと開く（2026-12-30。Owner 判断）。
  //   ⚠ 畳む見出しで、中に「起こりうること」が在ることを言う。
  //   ⚠ 読めなかったこと、書かれていないことは、畳まずに言う。
  async function drawWhy(point, t, meiji) {
    const appendTerm = (heading, sentence, provider, cls = "") => {
      const d = document.createElement("div"); d.className = `why__item ${cls}`.trim();
      const rowOf = (c, text) => { const p = document.createElement("p"); p.className = c; p.textContent = text; d.append(p); };
      if (heading) rowOf("why__k", heading);
      rowOf("why__v", sentence); rowOf("why__from", `— ${provider}`);
      return d;
    };
    const refuse = (sentence) => { const p = document.createElement("p"); p.className = "why__v why__none"; p.textContent = sentence; return p; };
    // 字も、何を断るかも、地図の画面と同じ landStory（answer.js）が決める。ここは置き場所だけ。
    const shownShares = [], artificialNote = [];
    let artificialRisk = "";
    for (const r of t?.ok && t.value ? KonjakuAnswer.landStory(t) : []) {   // 区分が無ければ、成り立ちは何も言わない
      const isRisk = r.type === "risk";
      if (r.isArtificial && isRisk) artificialRisk = r.heading;
      if (!r.heading) shownShares.push(refuse(r.sentence));
      // 人工地形の名は、畳んだ見出しが言う。中でもう一度は言わない
      else (r.isArtificial ? artificialNote : shownShares).push(appendTerm(r.isArtificial && !isRisk ? "" : r.heading, r.sentence, r.provider, isRisk ? "why--risk" : ""));
    }
    if (artificialNote.length) shownShares.push(fold(KonjakuAnswer.humanMadeLabel(t.artificial)
      + (artificialRisk && `と、${artificialRisk}`), artificialNote));
    whySec.hidden = !shownShares.length;
    whyEl.replaceChildren(...shownShares);

    // 明治期の区分の説明と、標高。どちらも後から届く。
    //   ⚠ 凡例は自分の配信物。落ちても節は出す（解説が添わないだけ）。
    //   ⚠ 解説の字は出典のまま。見出しは出典の名称（land-cover-classes.js の字と 4 件違う）。
    const areaClass = meiji?.kind === "area" && meiji.value;
    const [legend, e] = await Promise.all([
      areaClass ? Konjaku.swaleLegend().catch(() => null) : null,
      KonjakuLand.elevation(point).catch(() => null)]);
    const c = areaClass ? legend?.classes?.[areaClass] : null;
    const elevationText = elevationRow(e);
    if (!elevationText.present) whyEl.append(elevationText.p);
    const contents = [...(c?.gloss ? [appendTerm("", c.gloss, "国土地理院")] : []), ...(elevationText.present ? [elevationText.p] : [])];
    if (contents.length) whyEl.append(fold([...(c?.gloss ? [`明治期の区分「${c.name}」の説明`] : []),
      ...(elevationText.present ? ["この地点の標高"] : [])].join("と、"), contents));
    whySec.hidden = !whyEl.children.length;
  }

  // 答えまで描けたら終わる約束を返す。続く節は、届いた順にあとから出る。
  return draw();
};

// ---- /deep の画面 ----
//   場所は URL から。読む口は domain/place/url.js の 1 か所（同じ問いに答える実装を 2 つ持たない）。
//   器が HTML に在るのは /deep だけ。/saved では、read-wide.js が器を作って呼ぶ。
const start = ({ drawDeep, track }) => {
  const root = document.getElementById("doc");
  if (!root) return;
  const arg = KonjakuPlaceArg.readPlace(new URLSearchParams(location.search));
  drawDeep(root, arg, {
    backLink: (el, destination) => {
      KonjakuBack.wire(el, destination, "地図で見る");
      document.getElementById("phoneBack").href = destination;   // 狭い幅の「← 地図」（上の帯）
    },
    countBorder: (verdict) => track("border_judged", { border: verdict }),
  });
  // ---- 計測 ----
  //   ⚠ **深掘りを開いたことだけ数える。**⚠ **どこを深掘りしたかは送らない。**
  //   ⚠ **出どころも一緒に送る**（⚠ 共有リンクから来たのか、⚠ 地図から来たのか）。
  track("page_load", { page: "deep", entry: arg.state === "ok" ? "link" : "default" });
};

export { createDeepPage, start };
globalThis.KonjakuDeep = { createDeepPage, start };   // globalThis から引いている側（計算と静的の検査）のための橋
