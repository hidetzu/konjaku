// 2 つのタブで同じ控えを使う検査。片方の保存・外し・受け取りが、もう片方で食い違わないことを見る。
import { NEXT_BASE, must } from "../lib.mjs";
import { TOYOSU, SP, waitFor, waitAnswer, shouldSay } from "../lib-page.mjs";
import { SAVED_KEY, pointNames, toPoint, waitForWrite, holdTurn, viewInTab, listView, rowsOf, put, many, doneText, removedText, broken } from "../lib-saved.mjs";
import { LANDFORM, createPlace } from "../fake/land.mjs";
import { withFakeLand } from "../fake/open.mjs";
import { waitUntil } from "../wait-until.mjs";

export const CASES = [];

for (const [name, inspect, opts] of [
  ["ほかのタブで受け取った場所が、地図で保存しても消えない", async ({ open, map, click, sameItem, deposit }) => {
    const A = await map("豊洲"), B = await open("/take");
    await B.locator("#recvIn").fill(await deposit(B, [toPoint("春日部"), toPoint("東雲")]));
    await B.locator("#recvGo").click();
    await B.waitForURL(/\/saved/);
    await sameItem(B, ["浦安", "春日部", "東雲"], "受け取った");
    await click(A);
    await sameItem(A, ["浦安", "春日部", "東雲", "豊洲"], "地図で保存した");
    return "3 件に 1 件足して 4 件";
  }],
  ["ほかのタブの地図で保存した場所が、地図で保存しても消えない", async ({ map, click, sameItem }) => {
    const A = await map("豊洲"), B = await map("春日部");
    await click(B);
    await click(A);
    await sameItem(A, ["浦安", "春日部", "豊洲"], "両方で保存した");
    await click(B);   // 外す
    await sameItem(B, ["浦安", "豊洲"], "片方で外した");
    return "1 件に両方で足して 3 件・片方を外して 2 件";
  }],
  ["ほかのタブで外した場所が、地図で保存しても戻らない", async ({ map, click, sameItem }) => {
    const A = await map("豊洲"), B = await map("浦安");
    await click(B);
    await click(A);
    await sameItem(A, ["豊洲"], "ほかのタブで外してから保存した");
    return "外したまま・足した 1 件だけ";
  }],
  ["同じ場所を両方のタブで保存しても 2 件にならず、先に保存したほうが残る", async ({ map, click, sameItem, load: read, mark }) => {
    const A = await map("豊洲", { stopNotice: true }), B = await map("豊洲");
    await click(B);
    await B.waitForFunction((k) => /届いた町名/.test(localStorage.getItem(k)), SAVED_KEY);
    const before = (await read(B)).find((r) => r.name === "届いた町名");
    must(!await mark(A), "知らせを止めたのに、印が変わった（この検査が何も見ていない）");
    await click(A);
    await sameItem(A, ["浦安", "豊洲"], "両方で同じ場所を保存した");
    must((await read(A)).some((r) => r.at === before.at && r.name === before.name), "先に保存したほうが、書き換わった");
    return "2 件のまま・時刻も町名も先のもの";
  }],
  ["ほかのタブで保存した・外したら、地図の印も合う", async ({ map, click, waitForMark, mark, sameItem }) => {
    const A = await map("豊洲"), B = await map("豊洲");
    await click(B); await waitForMark(A, true, "ほかのタブで保存した");
    await click(A); await waitForMark(B, false, "ほかのタブで外した");
    await sameItem(A, ["浦安"], "片方で足して、もう片方で外した");
    // 「戻る」で画面がそのまま返るとき、しまわれていた間の知らせは届かない
    const C = await map("豊洲", { stopNotice: true });
    await click(A); await waitForMark(B, true, "もう一度保存した");
    must(!await mark(C), "知らせを止めたのに、印が変わった（この検査が何も見ていない）");
    await C.evaluate(() => dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
    await waitForMark(C, true, "「戻る」で返ってきた");
    return "保存・外す・「戻る」の 3 通りとも合う";
  }],
  ["町名が届くのを待つあいだに、ほかのタブで変わっても巻き戻さない", async ({ map, click, sameItem, load: read, stopped }) => {
    // 知らせが届く前でも守れること（届けば手持ちも新しくなるので、書き方の誤りが隠れる）
    const A = await map("豊洲", { stopNotice: true }), B = await map("春日部");
    stopped.stop(); await click(A); await stopped.asked;
    stopped.pending = null; await click(B); await B.waitForFunction(() => window.townNameLoaded);
    stopped.letGo(); await A.waitForFunction(() => window.townNameLoaded); await waitForWrite(A);
    await sameItem(A, ["浦安", "春日部", "豊洲"], "待つあいだに、ほかのタブで足した");
    must((await read(A)).filter((r) => r.name === "届いた町名").length === 2, "町名が書き足されていない");
    // 待つあいだに、ほかのタブで外された。同じタブでは、読めた町名を覚えていて、もう聞かない。まだ聞いていない場所を、新しいタブで開く
    const C = await map("東雲", { stopNotice: true });
    stopped.stop(); await click(C); await stopped.asked;
    const D = await map("東雲"); await click(D);
    await sameItem(D, ["浦安", "春日部", "豊洲"], "ほかのタブで外した");
    stopped.letGo(); await C.waitForFunction(() => window.townNameLoaded); await waitForWrite(C);
    await sameItem(C, ["浦安", "春日部", "豊洲"], "外したあとに町名が届いた");
    return "足されたものは残り、町名は入り、外されたものは戻らない";
  }],
  ["覚えている町名を、聞かずに書き足すときも、ほかのタブの変わりを巻き戻さない", async ({ open, map, click, sameItem, load: read, stopped }) => {
    const A = await map("豊洲", { stopNotice: true }), B = await open("/about");
    for (const t of [A, B]) await t.evaluate(() => { const real = globalThis.setTimeout; globalThis.setTimeout = (f, ms, ...rest) => (ms === 2000 ? 0 : real(f, ms, ...rest)); });   // 2 秒であきらめる時計を止める
    await click(A); await A.waitForFunction(() => window.townNameLoaded); await waitForWrite(A);
    let askedCount = 0; stopped.arrived = () => { askedCount++; };
    const waitQueue = (count) => B.waitForFunction(async ([key, n]) => (await navigator.locks.query()).pending.filter(({ name }) => name === key).length === n, [SAVED_KEY, count]);
    // 外してから、保存し直す。書く順は、保存、ほかのタブの変わり、町名
    const saveAgain = async (change) => {
      await click(A); await holdTurn(B);
      await A.evaluate(() => document.getElementById("save").click()); await waitQueue(1);
      await B.evaluate(({ add, removed }) => { window.changing = KonjakuSaved.change(localStorage, (list) => [...list.filter((r) => r.lat !== removed?.lat), ...(add ? [add] : [])]); }, change); await waitQueue(2);
      await B.evaluate(() => { window.releaseTurn(); return window.changing; }); await waitForWrite(A);
    };
    await saveAgain({ add: toPoint("春日部") });
    await sameItem(A, ["浦安", "春日部", "豊洲"], "保存し直すあいだに、ほかのタブで足した");
    const saved = (await read(A)).find((r) => r.name === "届いた町名");
    must(saved, "覚えている町名が、書き足されていない");
    await saveAgain({ removed: saved });
    await sameItem(A, ["浦安", "春日部"], "保存し直すあいだに、ほかのタブで外した");
    must(askedCount === 0, `町名を ${askedCount} 回聞き直した（覚えている形を見ていない）`);
    return "聞かずに町名が入り、足されたものは残り、外されたものは戻らない";
  }],
  ["受け取りの返事を待つあいだに、ほかのタブで保存しても消えない", async ({ open, map, click, sameItem, deposit }) => {
    const B = await open("/take"), A = await map("豊洲");
    const handoffCode = await deposit(B, [toPoint("春日部")]);
    let letGo; const pending = new Promise((f) => { letGo = f; });
    await B.route("**/api/handoff/*", async (r) => { await pending; await r.fallback(); });
    await B.locator("#recvIn").fill(handoffCode); await B.locator("#recvGo").click();
    await click(A); letGo();
    await B.waitForURL(/\/saved/);
    await sameItem(B, ["浦安", "春日部", "豊洲"], "待つあいだに保存した");
    return "1 件に両方から足して 3 件";
  }],
  // 読んでから書くまでに間があくと、必ず重なる。順番を待たない書き方では、毎回どれかが消える
  ...[
    ["町名の書き足しと受け取り", "map"], ["受け取りと町名の書き足し", "take"], ["保存を押した瞬間と受け取り", "press"], ["受け取りと保存を押した瞬間", "receive"],
  ].map(([title, slowSide]) => [`2 つのタブの書き込みが重なっても、どちらも残る: ${title}`, async ({ open, map, click, sameItem, load: read, deposit, stopped }) => {
    const B = await open("/take"), A = await map("豊洲"), code = await deposit(B, [toPoint("春日部")]);
    let sendReply; const replied = new Promise((f) => { sendReply = f; });
    await B.route("**/api/handoff/*", async (r) => { await replied; await r.fallback(); });
    await B.locator("#recvIn").fill(code); await B.locator("#recvGo").click();
    const isPress = slowSide === "press" || slowSide === "receive";
    if (!isPress) { stopped.stop(); await click(A); await stopped.asked; }
    const writeOnMap = () => isPress ? A.evaluate(() => { setTimeout(() => document.getElementById("save").click()); }) : stopped.letGo();
    const isMapFirst = slowSide === "map" || slowSide === "press";
    await (isMapFirst ? A : B).evaluate((key) => {   // 控えを読んでから 300ms、ほかのことをしない
      const original = Storage.prototype.getItem;
      Storage.prototype.getItem = function (k) { const v = original.call(this, k); if (k === key && !window.hasPaused) { window.hasPaused = true; const end = performance.now() + 300; while (performance.now() < end); } return v; };
    }, SAVED_KEY);
    await (isMapFirst ? writeOnMap() : sendReply());
    await new Promise((f) => setTimeout(f, 120));   // 先の側が、読み終えて止まっているあいだ
    await (isMapFirst ? sendReply() : writeOnMap());
    await B.waitForURL(/\/saved/); await A.waitForFunction(() => window.townNameLoaded);
    await B.waitForFunction((k) => /届いた町名/.test(localStorage.getItem(k)), SAVED_KEY, { timeout: 5000 }).catch(() => {});
    await sameItem(B, ["浦安", "春日部", "豊洲"], title);
    must((await read(B)).some((r) => r.name === "届いた町名"), "町名の書き足しが消えた");
    return "3 件とも在り、町名も入った";
  }]),
  ["2 つのタブから同時に 300 件ずつ足しても、1 件も消えない", async ({ open }) => {
    const tabs = [await open("/take"), await open("/take")];
    const failed = await Promise.all(tabs.map((t, side) => t.evaluate(async (side) => {
      let count = 0;
      for (let i = 0; i < 300; i++) if (!(await KonjakuSaved.change(localStorage, (list) => KonjakuSaved.add(list, { lat: 30 + i / 100, lon: 130 + side, at: i }))).ok) count++;
      return count;
    }, side)));
    const count = await tabs[0].evaluate(() => KonjakuSaved.load(localStorage).list.length);
    must(count === 601 && !failed.some(Boolean), `601 件のはずが ${count} 件（書けなかったと返したもの ${failed.join("・")}）`);
    return "601 件";
  }],
  ["順番が来るまで「保存しました」と言わず、2 秒で来なければ「保存できませんでした」と言い、あとから書かない", async ({ open, map, sameItem, deposit, mark }) => {
    const holder = await open("/about"), B = await open("/take"), A = await map("豊洲"), code = await deposit(B, [toPoint("春日部")]);
    await holdTurn(holder);
    await A.locator("#save").click();
    const early = await A.locator("#did").textContent();
    must(!early && !await mark(A), `書く前に、書けたと言っている: ${early}`);
    await waitFor(A, () => document.getElementById("did").textContent === "この端末に保存できませんでした", "保存できなかったと言う");
    must(!await mark(A), "書けていないのに「保存ずみ」と出ている");
    await B.locator("#recvIn").fill(code); await B.locator("#recvGo").click();
    await waitFor(B, () => document.querySelector("#recvGot .card__title").textContent === "この端末に保存できませんでした" && document.querySelector("#recvGot .card__title").checkVisibility(), "受け取りも、保存できなかったと言う");
    await holder.evaluate(() => window.releaseTurn());
    // 順番が空いたあと、同じ列に並んで自分の番が来るまで待つ。前の分が残っていれば、先に書かれている
    await holder.evaluate((k) => navigator.locks.request(k, () => {}), SAVED_KEY);
    await sameItem(A, ["浦安"], "順番が空いたあと");
    await A.locator("#save").click(); await waitFor(A, () => document.getElementById("did").textContent.startsWith("この端末に保存しました"), "もう一度押せば保存できる");
    await sameItem(A, ["浦安", "豊洲"], "もう一度押した");
    return "言ったとおり、控えは 1 件のまま。もう一度押すと 2 件";
  }],
  ["保存を押してすぐ、ほかの画面へ移っても・閉じても残る（順番を待っているあいだでも）", async ({ open, map, sameItem }) => {
    const holder = await open("/about");
    for (const isHeld of [false, true]) for (const [how, leave] of [["移る", () => { document.getElementById("save").click(); location.href = "/about"; }], ["閉じる", null]]) {
      const A = await map("豊洲");
      if (isHeld) await holdTurn(holder);
      if (leave) { await A.evaluate(leave); await A.waitForURL(/\/about/); }
      else { await A.evaluate(() => document.getElementById("save").click()); await A.close({ runBeforeUnload: true }); while (!A.isClosed()) await new Promise((f) => setTimeout(f, 20)); }
      await sameItem(holder, ["浦安", "豊洲"], `${how}（${isHeld ? "ほかのタブが順番を持ったまま" : "ふつう"}）`);
      if (isHeld) await holder.evaluate(() => window.releaseTurn());
      await holder.evaluate((k) => KonjakuSaved.change(localStorage, (list) => list.filter((r) => r.name === "浦安")), SAVED_KEY);
      if (leave) await A.close();
    }
    return "4 通りとも残る";
  }],
  ["順番待ちが無いブラウザでも、保存・外す・元に戻す・受け取りができる", async ({ open, map, click, sameItem, deposit }) => {
    const A = await map("豊洲", { withoutLocks: true }), B = await open("/take", { withoutLocks: true });
    must(await A.evaluate(() => !navigator.locks) && await B.evaluate(() => !navigator.locks), "順番待ちを無くせていない（この検査が何も見ていない）");
    await click(A); await click(A); await sameItem(A, ["浦安"], "外した");
    await A.locator("#did button").click(); await sameItem(A, ["浦安", "豊洲"], "元に戻した");
    await B.locator("#recvIn").fill(await deposit(B, [toPoint("春日部")])); await B.locator("#recvGo").click(); await B.waitForURL(/\/saved/);
    await sameItem(B, ["浦安", "春日部", "豊洲"], "受け取った");
    return "4 つともできる";
  }],
  ["控えが読めないときは、保存でも受け取りでも上書きしない", async ({ open, map, mark, raw }) => {
    const original = "読めない控え";
    const A = await map("豊洲");
    await A.locator("#save").click(); await waitForWrite(A);
    must(await raw(A) === original, `読めない控えを、地図の保存が上書きした: ${(await raw(A)).slice(0, 80)}`);
    must(!await mark(A), "書いていないのに「保存ずみ」と出ている");
    const B = await open("/take#" + "1" + Buffer.from(JSON.stringify([[35.64, 139.79, "東雲", "低地", 1]])).toString("base64url"));
    await Promise.race([B.waitForURL(/\/saved/), B.locator("#recvGot").waitFor({ state: "visible" })]);
    must(await raw(B) === original, `読めない控えを、受け取りが上書きした: ${(await raw(B)).slice(0, 80)}`);
    must(/保存できませんでした/.test(await B.locator("#recvGot .card__title").textContent()), "残せなかったことを言っていない");
    return "どちらも元の字のまま";
  }, { cached: "読めない控え" }],
]) CASES.push({
  name: `${name}（2 つのタブ）`, path: "/about", origin: NEXT_BASE, viewport: SP,
  check: (page) => viewInTab(page, inspect, opts),
});
// 合言葉の荷物を、受け取る側と同じ道で開く
const payloadCount = (t, handoffCode) => t.evaluate(async (c) => {
  const { payload } = await (await fetch(`/api/handoff/${c}`)).json();
  const decompress = (x) => new Response(new Blob([KonjakuSaved.b642bytes(x)]).stream().pipeThrough(new DecompressionStream("gzip"))).text();
  return (await KonjakuSaved.fromText(payload, decompress)).length;
}, handoffCode);
const issueHandoffCode = async (t) => {
  if (!(await listView(t)).sheet) await t.locator("#crossDev").click();
  await t.locator("#byCode").click();
  await waitFor(t, () => document.getElementById("codeWord").textContent.trim().length === 8, "合言葉");
  return (await listView(t)).handoffCode;
};
const rememberShare = (t) => t.evaluate(() => { window.provided = []; navigator.share = async (d) => { window.provided.push(d.url); }; });

for (const [name, inspect, opts] of [
  ["開いたままの一覧に、ほかのタブで保存した・外した場所が合う", async ({ open, map, click }) => {
    const L = await open("/saved"), B = await map("豊洲");
    await rowsOf(L, 1, "開いた");
    await L.locator("#listItems a").focus();
    await L.evaluate(() => { window.originalRow = document.activeElement; });
    await click(B); await rowsOf(L, 2, "ほかのタブで保存した");
    await L.waitForFunction(() => document.querySelector("#listItems .list__name").textContent === "届いた町名");
    const increased = await listView(L);
    must(increased.itemCount === "2 件", `件数の字が合わない: ${increased.itemCount}`);
    must(await L.evaluate(() => window.originalRow.isConnected && document.activeElement === window.originalRow), "変わっていない行を作り直した（フォーカスが飛ぶ）");
    // 合言葉を出したあとに増えたら、古い合言葉は消し、わけを言う。勝手には送らない
    let deposited = 0; L.on("request", (q) => { if (/\/api\/handoff$/.test(q.url())) deposited++; });
    const word = await issueHandoffCode(L);
    const C = await map("春日部"); await click(C); await rowsOf(L, 3, "合言葉を出したあとに保存した");
    const after = await listView(L);
    const note = () => L.locator("#codeNote").textContent();
    must(after.sheet && !after.handoffCode && deposited === 1 && await note() === "保存した場所が変わりました。もう一度「合言葉で共有」を押してください。", `出したあとに増えたら: ${JSON.stringify(after)} ${deposited} 回・${await note()}`);
    const next = await issueHandoffCode(L);
    must(next !== word && deposited === 2 && await note() === "保存した場所が変わったので、新しい合言葉を出しました。" && await payloadCount(L, next) === 3, `押し直したら: ${next} ${deposited} 回・${await note()}`);
    await click(B); await click(C); await rowsOf(L, 1, "ほかのタブで外した");
    must(L.isCounted.length === 1 && L.isCounted[0].event_type === "page_load", `計測が ${L.isCounted.length} 本（1 本のはず）`);
    return "1 → 2 → 3 → 1 行・フォーカスはそのまま・計測は 1 本";
  }],
  ["知らせが届いていなくても、渡す荷物はいまの控え", async ({ open, raw }) => {
    const L = await open("/saved", { stopNotice: true }), B = await open("/about");
    await rowsOf(L, 1, "開いた");
    await put(B, many(3));
    must((await listView(L)).rows.length === 1, "知らせを止めたのに、一覧が変わった（この検査が何も見ていない）");
    const n = await payloadCount(L, await issueHandoffCode(L));
    must(n === 3 && (await listView(L)).rows.length === 3, `合言葉の荷物が ${n} 件・一覧が ${(await listView(L)).rows.length} 行（どちらも 3 のはず）`);
    await rememberShare(L);
    await L.locator("#codeBack").click();
    await put(B, many(4));
    await L.locator("#handOut").click();
    await L.waitForFunction(() => window.provided.length === 1);
    const m = await L.evaluate(async () => {
      const decompress = (x) => new Response(new Blob([KonjakuSaved.b642bytes(x)]).stream().pipeThrough(new DecompressionStream("gzip"))).text();
      return (await KonjakuSaved.fromText(new URL(window.provided[0]).hash.slice(1), decompress)).length;
    });
    must(m === 4 && JSON.parse(await raw(L)).length === 4, `リンクの荷物が ${m} 件（4 件のはず）`);
    return "合言葉 3 件・リンク 4 件";
  }],
  ["控えが読めなくなったら、空も古い一覧も渡さない", async ({ open, raw }) => {
    const L = await open("/saved", { stopNotice: true }), B = await open("/about");
    let deposited = 0; L.on("request", (q) => { if (/\/api\/handoff$/.test(q.url())) deposited++; });
    await issueHandoffCode(L); await L.locator("#codeBack").click(); await rememberShare(L);
    await put(B, "読めない控え");
    await L.locator("#handOut").click();
    await L.waitForFunction(() => window.provided.length || !document.querySelector("#listItems li"));
    const r = await listView(L);
    must(!(await L.evaluate(() => window.provided.length)), "読めないのに、リンクを渡した");
    must(r.emptyText === "この端末に保存した場所を、読めませんでした" && r.empty && !r.entry && !r.sheet, `読めないことを言っていない: ${JSON.stringify(r)}`);
    must(await raw(L) === "読めない控え", "一覧の画面が控えを書き換えた");
    // 読めるようになったら戻り、0 件の字も元どおり
    await put(B, [toPoint("浦安")]);
    await L.evaluate(() => dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
    await rowsOf(L, 1, "読めるようになった");
    // 合言葉の口も同じ
    await put(B, "読めない控え"); const before = deposited;
    await L.locator("#crossDev").click();
    await L.waitForFunction(() => !document.getElementById("code").hidden || !document.querySelector("#listItems li"));
    await L.evaluate(() => document.getElementById("byCode").click()); await L.waitForTimeout(300);
    must(deposited === before && !(await listView(L)).sheet, "読めないのに、合言葉を預けた");
    await put(B, []);
    await L.evaluate(() => dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
    must((await listView(L)).emptyText === "まだ 1 件も保存していません", `0 件の字に戻らない: ${(await listView(L)).emptyText}`);
    return "リンクも合言葉も渡さず、読めないと言う";
  }],
  ["一覧が 0 件から増えた・0 件になったとき、渡す口も合う", async ({ open, map, click }) => {
    const L = await open("/saved"), B = await map("豊洲");
    const zero = await listView(L);
    must(zero.empty && !zero.entry && !zero.note && zero.itemCount === "", `0 件の画面が違う: ${JSON.stringify(zero)}`);
    await click(B); await rowsOf(L, 1, "0 件から増えた");
    const one = await listView(L);
    must(!one.empty && one.entry && one.note && one.itemCount === "1 件", `1 件の画面が違う: ${JSON.stringify(one)}`);
    must(await payloadCount(L, await issueHandoffCode(L)) === 1, "増えたあとに渡せない");
    await L.locator("#codeClose").focus();
    await click(B); await rowsOf(L, 0, "0 件になった");
    const backState = await listView(L);
    must(backState.empty && !backState.entry && !backState.note && !backState.sheet && backState.itemCount === "", `0 件に戻した画面が違う: ${JSON.stringify(backState)}`);
    must(await L.evaluate(() => document.activeElement.id) === "phoneBack", `フォーカスが行き先を失った: ${await L.evaluate(() => document.activeElement.tagName)}`);
    // 合言葉を待つあいだに 0 件になったら、板を出さない
    await click(B); await rowsOf(L, 1, "もう一度増えた");
    let letGo; const pending = new Promise((f) => { letGo = f; });
    let received; const cameToDeposit = new Promise((f) => { received = f; });
    await L.route("**/api/handoff", async (q) => { received(); await pending; await q.fallback(); });
    await L.locator("#crossDev").click(); await L.locator("#byCode").click(); await cameToDeposit;
    await click(B); await rowsOf(L, 0, "待つあいだに 0 件になった");
    letGo(); await L.waitForFunction(() => document.getElementById("byCodeText").textContent === "合言葉で共有");
    must(!(await listView(L)).sheet, "渡すものが無いのに、合言葉の板が出た");
    return "0 → 1 → 0 件・板も口もフォーカスも合う";
  }, { cached: "[]" }],
  ["一覧が変わっても、見ている位置とフォーカスが飛ばない", async ({ open }) => {
    const L = await open("/saved"), B = await open("/about");
    await rowsOf(L, 30, "開いた");
    await L.locator("#listItems a").nth(15).focus();
    await L.evaluate(() => window.scrollTo(0, 700));
    const inspect = () => L.evaluate(() => ({ y: Math.round(document.activeElement.getBoundingClientRect().top), name: document.activeElement.querySelector(".list__name")?.textContent }));
    const before = await inspect();
    const now = [...many(4, 100), ...many(30)].filter((x) => x.name !== "場所 2" && x.name !== "場所 20");
    await put(B, now); await rowsOf(L, 32, "上に 4 件足し、2 件外した");
    // 1 コマ描いてから見る（ブラウザの自動の調整も済んだあと）
    await L.evaluate(() => new Promise((f) => requestAnimationFrame(() => requestAnimationFrame(f))));
    const after = await inspect();
    must(after.name === before.name && Math.abs(after.y - before.y) <= 1, `見ていた行が動いた: ${JSON.stringify(before)} → ${JSON.stringify(after)}`);
    must((await listView(L)).name.join() === now.map((x) => x.name).join(), "並びが控えと違う");
    await put(B, now.filter((x) => x.name !== before.name)); await rowsOf(L, 31, "見ていた行を外した");
    must((await inspect()).name === "場所 16", `外した行の次へ移っていない: ${(await inspect()).name}`);
    return `${before.name} が ${before.y}px のまま・外すと次の行へ`;
  }, { cached: JSON.stringify(many(30)) }],
  ["一覧が「戻る」でそのまま返ってきたら、いまの控えに合う", async ({ open }) => {
    const L = await open("/saved", { stopNotice: true }), B = await open("/about");
    await put(B, many(2));
    must((await listView(L)).rows.length === 1, "知らせを止めたのに、一覧が変わった（この検査が何も見ていない）");
    await L.evaluate(() => dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
    await rowsOf(L, 2, "「戻る」で返ってきた");
    must(L.isCounted.length === 1, `計測が ${L.isCounted.length} 本（1 本のはず）`);
    return "1 → 2 行・計測は 1 本";
  }],
]) CASES.push({
  name: `${name}（2 つのタブ・一覧）`, path: "/about", origin: NEXT_BASE, viewport: SP,
  check: (page) => viewInTab(page, inspect, opts),
});
CASES.push({
  name: `壊れた控えに、どの画面も書かず、「無い」と言わない（途中で切れた字）`, path: "/about", origin: NEXT_BASE, viewport: SP,
  check: (page) => viewInTab(page, async ({ open, map, raw }) => {
    const text = "この端末に保存した場所を、読めませんでした";
    const asIs = async (t, caseName) => must(await raw(t) === broken, `${caseName}が、壊れた控えを書き換えた: ${await raw(t)}`);
    const A = await map("豊洲");
    await A.locator("#save").click(); await waitForWrite(A); await shouldSay(A, { text }, "地図"); await asIs(A, "地図");
    let deposited = 0;
    const L = await open("/saved"); L.on("request", (q) => { if (/\/api\/handoff/.test(q.url())) deposited++; });
    const inspect = () => L.evaluate(() => ({ text: document.querySelector(".list__emptyH").textContent,
      suffix: document.querySelector(".list__emptyP").checkVisibility(), itemCount: document.getElementById("listN").textContent,
      provideButton: document.getElementById("crossDev").checkVisibility() || document.getElementById("code").checkVisibility() }));
    const l = await inspect();
    must(l.text === text && !l.suffix && l.itemCount === "" && !l.provideButton, `一覧の言い方が違う: ${JSON.stringify(l)}`);
    // 隠れている口も、直に押して、預けも書きもしないこと
    await L.evaluate(() => { for (const id of ["crossDev", "byCode", "handOut", "handCopy"]) document.getElementById(id).click(); });
    await L.waitForTimeout(300);
    must(!deposited && !(await inspect()).provideButton, "読めないのに、渡す口が動いた"); await asIs(L, "一覧");
    const payload = "1" + Buffer.from(JSON.stringify([[35.64, 139.79, "東雲", "低地", 1]])).toString("base64url");
    const T = await open("/take#" + payload);
    await T.locator("#recvGot").waitFor({ state: "visible" });
    must(await T.locator("#recvGot .card__title").textContent() === "この端末に保存できませんでした"
      && await T.locator("#recvGot .card__text").textContent() === text, `受け取り口の理由が違う: ${await T.locator("#recvGot .card__text").textContent()}`);
    await asIs(T, "受け取り口");
    const D = await open(`/deep?${TOYOSU}`); await waitAnswer(D); await asIs(D, "読み物");
    return "地図・一覧・受け取り口・読み物の 4 つとも、元の字のまま";
  }, { cached: broken }),
});
CASES.push({
  name: "一部だけ読めない控えは、読めない行を残したまま、足して外せる", path: "/about", origin: NEXT_BASE, viewport: SP,
  check: (page) => viewInTab(page, async ({ open, map, click, load: read }) => {
    const row = { name: "座標の無い場所" };
    const A = await map("豊洲");
    const remaining = async (count, caseName) => {
      const now = await read(A);
      must(now.length === count && now.filter((r) => JSON.stringify(r) === JSON.stringify(row)).length === 1, `${caseName}: ${JSON.stringify(now)}`);
    };
    await click(A); await remaining(3, "足した"); await click(A); await remaining(2, "外した");
    const L = await open("/saved");
    must(await L.locator("#listItems li").count() === 1 && await L.locator("#listN").textContent() === "1 件", "戻れない行を並べたか、数えた");
    return "一覧は 1 件・端末には 2 行";
  }, { cached: JSON.stringify([toPoint("浦安"), { name: "座標の無い場所" }]) }),
});
// 読める行が 0 件になっても、書くのを止めない。止めると、最後の 1 件を外したあと、戻すことも足すこともできない。
//   受け取るときと、読める行が無いまま足すときは test/unit/saved.test.mjs が見る。
const unreadableRows = { name: "座標の無い場所" };
CASES.push({
  name: "一部の行だけ読めない控えで、外す → 元に戻す → 別の場所を保存（読めない行は残る）", path: "/about", origin: NEXT_BASE, viewport: SP,
  check: (page) => viewInTab(page, async ({ open, map, click, waitForMark, raw }) => {
    const A = await map("豊洲"), O = await map("豊洲"), before = await raw(A);
    await click(A); await shouldSay(A, removedText, "外した");
    must(await raw(A) === JSON.stringify([unreadableRows]), `外したあとの控えが違う: ${await raw(A)}`);
    await waitForMark(O, false, "ほかのタブで外した");
    // 読める場所が 0 件のあいだ、一覧は「無い」と言わない
    const L = await open("/saved");
    must(await L.locator(".list__emptyH").textContent() === "この端末に保存した場所を、読めませんでした" && !await L.locator("#crossDev").isVisible(), "読めない行だけのときの、一覧の言い方が違う");
    await A.locator("#did button").click(); await waitForWrite(A); await shouldSay(A, { text: "", mark: doneText.mark }, "戻した");
    must(await raw(A) === before, `戻した控えが、外す前と違う: ${await raw(A)}`);
    const B = await map("春日部"); await click(B); await shouldSay(B, doneText, "別の場所を保存した");
    return pointOrder(await raw(B), ["春日部", "豊洲"]);
  }, { cached: JSON.stringify([toPoint("豊洲", { at: 2, meiji: "水面" }), unreadableRows]) }),
});
function pointOrder(text, needed) {
  const row = JSON.parse(text), lastItem = row.pop();
  const present = row.map((r) => Object.keys(pointNames).find((n) => Math.hypot(r.lat - pointNames[n][0], r.lon - pointNames[n][1]) < 0.0004));
  must(present.join() === needed.join() && JSON.stringify(lastItem) === JSON.stringify(unreadableRows), `控えが違う: ${text}`);
  return `${present.join("・")} と、読めない 1 行`;
}

// 作り物の控えで見る 2 件。ほかのタブは開かず、控えの側から「順番が来ない」「ほかのタブが変えた」を起こす。
//   タブどうしの本物の順番と、2 秒で諦めることは、ここでは見ない
const HIGH_LAND = { landform: LANDFORM.terrace, coarseLandform: "absent", artificialLandform: "absent", landCover: "absent", photos: "absent", elevation: 3 };
const readSaving = (page) => page.evaluate(() => ({ isMarked: document.getElementById("save").getAttribute("aria-pressed") === "true", said: document.getElementById("did").textContent }));
const namesOf = async (replies) => (await replies.readSavedPlaces()).map(({ name }) => name).sort().join("・");
const withFakeSaved = (name, check) => CASES.push(withFakeLand({ places: createPlace("豊洲", "35.6553,139.7967", HIGH_LAND), savedPlaces: [toPoint("浦安")], townName: "届いた町名" }, {
  name: `${name}（作り物の控え）`, path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport: SP,
  check: async (page, _requests, replies) => { await waitAnswer(page); await replies.waitForEnd(); return check(page, replies); } }));

withFakeSaved("順番が来るまで「保存しました」と言わず、来なければ「保存できませんでした」と言い、もう一度押せば保存できる", async (page, replies) => {
  const turn = replies.hold("savedPlaces"), save = page.locator("#save");
  replies.failOnce("savedPlaces", "noTurn");
  await save.click(); await replies.waitForEnd({ isHeldFine: true });
  const early = await readSaving(page);
  must(!early.said && !early.isMarked, `書く前に、書けたと言っている: ${JSON.stringify(early)}`);
  turn.release(); await replies.waitForEnd();
  const refused = await readSaving(page);
  must(refused.said === "この端末に保存できませんでした" && !refused.isMarked, `書けなかったのに: ${JSON.stringify(refused)}`);
  must(await namesOf(replies) === "浦安", `書けなかったのに、控えが変わった: ${await namesOf(replies)}`);
  await save.click(); await replies.waitForEnd();
  const saved = await readSaving(page);
  must(saved.said.startsWith("この端末に保存しました") && saved.isMarked, `もう一度押しても、保存できない: ${JSON.stringify(saved)}`);
  must(await namesOf(replies) === "届いた町名・浦安", `もう一度押した: ${await namesOf(replies)}`);
  return "書けなかったと言い、もう一度押すと 2 件";
});

withFakeSaved("町名が届くのを待つあいだに、ほかのタブで変わっても巻き戻さず、知らせが届けば印も合う", async (page, replies) => {
  const isTownName = (url) => url.pathname.endsWith("/LonLatToAddress");
  // 保存を押し、町名を聞かれた所で、ほかのタブが変える。知らせは、まだ届かない（届けば手持ちも新しくなるので、書き方の誤りが隠れる）
  const changeWhileAsking = async (change) => {
    let asked, letGo; const isAsked = new Promise((done) => { asked = done; }), isFree = new Promise((done) => { letGo = done; });
    await page.route(isTownName, async (route) => { asked(); await isFree; await route.fallback(); });
    await page.locator("#save").click(); await isAsked;
    await waitUntil(() => readSaving(page), ({ isMarked }) => isMarked, { label: "保存した印" });
    await replies.changeFromOtherTab(change, { isTold: false });
    letGo(); await replies.waitForEnd(); await page.unroute(isTownName);
  };
  await changeWhileAsking((list) => [...list, toPoint("春日部")]);
  must(await namesOf(replies) === "届いた町名・春日部・浦安", `待つあいだに、ほかのタブで足した: ${await namesOf(replies)}`);
  await page.reload({ waitUntil: "domcontentloaded" }); await waitAnswer(page); await replies.waitForEnd();
  await changeWhileAsking((list) => list.filter(({ name }) => name === "浦安"));
  must(await namesOf(replies) === "浦安", `待つあいだに、ほかのタブで外した: ${await namesOf(replies)}`);
  // 知らせが届けば、印も合う。外れた印にしてから、付くほうも見る
  for (const [what, change, isMarked] of [["外した", (list) => list, false], ["保存した", (list) => [...list, toPoint("豊洲")], true]]) {
    await replies.changeFromOtherTab(change);
    must((await readSaving(page)).isMarked === isMarked, `ほかのタブで${what}知らせが届いても、印が合わない`);
  }
  return "足されたものは残り、外されたものは戻らず、印も合う";
});
