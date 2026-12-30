// 実描画 — PC の地図の操作。印や色に重ねると名が出ることと、矢印キー。
//   どの色か、どこに置くかの計算は test/unit/hint.test.mjs。ここは、画面につないだ形だけを見る。
import { readFileSync } from "node:fs";
import { NEXT_BASE, must, watchTime, passTime } from "./lib.mjs";

export const CASES = [];
const PC = { width: 1280, height: 800 };
const addCase = (name, ll, check, more = {}) => CASES.push({ name: `PC の地図の操作: ${name}`, path: `/?ll=${ll}`, origin: NEXT_BASE, viewport: PC, ...more, check });
const waitUntil = (page, fn, label, arg = null) => page.waitForFunction(fn, arg, { timeout: 20000 }).catch(() => { throw new Error(`${label}（待っても、そうならない）`); });
const waitForAnswer = (page) => waitUntil(page, () => { const t = document.getElementById("gloss").textContent.trim(); return t.length > 2 && !t.endsWith("調べています"); }, "答えが出る");
const selectMode = (page, m) => page.locator(`#modes [data-mode="${m}"]`).click();
const readHint = (page) => page.evaluate(() => { const e = document.getElementById("mapHint"); return e?.checkVisibility() ? e.innerText.replace(/\s+/g, " ").trim() : ""; });
const mapBox = (page) => page.locator("#map").boundingBox();
const centerOf = (page, s) => page.evaluate((s) => { const r = document.querySelector(s).getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }, s);
const readPlace = (page) => page.evaluate(() => sessionStorage.getItem(KonjakuPlaceArg.MEMORY));

// 選んだ場所の 100m ほど東で、区分が替わる。本物の資料に頼らない
const landformTable = JSON.parse(readFileSync(new URL("../../public/data/landform.json", import.meta.url), "utf8"));
const WEST = "氾濫平野・海岸平野", EAST = "台地･段丘", KASUKABE = [35.9756, 139.7523];
const codeOf = (label) => Object.entries(landformTable.codes).find(([, v]) => v === label)[0];
const serveShapes = async (page) => {
  const border = KASUKABE[1] + .001, feature = (label, a, b) => ({ type: "Feature", properties: { code: codeOf(label) }, geometry: { type: "Polygon", coordinates: [[[a, -90], [b, -90], [b, 90], [a, 90], [a, -90]]] } });
  await page.route((u) => u.hostname === "maps.gsi.go.jp" && /landformclassification1/.test(u.pathname), (r) => (page.blocked ? r.abort()
    : r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ type: "FeatureCollection", features: [feature(WEST, border - .02, border), feature(EAST, border, border + .02)] }) })));
};

addCase("色に重ねると区分の名。ふつうの地面では出ない。重ねても、どこへも頼まない", KASUKABE, async (page, reqs) => {
  await waitForAnswer(page);
  const m = await mapBox(page), leftPoint = [m.x + m.width / 2 - 150, m.y + 150], rightPoint = [m.x + m.width / 2 + 200, m.y + 150];
  await page.mouse.move(...leftPoint);
  must(await readHint(page) === "", "「地図」のふつうの地面で、何か出た");
  await waitUntil(page, () => document.querySelector(".edge-mark .near-dot")?.checkVisibility(), "境目の輪");
  await page.mouse.move(...await centerOf(page, ".edge-mark .near-dot"));
  must(await readHint(page) === await page.locator("#edgeText").innerText(), `境目の輪に重ねても、板の 1 行と同じ字が出ない: ${await readHint(page)}`);
  await selectMode(page, "land");
  await waitUntil(page, () => document.querySelectorAll("#legend li").length > 0, "色を塗り終える");
  await page.waitForLoadState("networkidle");
  const before = reqs.length, seen = [];
  for (const point of [leftPoint, rightPoint]) { await page.mouse.move(...point); seen.push(await readHint(page)); }
  must(seen[0] === WEST && seen[1] === EAST, `色の下の区分の名でない: ${JSON.stringify(seen)}`);
  await page.keyboard.press("Escape");
  must(await readHint(page) === "", "Esc で消えない");
  await page.mouse.move(rightPoint[0] + 5, rightPoint[1]);
  must(await readHint(page) === "", "Esc で消したのに、同じ色の上で、また出た");
  await page.mouse.move(...leftPoint);
  must(await readHint(page) === WEST, "別の色へ移っても出ない");
  must(reqs.length === before, `重ねただけで頼んだ: ${reqs.slice(before)}`);
  await page.locator("#save").hover();
  must(await readHint(page) === "", "地図の外へ出ても残る");
  return seen.join(" ／ ");
}, { setup: serveShapes });

addCase("色を読めていない所では、何も出さない", KASUKABE, async (page) => {
  await waitForAnswer(page); await selectMode(page, "land");
  await page.waitForLoadState("networkidle");
  const m = await mapBox(page);
  for (const x of [.2, .4, .8]) { await page.mouse.move(m.x + m.width * x, m.y + 150); must(await readHint(page) === "", `読めていないのに出た: ${await readHint(page)}`); }
  return "3 か所とも出ない";
}, { setup: async (page) => { page.blocked = true; await serveShapes(page); } });

addCase("「明治期」の名は、その下に塗った色と同じ。色の無い所では出ない", "35.6553,139.7967", async (page) => {
  await waitForAnswer(page); await selectMode(page, "meiji");
  await waitUntil(page, () => document.querySelectorAll("#legend li").length > 0, "色を塗り終える");
  const m = await mapBox(page), seen = new Set();
  for (let i = 1; i < 12; i++) for (let k = 1; k < 6; k++) {
    const point = [Math.round(m.x + m.width * i / 12), Math.round(m.y + m.height * k / 6)];
    await page.mouse.move(...point);
    const r = await page.evaluate(([x, y]) => {
      const e = document.querySelector('[data-layer="paint"]'), b = e.getBoundingClientRect(), scale = e.width / b.width;
      const [r, g, bl, a] = e.getContext("2d").getImageData((x - b.x) * scale, (y - b.y) * scale, 1, 1).data;
      return { color: a < 8 ? "" : Konjaku.classify(r, g, bl)?.name ?? "", nearMark: [".me", ".me-label"].some((s) => { const q = document.querySelector(s).getBoundingClientRect(); return x >= q.left - 1 && x <= q.right + 1 && y >= q.top - 1 && y <= q.bottom + 1; })
        || [...document.querySelectorAll(".near-dot")].some((d) => { const q = d.getBoundingClientRect(); return Math.hypot(q.x + 5 - x, q.y + 5 - y) < 34; }) };
    }, point);
    if (r.nearMark) continue;
    must(await readHint(page) === r.color, `${point}: 塗った色は「${r.color}」、名は「${await readHint(page)}」`);
    seen.add(r.color);
  }
  must([...seen].some(Boolean) && seen.has(""), `色の在る所と無い所の、両方を見ていない: ${[...seen]}`);
  return [...seen].filter(Boolean).join("・");
});

addCase("「写真」では、色の見かたから替えても、色の名を出さない", KASUKABE, async (page) => {
  await waitForAnswer(page); await selectMode(page, "land");
  await waitUntil(page, () => document.querySelectorAll("#legend li").length > 0, "色を塗り終える");
  const m = await mapBox(page), points = [.2, .4, .8].map((x) => [m.x + m.width * x, m.y + 150]);
  await page.mouse.move(...points[0]);
  must(await readHint(page), "「成り立ち」で名が出ない（この検査が何も見ていない）");
  await selectMode(page, "photo");
  await waitUntil(page, () => document.querySelector('#eras [aria-pressed="true"]'), "年代を選んだ形になる");
  for (const point of points) { await page.mouse.move(...point); must(await readHint(page) === "", `写真の上で出た: ${await readHint(page)}`); }
  return "3 か所とも出ない";
}, { setup: serveShapes });

addCase("印に重ねると名とひとこと。名の上へ移しても消えず、押しても場所は動かない", "35.672062,139.799647", async (page) => {
  await waitForAnswer(page); await selectMode(page, "near");
  await waitUntil(page, () => document.querySelectorAll(".near-mark:not([hidden])").length > 1 && document.querySelector(".near-dot--monument"), "番号と碑が出る");
  const seen = [];
  for (const s of [".near-dot--monument", ".near-mark:not([hidden]):not([aria-current])"]) {
    const point = await centerOf(page, s);
    await page.mouse.move(...point);
    const text = await readHint(page), hintBox = await page.locator("#mapHint").boundingBox();
    must(text, `${s} に重ねても、名が出ない`);
    // 名へ、少しずつ移す
    await page.mouse.move(hintBox.x + hintBox.width / 2, hintBox.y + hintBox.height / 2, { steps: 12 });
    must(await readHint(page) === text, `名の上へ移すあいだに、消えたか替わった: 「${text}」→「${await readHint(page)}」`);
    const before = await readPlace(page);
    await page.mouse.down(); await page.mouse.up();
    must(await readPlace(page) === before, "名を押したら、下の地面が選ばれた");
    await page.keyboard.press("Escape");
    must(await readHint(page) === "", "Esc で消えない");
    await page.locator("#save").hover();
    seen.push(text);
  }
  // どの字も、板の一覧か、番号の名に在る
  const listText = await page.evaluate(() => document.getElementById("nearList").innerText.replace(/\s+/g, ""));
  must(/災害の碑/.test(seen[0]) && seen[0].split(" ").every((x) => listText.includes(x)), `碑の字が、一覧に無い: ${seen[0]}`);
  must(/散歩道の目印$/.test(seen[1]), `番号の名でない: ${seen[1]}`);
  return seen.join(" ／ ");
});

addCase("番号をキーボードで選んでも、同じ名が出る。Esc で消え、選び直すまで出ない", "35.672062,139.799647", async (page) => {
  await waitForAnswer(page); await selectMode(page, "near");
  await waitUntil(page, () => document.querySelectorAll(".near-mark:not([hidden])").length > 1, "番号が出る");
  await page.locator("#map").focus();
  await page.keyboard.press("Tab");
  const r = await page.evaluate(() => { const b = document.activeElement; return { label: b.querySelector(".near-mark__name")?.textContent, description: document.getElementById(b.getAttribute("aria-describedby"))?.innerText.replace(/\s+/g, " ").trim() }; });
  must(r.label && await readHint(page) === `${r.label} 散歩道の目印` && r.description === await readHint(page), `番号の名が出ないか、読み上げにつながらない: ${JSON.stringify(r)}・${await readHint(page)}`);
  await page.keyboard.press("Escape");
  must(await readHint(page) === "", "Esc で消えない");
  const m = await mapBox(page);
  await page.mouse.move(m.x + 30, m.y + 30); await page.mouse.move(m.x + 40, m.y + 30);
  must(await readHint(page) === "", "Esc で消したのに、マウスを動かしたら、また出た");
  await page.keyboard.press("Tab");
  must(await readHint(page) !== "", "次の番号で出ない");
  return r.label;
});

addCase("矢印キーで動く。押しているあいだは調べず、離してから 1 回。選んでいる印が見え、板のボタンでは動かない", "35.6553,139.7967", async (page, reqs, ctx) => {
  await waitForAnswer(page);
  await page.evaluate(() => { window.askCount = 0; const original = KonjakuLand.meijiAnswer; KonjakuLand.meijiAnswer = (...a) => { askCount++; return original(...a); }; });
  const start = await readPlace(page), countAsks = () => page.evaluate(() => askCount);
  await page.locator('#modes [data-mode="land"]').focus();
  await page.keyboard.press("ArrowRight");
  must(await readPlace(page) === start, "見かたのボタンの上で押したのに、地図が動いた");
  await page.locator("#map").focus();
  const hasRing = () => page.evaluate(() => { const s = getComputedStyle(document.getElementById("map"), "::after"); return s.content !== "none" && parseFloat(s.borderTopWidth) >= 2; });
  await page.keyboard.down("ArrowRight");
  must(await hasRing(), "地図を選んでいることが見えない");
  for (let i = 0; i < 4; i++) await page.keyboard.down("ArrowRight");   // 押したまま
  await passTime(page, 700);   // 止まったと見なす 350ms を越えて、押し続ける
  must(await countAsks() === 0, "押しているあいだに調べた");
  await page.keyboard.up("ArrowRight");
  await waitUntil(page, () => askCount > 0, "離したら調べる");
  await waitForAnswer(page); await passTime(page, 500);
  const after = JSON.parse(await readPlace(page)), before = JSON.parse(start);
  must(await countAsks() === 1, `調べたのが ${await countAsks()} 回`);
  must(after.lon > before.lon && Math.abs(after.lat - before.lat) < 1e-6, `東へ動いていない: ${start} → ${JSON.stringify(after)}`);
  return `${((after.lon - before.lon) * 1e5 | 0) / 1e5} 度、調べたのは 1 回`;
}, { setup: watchTime });

addCase("スマホの幅では、重ねても名を出さず、地図を Tab で選ばない", KASUKABE, async (page) => {
  await waitForAnswer(page); await selectMode(page, "land");
  await waitUntil(page, () => document.querySelectorAll("#legend li").length > 0, "色を塗り終える");
  await page.mouse.move(100, 200);
  must(await readHint(page) === "" && await page.evaluate(() => document.getElementById("map").tabIndex) === -1, "スマホの幅で、PC の操作が出た");
  return "出ない";
}, { setup: serveShapes, viewport: { width: 390, height: 664 } });

addCase("地図の読み上げの名は、広い幅のときだけ、矢印キーのことを言う。幅が替わると、名も替わる", KASUKABE, async (page) => {
  const NARROW = "地図。押すと場所を選びます", WIDE = `${NARROW}。矢印キーで動きます`, seen = [];
  await waitForAnswer(page);
  for (const [width, expected] of [[1280, WIDE], [390, NARROW], [700, WIDE], [699, NARROW]]) {
    await page.setViewportSize({ width, height: 800 });
    await waitUntil(page, (name) => document.getElementById("map").getAttribute("aria-label") === name, `幅 ${width} の名が「${expected}」`, expected);
    must(await page.getByRole("application", { name: expected, exact: true }).count() === 1, `幅 ${width}: 読み上げの名として届いていない`);
    seen.push(width);
  }
  return seen.join("・");
}, { setup: serveShapes });

addCase("「ここ」と番号が重なる所は、少しずれていても真上でも、押せば番号が選ばれる。Shift を押しながら地面を押すと、ふつうに押したのと同じ", "35.6730,139.7985", async (page) => {
  await waitForAnswer(page); await selectMode(page, "near");
  await waitUntil(page, () => document.querySelectorAll(".near-mark").length === 8, "番号が出る");
  await passTime(page, 600);
  const settle = async () => { await waitUntil(page, () => !document.querySelector("#map[data-sliding]"), "すべり終わる"); await waitForAnswer(page); await passTime(page, 600); };   // 続けて 2 回押したことにしない
  await page.mouse.click(...await centerOf(page, ".me")); await settle();
  const selected = () => page.evaluate(() => document.querySelector(".near-mark[aria-current]")?.innerText.trim() ?? "");
  must((await selected()).startsWith("6"), `少しずれて重なる所で、番号が選ばれない: ${await selected()}`);
  const onStop = await readPlace(page), [x, y] = await centerOf(page, ".me");
  await page.mouse.move(x + 60, y + 60); await page.mouse.move(x + 17, y);
  must(/散歩道の目印$/.test(await readHint(page)), `真上に居る番号の、端に重ねても名が出ない: ${await readHint(page)}`);
  await page.mouse.click(x, y); await settle();
  must((await selected()).startsWith("6") && await readPlace(page) === onStop, "真上の番号を押したら、場所か選んだ番号が替わった");
  // 印の無い地面へ。Shift の有り無しで、同じだけ動く
  const moves = [];
  for (const withShift of [false, true]) {
    const before = JSON.parse(await readPlace(page)), [cx, cy] = await centerOf(page, ".me");
    if (withShift) await page.keyboard.down("Shift");
    await page.mouse.click(cx + 160, cy - 120);
    if (withShift) await page.keyboard.up("Shift");
    await settle();
    const after = JSON.parse(await readPlace(page)); moves.push([after.lon - before.lon, after.lat - before.lat]);
  }
  must(moves[0][0] > .001 && moves[0].every((v, i) => Math.abs(v - moves[1][i]) < 2e-5), `Shift を押すと、動き方が違う: ${JSON.stringify(moves)}`);
  return await page.evaluate(() => String(getSelection())) === "" ? "番号が選ばれる" : must(false, "字が選ばれた");
}, { setup: watchTime });
