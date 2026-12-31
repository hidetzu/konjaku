// 画面から画面へ移る検査。地図・保存一覧・くわしく・文の画面を行き来しても、場所と見かたが保たれることを見る。
import { NEXT_BASE, must } from "../lib.mjs";
import { raise, toFormation, answerPlace, isSamePlace, answerCatchesUp, remembered, chooseOnMap, reopen, sourceLabel, mapState } from "../lib-map.mjs";
import { TOYOSU, URAYASU, KASUKABE, SP, waitFor, whenShown, waitAnswer, waitEras, openPage, PC, screenReady } from "../lib-page.mjs";
import { viewInTab, put, many } from "../lib-saved.mjs";

export const CASES = [];
CASES.push(

  {
    // **保存は「散歩を中断せずに残し、家で続きを見る」の要**（`docs/adr/0064`）。
    //   **β では 18 日間 0 件だった。****押せる形になっていなかった。**
    // **ここで見るのは、押した結果が本当に残り、本当に戻れること。**
    name: "保存すると一覧に残り、押すとその地点へ戻る", path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport: SP,
    async check(page) {
      await waitAnswer(page);
      await waitFor(page, () => !document.getElementById("share").hidden, "判定");
      const target = await page.evaluate(() => {
        const b = document.getElementById("save").getBoundingClientRect();
        return { w: Math.round(b.width), h: Math.round(b.height) };
      });
      must(target.w >= 44 && target.h >= 44, `保存の的が 44×44 を割っている: ${target.w}x${target.h}`);
      // いつも出ている入口は、上の帯の ★ 1 本だけ。下の帯は、地図の見かたを替える席になった。
      //   保存した直後の 1 行にも道が出る（2026-12-30）。押すまでは出ない。
      //   **前はカードの中に `#savedOpen` があり、地図の上に板が開いた。**
      //   **入口が幅によって 1 本だったり 2 本だったりしたので、帯に寄せた。**
      must(await page.evaluate(() => !document.getElementById("savedOpen")),
        "⚠ カードの中の入口（#savedOpen）が残っている（⚠ ★ 1 本に寄せたはず）");
      const star = () => page.locator('.star[href="./saved"]').evaluate((e) => ({ isVisible: e.checkVisibility(),
        text: e.innerText.replace(/\s+/g, ""), name: e.getAttribute("aria-label"), w: e.offsetWidth, h: e.offsetHeight }));
      const starBefore = await star();
      must(starBefore.isVisible && starBefore.w >= 44 && starBefore.h >= 44, `右上に、保存した場所への★が無いか、44 を割っている: ${JSON.stringify(starBefore)}`);
      must(starBefore.text === "☆0" && starBefore.name === "保存した場所 0 件", `1 件も無いときの★が違う: ${JSON.stringify(starBefore)}`);
      must(!await page.locator('.tabs a').count(), "下の帯に、行き先が残っている（★ と 2 本になる）");

      await page.locator("#save").click();
      await waitFor(page,
        () => document.getElementById("save").getAttribute("aria-pressed") === "true", "保存ずみ");
      const starAfter = await star();
      must(starAfter.text === "★1" && starAfter.name === "保存した場所 1 件", `保存しても★の件数が変わらない: ${JSON.stringify(starAfter)}`);
      // 控えは、印が変わる前に書けている。名前は地理院に聞いてから埋まるので、待たない
      const cache = await page.evaluate(() => JSON.parse(localStorage.getItem("konjaku-next-saved-v1") ?? "[]"));
      must(cache.length === 1, `保存したのに控えが ${cache.length} 件`);
      must(Number.isFinite(cache[0].lon) && Number.isFinite(cache[0].lat), "控えに座標が無い（⚠ 戻れない）");
      // 別の場所へ移ってから、一覧へ行って戻る
      await page.goto(`${NEXT_BASE}/?${KASUKABE}`, { waitUntil: "domcontentloaded" });
      await waitAnswer(page);
      must(await page.evaluate(() => document.getElementById("save").getAttribute("aria-pressed")) === "false",
        "別の場所なのに「保存ずみ」になっている");
      // **一覧は画面になった**（`/saved`）。**地図の上の板は無い。**
      await page.goto(`${NEXT_BASE}/saved.html`, { waitUntil: "domcontentloaded" });
      await waitFor(page, () => document.querySelectorAll("#listItems li").length > 0, "一覧の行");
      const row = await page.evaluate(() =>
        [...document.querySelectorAll("#listItems li")].map((e) => e.textContent.replace(/\s+/g, " ").trim()));
      must(row.length === 1, `一覧が ${row.length} 件（⚠ 1 件のはず）`);
      // 狭い幅の行は、地図のその場所へ戻る（広い幅は深掘り。/saved の検査が両方を見る）。
      const destination = await page.evaluate(() =>
        document.querySelector("#listItems a").getAttribute("href"));
      must(destination === `./?ll=${cache[0].lat.toFixed(5)},${cache[0].lon.toFixed(5)}`,
        `一覧の行が、地図のその場所へ渡していない（場所のほかも足さない）: ${destination}`);
      await page.locator("#listItems a").first().click();
      await page.waitForURL((u) => u.pathname === "/"); await waitAnswer(page);
      must(await page.evaluate(() => document.getElementById("save").getAttribute("aria-pressed")) === "true",
        "一覧から開いた地図が、保存した場所になっていない");
      return `的 ${target.w}x${target.h}・控え 1 件・別の場所では ☆・一覧の行 → ${destination}`;
    },
  },
);

// ---- 「くわしく →」1 回で、同じ場所の読み物へ ----
for (const [width, height] of [[320, 640], [390, 844], [1280, 800]]) CASES.push({
  name: `「くわしく →」を 1 回押すと、同じ場所の読み物が開く（${width}px）`,
  path: "/", origin: NEXT_BASE, viewport: { width: width, height: height },
  async setup(page) {
    page.sent = [];
    page.on("request", (q) => { if (/\/api\/events$/.test(q.url())) page.sent.push(JSON.parse(q.postData())); });
    // 足元の判定を止めておき、場所が決まる前を見る
    page.verdictsOf = {}; page.verdictsOf.waitFor = new Promise((f) => { page.verdictsOf.letGo = f; });
    await page.route("**/*.geojson", async (r) => { await page.verdictsOf.waitFor; await r.fallback(); });
  },
  async check(page) {
    const before = await page.locator("#deepLink").isVisible();
    page.verdictsOf.letGo();
    must(!before, "場所が決まる前から出ている（⚠ 押すと、場所の無い読み物が開く）");
    await waitAnswer(page); await waitEras(page);
    // 既定の場所のままでは、行き先が古くても気づけない。動かしてから見る
    if (width < 700) { await chooseOnMap(page); await openPage(page); }
    const r = await page.evaluate(() => {
      const top = (s) => { const e = document.querySelector(s); return e.checkVisibility() ? Math.round(e.getBoundingClientRect().top) : null; };
      return { button: [...document.querySelectorAll('a[href*="deep"]')].filter((a) => a.checkVisibility()).map((a) => a.textContent.trim()),
        level: [top("#save"), top("#deepLink")].filter((y) => y !== null) };
    });
    must(r.button.join() === "くわしく →", `読み物への口が「くわしく →」1 つでない: ${r.button.join("・")}`);
    // 狭い幅の保存は、答えの段の右端に在る
    if (width >= 700) must(new Set(r.level).size === 1, `保存・くわしく が 1 段に並んでいない（上端 ${r.level.join(" ")}）`);
    must(await page.locator("#why").isVisible() === (width >= 700), "「なぜそう言える？」は、広い幅だけに出す");
    must(!page.sent.some((e) => e.event_type === "detail_view"), "やめたはずの detail_view を送っている");
    const point = await answerPlace(page);
    await page.locator("#deepLink").click();
    await page.waitForURL(/\/deep\?/);
    const [lat, lon] = new URL(page.url()).searchParams.get("ll").split(",").map(Number);
    must(isSamePlace(point, { lat, lon }), `別の場所の読み物が開いた: ${page.url()}`);
    await waitFor(page, () => (document.getElementById("gloss")?.textContent ?? "").trim().length > 2, "読み物の答え");
    return `1 回・${lat},${lon}・口は 1 つ・1 段`;
  },
});
CASES.push({
  name: "狭い幅で、一覧から地図を開いても、共有として数えず、場所も送らない", path: "/about", origin: NEXT_BASE, viewport: SP,
  check: (page) => viewInTab(page, async ({ open }) => {
    const L = await open("/saved");
    await L.locator("#crossDev").click();
    await waitFor(L, () => document.getElementById("code").checkVisibility(), "板");
    await L.keyboard.press("Escape");
    await L.locator("#listItems a").click();
    await L.waitForURL((u) => u.pathname === "/"); await waitAnswer(L);
    // 送ったことは、画面の字とは別の道で、少し遅れて届く。字だけを待って数えると、1 本足りないことがある
    for (const lastPoints = Date.now() + 15000; !L.isCounted.some((e) => e.event_type === "map_opened") && Date.now() < lastPoints;) await L.waitForTimeout(50);
    // 送ったのは、開いた 2 画面と、答えが出たこと。入口は、場所つきの URL を開いたときと同じ
    const tallied = L.isCounted.map((e) => `${e.event_type}:${e.metadata?.page ?? ""}:${e.entry_point ?? ""}`);
    must(tallied.join(" ") === "page_load:saved: page_load:map: map_opened::link", `記録が違う: ${tallied.join(" ")}（答えの字「${await L.locator("#gloss").textContent()}」）`);
    must(!L.isCounted.some((e) => e.referrer === "share"), "共有されたリンクから来た、と数えている");
    must(!/35\.6|139\.9|浦安/.test(JSON.stringify(L.isCounted)), `場所を送っている: ${JSON.stringify(L.isCounted)}`);
    return tallied.join(" ");
  }),
});

// 「戻る」で画面がそのまま返るとき、しまわれていた間の知らせは届かない。戻ったときに、控えを読み直す。
CASES.push({
  name: "「戻る」でそのまま返ってきた画面でも、上の帯の ★ の件数が、いまの控えに合う", path: "/about", origin: NEXT_BASE, viewport: SP,
  check: (page) => viewInTab(page, async ({ open }) => {
    const B = await open("/terms"), seen = [];
    const band = (t) => t.evaluate(() => ["starMark", "starCount"].map((id) => document.getElementById(id).textContent).join("") + " " + document.getElementById("star").getAttribute("aria-label"));
    for (const screen of ["/about", "/privacy", "/take"]) {
      await put(B, many(1));
      const A = await open(screen, { stopNotice: true });
      await waitFor(A, () => document.getElementById("starCount").textContent === "1", `${screen} の ★ 1`);
      await put(B, many(3));
      must(await band(A) === "★1 保存した場所 1 件", `${screen}: 知らせを止めたのに、件数が変わった（この検査が何も見ていない）: ${await band(A)}`);
      await A.evaluate(() => dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
      must(await band(A) === "★3 保存した場所 3 件", `${screen}: 「戻る」で返ってきたのに、件数が前のまま: ${await band(A)}`);
      await put(B, []);
      await A.evaluate(() => dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
      must(await band(A) === "☆0 保存した場所 0 件", `${screen}: 0 件になったのに、合わない: ${await band(A)}`);
      seen.push(screen);
    }
    return `${seen.join("・")} で 1 → 3 → 0 件`;
  }),
});

CASES.push({
  // **同じサイトから来たとき。****直前へ返す。**
  //   **本当に戻るところまで見る**（字が変わるだけでは、何も確かめていない）。
  name: "深掘り画面から、来た画面へ戻れる",
  path: "/saved", origin: NEXT_BASE, viewport: PC,
  setup: (page) => page.addInitScript((l) => {
    localStorage.setItem("konjaku-next-saved-v1", JSON.stringify(l));
  }, [{ lat: 35.65531, lon: 139.79672, name: "東京都江東区豊洲三丁目",
        value: "旧水部", at: 1788000000000 }]),
  async check(page) {
    await waitFor(page, () => document.querySelectorAll("#listItems li").length > 0, "一覧の行");
    // 広い幅の一覧は、右に読み物を出すので深掘りへ移らない。ここで見るのは「来た画面へ戻る」なので、リンクで移る
    await page.evaluate(() => {
      const a = document.createElement("a"); a.href = "./deep?ll=35.65531,139.79672";
      document.body.append(a); a.click();
    });
    await waitFor(page, () => location.pathname.includes("deep"), "深掘り画面");
    await whenShown(page, () => document.getElementById("back").getAttribute("href") !== "./");
    const text = await page.evaluate(() => document.getElementById("back").textContent.trim());
    must(/ひとつ前/.test(text), `同じサイトから来たのに、直前へ返す字でない: ${text}`);
    await page.locator("#back").click();
    // **道が変わっただけでは待てていない。****一覧が作り直されるのを待つ。**
    //   **器（道）ではなく、結果（行）を待つ**（`CLAUDE.md` §9）。
    //   **元は道だけ待って行数を数えており、手元で 4 回に 2 回落ちた**
    //     （2026-09-02。CI でも落ちた）。**作り直されないなら、ここで時間切れになる。**
    await waitFor(page,
      () => location.pathname.endsWith("/saved")
        && document.querySelectorAll("#listItems li").length > 0,
      "戻った先の一覧");
    const returned = await page.evaluate(() => ({
      path: location.pathname,
      rows: document.querySelectorAll("#listItems li").length,
    }));
    must(/\/saved$/.test(returned.path), `来た画面へ戻っていない（いま ${returned.path}）`);
    must(returned.rows === 1, `戻った先の行数が違う（${returned.rows} 行）`);
    return `「${text}」→ ${returned.path}（${returned.rows} 件）`;
  },
});

CASES.push({
  // **新しいタブで開かれた場合**（ctrl＋クリック・中クリック）。
  //   **referrer は同じサイトなのに、戻る先が無い。**
  //   **`history.length` では見分けられない**（文書の実測）。
  //   **戻れたかどうかは、戻ってみないと分からない。****戻らなければ地図へ送る。**
  name: "新しいタブで深掘りを開いても、押して行き止まりにならない",
  path: `/deep?${TOYOSU}`, origin: NEXT_BASE, viewport: PC,
  // **同じサイトの referrer を付けて開く。****そのうえで `back()` を効かなくする。**
  //   **走者は `about:blank` から始まるので、「戻る先が無い」をそのままは作れない**
  //   （`back()` が `about:blank` へ戻ってしまう）。**だから直接そうする。**
  //   **実機の中クリックは、これで確かめたことにはならない**（`CLAUDE.md` §1）。
  //   **ここで言えるのは「戻れなかったときに受け皿が働く」まで。**
  goto: { referer: `${NEXT_BASE}/saved` },
  setup: (page) => page.addInitScript(() => {
    history.back = () => {};   // 新しいタブ（戻る先が無い）と同じ状態
  }),
  async check(page) {
    await whenShown(page, () => document.getElementById("back").getAttribute("href") !== "./");
    const before = await page.evaluate(() => ({
      text: document.getElementById("back").textContent.trim(),
      referrer: document.referrer, historyLength: history.length,
    }));
    must(/ひとつ前/.test(before.text), `同じサイトの referrer なのに字が違う: ${before.text}`);
    await page.locator("#back").click();
    // **戻れないので、受け皿が働いて地図へ出る**（押しても何も起きない、にしない）
    await page.waitForURL((u) => !/deep/.test(u.pathname), { waitUntil: "commit", timeout: 10000 }).catch(() => {});
    const after = await page.evaluate(() => ({
      path: location.pathname, place: new URL(location.href).searchParams.get("ll"),
    }));
    must(!/deep/.test(after.path), `押しても行き止まりのまま（いま ${after.path}）`);
    must(after.place, `地図へ場所を渡していない（${after.path} ／ ll=${after.place}）`);
    return `戻れない → ${after.path}?ll=${after.place}`;
  },
});

for (const [name, path] of [["場所なし", "/"], ["場所つきのリンク", `/?${KASUKABE}`]]) CASES.push({
  name: `選んだ場所が、⚠ 一覧・読み直し・読み物から戻っても残る（${name}で開いたとき）`,
  path, origin: NEXT_BASE, viewport: SP,
  async check(page) {
    const selected = await chooseOnMap(page);
    const remaining = async (caseName, operation) => {
      const now = await reopen(page, operation);
      must(isSamePlace(now, selected), `${caseName}、選んだ場所（${selected.lat.toFixed(5)},${selected.lon.toFixed(5)}）が`
        + ` ${now.lat.toFixed(5)},${now.lon.toFixed(5)} に変わった`);
      must(await sourceLabel(page) === "map", `${caseName}、出どころが ${await sourceLabel(page)} になった`);
    };
    await remaining("読み直したら", () => page.reload());
    await remaining("読み物から戻ったら", async () => {
      await page.evaluate(() => document.getElementById("deepLink").click());
      await page.waitForURL(/\/deep/); await page.waitForTimeout(800);
      await page.locator("#phoneBack").click();
      await page.waitForURL((u) => u.pathname === "/");
    });
    await remaining("一覧から地図へ進んだら", async () => {
      await page.locator("#star").click();
      await page.waitForURL(/\/saved/);
      await page.locator("#phoneBack").click();
      await page.waitForURL((u) => u.pathname === "/");
    });
    // **場所つきのリンクを新しく開いたら、リンクの場所が勝つ**
    const link = await reopen(page, () => page.goto(`${NEXT_BASE}/?${URAYASU}`));
    must(isSamePlace(link, { lat: 35.6536, lon: 139.9021 }) && await sourceLabel(page) === "link",
      `場所つきのリンクを開いたのに、覚えていた場所が出た（${link.lat.toFixed(5)},${link.lon.toFixed(5)}）`);
    return "3 通りとも同じ場所・リンクを開くとリンクの場所";
  },
});

{
  const requests = [];
  CASES.push({
    // 地図を動かしただけでは、動かした先の場所は配信元に届かない（`public/privacy.html` も、届くときに挙げていない）。
    //   **覚えるようにしても、変わらないこと。**
    name: "選んだ場所を覚えても、⚠ 配信元への要求に座標が載らず、⚠ 計測の入口も変わらない",
    path: "/", origin: NEXT_BASE, viewport: SP,
    setup: (page) => { requests.length = 0; page.on("request", (r) => requests.push(r)); },
    async check(page) {
      const selected = await chooseOnMap(page);
      await reopen(page, () => page.reload());
      await reopen(page, async () => {
        await page.locator("#star").click(); await page.waitForURL(/\/saved/);
        await page.locator("#phoneBack").click(); await page.waitForURL((u) => u.pathname === "/");
      });
      must(await page.evaluate((k) => !!sessionStorage.getItem(k), remembered), "覚えていない（⚠ この検査が何も見ていない）");
      await page.waitForTimeout(500);
      const toSelf = requests.filter((r) => new URL(r.url()).origin === NEXT_BASE);
      must(toSelf.length > 20, `自分宛ての要求が ${toSelf.length} 本しか無い`);
      const lat = selected.lat.toFixed(3), lon = selected.lon.toFixed(3);
      for (const r of toSelf) {
        const all = decodeURIComponent(r.url()) + JSON.stringify(await r.allHeaders()) + (r.postData() ?? "");
        must(!all.includes(lat) && !all.includes(lon) && !/[?&]ll=/.test(all),
          `配信元への要求に座標が載っている: ${all.slice(0, 300)}`);
      }
      const entry = toSelf.filter((r) => new URL(r.url()).pathname === "/api/events")
        .map((r) => JSON.parse(r.postData())).filter((b) => b.event_type === "map_opened").map((b) => b.entry_point);
      must(entry.join() === "default,map,map,map", `計測の入口が違う: ${entry.join()}`);
      return `自分宛て ${toSelf.length} 本に座標なし・入口は ${entry.join(" → ")}`;
    },
  });
}

{
  const entry = [];
  // 出どころ・覚え・開き方の全部の組は test/unit/where.test.mjs が見る。画面は、字が切れやすい、いちばん狭い幅で通す
  CASES.push({
    // **あとから開いたときに「いまいる場所」と言わない**（2026-12-30。Owner が字を決めた。`docs/adr/0125`）。
    //   **選んだのは前なので、いまもそこに居るとは言えない。**
    // **ブラウザが画面をそのまま返す「戻る」は、この検査のブラウザでは起きない**（切ってある）。
    //   **だから、その知らせ（`pageshow` の `persisted`）だけをこちらで送る。**
    name: `現在地で選んだ場所を、⚠ あとから開いたときは「いまいる場所」と言わない（幅 320）`,
    path: "/", origin: NEXT_BASE, viewport: { width: 320, height: 740 }, colorScheme: "dark",
    setup: async (page) => {
      entry.length = 0;
      page.on("request", (r) => { if (new URL(r.url()).pathname === "/api/events") {
        const b = JSON.parse(r.postData()); if (b.event_type === "map_opened") entry.push(b.entry_point); } });
      await page.addInitScript(() => Object.defineProperty(navigator, "geolocation", { configurable: true,
        value: { getCurrentPosition: (ok, ng) => (window.cannotFetch ? ng({ code: 1 })
          : ok({ coords: { latitude: 35.6536, longitude: 139.9021 } })) } }));
    },
    async check(page) {
      await waitAnswer(page);
      const table = await page.evaluate(() => ({ W: KonjakuAnswer.WHERE, S: KonjakuAnswer.WHERE_STILL }));
      // **その場面の判定が届いて、計測が飛ぶまで待つ。****字だけを待たない。**
      //   **字は判定より先に替わる。**待たずに次へ進むと、判定の前に画面を離れて 1 本減る
      //     （並行で流したときに、たまに落ちた）。
      //   **時間では待たない。**本数がそろうのを待ち、並びをそのつど突き合わせる
      //     （多く飛んでも落ちる）。
      const shouldJump = [];
      const entryMatches = (caseName) => must(entry.join() === shouldJump.join(),
        `${caseName}: 計測の入口が違う: ${entry.join()}（${shouldJump.join()} のはず）`);
      const jumped = async (caseName, name) => {
        shouldJump.push(name);
        for (const lastPoints = Date.now() + 15000; entry.length < shouldJump.length && Date.now() < lastPoints;)
          await page.waitForTimeout(50);
        entryMatches(caseName);
      };
      await jumped("初めて開いた", "default");
      // `name` は、その場面で飛ぶはずの計測の入口。判定し直さない場面では渡さない
      const verify = async (caseName, key, name = null) => {
        await page.waitForFunction((text) => document.getElementById("kickText").textContent === text
          && !document.getElementById("share").hidden, table.W[key], { timeout: 15000 }).catch(() => {});
        await openPage(page);
        const r = await page.evaluate(() => ({
          text: document.getElementById("kickText").textContent,
          clipped: [...document.querySelectorAll(".kick span:not([aria-hidden])")].filter((e) => e.checkVisibility()
            && e.scrollWidth > e.clientWidth && getComputedStyle(e).display !== "inline").map((e) => e.textContent.trim()),
          target: ["share", "save"].map((i) => { const b = document.getElementById(i).getBoundingClientRect();
            return b.width >= 44 && b.height >= 44 && b.left >= 0 && b.right <= innerWidth; }),
          overflowing: document.documentElement.scrollWidth - innerWidth,
        }));
        must(r.text === table.W[key], `${caseName}: 「${table.W[key]}」のはずが「${r.text}」`);
        must(r.clipped.length === 0, `${caseName}: 字が切れている: ${r.clipped.join("・")}`);
        must(r.target.every(Boolean) && r.overflowing <= 0, `${caseName}: 共有・保存が潰れているか、はみ出している`);
        if (name) await jumped(caseName, name);
      };
      const failureNote = async (key) => {
        await page.evaluate(() => { window.cannotFetch = true; });
        await page.click("#here"); await page.waitForTimeout(200);
        const note = await page.locator("#kickNote").textContent();
        must(note === `現在地を取得できませんでした。${table.S[key]}`, `断りが違う: 「${note}」（「${table.S[key]}」のはず）`);
        must(await page.locator("#say").isVisible() && await page.locator("#say").textContent() === note, "狭い幅で、断りが見えていない");
        await page.evaluate(() => { window.cannotFetch = false; });
      };
      const toMap = () => page.waitForURL((u) => u.pathname === "/");
      const toList = async () => {
        await page.goto(`${NEXT_BASE}/saved`); await page.waitForTimeout(300);
      };

      await page.click("#here");
      await verify("その場で取った", "here", "here"); await failureNote("here");
      // 画面がそのまま返ってきた「戻る」。出ている断りも一緒に替わること
      //   **2 回送る。**2 回目に、字の鍵のほうを覚えてしまうと、次に読み直したとき既定へ戻る
      await page.evaluate(() => { for (let i = 0; i < 2; i++)
        dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })); });
      await verify("そのまま返ってきた", "hereEarlier");
      must((await page.locator("#kickNote").textContent()).endsWith(table.S.hereEarlier), "そのまま返ってきたのに、断りの字が前のまま");

      await page.reload(); await verify("読み直した", "hereEarlier", "here"); await failureNote("hereEarlier");
      await toList(); await page.goBack(); await toMap(); await verify("「戻る」", "hereEarlier", "here");
      await toList(); await page.locator(".phoneBack:visible, .brand__map:visible").click(); await toMap(); await verify("一覧から進んだ", "hereEarlier", "here");
      await page.evaluate(() => document.getElementById("deepLink").click());
      await page.waitForURL(/\/deep/); await page.waitForTimeout(800);
      await page.locator(".phoneBack:visible, .brand__map:visible").click(); await toMap(); await verify("読み物から戻った", "hereEarlier", "here");

      await page.click("#here"); await verify("取り直した", "here", "here"); await failureNote("here");
      await page.reload(); await verify("もう一度読み直した", "hereEarlier", "here");
      // 印の無い地面を選んで押す。説明が上がっていると、境目の輪があとから届いて、選んだ所に掛かりうる。下ろせば、輪は出ない
      await page.click("#tall"); await waitFor(page, () => document.getElementById("app").dataset.tall === "hint" && !document.querySelector(".edge-mark .near-dot")?.checkVisibility(), "輪の無い地図");
      const ground = await page.evaluate(() => { const marks = [...document.querySelectorAll(".me, .me-label, .near-dot, .near-mark")].filter((e) => e.checkVisibility()).map((e) => e.getBoundingClientRect());
        for (let y = 120; y < innerHeight; y += 20) for (let x = 40; x < innerWidth; x += 20)
          if (document.elementFromPoint(x, y)?.closest("#map") && marks.every((r) => x < r.left - 44 || x > r.right + 44 || y < r.top - 44 || y > r.bottom + 44)) return { x, y };
        return null; });
      must(ground, "地図に、印の無い地面が無い");
      await page.mouse.click(ground.x, ground.y); await verify("地図で選んだ", "map", "map");
      await page.reload(); await verify("地図で選んで読み直した", "map", "map");
      // **字を替えても、計測の入口は `here` のまま**
      //   **そろったあとに、余計な 1 本が来ないことを見る**（届くのを待つ時間ではない）
      await page.waitForTimeout(1000);
      entryMatches("終わり");
      must(entry.join() === "default,here,here,here,here,here,here,here,map,map", `計測の入口が違う: ${entry.join()}`);
      return `「${table.W.here}」と「${table.W.hereEarlier}」が場面ごとに替わり、入口は here のまま`;
    },
  });
}

CASES.push({
  // **タブの中に置くもの**（`docs/adr/0125`）:
  //   **選んだ場所**（検索・現在地・リンクも）と、**そこで調べた結果**を、タブの中に置く。
  //   **3 種類目を置いたら落ちる。**
  name: "タブの中に置くのは、⚠ 選んだ場所と調べた結果だけ（⚠ 検索・現在地・リンクでも同じ）",
  path: `/?${KASUKABE}`, origin: NEXT_BASE, viewport: SP,
  async check(page) {
    const inspect = async (caseName, entrySource, point) => {
      await waitFor(page, () => !document.getElementById("share").hidden, "判定");
      await answerCatchesUp(page);
      const placedItem = await page.evaluate(() => Object.fromEntries(Object.entries(sessionStorage)));
      const place = JSON.parse(placedItem[remembered] ?? "null");
      must(place?.from === entrySource && isSamePlace(place, point), `${caseName}の場所を覚えていない: ${placedItem[remembered]}`);
      const key = `${point.lat.toFixed(5)},${point.lon.toFixed(5)}`;
      must(Object.keys(placedItem).some((k) => /^konjaku:land:/.test(k) && k.endsWith(key)),
        `${caseName}で調べた結果を置いていない: ${Object.keys(placedItem).join(" ")}`);
      const others = Object.keys(placedItem).filter((k) => k !== remembered && !/^konjaku:land:/.test(k));
      must(others.length === 0, `決めた 2 種類のほかを置いている: ${others.join(" ")}`);
    };
    await inspect("リンク", "link", { lat: 35.9756, lon: 139.7523 });

    await page.evaluate(() => Object.defineProperty(navigator, "geolocation", { configurable: true,
      value: { getCurrentPosition: (ok) => ok({ coords: { latitude: 35.6536, longitude: 139.9021 } }) } }));
    await page.click("#here"); await page.waitForTimeout(500);
    await inspect("現在地", "here", { lat: 35.6536, lon: 139.9021 });

    await page.route("**/address-search/AddressSearch**", (route) => route.fulfill({
      status: 200, contentType: "application/json",
      body: JSON.stringify([{ geometry: { type: "Point", coordinates: [139.7016, 35.6580] },
        properties: { title: "東京都渋谷区渋谷", dataSource: "1", addressCode: "13113" } }]) }));
    await page.fill("#q", "渋谷"); await page.press("#q", "Enter");
    await page.click("#hits button"); await page.waitForTimeout(500);
    await inspect("検索", "search", { lat: 35.6580, lon: 139.7016 });

    await page.evaluate(() => document.getElementById("deepLink").click());
    await page.waitForURL(/\/deep/); await screenReady(page, "/deep");
    const depthCount = await page.evaluate(() => Object.keys(sessionStorage));
    must(depthCount.every((k) => k === "konjaku-place-v1" || /^konjaku:land:/.test(k)),
      `深掘りが、決めた 2 種類のほかを置いている: ${depthCount.join(" ")}`);
    return `リンク・現在地・検索とも覚えた／深掘りのあと ${depthCount.length} 件とも 2 種類のどちらか`;
  },
});

// ---- 保存した場所の一覧との行き来 ----
CASES.push({
  name: "一覧から開いた場所は「保存した場所」と名乗り、同じリンクを直に開くと「共有リンクの場所」。計測の入口は変えない",
  path: "/about", origin: NEXT_BASE, viewport: SP,
  check: (page) => viewInTab(page, async ({ open, map }) => {
    const sourceLabel = (t) => t.evaluate(() => document.getElementById("kickText").textContent);
    const direct = await map("豊洲"); must(await sourceLabel(direct) === "共有リンクの場所", `直に開いたのに「${await sourceLabel(direct)}」`);
    const L = await open("/saved");
    const row = L.locator('#list a[href*="?ll="]:visible').first();
    const linkTarget = new URL(await row.getAttribute("href"), `${NEXT_BASE}/saved`);
    must([...linkTarget.searchParams.keys()].join() === "ll", `リンクに印が付いている: ${linkTarget.search}`);
    await row.click();
    await L.waitForURL(/\/\?ll=/); await waitAnswer(L);
    must(await sourceLabel(L) === "保存した場所", `一覧から開いたのに「${await sourceLabel(L)}」`);
    await L.reload(); await waitAnswer(L);
    must(await sourceLabel(L) === "保存した場所", "読み直したら、名乗りが変わった");
    // 見かたを替えて、★ → 一覧 →「← 地図」。同じ場所・同じ見かた・同じ名乗りに戻る
    await toFormation(L);
    const before = await answerPlace(L);
    await L.locator(".star").click(); await L.waitForURL(/\/saved/);
    await L.locator("#phoneBack").click(); await L.waitForURL((u) => u.pathname === "/"); await waitAnswer(L);
    const after = await mapState(L);
    must(isSamePlace(await answerPlace(L), before) && after.viewLink === "land" && after.heightMode === "hint" && await sourceLabel(L) === "保存した場所",
      `「← 地図」で、元の場所と見かたに戻らない: ${JSON.stringify(after)}・「${await sourceLabel(L)}」`);
    const button = (t) => [...new Set(t.isCounted.map((e) => e.entry_point).filter(Boolean))].join();
    must(button(L) === button(direct) && button(direct), `計測の入口が違う: 一覧から「${button(L)}」 ／ 直に「${button(direct)}」`);
    return `一覧から「保存した場所」・直に「共有リンクの場所」・入口はどちらも ${button(L)}`;
  }),
});
CASES.push({
  name: "地図 → 一覧 → 地図で、同じ場所と見かたに戻る。別のタブは地図だけ。覚えが壊れていても、使えなくても止まらない",
  path: "/about", origin: NEXT_BASE, viewport: SP,
  check: (page) => viewInTab(page, async ({ open, map }) => {
    const backButton = (t) => t.locator("#phoneBack");
    const A = await map("豊洲"); await toFormation(A);
    const before = await answerPlace(A);
    for (const [name, back] of [["一覧の口", () => backButton(A).click()], ["ブラウザの戻る", () => A.goBack()]]) {
      await A.goto(`${NEXT_BASE}/saved`); await back();
      await A.waitForURL((u) => u.pathname === "/"); await waitAnswer(A);
      const r = await mapState(A);
      must(isSamePlace(await answerPlace(A), before) && r.heightMode === "hint" && r.viewLink === "land", `${name}: 元の場所と見かたに戻らない: ${JSON.stringify(r)}`);
    }
    const fromStart = async (t, caseName) => { await t.waitForURL((u) => u.pathname === "/"); await waitAnswer(t);
      const r = await mapState(t); must(r.heightMode === "map" && r.viewLink === "map", `${caseName}: 地図だけで始まらない: ${JSON.stringify(r)}`); };
    const B = await open("/saved"); await backButton(B).click(); await fromStart(B, "別のタブ");
    await B.goto(`${NEXT_BASE}/saved`); await B.evaluate((k) => sessionStorage.setItem(k, "{こわれた"), remembered);
    await backButton(B).click(); await fromStart(B, "壊れた覚え");
    const C = await open("/about");
    await C.addInitScript(() => Object.defineProperty(window, "sessionStorage", { get() { throw new DOMException("使えない", "SecurityError"); } }));
    await C.goto(`${NEXT_BASE}/`); await fromStart(C, "覚えられない端末");
    return "同じ場所へ 2 通り・別のタブ・壊れた覚え・覚えられない端末";
  }),
});

// ---- 上の帯で行き来しても、同じ所へ戻る ----
//   読み物の「← 地図」、一覧の「← 地図」、読み物から ★ を通る道。どれで戻っても、
//   場所・見かた・名乗り・答えの段が、出る前と同じ。URL には何も足さない。
//   覚えて思い出すと同じになることは test/unit/where.test.mjs が見る。ここは、押せて、正しい画面へ行くこと。
for (const [fromWhere, open] of [
  ["地図で選んだ場所", async (page) => { await page.goto(`${NEXT_BASE}/`); await chooseOnMap(page); }],
  ["保存の一覧から開いた場所", async (page) => {
    await page.goto(`${NEXT_BASE}/saved`); await page.locator("#listItems a").first().click(); await page.waitForURL((u) => u.pathname === "/"); }],
  ["共有リンクの場所", (page) => page.goto(`${NEXT_BASE}/?${URAYASU}`)],
  ["はじめの場所", (page) => page.goto(`${NEXT_BASE}/`)],
]) CASES.push({
  name: `上の帯で行き来しても、場所・見かた・名乗りが変わらない: ${fromWhere}（幅 320）`,
  path: "/terms", origin: NEXT_BASE, viewport: { width: 320, height: 700 },
  setup: (page) => page.addInitScript(() => localStorage.setItem("konjaku-next-saved-v1", JSON.stringify(
    [{ lat: 35.6536, lon: 139.9021, name: "浦安市", value: "盛土地", at: 1 }]))),
  async check(page) {
    const inspect = async () => {
      await waitAnswer(page);
      const r = await page.evaluate(() => ({ sourceLabel: document.getElementById("kickText").textContent, level: document.getElementById("app").dataset.tall,
        mode: document.querySelector('#modes [aria-pressed="true"]')?.dataset.mode, linkTarget: document.getElementById("deepLink").getAttribute("href") }));
      return JSON.stringify(r);
    };
    const returnToMap = async (click) => { await page.locator(click).click(); await page.waitForURL((u) => u.pathname === "/"); must(!new URL(page.url()).search, `戻った URL に、足したものが在る: ${page.url()}`); };
    await open(page); await waitAnswer(page);
    await toFormation(page); await raise(page); await waitAnswer(page);
    const before = await inspect();
    must(/"mode":"land"/.test(before) && /"level":"hint"/.test(before) && /ll=\d/.test(before), `はじめの形が違う（この検査が何も見ていない）: ${before}`);
    const sameItem = async (path) => { const r = await inspect(); must(r === before, `${path}: ${before} → ${r}`); };
    const toReading = async () => { await openPage(page); await page.locator("#deepLink").click(); await page.waitForURL((u) => u.pathname === "/deep"); };
    const toList = async () => { await page.locator("#star").click(); await page.waitForURL((u) => u.pathname === "/saved"); };
    await toReading(); await returnToMap("#phoneBack"); await sameItem("読み物の「← 地図」");
    await toList(); await returnToMap("#phoneBack"); await sameItem("★ → 一覧の「← 地図」");
    await toReading(); await toList(); await returnToMap("#phoneBack"); await sameItem("読み物 → ★ → 一覧の「← 地図」");
    return JSON.parse(before).sourceLabel;
  },
});
