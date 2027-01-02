// 地図画面の、検索の検査。候補の出方と、選んだあとの動きを見る。
import { NEXT_BASE, must, pressTwice } from "../lib.mjs";
import { belowMark } from "../lib-map.mjs";
import { TOYOSU, SP, waitFor, waitAnswer, PC } from "../lib-page.mjs";
import { LANDFORM, createPlace } from "../fake/land.mjs";
import { withFakeLand } from "../fake/open.mjs";
import { waitUntil } from "../wait-until.mjs";

export const CASES = [];

CASES.push({
  // **検索の候補は、どの柱よりも前に出る。**
  //   **実際に踏んだ**（2026-08-29。Owner が実機で見つけた）:
  //   **広い幅で保存した場所の柱（z-index 20）を立てたとき、候補が柱の裏に入った。**
  //   **1 つ目を触ると柱の見出しが返ってきて、押せなかった。**
  // **検索は「どこを見るか」を決める操作。****覆われると先へ進めない。**
  //
  // **重なりを見るだけでは足りない。****重なってよい**（前に出ていれば押せる）。
  //   **実際に触って、候補が返ってくるかを見る。**
  name: "検索の候補が、下の帯に覆われない",
  path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport: SP,
  // **外へ出る**（地理院の住所検索）。**`--group=search` の側に置く**
  dep: "search",
  async check(page) {
    await waitAnswer(page);
    // **相手が変わった**（2026-09-01）。**前は「保存した場所の柱」**（地図の上の板）。
    //   **板は廃止した。****代わりに、下の帯を高さに関係なく常設した。**
    //   **帯は `z-index:70` で、候補（検索欄の一覧）より前に出る。****覆えば押せない。**
    // **重なりを見るだけでは足りない。****重なってよい**（前に出ていれば押せる）。
    //   **実際に触って、候補が返ってくるかを見る。**
    await waitFor(page, () => { const t = document.querySelector(".tabs"); return t && t.checkVisibility(); },
      "下の帯");
    await page.locator("#q").fill("豊洲");
    await page.locator("#q").press("Enter");
    await waitFor(page, () => document.querySelectorAll(".search-box__item").length > 0, "検索の候補");

    // **候補が並べ替えられていること**（2026-09-01。`docs/adr/0080`）。
    //   **地理院の住所検索は関連度で返さない。****都道府県コードの昇順（北→南）で返る。**
    //   **実測（2026-09-01）**: 「豊洲」の先頭は **青森県八戸市豊洲**。
    //     「新宿」は東京都新宿区が **12 番目**で、**先頭 8 件に入らない**（画面に出ない）。
    //   **β 版が実測で直した不具合が、v0.1.0 で戻っていた。**
    //
    // **並びの規則そのものは静的検査が見る**（`test/search-check.mjs` の 42 語）。
    //   **ここが見るのは、その規則が本番の画面まで届いているか。**
    //   **字を書き写さない。****「打った語と同じ市区町村が、1 番目に来ること」で見る。**
    {
      const head = await page.evaluate(() =>
        document.querySelector(".search-box__item")?.textContent.trim() ?? "");
      must(head.includes("豊洲"), `候補の 1 番目に「豊洲」が無い: ${head}`);
      must(!/^青森|^北海道|^岩手|^宮城/.test(head),
        `候補が並べ替えられていない（応答のまま北から出ている）: ${head}`);
    }
    const r = await page.evaluate(() => {
      const hits = document.querySelector(".search-box__list");
      const finalOne = [...hits.children].pop();
      const b = finalOne.getBoundingClientRect();
      const top = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2);
      const tabs = document.querySelector(".tabs").getBoundingClientRect();
      const hr = hits.getBoundingClientRect();
      return {
        total: hits.children.length,
        pressable: !!(top && finalOne.contains(top)),
        isCovering: top ? (top.closest(".tabs") ? "帯" : null) : "何も無い",
        candidatesBottom: Math.round(hr.bottom), bandTop: Math.round(tabs.top),
        onScreen: Math.round(hr.bottom) <= Math.round(tabs.top),
      };
    });
    must(r.total > 0, "候補が出ていない（⚠ この検査が何も見ていない）");
    // **いちばん下の候補が押せること。****帯に覆われると、ここが返ってこない。**
    must(r.pressable, `いちばん下の候補が押せない（⚠ ${r.isCovering ?? "別のもの"}が前に出ている）`);
    return `候補 ${r.total} 件・いちばん下も押せる・候補の下端 ${r.candidatesBottom} ／ 帯の上端 ${r.bandTop}`;
  },
});

// 作り物の場所と、住所検索の返事
const HERE_AT = { lat: 35.6553, lon: 139.9 }, FOUND_AT = { lat: 35.6553, lon: 140.0 }, LAND = { artificialLandform: "absent", coarseLandform: "absent", landCover: "absent", photos: "absent", elevation: 3 };
const PLACES = [createPlace("はじめの場所", "35.6553,139.7967", { ...LAND, landform: LANDFORM.terrace }), createPlace("いまいる場所", `${HERE_AT.lat},${HERE_AT.lon}`, { ...LAND, landform: LANDFORM.floodPlain }), createPlace("検索した場所", `${FOUND_AT.lat},${FOUND_AT.lon}`, { ...LAND, landform: LANDFORM.formerWater })];
const UNREAD_FIRST = [createPlace("はじめの場所", "35.6553,139.7967", { ...LAND, landform: { error: "timeout" } }), ...PLACES.slice(1)];
const toAddress = (title) => ({ title, type: "address", cityCode: "13108", point: FOUND_AT });
const ADDRESSES = { "金沢": [toAddress("金沢町")], "古町": [toAddress("古町一丁目"), toAddress("古町二丁目")], "新町": [toAddress("新町")], "無い町": [], "別の無い町": [], "読めない町": { error: "serverError", status: 503 } };

// **検索の候補を押したら、窓の字も、選んだ場所になること**（2026-09-06。Owner が見つけた）。
//
// **実測（2026-09-06・本番 `4a2188c`）**: **「静岡市」と打って「静岡市役所」を選んでも、
//   窓は「静岡市」のままだった。****地図だけが市役所へ動いていた。**
// **何が困るか**: **もう一度 Enter を押すと、窓の字は打った字なので、
//   選んだはずの場所ではなく、8 件の一覧へ戻る。**
//
// **住所検索の答えは、作り物。通るのは製品の道**（送信 → 並べ替え → 候補を押す）。
CASES.push(withFakeLand({ places: PLACES, addresses: ADDRESSES }, {
  name: "検索の候補を押したら、⚠ 窓の字も選んだ場所になる",
  path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport: SP,
  async check(page, _requests, replies) {
    await replies.waitForEnd();
    await page.fill("#q", "古町"); await page.press("#q", "Enter"); await replies.waitForEnd();
    const candidate = page.locator(".search-box__item").first(), label = (await candidate.innerText()).trim();
    must(label !== "古町", "打った字と違う候補が無い（この検査が何も見ていない）");
    await candidate.click(); await replies.waitForEnd();
    const typed = await page.inputValue("#q");
    must(typed === label, `候補を押したのに、窓の字が変わっていない: 窓「${typed}」／ 押したのは「${label}」`);
    must(!await page.isVisible(".search-box__list"), "候補の一覧が開いたまま");
    return `「古町」→「${label}」を押す → 窓も「${typed}」`;
  },
}));

// 候補は、押すと消える。続けて押した 2 度目が、下の地図に当たって、選んだ場所から動いてはいけない
CASES.push(withFakeLand({ places: PLACES, addresses: ADDRESSES }, {
  name: "いちばん上の候補をすばやく 2 度押しても、選んだ場所のまま。あとから同じ所を押せば動く", path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport: SP, hasTouch: true,
  async check(page, _requests, replies) {
    await replies.waitForEnd();
    await page.fill("#q", "金沢"); await page.press("#q", "Enter"); await replies.waitForEnd();
    const box = await page.locator(".search-box__item").first().boundingBox(), at = [box.x + 60, box.y + box.height / 2];
    const place = () => page.evaluate(() => new URL(document.getElementById("deepLink").href).searchParams.get("ll"));
    await pressTwice(page, at, at, { isFinger: true, waitBetween: () => page.waitForFunction(([x, y]) => document.elementFromPoint(x, y)?.closest("#map") && document.activeElement.id !== "q", at) });
    await replies.waitForEnd();
    const chosen = await place();
    must(chosen === "35.65530,140.00000", `2 度目の押しで、選んだ場所から動いた: ${chosen}`);
    await pressTwice(page, [at[0], at[1] + 100], at, { isFinger: true }); await replies.waitForEnd();
    must(await place() !== chosen, "あとから押しても動かない（この検査が何も見ていない）");
    return chosen;
  },
}));

// 候補を開いたまま地図を押すと、候補が閉じること。残ると、押した先の答えの上に、前の検索の候補がかぶさる。
//   検索のすぐあとは、欄に入力の印が残っている。指の 1 回目は、文字盤を閉じるための押しなので、場所は動かない。マウスには文字盤が無い
for (const [name, viewport, hasTouch, isFocused] of [["指。検索のすぐあとは、1 回目で候補と文字盤が閉じ、2 回目で動く", SP, true, true], ["指。文字盤を閉じたあとは、1 回目で動く", SP, true, false], ["マウス。検索のすぐあとも、1 回目で動く", PC, false, true]]) CASES.push(withFakeLand({ places: PLACES, addresses: ADDRESSES }, {
  name: `検索の候補が開いているときに地図を押すと、候補が閉じる（${name}）`,
  path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport, hasTouch,
  async check(page, _requests, replies) {
    await replies.waitForEnd();
    const countAsked = () => replies.countAsked("landform.findAt"), asksPerPlace = countAsked();   // 1 か所を調べるのに、地形を頼む数
    must(asksPerPlace > 0, "初めの場所を調べていない（この検査が何も見ていない）");
    // 候補にも、印にも、ボタンにも当たらない地図の上。dx, dy は「ここ」から
    const findSpot = (sides) => page.evaluate((sides) => { const me = document.querySelector("#map .me").getBoundingClientRect(), x = me.x + me.width / 2, y = me.y + me.height / 2;
      const isGround = (x, y) => { const e = document.elementFromPoint(x, y); return !!e?.closest("#map") && !e.closest("button,details,a"); };
      for (const dx of sides) for (let dy = 60; dy > -140; dy -= 10) if ([[0, 0], [20, 0], [-20, 0], [0, 20], [0, -20]].every(([a, b]) => isGround(x + dx + a, y + dy + b))) return { x: x + dx, y: y + dy, dx, dy };
      return null; }, sides);
    const pressMap = async (caseName, isMoving, sides = [-90, 90, -120, 120]) => {
      const spot = await findSpot(sides), before = await belowMark(page), count = countAsked();
      must(spot, "押せる地図が無い（この検査が何も見ていない）");
      await (hasTouch ? page.touchscreen.tap(spot.x, spot.y) : page.mouse.click(spot.x, spot.y));
      must(!await page.isVisible(".search-box__list"), `${caseName}: 地図を押しても、候補が開いたまま`);
      await replies.waitForEnd();
      const after = await belowMark(page), moved = [after.px - before.px, after.py - before.py], wanted = isMoving ? [spot.dx, spot.dy] : [0, 0];
      must(moved.every((v, i) => Math.abs(v - wanted[i]) < 2), `${caseName}: ${moved.map((v) => v.toFixed(0))}px 動いた（${wanted.map((v) => v.toFixed(0))}px のはず）`);
      must(countAsked() - count === (isMoving ? asksPerPlace : 0), `${caseName}: 地形を頼んだ数が ${countAsked() - count}（1 か所なら ${asksPerPlace}）`);
      must(!await page.isVisible(".search-box__list"), `${caseName}: 候補がまた開いた`);
    };
    await page.fill("#q", "金沢"); await page.press("#q", "Enter"); await replies.waitForEnd();
    must(await page.isVisible(".search-box__item"), "検索の候補が出ていない");
    if (!isFocused) await page.evaluate(() => document.getElementById("q").blur());
    must(await page.evaluate(() => document.activeElement.id === "q") === isFocused, "入力の印の形が、見たい形でない（この検査が何も見ていない）");
    // 1 回目は「ここ」の右、2 回目は左。近い所をすぐに押すと、続けて 2 回押したことになり、2 回目を受けない
    if (hasTouch && isFocused) await pressMap("1 回目", false, [90, 120]);
    await pressMap(...(hasTouch && isFocused ? ["2 回目", true, [-90, -120]] : ["1 回目", true]));
    must(replies.countAsked("addresses") === 1, `住所検索を頼み直した: ${replies.countAsked("addresses")} 回`);
    return "候補が閉じ、押した所へ動き、調べるのは 1 回";
  },
}));

// 見つからないことは、画面に出さず、読み上げだけで言う。読めなかったことは、検索欄のすぐ下の 1 行で言う
const NOT_FOUND = "その名前では見つかりませんでした";
const watchVoice = (page) => page.evaluate(() => { const spoken = window.spoken = []; new MutationObserver((changes) => { for (const { addedNodes } of changes) for (const node of addedNodes) spoken.push(node.textContent); }).observe(document.getElementById("voice"), { childList: true }); });
const countNotFound = (page) => page.evaluate((text) => window.spoken.filter((one) => one === text).length, NOT_FOUND);
for (const viewport of [{ width: 390, height: 844 }, { width: 1280, height: 800 }]) CASES.push(withFakeLand({ places: PLACES, addresses: ADDRESSES }, {
  name: `検索で見つからないことは、画面に出さず、読み上げだけで言う。候補は、検索欄に重ならない（幅 ${viewport.width}）`, path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport,
  async check(page, _requests, replies) {
    await waitAnswer(page); await replies.waitForEnd(); await watchVoice(page);
    const search = async (word) => { await page.fill("#q", word); await page.press("#q", "Enter"); await replies.waitForEnd(); };
    const shown = () => page.evaluate(() => { const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT), texts = [], voice = document.getElementById("voice");
      while (walker.nextNode()) { const { parentElement: owner, data } = walker.currentNode; if (!voice.contains(owner) && owner.checkVisibility({ visibilityProperty: true }) && data.trim()) texts.push(data.trim()); } return texts; });
    const before = await shown(); await search("無い町"); const after = await shown();
    must(await countNotFound(page) === 1, `読み上げの口に、見つからないことが 1 回だけ入っていない: ${await countNotFound(page)} 回`);
    must(JSON.stringify(after) === JSON.stringify(before), `見つからないだけで、画面の字が替わった: ${after.filter((text) => !before.includes(text)).join("・")}`);
    await search("古町");
    const { top, bottom, count } = await page.evaluate(() => ({ count: document.querySelectorAll(".search-box__item").length, top: document.querySelector(".search-box__list").getBoundingClientRect().top, bottom: document.getElementById("q").getBoundingClientRect().bottom }));
    must(count === 2 && top >= bottom, `候補が出ていないか、検索欄に重なる: ${count} 件・候補の上端 ${top}・欄の下端 ${bottom}`);
    return `欄の ${(top - bottom).toFixed()}px 下`;
  },
}));

// 読めなかった 1 行は長い。字を大きくして折れても、欄の下に、全部読める形で出る
CASES.push(withFakeLand({ places: PLACES, addresses: ADDRESSES }, {
  name: "検索を読めなかった 1 行が、字 200% でも、折れて全部読める（幅 390）", path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport: SP,
  setup: (page) => page.addInitScript(() => addEventListener("DOMContentLoaded", () => { document.documentElement.style.fontSize = "200%"; })),
  async check(page, _requests, replies) {
    await waitAnswer(page); await replies.waitForEnd();
    await page.fill("#q", "読めない町"); await page.press("#q", "Enter"); await replies.waitForEnd();
    const r = await page.evaluate(() => { const line = document.querySelector(".search-box__message"), box = line.getBoundingClientRect(), text = document.createRange(); text.selectNodeContents(line);
      return { text: line.textContent, rows: new Set([...text.getClientRects()].map(({ top }) => Math.round(top))).size, isInside: box.left >= 0 && box.right <= innerWidth && box.bottom <= innerHeight && line.scrollWidth <= line.clientWidth && line.scrollHeight <= line.clientHeight,
        gap: box.top - document.getElementById("q").getBoundingClientRect().bottom, overflow: document.documentElement.scrollWidth - innerWidth }; });
    must(r.text && r.rows > 1, `1 行が出ていないか、折れていない（この検査が何も見ていない）: ${JSON.stringify(r)}`);
    must(r.isInside && r.gap >= 0 && r.overflow <= 0, `はみ出すか、欄に重なる: ${JSON.stringify(r)}`);
    return `${r.rows} 行に折れる`;
  },
}));

// 検索と現在地を待つあいだに、別のことをしたとき。あとからしたほうに従い、前の返事では、地図も候補も断りも動かない。
//   現在地と住所検索の返事は、こちらで合図するまで届かない。3 つの組は、場所の名乗り、1 行の字、検索欄の下（読めないわけか、候補の数）。その次の列は、はじめから順に出た 1 行の字で、途中で一瞬だけ出た字も入る。見つからないと読み上げる回数は、書かなければ 0
const START = "まずは東京・豊洲", CHOSEN = "地図から選んだ場所", HERE = "いまいる場所";
const WAITING = "いまいる場所を調べています", FAILED = "現在地を取得できませんでした。", NO_HERE = `${FAILED}東京・豊洲を表示しています`, GUIDE = "地図を動かすと、その場所を調べます", LATER = "少し待って、もう一度お試しください", UNREAD = "住所を、うまく読み込めませんでした。時間をおいて、もう一度検索してください";
const SCENES = [
  ["前の検索の返事が遅れて届いても、いまの検索の候補のまま", async (go) => { await go.hold({ query: "古町" }); await go.search("古町"); await go.see([START, GUIDE, 0]); await go.search("新町"); await go.see([START, GUIDE, 1]); await go.release(); }, [START, GUIDE, 1], [GUIDE]],
  ["検索の返事を待つあいだに欄を書き替えると、候補は出ない", async (go) => { await go.hold(); await go.search("古町"); await go.type("別の字"); await go.release(); }, [START, GUIDE, 0], [GUIDE]],
  ["検索の返事を待つあいだに、変換を確定した合図が同じ字のまま届いても、候補は出る", async (go) => { await go.hold(); await go.search("古町"); await go.type("古町"); await go.release(); }, [START, GUIDE, 2], [GUIDE]],
  ["検索の返事を待つあいだに欄を空にして、同じ字を打ち直しても、候補は出ない", async (go) => { await go.hold(); await go.search("古町"); await go.type(""); await go.type("古町"); await go.release(); }, [START, GUIDE, 0], [GUIDE]],
  ["検索の返事を待つあいだに欄の外を押しても、候補は出る。出たあとに押すと、閉じる", async (go) => { await go.hold(); await go.search("古町"); await go.pressBar(); await go.release(); await go.see([START, GUIDE, 2]); await go.pressBar(); }, [START, GUIDE, 0], [GUIDE]],
  ["検索を読めないと、欄の下でそう言い、打ち直すと消える", async (go) => { await go.search("読めない町"); await go.see([START, GUIDE, UNREAD]); await go.type("別の字"); }, [START, GUIDE, 0], [GUIDE]],
  ["候補が出ているときに現在地を押すと、候補が閉じる", async (go) => { await go.search("金沢"); await go.see([START, GUIDE, 1]); await go.askHere(); await go.see([START, WAITING, 0]); await go.arrive(0); }, [HERE, "", 0], [GUIDE, WAITING, ""]],
  ["検索の返事を待つあいだに地図を押すと、候補は出ない", async (go) => { await go.hold(); await go.search("金沢"); await go.tap(); await go.see([CHOSEN, "", 0]); await go.release(); }, [CHOSEN, "", 0], [GUIDE, ""]],
  ["検索の返事を待つあいだに地図を押すと、見つからない断りは出ない", async (go) => { await go.hold(); await go.search("無い町"); await go.tap(); await go.see([CHOSEN, "", 0]); await go.release(); }, [CHOSEN, "", 0], [GUIDE, ""]],
  ["検索の返事を待つあいだに「ここ」の印を押すと、候補は出ない", async (go) => { await go.hold(); await go.search("金沢"); await go.tap(0, 0); await go.release(); }, [START, "", 0], [GUIDE, ""]],
  ["検索の返事を待つあいだに現在地を押すと、候補は開かない", async (go) => { await go.hold(); await go.search("金沢"); await go.askHere(); await go.release(); await go.see([START, WAITING, 0]); await go.arrive(0); }, [HERE, "", 0], [GUIDE, WAITING, ""]],
  ["現在地を待つあいだに別の場所を押すと、あとから届いても動かない", async (go) => { await go.askHere(); await go.tap(); await go.see([CHOSEN, "", 0]); await go.arrive(0); }, [CHOSEN, "", 0], [GUIDE, WAITING, ""]],
  ["現在地を待つあいだに別の場所を押すと、取れなくても断りは出ない", async (go) => { await go.askHere(); await go.tap(); await go.see([CHOSEN, "", 0]); await go.refuse(0); }, [CHOSEN, "", 0], [GUIDE, WAITING, ""]],
  ["現在地を待つあいだに検索すると、待っている字が消え、あとから届いても動かない", async (go) => { await go.askHere(); await go.see([START, WAITING, 0]); await go.hold(); await go.search("金沢"); await go.see([START, GUIDE, 0]); await go.release(); await go.arrive(0); }, [START, GUIDE, 1], [GUIDE, WAITING, GUIDE]],
  ["引いてすぐ現在地を押すと、待っている字は届くまで残る", async (go) => { await go.drag(); await go.askHere(); await go.see([CHOSEN, WAITING, 0]); await go.arrive(0); }, [HERE, "", 0], [GUIDE, "", WAITING, ""]],
  ["引いた先の地形が読めなくても、現在地を待つ字が残る", async (go) => { go.failLand(); await go.drag(); await go.askHere(); }, [CHOSEN, WAITING, 0], [GUIDE, "", WAITING]],
  ["現在地を取れない断りは、見つからない検索をしても、出たまま", async (go) => { await go.askHere(); await go.refuse(0); await go.see([START, NO_HERE, 0]); await go.search("無い町"); await go.see([START, NO_HERE, 0]); await go.hold(); await go.search("別の無い町"); await go.see([START, NO_HERE, 0]); await go.release(); }, [START, NO_HERE, 0], [GUIDE, WAITING, NO_HERE], { notFoundCount: 2 }],
  ["現在地を続けて 2 回押すと、2 回目が届いたときだけ動く", async (go) => { await go.askHere(); await go.askHere(); await go.arrive(0); await go.see([START, WAITING, 0]); await go.arrive(1); }, [HERE, "", 0], [GUIDE, WAITING, ""]],
  ["現在地を取れなかったあと、もう一度押して届いても、前の断りは戻らない", async (go) => { await go.askHere(); await go.refuse(0); await go.see([START, NO_HERE, 0]); await go.askHere(); await go.see([START, WAITING, 0]); await go.arrive(1); }, [HERE, "", 0], [GUIDE, WAITING, NO_HERE, WAITING, ""]],
  ["現在地を取れず、もう一度押して待つあいだに別の場所を押しても、前の断りは戻らない", async (go) => { await go.askHere(); await go.refuse(0); await go.see([START, NO_HERE, 0]); await go.askHere(); await go.see([START, WAITING, 0]); await go.tap(); }, [CHOSEN, "", 0], [GUIDE, WAITING, NO_HERE, WAITING, ""]],
  ["現在地を取れない断りは、画面がそのまま返ってくると、場所の言い方も替わる", async (go) => { await go.askHere(); await go.arrive(0); await go.see([HERE, "", 0]); await go.askHere(); await go.refuse(1); await go.see([HERE, `${FAILED}いまいる場所を表示しています`, 0]); await go.returnAsIs(); }, ["現在地で選んだ場所", `${FAILED}現在地で選んだ場所を表示しています`, 0], [GUIDE, WAITING, "", WAITING, `${FAILED}いまいる場所を表示しています`, `${FAILED}現在地で選んだ場所を表示しています`]],
  ["地形を読めなかったあと、現在地が届いても、前の断りは戻らない", async (go) => { await go.see([START, LATER, 0]); await go.askHere(); await go.see([START, WAITING, 0]); await go.arrive(0); }, [HERE, "", 0], [LATER, WAITING, ""], { places: UNREAD_FIRST }],
  ["地形を読めない断りは、見つからない検索をしても、出たまま", async (go) => { go.failLand(); await go.drag(); await go.see([CHOSEN, LATER, 0]); await go.search("無い町"); await go.see([CHOSEN, LATER, 0]); }, [CHOSEN, LATER, 0], [GUIDE, "", LATER], { notFoundCount: 1 }],
];
for (const [name, act, expected, sentences, { places = PLACES, notFoundCount = 0 } = {}] of SCENES) CASES.push(withFakeLand({ places, addresses: ADDRESSES }, {
  name: `検索と現在地: ${name}`, path: "/", origin: NEXT_BASE, viewport: SP,
  setup: (page) => page.addInitScript(() => { window.asked = []; navigator.geolocation.getCurrentPosition = (done, fail) => window.asked.push({ done, fail }); }),
  async check(page, _requests, replies) {
    await waitAnswer(page); await replies.waitForEnd(); await watchVoice(page);
    await page.evaluate(() => { const say = document.getElementById("say"), drawn = window.drawn = [say.textContent];
      new MutationObserver(() => { if (say.textContent !== drawn.at(-1)) drawn.push(say.textContent); }).observe(say, { childList: true, characterData: true, subtree: true }); });
    let held = null;
    const settle = () => replies.waitForEnd({ isHeldFine: !!held });
    const look = () => page.evaluate(() => { const hits = document.querySelector(".search-box__list"), say = document.getElementById("say");
      return [document.getElementById("kickText").textContent, say.checkVisibility() ? say.textContent : "", document.querySelector(".search-box__message").textContent || (hits.hidden ? 0 : hits.children.length)]; });
    const see = async (wanted) => { await settle(); await waitUntil(look, (now) => JSON.stringify(now) === JSON.stringify(wanted), { label: `${name}（${wanted.join("・")} のはず）` }); };
    const spot = async (dx, dy) => { const me = await page.locator("#map .me").boundingBox(); return [me.x + me.width / 2 + dx, me.y + me.height / 2 + dy]; };
    await act({ see,
      hold: (only) => { held = replies.hold("addresses", only); }, release: async () => { held.release(); held = null; await settle(); },
      failLand: () => replies.failOnce("landform.findAt", "timeout"),
      search: async (word) => { await page.fill("#q", word); await page.press("#q", "Enter"); },
      type: (word) => page.evaluate((word) => { const q = document.getElementById("q"); q.value = word; q.dispatchEvent(new InputEvent("input", { bubbles: true })); }, word),
      askHere: () => page.locator("#here").press("Enter"),   // 狭い幅では、候補がこのボタンに重なる
      pressBar: async () => { const { x, y, height } = await page.locator("header.brand").boundingBox(); await page.mouse.click(x + 2, y + height / 2); },   // 上の帯の端。何も起きない所
      arrive: (i) => page.evaluate(([i, at]) => window.asked[i].done({ coords: { latitude: at.lat, longitude: at.lon } }), [i, HERE_AT]),
      refuse: (i) => page.evaluate((i) => window.asked[i].fail({ code: 1 }), i),
      returnAsIs: () => page.evaluate(() => { dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })); }),   // 本物の「戻る」では、画面がそのまま返らない
      tap: async (dx = -90, dy = 40) => page.mouse.click(...await spot(dx, dy)),
      drag: async () => { const [x, y] = await spot(-60, -80); await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + 60, y, { steps: 3 }); await page.mouse.move(x + 120, y, { steps: 3 }); await page.mouse.up(); },
    });
    await see(expected);
    const drawn = await page.evaluate(() => window.drawn);
    must(JSON.stringify(drawn) === JSON.stringify(sentences), `出た字の順が違う: ${drawn.map((s) => s || "（無し）").join(" → ")}`);
    must(await countNotFound(page) === notFoundCount, `見つからないと、${await countNotFound(page)} 回読み上げた（${notFoundCount} 回のはず）`);
    return expected.filter(Boolean).join("・");
  },
}));
