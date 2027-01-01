// 2 つのタブで同じ控えを使う検査。片方の保存・外し・受け取りが、もう片方で食い違わないことを見る。
import { NEXT_BASE, must } from "../lib.mjs";
import { TOYOSU, SP, waitAnswer, shouldSay } from "../lib-page.mjs";
import { SAVED_KEY, toPoint, waitForWrite, holdTurn, viewInTab, handoffEndpoint, deposit, listView, put, many, broken } from "../lib-saved.mjs";
import { LANDFORM, createPlace } from "../fake/land.mjs";
import { isTownNameUrl, withFakeLand } from "../fake/open.mjs";
import { waitUntil } from "../wait-until.mjs";

export const CASES = [];

for (const [name, inspect] of [
  ["ほかのタブで保存した・外したら、地図の印も合う", async ({ map, click, waitForMark, sameItem }) => {
    const A = await map("豊洲"), B = await map("豊洲");
    await click(B); await waitForMark(A, true, "ほかのタブで保存した");
    await click(A); await waitForMark(B, false, "ほかのタブで外した");
    await sameItem(A, ["浦安"], "片方で足して、もう片方で外した");
    return "保存・外すの 2 通りとも合う";
  }],
  ["2 つのタブから同時に 300 件ずつ足しても、1 件も消えない", async ({ open }) => {
    const tabs = [await open("/take"), await open("/take")];
    const failed = await Promise.all(tabs.map((t, side) => t.evaluate(async (side) => {
      let count = 0;
      for (let i = 0; i < 300; i++) if (!(await KonjakuSaved.change(localStorage, (list) => KonjakuSaved.add(list, { lat: 30 + i / 100, lon: 130 + side, at: i }))).ok) count++;
      return count;
    }, side)));
    must(!failed.some(Boolean), `書けなかったと返したもの ${failed.join("・")}`);   // 0 でも、消えていない証拠にはならない。相手の分を上書きしても、書けたと返る
    // ほかのタブの書きは、遅れて届くことがある。両方のタブで、全部が読めるまで待つ。消えた物が在れば、そろわないので落ちる
    const readMissing = (t) => t.evaluate(() => {
      const { list } = KonjakuSaved.load(localStorage), missing = list.some(({ name }) => name === "浦安") ? [] : ["初めの 1 件"];
      for (const side of [0, 1]) for (let i = 0; i < 300; i++) if (!list.some(({ lon, at }) => lon === 130 + side && at === i)) missing.push(`${side + 1} つめのタブの ${i + 1} 番`);
      return missing.length ? `${missing.slice(0, 5).join("、")}${missing.length > 5 ? ` ほか ${missing.length - 5} 件` : ""} が無い` : `${list.length} 件`;
    });
    await waitUntil(async () => [`1 つめのタブでは、${await readMissing(tabs[0])}`, `2 つめのタブでは、${await readMissing(tabs[1])}`],
      (seen) => seen.every((text) => text.endsWith("では、601 件")), { label: "両方のタブで、初めの 1 件と、足した 600 件がそろう" });
    return "両方のタブで 601 件";
  }],
  ["保存を押してすぐ、ほかの画面へ移っても・閉じても残る（ほかのタブが順番を持ったまま）", async ({ open, map, sameItem }) => {
    const holder = await open("/about");
    for (const [how, leave] of [["移る", () => { document.getElementById("save").click(); location.href = "/about"; }], ["閉じる", null]]) {
      const A = await map("豊洲");
      await holdTurn(holder);
      if (leave) { await A.evaluate(leave); await A.waitForURL(/\/about/); }
      else { await A.evaluate(() => document.getElementById("save").click()); await A.close({ runBeforeUnload: true }); while (!A.isClosed()) await new Promise((f) => setTimeout(f, 20)); }
      await sameItem(holder, ["浦安", "豊洲"], how);
      await holder.evaluate(() => window.releaseTurn());
      await holder.evaluate((k) => KonjakuSaved.change(localStorage, (list) => list.filter((r) => r.name === "浦安")), SAVED_KEY);
      if (leave) await A.close();
    }
    return "2 通りとも残る";
  }],
]) CASES.push({
  name: `${name}（2 つのタブ）`, path: "/about", origin: NEXT_BASE, viewport: SP,
  check: (page) => viewInTab(page, inspect),
});
CASES.push({
  name: `壊れた控えに、どの画面も書かず、「無い」と言わない（途中で切れた字）`, path: "/about", origin: NEXT_BASE, viewport: SP,
  check: (page) => viewInTab(page, async ({ open, map, raw }) => {
    const text = "この端末に保存した場所を、読めませんでした";
    const asIs = async (t, caseName) => must(await raw(t) === broken, `${caseName}が、壊れた控えを書き換えた: ${await raw(t)}`);
    const A = await map("豊洲");
    await A.locator("#save").click(); await waitForWrite(A); await shouldSay(A, { text }, "地図"); await asIs(A, "地図");
    let deposited = 0;
    const L = await open("/saved", { canWaitEnd: true }); L.on("request", (q) => { if (/\/api\/handoff/.test(q.url())) deposited++; });
    const inspect = () => L.evaluate(() => ({ text: document.querySelector(".list__emptyH").textContent,
      suffix: document.querySelector(".list__emptyP").checkVisibility(), itemCount: document.getElementById("listN").textContent,
      provideButton: document.getElementById("crossDev").checkVisibility() || document.getElementById("code").checkVisibility() }));
    const l = await inspect();
    must(l.text === text && !l.suffix && l.itemCount === "" && !l.provideButton, `一覧の言い方が違う: ${JSON.stringify(l)}`);
    // 隠れている口も、直に押して、預けも書きもしないこと
    await L.evaluate(() => { for (const id of ["crossDev", "byCode", "handOut", "handCopy"]) document.getElementById(id).click(); });
    await L.waitForEnd();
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
// ここから下は、作り物の控えで見る。ほかのタブは開かず、控えの側から「順番が来ない」「ほかのタブが変えた」を起こす。
//   タブどうしの本物の順番と、2 秒で諦めることは、ここでは見ない
const HIGH_LAND = { landform: LANDFORM.terrace, coarseLandform: "absent", artificialLandform: "absent", landCover: "absent", photos: "absent", elevation: 3 }, HIGH_PLACE = createPlace("豊洲", "35.6553,139.7967", HIGH_LAND);
const readSaving = (page) => page.evaluate(() => ({ isMarked: document.getElementById("save").getAttribute("aria-pressed") === "true", said: document.getElementById("did").textContent }));
const namesOf = async (replies) => (await replies.readSavedPlaces()).map(({ name }) => name).sort().join("・");
// 返事を止める。聞きに来なければ、待ち続けずに落とす
const holdReply = async (page, pattern) => {
  let count = 0, letGo; const isFree = new Promise((done) => { letGo = done; });
  const answer = async (route) => { count++; await isFree; await route.fallback(); };
  await page.route(pattern, answer);
  return { waitAsked: () => waitUntil(() => count, (asked) => asked > 0, { label: "止めた返事を、画面が聞きに来ること" }), release: () => letGo(), remove: () => page.unroute(pattern, answer) };
};
const withFakeSaved = (name, check) => CASES.push(withFakeLand({ places: HIGH_PLACE, savedPlaces: [toPoint("浦安")], townName: "届いた町名" }, {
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
  // 保存を押し、町名を聞かれた所で、ほかのタブが変える。知らせは、まだ届かない（届けば手持ちも新しくなるので、書き方の誤りが隠れる）
  const changeWhileAsking = async (change) => {
    const townName = await holdReply(page, isTownNameUrl);
    await page.locator("#save").click(); await townName.waitAsked();
    await waitUntil(() => readSaving(page), ({ isMarked }) => isMarked, { label: "保存した印" });
    await replies.changeFromOtherTab(change, { isTold: false });
    townName.release(); await replies.waitForEnd(); await townName.remove();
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

// しまわれていた画面が「戻る」でそのまま返ってきた形。しまわれていた間の知らせは、届かない
const returnByBack = async (page, replies) => { await page.evaluate(() => dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }))); await replies.waitForEnd(); };
withFakeSaved("「戻る」で返ってきた地図の印が、しまわれていたあいだの変わりに合う", async (page, replies) => {
  await replies.changeFromOtherTab((list) => [...list, toPoint("豊洲")], { isTold: false });
  must(!(await readSaving(page)).isMarked, "知らせを止めたのに、印が変わった（この検査が何も見ていない）");
  await returnByBack(page, replies);
  must((await readSaving(page)).isMarked, "「戻る」で返ってきても、印が古いまま");
  return "「保存ずみ」に替わる";
});

withFakeSaved("覚えている町名を、聞かずに書き足すときも、ほかのタブの変わりを巻き戻さない", async (page, replies) => {
  let askedCount = 0; const save = page.locator("#save");
  page.on("request", (request) => { if (isTownNameUrl(request.url())) askedCount++; });
  await save.click(); await replies.waitForEnd();
  must(askedCount === 1 && await namesOf(replies) === "届いた町名・浦安", `はじめの保存: 町名を ${askedCount} 回聞いた・${await namesOf(replies)}`);
  // 外してから、保存し直す。書く順は、保存、ほかのタブの変わり、町名
  const saveAgain = async (change) => {
    await save.click(); await replies.waitForEnd();
    const saving = replies.hold("savedPlaces");
    await save.click(); await replies.waitForEnd({ isHeldFine: true });
    saving.release(); const naming = replies.hold("savedPlaces");
    await waitUntil(() => readSaving(page), ({ isMarked }) => isMarked, { label: "保存し直した印" }); await replies.waitForEnd({ isHeldFine: true });
    must((await replies.readSavedPlaces()).some(({ name }) => name === null), "町名が、止める前に書かれた（この検査が何も見ていない）");
    await replies.changeFromOtherTab(change, { isTold: false });
    naming.release(); await replies.waitForEnd();
  };
  await saveAgain((list) => [...list, toPoint("春日部")]);
  must(await namesOf(replies) === "届いた町名・春日部・浦安", `保存し直すあいだに、ほかのタブで足した: ${await namesOf(replies)}`);
  await saveAgain((list) => list.filter(({ name }) => name !== null));
  must(await namesOf(replies) === "春日部・浦安", `保存し直すあいだに、ほかのタブで外した: ${await namesOf(replies)}`);
  must(askedCount === 1, `町名を ${askedCount - 1} 回聞き直した（覚えている形を見ていない）`);
  return "聞かずに町名が入り、足されたものは残り、外されたものは戻らない";
});

// ---- 受け取り画面 ----
//   受け取ると一覧へ移り、作り物の中身も消える。移る先の返事を「中身なし」にして、受け取り画面に留めて読む
const withFakeTake = (name, check) => CASES.push(withFakeLand({ places: HIGH_PLACE, savedPlaces: [toPoint("浦安")] }, {
  name: `${name}（作り物の控え・受け取り）`, path: "/take", origin: NEXT_BASE, viewport: SP,
  setup: async (page) => { page.leftFor = []; await handoffEndpoint(page); await page.route("**/saved?*", (route) => { page.leftFor.push(new URL(route.request().url()).search); return route.fulfill({ status: 204 }); }); },
  check: async (page, _requests, replies) => {
    await replies.waitForEnd();
    await page.locator("#recvIn").fill(await deposit(page, [toPoint("春日部")]));
    return check(page, replies); } }));

withFakeTake("受け取りの返事を待つあいだに、ほかのタブで保存しても消えない", async (page, replies) => {
  const reply = await holdReply(page, "**/api/handoff/*");
  await page.locator("#recvGo").click(); await reply.waitAsked();
  await replies.changeFromOtherTab((list) => [toPoint("豊洲"), ...list], { isTold: false });
  reply.release(); await waitUntil(() => page.leftFor.join(), (to) => to === "?added=1&same=0", { label: "一覧へ渡す件数" });
  must(await namesOf(replies) === "春日部・浦安・豊洲", `待つあいだに保存した: ${await namesOf(replies)}`);
  return "1 件に両方から足して 3 件";
});

withFakeTake("順番が来るまで一覧へ進まず、来なければ「保存できませんでした」と言い、書かない", async (page, replies) => {
  const turn = replies.hold("savedPlaces"), title = page.locator("#recvGot .card__title");
  replies.failOnce("savedPlaces", "noTurn");
  await page.locator("#recvGo").click(); await replies.waitForEnd({ isHeldFine: true });
  must(!await title.isVisible() && !page.leftFor.length, `書く前に、終わったことにした: ${page.leftFor.join()}`);
  turn.release(); await replies.waitForEnd();
  must(await title.isVisible() && await title.textContent() === "この端末に保存できませんでした", "保存できなかったと言っていない");
  must(!page.leftFor.length, `書けていないのに、一覧へ進んだ: ${page.leftFor.join()}`);
  must(await namesOf(replies) === "浦安", `書けなかったのに、控えが変わった: ${await namesOf(replies)}`);
  return "受け取り画面に留まり、控えは 1 件のまま";
});

// ---- 保存一覧 ----
// 合言葉かリンクの荷物に入っている件数。受け取る側と同じ道で開く
const countPayload = (page, payload) => page.evaluate(async (text) => {
  const decompress = (bytes) => new Response(new Blob([KonjakuSaved.b642bytes(bytes)]).stream().pipeThrough(new DecompressionStream("gzip"))).text();
  return (await KonjakuSaved.fromText(text, decompress)).length;
}, payload);
const countHandoff = async (page, code) => countPayload(page, await page.evaluate(async (code) => (await (await fetch(`/api/handoff/${code}`)).json()).payload, code));
const issueCode = async (page, replies) => {
  if (!(await listView(page)).sheet) await page.locator("#crossDev").click();
  await page.locator("#byCode").click(); await replies.waitForEnd();
  const { handoffCode } = await listView(page);
  must(handoffCode.length === 8, `合言葉が出ない: 「${handoffCode}」`);
  return handoffCode;
};
const rememberShare = (page) => page.evaluate(() => { window.provided = []; navigator.share = async (data) => { window.provided.push(data.url); }; });
const countRows = async (page, count, caseName) => { const { rows } = await listView(page); must(rows.length === count, `${caseName}: 一覧が ${rows.length} 行（${count} 行のはず）`); };
// ほかのタブが変えて、画面が合わせ終わるまで
const changeElsewhere = async (replies, change, options) => { await replies.changeFromOtherTab(change, options); await replies.waitForEnd(); };
// savedPlaces を書かなければ、本物の控え。同じタブで置き場を書き替えても、知らせは来ない
const withFakeList = (name, savedPlaces, check) => CASES.push(withFakeLand({ places: HIGH_PLACE, ...(savedPlaces && { savedPlaces }) }, {
  name: `${name}（${savedPlaces ? "作り物の控え・" : ""}一覧）`, path: "/saved", origin: NEXT_BASE, viewport: SP,
  setup: async (page) => {
    page.tracked = []; page.depositCount = 0; await handoffEndpoint(page);
    page.on("request", (request) => { const { pathname } = new URL(request.url());
      if (pathname === "/api/events") page.tracked.push(JSON.parse(request.postData()).event_type);
      if (pathname === "/api/handoff") page.depositCount++; }); },
  check: async (page, _requests, replies) => { await replies.waitForEnd(); return check(page, replies); } }));

withFakeList("開いたままの一覧に、ほかのタブで保存した・外した場所が合う", [toPoint("浦安")], async (page, replies) => {
  await countRows(page, 1, "開いた");
  await page.locator("#listItems a").focus();
  await page.evaluate(() => { window.originalRow = document.activeElement; });
  await changeElsewhere(replies, (list) => [toPoint("豊洲", { name: null }), ...list]); await countRows(page, 2, "ほかのタブで保存した");
  await changeElsewhere(replies, (list) => list.map((rec) => ({ ...rec, name: rec.name ?? "届いた町名" })));
  const increased = await listView(page);
  must(increased.name.join() === "届いた町名,浦安" && increased.itemCount === "2 件", `名か件数が合わない: ${JSON.stringify(increased)}`);
  must(await page.evaluate(() => window.originalRow.isConnected && document.activeElement === window.originalRow), "変わっていない行を作り直した（フォーカスが飛ぶ）");
  // 合言葉を出したあとに増えたら、古い合言葉は消し、わけを言う。勝手には送らない
  const word = await issueCode(page, replies), note = () => page.locator("#codeNote").textContent();
  await changeElsewhere(replies, (list) => [toPoint("春日部"), ...list]); await countRows(page, 3, "合言葉を出したあとに保存した");
  const after = await listView(page);
  must(after.sheet && !after.handoffCode && page.depositCount === 1 && await note() === "保存した場所が変わりました。もう一度「合言葉で共有」を押してください。", `出したあとに増えたら: ${JSON.stringify(after)} ${page.depositCount} 回・${await note()}`);
  const next = await issueCode(page, replies);
  must(next !== word && page.depositCount === 2 && await note() === "保存した場所が変わったので、新しい合言葉を出しました。" && await countHandoff(page, next) === 3, `押し直したら: ${next} ${page.depositCount} 回・${await note()}`);
  await changeElsewhere(replies, (list) => list.filter(({ name }) => name === "浦安")); await countRows(page, 1, "ほかのタブで外した");
  must(page.tracked.join() === "page_load", `計測: ${page.tracked.join()}（page_load 1 本のはず）`);
  return "1 → 2 → 3 → 1 行・フォーカスはそのまま・計測は 1 本";
});

withFakeList("知らせが届いていなくても、渡す荷物はいまの控え", [toPoint("浦安")], async (page, replies) => {
  await changeElsewhere(replies, () => many(3), { isTold: false }); await countRows(page, 1, "知らせを止めた（この検査が何も見ていない）");
  const count = await countHandoff(page, await issueCode(page, replies));
  must(count === 3, `合言葉の荷物が ${count} 件（3 件のはず）`); await countRows(page, 3, "合言葉を出した");
  await rememberShare(page); await page.locator("#codeBack").click();
  await changeElsewhere(replies, () => many(4), { isTold: false });
  await page.locator("#handOut").click(); await replies.waitForEnd();
  const [url] = await page.evaluate(() => window.provided), linked = await countPayload(page, new URL(url).hash.slice(1));
  must(linked === 4, `リンクの荷物が ${linked} 件（4 件のはず）`);
  return "合言葉 3 件・リンク 4 件";
});

// 読めない控えは、作り物では書けない。本物の控えで見る
withFakeList("控えが読めなくなったら、空も古い一覧も渡さない", null, async (page, replies) => {
  const raw = () => page.evaluate((key) => localStorage.getItem(key), SAVED_KEY), rewrite = async (given) => { await put(page, given); await returnByBack(page, replies); };
  await rewrite([toPoint("浦安")]); await countRows(page, 1, "「戻る」で読み直した"); await issueCode(page, replies); await page.locator("#codeBack").click(); await rememberShare(page);
  await put(page, "読めない控え"); await page.locator("#handOut").click(); await replies.waitForEnd();
  const unread = await listView(page);
  must(!(await page.evaluate(() => window.provided.length)), "読めないのに、リンクを渡した");
  must(unread.emptyText === "この端末に保存した場所を、読めませんでした" && unread.empty && !unread.entry && !unread.sheet, `読めないことを言っていない: ${JSON.stringify(unread)}`);
  must(await raw() === "読めない控え", "一覧の画面が控えを書き換えた");
  // 読めるようになったら戻る。合言葉の口も同じ
  await rewrite([toPoint("浦安")]); await countRows(page, 1, "読めるようになった");
  const before = page.depositCount;
  await put(page, "読めない控え"); await page.locator("#crossDev").click(); await replies.waitForEnd();
  await page.evaluate(() => document.getElementById("byCode").click()); await replies.waitForEnd();
  must(page.depositCount === before && !(await listView(page)).sheet, "読めないのに、合言葉を預けた");
  await rewrite([]); const none = await listView(page);
  must(none.emptyText === "まだ 1 件も保存していません", `0 件の字に戻らない: ${none.emptyText}`);
  return "リンクも合言葉も渡さず、読めないと言う";
});

withFakeList("0 件から増えた・0 件になったとき、渡す口も合う", [], async (page, replies) => {
  const change = async (...places) => { await changeElsewhere(replies, () => places); return listView(page); };
  const zero = await listView(page);
  must(zero.empty && !zero.entry && !zero.note && zero.itemCount === "", `0 件の画面が違う: ${JSON.stringify(zero)}`);
  const one = await change(toPoint("豊洲"));
  must(one.rows.length === 1 && !one.empty && one.entry && one.note && one.itemCount === "1 件", `1 件の画面が違う: ${JSON.stringify(one)}`);
  must(await countHandoff(page, await issueCode(page, replies)) === 1, "増えたあとに渡せない");
  await page.locator("#codeClose").focus();
  await change(); const back = await listView(page);
  must(!back.rows.length && back.empty && !back.entry && !back.note && !back.sheet && back.itemCount === "", `0 件に戻した画面が違う: ${JSON.stringify(back)}`);
  must(await page.evaluate(() => document.activeElement.id) === "phoneBack", `フォーカスが行き先を失った: ${await page.evaluate(() => document.activeElement.tagName)}`);
  // 合言葉を待つあいだに 0 件になったら、板を出さない
  await change(toPoint("春日部"));   // 前と同じ場所だと、前の合言葉がまだ使えるので、預けに行かない
  const reply = await holdReply(page, "**/api/handoff");
  await page.locator("#crossDev").click(); await page.locator("#byCode").click(); await reply.waitAsked();
  await replies.changeFromOtherTab(() => []); reply.release(); await replies.waitForEnd();
  must(await page.locator("#byCodeText").textContent() === "合言葉で共有", "合言葉を待つ字が残った");
  must(!(await listView(page)).sheet, "渡すものが無いのに、合言葉の板が出た");
  return "0 → 1 → 0 件・板も口もフォーカスも合う";
});

withFakeList("一覧が変わっても、見ている位置とフォーカスが飛ばない", many(30), async (page, replies) => {
  await countRows(page, 30, "開いた");
  await page.locator("#listItems a").nth(15).focus(); await page.evaluate(() => window.scrollTo(0, 700)); await replies.waitForEnd();
  const look = () => page.evaluate(() => ({ y: Math.round(document.activeElement.getBoundingClientRect().top), name: document.activeElement.querySelector(".list__name")?.textContent }));
  const before = await look(), now = [...many(4, 100), ...many(30)].filter(({ name }) => name !== "場所 2" && name !== "場所 20");
  await changeElsewhere(replies, () => now); await countRows(page, 32, "上に 4 件足し、2 件外した");
  const after = await look();
  must(after.name === before.name && Math.abs(after.y - before.y) <= 1, `見ていた行が動いた: ${JSON.stringify(before)} → ${JSON.stringify(after)}`);
  must((await listView(page)).name.join() === now.map(({ name }) => name).join(), "並びが控えと違う");
  await changeElsewhere(replies, (list) => list.filter(({ name }) => name !== before.name)); await countRows(page, 31, "見ていた行を外した");
  must((await look()).name === "場所 16", `外した行の次へ移っていない: ${(await look()).name}`);
  return `${before.name} が ${before.y}px のまま・外すと次の行へ`;
});

withFakeList("「戻る」でそのまま返ってきたら、いまの控えに合う", [toPoint("浦安")], async (page, replies) => {
  await changeElsewhere(replies, () => many(2), { isTold: false }); await countRows(page, 1, "知らせを止めた（この検査が何も見ていない）");
  await returnByBack(page, replies); await countRows(page, 2, "「戻る」で返ってきた");
  must(page.tracked.join() === "page_load", `計測: ${page.tracked.join()}（page_load 1 本のはず）`);
  return "1 → 2 行・計測は 1 本";
});
