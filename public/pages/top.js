// 地図画面。

import * as KonjakuAnswerPoint from "../application/land/answer-point.js";
import * as KonjakuViewPlace from "../application/land/view-place.js";
import { chooseEra, choosePanelHeight, countLegendRows, describePanel, isMapCovered, isPastOpen, placeLegend, placeOpenButton, placeSaveButton, shouldShowAnswerRow, shouldShowBorder } from "../application/place/map-screen.js";
import { createMapState } from "../application/place/map-state.js";
import * as KonjakuModes from "../application/place/modes.js";
import * as KonjakuSelectPlace from "../application/place/select-place.js";
import * as KonjakuFind from "../application/place/find-place.js";
import * as KonjakuPosition from "../application/position.js";
import * as KonjakuSavePlace from "../application/saved/save-place.js";
import * as KonjakuGeo from "../domain/point/geo.js";
import * as KonjakuPlaceArg from "../application/place/url.js";
import * as KonjakuPoint from "../domain/point/point.js";
import * as KonjakuBasemap from "../map/basemap.js";
import * as KonjakuHand from "../map/hand.js";
import { defineMap } from "../map/konjaku-map.js";
import * as KonjakuMapLayout from "../map/map-layout.js";
import * as KonjakuNearLate from "../map/near-late.js";
import * as KonjakuPhoto from "../map/photo.js";
import * as KonjakuTap from "../map/tap.js";
import { connectHeader } from "./connect-header.js";
import { createAnswerCard } from "./top/answer-card.js";
import { createLandColors } from "./top/land-colors.js";
import { createPastPhotos } from "./top/past-photos.js";
import { watchTheme } from "./watch-page.js";
import * as KonjakuAnswer from "../text/answer.js";
import * as KonjakuEraNames from "../text/era-names.js";
import * as KonjakuFindNotes from "../text/find-notes.js";
import * as KonjakuHeadline from "../text/headline.js";
import * as KonjakuLandNames from "../text/land-names.js";
import { describeSavedLine } from "../text/saved-line.js";
import * as KonjakuWords from "../text/words.js";
import { createButton } from "../components/button/button.js";
import { defineModeBar } from "../components/mode-bar/mode-bar.js";
import { defineNotice } from "../components/notice/notice.js";
import { defineSearchBox } from "../components/search-box/search-box.js";
import { createMapHint } from "../components/map-hint/map-hint.js";

// 部品（答える関数）は、入口が作って渡す
const start = (parts) => {
  const { drawSavedCount } = connectHeader(document.querySelector("konjaku-header"), { savedPlaces: parts.savedPlaces, writeTheme: parts.writeTheme });
  "use strict";

  const $ = (id) => document.getElementById(id);
  const map = $("map"), q = $("q"), searchBox = $("searchBox"), card = $("card");
  // 断りの行。名乗りの行には、名乗りしか書かない。
  //   名乗りは送る・保存と同じ行なので器が狭く（320px で 122px）、断りは必ず切れる。
  //   実測（2026-09-02）: 通信の断りは 28 字、現在地の断りは 33 字。
  //   前は同じ行に書いていて、3 幅とも切れていた。
  const kickNote = $("kickNote");
  const kickText = $("kickText"), legendEl = $("legend");
  const saveBtn = $("save"), did = $("did");
  const app = $("app"), tallBtn = $("tall"), pin = $("pin");
  const corner = $("corner"), sayEl = $("say"), voice = $("voice");
  const answerCard = createAnswerCard(card, { takeShareUrl: () => { parts.track("shared"); return shareUrl(); }, announce: (text) => announce(text) });   // 共有は、押したことだけ数える。どこを共有したかは送らない

  const TILE = KonjakuBasemap.TILE;
  const Z = KonjakuBasemap.ZOOM;

  // ⚠ **タイル座標 ↔ 経緯度**。⚠ `verify.js` の `tileOf` は整数タイルしか返さないので、
  //   ⚠ **小数で持つ**（⚠ 地図を滑らかに動かすため）。⚠ 判定を頼むときは `verify.js` へ渡す。
  const lon2px = (lon) => KonjakuGeo.x(lon, Z) * TILE;
  const lat2px = (lat) => KonjakuGeo.y(lat, Z) * TILE;
  const { isSamePoint } = KonjakuPoint;

  // ⚠ **URL に場所が入っていれば、⚠ そこから始める**（URL を読む部品が読む）。
  //   ⚠ **無ければ豊洲。**⚠ **位置情報は、⚠ 押されるまで求めない。**
  const modeNames = ["map", "land", "meiji", "photo", "near"];   // タブの覚えの名
  const { place: linked, view: linkedView, isShared } = KonjakuPlaceArg.readMapQuery(new URLSearchParams(location.search)), linkedSelection = KonjakuModes.selectByView(linkedView);

  // 保存の一覧から開いた場所か。URL に印は足さず、直前のページで見分ける。
  //   同じ URL をほかの所から開いた人には、リンクで開いたと名乗る。
  const wasOnList = () => {
    try { const u = new URL(document.referrer); return u.origin === location.origin && /^\/saved(\.html)?$/.test(u.pathname); }
    catch { return false; }
  };
  // どこから始めるかは、場所を選ぶ手順（KonjakuSelectPlace）が決める。ここは、画面から読んで渡すだけ。
  //   覚えは、どこにも送らない。場所と見かたは URL にも書くので、そのあとの読み込みで、配信元へ届く。
  let remembered = parts.readPlaceMemory(), navigationType;
  try { navigationType = performance.getEntriesByType("navigation")[0]?.type; } catch { remembered = null; }
  const initial = KonjakuSelectPlace.startPlace({ remembered, linked, isShared, linkedMode: KonjakuModes.toModeName(linkedSelection), linkedEraKey: linkedSelection.eraKey, navigationType, modeNames, wasOnList: wasOnList() });
  // 狭い幅の、板の高さと見かた（下の「狭い幅の板」）。
  let heightMode = initial.isAnswerOpen ? "hint" : "map";
  // 見かた。選んだ物と、いま出している物。替えるのは、ここだけ。描き直すのは、下の drawMode
  const mapState = createMapState({ selection: KonjakuModes.selectEra(KonjakuModes.selectByModeName(KonjakuModes.START_SELECTION, initial.mode), initial.eraKey),
    layers: { leave: (name) => layers.leave(name), enter: (name) => layers.enter(name) }, changed: (change) => drawMode(change) });
  const seenMode = mapState.current, modeName = () => seenMode().name;
  // 地図。下地、空中写真、「ここ」の点と札を描き、引く・押す・矢印キーを受ける。真ん中の正本は、この部品。
  defineMap({ createHand: KonjakuHand.createHand }); defineModeBar(); defineNotice(); did.hidden = false;   // 空の 1 行も、隠さずに残す。隠すと、入れた字を読み上げないことがある
  const mapEl = map.querySelector("konjaku-map"), readCenter = () => mapEl.getCenter();
  mapEl.moveTo(initial.place.point);

  // 選んだ場所 { point, origin }。origin（どこから来たか）の正本は、ここ 1 つ。字は KonjakuAnswer.WHERE、計測に送る入口は toEntryPoint が決める。
  //   点は、地図を動かしたあとに readCenter で作る。URL や検索の点をそのまま入れると、地図の点とごくわずかに違い、「印の在る所の答え」と見分けられない。
  const placeAt = (origin) => KonjakuSelectPlace.selectPlace(readCenter(), origin);
  let place = placeAt(initial.place.origin);
  const position = KonjakuPosition.createPosition({ readPoint: readCenter });   // 場所が変わったことを知らせる口
  const answerNotice = KonjakuAnswerPoint.createAnswerNotice({ onPlace: position.onPlace, answerPoint: parts.answerPoint, answerBorder: parts.answerBorder });   // 場所が決まると調べ、答えを知らせる口
  let askedOrigin = place.origin;   // いま調べている場所の origin。place は、まだ調べ始めていない場所のことが在る
  const namePin = () => pin.setAttribute("aria-label", KonjakuAnswer.WHERE[place.origin]);

  let hasMemory = initial.isFromMemory;   // 覚えを読んだか、1 度でも書いたか
  function memorize() {
    const selected = mapState.selected(), view = KonjakuModes.toModeView(selected), current = placeAt(place.origin);
    const text = KonjakuSelectPlace.describeMemory({ place: current, mode: KonjakuModes.toModeName(selected), view, isAnswerOpen: heightMode !== "map", hasMemory });
    if (text === null) return;
    hasMemory = true;
    parts.writePlaceMemory(text);
    // URL にも書く。履歴は増やさない。共有したリンクの印は、その場所を出しているあいだだけ残す
    const query = KonjakuPlaceArg.writeMapQuery({ point: current.point, view, isShare: current.origin === "link" });
    if (query !== location.search) try { history.replaceState(history.state, "", location.pathname + query + location.hash); } catch { /* 続けて何度も書くと、断るブラウザが在る。画面は止めない */ }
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
  // 地図の部品が描く物と、ここで足す物の上下の順は、画面の CSS の段が決める。
  //   判定している点は、縦の真ん中ではなく「答えの板の 24px 上」（layoutAim）
  const base = KonjakuBasemap.createBase(parts.basemap);
  watchTheme(() => mapEl.recolor());
  const heightLayer = document.createElement("div");   // 土地の高さの色（「近く」だけ）
  heightLayer.dataset.layer = "height";
  map.appendChild(heightLayer);
  const me = mapEl.querySelector(".me"), meLabel = mapEl.querySelector(".me-label");
  let baseShown = { credit: null, hasLabels: false };   // いま出ている下地の出典と、字を別に出しているか
  const pastPhotos = createPastPhotos(card, { map: mapEl, photoImages: parts.photoImages, isOpen: () => seenMode().hasEras, isMeiji: () => seenMode().paint === "meiji", readTextSize: () => readScreen().textSize,
    onPress: (pressed) => pressEra(pressed), onChange: () => announceCredit(), announce: (text) => announce(text) });
  // 境目の印。「近く」の境目の 1 行を、地図の上でも示す。
  //   ⚠ **`.me` と同じ段に置く。**⚠ **位置は経緯度から出す**（⚠ `.me` は `left:50%` の画面固定）。
  //   描くのは「近く」と同じ部品（near-late.js の 輪を読む）。ここは、地図と同じ大きさの器。
  //   ⚠ **字を持たない。**⚠ **方角も距離も区分名も、⚠ `#edge` が字で全部言っている**
  //     （⚠ ここに字を足すと、⚠ 同じことを 2 か所で言う）。⚠ **だから `aria-hidden`。**
  //   押すと、その 1 行を見せる（印を選ぶ）。ここは「行き先」ではない。
  const edgeMark = document.createElement("div");
  edgeMark.className = "edge-mark";
  edgeMark.setAttribute("aria-hidden", "true");
  map.appendChild(edgeMark);
  let ringMark = null;            // 輪を描く部品。読めるまでと、読めなかったときは、字の 1 行だけ

  const landColors = createLandColors(app, { map: mapEl, readLandforms: parts.readLandforms, readLandCovers: parts.readLandCovers, readMode: () => seenMode(), readHere: () => placeText().here,
    readLimit: () => countLegendRows(readScreen(), { isPastOpen: isPastOpen(panelNow()) }), isUnreadSaid: () => !(isNarrow && heightMode === "map") && placeText().isHeadUnread,
    placeLegend: () => seatSave(), onLandCovers: () => showNearestWater() });

  // 地図の見え始める所。検索欄を隠しているあいだは、名乗りの帯の下。
  const topEdge = () => {
    const searchBar = $("bar");
    return (getComputedStyle(searchBar).visibility === "visible" ? searchBar : document.querySelector(".brand")).getBoundingClientRect().bottom;
  };
  let press = KonjakuTap.NO_PRESS;   // 指やマウスの、いまの押し
  const spotOf = (e) => ({ x: e.clientX, y: e.clientY, t: e.timeStamp });
  let lastSpot = null;   // 画面のどこかを、最後に押した所
  let mapHint = null;   // 印や色の名（下の「動かす」で作る）
  const boxOf = (el) => el.getBoundingClientRect();
  // 「ここ」の印を置く高さと、検索欄に隠れる高さ。#map の中での y。板の裏へ入らないよう、地図の描画も同じだけずらす
  let layout = { aimY: 0, coveredTop: 0 };
  function layoutAim() {
    seatSave();
    // 地図の上に浮く物（1 行・色の意味・出典）にも、印を隠させない
    const next = KonjakuMapLayout.layoutMap({
      isNarrow, map: boxOf(map), floating: (isNarrow ? [card, sayEl, did, legendEl, $("heightKey"), corner.querySelector(".attrib")] : [card]).map(boxOf),
      searchBottom: topEdge(), dot: boxOf(me), label: boxOf(meLabel), pinHeight: pin.offsetHeight,
    });
    layout = next;
    app.style.setProperty("--aim-y", `${layout.aimY}px`);
    pastPhotos.dropOld(); mapEl.setAim(layout);   // 印の高さ。下の placeSave が、置いたあとの印を測る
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
  // 地図の上では丸、狭い幅の答えの右では四角。ほかは、ボタンのはじめの形
  const shapeButton = (el, placeName) => {
    el.classList.toggle("button--round", placeName === "map");
    el.classList.toggle("button--square", placeName === "panel" && isNarrow);
  };
  function seatSave() {
    const savePlaceName = placeSaveButton(readScreen(), panelNow()), openPlaceName = placeOpenButton(readScreen(), panelNow());
    shapeButton(saveBtn, savePlaceName); shapeButton(tallBtn, openPlaceName);
    seat(saveBtn, { map: stacked, panel: actRow, actions: acts }[savePlaceName], { map: () => card.before(saveBtn), panel: () => acts.before(saveBtn), actions: () => acts.append(saveBtn) }[savePlaceName]);
    const openHome = { map: stacked, panel: actRow, answer: head }[openPlaceName];
    seat(tallBtn, openHome, () => openHome.append(tallBtn));
    // 答えの行に重ねているときは、答えの字を名前に借りる。外では、中の字が名前
    openPlaceName === "answer" ? tallBtn.setAttribute("aria-labelledby", "gloss") : tallBtn.removeAttribute("aria-labelledby");
    const legendHome = placeLegend(panelNow());
    seat(legendEl, { map: corner, panel: card, past: actRow.parentNode }[legendHome], { map: () => corner.append(legendEl), panel: () => edgeEl.after(legendEl), past: () => actRow.after(legendEl) }[legendHome]);
    app.toggleAttribute("data-open-in-panel", openPlaceName === "panel");
    app.toggleAttribute("data-bar-only", isBarOnly());
    answerCard.shortenShare(isPastOpen(panelNow()));   // 3 つ並べる「昔」の板
  }
  // 段に答えの行を出さないのは、狭い幅の「昔」で、板を閉じているあいだだけ
  const isBarOnly = () => !shouldShowAnswerRow({ isNarrow, mode: modeName(), height: heightMode, here: shown ? placeText().here : null, isPainted: landColors.isPainted(), paintedNames: landColors.names() });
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
  // 地図に重ねる物を描き直す。描く物の並びは、終わりの「地図を描く物」と、見かたの物（layers）。まだ地図が映っていなければ、何もしない
  const showView = (range = mapEl.getRange()) => { if (range) { viewport = range; position.showView(range); } };

  // ⚠ **境目の印を置き直す**（2026-10-10）。
  //
  // ⚠ **描くのはここ 1 か所。**
  //   同じ canvas に 2 人が書くと、どちらが最後か決まらない。
  //   ⚠ **だから canvas ではなく DOM。**⚠ **範囲の知らせは指を動かすたび届くので、⚠ 印は地物に貼りつく。**
  //
  // ⚠ **出す条件は 1 つ**: ⚠ **`#edge` が出ていて、⚠ 写真を出していないとき。**
  //   ⚠ **`#edge` の出す／出さないは `drawPlace` が決める。**⚠ **印はそれに従うだけ**（正本を 2 つ持たない）。
  //   ⚠ **写真の上には出さない。**⚠ **その年代にこの境目があった、と読める**。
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
    const laid = pastPhotos.arrival(), photoOnly = KonjakuPhoto.isAllShown(laid);
    const isHeightShown = !!heightLayer.firstChild?.checkVisibility(), hasPhotoLabels = !!pastPhotos.shown() && baseShown.hasLabels, creditSource = photoOnly && !hasPhotoLabels ? null : baseShown.credit;
    const announcements = [[document.getElementById("attribText"), `${hasPhotoLabels ? `${KonjakuWords.photoLabelNote}　` : ""}出典 国土地理院${creditSource?.isProcessed || isHeightShown ? "（加工）" : ""}`],
      [document.getElementById("attribWhat"), [creditSource?.sentence, laid.total ? "国土地理院の空中写真" : ""].filter(Boolean).join("。")]];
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

  mapEl.addEventListener("base-change", ({ detail }) => { baseShown = detail; announceCredit(); });
  let shown = null;   // 板に出ている答え
  let mode = null, photoHistory = null;   // photoHistory は、年代ごとの答え。まだ届いていなければ null
  // 明治期の色を塗り終えて、いちばん近い昔の水面が分かった。見つけたら、場所が替わるまでそのまま
  function showNearestWater() {
    const nearestWater = shown && landColors.findWater(shown);
    if (!nearestWater) return;
    shown = { ...shown, nearestWater };
    toldAt.set(shown.signal, { ...toldAt.get(shown.signal), place: false });   // 見出しが替わるので、もう 1 度読む
    drawPlace();
    answerNotice.put(shown.signal, { nearestWater });
  }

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
    if (h === "more" && landColors.isListOpen()) landColors.closeList(tallBtn);   // 説明を上げると、一覧の入る高さが残らない。開いた口も消えるので、つまみへ戻す
    heightMode = h;
    app.dataset.tall = h; drawSave();
    tallBtn.setAttribute("aria-expanded", String(h === "more"));
    card.scrollTop = card.parentNode.scrollTop = 0;
    if (seenMode().hasEras) landColors.drawLegend();   // 板の中では、色の意味を全部出す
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
    if (!asked || asked === shown?.point || !isSamePoint(asked, readCenter())) position.discard();
    shown = null;
    if (!seenMode().showsPhoto) setEra(null);
    if (!seenMode().hasEras) pastPhotos.clearBar();
    drawPlace();
  }
  // 説明を下ろす。答えの段は残る。押したものが消えるので、行き先を失わせない。
  function close() {
    const guardSpots = seenMode().hasEras ? watchSpots() : () => {};
    switchHeight("hint"); tallBtn.focus({ preventScroll: true }); guardSpots();
  }
  tallBtn.addEventListener("click", () => {
    if (!seenMode().hasEras) { switchHeight(heightMode === "more" ? "hint" : "more"); return; }
    if (heightMode === "more") { close(); return; }
    const guardSpots = watchSpots();
    raise(); switchHeight("more"); tallBtn.focus({ preventScroll: true }); guardSpots();
  });
  $("close").addEventListener("click", close);
  pin.addEventListener("click", raise);
  // Esc は説明を下ろす。ほかに閉じるものが開いているときは、そちらに譲る。
  addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || e.defaultPrevented || !isNarrow || heightMode !== "more" || finding.state.kind === "choosing"
      || document.querySelector(".menu[open], .theme[open]") || e.target === q) return;
    close();
  });

  // 見かたで替わる、地図に重ねる物。土地の高さは「近く」が印と一緒に描く
  const layers = KonjakuPosition.createLayerSwitch(position.onView, {
    map: [], land: [{ draw: () => landColors.lay("land"), hide: landColors.hide }], meiji: [{ draw: () => landColors.lay("meiji"), hide: landColors.hide }], photo: [{ draw: pastPhotos.lay, hide: pastPhotos.hide }], near: [],
  });

  function drawMode({ before, missing, lost }) {
    const { name: m, mode: key, hasEras, showsPhoto, hasNearMarks } = seenMode();
    // 保存した直後の 1 行は、役目を終えている。残すと、小さい画面で答えの段を押し下げる。元に戻す口と、できなかった知らせは残す
    if (m !== before.name && drawnNotice.kind === "saved") { savePlace.dropSaved(); drawNotice({ kind: "quiet" }); }
    const guardSpots = watchSpots();
    app.dataset.mode = key; hasEras ? app.dataset.submode = m : delete app.dataset.submode; seatSave();
    bar.select(key);
    guidance = ""; absentMessage = lost ? absentTexts[lost] : ""; restate();
    drawBar();
    card.scrollTop = card.parentNode.scrollTop = 0;
    if (landColors.isListOpen()) landColors.closeList();   // 一覧は、前の見かたの色の話
    if (!showsPhoto) syncPhoto();
    const height = choosePanelHeight({ isNarrow, from: before.name, mode: m, height: heightMode });
    if (heightMode === "more" && height !== "more") switchHeight(height);
    landColors.clear();
    nearby.show(hasNearMarks); showWaterLayer();
    drawPlace({ isSilent: hasPhotoAnswer() && !!findEraKey() }); landColors.drawLegend(); syncPhoto(); reportToBar();
    if (heightMode === "map" && height !== "map") raise();
    memorize(); layoutAim(); showView();
    if (missing ?? lost) sayAbsent(missing ?? lost);
    guardSpots();
  }
  // 下地に色を重ねるか、色を抜くと、川や海の青が沈む。そのあいだだけ、水の所をすぐ上に出し直す
  const showWaterLayer = () => mapEl.setWater(seenMode().paint === "land" || !!heightLayer.firstChild?.checkVisibility());
  // 「写真」を選んでいるあいだ、出す年代を決める。
  //   場所を替えても、選んだ年代のまま。その年代が残っていない所では、いちばん古いもの。
  //   まだ分からないうちは、前の帯と年代を出したままにする（消して、また出さない）。
  const hasPhotoAnswer = () => seenMode().showsPhoto && !!mode?.photo.state && mode.photo.state !== "pending";
  const shownEraKey = () => pastPhotos.shown()?.key ?? null, isCovered = () => isMapCovered(shownEraKey());
  const findEraKey = () => chooseEra({ mode: modeName(), photoState: mode?.photo.state ?? null, photoHistory, selectedKey: mapState.selected().eraKey, shownKey: shownEraKey() });
  function syncPhoto() {
    const eraKey = findEraKey();
    if (eraKey !== shownEraKey()) setEra(eraKey && KonjakuEraNames.findEraToShow(photoHistory, eraKey));
    if (eraKey && hasPhotoAnswer()) { pastPhotos.fitBar(); speakEra(); }
  }
  // 無いことを言う字。見かたごとに、本文と同じ字を使う。
  const absentTexts = { past: KonjakuAnswer.MAP.noPast, land: KonjakuAnswer.MAP.noLandClass, meiji: KonjakuAnswer.meijiNone("absent", KonjakuAnswer.SOURCE.meiji), photo: KonjakuWords.photo({ remaining: 0, failedCount: 0 }).heading, near: KonjakuAnswer.MAP.nothingNearby };
  const sayAbsent = (m) => { absentMessage = absentTexts[m]; restate(); announce(absentMessage); };
  const bar = $("modes");
  bar.addEventListener("press", ({ detail: { key, isGone } }) => { isGone ? sayAbsent(key) : mapState.press(key); });
  bar.addEventListener("lose", ({ detail: { key } }) => { mapState.lose(key); });

  // 場所を動かしてから次の答えが出るまで、「近く」の持っている状態は前の場所のもの。帯には渡さない。
  const modeStates = () => ({ ...mode, near: isPending ? { state: "pending" } : nearby.state() });
  const reportToBar = () => bar.setStates(KonjakuModes.toSeatStates(modeStates()));
  // 下の帯の「近く」。部品は最初の答えのあとに near-late.js が読み、読む・描く・字は near-mode.js から先が持つ。ここは、場所と、段の字をつなぐだけ。
  const nearby = KonjakuNearLate.create({
    map: $("nearby"), listView: $("nearList"), label: $("nearNote"), markLegend: legendEl,
    heightLayer, heightDescription: $("heightKey"), loadElevation: parts.loadElevation, onHeightChange: () => { showWaterLayer(); announceCredit(); },
    viewportEl: () => ({ point: readCenter(), range: { ...viewport, z: Z } }),
    copyTo: (point) => [lon2px(point.lon) - viewport.left, lat2px(point.lat) - viewport.top],
    isVisible: () => { const m = map.getBoundingClientRect(); return !isNarrow ? { top: 0, bottom: m.height } : { top: topEdge() - m.top, bottom: card.getBoundingClientRect().top - m.top }; },
    select: (s) => { choosePlace("map", s, { isSliding: true }); raise(); },
    selected: (mark) => selectMark(mark),
    avoid: markSpots,
    onNamesShown: (landmark) => mapEl.setMarkNames(landmark.map((s) => ({ sentence: s.name, x: lon2px(s.lon), y: lat2px(s.lat) }))),
    loadReadMonuments: parts.loadReadMonuments, loadReadWalks: parts.loadReadWalks,
    changed: () => { reportToBar(); if (mapState.selected().mode === "near") mapState.receive(modeStates()); if (seenMode().hasNearMarks) { drawPlace(); nearby.redraw(); } },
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
    if (next.state !== before.state) {
      searchBox.render(KonjakuFindNotes.describeSearch(next.state));
      const voiceOnly = KonjakuFindNotes.describeSearchVoice(next.state); if (voiceOnly) announce(voiceOnly);
    }
    if (note !== KonjakuFind.selectNote(before)) writeNote({ isNews: note !== before.notice && note?.kind !== "landUnread" });   // 前からの断りに戻っただけなら、もう読み上げない。地形を読めない断りは、見出しと一緒に読む
  }
  // 読み上げは、この 1 行だけ。板ごと読ませると、高さや見かたを替えるたびに全部読まれる。
  const announce = (text) => { voice.textContent = text; };
  const stacked = $("bottom");
  const mapLabel = mapEl.getAttribute("aria-label");
  const fitToWidth = () => {
    const before = isNarrow;
    ({ isNarrow } = describePanel(readScreen()));
    // 矢印キーで動かすのは、広い幅だけ。読み上げの名も、そのときだけ言う
    isNarrow ? mapEl.removeAttribute("tabindex") : mapEl.tabIndex = 0;
    mapEl.setAttribute("aria-label", isNarrow ? mapLabel : `${mapLabel}。${KonjakuAnswer.MAP.arrowKeys}`);
    // 狭い幅では、色の意味は地図の左下、保存とそのあとの 1 行は地図の上。
    //   どちらも説明の外に在るので、説明が伸びても動かない（板の中に在ったときは、下へ押し出された）。
    if (isNarrow === (did.parentNode === actRow)) isNarrow ? corner.before(did) : actRow.prepend(did);
    seatSave();
    // 見かたのボタンは、狭い幅では下の帯、広い幅では板の頭。Tab の順も、見える順にそろえる
    if (isNarrow !== (bar === stacked.lastElementChild)) isNarrow ? stacked.append(bar) : stacked.prepend(bar);
    if (before === isNarrow) return;
    if (isNarrow) switchHeight("map");
    mapState.go();
  };
  fitToWidth();
  // ⚠ **凡例に出す数も幅で変わるので、⚠ 一緒に引き直す**（⚠ 回したときに数が古いまま残らない）。
  addEventListener("resize", () => { fitToWidth(); landColors.drawLegend(); pastPhotos.fitBar(); layoutAim(); showView(); });
  new ResizeObserver(() => { layoutAim(); showView(); }).observe($("bottom"));
  new ResizeObserver(() => { placeSave(); placeSheet(); }).observe($("attribText"));   // 出典が 2 行になっても、積み上げの高さは変わらない
  // 検索欄は、焦点が在るあいだは隠れない（top.css）。出入りで見える所が変わる。
  for (const eventType of ["focusin", "focusout"]) $("bar").addEventListener(eventType, () => requestAnimationFrame(() => { layoutAim(); showView(); }));

  // ---- 足元を調べる ----
  // 板に出ている答え。届いた知らせに、名乗り（origin）を足した物。まだ「調べています」なら null
  //   共有・深掘りへ渡す場所も、ここの点。地図の真ん中を直に渡さない。動かしてから次の答えが出るまでは、別の場所になる
  // 保存する場所。いつも、印の在る所（地図の真ん中）。前の場所の答えがまだ出ていても、そちらは残さない
  const savePoint = readCenter;
  // 選んだ場所で、どの見かた（地図・成り立ち・明治期・写真）が在るか。
  //   資料ごとに、返ったものから入れる。地形を読めなくても、ほかの見かたは決まる。
  function ask() {
    mode = KonjakuModes.toModeStates(); photoHistory = null;
    absentMessage = ""; mapState.startPlace(); bar.reset();
    askedOrigin = place.origin; namePin();
    if (!shown) introduce();   // 前の答えが出ているあいだは、名乗りも前のまま
    showFinding(KonjakuFind.startPlaceAnswer(finding)); restate();   // 場所が変わったら、前の断りは残さない
  }

  // ---- 答えの板 ----
  // 板に出す字。出す物は、答えと見かただけで決まる。まだのうちは、前から出ている写真の年代を言わない
  const viewNow = (eraKey = shown && shownEraKey()) => KonjakuViewPlace.viewPlace({
    answer: shown, origin: shown?.origin ?? askedOrigin, mode: modeName(), eraKey, availability: { photo: shown && mode.photo.state },
    nearbyLead: !seenMode().hasNearMarks || nearby.answer() === null ? null : { text: nearby.answer(), isLoading: nearby.isLoading() },
    isPastGone: absentMessage === absentTexts.past,
  });
  const placeText = () => KonjakuHeadline.toPlaceText(viewNow());
  const introduce = () => { kickText.textContent = placeText().origin; };
  // 場所（signal）ごとの、もう読み上げた物
  const toldAt = new WeakMap();

  const speak = ({ retry, ...now }) => {
    const isShown = KonjakuFind.selectNote(finding)?.kind === "landUnread";   // 現在地を待つあいだなど、見えていない断りは読まない
    const said = KonjakuHeadline.selectVoice(toldAt.get(shown?.signal) ?? {}, { ...now, retry: isShown ? retry : "" });
    if (shown) toldAt.set(shown.signal, said.told);
    if (said.text) announce(said.text);
  };
  const speakEra = () => speak({ voiceKey: "era", voice: KonjakuAnswer.photoNow(pastPhotos.shown()), retry: placeText().retry });

  // 板を、いまの答えから丸ごと描く。前に何が出ていたかは見ない
  //   isSilent は、すぐあとに写真の年代を読むとき。同じ欄に続けて書くと、先の字が聞こえない
  function drawPlace({ eraKey, isSilent = false } = {}) {
    const view = viewNow(eraKey), text = KonjakuHeadline.toPlaceText(view);
    introduce();
    answerCard.render(text, view);
    if (shown && !isSilent) speak({ voiceKey: view.voiceKey, voice: text.voice, retry: text.retry, isHeadless: seenMode().showsPhoto });
  }

  // 答えが 1 つ届くたびに呼ばれる。地形が届くまでは、前の答えを丸ごと残す
  function showAnswer(found) {
    if (!found.landform) return;
    const before = shown?.signal === found.signal ? shown : null, isNewPlace = !before, prevRetry = before ? placeText().retry : "";
    const newWater = found.landCover !== before?.landCover ? landColors.findWater(found) : null;
    shown = { ...found, nearestWater: found.nearestWater ?? newWater, origin: askedOrigin };
    if (isNewPlace) {
      edgeEl.removeAttribute("aria-current");
      if (!seenMode().showsPhoto) setEra(null);
      if (!seenMode().hasEras) pastPhotos.clearBar();   // 前の場所の写真を残さない（「写真」では、同じ年代のまま動かす）
      drawSave();
      isPending = !isSamePoint(found.point, readCenter());   // 待つ間に、また動かしていることがある
    }
    if (found.photoHistory && !before?.photoHistory) { drawBar(); syncPhoto(); } else if (isNewPlace || newWater || found.landCover !== before.landCover) drawBar();
    if (placeText().retry && !prevRetry) showFinding(KonjakuFind.failLand(KonjakuFind.startPlaceAnswer(finding)));   // 読み上げるのは、見出しと一緒に drawPlace
    drawPlace();
    if (isNewPlace) mapHint?.sync({ isNewPlace: true });   // 重ねて出ている名も、新しい場所の答えにする
    if (isNewPlace || (seenMode().paint === "meiji" && found.landCover !== before.landCover)) landColors.drawLegend();   // どれが「ここ」か
    if (isNewPlace || found.border !== before.border) placeBorder(viewport);
    if (found.border?.value && !before?.border?.value && !ringMark) nearby.loadRingMark(edgeMark).then((v) => { ringMark = v; placeBorder(viewport); }, () => {});
    // 足元の判定が出た。その場所は送らない。出どころだけ送る
    if (isNewPlace && found.landform.value) parts.track("map_opened", { entry: KonjakuSelectPlace.toEntryPoint(place.origin) });
    if (newWater) answerNotice.put(found.signal, { nearestWater: newWater });
  }

  // 昔の帯を並べ直す。写真の返事がまだなら、前の帯を出しておく
  function drawBar() {
    if (!photoHistory && seenMode().hasEras && pastPhotos.hasChoices()) return;
    pastPhotos.renderBar({ photoHistory, hasMeiji: mode?.meiji.state !== "absent" || modeName() === "meiji" });
  }
  function pressEra({ key, era }) {
    const chosen = mapState.selected(), next = KonjakuModes.selectSubmode(era ? KonjakuModes.selectEra(chosen, key) : chosen, "past", era ? "photo" : "meiji");
    if (!era && modeName() === "meiji") { mapState.select(next); memorize(); return; }
    if (!era || !seenMode().showsPhoto) { mapState.go(next); pastPhotos.focus(key); return; }
    mapState.select(next); memorize(); absentMessage = "";
    setEra(era);
    guidance = ""; restate(); pastPhotos.fitBar(); speakEra();
  }
  // 年代を切り替える。写真を出しているあいだは、土地の色も、色の意味も出さない
  function setEra(era) {
    pastPhotos.select(era);
    legendEl.hidden = isCovered();
    if (!era) landColors.drawLegend(); else drawPlace({ eraKey: era.key, isSilent: true });
    pastPhotos.refresh();   // 前の断りを残したまま、板の高さを測らない
    showView();
  }

  // ---- この場所を共有 ----
  //
  // 送るのは、場所と、いま出している見かた・写真の年代だけ。名前は送らない。
  function shareUrl() {
    const seen = KonjakuModes.selectByModeName(mapState.selected(), modeName());
    const q = KonjakuPlaceArg.writeMapQuery({ point: shown.point, view: KonjakuModes.toModeView(shownEraKey() ? KonjakuModes.selectEra(seen, shownEraKey()) : seen), isShare: true });
    if (!q) return null;
    // 共有から来たと分かる印を付ける。
    //   アプリの中のブラウザは来た所を送らないことが多く、印が無いと「どこからでもない」に数えられる。
    return location.origin + location.pathname + q;
  }

  // ---- 保存 ----
  //
  // 散歩を中断せずに興味を残し、家に帰ってから続きを見る。
  //   ここが持つのは置き方だけ。控えは、入口から渡される。置き場は端末の中だけで、どこにも送らない。別の端末では見られない。

  // 控えに残す、土地の区分と明治期の区分。言えないときは、何も付けない。
  //   明治期は、面の区分と言い切れたときだけ。線の物、読めなかった、まだ来ていないは、残さない
  const toSavedLand = ({ landform, landCover }) => {
    const { value } = KonjakuLandNames.toLandformView(landform), past = landCover && KonjakuLandNames.toLandCoverView(landCover);
    return { ...(value && { value, gloss: KonjakuWords.groundGloss(value) }), ...(past?.kind === "area" && past.value && { meiji: past.value }) };
  };
  const savePlace = KonjakuSavePlace.createSavePlace({
    savedPlaces: parts.savedPlaces, findPlaceName: parts.findPlaceName, toSavedName: KonjakuWords.joinPlaceName, toSavedLand,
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
  parts.savedPlaces.watch(syncSaved);
  addEventListener("pageshow", (e) => { if (e.persisted) syncSaved(); });

  const saveButton = createButton(saveBtn, { onPress: () => savePlace.toggle({ point: savePoint(), land: shown }), markElement: $("saveMark") });

  // いまの地点が保存されているか。ボタンの見た目はここだけで決める。
  function drawSave() {
    drawSavedCount();   // 上の帯の件数
    const { isSaved, notice } = savePlace.update(savePoint());
    if (notice.kind !== drawnNotice.kind) drawNotice(notice);   // 前の場所の 1 行と、控えと食い違った 1 行を消す
    // 狭い幅では、場所を選んだらいつも出す。区分が無い所も、読めない所も、答えを待つあいだも、場所は残せる
    //   開いたままの地図（場所をまだ選んでいない）には出さない。広い幅は、区分が出てから
    const isShown = isNarrow ? heightMode !== "map" || place.origin !== "default" : !!shown?.landform.value;
    saveButton.update({ isShown });
    if (!isShown) return;
    placeSave();
    saveButton.update({ isPressed: isSaved, mark: isSaved ? "★" : "☆" });
  }

  // 押した直後の 1 行。何が起きたかと、次にできることを 1 つだけ言う。
  //   場所を変えるか、次に押すまで出しておく（時間では消さない。読み終わる前に消える人がいる）。
  let drawnNotice = { kind: "quiet" };
  function drawNotice(notice) {
    drawnNotice = notice;
    did.setStatus(null);   // 同じ失敗が続いても、出し直して読み上げる
    did.setStatus(describeSavedLine(notice));
    did.hidden = false;
  }
  did.addEventListener("press", savePlace.restore);
  did.addEventListener("focuslost", () => saveBtn.focus({ preventScroll: true }));   // 押したところごと消えるので、行き先を失わせない

  layoutAim();   // 最初の 1 回。ResizeObserver は非同期で来るので、ここで先に測る

  // ---- 動かす ----
  // 場所を選ぶ。押す・引く・矢印キー・現在地・検索・番号の、どれもここを通る。
  //   point は行き先。無ければ、いまの真ん中（引いたあと）。「動きを減らす」設定なら、すべらせずに移す
  function choosePlace(origin, point = null, { isSliding = false } = {}) {
    if (point) mapEl.moveTo(point, { isSliding: isSliding && !matchMedia("(prefers-reduced-motion: reduce)").matches });
    place = placeAt(origin);
    showFinding(KonjakuFind.choosePlace(finding));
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
    const isNearMode = seenMode().hasNearMarks, row = isNearMode ? nearby.selectRow(mark.id) : edgeEl;
    if (!isNearMode) edgeEl.setAttribute("aria-current", "true");
    announce(row.innerText);
    // 送るのは板。背の低い広い画面だけは、見かたのボタンごと送る。広い幅は、下に留めた 3 つのボタンの上までが見える所
    //   どちらかは CSS の画面の条件で決まる。そこの rem は、ページの字の大きさと違うことが在るので、計算せずに画面に聞く
    const scroller = getComputedStyle(card).overflowY === "visible" ? stacked : card, { top: top, bottom } = scroller.getBoundingClientRect();
    const lowerBound = isNarrow ? bottom : saveBtn.parentNode.getBoundingClientRect().top, r = row.getBoundingClientRect();
    if (r.top < top || r.bottom > lowerBound) scroller.scrollTop += r.top - top - Math.max(0, (lowerBound - top - r.height) / 2);
  }
  const markAt = (spot) => KonjakuTap.identifyPress(spot, visibleMarks());   // spot は、地図の左上から
  // 出典の押せる広さは、見えている札より上へ広い。そこに見えている印を押したら、出典を開かず、印を押したことにする。
  attrib.querySelector("summary").addEventListener("click", (e) => {
    const { left, top } = boxOf(map), mark = markAt({ x: e.clientX - left, y: e.clientY - top }), pressed = KonjakuTap.decideCreditPress({ isByKeyboard: !e.detail, isOpen: attrib.open, isInBox: !!e.target.closest(".attrib__box"), mark });
    if (pressed === "credit") return;
    e.preventDefault();
    press = KonjakuTap.rememberSpot(press, [spotOf(e)]);   // 地図の外の押しなので、ここで覚える。続けて 2 回押したとき、2 回目で出典を開かない
    if (pressed === "number") document.elementsFromPoint(e.clientX, e.clientY).find((el) => el.closest(".near-mark"))?.closest(".near-mark").click();
    else selectMark(mark);
  });
  // 2 本目が触れたら、つまむ操作。地図はそこで止める。止めないと、つまむたびに場所が動く。
  //   2 本目は、地図に重なる部品に乗ることがある。部品が押しを止めても気づくように、いちばん外で、先に受ける。
  // 続けて 2 回押しても、1 回と同じ。1 回目で地図が動き、板も出るので、同じ所の 2 回目は、別の場所や板のボタンに当たる。
  addEventListener("pointerdown", (e) => {
    mapEl.releaseTouch(); lastSpot = spotOf(e);
    // メニューや文字盤を閉じるために地図を叩くことがある。そのときは場所を変えない。
    //   引くのは、いままでどおり効く。マウスには文字盤が無いので、検索欄は見ない。
    const isToClose = !!document.querySelector(".menu[open], .theme[open]") || (e.pointerType !== "mouse" && document.activeElement === q);
    press = KonjakuTap.startPress(press, { isPrimary: e.isPrimary, isOnMap: map.contains(e.target), isToClose, spot: spotOf(e) });
  }, true);
  // 指の押しでは、離したあとに、そのとき指の下に在る物へ click が届く。地図の印を押して板が上がると、同じ押しが板のボタンに当たる。
  //   地図が受け終えた押しの click は、どこにも渡さない。
  addEventListener("click", (e) => { if (KonjakuTap.isClickTaken(press, { isByKeyboard: !e.detail })) { e.preventDefault(); e.stopPropagation(); } }, true);
  // 叩いた所を選ぶ。その所が「ここ」の印の下へ来る。印の上は、行き先ではないので、動かさない。
  mapEl.addEventListener("press", ({ detail: { x, y, point } }) => {
    const released = KonjakuTap.releaseMap(press);
    press = released.press;
    if (released.action === "none") return;
    showFinding(KonjakuFind.pressMap(finding));   // 検索の候補を、押した先の答えにかぶせたままにしない
    if (released.action === "close") { q.blur(); return; }
    const mark = markAt({ x, y });
    if (mark) selectMark(mark); else { choosePlace("map", point, { isSliding: true }); raise(); }
  });
  mapEl.addEventListener("move-end", () => { press = KonjakuTap.rememberSpot(press, []); choosePlace("map"); });
  // 触られているあいだと、矢印キーで動かしているあいだは、調べない
  mapEl.addEventListener("hold", position.hold); mapEl.addEventListener("resume", position.resume);
  mapEl.addEventListener("range-change", ({ detail }) => showView(detail));
  addEventListener("resize", () => showView());

  // 重ねると名が出る。大事なことは、板と一覧が言う。ここは、同じ字をもう 1 度見せるだけ。
  mapHint = createMapHint(map, {
    isEnabled: () => !isNarrow, getView: () => [viewport.left, viewport.top, viewport.w, viewport.h, modeName(), shownEraKey()].join(),
    getMarks: visibleMarks, getObstacles: () => [...markSpots(), ...boxes(floating)],
    describeMark: (mark) => (mark.kind === "ここ" ? null : seenMode().hasNearMarks ? nearby.describeMark(mark) : { name: edgeText.textContent }),
    colorNameAt: ({ x, y }) => (seenMode().paint && !isCovered() ? landColors.nameAt(...KonjakuPosition.toGround(viewport, [x, y])) : ""),
  });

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
        choosePlace("here", { lon: coords.longitude, lat: coords.latitude }); raise();
      },
      // 出ている答えは消さない。消すと画面が空になる。
      //   かわりに、いま出ているのがどこかを、その場で言い直す。
      //   前は「現在地を使えませんでした」とだけ出て、豊洲の答えが残っていた。
      //   断りだけ読むと、残っている答えが現在地のものに読める。
      () => showFinding(KonjakuFind.failHere(finding, asked)),
      { enableHighAccuracy: true, timeout: 10000 });
  });

  // ---- 住所検索 ----
  defineSearchBox();
  searchBox.addEventListener("ask", async ({ detail: { text } }) => {
    const next = KonjakuFind.askAddress(finding, text), asked = next.state;
    showFinding(next);
    const answer = await parts.searchAddress(text);
    showFinding(KonjakuFind.receiveAddress(finding, asked, answer, q.value.trim()));
  });
  searchBox.addEventListener("edit", () => showFinding(KonjakuFind.endSearch(finding)));
  searchBox.addEventListener("choose", ({ detail: { key } }) => {
    const row = finding.state.items[Number(key)];
    showFinding(KonjakuFind.chooseCandidate(finding));
    if (row.title) searchBox.render({ text: row.title });
    if (lastSpot) press = KonjakuTap.rememberSpot(press, [lastSpot]);   // 候補は消える。同じ所をすぐ押しても、下の地図への押しにしない
    choosePlace("search", row.point); raise();
  });
  addEventListener("pointerdown", ({ target }) => { if (!searchBox.contains(target)) showFinding(KonjakuFind.pressOutside(finding)); });

  // ---- 計測 ----
  //   ⚠ **何を送るかは `measure.js` が決める。**⚠ ここは「いつ起きたか」だけ。
  //   座標も町名も送らない。
  parts.track("page_load", { page: "map" });

  // 地図に重ねる物。範囲が替わるたびに、この順で届く。見かたの物（layers）は、このあと。
  //   「近く」は mapHint より前。重ねた所の名は、動いたあとの印の所を読む。出典は、ここまでに出た物を見て決める（写真は、敷いたあとに自分で呼ぶ）。
  for (const listener of [pastPhotos.dropOld, placeBorder, () => nearby.render(), () => mapHint.sync(), announceCredit]) position.onView(listener);
  mapEl.show({ base });

  if (modeName() !== "map") mapState.go();
  switchHeight(heightMode);
  restate();
  if (heightMode !== "map") showLoading();
  answerNotice.onAnswer((found) => {
    mode = KonjakuModes.toModeStates(found.availability); photoHistory = found.photoHistory; reportToBar();
    if (found.landform && shown?.signal !== found.signal) nearby.moveTo(found.point, found.findBorder);   // 境目は、板と同じ 1 回を使う
    if (found.headline) nearby.load();   // 碑と散歩道は、最初の答えのあと
    showAnswer(found); mapState.receive(modeStates());
  });
  position.onPlace((change) => (change.state === "moving" ? showMoving() : ask()));
  position.settleNow();
};

export { start };
globalThis.KonjakuTop = { start };   // globalThis から引いている側（計算と静的の検査）のための橋
