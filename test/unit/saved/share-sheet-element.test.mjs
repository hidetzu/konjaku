// 共有の板の、振る舞いと要素の中身。秒は外から進め、要素は作り物を使う。見た目、読み上げ、本物の「戻る」は、ブラウザで見る。合言葉は、どれも作り物。
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createShareSheetBehavior, defineShareSheet } from "../../../public/pages/saved/share-sheet-element.js";
import { watchSheetHistory } from "../../../public/pages/watch-page.js";
import { SHARE } from "../../../public/text/answer.js";

const PLACES = [{ name: "豊洲" }], OTHERS = [{ name: "豊洲" }, { name: "深川" }], ISSUED = { state: "ok", code: "作り物", lifetimeSeconds: 300 };

// 時計。同じ時刻の物は、頼んだ順に鳴る
const setUpClock = () => {
  let now = 0, jobs = [];
  const add = (ms, run, isRepeated) => { const job = { at: now + ms, ms, run, isRepeated }; jobs.push(job); return job; };
  return { now: () => now, after: (ms, run) => add(ms, run, false), every: (ms, run) => add(ms, run, true), cancel: (job) => { jobs = jobs.filter((one) => one !== job); }, count: () => jobs.length,
    pass(ms) {
      for (const end = now + ms; ;) {
        const job = jobs.filter(({ at }) => at <= end).sort((a, b) => a.at - b.at)[0];
        if (!job) { now = end; return; }
        now = job.at;
        if (job.isRepeated) job.at += job.ms; else jobs = jobs.filter((one) => one !== job);
        job.run();
      }
    } };
};
// 画面の代わり。描いた物と知らせた物を、起きた順に 1 つの列へ並べる
const setUp = ({ places = PLACES, isStarted = true } = {}) => {
  const clock = setUpClock(), log = [], focus = { isOnBack: false };
  const sheet = createShareSheetBehavior({ clock, tell: (type, detail) => log.push(detail ? `${type} ${detail.key}` : type), view: {
    setOpen: (isOpen) => log.push(isOpen ? "出す" : "隠す"), drawCode: (code) => log.push(code ? `${code.word} ${code.seconds}` : "合言葉なし"),
    drawStep: ({ step, note }) => { log.push(`段 ${step}${note ? ` ${note}` : ""}`); return focus.isOnBack && step === "ways"; },
    drawLabel: (key, label) => log.push(`字 ${key} ${label}`), focus: (target) => log.push(`焦点 ${target}`) } });
  sheet.setPlaces(places); if (isStarted) sheet.start();
  return { sheet, clock, focus, take: () => log.splice(0) };
};
const setUpOpen = () => { const one = setUp(); one.sheet.open(); one.take(); return one; };
const setUpCode = () => { const one = setUpOpen(); one.sheet.press("code"); one.sheet.askCode(); one.sheet.receiveCode(ISSUED); one.sheet.finish("code"); one.take(); return one; };

test("開くと、履歴を足してから板を出し、焦点を移す。渡す物が無ければ、何もしない", () => {
  const { sheet, take } = setUp();
  sheet.open(); assert.deepEqual(take(), ["historyadd", "段 ways", "出す", "open", "焦点 sheet"]);
  sheet.open(); assert.deepEqual(take(), ["段 ways", "出す", "open", "焦点 sheet"], "出ているのに、もう 1 つ足した");
  const empty = setUp({ places: [] }); empty.sheet.open(); empty.sheet.noteHistory(true); assert.deepEqual([empty.take(), empty.sheet.isOpen()], [[], false]);
});

test("閉じると、足した分を 1 つ戻してもらう。「戻る」で閉じたときと、印の無いときは、頼まない", () => {
  const { sheet, take } = setUpOpen();
  sheet.press("close"); sheet.press("close"); assert.deepEqual(take(), ["隠す", "close", "historyback"]);
  sheet.noteHistory(false); assert.deepEqual(take(), []);
  sheet.open(); take(); sheet.noteHistory(false); assert.deepEqual(take(), ["隠す", "close"]);
  sheet.noteHistory(true); assert.deepEqual(take(), ["段 ways", "出す", "open", "焦点 sheet"], "印の在る所で、出さないか、また足した");
  sheet.setPlaces([]); assert.deepEqual(take(), ["隠す", "close", "historyback"], "1 件も無いのに、閉じない");
});

test("戻り終える前に押されたら、戻ってから出す。戻れなくても、1 秒で出す", () => {
  const { sheet, clock, take } = setUpOpen();
  sheet.press("close"); take(); sheet.open(); sheet.open(); clock.pass(500); assert.deepEqual(take(), []);
  sheet.noteHistory(false); assert.deepEqual(take(), ["historyadd", "段 ways", "出す", "open", "焦点 sheet"]);
  assert.equal(clock.count(), 0, "戻ったのに、待つ時計が残った");
  sheet.press("close"); sheet.open(); take(); clock.pass(1000); assert.deepEqual(take(), ["段 ways", "出す", "open", "焦点 sheet"], "戻れていないのに、また足した");
});

test("合言葉を頼み、出して、1 秒ごとに残りを描く。時間を過ぎたら、渡し方へ戻してわけを言う", () => {
  const { sheet, clock, focus, take } = setUpOpen();
  sheet.press("code"); assert.equal(sheet.askCode(), true); clock.pass(2000);
  assert.deepEqual(take(), ["press code", "段 ways", "字 code preparing"]);
  sheet.receiveCode(ISSUED); assert.deepEqual(take(), ["字 code null", "段 code", "作り物 298", "焦点 sheet"]);
  clock.pass(2000); assert.deepEqual(take(), ["作り物 297", "作り物 296"]);
  focus.isOnBack = true; clock.pass(296000); assert.deepEqual(take().slice(-3), ["合言葉なし", "段 ways expired", "焦点 sheet"]);
  clock.pass(9000); assert.deepEqual([take(), clock.count()], [[], 0], "渡し方の段で、時計が残った");
});

test("戻ってまた押すと、使える合言葉なら頼まずに出す。控えが替わったら、渡し方へ戻し、次は頼む", () => {
  const { sheet, take } = setUpCode();
  sheet.press("back"); assert.deepEqual(take(), ["段 ways", "焦点 code"]);
  sheet.press("close"); sheet.noteHistory(false); sheet.open(); take();
  sheet.press("code"); assert.equal(sheet.askCode(), false); sheet.finish("code"); assert.deepEqual(take(), ["press code", "段 code", "作り物 300", "焦点 sheet"]);
  sheet.setPlaces(OTHERS); assert.deepEqual(take(), ["合言葉なし", "段 ways changed"], "焦点が中に無いのに、移した");
  sheet.press("code"); assert.equal(sheet.askCode(), true); sheet.receiveCode(ISSUED); assert.ok(take().includes("段 code reissued"));
});

test("待つあいだに閉じたら、返事が来ても板を出し直さない。次に押すと、その合言葉が出る", () => {
  const { sheet, take } = setUpOpen();
  sheet.press("code"); sheet.askCode(); sheet.press("close"); sheet.noteHistory(false); take();
  sheet.receiveCode(ISSUED); sheet.finish("code"); assert.deepEqual(take(), ["字 code null"]);
  sheet.open(); sheet.press("code"); assert.equal(sheet.askCode(), false);
});

test("終わるまで、同じボタンの 2 度目は知らせない。ほかのボタンは知らせる。断りは、リンクを作るあいだ消す", () => {
  const { sheet, take } = setUpOpen();
  for (const key of ["send", "send", "copy", "code"]) sheet.press(key);
  assert.deepEqual(take(), ["press send", "press copy", "press code"]);
  sheet.receiveLink({ state: "tooManyForLink" }); sheet.finish("send"); sheet.press("send");
  assert.deepEqual(take(), ["段 ways tooManyForLink", "段 ways", "press send"]);
});

test("写したか、写せなかったかだけを、押した所の字で少しの間言う。続けて言うと、数え直す", () => {
  const { sheet, clock, take } = setUpOpen();
  for (const said of [undefined, "shared", "cancelled"]) sheet.finish("send", said);
  assert.deepEqual(take(), []);
  sheet.finish("copy", "copied"); clock.pass(2000); sheet.finish("copy", "failed"); clock.pass(2599); assert.deepEqual(take(), ["字 copy copied", "字 copy null", "字 copy failed"]);
  clock.pass(1); assert.deepEqual(take(), ["字 copy null"]);
});

test("どの途中で外しても、時計を残さない。付け直すと、続きから動く", () => {
  const code = setUpCode();
  code.focus.isOnBack = true; code.sheet.finish("copy", "copied"); code.sheet.press("send"); code.take(); code.sheet.stop();
  assert.deepEqual([code.take(), code.clock.count()], [["字 copy null"], 0]);
  code.clock.pass(10000); code.sheet.finish("send", "copied"); assert.deepEqual([code.take(), code.clock.count()], [[], 0], "外れているのに、動いた");
  code.sheet.start(); code.clock.pass(1000); code.sheet.press("send"); assert.deepEqual(code.take(), ["作り物 290", "作り物 289", "press send"]);
  const asking = setUpOpen(); asking.sheet.press("code"); asking.sheet.askCode(); asking.sheet.stop(); asking.sheet.start(); asking.take();
  asking.sheet.press("code"); assert.deepEqual(asking.take(), [], "付け直したら、返事の前の 2 度目を知らせた"); asking.sheet.stop(); asking.sheet.receiveCode(ISSUED); asking.sheet.finish("code");
  assert.equal(asking.clock.count(), 0, "外れているあいだの返事で、時計が動き出した");
  asking.sheet.start(); asking.take(); asking.clock.pass(1000); assert.deepEqual(asking.take(), ["作り物 299"]);
  for (const [finish, first] of [[({ sheet }) => sheet.noteHistory(false), "historyadd"], [({ clock }) => clock.pass(1000), "段 ways"]]) {
    const going = setUpOpen(); going.sheet.press("close"); going.sheet.stop(); assert.equal(going.clock.count(), 0);
    going.sheet.start(); going.sheet.open(); going.take(); finish(going); assert.equal(going.take()[0], first, "戻り終えるのを待たないか、いつまでも出ない");
  }
});

// ---- 要素。作り物の HTMLElement の上に、画面の HTML に在る id と data-say を並べる ----
const html = readFileSync(new URL("../../../public/saved.html", import.meta.url), "utf8"), markup = html.slice(html.indexOf('<section class="card card--float code"'), html.indexOf("</section>", html.indexOf('id="code"')));
const defineInNode = (t) => {
  const defined = new Map(), page = { activeElement: null };
  const createPart = (id, say) => ({ id, dataset: { say }, hidden: /hidden/.test(markup.match(new RegExp(`id="${id}"[^>]*`))?.[0] ?? ""), textContent: "", closest() { return this; }, focus() { page.activeElement = this; } });
  const parts = [...markup.matchAll(/<\w+((?: [\w-]+(?:="[^"]*")?)+)>/g)].map(([, text]) => createPart(text.match(/ id="(\w+)"/)?.[1], text.match(/data-say="(\w+)"/)?.[1])).filter(({ id }) => id !== "code");
  class FakeElement {
    hidden = true; internals = {}; scrollTop = 9;
    attachInternals() { return this.internals; }
    listeners = new Map(); told = [];
    addEventListener(type, run, { signal }) { this.listeners.set(type, run); signal.addEventListener("abort", () => this.listeners.delete(type)); }
    querySelector(selector) { return parts.find(({ id }) => `#${id}` === selector) ?? assert.fail(`${selector} が HTML に無い`); }
    querySelectorAll() { return parts.filter(({ dataset }) => dataset.say); }
    dispatchEvent({ type, detail, bubbles }) { this.told.push([type, detail?.key, bubbles]); }
    focus() { page.activeElement = this; }
  }
  const given = { HTMLElement: FakeElement, document: page, customElements: { get: (tag) => defined.get(tag), define: (tag, one) => { assert.ok(!defined.has(tag)); defined.set(tag, one); } } };
  Object.assign(globalThis, given); t.after(() => { for (const name of Object.keys(given)) delete globalThis[name]; });
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"] });
  defineShareSheet(); defineShareSheet();
  const el = new (defined.get("konjaku-share-sheet"))(), find = (id) => el.querySelector(`#${id}`); el.connectedCallback(); t.after(() => el.disconnectedCallback());
  return { el, page, find, click: (id) => el.listeners.get("click")?.({ target: find(id) }), pass: (ms) => t.mock.timers.tick(ms) };
};

test("要素: 字を入れ、開くと出て、段を替え、合言葉と残りを描き、外して付け直しても続く", (t) => {
  const { el, page, find, click, pass } = defineInNode(t), shown = () => ["codeTitle", "codeWays", "codeBack", "codeBody"].map((id) => !find(id).hidden);
  assert.deepEqual([find("codeTitle").textContent, find("codeClose").textContent, find("byCodeText").textContent, el.hidden, el.internals.role], [SHARE.name, SHARE.close, SHARE.byHandoffCode, true, "region"]);
  el.setAddress("例/take"); el.setPlaces(PLACES); el.open();
  assert.deepEqual([el.hidden, el.isOpen, page.activeElement === el, shown(), find("codeUrl").textContent], [false, true, true, [true, true, false, false], "例/take"]);
  click("byCode"); click("byCode"); el.askCode(); assert.equal(find("byCodeText").textContent, SHARE.preparing);
  el.disconnectedCallback(); click("codeClose"); el.connectedCallback(); assert.equal(find("byCodeText").textContent, SHARE.preparing, "付け直したら、途中の字が消えた");
  el.receiveCode(ISSUED); el.finish("code"); pass(1000);
  assert.deepEqual([shown(), find("codeWord").textContent, find("codeLeft").textContent, find("byCodeText").textContent], [[false, false, true, true], "作り物", SHARE.remaining(299), SHARE.byHandoffCode]);
  find("codeBack").focus(); pass(299000); assert.deepEqual([shown(), find("codeWord").textContent, find("codeNote").textContent, el.scrollTop, page.activeElement === el], [[true, true, false, false], "", SHARE.expired, 0, true]);
  for (const [id, key, label] of [["handOut", "send", SHARE.byLink], ["handCopy", "copy", SHARE.copy]]) {
    click(id); el.finish(key, "copied"); assert.equal(find(`${id}Text`).textContent, SHARE.copied); pass(2600); assert.equal(find(`${id}Text`).textContent, label);
  }
  click("codeClose"); assert.equal(el.hidden, true);
  assert.deepEqual(el.told, [["historyadd", undefined, false], ["open", undefined, false], ["press", "code", false], ["press", "send", false], ["press", "copy", false], ["close", undefined, false], ["historyback", undefined, false]]);
});

test("要素: 外れているあいだは描かない。焦点がほかに在れば、段が替わっても移さない", (t) => {
  const { el, page, find, click, pass } = defineInNode(t);
  el.setPlaces(PLACES); el.open(); click("byCode"); el.askCode(); el.receiveCode(ISSUED); el.finish("code");
  el.disconnectedCallback(); pass(5000); assert.equal(find("codeLeft").textContent, SHARE.remaining(300)); el.connectedCallback(); assert.equal(find("codeLeft").textContent, SHARE.remaining(295));
  page.activeElement = "一覧の行"; el.setPlaces(OTHERS); assert.deepEqual([find("codeNote").textContent, page.activeElement], [SHARE.changed, "一覧の行"]);
});

test("履歴: 頼まれたら印を付けて足し、戻し、行き来を渡す。印の在る所で始めたら、すぐ渡す", (t) => {
  const createTarget = () => { const listeners = new Map(); return { addEventListener: (type, run) => listeners.set(type, run), send: (type) => listeners.get(type)() }; };
  const page = createTarget(), log = [], sheet = { ...createTarget(), noteHistory: (hasMark) => log.push([hasMark, history.scrollRestoration]) };
  const history = { state: { "読む": 1 }, scrollRestoration: "auto", pushState(state) { this.state = state; }, back() { log.push("戻す"); } };
  Object.assign(globalThis, { history, addEventListener: page.addEventListener }); t.after(() => { delete globalThis.history; delete globalThis.addEventListener; });
  watchSheetHistory(sheet); assert.deepEqual(log, []);
  sheet.send("historyadd"); assert.deepEqual([history.state, history.scrollRestoration], [{ "読む": 1, "共有": true }, "manual"]);
  page.send("popstate"); sheet.send("historyback"); history.state = null; page.send("popstate");
  assert.deepEqual(log.splice(0), [[true, "manual"], "戻す", [false, "auto"]]);
  history.state = { "共有": true }; watchSheetHistory(sheet); assert.deepEqual(log, [[true, "auto"]]);
});
