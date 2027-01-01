// くわしく画面の「近くにあるもの」── 土地の境目と、災害の碑と、この一帯の明治期。
//   小さい地図に番号で示し、下に同じ番号で、名前と、ここからの距離を言う。
//   地図に入らない碑は「少し遠い碑」に畳む。
//
//   碑があることと、この場所が被災したことは別。だから断りを必ず添える。
//     碑が 1 つも無いときも黙らない。
//   地形分類が無い土地では、境目は何も言わない（できないことから書き始めない）。
//   災害の名と種別は、出典の字をそのまま出す。年を 1 つに丸めない（「(1884、他)」もある）。
//   距離は、選んだ場所から測っている。「現在地から」とは言わない。
//
// 渡された答えを描くだけで、頼まない。何度呼んでも、いちばん新しい答えだけが残る。
import * as KonjakuArrangeNearby from "../../application/nearby/arrange-nearby.js";
import { createCreditLink } from "../../map/konjaku-map.js";
import * as KonjakuNearMap from "../../map/map-range.js";
import * as KonjakuAnswer from "../../text/answer.js";
import * as KonjakuEsc from "../../text/escape-html.js";
import * as KonjakuLandNames from "../../text/land-names.js";
import { tileCredit } from "../../text/map-credit.js";

/** root は読み物の器。tilesUrl は地理院タイルの住所の頭。say・layImage は、読み物の節が一緒に使う道具 */
const createNearSection = (root, { tilesUrl, say, layImage }) => {
  const $ = (id) => root.querySelector(`#${id}`), { esc } = KonjakuEsc;
  const nearSec = $("nearSec"), nearEl = $("near"), nearMap = $("nearMap"), nearItems = $("nearItems");
  const borderNote = $("borderNote"), monLead = $("monLead"), nearFrom = $("nearFrom");
  const farFold = $("farFold"), farLead = $("farLead"), farItems = $("farItems"), farNote = $("farNote");
  const aroundFold = $("aroundFold"), aroundLead = $("aroundLead"), aroundMiss = $("aroundMiss");
  const sharesEl = $("shares"), aroundNote = $("aroundNote");
  const disasterNote = KonjakuAnswer.MONUMENT_NOTE;
  const numberedMap = { zoom: 16, width: 480, height: 360, margin: 24 };   // 東京で約 930m × 700m

  // 1 つの物の、名と、その下の行
  const toRows = ({ kind, displacement: { distance: m, direction: bearing }, subject }) => kind === "border"
    ? { name: KonjakuAnswer.BORDER.name(KonjakuLandNames.findLandformName(subject.to.key)), rows: [KonjakuAnswer.BORDER.directionText({ bearing, m })] }
    : { name: subject.name, rows: [KonjakuAnswer.MONUMENT.fromHere(m), ...KonjakuAnswer.MONUMENT.description(subject, `　［${subject.disasterKind}］`)] };

  /** border は境目の答え。読めなかったときは null */
  const renderPlaces = ({ point, border: answer, monuments, radius, isLandformUnread }) => {
    const B = KonjakuAnswer.BORDER;
    const border = answer?.value ?? null, monumentList = monuments.value ?? [];
    const { numbered, unnumbered, far, fit } = KonjakuArrangeNearby.arrangeNearby({ border, monuments: monumentList,
      fitPoints: (points) => KonjakuNearMap.fitPlaces(point, points, numberedMap) });
    nearItems.replaceChildren(...numbered.map(({ item }, i) => surroundingRows(toRows(item), i + 1)),
      ...unnumbered.map((item) => surroundingRows(toRows(item))));
    nearEl.hidden = !nearItems.children.length;
    nearMap.hidden = !numbered.length;
    const { zoom, width, height } = numberedMap;
    if (numbered.length) {
      nearMap.innerHTML = layImage({ urlAt: (z, x, y) => `${tilesUrl}/pale/${z}/${x}/${y}.png`, zoom, frame: { left: fit.x0, top: fit.y0, width, height } })
        + placeNumbers(numbered, fit.here)
        + `<span class="near__here" style="left:${fit.here.left}%;top:${fit.here.top}%"></span>`;
      nearMap.append(createCreditLink(tileCredit));
    }
    farFold.hidden = !far.length;
    farLead.textContent = `少し遠い碑（${far.length} つ）`;
    farItems.replaceChildren(...far.map((item) => surroundingRows(toRows(item))));

    // 区分の境目であって、現地の見た目の境目ではない。読めなかったときは、そう言う。
    //   境目は足元の区分から測るので、足元の地形を読めなければ、境目も読めない（地図の「近く」と同じ）
    say(borderNote, border ? B.note
      : isLandformUnread || !answer || answer.state === "unreachable" ? B.failed : "");
    say(monLead, monuments.state === "unreachable"
      ? KonjakuAnswer.MAP.monumentsUnreadable
      : !monumentList.length ? KonjakuAnswer.MONUMENT.absent({ rangeM: radius, asOf: monuments.asOf })
      : monumentList.length > far.length ? disasterNote : "");
    // 断りは、碑の在る所に置く。碑が「少し遠い碑」にだけ在るときは、その中で言う
    say(farNote, monumentList.length && monumentList.length === far.length ? disasterNote : "");
    say(nearFrom, [border ? B.credit : "",
      monuments.state === "unreachable" ? "" : KonjakuAnswer.MONUMENT.credit].filter(Boolean).join("　"));
    nearSec.hidden = false;
  };

  // 番号と、ずらしたときに元の場所と結ぶ線。どちらへずらすかは、地図の計算が決める。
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

  // この一帯の明治期。点ではなく面で数える。
  //   点は「ここは何だったか」、面は「まわりはどうだったか」。混ぜない。
  const renderArea = (area) => {
    aroundFold.hidden = true; say(aroundMiss, "");
    if (!area) return;   // 取れなかったか、地球の端で範囲を作れない。黙る
    // 1 枚も見ていなければ、「色が付いていません」と言わない
    if (!Object.values(area.tiles).some(Boolean)) return;
    // 読めないタイルがある／この地域では作られていない／土地の区分の画素が無い
    const note = KonjakuAnswer.areaNote(area);
    if (note) {
      // 字は、答えの字の 1 か所から借りる。畳まずに言う。
      //   読めなかったときの字は、自分で「明治期の地図」と名乗る。ほかの字は名乗らないので、頭に付ける。
      say(aroundMiss, area.tiles.unreachable ? note : `明治期の一帯: ${note}`);
      nearSec.hidden = false;
      return;
    }
    aroundFold.hidden = false;
    nearSec.hidden = false;
    const view = KonjakuLandNames.toAreaView(area);
    aroundLead.textContent = "明治期、この一帯はどうだったか";
    sharesEl.innerHTML = view.rows.map(({ name, percent }) => `<li><span class="bar"><i style="width:${percent}%"></i></span>`
      + `<span class="pc">${percent}%</span><span class="nm">${esc(name)}</span></li>`).join("");
    aroundNote.textContent = KonjakuAnswer.areaCountNote(area, view);
  };

  return { renderPlaces, renderArea };
};

export { createNearSection };
globalThis.KonjakuNearSection = { createNearSection };   // globalThis から引いている側（計算の検査）のための橋
