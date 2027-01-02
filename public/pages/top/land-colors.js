// 地図画面の土地の色と、その意味。地形か明治期の色を地図に敷き、映っている区分の名を凡例と一覧に並べ、色の無いわけを言う。
//   どちらの色を出すか、凡例をどこに置くか、写真の上で隠すことは、画面が持つ。
import { arrangeColorRows, createPaintedLandforms, findOldWater, landCoverKeyAt, measurePaintedLandCovers } from "../../application/land/painted-land.js";
import * as KonjakuGeo from "../../domain/point/geo.js";
import * as KonjakuBasemap from "../../map/basemap.js";
import * as KonjakuHint from "../../map/hint.js";
import * as KonjakuAnswer from "../../text/answer.js";
import { esc } from "../../text/escape-html.js";
import { findLandCoverName, findLandformName } from "../../text/land-names.js";

const Z = KonjakuBasemap.ZOOM, TILE = KonjakuBasemap.TILE;
const NOTHING = { areas: [], unread: null, nameOf: () => null };

const paintShapes = (shapes) => (context, toPoint) => {
  for (const { color, geometry } of shapes) for (const polygon of KonjakuGeo.polygons(geometry)) {
    context.fillStyle = color; context.beginPath();
    for (const ring of polygon) {
      ring.forEach(([lon, lat], i) => { const { x, y } = toPoint({ lon, lat }); i ? context.lineTo(x, y) : context.moveTo(x, y); });
      context.closePath();
    }
    context.fill("evenodd");
  }
};
// 囲む四角は、初めて色に重ねたときに 1 度だけ求める。塗るときと、重ねることの無いスマホでは、求めない
const createShapeNames = (shapes) => {
  let named = null;
  return (x, y) => KonjakuHint.shapeNameAt({ lon: KonjakuGeo.longitude(x / TILE, Z), lat: KonjakuGeo.latitude(y / TILE, Z) },
    named ??= shapes.map(({ key, geometry }) => ({ name: findLandformName(key), geometry, bounds: KonjakuHint.boundsOf(geometry) })));
};

/**
 * @param {HTMLElement} root  凡例と一覧が在る所。凡例は、画面が置き場所を動かす
 * @param {object} ports
 * @param {HTMLElement} ports.map  地図の部品
 * @param {Function} ports.readLandforms
 * @param {Function} ports.readLandCovers
 * @param {() => { paint: "land" | "meiji" | null, hasNearMarks: boolean }} ports.readMode  いまの見かた
 * @param {() => string | null} ports.readHere  いまいる所の区分の名
 * @param {() => number} ports.readLimit  凡例に出せる数
 * @param {() => boolean} ports.isUnreadSaid  見出しが、もう「読めない」と言っているか
 * @param {() => void} ports.placeLegend  凡例を書く前に、いまの見かたの場所へ置く
 * @param {() => void} ports.onLandCovers  明治期の色を量り終えた
 */
const createLandColors = (root, { map, readLandforms, readLandCovers, readMode, readHere, readLimit, isUnreadSaid, placeLegend, onLandCovers }) => {
  const legend = root.querySelector("#legend"), list = root.querySelector("#sheet"), listRows = root.querySelector("#sheetList"), listNote = root.querySelector("#sheetState"), listClose = root.querySelector("#sheetClose"), card = root.querySelector("#card");
  const landforms = createPaintedLandforms(readLandforms);
  let laidKey = null, arrival = null;   // laidKey は、いま重ねている資料。arrival は、いま映っている所の返事。全部そろうまでは null
  let painted = NOTHING, isPainted = false, findName = null;   // isPainted は、塗り終えて量れたか。findName は、地図の画素 (x, y) の区分の名で、塗り終えたときだけ信じる
  let waterArea = null;

  // 凡例は、地図に映した物から数える
  const countLandforms = () => {
    const measured = landforms.measure(arrival);
    isPainted = !!measured;
    if (!measured) return;
    painted = { ...measured, nameOf: findLandformName }; findName = createShapeNames(measured.shapes);
    drawLegend();
  };
  const countLandCovers = () => {
    const measured = measurePaintedLandCovers(arrival);
    isPainted = !!measured;
    if (!measured) return;
    painted = { ...measured, nameOf: findLandCoverName };
    findName = (x, y) => KonjakuHint.pixelNameAt(x, y, measured.waterArea.tiles, (picture, spot) => findLandCoverName(landCoverKeyAt(picture, spot)));
    drawLegend();
    ({ waterArea } = measured);
    onLandCovers();
  };
  // 塗るのも、映っている所を読むのも、地図の部品。明治期の資料は、色も資料のまま
  const sources = {
    land: { colors: { key: "land", zoom: Z, opacity: "var(--paint-tone)", isBaseGray: false, readWithin: (bounds, { signal, onMap }) => landforms.readWithin(bounds, { signal,
      onMap: (answer) => onMap(answer.state === "ok" ? { ...answer, value: { bounds: answer.value.bounds, map: answer.value.shapes, paint: paintShapes(answer.value.shapes) } } : answer) }) }, count: countLandforms },
    meiji: { colors: { key: "meiji", zoom: Z, readWithin: readLandCovers, opacity: "var(--paint-tone)", isBaseGray: true }, count: countLandCovers },
  };
  const count = () => { if (arrival) sources[arrival.key].count(); else isPainted = false; };
  map.addEventListener("colors-arrive", ({ detail }) => { arrival = detail.state === "done" ? detail : null; count(); });

  // ---- 色の意味 ----
  // 割合は言わない。言わなければ嘘にならない。整備されていない所は、ここに入れない。土地の区分ではなく、データの状態だから
  const arrange = (limit) => {
    const here = readHere();
    return arrangeColorRows(painted.areas, { currentKey: painted.areas.find(({ key }) => painted.nameOf(key) === here)?.key ?? null, limit });
  };
  const toRows = (rows) => {
    const here = readHere();
    return rows.map(({ color, keys }) => { const names = keys.map(painted.nameOf); return `<li class="${names.includes(here) ? "here" : ""}"><i style="--paint:${color}"></i><span>`
      + names.map((name) => (name === here ? `<b>${esc(name)}<span class="here__mark">（ここ）</span></b>` : esc(name))).join("、") + "</span></li>"; }).join("");
  };
  const unreadNote = () => (readMode().paint === "meiji" ? KonjakuAnswer.meijiGapNote : KonjakuAnswer.landformUnread)(painted.unread === "part");
  function drawLegend() {
    // 読めなかった所があるなら、色の無い所と見分けられるように言う。見出しが同じことを言っていれば重ねない
    const note = painted.unread && !(painted.unread === "all" && isUnreadSaid()) ? `<li class="legend__miss">${esc(unreadNote())}</li>` : "";
    // 一覧を開いたまま動いたら、区分と「白い所は」を一緒に新しくする。塗っている途中は、どちらも前のまま
    if (!list.hidden && isPainted) { drawList(); explainBlank(); }
    if (readMode().hasNearMarks) return;   // 「近く」では、同じ所に印の説明を出す
    placeLegend();
    if (!painted.areas.length) { legend.innerHTML = note; return; }
    // 「ここ」の区分は必ず 1 つ目に入るので、自分の足元は必ず見える。入らない分は「ほか n 種を見る」に回る
    const { rows, restCount: rest } = arrange(readLimit());
    legend.innerHTML = toRows(rows) + note;
    // 「ほか n 種」は、凡例の終わりに置く。押せるものは、押せる見た目にする。
    if (rest > 0) {
      const li = document.createElement("li"), b = document.createElement("button");
      li.className = "legend__more"; b.type = "button"; b.className = "button button--plain"; b.textContent = `ほか ${rest} 種を見る`;
      b.addEventListener("click", openList);
      li.append(b); legend.append(li);
    }
  }

  // ---- この画面に映る土地の、全部の一覧 ----
  const drawList = () => {
    const text = toRows(arrange().rows);
    if (listRows.innerHTML !== text) listRows.innerHTML = text;
  };
  // 塗れていない画素があれば、一覧に書く。読めなかったタイルが在れば、そう言う。白いわけを、分類が無いこととは言い切れない。
  //   画素の読み返しは重い。塗るたびに読むと、引いたときに引っかかる。使うのは一覧だけなので、開いたときに読む。
  const explainBlank = () => {
    // 塗っている途中なら、塗り終えたときに呼ばれる。明治期の色の無い所は、分類の話ではない
    if (!isPainted) return;
    if (readMode().paint !== "land") { listNote.hidden = true; return; }
    if (painted.unread) { listNote.hidden = false; listNote.textContent = unreadNote(); return; }
    // 割合は言わない。言わなければ嘘にならない。
    listNote.hidden = map.measureUncolored() <= 0.02;
    listNote.textContent = listNote.hidden ? "" : "白い所は、まだ分類されていません";
  };
  const openList = () => {
    listNote.hidden = true;
    drawList(); explainBlank();
    list.hidden = false;
    listClose.focus();
  };
  // 一覧の中に居た人だけ、外へ戻す。戻る先の「ほか n 種」は、動いた先で消えていることがある
  const closeList = (returnFocus = legend.querySelector(".legend__more button")) => {
    const hadFocusInside = list.contains(document.activeElement);
    list.hidden = true;
    if (!hadFocusInside) return;
    if (returnFocus?.offsetParent) return returnFocus.focus();
    card.tabIndex = -1;
    card.focus();
  };
  listClose.addEventListener("click", () => closeList());
  addEventListener("keydown", (e) => { if (e.key === "Escape" && !list.hidden) { closeList(); e.preventDefault(); } });

  return {
    /** 色を敷く。範囲は、地図の部品が先に合わせている。同じ所の描き直しでは、読めなかった所だけを頼み直す。 @param {"land" | "meiji"} key */
    lay(key) {
      if (laidKey === key) map.reloadColors(); else { laidKey = key; map.show({ colors: sources[key].colors }); }
      count();
    },
    /** 色をしまう。写真の上に、いまの区分の色が残ると、その年代の判定に読める。 */
    hide() { laidKey = null; isPainted = false; arrival = null; map.show({ colors: null }); },
    /** 凡例と、数えた物を空にする。前の見かたの色を残さない。 */
    clear() { painted = NOTHING; isPainted = false; legend.replaceChildren(); },
    drawLegend,
    isPainted: () => isPainted,
    /** 映っている区分の名。 */
    names: () => painted.areas.map(({ key }) => painted.nameOf(key)),
    /** 塗った色の区分の名。塗り終えていないか、色が無ければ "" 。x・y は地図の画素 */
    nameAt: (x, y) => (isPainted ? findName(x, y) : ""),
    /** その答えの所から、いちばん近い昔の水面。言えなければ null */
    findWater: (found) => findOldWater(found, waterArea),
    isListOpen: () => !list.hidden,
    closeList,
  };
};

export { createLandColors };
