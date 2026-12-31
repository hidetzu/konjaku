// 実描画 — 土地の境目の 1 行と、地図の輪。場所を移ったとき、写真を出したとき、輪を押したとき。
//
// 国土地理院には行かない。地形分類は、どこでも同じ 1 つの区分を返す。
// 境目の答えは、こちらが渡すまで届かない。だから、時間を待たずに、届く順番を決められる。
import { NEXT_BASE, must, photoPng, eraRoute, ERA_TILE_IDS, fakePart, mustUseFake } from "../lib.mjs";
import { toPhoto, leavePhoto } from "../lib-map.mjs";

// 移る先は 270m ほど。もっと遠いと、消し忘れた前の輪が画面の外へ出て、見つけられない
const START = [35.6553, 139.7967], EAST = [35.6553, 139.7997], WEST = [35.6553, 139.7937], FAR_EAST = [35.6553, 139.8027];
const waitUntil = (page, condition, label, arg = null) => page.waitForFunction(condition, arg, { timeout: 15000 })
  .catch(() => { throw new Error(`${label}にならないまま 15 秒たった`); });

const WHOLE = JSON.stringify({ type: "FeatureCollection", features: [{ type: "Feature", properties: { code: "10301" },
  geometry: { type: "Polygon", coordinates: [[[-180, -85], [180, -85], [180, 85], [-180, 85], [-180, -85]]] } }] });

// 境目を頼まれたら、頼まれた時の画面を控えて、answerBorder が渡すまで待たせる
const holdBorders = async (page) => {
  await page.route((u) => u.hostname.endsWith("gsi.go.jp"), (route) => route.abort());
  for (const id of [...ERA_TILE_IDS, "pale"])
    await page.route(eraRoute(id), (route) => route.fulfill({ status: 200, contentType: "image/png", body: photoPng() }));
  await page.route("**/*.geojson", (route) => route.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: WHOLE }));
  await fakePart(page, "/pages/top.js", "start", "answerBorder");
  await page.addInitScript(() => {
    const requests = globalThis.borderRequests = [];
    globalThis.seeBorder = () => ({
      row: document.getElementById("edge").checkVisibility() ? document.getElementById("edgeText").textContent : "",
      rings: [...document.querySelectorAll(".edge-mark .near-dot")].filter((e) => e.checkVisibility()).length,
    });
    fakes.answerBorder.run = ({ lon, lat }) => new Promise((resolve) => requests.push({ lon, lat, resolve, before: seeBorder() }));
  });
};
const requested = (page, count) => waitUntil(page, (n) => borderRequests.length >= n, `境目を ${count} 回頼んだ状態`, count);
// east は、東へ何 m か。null なら、読めて、境目が無い。渡したあと、続きの処理が済むのを待つ
const answerBorder = (page, index, east) => page.evaluate(async ([index, east]) => {
  const { lon, lat, resolve } = borderRequests[index];
  resolve(east === null ? { state: "empty", reason: "borderBeyondLimit", value: null }
    : { state: "ok", reason: null, value: { from: { key: "formerWater" }, to: { key: "waterBody" }, displacement: { distance: east, direction: "E" }, point: { lon: lon + east / (111195 * Math.cos(lat * Math.PI / 180)), lat } } });
  await new Promise((done) => setTimeout(done));
  await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
  return seeBorder();
}, [index, east]);
const ringShown = (page) => waitUntil(page, () => seeBorder().rings === 1 && seeBorder().row, "境目の 1 行と輪が出た状態");
// 現在地のボタンで移る
const pressHere = async (page, [lat, lon]) => {
  await page.evaluate(([latitude, longitude]) => Object.defineProperty(navigator, "geolocation", { configurable: true,
    value: { getCurrentPosition: (done) => done({ coords: { latitude, longitude } }) } }), [lat, lon]);
  await page.click("#here");
};
// 移って、境目を頼むところまで待つ
const moveTo = async (page, point, count) => { await pressHere(page, point); await requested(page, count); };
const nothing = (seen) => !seen.row && !seen.rings;

export const CASES = [];
// 広い幅で見る。狭い幅は、説明を上げていないと輪が出ないので、消し忘れても見えない
const add = (name, check) => CASES.push({ name: `境目の輪: ${name}`, path: `/?ll=${START}`, origin: NEXT_BASE,
  viewport: { width: 1280, height: 800 }, setup: holdBorders,
  check: async (page) => { const seen = await check(page); must(await mustUseFake(page, "answerBorder"), "境目の答えを、作り物に替えていない"); return seen; } });

add("場所を移ると、1 行も輪もすぐ消え、前の場所の答えが遅れて届いても出さない", async (page) => {
  await requested(page, 1); await answerBorder(page, 0, 60); await ringShown(page);
  await moveTo(page, EAST, 2);
  const before = await page.evaluate(() => borderRequests[1].before);
  must(nothing(before), `次の場所を調べ始めても、前の境目が残っている: ${JSON.stringify(before)}`);
  await moveTo(page, WEST, 3);
  const late = await answerBorder(page, 1, 90);
  must(nothing(late), `前の場所の境目を、いまの場所のものとして出した: ${JSON.stringify(late)}`);
  const none = await answerBorder(page, 2, null);
  must(nothing(none), `境目が無い場所で、1 行か輪が出ている: ${JSON.stringify(none)}`);
  await moveTo(page, START, 4); await answerBorder(page, 3, 120); await ringShown(page);
  const { row } = await page.evaluate(() => seeBorder());
  must(row.startsWith("東へ 120m"), `いまの場所の境目を出していない: ${row}`);
  return `遅れた 90m は出さず、いまの場所の「${row}」だけを出す`;
});

add("空中写真を出しているあいだは消え、地図に戻すと出る", async (page) => {
  await requested(page, 1); await answerBorder(page, 0, 60); await ringShown(page);
  await toPhoto(page);
  const photo = await page.evaluate(() => ({ ...seeBorder(), known: !document.getElementById("edge").hidden }));
  must(photo.known, "写真のあいだに、境目の答えそのものが消えている（輪が消えたわけが、写真だと言えない）");
  must(!photo.rings, "空中写真の上に、境目の輪が出ている");
  await leavePhoto(page); await ringShown(page);
  return "写真のあいだだけ消える";
});

add("輪の上を押しても、押しは地図に届く", async (page) => {
  await requested(page, 1); await answerBorder(page, 0, 60); await ringShown(page);
  const spot = await page.evaluate(() => {
    const r = document.querySelector(".edge-mark .near-dot").getBoundingClientRect();
    addEventListener("pointerdown", (e) => { globalThis.pressed = { map: !!e.target.closest("#map"), mark: !!e.target.closest(".edge-mark") }; }, { capture: true });
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  });
  await page.mouse.click(spot.x, spot.y);
  const pressed = await page.evaluate(() => globalThis.pressed);
  must(pressed?.map && !pressed.mark, `輪が押しを受けた: ${JSON.stringify(pressed)}`);
  return "地図が受ける";
});

add("区分の無い場所や読めない場所へ移ると、前の場所の 1 行も輪も残らず、境目を頼みもしない", async (page) => {
  await requested(page, 1); await answerBorder(page, 0, 60); await ringShown(page);
  // 2 つとも、初めの場所とは別のタイル。読めない場所の輪も、消し忘れれば画面の中に見える
  for (const [status, point, answer] of [[404, WEST, "まだ分類できていません"], [500, FAR_EAST, "うまく読み込めませんでした"]]) {
    await page.route("**/*.geojson", (route) => route.fulfill({ status, headers: { "access-control-allow-origin": "*" }, body: "" }));
    const count = await page.evaluate(() => borderRequests.length);
    await pressHere(page, point);
    await waitUntil(page, (answer) => document.getElementById("gloss").textContent.includes(answer), `「${answer}」と答えた状態`, answer);
    const seen = await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done({ ...seeBorder(), count: borderRequests.length })))));
    must(nothing(seen), `「${answer}」の下に、前の場所の境目が残っている: ${JSON.stringify(seen)}`);
    must(seen.count === count, `区分が分からないのに、境目を頼んだ: ${seen.count - count} 回`);
    await moveTo(page, START, count + 1); await answerBorder(page, count, 60); await ringShown(page);
  }
  return "404 でも 500 でも、答えだけが出る";
});
