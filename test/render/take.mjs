// 受け取り画面の検査。合言葉とリンクで受け取ること、受け取れないときの言い分け。
import { NEXT_BASE, must, watchTime, passTime } from "./lib.mjs";
import { SP, waitFor, PC } from "./lib-page.mjs";
import { handoffEndpoint } from "./lib-saved.mjs";

export const CASES = [];

// ---- 受け取るのは、押しても Enter でも 1 回だけ。待つあいだの 2 度目は受けず、焦点も外さない ----
for (const [name, start, again] of [
  ["ボタンを押したとき", (page) => page.locator("#recvGo").click(), "recvGo"],
  ["欄で Enter を押したとき", (page) => page.locator("#recvIn").press("Enter"), "recvIn"],
]) CASES.push({
  name: `合言葉で受け取る: ${name}、待つあいだに重ねて押しても、聞くのは 1 回`,
  path: "/take", origin: NEXT_BASE, viewport: SP,
  async check(page) {
    let heard = 0, answer = null;
    await page.route("**/api/handoff/*", (route) => { heard++; answer = () => route.fulfill({ status: 503, body: "" }); });
    await page.locator("#recvIn").fill("01234567");
    const look = () => page.evaluate(() => { const go = document.getElementById("recvGo"), { color, backgroundColor, opacity } = getComputedStyle(go); return { text: go.textContent, cannotPress: go.getAttribute("aria-disabled"), colors: [color, backgroundColor, opacity].join(" "), target: document.activeElement.id, path: location.pathname + location.search }; });
    await page.locator("#recvGo").hover();   // 重ねた色も、前後でそろえる
    const { colors } = await look();   // 押せるときの見た目
    await start(page);
    await waitFor(page, () => document.getElementById("recvGo").textContent === "受け取っています", "待つあいだの字");
    // 焦点は、重ねて押す前に見る（重ねて押すと、焦点も移る）。外れるのは次に描くとき
    await page.evaluate(() => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok))));
    const { target } = await look();
    must(target === again, `待つあいだに、焦点が外れた: ${target || "どこにも無い"}`);
    await page.locator("#recvGo").press("Enter"); await page.locator("#recvGo").dispatchEvent("click"); await page.locator("#recvIn").press("Enter");
    const waiting = await look();
    must(waiting.cannotPress === "true" && waiting.colors !== colors, `待つあいだ、押せないことが見えない: ${JSON.stringify(waiting)}`);
    must(waiting.path === "/take", `画面が移った: ${JSON.stringify(waiting)}`);
    must(heard === 1, `聞いた回数が 1 でない: ${heard}`);
    await answer();
    await waitFor(page, () => document.getElementById("recvGo").textContent === "受け取る", "戻った字");
    const ended = await look();
    must(ended.cannotPress === null && ended.colors === colors, `終わったのに、押せない見た目のまま: ${JSON.stringify(ended)}`);
    await start(page);
    await waitFor(page, () => document.getElementById("recvGo").textContent === "受け取っています", "もう一度押したときの字");
    must(heard === 2, `終わったあとに、もう一度受け取れない: ${heard}`);
    await answer();
    return `重ねて押しても 1 回。焦点は ${target} のまま`;
  },
});

CASES.push({
  name: "リンクで受け取っている途中に「受け取る」を押しても、重ねて受け取らない", origin: NEXT_BASE, viewport: SP,
  path: "/take#" + "1" + Buffer.from(JSON.stringify([[35.64, 139.79, "東雲", "低地", 1]])).toString("base64url"),
  setup: (page) => page.addInitScript((key) => {
    if (location.pathname !== "/take") return;
    // 書く順番を、画面より先に取っておく。2 秒であきらめる時計は止める（遅い機械で、押す前に「書けない」になる）
    navigator.locks.request(key, () => new Promise((release) => { window.releaseTurn = release; }));
    const { setTimeout: startTimer, fetch: ask } = globalThis;
    globalThis.setTimeout = (run, ms, ...rest) => (ms === 2000 ? 0 : startTimer(run, ms, ...rest));
    window.askedCodes = [];
    globalThis.fetch = (url, ...rest) => { if (String(url).includes("/api/handoff/")) window.askedCodes.push(String(url)); return ask(url, ...rest); };
  }, "konjaku-next-saved-v1"),
  async check(page) {
    await waitFor(page, async () => (await navigator.locks.query()).pending.some((lock) => lock.name === "konjaku-next-saved-v1"), "リンクの分が、書く順番を待つこと");
    await page.locator("#recvIn").fill("01234567");
    await page.locator("#recvIn").press("Enter"); await page.evaluate(() => document.getElementById("recvGo").click());
    const now = await page.evaluate(() => ({ asked: window.askedCodes, path: location.pathname, stored: localStorage.getItem("konjaku-next-saved-v1") }));
    must(now.path === "/take" && !now.stored, `押す前に、書き終わっている（この検査が何も見ていない）: ${JSON.stringify(now)}`);
    must(!now.asked.length, `受け取っている途中なのに、合言葉でも受け取りに行った: ${now.asked}`);
    await page.evaluate(() => window.releaseTurn());
    await waitFor(page, () => location.pathname === "/saved" && document.querySelectorAll("#listItems li").length > 0, "一覧の行");
    const said = await page.locator("#listSaid").textContent();
    must(/1 件を足しました/.test(said), `リンクの分を足したと言っていない: ${said}`);
    return "合言葉は聞かず、リンクの 1 件だけ";
  },
});

// **受け取れない 4 とおり。****どれも本物の口に、本当にその状態を作らせる**
//   （状態番号を手で返さない。**返し方を変えたときに、ここだけ古いまま通るのを避ける**）。
const cannotReceive = {
  // **期限を 1 秒にして預け、過ぎてから取りに行く**
  410: { env: { HANDOFF_TTL_SEC: "1" }, setUp: async (page) => {
    const code = await page.evaluate(async () => {
      const res = await fetch("/api/handoff", { method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ payload: "1e30" }) });
      return (await res.json()).code;
    });
    await page.waitForTimeout(1400);
    return code;
  } },
  // **預けていない合言葉**（形は正しい）
  404: { setUp: async () => "0123456789".slice(0, 8) },
  // **試行の上限を 2 回にして、3 回目を打つ**。窓は長くする。既定の 60 秒だと、分の変わり目をまたいだときに数え直しになる
  429: { env: { HANDOFF_ATTEMPT_LIMIT: "2", HANDOFF_ATTEMPT_WINDOW_SEC: "86400" }, setUp: async (page) => {
    await page.evaluate(async () => {
      for (let i = 0; i < 3; i++) await fetch("/api/handoff/22222222");
    });
    return "22222222";
  } },
  // **口そのものが答えないとき**
  503: { drop: 503, setUp: async () => "33333333" },
};

for (const [status, name, needed] of [
  [410, "期限が切れていたとき", /過ぎ/],
  [404, "合言葉が無いとき", /打ち間違い/],
  [429, "続けて試したとき", /待って/],
  [503, "預かり先が答えないとき", /そのまま/],
]) {
  CASES.push({
    // **できないことから書き始めない**（`CLAUDE.md` §4-1）。
    //   **先に出すのは手順。****手順は 410 も 404 も同じ。****違うのは理由だけ。**
    name: `受け取り口は、${name}も次にすることを先に出す`,
    path: "/take", origin: NEXT_BASE, viewport: PC,
    setup: (page) => handoffEndpoint(page, cannotReceive[status]),
    async check(page) {
      const code = await cannotReceive[status].setUp(page);
      await page.locator("#recvIn").fill(code);
      await page.locator("#recvGo").click();
      await waitFor(page, () => !document.getElementById("recvAgain").hidden, "出し直しの案内");
      const r = await page.evaluate(() => {
        const section = document.getElementById("recvAgain");
        const action = document.querySelector(".recv__steps").getBoundingClientRect();
        const why = document.getElementById("recvWhy").getBoundingClientRect();
        return {
          lead: section.firstElementChild.className,
          guidance: document.getElementById("recvLead").textContent.trim(),
          steps: [...document.querySelectorAll(".recv__steps li")].map((e) => e.textContent.trim()),
          reason: document.getElementById("recvWhy").textContent.trim(),
          shownFirst: action.top < why.top,
          inputField: document.getElementById("recvIn").value,
          target: document.activeElement?.id,
          selected: String(getSelection()), differing: document.getElementById("recvIn").getAttribute("aria-invalid"), roleName: document.getElementById("recvWhy").getAttribute("role"),
          receivedStore: !document.getElementById("recvGot").hidden,
        };
      });
      must(r.lead === "recv__steps" && /「別の端末に共有」の「合言葉で共有」を押す/.test(r.steps[0]), `先頭が、次にすることでない: ${r.lead} ／ ${r.steps[0]}`);
      must(r.steps.length === 2, `手順が 2 つでない（${r.steps.length}）`);
      // 共有はどの端末からもできる。渡す側をスマホと決めつけない
      must(![r.guidance, ...r.steps].some((t) => /スマホ|PC/.test(t)) && /^共有する側の端末/.test(r.steps[0].replace(/^1\s*/, "")),
        `渡す側の端末を決めつけている: ${r.guidance} ／ ${r.steps.join(" ／ ")}`);
      must(r.shownFirst, "理由が、手順より先に出ている");
      must(needed.test(r.reason), `理由が ${status} に合っていない: ${r.reason}`);
      // **こちらの都合を、相手や回線の都合のように言わない**
      must(!/取得できません|届いていません|通信できません/.test(r.reason),
        `相手や回線の都合のように言っている: ${r.reason}`);
      must(!r.receivedStore, "受け取れていないのに、中身の器を出している");
      // 打った字は残す。その合言葉では受け取れないなら、欄に戻して全部選ぶ。あとで同じ合言葉を試せるなら、「受け取る」に置く
      const retype = status === 410 || status === 404;
      must(r.inputField === code, `打った字が残っていない: 「${r.inputField}」（「${code}」のはず）`);
      must(r.target === (retype ? "recvIn" : "recvGo"), `次にすることの所へ移っていない（いま ${r.target}）`);
      must(r.selected === (retype ? code : ""), `選んだ字が違う: 「${r.selected}」`);
      must(r.differing === (retype ? "true" : null) && r.roleName === "alert", `受け取れないことが、読み上げに伝わらない: ${r.differing} ${r.roleName}`);
      if (retype) {
        await page.keyboard.type("AB"); // そのまま打つと、入れ替わる
        const after = await page.evaluate(() => [document.getElementById("recvIn").value, document.getElementById("recvIn").getAttribute("aria-invalid")]);
        must(after[0] === "AB" && after[1] === null, `打ち直せない: ${JSON.stringify(after)}`);
      }
      return `${status} → 「${r.capabilities}」＋手順 ${r.steps.length} ＋「${r.reason.slice(0, 20)}…」`;
    },
  });
}

CASES.push({
  // **字は届いたが、読めなかったとき**（`CLAUDE.md` §1）。
  //   **「0 件を受け取りました」と言わない。****読めなかったことと、0 件は違う。**
  // **これは他の検査では見えない**（実際に、この道を消しても素通りした）。
  name: "受け取り口は、読めない字を「0 件」と言わない",
  path: "/take", origin: NEXT_BASE, viewport: PC,
  setup: (page) => handoffEndpoint(page),
  async check(page) {
    // **知らない版を、本物の口に預ける**（先頭が `9`）。
    //   **口は中身を読まないので、そのまま預かって、そのまま返す。**
    //   **読めないと分かるのは画面側**（`docs/sync-api.md` §1）。
    const code = await page.evaluate(async () => {
      const res = await fetch("/api/handoff", { method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ payload: "9zzzz" }) });
      return (await res.json()).code;
    });
    await page.locator("#recvIn").fill(code);
    await page.locator("#recvGo").click();
    await waitFor(page, () => !document.getElementById("recvAgain").hidden, "出し直しの案内");
    const r = await page.evaluate(() => ({
      reason: document.getElementById("recvWhy").textContent.trim(),
      sandbox: !document.getElementById("recvGot").hidden,
      heading: document.querySelector("#recvGot .card__title").textContent.trim(),
      cached: JSON.parse(localStorage.getItem("konjaku-next-saved-v1") ?? "[]").length,
    }));
    must(!r.sandbox, "読めなかったのに、受け取った中身の器を出している");
    must(!/0 件/.test(r.heading + r.reason), `「0 件」と言っている: ${r.heading} ／ ${r.reason}`);
    must(/読み取れません/.test(r.reason), `読めなかったと言っていない: ${r.reason}`);
    must(/そのまま/.test(r.reason), `保存が無事だと言っていない: ${r.reason}`);
    must(r.cached === 0, `読めなかったのに控えが増えている（${r.cached} 件）`);
    return `「${r.reason.slice(0, 34)}…」`;
  },
});

CASES.push({
  // **「地図をひらく」は置かない**（2026-08-30。Owner 判断）。
  //   **保存した場所を地図にまとめて出す仕組みが、どこにも無い。**
  //   **地図に出る印は「ここ」1 点だけ。****前は受け取った 1 件目へ飛ばしていた。**
  //   **地図を見たい要求は、各行の「くわしく」→ `/deep` から、場所を選んだ状態で行ける。**
  name: "受け取ったあと、地図へまとめて飛ばさない",
  path: "/take", origin: NEXT_BASE, viewport: PC,
  setup: (page) => handoffEndpoint(page),
  async check(page) {
    const code = await page.evaluate(async () => {
      const compressed = async (t) => {
        const s = new Blob([t]).stream().pipeThrough(new CompressionStream("gzip"));
        return KonjakuSaved.bytes2b64(new Uint8Array(await new Response(s).arrayBuffer()));
      };
      const payload = await KonjakuSaved.toText(
        [{ lat: 35.65531, lon: 139.79672, name: "東京都江東区豊洲三丁目", value: "旧水部", at: 3 }],
        compressed);
      const res = await fetch("/api/handoff", { method: "POST",
        headers: { "content-type": "application/json" }, body: JSON.stringify({ payload }) });
      return (await res.json()).code;
    });
    await page.locator("#recvIn").fill(code);
    await page.locator("#recvGo").click();
    await waitFor(page, () => document.querySelectorAll("#listItems li").length > 0, "一覧の行");
    const r = await page.evaluate(() => ({
      // **「地図をひらく」は置かない**（2026-08-30。Owner 判断）。
      //   **保存した場所を地図にまとめて出す仕組みが、どこにも無い。**
      //   **地図に出る印は「ここ」1 点だけ。****前は受け取った 1 件目へ飛ばしていた。**
      openMap: [...document.querySelectorAll("a,button")]
        .filter((e) => e.checkVisibility() && /地図をひらく/.test(e.textContent)).length,
      exits: [...document.querySelectorAll("a[href]")].filter((e) => e.checkVisibility())
        .map((e) => e.getAttribute("href")),
    }));
    must(r.openMap === 0, "「地図をひらく」が残っている");
    // **出口をゼロにしない**（消すだけだと、行き先が無くなる）
    must(r.exits.includes("./"), `アプリへ戻る道が無い: ${JSON.stringify(r.exits)}`);
    must(r.exits.some((h) => /deep\?ll=/.test(h)), `深掘りへの道が無い: ${JSON.stringify(r.exits)}`);
    return `「地図をひらく」0 件 ／ 出口 ${r.exits.join(" ")}`;
  },
});

CASES.push({
  // **古いリンク（`?take=`）は読まない**（2026-08-30。Owner 判断）。
  //   **まだリリースしていないので、古いリンクを持っている人がいない。**
  //   **残す限り、開けば荷物が配信元へ届く**（クエリは HTTP のリクエスト行に載る）。
  name: "受け取り口は、クエリに載った荷物を読まない",
  path: "/take?take=1W1szNS42NTUzLDEzOS43OTY3LCLosYrmtLIiLCLml6fmsLTpg6giLDNdXQ",
  origin: NEXT_BASE, viewport: PC, setup: watchTime,
  async check(page) {
    await passTime(page, 2500);
    const r = await page.evaluate(() => ({
      receivedCount: !document.getElementById("recvGot").hidden,
      inputField: document.getElementById("recvIn").checkVisibility(),
      cached: JSON.parse(localStorage.getItem("konjaku-next-saved-v1") ?? "[]").length,
    }));
    must(!r.receivedCount, "クエリの荷物を読んでいる（⚠ 開くだけで配信元へ届く形）");
    must(r.cached === 0, `クエリの荷物を黙って足している（${r.cached} 件）`);
    // **画面は壊さない。****合言葉を打つ道は残る**
    must(r.inputField, "合言葉の入力欄が出ていない");
    return "クエリの荷物は読まない（受け取り 0 ／ 控え 0 ／ 入力欄は出る）";
  },
});


//   置けなかった理由は 3 つに分ける。書けないだけのときは、理由を言わない（設定のせいだと言わない）。
for (const [name, reason, setUp] of [
  ["書けない", "", () => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function (k, v) {
      if (k === "konjaku-next-saved-v1") throw new DOMException("空きが足りない（わざと）", "QuotaExceededError");
      return original.call(this, k, v);
    };
  }],
  ["置き場が無い", "この端末には、保存できません（ブラウザの設定によります）。", () =>
    Object.defineProperty(window, "localStorage", { get() { throw new DOMException("使えない（わざと）", "SecurityError"); } })],
  ["控えが壊れている", "この端末に保存した場所を、読めませんでした", () => localStorage.setItem("konjaku-next-saved-v1", "{")],
]) CASES.push({
  // **置けなかったときは、進まない**（2026-08-30）。
  //   **`/saved` は `localStorage` から作る。****置けていなければ、何も並ばない。**
  //   **黙って空の一覧へ送ると、「消えた」と読める**（`CLAUDE.md` §1）。
  // **この道は、検査を足すまで一度も通っていなかった**（わざと壊しても素通りした）。
  name: `受け取り口は、置けなかったときに一覧へ進まず、理由を言い分ける（${name}）`,
  path: "/take", origin: NEXT_BASE, viewport: PC,
  setup: async (page) => {
    await handoffEndpoint(page);
    await page.addInitScript(setUp);
  },
  async check(page) {
    const code = await page.evaluate(async () => {
      const compressed = async (t) => {
        const s = new Blob([t]).stream().pipeThrough(new CompressionStream("gzip"));
        return KonjakuSaved.bytes2b64(new Uint8Array(await new Response(s).arrayBuffer()));
      };
      const payload = await KonjakuSaved.toText(
        [{ lat: 35.65531, lon: 139.79672, name: "東京都江東区豊洲三丁目", value: "旧水部", at: 3 }],
        compressed);
      const res = await fetch("/api/handoff", { method: "POST",
        headers: { "content-type": "application/json" }, body: JSON.stringify({ payload }) });
      return (await res.json()).code;
    });
    await page.locator("#recvIn").fill(code);
    await page.locator("#recvGo").click();
    // **見せてから押してもらう一歩は無い**（2026-08-30）。**押さずに足しに行く。**
    await waitFor(page, () => !document.getElementById("recvGot").hidden, "置けなかったときの断り");
    const r = await page.evaluate(() => ({
      path: location.pathname,
      heading: document.querySelector("#recvGot .card__title")?.textContent.trim() ?? "",
      body: document.querySelector("#recvGot .card__text").textContent.trim(),
      // 見えていて、字の無い段落（読み上げにも残る）
      emptyParagraphs: [...document.querySelectorAll("#recv p, #recv h2")].filter((e) => e.checkVisibility() && !e.textContent.trim()).length,
      inputField: document.getElementById("recvIn")?.checkVisibility() ?? false,
      cached: (() => { try { return localStorage.getItem("konjaku-next-saved-v1"); } catch { return null; } })(),
    }));
    must(!/\/saved$/.test(r.path), `置けていないのに一覧へ進んだ（${r.path}）`);
    // **「足しました」と言わない**（置けていない）
    must(!/足しました/.test(r.heading), `置けていないのに足したと言っている: ${r.heading}`);
    must(/保存できませんでした/.test(r.heading), `置けなかったと言っていない: ${r.heading}`);
    must(r.body === reason, `置けない理由が違う: ${r.body}`);
    must(!r.emptyParagraphs, `字の無い段落が ${r.emptyParagraphs} つ残っている`);
    // **置けていないので、控えは変わらない**（変わっていたら、断りのほうが嘘）
    must(r.cached === (name === "控えが壊れている" ? "{" : null), `置けていないのに控えが変わった: ${r.cached}`);
    must(!r.inputField, "置けなかったのに、入力欄が残っている");
    return `${r.path} に留まり「${r.heading}${r.body}」`;
  },
});
