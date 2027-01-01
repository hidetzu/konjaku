// 別の端末へ渡して受け取る流れの検査。保存一覧で渡し、受け取り画面で受け取り、一覧へ戻るまでを通す。
import { NEXT_BASE, must } from "../lib.mjs";
import { TOYOSU, SP, waitFor, townNameFilled, waitAnswer, PC } from "../lib-page.mjs";
import { openLinkRoute, handoffEndpoint, toPoint, viewInTab, rowsOf, put, seedList } from "../lib-saved.mjs";

export const CASES = [];

CASES.push({
  // **端末をまたぐ流れ**（`docs/adr/0048` の 3）。**サーバに置かない。**
  //   **スマホで保存 → リンクを作る → 別の端末で開く → 足す**、を通しで見る。
  // **別の端末は、別の器で作る**（`localStorage` も別）。
  //   **同じ器で見ると、渡さなくても在るので、何も確かめていないことになる。**
  name: "スマホで保存したものを、別の端末で受け取れる",
  path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport: SP,
  setup: (page) => page.context().grantPermissions(["clipboard-read", "clipboard-write"],
    { origin: NEXT_BASE }),
  async check(page) {
    await waitAnswer(page);
    await waitFor(page, () => !document.getElementById("share").hidden, "判定");
    await page.locator("#save").click();
    await waitFor(page,
      () => document.getElementById("save").getAttribute("aria-pressed") === "true", "保存ずみ");
    await townNameFilled(page);   // リンクには町名も載る
    // **一覧は画面になった**（2026-09-01）。**地図の上の板は無い。**
    await page.goto(`${NEXT_BASE}/saved.html`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(400);
    // **リンクの道は、合言葉の板の中に畳んである**（2026-08-29。`docs/adr/0072`）。
    //   **入口を押して板を開き、畳みを開いてから触る。**
    await openLinkRoute(page);
    const target = await page.evaluate(() => {
      const h = document.getElementById("handOut");
      const r = h.getBoundingClientRect();
      return { isVisible: h.checkVisibility(), text: h.textContent.trim(),
               w: Math.round(r.width), h: Math.round(r.height) };
    });
    must(target.isVisible, "保存があるのに、別の端末へ渡す口が出ない");
    must(target.h >= 44, `渡す口が 44 を割っている: ${target.w}x${target.h}`);

    await page.evaluate(() => navigator.clipboard.writeText(""));
    await page.locator("#handOut").click();
    await page.waitForTimeout(800);
    const url = await page.evaluate(() => navigator.clipboard.readText());
    must(url && /#\S/.test(url), `渡すリンクに中身が入っていない: ${url}`);
    // **長すぎる URL は、開いた先で切れる**（実用上 2000 文字）
    must(url.length <= 2000, `渡すリンクが長すぎる（${url.length} 文字）`);

    // **リンクの行き先は受け取り口**（2026-08-30）。**地図の上では受けない。**
    //   **前はトップ（`/?take=`）で受けていて、受け取る画面が 2 つあった。**
    //   **同じ問いに答える画面が 2 つあると、片方だけ直る**（実際にそうなった）。
    must(/\/take#/.test(url), `リンクが受け取り口を指していない: ${url.slice(0, 60)}`);
    // **荷物を `?` に載せない**（2026-08-30 に直した）。
    //   **クエリは HTTP のリクエスト行に載る。****開いた瞬間に配信元へ届く。**
    //   **画面は「サーバを通さずに渡す」と言っている。****`#` にして初めて字義どおりになる。**
    must(!/[?&]take=/.test(url), `荷物がクエリに載っている（配信元へ届く）: ${url.slice(0, 60)}`);

    // **別の端末で開く**（器を分ける。localStorage も別）
    const another = await page.context().browser().newContext({ viewport: { width: 1440, height: 950 } });
    const p2 = await another.newPage();
    await p2.goto(url.replace(/^https?:\/\/[^/]+/, NEXT_BASE), { waitUntil: "domcontentloaded" });
    // **見せてから押してもらう一歩は無い**（2026-08-30）。**そのまま一覧へ進む。**
    await p2.waitForFunction(() => location.pathname.endsWith("/saved")
      && document.querySelectorAll("#listItems li").length > 0, null, { timeout: 20000 });
    const after = await p2.evaluate(() => ({
      heading: document.querySelector(".list__h")?.textContent.trim() ?? "",
      said: document.getElementById("listSaid").textContent.trim(),
      cached: JSON.parse(localStorage.getItem("konjaku-next-saved-v1") ?? "[]").length,
      entry: document.querySelector(".brand__name")?.getAttribute("href") === "./",
      staysInUrl: !!location.hash,
      deep: [...document.querySelectorAll("#listItems a")].map((a) => a.getAttribute("href")),
    }));
    must(/件を足しました/.test(after.said), `何を足したかを言っていない: ${after.said}`);
    must(after.cached > 0, `足したのに、控えが増えていない（${after.cached} 件）`);
    // **足したあとに `?take=` を残さない**（2026-08-30 に踏んだ）。
    //   **残ると、読み込み直しでまた同じ問いが出る。**
    //   **履歴とアドレス欄に荷物が残り、そのまま共有すると場所を配る。**
    must(!after.staysInUrl, "足したのに、URL に take= が残っている");
    // **受け取ったあと、深掘りへ行ける**（`docs/adr/0049`「PC は深掘りする場所」）
    must(after.deep.length > 0 && after.deep.every((h) => /deep\?ll=/.test(h)),
      `受け取った場所から深掘りへ行けない: ${JSON.stringify(after.deep)}`);
    must(/保存した場所/.test(after.heading), `一覧へ進んでいない: ${after.heading}`);
    must(after.entry, "足したのに、アプリへ戻る道が無い");
    await another.close();
    return `${url.length} 文字のリンク → ${after.cached} 件（「${after.said}」）`;
  },
},

{
  // **共有シートを持つ端末でしか出ない不具合**（Owner が実機で 2 度踏んだ）。
  //   **手元の Chromium に `navigator.share` は無いので、上のケースは
  //     写す側の道しか通っていない。****持っているふりをして、渡す荷物を見る。**
  // **題や説明を付けると、受け取ったアプリが URL とつなげて 1 本の字にする。**
  //   **貼っても開けない。****つなぎ方は向こうが決めるので、前にも後ろにも置けない。**
  name: "手渡しのリンクは、共有シートへ URL だけを渡す",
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
    await waitFor(page, () => !document.getElementById("share").hidden, "判定");
    await page.locator("#save").click();
    await waitFor(page,
      () => document.getElementById("save").getAttribute("aria-pressed") === "true", "保存ずみ");
    await townNameFilled(page);   // リンクには町名も載る
    // **一覧は画面になった**（2026-09-01）。**地図の上の板は無い。**
    await page.goto(`${NEXT_BASE}/saved.html`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(400);
    await openLinkRoute(page);
    await page.locator("#handOut").click();
    await page.waitForTimeout(600);

    const provided = await page.evaluate(() => globalThis.__provided);
    must(provided, "共有シートへ何も渡していない");
    const keyName = Object.keys(provided).sort().join(",");
    must(keyName === "url", `URL 以外も渡している（${keyName}）。貼ったときに 1 本につながる`);
    const nonAscii = [...provided.url].filter((c) => c.charCodeAt(0) > 126);
    must(nonAscii.length === 0,
      `渡したものに ASCII でない字が混ざっている: ${nonAscii.slice(0, 12).join("")}`);
    must(/\/take#\S/.test(provided.url), `渡したものがリンクの形をしていない: ${provided.url.slice(0, 60)}`);
    return `渡したのは ${keyName} だけ（${provided.url.length} 文字・ASCII でない字 0）`;
  },
});

CASES.push({
  name: "受け取り口で合言葉を打つと、そのまま一覧へ進む",
  path: "/take", origin: NEXT_BASE, viewport: PC,
  setup: (page) => handoffEndpoint(page),
  async check(page) {
    // **預けるところから、本物の口を通す**（合言葉を手で決めない）。
    const code = await page.evaluate(async () => {
      const compressed = async (t) => {
        const s = new Blob([t]).stream().pipeThrough(new CompressionStream("gzip"));
        return KonjakuSaved.bytes2b64(new Uint8Array(await new Response(s).arrayBuffer()));
      };
      const list = [
        { lat: 35.65531, lon: 139.79672, name: "東京都江東区豊洲三丁目", value: "旧水部", at: 3 },
        { lat: 35.64, lon: 139.79, name: "東京都江東区東雲一丁目", value: "埋立地", at: 2 },
      ];
      const payload = await KonjakuSaved.toText(list, compressed);
      const res = await fetch("/api/handoff", { method: "POST",
        headers: { "content-type": "application/json" }, body: JSON.stringify({ payload }) });
      return (await res.json()).code;
    });
    must(/^[0-9A-HJKMNP-TV-Z]{8}$/.test(code ?? ""), `合言葉を預けられていない: ${code}`);
    // **打ち写しの揺れを、実際に入れて確かめる**（小文字と区切り）
    await page.locator("#recvIn").fill(
      code.toLowerCase().replace(/^(.{4})(.{4})$/, "$1-$2"));
    await page.locator("#recvGo").click();
    // **見せてから押してもらう一歩は無い**（2026-08-30。Owner 判断）。
    //   **そのまま一覧へ進む。****何が起きたかは、進んだ先で字にする**（`docs/adr/0026`）。
    await waitFor(page, () => document.querySelectorAll("#listItems li").length > 0, "一覧の行");
    const r = await page.evaluate(() => ({
      path: location.pathname,
      // **言ったあと、URL から数を落とす**（読み込み直しで、また同じことを言わない）
      remaining: new URL(location.href).searchParams.has("added"),
      said: document.getElementById("listSaid").textContent.trim(),
      isVisible: document.getElementById("listSaid").checkVisibility(),
      rows: document.querySelectorAll("#listItems li").length,
      classNames: (JSON.parse(localStorage.getItem("konjaku-next-saved-v1") ?? "[]")[0] ?? {}).name,
      cached: JSON.parse(localStorage.getItem("konjaku-next-saved-v1") ?? "[]").length,
    }));
    must(/\/saved$/.test(r.path), `一覧へ進んでいない（いま ${r.path}）`);
    must(r.cached === 2, `足したのに控えが 2 件でない（${r.cached} 件）`);
    must(r.rows === 2, `一覧に並んでいない（${r.rows} 行）`);
    must(r.classNames === "東京都江東区豊洲三丁目", `名前が欠けている: ${JSON.stringify(r.classNames)}`);
    // **押したのに無言にしない**（`docs/adr/0026`）
    must(r.isVisible && /2 件を足しました/.test(r.said),
      `何を足したかを言っていない: ${JSON.stringify(r.said)}`);
    must(!r.remaining, "言ったあとも URL に数が残っている（⚠ 読み込み直しで、また同じことを言う）");
    return `${code} を小文字と区切りつきで打って ${r.path} へ ／「${r.said}」`;
  },
});
// ---- 共有の板と「戻る」、2 度目の合言葉 ----
CASES.push({
  name: "共有の板は「戻る」で板だけが閉じ、使える間は同じ合言葉を出す", path: "/about", origin: NEXT_BASE, viewport: SP,
  async setup(page) {
    page.deposited = 0; let n = 0;
    await seedList(20)(page);
    await page.route("**/api/handoff", (r) => { page.deposited++; return r.fulfill({ json: { code: `WWWWWWW${++n}`, ttl_sec: 300 } }); });
    // 時計だけを進められるようにする（5 分は待てない）
    await page.addInitScript(() => { const original = Date.now; window.advanced = 0; Date.now = () => original() + window.advanced; });
  },
  async check(page) {
    await page.goto(`${NEXT_BASE}/saved`); await waitFor(page, () => document.getElementById("crossDev").checkVisibility(), "ボタン");
    const inspect = () => page.evaluate(() => ({ path: location.pathname, sheet: document.getElementById("code").checkVisibility(), focus: document.activeElement.id,
      word: document.getElementById("codeWord").textContent, rest: document.getElementById("codeLeft").textContent, note: document.getElementById("codeNote").textContent, historyLength: history.length }));
    const open = async () => { await page.locator("#crossDev").click(); await waitFor(page, () => document.getElementById("byCode").checkVisibility(), "渡し方"); };
    const show = async () => { await open(); await page.locator("#byCode").click(); await waitFor(page, () => document.getElementById("codeWord").checkVisibility(), "合言葉"); return inspect(); };
    const closed = async (whenAt) => { await waitFor(page, () => !document.getElementById("code").checkVisibility() && !history.state?.["共有"], `${whenAt}: 閉じること`);
      const r = await inspect(); must(r.path === "/saved" && r.focus === "crossDev", `${whenAt}: ${JSON.stringify(r)}`); };
    // 知らせの場所は、空でも消さない。先に在るので、出たときに読み上げられる
    await open(); must(await page.evaluate(() => { const e = document.getElementById("codeNote"); return !e.textContent && getComputedStyle(e).display !== "none"; }), "知らせの場所が、空のときに消えている");
    await page.locator("#codeClose").click(); await closed("開いただけで閉じる");
    const one = await show();
    must(one.word === "WWWWWWW1" && /^あと (5 分 0|4 分 5\d) 秒使えます$/.test(one.rest), `1 度目: ${JSON.stringify(one)}`);
    await page.evaluate(() => history.back()); await closed("戻る");
    await page.evaluate(() => { window.advanced += 30000; });
    const two = await show();
    must(two.word === one.word && page.deposited === 1 && /^あと 4 分 (30|2\d) 秒使えます$/.test(two.rest), `2 度目: ${page.deposited} 回送った ${JSON.stringify(two)}`);
    await page.locator("#codeClose").click(); await closed("閉じる");
    // 開いて閉じるたびに履歴が積もらない
    const before = (await inspect()).historyLength; await open(); await page.locator("#codeClose").click(); await closed("もう一度閉じる");
    must((await inspect()).historyLength === before, "開いて閉じるたびに、履歴が増える");
    // 広い幅では、板を出したまま別の場所を選べる。閉じて履歴が戻っても、選んだ場所を覚えている
    await page.setViewportSize(PC); await waitFor(page, () => document.querySelector("#listItems a").getAttribute("href").startsWith("./deep?"), "広い幅の形");
    await open(); await page.locator("#listItems a").nth(2).click();
    await waitFor(page, () => history.state?.["読む"]?.lat === 35.02, "選んだ場所");
    await page.locator("#codeClose").click(); await closed("選んで閉じる");
    must(await page.evaluate(() => history.state?.["読む"]?.lat) === 35.02, "板を閉じたら、選んだ場所が前のものに戻った");
    await page.setViewportSize(SP); await waitFor(page, () => document.querySelector("#listItems a").getAttribute("href").startsWith("./?"), "狭い幅の形");
    // 期限が来たら、開いたままでも消える。押すと新しく出す
    await show(); await page.evaluate(() => { window.advanced += 300000; });
    await waitFor(page, () => document.getElementById("codeNote").textContent !== "", "期限の断り");
    const expired = await inspect();
    const notice = () => page.evaluate(() => {
      const rect = (id) => document.getElementById(id).getBoundingClientRect(), heading = rect(document.getElementById("codeTitle").checkVisibility() ? "codeTitle" : "codeBack");
      const e = document.getElementById("codeNote"), next = rect(document.getElementById("byCode").checkVisibility() ? "byCode" : "codeBody"), q = e.getBoundingClientRect();
      return { roleName: e.getAttribute("role"), isVisible: e.checkVisibility(), fromTop: Math.round(q.top - heading.bottom), toBottom: Math.round(next.top - q.bottom) };
    });
    const actual = await notice();
    must(actual.isVisible && actual.roleName === "status" && actual.fromTop >= 0 && actual.fromTop <= 16 && actual.toBottom >= 0, `知らせが、見出しのすぐ下に無い: ${JSON.stringify(actual)}`);
    must(expired.sheet && !expired.word && expired.note === "この合言葉は、時間を過ぎたので使えません。" && page.deposited === 1, `期限: ${page.deposited} 回 ${JSON.stringify(expired)}`);
    await page.locator("#byCode").click(); await waitFor(page, () => document.getElementById("codeWord").checkVisibility(), "新しい合言葉");
    const third = await inspect(); must(third.word === "WWWWWWW2" && third.note === "" && page.deposited === 2, `出し直し: ${JSON.stringify(third)}`);
    // 板を出したまま読み込み直しても、「戻る」は空振りしない。合言葉は忘れる
    await page.reload(); await waitFor(page, () => document.getElementById("byCode").checkVisibility(), "読み込み直したあとの板");
    await page.evaluate(() => history.back()); await closed("読み込み直して戻る");
    await page.evaluate(() => history.back()); await page.waitForURL(/\/about$/);
    return "戻るで板だけ・2 度目も同じ・期限で消える・もう一度戻ると前の画面";
  },
});
CASES.push({
  name: "一覧から受け取り口へ行って受け取ると、次の「戻る」1 回で前の画面へ", path: "/about", origin: NEXT_BASE, viewport: SP,
  check: (page) => viewInTab(page, async ({ open, deposit }) => {
    const L = await open("/about");
    await L.evaluate(() => { location.href = "/saved"; }); await L.waitForURL(/\/saved$/);
    const receive = async (text) => {
      await L.locator("#takeLink").click(); await L.waitForURL(/\/take$/);
      await L.locator("#recvIn").fill(await deposit(L, [toPoint("春日部"), toPoint("東雲")])); await L.locator("#recvGo").click();
      await L.waitForURL(/\/saved$/); await waitFor(L, () => document.getElementById("listSaid")?.checkVisibility(), "何件足したか");
      must(await L.locator("#listSaid").textContent() === text, `言い方が違う: ${await L.locator("#listSaid").textContent()}`);
      must(await L.evaluate(() => sessionStorage.getItem("konjaku.received")) === null, "受け取った件数を、置いたままにしている");
    };
    await receive("2 件を足しました。"); await rowsOf(L, 2, "受け取った");
    await L.evaluate(() => { document.getElementById("listSaid").hidden = true; });
    await receive("2 件とも、もう保存してありました。");
    // 上の「← 保存した場所」でも、一覧が 2 つ並ばない
    await L.locator("#takeLink").click(); await L.waitForURL(/\/take$/);
    await L.locator("#phoneBack").click(); await L.waitForURL(/\/saved$/);
    await L.evaluate(() => history.back()); await L.waitForURL(/\/about$/, { timeout: 5000 });
    return "受け取る 2 回 → 戻る 1 回で前の画面";
  }, { cached: "[]" }),
});

// ---- 1 件も無いときと、合言葉で受け取る口 ----
CASES.push({
  name: "1 件も無い一覧から、地図と受け取り口へ 1 押しで行け、受け取ると一覧に並ぶ", path: "/about", origin: NEXT_BASE, viewport: SP,
  check: (page) => viewInTab(page, async ({ open, deposit }) => {
    const L = await open("/saved");
    const button = (t) => t.evaluate(() => Object.fromEntries([["map", ".list__find"], ["receive", "#takeLink"], ["provide", "#crossDev"]]
      .map(([k, s]) => [k, document.querySelector(s).checkVisibility()])));
    const zero = await button(L);
    must(zero.map && zero.receive && !zero.provide, `0 件の口が違う: ${JSON.stringify(zero)}`);
    await L.locator(".list__find").click();
    await L.waitForURL((u) => u.pathname === "/" && !u.search);
    await L.goBack(); await waitFor(L, () => document.getElementById("takeLink").checkVisibility(), "受け取り口への道");
    await L.locator("#takeLink").click();
    await L.waitForURL(/\/take$/);
    await L.locator("#recvIn").fill(await deposit(L, [toPoint("春日部"), toPoint("東雲")]));
    await L.locator("#recvGo").click();
    await L.waitForURL(/\/saved/); await rowsOf(L, 2, "受け取った");
    // 1 件でも在れば、地図へのボタンは引っ込み、受け取る口は残る
    const two = await button(L);
    must(!two.map && two.receive && two.provide, `2 件の口が違う: ${JSON.stringify(two)}`);
    // 書けない控えのときは、受け取っても残らないので誘わない
    await put(L, "読めない控え"); await L.reload();
    await waitFor(L, () => document.getElementById("listEmpty").checkVisibility(), "読めないときの字");
    const hasFailed = await button(L);
    must(!hasFailed.receive && !hasFailed.provide && hasFailed.map, `読めないときの口が違う: ${JSON.stringify(hasFailed)}`);
    return "0 件 → 地図・受け取る → 2 件";
  }, { cached: "[]" }),
});
for (const [width, height, fontScale] of [[390, 664, 1], [320, 568, 1], [320, 568, 2], [1280, 800, 1]]) CASES.push({
  name: `1 件も無い一覧と受け取り口が、切れず、44px を割らない（${width}x${height}${fontScale > 1 ? "・字 200%" : ""}）`,
  path: "/saved", origin: NEXT_BASE, viewport: { width: width, height: height }, setup: async (page) => { await handoffEndpoint(page); await seedList(0, fontScale)(page); },
  async check(page) {
    const measure = (caseName) => page.evaluate(() => {
      const offenders = [];
      for (const e of document.querySelectorAll("main a,main button,main input,main p,main li,main h1,main h2")) {
        if (!e.checkVisibility()) continue;
        const q = e.getBoundingClientRect(), name = e.id || e.className;
        if (q.left < 0 || q.right > innerWidth + .5 || e.scrollWidth > e.clientWidth + 1 && e.clientWidth) offenders.push(`${name} がはみ出す・切れる`);
        if (e.matches("a,button,input") && (q.width < 44 || q.height < 44)) offenders.push(`${name} が ${q.width}x${q.height}`);
      }
      const lastPoints = Math.max(...[...document.querySelectorAll("main a,main button,main p")].filter((e) => e.checkVisibility()).map((e) => e.getBoundingClientRect().bottom)) + scrollY;
      return { x: document.documentElement.scrollWidth - innerWidth, offenders, bottomMargin: document.documentElement.scrollHeight - lastPoints };
    }).then((r) => must(r.x <= 0 && !r.offenders.length && r.bottomMargin >= 16, `${caseName}: ${JSON.stringify(r)}`));
    await waitFor(page, () => document.getElementById("takeLink").checkVisibility(), "受け取り口への道");
    await measure("0 件");
    // 行き来する 2 つの画面で、地の色が同じ。塗っていない所は、ブラウザの地の色（Canvas）
    const ground = () => page.evaluate(() => { const e = document.body.appendChild(document.createElement("i")); e.style.color = "Canvas"; const original = getComputedStyle(e).color; e.remove();
      const color = getComputedStyle(document.body).backgroundColor; return color === "rgba(0, 0, 0, 0)" ? original : color; });
    const listGround = await ground();
    await page.locator("#takeLink").click(); await page.waitForURL(/\/take$/);
    await measure("受け取る");
    must(await ground() === listGround, `地の色が、一覧（${listGround}）と違う: ${await ground()}`);
    must(await page.evaluate(() => getComputedStyle(document.getElementById("recvIn"), "::placeholder").fontWeight) === "400", "見本の字が、入っている字と同じ太さに見える");
    const box = await page.evaluate(() => ({ count: document.querySelectorAll("main input").length,
      y: document.getElementById("recvGo").getBoundingClientRect().top >= document.getElementById("recvIn").getBoundingClientRect().bottom }));
    must(box.count === 1 && box.y, `箱が 1 つで、ボタンがその下に無い: ${JSON.stringify(box)}`);
    await page.locator("#recvIn").fill("01234567"); await page.locator("#recvGo").click();
    await waitFor(page, () => !document.getElementById("recvAgain").hidden, "出し直しの案内");
    await measure("受け取れない");
    return "0 件・受け取る・受け取れない";
  },
});
