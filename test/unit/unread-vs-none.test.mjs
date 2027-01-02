// 「読めない」を「無い」にしないこと。資料を読む口、見かたの席、「近く」の一覧、土地の高さで見る。
//   状態の見分けと字の全部の組は、静的検査が見ている。ここは、その前と後ろ（返事を状態にする所と、状態を受けて動く所）。

import { test } from "node:test";
import assert from "node:assert/strict";
import { createModeBarBehavior } from "../../public/components/mode-bar/mode-bar.js";
import { combineHeightStates } from "../../public/domain/land/elevation.js";
import { QUICK_RETRY, createAnswerIn, createReply, findNearbyWith, loadScript } from "./lib.mjs";

const settle = async () => { for (let i = 0; i < 20; i++) await new Promise((done) => setImmediate(done)); };

// どの絵も、全部が明治期の水面の色
const [WATER] = new Uint32Array(Uint8Array.of(147, 200, 254, 255).buffer);
// 部品が触る分だけの、偽の要素
const createElement = () => {
  const element = { children: [], style: {}, dataset: {}, hidden: false, parent: null, textContent: "", press: null,
    get firstChild() { return this.children[0] ?? null; }, get isConnected() { return !!this.parent; },
    append(...added) { for (const child of added) { child.parent = this; this.children.push(child); } },
    replaceChildren(...added) { this.children = []; this.append(...added); },
    remove() { if (this.parent) this.parent.children = this.parent.children.filter((x) => x !== this); this.parent = null; },
    addEventListener(type, act) { if (type === "click") this.press = act; }, setAttribute() {}, contains: () => false,
    getContext: () => ({ clearRect() {}, drawImage(image) { if (!image) throw new TypeError("絵ではない"); }, putImageData() {}, createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
      getImageData: (x, y, w, h) => ({ data: new Uint8ClampedArray(new Uint32Array(w * h).fill(WATER).buffer) }) }) };
  return element;
};
const document = { createElement, documentElement: {}, activeElement: null };
const allOf = (element) => [element, ...element.children.flatMap(allOf)];

// reply(url) が返事。返さなければ、上限が来るまで待つ。expire() で、上限が来たことにする
const openSource = (reply) => {
  const limits = [];
  const page = loadScript(["infra/verify.js", "infra/land/gsi-land-cover.js", "domain/point/geo.js"], { ...QUICK_RETRY, document, createImageBitmap: async () => ({}), ImageData: class {},
    AbortSignal: { timeout: (ms) => { const stop = new AbortController(); limits.push({ ms, stop }); return stop.signal; } },
    fetch: (url, { signal }) => new Promise((done, fail) => {
      signal.addEventListener("abort", () => fail(signal.reason));
      Promise.resolve().then(() => reply(url)).then((r) => { if (r) done(r); }, fail);
    }) });
  // 明治期の地図の 1 枚（拡大 16 の番号 1, y）を、画面が塗るときと同じ口で読む
  const { GSI, readImage, readPixels } = page.Konjaku, { longitude, latitude } = page.KonjakuGeo, at = (x, y) => ({ lon: longitude(x, 16), lat: latitude(y, 16) });
  const landCovers = page.KonjakuGsiLandCover.createGsiLandCover({ tilesUrl: GSI, readImage, readPixels });
  const readTile = async (y) => { const states = []; await landCovers.readWithin({ northWest: at(1.25, y + .25), southEast: at(1.75, y + .75) }, { onMap: ({ state }) => states.push(state) }); return states.join(); };
  return { readTile, limits, expire: () => { for (const { stop } of limits) stop.abort(Object.assign(new Error("時間切れ"), { name: "TimeoutError" })); } };
};

test("明治期の地図がいつまでも来なければ、8 秒で「読めない」になる", async () => {
  const { readTile, limits, expire } = openSource(() => null);
  let answer = null;
  readTile(1).then((state) => { answer = state; });
  await settle();
  assert.deepEqual([answer, limits.map((x) => x.ms)], [null, [8000]], "上限を付けずに頼んでいるか、待たずに答えた");
  expire(); await settle();
  assert.equal(answer, "unreachable");
});

test("明治期の地図の 1 枚は、404 だけが「無い」。通信断と 403 と 500 は「読めない」で、覚えないので、あとで届けば読める", async () => {
  let reply = null, asked = 0;
  const { readTile: read } = openSource(() => { asked++; return reply(); });
  const answers = [];
  for (const next of [() => { throw new TypeError("通信断"); }, () => new Response("", { status: 403 }), () => new Response("", { status: 500 }), () => new Response("絵")]) { reply = next; answers.push(await read(1)); }
  assert.deepEqual(answers, ["unreachable", "unreachable", "unreachable", "ok"]);
  reply = () => new Response("", { status: 404 });
  // 通信断だけ、自動でもう 1 回頼む。それもだめなので、あとの 500 では頼まない
  assert.deepEqual([await read(2), await read(1), asked], ["absent", "ok", 6], "404 を「無い」と言わないか、読めた物を頼み直した");
});

// 明治期の 1 点と一帯、写真の 7 年代を、画面と同じ読む口につなぐ。reply(url) が返事。絵の中身が "壊れた" なら、絵に起こせない
const openPictures = (reply) => {
  const asked = [], page = loadScript(["infra/verify.js", "infra/land.js", "infra/land/gsi-land-cover.js", "infra/past/gsi-photos.js", "domain/past/photo-history.js", "domain/point/bounds.js"], { ...QUICK_RETRY, document, ImageData: class {}, AbortSignal,
    createImageBitmap: async (blob) => { if (blob === "壊れた") throw new Error("絵に起こせない"); return {}; }, fetch: async (url) => { asked.push(url); return reply(url); } });
  const { GSI, readImage, readPixels } = page.Konjaku, ports = { tilesUrl: GSI, readImage, readPixels }, landCovers = page.KonjakuGsiLandCover.createGsiLandCover(ports);
  return { page, asked, landCovers, readLandArea: page.KonjakuLand.createReadLandArea(landCovers.readWithin), photos: page.KonjakuGsiPhotos.createGsiPhotos({ ...ports, images: page.KonjakuGsiPhotos.createGsiPhotoImages() }) };
};
const throwError = (name) => () => { throw Object.assign(new Error("x"), { name }); };
const PICTURE_FAILURES = [["404", () => createReply("絵", 404), "absent", "notFound"], ["403", () => createReply("絵", 403), "unreachable", "refused"], ["429", () => createReply("絵", 429), "unreachable", "tooManyRequests"],
  ["500", () => createReply("絵", 500), "unreachable", "serverError"], ["切れた", throwError("TypeError"), "unreachable", "noConnection"], ["時間切れ", throwError("TimeoutError"), "unreachable", "timeout"],
  ["絵が壊れている", () => createReply("壊れた"), "unreachable", "badResponse"]];
const HERE = { lon: 139.7967, lat: 35.6553 };
for (const [name, fail, state, errorCode] of PICTURE_FAILURES) test(`明治期の 1 点と一帯、写真の 7 年代: ${name} は ${state}（${errorCode}）。読めなかったことは覚えず、次は読める`, async () => {
  let reply = fail;
  const { page, asked, readLandArea, landCovers, photos } = openPictures(() => reply()), { ERA_KEYS } = page.KonjakuPhotoHistory;
  const around = { northWest: { lon: HERE.lon - .001, lat: HERE.lat + .001 }, southEast: { lon: HERE.lon + .001, lat: HERE.lat - .001 } };
  const isRead = state === "absent" ? "absent" : "ok", readAll = async () => {
    const found = [await landCovers.findAt(HERE), ...await Promise.all([...ERA_KEYS].map((key) => photos.findAt(HERE, key)))];
    return { found: found.map((answer) => [answer.state, answer.errorCode]), tiles: { ...(await readLandArea(around)).tiles } };
  };
  const { found, tiles } = await readAll(), count = asked.length, all = tiles.ok + tiles.absent + tiles.unreachable;
  assert.deepEqual(found, Array(8).fill([state, errorCode]));
  assert.deepEqual([tiles[state], all > 0], [all, true], "一帯の枚数");
  reply = () => createReply("絵");
  const again = await readAll(), after = asked.length;
  assert.deepEqual([again.tiles[isRead], after > count], [all, state !== "absent"], "無いことだけ、覚えている");
  await readAll();
  assert.equal(asked.length, after, "読めた物は、頼み直さない");
  assert.equal(new Set(asked).size, 8 + all - 1, "一帯のうち 1 枚は、足元の 1 枚と同じ物");
});

test("読む口が覚える数を超える広さを塗っても、全部の枚が渡り、渡した区分と絵は、忘れたあとも使える", async () => {
  let closed = 0; const asked = [];
  const page = loadScript(["infra/verify.js", "infra/land/gsi-land-cover.js", "domain/point/geo.js", "domain/point/bounds.js", "domain/land/nearest-water.js"], { ...QUICK_RETRY, document, ImageData: class {}, AbortSignal,
    createImageBitmap: async () => ({ width: 256, close() { closed++; } }), fetch: async (url) => { asked.push(url); return createReply("絵"); } });
  const { GSI, readImage, readPixels } = page.Konjaku, { longitude, latitude } = page.KonjakuGeo, { readWithin } = page.KonjakuGsiLandCover.createGsiLandCover({ tilesUrl: GSI, readImage, readPixels });
  const paint = async () => { const maps = []; await readWithin({ northWest: { lon: longitude(100.25, 16), lat: latitude(200.25, 16) }, southEast: { lon: longitude(114.75, 16), lat: latitude(209.75, 16) } }, { onMap: (map) => maps.push(map) }); return maps; };
  const first = await paint(), second = await paint();
  assert.deepEqual([first.length, second.length, new Set(asked).size], [150, 150, 150]);
  assert.ok(asked.length > 150, "忘れていない（この検査は何も見ていない）");
  for (const { state, value } of [...first, ...second]) assert.deepEqual([state, value.image.width, value.map.width, value.map.height, page.KonjakuOldWater.findNearestWater({ x: 100.5, y: 100.5 }, { x0: 0, y0: 0, x1: 0, y1: 0, tiles: new Map([["0,0", value.map]]), hasUnread: false })?.px], ["ok", 256, 256, 256, 0]);
  assert.equal(closed, 0, "画面が使っている絵を閉じた");
});

test("選んでいた「写真」が、無いと分かれば知らせて席を外す。1 枚でも読めなければ、知らせず席も残す", async () => {
  // 7 年代。足りない分は、最後の状態で埋める
  const openBar = async (states) => {
    const keys = ["map", "land", "meiji", "photo", "near"], told = []; let left = keys;
    const page = loadScript(["application/land/answer-point.js", "application/place/modes.js"], { document });
    const bar = createModeBarBehavior({ clock: { now: () => 0, after: () => 0, cancel() {} }, view: { drawSeats: (shownKeys) => { left = shownKeys; return false; }, drawSelected() {} }, tell: (type, { key }) => told.push(`${type} ${key}`) });
    bar.start({ keys, shownKeys: keys, selected: "photo" }); bar.reset();
    const answer = (state) => createAnswerIn(page.KonjakuAnswerType.createAnswer, state), eras = [...page.KonjakuPhotoHistory.ERA_KEYS].map((key, i) => ({ key, answer: answer(states[i] ?? states.at(-1)) }));
    let availability;
    await page.KonjakuAnswerPoint.createAnswerPoint({ answerLandform: async () => answer("absent"), findLandCover: async () => answer("absent"), answerPhotoHistory: async () => ({ eras }) })(
      { lon: 139.8, lat: 35.6 }, { onUpdate: (found) => { availability = found.availability; } }).done;
    const { photo } = page.KonjakuModes.toModeStates(availability), ok = { state: "ok" };
    bar.setStates(page.KonjakuModes.toSeatStates({ map: ok, land: ok, meiji: ok, photo, near: ok }));
    return { told, left: left.join() };
  };
  const oneUnread = [0, 3, 6].map((unread) => Array.from({ length: 7 }, (_, i) => (i === unread ? "unreachable" : "absent")));
  assert.deepEqual(await openBar(["absent", "absent"]), { told: ["lose photo"], left: "map,land,meiji,near" });
  for (const states of [["unreachable", "unreachable"], ["absent", "unreachable"], ...oneUnread]) assert.deepEqual(await openBar(states), { told: [], left: "map,land,meiji,photo,near" }, states.join());
});

test("「近く」の一覧は、読めなかったことを全部出し、押せば調べ直しを頼む", () => {
  const page = loadScript(["application/nearby/find-nearby.js", "text/nearby-words.js", "components/near-list/near-list.js"], { document });
  const { KonjakuNearbyWords: words, createNearList } = page, unread = { state: "unreachable", value: null }, none = { state: "empty", value: null };
  for (const [name, shown, wanted] of [
    ["碑と境目", words.nearby(findNearbyWith(page, { monuments: unread, border: unread, walk: none })), ["災害の碑を、うまく読み込めませんでした", "土地の境目を、うまく読み込めませんでした"]],
    ["散歩道", words.walk(findNearbyWith(page, { monuments: none, border: none, walk: unread })), ["散歩道を、うまく読み込めませんでした"]],
  ]) {
    const root = createElement(); let retried = 0;
    createNearList(root, { onRetry: () => { retried++; } }).update(shown);
    const parts = allOf(root), buttons = parts.filter((x) => x.press);
    assert.deepEqual(parts.map((x) => x.textContent).filter(Boolean), [...wanted, "もう一度調べる"], name);
    buttons[0].press();
    assert.deepEqual([buttons.length, retried], [1, 1], name);
  }
});

test("土地の高さは、映っている 1 枚でも読めなければ、色も説明も出さない。404 が混じるだけなら出す", async () => {
  const { createNearHeight } = loadScript("components/near-height/near-height.js", { document, console: { warn() {} }, getComputedStyle: () => ({ color: "rgb(1, 2, 3)" }),
    matchMedia: () => ({ addEventListener() {} }), MutationObserver: class { observe() {} } });
  const layerHost = createElement(), descriptionHost = createElement(), OK = { state: "ok", levels: new Uint8Array(4).fill(1) }, BOUNDARIES = [10], CELLS = [0, 1].map((key) => ({ key, left: key * 256, top: 0, size: 256 }));
  let replies = null, asked = 0;
  const height = createNearHeight(layerHost, descriptionHost, { name: "", lowLabel: "", highLabel: "" }, { combineStates: combineHeightStates,
    readLevels: async ({ key }, boundaries) => { assert.equal(boundaries, BOUNDARIES); asked++; const reply = replies[key]; if (reply instanceof Error) throw reply; return reply; } });
  const show = async (...next) => {
    replies = next; asked = 0;
    height.show(null); height.show(BOUNDARIES, CELLS); await settle();
    assert.equal(asked, 2, "2 枚を頼んでいない（この検査が何も見ていない）");
    return { color: !layerHost.children[0].hidden, description: descriptionHost.children.length > 0 };
  };
  const both = { color: true, description: true }, neither = { color: false, description: false };
  assert.deepEqual(await show(OK, OK), both);
  for (const failed of [{ state: "unreachable", levels: null }, new Error("届かない")]) assert.deepEqual(await show(OK, failed), neither);
  assert.deepEqual(await show(OK, { state: "absent", levels: null }), both);
  assert.deepEqual(await show(OK, OK), both, "読み直せたのに出ない");
});
