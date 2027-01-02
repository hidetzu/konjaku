// 実描画 — 地図の部品。部品だけを、外の通信も画面も無しで開く。指、焦点のように、本物のブラウザでないと分からない物だけを見る。
import { NEXT_BASE, must, photoPng } from "./lib.mjs";
import { tile } from "./basemap-fake.mjs";
import { waitUntil } from "./wait-until.mjs";

const path = "/__konjaku-map", photo = photoPng();
const HTML = `<!doctype html><html lang="ja"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>部品</title>
<style>body{margin:0;height:4000px}konjaku-map{display:block;position:relative;margin-top:200px;height:300px}</style>
<button id="before" type="button">前</button><konjaku-map readonly></konjaku-map><button id="after" type="button">後</button>
<script type="module">
  import { defineMap } from "./map/konjaku-map.js";
  defineMap();
  const map = document.querySelector("konjaku-map");
  map.addEventListener("photo-arrive", ({ detail }) => { globalThis.arrived = detail; });
  map.moveTo({ lon: 139.7967, lat: 35.6553 }); map.show({ photo: { key: "a", zoom: 16, urlAt: (...place) => "/__tile/" + place.join("/") } });
</script></html>`;

const open = (isBroken) => async (page) => {
  await page.route(NEXT_BASE + path, (r) => r.fulfill({ contentType: "text/html; charset=utf-8", body: HTML }));
  await page.route("**/__tile/**", (r) => (isBroken(r.request().url()) ? r.fulfill({ status: 404, body: "" }) : r.fulfill({ contentType: "image/png", body: photo })));
};
const arrive = (page) => page.waitForFunction(() => { const { loaded, failed, total } = globalThis.arrived ?? {}; return total && loaded + failed === total && globalThis.arrived; }).then((arrived) => arrived.jsonValue());

// 動かせる地図。することは、画面と同じ: 押した所へすべらせ、知らせを控える
const MOVING = HTML.replace("<konjaku-map readonly>", '<konjaku-map tabindex="0">').replace("position:relative;", "position:relative; touch-action:pinch-zoom;")
  .replace('import { defineMap } from "./map/konjaku-map.js";\n  defineMap();', 'import { defineMap } from "./map/konjaku-map.js";\n  import { createHand } from "./map/hand.js";\n  defineMap({ createHand });')
  .replace("map.moveTo(", 'globalThis.told = [];\n  for (const name of ["press", "move-end", "hold", "resume"]) map.addEventListener(name, () => told.push(name));\n  map.addEventListener("press", ({ detail }) => map.moveTo(detail.point, { isSliding: true }));\n  map.moveTo(');
const openMoving = async (page) => { await open(() => false)(page); await page.route(NEXT_BASE + path, (r) => r.fulfill({ contentType: "text/html; charset=utf-8", body: MOVING })); };
// 絵の左上が動いた分と、知らせと、ページの送り。すべりが終わってから読む
const readMove = async (page) => {
  await page.waitForFunction(() => !document.querySelector("konjaku-map[data-sliding]"));
  return page.evaluate(() => { const map = document.querySelector("konjaku-map"), { left, top } = map.getRange(), before = globalThis.corner ?? { left, top }; globalThis.corner = { left, top };
    const img = map.querySelector("img").getBoundingClientRect(), box = map.getBoundingClientRect();
    return { moved: [left - before.left, top - before.top].map(Math.round), told: globalThis.told.splice(0).join(), isPictureRight: Math.abs((img.x - box.x + left) / 256 % 1) < .01 || Math.abs((img.x - box.x + left) / 256 % 1) > .99, scrolled: scrollY, hasKeys: "keys" in map.dataset }; });
};

export const CASES = [{
  name: "地図の部品: 動かせる地図は、指とマウスに付いて動き、押した所へすべり、矢印キーで動く。2 本目の指では動かない", path, origin: NEXT_BASE, viewport: { width: 390, height: 640 },
  setup: openMoving,
  async check(page) {
    await arrive(page); await readMove(page);
    const input = await page.context().newCDPSession(page), send = (type, ...points) => input.send("Input.dispatchTouchEvent", { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) });
    const mustMove = async (name, moved, told, hasKeys = false) => {
      const now = await readMove(page), expected = { moved, told, isPictureRight: true, scrolled: 0, hasKeys };
      must(JSON.stringify(now) === JSON.stringify(expected), `${name}: ${JSON.stringify(now)}（${JSON.stringify(expected)} のはず）`);
    };
    await send("touchStart", [200, 350]); await send("touchMove", [200, 320]); await send("touchMove", [170, 290]); await send("touchEnd");
    await mustMove("指で引く", [30, 60], "move-end");
    await page.mouse.move(200, 350); await page.mouse.down(); await page.mouse.move(260, 350, { steps: 4 }); await page.mouse.move(260, 30); await page.mouse.up();   // 器の外で離す
    await mustMove("マウスで引く", [-60, 320], "move-end");
    const box = await page.locator("konjaku-map").boundingBox(); await page.mouse.click(box.x + box.width / 2 + 40, box.y + box.height / 2 - 25); await mustMove("押す", [40, -25], "press");
    await page.mouse.click(200, 350, { button: "right" }); await mustMove("右のボタン", [0, 0], "");
    await send("touchStart", [150, 350]); await send("touchStart", [150, 350], [250, 350]); await send("touchEnd"); await mustMove("2 本の指で触る", [0, 0], "");
    await page.focus("konjaku-map"); await page.keyboard.down("ArrowRight"); await page.keyboard.down("ArrowDown"); await page.keyboard.up("ArrowRight");
    await mustMove("矢印キーを、まだ押している", [32, 32], "hold,hold", true);
    await page.keyboard.up("ArrowDown"); await mustMove("矢印キーを離す", [0, 0], "move-end", true);
    await page.keyboard.down("ArrowUp"); await page.focus("#after"); await mustMove("押したまま焦点が外れる", [0, -32], "hold,move-end");
    await page.keyboard.up("ArrowUp"); await page.keyboard.press("ArrowUp"); const last = await readMove(page);
    must(last.moved.join() === "0,0" && !last.told, `焦点の無い地図が、キーで動いた: ${JSON.stringify(last)}`);
    return "引く・押す・矢印キー";
  },
}, {
  name: "地図の部品: readonly の地図の上から指で送っても、ページが送られ、地図は動かない。Tab で止まるのは、出典だけ", path, origin: NEXT_BASE, viewport: { width: 390, height: 640 },
  setup: open(() => false),
  async check(page) {
    await arrive(page);
    const placed = () => page.evaluate(() => JSON.stringify([...document.querySelectorAll("konjaku-map img")].map((img) => [img.src, img.style.cssText])));
    const before = await placed(), input = await page.context().newCDPSession(page), x = 195;
    const send = (type, y) => input.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y }] });
    await send("touchStart", 450); for (let y = 430; y >= 250; y -= 20) await send("touchMove", y); await send("touchEnd");
    const scrolled = await waitUntil(() => page.evaluate(() => scrollY), (y) => y > 100, { label: "ページの送り" });
    await page.mouse.click(x, 200); await page.mouse.move(x, 200); await page.mouse.down(); await page.mouse.move(x - 90, 240, { steps: 4 }); await page.mouse.up();
    const stops = []; await page.focus("#before");
    for (let i = 0; i < 2; i++) { await page.keyboard.press("Tab"); stops.push(await page.evaluate(() => document.activeElement.id || document.activeElement.textContent)); }
    must(stops.join() === "出典 国土地理院,after", `Tab で止まる所が、出典のリンクだけでない: ${stops}`);
    await page.keyboard.press("ArrowRight");
    must(await placed() === before, "指、マウス、矢印キーで、地図が動いた");
    return `${Math.round(scrolled)}px 送れた`;
  },
}, {
  name: "地図の部品: 読めなかった 1 枚は、枠も出さない。ほかの枚は見える", path, origin: NEXT_BASE, viewport: { width: 390, height: 640 },
  setup: open((url) => url.includes("/16/58216/")),   // 場所の乗っている列の、西どなり
  async check(page) {
    const { failed, total, center } = await arrive(page);
    const seen = await page.evaluate(() => [...document.querySelectorAll("konjaku-map img")].map((img) => [img.naturalWidth > 0, img.checkVisibility()]));
    must(failed > 0 && failed < total && center === "loaded", `読めない枚が、まわりだけでない（この検査が何も見ていない）: ${failed} / ${total}・${center}`);
    must(seen.length === total && seen.every(([isRead, isVisible]) => isRead === isVisible), `読めなかった枚が見えるか、読めた枚が見えない: ${JSON.stringify(seen)}`);
    return `${total} 枚のうち、読めない ${failed} 枚だけを隠す`;
  },
}, {
  name: "地図の部品: 出典に焦点が在るまま次の絵が届いても、出典は同じ物のまま", path, origin: NEXT_BASE, viewport: { width: 390, height: 640 },
  setup: open(() => false),
  async check(page) {
    await arrive(page);
    await page.evaluate(() => { globalThis.credit = document.querySelector("konjaku-map a"); globalThis.credit.focus();
      document.querySelector("konjaku-map").show({ photo: { key: "b", zoom: 16, urlAt: (...place) => "/__tile/b/" + place.join("/") } }); });
    await page.waitForFunction(() => globalThis.arrived.key === "b" && globalThis.arrived.loaded === globalThis.arrived.total);
    const now = await page.evaluate(() => ({ isSame: document.querySelector("konjaku-map a") === globalThis.credit, isFocused: document.activeElement === globalThis.credit }));
    must(now.isSame && now.isFocused, `出典を作り直したか、焦点が外れた: ${JSON.stringify(now)}`);
    return "同じ <a>・焦点も残る";
  },
}, {
  name: "地図の部品: 水を出したまま下地の描き方が替わっても、水は面のすぐ上のまま", path, origin: NEXT_BASE, viewport: { width: 390, height: 640 },
  setup: open(() => false),
  async check(page) {
    await arrive(page);
    const orders = await page.evaluate(() => {
      const map = document.querySelector("konjaku-map"), box = () => document.createElement("div");
      const painter = () => ({ surface: box(), text: box(), water: box(), credit: { sentence: "", isProcessed: false }, render() {}, colorScheme() {}, getStatus: () => "ok", dispose() {}, setWaterVisible() {} });
      const read = () => [...map.querySelectorAll(".layer")].map((layer) => layer.dataset.layer).join();
      map.setWater(true);
      return [1, 2].map(() => { map.show({ base: { zoom: 16, painters: [painter] } }); return read(); });
    });
    must(orders.every((order) => order === "base,base-water,photo,base-text"), `層の順が違う（前 → 替えたあと）: ${orders.join(" → ")}`);
    return orders[1];
  },
}, {
  name: "地図の部品: 土地の色は、写真と下地の字の下に、混ざらずに塗られ、下地だけが灰色になる。広さを渡した形でも同じ所に出る", path, origin: NEXT_BASE, viewport: { width: 390, height: 640 },
  setup: open(() => false),
  async check(page) {
    await arrive(page);
    const seen = await page.evaluate(async () => {
      const { position, longitude, latitude } = await import("./domain/point/geo.js"), map = document.querySelector("konjaku-map"), zoom = 16;
      const at = position({ lon: 139.7967, lat: 35.6553 }, zoom), tile = { x: Math.floor(at.x), y: Math.floor(at.y) }, dot = { x: Math.floor((at.x - tile.x) * 256), y: Math.floor((at.y - tile.y) * 256) };
      // 場所の乗っている 1 枚。場所の画素だけが赤く、ほかは青い
      const g = new OffscreenCanvas(256, 256).getContext("2d");
      g.fillStyle = "#00f"; g.fillRect(0, 0, 256, 256); g.fillStyle = "#f00"; g.fillRect(dot.x, dot.y, 1, 1);
      const image = g.canvas.transferToImageBitmap(), box = () => document.createElement("div"), ok = { state: "ok", errorCode: null };
      const painter = () => ({ surface: box(), text: box(), water: null, credit: { sentence: "", isProcessed: false }, render() {}, colorScheme() {}, getStatus: () => "ok", dispose() {} });
      const readWithin = async (_bounds, { onMap }) => { onMap({ ...ok, value: { image, map: null, bounds: { northWest: { lon: longitude(tile.x, zoom), lat: latitude(tile.y, zoom) } } } }); return ok; };
      const show = (next) => new Promise((done) => {
        const listen = ({ detail }) => { if (detail.state === "done") { map.removeEventListener("colors-arrive", listen); done(); } };
        map.addEventListener("colors-arrive", listen); map.show(next);
      });
      const layers = () => [...map.querySelectorAll(".layer")], readGray = () => layers().filter((layer) => getComputedStyle(layer).filter !== "none").map((layer) => layer.dataset.layer).join();
      const read = (width) => {
        const layer = map.querySelector('[data-layer="paint"]'), drawn = layer.firstChild, { data } = drawn.getContext("2d").getImageData(0, 0, drawn.width, drawn.height), red = [];
        let mixed = 0;
        for (let i = 0; i < data.length; i += 4) {
          if (!data[i + 3]) continue;
          if (data[i] === 255 && data[i + 2] === 0) red.push([i / 4 % drawn.width, Math.floor(i / 4 / drawn.width)]); else if (data[i] || data[i + 2] !== 255) mixed++;
        }
        return { spot: [0, 1].map((axis) => red.reduce((sum, place) => sum + place[axis] + 0.5, 0) / red.length / drawn.width * width), mixed, shownWidth: drawn.getBoundingClientRect().width, opacity: getComputedStyle(layer).opacity };
      };
      await show({ base: { zoom, painters: [painter] }, colors: { key: "c", zoom, opacity: 0.72, isBaseGray: true, readWithin } });
      const size = { width: map.clientWidth, height: map.clientHeight }, actual = read(size.width), order = layers().map((layer) => layer.dataset.layer).join(), gray = readGray();
      await show({ base: null, span: { width: 200, height: 150 } });
      const stretched = read(200);
      map.show({ base: { zoom, painters: [painter] }, span: null, colors: null });
      return { size, actual, stretched, order, gray, left: [map.querySelectorAll('[data-layer="paint"],canvas').length, readGray()].join("") };
    });
    must(seen.order === "base,paint,photo,base-text" && seen.gray === "base,base-text" && seen.actual.opacity === "0.72", `順か、灰色にする層か、濃さが違う: ${JSON.stringify(seen)}`);
    for (const [name, { spot: [x, y], mixed, shownWidth }, { width, height }] of [["1 対 1", seen.actual, seen.size], ["広さを渡した形", seen.stretched, { width: 200, height: 150 }]]) {
      must(Math.abs(x - width / 2) <= 1 && Math.abs(y - height / 2) <= 1 && shownWidth === seen.size.width, `${name}: 場所の画素が、真ん中に無い: ${JSON.stringify(seen)}`);
      must(mixed === 0, `${name}: 隣と混ざった色が、${mixed} 画素在る`);
    }
    must(seen.left === "0", `しまったのに、残った: ${seen.left}`);
    return `${seen.order}・場所の画素は真ん中`;
  },
}, {
  name: "地図の部品: 塗る関数で渡した色は、その 1 枚の外へ出ず、隣との境に筋も出ない。投げた 1 枚は空のまま。器が広がると塗り直す", path, origin: NEXT_BASE, viewport: { width: 390, height: 640 },
  setup: open(() => false),
  async check(page) {
    await arrive(page);
    const seen = await page.evaluate(async () => {
      const { position, longitude, latitude, tilesWithin } = await import("./domain/point/geo.js"), map = document.querySelector("konjaku-map"), zoom = 16, ok = { state: "ok", errorCode: null };
      const at = position({ lon: 139.7967, lat: 35.6553 }, zoom), cornerOf = (x, y) => ({ lon: longitude(x, zoom), lat: latitude(y, zoom) }), COLORS = ["#f00", "#0f0", "#00f", "#ff0"];
      // 1 枚おきに、四角より 20 画素ぶん広く塗るか、端がごくわずかに足りない。場所の乗っている 1 枚は、塗ってから投げる
      const readWithin = async (bounds, { onMap }) => {
        for (const { x, y } of tilesWithin(bounds, zoom)) onMap({ ...ok, value: { map: null, bounds: { northWest: cornerOf(x, y), southEast: cornerOf(x + 1, y + 1) }, paint: (context, toPoint) => {
          const more = (x + y) % 2 ? -1e-7 : 0.08, from = toPoint(cornerOf(x - more, y - more)), to = toPoint(cornerOf(x + 1 + more, y + 1 + more));
          context.fillStyle = COLORS[x % 2 + y % 2 * 2]; context.fillRect(from.x, from.y, to.x - from.x, to.y - from.y);
          if (x === Math.floor(at.x) && y === Math.floor(at.y)) throw new Error("塗れない");
        } } });
        return ok;
      };
      const before = map.measureUncolored(); map.style.width = "333px";   // 1 対 1 で、枚の境がちょうど画素の真ん中に来る
      await new Promise((done) => { map.addEventListener("colors-arrive", ({ detail }) => { if (detail.state === "done") done(); }); map.show({ photo: null, span: { width: 333, height: 250 }, colors: { key: "p", zoom, opacity: 1, isBaseGray: false, readWithin } }); });
      const read = () => {
        const { canvas } = { canvas: map.querySelector('[data-layer="paint"] canvas') }, { data } = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height), scale = canvas.width / 333;
        let wrongCount = 0, blankCount = 0;
        for (let i = 0; i < data.length; i += 4) {
          const spot = [i / 4 % canvas.width + 0.5, Math.floor(i / 4 / canvas.width) + 0.5], place = [Math.floor(at.x * 256) - 166.5 + spot[0] / scale, Math.floor(at.y * 256) - 125 + spot[1] / scale].map((value) => value / 256);
          const isNearBlank = place.every((value, axis) => Math.abs(value - Math.floor([at.x, at.y][axis]) - 0.5) * 256 * scale < 128 * scale + 1);
          if (place.some((value) => Math.abs(value - Math.round(value)) * 256 * scale < 1)) { if (data[i + 3] !== 255 && (data[i + 3] || !isNearBlank)) wrongCount++; }   // 境の画素は、どちらの色でもよいが、薄くも、空でもない
          else { const isBlank = Math.floor(place[0]) === Math.floor(at.x) && Math.floor(place[1]) === Math.floor(at.y), [x, y] = place.map(Math.floor);
            const color = "#" + [0, 1, 2].map((part) => (data[i + part] / 17).toString(16)).join("");
            if (isBlank ? data[i + 3] : data[i + 3] !== 255 || color !== COLORS[x % 2 + y % 2 * 2]) wrongCount++; }
          if (!data[i + 3]) blankCount++;
        }
        return { wrongCount, width: canvas.width, isMeasured: map.measureUncolored() === blankCount / (data.length / 4) && blankCount > 0 };
      };
      const first = read(); map.style.width = "371px"; await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
      return { before, first, second: read() };
    });
    must(seen.before === null, `塗る前から、色の無い割合を答えた: ${seen.before}`);
    must(seen.first.width !== seen.second.width, "器が広がっていない（この検査が何も見ていない）");
    for (const [name, { wrongCount, isMeasured }] of [["初め", seen.first], ["器を替えたあと", seen.second]]) must(!wrongCount && isMeasured, `${name}: 1 枚の外の色か、薄い画素が ${wrongCount} 個。色の無い割合は ${isMeasured ? "合う" : "合わない"}`);
    return `${seen.first.width}px と ${seen.second.width}px`;
  },
}, {
  name: "地図の部品: 広さを渡した地図の下地は、写真と同じ所に重なり、縮めても広げても、ぼけない細かさで描く。やめると 1 対 1 に戻る", path, origin: NEXT_BASE, viewport: { width: 390, height: 640 },
  setup: open(() => false),
  async check(page) {
    await arrive(page);
    for (const file of ["vendor/vector-tile-reader.js", "map/basemap-vector.js"]) await page.addScriptTag({ url: `/${file}` });
    const seen = await page.evaluate(async (bytes) => {
      await import("./text/words.js");
      const map = document.querySelector("konjaku-map"), ready = () => [...map.querySelectorAll("[data-tile]")].every((e) => e.dataset.state === "ok") && map.querySelector("[data-tile]");
      const nextFrame = () => new Promise((done) => requestAnimationFrame(done)), readTile = async () => ({ state: "ok", value: new Uint8Array(bytes) });
      const painter = ({ changed }) => globalThis.KonjakuBasemapVector.create({ changed, readTile }), boxOf = (e) => e.getBoundingClientRect();
      const read = async () => {
        for (let i = 0; i < 300 && !ready(); i++) await nextFrame();
        for (let i = 0; i < 3; i++) await nextFrame();
        // 下地の 1 枚（広さは写真の 2 倍）と、その左上に在る写真の 1 枚の、左上の隅と幅のずれ
        const gaps = [...map.querySelectorAll("[data-tile]")].flatMap((e) => {
          const [, x, y] = e.dataset.tile.split("/").map(Number), photo = [...map.querySelectorAll("img")].find((img) => img.src.endsWith(`/16/${x * 2}/${y * 2}`));
          if (!photo) return [];
          const a = boxOf(e), b = boxOf(photo); return [Math.max(Math.abs(a.left - b.left), Math.abs(a.top - b.top), Math.abs(a.width - b.width * 2))];
        });
        const text = map.querySelector('[data-layer="base-text"] canvas'), tiles = [...map.querySelectorAll("[data-tile]")];
        return { gaps: gaps.map((gap) => Math.round(gap * 100) / 100), surfaces: map.querySelectorAll('[data-layer="base"] > *').length, count: tiles.length, fineness: tiles.map((e) => Math.round(e.width / boxOf(e).width * 100) / 100), textFineness: Math.round(text.width / boxOf(text).width * 100) / 100,
          textBox: [boxOf(text).left - boxOf(map).left, boxOf(text).width, boxOf(text).height].map(Math.round), box: [map.clientWidth, map.clientHeight] };
      };
      map.show({ base: { zoom: 16, painters: [painter] } });
      const out = { "1 対 1": await read() };
      for (const [name, width, height] of [["縮めた", 520, 400], ["広げた", 260, 200]]) { map.show({ span: { width, height } }); out[name] = await read(); }
      map.show({ span: null }); out["戻した"] = await read();
      return out;
    }, [...tile.waterAndText]);
    for (const [name, r] of Object.entries(seen)) {
      must(r.gaps.length && r.gaps.every((gap) => gap <= 1), `${name}: 下地と写真がずれたか、比べる 1 枚が無い: ${JSON.stringify(r)}`);
      must(r.surfaces === 1 && r.textBox.join() === [0, ...r.box].join(), `${name}: 面が余っているか、字の広さが器と違う: ${JSON.stringify(r)}`);
      must([...r.fineness, r.textFineness].every((n) => Math.abs(n - 1) <= 0.02), `${name}: 画面の画素と、描いた画素の数が違う（ぼける）: ${JSON.stringify(r)}`);
    }
    must(JSON.stringify(seen["1 対 1"]) === JSON.stringify(seen["戻した"]), `1 対 1 に戻らない: ${JSON.stringify(seen)}`);
    return Object.entries(seen).map(([name, { count }]) => `${name} ${count} 枚`).join("、");
  },
}, {
  name: "地図の部品: 広さを渡した地図の色は、隠れたまま読んであとで見せても、見えたまま広げても、器に合う細かさで塗り直す。頼み直すのは、読めなかった枚を頼まれたときだけ", path, origin: NEXT_BASE, viewport: { width: 390, height: 640 },
  setup: open(() => false),
  async check(page) {
    await arrive(page);
    const all = await page.evaluate(async () => {
      const { longitude, latitude } = await import("./domain/point/geo.js"), zoom = 16, [x, y] = [58216, 25806], map = document.querySelector("konjaku-map"), told = [], rest = Promise.withResolvers(), again = Promise.withResolvers(); let asked = 0;
      // 1 画素おきの赤と青
      const g = new OffscreenCanvas(256, 256).getContext("2d");
      for (let i = 0; i < 256; i++) { g.fillStyle = i % 2 ? "#f00" : "#00f"; g.fillRect(i, 0, 1, 256); }
      const image = g.canvas.transferToImageBitmap(), ok = { state: "ok", errorCode: null }, nextFrame = () => new Promise((done) => requestAnimationFrame(done));
      const readWithin = async (_bounds, { onMap }) => {
        const give = (column) => onMap({ ...ok, value: { image, map: null, bounds: { northWest: { lon: longitude(column, zoom), lat: latitude(y, zoom) } } } });
        const isFirst = !asked++; give(x); await (isFirst ? rest : again).promise; give(x + 1); if (isFirst) onMap({ state: "unreachable", errorCode: "timeout" }); return ok;
      };
      const read = async () => {
        for (let i = 0; i < 3; i++) await nextFrame();   // 器の大きさが替わった知らせは、次のコマまでに届く
        const canvas = map.querySelector('[data-layer="paint"] canvas'), { data } = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height); let painted = 0, mixed = 0;
        for (let i = 0; i < data.length; i += 4) if (data[i + 3]) { painted++; if (data[i] + data[i + 2] !== 255 || data[i] % 255) mixed++; }
        return { width: canvas.width, area: data.length / 4, shownWidth: Math.round(canvas.getBoundingClientRect().width * devicePixelRatio), painted, mixed, asked, told: told.length };
      };
      map.addEventListener("colors-arrive", ({ detail }) => told.push(detail.state));
      map.style.width = "200px"; map.style.display = "none"; map.moveTo({ lon: longitude(x + 0.9, zoom), lat: latitude(y + 0.5, zoom) });
      map.show({ photo: null, span: { width: 200, height: 150 }, colors: { key: "c", zoom, opacity: 1, isBaseGray: false, readWithin } });
      await nextFrame(); map.style.width = "360px"; map.style.display = ""; const shown = await read();
      map.style.width = "390px"; const wide = await read();
      rest.resolve(); const whole = await read();   // 塗り直したあとに、残りが届いた
      map.style.width = "300px"; const narrow = await read();
      map.reloadColors(); map.style.width = "340px"; const half = await read();   // 頼み直した返事を待つあいだに、器が替わる
      again.resolve(); const reread = await read(); map.reloadColors(); const kept = await read();
      return { seen: { shown, wide, whole, narrow }, half, reread, kept };
    }), { seen } = all;
    for (const [name, r] of Object.entries(seen)) {
      must(r.painted > 0 && r.width === r.shownWidth && r.mixed === 0, `${name}: 色の細かさが器と違うか、混ざった色が在る: ${JSON.stringify(seen)}`);
      must(r.asked === 1 && r.told === (r === seen.shown || r === seen.wide ? 1 : 2), `${name}: 頼み直したか、知らせ直した: ${JSON.stringify(seen)}`);
    }
    for (const name of ["whole", "narrow"]) must(seen[name].painted === seen[name].area, `${name}: 塗っていない所が在る: ${JSON.stringify(seen)}`);
    const { half, reread, kept } = all;
    must(half.painted > 0 && half.painted < half.area && half.asked === 2, `頼み直した途中で器が替わると、届いた分が消えたか、もう一度頼んだ: ${JSON.stringify(all)}`);
    must(reread.painted === reread.area && reread.width === reread.shownWidth && reread.mixed === 0 && reread.asked === 2, `頼み直した残りが、替わった器に合っていない: ${JSON.stringify(all)}`);
    must(JSON.stringify(kept) === JSON.stringify(reread), `全部読めているのに、頼み直した: ${JSON.stringify(all)}`);
    return Object.values(seen).map(({ width }) => `${width}px`).join(" → ");
  },
}];
