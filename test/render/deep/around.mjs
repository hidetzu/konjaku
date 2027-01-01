// くわしく画面の、周りと写真の検査。空中写真、周りの地図、幅ごとの形を見る。
import { crc32, deflateSync } from "node:zlib";
import { NEXT_BASE, must } from "../lib.mjs";
import { metersPerPixel, shiftPlace, tileNumber, tilePosition } from "../../map-math.mjs";
import { sameOnceShown, TOYOSU, KASUKABE, SP, waitFor, waitAnswer, openPage, PC } from "../lib-page.mjs";
import { ALL_READ, LANDFORM, LAND_COVER, createPlace } from "../fake/land.mjs";
import { withFakeLand } from "../fake/open.mjs";
import { waitUntil } from "../wait-until.mjs";
import { watchDrawn } from "../watch-drawn.mjs";

export const CASES = [];
// 「この一帯は」が数える範囲（地点を真ん中に、東西 600m・南北 400m ずつ）。経緯度と、段 16 の画素で
const areaAround = (lon, lat) => {
  const [w, s] = shiftPlace(lon, lat, -600, -400), [e, n] = shiftPlace(lon, lat, 600, 400);
  return { w, s, e, n };
};
const areaPixels = (lon, lat) => {
  const { w, s, e, n } = areaAround(lon, lat);
  const [left, top] = tileNumber(w, n, 16 + 8), [right, bottom] = tileNumber(e, s, 16 + 8);
  return { left, top, width: right - left, height: bottom - top };
};

// **深掘りの空中写真を読めないとき、「残っていません」と言わない**（掟 §1）。
//   **実際に踏んだ**（2026-12-27）: 写真を全部塞いでも「この場所の空中写真は、残っていません」と出ていた。
//   **年代の確認（fetch）は通り、並べる絵（<img>）だけ届かないときは、空の枠が並んでいた。**
// **豊洲は 7 年代とも在る**ので、塞いだ数がそのまま読めない数になる。
{
  const photo = /\/xyz\/(ort[^/]*|gazo\d*|seamlessphoto)\//;
  const era = (route) => route.request().url().match(photo)[1];
  const isAbsent = (route) => route.fulfill({ status: 404, body: "" });
  const stop = (decide) => (page) => page.route(photo, (route) => {
    const perform = decide(era(route), route.request().resourceType() === "fetch");
    return perform ? perform(route) : route.fallback();
  });
  const drop = (route) => route.abort();
  const inspect = async (page) => {
    // 大きい枠は 1 つ。年代のボタンを端から押して、1 つずつ見る（ボタンが無ければ、出ている 1 枚だけ）
    await waitFor(page, () => document.querySelector("#photoThen .frame__win"), "写真の枠");
    await page.locator("#photoThen").scrollIntoViewIfNeeded();
    const click = await page.locator(".photo__era:visible").all(), frame = [];
    for (const b of click.length ? click : [null]) {
      if (b) await b.click();
      // 絵が届いたか、読めなかったと出るまで。止めてある絵は来ないので、0.5 秒まで
      await page.waitForFunction(() => { const f = document.getElementById("photoThen");
        return [...f.querySelectorAll("img")].every((i) => i.complete) && (!f.matches(".frame--none") || f.querySelector(".frame__miss")); }, null, { timeout: 500 }).catch(() => {});
      frame.push(await page.evaluate(visibleFrame));
    }
    return { frame, ...await page.evaluate(() => ({
      heading: document.getElementById("timeLead").textContent.trim(),
      absent: document.getElementById("timeMiss").textContent.trim(),
      horizontalOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    })) };
  };
  const visibleFrame = () => {
    const f = document.getElementById("photoThen"), win = f.querySelector(".frame__win");
    return {
      year: f.querySelector(".frame__y").textContent.trim(),
      explanation: f.querySelector(".frame__t").textContent.trim(),
      // **その地点（窓の真ん中）が乗っている 1 枚を、置き場所から選ぶ**
      image: [...f.querySelectorAll("img")].some((i) => i.complete && i.naturalWidth > 0
        && ((w, r) => r.left <= w.left + w.width / 2 && w.left + w.width / 2 < r.right
          && r.top <= w.top + w.height / 2 && w.top + w.height / 2 < r.bottom)(
          win.getBoundingClientRect(), i.getBoundingClientRect())),
      dashed: getComputedStyle(win).borderTopStyle === "dashed",
      // 絵の出典（.frame__cite）と年（.frame__y）は、読めなかったと言う字とは分けて見る
      windowText: [...win.children].filter((e) => !e.matches(".frame__cite, .frame__y"))
        .map((e) => e.innerText ?? "").join("").trim(),
    };
  };
  const hasFailed = "うまく読み込めませんでした";
  const assertion = /残っていません/;
  const verifyFrame = (r) => {
    for (const w of r.frame) {
      must(w.image === !w.dashed, `${w.year}の枠の見え方が、絵の有無と合っていない: ${JSON.stringify(w)}`);
      must(w.image || w.windowText === "読み込めませんでした", `${w.year}の枠が空のまま: ${JSON.stringify(w)}`);
      must(!w.image || !w.windowText, `${w.year}は絵が届いたのに、読めなかったと言っている`);
    }
    must(r.horizontalOverflow <= 0, `横に ${r.horizontalOverflow}px あふれている`);
  };

  for (const [name, decide, verify] of [
    ["1 年代も読めない", () => drop, (r) => {
      must(r.heading.includes(hasFailed), `読めなかったことを言っていない: ${r.heading}`);
      must(!assertion.test(r.heading), `読めなかったのに「無い」と言っている: ${r.heading}`);
      must(r.frame.map((w) => w.year).join() === "明治期,現在", `確かめていない年代の枠がある: ${r.frame.map((w) => w.year)}`);
    }],
    ["2 年代だけ読めない", (id) => ["ort_USA10", "gazo1"].includes(id) && drop, (r) => {
      must(/、5 年代の空中写真が残っています/.test(r.heading), `確かめられた数を言っていない: ${r.heading}`);
      must(/ 2 年代は、/.test(r.heading) && r.heading.includes(hasFailed), `読めない年代があると言っていない: ${r.heading}`);
      must(r.frame.length === 7, `枠が 7（明治期・5 年代・現在）でない: ${r.frame.length}`);
    }],
    ["読めた年代はどれも無く、1 年代が読めない",
      (id) => id === "seamlessphoto" ? null : id === "gazo1" ? drop : isAbsent, (r) => {
        must(r.heading.includes(hasFailed), `読めなかったことを言っていない: ${r.heading}`);
        must(!assertion.test(r.heading), `読めない年代があるのに「無い」と言い切っている: ${r.heading}`);
      }],
    // **逆側も見る。****全部 404 なら、これまでどおり「残っていません」**
    ["どの年代も本当に無い", (id) => id === "seamlessphoto" ? null : isAbsent, (r) => {
      must(r.heading === "この場所には、昔の空中写真が残っていません", `無いと確かめたのに、そう言っていない: ${r.heading}`);
    }],
    ["確認は通り、並べる絵が 1 枚も届かない", (id, confirmation) => !confirmation && drop, (r) => {
      must(/、7 年代の空中写真が残っています$/.test(r.heading), `確かめた数が変わった: ${r.heading}`);
      must(r.frame.length === 9 && r.frame.filter((w) => w.windowText).length === 8,
        `読めなかった枠が 8（7 年代と現在）でない: ${JSON.stringify(r.frame)}`);
    }],
    ["確認は通り、1 年代の絵だけ届かない", (id, confirmation) => !confirmation && id === "gazo1" && drop, (r) => {
      must(r.frame.filter((w) => w.windowText).length === 1, `読めなかった枠が 1 つでない: ${JSON.stringify(r.frame)}`);
    }],
  ]) CASES.push({
    name: `深掘りの空中写真: ${name}`,
    path: `/deep?${TOYOSU}`, origin: NEXT_BASE, viewport: SP,
    setup: stop(decide),
    async check(page) {
      const r = await inspect(page);
      verify(r);
      verifyFrame(r);
      return `「${r.heading}」・絵のある枠 ${r.frame.filter((w) => w.image).length} / ${r.frame.length}`;
    },
  });

  // **明治期の地図を読めないとき、枠を黙って消さない**（2026-12-29。実際に消えていた）。
  //   **「読めなかった」と「この地域を含んでいない（404）」を、混ぜない**（掟 §1）。
  const meiji = /\/xyz\/swale\//;
  // **見出しの「明治期の地図と、」は、明治期の地図を見せているときだけ**（Owner 判断 2026-12-29）。
  //   付けない: 作られていない地域（404）・読めない ／ 付ける: 地図は在る（この点に区分が無くても）
  // 1 色で塗ったタイル（256×256）。この点の色だけを変えて、読み取りの結果を選ぶ。
  const singleColor = (...rgba) => paint(() => rgba);
  // 画素ごとに色を選んで塗ったタイル。色 は (タイルの中の x, y) → [r, g, b, a]。
  const paint = (color) => (route) => {
    const chunk = (type, inside) => {
      const book = Buffer.concat([Buffer.from(type), inside]), length = Buffer.alloc(4), japanese = Buffer.alloc(4);
      length.writeUInt32BE(inside.length); japanese.writeUInt32BE(crc32(book));
      return Buffer.concat([length, book, japanese]);
    };
    const lead = Buffer.from([0, 0, 1, 0, 0, 0, 1, 0, 8, 6, 0, 0, 0]);   // 256×256・RGBA
    const rowOf = (y) => Buffer.from([0, ...Array.from({ length: 256 }, (_, x) => color(x, y)).flat()]);
    return route.fulfill({ status: 200, contentType: "image/png",
      headers: { "access-control-allow-origin": "*" },
      body: Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), chunk("IHDR", lead),
        chunk("IDAT", deflateSync(Buffer.concat(Array.from({ length: 256 }, (_, y) => rowOf(y))))), chunk("IEND", Buffer.alloc(0))]) });
  };
  for (const [name, perform, explanation, windowText, initial, image = false] of [
    ["読み取れない", drop, "明治期の地図を、うまく読み込めませんでした", "読み込めませんでした", "7 年代の"],
    ["この地域を含んでいない", isAbsent, "このあたりは、明治期の地図の範囲の外です", "", "7 年代の"],
    ["読み取れたが、絵だけ届かない", (route) =>
      route.request().resourceType() === "fetch" ? route.fallback() : route.abort(),
    "河川・湖沼・海面 でした", "読み込めませんでした", "明治期の地図と、7 年代の"],
    ["読めて、区分がある", (route) => route.fallback(),
      "河川・湖沼・海面 でした", "", "明治期の地図と、7 年代の", true],
    ["地図は在るが、この点に区分が無い", singleColor(0, 0, 0, 0),
      "この地図では、この場所に色が付いていません", "", "明治期の地図と、7 年代の", true],
    ["地図は在るが、凡例に無い色", singleColor(255, 0, 255, 255),
      "この地図からは、この場所の区分を読み取れませんでした", "", "明治期の地図と、7 年代の", true],
    ["地図は在るが、この点は線（堤防）", singleColor(144, 73, 11, 255),
      "この地図では、この場所に堤防が描かれています", "", "明治期の地図と、7 年代の", true],
  ]) CASES.push({
    name: `深掘りの明治期の枠: ${name}`,
    path: `/deep?${TOYOSU}`, origin: NEXT_BASE, viewport: SP,
    setup: (page) => page.route(meiji, perform),
    async check(page) {
      const r = await inspect(page), w = r.frame[0];
      if (!initial.startsWith("明治期")) {
        // 絵が無いので、ボタンは作らない。なぜ無いかを 1 行で言う
        must(r.frame.length === 8 && w.year !== "明治期", `絵の無い明治期が選べる: ${r.frame.map((x) => x.year)}`);
        must(r.absent === explanation, `明治期の絵が無いわけを、言っていないか違う: ${r.absent}`);
        must(r.heading === `${initial}空中写真が残っています` && r.horizontalOverflow <= 0, `見出しが違うか、横にあふれている: ${r.heading}`);
        return `「${r.absent}」・見出し「${r.heading}」`;
      }
      must(r.frame.length === 9 && w.year === "明治期" && !r.absent, `明治期の枠が消えている: ${r.frame.map((x) => x.year)}／${r.absent}`);
      must(w.explanation === explanation, `明治期の枠の字が違う: ${w.explanation}`);
      must(w.windowText === windowText && w.dashed === !image && w.image === image, `明治期の窓の見え方が違う: ${JSON.stringify(w)}`);
      must(r.heading === `${initial}空中写真が残っています`, `見出しが違う: ${r.heading}`);
      must(r.horizontalOverflow <= 0, `横に ${r.horizontalOverflow}px あふれている`);
      return `「${w.explanation}」・窓「${w.windowText || "（字なし）"}」・見出し「${r.heading}」`;
    },
  });

  // 地図でも、堤防（線）の上では、答えの下で、描かれていると言う（Owner が決めた字 2026-12-30）。
  //   見出しは変えない。区分のある所（豊洲の実物）では、断りも「なぜそう言える？」も前のまま。
  for (const [name, ll, sandbox, perform, expected] of [
    ["豊洲・狭い幅", TOYOSU, SP, singleColor(144, 73, 11, 255), { note: "明治期の地図では、この場所に堤防が描かれています", rows: "この地図では、この場所に堤防が描かれています" }],
    ["豊洲・広い幅", TOYOSU, PC, singleColor(144, 73, 11, 255), { note: "明治期の地図では、この場所に堤防が描かれています", rows: "この地図では、この場所に堤防が描かれています" }],
    ["広い区分の軽井沢", "ll=36.3418,138.6353", SP, singleColor(144, 73, 11, 255),
      { note: "明治期の地図では、この場所に堤防が描かれています。いまの地形は、まだおおまかな区分しかありません", rows: "この地図では、この場所に堤防が描かれています" }],
    ["堤防の無い豊洲", TOYOSU, SP, (r) => r.fallback(), { note: "", rows: "河川・湖沼・海面（この答えの出どころ）" }],
  ]) CASES.push({
    name: `地図の答えの下で、堤防が描かれていることを言う（${name}）`,
    path: `/?${ll}`, origin: NEXT_BASE, viewport: sandbox,
    setup: (page) => page.route(meiji, perform),
    async check(page) {
      await waitAnswer(page); await openPage(page);
      await page.evaluate(() => { document.getElementById("why").open = true; });
      const r = await page.evaluate(() => {
        const textOf = (id) => { const e = document.getElementById(id); return e.checkVisibility() ? e.textContent.trim() : ""; };
        return { heading: textOf("gloss"), entrySource: textOf("glossSrc"), note: textOf("glossNote"), rows: textOf("meiji"),
          fullText: document.body.innerText, x: document.documentElement.scrollWidth - innerWidth,
          absent: Object.values(window.KonjakuAnswer.MEIJI_NONE).filter((t) => document.body.innerText.includes(t)) };
      });
      must(r.note === expected.note, `答えの下の字が違う: ${r.note}`);
      must(r.rows === (sandbox === PC ? expected.rows : ""), `「なぜそう言える？」の明治期の行が違う: ${r.rows}`);
      must(r.entrySource === (expected.note ? "いまの地形" : "明治期の地図"), `見出しの出どころが違う: ${r.entrySource}`);
      must(!/堤防\s*でした/.test(r.fullText) && !r.heading.includes("堤防"), `土地が堤防だったと言っている: ${r.heading}`);
      must(!r.absent.length, `読めているのに、無い・読めないと言っている: ${r.absent}`);
      must(r.x <= 0, `横に ${r.x}px あふれている`);
      return `「${r.heading}」／「${r.note}」／「${r.rows}」`;
    },
  });

  // 堤防（線）の上では、描かれているとだけ言う（Owner 判断 2026-12-30。`docs/adr/0109` の追記）。
  //   土地の区分だと言い切らない。「区分が無い」「地図が無い」「読めなかった」とも混ぜない。
  CASES.push({
    name: "深掘りの明治期の枠: 堤防の上でも、土地が堤防だったとは言わず、無い・読めないとも言わない",
    path: `/deep?${TOYOSU}`, origin: NEXT_BASE, viewport: SP,
    setup: (page) => page.route(meiji, singleColor(144, 73, 11, 255)),
    async check(page) {
      const w = (await inspect(page)).frame[0];
      must(/堤防が描かれています$/.test(w.explanation), `堤防が描かれていると言っていない: ${w.explanation}`);
      const r = await page.evaluate(() => ({ fullText: document.body.innerText,
        answer: document.getElementById("gloss").textContent.trim(), note: document.getElementById("glossNote").textContent,
        absent: Object.entries(window.KonjakuAnswer.MEIJI_NONE).filter(([, text]) => document.body.innerText.includes(text)) }));
      must(!/堤防\s*でした/.test(r.fullText), "土地が堤防だったと言い切っている");
      must(r.answer === "ここは、かつて水面で、その後陸地にされた土地", `答えに堤防を使っている: ${r.answer}`);
      must(!r.absent.length, `読めているのに、無い・読めないと言っている: ${JSON.stringify(r.absent)}`);
      must(r.note === "明治期の地図では、この場所に堤防が描かれています", `答えの下の字が、地図と違う: ${r.note}`);
      return `「${w.explanation}」・答え「${r.answer}」`;
    },
  });

  // **読み取りの記録で、読めなかった年代を「確かめました」に数えない**（2026-12-29）。
  //   **実際に、1 年代も読めなくても「7 年代を確かめました」と出ていた。**
  for (const [name, decide, text] of [
    ["全部読めた", () => null, "7 年代が残っていました（7 年代を確かめました）"],
    ["2 年代だけ読めない", (id) => ["ort_USA10", "gazo1"].includes(id) && drop,
      "5 年代が残っていました（5 年代を確かめました） ほかの 2 年代は、うまく読み込めませんでした"],
    ["読めた年代はどれも無く、1 年代が読めない", (id) => id === "gazo1" ? drop : isAbsent,
      "0 年代が残っていました（6 年代を確かめました） ほかの 1 年代は、うまく読み込めませんでした"],
    ["1 年代も読めない", () => drop, hasFailed],
    ["どの年代も本当に無い", () => isAbsent, "0 年代が残っていました（7 年代を確かめました）"],
  ]) CASES.push({
    name: `深掘りの読み取りの記録: 空中写真が「${name}」のとき`,
    path: `/deep?${TOYOSU}`, origin: NEXT_BASE, viewport: SP,
    setup: stop(decide),
    async check(page) {
      const read = () => [...document.querySelectorAll("#read div")]
        .find((e) => e.querySelector("dt").textContent.trim() === "空中写真")
        ?.querySelector("dd").innerText.trim().replace(/\s+/g, " ") ?? null;
      await waitFor(page, () => !document.getElementById("readSec").hidden, "読み取りの記録");
      await page.locator("#readSec summary").click();
      await waitFor(page, read, "記録の空中写真の行");
      const actual = await page.evaluate(read);
      must(actual === text, `記録の字が違う: ${actual}`);
      return `「${actual}」`;
    },
  });

  // 標高だけを読めない土地と、見出しが「田 でした」になる土地
  const unread = { places: [createPlace("豊洲", TOYOSU.slice(3), { ...ALL_READ, elevation: { error: "noConnection" } }), createPlace("春日部", KASUKABE.slice(3), { ...ALL_READ, landform: LANDFORM.floodPlain, landCover: LAND_COVER.paddy })] };
  // 画面は、出した字を読み返して判定しない。言い方だけを替えた写しを配り、断りと折り返しが前と同じに働くことを見る。
  CASES.push(withFakeLand(unread, {
    name: "言い方を替えても、読めなかったという断りと、答えの終わりの折り返しは変わらない",
    path: `/deep?${TOYOSU}`, origin: NEXT_BASE, viewport: SP,
    async setup(page) {
      await page.route(/\/(words|answer|ja)\.js$/, async (r) => {
        const original = await r.fetch(), text = await original.text();
        await r.fulfill({ response: original, body: text.replaceAll("読み込めません", "受け取れません").replaceAll("でした", "だったようです") });
      });
    },
    async check(page) {
      await waitFor(page, () => document.querySelectorAll("#read div").length > 0, "読み取りの記録");
      const row = await page.evaluate(() => document.getElementById("read").textContent), mark = await page.locator("#readMiss").innerText();
      must(row.includes("うまく受け取れませんだったようです") && !row.includes("読み込めません"), `言い方が替わっていない（この検査は何も見ていない）: ${row}`);
      must(mark === "うまく読み込めなかったものがあります", `言い方を替えたら、畳んだ見出しの断りが黙った: 「${mark}」`);
      await page.goto(`${NEXT_BASE}/?${KASUKABE}`); await waitAnswer(page);
      const answer = await page.evaluate(() => ({ text: document.getElementById("gloss").textContent, ending: document.querySelector("#gloss .ans__end")?.textContent ?? "" }));
      must(/^ここは .+ だったようです$/.test(answer.text) && answer.ending === "だったようです", `言い方を替えたら、答えの終わりが途中で折り返す: ${JSON.stringify(answer)}`);
      return `「${mark}」・「${answer.text}」`;
    },
  }));

  // **読めなかった資料の行を、記録から黙って消さない**（2026-12-29。実際に消えていた）。
  //   **資料が無い（404）ときは、「読み込めませんでした」と言わない**（掟 §1）。
  for (const [row, field] of [["人の手が入った土地", "artificialLandform"], ["明治期の低湿地", "landCover"], ["標高", "elevation"]]) for (const [name, given, expected] of [
    ["読めないとき、そう言う", { error: "noConnection" }, "うまく読み込めませんでした"],
    ["無い（404）とき、読めなかったと言わない", "absent", null],
  ]) CASES.push(withFakeLand({ places: [createPlace("豊洲", TOYOSU.slice(3), { ...ALL_READ, [field]: given })] }, {
    name: `深掘りの読み取りの記録: ${row}が${name}`,
    path: `/deep?${TOYOSU}`, origin: NEXT_BASE, viewport: SP,
    async check(page) {
      await waitFor(page, () => document.querySelectorAll("#read div").length > 0, "読み取りの記録");
      // 畳んだままでも、読めなかったものが在ることは分かる
      const mark = await page.locator("#readMiss").innerText();
      must(mark === (expected ? "うまく読み込めなかったものがあります" : ""), `畳んだ見出しの字が違う: 「${mark}」`);
      await page.locator("#readSec summary").click();
      const lines = await page.evaluate(() => Object.fromEntries([...document.querySelectorAll("#read div")]
        .map((e) => [e.querySelector("dt").textContent.trim(), e.querySelector("dd").innerText.trim()])));
      const actual = lines[row] ?? null;
      if (expected) must(actual === expected, `${row}を読めないのに、そう言っていない: ${actual ?? "（行が無い）"}`);
      else must(!/読み込めませんでした|読み取れませんでした/.test(actual ?? ""), `${row}の資料が無いのに、読めなかったと言っている: ${actual}`);
      // **ほかの行を巻き込まない**
      const collateral = Object.entries(lines).filter(([k, v]) => k !== row && /読み込めませんでした/.test(v));
      must(Object.keys(lines).filter((k) => k !== row).length === 4 && !collateral.length,
        `ほかの行が変わった: ${JSON.stringify(lines)}`);
      return `${row}: ${actual?.replace(/\s+/g, " ") ?? "（行なし）"}`;
    },
  }));

  // **「この一帯は」で、読めなかったことを「範囲の外です」と言わない**（2026-12-30。実際に言っていた）。
  //   **1 枚でも読めなければ、割合を出さない**（Owner 判断。`docs/adr/0001` の追記）。
  //   **欠けたまま数えると、1 位が入れ替わる**（まん中と、ほかの 8 枚で、色を変えてある）。
  {
    const part = "明治期の地図の一部を、うまく読み込めませんでした。割合は出していません";
    const failedCount = "明治期の地図を、うまく読み込めませんでした";
    const outOfRange = "このあたりは、明治期の地図の範囲の外です";
    const refuse = (status) => (route) => route.fulfill({ status, body: "",
      headers: { "access-control-allow-origin": "*" } });
    const transparent = singleColor(0, 0, 0, 0), riceField = singleColor(251, 247, 176, 255), water = singleColor(147, 200, 254, 255);
    const isReadable = (dx, dy) => (dx || dy ? riceField : water);
    const [lat, lon] = TOYOSU.slice(3).split(",").map(Number), [centerX, centerY] = tileNumber(lon, lat, 16);
    // [場合, 地点からの枚数で応答を選ぶ, 出る字（null は割合が出る）, 使った枚数 [読めた, 404, 読めない]]
    for (const [name, select, text, totalTiles] of [
      ["全部読めた", isReadable, null, [9, 0, 0]],
      ["全部が通信断", () => drop, failedCount, [0, 0, 9]],
      ["全部が 503", () => refuse(503), failedCount, [0, 0, 9]],
      ["全部が 403", () => refuse(403), failedCount, [0, 0, 9]],
      ["3 枚が 404、6 枚が 503", (dx) => refuse(dx ? 503 : 404), failedCount, [0, 3, 6]],
      ["端の 1 枚だけ 503", (dx, dy) => dx === 1 && dy === 1 ? refuse(503) : isReadable(dx, dy), part, [8, 0, 1]],
      ["横 1 列が 503", (dx, dy) => dy === 1 ? refuse(503) : isReadable(dx, dy), part, [6, 0, 3]],
      ["まん中の 1 枚だけ 503", (dx, dy) => dx || dy ? riceField : refuse(503), part, [8, 0, 1]],
      ["まん中の 1 枚だけ読めた", (dx, dy) => dx || dy ? refuse(503) : water, part, [1, 0, 8]],
      ["読めた 1 枚が透明で、ほかは 503", (dx, dy) => dx || dy ? refuse(503) : transparent, part, [1, 0, 8]],
      ["全部 404", () => refuse(404), outOfRange, [0, 9, 0]],
      ["全部読めたが、色が無い", () => transparent, "この地図では、この場所に色が付いていません", [9, 0, 0]],
      ["全部読めたが、凡例に無い色", () => singleColor(255, 0, 255, 255),
        "この地図からは、この場所の区分を読み取れませんでした", [9, 0, 0]],
      // **この混ざり方の字は、まだ決めていない。**決まるまで、前の字から変えない
      ["3 枚が 404 で、ほかは色が無い", (dx) => dx ? transparent : refuse(404), outOfRange, [6, 3, 0]],
    ]) CASES.push({
      name: `深掘りの一帯の明治期: ${name}`,
      path: `/deep?${TOYOSU}`, origin: NEXT_BASE, viewport: { width: 320, height: 640 },
      setup: (page) => page.route(meiji, (route) => {
        const [, x, y] = /\/swale\/16\/(\d+)\/(\d+)/.exec(route.request().url()).map(Number);
        return select(x - centerX, y - centerY)(route);
      }),
      async check(page) {
        await waitFor(page, () => !document.getElementById("aroundFold").hidden || !document.getElementById("aroundMiss").hidden, "一帯の節");
        const r = await page.evaluate(async ({ w, s, e, n }) => {
          const cache = Object.keys(sessionStorage).filter((k) => k.includes(":area:")).length;
          const { tiles } = await KonjakuLand.createReadLandArea(KonjakuGsiLandCover.createGsiLandCover({ ...Konjaku, tilesUrl: Konjaku.GSI }).readWithin)({ northWest: { lon: w, lat: n }, southEast: { lon: e, lat: s } });
          return { cached: cache, totalTiles: [tiles.ok, tiles.absent, tiles.unreachable],
            text: (document.getElementById("aroundMiss").textContent.replace(/^明治期の一帯: /, "") || document.getElementById("aroundLead").textContent).trim(),
            fraction: [...document.querySelectorAll("#shares li")].map((e) => e.textContent.trim().replace(/\s+/g, "")),
            remark: document.getElementById("aroundNote").textContent.trim(),
            horizontalOverflow: document.documentElement.scrollWidth - innerWidth };
        }, areaAround(lon, lat));
        must(r.totalTiles.join() === totalTiles.join(), `狙った応答になっていない（⚠ この検査が何も見ていない）: ${r.totalTiles}`);
        if (text === null) {
          must(r.fraction.join() === "74%田,26%河川・湖沼・海面", `全部読めたのに、割合が違う: ${r.fraction}`);
          must(/で数えた [\d,]+ 画素の割合/.test(r.remark), `割合に分母が無い: ${r.remark}`);
        } else {
          must(r.text === text, `一帯の字が違う: ${r.text}`);
          must(!r.fraction.length && !r.remark, `割合が出ている: ${r.fraction} ／ ${r.remark}`);
        }
        must(r.cached === (totalTiles[0] && !totalTiles[2] ? 1 : 0), `控えの数が違う（読めないタイルがある回は控えない）: ${r.cached}`);
        must(r.horizontalOverflow <= 0, `横に ${r.horizontalOverflow}px あふれている`);
        return text === null ? r.fraction.join(" / ") : `「${r.text}」・割合 0 行・控え ${r.cached}`;
      },
    });

    // **数えるのは、画面の字（約 1.2km × 0.8km）の範囲の画素だけ**（2026-12-30。`docs/adr/0030` の追記）。
    //   **前はタイルの端まで数えていて、範囲の外だけを見て割合を出す地点があった。**
    //   範囲の中と外で色を変えて塗り、**画面に出た画素数と割合だけ**で見る。1 画素ずれても落ちる。
    const measure = (lat, lon) => {
      const { left, top, width, height } = areaPixels(lon, lat), count = width * height;
      const frame = { left: left, right: left + width, top: top, bottom: top + height };
      return { ...frame, count, area: count * metersPerPixel(lat, 16) ** 2,
        end: Math.floor(frame.right / 256), overflows: frame.right % 256 };
    };
    const riceFieldColor = [251, 247, 176, 255], waterColor = [147, 200, 254, 255], colorless = [0, 0, 0, 0];
    const underfoot = (route) => route.fulfill({ status: 200, contentType: "application/json",
      headers: { "access-control-allow-origin": "*" },
      body: JSON.stringify({ type: "FeatureCollection", features: [{ type: "Feature",
        properties: { code: "10701" }, geometry: { type: "Polygon",
          coordinates: [[[120, 20], [150, 20], [150, 50], [120, 50], [120, 20]]] } }] }) });
    // [場合, 緯度, 経度, 中の色, 外の色, 範囲の右端が掛かるタイルを読めなくするか, その端に入る画素, 出る字（null は割合）]
    for (const [name, lat, lon, innerColor, outerColor, dropEdge, fits, text] of [
      ["地点がタイルの中ほど", 35.6553, 139.7967, riceFieldColor, waterColor, false, null, null],
      ["地点がタイルの角のすぐそば", 35.65730, 139.79553, riceFieldColor, waterColor, false, null, null],
      ["北の土地（1 度の幅が違う）", 43.0621, 141.3544, riceFieldColor, waterColor, false, null, null],
      ["範囲の中には色が無く、外にだけある", 35.6553, 139.7967, colorless, riceFieldColor, false, null,
        "この地図では、この場所に色が付いていません"],
      ["読めないタイルに、範囲が 1 画素も掛からない", 35.6553, 139.7944, riceFieldColor, waterColor, true, 0, null],
      ["読めないタイルに、範囲が 1 画素だけ掛かる", 35.6553, 139.79442, riceFieldColor, waterColor, true, 1, part],
    ]) {
      const frame = measure(lat, lon);
      let requestedEdge = 0;
      CASES.push({
        name: `深掘りの一帯の範囲: ${name}`,
        path: `/deep?ll=${lat},${lon}`, origin: NEXT_BASE, viewport: SP,
        async setup(page) {
          requestedEdge = 0;
          await page.route((u) => u.hostname.endsWith("gsi.go.jp"), isAbsent);
          await page.route(/experimental_landformclassification1/, underfoot);
          await page.route(meiji, (route) => {
            const [, x, y] = /\/swale\/16\/(\d+)\/(\d+)/.exec(route.request().url()).map(Number);
            if (dropEdge && x === frame.end) { requestedEdge++; return refuse(503)(route); }
            return paint((dx, dy) => {
              const px = x * 256 + dx, py = y * 256 + dy;
              return px >= frame.left && px < frame.right && py >= frame.top && py < frame.bottom ? innerColor : outerColor;
            })(route);
          });
          // 前の数え方（度で決めた範囲）で控えた値が、タブに残っている形
          await page.addInitScript(([k, v]) => sessionStorage.setItem(k, v), [
            `konjaku:land:v2:area:16:${[lon - .006, lat - .004, lon + .006, lat + .004].map((v) => v.toFixed(5)).join()}`,
            JSON.stringify({ summary: { classCounts: { "荒地": 99 }, classifiedPixels: 99, transparentPixels: 0,
              unknownPixels: 0, tiles: { ok: 9, absent: 0, unreachable: 0 } } })]);
        },
        async check(page) {
          must(Math.abs(frame.area / 960000 - 1) < 0.01, `見る範囲が 1.2km × 0.8km でない: ${frame.area}`);
          must(fits === null || frame.overflows === fits, `端に掛かる画素が狙いと違う（⚠ この検査が何も見ていない）: ${frame.overflows}`);
          await waitFor(page, () => !document.getElementById("aroundFold").hidden || !document.getElementById("aroundMiss").hidden, "一帯の節");
          const r = await page.evaluate(() => ({
            text: (document.getElementById("aroundMiss").textContent.replace(/^明治期の一帯: /, "") || document.getElementById("aroundLead").textContent).trim(),
            fraction: [...document.querySelectorAll("#shares li")].map((e) => e.textContent.trim().replace(/\s+/g, "")).join(),
            remark: document.getElementById("aroundNote").textContent.trim(),
            key: Object.keys(sessionStorage).filter((k) => k.includes(":area:")).length }));
          if (text) must(r.text === text && !r.fraction, `字か割合が違う: ${JSON.stringify(r)}`);
          else {
            must(r.fraction === "100%田", `範囲の外を数えたか、前の控えを出している: ${JSON.stringify(r)}`);
            must(r.remark === `約 1.2km × 0.8km で数えた ${frame.count.toLocaleString()} 画素の割合です。`,
              `数えた画素が ${frame.count} でない: ${r.remark}`);
          }
          must(r.key === (text === part ? 1 : 2), `前の控えと同じ鍵を使っている: ${r.key}`);
          if (dropEdge) must(!!requestedEdge === !!fits, `端のタイルを ${requestedEdge} 回頼んだ（掛からないなら読まない）`);
          return text ? `「${r.text}」` : `${r.fraction}・${frame.count.toLocaleString()} 画素`;
        },
      });
    }
  }

  // **「この一帯は」の割合に、堤防を入れない**（2026-12-30。Owner 判断。`docs/adr/0109` の追記）。
  //   **線の画素の数は、線の太さで決まる。**土地の広さではない。
  //   範囲の中の、上から何画素めかで色を変えて塗り、**画面に出た割合・分母・字**を見る。
  {
    const [lat, lon] = [35.6553, 139.7967], area = areaAround(lon, lat);
    const { left: left, top: top, width: width, height: height } = areaPixels(lon, lat), count = width * height;
    const riceField = [251, 247, 176, 255], water = [147, 200, 254, 255], leveeItem = [144, 73, 11, 255], noColor = [0, 0, 0, 0];
    const leveeText = "堤防も描かれています。線なので、割合に入れていません。";
    const onlyText = "描かれているのは、堤防だけです。線なので、割合は出していません。";
    const colorNotInLegend = [255, 0, 255, 255];
    const denominator = (n) => `約 1.2km × 0.8km で数えた ${n.toLocaleString()} 画素の割合です。`;
    const respond = (status) => (route) => route.fulfill({ status, body: "",
      headers: { "access-control-allow-origin": "*" } });
    const likeThis = "明治期、この一帯はどうだったか";
    // [場合, 範囲の中の i 番めの画素の色, 範囲の外の色, 左端の列のタイルの応答（null は塗る）, 見出し, 割合, 注]
    for (const [name, color, outside, end, heading, fraction, remark] of [
      ["堤防がいちばん多くても、1 位にしない", (i) => i < width * 100 ? leveeItem : i < width * 160 ? water : riceField, riceField, null,
        likeThis, [Math.round((height - 160) / (height - 100) * 100) + "%田", Math.round(60 / (height - 100) * 100) + "%河川・湖沼・海面"],
        denominator(width * (height - 100)) + leveeText],
      ["堤防が 1 画素だけでも、外したと言う", (i) => i ? riceField : leveeItem, riceField, null, likeThis, ["100%田"], denominator(count - 1) + leveeText],
      ["堤防が無ければ、何も言わない", () => riceField, riceField, null, likeThis, ["100%田"], denominator(count)],
      ["堤防が範囲の外にだけあるときも、何も言わない", () => riceField, leveeItem, null, likeThis, ["100%田"], denominator(count)],
      ["0.5% に満たない区分の数に、堤防を入れない", (i) => i < 5 ? leveeItem : i < 10 ? water : riceField, riceField, null, likeThis, ["100%田"],
        denominator(count - 5) + "0.5% 未満の 1 区分は、省いています。" + leveeText],
      // 切る所と、断りの字の数が合っていること。前は 0.5% で切り、字は「1%」だった
      ["ちょうど 0.5% からは出し、断りを言わない", (i) => i < Math.ceil(count * 0.005) ? water : riceField, riceField, null, likeThis,
        ["99%田", "1%河川・湖沼・海面"], denominator(count)],
      ["0.5% に 1 画素足りなければ出さず、0.5% と言う", (i) => i < Math.ceil(count * 0.005) - 1 ? water : riceField, riceField, null, likeThis,
        ["100%田"], denominator(count) + "0.5% 未満の 1 区分は、省いています。"],
      // **地図は読めている。**「範囲の外です」「色が付いていません」と言わない
      ["堤防だけで、ほかに色が無い", (i) => i < width * 3 ? leveeItem : noColor, noColor, null, onlyText, [], ""],
      ["堤防だけで、404 のタイルが混じる", (i) => i % width > width - 9 ? leveeItem : noColor, noColor, 404, onlyText, [], ""],
      // **ほかの何かが描かれている。**「だけです」と言わない
      ["堤防と、凡例に無い色があれば、「だけ」と言わない", (i) => i < width * 3 ? leveeItem : i < width * 4 ? colorNotInLegend : noColor, noColor, null,
        leveeText, [], ""],
      ["堤防だけでも、読めないタイルがあれば、先にそう言う", (i) => i % width > width - 9 ? leveeItem : noColor, noColor, 503,
        "明治期の地図の一部を、うまく読み込めませんでした。割合は出していません", [], ""],
      ["堤防があっても、読めないタイルがあれば割合を出さない", (i) => i % 2 ? leveeItem : riceField, riceField, 503,
        "明治期の地図の一部を、うまく読み込めませんでした。割合は出していません", [], ""],
    ]) {
      let edgeCount = 0;
      CASES.push({
        name: `深掘りの一帯の堤防: ${name}`,
        path: `/deep?ll=${lat},${lon}`, origin: NEXT_BASE, viewport: { width: 320, height: 640 },
        async setup(page) {
          edgeCount = 0;
          await page.route(meiji, (route) => {
            const [, x, y] = /\/swale\/16\/(\d+)\/(\d+)/.exec(route.request().url()).map(Number);
            if (end && x === Math.floor(left / 256)) { edgeCount++; return respond(end)(route); }
            return paint((dx, dy) => {
              const a = x * 256 + dx - left, b = y * 256 + dy - top;
              return a >= 0 && a < width && b >= 0 && b < height ? color(b * width + a) : outside;
            })(route);
          });
          // 前の数え方の値が、同じ範囲の鍵でタブに残っている形（堤防も分母に入っている）
          await page.addInitScript(([k, v]) => sessionStorage.setItem(k, v), [
            `konjaku:land:v2:area:16:${[area.w, area.s, area.e, area.n].map((v) => v.toFixed(5)).join()}`,
            JSON.stringify({ summary: { classCounts: { "荒地": 60, "堤防": 39 }, classifiedPixels: 99,
              transparentPixels: 0, unknownPixels: 0, tiles: { ok: 9, absent: 0, unreachable: 0 } } })]);
        },
        async check(page) {
          await waitFor(page, () => !document.getElementById("aroundFold").hidden || !document.getElementById("aroundMiss").hidden, "一帯の節");
          const r = await page.evaluate(() => ({
            heading: (document.getElementById("aroundMiss").textContent.replace(/^明治期の一帯: /, "") || document.getElementById("aroundLead").textContent).trim(),
            fraction: [...document.querySelectorAll("#shares li")].map((e) => e.textContent.trim().replace(/\s+/g, "")),
            remark: document.getElementById("aroundNote").textContent.trim(),
            key: Object.keys(sessionStorage).filter((k) => k.includes(":area:")).length,
            horizontalOverflow: document.documentElement.scrollWidth - innerWidth }));
          must(!end || edgeCount, "端のタイルを頼んでいない（⚠ この検査が何も見ていない）");
          must(r.key === 1, `前の控えと鍵が違う（⚠ この検査が何も見ていない）: ${r.key}`);
          must(r.heading === heading, `見出しが違う: ${r.heading}`);
          must(r.fraction.join() === fraction.join(), `割合が違う: ${r.fraction}`);
          must(r.remark === remark, `分母か断りが違う: ${r.remark}`);
          must(r.horizontalOverflow <= 0, `横に ${r.horizontalOverflow}px あふれている`);
          return `${r.fraction.join(" / ") || `「${r.heading}」`}${remark.includes(leveeText) ? "・堤防の字あり" : ""}`;
        },
      });
    }
  }

  // ここから下は、作り物の土地で見る
  const createToyosu = (land) => ({ places: [createPlace("豊洲", TOYOSU.slice(3), { ...ALL_READ, ...land })] });
  const openDeep = async (page, replies) => {
    await page.goto(`${NEXT_BASE}/deep?${TOYOSU}`, { waitUntil: "domcontentloaded" });
    await waitFor(page, () => document.querySelector("#photoThen .frame__win"), "写真の枠");
    await replies.waitForEnd(); await page.locator("#photoThen").scrollIntoViewIfNeeded();
  };
  // 途中の枠を読む。arrived は、その地点の絵が届いて、画面の聞き手も済んだか（setup で付ける印）
  const readFrameDrawn = () => {
    const f = document.getElementById("photoThen"), win = f?.querySelector(".frame__win");
    if (!win) return { isBlank: true };
    const w = win.getBoundingClientRect(), x = w.left + w.width / 2, y = w.top + w.height / 2;
    return { year: f.querySelector(".frame__y").textContent.trim(), pressed: document.querySelector('.photo__era[aria-pressed="true"]')?.textContent, buttons: document.querySelectorAll(".photo__era").length,
      image: [...f.querySelectorAll("img")].some((i) => { const r = i.getBoundingClientRect(); return i.complete && i.naturalWidth > 0 && r.left <= x && x < r.right && r.top <= y && y < r.bottom; }),
      arrived: !!f.querySelector("img[data-point][data-arrived]"), dashed: getComputedStyle(win).borderTopStyle === "dashed",
      windowText: [...win.children].filter((e) => !e.matches(".frame__cite, .frame__y")).map((e) => e.innerText ?? "").join("").trim(),
      horizontalOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth };
  };
  // 年代のボタンを端から押して、1 つずつ見る。heldYear は、絵を止めてある年代
  const inspectYears = async (page, heldYear = null) => {
    const frame = [];
    for (const button of await page.locator(".photo__era:visible").all()) {
      const year = await button.innerText();
      await button.click();
      frame.push(await waitUntil(() => page.evaluate(visibleFrame), (w) => w.year === year && w.image === (year !== heldYear) && w.dashed === !w.image, { label: `${year}の枠` }));
    }
    return { frame, horizontalOverflow: await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth) };
  };
  let letThrough = () => {};
  CASES.push(withFakeLand(createToyosu(), {
    name: "深掘りの空中写真: 遅れて届いた絵は、届いてから写真の枠になる",
    path: "/about", origin: NEXT_BASE, viewport: SP,
    setup: async (page) => {
      await page.addInitScript(() => document.addEventListener("load", ({ target }) => { if (target.tagName === "IMG") target.dataset.arrived = ""; }, true));
      const signal = new Promise((ok) => { letThrough = ok; });
      return page.route(/\/xyz\/fake-photo-1974\//, async (route) => { await signal; await route.fallback(); });
    },
    async check(page, _requests, replies) {
      const drawn = await watchDrawn(page, readFrameDrawn);
      await openDeep(page, replies);
      const before = (await inspectYears(page, "1974–78")).frame.filter((w) => !w.image);
      must(before.length === 1 && before[0].dashed && !before[0].windowText,
        `待つあいだの枠が「絵の無い枠」1 つでない: ${JSON.stringify(before)}`);
      await page.locator(".photo__era", { hasText: before[0].year }).click();
      must(await page.locator("#photoThen.frame--none").count() === 1, "待つあいだに、写真の枠になっている");
      letThrough();
      await waitFor(page, () => !document.querySelector("#photoThen.frame--none"), "遅れて届く絵の枠");
      const after = await inspectYears(page);
      must(after.frame.length === 9, `枠が 9（明治期・7 年代・現在）でない: ${after.frame.length}`);
      verifyFrame(after);
      const years = after.frame.map(({ year }) => year);
      await drawn.check("年代を替える間の枠", sameOnceShown((now) => {
        must(years.includes(now.year), `年代に無い年: ${now.year}`);
        must(now.year === now.pressed, `押した年代と、枠の年が違う: ${now.pressed} ／ ${now.year}`);
        must(now.buttons === 9, `年代のボタンが 9 つでない: ${now.buttons}`);
        // 絵が届くまでは、絵の無い枠で、字も無い。届いたら、終わりと同じ
        if (!(now.dashed && !now.windowText && !now.arrived)) verifyFrame({ frame: [now], horizontalOverflow: now.horizontalOverflow });
        else must(now.horizontalOverflow <= 0, `横に ${now.horizontalOverflow}px あふれている`);
      }));
      return `${before[0].year}: 待つあいだは破線、届いたら写真の枠`;
    },
  }));

  // **真ん中の印が、その地点の画素に重なること**（2026-12-29）。
  //   **絵を px で置いていたので、窓が 160px でない幅では印がずれていた**
  //     （実測: 幅 320 で縦横とも 37.5px）。**文は「真ん中の点がこの地点です」と言っていた。**
  // **地点の画素は、住所の緯度・経度と絵の URL から、ここで計算する**（画面の印付けを借りない）。
  // **1 度ひらいて、幅だけを変えていく**（回転や窓の大きさを変えたときも合うこと）。
  // **写真を読めないと枠が 2 つに減り、窓は 160px より大きくなる。**そちらも見る。
  const markOffset = ([worldX, worldY]) => {   // 段 0 のタイルの位置。段 z では 2 の z 乗倍
    const pressed = document.querySelector('.photo__era[aria-pressed="true"]')?.textContent, buttons = document.querySelectorAll(".photo__era").length;
    return { pressed, buttons, frame: [...document.querySelectorAll(".frame")].filter((f) => f.checkVisibility() && f.querySelector("img")).map((f) => {
      const win = f.querySelector(".frame__win"), w = win.getBoundingClientRect();
      const mark = getComputedStyle(win, "::after"), motion = new DOMMatrix(mark.transform);
      const edge = mark.boxSizing === "border-box" ? 0 : 2 * parseFloat(mark.borderLeftWidth);
      const markX = w.left + win.clientLeft + parseFloat(mark.left) + motion.e + (parseFloat(mark.width) + edge) / 2;
      const markY = w.top + win.clientTop + parseFloat(mark.top) + motion.f + (parseFloat(mark.height) + edge) / 2;
      const imageList = [...f.querySelectorAll("img")].map((i) => {
        const [z, x, y] = i.src.match(/\/(\d+)\/(\d+)\/(\d+)\.\w+$/).slice(1).map(Number);
        return { i, z, r: i.getBoundingClientRect(), u: worldX * 2 ** z - x, v: worldY * 2 ** z - y };
      });
      const point = imageList.find((e) => e.u >= 0 && e.u < 1 && e.v >= 0 && e.v < 1);
      return { year: f.querySelector(".frame__y").textContent.trim(),
        x: markX - (point.r.left + point.u * point.r.width), y: markY - (point.r.top + point.v * point.r.height),
        // 窓に写っている広さ（縮尺が違っても比べられるよう、地球 1 周に対する割合）
        area: win.clientWidth / point.r.width / 2 ** point.z,
        marking: f.querySelectorAll("img[data-point]").length === 1 && point.i.hasAttribute("data-point"),
        fillsUp: Math.min(...imageList.map((e) => e.r.left)) <= w.left + 1 && Math.max(...imageList.map((e) => e.r.right)) >= w.right - 1
          && Math.min(...imageList.map((e) => e.r.top)) <= w.top + 1 && Math.max(...imageList.map((e) => e.r.bottom)) >= w.bottom - 1 };
    }) };
  };
  for (const [name, frameCount, photos] of [
    ["9 つの枠", 9, "ok"],
    ["写真を読めず 2 つに減った枠", 2, { error: "noConnection" }],
  ]) CASES.push(withFakeLand(createToyosu({ photos }), {
    name: `深掘りの空中写真: 真ん中の印が、どの幅でもその地点に重なる（${name}）`,
    path: "/about", origin: NEXT_BASE, viewport: { width: 320, height: 667 },
    async check(page, _requests, replies) {
      const [lat, lon] = TOYOSU.slice(3).split(",").map(Number), worldPosition = tilePosition(lon, lat, 0);
      const drawn = await watchDrawn(page, markOffset, worldPosition);
      await openDeep(page, replies);
      const max = [];
      let previousArea = null, previousCount = null;
      const verifyMark = (width, w) => {
        must(Math.abs(w.x) <= 2 && Math.abs(w.y) <= 2,
          `幅 ${width}: ${w.year}の印が、その地点から横 ${w.x.toFixed(1)}px・縦 ${w.y.toFixed(1)}px ずれている`);
        must(w.marking, `幅 ${width}: ${w.year}で、その地点の 1 枚に data-point が付いていない`);
        must(w.fillsUp, `幅 ${width}: ${w.year}の窓に、絵の無い端がある`);
        previousArea ??= w.area;
        must(Math.abs(w.area / previousArea - 1) < 0.02, `幅 ${width}: ${w.year}だけ、写っている広さが違う`);
      };
      for (const width of [320, 360, 390, 430, 667, 1280]) {
        await page.setViewportSize({ width, height: 667 });
        await replies.waitForEnd();
        const perYear = new Map();
        const click = await page.locator(".photo__era:visible").all();
        let count = 0;   // 同時に見えている枠の数
        for (const b of click.length ? click : [null]) {
          await b?.click();
          const { frame } = await page.evaluate(markOffset, worldPosition);
          count = frame.length;
          for (const w of frame) perYear.set(w.year, w);
        }
        const r = [...perYear.values()];
        must(r.length === frameCount, `幅 ${width}: 絵の枠が ${frameCount} でない: ${r.length}`);
        for (const w of r) verifyMark(width, w);
        const isRightCount = (now) => now.frame.length === count || now.frame.length === previousCount;   // 幅を替える前の姿も入る
        await drawn.check(`幅 ${width}`, sameOnceShown((now) => {
          must(isRightCount(now), `見えている枠の数が違う: ${now.frame.length}`);
          for (const w of now.frame) verifyMark(width, w);
          // 枠は、年代を押しきってから数える。途中は、ボタンの数で見る。左の枠は、押した年代
          must(now.buttons === frameCount && now.frame[0].year === now.pressed, `ボタンの数か、左の枠の年が違う: ${JSON.stringify(now)}`);
        }, (now) => previousCount === null && !now.frame.length));
        previousCount = count;
        max.push(`${width}: ${Math.max(...r.flatMap((w) => [Math.abs(w.x), Math.abs(w.y)])).toFixed(1)}px`);
      }
      return `いちばん大きいずれ ${max.join(" ／ ")}`;
    },
  }));
}
