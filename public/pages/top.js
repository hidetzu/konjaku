// 地図画面。

import * as KonjakuAnswerPoint from "../application/land/answer-point.js";
import * as KonjakuViewPlace from "../application/land/view-place.js";
import { chooseEra, choosePanelHeight, countLegendRows, describePanel, isMapCovered, isPastOpen, placeLegend, placeOpenButton, placeSaveButton, shouldShowAnswerRow, shouldShowBorder } from "../application/place/map-screen.js";
import * as KonjakuModes from "../application/place/modes.js";
import * as KonjakuSelectPlace from "../application/place/select-place.js";
import * as KonjakuFind from "../application/place/find-place.js";
import * as KonjakuPosition from "../application/position.js";
import * as KonjakuSavePlace from "../application/saved/save-place.js";
import * as KonjakuBounds from "../domain/point/bounds.js";
import * as KonjakuDisplacement from "../domain/point/displacement.js";
import * as KonjakuGeo from "../domain/point/geo.js";
import * as KonjakuSwale from "../domain/land/land-cover-classes.js";
import * as KonjakuLegend from "../domain/land/legend.js";
import * as KonjakuOldWater from "../domain/land/nearest-water.js";
import * as KonjakuPlaceArg from "../application/place/url.js";
import * as KonjakuPoint from "../domain/point/point.js";
import * as KonjakuBasemap from "../map/basemap.js";
import * as KonjakuHint from "../map/hint.js";
import * as KonjakuHand from "../map/hand.js";
import * as KonjakuMapLayout from "../map/map-layout.js";
import * as KonjakuModeBar from "../map/mode-bar.js";
import * as KonjakuNearLate from "../map/near-late.js";
import * as KonjakuPhoto from "../map/photo.js";
import * as KonjakuTap from "../map/tap.js";
import * as KonjakuStar from "./saved-count.js";
import * as KonjakuSaved from "../infra/saved/saved-places.js";
import * as KonjakuStatic from "../infra/static-json.js";
import * as Konjaku from "../infra/verify.js";
import * as KonjakuAnswer from "../text/answer.js";
import * as KonjakuEraNames from "../text/era-names.js";
import * as KonjakuEsc from "../text/escape-html.js";
import * as KonjakuFindNotes from "../text/find-notes.js";
import * as KonjakuHeadline from "../text/headline.js";
import * as KonjakuLandNames from "../text/land-names.js";
import * as KonjakuWords from "../text/words.js";
import { createMapHint } from "../components/map-hint/map-hint.js";

// 部品（答える関数）は、入口が作って渡す
const start = (parts) => {
  "use strict";

  const $ = (id) => document.getElementById(id);
  // 外から来た字を画面に出す前に通す。地名も区分名も、こちらが中身を保証できない。
  const { esc } = KonjakuEsc;
  const map = $("map"), q = $("q"), hits = $("hits"), card = $("card");
  // 断りの行。名乗りの行には、名乗りしか書かない。
  //   名乗りは送る・保存と同じ行なので器が狭く（320px で 122px）、断りは必ず切れる。
  //   実測（2026-09-02）: 通信の断りは 28 字、現在地の断りは 33 字。
  //   前は同じ行に書いていて、3 幅とも切れていた。
  const kickNote = $("kickNote");
  const kickText = $("kickText"), nameEl = $("name"), glossEl = $("gloss"), legendEl = $("legend");
  const sheet = $("sheet"), sheetList = $("sheetList"), sheetState = $("sheetState");
  const subEl = $("sub"), glossSrcEl = $("glossSrc");
  const glossNoteEl = $("glossNote");
  const erasMiss = $("erasMiss");
  const meijiEl = $("meiji"), meijiRow = $("meijiRow");
  const photoEl = $("photo"), photoRow = $("photoRow");
  const erasEl = $("eras"), eraNote = $("eraNote");
  const saveBtn = $("save"), saveMark = $("saveMark"), did = $("did");
  const app = $("app"), tallBtn = $("tall"), pin = $("pin"), storyEl = $("story");
  const corner = $("corner"), sayEl = $("say"), voice = $("voice");
  const shareBtn = $("share"), shareText = $("shareText"), deepLink = $("deepLink");
  // 3 つ並べる「昔」の板では、短い字にする
  const shareLabel = shareText.textContent, shareName = () => (isPastOpen(panelNow()) ? shareText.dataset.short : shareLabel);
  let shareTimer = null;   // 押した結果を出しているあいだ

  const TILE = KonjakuBasemap.TILE;
  const Z = KonjakuBasemap.ZOOM;

  // ⚠ **タイル座標 ↔ 経緯度**。⚠ `verify.js` の `tileOf` は整数タイルしか返さないので、
  //   ⚠ **小数で持つ**（⚠ 地図を滑らかに動かすため）。⚠ 判定を頼むときは `verify.js` へ渡す。
  const lon2px = (lon) => KonjakuGeo.x(lon, Z) * TILE;
  const lat2px = (lat) => KonjakuGeo.y(lat, Z) * TILE;
  const px2lon = (x) => KonjakuGeo.longitude(x / TILE, Z);
  const px2lat = (y) => KonjakuGeo.latitude(y / TILE, Z);
  const { isSamePoint } = KonjakuPoint;

  // ⚠ **URL に場所が入っていれば、⚠ そこから始める**（URL を読む部品が読む）。
  //   ⚠ **無ければ豊洲。**⚠ **位置情報は、⚠ 押されるまで求めない。**
  //   URL の見かた（mode）は、まだ使わない。
  const modeNames = ["map", "land", "meiji", "photo", "near"];   // タブの覚えの名
  const { place: linked, openedLl } = KonjakuPlaceArg.readMapQuery(new URLSearchParams(location.search), modeNames);

  // 保存の一覧から開いた場所か。URL に印は足さず、直前のページで見分ける。
  //   同じ URL をほかの所から開いた人には、共有リンクと名乗る。
  const wasOnList = () => {
    try { const u = new URL(document.referrer); return u.origin === location.origin && /^\/saved(\.html)?$/.test(u.pathname); }
    catch { return false; }
  };
  // どこから始めるかは、場所を選ぶ手順（KonjakuSelectPlace）が決める。ここは、画面から読んで渡すだけ。
  //   覚えは、どこにも送らない。URL にも書かない（書くと、配信元へ届く）。
  let remembered = parts.readPlaceMemory(), navigationType;
  try { navigationType = performance.getEntriesByType("navigation")[0]?.type; } catch { remembered = null; }
  const initial = KonjakuSelectPlace.startPlace({ remembered, linked, ll: openedLl, navigationType, modeNames, wasOnList: wasOnList() });
  // 狭い幅の、板の高さと見かた（下の「狭い幅の板」）。
  let heightMode = initial.isAnswerOpen ? "hint" : "map";
  let selection = KonjakuModes.selectByModeName(KonjakuModes.START_SELECTION, initial.mode);   // 見かたと、その中で最後に選んだ物
  let pastShown = KonjakuModes.findSubmode({ ...selection, mode: "past" }), isPastHeld = false;   // 「昔」で出している物。選んだ物が無い場所では、選んだ物と違う。isPastHeld は、その場所では替えない印
  const isPast = () => selection.mode === "past", modeName = () => (isPast() ? pastShown : selection.mode), isMeijiMode = () => modeName() === "meiji", isPhotoMode = () => modeName() === "photo";
  // 地図の真ん中。正本は、ここ 1 つ
  const camera = KonjakuPosition.createCamera({ point: initial.place.point,
    toPixel: ({ lon, lat }) => ({ x: lon2px(lon), y: lat2px(lat) }), toPoint: ({ x, y }) => ({ lon: px2lon(x), lat: px2lat(y) }) });

  // 選んだ場所 { point, origin }。origin（どこから来たか）の正本は、ここ 1 つ。字は KonjakuAnswer.WHERE、計測に送る入口は toEntryPoint が決める。
  //   点は、地図を動かしたあとに camera.point で作る。URL や検索の点をそのまま入れると、地図の点とごくわずかに違い、「印の在る所の答え」と見分けられない。
  const placeAt = (origin) => KonjakuSelectPlace.selectPlace(camera.point(), origin);
  let place = placeAt(initial.place.origin);
  const position = KonjakuPosition.createPosition({ readPoint: camera.point });   // 場所が変わったことを知らせる口
  const answerNotice = KonjakuAnswerPoint.createAnswerNotice({ onPlace: position.onPlace, answerPoint: parts.answerPoint, answerBorder: parts.answerBorder });   // 場所が決まると調べ、答えを知らせる口
  let askedOrigin = place.origin;   // いま調べている場所の origin。place は、まだ調べ始めていない場所のことが在る
  const namePin = () => pin.setAttribute("aria-label", KonjakuAnswer.WHERE[place.origin]);

  function memorize() {
    const text = KonjakuSelectPlace.describeMemory({ place: placeAt(place.origin), ll: openedLl, mode: modeName(), isAnswerOpen: heightMode !== "map", isFromMemory: initial.isFromMemory });
    if (text !== null) parts.writePlaceMemory(text);
  }
  if (!initial.isFromMemory) memorize();
  // 「戻る」で画面がそのまま返ってきたら、いま出ている場所を覚え直す。
  //   その間に別の場所を覚えていると、読み直したときに違う場所へ飛ぶ。
  //   字も、覚えていた場所を出すときと同じにする。
  addEventListener("pageshow", (e) => {
    if (!e.persisted) return;
    memorize();
    const resume = (origin) => KonjakuSelectPlace.resumePlace({ ...place, origin }).origin;
    askedOrigin = resume(askedOrigin); shown = shown && { ...shown, origin: resume(shown.origin) };
    place = KonjakuSelectPlace.resumePlace(place);
    namePin(); introduce();
    if (KonjakuFind.selectNote(finding)?.kind === "hereFailed") writeNote({ isNews: true });
  });

  // ---- 描く ----
  // 下から: 下地 → 土地の高さ（「近く」だけ）→ 下地の水（高さの色が出ているときだけ）→ 空中写真 → 印 → 地形分類の塗り（canvas）→ 下地の字（在れば）。重ね順を決めるのは、ここだけ。
  //   下地とタイルの敷き方は basemap.js が持つ。
  const basemap = KonjakuBasemap.basemap({ changed: () => announceCredit() });
  map.appendChild(basemap.surface);
  const heightLayer = document.createElement("div");
  map.appendChild(heightLayer);
  // 空中写真の層。押された年代のタイルを敷く。
  //   配信元は verify.js が返した tile の URL から作る。ここに配信元をもう 1 つ書かない。
  const photoLayer = KonjakuBasemap.createLayer("photo");
  photoLayer.el.hidden = true;
  map.appendChild(photoLayer.el);
  let era = null;   // ⚠ **いま出している年代。**⚠ null は「写真を出していない」

  const me = document.createElement("div");
  me.className = "me";
  // 判定している点は、画面の縦中央ではなく「答えの板の 24px 上」に置く（layoutAim）。
  //   板の高さは土地で変わるので、そのつど測って --aim-y に入れる。
  me.style.cssText = "position:absolute;left:50%;top:var(--aim-y);transform:translate(-50%,-50%);pointer-events:none";
  map.appendChild(me);
  // 色と位置だけで「ここ」を示さない。字でも言う。
  const meLabel = document.createElement("div");
  meLabel.className = "me-label";
  meLabel.textContent = "ここ";
  map.appendChild(meLabel);
  // 境目の印。「近く」の境目の 1 行を、地図の上でも示す。
  //   ⚠ **`.me` と同じ段に置く。**⚠ **位置は経緯度から出す**（⚠ `.me` は `left:50%` の画面固定）。
  //   描くのは「近く」と同じ部品（near-late.js の 輪を読む）。ここは、地図と同じ大きさの器。
  //   ⚠ **字を持たない。**⚠ **方角も距離も区分名も、⚠ `#edge` が字で全部言っている**
  //     （⚠ ここに字を足すと、⚠ 同じことを 2 か所で言う）。⚠ **だから `aria-hidden`。**
  //   押すと、その 1 行を見せる（印を選ぶ）。ここは「行き先」ではない。
  const edgeMark = document.createElement("div");
  edgeMark.className = "edge-mark";
  edgeMark.setAttribute("aria-hidden", "true");
  map.insertBefore(edgeMark, meLabel);   // 引き出しの線を、「ここ」の札に掛けない
  let ringMark = null;            // 輪を描く部品。読めるまでと、読めなかったときは、字の 1 行だけ

  // ⚠ **地形分類はベクタタイル（geojson）で、⚠ 画像タイルが無い。**
  //   ⚠ **色で塗るには、⚠ 自分で描く**（⚠ この縦切りでは canvas に描く）。
  //   ⚠ **色は `landform.json` の区分名から作る**（⚠ 区分ごとの色は β 版も持っていない）。
  const HUE = {};   // ⚠ 名前 → 色。⚠ 下で `landform.json` を読んで作る
  const paint = (name) => HUE[name] ?? "#00000000";

  // 地図の見え始める所。検索欄を隠しているあいだは、名乗りの帯の下。
  const topEdge = () => {
    const searchBar = $("bar");
    return (getComputedStyle(searchBar).visibility === "visible" ? searchBar : document.querySelector(".brand")).getBoundingClientRect().bottom;
  };
  let press = KonjakuTap.NO_PRESS;   // 指やマウスの、いまの押し
  const spotOf = (e) => ({ x: e.clientX, y: e.clientY, t: e.timeStamp });
  // 地図に触る手。引く・すべる・止まるを持ち、地図の真ん中だけを動かす。どの場所を選ぶかは、下の「動かす」が決める
  //   data-sliding は、すべっている印。検査が、着くのを待つ
  const hand = KonjakuHand.createHand({
    now: () => performance.now(), requestFrame: (run) => requestAnimationFrame(run), cancelFrame: (frame) => cancelAnimationFrame(frame),
    moveCenter: camera.moveBy, redraw: () => showView(), hold: position.hold, resume: position.resume,
    endDrag: () => { press = KonjakuTap.rememberSpot(press, []); choosePlace("map"); },
    showSliding: (isSliding) => { map.toggleAttribute("data-sliding", isSliding); },
  });
  let mapHint = null;   // 印や色の名（下の「動かす」で作る）
  const boxOf = (el) => el.getBoundingClientRect();
  // 「ここ」の印を置く高さと、検索欄に隠れる高さ。#map の中での y。板の裏へ入らないよう、地図の描画も同じだけずらす（下の readView）
  let layout = { aimY: 0, coveredTop: 0 };
  function layoutAim() {
    seatSave();
    // 地図の上に浮く物（1 行・色の意味・出典）にも、印を隠させない
    const next = KonjakuMapLayout.layoutMap({
      isNarrow, map: boxOf(map), floating: (isNarrow ? [card, sayEl, did, legendEl, $("heightKey"), corner.querySelector(".attrib")] : [card]).map(boxOf),
      searchBottom: topEdge(), dot: boxOf(me), label: boxOf(meLabel), pinHeight: pin.offsetHeight,
    });
    hand.shift(next.aimY - layout.aimY);   // 板が出て印の高さが変わっても、地面はとばさない
    layout = next;
    app.style.setProperty("--aim-y", `${layout.aimY}px`);
    placeSave();
    placeSheet();
  }
  // 保存は、狭い幅では地図の上。広い幅と、検索欄と出典のあいだに浮かべる所が残らない低い画面では、答えの板の中（置き方は top-later.css）。
  //   「昔」の板を開いているあいだは、「くわしく」「共有」と並べる。
  const acts = document.querySelector(".acts"), actRow = acts.parentNode, head = tallBtn.parentNode;
  const panelNow = () => ({ isNarrow, mode: modeName(), height: heightMode });
  // 置き場所が替わるときだけ動かす。焦点は、動かしても残す
  const seat = (el, home, put) => {
    if (el.parentNode === home) return;
    const hadFocus = document.activeElement === el;
    put();
    if (hadFocus) el.focus({ preventScroll: true });
  };
  function seatSave() {
    const savePlaceName = placeSaveButton(readScreen(), panelNow()), openPlaceName = placeOpenButton(readScreen(), panelNow());
    seat(saveBtn, { map: stacked, panel: actRow, actions: acts }[savePlaceName], { map: () => card.before(saveBtn), panel: () => acts.before(saveBtn), actions: () => acts.append(saveBtn) }[savePlaceName]);
    const openHome = { map: stacked, panel: actRow, answer: head }[openPlaceName];
    seat(tallBtn, openHome, () => openHome.append(tallBtn));
    // 答えの行に重ねているときは、答えの字を名前に借りる。外では、中の字が名前
    openPlaceName === "answer" ? tallBtn.setAttribute("aria-labelledby", "gloss") : tallBtn.removeAttribute("aria-labelledby");
    const legendHome = placeLegend(panelNow());
    seat(legendEl, { map: corner, panel: card, past: actRow.parentNode }[legendHome], { map: () => corner.append(legendEl), panel: () => edgeEl.after(legendEl), past: () => actRow.after(legendEl) }[legendHome]);
    app.toggleAttribute("data-open-in-panel", openPlaceName === "panel");
    app.toggleAttribute("data-bar-only", isBarOnly());
    if (!shareTimer) shareText.textContent = shareName();
  }
  // 段に答えの行を出さないのは、狭い幅の「昔」で、板を閉じているあいだだけ
  const isBarOnly = () => !shouldShowAnswerRow({ isNarrow, mode: modeName(), height: heightMode, here: shown ? classHere() : null, isPainted, paintedNames: [...seen.keys()] });
  // 狭い幅の保存は、どの見かたでも同じ所に浮かべる（下のボタンから 114px。中の切り替えと出典の、すぐ上）。
  //   答えの板が伸びて、出典か、横に長い色の意味が届くときだけ、その上へ逃がす。出典は押せる所の上。それで検索欄に届くなら、見えている札のすぐ上まで。
  function placeSave() {
    if (saveBtn.parentNode !== stacked || saveBtn.hidden) return;
    const height = KonjakuMapLayout.saveBottom({ bottom: boxOf(stacked).bottom, save: boxOf(saveBtn), labels: [$("attribText"), legendEl, $("heightKey")].map(boxOf), creditTop: boxOf(attrib).top, searchBottom: topEdge() });
    app.style.setProperty("--save-bottom", `${height}px`);
    const open = KonjakuMapLayout.placeOpenButton({ bottom: boxOf(stacked).bottom, saveHeight: height, save: boxOf(saveBtn), searchBottom: topEdge(), mark: boxOf(me) });
    app.style.setProperty("--open-bottom", `${open.bottom}px`); tallBtn.dataset.at = open.at;
  }
  // 狭い幅の一覧は、出典の押せる所のすぐ上で止める。開いていなくても測っておき、開いたときに動かさない。
  function placeSheet() {
    const GAP = 4;
    app.style.setProperty("--sheet-bottom", `${Math.ceil(app.getBoundingClientRect().bottom - attrib.getBoundingClientRect().top) + GAP}px`);
  }

  // 板の高さは、場所ごと・年代のチップの有無で変わる。変わるたびに測り直す。
  //   ResizeObserver は「変わったとき」だけ来るので、毎フレーム測らない。
  new ResizeObserver(() => { layoutAim(); showView(); }).observe(card);

  // いま映っている範囲（MapView）。描く物へは知らせで渡す。ここから読むのは、描くときのほかに位置が要る所だけ（答えは、描くのと別の時計で返ってくる）。
  let viewport = { left: 0, top: 0, w: 0, h: 0, z: Z, coveredTop: 0 };
  const readView = () => camera.viewOf({ w: map.clientWidth, h: map.clientHeight, z: Z, ...layout, offset: hand.offset() });
  // 地図を描き直す。描く物の並びは、終わりの「地図を描く物」と、見かたの物（layers）
  const showView = () => { viewport = readView(); position.showView(viewport); };

  // ⚠ **境目の印を置き直す**（2026-10-10）。
  //
  // ⚠ **描くのはここ 1 か所。**
  //   同じ canvas に 2 人が書くと、どちらが最後か決まらない。
  //   ⚠ **だから canvas ではなく DOM。**⚠ **範囲の知らせは指を動かすたび届くので、⚠ 印は地物に貼りつく。**
  //
  // ⚠ **出す条件は 1 つ**: ⚠ **`#edge` が出ていて、⚠ 写真を出していないとき。**
  //   ⚠ **`#edge` の出す／出さないは `drawPlace` が決める。**⚠ **印はそれに従うだけ**（正本を 2 つ持たない）。
  //   ⚠ **写真の上には出さない。**⚠ **その年代にこの境目があった、と読める**（`top.js` の `clearRect` と同じ理由）。
  //
  // 画面の外の境目は、部品が置かない。
  function placeBorder(view) {
    //   狭い幅で説明を上げていないときは、1 行が出ていないので、印も出さない（意味の分からない輪を残さない）。
    const border = shown?.border?.value;
    const isShown = shouldShowBorder({ hasBorder: !!border, mode: modeName(), isCovered: isCovered(), isNarrow, height: heightMode });
    const copyTo = (point) => KonjakuPosition.toScreen(view, [lon2px(point.lon), lat2px(point.lat)]), [x, y] = isShown ? copyTo(border.point) : [];
    ringMark?.update(isShown ? { here: copyTo(shown.point), avoid: markSpots(), floating: boxes(floating), selection: null, landmark: [], nearby: [{ id: "border", kind: "border", x, y }] } : null);
  }
  // 「ここ」の印と札の四角。ほかの印を重ねない
  const markSpots = () => boxes([me, meLabel]);
  const boxes = (items) => { const m = map.getBoundingClientRect(); return items.filter((e) => e.checkVisibility({ visibilityProperty: true })).map((e) => [e, e.getBoundingClientRect()])
    .map(([e, r]) => ({ left: r.left - m.left, right: r.right - m.left, top: r.top - m.top, bottom: r.bottom - m.top, isCircle: e === me })); };
  // 地図の上に浮いていて、ずらした輪を隠すもの
  const floating = [$("bar"), document.querySelector(".brand"), document.getElementById("attrib")].filter(Boolean);

  // 右下の出典。いま見えている物に合わせる。
  //   写真が画面の全部を覆うまでは、下地も見えているので、下地の出典も言う。
  //   土地の高さは、色が見えているあいだだけ言う。
  const attrib = document.getElementById("attrib"), heightCredit = document.getElementById("attribHeight");
  function announceCredit() {
    const tileCount = era ? [...photoLayer.image.values()] : [];
    const photoOnly = KonjakuPhoto.isAllShown(tileCount);
    const isHeightShown = !!heightLayer.firstChild?.checkVisibility(), hasPhotoLabels = !!era && basemap.text.hasChildNodes(), creditSource = photoOnly && !hasPhotoLabels ? null : basemap.credit();
    const announcements = [[document.getElementById("attribText"), `${hasPhotoLabels ? `${KonjakuWords.photoLabelNote}　` : ""}出典 国土地理院${creditSource?.isProcessed || isHeightShown ? "（加工）" : ""}`],
      [document.getElementById("attribWhat"), [creditSource?.sentence, tileCount.length ? "国土地理院の空中写真" : ""].filter(Boolean).join("。")]];
    for (const [el, text] of announcements) if (el.textContent !== text) el.textContent = text;   // 地図を引くたびに呼ばれる
    if (heightCredit.hidden === isHeightShown) heightCredit.hidden = !isHeightShown;
  }
  document.addEventListener("pointerdown", (e) => { if (!attrib.contains(e.target)) attrib.open = false; });
  // メニューも一緒に開いていれば、焦点はメニューのボタンへ戻す。メニューの側があとから動くよう、こちらは先に聞く（読み込む順に頼らない）
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || !attrib.open) return;
    attrib.open = false;
    attrib.querySelector("summary").focus();
  }, true);

  // 届かなかった絵は隠す。残すと、壊れた絵の印と灰色の枠が地図に重なる。読めなかったことは字で言う。
  const onArrived = () => {
    for (const img of photoLayer.image.values()) img.hidden = KonjakuPhoto.failed(img);
    drawEraNote(); announceCredit();
  };
  // ⚠ **押された年代の写真タイルを敷く。**⚠ **年代が変わったら、⚠ 前の年代の絵を残さない。**
  function drawPhoto(view) {
    photoLayer.el.hidden = !era;
    if (!era) { KonjakuBasemap.clear(photoLayer); announceCredit(); return; }
    const { baseUrl, ext } = era;
    KonjakuBasemap.lay(photoLayer, view,
      { mark: era.key, url: (z, x, y) => `${baseUrl}/${z}/${x}/${y}.${ext}`, changed: onArrived });
    onArrived();
  }
  const hidePhoto = () => { photoLayer.el.hidden = true; KonjakuBasemap.clear(photoLayer); };

  // 地形分類を canvas に塗る。画面に映る分だけ。
  const face = document.createElement("canvas");
  face.dataset.layer = "paint";
  // 画素は手元に置く。GPU に積むと、引いて止めたあとに 1 秒前後止まることがあった（GPU を CPU で真似た Chromium で実測）
  face.getContext("2d", { willReadFrequently: true });
  face.style.cssText = "position:absolute;inset:0;width:100%;height:100%;opacity:var(--paint-tone);pointer-events:none";
  map.appendChild(face);
  map.appendChild(basemap.text);

  // 画面に映る区分と、その面積。凡例が使う。
  //   面積は「どれが広いか」を決めるためだけに使い、画面には出さない。
  let shown = null;   // 板に出ている答え
  let mode = null, photoHistory = null;   // photoHistory は、年代ごとの答え。まだ届いていなければ null
  let seen = new Map();
  // 塗れていない画素が在るか。「まだ分類されていない」を言うのに使う。
  let isPainted = false;
  // 塗っている資料（地形分類か、明治期）で、映る範囲に読めなかった所があるか。"一部" か "全部"。無ければ空。
  let missing = "";
  let paintedNameAt = null;   // 塗り終えた色の区分の名。地図の画素 (x, y) を渡す。塗り終えた のときだけ信じる
  const clearCounts = () => { seen = new Map(); isPainted = false; missing = ""; };

  // いま走っている塗り。次を塗るとき、塗らない見かたにするとき、写真を出すときに止める。止めた塗りは、遅れて届いた物も捨てる
  let painting = new AbortController();
  const startPainting = () => { painting.abort(); painting = new AbortController(); return painting.signal; };
  // 映っている範囲。世界の端をまたぐときは null
  const boundsOf = ({ left, top, w, h }) => KonjakuBounds.createBounds({ lon: px2lon(left), lat: px2lat(top) }, { lon: px2lon(left + w), lat: px2lat(top + h) });
  const paintSurface = ({ w, h }) => {
    isPainted = false;
    const dpr = Math.min(devicePixelRatio || 1, 2);
    face.width = Math.round(w * dpr); face.height = Math.round(h * dpr);
    const g = face.getContext("2d");
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);
    return g;
  };
  // 塗らない見かたにする。走っている塗りを捨て、塗った絵も消す（canvas は、前に塗った絵を持ったまま）。
  //   写真の上に、いまの区分の色が残ると、その年代の判定に読める。
  const hidePaint = () => { painting.abort(); isPainted = false; face.getContext("2d").clearRect(0, 0, face.width, face.height); };
  // 明治期の資料を重ねる。色は資料のまま。凡例は、ここに映した画素から数える。
  async function drawMeiji(view) {
    const { left, top, w, h } = view, signal = startPainting(), g = paintSurface(view), bounds = boundsOf(view);
    if (!bounds) return;
    g.imageSmoothingEnabled = false;   // 隣の区分と混ざった色を作らない
    const counts = new Uint32Array(256), tiles = new Map(); let loadedCount = 0, dropped = 0;
    await parts.readLandCovers(bounds, { signal, onMap: ({ state, value }) => {
      if (state === "unreachable") { dropped++; return; }
      if (state !== "ok") return;
      const { northWest } = value.bounds, x = Math.round(lon2px(northWest.lon) / TILE), y = Math.round(lat2px(northWest.lat) / TILE);
      loadedCount++; tiles.set(`${x},${y}`, value.classes);
      const x0 = x * TILE - left, y0 = y * TILE - top;
      g.drawImage(value.image, x0, y0);
      KonjakuSwale.countVisible(value.classes, { x0, y0, w, h }, counts);
    } });
    if (signal.aborted) return;
    const [x0, y0, x1, y1] = [left, top, left + w, top + h].map((v) => Math.floor(v / TILE));
    clearCounts();
    seen = KonjakuSwale.toNamedCounts(counts);
    missing = !dropped ? "" : loadedCount ? "一部" : "全部";
    paintedNameAt = (x, y) => KonjakuHint.pixelNameAt(x, y, tiles, Konjaku.SWALE.map((c) => c.name));
    isPainted = true;
    drawLegend();
    meijiArea = { x0, y0, x1, y1, tiles, hasUnread: dropped > 0 };
    const nearestWater = shown && findWater(shown);
    if (!nearestWater) return;
    shown = { ...shown, nearestWater };
    toldAt.set(shown.signal, { ...toldAt.get(shown.signal), place: false });   // 見出しが替わるので、もう 1 度読む
    drawPlace();
    answerNotice.put(shown.signal, { nearestWater });
  }
  // 「ここ」に色が無いとき、いちばん近い昔の水面を、もう地図に塗ったタイルの中だけで探す。見つけたら、場所が替わるまでそのまま。
  let meijiArea = null;
  function findWater({ point, landCover, nearestWater }) {
    if (!meijiArea || nearestWater || !landCover || KonjakuLandNames.toLandCoverView(landCover).reason !== "noClass") return null;
    const v = KonjakuOldWater.findNearestWater({ x: lon2px(point.lon), y: lat2px(point.lat) }, meijiArea, (n) => Konjaku.SWALE[n - 1]?.openWater);
    return v && KonjakuAnswerPoint.createNearestWater({ direction: KonjakuDisplacement.directionBetween(point, { lon: px2lon(v.x), lat: px2lat(v.y) }), distance: v.px * KonjakuGeo.tileWidthM(point.lat, Z) / TILE });
  }
  async function drawFace(view) {
    const { left, top } = view, signal = startPainting(), g = paintSurface(view), dpr = g.getTransform().a;
    const toPixels = (v) => Math.round(v * dpr) / dpr;   // 角を画素にそろえる。半端だと、タイルの境に線が出る
    const bounds = boundsOf(view), tbl = await table();   // 表は、色を決めるのに要る
    // ⚠ **写真を出しているあいだは塗らない。**⚠ **待っているうちに切り替わることがある。**
    //   ⚠ **実際に踏んだ**（2026-08-29。⚠ 実描画が捕まえた）: ⚠ **`clearRect` したあとに、
    //   ⚠ 先に走っていた塗りが返ってきて、⚠ 写真の上へ 805394 画素を描いた。**
    //   ⚠ **手元では出なかった。**⚠ **取得が終わってから押していたから。**
    if (!tbl || !bounds || signal.aborted) return;
    const tally = new Map(), paintedShapes = []; let unreadCount = 0;
    // 1 枚ぶんの面を塗り、区分ごとの広さを足す。細かい段も、広い段も、同じ塗り方。
    const paintFaces = ({ state, value }) => {
      if (state === "unreachable") { unreadCount++; return; }
      for (const { landform, shape } of value?.faces ?? []) {
        if (!landform) continue;
        const nm = KonjakuLandNames.findLandformName(landform.key);
        g.fillStyle = paint(nm); paintedShapes.push({ name: nm, geometry: shape });
        tally.set(nm, (tally.get(nm) ?? 0) + KonjakuGeo.relativeArea(shape));
        for (const polygon of KonjakuGeo.polygons(shape)) {
          g.beginPath();
          for (const ring of polygon) {
            ring.forEach(([lo, la], i) => {
              const px = toPixels(lon2px(lo) - left), py = toPixels(lat2px(la) - top);
              i ? g.lineTo(px, py) : g.moveTo(px, py);
            });
            g.closePath();
          }
          g.fill("evenodd");
        }
      }
    };
    // ⚠ **自然だけを塗る。**⚠ **人工レイヤは塗らない**（2026-08-29。⚠ 実機で踏んだ）。
    //   ⚠ **2 枚は重なっている。**⚠ 後に描いたほうが前を覆う。
    //   ⚠ **人工を後に描いたら、⚠ 豊洲の画面が全部「盛土地･埋立地」の色になった。**
    //   ⚠ **カードは「ここは 旧水部」と言っているのに、⚠ 地図は別のことを言っていた。**
    //   ⚠ **`verify.js` は 2 つを別の項目として持っている**（⚠ `value` と `artificial`）。
    //   ⚠ **画面も分ける。**⚠ **人工地形をどう見せるかは、⚠ この縦切りでは決めていない。**
    if ((await parts.readLandforms(bounds, "detailed", { signal, onMap: paintFaces })).state !== "ok") return;
    // 詳細版が 1 面も取れなければ、広域版で塗る。塗らないと、答えは区分を言うのに、地図が白いままになる。
    //   ⚠ **粗いことは、⚠ 画面が別に言う。**⚠ **ここで決めるのは、⚠ 塗るかどうかだけ。**
    if (!tally.size) await parts.readLandforms(bounds, "coarse", { signal, onMap: paintFaces });
    if (signal.aborted) return;
    seen = tally;
    missing = !unreadCount ? "" : tally.size ? "一部" : "全部";
    let boundedShapes = null;   // 囲む四角は、初めて色に重ねたときに 1 度だけ求める。塗るときと、重ねることの無いスマホでは、求めない
    paintedNameAt = (x, y) => KonjakuHint.shapeNameAt({ lon: px2lon(x), lat: px2lat(y) },
      boundedShapes ??= paintedShapes.map((shape) => ({ ...shape, bounds: KonjakuHint.boundsOf(shape.geometry) })));
    isPainted = true;
    drawLegend();
  }

  // 塗れていない画素があれば、一覧に書く。読めなかったタイルが在れば、そう言う。白いわけを、分類が無いこととは言い切れない。
  //   画素の読み返しは重い。塗るたびに読むと、引いたときに引っかかる。使うのは一覧だけなので、開いたときに読む。
  function explainBlank() {
    // 塗っている途中なら、塗り終えたときに呼ばれる。明治期の色の無い所は、分類の話ではない
    if (!isPainted) return;
    if (paintTarget() !== "land") { sheetState.hidden = true; return; }
    if (missing) { sheetState.hidden = false; sheetState.textContent = unreadNote(); return; }
    const px = face.getContext("2d").getImageData(0, 0, face.width, face.height).data;
    let empty = 0;
    for (let i = 3; i < px.length; i += 4) if (px[i] < 8) empty++;
    // 割合は言わない。言わなければ嘘にならない。
    sheetState.hidden = empty / (px.length / 4) <= 0.02;
    sheetState.textContent = sheetState.hidden ? "" : "白い所は、まだ分類されていません";
  }

  // ⚠ **区分の色**。⚠ `landform.json` の区分名から作る。
  //
  // ⚠ **淡色地図の上に重ねるので、⚠ 淡色地図と近い色にしない。**
  //   ⚠ **最初は土色で塗ったら、⚠ 実機で 98% 塗れているのに見えなかった**
  //     （2026-08-29。⚠ **測って初めて分かった**。⚠ 淡色地図の地の色と近すぎた）。
  //   ⚠ **「足元は色で伝える」が伝わらないと、⚠ 縦切りの意味が無い。**
  //
  // 土地の種類で分ける（区分ごとに 36 色を作らない。読めない）。どの区分がどの種類かは domain/land/landform.js、色は theme.css の --land-*。
  //
  // 「昔は水」と「いまも水」を同じ青にしていたら、凡例で四角が 2 つ並んで
  //   同じ色になった（色差 0）。利用者役も「海と同じ青系で区別がつかない」と言っていた。
  //   今昔が言いたいのは「昔は水だった」なので、そこが「いまも水」に埋もれてはいけない。
  //
  // 人工地形（盛土地･埋立地など）は、この縦切りでは塗らない。
  //   別のレイヤで、自然の上に重なっている（塗ると自然が見えなくなる）。
  //   どう見せるかは決めていない。
  let tableP = null;
  function table() {
    // 取りに行くのは static-json.js の 1 か所（hidetzu/konjaku#99）。時間切れもそこが持つ。
    if (!tableP) tableP = KonjakuStatic.fetchFile("./data/landform.json")
      .then((r) => {
        if (!r.data?.codes) { tableP = null; return null; }   // 届いても、区分の並びが無ければ読めていない
        const j = r.data;
        const rootStyle = getComputedStyle(document.documentElement);
        for (const nm of new Set(Object.values(j.codes)))
          HUE[nm] = rootStyle.getPropertyValue(`--land-${KonjakuLegend.kind(nm)}`).trim() || undefined;
        return j;
      });
    return tableP;
  }

  // ---- 凡例 ----
  // 面積順位の表示ではない。現在地の地図理解を助けるもの。どの区分を出すかは legend.js が決める。
  //   最大 3 種。残りは「ほか n 種」。
  //   割合は言わない。言わなければ嘘にならない。
  //   整備されていないところは、ここに入れない。土地の区分ではなく、データの状態だから。
  // 色 1 つを 1 行にまとめる。36 区分を 7 色で塗るので、同じ色の中の違いは、地図では見分けられない。
  //   区分ごとに行を分けると、見分けられるように見える。「ここ」は、呼ぶ側が先頭に置く。
  //   「明治期」のときは、資料の色と、明治期の区分。
  const colorOf = (nm) => isMeijiMode() ? `rgb(${Konjaku.SWALE.find((c) => c.name === nm)?.rgb.join()})` : paint(nm);
  const classHere = () => placeText().here;
  const byColor = (nameList) => {
    const namesByColor = new Map(), here = classHere();
    for (const nm of nameList) namesByColor.set(colorOf(nm), [...(namesByColor.get(colorOf(nm)) ?? []), nm]);
    return [...namesByColor].map(([c, name]) => `<li class="${name.includes(here) ? "here" : ""}"><i style="--paint:${c}"></i><span>`
      + name.map((nm) => (nm === here ? `<b>${esc(nm)}<span class="here__mark">（ここ）</span></b>` : esc(nm))).join("、") + "</span></li>").join("");
  };
  const unreadNote = () => (isMeijiMode() ? KonjakuAnswer.meijiGapNote : KonjakuAnswer.landformUnread)(missing === "一部");
  function drawLegend() {
    // 読めなかった所があるなら、色の無い所と見分けられるように言う。見出しが同じことを言っていれば重ねない。
    const note = missing && !(!(isNarrow && heightMode === "map") && missing === "全部" && placeText().isHeadUnread) ? `<li class="legend__miss">${esc(unreadNote())}</li>` : "";
    // 一覧を開いたまま動いたら、区分と「白い所は」を一緒に新しくする。塗っている途中は、どちらも前のまま
    if (!sheet.hidden && isPainted) { listClasses(); explainBlank(); }
    if (selection.mode === "near") return;   // 「近く」では、同じ所に印の説明を出す（near-mode.js）
    seatSave();
    if (!seen.size) { legendEl.innerHTML = note; return; }
    // 「ここ」の区分は必ず 1 つ目に入るので、自分の足元は必ず見える。入らない分は「ほか n 種を見る」に回る
    const limit = countLegendRows(readScreen(), { isPastOpen: isPastOpen(panelNow()) });
    const { show: isShown, rest } = KonjakuLegend.select(seen, classHere(), limit);
    legendEl.innerHTML = byColor(isShown) + note;
    // 「ほか n 種」は、凡例の終わりに置く。押せるものは、押せる見た目にする。
    if (rest > 0) {
      const li = document.createElement("li"), b = document.createElement("button");
      li.className = "legend__more"; b.type = "button"; b.textContent = `ほか ${rest} 種を見る`;
      b.addEventListener("click", openSheet);
      li.append(b); legendEl.append(li);
    }
  }

  // 押すと、この画面に映る土地を全部出す。
  //   未整備は、区分一覧に入れない。土地の区分ではなく、データの状態だから。
  function listClasses() {
    const text = byColor(KonjakuLegend.select(seen, classHere()).show);
    if (sheetList.innerHTML !== text) sheetList.innerHTML = text;
  }
  function openSheet() {
    sheetState.hidden = true;
    listClasses();
    explainBlank();
    sheet.hidden = false;
    $("sheetClose").focus();
  }
  // 一覧の中に居た人だけ、外へ戻す。戻る先の「ほか n 種」は、動いた先で消えていることがある
  function closeSheet(returnFocus = legendEl.querySelector(".legend__more button")) {
    const hadFocusInside = sheet.contains(document.activeElement);
    sheet.hidden = true;
    if (!hadFocusInside) return;
    if (returnFocus?.offsetParent) return returnFocus.focus();
    card.tabIndex = -1;
    card.focus();
  }
  $("sheetClose").addEventListener("click", () => closeSheet());
  addEventListener("keydown", (e) => { if (e.key === "Escape" && !sheet.hidden) { closeSheet(); e.preventDefault(); } });

  const edgeEl = $("edge"), edgeText = $("edgeText");

  // ---- 狭い幅の板: 高さと、見かた ----
  //   高さは 3 つ。map（地図だけ。開いた直後）・hint（答えの段）・more（くわしい説明まで）。
  //   見かたは、下の帯で選ぶ。map（地図）・land（成り立ち）・meiji（明治期）・photo（写真）。
  //   何を出すかは CSS が data-tall と data-mode で決める。ここは状態を持つだけ。
  //   場所を替えても、どちらもそのまま。
  //   広い幅は、板を出したまま。高さは使わず、見かただけを使う。
  // innerWidth と innerHeight は、指で拡大すると替わるブラウザが在る。clientWidth は端数を丸めるので、境のすぐ下で CSS と食い違う
  const readScreen = () => { const root = document.documentElement; return { width: root.getBoundingClientRect().width, height: root.clientHeight, textSize: parseFloat(getComputedStyle(root).fontSize) }; };
  let { isNarrow } = describePanel(readScreen());   // 板が、下から上がる形か
  let isPending = true;   // いまの場所の答えが、まだ出ていない
  const paintTarget = () => selection.mode === "land" || isMeijiMode() ? modeName() : "";

  // 「保存」「説明」「閉じる」は、見かたか高さを替えると、動くか消える。前に在った所をすぐ押したら、そのとき下に在る年代や地図への押しにしない。
  //   前に在った所に、いまも丸が在れば、ふつうに押せる
  function watchSpots() {
    const buttons = [saveBtn, tallBtn, $("close")];
    const spots = isNarrow ? buttons.filter((el) => el.parentNode !== head && el.checkVisibility()).map((el) => { const r = boxOf(el); return { el, top: r.top, x: r.x + r.width / 2, y: r.y + r.height / 2 }; }) : [];
    return () => {
      const rounds = buttons.filter((el) => el.parentNode === stacked && !el.hidden).map(boxOf);
      const gone = spots.filter(({ el, top, x, y }) => boxOf(el).top !== top && !rounds.some((r) => x > r.left && x < r.right && y > r.top && y < r.bottom));
      if (gone.length) press = KonjakuTap.rememberSpot(press, gone.map(({ x, y }) => ({ x, y, t: performance.now() })));
    };
  }
  function switchHeight(h) {
    if (h === "more" && !sheet.hidden) closeSheet(tallBtn);   // 説明を上げると、一覧の入る高さが残らない。開いた口も消えるので、つまみへ戻す
    heightMode = h;
    app.dataset.tall = h; drawSave();
    tallBtn.setAttribute("aria-expanded", String(h === "more"));
    card.scrollTop = card.parentNode.scrollTop = 0;
    if (isPast()) drawLegend();   // 板の中では、色の意味を全部出す
    memorize(); layoutAim(); showView();
  }
  // 地図だけのときに、答えまで上げる。もう上がっていれば、高さはそのまま。
  function raise() {
    if (!isNarrow || heightMode !== "map") return;
    if (isPending) showLoading();
    guidance = ""; restate();
    switchHeight("hint");
  }
  // 前の場所の答えを、いまの場所のものに見せない。
  function showLoading() {
    if (!isNarrow) return;
    nearby.moveTo(null);
    // 走っている、前の場所の結果を捨てる。いまの場所を調べているものは捨てない（調べ直すものが無く、途中のまま止まる）
    const asked = answerNotice.readLatest()?.point;
    if (!asked || asked === shown?.point || !isSamePoint(asked, camera.point())) position.discard();
    shown = null;
    if (!isPhotoMode()) setEra(null);
    if (!isPast()) hideBar();
    drawPlace();
  }
  // 説明を下ろす。答えの段は残る。押したものが消えるので、行き先を失わせない。
  function close() {
    const guardSpots = isPast() ? watchSpots() : () => {};
    switchHeight("hint"); tallBtn.focus({ preventScroll: true }); guardSpots();
  }
  tallBtn.addEventListener("click", () => {
    if (!isPast()) { switchHeight(heightMode === "more" ? "hint" : "more"); return; }
    if (heightMode === "more") { close(); return; }
    const guardSpots = watchSpots();
    raise(); switchHeight("more"); tallBtn.focus({ preventScroll: true }); guardSpots();
  });
  $("close").addEventListener("click", close);
  pin.addEventListener("click", raise);
  // Esc は説明を下ろす。ほかに閉じるものが開いているときは、そちらに譲る。
  addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || e.defaultPrevented || !isNarrow || heightMode !== "more" || !hits.hidden
      || document.querySelector(".menu[open], .theme[open]") || e.target === q) return;
    close();
  });

  // 見かたで替わる、地図に重ねる物。土地の高さは「近く」が印と一緒に描く
  const layers = KonjakuPosition.createLayerSwitch(position.onView, {
    map: [], land: [{ draw: drawFace, hide: hidePaint }], meiji: [{ draw: drawMeiji, hide: hidePaint }], photo: [{ draw: drawPhoto, hide: hidePhoto }], near: [],
  });

  const pastStates = () => ({ meiji: mode?.meiji.state ?? "pending", photo: mode?.photo.state ?? "pending" });
  // 下のボタンと、年代の帯が押されたとき。何を出すかは、見かたの計算が決める
  function switchMode(m) {
    const states = pastStates(), next = m === "past" ? KonjakuModes.selectPast(selection, states) : KonjakuModes.selectMode(selection, m);
    isPastHeld = m === "past" && states[next.submodes.past] === "pending";
    applyMode(next, { asked: selection });
  }
  function applyMode(next, { asked = next, notice = "" } = {}) {
    const before = modeName(), shownPast = KonjakuModes.findPastToShow(next, pastStates());
    const m = next.mode === "past" ? shownPast : next.mode;
    // 保存した直後の 1 行は、役目を終えている。残すと、小さい画面で答えの段を押し下げる。元に戻す口と、できなかった知らせは残す
    if (m !== before && drawnNotice.kind === "saved") { savePlace.dropSaved(); drawNotice({ kind: "quiet" }); }
    const guardSpots = watchSpots();
    selection = next; pastShown = shownPast;
    app.dataset.mode = selection.mode; isPast() ? app.dataset.submode = m : delete app.dataset.submode; seatSave();
    bar.select(selection.mode);
    guidance = ""; absentMessage = notice; restate();
    drawBar();
    card.scrollTop = card.parentNode.scrollTop = 0;
    if (!sheet.hidden) closeSheet();   // 一覧は、前の見かたの色の話
    layers.leave(m);
    if (m !== "photo") syncPhoto();
    const height = choosePanelHeight({ isNarrow, from: before, mode: m, height: heightMode });
    if (heightMode === "more" && height !== "more") switchHeight(height);
    clearCounts();   // 凡例に、前の見かたの色を残さない
    legendEl.replaceChildren();
    nearby.show(m === "near"); showWaterLayer();
    drawPlace({ isSilent: hasPhotoAnswer() && !!findEraKey() }); drawLegend(); syncPhoto(); reportToBar();
    if (heightMode === "map" && height !== "map") raise();
    memorize(); layoutAim(); showView();
    layers.enter(m);   // 板の高さが決まってから。先に登録すると、ずれた範囲の絵を頼む
    const missing = isPast() ? KonjakuModes.findMissingPast(asked, pastShown) : null;
    if (missing) sayAbsent(missing);
    guardSpots();
  }
  // 下地に色を重ねるか、色を抜くと、川や海の青が沈む。そのあいだだけ、水の所をすぐ上に出し直す
  const showWaterLayer = () => basemap.setWaterVisible(selection.mode === "land" ? basemap.surface : heightLayer.firstChild?.checkVisibility() ? heightLayer : null);
  // 「写真」を選んでいるあいだ、出す年代を決める。
  //   場所を替えても、選んだ年代のまま。その年代が残っていない所では、いちばん古いもの。
  //   まだ分からないうちは、前の帯と年代を出したままにする（消して、また出さない）。
  const hasPhotoAnswer = () => isPhotoMode() && !!mode?.photo.state && mode.photo.state !== "pending";
  const shownEraKey = () => era?.key ?? null, isCovered = () => isMapCovered(shownEraKey());
  const findEraKey = () => chooseEra({ mode: modeName(), photoState: mode?.photo.state ?? null, photoHistory, selectedKey: selection.eraKey, shownKey: shownEraKey() });
  function syncPhoto() {
    const eraKey = findEraKey();
    if (eraKey !== shownEraKey()) setEra(eraKey && KonjakuEraNames.findEraToShow(photoHistory, eraKey));
    if (eraKey && hasPhotoAnswer()) { fitBar(); speakEra(era); }
  }
  function fitBar() {
    if (!isPast() || erasEl.hidden) return;
    const box = erasEl.parentElement, extra = getComputedStyle(box);
    const width = box.clientWidth - parseFloat(extra.paddingLeft) - parseFloat(extra.paddingRight) - (erasEl.offsetWidth - erasEl.clientWidth);
    const eraCount = erasEl.querySelectorAll('.era:not([data-era="meiji"])').length;
    const { era: eraWidth, meiji } = KonjakuMapLayout.sizeEraBar({ width, textSize: readScreen().textSize, eraCount, hasMeiji: eraCount < erasEl.children.length });
    erasEl.style.setProperty("--era-w", `${eraWidth}px`); erasEl.style.setProperty("--meiji-w", `${meiji}px`);
    const current = erasEl.querySelector('[aria-pressed="true"]');
    if (current) erasEl.scrollLeft = current.offsetLeft - (erasEl.clientWidth - current.offsetWidth) / 2;
  }
  // 無いことを言う字。見かたごとに、本文と同じ字を使う。
  const absentTexts = { past: KonjakuAnswer.MAP.noPast, land: KonjakuAnswer.MAP.noLandClass, meiji: KonjakuAnswer.meijiNone("absent", KonjakuAnswer.SOURCE.meiji), photo: KonjakuWords.photo({ remaining: 0, failedCount: 0 }).heading, near: KonjakuAnswer.MAP.nothingNearby };
  const sayAbsent = (m) => { absentMessage = absentTexts[m]; restate(); announce(absentMessage); };
  // 答えが届いて、「昔」で出す物が替わるとき
  function syncPast() {
    if (isPast() && !isPastHeld && KonjakuModes.findPastToShow(selection, pastStates()) !== pastShown) applyMode(selection);
  }
  const bar = KonjakuModeBar.create($("modes"), {
    pressed: (m, state) => { state?.state === Konjaku.STATE.ABSENT ? sayAbsent(m) : switchMode(m); },
    wasAbsent: (m) => { applyMode(KonjakuModes.selectMode(selection, "map"), { notice: absentTexts[m] }); sayAbsent(m); },
  });

  // 場所を動かしてから次の答えが出るまで、「近く」の持っている状態は前の場所のもの。帯には渡さない。
  const reportToBar = () => bar.report({ ...mode, near: isPending ? { state: "pending" } : nearby.state() });
  // 下の帯の「近く」。部品は最初の答えのあとに near-late.js が読み、読む・描く・字は near-mode.js から先が持つ。ここは、場所と、段の字をつなぐだけ。
  const nearby = KonjakuNearLate.create({
    map: $("nearby"), listView: $("nearList"), label: $("nearNote"), markLegend: legendEl,
    heightLayer, heightDescription: $("heightKey"), elevation: (z, x, y) => Konjaku.loadImage(`${Konjaku.GSI}/dem_png/${z}/${x}/${y}.png`), onHeightChange: () => { showWaterLayer(); announceCredit(); },
    viewportEl: () => ({ point: camera.point(), range: { ...viewport, z: Z } }),
    copyTo: (point) => [lon2px(point.lon) - viewport.left, lat2px(point.lat) - viewport.top],
    isVisible: () => { const m = map.getBoundingClientRect(); return !isNarrow ? { top: 0, bottom: m.height } : { top: topEdge() - m.top, bottom: card.getBoundingClientRect().top - m.top }; },
    select: (s) => {
      hand.settle();
      choosePlace("map", camera.moveTo(s)); raise();
    },
    selected: (mark) => selectMark(mark),
    avoid: markSpots,
    onNamesShown: (landmark) => basemap.excludeMarkNames(landmark.map((s) => ({ sentence: s.name, x: lon2px(s.lon), y: lat2px(s.lat) }))),
    loadReadMonuments: parts.loadReadMonuments, loadReadWalks: parts.loadReadWalks,
    changed: () => { reportToBar(); if (selection.mode === "near") { drawPlace(); nearby.redraw(); } },
  });

  // 帯のすぐ上の 1 行。出すのは 1 つだけで、断り → 無いこと → 案内 の順。
  //   広い幅では板の中に出す。断りは名乗りの下（kickNote）が言い、案内は出さない。
  let absentMessage = "", guidance = initial.place.origin !== "default" || heightMode !== "map" ? "" : KonjakuAnswer.MAP.guidance;
  function restate() {
    sayEl.textContent = isNarrow ? kickNote.textContent || absentMessage || guidance : absentMessage;
    sayEl.hidden = !sayEl.textContent;
  }
  // 検索と現在地の、いまの状態。替えるのは showFinding だけ。次にどうなるかは、部品が決める
  let finding = KonjakuFind.createFinding();
  function writeNote({ isNews }) {
    const text = KonjakuFindNotes.describeFindNote(KonjakuFind.selectNote(finding), place.origin);
    kickNote.textContent = text; kickNote.hidden = !text;
    restate(); if (text && isNews) announce(text);
  }
  function showFinding(next) {
    if (next === finding) return;
    const before = finding, note = KonjakuFind.selectNote(next);
    finding = next;
    hits.hidden = next.state.kind !== "choosing";
    if (!hits.hidden && next.state !== before.state)
      hits.innerHTML = next.state.items.map(({ title }, i) => `<li role="option"><button type="button" data-i="${i}">${esc(title)}</button></li>`).join("");
    if (note !== KonjakuFind.selectNote(before)) writeNote({ isNews: note !== before.notice && note?.kind !== "landUnread" });   // 前からの断りに戻っただけなら、もう読み上げない。地形を読めない断りは、見出しと一緒に読む
  }
  // 読み上げは、この 1 行だけ。板ごと読ませると、高さや見かたを替えるたびに全部読まれる。
  const announce = (text) => { voice.textContent = text; };
  const seats = $("modes"), stacked = $("bottom");
  const mapLabel = map.getAttribute("aria-label");
  const fitToWidth = () => {
    const before = isNarrow;
    ({ isNarrow } = describePanel(readScreen()));
    // 矢印キーで動かすのは、広い幅だけ。読み上げの名も、そのときだけ言う
    isNarrow ? map.removeAttribute("tabindex") : map.tabIndex = 0;
    map.setAttribute("aria-label", isNarrow ? mapLabel : `${mapLabel}。${KonjakuAnswer.MAP.arrowKeys}`);
    // 狭い幅では、色の意味は地図の左下、保存とそのあとの 1 行は地図の上。
    //   どちらも説明の外に在るので、説明が伸びても動かない（板の中に在ったときは、下へ押し出された）。
    if (isNarrow === (did.parentNode === actRow)) isNarrow ? corner.before(did) : actRow.prepend(did);
    seatSave();
    // 見かたのボタンは、狭い幅では下の帯、広い幅では板の頭。Tab の順も、見える順にそろえる
    if (isNarrow !== (seats === stacked.lastElementChild)) isNarrow ? stacked.append(seats) : stacked.prepend(seats);
    if (before === isNarrow) return;
    if (isNarrow) switchHeight("map");
    applyMode(selection);
  };
  fitToWidth();
  // ⚠ **凡例に出す数も幅で変わるので、⚠ 一緒に引き直す**（⚠ 回したときに数が古いまま残らない）。
  addEventListener("resize", () => { fitToWidth(); drawLegend(); fitBar(); layoutAim(); showView(); });
  new ResizeObserver(() => { layoutAim(); showView(); }).observe($("bottom"));
  new ResizeObserver(() => { placeSave(); placeSheet(); }).observe($("attribText"));   // 出典が 2 行になっても、積み上げの高さは変わらない
  // 検索欄は、焦点が在るあいだは隠れない（top.css）。出入りで見える所が変わる。
  for (const eventType of ["focusin", "focusout"]) $("bar").addEventListener(eventType, () => requestAnimationFrame(() => { layoutAim(); showView(); }));

  // ---- 足元を調べる ----
  // 板に出ている答え。届いた知らせに、名乗り（origin）を足した物。まだ「調べています」なら null
  //   共有・深掘りへ渡す場所も、ここの点。地図の真ん中を直に渡さない。動かしてから次の答えが出るまでは、別の場所になる
  // 保存する場所。いつも、印の在る所（地図の真ん中）。前の場所の答えがまだ出ていても、そちらは残さない
  const savePoint = camera.point;
  // 選んだ場所で、どの見かた（地図・成り立ち・明治期・写真）が在るか。
  //   資料ごとに、返ったものから入れる。地形を読めなくても、ほかの見かたは決まる。
  function ask() {
    mode = KonjakuModeBar.toModeStates(); photoHistory = null;
    absentMessage = ""; isPastHeld = false; bar.start();
    askedOrigin = place.origin; namePin();
    if (!shown) introduce();   // 前の答えが出ているあいだは、名乗りも前のまま
    showFinding(KonjakuFind.startPlaceAnswer(finding)); restate();   // 場所が変わったら、前の断りは残さない
  }

  function hideBar() {
    erasMiss.hidden = true;
    erasEl.hidden = true; erasEl.innerHTML = "";
  }

  // ---- 答えの板 ----
  // 板に出す字。出す物は、答えと見かただけで決まる。まだのうちは、前から出ている写真の年代を言わない
  const viewNow = (eraKey = shown && era ? era.key : null) => KonjakuViewPlace.viewPlace({
    answer: shown, origin: shown?.origin ?? askedOrigin, mode: modeName(), eraKey, availability: { photo: shown && mode.photo.state },
    nearbyLead: selection.mode !== "near" || nearby.answer() === null ? null : { text: nearby.answer(), isLoading: nearby.isLoading() },
    isPastGone: absentMessage === absentTexts.past,
  });
  const placeText = () => KonjakuHeadline.toPlaceText(viewNow());
  const introduce = () => { kickText.textContent = placeText().origin; };
  // 同じ字なら触らない。空なら隠す
  const putText = (el, text) => { if (el.textContent !== text) el.textContent = text; el.hidden = !text; };
  const putHtml = (el, html) => { if (el.innerHTML !== html) el.innerHTML = html; };
  const toRow = (row) => (!row ? "" : row.isMissing ? `<span class="none">${esc(row.text)}</span>` : `${row.name && `<b>${esc(row.name)}</b>`}${esc(row.text)}`);
  // 場所（signal）ごとの、もう読み上げた物
  const toldAt = new WeakMap();

  const speak = ({ retry, ...now }) => {
    const isShown = KonjakuFind.selectNote(finding)?.kind === "landUnread";   // 現在地を待つあいだなど、見えていない断りは読まない
    const said = KonjakuHeadline.selectVoice(toldAt.get(shown?.signal) ?? {}, { ...now, retry: isShown ? retry : "" });
    if (shown) toldAt.set(shown.signal, said.told);
    if (said.text) announce(said.text);
  };
  const speakEra = (era) => speak({ voiceKey: "era", voice: KonjakuAnswer.photoNow(era), retry: placeText().retry });

  // 板を、いまの答えから丸ごと描く。前に何が出ていたかは見ない
  //   isSilent は、すぐあとに写真の年代を読むとき。同じ欄に続けて書くと、先の字が聞こえない
  function drawPlace({ eraKey, isSilent = false } = {}) {
    const view = viewNow(eraKey), text = KonjakuHeadline.toPlaceText(view);
    introduce();
    putText(glossSrcEl, text.label);
    // 「でした」の途中で折り返さない。字の並びは変わらない。
    glossEl.replaceChildren(...text.title.map((part, i) => {
      if (!i) return part;
      const b = document.createElement("span");
      b.className = "ans__end"; b.textContent = part;
      return b;
    }));
    glossEl.classList.toggle("ans--cut", text.canTruncate);
    putText(subEl, text.text);
    putText(glossNoteEl, text.note);   // 答えの限界
    putText(edgeText, text.detail); edgeEl.hidden = !text.detail;
    putHtml(storyEl, text.story.map(({ heading, sentence, provider }) => heading
      ? `<h2>${esc(heading)}</h2><p>${esc(sentence)}<span>— ${esc(provider)}</span></p>`
      : `<p class="none">${esc(sentence)}</p>`).join(""));
    // 「なぜそう言える？」の表。どの取得先が、何と言ったか。広い幅だけに出す（狭い幅は「くわしく」で確かめる）
    putHtml(nameEl, toRow(text.sources.landform));
    putHtml(meijiEl, toRow(text.sources.landCover)); meijiRow.hidden = !text.sources.landCover;
    putHtml(photoEl, toRow(text.sources.photo)); photoRow.hidden = !text.sources.photo;
    // 答えが出るまで送らせない。開いた人が何も読めない URL を配らせない。くわしくは、読めなくても出す
    shareBtn.hidden = !view.canShare; tallBtn.hidden = !view.canExpand;
    const link = view.link && KonjakuPlaceArg.placeLink(view.link);
    deepLink.hidden = !link; if (link) deepLink.href = "./deep" + link;
    if (shown && !isSilent) speak({ voiceKey: view.voiceKey, voice: text.voice, retry: text.retry, isHeadless: isPhotoMode() });
  }

  // 答えが 1 つ届くたびに呼ばれる。地形が届くまでは、前の答えを丸ごと残す
  function showAnswer(found) {
    if (!found.landform) return;
    const before = shown?.signal === found.signal ? shown : null, isNewPlace = !before, prevRetry = before ? placeText().retry : "";
    const newWater = found.landCover !== before?.landCover ? findWater(found) : null;
    shown = { ...found, nearestWater: found.nearestWater ?? newWater, origin: askedOrigin };
    if (isNewPlace) {
      edgeEl.removeAttribute("aria-current");
      if (!isPhotoMode()) setEra(null);
      if (!isPast()) hideBar();   // 前の場所の写真を残さない（「写真」では、同じ年代のまま動かす）
      drawSave();
      isPending = !isSamePoint(found.point, camera.point());   // 待つ間に、また動かしていることがある
    }
    if (found.photoHistory && !before?.photoHistory) { drawBar(); syncPhoto(); } else if (isNewPlace || newWater || found.landCover !== before.landCover) drawBar();
    if (placeText().retry && !prevRetry) showFinding(KonjakuFind.failLand(KonjakuFind.startPlaceAnswer(finding)));   // 読み上げるのは、見出しと一緒に drawPlace
    drawPlace();
    if (isNewPlace) mapHint?.sync({ isNewPlace: true });   // 重ねて出ている名も、新しい場所の答えにする
    if (isNewPlace || (isMeijiMode() && found.landCover !== before.landCover)) drawLegend();   // どれが「ここ」か
    if (isNewPlace || found.border !== before.border) placeBorder(viewport);
    if (found.border?.value && !before?.border?.value && !ringMark) nearby.loadRingMark(edgeMark).then((v) => { ringMark = v; placeBorder(viewport); }, () => {});
    // 足元の判定が出た。その場所は送らない。出どころだけ送る
    if (isNewPlace && found.landform.value) parts.track("map_opened", { entry: KonjakuSelectPlace.toEntryPoint(place.origin) });
    if (newWater) answerNotice.put(found.signal, { nearestWater: newWater });
  }

  // 空中写真。どの年代が残っているかを言う。
  //   利用者役 3 名が「いつ陸になったか分からない」と言った。
  //   それには答えられない。写真の中身は見ないと決めた（見ると推定を実測のように見せる）。
  //   言えるのは「◯◯年の写真が残っている」まで。明治期の行と合わせて、挟みこむ。
  //   残っている年代が無いときは、表の「空中写真」の行が言う。
  function drawBar() {
    if (!photoHistory && isPast() && !erasEl.hidden && erasEl.children.length > 1) return;   // 写真の返事がまだなら、前の帯を出しておく
    hideBar();
    const hasMeiji = mode?.meiji.state !== "absent" || (isPast() && pastShown === "meiji");
    // 残っていて、白紙でないものだけを押せるようにする。
    const { remaining, failedCount } = photoHistory ? KonjakuEraNames.toPhotosView(photoHistory) : { remaining: [], failedCount: 0 };
    if (!remaining.length && !hasMeiji) return;
    // 字は words.js の 写真。読めなかったのか、無いのかも、渡した数でそこが言い分ける
    const text = KonjakuWords.photo({ remaining: remaining.length, failedCount });
    // 読めなかった年代は、チップに出ない。黙ると「残っていない」と読まれるので、数を言う（掟 §1）。
    //   全部読めたときは、行ごと出さない。
    const unread = remaining.length || !failedCount ? text.others : text.heading;
    erasMiss.textContent = unread;
    erasMiss.hidden = !unread;
    // 既定は地図。押されるまで写真は出さない。
    //   古い順。
    //   年は 2 行に割る（「1936」「–42」）。1 行だと 7 つが画面に収まらない。
    erasEl.hidden = false;
    erasEl.innerHTML = (hasMeiji ? `<button type="button" class="era" data-era="meiji"><span class="era__y">明治期</span></button>` : "") + remaining.map((e) => {
      const m = String(e.label).match(/^(\d{4})(.*)$/);
      const top = m ? m[1] : e.label, lowerBound = m ? m[2] : "";
      return `<button type="button" class="era" data-era="${esc(e.key)}">`
        + `<span class="era__y">${esc(top)}</span>`
        + (lowerBound ? `<span class="era__t">${esc(lowerBound)}</span>` : "")
        + `</button>`;
    }).join("");
    for (const b of erasEl.querySelectorAll(".era"))
      b.addEventListener("click", () => {
        const key = b.dataset.era, isMeiji = key === "meiji";
        const next = KonjakuModes.selectSubmode(isMeiji ? selection : KonjakuModes.selectEra(selection, key), "past", isMeiji ? "meiji" : "photo");
        isPastHeld = true;
        if (isMeiji && isMeijiMode()) { selection = next; return; }
        if (isMeiji || !isPhotoMode()) { applyMode(next); erasEl.querySelector(`[data-era="${key}"]`)?.focus({ preventScroll: true }); return; }
        selection = next; absentMessage = "";
        setEra(remaining.find((e) => e.key === b.dataset.era));
        guidance = ""; restate(); fitBar(); speakEra(era);
      });
    markBar(); fitBar();
  }
  const markBar = () => { for (const b of erasEl.querySelectorAll(".era")) b.setAttribute("aria-pressed", String(b.dataset.era === (isMeijiMode() ? "meiji" : era?.key))); };

  // 年代を切り替える。写真を出すと、地図の意味が変わる。
  //   地形分類の色は消えるので、凡例も一緒に隠す（残すと、色の無い凡例になる）。
  //   何年代の写真を見ているかは、必ず字で言う。黙って絵だけ変えない。
  function setEra(e) {
    era = e ?? null;
    eraSince = Date.now();
    clearTimeout(eraLateTimer);
    if (era) eraLateTimer = setTimeout(drawEraNote, KonjakuPhoto.grace);
    // 読めなかったタイルは捨てる。描くときに作り直すので、同じ年代を押し直せば取り直せる。
    for (const [k, img] of photoLayer.image)
      if (KonjakuPhoto.failed(img)) { img.remove(); photoLayer.image.delete(k); }
    markBar();
    eraNote.hidden = !era;
    legendEl.hidden = isCovered();
    if (!era) drawLegend(); else drawPlace({ eraKey: era.key, isSilent: true });
    drawEraNote();   // 前の断りを残したまま、板の高さを測らない
    showView();
  }

  // 写真が届いたかどうかで、言うことを変える。どう言うかは photo.js が決める。
  //   成否は控えず、いま敷いているタイルから毎回読む。前の年代のタイルは
  //   drawPhoto が外しているので、遅れて返っても、いまの表示は変わらない。
  //   色は年代を選んでいるあいだ消したまま（遅れて届いた写真に、いまの区分の色を重ねない）。
  let eraSince = 0, eraLateTimer = null;
  function drawEraNote() {
    announceCredit();
    if (!era) return;
    const text = KonjakuWords.photoSay(KonjakuPhoto.arrival([...photoLayer.image.values()], Date.now() - eraSince));
    // 同じ字は書き直さない（地図を引くたびに呼ばれる。板は読み上げの対象）
    if (eraNote.textContent !== text) { eraNote.textContent = text; if (text) announce(text); }
    eraNote.hidden = !text;
  }

  // ---- この場所を共有 ----
  //
  // URL には元から座標が入る（?ll=）。読む口も書く口も 1 か所にある。
  //   ここは呼ぶだけ。
  //
  // 年代は送らない。送るのは場所だけ。
  //
  // 送り方は 2 段。端末が持っている口をまず使い、無ければ写す。
  //   どちらも使えないことがある（古いブラウザ・安全でない接続）。そのときは黙らない。
  function shareUrl() {
    const q = KonjakuPlaceArg.writeMapQuery({ point: shown.point, isShare: true });
    if (!q) return null;
    // 共有から来たと分かる印を付ける。
    //   アプリの中のブラウザは来た所を送らないことが多く、印が無いと「どこからでもない」に数えられる。
    return location.origin + location.pathname + q;
  }

  // 押したあとに何が起きたかを、必ず字で言う。
  //   共有シートを閉じただけなら、失敗ではない。「やめた」と「壊れた」を混ぜない。
  function sayShare(text) {
    shareText.textContent = text; announce(text);
    clearTimeout(shareTimer);
    shareTimer = setTimeout(() => { shareTimer = null; shareText.textContent = shareName(); }, 2600);
  }

  shareBtn.addEventListener("click", async () => {
    // ⚠ **押したことだけ数える。**⚠ **どこを共有したかは送らない。**
    parts.track("shared");
    const url = shareUrl();
    if (!url) return;                       // 座標が読めない。黙る（押せる形にもしていない）
    // 端末の共有の口。無いブラウザがある
    if (navigator.share) {
      try { await navigator.share({ url }); return; }
      catch (e) {
        // 利用者がやめただけなら、何も言わない（失敗ではない）
        if (e?.name === "AbortError") return;
        // それ以外は下へ落ちて、写すほうを試す
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      sayShare(KonjakuAnswer.COPY.done);
    } catch {
      // どちらも使えない。こちらの都合を、相手の都合のように言わない（掟 §4-1）
      sayShare(KonjakuAnswer.COPY.failed);
    }
  });

  // ---- 保存 ----
  //
  // 散歩を中断せずに興味を残し、家に帰ってから続きを見る。
  //   ここが持つのは置き方だけ。控えの形と距離の判定は saved-places.js の 1 か所にある。
  //
  // 置き場は端末の中だけ。どこにも送らない。別の端末では見られない。
  const store = (() => {
    try { const s = localStorage; s.getItem(KonjakuSaved.KEY); return s; }
    catch { return null; }   // プライベートモードなどで触れないことがある
  })();

  // 控えに残す、土地の区分と明治期の区分。言えないときは、何も付けない。
  //   明治期は、面の区分と言い切れたときだけ。線の物、読めなかった、まだ来ていないは、残さない
  const toSavedLand = ({ landform, landCover }) => {
    const { value } = KonjakuLandNames.toLandformView(landform), past = landCover && KonjakuLandNames.toLandCoverView(landCover);
    return { ...(value && { value, gloss: KonjakuWords.groundGloss(value) }), ...(past?.kind === "area" && past.value && { meiji: past.value }) };
  };
  const savePlace = KonjakuSavePlace.createSavePlace({
    savedPlaces: { ...KonjakuSaved,
      load: () => (store ? KonjakuSaved.load(store) : { canWrite: false, list: [] }),
      change: async (run) => (store ? KonjakuSaved.change(store, run) : { ok: false, list: [] }) },
    findPlaceName: parts.findPlaceName, toSavedName: KonjakuWords.joinPlaceName, toSavedLand,
    readLand: (point) => {
      const latest = answerNotice.readLatest();   // 先に保存した場所へ、あとから書き足す
      return latest && isSamePoint(latest.point, point) ? latest : parts.answerLand(point);
    },
    now: () => Date.now(),
    onChange: () => { drawNotice(savePlace.update(savePoint()).notice); drawSave(); },
    onSaved: () => parts.track("save_place"),   // 足したときだけ数える。場所は送らない
  });

  // ほかのタブが控えを変えたら、印を合わせる。
  //   「戻る」で画面がそのまま返ってきたときは、しまわれていた間の知らせが届かないので、読み直す。
  const syncSaved = () => { savePlace.reload(); drawSave(); };
  addEventListener("storage", (e) => { if (e.key === KonjakuSaved.KEY || e.key === null) syncSaved(); });
  addEventListener("pageshow", (e) => { if (e.persisted) syncSaved(); });

  // いまの地点が保存されているか。ボタンの見た目はここだけで決める。
  function drawSave() {
    KonjakuStar.render();   // 上の帯の件数
    const { isSaved, notice } = savePlace.update(savePoint());
    if (notice.kind !== drawnNotice.kind) drawNotice(notice);   // 前の場所の 1 行と、控えと食い違った 1 行を消す
    // 狭い幅では、場所を選んだらいつも出す。区分が無い所も、読めない所も、答えを待つあいだも、場所は残せる
    //   開いたままの地図（場所をまだ選んでいない）には出さない。広い幅は、区分が出てから
    const isShown = isNarrow ? heightMode !== "map" || place.origin !== "default" : !!shown?.landform.value;
    saveBtn.hidden = !isShown;
    if (!isShown) return;
    placeSave();
    saveBtn.setAttribute("aria-pressed", String(isSaved));
    saveMark.textContent = isSaved ? "★" : "☆";
  }

  // 押した直後の 1 行。何が起きたかと、次にできることを 1 つだけ言う。
  //   場所を変えるか、次に押すまで出しておく（時間では消さない。読み終わる前に消える人がいる）。
  let drawnNotice = { kind: "quiet" };
  function drawNotice(notice) {
    const S = KonjakuAnswer.SAVE;
    // 押したところごと消えるので、行き先を失わせない
    if (did.contains(document.activeElement)) saveBtn.focus({ preventScroll: true });
    drawnNotice = notice;
    if (notice.kind === "quiet") { did.replaceChildren(); return; }
    const text = document.createElement("span");
    text.textContent = notice.kind === "saved" ? S.done : S[notice.note ?? notice.reason];
    did.replaceChildren(text);
    if (notice.kind === "refused") return;
    const canRestore = notice.kind === "removed", control = document.createElement(canRestore ? "button" : "a");
    control.className = "did__go";
    if (canRestore) { control.type = "button"; control.textContent = S.restore; control.addEventListener("click", savePlace.restore); }
    else { control.href = "./saved"; control.classList.add("did__go--list"); control.textContent = S.viewLink; }
    did.append(control);
  }

  saveBtn.addEventListener("click", () => savePlace.toggle({ point: savePoint(), land: shown }));

  layoutAim();   // 最初の 1 回。ResizeObserver は非同期で来るので、ここで先に測る

  // ---- 動かす ----
  // 場所を選ぶ。押す・引く・矢印キー・現在地・検索・番号の、どれもここを通る。地図の真ん中を動かしてから呼ぶ。
  //   glideTo = 押した所まで、すべらせる距離 { x, y }。無ければ、すぐ移す。「動きを減らす」設定のときも
  function choosePlace(origin, glideTo = null) {
    place = placeAt(origin);
    showFinding(KonjakuFind.choosePlace(finding));
    hand.drop();
    if (glideTo && !matchMedia("(prefers-reduced-motion: reduce)").matches) hand.glideTo(glideTo);
    memorize();
    position.settleLater();
    showView();
  }
  function showMoving() {
    isPending = true;
    guidance = ""; restate(); drawSave();
  }
  // 地図に出ている印。「ここ」の点と札は、見えている大きさだけを押せる広さにする（すぐ横の地面も選べるように）。
  const visibleMarks = () => [...markSpots().map((r) => ({ kind: "ここ", x: (r.left + r.right) / 2, y: (r.top + r.bottom) / 2, width: r.right - r.left, height: r.bottom - r.top })),
    ...nearby.marks(), ...(ringMark?.marks() ?? [])];
  // 碑か境目なら、板のその行を選んで見せる。「ここ」は動かさない。
  function selectMark(mark) {
    showFinding(KonjakuFind.chooseMark(finding));
    if (mark.kind === "ここ") { raise(); return; }
    if (isNarrow && heightMode !== "more") switchHeight("more");
    const isNearMode = selection.mode === "near", row = isNearMode ? nearby.selectRow(mark.id) : edgeEl;
    if (!isNearMode) edgeEl.setAttribute("aria-current", "true");
    announce(row.innerText);
    // 送るのは板。背の低い広い画面だけは、見かたのボタンごと送る。広い幅は、下に留めた 3 つのボタンの上までが見える所
    //   どちらかは CSS の画面の条件で決まる。そこの rem は、ページの字の大きさと違うことが在るので、計算せずに画面に聞く
    const scroller = getComputedStyle(card).overflowY === "visible" ? stacked : card, { top: top, bottom } = scroller.getBoundingClientRect();
    const lowerBound = isNarrow ? bottom : saveBtn.parentNode.getBoundingClientRect().top, r = row.getBoundingClientRect();
    if (r.top < top || r.bottom > lowerBound) scroller.scrollTop += r.top - top - Math.max(0, (lowerBound - top - r.height) / 2);
  }
  const pressedMark = (e) => { const m = map.getBoundingClientRect(); return KonjakuTap.identifyPress({ x: e.clientX - m.left, y: e.clientY - m.top }, visibleMarks()); };
  // 出典の押せる広さは、見えている札より上へ広い。そこに見えている印を押したら、出典を開かず、印を押したことにする。
  attrib.querySelector("summary").addEventListener("click", (e) => {
    const mark = pressedMark(e), pressed = KonjakuTap.decideCreditPress({ isByKeyboard: !e.detail, isOpen: attrib.open, isInBox: !!e.target.closest(".attrib__box"), mark });
    if (pressed === "credit") return;
    e.preventDefault();
    press = KonjakuTap.rememberSpot(press, [spotOf(e)]);   // 地図の外の押しなので、ここで覚える。続けて 2 回押したとき、2 回目で出典を開かない
    if (pressed === "number") document.elementsFromPoint(e.clientX, e.clientY).find((el) => el.closest(".near-mark"))?.closest(".near-mark").click();
    else selectMark(mark);
  });
  // 叩いた所を選ぶ。その所が「ここ」の印の下へ来る。
  function tap(e) {
    // 印の上は、行き先ではない。叩いても動かさない。
    const m = map.getBoundingClientRect(), mark = pressedMark(e);
    if (mark) { selectMark(mark); return; }
    hand.settle();
    const x = e.clientX - (m.left + m.width / 2), y = e.clientY - (m.top + layout.aimY);
    camera.moveBy({ x, y });
    choosePlace("map", { x: -x, y: -y }); raise();
  }
  // 2 本目が触れたら、つまむ操作。地図はそこで止める。止めないと、つまむたびに場所が動く。
  //   2 本目は、地図に重なる部品に乗ることがある。部品が押しを止めても気づくように、いちばん外で、先に受ける。
  // 続けて 2 回押しても、1 回と同じ。1 回目で地図が動き、板も出るので、同じ所の 2 回目は、別の場所や板のボタンに当たる。
  addEventListener("pointerdown", (e) => {
    hand.stop();
    press = KonjakuTap.startPress(press, { isPrimary: e.isPrimary, isOnMap: map.contains(e.target), spot: spotOf(e) });
  }, true);
  // 指の押しでは、離したあとに、そのとき指の下に在る物へ click が届く。地図の印を押して板が上がると、同じ押しが板のボタンに当たる。
  //   地図が受け終えた押しの click は、どこにも渡さない。
  addEventListener("click", (e) => { if (KonjakuTap.isClickTaken(press, { isByKeyboard: !e.detail })) { e.preventDefault(); e.stopPropagation(); } }, true);
  map.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    if (!e.isPrimary) return;
    // メニューや文字盤を閉じるために地図を叩くことがある。そのときは場所を変えない。
    //   引くのは、いままでどおり効く。マウスには文字盤が無いので、検索欄は見ない。
    const isToClose = !!document.querySelector(".menu[open], .theme[open]")
      || (e.pointerType !== "mouse" && document.activeElement === q);
    press = KonjakuTap.touchMap(press, { id: e.pointerId, isToClose });
    map.setPointerCapture(e.pointerId);
    hand.press(e);
  });
  map.addEventListener("pointermove", (e) => hand.move(e));
  map.addEventListener("pointerup", (e) => {
    const isTap = hand.release(e), released = KonjakuTap.releaseMap(press, { id: e.pointerId, isTap });
    press = released.press;
    if (released.action === "none") return;
    showFinding(KonjakuFind.pressMap(finding));   // 検索の候補を、押した先の答えにかぶせたままにしない
    if (released.action === "close") q.blur(); else tap(e);
  });
  map.addEventListener("pointercancel", (e) => {
    const canceled = KonjakuTap.cancelTouch(press, e.pointerId);
    if (canceled === press) return;
    press = canceled; hand.stop();
  });
  addEventListener("resize", showView);

  // 重ねると名が出る。大事なことは、板と一覧が言う。ここは、同じ字をもう 1 度見せるだけ。
  mapHint = createMapHint(map, {
    isEnabled: () => !isNarrow, getView: () => [viewport.left, viewport.top, viewport.w, viewport.h, modeName(), era?.key].join(),
    getMarks: visibleMarks, getObstacles: () => [...markSpots(), ...boxes(floating)],
    describeMark: (mark) => (mark.kind === "ここ" ? null : selection.mode === "near" ? nearby.describeMark(mark) : { name: edgeText.textContent }),
    colorNameAt: ({ x, y }) => (isPainted && paintTarget() && !isCovered() ? paintedNameAt(...KonjakuPosition.toGround(viewport, [x, y])) : ""),
  });

  // 矢印キー。地図そのものを選んでいるときだけ（板のボタンや、地図の番号の上では動かさない）。
  //   押しているあいだは地図だけを動かし、離したら、引き終わりと同じ道を通る。調べるのは止まってから 1 回。
  let heldArrows = [];
  map.addEventListener("keydown", (e) => {
    const { held, step } = KonjakuTap.holdArrow(heldArrows, e.key, { isOnMap: e.target === map, isNarrow, hasModifier: e.ctrlKey || e.altKey || e.metaKey });
    if (!step) return;
    e.preventDefault();
    heldArrows = held; map.dataset.keys = "";
    position.hold(); hand.settle();
    camera.moveBy(step);
    showView();
  });
  const releaseArrow = (key) => {
    const { held, isEnd } = KonjakuTap.releaseArrow(heldArrows, key);
    heldArrows = held;
    if (isEnd) choosePlace("map");
  };
  addEventListener("keyup", (e) => releaseArrow(e.key));
  map.addEventListener("blur", () => { delete map.dataset.keys; for (const key of heldArrows) releaseArrow(key); });
  map.addEventListener("pointerdown", () => { delete map.dataset.keys; });

  // ---- 現在地 ----
  // 現在地は、開いてすぐには求めない。押したときに求める。
  $("here").addEventListener("click", () => {
    const next = KonjakuFind.askHere(), asked = next.state;
    if (!navigator.geolocation) { showFinding(KonjakuFind.failHere(next, asked, "hereUnavailable")); return; }
    showFinding(next);
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        if (!KonjakuFind.isWaitingFor(finding, asked)) return;
        showFinding(KonjakuFind.receiveHere(finding, asked));
        camera.moveTo({ lon: coords.longitude, lat: coords.latitude });
        choosePlace("here"); raise();
      },
      // 出ている答えは消さない。消すと画面が空になる。
      //   かわりに、いま出ているのがどこかを、その場で言い直す。
      //   前は「現在地を使えませんでした」とだけ出て、豊洲の答えが残っていた。
      //   断りだけ読むと、残っている答えが現在地のものに読める。
      () => showFinding(KonjakuFind.failHere(finding, asked)),
      { enableHighAccuracy: true, timeout: 10000 });
  });

  // ---- 住所検索 ----
  $("find").addEventListener("submit", async (e) => {
    e.preventDefault();
    const s = q.value.trim();
    if (!s) return;
    const next = KonjakuFind.askAddress(finding, s), asked = next.state;
    showFinding(next);
    const answer = await parts.searchAddress(s);
    // 字が入った合図（input）では見分けない。変換を確定した合図が、同じ字のまま、頼んだあとに届くことがある
    showFinding(KonjakuFind.receiveAddress(finding, asked, answer, q.value.trim()));
  });
  hits.addEventListener("click", (e) => {
    const b = e.target.closest("button[data-i]");
    if (!b) return;
    const row = finding.state.items?.[+b.dataset.i];
    if (!row) return;
    camera.moveTo(row.point);
    // 選んだ候補の字を、窓へ戻す。
    //   前は打った字のままだった（実測 2026-09-06・本番: 「静岡市」と打って
    //   「静岡市役所」を選んでも、窓は「静岡市」のまま。地図だけが市役所へ動いた）。
    //   窓の字といまの場所が食い違うと、もう一度 Enter を押したときに
    //   選んだはずの場所ではなく、8 件の一覧へ戻る。
    //   字はここで作らない。候補に出ていたものを、そのまま入れる。
    if (row.title) q.value = row.title;
    showFinding(KonjakuFind.chooseCandidate(finding)); q.blur(); choosePlace("search"); raise();
  });

  // ---- 計測 ----
  //   ⚠ **何を送るかは `measure.js` が決める。**⚠ ここは「いつ起きたか」だけ。
  //   座標も町名も送らない。
  parts.track("page_load", { page: "map" });

  // 地図を描く物。範囲が替わるたびに、この順で届く。見かたの物（layers）は、このあと。
  //   「近く」は mapHint より前。重ねた所の名は、動いたあとの印の所を読む。出典は、ここまでに出た物を見て決める（写真は、敷いたあとに自分で呼ぶ）。
  for (const listener of [(view) => basemap.render({ ...view, photoMode: isCovered() }), placeBorder, () => nearby.render(), () => mapHint.sync(), announceCredit]) position.onView(listener);

  if (selection.mode !== "map") applyMode(selection);
  switchHeight(heightMode);
  restate();
  if (heightMode !== "map") showLoading();
  answerNotice.onAnswer((found) => {
    mode = KonjakuModeBar.toModeStates(found.availability); photoHistory = found.photoHistory; reportToBar();
    if (found.landform && shown?.signal !== found.signal) nearby.moveTo(found.point, found.findBorder);   // 境目は、板と同じ 1 回を使う
    if (found.headline) nearby.load();   // 碑と散歩道は、最初の答えのあと
    showAnswer(found); syncPast();
  });
  position.onPlace((change) => (change.state === "moving" ? showMoving() : ask()));
  position.settleNow();
};

export { start };
globalThis.KonjakuTop = { start };   // globalThis から引いている側（計算と静的の検査）のための橋
