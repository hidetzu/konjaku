// くわしく画面。
//
// 地図の画面（top.js）とは、問いも時間も違う。
//   散歩中  ここは昔なんだった？  5 秒   地図が主役
//   帰宅後  なぜこうなった？      10 分  読み物
//
// 地図を持たない。ここは読む画面。場所は URL から受け取る。
// 頼むのは、ここ。どこから読むかは知らず、部品として受け取る。節は、届いた答えを渡されて描くだけ（南北の高さだけは、押されてから、その節が頼む）。
//   同じ物は 1 回だけ頼み、見出しも節も、その 1 つの答えから描く。別々に頼むと、節は読めたのに、見出しだけが「読み込めませんでした」と言う。
//
// 1 つの読み物は、1 つの器（<article>）と 1 つの場所で決まる。
//   使うのは 2 か所。この画面（/deep）と、広い幅の /saved の右側（read-wide.js）。
//   場所を替えるときは、器ごと新しくする。遅れて届いた前の場所の答えは、
//   外した器にしか書けないので、いまの場所に混ざらない。
//   器の外（document・URL）には触らない。計測も、知らせるだけで、送るかは呼び手が決める。
import * as KonjakuBounds from "../domain/point/bounds.js";
import { defineMap } from "../map/konjaku-map.js";
import * as KonjakuArrangeReadRecord from "../application/land/arrange-read-record.js";
import { arrangeUnread, createRetry } from "../application/land/arrange-unread.js";
import * as KonjakuPlaceArg from "../application/place/url.js";
import * as KonjakuBorderTally from "../application/usage/border-tally.js";
import * as KonjakuBack from "./back.js";
import { connectHeader } from "./connect-header.js";
import { createAroundSection } from "./deep/around.js";
import * as KonjakuGroundSection from "./deep/ground.js";
import { createHeightSection } from "./deep/height.js";
import { createJumpRows } from "./deep/jump.js";
import * as KonjakuNearSection from "./deep/near.js";
import { createPhotosSection } from "./deep/photos.js";
import { createReadingWidth } from "./deep/reading-width.js";
import { createRetryRow } from "./deep/retry-row.js";
import { createTownSection } from "./deep/town.js";
import * as KonjakuWhySection from "./deep/why.js";
import * as KonjakuAnswer from "../text/answer.js";
import * as KonjakuEraNames from "../text/era-names.js";
import * as KonjakuEsc from "../text/escape-html.js";
import * as KonjakuHeadline from "../text/headline.js";
import * as KonjakuLandNames from "../text/land-names.js";
import * as KonjakuWords from "../text/words.js";

const UNREACHABLE = "unreachable";
// この一帯の明治期を数える範囲。メートルで持ち、地点を真ん中に置く。度で持つと、広さが緯度で変わる。
const LAND_COVER_ZOOM = 16;   // 明治期の地図の縮尺
const AROUND = { eastWest: 600, northSouth: 400 };   // 地点から片側。合わせて約 1.2km × 0.8km

// 読み物を描く関数を作る。部品（答える関数）は、入口が渡す
const createDeepPage = (parts) => (root, arg, host) => {
  "use strict";
  const { backLink, countBorder, announce, nameTab } = host ?? {};
  defineMap();

  const $ = (id) => root.querySelector(`#${id}`);
  const { esc } = KonjakuEsc;
  const backEl = $("back"), placeEl = $("place"), glossEl = $("gloss"), termEl = $("term");
  const glossSrcEl = $("glossSrc"), glossSubEl = $("glossSub"), glossNoteEl = $("glossNote");
  const readSec = $("readSec"), readEl = $("read"), readMiss = $("readMiss");

  // 1 行を出す。空なら、行ごと隠す（中身の無い枠を残さない）。
  const say = (el, text) => { el.textContent = text; el.hidden = !text; };
  // 押すと開く 1 段。見出しは、読まなくても中身が分かる字にする。
  //   描き直したときは、同じ名の段が開いていれば、開いたまま出す。
  const folds = {};
  const fold = (heading, contents, name, { isOpen = false } = {}) => {
    const d = document.createElement("details"); d.className = "fold";
    d.dataset.fold = name; d.open = folds[name]?.open ?? isOpen; folds[name] = d;
    const s = document.createElement("summary"); s.textContent = heading;
    d.append(s, ...contents);
    return d;
  };
  // 動かない地図。見えるまで頼まない
  const createMap = (point, shown) => {
    const map = document.createElement("konjaku-map");
    for (const [name, value] of [["readonly", ""], ["loading", "lazy"]]) map.setAttribute(name, value);
    map.moveTo(point); map.show(shown);
    return map;
  };
  // 明治期の色。濃さは、この画面の CSS が決める。凡例の四角も同じ
  const meijiColors = { key: "landCover", zoom: LAND_COVER_ZOOM, readWithin: parts.readLandCovers, opacity: "var(--paint-tone)", isBaseGray: true };

  const readingWidth = createReadingWidth(root);
  const nearSection = KonjakuNearSection.createNearSection(root, { layBase: parts.layBase, readingWidth, say, createMap });
  const townSection = createTownSection(root, { loadTownView: parts.loadTownView, readTownScene: parts.readTownScene, createGroundPainter: parts.createGroundPainter, say, onChange: () => renderPlaces(arg.point) });
  const groundSection = KonjakuGroundSection.createGroundSection(root, { fold });
  const photosSection = createPhotosSection(root, { photoImages: parts.photoImages, readImage: parts.readImage, layBase: parts.layBase, renewBase: parts.renewBase, meijiColors, say, createMap });
  const aroundSection = createAroundSection(root, { layBase: parts.layBase, meijiColors, say, fold, createMap });
  const heightSection = createHeightSection(root, { answerLandProfile: parts.answerLandProfile, layBase: parts.layBase, readingWidth, say, createMap });
  const whySection = KonjakuWhySection.createWhySection(root, { fold });
  const jumpRows = createJumpRows(root);

  // 戻る道。入口が 3 つあるので、行き先を名指しできない。
  //   地図 → ここ         地図へ戻るのが自然
  //   保存の一覧 → ここ   一覧へ戻るのが自然
  //   共有リンクで直接    どちらでもない。「もどる」は嘘になる
  // 同じ形を保存の一覧も持つので、back.js の 1 か所に置く。
  const toMap = KonjakuPlaceArg.mapUrl(arg, parts.readPlaceMemory());   // 覚えが無ければ、場所つきで戻す
  backLink?.(backEl, toMap);

  const toUnread = () => ({ state: UNREACHABLE });
  const boundsAround = (point) => KonjakuBounds.createBoundsAround(point, AROUND);
  // 見出しのあとに頼む物。名 → 頼み方。渡されるのは、そこまでに届いた答え
  const createReaders = (point) => ({
    photoHistory: () => parts.answerPhotoHistory(point),   // 例外が出た年代も、読めなかった年代に入っている
    elevation: () => parts.findElevation(point).catch(toUnread),
    // 標高だけで、グラフを先に出す。調べ直すときは、全部がそろってから替える
    landProfile: ({ landProfile }) => parts.answerLandProfile(point, { onHeights: landProfile === undefined ? (answer) => renderHeight(point, answer) : undefined }).catch(() => null),
    // 明治期の区分の説明は、自分の配信物。面の分類が読めたときだけ要る。落ちても節は出す（解説が添わないだけ）
    legend: ({ landCover }) => (KonjakuLandNames.toLandCoverView(landCover).kind === "area" ? parts.readLandCoverLegend().catch(() => null) : null),
    soil: () => parts.findSoilAt(point).catch(toUnread),
    forecast: () => parts.findForecastAt(point).catch(toUnread),
    border: () => parts.answerBorder(point).catch(() => null),
    nearbyMonuments: () => parts.findNearbyMonuments(point),
    // 街の建物の資料が在るか。読めなければ、無いときと同じに見せる
    town: () => parts.findTownAt(point).catch(() => null),
    area: () => { const bounds = boundsAround(point); return bounds && parts.answerLandArea(bounds).catch(() => null); },
  });
  // 届いた答え。名 → 答え
  const found = {};
  const toLandform = () => KonjakuLandNames.toLandformView(found.landform);
  // どの答えで、どこを描くか。開いたときも、調べ直したあとも、ここを見る
  const createViews = (point) => [
    { needs: ["landform", "landCover"], render: renderHead },
    { needs: ["landform"], render: () => whySection.renderStory(toLandform()) },
    { needs: ["landCover", "photoHistory"], render: () => renderPhotos(point) },
    { needs: ["landProfile", "elevation"], render: () => renderHeight(point, found.landProfile) },
    { needs: ["soil", "forecast"], render: () => groundSection.render({ point, soil: found.soil, forecast: found.forecast }) },
    { needs: ["landform", "border", "nearbyMonuments"], render: () => renderPlaces(point) },
    { needs: ["landform", "border", "nearbyMonuments", "town"], render: () => { if (found.town?.state === "ok") townSection.render(point); } },
    { needs: ["area", "landCover", "legend"], render: () => renderAround(point) },
    { needs: ["landform", "landCover", "elevation", "photoHistory"], render: renderRead },
  ];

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
    placeEl.textContent = KonjakuAnswer.WHERE.map;

    // タブに控えが在れば、取りに行く回数は増えない。
    const readPoint = () => parts.answerPoint(point), readers = createReaders(point), views = createViews(point);
    const asked = readPoint();
    // 名は待たない。届かなければ、はじめの字のまま
    parts.namePlace(point, (name) => { placeEl.textContent = name; placeEl.classList.add("place--named"); nameTab?.(name); });
    found.landform = await asked.landform; found.landCover = await asked.landCover;
    const isLater = ({ needs }) => needs.some((name) => readers[name]);
    for (const view of views) if (!isLater(view)) view.render();
    jumpRows.open();

    // 写真は、見出しの 2 つのあと。写真の見出しが、明治期の地図を見せたかで替わる
    const arrivals = Object.fromEntries(Object.entries(readers).map(([name, read]) => [name, (async () => { found[name] = await read(found); })()]));
    arrivals.border.then(() => tally(found.border));
    const drawn = views.filter(isLater).map(({ needs, render }) => Promise.all(needs.map((name) => arrivals[name])).then(render));

    const retry = createRetry({ found, readPoint, readers });
    const retryRow = createRetryRow(root, {
      readUnread: () => arrangeUnread(found), announce: (text) => announce?.(text),
      // 替わった所だけを、まとめて描き直す
      onRetry: async (beforeDraw) => {
        const changed = await retry();
        if (!root.isConnected) return;   // 保存一覧で、待つあいだに別の場所が選ばれた
        beforeDraw();
        photosSection.retryNames();
        for (const { needs, render } of views) if (needs.some((name) => changed.includes(name))) render();
      },
    });
    Promise.all(drawn).then(retryRow.show);
  }

  // 見出しは「問いへの近さ」順。地図の画面と同じ規則を使い、同じ場所で違うことを言わない。
  function renderHead() {
    // いまの地形を言えなくても、ほかの資料は読む。1 つ読めないだけで、画面を止めない
    const landform = toLandform().value;
    // 言葉は、ここで書かない（コードの決まり）
    const { label, head, sub, note, ending } = KonjakuHeadline.composeHeadline({ landform: found.landform, landCover: found.landCover });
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
  }

  const renderHeight = (point, profile) => jumpRows.show("land", heightSection.render({ point, profile, elevation: found.elevation }));
  const renderPhotos = (point) => jumpRows.show("past", photosSection.render({ point, landCover: found.landCover, photoHistory: found.photoHistory }));

  // 1 回の深掘りで 1 回だけ数える
  let isCounted = false;
  const tally = (border) => {
    const verdict = KonjakuBorderTally.selectBorderTally(border, { isCounted });
    isCounted = true;
    if (verdict) countBorder?.(verdict);
  };

  const renderPlaces = (point) => {
    const { monuments, radius } = found.nearbyMonuments;
    const town = townSection.shownMessage(), row = nearSection.renderPlaces({ point, border: found.border, monuments, radius, isLandformUnread: toLandform().state === UNREACHABLE, hasTown: !!town });
    jumpRows.show("near", town ?? row);
  };

  // この画面が読んだデータ。どこから引いたのかを、読んだ人がたどれるようにする。読み物としては重いので、いちばん下に置く。
  //   取れなかったものは、取れなかったと書く。空欄にしない。
  //   どの行を出すかは、計算の側が決める。ここは、行の名と中身の字だけ。生の URL を並べず、資料名を押すと出典へ行けるようにする。
  //   資料名は、要約しない。実際に読んでいるタイルの名乗りをそのまま書く（LFC_NAT / LFC_ART / swale / dem）。
  const link = (u, name) => `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(name)}</a>`;
  const classCode = (code) => `<br>区分コード ${esc(String(code ?? "—"))}`;
  const pixelText = ([x, y, px, py]) => `<br>タイル ${esc(String(x))}/${esc(String(y))} の画素 (${esc(String(px))}, ${esc(String(py))})`;
  const recordRows = {
    landform: { name: () => "いまの地形分類", content: ({ evidence }, { landform }) => link(evidence.tile, "国土地理院「地形分類（自然地形）」") + classCode(evidence.code) + `・${esc(landform.evidence.detail)}` },
    artificial: { name: ({ landform }) => KonjakuAnswer.humanMadeLabel(landform.artificial), content: ({ evidence }) => link(evidence.tile, "国土地理院「地形分類（人工地形）」") + classCode(evidence.code) },
    landCover: { name: () => "明治期の低湿地", content: ({ evidence }) => link(evidence.tile, "国土地理院「明治期の低湿地」") + (evidence.pixel ? pixelText(evidence.pixel) : "") },
    elevation: { name: () => "標高", content: ({ evidence }) => link(evidence.tile, "国土地理院「標高タイル」") + (evidence.source ? `<br>${esc(evidence.source)}` : "") },
    photos: { name: () => "空中写真", content: (_, { photos }) => KonjakuWords.photoRecord({ ...photos, remaining: photos.remaining.length }).map(esc).join("<br>") },
  };

  function renderRead() {
    const { landform, landCover, elevation, photoHistory } = found;
    const { rows, hasUnread } = KonjakuArrangeReadRecord.arrangeReadRecord({ landform, landCover, elevation, photoHistory });
    const shown = { landform: toLandform(), photos: KonjakuEraNames.toPhotosView(photoHistory) };
    // 読めなかった資料が在ることは、畳んだままでも分かるようにする。
    //   数は言わない。ここに並ぶのは画面が読む資料の一部で、碑や揺れの値は入っていない。
    say(readMiss, hasUnread ? "うまく読み込めなかったものがあります" : "");
    readSec.hidden = false;
    readEl.innerHTML = rows.filter(({ state }) => state !== "omitted").map((row) => {
      const { name, content } = recordRows[row.source];
      return `<div><dt>${esc(name(shown))}</dt><dd>${row.state === "unread" ? `うまく${esc(KonjakuWords.UNREAD)}` : content(row, shown)}</dd></div>`;
    }).join("");
  }

  const renderAround = (point) => {
    const { kind, value } = KonjakuLandNames.toLandCoverView(found.landCover);
    aroundSection.render({ point, bounds: boundsAround(point), area: found.area, landCover: found.landCover, landCoverClass: kind === "area" ? found.legend?.classes?.[value] : null });
  };

  // 答えまで描けたら終わる約束を返す。続く節は、届いた順にあとから出る。
  return draw();
};

// ---- /deep の画面 ----
//   場所は URL から。読む口は 1 か所（同じ問いに答える実装を 2 つ持たない）。
//   器が HTML に在るのは /deep だけ。/saved では、read-wide.js が器を作って呼ぶ。
const start = ({ drawDeep, track, savedPlaces, writeTheme }) => {
  const root = document.getElementById("doc");
  if (!root) return;
  connectHeader(document.querySelector("konjaku-header"), { savedPlaces, writeTheme });
  const arg = KonjakuPlaceArg.readPlace(new URLSearchParams(location.search));
  drawDeep(root, arg, {
    backLink: (el, destination) => {
      KonjakuBack.wire(el, destination, "地図で見る");
      document.getElementById("phoneBack").href = destination;   // 狭い幅の「← 地図」（上の帯）
    },
    announce: (text) => { document.getElementById("deepSaid").textContent = text; },
    nameTab: (name) => { document.title = `${name} — 今昔`; },
    countBorder: (verdict) => track("border_judged", { border: verdict }),
  });
  // ---- 計測 ---- 開いたことだけ数える。どこを深掘りしたかは送らない。
  //   出どころも一緒に送る（共有リンクから来たのか、地図から来たのか）。
  track("page_load", { page: "deep", entry: arg.state === "ok" ? "link" : "default" });
};

export { createDeepPage, start };
globalThis.KonjakuDeep = { createDeepPage, start };   // globalThis から引いている側（計算と静的の検査）のための橋
