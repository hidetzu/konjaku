// くわしく画面の「昔」の、明治期のまわりのようす。点ではなく面で数える。
//   点は「ここは何だったか」、面は「まわりはどうだったか」。混ぜない。
//   割合は、色の付いていない所も入れて、全体を 100% にする。数えた広さを、必ず添える。堤防は割合に入れないので、そう言う断りも、いつも一緒に出す。
//
// 渡された答えを描くだけで、頼まない。何度呼んでも、いちばん新しい答えだけが残る。
import { isSameGapAsHere, listAreaShares, summarizeArea } from "../../application/land/summarize-area.js";
import { pixelsWithin } from "../../domain/point/geo.js";
import * as KonjakuAnswer from "../../text/answer.js";
import { toAreaMessage } from "../../text/deep-words.js";
import * as KonjakuEsc from "../../text/escape-html.js";
import { formatMessage } from "../../text/format-message.js";
import * as KonjakuLandNames from "../../text/land-names.js";

/** root は読み物の器。layBase は、地図に敷く下地を返す関数。meijiColors は、地図に重ねる明治期の色。say・fold・createMap は、読み物の節が一緒に使う道具 */
const createAroundSection = (root, { layBase, meijiColors, say, fold, createMap }) => {
  const $ = (id) => root.querySelector(`#${id}`), { esc } = KonjakuEsc;
  const head = $("aroundHead"), around = $("around"), mapFrame = $("aroundMap"), lead = $("aroundLead"), miss = $("aroundMiss"), sharesEl = $("shares"), noteEl = $("aroundNote"), glossEl = $("aroundGloss");
  head.textContent = formatMessage({ key: "past.around" }, "ja");

  const clear = () => {
    head.hidden = around.hidden = true; say(miss, ""); say(lead, "");
    for (const part of [mapFrame, sharesEl, glossEl]) part.replaceChildren();
    noteEl.textContent = "";
  };

  /**
   * area は、範囲の中を数えた答え。取れなかったか、地球の端で範囲を作れないときは null。bounds は、その範囲。
   * landCover は、ここの答え。landCoverClass は、ここの区分の説明 { name, gloss }。面の分類でない・説明が無いときは無し
   */
  const render = ({ point, bounds, area, landCover, landCoverClass }) => {
    clear();
    // 1 枚も見ていなければ、「色が付いていません」と言わない。わけが、ここと同じなら、ここの分だけを言う
    if (!area || !Object.values(area.tiles).some(Boolean) || isSameGapAsHere({ area, landCover })) return;
    head.hidden = false;
    // 読めないタイルがある／この地域では作られていない／土地の区分の画素が無い
    const note = KonjakuAnswer.areaNote(area);
    if (note) { say(miss, note); return; }

    around.hidden = false;
    const { width, height } = pixelsWithin(bounds, meijiColors.zoom), year = document.createElement("p"), win = document.createElement("div");
    year.className = "frame__y"; year.textContent = "明治期"; win.className = "frame__win";
    // 半画素でもはみ出すと、となりの 1 枚を頼む
    win.append(createMap(point, { base: layBase(), colors: meijiColors, span: { width: width - 1, height: height - 1 } }), year); mapFrame.append(win);

    const summary = summarizeArea({ area, landCover }), message = summary && toAreaMessage(summary), view = KonjakuLandNames.toAreaView({ shares: listAreaShares(area) });
    say(lead, message ? formatMessage(message, "ja").replace(/ (?=[もは]、)/, "\u00a0") : "");   // 「も、」「は、」で行を始めない
    const here = KonjakuLandNames.toLandCoverView(landCover).value;
    sharesEl.innerHTML = view.rows.map(({ landCover: { color }, name, percent }) => {
      const swatch = color ? `<i style="--paint:rgb(${color.red} ${color.green} ${color.blue})"></i>` : '<i class="shares__blank"></i>';   // 色の付いていない所は、塗らない枠だけ
      return `<li>${swatch}<span class="nm">${esc(name)}${name === here ? "（ここ）" : ""}</span><span class="pc">${percent}%</span></li>`;
    }).join("");
    noteEl.textContent = KonjakuAnswer.areaCountNote(area, view);
    if (!landCoverClass?.gloss) return;
    // 解説の字は出典のまま。見出しは出典の名称（画面のほかの所の字と 4 件違う）。幅があるときは、地図の右が空くので、開いて置く
    const text = document.createElement("p"), from = document.createElement("p");
    text.className = "why__v"; text.textContent = landCoverClass.gloss; from.className = "why__from"; from.textContent = "— 国土地理院";
    glossEl.append(fold(`明治期の区分「${landCoverClass.name}」の説明`, [text, from], "landCover", { isOpen: matchMedia("(min-width:700px)").matches }));
  };

  return { render };
};

export { createAroundSection };
