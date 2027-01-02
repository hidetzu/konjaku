// 1 本の線のグラフ <konjaku-line-graph>。渡された点と字を、幅に合わせて描くことだけを持つ。
//   何の線か、どこの線か、字は、使う画面が持つ。読むだけの絵で、押しても何も起きず、何も知らせない。
//   中は 2 つ。置き場所の計算と振る舞い（DOM を知らない）と、要素（DOM に触るのはここだけ。決めない）。
//
// 字の置き場の決まり:
//   「ここ」と変わり目の字は、線の上の行。ぶつかるときは横へずらし、遠くなるなら行を足す。
//   切れ目の字、帯の字、目盛りは、入らないときは出さない。出ない切れ目の字は、画面がグラフの外で言う。強い目盛りは、ほかの目盛りより先に残す。
//
// 使い方: 画面の初めに defineLineGraph() を 1 回呼ぶ。中に要素は要らない
//   <konjaku-line-graph></konjaku-line-graph>
// 環境: import は、ブラウザと Node。defineLineGraph は、ブラウザだけ

/**
 * @typedef {{ x: number, y: number }} Spot
 * @typedef {object} Graph
 * @property {{ left: number, right: number, bottom: number, top: number }} range  枠いっぱいに描く範囲。余白は足さない
 * @property {Spot[][]} lines  続いている点を 1 本ずつ。x の小さい順。本と本のあいだは、つながない
 * @property {{ from: number, to: number, label: string }[]} gaps  線の無い所
 * @property {{ y: number, label: string, isStrong?: boolean }[]} ticks  範囲の外の物は、出さない
 * @property {{ left: string, right: string }} ends
 * @property {{ x: number, y: number | null, label: string } | null} here  y が null なら、点は出ない
 * @property {{ from: number, to: number, color: string, label: string }[]} bands  color は CSS の色。帯の無い所は、既定の 1 色
 * @property {{ from: number, to: number, label: string }[]} marks
 * @property {string} label  読み上げの 1 文
 *
 * @typedef {{ width: number, fontSize: number }} Size
 * @typedef {{ name: string, d: string, color?: string }} Path
 * @typedef {{ name: string, text: string, x: number, y: number }} Text  x は左の端、y は字の縦の真ん中
 * @typedef {{ width: number, height: number, label: string, plot: { left: number, right: number, top: number, bottom: number }, paths: Path[], texts: Text[], dot: Spot | null }} Picture
 */

// ---- 置き場所の計算 ----

// どれも、字の大きさを 1 とした長さ。行の高さ、字と字の間
const ROW = 1.5, SPACE = 0.5;
// 線を描く所の高さ。横に長い幅で低いままだと、上り下りがつぶれて見える
const PLOT = 8.5, WIDE_PLOT = 13, isWide = ({ width, fontSize }) => width > fontSize * 50;
const DOT_RADIUS = 5;

const clamp = (value, low, high) => Math.min(Math.max(value, low), high);
const px = (value) => Math.round(value * 100) / 100;
// 幅の無い範囲は、真ん中に置く
const scaleOf = (from, to, start, end) => (value) => (from === to ? (start + end) / 2 : start + ((value - from) / (to - from)) * (end - start));

// 点が多くても、同じ 1px の列には、入る・出る・いちばん高い・いちばん低いの 4 つまで。見える形は替わらない
const thin = (spots) => {
  const columns = new Map();
  spots.forEach(({ x, y }, i) => {
    const key = Math.round(x), column = columns.get(key);
    if (!column) { columns.set(key, { first: i, last: i, high: i, low: i }); return; }
    column.last = i;
    if (y < spots[column.high].y) column.high = i;
    if (y > spots[column.low].y) column.low = i;
  });
  return [...columns.values()].flatMap(({ first, last, high, low }) => [...new Set([first, high, low, last])].sort((a, b) => a - b)).map((i) => spots[i]);
};
// from から to までの部分。端が点と点の間なら、その間の高さで切る
const cut = (spots, from, to) => {
  const edgeAt = (x) => {
    const next = spots.findIndex((spot) => spot.x >= x), before = spots[next - 1], after = spots[next];
    if (!after || (!before && after.x !== x)) return [];
    return [{ x, y: after.x === x ? after.y : before.y + ((after.y - before.y) * (x - before.x)) / (after.x - before.x) }];
  };
  return [...edgeAt(from), ...spots.filter(({ x }) => x > from && x < to), ...edgeAt(to)];
};
const joinSpots = (spots) => spots.map(({ x, y }) => `${px(x)} ${px(y)}`).join("L");
const strokeOf = (spots) => `M${joinSpots(spots)}${spots.length === 1 ? "h0" : ""}`;   // 点が 1 つでも、丸い端が見える
const areaOf = (spots, bottom) => (spots.length < 2 ? "" : `M${px(spots[0].x)} ${px(bottom)}L${joinSpots(spots)}L${px(spots.at(-1).x)} ${px(bottom)}Z`);
const boxOf = ([left, right], top, bottom) => `M${px(left)} ${px(top)}H${px(right)}V${px(bottom)}H${px(left)}Z`;

// taken（置いてある字の [左, 右]）にぶつからない、wanted にいちばん近い左の端。無ければ null
const findFree = (wanted, width, taken, space, limit) => {
  const isFree = (x) => x >= 0 && x + width <= limit && taken.every(([left, right]) => x >= right + space || x + width <= left - space);
  return [wanted, ...taken.flatMap(([left, right]) => [right + space, left - space - width])].filter(isFree)
    .sort((a, b) => Math.abs(a - wanted) - Math.abs(b - wanted))[0] ?? null;
};
// 線の上の字を、下の行から置く。自分の幅より遠くへずれるなら、次の行へ。全体の幅に入らない字は出さない
const stackTexts = (wanted, width, space) => {
  const rows = [], placed = [];
  for (const { name, text, textWidth, center } of wanted) {
    if (!text || textWidth > width) continue;
    const best = clamp(center - textWidth / 2, 0, width - textWidth);
    for (let row = 0; ; row++) {
      const x = findFree(best, textWidth, rows[row] ??= [], space, width);
      if (x === null || Math.abs(x - best) > textWidth) continue;
      rows[row].push([x, x + textWidth]); placed.push({ name, text, x, row });
      break;
    }
  }
  return { placed, rowCount: rows.length };
};

/**
 * 線・塗り・目盛り・字の置き場所を決める。
 * @param {Graph} graph
 * @param {Size} size
 * @param {(name: string, text: string) => number} widthOf  字の幅
 * @returns {Picture}
 */
const layGraph = ({ range, lines, gaps, ticks, ends, here, bands, marks, label }, { width, fontSize }, widthOf) => {
  const row = fontSize * ROW, space = fontSize * SPACE;
  const nameOf = ({ isStrong }) => (isStrong ? "tick-strong" : "tick");
  const isSeen = ({ from, to }) => to >= range.left && from <= range.right;
  const seenTicks = ticks.filter(({ y }) => y >= range.bottom && y <= range.top), seenGaps = gaps.filter(isSeen), seenBands = bands.filter(isSeen), seenMarks = marks.filter(isSeen);

  // 横。左に目盛りの字、右に「ここ」の点の半分が入る
  const left = Math.ceil(Math.max(DOT_RADIUS + 1, ...seenTicks.map((tick) => widthOf(nameOf(tick), tick.label) + space))), right = width - DOT_RADIUS - 1;
  const toX = scaleOf(range.left, range.right, left, right);
  const spanOf = ({ from, to }) => [from, to].map((x) => Math.round(toX(clamp(x, range.left, range.right))));   // 画素にそろえて、隣り合う帯のすき間に下の色を出さない
  const hereX = here && here.x >= range.left && here.x <= range.right ? toX(here.x) : null;
  // 左右の端の間の、字の左の端。「ここ」の線が通るなら、広いほうの側。入らなければ null
  const findSeat = ([from, to], textWidth) => {
    const clear = DOT_RADIUS + space, isCrossed = hereX !== null && hereX > from - clear && hereX < to + clear;
    const [start, end] = (isCrossed ? [[from, hereX - clear], [hereX + clear, to]] : [[from, to]]).sort((a, b) => (b[1] - b[0]) - (a[1] - a[0]))[0];
    return end - start >= textWidth + space ? (start + end - textWidth) / 2 : null;
  };

  // 縦。線の上に字の行、下に両端の字
  const centerOf = (span) => (span[0] + span[1]) / 2, measured = (name, text, center) => ({ name, text, center, textWidth: widthOf(name, text) });
  const { placed, rowCount } = stackTexts([...(hereX === null ? [] : [measured("here", here.label, hereX)]), ...seenMarks.map((mark) => measured("mark", mark.label, centerOf(spanOf(mark))))], width, space);
  const top = (rowCount + 0.5) * row, bottom = top + fontSize * (isWide({ width, fontSize }) ? WIDE_PLOT : PLOT), toY = scaleOf(range.bottom, range.top, bottom, top);
  const texts = placed.map(({ name, text, x, row: i }) => ({ name, text, x, y: (rowCount - i - 0.5) * row })), paths = [];

  // 塗りは、下から、切れ目、地面、帯、変わり目
  const drawn = lines.filter(({ length }) => length).map((spots) => spots.map(({ x, y }) => ({ x: toX(x), y: toY(y) }))), thinned = drawn.map(thin);
  const areasOf = (shapes) => shapes.map((spots) => areaOf(spots, bottom)).join("");
  for (const gap of seenGaps) {
    const span = spanOf(gap), x = findSeat(span, widthOf("gap", gap.label));
    paths.push({ name: "gap-area", d: boxOf(span, top, bottom) });
    if (x !== null) texts.push({ name: "gap", text: gap.label, x, y: (top + bottom) / 2 });
  }
  paths.push({ name: "ground", d: areasOf(thinned) });
  for (const band of seenBands) {
    const span = spanOf(band), textWidth = widthOf("band", band.label), x = findSeat(span, textWidth);
    paths.push({ name: "band", d: areasOf(drawn.map((spots) => thin(cut(spots, ...span)))), color: band.color });
    // 字の上まで地面が在る所だけ。低い所や切れ目に置くと、線が字を横切る
    const hasGround = x !== null && drawn.some((spots) => spots[0].x <= x && spots.at(-1).x >= x + textWidth && cut(spots, x, x + textWidth).every(({ y }) => y <= bottom - fontSize * 1.25));
    if (hasGround) texts.push({ name: "band", text: band.label, x, y: bottom - fontSize * 0.7 });
  }
  for (const mark of seenMarks) paths.push({ name: "mark-area", d: boxOf(spanOf(mark), top, bottom) });

  const takenY = [];
  for (const tick of [...seenTicks].sort((a, b) => Number(!!b.isStrong) - Number(!!a.isStrong))) {
    const y = toY(tick.y), name = nameOf(tick);
    if (takenY.some((other) => Math.abs(other - y) < row)) continue;
    takenY.push(y);
    paths.push({ name: `${name}-line`, d: `M${px(left)} ${px(y)}H${px(right)}` });
    texts.push({ name, text: tick.label, x: left - space - widthOf(name, tick.label), y });
  }
  paths.push({ name: "line", d: thinned.map(strokeOf).join("") });
  if (hereX !== null) paths.push({ name: "here-line", d: `M${px(hereX)} ${px(rowCount * row)}V${px(bottom)}` });

  // 両端の字。1 行に入らなければ、右の字を次の行へ
  const rightWidth = widthOf("end", ends.right), firstY = bottom + row * 0.75, lastY = left + widthOf("end", ends.left) + space + rightWidth > right ? firstY + row : firstY;
  texts.push({ name: "end", text: ends.left, x: left, y: firstY }, { name: "end", text: ends.right, x: right - rightWidth, y: lastY });
  return { width, height: Math.ceil(lastY + row / 2), label, plot: { left, right, top, bottom }, paths: paths.filter(({ d }) => d),
    texts: texts.map((text) => ({ ...text, x: px(text.x), y: px(text.y) })),
    dot: hereX !== null && here.y !== null ? { x: px(hereX), y: px(toY(here.y)) } : null };
};

// ---- 振る舞い ----

/**
 * @param {object} ports
 * @param {() => Size} ports.measure  いまの幅と字の大きさ。見えていないあいだは、幅が 0
 * @param {(name: string, text: string) => number} ports.widthOf
 * @param {(picture: Picture | null) => void} ports.draw  null なら消す
 */
const createLineGraphBehavior = ({ measure, widthOf, draw }) => {
  let graph = null, drawnSize = null;
  const render = (size) => {
    if (!graph || !size.width) return;
    drawnSize = size;
    draw(layGraph(graph, size, widthOf));
  };
  return {
    show(next) { graph = next; drawnSize = null; render(measure()); },
    clear() { graph = null; drawnSize = null; draw(null); },
    /** 大きさが替わったかもしれない。幅も字の大きさも同じなら、描き直さない。描くと高さが替わり、また呼ばれるので */
    resize() { const size = measure(); if (size.width !== drawnSize?.width || size.fontSize !== drawnSize?.fontSize) render(size); },
  };
};

// ---- 要素 ----

const TAG = "konjaku-line-graph";
// SVG の名前空間は、ブラウザが HTML から作った空の 1 つから読む。住所の形の名なので、書くと、外へ頼む相手に見える
const readSvgNamespace = () => {
  const box = document.createElement("div");
  box.insertAdjacentHTML("beforeend", "<svg></svg>");
  return box.firstChild.namespaceURI;
};
let svgNamespace = null;   // 要素を登録するときに読む。import しただけでは、画面に触らない
const createShape = (tag, name, attributes, ...children) => {
  const shape = document.createElementNS(svgNamespace, tag);
  shape.setAttribute("class", `line-graph__${name}`);
  for (const [key, value] of Object.entries(attributes)) shape.setAttribute(key, value);
  shape.append(...children);
  return shape;
};

/** 要素を登録する。2 回呼んでもよい。イベントは出さない。 */
const defineLineGraph = () => {
  if (customElements.get(TAG)) return;
  svgNamespace = readSvgNamespace();
  customElements.define(TAG, class extends HTMLElement {
    #sizes = null;
    #picture = null;
    #behavior = createLineGraphBehavior({ draw: (picture) => this.#draw(picture), widthOf: (name, text) => this.#widthOf(name, text),
      measure: () => ({ width: this.isConnected ? this.clientWidth : 0, fontSize: Number.parseFloat(getComputedStyle(this).fontSize) }) });

    connectedCallback() {
      this.#sizes = new ResizeObserver(() => this.#behavior.resize());
      this.#sizes.observe(this);
      this.#behavior.resize();
    }
    disconnectedCallback() { this.#sizes.disconnect(); }

    /** グラフを描く。もう一度渡すと、丸ごと描き直す。 @param {Graph} graph */
    show(graph) { this.#behavior.show(graph); }
    /** グラフを消す。 */
    clear() { this.#behavior.clear(); }

    // 字の幅は、置く字と同じ書き方の、見えない 1 つで計る
    #widthOf(name, text) {
      const ruler = createShape("text", `text line-graph__${name}`, {}, text), box = createShape("svg", "ruler", {}, ruler);
      this.append(box);
      const width = ruler.getComputedTextLength();
      box.remove();
      return width;
    }
    #draw(picture) {
      this.#picture?.remove(); this.#picture = null;
      if (!picture) return;
      const { width, height, label, plot, paths, texts, dot } = picture, size = { width: plot.right - plot.left, height: plot.bottom - plot.top };
      const isTall = ({ name }) => name === "here-line";   // この線だけは、線を描く枠の上の、字まで伸びる
      const shapesOf = (some) => some.map(({ name, d, color }) => { const shape = createShape("path", name, { d }); if (color) shape.style.fill = color; return shape; });
      this.#picture = createShape("svg", "picture", { role: "img", "aria-label": label, width, height }, createShape("g", "drawing", { "aria-hidden": "true" },   // 読み上げは 1 文だけ。中の字を 1 つずつ読ませない
        createShape("svg", "plot", { x: plot.left, y: plot.top, ...size, viewBox: [plot.left, plot.top, size.width, size.height].join(" ") }, ...shapesOf(paths.filter((path) => !isTall(path)))),
        ...shapesOf(paths.filter(isTall)), ...(dot ? [createShape("circle", "dot", { cx: dot.x, cy: dot.y, r: DOT_RADIUS })] : []),
        ...texts.map(({ name, text, x, y }) => createShape("text", `text line-graph__${name}`, { x, y }, text))));
      this.append(this.#picture);
    }
  });
};

export { createLineGraphBehavior, defineLineGraph, layGraph };
