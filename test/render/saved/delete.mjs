// 実描画 — 保存した場所の一覧（/saved）から、1 件を消す・元に戻す。
//
// 計算（外し方、戻す並び）は、計算の検査が見る。ここは、押した人に見えることと、端末に残る物。
//   外の資料は、すべてここで返す。画面の字は、字の部品の SAVE と突き合わせる。
import { NEXT_BASE, must, passTime, watchTime } from "../lib.mjs";
import { inOrder } from "../lib-saved.mjs";
import { watchDrawn } from "../watch-drawn.mjs";
import { placeA, placeB, placeC, SAVED_KEY, replyOutside, put, inAnotherTab, loaded, inspect } from "./read-wide.mjs";

export const CASES = [];
const PHONE = { width: 390, height: 664 };
const MARKED = 'しるし<i data-mark="1">の</i>町"data-mark="2';
const marked = { ...placeA, name: MARKED, meiji: "河川・湖沼・海面" };
const plain = { ...placeC, name: null, value: null, gloss: "" };   // 名前も区分も無い保存

const read = (page) => page.evaluate((key) => {
  const S = KonjakuAnswer.SAVE, undo = document.querySelector(".list__undo"), at = undo?.getBoundingClientRect(), focused = document.activeElement;
  const isPressable = (e, b) => b.width >= 44 && b.height >= 44 && e.contains(document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2));
  return {
    // 並び。場所の行は名前、消した所は「外した」などの字の名
    rows: [...document.querySelectorAll("#listItems > li")].map((li) => li.querySelector(".list__name")?.textContent
      ?? Object.keys(S).find((k) => S[k] === li.querySelector(".list__undoNote")?.textContent) ?? "？"),
    canUndo: !!undo && undo.textContent === S.restore && isPressable(undo, at),
    failed: [...document.querySelectorAll(".list__miss")].filter((e) => e.checkVisibility() && e.textContent === S.cannotRemove).map((e) => e.closest("li").querySelector(".list__name").textContent),
    count: document.getElementById("listN").textContent, star: document.getElementById("starMark").textContent + document.getElementById("starCount").textContent,
    isEmptyShown: document.getElementById("listEmpty").checkVisibility(),
    focus: focused === undo ? "元に戻す" : focused.matches(".list__a") ? focused.querySelector(".list__name").textContent : focused.tagName,
    stored: localStorage.getItem(key), marks: document.querySelectorAll("[data-mark]").length,
  };
}, SAVED_KEY);
const settle = (page) => page.evaluate(() => navigator.locks.request(KonjakuSaved.KEY, () => {})
  .then(() => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok)))));
// 続けて押した 2 回目は受けないので、押すたびに、画面の時計をその間より先へ進める
const passGap = (page) => page.clock.fastForward(600);
const removeAt = async (page, n) => { await page.locator(".list__remove").nth(n).click(); await settle(page); await passGap(page); };
const pressUndo = async (page) => { await page.locator(".list__undo").click(); await settle(page); await passGap(page); };
const expect = async (page, wanted, when) => {
  const now = await read(page);
  must(now.isEmptyShown === !now.rows.length, `${when}: ${now.rows.length ? "行が在るのに、0 件の案内も出ている" : "行も、0 件の案内も無い"}`);
  for (const [k, v] of Object.entries(wanted)) must(JSON.stringify(now[k]) === JSON.stringify(v), `${when}: ${k} が ${JSON.stringify(now[k])}（${JSON.stringify(v)} のはず）`);
  return now;
};
const breakStore = (page) => page.evaluate(() => { globalThis.originalSet = Storage.prototype.setItem; Storage.prototype.setItem = () => { throw new DOMException("満杯", "QuotaExceededError"); }; });
const mendStore = (page) => page.evaluate(() => { Storage.prototype.setItem = globalThis.originalSet; });

const add = (name, places, check, viewport = PHONE, startWatch = () => {}) => CASES.push({
  name: `保存した場所の削除: ${name}`, path: "/saved", origin: NEXT_BASE, viewport,
  async setup(page) {
    await startWatch(page); await watchTime(page);   // 途中を見る検査は、時計を入れ替える前に見張りを始める
    await replyOutside(page); await put(page, places);
    page.sent = []; await page.route((u) => u.origin === new URL(NEXT_BASE).origin && u.pathname.startsWith("/api/"), (r) => { page.sent.push(r.request().url()); return r.fulfill({ status: 204, body: "" }); });
    page.asked = 0; page.on("dialog", (d) => { page.asked++; return d.accept(); });
  },
  async check(page, reqs) {
    await page.waitForFunction((n) => document.querySelectorAll("#listItems a").length === n, places.length);
    return check(page, reqs);
  },
});

add("押すとすぐ消え、同じ所の「元に戻す」で、並びも名前も日付も元のとおりになる", [marked, placeB, plain], async (page, reqs) => {
  const first = await read(page), opened = reqs.length, sent = page.sent.length;
  const labels = await page.locator(".list__remove").evaluateAll((all) => all.map((e) => ({ label: e.getAttribute("aria-label"), text: e.textContent, isInLink: !!e.closest("a") })));
  must(labels.every((b) => b.text === "削除" && !b.isInLink), `ボタンの形が違う: ${JSON.stringify(labels)}`);
  must(labels[0].label.includes(MARKED) && labels[1].label.includes(placeB.name) && labels[2].label.includes("地図から選んだ場所"), `読み上げに町の名前が無い: ${JSON.stringify(labels)}`);
  must(first.marks === 0, "名前が、要素や属性になっている");
  for (const [n, name] of [placeB.name, "地図から選んだ場所", MARKED].map((x, i) => [[1, 2, 0][i], x])) {
    const rows = [MARKED, placeB.name, "地図から選んだ場所"].map((x) => (x === name ? "removed" : x));
    // キーボードで押す。消したあとは「元に戻す」、戻したあとはその行へ
    await page.locator(".list__a").nth(n).focus(); await page.keyboard.press("Tab"); await page.keyboard.press("Enter"); await settle(page); await passGap(page);
    const now = await expect(page, { rows, canUndo: true, count: "2 件", star: "★2", focus: "元に戻す", isEmptyShown: false, marks: 0 }, `${n + 1} 件目を消した`);
    must(JSON.parse(now.stored).length === 2, "端末の控えから消えていない");
    await page.keyboard.press("Enter"); await settle(page); await passGap(page);
    await expect(page, { ...first, focus: name }, `${n + 1} 件目を戻した`);
  }
  must(page.asked === 0, "確かめの窓が出た");
  must(reqs.length === opened && page.sent.length === sent, `消す・戻すで、どこかへ送った: ${reqs.slice(opened)}`);
  return "3 件とも、控えの字が 1 字も変わらずに戻る";
});

add("次の 1 件を消すか、画面を離れると、前の「元に戻す」は無くなる", [placeA, placeB, placeC], async (page) => {
  await removeAt(page, 0);
  await removeAt(page, 1);   // 残った 乙・丙 の、丙
  await expect(page, { rows: [placeB.name, "removed"], canUndo: true, count: "1 件" }, "続けて消した");
  await pressUndo(page);
  await expect(page, { rows: [placeB.name, placeC.name], canUndo: false, count: "2 件", star: "★2" }, "あとの 1 件だけ戻した");
  await removeAt(page, 0);
  await page.evaluate(() => dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
  await expect(page, { rows: [placeC.name], canUndo: false }, "離れて、戻ってきた");
  return "戻せるのは、最後の 1 件だけ";
});

add("押してもボタンにフォーカスが来ないブラウザで、消したあとは「元に戻す」、戻したあとはその行へ移る", [placeA, placeB, placeC], async (page) => {
  // e.click() は、フォーカスを移さずに押す
  const press = async (selector) => {
    await page.evaluate((s) => { document.activeElement.blur(); document.querySelector(s).click(); }, selector); await settle(page); await passGap(page);
  };
  await press("#listItems > li:nth-child(2) .list__remove");
  await expect(page, { rows: [placeA.name, "removed", placeC.name], focus: "元に戻す" }, "消した");
  await press(".list__undo");
  await expect(page, { rows: [placeA.name, placeB.name, placeC.name], focus: placeB.name }, "戻した");
  return "どちらも、押した所に残る";
});

for (const [label, width, height, scale] of [["390px", 390, 664, 1], ["390px・字 200%", 390, 664, 2], ["1280px", 1280, 800, 1]])
  add(`続けて 2 回押しても 1 回と同じ。間を空けた「元に戻す」は効く（${label}）`, [placeA, placeB, placeC], async (page) => {
    await page.evaluate((n) => { document.documentElement.style.fontSize = `${n * 100}%`; }, scale);
    await page.locator(".list__remove").nth(1).scrollIntoViewIfNeeded();
    await page.clock.pauseAt(await page.evaluate(() => Date.now()) + 1000);
    const url = page.url(), sent = page.sent.length, all = [placeA.name, placeB.name, placeC.name], removed = [placeA.name, "removed", placeC.name];
    const written = () => page.evaluate(() => navigator.locks.request(KonjakuSaved.KEY, () => {}));
    const pressTwice = async (press, gap) => { await press(); await written(); await page.clock.runFor(gap); await press(); await written(); };
    for (const gap of [0, 80, 200, 450]) for (const [selector, rows] of [[".list__row:nth-child(2) .list__remove", removed], [".list__undo", all]]) {
      const box = await page.locator(selector).boundingBox();
      await pressTwice(() => page.mouse.click(box.x + box.width / 2, box.y + box.height / 2), gap);
      await expect(page, { rows }, `間 ${gap} ミリ秒で 2 回`);
      must(page.url() === url && page.sent.length === sent, `2 回目が、ほかの物を押した: ${page.url()}・${page.sent.slice(sent)}`);
      await page.clock.runFor(600);
    }
    await page.locator(".list__remove").nth(1).focus();
    for (const rows of [removed, all]) {
      if (rows === all) await page.locator(".list__undo").focus();
      await pressTwice(() => page.keyboard.press("Enter"), 80);
      await expect(page, { rows }, "Enter を 2 回");
      await page.clock.runFor(600);
    }
    // 押したまま。2 回目からの「押した」が、間を空けて続けて来る
    await page.locator(".list__remove").nth(1).focus();
    await page.keyboard.down("Enter"); await written(); await page.clock.runFor(600);
    await page.keyboard.down("Enter"); await written(); await page.keyboard.up("Enter");
    await expect(page, { rows: removed }, "Enter を押したまま");
    // 消した直後に、別の行へ移って押す。時計を進めなくても、続けて押したのとは見ない
    await page.locator(".list__remove").nth(0).focus(); await page.keyboard.press("Enter"); await written();
    await expect(page, { rows: ["removed", placeC.name], focus: "元に戻す" }, "1 件目を消した");
    await page.keyboard.press("Tab"); await page.keyboard.press("Tab"); await page.keyboard.press("Enter"); await written();
    await expect(page, { rows: ["removed"] }, "すぐ次の行へ移って消した");
    return "0〜450 ミリ秒は 1 回と同じ。600 ミリ秒あとは効く";
  }, { width, height });

add("最後の 1 件を消しても「元に戻す」が見えて押せる。その行が消えたら、0 件の案内が出る", [placeA], async (page) => {
  const first = await read(page);
  await removeAt(page, 0);
  await expect(page, { rows: ["removed"], canUndo: true, count: "", star: "☆0", isEmptyShown: false, stored: "[]", focus: "元に戻す" }, "消した");
  must(!await page.locator("#crossDev").isVisible(), "渡すものが無いのに、共有のボタンが出ている");
  await pressUndo(page);
  await expect(page, { ...first, focus: placeA.name }, "戻した");
  must(await page.locator("#crossDev").isVisible(), "戻したのに、共有のボタンが出ない");
  const none = { rows: [], canUndo: false, isEmptyShown: true, count: "" };
  // ほかのタブで同じ場所が保存され、また外された
  await removeAt(page, 0);
  await inAnotherTab(page, [placeA]); await page.waitForFunction(() => document.querySelectorAll("#listItems a").length === 1);
  await expect(page, { rows: [placeA.name], canUndo: false }, "ほかのタブで保存された");
  await inAnotherTab(page, []); await page.waitForFunction(() => !document.querySelector("#listItems a"));
  await expect(page, none, "ほかのタブで、また外された");
  // 「戻る」で画面がそのまま返ってきた。開き直した
  for (const [when, comeBack] of [["「戻る」で返ってきた", () => page.evaluate(() => dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })))],
    ["開き直した", async () => { await page.reload(); await page.waitForFunction(() => document.getElementById("starCount").textContent); }]]) {
    await inAnotherTab(page, [placeA]); await page.waitForFunction(() => document.querySelectorAll("#listItems a").length === 1);
    await removeAt(page, 0); await expect(page, { rows: ["removed"], canUndo: true }, `${when}、の前`);
    await comeBack(); await expect(page, none, when);
  }
  return "「元に戻す」か、0 件の案内か、どちらか 1 つが必ず出る";
});

add("端末に書けないときは、行を消さずに、外せないと言う。戻せないときも、もう一度押せる", [placeA, placeB], async (page) => {
  const first = await read(page);
  await breakStore(page);
  for (const time of ["1 回め", "2 回め"]) { await removeAt(page, 0); await expect(page, { ...first, failed: [placeA.name], focus: "BUTTON" }, `書けない（${time}）`); }
  await mendStore(page); await removeAt(page, 0);
  await expect(page, { rows: ["removed", placeB.name], failed: [], canUndo: true }, "書けるようになった");
  await breakStore(page); await pressUndo(page);
  await expect(page, { rows: ["cannotSave", placeB.name], canUndo: true, count: "1 件", star: "★1" }, "戻せない");
  await mendStore(page); await pressUndo(page);
  await expect(page, { ...first, focus: placeA.name }, "もう一度戻した");
  return "書けたときだけ、消えたと言う";
});

add("押したときに控えが壊れていたら、読めないと言うだけで、書かない。直れば、行の断りは残らず、「元に戻す」はまた押せる", [placeA, placeB], async (page) => {
  const first = await read(page), broken = "{";
  // 同じ文書から書くと、知らせは来ない。画面は、押すまで気づかない
  const damage = () => page.evaluate(([k, v]) => localStorage.setItem(k, v), [SAVED_KEY, broken]);
  const repair = async (places, linkCount) => { await inAnotherTab(page, places); await page.waitForFunction((n) => document.querySelectorAll("#listItems a").length === n, linkCount); };
  const unreadable = async (when) => {
    await expect(page, { rows: [], failed: [], canUndo: false, count: "", isEmptyShown: true, stored: broken }, when);
    must(await page.evaluate(() => document.querySelector(".list__emptyH").textContent === KonjakuAnswer.SAVE.failed), `${when}: 読めなかったと言っていない`);
  };
  await damage(); must((await read(page)).rows.length === 2, "知らせが無いのに、一覧が変わった（この検査は何も見ていない）");
  await removeAt(page, 0); await unreadable("消そうとしたら壊れていた");
  await repair([placeA, placeB], 2);
  await expect(page, { rows: first.rows, failed: [], canUndo: false, stored: first.stored }, "消せなかったあとに直った");
  await removeAt(page, 0); await damage(); await pressUndo(page); await unreadable("戻そうとしたら壊れていた");
  await repair([placeB], 1);
  await expect(page, { rows: ["removed", placeB.name], failed: [], canUndo: true }, "戻せなかったあとに直った");
  await pressUndo(page);
  await expect(page, { ...first, focus: placeA.name }, "もう一度戻した");
  return "断りは画面全体の 1 つだけ。直れば、戻せる";
});

add("書き終わる前に、消すと戻すを重ねて押しても、効くのは先に押したほうだけ", [placeA, placeB, placeC], async (page) => {
  // 書く順番を持ったまま、2 つを押す。あいだの Tab は、ほかの行へ移ったことの印（続けて押した 2 回目とは見なされない）
  const pressBoth = async (...selectors) => {
    const pressed = await page.evaluate(([key, list]) => navigator.locks.request(key, () => list.map((s) => {
      const button = document.querySelector(s); button.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true })); button.click(); return button.isConnected;
    })), [SAVED_KEY, selectors]);
    must(pressed.every(Boolean), "2 つ目を押す前に、並びが変わった（この検査が何も見ていない）");
    await settle(page); await passGap(page);
  };
  const undo = ".list__undo", removeFirst = ".list__remove";   // 残っている行の、いちばん上
  await removeAt(page, 1);
  await pressBoth(removeFirst, undo);
  const now = await expect(page, { rows: ["removed", placeC.name], canUndo: true, count: "1 件", star: "★1" }, "消す、戻すの順");
  must(JSON.parse(now.stored).length === 1, `控えが 1 件でない: ${now.stored}`);
  await pressBoth(undo, removeFirst);
  const ended = await expect(page, { rows: [placeA.name, placeC.name], canUndo: false, count: "2 件", star: "★2" }, "戻す、消すの順");
  must(JSON.parse(ended.stored).length === 2, `控えが 2 件でない: ${ended.stored}`);
  return "どちらの順でも、1 つ分";
});

add("ほかのタブで先に外した・足した・保存し直したとき、食い違わない", [placeA, placeB], async (page) => {
  // 知らせが届く前に押す。もう無いので、戻す口も失敗の字も出さない（同じ文書から書くと、知らせは来ない）
  await page.evaluate(([k, v]) => localStorage.setItem(k, v), [SAVED_KEY, JSON.stringify([placeB])]);
  must((await read(page)).rows.length === 2, "知らせが無いのに、一覧が変わった（この検査は何も見ていない）");
  await removeAt(page, 0);
  await expect(page, { rows: [placeB.name], canUndo: false, failed: [], stored: JSON.stringify([placeB]), count: "1 件", star: "★1", focus: placeB.name }, "先に外されていた");
  // 消しているあいだに上に足されても、戻す所はずれない
  await inAnotherTab(page, [placeA, placeB]); await page.waitForFunction(() => document.querySelectorAll("#listItems a").length === 2);
  await removeAt(page, 1);
  await inAnotherTab(page, [placeC, placeA]); await page.waitForFunction(() => document.querySelectorAll("#listItems a").length === 2);
  await expect(page, { rows: [placeC.name, placeA.name, "removed"], canUndo: true, focus: "元に戻す" }, "上に足された");
  // 同じ場所がもう保存されたら、戻すものは無い
  await inAnotherTab(page, [placeB, placeC, placeA]); await page.waitForFunction(() => document.querySelectorAll("#listItems a").length === 3);
  await expect(page, { rows: [placeB.name, placeC.name, placeA.name], canUndo: false }, "保存し直された");
  return "戻す口は、戻せるときだけ出る";
});

for (const [label, width, height, scale] of [["320px", 320, 568, 1], ["320px・字 200%", 320, 568, 2], ["390px・字 200%", 390, 664, 2], ["700px", 700, 900, 1]])
  add(`字が切れず、重ならず、どちらのボタンも 44px を割らない（${label}）`, [{ ...placeA, name: "江東区 豊洲三丁目", meiji: "河川・湖沼・海面" }, placeB], async (page) => {
    await page.evaluate((n) => { document.documentElement.style.fontSize = `${n * 100}%`; }, scale);
    const measure = () => page.evaluate(() => {
      const box = (e) => e.getBoundingClientRect(), overlap = (a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1;
      const rows = [...document.querySelectorAll("#listItems > li")], bad = [];
      for (const li of rows) {
        const buttons = [...li.querySelectorAll("a, button")];
        for (const b of buttons) {
          if (box(b).width < 44 || box(b).height < 44) bad.push(`44 を割る: ${b.textContent}`);
          if (b.scrollWidth > b.clientWidth + 1) bad.push(`字が切れる: ${b.textContent}`);
          if (box(b).left < box(li).left || box(b).right > box(li).right + .5) bad.push(`行からはみ出す: ${b.textContent}`);
        }
        if (buttons.length === 2 && overlap(...buttons.map(box))) bad.push("リンクと「削除」が重なる");
        const name = li.querySelector(".list__name"), size = name && parseFloat(getComputedStyle(name).fontSize);
        if (name && box(name).width < size * 5) bad.push(`町名の幅が ${(box(name).width / size).toFixed(1)} 字分しか無い`);
      }
      return { bad, over: document.documentElement.scrollWidth - innerWidth };
    });
    for (const when of ["開いたとき", "消したあと"]) {
      if (when === "消したあと") await removeAt(page, 1);
      const r = await measure();
      must(!r.bad.length && r.over <= 0, `${when}: ${r.bad.join("・")}・横に ${r.over}px`);
    }
    return "開いたときと、消したあと";
  }, { width, height });

// 並びと「元に戻す」は read、右の読み物は inspect と同じ読み方。2 つを一度に読む。画面がまだ無ければ null
const lookBoth = () => {
  const reader = document.getElementById("reader");
  if (!reader || !globalThis.KonjakuAnswer) return null;
  const article = reader.querySelector("article"), S = KonjakuAnswer.SAVE, undo = document.querySelector(".list__undo"), at = undo?.getBoundingClientRect();
  return { isSame: article === globalThis.shownArticle && reader.checkVisibility(), place: article?.querySelector("#place").textContent.trim() ?? null,
    selected: [...document.querySelectorAll("#listItems [aria-current]")].map((a) => a.querySelector(".list__name").textContent).join(),
    rows: [...document.querySelectorAll("#listItems > li")].map((li) => li.querySelector(".list__name")?.textContent ?? (li.querySelector(".list__undoNote")?.textContent === S.removed ? "removed" : "？")).join(),
    canUndo: !!undo && undo.textContent === S.restore && at.width >= 44 && at.height >= 44 && undo.contains(document.elementFromPoint(at.x + at.width / 2, at.y + at.height / 2)) };
};
add("PC で、右に開いている場所を消しても、読み物はそのまま残り、戻すと選んだ印も戻る", [placeA, placeB, placeC], async (page) => {
  await loaded(page, placeA);
  await page.evaluate(() => { globalThis.shownArticle = document.querySelector("#reader article"); });
  const { drawn } = page;
  await drawn.check("開くまで", () => true);   // 開く途中は、ここでは見ない。見るのは、消してから
  const names = [placeA, placeB, placeC].map(({ name }) => name), without = (n) => names.map((name, i) => (i === n ? "removed" : name)).join();
  // 読み物は、いつも同じ物。並びと印は、押す前か、押したあとのどちらかの組
  const isStep = ([rows, selected]) => (r) => r.isSame && r.place === placeA.name && r.rows === rows && r.selected === selected && r.canUndo === rows.includes("removed");
  const all = [names.join(), placeA.name], removedFirst = [without(0), ""], removedLast = [without(2), placeA.name];
  const isSame = () => page.evaluate(() => globalThis.shownArticle.isConnected && document.querySelector("#reader article") === globalThis.shownArticle);
  await removeAt(page, 0);
  await passTime(page, 500);   // 行を選んでから読みに行くまでの間（200ms）より長く待つ
  const after = await inspect(page);
  must(await isSame() && after.emerges && after.place === placeA.name && !after.selected.length, `読んでいる物が変わった: ${JSON.stringify(after)}`);
  await expect(page, { rows: ["removed", placeB.name, placeC.name], canUndo: true }, "消した");
  await drawn.wait("消した", isStep(removedFirst), { isAllowed: inOrder(isStep(all), isStep(removedFirst)) });
  await pressUndo(page); await passTime(page, 500);
  must(await isSame() && (await inspect(page)).selected.join() === placeA.name, "戻したのに、選んだ印が付かないか、読み直した");
  await drawn.wait("戻した", isStep(all), { isAllowed: inOrder(isStep(removedFirst), isStep(all)) });
  await removeAt(page, 2); await passTime(page, 500);
  must(await isSame() && (await inspect(page)).selected.join() === placeA.name, "別の行を消したら、読み物か印が変わった");
  await drawn.wait("別の行を消した", isStep(removedLast), { isAllowed: inOrder(isStep(all), isStep(removedLast)) });
  return "読み物は作り直さない";
}, { width: 1280, height: 800 }, async (page) => { page.drawn = await watchDrawn(page, lookBoth); });
