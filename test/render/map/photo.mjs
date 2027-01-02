// 地図画面の、空中写真の見かたの検査。年代の切り替えと、届かないときの出方を見る。
import { NEXT_BASE, must, passTime, watchTime, withMotion } from "../lib.mjs";
import { toFormation, belowMark } from "../lib-map.mjs";
import { TOYOSU, SP, waitFor, waitAnswer, waitEras, PC } from "../lib-page.mjs";
import { toPhoto, leavePhoto } from "../lib-map.mjs";
import { changeText } from "../lib-page.mjs";
import { LAND_COVER, LANDFORM, createPlace } from "../fake/land.mjs";
import { withFakeLand } from "../fake/open.mjs";
import { onPlaces } from "../fake/places.mjs";
import { waitUntil } from "../wait-until.mjs";

export const CASES = [];
CASES.push(
  {
    // **実際に踏んだ**（2026-08-29）: 1936–42 の写真の全面に、旧水部の青が乗っていた。
    //   **描くのをやめるだけでは足りない。****canvas は前に塗った絵を持ったまま。**
    //   **見るのは「塗っていない」ではなく、「画素が残っていない」ほう。**
    name: "写真を出したら、地形分類の色が残っていない", path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport: SP,
    async setup(page) {
      // 足元の 1 枚だけ先に返す。答えはそれで出て、塗りは残りを待つ
      page.heldTiles = [];
      await page.route(/experimental_landformclassification1\/16\//, (r) => (page.isReleased || r.request().url().includes("/16/58217/25812.") ? r.fallback() : void page.heldTiles.push(r)));
      // 画面が読み終えた枚。続きの塗りまで走ってから数える
      await page.addInitScript(() => {
        const { json } = Response.prototype; window.readTiles = [];
        Response.prototype.json = async function () { const value = await json.call(this); setTimeout(() => window.readTiles.push(this.url)); return value; };
      });
    },
    async check(page) {
      await waitAnswer(page); await waitEras(page);
      // 狭い幅は、開いた直後は塗らない。「土地」で塗ってから、「地図」へ戻って写真を出す
      const fill = () => page.evaluate(() => {
        const c = document.querySelector('[data-layer="paint"] canvas');
        return !!c && c.getContext("2d").getImageData(0, 0, c.width, c.height).data.some((v, i) => i % 4 === 3 && v > 0);
      });
      must(!await fill(), "開いた直後から、地図に色が付いている（「土地」を選ぶまで塗らない）");
      // 塗りの途中で写真に替え、止めておいた枚を、そのあとで届ける。あとの描き直しで消えることもあるので、残った色でなく、塗ったことを数える
      await toFormation(page);
      await page.evaluate(() => {
        // 写真に替えると、塗っていた絵は画面から外れる。外れたあとの塗りも数える
        const first = document.querySelector('[data-layer="paint"] canvas'), pen = CanvasRenderingContext2D.prototype, { fill } = pen; window.fillCount = 0;
        pen.fill = function (...args) { if (this.canvas === first || this.canvas.closest('[data-layer="paint"]')) window.fillCount++; return fill.apply(this, args); };
      });
      await toPhoto(page);
      const held = page.heldTiles.splice(0), urls = held.map((r) => r.request().url());
      must(held.length, "写真に替える前に、塗り終わっている（この検査が何も見ていない）");
      page.isReleased = true; for (const r of held) await r.fallback();
      await page.waitForFunction((all) => all.every((url) => window.readTiles.includes(url)), urls, { timeout: 10000 }).catch(() => { throw new Error("止めておいた枚が、届かない"); });
      must(await page.evaluate(() => window.fillCount) === 0, "写真に替えたあとに、前の塗りが続いている");
      await leavePhoto(page);
      await toFormation(page);
      await waitFor(page, () => { const c = document.querySelector('[data-layer="paint"] canvas');
        return c.getContext("2d").getImageData(0, 0, c.width, c.height).data.some((v, i) => i % 4 === 3 && v > 0); }, "地形分類の色");
      const before = await page.evaluate(() => {
        const c = document.querySelector('[data-layer="paint"] canvas');
        const g = c.getContext("2d", { willReadFrequently: true });
        const d = g.getImageData(0, 0, c.width, c.height).data;
        let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 0) n++;
        return n;
      });
      must(before > 0, "地形分類が 1 画素も塗られていない（⚠ 写真を出す前なのに）");
      must(await page.evaluate(() => window.fillCount) > 0, "塗ったのに、数えていない（この検査が何も見ていない）");
      await toPhoto(page);
      await page.locator(".era:not([data-era=meiji])").first().click();
      await page.waitForTimeout(1500);
      const r = await page.evaluate(() => {
        const c = document.querySelector('[data-layer="paint"] canvas');
        const d = c ? c.getContext("2d").getImageData(0, 0, c.width, c.height).data : [];
        let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 0) n++;
        return { rest: n, note: document.getElementById("eraNote").textContent, selected: document.querySelector('.era[aria-pressed="true"]')?.checkVisibility(),
                 saidText: document.getElementById("voice").textContent, legend: !document.getElementById("legend").checkVisibility(),
                 photo: document.querySelectorAll('[data-layer="photo"] img').length };
      });
      must(r.rest === 0, `写真の上に地形分類の色が ${r.rest} 画素残っている（⚠ canvas を消していない）`);
      must(r.legend, "写真を出しているのに凡例が出たまま（⚠ 画面に無い色を名乗っている）");
      must(r.selected && !r.note, `どの年代かを、帯が示していないか、行を足している: ${JSON.stringify(r)}`);
      must(r.saidText === "空中写真 1936–42（陸軍撮影）", `読み上げで、どの年代かが分からない: ${r.saidText}`);
      must(r.photo > 0, "写真のタイルが 1 枚も敷かれていない");
      return `塗り ${before} → 0 画素・写真 ${r.photo} 枚・凡例を隠した・読み上げ「${r.saidText}」`;
    },
  },
);
CASES.push(

  {
    // 利用者役 3 名中 1 名が「7 個目があるのは、指で払って初めて分かった」と言った（2026-08-29）。
    //   入るなら全部並べる。入らなければ横に送り、端の札を半分ほど見せて、続きが在ることを示す。
    name: "年代は 1 本の帯に並び、44×44 を割らず、入らない分は端が半分見える。保存は、その上に浮く", path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport: SP,
    async check(page) {
      await waitAnswer(page); await waitEras(page);
      await toPhoto(page);
      const measure = () => page.evaluate(() => {
        const box = document.getElementById("eras"), b = box.getBoundingClientRect(), left = b.left + 1, right = b.right - 1;
        const target = [...box.children].map((e) => { const q = e.getBoundingClientRect();
          return { w: q.width, h: q.height, top: Math.round(q.top), rate: Math.max(0, Math.min(q.right, right) - Math.max(q.left, left)) / q.width, selected: e.getAttribute("aria-pressed") === "true", inside: (q.left + q.right) / 2 }; });
        const savedItem = document.getElementById("save").getBoundingClientRect();
        return { target, inside: (left + right) / 2, remainingItem: box.scrollWidth - box.clientWidth, isAtEnd: box.scrollLeft <= 1 || box.scrollLeft >= box.scrollWidth - box.clientWidth - 1, separatedFromSave: savedItem.bottom <= b.top, save: savedItem.width >= 44 && savedItem.height >= 44,
          overflowing: document.documentElement.scrollWidth - document.documentElement.clientWidth };
      });
      // 丸い保存は、出典の札のすぐ上。札は、字が大きいと 2 行になって高くなる
      const checkAboveCredit = async (label, minLines) => {
        await waitFor(page, () => document.getElementById("attribText").textContent.includes("いまのもの"), "写真に名を重ねたときの出典");
        await page.waitForTimeout(200);
        const r = await page.evaluate(() => { const save = document.getElementById("save").getBoundingClientRect(), text = document.getElementById("attribText"), credit = text.closest(".attrib").getBoundingClientRect(), range = document.createRange();
          range.selectNodeContents(text);
          return { saveBottom: save.bottom, creditTop: credit.top, isBeside: save.right <= credit.left || credit.right <= save.left, lines: new Set([...range.getClientRects()].map((q) => Math.round(q.top))).size }; });
        must(r.lines >= minLines && !r.isBeside, `${label}: 札の行の数か、置き場所が、ねらいと違う（この検査が何も見ていない）: ${JSON.stringify(r)}`);
        must(r.saveBottom <= r.creditTop, `${label}: 丸い保存が、出典の札に重なる: ${JSON.stringify(r)}`);
      };
      const actual = [];
      for (const [width, height] of [[280, 653], [320, 568], [344, 720], [360, 740], [375, 667], [390, 664], [430, 900], [667, 375]]) {
        await page.setViewportSize({ width, height });
        for (const i of [0, 3, 6]) {
          await page.locator("#eras .era:not([data-era=meiji])").nth(i).click();
          const r = await measure(), name = `幅 ${width}・${i + 1} つ目`;
          must(r.target.length === 8 && new Set(r.target.map((t) => t.top)).size === 1, `${name}: 明治期と 7 つが、1 本に並んでいない`);
          must(r.target.every((t) => t.w >= 43.99 && t.h >= 44), `${name}: 44×44 を割った: ${r.target.map((t) => `${t.w}x${t.h}`)}`);
          must(r.save && r.separatedFromSave && r.overflowing <= 0, `${name}: 保存に重なるか、画面が横にあふれた: ${JSON.stringify(r)}`);
          must(r.target[i + 1].selected && r.target[i + 1].rate > .98, `${name}: 選んだ年代が見えきっていない（${r.target[i + 1].rate}）`);
          if (r.remainingItem <= 1) continue;
          if (i === 3) { must(r.isAtEnd || Math.abs(r.target[4].inside - r.inside) < 2, `${name}: まだ送れるのに、選んだ年代が真ん中に無い`); continue; }
          const end = r.target.map((t) => t.rate).filter((x) => x > .02 && x < .98);
          must(end.length === 1 && end[0] >= .29 && end[0] <= .71, `${name}: 端の札が半分ほど見えていない（${r.target.map((t) => t.rate.toFixed(2))}）`);
        }
        if (width === 320 || width === 390) await checkAboveCredit(`幅 ${width}`, 1);
        actual.push(`${width}: ${(await measure()).remainingItem > 1 ? "送る" : "全部"}`);
      }
      await page.evaluate(() => { document.documentElement.style.fontSize = "200%"; }); await page.setViewportSize({ width: 320, height: 568 });
      await checkAboveCredit("幅 320・字 200%", 2);
      must(/320: 送る/.test(actual.join()) && /430: 全部/.test(actual.join()), `入る・入らないの両方を見ていない: ${actual}`);
      return actual.join("・");
    },
  },
);
CASES.push(
  {
    // 低い画面では、「写真」だけ保存の場所が違う。見かたを替えてすぐ、前に保存が在った所を押すことがある。
    name: "低い画面で「写真」に出入りしてすぐ、前に保存が在った所を押しても、年代も場所も変わらない", path: "/about", origin: NEXT_BASE, viewport: SP,
    check: () => changeText(2, { width: 320, height: 568 }, async (page) => {
      await page.goto(`${NEXT_BASE}/?${TOYOSU}`, { waitUntil: "domcontentloaded" }); await waitAnswer(page); await waitEras(page);
      const saveCenter = async () => { const b = await page.locator("#save").boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; };
      const selectedEra = () => page.evaluate(() => document.querySelector('#eras [aria-pressed="true"]')?.dataset.era);
      const pressMode = (mode) => page.evaluate((m) => document.querySelector(`#modes [data-mode="${m}"]`).click(), mode);
      // 答えの板の保存の所には、替えたあと、年代の札が来る
      await toPhoto(page); const firstEra = await selectedEra(), floatingPoint = await saveCenter();
      const eraRow = await page.locator("#eras").boundingBox();
      await pressMode("map"); await page.waitForTimeout(600);
      const [dockedX] = await saveCenter(), dockedPoint = [dockedX, eraRow.y + eraRow.height / 2], before = await belowMark(page);
      must(await page.evaluate(([x, y]) => !!document.elementFromPoint(x, y).closest("#save"), dockedPoint), "答えの右の保存と、中の切り替えが、同じ高さに無い（この検査が何も見ていない）");
      await pressMode("past"); await page.mouse.click(...dockedPoint); await page.waitForTimeout(100);
      must(await selectedEra() === firstEra, "替えてすぐ、保存のつもりで押したら、年代が替わった");
      await page.waitForTimeout(600); await page.mouse.click(...dockedPoint);
      must(await selectedEra() !== firstEra, "時間を置いて押しても、年代が替わらない（この検査が何も見ていない）");
      await pressMode("map"); await page.mouse.click(...floatingPoint); await page.waitForTimeout(400);
      const after = await belowMark(page);
      must(Math.hypot(after.px - before.px, after.py - before.py) < 1, "「写真」から替えてすぐ、保存が浮いていた所を押したら、場所が変わった");
      return "0.5 秒のあいだは、どちらも変わらない";
    }),
  },
);

// 年代のボタンのすぐ下で「何のボタンか」を言う。言わないと「いつ変わったか」と読まれた。ボタンが上なのは、答えの長さで動かさないため。
//   言うのは答えの見出し。同じことを 2 行で言わない。
for (const [name, ll, count] of [["豊洲", TOYOSU, 7], ["軽井沢", "ll=36.3418,138.6353", 1]]) CASES.push({
  name: `${name}で、年代のボタンのすぐ下に「空中写真」と選んだ年代が 1 度だけ出る（広い幅）`,
  path: `/?${ll}`, origin: NEXT_BASE, viewport: PC,
  async check(page) {
    await waitAnswer(page); await waitEras(page); await toPhoto(page);
    const chip = page.locator("#eras .era:not([data-era=meiji])"), output = [];
    must(await chip.count() === count, `年代の数が違う: ${await chip.count()}`);
    for (const n of new Set([0, count - 1])) {
      await chip.nth(n).click();
      const r = await page.evaluate(() => ({
        rows: [...document.querySelectorAll("#card *")].filter((e) => e.checkVisibility() && /空中写真/.test(e.textContent)
          && ![...e.children].some((c) => /空中写真/.test(c.textContent))).map((e) => e.textContent.trim()),
        selected: document.querySelector('.era[aria-pressed="true"]').textContent.replace(/\s/g, ""),
        below: document.getElementById("gloss").getBoundingClientRect().top >= document.getElementById("eras").getBoundingClientRect().bottom }));
      must(r.rows.length === 1 && r.rows[0].replace("空中写真 ", "") === r.selected && r.below, `年代のボタンの下の字が違う: ${JSON.stringify(r)}`);
      output.push(r.rows[0]);
    }
    return output.join(" ／ ");
  },
});

// 年代を押したあと、写真が届いたかどうかで、言うことを変える。
//   前に、年代が並んだあとに絵が 1 枚も届かなくても、出していると言った。押した時に書いていて、届いたかを見ていなかった。
//   土地は作り物。写真が在るという答えと、絵が届くかは別なので、絵の届き方だけを替える。字は書き写さず、製品から借りる。
{
  const HERE = TOYOSU.slice(3), FIELDS = { landform: LANDFORM.formerWater, artificialLandform: LANDFORM.filledLand, landCover: LAND_COVER.openWater };
  // 年代を並べ、写真の見かたにする。返りは、まだ絵を取っていない年代（1 つめは、もう届いている）
  const open = async (page) => {
    await waitAnswer(page); await waitEras(page); await toPhoto(page);
    // 出た字を全部控える。最後の字だけ見ると、一瞬の嘘を見逃す
    await page.evaluate(() => {
      const n = document.getElementById("eraNote");
      globalThis.__texts = [];
      new MutationObserver(() => { if (!n.hidden) globalThis.__texts.push(n.textContent); })
        .observe(n, { childList: true, characterData: true, subtree: true, attributes: true });
    });
    return (await page.evaluate(() => [...document.querySelectorAll("#eras .era:not([data-era=meiji])")].map((button) => button.dataset.era))).slice(1);
  };
  const click = async (page, key) => {
    await page.evaluate(() => { globalThis.__texts = []; });
    await page.locator(`#eras .era[data-era="${key}"]`).click();
  };
  const read = (page) => page.evaluate(() => {
    const n = document.getElementById("eraNote"), c = document.querySelector('[data-layer="paint"] canvas');
    const d = c ? c.getContext("2d").getImageData(0, 0, c.width, c.height).data : [];
    let fill = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 0) fill++;
    return { hiddenPart: n.hidden, text: n.textContent, all: globalThis.__texts, fill,
      legend: document.getElementById("legend").checkVisibility(),
      failure: KonjakuWords.photoSay("fail"), notDoneYet: KonjakuWords.photoSay("late") };
  });
  const waitForText = (page, word, label) => page.waitForFunction(
    (w) => { const n = document.getElementById("eraNote"); return !n.hidden && n.textContent.includes(w); },
    word, { timeout: 15000 }).catch(async () => {
    throw new Error(`${label}（⚠ いまの字「${(await read(page)).text}」）`); });
  const show = "空中写真 ";   // 名乗りの頭。読めないときの字は「この年代の写真を」で始まる
  // 出せたら、断りを消す。どの年代かは、狭い幅は帯、広い幅は見出しが示す（写真は届いている）。
  const waitUntilShown = (page, label) => page.waitForFunction(
    () => document.getElementById("eraNote").hidden && [...document.querySelectorAll('[data-layer="photo"] img')].some((i) => i.complete && i.naturalWidth),
    null, { timeout: 15000 }).catch(async () => { throw new Error(`${label}（⚠ いまの字「${(await read(page)).text}」）`); });
  const isShown = (r) => r.hiddenPart && !r.text;
  const mustBeAsked = (replies, key) => must(replies.countPictures("photos", key) > 0, `${key} 年の絵を、1 枚も頼んでいない（この検査が何も見ていない）`);
  const add = (name, check, viewport = SP) => CASES.push(onPlaces({ name, path: `/?${TOYOSU}`, viewport, check }));
  // 届き方ごとの字は、計算の検査が見る。画面は狭い幅で通し、広い幅は「遅れて届くとき」だけ。
  const onBothWidths = (name, check) => { add(name, check); add(`${name}（広い幅）`, check, PC); };

  add("写真が 1 枚も届かないとき、出していると言わず、押し直せば取り直す", async (page, _requests, replies) => {
    const [first, second] = await open(page), broken = replies.failPicture("photos", first);
    await click(page, first);
    const failure = (await read(page)).failure;
    await waitForText(page, failure, "1 枚も届かないのに、読み込めなかったと言わない");
    await replies.waitForEnd();
    const r = await read(page);
    must(!r.all.some((t) => t.includes(show)), `1 枚も届いていないのに「出しています」と言った: ${r.all.join(" → ")}`);
    must(r.text.includes(failure), `失敗を観測したあとに、別の字になった: ${r.text}`);
    must(!/（undefined）|（）/.test(r.text), `知らない理由の欄が字に出ている: ${r.text}`);
    must(r.fill === 0 && !r.legend, `写真を選んでいるのに、色か凡例が出ている（塗り ${r.fill} 画素・凡例 ${r.legend}）`);
    mustBeAsked(replies, first);
    broken.restore();
    await click(page, first);
    await waitUntilShown(page, "同じ年代を押し直しても、取り直していない");
    // 猶予（1.2 秒）を過ぎても、「まだ」に戻らない。ここからは、時計を自分で進める
    replies.failPicture("photos", second);
    await watchTime(page);
    await click(page, second);
    await passTime(page, 1600);
    const later = await read(page);
    must(later.text.includes(failure) && !later.all.some((t) => t.includes(later.notDoneYet)), `猶予を過ぎたら、別の字になった: ${later.all.join(" → ")}`);
    return `「${r.text}」→ 押し直すと、断りが消える → 猶予のあとも「${later.text}」`;
  });

  add("写真が一部だけ届いたときは、読めなかったと言わない（真ん中が欠けても）", async (page, _requests, replies) => {
    const keys = await open(page), [lat, lon] = HERE.split(",").map(Number);
    const middle = await page.evaluate(([a, b]) => {
      const t = Konjaku.tileOf({ lon: b, lat: a }, KonjakuBasemap.ZOOM); return `${t.x}/${t.y}`; }, [lat, lon]);
    const actual = [];
    for (const [key, name, willReach] of [[keys[0], "真ん中だけ", (k) => k === middle], [keys[1], "真ん中以外", (k) => k !== middle]]) {
      const count = { "届": 0, "欠": 0 };
      replies.failPicture("photos", key, ({ x, y }) => { const ok = willReach(`${x}/${y}`); count[ok ? "届" : "欠"]++; return !ok; });
      await click(page, key);
      await waitUntilShown(page, `${name}届いたのに、出していると言わない`);
      await replies.waitForEnd();
      const r = await read(page);
      must(count["届"] > 0 && count["欠"] > 0, `一部だけ届く形を作れていない（${JSON.stringify(count)}）`);
      must(isShown(r), `${name}届いたのに、あとから字が変わった: ${r.text}`);
      actual.push(`${name}（届いた ${count["届"]}・欠けた ${count["欠"]}）`);
    }
    return actual.join(" ／ ");
  });

  onBothWidths("写真が遅れて届くとき、届くまでは出していると言わない", async (page, _requests, replies) => {
    const [key] = await open(page), held = replies.holdPicture("photos", key);
    await click(page, key);
    const rightAfter = await read(page);
    must(rightAfter.text === "", `押した直後に、まだ分からない写真のことを言っている: ${rightAfter.text}`);
    await waitForText(page, rightAfter.notDoneYet, "猶予を過ぎても、まだ出ていないと言わない");
    const before = await read(page);
    must(!before.all.some((t) => t.includes(show) || t.includes(before.failure)),
      `成否が分からないうちに言い切った: ${before.all.join(" → ")}`);
    mustBeAsked(replies, key);
    held.release();
    await waitUntilShown(page, "遅れて届いたのに、出していると言わない");
    return `「${before.text.slice(0, 20)}…」→ 届いたら「${(await read(page)).text || "（断りが消える）"}」`;
  });

  add("前の年代の遅れた成否が、いまの表示を変えない", async (page, _requests, replies) => {
    const keys = await open(page);
    // 止める年代は、毎回替える（一度届いた絵はブラウザが持っていて、取りに行かない）
    const letGo = async (held, key) => { mustBeAsked(replies, key); held.release(); await replies.waitForEnd(); };
    // ① 前が遅れて届く ／ いまは失敗
    let held = replies.holdPicture("photos", keys[0]);
    replies.failPicture("photos", keys[1]);
    await click(page, keys[0]); await click(page, keys[1]);
    const failure = (await read(page)).failure;
    await waitForText(page, failure, "いまの年代の失敗を言わない");
    await letGo(held, keys[0]);
    let r = await read(page);
    must(r.text.includes(failure) && !r.all.some((t) => t.includes(show)), `前の年代が届いて、いまの字が変わった: ${r.text}`);
    // ② 前が遅れて失敗する ／ いまは届いている
    held = replies.holdPicture("photos", keys[2]);
    await click(page, keys[2]); await click(page, keys[3]);
    await waitUntilShown(page, "いまの年代が届いたのに言わない");
    replies.failPicture("photos", keys[2]);
    await letGo(held, keys[2]);
    r = await read(page);
    must(isShown(r), `前の年代の失敗で、いまの字が変わった: ${r.text}`);
    // ③ 地図に戻したあとに届く（猶予の時計も一緒に止まること）。ここからは、時計を自分で進める
    await watchTime(page);
    held = replies.holdPicture("photos", keys[4]);
    await click(page, keys[4]);
    await leavePhoto(page);
    mustBeAsked(replies, keys[4]); held.release();
    await passTime(page, 1300);
    r = await read(page);
    must(r.hiddenPart && r.fill === 0 && !r.legend, `地図に戻したのに、前の年代が表示を変えた（${JSON.stringify({ ...r, all: 0 })}）`);
    return "届く・失敗・地図に戻す の 3 通りとも、いまの表示のまま";   // 動かしても写真のまま（別の検査が見る）
  });

  // 一部の年代だけ読めないことを、年代の並びのすぐ隣で言う。前は、読めた年代だけを黙って並べていた（残っていないのと見分けられない）。
  const UNREAD = { 1945: { error: "timeout" }, 1974: { error: "timeout" }, rest: "ok" };
  const readNote = (page) => page.evaluate(() => {
    const boxOf = (id) => document.getElementById(id).getBoundingClientRect();
    const m = document.getElementById("erasMiss"), note = boxOf("erasMiss");
    return { emerges: m.checkVisibility(), text: m.textContent, height: note.height,
      notTruncated: m.scrollWidth <= m.clientWidth + 1 && m.scrollHeight <= m.clientHeight + 1 && note.bottom <= (getComputedStyle(document.getElementById("modes")).position === "fixed" ? boxOf("modes").top : innerHeight),   // 狭い幅は、保存の隣なので折り返してよい
      oneLine: note.height < parseFloat(getComputedStyle(m).lineHeight) * 1.5,
      heading: document.getElementById("gloss").textContent, chip: document.querySelectorAll("#eras .era:not([data-era=meiji])").length,
      items: innerWidth >= 700 ? note.bottom <= boxOf("eras").top : boxOf("eras").bottom <= note.top,   // 狭い幅は、帯の下
      insideEvidence: !!m.closest("#why"),
      horizontalOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth };
  });
  for (const [name, photos, verify] of [
    ["一部の年代だけ読めないとき、年代の並びのすぐ隣で数を言う", UNREAD, async (page, replies) => {
      for (const width of [320, 360, 390, 430, 1280]) {
        await page.setViewportSize({ width, height: 800 });
        await replies.waitForEnd();
        await toPhoto(page);                 // 幅を変えると、畳み直される
        const r = await readNote(page);
        must(r.emerges && r.text === "ほかの 2 年代は、うまく読み込めませんでした", `幅 ${width}: 読めない年代があると言っていない: ${JSON.stringify(r)}`);
        must(r.chip === 5, `幅 ${width}: 読めた年代の数が合わない: ${r.heading}・${r.chip}`);
        must(r.items && !r.insideEvidence, `幅 ${width}: 断りが、決めた場所（広い幅は年代の上、狭い幅は帯の下）に無い`);
        must((r.oneLine || (width < 700 && r.notTruncated)) && r.horizontalOverflow <= 0, `幅 ${width}: 断りが 1 行に収まっていないか、折り返さずに切れている（高さ ${r.height}px・横あふれ ${r.horizontalOverflow}px）`);
      }
    }],
    ["年代を全部読めたとき、断りの場所を取らない", "ok", async (page) => {
      const r = await readNote(page);
      must(!r.emerges && r.height === 0 && r.chip === 7, `全部読めたのに、断りが場所を取っている: ${JSON.stringify(r)}`);
    }],
  ]) CASES.push(withFakeLand({ places: [createPlace("検査の埋立地", HERE, { ...FIELDS, photos })], townName: "偽物町" }, { name: `地図の空中写真: ${name}`, path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport: SP,
    async check(page, _requests, replies) {
      await waitAnswer(page); await waitEras(page); await toPhoto(page);
      await verify(page, replies);
      const r = await readNote(page);
      return `${r.heading}・断り「${r.text || "（なし）"}」`;
    } }));

  // 2 年代が読めないのは、開いた所のまわりだけ。地図を引いた先は、7 年代とも読める
  const MOVING = { places: [createPlace("読めない年代の在る所", HERE, { ...FIELDS, photos: UNREAD, reach: 40 }), createPlace("まわり", HERE, { ...FIELDS, photos: "ok" })], townName: "偽物町" };
  CASES.push(withFakeLand(MOVING, { name: "地図の空中写真: 場所を変えたら、前の場所の断りが残らず、遅れても戻らない", path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport: SP,
    async check(page, _requests, replies) {
      const drag = async () => {
        const y = await page.evaluate(() => Math.round((document.getElementById("bar").getBoundingClientRect().bottom
          + document.getElementById("card").getBoundingClientRect().top) / 2));
        await page.mouse.move(100, y); await page.mouse.down();
        await page.mouse.move(260, y, { steps: 6 }); await page.mouse.up();
      };
      const arrive = async () => {
        await waitFor(page, () => document.querySelectorAll("#eras .era:not([data-era=meiji])").length === 7, "動かした先の 7 年代");
        await toPhoto(page);
      };
      const withoutNote = async (whenAt) => {
        await replies.waitForEnd();
        const r = await readNote(page);
        must(!r.emerges && r.chip === 7, `${whenAt}、前の場所の断りが出ている: ${JSON.stringify(r)}`);
      };
      // ① 断りが出たあとに動かす
      await waitAnswer(page); await waitEras(page); await toPhoto(page);
      must((await readNote(page)).emerges, "前の場所で断りが出ていない（⚠ この検査が何も見ていない）");
      await drag(); await arrive();
      await withoutNote("動かしたあとに");
      // ② 前の場所の写真の答えが、動かしたあとに届く（2 年代は読めない）
      const countAsked = () => replies.countAsked("photos"), before = countAsked(), held = replies.hold("photos");
      await page.goto(`${NEXT_BASE}/?${TOYOSU}`, { waitUntil: "domcontentloaded" });
      await waitAnswer(page);
      await waitUntil(countAsked, (count) => count === before + 7, { label: "前の場所の 7 年代を頼む" });
      // 動かした先は ① で読んだ所なので、タブの控えから出る。前の場所の答えは、そのあとで届く
      await drag(); await arrive();
      must(countAsked() === before + 7, `動かした先の写真を、頼み直した: ${countAsked() - before} 回`);
      held.release();
      await withoutNote("遅れて読めなかったあとに");
      return "動かしたあと・遅れて読めなかったあとの、どちらも残らない";
    } }));
}

// すべっている途中に年代を替えると、年代と場所が同時に替わる。ページの時計を、すべり始めで止め、終わりへ進めて、その 1 回を作る
CASES.push(onPlaces({
  name: "押した所へすべる途中で年代を替えたら、前の年代の、次の所の写真を頼まない", path: `/?${TOYOSU}`, viewport: PC, setup: withMotion,
  async check(page, _requests, replies) {
    await waitAnswer(page); await waitEras(page); await toPhoto(page); await replies.waitForEnd();
    const columns = () => page.evaluate(() => [...new Set([...document.querySelectorAll('[data-layer="photo"] img')].map((image) => image.src.split("/").at(-2)))]);
    const [before, next] = await page.evaluate(() => ["true", "false"].map((isPressed) => document.querySelector(`#eras .era[aria-pressed="${isPressed}"]:not([data-era=meiji])`).dataset.era));
    await page.evaluate(() => { const at = performance.now(), read = performance.now.bind(performance); performance.now = () => at; window.endGlide = () => { const ahead = read() + 1000; performance.now = () => ahead; }; });
    const map = await page.locator("#map").boundingBox(), me = await page.locator(".me").boundingBox();
    await page.mouse.click(map.x + map.width - 30, me.y + me.height / 2);
    await page.locator("[data-sliding]").waitFor();
    const asked = replies.countPictures("photos", before), shown = await columns();
    await page.evaluate((key) => { window.endGlide(); document.querySelector(`#eras .era[data-era="${key}"]`).click(); }, next);
    await page.locator("[data-sliding]").waitFor({ state: "detached" }); await replies.waitForEnd();
    const added = (await columns()).filter((column) => !shown.includes(column));
    must(asked > 0 && added.length && replies.countPictures("photos", next) > 0, `次の所で、新しい列の写真が要らなかった（この検査が何も見ていない）: ${JSON.stringify({ asked, shown, added })}`);
    must(replies.countPictures("photos", before) === asked, `前の年代の写真を、次の所の分まで頼んだ: ${asked} → ${replies.countPictures("photos", before)} 枚`);
    return `${before} → ${next}・新しい ${added.length} 列は、替えた年代だけ`;
  },
}));
