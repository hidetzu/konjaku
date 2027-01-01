// 下の帯の「近く」。碑・土地の境目・散歩道の資料を登録し、知らせを聞いて、地図の印と、説明の一覧に出す、ただ 1 か所。
//
// 決まり:
//   碑と散歩道のデータは、どこを見ていても同じ 2 つのファイルを、1 回だけ読む。
//     場所によって読むものや、読むかどうかを変えると、見ている地方が配信元へ伝わる。
//   読めるまでと、読めなかったときは「無い」と扱わない。
//   土地の境目は、どの見かたでも使う（板の 1 行）。渡された findBorder を呼ぶので、頼むのは板と合わせて 1 回。
//   点線が見えているあいだは、「点線は、散歩道の順番です」を答えの段に出す。出すのも消すのも、点線と同じ時。
//
// 読む・選ぶ・まとめる計算、画面の字、描く部品は、それぞれ別に在る。ここは、つなぐだけ。
//
// 環境: ブラウザだけ。読み込むのは near-late.js（最初の答えのあと） → globalThis.KonjakuNearbyView

// 地図   印を置く器（地図と同じ大きさ）   一覧   説明の中の器   札   答えの段の 1 行
// 写す(point)      地図の上の [x, y]      isVisible()   隠れていない範囲の { 上, 下 }
// avoid()         「ここ」の印と札の四角 { 左, 右, 上, 下 }
// 高さの層・高さの説明   土地の高さの色と、その説明を入れる器
// elevation        標高のリポジトリ。高さの色を出すときだけ、読む
// onHeightChange()   土地の高さの色が、出たか消えた
// markLegend       いま見えている印の名を並べる器（ul）。「近く」を出しているあいだだけ、ここが書く
// viewportEl()         地図の真ん中の点と、映っている範囲 { point, 範囲 }
// 名が出た(目印たち)  番号の横に名を出している目印。地図の側の同じ名を消すため
// readMonuments() readWalks()   碑と散歩道の資料。場所は渡さない
// 選ぶ(目印)       番号が押された。  選んだ(印) 番号の中で、碑か境目の印のほうが近かった
//                         changed() 答えの段と帯を描き直してほしいとき
import * as KonjakuFindNearby from "../application/nearby/find-nearby.js";
import { createHeightSource } from "../application/nearby/height-source.js";
import * as KonjakuNearMap from "./map-range.js";
import * as KonjakuTap from "./tap.js";
import * as KonjakuNearbyWords from "../text/nearby-words.js";
import { createNearHeight } from "../components/near-height/near-height.js";
import { createNearList } from "../components/near-list/near-list.js";
import { createNearMarks, createNearMarkSample } from "../components/near-marks/near-marks.js";

function create({ map, listView, markLegend, label, copyTo, isVisible, avoid, heightLayer, heightDescription, elevation, onHeightChange, viewportEl, onNamesShown, readMonuments, readWalks, select, selected, changed }) {
  const text = KonjakuNearbyWords;
  const mark = createNearMarks(map, { label: text.walkText.landmarks, onSelect: (landmark, point) => {
    const nearestOnes = point && KonjakuTap.identifyPress(point, mark.marks());
    if (nearestOnes && !nearestOnes.landmark) selected(nearestOnes); else select(landmark);
  } });
  // 番号の押しを、下の地図への押しにしない（地図が指を取ると、番号に届かない）
  map.addEventListener("pointerdown", (e) => { if (e.target.closest("button")) e.stopPropagation(); });
  const listItems = createNearList(listView, { onRetry: () => retry() });
  const heightSource = createHeightSource(elevation);
  const heightMode = createNearHeight(heightLayer, heightDescription, text.heightText, { readLevels: heightSource.readLevels, combineStates: heightSource.combineStates, onChange: onHeightChange });
  let isShown = false, selectedRow = null;

  let findBorder = null;   // いまの場所の境目を頼む口
  const monumentSource = KonjakuFindNearby.createMonumentSource(readMonuments), walkSource = KonjakuFindNearby.createWalkSource(readWalks);
  const nearby = KonjakuFindNearby.createNearby();
  for (const source of [monumentSource, walkSource, KonjakuFindNearby.createBorderSource((point, options) => findBorder(options))]) nearby.register(source);

  // 移ったときと、頼み直したときは、一覧と印だけを描き直す。帯と答えの段も描くのは、答えが届いたとき
  let found = null, isQuiet = false;   // found は、いまの場所で分かっている分。しまってあれば null
  const quietly = (run) => { isQuiet = true; run(); isQuiet = false; };
  nearby.subscribe((latest) => { found = latest.point && latest; if (isQuiet) redraw(); else changed(); });
  const retry = () => quietly(nearby.retry);

  // 帯に席を残すか。
  const barStates = { found: "ok", none: "absent" };
  const state = () => ({ state: found ? barStates[found.summary] ?? found.summary : "pending" });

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
  function pathTag({ walk, nearest, displacement }) {
    const { top, bottom } = isVisible(), width = map.clientWidth, pointList = walk.landmarks.map(({ point }) => copyTo(point));
    const hasVisibleNumber = pointList.some(([x, y]) => x >= 0 && x <= width && y >= top && y <= bottom);
    const lineOf = hasVisibleNumber || pointList.some((p, i) => i && overlapsWith(pointList[i - 1], p, width, top, bottom));
    const sequence = lineOf ? [text.walkText.sequence] : [];
    if (hasVisibleNumber) return sequence;
    return [...sequence, text.walkText.farLandmark({ name: nearest.name, bearing: displacement.direction, m: displacement.distance })];
  }

  // 散歩道が近くに在るあいだだけ、土地の高さを重ねる。段の境を決めてある散歩道でだけ出し、ほかでは標高を読みもしない。
  //   選んだ場所ではなく、地図の真ん中で見る。検索や現在地で遠くへ移ると、答えが出るまで選んだ場所は前のままで、
  //   移った先の標高を読んで、金沢の段で塗ってしまう。
  function drawHeight() {
    const { point, range } = viewportEl(), walk = isShown ? walkSource.peek(point)?.value : null, boundaries = heightSource.findBoundaries(walk?.walk.id);
    heightMode.show(boundaries, boundaries && KonjakuNearMap.layHeightCells(range));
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
    const current = isShown ? found : null, walk = current?.answers.walk?.value;
    const sequence = walk ? pathTag(walk).join("。") : "";
    if (label.textContent !== sequence) label.textContent = sequence;
    label.hidden = !sequence;
    onNamesShown(mark.update(current && placeMarks(walk, current.items, copyTo, copyTo(current.point), avoid())));
    drawMarkLegend();
    drawHeight();
  }

  // 答えの段に出す字。番号を選んでいるときは null（ふつうの場所と同じ答えを出す）。
  //   場所がまだ決まっていないときも null。
  const answer = () => {
    if (!found || (found.answers.walk?.value?.currentNumber ?? null) !== null) return null;
    return text.fit(found)?.lead ?? "";
  };

  function redraw() {
    listItems.update(isShown && found ? text.fit(found) : null, selectedRow);
    render();
  }

  return {
    state, answer, render, redraw,
    // 最初の答えが出たあとに、1 回だけ読む。場所を渡さない（渡さなければ、場所で変えようがない）。
    load() { monumentSource.load(); walkSource.load(); },
    marks: () => mark.marks(),
    // 印の名と、ひとこと。一覧と同じ字
    describeMark: (mark) => {
      if (mark.landmark) return { name: mark.landmark.name, detail: text.walkText.landmarks };
      const item = found && text.nearby(found)?.items.find(({ id }) => id === mark.id);
      return item ? { name: item.name, detail: `${item.kind} ${item.distanceText}` } : null;
    },
    // 碑か境目の印が押された。一覧のその行を選び、行を返す。場所か見かたを替えるまで、選んだまま
    selectRow: (id) => { selectedRow = id; redraw(); return listView.querySelector("[aria-current]"); },
    isLoading: () => !found || [found.states.monuments, found.states.border].includes("pending"),
    // 選んだ場所が替わった。null なら、しまう。findBorderOfPlace は、その場所の境目を頼む口
    moveTo(point, findBorderOfPlace = null) { findBorder = findBorderOfPlace; selectedRow = null; quietly(() => nearby.moveTo(point)); },
    show: (v) => { isShown = v; selectedRow = null; redraw(); },
  };
}

// 地図に置く印。walk は近くを通る道（無ければ null か undefined）、items は並べる碑と境目。
//   toPixels(point) は、地図を持つ側が渡す（器の左上からの [x, y]）。
//   近くに道が無ければ番号は 0 個で、碑と境目だけが残る。
//   here は、選んだ場所の [x, y]。印をずらすとき、ここから見た方角を保つ。
//   avoid は、印を重ねない所（「ここ」の印と札。器の左上からの { left, right, top, bottom }。丸い印には isCircle: true）。
const placeMarks = (walk, items, toPixels, here, avoid = []) => {
  const projectPoint = (point) => { const [x, y] = toPixels(point); return { x, y }; };
  return {
    here, avoid, selection: walk?.currentNumber ?? null,
    landmark: (walk?.walk.landmarks ?? []).map(({ number, name, point }) => ({ n: number, name, ...point, ...projectPoint(point) })),
    nearby: items.filter(({ point }) => point).map(({ id, kind, point }) => ({ id, kind, ...projectPoint(point) })),
  };
};

export { create, placeMarks };
globalThis.KonjakuNearbyView = { create, placeMarks };   // まだ globalThis から引いている側（画面の検査）のための橋
