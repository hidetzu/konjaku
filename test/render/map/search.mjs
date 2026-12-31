// 地図画面の、検索の検査。候補の出方と、選んだあとの動きを見る。
import { NEXT_BASE, must } from "../lib.mjs";
import { belowMark, answerCatchesUp } from "../lib-map.mjs";
import { TOYOSU, SP, waitFor, waitAnswer, PC } from "../lib-page.mjs";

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
    //   **帯は `z-index:70` で、候補（`#hits`）より前に出る。****覆えば押せない。**
    // **重なりを見るだけでは足りない。****重なってよい**（前に出ていれば押せる）。
    //   **実際に触って、候補が返ってくるかを見る。**
    await waitFor(page, () => { const t = document.querySelector(".tabs"); return t && t.checkVisibility(); },
      "下の帯");
    await page.locator("#q").fill("豊洲");
    await page.locator("#q").press("Enter");
    await waitFor(page, () => document.querySelectorAll("#hits li").length > 0, "検索の候補");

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
        document.querySelector("#hits button")?.textContent.trim() ?? "");
      must(head.includes("豊洲"), `候補の 1 番目に「豊洲」が無い: ${head}`);
      must(!/^青森|^北海道|^岩手|^宮城/.test(head),
        `候補が並べ替えられていない（応答のまま北から出ている）: ${head}`);
    }
    const r = await page.evaluate(() => {
      const hits = document.getElementById("hits");
      const finalOne = [...hits.querySelectorAll("button")].pop();
      const b = finalOne.getBoundingClientRect();
      const top = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2);
      const tabs = document.querySelector(".tabs").getBoundingClientRect();
      const hr = hits.getBoundingClientRect();
      return {
        total: hits.querySelectorAll("li").length,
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

// **検索の候補を押したら、窓の字も、選んだ場所になること**（2026-09-06。Owner が見つけた）。
//
// **実測（2026-09-06・本番 `4a2188c`）**: **「静岡市」と打って「静岡市役所」を選んでも、
//   窓は「静岡市」のままだった。****地図だけが市役所へ動いていた。**
// **何が困るか**: **もう一度 Enter を押すと、窓の字は打った字なので、
//   選んだはずの場所ではなく、8 件の一覧へ戻る。**
//
// **住所検索の答えは、こちらで作る**（外の相手がいま何を返すかを主張しない。`CLAUDE.md` §9）。
//   **通るのは製品の道**（送信 → 並べ替え → 候補を押す）。**中の変数は触らない。**
CASES.push({
  name: "検索の候補を押したら、⚠ 窓の字も選んだ場所になる",
  path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport: SP,
  async check(page) {
    await waitAnswer(page);
    await page.route("**/address-search/AddressSearch**", (route) => route.fulfill({
      status: 200, contentType: "application/json",
      body: JSON.stringify([
        { geometry: { type: "Point", coordinates: [138.3831, 34.9756] },
          properties: { title: "静岡県静岡市", dataSource: "1", addressCode: "22100" } },
        { geometry: { type: "Point", coordinates: [138.3830, 34.9757] },
          properties: { title: "静岡市役所", dataSource: "1", addressCode: "22100" } },
      ]),
    }));
    await page.fill("#q", "静岡市");
    await page.press("#q", "Enter");
    await page.waitForFunction(() => document.querySelectorAll("#hits button").length > 1,
      null, { timeout: 30000 })
      .catch(() => { throw new Error("検索の候補が 2 件出ない"); });
    // **打った字と違う候補を選ぶ**（同じ字だと、直っていなくても通る）
    const candidates = await page.evaluate(() =>
      [...document.querySelectorAll("#hits button")].map((b) => b.textContent.trim()));
    const typed = await page.inputValue("#q");
    const i = candidates.findIndex((t) => t !== typed);
    must(i >= 0, `打った字と違う候補が無い: ${candidates.join(" / ")}`);
    await page.click(`#hits button[data-i="${i}"]`);
    await page.waitForTimeout(1200);
    const r = await page.evaluate(() => ({
      frameBox: document.getElementById("q").value,
      candidatesClosed: document.getElementById("hits").hidden,
    }));
    must(r.frameBox === candidates[i],
      `候補を押したのに、窓の字が変わっていない: 窓「${r.frameBox}」／ 押したのは「${candidates[i]}」`);
    must(r.candidatesClosed, "候補の一覧が開いたまま");
    return `「${typed}」→ 候補 ${candidates.length} 件 →「${candidates[i]}」を押す → 窓も「${r.frameBox}」`;
  },
});

// 候補を開いたまま地図を押すと、候補が閉じること。残ると、押した先の答えの上に、前の検索の候補がかぶさる。
//   検索のすぐあとは、欄に入力の印が残っている。指の 1 回目は、文字盤を閉じるための押しなので、場所は動かない。マウスには文字盤が無い
for (const [name, viewport, hasTouch, isFocused] of [["指。検索のすぐあとは、1 回目で候補と文字盤が閉じ、2 回目で動く", SP, true, true], ["指。文字盤を閉じたあとは、1 回目で動く", SP, true, false], ["マウス。検索のすぐあとも、1 回目で動く", PC, false, true]]) CASES.push({
  name: `検索の候補が開いているときに地図を押すと、候補が閉じる（${name}）`,
  path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport, hasTouch,
  async setup(page) { page.searched = 0; page.addressAsked = 0;
    page.on("request", (q) => { if (/\/api\/events$/.test(q.url()) && JSON.parse(q.postData() ?? "{}").event_type === "map_opened") page.searched++; });
    await page.route("**/address-search/AddressSearch**", (route) => { page.addressAsked++; return route.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" },
      body: JSON.stringify([{ geometry: { type: "Point", coordinates: [138.3831, 34.9756] }, properties: { title: "静岡県静岡市", addressCode: "22100" } }]) }); }); },
  async check(page) {
    await waitAnswer(page);
    // 候補にも、印にも、ボタンにも当たらない地図の上。dx, dy は「ここ」から
    const findSpot = () => page.evaluate(() => { const me = document.querySelector("#map .me").getBoundingClientRect(), x = me.x + me.width / 2, y = me.y + me.height / 2;
      const isGround = (x, y) => { const e = document.elementFromPoint(x, y); return !!e?.closest("#map") && !e.closest("button,details,a"); };
      for (const dx of [-90, 90, -120, 120]) for (let dy = 60; dy > -140; dy -= 10) if ([[0, 0], [20, 0], [-20, 0], [0, 20], [0, -20]].every(([a, b]) => isGround(x + dx + a, y + dy + b))) return { x: x + dx, y: y + dy, dx, dy };
      return null; });
    const pressMap = async (caseName, isMoving) => {
      const spot = await findSpot(), before = await belowMark(page), count = page.searched;
      must(spot, "押せる地図が無い（この検査が何も見ていない）");
      await (hasTouch ? page.touchscreen.tap(spot.x, spot.y) : page.mouse.click(spot.x, spot.y));
      must(!await page.isVisible("#hits"), `${caseName}: 地図を押しても、候補が開いたまま`);
      if (isMoving) await answerCatchesUp(page);
      await page.waitForTimeout(700);
      const after = await belowMark(page), moved = [after.px - before.px, after.py - before.py], wanted = isMoving ? [spot.dx, spot.dy] : [0, 0];
      must(moved.every((v, i) => Math.abs(v - wanted[i]) < 2), `${caseName}: ${moved.map((v) => v.toFixed(0))}px 動いた（${wanted.map((v) => v.toFixed(0))}px のはず）`);
      must(page.searched - count === (isMoving ? 1 : 0), `${caseName}: ${page.searched - count} 回調べた`);
      must(!await page.isVisible("#hits"), `${caseName}: 候補がまた開いた`);
    };
    await page.fill("#q", "静岡市"); await page.press("#q", "Enter");
    await waitFor(page, () => !document.getElementById("hits").hidden && document.querySelector("#hits button"), "検索の候補");
    if (!isFocused) await page.evaluate(() => document.getElementById("q").blur());
    must(await page.evaluate(() => document.activeElement.id === "q") === isFocused, "入力の印の形が、見たい形でない（この検査が何も見ていない）");
    if (hasTouch && isFocused) await pressMap("1 回目", false);
    await pressMap(hasTouch && isFocused ? "2 回目" : "1 回目", true);
    must(page.addressAsked === 1, `住所検索を頼み直した: ${page.addressAsked} 回`);
    return "候補が閉じ、押した所へ動き、調べるのは 1 回";
  },
});

// 前の検索の返事が遅れて届いても、いまの検索の候補と断りだけが出ること。返事はこちらで作り、合図まで止めておく。
CASES.push({
  name: "前の検索の返事が遅れて届いても、いまの検索の候補と断りだけが出る",
  path: "/", origin: NEXT_BASE, viewport: SP,
  async check(page) {
    const place = (title) => [{ geometry: { type: "Point", coordinates: [139.7016, 35.6580] }, properties: { title, addressCode: "13113" } }];
    const [oldPlace, newPlace] = ["東京都古区古町", "東京都新区新町"], found = (title) => ({ status: 200, body: place(title) }), none = { status: 200, body: [] }, broken = { status: 503, body: [] };
    let replies = {}, inOrder = [], release = null, isHeld = null, answered = {};
    await page.route("**/address-search/AddressSearch**", async (route) => {
      const word = new URL(route.request().url()).searchParams.get("q"), { status, body, isLate = word === "古町" } = inOrder.shift() ?? replies[word];
      if (isLate) await isHeld;
      await route.fulfill({ status, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify(body) });
      answered[word] = (answered[word] ?? 0) + 1;
    });
    const hold = () => { isHeld = new Promise((ok) => { release = ok; }); };
    // 503 は 1 回だけ頼み直すので、2 回返る
    const settle = async (word, count = replies[word].status === 503 ? 2 : 1) => {
      for (let i = 0; i < 200 && (answered[word] ?? 0) < count; i++) await page.waitForTimeout(25);
      must(answered[word] === count, `「${word}」の返事が ${count} 回でない: ${answered[word] ?? 0} 回`); await page.waitForTimeout(150); };
    const search = async (word) => { await page.fill("#q", word); await page.press("#q", "Enter"); };
    const look = () => page.evaluate(() => { const hits = document.getElementById("hits"), note = document.getElementById("kickNote");
      return `候補「${hits.hidden ? "" : [...hits.querySelectorAll("button")].map((b) => b.textContent.trim()).join("、")}」断り「${note.hidden ? "" : note.textContent}」`; });
    const shown = (candidates, note = "") => `候補「${candidates}」断り「${note}」`;
    const unread = "サーバが 503 を返しました", notFound = "その名前では見つかりませんでした";
    const reopen = async () => { await page.evaluate(() => sessionStorage.clear()); await page.goto(`${NEXT_BASE}/`); await waitAnswer(page); };
    const wrong = [];
    // [形, 前の返事（止めておく）, いまの返事（無ければ、欄の字を 2 つ目の字へ替えるだけ）, 出る物]
    const table = [["どちらも候補が在る", found(oldPlace), found(newPlace), shown(newPlace)], ["いまの検索が読めない", found(oldPlace), broken, shown("", unread)], ["いまの検索が 0 件", found(oldPlace), none, shown("", notFound)],
      ["前の検索が読めない", broken, found(newPlace), shown(newPlace)], ["前の検索が 0 件", none, found(newPlace), shown(newPlace)],
      ["検索のあと、欄を空にした", found(oldPlace), "", shown("")], ["検索のあと、欄を書き替えた", found(oldPlace), "別の字", shown("")]];
    for (const [name, before, now, expected] of table) {
      await reopen();
      answered = {}; replies = { "古町": before, "新町": now }; hold();
      await search("古町");
      if (typeof now === "string") await page.fill("#q", now); else { await search("新町"); await settle("新町"); must(await look() === expected, `${name}: 前の返事が届く前から違う: ${await look()}`); }
      release(); await settle("古町");
      const seen = await look(); if (seen !== expected) wrong.push(`${name}: ${seen}（${expected} のはず）`);
    }
    // 遅れなしで続けて検索する。前の断りは残らない。候補が出ることも、ここで見る
    await reopen(); answered = {}; replies = { "古町": broken, "新町": found(newPlace) }; isHeld = null;
    await search("古町"); await settle("古町"); must(await look() === shown("", unread), `読めないと言わない: ${await look()}`);
    await search("新町"); await settle("新町"); if (await look() !== shown(newPlace)) wrong.push(`前の断りが残った: ${await look()}`);
    // 変換を確定した合図が、頼んだあとに、同じ字のまま届く。返事は捨てない
    await reopen(); answered = {}; replies = { "古町": found(oldPlace) }; hold();
    await search("古町"); await page.evaluate(() => document.getElementById("q").dispatchEvent(new InputEvent("input", { bubbles: true })));
    release(); await settle("古町"); if (await look() !== shown(oldPlace)) wrong.push(`同じ字の合図のあと、候補が出ない: ${await look()}`);
    // 返事を待つあいだに同じ字をもう一度探しても、頼むのは 1 つ。それが 503 でも、頼み直した答えが出る。読めた字は、もう頼まない
    await reopen(); answered = {}; inOrder = [{ ...broken, isLate: true }, found(newPlace)]; hold();
    await search("新町"); await search("新町"); release(); await settle("新町", 2); if (await look() !== shown(newPlace)) wrong.push(`同じ字を続けて探すと、候補が出ない: ${await look()}`);
    await search("新町"); await settle("新町", 2); if (await look() !== shown(newPlace)) wrong.push(`読めた字をもう一度探すと、候補が出ない: ${await look()}`);
    // 消すのは、検索の断りだけ。現在地を使えない断りは残る
    await reopen(); replies = { "新町": found(newPlace) };
    await page.evaluate(() => Object.defineProperty(navigator, "geolocation", { configurable: true, value: { getCurrentPosition: (_, fail) => fail({ code: 1 }) } }));
    await page.click("#here"); const locationNote = await page.textContent("#kickNote"); must(locationNote, "現在地を使えない断りが出ない（この検査が何も見ていない）");
    answered = {}; await search("新町"); await settle("新町"); if (await look() !== shown(newPlace, locationNote)) wrong.push(`現在地の断りが消えた: ${await look()}`);
    // いまの検索の候補を選んだあとに、前の返事が届く
    await reopen(); answered = {}; replies = { "古町": found(oldPlace), "新町": found(newPlace) }; hold();
    await search("古町"); await search("新町"); await settle("新町"); await page.click("#hits button");
    release(); await settle("古町"); if (await page.isVisible("#hits")) wrong.push(`候補を選んだあとに、また開いた: ${await look()}`);
    must(!wrong.length, wrong.join(" ／ "));
    return `${table.length + 5} とおり`;
  },
});
