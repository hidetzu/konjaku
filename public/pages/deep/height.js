// くわしく画面の「土地」の先頭。ここを通る線の高さの 1 文と、グラフと、線を引いた動かない地図。線は、東西と南北。
//   1 文は、言い切れるときだけ。言えないわけが在れば、グラフの下の注が言う。
//   グラフの線の上に「ここ」の値が無いときは、「ここ」だけの標高を、字で言う。
//
// 東西は、渡された答えを描くだけ。南北は、押されてから頼む。描き直しても、選んだ向きは、そのまま。
import { toLineGraph } from "../../application/land/land-profile-graph.js";
import { defineLineGraph } from "../../components/line-graph/line-graph.js";
import { createNorthSouthLine } from "../../domain/land/land-profile.js";
import { tileWidthM } from "../../domain/point/geo.js";
import { toMissingText } from "../../text/error-text.js";
import { formatMessage } from "../../text/format-message.js";
import { createLandProfileWords, PROFILE_LINES, toHereHeightMessage, toLandProfileMessage, toProfileNote } from "../../text/land-profile-words.js";

const LANGUAGE = "ja", textOf = (message) => (message ? formatMessage(message, LANGUAGE) : "");
const TILE = 256, MARGIN = 1.08;   // 地図に映す幅。線の長さの何倍か
const WIDE_REM = 36;   // 読み物がこれより広ければ、地図は四角で、グラフの左。狭ければ、横いっぱいで低め

/** 東西の線の 1 文。言い切れることが無ければ null。 */
const toHeightMessage = (answer) => (answer?.value ? toLandProfileMessage(answer.value.profile, PROFILE_LINES.eastWest) : null);

/**
 * root は読み物の器。answerLandProfile は、線を読む口。layBase は、地図に敷く下地を返す関数。say・createMap は、読み物の節が一緒に使う道具
 */
const createHeightSection = (root, { answerLandProfile, layBase, say, createMap }) => {
  defineLineGraph();
  const $ = (id) => root.querySelector(`#${id}`);
  const section = $("heightSec"), lead = $("heightLead"), figure = $("heightFigure"), turnEl = $("heightTurn"), graphEl = $("heightGraph"), mapEl = $("heightMap"), noteEl = $("heightNote");
  const buttons = { eastWest: $("heightEastWest"), northSouth: $("heightNorthSouth") };
  let given = null, selected = "eastWest", northSouth = null, mapKey = null;

  // 同じ場所と向きなら、地図は替えない
  const showMap = (point, direction, length) => {
    const key = [point.lon, point.lat, direction].join();
    if (key === mapKey) return;
    mapKey = key;
    const base = layBase(), isWide = root.clientWidth >= WIDE_REM * parseFloat(getComputedStyle(root.ownerDocument.documentElement).fontSize), ratio = isWide ? 1 : 16 / 9;
    const across = length * MARGIN / (tileWidthM(point.lat, base.zoom) / TILE), width = Math.round(direction === "northSouth" ? across * ratio : across);
    const line = document.createElement("span"); line.className = `height__line height__line--${direction}`;
    mapEl.style.aspectRatio = String(ratio);
    mapEl.replaceChildren(createMap(point, { base, span: { width, height: Math.round(width / ratio) } }), line);
  };

  const toMissingNote = (answer, elevation) => {
    if (!answer || answer.state === "unreachable") return toMissingText("unreachable", "elevation");
    if (elevation?.state === "absent") return toMissingText("absent", "elevation");
    return `${textOf({ key: "landProfile.outside" })}。${elevation?.ok ? `${textOf(toHereHeightMessage(elevation))}。` : toMissingText("unreachable", "elevation")}`;
  };

  const show = () => {
    const { point, profile, elevation } = given, answer = selected === "eastWest" ? profile : northSouth, line = PROFILE_LINES[selected];
    for (const [name, button] of Object.entries(buttons)) { button.textContent = PROFILE_LINES[name].name; button.setAttribute("aria-pressed", String(name === selected)); }
    section.hidden = false;
    turnEl.hidden = figure.hidden = !profile?.value;   // 東西に値が無ければ、グラフも、向きの切り替えも出さない
    if (!answer?.value) { graphEl.clear(); say(lead, ""); noteEl.textContent = toMissingNote(answer, elevation); return; }
    const reading = answer.value, graph = toLineGraph(reading, createLandProfileWords(line));
    graphEl.show(graph); showMap(point, selected, graph.range.right);
    say(lead, textOf(toLandProfileMessage(reading.profile, line)));
    noteEl.textContent = toProfileNote(reading, { graph, line, elevation: elevation?.ok ? elevation : null });
  };

  const turn = async (direction) => {
    selected = direction;
    const { point } = given;
    if (direction === "eastWest" || northSouth?.state === "ok") { show(); return; }
    const isCurrent = () => selected === direction && given.point === point;   // 待つあいだに、向きか場所が替わったら、捨てる
    const put = (answer) => { if (isCurrent()) { northSouth = answer; show(); } };
    buttons[direction].setAttribute("aria-busy", "true");
    put(await answerLandProfile(point, { createLine: createNorthSouthLine, onHeights: put }).catch(() => null));
    buttons[direction].removeAttribute("aria-busy");
  };
  for (const name of Object.keys(buttons)) buttons[name].addEventListener("click", () => turn(name));

  /** profile は東西の線の答え、elevation は「ここ」だけの標高の答え。どちらも、読めなかったときは null でもよい。 */
  const render = ({ point, profile, elevation }) => {
    if (given && given.point !== point) { selected = "eastWest"; northSouth = null; }
    given = { point, profile, elevation };
    show();
  };
  return { render };
};

export { createHeightSection, toHeightMessage };
