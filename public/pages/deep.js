// くわしく画面。
//
// 地図の画面（top.js）とは、問いも時間も違う。
//   散歩中  ここは昔なんだった？  5 秒   地図が主役
//   帰宅後  なぜこうなった？      10 分  読み物
//
// 地図を持たない。ここは読む画面。場所は URL から受け取る。
// 頼むのは、ここ。どこから読むかは知らず、部品として受け取る。近く・地盤・写真・成り立ちの節は、届いた答えを渡されて描くだけ。
//
// 1 つの読み物は、1 つの器（<article>）と 1 つの場所で決まる。
//   使うのは 2 か所。この画面（/deep）と、広い幅の /saved の右側（read-wide.js）。
//   場所を替えるときは、器ごと新しくする。遅れて届いた前の場所の答えは、
//   外した器にしか書けないので、いまの場所に混ざらない。
//   器の外（document・URL）には触らない。計測も、知らせるだけで、送るかは呼び手が決める。
import * as KonjakuBounds from "../domain/point/bounds.js";
import * as KonjakuNearMap from "../map/map-range.js";
import * as KonjakuPlaceArg from "../application/place/url.js";
import * as KonjakuBack from "./back.js";
import * as KonjakuGroundSection from "./deep/ground.js";
import * as KonjakuNearSection from "./deep/near.js";
import * as KonjakuPhotosSection from "./deep/photos.js";
import * as KonjakuWhySection from "./deep/why.js";
import * as KonjakuAnswer from "../text/answer.js";
import * as KonjakuEraNames from "../text/era-names.js";
import * as KonjakuEsc from "../text/escape-html.js";
import * as KonjakuHeadline from "../text/headline.js";
import * as KonjakuLandNames from "../text/land-names.js";
import * as KonjakuWords from "../text/words.js";

const UNREACHABLE = "unreachable";

// 読み物を描く関数を作る。部品（答える関数）は、入口が渡す
const createDeepPage = (parts) => (root, arg, host) => {
  "use strict";
  const { backLink, countBorder } = host ?? {};

  const $ = (id) => root.querySelector(`#${id}`);
  const { esc } = KonjakuEsc;
  const backEl = $("back"), placeEl = $("place"), glossEl = $("gloss"), termEl = $("term");
  const glossSrcEl = $("glossSrc"), glossSubEl = $("glossSub"), glossNoteEl = $("glossNote");
  const readSec = $("readSec"), readEl = $("read"), readMiss = $("readMiss");

  // 1 行を出す。空なら、行ごと隠す（中身の無い枠を残さない）。
  const say = (el, text) => { el.textContent = text; el.hidden = !text; };
  // 押すと開く 1 段。見出しは、読まなくても中身が分かる字にする。
  const fold = (heading, contents) => {
    const d = document.createElement("details"); d.className = "fold";
    const s = document.createElement("summary"); s.textContent = heading;
    d.append(s, ...contents);
    return d;
  };
  // ここから下の 2 つは、近くの地図と写真の、両方の節が使う。
  // タイルを、窓に掛かるぶんだけ敷く。
  const layImage = ({ base, ext, zoom, frame, pointTile }) => KonjakuNearMap.layTiles(frame, zoom).map(({ x, y, left, top, width, height }) => {
    // その地点が乗っている 1 枚に印を付ける。絵が届いたかは、この 1 枚で見る（届きを見る）
    const site = pointTile && x === pointTile.x && y === pointTile.y ? " data-point" : "";
    return `<img src="${esc(`${base}/${zoom}/${x}/${y}.${ext}`)}" alt="" loading="lazy"${site}`
      + ` style="left:${left}%;top:${top}%;width:${width}%;height:${height}%">`;
  }).join("");
  // 絵の出典。どの絵の右下にも、いつも出す（地図の画面と同じ置き場所）。
  //   その場で読み込む地理院タイルは、出典の字と、一覧へのリンクの両方が利用の条件。
  const creditTag = `<a class="frame__cite" href="https://maps.gsi.go.jp/development/ichiran.html"`
    + ` target="_blank" rel="noopener"><span class="frame__citeText">出典 国土地理院</span></a>`;

  const nearSection = KonjakuNearSection.createNearSection(root, { tilesUrl: parts.tilesUrl, say, layImage, creditTag });
  const groundSection = KonjakuGroundSection.createGroundSection(root, { fold });
  const photosSection = KonjakuPhotosSection.createPhotosSection(root, { tilesUrl: parts.tilesUrl, latest: parts.latest, say, layImage, creditTag });
  const whySection = KonjakuWhySection.createWhySection(root, { fold });

  // 戻る道。入口が 3 つあるので、行き先を名指しできない。
  //   地図 → ここ         地図へ戻るのが自然
  //   保存の一覧 → ここ   一覧へ戻るのが自然
  //   共有リンクで直接    どちらでもない。「もどる」は嘘になる
  // 同じ形を保存の一覧も持つので、back.js の 1 か所に置く。
  const toMap = KonjakuPlaceArg.mapUrl(arg, parts.readPlaceMemory());   // 覚えが無ければ、場所つきで戻す
  backLink?.(backEl, toMap);

  // 見出しのあとで、もう一度聞く。控えが在ればそれを使い、読めなかったときだけ、読み直しになる
  const askLandCoverAgain = (point) => parts.findLandCover(point).catch(() => ({ state: UNREACHABLE }));

  async function draw() {
    if (arg.state !== "ok") {
      // 場所が無い／読めない。どちらも「その場所が存在しない」ではない
      glossEl.textContent = arg.state === "bad"
        ? "この住所は読み取れませんでした"
        : "場所が選ばれていません";
      placeEl.textContent = "";
      $("whySec").hidden = true;
      return;
    }
    const { point } = arg;
    const name = parts.readSavedName(point);
    placeEl.textContent = name ?? KonjakuAnswer.WHERE.map;

    // 見出しは「問いへの近さ」順。地図の画面と同じ規則を使い、同じ場所で違うことを言わない。
    //   タブに控えが在れば、取りに行く回数は増えない。
    const asked = parts.answerPoint(point), landformAnswer = await asked.landform, landCover = await asked.landCover;
    // いまの地形を言えなくても、ほかの資料は読む。1 つ読めないだけで、画面を止めない
    const t = KonjakuLandNames.toLandformView(landformAnswer), landform = t.value, meiji = KonjakuLandNames.toLandCoverView(landCover);
    // 言葉は、ここで書かない（domain.md）
    const { label, head, sub, note, ending } = KonjakuHeadline.composeHeadline({ landform: landformAnswer, landCover });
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

  // 1 回の深掘りで 1 回だけ数える。画面が再描画されても、分母が水増しされないようにする。
  let isCounted = false;
  const tally = (verdict) => {
    if (isCounted) return;
    isCounted = true;
    countBorder?.(verdict);
  };

  // 境目を出せなかったわけを、計測で送る字にする。ここに無いわけは「読めなかった」
  const borderTallies = { borderBeyondLimit: "遠い", borderBeyondView: "遠い", noBorderWithin: "見えない", notFullySeen: "見えない", noLandformHere: "足元が無い" };

  async function drawNear(point, landform) {
    const [border, { monuments, radius }] = await Promise.all([
      parts.answerBorder(point).catch(() => null),
      parts.findNearbyMonuments(point),
    ]);
    // どの土地で成立するかを数える。
    //   出せたときだけ数えると、分母が作れない。出せなかったときも送る。
    //   送るのは 5 通りのどれか、だけ。座標も距離も区分名も送らない。
    tally(border?.value ? "ok" : borderTallies[border?.reason] ?? "読めなかった");
    nearSection.renderPlaces({ point, border, monuments, radius, isLandformUnread: landform.state === UNREACHABLE });
  }

  async function drawGround(point) {
    const toUnread = () => ({ state: UNREACHABLE });
    const [soil, forecast] = await Promise.all([parts.findSoilAt(point).catch(toUnread), parts.findForecastAt(point).catch(toUnread)]);
    groundSection.render({ point, soil, forecast });
  }

  // この画面が読んだ資料。どこから引いたのかを、読んだ人がたどれるようにする。読み物としては重いので、いちばん下に置く。
  //   取れなかったものは、取れなかったと書く。空欄にしない。
  async function drawRead(point, t) {
    const rowList = [];
    let hasFailed = false;   // 読めなかった資料が 1 つでも在るか
    const add = (name, content) => rowList.push(
      `<div><dt>${esc(name)}</dt><dd>${content}</dd></div>`);
    // 生の URL を並べず、資料名を押すと出典へ行けるようにする。
    //
    //   資料名は、こちらで要約しない。verify.js が実際に読んでいるタイルの
    //   名乗りをそのまま書く（LFC_NAT / LFC_ART / swale / dem）。
    const link = (u, name) => `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(name)}</a>`;

    // 読めなかった行は、消さずにそう言う。資料が無い（404）ときは言わない。
    const couldNotRead = (name) => { hasFailed = true; add(name, `うまく${esc(KonjakuWords.UNREAD)}`); };

    const ev = t.evidence ?? {};
    if (t.state === UNREACHABLE) couldNotRead("いまの地形分類");
    else if (t.value && ev.tile) add("いまの地形分類", `${link(ev.tile, "国土地理院「地形分類（自然地形）」")}<br>区分コード ${esc(String(ev.code ?? "—"))}`
      + (ev.detail ? `・${esc(ev.detail)}` : ""));
    if (ev.artificialTile) add(KonjakuAnswer.humanMadeLabel(t.artificial),
      `${link(ev.artificialTile, "国土地理院「地形分類（人工地形）」")}<br>区分コード ${esc(String(ev.artificialCode ?? "—"))}`);
    else if (t.artificialUnread) couldNotRead(KonjakuAnswer.humanMadeLabel());

    const m = await askLandCoverAgain(point);
    if (m.evidence?.tile) {
      const px = m.evidence.pixel;
      add("明治期の低湿地", `${link(m.evidence.tile, "国土地理院「明治期の低湿地」")}`
        + (px ? `<br>タイル ${esc(String(px[0]))}/${esc(String(px[1]))} の画素 (${esc(String(px[2]))}, ${esc(String(px[3]))})` : ""));
    } else if (m.state === UNREACHABLE) couldNotRead("明治期の低湿地");
    const e = await parts.findElevation(point).catch(() => null);
    if (e?.evidence?.tile) add("標高", `${link(e.evidence.tile, "国土地理院「標高タイル」")}`
      + (e.evidence.source ? `<br>${esc(e.evidence.source)}` : ""));
    else if (!e || e.state === UNREACHABLE) couldNotRead("標高");

    const photos = await askPhotos(point);
    if (photos.failedCount) hasFailed = true;
    add("空中写真", KonjakuWords.photoRecord({ ...photos, remaining: photos.remaining.length }).map(esc).join("<br>"));
    if (!rowList.length) return;
    // 読めなかった資料が在ることは、畳んだままでも分かるようにする。
    //   数は言わない。ここに並ぶのは画面が読む資料の一部で、碑や揺れの値は入っていない。
    say(readMiss, hasFailed ? "うまく読み込めなかったものがあります" : "");
    readSec.hidden = false;
    readEl.innerHTML = rowList.join("");
  }

  // この一帯の明治期を数える範囲。メートルで持ち、地点を真ん中に置く。度で持つと、広さが緯度で変わる。
  const AROUND = { eastWest: 600, northSouth: 400 };   // 地点から片側。合わせて約 1.2km × 0.8km

  async function drawAround(point) {
    const bounds = KonjakuBounds.createBoundsAround(point, AROUND);
    nearSection.renderArea(bounds && await parts.answerLandArea(bounds).catch(() => null));
  }

  // 空中写真の年代。例外が出た年代も、並びが無いときの 7 年代も、「読めなかった」に入っている
  const askPhotos = async (point) => KonjakuEraNames.toPhotosView(await parts.answerPhotoHistory(point));

  async function drawTime(point) {
    // 明治期を先に頼み、届いてから写真を頼む
    const landCover = await askLandCoverAgain(point);
    photosSection.render({ point, landCover, photoHistory: await parts.answerPhotoHistory(point) });
  }

  // 成り立ちは先に、明治期の区分の説明と標高は、届いてから。
  //   凡例は自分の配信物。落ちても節は出す（解説が添わないだけ）。
  async function drawWhy(point, landform, meiji) {
    whySection.renderStory(landform);
    const isArea = meiji.kind === "area" && meiji.value;
    const [legend, elevation] = await Promise.all([
      isArea ? parts.readLandCoverLegend().catch(() => null) : null,
      parts.findElevation(point).catch(() => null)]);
    whySection.renderDetails({ landCoverClass: isArea ? legend?.classes?.[meiji.value] : null, elevation });
  }

  // 答えまで描けたら終わる約束を返す。続く節は、届いた順にあとから出る。
  return draw();
};

// ---- /deep の画面 ----
//   場所は URL から。読む口は 1 か所（同じ問いに答える実装を 2 つ持たない）。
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
  // ---- 計測 ---- 開いたことだけ数える。どこを深掘りしたかは送らない。
  //   出どころも一緒に送る（共有リンクから来たのか、地図から来たのか）。
  track("page_load", { page: "deep", entry: arg.state === "ok" ? "link" : "default" });
};

export { createDeepPage, start };
globalThis.KonjakuDeep = { createDeepPage, start };   // globalThis から引いている側（計算と静的の検査）のための橋
