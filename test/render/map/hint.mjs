// 実描画 — PC の地図の操作。重ねると名が出ることと、矢印キー。
//   どの色のとき何という名か、名をどこに置くか、矢印でどれだけ動くかは test/unit/（hint・tap）。ここは、画面につないだ形だけを見る。
import { readFileSync } from "node:fs";
import { NEXT_BASE, must, watchTime, passTime } from "../lib.mjs";
import { tileNumber } from "../../map-math.mjs";

export const CASES = [];
const PC = { width: 1280, height: 800 };
const addCase = (name, ll, check, more = {}) => CASES.push({ name: `PC の地図の操作: ${name}`, path: `/?ll=${ll}`, origin: NEXT_BASE, viewport: PC, ...more, check });
const waitUntil = (page, fn, label, arg = null) => page.waitForFunction(fn, arg, { timeout: 20000 }).catch(() => { throw new Error(`${label}（待っても、そうならない）`); });
const waitForAnswer = (page) => waitUntil(page, () => { const t = document.getElementById("gloss").textContent.trim(); return t.length > 2 && !t.endsWith("調べています"); }, "答えが出る");
const selectMode = (page, m) => page.locator(`#modes [data-mode="${m}"]`).click();
const readHint = (page) => page.evaluate(() => { const e = document.getElementById("mapHint"); return e?.checkVisibility() ? e.innerText.replace(/\s+/g, " ").trim() : ""; });
const mapBox = (page) => page.locator("#map").boundingBox();
const centerOf = (page, s) => page.evaluate((s) => { const r = document.querySelector(s).getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }, s);
const readPlace = (page) => page.evaluate(() => sessionStorage.getItem("konjaku-place-v1"));

// 碑を通る横の線で、区分が替わる。本物の資料に頼らない。選ぶ場所は、碑の 100m ほど南
const landformTable = JSON.parse(readFileSync(new URL("../../../public/data/landform.json", import.meta.url), "utf8"));
const SOUTH = "氾濫平野・海岸平野", NORTH = "台地･段丘", MONUMENT_AT = [35.672006, 139.799377], PLACE = [MONUMENT_AT[0] - .0009, MONUMENT_AT[1]];
const codeOf = (label) => Object.entries(landformTable.codes).find(([, v]) => v === label)[0];
// 場所の答えは真ん中の 1 枚で出て、境目の答えは 9 枚を待つ。真ん中のほかは、page.isHolding のあいだ返さない
const serveShapes = async (page) => {
  const line = MONUMENT_AT[0], center = tileNumber(PLACE[1], PLACE[0], 16).join("/");
  const feature = (label, south, north) => ({ type: "Feature", properties: { code: codeOf(label) }, geometry: { type: "Polygon", coordinates: [[[139, south], [141, south], [141, north], [139, north], [139, south]]] } });
  const body = JSON.stringify({ type: "FeatureCollection", features: [feature(SOUTH, line - 1, line), feature(NORTH, line, line + 1)] });
  page.heldTiles = [];
  await page.route((u) => u.hostname === "maps.gsi.go.jp" && /landformclassification1/.test(u.pathname), (r) => {
    const send = () => r.fulfill({ status: 200, contentType: "application/json", body });
    if (page.isHolding && !r.request().url().includes(`/16/${center}.`)) { page.heldTiles.push(send); return undefined; }
    return send();
  });
};
const placeChanged = async (page, start) => {
  await passTime(page, 700);   // 止まったと見なす 350ms を越える
  await waitUntil(page, (start) => sessionStorage.getItem("konjaku-place-v1") !== start, "離すと、場所が替わる", start);
  await waitForAnswer(page);
};

addCase("印に重ねると名が出る。あとから境目の答えが届いて印がずれても、消えず、動かない。場所か見かたを替えると、古い名は残らない", PLACE, async (page) => {
  await waitForAnswer(page); await selectMode(page, "near");
  await waitUntil(page, () => document.querySelector(".near-dot--monument"), "碑が出る");
  must(await page.locator(".near-dot--border").count() === 0 && page.heldTiles.length, "境目の答えが、もう届いている（この検査が何も見ていない）");
  const hintBox = () => page.locator("#mapHint").boundingBox(), dot = await centerOf(page, ".near-dot--monument");
  await page.mouse.move(...dot);
  const text = await readHint(page), before = await hintBox();
  must(/災害の碑/.test(text), `碑の名が出ない: ${text}`);
  const mustStay = async (when) => { const now = await readHint(page), after = await hintBox(); must(now === text && after.x === before.x && after.y === before.y, `${when}、名が消えたか動いた: 「${text}」→「${now}」 ${JSON.stringify([before, after])}`); };
  page.isHolding = false; for (const send of page.heldTiles.splice(0)) await send();
  await waitUntil(page, () => document.querySelector(".near-dot--border"), "境目の輪が出る");
  const moved = await centerOf(page, ".near-dot--monument");
  must(Math.hypot(moved[0] - dot[0], moved[1] - dot[1]) > 8, `碑の印がずれていない（この検査が何も見ていない）: ${dot} → ${moved}`);
  await page.mouse.move(before.x + before.width / 2, before.y + before.height / 2, { steps: 12 });
  await mustStay("名の上へ移すあいだに");
  await page.evaluate(() => dispatchEvent(new Event("resize")));   // 同じ見え方のまま、地図を描き直す
  await mustStay("名の上に居るときに描き直すと");
  const start = await readPlace(page);
  await page.mouse.down(); await page.mouse.up(); await passTime(page, 700);
  must(await readPlace(page) === start, "名を押したら、下の地面が選ばれた");
  // いちど離れれば、ずれた先の印に付く
  await page.locator("#save").hover();
  must(await readHint(page) === "", "地図の外へ出ても残る");
  await page.locator("konjaku-map").focus(); await page.keyboard.press("Tab");
  const stop = await page.evaluate(() => { const b = document.activeElement; return { name: b.querySelector(".near-mark__name")?.textContent, description: document.getElementById(b.getAttribute("aria-describedby"))?.innerText.replace(/\s+/g, " ").trim() }; });
  must(stop.name && stop.description === `${stop.name} 散歩道の目印` && stop.description === await readHint(page), `番号をキーボードで選んでも、名が出ないか、読み上げにつながらない: ${JSON.stringify(stop)}`);
  await page.keyboard.press("Escape"); must(await readHint(page) === "", "Esc で消えない");
  await page.locator("konjaku-map").focus();
  const hoverMonument = async () => { await page.mouse.move(...await centerOf(page, ".near-dot--monument")); const now = await readHint(page); must(/災害の碑/.test(now), `印に重ね直しても、碑の名が出ない: ${now}`); return now; };
  must(await hoverMonument() === text, "ずれた先の印で、名が違う");
  // マウスを置いたまま、キーボードで場所と見かたを替える
  const listText = () => page.evaluate(() => document.getElementById("nearList").innerText.replace(/\s+/g, "")), oldList = await listText();
  await page.keyboard.press("ArrowUp"); await placeChanged(page, start);
  await waitUntil(page, (oldList) => { const now = document.getElementById("nearList").innerText.replace(/\s+/g, ""); return /災害の碑/.test(now) && now !== oldList; }, "一覧が、新しい場所のものになる", oldList);
  const now = await readHint(page), newList = await listText();
  must(now !== text && now.split(" ").every((part) => newList.includes(part)), `場所が替わったのに、前の場所の名が残っている: ${now}`);
  await page.locator("#save").hover(); await hoverMonument();
  await page.locator('#modes [data-mode="map"]').focus(); await page.keyboard.press("Enter");
  await waitUntil(page, () => document.getElementById("app").dataset.mode === "map", "見かたが替わる");
  must(!/災害の碑/.test(await readHint(page)), "見かたを替えたのに、碑の名が残っている");
  return text;
}, { setup: async (page) => { page.isHolding = true; await watchTime(page); await serveShapes(page); } });

addCase("矢印キーで動き、離すとその場所を調べる。Ctrl・Alt・Meta と一緒のときは動かさない。色に重ねた名は、地図が動くとしまう", PLACE, async (page) => {
  await waitForAnswer(page); await selectMode(page, "land");
  await waitUntil(page, () => document.querySelectorAll("#legend li").length > 0, "色を塗り終える");
  const m = await mapBox(page), start = await readPlace(page), isMoving = () => page.evaluate(() => "keys" in document.querySelector("konjaku-map").dataset);
  await page.locator("konjaku-map").focus();
  await page.mouse.move(m.x + m.width / 2 + 200, m.y + m.height - 100);
  must(await readHint(page) === SOUTH, `色の名が出ない: ${await readHint(page)}`);
  for (const modifier of ["Control", "Alt", "Meta"]) {
    await page.keyboard.press(`${modifier}+ArrowUp`);
    must(!await isMoving() && await readHint(page) === SOUTH, `${modifier} と矢印で、地図が動いた`);
  }
  await passTime(page, 700);
  must(await readPlace(page) === start, "Ctrl・Alt・Meta と矢印で、場所が替わった");
  await page.keyboard.down("ArrowUp");
  must(await isMoving() && await readHint(page) === "", `動かないか、前の色の名が残っている: ${await readHint(page)}`);
  await page.keyboard.up("ArrowUp"); await placeChanged(page, start);
  const [from, to] = [start, await readPlace(page)].map((v) => JSON.parse(v));
  must(to.lat > from.lat && Math.abs(to.lon - from.lon) < 1e-6, `北へ動いていない: ${JSON.stringify([from, to])}`);
  return "北へ動く";
}, { setup: async (page) => { await watchTime(page); await serveShapes(page); } });
