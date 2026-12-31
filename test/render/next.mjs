// 実描画 — v0.1.0（`public-next/`）。
//
// ⚠ **この suite だけを回せる**: `node test/render.mjs --suite=next`
// ⚠ **β とは別の Worker なので、⚠ 別のサーバに立てている**（`origin: NEXT_BASE`）。
//
// ⚠ **なぜ要るか**（2026-08-29）。⚠ **1 日で 2 件、⚠ 静的検査が緑のまま通した**:
//
//     ⚠ **写真の全面に、⚠ 前に塗った地形分類の青が乗っていた**
//       ⚠ 描くのをやめただけで、⚠ canvas が前の絵を持ったままだった
//     ⚠ **地理院タイルの出典が、⚠ 1 つも出ていなかった**
//       ⚠ 地図を手で組んでいるので、⚠ MapLibre の帰属表示が付いてこない
//
//   ⚠ **どちらも字を見る検査では見つからない。**⚠ **絵か、⚠ 実際の寸法でしか出ない。**
//
// ⚠ **道具は `test/render/lib.mjs` の 1 か所**（⚠ ここで持ち直さない）。

import { crc32, deflateSync } from "node:zlib";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { NEXT_BASE, must, holdTimeouts, expireTimeouts, watchTime, passTime, runInSteps, installFake, askLand, replyLandEdge, defineReadLandCoverTile, withMotion, ERA_LAYERS, pressTwice } from "./lib.mjs";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
// ⚠ **合言葉の口は、⚠ 本物を呼ぶ**（⚠ 偽なのは D1 だけ）。
//   ⚠ **静的に読む。**⚠ **動的に読むと、⚠ `render-scope` が「読んでいない」と見なし、
//   ⚠ この 2 つを触っても実描画が回らない**（2026-08-30 に踏んだ）。
import { fakeDb } from "../handoff-fake-d1.mjs";
import { metersPerPixel, placeAt, shiftPlace, tileNumber, tilePosition } from "../map-math.mjs";
import WORKER_NEXT from "../../server/worker.js";
// ⚠ **判定の一覧は受け側が正本**（⚠ ここで持ち直すと、⚠ 片方だけ古くなる）。
import { BORDERS } from "../../server/events.js";

// ⚠ **`?ll=` は緯度,経度の順**。⚠ **逆に書くと、⚠ 黙って既定の場所になる。**
const TOYOSU = "ll=35.6553,139.7967";     // ⚠ 旧水部・空中写真 7 年代
const URAYASU = "ll=35.6536,139.9021";   // ⚠ 明治期が「泥地」・地形分類が「旧水部」
const KASUKABE = "ll=35.9756,139.7523";   // ⚠ 氾濫平野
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

// ⚠ **v0.1.0 は散歩中のスマホが相手**（`docs/adr/0064`）。⚠ **既定の 1200px では測る意味が薄い。**
//   ⚠ **実際に踏んだ**（2026-08-29）: ⚠ **年代が横に流れる不具合を、⚠ 1200px では捕まえられなかった**
//     （⚠ 幅があるので 7 つとも収まってしまう）。⚠ **狭い幅で回す。**
const SP = { width: 375, height: 667 };

// ⚠ **器ではなく、⚠ 結果の字を待つ**（`CLAUDE.md` §9）。
//   ⚠ **「器がある」を待つと、⚠ 速い環境では偶然中身も間に合い、⚠ CI でだけ落ちる。**
const waitFor = (page, fn, label) =>
  page.waitForFunction(fn, null, { timeout: 30000 })
    .catch(() => { throw new Error(`${label}が出ないまま 30 秒たった`); });

// 出たら先へ進む。10 秒たっても出なければ、そのまま進んで、あとの must に訳を言わせる。
//   決まった秒を待つ代わりに使う。「何も起きない」を見る所には使わない。
const whenShown = (page, fn, arg = null) => page.waitForFunction(fn, arg, { timeout: 10000 }).catch(() => {});
// 画面の外の数え（届いた返事、飛んだ計測）が 数 に届くまで
const untilCount = async (page, read, count) => { for (let i = 0; i < 200 && read() < count; i++) await page.waitForTimeout(50); };
const townNameFilled = (page) => whenShown(page, () => JSON.parse(localStorage.getItem("konjaku-next-saved-v1") ?? "[]")[0]?.name);
// 境目と碑の返事が両方そろうと、碑の 1 行（無い・読めない・断りのどれか）が必ず出る
const surroundingsReady = (page) => whenShown(page, () => document.getElementById("monLead").textContent.trim() || document.getElementById("farNote").textContent.trim());
const deepReady = (page) => whenShown(page, () => !document.getElementById("readSec").hidden);

const waitAnswer = (page) => waitFor(page,
  () => { const t = (document.getElementById("gloss")?.textContent ?? "").trim(); return t.length > 2 && !t.endsWith("調べています"); }, "判定");
const waitEras = (page) => waitFor(page,
  () => document.querySelectorAll(".era").length > 0, "年代");

// 狭い幅の地図は「地図だけ」で始まる。真ん中の印を押すと、答えの板が出る。
//   押す場所は、画面に出ている印から取る（利用者と同じ手順）。上がっていれば何もしない。
const raise = async (page) => {
  if (!await page.evaluate(() => document.getElementById("app")?.dataset.tall === "map"
    && getComputedStyle(document.getElementById("modes")).position === "fixed")) return false;   // 広い幅では、見かたは板の頭に在る
  const b = await page.locator(".me").boundingBox();
  await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
  await page.waitForFunction(() => document.getElementById("app").dataset.tall === "hint", null, { timeout: 5000 })
    .catch(() => { throw new Error("真ん中の印を押しても、答えの板が出ない"); });
  return true;
};
// 「ここ」の印を、指の位置で押す
const pressMark = async (page) => {
  const b = await page.locator(".me").boundingBox();
  await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
};
// 見かたの席を押す（狭い幅は下の帯、広い幅は板の頭）。席が外れた直後の 0.3 秒は押しを受けないと決めてあるので、受けるまで押し直す。
const pressSeat = async (page, m, name) => {
  const slot = page.locator(`.tabs__item[data-mode="${m}"]`);
  for (let i = 0; i < 20 && await slot.getAttribute("aria-pressed") !== "true"; i++) { if (i) await page.waitForTimeout(100); await slot.click(); }
  must(await slot.getAttribute("aria-pressed") === "true", `「${name}」を押しても、選ばれない`);
};
// 「成り立ち」を選んだときだけ、地図に色が付く。
export const toFormation = async (page) => {
  await pressSeat(page, "land", "成り立ち");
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

// ⚠ **狭い幅では、⚠ 写真の年代・根拠・凡例が畳まれている**（`docs/adr/0091`）。
//   ⚠ **押して開ける**。⚠ **開いていれば何もしない**（⚠ 広い幅・畳む器が無い画面）。
//   ⚠ **`fold.open = true` と直に書かない。**⚠ **利用者と同じ手順で開く**
//     （⚠ 押しても開かない形になったら、⚠ ここで落ちてほしい）。
const openPage = async (page) => {
  await raise(page);
  const button = page.locator("#tall");   // 答えの段。狭い幅だけに在る
  if (await button.count() === 0 || !await button.isVisible()) return false;           // ⚠ 広い幅（畳んでいない）
  if (await button.getAttribute("aria-expanded") === "true") return false;
  await button.click();
  await page.waitForFunction(() => document.getElementById("app").dataset.tall === "more", null, { timeout: 5000 })
    .catch(() => { throw new Error("答えの段を押しても、くわしい説明が上がらない"); });
  return true;
};

// ⚠ **見出しは「問いへの近さ」順**（2026-08-31。Owner 判断。`public-next/answer.js`）。
//   ⚠ **前は「確実性の高い順」**で、⚠ **どの土地でも「ここは、…」で始まっていた**（`docs/adr/0030`）。
//   ⚠ **いまは 4 通りある**（⚠ 4 つ目は 2026-09-06 に足した。hidetzu/konjaku#495。Owner 判断）:
//     明治期に区分がある      ここは 田 でした（⚠ 上のラベルが「明治期の地図」と名乗る）
//     地形分類が昔を名指す    ここは、かつて水面で、その後陸地にされた土地
//     明治期は無いが地形は在る ここは 低地（水の流れがつくった、平らな低い土地）
//                             ⚠ **無いことは、⚠ 答えの下の断りへ移した**（⚠ 消していない）
//     どちらも無い            なぜ無いかを、⚠ 状態ごとに言い分ける（`docs/adr/0056`）
// ⚠ **字を書き写さない。**⚠ **製品（`KonjakuAnswer`）から借りる。**
//   ⚠ 書き写すと、⚠ **言い直したときに製品ではなく検査が落ちる**（`.claude/rules/domain.md`）。
const headingShape = (page) => page.evaluate(() => {
  const s = (document.getElementById("gloss")?.textContent ?? "").trim();
  const A = window.KonjakuAnswer;
  if (!A) return { s, shape: null, reason: "KonjakuAnswer が読み込まれていない（この検査が何も見ていない）" };
  if (/^ここは .+ でした$/.test(s)) return { s, shape: "明治期" };
  if (/^ここは、.+/.test(s)) return { s, shape: "地形" };
  // ⚠ **明治期が無く、⚠ 地形分類が読めているとき**（⚠ 区分名を添える形）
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
    // ⚠ **実際に踏んだ**（2026-08-29）: ⚠ 1936–42 の写真の全面に、⚠ 旧水部の青が乗っていた。
    //   ⚠ **描くのをやめるだけでは足りない。**⚠ **canvas は前に塗った絵を持ったまま。**
    //   ⚠ **見るのは「塗っていない」ではなく、⚠ 「画素が残っていない」ほう。**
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
    // ⚠ **実際に踏んだ**（2026-08-29）: ⚠ 出典が 1 つも出ていない状態で `develop` に入っていた。
    //   ⚠ **出典明示は地理院タイルの利用の条件。**
    //   ⚠ **静的検査は「配信物に書いてある」までしか言えない**（`test/check/next.mjs`）。
    //   ⚠ **見えていること・覆われていないことは、⚠ ここでしか言えない。**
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

  {
    // ⚠ **保存は「散歩を中断せずに残し、⚠ 家で続きを見る」の要**（`docs/adr/0064`）。
    //   ⚠ **β では 18 日間 0 件だった。**⚠ **押せる形になっていなかった。**
    // ⚠ **ここで見るのは、⚠ 押した結果が本当に残り、⚠ 本当に戻れること。**
    name: "保存すると一覧に残り、押すとその地点へ戻る", path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport: SP,
    async check(page) {
      await waitAnswer(page);
      await waitFor(page, () => !document.getElementById("share").hidden, "判定");
      const target = await page.evaluate(() => {
        const b = document.getElementById("save").getBoundingClientRect();
        return { w: Math.round(b.width), h: Math.round(b.height) };
      });
      must(target.w >= 44 && target.h >= 44, `保存の的が 44×44 を割っている: ${target.w}x${target.h}`);
      // いつも出ている入口は、上の帯の ★ 1 本だけ。下の帯は、地図の見かたを替える席になった。
      //   保存した直後の 1 行にも道が出る（2026-12-30）。押すまでは出ない。
      //   ⚠ **前はカードの中に `#savedOpen` があり、⚠ 地図の上に板が開いた。**
      //   ⚠ **入口が幅によって 1 本だったり 2 本だったりしたので、⚠ 帯に寄せた。**
      must(await page.evaluate(() => !document.getElementById("savedOpen")),
        "⚠ カードの中の入口（#savedOpen）が残っている（⚠ ★ 1 本に寄せたはず）");
      const star = () => page.locator('.star[href="./saved"]').evaluate((e) => ({ isVisible: e.checkVisibility(),
        text: e.innerText.replace(/\s+/g, ""), name: e.getAttribute("aria-label"), w: e.offsetWidth, h: e.offsetHeight }));
      const starBefore = await star();
      must(starBefore.isVisible && starBefore.w >= 44 && starBefore.h >= 44, `右上に、保存した場所への★が無いか、44 を割っている: ${JSON.stringify(starBefore)}`);
      must(starBefore.text === "☆0" && starBefore.name === "保存した場所 0 件", `1 件も無いときの★が違う: ${JSON.stringify(starBefore)}`);
      must(!await page.locator('.tabs a').count(), "下の帯に、行き先が残っている（★ と 2 本になる）");

      await page.locator("#save").click();
      await waitFor(page,
        () => document.getElementById("save").getAttribute("aria-pressed") === "true", "保存ずみ");
      const starAfter = await star();
      must(starAfter.text === "★1" && starAfter.name === "保存した場所 1 件", `保存しても★の件数が変わらない: ${JSON.stringify(starAfter)}`);
      // 控えは、印が変わる前に書けている。名前は地理院に聞いてから埋まるので、待たない
      const cache = await page.evaluate(() => JSON.parse(localStorage.getItem("konjaku-next-saved-v1") ?? "[]"));
      must(cache.length === 1, `保存したのに控えが ${cache.length} 件`);
      must(Number.isFinite(cache[0].lon) && Number.isFinite(cache[0].lat), "控えに座標が無い（⚠ 戻れない）");
      // 別の場所へ移ってから、一覧へ行って戻る
      await page.goto(`${NEXT_BASE}/?${KASUKABE}`, { waitUntil: "domcontentloaded" });
      await waitAnswer(page);
      must(await page.evaluate(() => document.getElementById("save").getAttribute("aria-pressed")) === "false",
        "別の場所なのに「保存ずみ」になっている");
      // ⚠ **一覧は画面になった**（`/saved`）。⚠ **地図の上の板は無い。**
      await page.goto(`${NEXT_BASE}/saved.html`, { waitUntil: "domcontentloaded" });
      await waitFor(page, () => document.querySelectorAll("#listItems li").length > 0, "一覧の行");
      const row = await page.evaluate(() =>
        [...document.querySelectorAll("#listItems li")].map((e) => e.textContent.replace(/\s+/g, " ").trim()));
      must(row.length === 1, `一覧が ${row.length} 件（⚠ 1 件のはず）`);
      // 狭い幅の行は、地図のその場所へ戻る（広い幅は深掘り。/saved の検査が両方を見る）。
      const destination = await page.evaluate(() =>
        document.querySelector("#listItems a").getAttribute("href"));
      must(destination === `./?ll=${cache[0].lat.toFixed(5)},${cache[0].lon.toFixed(5)}`,
        `一覧の行が、地図のその場所へ渡していない（場所のほかも足さない）: ${destination}`);
      await page.locator("#listItems a").first().click();
      await page.waitForURL((u) => u.pathname === "/"); await waitAnswer(page);
      must(await page.evaluate(() => document.getElementById("save").getAttribute("aria-pressed")) === "true",
        "一覧から開いた地図が、保存した場所になっていない");
      return `的 ${target.w}x${target.h}・控え 1 件・別の場所では ☆・一覧の行 → ${destination}`;
    },
  },
];

// ---- ⚠ ここから下は 2026-08-29 に足したぶん（`docs/adr/0066` の「決めていないこと」）----
//
// ⚠ **上の 4 件は「実際に踏んだ」ものを的にしている。**
// ⚠ **こちらは「まだ踏んでいないが、⚠ 踏むと痛い」ところ。**
//   ⚠ **観点は `ui-ux-review` §3 から借りる。**⚠ **新しい下限を発明しない。**

CASES.push(
  {
    // ⚠ **暗い色みは、⚠ 明るい色みを直したときに黙って壊れる**（⚠ β で実際に起きている）。
    //   ⚠ **色は `theme.css` の 1 か所**という決めがあるが、⚠ v0.1.0 は自前で持っている。
    //   ⚠ **見るのは「値が書いてあるか」ではなく、⚠ 「実際に読めるか」。**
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
        // ⚠ **地を辿る。**⚠ 透明な親を持つ要素は、⚠ その上の地で測らないと嘘になる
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
      // ⚠ **色みが本当に暗いほうになっているかを、⚠ 先に確かめる。**
      //   ⚠ **これが無いと、⚠ 明るいまま測って「通った」ことになる。**
      must(r.isDark, `暗い色みになっていない（板の地が ${r.sheetGround}）`);
      // ⚠ **4.5 は本文の下限**（WCAG AA）。⚠ **こちらで決めた値ではない。**
      must(r.answer >= 4.5, `暗い色みで、答えの文が読みにくい（${r.answer}）`);
      must(r.credit >= 4.5, `暗い色みで、出典が読みにくい（${r.credit}）`);
      return `板 ${r.sheetGround}・答え ${r.answer}・出典 ${r.credit}`;
    },
  },

  {
    // ⚠ **掟 §1 そのもの**: ⚠ **取れなかった ≠ 無い ／ データにない ≠ 現実にない。**
    //   ⚠ **松江は明治期の低湿地の資料が作られていない地域。**
    //   ⚠ **「この場所は水はけがよい」と言ってはいけない。**⚠ **「資料が作られていない」と言う。**
    // ⚠ **字を見る検査でも書けるが、⚠ 実際にその場所で出るかは実描画でしか言えない。**
    name: "資料が無い地域で、「無い」と「作られていない」を言い分ける",
    path: "/?ll=35.4700,133.0500", origin: NEXT_BASE, viewport: { width: 1440, height: 950 },   // ⚠ 松江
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
      // ⚠ **字を書き写さない。**⚠ **製品（`KonjakuAnswer`）から借りる**（`.claude/rules/domain.md`）。
      //   ⚠ **2026-08-31 に踏んだ**: ⚠ **ここが `/作られていません/` を書き写しており、
      //     ⚠ 言い直したら製品ではなく検査が落ちた。**
      must(r.NONE !== null, "KonjakuAnswer が読み込まれていない（⚠ この検査が何も見ていない）");
      must(r.meiji === r.NONE.absent,
        `資料が作られていない地域なのに、その状態の字を出していない: ${r.meiji}`);
      // ⚠ **3 つの状態が、⚠ 互いに違う字であること**（`docs/adr/0056`。⚠ これが主張の本体）
      must(r.NONE.absent !== r.NONE.noClass && r.NONE.absent !== r.NONE.unreachable,
        `「資料が無い」が、他の状態と同じ字になっている: ${JSON.stringify(r.NONE)}`);
      // ⚠ **「無い」と言っていないこと。**⚠ **言い換えの取りこぼしを見る。**
      must(!/ありません$|無いです|存在しません/.test(r.meiji),
        `資料の話を「無い」と言っている: ${r.meiji}`);
      // ⚠ **まとめの 1 行に、⚠ 明治期を書かない**（⚠ 取れていないものを、まとめに混ぜない）
      must(!/明治期/.test(r.summary), `まとめに、取れていない明治期が出ている: ${r.summary}`);
      return `「${r.meiji}」・まとめは「${r.summary}」`;
    },
  },

  {
    // ⚠ **補助データが 1 つ取れないだけで、⚠ 画面全体を止めない**（`.claude/rules/javascript.md`）。
    //   ⚠ **町名は保存の瞬間に地理院へ聞く。**⚠ **届かないことがある。**
    //   ⚠ **そのとき保存が失敗したら、⚠ 散歩中に残せない。**
    // ⚠ **塞いで確かめる。**⚠ **「起きにくいから」で通さない**（`change-review` §4）。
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
      // ⚠ **一覧は画面になった**（2026-09-01）。⚠ **地図の上の板は無い。**
      await page.goto(`${NEXT_BASE}/saved.html`, { waitUntil: "domcontentloaded" });
      await page.waitForTimeout(400);
      const row = await page.evaluate(() =>
        document.querySelector("#listItems li").textContent.trim());
      // ⚠ **「取れませんでした」と書かない。**⚠ **こちらの都合を、相手の都合のように言わない**（掟 §4-1）
      must(/地図から選んだ場所/.test(row), `名前が無いときの言い方が違う: ${row}`);
      must(!/取得|失敗|エラー|できません/.test(row), `一覧に、こちらの都合を書いている: ${row}`);
      return `控え 1 件・名前は null・座標は在る・一覧は「地図から選んだ場所」`;
    },
  },

  {
    // ⚠ **一覧に、⚠ 保存したときの明治期の区分を残す**（2026-11-21。Owner 判断。`docs/adr/0122`）。
    //   ⚠ **保存したくなったのは地図の見出しを読んだから。**⚠ 一覧で同じものを思い出せること。
    //   ⚠ **明治期の地図に区分が無い場所（品川・港南）には、⚠ 何も足さない**（⚠ 「無かった」と言わない）。
    // ⚠ **いちばん狭い 320px で見る。**⚠ 一番長い区分（河川・湖沼・海面）は 1 行に収まらない
    //   （実測 2026-11-21: 使える幅 178px ／ 13px で 211px・12px でも 195px）。
    //   ⚠ **省略（…）にしない。**⚠ 区分名が欠ける。⚠ **名乗りのあとで折り、⚠ 区分名は割らない。**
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
      // ⚠ 新しいものが先頭。⚠ [品川, 豊洲]
      must(cache[0] === null && cache[1] === "河川・湖沼・海面",
        `控えの明治期が違う: ${JSON.stringify(cache)}（⚠ 品川は null、豊洲は 河川・湖沼・海面 のはず）`);
      await page.goto(`${NEXT_BASE}/saved.html`, { waitUntil: "domcontentloaded" });
      await waitFor(page, () => document.querySelectorAll("#listItems li").length === 2, "一覧の 2 行");
      const row = await page.evaluate(() => [...document.querySelectorAll("#listItems li")].map((li) => {
        const p = li.querySelector(".list__past");
        if (!p) return null;
        // ⚠ 行数は字の矩形で数える（⚠ line-height が normal だと高さからは割れない）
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
    // ⚠ **押した瞬間に、⚠ 端末へ書く。**⚠ **町名を待たない。**
    //   ⚠ **散歩中は、⚠ 押してすぐ画面を閉じる**（`docs/adr/0064`）。
    //   ⚠ **前は町名の応答を待ってから書いていた。**⚠ 待つあいだ、⚠ 書き込みも描き直しも 0 回。
    //   ⚠ **上の「町名が取れなくても」は ⚠ すぐ断るので、⚠ これを見逃していた**
    //     （⚠ 断られると待ちが一瞬で終わる。⚠ **黙って待たされる**ときだけ起きる）。
    // ⚠ **町名は返さずに止めておき、⚠ 見終わってから返す。**
    //   ⚠ **待つのは 2 秒だけ**（⚠ 町名の打ち切りは 8 秒。⚠ 30 秒待つと、⚠ 打ち切りのあとの書き込みで通ってしまう）。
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
      // ⚠ **町名を返す。**⚠ **あとから名前が埋まること**まで見る（⚠ 書く順を変えて、⚠ 埋める側を落とさない）
      page.__replyTownName();
      await waitFor(page, () =>
        JSON.parse(localStorage.getItem("konjaku-next-saved-v1") ?? "[]")[0]?.name === "検査の町", "あとから埋まる町名");
      must(await cacheCount() === 1, "町名を埋めたら、控えが増えた（⚠ 1 件のはず）");
      return `待つあいだ: 保存ずみ・控え 1 件 ／ 町名を返したあと: 名前が埋まる`;
    },
  },
);

// ⚠ **配り物を 1 つずつ落として、⚠ 「無い」と言わないこと**（hidetzu/konjaku#99）。
//
// ⚠ **口を 1 つにしたので、⚠ 落ちたときの言い方も 1 か所で決まる。**
//   ⚠ **決まったこと自体は、⚠ 静的検査が見る**（`test/check/next.mjs` ㉖）。
//   ⚠ **ここが見るのは、⚠ 画面が何と言うか。**
//
// ⚠ **掟 §1 そのもの**: ⚠ **取得できなかった ≠ 存在しなかった。**
//   ⚠ **実際に踏んでいる**（2026-08-29。⚠ 周辺の資料を読めなくしても、
//   ⚠ 画面は資料が無い場所とまったく同じだった）。
for (const [name, path, block, sel, say] of [
  ["災害の碑", `/deep?${TOYOSU}`, "**/data/monument/**", "#monLead", /^災害の碑を、うまく読み込めませんでした$/],
]) {
  CASES.push({
    name: `${name}を読めないとき、⚠ 「無い」と言わない`,
    path, origin: NEXT_BASE, viewport: SP,
    setup: (page) => page.route(block, (r) => r.abort()),
    async check(page) {
      // ⚠ **器ではなく、⚠ 結果の字を待つ**（`CLAUDE.md` §9）
      await page.waitForFunction((s) => {
        const e = document.querySelector(s);
        return e && !e.hidden && e.innerText.trim();
      }, sel, { timeout: 30000 })
        .catch(() => { throw new Error(`${sel} の字が出ないまま 30 秒たった`); });
      await deepReady(page);   // ほかの節が出そろっても、字が替わらないこと
      const text = await page.evaluate((s) => document.querySelector(s).innerText.trim(), sel);
      must(/読み込めませんでした/.test(text), `読めなかったことを言っていない: ${text.slice(0, 80)}`);
      must(say.test(text), `読めなかったことの言い方が違う: ${text.slice(0, 80)}`);
      // ⚠ **「無い」と言わない**（掟 §1）
      must(!/ありません。|は無い|残っていません|見つかりませんでした/.test(text),
        `読めなかったのに「無い」と言っている: ${text.slice(0, 120)}`);
      return `「${text.split("\n").pop().trim().slice(0, 40)}…」`;
    },
  });
}

CASES.push({
  // ⚠ **対照表（`landform.json`）が読めないと、⚠ 区分の名前を引けない。**
  //   ⚠ **そのとき「分類できていません」と言うと、⚠ 分類が無い土地と見分けられない**
  //     （⚠ 実際に、⚠ 出しているのは別の字。⚠ ここで固定する）。
  name: "区分の対照表を読めないとき、⚠ 「分類が無い」と言わない",
  path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport: SP,
  setup: (page) => page.route("**/data/landform.json", (r) => r.abort()),
  async check(page) {
    await waitAnswer(page);
    // 見出しは明治期の答え。地形を読めなかったことは、その下で言う
    await waitFor(page, () => document.getElementById("glossNote").checkVisibility(), "地形のことを言う");
    const text = await page.evaluate(() => ["gloss", "glossNote"].map((id) => document.getElementById(id).textContent.trim()).join("／"));
    must(/地形分類を、うまく読み込めませんでした/.test(text), `読めなかったことを言っていない: ${text}`);
    // ⚠ **「分類できていません」は、⚠ 資料に区分が無い土地の字**（`docs/adr/0056`）。
    //   ⚠ **読めなかったときに、⚠ その字を出さない。**
    must(!/分類できていません/.test(text), `読めなかったのに「分類が無い」と言っている: ${text}`);
    return `「${text}」`;
  },
});

CASES.push({
  // ⚠ **市区町村の表は、⚠ 保存の瞬間に 1 回だけ読む。**
  //   ⚠ **補助データが 1 つ取れないだけで、⚠ 保存を止めない**（`.claude/rules/javascript.md`）。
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

// ⚠ **文字を大きくしても、⚠ 押せるもの同士が重ならないこと**（`ui-ux-review` §3）。
//   ⚠ **4 画面で使い回す**（2026-09-05。hidetzu/konjaku#313）。
//   ⚠ **前は最初の画面にしか無かった。**⚠ **深掘り・このサイトについて・控えは 1 度も見ていなかった。**
//   ⚠ **hidetzu/konjaku#313 は「隣が伸びたら重なる形を画面から無くす」。**
//     ⚠ **実測（2026-09-05）: 位置を固定値で決める規則は 12 → 2 に減っていた**（⚠ どちらも 1px）。
//     ⚠ **対象は消えたが、⚠ 見張りが 1 画面にしか無い。**
//     ⚠ **次に固定値を足したとき、⚠ 他の画面では誰も気づけない。**
//
// ⚠ **これはページの中で走る**（⚠ 外の変数に頼らない。⚠ 頼ると渡した先で落ちる）。
function measureCrowding() {
    // ⚠ **`checkVisibility()` は `overflow` の切り取りを見ない**（2026-09-03 に踏んだ）。
    //   ⚠ **板は中で送るので、⚠ 送られて外へ出たものが「見えている」ままになる。**
    //   ⚠ **実測: 板 238–560 のとき、⚠ `.kick` が 68–112 と読め、⚠ 検索窓と重なって見えた。**
    //   ⚠ **実際には板に切り取られていて、⚠ 画面には出ていない。**
    // ⚠ **なので、⚠ 送る器の矩形で切ってから測る。**⚠ **切ったら消えるものは、⚠ 数えない。**
    // ⚠ **切り取られない置き方がある**（⚠ わざと重ねたら素通りして、⚠ ここで気づいた）。
    //   ⚠ **`fixed` は、⚠ 送る器に切り取られない。**⚠ **`absolute` は、⚠ 基準になった祖先までしか切られない。**
    //   ⚠ **全部を切ると、⚠ 本当に重なっているものまで「切り取られている」ことにしてしまう。**
    const clippedRect = (e) => {
      const placement = getComputedStyle(e).position;
      const q = e.getBoundingClientRect();
      let b = { left: q.left, right: q.right, top: q.top, bottom: q.bottom,
                width: q.width, height: q.height };
      if (placement === "fixed") return b.width > 0 && b.height > 0 ? b : null;
      for (let a = e.parentElement; a; a = a.parentElement) {
        const o = getComputedStyle(a);
        // ⚠ **`absolute` は、⚠ 位置の基準にならない祖先には切り取られない**
        const canBeReference = o.position !== "static";
        if (placement === "absolute" && !canBeReference) continue;
        if (o.overflowX !== "visible" || o.overflowY !== "visible") {
          const c = a.getBoundingClientRect();
          b = { left: Math.max(b.left, c.left), right: Math.min(b.right, c.right),
                top: Math.max(b.top, c.top), bottom: Math.min(b.bottom, c.bottom) };
          b.width = b.right - b.left; b.height = b.bottom - b.top;
          if (b.width <= 0 || b.height <= 0) return null;
        }
        // ⚠ **基準を 1 つ越えたら、⚠ そこから先は通常の流れと同じに切られる**
        if (placement === "fixed" || (placement === "absolute" && canBeReference)) break;
      }
      return b;
    };
    const pressable = [...document.querySelectorAll("button, a, summary, input")]
      .filter((e) => e.checkVisibility() && clippedRect(e));
    const smallOnes = pressable.map((e) => {
      const b = e.getBoundingClientRect();
      return { text: (e.textContent || e.id || e.tagName).trim().slice(0, 10),
               w: Math.round(b.width), h: Math.round(b.height) };
    }).filter((t) => t.w > 0 && (t.w < 44 || t.h < 44));
    // ⚠ **重なりも、⚠ 切ったあとの矩形で見る**（⚠ 切り取られた部分は、⚠ 誰とも重ならない）
    const boxList = pressable.map((e) => ({ e, r: clippedRect(e) })).filter((x) => x.r.width > 0);
    const overlapping = [];
    for (let i = 0; i < boxList.length; i++) for (let j = i + 1; j < boxList.length; j++) {
      const a = boxList[i].r, c = boxList[j].r;
      if (boxList[i].e.contains(boxList[j].e) || boxList[j].e.contains(boxList[i].e)) continue;
      if (!(a.right <= c.left || a.left >= c.right || a.bottom <= c.top || a.top >= c.bottom))
        overlapping.push(`${(boxList[i].e.textContent || boxList[i].e.id).trim().slice(0, 8)} × ${(boxList[j].e.textContent || boxList[j].e.id).trim().slice(0, 8)}`);
    }
  return { pressables: pressable.length, smallOnes, overlapping,
           horizontalOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth };
}

// ⚠ **文字を大きくする**（⚠ 端末の文字サイズ設定に相当）。⚠ **4 画面で同じ手で当てる。**
const enlargeText = (page) => page.addInitScript(() => addEventListener("DOMContentLoaded", () => {
  const s = document.createElement("style");
  s.textContent = "html{font-size:20px}";
  document.head.append(s);
}));

CASES.push({
  // ⚠ **文字を大きくして壊れない**（`ui-ux-review` §3）。⚠ **v0.1.0 では 1 度も見ていなかった。**
  //   ⚠ **実際に踏んだ**（2026-08-29。⚠ この検査を書いていて見つけた）:
  //     ⚠ **「なぜそう言える？」を開いて文字を 20px にすると、⚠ 板が 888px になり、
  //       ⚠ 320px 幅で検索窓と年代が 5 組重なった。**⚠ **答えの 1 文も画面の外へ出ていた。**
  //     ⚠ **出典のリンクが、⚠ 折り返すと 41px になっていた**（⚠ 擬似要素では届かない）。
  //
  // ⚠ **見えているかは `checkVisibility()` で見る**（`CLAUDE.md` §9）。
  //   ⚠ **閉じた `<details>` の中では、⚠ `getBoundingClientRect()` が直前の寸法を返し続ける。**
  //   ⚠ **これも同じ日に踏んだ**（⚠ 無い不具合を「在る」と報告しかけた）。
  name: "文字を大きくしても、重ならず・はみ出さず・44×44 を割らない",
  path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport: { width: 320, height: 640 },
  setup: enlargeText,
  async check(page) {
    await waitAnswer(page); await waitEras(page);
    // ⚠ **いちばん高くなる状態で測る。**⚠ 畳んだままだと、⚠ 伸びたときの重なりを見られない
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

// ⚠ **同じことを、⚠ 残りの画面でも見る**（2026-09-05。hidetzu/konjaku#313）。
//
// ⚠ **測ったこと（2026-09-05・本番・`bccaa7f`）**: ⚠ **4 画面 × 3 幅（320 / 375 / 1280）で
//   ⚠ 文字を 20px にして、⚠ 重なり 0・横あふれ 0。**⚠ **いまは壊れていない。**
// ⚠ **壊れていなくても残す**（`CLAUDE.md` §2）。⚠ **次に固定値を足したら、⚠ ここで止まる。**
//
// ⚠ **44×44 は、⚠ ここでは主張しない。**
//   ⚠ **深掘りと このサイトについて には、⚠ 本文の中に混ざったリンクが在る**
//     （⚠ 実測 375×667・文字 16px: 深掘り 5 本・このサイトについて 4 本）。
//   ⚠ **これは文字を大きくしたから起きたのではない。**⚠ **前から在る。**
//   ⚠ **この変更の責任にしない**（`ui-ux-review` §3）。⚠ **数は返す字に出す。**
for (const [name, path, viewport, pending] of [
  ["深掘り・広い幅", `/deep?${TOYOSU}`, { width: 1280, height: 800 }, "節"],
  ["深掘り・いちばん狭い幅", `/deep?${TOYOSU}`, { width: 320, height: 640 }, "節"],
  ["このサイトについて", "/about", { width: 320, height: 640 }, null],
  ["控えの一覧", "/saved", { width: 320, height: 640 }, null],
]) {
  CASES.push({
    name: `${name}は、⚠ 文字を大きくしても重ならず・はみ出さない`,
    path, origin: NEXT_BASE, viewport,
    setup: enlargeText,
    async check(page) {
      if (pending === "節") {
        // ⚠ **器ではなく、⚠ 節が出そろうのを待つ**（⚠ 増えなくなったら落ち着いたとみなす）
        await page.waitForFunction(() => {
          const n = document.querySelectorAll("article > section.sec:not([hidden])").length;
          const before = globalThis.__sections ?? -1;
          globalThis.__sections = n;
          return n === before && n >= 3;
        }, null, { timeout: 30000, polling: 1500 })
          .catch(() => { throw new Error("節が出そろわないまま 30 秒たった"); });
      } else {
        await waitFor(page, () => document.querySelectorAll("a").length >= 3, "行き先");
      }
      const r = await page.evaluate(measureCrowding);
      // ⚠ **名乗りの帯が、⚠ 中身にかぶっていないこと。**
      //   ⚠ **押せるもの同士の重なりだけでは、⚠ これは見えない**（2026-09-05 に実際に素通りした）。
      //   ⚠ **帯の高さは `2.75rem`。**⚠ **中身の上端を px で決めると、⚠ 文字を大きくしたとき帯が下りてくる。**
      //   ⚠ **これが hidetzu/konjaku#313 の言う事故そのもの**（⚠ 「隣が伸びたら重なる」）。
      //   ⚠ **葉だけ見る**（⚠ 親は子を含んで大きいので、⚠ どの器も帯に触れてしまう）。
      const band = await page.evaluate(() => {
        const b = document.querySelector(".brand").getBoundingClientRect();
        const covering = [...document.querySelectorAll("body *")].filter((e) => {
          if (e.closest(".brand") || e.children.length || !e.checkVisibility()) return false;
          const q = e.getBoundingClientRect();
          return q.width > 0 && q.height > 0 && q.top < b.bottom && q.bottom > b.top;
        }).map((e) => (e.textContent || e.tagName).trim().slice(0, 16));
        return { bottomEdge: Math.round(b.bottom), covering };
      });
      must(!r.overlapping.length,
        `文字を大きくしたら、押せるもの同士が重なった: ${r.overlapping.join(" / ")}`);
      must(!band.covering.length,
        `文字を大きくしたら、名乗りの帯が中身にかぶった: ${band.covering.join(" / ")}`);
      must(!r.horizontalOverflow, "文字を大きくしたら、画面が横にあふれた");
      return `押せるもの ${r.pressables} 個・重なり 0・帯のかぶり 0（下端 ${band.bottomEdge}px）・横あふれ なし`
        + (r.smallOnes.length ? `（⚠ 44 割れ ${r.smallOnes.length} 本は本文中のリンク。⚠ 前から在る）` : "");
    },
  });
}

CASES.push(
  {
    // ⚠ **押せるものにフォーカスが行く／目で分かる**（`ui-ux-review` §3）。
    //   ⚠ **v0.1.0 では 1 度も見ていなかった**（2026-08-29 に測ったら、⚠ 壊れてはいなかった）。
    // ⚠ **壊れていなくても残す。**⚠ **次に壊れたら止まる形にする**（`CLAUDE.md` §2）。
    //
    // ⚠ **一周は要素そのもので見る。**⚠ **名前で見ると、⚠ 同じ字のものがあるだけで止まる**
    //   （2026-08-29 に踏んだ。⚠ 13 個あるのに「1 個」と出た）。
    name: "Tab で押せるもの全部に行けて、フォーカスが目で分かる",
    path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport: SP,
    async check(page) {
      await waitAnswer(page); await waitEras(page);
      // ⚠ **いちばん押せるものが多い状態で見る**（⚠ 畳んだままだと、⚠ 中の 1 つを見られない）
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
        if (!cur) continue;          // ⚠ ブラウザの枠へ抜けただけ。⚠ まだ回る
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
    // ⚠ **明治期が取れなかったときも黙らない**（2026-08-29。Owner 判断）。
    //   ⚠ **空中写真と挙動を揃える。**
    //   ⚠ **実際に踏んだ**: ⚠ **タイルを塞ぐと、⚠ 行もまとめの 1 行も静かに消え、
    //     ⚠ 利用者には何も起きなかったように見えた。**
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
      // ⚠ **字を書き写さない。**⚠ **製品（`KonjakuAnswer`）から借りる**（`.claude/rules/domain.md`）。
      //   ⚠ **写すと、⚠ 字を直したときに製品ではなく検査が落ちる**（⚠ 実際に踏んだ）。
      must(r.NONE !== null, "KonjakuAnswer が読み込まれていない（⚠ この検査が何も見ていない）");
      must(r.meiji === r.NONE.unreachable,
        `読めなかったことを言っていない: ${r.meiji}（⚠ 出るべきは「${r.NONE?.unreachable}」）`);
      // ⚠ **「無い」と混ぜない**（掟 §1）。⚠ **読めなかったのに、⚠ 無いときの字を出さない。**
      for (const k of ["absent", "noClass"])
        must(r.meiji !== r.NONE[k], `読めなかったのに、⚠ 無いときの字（${k}）を出している: ${r.meiji}`);
      // ⚠ **まとめの 1 行には出さない**（⚠ 取れていないものを、⚠ 言えることの行に混ぜない）
      must(!/明治期/.test(r.summary), `まとめに、取れていない明治期が出ている: ${r.summary}`);
      // ⚠ **「足元と同じ字を使わない」は、⚠ ここでは確かめられない。**
      //   ⚠ **豊洲は足元に区分が在るので、⚠ 比べる相手が答えの文になる**（⚠ 必ず違う）。
      //   ⚠ **足元が「言えないとき」の字になるのは、⚠ 区分が無い場所だけ。**
      //   ⚠ **わざと同じ字に戻しても素通りした**（2026-08-29。⚠ 実際に踏んだ）。
      //   ⚠ **字の重複は `test/check/next.mjs` が見る。**⚠ **ここは挙動だけを見る。**
      return `「${r.meiji}」・まとめは「${r.summary}」`;
    },
  },
);

CASES.push({
  // ⚠ **同じ区分名を、⚠ 画面で 2 度言わない**（hidetzu/konjaku#362。Owner 決定 1・3）。
  //
  // ⚠ **前はこうだった**（実測 2026-09-02・`main` = `97df702`・豊洲・375×667）:
  //   ⚠ 説明が `.sub`（y413）、⚠ 区分名が `#legend`（y572）と `#why`（開くと y456）に分かれ、
  //   ⚠ **間に別の出典の答えが挟まっていた。**⚠ 利用者役 7 名中 7 名が「同じことを何度も読んだ」。
  //
  // ⚠ **数えるのは「水」の字ではない**（⚠ 字で数えると `旧水部` と `水面` を消す方向へ後押しする。
  //   `CLAUDE.md` §9）。⚠ **見るのは「同じ区分名が 2 つの枠に出ていないか」。**
  //
  // ⚠ **区分名は、⚠ カードとは別の道から取る**（⚠ 凡例。⚠ `drawLegend` は別の関数）。
  //   ⚠ **カードの字をカードから取って比べると、⚠ 何も確かめていないことになる**（`CLAUDE.md` §9）。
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
      // ⚠ 凡例の「ここ」から区分名を取る（⚠ カードとは別の道）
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
    // ⚠ **1**: 表のほかで、同じ区分名をくり返さない。見出しの区分名も同じ
    const countOf = (text, name) => text.split(name).length - 1, meijiName = r.meijiRow.split("（")[0];
    must(meijiName && countOf(r.ans + r.sub, meijiName) === 1 && countOf(r.why, meijiName) === 1 && countOf(r.why, r.className) === 1,
      `区分名をくり返している: ${JSON.stringify([r.ans, r.sub, r.why])}`);
    const frame = [["カードの見出し", r.ans], ["カードの 2 行目", r.sub]]
      .filter(([, text]) => text.includes(r.className)).map(([name]) => name);
    must(frame.length === 1,
      `区分名「${r.className}」が ${frame.length} か所に出ている: ${frame.join(" / ") || "どこにも出ていない"}`);
    // ⚠ **2**: 区分名と、その説明が同じ枠にある（⚠ 割って置かない）
    const description = await page.evaluate((nm) => window.KonjakuWords.groundGloss(nm), r.className);
    must(description && r.sub.includes(r.className) && r.sub.includes(description),
      `区分名と説明が同じ枠にない: 2 行目「${r.sub}」／説明「${description}」`);
    // ⚠ **3**: why の行は、⚠ どれも出典名を持つ（⚠ 消すと、何を根拠にしたか追えない）
    for (const heading of r.rowHeadings)
      must(heading.length > 0, `出典名の無い行がある: ${JSON.stringify(r.rowHeadings)}`);
    must(r.rowHeadings.includes(r.SOURCE.landform) && r.rowHeadings.includes(r.SOURCE.meiji),
      `出典名が足りない: ${r.rowHeadings.join(" / ")}`);
    // ⚠ **4**: 表には、資料ごとに区分名が出る。答えに使った行は、そう名乗る
    must(r.headingCredit === r.SOURCE.meiji,
      `豊洲の答えは明治期から出るはず: ${r.headingCredit}`);
    must(r.meijiRow.endsWith(r.READ.entrySource) && r.ans.includes(meijiName),
      `答えに使った行が、答えの出どころだと言っていない: ${r.meijiRow}`);
    must(r.currentLandRow === r.className + r.READ.landform, `いまの地形の行に、区分名が無い: ${r.currentLandRow}`);
    // ⚠ **5**: 凡例の「（ここ）」は残す（⚠ 地図を読むために要る。Owner 決定 2）
    must(/（ここ）/.test(r.legend), `凡例から「（ここ）」が消えた: ${r.legend}`);
    return `区分名「${r.className}」は ${frame[0]} だけ・why は「${r.currentLandRow}」「${r.meijiRow}」`;
  },
});

CASES.push({
  // ⚠ **深掘り画面は、⚠ 文章だけで 7.8 画面続いていた**（実測 2026-09-02・本番・豊洲・375×667）。
  //   ⚠ **利用者役 5 名中 3 名が「目的の情報にたどり着けない」、⚠ 2 名が「数字が読めない」と言った。**
  //   ⚠ **足したのは、⚠ 節の印・数字の目盛り・行き先。**⚠ **どれも行の中に置くので、縦は増えない。**
  //
  // ⚠ **見るのは「在ること」だけではない。**⚠ **印は節ごとに形が違うこと**（同じ形なら識別に効かない）、
  //   ⚠ **目盛りと帯の長さが値と合っていること**（合っていない図は、嘘をつく図）。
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
    // ⚠ **印は、⚠ 見えている節すべてに在る**
    const withoutToken = r.mark.filter((x) => !x.shape).map((x) => x.id);
    must(withoutToken.length === 0, `印の無い節がある: ${withoutToken.join(" / ")}`);
    // ⚠ **形が節ごとに違う。**⚠ **同じ形を配ると、⚠ 節の識別には効かない**（在るだけになる）
    const shape = r.mark.map((x) => x.shape);
    must(new Set(shape).size === shape.length,
      `印の形が重なっている（${shape.length} 節に ${new Set(shape).size} 種類）`);
    // ⚠ **目盛りの長さが、⚠ 値と合っている**（端は 3.0・基準は 1.0）
    must(Number.isFinite(r.amplification), "増幅率の数字が画面に出ていない");
    must(Math.abs(r.tick - r.amplification / 3) < 0.001,
      `目盛りの長さが値と合っていない: --p=${r.tick} ／ 増幅率 ${r.amplification}`);
    must(Math.abs(r.baseline - 1 / 3) < 0.001, `基準（1.0）の位置がずれている: --base=${r.baseline}`);
    // ⚠ **物差しの字は製品から借りる**（⚠ 検査に書き写さない）
    must(r.scale.includes(r.W.amplificationScale),
      `増幅率の物差しが出ていない: ${JSON.stringify(r.scale)}`);
    // ⚠ **帯の長さは確率そのもの。**⚠ **震度が上がるほど下がる**（逆なら、図が嘘をついている）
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
  // ⚠ **洪水・津波・高潮・土砂災害は、⚠ 今昔では判定しない**（hidetzu/konjaku#446。`docs/adr/0090`）。
  //   ⚠ **公式のほうが凡例も断りも整っている。**⚠ **渡すのは、⚠ いま見ている場所だけ。**
  //
  // ⚠ **見るのは 3 つ**:
  //   ⚠ **渡す場所が、⚠ いま見ている場所と同じか**（⚠ 別の場所を開いたら、⚠ 嘘になる）
  //   ⚠ **こちらが判定していないこと**（⚠ 実行時に相手へ 1 本も出していない）
  //   ⚠ **押せること**（⚠ 44px を割らない。⚠ 新しい窓で開く）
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
        // ⚠ **こちらから相手へ出していない**（⚠ 出していたら、⚠ 判定していることになる）
        shownNames: performance.getEntriesByType("resource")
          .filter((x) => x.name.includes("disaportal")).length,
      };
    });
    must(r.H !== null, "KonjakuAnswer が読み込まれていない（⚠ この検査が何も見ていない）");
    must(r.insideSection && r.tail, "地盤と揺れの節の末尾に置かれていない");
    // ⚠ **渡す先は、⚠ 製品が組み立てたものと同じ**（⚠ 検査に URL を書き写さない）
    must(r.H.expected !== null, "場所が読めていない（⚠ この検査が何も見ていない）");
    must(r.href === r.H.expected, `渡す先が、いま見ている場所と違う: ${r.href}`);
    must(/^https:\/\/disaportal\.gsi\.go\.jp\//.test(r.href), `相手が公式ではない: ${r.href}`);
    // ⚠ **こちらでは判定しない**（⚠ 実行時に 1 本も出さない）
    must(r.shownNames === 0, `ハザードマップへ ${r.shownNames} 本出している（⚠ 判定していることになる）`);
    // ⚠ **押せる**（⚠ 新しい窓で開く。⚠ 44px を割らない）
    must(r.target === "_blank" && /noopener/.test(r.rel),
      `新しい窓の開き方が違う: target=${r.target} rel=${r.rel}`);
    must(r.w >= 44 && r.h >= 44, `導線が 44px を割っている: ${r.w}x${r.h}`);
    // ⚠ **字は製品から借りる**（⚠ 書き写さない）
    must(r.heading === r.H.viewLink, `字が違う: ${r.heading}`);
    must(r.suffix === r.H.suffix, `断りが出ていない: ${r.suffix}`);
    return `${r.w}x${r.h}・${r.href}・外へ ${r.shownNames} 本`;
  },
});

CASES.push({
  // ⚠ **動きを止めている人の設定を無視しない**（`ui-ux-review` §3）。
  //   ⚠ **v0.1.0 は、⚠ いま動くものを 1 つも持っていない**（⚠ 実測 2026-08-29: 見えている 83 要素で 0）。
  // ⚠ **壊れていなくても残す。**⚠ **次に動きを足した人が、⚠ この設定を忘れたら止まる。**
  //
  // ⚠ **見るのは `reduce` のときだけ。**⚠ **動きそのものを禁じない**
  //   （⚠ 止めていない人には動いてよい。⚠ そこまで縛ると、⚠ 間違った主張を固定する）。
  name: "動きを止めている人には、動かさない",
  path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport: SP,
  setup: (page) => page.emulateMedia({ reducedMotion: "reduce" }),
  async check(page) {
    await waitAnswer(page); await waitEras(page);
    // ⚠ **いちばん要素が多い状態で見る**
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
  // ⚠ **状態を色と位置だけで言わない**（`ui-ux-review` §3）。
  //   ⚠ **色が見分けにくい人に、⚠ どれを選んでいるかが伝わらない。**
  // ⚠ **見るのは「字か `aria-*` も変わるか」。**⚠ **色を変えるなと言っているのではない。**
  //
  // ⚠ **実測（2026-08-29）**:
  //     保存    ⚠ 星の形が変わる（☆ → ★。字は「保存」のまま）＋ aria-pressed
  //     年代    ⚠ **字は変わらない。**⚠ aria-pressed だけ（⚠ 目には出ない）
  //     なぜ    ⚠ 印が変わる（▾ → ▴）
  name: "状態を、色と位置だけで言わない",
  path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport: SP,
  async check(page) {
    await waitAnswer(page); await waitEras(page);
    // ⚠ **色以外に何が変わるかも見る。**⚠ **色を落としても残るのは、⚠ 字の太さのほう。**
    //   ⚠ **実際に絵で確かめた**（2026-08-29。⚠ 色を全部落とした絵・1 型の絵）。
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
    // ⚠ **年代は、⚠ いま aria-pressed だけで表している。**⚠ **字は変わらない。**
    //   ⚠ **`ui-ux-review` §3 は「字か aria-* も」なので、⚠ これは満たしている。**
    //   ⚠ **満たしているところで止める。**⚠ **ここで「字も変えろ」と足すと、
    //     ⚠ 決めていない主張を検査が固定する**（`CLAUDE.md` §9）。
    must(eraBefore.pressed !== eraAfter.pressed,
      `年代の状態が、色と位置だけで表されている（aria-pressed が変わらない）`);
    // ⚠ **目でも、⚠ 色を落として残るものが要る。**⚠ **字の太さがそれ**（⚠ 400 → 700）。
    //   ⚠ **枠の太さは変わらない**（⚠ 1px のまま。⚠ 変わるのは枠の色）。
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
  // ⚠ **`docs/adr/0048` の 3（⚠ URL で手渡す）の、⚠ いちばん小さいぶん。**
  //   ⚠ **URL には元から座標が入る**（`?ll=`）。⚠ **読む口も書く口も 1 か所。**
  //   ⚠ **実測（2026-08-29）**: ⚠ **地図を動かしても年代を押しても URL は開いたときのまま。**
  //     ⚠ **共有のボタンも無く、⚠ アドレス欄を手で写すしかなかった。**
  //
  // ⚠ **年代は送らない**（2026-08-29。Owner 判断）。⚠ **送るのは場所だけ。**
  // ⚠ **押したあとに何が起きたかを、⚠ 必ず字で言う**（`docs/adr/0026`）。
  name: "いまの場所のリンクを送れて、開くと同じ場所に戻る",
  path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport: SP,
  // ⚠ **写す口は、⚠ 許可が要る。**⚠ **実物のブラウザでは利用者の操作で許可される。**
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

    // ⚠ **いま見ている場所が入ること。**⚠ **開いたときの URL をそのまま返さない**
    const previousTarget = await page.locator("#deepLink").getAttribute("href");
    await page.locator("#tall").click();   // 説明を下ろして、地図を引く
    await page.mouse.move(180, 300);
    await page.mouse.down();
    await page.mouse.move(130, 250, { steps: 6 });
    await page.mouse.up();
    await whenShown(page, (before) => { const a = document.getElementById("deepLink"); return !a.hidden && a.getAttribute("href") !== before; }, previousTarget);
    await waitAnswer(page);
    await openPage(page);
    // ⚠ **中身は写した字で見る**（⚠ 端末の共有の口はブラウザでは開かない）
    await page.evaluate(() => navigator.clipboard.writeText("x"));
    await page.locator("#share").click();
    await page.waitForTimeout(600);
    const after = await page.evaluate(async () => ({
      text: document.getElementById("shareText").textContent.trim(),
      didCopy: await navigator.clipboard.readText().catch(() => null),
    }));
    must(after.didCopy, "リンクを写せなかった（⚠ 検査の権限か、⚠ 実装の不具合）");
    must(/[?&]ll=/.test(after.didCopy), `リンクに場所が入っていない: ${after.didCopy}`);
    // ⚠ **いま見ている場所が入ること。**⚠ **開いたときの URL をそのまま返していないか。**
    //   ⚠ **実際に踏んだ**（2026-08-29）: ⚠ **`location.search` をそのまま返す形に壊しても
    //     ⚠ 素通りした。**⚠ **「ll= が在る」だけでは、⚠ 動かした結果が入っているとは言えない。**
    const whenOpened = new URLSearchParams(TOYOSU).get("ll");
    const sentTo = new URLSearchParams(after.didCopy.split("?")[1] ?? "").get("ll");
    must(sentTo && sentTo !== whenOpened,
      `地図を動かしたのに、⚠ 開いたときの場所を送っている（${whenOpened} → ${sentTo}）`);
    // ⚠ **年代は送らない**
    must(!/[?&]era=/.test(after.didCopy), `リンクに年代が入っている（⚠ 送るのは場所だけ）: ${after.didCopy}`);
    // ⚠ **空の指定を配らない**（⚠ 受け取った人に壊れた URL に見える）
    must(!/[?&]q=(&|$)/.test(after.didCopy), `リンクに空の指定が入っている: ${after.didCopy}`);
    // ⚠ **押したあとに何が起きたかを字で言う**
    must(after.text !== "この場所を共有", `押したのに、字が変わらない（⚠ 何が起きたか分からない）: ${after.text}`);

    // ⚠ **開くと、⚠ 同じ場所に戻ること**（⚠ ここまで見ないと「送れた」と言えない）
    const sent = after.didCopy.replace(/^https?:\/\/[^/]+/, "");
    await page.goto(NEXT_BASE + sent, { waitUntil: "domcontentloaded" });
    await waitAnswer(page);
    const returned = await page.evaluate(() =>
      new URLSearchParams(location.search).get("ll"));
    must(returned === sentTo, `送ったリンクを開いても、同じ場所にならない（${sentTo} → ${returned}）`);
    return `的 ${target.w}x${target.h}・「${after.text}」・${whenOpened} → ${sentTo}`;
  },
});

// 受け取ったあとの 1 行。足した数と、もう在った数を言い、狭い幅と大きい字でも切らない。
for (const [foot, same, text] of [[2, 3, "2 件を足しました。3 件は、もう保存してありました。"], [0, 3, "3 件とも、もう保存してありました。"]])
  for (const [width, fontScale] of [[320, 1], [390, 1], [320, 2], [390, 2]]) CASES.push({
    name: `受け取ったあとの 1 行が、切れずに読める（足した ${foot}・在った ${same}・${width}px${fontScale > 1 ? "・字 200%" : ""}）`,
    path: `/saved?added=${foot}&same=${same}`, origin: NEXT_BASE, viewport: { width: width, height: 740 },
    async check(page) {
      if (fontScale > 1) await page.addStyleTag({ content: `:root{font-size:${16 * fontScale}px}` });
      await waitFor(page, () => document.getElementById("listSaid").checkVisibility(), "何件足したかの 1 行");
      const r = await page.evaluate(() => { const e = document.getElementById("listSaid"), box = e.getBoundingClientRect();
        return { text: e.textContent, missing: Math.max(e.scrollWidth - e.clientWidth, e.scrollHeight - e.clientHeight), left: box.left, right: box.right,
          x: document.documentElement.scrollWidth - innerWidth }; });
      must(r.text === text, `字が違う: ${r.text}`);
      must(r.missing <= 1 && r.left >= 0 && r.right <= width && r.x <= 0, `字が切れたか、はみ出した: ${JSON.stringify(r)}`);
      return `「${r.text}」`;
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
  // ⚠ **場所のリンクも、⚠ 共有シートへ URL だけを渡す**（2026-10-10 に足した）。
  //   ⚠ **手渡し（`/saved` → `/take#…`）には、⚠ 同じ主張の検査が既にある**
  //     （「手渡しのリンクは、共有シートへ URL だけを渡す」）。
  //   ⚠ **こちら（トップの「この場所を共有」）には無かった。**⚠ **だから、⚠ 字を添えても何も落ちない。**
  // ⚠ **なぜ添えてはいけないか**（⚠ Owner が実機で 2 度踏んだ。2026-08-31 に主張を入れ替えた）:
  //   ⚠ **受け取ったアプリが、⚠ 題・説明・URL をつなげて 1 本の字にする。**
  //   ⚠ **つなぎ方は向こうが決めるので、⚠ こちらでは前にも後ろにも置けない。**
  //   ⚠ **2 度目は URL の末尾に字が付いていて、⚠ 貼っても開けなかった。**
  // ⚠ **手元の Chromium に `navigator.share` は無い。**⚠ **上のケースは写す道しか通っていない。**
  //   ⚠ **持っているふりをして、⚠ 渡す荷物を見る。**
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
    // ⚠ **答えが出てから押す**（⚠ 判定が出ていない場所では、⚠ そもそも押せる形にしていない）。
    await waitFor(page, () => !document.getElementById("share").hidden, "この場所を共有");
    // ⚠ **板が落ち着くまで待つ**（⚠ 明治期の往復が残っているうちは、⚠ 見出しが差し替わる）。
    await waitEras(page); await openPage(page);
    await page.locator("#share").click();
    await waitFor(page, () => globalThis.__provided, "共有シートへ渡すもの");
    const provided = await page.evaluate(() => globalThis.__provided);
    const keyName = Object.keys(provided).sort().join(",");
    must(keyName === "url", `URL 以外も渡している（${keyName}）。⚠ 貼ったときに 1 本につながる`);
    must(/[?&]ll=/.test(provided.url ?? ""),
      `渡したものに場所が入っていない: ${String(provided.url).slice(0, 60)}`);
    // ⚠ **地名を入れない**（⚠ 共有シートの先に地名が残る。⚠ `docs/adr/0008` の主旨）
    must(!/豊洲/.test(provided.url), `渡した URL に地名が入っている: ${provided.url.slice(0, 60)}`);
    // ⚠ **共有から来たことが読めるように、⚠ 印が付いていること**（2026-10-10。`docs/adr/0116`）。
    //   ⚠ **実測（2026-10-09）**: ⚠ **共有を押した 10 件に対し、⚠ 場所つき URL で始まった訪問 13 件のうち
    //     ⚠ 12 件が `direct`。**⚠ **印が無いと、⚠ 共有が効いたかを読めない。**
    //   ⚠ **自分の別の端末へ渡す handoff には付けない**（⚠ あれは共有ではない。`public/pages/saved-page.js`）。
    must(/[?&]from=share\b/.test(provided.url ?? ""),
      `渡した URL に共有の印が無い: ${String(provided.url).slice(0, 80)}`);
    return `渡したのは ${keyName} だけ（${provided.url.length} 文字・共有の印つき）`;
  },
});

// ⚠ **広い幅（帰宅後）**。⚠ **`docs/adr/0048` は「散歩＝スマホ、⚠ 家＝PC＝掘る」と分けている。**
//   ⚠ **実測（2026-08-29・1280×950）**: ⚠ **スマホの形が横に伸びているだけだった。**
//     ⚠ 答えの 1 文が 1238px 幅の 1 行 ／ ⚠ 年代が 1 つ 173px ／ ⚠ 右側の空きが 8px。
const PC = { width: 1440, height: 950 };

// リンクで渡す道は、「別の端末に共有」を押すと出る板に、合言葉と並んでいる。
//   板を出したまま同じ画面を開き直すと、板は出たまま（saved-page.js）。そのときは、押さずに使う。
async function openLinkRoute(page) {
  if (!await page.locator("#code").isVisible()) await page.locator("#crossDev").click();
  await waitFor(page, () => document.getElementById("handOut").checkVisibility(), "リンクを送るボタン");
}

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

// ⚠ **帰宅後の深掘り画面**（`/deep.html`）。⚠ **散歩中の画面とは別の作り。**
//   ⚠ **問いも時間も違う**（⚠ 散歩中「ここは昔なんだった？」5 秒 ／ ⚠ 帰宅後「なぜこうなった？」10 分）。
CASES.push(
  {
    // ⚠ **`landform.json` は 36 区分すべてに成因と災害リスクを持っていた。**
    //   ⚠ **国土地理院の記述そのもの。**⚠ **いままで 1 文字も画面に出していなかった。**
    // ⚠ **要約しない・言い換えない。**⚠ **そのまま出す**（`CLAUDE.md` §5）。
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
        // ⚠ **「なぜこうなった」の節だけを見る**（2026-09-02）。
        //   ⚠ **地盤と揺れの節も `.why__from` を使う**ので、⚠ 全体から拾うと混ざる。
        //   ⚠ **この検査が主張しているのは、⚠ 成り立ちと起こりうることの出どころ。**
        entrySource: [...document.querySelectorAll("#whySec .why__from")].map((e) => e.textContent.trim()),
        readingWidth: Math.round(Math.max(...[...document.querySelectorAll("#doc p")].filter((e) => e.checkVisibility() && e.textContent.length > 60)
          .map((e) => e.getBoundingClientRect().width))),
        returnFocus: document.getElementById("back").getAttribute("href"),
        horizontalOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
      }));
      // ⚠ **深掘り画面も、⚠ トップと同じ規則**（2026-08-31。Owner 指示。`docs/adr/0075`）。
      //   ⚠ **前は、⚠ 同じ場所で 2 つの画面が別の答えを見出しにしていた。**
      await isAnswerVisible(page, "深掘り");
      must(/旧水部/.test(r.landClass), `区分名を名乗っていない: ${r.landClass}`);
      must(r.section.length >= 2, `成り立ちと起こりうることが出ていない: ${r.section.join(" / ")}`);
      // ⚠ **原典の字がそのまま出ていること**（⚠ 要約していないこと）
      must(r.sentence.some((t) => t.includes("かつて海や湖")),
        `成り立ちが原典の字で出ていない: ${r.sentence[0]?.slice(0, 30)}`);
      must(r.sentence.some((t) => t.includes("液状化")),
        `起こりうることが原典の字で出ていない: ${r.sentence[1]?.slice(0, 30)}`);
      // ⚠ **誰の記述かを、⚠ 節ごとに名乗る**
      must(r.description >= 2 && r.entrySource.length === r.description && r.entrySource.every((t) => /国土地理院/.test(t)),
        `出どころを名乗っていない節がある: ${r.entrySource.join(" / ")}`);
      // ⚠ **節の下にあった 1 文（`#cite`）は消した**（2026-09-01。Owner 指示）。
      //   ⚠ **「成り立ちと、起こりうることは、国土地理院の記述をそのまま出しています」。**
      //   ⚠ **節ごとの `— 国土地理院` と同じことを、⚠ もう一度言っていた**（⚠ 責務の重複）。
      //   ⚠ **名乗りは消えていない。**⚠ **上の `entrySource` が節ごとに見ている。**
      //   ⚠ **「この画面が読んだ資料」の資料名も国土地理院を名乗る**（⚠ 静的検査 ⑯ が見ている）。
      // ⚠ **読む行の幅**（⚠ 読み物なので、⚠ 横いっぱいに伸ばさない）
      must(r.readingWidth < 700, `読む行が広すぎる（${r.readingWidth}px）`);
      must(!r.horizontalOverflow, "画面が横にあふれている");
      // ⚠ **戻る先に、⚠ いまの場所が入っていること**（⚠ 戻ったら別の場所、では困る）
      must(/[?&]ll=/.test(r.returnFocus ?? ""), `戻る先に場所が入っていない: ${r.returnFocus}`);
      return `${r.section.length} 節・${r.sentence.map((t) => t.length).join("/")} 字・読む幅 ${r.readingWidth}px`;
    },
  },

  {
    // ⚠ **場所が無いときと、⚠ 読み取れないときを分ける**（URL を読む部品の 3 状態）。
    //   ⚠ **どちらも「その場所が存在しない」ではない。**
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
    // ⚠ **押しても何も起きない導線を置かない**（`docs/adr/0026`）。
    //   ⚠ **深掘り画面へ行く道が無ければ、⚠ 作った意味が無い。**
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
      // ⚠ **押して、⚠ 本当に読めること**（⚠ 行き先が 404 では意味が無い）
      await page.locator("#deepLink").click();
      await waitFor(page,
        () => (document.getElementById("gloss")?.textContent ?? "").trim().length > 2, "深掘りの答え");
      const linkTarget = await page.evaluate(() => ({
        answer: document.getElementById("gloss").textContent.trim(),
        section: document.querySelectorAll(".why__k").length,
      }));
      // ⚠ **深掘り画面も、⚠ トップと同じ規則**（上と同じ）。
      await isAnswerVisible(page, "深掘り画面");
      must(linkTarget.section >= 2, `深掘り画面で成り立ちが出ない（${linkTarget.section} 節）`);
      return `「${r.text}」${r.w}x${r.h} → ${linkTarget.section} 節`;
    },
  },
);

CASES.push(
  {
    // ⚠ **点ではなく面で数える。**⚠ **点は「ここは何だったか」、⚠ 面は「まわりはどうだったか」。**
    //   ⚠ **混ぜない**（`docs/adr/0030`）。
    // ⚠ **割合には、⚠ 必ず分母を添える**（`CLAUDE.md` §6）。
    //   ⚠ **数えられなかった画素（透明）を隠さない。**⚠ **「無かった」と読ませない。**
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
      // ⚠ **分母（範囲の広さと、⚠ 数えた画素）が必ず在る**
      must(/km/.test(r.denominator), `分母に範囲の広さが無い: ${r.denominator}`);
      must(/で数えた [\d,]+ 画素の割合/.test(r.denominator), `分母に数えた画素が無い: ${r.denominator}`);
      // ⚠ **0% に丸まるものを出さない**（⚠ 「在るのに 0」に見える）
      must(!r.fraction.some((t) => t.startsWith("0%")), `0% の行が出ている: ${r.fraction.join(" / ")}`);
      // ⚠ **出していないものが在るなら、⚠ 何件かを言う**
      must(!/未満の\s*0 区分/.test(r.denominator), `0 件を「出していない」と言っている: ${r.denominator}`);
      return `${r.fraction.join(" / ")}・分母 ${r.denominator.length} 字`;
    },
  },

  {
    // ⚠ **資料が作られていない地域で、⚠ 「無い」と言わない**（掟 §1）。
    //   ⚠ **軽井沢は明治期の低湿地の資料が作られていない**（⚠ 実測: タイル 9 枚とも absent）。
    name: "深掘り画面は、一帯の資料が無い地域で「無い」と言わない",
    path: "/deep?ll=36.3428,138.6350", origin: NEXT_BASE, viewport: PC,   // ⚠ 軽井沢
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
      // ⚠ **字を書き写さない。**⚠ **製品（`KonjakuAnswer`）から借りる**（`.claude/rules/domain.md`）。
      //   ⚠ **2026-08-31 に踏んだ**: ⚠ **ここが `/作られていません/` を書き写しており、
      //     ⚠ 言い直したら製品ではなく検査が落ちた。**
      //   ⚠ **主張の本体は「資料そのものが無い、と言えていること」**であって、字面ではない。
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
    // ⚠ **標高は、⚠ 散歩中は出さないと決めてある**（`docs/adr/0059`）。
    //   ⚠ **帰宅後は前提が違う**（2026-08-29。Owner 判断）。⚠ **「なぜ液状化のリスクがあるのか」に直接効く。**
    // ⚠ **1 点の値であることを、⚠ 必ず言う**（⚠ まわりの高さではない）。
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
      // ⚠ **1 点の値だと、⚠ 必ず言う**（⚠ 面の話と混ぜない）
      must(/この 1 点だけの値/.test(r.text), `1 点の値だと言っていない: ${r.text}`);
      // ⚠ **どこから読んだかを名乗る**
      must(/メッシュ|国土地理院/.test(r.text), `どこから読んだかを名乗っていない: ${r.text}`);
      // ⚠ **起こりうることの下に置く**（⚠ risk の文と噛み合わせる）
      must(r.riskBottom !== false, "標高が、起こりうることより上に出ている");
      return `${r.value}・「${r.text.slice(0, 30)}…」`;
    },
  },

  {
    // ⚠ **本当に読んだのかを、⚠ 読んだ人が確かめられるようにする**（⚠ β 版は出していた）。
    //   ⚠ **読み物としては重いので、⚠ いちばん下に置く。**
    // ⚠ **取れなかったものは、⚠ 取れなかったと書く。**⚠ **空欄にしない**（掟 §1）。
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
      // ⚠ **タイルの URL が、⚠ 本当に地理院を指していること**
      const link = r.rows.filter((x) => x.linkTarget);
      must(link.length >= 3, `タイルの行き先が足りない（${link.length} 件）`);
      must(link.every((x) => /gsi\.go\.jp/.test(x.linkTarget)),
        `地理院でない行き先がある: ${link.map((x) => x.linkTarget).join(" / ")}`);
      // ⚠ **画素の位置まで出す**（⚠ 「どこを読んだか」が分かる）
      must(r.rows.some((x) => /画素/.test(x.text)), `読んだ画素が出ていない: ${r.rows.map((x) => x.name).join("/")}`);
      // ⚠ **空中写真は、⚠ 確かめた数と残っていた数を分ける**
      const photo = r.rows.find((x) => x.name === "空中写真");
      must(photo && /確かめ/.test(photo.text), `空中写真の分母が無い: ${photo?.text}`);
      // ⚠ **読み物としては重いので、⚠ いちばん下**
      must(r.lowest, "読んだものが、いちばん下に無い");
      return `${r.rows.length} 件（${r.rows.map((x) => x.name).join("・")}）`;
    },
  },
);

CASES.push({
  // ⚠ **検索の候補は、⚠ どの柱よりも前に出る。**
  //   ⚠ **実際に踏んだ**（2026-08-29。⚠ Owner が実機で見つけた）:
  //   ⚠ **広い幅で保存した場所の柱（z-index 20）を立てたとき、⚠ 候補が柱の裏に入った。**
  //   ⚠ **1 つ目を触ると柱の見出しが返ってきて、⚠ 押せなかった。**
  // ⚠ **検索は「どこを見るか」を決める操作。**⚠ **覆われると先へ進めない。**
  //
  // ⚠ **重なりを見るだけでは足りない。**⚠ **重なってよい**（⚠ 前に出ていれば押せる）。
  //   ⚠ **実際に触って、⚠ 候補が返ってくるかを見る。**
  name: "検索の候補が、下の帯に覆われない",
  path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport: SP,
  // ⚠ **外へ出る**（⚠ 地理院の住所検索）。⚠ **`--group=search` の側に置く**
  dep: "search",
  async check(page) {
    await waitAnswer(page);
    // ⚠ **相手が変わった**（2026-09-01）。⚠ **前は「保存した場所の柱」**（地図の上の板）。
    //   ⚠ **板は廃止した。**⚠ **代わりに、⚠ 下の帯を高さに関係なく常設した。**
    //   ⚠ **帯は `z-index:70` で、⚠ 候補（`#hits`）より前に出る。**⚠ **覆えば押せない。**
    // ⚠ **重なりを見るだけでは足りない。**⚠ **重なってよい**（⚠ 前に出ていれば押せる）。
    //   ⚠ **実際に触って、⚠ 候補が返ってくるかを見る。**
    await waitFor(page, () => { const t = document.querySelector(".tabs"); return t && t.checkVisibility(); },
      "下の帯");
    await page.locator("#q").fill("豊洲");
    await page.locator("#q").press("Enter");
    await waitFor(page, () => document.querySelectorAll("#hits li").length > 0, "検索の候補");

    // ⚠ **候補が並べ替えられていること**（2026-09-01。`docs/adr/0080`）。
    //   ⚠ **地理院の住所検索は関連度で返さない。**⚠ **都道府県コードの昇順（北→南）で返る。**
    //   ⚠ **実測（2026-09-01）**: ⚠ 「豊洲」の先頭は **青森県八戸市豊洲**。
    //     ⚠ 「新宿」は東京都新宿区が **12 番目**で、⚠ **先頭 8 件に入らない**（⚠ 画面に出ない）。
    //   ⚠ **β 版が実測で直した不具合が、⚠ v0.1.0 で戻っていた。**
    //
    // ⚠ **並びの規則そのものは静的検査が見る**（`test/search-check.mjs` の 42 語）。
    //   ⚠ **ここが見るのは、⚠ その規則が本番の画面まで届いているか。**
    //   ⚠ **字を書き写さない。**⚠ **「打った語と同じ市区町村が、⚠ 1 番目に来ること」で見る。**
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
    // ⚠ **いちばん下の候補が押せること。**⚠ **帯に覆われると、⚠ ここが返ってこない。**
    must(r.pressable, `いちばん下の候補が押せない（⚠ ${r.isCovering ?? "別のもの"}が前に出ている）`);
    return `候補 ${r.total} 件・いちばん下も押せる・候補の下端 ${r.candidatesBottom} ／ 帯の上端 ${r.bandTop}`;
  },
});

CASES.push({
  // ⚠ **深掘り画面の主役は「どう変わったか」**（2026-08-29。Owner 判断）。
  //   ⚠ **時間の流れが、⚠ いちばん先に理解できること。**
  //   ⚠ **明治期 → 空中写真の年代 → いま を、⚠ 並べる**（⚠ 切り替えない）。
  //     ⚠ **切り替えると、⚠ 前の絵を覚えていないと比べられない。**
  // ⚠ **絵の中身は読まない。**⚠ **「この年代に何が写っているか」はこちらでは言わない**（掟 §1）。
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
    // ⚠ **順**: ⚠ どう変わったか → なぜこうなった → まわり → 資料
    must(r.section[0] === "どう変わったか", `主役が先頭に無い: ${r.section.join(" → ")}`);
    must(r.section.indexOf("なぜこうなった") === 1, `2 番目が「なぜこうなった」でない: ${r.section.join(" → ")}`);
    must(r.section[r.section.length - 1].includes("資料"), `最後が資料でない: ${r.section.join(" → ")}`);
    // ⚠ **明治期から今まで、⚠ 時の流れの向きに並ぶ**
    //   大きい 1 枚と「現在」を並べ、ほかの年代はボタンで選ぶ（2026-12-30。Owner 判断）
    must(r.frame.join() === "明治期,現在", `明治期と現在が並んでいない: ${r.frame}`);
    must(r.era[0] === "明治期" && r.era.at(-1) === "現在", `年代が、明治期から現在へ並んでいない: ${r.era}`);
    must(r.era.length >= 5, `選べる年代が少ない（${r.era.length}）`);
    must(r.image >= r.frame.length, `絵が読み込まれていない（枠 ${r.frame.length} / 絵 ${r.image}）`);
    // ⚠ **こちらでは判定していない、と断る**
    must(/何が写っているかは、調べていません。/.test(r.note), `絵の中身を調べていないと断っていない: ${r.note}`);
    must(/同じ広さ/.test(r.note), `同じ広さで切り取っていると言っていない: ${r.note}`);
    return `${r.section.join(" → ")}・${r.frame.length} 枚と年代 ${r.era.length}`;
  },
});

// ⚠ **深掘りの空中写真を読めないとき、⚠ 「残っていません」と言わない**（掟 §1）。
//   ⚠ **実際に踏んだ**（2026-12-27）: ⚠ 写真を全部塞いでも「この場所の空中写真は、残っていません」と出ていた。
//   ⚠ **年代の確認（fetch）は通り、⚠ 並べる絵（<img>）だけ届かないときは、⚠ 空の枠が並んでいた。**
// ⚠ **豊洲は 7 年代とも在る**ので、⚠ 塞いだ数がそのまま読めない数になる。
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
      // ⚠ **その地点（窓の真ん中）が乗っている 1 枚を、⚠ 置き場所から選ぶ**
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
    // ⚠ **逆側も見る。**⚠ **全部 404 なら、⚠ これまでどおり「残っていません」**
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

  // ⚠ **明治期の地図を読めないとき、⚠ 枠を黙って消さない**（2026-12-29。⚠ 実際に消えていた）。
  //   ⚠ **「読めなかった」と「この地域を含んでいない（404）」を、⚠ 混ぜない**（掟 §1）。
  const meiji = /\/xyz\/swale\//;
  // ⚠ **見出しの「明治期の地図と、」は、⚠ 明治期の地図を見せているときだけ**（Owner 判断 2026-12-29）。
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

  // ⚠ **読み取りの記録で、⚠ 読めなかった年代を「確かめました」に数えない**（2026-12-29）。
  //   ⚠ **実際に、⚠ 1 年代も読めなくても「7 年代を確かめました」と出ていた。**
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

  // ⚠ **読めなかった資料の行を、⚠ 記録から黙って消さない**（2026-12-29。⚠ 実際に消えていた）。
  //   ⚠ **資料が無い（404）ときは、⚠ 「読み込めませんでした」と言わない**（掟 §1）。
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
      // ⚠ **ほかの行を巻き込まない**
      const collateral = Object.entries(lines).filter(([k, v]) => k !== row && /読み込めませんでした/.test(v));
      must(Object.keys(lines).filter((k) => k !== row).length === 4 && !collateral.length,
        `ほかの行が変わった: ${JSON.stringify(lines)}`);
      return `${row}: ${actual?.replace(/\s+/g, " ") ?? "（行なし）"}`;
    },
  });

  // ⚠ **「この一帯は」で、⚠ 読めなかったことを「範囲の外です」と言わない**（2026-12-30。⚠ 実際に言っていた）。
  //   ⚠ **1 枚でも読めなければ、⚠ 割合を出さない**（Owner 判断。`docs/adr/0001` の追記）。
  //   ⚠ **欠けたまま数えると、⚠ 1 位が入れ替わる**（⚠ まん中と、⚠ ほかの 8 枚で、⚠ 色を変えてある）。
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
      // ⚠ **この混ざり方の字は、⚠ まだ決めていない。**⚠ 決まるまで、⚠ 前の字から変えない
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

    // ⚠ **数えるのは、⚠ 画面の字（約 1.2km × 0.8km）の範囲の画素だけ**（2026-12-30。`docs/adr/0030` の追記）。
    //   ⚠ **前はタイルの端まで数えていて、⚠ 範囲の外だけを見て割合を出す地点があった。**
    //   範囲の中と外で色を変えて塗り、⚠ **画面に出た画素数と割合だけ**で見る。1 画素ずれても落ちる。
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

  // ⚠ **「この一帯は」の割合に、⚠ 堤防を入れない**（2026-12-30。Owner 判断。`docs/adr/0109` の追記）。
  //   ⚠ **線の画素の数は、⚠ 線の太さで決まる。**⚠ 土地の広さではない。
  //   範囲の中の、上から何画素めかで色を変えて塗り、⚠ **画面に出た割合・分母・字**を見る。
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
      // ⚠ **地図は読めている。**⚠ 「範囲の外です」「色が付いていません」と言わない
      ["堤防だけで、ほかに色が無い", (i) => i < width * 3 ? leveeItem : noColor, noColor, null, onlyText, [], ""],
      ["堤防だけで、404 のタイルが混じる", (i) => i % width > width - 9 ? leveeItem : noColor, noColor, 404, onlyText, [], ""],
      // ⚠ **ほかの何かが描かれている。**⚠ 「だけです」と言わない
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

  // ⚠ **真ん中の印が、⚠ その地点の画素に重なること**（2026-12-29）。
  //   ⚠ **絵を px で置いていたので、⚠ 窓が 160px でない幅では印がずれていた**
  //     （⚠ 実測: 幅 320 で縦横とも 37.5px）。⚠ **文は「真ん中の点がこの地点です」と言っていた。**
  // ⚠ **地点の画素は、⚠ 住所の緯度・経度と絵の URL から、⚠ ここで計算する**（⚠ 画面の印付けを借りない）。
  // ⚠ **1 度ひらいて、⚠ 幅だけを変えていく**（⚠ 回転や窓の大きさを変えたときも合うこと）。
  // ⚠ **写真を読めないと枠が 2 つに減り、⚠ 窓は 160px より大きくなる。**⚠ そちらも見る。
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
        // ⚠ 窓に写っている広さ（⚠ 縮尺が違っても比べられるよう、⚠ 地球 1 周に対する割合）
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
//   ⚠ 「無い」（404・その点に面が無い）ときは、読めなかったと言わない。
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
  // ⚠ **端末をまたぐ流れ**（`docs/adr/0048` の 3）。⚠ **サーバに置かない。**
  //   ⚠ **スマホで保存 → リンクを作る → 別の端末で開く → 足す**、を通しで見る。
  // ⚠ **別の端末は、⚠ 別の器で作る**（⚠ `localStorage` も別）。
  //   ⚠ **同じ器で見ると、⚠ 渡さなくても在るので、⚠ 何も確かめていないことになる。**
  name: "スマホで保存したものを、別の端末で受け取れる",
  path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport: SP,
  setup: (page) => page.context().grantPermissions(["clipboard-read", "clipboard-write"],
    { origin: NEXT_BASE }),
  async check(page) {
    await waitAnswer(page);
    await waitFor(page, () => !document.getElementById("share").hidden, "判定");
    await page.locator("#save").click();
    await waitFor(page,
      () => document.getElementById("save").getAttribute("aria-pressed") === "true", "保存ずみ");
    await townNameFilled(page);   // リンクには町名も載る
    // ⚠ **一覧は画面になった**（2026-09-01）。⚠ **地図の上の板は無い。**
    await page.goto(`${NEXT_BASE}/saved.html`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(400);
    // ⚠ **リンクの道は、⚠ 合言葉の板の中に畳んである**（2026-08-29。`docs/adr/0072`）。
    //   ⚠ **入口を押して板を開き、⚠ 畳みを開いてから触る。**
    await openLinkRoute(page);
    const target = await page.evaluate(() => {
      const h = document.getElementById("handOut");
      const r = h.getBoundingClientRect();
      return { isVisible: h.checkVisibility(), text: h.textContent.trim(),
               w: Math.round(r.width), h: Math.round(r.height) };
    });
    must(target.isVisible, "保存があるのに、別の端末へ渡す口が出ない");
    must(target.h >= 44, `渡す口が 44 を割っている: ${target.w}x${target.h}`);

    await page.evaluate(() => navigator.clipboard.writeText(""));
    await page.locator("#handOut").click();
    await page.waitForTimeout(800);
    const url = await page.evaluate(() => navigator.clipboard.readText());
    must(url && /#\S/.test(url), `渡すリンクに中身が入っていない: ${url}`);
    // ⚠ **長すぎる URL は、⚠ 開いた先で切れる**（⚠ 実用上 2000 文字）
    must(url.length <= 2000, `渡すリンクが長すぎる（${url.length} 文字）`);

    // ⚠ **リンクの行き先は受け取り口**（2026-08-30）。⚠ **地図の上では受けない。**
    //   ⚠ **前はトップ（`/?take=`）で受けていて、⚠ 受け取る画面が 2 つあった。**
    //   ⚠ **同じ問いに答える画面が 2 つあると、⚠ 片方だけ直る**（⚠ 実際にそうなった）。
    must(/\/take#/.test(url), `リンクが受け取り口を指していない: ${url.slice(0, 60)}`);
    // ⚠ **荷物を `?` に載せない**（2026-08-30 に直した）。
    //   ⚠ **クエリは HTTP のリクエスト行に載る。**⚠ **開いた瞬間に配信元へ届く。**
    //   ⚠ **画面は「サーバを通さずに渡す」と言っている。**⚠ **`#` にして初めて字義どおりになる。**
    must(!/[?&]take=/.test(url), `荷物がクエリに載っている（配信元へ届く）: ${url.slice(0, 60)}`);

    // ⚠ **別の端末で開く**（⚠ 器を分ける。⚠ localStorage も別）
    const another = await page.context().browser().newContext({ viewport: { width: 1440, height: 950 } });
    const p2 = await another.newPage();
    await p2.goto(url.replace(/^https?:\/\/[^/]+/, NEXT_BASE), { waitUntil: "domcontentloaded" });
    // ⚠ **見せてから押してもらう一歩は無い**（2026-08-30）。⚠ **そのまま一覧へ進む。**
    await p2.waitForFunction(() => location.pathname.endsWith("/saved")
      && document.querySelectorAll("#listItems li").length > 0, null, { timeout: 20000 });
    const after = await p2.evaluate(() => ({
      heading: document.querySelector(".list__h")?.textContent.trim() ?? "",
      said: document.getElementById("listSaid").textContent.trim(),
      cached: JSON.parse(localStorage.getItem("konjaku-next-saved-v1") ?? "[]").length,
      entry: document.querySelector(".brand__name")?.getAttribute("href") === "./",
      staysInUrl: !!location.hash,
      deep: [...document.querySelectorAll("#listItems a")].map((a) => a.getAttribute("href")),
    }));
    must(/件を足しました/.test(after.said), `何を足したかを言っていない: ${after.said}`);
    must(after.cached > 0, `足したのに、控えが増えていない（${after.cached} 件）`);
    // ⚠ **足したあとに `?take=` を残さない**（2026-08-30 に踏んだ）。
    //   ⚠ **残ると、⚠ 読み込み直しでまた同じ問いが出る。**
    //   ⚠ **履歴とアドレス欄に荷物が残り、⚠ そのまま共有すると場所を配る。**
    must(!after.staysInUrl, "足したのに、URL に take= が残っている");
    // ⚠ **受け取ったあと、⚠ 深掘りへ行ける**（`docs/adr/0049`「PC は深掘りする場所」）
    must(after.deep.length > 0 && after.deep.every((h) => /deep\?ll=/.test(h)),
      `受け取った場所から深掘りへ行けない: ${JSON.stringify(after.deep)}`);
    must(/保存した場所/.test(after.heading), `一覧へ進んでいない: ${after.heading}`);
    must(after.entry, "足したのに、アプリへ戻る道が無い");
    await another.close();
    return `${url.length} 文字のリンク → ${after.cached} 件（「${after.said}」）`;
  },
},

{
  // ⚠ **共有シートを持つ端末でしか出ない不具合**（⚠ Owner が実機で 2 度踏んだ）。
  //   ⚠ **手元の Chromium に `navigator.share` は無いので、⚠ 上のケースは
  //     写す側の道しか通っていない。**⚠ **持っているふりをして、⚠ 渡す荷物を見る。**
  // ⚠ **題や説明を付けると、⚠ 受け取ったアプリが URL とつなげて 1 本の字にする。**
  //   ⚠ **貼っても開けない。**⚠ **つなぎ方は向こうが決めるので、⚠ 前にも後ろにも置けない。**
  name: "手渡しのリンクは、共有シートへ URL だけを渡す",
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
    await waitFor(page, () => !document.getElementById("share").hidden, "判定");
    await page.locator("#save").click();
    await waitFor(page,
      () => document.getElementById("save").getAttribute("aria-pressed") === "true", "保存ずみ");
    await townNameFilled(page);   // リンクには町名も載る
    // ⚠ **一覧は画面になった**（2026-09-01）。⚠ **地図の上の板は無い。**
    await page.goto(`${NEXT_BASE}/saved.html`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(400);
    await openLinkRoute(page);
    await page.locator("#handOut").click();
    await page.waitForTimeout(600);

    const provided = await page.evaluate(() => globalThis.__provided);
    must(provided, "共有シートへ何も渡していない");
    const keyName = Object.keys(provided).sort().join(",");
    must(keyName === "url", `URL 以外も渡している（${keyName}）。貼ったときに 1 本につながる`);
    const nonAscii = [...provided.url].filter((c) => c.charCodeAt(0) > 126);
    must(nonAscii.length === 0,
      `渡したものに ASCII でない字が混ざっている: ${nonAscii.slice(0, 12).join("")}`);
    must(/\/take#\S/.test(provided.url), `渡したものがリンクの形をしていない: ${provided.url.slice(0, 60)}`);
    return `渡したのは ${keyName} だけ（${provided.url.length} 文字・ASCII でない字 0）`;
  },
});

// ---- 共有と写しは、終わるまで 2 度目を受けない。終わり方のどれでも、また押せる ----
CASES.push({
  name: "保存一覧のリンクは、共有や写しのあいだの 2 度目を受けず、終わればまた押せる",
  path: "/saved", origin: NEXT_BASE, viewport: SP,
  setup: (page) => page.addInitScript(() => {
    localStorage.setItem("konjaku-next-saved-v1", JSON.stringify([{ lat: 35.6553, lon: 139.7967, name: "豊洲", value: "旧水部", at: 1 }]));
    globalThis.asked = [];
    const ask = (kind) => () => new Promise((resolve, reject) => { globalThis.asked.push({ kind, resolve, fail: (name) => reject(Object.assign(new Error("わざと"), { name })) }); });
    Object.defineProperty(navigator, "share", { configurable: true, value: ask("share") });
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: ask("copy") } });
  }),
  async check(page) {
    await openLinkRoute(page);
    const texts = await page.evaluate(() => ({ copied: KonjakuAnswer.SHARE.copied, failed: KonjakuAnswer.COPY.failed }));
    const waitAsked = (n, text) => page.waitForFunction((count) => globalThis.asked.length === count, n, { timeout: 5000 }).catch(() => { throw new Error(text); });
    const askedKinds = () => page.evaluate(() => globalThis.asked.map(({ kind }) => kind).join(","));
    const textOf = (id) => page.evaluate((x) => document.getElementById(x).textContent, id);
    const waitText = (id, text) => page.waitForFunction(([x, y]) => document.getElementById(x).textContent === y, [id, text], { timeout: 5000 });
    const sendText = await textOf("handOutText"), copyText = await textOf("handCopyText");
    // 1 度目が終わる前に 2 回重ねる。リンクを作る時間（圧縮）も待ってから、聞いた数を見る
    const pressTwiceMore = async (id) => { await page.locator(id).click(); await page.locator(id).press("Enter"); await page.waitForTimeout(400); };

    await page.locator("#handOut").click(); await waitAsked(1, "共有を始めていない"); await pressTwiceMore("#handOut");
    must(await askedKinds() === "share", `共有を開いているあいだに、もう 1 回走った: ${await askedKinds()}`);
    await page.evaluate(() => globalThis.asked[0].fail("AbortError"));
    await page.locator("#handOut").click(); await waitAsked(2, "やめたあと、また共有できない");
    must(await askedKinds() === "share,share" && await textOf("handOutText") === sendText, `やめただけなのに、写したか、字が替わった: ${await askedKinds()}`);
    await page.evaluate(() => globalThis.asked[1].fail("NotAllowedError")); await waitAsked(3, "共有が使えないのに、写していない");
    await page.evaluate(() => globalThis.asked[2].resolve()); await waitText("handOutText", texts.copied); await waitText("handOutText", sendText);

    await page.locator("#handCopy").click(); await waitAsked(4, "写し始めていない"); await pressTwiceMore("#handCopy");
    must(await askedKinds() === "share,share,copy,copy", `写しているあいだに、もう 1 回走ったか、共有を開いた: ${await askedKinds()}`);
    await page.evaluate(() => globalThis.asked[3].fail("NotAllowedError")); await waitText("handCopyText", texts.failed); await waitText("handCopyText", copyText);
    await page.locator("#handCopy").click(); await waitAsked(5, "写せなかったあと、また押せない");
    await page.evaluate(() => globalThis.asked[4].resolve()); await waitText("handCopyText", texts.copied);
    return "共有も写しも、待つあいだは 1 回。やめても、失敗しても、また押せる";
  },
});

CASES.push({
  // ⚠ **地図が主役**（`.claude/rules/domain.md`）。⚠ **その主役を、⚠ 見えていない箱に取らせない。**
  //   ⚠ **実際に踏んだ（2026-08-29・375x667）**: 板（`#bottom`）は画面いっぱいに広がるが、
  //   ⚠ **出典の段は右端の箱しか見えていない。**⚠ **残りは透けているのに押しどまりになっていた。**
  //   ⚠ **「ここ」の印がちょうどその段に入り、⚠ 印から引いても 1px も動かなかった。**
  // ⚠ **同じ操作が 1024x768 と 1440x950 では動いていた。**⚠ **狭い幅だけの話。**
  //   ⚠ **だから、⚠ 比べる相手（PC）も一緒に見る。**⚠ **片方だけだと「元から動かない」と区別できない。**
  name: "地点の印のところから、地図を動かせる",
  path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport: { ...SP, height: 600 },   // 板が低くても、印が出典の横の透けた段に来る高さ
  async check(page) {
    await waitAnswer(page);
    // ⚠ **板が伸びきってから測る**（`CLAUDE.md` §9「器ではなく、落ち着いたことを待つ」）。
    //   ⚠ **答えの字だけで測ると、⚠ 年代のボタンが出る前なので板が短く、
    //   ⚠ 印が板の外に居る。**⚠ **そのままだと、⚠ 壊しても素通りする**（⚠ 実際にそうなった）。
    await waitFor(page, () => document.querySelectorAll("#eras .era").length > 0, "年代のボタン");
    await waitFor(page, () => {
      const a = document.querySelector(".attrib__btn");
      return !!a && a.checkVisibility();
    }, "出典");
    await openPage(page);   // 説明を上げると、積み上げの上の端が、印の高さまで来る
    await page.waitForTimeout(600);
    // ⚠ **印が板の段に入っていることを、⚠ 先に確かめる。**
    //   ⚠ **入っていなければ、⚠ この検査は何も見ていない**（⚠ 幅や板の高さが変われば外れる）。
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
    // ⚠ **地図が動いたかは、⚠ タイルの絵の位置で見る**（⚠ URL は引いただけでは変わらない）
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

    // ⚠ **札の上では動かないこと**（⚠ 打ち消しすぎると、⚠ 今度は札を読めなくなる）
    const label = await page.evaluate(() => {
      const q = document.getElementById("gloss").getBoundingClientRect();
      return { x: Math.round(q.x + q.width / 2), y: Math.round(q.y + q.height / 2) };
    });
    const s = await lookUp(label.x, label.y);
    must(!s.moved, `答えの字を引いたら、⚠ 背面の地図が動いた（${s.before} → ${s.after}）`);
    // ⚠ **出典は押せたままであること**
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

// ⚠ **タブレットの幅**（2026-08-29。⚠ Owner 判断で「このままでよい」）。
//   ⚠ **実測して、⚠ 壊れているところは無かった**（⚠ 横あふれ 0・⚠ 押せるものは 44 以上・
//   ⚠ **700px 以上はすでに PC と同じ扱い**）。
//   ⚠ **だから直さない。**⚠ **かわりに、⚠ 壊れたときに気づけるようにする。**
// ⚠ **横向きは縦が短い**（768〜820px）。⚠ **そこが最初に窮屈になる**ので、⚠ 縦も測る。
const TABLET = [
  { name: "iPad mini 縦", viewport: { width: 768, height: 1024 } },
  { name: "iPad mini 横", viewport: { width: 1024, height: 768 } },
  { name: "iPad Pro 横", viewport: { width: 1366, height: 1024 } },
];
for (const t of TABLET) {
  CASES.push({
    name: `タブレット（${t.name}）でも、散歩中の画面が壊れない`,
    path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport: t.viewport,
    // ⚠ **文字を大きくした状態で測る**（⚠ 端末の文字サイズ設定に相当）。
    //   ⚠ **既定の文字だと、⚠ 板は上限に届かない。**⚠ **届かないと、⚠ 上限の主張は何も見ていない**
    //   （⚠ 実際に、⚠ 上限を 3 倍にしても素通りした）。
    //   ⚠ **横向きは縦が 768px しかない。**⚠ **そこで初めて、⚠ 板が検索窓へ迫る。**
    setup: (page) => page.addInitScript(() => addEventListener("DOMContentLoaded", () => {
      const st = document.createElement("style");
      st.textContent = "html{font-size:20px}";
      document.head.append(st);
    })),
    async check(page) {
      await waitAnswer(page);
      await waitFor(page, () => document.querySelectorAll("#eras .era").length > 0, "年代のボタン");
      // ⚠ **いちばん高くなる状態で測る**（⚠ 畳んだままでは、⚠ 伸びたときを見られない）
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
        // ⚠ **押せるものは 44 を割らない**（⚠ 幅が変わっても同じ）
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
      // ⚠ **横へあふれない**（⚠ 本文が横に流れると、⚠ 読む順が崩れる）
      must(r.horizontalOverflow === 0, `横へ ${r.horizontalOverflow}px あふれている`);
      // ⚠ **柱と検索窓は同じ幅**（⚠ 片方だけ伸びると、⚠ 目の動きが揃わない）
      must(r.columnWidth === r.searchWidth, `柱 ${r.columnWidth}px と検索窓 ${r.searchWidth}px の幅が違う`);
      // ⚠ **板が検索窓を押し出さないことは、⚠ ここでは見ない。**
      //   ⚠ **タブレットでは、⚠ 板が上限に届かない**（⚠ 実測: 文字 20px ＋「なぜそう言える？」を
      //   ⚠ 開いても、⚠ 1024x768 で板の上端 444px ／ 検索窓の下端 72px）。
      //   ⚠ **柱が 760px 広いので、⚠ 中身が縦に伸びない。**
      //   ⚠ **届かない主張を置くと、⚠ 「見ている」ように読めて、⚠ 何も見ていない**
      //   （⚠ 実際に、⚠ 上限を 3 倍にしても素通りした）。
      //   ⚠ **上限が効くのは狭い幅。**⚠ **それは 320px の検査が見ている。**
      must(r.answerVisible && r.answerLength > 10,
        `答えの 1 文が画面に収まっていない（${r.answerLength} 字）`);
      must(r.smallOnes.length === 0, `44 を割る操作要素がある: ${r.smallOnes.join(" / ")}`);
      return `あふれ 0 ／ 柱 ${r.columnWidth}px ／ 答え ${r.answerLength} 字 ／ 44 未満 0 個`;
    },
  });
}

CASES.push({
  // ⚠ **渡せる長さは、⚠ 実測で決めている**（2026-08-29・`tmp/measure-urllen.mjs`）。
  //   ⚠ **50 件 1168 文字 / 100 件 2033 / 500 件 9172 / 700 件 12829 まで開けた。**
  //   ⚠ **1000 件 18172 文字で 431**（⚠ 配信側のヘッダ上限）。
  //   ⚠ **以前は 2000 文字で止めていた。**⚠ **実測の 6 分の 1 で、⚠ 100 件の手前で止まっていた。**
  // ⚠ **だから、⚠ 100 件が渡せることを検査で押さえる**（⚠ 戻したら落ちる）。
  name: "保存が 100 件でも渡せて、多すぎるときは渡さないと言う",
  path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport: SP,
  setup: (page) => page.addInitScript(() => {
    // ⚠ **控えを先に置いてから画面を開く**（⚠ 100 件を手で保存させない）。
    //   ⚠ **形は `saved-places.js` が読むものと同じ。**⚠ 食い違うと、⚠ 画面が 0 件から始まって気づける。
    const list = Array.from({ length: 100 }, (_, i) => ({
      lat: 35.65531 + i * 0.01234, lon: 139.79672 + i * 0.01234,
      name: `東京都江東区豊洲${"一二三四五六七八九十"[i % 10]}丁目`,
      value: ["旧水部", "埋立地", "低地", "台地"][i % 4],
      gloss: "かつて水面で、その後陸地にされた土地",
      at: 1756400000000 + i * 86400000,
    }));
    // ⚠ **`addInitScript` は読み込み直しでも走る。**⚠ **無条件に書くと、⚠ 控えを戻してしまう**
    //   （⚠ 実際に踏んだ: ⚠ 多すぎる控えに入れ替えて読み込み直したら、⚠ 100 件へ戻っていた）。
    if (!localStorage.getItem("konjaku-next-saved-v1"))
      localStorage.setItem("konjaku-next-saved-v1", JSON.stringify(list));
    // ⚠ **共有シートを差し替えて、⚠ 何を渡したかを控える。**
    //   ⚠ **ここが無いと、⚠ 題と説明を落としても気づけない**（⚠ 書き写しに来ない）。
    // ⚠ **控えは読み込み直しで消える**ので、⚠ **数は `sessionStorage` に持ち越す**
    globalThis.__shared = [];
    navigator.share = (d) => {
      globalThis.__shared.push(d);
      sessionStorage.setItem("__shared", String(Number(sessionStorage.getItem("__shared") ?? 0) + 1));
      return Promise.resolve();
    };
  }),
  async check(page) {
    await waitAnswer(page);
    // ⚠ **一覧は画面になった**（2026-09-01）。⚠ **地図の上の板は無い。**
    await page.goto(`${NEXT_BASE}/saved.html`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(400);
    await openLinkRoute(page);
    await page.locator("#handOut").click();
    await waitFor(page, () => globalThis.__shared.length > 0, "共有シートへ渡すもの");
    const provided = await page.evaluate(() => globalThis.__shared[0]);
    // ⚠ **荷物は `#` に載る**（2026-08-30）。⚠ **`?` だと配信元へ届く。**
    must(provided.url && /\/take#\S/.test(provided.url), `リンクに中身が入っていない: ${provided.url}`);
    must(!/[?&]take=/.test(provided.url), `荷物がクエリに載っている: ${provided.url.slice(0, 60)}`);
    // ⚠ **以前の上限（2000）なら、⚠ ここで「渡せません」になっていた**
    must(provided.url.length > 2000,
      `100 件のリンクが 2000 文字以下（${provided.url.length} 文字）。⚠ この検査は何も見ていない`);
    must(provided.url.length <= 12000, `渡す上限を超えている（${provided.url.length} 文字）`);
    // ⚠ **渡すのは URL だけ**（2026-08-31 に主張を入れ替えた）。
    //   ⚠ **前はここで「題と説明が要る」を守っていた。**⚠ **それが不具合のほうだった。**
    //   ⚠ **受け取ったアプリが 1 本の字につなげるので、⚠ 貼っても開けない**
    //     （⚠ Owner が実機で 2 度踏んだ）。⚠ **件数は、⚠ 渡す前の画面で見えている。**
    must(Object.keys(provided).sort().join(",") === "url",
      `共有に URL 以外が混ざっている: ${Object.keys(provided).join(",")}`);
    // ⚠ **地名を入れない**（⚠ 共有シートの先に地名が残る。⚠ `docs/adr/0008` の主旨）
    must(!/豊洲/.test(provided.url), `共有の URL に地名が入っている: ${provided.url.slice(0, 60)}`);

    // ⚠ **多すぎるときは、⚠ 渡さないと言う**（⚠ 黙って切らない）
    await page.evaluate(() => {
      const big = Array.from({ length: 1500 }, (_, i) => ({
        lat: 35 + i * 0.001, lon: 139 + i * 0.001,
        name: "非常に長い名前を持つ架空の町名でリンクを膨らませるための行",
        value: "旧水部", gloss: "かつて水面", at: 1756400000000 + i,
      }));
      localStorage.setItem("konjaku-next-saved-v1", JSON.stringify(big));
    });
    // ⚠ **手渡しは `/saved` が持つ**（2026-09-01）。⚠ **地図へ戻る必要が無い。**
    //   ⚠ **前はここで地図を読み込み直して待っていた。**⚠ **いる場所が `/saved` に変わった。**
    //   ⚠ **直さないと、⚠ 地図の答えを `/saved` で待って止まる。**
    // ⚠ **一覧は画面になった**（2026-09-01）。⚠ **地図の上の板は無い。**
    await page.goto(`${NEXT_BASE}/saved.html`, { waitUntil: "domcontentloaded" });
    await waitFor(page, () => !document.getElementById("crossDev")?.hidden, "別の端末への入口");
    await openLinkRoute(page);
    const previousCount = await page.evaluate(() => Number(sessionStorage.getItem("__shared") ?? 0));
    await page.locator("#handOut").click();
    await waitFor(page, () => document.getElementById("codeNote").textContent, "渡せない知らせ");
    const after = await page.evaluate(() => ({
      text: document.getElementById("codeNote").textContent.trim(),
      providedCount: Number(sessionStorage.getItem("__shared") ?? 0),
    }));
    must(after.providedCount === previousCount, "長すぎるのに渡してしまった");
    must(/渡せません/.test(after.text), `長すぎるときに言っていない: ${after.text}`);
    return `100 件 = ${provided.url.length} 文字を渡した ／ 1500 件は「${after.text}」`;
  },
});

CASES.push({
  // ⚠ **広い幅では、⚠ 柱 1 本にまとめる**（`docs/adr/0068` を取り消したあとの形）。
  //   ⚠ **実際に踏んだ（2026-08-29・1440x950）**: ⚠ `@media (min-width:700px)` に
  //   ⚠ **`#savedSheet` を入れ忘れ、⚠ 保存の板だけ 1424px のまま残っていた**
  //   （⚠ 検索窓と答えの板は 608px）。⚠ **行の幅が 1398px になり、
  //   ⚠ 町名は左端・日付は右端で、⚠ 目が 1400px 動いていた。**
  // ⚠ **幅の値そのものを主張しない**（⚠ 38rem は変わりうる）。
  //   ⚠ **「他の柱とそろっているか」を見る。**⚠ そろえることが決めたこと。
  name: "広い幅では、保存の一覧も他の柱と同じ幅になる",
  path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport: PC,
  async check(page) {
    await waitAnswer(page);
    await waitFor(page, () => !document.getElementById("share").hidden, "判定");
    // ⚠ **地図の側で、⚠ 柱の幅を控える**（⚠ 検索窓と答えの板）
    await page.locator("#save").click();
    await waitFor(page,
      () => document.getElementById("save").getAttribute("aria-pressed") === "true", "保存ずみ");
    const map = await page.evaluate(() => {
      const w = (id) => Math.round(document.getElementById(id).getBoundingClientRect().width);
      return { search: w("bar"), answer: w("bottom"), screen: innerWidth };
    });
    // ⚠ **一覧は画面になった**（2026-09-01）。⚠ **地図の上の板は無い。**
    //   ⚠ **相手が変わっても、⚠ 主張は同じ**: ⚠ **柱の幅がそろっていること。**
    await page.goto(`${NEXT_BASE}/saved.html`, { waitUntil: "domcontentloaded" });
    await waitFor(page, () => document.querySelectorAll("#listItems li").length > 0, "一覧の行");
    const r = await page.evaluate(() => {
      const listView = document.querySelector(".list").getBoundingClientRect();
      const row = document.querySelector("#listItems a").getBoundingClientRect();
      return { listView: Math.round(listView.width), rows: Math.round(row.width), screen: innerWidth };
    });
    // ⚠ **踏んだのは「行が画面の端まで伸びる」形**（⚠ 1398px。⚠ 目が 1400px 動いた）。
    //   ⚠ **そこを見る。**⚠ **地図側の柱と 1px までそろえることは、⚠ いまの製品は満たしていない**
    //   （⚠ 実測 2026-09-01・1280px: ⚠ 一覧 311px ／ 地図側の柱 608px）。
    //   ⚠ **これは今回の変更で起きたのではない。**⚠ **develop でも 311px。**
    //   ⚠ **そろえるかどうかは Owner 判断**なので、⚠ ここでは主張しない。
    must(r.listView < r.screen * 0.7,
      `柱が画面いっぱいに広がっている（${r.listView}px ／ 画面 ${r.screen}px）`);
    // ⚠ **行も柱の中に収まること**（⚠ 実際に踏んだのは、⚠ 行の幅が 1398px になった形）
    must(r.rows <= r.listView, `行が柱からはみ出している（行 ${r.rows}px ／ 柱 ${r.listView}px）`);
    return `一覧 ${r.listView}px ／ 地図側の柱 ${map.search}px（⚠ そろっていない。⚠ 元から）`
      + `／ 画面 ${r.screen}px ／ 行 ${r.rows}px`;
  },
});

CASES.push({
  // ⚠ **合言葉の板**（`docs/adr/0072`）。⚠ **サーバはまだ無い**ので、⚠ **契約どおり返す偽物を置く。**
  //   ⚠ **偽物は `docs/sync-api.md` の形に合わせる。**⚠ **ずれたら、⚠ 本物で動かない。**
  // ⚠ **残り時間の字は、⚠ 返ってきた `ttl_sec` から作られること**を見る。
  //   ⚠ **直書きだと、⚠ 設定を変えたとき画面だけ前の数字のまま残る。**
  //   ⚠ **だから 300 ではなく 600 を返して、⚠ 「10 分」に変わることを確かめる。**
  name: "合言葉を出すと、住所と合言葉と残り時間が出る",
  path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport: SP,
  // ⚠ **本物の口を呼ぶ。**⚠ **期限は環境変数で 600 秒にする**（⚠ 既定は 300）。
  //   ⚠ **画面が `ttl_sec` から文を作っているなら「10 分」になる。**
  //   ⚠ **既定のままだと、⚠ 直書きと区別がつかない。**
  setup: (page) => handoffEndpoint(page, { env: { HANDOFF_TTL_SEC: "600" } }),
  async check(page) {
    await waitAnswer(page);
    await waitFor(page, () => !document.getElementById("share").hidden, "判定");
    await page.locator("#save").click();
    await waitFor(page,
      () => document.getElementById("save").getAttribute("aria-pressed") === "true", "保存ずみ");
    // ⚠ **答えの字の大きさは、⚠ 地図の画面で先に控える**（2026-09-01）。
    //   ⚠ **合言葉は `/saved` へ移したので、⚠ そこに `#gloss` は無い。**
    //   ⚠ **主張は「合言葉が答えより大きい」。**⚠ **比べる相手は変えていない。**
    const answerText = await page.evaluate(() =>
      Math.round(parseFloat(getComputedStyle(document.getElementById("gloss")).fontSize)));
    // ⚠ **一覧は画面になった**（2026-09-01）。⚠ **地図の上の板は無い。**
    await page.goto(`${NEXT_BASE}/saved.html`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(400);
    await page.locator("#crossDev").click();
    await waitFor(page, () => !document.getElementById("code").hidden, "合言葉の板");
    await page.locator("#byCode").click();
    await waitFor(page,
      () => document.getElementById("codeWord").textContent.trim().length > 0, "合言葉");
    const r = await page.evaluate(() => {
      const t = (id) => document.getElementById(id).textContent.trim();
      const word = document.getElementById("codeWord");
      const q = word.getBoundingClientRect();
      return { address: t("codeUrl"), handoffCode: t("codeWord"), note: t("codeLeft"),
               shareMethod: document.getElementById("codeWays").checkVisibility(),
               textSize: Math.round(parseFloat(getComputedStyle(word).fontSize)),
               insideSheet: q.bottom <= innerHeight && q.top >= 0 };
    });
    // ⚠ **合言葉は本物が作る**ので、⚠ 字そのものは決め打ちしない。⚠ **形だけ見る**
    must(/^[0-9A-HJKMNP-TV-Z]{8}$/.test(r.handoffCode), `合言葉の形が違う: ${r.handoffCode}`);
    // ⚠ **画面が出した住所を、⚠ そのまま開く**（⚠ 字を突き合わせない）。
    //   ⚠ **本番では `/take.html` が `/take` へ 307 で寄せられる**（⚠ 実測 2026-08-30）。
    //   ⚠ **手元の配信は寄せないので、⚠ 字で見ていると、⚠ 本番と 1 手ずれても気づけない。**
    //   ⚠ **だから「出した住所が本当に開くか」を見る。**
    must(/\/take$/.test(r.address), `受け取り口の住所が出ていない: ${r.address}`);
    const opened = await page.evaluate(async (u) => {
      // ⚠ **開けないことを、⚠ 例外のまま投げない。**⚠ **何が起きたかを字で返す**
      //   （⚠ 「Failed to fetch」だけだと、⚠ 住所が悪いのか配信が落ちたのか分からない）。
      try {
        const res = await fetch(`${location.protocol}//${u}`, { redirect: "follow" });
        return { status: res.status, text: (await res.text()) };
      } catch (e) { return { status: 0, text: "", failure: String(e).slice(0, 80) }; }
    }, r.address);
    must(opened.status === 200,
      `画面が出した住所が開かない（${r.address} → ${opened.failure ?? opened.status}）`);
    must(/<h1[^>]*>合言葉で受け取る</.test(opened.text),
      `画面が出した住所が、受け取り口ではない（${r.address}）`);
    // ⚠ **ttl_sec から作っていること**（⚠ 600 秒 → 10 分。⚠ 直書きなら 5 分のまま）
    must(/^あと (10 分 0|9 分 5\d) 秒使えます$/.test(r.note), `残り時間が ttl_sec から作られていない: ${r.note}`);
    must(!/消えます/.test(r.note), `「消えます」と言っている: ${r.note}`);
    // ⚠ **合言葉が主役。**⚠ **答えの字より大きい**（⚠ 打ち写すもの）
    must(r.textSize > answerText,
      `合言葉が主役になっていない（合言葉 ${r.textSize}px ／ 答え ${answerText}px）`);
    must(!r.shareMethod, "合言葉が出たのに、渡し方のボタンも残っている");
    must(r.insideSheet, "合言葉が画面に収まっていない");
    return `${r.handoffCode}（${r.textSize}px）／ ${r.address} ／ ${r.note.slice(0, 22)}…`;
  },
});

CASES.push({
  // ⚠ **預けられなかったとき**（`CLAUDE.md` §4-1）。⚠ **できないことから書き始めない。**
  //   ⚠ **代わりにできること（リンク）を、⚠ 開いて見せる。**
  // ⚠ **こちらの都合を、⚠ 相手や回線の都合のように言わない**（⚠ 「取得できませんでした」と書かない）。
  name: "合言葉を出せなかったとき、リンクの道は使えると言う",
  path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport: SP,
  setup: (page) => handoffEndpoint(page, { drop: 503 }),
  async check(page) {
    await waitAnswer(page);
    await waitFor(page, () => !document.getElementById("share").hidden, "判定");
    await page.locator("#save").click();
    await waitFor(page,
      () => document.getElementById("save").getAttribute("aria-pressed") === "true", "保存ずみ");
    // ⚠ **一覧は画面になった**（2026-09-01）。⚠ **地図の上の板は無い。**
    await page.goto(`${NEXT_BASE}/saved.html`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(400);
    await page.locator("#crossDev").click();
    await waitFor(page, () => !document.getElementById("code").hidden, "合言葉の板");
    await page.locator("#byCode").click();
    await waitFor(page, () => document.getElementById("codeNote").textContent.trim().length > 0, "断り");
    const r = await page.evaluate(() => {
      const link = document.getElementById("handOut");
      return { note: document.getElementById("codeNote").textContent.trim(),
               handoffCode: document.getElementById("codeWord").textContent.trim(),
               mainShown: !document.getElementById("codeBody").hidden,
               linkVisible: link.checkVisibility(),
               entry: document.getElementById("byCodeText").textContent.trim() };
    });
    must(r.linkVisible, "代わりの道（リンク）が開いていない");
    must(!r.mainShown && !r.handoffCode,
      `合言葉が出せていないのに、器だけ出している（${JSON.stringify(r.handoffCode)}）`);
    // ⚠ **「取得できませんでした」と書かない**（⚠ 利用者の回線の話に読める）
    must(!/取得できません|通信できません|届いていません/.test(r.note),
      `こちらの都合を、相手や回線の都合のように言っている: ${r.note}`);
    must(r.note === "合言葉を出せませんでした。「リンクを送る」は使えます。", `代わりにできることを言っていない: ${r.note}`);
    must(r.entry === "合言葉で共有", `入口の字が戻っていない: ${r.entry}`);
    return `「${r.note.slice(0, 30)}…」／ リンクの道が開いている`;
  },
});

// ⚠ **合言葉の口は、⚠ 本物の `server/worker.js` を呼ぶ。**⚠ **偽なのは D1 だけ。**
//
// ⚠ **前は「契約どおり返す偽物」を手で書いていた**（2026-08-29 にやめた）。
//   ⚠ **手で書くと、⚠ 本物が返す形を変えたときに、⚠ 画面側の検査だけ古いまま通る**
//   （`CLAUDE.md` §3「同じ問いに答える実装を 2 つ持たない」）。
//   ⚠ **突き合わせるのではなく、⚠ 1 つにした。**
// ⚠ **これで確かめられるのは「画面と口が噛み合っている」まで。**
//   ⚠ **本物の D1 と話せるかは、⚠ 出したあとにしか分からない**（`CLAUDE.md` §1）。
export const handoffEndpoint = async (page, opts = {}) => {
  const W = { default: WORKER_NEXT };
  const db = fakeDb();
  const env = { DB: db, ...(opts.env ?? {}) };
  await page.route("**/api/handoff*", async (route) => send(route, W, env, opts));
  await page.route("**/api/handoff/*", async (route) => send(route, W, env, opts));
  return db;
};
const send = async (route, W, env, opts) => {
  if (opts.drop) return route.fulfill({ status: opts.drop, contentType: "application/json",
                                          body: JSON.stringify({ error: "x" }) });
  const r = route.request();
  const u = new URL(r.url());
  // ⚠ **接続元は、⚠ 本物と同じ見出しで渡す**（⚠ 試行回数を数えるのに使っている）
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
const putPlaces = (page, count) => page.evaluate((n) => {
  const noise = (i) => { const x = Math.sin(i * 12.9898) * 43758.5453; return x - Math.floor(x); };
  const list = Array.from({ length: n }, (_, i) => ({ lat: 35.6 + noise(i) * .1, lon: 139.7 + noise(i + .5) * .1,
    name: `江東区 豊洲${"一二三四五"[i % 5]}丁目`, value: "低地", at: 1756400000000 - i * 5000000 - Math.floor(noise(i + .7) * 5000000) }));
  localStorage.setItem("konjaku-next-saved-v1", JSON.stringify(list));
  dispatchEvent(new StorageEvent("storage", { key: "konjaku-next-saved-v1" }));
}, count);
// 押すたびに知らせを空にしておく。前の知らせが残っていて通る、を避ける
const pressAndRead = async (page, id, key) => {
  await page.evaluate(() => { document.getElementById("codeNote").textContent = ""; });
  await page.locator(`#${id}`).click();
  await waitFor(page, () => document.getElementById("codeNote").textContent, `${id} を押したあとの知らせ`);
  const r = await page.evaluate((key) => {
    const note = document.getElementById("codeNote"), board = document.getElementById("code"), a = note.getBoundingClientRect(), b = board.getBoundingClientRect();
    return { said: note.textContent, expected: KonjakuAnswer.SHARE[key], role: note.getAttribute("role"),
      isInside: a.top >= Math.max(0, b.top) && a.bottom <= Math.min(innerHeight, b.bottom) && a.left >= 0 && a.right <= innerWidth,
      isCut: note.scrollWidth > note.clientWidth || note.scrollHeight > note.clientHeight + 1 || board.scrollWidth > board.clientWidth,
      buttons: ["byCodeText", "handOutText", "handCopyText"].map((x) => document.getElementById(x).textContent).join("、") };
  }, key);
  must(r.said === r.expected, `${id} の知らせが違う: ${r.said}`);
  must(r.isInside && !r.isCut && r.role === "status", `知らせが見えないか、切れている: ${JSON.stringify(r)}`);
  must(r.buttons === "合言葉で共有、リンクを送る、リンクをコピー", `ボタンの字が替わったまま: ${r.buttons}`);
};
for (const [label, hasGzip, onlyLinkFails, bothFail, width, height, scale] of [
  ["390px", true, 800, 1200, 390, 664, 1], ["320px", true, 800, 1200, 320, 568, 1], ["320px・字 200%", true, 800, 1200, 320, 568, 2],
  ["PC", true, 800, 1200, 1280, 800, 1], ["圧縮できないブラウザ・320px・字 200%", false, 150, 300, 320, 568, 2],
]) CASES.push({
  name: `保存した場所が多すぎて渡せないとき、使えない渡し方を勧めず、字が切れない（${label}）`,
  path: "/saved", origin: NEXT_BASE, viewport: { width, height },
  async setup(page) {
    await handoffEndpoint(page);
    await page.addInitScript(({ hasGzip, scale }) => {
      if (!hasGzip) delete globalThis.CompressionStream;
      globalThis.sentLinks = []; navigator.share = async (d) => { sentLinks.push(d.url); };
      addEventListener("DOMContentLoaded", () => { document.documentElement.style.fontSize = `${scale * 100}%`; });
    }, { hasGzip, scale });
  },
  async check(page) {
    const reopen = async () => { await page.locator("#codeClose").click(); await openLinkRoute(page); };
    await putPlaces(page, bothFail);
    await openLinkRoute(page);
    // リンクが先。合言葉はまだ試していないので、勧める
    await pressAndRead(page, "handOut", "tooManyForLink"); await pressAndRead(page, "handCopy", "tooManyForLink");
    // 合言葉も断られたら、どれを押しても同じことを言う。板を開き直しても覚えている
    await pressAndRead(page, "byCode", "tooManyForBoth"); await pressAndRead(page, "handOut", "tooManyForBoth"); await pressAndRead(page, "handCopy", "tooManyForBoth");
    await reopen();
    must(await page.evaluate(() => !document.getElementById("codeNote").textContent), "開き直しても、前の知らせが残っている");
    await pressAndRead(page, "handOut", "tooManyForBoth");
    // ボタンの字がもとに戻る 2.6 秒を過ぎても、残っている
    if (label === "390px") { await page.waitForTimeout(3000); must(await page.evaluate(() => document.getElementById("codeNote").textContent === KonjakuAnswer.SHARE.tooManyForBoth), "読み終わる前に、知らせが消えた"); }
    must(await page.evaluate((n) => KonjakuSaved.load(localStorage).list.length === n && !sentLinks.length, bothFail), "保存が減ったか、多すぎるのに送った");
    // 減って、合言葉なら渡せる
    await putPlaces(page, onlyLinkFails);
    await pressAndRead(page, "handOut", "tooManyForLink");
    await page.locator("#byCode").click();
    await waitFor(page, () => document.getElementById("codeWord").checkVisibility() && document.getElementById("codeWord").textContent.length === 8, "減らしたあとの合言葉");
    await page.locator("#codeBack").click();
    await pressAndRead(page, "handOut", "tooManyForLink");
    // もっと減って、リンクでも渡せる。前の知らせは残さない
    await putPlaces(page, 3);
    await page.locator("#handOut").click();
    await waitFor(page, () => sentLinks.length === 1 && !document.getElementById("codeNote").textContent, "減らしたあとのリンク");
    return `${bothFail} か所はどちらも不可 → ${onlyLinkFails} か所は合言葉だけ → 3 か所はリンクも`;
  },
});

CASES.push({
  name: "合言葉が 2 度断られたあと、1 度めより多いままの一覧で、リンクが合言葉を勧め直さない",
  path: "/saved", origin: NEXT_BASE, viewport: SP,
  setup: (page) => handoffEndpoint(page),
  async check(page) {
    await putPlaces(page, 1150); await openLinkRoute(page);
    await pressAndRead(page, "byCode", "tooManyForBoth");
    await putPlaces(page, 1400); await pressAndRead(page, "byCode", "tooManyForBoth");
    // 1 度めより多いので、合言葉でも渡せないと分かっている
    await putPlaces(page, 1250); await pressAndRead(page, "handOut", "tooManyForBoth"); await pressAndRead(page, "handCopy", "tooManyForBoth");
    return "1150・1400 で断られ、1250 でも「どちらでも渡せない」のまま";
  },
});

CASES.push({
  // 板が画面より長いと、下のほうのボタンを押したとき、見出しの下の知らせは画面の外に在る。
  name: "板を下へ動かしてから押しても、見出しの下の知らせが見え、知らせが無いときは板が動かない（320px・字 200%）",
  path: "/saved", origin: NEXT_BASE, viewport: { width: 320, height: 480 },
  async setup(page) {
    await handoffEndpoint(page);
    page.isFailing = true;
    await page.route("**/api/handoff", (r) => (page.isFailing ? r.fulfill({ status: 503, body: "" }) : r.fallback()));
    await page.addInitScript(() => {
      globalThis.sentLinks = []; navigator.share = async (d) => { sentLinks.push(d.url); };
      addEventListener("DOMContentLoaded", () => { document.documentElement.style.fontSize = "200%"; });
    });
  },
  async check(page) {
    const boardTop = () => page.evaluate(() => document.getElementById("code").scrollTop);
    // 板をいちばん下へ動かし、画面を動かさずに押す（locator の click は、押す前に動かすことがある）
    const pressFromBottom = (id) => page.evaluate((id) => { const board = document.getElementById("code"); board.scrollTop = board.scrollHeight; const before = board.scrollTop; document.getElementById(id).click(); return before; }, id);
    const isNoticeInside = () => page.evaluate(() => { const a = document.getElementById("codeNote").getBoundingClientRect(), b = document.getElementById("code").getBoundingClientRect(); return a.height > 0 && a.top >= Math.max(0, b.top) && a.bottom <= innerHeight; });
    const noticeIs = (key) => page.waitForFunction((key) => document.getElementById("codeNote").textContent === KonjakuAnswer.SHARE[key], key, { timeout: 15000 })
      .catch(async () => { throw new Error(`知らせが「${key}」でない: ${await page.locator("#codeNote").textContent()}`); });
    // 板が下へ動ける長さは、字の種類で 40px ほど変わる。長さの数でなく、いちばん下へ動かすと知らせの所が板の外へ出ることを確かめる
    const mustBeLong = async (px) => { const noticeTop = await page.evaluate(() => document.getElementById("codeNote").offsetTop);
      must(px > noticeTop + 20, `板をいちばん下（${px}px）へ動かしても、知らせの所（${noticeTop}px）が隠れない（この検査が何も見ていない）`); };
    const boardRange = () => page.evaluate(() => { const board = document.getElementById("code"); return board.scrollHeight - board.clientHeight; });
    // 前の知らせを消すだけのとき（多すぎたあと、減ってリンクが送れた）は、板を動かさない
    await putPlaces(page, 800); await openLinkRoute(page);
    await pressFromBottom("handOut"); await noticeIs("tooManyForLink");
    await putPlaces(page, 3); await pressFromBottom("handOut");
    await waitFor(page, () => sentLinks.length === 1 && !document.getElementById("codeNote").textContent, "減らしたあとのリンク");
    const range = await boardRange(), top = await boardTop();
    await mustBeLong(range);
    must(top >= range - 1, `知らせを消しただけで、板が動いた: いちばん下は ${range}px、いまは ${top}px`);
    // 前の知らせも無いとき
    const bottom = await pressFromBottom("handOut");
    await mustBeLong(bottom);
    await waitFor(page, () => sentLinks.length === 2, "送ったリンク");
    must(await boardTop() === bottom, `知らせが無いのに、板が動いた: ${bottom} → ${await boardTop()}`);
    // 合言葉を出せなかった
    await pressFromBottom("byCode"); await noticeIs("cannotIssue");
    must(await isNoticeInside(), "「合言葉を出せませんでした」が、画面の外に在る");
    // 使えなくなった合言葉から、渡し方へ戻したとき
    page.isFailing = false; await pressFromBottom("byCode");
    await waitFor(page, () => document.getElementById("codeWord").checkVisibility() && document.getElementById("codeWord").textContent.length === 8, "合言葉");
    must(await page.evaluate(() => !document.getElementById("codeNote").textContent), "合言葉が出たのに、前の知らせが残っている");
    await page.evaluate(() => { const board = document.getElementById("code"); board.scrollTop = board.scrollHeight; });
    await putPlaces(page, 4); await noticeIs("changed");
    must(await isNoticeInside(), "「保存した場所が変わりました」が、画面の外に在る");
    // 閉じて開くと、知らせは無い
    await page.locator("#codeClose").click(); await openLinkRoute(page);
    must(await page.evaluate(() => !document.getElementById("codeNote").textContent), "開き直しても、前の知らせが残っている");
    return `板を ${bottom}px 下へ動かしてから押しても見える`;
  },
});

// 大きさのほかのわけで、合言葉を出せなかったとき。リンクも長すぎるなら、リンクを勧めない。
for (const [reason, label, fail, width, height, scale] of [
  ["続けて試した（429）", "320px・字 200%", (r) => r.fulfill({ status: 429, contentType: "application/json", body: '{"error":"x"}' }), 320, 568, 2],
  ["サーバが答えられない（503）", "320px", (r) => r.fulfill({ status: 503, body: "" }), 320, 568, 1],
  ["つながらない", "390px", (r) => r.abort(), 390, 664, 1],
  ["返事が来ない", "PC", () => {}, 1280, 800, 1],
]) CASES.push({
  name: `合言葉を出せず、リンクも長すぎるとき、使えないリンクを勧めない（${reason}・${label}）`,
  path: "/saved", origin: NEXT_BASE, viewport: { width, height },
  async setup(page) {
    await handoffEndpoint(page);
    page.isFailing = true;
    await page.route("**/api/handoff", (r) => (page.isFailing ? fail(r) : r.fallback()));
    await lowerLimit(page);
    await page.addInitScript((scale) => {
      globalThis.sentLinks = []; navigator.share = async (d) => { sentLinks.push(d.url); };
      addEventListener("DOMContentLoaded", () => { document.documentElement.style.fontSize = `${scale * 100}%`; });
    }, scale);
  },
  async check(page) {
    await putPlaces(page, 800); await openLinkRoute(page);
    // どの順に押しても、使えない渡し方を勧めない
    await pressAndRead(page, "byCode", "codeFailedNoLink"); await pressAndRead(page, "handOut", "tooManyForLink");
    await pressAndRead(page, "byCode", "codeFailedNoLink"); await pressAndRead(page, "handCopy", "tooManyForLink");
    await pressAndRead(page, "byCode", "codeFailedNoLink");
    if (label === "390px") { await page.waitForTimeout(3000); must(await page.evaluate(() => document.getElementById("codeNote").textContent === KonjakuAnswer.SHARE.codeFailedNoLink), "読み終わる前に、知らせが消えた"); }
    // 減って、リンクで渡せる。前の知らせは残さず、合言葉が出ないときの字は「リンクを送る」を勧める
    await putPlaces(page, 3); await page.locator("#handOut").click();
    await waitFor(page, () => sentLinks.length === 1 && !document.getElementById("codeNote").textContent, "減らしたあとのリンク");
    await pressAndRead(page, "byCode", "cannotIssue");
    // 大きすぎると分かっている量なら、ほかのわけで出せなくても「少したってから」と言わない
    page.isFailing = false; await putPlaces(page, 1200); await pressAndRead(page, "byCode", "tooManyForBoth");
    page.isFailing = true; await pressAndRead(page, "byCode", "tooManyForBoth");
    return "合言葉 → リンク → 合言葉 と押しても、食い違わない";
  },
});

CASES.push({
  name: "受け取り口で合言葉を打つと、そのまま一覧へ進む",
  path: "/take", origin: NEXT_BASE, viewport: PC,
  setup: (page) => handoffEndpoint(page),
  async check(page) {
    // ⚠ **預けるところから、⚠ 本物の口を通す**（⚠ 合言葉を手で決めない）。
    const code = await page.evaluate(async () => {
      const compressed = async (t) => {
        const s = new Blob([t]).stream().pipeThrough(new CompressionStream("gzip"));
        return KonjakuSaved.bytes2b64(new Uint8Array(await new Response(s).arrayBuffer()));
      };
      const list = [
        { lat: 35.65531, lon: 139.79672, name: "東京都江東区豊洲三丁目", value: "旧水部", at: 3 },
        { lat: 35.64, lon: 139.79, name: "東京都江東区東雲一丁目", value: "埋立地", at: 2 },
      ];
      const payload = await KonjakuSaved.toText(list, compressed);
      const res = await fetch("/api/handoff", { method: "POST",
        headers: { "content-type": "application/json" }, body: JSON.stringify({ payload }) });
      return (await res.json()).code;
    });
    must(/^[0-9A-HJKMNP-TV-Z]{8}$/.test(code ?? ""), `合言葉を預けられていない: ${code}`);
    // ⚠ **打ち写しの揺れを、⚠ 実際に入れて確かめる**（⚠ 小文字と区切り）
    await page.locator("#recvIn").fill(
      code.toLowerCase().replace(/^(.{4})(.{4})$/, "$1-$2"));
    await page.locator("#recvGo").click();
    // ⚠ **見せてから押してもらう一歩は無い**（2026-08-30。⚠ Owner 判断）。
    //   ⚠ **そのまま一覧へ進む。**⚠ **何が起きたかは、⚠ 進んだ先で字にする**（`docs/adr/0026`）。
    await waitFor(page, () => document.querySelectorAll("#listItems li").length > 0, "一覧の行");
    const r = await page.evaluate(() => ({
      path: location.pathname,
      // ⚠ **言ったあと、⚠ URL から数を落とす**（⚠ 読み込み直しで、⚠ また同じことを言わない）
      remaining: new URL(location.href).searchParams.has("added"),
      said: document.getElementById("listSaid").textContent.trim(),
      isVisible: document.getElementById("listSaid").checkVisibility(),
      rows: document.querySelectorAll("#listItems li").length,
      classNames: (JSON.parse(localStorage.getItem("konjaku-next-saved-v1") ?? "[]")[0] ?? {}).name,
      cached: JSON.parse(localStorage.getItem("konjaku-next-saved-v1") ?? "[]").length,
    }));
    must(/\/saved$/.test(r.path), `一覧へ進んでいない（いま ${r.path}）`);
    must(r.cached === 2, `足したのに控えが 2 件でない（${r.cached} 件）`);
    must(r.rows === 2, `一覧に並んでいない（${r.rows} 行）`);
    must(r.classNames === "東京都江東区豊洲三丁目", `名前が欠けている: ${JSON.stringify(r.classNames)}`);
    // ⚠ **押したのに無言にしない**（`docs/adr/0026`）
    must(r.isVisible && /2 件を足しました/.test(r.said),
      `何を足したかを言っていない: ${JSON.stringify(r.said)}`);
    must(!r.remaining, "言ったあとも URL に数が残っている（⚠ 読み込み直しで、また同じことを言う）");
    return `${code} を小文字と区切りつきで打って ${r.path} へ ／「${r.said}」`;
  },
});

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
    await start(page);
    const look = () => page.evaluate(() => { const go = document.getElementById("recvGo"); return { text: go.textContent, cannotPress: go.getAttribute("aria-disabled"), opacity: getComputedStyle(go).opacity, target: document.activeElement.id, path: location.pathname + location.search }; });
    await waitFor(page, () => document.getElementById("recvGo").textContent === "受け取っています", "待つあいだの字");
    // 焦点は、重ねて押す前に見る（重ねて押すと、焦点も移る）。外れるのは次に描くとき
    await page.evaluate(() => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok))));
    const { target } = await look();
    must(target === again, `待つあいだに、焦点が外れた: ${target || "どこにも無い"}`);
    await page.locator("#recvGo").press("Enter"); await page.locator("#recvGo").dispatchEvent("click"); await page.locator("#recvIn").press("Enter");
    const waiting = await look();
    must(waiting.cannotPress === "true" && waiting.opacity === "0.6", `待つあいだ、押せないことが見えない: ${JSON.stringify(waiting)}`);
    must(waiting.path === "/take", `画面が移った: ${JSON.stringify(waiting)}`);
    must(heard === 1, `聞いた回数が 1 でない: ${heard}`);
    await answer();
    await waitFor(page, () => document.getElementById("recvGo").textContent === "受け取る", "戻った字");
    const ended = await look();
    must(ended.cannotPress === null && ended.opacity === "1", `終わったのに、押せない見た目のまま: ${JSON.stringify(ended)}`);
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

// ---- 地図を開いたまま、ほかのタブで保存した場所が変わったとき（docs/adr/0065 の追記） ----
//   前は、開いたときの一覧を丸ごと書いていたので、ほかのタブで足したものが消え、外したものが戻った。
//   1 つの器に 2 つのタブを開いて見る。最初から浦安が 1 件入っている。
//   待つのは、いつも画面か控えの変化。決まった時間では待たない。
//   別の器で開くので、走り終わりの「外へ出た本数」には入らない（判定の材料は地理院から取っている）。
const SAVED_KEY = "konjaku-next-saved-v1";
const pointNames = { "豊洲": [35.6553, 139.7967], "浦安": [35.6536, 139.9021], "春日部": [35.9756, 139.7523], "東雲": [35.64, 139.79] };
const toPoint = (name, add = {}) => ({ lat: pointNames[name][0], lon: pointNames[name][1], name: name, value: "低地", meiji: null, at: 1, ...add });
// 押したあと、控えに書き終わるまで待つ。同じ順番の列に並び、自分の番が来たら、先の分は終わっている
const waitForWrite = (t) => t.evaluate((k) => navigator.locks.request(k, () => {}), SAVED_KEY);
// 控えを変える順番を、このタブが持ったままにする。放すのは releaseTurn()
const holdTurn = (t) => t.evaluate((k) => new Promise((held) => {
  navigator.locks.request(k, () => new Promise((release) => { window.releaseTurn = release; held(); }));
}), SAVED_KEY);
const viewInTab = async (page, inspect, { cached: cache = JSON.stringify([toPoint("浦安")]), setup } = {}) => {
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
      stopped.asked = new Promise((f) => { stopped.arrived = f; });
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
    const open = async (path, { stopNotice = false, withoutLocks = false } = {}) => {
      const t = await sandbox.newPage();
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
    const deposit = (t, list) => t.evaluate(async (list) => {
      const res = await fetch("/api/handoff", { method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ payload: await KonjakuSaved.toText(list, null) }) });
      return (await res.json()).code;
    }, list);
    const r = await inspect({ open, map, mark, waitForMark, click, raw, load: read, sameItem, deposit, stopped });
    must(!exceptions.length, `JSエラー: ${exceptions[0]}`);
    return r;
  } finally { await sandbox.close(); }
};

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
    stopped.letGo(); await A.waitForFunction(() => window.townNameLoaded);
    await sameItem(A, ["浦安", "春日部", "豊洲"], "待つあいだに、ほかのタブで足した");
    must((await read(A)).filter((r) => r.name === "届いた町名").length === 2, "町名が書き足されていない");
    // 待つあいだに、ほかのタブで外された
    await A.evaluate(() => { window.townNameLoaded = false; });
    await click(A);   // 外す
    stopped.stop(); await click(A); await stopped.asked;
    const C = await map("豊洲"); await click(C);
    await sameItem(C, ["浦安", "春日部"], "ほかのタブで外した");
    stopped.letGo(); await A.waitForFunction(() => window.townNameLoaded);
    await sameItem(A, ["浦安", "春日部"], "外したあとに町名が届いた");
    return "足されたものは残り、町名は入り、外されたものは戻らない";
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

// ---- 一覧（/saved）を開いたまま、ほかのタブで保存した場所が変わったとき ----
//   前は、開いたときの一覧を出し続け、別の端末へ渡す荷物にも古い一覧を入れていた。
const listView = (t) => t.evaluate(() => {
  const isVisible = (id) => document.getElementById(id).checkVisibility();
  return { rows: [...document.querySelectorAll("#listItems a")].map((e) => e.getAttribute("href")), itemCount: document.getElementById("listN").textContent,
    name: [...document.querySelectorAll("#listItems .list__name")].map((e) => e.textContent),
    empty: isVisible("listEmpty"), emptyText: document.querySelector(".list__emptyH").textContent, note: isVisible("listNote"),
    entry: isVisible("crossDev"), sheet: isVisible("code"), handoffCode: document.getElementById("codeWord").textContent.trim() };
});
const rowsOf = (t, n, caseName) => t.waitForFunction((n) => document.querySelectorAll("#listItems li").length === n, n, { timeout: 8000 })
  .catch(async () => { throw new Error(`${caseName}: 一覧が ${(await listView(t)).rows.length} 行のまま（${n} 行のはず）`); });
const put = (t, list) => t.evaluate(([k, v]) => localStorage.setItem(k, v),
  [SAVED_KEY, typeof list === "string" ? list : JSON.stringify(list)]);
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
const many = (n, from = 0) => Array.from({ length: n }, (_, i) => ({ lat: 34 + (i + from) * 0.01, lon: 135, name: `場所 ${i + from}`, value: "低地", meiji: null, at: 1 }));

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

// ---- 保存を押した直後の 1 行と、元に戻す（2026-12-30） ----
const said = (t) => t.evaluate(() => {
  const d = document.getElementById("did"), button = d.querySelector(".did__go"), s = document.getElementById("save");
  return { text: d.querySelector("span")?.textContent ?? "", button: button?.checkVisibility() ? button.textContent : "",
    linkTarget: button?.getAttribute("href") ?? null, mark: s.innerText.replace(/\s+/g, " ").trim(), roleName: d.getAttribute("role") };
});
const shouldSay = async (t, needed, caseName) => {
  const r = await said(t);
  for (const k of Object.keys(needed)) must(r[k] === needed[k], `${caseName}: ${k}が「${r[k]}」。「${needed[k]}」のはず`);
};
const savedCount = (t) => t.isCounted.filter((e) => e.event_type === "save_place").length;
const disableWriting = (t) => t.evaluate(() => {
  window.originalSetItem = Storage.prototype.setItem;
  Storage.prototype.setItem = () => { throw new DOMException("満杯", "QuotaExceededError"); };
});
const enableWriting = (t) => t.evaluate(() => { Storage.prototype.setItem = window.originalSetItem; });
const threeItems = JSON.stringify([toPoint("春日部", { at: 3 }), toPoint("豊洲", { at: 2, meiji: "水面", gloss: "説明" }), toPoint("浦安")]);
const doneText = { text: "この端末に保存しました", button: "保存した場所を見る →", linkTarget: "./saved", mark: "★ 保存" };
const removedText = { text: "保存した場所から外しました", button: "元に戻す", mark: "☆ 保存" };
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

// ---- 壊れた控えに、どの画面からも書かない ----
//   書かないのは、控えの全体が読めないときだけ。一部の行だけ読めないときは、読めない行を残したまま書く（下の 2 件）。
//   壊れ方ごとの違いは test/unit/saved.test.mjs が見る。ここは 4 つの画面を通す。
const broken = '[{"lat":35.65';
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

// ---- 「くわしく →」1 回で、同じ場所の読み物へ ----
for (const [width, height] of [[320, 640], [390, 844], [1280, 800]]) CASES.push({
  name: `「くわしく →」を 1 回押すと、同じ場所の読み物が開く（${width}px）`,
  path: "/", origin: NEXT_BASE, viewport: { width: width, height: height },
  async setup(page) {
    page.sent = [];
    page.on("request", (q) => { if (/\/api\/events$/.test(q.url())) page.sent.push(JSON.parse(q.postData())); });
    // 足元の判定を止めておき、場所が決まる前を見る
    page.verdictsOf = {}; page.verdictsOf.waitFor = new Promise((f) => { page.verdictsOf.letGo = f; });
    await page.route("**/*.geojson", async (r) => { await page.verdictsOf.waitFor; await r.fallback(); });
  },
  async check(page) {
    const before = await page.locator("#deepLink").isVisible();
    page.verdictsOf.letGo();
    must(!before, "場所が決まる前から出ている（⚠ 押すと、場所の無い読み物が開く）");
    await waitAnswer(page); await waitEras(page);
    // 既定の場所のままでは、行き先が古くても気づけない。動かしてから見る
    if (width < 700) { await chooseOnMap(page); await openPage(page); }
    const r = await page.evaluate(() => {
      const top = (s) => { const e = document.querySelector(s); return e.checkVisibility() ? Math.round(e.getBoundingClientRect().top) : null; };
      return { button: [...document.querySelectorAll('a[href*="deep"]')].filter((a) => a.checkVisibility()).map((a) => a.textContent.trim()),
        level: [top("#save"), top("#deepLink")].filter((y) => y !== null) };
    });
    must(r.button.join() === "くわしく →", `読み物への口が「くわしく →」1 つでない: ${r.button.join("・")}`);
    // 狭い幅の保存は、答えの段の右端に在る
    if (width >= 700) must(new Set(r.level).size === 1, `保存・くわしく が 1 段に並んでいない（上端 ${r.level.join(" ")}）`);
    must(await page.locator("#why").isVisible() === (width >= 700), "「なぜそう言える？」は、広い幅だけに出す");
    must(!page.sent.some((e) => e.event_type === "detail_view"), "やめたはずの detail_view を送っている");
    const point = await answerPlace(page);
    await page.locator("#deepLink").click();
    await page.waitForURL(/\/deep\?/);
    const [lat, lon] = new URL(page.url()).searchParams.get("ll").split(",").map(Number);
    must(isSamePlace(point, { lat, lon }), `別の場所の読み物が開いた: ${page.url()}`);
    await waitFor(page, () => (document.getElementById("gloss")?.textContent ?? "").trim().length > 2, "読み物の答え");
    return `1 回・${lat},${lon}・口は 1 つ・1 段`;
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

// ---- 「別の端末に共有」を押したら、板が必ず見える範囲に出る ----
//   一覧が長いほど、ボタンはページの下に在る。板をページに留めていたときは、
//   20 件で板が画面の外に出て、押しても何も起きないように見えた。
for (const [caseName, itemCount, width, height, fontScale] of [
  ["20 件", 20, 390, 844, 1], ["20 件・広い幅", 20, 1280, 800, 1],
  ["2 件・狭い幅・字 200%", 2, 320, 640, 2], ["20 件・背の低い画面", 20, 667, 375, 1],
]) for (const canShow of [true, false]) CASES.push({
  name: `渡す板は、押したら見える所に出る（${caseName}・合言葉を${canShow ? "出せた" : "出せなかった"}）`,
  path: "/saved", origin: NEXT_BASE, viewport: { width: width, height: height },
  setup: async (page) => {
    await page.route("**/api/handoff", (r) => r.fulfill(canShow
      ? { status: 200, contentType: "application/json", body: JSON.stringify({ code: "AB3CD4EF", ttl_sec: 300 }) }
      : { status: 503, contentType: "application/json", body: "{}" }));
    await page.addInitScript(([itemCount, fontScale]) => {
      localStorage.setItem("konjaku-next-saved-v1", JSON.stringify(Array.from({ length: itemCount }, (_, i) =>
        ({ lat: 35 + i / 100, lon: 139, name: `場所 ${i + 1}`, value: "低地", at: 1 }))));
      addEventListener("DOMContentLoaded", () => { document.documentElement.style.fontSize = `${fontScale * 100}%`; });
    }, [itemCount, fontScale]);
  },
  async check(page) {
    const measure = () => page.evaluate(() => {
      const r = document.getElementById("code").getBoundingClientRect();
      const band = document.querySelector(".tabs"), bottom = band?.checkVisibility() ? band.getBoundingClientRect().top : innerHeight;
      return { top: Math.round(r.top), bottomGap: Math.round(bottom - r.bottom), left: Math.round(r.left),
        right: Math.round(document.documentElement.clientWidth - r.right), y: Math.round(scrollY),
        // 広い幅では、一覧だけが中で動く（read-wide.css）
        listView: Math.round(document.getElementById("list").scrollTop) };
    });
    const isVisible = (r, whenAt) => {
      must(r.top >= 0 && r.bottomGap >= 0, `${whenAt}: 板が見える範囲から出ている: ${JSON.stringify(r)}`);
      must(r.left >= 0 && Math.abs(r.left - r.right) <= 1, `${whenAt}: 板が左右の真ん中に無い: ${JSON.stringify(r)}`);
    };
    await waitFor(page, () => document.getElementById("crossDev").checkVisibility(), "ボタン");
    // 狭い幅では、ボタンを下に留めているので、動かさなくても押せる。いちばん下まで動かして押す
    await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
    await page.locator("#crossDev").click();
    await waitFor(page, () => document.getElementById("code").checkVisibility(), "板");
    const pressed = await measure();
    must(pressed.y > 0 || pressed.listView > 0, "ページも一覧も動かさずに押せた（この検査が何も見ていない）");
    isVisible(pressed, "押したとき");
    must(await page.evaluate(() => document.activeElement.id) === "code", "板へフォーカスが移っていない（読み上げで気づけない）");
    // ページを動かしても、板は残る
    await page.evaluate(() => scrollTo(0, 0)); isVisible(await measure(), "ページを上まで動かしたとき");
    await page.evaluate((y) => scrollTo(0, y), pressed.y);
    // 板が画面より高くても、中を動かせば、終わりまで読めて「閉じる」を押せる
    const button = await page.evaluate(() => {
      const c = document.getElementById("code"), b = document.getElementById("codeClose");
      c.scrollTop = c.scrollHeight;
      const r = b.getBoundingClientRect();
      return { isHit: document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === b, x: c.scrollWidth - c.clientWidth };
    });
    must(button.isHit && button.x <= 0, `板の終わりまで行けない: ${JSON.stringify(button)}`);
    await page.locator("#codeClose").click();
    const after = await page.evaluate(() => ({ focus: document.activeElement.id, y: Math.round(scrollY) }));
    must(after.focus === "crossDev" && after.y === pressed.y, `閉じたら、見ていた所から動いた: ${JSON.stringify(after)}（前 ${pressed.y}）`);
    return `板の上 ${pressed.top}px・左右 ${pressed.left}px・閉じると元の位置`;
  },
});

// ---- 狭い幅の一覧: 合言葉の板は、一覧の上に重なる ----
//   開いているあいだ、後ろは動かず、押せず、読み上げもされない。閉じると、見ていた所とボタンへ戻る。
const seedList = (itemCount, fontScale = 1) => async (page) => {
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
const runAll = async (page, y) => {
  const before = await page.evaluate(() => window.ran);
  await page.mouse.move(SP.width / 2, y); await page.mouse.wheel(0, 600);
  await page.waitForFunction((n) => window.ran > n, before, { timeout: 8000 });
};
const sheetStatus = (page) => page.evaluate(() => {
  const sheet = document.getElementById("code"), top = document.elementFromPoint(innerWidth / 2, 4);
  return { isShown: sheet.checkVisibility(), focus: document.activeElement.id, y: Math.round(scrollY),
    scrim: top.id === "phoneVeil", roleName: sheet.getAttribute("role"),
    pressableBehind: [...document.querySelectorAll("a[href],button,summary")].filter((e) => !sheet.contains(e) && !e.closest("[inert]")).length };
});
CASES.push({
  name: "狭い幅の合言葉の板は、一覧の上に重なり、後ろは動かず、Esc でも閉じる",
  path: "/saved", origin: NEXT_BASE, viewport: SP, setup: seedList(20),
  async check(page) {
    const open = async () => {
      await page.locator("#crossDev").click();
      await waitFor(page, () => document.getElementById("code").checkVisibility(), "板");
    };
    const isOverlapping = async (whenAt, y) => {
      const r = await sheetStatus(page);
      must(r.isShown && r.scrim && r.roleName === "dialog" && !r.pressableBehind && r.y === y && r.focus === "code", `${whenAt}: ${JSON.stringify(r)}`);
    };
    const cameBack = async (whenAt, y) => {
      const r = await sheetStatus(page);
      must(!r.isShown && !r.scrim && r.roleName === null && r.pressableBehind > 0 && r.y === y && r.focus === "crossDev", `${whenAt}: ${JSON.stringify(r)}`);
    };
    await waitFor(page, () => document.getElementById("crossDev").checkVisibility(), "ボタン");
    must((await sheetStatus(page)).pressableBehind > 20, "一覧の行が押せない（この検査が何も見ていない）");
    await runAll(page, 300);
    const y = (await sheetStatus(page)).y;
    must(y > 0, "板が無いのに、回しても一覧が動かない（この検査が何も見ていない）");
    await open(); await isOverlapping("開いた", y);
    // 後ろの上でも、板の上でも、回して一覧が動かない
    await runAll(page, 60); await runAll(page, SP.height - 60); await isOverlapping("回した", y);
    // 幕を押しても閉じない（打ち写している途中で、触れて消えないように）
    await page.mouse.click(SP.width / 2, 60); await isOverlapping("幕を押した", y);
    // 読み上げに届くのは、板の中だけ
    const c = await page.context().newCDPSession(page);
    const { nodes } = await c.send("Accessibility.getFullAXTree");
    const arrives = nodes.filter((n) => !n.ignored && ["link", "button", "heading"].includes(n.role?.value)).map((n) => n.name.value);
    must(arrives.map((x) => x.replace(/ .*/, "")).sort().join() === ["別の端末に共有", "合言葉で共有", "リンクを送る", "リンクをコピー", "閉じる"].sort().join(), `板のほかも読み上げに届く: ${arrives.join("・")}`);
    await page.keyboard.press("Escape"); await cameBack("Esc", y);
    await open(); await page.locator("#codeClose").click(); await cameBack("閉じるを押した", y);
    // 出したまま横に回しても、板と合言葉は残る。広い幅では重ねない
    await open(); await page.locator("#byCode").click(); await waitFor(page, () => document.getElementById("codeWord").textContent === "WWWWWWWW", "合言葉");
    await page.setViewportSize(PC);
    await waitFor(page, () => document.getElementById("phoneVeil").hidden && document.querySelector("#listItems a").getAttribute("href").startsWith("./deep?"), "広い幅の形");
    const isWide = await sheetStatus(page);
    must(isWide.isShown && isWide.roleName === null && isWide.pressableBehind > 20 && await page.locator("#codeWord").textContent() === "WWWWWWWW", `広い幅にしたら: ${JSON.stringify(isWide)}`);
    await page.setViewportSize(SP);
    await waitFor(page, () => !document.getElementById("phoneVeil").hidden && document.querySelector("#listItems a").getAttribute("href").startsWith("./?"), "狭い幅の形");
    // ほかのタブで全部外したら、板も幕も消え、フォーカスは「← 地図」へ
    await page.evaluate(() => { const k = "konjaku-next-saved-v1"; localStorage.setItem(k, "[]"); dispatchEvent(new StorageEvent("storage", { key: k })); });
    const absent = await sheetStatus(page);
    must(!absent.isShown && !absent.scrim && absent.pressableBehind > 0 && absent.focus === "phoneBack", `全部外したら: ${JSON.stringify(absent)}`);
    return "重なる・動かない・Esc と閉じるで戻る・回しても残る";
  },
});
// ---- 共有の板と「戻る」、2 度目の合言葉 ----
for (const [name, size] of [["狭い幅", SP], ["広い幅", PC]]) CASES.push({
  name: `共有の板は「戻る」で板だけが閉じ、使える間は同じ合言葉を出す（${name}）`, path: "/about", origin: NEXT_BASE, viewport: size,
  async setup(page) {
    page.deposited = 0; let n = 0;
    await seedList(20)(page);
    await page.route("**/api/handoff", (r) => { page.deposited++; return r.fulfill({ json: { code: `WWWWWWW${++n}`, ttl_sec: 300 } }); });
    // 時計だけを進められるようにする（5 分は待てない）
    await page.addInitScript(() => { const original = Date.now; window.advanced = 0; Date.now = () => original() + window.advanced; });
  },
  async check(page) {
    await page.goto(`${NEXT_BASE}/saved`); await waitFor(page, () => document.getElementById("crossDev").checkVisibility(), "ボタン");
    const inspect = () => page.evaluate(() => ({ path: location.pathname, sheet: document.getElementById("code").checkVisibility(), focus: document.activeElement.id,
      word: document.getElementById("codeWord").textContent, rest: document.getElementById("codeLeft").textContent, note: document.getElementById("codeNote").textContent, historyLength: history.length }));
    const open = async () => { await page.locator("#crossDev").click(); await waitFor(page, () => document.getElementById("byCode").checkVisibility(), "渡し方"); };
    const show = async () => { await open(); await page.locator("#byCode").click(); await waitFor(page, () => document.getElementById("codeWord").checkVisibility(), "合言葉"); return inspect(); };
    const closed = async (whenAt) => { await waitFor(page, () => !document.getElementById("code").checkVisibility() && !history.state?.["共有"], `${whenAt}: 閉じること`);
      const r = await inspect(); must(r.path === "/saved" && r.focus === "crossDev", `${whenAt}: ${JSON.stringify(r)}`); };
    // 知らせの場所は、空でも消さない。先に在るので、出たときに読み上げられる
    await open(); must(await page.evaluate(() => { const e = document.getElementById("codeNote"); return !e.textContent && getComputedStyle(e).display !== "none"; }), "知らせの場所が、空のときに消えている");
    await page.locator("#codeClose").click(); await closed("開いただけで閉じる");
    const one = await show();
    must(one.word === "WWWWWWW1" && /^あと (5 分 0|4 分 5\d) 秒使えます$/.test(one.rest), `1 度目: ${JSON.stringify(one)}`);
    await page.evaluate(() => history.back()); await closed("戻る");
    await page.evaluate(() => { window.advanced += 30000; });
    const two = await show();
    must(two.word === one.word && page.deposited === 1 && /^あと 4 分 (30|2\d) 秒使えます$/.test(two.rest), `2 度目: ${page.deposited} 回送った ${JSON.stringify(two)}`);
    await page.locator("#codeClose").click(); await closed("閉じる");
    // 開いて閉じるたびに履歴が積もらない
    const before = (await inspect()).historyLength; await open(); await page.locator("#codeClose").click(); await closed("もう一度閉じる");
    must((await inspect()).historyLength === before, "開いて閉じるたびに、履歴が増える");
    // 広い幅では、板を出したまま別の場所を選べる。閉じて履歴が戻っても、選んだ場所を覚えている
    if (name === "広い幅") {
      await open(); await page.locator("#listItems a").nth(2).click();
      await waitFor(page, () => history.state?.["読む"]?.lat === 35.02, "選んだ場所");
      await page.locator("#codeClose").click(); await closed("選んで閉じる");
      must(await page.evaluate(() => history.state?.["読む"]?.lat) === 35.02, "板を閉じたら、選んだ場所が前のものに戻った");
    }
    // 期限が来たら、開いたままでも消える。押すと新しく出す
    await show(); await page.evaluate(() => { window.advanced += 300000; });
    await waitFor(page, () => document.getElementById("codeNote").textContent !== "", "期限の断り");
    const expired = await inspect();
    const notice = () => page.evaluate(() => {
      const rect = (id) => document.getElementById(id).getBoundingClientRect(), heading = rect(document.getElementById("codeTitle").checkVisibility() ? "codeTitle" : "codeBack");
      const e = document.getElementById("codeNote"), next = rect(document.getElementById("byCode").checkVisibility() ? "byCode" : "codeBody"), q = e.getBoundingClientRect();
      return { roleName: e.getAttribute("role"), isVisible: e.checkVisibility(), fromTop: Math.round(q.top - heading.bottom), toBottom: Math.round(next.top - q.bottom) };
    });
    const actual = await notice();
    must(actual.isVisible && actual.roleName === "status" && actual.fromTop >= 0 && actual.fromTop <= 16 && actual.toBottom >= 0, `知らせが、見出しのすぐ下に無い: ${JSON.stringify(actual)}`);
    must(expired.sheet && !expired.word && expired.note === "この合言葉は、時間を過ぎたので使えません。" && page.deposited === 1, `期限: ${page.deposited} 回 ${JSON.stringify(expired)}`);
    await page.locator("#byCode").click(); await waitFor(page, () => document.getElementById("codeWord").checkVisibility(), "新しい合言葉");
    const third = await inspect(); must(third.word === "WWWWWWW2" && third.note === "" && page.deposited === 2, `出し直し: ${JSON.stringify(third)}`);
    // 板を出したまま読み込み直しても、「戻る」は空振りしない。合言葉は忘れる
    await page.reload(); await waitFor(page, () => document.getElementById("byCode").checkVisibility(), "読み込み直したあとの板");
    await page.evaluate(() => history.back()); await closed("読み込み直して戻る");
    await page.evaluate(() => history.back()); await page.waitForURL(/\/about$/);
    return "戻るで板だけ・2 度目も同じ・期限で消える・もう一度戻ると前の画面";
  },
});
CASES.push({
  name: "一覧から受け取り口へ行って受け取ると、次の「戻る」1 回で前の画面へ", path: "/about", origin: NEXT_BASE, viewport: SP,
  check: (page) => viewInTab(page, async ({ open, deposit }) => {
    const L = await open("/about");
    await L.evaluate(() => { location.href = "/saved"; }); await L.waitForURL(/\/saved$/);
    const receive = async (text) => {
      await L.locator("#takeLink").click(); await L.waitForURL(/\/take$/);
      await L.locator("#recvIn").fill(await deposit(L, [toPoint("春日部"), toPoint("東雲")])); await L.locator("#recvGo").click();
      await L.waitForURL(/\/saved$/); await waitFor(L, () => document.getElementById("listSaid")?.checkVisibility(), "何件足したか");
      must(await L.locator("#listSaid").textContent() === text, `言い方が違う: ${await L.locator("#listSaid").textContent()}`);
      must(await L.evaluate(() => sessionStorage.getItem("konjaku.received")) === null, "受け取った件数を、置いたままにしている");
    };
    await receive("2 件を足しました。"); await rowsOf(L, 2, "受け取った");
    await L.evaluate(() => { document.getElementById("listSaid").hidden = true; });
    await receive("2 件とも、もう保存してありました。");
    // 上の「← 保存した場所」でも、一覧が 2 つ並ばない
    await L.locator("#takeLink").click(); await L.waitForURL(/\/take$/);
    await L.locator("#phoneBack").click(); await L.waitForURL(/\/saved$/);
    await L.evaluate(() => history.back()); await L.waitForURL(/\/about$/, { timeout: 5000 });
    return "受け取る 2 回 → 戻る 1 回で前の画面";
  }, { cached: "[]" }),
});
for (const [width, height, fontScale, stays] of [[390, 664, 1, true], [320, 568, 1, true], [390, 664, 2, false], [320, 568, 2, false], [667, 375, 1, false]]) CASES.push({
  name: `狭い幅の一覧と合言葉の板が、切れず、44px を割らない（${width}x${height}${fontScale > 1 ? "・字 200%" : ""}）`,
  path: "/saved", origin: NEXT_BASE, viewport: { width: width, height: height }, setup: seedList(20, fontScale),
  async check(page) {
    await waitFor(page, () => document.getElementById("crossDev").checkVisibility(), "ボタン");
    const listView = await page.evaluate(() => {
      const items = document.querySelector(".list__give").getBoundingClientRect(), offenders = [];
      for (const e of document.querySelectorAll(".phoneBack,.list__a,.list__name,.list__past-v,.list__go,.list__hand,.list__take,.menu__btn,.star")) {
        const q = e.getBoundingClientRect();
        if (q.left < 0 || q.right > innerWidth || e.scrollWidth > e.clientWidth + 1 && e.clientWidth) offenders.push(`${e.className} がはみ出す・切れる`);
        if (e.matches("a,button,summary") && (q.width < 44 || q.height < 44)) offenders.push(`${e.className} が ${q.width}x${q.height}`);
      }
      return { x: document.documentElement.scrollWidth - innerWidth, offenders: [...new Set(offenders)],
        stays: items.bottom <= innerHeight + 1 && items.top < innerHeight, occupies: items.height / innerHeight };
    });
    must(listView.x <= 0 && !listView.offenders.length, `一覧: 横 ${listView.x}px ${listView.offenders.join("・")}`);
    // 留めるのは、一覧が隠れないときだけ
    must(listView.stays === stays, `渡すボタンが、開いてすぐ${listView.stays ? "見えている" : "見えない"}`);
    if (stays) must(listView.occupies < .3, `留めた並びが、画面の ${Math.round(listView.occupies * 100)}% を占める`);
    // いちばん下まで動かすと、最後の 1 件と「この端末に残っています」が、留めた並びに隠れずに読める
    await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
    const finished = await page.evaluate(() => {
      const remark = document.getElementById("listNote"), q = remark.getBoundingClientRect();
      return { text: remark.checkVisibility() && remark.textContent.trim(), fromRow: q.top - document.querySelector("#listItems li:last-child").getBoundingClientRect().bottom,
        toOrder: document.querySelector(".list__give").getBoundingClientRect().top - q.bottom };
    });
    must(finished.text === "保存した場所は、この端末に残っています。" && finished.fromRow >= 0 && finished.toOrder >= 0, `一覧の終わり: ${JSON.stringify(finished)}`);
    await page.locator("#crossDev").click();
    await waitFor(page, () => document.getElementById("code").checkVisibility(), "板");
    const measureSheet = () => page.evaluate(() => {
      const c = document.getElementById("code"), q = c.getBoundingClientRect(), offenders = [];
      const g = document.createRange(); g.selectNodeContents(document.getElementById("codeWord"));
      const hasWord = document.getElementById("codeWord").checkVisibility();
      if (hasWord && g.getClientRects().length !== 1) offenders.push("合言葉が折れる");
      if (hasWord && g.getBoundingClientRect().right > q.right) offenders.push("合言葉が切れる");
      for (const e of [...c.querySelectorAll("button,summary")].filter((e) => e.checkVisibility())) {
        e.scrollIntoView({ block: "nearest" });
        const b = e.getBoundingClientRect();
        if (b.width < 44 || b.height < 44) offenders.push(`${e.textContent.trim()} が ${b.width}x${b.height}`);
        if (!e.contains(document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2))) offenders.push(`${e.textContent.trim()} まで行けない`);
      }
      return { top: q.top, bottom: innerHeight - q.bottom, x: c.scrollWidth - c.clientWidth, offenders };
    });
    const good = (sheet, caseName) => must(sheet.top >= 0 && Math.abs(sheet.bottom) <= 1 && sheet.x <= 0 && !sheet.offenders.length, `${caseName}: ${JSON.stringify(sheet)}`);
    const sheet = await measureSheet(); good(sheet, "渡し方");
    await page.locator("#byCode").click();
    await waitFor(page, () => document.getElementById("codeWord").checkVisibility(), "合言葉");
    good(await measureSheet(), "合言葉");
    return `渡すボタンは${stays ? `下に留まる（${Math.round(listView.occupies * 100)}%）` : "一覧の終わり"}・板は上 ${Math.round(sheet.top)}px から`;
  },
});
CASES.push({
  name: "狭い幅で、一覧から地図を開いても、共有として数えず、場所も送らない", path: "/about", origin: NEXT_BASE, viewport: SP,
  check: (page) => viewInTab(page, async ({ open }) => {
    const L = await open("/saved");
    await L.locator("#crossDev").click();
    await waitFor(L, () => document.getElementById("code").checkVisibility(), "板");
    await L.keyboard.press("Escape");
    await L.locator("#listItems a").click();
    await L.waitForURL((u) => u.pathname === "/"); await waitAnswer(L);
    // 送ったことは、画面の字とは別の道で、少し遅れて届く。字だけを待って数えると、1 本足りないことがある
    for (const lastPoints = Date.now() + 15000; !L.isCounted.some((e) => e.event_type === "map_opened") && Date.now() < lastPoints;) await L.waitForTimeout(50);
    // 送ったのは、開いた 2 画面と、答えが出たこと。入口は、場所つきの URL を開いたときと同じ
    const tallied = L.isCounted.map((e) => `${e.event_type}:${e.metadata?.page ?? ""}:${e.entry_point ?? ""}`);
    must(tallied.join(" ") === "page_load:saved: page_load:map: map_opened::link", `記録が違う: ${tallied.join(" ")}（答えの字「${await L.locator("#gloss").textContent()}」）`);
    must(!L.isCounted.some((e) => e.referrer === "share"), "共有されたリンクから来た、と数えている");
    must(!/35\.6|139\.9|浦安/.test(JSON.stringify(L.isCounted)), `場所を送っている: ${JSON.stringify(L.isCounted)}`);
    return tallied.join(" ");
  }),
});

// 「戻る」で画面がそのまま返るとき、しまわれていた間の知らせは届かない。戻ったときに、控えを読み直す。
CASES.push({
  name: "「戻る」でそのまま返ってきた画面でも、上の帯の ★ の件数が、いまの控えに合う", path: "/about", origin: NEXT_BASE, viewport: SP,
  check: (page) => viewInTab(page, async ({ open }) => {
    const B = await open("/terms"), seen = [];
    const band = (t) => t.evaluate(() => ["starMark", "starCount"].map((id) => document.getElementById(id).textContent).join("") + " " + document.getElementById("star").getAttribute("aria-label"));
    for (const screen of ["/about", "/privacy", "/take"]) {
      await put(B, many(1));
      const A = await open(screen, { stopNotice: true });
      await waitFor(A, () => document.getElementById("starCount").textContent === "1", `${screen} の ★ 1`);
      await put(B, many(3));
      must(await band(A) === "★1 保存した場所 1 件", `${screen}: 知らせを止めたのに、件数が変わった（この検査が何も見ていない）: ${await band(A)}`);
      await A.evaluate(() => dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
      must(await band(A) === "★3 保存した場所 3 件", `${screen}: 「戻る」で返ってきたのに、件数が前のまま: ${await band(A)}`);
      await put(B, []);
      await A.evaluate(() => dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
      must(await band(A) === "☆0 保存した場所 0 件", `${screen}: 0 件になったのに、合わない: ${await band(A)}`);
      seen.push(screen);
    }
    return `${seen.join("・")} で 1 → 3 → 0 件`;
  }),
});

// ---- 1 件も無いときと、合言葉で受け取る口 ----
CASES.push({
  name: "1 件も無い一覧から、地図と受け取り口へ 1 押しで行け、受け取ると一覧に並ぶ", path: "/about", origin: NEXT_BASE, viewport: SP,
  check: (page) => viewInTab(page, async ({ open, deposit }) => {
    const L = await open("/saved");
    const button = (t) => t.evaluate(() => Object.fromEntries([["map", ".list__find"], ["receive", "#takeLink"], ["provide", "#crossDev"]]
      .map(([k, s]) => [k, document.querySelector(s).checkVisibility()])));
    const zero = await button(L);
    must(zero.map && zero.receive && !zero.provide, `0 件の口が違う: ${JSON.stringify(zero)}`);
    await L.locator(".list__find").click();
    await L.waitForURL((u) => u.pathname === "/" && !u.search);
    await L.goBack(); await waitFor(L, () => document.getElementById("takeLink").checkVisibility(), "受け取り口への道");
    await L.locator("#takeLink").click();
    await L.waitForURL(/\/take$/);
    await L.locator("#recvIn").fill(await deposit(L, [toPoint("春日部"), toPoint("東雲")]));
    await L.locator("#recvGo").click();
    await L.waitForURL(/\/saved/); await rowsOf(L, 2, "受け取った");
    // 1 件でも在れば、地図へのボタンは引っ込み、受け取る口は残る
    const two = await button(L);
    must(!two.map && two.receive && two.provide, `2 件の口が違う: ${JSON.stringify(two)}`);
    // 書けない控えのときは、受け取っても残らないので誘わない
    await put(L, "読めない控え"); await L.reload();
    await waitFor(L, () => document.getElementById("listEmpty").checkVisibility(), "読めないときの字");
    const hasFailed = await button(L);
    must(!hasFailed.receive && !hasFailed.provide && hasFailed.map, `読めないときの口が違う: ${JSON.stringify(hasFailed)}`);
    return "0 件 → 地図・受け取る → 2 件";
  }, { cached: "[]" }),
});
for (const [width, height, fontScale] of [[390, 664, 1], [320, 568, 1], [320, 568, 2], [1280, 800, 1]]) CASES.push({
  name: `1 件も無い一覧と受け取り口が、切れず、44px を割らない（${width}x${height}${fontScale > 1 ? "・字 200%" : ""}）`,
  path: "/saved", origin: NEXT_BASE, viewport: { width: width, height: height }, setup: async (page) => { await handoffEndpoint(page); await seedList(0, fontScale)(page); },
  async check(page) {
    const measure = (caseName) => page.evaluate(() => {
      const offenders = [];
      for (const e of document.querySelectorAll("main a,main button,main input,main p,main li,main h1,main h2")) {
        if (!e.checkVisibility()) continue;
        const q = e.getBoundingClientRect(), name = e.id || e.className;
        if (q.left < 0 || q.right > innerWidth + .5 || e.scrollWidth > e.clientWidth + 1 && e.clientWidth) offenders.push(`${name} がはみ出す・切れる`);
        if (e.matches("a,button,input") && (q.width < 44 || q.height < 44)) offenders.push(`${name} が ${q.width}x${q.height}`);
      }
      const lastPoints = Math.max(...[...document.querySelectorAll("main a,main button,main p")].filter((e) => e.checkVisibility()).map((e) => e.getBoundingClientRect().bottom)) + scrollY;
      return { x: document.documentElement.scrollWidth - innerWidth, offenders, bottomMargin: document.documentElement.scrollHeight - lastPoints };
    }).then((r) => must(r.x <= 0 && !r.offenders.length && r.bottomMargin >= 16, `${caseName}: ${JSON.stringify(r)}`));
    await waitFor(page, () => document.getElementById("takeLink").checkVisibility(), "受け取り口への道");
    await measure("0 件");
    // 行き来する 2 つの画面で、地の色が同じ。塗っていない所は、ブラウザの地の色（Canvas）
    const ground = () => page.evaluate(() => { const e = document.body.appendChild(document.createElement("i")); e.style.color = "Canvas"; const original = getComputedStyle(e).color; e.remove();
      const color = getComputedStyle(document.body).backgroundColor; return color === "rgba(0, 0, 0, 0)" ? original : color; });
    const listGround = await ground();
    await page.locator("#takeLink").click(); await page.waitForURL(/\/take$/);
    await measure("受け取る");
    must(await ground() === listGround, `地の色が、一覧（${listGround}）と違う: ${await ground()}`);
    must(await page.evaluate(() => getComputedStyle(document.getElementById("recvIn"), "::placeholder").fontWeight) === "400", "見本の字が、入っている字と同じ太さに見える");
    const box = await page.evaluate(() => ({ count: document.querySelectorAll("main input").length,
      y: document.getElementById("recvGo").getBoundingClientRect().top >= document.getElementById("recvIn").getBoundingClientRect().bottom }));
    must(box.count === 1 && box.y, `箱が 1 つで、ボタンがその下に無い: ${JSON.stringify(box)}`);
    await page.locator("#recvIn").fill("01234567"); await page.locator("#recvGo").click();
    await waitFor(page, () => !document.getElementById("recvAgain").hidden, "出し直しの案内");
    await measure("受け取れない");
    return "0 件・受け取る・受け取れない";
  },
});

// ⚠ **受け取れない 4 とおり。**⚠ **どれも本物の口に、⚠ 本当にその状態を作らせる**
//   （⚠ 状態番号を手で返さない。⚠ **返し方を変えたときに、⚠ ここだけ古いまま通るのを避ける**）。
const cannotReceive = {
  // ⚠ **期限を 1 秒にして預け、⚠ 過ぎてから取りに行く**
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
  // ⚠ **預けていない合言葉**（⚠ 形は正しい）
  404: { setUp: async () => "0123456789".slice(0, 8) },
  // ⚠ **試行の上限を 2 回にして、⚠ 3 回目を打つ**。窓は長くする。既定の 60 秒だと、分の変わり目をまたいだときに数え直しになる
  429: { env: { HANDOFF_ATTEMPT_LIMIT: "2", HANDOFF_ATTEMPT_WINDOW_SEC: "86400" }, setUp: async (page) => {
    await page.evaluate(async () => {
      for (let i = 0; i < 3; i++) await fetch("/api/handoff/22222222");
    });
    return "22222222";
  } },
  // ⚠ **口そのものが答えないとき**
  503: { drop: 503, setUp: async () => "33333333" },
};

for (const [status, name, needed] of [
  [410, "期限が切れていたとき", /過ぎ/],
  [404, "合言葉が無いとき", /打ち間違い/],
  [429, "続けて試したとき", /待って/],
  [503, "預かり先が答えないとき", /そのまま/],
]) {
  CASES.push({
    // ⚠ **できないことから書き始めない**（`CLAUDE.md` §4-1）。
    //   ⚠ **先に出すのは手順。**⚠ **手順は 410 も 404 も同じ。**⚠ **違うのは理由だけ。**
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
      // ⚠ **こちらの都合を、⚠ 相手や回線の都合のように言わない**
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

// ---- 返事が、いつまでも来ないとき。黙って待たせず、待つ上限を過ぎたら、読めなかったと言う ----
//   上限の数は static-json.js が持つ。ここでは 1/8 に縮めて流し、縮める前の数が渡っていることも見る。
const lowerLimit = (page) => page.addInitScript(() => {
  const originalText = AbortSignal.timeout.bind(AbortSignal);
  globalThis.__limit = [];
  AbortSignal.timeout = (ms) => { __limit.push(ms); return originalText(ms / 8); };
});
const doesNotCome = [
  ["合言葉の受け取りは、合言葉を残し、押し直すと受け取れる", "/take", async (page) => {
    let heard = 0;
    await page.route("**/api/handoff/*", (r) => (++heard === 1 ? undefined : r.fallback()));
    const handoffCode = await page.evaluate(async () => {
      const pointList = [{ lat: 35.6553, lon: 139.7967, name: "豊洲", value: "旧水部", at: 1 }];
      const res = await fetch("/api/handoff", { method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ payload: await KonjakuSaved.toText(pointList, null) }) });
      return (await res.json()).code;
    });
    await page.locator("#recvIn").fill(handoffCode);
    await page.locator("#recvGo").click();
    await waitFor(page, () => document.getElementById("recvSaid").checkVisibility(), "受け取れなかった知らせ");
    const r = await page.evaluate(() => ({ notice: document.getElementById("recvSaid").textContent, field: document.getElementById("recvIn").value,
      buttons: document.getElementById("recvGo").textContent, pressable: !document.getElementById("recvGo").matches(":disabled, [aria-disabled]"), target: document.activeElement.id,
      steps: document.getElementById("recvAgain").checkVisibility(), itemCount: KonjakuSaved.load(localStorage).list.length, limit: __limit, convention: KonjakuStatic.HANDOFF_CODE_TIMEOUT_MS }));
    must(/受け取れませんでした/.test(r.notice) && r.field === handoffCode && r.buttons === "受け取る" && r.pressable && r.target === "recvGo" && !r.steps && r.itemCount === 0,
      `合言葉を残していないか、押し直せない: ${JSON.stringify(r)}`);
    must(r.limit.includes(r.convention), `待つ上限が、決めた秒でない: ${r.limit}`);
    await page.locator("#recvGo").click();
    await page.waitForURL(/\/saved/, { timeout: 15000 });
    await whenShown(page, () => document.querySelectorAll("#listItems a").length === 1);
    must(heard === 2, `聞いた回数が 2 でない: ${heard}`);
    return `${r.notice} → 押し直して 1 件`;
  }],
  ["合言葉を出す側は、出せなかったと言い、もう一度押せる", "/saved", async (page) => {
    let heard = 0;
    await page.route("**/api/handoff", (r) => (++heard === 1 ? undefined : r.fallback()));
    await page.locator("#crossDev").click(); await page.locator("#byCode").click();
    await waitFor(page, () => document.getElementById("codeNote").textContent === KonjakuAnswer.SHARE.cannotIssue, "出せなかった知らせ");
    const limit = await page.evaluate(() => __limit.includes(KonjakuStatic.HANDOFF_CODE_TIMEOUT_MS));
    must(limit, "待つ上限が、決めた秒でない");
    await page.locator("#byCode").click();
    await waitFor(page, () => document.getElementById("codeWord").checkVisibility(), "合言葉");
    return "出せなかったと言い、押し直すと出る";
  }],
  ["読み物の地盤と揺れは、読み込めなかったと言う", `/deep?${TOYOSU}`, async (page) => {
    await waitFor(page, () => document.querySelectorAll("#groundSec:not([hidden]) .why__none").length === 2, "地盤と揺れの、読めなかった字");
    const r = await page.evaluate(() => [...document.querySelectorAll("#groundSec .why__none")].map((e) => e.textContent));
    must(r.every((t) => t.includes("うまく読み込めませんでした")), `字が違う: ${r}`);
    return r.join(" ／ ");
  }],
  ["一覧の右の読み物は、開けなかったと言い、もう一度開ける", "/saved", async (page) => {
    await waitFor(page, () => document.querySelector("#reader .reader__miss button")?.checkVisibility(), "開けなかった知らせ");
    return page.evaluate(() => document.querySelector("#reader .reader__miss p").textContent);
  }, PC],
];
for (const [name, path, check, viewport = SP] of doesNotCome) CASES.push({
  name: `返事が来ないとき、${name}`, path, origin: NEXT_BASE, viewport,
  async setup(page) {
    await handoffEndpoint(page);
    await page.route((u) => /j-shis\.bosai\.go\.jp/.test(u.href), () => {});
    if (viewport === PC) await page.route((u) => u.pathname === "/deep", () => {});
    if (path === "/saved") await page.addInitScript(() => localStorage.getItem("konjaku-next-saved-v1")
      ?? localStorage.setItem("konjaku-next-saved-v1", JSON.stringify([{ lat: 35.6553, lon: 139.7967, name: "豊洲", value: "旧水部", at: 1788000000000 }])));
    await lowerLimit(page);
  },
  check,
});

CASES.push({
  // ⚠ **字は届いたが、⚠ 読めなかったとき**（`CLAUDE.md` §1）。
  //   ⚠ **「0 件を受け取りました」と言わない。**⚠ **読めなかったことと、⚠ 0 件は違う。**
  // ⚠ **これは他の検査では見えない**（⚠ 実際に、⚠ この道を消しても素通りした）。
  name: "受け取り口は、読めない字を「0 件」と言わない",
  path: "/take", origin: NEXT_BASE, viewport: PC,
  setup: (page) => handoffEndpoint(page),
  async check(page) {
    // ⚠ **知らない版を、⚠ 本物の口に預ける**（⚠ 先頭が `9`）。
    //   ⚠ **口は中身を読まないので、⚠ そのまま預かって、⚠ そのまま返す。**
    //   ⚠ **読めないと分かるのは画面側**（`docs/sync-api.md` §1）。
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


// ⚠ **`hidden` にしたら、⚠ 本当に消えるか**（2026-08-30。⚠ 実際に踏んだ）。
//
// ⚠ **このファイル群は、⚠ 規則ごとに `[hidden]{display:none}` を書く作り。**
//   ⚠ **書き忘れると、⚠ `hidden` が効かない。**⚠ **属性は付くので、⚠ 属性で見ていると素通りする。**
//   ⚠ **受け取り口で踏んだ**: ⚠ 「足しました」と出したあとも「この端末に足す」が押せた。
//
// ⚠ **一覧を書き写さない。**⚠ **画面に在る `id` を全部見る**
//   （⚠ 書き写す形にすると、⚠ **足し忘れたものが黙って通る**）。
// ⚠ **親が隠れていると判定できない**ので、⚠ **先に親を開く。**
//   ⚠ **閉じた `<details>` の中も描かれない**ので、⚠ **開いてから測る**（`CLAUDE.md` §9）。
const screenReady = async (page, path) => {
  await page.waitForLoadState("load");
  if (path.startsWith("/?")) { await waitAnswer(page); await waitEras(page); }
  if (path.startsWith("/deep")) {
    await deepReady(page);
    await whenShown(page, () => document.getElementById("hazard"));   // 揺れの返事のあとに作られる
  }
};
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
      // ⚠ **判定できなかったものを黙って通さない。**⚠ **数が増えたら、⚠ 見えていない範囲が広がっている**
      // 「← 地図」は、狭い幅だけに出る（広い幅では「地図」が在る）
      if (viewport === PC) r.cannotJudge = r.cannotJudge.filter((id) => id !== "phoneBack");
      must(!r.cannotJudge.length,
        `hidden かどうかを判定できなかった: ${r.cannotJudge.join(" ")}`
        + "。⚠ **親が隠れているか、⚠ 描かれていない**");
      return `${r.seen} 件を見て、⚠ 全部消えた`;
    },
  });
}

// ⚠ **年代のチップに見出しを付けた**（2026-08-30。⚠ Owner が絵で決めた）。
//   ⚠ **押す前に「いつ変わったか」と読まれていた**（⚠ 利用者役 5 名中 3 名。⚠ 実在の利用者ではない）。
//   ⚠ **`docs/adr/0006` は「いつ変わったか」を言わないと決めている。**
//   ⚠ **言わないと決めているのに、⚠ チップが言っているように見えていた。**
// ⚠ **見出しは「問いへの近さ」順**（2026-08-31。Owner 判断）。
//   ⚠ **名乗り「この土地は、昔なんだったのか？」に、⚠ いちばん大きい字で答える。**
//   ⚠ **前は「確実性の高い順」**（`docs/adr/0030`）で、⚠ **どの土地でも見出しは地形分類だった。**
//   ⚠ **実測（2026-08-30・利用者役 5 名中 3 名。⚠ 実在の利用者ではない）**:
//     ⚠ **春日部と軽井沢で「これは昔の答えではない」と読まれた。**
//     ⚠ **春日部は「明治期は 田」を既に出していた。**⚠ **見出しでなかっただけ。**
//
// ⚠ **相手先が何を返すかは主張しない**（`CLAUDE.md` §9）。
//   ⚠ **返ってきた明治期の値を控えてから、⚠ 見出しがそれと合っているかを見る。**
//   ⚠ **規則そのものは `test/check/next.mjs` ⑨ がブラウザ抜きで見る。**⚠ **ここは画面を見る。**
// ⚠ **トップと深掘りを、⚠ 同じ主張で見る**（2026-08-31。Owner 指示）。
//   ⚠ **同じ場所で、⚠ 2 つの画面が別の答えを見出しにしていた。**
for (const [name, ll] of [["豊洲", TOYOSU], ["春日部", KASUKABE], ["軽井沢", "ll=36.3418,138.6353"]])
for (const [screen, path] of [["トップ", `/?${ll}`], ["深掘り", `/deep.html?${ll}`]]) {
  CASES.push({
    name: `${screen}の${name}で、見出しが「昔なんだったか」に答えている`,
    path, origin: NEXT_BASE, viewport: SP,
    async check(page) {
      await waitAnswer(page); await openPage(page);   // 狭い幅の出典の名は、説明を上げた先に在る
      // ⚠ **器ではなく、⚠ 落ち着いたこと（出典ラベルの字）を待つ**（`CLAUDE.md` §9）。
      //   ⚠ **ラベルは明治期が返ってきてはじめて入る**ので、⚠ 両方の画面でこれが使える。
      await waitFor(page, () => {
        const e = document.getElementById("glossSrc");
        return e && !e.hidden && (e.textContent ?? "").trim().length > 0;
      }, "出典のラベル");
      const r = await page.evaluate(() => {
        const A = window.KonjakuAnswer;
        const t = (s) => (document.querySelector(s)?.textContent ?? "").trim();
        const meijiText = t("#meiji");
        const src = document.getElementById("glossSrc");
        // ⚠ **器の名前が画面ごとに違う。**⚠ トップは `#sub`／`#name`、⚠ 深掘りは `#glossSub`／`#term`。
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

      // ⚠ **見出しは、⚠ どの資料の話かを名乗る**（2026-08-31。Owner 指示）。
      //   ⚠ **名乗らないと、⚠ 見出しと 2 行目が繰り返しに読まれた**（⚠ 利用者役 5 名中 3 名）。
      must(r.creditLabel !== null && r.creditLabel.length > 0,
        `出典のラベルが画面に出ていない: ${JSON.stringify(r.creditLabel)}`);
      must(!r.heading.includes(r.creditLabel),
        `見出しが出典名を抱えている（⚠ ラベルと二重）: 「${r.creditLabel}」／「${r.heading}」`);

      // ⚠ **明治期が答えたかどうかで、⚠ 見るところが変わる。**
      //   ⚠ **明治期が答えなかったときは、⚠ 2026-09-06 から地形分類が見出しに来る**
      //     （Owner 判断。hidetzu/konjaku#495）。⚠ **無いことは、⚠ 答えの下の断りへ移した。**
      if (/^ここは .+ でした$/.test(r.heading)) {
        // ⚠ **明治期が答えを返した土地。**
        must(r.creditLabel === r.SOURCE.meiji,
          `明治期の答えなのに、ラベルが違う: ${r.creditLabel}`);
        must(r.secondLine.startsWith(r.SOURCE.landform),
          `成り立ちが 2 行目に降りていない: ${JSON.stringify(r.secondLine)}`);
      } else if (Object.values(r.NONE).includes(r.heading)) {
        // ⚠ **明治期も地形分類も無い土地。**⚠ **言えるのは、⚠ なぜ無いかだけ。**
        must(r.creditLabel === r.SOURCE.meiji,
          `無い理由を言うのに、ラベルが違う: ${r.creditLabel}`);
      } else {
        // ⚠ **明治期は無いが、⚠ 地形分類が読めている土地。**
        must(r.creditLabel === r.SOURCE.landform,
          `地形分類が見出しなのに、⚠ ラベルが違う: ${r.creditLabel}`);
        // ⚠ **無いことを消していないこと**（掟 §1）。⚠ **断りが引き受ける。**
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

// ⚠ **災害の碑**（2026-08-31。Owner 判断）。
//   ⚠ **自然災害伝承碑は全国に存在するが、⚠ 散歩中の現在地点に対して提示できるほど
//     ⚠ 高密度ではなかった。**⚠ **だからスマホの 1 画面目には載せず、⚠ 深掘りで扱う。**
//   ⚠ **実測（分母 15 地点。⚠ 全国の話ではない）**: ⚠ 半径 1000m で **0 / 15**。
//
// ⚠ **相手先の答えに寄りかからない**（`CLAUDE.md` §9）。⚠ **配っている静的 JSON だけを読む。**
//   ⚠ **3 地点は、⚠ 3 つの状態を代表する**（⚠ 近い ／ 遠い ／ 5km 以内に無い）。
for (const [name, ll, emerges] of [
  ["春日部", KASUKABE, true],                  // ⚠ 1.1km
  ["軽井沢", "ll=36.3418,138.6353", true],     // ⚠ 4.8km（⚠ 5km にぎりぎり入る）
  ["関宿",   "ll=34.8556,136.3960", false],    // ⚠ 24.7km（⚠ 5km 以内に無い）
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
        // ⚠ **碑があること ≠ その地点が被災したこと。**断りは、碑の在る所で言う（2026-12-30）
        must(r.inside === note && !r.outside, `断りの置き場所が違う: 外「${r.outside}」中「${r.inside}」`);
        // ⚠ **距離を必ず言う**（⚠ 4.8km を「この近く」と読ませない）
        must(r.farMonuments.every((x) => x.some((t) => /^ここから \d/.test(t))), `距離を言っていない: ${r.farMonuments[0]}`);
        // ⚠ **碑の建立年を、⚠ 災害の年と混ぜない**
        must(r.farMonuments.some((x) => x.some((t) => /^碑が建てられたのは \d{4} 年$/.test(t))), `碑の建立年を、そうと分かる形で言っていない: ${r.farMonuments[0]}`);
      } else {
        must(!r.folding && !r.farMonuments.length && !r.inside, "5km 以内に碑が無いはずなのに出ている");
        // ⚠ **「無い」と言い切る**（⚠ ここは実際に読めて 0 件。⚠ 取れなかったのではない）
        must(/以内に、この資料の碑はありません$/.test(r.outside), `碑が無いことを言えていない: ${r.outside}`);
      }
      return `${r.outside || r.heading} ／ ${r.credit}`;
    },
  });
}

// ⚠ **トップに名乗りを足した**（2026-08-30。⚠ Owner が絵で決めた）。
//   ⚠ **何のサイトかを、⚠ 画面のどこにも書いていなかった**（⚠ 9 幅で数えて 0 件）。
//   ⚠ **利用者役**: 「地図の部品を貼り付けたページに見える」。
//   ⚠ **β 版が同じ問題を実測で踏んで、⚠ 同じ形で解いている。**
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
        // ⚠ **飾りの絵に、⚠ 読み上げの字を付けない**（⚠ 名乗りは字のほうが持つ）
        return {
          text: b.textContent.trim(),
          y: Math.round(q.y), heightMode: Math.round(q.height),
          width: Math.round(q.width), viewportWidth: innerWidth,
          searchY: Math.round(bar.y),
          mark: !!mark, markAlternative: mark?.getAttribute("alt"),
          markShown: !!mark && mark.checkVisibility() && mark.naturalWidth > 0,
          // ⚠ **地図が透けないこと**（⚠ 透けると、⚠ 地図の上で字が読めない）。
          //   ⚠ **書き方が 2 つある**: `rgba(r, g, b, a)` と `color(srgb r g b / a)`。
          //   ⚠ **両方から透明度を取り出す。**⚠ **無ければ 1（不透明）。**
          ground: getComputedStyle(b).backgroundColor,
          alpha: (() => {
            const t = getComputedStyle(b).backgroundColor;
            const m = /\/\s*([\d.]+)\s*\)/.exec(t) || /rgba\([^,]+,[^,]+,[^,]+,\s*([\d.]+)\)/.exec(t);
            return m ? Number(m[1]) : 1;
          })(),
        };
      });
      must(!r.absent, "トップに名乗りが無い");
      // ⚠ **何のサイトかが分かる字**（⚠ 道具の名前だけでは、⚠ 何をするか分からない）
      must(/今昔/.test(r.text), `名乗りに道具の名前が無い: ${r.text}`);
      must(/昔/.test(r.text) && r.text.length >= 8,
        `名乗りが、何をする道具かを言っていない: ${r.text}`);
      // ⚠ **いちばん上。**⚠ **検索窓より上**（⚠ 下に置くと、⚠ 読む前に地図が始まる）
      must(r.y === 0, `名乗りが画面のいちばん上に無い（y=${r.y}）`);
      must(r.y < r.searchY, `名乗りが検索窓より下にある（名乗り ${r.y} ／ 検索 ${r.searchY}）`);
      must(r.width === r.viewportWidth, `名乗りが画面の幅いっぱいでない（${r.width} / ${r.viewportWidth}）`);
      // ⚠ **不透明**（⚠ 半透明だと、⚠ 地図の絵の上で字が読めなくなる）。
      //   ⚠ **字面で `rgba(` を探さない**（2026-08-30 に踏んだ）。
      //   ⚠ **`color-mix` は `color(srgb … / 0.4)` の形で返る。**⚠ **`rgba(` では引っかからない。**
      //   ⚠ **透明度そのものを見る**（⚠ どの書き方でも、⚠ 末尾の `/ 数` か 4 つ目の数に出る）。
      must(r.alpha === 1,
        `名乗りの地が透けている（透明度 ${r.alpha} ／ ${r.ground}）`);
      // ⚠ **印は飾り**（⚠ `alt=""`）。⚠ **出ていること**（⚠ 404 だと絵が出ない）
      must(r.mark, "名乗りに印が無い");
      must(r.markAlternative === "", `印に読み上げの字が付いている（alt=${JSON.stringify(r.markAlternative)}）`);
      must(r.markShown, "名乗りの印が出ていない（⚠ favicon.svg を配れていない）");
      return `「${r.text}」高さ ${r.heightMode}px ／ 検索窓 y=${r.searchY}`;
    },
  });
}

CASES.push({
  // ⚠ **写す口と送る口を分けた**（2026-08-30。⚠ Owner が実機で踏んだ）。
  //   ⚠ **共有シートの「コピー」は、⚠ 題と説明と URL をつなげて写す。**⚠ **貼っても開けない。**
  //   ⚠ **消すのではなく分ける**（`docs/adr/0072` は「共有シートの先で何のリンクか字で分かる」を
  //   ⚠ 求めている。⚠ **両方を立てる**）。
  name: "リンクは、送る口と写す口が分かれている",
  path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport: SP,
  setup: (page) => Promise.all([
    page.context().grantPermissions(["clipboard-read", "clipboard-write"], { origin: NEXT_BASE }),
    page.addInitScript(() => {
      globalThis.__shared = [];
      navigator.share = (d) => { globalThis.__shared.push(d); return Promise.resolve(); };
    }),
  ]),
  async check(page) {
    await waitAnswer(page);
    await waitFor(page, () => !document.getElementById("share").hidden, "判定");
    await page.locator("#save").click();
    await waitFor(page,
      () => document.getElementById("save").getAttribute("aria-pressed") === "true", "保存ずみ");
    await townNameFilled(page);   // リンクには町名も載る
    // ⚠ **一覧は画面になった**（2026-09-01）。⚠ **地図の上の板は無い。**
    await page.goto(`${NEXT_BASE}/saved.html`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(400);
    await openLinkRoute(page);

    // ⚠ **写す口。**⚠ **URL だけが写ること**（⚠ 題も説明も混ざらない）
    await page.evaluate(() => navigator.clipboard.writeText(""));
    await page.locator("#handCopy").click();
    await waitFor(page, async () => (await navigator.clipboard.readText()).length > 0, "写した字");
    const didCopy = await page.evaluate(() => navigator.clipboard.readText());
    must(/^https?:\/\/\S+$/.test(didCopy.trim()),
      `写した字が URL だけではない（${didCopy.length} 文字）: ${didCopy.slice(0, 80)}`);
    must(!/今昔|保存した場所|件/.test(didCopy),
      `写した字に題や説明が混ざっている: ${didCopy.slice(0, 80)}`);
    must(/\/take#/.test(didCopy), `写した URL が受け取り口を指していない: ${didCopy.slice(0, 60)}`);
    must(!/[?&]take=/.test(didCopy), `写した URL の荷物がクエリに載っている: ${didCopy.slice(0, 60)}`);

    // ⚠ **送る口も、⚠ URL だけを渡す**（2026-08-31 に主張を入れ替えた）。
    //   ⚠ **前はここで「題と説明が付くこと」を守っていた。**⚠ **それが不具合のほうだった。**
    //   ⚠ **受け取ったアプリが題・説明・URL をつなげて 1 本の字にするので、⚠ 貼っても開けない**
    //     （⚠ Owner が実機で 2 度踏んだ。⚠ 2 度目は URL の末尾に字が付いていた）。
    //   ⚠ **つなぎ方は向こうが決めるので、⚠ こちらでは前にも後ろにも置けない。**
    //   ⚠ **検査は守るべきことを固定する。**⚠ **間違った主張は、⚠ 間違ったまま固定される**
    //     （`CLAUDE.md` §9）。⚠ **だから主張ごと入れ替える。**
    await page.locator("#handOut").click();
    await waitFor(page, () => globalThis.__shared.length > 0, "共有シートへ渡すもの");
    const sent = await page.evaluate(() => globalThis.__shared[0]);
    const providedKey = Object.keys(sent).sort().join(",");
    must(providedKey === "url", `送る口が URL 以外も渡している（${providedKey}）`);
    must(sent.url === didCopy.trim() || /\/take#/.test(sent.url),
      `送る口の URL が違う: ${sent.url?.slice(0, 60)}`);
    // ⚠ **地名を入れない**（⚠ 共有シートの先に地名が残る）
    must(!/豊洲/.test(sent.url), `送る口の URL に地名が入っている: ${sent.url.slice(0, 60)}`);
    return `写す ${didCopy.length} 文字（URL だけ）／ 送る url だけ`;
  },
});

CASES.push({
  // ⚠ **受け取る画面は 1 つ**（2026-08-30。Owner 判断。`docs/adr/0072` が「2 つ作らない」）。
  //   ⚠ **前はトップ（`/?take=`）にも板があった。**⚠ **消したことを、⚠ ここで押さえる。**
  //   ⚠ **「板が無い」だけを見ない。**⚠ **リンクで来た人が、⚠ ちゃんと受け取れることまで見る。**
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
    // ⚠ **勝手に足さない**（⚠ 見せずに混ぜるのが、⚠ いちばん悪い）
    must(r.cached === 0, `トップが黙って足している（控え ${r.cached} 件）`);
    return "トップは受け取らない（板 0 ／ 字 0 ／ 控え 0）";
  },
});

// ⚠ **柱の幅**（2026-08-30。⚠ Owner 判断で `#id` の列挙をやめ、⚠ 共通クラスにした）。
//
// ⚠ **同じ形を 2 回踏んでいる**（⚠ 保存の板 2026-08-29 ／ 合言葉の板 2026-08-30）。
//   ⚠ **どちらも `@media` の一覧に足し忘れ、⚠ その板だけ 1424px のまま残った。**
//   ⚠ **落ちないので気づけない。**⚠ **コメントで注意しても止まらなかった。**
//
// ⚠ **「class が付いているか」を見ない。**⚠ **付け忘れた新しい板を見逃す**（⚠ いまと同じ）。
//   ⚠ **幅そのものを見る。**⚠ **板が増えても勝手に捕まる。**
// ⚠ **狭い幅（700px 未満）では全幅が正しい。**⚠ **幅の数を見るのは広い幅だけ。**狭い幅は、帯の中身と端がそろうことを見る。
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
        // ⚠ **画面の上に重ねる面を、⚠ 全部集める**（⚠ 隠れているものも開いて測る）。
        //   ⚠ **地図（`#map`）は柱ではない。**⚠ **名乗りの帯も柱ではない**（⚠ 画面いっぱいが意図）。
        // ⚠ **帯は `id` ではなく `.brand` で外す**（2026-08-31）。
        //   ⚠ **前は `id="brand"` で外していたが、⚠ その `id` はどこからも参照されておらず、
        //     ⚠ 消したとたんに帯が柱に数えられて落ちた。**
        //   ⚠ **外す側を class で見るのは安全な向き**（⚠ 付け忘れれば、⚠ 帯が数えられて落ちる）。
        //   ⚠ **数える側は class で絞らない**（⚠ 下の注記のとおり、⚠ 付け忘れた板を見逃す）。
        // ⚠ **読み上げ用の名乗り（`.sr-only`）も柱ではない**（2026-09-01）。
        //   ⚠ **`position:absolute` で 1px に畳んであるので、⚠ 数えると幅がそろわない。**
        //   ⚠ **目には出ないが、⚠ 読み上げと OGP の名乗りのために持っている。**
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
      // ⚠ **下限は「集め方が効いていない」を捕まえるためのもの**（⚠ 幅の主張ではない）。
      //   ⚠ **2026-09-01 に 5 → 4 へ下げた。**⚠ **保存の板（`#savedSheet`）と合言葉（`#code`）を
      //     ⚠ `/saved` へ移したので、⚠ 地図の画面の柱が 2 枚減った。**
      //   ⚠ **落ちたときは、⚠ 何が集まったかを字で出す**（⚠ 数だけだと直しようがない）。
      must(r.sheet.length >= 4,
        `柱が少なすぎる（${r.sheet.length} 枚: ${r.sheet.map((x) => x.id).join(" ")}）。⚠ 集め方が効いていない可能性`);
      const width = [...new Set(r.sheet.map((x) => x.w))];
      must(width.length === 1,
        `柱の幅がそろっていない: ${r.sheet.map((x) => `${x.id}=${x.w}`).join(" ")}`);
      // ⚠ **「そろっている」だけだと、⚠ 全部が全幅でも通る**
      must(width[0] < r.screen * 0.7,
        `柱が画面（${r.screen}px）いっぱいに広がっている（${width[0]}px）`);
      return `${r.sheet.length} 枚とも ${width[0]}px（画面 ${r.screen}px）`;
    },
  });
}

// ⚠ **3 画面に、⚠ アプリへ戻る道が在る**（2026-08-30。⚠ Owner 判断）。
//
// ⚠ **`/take` と `/deep` は、⚠ リンクで直接ひらかれる。**
//   ⚠ **その端末では、⚠ トップを一度も見ていない。**⚠ **履歴も無い。**
//   ⚠ **だから `history.back()` は使えないし、⚠ 「戻る」とも言えない**（`CLAUDE.md` §4）。
//   ⚠ **名乗りが home を兼ねる。**⚠ **どのサイトでもそうなので説明が要らない。**
//
// ⚠ **字で探さない。**⚠ **押せる要素の行き先で見る**（⚠ 名乗りの字が在るだけで通ってしまう）。
for (const [name, path] of [
  ["トップ", `/?${TOYOSU}`],
  ["受け取り口", "/take"],
  ["深掘り画面", `/deep?${TOYOSU}`],
]) {
  CASES.push({
    name: `${name}に、アプリへ戻る道がある`,
    path, origin: NEXT_BASE, viewport: PC,
    async check(page) {
      await screenReady(page, path);
      const r = await page.evaluate(() => {
        const a = document.querySelector(".brand__name");
        if (!a) return { absent: true };
        const q = a.getBoundingClientRect();
        return {
          tag: a.tagName, href: a.getAttribute("href"),
          text: a.textContent.trim(),
          w: Math.round(q.width), h: Math.round(q.height),
          pressable: (() => {
            const t = document.elementFromPoint(Math.round(q.x + q.width / 2),
                                                Math.round(q.y + q.height / 2));
            return !!(t && a.contains(t));
          })(),
        };
      });
      must(!r.absent, "名乗りが無い");
      must(r.tag === "A", `名乗りが押せない（${r.tag}）`);
      must(r.href === "./", `名乗りの行き先が違う: ${r.href}`);
      must(/今昔/.test(r.text), `名乗りに道具の名前が無い: ${r.text}`);
      // ⚠ **リンクにするだけでは 44 を割る**（⚠ 実測 2026-08-30: 中の字は 298×24 だった）
      must(r.h >= 44, `名乗りが 44 を割っている（${r.w}x${r.h}）`);
      must(r.pressable, "名乗りが、何かに覆われて押せない");
      // ⚠ **「戻る」と言わない**（⚠ 一度も見ていない場所には戻れない）
      must(!/もどる|戻る/.test(r.text), `名乗りが「戻る」と言っている: ${r.text}`);
      return `${r.text}（${r.w}x${r.h}）→ ${r.href}`;
    },
  });
}

CASES.push({
  // ⚠ **「地図をひらく」は置かない**（2026-08-30。⚠ Owner 判断）。
  //   ⚠ **保存した場所を地図にまとめて出す仕組みが、⚠ どこにも無い。**
  //   ⚠ **地図に出る印は「ここ」1 点だけ。**⚠ **前は受け取った 1 件目へ飛ばしていた。**
  //   ⚠ **地図を見たい要求は、⚠ 各行の「くわしく」→ `/deep` から、⚠ 場所を選んだ状態で行ける。**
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
      // ⚠ **「地図をひらく」は置かない**（2026-08-30。⚠ Owner 判断）。
      //   ⚠ **保存した場所を地図にまとめて出す仕組みが、⚠ どこにも無い。**
      //   ⚠ **地図に出る印は「ここ」1 点だけ。**⚠ **前は受け取った 1 件目へ飛ばしていた。**
      openMap: [...document.querySelectorAll("a,button")]
        .filter((e) => e.checkVisibility() && /地図をひらく/.test(e.textContent)).length,
      exits: [...document.querySelectorAll("a[href]")].filter((e) => e.checkVisibility())
        .map((e) => e.getAttribute("href")),
    }));
    must(r.openMap === 0, "「地図をひらく」が残っている");
    // ⚠ **出口をゼロにしない**（⚠ 消すだけだと、⚠ 行き先が無くなる）
    must(r.exits.includes("./"), `アプリへ戻る道が無い: ${JSON.stringify(r.exits)}`);
    must(r.exits.some((h) => /deep\?ll=/.test(h)), `深掘りへの道が無い: ${JSON.stringify(r.exits)}`);
    return `「地図をひらく」0 件 ／ 出口 ${r.exits.join(" ")}`;
  },
});

CASES.push({
  // ⚠ **古いリンク（`?take=`）は読まない**（2026-08-30。⚠ Owner 判断）。
  //   ⚠ **まだリリースしていないので、⚠ 古いリンクを持っている人がいない。**
  //   ⚠ **残す限り、⚠ 開けば荷物が配信元へ届く**（⚠ クエリは HTTP のリクエスト行に載る）。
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
    // ⚠ **画面は壊さない。**⚠ **合言葉を打つ道は残る**
    must(r.inputField, "合言葉の入力欄が出ていない");
    return "クエリの荷物は読まない（受け取り 0 ／ 控え 0 ／ 入力欄は出る）";
  },
});

// ⚠ **保存した場所の一覧（`/saved`）**（2026-08-30。⚠ Owner が絵を見て決めた）。
//
// ⚠ **板（地図の上）は URL を持たない。**⚠ **リロードでも戻りでも出せない。**
//   ⚠ **画面にすると URL を持つので、⚠ `/deep` から戻ってこられる。**
// ⚠ **地図の入口（`#savedOpen`）は変えていない**（2026-08-30。Owner 判断）。
//   ⚠ **地図はスマホで触るもの。**⚠ **合言葉を出す入口が板の中にあるので、⚠ 板を残す。**
const savedSeed = [
  { lat: 36.3418, lon: 138.6353, name: "長野県軽井沢町", value: "低地", at: 1788000000000 },
  { lat: 35.9756, lon: 139.7527, name: "埼玉県春日部市", value: "氾濫平野", at: 1787900000000 },
  { lat: 35.65531, lon: 139.79672, name: "東京都江東区豊洲", value: "旧水部", at: 1787800000000 },
];

for (const [name, viewport] of [["スマホ", SP], ["PC", PC]]) {
  CASES.push({
    name: `${name}の /saved が、保存した場所を並べる`,
    path: "/saved", origin: NEXT_BASE, viewport,
    setup: (page) => page.addInitScript((l) => {
      // ⚠ **控えを先に置く**（⚠ この画面は localStorage からしか作らない）
      localStorage.setItem("konjaku-next-saved-v1", JSON.stringify(l));
    }, savedSeed),
    async check(page) {
      await waitFor(page, () => document.querySelectorAll("#listItems li").length > 0, "一覧の行");
      const r = await page.evaluate(() => {
        const rowList = [...document.querySelectorAll("#listItems li")];
        return {
          total: rowList.length,
          heading: document.querySelector(".list__h").textContent.trim(),
          // 1 行に押し先は 2 つだけ。場所を開くリンクと、その隣の「削除」。リンクの中にボタンは無い
          pressTarget: [...new Set(rowList.map((li) => [...li.querySelectorAll("a[href],button")].map((e) => `${e.parentElement === li ? "" : "中の"}${e.className}`).join()))],
          linkTarget: rowList.map((li) => li.querySelector("a")?.getAttribute("href")),
          text: rowList.map((li) => li.querySelector("a").textContent.replace(/\s+/g, " ").trim()),
          empty: document.getElementById("listEmpty").checkVisibility(),
          note: document.getElementById("listNote").textContent.trim(),
          smallOnes: [...document.querySelectorAll("a[href],button")]
            .filter((e) => e.checkVisibility())
            .map((e) => { const q = e.getBoundingClientRect();
              return { t: e.textContent.trim().slice(0, 8),
                       w: Math.round(q.width), h: Math.round(q.height) }; })
            .filter((x) => x.w < 44 || x.h < 44),
          overflowing: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        };
      });
      must(r.total === 3, `一覧の件数が違う（${r.total}）`);
      must(/3 件/.test(r.heading), `件数を言っていない: ${r.heading}`);
      must(!r.empty, "一覧が出ているのに「1 件も無い」が出ている");
      must(r.pressTarget.join(" ／ ") === "list__a,list__remove", `1 行の押し先が、リンクと「削除」の 2 つでない: ${JSON.stringify(r.pressTarget)}`);
      // 狭い幅は地図のその場所、広い幅は深掘り。URL に足すのは場所だけ
      const lead = name === "スマホ" ? "./" : "./deep";
      must(r.linkTarget.join() === savedSeed.map((q) => `${lead}?ll=${q.lat.toFixed(5)},${q.lon.toFixed(5)}`).join(),
        `行の行き先が違う: ${JSON.stringify(r.linkTarget)}`);
      must(r.text.every((t) => t.endsWith(name === "スマホ" ? "地図で見る →" : "くわしく →")), `行の右端の字が、行き先と違う: ${r.text[0]}`);
      // ⚠ **板が出していた 3 つを落とさない**（⚠ 町名・保存日・足元の区分）
      must(/長野県軽井沢町/.test(r.text[0]), `町名が無い: ${r.text[0]}`);
      must(/低地/.test(r.text[0]), `足元の区分が無い: ${r.text[0]}`);
      must(/きょう|きのう|日前|週間前|か月前/.test(r.text[0]), `保存日が無い: ${r.text[0]}`);
      must(r.note === "保存した場所は、この端末に残っています。", `この端末に残っていると言っていない: ${r.note}`);
      must(!r.smallOnes.length, `44 を割る操作要素がある: ${r.smallOnes.map((x) => `${x.t}=${x.w}x${x.h}`).join(" ")}`);
      must(r.overflowing === 0, `横へ ${r.overflowing}px あふれている`);
      return `${r.total} 件・1 行に、開くと削除・${r.linkTarget[0]}`;
    },
  });
}

// ---- 端末の外へ出すボタンは、押す前に、サーバに送ると言う ----
//   送るのは「合言葉で共有」だけ。言葉はボタンの中に在り、読み上げでも、ボタンの名前と一緒に届く。
//   板を開いて閉じただけでは、1 本も送らない。
const sentText = "合言葉で共有 サーバに送り、5 分だけ使える合言葉を出します", unsentTexts = "リンクを送る サーバには送りません。長いリンクを、自分あてに送ります";
const announcement = async (page, selector) => {
  const c = await page.context().newCDPSession(page);
  const { root } = await c.send("DOM.getDocument");
  const { nodeId } = await c.send("DOM.querySelector", { nodeId: root.nodeId, selector });
  const { nodes: [n] } = await c.send("Accessibility.getPartialAXTree", { nodeId, fetchRelatives: false });
  return n.name?.value ?? "";
};
for (const [width, height, fontScale] of [[320, 640, 1], [390, 844, 1], [1280, 800, 1], [320, 640, 2]]) CASES.push({
  name: `別の端末に共有する板は、押す前に、サーバに送ると言い、選ぶまで何も送らない（${width}px${fontScale > 1 ? "・字 200%" : ""}）`,
  path: "/saved", origin: NEXT_BASE, viewport: { width: width, height: height },
  setup: async (page) => {
    page.sent = [];
    page.on("request", (q) => { if (/\/api\/events$/.test(q.url())) page.sent.push(JSON.parse(q.postData())); });
    await page.route("**/api/handoff", (r) => r.fulfill({ status: 503, contentType: "application/json", body: "{}" }));
    await page.addInitScript(([fontScale]) => {
      localStorage.setItem("konjaku-next-saved-v1", JSON.stringify([{ lat: 35.6553, lon: 139.7967, name: "豊洲", value: "旧水部", at: 1 }]));
      addEventListener("DOMContentLoaded", () => { document.documentElement.style.fontSize = `${fontScale * 100}%`; });
    }, [fontScale]);
  },
  async check(page) {
    let requests = [];
    await waitFor(page, () => document.getElementById("crossDev").checkVisibility(), "ボタン");
    await waitFor(page, () => performance.getEntriesByType("resource").some((e) => /\/api\/events$/.test(e.name)), "開いたことの計測");
    await page.waitForLoadState("networkidle");   // 広い幅では、右の読み物が読み終わってから数える
    page.on("request", (q) => requests.push(q.url()));
    const inspect = async (whenAt) => {
      await page.locator("#crossDev").click();
      await waitFor(page, () => document.getElementById("byCode").checkVisibility(), "渡し方");
      const r = await page.evaluate(() => ({ heading: document.querySelector("#code h2").textContent, x: document.documentElement.scrollWidth - innerWidth,
        isVisible: ["byCode", "handOut"].every((id) => document.getElementById(id).querySelector("small").checkVisibility()) }));
      must(r.heading === "別の端末に共有" && r.isVisible && r.x <= 0, `${whenAt}: ${JSON.stringify(r)}`);
      const voiceText = [await announcement(page, "#byCode"), await announcement(page, "#handOut")];
      must(voiceText[0] === sentText && voiceText[1] === unsentTexts, `${whenAt}: サーバに送るかどうかを、ボタンが言っていない: ${voiceText.join(" ／ ")}`);
    };
    const close = async () => { await page.locator("#codeClose").click(); await page.waitForTimeout(400); };
    await inspect("1 度目"); await close(); await inspect("閉じたあと"); await close();
    must(!requests.length, `開いて閉じただけで、送っている: ${requests.join(" ")}`);
    await inspect("3 度目"); await page.locator("#byCode").click();
    await waitFor(page, () => document.getElementById("codeNote").textContent !== "", "返事");
    must(requests.length === 1 && /\/api\/handoff$/.test(requests[0]), `押したのに送っていないか、ほかへも送っている: ${requests.join(" ")}`);
    must(page.sent.length > 0, "計測が 1 本も飛んでいない（この検査が何も見ていない）");
    must(!page.sent.some((e) => /^share/.test(e.event_type)), "端末への受け渡しを、リンクの共有として数えている");
    // ほかのタブで全部外したら、口も板も消える
    await page.evaluate(() => { const k = "konjaku-next-saved-v1"; localStorage.setItem(k, "[]"); dispatchEvent(new StorageEvent("storage", { key: k })); });
    must(await page.evaluate(() => !["crossDev", "code"].some((id) => document.getElementById(id).checkVisibility())), "渡すものが無いのに残っている");
    return "選ぶ前は 0 本・押すと 1 本・全部外すと消える";
  },
});
for (const [name, setUp] of [
  ["1 件も無い", () => {}],
  ["控えが壊れている", () => localStorage.setItem("konjaku-next-saved-v1", "{")],
  ["置き場が無い", () => Object.defineProperty(window, "localStorage", { get() { throw new DOMException("使えない（わざと）", "SecurityError"); } })],
]) CASES.push({
  name: `渡すボタンが無いときは、サーバに送るとも言わない（${name}）`,
  path: "/saved", origin: NEXT_BASE, viewport: SP,
  setup: (page) => page.addInitScript(setUp),
  async check(page) {
    await waitFor(page, () => document.getElementById("listEmpty").checkVisibility(), "空の案内");
    const r = await page.evaluate(() => ({ button: document.getElementById("crossDev").checkVisibility(), sheet: document.getElementById("code").checkVisibility(),
      text: document.getElementById("byCode").textContent.replace(/\s+/g, " ").trim(), visibleText: document.querySelector("main").innerText }));
    must(!r.button && !r.sheet && r.text.includes("サーバに送り") && !r.visibleText.includes("サーバ"), `ボタンが無いのに、送ると言っている: ${JSON.stringify(r)}`);
    return "ボタンも、送るという字も出ない";
  },
});

CASES.push({
  // ⚠ **1 件も無いとき。**⚠ **空白にしない**（`CLAUDE.md` §4-1）。
  //   ⚠ **「無い」だけを言わない。**⚠ **何をすれば並ぶかを言う。**
  name: "/saved は、1 件も無いときに次にすることを言う",
  path: "/saved", origin: NEXT_BASE, viewport: SP,
  async check(page) {
    await waitFor(page, () => document.getElementById("listEmpty").checkVisibility(), "空の案内");
    const r = await page.evaluate(() => ({
      rows: document.querySelectorAll("#listItems li").length,
      heading: document.querySelector(".list__emptyH").textContent.trim(),
      body: document.querySelector(".list__emptyP").textContent.replace(/\s+/g, " ").trim(),
      note: document.getElementById("listNote").checkVisibility(),
      backLink: [...document.querySelectorAll(".brand a")].find((e) => e.checkVisibility())?.getAttribute("href"),
    }));
    must(r.rows === 0, `1 件も無いはずなのに ${r.rows} 行ある`);
    must(/保存していません/.test(r.heading), `見出しが違う: ${r.heading}`);
    // ⚠ **何をすれば並ぶか**（⚠ 保存の道と、⚠ 受け取る道の 2 つ）
    must(/保存/.test(r.body) && /並びます/.test(r.body), `保存の道を言っていない: ${r.body}`);
    must(/合言葉/.test(r.body), `別の端末から受け取る道を言っていない: ${r.body}`);
    // ⚠ **0 件のときに、残っているとは言わない**（⚠ 残っているものが無い）
    must(!r.note, "1 件も無いのに「この端末に残っています」を出している");
    must(r.backLink === "./", `アプリへ戻る道が無い: ${r.backLink}`);
    return `「${r.heading}」／ ${r.body.slice(0, 30)}…`;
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
  // ⚠ **置けなかったときは、⚠ 進まない**（2026-08-30）。
  //   ⚠ **`/saved` は `localStorage` から作る。**⚠ **置けていなければ、⚠ 何も並ばない。**
  //   ⚠ **黙って空の一覧へ送ると、⚠ 「消えた」と読める**（`CLAUDE.md` §1）。
  // ⚠ **この道は、⚠ 検査を足すまで一度も通っていなかった**（⚠ わざと壊しても素通りした）。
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
    // ⚠ **見せてから押してもらう一歩は無い**（2026-08-30）。⚠ **押さずに足しに行く。**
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
    // ⚠ **「足しました」と言わない**（⚠ 置けていない）
    must(!/足しました/.test(r.heading), `置けていないのに足したと言っている: ${r.heading}`);
    must(/保存できませんでした/.test(r.heading), `置けなかったと言っていない: ${r.heading}`);
    must(r.body === reason, `置けない理由が違う: ${r.body}`);
    must(!r.emptyParagraphs, `字の無い段落が ${r.emptyParagraphs} つ残っている`);
    // ⚠ **置けていないので、⚠ 控えは変わらない**（⚠ 変わっていたら、⚠ 断りのほうが嘘）
    must(r.cached === (name === "控えが壊れている" ? "{" : null), `置けていないのに控えが変わった: ${r.cached}`);
    must(!r.inputField, "置けなかったのに、入力欄が残っている");
    return `${r.path} に留まり「${r.heading}${r.body}」`;
  },
});

// ⚠ **`/deep` の戻る道**（2026-08-30。⚠ Owner が決めた）。
//
// ⚠ **入口が 3 つあるのに、⚠ 出口が 1 つしか無かった。**
//     地図 → /deep         ⚠ 地図へ戻るのが自然
//     保存の一覧 → /deep   ⚠ 一覧へ戻るのが自然
//     共有リンクで直接      ⚠ どちらでもない。⚠ **「もどる」は嘘**
//
// ⚠ **`history.length` では分からない**（⚠ 実測 2026-08-30: ⚠ 直接ひらいても 2）。
//   ⚠ **`document.referrer` なら分かれる。**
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
    // ⚠ **見ていない場所に「もどる」とは言えない**（`CLAUDE.md` §4）
    must(!/もどる|戻る|ひとつ前/.test(r.text), `直接ひらいたのに戻ると言っている: ${r.text}`);
    must(/地図で見る/.test(r.text), `行き先を言っていない: ${r.text}`);
    // ⚠ **場所を渡す**（⚠ 既定の場所へ飛ばさない）
    must(/ll=\d/.test(r.linkTarget ?? ""), `地図へ場所を渡していない: ${r.linkTarget}`);
    return `「${r.text}」→ ${r.linkTarget}`;
  },
});

CASES.push({
  // ⚠ **同じサイトから来たとき。**⚠ **直前へ返す。**
  //   ⚠ **本当に戻るところまで見る**（⚠ 字が変わるだけでは、⚠ 何も確かめていない）。
  name: "深掘り画面から、来た画面へ戻れる",
  path: "/saved", origin: NEXT_BASE, viewport: PC,
  setup: (page) => page.addInitScript((l) => {
    localStorage.setItem("konjaku-next-saved-v1", JSON.stringify(l));
  }, [{ lat: 35.65531, lon: 139.79672, name: "東京都江東区豊洲三丁目",
        value: "旧水部", at: 1788000000000 }]),
  async check(page) {
    await waitFor(page, () => document.querySelectorAll("#listItems li").length > 0, "一覧の行");
    // 広い幅の一覧は、右に読み物を出すので深掘りへ移らない。ここで見るのは「来た画面へ戻る」なので、リンクで移る
    await page.evaluate(() => {
      const a = document.createElement("a"); a.href = "./deep?ll=35.65531,139.79672";
      document.body.append(a); a.click();
    });
    await waitFor(page, () => location.pathname.includes("deep"), "深掘り画面");
    await whenShown(page, () => document.getElementById("back").getAttribute("href") !== "./");
    const text = await page.evaluate(() => document.getElementById("back").textContent.trim());
    must(/ひとつ前/.test(text), `同じサイトから来たのに、直前へ返す字でない: ${text}`);
    await page.locator("#back").click();
    // ⚠ **道が変わっただけでは待てていない。**⚠ **一覧が作り直されるのを待つ。**
    //   ⚠ **器（道）ではなく、⚠ 結果（行）を待つ**（`CLAUDE.md` §9）。
    //   ⚠ **元は道だけ待って行数を数えており、⚠ 手元で 4 回に 2 回落ちた**
    //     （2026-09-02。⚠ CI でも落ちた）。⚠ **作り直されないなら、⚠ ここで時間切れになる。**
    await waitFor(page,
      () => location.pathname.endsWith("/saved")
        && document.querySelectorAll("#listItems li").length > 0,
      "戻った先の一覧");
    const returned = await page.evaluate(() => ({
      path: location.pathname,
      rows: document.querySelectorAll("#listItems li").length,
    }));
    must(/\/saved$/.test(returned.path), `来た画面へ戻っていない（いま ${returned.path}）`);
    must(returned.rows === 1, `戻った先の行数が違う（${returned.rows} 行）`);
    return `「${text}」→ ${returned.path}（${returned.rows} 件）`;
  },
});

CASES.push({
  // ⚠ **新しいタブで開かれた場合**（⚠ ctrl＋クリック・中クリック）。
  //   ⚠ **referrer は同じサイトなのに、⚠ 戻る先が無い。**
  //   ⚠ **`history.length` では見分けられない**（⚠ 文書の実測）。
  //   ⚠ **戻れたかどうかは、⚠ 戻ってみないと分からない。**⚠ **戻らなければ地図へ送る。**
  name: "新しいタブで深掘りを開いても、押して行き止まりにならない",
  path: `/deep?${TOYOSU}`, origin: NEXT_BASE, viewport: PC,
  // ⚠ **同じサイトの referrer を付けて開く。**⚠ **そのうえで `back()` を効かなくする。**
  //   ⚠ **走者は `about:blank` から始まるので、⚠ 「戻る先が無い」をそのままは作れない**
  //   （⚠ `back()` が `about:blank` へ戻ってしまう）。⚠ **だから直接そうする。**
  //   ⚠ **実機の中クリックは、⚠ これで確かめたことにはならない**（`CLAUDE.md` §1）。
  //   ⚠ **ここで言えるのは「戻れなかったときに受け皿が働く」まで。**
  goto: { referer: `${NEXT_BASE}/saved` },
  setup: (page) => page.addInitScript(() => {
    history.back = () => {};   // ⚠ 新しいタブ（戻る先が無い）と同じ状態
  }),
  async check(page) {
    await whenShown(page, () => document.getElementById("back").getAttribute("href") !== "./");
    const before = await page.evaluate(() => ({
      text: document.getElementById("back").textContent.trim(),
      referrer: document.referrer, historyLength: history.length,
    }));
    must(/ひとつ前/.test(before.text), `同じサイトの referrer なのに字が違う: ${before.text}`);
    await page.locator("#back").click();
    // ⚠ **戻れないので、⚠ 受け皿が働いて地図へ出る**（⚠ 押しても何も起きない、にしない）
    await page.waitForURL((u) => !/deep/.test(u.pathname), { waitUntil: "commit", timeout: 10000 }).catch(() => {});
    const after = await page.evaluate(() => ({
      path: location.pathname, place: new URL(location.href).searchParams.get("ll"),
    }));
    must(!/deep/.test(after.path), `押しても行き止まりのまま（いま ${after.path}）`);
    must(after.place, `地図へ場所を渡していない（${after.path} ／ ll=${after.place}）`);
    return `戻れない → ${after.path}?ll=${after.place}`;
  },
});

const DESKTOP_WIDTH = { width: 1440, height: 950 };
const PHONE_WIDTH = { width: 393, height: 830 };   // ⚠ **下の帯が出る高さ**（`tabs.css`）

// 上の帯は、どの画面でも同じ行き先（2026-12-30。Owner 判断）。
//   狭い幅は「今昔」☆ メニュー。/saved と /deep だけ、「今昔」の代わりに「← 地図」。
//   広い幅は「今昔」「地図」「保存した場所」メニュー。
//   DOM には両方の幅のものが在り、CSS が出し分ける。だから、見えて押せるかを画面で測る。
//   ページの下の案内はやめたので、帯は、下まで送っても見えていること。
for (const [name, viewport, fontScale] of [["広い幅", DESKTOP_WIDTH, 1], ["狭い幅", SP, 1], ["いちばん狭い幅", { width: 320, height: 640 }, 1],
  ["いちばん狭い幅・字 200%", { width: 320, height: 640 }, 2]]) for (const [polygon, path] of
  [["地図", `/?${TOYOSU}`], ["保存した場所", "/saved"], ["深掘り", `/deep?${TOYOSU}`], ["規約", "/terms"]]) CASES.push({
  name: `上の帯の行き先が、見えて押せる: ${polygon}（${name}）`, path, origin: NEXT_BASE, viewport,
  setup: (page) => page.addInitScript((fontScale) => {
    localStorage.setItem("konjaku-next-saved-v1", JSON.stringify([1, 2, 3].map((i) => ({ lat: 35 + i / 10, lon: 139, name: `場所 ${i}`, value: "低地", at: 1 }))));
    // 地図が別の場所を覚えていても、深掘りの「← 地図」は、いま読んでいる場所へ行く
    if (location.pathname === "/deep") sessionStorage.setItem("konjaku-place-v1", JSON.stringify({ lat: 36, lon: 138, from: "map", ll: "" }));
    addEventListener("DOMContentLoaded", () => { document.documentElement.style.fontSize = `${fontScale * 100}%`; });
  }, fontScale),
  async check(page) {
    await waitFor(page, () => document.getElementById("star").textContent.includes("3"), "☆ の件数");
    await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight)); await page.waitForTimeout(300);
    const r = await page.evaluate(() => ({
      button: [...document.querySelectorAll(".brand__inner > a, .menu__btn")].filter((e) => e.checkVisibility()).map((e) => {
        const b = e.getBoundingClientRect(), top = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2);
        return { name: e.className, linkTarget: e.getAttribute("href"), w: b.width, h: b.height, left: b.left, right: b.right, pressable: e.contains(top) };
      }), reading: document.getElementById("star").getAttribute("aria-label"), width: innerWidth, y: scrollY }));
    const back = ["保存した場所", "深掘り", "受け取り"].includes(polygon);
    must(r.button.map((x) => x.name).join(" ") === (name === "広い幅" ? "brand__name brand__map star menu__btn" : `${back ? "phoneBack" : "brand__name"} star menu__btn`),
      `帯に出ているものが違う: ${r.button.map((x) => x.name).join(" ")}`);
    for (const x of r.button) {
      must(x.w >= 44 && x.h >= 44, `${x.name} が 44 を割っている（${x.w}x${x.h}）`);
      must(x.pressable && x.left >= 0 && x.right <= r.width, `${x.name} が覆われているか、はみ出している`);
    }
    r.button.slice(1).forEach((x, i) => must(x.left >= r.button[i].right - 1, `${r.button[i].name} と ${x.name} が重なっている`));
    must(r.reading === "保存した場所 3 件", `読み上げの名前が違う: ${r.reading}`);
    if (polygon === "深掘り" && name !== "広い幅") must(/^\.\/\?ll=35\.\d+,139\.\d+$/.test(r.button[0].linkTarget), `「← 地図」が、この場所を渡していない: ${r.button[0].linkTarget}`);
    return `${r.button.map((x) => x.name).join(" ")}（${Math.round(r.y)}px 送ったあと）`;
  },
});

// 上の帯の左右の端は、その画面の中身の端とそろう（2026-12-30。Owner の指摘）。
//   見える所で測る: 左は印（狭い幅は「← 地図」）、右は三本線。中身は、器の余白の内側。
//   幅の正本は brand.css の .page と --page。広くした画面でも一緒に動くことを、--page を替えて見る。
//   狭い幅の地図だけは、浮かべた箱どうしなので、箱の余白の差（4px）までよしとする。
//   広い幅の地図は、左が板の中の字、右が画面の端（地図は画面の端まで在る）。
for (const [polygon, path] of [["地図", `/?${TOYOSU}`], ["深掘り", `/deep?${TOYOSU}`], ["保存した場所", "/saved"], ["受け取り", "/take"], ["このサイトについて", "/about"], ["プライバシー", "/privacy"], ["規約", "/terms"], ["無い URL", "/nai/fukai"]]) CASES.push({
  name: `上の帯と中身の、左右の端がそろっている: ${polygon}`, path, origin: NEXT_BASE, viewport: DESKTOP_WIDTH,
  setup: (page) => page.addInitScript(() => localStorage.setItem("konjaku-next-saved-v1", JSON.stringify([{ lat: 35.6735, lon: 139.8255, name: "江東区北砂三丁目", value: "旧水部", at: 1 }]))),
  async check(page) {
    await waitFor(page, () => document.getElementById("star").textContent.includes("1"), "☆ の件数");
    const measure = () => page.evaluate(() => {
      const isVisible = (s) => [...document.querySelectorAll(s)].find((e) => e.checkVisibility()), boxOf = (e) => e.getBoundingClientRect();
      const insideRing = (e) => { const c = getComputedStyle(e), q = boxOf(e); return [q.left + parseFloat(c.paddingLeft), q.right - parseFloat(c.paddingRight)]; };
      // 一覧と読み物が並ぶときは、左は一覧の左、右は読み物の右。左に目次があるときは、左は目次の左
      const leftContainer = isVisible("main,#doc,#bar"), rightContainer = isVisible(".reader__doc") ?? leftContainer, ground = boxOf(document.querySelector(".brand"));
      return { band: [boxOf(isVisible(".phoneBack,.brand__name")).left, boxOf(isVisible(".menu__bars")).right], content: [insideRing(isVisible(".about--toc .toc") ?? leftContainer)[0], insideRing(rightContainer)[1]],
        ground: ground.left === 0 && ground.width === document.documentElement.clientWidth };
    });
    const output = [];
    for (const [width, expand] of [[390], [700], [1024], [1280], [1600], [1600, "57rem"]]) {
      await page.setViewportSize({ width: width, height: 850 });
      await page.evaluate((v) => document.body.style.setProperty("--page", v ?? ""), expand ?? null);
      await page.waitForTimeout(100);
      if (polygon === "保存した場所" && width >= 700) await waitFor(page, () => !!document.querySelector(".reader__doc"), "右の読み物");
      const wideMap = polygon === "地図" && width >= 700;
      if (wideMap && expand) continue;   // 地図の帯は、いつも画面の幅
      const r = await measure(); if (wideMap) r.content[1] = width - 12;
      const difference = r.band.map((x, i) => Math.abs(x - r.content[i])), allow = polygon === "地図" && width < 700 ? 4.5 : 1;
      must(r.ground, `帯の地が、画面の幅いっぱいでない（幅 ${width}）`);
      must(difference.every((d) => d <= allow), `端がそろっていない（幅 ${width}${expand ? `・中身 ${expand}` : ""}）: 帯 ${r.band.map(Math.round)} ／ 中身 ${r.content.map(Math.round)}`);
      const area = r.content[1] - r.content[0];
      const decision = Math.min(width - 48, expand ? 912 : { "深掘り": 912, "保存した場所": 1256, "規約": 848 }[polygon] ?? 608);
      must(width < 1280 || wideMap || Math.abs(area - decision) <= 1, `中身の幅が、決めた幅でない（幅 ${width}）: ${area}`);
      output.push(`${width}: ${r.content.map(Math.round).join("-")}`);
    }
    return output.join(" ／ ");
  },
});

// サイトの案内と明るさは、どの幅でもメニューの中（2026-12-30。Owner 判断。ページの下の案内はやめた）。
for (const [name, viewport, fontScale, js] of [["PC", DESKTOP_WIDTH, 1, true], ["いちばん狭い幅", { width: 320, height: 640 }, 1, true],
  ["いちばん狭い幅・字 200%", { width: 320, height: 640 }, 2, true], ["JavaScript なし", SP, 1, false]]) CASES.push({
  name: `メニューが開いて、中の行き先へ行ける: ${name}`, path: "/terms", origin: NEXT_BASE, viewport,
  async check(page) {
    // JavaScript が動かないときは、帯の HTML と CSS だけで開けること（同じ字を、動かない画面で開き直す）
    const ctx = js ? null : await page.context().browser().newContext({ javaScriptEnabled: false, viewport });
    const p = ctx ? await ctx.newPage() : page;
    try {
      if (ctx) await p.goto(`${NEXT_BASE}/terms`);
      await p.evaluate((fontScale) => { document.documentElement.style.fontSize = `${fontScale * 100}%`; }, fontScale);
      await p.locator(".menu__btn").click();
      const items = p.locator(".menu__item"), linkTarget = [];
      const bandBottom = (await p.locator(".brand").boundingBox()).height;
      for (let i = 0; i < await items.count(); i++) {
        const a = items.nth(i); await a.scrollIntoViewIfNeeded();
        const b = await a.boundingBox(); must(b && b.height >= 44 && b.x >= 0 && b.x + b.width <= viewport.width, `${i + 1} 本目が小さいか、はみ出している: ${JSON.stringify(b)}`);
        linkTarget.push((await a.getAttribute("href")).replace(/^mailto:.*/, "メール"));
      }
      must(linkTarget.join(" ") === "./about ./privacy ./terms メール", `行き先が違う: ${linkTarget.join(" ")}`);
      const sheet = await p.locator(".menu__panel").boundingBox();
      must(sheet.y >= bandBottom && sheet.y + sheet.height <= viewport.height, `板が帯に重なるか、画面から出ている: ${JSON.stringify(sheet)}`);
      must(await p.locator("#theme").isVisible() === js, js ? "明るさが出ていない" : "動かないのに、明るさが出ている");
      if (js) {   // キーボードだけで、順にたどれて閉じられる
        await p.locator(".menu__btn").focus(); const order = [];
        for (let i = 0; i < 5; i++) { await p.keyboard.press("Tab"); order.push(await p.evaluate(() => document.activeElement.id || document.activeElement.getAttribute("href").replace(/^mailto:.*/, "メール"))); }
        must(order.join(" ") === "./about themeSelect ./privacy ./terms メール", `Tab の順が違う: ${order.join(" ")}`);
        await p.keyboard.press("Escape");
        must(await p.evaluate(() => !document.querySelector(".menu").open && document.activeElement.className === "menu__btn"), "Esc で閉じないか、焦点が戻らない");
      }
      if (js) await p.locator(".menu__btn").click();
      await items.nth(0).click(); await p.waitForURL(/\/about/);
      return `${linkTarget.join(" ")} ／ 板 ${Math.round(sheet.width)}x${Math.round(sheet.height)}`;
    } finally { await ctx?.close(); }
  },
});

// 出典とメニューは、別のファイルが閉じる。両方が開いているときの焦点は、開いた順にも、読み込む順にもよらない
for (const [name, viewport] of [["スマホ", SP], ["PC", DESKTOP_WIDTH]]) CASES.push({
  name: `出典とメニューをキーボードで開いて Esc を押すと、両方が閉じ、焦点はメニューのボタンへ戻る（${name}）`, path: "/", origin: NEXT_BASE, viewport,
  async check(page) {
    const parts = { "出典": ".attrib__btn", "メニュー": ".menu__btn" };
    const press = async (names) => {
      for (const name of names) { await page.locator(parts[name]).focus(); await page.keyboard.press("Enter"); }
      const opened = await page.evaluate(() => [...document.querySelectorAll(".attrib[open], .menu[open]")].length);
      must(opened === names.length, `${names.join("→")}: 開いていない（この検査が何も見ていない）`);
      await page.keyboard.press("Escape");
      return page.evaluate(() => [document.querySelectorAll(".attrib[open], .menu[open]").length, document.activeElement.className].join(" "));
    };
    for (const [names, wanted] of [[["出典", "メニュー"], "0 menu__btn"], [["メニュー", "出典"], "0 menu__btn"], [["出典"], "0 attrib__btn"], [["メニュー"], "0 menu__btn"]]) {
      const seen = await press(names);
      must(seen === wanted, `${names.join("→")} のあと Esc: ${seen}（${wanted} のはず）`);
    }
    return "2 つの順と、片方だけ";
  },
});

// 件数は、保存したその場と、ほかのタブで変わったときにも合う。読めないときは、件数を言わない。
CASES.push({
  name: "上の帯の件数が、いまの控えと合う", path: "/terms", origin: NEXT_BASE, viewport: SP,
  async check(page) {
    const inspect = (p) => p.evaluate(() => [document.getElementById("starMark").textContent, document.getElementById("starCount").textContent, document.getElementById("star").getAttribute("aria-label")].join("|"));
    must(await inspect(page) === "☆|0|保存した場所 0 件", `0 件のとき: ${await inspect(page)}`);
    // ほかのタブの代わり。同じ置き場を持つ別の窓で書くと、この画面へ知らせが届く
    await page.evaluate(() => new Promise((ok) => { const f = document.createElement("iframe"); f.name = "別"; f.onload = ok; f.src = "./about"; document.body.append(f); }));
    const another = page.frame({ name: "別" });
    const write = (v) => another.evaluate((v) => localStorage.setItem("konjaku-next-saved-v1", v), v);
    await write(JSON.stringify([{ lat: 35, lon: 139, name: "あ", value: "低地", at: 1 }]));
    await waitFor(page, () => document.getElementById("starCount").textContent === "1", "ほかのタブで足した件数");
    must(await inspect(page) === "★|1|保存した場所 1 件", `1 件のとき: ${await inspect(page)}`);
    await write("{壊れた");
    await waitFor(page, () => document.getElementById("starCount").textContent === "", "読めないとき");
    must(await inspect(page) === "☆||保存した場所", `読めないとき: ${await inspect(page)}`);
    return "0 件・1 件・読めない";
  },
});

// ⚠ **名乗りは、⚠ 印と字が縦の真ん中でそろう**（2026-09-01。⚠ Owner 指示で直した）。
//
// ⚠ **実測（2026-09-01・直す前）**: ⚠ **帯の中で、⚠ 字だけが上端へ貼り付いていた。**
//     ⚠ 印の中心 y22 ／ ⚠ 今昔 y10 ／ ⚠ 添え書き y10.5   ⚠ **12px ずれていた**
//   ⚠ **`align-items:baseline` にしていたので、⚠ 字の塊は cross-start へ寄り、
//     ⚠ `align-self:center` を持つ印だけが真ん中にいた。**
//
// ⚠ **静的検査では出ない。**⚠ **規則を読んでも、⚠ 何 px ずれるかは分からない。**
// ⚠ **数を書き写さない。**⚠ **3 つの中心が、⚠ 互いにそろっているかで見る。**
for (const [name, viewport] of [
  ["PC", DESKTOP_WIDTH],
  ["スマホ", PHONE_WIDTH],
]) {
  CASES.push({
    name: `${name}の名乗りは、印と字が縦の真ん中でそろっている`,
    path: "/about", origin: NEXT_BASE, viewport,
    async check(page) {
      await page.waitForTimeout(800);
      const r = await page.evaluate(() => {
        const box = (sel) => {
          const e = document.querySelector(sel);
          if (!e) return null;
          const q = e.getBoundingClientRect();
          return { x: +q.x.toFixed(1), right: +q.right.toFixed(1),
                   center: +(q.y + q.height / 2).toFixed(1), height: +q.height.toFixed(1) };
        };
        return { name: box(".brand__name"), mark: box(".brand__mark"),
                 title: box(".brand__title"), caption: box(".brand__tag") };
      });
      for (const [k, v] of Object.entries(r)) must(v, `名乗りの ${k} が無い`);
      // ⚠ **3 つの中心が、⚠ 互いに 2px 以内**（⚠ 直す前は 12px 離れていた）
      const center = [r.mark.center, r.title.center, r.caption.center];
      const offset = +(Math.max(...center) - Math.min(...center)).toFixed(1);
      must(offset <= 2,
        `名乗りの印と字が縦にそろっていない（ずれ ${offset}px ／ `
        + `印 ${r.mark.center} 今昔 ${r.title.center} 添え書き ${r.caption.center}）`);
      // ⚠ **帯の真ん中にいること**（⚠ 3 つそろって上や下へ寄っていないか）
      const fromBand = +(Math.abs(center[0] - r.name.center)).toFixed(1);
      must(fromBand <= 2, `名乗りが帯の真ん中にいない（${fromBand}px ずれ）`);
      // ⚠ **印と名前は 1 つのまとまり、⚠ 添え書きはその説明。**
      //   ⚠ **間を同じにすると 3 つが等間隔になり、⚠ 印が名前から離れて見える。**
      const markToTitle = +(r.title.x - r.mark.right).toFixed(1);
      const titleToCaption = +(r.caption.x - r.title.right).toFixed(1);
      must(markToTitle < titleToCaption,
        `印と名前の間が、名前と添え書きの間より狭くない（${markToTitle}px / ${titleToCaption}px）`);
      return `ずれ ${offset}px（印 ${r.mark.center} 今昔 ${r.title.center} 添 ${r.caption.center}）`
           + ` ／ 間 ${markToTitle}px → ${titleToCaption}px`;
    },
  });
}

// ⚠ **初めて開いた人への案内**（2026-09-02。Owner 判断）。
//
// ⚠ **実測（2026-09-02・375×667・本番）で、⚠ 次の 2 つが出た**:
//     ⚠ **最初の画面に押せるものが 14 個。**⚠ **色で塗られていたのは 2 個だけ**
//       （⚠ 現在地と、⚠ **出典**。⚠ **出典が主な操作と同じ強さで塗られていた**）
//     ⚠ **板の 1 行目が、⚠ 初回・共有リンク・地図を動かしたあとの 3 通りとも
//       「いまいる場所」と出ていた。**⚠ **位置情報は 1 度も求めていない。**
//
// ⚠ **静的検査（㉑）は字と構造しか見ない。**⚠ **見えているか・触れるか・
//   出どころごとに変わるかは、⚠ ここでしか出ない。**
// ⚠ **名乗りは、⚠ 出どころごとに別の字になること。**
//   ⚠ **字を書き写さない。**⚠ **製品（`KonjakuAnswer.WHERE`）から借りる**
//     （⚠ 書き写すと、⚠ 言い直したときに製品ではなく検査が落ちる）。
//   ⚠ **1 枚の中で、⚠ 既定 → 地図を動かす → 現在地が取れない、⚠ の 3 つを通す。**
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
    // ⚠ **7 通りが別の字であること**（⚠ 揃えて 1 つに潰さない）。
    must(new Set(Object.values(table)).size === 7,
      `名乗りの 7 通りに同じ字がある: ${Object.values(table).join(" / ")}`);

    // ⚠ 1. ⚠ **初めて開いたとき。**⚠ **位置情報は 1 度も求めていない。**
    await waitAnswer(page);
    const defaults = await textOf();
    must(defaults === table.default, `初めて開いたときの名乗りが違う: 「${defaults}」`);
    must(defaults !== table.here, "初めて開いたのに、いる場所だと名乗っている");

    // ⚠ 2. ⚠ **地図を引いたあと。**
    //   ⚠ **引く場所を決め打ちしない。**⚠ **地図が受ける点を、⚠ その場で測って選ぶ。**
    //     ⚠ **実際に踏んだ（2026-09-02）**: ⚠ **(187,300) を決め打ちしたら、⚠ 単体では緑・
    //       ⚠ 全件で赤になった。**⚠ **豊洲は年代が 7 つあって板が高く、⚠ その点は板の上だった。**
    //       ⚠ **控えが冷えていると板が低くなるので、⚠ 単体では偶然地図に当たっていた。**
    //     ⚠ **「引けなかった」を「名乗りが変わらない」と読み違えていた。**
    const dragPoints = await page.evaluate(() => {
      // ⚠ **検索欄と、下から出る物のあいだ。**⚠ **ここが、⚠ いちばん広い地図の帯域。**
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

    // ⚠ 3. ⚠ **現在地が取れないとき。**⚠ **出ている答えは消さない。**
    //   ⚠ **端末の位置情報そのものは呼ばない**（⚠ 相手の答えに依存する検査にしない）。
    //   ⚠ **「取れなかった」側だけを、⚠ こちらで作る。**
    await page.evaluate(() => {
      Object.defineProperty(navigator, "geolocation", {
        configurable: true,
        value: { getCurrentPosition: (_ok, ng) => ng({ code: 1, message: "denied" }) },
      });
    });
    await page.click("#here");
    // ⚠ **断りは、⚠ 名乗りとは別の行に出る**（⚠ 名乗りの行には入らない。⚠ 器が狭い）。
    await page.waitForFunction(
      () => {
        const n = document.getElementById("say");
        return !n.hidden && /現在地を取得できませんでした/.test(n.textContent);
      }, null, { timeout: 30000 })
      .catch(() => { throw new Error("現在地が取れなかったのに、断りが出ない") });
    const onFailure = await page.evaluate(() =>
      document.getElementById("say").textContent.trim());
    // ⚠ **名乗りは、⚠ 断りに置き換わらない**（⚠ どこを見ているかは残る）。
    must(await textOf() === table.map, `断りが、名乗りを消している: 「${await textOf()}」`);
    const answerOnFailure = await answer();
    // ⚠ **答えは残っている**（Owner 判断。⚠ 消すと画面が空になる）。
    must(answerOnFailure === answerAfterDrag,
      `現在地が取れなかったら、答えが変わった: 「${answerAfterDrag}」→「${answerOnFailure}」`);
    // ⚠ **ただし、⚠ 残っているものが何かを言い直している**（⚠ 断りだけだと嘘になる）。
    const isContinuing = await page.evaluate((f) => window.KonjakuAnswer.WHERE_STILL[f], "map");
    must(onFailure.includes(isContinuing),
      `断りが、いま出ているものを言っていない: 「${onFailure}」（⚠ 「${isContinuing}」が要る）`);
    must(!onFailure.includes("東京・豊洲"),
      `渋谷を見ている人に「東京・豊洲」と言っている: 「${onFailure}」`);

    // ⚠ 4. ⚠ **現在地が取れたとき。**⚠ **ここだけが、⚠ 本当にいる場所。**
    //   ⚠ **端末の位置情報は呼ばない**（⚠ 相手の答えに依存する検査にしない）。
    //     ⚠ **「取れた」側を、⚠ こちらで作る。**⚠ 座標は春日部。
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

    // ⚠ 5. ⚠ **検索で選んだとき。**⚠ **住所検索の答えは、⚠ こちらで作る**
    //   （⚠ 外の相手がいま何を返すかを、⚠ この検査は主張しない。`CLAUDE.md` §9）。
    //   ⚠ **通るのは製品の道**（⚠ 送信 → 並べ替え → 候補を押す）。⚠ **中の変数は触らない。**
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

// ⚠ **詳細版が無い土地でも、⚠ 地図が答えと同じことを言う**（hidetzu/konjaku#494。Owner 判断）。
//
// ⚠ **実測（2026-09-06・本番 `87a35cc`）**: ⚠ **軽井沢は詳細版（z16）が 404 で、⚠ 広域版（z13）に面が在る。**
//   ⚠ **判定は広域版へ落ちて区分を答えるのに、⚠ 地図は 0 画素だった。**
// ⚠ **利用者役 3 名のうち 1 名が、⚠ 文章のほうを疑った**（⚠ 実在の利用者ではない）:
//   ⚠ 「地図に無いのに、⚠ どこから低地だと言っているんだろう」。
//
// ⚠ **豊洲（詳細版が在る土地）は、⚠ 変わっていないことも見る。**⚠ **落ちる先を足しただけ。**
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
      // ⚠ **器ではなく、⚠ 塗りが落ち着くのを待つ**（`CLAUDE.md` §9）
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
      // ⚠ **凡例は初期画面に出る**（⚠ 色の意味が無いと、⚠ 3/3 が緑を「森」と読んだ）
      must(r.isInView, "凡例が初期画面に出ていない（⚠ 色の意味が分からない）");
      // ⚠ **足元の区分が、⚠ 必ず 1 つ目**（⚠ 自分の立っているところが分からなくなる）
      must(/^[^、]+（ここ）/.test(r.legend[0]), `凡例の 1 つ目が足元ではない: ${r.legend[0]}`);
      // ⚠ **答えに出ている区分が、⚠ 凡例にも在る**（⚠ 文章と地図が同じことを言う）。
      //   ⚠ **どちらの行に出るかは土地による**（2026-09-06。hidetzu/konjaku#495）:
      //     ⚠ 明治期が答えた土地   → 2 行目（⚠ 見出しは明治期の答え）
      //     ⚠ 明治期が無い土地     → 見出し（⚠ 2 行目は空）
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

// ⚠ **計測**（2026-09-06。Owner 判断。`docs/adr/0102`）。
//
// ⚠ **静的検査は「受け側が何を弾くか」を見る**（`test/check/safety.mjs` 1.7）。
//   ⚠ **ここが見るのは「画面が実際に何を送るか」。**⚠ **送っていないものは弾きようがない。**
//
// ⚠ **いちばん大事なのは、⚠ 座標が 1 つも出ていないこと**（Owner 判断＝案A）。
//   ⚠ **画面は座標を持っている。**⚠ **持っているものを送らない、というのは検査でしか守れない。**
// ⚠ **控える先を渡せる**（2026-09-07）。⚠ **開く前に足すときは、⚠ 先に器が要る。**
const captureTelemetry = async (page, sent = []) => {
  await page.route("**/api/events", async (route) => {
    try { sent.push(JSON.parse(route.request().postData() ?? "null")); } catch { sent.push(null); }
    await route.fulfill({ status: 204, body: "" });
  });
  return sent;
};

// 保存した場所を n 件置いてから開く（形は `saved-places.js` が読むものと同じ）。
const seedCache = (page, n) => page.addInitScript((n) => {
  localStorage.setItem("konjaku-next-saved-v1", JSON.stringify(Array.from({ length: n }, (_, i) => ({
    lat: 35.65531 + i * 0.01234, lon: 139.79672 + i * 0.01234,
    name: "東京都江東区豊洲", value: "埋立地", at: 1756400000000 + i * 86400000,
  }))));
}, n);

for (const [name, path, waitingOnes, needed, cache = null] of [
  ["このサイトについて", "/about", null, { event_type: "page_load", page: "about", entry_point: null }],
  // ⚠ **深掘りも `page_load`**（2026-09-08。`docs/adr/0104`）。
  //   ⚠ **名前は消したが、⚠ 情報は消していない。**
  //   ⚠ **共有リンクで開かれたことは `entry_point`（link）が持つ。**⚠ **ここで固定する。**
  ["深掘り", `/deep?${TOYOSU}`, null, { event_type: "page_load", page: "deep", entry_point: "link" }],
  // **一覧は、0 件と 1 件以上の両方で見る。**通る道が違う。
  //   1 件以上のとき、計測の手前で抜けていて 1 本も飛んでいなかった（`docs/adr/0102` の追記）。
  ["保存 0 件の一覧", "/saved", null, { event_type: "page_load", page: "saved", entry_point: null }, 0],
  ["保存 2 件の一覧", "/saved", null, { event_type: "page_load", page: "saved", entry_point: null }, 2],
]) {
  // ⚠ **開く前に控え始め、⚠ 1 回しか開かない**（2026-09-07）。
  //   ⚠ **前は「走者が開く → 控え始める → もう一度開く」だった。**
  //   ⚠ **1 回目に飛んだぶんは、⚠ 誰も見ていない。**
  //   ⚠ **CI（`main` の定期実行 2026-09-07 03:53 UTC）で、⚠ `page_load` が 2 本に見えて落ちた。**
  //     ⚠ **手元では再現しない**（⚠ 実測: 同じ流れ 88 回・`--group=core` 全 143 件・
  //     ⚠ CPU 20 倍遅く・回線 200ms でも 0 回）。⚠ **なぜ 2 本になったかは、まだ分かっていない。**
  //   ⚠ **分かっていないので、⚠ 「直した」とは言わない。**⚠ **2 回開くのをやめただけ。**
  //     ⚠ **こうすると、⚠ 2 本出たときは「1 回開いて 2 本送った」以外に読めなくなる**
  //     （⚠ 主張はむしろ強くなる）。
  const sent = [];
  CASES.push({
    name: `${name}を開くと、⚠ 計測が 1 本だけ飛ぶ`,
    path, origin: NEXT_BASE, viewport: SP,
    setup: async (page) => {
      await watchTime(page); sent.length = 0; await captureTelemetry(page, sent);
      if (cache !== null) await seedCache(page, cache);
    },
    async check(page) {
      await passTime(page, waitingOnes ?? 4000);
      // 置いた件数が並んでいること（並んでいないと、0 件の道を 2 回見ただけになる）
      if (cache !== null) {
        const row = await page.locator("#listItems .list__a").count();
        must(row === cache, `一覧に ${row} 件（${cache} 件のはず）`);
      }
      const applicable = sent.filter((b) => b && b.event_type === needed.event_type);
      must(applicable.length === 1,
        `${needed.event_type} が ${applicable.length} 本（⚠ 1 本のはず）: ${JSON.stringify(sent)}`);
      const b = applicable[0];
      must(b.metadata?.page === needed.page, `画面の名前が違う: ${JSON.stringify(b.metadata)}`);
      // 画面の名前のほかに、何も添えていないこと（保存の件数や場所を載せない）
      must(Object.keys(b.metadata).join() === "page", `画面の名前以外も送っている: ${JSON.stringify(b.metadata)}`);
      // ⚠ **入口は、⚠ 「共有リンクで開かれたか」を持つ唯一の記録**（`docs/adr/0104`）。
      //   ⚠ **`deep_accessed` を落とすとき、⚠ ここが消えていないことが条件だった。**
      must(b.entry_point === needed.entry_point,
        `入口が違う: ${JSON.stringify(b.entry_point)}（⚠ ${JSON.stringify(needed.entry_point)} のはず）`);
      must(typeof b.session_id === "string" && b.session_id, "訪問の印が入っていない");
      must(typeof b.referrer === "string" && b.referrer, "流入元が入っていない");
      return `${needed.event_type}・画面 ${b.metadata.page}・入口 ${b.entry_point ?? "なし"}・流入元 ${b.referrer}`;
    },
  });
}

CASES.push({
  // ⚠ **案A の本体**（2026-09-06。Owner 判断）。⚠ **座標は 1 つも送らない。**
  //   ⚠ **画面は座標を持っているので、⚠ 「送っていない」は検査でしか守れない。**
  //   ⚠ **一通り操作してから、⚠ 送った本文を全部見る。**
  name: "計測に、⚠ 座標も町名も user-agent も入らない",
  path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport: SP,
  async check(page) {
    const sent = await captureTelemetry(page);
    await page.goto(`${NEXT_BASE}/?${TOYOSU}`, { waitUntil: "domcontentloaded" });
    await waitAnswer(page);
    // ⚠ **押せるものを一通り押す**（⚠ 送る口を全部通す）
    await openPage(page);
    await waitFor(page, () => !document.getElementById("share").hidden, "判定");
    await page.locator("#save").click(); await waitForWrite(page);
    await untilCount(page, () => sent.filter((b) => b?.event_type === "save_place").length, 1);
    await page.waitForTimeout(300);
    must(sent.length > 0, "計測が 1 本も飛んでいない（⚠ この検査が何も見ていない）");
    must(sent.every((b) => b !== null), "読めない本文を送っている");

    // ⚠ **座標・町名・user-agent が、⚠ どこにも入っていないこと**
    const all = JSON.stringify(sent);
    // ⚠ **豊洲の座標そのもの**（⚠ 桁を落として送るのも許さない）
    for (const mark of [/35\.65/, /139\.79/, /豊洲/, /Mozilla/, /latitude/, /longitude/, /user_agent/])
      must(!mark.test(all), `計測に ${mark} が入っている: ${all.slice(0, 300)}`);
    // ⚠ **鍵も、⚠ 決めた 5 つだけ**（⚠ 何でも入る器にしない）
    const key = new Set(sent.flatMap((b) => Object.keys(b)));
    const leftovers = [...key].filter((k) =>
      !["event_type", "session_id", "referrer", "entry_point", "metadata"].includes(k));
    must(!leftovers.length, `決めていない鍵を送っている: ${leftovers.join("、")}`);
    // ⚠ **metadata も `page` だけ**
    const meterKey = new Set(sent.flatMap((b) => Object.keys(b.metadata ?? {})));
    const meterRemainder = [...meterKey].filter((k) => k !== "page");
    must(!meterRemainder.length, `metadata に決めていない鍵がある: ${meterRemainder.join("、")}`);
    // ⚠ **同じ訪問なら、⚠ 印は同じ**（⚠ 1 本ごとに作り直していないこと）
    const marks = new Set(sent.map((b) => b.session_id));
    must(marks.size === 1, `訪問の印が ${marks.size} 種ある（⚠ 同じ訪問なのに）`);
    // 送ったものを、そのまま本物の受け口へ渡す。形がずれると、本番で 1 件も入らないのに、ほかの検査は緑になる
    for (const b of sent) {
      const rowList = [], text = JSON.stringify(b);
      const env = { DB: { prepare: () => ({ bind: (...a) => ({ run: async () => { rowList.push(a); } }) }) } };
      const res = await WORKER_NEXT.fetch(new Request(`${NEXT_BASE}/api/events`, { method: "POST", body: text,
        headers: { Origin: NEXT_BASE, "Content-Type": "application/json", "Content-Length": String(new TextEncoder().encode(text).length) } }), env);
      must(res.status === 204 && rowList.length === 1, `受け口が数えていない（${res.status}・${rowList.length} 行）: ${text}`);
      must([b.event_type, b.session_id, b.referrer].every((v) => v && rowList[0].includes(v)), `受け口が、送ったものを落とした: ${text} → ${JSON.stringify(rowList[0])}`);
    }
    return `${sent.length} 本（${[...new Set(sent.map((b) => b.event_type))].join(" / ")}）`
      + `・座標 0・鍵は決めた 5 つだけ・受け口が 1 行ずつ数えた`;
  },
});

// ⚠ **計測の要求の Referer に、⚠ 場所つきの URL が載らないこと**（2026-12-19。Owner 判断）。
//
// ⚠ **上の検査は「本文」だけを見ていた。**⚠ **座標は、⚠ 本文ではなくヘッダーに載っていた。**
//   ⚠ **実測（2026-12-19・手元）**: ⚠ `/deep?ll=…` と `/?ll=…` のどちらでも、
//     ⚠ `POST /api/events` の Referer が、⚠ 座標ごとの URL だった。
//
// ⚠ **横取りしない。**⚠ **実際に送られたヘッダーを読む**（`allHeaders()`）。
//   ⚠ 行き先は検査が立てた静的サーバで、⚠ 404 が返るだけ。⚠ **本番の数には足さない。**
// ⚠ **対で見るもの**: ⚠ **同じ画面の、⚠ ほかの要求には Referer が載っていること。**
//   ⚠ **載っていなければ、⚠ 読めていないか、⚠ 画面ごと止めたか**（⚠ 「← ひとつ前へ」が壊れる）。
for (const [name, path] of [["深掘り", `/deep?${TOYOSU}`], ["地図", `/?${TOYOSU}`]]) {
  const requests = [];
  CASES.push({
    name: `場所つきの${name}から送る計測の Referer に、⚠ 座標も URL も載らない`,
    path, origin: NEXT_BASE, viewport: SP,
    setup: (page) => { requests.length = 0; page.on("request", (r) => requests.push(r)); },
    async check(page) {
      // 画面を開いたことと、判定が出たこと（地図）・境目（深掘り）の 2 本
      const jumped = () => requests.filter((r) => new URL(r.url()).pathname === "/api/events");
      await untilCount(page, () => jumped().length, 2);
      await page.waitForTimeout(300);
      const telemetry = jumped();
      must(telemetry.length > 0, "計測が 1 本も飛んでいない（⚠ この検査が何も見ていない）");

      const rowList = [];
      const env = { DB: { prepare: () => ({ bind: (...a) => ({ run: async () => { rowList.push(a); } }) }) } };
      for (const r of telemetry) {
        const h = await r.allHeaders();
        must(!("referer" in h), `計測の Referer に URL が載っている: ${h.referer}`);
        // ⚠ **Referer 以外のどのヘッダーにも、⚠ 座標が無いこと**
        must(!/35\.65|139\.79/.test(decodeURIComponent(JSON.stringify(h))),
          `計測のヘッダーに座標が載っている: ${JSON.stringify(h)}`);
        // ⚠ **Origin は残ること**（⚠ 消えると、⚠ 受け側が 1 件も数えない）
        must(h.origin === NEXT_BASE, `計測の Origin が違う: ${h.origin}`);
        // ⚠ **送ったヘッダーのまま、⚠ 本物の受け口へ渡す**
        const body = r.postData();
        const res = await WORKER_NEXT.fetch(new Request(r.url(), { method: "POST", body,
          headers: { Origin: h.origin,
            "Content-Length": String(new TextEncoder().encode(body).length) } }), env);
        must(res.status === 204, `受け口が ${res.status} を返した`);
      }
      must(rowList.length === telemetry.length, `受け口が数えたのは ${rowList.length} / ${telemetry.length} 本`);

      const others = requests.find((r) => new URL(r.url()).pathname === "/infra/measure/measure-send.js");
      must(others, "measure-send.js の要求が見つからない（⚠ 対で見るものが無い）");
      const against = (await others.allHeaders()).referer ?? "";
      must(/ll=35\.65/.test(against),
        `ほかの要求の Referer まで消えている: 「${against}」（⚠ 同じサイトの中では残す方針）`);
      return `${telemetry.length} 本とも Referer なし・Origin あり・受け口が ${rowList.length} 本数えた`;
    },
  });
}

// ⚠ **地図を、⚠ 指で動かす**（2026-12-29）。
//
// ⚠ **前の検査は、⚠ どれもマウスで引いていた。**⚠ **マウスでは最後まで付いてくるので、⚠ 気づけなかった。**
//   ⚠ **実測（2026-12-29・手元・375×667）**: ⚠ 指で横へ 200px 引くと、⚠ **20px で止まり、
//     ⚠ `pointercancel` が来て、⚠ 地図だけ動いて答えは前の場所のまま**だった。
//
// ⚠ **指は CDP の `Input.dispatchTouchEvent` で送る。**⚠ **`PointerEvent` を自分で作らない。**
//   ⚠ 作ったものはブラウザの送りの判断を通らないので、⚠ **直す前でも 200px 動いてしまう**（⚠ 実測）。
//   ⚠ `Input.synthesizeScrollGesture` も同じで、⚠ 直す前でも取り上げられなかった（⚠ 実測）。
// ⚠ **実機の代わりにはならない。**

// ⚠ **「ここ」の印の下に、⚠ 地図のどこが在るか。**⚠ **敷いてあるタイルの位置から読む**
//   （⚠ 製品の変数を覗かない。⚠ 目に見えているものと、⚠ 渡す座標を突き合わせる）。
// 押した所へすべっているあいだは、着くまで待つ
const landed = (page) => waitFor(page, () => !document.querySelector("#map[data-sliding]"), "すべり終わり");
const belowMark = async (page) => { await landed(page); const { px, py, z, T } = await page.evaluate(() => {
  // ベクトルの 1 枚は 512px、画像の 1 枚は 256px
  const img = document.querySelector('[data-layer="base"] :is([data-tile], img)'), T = img.dataset.tile ? 512 : 256;
  const [z, x, y] = (img.dataset.tile ?? img.src.match(/\d+\/\d+\/\d+(?=\.png)/)[0]).split("/").map(Number);
  const image = img.getBoundingClientRect(), mark = document.querySelector("#map .me").getBoundingClientRect();
  const px = x * T + (mark.left + mark.width / 2 - image.left), py = y * T + (mark.top + mark.height / 2 - image.top);
  return { px, py, z, T };
}), [lon, lat] = placeAt(px / T, py / T, z); return { px, py, lon, lat }; };
// ⚠ **答えの場所。**⚠ **深掘りの行き先に入っている座標**（⚠ 保存と「この場所を共有」も同じものを使う）。
const answerPlace = (page) => page.evaluate(() => {
  const [lat, lon] = new URL(document.getElementById("deepLink").href).searchParams.get("ll").split(",").map(Number);
  return { lat, lon };
});
// ⚠ 1px は約 0.00002 度。⚠ **半端な px の丸めは許し、⚠ 数 px のずれは落とす**
const isSamePlace = (a, b) => Math.abs(a.lat - b.lat) < 0.00004 && Math.abs(a.lon - b.lon) < 0.00004;
const answerCatchesUp = async (page) => {
  const now = await belowMark(page);
  await page.waitForFunction(({ lat, lon }) => {
    const [a, b] = new URL(document.getElementById("deepLink").href).searchParams.get("ll").split(",").map(Number);
    return Math.abs(a - lat) < 0.00004 && Math.abs(b - lon) < 0.00004;
  }, now, { timeout: 15000 }).catch(() => {});
  const point = await belowMark(page), answerTexts = await answerPlace(page);
  must(isSamePlace(point, answerTexts), `地図の真ん中と、答えの場所が違う（地図 ${point.lat.toFixed(5)},${point.lon.toFixed(5)}`
    + ` ／ 答え ${answerTexts.lat},${answerTexts.lon}）`);
  return point;
};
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
  // ⚠ **`touch-action` に頼らず、⚠ 取り上げられたときの道だけを見る。**
  //   ⚠ 上の検査は、⚠ 付いてくるかどうかも見ているので、⚠ どちらが効いたかを分けられない。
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

    // ⚠ **ここから、⚠ 叩いた所へ動くこと。**⚠ 指は数 px ぶれるので、⚠ ぶれも入れる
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
  // ⚠ **`touch-action:none` にすると落ちる。**⚠ 画面を大きくする操作を奪わない。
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
  // ⚠ **見るのは「選択が無い」こと。**⚠ 青くなっていたのは、⚠ 地図の上の物が字として選ばれていたから。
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
    // ⚠ **右のボタンは、⚠ 場所を選ぶ操作ではない**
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
        // ⚠ **隣のタイルまで動かす**（⚠ 同じタイルの中だと、⚠ 取り終えたものですぐ答えが出る）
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

// ⚠ **選んだ場所が、⚠ タブの中で残る**（2026-12-29）。
//   ⚠ **前は、⚠ 一覧から戻る・読み直す・読み物から戻る、⚠ のどれでも豊洲（⚠ かリンクの場所）へ戻っていた。**
const remembered = "konjaku-place-v1";
const chooseOnMap = async (page) => {
  await waitAnswer(page);
  await page.mouse.move(280, 220); await page.mouse.down();
  await page.mouse.move(130, 170, { steps: 6 }); await page.mouse.up();
  return answerCatchesUp(page);
};
const reopen = async (page, operation) => {
  await operation();
  await waitFor(page, () => !!document.getElementById("deepLink") && !document.getElementById("share").hidden, "判定");
  return answerCatchesUp(page);
};
const sourceLabel = (page) => page.evaluate(() =>
  Object.keys(KonjakuAnswer.WHERE).find((k) => KonjakuAnswer.WHERE[k] === document.getElementById("kickText").textContent));

for (const [name, path] of [["場所なし", "/"], ["場所つきのリンク", `/?${KASUKABE}`]]) CASES.push({
  name: `選んだ場所が、⚠ 一覧・読み直し・読み物から戻っても残る（${name}で開いたとき）`,
  path, origin: NEXT_BASE, viewport: SP,
  async check(page) {
    const selected = await chooseOnMap(page);
    const remaining = async (caseName, operation) => {
      const now = await reopen(page, operation);
      must(isSamePlace(now, selected), `${caseName}、選んだ場所（${selected.lat.toFixed(5)},${selected.lon.toFixed(5)}）が`
        + ` ${now.lat.toFixed(5)},${now.lon.toFixed(5)} に変わった`);
      must(await sourceLabel(page) === "map", `${caseName}、出どころが ${await sourceLabel(page)} になった`);
    };
    await remaining("読み直したら", () => page.reload());
    await remaining("読み物から戻ったら", async () => {
      await page.evaluate(() => document.getElementById("deepLink").click());
      await page.waitForURL(/\/deep/); await page.waitForTimeout(800);
      await page.locator("#phoneBack").click();
      await page.waitForURL((u) => u.pathname === "/");
    });
    await remaining("一覧から地図へ進んだら", async () => {
      await page.locator("#star").click();
      await page.waitForURL(/\/saved/);
      await page.locator("#phoneBack").click();
      await page.waitForURL((u) => u.pathname === "/");
    });
    // ⚠ **場所つきのリンクを新しく開いたら、⚠ リンクの場所が勝つ**
    const link = await reopen(page, () => page.goto(`${NEXT_BASE}/?${URAYASU}`));
    must(isSamePlace(link, { lat: 35.6536, lon: 139.9021 }) && await sourceLabel(page) === "link",
      `場所つきのリンクを開いたのに、覚えていた場所が出た（${link.lat.toFixed(5)},${link.lon.toFixed(5)}）`);
    return "3 通りとも同じ場所・リンクを開くとリンクの場所";
  },
});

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

{
  const requests = [];
  CASES.push({
    // 地図を動かしただけでは、動かした先の場所は配信元に届かない（`public/privacy.html` も、届くときに挙げていない）。
    //   ⚠ **覚えるようにしても、⚠ 変わらないこと。**
    name: "選んだ場所を覚えても、⚠ 配信元への要求に座標が載らず、⚠ 計測の入口も変わらない",
    path: "/", origin: NEXT_BASE, viewport: SP,
    setup: (page) => { requests.length = 0; page.on("request", (r) => requests.push(r)); },
    async check(page) {
      const selected = await chooseOnMap(page);
      await reopen(page, () => page.reload());
      await reopen(page, async () => {
        await page.locator("#star").click(); await page.waitForURL(/\/saved/);
        await page.locator("#phoneBack").click(); await page.waitForURL((u) => u.pathname === "/");
      });
      must(await page.evaluate((k) => !!sessionStorage.getItem(k), remembered), "覚えていない（⚠ この検査が何も見ていない）");
      await page.waitForTimeout(500);
      const toSelf = requests.filter((r) => new URL(r.url()).origin === NEXT_BASE);
      must(toSelf.length > 20, `自分宛ての要求が ${toSelf.length} 本しか無い`);
      const lat = selected.lat.toFixed(3), lon = selected.lon.toFixed(3);
      for (const r of toSelf) {
        const all = decodeURIComponent(r.url()) + JSON.stringify(await r.allHeaders()) + (r.postData() ?? "");
        must(!all.includes(lat) && !all.includes(lon) && !/[?&]ll=/.test(all),
          `配信元への要求に座標が載っている: ${all.slice(0, 300)}`);
      }
      const entry = toSelf.filter((r) => new URL(r.url()).pathname === "/api/events")
        .map((r) => JSON.parse(r.postData())).filter((b) => b.event_type === "map_opened").map((b) => b.entry_point);
      must(entry.join() === "default,map,map,map", `計測の入口が違う: ${entry.join()}`);
      return `自分宛て ${toSelf.length} 本に座標なし・入口は ${entry.join(" → ")}`;
    },
  });
}

{
  const entry = [];
  // 出どころ・覚え・開き方の全部の組は test/unit/where.test.mjs が見る。画面は、字が切れやすい、いちばん狭い幅で通す
  CASES.push({
    // ⚠ **あとから開いたときに「いまいる場所」と言わない**（2026-12-30。Owner が字を決めた。`docs/adr/0125`）。
    //   ⚠ **選んだのは前なので、⚠ いまもそこに居るとは言えない。**
    // ⚠ **ブラウザが画面をそのまま返す「戻る」は、⚠ この検査のブラウザでは起きない**（⚠ 切ってある）。
    //   ⚠ **だから、⚠ その知らせ（`pageshow` の `persisted`）だけをこちらで送る。**
    name: `現在地で選んだ場所を、⚠ あとから開いたときは「いまいる場所」と言わない（幅 320）`,
    path: "/", origin: NEXT_BASE, viewport: { width: 320, height: 740 }, colorScheme: "dark",
    setup: async (page) => {
      entry.length = 0;
      page.on("request", (r) => { if (new URL(r.url()).pathname === "/api/events") {
        const b = JSON.parse(r.postData()); if (b.event_type === "map_opened") entry.push(b.entry_point); } });
      await page.addInitScript(() => Object.defineProperty(navigator, "geolocation", { configurable: true,
        value: { getCurrentPosition: (ok, ng) => (window.cannotFetch ? ng({ code: 1 })
          : ok({ coords: { latitude: 35.6536, longitude: 139.9021 } })) } }));
    },
    async check(page) {
      await waitAnswer(page);
      const table = await page.evaluate(() => ({ W: KonjakuAnswer.WHERE, S: KonjakuAnswer.WHERE_STILL }));
      // ⚠ **その場面の判定が届いて、⚠ 計測が飛ぶまで待つ。**⚠ **字だけを待たない。**
      //   ⚠ **字は判定より先に替わる。**⚠ 待たずに次へ進むと、⚠ 判定の前に画面を離れて 1 本減る
      //     （⚠ 並行で流したときに、⚠ たまに落ちた）。
      //   ⚠ **時間では待たない。**⚠ 本数がそろうのを待ち、⚠ 並びをそのつど突き合わせる
      //     （⚠ 多く飛んでも落ちる）。
      const shouldJump = [];
      const entryMatches = (caseName) => must(entry.join() === shouldJump.join(),
        `${caseName}: 計測の入口が違う: ${entry.join()}（${shouldJump.join()} のはず）`);
      const jumped = async (caseName, name) => {
        shouldJump.push(name);
        for (const lastPoints = Date.now() + 15000; entry.length < shouldJump.length && Date.now() < lastPoints;)
          await page.waitForTimeout(50);
        entryMatches(caseName);
      };
      await jumped("初めて開いた", "default");
      // ⚠ `name` は、⚠ その場面で飛ぶはずの計測の入口。⚠ 判定し直さない場面では渡さない
      const verify = async (caseName, key, name = null) => {
        await page.waitForFunction((text) => document.getElementById("kickText").textContent === text
          && !document.getElementById("share").hidden, table.W[key], { timeout: 15000 }).catch(() => {});
        await openPage(page);
        const r = await page.evaluate(() => ({
          text: document.getElementById("kickText").textContent,
          clipped: [...document.querySelectorAll(".kick span:not([aria-hidden])")].filter((e) => e.checkVisibility()
            && e.scrollWidth > e.clientWidth && getComputedStyle(e).display !== "inline").map((e) => e.textContent.trim()),
          target: ["share", "save"].map((i) => { const b = document.getElementById(i).getBoundingClientRect();
            return b.width >= 44 && b.height >= 44 && b.left >= 0 && b.right <= innerWidth; }),
          overflowing: document.documentElement.scrollWidth - innerWidth,
        }));
        must(r.text === table.W[key], `${caseName}: 「${table.W[key]}」のはずが「${r.text}」`);
        must(r.clipped.length === 0, `${caseName}: 字が切れている: ${r.clipped.join("・")}`);
        must(r.target.every(Boolean) && r.overflowing <= 0, `${caseName}: 共有・保存が潰れているか、はみ出している`);
        if (name) await jumped(caseName, name);
      };
      const failureNote = async (key) => {
        await page.evaluate(() => { window.cannotFetch = true; });
        await page.click("#here"); await page.waitForTimeout(200);
        const note = await page.locator("#kickNote").textContent();
        must(note === `現在地を取得できませんでした。${table.S[key]}`, `断りが違う: 「${note}」（「${table.S[key]}」のはず）`);
        must(await page.locator("#say").isVisible() && await page.locator("#say").textContent() === note, "狭い幅で、断りが見えていない");
        await page.evaluate(() => { window.cannotFetch = false; });
      };
      const toMap = () => page.waitForURL((u) => u.pathname === "/");
      const toList = async () => {
        await page.goto(`${NEXT_BASE}/saved`); await page.waitForTimeout(300);
      };

      await page.click("#here");
      await verify("その場で取った", "here", "here"); await failureNote("here");
      // ⚠ 画面がそのまま返ってきた「戻る」。⚠ 出ている断りも一緒に替わること
      //   ⚠ **2 回送る。**⚠ 2 回目に、⚠ 字の鍵のほうを覚えてしまうと、⚠ 次に読み直したとき既定へ戻る
      await page.evaluate(() => { for (let i = 0; i < 2; i++)
        dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })); });
      await verify("そのまま返ってきた", "hereEarlier");
      must((await page.locator("#kickNote").textContent()).endsWith(table.S.hereEarlier), "そのまま返ってきたのに、断りの字が前のまま");

      await page.reload(); await verify("読み直した", "hereEarlier", "here"); await failureNote("hereEarlier");
      await toList(); await page.goBack(); await toMap(); await verify("「戻る」", "hereEarlier", "here");
      await toList(); await page.locator(".phoneBack:visible, .brand__map:visible").click(); await toMap(); await verify("一覧から進んだ", "hereEarlier", "here");
      await page.evaluate(() => document.getElementById("deepLink").click());
      await page.waitForURL(/\/deep/); await page.waitForTimeout(800);
      await page.locator(".phoneBack:visible, .brand__map:visible").click(); await toMap(); await verify("読み物から戻った", "hereEarlier", "here");

      await page.click("#here"); await verify("取り直した", "here", "here"); await failureNote("here");
      await page.reload(); await verify("もう一度読み直した", "hereEarlier", "here");
      // 印の無い地面を選んで押す。説明が上がっていると、境目の輪があとから届いて、選んだ所に掛かりうる。下ろせば、輪は出ない
      await page.click("#tall"); await waitFor(page, () => document.getElementById("app").dataset.tall === "hint" && !document.querySelector(".edge-mark .near-dot")?.checkVisibility(), "輪の無い地図");
      const ground = await page.evaluate(() => { const marks = [...document.querySelectorAll(".me, .me-label, .near-dot, .near-mark")].filter((e) => e.checkVisibility()).map((e) => e.getBoundingClientRect());
        for (let y = 120; y < innerHeight; y += 20) for (let x = 40; x < innerWidth; x += 20)
          if (document.elementFromPoint(x, y)?.closest("#map") && marks.every((r) => x < r.left - 44 || x > r.right + 44 || y < r.top - 44 || y > r.bottom + 44)) return { x, y };
        return null; });
      must(ground, "地図に、印の無い地面が無い");
      await page.mouse.click(ground.x, ground.y); await verify("地図で選んだ", "map", "map");
      await page.reload(); await verify("地図で選んで読み直した", "map", "map");
      // ⚠ **字を替えても、⚠ 計測の入口は `here` のまま**
      //   ⚠ **そろったあとに、⚠ 余計な 1 本が来ないことを見る**（⚠ 届くのを待つ時間ではない）
      await page.waitForTimeout(1000);
      entryMatches("終わり");
      must(entry.join() === "default,here,here,here,here,here,here,here,map,map", `計測の入口が違う: ${entry.join()}`);
      return `「${table.W.here}」と「${table.W.hereEarlier}」が場面ごとに替わり、入口は here のまま`;
    },
  });
}

CASES.push({
  // ⚠ **タブの中に置くもの**（`docs/adr/0125`）:
  //   ⚠ **選んだ場所**（検索・現在地・リンクも）と、⚠ **そこで調べた結果**を、⚠ タブの中に置く。
  //   ⚠ **3 種類目を置いたら落ちる。**
  name: "タブの中に置くのは、⚠ 選んだ場所と調べた結果だけ（⚠ 検索・現在地・リンクでも同じ）",
  path: `/?${KASUKABE}`, origin: NEXT_BASE, viewport: SP,
  async check(page) {
    const inspect = async (caseName, entrySource, point) => {
      await waitFor(page, () => !document.getElementById("share").hidden, "判定");
      await answerCatchesUp(page);
      const placedItem = await page.evaluate(() => Object.fromEntries(Object.entries(sessionStorage)));
      const place = JSON.parse(placedItem[remembered] ?? "null");
      must(place?.from === entrySource && isSamePlace(place, point), `${caseName}の場所を覚えていない: ${placedItem[remembered]}`);
      const key = `${point.lat.toFixed(5)},${point.lon.toFixed(5)}`;
      must(Object.keys(placedItem).some((k) => /^konjaku:land:/.test(k) && k.endsWith(key)),
        `${caseName}で調べた結果を置いていない: ${Object.keys(placedItem).join(" ")}`);
      const others = Object.keys(placedItem).filter((k) => k !== remembered && !/^konjaku:land:/.test(k));
      must(others.length === 0, `決めた 2 種類のほかを置いている: ${others.join(" ")}`);
    };
    await inspect("リンク", "link", { lat: 35.9756, lon: 139.7523 });

    await page.evaluate(() => Object.defineProperty(navigator, "geolocation", { configurable: true,
      value: { getCurrentPosition: (ok) => ok({ coords: { latitude: 35.6536, longitude: 139.9021 } }) } }));
    await page.click("#here"); await page.waitForTimeout(500);
    await inspect("現在地", "here", { lat: 35.6536, lon: 139.9021 });

    await page.route("**/address-search/AddressSearch**", (route) => route.fulfill({
      status: 200, contentType: "application/json",
      body: JSON.stringify([{ geometry: { type: "Point", coordinates: [139.7016, 35.6580] },
        properties: { title: "東京都渋谷区渋谷", dataSource: "1", addressCode: "13113" } }]) }));
    await page.fill("#q", "渋谷"); await page.press("#q", "Enter");
    await page.click("#hits button"); await page.waitForTimeout(500);
    await inspect("検索", "search", { lat: 35.6580, lon: 139.7016 });

    await page.evaluate(() => document.getElementById("deepLink").click());
    await page.waitForURL(/\/deep/); await screenReady(page, "/deep");
    const depthCount = await page.evaluate(() => Object.keys(sessionStorage));
    must(depthCount.every((k) => k === "konjaku-place-v1" || /^konjaku:land:/.test(k)),
      `深掘りが、決めた 2 種類のほかを置いている: ${depthCount.join(" ")}`);
    return `リンク・現在地・検索とも覚えた／深掘りのあと ${depthCount.length} 件とも 2 種類のどちらか`;
  },
});

CASES.push({
  // ⚠ **計測が落ちても、⚠ 画面は止まらない**（`.claude/rules/javascript.md`）。
  //   ⚠ **計測のために利用者を待たせない。**⚠ **数えられなかっただけ。**
  name: "計測が落ちても、⚠ 画面は動く",
  path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport: SP,
  setup: (page) => page.route("**/api/events", (r) => r.abort()),
  async check(page) {
    await waitAnswer(page); await waitEras(page);
    const r = await page.evaluate(() => ({
      answer: document.getElementById("gloss").textContent.trim(),
      era: document.querySelectorAll(".era").length,
      saveShown: !document.getElementById("save").hidden,
    }));
    must(r.answer.length > 2, `計測が落ちたら、答えも出なくなった: ${r.answer}`);
    must(r.era > 0, "計測が落ちたら、年代が出なくなった");
    must(r.saveShown, "計測が落ちたら、保存が出なくなった");
    return `答え「${r.answer}」・年代 ${r.era}・保存も出る`;
  },
});

// ⚠ **同じタイルを 2 回引かない**（hidetzu/konjaku#494）。
//
// ⚠ **実測（2026-09-06・本番 `87a35cc`）**: ⚠ **点の判定と地図の面の塗りが、⚠ 別々のキャッシュで
//   ⚠ 同じタイルを引いていた。**⚠ **/ 豊洲 6 / 30 本・軽井沢 9 / 43 本が同じ URL だった。**
//   ⚠ **0〜356ms 差で 2 回。**⚠ **相手先は国土地理院。**⚠ **こちらの都合で 2 割よけいに叩いていた。**
//
// ⚠ **静的検査は「口が 1 つか」を見る。**⚠ **ここが見るのは「本当に減ったか」。**
//   ⚠ **口をまとめてもキャッシュを共有しなければ、⚠ 重複は残る**（⚠ 静的検査では見えない）。
CASES.push({
  name: "地形分類のタイルを、⚠ 同じ URL で 2 回引かない",
  path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport: SP,
  async check(page) {
    const book = [];
    page.on("request", (r) => {
      if (/experimental_landformclassification/.test(r.url())) book.push(r.url());
    });
    await waitAnswer(page); await waitEras(page);
    // ⚠ **塗りが落ち着くのを待つ**（⚠ 器ではなく、⚠ 本数が増えなくなること）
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

// ⚠ **検索の候補を押したら、⚠ 窓の字も、⚠ 選んだ場所になること**（2026-09-06。Owner が見つけた）。
//
// ⚠ **実測（2026-09-06・本番 `4a2188c`）**: ⚠ **「静岡市」と打って「静岡市役所」を選んでも、
//   ⚠ 窓は「静岡市」のままだった。**⚠ **地図だけが市役所へ動いていた。**
// ⚠ **何が困るか**: ⚠ **もう一度 Enter を押すと、⚠ 窓の字は打った字なので、
//   ⚠ 選んだはずの場所ではなく、⚠ 8 件の一覧へ戻る。**
//
// ⚠ **住所検索の答えは、⚠ こちらで作る**（⚠ 外の相手がいま何を返すかを主張しない。`CLAUDE.md` §9）。
//   ⚠ **通るのは製品の道**（⚠ 送信 → 並べ替え → 候補を押す）。⚠ **中の変数は触らない。**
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
    // ⚠ **打った字と違う候補を選ぶ**（⚠ 同じ字だと、⚠ 直っていなくても通る）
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

// ⚠ **どの名乗りも、⚠ 器に入ること。**⚠ **いちばん狭い幅で見る。**
//
// ⚠ **実際に踏んだ（2026-09-02）**: ⚠ **既定の名乗りを 16 字にしたら、
//   ⚠ 375 / 344 / 320 の 3 幅とも切れた**（⚠ 「まずは東京・豊洲を表示して…」）。
//   ⚠ **名乗りは送る・保存と同じ行に置くので、⚠ 器は 375px で 177px・320px で 131px しかない。**
// ⚠ **6 通りを 1 つずつ入れて測る。**⚠ **画面の操作では 6 通りを 1 枚で出せない。**
//   ⚠ **見ているのは「その字が器に入るか」なので、⚠ 入れて測ってよい。**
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
      // ⚠ **名乗りだけでなく、⚠ 押すものが潰れていないかも見る。**
      //   ⚠ **実際に踏んだ（2026-09-02）**: ⚠ **名乗りが 1px あふれたとき、
      //     ⚠ 「送る」まで一緒に「送…」になった。**⚠ **名乗りだけ見ていると気づけない。**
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
        // ⚠ **帯は、⚠ 出典・板・検索欄の 3 つと重ならないこと。**
        //   ⚠ **実際に踏んだ（2026-09-02）**: ⚠ **上端から固定値で置いたら、
        //     ⚠ 320x640 で出典と 35px 重なった**（⚠ 板の高さは土地と幅で変わる）。
        //   ⚠ **板とだけ突き合わせていて、⚠ 出典を見ていなかった。**
        withSheet: overlapsElement(credit, sheet), withSearchField: overlapsElement(credit, field), withBand: overlapsElement(credit, R(".tabs")),
        horizontalOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
      };
    });
    must(!r.failed, "KonjakuAnswer を読めていない（⚠ この検査が何も見ていない）");
    must(r.name.length === 7, `名乗りが 7 通りない（${r.name.length}）`);
    for (const n of r.name) {
      // ⚠ **許容を置かない。**⚠ **器は中身に合わせて縮むので、⚠ 余りは測れない。**
      //   ⚠ **見るのは「切れているか」そのもの。**
      //   ⚠ **前は +1px を許していて、⚠ 120/119 を通した**（⚠ 実際は切れていた）。
      must(n.content <= n.sandbox,
        `名乗りが器に収まっていない: 「${n.text}」（${n.content}px 要るが、器は ${n.sandbox}px）`);
      for (const b of n.click)
        must(!b.clipped, `名乗り「${n.text}」のとき、押すもの「${b.text}」が潰れている`);
    }
    // ⚠ **重ならない**（⚠ 固定値で避けない。⚠ 同じ積み上げに入れる。`CLAUDE.md` §9）
    must(!r.withSheet, "出典（国土地理院）が、答えの板と重なっている（⚠ 出典は隠さない）");
    must(!r.withSearchField && !r.withBand, "出典（国土地理院）が、検索欄か下の帯と重なっている");
    must(!r.horizontalOverflow, "いちばん狭い幅で、画面が横にあふれている");
    return `名乗り ${r.name.map((n) => `${n.content}/${n.sandbox}`).join(" ")}`;
  },
});

// ⚠ **共有リンクで開いた人は、⚠ 別の名乗りになること。**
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

// ⚠ **/about の冒頭に置いた、⚠ 今昔の実画面 2 枚**（2026-09-02。Owner 判断。`docs/adr/0084`）。
//
// ⚠ **静的検査は、⚠ 字と、⚠ ファイルが在ることしか見ない。**
//   ⚠ **本当に絵が出たか（`naturalWidth`）と、⚠ 外へ出ていないかは、⚠ ここでしか出ない。**
// ⚠ **読み物から、⚠ 読者の接続元を配信元へ出さないと決めた。**⚠ **だから 0 本を主張する。**
for (const [name, viewport] of [["PC", DESKTOP_WIDTH], ["スマホ", SP], ["いちばん狭い幅", { width: 320, height: 640 }]]) {
  CASES.push({
    name: `${name}の /about は、実画面 2 枚を出し、外へ 1 本も出さない`,
    path: "/about", origin: NEXT_BASE, viewport,
    async check(page, reqs) {
      await waitFor(page,
        () => [...document.querySelectorAll(".entry__img")].every((i) => i.complete),
        "冒頭の 2 枚");
      const r = await page.evaluate(() => {
        const imageList = [...document.querySelectorAll(".entry__img")];
        const note = document.querySelector(".about__figSrc");
        const section = [...document.querySelectorAll(".about__h2")]
          .find((e) => e.textContent.includes("言えないこと"));
        return {
          tileCount: imageList.length,
          // ⚠ **`complete` だけでは足りない**（⚠ 404 でも true になる）。⚠ **中身の幅を見る。**
          loaded: imageList.map((i) => i.naturalWidth),
          dimensions: imageList.map((i) => {
            const q = i.getBoundingClientRect();
            return { w: Math.round(q.width), h: Math.round(q.height) };
          }),
          // ⚠ **2 枚は横に並ぶ**（⚠ 縦に積むと「昔 → いま」に読めない）
          sideBySide: imageList.length === 2
            && Math.abs(imageList[0].getBoundingClientRect().top - imageList[1].getBoundingClientRect().top) < 2,
          noteVisible: !!note && note.checkVisibility(),
          note: (() => { const q = note.getBoundingClientRect(), path = document.querySelector(".entry__cta").getBoundingClientRect();
            return { linkTarget: q.top < path.top, text: parseFloat(getComputedStyle(note).fontSize), body: parseFloat(getComputedStyle(document.querySelector(".about__sec .about__p")).fontSize) }; })(),
          screen: innerHeight,
          onPath: (() => { const a = document.querySelector(".entry__cta");
            return a ? Math.round(a.getBoundingClientRect().top + scrollY) : null; })(),
          hasUnsayable: !!section,
          heightMode: document.documentElement.scrollHeight,
          horizontalOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
        };
      });
      must(r.tileCount === 2, `冒頭の絵が 2 枚ではない（${r.tileCount} 枚）`);
      for (const [i, w] of r.loaded.entries())
        must(w > 0, `冒頭の ${i + 1} 枚目が読めていない（naturalWidth=${w}）`);
      // ⚠ **2026-09-02 に、⚠ 幅で並べ方を変えた**（`docs/adr/0087`）。
      //   ⚠ **狭い幅は縦**（⚠ 「昔 → ↓ おなじ場所 → いま」を上から下へ読ませる）。
      //   ⚠ **広い幅は横**（⚠ 縦に積むと 1 枚 382px になり、⚠ 道が最初の画面から出た）。
      const isWide = viewport.width >= 700;
      must(r.sideBySide === isWide,
        isWide ? "広い幅なのに、⚠ 冒頭の 2 枚が縦に積まれている"
             : "狭い幅なのに、⚠ 冒頭の 2 枚が横に並んでいる");
      // ⚠ **地図へ行く道が、⚠ 最初の画面に入っていること**（⚠ これが入口の目的）
      must(r.onPath !== null, "/about の入口に、⚠ 地図へ行く道が無い");
      must(r.onPath < r.screen,
        `地図へ行く道が最初の画面から出ている（上端 y${r.onPath} ／ 画面 ${r.screen}px）`);
      must(r.noteVisible, "出典と加工の断りが見えていない");
      must(r.note.linkTarget === isWide && r.note.text < r.note.body, `断りの場所か字の大きさが違う（広い幅は絵のすぐ下、狭い幅は道の下。字は本文より小さい）: ${JSON.stringify(r.note)}`);
      must(r.hasUnsayable, "「言えないこと」の節が消えている");
      must(!r.horizontalOverflow, "/about が横にあふれている");
      // ⚠ **読み物のまま。**⚠ **外へ 1 本も出さない**（⚠ これが作り置きにした理由）。
      const outside = reqs.filter((u) => !u.startsWith(NEXT_BASE));
      must(outside.length === 0,
        `/about が外へ ${outside.length} 本出している: ${outside.slice(0, 2).join(" ／ ")}`);
      return `${r.dimensions.map((q) => `${q.w}x${q.h}`).join(" ")} ／ 道 y${r.onPath}（画面 ${r.screen}）`
           + ` ／ 高さ ${r.heightMode}px ／ 外 0 本`;
    },
  });
}

// 明るさは、メニューの中の選択欄で選ぶ（2026-12-30。Owner 判断）。いまの値が、押す前から見えている。
//   端末の設定は「暗い」に固定して回す。勝てないなら、選ばせる意味が無い。
for (const [name, viewport] of [["PC", DESKTOP_WIDTH], ["スマホ", SP], ["いちばん狭い幅", { width: 320, height: 640 }]]) CASES.push({
  name: `${name}で、明るさを 3 つから選べて、別の画面でも、次に開いても残る`,
  path: "/about", origin: NEXT_BASE, viewport, colorScheme: "dark",
  async check(page) {
    const inspect = () => page.evaluate(() => ({
      value: document.getElementById("themeSelect").value, fixed: document.documentElement.getAttribute("data-theme"),
      ground: getComputedStyle(document.querySelector(".brand")).backgroundColor }));
    await page.locator(".menu__btn").click();
    const field = page.getByRole("combobox", { name: "明るさ" });
    must((await field.locator("option").allTextContents()).join(" ") === "端末に合わせる 明るい 暗い", "選べるものが違う");
    const b = await field.boundingBox();
    must(b.height >= 44 && b.x >= 0 && b.x + b.width <= viewport.width, `欄が小さいか、はみ出している: ${JSON.stringify(b)}`);
    const beginning = await inspect(), color = {};
    must(beginning.value === "auto" && beginning.fixed === null, `はじめが「端末に合わせる」でない: ${JSON.stringify(beginning)}`);
    for (const v of ["light", "dark", "auto", "light"]) {
      await field.selectOption(v); const r = await inspect(); color[v] = r.ground;
      must(r.fixed === (v === "auto" ? null : v), `「${v}」を選んだのに ${r.fixed}`);
    }
    must(color.light !== color.dark && color.auto === color.dark, `端末は暗いのに、色が合わない: ${JSON.stringify(color)}`);
    for (const linkTarget of ["/terms", "/about"]) {
      await page.goto(`${NEXT_BASE}${linkTarget}`); const r = await inspect();
      must(r.value === "light" && r.fixed === "light" && r.ground === color.light, `${linkTarget} で、選んだ明るさが残っていない: ${JSON.stringify(r)}`);
    }
    return `欄 ${Math.round(b.width)}x${Math.round(b.height)}・開き直しても明るい`;
  },
});

// ⚠ **土地の境目**（2026-09-05。`docs/adr/0092`）。
//
// ⚠ **相手（地理院）がいま何を返すかは主張しない**（`CLAUDE.md` §9）。
//   ⚠ **面はこちらで作る。**⚠ **見るのは「その面から、⚠ 何をどう書くか」。**
//
// ⚠ **実測（2026-09-04・24 地点）**: ⚠ **出せる 17 地点（71%）／ 足元が無い 7 地点（29%）。**
//   ⚠ **距離は 9〜283m・中央値 100m。**⚠ **「歩いて向かう場所」ではない。**
{
  // ⚠ **z16 のタイルを、⚠ 3×3 ぶん同じ中身で返す。**⚠ **面は経緯度でそのまま持つ。**
  //   ⚠ **西半分が「氾濫平野」、⚠ 東半分が「台地」。**⚠ **境目は経度 lon0。**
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

  // ⚠ **`landform.json` の実物から借りる**（⚠ 区分名をここに書き写さない）。
  const table = JSON.parse(readFileSync(join(ROOT, "public/data/landform.json"), "utf8"));
  // ⚠ **無い名前を渡したら、⚠ その場で落とす。**⚠ **黙って undefined を面へ入れない**
  //   （⚠ 実際に踏んだ: ⚠ 「氾濫平野」は無く、⚠ 実物は「氾濫平野・海岸平野」だった。
  //    ⚠ code が undefined になり、⚠ 面が 1 つも立たず、⚠ 30 秒待って落ちた）。
  const codeText = (name) => {
    const c = Object.entries(table.codes).find(([, v]) => v === name)?.[0];
    if (!c) throw new Error(`landform.json に「${name}」という区分が無い（⚠ 名前を書き写さない）`);
    return c;
  };
  const westName = "氾濫平野・海岸平野", eastName = "台地･段丘";

  // ⚠ **どの土地で成立したかを数える**（2026-09-30。hidetzu/konjaku#481）。
  //   ⚠ **静的検査は「受け側が何を弾くか」を見るだけ。**⚠ **画面が送っていなければ、⚠ 弾きようがない。**
  //   ⚠ **`page` が混ざっていないことも、⚠ ここで見る**（⚠ 混ざると画面を開いた数に数え込まれる）。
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
        // ⚠ **画面を開いた数に混ざらないこと**（`docs/adr/0104` で踏んだ形）。
        must(!("page" in (b.metadata ?? {})), `page が混ざっている: ${JSON.stringify(b.metadata)}`);
        // ⚠ **場所そのものは、⚠ 1 つも出ていないこと。**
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
        // ⚠ **調べる点より 0.001 度（約 90m）東に境目を置く**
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
        // ⚠ **字は製品から借りる**（⚠ ここに書き写さない）
        const W = await page.evaluate((east) => ({ note: KonjakuAnswer.BORDER.note, name: KonjakuAnswer.BORDER.name(east) }), eastName);
        // ⚠ **ガードレール**（2026-09-05。Owner 判断）: 1 地点だけ・押せない
        must(r.count === 1, `境目が ${r.count} 個ある（⚠ 1 地点だけ）`);
        must(r.creditLinks === 1, `出典のリンクが ${r.creditLinks} 個ある（1 個のはず）`);
        must(r.otherControls === 0, `出典のほかに、押せるものが ${r.otherControls} 個ある（ここは行き先ではない）`);
        must(r.name === W.name, `どことの境目かが違う: 「${r.name}」`);
        // ⚠ **距離と方角は出す。**⚠ **所要時間は出さない**（⚠ 実測していない）
        must(/^東へ \d+m$/.test(r.distance), `距離と方角の形が違う: 「${r.distance}」`);
        must(r.note === W.note, `断りが違う: 「${r.note}」`);
        must(/国土地理院「地形分類/.test(r.credit), `出典を名乗っていない: 「${r.credit}」`);
        must(r.mapNumbers && r.mapNumbers === r.listNumbers, `地図と一覧の番号が違う: ${r.mapNumbers} ／ ${r.listNumbers}`);
        must(!r.horizontalOverflow, "画面が横にあふれている");
        return `${r.name}・${r.distance}・番号 ${r.mapNumbers}`;
      },
    });
  }

  // ⚠ **出せないときは、⚠ 節ごと出さない**（2026-09-05。Owner 判断）。
  //   ⚠ **出せない理由を書くと、⚠ できないことから書き始めることになる**（掟 §4-1）。
  //
  // ⚠ **404 / 500 では測れない**（2026-09-05 に踏んだ）。
  //   ⚠ **地形分類そのものが読めないので、⚠ `/deep` は判定の前で止まる。**
  //   ⚠ **`drawBorder` に届かない。**⚠ **わざと「境目はありません」と書かせても素通りした。**
  //   ⚠ **だから、⚠ 判定は出るが境目だけ出せない形で突く。**
  {
    const table2 = JSON.parse(readFileSync(join(ROOT, "public/data/landform.json"), "utf8"));
    const singleColor = (name) => Object.entries(table2.codes).find(([, v]) => v === name)?.[0];

    // ⚠ **出せなかったときも数える**（2026-09-30。hidetzu/konjaku#481）。
    //   ⚠ **ここが分母。**⚠ **出せたときだけ数えると、⚠ 「何回中の何回か」が言えない。**
    //   ⚠ **節は出ないが、⚠ 判定は飛ぶ。**⚠ **画面に出ないものを数えている、という形。**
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
        // ⚠ **どのタイルも、⚠ 同じ区分 1 つで埋める。**⚠ **足元は読めるが、⚠ 境目は無い。**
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
        // ⚠ **判定が出ていること。**⚠ **ここが出ないなら、⚠ この検査は境目を見ていない。**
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
        // ⚠ **「無い」と言わない**（掟の一行目）。⚠ **見えている範囲の外は読んでいない。**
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

// ⚠ **この一帯の地盤と揺れ**（2026-09-02。`docs/adr/0088`）。
//
// ⚠ **相手（J-SHIS）がいま何を返すかは主張しない**（`CLAUDE.md` §9）。
//   ⚠ **応答はこちらで作る。**⚠ **見るのは「その値を、⚠ どう書くか」。**
// ⚠ **20 地点で見つけた危険（hidetzu/konjaku#442）に、⚠ 1 つずつ当てる。**
for (const [name, viewport] of [["PC", DESKTOP_WIDTH], ["スマホ", SP], ["いちばん狭い幅", { width: 320, height: 640 }]]) {
  CASES.push({
    name: `${name}の地盤と揺れは、⚠ 0% と書かず、⚠ 断りを添える`,
    path: `/deep?${TOYOSU}`, origin: NEXT_BASE, viewport,
    async setup(page) {
      // ⚠ **軽井沢の実測値**（2026-09-02）。⚠ **震度6強以上 0.000261 が要点。**
      //   ⚠ **丸めると 0.0% になる。**⚠ **「起きない」と読まれる値。**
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
          // ⚠ **座標で比べない。**⚠ **隠れている節は top が 0 になり、⚠ 逆に見える**
          //   （⚠ 2026-09-02 に実際に踏んだ）。⚠ **DOM の並びで見る。**
          aboveLine: mon
            ? !!(s.compareDocumentPosition(mon) & Node.DOCUMENT_POSITION_FOLLOWING) : null,
          horizontalOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
          allText: s.textContent.replace(/\s+/g, ""),
        };
      });
      must(r.heading === "地盤と揺れ", `見出しが違う: ${r.heading}`);
      // ⚠ **4 段とも出す**（⚠ 1 つだけ出すと切り取り）
      must(r.level.length === 4, `揺れの段が 4 つではない（${r.level.length}）`);
      must(r.level.map((x) => x.k).join(" ") === "震度5弱以上 震度5強以上 震度6弱以上 震度6強以上",
        `段の字が違う: ${r.level.map((x) => x.k).join(" ")}`);
      // ⚠ **0.000261 を「0%」と書かない**（⚠ これがこの検査の要点）
      const sixUpper = r.level[3];
      must(sixUpper.v === "ごくわずか", `0.000261 が「ごくわずか」になっていない: ${sixUpper.v}`);
      // ⚠ **単独の 0% だけを見る。**⚠ **「20%」「70%」の中の「0%」を拾わない**
      //   （⚠ 2026-09-02 に、⚠ 本番の豊洲 20% で自分の判定が誤爆した。
      //    ⚠ 実描画は軽井沢の値に固定していたので、⚠ ここでは出ていなかった）。
      must(!/(^|[^\d.])0(\.0+)?%/.test(r.allText),
        `⚠ 画面に 0% と書いている: ${(/(^|[^\d.])0(\.0+)?%/.exec(r.allText) ?? [])[0]}`);
      // ⚠ **「無い」とも書かない**
      for (const bannedText of ["起きません", "ありません", "揺れません"])
        must(!sixUpper.v.includes(bannedText), `震度6強に「${bannedText}」と書いている`);
      // ⚠ **「安全」「危険」を 1 度も使わない**
      for (const bannedText of ["安全", "危険"])
        must(!r.allText.includes(bannedText), `画面に「${bannedText}」がある`);
      // ⚠ **断りが見えていること**（⚠ 低い値を「安全」と読ませないため）
      must(r.noteVisible, "低い値についての断りが見えていない");
      must(/揺れない/.test(r.note) && /意味ではありません/.test(r.note),
        `断りが決めた字ではない: ${r.note}`);
      // ⚠ **範囲を字の中に持つ**（⚠ 240m で区分名が変わる）
      must(/250m/.test(r.range), `範囲の字に 250m が無い: ${r.range}`);
      // ⚠ **出典と版**
      must(/J-SHIS/.test(r.credit) && /2024/.test(r.credit), `出典に版が無い: ${r.credit}`);
      // ⚠ **この地点そのものの話。**⚠ **まわりの記録より上。**
      must(r.aboveLine !== false, "地盤と揺れが、⚠ まわりの記録より下にある");
      // ⚠ **押すものではないが、⚠ 行が潰れていないこと**
      for (const x of r.level) must(x.h >= 24, `「${x.k}」の行が低い（${x.h}px）`);
      must(!r.horizontalOverflow, "地盤と揺れを置いたら、画面が横にあふれた");
      return `${r.value.join(" | ")} ／ ${r.level.map((x) => `${x.k}${x.v}`).join(" ")}`;
    },
  });
}

// ⚠ **取れなかったときと、⚠ 無いとき。**⚠ **「無い」と言わない**（`docs/adr/0056` と同じ 3 状態）。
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
      // ⚠ **`**/j-shis…/**` は当たらない**（⚠ ホストは `www.j-shis…` で、⚠ 手前は `.` であって `/` ではない）。
      //   ⚠ **2026-09-02 に実際に踏んだ。**⚠ **述語で書く**（`CLAUDE.md` §9 と同じ轍）。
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
        // ⚠ **どちらも無いなら、⚠ 節ごと出さない**（⚠ 海の上がこれ）。
        must(r.notShown, "この資料の外なのに、⚠ 節を出している");
        return "節を出さない（⚠ この資料の対象範囲の外）";
      }
      must(!r.notShown, "読めなかったのに、⚠ 節ごと消えている（⚠ 黙ると「無い」と見分けられない）");
      must(r.level === 0, `読めなかったのに、⚠ 段が ${r.level} 個出ている`);
      must(r.value.length >= 2 && r.value.every((v) => v.weak),
        `読めなかった字が、⚠ 弱い見た目になっていない: ${r.value.map((v) => v.text).join(" ")}`);
      for (const v of r.value) must(v.text.includes(expected), `字が違う: ${v.text}`);
      // ⚠ **「無い」と言わない**
      for (const bannedText of ["ありません", "無い", "存在しません"])
        must(!r.allText.includes(bannedText) || r.allText.includes("意味ではありません"),
          `読めなかったのに「${bannedText}」と書いている`);
      return r.value.map((v) => v.text).join(" ／ ");
    },
  });
}

// ⚠ **散歩中は、⚠ 答えと保存だけあれば足りる**（2026-09-03。Owner 判断。`docs/adr/0091`）。
//
// ⚠ **実測（2026-09-03・375×667・春日部）**: ⚠ **板が画面の 57%、⚠ 見える地図は 130px。**
//   ⚠ **「どこの話か」を地図から読み取るには狭すぎた。**
// ⚠ **写真・根拠・凡例を畳んだ。**⚠ **答え・出典・2 行目・名乗り・保存は畳まない。**
// ⚠ **広い幅は畳まない**（⚠ 圧迫していない）。⚠ **覚えない**（⚠ 場所が変わったら閉じる）。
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
      // ⚠ **器ではなく、⚠ 結果を待つ**（`CLAUDE.md` §9）。
      //   ⚠ **1200ms の固定待ちにしていて、⚠ 手元で通り CI で落ちた**（2026-09-03）。
      //   ⚠ **PC は画面が広く、⚠ 読む枚数が多い。**⚠ **遅い側で間に合わなかった。**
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
          // ⚠ **見える地図 ＝ 検索欄の下から板の上まで**（⚠ ここが 130px しかなかった）
          map: (sheet?.top ?? innerHeight) - (field?.bottom ?? 0),
          isOpen: innerWidth < 700
            ? document.getElementById("app").dataset.tall === "more" : !!f?.checkVisibility(),
          pressButton: !!document.getElementById("tall")?.checkVisibility(),
          era: show("eras"), legend: show("legend"), why: show("why"),
          // ⚠ **これは畳まない**（⚠ 散歩中に要るぶん）
          answer: (document.getElementById("gloss")?.textContent ?? "").trim(),
          credit: show("glossSrc"), secondLine: show("sub"),
          save: show("save"), sourceLabel: show("kickText"),
          horizontalOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
        };
      });
      const r = await inspect();
      // ⚠ **どの幅でも、⚠ 答えと保存と名乗りと出典は初期表示にある**
      must(r.answer.length > 2, `答えが出ていない: 「${r.answer}」`);
      must(r.save, "保存が初期表示から消えている");
      // 狭い幅の答えの段は、答えの字と、その限界と、保存だけ。出典の名・2 行目・名乗りは、説明を上げた先に在る（下で見る）
      must(fold ? !r.credit && !r.secondLine && !r.sourceLabel : r.credit && r.secondLine && r.sourceLabel, `初めに出る物が違う: ${JSON.stringify(r)}`);
      must(!r.horizontalOverflow, "板を畳んだら、画面が横にあふれた");

      if (!fold) {
        // ⚠ **広い幅は畳まない。**⚠ **押す口も出さない**（⚠ 押しても何も起きない導線を置かない）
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

      // ⚠ **狭い幅は畳む**
      must(!r.isOpen, "狭い幅なのに、⚠ 板が開いている");
      must(r.pressButton, "畳んだのに、⚠ 開く口が無い");
      // ⚠ **凡例は、⚠ 2026-09-06 に畳む側から外した**（Owner 判断。hidetzu/konjaku#494）。
      //   ⚠ **地図を色で塗るのに、⚠ 色の意味が初期画面に無かった。**
      //   ⚠ **利用者役 3 名（実在の利用者ではない）の 3/3 が、⚠ 緑を「森・公園・緑地」と読んだ。**
      //   ⚠ **だから、⚠ ここでは「出ていること」を求める**（⚠ 前は「出ていないこと」を求めていた）。
      must(!r.era && !r.why,
        `畳んだのに中身が出ている（年代 ${r.era} なぜ ${r.why}）`);
      // 塗っていないあいだは、凡例を出さない。塗ったら必ず出す（下で「成り立ち」を押して見る）
      must(!r.legend, "地図に色が無いのに、凡例が出ている");
      // ⚠ **畳んだ意味があること。**⚠ **板が画面の半分を超えない。**
      must(r.fraction <= 45, `畳んでも板が画面の ${r.fraction}% を占めている`);
      const closedState = r.sheet;

      // ⚠ **押すと開く**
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

// ⚠ **調べている点の印が、⚠ 答えの板に隠れないこと**（2026-09-05。hidetzu/konjaku#456）。
//
// ⚠ **once 隠れていた**（⚠ 2026-09-01・360×640 で -47px）。
//   ⚠ **`docs/adr/0091` で板を畳んで、⚠ +27px まで戻った。**⚠ **測って Close した。**
// ⚠ **だが余裕は縮んでいる。**⚠ **実測（2026-09-05・本番）**:
//     ⚠ **板 240〜270px ／ 地図の半分 320px。**⚠ **差は 50〜80px。**
//   ⚠ **`layoutAim()` は「地図の半分」を上限にしている。**
//   ⚠ **板がそれを超えると、⚠ 印は縦中央で止まり、⚠ そこから先は隠れる。**
// ⚠ **板をあと 50px 伸ばしたら止まる形にする**（⚠ 規則だけでは約束にしかならない）。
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
      // ⚠ **板が落ち着くのを待つ**（⚠ 年代・凡例・境目が後から来て高さが変わる）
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
      // ⚠ **印も字も、⚠ 板より上に居ること**
      must(r.mark.bottom <= r.sheetTop, `印が板に隠れている（印の下端 ${r.mark.bottom} ／ 板の上端 ${r.sheetTop}）`);
      must(r.text.top <= r.sheetTop, `現在地の字が板に隠れている（字の上端 ${r.text.top} ／ 板の上端 ${r.sheetTop}）`);
      // ⚠ **板が「地図の半分」を超えたら、⚠ 印は追いてこられない**（`layoutAim` の上限）。
      //   ⚠ **超える前に止める。**⚠ **超えてからでは、⚠ 隠れた状態で気づくことになる。**
      must(r.sheetHeight < r.halfOfMap,
        `板が地図の半分を超えている（板 ${r.sheetHeight}px ／ 半分 ${r.halfOfMap}px）`
        + "。⚠ これを超えると、⚠ 印は縦中央で止まり、⚠ 板に隠れる");
      return `印 ${r.sheetTop - r.mark.bottom}px ／ 字 ${r.sheetTop - r.text.top}px ／ 板 ${r.sheetHeight}px（半分 ${r.halfOfMap}px）`;
    },
  });
}

// ⚠ **散歩中の画面（`/`）にも、⚠ 1 行だけ出す**（2026-09-05。Owner 判断）。
//
// ⚠ **`/deep` は詳しい提示、⚠ `/` は気づきだけ。**⚠ **見出しは足さない。**
// ⚠ **実測（2026-09-05）**: ⚠ **板 +25px ／ 見える地図 -25px。**
//   ⚠ **出せない土地では ±0px**（⚠ 行ごと出さない）。
//   ⚠ **面はこちらで作る**（⚠ 相手がいま何を返すかは主張しない。`CLAUDE.md` §9）。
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
            // ⚠ **押せる導線を持たない**（⚠ ここは「行き先」ではない）
            pressable: e.querySelectorAll("a, button, input").length,
            // ⚠ **見出しを足さない**（⚠ 板は畳んだばかり。⚠ 段を増やさない）
            heading: e.querySelectorAll("h1, h2, h3, h4, h5, h6").length,
            // ⚠ **切って「…」にしない**（⚠ 区分名が消えると、何に変わるか分からない）
            clipped: t.scrollWidth > t.clientWidth + 1,
            horizontalOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
            // ⚠ **1 行が指している場所を、⚠ 地図の上でも示す**（2026-10-10）。
            //   ⚠ **同じ 1 回の判定から出る 2 つの表示なので、⚠ 同じケースで一緒に見る**
            //     （⚠ 別のケースにすると、⚠ 片方だけ出る形が通る）。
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
        // ⚠ **1 行だけで意味が通ること**（⚠ 見出しが無い）
        must(r.text.includes(east3), `変わった先を言っていない: 「${r.text}」`);
        // ⚠ **「土地が … に変わります」はやめた**（2026-09-05。Owner 指示）。
        //   ⚠ **向こうが「水部」のことがある。**⚠ **水部は土地ではない。**
        must(/境目/.test(r.text), `何の話かを言っていない: 「${r.text}」`);
        for (const isNarrow of ["土地が", "地面が"])
          must(!r.text.includes(isNarrow), `「${isNarrow}」と言っている（⚠ 向こうが水部のことがある）: 「${r.text}」`);
        must(/[東西南北]/.test(r.text), `方角が無い: 「${r.text}」`);
        must(/\d/.test(r.text), `距離が無い: 「${r.text}」`);
        // ⚠ **所要時間は出さない**（⚠ 実測していない）
        for (const bannedText of [/徒歩/, /\d+\s*分/]) must(!bannedText.test(r.text), `所要時間を出している: 「${r.text}」`);
        must(r.pressable === 0, `押せるものが ${r.pressable} 個ある（⚠ ここは行き先ではない）`);
        must(r.heading === 0, `見出しが ${r.heading} 個ある（⚠ 足さないと決めてある）`);
        must(!r.clipped, `1 行が切れている: 「${r.text}」`);
        // ⚠ **いちばん長い区分名でも切れないこと。**⚠ **短い標本だけだと素通りする**
        //   （⚠ 実際に素通りした。⚠ `landform.json` から、⚠ いちばん長い名前を借りる）。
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
        // ⚠ **印が、⚠ 境目の上に在ること**（⚠ 字と絵を突き合わせる）。
        //   ⚠ **作り物の境目は経度 +0.001 の経線。**⚠ **z16 では 0.001 × 2^16 × 256 / 360 = 46.6px 東。**
        //   ⚠ **経線への最短点なので、⚠ 南北はずれない。**
        must(r.mark, "1 行は出ているのに、⚠ 地図に印が出ていない");
        must(r.mark.count === 1, `印が ${r.mark.count} 個ある（⚠ 1 地点だけと決めてある）`);
        must(Math.abs(r.mark.x - 46.6) <= 2,
          `印が境目の上に無い（東へ ${r.mark.x.toFixed(1)}px ／ 期待 46.6px）`);
        must(Math.abs(r.mark.y) <= 2, `印が南北にずれている（${r.mark.y.toFixed(1)}px ／ 期待 0px）`);
        // ⚠ **押せない・読み上げない・字を持たない**（⚠ 字は 1 行が全部言っている）
        must(!r.mark.pressable, "印が押せるものになっている（⚠ ここは行き先ではない）");
        must(r.mark.announcement === "true", `印に aria-hidden が無い（${r.mark.announcement}）`);
        must(r.mark.text === "", `印が字を持っている（「${r.mark.text}」。⚠ 1 行と 2 か所で言うことになる）`);
        return `「${r.text}」／ 行 ${r.rows}px ／ 板 ${r.sheet}px ／ 地図 ${r.map}px`
          + ` ／ 長い名（${long.name}）でも 切れ 0・${long.rows}px`
          + ` ／ 印は東へ ${r.mark.x.toFixed(1)}px（期待 46.6）`;
      },
    });
  }

  // ⚠ **出せない土地では、⚠ 行ごと出さない**（⚠ 板を伸ばさない）。
  //   ⚠ **判定は出るが境目だけ出せない形で突く**（⚠ 404 では判定の前で止まる）。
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
        // ⚠ **1 行が出ないときは、⚠ 印も出さない**（⚠ 「無い境目」に印を置かない）
        mark: [...document.querySelectorAll(".edge-mark .near-dot")].filter((m) => !m.hidden).length,
        isShown: !document.getElementById("edge")?.hidden,
        landClass: (document.getElementById("gloss")?.textContent ?? "").trim(),
        sheet: Math.round(document.getElementById("card").getBoundingClientRect().height),
        allText: document.body.innerText,
      }));
      must(r.landClass.length > 2, "判定が出ていない（⚠ この検査が 1 行を見ていない）");
      must(!r.isShown, "別の区分が無いのに、⚠ 1 行が出ている");
      must(r.mark === 0, `1 行が出ていないのに、⚠ 地図に印が ${r.mark} 個ある`);
      // ⚠ **「無い」と言わない**（掟の一行目）
      for (const bannedText of ["境目はありません", "変わりません", "見つかりませんでした"])
        must(!r.allText.includes(bannedText), `「${bannedText}」と書いている`);
      return `判定は出る ／ 1 行は出ない（板 ${r.sheet}px）／ 印も 0 個`;
    },
  });

  // ⚠ **印が、⚠ 地図に貼りついていること**（2026-10-10）。
  //
  // ⚠ **印は DOM で置いている。**⚠ **`draw()` が毎回置き直す**（⚠ canvas には描かない）。
  //   ⚠ **`drawFace` と 境目の印は別の時計を持っているので、⚠ canvas を 2 人で書かない。**
  // ⚠ **ここで見るのは、⚠ 字の検査では見えない 4 つ**:
  //   ⚠ 地図を動かしたら追いてくる ／ ⚠ 増えない ／ ⚠ 写真の上に出ない ／ ⚠ 画面の外へ置かない
  CASES.push({
    name: "境目の印は、⚠ 地図に貼りつき、⚠ 増えず、⚠ 写真の上に出ない",
    path: `/?${KASUKABE}`, origin: NEXT_BASE, viewport: SP,
    async setup(page) { await replyPolygon3(page, 139.7523 + 0.001); },
    async check(page) {
      await waitAnswer(page); await openPage(page);
      await waitFor(page, () => !document.getElementById("edge")?.hidden, "土地の境目の 1 行");
      // ⚠ **位置は「ここ」の印からの差で測る**（⚠ 画面の絶対座標で測らない）。
      //   ⚠ **実際に踏んだ**: ⚠ 畳みを開け閉めすると板の高さが変わり、⚠ 狙点（`--aim-y`）が動く。
      //   ⚠ **「ここ」も印も同じだけ動くので、⚠ 差を見れば打ち消える**（⚠ 絶対座標だと 15px ずれた）。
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

      // ⚠ **① 写真の上には出さない**（⚠ その年代にこの境目があった、と読める）。
      //   ⚠ **実際に踏んだ形**（`public/pages/top.js` の「1936–42 の写真の全面に旧水部の青が乗っていた」）。
      //   ⚠ **先にこれを見る。**⚠ **地図を動かしたあとは年代が入れ替わるので、⚠ 落ち着いた形で測る。**
      // ⚠ **狭い幅では、⚠ 年代は畳みの中**（`docs/adr/0091`）。⚠ **利用者と同じ手順で開く。**
      //   ⚠ **開かずに押そうとすると、⚠ `checkVisibility()` が false のまま時間切れになる**
      //     （⚠ 実測 375×667・春日部: ⚠ 年代のボタンは y=617・63x44 で、⚠ 畳みの中）。
      await toPhoto(page);
      await page.locator("#eras .era").first().click();
      const photo = await read();
      must(!photo.output, "空中写真を出しているのに、⚠ 印が出ている");
      // ⚠ **地図に戻したら、⚠ 戻ること**（⚠ 消したきりにしない）
      await leavePhoto(page);
      await openPage(page);   // 狭い幅は、境目を言葉と一緒に、説明の中で出す
      await waitFor(page, () => {
        const m = document.querySelector(".edge-mark .near-dot");
        return !!m && !m.hidden && m.checkVisibility();
      }, "地図に戻したあとの印");
      const returned = await read();
      must(returned.count === 1, `地図に戻したら印が ${returned.count} 個になった`);

      // ⚠ **② 地図を動かしたら、⚠ 同じだけ動く**（⚠ `.me` は画面に固定なので動かない）。
      //   ⚠ **判定が返る前に測る**（⚠ 350ms 止まってから投げるので、⚠ 指を離す前なら前の点のまま）。
      // ⚠ **板にかからない高さで引く**（⚠ 畳みを開いたぶん板が伸びている）。
      //   ⚠ **実際に踏んだ**: ⚠ y=300 で引いたら、⚠ 板の上だったので地図が 1px も動かなかった
      //     （⚠ `#card` は `pointer-events:auto`。`public/pages/top.css`）。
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
      // ⚠ **増えない**（⚠ `draw()` ごとに作っていたら、⚠ ここで 2 個目が出る）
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

  // ⚠ **画面の外の境目には、⚠ 印を置かない**（2026-10-10）。
  //
  // ⚠ **`#map` は `overflow:hidden` を持っていない**（`public/pages/top.css`。⚠ `.layer` が各自で持つ）。
  //   ⚠ **外に子を置くと、⚠ `documentElement.scrollWidth` が伸びて横にあふれる。**
  // ⚠ **上限 600m は z16 で 309px。**⚠ **375px 幅の半分（187.5px）を超えうる。**
  //   ⚠ **実測の 20/20 地点（9〜283m）は入るが、⚠ 入らない形を作って確かめる。**
  CASES.push({
    name: "画面の外の境目には、⚠ 印を置かない（⚠ 字は出す）",
    path: `/?${KASUKABE}`, origin: NEXT_BASE, viewport: SP,
    // ⚠ **約 500m 東に境目を置く**（⚠ 0.0055° ≒ 497m。⚠ 375px の半分は約 364m）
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
      // ⚠ **字は出す。**⚠ **「読めなかった」ではない**（⚠ 境目は在る。⚠ 画面に入らないだけ）
      must(/境目/.test(r.text), `1 行が出ていない: 「${r.text}」`);
      must(!r.mark, "画面の外の境目に、⚠ 印を置いている");
      must(r.overflowing === 0, `画面が横にあふれた（${r.overflowing}px）`);
      return `「${r.text}」／ 印は置かない（地図 ${r.width}px）／ 横あふれ 0`;
    },
  });
}

// ⚠ **明治期の区分にも、⚠ 出典の解説が添う**（2026-10-03。`docs/adr/0110`）。
//
// ⚠ **地形分類 36 区分は全部持っていたのに、⚠ 明治期の 14 区分は 1 つも持っていなかった。**
// ⚠ **字は出典のまま**（⚠ こちらで短くしない。掟 3）。⚠ **見出しは出典の名称そのもの。**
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
    // ⚠ **明治期が代表回答のとき**だけを見る（⚠ ほかの土地では出なくてよい）
    const landClass = before.heading.match(/^ここは (.+) でした$/)?.[1];
    must(landClass, `明治期が代表回答でない（⚠ この検査が何も見ていない）: ${before.heading}`);
    must(before.count === 1 && before.button.match(/明治期の区分「(.+?)」の説明/)?.[1] === landClass, `畳んだ見出しの区分が、答え（${landClass}）と違う: ${before.count} つ・「${before.button}」`);
    must(!before.open && !before.isVisible, "押す前から、解説が開いている");
    await button.click();
    const r = await inspect();
    must(r.open && r.isVisible, "押しても、解説が開かない");
    // ⚠ **要約していない**（⚠ 出典の字と、全文が同じ）
    const original = r.legend.find(([name]) => name === landClass)?.[1]?.trim();
    must(original && original.length >= 20, `出典の解説を引けない（この検査が何も見ていない）: ${original}`);
    must(r.commentary === original, `解説が、出典の全文と違う: 「${r.commentary}」`);
    // ⚠ **出典を名乗る**
    must(/国土地理院/.test(r.credit), `解説が出典を名乗っていない: 「${r.credit}」`);
    return `${r.button}「${r.commentary.slice(0, 24)}…」${r.credit}`;
  },
});

// ⚠ **明治期を読み取れなかったとき、⚠ 断定しない**（2026-10-03。`docs/adr/0109`）。
//
// ⚠ **前は「ここは 区分を特定できず でした」と見出しに出ていた**（⚠ 実測で再現した）。
//   ⚠ **内部語が出るうえ、⚠ 読み取れなかったことを「でした」と言い切っていた**（掟 §1・§4）。
// ⚠ **凡例のどの色とも一致しない画素**を返して突く（⚠ 不透明。⚠ 透明は別の経路＝該当なし）。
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
      // ⚠ **内部語を出さない**
      must(!/区分を特定できず/.test(r.fullText), `内部語が画面に出ている: ${r.heading}`);
      // ⚠ **読み取れなかったものを「でした」と言い切らない**
      must(!/^ここは [^、]+ でした$/.test(r.heading),
        `読み取れなかったのに断定している: ${r.heading}`);
      // ⚠ **読み取れなかったことを、⚠ 黙らない**（2026-10-03。`docs/adr/0109` の残件）。
      //   ⚠ **前は「昔を名指す区分」のとき、⚠ 画面のどこにも出なかった**（⚠ 豊洲が実際にそう）。
      //   ⚠ **「無い」と混ぜない。**⚠ **「読み取れませんでした」が出ること。**
      must(/読み取れませんでした/.test(r.fullText),
        `読み取れなかったことが、⚠ 画面のどこにも出ていない（⚠ 断り「${r.note}」）`);
      must(!/色が付いていません|範囲の外です/.test(r.fullText),
        `読み取れなかったのに、⚠ 「色が付いていません」か「範囲の外です」と書いている`);
      return `見出し「${r.heading}」／ 断り「${r.note}」`;
    },
  });
}

// 窓口はメールの 1 つ（SPEC 7 節）。どの画面でも、場所を開いていても、同じ中身になること。
//   押したときに書き換える作りも見つけるため、押した瞬間の href を読む（メールのアプリは開かせない）。
for (const [name, path] of [["地図", `/?${TOYOSU}`], ["深掘り", `/deep?${TOYOSU}`], ["保存の一覧", "/saved"], ["受け取り", "/take"],
  ["このサイトについて", "/about"], ["プライバシーポリシー", "/privacy"], ["利用規約", "/terms"]]) CASES.push({
  name: `窓口のメールは、件名と見出しだけが入り、場所も URL も入らない: ${name}`,
  path, origin: NEXT_BASE, viewport: SP,
  async check(page) {
    if (name === "地図") await waitAnswer(page);
    if (name === "深掘り") await waitFor(page, () => document.getElementById("gloss").textContent.trim().length > 2, "深掘りの答え");
    const r = await page.evaluate(() => {
      const pressed = [];
      addEventListener("click", (e) => { const a = e.target.closest("a"); if (a) { pressed.push(a.href); e.preventDefault(); } });
      const button = [...document.querySelectorAll("a")].filter((a) => /ご意見/.test(a.textContent) || /[?]subject=/.test(a.href));
      for (const a of button) a.click();
      return { pressed, book: button.length, text: button.map((a) => a.textContent.trim()), original: button.map((a) => a.getAttribute("href")) };
    });
    const book = name === "このサイトについて" ? 2 : 1;   // about は、連絡先の節にもう 1 本
    must(r.book === book && r.pressed.length === book, `窓口のリンクが ${r.book} 本（${book} 本のはず）`);
    must(r.text.filter((t) => t === "ご意見・不具合報告").length === 1, `字が違う: ${r.text}`);
    for (const h of r.pressed) {
      const [addressee, after] = h.split("?"), field = after.split("&").map((x) => x.split("=").map(decodeURIComponent));
      must(addressee === "mailto:contact@konjaku.hidetzu.work", `宛先が違う: ${addressee}`);
      must(JSON.stringify(field) === JSON.stringify([["subject", "今昔へのご意見・不具合報告"], ["body", "見ていた場所：\r\n\r\n起きたこと：\r\n"]]),
        `中身が違う: ${JSON.stringify(field)}`);
      must(!/[^\x21-\x7e]/.test(after), "符号にしていない字が残っている");
      must(!/\d{2}\.\d|https?|ll=|Mozilla/.test(decodeURIComponent(after)), `場所か URL か端末の情報が入っている: ${decodeURIComponent(after)}`);
    }
    must(new Set(r.pressed).size === 1, "同じ画面の中で、中身が違う");
    return `${book} 本とも「今昔へのご意見・不具合報告」`;
  },
});

for (const [name, viewport] of [["PC", DESKTOP_WIDTH], ["スマホ", SP], ["いちばん狭い幅", { width: 320, height: 640 }]]) {
  CASES.push({
    name: `${name}の連絡先はメールの 1 つで、アドレスが字でも見える`,
    path: "/about", origin: NEXT_BASE, viewport,
    async check(page) {
      const r = await page.evaluate(() => {
        const section = [...document.querySelectorAll(".about__sec")]
          .find((s) => s.querySelector(".about__h2")?.textContent.trim() === "資料とお問い合わせ");
        if (!section) return { absent: true };
        const a = section.querySelector('a[href^="mailto:"]'), q = a?.getBoundingClientRect();
        return {
          label: section.querySelectorAll('a[href^="mailto:"]').length, text: section.textContent.replace(/\s+/g, " "),
          destination: [...section.querySelectorAll("a")].map((x) => x.getAttribute("href")),
          emailAddress: a?.checkVisibility() ? a.textContent.trim() : "", right: q?.right ?? Infinity, width: innerWidth,
          band: document.querySelectorAll(".menu__item").length,
          horizontalOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
        };
      });
      must(!r.absent, "/about に連絡先の節が無い");
      must(r.label === 1 && r.emailAddress === "contact@konjaku.hidetzu.work" && r.right <= r.width, `アドレスが字で見えない: ${JSON.stringify(r)}`);
      must(!/GitHub|Issue/.test(r.text) && !r.destination.some((h) => /github/.test(h)), "連絡先に GitHub の案内が残っている");
      // ⚠ **扱いは `/privacy` が持つ**（⚠ ここで約束を増やさない）
      must(r.destination.some((h) => /privacy/.test(h)), "メールの扱いの行き先が無い");
      must(r.band === 4, `名乗りのメニューが ${r.band} 本ある（⚠ 4 本のまま、と決めてある）`);
      must(!r.horizontalOverflow, "画面が横にあふれている");
      return `${r.emailAddress}（帯 ${r.band} 本のまま）`;
    },
  });
}

// 読み物の、押すと開く所と目次（2026-12-30。Owner が形を決めた）。
//   /about は見出しだけを並べ、押すと開く。/terms の目次は、狭い幅は押すと開き、広い幅は左に出したままにする。
const inspectFold = (page) => page.evaluate(() => {
  const directory = document.querySelector(".toc"), q = directory?.getBoundingClientRect(), body = document.querySelector(".about__sec").getBoundingClientRect();
  return { section: [...document.querySelectorAll(".about__sec > .fold")].map((d) => d.open ? "開" : "閉").join(""),
    directory: !!directory?.checkVisibility(), tocOpens: !!directory?.querySelector("details").open,
    isOverlapping: !!directory?.checkVisibility() && getComputedStyle(directory).position === "fixed" && (q.right > body.left || q.left < 0),
    lowLabel: [...document.querySelectorAll(".fold__s,.toc__a,.entry__cta")].filter((e) => e.checkVisibility() && getComputedStyle(e).pointerEvents !== "none" && (e.getBoundingClientRect().height < 44 || e.getBoundingClientRect().height < parseFloat(getComputedStyle(e).fontSize) * 1.6)).map((e) => e.textContent.trim()),
    x: document.documentElement.scrollWidth - innerWidth };
});
for (const [name, viewport, fontScale] of [["スマホ", SP, 1], ["スマホ・字 200%", SP, 2], ["いちばん狭い幅・字 200%", { width: 320, height: 640 }, 2], ["PC", DESKTOP_WIDTH, 1], ["あいだの幅", { width: 900, height: 800 }, 1]]) CASES.push({
  name: `読み物の、押すと開く所と目次が、幅に合う形になる: ${name}`,
  path: "/terms", origin: NEXT_BASE, viewport,
  setup: (page) => page.addInitScript((fontScale) => addEventListener("DOMContentLoaded", () => { document.documentElement.style.fontSize = `${fontScale * 100}%`; }), fontScale),
  async check(page) {
    const isWide = viewport.width >= 1088;
    const isGood = (r, caseName, section) => must(r.section === section && !r.isOverlapping && !r.lowLabel.length && r.x <= 0, `${caseName}: ${JSON.stringify(r)}`);
    // 利用規約の条文は畳まない。目次だけ
    const r = await inspectFold(page); isGood(r, "/terms", "");
    must(r.directory && r.tocOpens === isWide, `/terms の目次の形が違う: ${JSON.stringify(r)}`);
    if (!isWide) await page.locator(".toc summary").click();
    isGood(await inspectFold(page), "/terms の目次を開いた", "");
    await page.locator('.toc__a[href="#a8"]').click(); await page.waitForTimeout(200);
    const article = await page.evaluate(() => Math.round(document.querySelector("#a8 h2").getBoundingClientRect().top));
    must(article >= 44 && article < viewport.height, `第8条へ飛んでも、見出しが見えない（y ${article}）`);
    // /about は、どの幅でも、はじめは見出しだけ
    await page.goto(`${NEXT_BASE}/about`); isGood(await inspectFold(page), "/about", "閉閉閉閉閉");
    await page.locator(".about__sec > .fold > summary").first().click(); isGood(await inspectFold(page), "/about を開いた", "開閉閉閉閉");
    return isWide ? "左の目次" : "押すと開く目次";
  },
});
CASES.push({
  name: "利用規約の目次は、幅を変えると開け閉めが替わり、JS が無くても読める",
  path: "/terms", origin: NEXT_BASE, viewport: SP,
  async check(page) {
    await page.setViewportSize(DESKTOP_WIDTH); await waitFor(page, () => document.querySelector(".toc details").open, "広い幅で開く");
    await page.setViewportSize(SP); await waitFor(page, () => !document.querySelector(".toc details").open, "狭い幅で畳む");
    const c = await page.context().browser().newContext({ javaScriptEnabled: false, viewport: SP });
    try {
      const p = await c.newPage(); await p.goto(`${NEXT_BASE}/terms`);
      const isVisible = await p.locator(".about__p, .toc__a").evaluateAll((a) => a.map((e) => e.checkVisibility()));
      must(isVisible.length > 30 && isVisible.every(Boolean), `JS が無いと読めない所がある: ${isVisible.filter((x) => !x).length} / ${isVisible.length}`);
      return `JS なしで ${isVisible.length} 段が見える`;
    } finally { await c.close(); }
  },
});

CASES.push({
  // ⚠ **どの言語の文書かを、⚠ ブラウザが読めること**（2026-10-10 に足した）。
  //
  // ⚠ **静的検査は「配信物に `lang="ja"` の字が在る」を見ている。**
  //   ⚠ **ここが見るのは、⚠ 解釈された結果**（⚠ `document.documentElement.lang`）。
  //   ⚠ **同じ主張を 2 か所でしているのではない。**⚠ **字が在ることと、⚠ 根の要素に
  //     属性として付くことは別**（⚠ `<html>` を省いた文書では、⚠ 字を足す場所が無い）。
  //
  // ⚠ **実際に踏んだ（2026-10-10・本番）**: ⚠ **7 画面すべてで空だった。**
  //   ⚠ **根の要素に属性が 1 つも無かった**（⚠ `<html>` を書いていなかったので）。
  //   ⚠ **読み上げの声の言語は `lang` で決まる。**⚠ **日本語を日本語として読まない。**
  //
  // ⚠ **1 ケースで 7 画面を回る**（⚠ 画面ごとに分けると、⚠ 地図を 7 回立ち上げることになる）。
  name: "どの画面も、日本語だと名乗っている",
  path: "/", origin: NEXT_BASE, viewport: SP,
  async check(page) {
    const screen = ["/", "/about", "/privacy", "/terms", "/deep", "/saved", "/take"];
    const loaded = [];
    for (const u of screen) {
      // ⚠ **答えは待たない**（⚠ 見るのは根の要素だけ。⚠ 地図の往復に付き合わない）
      await page.goto(NEXT_BASE + u, { waitUntil: "domcontentloaded" });
      const r = await page.evaluate(() => ({
        lang: document.documentElement.lang,
        attributes: document.documentElement.getAttributeNames(),
      }));
      must(r.lang === "ja",
        `${u} が日本語だと名乗っていない（lang=${JSON.stringify(r.lang)}`
        + ` ／ 根の属性 ${r.attributes.length ? r.attributes.join(",") : "無し"}）`);
      loaded.push(u);
    }
    must(loaded.length === screen.length, `回れていない（${loaded.length}/${screen.length} 画面）`);
    return `${loaded.length} 画面すべてで lang="ja"`;
  },
});

// ⚠ **年代を押したあと、⚠ 写真が届いたかどうかで言うことを変える**（2026-12-27）。
//
// ⚠ **実際に踏んだ**: ⚠ **年代が並んだあとに写真を塞いで押すと、⚠ 画像が全部空でも
//   ⚠ 「空中写真を出しています」と出た。**⚠ **押した時点で書いていて、⚠ 成否を見ていなかった。**
//
// ⚠ **年代は、⚠ その地点の写真を読めたときだけ並ぶ。**⚠ **だから、⚠ 並ぶまでは本物を通し、
//   ⚠ 押す直前に手を切り替える**（⚠ 最初から塞ぐと、⚠ 押すものが出ない）。
// ⚠ **字を書き写さない。**⚠ **製品（`KonjakuWords.photoSay`）から借りる。**
{
  const isPhotoMode = (u) => /\/xyz\/(ort_|gazo)/.test(u.href);
  const blockNumber = (u) => u.match(/xyz\/([^/]+)\/\d+\/(\d+)\/(\d+)\./).slice(1);
  // ⚠ 1×1 の絵。⚠ **届いたことだけを作る**（⚠ 何が写っているかは見ない）
  const image = { status: 200, contentType: "image/png", body: Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64") };
  const arrives = (route) => route.fulfill(image);
  const doesNotArrive = (route) => route.abort();
  const open = async (page) => {
    const action = { current: (route) => route.fallback() };
    await page.route(isPhotoMode, (route) => action.current(route, blockNumber(route.request().url())));
    // ⚠ **手を入れてから開き直す**（⚠ `setup` に置くと、⚠ ここから切り替えられない）
    await page.reload({ waitUntil: "domcontentloaded" });
    await waitAnswer(page); await waitEras(page);
    await toPhoto(page); page.offset = 1;   // 1 つめの年代はもう届いている。まだ取っていない年代から押す
    // ⚠ **出た字を全部控える。**⚠ **最後の字だけ見ると、⚠ 一瞬の嘘を見逃す。**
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
    // ⚠ **猶予（1.2 秒）を過ぎても、⚠ 「まだ」に戻らない**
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
    // ⚠ **止める年代は、⚠ 毎回変える**（⚠ 一度届いた絵はブラウザが持っていて、⚠ 取りに行かない）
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
    // ③ 地図に戻したあとに届く（⚠ 猶予の時計も一緒に止まること）
    holdPrevious(4, arrives);
    await click(page, 4);
    await leavePhoto(page);
    await letGo(arrives);
    await page.waitForTimeout(1300);
    r = await read(page);
    must(r.hiddenPart && r.fill === 0 && !r.legend, `地図に戻したのに、前の年代が表示を変えた（${JSON.stringify({ ...r, all: 0 })}）`);
    return "届く・失敗・地図に戻す の 3 通りとも、いまの表示のまま";   // 動かしても写真のまま（別の検査が見る）
  });

  // ⚠ **一部の年代だけ読めないことを、⚠ 年代の並びのすぐ隣で言う**（2026-12-29）。
  //   ⚠ **前は、⚠ 読めた年代だけを黙って並べていた**（⚠ 残っていないのと見分けられない。掟 §1）。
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
        await toPhoto(page);                 // ⚠ 幅を変えると、⚠ 畳み直される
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
    // ⚠ **隣のタイルまで動かす**（⚠ 同じタイルだと、⚠ 前の場所の取得と 1 本にまとまる）。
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
    // ② 前の場所の確認が、⚠ 動かしたあとに失敗する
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

// ---- 狭い幅の地図: 地図だけ → 答えの段 → くわしい説明・下の帯 ----
const mapState = (page) => page.evaluate(() => {
  const show = (id) => !!document.getElementById(id)?.checkVisibility(), a = document.getElementById("app").dataset;
  return { heightMode: a.tall, viewLink: a.mode, sheet: show("card"), save: show("save"), isContinuing: show("deepLink"), legend: show("legend"),
    oneLine: show("say") ? document.getElementById("say").textContent : "", announcement: document.getElementById("voice").textContent,
    slot: [...document.querySelectorAll("#modes .tabs__item")].filter((b) => b.checkVisibility()).map((b) => b.dataset.mode).join() };
});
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

// ---- 保存した場所の一覧との行き来 ----
CASES.push({
  name: "一覧から開いた場所は「保存した場所」と名乗り、同じリンクを直に開くと「共有リンクの場所」。計測の入口は変えない",
  path: "/about", origin: NEXT_BASE, viewport: SP,
  check: (page) => viewInTab(page, async ({ open, map }) => {
    const sourceLabel = (t) => t.evaluate(() => document.getElementById("kickText").textContent);
    const direct = await map("豊洲"); must(await sourceLabel(direct) === "共有リンクの場所", `直に開いたのに「${await sourceLabel(direct)}」`);
    const L = await open("/saved");
    const row = L.locator('#list a[href*="?ll="]:visible').first();
    const linkTarget = new URL(await row.getAttribute("href"), `${NEXT_BASE}/saved`);
    must([...linkTarget.searchParams.keys()].join() === "ll", `リンクに印が付いている: ${linkTarget.search}`);
    await row.click();
    await L.waitForURL(/\/\?ll=/); await waitAnswer(L);
    must(await sourceLabel(L) === "保存した場所", `一覧から開いたのに「${await sourceLabel(L)}」`);
    await L.reload(); await waitAnswer(L);
    must(await sourceLabel(L) === "保存した場所", "読み直したら、名乗りが変わった");
    // 見かたを替えて、★ → 一覧 →「← 地図」。同じ場所・同じ見かた・同じ名乗りに戻る
    await toFormation(L);
    const before = await answerPlace(L);
    await L.locator(".star").click(); await L.waitForURL(/\/saved/);
    await L.locator("#phoneBack").click(); await L.waitForURL((u) => u.pathname === "/"); await waitAnswer(L);
    const after = await mapState(L);
    must(isSamePlace(await answerPlace(L), before) && after.viewLink === "land" && after.heightMode === "hint" && await sourceLabel(L) === "保存した場所",
      `「← 地図」で、元の場所と見かたに戻らない: ${JSON.stringify(after)}・「${await sourceLabel(L)}」`);
    const button = (t) => [...new Set(t.isCounted.map((e) => e.entry_point).filter(Boolean))].join();
    must(button(L) === button(direct) && button(direct), `計測の入口が違う: 一覧から「${button(L)}」 ／ 直に「${button(direct)}」`);
    return `一覧から「保存した場所」・直に「共有リンクの場所」・入口はどちらも ${button(L)}`;
  }),
});
CASES.push({
  name: "地図 → 一覧 → 地図で、同じ場所と見かたに戻る。別のタブは地図だけ。覚えが壊れていても、使えなくても止まらない",
  path: "/about", origin: NEXT_BASE, viewport: SP,
  check: (page) => viewInTab(page, async ({ open, map }) => {
    const backButton = (t) => t.locator("#phoneBack");
    const A = await map("豊洲"); await toFormation(A);
    const before = await answerPlace(A);
    for (const [name, back] of [["一覧の口", () => backButton(A).click()], ["ブラウザの戻る", () => A.goBack()]]) {
      await A.goto(`${NEXT_BASE}/saved`); await back();
      await A.waitForURL((u) => u.pathname === "/"); await waitAnswer(A);
      const r = await mapState(A);
      must(isSamePlace(await answerPlace(A), before) && r.heightMode === "hint" && r.viewLink === "land", `${name}: 元の場所と見かたに戻らない: ${JSON.stringify(r)}`);
    }
    const fromStart = async (t, caseName) => { await t.waitForURL((u) => u.pathname === "/"); await waitAnswer(t);
      const r = await mapState(t); must(r.heightMode === "map" && r.viewLink === "map", `${caseName}: 地図だけで始まらない: ${JSON.stringify(r)}`); };
    const B = await open("/saved"); await backButton(B).click(); await fromStart(B, "別のタブ");
    await B.goto(`${NEXT_BASE}/saved`); await B.evaluate((k) => sessionStorage.setItem(k, "{こわれた"), remembered);
    await backButton(B).click(); await fromStart(B, "壊れた覚え");
    const C = await open("/about");
    await C.addInitScript(() => Object.defineProperty(window, "sessionStorage", { get() { throw new DOMException("使えない", "SecurityError"); } }));
    await C.goto(`${NEXT_BASE}/`); await fromStart(C, "覚えられない端末");
    return "同じ場所へ 2 通り・別のタブ・壊れた覚え・覚えられない端末";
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

// ---- 上の帯で行き来しても、同じ所へ戻る ----
//   読み物の「← 地図」、一覧の「← 地図」、読み物から ★ を通る道。どれで戻っても、
//   場所・見かた・名乗り・答えの段が、出る前と同じ。URL には何も足さない。
//   覚えて思い出すと同じになることは test/unit/where.test.mjs が見る。ここは、押せて、正しい画面へ行くこと。
for (const [fromWhere, open] of [
  ["地図で選んだ場所", async (page) => { await page.goto(`${NEXT_BASE}/`); await chooseOnMap(page); }],
  ["保存の一覧から開いた場所", async (page) => {
    await page.goto(`${NEXT_BASE}/saved`); await page.locator("#listItems a").first().click(); await page.waitForURL((u) => u.pathname === "/"); }],
  ["共有リンクの場所", (page) => page.goto(`${NEXT_BASE}/?${URAYASU}`)],
  ["はじめの場所", (page) => page.goto(`${NEXT_BASE}/`)],
]) CASES.push({
  name: `上の帯で行き来しても、場所・見かた・名乗りが変わらない: ${fromWhere}（幅 320）`,
  path: "/terms", origin: NEXT_BASE, viewport: { width: 320, height: 700 },
  setup: (page) => page.addInitScript(() => localStorage.setItem("konjaku-next-saved-v1", JSON.stringify(
    [{ lat: 35.6536, lon: 139.9021, name: "浦安市", value: "盛土地", at: 1 }]))),
  async check(page) {
    const inspect = async () => {
      await waitAnswer(page);
      const r = await page.evaluate(() => ({ sourceLabel: document.getElementById("kickText").textContent, level: document.getElementById("app").dataset.tall,
        mode: document.querySelector('#modes [aria-pressed="true"]')?.dataset.mode, linkTarget: document.getElementById("deepLink").getAttribute("href") }));
      return JSON.stringify(r);
    };
    const returnToMap = async (click) => { await page.locator(click).click(); await page.waitForURL((u) => u.pathname === "/"); must(!new URL(page.url()).search, `戻った URL に、足したものが在る: ${page.url()}`); };
    await open(page); await waitAnswer(page);
    await toFormation(page); await raise(page); await waitAnswer(page);
    const before = await inspect();
    must(/"mode":"land"/.test(before) && /"level":"hint"/.test(before) && /ll=\d/.test(before), `はじめの形が違う（この検査が何も見ていない）: ${before}`);
    const sameItem = async (path) => { const r = await inspect(); must(r === before, `${path}: ${before} → ${r}`); };
    const toReading = async () => { await openPage(page); await page.locator("#deepLink").click(); await page.waitForURL((u) => u.pathname === "/deep"); };
    const toList = async () => { await page.locator("#star").click(); await page.waitForURL((u) => u.pathname === "/saved"); };
    await toReading(); await returnToMap("#phoneBack"); await sameItem("読み物の「← 地図」");
    await toList(); await returnToMap("#phoneBack"); await sameItem("★ → 一覧の「← 地図」");
    await toReading(); await toList(); await returnToMap("#phoneBack"); await sameItem("読み物 → ★ → 一覧の「← 地図」");
    return JSON.parse(before).sourceLabel;
  },
});

// 無い URL を開いたときの画面。深い URL でも絵と行き先が切れず、開いた URL の場所をどこへも送らない。
//   番号が 404 になるのは Cloudflare の側（wrangler.jsonc）。ここは、手元の配信が同じに返すことまで。
for (const [name, viewport, fontScale] of [["PC", DESKTOP_WIDTH, 1], ["いちばん狭い幅・字 200%", { width: 320, height: 640 }, 2]]) CASES.push({
  name: `無い URL を開くと、見つからないことと地図への道が出る: ${name}`,
  path: "/nai/fukai/tokoro?ll=35.65531,139.79672", origin: NEXT_BASE, viewport,
  setup: (page) => { page.requests = []; page.on("request", (r) => page.requests.push(r)); page.on("response", (r) => { if (r.request().isNavigationRequest()) page.numbering ??= r.status(); }); },
  async check(page) {
    await page.waitForTimeout(800);
    await page.evaluate((fontScale) => { document.documentElement.style.fontSize = `${fontScale * 100}%`; }, fontScale);
    must(page.numbering === 404, `番号が ${page.numbering}`);
    must(await page.locator("h1").textContent() === "ページが見つかりません", "見出しが違う");
    const r = await page.evaluate(() => ({ image: [...document.images].every((i) => i.complete && i.naturalWidth > 0),
      css: getComputedStyle(document.querySelector(".brand")).position, x: document.documentElement.scrollWidth > innerWidth }));
    must(r.image && r.css === "fixed" && !r.x, `絵か CSS が読めていないか、横にあふれている: ${JSON.stringify(r)}`);
    for (const q of page.requests.filter((q) => !q.isNavigationRequest())) {
      must(q.method() === "GET" && new URL(q.url()).origin === NEXT_BASE && !/\/api\/|35\.65/.test(q.url()), `余計なものを送っている: ${q.method()} ${q.url()}`);
    }
    const before = page.requests.length; must(before >= 8, `要求が ${before} 本しか無い（この検査が何も見ていない）`);
    await page.locator(".entry__cta").click(); await page.waitForURL(`${NEXT_BASE}/`);
    return `404・要求 ${before} 本・地図へ戻れる`;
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
