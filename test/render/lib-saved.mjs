// 画面の検査の手。保存の控えを置く・読む、合言葉の口、2 つのタブ。
import { NEXT_BASE, must } from "./lib.mjs";
// **合言葉の口は、本物を呼ぶ**（偽なのは D1 だけ）。
//   **静的に読む。****動的に読むと、`render-scope` が「読んでいない」と見なし、
//   この 2 つを触っても実描画が回らない**（2026-08-30 に踏んだ）。
import { fakeDb } from "../handoff-fake-d1.mjs";
import WORKER_NEXT from "../../server/worker.js";
import { SP, waitFor, waitAnswer } from "./lib-page.mjs";
import { createReplies } from "./fake/replies.mjs";

// リンクで渡す道は、「別の端末に共有」を押すと出る板に、合言葉と並んでいる。
//   板を出したまま同じ画面を開き直すと、板は出たまま（saved-page.js）。そのときは、押さずに使う。
// 画面が全部終わるまで待つ口を、page.waitForEnd に置く。setup の始めで呼ぶ。本番の入口のまま使い、作り物の土地は読まれない。
//   共有や写しを偽物に替える検査では、替える前に呼ぶ。あとだと、終わらせずに置く偽物まで待つ。
export const watchEnd = async (page) => { page.waitForEnd = (await createReplies(page, { places: [] })).waitForEnd; };

// 途中に許す姿を、出てよい順に並べる。同じ所に留まるか、先へ進むのはよい。1 度出た物が消えて、前の姿へ戻ったら落とす。1 回の見張りごとに作る
export const inOrder = (...steps) => {
  let at = 0;
  return (seen) => { const next = steps.findIndex((isStep, i) => i >= at && isStep(seen)); if (next >= 0) at = next; return next >= 0; };
};

// 別の端末へ渡す板の、いまの姿。終わりも途中も、これで読む（watchDrawn の読み方）。板の無いページと、部品がそろう前は null
export const lookSheet = () => {
  const $ = (id) => document.getElementById(id), board = $("code"), note = $("codeNote"), entry = $("crossDev"), overflow = document.documentElement.scrollWidth - innerWidth;
  if (!board || !note || !entry) return null;
  if (!board.checkVisibility()) return { isOpen: false, isEntryShown: entry.checkVisibility(), overflow };
  const area = board.getBoundingClientRect(), said = note.getBoundingClientRect(), word = $("codeWord"), wordArea = word.getBoundingClientRect(), text = (id) => $(id).textContent.trim();
  const top = Math.max(0, area.top), bottom = Math.min(innerHeight, area.bottom);
  // 板の中で見えているボタンの、真ん中に別の物が在るか。送らないと見えない分は数えない
  const covered = ["byCode", "handOut", "handCopy"].filter((id) => {
    const button = $(id), { left, right, top: from, bottom: to } = button.getBoundingClientRect(), x = (left + right) / 2, y = (from + to) / 2;
    return button.checkVisibility() && y > top && y < bottom && !button.contains(document.elementFromPoint(x, y));
  });
  return { isOpen: true, isEntryShown: entry.checkVisibility(), overflow, note: note.textContent, role: note.getAttribute("role"),
    isNoteInside: said.top >= top && said.bottom <= bottom && said.left >= 0 && said.right <= innerWidth,
    isCut: note.scrollWidth > note.clientWidth || note.scrollHeight > note.clientHeight + 1 || board.scrollWidth > board.clientWidth,
    buttons: ["byCodeText", "handOutText", "handCopyText"].map((id) => $(id).textContent).join("、"), covered,
    isWaysShown: $("codeWays").checkVisibility(), isLinkShown: $("handOut").checkVisibility(), linkHeight: Math.round($("handOut").getBoundingClientRect().height),
    isCodeShown: $("codeBody").checkVisibility(), word: text("codeWord"), address: text("codeUrl"), left: text("codeLeft"),
    wordSize: Math.round(parseFloat(getComputedStyle(word).fontSize)), isWordInside: wordArea.top >= 0 && wordArea.bottom <= innerHeight };
};
// 板が出ているあいだ、いつも成り立つこと。notes は、出ていてよい知らせ。合言葉を出す段に居てよいのは、isCodeFine のときだけ
const isIssued = (r) => /^[0-9A-HJKMNP-TV-Z]{8}$/.test(r.word) && /^あと .+使えます$/.test(r.left);
export const isSheetFine = ({ notes = [""], isCodeFine = isIssued } = {}) => (r) => !r?.isOpen || (notes.includes(r.note) && r.role === "status" && (!r.note || r.isNoteInside) && !r.isCut && !r.covered.length
  && /^(合言葉で共有|用意しています)、リンクを送る、リンクをコピー$/.test(r.buttons) && (r.isCodeShown ? !r.isWaysShown && isCodeFine(r) : r.isWaysShown && r.isLinkShown));

// 一覧の画面を開き、最後まで始まるのを待つ
export const openList = async (page) => {
  await page.goto(`${NEXT_BASE}/saved.html`, { waitUntil: "domcontentloaded" });
  await waitFor(page, () => document.documentElement.dataset.started === "", "一覧の画面の始まり");
};

export async function openLinkRoute(page) {
  if (!await page.locator("#code").isVisible()) await page.locator("#crossDev").click();
  await waitFor(page, () => document.getElementById("handOut").checkVisibility(), "リンクを送るボタン");
}

// **合言葉の口は、本物の `server/worker.js` を呼ぶ。****偽なのは D1 だけ。**
//
// **前は「契約どおり返す偽物」を手で書いていた**（2026-08-29 にやめた）。
//   **手で書くと、本物が返す形を変えたときに、画面側の検査だけ古いまま通る**
//   （`CLAUDE.md` §3「同じ問いに答える実装を 2 つ持たない」）。
//   **突き合わせるのではなく、1 つにした。**
// **これで確かめられるのは「画面と口が噛み合っている」まで。**
//   **本物の D1 と話せるかは、出したあとにしか分からない**（`CLAUDE.md` §1）。
export const handoffEndpoint = async (page, opts = {}) => {
  const W = { default: WORKER_NEXT };
  const db = fakeDb();
  const env = { DB: db, ...(opts.env ?? {}) };
  await page.route("**/api/handoff*", async (route) => send(route, W, env, opts));
  await page.route("**/api/handoff/*", async (route) => send(route, W, env, opts));
  return db;
};
export const send = async (route, W, env, opts) => {
  if (opts.drop) return route.fulfill({ status: opts.drop, contentType: "application/json",
                                          body: JSON.stringify({ error: "x" }) });
  const r = route.request();
  const u = new URL(r.url());
  // **接続元は、本物と同じ見出しで渡す**（試行回数を数えるのに使っている）
  const req = new Request(`https://example.invalid${u.pathname}${u.search}`, {
    method: r.method(),
    headers: { ...r.headers(), "cf-connecting-ip": "203.0.113.7" },
    body: r.method() === "POST" ? (r.postData() ?? "") : undefined,
  });
  const res = await W.default.fetch(req, env);
  return route.fulfill({ status: res.status,
    headers: Object.fromEntries(res.headers), body: await res.text() });
};

// 多すぎて渡せないとき。サーバの口は本物（偽なのは D1 だけ）なので、断る長さも本物。
//   合言葉とリンクで言うことが食い違わないこと、長い字が切れず、読み終わる前に消えないことを見る。
export const putPlaces = (page, count) => page.evaluate((n) => {
  const noise = (i) => { const x = Math.sin(i * 12.9898) * 43758.5453; return x - Math.floor(x); };
  const list = Array.from({ length: n }, (_, i) => ({ lat: 35.6 + noise(i) * .1, lon: 139.7 + noise(i + .5) * .1,
    name: `江東区 豊洲${"一二三四五"[i % 5]}丁目`, value: "低地", at: 1756400000000 - i * 5000000 - Math.floor(noise(i + .7) * 5000000) }));
  localStorage.setItem("konjaku-next-saved-v1", JSON.stringify(list));
  dispatchEvent(new StorageEvent("storage", { key: "konjaku-next-saved-v1" }));
}, count);

// ---- 地図を開いたまま、ほかのタブで保存した場所が変わったとき（docs/adr/0065 の追記） ----
//   前は、開いたときの一覧を丸ごと書いていたので、ほかのタブで足したものが消え、外したものが戻った。
//   1 つの器に 2 つのタブを開いて見る。最初から浦安が 1 件入っている。
//   待つのは、いつも画面か控えの変化。決まった時間では待たない。
//   別の器で開くので、走り終わりの「外へ出た本数」には入らない（判定の材料は地理院から取っている）。
export const SAVED_KEY = "konjaku-next-saved-v1";
export const pointNames = { "豊洲": [35.6553, 139.7967], "浦安": [35.6536, 139.9021], "春日部": [35.9756, 139.7523], "東雲": [35.64, 139.79] };
export const toPoint = (name, add = {}) => ({ lat: pointNames[name][0], lon: pointNames[name][1], name: name, value: "低地", meiji: null, at: 1, ...add });
// 押したあと、控えに書き終わるまで待つ。同じ順番の列に並び、自分の番が来たら、先の分は終わっている
export const waitForWrite = (t) => t.evaluate((k) => navigator.locks.request(k, () => {}), SAVED_KEY);
// 控えを変える順番を、このタブが持ったままにする。放すのは releaseTurn()
export const holdTurn = (t) => t.evaluate((k) => new Promise((held) => {
  navigator.locks.request(k, () => new Promise((release) => { window.releaseTurn = release; held(); }));
}), SAVED_KEY);
/** 場所を預けて、合言葉をもらう。 */
export const deposit = (t, list) => t.evaluate(async (list) => {
  const res = await fetch("/api/handoff", { method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ payload: await KonjakuSaved.toText(list, null) }) });
  return (await res.json()).code;
}, list);
export const viewInTab = async (page, inspect, { cached: cache = JSON.stringify([toPoint("浦安")]), setup } = {}) => {
  const sandbox = await page.context().browser().newContext({ viewport: SP, serviceWorkers: "block",
    storageState: { cookies: [], origins: [{ origin: NEXT_BASE, localStorage: [{ name: SAVED_KEY, value: cache }] }] } });
  const exceptions = [];
  try {
    await setup?.(sandbox);
    await handoffEndpoint(sandbox);
    await sandbox.route("**/api/events", (r) => r.fulfill({ status: 204, body: "" }));
    await sandbox.route((u) => /\.(png|jpg)$/.test(u.pathname), (r) => r.abort());   // 絵は見ない
    // 町名は手元で返す。止めておくこともできる（止めた.聞かれた を待ってから、止めた.letGo() で返す）
    const stopped = { pending: null, letGo: () => {}, arrived: () => {} };
    stopped.stop = () => {
      stopped.pending = new Promise((f) => { stopped.letGo = f; });
      // 聞かれなければ、10 秒で落とす。上限が無いと、検査の全部が止まる
      stopped.asked = new Promise((f, fail) => { const timer = setTimeout(() => fail(new Error("10 秒たっても、町名を聞きに来ない")), 10000); stopped.arrived = () => { clearTimeout(timer); f(); }; });
      stopped.asked.catch(() => {});   // 落とすのは、待っている検査
    };
    await sandbox.route("**://mreversegeocoder.gsi.go.jp/**", async (r) => {
      const pending = stopped.pending;
      stopped.arrived();
      await pending;
      await r.fulfill({ status: 200, contentType: "application/json",
        headers: { "access-control-allow-origin": "*" }, body: JSON.stringify({ results: { lv01Nm: "届いた町名" } }) });
    });
    // 町名を読み終えて、その続きまで走ったことの印
    await sandbox.addInitScript(() => {
      const original = Response.prototype.json;
      Response.prototype.json = async function () {
        const v = await original.call(this);
        if (/LonLatToAddress/.test(this.url)) setTimeout(() => { window.townNameLoaded = true; });
        return v;
      };
    });
    const open = async (path, { stopNotice = false, withoutLocks = false, canWaitEnd = false } = {}) => {
      const t = await sandbox.newPage();
      if (canWaitEnd) await watchEnd(t);
      if (withoutLocks) await t.addInitScript(() => Object.defineProperty(navigator, "locks", { value: undefined }));
      t.on("pageerror", (e) => exceptions.push(String(e).slice(0, 160)));
      t.isCounted = [];   // このタブが送った計測
      t.on("request", (q) => { if (/\/api\/events$/.test(q.url())) t.isCounted.push(JSON.parse(q.postData())); });
      if (stopNotice)
        await t.addInitScript(() => addEventListener("storage", (e) => e.stopImmediatePropagation(), true));
      await t.goto(NEXT_BASE + path, { waitUntil: "domcontentloaded" });
      return t;
    };
    const map = async (name, opts) => {
      const t = await open(`/?ll=${pointNames[name]}`, opts);
      await waitAnswer(t);
      await waitFor(t, () => !document.getElementById("share").hidden, "判定");
      return t;
    };
    const mark = (t) => t.evaluate(() => document.getElementById("save").getAttribute("aria-pressed") === "true");
    const waitForMark = (t, needed, caseName) => t.waitForFunction(
      (v) => document.getElementById("save").getAttribute("aria-pressed") === v, String(needed), { timeout: 8000 })
      .catch(() => { throw new Error(`${caseName}: 印が「${needed ? "保存ずみ" : "保存"}」にならない`); });
    const click = async (t) => { const before = await mark(t); await t.locator("#save").click(); await waitForMark(t, !before, "押した"); };
    const raw = (t) => t.evaluate((k) => localStorage.getItem(k), SAVED_KEY);
    const read = async (t) => JSON.parse(await raw(t));
    const lookUpName = (r) => Object.keys(pointNames).find((n) => Math.hypot(r.lat - pointNames[n][0], r.lon - pointNames[n][1]) < 0.0004) ?? "?";
    const sameItem = async (t, needed, caseName) => {
      const present = (await read(t)).map(lookUpName).sort();
      must(present.join() === [...needed].sort().join(), `${caseName}: 控えが ${present.length} 件（${present.join("・")}）。${needed.length} 件（${needed.join("・")}）のはず`);
    };
    const r = await inspect({ open, map, mark, waitForMark, click, raw, load: read, sameItem, deposit, stopped });
    must(!exceptions.length, `JSエラー: ${exceptions[0]}`);
    return r;
  } finally { await sandbox.close(); }
};

// ---- 一覧（/saved）を開いたまま、ほかのタブで保存した場所が変わったとき ----
//   前は、開いたときの一覧を出し続け、別の端末へ渡す荷物にも古い一覧を入れていた。
export const listView = (t) => t.evaluate(() => {
  const isVisible = (id) => document.getElementById(id).checkVisibility();
  return { rows: [...document.querySelectorAll("#listItems a")].map((e) => e.getAttribute("href")), itemCount: document.getElementById("listN").textContent,
    name: [...document.querySelectorAll("#listItems .list__name")].map((e) => e.textContent),
    empty: isVisible("listEmpty"), emptyText: document.querySelector(".list__emptyH").textContent, note: isVisible("listNote"),
    entry: isVisible("crossDev"), sheet: isVisible("code"), handoffCode: document.getElementById("codeWord").textContent.trim() };
});
export const rowsOf = (t, n, caseName) => t.waitForFunction((n) => document.querySelectorAll("#listItems li").length === n, n, { timeout: 8000 })
  .catch(async () => { throw new Error(`${caseName}: 一覧が ${(await listView(t)).rows.length} 行のまま（${n} 行のはず）`); });
export const put = (t, list) => t.evaluate(([k, v]) => localStorage.setItem(k, v),
  [SAVED_KEY, typeof list === "string" ? list : JSON.stringify(list)]);
export const many = (n, from = 0) => Array.from({ length: n }, (_, i) => ({ lat: 34 + (i + from) * 0.01, lon: 135, name: `場所 ${i + from}`, value: "低地", meiji: null, at: 1 }));
export const doneText = { text: "この端末に保存しました", button: "保存した場所を見る →", linkTarget: "./saved", mark: "★ 保存" };
export const removedText = { text: "保存した場所から外しました", button: "元に戻す", mark: "☆ 保存" };

// ---- 壊れた控えに、どの画面からも書かない ----
//   書かないのは、控えの全体が読めないときだけ。一部の行だけ読めないときは、読めない行を残したまま書く（下の 2 件）。
//   壊れ方ごとの違いは test/unit/saved.test.mjs が見る。ここは 4 つの画面を通す。
export const broken = '[{"lat":35.65';

// ---- 狭い幅の一覧: 合言葉の板は、一覧の上に重なる ----
//   開いているあいだ、後ろは動かず、押せず、読み上げもされない。閉じると、見ていた所とボタンへ戻る。
export const seedList = (itemCount, fontScale = 1) => async (page) => {
  await page.route("**/api/handoff", (r) => r.fulfill(
    { status: 200, contentType: "application/json", body: JSON.stringify({ code: "WWWWWWWW", ttl_sec: 300 }) }));
  await page.addInitScript(([itemCount, fontScale]) => {
    localStorage.setItem("konjaku-next-saved-v1", JSON.stringify(Array.from({ length: itemCount }, (_, i) =>
      ({ lat: 35 + i / 100, lon: 139, name: `東京都江東区豊洲 ${i + 1} 丁目`, value: "三角州・海岸低地", meiji: "河川・湖沼・海面", at: 1 }))));
    addEventListener("DOMContentLoaded", () => { document.documentElement.style.fontSize = `${fontScale * 100}%`; });
    // 回したことが画面に届き、そのあと 2 回描かれるまでを数える（動かないことを、待つ時間で見ない）
    window.ran = 0;
    addEventListener("wheel", () => requestAnimationFrame(() => requestAnimationFrame(() => { window.ran++; })), { passive: true, capture: true });
  }, [itemCount, fontScale]);
};

// ---- 返事が、いつまでも来ないとき。黙って待たせず、待つ上限を過ぎたら、読めなかったと言う ----
//   上限の数は static-json.js が持つ。ここでは 1/8 に縮めて流し、縮める前の数が渡っていることも見る。
export const lowerLimit = (page) => page.addInitScript(() => {
  const originalText = AbortSignal.timeout.bind(AbortSignal);
  globalThis.__limit = [];
  AbortSignal.timeout = (ms) => { __limit.push(ms); return originalText(ms / 8); };
});
