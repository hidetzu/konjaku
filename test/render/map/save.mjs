// 地図画面の、保存の検査。保存の 1 行、ボタン、控えへの書き方を見る。
import { NEXT_BASE, must, withMotion } from "../lib.mjs";
import { onceShown, pressSeat, belowMark, isSamePlace } from "../lib-map.mjs";
import { TOYOSU, KASUKABE, SP, waitFor, whenShown, waitAnswer, waitEras, openPage, PC, shouldSay } from "../lib-page.mjs";
import { SAVED_KEY, toPoint, waitForWrite, viewInTab, doneText, removedText } from "../lib-saved.mjs";
import { isAnswerVisible, changeText } from "../lib-page.mjs";
import { LANDFORM, LAND_COVER, createPlace } from "../fake/land.mjs";
import { withFakeLand } from "../fake/open.mjs";
import { waitUntil } from "../wait-until.mjs";
import { watchDrawn } from "../watch-drawn.mjs";

export const CASES = [];

// ---- ここから下は 2026-08-29 に足したぶん（`docs/adr/0066` の「決めていないこと」）----
//
// **上の 4 件は「実際に踏んだ」ものを的にしている。**
// **こちらは「まだ踏んでいないが、踏むと痛い」ところ。**
//   **観点は `ui-ux-review` §3 から借りる。****新しい下限を発明しない。**

CASES.push(
  {
    // **暗い色みは、明るい色みを直したときに黙って壊れる**（β で実際に起きている）。
    //   **色は `theme.css` の 1 か所**という決めがあるが、v0.1.0 は自前で持っている。
    //   **見るのは「値が書いてあるか」ではなく、「実際に読めるか」。**
    name: "暗い色みでも、答えと出典が読める", path: `/?${TOYOSU}`, origin: NEXT_BASE,
    viewport: SP, colorScheme: "dark",
    async check(page) {
      await waitAnswer(page);
      const r = await page.evaluate(() => {
        const colorOf = (s) => (s.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number);
        const luminance = ([r, g, b]) => {
          const f = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
          return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
        };
        const ratio = (a, b) => {
          const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
          return Number(((x + 0.05) / (y + 0.05)).toFixed(2));
        };
        // **地を辿る。**透明な親を持つ要素は、その上の地で測らないと嘘になる
        const groundColor = (el) => {
          for (let e = el; e; e = e.parentElement) {
            const c = getComputedStyle(e).backgroundColor;
            const v = colorOf(c);
            if (v.length === 3 && !/rgba\([^)]*,\s*0\)/.test(c)) return v;
          }
          return [0, 0, 0];
        };
        const measure = (el) => ratio(colorOf(getComputedStyle(el).color), groundColor(el));
        const answer = document.getElementById("gloss");
        const credit = document.querySelector(".attrib__box");
        const sheet = getComputedStyle(document.getElementById("card")).backgroundColor;
        return { answer: measure(answer), credit: measure(credit), sheetGround: sheet,
                 isDark: luminance(colorOf(sheet)) < 0.2 };
      });
      // **色みが本当に暗いほうになっているかを、先に確かめる。**
      //   **これが無いと、明るいまま測って「通った」ことになる。**
      must(r.isDark, `暗い色みになっていない（板の地が ${r.sheetGround}）`);
      // **4.5 は本文の下限**（WCAG AA）。**こちらで決めた値ではない。**
      must(r.answer >= 4.5, `暗い色みで、答えの文が読みにくい（${r.answer}）`);
      must(r.credit >= 4.5, `暗い色みで、出典が読みにくい（${r.credit}）`);
      return `板 ${r.sheetGround}・答え ${r.answer}・出典 ${r.credit}`;
    },
  },

  {
    // **掟 §1 そのもの**: **取れなかった ≠ 無い ／ データにない ≠ 現実にない。**
    //   **松江は明治期の低湿地の資料が作られていない地域。**
    //   **「この場所は水はけがよい」と言ってはいけない。****「資料が作られていない」と言う。**
    // **字を見る検査でも書けるが、実際にその場所で出るかは実描画でしか言えない。**
    name: "資料が無い地域で、「無い」と「作られていない」を言い分ける",
    path: "/?ll=35.4700,133.0500", origin: NEXT_BASE, viewport: { width: 1440, height: 950 },   // 松江
    async check(page) {
      await waitAnswer(page);
      await whenShown(page, () => !document.getElementById("meiji").closest(".why__row").hidden);
      await openPage(page);
      await page.waitForTimeout(400);
      const r = await page.evaluate(() => {
        const isVisible = (id) => !document.getElementById(id).closest(".why__row").hidden;
        return {
          answer: document.getElementById("gloss").textContent.trim(),
          meiji: isVisible("meiji") ? document.getElementById("meiji").textContent.trim() : null,
          summary: document.getElementById("sub").textContent.trim(),
          NONE: window.KonjakuAnswer ? window.KonjakuAnswer.MEIJI_NONE : null,
        };
      });
      await isAnswerVisible(page, "足元");
      must(r.meiji !== null, "明治期の行ごと消えている（⚠ 資料が作られていないことを言えていない）");
      // **字を書き写さない。****製品（`KonjakuAnswer`）から借りる**（コードの決まり）。
      //   **2026-08-31 に踏んだ**: **ここが `/作られていません/` を書き写しており、
      //     言い直したら製品ではなく検査が落ちた。**
      must(r.NONE !== null, "KonjakuAnswer が読み込まれていない（⚠ この検査が何も見ていない）");
      must(r.meiji === r.NONE.absent,
        `資料が作られていない地域なのに、その状態の字を出していない: ${r.meiji}`);
      // **3 つの状態が、互いに違う字であること**（`docs/adr/0056`。これが主張の本体）
      must(r.NONE.absent !== r.NONE.noClass && r.NONE.absent !== r.NONE.unreachable,
        `「資料が無い」が、他の状態と同じ字になっている: ${JSON.stringify(r.NONE)}`);
      // **「無い」と言っていないこと。****言い換えの取りこぼしを見る。**
      must(!/ありません$|無いです|存在しません/.test(r.meiji),
        `資料の話を「無い」と言っている: ${r.meiji}`);
      // **まとめの 1 行に、明治期を書かない**（取れていないものを、まとめに混ぜない）
      must(!/明治期/.test(r.summary), `まとめに、取れていない明治期が出ている: ${r.summary}`);
      return `「${r.meiji}」・まとめは「${r.summary}」`;
    },
  },

  {
    // **一覧に、保存したときの明治期の区分を残す**（2026-11-21。Owner 判断。`docs/adr/0122`）。
    //   **保存したくなったのは地図の見出しを読んだから。**一覧で同じものを思い出せること。
    //   **明治期の地図に区分が無い場所（品川・港南）には、何も足さない**（「無かった」と言わない）。
    // **いちばん狭い 320px で見る。**一番長い区分（河川・湖沼・海面）は 1 行に収まらない
    //   （実測 2026-11-21: 使える幅 178px ／ 13px で 211px・12px でも 195px）。
    //   **省略（…）にしない。**区分名が欠ける。**名乗りのあとで折り、区分名は割らない。**
    name: "一覧に、保存したときの明治期の区分が出典つきで 1 行出る", path: `/?${TOYOSU}`, origin: NEXT_BASE,
    viewport: { width: 320, height: 640 },
    async check(page) {
      const savePlace = async () => {
        await waitAnswer(page);
        await waitFor(page, () => !document.getElementById("share").hidden, "判定");
        await page.locator("#save").click();
        await waitFor(page,
          () => document.getElementById("save").getAttribute("aria-pressed") === "true", "保存ずみ");
      };
      await savePlace();
      await page.goto(`${NEXT_BASE}/?ll=35.6285,139.7387`, { waitUntil: "domcontentloaded" });
      await savePlace();
      const cache = await page.evaluate(() => JSON.parse(localStorage.getItem("konjaku-next-saved-v1") ?? "[]")
        .map((r) => r.meiji ?? null));
      must(cache.length === 2, `控えが ${cache.length} 件（⚠ 2 件のはず）`);
      // 新しいものが先頭。[品川, 豊洲]
      must(cache[0] === null && cache[1] === "河川・湖沼・海面",
        `控えの明治期が違う: ${JSON.stringify(cache)}（⚠ 品川は null、豊洲は 河川・湖沼・海面 のはず）`);
      await page.goto(`${NEXT_BASE}/saved.html`, { waitUntil: "domcontentloaded" });
      await waitFor(page, () => document.querySelectorAll("#listItems li").length === 2, "一覧の 2 行");
      const row = await page.evaluate(() => [...document.querySelectorAll("#listItems li")].map((li) => {
        const p = li.querySelector(".list__past");
        if (!p) return null;
        // 行数は字の矩形で数える（line-height が normal だと高さからは割れない）
        const lineCount = (el) => { const r = document.createRange(); r.selectNodeContents(el);
          return new Set([...r.getClientRects()].map((q) => Math.round(q.top))).size; };
        const v = p.querySelector(".list__past-v");
        return { text: p.textContent, lineCount: lineCount(p), classLineCount: v ? lineCount(v) : 0,
                 overflowing: p.scrollWidth > p.clientWidth, isVisible: p.checkVisibility() };
      }));
      must(row[0] === null, `明治期の区分が無い場所に、行を足している: ${JSON.stringify(row[0])}`);
      must(row[1]?.text === "明治期の地図では 河川・湖沼・海面", `豊洲の行の字が違う: ${JSON.stringify(row[1])}`);
      must(row[1].isVisible && !row[1].overflowing, `豊洲の明治期の行が見えていないか、あふれている: ${JSON.stringify(row[1])}`);
      must(row[1].classLineCount === 1, `区分名が途中で折れている: ${JSON.stringify(row[1])}`);
      return `豊洲:「${row[1].text}」${row[1].lineCount} 行（区分名は 1 行）／ 品川: 足さない`;
    },
  },
);

const savedCount = (t) => t.isCounted.filter((e) => e.event_type === "save_place").length;
const disableWriting = (t) => t.evaluate(() => {
  window.originalSetItem = Storage.prototype.setItem;
  Storage.prototype.setItem = () => { throw new DOMException("満杯", "QuotaExceededError"); };
});
const enableWriting = (t) => t.evaluate(() => { Storage.prototype.setItem = window.originalSetItem; });
const threeItems = JSON.stringify([toPoint("春日部", { at: 3 }), toPoint("豊洲", { at: 2, meiji: "水面", gloss: "説明" }), toPoint("浦安")]);
for (const [name, inspect, opts] of [
  ["保存した直後に、町名を待たずに、残ったことと見返す道が出る", async ({ map, load: read, stopped }) => {
    const A = await map("豊洲");
    await shouldSay(A, { text: "", button: "", mark: "☆ 保存", roleName: "status" }, "押す前");
    stopped.stop();
    await A.locator("#save").click(); await waitForWrite(A); await stopped.asked;
    await shouldSay(A, doneText, "町名を待つあいだ");
    must((await read(A)).length === 2, "控えに足されていない");
    stopped.letGo();
    await A.waitForFunction((k) => JSON.parse(localStorage.getItem(k))[0].name, SAVED_KEY);
    await shouldSay(A, doneText, "町名が届いたあと");
    must(savedCount(A) === 1, `save_place が ${savedCount(A)} 本（1 本のはず）`);
    await A.locator("#did a").click(); await A.waitForURL(/\/saved$/);
    return "町名の前に 1 行と道・押すと一覧へ";
  }],
  ["戻すのは、画面の写しではなく、外す直前の控え", async ({ open, map }) => {
    const A = await map("豊洲", { stopNotice: true }), B = await open("/about");
    const now = threeItems.replace('"豊洲"', '"ほかで届いた町名"');
    await B.evaluate(([k, v]) => localStorage.setItem(k, v), [SAVED_KEY, now]);
    await A.locator("#save").click(); await waitForWrite(A); await A.locator("#did button").press("Enter"); await waitForWrite(A);
    must(await A.evaluate((k) => localStorage.getItem(k), SAVED_KEY) === now, "ほかのタブで入った町名が、戻したら消えた");
    await shouldSay(A, { text: "", button: "", mark: "★ 保存" }, "戻した");
    must(await A.evaluate(() => document.activeElement.id) === "save", "押した口が消えて、行き先を失った");
    must(savedCount(A) === 0, "元に戻しただけなのに、保存として数えた");
    return "ほかのタブで入った町名ごと戻る・数えない";
  }, { cached: threeItems }],
  ["端末に書けないとき、保存したと言わない", async ({ map, raw }) => {
    const A = await map("豊洲"), before = await raw(A);
    await disableWriting(A); await A.locator("#save").click(); await waitForWrite(A);
    await shouldSay(A, { text: "この端末に保存できませんでした", button: "", mark: "☆ 保存" }, "書けない");
    must(await raw(A) === before && savedCount(A) === 0, "書けていないのに、控えが変わったか、保存として数えた");
    // 同じ失敗が続いたら、出し直す。同じ字のままにすると、2 度目を読み上げない
    await A.evaluate(() => { document.querySelector("#did span").dataset.before = "1"; }); await A.locator("#save").click(); await waitForWrite(A);
    must(await A.evaluate(() => !document.querySelector("#did [data-before]") && !!document.querySelector("#did span")), "続けて書けなかったのに、1 行を出し直していない");
    await enableWriting(A); await A.locator("#save").click(); await waitForWrite(A);
    await shouldSay(A, doneText, "書けるようになって、もう一度");
    // 外したあと、戻すときだけ書けない。控えは持ったままで、もう一度押せる
    await A.locator("#save").click(); await waitForWrite(A); await disableWriting(A); await A.locator("#did button").click(); await waitForWrite(A);
    await shouldSay(A, { text: "この端末に保存できませんでした", button: "元に戻す", mark: "☆ 保存" }, "戻せない");
    await enableWriting(A); await A.locator("#did button").click(); await waitForWrite(A);
    await shouldSay(A, { text: "", mark: "★ 保存" }, "もう一度戻した");
    // 外せなかったら、印は保存ずみのまま
    await disableWriting(A); await A.locator("#save").click(); await waitForWrite(A);
    await shouldSay(A, { text: "この端末から外せませんでした", button: "", mark: "★ 保存" }, "外せない");
    await enableWriting(A); await A.locator("#save").click(); await waitForWrite(A);
    await shouldSay(A, removedText, "書けるようになって、外し直した");
    return "☆ のまま・数えない・書けるようになれば保存できる";
  }],
  ["控えが壊れて読めないとき、地図はそう言い、書かない。読めるようになれば消える", async ({ map, open, raw }) => {
    const unreadableText = { text: "この端末に保存した場所を、読めませんでした", button: "" };
    const A = await map("豊洲"), B = await open("/about");
    const put = (text) => B.evaluate(([k, v]) => localStorage.setItem(k, v), [SAVED_KEY, text]);
    await A.locator("#save").click(); await waitForWrite(A);
    await shouldSay(A, { ...unreadableText, mark: "☆ 保存" }, "開いたときから壊れている");
    must(await raw(A) === "{" && savedCount(A) === 0, "読めない控えを書き換えたか、数えた");
    await put(threeItems); await waitFor(A, () => !document.getElementById("did").textContent, "読めるようになったら、1 行が消えること");
    // 保存ずみの印が出たあとで壊れた。印は変えない（端末の中が変わっていない）
    await shouldSay(A, { mark: "★ 保存" }, "読めるようになった");
    await put("{"); await A.locator("#save").click(); await waitForWrite(A);
    await shouldSay(A, { ...unreadableText, mark: "★ 保存" }, "外そうとしたら壊れていた");
    // 戻すときに壊れていたら、控えは持ったまま。直れば戻せる
    await put(threeItems); await waitFor(A, () => !document.getElementById("did").textContent, "1 行が消えること");
    await A.locator("#save").click(); await waitForWrite(A); const removed = await raw(A);
    await put("{"); await A.locator("#did button").click(); await waitForWrite(A);
    await shouldSay(A, { ...unreadableText, button: "元に戻す", mark: "☆ 保存" }, "戻そうとしたら壊れていた");
    must(await raw(A) === "{", "壊れた控えに書いた");
    must(removed !== threeItems && savedCount(A) === 0, "外れていないか、数えた");
    return "足す・外す・戻すの 3 とおりで、書かずに言う";
  }, { cached: "{" }],
  ["1 行は、場所が変わるか、ほかのタブで印が変わったら消える", async ({ map, waitForMark, click }) => {
    const A = await map("豊洲"), B = await map("豊洲");
    await click(A); await waitForMark(B, true, "A で保存した");
    await click(B); await waitForMark(A, false, "B で外した");
    await shouldSay(A, { text: "", button: "" }, "B で外されたあとの A");
    await shouldSay(B, removedText, "外した B");
    await click(A); await waitForMark(B, true, "A で保存し直した");
    await shouldSay(B, { text: "", button: "" }, "A で保存し直されたあとの B");
    // 外した直後で見る。保存した直後だと、印が ☆ に変わるだけで消えてしまい、場所の分を見ていない
    await click(A); await shouldSay(A, removedText, "場所を変える前");
    const box = await A.locator("#map").boundingBox(), y = box.y + box.height * .3, x = box.x + box.width / 2;
    await A.mouse.move(x, y); await A.mouse.down(); await A.mouse.move(x - 150, y, { steps: 6 }); await A.mouse.up();
    await waitFor(A, () => !document.getElementById("did").textContent, "場所を変えたあと、1 行が消えること");
    return "どれも消える";
  }],
  ["印がはねるのは、保存したときだけ。「動きを減らす」の人には、ボタンは何も動かない", async ({ map, waitForMark, click }) => {
    const A = await map("豊洲"), B = await map("豊洲");
    for (const page of [A, B]) { await withMotion(page); await page.evaluate(() => { const real = window.Element.prototype.animate; window.hopCount = 0; window.Element.prototype.animate = function (...given) { window.hopCount++; return real.apply(this, given); }; }); }
    const expectHops = async (page, count, when) => { const now = await page.evaluate(() => window.hopCount); must(now === count, `${when}: はねた数が ${now}（${count} のはず）`); };
    await click(A); await waitForMark(B, true, "A で保存した"); await expectHops(A, 1, "保存した"); await expectHops(B, 0, "ほかのタブで保存された");
    await click(A); await waitForMark(B, false, "A で外した"); await expectHops(A, 1, "外した");
    await A.locator("#did button").click(); await waitForMark(B, true, "A で元に戻した"); await expectHops(A, 1, "元に戻した");
    // 待っている印は、回り続ける。動きを減らすと、それも、はねるのも、重ねた色の移り変わりも無くなる
    const isMoving = () => A.evaluate(() => document.getAnimations().some(({ effect }) => effect.target.closest(".button")));
    await A.evaluate(() => { document.getElementById("save").dataset.busy = ""; });
    must(await isMoving(), "待っている印が回っていない（この検査が何も見ていない）");
    await A.emulateMedia({ reducedMotion: "reduce" }); 
    await waitFor(A, () => !document.getAnimations().some(({ effect }) => effect.target.closest(".button")), "動きを減らしたあと、ボタンの動きがどれも止まること");   // 替える前に始まった色の移り変わりは、終わるまで待つ
    await click(A); await click(A); await A.locator("#save").hover();
    must(!await isMoving(), "「動きを減らす」なのに、動いている"); await expectHops(A, 1, "動きを減らして保存した");
    return "保存で 1 度だけ・外す、元に戻す、ほかのタブでは、はねない";
  }],
  ["控えを変えるときに例外が出ても、押せないまま残らない（保存・元に戻す・受け取り）", async ({ open, map, sameItem, deposit }) => {
    // 次の 1 回だけ、控えに書く字を作るときに投げる。投げたことは、受け手の無い失敗として届く。
    //   差し込むのは、ブラウザの部品。画面がどの部品のどの名で書いても届く。場所の並びのほかの字は、本物が作る
    const throwOnce = (t) => t.evaluate(() => {
      window.threw = false;
      addEventListener("unhandledrejection", (e) => { if (e.reason?.message === "わざと") { e.preventDefault(); window.threw = true; } }, { once: true });
      const real = JSON.stringify;
      JSON.stringify = (value, ...rest) => {
        if (!Array.isArray(value) || !value.some((r) => r?.lat && r.lon)) return real(value, ...rest);
        JSON.stringify = real;
        throw new Error("わざと");
      };
    });
    const threw = (t, step) => waitFor(t, () => window.threw, `わざと投げた例外（${step}）`);
    const A = await map("豊洲"), B = await open("/take"), code = await deposit(B, [toPoint("春日部")]);
    await throwOnce(A); await A.locator("#save").click(); await threw(A, "保存");
    await shouldSay(A, { text: "", button: "", mark: "☆ 保存" }, "保存で例外が出た");
    await A.locator("#save").click(); await waitForWrite(A); await shouldSay(A, doneText, "もう一度、保存を押した");
    await A.locator("#save").click(); await waitForWrite(A);
    await throwOnce(A); await A.locator("#did button").click(); await threw(A, "元に戻す");
    await shouldSay(A, removedText, "元に戻すで例外が出た");
    await A.locator("#did button").click(); await waitForWrite(A); await shouldSay(A, { text: "", mark: "★ 保存" }, "もう一度、元に戻すを押した");
    await throwOnce(B); await B.locator("#recvIn").fill(code); await B.locator("#recvGo").click(); await threw(B, "受け取り");
    must(await B.locator("#recvGo").isEnabled(), "受け取りで例外が出たら、「受け取る」が押せないまま残った");
    await B.locator("#recvGo").click(); await B.waitForURL(/\/saved/);
    await sameItem(B, ["浦安", "春日部", "豊洲"], "もう一度、受け取った");
    return "3 つとも、もう一度押せばできる";
  }],
]) CASES.push({
  name: `${name}（保存の 1 行）`, path: "/about", origin: NEXT_BASE, viewport: SP,
  check: (page) => viewInTab(page, inspect, opts),
});

// 1 行とボタンの形。字を 2 倍にしても押せて、切れず、横にはみ出さない。
for (const [width, height, fontScale] of [[320, 640, 1], [390, 844, 1], [1280, 800, 1], [320, 640, 2], [390, 844, 2], [1280, 800, 2]]) CASES.push({
  name: `保存の 1 行とボタンが、切れず、重ならず、44px を割らない（${width}px${fontScale > 1 ? "・字 200%" : ""}）`,
  path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport: { width: width, height: height },
  async check(page) {
    await waitAnswer(page);
    if (fontScale > 1) await page.evaluate((b) => { document.documentElement.style.fontSize = `${b * 100}%`; }, fontScale);
    const measure = (caseName, path) => page.evaluate(({ caseName, path, fontScale }) => {
      const offenders = [], sheet = document.getElementById("card").getBoundingClientRect();
      const isVisible = (e) => e?.checkVisibility();
      const target = [["保存", "#save"], ["この場所を共有", "#share"], ["くわしく", ".act__deep"], ["1 行の口", ".did .notice__action"]]
        .map(([n, s]) => [n, document.querySelector(s)]).filter(([, e]) => isVisible(e)).map(([n, e]) => [n, e, e.getBoundingClientRect()]);
      for (const [n, e, r] of target) {
        if (r.height < 44 || r.width < 44) offenders.push(`${n}が ${r.width}x${r.height}`);
        if (r.left < sheet.left || r.right > sheet.right || e.scrollWidth > e.clientWidth + 1) offenders.push(`${n}がはみ出す・切れる`);
        for (const [m, , q] of target) if (m > n && r.left < q.right - 1 && q.left < r.right - 1 && r.top < q.bottom - 1 && q.top < r.bottom - 1) offenders.push(`${n}と${m}が重なる`);
      }
      if (document.documentElement.scrollWidth > innerWidth) offenders.push("横にはみ出す");
      const didLine = document.getElementById("did"), oneLine = didLine.getBoundingClientRect();
      // 押した結果が見えないと、保存できたか分からない。答えの段と、下の帯の外に出す
      const band = document.querySelector(".tabs"), isNarrow = getComputedStyle(band).position === "fixed", bottom = isNarrow ? band.getBoundingClientRect().top : innerHeight;
      if (path !== null && (oneLine.top < 0 || oneLine.bottom > bottom + 1 || oneLine.height < 10)) offenders.push(`1 行が画面に見えていない（${oneLine.top | 0}〜${oneLine.bottom | 0} ／ ${bottom | 0}）`);
      if (path !== null && isNarrow && oneLine.bottom > sheet.top + 1) offenders.push("1 行が、答えの段に重なる");
      // 狭い幅では浮いた保存の左に並ぶので、画面の幅と書体によって「した」と「見る」で 2 段になる。それぞれの字の途中では折らない
      const textBoxes = (e) => { const q = document.createRange(); q.selectNodeContents(e); return [...q.getClientRects()]; };
      const lines = (e) => new Set(textBoxes(e).map((r) => Math.round(r.top))).size;
      if (fontScale === 1 && ((!isNarrow && oneLine.height > 45) || [...didLine.children].some((e) => lines(e) > 1))) offenders.push(`1 行が折れている（${oneLine.height}px）`);
      const frame = { left: Math.max(oneLine.left, 0), right: Math.min(oneLine.right, innerWidth), top: oneLine.top, bottom: oneLine.bottom };
      if (textBoxes(didLine).some((r) => r.left < frame.left - 1 || r.right > frame.right + 1 || r.top < frame.top - 1 || r.bottom > frame.bottom + 1)) offenders.push("1 行の字が切れる");
      const save = document.getElementById("save").getBoundingClientRect();
      if (path !== null && oneLine.left < save.right - 1 && save.left < oneLine.right - 1 && oneLine.top < save.bottom - 1 && save.top < oneLine.bottom - 1) offenders.push("1 行が、保存に重なる");
      const button = document.querySelector(".did .notice__action");
      if (path !== null && !!isVisible(button) !== path) offenders.push(`1 行の口が${path ? "出ていない" : "出ている"}`);
      return offenders.length ? `${caseName}: ${offenders.join("・")}` : "";
    }, { caseName, path, fontScale });
    const actual = [await measure("押す前", null)];
    await page.locator("#save").click(); await waitForWrite(page);
    // 広い幅は、保存した場所の一覧への道を持たない（docs/adr/0077）
    actual.push(await measure("保存した", width < 700));
    await page.locator("#save").click(); await waitForWrite(page); actual.push(await measure("外した", true));
    must(!actual.some(Boolean), actual.filter(Boolean).join(" ／ "));
    return "押す前・保存した・外したの 3 とおり";
  },
});

// 境目の 1 行と色の一覧は、保存したあとに届くことがある。届くと、1 行の上が伸びる。
//   1 行は、3 つのボタンと一緒に板の下の端に留まる（top-wide.css）。上が伸びても、送っても、見えたまま。
//   返事を止めておき、保存のあとに放して、その順を必ず作る。色の一覧が出る「土地」で見る。
for (const [caseName, height, scrollAway] of [
  ["保存の 1 行は、境目と色の一覧があとから届いても、画面の外へ押し出されない", 800, false],
  ["保存したあとに人が板を送ったら、境目と色の一覧が届いても、板の送りを動かさない", 600, true],   // 板の中身が入りきらない高さ
]) CASES.push({
  name: `${caseName}（1280×${height}・字 200%）`, path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport: { width: 1280, height },
  async setup(page) {
    // 足元の 1 枚だけ先に返す。答えはそれで出て、境目と色は残りを待つ
    const held = [];
    page.releaseTiles = async () => { page.isReleased = true; for (const r of held.splice(0)) await r.fallback(); };
    await page.route(/experimental_landformclassification1\//, (r) =>
      page.isReleased || r.request().url().includes("/16/58217/25812.") ? r.fallback() : void held.push(r));
  },
  async check(page) {
    await page.evaluate(() => { document.documentElement.style.fontSize = "200%"; });
    await waitAnswer(page); await page.locator('#modes [data-mode="land"]').click();
    // 1 行は、書けてから出る。書く順番を先に取っておき、押したあとに譲る
    await page.evaluate((k) => new Promise((held) => { navigator.locks.request(k, () => new Promise((ok) => { window.releaseWrite = ok; held(); })); }), SAVED_KEY);
    await page.locator("#save").click();
    must(await page.locator("#did").textContent() === "", "書ける前に、保存の 1 行が出た");
    await page.evaluate(() => window.releaseWrite()); await waitForWrite(page);
    const measure = () => page.evaluate(() => {
      const card = document.getElementById("card"), line = document.getElementById("did").getBoundingClientRect(), box = card.getBoundingClientRect();
      return { isVisible: line.height > 10 && line.top >= box.top - 1 && line.bottom <= Math.min(box.bottom, innerHeight) + 1,
        top: Math.round(line.top), bottom: Math.round(line.bottom), scrollTop: Math.round(card.scrollTop), scrollHeight: card.scrollHeight };
    });
    const late = () => !document.getElementById("edge").hidden && document.querySelectorAll("#legend li").length > 0;
    must(!await page.evaluate(() => !document.getElementById("edge").hidden || document.querySelectorAll("#legend li").length > 0), "境目か色が、保存の前に届いている（この検査が何も見ていない）");
    // 下に留まっていなければ、押すために板を送ることになる。送ったあとは、上が伸びてもブラウザが位置を保つので、押し出されるかが分からない
    const saved = await measure();
    must(saved.isVisible && saved.scrollTop === 0, `板がいちばん上のままで、保存が押せて 1 行が見える、になっていない: ${JSON.stringify(saved)}`);
    if (scrollAway) {
      await page.locator("#gloss").hover(); await page.mouse.wheel(0, 5000);
      await waitFor(page, () => document.getElementById("card").scrollTop > 0, "板を下へ送ること");
      await page.mouse.wheel(0, -5000);
      await waitFor(page, () => document.getElementById("card").scrollTop === 0, "板をいちばん上まで送ること");
      must((await measure()).isVisible, "上まで送ったら、1 行が見えなくなった");
    }
    const before = await measure();
    // 書き換わった直後にも測る。描くまで待つと、そのあいだのずれを見逃す
    await page.evaluate(() => {
      window.pushedOut = [];
      const record = new MutationObserver(() => { const y = document.getElementById("did").getBoundingClientRect().bottom; if (y > innerHeight + 1) window.pushedOut.push(Math.round(y)); });
      for (const id of ["edge", "legend"]) record.observe(document.getElementById(id), { childList: true, characterData: true, attributes: true, subtree: true });
    });
    await page.releaseTiles();
    await waitFor(page, late, "境目と色の一覧");
    await page.evaluate(() => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok))));
    const after = await measure();
    must(after.scrollHeight > before.scrollHeight, `板の中身が伸びていない（この検査が何も見ていない）: ${JSON.stringify({ before, after })}`);
    if (scrollAway) must(after.scrollTop === 0, `人が送ったあとに、板が動いた: ${JSON.stringify({ before, after })}`);
    must(after.isVisible && !(await page.evaluate(() => window.pushedOut)).length, `1 行が画面の外へ出た: ${JSON.stringify({ before, after, pushedOut: await page.evaluate(() => window.pushedOut) })}`);
    return `${before.scrollHeight} → ${after.scrollHeight}px・送り ${after.scrollTop}`;
  },
});

// スマホでは、土地の区分が無い所も、読めない所も保存できる。そのときは、何も付けない。
{
  const listSaved = (page) => page.evaluate(() => KonjakuSaved.load(localStorage).list);
  const isAt = (r, ll) => isSamePlace(r, { lat: Number(ll.slice(3).split(",")[0]), lon: Number(ll.split(",")[1]) });
  const press = async (page) => { await page.locator("#save").click(); await waitForWrite(page); };
  // 区分の返事を、この検査が決める。answer は "none"（404）・"unread"（切れる）・"real"
  const controlGround = async (page) => {
    page.ground = { answer: "real" };
    await page.route(/experimental_landformclassification/, (r) => {
      if (page.ground.answer === "none") return r.fulfill({ status: 404, headers: { "access-control-allow-origin": "*" }, body: "" });
      return page.ground.answer === "unread" ? r.abort() : r.fallback();
    });
    await page.route(/LonLatToAddress/, (r) => r.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: "{}" }));   // 町の名前は取れない
  };
  // 土地の区分の返事が済んだ。見出しの字は見ない（明治期の答えが出ることがある）。説明を開くボタンは、済むと出る
  const waitSettled = (page) => waitFor(page, () => !document.getElementById("tall").hidden && document.getElementById("gloss").textContent !== KonjakuAnswer.MAP.loading, "区分の返事");
  const start = { path: "/about", origin: NEXT_BASE, viewport: { width: 390, height: 700 }, setup: controlGround };
  for (const [answer, label] of [["none", "無い"], ["unread", "読めない"]]) CASES.push({
    ...start, name: `土地の区分が${label}場所も保存でき、一覧から地図で開ける`,
    async check(page) {
      page.ground.answer = answer;
      await page.goto(`${NEXT_BASE}/?${TOYOSU}`, { waitUntil: "domcontentloaded" });
      await waitSettled(page);
      must(!await page.locator("#share").isVisible(), "区分が読めているか、共有のボタンの出し方が変わった");
      await press(page); await page.waitForTimeout(800);
      const list = await listSaved(page);
      must(list.length === 1 && isAt(list[0], TOYOSU) && !list[0].value && !list[0].gloss, `控えが違う: ${JSON.stringify(list)}`);
      await page.goto(`${NEXT_BASE}/saved`, { waitUntil: "domcontentloaded" });
      const row = page.locator(".list__a"); await row.waitFor();
      must(await row.locator(".list__name").textContent() === await page.evaluate(() => KonjakuAnswer.WHERE.map), "町の名前が取れない行の字が違う");
      await row.click(); await page.waitForURL((u) => u.pathname === "/"); await waitAnswer(page);
      must(isAt(await belowMark(page), TOYOSU) && await page.locator("#save").getAttribute("aria-pressed") === "true", "一覧から、保存した場所が開かない");
      return JSON.stringify(list[0]);
    },
  });
  CASES.push({
    ...start, name: "90m 離れた 2 件の中ほどで ★ を押すと、近いほうだけ外れ、「外しました」の行が残り、元に戻せる",
    async check(page) {
      const [lat, lon] = TOYOSU.slice(3).split(",").map(Number), north = (m) => lat + m / 111320;
      // 遠いほうを先に並べる。先に見つけたほうを外すと、落ちる
      const places = [{ lon, lat: north(-46), name: "遠いほう", value: "台地", at: 2 }, { lon, lat: north(44), name: "近いほう", value: "台地", at: 1 }];
      await page.goto(`${NEXT_BASE}/about`, { waitUntil: "domcontentloaded" });
      await page.evaluate((list) => localStorage.setItem("konjaku-next-saved-v1", JSON.stringify(list)), places);
      await page.goto(`${NEXT_BASE}/?${TOYOSU}`, { waitUntil: "domcontentloaded" }); await waitAnswer(page);
      const names = async () => (await listSaved(page)).map((r) => r.name).join();
      const isSaved = async () => await page.locator("#save").getAttribute("aria-pressed") === "true";
      must(await isSaved() && await names() === "遠いほう,近いほう", "2 件の中ほどに立っていない（この検査が何も見ていない）");
      await press(page); await page.waitForTimeout(500);
      must(await names() === "遠いほう", `近いほうだけが外れていない: ${await names()}`);
      const said = await page.locator("#did").innerText();
      must(said.includes("外しました"), `もう 1 件が近くに在ると、外した知らせがすぐ消える: 「${said}」`);
      must(await isSaved(), "まだ 1 件が近くに在るのに、★ が消えた");
      await page.locator("#did button").click(); await waitForWrite(page); await page.waitForTimeout(300);
      must(await names() === "遠いほう,近いほう" && await page.locator("#did").innerText() === "", `元に戻らない: ${await names()}`);
      return "外して、戻して、2 件";
    },
  });
}
// 保存した直後の 1 行は、見かたを替えたら消す。残すと、いちばん小さい画面で答えの段が帯の下へ押し出される。
CASES.push({
  name: "保存した直後に見かたを替えると、1 行が消えて、出典と保存が押せる（320×568・字 200%）",
  path: "/about", origin: NEXT_BASE, viewport: SP,
  check: () => changeText(2, { width: 320, height: 568 }, async (page) => {
    await page.goto(`${NEXT_BASE}/?${KASUKABE}`, { waitUntil: "domcontentloaded" });
    await waitAnswer(page); await waitEras(page);
    const actual = [];
    for (const [m, name] of [["land", "土地"], ["meiji", "明治期"], ["photo", "写真"], ["near", "近く"]]) {
      await pressSeat(page, "map", "地図");
      const press = () => page.evaluate(() => document.getElementById("save").click()).then(() => waitForWrite(page));
      if (await page.evaluate(() => document.getElementById("save").getAttribute("aria-pressed") === "true")) await press();
      await press();
      const saidText = await page.locator("#did").innerText();
      must(/保存しました/.test(saidText), `保存した直後の 1 行が出ていない（この検査が何も見ていない）: ${saidText}`);
      await pressSeat(page, m, name);
      await page.waitForTimeout(400);
      const r = await page.evaluate(() => ({ rows: document.getElementById("did").innerText, offenders: [".attrib__btn", "#save"].filter((s) => { const e = document.querySelector(s), b = e.getBoundingClientRect();
        return !e.contains(document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2)); }) }));
      must(!r.rows && !r.offenders.length, `「${name}」へ替えたあと: 1 行「${r.rows}」・押せない ${r.offenders}`);
      actual.push(name);
    }
    // 外したときの「元に戻す」は、替えても残す
    await page.evaluate(() => document.getElementById("save").click()); await waitForWrite(page);
    await pressSeat(page, "map", "地図");
    must(await page.locator("#did button").count() === 1, "見かたを替えたら、「元に戻す」が消えた");
    return `${actual.join("・")} のどれへ替えても押せる`;
  }),
});
for (const height of [568, 640]) CASES.push({
  name: `保存した直後の 1 行が、「ここ」の印に掛からない（320×${height}・字 200%）`,
  path: "/about", origin: NEXT_BASE, viewport: SP,
  check: () => changeText(2, { width: 320, height }, async (page) => {
    await page.goto(`${NEXT_BASE}/?${KASUKABE}`, { waitUntil: "domcontentloaded" });
    await waitAnswer(page); await waitEras(page);
    const gaps = [];
    const readLayout = () => page.evaluate(() => ({ bar: getComputedStyle(document.getElementById("bar")).visibility, card: Math.round(document.getElementById("card").getBoundingClientRect().top) }));
    const before = JSON.stringify(await readLayout());
    for (const [m, modeName] of [["map", "地図"], ["land", "土地"], ["meiji", "明治期"], ["photo", "写真"], ["near", "近く"]]) {
      await pressSeat(page, m, modeName); await page.waitForTimeout(400);
      // 書き終わるまでは次の押しを受けないので、1 回ずつ待つ
      const press = () => page.evaluate(() => document.getElementById("save").click()).then(() => waitForWrite(page));
      if (await page.locator("#save").getAttribute("aria-pressed") === "true") await press();
      await press();
      await page.waitForTimeout(300);
      const r = await page.evaluate(() => { const box = (s) => document.querySelector(s).getBoundingClientRect(), bar = document.getElementById("bar");
        const top = getComputedStyle(bar).visibility === "visible" ? bar.getBoundingClientRect().bottom : box(".brand").bottom;
        return { text: document.getElementById("did").innerText, below: box("#did").top - box(".me").bottom, above: box(".me-label").top - top, card: box(".tabs").top - box("#card").top }; });
      must(/保存しました/.test(r.text), `「${modeName}」: 保存した直後の 1 行が出ていない（この検査が何も見ていない）: ${r.text}`);
      // 色の説明が出る 2 つは、いちばん低い画面では、印・説明・出典で高さを使い切る。答えは、見かたを替えるか地図を動かすと戻る
      const hasLegend = height === 568 && (m === "land" || m === "meiji");
      must(r.below >= 0 && r.above >= 0 && (hasLegend || r.card > 20), `「${modeName}」: 「ここ」が隠れるか、答えの段が帯の下に入る: ${JSON.stringify(r)}`);
      gaps.push(`${modeName} ${r.below.toFixed()}px`);
    }
    await pressSeat(page, "map", "地図"); await page.waitForTimeout(400);
    const after = JSON.stringify(await readLayout());
    must(before.includes('"visible"') && after === before, `1 行が消えても、検索欄か答えの段が元に戻らない: ${before} → ${after}`);
    return `印の下の空き: ${gaps.join("・")}`;
  }),
});

const SAVED_AT = { lat: 35.6553, lon: 139.9 }, HELD_LAND = { artificialLandform: "absent", coarseLandform: "absent", landform: LANDFORM.terrace, landCover: LAND_COVER.paddy, photos: "absent", elevation: 3 };
const HELD_PLACES = [createPlace("はじめの場所", "35.6553,139.7967", HELD_LAND), createPlace("いまいる場所", `${SAVED_AT.lat},${SAVED_AT.lon}`, HELD_LAND)];
CASES.push(withFakeLand({ places: HELD_PLACES, townName: "豊洲三丁目" }, {
  name: "保存: 保存のボタンが隠れているあいだに、ほかのタブで外されると、「保存しました」はすぐ消える", path: "/about", origin: NEXT_BASE, viewport: PC,
  async check(page, _requests, replies) {
    const save = page.locator("#save"), said = () => page.evaluate(() => document.getElementById("did").textContent);
    await page.goto(`${NEXT_BASE}/`, { waitUntil: "domcontentloaded" }); await save.waitFor(); await replies.waitForEnd();
    await save.evaluate((e) => e.click()); await waitForWrite(page);
    await page.setViewportSize(SP); await page.waitForFunction(() => document.getElementById("save").hidden);   // 見えないだけでは、画面がまだ幅の替わりを受けていないことがある
    must(/保存しました/.test(await said()), "ボタンが隠れる前に、1 行が消えた（この検査が何も見ていない）");
    await page.evaluate((key) => { localStorage.setItem(key, "[]"); dispatchEvent(new StorageEvent("storage", { key })); }, SAVED_KEY);
    must(await said() === "", `外されたのに、残っている: ${await said()}`);
    return "1 行も、いまの控えのとおり";
  },
}));

// 置き場そのものに触れない端末（ブラウザの設定など）。控えは作り物にせず、本物の口に、触れない置き場を渡す。口の返しが替わると、言うことも替わるので、つないで見る
CASES.push(withFakeLand({ places: HELD_PLACES, townName: "豊洲三丁目" }, {
  name: "保存: 置き場に触れない端末では、「この端末に保存できませんでした」と言い、印は付かない",
  path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport: SP,
  setup: (page) => page.addInitScript(() => Object.defineProperty(window, "localStorage", { get() { throw new DOMException("使えない（わざと）", "SecurityError"); } })),
  async check(page, _requests, replies) {
    await waitAnswer(page); await replies.waitForEnd();
    must(await page.evaluate(() => { try { return !window.localStorage; } catch { return true; } }), "置き場に触れる（この検査が何も見ていない）");
    await page.locator("#save").click(); await replies.waitForEnd();
    const { said, isMarked } = await page.evaluate(() => ({ said: document.getElementById("did").textContent, isMarked: document.getElementById("save").getAttribute("aria-pressed") === "true" }));
    must(said === "この端末に保存できませんでした", `保存できなかったと言っていない: 「${said}」`);
    must(!isMarked, "保存できていないのに、「保存ずみ」と出ている");
    return said;
  },
}));

// 「保存」を押したときの動き。ここで見るのは 3 つ: 印が替わった姿には、もう知らせの 1 行が出ている／押して替わった印が、前の印へ戻らない／「保存」のボタンは、1 度出たら消えない。
//   終わりを待ってから読むと、遅れて出る形も、いったん戻る形も見えない。描かれるたびの姿を控えて、1 つずつに当てる
//   時間は見ない。印も 1 行も、そろって遅れる形は、ここでは見えない
// 画面の読み方（画面の中で動く）。印は、読み上げの印と、目に見える ★／☆ の両方。1 行は、目に見えている字だけ
const readSaving = () => {
  const save = document.getElementById("save"), star = document.getElementById("saveMark"), did = document.getElementById("did");
  if (!save || !star || !did) return { isBlank: true };
  const isSeen = (element) => element.checkVisibility({ visibilityProperty: true });
  return { isShown: isSeen(save) && save.getBoundingClientRect().height > 0, mark: `${save.getAttribute("aria-pressed")}${star.textContent.trim()}`, said: isSeen(did) ? did.innerText.trim() : "" };
};
// 操作
const openToSave = async (page, replies) => { await page.goto(`${NEXT_BASE}/?${TOYOSU}`, { waitUntil: "domcontentloaded" }); await page.locator("#save").waitFor(); await replies.waitForEnd(); };
const pressSave = async (page) => { await page.locator("#save").click(); await waitForWrite(page); };
// 確かめたいこと。どれも、途中の姿の 1 つずつに当てる。前の姿を覚えるので、見るたびに作る
const staysShown = () => onceShown((r) => r.isShown, (r) => r.isBlank || !r.isShown);
const marksOnce = (from, to) => onceShown((r) => r.mark === to, (r) => r.mark === from);
const saysOnce = (isBefore, isAfter) => onceShown((r) => isAfter(r.said), (r) => isBefore(r.said));
CASES.push(withFakeLand({ places: HELD_PLACES, townName: "豊洲三丁目" }, {
  name: "保存: 押すと、印が替わった姿にはもう知らせの 1 行が出ていて、替わった印は前へ戻らず、ボタンは 1 度出たら消えない",
  path: "/about", origin: NEXT_BASE, viewport: SP,
  async check(page, _requests, replies) {
    const drawn = await watchDrawn(page, readSaving), stays = staysShown();
    await openToSave(page, replies);
    await drawn.check("開いたとき", (r) => stays(r) && (!r.isShown || (r.mark === "false☆" && r.said === "")));
    let lastSaid = "";
    for (const [label, from, to, word] of [["保存した", "false☆", "true★", /保存しました/], ["外した", "true★", "false☆", /外しました/]]) {
      const previous = lastSaid, marks = marksOnce(from, to), says = saysOnce((said) => said === previous, (said) => word.test(said));
      await pressSave(page);
      lastSaid = await waitUntil(() => page.evaluate(readSaving).then((r) => r.said ?? ""), (said) => word.test(said), { label: `${label}: 知らせの 1 行` });
      await replies.waitForEnd();
      await drawn.check(label, (r) => [stays(r), marks(r), says(r), r.mark !== to || word.test(r.said)].every(Boolean));
    }
    return "印と 1 行はそろって替わり、印は戻らず、ボタンは出たまま";
  },
}));

// 答えを待つあいだの保存。前の場所の答えが出たままの所で、着くのを待たずに押す。残るのは着く先の場所で、区分は、その場所の物が届いてから付く
const NEXT_LAND = { ...HELD_LAND, landform: LANDFORM.floodPlain, landCover: LAND_COVER.openWater };
CASES.push(...[["スマホ", SP], ["PC", PC]].map(([label, viewport]) => withFakeLand({ places: [HELD_PLACES[0], createPlace("いまいる場所", `${SAVED_AT.lat},${SAVED_AT.lon}`, NEXT_LAND)], savedPlaces: [toPoint("春日部", { value: null })], townName: "豊洲三丁目" }, {
  name: `保存: 次の答えを待つあいだに押すと、着く先の場所だけが残り、区分は届いてから書き足す。印と 1 行は消えない（${label}）`,
  path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport,
  setup: async (page) => { await withMotion(page);
    await page.addInitScript((at) => { navigator.geolocation.getCurrentPosition = (done) => done({ coords: { latitude: at.lat, longitude: at.lon } }); }, SAVED_AT); },
  async check(page, _requests, replies) {
    await waitAnswer(page); await replies.waitForEnd();
    const readGloss = () => page.evaluate(() => document.getElementById("gloss").textContent), previous = await readGloss();
    const landform = replies.hold("landform"), landCover = replies.hold("landCover");
    await page.evaluate(() => { document.getElementById("here").click(); document.getElementById("save").click(); });
    await replies.waitForEnd({ isHeldFine: true });
    must(await readGloss() === previous, "前の答えが出たままになっていない（この検査が何も見ていない）");
    const [first, other, ...rest] = await replies.readSavedPlaces();
    must(!rest.length && isSamePlace(first, SAVED_AT), `着く先の場所が残っていない: ${JSON.stringify([first, other])}`);
    must(!first.value && !first.gloss && !first.meiji, `前の場所の区分が付いた: ${JSON.stringify(first)}`);
    const drawn = await watchDrawn(page, readSaving), isSaid = (r) => r.mark === "true★" && /保存しました/.test(r.said);
    await drawn.check("保存した直後", isSaid);
    landform.release(); landCover.release(); await replies.waitForEnd();
    await drawn.check("答えが届くまでと、そのあと", isSaid);
    must(await readGloss() !== previous, "次の答えが出ていない（この検査が何も見ていない）");
    const [filled, ...others] = await replies.readSavedPlaces();
    must(filled.value === "氾濫平野・海岸平野" && filled.gloss && filled.meiji === "河川・湖沼・海面" && filled.at === first.at, `書き足した控えが違う: ${JSON.stringify(filled)}`);
    must(JSON.stringify(others) === JSON.stringify([other]), `別の場所の控えに書いた: ${JSON.stringify(others)}`);
    return `${filled.value}・${filled.meiji}`;
  },
})));

CASES.push(withFakeLand({ places: createPlace("はじめの場所", "35.6553,139.7967", { ...HELD_LAND, landform: { error: "noConnection" }, landCover: "absent" }), savedPlaces: [], townName: "豊洲三丁目" }, {
  name: "保存: 答えを待つあいだに押し、区分が読めずに終わっても、保存は残り、保存した 1 行も消えない",
  path: "/about", origin: NEXT_BASE, viewport: SP,
  async check(page, _requests, replies) {
    const landform = replies.hold("landform"), isLoading = () => page.evaluate(() => document.getElementById("gloss").textContent === KonjakuAnswer.MAP.loading);
    await page.goto(`${NEXT_BASE}/?${TOYOSU}`, { waitUntil: "domcontentloaded" }); await page.locator("#save").waitFor(); await replies.waitForEnd({ isHeldFine: true });
    must(await isLoading(), "答えを待っていない（この検査が何も見ていない）");
    await page.locator("#save").click(); await replies.waitForEnd({ isHeldFine: true });
    const drawn = await watchDrawn(page, readSaving), isSaid = (r) => r.mark === "true★" && /保存しました/.test(r.said);
    await drawn.check("保存した直後", isSaid);
    landform.release(); await replies.waitForEnd();
    await drawn.check("読めずに終わるまでと、そのあと", isSaid);
    must(!await isLoading() && !await page.locator("#share").isVisible(), "待ったままか、区分が読めている（この検査が何も見ていない）");
    const list = await replies.readSavedPlaces();
    must(list.length === 1 && !list[0].value && !list[0].gloss, `読めなかったのに、分かったように残した: ${JSON.stringify(list)}`);
    return "保存は 1 件・区分は空・1 行も印もそのまま";
  },
}));
