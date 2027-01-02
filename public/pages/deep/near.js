// くわしく画面の「近く」── 災害の碑、いまの街の写真へのリンク、土地の境目。
//   動かない地図に、碑の番号と、境目の印を付ける。狭い幅では、小さい地図に、全部が入るまで引く。幅が替われば、形に合わせて描き直す。
//
//   碑があることと、この場所が被災したことは別。だから断りを必ず添える。
//     碑が 1 つも無いときも黙らない。
//   地形分類が無い土地では、境目は何も言わない（できないことから書き始めない）。
//   災害の名は、出典の字をそのまま出す。年を 1 つに丸めない（「(1884、他)」もある）。
//   距離は、選んだ場所から測っている。「現在地から」とは言わない。
//
// 渡された答えを描くだけで、頼まない。何度呼んでも、いちばん新しい答えだけが残る。
import { arrangeNearby } from "../../application/nearby/arrange-nearby.js";
import { latitude, longitude } from "../../domain/point/geo.js";
import * as KonjakuNearMap from "../../map/map-range.js";
import * as KonjakuAnswer from "../../text/answer.js";
import { toBorderMessage, toMonumentMessage, toNearJump, toStreetViewUrl } from "../../text/deep-words.js";
import { formatMessage } from "../../text/format-message.js";

const TILE = 256;
// 地図に映す広さ（縮尺の画素）。margin は、印を縁から離す幅
const MAP_SIZE = { wide: { width: 1080, height: 450, margin: 24 }, small: { width: 480, height: 360, margin: 44 } };
const SIDE_REM = 2;   // 読み物の左右の余白。多めに見て、番号が重ならないようにする
const BORDER_MARK = "境";
const textOf = (message) => formatMessage(message, "ja");

/** root は読み物の器。layBase は、地図に敷く下地を返す関数。readingWidth は、読み物の幅。say・createMap は、読み物の節が一緒に使う道具 */
const createNearSection = (root, { layBase, readingWidth, say, createMap }) => {
  const $ = (id) => root.querySelector(`#${id}`);
  const nearSec = $("nearSec"), nearLead = $("nearLead"), nearEl = $("near"), nearMap = $("nearMap"), nearItems = $("nearItems"), monLead = $("monLead"), nearFrom = $("nearFrom");
  const streetLink = $("streetLink"), borderPart = $("borderPart"), borderLine = $("borderLine"), borderNote = $("borderNote");
  streetLink.textContent = textOf({ key: "street.link" }); $("streetNote").textContent = textOf({ key: "street.note" });

  let lastGiven = null, shown = null;   // shown は、出ている地図と、その形
  readingWidth.watch(() => { if (lastGiven && !nearSec.hidden) renderPlaces(lastGiven); });

  /** border は境目の答え。読めなかったときは null。hasTown は、街の立体が代わりに出ているか。そのときは、地図も最初の 1 文も出さない。返すのは、いちばん上の行の字 */
  const renderPlaces = (given) => {
    const { point, border: answer, monuments, radius, isLandformUnread, hasTown = false } = given;
    lastGiven = given;
    const B = KonjakuAnswer.BORDER, border = answer?.value ?? null, isSmall = !readingWidth.isWide(), size = MAP_SIZE[isSmall ? "small" : "wide"];
    const zoomOf = (stepsBack) => layBase().zoom - stepsBack;
    const { monuments: listed, map } = arrangeNearby({ border, monuments: monuments.value ?? [], isSmall,
      fitPoints: !hasTown ? (points, stepsBack) => { const zoom = zoomOf(stepsBack); return { ...KonjakuNearMap.fitPlaces(point, points, { ...size, zoom }), zoom }; } : null });
    nearMap.hidden = !map;
    if (map) drawMap(map, size); else { nearMap.replaceChildren(); shown = null; }
    if (!hasTown) say(nearLead, listed[0] ? textOf(toMonumentMessage(listed[0])) : "");
    nearItems.replaceChildren(...listed.map((item, i) => surroundingRows(item, map?.marks.some(({ number }) => number === i + 1) ? i + 1 : null)));
    nearEl.hidden = !listed.length;
    say(monLead, monuments.state === "unreachable"
      ? KonjakuAnswer.MAP.monumentsUnreadable
      : !listed.length ? KonjakuAnswer.MONUMENT.absent({ rangeM: radius, asOf: monuments.asOf }) : KonjakuAnswer.MONUMENT_NOTE);
    streetLink.href = toStreetViewUrl(point);

    // 区分の境目であって、現地の見た目の境目ではない。読めなかったときは、そう言う。
    //   境目は足元の区分から測るので、足元の地形を読めなければ、境目も読めない（地図の「近く」と同じ）
    say(borderLine, border ? textOf(toBorderMessage(border)) : "");
    say(borderNote, border ? B.note : isLandformUnread || !answer || answer.state === "unreachable" ? B.failed : "");
    borderPart.hidden = borderLine.hidden && borderNote.hidden;
    say(nearFrom, [monuments.state === "unreachable" ? "" : KonjakuAnswer.MONUMENT.credit, border ? B.credit : ""].filter(Boolean).join("　"));
    nearSec.hidden = false;
    return hasTown ? null : toNearJump(listed[0]);
  };

  // 地図と、その上の印。碑に番号、境目に「境」。選んだ場所に近い印は、ずらして、元の場所と線で結ぶ。どちらへずらすかは、地図の計算が決める。
  //   映す所が同じなら、地図は替えず、印だけを置き直す
  function drawMap({ fit, marks }, { width, height }) {
    const { zoom, here } = fit, base = layBase(), key = [zoom, fit.x0, fit.y0, width].join();
    const center = { lon: longitude((fit.x0 + width / 2) / TILE, zoom), lat: latitude((fit.y0 + height / 2) / TILE, zoom) };
    if (shown?.key !== key || shown.base !== base) {   // 下地は、調べ直すと替わる
      shown = { key, base, map: createMap(center, { base: { ...base, zoom }, span: { width, height } }) };
      nearMap.style.aspectRatio = `${width} / ${height}`;
      nearMap.replaceChildren(shown.map);
    }
    // 地図の px で測る。広い形は、いちばん狭いときの大きさで見れば、広いときも重ならない。小さい形は、いまの幅で見る
    const rem = width / (readingWidth.isWide() ? readingWidth.WIDE_REM : readingWidth.remCount() - SIDE_REM);
    const gap = 1.5, toMapPx = (p) => [p.left / 100 * width, p.top / 100 * height], offset = (n) => `${(n * gap).toFixed(3)}rem`;
    const directions = KonjakuNearMap.placeNumbers(marks.map(toMapPx), toMapPx(here), { gap, labelSize: 1.75, rem, size: { width, height } });
    const createMark = (className, { left, top }, styles = {}) => {
      const mark = document.createElement("span"); mark.className = className;
      for (const [name, value] of Object.entries({ left: `${left}%`, top: `${top}%`, ...styles })) mark.style.setProperty(name, value);
      return mark;
    };
    const lines = marks.flatMap((mark, i) => (directions[i] ? [createMark("near__lead", mark, { width: `${(Math.hypot(...directions[i]) * gap).toFixed(3)}rem`, transform: `rotate(${Math.atan2(directions[i][1], directions[i][0]).toFixed(3)}rad)` })] : []));
    const numbers = marks.map(({ number, ...spot }, i) => {
      const [u, v] = directions[i] ?? [0, 0], mark = document.createElement("span");
      mark.className = "near__no"; mark.textContent = number ?? BORDER_MARK;
      mark.style.setProperty("--x", `calc(${spot.left}% + ${offset(u)})`); mark.style.setProperty("--y", `calc(${spot.top}% + ${offset(v)})`);
      return mark;
    });
    for (const mark of [...nearMap.children]) if (mark !== shown.map) mark.remove();
    nearMap.append(...lines, ...numbers, createMark("near__here", here));
  }

  // 碑 1 つ。名、方角と距離、災害の名と建立年。number は、地図の番号。地図に入らなければ null
  const surroundingRows = ({ subject, displacement: { distance: m, direction: bearing } }, number) => {
    const li = document.createElement("li"); li.className = "near__item";
    if (number) {
      const n = document.createElement("span"); n.className = "near__no"; n.textContent = number;
      li.append(n);
    }
    const bodyEl = document.createElement("div"); bodyEl.className = "near__body";
    const add = (cls, t) => { const p = document.createElement("p"); p.className = cls; p.textContent = t; bodyEl.append(p); return p; };
    const where = document.createElement("span"); where.className = "near__where"; where.textContent = KonjakuAnswer.BORDER.directionText({ bearing, m });
    add("near__name", KonjakuAnswer.withoutBreaks(subject.name)).append(where);
    add("near__line", KonjakuAnswer.MONUMENT.description(subject).join("。"));
    li.append(bodyEl);
    return li;
  };

  return { renderPlaces };
};

export { createNearSection };
globalThis.KonjakuNearSection = { createNearSection };   // globalThis から引いている側（計算の検査）のための橋
