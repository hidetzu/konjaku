// 実描画 — v0.1.0（`public-next/`）。
//
// **この suite だけを回せる**: `node test/render.mjs --suite=next`
// **β とは別の Worker なので、別のサーバに立てている**（`origin: NEXT_BASE`）。
//
// **なぜ要るか**（2026-08-29）。**1 日で 2 件、静的検査が緑のまま通した**:
//
//     **写真の全面に、前に塗った地形分類の青が乗っていた**
//       描くのをやめただけで、canvas が前の絵を持ったままだった
//     **地理院タイルの出典が、1 つも出ていなかった**
//       地図を手で組んでいるので、MapLibre の帰属表示が付いてこない
//
//   **どちらも字を見る検査では見つからない。****絵か、実際の寸法でしか出ない。**
//
// **道具は `test/render/lib.mjs` の 1 か所**（ここで持ち直さない）。

import { crc32, deflateSync } from "node:zlib";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { NEXT_BASE, must, holdTimeouts, expireTimeouts, watchTime, passTime, runInSteps, installFake, askLand, replyLandEdge, defineReadLandCoverTile, withMotion, ERA_LAYERS, pressTwice } from "./lib.mjs";
import { metersPerPixel, shiftPlace, tileNumber, tilePosition } from "../map-math.mjs";
// **判定の一覧は受け側が正本**（ここで持ち直すと、片方だけ古くなる）。
import { BORDERS } from "../../server/events.js";
import { raise, pressSeat, toFormation, belowMark, answerPlace, isSamePlace, answerCatchesUp, remembered, chooseOnMap, reopen, sourceLabel, mapState } from "./lib-map.mjs";
import { TOYOSU, URAYASU, KASUKABE, SP, waitFor, whenShown, untilCount, deepReady, waitAnswer, waitEras, openPage, measureCrowding, enlargeText, PC, shouldSay, screenReady, DESKTOP_WIDTH, captureTelemetry } from "./lib-page.mjs";
import { SAVED_KEY, pointNames, toPoint, waitForWrite, holdTurn, viewInTab, doneText, removedText } from "./lib-saved.mjs";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
// 「この一帯は」が数える範囲（地点を真ん中に、東西 600m・南北 400m ずつ）。経緯度と、段 16 の画素で
const areaAround = (lon, lat) => {
  const [w, s] = shiftPlace(lon, lat, -600, -400), [e, n] = shiftPlace(lon, lat, 600, 400);
  return { w, s, e, n };
};
const areaPixels = (lon, lat) => {
  const { w, s, e, n } = areaAround(lon, lat);
  const [left, top] = tileNumber(w, n, 16 + 8), [right, bottom] = tileNumber(e, s, 16 + 8);
  return { left, top, width: right - left, height: bottom - top };
};
// 境目と碑の返事が両方そろうと、碑の 1 行（無い・読めない・断りのどれか）が必ず出る
const surroundingsReady = (page) => whenShown(page, () => document.getElementById("monLead").textContent.trim() || document.getElementById("farNote").textContent.trim());
// 「ここ」の印を、指の位置で押す
const pressMark = async (page) => {
  const b = await page.locator(".me").boundingBox();
  await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
};
// 空中写真の年代が並ぶところまで行く。押したときに、いちばん古い年代がもう出ている。
const visibleModes = (page) => page.evaluate(() => [...document.querySelectorAll("#modes [data-mode]")].filter((b) => b.checkVisibility()).map((b) => b.dataset.mode));
// 狭い幅の「保存」の場所と、重なっている物。m を渡すと、その見かたに替えてから見る
const seeSave = async (page, m) => {
  if (m) await pressSeat(page, m, m);
  await page.waitForTimeout(350);
  return page.evaluate(() => {
    const box = (e) => (e?.checkVisibility({ visibilityProperty: true }) && e.getBoundingClientRect().height ? e.getBoundingClientRect() : null);
    const save = document.getElementById("save"), s = box(save);
    if (!s) return { isFloating: false, hits: [], visible: 0, isPressable: false };
    const tabs = document.getElementById("modes").getBoundingClientRect(), isFloating = save.parentElement.id === "bottom", card = isFloating ? null : box(document.getElementById("card"));
    const others = { "出典": ".attrib__box", "色の意味": "#legend", "高さの説明": "#heightKey > *", "印": ".me", "札": ".me-label", "案内": "#say", "一行": "#did", "検索": "#bar", "名乗り": ".brand", ...(isFloating && { "答え": "#card" }) };
    const hits = Object.entries(others).filter(([, q]) => { const r = box(document.querySelector(q)); return r && r.left < s.right - .5 && r.right > s.left + .5 && r.top < s.bottom - .5 && r.bottom > s.top + .5; }).map(([name]) => name);
    const top = Math.max(s.top, card?.top ?? 0), bottom = Math.min(s.bottom, card?.bottom ?? Infinity, tabs.top);
    // 保存の真下に来る、出典の札と色の意味の、いちばん上
    const below = Math.max(...["#attribText", "#legend"].map((q) => box(document.querySelector(q))).map((r) => (r && r.right > s.left ? tabs.top - r.top : 0)));
    return { below, isFloating, bottom: Math.round((tabs.top - s.bottom) * 10) / 10, right: Math.round((innerWidth - s.right) * 10) / 10, width: s.width, height: s.height, hits, visible: Math.round(bottom - top),
      isPressable: bottom > top && save.contains(document.elementFromPoint((s.left + s.right) / 2, (top + bottom) / 2)) };
  });
};
export const toPhoto = async (page) => {
  await pressSeat(page, "photo", "写真");
  await page.locator("#eras .era[aria-pressed='true']").first().waitFor({ state: "visible" });
};
// 写真をやめて、地図に戻す。
export const leavePhoto = (page) => pressSeat(page, "map", "地図");
// 「なぜそう言える？」を開く。広い幅だけに在る（狭い幅は、説明を上げるだけ）。
const openWhy = async (page) => {
  await openPage(page);
  if (!await page.locator(".why__sum").isVisible()) return;
  if (!await page.locator(".why__sum").evaluate((e) => e.parentElement.open)) await page.locator(".why__sum").click();
};

// **見出しは「問いへの近さ」順**（2026-08-31。Owner 判断。`public-next/answer.js`）。
//   **前は「確実性の高い順」**で、**どの土地でも「ここは、…」で始まっていた**（`docs/adr/0030`）。
//   **いまは 4 通りある**（4 つ目は 2026-09-06 に足した。hidetzu/konjaku#495。Owner 判断）:
//     明治期に区分がある      ここは 田 でした（上のラベルが「明治期の地図」と名乗る）
//     地形分類が昔を名指す    ここは、かつて水面で、その後陸地にされた土地
//     明治期は無いが地形は在る ここは 低地（水の流れがつくった、平らな低い土地）
//                             **無いことは、答えの下の断りへ移した**（消していない）
//     どちらも無い            なぜ無いかを、状態ごとに言い分ける（`docs/adr/0056`）
// **字を書き写さない。****製品（`KonjakuAnswer`）から借りる。**
//   書き写すと、**言い直したときに製品ではなく検査が落ちる**（`.claude/rules/domain.md`）。
const headingShape = (page) => page.evaluate(() => {
  const s = (document.getElementById("gloss")?.textContent ?? "").trim();
  const A = window.KonjakuAnswer;
  if (!A) return { s, shape: null, reason: "KonjakuAnswer が読み込まれていない（この検査が何も見ていない）" };
  if (/^ここは .+ でした$/.test(s)) return { s, shape: "明治期" };
  if (/^ここは、.+/.test(s)) return { s, shape: "地形" };
  // **明治期が無く、地形分類が読めているとき**（区分名を添える形）
  if (/^ここは .+（.+）$/.test(s)) return { s, shape: "地形" };
  const none = Object.keys(A.MEIJI_NONE).find((k) => A.MEIJI_NONE[k] === s);
  return none ? { s, shape: none } : { s, shape: null, reason: "どの形にも当てはまらない" };
});
const isAnswerVisible = async (page, where) => {
  const r = await headingShape(page);
  must(r.shape !== null, `${where}で見出しが出ていない（${r.reason ?? ""}）: ${r.s}`);
  return r;
};

export const CASES = [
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
      // 狭い幅は、開いた直後は塗らない。「成り立ち」で塗ってから、「地図」へ戻って写真を出す
      const fill = () => page.evaluate(() => {
        const c = document.querySelector('[data-layer="paint"]');
        return c.getContext("2d").getImageData(0, 0, c.width, c.height).data.some((v, i) => i % 4 === 3 && v > 0);
      });
      must(!await fill(), "開いた直後から、地図に色が付いている（「成り立ち」を選ぶまで塗らない）");
      // 塗りの途中で写真に替え、止めておいた枚を、そのあとで届ける。あとの描き直しで消えることもあるので、残った色でなく、塗ったことを数える
      await toFormation(page);
      await page.evaluate(() => {
        const g = document.querySelector('[data-layer="paint"]').getContext("2d"), { fill } = g; window.fillCount = 0;
        g.fill = (...args) => { window.fillCount++; return fill.apply(g, args); };
      });
      await toPhoto(page);
      const held = page.heldTiles.splice(0), urls = held.map((r) => r.request().url());
      must(held.length, "写真に替える前に、塗り終わっている（この検査が何も見ていない）");
      page.isReleased = true; for (const r of held) await r.fallback();
      await page.waitForFunction((all) => all.every((url) => window.readTiles.includes(url)), urls, { timeout: 10000 }).catch(() => { throw new Error("止めておいた枚が、届かない"); });
      must(await page.evaluate(() => window.fillCount) === 0, "写真に替えたあとに、前の塗りが続いている");
      await leavePhoto(page);
      await toFormation(page);
      await waitFor(page, () => { const c = document.querySelector('[data-layer="paint"]');
        return c.getContext("2d").getImageData(0, 0, c.width, c.height).data.some((v, i) => i % 4 === 3 && v > 0); }, "地形分類の色");
      const before = await page.evaluate(() => {
        const c = document.querySelector('[data-layer="paint"]');
        const g = c.getContext("2d", { willReadFrequently: true });
        const d = g.getImageData(0, 0, c.width, c.height).data;
        let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 0) n++;
        return n;
      });
      must(before > 0, "地形分類が 1 画素も塗られていない（⚠ 写真を出す前なのに）");
      must(await page.evaluate(() => window.fillCount) > 0, "塗ったのに、数えていない（この検査が何も見ていない）");
      await toPhoto(page);
      await page.locator(".era").first().click();
      await page.waitForTimeout(1500);
      const r = await page.evaluate(() => {
        const c = document.querySelector('[data-layer="paint"]');
        const g = c.getContext("2d", { willReadFrequently: true });
        const d = g.getImageData(0, 0, c.width, c.height).data;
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

  {
    // **実際に踏んだ**（2026-08-29）: 出典が 1 つも出ていない状態で `develop` に入っていた。
    //   **出典明示は地理院タイルの利用の条件。**
    //   **静的検査は「配信物に書いてある」までしか言えない**（`test/check/next.mjs`）。
    //   **見えていること・覆われていないことは、ここでしか言えない。**
    name: "出典が見えていて、板にも一覧にも覆われない", path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport: SP,
    async check(page) {
      await waitAnswer(page); await waitEras(page);
      const inspect = () => page.evaluate(() => {
        const a = document.querySelector(".attrib__btn"), link = document.querySelector(".attrib__link");
        if (!a || !link) return null;
        const r = a.getBoundingClientRect();
        const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
        const top = document.elementFromPoint(cx, cy);
        return {
          isInView: a.checkVisibility(),
          text: a.textContent.trim(),
          linkTarget: link.getAttribute("href"),
          onScreen: r.top >= 0 && r.left >= 0 && r.bottom <= innerHeight && r.right <= innerWidth,
          isUncovered: !!(top && a.contains(top)),
        };
      });
      const map = await inspect();
      must(map, "出典が 1 つも無い（⚠ 出典明示は地理院タイルの利用の条件）");
      must(map.isInView && map.onScreen && map.isUncovered,
        `出典が見えていないか覆われている: ${JSON.stringify(map)}`);
      must(/国土地理院/.test(map.text), `出典が誰の資料かを言っていない: ${map.text}`);
      must(/maps\.gsi\.go\.jp/.test(map.linkTarget ?? ""), `出典の行き先が地理院ではない: ${map.linkTarget}`);

      // 写真を出しても消えない
      await toPhoto(page);
      await page.locator(".era").first().click();
      await page.waitForTimeout(1200);
      const duringPhoto = await inspect();
      must(duringPhoto?.isInView && duringPhoto.onScreen && duringPhoto.isUncovered,
        `写真を出したら出典が隠れた: ${JSON.stringify(duringPhoto)}`);

      // 「ほか N 種を見る」を開いても覆われない
      await leavePhoto(page);
      await page.waitForTimeout(600);
      await toFormation(page);
      await waitFor(page, () => document.querySelectorAll("#legend li").length > 0, "凡例");
      const more = page.locator(".legend__more button:visible").first();
      if (await more.count()) {
        await more.click(); await page.waitForTimeout(400);
        const duringList = await inspect();
        must(duringList?.isInView && duringList.isUncovered,
          `一覧を開いたら出典が覆われた: ${JSON.stringify(duringList)}`);
      }
      return `「${map.text}」→ ${map.linkTarget}・写真中も一覧中も覆われない`;
    },
  },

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
        return { target, inside: (left + right) / 2, remainingItem: box.scrollWidth - box.clientWidth, separatedFromSave: savedItem.bottom <= b.top, save: savedItem.width >= 44 && savedItem.height >= 44,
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
          await page.locator("#eras .era").nth(i).click();
          const r = await measure(), name = `幅 ${width}・${i + 1} つ目`;
          must(r.target.length === 7 && new Set(r.target.map((t) => t.top)).size === 1, `${name}: 7 つが 1 本に並んでいない`);
          must(r.target.every((t) => t.w >= 43.99 && t.h >= 44), `${name}: 44×44 を割った: ${r.target.map((t) => `${t.w}x${t.h}`)}`);
          must(r.save && r.separatedFromSave && r.overflowing <= 0, `${name}: 保存に重なるか、画面が横にあふれた: ${JSON.stringify(r)}`);
          must(r.target[i].selected && r.target[i].rate > .98, `${name}: 選んだ年代が見えきっていない（${r.target[i].rate}）`);
          if (r.remainingItem <= 1) continue;
          if (i === 3) { must(Math.abs(r.target[3].inside - r.inside) < 2, `${name}: 選んだ年代が真ん中に無い`); continue; }
          const end = r.target.map((t) => t.rate).filter((x) => x > .02 && x < .98);
          must(end.length === 1 && end[0] >= .29 && end[0] <= .71, `${name}: 端の札が半分ほど見えていない（${end.map((x) => x.toFixed(2))}）`);
        }
        if (width === 320 || width === 390) await checkAboveCredit(`幅 ${width}`, 1);
        actual.push(`${width}: ${(await measure()).remainingItem > 1 ? "送る" : "全部"}`);
      }
      await page.evaluate(() => { document.documentElement.style.fontSize = "200%"; }); await page.setViewportSize({ width: 320, height: 568 });
      await checkAboveCredit("幅 320・字 200%", 2);
      must(/280: 送る/.test(actual.join()) && /320: 全部/.test(actual.join()), `入る・入らないの両方を見ていない: ${actual}`);
      return actual.join("・");
    },
  },

  // 狭い幅の「保存」は、どの見かたでも同じ所。ふつうの大きさの端末では、いつも地図の上に浮く。
  ...[[320, 568], [360, 640], [375, 553], [375, 667], [390, 664], [390, 700], [390, 844]].map(([width, height]) => ({
    name: `「保存」は、5 つの見かたで同じ所に浮き、行き来しても、保存しても動かず、何とも重ならない（${width}×${height}）`,
    path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport: { width, height },
    async check(page) {
      const seen = [];
      // 軽井沢は、明治期の記録が無い
      for (const [place, ll] of [["豊洲", TOYOSU], ["金沢", "ll=36.5613,136.6563"], ["軽井沢", "ll=36.3418,138.6353"]]) {
        await page.goto(`${NEXT_BASE}/?${ll}`, { waitUntil: "domcontentloaded" }); await waitAnswer(page); await waitEras(page); await page.waitForTimeout(600);
        // 記録が無いと分かるのは、答えのあと。決まった時間では、混んだ機械で間に合わない
        if (place === "軽井沢") await waitFor(page, () => !document.querySelector('#modes [data-mode="meiji"]').checkVisibility(), "「明治期」が外れた状態");
        const modes = await visibleModes(page);
        must(place === "軽井沢" ? !modes.includes("meiji") && ["map", "land", "photo"].every((m) => modes.includes(m)) : modes.length === 5, `${place}: 見かたの数が違う（この検査が何も見ていない）: ${modes}`);
        for (const m of [...modes, ...modes]) {
          const r = await seeSave(page, m), label = `${place}・${m}`;
          // 低い画面では、横に長い色の意味（読み込めなかった断りつき）が 114px に届くことがある。そのときだけ、そのすぐ上へ逃げる
          const rest = height < 560 && r.below > 114 ? r.below + 4 : 114;
          must(r.isFloating && Math.abs(r.bottom - rest) < .2 && r.right === 12 && r.width === 56 && r.height === 56, `${label}: 「保存」の場所が違う: ${JSON.stringify(r)}`);
          must(!r.hits.length && r.isPressable, `${label}: 「保存」が、${r.hits} に重なるか、押せない`);
        }
        const isSaved = () => page.locator("#save").getAttribute("aria-pressed");
        for (const expected of ["true", "false"]) {
          await page.locator("#save").click(); await waitForWrite(page); await page.waitForTimeout(200);
          const r = await seeSave(page, null);
          must(await isSaved() === expected && (r.bottom === 114 || height < 560) && !r.hits.length, `${place}: 押したら、「保存」が動いたか、1 行に重なる: ${JSON.stringify(r)}`);
        }
        seen.push(`${place} ${modes.length}`);
      }
      return `${seen.join("・")} とも、下のボタンから 114px`;
    },
  })),
  {
    name: "説明を上げると「保存」は板と出典の上へ逃げ、下ろすと戻る。場所を選ぶまでは、どの見かたでも出さない", path: "/", origin: NEXT_BASE, viewport: { width: 390, height: 700 },
    async check(page) {
      await waitAnswer(page); await waitEras(page);
      for (const m of ["map", "land", "photo", "map"]) { await pressSeat(page, m, m); await page.waitForTimeout(300); must(!await page.locator("#save").isVisible(), `場所を選んでいないのに、「保存」が出ている（${m}）`); }
      await page.mouse.click(195, 300); await page.waitForTimeout(1200); await waitAnswer(page);
      const rest = await seeSave(page, "map");
      must(rest.isFloating && rest.bottom === 114, `場所を選んでも、「保存」が決まった所に出ない: ${JSON.stringify(rest)}`);
      await page.locator("#tall").click(); await page.waitForTimeout(400);
      const raised = await seeSave(page, null);
      must(raised.bottom > 180 && !raised.hits.length && raised.isPressable, `説明を上げたら、「保存」が板か出典に隠れる: ${JSON.stringify(raised)}`);
      await page.locator("#close").click(); await page.waitForTimeout(400);
      must((await seeSave(page, null)).bottom === 114, "説明を下ろしても、「保存」が戻らない");
      return `上げると、下のボタンから ${raised.bottom}px`;
    },
  },
  // 浮かべる所が残らない低い画面では、答えの右。境のすぐ前とすぐ後を見る（top.js の seatSave。字の大きさの 20.5 個分）
  ...[[390, 656, 2, true], [390, 655, 2, false], [320, 568, 2, false], [667, 375, 1, true], [667, 328, 1, true], [667, 327, 1, false], [667, 375, 1.5, false]].map(([width, height, scale, isFloating]) => ({
    name: `低い画面の「保存」は、${isFloating ? "浮いたまま" : "答えの右"}で、5 つの見かたとも見えて押せる（${width}×${height}・字 ${scale * 100}%）`,
    path: "/about", origin: NEXT_BASE, viewport: SP,
    check: () => changeText(scale, { width, height }, async (page) => {
      await page.goto(`${NEXT_BASE}/?ll=36.5613,136.6563`, { waitUntil: "domcontentloaded" }); await waitAnswer(page); await waitEras(page); await page.waitForTimeout(600);
      const seen = [];
      for (const m of ["map", "land", "meiji", "photo", "near"]) {
        const r = await seeSave(page, m), floats = isFloating || (m === "photo" && width < 480);   // 縦長の「写真」は、中の切り替えに幅が要るので浮いたまま
        must(r.isFloating === floats, `${m}: 「保存」が${floats ? "浮いていない" : "答えの板に無い"}: ${JSON.stringify(r)}`);
        must(r.isPressable && r.visible >= 24 && !r.hits.length, `${m}: 「保存」が見えないか、押せないか、重なる: ${JSON.stringify(r)}`);
        seen.push(`${m} ${r.visible}px`);
      }
      return seen.join("・");
    }),
  })),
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
      await pressMode("photo"); await page.mouse.click(...dockedPoint); await page.waitForTimeout(100);
      must(await selectedEra() === firstEra, "替えてすぐ、保存のつもりで押したら、年代が替わった");
      await page.waitForTimeout(600); await page.mouse.click(...dockedPoint);
      must(await selectedEra() !== firstEra, "時間を置いて押しても、年代が替わらない（この検査が何も見ていない）");
      await pressMode("map"); await page.mouse.click(...floatingPoint); await page.waitForTimeout(400);
      const after = await belowMark(page);
      must(Math.hypot(after.px - before.px, after.py - before.py) < 1, "「写真」から替えてすぐ、保存が浮いていた所を押したら、場所が変わった");
      return "0.5 秒のあいだは、どちらも変わらない";
    }),
  },
];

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
      await openWhy(page);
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
      // **字を書き写さない。****製品（`KonjakuAnswer`）から借りる**（`.claude/rules/domain.md`）。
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
    // **補助データが 1 つ取れないだけで、画面全体を止めない**（`.claude/rules/javascript.md`）。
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

// **配り物を 1 つずつ落として、「無い」と言わないこと**（hidetzu/konjaku#99）。
//
// **口を 1 つにしたので、落ちたときの言い方も 1 か所で決まる。**
//   **決まったこと自体は、静的検査が見る**（`test/check/next.mjs` ㉖）。
//   **ここが見るのは、画面が何と言うか。**
//
// **掟 §1 そのもの**: **取得できなかった ≠ 存在しなかった。**
//   **実際に踏んでいる**（2026-08-29。周辺の資料を読めなくしても、
//   画面は資料が無い場所とまったく同じだった）。
for (const [name, path, block, sel, say] of [
  ["災害の碑", `/deep?${TOYOSU}`, "**/data/monument/**", "#monLead", /^災害の碑を、うまく読み込めませんでした$/],
]) {
  CASES.push({
    name: `${name}を読めないとき、⚠ 「無い」と言わない`,
    path, origin: NEXT_BASE, viewport: SP,
    setup: (page) => page.route(block, (r) => r.abort()),
    async check(page) {
      // **器ではなく、結果の字を待つ**（`CLAUDE.md` §9）
      await page.waitForFunction((s) => {
        const e = document.querySelector(s);
        return e && !e.hidden && e.innerText.trim();
      }, sel, { timeout: 30000 })
        .catch(() => { throw new Error(`${sel} の字が出ないまま 30 秒たった`); });
      await deepReady(page);   // ほかの節が出そろっても、字が替わらないこと
      const text = await page.evaluate((s) => document.querySelector(s).innerText.trim(), sel);
      must(/読み込めませんでした/.test(text), `読めなかったことを言っていない: ${text.slice(0, 80)}`);
      must(say.test(text), `読めなかったことの言い方が違う: ${text.slice(0, 80)}`);
      // **「無い」と言わない**（掟 §1）
      must(!/ありません。|は無い|残っていません|見つかりませんでした/.test(text),
        `読めなかったのに「無い」と言っている: ${text.slice(0, 120)}`);
      return `「${text.split("\n").pop().trim().slice(0, 40)}…」`;
    },
  });
}

CASES.push({
  // **対照表（`landform.json`）が読めないと、区分の名前を引けない。**
  //   **そのとき「分類できていません」と言うと、分類が無い土地と見分けられない**
  //     （実際に、出しているのは別の字。ここで固定する）。
  name: "区分の対照表を読めないとき、⚠ 「分類が無い」と言わない",
  path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport: SP,
  setup: (page) => page.route("**/data/landform.json", (r) => r.abort()),
  async check(page) {
    await waitAnswer(page);
    // 見出しは明治期の答え。地形を読めなかったことは、その下で言う
    await waitFor(page, () => document.getElementById("glossNote").checkVisibility(), "地形のことを言う");
    const text = await page.evaluate(() => ["gloss", "glossNote"].map((id) => document.getElementById(id).textContent.trim()).join("／"));
    must(/地形分類を、うまく読み込めませんでした/.test(text), `読めなかったことを言っていない: ${text}`);
    // **「分類できていません」は、資料に区分が無い土地の字**（`docs/adr/0056`）。
    //   **読めなかったときに、その字を出さない。**
    must(!/分類できていません/.test(text), `読めなかったのに「分類が無い」と言っている: ${text}`);
    return `「${text}」`;
  },
});

CASES.push({
  // **市区町村の表は、保存の瞬間に 1 回だけ読む。**
  //   **補助データが 1 つ取れないだけで、保存を止めない**（`.claude/rules/javascript.md`）。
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

CASES.push({
  // **文字を大きくして壊れない**（`ui-ux-review` §3）。**v0.1.0 では 1 度も見ていなかった。**
  //   **実際に踏んだ**（2026-08-29。この検査を書いていて見つけた）:
  //     **「なぜそう言える？」を開いて文字を 20px にすると、板が 888px になり、
  //       320px 幅で検索窓と年代が 5 組重なった。****答えの 1 文も画面の外へ出ていた。**
  //     **出典のリンクが、折り返すと 41px になっていた**（擬似要素では届かない）。
  //
  // **見えているかは `checkVisibility()` で見る**（`CLAUDE.md` §9）。
  //   **閉じた `<details>` の中では、`getBoundingClientRect()` が直前の寸法を返し続ける。**
  //   **これも同じ日に踏んだ**（無い不具合を「在る」と報告しかけた）。
  name: "文字を大きくしても、重ならず・はみ出さず・44×44 を割らない",
  path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport: { width: 320, height: 640 },
  setup: enlargeText,
  async check(page) {
    await waitAnswer(page); await waitEras(page);
    // **いちばん高くなる状態で測る。**畳んだままだと、伸びたときの重なりを見られない
    await openPage(page);
    await openWhy(page);
    await page.waitForTimeout(500);
    const r = await page.evaluate(measureCrowding);
    const sheet = await page.evaluate(() => {
      const card = document.getElementById("card").getBoundingClientRect();
      const bar = document.getElementById("bar").getBoundingClientRect();
      return { heightMode: Math.round(card.height),
               offscreenAmount: Math.round(Math.max(0, card.bottom - innerHeight)),
               barOverlapAmount: Math.round(Math.max(0, bar.bottom - card.top)) };
    });
    must(!r.overlapping.length, `文字を大きくしたら、押せるもの同士が重なった: ${r.overlapping.join(" / ")}`);
    must(!r.smallOnes.length, `文字を大きくしたら、44×44 を割った: ${r.smallOnes.map((t) => `${t.text} ${t.w}x${t.h}`).join(" / ")}`);
    must(sheet.offscreenAmount === 0, `板が画面の下へ ${sheet.offscreenAmount}px はみ出している`);
    must(sheet.barOverlapAmount === 0, `板が検索窓に ${sheet.barOverlapAmount}px 掛かっている（⚠ 場所を探せなくなる）`);
    must(!r.horizontalOverflow, "画面が横にあふれている");
    return `板 ${sheet.heightMode}px・押せるもの ${r.pressables} 個・重なり 0・44 割れ 0・はみ出し 0`;
  },
});

CASES.push(
  {
    // **押せるものにフォーカスが行く／目で分かる**（`ui-ux-review` §3）。
    //   **v0.1.0 では 1 度も見ていなかった**（2026-08-29 に測ったら、壊れてはいなかった）。
    // **壊れていなくても残す。****次に壊れたら止まる形にする**（`CLAUDE.md` §2）。
    //
    // **一周は要素そのもので見る。****名前で見ると、同じ字のものがあるだけで止まる**
    //   （2026-08-29 に踏んだ。13 個あるのに「1 個」と出た）。
    name: "Tab で押せるもの全部に行けて、フォーカスが目で分かる",
    path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport: SP,
    async check(page) {
      await waitAnswer(page); await waitEras(page);
      // **いちばん押せるものが多い状態で見る**（畳んだままだと、中の 1 つを見られない）
      await openPage(page);
      await openWhy(page);
      await page.waitForTimeout(400);
      const isVisible = await page.evaluate(() =>
        [...document.querySelectorAll("button, a, summary, input, [tabindex]")]
          .filter((e) => e.checkVisibility())
          .map((e) => (e.textContent || e.id || e.getAttribute("aria-label") || e.tagName).trim().slice(0, 14)));
      await page.evaluate(() => {
        document.body.setAttribute("tabindex", "-1"); document.body.focus();
      });
      const route = [], withoutToken = [];
      for (let i = 0; i < 40; i++) {
        await page.keyboard.press("Tab");
        const cur = await page.evaluate(() => {
          const e = document.activeElement;
          if (!e || e === document.body || e === document.documentElement) return null;
          if (e.dataset.tabSeen) return { fullCircle: true };
          e.dataset.tabSeen = "1";
          const cs = getComputedStyle(e);
          return { name: (e.textContent || e.id || e.getAttribute("aria-label") || e.tagName).trim().slice(0, 14),
                   mark: !(cs.outlineStyle === "none" && cs.boxShadow === "none") };
        });
        if (!cur) continue;          // ブラウザの枠へ抜けただけ。まだ回る
        if (cur.fullCircle) break;
        route.push(cur.name);
        if (!cur.mark) withoutToken.push(cur.name);
      }
      const unreachable = isVisible.filter((n) => !route.includes(n));
      must(!unreachable.length, `Tab で行けない押せるものがある: ${unreachable.join(" / ")}`);
      must(!withoutToken.length, `フォーカスの印が無い: ${withoutToken.join(" / ")}`);
      return `押せるもの ${isVisible.length} 個・Tab で ${route.length} 個・印なし 0`;
    },
  },

  {
    // **明治期が取れなかったときも黙らない**（2026-08-29。Owner 判断）。
    //   **空中写真と挙動を揃える。**
    //   **実際に踏んだ**: **タイルを塞ぐと、行もまとめの 1 行も静かに消え、
    //     利用者には何も起きなかったように見えた。**
    name: "明治期を読めないときも、黙らない",
    path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport: { width: 1440, height: 950 },
    setup: (page) => page.route("**://cyberjapandata.gsi.go.jp/xyz/swale/**", (r) => r.abort()),
    async check(page) {
      await waitAnswer(page);
      await whenShown(page, () => !document.getElementById("meiji").closest(".why__row").hidden);
      await openPage(page);
      await openWhy(page);
      await page.waitForTimeout(400);
      const r = await page.evaluate(() => {
        const row = document.getElementById("meiji").closest(".why__row");
        return { emerges: !row.hidden,
                 meiji: document.getElementById("meiji").textContent.trim(),
                 underfoot: document.getElementById("gloss").textContent.trim(),
                 summary: document.getElementById("sub").textContent.trim(),
                 NONE: window.KonjakuAnswer ? window.KonjakuAnswer.MEIJI_NONE : null };
      });
      must(r.emerges, "明治期を読めないのに、行ごと黙っている（⚠ 周辺と空中写真は言う。⚠ 揃っていない）");
      // **字を書き写さない。****製品（`KonjakuAnswer`）から借りる**（`.claude/rules/domain.md`）。
      //   **写すと、字を直したときに製品ではなく検査が落ちる**（実際に踏んだ）。
      must(r.NONE !== null, "KonjakuAnswer が読み込まれていない（⚠ この検査が何も見ていない）");
      must(r.meiji === r.NONE.unreachable,
        `読めなかったことを言っていない: ${r.meiji}（⚠ 出るべきは「${r.NONE?.unreachable}」）`);
      // **「無い」と混ぜない**（掟 §1）。**読めなかったのに、無いときの字を出さない。**
      for (const k of ["absent", "noClass"])
        must(r.meiji !== r.NONE[k], `読めなかったのに、⚠ 無いときの字（${k}）を出している: ${r.meiji}`);
      // **まとめの 1 行には出さない**（取れていないものを、言えることの行に混ぜない）
      must(!/明治期/.test(r.summary), `まとめに、取れていない明治期が出ている: ${r.summary}`);
      // **「足元と同じ字を使わない」は、ここでは確かめられない。**
      //   **豊洲は足元に区分が在るので、比べる相手が答えの文になる**（必ず違う）。
      //   **足元が「言えないとき」の字になるのは、区分が無い場所だけ。**
      //   **わざと同じ字に戻しても素通りした**（2026-08-29。実際に踏んだ）。
      //   **字の重複は `test/check/next.mjs` が見る。****ここは挙動だけを見る。**
      return `「${r.meiji}」・まとめは「${r.summary}」`;
    },
  },
);

CASES.push({
  // **同じ区分名を、画面で 2 度言わない**（hidetzu/konjaku#362。Owner 決定 1・3）。
  //
  // **前はこうだった**（実測 2026-09-02・`main` = `97df702`・豊洲・375×667）:
  //   説明が `.sub`（y413）、区分名が `#legend`（y572）と `#why`（開くと y456）に分かれ、
  //   **間に別の出典の答えが挟まっていた。**利用者役 7 名中 7 名が「同じことを何度も読んだ」。
  //
  // **数えるのは「水」の字ではない**（字で数えると `旧水部` と `水面` を消す方向へ後押しする。
  //   `CLAUDE.md` §9）。**見るのは「同じ区分名が 2 つの枠に出ていないか」。**
  //
  // **区分名は、カードとは別の道から取る**（凡例。`drawLegend` は別の関数）。
  //   **カードの字をカードから取って比べると、何も確かめていないことになる**（`CLAUDE.md` §9）。
  // 「なぜそう言える？」の表だけは別（2026-12-30。Owner 判断）。どの資料が何と言ったかの一覧なので、名を出す。
  name: "区分名は、「なぜそう言える？」の表に出て、ほかではくり返さない",
  path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport: { width: 1440, height: 950 },
  async check(page) {
    await waitAnswer(page); await toFormation(page);   // 凡例は、色を付けたときだけ在る
    await waitFor(page, () => document.querySelectorAll("#legend li.here").length > 0, "凡例の「ここ」");
    const legendText = (await page.locator("#legend li.here").textContent()).trim();
    await pressSeat(page, "map", "地図");
    await waitFor(page, () => (document.getElementById("meiji")?.textContent ?? "").trim().length > 0,
      "明治期の行");
    await openPage(page);
    await openWhy(page);
    await page.waitForTimeout(400);
    const r = await page.evaluate((legend) => {
      const t = (sel) => (document.querySelector(sel)?.textContent ?? "").trim();
      // 凡例の「ここ」から区分名を取る（カードとは別の道）
      return {
        className: legend.replace(/（ここ）\s*$/, "").trim(),
        legend, ans: t(".ans"), sub: t(".sub"),
        why: (document.getElementById("why")?.textContent ?? "").trim(),
        currentLandRow: t("#name"), meijiRow: t("#meiji"),
        headingCredit: t(".ans__src"),
        rowHeadings: [...document.querySelectorAll(".why__row")]
          .filter((row) => !row.hidden).map((row) => t2(row)),
        READ: window.KonjakuAnswer ? window.KonjakuAnswer.WHY : null,
        SOURCE: window.KonjakuAnswer ? window.KonjakuAnswer.SOURCE : null,
      };
      function t2(row) { return (row.querySelector(".why__k")?.textContent ?? "").trim(); }
    }, legendText);
    must(r.READ !== null && r.SOURCE !== null,
      "KonjakuAnswer が読み込まれていない（⚠ この検査が何も見ていない）");
    must(r.className.length > 0, `凡例から区分名を取れない: ${r.legend}`);
    // **1**: 表のほかで、同じ区分名をくり返さない。見出しの区分名も同じ
    const countOf = (text, name) => text.split(name).length - 1, meijiName = r.meijiRow.split("（")[0];
    must(meijiName && countOf(r.ans + r.sub, meijiName) === 1 && countOf(r.why, meijiName) === 1 && countOf(r.why, r.className) === 1,
      `区分名をくり返している: ${JSON.stringify([r.ans, r.sub, r.why])}`);
    const frame = [["カードの見出し", r.ans], ["カードの 2 行目", r.sub]]
      .filter(([, text]) => text.includes(r.className)).map(([name]) => name);
    must(frame.length === 1,
      `区分名「${r.className}」が ${frame.length} か所に出ている: ${frame.join(" / ") || "どこにも出ていない"}`);
    // **2**: 区分名と、その説明が同じ枠にある（割って置かない）
    const description = await page.evaluate((nm) => window.KonjakuWords.groundGloss(nm), r.className);
    must(description && r.sub.includes(r.className) && r.sub.includes(description),
      `区分名と説明が同じ枠にない: 2 行目「${r.sub}」／説明「${description}」`);
    // **3**: why の行は、どれも出典名を持つ（消すと、何を根拠にしたか追えない）
    for (const heading of r.rowHeadings)
      must(heading.length > 0, `出典名の無い行がある: ${JSON.stringify(r.rowHeadings)}`);
    must(r.rowHeadings.includes(r.SOURCE.landform) && r.rowHeadings.includes(r.SOURCE.meiji),
      `出典名が足りない: ${r.rowHeadings.join(" / ")}`);
    // **4**: 表には、資料ごとに区分名が出る。答えに使った行は、そう名乗る
    must(r.headingCredit === r.SOURCE.meiji,
      `豊洲の答えは明治期から出るはず: ${r.headingCredit}`);
    must(r.meijiRow.endsWith(r.READ.entrySource) && r.ans.includes(meijiName),
      `答えに使った行が、答えの出どころだと言っていない: ${r.meijiRow}`);
    must(r.currentLandRow === r.className + r.READ.landform, `いまの地形の行に、区分名が無い: ${r.currentLandRow}`);
    // **5**: 凡例の「（ここ）」は残す（地図を読むために要る。Owner 決定 2）
    must(/（ここ）/.test(r.legend), `凡例から「（ここ）」が消えた: ${r.legend}`);
    return `区分名「${r.className}」は ${frame[0]} だけ・why は「${r.currentLandRow}」「${r.meijiRow}」`;
  },
});

CASES.push({
  // **深掘り画面は、文章だけで 7.8 画面続いていた**（実測 2026-09-02・本番・豊洲・375×667）。
  //   **利用者役 5 名中 3 名が「目的の情報にたどり着けない」、2 名が「数字が読めない」と言った。**
  //   **足したのは、節の印・数字の目盛り・行き先。****どれも行の中に置くので、縦は増えない。**
  //
  // **見るのは「在ること」だけではない。****印は節ごとに形が違うこと**（同じ形なら識別に効かない）、
  //   **目盛りと帯の長さが値と合っていること**（合っていない図は、嘘をつく図）。
  name: "節の印・数字の目盛りが、深掘り画面に出ている",
  path: `/deep.html?${TOYOSU}`, origin: NEXT_BASE, viewport: SP,
  async check(page) {
    await waitFor(page, () => !document.getElementById("groundSec")?.hidden, "地盤の節");
    await waitFor(page, () => document.querySelectorAll(".ground__bar").length > 0, "見込みの帯");
    const r = await page.evaluate(() => {
      const secs = [...document.querySelectorAll("section.sec")].filter((s) => !s.hidden);
      const mark = secs.map((s) => {
        const svg = s.querySelector("h2 .sec__icon");
        return { id: s.id, shape: svg ? svg.innerHTML.replace(/\s+/g, "") : null };
      });
      const sc = document.querySelector(".scale");
      const amplification = parseFloat([...document.querySelectorAll(".why__v")]
        .map((e) => e.textContent.trim()).find((t) => /^\d+(\.\d+)?$/.test(t)) ?? "NaN");
      return {
        mark,
        tick: sc ? Number(sc.style.getPropertyValue("--p")) : null,
        baseline: sc ? Number(sc.style.getPropertyValue("--base")) : null,
        amplification,
        scale: [...document.querySelectorAll(".scale__note")].map((e) => e.textContent.trim()),
        band: [...document.querySelectorAll(".ground__bar")].map((e) => Number(e.style.getPropertyValue("--p"))),
        value: [...document.querySelectorAll(".ground__v")].map((e) => e.textContent.trim()),
        W: window.KonjakuAnswer ? window.KonjakuAnswer.GROUND : null,
      };
    });
    must(r.W !== null, "KonjakuAnswer が読み込まれていない（⚠ この検査が何も見ていない）");
    // **印は、見えている節すべてに在る**
    const withoutToken = r.mark.filter((x) => !x.shape).map((x) => x.id);
    must(withoutToken.length === 0, `印の無い節がある: ${withoutToken.join(" / ")}`);
    // **形が節ごとに違う。****同じ形を配ると、節の識別には効かない**（在るだけになる）
    const shape = r.mark.map((x) => x.shape);
    must(new Set(shape).size === shape.length,
      `印の形が重なっている（${shape.length} 節に ${new Set(shape).size} 種類）`);
    // **目盛りの長さが、値と合っている**（端は 3.0・基準は 1.0）
    must(Number.isFinite(r.amplification), "増幅率の数字が画面に出ていない");
    must(Math.abs(r.tick - r.amplification / 3) < 0.001,
      `目盛りの長さが値と合っていない: --p=${r.tick} ／ 増幅率 ${r.amplification}`);
    must(Math.abs(r.baseline - 1 / 3) < 0.001, `基準（1.0）の位置がずれている: --base=${r.baseline}`);
    // **物差しの字は製品から借りる**（検査に書き写さない）
    must(r.scale.includes(r.W.amplificationScale),
      `増幅率の物差しが出ていない: ${JSON.stringify(r.scale)}`);
    // **帯の長さは確率そのもの。****震度が上がるほど下がる**（逆なら、図が嘘をついている）
    must(r.band.length === r.value.length && r.band.length >= 2,
      `帯と値の数が合わない: 帯 ${r.band.length} ／ 値 ${r.value.length}`);
    for (let i = 1; i < r.band.length; i++)
      must(r.band[i] <= r.band[i - 1] + 1e-9,
        `帯が震度の順に下がっていない: ${r.band.join(" > ")}`);
    for (const p of r.band) must(p >= 0 && p <= 1, `帯の長さが 0〜1 の外: ${p}`);
    return `印 ${shape.length} 種・目盛り ${r.amplification}/3・帯 ${r.band.map((x) => x.toFixed(2)).join(",")}`;
  },
});

CASES.push({
  // **洪水・津波・高潮・土砂災害は、今昔では判定しない**（hidetzu/konjaku#446。`docs/adr/0090`）。
  //   **公式のほうが凡例も断りも整っている。****渡すのは、いま見ている場所だけ。**
  //
  // **見るのは 3 つ**:
  //   **渡す場所が、いま見ている場所と同じか**（別の場所を開いたら、嘘になる）
  //   **こちらが判定していないこと**（実行時に相手へ 1 本も出していない）
  //   **押せること**（44px を割らない。新しい窓で開く）
  name: "洪水・津波・高潮・土砂災害は、公式のハザードマップへ渡す",
  path: `/deep.html?${TOYOSU}`, origin: NEXT_BASE, viewport: SP,
  async check(page) {
    await waitFor(page, () => !!document.getElementById("hazard"), "ハザードマップへの道");
    const r = await page.evaluate(() => {
      const a = document.getElementById("hazard");
      const b = a.getBoundingClientRect();
      const sec = document.getElementById("groundSec");
      const A = window.KonjakuAnswer;
      const arg = window.KonjakuPlaceArg.readPlace(new URLSearchParams(location.search));
      return {
        href: a.getAttribute("href"), target: a.target, rel: a.rel,
        w: Math.round(b.width), h: Math.round(b.height),
        insideSection: sec.contains(a), tail: sec.lastElementChild === a,
        heading: a.querySelector(".hazard__k")?.textContent.trim(),
        suffix: a.querySelector(".hazard__v")?.textContent.trim(),
        H: A ? { viewLink: A.HAZARD.viewLink, suffix: A.HAZARD.suffix,
                 expected: arg.state === "ok" ? A.HAZARD.url(arg.point) : null } : null,
        // **こちらから相手へ出していない**（出していたら、判定していることになる）
        shownNames: performance.getEntriesByType("resource")
          .filter((x) => x.name.includes("disaportal")).length,
      };
    });
    must(r.H !== null, "KonjakuAnswer が読み込まれていない（⚠ この検査が何も見ていない）");
    must(r.insideSection && r.tail, "地盤と揺れの節の末尾に置かれていない");
    // **渡す先は、製品が組み立てたものと同じ**（検査に URL を書き写さない）
    must(r.H.expected !== null, "場所が読めていない（⚠ この検査が何も見ていない）");
    must(r.href === r.H.expected, `渡す先が、いま見ている場所と違う: ${r.href}`);
    must(/^https:\/\/disaportal\.gsi\.go\.jp\//.test(r.href), `相手が公式ではない: ${r.href}`);
    // **こちらでは判定しない**（実行時に 1 本も出さない）
    must(r.shownNames === 0, `ハザードマップへ ${r.shownNames} 本出している（⚠ 判定していることになる）`);
    // **押せる**（新しい窓で開く。44px を割らない）
    must(r.target === "_blank" && /noopener/.test(r.rel),
      `新しい窓の開き方が違う: target=${r.target} rel=${r.rel}`);
    must(r.w >= 44 && r.h >= 44, `導線が 44px を割っている: ${r.w}x${r.h}`);
    // **字は製品から借りる**（書き写さない）
    must(r.heading === r.H.viewLink, `字が違う: ${r.heading}`);
    must(r.suffix === r.H.suffix, `断りが出ていない: ${r.suffix}`);
    return `${r.w}x${r.h}・${r.href}・外へ ${r.shownNames} 本`;
  },
});

CASES.push({
  // **動きを止めている人の設定を無視しない**（`ui-ux-review` §3）。
  //   **v0.1.0 は、いま動くものを 1 つも持っていない**（実測 2026-08-29: 見えている 83 要素で 0）。
  // **壊れていなくても残す。****次に動きを足した人が、この設定を忘れたら止まる。**
  //
  // **見るのは `reduce` のときだけ。****動きそのものを禁じない**
  //   （止めていない人には動いてよい。そこまで縛ると、間違った主張を固定する）。
  name: "動きを止めている人には、動かさない",
  path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport: SP,
  setup: (page) => page.emulateMedia({ reducedMotion: "reduce" }),
  async check(page) {
    await waitAnswer(page); await waitEras(page);
    // **いちばん要素が多い状態で見る**
    await openPage(page);
    await openWhy(page);
    await page.waitForTimeout(400);
    const r = await page.evaluate(() => {
      const seconds = (s) => (s || "0s").split(",").map((x) => parseFloat(x) || 0);
      const moves = [];
      let seen = 0;
      for (const e of document.querySelectorAll("*")) {
        if (!e.checkVisibility()) continue;
        seen++;
        const cs = getComputedStyle(e);
        const t = Math.max(...seconds(cs.transitionDuration), ...seconds(cs.transitionDelay));
        const a = Math.max(...seconds(cs.animationDuration));
        if (t > 0 || a > 0 || cs.scrollBehavior === "smooth")
          moves.push(`${e.tagName}${e.id ? "#" + e.id : ""} t=${t} a=${a} scroll=${cs.scrollBehavior}`);
      }
      return { seen, moves };
    });
    must(!r.moves.length,
      `動きを止めている人の設定なのに、動くものがある: ${r.moves.slice(0, 4).join(" / ")}`);
    return `見えている ${r.seen} 要素・動くもの 0`;
  },
});

CASES.push({
  // **状態を色と位置だけで言わない**（`ui-ux-review` §3）。
  //   **色が見分けにくい人に、どれを選んでいるかが伝わらない。**
  // **見るのは「字か `aria-*` も変わるか」。****色を変えるなと言っているのではない。**
  //
  // **実測（2026-08-29）**:
  //     保存    星の形が変わる（☆ → ★。字は「保存」のまま）＋ aria-pressed
  //     年代    **字は変わらない。**aria-pressed だけ（目には出ない）
  //     なぜ    印が変わる（▾ → ▴）
  name: "状態を、色と位置だけで言わない",
  path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport: SP,
  async check(page) {
    await waitAnswer(page); await waitEras(page);
    // **色以外に何が変わるかも見る。****色を落としても残るのは、字の太さのほう。**
    //   **実際に絵で確かめた**（2026-08-29。色を全部落とした絵・1 型の絵）。
    const capture = (sel) => page.evaluate((s) => {
      const e = document.querySelector(s);
      const inside = e.querySelector(".era__y") ?? e;
      return { text: e.textContent.trim(), pressed: e.getAttribute("aria-pressed"),
               roadWidths: getComputedStyle(inside).fontWeight };
    }, sel);

    const beforeSave = await capture("#save");
    await page.locator("#save").click();
    await waitFor(page,
      () => document.getElementById("save").getAttribute("aria-pressed") === "true", "保存ずみ");
    const afterSave = await capture("#save");
    must(beforeSave.text !== afterSave.text || beforeSave.pressed !== afterSave.pressed,
      `保存の状態が、色と位置だけで表されている（字も aria-* も変わらない）`);
    must(beforeSave.text !== afterSave.text,
      `保存の状態が、字では分からない（${beforeSave.text} → ${afterSave.text}）`);

    await toPhoto(page);   // 1 つめは、もう選ばれている
    const eraBefore = await capture(".era:nth-child(2)");
    await page.locator(".era").nth(1).click();
    await whenShown(page, () => document.querySelector(".era:nth-child(2)").getAttribute("aria-pressed") === "true");
    const eraAfter = await capture(".era:nth-child(2)");
    // **年代は、いま aria-pressed だけで表している。****字は変わらない。**
    //   **`ui-ux-review` §3 は「字か aria-* も」なので、これは満たしている。**
    //   **満たしているところで止める。****ここで「字も変えろ」と足すと、
    //     決めていない主張を検査が固定する**（`CLAUDE.md` §9）。
    must(eraBefore.pressed !== eraAfter.pressed,
      `年代の状態が、色と位置だけで表されている（aria-pressed が変わらない）`);
    // **目でも、色を落として残るものが要る。****字の太さがそれ**（400 → 700）。
    //   **枠の太さは変わらない**（1px のまま。変わるのは枠の色）。
    must(eraBefore.roadWidths !== eraAfter.roadWidths,
      `年代の状態が、色でしか変わらない（字の太さが ${eraBefore.roadWidths} のまま）`);

    const why = await page.evaluate(() => {
      const d = document.getElementById("why"), s = d.querySelector("summary");
      const before = getComputedStyle(s, "::after").content;
      d.open = !d.open;
      const after = getComputedStyle(s, "::after").content;
      d.open = !d.open;
      return { before, after };
    });
    must(why.before !== why.after,
      `開いているかが、色と位置だけで表されている（印が変わらない: ${why.before}）`);
    return `保存「${beforeSave.text}」→「${afterSave.text}」・年代 aria-pressed ${eraBefore.pressed}→${eraAfter.pressed}・なぜ ${why.before}→${why.after}`;
  },
});

CASES.push({
  // **`docs/adr/0048` の 3（URL で手渡す）の、いちばん小さいぶん。**
  //   **URL には元から座標が入る**（`?ll=`）。**読む口も書く口も 1 か所。**
  //   **実測（2026-08-29）**: **地図を動かしても年代を押しても URL は開いたときのまま。**
  //     **共有のボタンも無く、アドレス欄を手で写すしかなかった。**
  //
  // **年代は送らない**（2026-08-29。Owner 判断）。**送るのは場所だけ。**
  // **押したあとに何が起きたかを、必ず字で言う**（`docs/adr/0026`）。
  name: "いまの場所のリンクを送れて、開くと同じ場所に戻る",
  path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport: SP,
  // **写す口は、許可が要る。****実物のブラウザでは利用者の操作で許可される。**
  setup: (page) => page.context().grantPermissions(["clipboard-read", "clipboard-write"],
    { origin: NEXT_BASE }),
  async check(page) {
    await waitAnswer(page);
    await waitFor(page, () => !document.getElementById("share").hidden, "この場所を共有"); await openPage(page);
    const target = await page.evaluate(() => {
      const b = document.getElementById("share").getBoundingClientRect();
      return { w: Math.round(b.width), h: Math.round(b.height) };
    });
    must(target.w >= 44 && target.h >= 44, `送るの的が 44×44 を割っている: ${target.w}x${target.h}`);

    // **いま見ている場所が入ること。****開いたときの URL をそのまま返さない**
    const previousTarget = await page.locator("#deepLink").getAttribute("href");
    await page.locator("#tall").click();   // 説明を下ろして、地図を引く
    await page.mouse.move(180, 300);
    await page.mouse.down();
    await page.mouse.move(130, 250, { steps: 6 });
    await page.mouse.up();
    await whenShown(page, (before) => { const a = document.getElementById("deepLink"); return !a.hidden && a.getAttribute("href") !== before; }, previousTarget);
    await waitAnswer(page);
    await openPage(page);
    // **中身は写した字で見る**（端末の共有の口はブラウザでは開かない）
    await page.evaluate(() => navigator.clipboard.writeText("x"));
    await page.locator("#share").click();
    await page.waitForTimeout(600);
    const after = await page.evaluate(async () => ({
      text: document.getElementById("shareText").textContent.trim(),
      didCopy: await navigator.clipboard.readText().catch(() => null),
    }));
    must(after.didCopy, "リンクを写せなかった（⚠ 検査の権限か、⚠ 実装の不具合）");
    must(/[?&]ll=/.test(after.didCopy), `リンクに場所が入っていない: ${after.didCopy}`);
    // **いま見ている場所が入ること。****開いたときの URL をそのまま返していないか。**
    //   **実際に踏んだ**（2026-08-29）: **`location.search` をそのまま返す形に壊しても
    //     素通りした。****「ll= が在る」だけでは、動かした結果が入っているとは言えない。**
    const whenOpened = new URLSearchParams(TOYOSU).get("ll");
    const sentTo = new URLSearchParams(after.didCopy.split("?")[1] ?? "").get("ll");
    must(sentTo && sentTo !== whenOpened,
      `地図を動かしたのに、⚠ 開いたときの場所を送っている（${whenOpened} → ${sentTo}）`);
    // **年代は送らない**
    must(!/[?&]era=/.test(after.didCopy), `リンクに年代が入っている（⚠ 送るのは場所だけ）: ${after.didCopy}`);
    // **空の指定を配らない**（受け取った人に壊れた URL に見える）
    must(!/[?&]q=(&|$)/.test(after.didCopy), `リンクに空の指定が入っている: ${after.didCopy}`);
    // **押したあとに何が起きたかを字で言う**
    must(after.text !== "この場所を共有", `押したのに、字が変わらない（⚠ 何が起きたか分からない）: ${after.text}`);

    // **開くと、同じ場所に戻ること**（ここまで見ないと「送れた」と言えない）
    const sent = after.didCopy.replace(/^https?:\/\/[^/]+/, "");
    await page.goto(NEXT_BASE + sent, { waitUntil: "domcontentloaded" });
    await waitAnswer(page);
    const returned = await page.evaluate(() =>
      new URLSearchParams(location.search).get("ll"));
    must(returned === sentTo, `送ったリンクを開いても、同じ場所にならない（${sentTo} → ${returned}）`);
    return `的 ${target.w}x${target.h}・「${after.text}」・${whenOpened} → ${sentTo}`;
  },
});

CASES.push({
  name: "「くわしく」と「この場所を共有」は、板を上げたときだけ、どの見かたでも同じ並びで出る",
  path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport: SP,
  async check(page) {
    await waitAnswer(page);
    const seen = [];
    for (const m of ["map", "land", "meiji", "near"]) {
      await page.locator(`#modes [data-mode="${m}"]`).click();
      await page.waitForFunction((m) => document.getElementById("app").dataset.mode === m, m, { timeout: 5000 });
      if (await page.evaluate(() => document.getElementById("app").dataset.tall === "more")) await page.locator("#close").click();
      must(!await page.locator("#share").isVisible(), `${m}: 低い板に「この場所を共有」が出ている`);
      await openPage(page);
      const r = await page.evaluate(() => {
        const boxOf = (i) => document.getElementById(i).getBoundingClientRect();
        const depthCount = boxOf("deepLink"), sentItem = boxOf("share"), closedState = boxOf("close"), answerTexts = boxOf("gloss");
        return { level: Math.abs(depthCount.top - sentItem.top), width: Math.abs(depthCount.width - sentItem.width), order: sentItem.left - depthCount.right, bottom: depthCount.top - answerTexts.bottom, closedState: answerTexts.top - closedState.bottom, right: innerWidth - closedState.right };
      });
      must(r.level <= 1 && r.width <= 1 && r.order > 0 && r.bottom >= 0 && r.closedState >= -1 && r.right <= 16, `${m}: 並びが違う: ${JSON.stringify(r)}`);
      seen.push(m);
    }
    return seen.join("・");
  },
});

// 狭い幅には「なぜそう言える？」が無い。読めなかったことと、明治期の地図に色が無いことは、答えの下で言う。
for (const [name, ll, action, reason, isStuck] of [
  ["明治期の地図に色が無い", "ll=35.6717,139.7965", null, "noClass"],
  ["明治期の地図を読めない", TOYOSU, (r) => r.abort(), "unreachable"],
  ["明治期の地図が、いつまでも来ない", TOYOSU, () => {}, "unreachable", true],
]) CASES.push({
  name: `スマホの地図は、根拠の表を出さず、答えの下で言う（${name}）`,
  path: `/?${ll}`, origin: NEXT_BASE, viewport: SP,
  async setup(page) {
    if (isStuck) await holdTimeouts(page);
    if (action) await page.route("**://cyberjapandata.gsi.go.jp/xyz/swale/**", action);
  },
  async check(page) {
    if (isStuck) await expireTimeouts(page, (url) => url.includes("/xyz/swale/"), 8000);   // 決めた上限は 8 秒
    await waitAnswer(page); await openPage(page);
    const needed = await page.evaluate((k) => KonjakuAnswer.meijiNone(k, KonjakuAnswer.SOURCE.meiji), reason);
    await waitFor(page, () => document.getElementById("glossNote").checkVisibility(), "答えの下の断り");
    const r = await page.evaluate(() => ({ note: document.getElementById("glossNote").textContent, why: document.getElementById("why").checkVisibility(), text: document.getElementById("app").innerText }));
    must(needed && r.note === needed, `答えの下で「${needed}」と言わない: ${r.note}`);
    must(!r.why && !/なぜそう言える/.test(r.text), "スマホの地図に、根拠の表が残っている");
    // 広げて PC の形になったら、表が出る
    await page.setViewportSize({ width: 1440, height: 950 });
    await waitFor(page, () => document.querySelector(".why__sum").checkVisibility(), "広げたあとの「なぜそう言える？」");
    await openWhy(page);
    await waitFor(page, () => document.getElementById("name").checkVisibility(), "広げたあとの、いまの地形");
    return `「${r.note}」`;
  },
});

// 最後の行に 1〜2 字だけ残さない。答え、読み物の見出し、「近く」の一覧で見る。
for (const width of [320, 390]) for (const [spot, ll] of [["豊洲", TOYOSU], ["金沢", "ll=36.5613,136.6563"]]) CASES.push({
  name: `最後の行が 1〜2 字だけにならない（${spot}・${width}px）`,
  path: `/?${ll}`, origin: NEXT_BASE, viewport: { width: width, height: 740 },
  async check(page) {
    let seen = 0;
    const measure = async (caseName, select) => {
      const listItems = await page.evaluate((select) => [...document.querySelectorAll(select)].filter((e) => e.checkVisibility() && e.textContent.trim()).map((e) => {
        const row = new Map(), w = document.createTreeWalker(e, NodeFilter.SHOW_TEXT), q = document.createRange();
        for (let n; (n = w.nextNode());) for (let i = 0; i < n.length; i++) {
          if (!n.data[i].trim()) continue;
          q.setStart(n, i); q.setEnd(n, i + 1);
          const y = Math.round(q.getBoundingClientRect().bottom); row.set(y, (row.get(y) ?? "") + n.data[i]);
        }
        const inOrder = [...row].sort((a, b) => a[0] - b[0]).map(([, t]) => t);
        return { text: e.textContent.trim(), rows: inOrder.length, last: inOrder.at(-1) };
      }), select);
      must(listItems.length, `${caseName}: 見る字が無い`);
      seen += listItems.length;
      for (const l of listItems) must(l.rows === 1 || [...l.last].length > 2, `${caseName}: 最後の行が「${l.last}」だけ（${l.text}）`);
    };
    await waitAnswer(page); await openPage(page); await measure("答え", ".ans, .sub, .note");
    await pressSeat(page, "near", "近く"); await openPage(page);
    await waitFor(page, () => document.querySelector(".near-list__name")?.checkVisibility(), "「近く」の一覧");
    await measure("「近く」の一覧", ".near-list__name, .near-list__note");
    await page.goto(`${NEXT_BASE}/deep?${ll}`, { waitUntil: "domcontentloaded" });
    await waitFor(page, () => (document.getElementById("gloss")?.textContent ?? "").trim().length > 2 && !document.getElementById("gloss").textContent.includes("調べて"), "読み物の答え");
    await measure("読み物", ".ans, .ans__sub, .note");
    return `${seen} か所`;
  },
});

// 「この場所を共有」で写せなかったときの字は長い。狭い幅と、大きい字でも切らない（切れると、写せたのかが分からない）。
for (const [width, fontScale] of [[320, 1], [390, 1], [320, 2], [390, 2]]) CASES.push({
  name: `「この場所を共有」で写せなかったと言う字が、切れず、はみ出さない（${width}px${fontScale > 1 ? "・字 200%" : ""}）`,
  path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport: { width: width, height: 740 },
  setup: (page) => page.addInitScript(() => {
    Object.defineProperty(navigator, "share", { value: undefined, configurable: true });
    Object.defineProperty(navigator, "clipboard", { value: { writeText: async () => { throw new Error("写せない（わざと）"); } }, configurable: true });
  }),
  async check(page) {
    if (fontScale > 1) {   // ブラウザの設定で大きくする。:root の字だけ替えると、背の低い画面の CSS（max-height の rem）が効かない
      await (await page.context().newCDPSession(page)).send("Page.setFontSizes", { fontSizes: { standard: 16 * fontScale, fixed: 13 * fontScale } });
      await page.reload();
      must(await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).fontSize)) === 16 * fontScale, "字が大きくなっていない");
    }
    await waitAnswer(page);
    await openPage(page);
    const level = () => page.evaluate(() => { const r = document.createRange(); r.selectNodeContents(document.getElementById("shareText")); return new Set([...r.getClientRects()].map((x) => Math.round(x.top))).size; });
    must(await level() === 1, "押す前の「この場所を共有」が、1 行に収まっていない");
    await page.locator("#share").click();
    await waitFor(page, () => document.getElementById("shareText").textContent === KonjakuAnswer.COPY.failed, "写せなかったと言う");
    const r = await page.evaluate(() => {
      const t = document.getElementById("shareText"), b = document.getElementById("share"), box = b.getBoundingClientRect();
      const neighbor = document.getElementById("deepLink").getBoundingClientRect();
      return { missing: Math.max(t.scrollWidth - t.clientWidth, t.scrollHeight - t.clientHeight, b.scrollWidth - b.clientWidth), left: box.left, right: box.right, height: box.height,
        overlapping: neighbor.top < box.bottom - 1 && box.top < neighbor.bottom - 1 ? neighbor.right - box.left : 0, x: document.documentElement.scrollWidth - innerWidth };
    });
    must(r.missing <= 1 && r.left >= 0 && r.right <= width && r.height >= 44 && r.overlapping <= 1 && r.x <= 0, `字が切れたか、はみ出した: ${JSON.stringify(r)}`);
    return `幅 ${Math.round(r.right - r.left)}・高さ ${Math.round(r.height)}・${await level()} 行`;
  },
});

CASES.push({
  // **場所のリンクも、共有シートへ URL だけを渡す**（2026-10-10 に足した）。
  //   **手渡し（`/saved` → `/take#…`）には、同じ主張の検査が既にある**
  //     （「手渡しのリンクは、共有シートへ URL だけを渡す」）。
  //   **こちら（トップの「この場所を共有」）には無かった。****だから、字を添えても何も落ちない。**
  // **なぜ添えてはいけないか**（Owner が実機で 2 度踏んだ。2026-08-31 に主張を入れ替えた）:
  //   **受け取ったアプリが、題・説明・URL をつなげて 1 本の字にする。**
  //   **つなぎ方は向こうが決めるので、こちらでは前にも後ろにも置けない。**
  //   **2 度目は URL の末尾に字が付いていて、貼っても開けなかった。**
  // **手元の Chromium に `navigator.share` は無い。****上のケースは写す道しか通っていない。**
  //   **持っているふりをして、渡す荷物を見る。**
  name: "場所のリンクも、共有シートへ URL だけを渡す",
  path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport: SP,
  setup: (page) => page.addInitScript(() => {
    globalThis.__provided = null;
    Object.defineProperty(navigator, "share", {
      configurable: true,
      value: async (d) => { globalThis.__provided = d; },
    });
  }),
  async check(page) {
    await waitAnswer(page);
    // **答えが出てから押す**（判定が出ていない場所では、そもそも押せる形にしていない）。
    await waitFor(page, () => !document.getElementById("share").hidden, "この場所を共有");
    // **板が落ち着くまで待つ**（明治期の往復が残っているうちは、見出しが差し替わる）。
    await waitEras(page); await openPage(page);
    await page.locator("#share").click();
    await waitFor(page, () => globalThis.__provided, "共有シートへ渡すもの");
    const provided = await page.evaluate(() => globalThis.__provided);
    const keyName = Object.keys(provided).sort().join(",");
    must(keyName === "url", `URL 以外も渡している（${keyName}）。⚠ 貼ったときに 1 本につながる`);
    must(/[?&]ll=/.test(provided.url ?? ""),
      `渡したものに場所が入っていない: ${String(provided.url).slice(0, 60)}`);
    // **地名を入れない**（共有シートの先に地名が残る。`docs/adr/0008` の主旨）
    must(!/豊洲/.test(provided.url), `渡した URL に地名が入っている: ${provided.url.slice(0, 60)}`);
    // **共有から来たことが読めるように、印が付いていること**（2026-10-10。`docs/adr/0116`）。
    //   **実測（2026-10-09）**: **共有を押した 10 件に対し、場所つき URL で始まった訪問 13 件のうち
    //     12 件が `direct`。****印が無いと、共有が効いたかを読めない。**
    //   **自分の別の端末へ渡す handoff には付けない**（あれは共有ではない。`public/pages/saved-page.js`）。
    must(/[?&]from=share\b/.test(provided.url ?? ""),
      `渡した URL に共有の印が無い: ${String(provided.url).slice(0, 80)}`);
    return `渡したのは ${keyName} だけ（${provided.url.length} 文字・共有の印つき）`;
  },
});

CASES.push({
  // 左に板、残りは全部地図（2026-12-30。Owner が形を決めた）。板の幅は、1024 から 400、700 から 320。
  //   前は真ん中の柱を地図に重ねていて、選んだ場所のすぐ南が隠れた。
  //   押すものを画面の左右に散らさない（2026-08-29 に 3 列にして「操作しづらい」が出た）のは、いまも同じ。
  name: "広い幅では、押すものが左の板にまとまり、板も出典も、地図の真ん中の「ここ」に掛からない",
  path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport: PC,
  async check(page) {
    await waitAnswer(page); await waitEras(page);
    await waitFor(page, () => !document.getElementById("share").hidden, "判定");
    await page.locator("#save").click();
    await whenShown(page, () => document.getElementById("save").getAttribute("aria-pressed") === "true");
    const output = [];
    for (const [width, height, sheetWidth, fontScale = 1] of [[1440, 950, 400], [1024, 768, 400], [1023, 768, 320], [700, 900, 320], [1280, 360, 400], [844, 390, 320], [1280, 800, 400, 2], [700, 900, 320, 2]]) {
      const name = `${width}×${height}・字 ${fontScale * 100}%`;
      await page.setViewportSize({ width: width, height: height });
      await page.evaluate((fontScale) => { document.documentElement.style.fontSize = `${fontScale * 100}%`; }, fontScale);
      await waitFor(page, () => {
        const sandbox = document.getElementById("map").getBoundingClientRect(), mark = document.querySelector("#map .me").getBoundingClientRect();
        return Math.abs(mark.top + mark.height / 2 - sandbox.top - sandbox.height / 2) <= 1 && Math.abs(mark.left + mark.width / 2 - sandbox.left - sandbox.width / 2) <= 1;
      }, `${name}: 「ここ」が、地図の見えている所の真ん中に在る形`);
      const r = await page.evaluate(() => {
        const boxOf = (s) => { const b = document.querySelector(s).getBoundingClientRect(); return { left: b.left, top: b.top, right: b.right, bottom: b.bottom }; };
        const pressable = [...document.querySelectorAll("button, a, summary, input")].filter((e) => e.checkVisibility() && !e.closest(".brand, .attrib"));
        // 背の低い画面では、見かたのボタンごと送る外の器が、見える板（送れば全部読めることは、次の検査が見る）
        const credit = boxOf(".attrib"), inside = document.elementFromPoint((credit.left + credit.right) / 2, (credit.top + credit.bottom) / 2);
        return { map: boxOf("#map"), band: boxOf(".brand"), sheet: boxOf(getComputedStyle(document.getElementById("card")).overflowY === "visible" ? "#bottom" : "#card"), search: boxOf("#bar"), credit, label: boxOf(".me-label"), mark: boxOf(".me"),
          count: pressable.length, outside: pressable.filter((e) => { const b = e.getBoundingClientRect(); return b.left < 0 || b.right > document.getElementById("map").getBoundingClientRect().left; }).map((e) => e.id || e.className),
          creditVisible: !!inside?.closest(".attrib"), screen: [innerWidth, innerHeight], x: document.documentElement.scrollWidth - innerWidth };
      });
      must(r.map.left === sheetWidth && r.map.right === width && r.map.top === r.band.bottom && r.map.bottom === height, `${name}: 地図が、板と帯の残り全部でない: ${JSON.stringify(r.map)}`);
      must(r.count >= 6 && !r.outside.length, `${name}: 押すものが、左の板の外に在る（${r.count} 個のうち ${r.outside.join("・")}）`);
      must(r.sheet.left >= 0 && r.sheet.right <= sheetWidth && r.sheet.top >= r.search.bottom && r.sheet.bottom <= height && r.sheet.bottom - r.sheet.top > 80, `${name}: 答えの板が、検索の下から画面の下までに収まっていない: ${JSON.stringify(r.sheet)}`);
      must(r.creditVisible && r.credit.left >= sheetWidth && r.credit.right <= width && r.credit.bottom <= height && r.credit.bottom > height - 60 && r.credit.right > width - 60, `${name}: 出典が、地図の右下に見えていない: ${JSON.stringify(r.credit)}`);
      for (const caseName of ["label", "mark"]) must(r[caseName].right < r.credit.left || r[caseName].bottom < r.credit.top, `${name}: 出典が「ここ」に掛かっている`);
      must(r.x <= 0, `${name}: 横に ${r.x}px あふれている`);
      output.push(`${name}: 板 ${sheetWidth}`);
    }
    // 板の中を送っても、出典は動かない
    const before = (await page.locator(".attrib").boundingBox()).y;
    const couldSend = await page.locator("#card").evaluate((e) => { e.scrollTop = 200; return e.scrollTop; });
    must(couldSend > 0, "板の中を送れない（この検査が何も見ていない）");
    must((await page.locator(".attrib").boundingBox()).y === before, "板の中を送ると、出典も動く");
    return output.join(" ／ ");
  },
});

CASES.push({
  name: "広い幅の 5 つの見かたは、検索のすぐ下に切れずに並び、色は「成り立ち」と「明治期」だけに付く",
  path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport: PC,
  async check(page) {
    await waitAnswer(page); await waitEras(page);
    const fill = () => page.evaluate(() => { const c = document.querySelector('[data-layer="paint"]');
      return c.getContext("2d").getImageData(0, 0, c.width, c.height).data.some((v, i) => i % 4 === 3 && v > 0); });
    must(await page.evaluate(() => document.getElementById("app").dataset.mode) === "map" && !await fill(), "初めの「地図」に、色が付いている");
    for (const [m, name, color] of [["land", "成り立ち", true], ["map", "地図", false], ["meiji", "明治期", true], ["near", "近く", false], ["photo", "写真", false], ["map", "地図", false]]) {
      await pressSeat(page, m, name);
      if (color) await waitFor(page, () => document.querySelectorAll("#legend li").length > 0, `${name}の色の意味`); else await page.waitForTimeout(400);
      must(await fill() === color && await page.locator("#legend li i").first().isVisible() === color, `「${name}」で、色か、その意味の出方が違う`);
    }
    const output = [];
    for (const [width, height, fontScale] of [[1440, 950, 1], [1024, 768, 1], [1023, 768, 1], [700, 900, 1], [1280, 360, 1], [1280, 800, 2], [700, 900, 2]]) {
      const name = `${width}×${height}・字 ${fontScale * 100}%`;
      await page.setViewportSize({ width: width, height: height });
      await page.evaluate((fontScale) => { document.documentElement.style.fontSize = `${fontScale * 100}%`; }, fontScale);
      await page.waitForTimeout(300);
      const r = await page.evaluate(() => {
        const boxOf = (e) => e.getBoundingClientRect(), [field, items, sheet] = ["bar", "modes", "card"].map((id) => document.getElementById(id));
        const slotButtons = [...items.querySelectorAll("[data-mode]")].filter((b) => b.checkVisibility());
        return { name: slotButtons.map((b) => b.textContent.trim()).join(), level: new Set(slotButtons.map((b) => Math.round(boxOf(b).top))).size,
          offenders: slotButtons.filter((b) => { const q = document.createRange(); q.selectNodeContents(b.querySelector("span")); const text = q.getBoundingClientRect(), s = boxOf(b);
            return s.width < 44 || s.height < 44 || text.left < s.left || text.right > s.right || s.left < 0 || s.right > boxOf(document.getElementById("map")).left; }).map((b) => b.textContent.trim()),
          visualOrder: boxOf(field).bottom <= boxOf(items).top && boxOf(items).bottom <= boxOf(sheet).top + 1,
          tabOrder: [[field, items], [items, sheet]].every(([a, b]) => a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) };
      });
      must(r.name === "地図,成り立ち,明治期,写真,近く" && !r.offenders.length, `${name}: 席が違うか、切れるか、44px を割る: ${JSON.stringify(r)}`);
      must(r.visualOrder && r.tabOrder, `${name}: 検索・見かた・中身の順でない: ${JSON.stringify(r)}`);
      output.push(`${name}: ${r.level} 段`);
    }
    // 狭い幅へ替えると下の帯になり、選んでいた見かたは残る
    await pressSeat(page, "land", "成り立ち");
    await page.evaluate(() => { document.documentElement.style.fontSize = ""; });
    await page.setViewportSize(SP);
    await waitFor(page, () => { const m = document.getElementById("modes"); return getComputedStyle(m).position === "fixed" && !!(document.getElementById("card").compareDocumentPosition(m) & Node.DOCUMENT_POSITION_FOLLOWING); }, "狭い幅の下の帯");
    must(await page.evaluate(() => document.getElementById("app").dataset.mode) === "land", "幅を替えたら、選んでいた見かたが消えた");
    return output.join(" ／ ");
  },
});

// 何度も短く待つ検査で、passTime より速く ms を過ごす。返事と、CSS の動きは、本当に終わるまで待つ
const skipTime = async (page, ms) => {
  const drawn = () => page.evaluate(() => Promise.allSettled(document.getAnimations().filter((a) => a.effect.getComputedTiming().endTime < Infinity).map((a) => a.finished)).then(() => {}));
  const answered = async () => { for (let i = 0; i < 100 && page.flying.size; i++) await new Promise((f) => setTimeout(f, 20)); };
  await drawn(); await answered();
  await runInSteps(page, ms, answered);
  await drawn(); await answered(); await drawn();
};
CASES.push({
  name: "広い幅では、保存・くわしく・共有をいつも板の下に見せ、背の低い画面でも答えが読める",
  path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport: PC, setup: watchTime,
  async check(page) {
    await waitAnswer(page); await waitEras(page);
    await waitFor(page, () => !document.getElementById("save").hidden && !document.getElementById("share").hidden, "3 つのボタン");
    const output = [];
    for (const [width, height, fontScale, level] of [[1440, 950, 1, 1], [1024, 768, 1, 1], [1023, 768, 1, 1], [700, 900, 1, 1], [1280, 360, 1, 1], [844, 390, 1, 1], [1280, 800, 2, 2], [700, 900, 2, 2], [844, 390, 2, 1]]) {
      const name = `${width}×${height}・字 ${fontScale * 100}%`;
      await page.setViewportSize({ width: width, height: height });
      await page.evaluate((fontScale) => { document.documentElement.style.fontSize = `${fontScale * 100}%`; }, fontScale);
      for (const [m, shownMarks] of [["map", "地図"], ["land", "成り立ち"], ["meiji", "明治期"], ["photo", "写真"], ["near", "近く"]]) {
        await pressSeat(page, m, shownMarks);
        await skipTime(page, 300);
        const r = await page.evaluate(() => {
          const sheet = document.getElementById("card"), row = document.querySelector(".act__row"), boxOf = (e) => e.getBoundingClientRect();
          const click = ["save", "deepLink", "share"].map((id) => document.getElementById(id)), offenders = [], spot = [];
          // 中身の終わり。畳んだ器や、外に出ている物は数えない
          const finished = () => Math.max(...[...sheet.querySelectorAll(".head, .edge, #legend li, .fold > *")].filter((e) => e.checkVisibility() && boxOf(e).height).map((e) => boxOf(e).bottom));
          const send = (y) => { for (const e of [sheet, sheet.parentNode]) e.scrollTop = y; };   // 背の低い画面では、外の器ごと送る
          for (const y of [0, 1e6]) { send(y); spot.push(Math.round(boxOf(row).bottom)); }
          const clearance = boxOf(row).top - finished();
          for (const b of click) {
            const q = boxOf(b), top = document.elementFromPoint(q.left + q.width / 2, q.top + q.height / 2);
            if (q.height < 44 || q.width < 44 || q.left < boxOf(sheet).left || q.right > boxOf(sheet).right || b.scrollWidth > b.clientWidth + 1 || !b.contains(top)) offenders.push(b.textContent.trim());
          }
          // 送らなくても、答えの 1 行めが、検索欄と 3 つのボタンのあいだに見える
          send(0);
          const answer = document.getElementById("gloss");
          const oneLine = parseFloat(getComputedStyle(answer).lineHeight), isVisible = Math.min(boxOf(answer).bottom, boxOf(row).top) - Math.max(boxOf(answer).top, boxOf(sheet.parentNode).top);
          return { offenders, spot, bottom: Math.round(boxOf(sheet.parentNode).bottom), clearance, oneLine, isVisible, x: sheet.scrollWidth - sheet.clientWidth,
            level: new Set(click.map((b) => Math.round(boxOf(b).top))).size, lineCount: (() => { const t = document.getElementById("shareText"); return Math.round(boxOf(t).height / parseFloat(getComputedStyle(t).lineHeight)); })(), width: click.map((b) => Math.round(boxOf(b).width)) };
        });
        must(!r.offenders.length && r.x <= 0, `${name}・${shownMarks}: 押せないか、切れる: ${JSON.stringify(r)}`);
        must(r.spot.every((y) => y === r.bottom) && r.clearance >= 8, `${name}・${shownMarks}: 板の下に留まらないか、中身とくっつく: ${JSON.stringify(r)}`);
        must(r.isVisible >= Math.floor(r.oneLine), `${name}・${shownMarks}: 答えが 1 行も見えない: ${JSON.stringify(r)}`);
        must(r.level === level && r.lineCount <= 2 && (fontScale > 1 || Math.max(...r.width) - Math.min(...r.width) <= 1), `${name}・${shownMarks}: 同じ幅の 1 列（字が大きいときは、幅が違うか 2 段）でない: ${JSON.stringify(r)}`);
      }
      output.push(`${name}: ${level} 段`);
    }
    // 保存した直後の 1 行も、留めた所に出る
    await page.evaluate(() => { document.documentElement.style.fontSize = ""; }); await page.setViewportSize(PC);
    await page.locator("#save").click(); await waitForWrite(page);
    const oneLine = await page.locator("#did").boundingBox(), save = await page.locator("#save").boundingBox();
    must(/保存しました/.test(await page.locator("#did").innerText()) && oneLine.y + oneLine.height <= save.y && save.y + save.height <= PC.height, `保存した直後の 1 行が、ボタンの上に出ない: ${JSON.stringify({ oneLine, save })}`);
    // 境目や色の一覧は、保存より遅れて届くことがある。中身が伸びても、1 行は動かない（前は、画面の外へ押し下げられた）
    await page.evaluate(() => { document.querySelector(".head").insertAdjacentHTML("afterend", '<p style="height:60rem"></p>'); });
    must(JSON.stringify(await page.locator("#did").boundingBox()) === JSON.stringify(oneLine), "中身が遅れて伸びると、保存した直後の 1 行が動く");
    // 字が大きくて 1 行が折れても、ボタンは切れず、幅も変わらない
    await page.locator("#save").click(); await waitForWrite(page);
    await page.setViewportSize({ width: 700, height: 900 }); await page.evaluate(() => { document.documentElement.style.fontSize = "200%"; });
    const buttons = () => page.evaluate(() => ["save", "deepLink", "share"].map((id) => { const b = document.getElementById(id); return { width: b.getBoundingClientRect().width, cut: b.scrollWidth > b.clientWidth + 1 }; }));
    const after = await buttons();
    must(/外しました.*元に戻す/.test(await page.locator("#did").innerText().then((t) => t.replace(/\s/g, ""))), "外した直後の 1 行が出ていない（この検査が何も見ていない）");
    await page.evaluate(() => document.getElementById("did").replaceChildren());
    must(!after.some((b) => b.cut) && JSON.stringify(after) === JSON.stringify(await buttons()), `外した直後の 1 行で、ボタンが切れるか、幅が変わる: ${JSON.stringify(after)}`);
    return output.join(" ／ ");
  },
});

// 低くて、字も大きい横の画面。ブラウザの字の設定では @media の rem も変わるので、html の字だけを替える上の検査では見えない。
for (const [width, height, font, scale] of [[844, 390, 24, 1], [932, 430, 24, 1], [740, 360, 24, 1], [1280, 360, 24, 1], [1280, 360, 20, 1], [844, 390, 16, 2]]) CASES.push({
  name: `背の低い横の画面で字を大きくしても、初めから答えが見え、保存して外した直後も答えとボタンが切れない（${width}×${height}・${scale > 1 ? "字 200%" : `ブラウザの字 ${font}px`}）`,
  path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport: { width, height },
  async check(page) {
    if (scale > 1) await page.evaluate((n) => { document.documentElement.style.fontSize = `${n * 100}%`; }, scale);
    else {
      await (await page.context().newCDPSession(page)).send("Page.setFontSizes", { fontSizes: { standard: font, fixed: Math.round(font * 0.8125) } });
      await page.reload();
    }
    must(await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).fontSize)) === font * scale, "字が大きくなっていない");
    await waitAnswer(page); await waitEras(page);
    await waitFor(page, () => !document.getElementById("save").hidden && !document.getElementById("share").hidden, "3 つのボタン");
    const seen = [];
    const look = async (label) => {
      const r = await page.evaluate(() => {
        const box = (e) => e.getBoundingClientRect(), stack = document.querySelector(".stack"), row = document.querySelector(".act__row"), gloss = document.getElementById("gloss"), did = document.getElementById("did");
        const range = document.createRange(); range.selectNodeContents(gloss);
        const line = range.getClientRects()[0], bad = [];
        for (const b of [...["save", "deepLink", "share"].map((id) => document.getElementById(id)), ...did.querySelectorAll("button")]) {
          const q = box(b), hit = (x, y) => b.contains(document.elementFromPoint(x, y)), mid = q.left + q.width / 2;
          if (q.height < 44 || q.width < 44 || q.bottom > innerHeight || b.scrollWidth > b.clientWidth + 1 || !hit(mid, q.top + 3) || !hit(mid, q.bottom - 3)) bad.push([b.textContent.trim(), q.top, q.bottom]);
        }
        return { bad, scrolled: stack.scrollTop, line: line.height, shown: Math.min(line.bottom, box(row).top) - Math.max(line.top, box(stack).top), did: did.textContent, didWide: did.scrollWidth - did.clientWidth };
      });
      must(!r.bad.length && r.didWide <= 0, `${label}: 押せないか、切れる: ${JSON.stringify(r)}`);
      must(r.scrolled === 0 && r.shown >= r.line * 0.9, `${label}: 送らないと、答えの 1 行めが見えない: ${JSON.stringify(r)}`);
      seen.push(`${label} ${Math.round(r.shown)}/${Math.round(r.line)}`);
      return r;
    };
    for (const [mode, name] of [["land", "成り立ち"], ["meiji", "明治期"], ["photo", "写真"], ["near", "近く"], ["map", "地図"]]) { await pressSeat(page, mode, name); await page.waitForTimeout(300); await look(name); }
    for (const [label, word] of [["保存した", /保存しました/], ["外した", /外しました.*元に戻す/]]) {
      await page.locator("#save").click(); await waitForWrite(page);
      must(word.test((await look(label)).did), `${label}直後の 1 行が出ていない（この検査が何も見ていない）`);
    }
    // 字の幅は端末の字の種類で変わる。1 割広い字でも、同じように見える
    await page.evaluate(() => { for (const e of document.querySelectorAll(".act__row *")) e.style.letterSpacing = ".1em"; });
    await look("外した・1 割広い字");
    return seen.join(" ／ ");
  },
});

// **帰宅後の深掘り画面**（`/deep.html`）。**散歩中の画面とは別の作り。**
//   **問いも時間も違う**（散歩中「ここは昔なんだった？」5 秒 ／ 帰宅後「なぜこうなった？」10 分）。
CASES.push(
  {
    // **`landform.json` は 36 区分すべてに成因と災害リスクを持っていた。**
    //   **国土地理院の記述そのもの。****いままで 1 文字も画面に出していなかった。**
    // **要約しない・言い換えない。****そのまま出す**（`CLAUDE.md` §5）。
    name: "深掘り画面は、成り立ちと起こりうることを、そのまま出す",
    path: `/deep?${TOYOSU}`, origin: NEXT_BASE, viewport: PC,
    async check(page) {
      await waitFor(page,
        () => (document.getElementById("gloss").textContent ?? "").trim().length > 2, "答え");
      await whenShown(page, () => document.querySelectorAll("#whySec .why__from").length >= 2);
      const r = await page.evaluate(() => ({
        place: document.getElementById("place").textContent.trim(),
        answer: document.getElementById("gloss").textContent.trim(),
        landClass: document.getElementById("term").textContent.trim(),
        section: [...document.querySelectorAll("#whySec .why__k")].map((e) => e.textContent.trim()),
        description: document.querySelectorAll("#whySec .why__item").length,
        sentence: [...document.querySelectorAll("#whySec .why__v")].map((e) => e.textContent.trim()),
        // **「なぜこうなった」の節だけを見る**（2026-09-02）。
        //   **地盤と揺れの節も `.why__from` を使う**ので、全体から拾うと混ざる。
        //   **この検査が主張しているのは、成り立ちと起こりうることの出どころ。**
        entrySource: [...document.querySelectorAll("#whySec .why__from")].map((e) => e.textContent.trim()),
        readingWidth: Math.round(Math.max(...[...document.querySelectorAll("#doc p")].filter((e) => e.checkVisibility() && e.textContent.length > 60)
          .map((e) => e.getBoundingClientRect().width))),
        returnFocus: document.getElementById("back").getAttribute("href"),
        horizontalOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
      }));
      // **深掘り画面も、トップと同じ規則**（2026-08-31。Owner 指示。`docs/adr/0075`）。
      //   **前は、同じ場所で 2 つの画面が別の答えを見出しにしていた。**
      await isAnswerVisible(page, "深掘り");
      must(/旧水部/.test(r.landClass), `区分名を名乗っていない: ${r.landClass}`);
      must(r.section.length >= 2, `成り立ちと起こりうることが出ていない: ${r.section.join(" / ")}`);
      // **原典の字がそのまま出ていること**（要約していないこと）
      must(r.sentence.some((t) => t.includes("かつて海や湖")),
        `成り立ちが原典の字で出ていない: ${r.sentence[0]?.slice(0, 30)}`);
      must(r.sentence.some((t) => t.includes("液状化")),
        `起こりうることが原典の字で出ていない: ${r.sentence[1]?.slice(0, 30)}`);
      // **誰の記述かを、節ごとに名乗る**
      must(r.description >= 2 && r.entrySource.length === r.description && r.entrySource.every((t) => /国土地理院/.test(t)),
        `出どころを名乗っていない節がある: ${r.entrySource.join(" / ")}`);
      // **節の下にあった 1 文（`#cite`）は消した**（2026-09-01。Owner 指示）。
      //   **「成り立ちと、起こりうることは、国土地理院の記述をそのまま出しています」。**
      //   **節ごとの `— 国土地理院` と同じことを、もう一度言っていた**（責務の重複）。
      //   **名乗りは消えていない。****上の `entrySource` が節ごとに見ている。**
      //   **「この画面が読んだ資料」の資料名も国土地理院を名乗る**（静的検査 ⑯ が見ている）。
      // **読む行の幅**（読み物なので、横いっぱいに伸ばさない）
      must(r.readingWidth < 700, `読む行が広すぎる（${r.readingWidth}px）`);
      must(!r.horizontalOverflow, "画面が横にあふれている");
      // **戻る先に、いまの場所が入っていること**（戻ったら別の場所、では困る）
      must(/[?&]ll=/.test(r.returnFocus ?? ""), `戻る先に場所が入っていない: ${r.returnFocus}`);
      return `${r.section.length} 節・${r.sentence.map((t) => t.length).join("/")} 字・読む幅 ${r.readingWidth}px`;
    },
  },

  {
    // **場所が無いときと、読み取れないときを分ける**（URL を読む部品の 3 状態）。
    //   **どちらも「その場所が存在しない」ではない。**
    name: "深掘り画面は、場所が無いときと読み取れないときを分ける",
    path: "/deep", origin: NEXT_BASE, viewport: PC,
    async check(page) {
      await whenShown(page, () => document.getElementById("gloss").textContent.trim());
      const NONE = await page.evaluate(() => ({
        answer: document.getElementById("gloss").textContent.trim(),
        section: document.getElementById("whySec").hidden,
      }));
      must(/選ばれていません/.test(NONE.answer), `場所が無いときの言い方が違う: ${NONE.answer}`);
      must(NONE.section, "場所が無いのに、成り立ちの節が出ている");

      await page.goto(`${NEXT_BASE}/deep.html?ll=abc`, { waitUntil: "domcontentloaded" });
      await whenShown(page, () => document.getElementById("gloss").textContent.trim());
      const hasFailed = await page.evaluate(() =>
        document.getElementById("gloss").textContent.trim());
      must(/読み取れませんでした/.test(hasFailed), `読み取れないときの言い方が違う: ${hasFailed}`);
      must(hasFailed !== NONE.answer, "場所が無いときと、読み取れないときが同じ字になっている");
      return `「${NONE.answer}」／「${hasFailed}」`;
    },
  },

  {
    // **押しても何も起きない導線を置かない**（`docs/adr/0026`）。
    //   **深掘り画面へ行く道が無ければ、作った意味が無い。**
    name: "散歩中の画面から、深掘り画面へ行ける",
    path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport: SP,
    async check(page) {
      await waitAnswer(page); await openPage(page);
      const r = await page.evaluate(() => {
        const a = document.getElementById("deepLink");
        const b = a.getBoundingClientRect();
        return { linkTarget: a.getAttribute("href"), text: a.textContent.trim(),
                 w: Math.round(b.width), h: Math.round(b.height), isVisible: a.checkVisibility() };
      });
      must(r.isVisible, "深掘りへの入口が見えない");
      must(r.h >= 44, `深掘りへの入口が 44 を割っている: ${r.w}x${r.h}`);
      must(/[?&]ll=/.test(r.linkTarget ?? ""), `入口に場所が入っていない: ${r.linkTarget}`);
      // **押して、本当に読めること**（行き先が 404 では意味が無い）
      await page.locator("#deepLink").click();
      await waitFor(page,
        () => (document.getElementById("gloss")?.textContent ?? "").trim().length > 2, "深掘りの答え");
      const linkTarget = await page.evaluate(() => ({
        answer: document.getElementById("gloss").textContent.trim(),
        section: document.querySelectorAll(".why__k").length,
      }));
      // **深掘り画面も、トップと同じ規則**（上と同じ）。
      await isAnswerVisible(page, "深掘り画面");
      must(linkTarget.section >= 2, `深掘り画面で成り立ちが出ない（${linkTarget.section} 節）`);
      return `「${r.text}」${r.w}x${r.h} → ${linkTarget.section} 節`;
    },
  },
);

CASES.push(
  {
    // **点ではなく面で数える。****点は「ここは何だったか」、面は「まわりはどうだったか」。**
    //   **混ぜない**（`docs/adr/0030`）。
    // **割合には、必ず分母を添える**（`CLAUDE.md` §6）。
    //   **数えられなかった画素（透明）を隠さない。****「無かった」と読ませない。**
    name: "深掘り画面は、一帯の明治期を分母つきで出す",
    path: `/deep?${TOYOSU}`, origin: NEXT_BASE, viewport: PC,
    async check(page) {
      await waitFor(page, () => document.querySelectorAll("#shares li").length > 0, "一帯の割合");
      await page.waitForTimeout(800);
      const r = await page.evaluate(() => ({
        heading: document.getElementById("aroundLead").textContent.trim(),
        fraction: [...document.querySelectorAll("#shares li")].map((e) => e.textContent.trim().replace(/\s+/g, "")),
        denominator: document.getElementById("aroundNote").textContent.trim(),
      }));
      must(r.fraction.length > 0, "一帯の割合が出ていない");
      // **分母（範囲の広さと、数えた画素）が必ず在る**
      must(/km/.test(r.denominator), `分母に範囲の広さが無い: ${r.denominator}`);
      must(/で数えた [\d,]+ 画素の割合/.test(r.denominator), `分母に数えた画素が無い: ${r.denominator}`);
      // **0% に丸まるものを出さない**（「在るのに 0」に見える）
      must(!r.fraction.some((t) => t.startsWith("0%")), `0% の行が出ている: ${r.fraction.join(" / ")}`);
      // **出していないものが在るなら、何件かを言う**
      must(!/未満の\s*0 区分/.test(r.denominator), `0 件を「出していない」と言っている: ${r.denominator}`);
      return `${r.fraction.join(" / ")}・分母 ${r.denominator.length} 字`;
    },
  },

  {
    // **資料が作られていない地域で、「無い」と言わない**（掟 §1）。
    //   **軽井沢は明治期の低湿地の資料が作られていない**（実測: タイル 9 枚とも absent）。
    name: "深掘り画面は、一帯の資料が無い地域で「無い」と言わない",
    path: "/deep?ll=36.3428,138.6350", origin: NEXT_BASE, viewport: PC,   // 軽井沢
    async check(page) {
      await waitFor(page,
        () => (document.getElementById("gloss").textContent ?? "").trim().length > 2, "答え");
      await whenShown(page, () => !document.getElementById("aroundMiss").hidden);
      await surroundingsReady(page); await deepReady(page);
      const r = await page.evaluate(() => ({
        section: document.getElementById("nearSec").hidden,
        surroundingArea: document.getElementById("aroundMiss").hidden
          ? "出ない" : document.getElementById("aroundMiss").textContent.trim(),
        fraction: document.querySelectorAll("#shares li").length,
        NONE: window.KonjakuAnswer ? window.KonjakuAnswer.MEIJI_NONE : null,
      }));
      must(!r.section, "資料が作られていない地域で、まわりの節ごと黙っている");
      // **字を書き写さない。****製品（`KonjakuAnswer`）から借りる**（`.claude/rules/domain.md`）。
      //   **2026-08-31 に踏んだ**: **ここが `/作られていません/` を書き写しており、
      //     言い直したら製品ではなく検査が落ちた。**
      //   **主張の本体は「資料そのものが無い、と言えていること」**であって、字面ではない。
      must(r.NONE !== null, "KonjakuAnswer が読み込まれていない（⚠ この検査が何も見ていない）");
      must(r.surroundingArea === `明治期の一帯: ${r.NONE.absent}`,
        `資料そのものが無い、と言えていない: ${r.surroundingArea}`);
      must(r.NONE.absent !== r.NONE.noClass && r.NONE.absent !== r.NONE.unreachable,
        `「資料が無い」が、他の状態と同じ字になっている: ${JSON.stringify(r.NONE)}`);
      must(!/ありません$|無いです|存在しません/.test(r.surroundingArea), `「無い」と言っている: ${r.surroundingArea}`);
      must(r.fraction === 0, `資料が無いのに割合が出ている（${r.fraction} 行）`);
      return `「${r.surroundingArea}」・割合 0 行`;
    },
  },
);

CASES.push(
  {
    // **標高は、散歩中は出さないと決めてある**（`docs/adr/0059`）。
    //   **帰宅後は前提が違う**（2026-08-29。Owner 判断）。**「なぜ液状化のリスクがあるのか」に直接効く。**
    // **1 点の値であることを、必ず言う**（まわりの高さではない）。
    name: "深掘り画面は、標高を 1 点の値として出す",
    path: `/deep?${TOYOSU}`, origin: NEXT_BASE, viewport: PC,
    async check(page) {
      await waitFor(page, () => !!document.querySelector(".elev"), "標高");
      await page.waitForTimeout(500);
      const r = await page.evaluate(() => {
        const e = document.querySelector(".elev");
        const risk = [...document.querySelectorAll(".why--risk")].pop();
        return { text: e.textContent.trim().replace(/\s+/g, " "),
                 value: e.querySelector(".v")?.textContent.trim() ?? null,
                 riskBottom: risk ? e.getBoundingClientRect().top > risk.getBoundingClientRect().top : null };
      });
      must(r.value, `標高の値が出ていない: ${r.text}`);
      must(/m$/.test(r.value), `単位が無い: ${r.value}`);
      // **1 点の値だと、必ず言う**（面の話と混ぜない）
      must(/この 1 点だけの値/.test(r.text), `1 点の値だと言っていない: ${r.text}`);
      // **どこから読んだかを名乗る**
      must(/メッシュ|国土地理院/.test(r.text), `どこから読んだかを名乗っていない: ${r.text}`);
      // **起こりうることの下に置く**（risk の文と噛み合わせる）
      must(r.riskBottom !== false, "標高が、起こりうることより上に出ている");
      return `${r.value}・「${r.text.slice(0, 30)}…」`;
    },
  },

  {
    // **本当に読んだのかを、読んだ人が確かめられるようにする**（β 版は出していた）。
    //   **読み物としては重いので、いちばん下に置く。**
    // **取れなかったものは、取れなかったと書く。****空欄にしない**（掟 §1）。
    name: "深掘り画面は、読んだタイルと画素を出す",
    path: `/deep?${TOYOSU}`, origin: NEXT_BASE, viewport: PC,
    async check(page) {
      await waitFor(page, () => document.querySelectorAll("#read div").length > 0, "読んだもの");
      const r = await page.evaluate(() => ({
        rows: [...document.querySelectorAll("#read div")].map((e) => ({
          name: e.querySelector("dt").textContent.trim(),
          linkTarget: e.querySelector("a")?.getAttribute("href") ?? null,
          text: e.querySelector("dd").textContent.trim().replace(/\s+/g, " "),
        })),
        lowest: (() => {
          const s = [...document.querySelectorAll(".sec")];
          return s[s.length - 1]?.id === "readSec";
        })(),
      }));
      must(r.rows.length >= 4, `読んだものが足りない（${r.rows.length} 件）`);
      // **タイルの URL が、本当に地理院を指していること**
      const link = r.rows.filter((x) => x.linkTarget);
      must(link.length >= 3, `タイルの行き先が足りない（${link.length} 件）`);
      must(link.every((x) => /gsi\.go\.jp/.test(x.linkTarget)),
        `地理院でない行き先がある: ${link.map((x) => x.linkTarget).join(" / ")}`);
      // **画素の位置まで出す**（「どこを読んだか」が分かる）
      must(r.rows.some((x) => /画素/.test(x.text)), `読んだ画素が出ていない: ${r.rows.map((x) => x.name).join("/")}`);
      // **空中写真は、確かめた数と残っていた数を分ける**
      const photo = r.rows.find((x) => x.name === "空中写真");
      must(photo && /確かめ/.test(photo.text), `空中写真の分母が無い: ${photo?.text}`);
      // **読み物としては重いので、いちばん下**
      must(r.lowest, "読んだものが、いちばん下に無い");
      return `${r.rows.length} 件（${r.rows.map((x) => x.name).join("・")}）`;
    },
  },
);

CASES.push({
  // **検索の候補は、どの柱よりも前に出る。**
  //   **実際に踏んだ**（2026-08-29。Owner が実機で見つけた）:
  //   **広い幅で保存した場所の柱（z-index 20）を立てたとき、候補が柱の裏に入った。**
  //   **1 つ目を触ると柱の見出しが返ってきて、押せなかった。**
  // **検索は「どこを見るか」を決める操作。****覆われると先へ進めない。**
  //
  // **重なりを見るだけでは足りない。****重なってよい**（前に出ていれば押せる）。
  //   **実際に触って、候補が返ってくるかを見る。**
  name: "検索の候補が、下の帯に覆われない",
  path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport: SP,
  // **外へ出る**（地理院の住所検索）。**`--group=search` の側に置く**
  dep: "search",
  async check(page) {
    await waitAnswer(page);
    // **相手が変わった**（2026-09-01）。**前は「保存した場所の柱」**（地図の上の板）。
    //   **板は廃止した。****代わりに、下の帯を高さに関係なく常設した。**
    //   **帯は `z-index:70` で、候補（`#hits`）より前に出る。****覆えば押せない。**
    // **重なりを見るだけでは足りない。****重なってよい**（前に出ていれば押せる）。
    //   **実際に触って、候補が返ってくるかを見る。**
    await waitFor(page, () => { const t = document.querySelector(".tabs"); return t && t.checkVisibility(); },
      "下の帯");
    await page.locator("#q").fill("豊洲");
    await page.locator("#q").press("Enter");
    await waitFor(page, () => document.querySelectorAll("#hits li").length > 0, "検索の候補");

    // **候補が並べ替えられていること**（2026-09-01。`docs/adr/0080`）。
    //   **地理院の住所検索は関連度で返さない。****都道府県コードの昇順（北→南）で返る。**
    //   **実測（2026-09-01）**: 「豊洲」の先頭は **青森県八戸市豊洲**。
    //     「新宿」は東京都新宿区が **12 番目**で、**先頭 8 件に入らない**（画面に出ない）。
    //   **β 版が実測で直した不具合が、v0.1.0 で戻っていた。**
    //
    // **並びの規則そのものは静的検査が見る**（`test/search-check.mjs` の 42 語）。
    //   **ここが見るのは、その規則が本番の画面まで届いているか。**
    //   **字を書き写さない。****「打った語と同じ市区町村が、1 番目に来ること」で見る。**
    {
      const head = await page.evaluate(() =>
        document.querySelector("#hits button")?.textContent.trim() ?? "");
      must(head.includes("豊洲"), `候補の 1 番目に「豊洲」が無い: ${head}`);
      must(!/^青森|^北海道|^岩手|^宮城/.test(head),
        `候補が並べ替えられていない（応答のまま北から出ている）: ${head}`);
    }
    const r = await page.evaluate(() => {
      const hits = document.getElementById("hits");
      const finalOne = [...hits.querySelectorAll("button")].pop();
      const b = finalOne.getBoundingClientRect();
      const top = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2);
      const tabs = document.querySelector(".tabs").getBoundingClientRect();
      const hr = hits.getBoundingClientRect();
      return {
        total: hits.querySelectorAll("li").length,
        pressable: !!(top && finalOne.contains(top)),
        isCovering: top ? (top.closest(".tabs") ? "帯" : null) : "何も無い",
        candidatesBottom: Math.round(hr.bottom), bandTop: Math.round(tabs.top),
        onScreen: Math.round(hr.bottom) <= Math.round(tabs.top),
      };
    });
    must(r.total > 0, "候補が出ていない（⚠ この検査が何も見ていない）");
    // **いちばん下の候補が押せること。****帯に覆われると、ここが返ってこない。**
    must(r.pressable, `いちばん下の候補が押せない（⚠ ${r.isCovering ?? "別のもの"}が前に出ている）`);
    return `候補 ${r.total} 件・いちばん下も押せる・候補の下端 ${r.candidatesBottom} ／ 帯の上端 ${r.bandTop}`;
  },
});

CASES.push({
  // **深掘り画面の主役は「どう変わったか」**（2026-08-29。Owner 判断）。
  //   **時間の流れが、いちばん先に理解できること。**
  //   **明治期 → 空中写真の年代 → いま を、並べる**（切り替えない）。
  //     **切り替えると、前の絵を覚えていないと比べられない。**
  // **絵の中身は読まない。****「この年代に何が写っているか」はこちらでは言わない**（掟 §1）。
  name: "深掘り画面は、どう変わったかを先に見せる",
  path: `/deep?${TOYOSU}`, origin: NEXT_BASE, viewport: PC,
  async check(page) {
    await waitFor(page, () => document.querySelectorAll(".frame").length > 0, "並べた絵");
    await deepReady(page);
    await whenShown(page, () => document.querySelectorAll(".photo__era").length >= 5 && document.querySelectorAll(".frame__win img").length >= 2);
    const r = await page.evaluate(() => ({
      section: [...document.querySelectorAll(".sec")].filter((e) => !e.hidden)
        .map((e) => e.querySelector("h2").textContent.trim()),
      frame: [...document.querySelectorAll(".frame__y")].map((e) => e.textContent.trim()),
      era: [...document.querySelectorAll(".photo__era")].map((e) => e.textContent.trim()),
      image: document.querySelectorAll(".frame__win img").length,
      note: document.getElementById("timeNote").textContent.trim(),
      mark: !!document.querySelector(".frame__win"),
    }));
    // **順**: どう変わったか → なぜこうなった → まわり → 資料
    must(r.section[0] === "どう変わったか", `主役が先頭に無い: ${r.section.join(" → ")}`);
    must(r.section.indexOf("なぜこうなった") === 1, `2 番目が「なぜこうなった」でない: ${r.section.join(" → ")}`);
    must(r.section[r.section.length - 1].includes("資料"), `最後が資料でない: ${r.section.join(" → ")}`);
    // **明治期から今まで、時の流れの向きに並ぶ**
    //   大きい 1 枚と「現在」を並べ、ほかの年代はボタンで選ぶ（2026-12-30。Owner 判断）
    must(r.frame.join() === "明治期,現在", `明治期と現在が並んでいない: ${r.frame}`);
    must(r.era[0] === "明治期" && r.era.at(-1) === "現在", `年代が、明治期から現在へ並んでいない: ${r.era}`);
    must(r.era.length >= 5, `選べる年代が少ない（${r.era.length}）`);
    must(r.image >= r.frame.length, `絵が読み込まれていない（枠 ${r.frame.length} / 絵 ${r.image}）`);
    // **こちらでは判定していない、と断る**
    must(/何が写っているかは、調べていません。/.test(r.note), `絵の中身を調べていないと断っていない: ${r.note}`);
    must(/同じ広さ/.test(r.note), `同じ広さで切り取っていると言っていない: ${r.note}`);
    return `${r.section.join(" → ")}・${r.frame.length} 枚と年代 ${r.era.length}`;
  },
});

// **深掘りの空中写真を読めないとき、「残っていません」と言わない**（掟 §1）。
//   **実際に踏んだ**（2026-12-27）: 写真を全部塞いでも「この場所の空中写真は、残っていません」と出ていた。
//   **年代の確認（fetch）は通り、並べる絵（<img>）だけ届かないときは、空の枠が並んでいた。**
// **豊洲は 7 年代とも在る**ので、塞いだ数がそのまま読めない数になる。
{
  const photo = /\/xyz\/(ort[^/]*|gazo\d*|seamlessphoto)\//;
  const era = (route) => route.request().url().match(photo)[1];
  const isAbsent = (route) => route.fulfill({ status: 404, body: "" });
  const stop = (decide) => (page) => page.route(photo, (route) => {
    const perform = decide(era(route), route.request().resourceType() === "fetch");
    return perform ? perform(route) : route.fallback();
  });
  const drop = (route) => route.abort();
  const inspect = async (page) => {
    // 大きい枠は 1 つ。年代のボタンを端から押して、1 つずつ見る（ボタンが無ければ、出ている 1 枚だけ）
    await waitFor(page, () => document.querySelector("#photoThen .frame__win"), "写真の枠");
    await page.locator("#photoThen").scrollIntoViewIfNeeded();
    const click = await page.locator(".photo__era:visible").all(), frame = [];
    for (const b of click.length ? click : [null]) {
      if (b) await b.click();
      // 絵が届いたか、読めなかったと出るまで。止めてある絵は来ないので、0.5 秒まで
      await page.waitForFunction(() => { const f = document.getElementById("photoThen");
        return [...f.querySelectorAll("img")].every((i) => i.complete) && (!f.matches(".frame--none") || f.querySelector(".frame__miss")); }, null, { timeout: 500 }).catch(() => {});
      frame.push(await page.evaluate(visibleFrame));
    }
    return { frame, ...await page.evaluate(() => ({
      heading: document.getElementById("timeLead").textContent.trim(),
      absent: document.getElementById("timeMiss").textContent.trim(),
      horizontalOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    })) };
  };
  const visibleFrame = () => {
    const f = document.getElementById("photoThen"), win = f.querySelector(".frame__win");
    return {
      year: f.querySelector(".frame__y").textContent.trim(),
      explanation: f.querySelector(".frame__t").textContent.trim(),
      // **その地点（窓の真ん中）が乗っている 1 枚を、置き場所から選ぶ**
      image: [...f.querySelectorAll("img")].some((i) => i.complete && i.naturalWidth > 0
        && ((w, r) => r.left <= w.left + w.width / 2 && w.left + w.width / 2 < r.right
          && r.top <= w.top + w.height / 2 && w.top + w.height / 2 < r.bottom)(
          win.getBoundingClientRect(), i.getBoundingClientRect())),
      dashed: getComputedStyle(win).borderTopStyle === "dashed",
      // 絵の出典（.frame__cite）と年（.frame__y）は、読めなかったと言う字とは分けて見る
      windowText: [...win.children].filter((e) => !e.matches(".frame__cite, .frame__y"))
        .map((e) => e.innerText ?? "").join("").trim(),
    };
  };
  const hasFailed = "うまく読み込めませんでした";
  const assertion = /残っていません/;
  const verifyFrame = (r) => {
    for (const w of r.frame) {
      must(w.image === !w.dashed, `${w.year}の枠の見え方が、絵の有無と合っていない: ${JSON.stringify(w)}`);
      must(w.image || w.windowText === "読み込めませんでした", `${w.year}の枠が空のまま: ${JSON.stringify(w)}`);
      must(!w.image || !w.windowText, `${w.year}は絵が届いたのに、読めなかったと言っている`);
    }
    must(r.horizontalOverflow <= 0, `横に ${r.horizontalOverflow}px あふれている`);
  };

  for (const [name, decide, verify] of [
    ["1 年代も読めない", () => drop, (r) => {
      must(r.heading.includes(hasFailed), `読めなかったことを言っていない: ${r.heading}`);
      must(!assertion.test(r.heading), `読めなかったのに「無い」と言っている: ${r.heading}`);
      must(r.frame.map((w) => w.year).join() === "明治期,現在", `確かめていない年代の枠がある: ${r.frame.map((w) => w.year)}`);
    }],
    ["2 年代だけ読めない", (id) => ["ort_USA10", "gazo1"].includes(id) && drop, (r) => {
      must(/、5 年代の空中写真が残っています/.test(r.heading), `確かめられた数を言っていない: ${r.heading}`);
      must(/ 2 年代は、/.test(r.heading) && r.heading.includes(hasFailed), `読めない年代があると言っていない: ${r.heading}`);
      must(r.frame.length === 7, `枠が 7（明治期・5 年代・現在）でない: ${r.frame.length}`);
    }],
    ["読めた年代はどれも無く、1 年代が読めない",
      (id) => id === "seamlessphoto" ? null : id === "gazo1" ? drop : isAbsent, (r) => {
        must(r.heading.includes(hasFailed), `読めなかったことを言っていない: ${r.heading}`);
        must(!assertion.test(r.heading), `読めない年代があるのに「無い」と言い切っている: ${r.heading}`);
      }],
    // **逆側も見る。****全部 404 なら、これまでどおり「残っていません」**
    ["どの年代も本当に無い", (id) => id === "seamlessphoto" ? null : isAbsent, (r) => {
      must(r.heading === "この場所には、昔の空中写真が残っていません", `無いと確かめたのに、そう言っていない: ${r.heading}`);
    }],
    ["確認は通り、並べる絵が 1 枚も届かない", (id, confirmation) => !confirmation && drop, (r) => {
      must(/、7 年代の空中写真が残っています$/.test(r.heading), `確かめた数が変わった: ${r.heading}`);
      must(r.frame.length === 9 && r.frame.filter((w) => w.windowText).length === 8,
        `読めなかった枠が 8（7 年代と現在）でない: ${JSON.stringify(r.frame)}`);
    }],
    ["確認は通り、1 年代の絵だけ届かない", (id, confirmation) => !confirmation && id === "gazo1" && drop, (r) => {
      must(r.frame.filter((w) => w.windowText).length === 1, `読めなかった枠が 1 つでない: ${JSON.stringify(r.frame)}`);
    }],
  ]) CASES.push({
    name: `深掘りの空中写真: ${name}`,
    path: `/deep?${TOYOSU}`, origin: NEXT_BASE, viewport: SP,
    setup: stop(decide),
    async check(page) {
      const r = await inspect(page);
      verify(r);
      verifyFrame(r);
      return `「${r.heading}」・絵のある枠 ${r.frame.filter((w) => w.image).length} / ${r.frame.length}`;
    },
  });

  // **明治期の地図を読めないとき、枠を黙って消さない**（2026-12-29。実際に消えていた）。
  //   **「読めなかった」と「この地域を含んでいない（404）」を、混ぜない**（掟 §1）。
  const meiji = /\/xyz\/swale\//;
  // **見出しの「明治期の地図と、」は、明治期の地図を見せているときだけ**（Owner 判断 2026-12-29）。
  //   付けない: 作られていない地域（404）・読めない ／ 付ける: 地図は在る（この点に区分が無くても）
  // 1 色で塗ったタイル（256×256）。この点の色だけを変えて、読み取りの結果を選ぶ。
  const singleColor = (...rgba) => paint(() => rgba);
  // 画素ごとに色を選んで塗ったタイル。色 は (タイルの中の x, y) → [r, g, b, a]。
  const paint = (color) => (route) => {
    const chunk = (type, inside) => {
      const book = Buffer.concat([Buffer.from(type), inside]), length = Buffer.alloc(4), japanese = Buffer.alloc(4);
      length.writeUInt32BE(inside.length); japanese.writeUInt32BE(crc32(book));
      return Buffer.concat([length, book, japanese]);
    };
    const lead = Buffer.from([0, 0, 1, 0, 0, 0, 1, 0, 8, 6, 0, 0, 0]);   // 256×256・RGBA
    const rowOf = (y) => Buffer.from([0, ...Array.from({ length: 256 }, (_, x) => color(x, y)).flat()]);
    return route.fulfill({ status: 200, contentType: "image/png",
      headers: { "access-control-allow-origin": "*" },
      body: Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), chunk("IHDR", lead),
        chunk("IDAT", deflateSync(Buffer.concat(Array.from({ length: 256 }, (_, y) => rowOf(y))))), chunk("IEND", Buffer.alloc(0))]) });
  };
  for (const [name, perform, explanation, windowText, initial, image = false] of [
    ["読み取れない", drop, "この地図を、うまく読み込めませんでした", "読み込めませんでした", "7 年代の"],
    ["この地域を含んでいない", isAbsent, "このあたりは、この地図の範囲の外です", "", "7 年代の"],
    ["読み取れたが、絵だけ届かない", (route) =>
      route.request().resourceType() === "fetch" ? route.fallback() : route.abort(),
    "河川・湖沼・海面 でした", "読み込めませんでした", "明治期の地図と、7 年代の"],
    ["読めて、区分がある", (route) => route.fallback(),
      "河川・湖沼・海面 でした", "", "明治期の地図と、7 年代の", true],
    ["地図は在るが、この点に区分が無い", singleColor(0, 0, 0, 0),
      "この地図では、この場所に色が付いていません", "", "明治期の地図と、7 年代の", true],
    ["地図は在るが、凡例に無い色", singleColor(255, 0, 255, 255),
      "この地図からは、この場所の区分を読み取れませんでした", "", "明治期の地図と、7 年代の", true],
    ["地図は在るが、この点は線（堤防）", singleColor(144, 73, 11, 255),
      "この地図では、この場所に堤防が描かれています", "", "明治期の地図と、7 年代の", true],
  ]) CASES.push({
    name: `深掘りの明治期の枠: ${name}`,
    path: `/deep?${TOYOSU}`, origin: NEXT_BASE, viewport: SP,
    setup: (page) => page.route(meiji, perform),
    async check(page) {
      const r = await inspect(page), w = r.frame[0];
      if (!initial.startsWith("明治期")) {
        // 絵が無いので、ボタンは作らない。なぜ無いかを 1 行で言う
        must(r.frame.length === 8 && w.year !== "明治期", `絵の無い明治期が選べる: ${r.frame.map((x) => x.year)}`);
        must(r.absent === `明治期: ${explanation}`, `明治期の絵が無いわけを、言っていないか違う: ${r.absent}`);
        must(r.heading === `${initial}空中写真が残っています` && r.horizontalOverflow <= 0, `見出しが違うか、横にあふれている: ${r.heading}`);
        return `「${r.absent}」・見出し「${r.heading}」`;
      }
      must(r.frame.length === 9 && w.year === "明治期" && !r.absent, `明治期の枠が消えている: ${r.frame.map((x) => x.year)}／${r.absent}`);
      must(w.explanation === explanation, `明治期の枠の字が違う: ${w.explanation}`);
      must(w.windowText === windowText && w.dashed === !image && w.image === image, `明治期の窓の見え方が違う: ${JSON.stringify(w)}`);
      must(r.heading === `${initial}空中写真が残っています`, `見出しが違う: ${r.heading}`);
      must(r.horizontalOverflow <= 0, `横に ${r.horizontalOverflow}px あふれている`);
      return `「${w.explanation}」・窓「${w.windowText || "（字なし）"}」・見出し「${r.heading}」`;
    },
  });

  // 地図でも、堤防（線）の上では、答えの下で、描かれていると言う（Owner が決めた字 2026-12-30）。
  //   見出しは変えない。区分のある所（豊洲の実物）では、断りも「なぜそう言える？」も前のまま。
  for (const [name, ll, sandbox, perform, expected] of [
    ["豊洲・狭い幅", TOYOSU, SP, singleColor(144, 73, 11, 255), { note: "明治期の地図では、この場所に堤防が描かれています", rows: "この地図では、この場所に堤防が描かれています" }],
    ["豊洲・広い幅", TOYOSU, PC, singleColor(144, 73, 11, 255), { note: "明治期の地図では、この場所に堤防が描かれています", rows: "この地図では、この場所に堤防が描かれています" }],
    ["広い区分の軽井沢", "ll=36.3418,138.6353", SP, singleColor(144, 73, 11, 255),
      { note: "明治期の地図では、この場所に堤防が描かれています。いまの地形は、まだおおまかな区分しかありません", rows: "この地図では、この場所に堤防が描かれています" }],
    ["堤防の無い豊洲", TOYOSU, SP, (r) => r.fallback(), { note: "", rows: "河川・湖沼・海面（この答えの出どころ）" }],
  ]) CASES.push({
    name: `地図の答えの下で、堤防が描かれていることを言う（${name}）`,
    path: `/?${ll}`, origin: NEXT_BASE, viewport: sandbox,
    setup: (page) => page.route(meiji, perform),
    async check(page) {
      await waitAnswer(page); await openPage(page);
      await page.evaluate(() => { document.getElementById("why").open = true; });
      const r = await page.evaluate(() => {
        const textOf = (id) => { const e = document.getElementById(id); return e.checkVisibility() ? e.textContent.trim() : ""; };
        return { heading: textOf("gloss"), entrySource: textOf("glossSrc"), note: textOf("glossNote"), rows: textOf("meiji"),
          fullText: document.body.innerText, x: document.documentElement.scrollWidth - innerWidth,
          absent: Object.values(window.KonjakuAnswer.MEIJI_NONE).filter((t) => document.body.innerText.includes(t)) };
      });
      must(r.note === expected.note, `答えの下の字が違う: ${r.note}`);
      must(r.rows === (sandbox === PC ? expected.rows : ""), `「なぜそう言える？」の明治期の行が違う: ${r.rows}`);
      must(r.entrySource === (expected.note ? "いまの地形" : "明治期の地図"), `見出しの出どころが違う: ${r.entrySource}`);
      must(!/堤防\s*でした/.test(r.fullText) && !r.heading.includes("堤防"), `土地が堤防だったと言っている: ${r.heading}`);
      must(!r.absent.length, `読めているのに、無い・読めないと言っている: ${r.absent}`);
      must(r.x <= 0, `横に ${r.x}px あふれている`);
      return `「${r.heading}」／「${r.note}」／「${r.rows}」`;
    },
  });

  // 堤防（線）の上では、描かれているとだけ言う（Owner 判断 2026-12-30。`docs/adr/0109` の追記）。
  //   土地の区分だと言い切らない。「区分が無い」「地図が無い」「読めなかった」とも混ぜない。
  CASES.push({
    name: "深掘りの明治期の枠: 堤防の上でも、土地が堤防だったとは言わず、無い・読めないとも言わない",
    path: `/deep?${TOYOSU}`, origin: NEXT_BASE, viewport: SP,
    setup: (page) => page.route(meiji, singleColor(144, 73, 11, 255)),
    async check(page) {
      const w = (await inspect(page)).frame[0];
      must(/堤防が描かれています$/.test(w.explanation), `堤防が描かれていると言っていない: ${w.explanation}`);
      const r = await page.evaluate(() => ({ fullText: document.body.innerText,
        answer: document.getElementById("gloss").textContent.trim(), note: document.getElementById("glossNote").textContent,
        absent: Object.entries(window.KonjakuAnswer.MEIJI_NONE).filter(([, text]) => document.body.innerText.includes(text)) }));
      must(!/堤防\s*でした/.test(r.fullText), "土地が堤防だったと言い切っている");
      must(r.answer === "ここは、かつて水面で、その後陸地にされた土地", `答えに堤防を使っている: ${r.answer}`);
      must(!r.absent.length, `読めているのに、無い・読めないと言っている: ${JSON.stringify(r.absent)}`);
      must(r.note === "明治期の地図では、この場所に堤防が描かれています", `答えの下の字が、地図と違う: ${r.note}`);
      return `「${w.explanation}」・答え「${r.answer}」`;
    },
  });

  // **読み取りの記録で、読めなかった年代を「確かめました」に数えない**（2026-12-29）。
  //   **実際に、1 年代も読めなくても「7 年代を確かめました」と出ていた。**
  for (const [name, decide, text] of [
    ["全部読めた", () => null, "7 年代が残っていました（7 年代を確かめました）"],
    ["2 年代だけ読めない", (id) => ["ort_USA10", "gazo1"].includes(id) && drop,
      "5 年代が残っていました（5 年代を確かめました） ほかの 2 年代は、うまく読み込めませんでした"],
    ["読めた年代はどれも無く、1 年代が読めない", (id) => id === "gazo1" ? drop : isAbsent,
      "0 年代が残っていました（6 年代を確かめました） ほかの 1 年代は、うまく読み込めませんでした"],
    ["1 年代も読めない", () => drop, hasFailed],
    ["どの年代も本当に無い", () => isAbsent, "0 年代が残っていました（7 年代を確かめました）"],
  ]) CASES.push({
    name: `深掘りの読み取りの記録: 空中写真が「${name}」のとき`,
    path: `/deep?${TOYOSU}`, origin: NEXT_BASE, viewport: SP,
    setup: stop(decide),
    async check(page) {
      const read = () => [...document.querySelectorAll("#read div")]
        .find((e) => e.querySelector("dt").textContent.trim() === "空中写真")
        ?.querySelector("dd").innerText.trim().replace(/\s+/g, " ") ?? null;
      await waitFor(page, () => !document.getElementById("readSec").hidden, "読み取りの記録");
      await page.locator("#readSec summary").click();
      await waitFor(page, read, "記録の空中写真の行");
      const actual = await page.evaluate(read);
      must(actual === text, `記録の字が違う: ${actual}`);
      return `「${actual}」`;
    },
  });

  // 画面は、出した字を読み返して判定しない。言い方だけを替えた写しを配り、断りと折り返しが前と同じに働くことを見る。
  CASES.push({
    name: "言い方を替えても、読めなかったという断りと、答えの終わりの折り返しは変わらない",
    path: `/deep?${TOYOSU}`, origin: NEXT_BASE, viewport: SP,
    async setup(page) {
      await page.route(/\/(words|answer|ja)\.js$/, async (r) => {
        const original = await r.fetch(), text = await original.text();
        await r.fulfill({ response: original, body: text.replaceAll("読み込めません", "受け取れません").replaceAll("でした", "だったようです") });
      });
      await page.route(/\/xyz\/dem/, drop);
    },
    async check(page) {
      await waitFor(page, () => document.querySelectorAll("#read div").length > 0, "読み取りの記録");
      const row = await page.evaluate(() => document.getElementById("read").textContent), mark = await page.locator("#readMiss").innerText();
      must(row.includes("うまく受け取れませんだったようです") && !row.includes("読み込めません"), `言い方が替わっていない（この検査は何も見ていない）: ${row}`);
      must(mark === "うまく読み込めなかったものがあります", `言い方を替えたら、畳んだ見出しの断りが黙った: 「${mark}」`);
      await page.goto(`${NEXT_BASE}/?${KASUKABE}`); await waitAnswer(page);
      const answer = await page.evaluate(() => ({ text: document.getElementById("gloss").textContent, ending: document.querySelector("#gloss .ans__end")?.textContent ?? "" }));
      must(/^ここは .+ だったようです$/.test(answer.text) && answer.ending === "だったようです", `言い方を替えたら、答えの終わりが途中で折り返す: ${JSON.stringify(answer)}`);
      return `「${mark}」・「${answer.text}」`;
    },
  });

  // **読めなかった資料の行を、記録から黙って消さない**（2026-12-29。実際に消えていた）。
  //   **資料が無い（404）ときは、「読み込めませんでした」と言わない**（掟 §1）。
  for (const [row, button] of [
    ["人の手が入った土地", /\/xyz\/experimental_landformclassification2\//],
    ["明治期の低湿地", meiji],
    ["標高", /\/xyz\/dem/],
  ]) for (const [name, perform, expected] of [
    ["読めないとき、そう言う", drop, "うまく読み込めませんでした"],
    ["無い（404）とき、読めなかったと言わない", isAbsent, null],
  ]) CASES.push({
    name: `深掘りの読み取りの記録: ${row}が${name}`,
    path: `/deep?${TOYOSU}`, origin: NEXT_BASE, viewport: SP,
    setup: (page) => page.route(button, perform),
    async check(page) {
      await waitFor(page, () => document.querySelectorAll("#read div").length > 0, "読み取りの記録");
      // 畳んだままでも、読めなかったものが在ることは分かる
      const mark = await page.locator("#readMiss").innerText();
      must(mark === (expected ? "うまく読み込めなかったものがあります" : ""), `畳んだ見出しの字が違う: 「${mark}」`);
      await page.locator("#readSec summary").click();
      const lines = await page.evaluate(() => Object.fromEntries([...document.querySelectorAll("#read div")]
        .map((e) => [e.querySelector("dt").textContent.trim(), e.querySelector("dd").innerText.trim()])));
      const actual = lines[row] ?? null;
      if (expected) must(actual === expected, `${row}を読めないのに、そう言っていない: ${actual ?? "（行が無い）"}`);
      else must(!/読み込めませんでした|読み取れませんでした/.test(actual ?? ""), `${row}の資料が無いのに、読めなかったと言っている: ${actual}`);
      // **ほかの行を巻き込まない**
      const collateral = Object.entries(lines).filter(([k, v]) => k !== row && /読み込めませんでした/.test(v));
      must(Object.keys(lines).filter((k) => k !== row).length === 4 && !collateral.length,
        `ほかの行が変わった: ${JSON.stringify(lines)}`);
      return `${row}: ${actual?.replace(/\s+/g, " ") ?? "（行なし）"}`;
    },
  });

  // **「この一帯は」で、読めなかったことを「範囲の外です」と言わない**（2026-12-30。実際に言っていた）。
  //   **1 枚でも読めなければ、割合を出さない**（Owner 判断。`docs/adr/0001` の追記）。
  //   **欠けたまま数えると、1 位が入れ替わる**（まん中と、ほかの 8 枚で、色を変えてある）。
  {
    const part = "明治期の地図の一部を、うまく読み込めませんでした。割合は出していません";
    const failedCount = "明治期の地図を、うまく読み込めませんでした";
    const outOfRange = "このあたりは、この地図の範囲の外です";
    const refuse = (status) => (route) => route.fulfill({ status, body: "",
      headers: { "access-control-allow-origin": "*" } });
    const transparent = singleColor(0, 0, 0, 0), riceField = singleColor(251, 247, 176, 255), water = singleColor(147, 200, 254, 255);
    const isReadable = (dx, dy) => (dx || dy ? riceField : water);
    const [lat, lon] = TOYOSU.slice(3).split(",").map(Number), [centerX, centerY] = tileNumber(lon, lat, 16);
    // [場合, 地点からの枚数で応答を選ぶ, 出る字（null は割合が出る）, 使った枚数 [読めた, 404, 読めない]]
    for (const [name, select, text, totalTiles] of [
      ["全部読めた", isReadable, null, [9, 0, 0]],
      ["全部が通信断", () => drop, failedCount, [0, 0, 9]],
      ["全部が 503", () => refuse(503), failedCount, [0, 0, 9]],
      ["全部が 403", () => refuse(403), failedCount, [0, 0, 9]],
      ["3 枚が 404、6 枚が 503", (dx) => refuse(dx ? 503 : 404), failedCount, [0, 3, 6]],
      ["端の 1 枚だけ 503", (dx, dy) => dx === 1 && dy === 1 ? refuse(503) : isReadable(dx, dy), part, [8, 0, 1]],
      ["横 1 列が 503", (dx, dy) => dy === 1 ? refuse(503) : isReadable(dx, dy), part, [6, 0, 3]],
      ["まん中の 1 枚だけ 503", (dx, dy) => dx || dy ? riceField : refuse(503), part, [8, 0, 1]],
      ["まん中の 1 枚だけ読めた", (dx, dy) => dx || dy ? refuse(503) : water, part, [1, 0, 8]],
      ["読めた 1 枚が透明で、ほかは 503", (dx, dy) => dx || dy ? refuse(503) : transparent, part, [1, 0, 8]],
      ["全部 404", () => refuse(404), outOfRange, [0, 9, 0]],
      ["全部読めたが、色が無い", () => transparent, "この地図では、この場所に色が付いていません", [9, 0, 0]],
      ["全部読めたが、凡例に無い色", () => singleColor(255, 0, 255, 255),
        "この地図からは、この場所の区分を読み取れませんでした", [9, 0, 0]],
      // **この混ざり方の字は、まだ決めていない。**決まるまで、前の字から変えない
      ["3 枚が 404 で、ほかは色が無い", (dx) => dx ? transparent : refuse(404), outOfRange, [6, 3, 0]],
    ]) CASES.push({
      name: `深掘りの一帯の明治期: ${name}`,
      path: `/deep?${TOYOSU}`, origin: NEXT_BASE, viewport: { width: 320, height: 640 },
      setup: (page) => page.route(meiji, (route) => {
        const [, x, y] = /\/swale\/16\/(\d+)\/(\d+)/.exec(route.request().url()).map(Number);
        return select(x - centerX, y - centerY)(route);
      }),
      async check(page) {
        await waitFor(page, () => !document.getElementById("aroundFold").hidden || !document.getElementById("aroundMiss").hidden, "一帯の節");
        const r = await page.evaluate(async ({ w, s, e, n }) => {
          const cache = Object.keys(sessionStorage).filter((k) => k.includes(":area:")).length;
          const { tiles } = await KonjakuLand.createReadLandArea(KonjakuGsiLandCover.createGsiLandCover({ ...Konjaku, tilesUrl: Konjaku.GSI }).readWithin)({ northWest: { lon: w, lat: n }, southEast: { lon: e, lat: s } });
          return { cached: cache, totalTiles: [tiles.ok, tiles.absent, tiles.unreachable],
            text: (document.getElementById("aroundMiss").textContent.replace(/^明治期の一帯: /, "") || document.getElementById("aroundLead").textContent).trim(),
            fraction: [...document.querySelectorAll("#shares li")].map((e) => e.textContent.trim().replace(/\s+/g, "")),
            remark: document.getElementById("aroundNote").textContent.trim(),
            horizontalOverflow: document.documentElement.scrollWidth - innerWidth };
        }, areaAround(lon, lat));
        must(r.totalTiles.join() === totalTiles.join(), `狙った応答になっていない（⚠ この検査が何も見ていない）: ${r.totalTiles}`);
        if (text === null) {
          must(r.fraction.join() === "74%田,26%河川・湖沼・海面", `全部読めたのに、割合が違う: ${r.fraction}`);
          must(/で数えた [\d,]+ 画素の割合/.test(r.remark), `割合に分母が無い: ${r.remark}`);
        } else {
          must(r.text === text, `一帯の字が違う: ${r.text}`);
          must(!r.fraction.length && !r.remark, `割合が出ている: ${r.fraction} ／ ${r.remark}`);
        }
        must(r.cached === (totalTiles[0] && !totalTiles[2] ? 1 : 0), `控えの数が違う（読めないタイルがある回は控えない）: ${r.cached}`);
        must(r.horizontalOverflow <= 0, `横に ${r.horizontalOverflow}px あふれている`);
        return text === null ? r.fraction.join(" / ") : `「${r.text}」・割合 0 行・控え ${r.cached}`;
      },
    });

    // **数えるのは、画面の字（約 1.2km × 0.8km）の範囲の画素だけ**（2026-12-30。`docs/adr/0030` の追記）。
    //   **前はタイルの端まで数えていて、範囲の外だけを見て割合を出す地点があった。**
    //   範囲の中と外で色を変えて塗り、**画面に出た画素数と割合だけ**で見る。1 画素ずれても落ちる。
    const measure = (lat, lon) => {
      const { left, top, width, height } = areaPixels(lon, lat), count = width * height;
      const frame = { left: left, right: left + width, top: top, bottom: top + height };
      return { ...frame, count, area: count * metersPerPixel(lat, 16) ** 2,
        end: Math.floor(frame.right / 256), overflows: frame.right % 256 };
    };
    const riceFieldColor = [251, 247, 176, 255], waterColor = [147, 200, 254, 255], colorless = [0, 0, 0, 0];
    const underfoot = (route) => route.fulfill({ status: 200, contentType: "application/json",
      headers: { "access-control-allow-origin": "*" },
      body: JSON.stringify({ type: "FeatureCollection", features: [{ type: "Feature",
        properties: { code: "10701" }, geometry: { type: "Polygon",
          coordinates: [[[120, 20], [150, 20], [150, 50], [120, 50], [120, 20]]] } }] }) });
    // [場合, 緯度, 経度, 中の色, 外の色, 範囲の右端が掛かるタイルを読めなくするか, その端に入る画素, 出る字（null は割合）]
    for (const [name, lat, lon, innerColor, outerColor, dropEdge, fits, text] of [
      ["地点がタイルの中ほど", 35.6553, 139.7967, riceFieldColor, waterColor, false, null, null],
      ["地点がタイルの角のすぐそば", 35.65730, 139.79553, riceFieldColor, waterColor, false, null, null],
      ["北の土地（1 度の幅が違う）", 43.0621, 141.3544, riceFieldColor, waterColor, false, null, null],
      ["範囲の中には色が無く、外にだけある", 35.6553, 139.7967, colorless, riceFieldColor, false, null,
        "この地図では、この場所に色が付いていません"],
      ["読めないタイルに、範囲が 1 画素も掛からない", 35.6553, 139.7944, riceFieldColor, waterColor, true, 0, null],
      ["読めないタイルに、範囲が 1 画素だけ掛かる", 35.6553, 139.79442, riceFieldColor, waterColor, true, 1, part],
    ]) {
      const frame = measure(lat, lon);
      let requestedEdge = 0;
      CASES.push({
        name: `深掘りの一帯の範囲: ${name}`,
        path: `/deep?ll=${lat},${lon}`, origin: NEXT_BASE, viewport: SP,
        async setup(page) {
          requestedEdge = 0;
          await page.route((u) => u.hostname.endsWith("gsi.go.jp"), isAbsent);
          await page.route(/experimental_landformclassification1/, underfoot);
          await page.route(meiji, (route) => {
            const [, x, y] = /\/swale\/16\/(\d+)\/(\d+)/.exec(route.request().url()).map(Number);
            if (dropEdge && x === frame.end) { requestedEdge++; return refuse(503)(route); }
            return paint((dx, dy) => {
              const px = x * 256 + dx, py = y * 256 + dy;
              return px >= frame.left && px < frame.right && py >= frame.top && py < frame.bottom ? innerColor : outerColor;
            })(route);
          });
          // 前の数え方（度で決めた範囲）で控えた値が、タブに残っている形
          await page.addInitScript(([k, v]) => sessionStorage.setItem(k, v), [
            `konjaku:land:v2:area:16:${[lon - .006, lat - .004, lon + .006, lat + .004].map((v) => v.toFixed(5)).join()}`,
            JSON.stringify({ summary: { classCounts: { "荒地": 99 }, classifiedPixels: 99, transparentPixels: 0,
              unknownPixels: 0, tiles: { ok: 9, absent: 0, unreachable: 0 } } })]);
        },
        async check(page) {
          must(Math.abs(frame.area / 960000 - 1) < 0.01, `見る範囲が 1.2km × 0.8km でない: ${frame.area}`);
          must(fits === null || frame.overflows === fits, `端に掛かる画素が狙いと違う（⚠ この検査が何も見ていない）: ${frame.overflows}`);
          await waitFor(page, () => !document.getElementById("aroundFold").hidden || !document.getElementById("aroundMiss").hidden, "一帯の節");
          const r = await page.evaluate(() => ({
            text: (document.getElementById("aroundMiss").textContent.replace(/^明治期の一帯: /, "") || document.getElementById("aroundLead").textContent).trim(),
            fraction: [...document.querySelectorAll("#shares li")].map((e) => e.textContent.trim().replace(/\s+/g, "")).join(),
            remark: document.getElementById("aroundNote").textContent.trim(),
            key: Object.keys(sessionStorage).filter((k) => k.includes(":area:")).length }));
          if (text) must(r.text === text && !r.fraction, `字か割合が違う: ${JSON.stringify(r)}`);
          else {
            must(r.fraction === "100%田", `範囲の外を数えたか、前の控えを出している: ${JSON.stringify(r)}`);
            must(r.remark === `約 1.2km × 0.8km で数えた ${frame.count.toLocaleString()} 画素の割合です。`,
              `数えた画素が ${frame.count} でない: ${r.remark}`);
          }
          must(r.key === (text === part ? 1 : 2), `前の控えと同じ鍵を使っている: ${r.key}`);
          if (dropEdge) must(!!requestedEdge === !!fits, `端のタイルを ${requestedEdge} 回頼んだ（掛からないなら読まない）`);
          return text ? `「${r.text}」` : `${r.fraction}・${frame.count.toLocaleString()} 画素`;
        },
      });
    }
  }

  // **「この一帯は」の割合に、堤防を入れない**（2026-12-30。Owner 判断。`docs/adr/0109` の追記）。
  //   **線の画素の数は、線の太さで決まる。**土地の広さではない。
  //   範囲の中の、上から何画素めかで色を変えて塗り、**画面に出た割合・分母・字**を見る。
  {
    const [lat, lon] = [35.6553, 139.7967], area = areaAround(lon, lat);
    const { left: left, top: top, width: width, height: height } = areaPixels(lon, lat), count = width * height;
    const riceField = [251, 247, 176, 255], water = [147, 200, 254, 255], leveeItem = [144, 73, 11, 255], noColor = [0, 0, 0, 0];
    const leveeText = "堤防も描かれています。線なので、割合に入れていません。";
    const onlyText = "描かれているのは、堤防だけです。線なので、割合は出していません。";
    const colorNotInLegend = [255, 0, 255, 255];
    const denominator = (n) => `約 1.2km × 0.8km で数えた ${n.toLocaleString()} 画素の割合です。`;
    const respond = (status) => (route) => route.fulfill({ status, body: "",
      headers: { "access-control-allow-origin": "*" } });
    const likeThis = "明治期、この一帯はどうだったか";
    // [場合, 範囲の中の i 番めの画素の色, 範囲の外の色, 左端の列のタイルの応答（null は塗る）, 見出し, 割合, 注]
    for (const [name, color, outside, end, heading, fraction, remark] of [
      ["堤防がいちばん多くても、1 位にしない", (i) => i < width * 100 ? leveeItem : i < width * 160 ? water : riceField, riceField, null,
        likeThis, [Math.round((height - 160) / (height - 100) * 100) + "%田", Math.round(60 / (height - 100) * 100) + "%河川・湖沼・海面"],
        denominator(width * (height - 100)) + leveeText],
      ["堤防が 1 画素だけでも、外したと言う", (i) => i ? riceField : leveeItem, riceField, null, likeThis, ["100%田"], denominator(count - 1) + leveeText],
      ["堤防が無ければ、何も言わない", () => riceField, riceField, null, likeThis, ["100%田"], denominator(count)],
      ["堤防が範囲の外にだけあるときも、何も言わない", () => riceField, leveeItem, null, likeThis, ["100%田"], denominator(count)],
      ["0.5% に満たない区分の数に、堤防を入れない", (i) => i < 5 ? leveeItem : i < 10 ? water : riceField, riceField, null, likeThis, ["100%田"],
        denominator(count - 5) + "0.5% 未満の 1 区分は、省いています。" + leveeText],
      // 切る所と、断りの字の数が合っていること。前は 0.5% で切り、字は「1%」だった
      ["ちょうど 0.5% からは出し、断りを言わない", (i) => i < Math.ceil(count * 0.005) ? water : riceField, riceField, null, likeThis,
        ["99%田", "1%河川・湖沼・海面"], denominator(count)],
      ["0.5% に 1 画素足りなければ出さず、0.5% と言う", (i) => i < Math.ceil(count * 0.005) - 1 ? water : riceField, riceField, null, likeThis,
        ["100%田"], denominator(count) + "0.5% 未満の 1 区分は、省いています。"],
      // **地図は読めている。**「範囲の外です」「色が付いていません」と言わない
      ["堤防だけで、ほかに色が無い", (i) => i < width * 3 ? leveeItem : noColor, noColor, null, onlyText, [], ""],
      ["堤防だけで、404 のタイルが混じる", (i) => i % width > width - 9 ? leveeItem : noColor, noColor, 404, onlyText, [], ""],
      // **ほかの何かが描かれている。**「だけです」と言わない
      ["堤防と、凡例に無い色があれば、「だけ」と言わない", (i) => i < width * 3 ? leveeItem : i < width * 4 ? colorNotInLegend : noColor, noColor, null,
        leveeText, [], ""],
      ["堤防だけでも、読めないタイルがあれば、先にそう言う", (i) => i % width > width - 9 ? leveeItem : noColor, noColor, 503,
        "明治期の地図の一部を、うまく読み込めませんでした。割合は出していません", [], ""],
      ["堤防があっても、読めないタイルがあれば割合を出さない", (i) => i % 2 ? leveeItem : riceField, riceField, 503,
        "明治期の地図の一部を、うまく読み込めませんでした。割合は出していません", [], ""],
    ]) {
      let edgeCount = 0;
      CASES.push({
        name: `深掘りの一帯の堤防: ${name}`,
        path: `/deep?ll=${lat},${lon}`, origin: NEXT_BASE, viewport: { width: 320, height: 640 },
        async setup(page) {
          edgeCount = 0;
          await page.route(meiji, (route) => {
            const [, x, y] = /\/swale\/16\/(\d+)\/(\d+)/.exec(route.request().url()).map(Number);
            if (end && x === Math.floor(left / 256)) { edgeCount++; return respond(end)(route); }
            return paint((dx, dy) => {
              const a = x * 256 + dx - left, b = y * 256 + dy - top;
              return a >= 0 && a < width && b >= 0 && b < height ? color(b * width + a) : outside;
            })(route);
          });
          // 前の数え方の値が、同じ範囲の鍵でタブに残っている形（堤防も分母に入っている）
          await page.addInitScript(([k, v]) => sessionStorage.setItem(k, v), [
            `konjaku:land:v2:area:16:${[area.w, area.s, area.e, area.n].map((v) => v.toFixed(5)).join()}`,
            JSON.stringify({ summary: { classCounts: { "荒地": 60, "堤防": 39 }, classifiedPixels: 99,
              transparentPixels: 0, unknownPixels: 0, tiles: { ok: 9, absent: 0, unreachable: 0 } } })]);
        },
        async check(page) {
          await waitFor(page, () => !document.getElementById("aroundFold").hidden || !document.getElementById("aroundMiss").hidden, "一帯の節");
          const r = await page.evaluate(() => ({
            heading: (document.getElementById("aroundMiss").textContent.replace(/^明治期の一帯: /, "") || document.getElementById("aroundLead").textContent).trim(),
            fraction: [...document.querySelectorAll("#shares li")].map((e) => e.textContent.trim().replace(/\s+/g, "")),
            remark: document.getElementById("aroundNote").textContent.trim(),
            key: Object.keys(sessionStorage).filter((k) => k.includes(":area:")).length,
            horizontalOverflow: document.documentElement.scrollWidth - innerWidth }));
          must(!end || edgeCount, "端のタイルを頼んでいない（⚠ この検査が何も見ていない）");
          must(r.key === 1, `前の控えと鍵が違う（⚠ この検査が何も見ていない）: ${r.key}`);
          must(r.heading === heading, `見出しが違う: ${r.heading}`);
          must(r.fraction.join() === fraction.join(), `割合が違う: ${r.fraction}`);
          must(r.remark === remark, `分母か断りが違う: ${r.remark}`);
          must(r.horizontalOverflow <= 0, `横に ${r.horizontalOverflow}px あふれている`);
          return `${r.fraction.join(" / ") || `「${r.heading}」`}${remark.includes(leveeText) ? "・堤防の字あり" : ""}`;
        },
      });
    }
  }

  let letThrough = () => {};
  CASES.push({
    name: "深掘りの空中写真: 遅れて届いた絵は、届いてから写真の枠になる",
    path: `/deep?${TOYOSU}`, origin: NEXT_BASE, viewport: SP,
    setup: (page) => {
      const signal = new Promise((ok) => { letThrough = ok; });
      return stop((id, confirmation) => !confirmation && id === "gazo1"
        && (async (route) => { await signal; await route.fallback(); }))(page);
    },
    async check(page) {
      const before = (await inspect(page)).frame.filter((w) => !w.image);
      must(before.length === 1 && before[0].dashed && !before[0].windowText,
        `待つあいだの枠が「絵の無い枠」1 つでない: ${JSON.stringify(before)}`);
      await page.locator(".photo__era", { hasText: before[0].year }).click();
      must(await page.locator("#photoThen.frame--none").count() === 1, "待つあいだに、写真の枠になっている");
      letThrough();
      await waitFor(page, () => !document.querySelector("#photoThen.frame--none"), "遅れて届く絵の枠");
      verifyFrame(await inspect(page));
      return `${before[0].year}: 待つあいだは破線、届いたら写真の枠`;
    },
  });

  // **真ん中の印が、その地点の画素に重なること**（2026-12-29）。
  //   **絵を px で置いていたので、窓が 160px でない幅では印がずれていた**
  //     （実測: 幅 320 で縦横とも 37.5px）。**文は「真ん中の点がこの地点です」と言っていた。**
  // **地点の画素は、住所の緯度・経度と絵の URL から、ここで計算する**（画面の印付けを借りない）。
  // **1 度ひらいて、幅だけを変えていく**（回転や窓の大きさを変えたときも合うこと）。
  // **写真を読めないと枠が 2 つに減り、窓は 160px より大きくなる。**そちらも見る。
  const markOffset = ([worldX, worldY]) => {   // 段 0 のタイルの位置。段 z では 2 の z 乗倍
    return [...document.querySelectorAll(".frame")].filter((f) => f.checkVisibility() && f.querySelector("img")).map((f) => {
      const win = f.querySelector(".frame__win"), w = win.getBoundingClientRect();
      const mark = getComputedStyle(win, "::after"), motion = new DOMMatrix(mark.transform);
      const edge = mark.boxSizing === "border-box" ? 0 : 2 * parseFloat(mark.borderLeftWidth);
      const markX = w.left + win.clientLeft + parseFloat(mark.left) + motion.e + (parseFloat(mark.width) + edge) / 2;
      const markY = w.top + win.clientTop + parseFloat(mark.top) + motion.f + (parseFloat(mark.height) + edge) / 2;
      const imageList = [...f.querySelectorAll("img")].map((i) => {
        const [z, x, y] = i.src.match(/\/(\d+)\/(\d+)\/(\d+)\.\w+$/).slice(1).map(Number);
        return { i, z, r: i.getBoundingClientRect(), u: worldX * 2 ** z - x, v: worldY * 2 ** z - y };
      });
      const point = imageList.find((e) => e.u >= 0 && e.u < 1 && e.v >= 0 && e.v < 1);
      return { year: f.querySelector(".frame__y").textContent.trim(),
        x: markX - (point.r.left + point.u * point.r.width), y: markY - (point.r.top + point.v * point.r.height),
        // 窓に写っている広さ（縮尺が違っても比べられるよう、地球 1 周に対する割合）
        area: win.clientWidth / point.r.width / 2 ** point.z,
        marking: f.querySelectorAll("img[data-point]").length === 1 && point.i.hasAttribute("data-point"),
        fillsUp: Math.min(...imageList.map((e) => e.r.left)) <= w.left + 1 && Math.max(...imageList.map((e) => e.r.right)) >= w.right - 1
          && Math.min(...imageList.map((e) => e.r.top)) <= w.top + 1 && Math.max(...imageList.map((e) => e.r.bottom)) >= w.bottom - 1 };
    });
  };
  for (const [name, frameCount, decide] of [
    ["9 つの枠", 9, () => null],
    ["写真を読めず 2 つに減った枠", 2, (id) => id !== "seamlessphoto" && drop],
  ]) CASES.push({
    name: `深掘りの空中写真: 真ん中の印が、どの幅でもその地点に重なる（${name}）`,
    path: `/deep?${TOYOSU}`, origin: NEXT_BASE, viewport: { width: 320, height: 667 },
    setup: stop(decide),
    async check(page) {
      await inspect(page);
      const [lat, lon] = TOYOSU.slice(3).split(",").map(Number), worldPosition = tilePosition(lon, lat, 0);
      const max = [];
      let previousArea = null;
      for (const width of [320, 360, 390, 430, 667, 1280]) {
        await page.setViewportSize({ width, height: 667 });
        await page.waitForTimeout(150);
        const perYear = new Map();
        const click = await page.locator(".photo__era:visible").all();
        for (const b of click.length ? click : [null]) {
          await b?.click();
          for (const w of await page.evaluate(markOffset, worldPosition)) perYear.set(w.year, w);
        }
        const r = [...perYear.values()];
        must(r.length === frameCount, `幅 ${width}: 絵の枠が ${frameCount} でない: ${r.length}`);
        for (const w of r) {
          must(Math.abs(w.x) <= 2 && Math.abs(w.y) <= 2,
            `幅 ${width}: ${w.year}の印が、その地点から横 ${w.x.toFixed(1)}px・縦 ${w.y.toFixed(1)}px ずれている`);
          must(w.marking, `幅 ${width}: ${w.year}で、その地点の 1 枚に data-point が付いていない`);
          must(w.fillsUp, `幅 ${width}: ${w.year}の窓に、絵の無い端がある`);
          previousArea ??= w.area;
          must(Math.abs(w.area / previousArea - 1) < 0.02, `幅 ${width}: ${w.year}だけ、写っている広さが違う`);
        }
        max.push(`${width}: ${Math.max(...r.flatMap((w) => [Math.abs(w.x), Math.abs(w.y)])).toFixed(1)}px`);
      }
      return `いちばん大きいずれ ${max.join(" ／ ")}`;
    },
  });
}

// 「なぜこうなった」で、人の手が入った地形を読めないとき、自然の地形だけを黙って出さない（掟 §1）。
//   実際に黙っていた（2026-12-29）。盛土の説明が消えるだけで、手が入っていない土地と見分けられなかった。
//   「無い」（404・その点に面が無い）ときは、読めなかったと言わない。
{
  const isArtificial = /\/xyz\/experimental_landformclassification2\//;
  const couldNotRead = /盛土・埋立・切土のデータは、うまく読み込めませんでした。/;
  for (const [name, perform, embankment, say] of [
    ["を読めて、区分がある", null, true, false],
    ["を、通信が落ちて読めない", (r) => r.abort(), false, true],
    ["を、500 で読めない", (r) => r.fulfill({ status: 500, body: "" }), false, true],
    ["の資料が無い（404）", (r) => r.fulfill({ status: 404, body: "" }), false, false],
    ["を読めて、この点に区分が無い", (r) => r.fulfill({ status: 200, contentType: "application/json",
      body: '{"type":"FeatureCollection","features":[]}' }), false, false],
  ]) CASES.push({
    name: `深掘りの「なぜこうなった」: 人の手が入った地形${name}`,
    path: `/deep?${TOYOSU}`, origin: NEXT_BASE, viewport: SP,
    setup: async (page) => { if (perform) await page.route(isArtificial, perform); },
    async check(page) {
      await waitFor(page, () => document.querySelector("#why .elev"), "なぜこうなった");
      const r = await page.evaluate(() => ({
        lead: document.getElementById("gloss").textContent.trim(),
        landClass: document.getElementById("term").textContent.trim(),
        heading: [...document.querySelectorAll("#why .why__k, #why summary")].map((e) => e.textContent.trim()),
        text: document.getElementById("why").innerText,
      }));
      must(r.landClass === "国土地理院の区分：旧水部" && r.heading.includes("この土地の成り立ち"),
        `読めている自然の地形まで変わった: ${JSON.stringify(r)}`);
      must(r.heading.some((k) => k.startsWith("人の手が入った土地")) === embankment,
        `人の手が入った地形の説明が、${embankment ? "出ていない" : "出ている"}: ${JSON.stringify(r.heading)}`);
      must(couldNotRead.test(r.text) === say,
        say ? `読めなかったことを黙っている: ${JSON.stringify(r.heading)}` : `読めたか無いのに、読めなかったと言っている: ${r.text}`);
      return `${r.heading.join(" ／ ")}${say ? " ／ 読めなかったと言う" : ""}`;
    },
  });
}

CASES.push({
  // **地図が主役**（`.claude/rules/domain.md`）。**その主役を、見えていない箱に取らせない。**
  //   **実際に踏んだ（2026-08-29・375x667）**: 板（`#bottom`）は画面いっぱいに広がるが、
  //   **出典の段は右端の箱しか見えていない。****残りは透けているのに押しどまりになっていた。**
  //   **「ここ」の印がちょうどその段に入り、印から引いても 1px も動かなかった。**
  // **同じ操作が 1024x768 と 1440x950 では動いていた。****狭い幅だけの話。**
  //   **だから、比べる相手（PC）も一緒に見る。****片方だけだと「元から動かない」と区別できない。**
  name: "地点の印のところから、地図を動かせる",
  path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport: { ...SP, height: 600 },   // 板が低くても、印が出典の横の透けた段に来る高さ
  async check(page) {
    await waitAnswer(page);
    // **板が伸びきってから測る**（`CLAUDE.md` §9「器ではなく、落ち着いたことを待つ」）。
    //   **答えの字だけで測ると、年代のボタンが出る前なので板が短く、
    //   印が板の外に居る。****そのままだと、壊しても素通りする**（実際にそうなった）。
    await waitFor(page, () => document.querySelectorAll("#eras .era").length > 0, "年代のボタン");
    await waitFor(page, () => {
      const a = document.querySelector(".attrib__btn");
      return !!a && a.checkVisibility();
    }, "出典");
    await openPage(page);   // 説明を上げると、積み上げの上の端が、印の高さまで来る
    await page.waitForTimeout(600);
    // **印が板の段に入っていることを、先に確かめる。**
    //   **入っていなければ、この検査は何も見ていない**（幅や板の高さが変われば外れる）。
    const isInLevel = await page.evaluate(() => {
      const q = document.querySelector(".me").getBoundingClientRect();
      const b = document.getElementById("bottom").getBoundingClientRect();
      const y = q.y + q.height / 2;
      return { isInside: y > b.top && y < b.bottom,
               markY: Math.round(y), sheetY: Math.round(b.top), sheetBottom: Math.round(b.bottom) };
    });
    must(isInLevel.isInside,
      `地点の印が板の範囲に入っていない（印 y=${isInLevel.markY} ／ 板 ${isInLevel.sheetY}〜${isInLevel.sheetBottom}）`
      + "。⚠ このままでは、⚠ この検査は何も見ていない");
    // **地図が動いたかは、タイルの絵の位置で見る**（URL は引いただけでは変わらない）
    const image = () => page.evaluate(() => {
      const im = document.querySelector('[data-layer="base"] :is([data-tile], img)');
      if (!im) return null;
      const q = im.getBoundingClientRect();
      return `${Math.round(q.x)},${Math.round(q.y)}`;
    });
    const lookUp = async (x, y) => {
      const before = await image();
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x - 100, y - 100, { steps: 12 });
      await page.mouse.up();
      await page.waitForTimeout(300);
      const after = await image();
      return { before, after, moved: !!before && before !== after };
    };
    const mark = await page.evaluate(() => {
      const q = document.querySelector(".me").getBoundingClientRect();
      const t = document.elementFromPoint(Math.round(q.x + q.width / 2), Math.round(q.y + q.height / 2));
      return { x: Math.round(q.x + q.width / 2), y: Math.round(q.y + q.height / 2),
               covers: t ? (t.id || t.className || t.tagName) : "無し" };
    });
    must(mark.covers !== "bottom",
      `地点の印が、板の透けている段に入っている（触ると ${mark.covers} が返る）`);
    const r = await lookUp(mark.x, mark.y);
    must(r.moved, `地点の印から地図を引いても動かない（${r.before} のまま）`);

    // **札の上では動かないこと**（打ち消しすぎると、今度は札を読めなくなる）
    const label = await page.evaluate(() => {
      const q = document.getElementById("gloss").getBoundingClientRect();
      return { x: Math.round(q.x + q.width / 2), y: Math.round(q.y + q.height / 2) };
    });
    const s = await lookUp(label.x, label.y);
    must(!s.moved, `答えの字を引いたら、⚠ 背面の地図が動いた（${s.before} → ${s.after}）`);
    // **出典は押せたままであること**
    const credit = await page.evaluate(() => {
      const a = document.querySelector(".attrib__btn");
      const q = a.getBoundingClientRect();
      const t = document.elementFromPoint(Math.round(q.x + q.width / 2), Math.round(q.y + q.height / 2));
      return { pressable: !!(t && a.contains(t)), onTouch: t ? (t.id || t.className || t.tagName) : "無し" };
    });
    must(credit.pressable, `出典が押せなくなっている（触ると ${credit.onTouch} が返る）`);
    return `印(${mark.x},${mark.y}) ${r.before} → ${r.after} ／ 札は動かさない ／ 出典は押せる`;
  },
});

// **タブレットの幅**（2026-08-29。Owner 判断で「このままでよい」）。
//   **実測して、壊れているところは無かった**（横あふれ 0・押せるものは 44 以上・
//   **700px 以上はすでに PC と同じ扱い**）。
//   **だから直さない。****かわりに、壊れたときに気づけるようにする。**
// **横向きは縦が短い**（768〜820px）。**そこが最初に窮屈になる**ので、縦も測る。
const TABLET = [
  { name: "iPad mini 縦", viewport: { width: 768, height: 1024 } },
  { name: "iPad mini 横", viewport: { width: 1024, height: 768 } },
  { name: "iPad Pro 横", viewport: { width: 1366, height: 1024 } },
];
for (const t of TABLET) {
  CASES.push({
    name: `タブレット（${t.name}）でも、散歩中の画面が壊れない`,
    path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport: t.viewport,
    // **文字を大きくした状態で測る**（端末の文字サイズ設定に相当）。
    //   **既定の文字だと、板は上限に届かない。****届かないと、上限の主張は何も見ていない**
    //   （実際に、上限を 3 倍にしても素通りした）。
    //   **横向きは縦が 768px しかない。****そこで初めて、板が検索窓へ迫る。**
    setup: (page) => page.addInitScript(() => addEventListener("DOMContentLoaded", () => {
      const st = document.createElement("style");
      st.textContent = "html{font-size:20px}";
      document.head.append(st);
    })),
    async check(page) {
      await waitAnswer(page);
      await waitFor(page, () => document.querySelectorAll("#eras .era").length > 0, "年代のボタン");
      // **いちばん高くなる状態で測る**（畳んだままでは、伸びたときを見られない）
      await openPage(page);
      await openWhy(page);
      await page.waitForTimeout(500);
      const r = await page.evaluate(() => {
        const doc = document.documentElement;
        const isVisible = (id) => {
          const e = document.getElementById(id);
          return e && e.checkVisibility() ? e.getBoundingClientRect() : null;
        };
        const bar = isVisible("bar"), bottom = isVisible("bottom"), gloss = isVisible("gloss");
        // **押せるものは 44 を割らない**（幅が変わっても同じ）
        const smallOnes = [...document.querySelectorAll("button, a[href], input")]
          .filter((e) => e.checkVisibility())
          .map((e) => ({ e, q: e.getBoundingClientRect() }))
          .filter(({ q }) => q.height < 44 || q.width < 44)
          .map(({ e, q }) => `${e.id || e.className || e.tagName}=${Math.round(q.width)}x${Math.round(q.height)}`);
        return {
          horizontalOverflow: doc.scrollWidth - doc.clientWidth,
          columnWidth: bottom ? Math.round(bottom.width) : null,
          searchWidth: bar ? Math.round(bar.width) : null,
          answerVisible: !!gloss && gloss.top >= 0 && gloss.bottom <= innerHeight,
          answerLength: (document.getElementById("gloss")?.textContent ?? "").trim().length,
          smallOnes,
        };
      });
      // **横へあふれない**（本文が横に流れると、読む順が崩れる）
      must(r.horizontalOverflow === 0, `横へ ${r.horizontalOverflow}px あふれている`);
      // **柱と検索窓は同じ幅**（片方だけ伸びると、目の動きが揃わない）
      must(r.columnWidth === r.searchWidth, `柱 ${r.columnWidth}px と検索窓 ${r.searchWidth}px の幅が違う`);
      // **板が検索窓を押し出さないことは、ここでは見ない。**
      //   **タブレットでは、板が上限に届かない**（実測: 文字 20px ＋「なぜそう言える？」を
      //   開いても、1024x768 で板の上端 444px ／ 検索窓の下端 72px）。
      //   **柱が 760px 広いので、中身が縦に伸びない。**
      //   **届かない主張を置くと、「見ている」ように読めて、何も見ていない**
      //   （実際に、上限を 3 倍にしても素通りした）。
      //   **上限が効くのは狭い幅。****それは 320px の検査が見ている。**
      must(r.answerVisible && r.answerLength > 10,
        `答えの 1 文が画面に収まっていない（${r.answerLength} 字）`);
      must(r.smallOnes.length === 0, `44 を割る操作要素がある: ${r.smallOnes.join(" / ")}`);
      return `あふれ 0 ／ 柱 ${r.columnWidth}px ／ 答え ${r.answerLength} 字 ／ 44 未満 0 個`;
    },
  });
}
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
    // 次の 1 回だけ、変えるときに投げる。投げたことは、受け手の無い失敗として届く
    const throwOnce = (t) => t.evaluate(() => {
      window.threw = false;
      addEventListener("unhandledrejection", (e) => { if (e.reason?.message === "わざと") { e.preventDefault(); window.threw = true; } }, { once: true });
      const { real } = fakes.change; let hasThrown = false;
      fakes.change.run = (store, change) => { if (hasThrown) return real(store, change); hasThrown = true; return real(store, () => { throw new Error("わざと"); }); };
    });
    const threw = (t) => waitFor(t, () => window.threw, "わざと投げた例外");
    const A = await map("豊洲"), B = await open("/take"), code = await deposit(B, [toPoint("春日部")]);
    await throwOnce(A); await A.locator("#save").click(); await threw(A);
    await shouldSay(A, { text: "", button: "", mark: "☆ 保存" }, "保存で例外が出た");
    await A.locator("#save").click(); await waitForWrite(A); await shouldSay(A, doneText, "もう一度、保存を押した");
    await A.locator("#save").click(); await waitForWrite(A);
    await throwOnce(A); await A.locator("#did button").click(); await threw(A);
    await shouldSay(A, removedText, "元に戻すで例外が出た");
    await A.locator("#did button").click(); await waitForWrite(A); await shouldSay(A, { text: "", mark: "★ 保存" }, "もう一度、元に戻すを押した");
    await throwOnce(B); await B.locator("#recvIn").fill(code); await B.locator("#recvGo").click(); await threw(B);
    must(await B.locator("#recvGo").isEnabled(), "受け取りで例外が出たら、「受け取る」が押せないまま残った");
    await B.locator("#recvGo").click(); await B.waitForURL(/\/saved/);
    await sameItem(B, ["浦安", "春日部", "豊洲"], "もう一度、受け取った");
    return "3 つとも、もう一度押せばできる";
  }, { setup: (sandbox) => installFake(sandbox, "/infra/saved/saved-places.js", "change") }],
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
      const target = [["保存", "#save"], ["この場所を共有", "#share"], ["くわしく", ".act__deep"], ["1 行の口", ".did__go"]]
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
      const button = document.querySelector(".did__go");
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
//   返事を止めておき、保存のあとに放して、その順を必ず作る。色の一覧が出る「成り立ち」で見る。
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

// ---- 見かたが在るかは、資料ごとに決まる ----
//   前は、地形が出ないと、写真を調べもしなかった。いまは、地形が無くても・読めなくても、写真と明治期を読む。
for (const [name, perform, needed] of [
  ["地形の地図が無い", (r) => r.fulfill({ status: 404, body: "" }), { state: "absent", formation: "absent" }],
  ["地形の地図は在るが、この点に区分が無い", (r) => r.fulfill({ status: 200, contentType: "application/json",
    headers: { "access-control-allow-origin": "*" }, body: '{"type":"FeatureCollection","features":[]}' }), { state: "absent", formation: "ok" }],
  ["地形を読めない", (r) => r.abort(), { state: "unreachable", formation: "unreachable" }],
]) CASES.push({
  name: `${name}ときも、写真と明治期を調べる（明治期の答えを見出しに出し、地形が無いことと読めないことを下で言い分ける）`,
  path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport: SP,
  setup: async (page) => {
    page.photo = new Set();
    page.on("request", (q) => { const m = q.url().match(/\/xyz\/(ort_\w+|gazo\d)\//); if (m) page.photo.add(m[1]); });
    await page.route("**/*.geojson", perform);
  },
  async check(page) {
    await waitFor(page, () => /でした$/.test(document.getElementById("gloss").textContent), "地形が無くても答えが出ること");
    // 画面が自分で調べた分。下で同じ口を呼ぶ前に数える
    for (let i = 0; i < 40 && page.photo.size < 7; i++) await page.waitForTimeout(100);
    must(page.photo.size === 7, `写真を ${page.photo.size} 年代しか調べていない`);
    const [lat, lon] = new URL(page.url()).searchParams.get("ll").split(",").map(Number), { landform, modes } = await askLand(page, { lon, lat }, { withPhotos: true });
    const r = await page.evaluate(([landform, modes]) => {
      return { state: landform.state, formation: modes.land, meiji: modes.meiji, photo: modes.photo,
        text: document.getElementById("gloss").textContent, noteText: document.getElementById("glossNote").textContent, note: document.getElementById("kickNote").textContent, era: document.getElementById("eras").checkVisibility() };
    }, [landform, modes]);
    for (const k of Object.keys(needed)) must(r[k] === needed[k], `${k} が ${r[k]}（${needed[k]} のはず）`);
    must(r.meiji === "ok" && r.photo === "ok", `地形のせいで、ほかの見かたが決まらない: ${JSON.stringify(r)}`);
    must(/^ここは .+ でした$/.test(r.text) && r.noteText === (r.state === "absent" ? "この場所の地形は、まだ分類できていません" : "地形分類を、うまく読み込めませんでした") && !r.era, `画面が前と違う: ${JSON.stringify(r)}`);
    must(r.note === (r.state === "absent" ? "" : "少し待って、もう一度お試しください"), `読めないときと無いときで、次にすることが違う: 「${r.note}」`);
    return `成り立ち ${r.formation}・明治期 ok・写真 ok・写真 7 年代を調べた`;
  },
});

// ---- 明治期の地図の 1 枚を、絵と、画素ごとの区分にする（範囲で読む口） ----
//   凡例は、映した絵と同じ画素から数える。別々に取ると、絵と凡例が食い違いうる。
CASES.push({
  name: "明治期の地図の絵と区分は、同じ 1 枚から作り、点の答えと合い、2 回取らない", path: `/?${KASUKABE}`, origin: NEXT_BASE, viewport: SP,
  setup: (page) => { page.taken = []; page.on("request", (q) => { if (/\/swale\//.test(q.url())) page.taken.push(q.url()); }); },
  async check(page) {
    await waitAnswer(page);
    const [lat, lon] = new URL(page.url()).searchParams.get("ll").split(",").map(Number), { landCover } = await askLand(page, { lon, lat });
    await defineReadLandCoverTile(page);
    const r = await page.evaluate(async ([where, point]) => {
      const t = Konjaku.tileOf(where, 16);
      const [a, b] = (await Promise.all([globalThis.readLandCoverTile(t.x, t.y), globalThis.readLandCoverTile(t.x, t.y)])).map(({ state, value }) => ({ state, ...value }));
      const painted = Object.assign(document.createElement("canvas"), { width: 256, height: 256 }).getContext("2d"); painted.drawImage(a.image, 0, 0);
      const image = painted.getImageData(0, 0, 256, 256).data;
      // 絵の画素を、もう一度ふつうに読んで、区分と突き合わせる
      let differences = 0, hasColor = 0;
      for (let i = 0; i < a.classes.length; i++) {
        const c = image[i * 4 + 3] ? KonjakuSwale.classify(image[i * 4], image[i * 4 + 1], image[i * 4 + 2]) : null;
        const needed = !image[i * 4 + 3] ? 0 : c ? Konjaku.SWALE.indexOf(c) + 1 : 255;
        if (needed) hasColor++;
        if (needed !== a.classes[i]) differences++;
      }
      return { point: point.value, imagePoint: Konjaku.SWALE[a.classes[t.py * 256 + t.px] - 1]?.name, differences, hasColor, sameItem: a.image === b.image, state: a.state };
    }, [{ lon, lat }, landCover]);
    must(r.state === "ok" && r.hasColor > 0 && r.hasColor < 65536 && r.differences === 0, `絵と区分が合わない: ${JSON.stringify(r)}`);
    must(r.point && r.point === r.imagePoint, `点の答えと、絵の同じ点の区分が違う: ${JSON.stringify(r)}`);
    must(r.sameItem && page.taken.length > 0 && new Set(page.taken).size === page.taken.length, `同じ画像を 2 回取っている: ${page.taken.length} 回`);
    return `${r.point}・色のある画素 ${r.hasColor}・取ったのは ${page.taken.length} 枚`;
  },
});
CASES.push({
  name: "明治期の地図の 1 枚は、無い（404）と読めないを分け、読めなかったことは覚えない", path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport: SP,
  setup: (page) => { page.action = (r) => r.abort(); return page.route(/\/swale\/16\/1\/[12]\.png/, (r) => page.action(r)); },
  async check(page) {
    await waitAnswer(page);
    await defineReadLandCoverTile(page);
    const read = (y) => page.evaluate((y) => globalThis.readLandCoverTile(1, y).then((r) => r.state + (r.value?.image ? "・絵" : "")), y);
    const actual = [await read(1)];
    page.action = (r) => r.fulfill({ status: 403, body: "" }); actual.push(await read(1));
    page.action = (r) => r.fulfill({ status: 404, body: "" }); actual.push(await read(2));
    page.action = (r) => r.fulfill({ status: 200, contentType: "image/png", body: Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64") });
    actual.push(await read(1));
    must(actual.join() === "unreachable,unreachable,absent,ok・絵", `状態が違う: ${actual.join(" → ")}`);
    return "通信断・403 は読めない、404 は無い、あとで届けば読める";
  },
});
CASES.push({
  name: "足元の資料を読めなかったときも、「くわしく →」は、その場所の読み物へ行ける",
  path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport: SP,
  setup: (page) => page.route("**/*.geojson", (r) => r.abort()),
  async check(page) {
    await waitFor(page, () => /地形分類を、うまく読み込めませんでした/.test(document.getElementById("glossNote").textContent), "読めないと言うこと");
    await openPage(page);
    must(await page.locator("#deepLink").isVisible(), "読み物への口が消えた（⚠ 前は「なぜそう言える？」の中から行けた）");
    const linkTarget = await page.locator("#deepLink").getAttribute("href");
    must(/[?&]ll=35\.65/.test(linkTarget), `行き先に場所が無い: ${linkTarget}`);
    return linkTarget;
  },
});
const doesDisappear = (page) => page.evaluate(() => {
  const persists = [], cannotJudge = [];
  const wasClosed = [...document.querySelectorAll("details:not([open])")];
  for (const d of wasClosed) d.open = true;
  for (const el of document.querySelectorAll("[id]")) {
    const restore = [];
    for (let a = el; a && a !== document.documentElement; a = a.parentElement) {
      if (a.hidden) { restore.push(a); a.hidden = false; }
    }
    const original = el.hidden;
    el.hidden = false;
    if (!el.checkVisibility()) cannotJudge.push(el.id);
    else {
      el.hidden = true;
      if (el.checkVisibility()) persists.push(`${el.id}（${el.className || el.tagName}）`);
    }
    el.hidden = original;
    for (const a of restore) a.hidden = true;
  }
  for (const d of wasClosed) d.open = false;
  return { persists, cannotJudge, seen: document.querySelectorAll("[id]").length };
});

for (const [name, path, viewport, shape = [null]] of [
  // 狭い幅の地図は、高さと見かたで出るものが違う。全部の形を通して、どれかで判定できること
  ["散歩中の画面", `/?${TOYOSU}`, SP, [["map", "more"], ["land", "more"], ["near", "more"], "PC の地図", "PC の成り立ち", "PC の写真"]],
  ["受け取り口", "/take", PC],
  ["深掘り画面", `/deep?${TOYOSU}`, PC],
]) {
  CASES.push({
    name: `${name}は、hidden にしたものが本当に消える`,
    path, origin: NEXT_BASE, viewport,
    async check(page) {
      await screenReady(page, path);
      const attempt = [];
      for (const f of shape) {
        if (f === "PC の地図") { await page.setViewportSize(PC); await pressSeat(page, "map", "地図"); await openWhy(page); }
        else if (f === "PC の成り立ち") {   // 凡例は塗り終わるまで空なので、出るのを待つ
          await toFormation(page);
          await waitFor(page, () => document.querySelectorAll("#legend li").length > 0, "凡例");
        }
        else if (f === "PC の写真") await toPhoto(page);
        else if (f) await page.evaluate(([m, h]) => Object.assign(document.getElementById("app").dataset, { mode: m, tall: h }), f);
        await page.waitForTimeout(f ? 300 : 0);
        attempt.push(await doesDisappear(page));
      }
      const r = { seen: attempt[0].seen, persists: [...new Set(attempt.flatMap((x) => x.persists))],
        cannotJudge: attempt[0].cannotJudge.filter((id) => attempt.every((x) => x.cannotJudge.includes(id))) };
      must(r.seen > 10, `見た要素が少なすぎる（${r.seen} 件）。⚠ 画面が出ていない可能性`);
      must(!r.persists.length,
        `hidden にしても消えないものがある: ${r.persists.join(" / ")}`
        + "。⚠ **その規則に `[hidden]{display:none}` を足す**");
      // **判定できなかったものを黙って通さない。****数が増えたら、見えていない範囲が広がっている**
      // 「← 地図」は、狭い幅だけに出る（広い幅では「地図」が在る）
      if (viewport === PC) r.cannotJudge = r.cannotJudge.filter((id) => id !== "phoneBack");
      must(!r.cannotJudge.length,
        `hidden かどうかを判定できなかった: ${r.cannotJudge.join(" ")}`
        + "。⚠ **親が隠れているか、⚠ 描かれていない**");
      return `${r.seen} 件を見て、⚠ 全部消えた`;
    },
  });
}

// **年代のチップに見出しを付けた**（2026-08-30。Owner が絵で決めた）。
//   **押す前に「いつ変わったか」と読まれていた**（利用者役 5 名中 3 名。実在の利用者ではない）。
//   **`docs/adr/0006` は「いつ変わったか」を言わないと決めている。**
//   **言わないと決めているのに、チップが言っているように見えていた。**
// **見出しは「問いへの近さ」順**（2026-08-31。Owner 判断）。
//   **名乗り「この土地は、昔なんだったのか？」に、いちばん大きい字で答える。**
//   **前は「確実性の高い順」**（`docs/adr/0030`）で、**どの土地でも見出しは地形分類だった。**
//   **実測（2026-08-30・利用者役 5 名中 3 名。実在の利用者ではない）**:
//     **春日部と軽井沢で「これは昔の答えではない」と読まれた。**
//     **春日部は「明治期は 田」を既に出していた。****見出しでなかっただけ。**
//
// **相手先が何を返すかは主張しない**（`CLAUDE.md` §9）。
//   **返ってきた明治期の値を控えてから、見出しがそれと合っているかを見る。**
//   **規則そのものは `test/check/next.mjs` ⑨ がブラウザ抜きで見る。****ここは画面を見る。**
// **トップと深掘りを、同じ主張で見る**（2026-08-31。Owner 指示）。
//   **同じ場所で、2 つの画面が別の答えを見出しにしていた。**
for (const [name, ll] of [["豊洲", TOYOSU], ["春日部", KASUKABE], ["軽井沢", "ll=36.3418,138.6353"]])
for (const [screen, path] of [["トップ", `/?${ll}`], ["深掘り", `/deep.html?${ll}`]]) {
  CASES.push({
    name: `${screen}の${name}で、見出しが「昔なんだったか」に答えている`,
    path, origin: NEXT_BASE, viewport: SP,
    async check(page) {
      await waitAnswer(page); await openPage(page);   // 狭い幅の出典の名は、説明を上げた先に在る
      // **器ではなく、落ち着いたこと（出典ラベルの字）を待つ**（`CLAUDE.md` §9）。
      //   **ラベルは明治期が返ってきてはじめて入る**ので、両方の画面でこれが使える。
      await waitFor(page, () => {
        const e = document.getElementById("glossSrc");
        return e && !e.hidden && (e.textContent ?? "").trim().length > 0;
      }, "出典のラベル");
      const r = await page.evaluate(() => {
        const A = window.KonjakuAnswer;
        const t = (s) => (document.querySelector(s)?.textContent ?? "").trim();
        const meijiText = t("#meiji");
        const src = document.getElementById("glossSrc");
        // **器の名前が画面ごとに違う。**トップは `#sub`／`#name`、深掘りは `#glossSub`／`#term`。
        const secondLine = document.getElementById("sub") ? t("#sub") : t("#glossSub");
        const landClass = document.getElementById("name") ? t("#name") : t("#term");
        const note = document.getElementById("glossNote");
        return {
          A: !!A,
          creditLabel: src && !src.hidden && src.checkVisibility() ? t("#glossSrc") : null,
          SOURCE: A ? A.SOURCE : {},
          heading: t("#gloss"),
          secondLine, landClass,
          note: note && !note.hidden ? t("#glossNote") : "",
          NONE: A ? A.MEIJI_NONE : {},
        };
      });
      must(r.A, "KonjakuAnswer が画面に読み込まれていない（⚠ この検査が何も見ていない）");
      must(r.heading.length > 2, `見出しが出ていない: ${JSON.stringify(r.heading)}`);

      // **見出しは、どの資料の話かを名乗る**（2026-08-31。Owner 指示）。
      //   **名乗らないと、見出しと 2 行目が繰り返しに読まれた**（利用者役 5 名中 3 名）。
      must(r.creditLabel !== null && r.creditLabel.length > 0,
        `出典のラベルが画面に出ていない: ${JSON.stringify(r.creditLabel)}`);
      must(!r.heading.includes(r.creditLabel),
        `見出しが出典名を抱えている（⚠ ラベルと二重）: 「${r.creditLabel}」／「${r.heading}」`);

      // **明治期が答えたかどうかで、見るところが変わる。**
      //   **明治期が答えなかったときは、2026-09-06 から地形分類が見出しに来る**
      //     （Owner 判断。hidetzu/konjaku#495）。**無いことは、答えの下の断りへ移した。**
      if (/^ここは .+ でした$/.test(r.heading)) {
        // **明治期が答えを返した土地。**
        must(r.creditLabel === r.SOURCE.meiji,
          `明治期の答えなのに、ラベルが違う: ${r.creditLabel}`);
        must(r.secondLine.startsWith(r.SOURCE.landform),
          `成り立ちが 2 行目に降りていない: ${JSON.stringify(r.secondLine)}`);
      } else if (Object.values(r.NONE).includes(r.heading)) {
        // **明治期も地形分類も無い土地。****言えるのは、なぜ無いかだけ。**
        must(r.creditLabel === r.SOURCE.meiji,
          `無い理由を言うのに、ラベルが違う: ${r.creditLabel}`);
      } else {
        // **明治期は無いが、地形分類が読めている土地。**
        must(r.creditLabel === r.SOURCE.landform,
          `地形分類が見出しなのに、⚠ ラベルが違う: ${r.creditLabel}`);
        // **無いことを消していないこと**（掟 §1）。**断りが引き受ける。**
        must(r.note, "明治期が無いことを、⚠ どこにも書いていない（⚠ 限界が消えた）");
        must(r.note.includes(r.SOURCE.meiji),
          `断りが、⚠ 何の資料の話か名乗っていない: ${JSON.stringify(r.note)}`);
      }
      return `${r.creditLabel}｜「${r.heading}」／ 2 行目「${r.secondLine || "（無し）"}」`
        + `／ 断り「${r.note || "（無し）"}」／ 区分 ${r.landClass}`;
    },
  });
}

// 年代のボタンの上で「何のボタンか」を言う（2026-08-30。Owner が絵で決めた）。言わないと「いつ変わったか」と読まれた。
//   言うのは答えの見出し。同じことを 2 行で言わない。
for (const [name, ll, count] of [["豊洲", TOYOSU, 7], ["軽井沢", "ll=36.3418,138.6353", 1]]) CASES.push({
  name: `${name}で、年代のボタンの上に「空中写真」と選んだ年代が 1 度だけ出る（広い幅）`,
  path: `/?${ll}`, origin: NEXT_BASE, viewport: PC,
  async check(page) {
    await waitAnswer(page); await waitEras(page); await toPhoto(page);
    const chip = page.locator("#eras .era"), output = [];
    must(await chip.count() === count, `年代の数が違う: ${await chip.count()}`);
    for (const n of new Set([0, count - 1])) {
      await chip.nth(n).click();
      const r = await page.evaluate(() => ({
        rows: [...document.querySelectorAll("#card *")].filter((e) => e.checkVisibility() && /空中写真/.test(e.textContent)
          && ![...e.children].some((c) => /空中写真/.test(c.textContent))).map((e) => e.textContent.trim()),
        selected: document.querySelector('.era[aria-pressed="true"]').textContent.replace(/\s/g, ""),
        top: document.getElementById("gloss").getBoundingClientRect().bottom <= document.getElementById("eras").getBoundingClientRect().top }));
      must(r.rows.length === 1 && r.rows[0].replace("空中写真 ", "") === r.selected && r.top, `年代のボタンの上の字が違う: ${JSON.stringify(r)}`);
      output.push(r.rows[0]);
    }
    return output.join(" ／ ");
  },
});

// **災害の碑**（2026-08-31。Owner 判断）。
//   **自然災害伝承碑は全国に存在するが、散歩中の現在地点に対して提示できるほど
//     高密度ではなかった。****だからスマホの 1 画面目には載せず、深掘りで扱う。**
//   **実測（分母 15 地点。全国の話ではない）**: 半径 1000m で **0 / 15**。
//
// **相手先の答えに寄りかからない**（`CLAUDE.md` §9）。**配っている静的 JSON だけを読む。**
//   **3 地点は、3 つの状態を代表する**（近い ／ 遠い ／ 5km 以内に無い）。
for (const [name, ll, emerges] of [
  ["春日部", KASUKABE, true],                  // 1.1km
  ["軽井沢", "ll=36.3418,138.6353", true],     // 4.8km（5km にぎりぎり入る）
  ["関宿",   "ll=34.8556,136.3960", false],    // 24.7km（5km 以内に無い）
]) {
  CASES.push({
    name: `深掘りの${name}で、災害の碑を出す`,
    path: `/deep?${ll}`, origin: NEXT_BASE, viewport: PC,
    async check(page) {
      await waitFor(page, () => !document.getElementById("nearFrom").hidden, "災害の碑");
      const note = "碑があっても、この場所が被災したとは限りません。";
      const r = await page.evaluate(() => {
        const textOf = (id) => { const e = document.getElementById(id); return e.hidden ? "" : e.textContent.trim(); };
        return { outside: textOf("monLead"), inside: textOf("farNote"), credit: textOf("nearFrom"), folding: !document.getElementById("farFold").hidden,
          // 境目は「ここから」と言わない。碑だけを数える
          nearMonument: [...document.querySelectorAll("#nearItems .near__item")].filter((e) => /ここから/.test(e.textContent)).length,
          farMonuments: [...document.querySelectorAll("#farItems .near__item")].map((e) => [...e.querySelectorAll("p")].map((p) => p.textContent.trim())),
          heading: document.getElementById("farLead").textContent.trim(),
          horizontalOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth };
      });
      must(/自然災害伝承碑/.test(r.credit), `出典を名乗っていない: ${r.credit}`);
      must(r.horizontalOverflow === 0, `横にあふれている（${r.horizontalOverflow}px）`);
      must(r.nearMonument === 0, `地図に入る碑が ${r.nearMonument} 件ある（⚠ この検査の地点が狙いと違う）`);
      if (emerges) {
        must(r.folding && r.farMonuments.length > 0, "碑が在るはずなのに出ていない");
        must(r.heading === `少し遠い碑（${r.farMonuments.length} つ）`, `数が合わない: ${r.heading}`);
        // **碑があること ≠ その地点が被災したこと。**断りは、碑の在る所で言う（2026-12-30）
        must(r.inside === note && !r.outside, `断りの置き場所が違う: 外「${r.outside}」中「${r.inside}」`);
        // **距離を必ず言う**（4.8km を「この近く」と読ませない）
        must(r.farMonuments.every((x) => x.some((t) => /^ここから \d/.test(t))), `距離を言っていない: ${r.farMonuments[0]}`);
        // **碑の建立年を、災害の年と混ぜない**
        must(r.farMonuments.some((x) => x.some((t) => /^碑が建てられたのは \d{4} 年$/.test(t))), `碑の建立年を、そうと分かる形で言っていない: ${r.farMonuments[0]}`);
      } else {
        must(!r.folding && !r.farMonuments.length && !r.inside, "5km 以内に碑が無いはずなのに出ている");
        // **「無い」と言い切る**（ここは実際に読めて 0 件。取れなかったのではない）
        must(/以内に、この資料の碑はありません$/.test(r.outside), `碑が無いことを言えていない: ${r.outside}`);
      }
      return `${r.outside || r.heading} ／ ${r.credit}`;
    },
  });
}

// **トップに名乗りを足した**（2026-08-30。Owner が絵で決めた）。
//   **何のサイトかを、画面のどこにも書いていなかった**（9 幅で数えて 0 件）。
//   **利用者役**: 「地図の部品を貼り付けたページに見える」。
//   **β 版が同じ問題を実測で踏んで、同じ形で解いている。**
for (const [name, viewport] of [["スマホ", SP], ["PC", PC]]) {
  CASES.push({
    name: `${name}のトップに、この道具の名乗りが出る`,
    path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport,
    async check(page) {
      await waitAnswer(page);
      const r = await page.evaluate(() => {
        const b = document.querySelector(".brand");
        if (!b || !b.checkVisibility()) return { absent: true };
        const q = b.getBoundingClientRect();
        const bar = document.getElementById("bar").getBoundingClientRect();
        const mark = b.querySelector(".brand__mark");
        // **飾りの絵に、読み上げの字を付けない**（名乗りは字のほうが持つ）
        return {
          text: b.textContent.trim(),
          y: Math.round(q.y), heightMode: Math.round(q.height),
          width: Math.round(q.width), viewportWidth: innerWidth,
          searchY: Math.round(bar.y),
          mark: !!mark, markAlternative: mark?.getAttribute("alt"),
          markShown: !!mark && mark.checkVisibility() && mark.naturalWidth > 0,
          // **地図が透けないこと**（透けると、地図の上で字が読めない）。
          //   **書き方が 2 つある**: `rgba(r, g, b, a)` と `color(srgb r g b / a)`。
          //   **両方から透明度を取り出す。****無ければ 1（不透明）。**
          ground: getComputedStyle(b).backgroundColor,
          alpha: (() => {
            const t = getComputedStyle(b).backgroundColor;
            const m = /\/\s*([\d.]+)\s*\)/.exec(t) || /rgba\([^,]+,[^,]+,[^,]+,\s*([\d.]+)\)/.exec(t);
            return m ? Number(m[1]) : 1;
          })(),
        };
      });
      must(!r.absent, "トップに名乗りが無い");
      // **何のサイトかが分かる字**（道具の名前だけでは、何をするか分からない）
      must(/今昔/.test(r.text), `名乗りに道具の名前が無い: ${r.text}`);
      must(/昔/.test(r.text) && r.text.length >= 8,
        `名乗りが、何をする道具かを言っていない: ${r.text}`);
      // **いちばん上。****検索窓より上**（下に置くと、読む前に地図が始まる）
      must(r.y === 0, `名乗りが画面のいちばん上に無い（y=${r.y}）`);
      must(r.y < r.searchY, `名乗りが検索窓より下にある（名乗り ${r.y} ／ 検索 ${r.searchY}）`);
      must(r.width === r.viewportWidth, `名乗りが画面の幅いっぱいでない（${r.width} / ${r.viewportWidth}）`);
      // **不透明**（半透明だと、地図の絵の上で字が読めなくなる）。
      //   **字面で `rgba(` を探さない**（2026-08-30 に踏んだ）。
      //   **`color-mix` は `color(srgb … / 0.4)` の形で返る。****`rgba(` では引っかからない。**
      //   **透明度そのものを見る**（どの書き方でも、末尾の `/ 数` か 4 つ目の数に出る）。
      must(r.alpha === 1,
        `名乗りの地が透けている（透明度 ${r.alpha} ／ ${r.ground}）`);
      // **印は飾り**（`alt=""`）。**出ていること**（404 だと絵が出ない）
      must(r.mark, "名乗りに印が無い");
      must(r.markAlternative === "", `印に読み上げの字が付いている（alt=${JSON.stringify(r.markAlternative)}）`);
      must(r.markShown, "名乗りの印が出ていない（⚠ favicon.svg を配れていない）");
      return `「${r.text}」高さ ${r.heightMode}px ／ 検索窓 y=${r.searchY}`;
    },
  });
}

CASES.push({
  // **受け取る画面は 1 つ**（2026-08-30。Owner 判断。`docs/adr/0072` が「2 つ作らない」）。
  //   **前はトップ（`/?take=`）にも板があった。****消したことを、ここで押さえる。**
  //   **「板が無い」だけを見ない。****リンクで来た人が、ちゃんと受け取れることまで見る。**
  name: "トップは受け取らない（受け取る画面は /take だけ）",
  path: "/?take=1W1szNS42NTUzLDEzOS43OTY3LCLosYrmtLIiLCLml6fmsLTpg6giLDNdXQ",
  origin: NEXT_BASE, viewport: SP, setup: watchTime,
  async check(page) {
    await passTime(page, 3000);
    const r = await page.evaluate(() => ({
      sheet: !!document.getElementById("take"),
      receiptText: [...document.querySelectorAll("body *")]
        .filter((e) => e.checkVisibility() && /件の場所を受け取りました/.test(e.textContent)).length,
      cached: JSON.parse(localStorage.getItem("konjaku-next-saved-v1") ?? "[]").length,
    }));
    must(!r.sheet, "トップに受け取りの板が残っている（⚠ 受け取る画面は /take だけ）");
    must(r.receiptText === 0, "トップが受け取りの字を出している");
    // **勝手に足さない**（見せずに混ぜるのが、いちばん悪い）
    must(r.cached === 0, `トップが黙って足している（控え ${r.cached} 件）`);
    return "トップは受け取らない（板 0 ／ 字 0 ／ 控え 0）";
  },
});

// **柱の幅**（2026-08-30。Owner 判断で `#id` の列挙をやめ、共通クラスにした）。
//
// **同じ形を 2 回踏んでいる**（保存の板 2026-08-29 ／ 合言葉の板 2026-08-30）。
//   **どちらも `@media` の一覧に足し忘れ、その板だけ 1424px のまま残った。**
//   **落ちないので気づけない。****コメントで注意しても止まらなかった。**
//
// **「class が付いているか」を見ない。****付け忘れた新しい板を見逃す**（いまと同じ）。
//   **幅そのものを見る。****板が増えても勝手に捕まる。**
// **狭い幅（700px 未満）では全幅が正しい。****幅の数を見るのは広い幅だけ。**狭い幅は、帯の中身と端がそろうことを見る。
CASES.push({
  name: "狭い幅では、検索欄・出典の段・答えの字の端が、上の帯の中身とそろう",
  path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport: { width: 375, height: 667 },
  async check(page) {
    // 板は画面の幅いっぱい（下の帯とつながる）なので、中の字の左端で見る
    const { end, text } = await page.evaluate(() => ({ text: document.getElementById("gloss").getBoundingClientRect().left,
      end: [".brand__inner", "#bar", "#corner"].map((s) => { const e = document.querySelector(s), b = e.getBoundingClientRect(), c = getComputedStyle(e);
        return [b.left + parseFloat(c.paddingLeft), b.right - parseFloat(c.paddingRight)]; }) }));
    must(new Set(end.map(String)).size === 1 && text === end[0][0], `端がそろっていない（帯・検索欄・出典の段・答えの字）: ${end.map((x) => x.join("〜")).join(" ／ ")} ／ ${text}`);
    return end[0].join("〜");
  },
});
for (const [name, viewport] of [
  ["タブレット横", { width: 1024, height: 768 }],
  ["PC", PC],
  ["広い PC", { width: 1920, height: 1080 }],
]) {
  CASES.push({
    name: `${name}では、柱の幅がそろっている`,
    path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport,
    async check(page) {
      await waitAnswer(page);
      await waitEras(page);
      const r = await page.evaluate(() => {
        // **画面の上に重ねる面を、全部集める**（隠れているものも開いて測る）。
        //   **地図（`#map`）は柱ではない。****名乗りの帯も柱ではない**（画面いっぱいが意図）。
        // **帯は `id` ではなく `.brand` で外す**（2026-08-31）。
        //   **前は `id="brand"` で外していたが、その `id` はどこからも参照されておらず、
        //     消したとたんに帯が柱に数えられて落ちた。**
        //   **外す側を class で見るのは安全な向き**（付け忘れれば、帯が数えられて落ちる）。
        //   **数える側は class で絞らない**（下の注記のとおり、付け忘れた板を見逃す）。
        // **読み上げ用の名乗り（`.sr-only`）も柱ではない**（2026-09-01）。
        //   **`position:absolute` で 1px に畳んであるので、数えると幅がそろわない。**
        //   **目には出ないが、読み上げと OGP の名乗りのために持っている。**
        // 真ん中の印を押す口（.pin）は、狭い幅だけの透明な的。柱ではない。
        const exclude = (e) => e.id === "map" || e.matches(".brand, .sr-only, .pin");
        const polygon = [...document.getElementById("app").children]
          .filter((e) => !exclude(e) && getComputedStyle(e).position === "absolute");
        const out = [];
        for (const e of polygon) {
          const original = e.hidden;
          e.hidden = false;
          const q = e.getBoundingClientRect();
          out.push({ id: e.id || e.className, w: Math.round(q.width) });
          e.hidden = original;
        }
        return { sheet: out, screen: innerWidth };
      });
      // **下限は「集め方が効いていない」を捕まえるためのもの**（幅の主張ではない）。
      //   **2026-09-01 に 5 → 4 へ下げた。****保存の板（`#savedSheet`）と合言葉（`#code`）を
      //     `/saved` へ移したので、地図の画面の柱が 2 枚減った。**
      //   **落ちたときは、何が集まったかを字で出す**（数だけだと直しようがない）。
      must(r.sheet.length >= 4,
        `柱が少なすぎる（${r.sheet.length} 枚: ${r.sheet.map((x) => x.id).join(" ")}）。⚠ 集め方が効いていない可能性`);
      const width = [...new Set(r.sheet.map((x) => x.w))];
      must(width.length === 1,
        `柱の幅がそろっていない: ${r.sheet.map((x) => `${x.id}=${x.w}`).join(" ")}`);
      // **「そろっている」だけだと、全部が全幅でも通る**
      must(width[0] < r.screen * 0.7,
        `柱が画面（${r.screen}px）いっぱいに広がっている（${width[0]}px）`);
      return `${r.sheet.length} 枚とも ${width[0]}px（画面 ${r.screen}px）`;
    },
  });
}

// **`/deep` の戻る道**（2026-08-30。Owner が決めた）。
//
// **入口が 3 つあるのに、出口が 1 つしか無かった。**
//     地図 → /deep         地図へ戻るのが自然
//     保存の一覧 → /deep   一覧へ戻るのが自然
//     共有リンクで直接      どちらでもない。**「もどる」は嘘**
//
// **`history.length` では分からない**（実測 2026-08-30: 直接ひらいても 2）。
//   **`document.referrer` なら分かれる。**
CASES.push({
  name: "深掘り画面を直接ひらいたら、行き先を言う字にする",
  path: `/deep?${TOYOSU}`, origin: NEXT_BASE, viewport: PC,
  async check(page) {
    await whenShown(page, () => document.getElementById("back").getAttribute("href") !== "./");
    const r = await page.evaluate(() => {
      const a = document.getElementById("back");
      return { text: a.textContent.trim(), linkTarget: a.getAttribute("href"),
               referrer: document.referrer };
    });
    must(r.referrer === "", `直接ひらいたのに referrer がある: ${r.referrer}`);
    // **見ていない場所に「もどる」とは言えない**（`CLAUDE.md` §4）
    must(!/もどる|戻る|ひとつ前/.test(r.text), `直接ひらいたのに戻ると言っている: ${r.text}`);
    must(/地図で見る/.test(r.text), `行き先を言っていない: ${r.text}`);
    // **場所を渡す**（既定の場所へ飛ばさない）
    must(/ll=\d/.test(r.linkTarget ?? ""), `地図へ場所を渡していない: ${r.linkTarget}`);
    return `「${r.text}」→ ${r.linkTarget}`;
  },
});

// **初めて開いた人への案内**（2026-09-02。Owner 判断）。
//
// **実測（2026-09-02・375×667・本番）で、次の 2 つが出た**:
//     **最初の画面に押せるものが 14 個。****色で塗られていたのは 2 個だけ**
//       （現在地と、**出典**。**出典が主な操作と同じ強さで塗られていた**）
//     **板の 1 行目が、初回・共有リンク・地図を動かしたあとの 3 通りとも
//       「いまいる場所」と出ていた。****位置情報は 1 度も求めていない。**
//
// **静的検査（㉑）は字と構造しか見ない。****見えているか・触れるか・
//   出どころごとに変わるかは、ここでしか出ない。**
// **名乗りは、出どころごとに別の字になること。**
//   **字を書き写さない。****製品（`KonjakuAnswer.WHERE`）から借りる**
//     （書き写すと、言い直したときに製品ではなく検査が落ちる）。
//   **1 枚の中で、既定 → 地図を動かす → 現在地が取れない、の 3 つを通す。**
CASES.push({
  name: "板の名乗りが、いま出している場所の出どころを言う",
  path: "/", origin: NEXT_BASE, viewport: SP,
  async check(page) {
    const textOf = () => page.evaluate(() =>
      document.getElementById("kickText").textContent.trim());
    const answer = () => page.evaluate(() =>
      (document.getElementById("gloss").textContent ?? "").trim());
    const table = await page.evaluate(() => window.KonjakuAnswer?.WHERE ?? null);
    must(table && Object.keys(table).length === 7,
      "KonjakuAnswer.WHERE を読めていない（⚠ この検査が何も見ていない）");
    // **7 通りが別の字であること**（揃えて 1 つに潰さない）。
    must(new Set(Object.values(table)).size === 7,
      `名乗りの 7 通りに同じ字がある: ${Object.values(table).join(" / ")}`);

    // 1. **初めて開いたとき。****位置情報は 1 度も求めていない。**
    await waitAnswer(page);
    const defaults = await textOf();
    must(defaults === table.default, `初めて開いたときの名乗りが違う: 「${defaults}」`);
    must(defaults !== table.here, "初めて開いたのに、いる場所だと名乗っている");

    // 2. **地図を引いたあと。**
    //   **引く場所を決め打ちしない。****地図が受ける点を、その場で測って選ぶ。**
    //     **実際に踏んだ（2026-09-02）**: **(187,300) を決め打ちしたら、単体では緑・
    //       全件で赤になった。****豊洲は年代が 7 つあって板が高く、その点は板の上だった。**
    //       **控えが冷えていると板が低くなるので、単体では偶然地図に当たっていた。**
    //     **「引けなかった」を「名乗りが変わらない」と読み違えていた。**
    const dragPoints = await page.evaluate(() => {
      // **検索欄と、下から出る物のあいだ。****ここが、いちばん広い地図の帯域。**
      const field = document.getElementById("bar").getBoundingClientRect();
      const band = { top: Math.min(...["card", "say"].map((i) => document.getElementById(i))
          .filter((e) => e.checkVisibility()).map((e) => e.getBoundingClientRect().top)) };   // 地図の下の端
      const x = Math.round(innerWidth / 2);
      const y = Math.round((field.bottom + band.top) / 2);
      const t = document.elementFromPoint(x, y);
      return { x, y, accept: t ? (t.id || t.className || t.tagName) : "（何も無い）",
               map: !!(t && (t.id === "map" || t.closest?.("#map"))),
               fieldBottom: Math.round(field.bottom), aboveBand: Math.round(band.top) };
    });
    must(dragPoints.map,
      `地図を引ける点が無い（${dragPoints.x},${dragPoints.y} は ${dragPoints.accept} が受ける ／ `
      + `検索欄の下 ${dragPoints.fieldBottom} ／ 帯の上 ${dragPoints.aboveBand}）`);
    await page.mouse.move(dragPoints.x, dragPoints.y);
    await page.mouse.down();
    await page.mouse.move(dragPoints.x - 60, dragPoints.y - 40, { steps: 8 });
    await page.mouse.up();
    await page.waitForFunction(
      (w) => document.getElementById("kickText").textContent.trim() === w,
      table.map, { timeout: 30000 })
      .catch(async (e) => {
        const current = await page.evaluate(() => ({
          text: document.getElementById("kickText").textContent.trim(),
          answerTexts: document.getElementById("gloss").textContent.trim(),
        }));
        throw new Error(`地図を引いても名乗りが変わらない: 待った「${table.map}」`
          + ` ／ いま「${current.text}」／ 答え「${current.answerTexts}」／ ${e.message.slice(0, 60)}`);
      });
    const afterDrag = await textOf();
    const answerAfterDrag = await answer();
    must(answerAfterDrag.length > 2, "地図を引いたら答えが消えた");

    // 3. **現在地が取れないとき。****出ている答えは消さない。**
    //   **端末の位置情報そのものは呼ばない**（相手の答えに依存する検査にしない）。
    //   **「取れなかった」側だけを、こちらで作る。**
    await page.evaluate(() => {
      Object.defineProperty(navigator, "geolocation", {
        configurable: true,
        value: { getCurrentPosition: (_ok, ng) => ng({ code: 1, message: "denied" }) },
      });
    });
    await page.click("#here");
    // **断りは、名乗りとは別の行に出る**（名乗りの行には入らない。器が狭い）。
    await page.waitForFunction(
      () => {
        const n = document.getElementById("say");
        return !n.hidden && /現在地を取得できませんでした/.test(n.textContent);
      }, null, { timeout: 30000 })
      .catch(() => { throw new Error("現在地が取れなかったのに、断りが出ない") });
    const onFailure = await page.evaluate(() =>
      document.getElementById("say").textContent.trim());
    // **名乗りは、断りに置き換わらない**（どこを見ているかは残る）。
    must(await textOf() === table.map, `断りが、名乗りを消している: 「${await textOf()}」`);
    const answerOnFailure = await answer();
    // **答えは残っている**（Owner 判断。消すと画面が空になる）。
    must(answerOnFailure === answerAfterDrag,
      `現在地が取れなかったら、答えが変わった: 「${answerAfterDrag}」→「${answerOnFailure}」`);
    // **ただし、残っているものが何かを言い直している**（断りだけだと嘘になる）。
    const isContinuing = await page.evaluate((f) => window.KonjakuAnswer.WHERE_STILL[f], "map");
    must(onFailure.includes(isContinuing),
      `断りが、いま出ているものを言っていない: 「${onFailure}」（⚠ 「${isContinuing}」が要る）`);
    must(!onFailure.includes("東京・豊洲"),
      `渋谷を見ている人に「東京・豊洲」と言っている: 「${onFailure}」`);

    // 4. **現在地が取れたとき。****ここだけが、本当にいる場所。**
    //   **端末の位置情報は呼ばない**（相手の答えに依存する検査にしない）。
    //     **「取れた」側を、こちらで作る。**座標は春日部。
    await page.evaluate(() => {
      Object.defineProperty(navigator, "geolocation", {
        configurable: true,
        value: { getCurrentPosition: (ok) =>
          ok({ coords: { longitude: 139.7523, latitude: 35.9756 } }) },
      });
    });
    await page.click("#here");
    await page.waitForFunction(
      (w) => document.getElementById("kickText").textContent.trim() === w,
      table.here, { timeout: 30000 })
      .catch((e) => { throw new Error(
        `現在地が取れたのに、いる場所だと名乗らない: ${e.message.slice(0, 120)}`); });

    // 5. **検索で選んだとき。****住所検索の答えは、こちらで作る**
    //   （外の相手がいま何を返すかを、この検査は主張しない。`CLAUDE.md` §9）。
    //   **通るのは製品の道**（送信 → 並べ替え → 候補を押す）。**中の変数は触らない。**
    await page.route("**/address-search/AddressSearch**", (route) => route.fulfill({
      status: 200, contentType: "application/json",
      body: JSON.stringify([{
        geometry: { type: "Point", coordinates: [139.7016, 35.6580] },
        properties: { title: "東京都渋谷区渋谷", dataSource: "1", addressCode: "13113" },
      }]),
    }));
    await page.fill("#q", "渋谷");
    await page.press("#q", "Enter");
    await page.waitForFunction(
      () => document.querySelectorAll("#hits button").length > 0,
      null, { timeout: 30000 })
      .catch(() => { throw new Error("検索の候補が出ない") });
    await page.click("#hits button");
    await page.waitForFunction(
      (w) => document.getElementById("kickText").textContent.trim() === w,
      table.search, { timeout: 30000 })
      .catch((e) => { throw new Error(
        `検索で選んだのに、そう名乗らない: ${e.message.slice(0, 120)}`); });

    return `既定「${defaults}」→ 引いたあと「${afterDrag}」→ 取れないとき「${onFailure}」`
         + ` → 取れたとき「${table.here}」→ 検索「${table.search}」`
         + `（引いた点 ${dragPoints.x},${dragPoints.y}）`;
  },
});

// **詳細版が無い土地でも、地図が答えと同じことを言う**（hidetzu/konjaku#494。Owner 判断）。
//
// **実測（2026-09-06・本番 `87a35cc`）**: **軽井沢は詳細版（z16）が 404 で、広域版（z13）に面が在る。**
//   **判定は広域版へ落ちて区分を答えるのに、地図は 0 画素だった。**
// **利用者役 3 名のうち 1 名が、文章のほうを疑った**（実在の利用者ではない）:
//   「地図に無いのに、どこから低地だと言っているんだろう」。
//
// **豊洲（詳細版が在る土地）は、変わっていないことも見る。****落ちる先を足しただけ。**
for (const [name, ll, detailed] of [
  ["詳細版が無い土地（軽井沢）", "ll=36.3428,138.6350", false],
  ["詳細版が在る土地（豊洲）", TOYOSU, true],
]) {
  CASES.push({
    name: `${name}で、⚠ 地図が答えと同じことを言う`,
    path: `/?${ll}`, origin: NEXT_BASE, viewport: SP,
    async check(page) {
      await waitAnswer(page);
      must(await page.locator("#legend li").count() === 0, "開いた直後から凡例が出ている（まだ塗っていない）");
      await toFormation(page);
      // **器ではなく、塗りが落ち着くのを待つ**（`CLAUDE.md` §9）
      await page.waitForFunction(() => {
        const c = document.querySelector('[data-layer="paint"]');
        if (!c) return false;
        const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
        let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 8) n++;
        const before = globalThis.__fills ?? -1; globalThis.__fills = n;
        return n === before && n > 0;
      }, null, { timeout: 30000, polling: 1200 })
        .catch(() => { throw new Error("地図が 1 画素も塗られないまま 30 秒たった"); });
      const r = await page.evaluate(() => {
        const c = document.querySelector('[data-layer="paint"]');
        const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
        let fill = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 8) fill++;
        const li = [...document.querySelectorAll("#legend li")];
        return { fill, legend: li.map((e) => e.textContent.trim()),
                 isInView: li.length > 0 && li[0].checkVisibility(),
                 level: new Set(li.map((e) => Math.round(e.getBoundingClientRect().top))).size,
                 heading: document.getElementById("gloss").textContent.trim(),
                 secondLine: document.getElementById("sub").textContent.trim() };
      });
      must(r.fill > 0, "地図が 1 画素も塗られていない（⚠ 答えは区分を言っているのに）");
      // **凡例は初期画面に出る**（色の意味が無いと、3/3 が緑を「森」と読んだ）
      must(r.isInView, "凡例が初期画面に出ていない（⚠ 色の意味が分からない）");
      // **足元の区分が、必ず 1 つ目**（自分の立っているところが分からなくなる）
      must(/^[^、]+（ここ）/.test(r.legend[0]), `凡例の 1 つ目が足元ではない: ${r.legend[0]}`);
      // **答えに出ている区分が、凡例にも在る**（文章と地図が同じことを言う）。
      //   **どちらの行に出るかは土地による**（2026-09-06。hidetzu/konjaku#495）:
      //     明治期が答えた土地   → 2 行目（見出しは明治期の答え）
      //     明治期が無い土地     → 見出し（2 行目は空）
      const underfoot = r.legend[0].split("（ここ）")[0];
      must(`${r.heading}${r.secondLine}`.includes(underfoot),
        `答えと凡例が違う区分を言っている: 凡例「${underfoot}」`
        + `／ 見出し「${r.heading}」／ 2 行目「${r.secondLine}」`);
      return `塗り ${r.fill} 画素・凡例 ${r.level} 段 ${JSON.stringify(r.legend)}`;
    },
  });
}

// 色の意味は、色ごとに 1 行。同じ色の区分を別々の行に出すと、地図で見分けられるように読める。
//   くわしい説明を上げたら隠し、下ろしたら戻す。
for (const [width, height, spot, ll] of [[320, 640, "軽井沢", "ll=36.3428,138.6350"], [390, 664, "軽井沢", "ll=36.3428,138.6350"], [390, 664, "豊洲", TOYOSU]]) CASES.push({
  name: `色の意味は、色ごとに 1 行で、「ここ」が先・四角が 1 行目に在り、答えと印に掛からない（${spot}・${width}px）`,
  path: `/?${ll}`, origin: NEXT_BASE, viewport: { width: width, height: height },
  async check(page) {
    await waitAnswer(page); await toFormation(page);
    await waitFor(page, () => document.querySelectorAll("#legend li i").length > 0, "色の意味");
    const r = await page.evaluate(() => {
      const offenders = [], boxOf = (s) => document.querySelector(s).getBoundingClientRect(), L = boxOf("#legend"), sheet = boxOf("#card"), mark = boxOf(".me"), credit = boxOf(".attrib__btn");
      const overlapCount = (a, b) => a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1;
      const li = [...document.querySelectorAll("#legend li")].filter((e) => e.querySelector("i"));
      const colors = li.map((e) => getComputedStyle(e.querySelector("i")).backgroundColor);
      if (new Set(colors).size !== colors.length) offenders.push(`同じ色が 2 行に分かれている（${colors.join()}）`);
      if (!/^[^、]+（ここ）/.test(li[0].textContent.trim())) offenders.push("「ここ」が先頭でない");
      for (const e of li) {
        const i = e.querySelector("i").getBoundingClientRect(), q = document.createRange(); q.selectNodeContents(e.querySelector("span"));
        const one = q.getClientRects()[0], inside = i.top + i.height / 2;
        if (inside < one.top || inside > one.bottom) offenders.push("色の四角が、名前の 1 行目に無い");
      }
      if (overlapCount(L, mark) || overlapCount(L, sheet) || overlapCount(L, credit)) offenders.push("印・答え・出典のどれかに重なる");
      if (L.left < 0 || document.documentElement.scrollWidth > innerWidth) offenders.push("横にはみ出す");
      return { offenders, text: li.map((e) => e.textContent.trim()) };
    });
    must(!r.offenders.length, r.offenders.join("・"));
    await openPage(page);
    must(!await page.locator("#legend").isVisible(), "くわしい説明を上げても、色の意味が残っている");
    await page.locator("#tall").click();
    must(await page.locator("#legend").isVisible(), "説明を下ろしても、色の意味が戻らない（色だけが残る）");
    const button = page.locator("#legend button");
    if (await button.count()) {
      await button.click();
      const whole = await page.evaluate(() => {
        const e = document.getElementById("sheet");
        const colors = [...e.querySelectorAll("li i")].map((i) => getComputedStyle(i).backgroundColor), b = e.getBoundingClientRect();
        return { rows: colors.length, type: new Set(colors).size, linkTarget: e.querySelector("li")?.textContent.trim() ?? "",
          before: [b.bottom - 6, b.top + 20].every((y) => e.contains(document.elementFromPoint(b.left + b.width / 2, y))) };
      });
      must(whole.rows > 0 && whole.rows === whole.type, `ぜんぶの一覧で、同じ色が分かれている（${whole.rows} 行・${whole.type} 色）`);
      must(/^[^、]+（ここ）/.test(whole.linkTarget), `ぜんぶの一覧で「ここ」が先頭でない: ${whole.linkTarget}`);
      must(whole.before, "ぜんぶの一覧が、ほかの物の下に隠れている");
    }
    return r.text.join(" ／ ");
  },
});
const createFinger = async (page) => {
  const s = await page.context().newCDPSession(page);
  const send = (type, point) => s.send("Input.dispatchTouchEvent",
    { type, touchPoints: point.map(([x, y, id], i) => ({ x, y, id: id ?? i })) });   // touchEnd に渡した点は、離す指
  const lookUp = async ([x0, y0], [x1, y1], finished = "touchEnd") => {
    await send("touchStart", [[x0, y0]]);
    for (let i = 1; i <= 20; i++) {
      await send("touchMove", [[x0 + (x1 - x0) * i / 20, y0 + (y1 - y0) * i / 20]]);
      await page.waitForTimeout(16);
    }
    await send(finished, []);
  };
  const tap = async (x, y) => { await send("touchStart", [[x, y]]); await send("touchEnd", []); };
  return { send, lookUp, tap };
};

for (const [name, finished] of [["離す", "touchEnd"], ["途中で取り上げられる", "touchCancel"]]) CASES.push({
  name: `地図を指で引くと最後まで付いてきて、⚠ 答えも同じ場所になる（${name}）`,
  path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport: SP, hasTouch: true,
  async check(page) {
    await waitAnswer(page);
    const finger = await createFinger(page);
    for (const [direction, from, until, dx, dy] of [
      ["横", [290, 200], [90, 200], 200, 0], ["縦", [180, 130], [180, 250], 0, -120]]) {
      const before = await belowMark(page);
      await finger.lookUp(from, until, finished);
      const after = await belowMark(page);
      must(Math.abs(after.px - before.px - dx) < 2 && Math.abs(after.py - before.py - dy) < 2,
        `${direction}に引いたのに、付いてきたのは ${(after.px - before.px).toFixed(0)}, ${(after.py - before.py).toFixed(0)}px`
        + `（${dx}, ${dy}px のはず）`);
      await answerCatchesUp(page);
    }
    return "横 200px・縦 120px とも、地図と答えが同じ場所";
  },
});

CASES.push({
  // **`touch-action` に頼らず、取り上げられたときの道だけを見る。**
  //   上の検査は、付いてくるかどうかも見ているので、どちらが効いたかを分けられない。
  name: "引いている途中で操作を取り上げられても、⚠ 答えが前の場所のまま残らない",
  path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport: SP, hasTouch: true,
  async check(page) {
    await waitAnswer(page);
    await page.addStyleTag({ content: "#map{touch-action:auto !important}" });
    const before = await belowMark(page);
    const takeover = page.evaluate(() => new Promise((ok) => {
      document.getElementById("map").addEventListener("pointercancel", () => ok(true), { once: true });
      setTimeout(() => ok(false), 5000);
    }));
    await (await createFinger(page)).lookUp([290, 200], [90, 200]);
    must(await takeover, "ブラウザが取り上げなかった（⚠ この検査が何も見ていない）");
    const after = await answerCatchesUp(page);
    must(Math.abs(after.px - before.px) > 5, "地図が 1 度も動いていない（⚠ この検査が何も見ていない）");
    return `${(after.px - before.px).toFixed(0)}px 動いた所で取り上げられ、答えもそこになった`;
  },
});

CASES.push({
  name: "地図を叩くと、⚠ 叩いた所が選ばれる（⚠ 印・メニュー・検索欄では動かない）",
  path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport: SP, hasTouch: true, setup: withMotion,   // すべる途中で板の高さが変わっても、叩いた所に着くこと
  async check(page) {
    await waitAnswer(page);
    await waitEras(page);
    const finger = await createFinger(page);
    const middle = (sel) => page.evaluate((s) => {
      const r = document.querySelector(s).getBoundingClientRect();
      return [r.left + r.width / 2 + 4, r.top + r.height / 2 + 3];
    }, sel);
    const begin = await belowMark(page);
    const doesNotMove = async (caseName) => {
      await page.waitForTimeout(500);
      const now = await belowMark(page);
      must(Math.abs(now.px - begin.px) < 1 && Math.abs(now.py - begin.py) < 1,
        `${caseName}のに、地点が ${(now.px - begin.px).toFixed(0)}, ${(now.py - begin.py).toFixed(0)}px 動いた`);
    };
    // 境目の印は、くわしい説明を上げているあいだだけ出る（言葉と一緒に出す）
    await openPage(page);
    await waitFor(page, () => document.querySelector(".edge-mark .near-dot")?.checkVisibility(), "境目の印");
    await finger.tap(...await middle(".edge-mark .near-dot")); await doesNotMove("印（.edge-mark）を叩いた");
    await page.locator("#tall").click();
    for (const sel of [".me", ".me-label"]) {
      await finger.tap(...await middle(sel)); await doesNotMove(`印（${sel}）を叩いた`);
    }
    await finger.tap(...await middle(".menu__btn"));
    must(await page.evaluate(() => document.querySelector(".menu").open), "メニューが開いていない");
    await finger.tap(60, 250); await doesNotMove("メニューを閉じるために叩いた");
    must(!await page.evaluate(() => document.querySelector(".menu").open), "地図を叩いてもメニューが閉じない");
    await finger.tap(...await middle("#q"));
    must(await page.evaluate(() => document.activeElement.id === "q"), "検索欄に入れていない");
    await finger.tap(60, 250); await doesNotMove("文字盤を閉じるために叩いた");
    must(await page.evaluate(() => document.activeElement.id !== "q"), "地図を叩いても検索欄から出ない");

    // **ここから、叩いた所へ動くこと。**指は数 px ぶれるので、ぶれも入れる
    const mark = await page.evaluate(() => {
      const r = document.querySelector("#map .me").getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    });
    await finger.send("touchStart", [[100, 150]]);
    await finger.send("touchMove", [[103, 152]]);
    await finger.send("touchEnd", []);
    await page.waitForTimeout(100);
    const after = await belowMark(page);
    const mismatches = [after.px - begin.px - (100 - mark.x), after.py - begin.py - (150 - mark.y)];
    must(mismatches.every((v) => Math.abs(v) <= 3.5), `叩いた所から ${mismatches.map((v) => v.toFixed(0))}px ずれた所が選ばれた`);
    await answerCatchesUp(page);
    return `印 3 つ・メニュー・検索欄では動かず、(100, 150) を叩くとそこが選ばれた`;
  },
});

CASES.push({
  // **`touch-action:none` にすると落ちる。**画面を大きくする操作を奪わない。
  name: "地図を 2 本の指でつまむと画面が大きくなり、⚠ 地点は動かない（⚠ くわしい説明の中も送れる）",
  path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport: { width: 320, height: 480 }, hasTouch: true,
  async check(page) {
    await waitAnswer(page); await waitEras(page);
    await toFormation(page); await openPage(page);   // 「地図」の説明は短く、送るものが無い
    const finger = await createFinger(page);
    const r = await page.evaluate(() => {
      const c = document.getElementById("card"), b = c.getBoundingClientRect();
      return { x: b.left + 20, y: b.bottom - 20, leftovers: c.scrollHeight - c.clientHeight };
    });
    must(r.leftovers > 20, `カードの中に送るものが無い（余り ${r.leftovers}px。⚠ この検査が何も見ていない）`);
    await finger.lookUp([r.x, r.y], [r.x, r.y - 100]);
    await page.waitForTimeout(500);
    const sendStep = await page.evaluate(() => document.getElementById("card").scrollTop);
    must(sendStep > 10, `カードの中が送れない（${sendStep}px）`);

    const before = await belowMark(page), answerTexts = await answerPlace(page);
    // 2 本の指は、初めから 140px 離す。ブラウザは、指が約 125px 離れるまで、つまんだと数えない。
    //   30px から 150px へ開いていたときは、数えられるのが終わりの 2 回だけで、それが 1 回にまとまると、ちょうど 1.2 倍で落ちた。
    const pinch = (i) => [[90 - i * 6, 90], [230 + i * 6, 90]];
    must(await page.evaluate((point) => point.every(([x, y]) => document.elementFromPoint(x, y)?.closest("#map")), pinch(0)),
      "指を置く所が、地図の上でない（この検査が何も見ていない）");
    await finger.send("touchStart", [pinch(0)[0]]);
    await finger.send("touchStart", pinch(0));
    for (let i = 1; i <= 12; i++) {
      await finger.send("touchMove", pinch(i));
      await page.waitForTimeout(16);
    }
    await finger.send("touchEnd", []);
    await page.waitForTimeout(600);
    const fontScale = await page.evaluate(() => visualViewport.scale);
    must(fontScale > 1.2, `つまんでも画面が大きくならない（${fontScale} 倍）`);
    const after = await belowMark(page), answerAfter = await answerPlace(page);
    must(Math.abs(after.px - before.px) < 1 && Math.abs(after.py - before.py) < 1 && isSamePlace(answerTexts, answerAfter),
      `つまんだだけで地点が ${(after.px - before.px).toFixed(0)}, ${(after.py - before.py).toFixed(0)}px 動いた`);
    return `${fontScale.toFixed(1)} 倍・地点はそのまま・カードは ${sendStep.toFixed(0)}px 送れた`;
  },
});

CASES.push({
  // 前は、2 本目が地図の部品に乗ると、地図が 2 本目に気づかず、1 本目に引かれて（離すと、叩いたことになって）場所が動いた。
  name: "2 本の指のどちらかが、地図に重なる部品に乗っても、地点は動かない（1 本で押すのは効く）",
  path: "/?ll=35.672062,139.799647", origin: NEXT_BASE, viewport: { width: 390, height: 664 }, hasTouch: true,
  async check(page) {
    await waitAnswer(page); await waitEras(page);   // 板が伸びきってから、指を置く所を決める
    const finger = await createFinger(page), moved = [], seen = [];
    const magnification = await page.context().newCDPSession(page);
    const beforePress = await belowMark(page);
    for (const [sel, tookEffect] of [["#q", () => document.activeElement?.id === "q"], [".menu__btn", () => !!document.querySelector(".menu[open]")],
      ['#modes [data-mode="land"]', () => document.getElementById("app").dataset.mode === "land"]]) {
      const b = await page.locator(sel).first().boundingBox();
      await finger.tap(b.x + b.width / 2, b.y + b.height / 2);
      await waitFor(page, tookEffect, `${sel} を 1 本の指で押す`);
      await page.evaluate(() => { document.activeElement?.blur(); document.querySelector(".menu").open = false; });
    }
    const afterPress = await belowMark(page);
    must(Math.hypot(afterPress.px - beforePress.px, afterPress.py - beforePress.py) < 1, "部品を 1 本の指で押しただけで、地点が動いた");

    // 離したあと、遅れて動くことがある。1 回ごとに待つ代わりに、次の回の始まりで、前の回から動いていないのを見る
    let last = null;
    const checkLateMove = (now) => { if (last && Math.hypot(now.px - last.px, now.py - last.py) >= 1) moved.push(`${last.wording}のあと、遅れて`); };
    for (const [name, sel] of [["地図", "#map"], ["右上の部品", "#corner .attrib"], ["答えの板", "#card"], ["下の帯", '#modes [data-mode="land"]'], ["検索欄", "#q"], ["散歩道の番号", ".near-mark"]]) {
      if (sel === ".near-mark") {
        await page.waitForTimeout(150); checkLateMove(await belowMark(page)); last = null;
        await page.goto(`${NEXT_BASE}/?ll=35.672062,139.799647`); await waitAnswer(page); await waitEras(page);
        await page.locator('#modes [data-mode="near"]').click();
        await waitFor(page, () => [...document.querySelectorAll(".near-mark")].some((e) => e.checkVisibility()), "散歩道の番号");
      }
      for (const [linkTarget, pinch, release] of [["地図", true, 0], ["地図", true, 1], ["部品", true, 0], ["部品", true, 1], ["地図", false, 0], ["地図", false, 1]]) {
        const wording = `${name}（${linkTarget}が先、${pinch ? "つまむ" : "触れるだけ"}、${release + 1} 本目から離す）`;
        const mapFinger = linkTarget === "地図" ? 0 : 1, rest = 1 - release;
        const initially = await answerCatchesUp(page), answerTexts = await answerPlace(page);
        checkLateMove(initially);
        // 部品のいちばん上に出ている 1 点と、そこから離れる向きへ引ける地図の 1 点。板の高さが変わるので、毎回決める
        const point = await page.evaluate((sel) => {
          // まわりも地図の所だけ。ブラウザは、指の当たりを近くのボタンへ寄せる
          const gap = (x, y) => [-30, 0, 30].every((dx) => [-30, 0, 30].every((dy) => {
            const t = document.elementFromPoint(x + dx, y + dy); return t?.closest("#map") && !t.closest("button");
          }));
          for (const e of document.querySelectorAll(sel)) {
            const r = e.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height * (sel === "#map" ? 0.2 : 0.5);
            if (!e.checkVisibility() || !document.elementFromPoint(x, y)?.closest(sel)) continue;
            let isNear = null;
            for (let my = 40; my < innerHeight; my += 10) for (let mx = 40; mx < innerWidth; mx += 10) {
              const interval = Math.hypot(mx - x, my - y), vx = (mx - x) / interval, vy = (my - y) / interval;
              const lookUp = Math.max(100, interval / 2), targetX = mx + vx * lookUp, targetY = my + vy * lookUp;   // 離れているほど、長く引かないと広がらない
              if (interval > 140 && !(isNear?.interval <= interval) && gap(mx, my) && targetX > 5 && targetX < innerWidth - 5 && targetY > 5 && targetY < innerHeight - 5) isNear = { interval, map: [mx, my], components: [x, y], direction: [vx * lookUp / 10, vy * lookUp / 10] };
            }
            if (isNear) return isNear;
          }
          return null;
        }, sel);
        must(point, `${name}: 指を置く所が見つからない（この検査が何も見ていない）`);
        const put = (i) => [0, 1].map((k) => (k === mapFinger ? point.map.map((v, axis) => v + point.direction[axis] * i) : point.components));
        await page.evaluate(() => { window.nearestFeature = []; addEventListener("pointerdown", (e) => nearestFeature.push(e.target), { capture: true, signal: (window.quit = new AbortController()).signal }); });
        await finger.send("touchStart", [put(0)[0]]); await finger.send("touchStart", put(0));
        must(await page.evaluate(([sel, ground]) => { quit.abort(); return nearestFeature.length === 2 && nearestFeature[1 - ground].closest(sel) && nearestFeature[ground].closest("#map") && !nearestFeature[ground].closest("button"); }, [sel, mapFinger]),
          `${wording}: 指が、地図と部品に 1 本ずつ乗っていない（この検査が何も見ていない）`);
        if (pinch) for (const i of [2, 4, 6, 8, 10]) await finger.send("touchMove", put(i));   // 画面が受け終わるまで返らない。5 回なら約 1.7 倍、4 回だと約 1.4 倍で、下限に近い
        const lastPoints = put(pinch ? 10 : 0);
        await finger.send("touchEnd", [[...lastPoints[release], release]]);
        // つまんだあと、残った 1 本で続けて引く
        if (pinch) for (const i of [2, 4, 6]) await finger.send("touchMove", [[lastPoints[rest][0] + (lastPoints[rest][0] > 195 ? -i : i) * 10, lastPoints[rest][1], rest]]);
        await finger.send("touchEnd", []); await page.evaluate(() => new Promise((f) => requestAnimationFrame(() => requestAnimationFrame(f))));
        const fontScale = await page.evaluate(() => visualViewport.scale);
        if (pinch) must(fontScale > 1.2, `${wording}: つまんでも画面が大きくならない（${fontScale} 倍）`);
        const after = await belowMark(page), answerAfter = await answerPlace(page), offset = Math.hypot(after.px - initially.px, after.py - initially.py);
        if (offset >= 1 || !isSamePlace(answerTexts, answerAfter)) moved.push(`${wording}で ${offset.toFixed(0)}px`);
        seen.push(fontScale.toFixed(1)); last = { ...after, wording };
        // 広がったままだと、次に指を置く所がずれる
        await magnification.send("Emulation.setPageScaleFactor", { pageScaleFactor: 1 });
        await waitFor(page, () => visualViewport.scale === 1, "倍率が戻る");
      }
    }
    await page.waitForTimeout(150); checkLateMove(await belowMark(page));
    must(!moved.length, `2 本の指で触れただけで、地点が動いた: ${moved.join(" ／ ")}`);
    return `${seen.length} 通り、倍率 ${seen.join(" ")}`;
  },
});

CASES.push({
  // **見るのは「選択が無い」こと。**青くなっていたのは、地図の上の物が字として選ばれていたから。
  name: "マウスで地図を引いても、⚠ 地図が青くならない", path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport: PC,
  async check(page) {
    await waitAnswer(page);
    const before = await belowMark(page);
    await page.mouse.move(900, 300); await page.mouse.down();
    await page.mouse.move(700, 240, { steps: 15 });
    const selectedRow = await page.evaluate(() => getSelection().type);
    await page.mouse.up();
    const after = await belowMark(page);
    must(Math.abs(after.px - before.px - 200) < 2, "地図が付いてきていない（⚠ この検査が何も見ていない）");
    must(selectedRow !== "Range", "地図の上の物が選ばれている（⚠ 地図が青くなる）");
    // **右のボタンは、場所を選ぶ操作ではない**
    await page.mouse.click(700, 300, { button: "right" });
    const right = await belowMark(page);
    must(Math.abs(right.px - after.px) < 1 && Math.abs(right.py - after.py) < 1, "右のボタンで地点が動いた");
    return `引いている間の選択は ${selectedRow}`;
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

// 世界の端（経度 180 度）の外まで引いても、答えの点が無くならない。真ん中の点は、端の点になる。
CASES.push({
  name: "地図を世界の端の外まで引くと、共有と「くわしく」のリンクも、保存した場所も、経度 180 になる",
  path: "/?ll=35,179.999", origin: NEXT_BASE, viewport: SP,
  setup: async (page) => {
    await page.addInitScript(() => Object.defineProperty(navigator, "share", { configurable: true, value: async (data) => { globalThis.shared = data; } }));
    // 端に、区分の在る面を敷く。区分が読めないと、共有のボタンは出ない
    await page.route(/experimental_landformclassification/, (r) => r.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" },
      body: JSON.stringify({ type: "FeatureCollection", features: [{ type: "Feature", properties: { code: "10701" },
        geometry: { type: "Polygon", coordinates: [[[179, 34], [181, 34], [181, 36], [179, 36], [179, 34]]] } }] }) }));
  },
  async check(page) {
    await waitAnswer(page);
    await page.mouse.move(330, 200); await page.mouse.down();
    await page.mouse.move(40, 200, { steps: 6 }); await page.mouse.up();
    const center = await belowMark(page);
    must(center.lon > 180.001, `世界の端の外まで引けていない（この検査が何も見ていない）: ${center.lon}`);
    const isEdge = (url) => { const [lat, lon] = (new URL(url, NEXT_BASE).searchParams.get("ll") ?? "").split(",").map(Number); return lon === 180 && Math.abs(lat - 35) < 0.001; };
    await whenShown(page, () => /,180\./.test(document.getElementById("deepLink").getAttribute("href")));
    const deep = await page.evaluate(() => { const a = document.getElementById("deepLink"); return { hidden: a.hidden, href: a.getAttribute("href") }; });
    must(!deep.hidden && isEdge(deep.href), `「くわしく」のリンクが、端の点でない: ${JSON.stringify(deep)}`);
    await waitFor(page, () => !document.getElementById("share").hidden, "この場所を共有");
    await waitAnswer(page); await openPage(page);
    await page.locator("#share").click();
    await waitFor(page, () => globalThis.shared, "共有シートへ渡すもの");
    const { url } = await page.evaluate(() => globalThis.shared);
    must(isEdge(url), `共有のリンクが、端の点でない: ${url}`);
    await page.locator("#save").click(); await waitForWrite(page);
    const list = await page.evaluate(() => KonjakuSaved.load(localStorage).list);
    must(list.length === 1 && list[0].lon === 180 && Math.abs(list[0].lat - 35) < 0.001, `保存した場所が、端の点でない: ${JSON.stringify(list)}`);
    return `引いた先 ${center.lon.toFixed(4)} → ${new URL(url).search}・保存 ${list[0].lon}`;
  },
});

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
    must(page.ground.held > 0, "区分の返事を待たせていない（この検査が何も見ていない）");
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

{
  let openGate = null;
  const sent = [];
  CASES.push({
    // 答えを待つあいだに地図を引くと、次を調べ始めるまでの 0.35 秒に、前の場所の答えが届くことがある。
    //   数えるのは、そのときの出どころ（地図）。頼んだときの出どころ（リンク）ではない。
    name: "答えを待つあいだに地図を引くと、前の場所の答えが届いても、計測の入口は「地図」になる",
    path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport: SP,
    setup: async (page) => {
      sent.length = 0;
      page.on("request", (r) => { if (new URL(r.url()).pathname === "/api/events") sent.push(JSON.parse(r.postData())); });
      // 引いてから次を調べ始めるまでを延ばす。0.35 秒のままだと、遅い所では間に合わない
      await page.addInitScript(() => { const real = setTimeout; globalThis.setTimeout = (fn, ms, ...rest) => real(fn, ms === 350 ? 4000 : ms, ...rest); });
      const gate = new Promise((ok) => { openGate = ok; });
      await page.route(/experimental_landformclassification/, async (r) => { await gate; await r.fallback(); });
    },
    async check(page) {
      const entries = () => sent.filter((b) => b.event_type === "map_opened").map((b) => b.entry_point);
      try {
        await waitFor(page, () => document.getElementById("gloss").textContent === KonjakuAnswer.MAP.loading, "調べている途中");
        await page.mouse.move(330, 200); await page.mouse.down();
        await page.mouse.move(40, 200, { steps: 6 }); await page.mouse.up();
        must(entries().length === 0, "引く前に、答えが届いている（この検査が何も見ていない）");
      } finally { openGate(); }
      await untilCount(page, () => entries().length, 1);
      const first = await answerPlace(page), here = await belowMark(page);
      must(isSamePlace(first, { lat: 35.6553, lon: 139.7967 }) && !isSamePlace(here, first) && entries().length === 1,
        `前の場所の答えが、引いたあとに届いていない（この検査が何も見ていない）: ${JSON.stringify([first, here, entries()])}`);
      must(entries()[0] === "map", `頼んだときの出どころを送った: ${entries().join()}`);
      await untilCount(page, () => entries().length, 2);
      must(entries().join() === "map,map", `引いた先の答えの入口が違う: ${entries().join()}`);
      return `入口は ${entries().join(" → ")}`;
    },
  });
}

CASES.push({
  name: "覚えた場所が壊れている・置けないときは、⚠ 覚えていないのと同じに動く",
  path: "/", origin: NEXT_BASE, viewport: SP,
  async check(page) {
    await waitAnswer(page);
    must(await page.evaluate((k) => sessionStorage.getItem(k), remembered) === null, "何も選んでいないのに覚えている");
    for (const text of ["{", "null", "[]", '{"lat":35.7,"lon":999,"from":"map","ll":""}',
      '{"lat":35.7,"lon":139.7,"from":"toString","ll":""}', '{"lat":35.7,"lon":139.7,"from":"kept","ll":""}', '{"lat":null,"lon":null,"from":"map","ll":""}']) {
      await page.evaluate(([k, v]) => sessionStorage.setItem(k, v), [remembered, text]);
      await reopen(page, () => page.reload());
      must(await sourceLabel(page) === "default", `壊れた控え ${text} で、既定の場所が出ない: ${await sourceLabel(page)}`);
    }
    await page.addInitScript(() => Object.defineProperty(window, "sessionStorage",
      { get() { throw new DOMException("使えない", "SecurityError"); } }));
    await reopen(page, () => page.reload());
    await chooseOnMap(page);
    must(await sourceLabel(page) === "map", "置けないと、地図を動かせない");
    return "壊れた 7 通りは既定の場所・置けなくても地図は動く";
  },
});

// **同じタイルを 2 回引かない**（hidetzu/konjaku#494）。
//
// **実測（2026-09-06・本番 `87a35cc`）**: **点の判定と地図の面の塗りが、別々のキャッシュで
//   同じタイルを引いていた。****/ 豊洲 6 / 30 本・軽井沢 9 / 43 本が同じ URL だった。**
//   **0〜356ms 差で 2 回。****相手先は国土地理院。****こちらの都合で 2 割よけいに叩いていた。**
//
// **静的検査は「口が 1 つか」を見る。****ここが見るのは「本当に減ったか」。**
//   **口をまとめてもキャッシュを共有しなければ、重複は残る**（静的検査では見えない）。
CASES.push({
  name: "地形分類のタイルを、⚠ 同じ URL で 2 回引かない",
  path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport: SP,
  async check(page) {
    const book = [];
    page.on("request", (r) => {
      if (/experimental_landformclassification/.test(r.url())) book.push(r.url());
    });
    await waitAnswer(page); await waitEras(page);
    // **塗りが落ち着くのを待つ**（器ではなく、本数が増えなくなること）
    let before = -1;
    for (let i = 0; i < 20 && book.length !== before; i++) { before = book.length; await page.waitForTimeout(700); }
    const overlapCount = book.length - new Set(book).size;
    must(book.length > 0, "地形分類のタイルを 1 本も引いていない（⚠ この検査が何も見ていない）");
    must(overlapCount === 0,
      `同じタイルを 2 回引いている: ${overlapCount} 本 / 全 ${book.length} 本`
      + `（例 ${[...new Set(book.filter((u, i) => book.indexOf(u) !== i))][0] ?? ""}）`);
    return `地形分類 ${book.length} 本・同じ URL 0 本`;
  },
});

// **検索の候補を押したら、窓の字も、選んだ場所になること**（2026-09-06。Owner が見つけた）。
//
// **実測（2026-09-06・本番 `4a2188c`）**: **「静岡市」と打って「静岡市役所」を選んでも、
//   窓は「静岡市」のままだった。****地図だけが市役所へ動いていた。**
// **何が困るか**: **もう一度 Enter を押すと、窓の字は打った字なので、
//   選んだはずの場所ではなく、8 件の一覧へ戻る。**
//
// **住所検索の答えは、こちらで作る**（外の相手がいま何を返すかを主張しない。`CLAUDE.md` §9）。
//   **通るのは製品の道**（送信 → 並べ替え → 候補を押す）。**中の変数は触らない。**
CASES.push({
  name: "検索の候補を押したら、⚠ 窓の字も選んだ場所になる",
  path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport: SP,
  async check(page) {
    await waitAnswer(page);
    await page.route("**/address-search/AddressSearch**", (route) => route.fulfill({
      status: 200, contentType: "application/json",
      body: JSON.stringify([
        { geometry: { type: "Point", coordinates: [138.3831, 34.9756] },
          properties: { title: "静岡県静岡市", dataSource: "1", addressCode: "22100" } },
        { geometry: { type: "Point", coordinates: [138.3830, 34.9757] },
          properties: { title: "静岡市役所", dataSource: "1", addressCode: "22100" } },
      ]),
    }));
    await page.fill("#q", "静岡市");
    await page.press("#q", "Enter");
    await page.waitForFunction(() => document.querySelectorAll("#hits button").length > 1,
      null, { timeout: 30000 })
      .catch(() => { throw new Error("検索の候補が 2 件出ない"); });
    // **打った字と違う候補を選ぶ**（同じ字だと、直っていなくても通る）
    const candidates = await page.evaluate(() =>
      [...document.querySelectorAll("#hits button")].map((b) => b.textContent.trim()));
    const typed = await page.inputValue("#q");
    const i = candidates.findIndex((t) => t !== typed);
    must(i >= 0, `打った字と違う候補が無い: ${candidates.join(" / ")}`);
    await page.click(`#hits button[data-i="${i}"]`);
    await page.waitForTimeout(1200);
    const r = await page.evaluate(() => ({
      frameBox: document.getElementById("q").value,
      candidatesClosed: document.getElementById("hits").hidden,
    }));
    must(r.frameBox === candidates[i],
      `候補を押したのに、窓の字が変わっていない: 窓「${r.frameBox}」／ 押したのは「${candidates[i]}」`);
    must(r.candidatesClosed, "候補の一覧が開いたまま");
    return `「${typed}」→ 候補 ${candidates.length} 件 →「${candidates[i]}」を押す → 窓も「${r.frameBox}」`;
  },
});

// 候補を開いたまま地図を押すと、候補が閉じること。残ると、押した先の答えの上に、前の検索の候補がかぶさる。
//   検索のすぐあとは、欄に入力の印が残っている。指の 1 回目は、文字盤を閉じるための押しなので、場所は動かない。マウスには文字盤が無い
for (const [name, viewport, hasTouch, isFocused] of [["指。検索のすぐあとは、1 回目で候補と文字盤が閉じ、2 回目で動く", SP, true, true], ["指。文字盤を閉じたあとは、1 回目で動く", SP, true, false], ["マウス。検索のすぐあとも、1 回目で動く", PC, false, true]]) CASES.push({
  name: `検索の候補が開いているときに地図を押すと、候補が閉じる（${name}）`,
  path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport, hasTouch,
  async setup(page) { page.searched = 0; page.addressAsked = 0;
    page.on("request", (q) => { if (/\/api\/events$/.test(q.url()) && JSON.parse(q.postData() ?? "{}").event_type === "map_opened") page.searched++; });
    await page.route("**/address-search/AddressSearch**", (route) => { page.addressAsked++; return route.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" },
      body: JSON.stringify([{ geometry: { type: "Point", coordinates: [138.3831, 34.9756] }, properties: { title: "静岡県静岡市", addressCode: "22100" } }]) }); }); },
  async check(page) {
    await waitAnswer(page);
    // 候補にも、印にも、ボタンにも当たらない地図の上。dx, dy は「ここ」から
    const findSpot = () => page.evaluate(() => { const me = document.querySelector("#map .me").getBoundingClientRect(), x = me.x + me.width / 2, y = me.y + me.height / 2;
      const isGround = (x, y) => { const e = document.elementFromPoint(x, y); return !!e?.closest("#map") && !e.closest("button,details,a"); };
      for (const dx of [-90, 90, -120, 120]) for (let dy = 60; dy > -140; dy -= 10) if ([[0, 0], [20, 0], [-20, 0], [0, 20], [0, -20]].every(([a, b]) => isGround(x + dx + a, y + dy + b))) return { x: x + dx, y: y + dy, dx, dy };
      return null; });
    const pressMap = async (caseName, isMoving) => {
      const spot = await findSpot(), before = await belowMark(page), count = page.searched;
      must(spot, "押せる地図が無い（この検査が何も見ていない）");
      await (hasTouch ? page.touchscreen.tap(spot.x, spot.y) : page.mouse.click(spot.x, spot.y));
      must(!await page.isVisible("#hits"), `${caseName}: 地図を押しても、候補が開いたまま`);
      if (isMoving) await answerCatchesUp(page);
      await page.waitForTimeout(700);
      const after = await belowMark(page), moved = [after.px - before.px, after.py - before.py], wanted = isMoving ? [spot.dx, spot.dy] : [0, 0];
      must(moved.every((v, i) => Math.abs(v - wanted[i]) < 2), `${caseName}: ${moved.map((v) => v.toFixed(0))}px 動いた（${wanted.map((v) => v.toFixed(0))}px のはず）`);
      must(page.searched - count === (isMoving ? 1 : 0), `${caseName}: ${page.searched - count} 回調べた`);
      must(!await page.isVisible("#hits"), `${caseName}: 候補がまた開いた`);
    };
    await page.fill("#q", "静岡市"); await page.press("#q", "Enter");
    await waitFor(page, () => !document.getElementById("hits").hidden && document.querySelector("#hits button"), "検索の候補");
    if (!isFocused) await page.evaluate(() => document.getElementById("q").blur());
    must(await page.evaluate(() => document.activeElement.id === "q") === isFocused, "入力の印の形が、見たい形でない（この検査が何も見ていない）");
    if (hasTouch && isFocused) await pressMap("1 回目", false);
    await pressMap(hasTouch && isFocused ? "2 回目" : "1 回目", true);
    must(page.addressAsked === 1, `住所検索を頼み直した: ${page.addressAsked} 回`);
    return "候補が閉じ、押した所へ動き、調べるのは 1 回";
  },
});

// 前の検索の返事が遅れて届いても、いまの検索の候補と断りだけが出ること。返事はこちらで作り、合図まで止めておく。
CASES.push({
  name: "前の検索の返事が遅れて届いても、いまの検索の候補と断りだけが出る",
  path: "/", origin: NEXT_BASE, viewport: SP,
  async check(page) {
    const place = (title) => [{ geometry: { type: "Point", coordinates: [139.7016, 35.6580] }, properties: { title, addressCode: "13113" } }];
    const [oldPlace, newPlace] = ["東京都古区古町", "東京都新区新町"], found = (title) => ({ status: 200, body: place(title) }), none = { status: 200, body: [] }, broken = { status: 503, body: [] };
    let replies = {}, inOrder = [], release = null, isHeld = null, answered = {};
    await page.route("**/address-search/AddressSearch**", async (route) => {
      const word = new URL(route.request().url()).searchParams.get("q"), { status, body, isLate = word === "古町" } = inOrder.shift() ?? replies[word];
      if (isLate) await isHeld;
      await route.fulfill({ status, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify(body) });
      answered[word] = (answered[word] ?? 0) + 1;
    });
    const hold = () => { isHeld = new Promise((ok) => { release = ok; }); };
    // 503 は 1 回だけ頼み直すので、2 回返る
    const settle = async (word, count = replies[word].status === 503 ? 2 : 1) => {
      for (let i = 0; i < 200 && (answered[word] ?? 0) < count; i++) await page.waitForTimeout(25);
      must(answered[word] === count, `「${word}」の返事が ${count} 回でない: ${answered[word] ?? 0} 回`); await page.waitForTimeout(150); };
    const search = async (word) => { await page.fill("#q", word); await page.press("#q", "Enter"); };
    const look = () => page.evaluate(() => { const hits = document.getElementById("hits"), note = document.getElementById("kickNote");
      return `候補「${hits.hidden ? "" : [...hits.querySelectorAll("button")].map((b) => b.textContent.trim()).join("、")}」断り「${note.hidden ? "" : note.textContent}」`; });
    const shown = (candidates, note = "") => `候補「${candidates}」断り「${note}」`;
    const unread = "サーバが 503 を返しました", notFound = "その名前では見つかりませんでした";
    const reopen = async () => { await page.evaluate(() => sessionStorage.clear()); await page.goto(`${NEXT_BASE}/`); await waitAnswer(page); };
    const wrong = [];
    // [形, 前の返事（止めておく）, いまの返事（無ければ、欄の字を 2 つ目の字へ替えるだけ）, 出る物]
    const table = [["どちらも候補が在る", found(oldPlace), found(newPlace), shown(newPlace)], ["いまの検索が読めない", found(oldPlace), broken, shown("", unread)], ["いまの検索が 0 件", found(oldPlace), none, shown("", notFound)],
      ["前の検索が読めない", broken, found(newPlace), shown(newPlace)], ["前の検索が 0 件", none, found(newPlace), shown(newPlace)],
      ["検索のあと、欄を空にした", found(oldPlace), "", shown("")], ["検索のあと、欄を書き替えた", found(oldPlace), "別の字", shown("")]];
    for (const [name, before, now, expected] of table) {
      await reopen();
      answered = {}; replies = { "古町": before, "新町": now }; hold();
      await search("古町");
      if (typeof now === "string") await page.fill("#q", now); else { await search("新町"); await settle("新町"); must(await look() === expected, `${name}: 前の返事が届く前から違う: ${await look()}`); }
      release(); await settle("古町");
      const seen = await look(); if (seen !== expected) wrong.push(`${name}: ${seen}（${expected} のはず）`);
    }
    // 遅れなしで続けて検索する。前の断りは残らない。候補が出ることも、ここで見る
    await reopen(); answered = {}; replies = { "古町": broken, "新町": found(newPlace) }; isHeld = null;
    await search("古町"); await settle("古町"); must(await look() === shown("", unread), `読めないと言わない: ${await look()}`);
    await search("新町"); await settle("新町"); if (await look() !== shown(newPlace)) wrong.push(`前の断りが残った: ${await look()}`);
    // 変換を確定した合図が、頼んだあとに、同じ字のまま届く。返事は捨てない
    await reopen(); answered = {}; replies = { "古町": found(oldPlace) }; hold();
    await search("古町"); await page.evaluate(() => document.getElementById("q").dispatchEvent(new InputEvent("input", { bubbles: true })));
    release(); await settle("古町"); if (await look() !== shown(oldPlace)) wrong.push(`同じ字の合図のあと、候補が出ない: ${await look()}`);
    // 返事を待つあいだに同じ字をもう一度探しても、頼むのは 1 つ。それが 503 でも、頼み直した答えが出る。読めた字は、もう頼まない
    await reopen(); answered = {}; inOrder = [{ ...broken, isLate: true }, found(newPlace)]; hold();
    await search("新町"); await search("新町"); release(); await settle("新町", 2); if (await look() !== shown(newPlace)) wrong.push(`同じ字を続けて探すと、候補が出ない: ${await look()}`);
    await search("新町"); await settle("新町", 2); if (await look() !== shown(newPlace)) wrong.push(`読めた字をもう一度探すと、候補が出ない: ${await look()}`);
    // 消すのは、検索の断りだけ。現在地を使えない断りは残る
    await reopen(); replies = { "新町": found(newPlace) };
    await page.evaluate(() => Object.defineProperty(navigator, "geolocation", { configurable: true, value: { getCurrentPosition: (_, fail) => fail({ code: 1 }) } }));
    await page.click("#here"); const locationNote = await page.textContent("#kickNote"); must(locationNote, "現在地を使えない断りが出ない（この検査が何も見ていない）");
    answered = {}; await search("新町"); await settle("新町"); if (await look() !== shown(newPlace, locationNote)) wrong.push(`現在地の断りが消えた: ${await look()}`);
    // いまの検索の候補を選んだあとに、前の返事が届く
    await reopen(); answered = {}; replies = { "古町": found(oldPlace), "新町": found(newPlace) }; hold();
    await search("古町"); await search("新町"); await settle("新町"); await page.click("#hits button");
    release(); await settle("古町"); if (await page.isVisible("#hits")) wrong.push(`候補を選んだあとに、また開いた: ${await look()}`);
    must(!wrong.length, wrong.join(" ／ "));
    return `${table.length + 5} とおり`;
  },
});

// **どの名乗りも、器に入ること。****いちばん狭い幅で見る。**
//
// **実際に踏んだ（2026-09-02）**: **既定の名乗りを 16 字にしたら、
//   375 / 344 / 320 の 3 幅とも切れた**（「まずは東京・豊洲を表示して…」）。
//   **名乗りは送る・保存と同じ行に置くので、器は 375px で 177px・320px で 131px しかない。**
// **6 通りを 1 つずつ入れて測る。****画面の操作では 6 通りを 1 枚で出せない。**
//   **見ているのは「その字が器に入るか」なので、入れて測ってよい。**
CASES.push({
  name: "いちばん狭い幅でも、どの名乗りも切れず、出典が板や検索欄と重ならない",
  path: "/", origin: NEXT_BASE, viewport: { width: 320, height: 640 },
  async check(page) {
    await waitAnswer(page); await openPage(page);
    await page.waitForTimeout(500);
    const r = await page.evaluate(() => {
      const k = document.getElementById("kickText");
      const A = window.KonjakuAnswer;
      if (!A) return { failed: true };
      const original = k.textContent;
      const row = document.querySelector(".kick");
      // **名乗りだけでなく、押すものが潰れていないかも見る。**
      //   **実際に踏んだ（2026-09-02）**: **名乗りが 1px あふれたとき、
      //     「送る」まで一緒に「送…」になった。****名乗りだけ見ていると気づけない。**
      const measure = (text) => {
        k.textContent = text;
        const click = [...row.querySelectorAll("button span:not([aria-hidden])")]
          .map((e) => ({ text: e.textContent.trim(), clipped: e.scrollWidth > e.clientWidth }));
        return { text, content: k.scrollWidth, sandbox: k.clientWidth, click };
      };
      const nameEntries = Object.values(A.WHERE).map(measure);
      k.textContent = original;
      const R = (s) => document.querySelector(s).getBoundingClientRect();
      const sheet = R("#card"), credit = R(".attrib__btn"), field = R("#bar");
      const overlapsElement = (a, b) =>
        a.bottom > b.top && b.bottom > a.top && a.right > b.left && b.right > a.left;
      return {
        name: nameEntries,
        // **帯は、出典・板・検索欄の 3 つと重ならないこと。**
        //   **実際に踏んだ（2026-09-02）**: **上端から固定値で置いたら、
        //     320x640 で出典と 35px 重なった**（板の高さは土地と幅で変わる）。
        //   **板とだけ突き合わせていて、出典を見ていなかった。**
        withSheet: overlapsElement(credit, sheet), withSearchField: overlapsElement(credit, field), withBand: overlapsElement(credit, R(".tabs")),
        horizontalOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
      };
    });
    must(!r.failed, "KonjakuAnswer を読めていない（⚠ この検査が何も見ていない）");
    must(r.name.length === 7, `名乗りが 7 通りない（${r.name.length}）`);
    for (const n of r.name) {
      // **許容を置かない。****器は中身に合わせて縮むので、余りは測れない。**
      //   **見るのは「切れているか」そのもの。**
      //   **前は +1px を許していて、120/119 を通した**（実際は切れていた）。
      must(n.content <= n.sandbox,
        `名乗りが器に収まっていない: 「${n.text}」（${n.content}px 要るが、器は ${n.sandbox}px）`);
      for (const b of n.click)
        must(!b.clipped, `名乗り「${n.text}」のとき、押すもの「${b.text}」が潰れている`);
    }
    // **重ならない**（固定値で避けない。同じ積み上げに入れる。`CLAUDE.md` §9）
    must(!r.withSheet, "出典（国土地理院）が、答えの板と重なっている（⚠ 出典は隠さない）");
    must(!r.withSearchField && !r.withBand, "出典（国土地理院）が、検索欄か下の帯と重なっている");
    must(!r.horizontalOverflow, "いちばん狭い幅で、画面が横にあふれている");
    return `名乗り ${r.name.map((n) => `${n.content}/${n.sandbox}`).join(" ")}`;
  },
});

// **共有リンクで開いた人は、別の名乗りになること。**
CASES.push({
  name: "共有リンクで開いたら、いる場所だとは名乗らない",
  path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport: SP,
  async check(page) {
    await waitAnswer(page);
    const r = await page.evaluate(() => ({
      text: document.getElementById("kickText").textContent.trim(),
      table: window.KonjakuAnswer?.WHERE ?? null,
    }));
    must(r.table, "KonjakuAnswer.WHERE を読めていない（⚠ この検査が何も見ていない）");
    must(r.text === r.table.link, `共有リンクの名乗りが違う: 「${r.text}」`);
    must(r.text !== r.table.here, "共有リンクで開いたのに、いる場所だと名乗っている");
    must(r.text !== r.table.default, "共有リンクで開いたのに、既定の場所だと名乗っている");
    return `「${r.text}」`;
  },
});

// **土地の境目**（2026-09-05。`docs/adr/0092`）。
//
// **相手（地理院）がいま何を返すかは主張しない**（`CLAUDE.md` §9）。
//   **面はこちらで作る。****見るのは「その面から、何をどう書くか」。**
//
// **実測（2026-09-04・24 地点）**: **出せる 17 地点（71%）／ 足元が無い 7 地点（29%）。**
//   **距離は 9〜283m・中央値 100m。****「歩いて向かう場所」ではない。**
{
  // **z16 のタイルを、3×3 ぶん同じ中身で返す。****面は経緯度でそのまま持つ。**
  //   **西半分が「氾濫平野」、東半分が「台地」。****境目は経度 lon0。**
  const replyPolygon = (page, lon0, west, east) => page.route(
    (u) => u.hostname === "maps.gsi.go.jp" && /landformclassification1/.test(u.pathname),
    (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({
      type: "FeatureCollection",
      features: [west, east].filter(Boolean).map((code, i) => ({
        type: "Feature", properties: { code },
        geometry: { type: "Polygon", coordinates: [i === 0
          ? [[lon0 - .02, -90], [lon0, -90], [lon0, 90], [lon0 - .02, 90], [lon0 - .02, -90]]
          : [[lon0, -90], [lon0 + .02, -90], [lon0 + .02, 90], [lon0, 90], [lon0, -90]]] },
      })),
    }) }));

  // **`landform.json` の実物から借りる**（区分名をここに書き写さない）。
  const table = JSON.parse(readFileSync(join(ROOT, "public/data/landform.json"), "utf8"));
  // **無い名前を渡したら、その場で落とす。****黙って undefined を面へ入れない**
  //   （実際に踏んだ: 「氾濫平野」は無く、実物は「氾濫平野・海岸平野」だった。
  //    code が undefined になり、面が 1 つも立たず、30 秒待って落ちた）。
  const codeText = (name) => {
    const c = Object.entries(table.codes).find(([, v]) => v === name)?.[0];
    if (!c) throw new Error(`landform.json に「${name}」という区分が無い（⚠ 名前を書き写さない）`);
    return c;
  };
  const westName = "氾濫平野・海岸平野", eastName = "台地･段丘";

  // **どの土地で成立したかを数える**（2026-09-30。hidetzu/konjaku#481）。
  //   **静的検査は「受け側が何を弾くか」を見るだけ。****画面が送っていなければ、弾きようがない。**
  //   **`page` が混ざっていないことも、ここで見る**（混ざると画面を開いた数に数え込まれる）。
  {
    const sent = [];
    CASES.push({
      name: "境目が出たとき、⚠ 判定が 1 本だけ飛ぶ",
      path: `/deep?${KASUKABE}`, origin: NEXT_BASE, viewport: SP,
      async setup(page) {
        sent.length = 0;
        await captureTelemetry(page, sent);
        await replyPolygon(page, 139.7523 + 0.001, codeText(westName), codeText(eastName));
      },
      async check(page) {
        await waitFor(page, () => /との境目/.test(document.getElementById("nearItems").textContent), "土地の境目");
        await page.waitForTimeout(1200);
        const applicable = sent.filter((b) => b && b.event_type === "border_judged");
        must(applicable.length === 1,
          `判定が ${applicable.length} 本（⚠ 1 本のはず）: ${JSON.stringify(sent.map((b) => b?.event_type))}`);
        const b = applicable[0];
        must(b.metadata?.border === "ok", `判定が ok でない: ${JSON.stringify(b.metadata)}`);
        // **画面を開いた数に混ざらないこと**（`docs/adr/0104` で踏んだ形）。
        must(!("page" in (b.metadata ?? {})), `page が混ざっている: ${JSON.stringify(b.metadata)}`);
        // **場所そのものは、1 つも出ていないこと。**
        const all = JSON.stringify(b);
        for (const mark of [/35\.\d{3}/, /139\.\d{3}/, /台地/, /氾濫/, /\b90\b/])
          must(!mark.test(all), `判定に ${mark} が入っている: ${all}`);
        return `border_judged・判定 ${b.metadata.border}・page なし・流入元 ${b.referrer}`;
      },
    });
  }

  for (const [name, viewport] of [["PC", DESKTOP_WIDTH], ["スマホ", SP], ["いちばん狭い幅", { width: 320, height: 640 }]]) {
    CASES.push({
      name: `${name}の「土地の境目」は、⚠ 1 地点だけを出す`,
      path: `/deep?${KASUKABE}`, origin: NEXT_BASE, viewport,
      async setup(page) {
        // **調べる点より 0.001 度（約 90m）東に境目を置く**
        await replyPolygon(page, 139.7523 + 0.001, codeText(westName), codeText(eastName));
      },
      async check(page) {
        await waitFor(page, () => /との境目/.test(document.getElementById("nearItems").textContent), "土地の境目");
        const r = await page.evaluate(() => {
          const rowList = [...document.querySelectorAll("#nearItems .near__item")].filter((e) => /との境目/.test(e.textContent));
          return { count: rowList.length, name: rowList[0].querySelector(".near__name").textContent, distance: rowList[0].querySelector(".near__line").textContent,
            note: document.getElementById("borderNote").textContent, credit: document.getElementById("nearFrom").textContent,
            // 出典の札は、地理院タイルの利用の条件なので、ちょうど 1 つ在る。押せるものは、それだけ
            creditLinks: document.querySelectorAll('#nearMap > a.frame__cite[href="https://maps.gsi.go.jp/development/ichiran.html"]').length,
            otherControls: [...document.querySelectorAll("#near a, #near button, #near input")]
              .filter((e) => !e.matches('#nearMap > a.frame__cite[href="https://maps.gsi.go.jp/development/ichiran.html"]')).length,
            mapNumbers: [...document.querySelectorAll("#nearMap .near__no")].map((e) => e.textContent).join(),
            listNumbers: [...document.querySelectorAll("#nearItems .near__no")].map((e) => e.textContent).join(),
            horizontalOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth };
        });
        // **字は製品から借りる**（ここに書き写さない）
        const W = await page.evaluate((east) => ({ note: KonjakuAnswer.BORDER.note, name: KonjakuAnswer.BORDER.name(east) }), eastName);
        // **ガードレール**（2026-09-05。Owner 判断）: 1 地点だけ・押せない
        must(r.count === 1, `境目が ${r.count} 個ある（⚠ 1 地点だけ）`);
        must(r.creditLinks === 1, `出典のリンクが ${r.creditLinks} 個ある（1 個のはず）`);
        must(r.otherControls === 0, `出典のほかに、押せるものが ${r.otherControls} 個ある（ここは行き先ではない）`);
        must(r.name === W.name, `どことの境目かが違う: 「${r.name}」`);
        // **距離と方角は出す。****所要時間は出さない**（実測していない）
        must(/^東へ \d+m$/.test(r.distance), `距離と方角の形が違う: 「${r.distance}」`);
        must(r.note === W.note, `断りが違う: 「${r.note}」`);
        must(/国土地理院「地形分類/.test(r.credit), `出典を名乗っていない: 「${r.credit}」`);
        must(r.mapNumbers && r.mapNumbers === r.listNumbers, `地図と一覧の番号が違う: ${r.mapNumbers} ／ ${r.listNumbers}`);
        must(!r.horizontalOverflow, "画面が横にあふれている");
        return `${r.name}・${r.distance}・番号 ${r.mapNumbers}`;
      },
    });
  }

  // **出せないときは、節ごと出さない**（2026-09-05。Owner 判断）。
  //   **出せない理由を書くと、できないことから書き始めることになる**（掟 §4-1）。
  //
  // **404 / 500 では測れない**（2026-09-05 に踏んだ）。
  //   **地形分類そのものが読めないので、`/deep` は判定の前で止まる。**
  //   **`drawBorder` に届かない。****わざと「境目はありません」と書かせても素通りした。**
  //   **だから、判定は出るが境目だけ出せない形で突く。**
  {
    const table2 = JSON.parse(readFileSync(join(ROOT, "public/data/landform.json"), "utf8"));
    const singleColor = (name) => Object.entries(table2.codes).find(([, v]) => v === name)?.[0];

    // **出せなかったときも数える**（2026-09-30。hidetzu/konjaku#481）。
    //   **ここが分母。****出せたときだけ数えると、「何回中の何回か」が言えない。**
    //   **節は出ないが、判定は飛ぶ。****画面に出ないものを数えている、という形。**
    {
      const sent2 = [];
      CASES.push({
        name: "境目が出せなかったときも、⚠ 判定は飛ぶ（⚠ これが分母）",
        path: `/deep?${KASUKABE}`, origin: NEXT_BASE, viewport: SP,
        async setup(page) {
          sent2.length = 0;
          await captureTelemetry(page, sent2);
          const c = singleColor("氾濫平野・海岸平野");
          await page.route("**/experimental_landformclassification1/**", (route) => route.fulfill({
            status: 200, contentType: "application/json",
            body: JSON.stringify({ type: "FeatureCollection", features: [{
              type: "Feature", properties: { code: c },
              geometry: { type: "Polygon", coordinates: [[[139.6, 35.9], [139.9, 35.9], [139.9, 36.1], [139.6, 36.1], [139.6, 35.9]]] } }] }),
          }));
        },
        async check(page) {
          await surroundingsReady(page);
          await untilCount(page, () => sent2.filter((b) => b?.event_type === "border_judged").length, 1);
          await page.waitForTimeout(300);   // 2 本めが飛ばないこと
          const s = await page.evaluate(() => !/境目/.test(document.getElementById("nearSec").innerText));
          must(s, "境目の話が出ている（⚠ 出せないはずの形で突いている）");
          const applicable = sent2.filter((b) => b && b.event_type === "border_judged");
          must(applicable.length === 1,
            `判定が ${applicable.length} 本（⚠ 出せなくても 1 本のはず）: ${JSON.stringify(sent2.map((b) => b?.event_type))}`);
          const v = applicable[0].metadata?.border;
          must(BORDERS.has(v), `列挙に無い判定: ${JSON.stringify(applicable[0].metadata)}`);
          must(v !== "ok", `出せていないのに ok と数えている: ${v}`);
          return `節は出ない ／ 判定は飛ぶ（${v}）`;
        },
      });
      // 同じ土地で、足元のほかの 8 枚を読めないとき。境目が在るかどうかは分からないので、
      //   「見えない」（読んだ範囲に無い）には数えない。
      CASES.push({
        name: "まわりのタイルを読めなかったときは、「見えない」でなく「読めなかった」と数える",
        path: `/deep?${KASUKABE}`, origin: NEXT_BASE, viewport: SP,
        async setup(page) {
          sent2.length = 0;
          await captureTelemetry(page, sent2);
          const c = singleColor("氾濫平野・海岸平野"), underfoot = new Set();
          await page.route("**/experimental_landformclassification1/**", (route) => {
            // はじめに頼まれるのが足元のタイル（点の判定）。ほかは 500 を返す。
            const u = route.request().url();
            if (!underfoot.size) underfoot.add(u);
            return underfoot.has(u) ? route.fulfill({ status: 200, contentType: "application/json",
              body: JSON.stringify({ type: "FeatureCollection", features: [{
                type: "Feature", properties: { code: c },
                geometry: { type: "Polygon", coordinates: [[[139.6, 35.9], [139.9, 35.9], [139.9, 36.1], [139.6, 36.1], [139.6, 35.9]]] } }] }) })
              : route.fulfill({ status: 500, body: "" });
          });
        },
        async check(page) {
          for (let i = 0; i < 50 && !sent2.some((b) => b?.event_type === "border_judged"); i++) await page.waitForTimeout(200);
          const r = await page.evaluate(() => ({ nearby: document.getElementById("nearItems").textContent, say: document.getElementById("borderNote").textContent, text: KonjakuAnswer.BORDER.failed,
            landClass: (document.getElementById("term")?.textContent ?? "").trim() }));
          must(r.landClass.includes("氾濫平野・海岸平野"), `足元の区分が読めていない: 「${r.landClass}」`);
          must(!/との境目/.test(r.nearby) && r.say === r.text, `読めなかったと言っていない: 「${r.say}」`);
          const v = sent2.filter((b) => b?.event_type === "border_judged").map((b) => b.metadata?.border);
          must(v.join() === "読めなかった", `数えた判定: ${v.join() || "なし"}`);
          return `足元は読めた（${r.landClass}）／ 判定は ${v[0]}`;
        },
      });
    }
    CASES.push({
      name: "見えている範囲に別の区分が無いとき、⚠ 節ごと出さない",
      path: `/deep?${KASUKABE}`, origin: NEXT_BASE, viewport: SP,
      async setup(page) {
        // **どのタイルも、同じ区分 1 つで埋める。****足元は読めるが、境目は無い。**
        await page.route(
          (u) => u.hostname === "maps.gsi.go.jp" && /landformclassification1/.test(u.pathname),
          (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({
            type: "FeatureCollection",
            features: [{ type: "Feature", properties: { code: singleColor("氾濫平野・海岸平野") },
              geometry: { type: "Polygon",
                coordinates: [[[-180, -90], [180, -90], [180, 90], [-180, 90], [-180, -90]]] } }],
          }) }));
      },
      async check(page) {
        // **判定が出ていること。****ここが出ないなら、この検査は境目を見ていない。**
        await waitFor(page, () => { const t = (document.getElementById("gloss")?.textContent ?? "").trim(); return t.length > 2 && !t.endsWith("調べています"); }, "判定");
        await surroundingsReady(page);
        const r = await page.evaluate(() => ({
          verdict: (document.getElementById("gloss")?.textContent ?? "").trim(),
          landClass: (document.getElementById("term")?.textContent ?? "").trim(),
          isShown: /境目/.test(document.getElementById("nearSec").innerText),
          allText: document.body.innerText,
        }));
        must(r.landClass.includes("氾濫平野・海岸平野"),
          `足元の区分が読めていない（⚠ この検査が境目を見ていない）: 「${r.landClass}」`);
        must(!r.isShown, "別の区分が無いのに、⚠ 節が出ている");
        // **「無い」と言わない**（掟の一行目）。**見えている範囲の外は読んでいない。**
        for (const bannedText of ["境目はありません", "変わる場所はありません", "見つかりませんでした",
                          "変わりません"])
          must(!r.allText.includes(bannedText), `「${bannedText}」と書いている（⚠ 読んでいないだけ）`);
        return `判定は出る（${r.landClass}）／ 節は出ない（⚠ 出せない理由も書かない）`;
      },
    });

    // 足元の 1 枚は読めて、まわりの 8 枚が無い・読めないとき。足元まで止めると、読み物は境目を調べる前に終わる。
    for (const [name, status] of [["この資料の対象範囲の外", 404], ["読み込めなかった", 500]]) {
      CASES.push({
        name: `土地の境目が${name}とき、⚠ 境目を出さない`,
        path: `/deep?${KASUKABE}`, origin: NEXT_BASE, viewport: SP,
        async setup(page) {
          const [lat, lon] = KASUKABE.replace("ll=", "").split(",").map(Number);
          const underfoot = `/16/${tileNumber(lon, lat, 16).join("/")}.geojson`;
          page.around = new Set();
          await page.route((u) => u.hostname === "maps.gsi.go.jp" && /landformclassification1/.test(u.pathname), (r) => {
            const path = new URL(r.request().url()).pathname;
            if (!path.endsWith(underfoot)) { page.around.add(path); return r.fulfill({ status, contentType: "application/json", body: "" }); }
            return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ type: "FeatureCollection",
              features: [{ type: "Feature", properties: { code: singleColor("氾濫平野・海岸平野") }, geometry: { type: "Polygon",
                coordinates: [[[-180, -90], [180, -90], [180, 90], [-180, 90], [-180, -90]]] } }] }) });
          });
        },
        async check(page) {
          await surroundingsReady(page);
          const r = await page.evaluate(() => { const note = document.getElementById("borderNote"); return {
            landClass: document.getElementById("term").textContent.trim(), section: document.getElementById("nearSec").checkVisibility(),
            note: note.checkVisibility() ? note.textContent.trim() : "", failed: KonjakuAnswer.BORDER.failed,
            items: document.getElementById("nearItems").innerText, allText: document.body.innerText }; });
          must(r.landClass.includes("氾濫平野・海岸平野") && r.section && page.around.size === 8,
            `足元が読めて、まわりの 8 枚が読めない形になっていない（この検査が何も見ていない）: ${page.around.size} 枚・${r.landClass}`);
          must(!/境目/.test(r.items), `出せないのに、境目を並べている: ${r.items}`);
          // 読めなかったときは、そう言う。資料の外なら、黙る
          must(r.note === (status === 500 ? r.failed : ""), `境目の言い方が違う: 「${r.note}」`);
          for (const bannedText of ["境目はありません", "変わる場所はありません", "見つかりませんでした"])
            must(!r.allText.includes(bannedText), `「${bannedText}」と書いている`);
          return r.note || "境目のことは言わない";
        },
      });
    }
  }
}

// **この一帯の地盤と揺れ**（2026-09-02。`docs/adr/0088`）。
//
// **相手（J-SHIS）がいま何を返すかは主張しない**（`CLAUDE.md` §9）。
//   **応答はこちらで作る。****見るのは「その値を、どう書くか」。**
// **20 地点で見つけた危険（hidetzu/konjaku#442）に、1 つずつ当てる。**
for (const [name, viewport] of [["PC", DESKTOP_WIDTH], ["スマホ", SP], ["いちばん狭い幅", { width: 320, height: 640 }]]) {
  CASES.push({
    name: `${name}の地盤と揺れは、⚠ 0% と書かず、⚠ 断りを添える`,
    path: `/deep?${TOYOSU}`, origin: NEXT_BASE, viewport,
    async setup(page) {
      // **軽井沢の実測値**（2026-09-02）。**震度6強以上 0.000261 が要点。**
      //   **丸めると 0.0% になる。****「起きない」と読まれる値。**
      const polygon = (props) => ({
        type: "FeatureCollection",
        features: [{ type: "Feature", properties: props,
          geometry: { type: "Polygon", coordinates: [[[0, 0], [0, 1], [1, 1], [1, 0], [0, 0]]] } }],
      });
      await page.route("**/sstrct/**", (r) => r.fulfill({ status: 200,
        contentType: "application/json",
        body: JSON.stringify(polygon({ JNAME: "砂礫質台地", ARV: "0.75", AVS: "562.3",
                                  meshcode: "5438450131N" })) }));
      await page.route("**/pshm/**", (r) => r.fulfill({ status: 200,
        contentType: "application/json",
        body: JSON.stringify(polygon({ T30_I45_PS: "0.582", T30_I50_PS: "0.153",
                                  T30_I55_PS: "0.012", T30_I60_PS: "0.000261",
                                  meshcode: "5438451022" })) }));
    },
    async check(page) {
      await waitFor(page, () => {
        const s = document.getElementById("groundSec");
        return s && !s.hidden && s.querySelectorAll(".ground__list li").length > 0;
      }, "地盤と揺れ");
      const r = await page.evaluate(() => {
        const s = document.getElementById("groundSec");
        const mon = document.getElementById("nearSec");
        return {
          heading: document.getElementById("groundH").textContent.trim(),
          range: document.getElementById("groundScope").textContent.trim(),
          term: [...s.querySelectorAll(".why__k")].map((e) => e.textContent.trim()),
          value: [...s.querySelectorAll(".why__v")].map((e) => e.textContent.trim()),
          level: [...s.querySelectorAll(".ground__list li")].map((e) => ({
            k: e.querySelector(".ground__k").textContent.trim(),
            v: e.querySelector(".ground__v").textContent.trim(),
            h: Math.round(e.getBoundingClientRect().height),
          })),
          credit: document.getElementById("groundFrom").textContent.trim(),
          note: document.getElementById("groundNote").textContent.trim(),
          noteVisible: document.getElementById("groundNote").checkVisibility(),
          // **座標で比べない。****隠れている節は top が 0 になり、逆に見える**
          //   （2026-09-02 に実際に踏んだ）。**DOM の並びで見る。**
          aboveLine: mon
            ? !!(s.compareDocumentPosition(mon) & Node.DOCUMENT_POSITION_FOLLOWING) : null,
          horizontalOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
          allText: s.textContent.replace(/\s+/g, ""),
        };
      });
      must(r.heading === "地盤と揺れ", `見出しが違う: ${r.heading}`);
      // **4 段とも出す**（1 つだけ出すと切り取り）
      must(r.level.length === 4, `揺れの段が 4 つではない（${r.level.length}）`);
      must(r.level.map((x) => x.k).join(" ") === "震度5弱以上 震度5強以上 震度6弱以上 震度6強以上",
        `段の字が違う: ${r.level.map((x) => x.k).join(" ")}`);
      // **0.000261 を「0%」と書かない**（これがこの検査の要点）
      const sixUpper = r.level[3];
      must(sixUpper.v === "ごくわずか", `0.000261 が「ごくわずか」になっていない: ${sixUpper.v}`);
      // **単独の 0% だけを見る。****「20%」「70%」の中の「0%」を拾わない**
      //   （2026-09-02 に、本番の豊洲 20% で自分の判定が誤爆した。
      //    実描画は軽井沢の値に固定していたので、ここでは出ていなかった）。
      must(!/(^|[^\d.])0(\.0+)?%/.test(r.allText),
        `⚠ 画面に 0% と書いている: ${(/(^|[^\d.])0(\.0+)?%/.exec(r.allText) ?? [])[0]}`);
      // **「無い」とも書かない**
      for (const bannedText of ["起きません", "ありません", "揺れません"])
        must(!sixUpper.v.includes(bannedText), `震度6強に「${bannedText}」と書いている`);
      // **「安全」「危険」を 1 度も使わない**
      for (const bannedText of ["安全", "危険"])
        must(!r.allText.includes(bannedText), `画面に「${bannedText}」がある`);
      // **断りが見えていること**（低い値を「安全」と読ませないため）
      must(r.noteVisible, "低い値についての断りが見えていない");
      must(/揺れない/.test(r.note) && /意味ではありません/.test(r.note),
        `断りが決めた字ではない: ${r.note}`);
      // **範囲を字の中に持つ**（240m で区分名が変わる）
      must(/250m/.test(r.range), `範囲の字に 250m が無い: ${r.range}`);
      // **出典と版**
      must(/J-SHIS/.test(r.credit) && /2024/.test(r.credit), `出典に版が無い: ${r.credit}`);
      // **この地点そのものの話。****まわりの記録より上。**
      must(r.aboveLine !== false, "地盤と揺れが、⚠ まわりの記録より下にある");
      // **押すものではないが、行が潰れていないこと**
      for (const x of r.level) must(x.h >= 24, `「${x.k}」の行が低い（${x.h}px）`);
      must(!r.horizontalOverflow, "地盤と揺れを置いたら、画面が横にあふれた");
      return `${r.value.join(" | ")} ／ ${r.level.map((x) => `${x.k}${x.v}`).join(" ")}`;
    },
  });
}

// **取れなかったときと、無いとき。****「無い」と言わない**（`docs/adr/0056` と同じ 3 状態）。
for (const [name, state, expected] of [
  ["読めなかった", 500, "うまく読み込めませんでした"],
  ["この資料の外", 404, "含んでいません"],
]) {
  CASES.push({
    name: `地盤と揺れが${name}とき、⚠ 「無い」と言わない`,
    path: `/deep?${TOYOSU}`, origin: NEXT_BASE, viewport: SP,
    async setup(page) {
      page.shakingReply = 0;
      page.on("response", (r) => { if (/j-shis/.test(r.url())) page.shakingReply++; });
      // **`**/j-shis…/**` は当たらない**（ホストは `www.j-shis…` で、手前は `.` であって `/` ではない）。
      //   **2026-09-02 に実際に踏んだ。****述語で書く**（`CLAUDE.md` §9 と同じ轍）。
      await page.route((u) => /j-shis\.bosai\.go\.jp/.test(u.href), (r) =>
        r.fulfill(state === 404
          // 資料の外で、相手が本当に返す形（2026-12-30 に見た）
          ? { status: 404, contentType: "application/json", body: JSON.stringify({ status: "Error", type: "FeatureCollection",
            features: [{ geometry: { coordinates: [[]] } }], error: { code: "NOT_FOUND", message: "No data is found for the query" } }) }
          : { status: state, contentType: "text/plain", body: "x" }));
    },
    async check(page) {
      // 2 つの口（地盤、揺れ）の返事が届けば、節を出すか出さないかが決まる
      await untilCount(page, () => page.shakingReply, 2);
      must(page.shakingReply >= 2, "地盤と揺れを聞いていない（この検査が何も見ていない）");
      if (state === 404) await page.waitForTimeout(500);
      else await whenShown(page, () => document.querySelectorAll("#groundSec:not([hidden]) .why__v").length >= 2);
      const r = await page.evaluate(() => {
        const s = document.getElementById("groundSec");
        if (!s || s.hidden) return { notShown: true };
        return { value: [...s.querySelectorAll(".why__v")].map((e) => ({
                   text: e.textContent.trim(), weak: e.classList.contains("why__none") })),
                 level: s.querySelectorAll(".ground__list li").length,
                 allText: s.textContent.replace(/\s+/g, "") };
      });
      if (state === 404) {
        // **どちらも無いなら、節ごと出さない**（海の上がこれ）。
        must(r.notShown, "この資料の外なのに、⚠ 節を出している");
        return "節を出さない（⚠ この資料の対象範囲の外）";
      }
      must(!r.notShown, "読めなかったのに、⚠ 節ごと消えている（⚠ 黙ると「無い」と見分けられない）");
      must(r.level === 0, `読めなかったのに、⚠ 段が ${r.level} 個出ている`);
      must(r.value.length >= 2 && r.value.every((v) => v.weak),
        `読めなかった字が、⚠ 弱い見た目になっていない: ${r.value.map((v) => v.text).join(" ")}`);
      for (const v of r.value) must(v.text.includes(expected), `字が違う: ${v.text}`);
      // **「無い」と言わない**
      for (const bannedText of ["ありません", "無い", "存在しません"])
        must(!r.allText.includes(bannedText) || r.allText.includes("意味ではありません"),
          `読めなかったのに「${bannedText}」と書いている`);
      return r.value.map((v) => v.text).join(" ／ ");
    },
  });
}

// **散歩中は、答えと保存だけあれば足りる**（2026-09-03。Owner 判断。`docs/adr/0091`）。
//
// **実測（2026-09-03・375×667・春日部）**: **板が画面の 57%、見える地図は 130px。**
//   **「どこの話か」を地図から読み取るには狭すぎた。**
// **写真・根拠・凡例を畳んだ。****答え・出典・2 行目・名乗り・保存は畳まない。**
// **広い幅は畳まない**（圧迫していない）。**覚えない**（場所が変わったら閉じる）。
for (const [name, viewport, fold] of [
  ["スマホ", SP, true],
  ["いちばん狭い幅", { width: 320, height: 640 }, true],
  ["PC", DESKTOP_WIDTH, false],
]) {
  CASES.push({
    name: `${name}で、答えと保存を残したまま板を畳む`,
    path: `/?${KASUKABE}`, origin: NEXT_BASE, viewport,
    async check(page) {
      await waitAnswer(page);
      // **器ではなく、結果を待つ**（`CLAUDE.md` §9）。
      //   **1200ms の固定待ちにしていて、手元で通り CI で落ちた**（2026-09-03）。
      //   **PC は画面が広く、読む枚数が多い。****遅い側で間に合わなかった。**
      await waitEras(page);
      const inspect = () => page.evaluate(() => {
        const R = (s) => {
          const e = document.querySelector(s);
          if (!e || !e.checkVisibility()) return null;
          const q = e.getBoundingClientRect();
          return { top: Math.round(q.top), bottom: Math.round(q.bottom), height: Math.round(q.height) };
        };
        const sheet = R("#card"), field = R("#bar"), f = document.getElementById("fold");
        const show = (id) => !!document.getElementById(id)?.checkVisibility();
        return {
          sheet: sheet?.height ?? 0, fraction: Math.round((sheet?.height ?? 0) / innerHeight * 100),
          // **見える地図 ＝ 検索欄の下から板の上まで**（ここが 130px しかなかった）
          map: (sheet?.top ?? innerHeight) - (field?.bottom ?? 0),
          isOpen: innerWidth < 700
            ? document.getElementById("app").dataset.tall === "more" : !!f?.checkVisibility(),
          pressButton: !!document.getElementById("tall")?.checkVisibility(),
          era: show("eras"), legend: show("legend"), why: show("why"),
          // **これは畳まない**（散歩中に要るぶん）
          answer: (document.getElementById("gloss")?.textContent ?? "").trim(),
          credit: show("glossSrc"), secondLine: show("sub"),
          save: show("save"), sourceLabel: show("kickText"),
          horizontalOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
        };
      });
      const r = await inspect();
      // **どの幅でも、答えと保存と名乗りと出典は初期表示にある**
      must(r.answer.length > 2, `答えが出ていない: 「${r.answer}」`);
      must(r.save, "保存が初期表示から消えている");
      // 狭い幅の答えの段は、答えの字と、その限界と、保存だけ。出典の名・2 行目・名乗りは、説明を上げた先に在る（下で見る）
      must(fold ? !r.credit && !r.secondLine && !r.sourceLabel : r.credit && r.secondLine && r.sourceLabel, `初めに出る物が違う: ${JSON.stringify(r)}`);
      must(!r.horizontalOverflow, "板を畳んだら、画面が横にあふれた");

      if (!fold) {
        // **広い幅は畳まない。****押す口も出さない**（押しても何も起きない導線を置かない）
        must(r.isOpen, "広い幅なのに、⚠ 板が畳まれている");
        must(!r.pressButton, "広い幅なのに、⚠ 開く口が出ている");
        // 中身は、選んだ見かたのものだけ。「地図」は根拠、「成り立ち」は色の意味、「写真」は年代
        const content = (x) => ["why", "legend", "era"].filter((k) => x[k]).join("・");
        must(content(r) === "why", `「地図」の中身が違う: ${content(r) || "無い"}`);
        await toFormation(page);
        await waitFor(page, () => document.querySelectorAll("#legend li").length > 0, "凡例");
        const formationItem = content(await inspect()); must(formationItem === "legend", `「成り立ち」の中身が違う: ${formationItem || "無い"}`);
        await toPhoto(page);
        const photoItem = content(await inspect()); must(photoItem === "era", `「写真」の中身が違う: ${photoItem || "無い"}`);
        return `畳まない（板 ${r.sheet}px・${r.fraction}% ／ 地図 ${r.map}px）`;
      }

      // **狭い幅は畳む**
      must(!r.isOpen, "狭い幅なのに、⚠ 板が開いている");
      must(r.pressButton, "畳んだのに、⚠ 開く口が無い");
      // **凡例は、2026-09-06 に畳む側から外した**（Owner 判断。hidetzu/konjaku#494）。
      //   **地図を色で塗るのに、色の意味が初期画面に無かった。**
      //   **利用者役 3 名（実在の利用者ではない）の 3/3 が、緑を「森・公園・緑地」と読んだ。**
      //   **だから、ここでは「出ていること」を求める**（前は「出ていないこと」を求めていた）。
      must(!r.era && !r.why,
        `畳んだのに中身が出ている（年代 ${r.era} なぜ ${r.why}）`);
      // 塗っていないあいだは、凡例を出さない。塗ったら必ず出す（下で「成り立ち」を押して見る）
      must(!r.legend, "地図に色が無いのに、凡例が出ている");
      // **畳んだ意味があること。****板が画面の半分を超えない。**
      must(r.fraction <= 45, `畳んでも板が画面の ${r.fraction}% を占めている`);
      const closedState = r.sheet;

      // **押すと開く**
      await page.click("#tall");
      await page.waitForTimeout(400);
      const openState = await inspect();
      must(openState.credit && openState.secondLine && openState.sourceLabel && openState.save, "説明を上げても、出典の名・2 行目・名乗り・保存のどれかが出ない");
      must(openState.isOpen, "押しても開かない（⚠ 押しても何も起きない導線になっている）");
      must(!openState.era && !openState.why, "「地図」の説明に、年代か「なぜそう言える？」が出ている");   // 年代は「写真」、根拠は「くわしく」の中
      must(openState.sheet > closedState, `押しても板が伸びない（${closedState} → ${openState.sheet}）`);
      must(!openState.horizontalOverflow, "開いたら、画面が横にあふれた");

      // 場所を変えても、高さはそのまま（読み比べられる）。ただし、前の場所の中身は残さない
      const point = await page.evaluate(() => {
        const field = document.getElementById("bar").getBoundingClientRect();
        const band = { top: Math.min(...["card", "say"].map((i) => document.getElementById(i))
          .filter((e) => e.checkVisibility()).map((e) => e.getBoundingClientRect().top)) };   // 地図の下の端
        return { x: Math.round(innerWidth / 2), y: Math.round((field.bottom + band.top) / 2) };
      });
      await page.mouse.move(point.x, point.y);
      await page.mouse.down();
      await page.mouse.move(point.x - 60, point.y - 40, { steps: 8 });
      await page.mouse.up();
      const pointAnswer = await answerCatchesUp(page);
      must(pointAnswer, "動かした先の答えが来ない");
      await waitEras(page);
      const after = await inspect();
      must(after.isOpen, "場所を変えたら、板が勝手に畳まれた");
      // × で答えの段へ。押したものが消えても、キーボードの行き先は残る
      await page.click("#close");
      const bottom = await inspect();
      must(!bottom.isOpen && bottom.save && bottom.answer === after.answer, "× で、答えの段に戻らない");
      must(await page.evaluate(() => document.activeElement?.id) === "tall", "× のあと、キーボードの行き先が無くなった");
      // 高さは覚えない
      await page.reload(); await waitAnswer(page);
      must(await page.evaluate(() => document.getElementById("app").dataset.tall) !== "more", "読み直しても、くわしい説明が上がったまま（⚠ 覚えないと決めてある）");
      return `閉 ${closedState}px(${r.fraction}%)・地図 ${r.map}px → 開 ${openState.sheet}px・× で答えの段へ`;
    },
  });
}

// **調べている点の印が、答えの板に隠れないこと**（2026-09-05。hidetzu/konjaku#456）。
//
// **once 隠れていた**（2026-09-01・360×640 で -47px）。
//   **`docs/adr/0091` で板を畳んで、+27px まで戻った。****測って Close した。**
// **だが余裕は縮んでいる。****実測（2026-09-05・本番）**:
//     **板 240〜270px ／ 地図の半分 320px。****差は 50〜80px。**
//   **`layoutAim()` は「地図の半分」を上限にしている。**
//   **板がそれを超えると、印は縦中央で止まり、そこから先は隠れる。**
// **板をあと 50px 伸ばしたら止まる形にする**（規則だけでは約束にしかならない）。
for (const [name, viewport] of [
  ["いちばん背の低い幅", { width: 360, height: 640 }],
  ["いちばん狭い幅", { width: 320, height: 640 }],
  ["スマホ", SP],
]) {
  CASES.push({
    name: `${name}で、⚠ 調べている点の印が答えの板に隠れない`,
    path: `/?${KASUKABE}`, origin: NEXT_BASE, viewport,
    async check(page) {
      await waitAnswer(page);
      // **板が落ち着くのを待つ**（年代・凡例・境目が後から来て高さが変わる）
      await page.waitForFunction(() => {
        const h = Math.round(document.getElementById("card").getBoundingClientRect().height);
        const before = globalThis.__sheet ?? -1;
        globalThis.__sheet = h;
        return h === before && h > 0;
      }, null, { timeout: 30000, polling: 1200 }).catch(() => {});
      const r = await page.evaluate(() => {
        const me = document.querySelector(".me"), lab = document.querySelector(".me-label");
        const c = document.getElementById("card").getBoundingClientRect();
        const m = document.getElementById("map").getBoundingClientRect();
        const R = (e) => e && e.checkVisibility()
          ? { top: Math.round(e.getBoundingClientRect().top), bottom: Math.round(e.getBoundingClientRect().bottom) }
          : null;
        return { mark: R(me), text: R(lab),
          sheetTop: Math.round(c.top), sheetHeight: Math.round(c.height),
          halfOfMap: Math.round(m.height / 2) };
      });
      must(r.mark, "調べている点の印が出ていない（⚠ この検査が何も見ていない）");
      must(r.text, "現在地の字が出ていない（⚠ 色と位置だけで言わない）");
      // **印も字も、板より上に居ること**
      must(r.mark.bottom <= r.sheetTop, `印が板に隠れている（印の下端 ${r.mark.bottom} ／ 板の上端 ${r.sheetTop}）`);
      must(r.text.top <= r.sheetTop, `現在地の字が板に隠れている（字の上端 ${r.text.top} ／ 板の上端 ${r.sheetTop}）`);
      // **板が「地図の半分」を超えたら、印は追いてこられない**（`layoutAim` の上限）。
      //   **超える前に止める。****超えてからでは、隠れた状態で気づくことになる。**
      must(r.sheetHeight < r.halfOfMap,
        `板が地図の半分を超えている（板 ${r.sheetHeight}px ／ 半分 ${r.halfOfMap}px）`
        + "。⚠ これを超えると、⚠ 印は縦中央で止まり、⚠ 板に隠れる");
      return `印 ${r.sheetTop - r.mark.bottom}px ／ 字 ${r.sheetTop - r.text.top}px ／ 板 ${r.sheetHeight}px（半分 ${r.halfOfMap}px）`;
    },
  });
}

// **散歩中の画面（`/`）にも、1 行だけ出す**（2026-09-05。Owner 判断）。
//
// **`/deep` は詳しい提示、`/` は気づきだけ。****見出しは足さない。**
// **実測（2026-09-05）**: **板 +25px ／ 見える地図 -25px。**
//   **出せない土地では ±0px**（行ごと出さない）。
//   **面はこちらで作る**（相手がいま何を返すかは主張しない。`CLAUDE.md` §9）。
{
  const table3 = JSON.parse(readFileSync(join(ROOT, "public/data/landform.json"), "utf8"));
  const code3 = (name) => {
    const c = Object.entries(table3.codes).find(([, v]) => v === name)?.[0];
    if (!c) throw new Error(`landform.json に「${name}」が無い`);
    return c;
  };
  const west3 = "氾濫平野・海岸平野", east3 = "台地･段丘";
  const replyPolygon3 = (page, lon0) => page.route(
    (u) => u.hostname === "maps.gsi.go.jp" && /landformclassification1/.test(u.pathname),
    (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({
      type: "FeatureCollection",
      features: [[code3(west3), 0], [code3(east3), 1]].map(([code, i]) => ({
        type: "Feature", properties: { code },
        geometry: { type: "Polygon", coordinates: [i === 0
          ? [[lon0 - .02, -90], [lon0, -90], [lon0, 90], [lon0 - .02, 90], [lon0 - .02, -90]]
          : [[lon0, -90], [lon0 + .02, -90], [lon0 + .02, 90], [lon0, 90], [lon0, -90]]] },
      })),
    }) }));

  for (const [name, viewport] of [["スマホ", SP], ["いちばん狭い幅", { width: 320, height: 640 }]]) {
    CASES.push({
      name: `${name}の散歩中の画面は、⚠ 土地の境目を 1 行で言う`,
      path: `/?${KASUKABE}`, origin: NEXT_BASE, viewport,
      async setup(page) { await replyPolygon3(page, 139.7523 + 0.001); },
      async check(page) {
        await waitAnswer(page);
        await waitFor(page, () => !document.getElementById("edge")?.hidden, "土地の境目の 1 行");
        await page.waitForTimeout(300);   // 印は、言葉のすぐあとに置かれる
        must(await page.evaluate(() => !document.querySelector(".edge-mark .near-dot")?.checkVisibility()), "境目の言葉が見えていないのに、地図に印だけ出ている");
        await openPage(page);
        const r = await page.evaluate(() => {
          const e = document.getElementById("edge"), t = document.getElementById("edgeText");
          const c = document.getElementById("card").getBoundingClientRect();
          const field = document.getElementById("bar").getBoundingClientRect();
          return {
            text: t.textContent.trim(),
            rows: Math.round(e.getBoundingClientRect().height),
            sheet: Math.round(c.height), map: Math.round(c.top - field.bottom),
            // **押せる導線を持たない**（ここは「行き先」ではない）
            pressable: e.querySelectorAll("a, button, input").length,
            // **見出しを足さない**（板は畳んだばかり。段を増やさない）
            heading: e.querySelectorAll("h1, h2, h3, h4, h5, h6").length,
            // **切って「…」にしない**（区分名が消えると、何に変わるか分からない）
            clipped: t.scrollWidth > t.clientWidth + 1,
            horizontalOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
            // **1 行が指している場所を、地図の上でも示す**（2026-10-10）。
            //   **同じ 1 回の判定から出る 2 つの表示なので、同じケースで一緒に見る**
            //     （別のケースにすると、片方だけ出る形が通る）。
            mark: (() => {
              const m = document.querySelector(".edge-mark .near-dot");
              if (!m || m.hidden || !m.checkVisibility()) return null;
              const b = m.getBoundingClientRect(), me = document.querySelector(".me").getBoundingClientRect();
              return { x: b.x + b.width / 2 - (me.x + me.width / 2),
                       y: b.y + b.height / 2 - (me.y + me.height / 2),
                       count: document.querySelectorAll(".edge-mark .near-dot").length,
                       pressable: m.matches("a, button, input"),
                       announcement: m.closest(".edge-mark").getAttribute("aria-hidden"),
                       text: m.textContent };
            })(),
          };
        });
        const W = await page.evaluate(() => globalThis.KonjakuAnswer.BORDER);
        // **1 行だけで意味が通ること**（見出しが無い）
        must(r.text.includes(east3), `変わった先を言っていない: 「${r.text}」`);
        // **「土地が … に変わります」はやめた**（2026-09-05。Owner 指示）。
        //   **向こうが「水部」のことがある。****水部は土地ではない。**
        must(/境目/.test(r.text), `何の話かを言っていない: 「${r.text}」`);
        for (const isNarrow of ["土地が", "地面が"])
          must(!r.text.includes(isNarrow), `「${isNarrow}」と言っている（⚠ 向こうが水部のことがある）: 「${r.text}」`);
        must(/[東西南北]/.test(r.text), `方角が無い: 「${r.text}」`);
        must(/\d/.test(r.text), `距離が無い: 「${r.text}」`);
        // **所要時間は出さない**（実測していない）
        for (const bannedText of [/徒歩/, /\d+\s*分/]) must(!bannedText.test(r.text), `所要時間を出している: 「${r.text}」`);
        must(r.pressable === 0, `押せるものが ${r.pressable} 個ある（⚠ ここは行き先ではない）`);
        must(r.heading === 0, `見出しが ${r.heading} 個ある（⚠ 足さないと決めてある）`);
        must(!r.clipped, `1 行が切れている: 「${r.text}」`);
        // **いちばん長い区分名でも切れないこと。****短い標本だけだと素通りする**
        //   （実際に素通りした。`landform.json` から、いちばん長い名前を借りる）。
        const long = await page.evaluate(async () => {
          const table = await fetch("./data/landform.json").then((r) => r.json());
          const name = [...new Set(Object.values(table.codes))].sort((a, b) => b.length - a.length)[0];
          const t = document.getElementById("edgeText");
          t.textContent = globalThis.KonjakuAnswer.BORDER.oneLine({ bearing: "SE", m: 1200, landClass: name });
          return { name, text: t.textContent,
            clipped: t.scrollWidth > t.clientWidth + 1,
            rows: Math.round(document.getElementById("edge").getBoundingClientRect().height),
            horizontalOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth };
        });
        must(!long.clipped, `いちばん長い区分名で切れる: 「${long.text}」`);
        must(!long.horizontalOverflow, `いちばん長い区分名で横にあふれる: 「${long.text}」`);
        must(!r.horizontalOverflow, "画面が横にあふれている");
        // **印が、境目の上に在ること**（字と絵を突き合わせる）。
        //   **作り物の境目は経度 +0.001 の経線。****z16 では 0.001 × 2^16 × 256 / 360 = 46.6px 東。**
        //   **経線への最短点なので、南北はずれない。**
        must(r.mark, "1 行は出ているのに、⚠ 地図に印が出ていない");
        must(r.mark.count === 1, `印が ${r.mark.count} 個ある（⚠ 1 地点だけと決めてある）`);
        must(Math.abs(r.mark.x - 46.6) <= 2,
          `印が境目の上に無い（東へ ${r.mark.x.toFixed(1)}px ／ 期待 46.6px）`);
        must(Math.abs(r.mark.y) <= 2, `印が南北にずれている（${r.mark.y.toFixed(1)}px ／ 期待 0px）`);
        // **押せない・読み上げない・字を持たない**（字は 1 行が全部言っている）
        must(!r.mark.pressable, "印が押せるものになっている（⚠ ここは行き先ではない）");
        must(r.mark.announcement === "true", `印に aria-hidden が無い（${r.mark.announcement}）`);
        must(r.mark.text === "", `印が字を持っている（「${r.mark.text}」。⚠ 1 行と 2 か所で言うことになる）`);
        return `「${r.text}」／ 行 ${r.rows}px ／ 板 ${r.sheet}px ／ 地図 ${r.map}px`
          + ` ／ 長い名（${long.name}）でも 切れ 0・${long.rows}px`
          + ` ／ 印は東へ ${r.mark.x.toFixed(1)}px（期待 46.6）`;
      },
    });
  }

  // **出せない土地では、行ごと出さない**（板を伸ばさない）。
  //   **判定は出るが境目だけ出せない形で突く**（404 では判定の前で止まる）。
  CASES.push({
    name: "散歩中の画面で、⚠ 別の区分が無いときは 1 行ごと出さない",
    path: `/?${KASUKABE}`, origin: NEXT_BASE, viewport: SP,
    async setup(page) {
      await watchTime(page);
      await page.route(
        (u) => u.hostname === "maps.gsi.go.jp" && /landformclassification1/.test(u.pathname),
        (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({
          type: "FeatureCollection",
          features: [{ type: "Feature", properties: { code: code3(west3) },
            geometry: { type: "Polygon",
              coordinates: [[[-180, -90], [180, -90], [180, 90], [-180, 90], [-180, -90]]] } }],
        }) }));
    },
    async check(page) {
      await waitAnswer(page);
      await passTime(page, 3000);
      const r = await page.evaluate(() => ({
        // **1 行が出ないときは、印も出さない**（「無い境目」に印を置かない）
        mark: [...document.querySelectorAll(".edge-mark .near-dot")].filter((m) => !m.hidden).length,
        isShown: !document.getElementById("edge")?.hidden,
        landClass: (document.getElementById("gloss")?.textContent ?? "").trim(),
        sheet: Math.round(document.getElementById("card").getBoundingClientRect().height),
        allText: document.body.innerText,
      }));
      must(r.landClass.length > 2, "判定が出ていない（⚠ この検査が 1 行を見ていない）");
      must(!r.isShown, "別の区分が無いのに、⚠ 1 行が出ている");
      must(r.mark === 0, `1 行が出ていないのに、⚠ 地図に印が ${r.mark} 個ある`);
      // **「無い」と言わない**（掟の一行目）
      for (const bannedText of ["境目はありません", "変わりません", "見つかりませんでした"])
        must(!r.allText.includes(bannedText), `「${bannedText}」と書いている`);
      return `判定は出る ／ 1 行は出ない（板 ${r.sheet}px）／ 印も 0 個`;
    },
  });

  // **印が、地図に貼りついていること**（2026-10-10）。
  //
  // **印は DOM で置いている。****`draw()` が毎回置き直す**（canvas には描かない）。
  //   **`drawFace` と 境目の印は別の時計を持っているので、canvas を 2 人で書かない。**
  // **ここで見るのは、字の検査では見えない 4 つ**:
  //   地図を動かしたら追いてくる ／ 増えない ／ 写真の上に出ない ／ 画面の外へ置かない
  CASES.push({
    name: "境目の印は、⚠ 地図に貼りつき、⚠ 増えず、⚠ 写真の上に出ない",
    path: `/?${KASUKABE}`, origin: NEXT_BASE, viewport: SP,
    async setup(page) { await replyPolygon3(page, 139.7523 + 0.001); },
    async check(page) {
      await waitAnswer(page); await openPage(page);
      await waitFor(page, () => !document.getElementById("edge")?.hidden, "土地の境目の 1 行");
      // **位置は「ここ」の印からの差で測る**（画面の絶対座標で測らない）。
      //   **実際に踏んだ**: 畳みを開け閉めすると板の高さが変わり、狙点（`--aim-y`）が動く。
      //   **「ここ」も印も同じだけ動くので、差を見れば打ち消える**（絶対座標だと 15px ずれた）。
      const read = () => page.evaluate(() => {
        const m = document.querySelector(".edge-mark .near-dot");
        const output = m && !m.hidden && m.checkVisibility();
        const b = output ? m.getBoundingClientRect() : null;
        const me = document.querySelector(".me").getBoundingClientRect();
        return {
          output: !!output,
          x: b ? b.x + b.width / 2 - (me.x + me.width / 2) : null,
          y: b ? b.y + b.height / 2 - (me.y + me.height / 2) : null,
          count: document.querySelectorAll(".edge-mark .near-dot").length,
          rows: !document.getElementById("edge")?.hidden,
          overflowing: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        };
      });
      const before = await read();
      must(before.output, "印が出ていない（⚠ この検査が何も見ていない）");
      must(before.count === 1, `印が ${before.count} 個ある（⚠ 1 地点だけと決めてある）`);
      void before;

      // **① 写真の上には出さない**（その年代にこの境目があった、と読める）。
      //   **実際に踏んだ形**（`public/pages/top.js` の「1936–42 の写真の全面に旧水部の青が乗っていた」）。
      //   **先にこれを見る。****地図を動かしたあとは年代が入れ替わるので、落ち着いた形で測る。**
      // **狭い幅では、年代は畳みの中**（`docs/adr/0091`）。**利用者と同じ手順で開く。**
      //   **開かずに押そうとすると、`checkVisibility()` が false のまま時間切れになる**
      //     （実測 375×667・春日部: 年代のボタンは y=617・63x44 で、畳みの中）。
      await toPhoto(page);
      await page.locator("#eras .era").first().click();
      const photo = await read();
      must(!photo.output, "空中写真を出しているのに、⚠ 印が出ている");
      // **地図に戻したら、戻ること**（消したきりにしない）
      await leavePhoto(page);
      await openPage(page);   // 狭い幅は、境目を言葉と一緒に、説明の中で出す
      await waitFor(page, () => {
        const m = document.querySelector(".edge-mark .near-dot");
        return !!m && !m.hidden && m.checkVisibility();
      }, "地図に戻したあとの印");
      const returned = await read();
      must(returned.count === 1, `地図に戻したら印が ${returned.count} 個になった`);

      // **② 地図を動かしたら、同じだけ動く**（`.me` は画面に固定なので動かない）。
      //   **判定が返る前に測る**（350ms 止まってから投げるので、指を離す前なら前の点のまま）。
      // **板にかからない高さで引く**（畳みを開いたぶん板が伸びている）。
      //   **実際に踏んだ**: y=300 で引いたら、板の上だったので地図が 1px も動かなかった
      //     （`#card` は `pointer-events:auto`。`public/pages/top.css`）。
      const dragY = await page.evaluate(() => {
        const c = document.getElementById("card").getBoundingClientRect();
        const b = document.getElementById("bar").getBoundingClientRect();
        return Math.round((b.bottom + c.top) / 2);
      });
      await page.mouse.move(180, dragY);
      await page.mouse.down();
      await page.mouse.move(240, dragY, { steps: 6 });   // 離れる向きへ。「ここ」に近づくと、重ならないように外へずれる
      const loading = await read();
      await page.mouse.up();
      must(loading.output, "地図を動かしている間に、⚠ 印が消えた");
      must(Math.abs((loading.x - returned.x) - 60) <= 3,
        `印が地図に追いていない（${(loading.x - returned.x).toFixed(1)}px ／ 期待 60px）`);
      must(Math.abs(loading.y - returned.y) <= 3, `印が縦にずれた（${(loading.y - returned.y).toFixed(1)}px）`);
      // **増えない**（`draw()` ごとに作っていたら、ここで 2 個目が出る）
      must(loading.count === 1, `地図を動かしたら印が ${loading.count} 個になった`);
      must(loading.overflowing === 0, `印で画面が横にあふれた（${loading.overflowing}px）`);

      return `写真で消える ／ 戻ると 1 個 ／ 追従 ${(loading.x - returned.x).toFixed(1)}px（期待 60）`;
    },
  });

  for (const [name, viewport] of [["狭い幅", SP], ["広い幅", PC]]) CASES.push({
    name: `境目の輪を押すと、「ここ」は動かず、板の境目の 1 行が選ばれて見える（${name}）`,
    path: `/?${KASUKABE}`, origin: NEXT_BASE, viewport,
    async setup(page) { await replyPolygon3(page, 139.7523 + 0.001); },
    async check(page) {
      await waitAnswer(page); if (viewport !== PC) await openPage(page);
      await waitFor(page, () => document.querySelector(".edge-mark .near-dot")?.checkVisibility(), "境目の輪");
      const original = await belowMark(page);
      // 1 行を板の外へ送り出しておく。輪の絵の外（12px 離れた所）で、押しが地図に届く所を選ぶ（横は、出典の札が掛かることがある）
      const point = await page.evaluate(() => { const c = document.getElementById("card"); c.scrollTop = c.scrollHeight;
        const r = document.querySelector(".edge-mark .near-dot").getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2;
        return [[12, 0], [0, -12], [0, 12], [-12, 0]].map(([dx, dy]) => ({ x: x + dx, y: y + dy })).find((q) => document.elementFromPoint(q.x, q.y)?.closest("#map")) ?? null; });
      must(point, "輪の押せる広さの中に、押しが地図に届く所が無い");
      await page.mouse.click(point.x, point.y);
      const r = await page.evaluate(() => { const e = document.getElementById("edge"), q = e.getBoundingClientRect(), c = document.getElementById("card").getBoundingClientRect(), stayed = document.querySelector(".act__row").getBoundingClientRect();   // 広い幅は、下に留めたボタンの上まで
        return { selected: e.getAttribute("aria-current"), line: getComputedStyle(document.getElementById("edgeText")).textDecorationLine, inside: q.top >= c.top - 1 && q.bottom <= (stayed.height ? stayed.top : c.bottom) + 1 }; });
      must(r.selected === "true" && r.line === "underline" && r.inside, `境目の 1 行を見せていない: ${JSON.stringify(r)}`);
      must(isSamePlace(original, await belowMark(page)), "境目の輪を押したら、「ここ」が動いた");
      return page.locator("#edgeText").textContent();
    },
  });

  // 「ここ」の印とほぼ同じ所に輪を重ねると、「ここ」の印がずれて見える（2026-12-30。Owner が実機で気づいた）。
  //   字を大きくした 320px では、「ここ」のすぐ上が検索欄、すぐ右下が出典。そこを避けないと、北と南東の輪が裏に隠れる。
  const NARROW = { width: 320, height: 640 }, fakeEdge = async (page, toEdge) => { await enlargeText(page); await replyLandEdge(page, { lon: 139.7523, lat: 35.9756 }, toEdge, [west3, "水部"]); };   // 長い区分名は 1 行増え、地図が縮んで空きが無くなる（輪は検索欄の裏に入る）
  const edgeJustEast = (page) => replyPolygon3(page, 139.7523 + 0.00004);   // 約 3.6m（1.9px）
  for (const [label, viewport, setup, edgeText] of [["320", NARROW, edgeJustEast, /すぐそば/], ["広い幅", PC, edgeJustEast, /すぐそば/],
    ["320・字を大きく・北", NARROW, (page) => fakeEdge(page, [0, 10]), /^北へ 10m/], ["320・字を大きく・南東", NARROW, (page) => fakeEdge(page, [14.4, -13.4]), /^南東へ 20m/]]) CASES.push({
    name: `境目が近くても、輪は「ここ」の印にも札にも重ならず、検索欄と出典にも掛からない（${label}）`,
    path: `/?${KASUKABE}`, origin: NEXT_BASE, viewport, setup,
    async check(page) {
      await waitAnswer(page); if (viewport !== PC) await openPage(page);
      await waitFor(page, () => document.querySelector(".edge-mark .near-dot")?.checkVisibility(), "境目の輪");
      const r = await page.evaluate(() => {
        const boxOf = (e) => e.getBoundingClientRect(), d = boxOf(document.querySelector(".edge-mark .near-dot"));
        return { text: document.getElementById("edgeText").textContent, line: document.querySelector(".edge-mark .near-marks__lead").getAttribute("d"),
          distanceText: Math.hypot(d.x + d.width / 2 - boxOf(document.querySelector(".me")).x - boxOf(document.querySelector(".me")).width / 2, d.y + d.height / 2 - boxOf(document.querySelector(".me")).y - boxOf(document.querySelector(".me")).height / 2),
          overlapCount: [".me", ".me-label", "#bar", "#attrib", "#card"].filter((s) => { const k = boxOf(document.querySelector(s)); return k.width && d.left < k.right && k.left < d.right && d.top < k.bottom && k.top < d.bottom; }) };
      });
      must(edgeText.test(r.text), `思った境目になっていない（この検査が何も見ていない）: ${r.text}`);
      must(!r.overlapCount.length, `輪が ${r.overlapCount.join("・")} に重なる`);
      must(r.line, "ずらした輪から、本当の場所への線が無い");
      return `「${r.text}」・「ここ」から ${r.distanceText.toFixed()}px`;
    },
  });

  // **画面の外の境目には、印を置かない**（2026-10-10）。
  //
  // **`#map` は `overflow:hidden` を持っていない**（`public/pages/top.css`。`.layer` が各自で持つ）。
  //   **外に子を置くと、`documentElement.scrollWidth` が伸びて横にあふれる。**
  // **上限 600m は z16 で 309px。****375px 幅の半分（187.5px）を超えうる。**
  //   **実測の 20/20 地点（9〜283m）は入るが、入らない形を作って確かめる。**
  CASES.push({
    name: "画面の外の境目には、⚠ 印を置かない（⚠ 字は出す）",
    path: `/?${KASUKABE}`, origin: NEXT_BASE, viewport: SP,
    // **約 500m 東に境目を置く**（0.0055° ≒ 497m。375px の半分は約 364m）
    async setup(page) { await replyPolygon3(page, 139.7523 + 0.0055); },
    async check(page) {
      await waitAnswer(page);
      await waitFor(page, () => !document.getElementById("edge")?.hidden, "土地の境目の 1 行");
      await page.waitForTimeout(600);
      const r = await page.evaluate(() => {
        const m = document.querySelector(".edge-mark .near-dot");
        return {
          text: document.getElementById("edgeText").textContent.trim(),
          mark: !!(m && !m.hidden && m.checkVisibility()),
          width: document.getElementById("map").clientWidth,
          overflowing: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        };
      });
      // **字は出す。****「読めなかった」ではない**（境目は在る。画面に入らないだけ）
      must(/境目/.test(r.text), `1 行が出ていない: 「${r.text}」`);
      must(!r.mark, "画面の外の境目に、⚠ 印を置いている");
      must(r.overflowing === 0, `画面が横にあふれた（${r.overflowing}px）`);
      return `「${r.text}」／ 印は置かない（地図 ${r.width}px）／ 横あふれ 0`;
    },
  });
}

// **明治期の区分にも、出典の解説が添う**（2026-10-03。`docs/adr/0110`）。
//
// **地形分類 36 区分は全部持っていたのに、明治期の 14 区分は 1 つも持っていなかった。**
// **字は出典のまま**（こちらで短くしない。掟 3）。**見出しは出典の名称そのもの。**
CASES.push({
  name: "明治期の区分に、⚠ 出典の解説が添う",
  path: `/deep?${URAYASU}`, origin: NEXT_BASE, viewport: SP,
  async check(page) {
    await waitFor(page, () => {
      const g = document.getElementById("gloss");
      return g && g.textContent.trim() && g.textContent.trim() !== "　";
    }, "答え");
    // 名は、畳んだ見出しが言う。解説は、押すと出る
    const button = page.locator("#why details > summary", { hasText: "明治期の区分" });
    await button.waitFor({ timeout: 20000 })
      .catch(() => { throw new Error("明治期の区分の説明が、畳んだ見出しに無い"); });
    const inspect = () => page.evaluate(async () => {
      const foldedPart = [...document.querySelectorAll("#why details")].filter((d) => /明治期の区分/.test(d.querySelector("summary").textContent));
      const term = foldedPart[0].querySelector(".why__item"), textOf = (s) => term?.querySelector(s)?.textContent.trim() ?? "";
      const legend = Object.values((await (await fetch("./data/swale-legend.json")).json()).classes);
      return { count: foldedPart.length, open: foldedPart[0].open, isVisible: !!term?.checkVisibility(), button: foldedPart[0].querySelector("summary").textContent.trim(),
        commentary: textOf(".why__v"), credit: textOf(".why__from"), legend: legend.map((c) => [c.name, c.gloss]),
        heading: (document.getElementById("gloss")?.textContent ?? "").trim() };
    });
    const before = await inspect();
    // **明治期が代表回答のとき**だけを見る（ほかの土地では出なくてよい）
    const landClass = before.heading.match(/^ここは (.+) でした$/)?.[1];
    must(landClass, `明治期が代表回答でない（⚠ この検査が何も見ていない）: ${before.heading}`);
    must(before.count === 1 && before.button.match(/明治期の区分「(.+?)」の説明/)?.[1] === landClass, `畳んだ見出しの区分が、答え（${landClass}）と違う: ${before.count} つ・「${before.button}」`);
    must(!before.open && !before.isVisible, "押す前から、解説が開いている");
    await button.click();
    const r = await inspect();
    must(r.open && r.isVisible, "押しても、解説が開かない");
    // **要約していない**（出典の字と、全文が同じ）
    const original = r.legend.find(([name]) => name === landClass)?.[1]?.trim();
    must(original && original.length >= 20, `出典の解説を引けない（この検査が何も見ていない）: ${original}`);
    must(r.commentary === original, `解説が、出典の全文と違う: 「${r.commentary}」`);
    // **出典を名乗る**
    must(/国土地理院/.test(r.credit), `解説が出典を名乗っていない: 「${r.credit}」`);
    return `${r.button}「${r.commentary.slice(0, 24)}…」${r.credit}`;
  },
});

// **明治期を読み取れなかったとき、断定しない**（2026-10-03。`docs/adr/0109`）。
//
// **前は「ここは 区分を特定できず でした」と見出しに出ていた**（実測で再現した）。
//   **内部語が出るうえ、読み取れなかったことを「でした」と言い切っていた**（掟 §1・§4）。
// **凡例のどの色とも一致しない画素**を返して突く（不透明。透明は別の経路＝該当なし）。
{
  const colorNotInLegend = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAQAAAAEACAYAAABccqhmAAADG0lEQVR4nO3UoQEAAAiAMP9/Ws8wsLBOYnZ2gab5DgD+GACEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEHSWaLNR8PerJAAAAAElFTkSuQmCC", "base64");
  CASES.push({
    name: "明治期を読み取れないとき、⚠ 断定しない",
    path: `/deep?${TOYOSU}`, origin: NEXT_BASE, viewport: SP,
    async setup(page) {
      await page.route("**/swale/**", (r) =>
        r.fulfill({ status: 200, contentType: "image/png", body: colorNotInLegend }));
    },
    async check(page) {
      await waitFor(page, () => {
        const g = document.getElementById("gloss");
        return g && g.textContent.trim() && g.textContent.trim() !== "　";
      }, "答え");
      await deepReady(page);
      const r = await page.evaluate(() => {
        const shownMarks = (id) => (document.getElementById(id)?.textContent ?? "").trim();
        return { heading: shownMarks("gloss"), labelText: shownMarks("glossSrc"), note: shownMarks("glossNote"),
                 fullText: document.body.innerText };
      });
      // **内部語を出さない**
      must(!/区分を特定できず/.test(r.fullText), `内部語が画面に出ている: ${r.heading}`);
      // **読み取れなかったものを「でした」と言い切らない**
      must(!/^ここは [^、]+ でした$/.test(r.heading),
        `読み取れなかったのに断定している: ${r.heading}`);
      // **読み取れなかったことを、黙らない**（2026-10-03。`docs/adr/0109` の残件）。
      //   **前は「昔を名指す区分」のとき、画面のどこにも出なかった**（豊洲が実際にそう）。
      //   **「無い」と混ぜない。****「読み取れませんでした」が出ること。**
      must(/読み取れませんでした/.test(r.fullText),
        `読み取れなかったことが、⚠ 画面のどこにも出ていない（⚠ 断り「${r.note}」）`);
      must(!/色が付いていません|範囲の外です/.test(r.fullText),
        `読み取れなかったのに、⚠ 「色が付いていません」か「範囲の外です」と書いている`);
      return `見出し「${r.heading}」／ 断り「${r.note}」`;
    },
  });
}

// **年代を押したあと、写真が届いたかどうかで言うことを変える**（2026-12-27）。
//
// **実際に踏んだ**: **年代が並んだあとに写真を塞いで押すと、画像が全部空でも
//   「空中写真を出しています」と出た。****押した時点で書いていて、成否を見ていなかった。**
//
// **年代は、その地点の写真を読めたときだけ並ぶ。****だから、並ぶまでは本物を通し、
//   押す直前に手を切り替える**（最初から塞ぐと、押すものが出ない）。
// **字を書き写さない。****製品（`KonjakuWords.photoSay`）から借りる。**
{
  const isPhotoMode = (u) => /\/xyz\/(ort_|gazo)/.test(u.href);
  const blockNumber = (u) => u.match(/xyz\/([^/]+)\/\d+\/(\d+)\/(\d+)\./).slice(1);
  // 1×1 の絵。**届いたことだけを作る**（何が写っているかは見ない）
  const image = { status: 200, contentType: "image/png", body: Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64") };
  const arrives = (route) => route.fulfill(image);
  const doesNotArrive = (route) => route.abort();
  const open = async (page) => {
    const action = { current: (route) => route.fallback() };
    await page.route(isPhotoMode, (route) => action.current(route, blockNumber(route.request().url())));
    // **手を入れてから開き直す**（`setup` に置くと、ここから切り替えられない）
    await page.reload({ waitUntil: "domcontentloaded" });
    await waitAnswer(page); await waitEras(page);
    await toPhoto(page); page.offset = 1;   // 1 つめの年代はもう届いている。まだ取っていない年代から押す
    // **出た字を全部控える。****最後の字だけ見ると、一瞬の嘘を見逃す。**
    await page.evaluate(() => {
      const n = document.getElementById("eraNote");
      globalThis.__texts = [];
      new MutationObserver(() => { if (!n.hidden) globalThis.__texts.push(n.textContent); })
        .observe(n, { childList: true, characterData: true, subtree: true, attributes: true });
    });
    return action;
  };
  const click = async (page, i) => {
    await page.evaluate(() => { globalThis.__texts = []; });
    await page.locator("#eras .era").nth(i + page.offset).click();
  };
  const read = (page) => page.evaluate(() => {
    const n = document.getElementById("eraNote"), c = document.querySelector('[data-layer="paint"]');
    const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
    let fill = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 0) fill++;
    return { hiddenPart: n.hidden, text: n.textContent, all: globalThis.__texts, fill,
      legend: document.getElementById("legend").checkVisibility(),
      failure: KonjakuWords.photoSay("fail"), notDoneYet: KonjakuWords.photoSay("late") };
  });
  const waitForText = (page, word, label) => page.waitForFunction(
    (w) => { const n = document.getElementById("eraNote"); return !n.hidden && n.textContent.includes(w); },
    word, { timeout: 15000 }).catch(async () => {
    throw new Error(`${label}（⚠ いまの字「${(await read(page)).text}」）`); });
  const show = "空中写真 ";   // 名乗り（answer.js の photoNow）の頭。読めないときの字は「この年代の写真を」で始まる
  // 出せたら、断りを消す。どの年代かは、狭い幅は帯、広い幅は見出しが示す（写真は届いている）。
  const waitUntilShown = (page, label) => page.waitForFunction(
    () => document.getElementById("eraNote").hidden && [...document.querySelectorAll('[data-layer="photo"] img')].some((i) => i.complete && i.naturalWidth),
    null, { timeout: 15000 }).catch(async () => { throw new Error(`${label}（⚠ いまの字「${(await read(page)).text}」）`); });
  const isShown = (r) => r.hiddenPart && !r.text;
  const add = (name, check, viewport = SP) => CASES.push({ name, path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport, check });
  // 届き方ごとの字は test/unit/photo.test.mjs が見る。画面は狭い幅で通し、広い幅は「遅れて届くとき」だけ。
  const onBothWidths = (name, check) => { add(name, check); add(`${name}（広い幅）`, check, PC); };

  add("写真が 1 枚も届かないとき、出していると言わず、押し直せば取り直す", async (page) => {
    const action = await open(page);
    action.current = doesNotArrive;
    await click(page, 0);
    const failure = (await read(page)).failure;
    await waitForText(page, failure, "1 枚も届かないのに、読み込めなかったと言わない");
    // **猶予（1.2 秒）を過ぎても、「まだ」に戻らない**
    await page.waitForTimeout(1600);
    const r = await read(page);
    must(!r.all.some((t) => t.includes(show)), `1 枚も届いていないのに「出しています」と言った: ${r.all.join(" → ")}`);
    must(r.text.includes(failure), `失敗を観測したあとに、別の字になった: ${r.text}`);
    must(!/（undefined）|（）/.test(r.text), `知らない理由の欄が字に出ている: ${r.text}`);
    must(r.fill === 0 && !r.legend, `写真を選んでいるのに、色か凡例が出ている（塗り ${r.fill} 画素・凡例 ${r.legend}）`);
    action.current = arrives;
    await click(page, 0);
    await waitUntilShown(page, "同じ年代を押し直しても、取り直していない");
    return `「${r.text}」→ 押し直すと「${(await read(page)).text.slice(0, 24)}…」`;
  });

  add("写真が一部だけ届いたときは、読めなかったと言わない（真ん中が欠けても）", async (page) => {
    const action = await open(page);
    const [lat, lon] = TOYOSU.slice(3).split(",").map(Number);
    const middle = await page.evaluate(([a, b]) => {
      const t = Konjaku.tileOf({ lon: b, lat: a }, KonjakuBasemap.ZOOM); return `${t.x}/${t.y}`; }, [lat, lon]);
    const actual = [];
    for (const [i, name, willReach] of [[0, "真ん中だけ", (k) => k === middle], [1, "真ん中以外", (k) => k !== middle]]) {
      const count = { "届": 0, "欠": 0 };
      action.current = (route, [, x, y]) => {
        const ok = willReach(`${x}/${y}`); count[ok ? "届" : "欠"]++;
        return ok ? arrives(route) : route.fulfill({ status: 404, body: "" });
      };
      await click(page, i);
      await waitUntilShown(page, `${name}届いたのに、出していると言わない`);
      await page.waitForTimeout(1600);
      const r = await read(page);
      must(count["届"] > 0 && count["欠"] > 0, `一部だけ届く形を作れていない（${JSON.stringify(count)}）`);
      must(isShown(r), `${name}届いたのに、あとから字が変わった: ${r.text}`);
      actual.push(`${name}（届いた ${count["届"]}・欠けた ${count["欠"]}）`);
    }
    return actual.join(" ／ ");
  });

  onBothWidths("写真が遅れて届くとき、届くまでは出していると言わない", async (page) => {
    const action = await open(page);
    const pending = [];
    action.current = (route) => { pending.push(route); };
    await click(page, 0);
    const rightAfter = await read(page);
    must(rightAfter.text === "", `押した直後に、まだ分からない写真のことを言っている: ${rightAfter.text}`);
    await waitForText(page, rightAfter.notDoneYet, "猶予を過ぎても、まだ出ていないと言わない");
    const before = await read(page);
    must(!before.all.some((t) => t.includes(show) || t.includes(before.failure)),
      `成否が分からないうちに言い切った: ${before.all.join(" → ")}`);
    must(pending.length > 0, "写真を 1 枚も止めていない（⚠ この検査が何も見ていない）");
    for (const r of pending) await arrives(r);
    await waitUntilShown(page, "遅れて届いたのに、出していると言わない");
    return `「${before.text.slice(0, 20)}…」→ 届いたら「${(await read(page)).text || "（断りが消える）"}」（止めた ${pending.length} 枚）`;
  });

  add("前の年代の遅れた成否が、いまの表示を変えない", async (page) => {
    const action = await open(page);
    const ids = (await page.evaluate(() => [...document.querySelectorAll("#eras .era")].map((b) => b.dataset.era))).map((key) => ERA_LAYERS[key]);
    let pending = [];
    // **止める年代は、毎回変える**（一度届いた絵はブラウザが持っていて、取りに行かない）
    const holdPrevious = (i, next) => { pending = []; action.current = (route, [id]) => id === ids[i + page.offset] ? void pending.push(route) : next(route); };
    const letGo = async (how) => {
      must(pending.length > 0, "前の年代を 1 枚も止めていない（⚠ この検査が何も見ていない）");
      for (const r of pending) await how(r).catch(() => {});
      await page.waitForTimeout(500);
    };
    // ① 前が遅れて届く ／ いまは失敗
    holdPrevious(0, doesNotArrive);
    await click(page, 0); await click(page, 1);
    const failure = (await read(page)).failure;
    await waitForText(page, failure, "いまの年代の失敗を言わない");
    await letGo(arrives);
    let r = await read(page);
    must(r.text.includes(failure) && !r.all.some((t) => t.includes(show)), `前の年代が届いて、いまの字が変わった: ${r.text}`);
    // ② 前が遅れて失敗する ／ いまは届いている
    holdPrevious(2, arrives);
    await click(page, 2); await click(page, 3);
    await waitUntilShown(page, "いまの年代が届いたのに言わない");
    await letGo(doesNotArrive);
    r = await read(page);
    must(isShown(r), `前の年代の失敗で、いまの字が変わった: ${r.text}`);
    // ③ 地図に戻したあとに届く（猶予の時計も一緒に止まること）
    holdPrevious(4, arrives);
    await click(page, 4);
    await leavePhoto(page);
    await letGo(arrives);
    await page.waitForTimeout(1300);
    r = await read(page);
    must(r.hiddenPart && r.fill === 0 && !r.legend, `地図に戻したのに、前の年代が表示を変えた（${JSON.stringify({ ...r, all: 0 })}）`);
    return "届く・失敗・地図に戻す の 3 通りとも、いまの表示のまま";   // 動かしても写真のまま（別の検査が見る）
  });

  // **一部の年代だけ読めないことを、年代の並びのすぐ隣で言う**（2026-12-29）。
  //   **前は、読めた年代だけを黙って並べていた**（残っていないのと見分けられない。掟 §1）。
  const unreadableEras = ["ort_USA10", "gazo1"];
  const isConfirmation = (route) => route.request().resourceType() === "fetch";
  const readNote = (page) => page.evaluate(() => {
    const boxOf = (id) => document.getElementById(id).getBoundingClientRect();
    const m = document.getElementById("erasMiss"), note = boxOf("erasMiss");
    return { emerges: m.checkVisibility(), text: m.textContent, height: note.height,
      notTruncated: m.scrollWidth <= m.clientWidth + 1 && m.scrollHeight <= m.clientHeight + 1 && note.bottom <= (getComputedStyle(document.getElementById("modes")).position === "fixed" ? boxOf("modes").top : innerHeight),   // 狭い幅は、保存の隣なので折り返してよい
      oneLine: note.height < parseFloat(getComputedStyle(m).lineHeight) * 1.5,
      heading: document.getElementById("gloss").textContent, chip: document.querySelectorAll("#eras .era").length,
      items: innerWidth >= 700 ? note.bottom <= boxOf("eras").top : boxOf("eras").bottom <= note.top,   // 狭い幅は、帯の下
      insideEvidence: !!m.closest("#why"),
      horizontalOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth };
  });
  for (const [name, block, verify] of [
    ["一部の年代だけ読めないとき、年代の並びのすぐ隣で数を言う", unreadableEras, async (page) => {
      for (const width of [320, 360, 390, 430, 1280]) {
        await page.setViewportSize({ width, height: 800 });
        await page.waitForTimeout(150);
        await toPhoto(page);                 // 幅を変えると、畳み直される
        const r = await readNote(page);
        must(r.emerges && r.text === "ほかの 2 年代は、うまく読み込めませんでした", `幅 ${width}: 読めない年代があると言っていない: ${JSON.stringify(r)}`);
        must(r.chip === 5, `幅 ${width}: 読めた年代の数が合わない: ${r.heading}・${r.chip}`);
        must(r.items && !r.insideEvidence, `幅 ${width}: 断りが、決めた場所（広い幅は年代の上、狭い幅は帯の下）に無い`);
        must((r.oneLine || (width < 700 && r.notTruncated)) && r.horizontalOverflow <= 0, `幅 ${width}: 断りが 1 行に収まっていないか、折り返さずに切れている（高さ ${r.height}px・横あふれ ${r.horizontalOverflow}px）`);
      }
    }],
    ["年代を全部読めたとき、断りの場所を取らない", [], async (page) => {
      const r = await readNote(page);
      must(!r.emerges && r.height === 0 && r.chip === 7, `全部読めたのに、断りが場所を取っている: ${JSON.stringify(r)}`);
    }],
  ]) CASES.push({ name: `地図の空中写真: ${name}`, path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport: SP,
    setup: (page) => page.route(isPhotoMode, (route) =>
      isConfirmation(route) && block.includes(blockNumber(route.request().url())[0]) ? route.abort() : route.fallback()),
    async check(page) {
      await waitAnswer(page); await waitEras(page); await toPhoto(page);
      await verify(page);
      const r = await readNote(page);
      return `${r.heading}・断り「${r.text || "（なし）"}」`;
    } });

  add("地図の空中写真: 場所を変えたら、前の場所の断りが残らず、遅れても戻らない", async (page) => {
    // **隣のタイルまで動かす**（同じタイルだと、前の場所の取得と 1 本にまとまる）。
    const original = await page.evaluate(([lat, lon]) => String(Konjaku.tileOf({ lon, lat }, 16).x),
      TOYOSU.slice(3).split(",").map(Number));
    const pending = [];
    let stop = false;
    await page.route(isPhotoMode, (route) => {
      const [id, x] = blockNumber(route.request().url());
      if (!isConfirmation(route)) return route.fallback();
      if (x !== original) return arrives(route);
      if (!unreadableEras.includes(id)) return route.fallback();
      return stop ? void pending.push(route) : route.abort();
    });
    const move = async () => {
      const y = await page.evaluate(() => Math.round((document.getElementById("bar").getBoundingClientRect().bottom
        + document.getElementById("card").getBoundingClientRect().top) / 2));
      await page.mouse.move(100, y); await page.mouse.down();
      await page.mouse.move(260, y, { steps: 6 }); await page.mouse.up();
      await waitFor(page, () => document.querySelectorAll("#eras .era").length === 7, "動かした先の 7 年代");
      await toPhoto(page);
    };
    const withoutNote = async (whenAt) => {
      const r = await readNote(page);
      must(!r.emerges && r.chip === 7, `${whenAt}、前の場所の断りが出ている: ${JSON.stringify(r)}`);
    };
    // ① 断りが出たあとに動かす
    await page.reload({ waitUntil: "domcontentloaded" });
    await waitAnswer(page); await waitEras(page); await toPhoto(page);
    must((await readNote(page)).emerges, "前の場所で断りが出ていない（⚠ この検査が何も見ていない）");
    await move();
    await withoutNote("動かしたあとに");
    // ② 前の場所の確認が、動かしたあとに失敗する
    stop = true;
    await page.goto(`${NEXT_BASE}/?${TOYOSU}`, { waitUntil: "domcontentloaded" });
    await waitAnswer(page);
    for (let i = 0; i < 50 && pending.length < 2; i++) await page.waitForTimeout(100);
    must(pending.length === 2, `前の場所の確認を 2 本止められていない: ${pending.length}`);
    await move();
    for (const r of pending) await r.abort().catch(() => {});
    await page.waitForTimeout(600);
    await withoutNote("遅れて失敗したあとに");
    return "動かしたあと・遅れて失敗したあとの、どちらも残らない";
  });
}

// ---- 下の帯の席を出し入れする決まり（public/map/mode-bar.js） ----
//   席はまだ 2 つなので、4 つ並べた作りもので見る。押しは本物（指の位置で押す）。
//   時計は止めて、こちらで進める。本物の時計だと、混んだ機械で 2 秒や 300ms の境目をまたいでしまう。
{
  const arrange = (page) => page.evaluate(() => {
    document.getElementById("試し")?.remove();
    const el = document.createElement("div");
    el.id = "試し";
    el.style.cssText = "position:fixed;left:0;top:0;width:400px;height:60px;display:flex;z-index:999;background:#fff";
    el.innerHTML = ["map", "land", "meiji", "photo"].map((m) => `<button data-mode="${m}" style="flex:1">${m}</button>`).join("");
    document.body.append(el);
    for (const b of el.children) new MutationObserver(() => { b.style.display = b.hidden ? "none" : ""; }).observe(b, { attributes: true });
    const recordItem = window.recordItem = [];
    window.band = KonjakuModeBar.create(el, { pressed: (m, s) => recordItem.push(`${m}:${s?.state ?? "-"}`), wasAbsent: (m) => { recordItem.push(`無かった:${m}`); band.select("map"); } });
    window.say = (o) => band.report(Object.fromEntries(["map", "land", "meiji", "photo"].map((m) => [m, { state: m === "map" ? "ok" : o[m] ?? "pending" }])));
    band.select("map"); band.start();
  });
  const slot = (page) => page.evaluate(() => [...document.querySelectorAll("#試し button")].filter((b) => !b.hidden).map((b) => b.dataset.mode).join());
  const recordItem = (page) => page.evaluate(() => window.recordItem.splice(0).join());
  const click = (page, x) => page.mouse.click(x, 30);
  const say = (page, o) => page.evaluate((o) => window.say(o), o);
  const all = "map,land,meiji,photo";
  const proceed = (page, ms) => page.clock.runFor(ms);
  const caseOf = {
    "全部分かったら、無いものだけを 1 回で外す。読めないものは残す": async (page) => {
      await say(page, { land: "ok", photo: "absent" });
      must(await slot(page) === all, "そろう前に詰めた");
      await say(page, { land: "ok", meiji: "unreachable", photo: "absent" });
      must(await slot(page) === "map,land,meiji", `無いものだけが外れていない: ${await slot(page)}`);
      await say(page, { land: "absent", meiji: "unreachable", photo: "absent" });
      must(await slot(page) === "map,land,meiji", "同じ場所で 2 回詰めた");
    },
    "いつまでも返らないものがあっても、2 秒で、無いと分かった分だけ外す": async (page) => {
      await say(page, { land: "ok", photo: "absent" });
      await proceed(page, 1990);
      must(await slot(page) === all, "2 秒を待たずに詰めた");
      await proceed(page, 20);
      must(await slot(page) === "map,land,meiji", `2 秒たっても、分かった分が外れない: ${await slot(page)}`);
    },
    "2 秒のあとに無いと分かったら、席は残し、押したときに言えるようにする": async (page) => {
      await proceed(page, 2200);
      await say(page, { land: "ok", meiji: "absent", photo: "ok" });
      must(await slot(page) === all, "2 秒のあとに席が動いた");
      await click(page, 250);
      must(await recordItem(page) === "meiji:absent", "無いと分かった席を押しても、無いと伝わらない");
    },
    "詰める前に別の場所を選んだら、前の場所の「無い」で詰めない": async (page) => {
      await say(page, { land: "ok", photo: "absent" });
      await proceed(page, 1000);
      await page.evaluate(() => band.start());
      await proceed(page, 1300);
      must(await slot(page) === all, "前の場所の期限か結果で詰めた");
    },
    "選んでいた見かたが無かったら、「地図」へ移ると伝える（2 秒のあとでも）": async (page) => {
      await page.evaluate(() => band.select("photo"));
      await say(page, { land: "ok", meiji: "ok", photo: "absent" });
      must(await recordItem(page) === "無かった:photo", "選んでいたものが外れたのに、伝わらない");
      await page.evaluate(() => { band.select("photo"); band.start(); });
      await proceed(page, 2200);
      await say(page, { land: "ok", meiji: "ok", photo: "absent" });
      must(await recordItem(page) === "無かった:photo" && await slot(page) === all, "2 秒のあとに分かったとき、移らないか、席が動いた");
    },
    "並びが変わってから 300ms は、押しを受けない": async (page) => {
      await proceed(page, 350);
      await say(page, { land: "absent", meiji: "ok", photo: "ok" });
      await proceed(page, 290);
      await click(page, 200);
      must(await recordItem(page) === "", "並びが変わった直後の押しで、別の席が開いた");
      await proceed(page, 20);
      await click(page, 200);
      must(await recordItem(page) === "meiji:ok", "300ms を過ぎても押せない");
    },
    "指が触れている間は詰めず、触れた席として受けてから詰める": async (page) => {
      await proceed(page, 350);
      await page.mouse.move(250, 30); await page.mouse.down();
      await say(page, { land: "absent", meiji: "ok", photo: "ok" });
      must(await slot(page) === all, "指が触れているのに詰めた");
      await page.mouse.up();
      must(await recordItem(page) === "meiji:ok", "触れた席で受けていない");
      must(await slot(page) === "map,meiji,photo", "離しても詰めない");
    },
    "キーボードは、残る席に居れば、並びが変わった直後でも効く": async (page) => {
      await page.focus('#試し [data-mode="meiji"]');
      await say(page, { land: "absent", meiji: "ok", photo: "ok" });
      await page.keyboard.press("Enter");
      must(await recordItem(page) === "meiji:ok", "残った席の Enter が効かない");
    },
    "キーボードで居た席が無くなったら、「地図」へ移し、その 300ms は Enter も受けない": async (page) => {
      await page.focus('#試し [data-mode="photo"]');
      await say(page, { land: "ok", meiji: "ok", photo: "absent" });
      must(await page.evaluate(() => document.activeElement.dataset.mode) === "map", "居た席が消えて、行き先が無くなった");
      await page.keyboard.press("Enter");
      must(await recordItem(page) === "", "押そうとしたものと違う席が開いた");
      await proceed(page, 350);
      await page.keyboard.press("Enter");
      must(await recordItem(page) === "map:ok", "300ms を過ぎても Enter が効かない");
    },
  };
  CASES.push({
    name: "下の帯の席は、決めた 9 つの場合どおりに出し入れされる", path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport: SP,
    async check(page) {
      const differing = [];
      await page.clock.install(); await page.clock.pauseAt(Date.now() + 60000);
      for (const [name, inspect] of Object.entries(caseOf)) {
        await arrange(page);
        try { await inspect(page); } catch (e) { differing.push(`${name}: ${e.message}`); }
      }
      must(!differing.length, differing.join(" ／ "));
      return `${Object.keys(caseOf).length} 通りとも`;
    },
  });
}
CASES.push({
  name: "狭い幅の地図は「地図だけ」で始まり、場所を選ぶと答えの段、段を押すと説明が上がり、段・×・Esc で下りる",
  path: "/", origin: NEXT_BASE, viewport: SP,
  async check(page) {
    await waitAnswer(page);
    const guidance = await page.evaluate(() => KonjakuAnswer.MAP.guidance);
    const first = await mapState(page);
    must(first.heightMode === "map" && !first.sheet && first.oneLine === guidance, `初めの画面が「地図だけ＋案内 1 行」でない: ${JSON.stringify(first)}`);
    must(first.slot === "map,land,meiji,photo,near", `下の帯の席が違う: ${first.slot}`);
    // 案内は、地図への押しを止めない。1 度動かしたら消える
    must(await page.evaluate(() => { const r = document.getElementById("say").getBoundingClientRect();
      return !!document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)?.closest("#map"); }), "案内の 1 行が、地図への押しを止めている");
    await chooseOnMap(page);
    const movingState = await mapState(page);
    must(movingState.heightMode === "map" && !movingState.oneLine, `引いただけで高さが変わったか、案内が残っている: ${JSON.stringify(movingState)}`);
    must(movingState.announcement.length > 2, "場所を選んでも、読み上げに答えが流れない");
    await page.mouse.click(120, 330);   // 地図の別の所を叩く
    const tapped = await mapState(page);
    must(tapped.heightMode === "hint" && tapped.sheet, "地図を叩いても、答えの板が出ない");
    await answerCatchesUp(page); await waitAnswer(page);
    must(!tapped.isContinuing, "場所を選んだだけで、くわしい説明まで上がった");
    const level = page.locator("#tall");
    for (const [name, lower] of [["段をもう 1 回", () => level.click()], ["×", () => page.click("#close")], ["Esc", () => page.keyboard.press("Escape")]]) {
      await level.focus(); await page.keyboard.press("Enter");   // キーボードだけでも上げられる
      must((await mapState(page)).isContinuing && await level.getAttribute("aria-expanded") === "true", `${name}: 段を押しても、説明が上がらない`);
      await lower();
      const after = await mapState(page);
      must(after.heightMode === "hint" && after.save && await level.getAttribute("aria-expanded") === "false", `${name}で、答えの段に戻らない: ${JSON.stringify(after)}`);
      must(await page.evaluate(() => document.activeElement?.id) === "tall", `${name}: 下ろしたあと、キーボードの行き先が無い`);
    }
    // 見かたを替えても、高さはそのまま。成り立ちの答えは、いまの地形だけを言う
    await toFormation(page);
    const formationItem = await mapState(page);
    must(formationItem.heightMode === "hint" && formationItem.viewLink === "land", `見かたを替えたら高さが変わった: ${JSON.stringify(formationItem)}`);
    must(!/でした$/.test(await page.locator("#gloss").textContent()), "「成り立ち」の見出しが、明治期の答えのまま");
    return "地図だけ → 答えの段 ⇄ くわしい説明（段・×・Esc）";
  },
});
CASES.push({
  name: "地形の地図が無い所では、「成り立ち」の席を外し、選んでいたら「地図」へ移って 1 行で言う",
  path: "/", origin: NEXT_BASE, viewport: SP,
  setup: async (page) => {
    page.absent = false;
    await page.route("**/*.geojson", (r) => (page.absent ? r.fulfill({ status: 404, body: "" }) : r.fallback()));
    await page.addInitScript(() => Object.defineProperty(navigator, "geolocation", { configurable: true,
      value: { getCurrentPosition: (ok) => ok({ coords: { latitude: 35.6536, longitude: 139.9021 } }) } }));
  },
  async check(page) {
    await waitAnswer(page); await waitEras(page);
    await toFormation(page);
    page.absent = true;
    await page.click("#here");
    await page.waitForFunction(() => document.querySelector('.tabs__item[data-mode="land"]').hidden, null, { timeout: 15000 })
      .catch(() => { throw new Error("地形の地図が無いのに、「成り立ち」の席が残っている"); });
    const r = await mapState(page);
    const text = await page.evaluate(() => KonjakuAnswer.MAP.noLandClass);
    // 境目が無いとは言えないので、「近く」は残る
    must(r.slot === "map,meiji,photo,near" && r.viewLink === "map", `「地図」へ移っていない: ${JSON.stringify(r)}`);
    must(r.oneLine === text && r.announcement === text, `無いことを 1 行で言っていない: ${JSON.stringify(r)}`);
    return `席 ${r.slot}・「${r.oneLine}」`;
  },
});
CASES.push({
  // 前の場所の結果が遅れて届いても、いまの場所の見かたに混ぜない（top.js の ask の「入れる」）。
  name: "場所を変えたあとに、前の場所の結果が遅れて届いても、見かたに混ざらない",
  path: "/", origin: NEXT_BASE, viewport: SP,
  setup: async (page) => {
    page.stop = true; page.pending = [];
    await page.route("**/*.geojson", (r) => (page.stop ? void page.pending.push(r) : r.fallback()));
    await page.addInitScript(() => Object.defineProperty(navigator, "geolocation", { configurable: true,
      value: { getCurrentPosition: (ok) => ok({ coords: { latitude: 35.6536, longitude: 139.9021 } }) } }));
  },
  async check(page) {
    for (let i = 0; i < 50 && !page.pending.length; i++) await page.waitForTimeout(100);
    must(page.pending.length > 0, "前の場所の地形を止められていない（この検査が何も見ていない）");
    page.stop = false;
    await page.click("#here");
    await waitAnswer(page); await answerCatchesUp(page);
    await toFormation(page);
    // 前の場所は、地形の地図が無かった、と遅れて届く。詳しい版と広い版の 2 段とも、無いと返す
    page.stop = true;
    let letGoOf = 0;
    for (let attempt = 0; attempt < 100 && letGoOf < 2; attempt++) {
      const bundle = page.pending.splice(0);
      for (const r of bundle) await r.fulfill({ status: 404, body: "" }).catch(() => {});
      if (bundle.length) letGoOf++;
      await page.waitForTimeout(100);
    }
    must(letGoOf === 2, `前の場所の 2 段を、無いと返せていない（${letGoOf} 段。この検査が何も見ていない）`);
    await page.waitForTimeout(300);
    const r = await mapState(page);
    must(r.viewLink === "land" && r.slot === "map,land,meiji,photo,near" && !r.oneLine,
      `前の場所の「無い」が、いまの場所の見かたに混ざった: ${JSON.stringify(r)}`);
    return "前の場所の「無い」が遅れて届いても、席も見かたもそのまま";
  },
});
// 場所を選び直してから、新しい場所を調べ始めるまでのあいだに、前の場所の返事が届く。
//   そのあいだを、調べ始める時計（350ms）を止めて作る。
CASES.push({
  name: "場所を選び直した直後に、前の場所の答えが届いても、出さない",
  path: "/", origin: NEXT_BASE, viewport: { width: 390, height: 664 },
  setup: async (page) => {
    page.pending = [];
    await page.route("**/*.geojson", (r) => void page.pending.push(r));
    await page.addInitScript(() => { const original = globalThis.setTimeout;
      globalThis.setTimeout = (f, ms, ...a) => (ms === 350 ? 0 : original(f, ms, ...a)); });
  },
  async check(page) {
    for (let i = 0; i < 100 && !page.pending.length; i++) await page.waitForTimeout(50);
    must(page.pending.length > 0, "地形の返事を止められていない（この検査が何も見ていない）");
    await page.mouse.click(100, 250);
    let level = 0;
    for (let i = 0; i < 40 && level < 2; i++) {
      const bundle = page.pending.splice(0); for (const r of bundle) await r.fulfill({ status: 404, body: "" }).catch(() => {});
      if (bundle.length) level++;
      await page.waitForTimeout(50);
    }
    must(level === 2, `前の場所の 2 段を、返せていない（${level} 段。この検査が何も見ていない）`);
    await page.waitForTimeout(300);
    const r = await page.evaluate(() => ({ text: document.getElementById("gloss").textContent, loading: KonjakuAnswer.MAP.loading, save: document.getElementById("save").checkVisibility() }));
    must(r.text === r.loading, `選び直したのに、前の場所の答えが出た: ${JSON.stringify(r)}`);
    // 待つあいだも保存できる。残るのは、選び直した場所
    must(r.save, "答えを待つあいだに、保存が出ない");
    await page.locator("#save").click(); await waitForWrite(page);
    const [kept] = await page.evaluate(() => KonjakuSaved.load(localStorage).list), here = await belowMark(page);
    must(isSamePlace(kept, here) && !kept.value, `選び直した場所でなく、前の場所か前の答えが残った: ${JSON.stringify(kept)}`);
    return `「${r.text}」のまま`;
  },
});
// 上と同じあいだに、「地図だけ」のまま引いて動かしたとき。引いただけでは段が出ないので、前の場所の答えはそのまま届く。
CASES.push({
  name: "引いて動かした直後に前の場所の答えが届いても、「ここ」の印を押したときに、いまの場所の答えとして出さない",
  path: "/", origin: NEXT_BASE, viewport: { width: 390, height: 664 },
  setup: async (page) => {
    page.held = 0;
    const gate = new Promise((open) => { page.release = open; });
    await page.route("**/*.geojson", async (r) => { page.held++; await gate; await r.fallback(); });
    // 調べ始める時計（350ms）は、検査が startAsking を呼ぶまで鳴らない
    await page.addInitScript(() => { const original = globalThis.setTimeout;
      globalThis.setTimeout = (f, ms, ...rest) => { if (ms !== 350) return original(f, ms, ...rest); globalThis.startAsking = f; return 0; }; });
  },
  async check(page) {
    await untilCount(page, () => page.held, 1);
    must(page.held > 0, "前の場所の返事を止められていない（この検査が何も見ていない）");
    await page.mouse.move(280, 220); await page.mouse.down();
    await page.mouse.move(130, 170, { steps: 6 }); await page.mouse.up();
    must(await page.evaluate(() => !!globalThis.startAsking), "引いても、場所が替わっていない（この検査が何も見ていない）");
    page.release();
    await waitFor(page, () => !document.getElementById("tall").hidden, "前の場所の答え");
    const read = () => page.evaluate(() => ({ tall: document.getElementById("app").dataset.tall, gloss: document.getElementById("gloss").textContent, waiting: KonjakuAnswer.MAP.loading }));
    const before = await read();
    must(before.tall === "map" && before.gloss !== before.waiting, `前の場所の答えが届いた「地図だけ」になっていない（この検査が何も見ていない）: ${JSON.stringify(before)}`);
    await raise(page);
    const raised = await read();
    must(raised.gloss === raised.waiting, `前の場所の答えが、いまの場所のものとして出た: ${JSON.stringify(raised)}`);
    await page.evaluate(() => globalThis.startAsking());
    await waitAnswer(page); await answerCatchesUp(page);
    return `「${raised.gloss}」のあと「${(await read()).gloss}」`;
  },
});
CASES.push({
  name: "答えが出たあと「地図だけ」のまま別の場所を押すと、前の場所の答えが段に出ず、保存は押した場所のもの",
  path: "/", origin: NEXT_BASE, viewport: { width: 390, height: 664 },
  setup: async (page) => { page.stop = false; page.pending = [];
    await page.route("**/*.geojson", (r) => (page.stop ? void page.pending.push(r) : r.fallback())); },
  async check(page) {
    await waitAnswer(page);
    const inspect = () => page.evaluate(() => ({ heightMode: document.getElementById("app").dataset.tall, text: document.getElementById("gloss").textContent, loading: KonjakuAnswer.MAP.loading,
      level: document.getElementById("card").innerText, save: document.getElementById("save").checkVisibility() }));
    const before = await inspect();
    must(before.heightMode === "map" && before.text !== before.loading, `答えが出た「地図だけ」になっていない（この検査が何も見ていない）: ${JSON.stringify(before)}`);
    page.stop = true;
    await page.evaluate(() => sessionStorage.clear());   // さっき調べた控えを使わせない
    // 押した、その描画のうちに見る。あとで直っても、一度出たら前の場所の答えを読ませている
    await page.evaluate(() => { const n = document.getElementById("app"), cacheItem = [];
      new MutationObserver(() => cacheItem.push([n.dataset.tall, document.getElementById("gloss").textContent, document.getElementById("save").checkVisibility()])).observe(n, { attributes: true, attributeFilter: ["data-tall"] });
      globalThis.__cache = cacheItem; });
    await page.mouse.click(100, 250);
    const after = await inspect(), cacheItem = await page.evaluate(() => globalThis.__cache);
    must(after.heightMode === "hint" && cacheItem.length > 0, `段が出ていない（この検査が何も見ていない）: ${JSON.stringify(after)}`);
    must(after.text === after.loading && after.save && !after.level.includes(before.text), `押した直後の段に、前の場所の答えが出たか、保存が出ない: ${JSON.stringify(after)}`);
    must(cacheItem.every(([, text]) => text === after.loading), `一度、前の場所の答えが出た: ${JSON.stringify(cacheItem)}`);
    return `「${before.text}」のあと、別の場所を押すと「${after.text}」`;
  },
});
// 保存した直後の 1 行は、見かたを替えたら消す。残すと、いちばん小さい画面で答えの段が帯の下へ押し出される。
CASES.push({
  name: "保存した直後に見かたを替えると、1 行が消えて、出典と保存が押せる（320×568・字 200%）",
  path: "/about", origin: NEXT_BASE, viewport: SP,
  check: () => changeText(2, { width: 320, height: 568 }, async (page) => {
    await page.goto(`${NEXT_BASE}/?${KASUKABE}`, { waitUntil: "domcontentloaded" });
    await waitAnswer(page); await waitEras(page);
    const actual = [];
    for (const [m, name] of [["land", "成り立ち"], ["meiji", "明治期"], ["photo", "写真"], ["near", "近く"]]) {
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
    for (const [m, modeName] of [["map", "地図"], ["land", "成り立ち"], ["meiji", "明治期"], ["photo", "写真"], ["near", "近く"]]) {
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
// 5 つ並ぶのがいちばん狭い。字は、席の中に全部入る（2 行になるのはよい）。
for (const [width, fontScale] of [[320, 1], [390, 1], [320, 2], [390, 2]]) CASES.push({
  name: `下の帯の 5 つの席は、字が切れず、44px を割らない（${width}px・字 ${fontScale * 100}%）`,
  path: "/about", origin: NEXT_BASE, viewport: SP,
  check: () => changeText(fontScale, { width: width, height: 664 }, async (page) => {
    await page.goto(`${NEXT_BASE}/`, { waitUntil: "domcontentloaded" });
    const r = await page.evaluate(() => [...document.querySelectorAll("#modes [data-mode]")].filter((b) => b.checkVisibility()).map((b) => {
      const slot = b.getBoundingClientRect(), s = b.querySelector("span"), q = document.createRange(); q.selectNodeContents(s);
      const text = q.getBoundingClientRect(), mark = b.querySelector("svg").getBoundingClientRect();
      return { name: s.textContent, width: slot.width, height: slot.height, fits: text.left >= slot.left && text.right <= slot.right && mark.top >= slot.top && text.bottom <= Math.min(slot.bottom, innerHeight) && mark.bottom <= text.top + 1,
        size: parseFloat(getComputedStyle(s).fontSize) };
    }));
    must(r.map((x) => x.name).join() === "地図,成り立ち,明治期,写真,近く", `席が違う: ${r.map((x) => x.name)}`);
    must(r.every((x) => x.size >= 11 * fontScale - .1), "字が、端末の大きさに合わせて大きくなっていない（この検査が何も見ていない）");
    const offenders = r.filter((x) => !x.fits || x.width < 44 || x.height < 44);
    must(!offenders.length, `切れるか、44px を割る: ${JSON.stringify(offenders)}`);
    must(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "横にはみ出している");
    return `1 つ ${Math.min(...r.map((x) => x.width)).toFixed()}×${Math.min(...r.map((x) => x.height)).toFixed()}px`;
  }),
});
// 調べている最中に答えの段を出しても、いまの場所の答えは捨てない。
//   捨てると、場所が動いていないので調べ直すものが無く、「調べています」のまま止まる。
for (const [name, ll, action] of [
  ["「ここ」の印を指で押す", "", (page) => pressMark(page)],
  ["「ここ」の印で Enter", "", async (page) => { await page.focus("#pin"); await page.keyboard.press("Enter"); }],
  ["段を出してから、見かたを替える", "", async (page) => { await pressMark(page); await toFormation(page); }],
  ["段を出してから、「近く」へ替えて戻す", "", async (page) => { await pressMark(page); await pressSeat(page, "near", "近く"); await pressSeat(page, "map", "地図"); }],
  ["幅を広げて戻してから、印を押す", "", async (page) => { await page.setViewportSize(PC); await page.setViewportSize({ width: 390, height: 664 }); await pressMark(page); }],
  ["共有リンクで、答えの段から始まる", `?${KASUKABE}`, async () => {}],
  ["共有リンクで開いて、読み直す", `?${KASUKABE}`, async (page) => { await page.reload({ waitUntil: "domcontentloaded" }); }],
]) CASES.push({
  name: `調べている最中でも、答えが出るまで止まらない（${name}）`,
  path: `/${ll}`, origin: NEXT_BASE, viewport: { width: 390, height: 664 },
  setup: async (page) => {
    page.stop = true; page.pending = [];
    await page.route("**/*.geojson", (r) => (page.stop ? void page.pending.push(r) : r.fallback()));
  },
  async check(page) {
    const stops = async () => { for (let i = 0; i < 100 && !page.pending.length; i++) await page.waitForTimeout(50);
      must(page.pending.length > 0, "地形の返事を止められていない（この検査が何も見ていない）"); };
    await stops();
    await action(page);
    await stops();
    const midway = await page.evaluate(() => ({ heightMode: document.getElementById("app").dataset.tall, text: document.getElementById("gloss").textContent, loading: KonjakuAnswer.MAP.loading }));
    must(midway.heightMode === "hint" && midway.text === midway.loading, `調べている途中の段になっていない（この検査が何も見ていない）: ${JSON.stringify(midway)}`);
    page.stop = false;
    for (const r of page.pending.splice(0)) await r.fallback().catch(() => {});
    await page.waitForFunction(() => document.getElementById("save").checkVisibility() && document.getElementById("gloss").textContent !== KonjakuAnswer.MAP.loading, null, { timeout: 15000 })
      .catch(async () => { throw new Error(`返事が届いたのに、答えと保存が出ない: ${JSON.stringify(await mapState(page))}`); });
    await page.locator("#tall").click();
    must(await page.locator("#deepLink").isVisible(), "説明が上がらない");
    return await page.locator("#gloss").textContent();
  },
});
// ---- 狭い幅の「写真」と「明治期」 ----
//   年代の在る・無いは、確かめる要求（fetch）だけを作り替えて作る。絵は本物。
{
  const moves = (page) => page.addInitScript(() => Object.defineProperty(navigator, "geolocation", { configurable: true,
    value: { getCurrentPosition: (ok) => ok({ coords: { latitude: 35.6536, longitude: 139.9021 } }) } }));
  const isPhotoMode = (u) => /\/xyz\/(ort_|gazo)/.test(u.href), isConfirmation = (r) => r.request().resourceType() === "fetch";
  //   新しい場所の年代が並び直すのは、答えのあと。前の帯に印を付け、並び直したことを 新しい帯 で待つ
  const transition = async (page) => { await page.evaluate(() => { sessionStorage.clear(); for (const b of document.querySelectorAll("#eras .era")) b.dataset.before = "1"; }); await page.click("#here"); await answerCatchesUp(page); };
  //   image は、敷いた写真のタイルの名を、年代のキーに直した物
  const current = (page) => page.evaluate((layers) => ({
    pressItem: [...document.querySelectorAll('#eras .era[aria-pressed="true"]')].map((b) => b.dataset.era).join(),
    inOrder: [...document.querySelectorAll("#eras .era")].map((b) => b.dataset.era),
    image: [...new Set([...document.querySelectorAll('[data-layer="photo"] img')].map((i) => { const layer = i.src.match(/xyz\/([^/]+)/)[1]; return Object.keys(layers).find((key) => layers[key] === layer) ?? layer; }))].join(),
    saidText: document.getElementById("voice").textContent,
    answer: ["gloss", "sub", "glossSrc", "glossNote"].filter((id) => document.getElementById(id).checkVisibility()).join(),
    save: document.getElementById("save").checkVisibility() }), ERA_LAYERS);
  const newBand = (page) => waitFor(page, () => document.querySelector("#eras .era") && !document.querySelector("#eras .era[data-before]"), "動かした先の年代");
  const becomesEra = async (page, id, caseName) => { await newBand(page); await page.waitForFunction(([i, layer]) => document.querySelector('#eras .era[aria-pressed="true"]')?.dataset.era === i
      && document.querySelector('[data-layer="photo"] img')?.src.includes(`/${layer}/`), [id, ERA_LAYERS[id]], { timeout: 15000 })
    .catch(async () => { throw new Error(`${caseName}: ${JSON.stringify(await current(page))}`); }); };

  CASES.push({
    name: "狭い幅の「写真」: 場所を替えても同じ年代、無ければいちばん古い年代を出し、読み上げで年代が分かる",
    path: "/", origin: NEXT_BASE, viewport: SP,
    async setup(page) {
      page.absent = []; await moves(page);
      await page.route(isPhotoMode, (r) => isConfirmation(r) && page.absent.some((key) => r.request().url().includes(`/${ERA_LAYERS[key]}/`)) ? r.fulfill({ status: 404, body: "" }) : r.fallback());
    },
    async check(page) {
      await waitAnswer(page); await waitEras(page); await toPhoto(page);   // 「地図だけ」のまま選んでも、年代は出る
      const first = await current(page);
      must(first.pressItem === first.inOrder[0] && first.image === first.inOrder[0] && !first.save && !first.answer, `場所を選ぶ前の「写真」が、いちばん古い年代だけになっていない: ${JSON.stringify(first)}`);
      // 撮った所の名は画面に出さない。読み上げには残す
      const announcements = [];
      for (const [i, text] of [[1, "空中写真 1945–50（米軍撮影）"], [2, "空中写真 1961–69"], [0, "空中写真 1936–42（陸軍撮影）"], [2, "空中写真 1961–69"]]) {
        await page.locator("#eras .era").nth(i).click();
        must((await current(page)).saidText === text, `読み上げで、年代が分からない: ${(await current(page)).saidText}（要る字 ${text}）`); announcements.push(text);
        must(!/撮影|空中写真 \d|出しています/.test(await page.locator("#card").innerText()), "年代の下に、消したはずの行が出ている");
      }
      const third = first.inOrder[2];
      await transition(page); await becomesEra(page, third, "場所を替えたら、年代が変わった");
      const chosen = await current(page); must(chosen.save && !chosen.answer, `場所を選んだ「写真」が、年代と保存だけになっていない: ${JSON.stringify(chosen)}`);
      must((await mapState(page)).viewLink === "photo", "場所を替えたら、「写真」でなくなった");
      page.absent = [first.inOrder[0], third];
      await page.mouse.click(100, 250);   // 同じ一帯の別の点。確かめ直しで、その年代が無くなる
      await page.evaluate(() => sessionStorage.clear());
      await page.goto(`${NEXT_BASE}/?${TOYOSU}`); page.absent = []; await waitAnswer(page); await toPhoto(page);
      await page.locator(`#eras .era[data-era="${third}"]`).click();
      page.absent = [first.inOrder[0], third];
      await transition(page); await becomesEra(page, first.inOrder[1], "その年代が無い所で、残る中のいちばん古い年代にならない");
      must((await current(page)).saidText === "空中写真 1945–50（米軍撮影）", "替わった年代を、読み上げで言っていない");
      return `${announcements[0]} → 場所を替えても ${third} → 無い所では ${first.inOrder[1]}`;
    },
  });
  CASES.push({
    name: "広い幅の「写真」: 地図を動かしても、選んだ年代の写真のまま",
    path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport: PC,
    // どの場所にも、どの年代も在ることにする。変わったら、写真が無いからではない
    setup: (page) => page.route(isPhotoMode, (r) => r.fulfill({ status: 200, contentType: "image/png", body: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64") })),
    async check(page) {
      await waitAnswer(page); await waitEras(page); await pressSeat(page, "photo", "写真");
      const era = (await current(page)).inOrder[2], href = () => page.evaluate(() => document.getElementById("deepLink").href);
      await page.locator(`#eras .era[data-era="${era}"]`).click(); await becomesEra(page, era, "押した年代にならない");
      const before = await href(), shown = [];
      for (const [dx, dy] of [[-260, 0], [0, 180]]) {
        const from = await href();
        await page.evaluate(() => { for (const b of document.querySelectorAll("#eras .era")) b.dataset.before = "1"; });
        await page.mouse.move(900, 450); await page.mouse.down(); await page.mouse.move(900 + dx, 450 + dy, { steps: 8 }); await page.mouse.up();
        await page.waitForFunction((h) => document.getElementById("deepLink").href !== h, from, { timeout: 15000 }).catch(() => { throw new Error("地図を動かしても、場所が変わらない（この検査が何も見ていない）"); });
        await answerCatchesUp(page); await becomesEra(page, era, "地図を動かしたら、年代が変わった");
        const r = await current(page);
        must(r.pressItem === era && r.image === era && (await mapState(page)).viewLink === "photo", `動かしたあと、ほかの年代が混じる: ${JSON.stringify(r)}`);
        shown.push(era);
      }
      must(await href() !== before, "場所が変わっていない");
      return `${shown.join(" → ")}`;
    },
  });
  for (const [name, answer, slot, inspect, failedCount] of [
    ["1 枚も残っていない所では、「地図」へ移って言い、読み上げにも入る", (r) => r.fulfill({ status: 404, body: "" }), "map,land,meiji,near", "map", 0],
    ["1 枚も読めないときは、席を残して言い、「地図」へ戻すと答えが出る", (r) => r.abort(), "map,land,meiji,photo,near", "photo", null],
  ]) CASES.push({
    name: `狭い幅の「写真」: ${name}`, path: "/", origin: NEXT_BASE, viewport: SP,
    async setup(page) { page.block = false; await moves(page); await page.route(isPhotoMode, (r) => page.block ? answer(r) : r.fallback()); },
    async check(page) {
      await waitAnswer(page); await waitEras(page); await toPhoto(page);
      page.block = true;
      await transition(page);
      const waiting = await page.evaluate((n) => KonjakuWords.photo({ remaining: 0, failedCount: n }).heading, failedCount);
      await page.waitForFunction((t) => [...document.querySelectorAll("#say, #gloss")].some((e) => e.checkVisibility() && e.textContent === t && e.scrollWidth <= e.clientWidth + 1 && e.scrollHeight <= e.clientHeight + 1), waiting, { timeout: 15000 })
        .catch(async () => { throw new Error(`「${waiting}」と、切らずに言わない: ${JSON.stringify(await mapState(page))}`); });
      const r = await mapState(page);
      must(r.slot === slot && r.viewLink === inspect, `席か見かたが違う: ${JSON.stringify(r)}`);
      must(r.announcement === waiting, `読み上げに入っていない: ${r.announcement}`);
      must(await page.locator('[data-layer="photo"] img').count() === 0 && r.save, "前の場所の写真が残っているか、保存が消えた");
      if (inspect === "photo") await pressSeat(page, "map", "地図");
      await page.waitForFunction(() => /^ここは .+ でした$/.test(document.getElementById("gloss").textContent) && document.getElementById("gloss").checkVisibility(), null, { timeout: 5000 })
        .catch(async () => { throw new Error(`「地図」で、その場所の答えが出ない: ${await page.locator("#gloss").textContent()}`); });
      return `「${waiting}」・席 ${r.slot}・地図では「${await page.locator("#gloss").textContent()}」`;
    },
  });
  for (const viewport of [SP, PC]) CASES.push({
    name: `届かなかった写真は、壊れた絵の印も枠も出さず、読めなかったと言う（幅 ${viewport.width}）`, path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport,
    async setup(page) { page.block = () => false; await page.route(isPhotoMode, (r) => !isConfirmation(r) && page.block(r.request().url()) ? r.abort() : r.fallback()); },
    async check(page) {
      await waitAnswer(page); await waitEras(page); await toPhoto(page);
      const countOf = () => page.evaluate(() => { const im = [...document.querySelectorAll('[data-layer="photo"] img')];
        return { doneItem: im.length > 0 && im.every((i) => i.complete), looksBroken: im.filter((i) => i.complete && !i.naturalWidth && i.checkVisibility()).length, actual: im.filter((i) => i.naturalWidth && i.checkVisibility()).length, note: document.getElementById("eraNote").innerText }; });
      const settle = () => page.waitForFunction(() => { const im = [...document.querySelectorAll('[data-layer="photo"] img')]; return im.length && im.every((i) => i.complete); });
      page.block = () => true;
      await page.locator("#eras .era").nth(3).click(); await settle();
      const whole = await countOf();
      must(!whole.looksBroken && !whole.actual && /読み込めませんでした/.test(whole.note), `全部届かないとき: ${JSON.stringify(whole)}`);
      page.block = () => false;
      await page.locator("#eras .era").nth(3).click(); await settle();
      const direct = await countOf();
      must(direct.actual > 0 && !direct.looksBroken && !/読み込めませんでした/.test(direct.note), `押し直して届いたのに、出ていない: ${JSON.stringify(direct)}`);
      let n = 0; page.block = () => n++ % 2 === 0;
      await page.locator("#eras .era").nth(4).click(); await settle();
      const half = await countOf();
      must(half.actual > 0 && !half.looksBroken, `半分だけ届いたとき: ${JSON.stringify(half)}`);
      return `全部 → 「${whole.note}」・押し直すと ${direct.actual} 枚・半分なら ${half.actual} 枚`;
    },
  });

  // 明治期の地図。色と名前は資料のまま。凡例は、映した画素と同じものから数える。
  const isSwale = /\/swale\/16\//;
  const colorOf = (page) => page.evaluate(() => {
    const c = document.querySelector('[data-layer="paint"]'), d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data, count = {}; let fillColor = 0;
    for (let i = 0; i < d.length; i += 4) { if (!d[i + 3]) continue; fillColor++; const k = KonjakuSwale.classify(d[i], d[i + 1], d[i + 2])?.name; if (k) count[k] = (count[k] ?? 0) + 1; }
    return { fillColor, name: Object.keys(count), legend: [...document.querySelectorAll("#legend li:not(.legend__more):not(.legend__miss)")].map((l) => ({
        name: l.innerText.replace("（ここ）", "").replace(/\s/g, ""), color: l.querySelector("i").style.getPropertyValue("--paint").trim().replace(/,\s*/g, ", "), here: l.classList.contains("here") })),
      table: Object.fromEntries(Konjaku.SWALE.map((s) => [s.name, `rgb(${s.rgb.join(", ")})`])),
      missing: document.querySelector("#legend .legend__miss")?.innerText ?? "", heading: document.getElementById("gloss").textContent };
  });
  CASES.push({
    name: "狭い幅の「明治期」: 色も名前も資料のままで、凡例は映した画素と合い、「ここ」が先に来る", path: `/?${KASUKABE}`, origin: NEXT_BASE, viewport: SP,
    async check(page) {
      await waitAnswer(page); await toFormation(page);
      await waitFor(page, () => document.querySelectorAll("#legend li").length > 0, "成り立ちの凡例");
      // 替えたその時に、前の見かたの色の名を残さない
      const direct = await page.evaluate(() => { document.querySelector('.tabs__item[data-mode="meiji"]').click(); return document.getElementById("legend").innerText.trim(); });
      must(!direct, `「明治期」へ替えたのに、「成り立ち」の色の名が残っている: ${direct}`);
      await waitFor(page, () => document.querySelectorAll("#legend li").length > 0, "明治期の凡例");
      const r = await colorOf(page);
      must(r.fillColor > 0 && r.legend.length > 0, `明治期の色が塗られていない: ${JSON.stringify(r.legend)}`);
      for (const l of r.legend) must(r.table[l.name] === l.color && r.name.includes(l.name), `資料に無い名前か色、または映っていない区分が凡例に在る: ${JSON.stringify(l)}`);
      must(r.legend[0].here && r.heading === `ここは ${r.legend[0].name} でした` && !r.missing, `「ここ」が先に無いか、見出しと違う: ${JSON.stringify([r.heading, r.legend[0], r.missing])}`);
      await pressSeat(page, "map", "地図");
      must((await colorOf(page)).fillColor === 0, "「地図」へ戻しても、明治期の色が残っている");
      return `${r.heading}・凡例 ${r.legend.map((l) => l.name).join("、")}`;
    },
  });
  // 読めない・範囲の外・在るが色が付いていない。3 つを混ぜない。点の資料と絵は同じ 1 枚。
  for (const [name, action, reason, hasSeat] of [
    ["読めない", (r) => r.abort(), "unreachable", true],
    ["範囲の外", (r) => r.fulfill({ status: 404, body: "" }), "absent", false],
    ["在るが、色が付いていない", null, "noClass", true],
  ]) CASES.push({
    name: `狭い幅の「明治期」: 「${name}」の字を、ほかの 2 つと混ぜない`, path: `/?${KASUKABE}`, origin: NEXT_BASE, viewport: SP,
    async setup(page) {
      page.block = false; await moves(page);
      const empty = await page.evaluate(() => { const c = document.createElement("canvas"); c.width = c.height = 256; return c.toDataURL("image/png").split(",")[1]; });
      await page.route(isSwale, (r) => !page.block ? r.fallback() : action ? action(r) : r.fulfill({ status: 200, contentType: "image/png", body: Buffer.from(empty, "base64") }));
    },
    async check(page) {
      await waitAnswer(page); await pressSeat(page, "meiji", "明治期");
      page.block = true; await transition(page);
      const text = await page.evaluate((k) => ({ needed: KonjakuAnswer.meijiNone(k, KonjakuAnswer.SOURCE.meiji), all: ["absent", "noClass", "unreachable", "unmatched"].map((x) => KonjakuAnswer.meijiNone(x, KonjakuAnswer.SOURCE.meiji)) }), reason);
      await page.waitForFunction((t) => [...document.querySelectorAll("#say, #gloss")].some((e) => e.checkVisibility() && e.textContent === t), text.needed, { timeout: 15000 })
        .catch(async () => { throw new Error(`「${text.needed}」と言わない: ${JSON.stringify([await mapState(page), (await colorOf(page)).heading])}`); });
      if (!hasSeat) await page.waitForFunction(() => document.querySelector('.tabs__item[data-mode="meiji"]').hidden, null, { timeout: 15000 })
        .catch(() => { throw new Error("範囲の外なのに、「明治期」の席が残っている"); });   // 席は、全部分かってから外す
      const shownMarks = await page.evaluate(() => document.getElementById("app").innerText), r = await mapState(page), c = await colorOf(page);
      must(!text.all.some((t) => t !== text.needed && shownMarks.includes(t)), `ほかの理由の字も出ている: ${shownMarks.slice(0, 200)}`);
      must(r.slot.includes("meiji") === hasSeat && r.viewLink === (hasSeat ? "meiji" : "map"), `席の扱いが違う: ${JSON.stringify(r)}`);
      must(c.fillColor === 0 && c.legend.length === 0, `色が無いのに、塗りか凡例が残っている: ${JSON.stringify(c.legend)}`);
      must(!c.missing, `見出しと同じことを、色の意味でもう一度言っている: ${c.missing}`);
      return `「${text.needed}」・席 ${r.slot}`;
    },
  });
  for (const viewport of [SP, PC]) CASES.push({
    name: `「成り立ち」: いまの道は灰色になり、いまの川は青いまま。「地図」へ戻すと元に戻る（幅 ${viewport.width}）`, path: `/?${KASUKABE}`, origin: NEXT_BASE, viewport,
    async check(page) {
      const readLayers = () => page.evaluate(() => { const base = document.querySelector('[data-layer="base"]'), water = document.querySelector('[data-layer="base-water"]');
        return { base: getComputedStyle(base).filter, paint: getComputedStyle(document.querySelector('[data-layer="paint"]')).filter, waterAboveBase: base.nextElementSibling === water && !!water, water: water && getComputedStyle(water).filter }; });
      await waitAnswer(page); await toFormation(page);
      const land = await readLayers();
      must(land.base === "grayscale(1)" && land.paint === "none", `灰色にする所が違う: ${JSON.stringify(land)}`);
      must(land.waterAboveBase && land.water === "none", `いまの川の青が、地図のすぐ上に出ていない: ${JSON.stringify(land)}`);
      await pressSeat(page, "map", "地図");
      const back = await readLayers();
      must(back.base === "none" && !back.water, `「地図」へ戻しても、元に戻らない: ${JSON.stringify(back)}`);
      return "道は灰色、川は青";
    },
  });
  // どこまで探し、いつ黙るかの計算は test/unit/old-water.test.mjs。ここは、2 行目に見えることと、いまの地図が灰色なこと。
  for (const viewport of [SP, PC]) for (const hasGap of [false, true]) CASES.push({
    name: `「明治期」: 「ここ」に色が無ければ、${hasGap ? "読めない所があるときは、近い水面を言わない" : "いちばん近い昔の水面を 2 行目で言い、いまの地図は灰色になる"}（幅 ${viewport.width}）`,
    path: `/?${KASUKABE}`, origin: NEXT_BASE, viewport,
    async setup(page) {
      // どの 1 枚も、左から 40〜43 画素だけが水面。春日部のこの地点は、左から 33 画素あたり
      const tilePng = await page.evaluate(() => { const c = document.createElement("canvas"); c.width = c.height = 256; const g = c.getContext("2d"); g.fillStyle = "rgb(147,200,254)"; g.fillRect(40, 0, 4, 256); return c.toDataURL("image/png").split(",")[1]; });
      // 切る 1 枚は、「ここ」の西どなり。どちらの幅でも映り、点の答えには使わない。地図は 2 度描かれることがあり、読めなかった 1 枚は読み直すので、何度でも切る
      const [lat, lon] = KASUKABE.split("=")[1].split(",").map(Number), [x, y] = tileNumber(lon, lat, 16);
      const west = `/swale/16/${x - 1}/${y}.png`;
      page.cutCount = 0;
      await page.route(isSwale, (r) => hasGap && r.request().url().endsWith(west) ? (page.cutCount++, r.abort()) : r.fulfill({ status: 200, contentType: "image/png", headers: { "access-control-allow-origin": "*" }, body: Buffer.from(tilePng, "base64") }));
    },
    async check(page) {
      await waitAnswer(page); await page.locator('#modes [data-mode="meiji"]').click();
      await waitFor(page, () => document.querySelectorAll("#legend li").length > 0, "明治期の凡例");
      if (hasGap) {   // 描き直して、同じ 1 枚をもう一度読み損ねても、言わないまま
        const before = page.cutCount;
        await page.setViewportSize({ width: viewport.width, height: viewport.height - 6 });
        await untilCount(page, () => page.cutCount, before + 1); await page.waitForTimeout(300);
        must(before > 0 && page.cutCount > before, `同じ 1 枚を 2 度切れていない（この検査が何も見ていない）: ${before} → ${page.cutCount}`);
      }
      const r = await page.evaluate((ll) => { const [lat, lon] = ll.split("=")[1].split(",").map(Number), x = KonjakuGeo.x(lon, 16) * 256 % 256, styleOf = (s) => getComputedStyle(document.querySelector(s));
        const eastPx = x < 40 ? 40.5 - x : 296.5 - x, westPx = x > 43 ? x - 43.5 : x + 212.5, isEast = eastPx < westPx, m = Math.min(eastPx, westPx) * KonjakuGeo.tileWidthM(lat, 16) / 256;
        return { expected: KonjakuAnswer.oldWaterLine({ bearing: isEast ? "E" : "W", m }), text: document.getElementById("sub").textContent, visible: document.getElementById("sub").checkVisibility(), missNote: !!document.querySelector(".legend__miss"),
          baseFilter: styleOf('[data-layer="base"]').filter, textFilter: styleOf('[data-layer="base-text"]').filter, paintFilter: styleOf('[data-layer="paint"]').filter }; }, KASUKABE);
      must(r.missNote === hasGap, `読めない所の有り無しが、ねらいと違う（この検査が何も見ていない）: ${JSON.stringify(r)}`);
      must(hasGap ? !r.text && !r.visible : r.text === r.expected && r.visible, `近い水面の言い方が違う: ${JSON.stringify(r)}`);
      must(r.baseFilter === "grayscale(1)" && r.textFilter === "grayscale(1)" && r.paintFilter === "none", `灰色にする所が違う: ${JSON.stringify(r)}`);
      await page.locator('#modes [data-mode="map"]').click();
      must(await page.evaluate(() => getComputedStyle(document.querySelector('[data-layer="base"]')).filter) === "none", "「地図」へ戻しても、灰色のまま");
      return r.text || "言わない";
    },
  });
  // 前の場所の向きと距離を、次の場所に残さない
  for (const viewport of [SP, PC]) CASES.push({
    name: `「明治期」: 地図を動かすと、近い昔の水面の 2 行目も動かした先のものになり、水面の上では消える（幅 ${viewport.width}）`,
    path: `/?${KASUKABE}`, origin: NEXT_BASE, viewport,
    async setup(page) {
      // どの 1 枚も、左から 100〜119 画素だけが水面。春日部のこの地点は、左から 33 画素あたり
      const tilePng = await page.evaluate(() => { const c = document.createElement("canvas"); c.width = c.height = 256; const g = c.getContext("2d"); g.fillStyle = "rgb(147,200,254)"; g.fillRect(100, 0, 20, 256); return c.toDataURL("image/png").split(",")[1]; });
      await page.route(isSwale, (r) => r.fulfill({ status: 200, contentType: "image/png", headers: { "access-control-allow-origin": "*" }, body: Buffer.from(tilePng, "base64") }));
    },
    async check(page) {
      await waitAnswer(page); await pressSeat(page, "meiji", "明治期");
      const seen = [];
      const read = async (label, { hasWater, isEast }) => {
        const { lat, lon } = await answerCatchesUp(page);
        const expected = await page.evaluate(([la, lo, east]) => { const x = KonjakuGeo.x(lo, 16) * 256 % 256;
          return KonjakuAnswer.oldWaterLine({ bearing: east ? "E" : "W", m: (east ? 100.5 - x : x - 119.5) * KonjakuGeo.tileWidthM(la, 16) / 256 }); }, [lat, lon, isEast]);
        const look = () => page.evaluate(() => { const s = document.getElementById("sub"); return { head: document.getElementById("gloss").textContent, sub: s.checkVisibility() ? s.textContent : "" }; });
        const isRight = (r) => hasWater ? /河川・湖沼・海面/.test(r.head) && r.sub === "" : r.sub === expected;
        let r = await look();
        for (let i = 0; i < 60 && !isRight(r); i++) { await page.waitForTimeout(100); r = await look(); }
        must(isRight(r), `${label}: 2 行目が、いまの場所のものでない（正しくは「${hasWater ? "" : expected}」）: ${JSON.stringify(r)}`);
        seen.push(r.sub || "言わない");
      };
      // 地図を右へ引くと、場所は西へ動く。押した点が地図の上に残る幅で引く
      const dragBy = async (dx) => {
        const { px } = await belowMark(page), x = viewport === PC ? 900 : 180, y = viewport === PC ? 300 : 150;
        await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + dx, y, { steps: 8 }); await page.waitForTimeout(150); await page.mouse.up();
        must(Math.abs((await belowMark(page)).px - px) > Math.abs(dx) / 2, "地図が動いていない（この検査が何も見ていない）");
      };
      await read("初め", { hasWater: false, isEast: true });
      await dragBy(85); await read("西へ動かした", { hasWater: false, isEast: false });
      await dragBy(95); await read("水面の上へ動かした", { hasWater: true });
      await dragBy(-60); await read("水面から離れた", { hasWater: false, isEast: false });
      must(new Set(seen).size === 4, `どこでも同じことを言っている（この検査が何も見ていない）: ${seen.join(" ／ ")}`);
      return seen.join(" → ");
    },
  });
  CASES.push({
    name: "狭い幅の「明治期」: 一部だけ読めないとき、色の意味の中で言い、答えはそのまま", path: `/?${KASUKABE}`, origin: NEXT_BASE, viewport: SP,
    async setup(page) { page.block = false; await page.route(isSwale, (r) => page.block ? r.abort() : r.fallback()); },
    async check(page) {
      await waitAnswer(page); page.block = true;   // 足元の 1 枚は、もう読めている
      await pressSeat(page, "meiji", "明治期");
      const needed = await page.evaluate(() => KonjakuAnswer.meijiGapNote(1));
      await waitFor(page, () => document.querySelector("#legend .legend__miss")?.checkVisibility(), "読めない所の断り");
      const r = await colorOf(page);
      must(r.missing === needed && r.fillColor > 0 && r.legend[0]?.here && /^ここは .+ でした$/.test(r.heading), `読めた所と読めない所の言い分けが違う: ${JSON.stringify([r.missing, r.legend, r.heading])}`);
      return `「${r.heading}」と「${r.missing}」`;
    },
  });
  CASES.push({
    name: "狭い幅の「明治期」: 一部を読めなくても、字 200% の小さい画面で、答えと断りの両方が見える", path: `/?${KASUKABE}`, origin: NEXT_BASE, viewport: { width: 320, height: 640 },
    async setup(page) { page.block = false; await page.route(isSwale, (r) => page.block ? r.abort() : r.fallback()); },
    async check(page) {
      await (await page.context().newCDPSession(page)).send("Page.setFontSizes", { fontSizes: { standard: 32, fixed: 26 } });
      await page.reload(); await waitAnswer(page); page.block = true;
      await pressSeat(page, "meiji", "明治期");
      await waitFor(page, () => document.querySelector("#legend .legend__miss")?.checkVisibility(), "読めない所の断り");
      await page.waitForTimeout(300);
      const r = await page.evaluate(() => {
        const boxOf = (s) => document.querySelector(s).getBoundingClientRect(), answerTexts = boxOf("#gloss"), noteItem = boxOf("#legend .legend__miss"), sheet = boxOf("#card"), band = boxOf(".tabs"), field = boxOf("#bar");
        return { answerBottom: answerTexts.bottom - Math.min(band.top, sheet.bottom), answerTop: sheet.top - answerTexts.top, noteTop: field.bottom - noteItem.top, noteBottom: noteItem.bottom - sheet.top };
      });
      must(Object.values(r).every((v) => v <= 1), `答えか断りが、隠れているか切れている: ${JSON.stringify(r)}`);
      return "答えと断りの両方";
    },
  });
}
for (const [width, height, fontScale] of [[320, 640, 1], [390, 664, 1], [390, 844, 1.25]])
for (const [spot, ll] of [["豊洲", TOYOSU], ["軽井沢", "ll=36.3418,138.6353"]]) CASES.push({
  name: `くわしい説明を上げても、保存が見えたままで、説明は最後まで読める（${spot}・${width}px${fontScale > 1 ? "・字 125%" : ""}）`,
  path: `/?${ll}`, origin: NEXT_BASE, viewport: { width: width, height: height },
  async check(page) {
    if (fontScale > 1) await page.evaluate((b) => { document.documentElement.style.fontSize = `${b * 100}%`; }, fontScale);
    await waitAnswer(page); await waitEras(page);
    const actual = [];
    for (const inspect of ["地図", "成り立ち"]) {
      if (inspect === "成り立ち") { await toFormation(page); await waitFor(page, () => document.querySelectorAll("#legend li").length > 1, "凡例"); }
      await openPage(page);
      const r = await page.evaluate(() => {
        const band = document.querySelector(".tabs").getBoundingClientRect().top, offenders = [];
        const f = document.getElementById("card"), frameBox = f.getBoundingClientRect();
        const pressable = (id) => {
          const e = document.getElementById(id), b = e.getBoundingClientRect();
          if (b.bottom > band || b.height < 44) offenders.push(`${id} が帯に隠れるか縮んでいる（下端 ${b.bottom | 0} ／ 帯 ${band | 0}）`);
          if (!e.contains(document.elementFromPoint(b.x + b.width / 2, b.bottom - 3))) offenders.push(`${id} の下のほうが押せない`);
        };
        pressable("save"); document.getElementById("deepLink").scrollIntoView({ block: "center" }); pressable("deepLink");
        f.scrollTop = f.scrollHeight; pressable("save");
        const end = [...f.querySelectorAll(".era, .story p, #share")].filter((e) => e.checkVisibility()).pop()?.getBoundingClientRect();
        if (!end || end.bottom > frameBox.bottom + 1) offenders.push("続きの最後まで送れない");
        f.scrollTop = 0;
        return { offenders, frameBox: Math.round(frameBox.height) };
      });
      must(!r.offenders.length, `${inspect}: ${r.offenders.join("・")}`);
      actual.push(`${inspect} ${r.frameBox}px`);
    }
    return `続きの窓 ${actual.join("・")}`;
  },
});
for (const [width, fontScale] of [[320, 1], [390, 1.25], [320, 2], [390, 2]]) CASES.push({
  name: `見出しの「でした」を途中で折り返さず、横にもはみ出さない（${width}px・字 ${fontScale * 100}%）`,
  path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport: { width: width, height: 740 },
  async check(page) {
    await page.evaluate((b) => { document.documentElement.style.fontSize = `${b * 100}%`; }, fontScale);
    await waitAnswer(page);
    const r = await page.evaluate(() => {
      const g = document.getElementById("gloss"), text = g.textContent, w = document.createTreeWalker(g, NodeFilter.SHOW_TEXT);
      const top = [];   // 「でした」の 3 文字が、それぞれどの高さに在るか
      for (let n, i = 0; (n = w.nextNode()); i += n.length) for (let k = 0; k < n.length; k++) if (i + k >= text.length - 3) {
        const q = document.createRange(); q.setStart(n, k); q.setEnd(n, k + 1); top.push(Math.round(q.getBoundingClientRect().top));
      }
      return { text, top, overflows: g.scrollWidth > g.clientWidth || document.documentElement.scrollWidth > innerWidth };
    });
    must(/でした$/.test(r.text), `見出しが「でした」で終わっていない（この検査が何も見ていない）: ${r.text}`);
    must(r.top.length === 3 && new Set(r.top).size === 1, `「でした」が途中で折れている: ${r.top.join()}`);
    must(!r.overflows, "見出しか画面が、横にはみ出している");
    return r.text;
  },
});
CASES.push({
  name: "「ここ」の印は、地図の色の上に出て、押しは受けない",
  path: "/?ll=36.3418,138.6353", origin: NEXT_BASE, viewport: SP,
  async check(page) {
    await waitAnswer(page);
    const colorOf = async () => {   // 印の真ん中 6px 四方の絵
      const b = await page.locator(".me").boundingBox();
      return page.screenshot({ clip: { x: Math.round(b.x + b.width / 2) - 3, y: Math.round(b.y + b.height / 2) - 3, width: 6, height: 6 } });
    };
    const before = await colorOf();
    await toFormation(page);
    await waitFor(page, () => { const c = document.querySelector('[data-layer="paint"]');
      return c.getContext("2d").getImageData(0, 0, c.width, c.height).data.some((v, i) => i % 4 === 3 && v > 0); }, "地形分類の色");
    await page.waitForTimeout(500);
    must(before.equals(await colorOf()), "地図に色を付けたら、印の色が変わった（色の下に沈んでいる）");
    must(await page.evaluate(() => [".me", ".me-label"].every((s) => getComputedStyle(document.querySelector(s)).pointerEvents === "none")),
      "印が、地図への押しを受けている");
    return "色を付ける前と後で、印の色が同じ";
  },
});

// 端末の字の大きさを替えて見る。rem の幅や高さの境も、字と一緒に動く（html の fontSize を替えるだけでは動かない）。
const changeText = async (fontScale, viewport, inspect) => {
  const { chromium } = await import("playwright");
  const b = await chromium.launch({ args: [`--blink-settings=defaultFontSize=${16 * fontScale}`] });
  try {
    const p = await b.newPage({ viewport, serviceWorkers: "block" }), exceptions = [];
    p.on("pageerror", (e) => exceptions.push(String(e).slice(0, 160)));
    await p.route("**/api/**", (r) => r.fulfill({ status: 204, body: "" }));
    const output = await inspect(p);
    must(!exceptions.length, `画面のエラー: ${exceptions.join("・")}`);
    return output;
  } finally { await b.close(); }
};
for (const [width, height, fontScale] of [[390, 664, 1], [320, 568, 1.5], [390, 664, 2], [320, 568, 2], [667, 375, 1], [320, 480, 1]]) CASES.push({
  name: `どの状態でも、選ぶ点は「ここ」の印の下・出典と検索欄と現在地は画面の中・保存は押せる（${width}×${height}・字 ${fontScale * 100}%）`,
  path: "/about", origin: NEXT_BASE, viewport: SP,
  check: () => changeText(fontScale, { width: width, height: height }, async (page) => {
    await page.goto(`${NEXT_BASE}/?ll=36.3418,138.6353`, { waitUntil: "domcontentloaded" });
    await waitAnswer(page);
    const seen = [];
    const inspect = async (caseName) => {
      await page.waitForTimeout(400);   // 大きさが変わったあとの測り直しは、次の描画で走る
      const point = await belowMark(page), answerTexts = await answerPlace(page);
      must(isSamePlace(point, answerTexts), `${caseName}: 印の下と、答えの場所が違う（${JSON.stringify(point)} ／ ${JSON.stringify(answerTexts)}）`);
      const r = await page.evaluate((exclude) => {
        const offenders = [], boxOf = (s) => document.querySelector(s).getBoundingClientRect(), band = boxOf(".tabs").top;
        const fits = (name, s) => { const b = boxOf(s); if (b.left < -1 || b.right > innerWidth + 1 || b.top < -1 || b.bottom > band + 1 || b.width < 20) offenders.push(`${name}が画面から出る`); };
        const pressable = (name, s) => { const e = document.querySelector(s), b = e.getBoundingClientRect();
          if (!e.contains(document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2))) offenders.push(`${name}が押せない`); };
        fits("出典", ".attrib__btn"); pressable("出典", ".attrib__btn"); pressable("保存", "#save");
        const field = getComputedStyle(document.getElementById("bar")).visibility !== "hidden";
        if (field) { fits("検索欄", "#q"); fits("現在地", "#here"); pressable("現在地", "#here"); }
        // 印が、上に載るものの裏に入らない。いちばん小さい画面で字 200% の答えの段だけは、答えを優先して見ない
        const mark = boxOf(".me"), overlapCount = (b, ofMark = mark) => ofMark.left < b.right && b.left < ofMark.right && ofMark.top < b.bottom - 1 && b.top < ofMark.bottom - 1;
        if (!(exclude && document.getElementById("app").dataset.tall !== "more"))
          for (const [name, s] of [["検索欄", "#q"], ["答え", "#card"], ["色の意味", "#legend"], ["出典", ".attrib__btn"]])
            if ((s !== "#q" || field) && document.querySelector(s).checkVisibility() && overlapCount(boxOf(s))) offenders.push(`「ここ」の印が、${name}の裏に入る`);
        const label = document.querySelector(".me-label");
        if (!exclude && field && !document.getElementById("did").checkVisibility() && label.checkVisibility() && overlapCount(boxOf("#q"), label.getBoundingClientRect())) offenders.push("「ここ」の札が、検索欄の裏に入る");
        if (document.documentElement.scrollWidth > innerWidth) offenders.push("横にはみ出す");
        return { offenders, field };
      }, width === 320 && fontScale === 2);
      must(!r.offenders.length, `${caseName}: ${r.offenders.join("・")}`);
      seen.push(`${caseName}${r.field ? "" : "（検索欄なし）"}`);
      return r;
    };
    await inspect("地図");
    await page.locator("#tall").click(); await inspect("地図の説明");
    await page.locator("#tall").click(); must((await inspect("下ろした")).field, "説明を下ろしても、検索欄が戻らない");
    await toFormation(page); await inspect("成り立ち");
    await page.locator("#tall").click(); await inspect("成り立ちの説明");
    // キーボードが検索欄に在るあいだは、隠さない
    await page.locator("#tall").click(); await page.locator("#q").focus();
    await page.evaluate(() => document.getElementById("tall").dispatchEvent(new MouseEvent("click", { bubbles: true })));
    await page.waitForTimeout(400);
    must(await page.evaluate(() => document.activeElement.id === "q" && document.getElementById("q").checkVisibility({ visibilityProperty: true })), "字を打っている検索欄が、隠れたか、外れた");
    // 保存した直後の 1 行が出ると、地図の見える所がいちばん狭くなる。札は譲るが、印（丸）は隠さない
    await page.evaluate(() => { document.activeElement.blur(); document.querySelector('.tabs__item[data-mode="map"]').click(); });
    if (await page.evaluate(() => document.getElementById("app").dataset.tall === "more")) await page.locator("#tall").click();
    await page.locator("#save").click(); await waitForWrite(page);
    must(await page.locator("#did").isVisible(), "保存した直後の 1 行が出ていない（この検査が何も見ていない）");
    await inspect("保存した直後");
    return seen.join("・");
  }),
});
// 待つ間に見かたが替わったら、遅れて届いた明治期の絵は捨てる。塗りと凡例の、どちらにも混ぜない。
CASES.push({
  name: "狭い幅の「明治期」: 届く前に「成り立ち」へ替えたら、遅れて届いた明治期の色も凡例も出さない", path: `/?${KASUKABE}`, origin: NEXT_BASE, viewport: SP,
  async setup(page) {
    page.stop = false; page.pending = [];
    const image = await page.evaluate(() => { const c = document.createElement("canvas"), g = c.getContext("2d"); c.width = c.height = 256;
      g.fillStyle = "rgb(254, 227, 200)"; g.fillRect(0, 0, 256, 256); return c.toDataURL("image/png").split(",")[1]; });   // 一面の「砂礫地」
    page.respondWith = (r) => r.fulfill({ status: 200, contentType: "image/png", headers: { "access-control-allow-origin": "*" }, body: Buffer.from(image, "base64") });
    await page.route(/\/swale\/16\//, (r) => page.stop ? void page.pending.push(r) : r.fallback());
  },
  async check(page) {
    await waitAnswer(page); page.stop = true;   // 足元の 1 枚は、もう読めている。まわりを止める
    await pressSeat(page, "meiji", "明治期");
    for (let i = 0; i < 100 && !page.pending.length; i++) await page.waitForTimeout(50);
    await pressSeat(page, "land", "成り立ち");
    await waitFor(page, () => document.querySelectorAll("#legend li").length > 0, "成り立ちの凡例");
    // 塗り直しが落ち着くまで待つ。途中だと、遅れて届いた色が塗り直しで消えて、見えない
    await page.waitForFunction(() => { const c = document.querySelector('[data-layer="paint"]'), now = c.toDataURL();
      const w = globalThis.__fills ??= { before: "", same: 0 }; w.same = now === w.before ? w.same + 1 : 0; w.before = now; return w.same >= 10; });
    const inspect = () => page.evaluate(() => { const c = document.querySelector('[data-layer="paint"]'), d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data; let sand = 0;
      for (let i = 0; i < d.length; i += 4) if (d[i] === 254 && d[i + 1] === 227 && d[i + 2] === 200 && d[i + 3] === 255) sand++;
      return { sand, legend: document.getElementById("legend").innerText.trim() }; });
    const before = await inspect();
    // 凡例は、一度でも書き換わったら控える。書き換わると段の高さが変わり、塗り直しがすぐ元へ戻してしまう
    await page.evaluate(() => { const e = document.getElementById("legend"), cacheItem = globalThis.__legend = [];
      new MutationObserver(() => cacheItem.push(e.innerText.trim())).observe(e, { childList: true, subtree: true, characterData: true }); });
    page.stop = false;
    const bundle = page.pending.splice(0), tileImages = bundle.map((r) => r.request().url().match(/swale\/16\/(\d+)\/(\d+)/).slice(1).map(Number));
    must(bundle.length > 0 && !before.sand && before.legend, `明治期の絵を止められていない（この検査が何も見ていない）: ${bundle.length} 枚 ${JSON.stringify(before)}`);
    for (const r of bundle) await page.respondWith(r);
    await defineReadLandCoverTile(page);
    // 画面と同じ 1 枚を、同じ口で待つ。画面の続きが先に走るので、ここまで来れば、捨てたか塗ったかが決まっている
    const arrivalItem = await page.evaluate(async (tileCount) => { const t = await Promise.all(tileCount.map(([x, y]) => globalThis.readLandCoverTile(x, y)));
      await new Promise((f) => setTimeout(f)); return t.filter((x) => x.state === Konjaku.STATE.OK).length; }, tileImages);
    must(arrivalItem === bundle.length, `止めた絵が届いていない（この検査が何も見ていない）: ${arrivalItem} / ${bundle.length} 枚`);
    const after = await inspect(), differing = [...await page.evaluate(() => globalThis.__legend), after.legend].filter((t) => t !== before.legend);
    must(!after.sand, `「成り立ち」の地図に、遅れて届いた明治期の色が ${after.sand} 画素混ざった`);
    must(!differing.length, `「成り立ち」の凡例が、遅れて届いた明治期で書き換わった: 「${before.legend}」→「${differing[0]}」`);
    return `遅れて届いた ${bundle.length} 枚を捨てた`;
  },
});
CASES.push({
  name: "途中で切ると意味が変わる見出しは、答えの段でも切らずに全部出す。ほかは 2 行まで",
  path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport: { width: 320, height: 640 },
  async check(page) {
    await waitAnswer(page);
    const r = await page.evaluate(() => {
      const g = document.getElementById("gloss"), K = window.KonjakuWords, output = { all: 0, cut: 0, offenders: [] };
      for (const name of Object.keys(K.GROUND_GLOSS)) {
        const canTruncate = K.glossCuttable(name);
        g.textContent = `ここは ${name}（${K.GROUND_GLOSS[name]}）`; g.classList.toggle("ans--cut", canTruncate);
        const row = Math.round(g.clientHeight / parseFloat(getComputedStyle(g).lineHeight)), hiddenPart = g.scrollHeight > g.clientHeight + 1 || getComputedStyle(g).webkitLineClamp !== "none";   // 字が大きいと切れる形も、切れたとみなす
        if (canTruncate ? row > 2 : hiddenPart) output.offenders.push(`${name}（${row} 行${hiddenPart ? "・切れた" : ""}）`);
        output[canTruncate ? "cut" : "all"]++;
      }
      return output;
    });
    must(r.all > 0 && r.cut > 0, `見る見出しが無い（この検査が何も見ていない）: ${JSON.stringify(r)}`);
    must(!r.offenders.length, r.offenders.join("・"));
    return `切らない ${r.all}・2 行まで ${r.cut}`;
  },
});

// ---- 続けて 2 回押しても、1 回と同じ ----
//   間隔と近さの見分けは test/unit/tap.test.mjs。ここは、地図が 1 回だけ動き、1 回だけ調べること。
//   1 回目で動いてきた「近く」の番号を押さないことは near-mode.mjs。
//   狭い幅では、1 回目で板が上がる。2 回目が、地図に当たる所（別の場所へ行く）と、板を開くボタンに当たる所の、両方で見る。
//   場所の無い URL から始める。場所つきで開くと、狭い幅では初めから板が出ている
for (const viewport of [SP, PC]) for (const finger of viewport === SP ? [true, false] : [false]) CASES.push({
  name: `地図を続けて 2 回押しても、1 回と同じ所へ行き、調べるのも 1 回（幅 ${viewport.width}・${finger ? "指" : "マウス"}）`,
  path: "/", origin: NEXT_BASE, viewport, hasTouch: finger,
  async setup(page) { page.searched = 0;
    if (finger) await withMotion(page);   // 2 回目が、すべる途中に当たる形も見る
    page.on("request", (q) => { if (/\/api\/events$/.test(q.url()) && JSON.parse(q.postData() ?? "{}").event_type === "map_opened") page.searched++; }); },
  async check(page) {
    await waitAnswer(page);
    const spot = () => page.evaluate(() => { const v = JSON.parse(sessionStorage.getItem("konjaku-place-v1") ?? "null"); return v && `${v.lat.toFixed(6)},${v.lon.toFixed(6)}`; });
    // 「ここ」のななめ下。指は近くのボタンに吸われるので、上下左右も空いている所
    const gap = (dx, dy, end = 24) => page.evaluate(([dx, dy, end]) => { const p = document.querySelector(".me").getBoundingClientRect(), m = document.getElementById("map").getBoundingClientRect();
      const x = p.x + p.width / 2 + dx, ground = (x, y) => { const e = document.elementFromPoint(x, y); return !!e?.closest("#map") && !e.closest("button,details,a"); };
      for (let y = Math.max(m.top, Math.min(m.bottom, p.y + dy)), side = Math.sign(dy); (y - p.y) * side > 40; y -= 5 * side) if ([[0, 0], [end, 0], [-end, 0], [0, end], [0, -end]].every(([a, b]) => ground(x + a, y + b))) return { x, y };
      return null; }, [dx, dy, end]);
    const point = viewport === PC ? await gap(-60, 120) : await gap(-120, -260);
    must(point, "地図に、押せる所が無い（この検査が何も見ていない）");
    const click = (x, y) => (finger ? page.touchscreen.tap(x, y) : page.mouse.click(x, y));
    const settle = async (n, caseName) => { await answerCatchesUp(page); await waitAnswer(page);
      for (const lastPoints = Date.now() + 10000; page.searched < n && Date.now() < lastPoints;) await page.waitForTimeout(50);
      must(page.searched === n, `${caseName}: ${page.searched} 回調べた（${n} 回のはず）`); return spot(); };
    await settle(1, "開いた");
    const reopen = async () => { await page.evaluate(() => sessionStorage.clear()); page.searched = 0; await page.goto(`${NEXT_BASE}/`); await waitAnswer(page); await settle(1, "開き直した"); };
    await click(point.x, point.y); const once = await settle(2, "1 回押した");
    // 2 回目が当たるもの。地図でなければ、見分けが無くても何も起きず、この検査は何も見ない
    const isMapAt = (x, y) => page.evaluate(([x, y]) => { const e = document.elementFromPoint(x, y); return !!e?.closest("#map") && !e.closest("button,details,a"); }, [x, y]);
    const sheetLevel = () => page.evaluate(() => document.getElementById("app").dataset.tall);
    must(await isMapAt(point.x + 4, point.y + 3), "2 回目が、地図に当たらない（この検査が何も見ていない）");
    const levelAfterOne = await sheetLevel(), button = await page.evaluate(() => { const r = document.getElementById("tall").getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
    // 元の所へ戻し、同じ所を続けて 2 回。どちらも同じ所に着く
    await reopen();
    await pressTwice(page, [point.x, point.y], [point.x + 4, point.y + 3], { isFinger: finger });
    const twice = await settle(2, "続けて 2 回押した");
    must(twice === once, `続けて 2 回押すと、1 回と違う所へ行く: ${once} → ${twice}`);
    if (viewport !== PC) {
      await reopen();
      const { x, y } = button;
      must(await isMapAt(x, y), "板が上がる前の、ボタンの所が、地図でない（この検査が何も見ていない）");
      // ボタンが指の下へ来るのを待って、続けて押す
      await page.evaluate(() => { window.presses = []; addEventListener("pointerdown", (e) => presses.push({ t: e.timeStamp, onButton: !!e.target.closest("#tall") }), true); });
      await pressTwice(page, [x, y], [x, y], { isFinger: finger, waitBetween: () => page.waitForFunction(([x, y]) => document.elementFromPoint(x, y)?.closest("#tall"), [x, y], { timeout: 3000 }).catch(() => {}) });
      const [first, second] = await page.evaluate(() => presses);
      must(second.onButton && second.t - first.t < 500, `2 回目が、続けてボタンに当たっていない（この検査が何も見ていない）: ${Math.round(second.t - first.t)}ms`);
      await settle(2, "上がってくるボタンの所を続けて 2 回押した");
      const level = await sheetLevel();
      must(level === levelAfterOne, `続けて 2 回押したら、2 回目で板が開いた: ${levelAfterOne} → ${level}`);
    }
    // 離れた所は、ふつうに受ける
    const b = await gap(100, 80); must(b, "離れた所に、押せる所が無い（この検査が何も見ていない）");
    await click(b.x, b.y); must(await settle(3, "離れた所を押した") !== twice, "離れた所を押しても、動かない");
    return `${once}・1 回ずつ`;
  },
});

// ---- 押した所へ、すべって着く ----
//   すべる速さは test/unit/tap.test.mjs。ここは時計を止めて、途中と着いた所を見る（本物の 0.2 秒は、器の速さで揺れる）
const holdClock = (page) => page.addInitScript(() => {
  const genuine = performance.now.bind(performance), pending = new Map(); let number = 0, stopItem = null;
  window.timer = { stop() { stopItem = genuine(); }, advance(ms) { stopItem += ms; const f = [...pending.values()]; pending.clear(); f.forEach((g) => g(stopItem)); },
    move() { stopItem = null; for (const g of pending.values()) raf(g); pending.clear(); } };   // 出るのを待つ道具も同じ時計で動くので、待つ前に戻す
  performance.now = () => stopItem ?? genuine();
  const raf = requestAnimationFrame.bind(window), caf = cancelAnimationFrame.bind(window);
  window.requestAnimationFrame = (g) => (stopItem === null ? raf(g) : (pending.set(--number, g), number));
  window.cancelAnimationFrame = (n) => { if (!pending.delete(n)) caf(n); };
});
for (const reduce of [false, true]) CASES.push({
  name: `地面を押すと、${reduce ? "「動きを減らす」設定ではすぐ移る" : "すべって着き、途中で触ると止まって指に従う"}。調べるのは着いた所の 1 回だけ`,
  path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport: PC,
  async setup(page) { await holdClock(page); await page.emulateMedia({ reducedMotion: reduce ? "reduce" : "no-preference" }); page.searched = 0;
    page.on("request", (q) => { if (/\/api\/events$/.test(q.url()) && JSON.parse(q.postData() ?? "{}").event_type === "map_opened") page.searched++; }); },
  async check(page) {
    await waitAnswer(page);
    // 地図の絵 1 枚の動きで、地面がどれだけ動いたかを測る
    const putMark = () => page.evaluate(() => { const m = document.querySelector(".me").getBoundingClientRect();
      window.image = [...document.querySelectorAll('[data-layer="base"] :is([data-tile], img)')].map((e) => ({ e, r: e.getBoundingClientRect() })).sort((a, b) => Math.hypot(a.r.x + a.r.width / 2 - m.x, a.r.y + a.r.height / 2 - m.y) - Math.hypot(b.r.x + b.r.width / 2 - m.x, b.r.y + b.r.height / 2 - m.y))[0]; });
    const moved = () => page.evaluate(() => { const r = image.e.getBoundingClientRect(); return image.e.isConnected ? [r.x - image.r.x, r.y - image.r.y].map(Math.round) : null; });
    const stop = () => page.evaluate(() => timer.stop()), move = () => page.evaluate(() => timer.move());
    const advance = (ms) => page.evaluate((ms) => timer.advance(ms), ms), isNear = (a, b) => a && Math.hypot(a[0] - b[0], a[1] - b[1]) <= 2;
    const p = await page.evaluate(() => { const r = document.querySelector(".me").getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
    const countOf = async (n, caseName) => { for (const lastPoints = Date.now() + 10000; page.searched < n && Date.now() < lastPoints;) await page.waitForTimeout(50); must(page.searched === n, `${caseName}: ${page.searched} 回調べた（${n} 回のはず）`); };
    await countOf(1, "開いた"); await putMark(); await stop();
    await page.mouse.click(p.x - 100, p.y + 60);
    if (reduce) { const d = await moved(); must(isNear(d, [100, -60]), `すぐ移っていない: ${d}`); await countOf(2, "押した"); return "すぐ移る"; }
    must(isNear(await moved(), [0, 0]), `押したとたんに移った: ${await moved()}`);
    await advance(60); const loading = await moved();
    must(loading && loading[0] > 10 && loading[0] < 90, `途中の所に居ない: ${loading}`);
    // 途中で触ると止まり、引いた分だけ動く
    await page.mouse.move(p.x + 150, p.y + 100); await page.mouse.down(); await advance(60);
    must(isNear(await moved(), loading), `触っても止まらない: ${loading} → ${await moved()}`);
    await page.mouse.move(p.x + 180, p.y + 100, { steps: 3 }); await page.mouse.up(); await advance(300);
    must(isNear(await moved(), [loading[0] + 30, loading[1]]), `指に従っていない: ${loading} から 30px 引いて ${await moved()}`);
    await move(); await answerCatchesUp(page); await countOf(2, "途中で引いた");
    // 途中で触らなければ、押した所に着く
    await putMark(); await stop(); await page.mouse.click(p.x - 100, p.y + 60); await advance(60); await advance(200);
    must(isNear(await moved(), [100, -60]), `押した所に着いていない: ${await moved()}`);
    await move(); await answerCatchesUp(page); await countOf(3, "押して着いた");
    return `途中 ${loading}`;
  },
});

// ---- マウスで引いた分だけ、地図が動く（hidetzu/konjaku#501） ----
//   層が押しを受けると、ブラウザが絵のドラッグとして取り上げ、途中で止まる。上に空の層が在って、隠れていただけだった。
for (const viewport of [SP, PC]) for (const photo of [false, true]) CASES.push({
  name: `幅 ${viewport.width}: マウスで 60px 引くと、${photo ? "写真" : "地図"}が 60px 動く`,
  path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport,
  async check(page) {
    await waitAnswer(page); await waitEras(page);
    if (photo) { await toPhoto(page); await page.locator(".era").first().click(); }
    const image = photo ? '[data-layer="photo"] img' : '[data-layer="base"] :is([data-tile], img)';
    await page.locator(image).first().waitFor({ state: "attached" });
    await waitFor(page, () => [...document.querySelectorAll('[data-layer="base"] :is([data-tile], img)')].some((e) => e.dataset.state === "ok" || e.naturalWidth)
      && [...document.querySelectorAll('[data-layer="photo"]:not([hidden])')].every((e) => [...e.querySelectorAll("img")].some((i) => i.complete && i.naturalWidth)), "絵が届くこと");
    const r = await page.evaluate((n) => {
      globalThis.__fetched = 0; addEventListener("dragstart", () => { globalThis.__fetched++; }, true);
      // 何も重なっていない、地図だけの点を探す
      const m = document.getElementById("map"), b = m.getBoundingClientRect();
      for (let y = b.top + 90; y < b.bottom - 90; y += 15) for (let x = b.left + 90; x < b.right - 90; x += 15)
        if ([[0, 0], [-60, 0]].every(([dx]) => m.contains(document.elementFromPoint(x + dx, y)) && !document.elementFromPoint(x + dx, y).closest("button"))) {
          const im = document.querySelector(n); globalThis.__images = im;
          return { x, y, left: im.getBoundingClientRect().left, layerCount: document.querySelectorAll("#map > .layer").length };
        }
      return null;
    }, image);
    must(r, "引ける点が見つからない（この検査は何も見ていない）");
    must(r.layerCount === 3, `絵の層が ${r.layerCount} 枚ある（下地・写真・下地の字の 3 枚のはず）`);
    await page.mouse.move(r.x, r.y); await page.mouse.down();
    await page.mouse.move(r.x - 60, r.y, { steps: 12 });
    const after = await page.evaluate(() => ({ left: globalThis.__images.getBoundingClientRect().left, wasFetched: globalThis.__fetched }));
    await page.mouse.up();
    must(after.wasFetched === 0, "ブラウザが、絵のドラッグとして取り上げた");
    must(Math.abs(after.left - r.left + 60) <= 1, `60px 引いて、${Math.round(r.left - after.left)}px しか動いていない`);
    return "60px 引いて 60px";
  },
});
