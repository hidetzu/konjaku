// 今昔 v0.1.0 — ⚠ **最初の縦切り**（`docs/adr/0059` の実装フェーズ）。
//
// ⚠ **ここでやること**:
//   住所検索／現在地  →  大きな地図  →  足元の地形分類を色で表示  →  区分名と説明文
//
// ⚠ **ここでやらないこと**（⚠ 決まっているが、⚠ この縦切りには入れない）:
//   ⚠ ピン（`docs/adr/0052`）／ ⚠ 凡例（`0055`）／ ⚠ 保存（`0051`）／
//   ⚠ PC 連携（`0048`）／ ⚠ D1（`0050`）
//
// ⚠ **目的は機能完成ではない。**⚠ **実機で「5 秒でここは昔どんな土地だったか分かるか」を
//   確かめられる状態にすること**（Owner・2026-08-29）。
//
// ⚠ **β 版から運んだもの**（⚠ 理由は `test/check/next.mjs` の一覧）:
//   `escape-html.js` / `words.js` / `verify.js` / `land.js` / `gsi-address-search.js`
//
// ⚠ **`public/` は 1 バイトも変えていない**（`docs/adr/0050`）。

import * as KonjakuModes from "../application/modes.js";
import * as KonjakuDisplacement from "../domain/displacement.js";
import * as KonjakuGeo from "../domain/geo.js";
import * as KonjakuSwale from "../domain/land/land-cover-classes.js";
import * as KonjakuLegend from "../domain/land/legend.js";
import * as KonjakuOldWater from "../domain/land/nearest-water.js";
import * as KonjakuWhere from "../domain/place/place.js";
import * as KonjakuPlaceArg from "../domain/place/url.js";
import * as KonjakuPoint from "../domain/point.js";
import * as KonjakuBasemap from "../map/basemap.js";
import * as KonjakuHint from "../map/hint.js";
import * as KonjakuModeBar from "../map/mode-bar.js";
import * as KonjakuNearLate from "../map/near-late.js";
import * as KonjakuPhoto from "../map/photo.js";
import * as KonjakuTap from "../map/tap.js";
import * as KonjakuStar from "./saved-count.js";
import * as KonjakuGsiAddressSearch from "../source/place/gsi-address-search.js";
import * as KonjakuPlaces from "../source/place/search.js";
import * as KonjakuSaved from "../source/saved/saved-places.js";
import * as KonjakuStatic from "../source/static-json.js";
import * as Konjaku from "../source/verify.js";
import * as KonjakuAnswer from "../text/answer.js";
import * as KonjakuEsc from "../text/escape-html.js";
import * as KonjakuWords from "../text/words.js";
import { createMapHint } from "../components/map-hint/map-hint.js";

// 部品（答える関数）は、入口の index-entry.js が作って渡す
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
  const app = $("app"), fold = $("fold"), tallBtn = $("tall"), pin = $("pin"), storyEl = $("story");
  const corner = $("corner"), sayEl = $("say"), voice = $("voice");
  const shareBtn = $("share"), shareText = $("shareText"), deepLink = $("deepLink");

  // ⚠ **地図はタイルを並べて作る**（⚠ β 版の `/peel` は MapLibre だが、⚠ 運んでいない）。
  //   ⚠ **この縦切りでは、⚠ 動かせる地図が要る。**⚠ 依存を足す前に、⚠ まず素で作る
  //     （`CLAUDE.md` §3「Runtime 依存を増やさない」）。
  const TILE = KonjakuBasemap.TILE;
  // ⚠ **地形分類の詳細版が在る縮尺。**⚠ **`verify.js` の口が持つ**（hidetzu/konjaku#494）。
  //   ⚠ **前はここに 16 と直に書き、⚠ コメントで「揃える」と言っていた**（⚠ 揃わなくなりうる印）。
  const Z = Konjaku.landformTiles.FINE;

  // ⚠ **タイル座標 ↔ 経緯度**。⚠ `verify.js` の `tileOf` は整数タイルしか返さないので、
  //   ⚠ **小数で持つ**（⚠ 地図を滑らかに動かすため）。⚠ 判定を頼むときは `verify.js` へ渡す。
  const lon2px = (lon) => KonjakuGeo.x(lon, Z) * TILE;
  const lat2px = (lat) => KonjakuGeo.y(lat, Z) * TILE;
  const px2lon = (x) => KonjakuGeo.longitude(x / TILE, Z);
  const px2lat = (y) => KonjakuGeo.latitude(y / TILE, Z);
  const { createPoint, isSamePoint } = KonjakuPoint;
  // 地図の真ん中の点。世界の外まで引いたときは、端の点にする
  const centerPoint = () => createPoint({ lon: Math.max(-180, Math.min(180, px2lon(cx))), lat: px2lat(cy) });

  // ⚠ **いま画面の真ん中に在る座標**。⚠ **正本はここ 1 つ**（`.claude/rules/javascript.md`）。
  // ⚠ **URL に場所が入っていれば、⚠ そこから始める**（`domain/place/url.js` が読む）。
  //   ⚠ **無ければ豊洲。**⚠ **位置情報は、⚠ 押されるまで求めない。**
  const arg = KonjakuPlaceArg.readPlace(new URLSearchParams(location.search));

  // 保存の一覧から開いた場所か。URL に印は足さず、直前のページで見分ける。
  //   同じ URL をほかの所から開いた人には、共有リンクと名乗る。
  const wasOnList = () => {
    try { const u = new URL(document.referrer); return u.origin === location.origin && /^\/saved(\.html)?$/.test(u.pathname); }
    catch { return false; }
  };
  // どこから始めるかは domain/place/place.js が決める。ここは、画面から読んで渡すだけ。
  //   覚えの置き場は sessionStorage。どこにも送らない。URL にも書かない（書くと、配信元へ届く）。
  //   使えないときは、覚えていないのと同じ。
  const MEMORY_KEY = KonjakuPlaceArg.MEMORY;
  const openedLl = new URLSearchParams(location.search).get("ll") ?? "";
  let remembered = null, navigationType;
  try {
    remembered = sessionStorage.getItem(MEMORY_KEY);
    navigationType = performance.getEntriesByType("navigation")[0]?.type;
  } catch { remembered = null; }
  const initial = KonjakuWhere.initial({ remembered, place: arg, ll: openedLl, navigationType,
    modeNames: [...document.querySelectorAll("#modes [data-mode]")].map((b) => b.dataset.mode), wasOnList: wasOnList() });
  // 狭い幅の、板の高さと見かた（下の「狭い幅の板」）。
  let heightMode = initial.isAnswerOpen ? "hint" : "map";
  let currentMode = initial.mode;
  let cx = lon2px(initial.point.lon);
  let cy = lat2px(initial.point.lat);

  // ⚠ **いま出している場所が、どこから来たか。**⚠ **正本はここ 1 つ。**
  //   前は ask() が、どの場合でも「いまいる場所」と書いていた。
  //   ⚠ 動かす場所は 3 つだけ（地図を引く・現在地・検索）。増やすときはここも直す。
  //   ⚠ 字は持たない。字は answer.js（KonjakuAnswer.WHERE）が持つ。
  let entrySource = initial.from;
  // 覚えていた場所を出しているか。字だけを替える。計測の入口（出どころ）は替えない。
  let isFromMemory = initial.isFromMemory;
  const textKey = () => KonjakuWhere.sourceLabel({ from: entrySource, isFromMemory, isFromList: initial.isFromList });
  const introduce = () => {
    kickText.textContent = KonjakuAnswer.WHERE[textKey()];
    pin.setAttribute("aria-label", kickText.textContent);
  };

  function memorize() {
    if (entrySource === "default" && heightMode === "map" && currentMode === "map" && !initial.isFromMemory) return;   // まだ何も選んでいない
    try {
      // 先に消す。置けなかったときに、前の場所を残さない
      sessionStorage.removeItem(MEMORY_KEY);
      sessionStorage.setItem(MEMORY_KEY, KonjakuWhere.serializeMemory(
        { point: centerPoint(), from: entrySource, ll: openedLl,
          mode: currentMode, isAnswerOpen: heightMode !== "map", isFromList: initial.isFromList }));
    } catch { /* 置けなくても、この画面は動く */ }
  }
  if (!initial.isFromMemory) memorize();
  // 「戻る」で画面がそのまま返ってきたら、いま出ている場所を覚え直す。
  //   その間に別の場所を覚えていると、読み直したときに違う場所へ飛ぶ。
  //   字も、覚えていた場所を出すときと同じにする。
  addEventListener("pageshow", (e) => {
    if (!e.persisted) return;
    memorize();
    isFromMemory = true;
    introduce();
    if (hasLocationNote) refuseLocation();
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
  // ⚠ **境目の印**（2026-10-10。`docs/adr/0092` の 1 行を、⚠ 地図の上でも示す）。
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

  // 判定している点を、地図の中のどこに置くか。
  //   前は縦の中央（h/2）だった。答えの板が高いと、印が板の裏へ入る。
  //   実測 2026-09-01: 帯を常設すると 375×667 で 45px 裏、320×640 で 156px 裏
  //   （320×640 は帯が無くても 100px 裏だった。帯以前からの不具合）。
  //   板の 24px 上に置くと、どの幅でも印が板の上に出る（下に 36px）。
  //   印だけ動かしても足りない。地図の描画も同じだけずらす（下の draw）。
  const AIM_GAP = 24;      // 板の上端から、印の下端までの隙間
  const AIM_H = 24;        // 印（.me）の高さ。1.125rem + 3px の縁が上下
  // 地図の見え始める所。検索欄を隠しているあいだは、名乗りの帯の下。
  const topEdge = () => {
    const searchBar = $("bar");
    return (getComputedStyle(searchBar).visibility === "visible" ? searchBar : document.querySelector(".brand")).getBoundingClientRect().bottom;
  };
  // 押した所へすべっているあいだだけ在る。cx・cy はもう着く所で、描くときだけ、残っている分をずらす。
  //   x・y は初めの残り（px）、始は始めた時刻。触られて止まっているあいだは、番が 0。
  let glide = null, mapHint = null;   // mapHint は、印や色の名（下の「動かす」で作る）
  const remainingRatio = () => (glide.number ? KonjakuTap.rest(performance.now() - glide.begin) : glide.fraction);
  // 板が出て印の高さが変わっても、地面はとばさない
  const continueGlide = (dy) => { const fraction = glide && remainingRatio(); if (fraction) glide.y += dy / fraction; };
  let aimY = 0;            // #map の中での y。layoutAim が入れる
  let fieldBottom = 0;          // 検索欄の下の端（#map の中での y）。ここに掛かる地名は出さない
  function layoutAim() {
    seatSave();
    const m = map.getBoundingClientRect();
    // 地図の上に浮くもの（1 行・色の意味・出典）にも、印を隠させない。真ん中に掛かるものだけを避ける。
    const centerX = m.left + m.width / 2;
    const upperEdge = [card, sayEl, did, legendEl, $("heightKey"), corner.querySelector(".attrib")].filter((el) => isNarrow || el === card)
      .map((el) => el.getBoundingClientRect())
      .filter((r) => r.height > 0 && r.right > centerX - AIM_H && r.left < centerX + AIM_H).map((r) => r.top);
    const c = { height: upperEdge.length, top: Math.min(...upperEdge) };
    // 板が無い／読めないときは、いままでどおり縦の中央
    const limit = m.height / 2;
    let y = c.height > 0 ? (c.top - m.top) - AIM_GAP - AIM_H / 2 : limit;
    // 字が大きい・背が低い画面では、それだと検索欄の裏に入る。見えている所の真ん中へ、印と「ここ」の札が並ぶように置く。
    //   地図の描画も同じ aimY でずらすので、印の下が選んだ点なのは変わらない。
    if (isNarrow && c.height > 0) {
      const dotRect = me.getBoundingClientRect(), labelBox = meLabel.getBoundingClientRect(), half = dotRect.height / 2;
      const headroom = labelBox.height ? Math.max(half, dotRect.top + half - labelBox.top) : half, top = topEdge() - m.top, lowerBound = c.top - m.top;
      const lowerHalf = Math.max(half, pin.offsetHeight / 2);   // 印を押す口は、丸より大きい。出典の口に重ねない
      if (y - headroom < top) y = (top + lowerBound + headroom - lowerHalf) / 2;
    }
    // 名乗りの裏へ入らない下限も置く（狭くて板が高いとき）
    const previousY = aimY;
    aimY = Math.round(Math.min(limit, Math.max(AIM_H, y)));
    continueGlide(aimY - previousY);
    app.style.setProperty("--aim-y", `${aimY}px`);
    fieldBottom = isNarrow ? topEdge() - m.top : 0;   // 広い幅の欄は、地図の一部にしか掛からない
    placeSave();
  }
  // 保存は、狭い幅では地図の上。広い幅と、検索欄と出典のあいだに浮かべる所が残らない低い画面では、答えの板の中（置き方は top-later.css）。
  //   低いかは、字の大きさの何個分かで決める。境はここだけ。縦長の画面の「写真」は、中の切り替えに幅が要るので、低くても浮かべたまま。
  function seatSave() {
    const MIN_HEIGHT_REM = 20.5, isLow = innerHeight < MIN_HEIGHT_REM * parseFloat(getComputedStyle(document.documentElement).fontSize);
    const isFloating = isNarrow && (!isLow || (isPhotoMode() && innerWidth < 480));
    if (isFloating === (saveBtn.parentNode === stacked)) return;
    const hadFocus = document.activeElement === saveBtn;
    if (isFloating) card.before(saveBtn); else document.querySelector(".acts").before(saveBtn);
    if (hadFocus) saveBtn.focus({ preventScroll: true });
  }
  // 狭い幅の保存は、どの見かたでも同じ所に浮かべる（下のボタンから 114px。中の切り替えと出典の、すぐ上）。
  //   答えの板が伸びて、出典か、横に長い色の意味が届くときだけ、その上へ逃がす。出典は押せる所の上。それで検索欄に届くなら、見えている札のすぐ上まで。
  function placeSave() {
    if (saveBtn.parentNode !== stacked || saveBtn.hidden) return;
    const REST = 114, GAP = 4, base = stacked.getBoundingClientRect().bottom, { left, height } = saveBtn.getBoundingClientRect();
    const above = (el) => { const r = el.getBoundingClientRect(); return r.height && r.right > left ? base - r.top : 0; };
    const label = Math.max(...[$("attribText"), legendEl, $("heightKey")].map(above));
    const highest = base - topEdge() - GAP - height;
    app.style.setProperty("--save-bottom", `${label <= REST ? REST : Math.max(label + GAP, Math.min(base - attrib.getBoundingClientRect().top + GAP, highest))}px`);
  }

  // 板の高さは、場所ごと・年代のチップの有無で変わる。変わるたびに測り直す。
  //   ResizeObserver は「変わったとき」だけ来るので、毎フレーム測らない。
  new ResizeObserver(() => { layoutAim(); draw(); }).observe(card);

  // ⚠ **いま地図が映している左上と大きさ**（⚠ `draw()` が毎回入れ直す）。
  //   ⚠ **`draw()` の外から印を置き直すときに要る**（⚠ 答えは `draw()` と別の時計で返ってくる）。
  const viewport = { left: 0, top: 0, w: 0, h: 0 };
  function draw() {
    const w = map.clientWidth, h = map.clientHeight;
    const fraction = glide ? remainingRatio() : 0;
    const left = cx - w / 2 + (fraction && glide.x * fraction), top = cy - aimY + (fraction && glide.y * fraction);
    viewport.left = left; viewport.top = top; viewport.w = w; viewport.h = h;
    basemap.render({ left, top, w, h, z: Z, coveredTop: fieldBottom, photoMode: !!era });
    drawPhoto(left, top, w, h);
    // ⚠ **写真を出しているあいだ、⚠ 地形分類は塗らない。**
    //   ⚠ **重ねると、⚠ いまの区分が、⚠ その年代の写真の上の判定に読める。**
    //   ⚠ **描くのをやめるだけでは足りない。**⚠ **canvas は前に塗った絵を持ったまま。**
    //     ⚠ 実際に踏んだ（2026-08-29）: ⚠ 1936–42 の写真の全面に、⚠ 旧水部の青が乗っていた。
    placeBorder(left, top, w, h);
    nearby.render();
    mapHint?.sync();
    announceCredit();
    //   塗るのは「成り立ち」と「明治期」のときだけ。
    const paint = era ? "" : paintTarget();
    if (!paint) {
      drawSeq++; isPainted = false;   // 走っている塗りを捨てる
      face.getContext("2d").clearRect(0, 0, face.width, face.height);
      if (!era && (seen.size || missing)) { clearCounts(); drawLegend(); }
      if (!sheet.hidden) closeSheet();   // 塗らないあいだは、塗りの一覧も出さない
      return;
    }
    (paint === "meiji" ? drawMeiji : drawFace)(left, top, w, h);
  }

  // ⚠ **境目の印を置き直す**（2026-10-10）。
  //
  // ⚠ **描くのはここ 1 か所。**⚠ **`drawEdge` は経緯度を控えるだけ。**
  //   ⚠ **`drawFace` は `drawSeq`、`drawEdge` は `borderSequence` と、⚠ 別の世代印を持っている。**
  //   ⚠ **同じ canvas に 2 人が書くと、⚠ どちらが最後か決まらない**（`.claude/rules/javascript.md`）。
  //   ⚠ **だから canvas ではなく DOM。**⚠ **`draw()` は指を動かすたび走るので、⚠ 印は地物に貼りつく。**
  //
  // ⚠ **出す条件は 1 つ**: ⚠ **`#edge` が出ていて、⚠ 写真を出していないとき。**
  //   ⚠ **`#edge` の出す／出さないは `drawEdge` が決める。**⚠ **印はそれに従うだけ**（正本を 2 つ持たない）。
  //   ⚠ **写真の上には出さない。**⚠ **その年代にこの境目があった、と読める**（`top.js` の `clearRect` と同じ理由）。
  //
  // 画面の外の境目は、部品が置かない。
  function placeBorder(left, top, w, h) {
    //   狭い幅で説明を上げていないときは、1 行が出ていないので、印も出さない（意味の分からない輪を残さない）。
    const isShown = !!borderPoint && !era && !edgeEl.hidden && !(isNarrow && heightMode !== "more") && currentMode !== "meiji" && currentMode !== "near";
    const copyTo = (point) => [lon2px(point.lon) - left, lat2px(point.lat) - top], [x, y] = isShown ? copyTo(borderPoint) : [];
    ringMark?.update(isShown ? { here: copyTo(answerPoint), avoid: markSpots(), floating: boxes(floating), selection: null, landmark: [], nearby: [{ id: "border", kind: "border", x, y }] } : null);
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
  // メニューも一緒に開いていれば、焦点はメニューのボタンへ戻す。menu.js があとから動くよう、こちらは先に聞く（読み込む順に頼らない）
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
  function drawPhoto(left, top, w, h) {
    photoLayer.el.hidden = !era;
    if (!era) { KonjakuBasemap.clear(photoLayer); announceCredit(); return; }
    const base = Konjaku.tileSource(era.tile), extension = era.ext;
    KonjakuBasemap.lay(photoLayer, { left, top, w, h, z: Z },
      { mark: era.id, url: (z, x, y) => `${base}/${z}/${x}/${y}.${extension}`, changed: onArrived });
    onArrived();
  }

  // ⚠ **地形分類を canvas に塗る**。⚠ **viewport に映る分だけ**（`docs/adr/0055`）。
  const face = document.createElement("canvas");
  face.dataset.layer = "paint";
  // 画素は手元に置く。GPU に積むと、引いて止めたあとに 1 秒前後止まることがあった（GPU を CPU で真似た Chromium で実測）
  face.getContext("2d", { willReadFrequently: true });
  face.style.cssText = "position:absolute;inset:0;width:100%;height:100%;opacity:var(--paint-tone);pointer-events:none";
  map.appendChild(face);
  map.appendChild(basemap.text);
  // ⚠ **タイルは `verify.js` の口から借りる**（hidetzu/konjaku#494）。
  //   ⚠ **前はここに自前のキャッシュと URL があり、⚠ 点の判定と同じタイルを 2 回引いていた**
  //     （⚠ 実測 2026-09-06: / 豊洲 6/30 本・軽井沢 9/43 本が同じ URL）。
  //   ⚠ **落ちても画面を止めない**（`.claude/rules/javascript.md`）。
  //   ⚠ **404 は「そこに区分が無い」。**⚠ **読めなかったのとは分ける**（掟 §1）。
  const LF = Konjaku.landformTiles;
  async function geo(layer, z, x, y) {
    const r = await LF.tile(layer, z, x, y);
    if (r.state === Konjaku.STATE.OK) return r.json;
    if (r.state === Konjaku.STATE.ABSENT) return { features: [] };
    return null;
  }

  // 画面に映る区分と、その面積。凡例が使う。
  //   面積は「どれが広いか」を決めるためだけに使い、画面には出さない。
  let seen = new Map();
  // 塗れていない画素が在るか。「まだ分類されていない」を言うのに使う。
  let isPainted = false;
  // 塗っている資料（地形分類か、明治期）で、映る範囲に読めなかった所があるか。"一部" か "全部"。無ければ空。
  let missing = "";
  let isUnreadInHead = false;   // 答えの見出しが、塗っている資料を読めないと言っているか
  let paintedNameAt = null;   // 塗り終えた色の区分の名。地図の画素 (x, y) を渡す。塗り終えた のときだけ信じる
  const clearCounts = () => { seen = new Map(); isPainted = false; missing = ""; };

  let drawSeq = 0;
  const paintSurface = (w, h) => {
    isPainted = false;
    const dpr = Math.min(devicePixelRatio || 1, 2);
    face.width = Math.round(w * dpr); face.height = Math.round(h * dpr);
    const g = face.getContext("2d");
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);
    return g;
  };
  // 明治期の資料を重ねる。色は資料のまま。凡例は、ここに映した画素から数える。
  async function drawMeiji(left, top, w, h) {
    const seq = ++drawSeq, g = paintSurface(w, h);
    g.imageSmoothingEnabled = false;   // 隣の区分と混ざった色を作らない
    const counts = new Uint32Array(256), tiles = new Map(); let loadedCount = 0, dropped = 0;
    const oneTile = async (x, y) => {
      const t = await Konjaku.swaleImage(x, y, Z);
      if (seq !== drawSeq) return;      // 待つ間に、引いたか、見かたが替わった
      if (t.state === Konjaku.STATE.UNREACHABLE) { dropped++; return; }
      if (t.state !== Konjaku.STATE.OK) return;
      loadedCount++; tiles.set(`${x},${y}`, t.landClass);
      const x0 = x * TILE - left, y0 = y * TILE - top;
      g.drawImage(t.image, x0, y0);
      KonjakuSwale.countVisible(t.landClass, { x0, y0, w, h }, counts);
    };
    const pendingTasks = [], [x0, y0, x1, y1] = [left, top, left + w, top + h].map((v) => Math.floor(v / TILE));
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) pendingTasks.push(oneTile(x, y));
    await Promise.all(pendingTasks);
    if (seq !== drawSeq) return;
    clearCounts();
    seen = KonjakuSwale.toNamedCounts(counts);
    missing = !dropped ? "" : loadedCount ? "一部" : "全部";
    paintedNameAt = (x, y) => KonjakuHint.pixelNameAt(x, y, tiles, Konjaku.SWALE.map((c) => c.name));
    isPainted = true;
    drawLegend();
    meijiArea = { x0, y0, x1, y1, tiles, hasUnread: dropped > 0 };
    if (updateNearestWater()) { currentAnswer.hasRead = false; drawAnswer(); }
  }
  // 「ここ」に色が無いとき、いちばん近い昔の水面を、もう地図に塗ったタイルの中だけで探す。見つけたら、場所が替わるまでそのまま。
  let meijiArea = null;
  function updateNearestWater() {
    if (!meijiArea || currentAnswer.nearestWater || currentAnswer.meiji?.reason !== "noClass") return false;
    const v = KonjakuOldWater.findNearestWater({ x: lon2px(answerPoint.lon), y: lat2px(answerPoint.lat) }, meijiArea, (n) => Konjaku.SWALE[n - 1]?.openWater);
    if (v) currentAnswer.nearestWater = { bearing: KonjakuDisplacement.directionBetween(answerPoint, { lon: px2lon(v.x), lat: px2lat(v.y) }), m: v.px * KonjakuGeo.tileWidthM(answerPoint.lat, Z) / TILE };
    return !!v;
  }
  async function drawFace(left, top, w, h) {
    const seq = ++drawSeq;   // ⚠ **古い結果でいまの画面を上書きしない**（`change-review` §4）
    const g = paintSurface(w, h), dpr = g.getTransform().a;
    const toPixels = (v) => Math.round(v * dpr) / dpr;   // 角を画素にそろえる。半端だと、タイルの境に線が出る
    const x0 = Math.floor(left / TILE), x1 = Math.floor((left + w) / TILE);
    const y0 = Math.floor(top / TILE), y1 = Math.floor((top + h) / TILE);
    const tbl = await table();
    // ⚠ **写真を出しているあいだは塗らない。**⚠ **待っているうちに切り替わることがある。**
    //   ⚠ **実際に踏んだ**（2026-08-29。⚠ 実描画が捕まえた）: ⚠ **`clearRect` したあとに、
    //   ⚠ 先に走っていた塗りが返ってきて、⚠ 写真の上へ 805394 画素を描いた。**
    //   ⚠ **手元では出なかった。**⚠ **取得が終わってから押していたから。**
    if (!tbl || seq !== drawSeq || era) return;
    const tally = new Map(), paintedShapes = []; let unreadCount = 0;
    // 1 枚ぶんの面を塗り、区分ごとの広さを足す。細かい段も、広い段も、同じ塗り方。
    const paintPolygons = (j) => {
      for (const f of j.features ?? []) {
        const nm = tbl.codes[String(f.properties?.code ?? "")];
        if (!nm || !f.geometry) continue;
        g.fillStyle = paint(nm); paintedShapes.push({ name: nm, geometry: f.geometry });
        tally.set(nm, (tally.get(nm) ?? 0) + KonjakuGeo.relativeArea(f.geometry));
        for (const polygon of KonjakuGeo.polygons(f.geometry)) {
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
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) {
      for (const src of [LF.NAT]) {
        const j = await geo(src, Z, x, y);
        if (seq !== drawSeq || era) return;   // ⚠ 待っているうちに写真へ切り替わることがある
        if (!j) { unreadCount++; continue; }
        paintPolygons(j);
      }
    }
    // ⚠ **詳細版が 1 面も取れなかったら、⚠ 広域版で塗る**（2026-09-06。Owner 判断）。
    //   ⚠ **判定のほうは前から広域版へ落ちていた。**⚠ **地図だけが落ちていなかった。**
    //   ⚠ **実測（2026-09-06・本番）**: ⚠ **軽井沢・白馬は詳細版が 404 で、⚠ 広域版に面が在る。**
    //     ⚠ **答えの 2 行目は区分の名前を出すのに、⚠ 地図は 0 画素だった。**
    //   ⚠ **利用者役 3 名のうち 1 名が、⚠ 文章のほうを疑った**（⚠ 実在の利用者ではない）。
    //   ⚠ **粗いことは、⚠ 画面が別に言う。**⚠ **ここで決めるのは、⚠ 塗るかどうかだけ。**
    if (!tally.size) {
      const wideArea = (px) => Math.floor(px / TILE / 2 ** (Z - LF.COARSE));   // 段が違うだけなので、縮めるだけでよい
      const tx0 = wideArea(left), tx1 = wideArea(left + w);
      const ty0 = wideArea(top), ty1 = wideArea(top + h);
      for (let x = Math.min(tx0, tx1); x <= Math.max(tx0, tx1); x++)
        for (let y = Math.min(ty0, ty1); y <= Math.max(ty0, ty1); y++) {
          const j = await geo(LF.NAT, LF.COARSE, x, y);
          if (seq !== drawSeq || era) return;
          if (!j) { unreadCount++; continue; }
          paintPolygons(j);
        }
    }
    if (seq !== drawSeq) return;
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
        if (r.state !== "ok") { tableP = null; return null; }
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
  let hereName = null;
  // 色 1 つを 1 行にまとめる。36 区分を 7 色で塗るので、同じ色の中の違いは、地図では見分けられない。
  //   区分ごとに行を分けると、見分けられるように見える。「ここ」は、呼ぶ側が先頭に置く。
  //   「明治期」のときは、資料の色と、明治期の区分。
  const colorOf = (nm) => currentMode === "meiji" ? `rgb(${Konjaku.SWALE.find((c) => c.name === nm)?.rgb.join()})` : paint(nm);
  const classHere = () => currentMode === "meiji" ? currentAnswer.meiji?.value ?? null : hereName;
  const byColor = (nameList) => {
    const namesByColor = new Map(), here = classHere();
    for (const nm of nameList) namesByColor.set(colorOf(nm), [...(namesByColor.get(colorOf(nm)) ?? []), nm]);
    return [...namesByColor].map(([c, name]) => `<li class="${name.includes(here) ? "here" : ""}"><i style="--paint:${c}"></i><span>`
      + name.map((nm) => (nm === here ? `<b>${esc(nm)}<span class="here__mark">（ここ）</span></b>` : esc(nm))).join("、") + "</span></li>").join("");
  };
  const unreadNote = () => (currentMode === "meiji" ? KonjakuAnswer.meijiGapNote : KonjakuAnswer.landformUnread)(missing === "一部");
  function drawLegend() {
    // 読めなかった所があるなら、色の無い所と見分けられるように言う。見出しが同じことを言っていれば重ねない。
    const note = missing && !(!(isNarrow && heightMode === "map") && missing === "全部" && isUnreadInHead) ? `<li class="legend__miss">${esc(unreadNote())}</li>` : "";
    // 一覧を開いたまま動いたら、区分と「白い所は」を一緒に新しくする。塗っている途中は、どちらも前のまま
    if (!sheet.hidden && isPainted) { listClasses(); explainBlank(); }
    if (currentMode === "near") return;   // 「近く」では、同じ所に印の説明を出す（near-mode.js）
    if (!seen.size) { legendEl.innerHTML = note; return; }
    // ⚠ **いちばん狭い幅では 2 種まで**（2026-09-06。Owner 判断。⚠ 絵を並べて決めた）。
    //   ⚠ **3 種だと凡例が 2 段になり、⚠ 板が画面の 47%・見える地図が 177px まで落ちる。**
    //   ⚠ **2 種なら 1 段で、⚠ 44% / 201px**（⚠ 実測 320×640・軽井沢）。
    //   ⚠ **3 つ目は消えない。**⚠ **「ほか n 種を見る」に回る。**
    //   ⚠ **「ここ」の区分は必ず 1 つ目に入るので、⚠ 自分の足元は必ず見える。**
    //   ⚠ **幅の数はここに書かない。**⚠ **CSS の 1 か所（`#legend::before`）が決め、⚠ ここは読むだけ**
    //     （⚠ `.fold::before` と同じやり方。`CLAUDE.md` §3）。
    const limit = Number(getComputedStyle(legendEl, "::before").content.replace(/"/g, "")) || 3;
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
  function closeSheet() {
    const hadFocusInside = sheet.contains(document.activeElement);
    sheet.hidden = true;
    if (!hadFocusInside) return;
    const returnFocus = legendEl.querySelector(".legend__more button");
    if (returnFocus?.offsetParent) return returnFocus.focus();
    card.tabIndex = -1;
    card.focus();
  }
  $("sheetClose").addEventListener("click", closeSheet);
  addEventListener("keydown", (e) => { if (e.key === "Escape" && !sheet.hidden) { closeSheet(); e.preventDefault(); } });

  const edgeEl = $("edge"), edgeText = $("edgeText");

  // ---- 狭い幅の板: 高さと、見かた ----
  //   高さは 3 つ。map（地図だけ。開いた直後）・hint（答えの段）・more（くわしい説明まで）。
  //   見かたは、下の帯で選ぶ。map（地図）・land（成り立ち）・meiji（明治期）・photo（写真）。
  //   何を出すかは CSS が data-tall と data-mode で決める。ここは状態を持つだけ。
  //   場所を替えても、どちらもそのまま。
  //   広い幅は、板を出したまま。高さは使わず、見かただけを使う。
  //   幅の数はここに書かない。CSS の 1 か所（.fold::before）が決め、ここは読むだけ。
  const isNarrowWidth = () => !getComputedStyle(fold, "::before").content.includes("open");
  let isNarrow = isNarrowWidth();         // 板が、下から上がる形か
  let isPending = true;   // いまの場所の答えが、まだ出ていない
  let hasAnswered = false;   // 開いてから、1 回でも
  const paintTarget = () => currentMode === "land" || currentMode === "meiji" ? currentMode : "";

  function switchHeight(h) {
    heightMode = h;
    app.dataset.tall = h; drawSave();
    tallBtn.setAttribute("aria-expanded", String(h === "more"));
    card.scrollTop = card.parentNode.scrollTop = 0;
    memorize(); layoutAim(); draw();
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
    nearby.hideAway();
    // 走っている、前の場所の結果を捨てる。いまの場所を調べているものは捨てない（調べ直すものが無く、途中のまま止まる）
    if (!(isSearching && isSearching.cx === cx && isSearching.cy === cy)) { askSeq++; borderSequence++; }
    isAnswered = false; clear();
    deepLink.hidden = true; edgeEl.hidden = true; borderPoint = null;
    glossEl.textContent = KonjakuAnswer.MAP.loading; isUnreadInHead = false;
  }
  // 説明を下ろす。答えの段は残る。押したものが消えるので、行き先を失わせない。
  function close() { switchHeight("hint"); tallBtn.focus({ preventScroll: true }); }
  tallBtn.addEventListener("click", () => switchHeight(heightMode === "more" ? "hint" : "more"));
  $("close").addEventListener("click", close);
  pin.addEventListener("click", raise);
  // Esc は説明を下ろす。ほかに閉じるものが開いているときは、そちらに譲る。
  addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || e.defaultPrevented || !isNarrow || heightMode !== "more" || !hits.hidden
      || document.querySelector(".menu[open], .theme[open]") || e.target === q) return;
    close();
  });

  function switchMode(m) {
    // 保存した直後の 1 行は、役目を終えている。残すと、小さい画面で答えの段を押し下げる。元に戻す口と、できなかった知らせは残す
    if (m !== currentMode && said === "done") say(null);
    const prevSaveRect = isNarrow && saveBtn.checkVisibility() ? saveBtn.getBoundingClientRect() : null;
    currentMode = m;
    app.dataset.mode = m; seatSave();
    bar.select(m);
    guidance = ""; restate();
    card.scrollTop = card.parentNode.scrollTop = 0;
    if (!sheet.hidden) closeSheet();   // 一覧は、前の見かたの色の話
    if (m !== "photo" && era) setEra(null);
    if (m === "photo" && heightMode === "more") switchHeight("hint");   // 写真は、年代の帯だけ。上げる説明は無い
    clearCounts();   // 凡例に、前の見かたの色を残さない
    legendEl.replaceChildren();
    nearby.show(m === "near"); showWaterLayer();
    drawAnswer(); drawLegend(); syncPhoto(); reportToBar();
    // 点線の断りは答えの段に在る。段の無い形では「近く」を出さない。
    if (isNarrow && m === "near" && heightMode === "map") raise();
    memorize(); layoutAim(); draw();
    // 低い画面と長い答えでは、保存の場所が変わる。前に在った所をすぐ押したら、年代や地図への押しにしない
    if (prevSaveRect && saveBtn.getBoundingClientRect().top !== prevSaveRect.top) previousPress = { x: prevSaveRect.x + prevSaveRect.width / 2, y: prevSaveRect.y + prevSaveRect.height / 2, t: performance.now() };
  }
  // 下地に色を重ねるか、色を抜くと、川や海の青が沈む。そのあいだだけ、水の所をすぐ上に出し直す
  const showWaterLayer = () => basemap.setWaterVisible(currentMode === "land" ? basemap.surface : heightLayer.firstChild?.checkVisibility() ? heightLayer : null);
  // 「写真」を選んでいるあいだ、出す年代を決める。
  //   場所を替えても、選んだ年代のまま。その年代が残っていない所では、いちばん古いもの。
  //   まだ分からないうちは、前の帯と年代を出したままにする（消して、また出さない）。
  let selectedEra = null;
  const isPhotoMode = () => currentMode === "photo";
  function syncPhoto() {
    const { state, eras } = mode?.photo ?? {};
    if (!isPhotoMode() || !state || state === KonjakuModes.PENDING) return;
    const next = KonjakuModes.selectEra(eras, selectedEra);
    if (next?.id !== era?.id) setEra(next);
    if (next) { fitBar(); announce(KonjakuAnswer.photoNow(next)); }
  }
  // 年代 1 つの幅。7 つ並ぶなら 7 等分。並ばなければ 44px を割らずに横へ送り、
  //   端の札が半分ほど見えるように少し広げる（続きが在ることが、見て分かるように）。
  //   画面の幅では分けない。字の大きさでも変わるので、入るかどうかで決める。
  const barCount = 7;
  function fitBar() {
    if (!isPhotoMode() || erasEl.hidden) return;
    const box = erasEl.parentElement, extra = getComputedStyle(box);
    const width = box.clientWidth - parseFloat(extra.paddingLeft) - parseFloat(extra.paddingRight) - (erasEl.offsetWidth - erasEl.clientWidth);
    const text = parseFloat(getComputedStyle(document.documentElement).fontSize);
    let labelBox = Math.max(44, text * 2.6);
    if (width >= labelBox * barCount) labelBox = width / barCount;
    else if (width < labelBox * erasEl.children.length) {
      const n = width / labelBox, cutFraction = n % 1;
      if (cutFraction < .3) labelBox = width / (Math.floor(n) - .5); else if (cutFraction > .7) labelBox = width / (Math.floor(n) + .5);
    }
    erasEl.style.setProperty("--era-w", `${labelBox}px`);
    const current = erasEl.querySelector('[aria-pressed="true"]');
    if (current) erasEl.scrollLeft = current.offsetLeft - (erasEl.clientWidth - current.offsetWidth) / 2;
  }
  // 無いことを言う字。見かたごとに、本文と同じ字を使う。
  const absentTexts = { land: KonjakuAnswer.MAP.noLandClass, meiji: KonjakuAnswer.meijiNone("absent", KonjakuAnswer.SOURCE.meiji), photo: KonjakuWords.photo({ remaining: 0, failedCount: 0 }).heading, near: KonjakuAnswer.MAP.nothingNearby };
  const sayAbsent = (m) => { absentMessage = absentTexts[m]; restate(); announce(absentMessage); };
  const bar = KonjakuModeBar.create($("modes"), {
    pressed: (m, state) => { state?.state === KonjakuModes.ABSENT ? sayAbsent(m) : switchMode(m); },
    wasAbsent: (m) => { switchMode("map"); sayAbsent(m); },
  });

  // 場所を動かしてから次の答えが出るまで、「近く」の持っている状態は前の場所のもの。帯には渡さない。
  const reportToBar = () => bar.report({ ...mode, near: isPending ? { state: KonjakuModes.PENDING } : nearby.state() });
  // 下の帯の「近く」。部品は最初の答えのあとに near-late.js が読み、読む・描く・字は near-mode.js から先が持つ。ここは、場所と、段の字をつなぐだけ。
  const nearby = KonjakuNearLate.create({
    map: $("nearby"), listView: $("nearList"), label: $("nearNote"), markLegend: legendEl,
    heightLayer, heightDescription: $("heightKey"), elevation: (z, x, y) => Konjaku.loadImage(`${Konjaku.GSI}/dem_png/${z}/${x}/${y}.png`), onHeightChange: () => { showWaterLayer(); announceCredit(); },
    viewportEl: () => ({ point: centerPoint(), range: { ...viewport, z: Z } }),
    copyTo: (point) => [lon2px(point.lon) - viewport.left, lat2px(point.lat) - viewport.top],
    isVisible: () => { const m = map.getBoundingClientRect(); return !isNarrow ? { top: 0, bottom: m.height } : { top: topEdge() - m.top, bottom: card.getBoundingClientRect().top - m.top }; },
    select: (s) => {
      fromStop();
      const before = { x: cx, y: cy };
      cx = lon2px(s.lon); cy = lat2px(s.lat);
      entrySource = "map"; moved({ x: before.x - cx, y: before.y - cy }); raise();
    },
    selected: (mark) => selectMark(mark),
    avoid: markSpots,
    onNamesShown: (landmark) => basemap.excludeMarkNames(landmark.map((s) => ({ sentence: s.name, x: lon2px(s.lon), y: lat2px(s.lat) }))),
    border: (point) => parts.border(point).catch(() => null),
    changed: () => { reportToBar(); if (currentMode === "near") { drawAnswer(); nearby.redraw(); } },
  });

  // 帯のすぐ上の 1 行。出すのは 1 つだけで、断り → 無いこと → 案内 の順。
  //   広い幅では板の中に出す。断りは名乗りの下（kickNote）が言い、案内は出さない。
  let absentMessage = "", guidance = initial.from !== "default" || heightMode !== "map" ? "" : KonjakuAnswer.MAP.guidance;
  function restate() {
    sayEl.textContent = isNarrow ? kickNote.textContent || absentMessage || guidance : absentMessage;
    sayEl.hidden = !sayEl.textContent;
  }
  let hasLocationNote = false;   // いま出している断りが、現在地を取れなかったことか
  const refuseLocation = () => { refuse(KonjakuAnswer.whereFailed(textKey())); hasLocationNote = true; };
  function refuse(text) {
    hasLocationNote = false;
    kickNote.textContent = text; kickNote.hidden = !text;
    restate(); if (text) announce(text);
  }
  // 読み上げは、この 1 行だけ。板ごと読ませると、高さや見かたを替えるたびに全部読まれる。
  const announce = (text) => { voice.textContent = text; };
  const seats = $("modes"), stacked = $("bottom");
  const mapLabel = map.getAttribute("aria-label");
  const fitToWidth = () => {
    const before = isNarrow;
    isNarrow = isNarrowWidth();
    // 矢印キーで動かすのは、広い幅だけ。読み上げの名も、そのときだけ言う
    isNarrow ? map.removeAttribute("tabindex") : map.tabIndex = 0;
    map.setAttribute("aria-label", isNarrow ? mapLabel : `${mapLabel}。${KonjakuAnswer.MAP.arrowKeys}`);
    // 狭い幅では、色の意味は地図の左下、保存とそのあとの 1 行は地図の上。
    //   どちらも説明の外に在るので、説明が伸びても動かない（板の中に在ったときは、下へ押し出された）。
    if (isNarrow && legendEl.parentNode === card) { corner.append(legendEl); corner.before(did); }
    if (!isNarrow && legendEl.parentNode !== card) { edgeEl.after(legendEl); document.querySelector(".act__row").prepend(did); }
    seatSave();
    // 見かたのボタンは、狭い幅では下の帯、広い幅では板の頭。Tab の順も、見える順にそろえる
    if (isNarrow !== (seats === stacked.lastElementChild)) isNarrow ? stacked.append(seats) : stacked.prepend(seats);
    if (before === isNarrow) return;
    if (isNarrow) switchHeight("map");
    switchMode(currentMode);
  };
  fitToWidth();
  // ⚠ **凡例に出す数も幅で変わるので、⚠ 一緒に引き直す**（⚠ 回したときに数が古いまま残らない）。
  addEventListener("resize", () => { fitToWidth(); drawLegend(); fitBar(); layoutAim(); draw(); });
  new ResizeObserver(() => { layoutAim(); draw(); }).observe($("bottom"));
  new ResizeObserver(placeSave).observe($("attribText"));   // 出典が 2 行になっても、積み上げの高さは変わらない
  // 検索欄は、焦点が在るあいだは隠れない（top.css）。出入りで見える所が変わる。
  for (const eventType of ["focusin", "focusout"]) $("bar").addEventListener(eventType, () => requestAnimationFrame(() => { layoutAim(); draw(); }));

  // ---- 足元を調べる ----
  // 共有・深掘りへ渡す場所。いま出ている答えが、どこのものか。
  //   地図の真ん中（cx, cy）を直に渡さない。動かしてから次の答えが出るまでは、
  //   カードの答えと地図の真ん中が別の場所になる。その間に押すと、前の答えに新しい座標が付く。
  let answerPoint = centerPoint();
  let isAnswered = false;   // 段に、答えの点 の答え（読めない・無いも含む）が出ているか。false のあいだは、まだ「調べています」
  // 保存する場所。いつも、印の在る所（地図の真ん中）。前の場所の答えがまだ出ていても、そちらは残さない
  const savePoint = centerPoint;
  const isAtPin = (point) => !!point && isSamePoint(point, savePoint());
  // 出ている答えが、印の在る所のものか。違うあいだは、控えに区分を付けない
  const isAnswerShown = () => isAnswered && isAtPin(answerPoint);
  let asked = null;         // いちばん新しい調べ物 { point, landform, meiji }。landform と meiji は約束。先に保存した場所へ、あとから書き足す
  let askSeq = 0;
  let isSearching = null;   // 足元の判定を待っている場所。届いたら null
  // 選んだ場所で、どの見かた（地図・成り立ち・明治期・写真）が在るか。見分けるのは modes.js。
  //   資料ごとに、返ったものから入れる。地形を読めなくても、ほかの見かたは決まる。
  let loaded = {}, mode = null;
  async function ask() {
    const seq = ++askSeq;
    isSearching = { cx, cy };
    loaded = {}; mode = KonjakuModes.classify();
    absentMessage = ""; bar.start();
    const insert = (name) => (v) => {
      if (seq === askSeq) { loaded[name] = v; mode = KonjakuModes.classify(loaded); reportToBar(); }
      return v;
    };
    const point = centerPoint();
    introduce();
    refuse("");   // 場所が変わったら、前の断りは残さない
    // 見出しは明治期の答えを使うので、地形分類を待ってから投げると往復が 2 回直列になる。
    //   同時に投げる。待ち時間は max になり、いままでの最悪値（どちらも 8 秒で打ち切り）を超えない。
    //   実測 2026-08-31（手元・375×667）: 明治期は地形分類の 0〜30ms 後に届いた。
    const landformPromise = parts.landform(point).catch(() => null).then(insert("landform"));
    // ⚠ 正規化済みを受け取る（2026-10-03。`docs/adr/0109`）。⚠ ここで生の返りを解釈しない
    const meijiPromise = parts.meijiAnswer(point).then(insert("meiji"));
    asked = { point, landform: landformPromise, meiji: meijiPromise };
    // 最初の答えが出たあとに、場所によらず読む。答えが無い場所でも、読めなかった場所でも同じ。
    (async () => {
      await landformPromise;
      await meijiPromise.catch(() => null);
      hasAnswered = true;
      nearby.load();
    })();
    const v = await landformPromise;
    if (seq !== askSeq) return;   // ⚠ **古い結果で上書きしない**
    isSearching = null;
    const photoPromise = parts.photos(point).catch(() => null).then(insert("photos"));
    answerPoint = point; isAnswered = true;
    clear();
    // 境目は、足元の区分から測る。区分が無ければ境目も無く、読めなければ境目も読めない。どちらも頼み直さない。
    nearby.place(point, v?.value ? undefined : v?.state === Konjaku.STATE.ABSENT
      ? { ok: false, state: v.state, why: "足元が無い", evidence: { unread: 0 } } : null);
    mapHint?.sync({ isNewPlace: true });   // 重ねて出ている名も、新しい場所の答えにする
    tallBtn.hidden = false;   // 読めなかったときも、共有・くわしくは説明の中に在る
    drawShare();           // 判定が出るまで送らせない。開いた人が何も読めない URL を配らせない
    isPending = !isSamePoint(point, centerPoint());   // 待つ間に、また動かしていることがある
    // 地形が出ない所でも、明治期と写真は出せる。
    if (!v?.value) { askMeiji(seq, meijiPromise); askPhoto(seq, photoPromise); }
    if (!v || v.state === Konjaku.STATE.UNREACHABLE) {
      currentAnswer.cannotIssue = "unread"; drawAnswer();
      nameEl.textContent = "";
      refuse(KonjakuAnswer.MAP.tryLater);
      drawLegend();
      return;
    }
    if (!v.ok || !v.value) {
      // ⚠ **「取れなかった」と「無い」を分ける**（`docs/adr/0056`）
      // 明治期と同じ字を使わない（2026-08-29。Owner 判断）。別の出典の別の話なので、
      //   同じ字だと「なぜそう言える？」を開いたとき同じ文が 2 行並ぶ。
      currentAnswer.cannotIssue = "absent"; drawAnswer();
      nameEl.textContent = "";
      drawLegend();
      return;
    }
    hereName = v.value;
    currentAnswer.landform = v.value;
    // 詳細版が無い土地では、広い区分で答えている（verify.js が fine で持ち回る）。
    currentAnswer.isCoarseClass = !v.fine;
    drawStory(v);
    drawSave();
    drawShare();
    askMeiji(seq, meijiPromise);
    askPhoto(seq, photoPromise);
    // 区分名を描くのは drawWhySources の 1 か所（hidetzu/konjaku#362）。
    //   ここでも書くと、カードに出したかどうかを知らないまま先に描いてしまう。
    //   消しはしない。国土地理院の区分名を名乗れないと、何を根拠に言っているか分からなくなる。
    drawAnswer();
    drawLegend();
    // ⚠ **足元の判定が出た。**⚠ **その場所は送らない。**⚠ **出どころだけ送る。**
    parts.track("map_opened", { entry: entrySource });
    drawEdge(point);
  }

  // 前の場所の答えを、画面から消す。共有も、次の判定が出るまで隠す。
  function clear() {
    hereName = null;
    currentAnswer.landform = null; currentAnswer.meiji = undefined; currentAnswer.nearestWater = null; currentAnswer.isCoarseClass = false; currentAnswer.hasRead = false; currentAnswer.cannotIssue = ""; currentAnswer.hasReadNearby = false;
    drawSave();
    shareBtn.hidden = true;
    if (!isPhotoMode()) setEra(null);   // 前の場所の写真を残さない（「写真」では、同じ年代のまま動かす）
    subEl.textContent = ""; subEl.hidden = true;
    glossNoteEl.textContent = ""; glossNoteEl.hidden = true;
    glossSrcEl.textContent = ""; glossSrcEl.hidden = true;
    if (!isPhotoMode()) hideBar();
    tallBtn.hidden = true; storyEl.innerHTML = "";
    glossEl.classList.remove("ans--cut");
  }

  function hideBar() {
    erasMiss.hidden = true;
    erasEl.hidden = true; erasEl.innerHTML = "";
  }

  // 「成り立ち」の続き。何を・どの字で出すかは answer.js（読み物と同じ）。
  function drawStory(t) {
    storyEl.innerHTML = KonjakuAnswer.landStory(t).map(({ heading, sentence, provider }) => heading
      ? `<h2>${esc(heading)}</h2><p>${esc(sentence)}<span>— ${esc(provider)}</span></p>`
      : `<p class="none">${esc(sentence)}</p>`).join("");
  }

  // 土地の境目（1 行）。深掘り画面と同じ判定を使う。
  //   ここは答えではなく、答えを足で確かめる場所。出すのは 1 地点だけ。
  //   出せない土地では、行ごと出さない。出せない理由も書かない。
  //   古い結果で、いまの画面を上書きしない（.claude/rules/javascript.md）。
  let borderSequence = 0;
  // ⚠ **境目の最短点**。⚠ **`border.js` が返したものを控えるだけ。**
  //   ⚠ **こちらで計算し直さない**（掟 6）。⚠ **描くのは `placeBorder()` の 1 か所。**
  let borderPoint = null;
  async function drawEdge(point) {
    const number = ++borderSequence;
    edgeEl.hidden = true; edgeEl.removeAttribute("aria-current");
    // ⚠ **前の場所の点を、⚠ 次の場所へ持ち越さない**（⚠ 投げる前に消す）。
    //   ⚠ **消しておけば、⚠ 返ってくるまでのあいだ印は出ない**（⚠ 字も出ていない）。
    borderPoint = null;
    replaceBorder();
    const r = await nearby.findBorder();   // 「近く」も同じ答えを使う
    if (number !== borderSequence) return;
    if (!r?.ok || !r.value || !r.from) return;
    borderPoint = r.point ?? null;
    // 字は answer.js が持つ。ここでは何を渡すかだけ決める。
    edgeText.textContent = KonjakuAnswer.BORDER.oneLine({ bearing: r.bearing, m: r.m, landClass: r.value });
    edgeEl.hidden = false;
    replaceBorder();
    if (!ringMark) nearby.loadRingMark(edgeMark).then((v) => { ringMark = v; replaceBorder(); }, () => {});
  }

  // ⚠ **`draw()` の外から、⚠ 印だけ置き直す口。**
  //   ⚠ **答えは `draw()` と別の時計で返ってくる**ので、⚠ そのとき `left` / `top` を持っていない。
  //   ⚠ **`draw()` が控えた `viewport` から読む**（⚠ 計算し直さない）。
  const replaceBorder = () => placeBorder(viewport.left, viewport.top, viewport.w, viewport.h);

  // 見出しと 2 行目。問いへの近さ順（answer.js の lines が字を決める）。
  //   ここでは字を書かない。何を渡すかだけ決める（.claude/rules/domain.md）。
  //   明治期が来ていないうちは描かない。描くと、来た瞬間に見出しが差し替わる。
  //   実測 2026-08-31: 明治期は地形分類の 0〜30ms 後。待っても、待ち時間はほぼ増えない。
  const currentAnswer = { landform: null, meiji: undefined, nearestWater: null, isCoarseClass: false, hasRead: false, cannotIssue: "" };
  // いまの見かたの答え。まだ分からなければ null。
  function composeAnswer() {
    const m = currentMode, say = (head, ending = "") => ({ label: "", head, ending, sub: "", note: "" });
    const photo = KonjakuWords.photo({ failedCount: null });
    if (m === "photo" && era) return { ...say(KonjakuAnswer.photoNow({ label: era.label })), sub: era.sub || "" };   // 狭い幅では、年代の帯が言うので出さない（top-later.css）
    if (m === "photo") return mode.photo.state === KonjakuModes.UNREACHABLE ? say(photo.heading, photo.ending) : null;
    if (m === "meiji") return currentAnswer.meiji === undefined ? null : KonjakuAnswer.meijiLines(currentAnswer.meiji, currentAnswer.nearestWater);
    if (currentAnswer.cannotIssue) return m === "land" ? KonjakuAnswer.landformGap(currentAnswer.cannotIssue) : currentAnswer.meiji === undefined ? null : KonjakuAnswer.linesWithoutLandform(currentAnswer.cannotIssue, currentAnswer.meiji);
    if (!currentAnswer.landform) return null;
    if (m === "land") return KonjakuAnswer.landLines(currentAnswer);
    return currentAnswer.meiji === undefined ? null : KonjakuAnswer.lines(currentAnswer, { shouldIncludeClassName: true });
  }
  // 「近く」の答え。番号を選んでいるときは、ふつうの場所と同じ答えを出す。
  function showNearbyAnswer() {
    const text = currentMode === "near" ? nearby.answer() : null;
    if (text === null) return false;
    glossEl.replaceChildren(text); isUnreadInHead = false; glossEl.classList.remove("ans--cut");
    glossSrcEl.hidden = subEl.hidden = glossNoteEl.hidden = true;
    if (!nearby.isLoading() && !currentAnswer.hasReadNearby) { currentAnswer.hasReadNearby = true; announce(text); }
    return true;
  }
  function drawAnswer() {
    if (showNearbyAnswer()) return;
    const ofMode = mode && composeAnswer();
    // 見かたを替えたときに、前の見かたの答えを残さない
    const { label, head, sub, note, canTruncate = false, shownNames, ending = "", failed: hasFailed = false } = ofMode || { label: "", head: KonjakuAnswer.MAP.loading, sub: "", note: "" };
    glossSrcEl.textContent = label;
    glossSrcEl.hidden = !label;
    // 「でした」の途中で折り返さない。字の並びは変わらない。
    glossEl.replaceChildren(head.slice(0, head.length - ending.length)); isUnreadInHead = hasFailed;
    if (ending) {
      const b = document.createElement("span");
      b.className = "ans__end"; b.textContent = ending;
      glossEl.append(b);
    }
    glossEl.classList.toggle("ans--cut", canTruncate);
    subEl.textContent = sub;
    subEl.hidden = !sub;
    // 答えの限界。字は answer.js が持つ（ここでは書かない）。
    glossNoteEl.textContent = note;
    glossNoteEl.hidden = !note;
    if (ofMode && !currentAnswer.hasRead && !(isPhotoMode() && era)) {   // 写真は、出したときに「写真を合わせる」が読む
      currentAnswer.hasRead = true; announce([head, sub].filter(Boolean).join("。")); }
    if (shownNames && currentAnswer.landform) drawWhySources(new Set(shownNames));
  }

  // 「なぜそう言える？」の表。どの資料が、何と言ったか。広い幅だけに出す（狭い幅は「くわしく」で確かめる）。
  //   答えに出した区分名も、ここでは出す（Owner 判断）。出した は、答えの板が字にした区分名。
  //   出典名は行の見出し（dt。answer.js の SOURCE が字を持つ）が名乗る。
  //   ⚠ ここに SOURCE の字を書かない。静的検査が「書き写している」と落とす（test/check/next.mjs ⑤）。コメントも読まれる。
  //   ⚠ 取れなかったときの 3 つの字は、これまでどおりそのまま出す（docs/adr/0056）。
  function drawWhySources(shownNames) {
    const { landform, entrySource } = KonjakuAnswer.WHY;
    nameEl.innerHTML = `<b>${esc(currentAnswer.landform)}</b>${landform}`;
    const m = currentAnswer.meiji;
    if (!m) return;
    meijiRow.hidden = false;
    // ⚠ **言い切れるのは「面の分類」だけ**（2026-10-03。`docs/adr/0109`）。
    //   ⚠ **線型（堤防）と、⚠ 読み取れなかったときは、⚠ 「○○ でした」と書かない。**
    if (m.kind !== "area") {
      // 線（堤防）は読めているので、理由の代わりに、描かれているとだけ言う。
      //   字を決めていない線なら、行を出さない。
      if (m.kind === "structure") {
        meijiEl.textContent = KonjakuAnswer.MEIJI_DRAWN[m.value] ?? "";
        meijiRow.hidden = !meijiEl.textContent;
        return;
      }
      const text = m.reason ? KonjakuAnswer.MEIJI_NONE[m.reason] : "";
      if (!text) { meijiRow.hidden = true; return; }
      meijiEl.innerHTML = `<span class="none">${esc(text)}</span>`;
      return;
    }
    meijiEl.innerHTML = `<b>${esc(m.value)}</b>${shownNames.has(m.value) ? entrySource : " でした"}`;
  }

  // 明治期の低湿地。地形分類とは別の出典で、別の答えを返す。
  //   同じ「旧水部」でも、明治期に何だったかは場所で変わる。そこが場所ごとの違いになる。
  //   3 つの状態を言い分ける。「取れなかった」と「無い」を混ぜない（docs/adr/0056）:
  //     資料そのものが無い       absent
  //     資料はあるが区分が無い   noClass
  //     読めなかった             unreachable
  //   字は answer.js の MEIJI_NONE が持つ。ここで書かない。
  //   見出しと「なぜそう言える？」の行で同じ字を使う。2 か所に別の字を持つと片方だけ古くなる。
  //
  //   取れなかったときは黙らない（2026-08-29。Owner 判断）。
  //     黙ると、行ごと消え、その地域の資料が無い場所と見分けられない。
  //     実際に踏んだ（2026-08-29）: 明治期のタイルを塞ぐと、行が静かに消え、
  //     利用者には何も起きなかったように見えた。
  //
  //   受け取るのは、ask() が投げた約束。ここでは取りに行かない（往復を 2 回直列にしない）。
  async function askMeiji(seq, promise) {
    meijiRow.hidden = true;
    const m = await promise;
    if (seq !== askSeq) return;
    // 字を描くのは drawWhySources の 1 か所（hidetzu/konjaku#362）。ここは状態だけ持つ。
    //   ⚠ 何に落とすかは land.js が決めている（掟 6。⚠ 前はここと deep.js の 2 か所にあった）
    currentAnswer.meiji = m;
    updateNearestWater();
    if (currentAnswer.cannotIssue === "absent" && m.reason === "unreachable") refuse(KonjakuAnswer.MAP.tryLater);   // 地形を読めないときは、もう言ってある
    drawAnswer();
    if (currentMode === "meiji") drawLegend();   // どれが「ここ」か
  }

  // 空中写真。どの年代が残っているかを言う。
  //   利用者役 3 名が「いつ陸になったか分からない」と言った。
  //   それには答えられない。写真の中身は見ないと決めた（見ると推定を実測のように見せる）。
  //   言えるのは「◯◯年の写真が残っている」まで。明治期の行と合わせて、挟みこむ。
  async function askPhoto(seq, promise) {
    photoRow.hidden = true;
    if (!isPhotoMode()) hideBar();
    await promise;
    if (seq !== askSeq) return;
    hideBar();
    // 残っていて、白紙でないものだけを押せるようにする（modes.js が選ぶ）。
    const { state, eras: remaining, unread: failedCount } = mode.photo;
    if (state !== KonjakuModes.OK) { syncPhoto(); if (isPhotoMode()) drawAnswer(); }
    // 字は words.js の 写真。読めなかったのか、無いのかも、渡した数でそこが言い分ける
    const text = KonjakuWords.photo({ remaining: remaining.length, failedCount: state === KonjakuModes.UNREACHABLE ? null : failedCount });
    if (!remaining.length) {
      photoRow.hidden = false;
      photoEl.innerHTML = `<span class="none">${esc(text.heading)}</span>`;
      return;
    }
    // 読めなかった年代は、チップに出ない。黙ると「残っていない」と読まれるので、数を言う（掟 §1）。
    //   全部読めたときは、行ごと出さない。
    erasMiss.textContent = text.others;
    erasMiss.hidden = !text.others;
    // 既定は地図。押されるまで写真は出さない。
    //   古い順。verify.js が時系列に並べ替えて返している。
    //   年は 2 行に割る（「1936」「–42」）。1 行だと 7 つが画面に収まらない。
    erasEl.hidden = false;
    erasEl.innerHTML = remaining.map((e) => {
      const m = String(e.label).match(/^(\d{4})(.*)$/);
      const top = m ? m[1] : e.label, lowerBound = m ? m[2] : "";
      return `<button type="button" class="era" data-era="${esc(e.id)}" aria-pressed="${e.id === era?.id}">`
        + `<span class="era__y">${esc(top)}</span>`
        + (lowerBound ? `<span class="era__t">${esc(lowerBound)}</span>` : "")
        + `</button>`;
    }).join("");
    for (const b of erasEl.querySelectorAll(".era"))
      b.addEventListener("click", () => {
        selectedEra = b.dataset.era;
        setEra(remaining.find((e) => e.id === selectedEra));
        guidance = ""; restate(); fitBar(); announce(KonjakuAnswer.photoNow(era));
      });
    syncPhoto();
  }

  // 年代を切り替える。写真を出すと、地図の意味が変わる。
  //   地形分類の色は消えるので、凡例も一緒に隠す（残すと、色の無い凡例になる）。
  //   何年代の写真を見ているかは、必ず字で言う。黙って絵だけ変えない。
  function setEra(e) {
    era = e ?? null;
    eraSince = Date.now();
    clearTimeout(eraLateTimer);
    if (era) eraLateTimer = setTimeout(drawEraNote, KonjakuPhoto.grace);
    // 読めなかったタイルは捨てる。draw() が作り直すので、同じ年代を押し直せば取り直せる。
    for (const [k, img] of photoLayer.image)
      if (KonjakuPhoto.failed(img)) { img.remove(); photoLayer.image.delete(k); }
    for (const b of erasEl.querySelectorAll(".era"))
      b.setAttribute("aria-pressed", String(b.dataset.era === era?.id));
    eraNote.hidden = !era;
    legendEl.hidden = !!era;
    if (!era) drawLegend(); else drawAnswer();
    draw();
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
  // URL には元から座標が入る（?ll=）。読む口も書く口も domain/place/url.js の 1 か所にある。
  //   ここは呼ぶだけ。同じ問いに答える実装を 2 つ持たない（CLAUDE.md §3）。
  //
  // 年代は送らない（2026-08-29。Owner 判断）。送るのは場所だけ。
  //
  // 送り方は 2 段。端末が持っている口をまず使い、無ければ写す。
  //   どちらも使えないことがある（古いブラウザ・安全でない接続）。そのときは黙らない。
  function shareUrl() {
    const q = KonjakuPlaceArg.placeLink(answerPoint, true);
    if (!q) return null;
    // ⚠ **共有から来たことが読めるように、⚠ 印を付ける**（2026-10-10。`docs/adr/0116`）。
    //   ⚠ **実測（2026-10-09・npm run gate）**: ⚠ **共有を押した 10 件に対し、
    //     ⚠ 場所つき URL で始まった訪問は 13 件で、⚠ そのうち 12 件が `direct`。**
    //   ⚠ **`direct` は「どこからも来ていない」の意味で、⚠ 成長に数えない**
    //     （⚠ こちらの作業と区別できないため）。⚠ **だから共有が効いたかを読めなかった。**
    //   ⚠ **SNS のアプリ内ブラウザは Referer を送らないことが多い。**⚠ **印が無いと direct に落ちる。**
    return location.origin + location.pathname + q;
  }

  function drawShare() {
    // 判定が出ていない場所は送らせない（開いた人が何も読めない）
    shareBtn.hidden = !hereName;
    // 深掘りの行き先にも、いまの場所を入れる。URL の組み立ては domain/place/url.js の 1 か所
    const q = KonjakuPlaceArg.placeLink(answerPoint);
    //   判定が読めなくても出す（読み物の側が、読めた資料だけで答える）。隠すのは、場所がまだ無いときだけ。
    deepLink.href = "./deep" + q;
    deepLink.hidden = !q;
  }

  // 押したあとに何が起きたかを、必ず字で言う（docs/adr/0026）。
  //   共有シートを閉じただけなら、失敗ではない。「やめた」と「壊れた」を混ぜない。
  const shareLabel = shareText.textContent;
  let shareTimer = null;
  function sayShare(text) {
    shareText.textContent = text; announce(text);
    clearTimeout(shareTimer);
    shareTimer = setTimeout(() => { shareText.textContent = shareLabel; }, 2600);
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
  // 散歩を中断せずに興味を残し、家に帰ってから続きを見る（docs/adr/0064）。
  //   ここが持つのは置き方だけ。控えの形と距離の判定は saved-places.js の 1 か所にある。
  //
  // 置き場は端末の中だけ。どこにも送らない。別の端末では見られない。
  const store = (() => {
    try { const s = localStorage; s.getItem(KonjakuSaved.KEY); return s; }
    catch { return null; }   // プライベートモードなどで触れないことがある
  })();

  let saved = [];        // 控えの写し。正本は置き場にある（ほかのタブも書く）
  let storeOk = true;    // 控えの全体が読めたか。読めないことと、1 件も無いことは違う

  function loadSaved() {
    if (!store) { storeOk = false; saved = []; return; }
    const r = KonjakuSaved.load(store);
    storeOk = r.canWrite;
    if (r.canWrite) saved = r.list;   // 読めなかったときは、手持ちを捨てない
  }
  loadSaved();

  // 控えを変える。置き場を読み直して、変える分だけを当てる（saved-places.js の change。タブどうしで順番を待つ）。
  //   書けなかったら、手持ちも変えない。変えると、残っていないのに ★ と出る。
  //   返すのは "ok" ／ "cannotSave"（置き場が使えない・いっぱい・順番が来ない）／ "failed"（在る控えが壊れている）。
  async function changeSaved(change) {
    if (!store) return "cannotSave";
    const r = await KonjakuSaved.change(store, change);
    if (!r.list) { storeOk = false; return "failed"; }
    if (!r.ok) return "cannotSave";
    saved = r.list;
    return "ok";
  }

  // ほかのタブが控えを変えたら、印を合わせる。
  //   「戻る」で画面がそのまま返ってきたときは、しまわれていた間の知らせが届かないので、読み直す。
  const syncSaved = () => { loadSaved(); drawSave(); };
  addEventListener("storage", (e) => { if (e.key === KonjakuSaved.KEY || e.key === null) syncSaved(); });
  addEventListener("pageshow", (e) => { if (e.persisted) syncSaved(); });

  // 市区町村コードから名前を引く表。保存するときに一度だけ読む。
  //   一覧を開くたびには読まない（控えに名前ごと書いてある）。
  //   作るのは scripts/build-muni.mjs。重なる名前にだけ都道府県が足してある。
  let muniP = null;
  function muniTable() {
    // 取りに行くのは static-json.js の 1 か所（hidetzu/konjaku#99）。時間切れもそこが持つ。
    if (!muniP) muniP = KonjakuStatic.fetchFile("./data/muni.json").then((r) => {
      if (r.state !== "ok") { muniP = null; return null; }
      return r.data;
    });
    return muniP;
  }

  // 座標から場所の名前を聞く。国土地理院の口。
  //   保存する瞬間に 1 回だけ呼ぶ。地図を動かすたびには呼ばない。
  //   取れなくても保存は止めない。名前が無いだけで、戻る先の座標は残る。
  //   これが要る理由: 同じ区分の場所は説明文がまったく同じになる。
  //     豊洲も浦安も「かつて水面で、その後陸地にされた土地」で、一覧で見分けられない
  //     （利用者役 3 名中 2 名が指摘。2026-08-29）。
  //   町名だけでも足りない。「猫実」が浦安だと分からない（同 1 名）。市区町村を添える。
  //   どちらか片方しか取れないこともある。取れたほうだけ返す。
  async function askName({ lon, lat }) {
    let town = null, muni = null;
    try {
      const u = `https://mreversegeocoder.gsi.go.jp/reverse-geocoder/LonLatToAddress?lat=${lat}&lon=${lon}`;
      const r = await fetch(u, { signal: AbortSignal.timeout(Konjaku.TIMEOUT_MS) });
      if (!r.ok) return null;
      const j = await r.json();
      const nm = j?.results?.lv01Nm;
      // 「-」は地理院が「町名が無い」ときに返す字。名前として出さない
      if (typeof nm === "string" && nm && nm !== "-") town = nm;
      const cd = j?.results?.muniCd;
      if (cd) {
        const t = await muniTable();
        muni = t?.muni?.[String(cd)] ?? null;
      }
    } catch { return null; }
    if (!town && !muni) return null;
    // 住所の順に並べる。片方しか無ければ、あるほうだけ
    return [muni, town].filter(Boolean).join(" ");
  }

  // いまの地点が保存されているか。ボタンの見た目はここだけで決める。
  function drawSave() {
    KonjakuStar.render();   // 上の帯の件数
    if (said && !isAtPin(saidPoint)) say(null);   // 前の場所で保存した・外した、を残さない
    // 狭い幅では、場所を選んだらいつも出す。区分が無い所も、読めない所も、答えを待つあいだも、場所は残せる
    //   開いたままの地図（場所をまだ選んでいない）には出さない。広い幅は、区分が出てから
    const isShown = isNarrow ? heightMode !== "map" || entrySource !== "default" : !!hereName;
    saveBtn.hidden = !isShown;
    if (!isShown) return;
    placeSave();
    const hit = KonjakuSaved.findAt(saved, savePoint());
    saveBtn.setAttribute("aria-pressed", String(!!hit));
    saveMark.textContent = hit ? "★" : "☆";
    // 1 行が、いまの控えと食い違ったら消す（ほかのタブで外された・保存された・読めるようになった）
    //   外したあとは、その場所がまた在るかで見る。50m 以内にもう 1 件在ると、印は ★ のまま
    const isGone = wasRemoved ? !KonjakuSaved.findAt(saved, wasRemoved.rec) : !hit;
    const matches = { done: hit, removed: isGone, cannotSave: isGone, cannotRemove: hit, failed: !storeOk };
    if (said && !matches[said]) say(null);
  }

  // 押した直後の 1 行。何が起きたかと、次にできることを 1 つだけ言う。
  //   場所を変えるか、次に押すまで出しておく（時間では消さない。読み終わる前に消える人がいる）。
  let said = null;     // null ／ KonjakuAnswer.SAVE の "done" "removed" "cannotSave" "cannotRemove" "failed"
  let saidPoint = null;  // その 1 行が、どの場所の話か
  let wasRemoved = null;     // 戻すための控え { rec, next }。この画面が開いている間だけ持つ
  //   控え は、「元に戻す」で戻すもの。渡したときだけ、その口が出る。
  function say(outcome, undoRecord = null) {
    const S = KonjakuAnswer.SAVE;
    // 押したところごと消えるので、行き先を失わせない
    if (did.contains(document.activeElement)) saveBtn.focus({ preventScroll: true });
    said = outcome; wasRemoved = undoRecord;
    if (!outcome) { did.replaceChildren(); return; }
    const text = document.createElement("span");
    text.textContent = S[outcome];
    did.replaceChildren(text);
    if (outcome === "done" || undoRecord) {
      const control = document.createElement(undoRecord ? "button" : "a");
      control.className = "did__go";
      if (undoRecord) { control.type = "button"; control.textContent = S.restore; control.addEventListener("click", undo); }
      else { control.href = "./saved"; control.classList.add("did__go--list"); control.textContent = S.viewLink; }
      did.append(control);
    }
  }

  // 外したときの控えを、時刻も町名もそのまま戻す。新しい保存ではないので、数えない。
  //   戻せなかったら、控えは持ったまま。もう一度押せる。
  async function undo() {
    if (isSaving) return;
    const undoRecord = wasRemoved;
    isSaving = true;
    const r = await changeSaved((list) => KonjakuSaved.putBack(list, undoRecord.rec, undoRecord.next)).finally(acceptPress);
    if (r === "ok") say(null); else say(r, undoRecord);
    drawSave();
  }

  // 保存したあとに届いたものを、その場所の控えに書き足す。別の場所の控えには書かない。もう在るものも替えない。
  //   届かなくても保存は残る。待つあいだに、外されたり、ほかのタブで入ったりする。
  async function fillSaved(point, more) {
    const lacks = (r) => isSamePoint(r, point) && Object.keys(more).some((k) => !r[k]);
    const fill = (r) => ({ ...r, ...Object.fromEntries(Object.entries(more).filter(([k]) => !r[k])) });
    await changeSaved((list) => (list.some(lacks) ? list.map((r) => (lacks(r) ? fill(r) : r)) : list));
    // 外しているあいだに届いたら、戻すほうに書き足す（捨てると、戻したときに名前が無い）
    if (wasRemoved && lacks(wasRemoved.rec)) wasRemoved.rec = fill(wasRemoved.rec);
  }
  // 控えに残す、土地の区分と明治期の区分。
  //   言えないときは、何も付けない
  // ⚠ **明治期は、⚠ 見出しが「○○ でした」と言い切れたときだけ控える**（面の分類。`docs/adr/0109`）。
  //   ⚠ **線型・読めなかった・まだ来ていないは、控えない**（⚠ 「無い」とは言わない。`docs/adr/0122`）。
  const groundRecord = (value) => (value ? { value, gloss: KonjakuWords.groundGloss(value) } : {});
  const meijiRecord = (m) => (m?.kind === "area" && m.value ? { meiji: m.value } : {});
  async function fillGround(point) {
    const a = asked && isSamePoint(asked.point, point) ? asked
      : { landform: parts.landform(point).catch(() => null), meiji: parts.meijiAnswer(point) };
    const [v, m] = await Promise.all([a.landform, a.meiji.catch(() => null)]);
    const more = { ...groundRecord(v?.value), ...meijiRecord(m) };
    if (Object.keys(more).length) await fillSaved(point, more);
  }

  let isSaving = false;   // 書けるまで、次の押しを受けない。印がまだ変わっていないので、2 回目も「足す」になる
  const acceptPress = () => { isSaving = false; };   // 例外が出たときも呼ぶ。押せないまま残さない
  saveBtn.addEventListener("click", async () => {
    if (isSaving) return;
    const point = savePoint(), isShown = isAnswerShown();
    const hit = KonjakuSaved.findAt(saved, point);
    const rec = hit ? null : { ...point, name: null, value: null, meiji: null, gloss: "",
      ...(isShown && { ...groundRecord(hereName), ...meijiRecord(currentAnswer.meiji) }), at: Date.now() };
    // 足すか外すかは、押した人が見ていた印で決める。当てる先は、いまの控え。
    let disappeared = null;   // 外したもの。手持ちではなく、いまの控えから取る（町名がほかのタブで入ることがある）
    isSaving = true;
    const result = await changeSaved((list) => {
      if (!hit) return KonjakuSaved.add(list, rec);
      const taken = KonjakuSaved.takeOut(list, point);
      disappeared = taken.undo;
      return taken.list;
    }).finally(acceptPress);
    // 言うのは、書けたと分かってから。
    // ⚠ **先に書いて、先に描く。**⚠ **名前を待たない。**
    //   ⚠ **散歩中は、押してすぐ画面を閉じる。**⚠ 待ってから書くと、⚠ 閉じた時点で消える。
    //   ⚠ **前は地名の応答を待ってから書いていた**（⚠ 待つあいだの書き込み 0 回・描き直し 0 回。
    //   ⚠ コメントだけが「先に足して、先に描く」と言っていた）。
    //   控えが壊れて読めないときと、書けないときは、印を変えない（端末の中が変わっていない）。
    saidPoint = point;
    if (result === "ok" && !isAtPin(saidPoint)) { /* 順番を待つあいだに場所が変わった。別の場所の下で「保存しました」と言わない */ }
    else if (result === "failed") say("failed");
    else if (!hit) say(result === "ok" ? "done" : "cannotSave");
    else if (result !== "ok") say("cannotRemove");
    else if (disappeared) say("removed", disappeared);
    else say(null);   // ほかのタブで、先に外されていた
    drawSave();
    if (!rec || !saved.includes(rec)) return;   // 外した・足せなかった・ほかのタブで先に保存されていた
    // ⚠ **足したときだけ数える**（⚠ 外したときは数えない）。⚠ **場所は送らない。**
    parts.track("save_place");
    if (!isShown || currentAnswer.meiji === undefined) fillGround(point);
    const nm = await askName(point);
    if (nm) await fillSaved(point, { name: nm });
  });


  layoutAim();   // 最初の 1 回。ResizeObserver は非同期で来るので、ここで先に測る

  // ---- 動かす ----
  let idle = null;
  // すべる = 押した所まで、すべらせる距離 { x, y }。無ければ、すぐ移す。「動きを減らす」設定のときも（見るのは top-later.css）
  function moved(glideTo = null) {
    cancelGlide();
    if (glideTo && getComputedStyle(map).getPropertyValue("--slide").trim() !== "0") { glide = { ...glideTo, begin: performance.now(), number: 0, fraction: 1 }; startGlide(); }
    memorize();
    isPending = true;
    guidance = ""; restate(); drawSave();
    draw();
    searchLater();
  }
  const searchLater = () => { clearTimeout(idle); idle = setTimeout(ask, 350); };   // ⚠ 動かしている間は調べない
  // data-sliding は、すべっている印。検査が、着くのを待つ
  const cancelGlide = () => { if (glide) cancelAnimationFrame(glide.number); glide = null; delete map.dataset.sliding; };
  function startGlide() {
    map.dataset.sliding = "";
    glide.number = requestAnimationFrame(() => {
      if (remainingRatio()) startGlide(); else cancelGlide();
      draw();
    });
  }
  // 触られたら、そこで止める。引いたか別の所を押したら、止まった所から動かす。どちらでもなければ、続きをすべらせる。
  function stopGlide() {
    if (!glide?.number) return;
    const fraction = remainingRatio();
    cancelAnimationFrame(glide.number);
    Object.assign(glide, { number: 0, fraction });
    clearTimeout(idle);
    draw();
  }
  function resumeGlide() {
    if (!glide || glide.number) return;
    const { x, y, fraction } = glide;
    glide = { x: x * fraction, y: y * fraction, begin: performance.now(), number: 0, fraction: 1 };
    startGlide(); searchLater();
  }
  function fromStop() {
    if (!glide) return;
    const fraction = remainingRatio();
    cx += glide.x * fraction; cy += glide.y * fraction;
    cancelGlide();
  }
  // 引いたと見なす動き（px）。これより小さい動きは「叩いた」。
  //   指は置いて離すだけで数 px ぶれるので、広く取る。マウスはぶれないので狭く取り、
  //   少しだけ引く操作を残す。
  const dragDistance = (e) => (e.pointerType === "mouse" ? 4 : 10);
  let drag = null;   // 地図を触っている指（またはマウス）。1 本だけ
  function onDrag(e) {
    // 幅を超えるまでは動かさない。超えたら、触ったところからの分をまとめて動かす。
    if (!drag.wasDragged && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < dragDistance(e)) return;
    drag.wasDragged = true;
    fromStop();
    cx -= e.clientX - drag.x; cy -= e.clientY - drag.y;
    drag.x = e.clientX; drag.y = e.clientY;
    draw();
  }
  // 引き終わり。離したときも、途中で取り上げられたとき（pointercancel）も、同じ道を通る。
  //   取り上げられたときに何もしないと、地図だけ動いて、答えが前の場所のまま残る。
  //   元の位置へは戻さない。いま見えている所を調べる。
  function finish() {
    const { wasDragged } = drag;
    drag = null;
    if (wasDragged) { previousPress = null; entrySource = "map"; moved(); } else resumeGlide();
    return wasDragged;
  }
  // 地図に出ている印。「ここ」の点と札は、見えている大きさだけを押せる広さにする（すぐ横の地面も選べるように）。
  const visibleMarks = () => [...markSpots().map((r) => ({ kind: "ここ", x: (r.left + r.right) / 2, y: (r.top + r.bottom) / 2, width: r.right - r.left, height: r.bottom - r.top })),
    ...nearby.marks(), ...(ringMark?.marks() ?? [])];
  // 碑か境目なら、板のその行を選んで見せる。「ここ」は動かさない。
  function selectMark(mark) {
    if (mark.kind === "ここ") { raise(); return; }
    if (isNarrow && heightMode !== "more") switchHeight("more");
    const isNearMode = currentMode === "near", row = isNearMode ? nearby.selectRow(mark.id) : edgeEl;
    if (!isNearMode) edgeEl.setAttribute("aria-current", "true");
    announce(row.innerText);
    // 送るのは板。背の低い広い画面だけは、見かたのボタンごと送る（top-wide.css）。広い幅は、下に留めた 3 つのボタンの上までが見える所
    const scroller = getComputedStyle(card).overflowY === "visible" ? stacked : card, { top: top, bottom } = scroller.getBoundingClientRect();
    const lowerBound = isNarrow ? bottom : saveBtn.parentNode.getBoundingClientRect().top, r = row.getBoundingClientRect();
    if (r.top < top || r.bottom > lowerBound) scroller.scrollTop += r.top - top - Math.max(0, (lowerBound - top - r.height) / 2);
  }
  const pressedMark = (e) => { const m = map.getBoundingClientRect(); return KonjakuTap.identifyPress({ x: e.clientX - m.left, y: e.clientY - m.top }, visibleMarks()); };
  // 出典の押せる広さは、見えている札より上へ広い。そこに見えている印を押したら、出典を開かず、印を押したことにする。
  attrib.querySelector("summary").addEventListener("click", (e) => {
    if (!e.detail || attrib.open || e.target.closest(".attrib__box")) return;   // detail 0 は、キーボードの押し
    const mark = pressedMark(e);
    if (!mark) return;
    e.preventDefault();
    previousPress = { x: e.clientX, y: e.clientY, t: e.timeStamp };   // 地図の外の押しなので、ここで覚える。続けて 2 回押したとき、2 回目で出典を開かない
    if (mark.kind === "stop") document.elementsFromPoint(e.clientX, e.clientY).find((el) => el.closest(".near-mark"))?.closest(".near-mark").click();
    else selectMark(mark);
  });
  // 叩いた所を選ぶ。その所が「ここ」の印の下へ来る。
  function tap(e) {
    // 印の上は、行き先ではない。叩いても動かさない。
    const m = map.getBoundingClientRect(), mark = pressedMark(e);
    if (mark) { selectMark(mark); return; }
    fromStop();
    const x = e.clientX - (m.left + m.width / 2), y = e.clientY - (m.top + aimY);
    cx += x; cy += y;
    entrySource = "map"; moved({ x: -x, y: -y }); raise();
  }
  // 2 本目が触れたら、つまむ操作。地図はそこで止める。止めないと、つまむたびに場所が動く。
  //   2 本目は、地図に重なる部品に乗ることがある。部品が押しを止めても気づくように、いちばん外で、先に受ける。
  addEventListener("pointerdown", () => { if (drag) finish(); }, true);
  // 続けて 2 回押しても、1 回と同じ（見分けは tap.js）。1 回目で地図が動き、板も出るので、同じ所の 2 回目は、別の場所や板のボタンに当たる。
  let previousPress = null, isSecond = false;
  // 指の押しでは、離したあとに、そのとき指の下に在る物へ click が届く。地図の印を押して板が上がると、同じ押しが板のボタンに当たる。
  //   地図が受け終えた押しの click は、どこにも渡さない。次の押しが始まったら、忘れる。
  let isTakenByMap = false;
  addEventListener("pointerdown", (e) => {
    if (!e.isPrimary) return;
    isTakenByMap = false;
    const press = { x: e.clientX, y: e.clientY, t: e.timeStamp };
    isSecond = KonjakuTap.isRepeat(previousPress, press);
    if (!isSecond) previousPress = map.contains(e.target) ? press : null;
  }, true);
  addEventListener("click", (e) => { if ((isSecond || isTakenByMap) && e.detail) { e.preventDefault(); e.stopPropagation(); } }, true);   // detail 0 は、キーボードの押し
  map.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    if (!e.isPrimary) return;
    // メニューや文字盤を閉じるために地図を叩くことがある。そのときは場所を変えない。
    //   引くのは、いままでどおり効く。マウスには文字盤が無いので、検索欄は見ない。
    const isToClose = !!document.querySelector(".menu[open], .theme[open]")
      || (e.pointerType !== "mouse" && document.activeElement === q);
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, wasDragged: false, isToClose };
    map.setPointerCapture(e.pointerId);
    stopGlide();
  });
  map.addEventListener("pointermove", (e) => { if (e.pointerId === drag?.id) onDrag(e); });
  map.addEventListener("pointerup", (e) => {
    if (e.pointerId !== drag?.id) return;
    onDrag(e);
    const { isToClose } = drag;
    if (finish() || isSecond) return;
    isTakenByMap = true;
    if (isToClose) q.blur(); else tap(e);
  });
  map.addEventListener("pointercancel", (e) => { if (e.pointerId === drag?.id) finish(); });
  addEventListener("resize", draw);

  // 重ねると名が出る。大事なことは、板と一覧が言う。ここは、同じ字をもう 1 度見せるだけ。
  mapHint = createMapHint(map, {
    isEnabled: () => !isNarrow, getView: () => [viewport.left, viewport.top, viewport.w, viewport.h, currentMode, era?.id].join(),
    getMarks: visibleMarks, getObstacles: () => [...markSpots(), ...boxes(floating)],
    describeMark: (mark) => (mark.kind === "ここ" ? null : currentMode === "near" ? nearby.describeMark(mark) : { name: edgeText.textContent }),
    colorNameAt: ({ x, y }) => (isPainted && paintTarget() && !era ? paintedNameAt(viewport.left + x, viewport.top + y) : ""),
  });

  // 矢印キー。地図そのものを選んでいるときだけ（板のボタンや、地図の番号の上では動かさない）。
  //   押しているあいだは地図だけを動かし、離したら、引き終わりと同じ道を通る。調べるのは止まってから 1 回。
  const heldArrows = new Set();
  map.addEventListener("keydown", (e) => {
    const step = e.target === map && !isNarrow && !e.ctrlKey && !e.altKey && !e.metaKey && KonjakuTap.arrowStep(e.key);
    if (!step) return;
    e.preventDefault();
    heldArrows.add(e.key); map.dataset.keys = "";
    clearTimeout(idle); fromStop();
    cx += step.x; cy += step.y;
    draw();
  });
  const releaseArrow = (key) => { if (heldArrows.delete(key) && !heldArrows.size) { entrySource = "map"; moved(); } };
  addEventListener("keyup", (e) => releaseArrow(e.key));
  map.addEventListener("blur", () => { delete map.dataset.keys; for (const key of heldArrows) releaseArrow(key); });
  map.addEventListener("pointerdown", () => { delete map.dataset.keys; });

  // ---- 現在地 ----
  // ⚠ **起動直後に求めない。**⚠ **押したときに求める**（`docs/adr/0046`）。
  $("here").addEventListener("click", () => {
    if (!navigator.geolocation) {
      refuse("この端末では現在地を使えません");
      return;
    }
    refuse("いまいる場所を調べています");
    navigator.geolocation.getCurrentPosition(
      (p) => {
        cx = lon2px(p.coords.longitude); cy = lat2px(p.coords.latitude);
        entrySource = "here"; isFromMemory = false; moved(); raise();
      },
      // ⚠ 出ている答えは消さない（Owner 判断）。消すと画面が空になる。
      //   かわりに、いま出ているのがどこかを、その場で言い直す。
      //   前は「現在地を使えませんでした」とだけ出て、豊洲の答えが残っていた。
      //   断りだけ読むと、残っている答えが現在地のものに読める。
      refuseLocation,
      { enableHighAccuracy: true, timeout: 10000 });
  });

  // ---- 住所検索 ----
  const finder = KonjakuGsiAddressSearch.createGsiAddressSearch();
  // 返事は、頼んだ順に届くとは限らない。返すのは「まだ、いまの検索か」。次を頼んだか、欄の字が送った字と違えば、違う
  //   字が入った合図（input）では見分けない。変換を確定した合図が、同じ字のまま、頼んだあとに届くことがある
  let searchSeq = 0;
  const startSearch = (query) => { const seq = ++searchSeq; return () => seq === searchSeq && q.value.trim() === query; };
  // 検索が最後に出した断り。次の検索で消すのは、これだけ。現在地や地形を読めなかった断りは残す
  let searchNote = "";
  const refuseSearch = (text) => { refuse(text); searchNote = text; };
  $("find").addEventListener("submit", async (e) => {
    e.preventDefault();
    const s = q.value.trim();
    if (!s) return;
    const isCurrent = startSearch(s);
    hits.hidden = true;
    if (kickNote.textContent === searchNote) refuse("");
    // 取りに行くところだけを包む。
    //   前は描くところまで同じ try の中にあり、こちらのコードが落ちても
    //   「通信できません」と出ていた。押し直しても直らないのに、待てば直るように読める。
    //   実際に踏んだ（2026-09-01）: places() の返りを取り違えただけで、
    //   画面は「通信できません」と言った。こちらの都合を、回線の都合のように言わない。
    let list = null;
    try {
      list = await finder.search(s);
    } catch (err) {
      if (isCurrent()) refuseSearch(KonjakuGsiAddressSearch.whyOf(err));
      return;
    }
    if (!isCurrent()) return;
    if (!list.length) {
      refuseSearch("その名前では見つかりませんでした");
      return;
    }
    // 地理院の住所検索は関連度で返さない。都道府県コードの昇順（北→南）で返る。
    //   実測（2026-09-01）: 「新宿」は東京都新宿区が 12 番目で、先頭 8 件に入らない。
    //   「渋谷」は 3 番目、「銀座」「梅田」は 4 番目。先頭を選ぶと必ず別の土地に着く。
    // 並べ替えは source/place/search.js が持つ。応答の 4 フィールドだけで決める。
    //   外へのリクエストは増やさない（1 検索 1 リクエストのまま）。
    // places() は { rows, pick } を返す。配列ではない。
    const items = KonjakuPlaces.places(list, s, 8).rows;
    hits.innerHTML = items.map((r, i) =>
      `<li role="option"><button type="button" data-i="${i}">${esc(r.title)}</button></li>`).join("");
    hits._list = items;
    hits.hidden = false;
  });
  hits.addEventListener("click", (e) => {
    const b = e.target.closest("button[data-i]");
    if (!b) return;
    // source/place/search.js が返す行は ll（[lon, lat]）を持つ。応答の生の形ではない。
    const row = hits._list?.[+b.dataset.i];
    const point = row?.ll && createPoint({ lon: row.ll[0], lat: row.ll[1] });
    if (!point) return;
    cx = lon2px(point.lon); cy = lat2px(point.lat);
    // 選んだ候補の字を、窓へ戻す。
    //   前は打った字のままだった（実測 2026-09-06・本番: 「静岡市」と打って
    //   「静岡市役所」を選んでも、窓は「静岡市」のまま。地図だけが市役所へ動いた）。
    //   窓の字といまの場所が食い違うと、もう一度 Enter を押したときに
    //   選んだはずの場所ではなく、8 件の一覧へ戻る。
    //   字はここで作らない。候補に出ていたものを、そのまま入れる。
    if (row.title) q.value = row.title;
    entrySource = "search";
    hits.hidden = true; q.blur(); moved(); raise();
  });

  // ---- 計測 ----
  //   ⚠ **何を送るかは `measure.js` が決める。**⚠ ここは「いつ起きたか」だけ。
  //   ⚠ **座標も町名も送らない**（`docs/adr/0102`）。
  parts.track("page_load", { page: "map" });

  if (currentMode !== "map") switchMode(currentMode);
  switchHeight(heightMode);
  restate();
  if (heightMode !== "map") showLoading();
  ask();
};

export { start };
globalThis.KonjakuTop = { start };   // globalThis から引いている側（計算と静的の検査）のための橋
