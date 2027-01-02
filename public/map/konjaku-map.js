// 地図 <konjaku-map>。選んだ場所を真ん中に、下地、土地の色、空中写真、その場所の ●、出典を置く。
//   何枚届いたかを数で知らせる。答え、見かた、絵の住所、下地の描き方、色の意味、画面の幅は知らない。id を持たず、1 画面に何枚も置ける。
//   中は 2 つ。振る舞い（何を敷くか、どの返事を数えるか。DOM を知らない）と、要素（DOM に触るのはここだけ。決めない）。
//   readonly は、利用者のクリック・指・矢印キーで動かない形。指はブラウザに任せ、ページの送りを止めない。画面からの頼みは効く。
//   いまは、この形だけ。readonly の無い形の操作は、まだ無い。
//
// 使い方: 画面の初めに defineMap() を 1 回呼ぶ。大きさは、画面の CSS が決める。器を測って合わせ、替わったら敷き直す。頼むのはメソッド、知らせるのはイベント
// 環境: import は、ブラウザと Node。defineMap は、ブラウザだけ

import * as KonjakuBounds from "../domain/point/bounds.js";
import * as KonjakuGeo from "../domain/point/geo.js";
import { toMapCredit } from "../text/map-credit.js";
import { centerWindow, layTiles, pixelAt } from "./map-range.js";

/**
 * @typedef {{ lon: number, lat: number }} Point
 * @typedef {{ key: string, zoom: number, urlAt: (zoom: number, x: number, y: number) => string }} Photo  key は、どの写真か。同じ場所でも、key が違えば別の絵
 * @typedef {{ width: number, height: number }} Size
 * @typedef {{ aimY: number | null, coveredTop?: number }} Aim  aimY は、印の高さ（上の端から px）。null なら、縦の真ん中。coveredTop は、上から隠れている高さ。そこに掛かる名は、下地が出さない
 * @typedef {"pending" | "loaded" | "failed"} Arrival
 * @typedef {{ x: number, y: number, url: string, left: string, top: string, width: string, height: string, arrival: Arrival }} Tile
 * @typedef {{ left: number, top: number, w: number, h: number, z: number, coveredTop: number, photoMode: boolean, scale: number }} Range  映っている所（縮尺 z の画素）。coveredTop は、上から隠れている高さ。photoMode は、写真の下に居る。scale は、このあと器に合わせて伸ばす倍率。描き手は、その分だけ細かく描く（置く所と大きさは、伸ばす前のまま）
 * @typedef {{ width: number, height: number, x: number, y: number }} Stretch  下地の広さ（タイルの画素）と、器に合わせて伸ばす、横と縦の倍率
 * @typedef {{ sentence: string, isProcessed: boolean }} BaseCredit
 * @typedef {{ x: number, y: number, sentence: string }} MarkName  地図の上の印が、名を出している所（縮尺の画素）
 * @typedef {object} Painter  下地の描き手。render は、置く・動かす・大きさを替えるの、どれでも呼ぶ。getStatus の答えが替わったら、作るときに渡した changed を呼ぶ
 * @property {Element} surface  面
 * @property {Element | null} text  字。面と 1 枚なら null
 * @property {Element | null} water  水の所だけの絵。無ければ null
 * @property {BaseCredit} credit
 * @property {(range: Range) => void} render
 * @property {() => void} colorScheme  画面の明暗が替わった
 * @property {() => "pending" | "ok" | "unreachable"} getStatus
 * @property {() => void} dispose
 * @property {(isShown: boolean) => void} [setWaterVisible]  water が在れば、要る
 * @property {(names: MarkName[]) => void} [excludeMarkNames]  同じ名の字を出さない
 * @typedef {{ zoom: number, painters: ((ports: { changed: () => void }) => Painter)[] }} Base  painters は、使いたい順。読めなければ、次へ替える
 * @typedef {{ credit: BaseCredit | null, hasLabels: boolean }} BaseChange  hasLabels は、字を、面と別に出しているか
 * @typedef {object} Colors  下地に重ねる土地の色。写真と一緒に渡すと、写真の下に隠れる
 * @property {string} key  どの資料か。同じなら、濃さだけを替えても読み直さない
 * @property {number} zoom
 * @property {(bounds: object, options: { signal: AbortSignal, onMap: (answer: object) => void }) => Promise<{ state: string, errorCode: string | null }>} readWithin  範囲に掛かる絵を、1 枚ずつ答えで返す。在れば、value は { image, map, bounds } か { paint, map, bounds }。1 枚も頼めなければ、返りの state が ok でない
 *   image は、1 画素が縮尺 zoom の 1 画素の絵。paint は、絵の代わりに塗る関数（Paint）
 * @property {number | string} opacity  濃さ。CSS の opacity に書ける値
 * @property {boolean} isBaseGray  下地を灰色にするか。下地の色と、土地の色を見まちがえないように
 * @typedef {(context: CanvasRenderingContext2D, toPoint: (point: Point) => { x: number, y: number }) => void} Paint  1 枚の bounds の外は、塗っても出ない。toPoint は、塗る位置を、画素にそろえて返す。投げたら、その 1 枚だけ、読めなかった枚に数える。器が替わると、もう一度呼ぶ
 * @typedef {{ left: number, top: number, width: number, height: number, zoom: number }} Frame  映っている所（縮尺 zoom の画素）
 * @typedef {Frame & { key: string, state: "pending" | "done", loaded: number, absent: number, failed: number, errorCodes: (string | null)[], pictures: { map: unknown, x: number, y: number, left: number, top: number }[] }} ColorsArrive
 *   absent は、資料が無い枚。failed は、読めなかった枚で、errorCodes は、そのわけ（枚ごとに 1 つ。塗れなかった枚は null）。pictures は読めた枚で、map は readWithin が渡した物のまま、x・y は枚の番号、left・top は映っている所の左上から見た位置
 * @typedef {{ key: string, loaded: number, failed: number, total: number, center: Arrival }} PhotoArrive  center は、選んだ場所が乗っている 1 枚
 */

// ---- 振る舞い ----

const TILE = 256;
// 緯度経度を通すと、画素の位置がごくわずかにずれる。ちょうど画素の境に在る端が、隣の列へ移らないように、ずれより粗い目でそろえる
const FINE_STEPS = 2 ** 26;
const alignPixel = (value) => Math.round(value * FINE_STEPS) / FINE_STEPS;

// 1 対 1。器の大きさの分だけ敷く。端がタイルの境にちょうど重なったら、隣の 1 列も頼む（すぐ動かせるように）
const layActualSize = ({ left, top, width, height }) => {
  const placed = [];
  for (let x = Math.floor(left / TILE); x <= Math.floor((left + width) / TILE); x++)
    for (let y = Math.floor(top / TILE); y <= Math.floor((top + height) / TILE); y++)
      placed.push({ x, y, left: `${x * TILE - left}px`, top: `${y * TILE - top}px`, width: `${TILE}px`, height: `${TILE}px` });
  return placed;
};
// 切り取る広さを決めて、器に合わせて伸ばす。1 画素も掛からない枚は頼まない
const layStretched = (frame, zoom) => layTiles(frame, zoom).map(({ x, y, left, top, width, height }) => (
  { x, y, left: `${left}%`, top: `${top}%`, width: `${width}%`, height: `${height}%` }));

/**
 * @param {object} ports
 * @param {(shown: { tiles: Tile[], aimY: number | null, credit: { label: string, href: string } | null, colors: Colors | null, painter: Painter | null, isWaterShown: boolean, stretch: Stretch | null }) => void} ports.draw  いま要る絵の全部、印の高さ、出典、色の濃さと下地の灰色、下地。stretch は、1 対 1 なら null。同じ 1 枚は、同じ物を渡す。もう在る絵は、この中で arrive を呼んでよい
 * @param {() => Size} ports.measure  器の大きさ。覚えておくと、高さと印が一緒に替わったときに、要らない枚まで頼む
 * @param {(detail: PhotoArrive) => void} ports.tell
 * @param {(detail: BaseChange) => void} [ports.tellBase]  下地を出した、替えた、しまった
 * @param {{ begin: (frame: Frame | null) => void, add: (image: unknown, left: number, top: number) => void, paint: (paint: Paint, area: { left: number, top: number, right: number, bottom: number }, locate: (point: Point) => { x: number, y: number }) => void, measureUncolored: () => number }} [ports.canvas]
 *   土地の色を描く所。begin は、前の色を消して始める。null なら、しまう。area と locate は、映っている所の左上から見た、1 枚の四角と、点の位置。paint が投げたら、その四角を空に戻して、投げ直す
 * @param {(detail: ColorsArrive) => void} [ports.tellColors]
 */
const createMapBehavior = ({ draw, measure, tell, tellBase = () => {}, canvas = { begin() {}, add() {}, paint() {}, measureUncolored: () => 1 }, tellColors = () => {} }) => {
  let center = null, photo = null, span = null, aimY = null, size = { width: 0, height: 0 };   // size は、いま敷いてある大きさ
  let tiles = new Map(), isRunning = false, isDrawing = false, isPainting = false;
  let base = null, painter = null, toldPainter = null, painterIndex = 0, coveredTop = 0, wantsWater = false, markNames = [];
  let colors = null, coloredPlace = null, coloring = new AbortController(), colorErrorCodes = [], isColored = false;   // coloredPlace は、いま塗ってある資料と所。isColored は、そこを塗り終えたか。colorErrorCodes は、そこで読めなかったわけ
  // painterIndex は、外して付け直しても戻さない。読めなかった描き手を、もう一度は試さない

  // 1 対 1 で映っている所。隠れていて測れないあいだは null
  const findFrame = (zoom) => {
    if (!center || !size.width || !size.height) return null;
    const { x, y } = KonjakuGeo.position(center, zoom);
    return { left: x * TILE - size.width / 2, top: y * TILE - (aimY ?? size.height / 2), ...size };
  };
  // 映っている所。広さを渡した地図では、器の大きさによらず、その広さ
  const findWindow = (zoom) => (span ? size.width && size.height && center ? centerWindow(pixelAt(center, zoom), span) : null : findFrame(zoom));
  const stretch = () => (span ? { ...span, x: size.width / span.width, y: size.height / span.height } : null);
  const place = () => {
    if (!photo || !center) return [];
    if (span) return layStretched(centerWindow(pixelAt(center, photo.zoom), span), photo.zoom);
    const frame = findFrame(photo.zoom);
    return frame ? layActualSize(frame) : [];
  };

  const dropPainter = () => { painter?.dispose(); painter = null; };
  const isLastPainter = () => painterIndex >= base.painters.length - 1;
  const createPainter = (create) => {
    let made = null;
    made = create({ changed: () => {   // 描いている途中の知らせは、描き終えてから getStatus で見る
      if (!isPainting && made && made === painter && !isLastPainter() && made.getStatus() === "unreachable") sync();
    } });
    try {
      if (wantsWater && made.water) made.setWaterVisible(true);
      if (markNames.length) made.excludeMarkNames?.(markNames);
    } catch (error) { made.dispose(); throw error; }
    return made;
  };
  // いまの描き手で描く。返すのは、次の描き手に替えるわけ。替えないなら null
  const paint = (range) => {
    const isUnread = () => !isLastPainter() && painter.getStatus() === "unreachable";
    isPainting = true;
    try {
      painter ??= createPainter(base.painters[painterIndex]);
      if (!isUnread()) painter.render(range);
      return isUnread() ? "読めない" : null;
    } catch (error) {
      if (isLastPainter()) throw error;
      return error;
    } finally { isPainting = false; }
  };
  // 下地を描く。読めなければ、丸ごと次の描き手に替える。混ぜると、1 枚の地図に 2 つの描き方が並ぶ。最後の描き手の先は無い
  const renderBase = () => {
    const frame = base?.painters.length && findWindow(base.zoom);
    if (!frame) return;
    const range = { left: frame.left, top: frame.top, w: frame.width, h: frame.height, z: base.zoom, coveredTop: span ? 0 : coveredTop, photoMode: !!photo, scale: stretch()?.x ?? 1 };
    for (let reason = paint(range); reason; reason = paint(range)) {
      console.warn("下地を、次の描き方に替えた", reason);
      dropPainter(); painterIndex++;
    }
  };
  // 映っている所の色を読んで塗る。動いたら、前の所の返事は捨てる
  const colorIn = async (frame) => {
    const { key, zoom, readWithin } = colors, { signal } = coloring, pictures = [], errorCodes = colorErrorCodes = []; let absent = 0;
    const tellNow = (state) => tellColors({ key, state, loaded: pictures.length, absent, failed: errorCodes.length, errorCodes: [...errorCodes], ...frame, pictures: [...pictures] });
    const pointAt = (x, y) => ({ lon: KonjakuGeo.longitude(x / TILE, zoom), lat: KonjakuGeo.latitude(y / TILE, zoom) });
    const locate = (point) => { const { x, y } = KonjakuGeo.position(point, zoom); return { x: x * TILE - frame.left, y: y * TILE - frame.top }; };
    const bounds = KonjakuBounds.createBounds(pointAt(frame.left, frame.top), pointAt(frame.left + frame.width, frame.top + frame.height));
    tellNow("pending");
    const result = bounds && await readWithin(bounds, { signal, onMap: ({ state, errorCode, value }) => {
      if (signal.aborted) return;
      if (state === "absent") { absent++; return; }
      if (state !== "ok") { errorCodes.push(errorCode); return; }
      const corner = KonjakuGeo.position(value.bounds.northWest, zoom), x = Math.round(corner.x), y = Math.round(corner.y), left = x * TILE - frame.left, top = y * TILE - frame.top;
      if (!value.paint) canvas.add(value.image, left, top);
      else try { const end = KonjakuGeo.position(value.bounds.southEast, zoom); canvas.paint(value.paint, { left, top, right: Math.round(end.x) * TILE - frame.left, bottom: Math.round(end.y) * TILE - frame.top }, locate); }
      catch (error) { console.warn("土地の色の 1 枚を塗れなかった", error); errorCodes.push(null); return; }
      pictures.push({ map: value.map, x, y, left, top });
    } });
    if (signal.aborted) return;
    if (result && result.state !== "ok") errorCodes.push(result.errorCode);
    isColored = true;
    tellNow("done");
  };
  const findColorFrame = () => {
    if (!colors || !center) return null;
    if (span) return { ...centerWindow(pixelAt(center, colors.zoom), span), zoom: colors.zoom };
    const frame = findFrame(colors.zoom);
    return frame && { ...frame, left: alignPixel(frame.left), top: alignPixel(frame.top), zoom: colors.zoom };
  };
  const renderColors = () => {
    const frame = findColorFrame();
    const next = frame && JSON.stringify([colors.key, frame]);
    if (next === coloredPlace) return;
    coloredPlace = next; isColored = false;
    coloring.abort(); coloring = new AbortController();
    canvas.begin(frame);
    if (frame) colorIn(frame);
  };
  const report = () => {
    if (!photo || !center) return;
    const all = [...tiles.values()], count = (arrival) => all.filter((tile) => tile.arrival === arrival).length;
    const at = KonjakuGeo.position(center, photo.zoom), x = Math.floor(at.x), y = Math.floor(at.y);
    tell({ key: photo.key, loaded: count("loaded"), failed: count("failed"), total: all.length,
      center: all.find((tile) => tile.x === x && tile.y === y)?.arrival ?? "pending" });
  };
  const sync = () => {
    if (!isRunning) return;
    size = measure();
    renderBase();
    const next = new Map();
    for (const spot of place()) {
      const id = [photo.key, photo.zoom, spot.x, spot.y].join("/"), known = tiles.get(id);
      next.set(id, known ? Object.assign(known, spot) : { ...spot, url: photo.urlAt(photo.zoom, spot.x, spot.y), arrival: "pending" });
    }
    tiles = next;
    isDrawing = true;
    try { draw({ tiles: [...tiles.values()], aimY, credit: toMapCredit({ hasPhoto: !!photo, hasColors: !!colors, hasBase: !!painter }), colors, painter, isWaterShown: wantsWater && !!painter?.water, stretch: stretch() }); } finally { isDrawing = false; }
    if (painter !== toldPainter) { toldPainter = painter; tellBase({ credit: painter?.credit ?? null, hasLabels: !!painter?.text }); }
    renderColors();
    report();
  };

  return {
    /** 真ん中の場所。印の高さも一緒に替わるなら、1 回で渡す。分けると、あいだの所の絵まで頼む。 @param {Point} point @param {Aim} [aim] */
    moveTo(point, aim = { aimY, coveredTop }) { center = point; ({ aimY, coveredTop = 0 } = aim); sync(); },
    /** 何を見せるか。渡した物だけが替わる。null なら、しまう。 @param {{ photo?: Photo | null, colors?: Colors | null, span?: Size | null, base?: Base | null }} next */
    show(next) {
      const before = base;
      ({ photo, colors, span, base } = { photo, colors, span, base, ...next });
      if (base !== before) { dropPainter(); painterIndex = 0; }
      sync();
    },
    /** 下地の水を、面に重ねた色の上に出すか。 @param {boolean} next */
    setWater(next) { if (next !== wantsWater) { wantsWater = next; if (painter?.water) painter.setWaterVisible(next); sync(); } },
    /** 地図の上の印が、名を出している所。地図を引くたびに呼んでよい。 @param {MarkName[]} next */
    setMarkNames(next) { if (JSON.stringify(next) !== JSON.stringify(markNames)) { markNames = next; painter?.excludeMarkNames?.(next); } },
    /** 画面の明暗が替わった。 */
    recolor() { painter?.colorScheme(); },
    /** 器の大きさが替わったかもしれない。替わっていなければ、何もしない。 */
    resize() { const next = measure(); if ((!span || base || colors) && (next.width !== size.width || next.height !== size.height)) sync(); },
    /** 読めなかった絵だけを、頼み直す。 */
    reload() { for (const [id, tile] of tiles) if (tile.arrival === "failed") tiles.delete(id); sync(); },
    /** 読めなかった土地の色が在れば、いまの所を読み直す。無ければ、何もしない。 */
    reloadColors() { if (isRunning && colorErrorCodes.length) { coloredPlace = null; renderColors(); } },
    /** 映っている所のうち、色の無い画素の割合（0〜1）。塗り終えていなければ null。画素を読み返すので、要るときだけ呼ぶ。 */
    measureUncolored() { return isColored ? canvas.measureUncolored() : null; },
    /** 1 枚の返事。もう敷いていない 1 枚（前の年代、前の場所）の返事は捨てる。 @param {Tile} tile @param {Arrival} arrival */
    arrive(tile, arrival) {
      if (![...tiles.values()].includes(tile)) return;
      tile.arrival = arrival;
      if (!isDrawing) report();
    },
    /** 画面に付いた。付く前に頼まれた物も、ここから敷く。 */
    start() { isRunning = true; sync(); },
    /** 画面から外れた。敷いた絵は捨てる。頼まれたことは覚えていて、付け直したら敷き直す。 */
    stop() { isRunning = false; tiles = new Map(); dropPainter(); coloring.abort(); coloredPlace = null; isColored = false; },
  };
};

// ---- 要素 ----

const TAG = "konjaku-map";
const createPart = (className, style, ...inside) => {
  const part = document.createElement("div");
  part.className = className; part.style.cssText = style; part.append(...inside);
  return part;
};
/** 出典のリンク。部品を使わない小さな地図も、ここから作る。見た目は、使う画面の CSS。 @param {{ label: string, href: string }} credit */
const createCreditLink = ({ label, href }) => {
  const link = document.createElement("a"), text = document.createElement("span");
  link.className = "frame__cite"; link.href = href; link.target = "_blank"; link.rel = "noopener";
  text.className = "frame__citeText"; text.textContent = label; link.append(text);
  return link;
};
// 1 枚ぶんを、その四角の中だけに塗る。四角も角も画素にそろえる。半端だと、隣の枚との境に線が出る
//   資料の端は、四角の端からごくわずかにずれている。別々にそろえると 1 画素離れることがあるので、端に在る角は、四角の端に合わせる
const EDGE_GAP = 0.01;
const paintInside = (context, scale, paint, { left, top, right, bottom }, locate) => {
  const snap = (value) => Math.round(value * scale) / scale, x = snap(left), y = snap(top), width = snap(right) - x, height = snap(bottom) - y;
  const snapTo = (value, edges) => snap(edges.find((edge) => Math.abs(value - edge) < EDGE_GAP) ?? value);
  context.save();
  try {
    context.beginPath(); context.rect(x, y, width, height); context.clip();
    paint(context, (point) => { const at = locate(point); return { x: snapTo(at.x, [left, right]), y: snapTo(at.y, [top, bottom]) }; });
  } catch (error) { context.restore(); context.save(); context.clearRect(x, y, width, height); throw error; } finally { context.restore(); }
};
const measureClear = (context) => {
  const { data } = context.getImageData(0, 0, context.canvas.width, context.canvas.height); let clearCount = 0;
  for (let i = 3; i < data.length; i += 4) if (data[i] < 8) clearCount++;
  return clearCount / (data.length / 4);
};

/**
 * 要素を登録する。2 回呼んでもよい。
 * 属性（付けたときに読む）:
 *   readonly        利用者の操作では動かない。出典は、一覧へのリンクを 1 本出す
 *   loading="lazy"  見えるまで頼まない
 *   label="…"       ● の上に出す札の字。無ければ ● だけ
 * イベント（親へは上がらない）:
 *   photo-arrive    頼んだときと、1 枚の返事のたびに出る。detail は PhotoArrive
 *   colors-arrive   土地の色を読み始めたときと、映っている所の全部の返事がそろったときに出る。detail は ColorsArrive
 *   base-change     下地を出した、次の描き方に替えた、しまった。detail は BaseChange
 */
const defineMap = () => {
  if (customElements.get(TAG)) return;
  customElements.define(TAG, class extends HTMLElement {
    #images = new Map();
    #photoLayer = null;
    #marks = [];
    #creditBox = null;
    #credit = null;   // いま出している出典
    #boxes = [];   // 下が絵、上が印と出典。重なりは、この 2 つの順だけで決まる。絵を足すときは、下へ
    #surface = null; #water = null; #text = null;   // 下地の 3 つの層
    #painter = null;   // いま置いてある下地
    #colorLayer = null; #colorContext = null;
    #coloring = null;   // いま塗ってある所と、もう届いた分の塗り方と、塗ったときの器の幅
    #listening = null;
    #sizes = null;
    #behavior = createMapBehavior({ draw: (shown) => this.#draw(shown), measure: () => ({ width: this.clientWidth, height: this.clientHeight }),
      tell: (detail) => this.dispatchEvent(new CustomEvent("photo-arrive", { detail })),
      tellBase: (detail) => this.dispatchEvent(new CustomEvent("base-change", { detail })),
      tellColors: (detail) => this.dispatchEvent(new CustomEvent("colors-arrive", { detail })),
      canvas: { begin: (frame) => this.#beginColors(frame), add: (...part) => this.#addColor((context) => context.drawImage(...part)),
        paint: (paint, area, locate) => this.#addColor((context, scale) => paintInside(context, scale, paint, area, locate)),
        measureUncolored: () => measureClear(this.#colorContext) } });

    connectedCallback() {
      const label = this.getAttribute("label"), whole = "position:absolute;inset:0";
      this.#listening = new AbortController();
      [this.#surface, this.#water, this.#colorLayer, this.#photoLayer, this.#text] = ["base", "base-water", "paint", "photo", "base-text"].map((name) => {
        const layer = createPart("layer", `${whole};overflow:hidden`);
        layer.dataset.layer = name;
        return layer;
      });
      this.#painter = null;
      this.#marks = [createPart("me", "position:absolute;left:50%;transform:translate(-50%,-50%)")];
      if (label !== null) { this.#marks.push(createPart("me-label", "position:absolute", label)); }
      this.#creditBox = createPart("", "pointer-events:auto"); this.#credit = null;
      this.#boxes = [createPart("", whole, this.#photoLayer), createPart("", `${whole};pointer-events:none`, ...this.#marks, this.#creditBox)];
      this.append(...this.#boxes);
      this.#sizes = new ResizeObserver(() => this.#behavior.resize());
      this.#sizes.observe(this);
      this.#behavior.start();
    }
    disconnectedCallback() {
      this.#listening.abort(); this.#sizes.disconnect(); this.#behavior.stop(); this.#coloring = null;
      for (const box of this.#boxes) box.remove();
      this.#images.clear();
    }

    /** 真ん中の場所と、印の高さ。高さは、渡さなければ、前のまま。初めは縦の真ん中。span を渡した地図では、いつも真ん中。 @param {Point} point @param {Aim} [aim] */
    moveTo(point, aim) { this.#behavior.moveTo(point, aim); }
    /** 何を見せるか。渡した物だけが替わる。span を渡すと、その広さ（タイルの画素）を器に合わせて伸ばす。無ければ 1 対 1。下地は、字も一緒に伸びる。 @param {{ photo?: Photo | null, colors?: Colors | null, span?: Size | null, base?: Base | null }} next */
    show(next) { this.#behavior.show(next); }
    /** 下地の水を、面に重ねた色の上に出すか。 @param {boolean} isShown */
    setWater(isShown) { this.#behavior.setWater(isShown); }
    /** 地図の上の印が、名を出している所。同じ名の字を、下地は出さない。 @param {MarkName[]} names */
    setMarkNames(names) { this.#behavior.setMarkNames(names); }
    /** 画面の明暗が替わった。部品は、自分では聞かない。 */
    recolor() { this.#behavior.recolor(); }
    /** 読めなかった絵だけを、頼み直す。 */
    reloadPhoto() { this.#behavior.reload(); }
    /** 読めなかった土地の色が在れば、いまの所を読み直す。 */
    reloadColors() { this.#behavior.reloadColors(); }

    /** 映っている所のうち、土地の色の無い画素の割合（0〜1）。まだ塗っていないか、途中なら null。 */
    measureUncolored() { return this.#behavior.measureUncolored(); }

    #draw({ tiles, aimY, credit, colors, painter, isWaterShown, stretch }) {
      if (this.#painter !== painter) {
        this.#painter = painter;
        this.#water.remove();   // 面を置き直すので、水も、下でその上へ置き直す
        for (const [layer, part] of [[this.#surface, painter?.surface], [this.#water, painter?.water], [this.#text, painter?.text]]) layer.replaceChildren(...(part ? [part] : []));
        if (painter) this.#boxes[0].prepend(this.#surface); else this.#surface.remove();
        if (painter?.text) this.#photoLayer.after(this.#text); else this.#text.remove();
      }
      if (isWaterShown !== this.#water.isConnected) { if (isWaterShown) this.#surface.after(this.#water); else this.#water.remove(); }   // 空の層を、上に残さない
      for (const layer of [this.#surface, this.#water, this.#text]) Object.assign(layer.style, stretch
        ? { inset: "0 auto auto 0", width: `${stretch.width}px`, height: `${stretch.height}px`, transformOrigin: "0 0", transform: `scale(${stretch.x}, ${stretch.y})` }
        : { inset: "0", width: "", height: "", transformOrigin: "", transform: "" });
      for (const layer of [this.#surface, this.#text]) layer.style.filter = colors?.isBaseGray ? "grayscale(1)" : "";
      if (colors) this.#colorLayer.style.opacity = colors.opacity;
      if (stretch && this.#coloring && this.#coloring.width !== this.clientWidth) this.#beginColors(this.#coloring.frame, this.#coloring.parts);
      if (this.hasAttribute("readonly") && this.#credit !== credit) {   // 同じなら作り直さない。焦点が飛ぶ
        this.#credit = credit; this.#creditBox.replaceChildren(...(credit ? [createCreditLink(credit)] : []));
      }
      for (const mark of this.#marks) mark.style.top = aimY === null ? "50%" : `${aimY}px`;
      for (const tile of tiles) {
        const image = this.#images.get(tile) ?? this.#request(tile);
        for (const side of ["left", "top", "width", "height"]) image.style[side] = tile[side];
      }
      const needed = new Set(tiles);
      for (const [tile, image] of this.#images) if (!needed.has(tile)) { image.remove(); this.#images.delete(tile); }
    }
    #addColor(part) { part(this.#colorContext, this.#coloring.scale); this.#coloring.parts.push(part); }
    // parts は、もう届いた分の塗り方。器の大きさだけが替わったときは、それで塗り直す。頼み直さない
    #beginColors(frame, parts = []) {
      const scale = frame && Math.min(devicePixelRatio || 1, 2) * (this.clientWidth || frame.width) / frame.width;   // 器に合わせて伸ばす地図でも、ぼけないように
      this.#coloring = frame && { frame, parts, scale, width: this.clientWidth };
      if (!frame) { this.#colorLayer.replaceChildren(); this.#colorLayer.remove(); return; }
      if (!this.#colorLayer.firstChild) {
        const canvas = document.createElement("canvas");
        canvas.style.cssText = "position:absolute;inset:0;width:100%;height:100%";
        this.#colorContext = canvas.getContext("2d", { willReadFrequently: true });   // 画素は手元に置く。GPU に積むと、引いて止めたあとに 1 秒前後止まることがあった（GPU を CPU で真似た Chromium で実測）
        this.#colorLayer.append(canvas); this.#photoLayer.before(this.#colorLayer);
      }
      const context = this.#colorContext;
      context.canvas.width = Math.round(frame.width * scale); context.canvas.height = Math.round(frame.height * scale);   // 大きさを入れると、前の色も消える
      context.setTransform(scale, 0, 0, scale, 0, 0);
      context.imageSmoothingEnabled = false;   // 隣の区分と混ざった色を作らない
      for (const part of parts) part(context, scale);
    }
    #request(tile) {
      const image = new Image(), signal = this.#listening.signal;
      const settle = (arrival) => { image.hidden = arrival === "failed"; this.#behavior.arrive(tile, arrival); };   // 隠さないと、灰色の枠が残る
      image.alt = ""; image.style.position = "absolute";
      if (this.getAttribute("loading") === "lazy") image.loading = "lazy"; else image.decoding = "async";
      image.addEventListener("load", () => settle("loaded"), { signal });
      image.addEventListener("error", () => settle("failed"), { signal });
      image.src = tile.url;
      this.#photoLayer.append(image);
      this.#images.set(tile, image);
      if (image.complete && image.naturalWidth) settle("loaded");   // ブラウザが持っていた。合図を待つと、届いた絵を、まだだと言う間ができる
      return image;
    }
  });
};

export { createCreditLink, createMapBehavior, defineMap };
