// 地図画面の、答えの検査。見出しと下の字が、読めた物・読めない物を言い分けることを見る。
import { NEXT_BASE, must, holdTimeouts, expireTimeouts } from "../lib.mjs";
import { pressSeat, toFormation, remembered, chooseOnMap, reopen, sourceLabel } from "../lib-map.mjs";
import { TOYOSU, KASUKABE, SP, waitFor, whenShown, waitAnswer, waitEras, openPage } from "../lib-page.mjs";
import { openWhy } from "../lib-map.mjs";

export const CASES = [];

CASES.push({
  // **対照表（`landform.json`）が読めないと、区分の名前を引けない。**
  //   **そのとき「分類できていません」と言うと、分類が無い土地と見分けられない**
  //     （実際に、出しているのは別の字。ここで固定する）。
  name: "区分の対照表を読めないとき、⚠ 「分類が無い」と言わない",
  path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport: SP,
  setup: (page) => page.route("**/data/landform.json", (r) => r.abort()),
  async check(page) {
    await waitAnswer(page);
    // 見出しは明治期の答え。地形を読めなかったことは、その下で言う
    await waitFor(page, () => document.getElementById("glossNote").checkVisibility(), "地形のことを言う");
    const text = await page.evaluate(() => ["gloss", "glossNote"].map((id) => document.getElementById(id).textContent.trim()).join("／"));
    must(/地形分類を、うまく読み込めませんでした/.test(text), `読めなかったことを言っていない: ${text}`);
    // **「分類できていません」は、資料に区分が無い土地の字**（`docs/adr/0056`）。
    //   **読めなかったときに、その字を出さない。**
    must(!/分類できていません/.test(text), `読めなかったのに「分類が無い」と言っている: ${text}`);
    return `「${text}」`;
  },
});

CASES.push({
  // **同じ区分名を、画面で 2 度言わない**（hidetzu/konjaku#362。Owner 決定 1・3）。
  //
  // **前はこうだった**（実測 2026-09-02・`main` = `97df702`・豊洲・375×667）:
  //   説明が `.sub`（y413）、区分名が `#legend`（y572）と `#why`（開くと y456）に分かれ、
  //   **間に別の出典の答えが挟まっていた。**利用者役 7 名中 7 名が「同じことを何度も読んだ」。
  //
  // **数えるのは「水」の字ではない**（字で数えると `旧水部` と `水面` を消す方向へ後押しする。
  //   `CLAUDE.md` §9）。**見るのは「同じ区分名が 2 つの枠に出ていないか」。**
  //
  // **区分名は、カードとは別の道から取る**（凡例。`drawLegend` は別の関数）。
  //   **カードの字をカードから取って比べると、何も確かめていないことになる**（`CLAUDE.md` §9）。
  // 「なぜそう言える？」の表だけは別（2026-12-30。Owner 判断）。どの資料が何と言ったかの一覧なので、名を出す。
  name: "区分名は、「なぜそう言える？」の表に出て、ほかではくり返さない",
  path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport: { width: 1440, height: 950 },
  async check(page) {
    await waitAnswer(page); await toFormation(page);   // 凡例は、色を付けたときだけ在る
    await waitFor(page, () => document.querySelectorAll("#legend li.here").length > 0, "凡例の「ここ」");
    const legendText = (await page.locator("#legend li.here").textContent()).trim();
    await pressSeat(page, "map", "地図");
    await waitFor(page, () => (document.getElementById("meiji")?.textContent ?? "").trim().length > 0,
      "明治期の行");
    await openPage(page);
    await openWhy(page);
    await page.waitForTimeout(400);
    const r = await page.evaluate((legend) => {
      const t = (sel) => (document.querySelector(sel)?.textContent ?? "").trim();
      // 凡例の「ここ」から区分名を取る（カードとは別の道）
      return {
        className: legend.replace(/（ここ）\s*$/, "").trim(),
        legend, ans: t(".ans"), sub: t(".sub"),
        why: (document.getElementById("why")?.textContent ?? "").trim(),
        currentLandRow: t("#name"), meijiRow: t("#meiji"),
        headingCredit: t(".ans__src"),
        rowHeadings: [...document.querySelectorAll(".why__row")]
          .filter((row) => !row.hidden).map((row) => t2(row)),
        READ: window.KonjakuAnswer ? window.KonjakuAnswer.WHY : null,
        SOURCE: window.KonjakuAnswer ? window.KonjakuAnswer.SOURCE : null,
      };
      function t2(row) { return (row.querySelector(".why__k")?.textContent ?? "").trim(); }
    }, legendText);
    must(r.READ !== null && r.SOURCE !== null,
      "KonjakuAnswer が読み込まれていない（⚠ この検査が何も見ていない）");
    must(r.className.length > 0, `凡例から区分名を取れない: ${r.legend}`);
    // **1**: 表のほかで、同じ区分名をくり返さない。見出しの区分名も同じ
    const countOf = (text, name) => text.split(name).length - 1, meijiName = r.meijiRow.split("（")[0];
    must(meijiName && countOf(r.ans + r.sub, meijiName) === 1 && countOf(r.why, meijiName) === 1 && countOf(r.why, r.className) === 1,
      `区分名をくり返している: ${JSON.stringify([r.ans, r.sub, r.why])}`);
    const frame = [["カードの見出し", r.ans], ["カードの 2 行目", r.sub]]
      .filter(([, text]) => text.includes(r.className)).map(([name]) => name);
    must(frame.length === 1,
      `区分名「${r.className}」が ${frame.length} か所に出ている: ${frame.join(" / ") || "どこにも出ていない"}`);
    // **2**: 区分名と、その説明が同じ枠にある（割って置かない）
    const description = await page.evaluate((nm) => window.KonjakuWords.groundGloss(nm), r.className);
    must(description && r.sub.includes(r.className) && r.sub.includes(description),
      `区分名と説明が同じ枠にない: 2 行目「${r.sub}」／説明「${description}」`);
    // **3**: why の行は、どれも出典名を持つ（消すと、何を根拠にしたか追えない）
    for (const heading of r.rowHeadings)
      must(heading.length > 0, `出典名の無い行がある: ${JSON.stringify(r.rowHeadings)}`);
    must(r.rowHeadings.includes(r.SOURCE.landform) && r.rowHeadings.includes(r.SOURCE.meiji),
      `出典名が足りない: ${r.rowHeadings.join(" / ")}`);
    // **4**: 表には、資料ごとに区分名が出る。答えに使った行は、そう名乗る
    must(r.headingCredit === r.SOURCE.meiji,
      `豊洲の答えは明治期から出るはず: ${r.headingCredit}`);
    must(r.meijiRow.endsWith(r.READ.entrySource) && r.ans.includes(meijiName),
      `答えに使った行が、答えの出どころだと言っていない: ${r.meijiRow}`);
    must(r.currentLandRow === r.className + r.READ.landform, `いまの地形の行に、区分名が無い: ${r.currentLandRow}`);
    // **5**: 凡例の「（ここ）」は残す（地図を読むために要る。Owner 決定 2）
    must(/（ここ）/.test(r.legend), `凡例から「（ここ）」が消えた: ${r.legend}`);
    return `区分名「${r.className}」は ${frame[0]} だけ・why は「${r.currentLandRow}」「${r.meijiRow}」`;
  },
});

CASES.push({
  // **`docs/adr/0048` の 3（URL で手渡す）の、いちばん小さいぶん。**
  //   **URL には元から座標が入る**（`?ll=`）。**読む口も書く口も 1 か所。**
  //   **実測（2026-08-29）**: **地図を動かしても年代を押しても URL は開いたときのまま。**
  //     **共有のボタンも無く、アドレス欄を手で写すしかなかった。**
  //
  // **年代は送らない**（2026-08-29。Owner 判断）。**送るのは場所だけ。**
  // **押したあとに何が起きたかを、必ず字で言う**（`docs/adr/0026`）。
  name: "いまの場所のリンクを送れて、開くと同じ場所に戻る",
  path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport: SP,
  // **写す口は、許可が要る。****実物のブラウザでは利用者の操作で許可される。**
  setup: (page) => page.context().grantPermissions(["clipboard-read", "clipboard-write"],
    { origin: NEXT_BASE }),
  async check(page) {
    await waitAnswer(page);
    await waitFor(page, () => !document.getElementById("share").hidden, "この場所を共有"); await openPage(page);
    const target = await page.evaluate(() => {
      const b = document.getElementById("share").getBoundingClientRect();
      return { w: Math.round(b.width), h: Math.round(b.height) };
    });
    must(target.w >= 44 && target.h >= 44, `送るの的が 44×44 を割っている: ${target.w}x${target.h}`);

    // **いま見ている場所が入ること。****開いたときの URL をそのまま返さない**
    const previousTarget = await page.locator("#deepLink").getAttribute("href");
    await page.locator("#tall").click();   // 説明を下ろして、地図を引く
    await page.mouse.move(180, 300);
    await page.mouse.down();
    await page.mouse.move(130, 250, { steps: 6 });
    await page.mouse.up();
    await whenShown(page, (before) => { const a = document.getElementById("deepLink"); return !a.hidden && a.getAttribute("href") !== before; }, previousTarget);
    await waitAnswer(page);
    await openPage(page);
    // **中身は写した字で見る**（端末の共有の口はブラウザでは開かない）
    await page.evaluate(() => navigator.clipboard.writeText("x"));
    await page.locator("#share").click();
    await page.waitForTimeout(600);
    const after = await page.evaluate(async () => ({
      text: document.getElementById("shareText").textContent.trim(),
      didCopy: await navigator.clipboard.readText().catch(() => null),
    }));
    must(after.didCopy, "リンクを写せなかった（⚠ 検査の権限か、⚠ 実装の不具合）");
    must(/[?&]ll=/.test(after.didCopy), `リンクに場所が入っていない: ${after.didCopy}`);
    // **いま見ている場所が入ること。****開いたときの URL をそのまま返していないか。**
    //   **実際に踏んだ**（2026-08-29）: **`location.search` をそのまま返す形に壊しても
    //     素通りした。****「ll= が在る」だけでは、動かした結果が入っているとは言えない。**
    const whenOpened = new URLSearchParams(TOYOSU).get("ll");
    const sentTo = new URLSearchParams(after.didCopy.split("?")[1] ?? "").get("ll");
    must(sentTo && sentTo !== whenOpened,
      `地図を動かしたのに、⚠ 開いたときの場所を送っている（${whenOpened} → ${sentTo}）`);
    // **年代は送らない**
    must(!/[?&]era=/.test(after.didCopy), `リンクに年代が入っている（⚠ 送るのは場所だけ）: ${after.didCopy}`);
    // **空の指定を配らない**（受け取った人に壊れた URL に見える）
    must(!/[?&]q=(&|$)/.test(after.didCopy), `リンクに空の指定が入っている: ${after.didCopy}`);
    // **押したあとに何が起きたかを字で言う**
    must(after.text !== "この場所を共有", `押したのに、字が変わらない（⚠ 何が起きたか分からない）: ${after.text}`);

    // **開くと、同じ場所に戻ること**（ここまで見ないと「送れた」と言えない）
    const sent = after.didCopy.replace(/^https?:\/\/[^/]+/, "");
    await page.goto(NEXT_BASE + sent, { waitUntil: "domcontentloaded" });
    await waitAnswer(page);
    const returned = await page.evaluate(() =>
      new URLSearchParams(location.search).get("ll"));
    must(returned === sentTo, `送ったリンクを開いても、同じ場所にならない（${sentTo} → ${returned}）`);
    return `的 ${target.w}x${target.h}・「${after.text}」・${whenOpened} → ${sentTo}`;
  },
});

CASES.push({
  name: "「くわしく」と「この場所を共有」は、板を上げたときだけ、どの見かたでも同じ並びで出る",
  path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport: SP,
  async check(page) {
    await waitAnswer(page);
    const seen = [];
    for (const m of ["map", "land", "meiji", "near"]) {
      await page.locator(`#modes [data-mode="${m}"]`).click();
      await page.waitForFunction((m) => document.getElementById("app").dataset.mode === m, m, { timeout: 5000 });
      if (await page.evaluate(() => document.getElementById("app").dataset.tall === "more")) await page.locator("#close").click();
      must(!await page.locator("#share").isVisible(), `${m}: 低い板に「この場所を共有」が出ている`);
      await openPage(page);
      const r = await page.evaluate(() => {
        const boxOf = (i) => document.getElementById(i).getBoundingClientRect();
        const depthCount = boxOf("deepLink"), sentItem = boxOf("share"), closedState = boxOf("close"), answerTexts = boxOf("gloss");
        return { level: Math.abs(depthCount.top - sentItem.top), width: Math.abs(depthCount.width - sentItem.width), order: sentItem.left - depthCount.right, bottom: depthCount.top - answerTexts.bottom, closedState: answerTexts.top - closedState.bottom, right: innerWidth - closedState.right };
      });
      must(r.level <= 1 && r.width <= 1 && r.order > 0 && r.bottom >= 0 && r.closedState >= -1 && r.right <= 16, `${m}: 並びが違う: ${JSON.stringify(r)}`);
      seen.push(m);
    }
    return seen.join("・");
  },
});

// 狭い幅には「なぜそう言える？」が無い。読めなかったことと、明治期の地図に色が無いことは、答えの下で言う。
for (const [name, ll, action, reason, isStuck] of [
  ["明治期の地図に色が無い", "ll=35.6717,139.7965", null, "noClass"],
  ["明治期の地図を読めない", TOYOSU, (r) => r.abort(), "unreachable"],
  ["明治期の地図が、いつまでも来ない", TOYOSU, () => {}, "unreachable", true],
]) CASES.push({
  name: `スマホの地図は、根拠の表を出さず、答えの下で言う（${name}）`,
  path: `/?${ll}`, origin: NEXT_BASE, viewport: SP,
  async setup(page) {
    if (isStuck) await holdTimeouts(page);
    if (action) await page.route("**://cyberjapandata.gsi.go.jp/xyz/swale/**", action);
  },
  async check(page) {
    if (isStuck) await expireTimeouts(page, (url) => url.includes("/xyz/swale/"), 8000);   // 決めた上限は 8 秒
    await waitAnswer(page); await openPage(page);
    const needed = await page.evaluate((k) => KonjakuAnswer.meijiNone(k, KonjakuAnswer.SOURCE.meiji), reason);
    await waitFor(page, () => document.getElementById("glossNote").checkVisibility(), "答えの下の断り");
    const r = await page.evaluate(() => ({ note: document.getElementById("glossNote").textContent, why: document.getElementById("why").checkVisibility(), text: document.getElementById("app").innerText }));
    must(needed && r.note === needed, `答えの下で「${needed}」と言わない: ${r.note}`);
    must(!r.why && !/なぜそう言える/.test(r.text), "スマホの地図に、根拠の表が残っている");
    // 広げて PC の形になったら、表が出る
    await page.setViewportSize({ width: 1440, height: 950 });
    await waitFor(page, () => document.querySelector(".why__sum").checkVisibility(), "広げたあとの「なぜそう言える？」");
    await openWhy(page);
    await waitFor(page, () => document.getElementById("name").checkVisibility(), "広げたあとの、いまの地形");
    const row = await page.evaluate((k) => ({ isVisible: document.getElementById("meiji").checkVisibility(), text: document.getElementById("meiji").textContent.trim(), needed: KonjakuAnswer.MEIJI_NONE[k] }), reason);
    must(row.isVisible && row.needed && row.text === row.needed, `表の明治期の行で「${row.needed}」と言わない: ${JSON.stringify(row)}`);
    return `「${r.note}」`;
  },
});

// 最後の行に 1〜2 字だけ残さない。答え、読み物の見出し、「近く」の一覧で見る。
for (const width of [320, 390]) for (const [spot, ll] of [["豊洲", TOYOSU], ["金沢", "ll=36.5613,136.6563"]]) CASES.push({
  name: `最後の行が 1〜2 字だけにならない（${spot}・${width}px）`,
  path: `/?${ll}`, origin: NEXT_BASE, viewport: { width: width, height: 740 },
  async check(page) {
    let seen = 0;
    const measure = async (caseName, select) => {
      const listItems = await page.evaluate((select) => [...document.querySelectorAll(select)].filter((e) => e.checkVisibility() && e.textContent.trim()).map((e) => {
        const row = new Map(), w = document.createTreeWalker(e, NodeFilter.SHOW_TEXT), q = document.createRange();
        for (let n; (n = w.nextNode());) for (let i = 0; i < n.length; i++) {
          if (!n.data[i].trim()) continue;
          q.setStart(n, i); q.setEnd(n, i + 1);
          const y = Math.round(q.getBoundingClientRect().bottom); row.set(y, (row.get(y) ?? "") + n.data[i]);
        }
        const inOrder = [...row].sort((a, b) => a[0] - b[0]).map(([, t]) => t);
        return { text: e.textContent.trim(), rows: inOrder.length, last: inOrder.at(-1) };
      }), select);
      must(listItems.length, `${caseName}: 見る字が無い`);
      seen += listItems.length;
      for (const l of listItems) must(l.rows === 1 || [...l.last].length > 2, `${caseName}: 最後の行が「${l.last}」だけ（${l.text}）`);
    };
    await waitAnswer(page); await openPage(page); await measure("答え", ".ans, .sub, .note");
    await pressSeat(page, "near", "近く"); await openPage(page);
    await waitFor(page, () => document.querySelector(".near-list__name")?.checkVisibility(), "「近く」の一覧");
    await measure("「近く」の一覧", ".near-list__name, .near-list__note");
    await page.goto(`${NEXT_BASE}/deep?${ll}`, { waitUntil: "domcontentloaded" });
    await waitFor(page, () => (document.getElementById("gloss")?.textContent ?? "").trim().length > 2 && !document.getElementById("gloss").textContent.includes("調べて"), "読み物の答え");
    await measure("読み物", ".ans, .ans__sub, .note");
    return `${seen} か所`;
  },
});

// 「この場所を共有」で写せなかったときの字は長い。狭い幅と、大きい字でも切らない（切れると、写せたのかが分からない）。
for (const [width, fontScale] of [[320, 1], [390, 1], [320, 2], [390, 2]]) CASES.push({
  name: `「この場所を共有」で写せなかったと言う字が、切れず、はみ出さない（${width}px${fontScale > 1 ? "・字 200%" : ""}）`,
  path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport: { width: width, height: 740 },
  setup: (page) => page.addInitScript(() => {
    Object.defineProperty(navigator, "share", { value: undefined, configurable: true });
    Object.defineProperty(navigator, "clipboard", { value: { writeText: async () => { throw new Error("写せない（わざと）"); } }, configurable: true });
  }),
  async check(page) {
    if (fontScale > 1) {   // ブラウザの設定で大きくする。:root の字だけ替えると、背の低い画面の CSS（max-height の rem）が効かない
      await (await page.context().newCDPSession(page)).send("Page.setFontSizes", { fontSizes: { standard: 16 * fontScale, fixed: 13 * fontScale } });
      await page.reload();
      must(await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).fontSize)) === 16 * fontScale, "字が大きくなっていない");
    }
    await waitAnswer(page);
    await openPage(page);
    const level = () => page.evaluate(() => { const r = document.createRange(); r.selectNodeContents(document.getElementById("shareText")); return new Set([...r.getClientRects()].map((x) => Math.round(x.top))).size; });
    must(await level() === 1, "押す前の「この場所を共有」が、1 行に収まっていない");
    await page.locator("#share").click();
    await waitFor(page, () => document.getElementById("shareText").textContent === KonjakuAnswer.COPY.failed, "写せなかったと言う");
    const r = await page.evaluate(() => {
      const t = document.getElementById("shareText"), b = document.getElementById("share"), box = b.getBoundingClientRect();
      const neighbor = document.getElementById("deepLink").getBoundingClientRect();
      return { missing: Math.max(t.scrollWidth - t.clientWidth, t.scrollHeight - t.clientHeight, b.scrollWidth - b.clientWidth), left: box.left, right: box.right, height: box.height,
        overlapping: neighbor.top < box.bottom - 1 && box.top < neighbor.bottom - 1 ? neighbor.right - box.left : 0, x: document.documentElement.scrollWidth - innerWidth };
    });
    must(r.missing <= 1 && r.left >= 0 && r.right <= width && r.height >= 44 && r.overlapping <= 1 && r.x <= 0, `字が切れたか、はみ出した: ${JSON.stringify(r)}`);
    return `幅 ${Math.round(r.right - r.left)}・高さ ${Math.round(r.height)}・${await level()} 行`;
  },
});

CASES.push({
  // **場所のリンクも、共有シートへ URL だけを渡す**（2026-10-10 に足した）。
  //   **手渡し（`/saved` → `/take#…`）には、同じ主張の検査が既にある**
  //     （「手渡しのリンクは、共有シートへ URL だけを渡す」）。
  //   **こちら（トップの「この場所を共有」）には無かった。****だから、字を添えても何も落ちない。**
  // **なぜ添えてはいけないか**（Owner が実機で 2 度踏んだ。2026-08-31 に主張を入れ替えた）:
  //   **受け取ったアプリが、題・説明・URL をつなげて 1 本の字にする。**
  //   **つなぎ方は向こうが決めるので、こちらでは前にも後ろにも置けない。**
  //   **2 度目は URL の末尾に字が付いていて、貼っても開けなかった。**
  // **手元の Chromium に `navigator.share` は無い。****上のケースは写す道しか通っていない。**
  //   **持っているふりをして、渡す荷物を見る。**
  name: "場所のリンクも、共有シートへ URL だけを渡す",
  path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport: SP,
  setup: (page) => page.addInitScript(() => {
    globalThis.__provided = null;
    Object.defineProperty(navigator, "share", {
      configurable: true,
      value: async (d) => { globalThis.__provided = d; },
    });
  }),
  async check(page) {
    await waitAnswer(page);
    // **答えが出てから押す**（判定が出ていない場所では、そもそも押せる形にしていない）。
    await waitFor(page, () => !document.getElementById("share").hidden, "この場所を共有");
    // **板が落ち着くまで待つ**（明治期の往復が残っているうちは、見出しが差し替わる）。
    await waitEras(page); await openPage(page);
    await page.locator("#share").click();
    await waitFor(page, () => globalThis.__provided, "共有シートへ渡すもの");
    const provided = await page.evaluate(() => globalThis.__provided);
    const keyName = Object.keys(provided).sort().join(",");
    must(keyName === "url", `URL 以外も渡している（${keyName}）。⚠ 貼ったときに 1 本につながる`);
    must(/[?&]ll=/.test(provided.url ?? ""),
      `渡したものに場所が入っていない: ${String(provided.url).slice(0, 60)}`);
    // **地名を入れない**（共有シートの先に地名が残る。`docs/adr/0008` の主旨）
    must(!/豊洲/.test(provided.url), `渡した URL に地名が入っている: ${provided.url.slice(0, 60)}`);
    // **共有から来たことが読めるように、印が付いていること**（2026-10-10。`docs/adr/0116`）。
    //   **実測（2026-10-09）**: **共有を押した 10 件に対し、場所つき URL で始まった訪問 13 件のうち
    //     12 件が `direct`。****印が無いと、共有が効いたかを読めない。**
    //   **自分の別の端末へ渡す handoff には付けない**（あれは共有ではない。`public/pages/saved-page.js`）。
    must(/[?&]from=share\b/.test(provided.url ?? ""),
      `渡した URL に共有の印が無い: ${String(provided.url).slice(0, 80)}`);
    return `渡したのは ${keyName} だけ（${provided.url.length} 文字・共有の印つき）`;
  },
});
CASES.push({
  name: "足元の資料を読めなかったときも、「くわしく →」は、その場所の読み物へ行ける",
  path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport: SP,
  setup: (page) => page.route("**/*.geojson", (r) => r.abort()),
  async check(page) {
    await waitFor(page, () => /地形分類を、うまく読み込めませんでした/.test(document.getElementById("glossNote").textContent), "読めないと言うこと");
    await openPage(page);
    must(await page.locator("#deepLink").isVisible(), "読み物への口が消えた（⚠ 前は「なぜそう言える？」の中から行けた）");
    const linkTarget = await page.locator("#deepLink").getAttribute("href");
    must(/[?&]ll=35\.65/.test(linkTarget), `行き先に場所が無い: ${linkTarget}`);
    return linkTarget;
  },
});

// **年代のチップに見出しを付けた**（2026-08-30。Owner が絵で決めた）。
//   **押す前に「いつ変わったか」と読まれていた**（利用者役 5 名中 3 名。実在の利用者ではない）。
//   **`docs/adr/0006` は「いつ変わったか」を言わないと決めている。**
//   **言わないと決めているのに、チップが言っているように見えていた。**
// **見出しは「問いへの近さ」順**（2026-08-31。Owner 判断）。
//   **名乗り「この土地は、昔なんだったのか？」に、いちばん大きい字で答える。**
//   **前は「確実性の高い順」**（`docs/adr/0030`）で、**どの土地でも見出しは地形分類だった。**
//   **実測（2026-08-30・利用者役 5 名中 3 名。実在の利用者ではない）**:
//     **春日部と軽井沢で「これは昔の答えではない」と読まれた。**
//     **春日部は「明治期は 田」を既に出していた。****見出しでなかっただけ。**
//
// **相手先が何を返すかは主張しない**（`CLAUDE.md` §9）。
//   **返ってきた明治期の値を控えてから、見出しがそれと合っているかを見る。**
//   **規則そのものは `test/check/next.mjs` ⑨ がブラウザ抜きで見る。****ここは画面を見る。**
// **トップと深掘りを、同じ主張で見る**（2026-08-31。Owner 指示）。
//   **同じ場所で、2 つの画面が別の答えを見出しにしていた。**
for (const [name, ll] of [["豊洲", TOYOSU], ["春日部", KASUKABE], ["軽井沢", "ll=36.3418,138.6353"]])
for (const [screen, path] of [["トップ", `/?${ll}`], ["深掘り", `/deep.html?${ll}`]]) {
  CASES.push({
    name: `${screen}の${name}で、見出しが「昔なんだったか」に答えている`,
    path, origin: NEXT_BASE, viewport: SP,
    async check(page) {
      await waitAnswer(page); await openPage(page);   // 狭い幅の出典の名は、説明を上げた先に在る
      // **器ではなく、落ち着いたこと（出典ラベルの字）を待つ**（`CLAUDE.md` §9）。
      //   **ラベルは明治期が返ってきてはじめて入る**ので、両方の画面でこれが使える。
      await waitFor(page, () => {
        const e = document.getElementById("glossSrc");
        return e && !e.hidden && (e.textContent ?? "").trim().length > 0;
      }, "出典のラベル");
      const r = await page.evaluate(() => {
        const A = window.KonjakuAnswer;
        const t = (s) => (document.querySelector(s)?.textContent ?? "").trim();
        const meijiText = t("#meiji");
        const src = document.getElementById("glossSrc");
        // **器の名前が画面ごとに違う。**トップは `#sub`／`#name`、深掘りは `#glossSub`／`#term`。
        const secondLine = document.getElementById("sub") ? t("#sub") : t("#glossSub");
        const landClass = document.getElementById("name") ? t("#name") : t("#term");
        const note = document.getElementById("glossNote");
        return {
          A: !!A,
          creditLabel: src && !src.hidden && src.checkVisibility() ? t("#glossSrc") : null,
          SOURCE: A ? A.SOURCE : {},
          heading: t("#gloss"),
          secondLine, landClass,
          note: note && !note.hidden ? t("#glossNote") : "",
          NONE: A ? A.MEIJI_NONE : {},
        };
      });
      must(r.A, "KonjakuAnswer が画面に読み込まれていない（⚠ この検査が何も見ていない）");
      must(r.heading.length > 2, `見出しが出ていない: ${JSON.stringify(r.heading)}`);

      // **見出しは、どの資料の話かを名乗る**（2026-08-31。Owner 指示）。
      //   **名乗らないと、見出しと 2 行目が繰り返しに読まれた**（利用者役 5 名中 3 名）。
      must(r.creditLabel !== null && r.creditLabel.length > 0,
        `出典のラベルが画面に出ていない: ${JSON.stringify(r.creditLabel)}`);
      must(!r.heading.includes(r.creditLabel),
        `見出しが出典名を抱えている（⚠ ラベルと二重）: 「${r.creditLabel}」／「${r.heading}」`);

      // **明治期が答えたかどうかで、見るところが変わる。**
      //   **明治期が答えなかったときは、2026-09-06 から地形分類が見出しに来る**
      //     （Owner 判断。hidetzu/konjaku#495）。**無いことは、答えの下の断りへ移した。**
      if (/^ここは .+ でした$/.test(r.heading)) {
        // **明治期が答えを返した土地。**
        must(r.creditLabel === r.SOURCE.meiji,
          `明治期の答えなのに、ラベルが違う: ${r.creditLabel}`);
        must(r.secondLine.startsWith(r.SOURCE.landform),
          `成り立ちが 2 行目に降りていない: ${JSON.stringify(r.secondLine)}`);
      } else if (Object.values(r.NONE).includes(r.heading)) {
        // **明治期も地形分類も無い土地。****言えるのは、なぜ無いかだけ。**
        must(r.creditLabel === r.SOURCE.meiji,
          `無い理由を言うのに、ラベルが違う: ${r.creditLabel}`);
      } else {
        // **明治期は無いが、地形分類が読めている土地。**
        must(r.creditLabel === r.SOURCE.landform,
          `地形分類が見出しなのに、⚠ ラベルが違う: ${r.creditLabel}`);
        // **無いことを消していないこと**（掟 §1）。**断りが引き受ける。**
        must(r.note, "明治期が無いことを、⚠ どこにも書いていない（⚠ 限界が消えた）");
        must(r.note.includes(r.SOURCE.meiji),
          `断りが、⚠ 何の資料の話か名乗っていない: ${JSON.stringify(r.note)}`);
      }
      return `${r.creditLabel}｜「${r.heading}」／ 2 行目「${r.secondLine || "（無し）"}」`
        + `／ 断り「${r.note || "（無し）"}」／ 区分 ${r.landClass}`;
    },
  });
}

// **初めて開いた人への案内**（2026-09-02。Owner 判断）。
//
// **実測（2026-09-02・375×667・本番）で、次の 2 つが出た**:
//     **最初の画面に押せるものが 14 個。****色で塗られていたのは 2 個だけ**
//       （現在地と、**出典**。**出典が主な操作と同じ強さで塗られていた**）
//     **板の 1 行目が、初回・共有リンク・地図を動かしたあとの 3 通りとも
//       「いまいる場所」と出ていた。****位置情報は 1 度も求めていない。**
//
// **静的検査（㉑）は字と構造しか見ない。****見えているか・触れるか・
//   出どころごとに変わるかは、ここでしか出ない。**
// **名乗りは、出どころごとに別の字になること。**
//   **字を書き写さない。****製品（`KonjakuAnswer.WHERE`）から借りる**
//     （書き写すと、言い直したときに製品ではなく検査が落ちる）。
//   **1 枚の中で、既定 → 地図を動かす → 現在地が取れない、の 3 つを通す。**
CASES.push({
  name: "板の名乗りが、いま出している場所の出どころを言う",
  path: "/", origin: NEXT_BASE, viewport: SP,
  async check(page) {
    const textOf = () => page.evaluate(() =>
      document.getElementById("kickText").textContent.trim());
    const answer = () => page.evaluate(() =>
      (document.getElementById("gloss").textContent ?? "").trim());
    const table = await page.evaluate(() => window.KonjakuAnswer?.WHERE ?? null);
    must(table && Object.keys(table).length === 7,
      "KonjakuAnswer.WHERE を読めていない（⚠ この検査が何も見ていない）");
    // **7 通りが別の字であること**（揃えて 1 つに潰さない）。
    must(new Set(Object.values(table)).size === 7,
      `名乗りの 7 通りに同じ字がある: ${Object.values(table).join(" / ")}`);

    // 1. **初めて開いたとき。****位置情報は 1 度も求めていない。**
    await waitAnswer(page);
    const defaults = await textOf();
    must(defaults === table.default, `初めて開いたときの名乗りが違う: 「${defaults}」`);
    must(defaults !== table.here, "初めて開いたのに、いる場所だと名乗っている");

    // 2. **地図を引いたあと。**
    //   **引く場所を決め打ちしない。****地図が受ける点を、その場で測って選ぶ。**
    //     **実際に踏んだ（2026-09-02）**: **(187,300) を決め打ちしたら、単体では緑・
    //       全件で赤になった。****豊洲は年代が 7 つあって板が高く、その点は板の上だった。**
    //       **控えが冷えていると板が低くなるので、単体では偶然地図に当たっていた。**
    //     **「引けなかった」を「名乗りが変わらない」と読み違えていた。**
    const dragPoints = await page.evaluate(() => {
      // **検索欄と、下から出る物のあいだ。****ここが、いちばん広い地図の帯域。**
      const field = document.getElementById("bar").getBoundingClientRect();
      const band = { top: Math.min(...["card", "say"].map((i) => document.getElementById(i))
          .filter((e) => e.checkVisibility()).map((e) => e.getBoundingClientRect().top)) };   // 地図の下の端
      const x = Math.round(innerWidth / 2);
      const y = Math.round((field.bottom + band.top) / 2);
      const t = document.elementFromPoint(x, y);
      return { x, y, accept: t ? (t.id || t.className || t.tagName) : "（何も無い）",
               map: !!(t && (t.id === "map" || t.closest?.("#map"))),
               fieldBottom: Math.round(field.bottom), aboveBand: Math.round(band.top) };
    });
    must(dragPoints.map,
      `地図を引ける点が無い（${dragPoints.x},${dragPoints.y} は ${dragPoints.accept} が受ける ／ `
      + `検索欄の下 ${dragPoints.fieldBottom} ／ 帯の上 ${dragPoints.aboveBand}）`);
    await page.mouse.move(dragPoints.x, dragPoints.y);
    await page.mouse.down();
    await page.mouse.move(dragPoints.x - 60, dragPoints.y - 40, { steps: 8 });
    await page.mouse.up();
    await page.waitForFunction(
      (w) => document.getElementById("kickText").textContent.trim() === w,
      table.map, { timeout: 30000 })
      .catch(async (e) => {
        const current = await page.evaluate(() => ({
          text: document.getElementById("kickText").textContent.trim(),
          answerTexts: document.getElementById("gloss").textContent.trim(),
        }));
        throw new Error(`地図を引いても名乗りが変わらない: 待った「${table.map}」`
          + ` ／ いま「${current.text}」／ 答え「${current.answerTexts}」／ ${e.message.slice(0, 60)}`);
      });
    const afterDrag = await textOf();
    const answerAfterDrag = await answer();
    must(answerAfterDrag.length > 2, "地図を引いたら答えが消えた");

    // 3. **現在地が取れないとき。****出ている答えは消さない。**
    //   **端末の位置情報そのものは呼ばない**（相手の答えに依存する検査にしない）。
    //   **「取れなかった」側だけを、こちらで作る。**
    await page.evaluate(() => {
      Object.defineProperty(navigator, "geolocation", {
        configurable: true,
        value: { getCurrentPosition: (_ok, ng) => ng({ code: 1, message: "denied" }) },
      });
    });
    await page.click("#here");
    // **断りは、名乗りとは別の行に出る**（名乗りの行には入らない。器が狭い）。
    await page.waitForFunction(
      () => {
        const n = document.getElementById("say");
        return !n.hidden && /現在地を取得できませんでした/.test(n.textContent);
      }, null, { timeout: 30000 })
      .catch(() => { throw new Error("現在地が取れなかったのに、断りが出ない") });
    const onFailure = await page.evaluate(() =>
      document.getElementById("say").textContent.trim());
    // **名乗りは、断りに置き換わらない**（どこを見ているかは残る）。
    must(await textOf() === table.map, `断りが、名乗りを消している: 「${await textOf()}」`);
    const answerOnFailure = await answer();
    // **答えは残っている**（Owner 判断。消すと画面が空になる）。
    must(answerOnFailure === answerAfterDrag,
      `現在地が取れなかったら、答えが変わった: 「${answerAfterDrag}」→「${answerOnFailure}」`);
    // **ただし、残っているものが何かを言い直している**（断りだけだと嘘になる）。
    const isContinuing = await page.evaluate((f) => window.KonjakuAnswer.WHERE_STILL[f], "map");
    must(onFailure.includes(isContinuing),
      `断りが、いま出ているものを言っていない: 「${onFailure}」（⚠ 「${isContinuing}」が要る）`);
    must(!onFailure.includes("東京・豊洲"),
      `渋谷を見ている人に「東京・豊洲」と言っている: 「${onFailure}」`);

    // 4. **現在地が取れたとき。****ここだけが、本当にいる場所。**
    //   **端末の位置情報は呼ばない**（相手の答えに依存する検査にしない）。
    //     **「取れた」側を、こちらで作る。**座標は春日部。
    await page.evaluate(() => {
      Object.defineProperty(navigator, "geolocation", {
        configurable: true,
        value: { getCurrentPosition: (ok) =>
          ok({ coords: { longitude: 139.7523, latitude: 35.9756 } }) },
      });
    });
    await page.click("#here");
    await page.waitForFunction(
      (w) => document.getElementById("kickText").textContent.trim() === w,
      table.here, { timeout: 30000 })
      .catch((e) => { throw new Error(
        `現在地が取れたのに、いる場所だと名乗らない: ${e.message.slice(0, 120)}`); });

    // 5. **検索で選んだとき。****住所検索の答えは、こちらで作る**
    //   （外の相手がいま何を返すかを、この検査は主張しない。`CLAUDE.md` §9）。
    //   **通るのは製品の道**（送信 → 並べ替え → 候補を押す）。**中の変数は触らない。**
    await page.route("**/address-search/AddressSearch**", (route) => route.fulfill({
      status: 200, contentType: "application/json",
      body: JSON.stringify([{
        geometry: { type: "Point", coordinates: [139.7016, 35.6580] },
        properties: { title: "東京都渋谷区渋谷", dataSource: "1", addressCode: "13113" },
      }]),
    }));
    await page.fill("#q", "渋谷");
    await page.press("#q", "Enter");
    await page.waitForFunction(
      () => document.querySelectorAll("#hits button").length > 0,
      null, { timeout: 30000 })
      .catch(() => { throw new Error("検索の候補が出ない") });
    await page.click("#hits button");
    await page.waitForFunction(
      (w) => document.getElementById("kickText").textContent.trim() === w,
      table.search, { timeout: 30000 })
      .catch((e) => { throw new Error(
        `検索で選んだのに、そう名乗らない: ${e.message.slice(0, 120)}`); });

    return `既定「${defaults}」→ 引いたあと「${afterDrag}」→ 取れないとき「${onFailure}」`
         + ` → 取れたとき「${table.here}」→ 検索「${table.search}」`
         + `（引いた点 ${dragPoints.x},${dragPoints.y}）`;
  },
});

CASES.push({
  name: "覚えた場所が壊れている・置けないときは、⚠ 覚えていないのと同じに動く",
  path: "/", origin: NEXT_BASE, viewport: SP,
  async check(page) {
    await waitAnswer(page);
    must(await page.evaluate((k) => sessionStorage.getItem(k), remembered) === null, "何も選んでいないのに覚えている");
    for (const text of ["{", "null", "[]", '{"lat":35.7,"lon":999,"from":"map","ll":""}',
      '{"lat":35.7,"lon":139.7,"from":"toString","ll":""}', '{"lat":35.7,"lon":139.7,"from":"kept","ll":""}', '{"lat":null,"lon":null,"from":"map","ll":""}']) {
      await page.evaluate(([k, v]) => sessionStorage.setItem(k, v), [remembered, text]);
      await reopen(page, () => page.reload());
      must(await sourceLabel(page) === "default", `壊れた控え ${text} で、既定の場所が出ない: ${await sourceLabel(page)}`);
    }
    await page.addInitScript(() => Object.defineProperty(window, "sessionStorage",
      { get() { throw new DOMException("使えない", "SecurityError"); } }));
    await reopen(page, () => page.reload());
    await chooseOnMap(page);
    must(await sourceLabel(page) === "map", "置けないと、地図を動かせない");
    return "壊れた 7 通りは既定の場所・置けなくても地図は動く";
  },
});

// **共有リンクで開いた人は、別の名乗りになること。**
CASES.push({
  name: "共有リンクで開いたら、いる場所だとは名乗らない",
  path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport: SP,
  async check(page) {
    await waitAnswer(page);
    const r = await page.evaluate(() => ({
      text: document.getElementById("kickText").textContent.trim(),
      table: window.KonjakuAnswer?.WHERE ?? null,
    }));
    must(r.table, "KonjakuAnswer.WHERE を読めていない（⚠ この検査が何も見ていない）");
    must(r.text === r.table.link, `共有リンクの名乗りが違う: 「${r.text}」`);
    must(r.text !== r.table.here, "共有リンクで開いたのに、いる場所だと名乗っている");
    must(r.text !== r.table.default, "共有リンクで開いたのに、既定の場所だと名乗っている");
    return `「${r.text}」`;
  },
});
for (const [width, fontScale] of [[320, 1], [390, 1.25], [320, 2], [390, 2]]) CASES.push({
  name: `見出しの「でした」を途中で折り返さず、横にもはみ出さない（${width}px・字 ${fontScale * 100}%）`,
  path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport: { width: width, height: 740 },
  async check(page) {
    await page.evaluate((b) => { document.documentElement.style.fontSize = `${b * 100}%`; }, fontScale);
    await waitAnswer(page);
    const r = await page.evaluate(() => {
      const g = document.getElementById("gloss"), text = g.textContent, w = document.createTreeWalker(g, NodeFilter.SHOW_TEXT);
      const top = [];   // 「でした」の 3 文字が、それぞれどの高さに在るか
      for (let n, i = 0; (n = w.nextNode()); i += n.length) for (let k = 0; k < n.length; k++) if (i + k >= text.length - 3) {
        const q = document.createRange(); q.setStart(n, k); q.setEnd(n, k + 1); top.push(Math.round(q.getBoundingClientRect().top));
      }
      return { text, top, overflows: g.scrollWidth > g.clientWidth || document.documentElement.scrollWidth > innerWidth };
    });
    must(/でした$/.test(r.text), `見出しが「でした」で終わっていない（この検査が何も見ていない）: ${r.text}`);
    must(r.top.length === 3 && new Set(r.top).size === 1, `「でした」が途中で折れている: ${r.top.join()}`);
    must(!r.overflows, "見出しか画面が、横にはみ出している");
    return r.text;
  },
});
CASES.push({
  name: "途中で切ると意味が変わる見出しは、答えの段でも切らずに全部出す。ほかは 2 行まで",
  path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport: { width: 320, height: 640 },
  async check(page) {
    await waitAnswer(page);
    const r = await page.evaluate(() => {
      const g = document.getElementById("gloss"), K = window.KonjakuWords, output = { all: 0, cut: 0, offenders: [] };
      for (const name of Object.keys(K.GROUND_GLOSS)) {
        const canTruncate = K.glossCuttable(name);
        g.textContent = `ここは ${name}（${K.GROUND_GLOSS[name]}）`; g.classList.toggle("ans--cut", canTruncate);
        const row = Math.round(g.clientHeight / parseFloat(getComputedStyle(g).lineHeight)), hiddenPart = g.scrollHeight > g.clientHeight + 1 || getComputedStyle(g).webkitLineClamp !== "none";   // 字が大きいと切れる形も、切れたとみなす
        if (canTruncate ? row > 2 : hiddenPart) output.offenders.push(`${name}（${row} 行${hiddenPart ? "・切れた" : ""}）`);
        output[canTruncate ? "cut" : "all"]++;
      }
      return output;
    });
    must(r.all > 0 && r.cut > 0, `見る見出しが無い（この検査が何も見ていない）: ${JSON.stringify(r)}`);
    must(!r.offenders.length, r.offenders.join("・"));
    return `切らない ${r.all}・2 行まで ${r.cut}`;
  },
});
