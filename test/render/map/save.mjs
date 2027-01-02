// 地図画面の、保存の検査。保存の 1 行、ボタン、控えへの書き方を見る。
import { NEXT_BASE, must, askLand, replyLandEdge, withMotion } from "../lib.mjs";
import { onceShown, pressSeat, belowMark, answerPlace, isSamePlace, answerCatchesUp } from "../lib-map.mjs";
import { TOYOSU, KASUKABE, SP, waitFor, whenShown, waitAnswer, waitEras, openPage, PC, shouldSay } from "../lib-page.mjs";
import { SAVED_KEY, pointNames, toPoint, waitForWrite, holdTurn, viewInTab, doneText, removedText } from "../lib-saved.mjs";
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
    // **補助データが 1 つ取れないだけで、画面全体を止めない**（コードの決まり）。
    //   **町名は保存の瞬間に地理院へ聞く。****届かないことがある。**
    //   **そのとき保存が失敗したら、散歩中に残せない。**
    // **塞いで確かめる。****「起きにくいから」で通さない**（`change-review` §4）。
    name: "町名が取れなくても、保存は止まらない", path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport: SP,
    setup: (page) => page.route("**://mreversegeocoder.gsi.go.jp/**", (r) => r.abort()),
    async check(page) {
      await waitAnswer(page);
      await waitFor(page, () => !document.getElementById("share").hidden, "判定");
      const dropouts = page.waitForEvent("requestfailed", { predicate: (r) => /mreversegeocoder/.test(r.url()) }).catch(() => null);
      await page.locator("#save").click();
      await waitFor(page,
        () => document.getElementById("save").getAttribute("aria-pressed") === "true", "保存ずみ");
      must(await dropouts, "町名を聞いていない（この検査が何も見ていない）");
      await page.waitForTimeout(100);
      const r = await page.evaluate(() => {
        const cache = JSON.parse(localStorage.getItem("konjaku-next-saved-v1") ?? "[]");
        return { total: cache.length, name: cache[0]?.name ?? null,
                 coordinates: Number.isFinite(cache[0]?.lon) && Number.isFinite(cache[0]?.lat),
                 description: cache[0]?.gloss ?? null };
      });
      must(r.total === 1, `町名が取れないと保存できなくなっている（控え ${r.total} 件）`);
      must(r.coordinates, "控えに座標が無い（⚠ 戻れない）");
      must(r.name === null, `町名が取れていないのに、名前が入っている: ${r.name}`);
      must(r.description, "説明文まで落ちている（⚠ 町名とは別の出典なのに）");
      // **一覧は画面になった**（2026-09-01）。**地図の上の板は無い。**
      await page.goto(`${NEXT_BASE}/saved.html`, { waitUntil: "domcontentloaded" });
      await page.waitForTimeout(400);
      const row = await page.evaluate(() =>
        document.querySelector("#listItems li").textContent.trim());
      // **「取れませんでした」と書かない。****こちらの都合を、相手の都合のように言わない**（掟 §4-1）
      must(/地図から選んだ場所/.test(row), `名前が無いときの言い方が違う: ${row}`);
      must(!/取得|失敗|エラー|できません/.test(row), `一覧に、こちらの都合を書いている: ${row}`);
      return `控え 1 件・名前は null・座標は在る・一覧は「地図から選んだ場所」`;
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

  {
    // **押した瞬間に、端末へ書く。****町名を待たない。**
    //   **散歩中は、押してすぐ画面を閉じる**（`docs/adr/0064`）。
    //   **前は町名の応答を待ってから書いていた。**待つあいだ、書き込みも描き直しも 0 回。
    //   **上の「町名が取れなくても」は すぐ断るので、これを見逃していた**
    //     （断られると待ちが一瞬で終わる。**黙って待たされる**ときだけ起きる）。
    // **町名は返さずに止めておき、見終わってから返す。**
    //   **待つのは 2 秒だけ**（町名の打ち切りは 8 秒。30 秒待つと、打ち切りのあとの書き込みで通ってしまう）。
    name: "保存は町名を待たずに、押した瞬間に端末へ書く", path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport: SP,
    setup: (page) => {
      page.__replyTownName = null;
      const stopper = new Promise((r) => { page.__replyTownName = r; });
      return page.route("**://mreversegeocoder.gsi.go.jp/**", async (r) => {
        await stopper;
        await r.fulfill({ contentType: "application/json",
          body: JSON.stringify({ results: { muniCd: "", lv01Nm: "検査の町" } }) }).catch(() => {});
      });
    },
    async check(page) {
      await waitAnswer(page);
      await waitFor(page, () => !document.getElementById("share").hidden, "判定");
      await page.locator("#save").click();
      const cacheCount = () => page.evaluate(() =>
        JSON.parse(localStorage.getItem("konjaku-next-saved-v1") ?? "[]").length);
      await page.waitForFunction(
        () => document.getElementById("save").getAttribute("aria-pressed") === "true", null, { timeout: 2000 })
        .catch(() => { throw new Error("⚠ 町名を待つあいだ「保存ずみ」にならない（⚠ 押してすぐ閉じると、⚠ 残ったか分からない）"); });
      const whileWaiting = await cacheCount();
      must(whileWaiting === 1, `⚠ 町名を待つあいだ、⚠ 端末に書かれていない（控え ${whileWaiting} 件）`);
      // **町名を返す。****あとから名前が埋まること**まで見る（書く順を変えて、埋める側を落とさない）
      page.__replyTownName();
      await waitFor(page, () =>
        JSON.parse(localStorage.getItem("konjaku-next-saved-v1") ?? "[]")[0]?.name === "検査の町", "あとから埋まる町名");
      must(await cacheCount() === 1, "町名を埋めたら、控えが増えた（⚠ 1 件のはず）");
      return `待つあいだ: 保存ずみ・控え 1 件 ／ 町名を返したあと: 名前が埋まる`;
    },
  },
);

CASES.push({
  // **市区町村の表は、保存の瞬間に 1 回だけ読む。**
  //   **補助データが 1 つ取れないだけで、保存を止めない**（コードの決まり）。
  name: "市区町村の表を読めなくても、⚠ 保存は止まらない",
  path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport: SP,
  // 町名の返事は手元で返す。返事が無いと、表を読みに行く所まで進まない
  setup: async (page) => {
    await page.route("**/data/muni.json", (r) => r.abort());
    await page.route("**://mreversegeocoder.gsi.go.jp/**", (r) => r.fulfill({ status: 200, contentType: "application/json",
      headers: { "access-control-allow-origin": "*" }, body: JSON.stringify({ results: { muniCd: "13108", lv01Nm: "豊洲三丁目" } }) }));
  },
  async check(page) {
    await waitAnswer(page);
    await waitFor(page, () => !document.getElementById("share").hidden, "判定");
    const dropouts = page.waitForEvent("requestfailed", { predicate: (r) => /muni\.json/.test(r.url()) }).catch(() => null);
    await page.locator("#save").click();
    await waitFor(page,
      () => document.getElementById("save").getAttribute("aria-pressed") === "true", "保存ずみ");
    must(await dropouts, "市区町村の表を読みに行っていない（この検査が何も見ていない）");
    await page.waitForTimeout(100);
    const r = await page.evaluate(() => {
      const cache = JSON.parse(localStorage.getItem("konjaku-next-saved-v1") ?? "[]");
      return { total: cache.length, name: cache[0]?.name ?? null,
               coordinates: Number.isFinite(cache[0]?.lon) && Number.isFinite(cache[0]?.lat) };
    });
    must(r.total === 1, `表が読めないと保存できなくなっている（控え ${r.total} 件）`);
    must(r.coordinates, "控えに座標が無い（⚠ 戻れない）");
    return `控え 1 件・名前は ${r.name === null ? "null" : `「${r.name}」`}・座標は在る`;
  },
});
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
  ["外しているあいだに届いた町名も、元に戻すと残る", async ({ map, load: read, stopped }) => {
    const A = await map("豊洲");
    stopped.stop();
    await A.locator("#save").click(); await waitForWrite(A); await stopped.asked;
    await A.locator("#save").click(); await waitForWrite(A); await shouldSay(A, removedText, "外した");
    await A.evaluate(() => { window.townNameLoaded = false; });
    stopped.letGo(); await A.waitForFunction(() => window.townNameLoaded);
    must((await read(A)).length === 1, "届いた町名が、外した場所を戻した");
    await A.locator("#did button").click(); await waitForWrite(A);
    const placeName = (await read(A))[0].name;
    must(placeName && placeName !== "浦安", `戻した場所に町名が無い: ${placeName}`);
    return `「${placeName}」が残る`;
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
  ["順番を待つあいだに続けて押しても、効くのは初めの 1 回だけ", async ({ map, load: read }) => {
    const A = await map("豊洲"), original = await read(A);
    // 順番を持ったまま、続けて押す。放すのは押し終えてから
    const pressWhileWaiting = async (...selectors) => {
      await A.evaluate(([k, list]) => navigator.locks.request(k, () => { for (const s of list) document.querySelector(s).click(); }), [SAVED_KEY, selectors]);
      await waitForWrite(A);
    };
    await pressWhileWaiting("#save", "#save");
    await shouldSay(A, removedText, "外すを 2 回");
    must((await read(A)).length === 2, "外すを 2 回押したら、1 件だけ外れていない");
    await pressWhileWaiting("#did button", "#save");
    await shouldSay(A, { text: "", button: "", mark: "★ 保存" }, "元に戻す、保存の順");
    must(JSON.stringify(await read(A)) === JSON.stringify(original), "元に戻したものが、前と違う");
    await pressWhileWaiting("#save");
    await pressWhileWaiting("#save", "#did button");
    await shouldSay(A, doneText, "保存、元に戻すの順");
    must((await read(A)).length === 3 && savedCount(A) === 1, `二重に足したか、数えた: ${(await read(A)).length} 件・${savedCount(A)} 回`);
    return "外す・元に戻す・保存の、どれも 1 回分";
  }, { cached: threeItems }],
  ["順番を待つあいだに場所が変わったら、別の場所の下で「保存しました」と言わない。保存は残る", async ({ map, waitForMark, sameItem }) => {
    const A = await map("豊洲");
    // 移った先の答えが出るまで、書くのを待たせる。2 秒であきらめる時計は止める（遅い機械で、先に「書けない」になる）
    await A.evaluate(() => { const real = globalThis.setTimeout; globalThis.setTimeout = (f, ms, ...rest) => (ms === 2000 ? 0 : real(f, ms, ...rest)); });
    await holdTurn(A);
    await A.locator("#save").click();
    await A.evaluate(([latitude, longitude]) => Object.defineProperty(navigator, "geolocation", { configurable: true,
      value: { getCurrentPosition: (done) => done({ coords: { latitude, longitude } }) } }), pointNames["浦安"]);
    await A.click("#here");
    await waitForMark(A, true, "保存ずみの浦安へ移った");   // 豊洲はまだ書けていない。★ になるのは浦安だけ
    await sameItem(A, ["浦安"], "書く前");
    await A.evaluate(() => window.releaseTurn());
    await A.waitForFunction(() => window.townNameLoaded);   // 町名を聞くのは、書けて、1 行を決めたあと
    await shouldSay(A, { text: "", button: "", mark: "★ 保存" }, "浦安で待っている");
    await sameItem(A, ["浦安", "豊洲"], "書いたあと");
    must(savedCount(A) === 1, "保存として数えていない");
    return "黙って、豊洲は保存ずみ";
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

{
  let hold = null;
  // 動かしてから次の答えが出るまで、カードには前の答えが出ている。その間に保存すると、残るのは印の在る場所。
  //   前の答えの区分は付けない（前の答えに、新しい座標が付いていたことがある）。
  for (const [label, viewport, fromX] of [["スマホ", SP, 330], ["PC", PC, 1000]]) CASES.push({
    name: `次の答えを待っている間に保存すると、印の在る場所が残り、出ている前の答えは付かない（${label}）`,
    path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport,
    setup: async (page) => {
      hold = null;
      await page.route(/experimental_landformclassification/, async (r) => { await hold; await r.fallback(); });
    },
    async check(page) {
      await waitAnswer(page);
      await waitFor(page, () => !document.getElementById("share").hidden, "判定");
      const before = await answerPlace(page);
      let letGo; hold = new Promise((ok) => { letGo = ok; });
      try {
        // **隣のタイルまで動かす**（同じタイルの中だと、取り終えたものですぐ答えが出る）
        for (let i = 0; i < 3; i++) {
          await page.mouse.move(fromX, 200); await page.mouse.down();
          await page.mouse.move(fromX - 290, 200, { steps: 6 }); await page.mouse.up();
        }
        await page.waitForTimeout(600);
        const map = await belowMark(page);
        must(!isSamePlace(map, before), "地図が動いていない（⚠ この検査が何も見ていない）");
        await page.locator("#save").click(); await waitForWrite(page);
        const cache = await page.evaluate(() => KonjakuSaved.load(localStorage).list[0]);
        must(cache, "保存されていない");
        must(isSamePlace(cache, map), `印の在る場所でなく、前の場所が残った: ${JSON.stringify(cache)}`);
        must(!cache.value && !cache.gloss && !cache.meiji, `前の答えに、別の場所の座標が付いた: ${JSON.stringify(cache)}`);
      } finally { letGo(); }
      await answerCatchesUp(page);
      await waitFor(page, () => KonjakuSaved.load(localStorage).list[0]?.value, "あとから届いた区分");
      must(await page.locator("#save").getAttribute("aria-pressed") === "true", "答えが届いたら、★ が消えた");
      return "保存したのは、印の在る場所";
    },
  });
}

// スマホでは、土地の区分が無い所も、読めない所も、答えを待つあいだも保存できる。
//   区分が無い・読めない・届かないときは、何も付けない。
{
  const listSaved = (page) => page.evaluate(() => KonjakuSaved.load(localStorage).list);
  const isAt = (r, ll) => isSamePlace(r, { lat: Number(ll.slice(3).split(",")[0]), lon: Number(ll.split(",")[1]) });
  const press = async (page) => { await page.locator("#save").click(); await waitForWrite(page); };
  // 区分の返事を、この検査が決める。answer は "none"（404）・"unread"（切れる）・"real"。gate が在るあいだは待たせる
  const controlGround = async (page) => {
    page.ground = { answer: "real", gate: null, held: 0 };
    await page.route(/experimental_landformclassification/, async (r) => {
      if (page.ground.gate) { page.ground.held++; await page.ground.gate.promise; }
      if (page.ground.answer === "none") return r.fulfill({ status: 404, headers: { "access-control-allow-origin": "*" }, body: "" });
      return page.ground.answer === "unread" ? r.abort() : r.fallback();
    });
    await page.route(/LonLatToAddress/, (r) => r.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: "{}" }));   // 町の名前は取れない
    page.hold = () => { let open; const promise = new Promise((ok) => { open = ok; }); page.ground.gate = { promise }; return () => { page.ground.gate = null; open(); }; };
  };
  // 土地の区分の返事が済んだ。見出しの字は見ない（明治期の答えが出ることがある）。説明を開くボタンは、済むと出る
  const waitSettled = (page) => waitFor(page, () => !document.getElementById("tall").hidden && document.getElementById("gloss").textContent !== KonjakuAnswer.MAP.loading, "区分の返事");
  const openHeld = async (page) => {
    const release = page.hold();
    await page.goto(`${NEXT_BASE}/?${TOYOSU}`, { waitUntil: "domcontentloaded" });
    await waitFor(page, () => document.getElementById("save").checkVisibility() && document.getElementById("gloss").textContent === KonjakuAnswer.MAP.loading, "答えを待つあいだの保存");
    await waitUntil(() => page.ground.held, (held) => held > 0, { label: "区分の頼みが届いて、返事を待たせている" });   // 答えを待つ画面は、頼みが届く前から出ている
    return release;
  };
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
  CASES.push({
    ...start, name: "動かしてすぐ保存し、すぐまた動かすと、保存した場所の区分は書き足すが、その場所の写真は頼まない",
    async check(page) {
      const asked = [];
      page.on("request", (q) => { const m = q.resourceType() === "fetch" && q.url().match(/\/xyz\/(?:ort_\w+|gazo\d)\/16\/(\d+)\/(\d+)\./); if (m) asked.push(`${m[1]}/${m[2]}`); });
      const tileOf = (point) => page.evaluate((p) => { const { x, y } = Konjaku.tileOf(p, 16); return `${x}/${y}`; }, { lon: point.lon, lat: point.lat });
      // タイル 1 枚（256px）より長く引く。通る 3 か所が、どれも別のタイルになる
      const pull = async () => { await page.mouse.move(340, 200); await page.mouse.down(); await page.mouse.move(50, 200, { steps: 2 }); await page.mouse.up(); };
      await page.goto(`${NEXT_BASE}/?${TOYOSU}`, { waitUntil: "domcontentloaded" }); await waitAnswer(page); await waitEras(page);
      await pull(); await page.evaluate(() => document.getElementById("save").click()); await pull();
      await waitFor(page, () => KonjakuSaved.load(localStorage).list[0]?.value, "あとから届いた区分");
      await waitAnswer(page);
      const last = await tileOf(await belowMark(page)), [saved] = await listSaved(page), savedTile = await tileOf(saved);
      for (let i = 0; i < 50 && !asked.includes(last); i++) await page.waitForTimeout(100);
      must(asked.includes(last) && savedTile !== last, `動かした先の写真を頼んでいない（この検査が何も見ていない）: ${asked}`);
      must(!asked.includes(savedTile), `保存しただけの場所の写真を頼んだ: ${asked}`);
      return `${saved.value}・頼んだ写真 ${asked.length} 枚`;
    },
  });
  CASES.push({
    ...start, name: "答えを待つあいだに保存し、見かたと場所を替えても、区分は保存した場所にだけ書き足す",
    async check(page) {
      // 前から在る、区分の付いていない控え。ここへは書かない
      const other = { lon: 139.7523, lat: 35.9756, name: null, value: null, at: 1 };
      await page.goto(`${NEXT_BASE}/about`, { waitUntil: "domcontentloaded" });
      await page.evaluate((r) => localStorage.setItem("konjaku-next-saved-v1", JSON.stringify([r])), other);
      const release = await openHeld(page);
      await press(page);
      const first = await listSaved(page);
      must(first.length === 2 && isAt(first[0], TOYOSU) && !first[0].value, `先に残した控えが違う: ${JSON.stringify(first)}`);
      await page.evaluate(() => document.querySelector('#modes [data-mode="land"]').click());
      await page.mouse.click(80, 200); await page.waitForTimeout(700);
      must(!isAt(await belowMark(page), TOYOSU), "場所が替わっていない（この検査が何も見ていない）");
      must(await page.locator("#save").getAttribute("aria-pressed") === "false", "替えた先の場所が、保存ずみに見える");
      release();
      await waitFor(page, () => KonjakuSaved.load(localStorage).list[0]?.value, "あとから届いた区分");
      await waitAnswer(page); await page.waitForTimeout(500);
      const list = await listSaved(page), real = (await askLand(page, first[0])).landform.value;
      must(JSON.stringify(list[1]) === JSON.stringify(other), `別の場所の控えに書いた: ${JSON.stringify(list[1])}`);
      must(list.length === 2 && isAt(list[0], TOYOSU) && list[0].value === real && list[0].gloss && list[0].meiji && list[0].at === first[0].at, `書き足した控えが違う（${real}）: ${JSON.stringify(list)}`);
      return `${list[0].value}・${list[0].meiji}`;
    },
  }, {
    ...start, name: "答えを待つあいだに、押した場所を調べ始めるより先に保存しても、前の場所の区分を書かない",
    setup: async (page) => { await withMotion(page); await controlGround(page); },   // すべる途中で保存しても、着く先の場所が残ること
    async check(page) {
      // このあと調べる場所（約 220m 西）の区分は、前の場所と違うものにする。はじめの場所は豊洲
      await replyLandEdge(page, { lat: 35.6553, lon: 139.7967 }, [-100, 0], ["旧水部", "砂州・砂丘"]);
      await page.goto(`${NEXT_BASE}/`, { waitUntil: "domcontentloaded" }); await waitAnswer(page);
      must(isAt(await belowMark(page), TOYOSU), "はじめの場所が、豊洲でない（この検査が何も見ていない）");
      const before = await page.evaluate(() => document.getElementById("gloss").textContent);
      await page.mouse.click(80, 250); await page.evaluate(() => document.getElementById("save").click()); await waitForWrite(page);
      must((await listSaved(page)).length === 1, "押した直後に、保存できない");
      await waitFor(page, () => KonjakuSaved.load(localStorage).list[0].value, "あとから届いた区分");
      const [r] = await listSaved(page), here = await belowMark(page);
      must(r.value === "砂州・砂丘" && isSamePlace(r, here), `前の場所の区分か座標が残った（${before}）: ${JSON.stringify(r)}`);
      return r.value;
    },
  }, {
    ...start, name: "答えが出たあと別の場所を押し、答えを待つあいだに保存すると、印の在る場所が残る。区分は届いてから、その場所のものを書き足す",
    async check(page) {
      await page.goto(`${NEXT_BASE}/?${TOYOSU}`, { waitUntil: "domcontentloaded" }); await waitAnswer(page); await waitSettled(page);
      const see = () => page.evaluate(() => ({ tall: document.getElementById("app").dataset.tall, gloss: document.getElementById("gloss").textContent, star: document.getElementById("save").getAttribute("aria-pressed") }));
      const before = await see(), release = page.hold();
      await page.evaluate(() => sessionStorage.clear());   // さっき調べた控えを使わせない
      await page.mouse.click(80, 200); await page.waitForTimeout(700);
      const here = await belowMark(page), waiting = await see();
      must(page.ground.held > 0 && !isAt(here, TOYOSU) && waiting.tall === "hint" && waiting.gloss === before.gloss, `前の答えを出したまま、待っていない（この検査が何も見ていない）: ${JSON.stringify([before, waiting])}`);
      await press(page);
      const [first, ...rest] = await listSaved(page);
      must(!rest.length && isSamePlace(first, here), `印の在る場所でなく、前の場所が残った: ${JSON.stringify(first)}`);
      must(!first.value && !first.gloss && !first.meiji, `前の場所の区分が付いた: ${JSON.stringify(first)}`);
      const said = await page.locator("#did").innerText();
      must((await see()).star === "true" && said.includes("保存しました"), `保存したのに、★ か 1 行が出ない: ${said}`);
      await page.evaluate(() => { globalThis.stars = []; const save = document.getElementById("save");
        new MutationObserver(() => stars.push(save.getAttribute("aria-pressed"))).observe(save, { attributes: true, attributeFilter: ["aria-pressed"] }); });
      release();
      await waitFor(page, () => KonjakuSaved.load(localStorage).list[0]?.value, "あとから届いた区分");
      await waitSettled(page); await page.waitForTimeout(500);
      const list = await listSaved(page), real = (await askLand(page, first)).landform.value;
      must(list.length === 1 && isSamePlace(list[0], here) && list[0].value === real, `書き足した控えが違う（${real}）: ${JSON.stringify(list)}`);
      const after = await see();
      must(after.star === "true" && !await page.evaluate(() => stars.includes("false")) && await page.locator("#did").innerText() === said, "答えが届いたら、★ か 1 行が消えた");
      return `${list[0].value}・${after.gloss}`;
    },
  }, {
    ...start, name: "答えを待つあいだに保存して外すと、届いても戻らない。元に戻すと、届いた区分が付いている",
    async check(page) {
      const release = await openHeld(page);
      await press(page); await press(page);
      must((await listSaved(page)).length === 0, "外れていない");
      release(); await waitAnswer(page); await page.waitForTimeout(800);
      must((await listSaved(page)).length === 0, "外したのに、届いた区分で戻った");
      await page.locator("#did button").click(); await waitForWrite(page);
      const list = await listSaved(page);
      must(list.length === 1 && isAt(list[0], TOYOSU) && list[0].value, `元に戻した控えに、区分が無い: ${JSON.stringify(list)}`);
      return list[0].value;
    },
  }, {
    ...start, name: "答えを待つあいだに保存し、区分が読めずに終わっても、保存は残り、保存した 1 行も消えない",
    async check(page) {
      const release = await openHeld(page);
      await press(page); page.ground.answer = "unread"; release();
      await waitSettled(page);
      must(!await page.locator("#share").isVisible(), "区分が読めている（この検査が何も見ていない）");
      await page.waitForTimeout(800);
      const list = await listSaved(page), said = await page.locator("#did").innerText();
      must(list.length === 1 && !list[0].value && !list[0].gloss, `読めなかったのに、分かったように残した: ${JSON.stringify(list)}`);
      must(said.includes("保存しました"), `保存した 1 行が、答えが届いたら消えた: ${said}`);
      return said.split("\n")[0];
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

// 書く番を待つあいだに、資料が届くか、場所が替わったとき。と、ボタンが隠れているあいだに、ほかのタブが控えを変えたとき。
//   書く番は 2 秒で諦めるので、番を持っているあいだは、決まった時間では待たない。3 つ目だけは、諦めるのを待つ
const SAVED_AT = { lat: 35.6553, lon: 139.9 }, HELD_LAND = { artificialLandform: "absent", coarseLandform: "absent", landform: LANDFORM.terrace, landCover: LAND_COVER.paddy, photos: "absent", elevation: 3 };
const HELD_PLACES = [createPlace("はじめの場所", "35.6553,139.7967", HELD_LAND), createPlace("いまいる場所", `${SAVED_AT.lat},${SAVED_AT.lon}`, HELD_LAND)];
const HELD_SCENES = [
  ["書く番を待つあいだに明治期が届いても、控えに入る", async (go) => {
    const landCover = go.hold("landCover");
    await go.open(); await go.takeTurn(); await go.save();
    landCover.release(); await go.settle();
    must((await go.list()).length === 0, "番を待たずに書いた（この検査が何も見ていない）");
    await go.giveTurn();
    await waitUntil(async () => (await go.list())[0]?.meiji ?? null, (meiji) => !!meiji, { label: "控えの明治期の区分" });
  }],
  ["「元に戻す」の書く番を待つあいだに、区分が届き、場所を動かしても、戻した控えに区分が入る", async (go) => {
    const landform = go.hold("landform");
    await go.open(); await go.save(); await go.finishWrite(); await go.save(); await go.finishWrite();
    must((await go.list()).length === 0 && /外しました/.test(await go.said()), "外れていない（この検査が何も見ていない）");
    await go.takeTurn(); landform.release(); await go.settle();
    await go.restore(); await go.tap();
    must(await go.said() === "", "動かしても、前の場所の 1 行が残った");
    await go.giveTurn();
    await waitUntil(async () => (await go.list())[0]?.value ?? null, (value) => !!value, { label: "戻した控えの区分" });
  }],
  ["「元に戻す」の書く番を待つあいだに、ほかへ動いて戻り、書けなかったら、1 行は出ない", async (go) => {
    await go.open(); await go.goHere(); await go.save(); await go.finishWrite(); await go.save(); await go.finishWrite();
    must(/外しました/.test(await go.said()), "外れていない（この検査が何も見ていない）");
    await go.takeTurn(); await go.restore(); await go.tap(); await go.goHere();
    await go.giveUp();
    must((await go.list()).length === 0, "書けた（この検査が何も見ていない）");
    must(await go.said() === "", `戻ってきたら、前の知らせがまた出た: ${await go.said()}`);
  }],
  ["保存のボタンが隠れているあいだに、ほかのタブで外されると、「保存しました」はすぐ消える", async (go) => {
    await go.open(); await go.save(); await go.finishWrite();
    await go.narrow();
    must(/保存しました/.test(await go.said()), "ボタンが隠れる前に、1 行が消えた（この検査が何も見ていない）");
    await go.removeElsewhere();
    must(await go.said() === "", `外されたのに、残っている: ${await go.said()}`);
  }, { path: "/", viewport: PC }],
];
for (const [name, act, screen] of HELD_SCENES) CASES.push(withFakeLand({ places: HELD_PLACES, townName: "豊洲三丁目" }, {
  name: `保存: ${name}`, path: "/about", origin: NEXT_BASE, viewport: SP,
  setup: (page) => page.addInitScript((at) => { navigator.geolocation.getCurrentPosition = (done) => done({ coords: { latitude: at.lat, longitude: at.lon } }); }, SAVED_AT),
  async check(page, _requests, replies) {
    const { path = `/?${TOYOSU}`, viewport } = screen ?? {}, save = page.locator("#save"), said = () => page.evaluate(() => document.getElementById("did").textContent);
    let isHeld = false;
    const settle = () => replies.waitForEnd({ isHeldFine: isHeld });
    await act({ settle, said,
      hold: (what) => { const gate = replies.hold(what); isHeld = true; return { release: () => { isHeld = false; gate.release(); } }; },
      open: async () => { if (viewport) await page.setViewportSize(viewport); await page.goto(NEXT_BASE + path, { waitUntil: "domcontentloaded" }); await save.waitFor(); await settle(); },
      list: () => page.evaluate(() => KonjakuSaved.load(localStorage).list),
      save: () => save.evaluate((e) => e.click()), restore: () => page.locator("#did button").evaluate((e) => e.click()),
      finishWrite: () => waitForWrite(page), takeTurn: () => holdTurn(page), giveTurn: async () => { await page.evaluate(() => window.releaseTurn()); await waitForWrite(page); },
      giveUp: async () => { await page.waitForTimeout(2300); await page.evaluate(() => window.releaseTurn()); await waitForWrite(page); },
      tap: async () => { const me = await page.locator("#map .me").boundingBox(); await page.mouse.click(me.x + me.width / 2 - 90, me.y + me.height / 2 + 40); },
      goHere: async () => { await page.locator("#here").press("Enter"); },
      narrow: async () => { await page.setViewportSize(SP); await page.waitForFunction(() => document.getElementById("save").hidden); },   // 見えないだけでは、画面がまだ幅の替わりを受けていないことがある
      removeElsewhere: () => page.evaluate((key) => { localStorage.setItem(key, "[]"); dispatchEvent(new StorageEvent("storage", { key })); }, SAVED_KEY),
    });
    return "控えも 1 行も、いまの場所のとおり";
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
