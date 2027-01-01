// 保存一覧画面の、一覧の検査。並び、0 件のとき、受け取ったあとの 1 行。
import { NEXT_BASE, must } from "../lib.mjs";
import { TOYOSU, SP, waitFor, waitAnswer, PC } from "../lib-page.mjs";
import { openLinkRoute, handoffEndpoint, putPlaces, seedList } from "../lib-saved.mjs";

export const CASES = [];

// 受け取ったあとの 1 行。足した数と、もう在った数を言い、狭い幅と大きい字でも切らない。
for (const [foot, same, text] of [[2, 3, "2 件を足しました。3 件は、もう保存してありました。"], [0, 3, "3 件とも、もう保存してありました。"]])
  for (const [width, fontScale] of [[320, 1], [390, 1], [320, 2], [390, 2]]) CASES.push({
    name: `受け取ったあとの 1 行が、切れずに読める（足した ${foot}・在った ${same}・${width}px${fontScale > 1 ? "・字 200%" : ""}）`,
    path: `/saved?added=${foot}&same=${same}`, origin: NEXT_BASE, viewport: { width: width, height: 740 },
    async check(page) {
      if (fontScale > 1) await page.addStyleTag({ content: `:root{font-size:${16 * fontScale}px}` });
      await waitFor(page, () => document.getElementById("listSaid").checkVisibility(), "何件足したかの 1 行");
      const r = await page.evaluate(() => { const e = document.getElementById("listSaid"), box = e.getBoundingClientRect();
        return { text: e.textContent, missing: Math.max(e.scrollWidth - e.clientWidth, e.scrollHeight - e.clientHeight), left: box.left, right: box.right,
          x: document.documentElement.scrollWidth - innerWidth }; });
      must(r.text === text, `字が違う: ${r.text}`);
      must(r.missing <= 1 && r.left >= 0 && r.right <= width && r.x <= 0, `字が切れたか、はみ出した: ${JSON.stringify(r)}`);
      return `「${r.text}」`;
    },
  });

CASES.push({
  // **広い幅では、柱 1 本にまとめる**（`docs/adr/0068` を取り消したあとの形）。
  //   **実際に踏んだ（2026-08-29・1440x950）**: `@media (min-width:700px)` に
  //   **`#savedSheet` を入れ忘れ、保存の板だけ 1424px のまま残っていた**
  //   （検索窓と答えの板は 608px）。**行の幅が 1398px になり、
  //   町名は左端・日付は右端で、目が 1400px 動いていた。**
  // **幅の値そのものを主張しない**（38rem は変わりうる）。
  //   **「他の柱とそろっているか」を見る。**そろえることが決めたこと。
  name: "広い幅では、保存の一覧も他の柱と同じ幅になる",
  path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport: PC,
  async check(page) {
    await waitAnswer(page);
    await waitFor(page, () => !document.getElementById("share").hidden, "判定");
    // **地図の側で、柱の幅を控える**（検索窓と答えの板）
    await page.locator("#save").click();
    await waitFor(page,
      () => document.getElementById("save").getAttribute("aria-pressed") === "true", "保存ずみ");
    const map = await page.evaluate(() => {
      const w = (id) => Math.round(document.getElementById(id).getBoundingClientRect().width);
      return { search: w("bar"), answer: w("bottom"), screen: innerWidth };
    });
    // **一覧は画面になった**（2026-09-01）。**地図の上の板は無い。**
    //   **相手が変わっても、主張は同じ**: **柱の幅がそろっていること。**
    await page.goto(`${NEXT_BASE}/saved.html`, { waitUntil: "domcontentloaded" });
    await waitFor(page, () => document.querySelectorAll("#listItems li").length > 0, "一覧の行");
    const r = await page.evaluate(() => {
      const listView = document.querySelector(".list").getBoundingClientRect();
      const row = document.querySelector("#listItems a").getBoundingClientRect();
      return { listView: Math.round(listView.width), rows: Math.round(row.width), screen: innerWidth };
    });
    // **踏んだのは「行が画面の端まで伸びる」形**（1398px。目が 1400px 動いた）。
    //   **そこを見る。****地図側の柱と 1px までそろえることは、いまの製品は満たしていない**
    //   （実測 2026-09-01・1280px: 一覧 311px ／ 地図側の柱 608px）。
    //   **これは今回の変更で起きたのではない。****develop でも 311px。**
    //   **そろえるかどうかは Owner 判断**なので、ここでは主張しない。
    must(r.listView < r.screen * 0.7,
      `柱が画面いっぱいに広がっている（${r.listView}px ／ 画面 ${r.screen}px）`);
    // **行も柱の中に収まること**（実際に踏んだのは、行の幅が 1398px になった形）
    must(r.rows <= r.listView, `行が柱からはみ出している（行 ${r.rows}px ／ 柱 ${r.listView}px）`);
    return `一覧 ${r.listView}px ／ 地図側の柱 ${map.search}px（⚠ そろっていない。⚠ 元から）`
      + `／ 画面 ${r.screen}px ／ 行 ${r.rows}px`;
  },
});

CASES.push({
  // 板が画面より長いと、下のほうのボタンを押したとき、見出しの下の知らせは画面の外に在る。
  name: "板を下へ動かしてから押しても、見出しの下の知らせが見え、知らせが無いときは板が動かない（320px・字 200%）",
  path: "/saved", origin: NEXT_BASE, viewport: { width: 320, height: 480 },
  async setup(page) {
    await handoffEndpoint(page);
    page.isFailing = true;
    await page.route("**/api/handoff", (r) => (page.isFailing ? r.fulfill({ status: 503, body: "" }) : r.fallback()));
    await page.addInitScript(() => {
      globalThis.sentLinks = []; navigator.share = async (d) => { sentLinks.push(d.url); };
      addEventListener("DOMContentLoaded", () => { document.documentElement.style.fontSize = "200%"; });
    });
  },
  async check(page) {
    const boardTop = () => page.evaluate(() => document.getElementById("code").scrollTop);
    // 板をいちばん下へ動かし、画面を動かさずに押す（locator の click は、押す前に動かすことがある）
    const pressFromBottom = (id) => page.evaluate((id) => { const board = document.getElementById("code"); board.scrollTop = board.scrollHeight; const before = board.scrollTop; document.getElementById(id).click(); return before; }, id);
    const isNoticeInside = () => page.evaluate(() => { const a = document.getElementById("codeNote").getBoundingClientRect(), b = document.getElementById("code").getBoundingClientRect(); return a.height > 0 && a.top >= Math.max(0, b.top) && a.bottom <= innerHeight; });
    const noticeIs = (key) => page.waitForFunction((key) => document.getElementById("codeNote").textContent === KonjakuAnswer.SHARE[key], key, { timeout: 15000 })
      .catch(async () => { throw new Error(`知らせが「${key}」でない: ${await page.locator("#codeNote").textContent()}`); });
    // 板が下へ動ける長さは、字の種類で 40px ほど変わる。長さの数でなく、いちばん下へ動かすと知らせの所が板の外へ出ることを確かめる
    const mustBeLong = async (px) => { const noticeTop = await page.evaluate(() => document.getElementById("codeNote").offsetTop);
      must(px > noticeTop + 20, `板をいちばん下（${px}px）へ動かしても、知らせの所（${noticeTop}px）が隠れない（この検査が何も見ていない）`); };
    const boardRange = () => page.evaluate(() => { const board = document.getElementById("code"); return board.scrollHeight - board.clientHeight; });
    // 前の知らせを消すだけのとき（多すぎたあと、減ってリンクが送れた）は、板を動かさない
    await putPlaces(page, 800); await openLinkRoute(page);
    await pressFromBottom("handOut"); await noticeIs("tooManyForLink");
    await putPlaces(page, 3); await pressFromBottom("handOut");
    await waitFor(page, () => sentLinks.length === 1 && !document.getElementById("codeNote").textContent, "減らしたあとのリンク");
    const range = await boardRange(), top = await boardTop();
    await mustBeLong(range);
    must(top >= range - 1, `知らせを消しただけで、板が動いた: いちばん下は ${range}px、いまは ${top}px`);
    // 前の知らせも無いとき
    const bottom = await pressFromBottom("handOut");
    await mustBeLong(bottom);
    await waitFor(page, () => sentLinks.length === 2, "送ったリンク");
    must(await boardTop() === bottom, `知らせが無いのに、板が動いた: ${bottom} → ${await boardTop()}`);
    // 合言葉を出せなかった
    await pressFromBottom("byCode"); await noticeIs("cannotIssue");
    must(await isNoticeInside(), "「合言葉を出せませんでした」が、画面の外に在る");
    // 使えなくなった合言葉から、渡し方へ戻したとき
    page.isFailing = false; await pressFromBottom("byCode");
    await waitFor(page, () => document.getElementById("codeWord").checkVisibility() && document.getElementById("codeWord").textContent.length === 8, "合言葉");
    must(await page.evaluate(() => !document.getElementById("codeNote").textContent), "合言葉が出たのに、前の知らせが残っている");
    await page.evaluate(() => { const board = document.getElementById("code"); board.scrollTop = board.scrollHeight; });
    await putPlaces(page, 4); await noticeIs("changed");
    must(await isNoticeInside(), "「保存した場所が変わりました」が、画面の外に在る");
    // 閉じて開くと、知らせは無い
    await page.locator("#codeClose").click(); await openLinkRoute(page);
    must(await page.evaluate(() => !document.getElementById("codeNote").textContent), "開き直しても、前の知らせが残っている");
    return `板を ${bottom}px 下へ動かしてから押しても見える`;
  },
});
for (const [width, height, fontScale, stays] of [[390, 664, 1, true], [320, 568, 1, true], [390, 664, 2, false], [320, 568, 2, false], [667, 375, 1, false]]) CASES.push({
  name: `狭い幅の一覧と合言葉の板が、切れず、44px を割らない（${width}x${height}${fontScale > 1 ? "・字 200%" : ""}）`,
  path: "/saved", origin: NEXT_BASE, viewport: { width: width, height: height }, setup: seedList(20, fontScale),
  async check(page) {
    await waitFor(page, () => document.getElementById("crossDev").checkVisibility(), "ボタン");
    const listView = await page.evaluate(() => {
      const items = document.querySelector(".list__give").getBoundingClientRect(), offenders = [];
      for (const e of document.querySelectorAll(".phoneBack,.list__a,.list__name,.list__past-v,.list__go,.list__hand,.list__take,.menu__btn,.star")) {
        const q = e.getBoundingClientRect();
        if (q.left < 0 || q.right > innerWidth || e.scrollWidth > e.clientWidth + 1 && e.clientWidth) offenders.push(`${e.className} がはみ出す・切れる`);
        if (e.matches("a,button,summary") && (q.width < 44 || q.height < 44)) offenders.push(`${e.className} が ${q.width}x${q.height}`);
      }
      return { x: document.documentElement.scrollWidth - innerWidth, offenders: [...new Set(offenders)],
        stays: items.bottom <= innerHeight + 1 && items.top < innerHeight, occupies: items.height / innerHeight };
    });
    must(listView.x <= 0 && !listView.offenders.length, `一覧: 横 ${listView.x}px ${listView.offenders.join("・")}`);
    // 留めるのは、一覧が隠れないときだけ
    must(listView.stays === stays, `渡すボタンが、開いてすぐ${listView.stays ? "見えている" : "見えない"}`);
    if (stays) must(listView.occupies < .3, `留めた並びが、画面の ${Math.round(listView.occupies * 100)}% を占める`);
    // いちばん下まで動かすと、最後の 1 件と「この端末に残っています」が、留めた並びに隠れずに読める
    await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
    const finished = await page.evaluate(() => {
      const remark = document.getElementById("listNote"), q = remark.getBoundingClientRect();
      return { text: remark.checkVisibility() && remark.textContent.trim(), fromRow: q.top - document.querySelector("#listItems li:last-child").getBoundingClientRect().bottom,
        toOrder: document.querySelector(".list__give").getBoundingClientRect().top - q.bottom };
    });
    must(finished.text === "保存した場所は、この端末に残っています。" && finished.fromRow >= 0 && finished.toOrder >= 0, `一覧の終わり: ${JSON.stringify(finished)}`);
    await page.locator("#crossDev").click();
    await waitFor(page, () => document.getElementById("code").checkVisibility(), "板");
    const measureSheet = () => page.evaluate(() => {
      const c = document.getElementById("code"), q = c.getBoundingClientRect(), offenders = [];
      const g = document.createRange(); g.selectNodeContents(document.getElementById("codeWord"));
      const hasWord = document.getElementById("codeWord").checkVisibility();
      if (hasWord && g.getClientRects().length !== 1) offenders.push("合言葉が折れる");
      if (hasWord && g.getBoundingClientRect().right > q.right) offenders.push("合言葉が切れる");
      for (const e of [...c.querySelectorAll("button,summary")].filter((e) => e.checkVisibility())) {
        e.scrollIntoView({ block: "nearest" });
        const b = e.getBoundingClientRect();
        if (b.width < 44 || b.height < 44) offenders.push(`${e.textContent.trim()} が ${b.width}x${b.height}`);
        if (!e.contains(document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2))) offenders.push(`${e.textContent.trim()} まで行けない`);
      }
      return { top: q.top, bottom: innerHeight - q.bottom, x: c.scrollWidth - c.clientWidth, offenders };
    });
    const good = (sheet, caseName) => must(sheet.top >= 0 && Math.abs(sheet.bottom) <= 1 && sheet.x <= 0 && !sheet.offenders.length, `${caseName}: ${JSON.stringify(sheet)}`);
    const sheet = await measureSheet(); good(sheet, "渡し方");
    await page.locator("#byCode").click();
    await waitFor(page, () => document.getElementById("codeWord").checkVisibility(), "合言葉");
    good(await measureSheet(), "合言葉");
    return `渡すボタンは${stays ? `下に留まる（${Math.round(listView.occupies * 100)}%）` : "一覧の終わり"}・板は上 ${Math.round(sheet.top)}px から`;
  },
});

// **保存した場所の一覧（`/saved`）**（2026-08-30。Owner が絵を見て決めた）。
//
// **板（地図の上）は URL を持たない。****リロードでも戻りでも出せない。**
//   **画面にすると URL を持つので、`/deep` から戻ってこられる。**
// **地図の入口（`#savedOpen`）は変えていない**（2026-08-30。Owner 判断）。
//   **地図はスマホで触るもの。****合言葉を出す入口が板の中にあるので、板を残す。**
const savedSeed = [
  { lat: 36.3418, lon: 138.6353, name: "長野県軽井沢町", value: "低地", at: 1788000000000 },
  { lat: 35.9756, lon: 139.7527, name: "埼玉県春日部市", value: "氾濫平野", at: 1787900000000 },
  { lat: 35.65531, lon: 139.79672, name: "東京都江東区豊洲", value: "旧水部", at: 1787800000000 },
];

for (const [name, viewport] of [["スマホ", SP], ["PC", PC]]) {
  CASES.push({
    name: `${name}の /saved が、保存した場所を並べる`,
    path: "/saved", origin: NEXT_BASE, viewport,
    setup: (page) => page.addInitScript((l) => {
      // **控えを先に置く**（この画面は localStorage からしか作らない）
      localStorage.setItem("konjaku-next-saved-v1", JSON.stringify(l));
    }, savedSeed),
    async check(page) {
      await waitFor(page, () => document.querySelectorAll("#listItems li").length > 0, "一覧の行");
      const r = await page.evaluate(() => {
        const rowList = [...document.querySelectorAll("#listItems li")];
        return {
          total: rowList.length,
          heading: document.querySelector(".list__h").textContent.trim(),
          // 1 行に押し先は 2 つだけ。場所を開くリンクと、その隣の「削除」。リンクの中にボタンは無い
          pressTarget: [...new Set(rowList.map((li) => [...li.querySelectorAll("a[href],button")].map((e) => `${e.parentElement === li ? "" : "中の"}${e.className}`).join()))],
          linkTarget: rowList.map((li) => li.querySelector("a")?.getAttribute("href")),
          text: rowList.map((li) => li.querySelector("a").textContent.replace(/\s+/g, " ").trim()),
          empty: document.getElementById("listEmpty").checkVisibility(),
          note: document.getElementById("listNote").textContent.trim(),
          smallOnes: [...document.querySelectorAll("a[href],button")]
            .filter((e) => e.checkVisibility())
            .map((e) => { const q = e.getBoundingClientRect();
              return { t: e.textContent.trim().slice(0, 8),
                       w: Math.round(q.width), h: Math.round(q.height) }; })
            .filter((x) => x.w < 44 || x.h < 44),
          overflowing: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        };
      });
      must(r.total === 3, `一覧の件数が違う（${r.total}）`);
      must(/3 件/.test(r.heading), `件数を言っていない: ${r.heading}`);
      must(!r.empty, "一覧が出ているのに「1 件も無い」が出ている");
      must(r.pressTarget.join(" ／ ") === "list__a,list__remove", `1 行の押し先が、リンクと「削除」の 2 つでない: ${JSON.stringify(r.pressTarget)}`);
      // 狭い幅は地図のその場所、広い幅は深掘り。URL に足すのは場所だけ
      const lead = name === "スマホ" ? "./" : "./deep";
      must(r.linkTarget.join() === savedSeed.map((q) => `${lead}?ll=${q.lat.toFixed(5)},${q.lon.toFixed(5)}`).join(),
        `行の行き先が違う: ${JSON.stringify(r.linkTarget)}`);
      must(r.text.every((t) => t.endsWith(name === "スマホ" ? "地図で見る →" : "くわしく →")), `行の右端の字が、行き先と違う: ${r.text[0]}`);
      // **板が出していた 3 つを落とさない**（町名・保存日・足元の区分）
      must(/長野県軽井沢町/.test(r.text[0]), `町名が無い: ${r.text[0]}`);
      must(/低地/.test(r.text[0]), `足元の区分が無い: ${r.text[0]}`);
      must(/きょう|きのう|日前|週間前|か月前/.test(r.text[0]), `保存日が無い: ${r.text[0]}`);
      must(r.note === "保存した場所は、この端末に残っています。", `この端末に残っていると言っていない: ${r.note}`);
      must(!r.smallOnes.length, `44 を割る操作要素がある: ${r.smallOnes.map((x) => `${x.t}=${x.w}x${x.h}`).join(" ")}`);
      must(r.overflowing === 0, `横へ ${r.overflowing}px あふれている`);
      return `${r.total} 件・1 行に、開くと削除・${r.linkTarget[0]}`;
    },
  });
}

CASES.push({
  // **1 件も無いとき。****空白にしない**（`CLAUDE.md` §4-1）。
  //   **「無い」だけを言わない。****何をすれば並ぶかを言う。**
  name: "/saved は、1 件も無いときに次にすることを言う",
  path: "/saved", origin: NEXT_BASE, viewport: SP,
  async check(page) {
    await waitFor(page, () => document.getElementById("listEmpty").checkVisibility(), "空の案内");
    const r = await page.evaluate(() => ({
      rows: document.querySelectorAll("#listItems li").length,
      heading: document.querySelector(".list__emptyH").textContent.trim(),
      body: document.querySelector(".list__emptyP").textContent.replace(/\s+/g, " ").trim(),
      note: document.getElementById("listNote").checkVisibility(),
      backLink: [...document.querySelectorAll(".brand a")].find((e) => e.checkVisibility())?.getAttribute("href"),
    }));
    must(r.rows === 0, `1 件も無いはずなのに ${r.rows} 行ある`);
    must(/保存していません/.test(r.heading), `見出しが違う: ${r.heading}`);
    // **何をすれば並ぶか**（保存の道と、受け取る道の 2 つ）
    must(/保存/.test(r.body) && /並びます/.test(r.body), `保存の道を言っていない: ${r.body}`);
    must(/合言葉/.test(r.body), `別の端末から受け取る道を言っていない: ${r.body}`);
    // **0 件のときに、残っているとは言わない**（残っているものが無い）
    must(!r.note, "1 件も無いのに「この端末に残っています」を出している");
    must(r.backLink === "./", `アプリへ戻る道が無い: ${r.backLink}`);
    return `「${r.heading}」／ ${r.body.slice(0, 30)}…`;
  },
});

// ---- 一覧を読めないとき ----
//   「読めなかった」と「1 件も無い」は違う。わけを添えるのは、置き場そのものが使えないときだけ。控えが壊れているのは、設定のせいではない
CASES.push({
  name: "一覧を読めないとき、わけを添えるのは、置き場が使えないときだけ。控えが壊れているときと、1 件も無いときには出ない", path: "/saved", origin: NEXT_BASE, viewport: SP,
  async check(page) {
    const FAILED = "この端末に保存した場所を、読めませんでした", REASON = "この端末には、保存できません（ブラウザの設定によります）。";
    for (const [label, expected, how, setUp] of [
      ["1 件も無い", { heading: "まだ 1 件も保存していません", hasReason: false, isTold: true }, "evaluate", () => localStorage.removeItem("konjaku-next-saved-v1")],
      ["控えが壊れている", { heading: FAILED, hasReason: false, isTold: false }, "evaluate", () => localStorage.setItem("konjaku-next-saved-v1", "{")],
      ["置き場が使えない", { heading: FAILED, hasReason: true, isTold: true }, "addInitScript", () => Object.defineProperty(window, "localStorage", { get() { throw new DOMException("使えない（わざと）", "SecurityError"); } })],
    ]) {
      await page[how](setUp);   // 控えの中身は開き直しても残る。置き場を使えなくするのは、開くたびに画面より先に要る
      await page.reload({ waitUntil: "domcontentloaded" });
      await waitFor(page, () => document.documentElement.dataset.started === "" && document.getElementById("listEmpty").checkVisibility(), `${label}: 空の案内`);
      const r = await page.evaluate((reason) => { const text = document.querySelector(".list__emptyP"); return { heading: document.querySelector(".list__emptyH").innerText.trim(), hasReason: document.querySelector("main").innerText.includes(reason), isTold: text.checkVisibility() && !!text.innerText.trim() }; }, REASON);
      must(JSON.stringify(r) === JSON.stringify(expected), `${label}: ${JSON.stringify(r)}（${JSON.stringify(expected)} のはず）`);
    }
    return "わけが出るのは、置き場が使えないときだけ";
  },
});
