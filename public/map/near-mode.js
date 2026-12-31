// 下の帯の「近く」。碑・土地の境目・散歩道を集めて、地図の印と、説明の一覧に出す、ただ 1 か所。
//
// 決まり:
//   碑と散歩道のデータは、どこを見ていても同じ 2 つのファイルを、1 回だけ読む。
//     場所によって読むものや、読むかどうかを変えると、見ている地方が配信元へ伝わる。
//   読めるまでと、読めなかったときは「無い」と扱わない。
//   土地の境目は、どの見かたでも使う（板の 1 行）。ここで 1 回だけ引き、板にも渡す。
//   点線が見えているあいだは、「点線は、散歩道の順番です」を答えの段に出す。出すのも消すのも、点線と同じ時。
//
// 見分けるのは domain/nearby/list.js と source/nearby/walks.js、字は nearby-words.js、描くのは components/ の 3 つ。
//
// 環境: ブラウザだけ。読み込むのは near-late.js（最初の答えのあと） → globalThis.KonjakuNearbyView

// 地図   印を置く器（地図と同じ大きさ）   一覧   説明の中の器   札   答えの段の 1 行
// 写す(point)      地図の上の [x, y]      isVisible()   隠れていない範囲の { 上, 下 }
// avoid()         「ここ」の印と札の四角 { 左, 右, 上, 下 }
// 高さの層・高さの説明   土地の高さの色と、その説明を入れる器
// 標高(z, x, y)    標高タイル 1 枚（verify.js の loadImage の返り）
// onHeightChange()   土地の高さの色が、出たか消えた
// markLegend       いま見えている印の名を並べる器（ul）。「近く」を出しているあいだだけ、ここが書く
// viewportEl()         地図の真ん中の点と、映っている範囲 { point, 範囲 }
// 名が出た(目印たち)  番号の横に名を出している目印。地図の側の同じ名を消すため
// 境目(point)      verify.js の border（失敗は null）
// 選ぶ(目印)       番号が押された。  選んだ(印) 番号の中で、碑か境目の印のほうが近かった
//                         changed() 答えの段と帯を描き直してほしいとき
import * as KonjakuDisplacement from "../domain/displacement.js";
import * as KonjakuNear from "../domain/nearby/list.js";
import * as KonjakuTap from "./tap.js";
import * as KonjakuMonument from "../source/nearby/monuments.js";
import * as KonjakuWalk from "../source/nearby/walks.js";
import * as KonjakuStatic from "../source/static-json.js";
import * as KonjakuNearbyWords from "../text/nearby-words.js";
import { createNearHeight } from "../components/near-height/near-height.js";
import { createNearList } from "../components/near-list/near-list.js";
import { createNearMarks, createNearMarkSample } from "../components/near-marks/near-marks.js";

function create({ map, listView, markLegend, label, copyTo, isVisible, avoid, heightLayer, heightDescription, elevation, onHeightChange, viewportEl, onNamesShown, border, select, selected, changed }) {
  const N = KonjakuNear, D = KonjakuWalk, text = KonjakuNearbyWords;
  const mark = createNearMarks(map, { label: text.walkText.landmarks, onSelect: (landmark, point) => {
    const nearestOnes = point && KonjakuTap.identifyPress(point, mark.marks());
    if (nearestOnes && !nearestOnes.landmark) selected(nearestOnes); else select(landmark);
  } });
  // 番号の押しを、下の地図への押しにしない（地図が指を取ると、番号に届かない）
  map.addEventListener("pointerdown", (e) => { if (e.target.closest("button")) e.stopPropagation(); });
  const listItems = createNearList(listView, { onRetry: retry });
  const heightMode = createNearHeight(heightLayer, heightDescription, text.heightText, elevation, onHeightChange);
  let currentPlace = null;            // いまの場所と、そこの境目・碑。場所が替わったら、丸ごと替える
  let bundle, walkPath;               // 碑と散歩道。undefined は、まだ返っていない。場所によらないので、使い回す
  let hasRequested = false, isShown = false;

  const isNear = () => {
    if (currentPlace) currentPlace.monument ??= N.findMonuments(bundle, currentPlace.point);
    return N.classify(currentPlace ?? {});
  };
  const ofPath = () => D.classify(walkPath, currentPlace.point);

  // 帯に席を残すか。
  const state = () => {
    if (!currentPlace) return { state: N.PENDING };
    const r = isNear();
    return { state: N.combine(r.monument.state, r.border.state, ofPath().state) };
  };

  const findBorder = () => {
    const requestedPlace = currentPlace;
    requestedPlace.borderPromise ??= border(requestedPlace.point).then((v) => {
      requestedPlace.border = v;
      if (requestedPlace === currentPlace) changed();
      return v;
    });
    return requestedPlace.borderPromise;
  };

  const requestMonuments = () => { bundle = undefined; if (currentPlace) currentPlace.monument = undefined; KonjakuMonument.loadBundle(KonjakuStatic.fetchFile).then((v) => { bundle = v; changed(); }); };
  const requestPath = () => { walkPath = undefined; D.load(KonjakuStatic.fetchFile).then((v) => { walkPath = v; changed(); }); };
  // 最初の答えが出たあとに、1 回だけ呼ばれる。場所を渡さない（渡さなければ、場所で変えようがない）。
  function load() {
    if (hasRequested) return;
    hasRequested = true;
    requestMonuments(); requestPath();
  }
  // 「もう一度調べる」。読めなかったものだけを引き直す。
  //   束と散歩道を読み直すのは、これが押されたときだけ。動かすたびに取りに行かない。
  function retry() {
    if (bundle && bundle.state !== N.OK) requestMonuments();
    if (walkPath && walkPath.state !== D.OK) requestPath();
    if (isNear().border.state === N.UNREACHABLE) { currentPlace.borderPromise = null; currentPlace.border = undefined; findBorder(); }
    redraw();
  }

  // 線分が、四角に掛かるか
  function overlapsWith([x1, y1], [x2, y2], width, top, bottom) {
    let a = 0, b = 1;
    for (const [p, q] of [[x1 - x2, x1], [x2 - x1, width - x1], [y1 - y2, y1 - top], [y2 - y1, bottom - y1]]) {
      if (p === 0) { if (q < 0) return false; } else if (p < 0) a = Math.max(a, q / p); else b = Math.min(b, q / p);
    }
    return a <= b;
  }
  // 答えの段に出す、散歩道の 1 行。
  //   点線か番号が見えているときだけ、「点線は、散歩道の順番です」と言う。番号が 1 つも見えないときは、いちばん近い目印の方角と距離を言う。
  function pathTag(r) {
    const { top, bottom } = isVisible(), width = map.clientWidth, pointList = r.walk.stops.map((s) => copyTo(s));
    const hasVisibleNumber = pointList.some(([x, y]) => x >= 0 && x <= width && y >= top && y <= bottom);
    const lineOf = hasVisibleNumber || pointList.some((p, i) => i && overlapsWith(pointList[i - 1], p, width, top, bottom));
    const sequence = lineOf ? [text.walkText.sequence] : [];
    if (hasVisibleNumber) return sequence;
    const s = r.walk.stops.find((s) => KonjakuDisplacement.distanceBetween(currentPlace.point, s) === r.m);
    return [...sequence, text.walkText.farLandmark({ name: s.name, bearing: KonjakuDisplacement.directionBetween(currentPlace.point, s), m: r.m })];
  }

  // 散歩道が近くに在るあいだだけ、土地の高さを重ねる。どの散歩道で出すかは near-height.js が決める。
  //   選んだ場所ではなく、地図の真ん中で見る。検索や現在地で遠くへ移ると、答えが出るまで選んだ場所は前のままで、
  //   移った先の標高を読んで、金沢の段で塗ってしまう。
  function drawHeight() {
    const { point, range } = viewportEl(), r = isShown ? D.classify(walkPath, point) : null;
    heightMode.show(r?.state === D.OK ? r.walk.id : null, range);
  }

  // いま見えている印だけを、種類ごとに 1 行で。板や検索欄の裏の印は、数えない。
  const kindLabels = [["monument", text.nearbyText.monument], ["border", text.nearbyText.border], ["stop", text.walkText.landmarks]];
  const defaultLabel = markLegend.getAttribute("aria-label");   // 色の説明のときの名
  let shownKey = null;
  function drawMarkLegend() {
    if (!isShown) { if (shownKey !== null) markLegend.setAttribute("aria-label", defaultLabel); shownKey = null; return; }
    const { top, bottom } = isVisible(), visibleKinds = new Set(mark.marks().filter((s) => s.y >= top && s.y <= bottom).map((s) => s.kind));
    const shown = kindLabels.filter(([kind]) => visibleKinds.has(kind)), key = shown.join();
    // 地図を引くたびに呼ばれる。「近く」をもう 1 度押すと、器だけ空になるので、中身の数も見る
    if (key === shownKey && markLegend.childElementCount === shown.length) return;
    shownKey = key;
    markLegend.setAttribute("aria-label", text.nearbyText.heading);
    markLegend.replaceChildren(...shown.map(([kind, label]) => {
      const li = document.createElement("li"), s = document.createElement("span");
      s.textContent = label;
      li.append(createNearMarkSample(kind), s);
      return li;
    }));
  }

  // 地図を動かすたびに呼ばれる。印の場所と、札だけを合わせる。
  function render() {
    const r = isShown && currentPlace ? ofPath() : null;
    const sequence = r?.state === D.OK ? pathTag(r).join("。") : "";
    if (label.textContent !== sequence) label.textContent = sequence;
    label.hidden = !sequence;
    onNamesShown(mark.update(r && D.mark(r, N.arrange(isNear()), copyTo, copyTo(currentPlace.point), avoid())));
    drawMarkLegend();
    drawHeight();
  }

  // 答えの段に出す字。番号を選んでいるときは null（ふつうの場所と同じ答えを出す）。
  //   場所がまだ決まっていないときも null。
  const answer = () => {
    if (!currentPlace) return null;
    const r = ofPath();
    return r.n != null ? null : text.fit(isNear(), r)?.lead ?? "";
  };

  function redraw() {
    listItems.update(isShown && currentPlace ? text.fit(isNear(), ofPath()) : null, currentPlace?.rows);
    render();
  }

  return {
    state, findBorder, answer, render, redraw, load,
    marks: () => mark.marks(),
    // 印の名と、ひとこと。一覧と同じ字
    describeMark: (mark) => {
      if (mark.landmark) return { name: mark.landmark.name, detail: text.walkText.landmarks };
      const item = text.nearby(isNear())?.items.find(({ id }) => id === mark.id);
      return item ? { name: item.name, detail: `${item.kind} ${item.distanceText}` } : null;
    },
    // 碑か境目の印が押された。一覧のその行を選び、行を返す。場所か見かたを替えるまで、選んだまま
    selectRow: (id) => { currentPlace.rows = id; redraw(); return listView.querySelector("[aria-current]"); },
    isLoading: () => [isNear().monument.state, isNear().border.state].includes(N.PENDING),
    // border は、頼まなくても分かっている境目の答え。無ければ undefined（あとで 境目を引く が入れる）
    //   約束 は、もう頼んである境目の答え。在れば、頼み直さない。
    place: (point, border, promise = null) => {
      const requestedPlace = currentPlace = { point, border, borderPromise: promise };
      promise?.then((v) => { requestedPlace.border = v; if (requestedPlace === currentPlace) changed(); });
      redraw();
    },
    hideAway: () => { currentPlace = null; redraw(); },
    show: (v) => { isShown = v; if (currentPlace) currentPlace.rows = null; redraw(); },
  };
}

export { create };
globalThis.KonjakuNearbyView = { create };   // まだ globalThis から引いている側（画面の検査）のための橋
