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
import { NEXT_BASE, must, holdTimeouts, expireTimeouts, watchTime, passTime, runInSteps } from "./lib.mjs";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
// ⚠ **合言葉の口は、⚠ 本物を呼ぶ**（⚠ 偽なのは D1 だけ）。
//   ⚠ **静的に読む。**⚠ **動的に読むと、⚠ `render-scope` が「読んでいない」と見なし、
//   ⚠ この 2 つを触っても実描画が回らない**（2026-08-30 に踏んだ）。
import { fakeDb } from "../handoff-fake-d1.mjs";
import { metersPerPixel, placeAt, shiftPlace, tileNumber, tilePosition } from "../map-math.mjs";
import WORKER_NEXT from "../../worker.js";
// ⚠ **判定の一覧は受け側が正本**（⚠ ここで持ち直すと、⚠ 片方だけ古くなる）。
import { BORDERS } from "../../events.js";

// ⚠ **`?ll=` は緯度,経度の順**（`place-arg.js`）。⚠ **逆に書くと、⚠ 黙って既定の場所になる。**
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
const 待つ = (page, fn, label) =>
  page.waitForFunction(fn, null, { timeout: 30000 })
    .catch(() => { throw new Error(`${label}が出ないまま 30 秒たった`); });

// 出たら先へ進む。10 秒たっても出なければ、そのまま進んで、あとの must に訳を言わせる。
//   決まった秒を待つ代わりに使う。「何も起きない」を見る所には使わない。
const 出たら = (page, fn, arg = null) => page.waitForFunction(fn, arg, { timeout: 10000 }).catch(() => {});
// 画面の外の数え（届いた返事、飛んだ計測）が 数 に届くまで
const 数まで = async (page, 読む, 数) => { for (let i = 0; i < 200 && 読む() < 数; i++) await page.waitForTimeout(50); };
const 町名が入る = (page) => 出たら(page, () => JSON.parse(localStorage.getItem("konjaku-next-saved-v1") ?? "[]")[0]?.name);
// 境目と碑の返事が両方そろうと、碑の 1 行（無い・読めない・断りのどれか）が必ず出る
const まわりがそろう = (page) => 出たら(page, () => document.getElementById("monLead").textContent.trim() || document.getElementById("farNote").textContent.trim());
const 深掘りがそろう = (page) => 出たら(page, () => !document.getElementById("readSec").hidden);

const waitAnswer = (page) => 待つ(page,
  () => { const t = (document.getElementById("gloss")?.textContent ?? "").trim(); return t.length > 2 && !t.endsWith("調べています"); }, "判定");
const waitEras = (page) => 待つ(page,
  () => document.querySelectorAll(".era").length > 0, "年代");

// 狭い幅の地図は「地図だけ」で始まる。真ん中の印を押すと、答えの板が出る。
//   押す場所は、画面に出ている印から取る（利用者と同じ手順）。上がっていれば何もしない。
const 上げる = async (page) => {
  if (!await page.evaluate(() => document.getElementById("app")?.dataset.tall === "map"
    && getComputedStyle(document.getElementById("modes")).position === "fixed")) return false;   // 広い幅では、見かたは板の頭に在る
  const b = await page.locator(".me").boundingBox();
  await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
  await page.waitForFunction(() => document.getElementById("app").dataset.tall === "hint", null, { timeout: 5000 })
    .catch(() => { throw new Error("真ん中の印を押しても、答えの板が出ない"); });
  return true;
};
// 「ここ」の印を、指の位置で押す
const 印を押す = async (page) => {
  const b = await page.locator(".me").boundingBox();
  await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
};
// 見かたの席を押す（狭い幅は下の帯、広い幅は板の頭）。席が外れた直後の 0.3 秒は押しを受けないと決めてあるので、受けるまで押し直す。
const 席を押す = async (page, m, 名) => {
  const 席 = page.locator(`.tabs__item[data-mode="${m}"]`);
  for (let i = 0; i < 20 && await 席.getAttribute("aria-pressed") !== "true"; i++) { if (i) await page.waitForTimeout(100); await 席.click(); }
  must(await 席.getAttribute("aria-pressed") === "true", `「${名}」を押しても、選ばれない`);
};
// 「成り立ち」を選んだときだけ、地図に色が付く。
export const 成り立ちへ = async (page) => {
  await 席を押す(page, "land", "成り立ち");
};
// 空中写真の年代が並ぶところまで行く。押したときに、いちばん古い年代がもう出ている。
const visibleModes = (page) => page.evaluate(() => [...document.querySelectorAll("#modes [data-mode]")].filter((b) => b.checkVisibility()).map((b) => b.dataset.mode));
// 狭い幅の「保存」の場所と、重なっている物。m を渡すと、その見かたに替えてから見る
const seeSave = async (page, m) => {
  if (m) await 席を押す(page, m, m);
  await page.waitForTimeout(350);
  return page.evaluate(() => {
    const box = (e) => (e?.checkVisibility({ visibilityProperty: true }) && e.getBoundingClientRect().height ? e.getBoundingClientRect() : null);
    const save = document.getElementById("save"), s = box(save);
    if (!s) return { isFloating: false, hits: [], visible: 0, isPressable: false };
    const tabs = document.getElementById("modes").getBoundingClientRect(), isFloating = save.parentElement.id === "bottom", card = isFloating ? null : box(document.getElementById("card"));
    const others = { 出典: ".attrib__box", 色の意味: "#legend", 高さの説明: "#heightKey > *", 印: ".me", 札: ".me-label", 案内: "#say", 一行: "#did", 検索: "#bar", 名乗り: ".brand", ...(isFloating && { 答え: "#card" }) };
    const hits = Object.entries(others).filter(([, q]) => { const r = box(document.querySelector(q)); return r && r.left < s.right - .5 && r.right > s.left + .5 && r.top < s.bottom - .5 && r.bottom > s.top + .5; }).map(([name]) => name);
    const top = Math.max(s.top, card?.top ?? 0), bottom = Math.min(s.bottom, card?.bottom ?? Infinity, tabs.top);
    // 保存の真下に来る、出典の札と色の意味の、いちばん上
    const below = Math.max(...["#attribText", "#legend"].map((q) => box(document.querySelector(q))).map((r) => (r && r.right > s.left ? tabs.top - r.top : 0)));
    return { below, isFloating, bottom: Math.round((tabs.top - s.bottom) * 10) / 10, right: Math.round((innerWidth - s.right) * 10) / 10, width: s.width, height: s.height, hits, visible: Math.round(bottom - top),
      isPressable: bottom > top && save.contains(document.elementFromPoint((s.left + s.right) / 2, (top + bottom) / 2)) };
  });
};
export const 写真へ = async (page) => {
  await 席を押す(page, "photo", "写真");
  await page.locator("#eras .era[aria-pressed='true']").first().waitFor({ state: "visible" });
};
// 写真をやめて、地図に戻す。
export const 写真をやめる = (page) => 席を押す(page, "map", "地図");
// 「なぜそう言える？」を開く。広い幅だけに在る（狭い幅は、説明を上げるだけ）。
const なぜを開く = async (page) => {
  await ひらく(page);
  if (!await page.locator(".why__sum").isVisible()) return;
  if (!await page.locator(".why__sum").evaluate((e) => e.parentElement.open)) await page.locator(".why__sum").click();
};

// ⚠ **狭い幅では、⚠ 写真の年代・根拠・凡例が畳まれている**（`docs/adr/0091`）。
//   ⚠ **押して開ける**。⚠ **開いていれば何もしない**（⚠ 広い幅・畳む器が無い画面）。
//   ⚠ **`fold.open = true` と直に書かない。**⚠ **利用者と同じ手順で開く**
//     （⚠ 押しても開かない形になったら、⚠ ここで落ちてほしい）。
const ひらく = async (page) => {
  await 上げる(page);
  const 口 = page.locator("#tall");   // 答えの段。狭い幅だけに在る
  if (await 口.count() === 0 || !await 口.isVisible()) return false;           // ⚠ 広い幅（畳んでいない）
  if (await 口.getAttribute("aria-expanded") === "true") return false;
  await 口.click();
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
const 見出しの形 = (page) => page.evaluate(() => {
  const s = (document.getElementById("gloss")?.textContent ?? "").trim();
  const A = window.KonjakuAnswer;
  if (!A) return { s, 形: null, 理由: "KonjakuAnswer が読み込まれていない（この検査が何も見ていない）" };
  if (/^ここは .+ でした$/.test(s)) return { s, 形: "明治期" };
  if (/^ここは、.+/.test(s)) return { s, 形: "地形" };
  // ⚠ **明治期が無く、⚠ 地形分類が読めているとき**（⚠ 区分名を添える形）
  if (/^ここは .+（.+）$/.test(s)) return { s, 形: "地形" };
  const none = Object.keys(A.MEIJI_NONE).find((k) => A.MEIJI_NONE[k] === s);
  return none ? { s, 形: none } : { s, 形: null, 理由: "どの形にも当てはまらない" };
});
const 答えが出ている = async (page, where) => {
  const r = await 見出しの形(page);
  must(r.形 !== null, `${where}で見出しが出ていない（${r.理由 ?? ""}）: ${r.s}`);
  return r;
};

export const CASES = [
  {
    // ⚠ **実際に踏んだ**（2026-08-29）: ⚠ 1936–42 の写真の全面に、⚠ 旧水部の青が乗っていた。
    //   ⚠ **描くのをやめるだけでは足りない。**⚠ **canvas は前に塗った絵を持ったまま。**
    //   ⚠ **見るのは「塗っていない」ではなく、⚠ 「画素が残っていない」ほう。**
    name: "写真を出したら、地形分類の色が残っていない", path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport: SP,
    async check(page) {
      await waitAnswer(page); await waitEras(page);
      // 狭い幅は、開いた直後は塗らない。「成り立ち」で塗ってから、「地図」へ戻って写真を出す
      const 塗り = () => page.evaluate(() => {
        const c = document.querySelector('[data-layer="paint"]');
        return c.getContext("2d").getImageData(0, 0, c.width, c.height).data.some((v, i) => i % 4 === 3 && v > 0);
      });
      must(!await 塗り(), "開いた直後から、地図に色が付いている（「成り立ち」を選ぶまで塗らない）");
      await 成り立ちへ(page);
      await 待つ(page, () => { const c = document.querySelector('[data-layer="paint"]');
        return c.getContext("2d").getImageData(0, 0, c.width, c.height).data.some((v, i) => i % 4 === 3 && v > 0); }, "地形分類の色");
      const 前 = await page.evaluate(() => {
        const c = document.querySelector('[data-layer="paint"]');
        const g = c.getContext("2d", { willReadFrequently: true });
        const d = g.getImageData(0, 0, c.width, c.height).data;
        let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 0) n++;
        return n;
      });
      must(前 > 0, "地形分類が 1 画素も塗られていない（⚠ 写真を出す前なのに）");
      await 写真へ(page);
      await page.locator(".era").first().click();
      await page.waitForTimeout(1500);
      const r = await page.evaluate(() => {
        const c = document.querySelector('[data-layer="paint"]');
        const g = c.getContext("2d", { willReadFrequently: true });
        const d = g.getImageData(0, 0, c.width, c.height).data;
        let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 0) n++;
        return { 残り: n, 断り: document.getElementById("eraNote").textContent, 選: document.querySelector('.era[aria-pressed="true"]')?.checkVisibility(),
                 言: document.getElementById("voice").textContent, 凡例: !document.getElementById("legend").checkVisibility(),
                 写真: document.querySelectorAll('[data-layer="photo"] img').length };
      });
      must(r.残り === 0, `写真の上に地形分類の色が ${r.残り} 画素残っている（⚠ canvas を消していない）`);
      must(r.凡例, "写真を出しているのに凡例が出たまま（⚠ 画面に無い色を名乗っている）");
      must(r.選 && !r.断り, `どの年代かを、帯が示していないか、行を足している: ${JSON.stringify(r)}`);
      must(r.言 === "空中写真 1936–42（陸軍撮影）", `読み上げで、どの年代かが分からない: ${r.言}`);
      must(r.写真 > 0, "写真のタイルが 1 枚も敷かれていない");
      return `塗り ${前} → 0 画素・写真 ${r.写真} 枚・凡例を隠した・読み上げ「${r.言}」`;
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
      const 見る = () => page.evaluate(() => {
        const a = document.querySelector(".attrib__btn"), link = document.querySelector(".attrib__link");
        if (!a || !link) return null;
        const r = a.getBoundingClientRect();
        const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
        const 上 = document.elementFromPoint(cx, cy);
        return {
          見えている: a.checkVisibility(),
          字: a.textContent.trim(),
          先: link.getAttribute("href"),
          画面内: r.top >= 0 && r.left >= 0 && r.bottom <= innerHeight && r.right <= innerWidth,
          覆われていない: !!(上 && a.contains(上)),
        };
      });
      const 地図 = await 見る();
      must(地図, "出典が 1 つも無い（⚠ 出典明示は地理院タイルの利用の条件）");
      must(地図.見えている && 地図.画面内 && 地図.覆われていない,
        `出典が見えていないか覆われている: ${JSON.stringify(地図)}`);
      must(/国土地理院/.test(地図.字), `出典が誰の資料かを言っていない: ${地図.字}`);
      must(/maps\.gsi\.go\.jp/.test(地図.先 ?? ""), `出典の行き先が地理院ではない: ${地図.先}`);

      // 写真を出しても消えない
      await 写真へ(page);
      await page.locator(".era").first().click();
      await page.waitForTimeout(1200);
      const 写真中 = await 見る();
      must(写真中?.見えている && 写真中.画面内 && 写真中.覆われていない,
        `写真を出したら出典が隠れた: ${JSON.stringify(写真中)}`);

      // 「ほか N 種を見る」を開いても覆われない
      await 写真をやめる(page);
      await page.waitForTimeout(600);
      await 成り立ちへ(page);
      await 待つ(page, () => document.querySelectorAll("#legend li").length > 0, "凡例");
      const more = page.locator(".legend__more button:visible").first();
      if (await more.count()) {
        await more.click(); await page.waitForTimeout(400);
        const 一覧中 = await 見る();
        must(一覧中?.見えている && 一覧中.覆われていない,
          `一覧を開いたら出典が覆われた: ${JSON.stringify(一覧中)}`);
      }
      return `「${地図.字}」→ ${地図.先}・写真中も一覧中も覆われない`;
    },
  },

  {
    // 利用者役 3 名中 1 名が「7 個目があるのは、指で払って初めて分かった」と言った（2026-08-29）。
    //   入るなら全部並べる。入らなければ横に送り、端の札を半分ほど見せて、続きが在ることを示す。
    name: "年代は 1 本の帯に並び、44×44 を割らず、入らない分は端が半分見える。保存は、その上に浮く", path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport: SP,
    async check(page) {
      await waitAnswer(page); await waitEras(page);
      await 写真へ(page);
      const 測る = () => page.evaluate(() => {
        const 箱 = document.getElementById("eras"), b = 箱.getBoundingClientRect(), 左 = b.left + 1, 右 = b.right - 1;
        const 的 = [...箱.children].map((e) => { const q = e.getBoundingClientRect();
          return { w: q.width, h: q.height, top: Math.round(q.top), 率: Math.max(0, Math.min(q.right, 右) - Math.max(q.left, 左)) / q.width, 選: e.getAttribute("aria-pressed") === "true", 中: (q.left + q.right) / 2 }; });
        const 保 = document.getElementById("save").getBoundingClientRect();
        return { 的, 中: (左 + 右) / 2, 残: 箱.scrollWidth - 箱.clientWidth, 保存と離れる: 保.bottom <= b.top, 保存: 保.width >= 44 && 保.height >= 44,
          あふれ: document.documentElement.scrollWidth - document.documentElement.clientWidth };
      });
      // 丸い保存は、出典の札のすぐ上。札は、字が大きいと 2 行になって高くなる
      const checkAboveCredit = async (label, minLines) => {
        await 待つ(page, () => document.getElementById("attribText").textContent.includes("いまのもの"), "写真に名を重ねたときの出典");
        await page.waitForTimeout(200);
        const r = await page.evaluate(() => { const save = document.getElementById("save").getBoundingClientRect(), text = document.getElementById("attribText"), credit = text.closest(".attrib").getBoundingClientRect(), range = document.createRange();
          range.selectNodeContents(text);
          return { saveBottom: save.bottom, creditTop: credit.top, isBeside: save.right <= credit.left || credit.right <= save.left, lines: new Set([...range.getClientRects()].map((q) => Math.round(q.top))).size }; });
        must(r.lines >= minLines && !r.isBeside, `${label}: 札の行の数か、置き場所が、ねらいと違う（この検査が何も見ていない）: ${JSON.stringify(r)}`);
        must(r.saveBottom <= r.creditTop, `${label}: 丸い保存が、出典の札に重なる: ${JSON.stringify(r)}`);
      };
      const 出た = [];
      for (const [width, height] of [[280, 653], [320, 568], [344, 720], [360, 740], [375, 667], [390, 664], [430, 900], [667, 375]]) {
        await page.setViewportSize({ width, height });
        for (const i of [0, 3, 6]) {
          await page.locator("#eras .era").nth(i).click();
          const r = await 測る(), 名 = `幅 ${width}・${i + 1} つ目`;
          must(r.的.length === 7 && new Set(r.的.map((t) => t.top)).size === 1, `${名}: 7 つが 1 本に並んでいない`);
          must(r.的.every((t) => t.w >= 43.99 && t.h >= 44), `${名}: 44×44 を割った: ${r.的.map((t) => `${t.w}x${t.h}`)}`);
          must(r.保存 && r.保存と離れる && r.あふれ <= 0, `${名}: 保存に重なるか、画面が横にあふれた: ${JSON.stringify(r)}`);
          must(r.的[i].選 && r.的[i].率 > .98, `${名}: 選んだ年代が見えきっていない（${r.的[i].率}）`);
          if (r.残 <= 1) continue;
          if (i === 3) { must(Math.abs(r.的[3].中 - r.中) < 2, `${名}: 選んだ年代が真ん中に無い`); continue; }
          const 端 = r.的.map((t) => t.率).filter((x) => x > .02 && x < .98);
          must(端.length === 1 && 端[0] >= .29 && 端[0] <= .71, `${名}: 端の札が半分ほど見えていない（${端.map((x) => x.toFixed(2))}）`);
        }
        if (width === 320 || width === 390) await checkAboveCredit(`幅 ${width}`, 1);
        出た.push(`${width}: ${(await 測る()).残 > 1 ? "送る" : "全部"}`);
      }
      await page.evaluate(() => { document.documentElement.style.fontSize = "200%"; }); await page.setViewportSize({ width: 320, height: 568 });
      await checkAboveCredit("幅 320・字 200%", 2);
      must(/280: 送る/.test(出た.join()) && /320: 全部/.test(出た.join()), `入る・入らないの両方を見ていない: ${出た}`);
      return 出た.join("・");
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
        if (place === "軽井沢") await 待つ(page, () => !document.querySelector('#modes [data-mode="meiji"]').checkVisibility(), "「明治期」が外れた状態");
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
      for (const m of ["map", "land", "photo", "map"]) { await 席を押す(page, m, m); await page.waitForTimeout(300); must(!await page.locator("#save").isVisible(), `場所を選んでいないのに、「保存」が出ている（${m}）`); }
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
    check: () => 字を替えて(scale, { width, height }, async (page) => {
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
    check: () => 字を替えて(2, { width: 320, height: 568 }, async (page) => {
      await page.goto(`${NEXT_BASE}/?${TOYOSU}`, { waitUntil: "domcontentloaded" }); await waitAnswer(page); await waitEras(page);
      const saveCenter = async () => { const b = await page.locator("#save").boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; };
      const selectedEra = () => page.evaluate(() => document.querySelector('#eras [aria-pressed="true"]')?.dataset.era);
      const pressMode = (mode) => page.evaluate((m) => document.querySelector(`#modes [data-mode="${m}"]`).click(), mode);
      // 答えの板の保存の所には、替えたあと、年代の札が来る
      await 写真へ(page); const firstEra = await selectedEra(), floatingPoint = await saveCenter();
      const eraRow = await page.locator("#eras").boundingBox();
      await pressMode("map"); await page.waitForTimeout(600);
      const [dockedX] = await saveCenter(), dockedPoint = [dockedX, eraRow.y + eraRow.height / 2], before = await 印の下(page);
      must(await page.evaluate(([x, y]) => !!document.elementFromPoint(x, y).closest("#save"), dockedPoint), "答えの右の保存と、中の切り替えが、同じ高さに無い（この検査が何も見ていない）");
      await pressMode("photo"); await page.mouse.click(...dockedPoint); await page.waitForTimeout(100);
      must(await selectedEra() === firstEra, "替えてすぐ、保存のつもりで押したら、年代が替わった");
      await page.waitForTimeout(600); await page.mouse.click(...dockedPoint);
      must(await selectedEra() !== firstEra, "時間を置いて押しても、年代が替わらない（この検査が何も見ていない）");
      await pressMode("map"); await page.mouse.click(...floatingPoint); await page.waitForTimeout(400);
      const after = await 印の下(page);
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
      await 待つ(page, () => !document.getElementById("share").hidden, "判定");
      const 的 = await page.evaluate(() => {
        const b = document.getElementById("save").getBoundingClientRect();
        return { w: Math.round(b.width), h: Math.round(b.height) };
      });
      must(的.w >= 44 && 的.h >= 44, `保存の的が 44×44 を割っている: ${的.w}x${的.h}`);
      // いつも出ている入口は、上の帯の ★ 1 本だけ。下の帯は、地図の見かたを替える席になった。
      //   保存した直後の 1 行にも道が出る（2026-12-30）。押すまでは出ない。
      //   ⚠ **前はカードの中に `#savedOpen` があり、⚠ 地図の上に板が開いた。**
      //   ⚠ **入口が幅によって 1 本だったり 2 本だったりしたので、⚠ 帯に寄せた。**
      must(await page.evaluate(() => !document.getElementById("savedOpen")),
        "⚠ カードの中の入口（#savedOpen）が残っている（⚠ ★ 1 本に寄せたはず）");
      const 星 = () => page.locator('.star[href="./saved"]').evaluate((e) => ({ 見える: e.checkVisibility(),
        字: e.innerText.replace(/\s+/g, ""), 名: e.getAttribute("aria-label"), w: e.offsetWidth, h: e.offsetHeight }));
      const 星前 = await 星();
      must(星前.見える && 星前.w >= 44 && 星前.h >= 44, `右上に、保存した場所への★が無いか、44 を割っている: ${JSON.stringify(星前)}`);
      must(星前.字 === "☆0" && 星前.名 === "保存した場所 0 件", `1 件も無いときの★が違う: ${JSON.stringify(星前)}`);
      must(!await page.locator('.tabs a').count(), "下の帯に、行き先が残っている（★ と 2 本になる）");

      await page.locator("#save").click();
      await 待つ(page,
        () => document.getElementById("save").getAttribute("aria-pressed") === "true", "保存ずみ");
      const 星後 = await 星();
      must(星後.字 === "★1" && 星後.名 === "保存した場所 1 件", `保存しても★の件数が変わらない: ${JSON.stringify(星後)}`);
      // 控えは、印が変わる前に書けている。名前は地理院に聞いてから埋まるので、待たない
      const 控え = await page.evaluate(() => JSON.parse(localStorage.getItem("konjaku-next-saved-v1") ?? "[]"));
      must(控え.length === 1, `保存したのに控えが ${控え.length} 件`);
      must(Number.isFinite(控え[0].lon) && Number.isFinite(控え[0].lat), "控えに座標が無い（⚠ 戻れない）");
      // 別の場所へ移ってから、一覧へ行って戻る
      await page.goto(`${NEXT_BASE}/?${KASUKABE}`, { waitUntil: "domcontentloaded" });
      await waitAnswer(page);
      must(await page.evaluate(() => document.getElementById("save").getAttribute("aria-pressed")) === "false",
        "別の場所なのに「保存ずみ」になっている");
      // ⚠ **一覧は画面になった**（`/saved`）。⚠ **地図の上の板は無い。**
      await page.goto(`${NEXT_BASE}/saved.html`, { waitUntil: "domcontentloaded" });
      await 待つ(page, () => document.querySelectorAll("#listItems li").length > 0, "一覧の行");
      const 行 = await page.evaluate(() =>
        [...document.querySelectorAll("#listItems li")].map((e) => e.textContent.replace(/\s+/g, " ").trim()));
      must(行.length === 1, `一覧が ${行.length} 件（⚠ 1 件のはず）`);
      // 狭い幅の行は、地図のその場所へ戻る（広い幅は深掘り。/saved の検査が両方を見る）。
      const 行き先 = await page.evaluate(() =>
        document.querySelector("#listItems a").getAttribute("href"));
      must(行き先 === `./?ll=${控え[0].lat.toFixed(5)},${控え[0].lon.toFixed(5)}`,
        `一覧の行が、地図のその場所へ渡していない（場所のほかも足さない）: ${行き先}`);
      await page.locator("#listItems a").first().click();
      await page.waitForURL((u) => u.pathname === "/"); await waitAnswer(page);
      must(await page.evaluate(() => document.getElementById("save").getAttribute("aria-pressed")) === "true",
        "一覧から開いた地図が、保存した場所になっていない");
      return `的 ${的.w}x${的.h}・控え 1 件・別の場所では ☆・一覧の行 → ${行き先}`;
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
        const 色 = (s) => (s.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number);
        const 輝度 = ([r, g, b]) => {
          const f = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
          return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
        };
        const 比 = (a, b) => {
          const [x, y] = [輝度(a), 輝度(b)].sort((p, q) => q - p);
          return Number(((x + 0.05) / (y + 0.05)).toFixed(2));
        };
        // ⚠ **地を辿る。**⚠ 透明な親を持つ要素は、⚠ その上の地で測らないと嘘になる
        const 地の色 = (el) => {
          for (let e = el; e; e = e.parentElement) {
            const c = getComputedStyle(e).backgroundColor;
            const v = 色(c);
            if (v.length === 3 && !/rgba\([^)]*,\s*0\)/.test(c)) return v;
          }
          return [0, 0, 0];
        };
        const 測る = (el) => 比(色(getComputedStyle(el).color), 地の色(el));
        const 答え = document.getElementById("gloss");
        const 出典 = document.querySelector(".attrib__box");
        const 板 = getComputedStyle(document.getElementById("card")).backgroundColor;
        return { 答え: 測る(答え), 出典: 測る(出典), 板の地: 板,
                 暗い: 輝度(色(板)) < 0.2 };
      });
      // ⚠ **色みが本当に暗いほうになっているかを、⚠ 先に確かめる。**
      //   ⚠ **これが無いと、⚠ 明るいまま測って「通った」ことになる。**
      must(r.暗い, `暗い色みになっていない（板の地が ${r.板の地}）`);
      // ⚠ **4.5 は本文の下限**（WCAG AA）。⚠ **こちらで決めた値ではない。**
      must(r.答え >= 4.5, `暗い色みで、答えの文が読みにくい（${r.答え}）`);
      must(r.出典 >= 4.5, `暗い色みで、出典が読みにくい（${r.出典}）`);
      return `板 ${r.板の地}・答え ${r.答え}・出典 ${r.出典}`;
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
      await 出たら(page, () => !document.getElementById("meiji").closest(".why__row").hidden);
      await ひらく(page);
      await なぜを開く(page);
      await page.waitForTimeout(400);
      const r = await page.evaluate(() => {
        const 見える = (id) => !document.getElementById(id).closest(".why__row").hidden;
        return {
          答え: document.getElementById("gloss").textContent.trim(),
          明治期: 見える("meiji") ? document.getElementById("meiji").textContent.trim() : null,
          まとめ: document.getElementById("sub").textContent.trim(),
          NONE: window.KonjakuAnswer ? window.KonjakuAnswer.MEIJI_NONE : null,
        };
      });
      await 答えが出ている(page, "足元");
      must(r.明治期 !== null, "明治期の行ごと消えている（⚠ 資料が作られていないことを言えていない）");
      // ⚠ **字を書き写さない。**⚠ **製品（`KonjakuAnswer`）から借りる**（`.claude/rules/domain.md`）。
      //   ⚠ **2026-08-31 に踏んだ**: ⚠ **ここが `/作られていません/` を書き写しており、
      //     ⚠ 言い直したら製品ではなく検査が落ちた。**
      must(r.NONE !== null, "KonjakuAnswer が読み込まれていない（⚠ この検査が何も見ていない）");
      must(r.明治期 === r.NONE.absent,
        `資料が作られていない地域なのに、その状態の字を出していない: ${r.明治期}`);
      // ⚠ **3 つの状態が、⚠ 互いに違う字であること**（`docs/adr/0056`。⚠ これが主張の本体）
      must(r.NONE.absent !== r.NONE.noClass && r.NONE.absent !== r.NONE.unreachable,
        `「資料が無い」が、他の状態と同じ字になっている: ${JSON.stringify(r.NONE)}`);
      // ⚠ **「無い」と言っていないこと。**⚠ **言い換えの取りこぼしを見る。**
      must(!/ありません$|無いです|存在しません/.test(r.明治期),
        `資料の話を「無い」と言っている: ${r.明治期}`);
      // ⚠ **まとめの 1 行に、⚠ 明治期を書かない**（⚠ 取れていないものを、まとめに混ぜない）
      must(!/明治期/.test(r.まとめ), `まとめに、取れていない明治期が出ている: ${r.まとめ}`);
      return `「${r.明治期}」・まとめは「${r.まとめ}」`;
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
      await 待つ(page, () => !document.getElementById("share").hidden, "判定");
      const 落ちた = page.waitForEvent("requestfailed", { predicate: (r) => /mreversegeocoder/.test(r.url()) }).catch(() => null);
      await page.locator("#save").click();
      await 待つ(page,
        () => document.getElementById("save").getAttribute("aria-pressed") === "true", "保存ずみ");
      must(await 落ちた, "町名を聞いていない（この検査が何も見ていない）");
      await page.waitForTimeout(100);
      const r = await page.evaluate(() => {
        const 控え = JSON.parse(localStorage.getItem("konjaku-next-saved-v1") ?? "[]");
        return { 件数: 控え.length, 名: 控え[0]?.name ?? null,
                 座標: Number.isFinite(控え[0]?.lon) && Number.isFinite(控え[0]?.lat),
                 説明: 控え[0]?.gloss ?? null };
      });
      must(r.件数 === 1, `町名が取れないと保存できなくなっている（控え ${r.件数} 件）`);
      must(r.座標, "控えに座標が無い（⚠ 戻れない）");
      must(r.名 === null, `町名が取れていないのに、名前が入っている: ${r.名}`);
      must(r.説明, "説明文まで落ちている（⚠ 町名とは別の出典なのに）");
      // ⚠ **一覧は画面になった**（2026-09-01）。⚠ **地図の上の板は無い。**
      await page.goto(`${NEXT_BASE}/saved.html`, { waitUntil: "domcontentloaded" });
      await page.waitForTimeout(400);
      const 行 = await page.evaluate(() =>
        document.querySelector("#listItems li").textContent.trim());
      // ⚠ **「取れませんでした」と書かない。**⚠ **こちらの都合を、相手の都合のように言わない**（掟 §4-1）
      must(/地図から選んだ場所/.test(行), `名前が無いときの言い方が違う: ${行}`);
      must(!/取得|失敗|エラー|できません/.test(行), `一覧に、こちらの都合を書いている: ${行}`);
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
      const 保存する = async () => {
        await waitAnswer(page);
        await 待つ(page, () => !document.getElementById("share").hidden, "判定");
        await page.locator("#save").click();
        await 待つ(page,
          () => document.getElementById("save").getAttribute("aria-pressed") === "true", "保存ずみ");
      };
      await 保存する();
      await page.goto(`${NEXT_BASE}/?ll=35.6285,139.7387`, { waitUntil: "domcontentloaded" });
      await 保存する();
      const 控え = await page.evaluate(() => JSON.parse(localStorage.getItem("konjaku-next-saved-v1") ?? "[]")
        .map((r) => r.meiji ?? null));
      must(控え.length === 2, `控えが ${控え.length} 件（⚠ 2 件のはず）`);
      // ⚠ 新しいものが先頭。⚠ [品川, 豊洲]
      must(控え[0] === null && 控え[1] === "河川・湖沼・海面",
        `控えの明治期が違う: ${JSON.stringify(控え)}（⚠ 品川は null、豊洲は 河川・湖沼・海面 のはず）`);
      await page.goto(`${NEXT_BASE}/saved.html`, { waitUntil: "domcontentloaded" });
      await 待つ(page, () => document.querySelectorAll("#listItems li").length === 2, "一覧の 2 行");
      const 行 = await page.evaluate(() => [...document.querySelectorAll("#listItems li")].map((li) => {
        const p = li.querySelector(".list__past");
        if (!p) return null;
        // ⚠ 行数は字の矩形で数える（⚠ line-height が normal だと高さからは割れない）
        const 行数 = (el) => { const r = document.createRange(); r.selectNodeContents(el);
          return new Set([...r.getClientRects()].map((q) => Math.round(q.top))).size; };
        const v = p.querySelector(".list__past-v");
        return { 字: p.textContent, 行数: 行数(p), 区分の行数: v ? 行数(v) : 0,
                 あふれ: p.scrollWidth > p.clientWidth, 見える: p.checkVisibility() };
      }));
      must(行[0] === null, `明治期の区分が無い場所に、行を足している: ${JSON.stringify(行[0])}`);
      must(行[1]?.字 === "明治期の地図では 河川・湖沼・海面", `豊洲の行の字が違う: ${JSON.stringify(行[1])}`);
      must(行[1].見える && !行[1].あふれ, `豊洲の明治期の行が見えていないか、あふれている: ${JSON.stringify(行[1])}`);
      must(行[1].区分の行数 === 1, `区分名が途中で折れている: ${JSON.stringify(行[1])}`);
      return `豊洲:「${行[1].字}」${行[1].行数} 行（区分名は 1 行）／ 品川: 足さない`;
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
      page.__町名を返す = null;
      const 止め = new Promise((r) => { page.__町名を返す = r; });
      return page.route("**://mreversegeocoder.gsi.go.jp/**", async (r) => {
        await 止め;
        await r.fulfill({ contentType: "application/json",
          body: JSON.stringify({ results: { muniCd: "", lv01Nm: "検査の町" } }) }).catch(() => {});
      });
    },
    async check(page) {
      await waitAnswer(page);
      await 待つ(page, () => !document.getElementById("share").hidden, "判定");
      await page.locator("#save").click();
      const 控えの数 = () => page.evaluate(() =>
        JSON.parse(localStorage.getItem("konjaku-next-saved-v1") ?? "[]").length);
      await page.waitForFunction(
        () => document.getElementById("save").getAttribute("aria-pressed") === "true", null, { timeout: 2000 })
        .catch(() => { throw new Error("⚠ 町名を待つあいだ「保存ずみ」にならない（⚠ 押してすぐ閉じると、⚠ 残ったか分からない）"); });
      const 待つあいだ = await 控えの数();
      must(待つあいだ === 1, `⚠ 町名を待つあいだ、⚠ 端末に書かれていない（控え ${待つあいだ} 件）`);
      // ⚠ **町名を返す。**⚠ **あとから名前が埋まること**まで見る（⚠ 書く順を変えて、⚠ 埋める側を落とさない）
      page.__町名を返す();
      await 待つ(page, () =>
        JSON.parse(localStorage.getItem("konjaku-next-saved-v1") ?? "[]")[0]?.name === "検査の町", "あとから埋まる町名");
      must(await 控えの数() === 1, "町名を埋めたら、控えが増えた（⚠ 1 件のはず）");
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
for (const [名, path, 塞ぐ, sel, 言う] of [
  ["災害の碑", `/deep?${TOYOSU}`, "**/data/monument/**", "#monLead", /^災害の碑を、うまく読み込めませんでした$/],
]) {
  CASES.push({
    name: `${名}を読めないとき、⚠ 「無い」と言わない`,
    path, origin: NEXT_BASE, viewport: SP,
    setup: (page) => page.route(塞ぐ, (r) => r.abort()),
    async check(page) {
      // ⚠ **器ではなく、⚠ 結果の字を待つ**（`CLAUDE.md` §9）
      await page.waitForFunction((s) => {
        const e = document.querySelector(s);
        return e && !e.hidden && e.innerText.trim();
      }, sel, { timeout: 30000 })
        .catch(() => { throw new Error(`${sel} の字が出ないまま 30 秒たった`); });
      await 深掘りがそろう(page);   // ほかの節が出そろっても、字が替わらないこと
      const 字 = await page.evaluate((s) => document.querySelector(s).innerText.trim(), sel);
      must(/読み込めませんでした/.test(字), `読めなかったことを言っていない: ${字.slice(0, 80)}`);
      must(言う.test(字), `読めなかったことの言い方が違う: ${字.slice(0, 80)}`);
      // ⚠ **「無い」と言わない**（掟 §1）
      must(!/ありません。|は無い|残っていません|見つかりませんでした/.test(字),
        `読めなかったのに「無い」と言っている: ${字.slice(0, 120)}`);
      return `「${字.split("\n").pop().trim().slice(0, 40)}…」`;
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
    await 待つ(page, () => document.getElementById("glossNote").checkVisibility(), "地形のことを言う");
    const 字 = await page.evaluate(() => ["gloss", "glossNote"].map((id) => document.getElementById(id).textContent.trim()).join("／"));
    must(/地形分類を、うまく読み込めませんでした/.test(字), `読めなかったことを言っていない: ${字}`);
    // ⚠ **「分類できていません」は、⚠ 資料に区分が無い土地の字**（`docs/adr/0056`）。
    //   ⚠ **読めなかったときに、⚠ その字を出さない。**
    must(!/分類できていません/.test(字), `読めなかったのに「分類が無い」と言っている: ${字}`);
    return `「${字}」`;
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
    await 待つ(page, () => !document.getElementById("share").hidden, "判定");
    const 落ちた = page.waitForEvent("requestfailed", { predicate: (r) => /muni\.json/.test(r.url()) }).catch(() => null);
    await page.locator("#save").click();
    await 待つ(page,
      () => document.getElementById("save").getAttribute("aria-pressed") === "true", "保存ずみ");
    must(await 落ちた, "市区町村の表を読みに行っていない（この検査が何も見ていない）");
    await page.waitForTimeout(100);
    const r = await page.evaluate(() => {
      const 控え = JSON.parse(localStorage.getItem("konjaku-next-saved-v1") ?? "[]");
      return { 件数: 控え.length, 名: 控え[0]?.name ?? null,
               座標: Number.isFinite(控え[0]?.lon) && Number.isFinite(控え[0]?.lat) };
    });
    must(r.件数 === 1, `表が読めないと保存できなくなっている（控え ${r.件数} 件）`);
    must(r.座標, "控えに座標が無い（⚠ 戻れない）");
    return `控え 1 件・名前は ${r.名 === null ? "null" : `「${r.名}」`}・座標は在る`;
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
function 詰まりを測る() {
    // ⚠ **`checkVisibility()` は `overflow` の切り取りを見ない**（2026-09-03 に踏んだ）。
    //   ⚠ **板は中で送るので、⚠ 送られて外へ出たものが「見えている」ままになる。**
    //   ⚠ **実測: 板 238–560 のとき、⚠ `.kick` が 68–112 と読め、⚠ 検索窓と重なって見えた。**
    //   ⚠ **実際には板に切り取られていて、⚠ 画面には出ていない。**
    // ⚠ **なので、⚠ 送る器の矩形で切ってから測る。**⚠ **切ったら消えるものは、⚠ 数えない。**
    // ⚠ **切り取られない置き方がある**（⚠ わざと重ねたら素通りして、⚠ ここで気づいた）。
    //   ⚠ **`fixed` は、⚠ 送る器に切り取られない。**⚠ **`absolute` は、⚠ 基準になった祖先までしか切られない。**
    //   ⚠ **全部を切ると、⚠ 本当に重なっているものまで「切り取られている」ことにしてしまう。**
    const 切った矩形 = (e) => {
      const 置き方 = getComputedStyle(e).position;
      const q = e.getBoundingClientRect();
      let b = { left: q.left, right: q.right, top: q.top, bottom: q.bottom,
                width: q.width, height: q.height };
      if (置き方 === "fixed") return b.width > 0 && b.height > 0 ? b : null;
      for (let a = e.parentElement; a; a = a.parentElement) {
        const o = getComputedStyle(a);
        // ⚠ **`absolute` は、⚠ 位置の基準にならない祖先には切り取られない**
        const 基準になれる = o.position !== "static";
        if (置き方 === "absolute" && !基準になれる) continue;
        if (o.overflowX !== "visible" || o.overflowY !== "visible") {
          const c = a.getBoundingClientRect();
          b = { left: Math.max(b.left, c.left), right: Math.min(b.right, c.right),
                top: Math.max(b.top, c.top), bottom: Math.min(b.bottom, c.bottom) };
          b.width = b.right - b.left; b.height = b.bottom - b.top;
          if (b.width <= 0 || b.height <= 0) return null;
        }
        // ⚠ **基準を 1 つ越えたら、⚠ そこから先は通常の流れと同じに切られる**
        if (置き方 === "fixed" || (置き方 === "absolute" && 基準になれる)) break;
      }
      return b;
    };
    const 押せる = [...document.querySelectorAll("button, a, summary, input")]
      .filter((e) => e.checkVisibility() && 切った矩形(e));
    const 小さい = 押せる.map((e) => {
      const b = e.getBoundingClientRect();
      return { 字: (e.textContent || e.id || e.tagName).trim().slice(0, 10),
               w: Math.round(b.width), h: Math.round(b.height) };
    }).filter((t) => t.w > 0 && (t.w < 44 || t.h < 44));
    // ⚠ **重なりも、⚠ 切ったあとの矩形で見る**（⚠ 切り取られた部分は、⚠ 誰とも重ならない）
    const 箱 = 押せる.map((e) => ({ e, r: 切った矩形(e) })).filter((x) => x.r.width > 0);
    const 重なり = [];
    for (let i = 0; i < 箱.length; i++) for (let j = i + 1; j < 箱.length; j++) {
      const a = 箱[i].r, c = 箱[j].r;
      if (箱[i].e.contains(箱[j].e) || 箱[j].e.contains(箱[i].e)) continue;
      if (!(a.right <= c.left || a.left >= c.right || a.bottom <= c.top || a.top >= c.bottom))
        重なり.push(`${(箱[i].e.textContent || 箱[i].e.id).trim().slice(0, 8)} × ${(箱[j].e.textContent || 箱[j].e.id).trim().slice(0, 8)}`);
    }
  return { 押せるもの: 押せる.length, 小さい, 重なり,
           横あふれ: document.documentElement.scrollWidth > document.documentElement.clientWidth };
}

// ⚠ **文字を大きくする**（⚠ 端末の文字サイズ設定に相当）。⚠ **4 画面で同じ手で当てる。**
const 文字を大きく = (page) => page.addInitScript(() => addEventListener("DOMContentLoaded", () => {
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
  setup: 文字を大きく,
  async check(page) {
    await waitAnswer(page); await waitEras(page);
    // ⚠ **いちばん高くなる状態で測る。**⚠ 畳んだままだと、⚠ 伸びたときの重なりを見られない
    await ひらく(page);
    await なぜを開く(page);
    await page.waitForTimeout(500);
    const r = await page.evaluate(詰まりを測る);
    const 板 = await page.evaluate(() => {
      const card = document.getElementById("card").getBoundingClientRect();
      const bar = document.getElementById("bar").getBoundingClientRect();
      return { 高さ: Math.round(card.height),
               画面外へ出た分: Math.round(Math.max(0, card.bottom - innerHeight)),
               バーに掛かった分: Math.round(Math.max(0, bar.bottom - card.top)) };
    });
    must(!r.重なり.length, `文字を大きくしたら、押せるもの同士が重なった: ${r.重なり.join(" / ")}`);
    must(!r.小さい.length, `文字を大きくしたら、44×44 を割った: ${r.小さい.map((t) => `${t.字} ${t.w}x${t.h}`).join(" / ")}`);
    must(板.画面外へ出た分 === 0, `板が画面の下へ ${板.画面外へ出た分}px はみ出している`);
    must(板.バーに掛かった分 === 0, `板が検索窓に ${板.バーに掛かった分}px 掛かっている（⚠ 場所を探せなくなる）`);
    must(!r.横あふれ, "画面が横にあふれている");
    return `板 ${板.高さ}px・押せるもの ${r.押せるもの} 個・重なり 0・44 割れ 0・はみ出し 0`;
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
for (const [名, path, viewport, 待ち] of [
  ["深掘り・広い幅", `/deep?${TOYOSU}`, { width: 1280, height: 800 }, "節"],
  ["深掘り・いちばん狭い幅", `/deep?${TOYOSU}`, { width: 320, height: 640 }, "節"],
  ["このサイトについて", "/about", { width: 320, height: 640 }, null],
  ["控えの一覧", "/saved", { width: 320, height: 640 }, null],
]) {
  CASES.push({
    name: `${名}は、⚠ 文字を大きくしても重ならず・はみ出さない`,
    path, origin: NEXT_BASE, viewport,
    setup: 文字を大きく,
    async check(page) {
      if (待ち === "節") {
        // ⚠ **器ではなく、⚠ 節が出そろうのを待つ**（⚠ 増えなくなったら落ち着いたとみなす）
        await page.waitForFunction(() => {
          const n = document.querySelectorAll("article > section.sec:not([hidden])").length;
          const 前 = globalThis.__節 ?? -1;
          globalThis.__節 = n;
          return n === 前 && n >= 3;
        }, null, { timeout: 30000, polling: 1500 })
          .catch(() => { throw new Error("節が出そろわないまま 30 秒たった"); });
      } else {
        await 待つ(page, () => document.querySelectorAll("a").length >= 3, "行き先");
      }
      const r = await page.evaluate(詰まりを測る);
      // ⚠ **名乗りの帯が、⚠ 中身にかぶっていないこと。**
      //   ⚠ **押せるもの同士の重なりだけでは、⚠ これは見えない**（2026-09-05 に実際に素通りした）。
      //   ⚠ **帯の高さは `2.75rem`。**⚠ **中身の上端を px で決めると、⚠ 文字を大きくしたとき帯が下りてくる。**
      //   ⚠ **これが hidetzu/konjaku#313 の言う事故そのもの**（⚠ 「隣が伸びたら重なる」）。
      //   ⚠ **葉だけ見る**（⚠ 親は子を含んで大きいので、⚠ どの器も帯に触れてしまう）。
      const 帯 = await page.evaluate(() => {
        const b = document.querySelector(".brand").getBoundingClientRect();
        const かぶり = [...document.querySelectorAll("body *")].filter((e) => {
          if (e.closest(".brand") || e.children.length || !e.checkVisibility()) return false;
          const q = e.getBoundingClientRect();
          return q.width > 0 && q.height > 0 && q.top < b.bottom && q.bottom > b.top;
        }).map((e) => (e.textContent || e.tagName).trim().slice(0, 16));
        return { 下端: Math.round(b.bottom), かぶり };
      });
      must(!r.重なり.length,
        `文字を大きくしたら、押せるもの同士が重なった: ${r.重なり.join(" / ")}`);
      must(!帯.かぶり.length,
        `文字を大きくしたら、名乗りの帯が中身にかぶった: ${帯.かぶり.join(" / ")}`);
      must(!r.横あふれ, "文字を大きくしたら、画面が横にあふれた");
      return `押せるもの ${r.押せるもの} 個・重なり 0・帯のかぶり 0（下端 ${帯.下端}px）・横あふれ なし`
        + (r.小さい.length ? `（⚠ 44 割れ ${r.小さい.length} 本は本文中のリンク。⚠ 前から在る）` : "");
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
      await ひらく(page);
      await なぜを開く(page);
      await page.waitForTimeout(400);
      const 見える = await page.evaluate(() =>
        [...document.querySelectorAll("button, a, summary, input, [tabindex]")]
          .filter((e) => e.checkVisibility())
          .map((e) => (e.textContent || e.id || e.getAttribute("aria-label") || e.tagName).trim().slice(0, 14)));
      await page.evaluate(() => {
        document.body.setAttribute("tabindex", "-1"); document.body.focus();
      });
      const 経路 = [], 印なし = [];
      for (let i = 0; i < 40; i++) {
        await page.keyboard.press("Tab");
        const cur = await page.evaluate(() => {
          const e = document.activeElement;
          if (!e || e === document.body || e === document.documentElement) return null;
          if (e.dataset.tabSeen) return { 一周: true };
          e.dataset.tabSeen = "1";
          const cs = getComputedStyle(e);
          return { 名: (e.textContent || e.id || e.getAttribute("aria-label") || e.tagName).trim().slice(0, 14),
                   印: !(cs.outlineStyle === "none" && cs.boxShadow === "none") };
        });
        if (!cur) continue;          // ⚠ ブラウザの枠へ抜けただけ。⚠ まだ回る
        if (cur.一周) break;
        経路.push(cur.名);
        if (!cur.印) 印なし.push(cur.名);
      }
      const 行けない = 見える.filter((n) => !経路.includes(n));
      must(!行けない.length, `Tab で行けない押せるものがある: ${行けない.join(" / ")}`);
      must(!印なし.length, `フォーカスの印が無い: ${印なし.join(" / ")}`);
      return `押せるもの ${見える.length} 個・Tab で ${経路.length} 個・印なし 0`;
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
      await 出たら(page, () => !document.getElementById("meiji").closest(".why__row").hidden);
      await ひらく(page);
      await なぜを開く(page);
      await page.waitForTimeout(400);
      const r = await page.evaluate(() => {
        const row = document.getElementById("meiji").closest(".why__row");
        return { 出る: !row.hidden,
                 明治期: document.getElementById("meiji").textContent.trim(),
                 足元: document.getElementById("gloss").textContent.trim(),
                 まとめ: document.getElementById("sub").textContent.trim(),
                 NONE: window.KonjakuAnswer ? window.KonjakuAnswer.MEIJI_NONE : null };
      });
      must(r.出る, "明治期を読めないのに、行ごと黙っている（⚠ 周辺と空中写真は言う。⚠ 揃っていない）");
      // ⚠ **字を書き写さない。**⚠ **製品（`KonjakuAnswer`）から借りる**（`.claude/rules/domain.md`）。
      //   ⚠ **写すと、⚠ 字を直したときに製品ではなく検査が落ちる**（⚠ 実際に踏んだ）。
      must(r.NONE !== null, "KonjakuAnswer が読み込まれていない（⚠ この検査が何も見ていない）");
      must(r.明治期 === r.NONE.unreachable,
        `読めなかったことを言っていない: ${r.明治期}（⚠ 出るべきは「${r.NONE?.unreachable}」）`);
      // ⚠ **「無い」と混ぜない**（掟 §1）。⚠ **読めなかったのに、⚠ 無いときの字を出さない。**
      for (const k of ["absent", "noClass"])
        must(r.明治期 !== r.NONE[k], `読めなかったのに、⚠ 無いときの字（${k}）を出している: ${r.明治期}`);
      // ⚠ **まとめの 1 行には出さない**（⚠ 取れていないものを、⚠ 言えることの行に混ぜない）
      must(!/明治期/.test(r.まとめ), `まとめに、取れていない明治期が出ている: ${r.まとめ}`);
      // ⚠ **「足元と同じ字を使わない」は、⚠ ここでは確かめられない。**
      //   ⚠ **豊洲は足元に区分が在るので、⚠ 比べる相手が答えの文になる**（⚠ 必ず違う）。
      //   ⚠ **足元が「言えないとき」の字になるのは、⚠ 区分が無い場所だけ。**
      //   ⚠ **わざと同じ字に戻しても素通りした**（2026-08-29。⚠ 実際に踏んだ）。
      //   ⚠ **字の重複は `test/check/next.mjs` が見る。**⚠ **ここは挙動だけを見る。**
      return `「${r.明治期}」・まとめは「${r.まとめ}」`;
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
    await waitAnswer(page); await 成り立ちへ(page);   // 凡例は、色を付けたときだけ在る
    await 待つ(page, () => document.querySelectorAll("#legend li.here").length > 0, "凡例の「ここ」");
    const 凡例の字 = (await page.locator("#legend li.here").textContent()).trim();
    await 席を押す(page, "map", "地図");
    await 待つ(page, () => (document.getElementById("meiji")?.textContent ?? "").trim().length > 0,
      "明治期の行");
    await ひらく(page);
    await なぜを開く(page);
    await page.waitForTimeout(400);
    const r = await page.evaluate((凡例) => {
      const t = (sel) => (document.querySelector(sel)?.textContent ?? "").trim();
      // ⚠ 凡例の「ここ」から区分名を取る（⚠ カードとは別の道）
      return {
        区分名: 凡例.replace(/（ここ）\s*$/, "").trim(),
        凡例, ans: t(".ans"), sub: t(".sub"),
        why: (document.getElementById("why")?.textContent ?? "").trim(),
        いまの地形の行: t("#name"), 明治期の行: t("#meiji"),
        見出しの出典: t(".ans__src"),
        行の見出し: [...document.querySelectorAll(".why__row")]
          .filter((row) => !row.hidden).map((row) => t2(row)),
        READ: window.KonjakuAnswer ? window.KonjakuAnswer.WHY : null,
        SOURCE: window.KonjakuAnswer ? window.KonjakuAnswer.SOURCE : null,
      };
      function t2(row) { return (row.querySelector(".why__k")?.textContent ?? "").trim(); }
    }, 凡例の字);
    must(r.READ !== null && r.SOURCE !== null,
      "KonjakuAnswer が読み込まれていない（⚠ この検査が何も見ていない）");
    must(r.区分名.length > 0, `凡例から区分名を取れない: ${r.凡例}`);
    // ⚠ **1**: 表のほかで、同じ区分名をくり返さない。見出しの区分名も同じ
    const 数 = (字, 名) => 字.split(名).length - 1, 明治期の名 = r.明治期の行.split("（")[0];
    must(明治期の名 && 数(r.ans + r.sub, 明治期の名) === 1 && 数(r.why, 明治期の名) === 1 && 数(r.why, r.区分名) === 1,
      `区分名をくり返している: ${JSON.stringify([r.ans, r.sub, r.why])}`);
    const 枠 = [["カードの見出し", r.ans], ["カードの 2 行目", r.sub]]
      .filter(([, 字]) => 字.includes(r.区分名)).map(([名]) => 名);
    must(枠.length === 1,
      `区分名「${r.区分名}」が ${枠.length} か所に出ている: ${枠.join(" / ") || "どこにも出ていない"}`);
    // ⚠ **2**: 区分名と、その説明が同じ枠にある（⚠ 割って置かない）
    const 説明 = await page.evaluate((nm) => window.KonjakuWords.groundGloss(nm), r.区分名);
    must(説明 && r.sub.includes(r.区分名) && r.sub.includes(説明),
      `区分名と説明が同じ枠にない: 2 行目「${r.sub}」／説明「${説明}」`);
    // ⚠ **3**: why の行は、⚠ どれも出典名を持つ（⚠ 消すと、何を根拠にしたか追えない）
    for (const 見出し of r.行の見出し)
      must(見出し.length > 0, `出典名の無い行がある: ${JSON.stringify(r.行の見出し)}`);
    must(r.行の見出し.includes(r.SOURCE.terrain) && r.行の見出し.includes(r.SOURCE.meiji),
      `出典名が足りない: ${r.行の見出し.join(" / ")}`);
    // ⚠ **4**: 表には、資料ごとに区分名が出る。答えに使った行は、そう名乗る
    must(r.見出しの出典 === r.SOURCE.meiji,
      `豊洲の答えは明治期から出るはず: ${r.見出しの出典}`);
    must(r.明治期の行.endsWith(r.READ.出どころ) && r.ans.includes(明治期の名),
      `答えに使った行が、答えの出どころだと言っていない: ${r.明治期の行}`);
    must(r.いまの地形の行 === r.区分名 + r.READ.地形, `いまの地形の行に、区分名が無い: ${r.いまの地形の行}`);
    // ⚠ **5**: 凡例の「（ここ）」は残す（⚠ 地図を読むために要る。Owner 決定 2）
    must(/（ここ）/.test(r.凡例), `凡例から「（ここ）」が消えた: ${r.凡例}`);
    return `区分名「${r.区分名}」は ${枠[0]} だけ・why は「${r.いまの地形の行}」「${r.明治期の行}」`;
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
    await 待つ(page, () => !document.getElementById("groundSec")?.hidden, "地盤の節");
    await 待つ(page, () => document.querySelectorAll(".ground__bar").length > 0, "見込みの帯");
    const r = await page.evaluate(() => {
      const secs = [...document.querySelectorAll("section.sec")].filter((s) => !s.hidden);
      const 印 = secs.map((s) => {
        const svg = s.querySelector("h2 .sec__icon");
        return { id: s.id, 形: svg ? svg.innerHTML.replace(/\s+/g, "") : null };
      });
      const sc = document.querySelector(".scale");
      const 増幅率 = parseFloat([...document.querySelectorAll(".why__v")]
        .map((e) => e.textContent.trim()).find((t) => /^\d+(\.\d+)?$/.test(t)) ?? "NaN");
      return {
        印,
        目盛: sc ? Number(sc.style.getPropertyValue("--p")) : null,
        基準: sc ? Number(sc.style.getPropertyValue("--base")) : null,
        増幅率,
        物差し: [...document.querySelectorAll(".scale__note")].map((e) => e.textContent.trim()),
        帯: [...document.querySelectorAll(".ground__bar")].map((e) => Number(e.style.getPropertyValue("--p"))),
        値: [...document.querySelectorAll(".ground__v")].map((e) => e.textContent.trim()),
        W: window.KonjakuAnswer ? window.KonjakuAnswer.GROUND : null,
      };
    });
    must(r.W !== null, "KonjakuAnswer が読み込まれていない（⚠ この検査が何も見ていない）");
    // ⚠ **印は、⚠ 見えている節すべてに在る**
    const 印なし = r.印.filter((x) => !x.形).map((x) => x.id);
    must(印なし.length === 0, `印の無い節がある: ${印なし.join(" / ")}`);
    // ⚠ **形が節ごとに違う。**⚠ **同じ形を配ると、⚠ 節の識別には効かない**（在るだけになる）
    const 形 = r.印.map((x) => x.形);
    must(new Set(形).size === 形.length,
      `印の形が重なっている（${形.length} 節に ${new Set(形).size} 種類）`);
    // ⚠ **目盛りの長さが、⚠ 値と合っている**（端は 3.0・基準は 1.0）
    must(Number.isFinite(r.増幅率), "増幅率の数字が画面に出ていない");
    must(Math.abs(r.目盛 - r.増幅率 / 3) < 0.001,
      `目盛りの長さが値と合っていない: --p=${r.目盛} ／ 増幅率 ${r.増幅率}`);
    must(Math.abs(r.基準 - 1 / 3) < 0.001, `基準（1.0）の位置がずれている: --base=${r.基準}`);
    // ⚠ **物差しの字は製品から借りる**（⚠ 検査に書き写さない）
    must(r.物差し.includes(r.W.増幅率の物差し),
      `増幅率の物差しが出ていない: ${JSON.stringify(r.物差し)}`);
    // ⚠ **帯の長さは確率そのもの。**⚠ **震度が上がるほど下がる**（逆なら、図が嘘をついている）
    must(r.帯.length === r.値.length && r.帯.length >= 2,
      `帯と値の数が合わない: 帯 ${r.帯.length} ／ 値 ${r.値.length}`);
    for (let i = 1; i < r.帯.length; i++)
      must(r.帯[i] <= r.帯[i - 1] + 1e-9,
        `帯が震度の順に下がっていない: ${r.帯.join(" > ")}`);
    for (const p of r.帯) must(p >= 0 && p <= 1, `帯の長さが 0〜1 の外: ${p}`);
    return `印 ${形.length} 種・目盛り ${r.増幅率}/3・帯 ${r.帯.map((x) => x.toFixed(2)).join(",")}`;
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
    await 待つ(page, () => !!document.getElementById("hazard"), "ハザードマップへの道");
    const r = await page.evaluate(() => {
      const a = document.getElementById("hazard");
      const b = a.getBoundingClientRect();
      const sec = document.getElementById("groundSec");
      const A = window.KonjakuAnswer;
      const arg = window.KonjakuPlaceArg.readPlace(new URLSearchParams(location.search));
      return {
        href: a.getAttribute("href"), target: a.target, rel: a.rel,
        w: Math.round(b.width), h: Math.round(b.height),
        節の中: sec.contains(a), 末尾: sec.lastElementChild === a,
        見出し: a.querySelector(".hazard__k")?.textContent.trim(),
        添え: a.querySelector(".hazard__v")?.textContent.trim(),
        H: A ? { 見る: A.HAZARD.見る, 添え: A.HAZARD.添え,
                 期待: arg.state === "ok" ? A.HAZARD.url(arg.point) : null } : null,
        // ⚠ **こちらから相手へ出していない**（⚠ 出していたら、⚠ 判定していることになる）
        出した: performance.getEntriesByType("resource")
          .filter((x) => x.name.includes("disaportal")).length,
      };
    });
    must(r.H !== null, "KonjakuAnswer が読み込まれていない（⚠ この検査が何も見ていない）");
    must(r.節の中 && r.末尾, "地盤と揺れの節の末尾に置かれていない");
    // ⚠ **渡す先は、⚠ 製品が組み立てたものと同じ**（⚠ 検査に URL を書き写さない）
    must(r.H.期待 !== null, "場所が読めていない（⚠ この検査が何も見ていない）");
    must(r.href === r.H.期待, `渡す先が、いま見ている場所と違う: ${r.href}`);
    must(/^https:\/\/disaportal\.gsi\.go\.jp\//.test(r.href), `相手が公式ではない: ${r.href}`);
    // ⚠ **こちらでは判定しない**（⚠ 実行時に 1 本も出さない）
    must(r.出した === 0, `ハザードマップへ ${r.出した} 本出している（⚠ 判定していることになる）`);
    // ⚠ **押せる**（⚠ 新しい窓で開く。⚠ 44px を割らない）
    must(r.target === "_blank" && /noopener/.test(r.rel),
      `新しい窓の開き方が違う: target=${r.target} rel=${r.rel}`);
    must(r.w >= 44 && r.h >= 44, `導線が 44px を割っている: ${r.w}x${r.h}`);
    // ⚠ **字は製品から借りる**（⚠ 書き写さない）
    must(r.見出し === r.H.見る, `字が違う: ${r.見出し}`);
    must(r.添え === r.H.添え, `断りが出ていない: ${r.添え}`);
    return `${r.w}x${r.h}・${r.href}・外へ ${r.出した} 本`;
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
    await ひらく(page);
    await なぜを開く(page);
    await page.waitForTimeout(400);
    const r = await page.evaluate(() => {
      const 秒 = (s) => (s || "0s").split(",").map((x) => parseFloat(x) || 0);
      const 動く = [];
      let 見た = 0;
      for (const e of document.querySelectorAll("*")) {
        if (!e.checkVisibility()) continue;
        見た++;
        const cs = getComputedStyle(e);
        const t = Math.max(...秒(cs.transitionDuration), ...秒(cs.transitionDelay));
        const a = Math.max(...秒(cs.animationDuration));
        if (t > 0 || a > 0 || cs.scrollBehavior === "smooth")
          動く.push(`${e.tagName}${e.id ? "#" + e.id : ""} t=${t} a=${a} scroll=${cs.scrollBehavior}`);
      }
      return { 見た, 動く };
    });
    must(!r.動く.length,
      `動きを止めている人の設定なのに、動くものがある: ${r.動く.slice(0, 4).join(" / ")}`);
    return `見えている ${r.見た} 要素・動くもの 0`;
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
    const 撮る = (sel) => page.evaluate((s) => {
      const e = document.querySelector(s);
      const 中 = e.querySelector(".era__y") ?? e;
      return { 字: e.textContent.trim(), pressed: e.getAttribute("aria-pressed"),
               太さ: getComputedStyle(中).fontWeight };
    }, sel);

    const 保存前 = await 撮る("#save");
    await page.locator("#save").click();
    await 待つ(page,
      () => document.getElementById("save").getAttribute("aria-pressed") === "true", "保存ずみ");
    const 保存後 = await 撮る("#save");
    must(保存前.字 !== 保存後.字 || 保存前.pressed !== 保存後.pressed,
      `保存の状態が、色と位置だけで表されている（字も aria-* も変わらない）`);
    must(保存前.字 !== 保存後.字,
      `保存の状態が、字では分からない（${保存前.字} → ${保存後.字}）`);

    await 写真へ(page);   // 1 つめは、もう選ばれている
    const 年代前 = await 撮る(".era:nth-child(2)");
    await page.locator(".era").nth(1).click();
    await 出たら(page, () => document.querySelector(".era:nth-child(2)").getAttribute("aria-pressed") === "true");
    const 年代後 = await 撮る(".era:nth-child(2)");
    // ⚠ **年代は、⚠ いま aria-pressed だけで表している。**⚠ **字は変わらない。**
    //   ⚠ **`ui-ux-review` §3 は「字か aria-* も」なので、⚠ これは満たしている。**
    //   ⚠ **満たしているところで止める。**⚠ **ここで「字も変えろ」と足すと、
    //     ⚠ 決めていない主張を検査が固定する**（`CLAUDE.md` §9）。
    must(年代前.pressed !== 年代後.pressed,
      `年代の状態が、色と位置だけで表されている（aria-pressed が変わらない）`);
    // ⚠ **目でも、⚠ 色を落として残るものが要る。**⚠ **字の太さがそれ**（⚠ 400 → 700）。
    //   ⚠ **枠の太さは変わらない**（⚠ 1px のまま。⚠ 変わるのは枠の色）。
    must(年代前.太さ !== 年代後.太さ,
      `年代の状態が、色でしか変わらない（字の太さが ${年代前.太さ} のまま）`);

    const なぜ = await page.evaluate(() => {
      const d = document.getElementById("why"), s = d.querySelector("summary");
      const 前 = getComputedStyle(s, "::after").content;
      d.open = !d.open;
      const 後 = getComputedStyle(s, "::after").content;
      d.open = !d.open;
      return { 前, 後 };
    });
    must(なぜ.前 !== なぜ.後,
      `開いているかが、色と位置だけで表されている（印が変わらない: ${なぜ.前}）`);
    return `保存「${保存前.字}」→「${保存後.字}」・年代 aria-pressed ${年代前.pressed}→${年代後.pressed}・なぜ ${なぜ.前}→${なぜ.後}`;
  },
});

CASES.push({
  // ⚠ **`docs/adr/0048` の 3（⚠ URL で手渡す）の、⚠ いちばん小さいぶん。**
  //   ⚠ **URL には元から座標が入る**（`?ll=`）。⚠ **読む口も書く口も `place-arg.js` の 1 か所。**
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
    await 待つ(page, () => !document.getElementById("share").hidden, "この場所を共有"); await ひらく(page);
    const 的 = await page.evaluate(() => {
      const b = document.getElementById("share").getBoundingClientRect();
      return { w: Math.round(b.width), h: Math.round(b.height) };
    });
    must(的.w >= 44 && 的.h >= 44, `送るの的が 44×44 を割っている: ${的.w}x${的.h}`);

    // ⚠ **いま見ている場所が入ること。**⚠ **開いたときの URL をそのまま返さない**
    const 前の先 = await page.locator("#deepLink").getAttribute("href");
    await page.locator("#tall").click();   // 説明を下ろして、地図を引く
    await page.mouse.move(180, 300);
    await page.mouse.down();
    await page.mouse.move(130, 250, { steps: 6 });
    await page.mouse.up();
    await 出たら(page, (前) => { const a = document.getElementById("deepLink"); return !a.hidden && a.getAttribute("href") !== 前; }, 前の先);
    await waitAnswer(page);
    await ひらく(page);
    // ⚠ **中身は写した字で見る**（⚠ 端末の共有の口はブラウザでは開かない）
    await page.evaluate(() => navigator.clipboard.writeText("x"));
    await page.locator("#share").click();
    await page.waitForTimeout(600);
    const 後 = await page.evaluate(async () => ({
      字: document.getElementById("shareText").textContent.trim(),
      写した: await navigator.clipboard.readText().catch(() => null),
    }));
    must(後.写した, "リンクを写せなかった（⚠ 検査の権限か、⚠ 実装の不具合）");
    must(/[?&]ll=/.test(後.写した), `リンクに場所が入っていない: ${後.写した}`);
    // ⚠ **いま見ている場所が入ること。**⚠ **開いたときの URL をそのまま返していないか。**
    //   ⚠ **実際に踏んだ**（2026-08-29）: ⚠ **`location.search` をそのまま返す形に壊しても
    //     ⚠ 素通りした。**⚠ **「ll= が在る」だけでは、⚠ 動かした結果が入っているとは言えない。**
    const 開いたとき = new URLSearchParams(TOYOSU).get("ll");
    const 送った先 = new URLSearchParams(後.写した.split("?")[1] ?? "").get("ll");
    must(送った先 && 送った先 !== 開いたとき,
      `地図を動かしたのに、⚠ 開いたときの場所を送っている（${開いたとき} → ${送った先}）`);
    // ⚠ **年代は送らない**
    must(!/[?&]era=/.test(後.写した), `リンクに年代が入っている（⚠ 送るのは場所だけ）: ${後.写した}`);
    // ⚠ **空の指定を配らない**（⚠ 受け取った人に壊れた URL に見える）
    must(!/[?&]q=(&|$)/.test(後.写した), `リンクに空の指定が入っている: ${後.写した}`);
    // ⚠ **押したあとに何が起きたかを字で言う**
    must(後.字 !== "この場所を共有", `押したのに、字が変わらない（⚠ 何が起きたか分からない）: ${後.字}`);

    // ⚠ **開くと、⚠ 同じ場所に戻ること**（⚠ ここまで見ないと「送れた」と言えない）
    const 送った = 後.写した.replace(/^https?:\/\/[^/]+/, "");
    await page.goto(NEXT_BASE + 送った, { waitUntil: "domcontentloaded" });
    await waitAnswer(page);
    const 戻り = await page.evaluate(() =>
      new URLSearchParams(location.search).get("ll"));
    must(戻り === 送った先, `送ったリンクを開いても、同じ場所にならない（${送った先} → ${戻り}）`);
    return `的 ${的.w}x${的.h}・「${後.字}」・${開いたとき} → ${送った先}`;
  },
});

// 受け取ったあとの 1 行。足した数と、もう在った数を言い、狭い幅と大きい字でも切らない。
for (const [足, 同, 字] of [[2, 3, "2 件を足しました。3 件は、もう保存してありました。"], [0, 3, "3 件とも、もう保存してありました。"]])
  for (const [幅, 倍] of [[320, 1], [390, 1], [320, 2], [390, 2]]) CASES.push({
    name: `受け取ったあとの 1 行が、切れずに読める（足した ${足}・在った ${同}・${幅}px${倍 > 1 ? "・字 200%" : ""}）`,
    path: `/saved?added=${足}&same=${同}`, origin: NEXT_BASE, viewport: { width: 幅, height: 740 },
    async check(page) {
      if (倍 > 1) await page.addStyleTag({ content: `:root{font-size:${16 * 倍}px}` });
      await 待つ(page, () => document.getElementById("listSaid").checkVisibility(), "何件足したかの 1 行");
      const r = await page.evaluate(() => { const e = document.getElementById("listSaid"), 箱 = e.getBoundingClientRect();
        return { 字: e.textContent, 欠け: Math.max(e.scrollWidth - e.clientWidth, e.scrollHeight - e.clientHeight), 左: 箱.left, 右: 箱.right,
          横: document.documentElement.scrollWidth - innerWidth }; });
      must(r.字 === 字, `字が違う: ${r.字}`);
      must(r.欠け <= 1 && r.左 >= 0 && r.右 <= 幅 && r.横 <= 0, `字が切れたか、はみ出した: ${JSON.stringify(r)}`);
      return `「${r.字}」`;
    },
  });

CASES.push({
  name: "「くわしく」と「この場所を共有」は、板を上げたときだけ、どの見かたでも同じ並びで出る",
  path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport: SP,
  async check(page) {
    await waitAnswer(page);
    const 見た = [];
    for (const m of ["map", "land", "meiji", "near"]) {
      await page.locator(`#modes [data-mode="${m}"]`).click();
      await page.waitForFunction((m) => document.getElementById("app").dataset.mode === m, m, { timeout: 5000 });
      if (await page.evaluate(() => document.getElementById("app").dataset.tall === "more")) await page.locator("#close").click();
      must(!await page.locator("#share").isVisible(), `${m}: 低い板に「この場所を共有」が出ている`);
      await ひらく(page);
      const r = await page.evaluate(() => {
        const 箱 = (i) => document.getElementById(i).getBoundingClientRect();
        const 深 = 箱("deepLink"), 送 = 箱("share"), 閉 = 箱("close"), 答 = 箱("gloss");
        return { 段: Math.abs(深.top - 送.top), 幅: Math.abs(深.width - 送.width), 順: 送.left - 深.right, 下: 深.top - 答.bottom, 閉: 答.top - 閉.bottom, 右: innerWidth - 閉.right };
      });
      must(r.段 <= 1 && r.幅 <= 1 && r.順 > 0 && r.下 >= 0 && r.閉 >= -1 && r.右 <= 16, `${m}: 並びが違う: ${JSON.stringify(r)}`);
      見た.push(m);
    }
    return 見た.join("・");
  },
});

// 狭い幅には「なぜそう言える？」が無い。読めなかったことと、明治期の地図に色が無いことは、答えの下で言う。
for (const [名, ll, 手, 理由, isStuck] of [
  ["明治期の地図に色が無い", "ll=35.6717,139.7965", null, "noClass"],
  ["明治期の地図を読めない", TOYOSU, (r) => r.abort(), "unreachable"],
  ["明治期の地図が、いつまでも来ない", TOYOSU, () => {}, "unreachable", true],
]) CASES.push({
  name: `スマホの地図は、根拠の表を出さず、答えの下で言う（${名}）`,
  path: `/?${ll}`, origin: NEXT_BASE, viewport: SP,
  async setup(page) {
    if (isStuck) await holdTimeouts(page);
    if (手) await page.route("**://cyberjapandata.gsi.go.jp/xyz/swale/**", 手);
  },
  async check(page) {
    if (isStuck) await expireTimeouts(page, (url) => url.includes("/xyz/swale/"), 8000);   // 決めた上限は 8 秒
    await waitAnswer(page); await ひらく(page);
    const 要る = await page.evaluate((k) => KonjakuAnswer.meijiNone(k, KonjakuAnswer.SOURCE.meiji), 理由);
    await 待つ(page, () => document.getElementById("glossNote").checkVisibility(), "答えの下の断り");
    const r = await page.evaluate(() => ({ 断り: document.getElementById("glossNote").textContent, なぜ: document.getElementById("why").checkVisibility(), 字: document.getElementById("app").innerText }));
    must(要る && r.断り === 要る, `答えの下で「${要る}」と言わない: ${r.断り}`);
    must(!r.なぜ && !/なぜそう言える/.test(r.字), "スマホの地図に、根拠の表が残っている");
    // 広げて PC の形になったら、表が出る
    await page.setViewportSize({ width: 1440, height: 950 });
    await 待つ(page, () => document.querySelector(".why__sum").checkVisibility(), "広げたあとの「なぜそう言える？」");
    await なぜを開く(page);
    await 待つ(page, () => document.getElementById("name").checkVisibility(), "広げたあとの、いまの地形");
    return `「${r.断り}」`;
  },
});

// 最後の行に 1〜2 字だけ残さない。答え、読み物の見出し、「近く」の一覧で見る。
for (const 幅 of [320, 390]) for (const [所, ll] of [["豊洲", TOYOSU], ["金沢", "ll=36.5613,136.6563"]]) CASES.push({
  name: `最後の行が 1〜2 字だけにならない（${所}・${幅}px）`,
  path: `/?${ll}`, origin: NEXT_BASE, viewport: { width: 幅, height: 740 },
  async check(page) {
    let 見た = 0;
    const 測る = async (何, 選ぶ) => {
      const 列 = await page.evaluate((選ぶ) => [...document.querySelectorAll(選ぶ)].filter((e) => e.checkVisibility() && e.textContent.trim()).map((e) => {
        const 行 = new Map(), w = document.createTreeWalker(e, NodeFilter.SHOW_TEXT), q = document.createRange();
        for (let n; (n = w.nextNode());) for (let i = 0; i < n.length; i++) {
          if (!n.data[i].trim()) continue;
          q.setStart(n, i); q.setEnd(n, i + 1);
          const y = Math.round(q.getBoundingClientRect().bottom); 行.set(y, (行.get(y) ?? "") + n.data[i]);
        }
        const 並 = [...行].sort((a, b) => a[0] - b[0]).map(([, t]) => t);
        return { 字: e.textContent.trim(), 行: 並.length, 終: 並.at(-1) };
      }), 選ぶ);
      must(列.length, `${何}: 見る字が無い`);
      見た += 列.length;
      for (const l of 列) must(l.行 === 1 || [...l.終].length > 2, `${何}: 最後の行が「${l.終}」だけ（${l.字}）`);
    };
    await waitAnswer(page); await ひらく(page); await 測る("答え", ".ans, .sub, .note");
    await 席を押す(page, "near", "近く"); await ひらく(page);
    await 待つ(page, () => document.querySelector(".near-list__name")?.checkVisibility(), "「近く」の一覧");
    await 測る("「近く」の一覧", ".near-list__name, .near-list__note");
    await page.goto(`${NEXT_BASE}/deep?${ll}`, { waitUntil: "domcontentloaded" });
    await 待つ(page, () => (document.getElementById("gloss")?.textContent ?? "").trim().length > 2 && !document.getElementById("gloss").textContent.includes("調べて"), "読み物の答え");
    await 測る("読み物", ".ans, .ans__sub, .note");
    return `${見た} か所`;
  },
});

// 「この場所を共有」で写せなかったときの字は長い。狭い幅と、大きい字でも切らない（切れると、写せたのかが分からない）。
for (const [幅, 倍] of [[320, 1], [390, 1], [320, 2], [390, 2]]) CASES.push({
  name: `「この場所を共有」で写せなかったと言う字が、切れず、はみ出さない（${幅}px${倍 > 1 ? "・字 200%" : ""}）`,
  path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport: { width: 幅, height: 740 },
  setup: (page) => page.addInitScript(() => {
    Object.defineProperty(navigator, "share", { value: undefined, configurable: true });
    Object.defineProperty(navigator, "clipboard", { value: { writeText: async () => { throw new Error("写せない（わざと）"); } }, configurable: true });
  }),
  async check(page) {
    if (倍 > 1) {   // ブラウザの設定で大きくする。:root の字だけ替えると、背の低い画面の CSS（max-height の rem）が効かない
      await (await page.context().newCDPSession(page)).send("Page.setFontSizes", { fontSizes: { standard: 16 * 倍, fixed: 13 * 倍 } });
      await page.reload();
      must(await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).fontSize)) === 16 * 倍, "字が大きくなっていない");
    }
    await waitAnswer(page);
    await ひらく(page);
    const 段 = () => page.evaluate(() => { const r = document.createRange(); r.selectNodeContents(document.getElementById("shareText")); return new Set([...r.getClientRects()].map((x) => Math.round(x.top))).size; });
    must(await 段() === 1, "押す前の「この場所を共有」が、1 行に収まっていない");
    await page.locator("#share").click();
    await 待つ(page, () => document.getElementById("shareText").textContent === KonjakuAnswer.COPY.だめ, "写せなかったと言う");
    const r = await page.evaluate(() => {
      const t = document.getElementById("shareText"), b = document.getElementById("share"), 箱 = b.getBoundingClientRect();
      const 隣 = document.getElementById("deepLink").getBoundingClientRect();
      return { 欠け: Math.max(t.scrollWidth - t.clientWidth, t.scrollHeight - t.clientHeight, b.scrollWidth - b.clientWidth), 左: 箱.left, 右: 箱.right, 高: 箱.height,
        重なり: 隣.top < 箱.bottom - 1 && 箱.top < 隣.bottom - 1 ? 隣.right - 箱.left : 0, 横: document.documentElement.scrollWidth - innerWidth };
    });
    must(r.欠け <= 1 && r.左 >= 0 && r.右 <= 幅 && r.高 >= 44 && r.重なり <= 1 && r.横 <= 0, `字が切れたか、はみ出した: ${JSON.stringify(r)}`);
    return `幅 ${Math.round(r.右 - r.左)}・高さ ${Math.round(r.高)}・${await 段()} 行`;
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
    globalThis.__渡した = null;
    Object.defineProperty(navigator, "share", {
      configurable: true,
      value: async (d) => { globalThis.__渡した = d; },
    });
  }),
  async check(page) {
    await waitAnswer(page);
    // ⚠ **答えが出てから押す**（⚠ 判定が出ていない場所では、⚠ そもそも押せる形にしていない）。
    await 待つ(page, () => !document.getElementById("share").hidden, "この場所を共有");
    // ⚠ **板が落ち着くまで待つ**（⚠ 明治期の往復が残っているうちは、⚠ 見出しが差し替わる）。
    await waitEras(page); await ひらく(page);
    await page.locator("#share").click();
    await 待つ(page, () => globalThis.__渡した, "共有シートへ渡すもの");
    const 渡した = await page.evaluate(() => globalThis.__渡した);
    const キー = Object.keys(渡した).sort().join(",");
    must(キー === "url", `URL 以外も渡している（${キー}）。⚠ 貼ったときに 1 本につながる`);
    must(/[?&]ll=/.test(渡した.url ?? ""),
      `渡したものに場所が入っていない: ${String(渡した.url).slice(0, 60)}`);
    // ⚠ **地名を入れない**（⚠ 共有シートの先に地名が残る。⚠ `docs/adr/0008` の主旨）
    must(!/豊洲/.test(渡した.url), `渡した URL に地名が入っている: ${渡した.url.slice(0, 60)}`);
    // ⚠ **共有から来たことが読めるように、⚠ 印が付いていること**（2026-10-10。`docs/adr/0116`）。
    //   ⚠ **実測（2026-10-09）**: ⚠ **共有を押した 10 件に対し、⚠ 場所つき URL で始まった訪問 13 件のうち
    //     ⚠ 12 件が `direct`。**⚠ **印が無いと、⚠ 共有が効いたかを読めない。**
    //   ⚠ **自分の別の端末へ渡す handoff には付けない**（⚠ あれは共有ではない。`public/saved-page.js`）。
    must(/[?&]from=share\b/.test(渡した.url ?? ""),
      `渡した URL に共有の印が無い: ${String(渡した.url).slice(0, 80)}`);
    return `渡したのは ${キー} だけ（${渡した.url.length} 文字・共有の印つき）`;
  },
});

// ⚠ **広い幅（帰宅後）**。⚠ **`docs/adr/0048` は「散歩＝スマホ、⚠ 家＝PC＝掘る」と分けている。**
//   ⚠ **実測（2026-08-29・1280×950）**: ⚠ **スマホの形が横に伸びているだけだった。**
//     ⚠ 答えの 1 文が 1238px 幅の 1 行 ／ ⚠ 年代が 1 つ 173px ／ ⚠ 右側の空きが 8px。
const PC = { width: 1440, height: 950 };

// リンクで渡す道は、「別の端末に共有」を押すと出る板に、合言葉と並んでいる。
//   板を出したまま同じ画面を開き直すと、板は出たまま（saved-page.js）。そのときは、押さずに使う。
async function リンクの道を開く(page) {
  if (!await page.locator("#code").isVisible()) await page.locator("#crossDev").click();
  await 待つ(page, () => document.getElementById("handOut").checkVisibility(), "リンクを送るボタン");
}

CASES.push({
  // 左に板、残りは全部地図（2026-12-30。Owner が形を決めた）。板の幅は、1024 から 400、700 から 320。
  //   前は真ん中の柱を地図に重ねていて、選んだ場所のすぐ南が隠れた。
  //   押すものを画面の左右に散らさない（2026-08-29 に 3 列にして「操作しづらい」が出た）のは、いまも同じ。
  name: "広い幅では、押すものが左の板にまとまり、板も出典も、地図の真ん中の「ここ」に掛からない",
  path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport: PC,
  async check(page) {
    await waitAnswer(page); await waitEras(page);
    await 待つ(page, () => !document.getElementById("share").hidden, "判定");
    await page.locator("#save").click();
    await 出たら(page, () => document.getElementById("save").getAttribute("aria-pressed") === "true");
    const 出 = [];
    for (const [幅, 高, 板幅, 倍 = 1] of [[1440, 950, 400], [1024, 768, 400], [1023, 768, 320], [700, 900, 320], [1280, 360, 400], [844, 390, 320], [1280, 800, 400, 2], [700, 900, 320, 2]]) {
      const 名 = `${幅}×${高}・字 ${倍 * 100}%`;
      await page.setViewportSize({ width: 幅, height: 高 });
      await page.evaluate((倍) => { document.documentElement.style.fontSize = `${倍 * 100}%`; }, 倍);
      await 待つ(page, () => {
        const 器 = document.getElementById("map").getBoundingClientRect(), 印 = document.querySelector("#map .me").getBoundingClientRect();
        return Math.abs(印.top + 印.height / 2 - 器.top - 器.height / 2) <= 1 && Math.abs(印.left + 印.width / 2 - 器.left - 器.width / 2) <= 1;
      }, `${名}: 「ここ」が、地図の見えている所の真ん中に在る形`);
      const r = await page.evaluate(() => {
        const 箱 = (s) => { const b = document.querySelector(s).getBoundingClientRect(); return { 左: b.left, 上: b.top, 右: b.right, 下: b.bottom }; };
        const 押せる = [...document.querySelectorAll("button, a, summary, input")].filter((e) => e.checkVisibility() && !e.closest(".brand, .attrib"));
        // 背の低い画面では、見かたのボタンごと送る外の器が、見える板（送れば全部読めることは、次の検査が見る）
        const 出典 = 箱(".attrib"), 中 = document.elementFromPoint((出典.左 + 出典.右) / 2, (出典.上 + 出典.下) / 2);
        return { 地図: 箱("#map"), 帯: 箱(".brand"), 板: 箱(getComputedStyle(document.getElementById("card")).overflowY === "visible" ? "#bottom" : "#card"), 検索: 箱("#bar"), 出典, 札: 箱(".me-label"), 印: 箱(".me"),
          数: 押せる.length, 外: 押せる.filter((e) => { const b = e.getBoundingClientRect(); return b.left < 0 || b.right > document.getElementById("map").getBoundingClientRect().left; }).map((e) => e.id || e.className),
          出典が見える: !!中?.closest(".attrib"), 画面: [innerWidth, innerHeight], 横: document.documentElement.scrollWidth - innerWidth };
      });
      must(r.地図.左 === 板幅 && r.地図.右 === 幅 && r.地図.上 === r.帯.下 && r.地図.下 === 高, `${名}: 地図が、板と帯の残り全部でない: ${JSON.stringify(r.地図)}`);
      must(r.数 >= 6 && !r.外.length, `${名}: 押すものが、左の板の外に在る（${r.数} 個のうち ${r.外.join("・")}）`);
      must(r.板.左 >= 0 && r.板.右 <= 板幅 && r.板.上 >= r.検索.下 && r.板.下 <= 高 && r.板.下 - r.板.上 > 80, `${名}: 答えの板が、検索の下から画面の下までに収まっていない: ${JSON.stringify(r.板)}`);
      must(r.出典が見える && r.出典.左 >= 板幅 && r.出典.右 <= 幅 && r.出典.下 <= 高 && r.出典.下 > 高 - 60 && r.出典.右 > 幅 - 60, `${名}: 出典が、地図の右下に見えていない: ${JSON.stringify(r.出典)}`);
      for (const 何 of ["札", "印"]) must(r[何].右 < r.出典.左 || r[何].下 < r.出典.上, `${名}: 出典が「ここ」に掛かっている`);
      must(r.横 <= 0, `${名}: 横に ${r.横}px あふれている`);
      出.push(`${名}: 板 ${板幅}`);
    }
    // 板の中を送っても、出典は動かない
    const 前 = (await page.locator(".attrib").boundingBox()).y;
    const 送れた = await page.locator("#card").evaluate((e) => { e.scrollTop = 200; return e.scrollTop; });
    must(送れた > 0, "板の中を送れない（この検査が何も見ていない）");
    must((await page.locator(".attrib").boundingBox()).y === 前, "板の中を送ると、出典も動く");
    return 出.join(" ／ ");
  },
});

CASES.push({
  name: "広い幅の 5 つの見かたは、検索のすぐ下に切れずに並び、色は「成り立ち」と「明治期」だけに付く",
  path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport: PC,
  async check(page) {
    await waitAnswer(page); await waitEras(page);
    const 塗り = () => page.evaluate(() => { const c = document.querySelector('[data-layer="paint"]');
      return c.getContext("2d").getImageData(0, 0, c.width, c.height).data.some((v, i) => i % 4 === 3 && v > 0); });
    must(await page.evaluate(() => document.getElementById("app").dataset.mode) === "map" && !await 塗り(), "初めの「地図」に、色が付いている");
    for (const [m, 名, 色] of [["land", "成り立ち", true], ["map", "地図", false], ["meiji", "明治期", true], ["near", "近く", false], ["photo", "写真", false], ["map", "地図", false]]) {
      await 席を押す(page, m, 名);
      if (色) await 待つ(page, () => document.querySelectorAll("#legend li").length > 0, `${名}の色の意味`); else await page.waitForTimeout(400);
      must(await 塗り() === 色 && await page.locator("#legend li i").first().isVisible() === 色, `「${名}」で、色か、その意味の出方が違う`);
    }
    const 出 = [];
    for (const [幅, 高, 倍] of [[1440, 950, 1], [1024, 768, 1], [1023, 768, 1], [700, 900, 1], [1280, 360, 1], [1280, 800, 2], [700, 900, 2]]) {
      const 名 = `${幅}×${高}・字 ${倍 * 100}%`;
      await page.setViewportSize({ width: 幅, height: 高 });
      await page.evaluate((倍) => { document.documentElement.style.fontSize = `${倍 * 100}%`; }, 倍);
      await page.waitForTimeout(300);
      const r = await page.evaluate(() => {
        const 箱 = (e) => e.getBoundingClientRect(), [欄, 並び, 板] = ["bar", "modes", "card"].map((id) => document.getElementById(id));
        const 席 = [...並び.querySelectorAll("[data-mode]")].filter((b) => b.checkVisibility());
        return { 名: 席.map((b) => b.textContent.trim()).join(), 段: new Set(席.map((b) => Math.round(箱(b).top))).size,
          悪い: 席.filter((b) => { const q = document.createRange(); q.selectNodeContents(b.querySelector("span")); const 字 = q.getBoundingClientRect(), s = 箱(b);
            return s.width < 44 || s.height < 44 || 字.left < s.left || 字.right > s.right || s.left < 0 || s.right > 箱(document.getElementById("map")).left; }).map((b) => b.textContent.trim()),
          見える順: 箱(欄).bottom <= 箱(並び).top && 箱(並び).bottom <= 箱(板).top + 1,
          押す順: [[欄, 並び], [並び, 板]].every(([a, b]) => a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) };
      });
      must(r.名 === "地図,成り立ち,明治期,写真,近く" && !r.悪い.length, `${名}: 席が違うか、切れるか、44px を割る: ${JSON.stringify(r)}`);
      must(r.見える順 && r.押す順, `${名}: 検索・見かた・中身の順でない: ${JSON.stringify(r)}`);
      出.push(`${名}: ${r.段} 段`);
    }
    // 狭い幅へ替えると下の帯になり、選んでいた見かたは残る
    await 席を押す(page, "land", "成り立ち");
    await page.evaluate(() => { document.documentElement.style.fontSize = ""; });
    await page.setViewportSize(SP);
    await 待つ(page, () => { const m = document.getElementById("modes"); return getComputedStyle(m).position === "fixed" && !!(document.getElementById("card").compareDocumentPosition(m) & Node.DOCUMENT_POSITION_FOLLOWING); }, "狭い幅の下の帯");
    must(await page.evaluate(() => document.getElementById("app").dataset.mode) === "land", "幅を替えたら、選んでいた見かたが消えた");
    return 出.join(" ／ ");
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
    await 待つ(page, () => !document.getElementById("save").hidden && !document.getElementById("share").hidden, "3 つのボタン");
    const 出 = [];
    for (const [幅, 高, 倍, 段] of [[1440, 950, 1, 1], [1024, 768, 1, 1], [1023, 768, 1, 1], [700, 900, 1, 1], [1280, 360, 1, 1], [844, 390, 1, 1], [1280, 800, 2, 2], [700, 900, 2, 2], [844, 390, 2, 1]]) {
      const 名 = `${幅}×${高}・字 ${倍 * 100}%`;
      await page.setViewportSize({ width: 幅, height: 高 });
      await page.evaluate((倍) => { document.documentElement.style.fontSize = `${倍 * 100}%`; }, 倍);
      for (const [m, 見] of [["map", "地図"], ["land", "成り立ち"], ["meiji", "明治期"], ["photo", "写真"], ["near", "近く"]]) {
        await 席を押す(page, m, 見);
        await skipTime(page, 300);
        const r = await page.evaluate(() => {
          const 板 = document.getElementById("card"), 行 = document.querySelector(".act__row"), 箱 = (e) => e.getBoundingClientRect();
          const 押す = ["save", "deepLink", "share"].map((id) => document.getElementById(id)), 悪い = [], 所 = [];
          // 中身の終わり。畳んだ器や、外に出ている物は数えない
          const 終わり = () => Math.max(...[...板.querySelectorAll(".head, .edge, #legend li, .fold > *")].filter((e) => e.checkVisibility() && 箱(e).height).map((e) => 箱(e).bottom));
          const 送る = (y) => { for (const e of [板, 板.parentNode]) e.scrollTop = y; };   // 背の低い画面では、外の器ごと送る
          for (const y of [0, 1e6]) { 送る(y); 所.push(Math.round(箱(行).bottom)); }
          const すき間 = 箱(行).top - 終わり();
          for (const b of 押す) {
            const q = 箱(b), 上 = document.elementFromPoint(q.left + q.width / 2, q.top + q.height / 2);
            if (q.height < 44 || q.width < 44 || q.left < 箱(板).left || q.right > 箱(板).right || b.scrollWidth > b.clientWidth + 1 || !b.contains(上)) 悪い.push(b.textContent.trim());
          }
          // 送らなくても、答えの 1 行めが、検索欄と 3 つのボタンのあいだに見える
          送る(0);
          const 答え = document.getElementById("gloss");
          const 一行 = parseFloat(getComputedStyle(答え).lineHeight), 見える = Math.min(箱(答え).bottom, 箱(行).top) - Math.max(箱(答え).top, 箱(板.parentNode).top);
          return { 悪い, 所, 下: Math.round(箱(板.parentNode).bottom), すき間, 一行, 見える, 横: 板.scrollWidth - 板.clientWidth,
            段: new Set(押す.map((b) => Math.round(箱(b).top))).size, 行数: (() => { const t = document.getElementById("shareText"); return Math.round(箱(t).height / parseFloat(getComputedStyle(t).lineHeight)); })(), 幅: 押す.map((b) => Math.round(箱(b).width)) };
        });
        must(!r.悪い.length && r.横 <= 0, `${名}・${見}: 押せないか、切れる: ${JSON.stringify(r)}`);
        must(r.所.every((y) => y === r.下) && r.すき間 >= 8, `${名}・${見}: 板の下に留まらないか、中身とくっつく: ${JSON.stringify(r)}`);
        must(r.見える >= Math.floor(r.一行), `${名}・${見}: 答えが 1 行も見えない: ${JSON.stringify(r)}`);
        must(r.段 === 段 && r.行数 <= 2 && (倍 > 1 || Math.max(...r.幅) - Math.min(...r.幅) <= 1), `${名}・${見}: 同じ幅の 1 列（字が大きいときは、幅が違うか 2 段）でない: ${JSON.stringify(r)}`);
      }
      出.push(`${名}: ${段} 段`);
    }
    // 保存した直後の 1 行も、留めた所に出る
    await page.evaluate(() => { document.documentElement.style.fontSize = ""; }); await page.setViewportSize(PC);
    await page.locator("#save").click(); await waitForWrite(page);
    const 一行 = await page.locator("#did").boundingBox(), 保存 = await page.locator("#save").boundingBox();
    must(/保存しました/.test(await page.locator("#did").innerText()) && 一行.y + 一行.height <= 保存.y && 保存.y + 保存.height <= PC.height, `保存した直後の 1 行が、ボタンの上に出ない: ${JSON.stringify({ 一行, 保存 })}`);
    // 境目や色の一覧は、保存より遅れて届くことがある。中身が伸びても、1 行は動かない（前は、画面の外へ押し下げられた）
    await page.evaluate(() => { document.querySelector(".head").insertAdjacentHTML("afterend", '<p style="height:60rem"></p>'); });
    must(JSON.stringify(await page.locator("#did").boundingBox()) === JSON.stringify(一行), "中身が遅れて伸びると、保存した直後の 1 行が動く");
    // 字が大きくて 1 行が折れても、ボタンは切れず、幅も変わらない
    await page.locator("#save").click(); await waitForWrite(page);
    await page.setViewportSize({ width: 700, height: 900 }); await page.evaluate(() => { document.documentElement.style.fontSize = "200%"; });
    const buttons = () => page.evaluate(() => ["save", "deepLink", "share"].map((id) => { const b = document.getElementById(id); return { width: b.getBoundingClientRect().width, cut: b.scrollWidth > b.clientWidth + 1 }; }));
    const after = await buttons();
    must(/外しました.*元に戻す/.test(await page.locator("#did").innerText().then((t) => t.replace(/\s/g, ""))), "外した直後の 1 行が出ていない（この検査が何も見ていない）");
    await page.evaluate(() => document.getElementById("did").replaceChildren());
    must(!after.some((b) => b.cut) && JSON.stringify(after) === JSON.stringify(await buttons()), `外した直後の 1 行で、ボタンが切れるか、幅が変わる: ${JSON.stringify(after)}`);
    return 出.join(" ／ ");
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
    await 待つ(page, () => !document.getElementById("save").hidden && !document.getElementById("share").hidden, "3 つのボタン");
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
    for (const [mode, name] of [["land", "成り立ち"], ["meiji", "明治期"], ["photo", "写真"], ["near", "近く"], ["map", "地図"]]) { await 席を押す(page, mode, name); await page.waitForTimeout(300); await look(name); }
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
      await 待つ(page,
        () => (document.getElementById("gloss").textContent ?? "").trim().length > 2, "答え");
      await 出たら(page, () => document.querySelectorAll("#whySec .why__from").length >= 2);
      const r = await page.evaluate(() => ({
        場所: document.getElementById("place").textContent.trim(),
        答え: document.getElementById("gloss").textContent.trim(),
        区分: document.getElementById("term").textContent.trim(),
        節: [...document.querySelectorAll("#whySec .why__k")].map((e) => e.textContent.trim()),
        説明: document.querySelectorAll("#whySec .why__item").length,
        文: [...document.querySelectorAll("#whySec .why__v")].map((e) => e.textContent.trim()),
        // ⚠ **「なぜこうなった」の節だけを見る**（2026-09-02）。
        //   ⚠ **地盤と揺れの節も `.why__from` を使う**ので、⚠ 全体から拾うと混ざる。
        //   ⚠ **この検査が主張しているのは、⚠ 成り立ちと起こりうることの出どころ。**
        出どころ: [...document.querySelectorAll("#whySec .why__from")].map((e) => e.textContent.trim()),
        読む幅: Math.round(Math.max(...[...document.querySelectorAll("#doc p")].filter((e) => e.checkVisibility() && e.textContent.length > 60)
          .map((e) => e.getBoundingClientRect().width))),
        戻る先: document.getElementById("back").getAttribute("href"),
        横あふれ: document.documentElement.scrollWidth > document.documentElement.clientWidth,
      }));
      // ⚠ **深掘り画面も、⚠ トップと同じ規則**（2026-08-31。Owner 指示。`docs/adr/0075`）。
      //   ⚠ **前は、⚠ 同じ場所で 2 つの画面が別の答えを見出しにしていた。**
      await 答えが出ている(page, "深掘り");
      must(/旧水部/.test(r.区分), `区分名を名乗っていない: ${r.区分}`);
      must(r.節.length >= 2, `成り立ちと起こりうることが出ていない: ${r.節.join(" / ")}`);
      // ⚠ **原典の字がそのまま出ていること**（⚠ 要約していないこと）
      must(r.文.some((t) => t.includes("かつて海や湖")),
        `成り立ちが原典の字で出ていない: ${r.文[0]?.slice(0, 30)}`);
      must(r.文.some((t) => t.includes("液状化")),
        `起こりうることが原典の字で出ていない: ${r.文[1]?.slice(0, 30)}`);
      // ⚠ **誰の記述かを、⚠ 節ごとに名乗る**
      must(r.説明 >= 2 && r.出どころ.length === r.説明 && r.出どころ.every((t) => /国土地理院/.test(t)),
        `出どころを名乗っていない節がある: ${r.出どころ.join(" / ")}`);
      // ⚠ **節の下にあった 1 文（`#cite`）は消した**（2026-09-01。Owner 指示）。
      //   ⚠ **「成り立ちと、起こりうることは、国土地理院の記述をそのまま出しています」。**
      //   ⚠ **節ごとの `— 国土地理院` と同じことを、⚠ もう一度言っていた**（⚠ 責務の重複）。
      //   ⚠ **名乗りは消えていない。**⚠ **上の `出どころ` が節ごとに見ている。**
      //   ⚠ **「この画面が読んだ資料」の資料名も国土地理院を名乗る**（⚠ 静的検査 ⑯ が見ている）。
      // ⚠ **読む行の幅**（⚠ 読み物なので、⚠ 横いっぱいに伸ばさない）
      must(r.読む幅 < 700, `読む行が広すぎる（${r.読む幅}px）`);
      must(!r.横あふれ, "画面が横にあふれている");
      // ⚠ **戻る先に、⚠ いまの場所が入っていること**（⚠ 戻ったら別の場所、では困る）
      must(/[?&]ll=/.test(r.戻る先 ?? ""), `戻る先に場所が入っていない: ${r.戻る先}`);
      return `${r.節.length} 節・${r.文.map((t) => t.length).join("/")} 字・読む幅 ${r.読む幅}px`;
    },
  },

  {
    // ⚠ **場所が無いときと、⚠ 読み取れないときを分ける**（`place-arg.js` の 3 状態）。
    //   ⚠ **どちらも「その場所が存在しない」ではない。**
    name: "深掘り画面は、場所が無いときと読み取れないときを分ける",
    path: "/deep", origin: NEXT_BASE, viewport: PC,
    async check(page) {
      await 出たら(page, () => document.getElementById("gloss").textContent.trim());
      const 無し = await page.evaluate(() => ({
        答え: document.getElementById("gloss").textContent.trim(),
        節: document.getElementById("whySec").hidden,
      }));
      must(/選ばれていません/.test(無し.答え), `場所が無いときの言い方が違う: ${無し.答え}`);
      must(無し.節, "場所が無いのに、成り立ちの節が出ている");

      await page.goto(`${NEXT_BASE}/deep.html?ll=abc`, { waitUntil: "domcontentloaded" });
      await 出たら(page, () => document.getElementById("gloss").textContent.trim());
      const 読めない = await page.evaluate(() =>
        document.getElementById("gloss").textContent.trim());
      must(/読み取れませんでした/.test(読めない), `読み取れないときの言い方が違う: ${読めない}`);
      must(読めない !== 無し.答え, "場所が無いときと、読み取れないときが同じ字になっている");
      return `「${無し.答え}」／「${読めない}」`;
    },
  },

  {
    // ⚠ **押しても何も起きない導線を置かない**（`docs/adr/0026`）。
    //   ⚠ **深掘り画面へ行く道が無ければ、⚠ 作った意味が無い。**
    name: "散歩中の画面から、深掘り画面へ行ける",
    path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport: SP,
    async check(page) {
      await waitAnswer(page); await ひらく(page);
      const r = await page.evaluate(() => {
        const a = document.getElementById("deepLink");
        const b = a.getBoundingClientRect();
        return { 先: a.getAttribute("href"), 字: a.textContent.trim(),
                 w: Math.round(b.width), h: Math.round(b.height), 見える: a.checkVisibility() };
      });
      must(r.見える, "深掘りへの入口が見えない");
      must(r.h >= 44, `深掘りへの入口が 44 を割っている: ${r.w}x${r.h}`);
      must(/[?&]ll=/.test(r.先 ?? ""), `入口に場所が入っていない: ${r.先}`);
      // ⚠ **押して、⚠ 本当に読めること**（⚠ 行き先が 404 では意味が無い）
      await page.locator("#deepLink").click();
      await 待つ(page,
        () => (document.getElementById("gloss")?.textContent ?? "").trim().length > 2, "深掘りの答え");
      const 先 = await page.evaluate(() => ({
        答え: document.getElementById("gloss").textContent.trim(),
        節: document.querySelectorAll(".why__k").length,
      }));
      // ⚠ **深掘り画面も、⚠ トップと同じ規則**（上と同じ）。
      await 答えが出ている(page, "深掘り画面");
      must(先.節 >= 2, `深掘り画面で成り立ちが出ない（${先.節} 節）`);
      return `「${r.字}」${r.w}x${r.h} → ${先.節} 節`;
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
      await 待つ(page, () => document.querySelectorAll("#shares li").length > 0, "一帯の割合");
      await page.waitForTimeout(800);
      const r = await page.evaluate(() => ({
        見出し: document.getElementById("aroundLead").textContent.trim(),
        割合: [...document.querySelectorAll("#shares li")].map((e) => e.textContent.trim().replace(/\s+/g, "")),
        分母: document.getElementById("aroundNote").textContent.trim(),
      }));
      must(r.割合.length > 0, "一帯の割合が出ていない");
      // ⚠ **分母（範囲の広さと、⚠ 数えた画素）が必ず在る**
      must(/km/.test(r.分母), `分母に範囲の広さが無い: ${r.分母}`);
      must(/で数えた [\d,]+ 画素の割合/.test(r.分母), `分母に数えた画素が無い: ${r.分母}`);
      // ⚠ **0% に丸まるものを出さない**（⚠ 「在るのに 0」に見える）
      must(!r.割合.some((t) => t.startsWith("0%")), `0% の行が出ている: ${r.割合.join(" / ")}`);
      // ⚠ **出していないものが在るなら、⚠ 何件かを言う**
      must(!/未満の\s*0 区分/.test(r.分母), `0 件を「出していない」と言っている: ${r.分母}`);
      return `${r.割合.join(" / ")}・分母 ${r.分母.length} 字`;
    },
  },

  {
    // ⚠ **資料が作られていない地域で、⚠ 「無い」と言わない**（掟 §1）。
    //   ⚠ **軽井沢は明治期の低湿地の資料が作られていない**（⚠ 実測: タイル 9 枚とも absent）。
    name: "深掘り画面は、一帯の資料が無い地域で「無い」と言わない",
    path: "/deep?ll=36.3428,138.6350", origin: NEXT_BASE, viewport: PC,   // ⚠ 軽井沢
    async check(page) {
      await 待つ(page,
        () => (document.getElementById("gloss").textContent ?? "").trim().length > 2, "答え");
      await 出たら(page, () => !document.getElementById("aroundMiss").hidden);
      await まわりがそろう(page); await 深掘りがそろう(page);
      const r = await page.evaluate(() => ({
        節: document.getElementById("nearSec").hidden,
        一帯: document.getElementById("aroundMiss").hidden
          ? "出ない" : document.getElementById("aroundMiss").textContent.trim(),
        割合: document.querySelectorAll("#shares li").length,
        NONE: window.KonjakuAnswer ? window.KonjakuAnswer.MEIJI_NONE : null,
      }));
      must(!r.節, "資料が作られていない地域で、まわりの節ごと黙っている");
      // ⚠ **字を書き写さない。**⚠ **製品（`KonjakuAnswer`）から借りる**（`.claude/rules/domain.md`）。
      //   ⚠ **2026-08-31 に踏んだ**: ⚠ **ここが `/作られていません/` を書き写しており、
      //     ⚠ 言い直したら製品ではなく検査が落ちた。**
      //   ⚠ **主張の本体は「資料そのものが無い、と言えていること」**であって、字面ではない。
      must(r.NONE !== null, "KonjakuAnswer が読み込まれていない（⚠ この検査が何も見ていない）");
      must(r.一帯 === `明治期の一帯: ${r.NONE.absent}`,
        `資料そのものが無い、と言えていない: ${r.一帯}`);
      must(r.NONE.absent !== r.NONE.noClass && r.NONE.absent !== r.NONE.unreachable,
        `「資料が無い」が、他の状態と同じ字になっている: ${JSON.stringify(r.NONE)}`);
      must(!/ありません$|無いです|存在しません/.test(r.一帯), `「無い」と言っている: ${r.一帯}`);
      must(r.割合 === 0, `資料が無いのに割合が出ている（${r.割合} 行）`);
      return `「${r.一帯}」・割合 0 行`;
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
      await 待つ(page, () => !!document.querySelector(".elev"), "標高");
      await page.waitForTimeout(500);
      const r = await page.evaluate(() => {
        const e = document.querySelector(".elev");
        const risk = [...document.querySelectorAll(".why--risk")].pop();
        return { 字: e.textContent.trim().replace(/\s+/g, " "),
                 値: e.querySelector(".v")?.textContent.trim() ?? null,
                 riskの下: risk ? e.getBoundingClientRect().top > risk.getBoundingClientRect().top : null };
      });
      must(r.値, `標高の値が出ていない: ${r.字}`);
      must(/m$/.test(r.値), `単位が無い: ${r.値}`);
      // ⚠ **1 点の値だと、⚠ 必ず言う**（⚠ 面の話と混ぜない）
      must(/この 1 点だけの値/.test(r.字), `1 点の値だと言っていない: ${r.字}`);
      // ⚠ **どこから読んだかを名乗る**
      must(/メッシュ|国土地理院/.test(r.字), `どこから読んだかを名乗っていない: ${r.字}`);
      // ⚠ **起こりうることの下に置く**（⚠ risk の文と噛み合わせる）
      must(r.riskの下 !== false, "標高が、起こりうることより上に出ている");
      return `${r.値}・「${r.字.slice(0, 30)}…」`;
    },
  },

  {
    // ⚠ **本当に読んだのかを、⚠ 読んだ人が確かめられるようにする**（⚠ β 版は出していた）。
    //   ⚠ **読み物としては重いので、⚠ いちばん下に置く。**
    // ⚠ **取れなかったものは、⚠ 取れなかったと書く。**⚠ **空欄にしない**（掟 §1）。
    name: "深掘り画面は、読んだタイルと画素を出す",
    path: `/deep?${TOYOSU}`, origin: NEXT_BASE, viewport: PC,
    async check(page) {
      await 待つ(page, () => document.querySelectorAll("#read div").length > 0, "読んだもの");
      const r = await page.evaluate(() => ({
        行: [...document.querySelectorAll("#read div")].map((e) => ({
          名: e.querySelector("dt").textContent.trim(),
          先: e.querySelector("a")?.getAttribute("href") ?? null,
          字: e.querySelector("dd").textContent.trim().replace(/\s+/g, " "),
        })),
        いちばん下: (() => {
          const s = [...document.querySelectorAll(".sec")];
          return s[s.length - 1]?.id === "readSec";
        })(),
      }));
      must(r.行.length >= 4, `読んだものが足りない（${r.行.length} 件）`);
      // ⚠ **タイルの URL が、⚠ 本当に地理院を指していること**
      const リンク = r.行.filter((x) => x.先);
      must(リンク.length >= 3, `タイルの行き先が足りない（${リンク.length} 件）`);
      must(リンク.every((x) => /gsi\.go\.jp/.test(x.先)),
        `地理院でない行き先がある: ${リンク.map((x) => x.先).join(" / ")}`);
      // ⚠ **画素の位置まで出す**（⚠ 「どこを読んだか」が分かる）
      must(r.行.some((x) => /画素/.test(x.字)), `読んだ画素が出ていない: ${r.行.map((x) => x.名).join("/")}`);
      // ⚠ **空中写真は、⚠ 確かめた数と残っていた数を分ける**
      const 写真 = r.行.find((x) => x.名 === "空中写真");
      must(写真 && /確かめ/.test(写真.字), `空中写真の分母が無い: ${写真?.字}`);
      // ⚠ **読み物としては重いので、⚠ いちばん下**
      must(r.いちばん下, "読んだものが、いちばん下に無い");
      return `${r.行.length} 件（${r.行.map((x) => x.名).join("・")}）`;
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
    await 待つ(page, () => { const t = document.querySelector(".tabs"); return t && t.checkVisibility(); },
      "下の帯");
    await page.locator("#q").fill("豊洲");
    await page.locator("#q").press("Enter");
    await 待つ(page, () => document.querySelectorAll("#hits li").length > 0, "検索の候補");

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
      const 先頭 = await page.evaluate(() =>
        document.querySelector("#hits button")?.textContent.trim() ?? "");
      must(先頭.includes("豊洲"), `候補の 1 番目に「豊洲」が無い: ${先頭}`);
      must(!/^青森|^北海道|^岩手|^宮城/.test(先頭),
        `候補が並べ替えられていない（応答のまま北から出ている）: ${先頭}`);
    }
    const r = await page.evaluate(() => {
      const hits = document.getElementById("hits");
      const 最後 = [...hits.querySelectorAll("button")].pop();
      const b = 最後.getBoundingClientRect();
      const 上 = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2);
      const tabs = document.querySelector(".tabs").getBoundingClientRect();
      const hr = hits.getBoundingClientRect();
      return {
        件数: hits.querySelectorAll("li").length,
        押せる: !!(上 && 最後.contains(上)),
        覆っている: 上 ? (上.closest(".tabs") ? "帯" : null) : "何も無い",
        候補の下端: Math.round(hr.bottom), 帯の上端: Math.round(tabs.top),
        画面内: Math.round(hr.bottom) <= Math.round(tabs.top),
      };
    });
    must(r.件数 > 0, "候補が出ていない（⚠ この検査が何も見ていない）");
    // ⚠ **いちばん下の候補が押せること。**⚠ **帯に覆われると、⚠ ここが返ってこない。**
    must(r.押せる, `いちばん下の候補が押せない（⚠ ${r.覆っている ?? "別のもの"}が前に出ている）`);
    return `候補 ${r.件数} 件・いちばん下も押せる・候補の下端 ${r.候補の下端} ／ 帯の上端 ${r.帯の上端}`;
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
    await 待つ(page, () => document.querySelectorAll(".frame").length > 0, "並べた絵");
    await 深掘りがそろう(page);
    await 出たら(page, () => document.querySelectorAll(".photo__era").length >= 5 && document.querySelectorAll(".frame__win img").length >= 2);
    const r = await page.evaluate(() => ({
      節: [...document.querySelectorAll(".sec")].filter((e) => !e.hidden)
        .map((e) => e.querySelector("h2").textContent.trim()),
      枠: [...document.querySelectorAll(".frame__y")].map((e) => e.textContent.trim()),
      年代: [...document.querySelectorAll(".photo__era")].map((e) => e.textContent.trim()),
      絵: document.querySelectorAll(".frame__win img").length,
      断り: document.getElementById("timeNote").textContent.trim(),
      印: !!document.querySelector(".frame__win"),
    }));
    // ⚠ **順**: ⚠ どう変わったか → なぜこうなった → まわり → 資料
    must(r.節[0] === "どう変わったか", `主役が先頭に無い: ${r.節.join(" → ")}`);
    must(r.節.indexOf("なぜこうなった") === 1, `2 番目が「なぜこうなった」でない: ${r.節.join(" → ")}`);
    must(r.節[r.節.length - 1].includes("資料"), `最後が資料でない: ${r.節.join(" → ")}`);
    // ⚠ **明治期から今まで、⚠ 時の流れの向きに並ぶ**
    //   大きい 1 枚と「現在」を並べ、ほかの年代はボタンで選ぶ（2026-12-30。Owner 判断）
    must(r.枠.join() === "明治期,現在", `明治期と現在が並んでいない: ${r.枠}`);
    must(r.年代[0] === "明治期" && r.年代.at(-1) === "現在", `年代が、明治期から現在へ並んでいない: ${r.年代}`);
    must(r.年代.length >= 5, `選べる年代が少ない（${r.年代.length}）`);
    must(r.絵 >= r.枠.length, `絵が読み込まれていない（枠 ${r.枠.length} / 絵 ${r.絵}）`);
    // ⚠ **こちらでは判定していない、と断る**
    must(/何が写っているかは、調べていません。/.test(r.断り), `絵の中身を調べていないと断っていない: ${r.断り}`);
    must(/同じ広さ/.test(r.断り), `同じ広さで切り取っていると言っていない: ${r.断り}`);
    return `${r.節.join(" → ")}・${r.枠.length} 枚と年代 ${r.年代.length}`;
  },
});

// ⚠ **深掘りの空中写真を読めないとき、⚠ 「残っていません」と言わない**（掟 §1）。
//   ⚠ **実際に踏んだ**（2026-12-27）: ⚠ 写真を全部塞いでも「この場所の空中写真は、残っていません」と出ていた。
//   ⚠ **年代の確認（fetch）は通り、⚠ 並べる絵（<img>）だけ届かないときは、⚠ 空の枠が並んでいた。**
// ⚠ **豊洲は 7 年代とも在る**ので、⚠ 塞いだ数がそのまま読めない数になる。
{
  const 写真 = /\/xyz\/(ort[^/]*|gazo\d*|seamlessphoto)\//;
  const 年代 = (route) => route.request().url().match(写真)[1];
  const 無い = (route) => route.fulfill({ status: 404, body: "" });
  const 止める = (決める) => (page) => page.route(写真, (route) => {
    const する = 決める(年代(route), route.request().resourceType() === "fetch");
    return する ? する(route) : route.fallback();
  });
  const 落とす = (route) => route.abort();
  const 見る = async (page) => {
    // 大きい枠は 1 つ。年代のボタンを端から押して、1 つずつ見る（ボタンが無ければ、出ている 1 枚だけ）
    await 待つ(page, () => document.querySelector("#photoThen .frame__win"), "写真の枠");
    await page.locator("#photoThen").scrollIntoViewIfNeeded();
    const 押す = await page.locator(".photo__era:visible").all(), 枠 = [];
    for (const b of 押す.length ? 押す : [null]) {
      if (b) await b.click();
      // 絵が届いたか、読めなかったと出るまで。止めてある絵は来ないので、0.5 秒まで
      await page.waitForFunction(() => { const f = document.getElementById("photoThen");
        return [...f.querySelectorAll("img")].every((i) => i.complete) && (!f.matches(".frame--none") || f.querySelector(".frame__miss")); }, null, { timeout: 500 }).catch(() => {});
      枠.push(await page.evaluate(写っている枠));
    }
    return { 枠, ...await page.evaluate(() => ({
      見出し: document.getElementById("timeLead").textContent.trim(),
      無い: document.getElementById("timeMiss").textContent.trim(),
      横あふれ: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    })) };
  };
  const 写っている枠 = () => {
    const f = document.getElementById("photoThen"), win = f.querySelector(".frame__win");
    return {
      年: f.querySelector(".frame__y").textContent.trim(),
      説: f.querySelector(".frame__t").textContent.trim(),
      // ⚠ **その地点（窓の真ん中）が乗っている 1 枚を、⚠ 置き場所から選ぶ**
      絵: [...f.querySelectorAll("img")].some((i) => i.complete && i.naturalWidth > 0
        && ((w, r) => r.left <= w.left + w.width / 2 && w.left + w.width / 2 < r.right
          && r.top <= w.top + w.height / 2 && w.top + w.height / 2 < r.bottom)(
          win.getBoundingClientRect(), i.getBoundingClientRect())),
      破線: getComputedStyle(win).borderTopStyle === "dashed",
      // 絵の出典（.frame__cite）と年（.frame__y）は、読めなかったと言う字とは分けて見る
      窓の字: [...win.children].filter((e) => !e.matches(".frame__cite, .frame__y"))
        .map((e) => e.innerText ?? "").join("").trim(),
    };
  };
  const 読めない = "うまく読み込めませんでした";
  const 言い切り = /残っていません/;
  const 枠を確かめる = (r) => {
    for (const w of r.枠) {
      must(w.絵 === !w.破線, `${w.年}の枠の見え方が、絵の有無と合っていない: ${JSON.stringify(w)}`);
      must(w.絵 || w.窓の字 === "読み込めませんでした", `${w.年}の枠が空のまま: ${JSON.stringify(w)}`);
      must(!w.絵 || !w.窓の字, `${w.年}は絵が届いたのに、読めなかったと言っている`);
    }
    must(r.横あふれ <= 0, `横に ${r.横あふれ}px あふれている`);
  };

  for (const [名, 決める, 確かめる] of [
    ["1 年代も読めない", () => 落とす, (r) => {
      must(r.見出し.includes(読めない), `読めなかったことを言っていない: ${r.見出し}`);
      must(!言い切り.test(r.見出し), `読めなかったのに「無い」と言っている: ${r.見出し}`);
      must(r.枠.map((w) => w.年).join() === "明治期,現在", `確かめていない年代の枠がある: ${r.枠.map((w) => w.年)}`);
    }],
    ["2 年代だけ読めない", (id) => ["ort_USA10", "gazo1"].includes(id) && 落とす, (r) => {
      must(/、5 年代の空中写真が残っています/.test(r.見出し), `確かめられた数を言っていない: ${r.見出し}`);
      must(/ 2 年代は、/.test(r.見出し) && r.見出し.includes(読めない), `読めない年代があると言っていない: ${r.見出し}`);
      must(r.枠.length === 7, `枠が 7（明治期・5 年代・現在）でない: ${r.枠.length}`);
    }],
    ["読めた年代はどれも無く、1 年代が読めない",
      (id) => id === "seamlessphoto" ? null : id === "gazo1" ? 落とす : 無い, (r) => {
        must(r.見出し.includes(読めない), `読めなかったことを言っていない: ${r.見出し}`);
        must(!言い切り.test(r.見出し), `読めない年代があるのに「無い」と言い切っている: ${r.見出し}`);
      }],
    // ⚠ **逆側も見る。**⚠ **全部 404 なら、⚠ これまでどおり「残っていません」**
    ["どの年代も本当に無い", (id) => id === "seamlessphoto" ? null : 無い, (r) => {
      must(r.見出し === "この場所には、昔の空中写真が残っていません", `無いと確かめたのに、そう言っていない: ${r.見出し}`);
    }],
    ["確認は通り、並べる絵が 1 枚も届かない", (id, 確認) => !確認 && 落とす, (r) => {
      must(/、7 年代の空中写真が残っています$/.test(r.見出し), `確かめた数が変わった: ${r.見出し}`);
      must(r.枠.length === 9 && r.枠.filter((w) => w.窓の字).length === 8,
        `読めなかった枠が 8（7 年代と現在）でない: ${JSON.stringify(r.枠)}`);
    }],
    ["確認は通り、1 年代の絵だけ届かない", (id, 確認) => !確認 && id === "gazo1" && 落とす, (r) => {
      must(r.枠.filter((w) => w.窓の字).length === 1, `読めなかった枠が 1 つでない: ${JSON.stringify(r.枠)}`);
    }],
  ]) CASES.push({
    name: `深掘りの空中写真: ${名}`,
    path: `/deep?${TOYOSU}`, origin: NEXT_BASE, viewport: SP,
    setup: 止める(決める),
    async check(page) {
      const r = await 見る(page);
      確かめる(r);
      枠を確かめる(r);
      return `「${r.見出し}」・絵のある枠 ${r.枠.filter((w) => w.絵).length} / ${r.枠.length}`;
    },
  });

  // ⚠ **明治期の地図を読めないとき、⚠ 枠を黙って消さない**（2026-12-29。⚠ 実際に消えていた）。
  //   ⚠ **「読めなかった」と「この地域を含んでいない（404）」を、⚠ 混ぜない**（掟 §1）。
  const 明治期 = /\/xyz\/swale\//;
  // ⚠ **見出しの「明治期の地図と、」は、⚠ 明治期の地図を見せているときだけ**（Owner 判断 2026-12-29）。
  //   付けない: 作られていない地域（404）・読めない ／ 付ける: 地図は在る（この点に区分が無くても）
  // 1 色で塗ったタイル（256×256）。この点の色だけを変えて、読み取りの結果を選ぶ。
  const 一色 = (...rgba) => 塗る(() => rgba);
  // 画素ごとに色を選んで塗ったタイル。色 は (タイルの中の x, y) → [r, g, b, a]。
  const 塗る = (色) => (route) => {
    const 塊 = (種, 中) => {
      const 本 = Buffer.concat([Buffer.from(種), 中]), 長 = Buffer.alloc(4), 和 = Buffer.alloc(4);
      長.writeUInt32BE(中.length); 和.writeUInt32BE(crc32(本));
      return Buffer.concat([長, 本, 和]);
    };
    const 頭 = Buffer.from([0, 0, 1, 0, 0, 0, 1, 0, 8, 6, 0, 0, 0]);   // 256×256・RGBA
    const 行 = (y) => Buffer.from([0, ...Array.from({ length: 256 }, (_, x) => 色(x, y)).flat()]);
    return route.fulfill({ status: 200, contentType: "image/png",
      headers: { "access-control-allow-origin": "*" },
      body: Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), 塊("IHDR", 頭),
        塊("IDAT", deflateSync(Buffer.concat(Array.from({ length: 256 }, (_, y) => 行(y))))), 塊("IEND", Buffer.alloc(0))]) });
  };
  for (const [名, する, 説, 窓の字, 始まり, 絵 = false] of [
    ["読み取れない", 落とす, "この地図を、うまく読み込めませんでした", "読み込めませんでした", "7 年代の"],
    ["この地域を含んでいない", 無い, "このあたりは、この地図の範囲の外です", "", "7 年代の"],
    ["読み取れたが、絵だけ届かない", (route) =>
      route.request().resourceType() === "fetch" ? route.fallback() : route.abort(),
    "河川・湖沼・海面 でした", "読み込めませんでした", "明治期の地図と、7 年代の"],
    ["読めて、区分がある", (route) => route.fallback(),
      "河川・湖沼・海面 でした", "", "明治期の地図と、7 年代の", true],
    ["地図は在るが、この点に区分が無い", 一色(0, 0, 0, 0),
      "この地図では、この場所に色が付いていません", "", "明治期の地図と、7 年代の", true],
    ["地図は在るが、凡例に無い色", 一色(255, 0, 255, 255),
      "この地図からは、この場所の区分を読み取れませんでした", "", "明治期の地図と、7 年代の", true],
    ["地図は在るが、この点は線（堤防）", 一色(144, 73, 11, 255),
      "この地図では、この場所に堤防が描かれています", "", "明治期の地図と、7 年代の", true],
  ]) CASES.push({
    name: `深掘りの明治期の枠: ${名}`,
    path: `/deep?${TOYOSU}`, origin: NEXT_BASE, viewport: SP,
    setup: (page) => page.route(明治期, する),
    async check(page) {
      const r = await 見る(page), w = r.枠[0];
      if (!始まり.startsWith("明治期")) {
        // 絵が無いので、ボタンは作らない。なぜ無いかを 1 行で言う
        must(r.枠.length === 8 && w.年 !== "明治期", `絵の無い明治期が選べる: ${r.枠.map((x) => x.年)}`);
        must(r.無い === `明治期: ${説}`, `明治期の絵が無いわけを、言っていないか違う: ${r.無い}`);
        must(r.見出し === `${始まり}空中写真が残っています` && r.横あふれ <= 0, `見出しが違うか、横にあふれている: ${r.見出し}`);
        return `「${r.無い}」・見出し「${r.見出し}」`;
      }
      must(r.枠.length === 9 && w.年 === "明治期" && !r.無い, `明治期の枠が消えている: ${r.枠.map((x) => x.年)}／${r.無い}`);
      must(w.説 === 説, `明治期の枠の字が違う: ${w.説}`);
      must(w.窓の字 === 窓の字 && w.破線 === !絵 && w.絵 === 絵, `明治期の窓の見え方が違う: ${JSON.stringify(w)}`);
      must(r.見出し === `${始まり}空中写真が残っています`, `見出しが違う: ${r.見出し}`);
      must(r.横あふれ <= 0, `横に ${r.横あふれ}px あふれている`);
      return `「${w.説}」・窓「${w.窓の字 || "（字なし）"}」・見出し「${r.見出し}」`;
    },
  });

  // 地図でも、堤防（線）の上では、答えの下で、描かれていると言う（Owner が決めた字 2026-12-30）。
  //   見出しは変えない。区分のある所（豊洲の実物）では、断りも「なぜそう言える？」も前のまま。
  for (const [名, ll, 器, する, 期待] of [
    ["豊洲・狭い幅", TOYOSU, SP, 一色(144, 73, 11, 255), { 断り: "明治期の地図では、この場所に堤防が描かれています", 行: "この地図では、この場所に堤防が描かれています" }],
    ["豊洲・広い幅", TOYOSU, PC, 一色(144, 73, 11, 255), { 断り: "明治期の地図では、この場所に堤防が描かれています", 行: "この地図では、この場所に堤防が描かれています" }],
    ["広い区分の軽井沢", "ll=36.3418,138.6353", SP, 一色(144, 73, 11, 255),
      { 断り: "明治期の地図では、この場所に堤防が描かれています。いまの地形は、まだおおまかな区分しかありません", 行: "この地図では、この場所に堤防が描かれています" }],
    ["堤防の無い豊洲", TOYOSU, SP, (r) => r.fallback(), { 断り: "", 行: "河川・湖沼・海面（この答えの出どころ）" }],
  ]) CASES.push({
    name: `地図の答えの下で、堤防が描かれていることを言う（${名}）`,
    path: `/?${ll}`, origin: NEXT_BASE, viewport: 器,
    setup: (page) => page.route(明治期, する),
    async check(page) {
      await waitAnswer(page); await ひらく(page);
      await page.evaluate(() => { document.getElementById("why").open = true; });
      const r = await page.evaluate(() => {
        const 字 = (id) => { const e = document.getElementById(id); return e.checkVisibility() ? e.textContent.trim() : ""; };
        return { 見出し: 字("gloss"), 出どころ: 字("glossSrc"), 断り: 字("glossNote"), 行: 字("meiji"),
          全文: document.body.innerText, 横: document.documentElement.scrollWidth - innerWidth,
          無い: Object.values(window.KonjakuAnswer.MEIJI_NONE).filter((t) => document.body.innerText.includes(t)) };
      });
      must(r.断り === 期待.断り, `答えの下の字が違う: ${r.断り}`);
      must(r.行 === (器 === PC ? 期待.行 : ""), `「なぜそう言える？」の明治期の行が違う: ${r.行}`);
      must(r.出どころ === (期待.断り ? "いまの地形" : "明治期の地図"), `見出しの出どころが違う: ${r.出どころ}`);
      must(!/堤防\s*でした/.test(r.全文) && !r.見出し.includes("堤防"), `土地が堤防だったと言っている: ${r.見出し}`);
      must(!r.無い.length, `読めているのに、無い・読めないと言っている: ${r.無い}`);
      must(r.横 <= 0, `横に ${r.横}px あふれている`);
      return `「${r.見出し}」／「${r.断り}」／「${r.行}」`;
    },
  });

  // 堤防（線）の上では、描かれているとだけ言う（Owner 判断 2026-12-30。`docs/adr/0109` の追記）。
  //   土地の区分だと言い切らない。「区分が無い」「地図が無い」「読めなかった」とも混ぜない。
  CASES.push({
    name: "深掘りの明治期の枠: 堤防の上でも、土地が堤防だったとは言わず、無い・読めないとも言わない",
    path: `/deep?${TOYOSU}`, origin: NEXT_BASE, viewport: SP,
    setup: (page) => page.route(明治期, 一色(144, 73, 11, 255)),
    async check(page) {
      const w = (await 見る(page)).枠[0];
      must(/堤防が描かれています$/.test(w.説), `堤防が描かれていると言っていない: ${w.説}`);
      const r = await page.evaluate(() => ({ 全文: document.body.innerText,
        答え: document.getElementById("gloss").textContent.trim(), 断り: document.getElementById("glossNote").textContent,
        無い: Object.entries(window.KonjakuAnswer.MEIJI_NONE).filter(([, 字]) => document.body.innerText.includes(字)) }));
      must(!/堤防\s*でした/.test(r.全文), "土地が堤防だったと言い切っている");
      must(r.答え === "ここは、かつて水面で、その後陸地にされた土地", `答えに堤防を使っている: ${r.答え}`);
      must(!r.無い.length, `読めているのに、無い・読めないと言っている: ${JSON.stringify(r.無い)}`);
      must(r.断り === "明治期の地図では、この場所に堤防が描かれています", `答えの下の字が、地図と違う: ${r.断り}`);
      return `「${w.説}」・答え「${r.答え}」`;
    },
  });

  // ⚠ **読み取りの記録で、⚠ 読めなかった年代を「確かめました」に数えない**（2026-12-29）。
  //   ⚠ **実際に、⚠ 1 年代も読めなくても「7 年代を確かめました」と出ていた。**
  for (const [名, 決める, 字] of [
    ["全部読めた", () => null, "7 年代が残っていました（7 年代を確かめました）"],
    ["2 年代だけ読めない", (id) => ["ort_USA10", "gazo1"].includes(id) && 落とす,
      "5 年代が残っていました（5 年代を確かめました） ほかの 2 年代は、うまく読み込めませんでした"],
    ["読めた年代はどれも無く、1 年代が読めない", (id) => id === "gazo1" ? 落とす : 無い,
      "0 年代が残っていました（6 年代を確かめました） ほかの 1 年代は、うまく読み込めませんでした"],
    ["1 年代も読めない", () => 落とす, 読めない],
    ["どの年代も本当に無い", () => 無い, "0 年代が残っていました（7 年代を確かめました）"],
  ]) CASES.push({
    name: `深掘りの読み取りの記録: 空中写真が「${名}」のとき`,
    path: `/deep?${TOYOSU}`, origin: NEXT_BASE, viewport: SP,
    setup: 止める(決める),
    async check(page) {
      const 読む = () => [...document.querySelectorAll("#read div")]
        .find((e) => e.querySelector("dt").textContent.trim() === "空中写真")
        ?.querySelector("dd").innerText.trim().replace(/\s+/g, " ") ?? null;
      await 待つ(page, () => !document.getElementById("readSec").hidden, "読み取りの記録");
      await page.locator("#readSec summary").click();
      await 待つ(page, 読む, "記録の空中写真の行");
      const 出た = await page.evaluate(読む);
      must(出た === 字, `記録の字が違う: ${出た}`);
      return `「${出た}」`;
    },
  });

  // 画面は、出した字を読み返して判定しない。言い方だけを替えた写しを配り、断りと折り返しが前と同じに働くことを見る。
  CASES.push({
    name: "言い方を替えても、読めなかったという断りと、答えの終わりの折り返しは変わらない",
    path: `/deep?${TOYOSU}`, origin: NEXT_BASE, viewport: SP,
    async setup(page) {
      await page.route(/\/(words|answer)\.js$/, async (r) => {
        const 元 = await r.fetch(), 字 = await 元.text();
        await r.fulfill({ response: 元, body: 字.replaceAll("読み込めません", "受け取れません").replaceAll("でした", "だったようです") });
      });
      await page.route(/\/xyz\/dem/, 落とす);
    },
    async check(page) {
      await 待つ(page, () => document.querySelectorAll("#read div").length > 0, "読み取りの記録");
      const 行 = await page.evaluate(() => document.getElementById("read").textContent), 印 = await page.locator("#readMiss").innerText();
      must(行.includes("うまく受け取れませんだったようです") && !行.includes("読み込めません"), `言い方が替わっていない（この検査は何も見ていない）: ${行}`);
      must(印 === "うまく読み込めなかったものがあります", `言い方を替えたら、畳んだ見出しの断りが黙った: 「${印}」`);
      await page.goto(`${NEXT_BASE}/?${KASUKABE}`); await waitAnswer(page);
      const 答え = await page.evaluate(() => ({ 字: document.getElementById("gloss").textContent, 結び: document.querySelector("#gloss .ans__end")?.textContent ?? "" }));
      must(/^ここは .+ だったようです$/.test(答え.字) && 答え.結び === "だったようです", `言い方を替えたら、答えの終わりが途中で折り返す: ${JSON.stringify(答え)}`);
      return `「${印}」・「${答え.字}」`;
    },
  });

  // ⚠ **読めなかった資料の行を、⚠ 記録から黙って消さない**（2026-12-29。⚠ 実際に消えていた）。
  //   ⚠ **資料が無い（404）ときは、⚠ 「読み込めませんでした」と言わない**（掟 §1）。
  for (const [行, 口] of [
    ["人の手が入った土地", /\/xyz\/experimental_landformclassification2\//],
    ["明治期の低湿地", 明治期],
    ["標高", /\/xyz\/dem/],
  ]) for (const [名, する, 期待] of [
    ["読めないとき、そう言う", 落とす, "うまく読み込めませんでした"],
    ["無い（404）とき、読めなかったと言わない", 無い, null],
  ]) CASES.push({
    name: `深掘りの読み取りの記録: ${行}が${名}`,
    path: `/deep?${TOYOSU}`, origin: NEXT_BASE, viewport: SP,
    setup: (page) => page.route(口, する),
    async check(page) {
      await 待つ(page, () => document.querySelectorAll("#read div").length > 0, "読み取りの記録");
      // 畳んだままでも、読めなかったものが在ることは分かる
      const 印 = await page.locator("#readMiss").innerText();
      must(印 === (期待 ? "うまく読み込めなかったものがあります" : ""), `畳んだ見出しの字が違う: 「${印}」`);
      await page.locator("#readSec summary").click();
      const 行々 = await page.evaluate(() => Object.fromEntries([...document.querySelectorAll("#read div")]
        .map((e) => [e.querySelector("dt").textContent.trim(), e.querySelector("dd").innerText.trim()])));
      const 出た = 行々[行] ?? null;
      if (期待) must(出た === 期待, `${行}を読めないのに、そう言っていない: ${出た ?? "（行が無い）"}`);
      else must(!/読み込めませんでした|読み取れませんでした/.test(出た ?? ""), `${行}の資料が無いのに、読めなかったと言っている: ${出た}`);
      // ⚠ **ほかの行を巻き込まない**
      const 巻き添え = Object.entries(行々).filter(([k, v]) => k !== 行 && /読み込めませんでした/.test(v));
      must(Object.keys(行々).filter((k) => k !== 行).length === 4 && !巻き添え.length,
        `ほかの行が変わった: ${JSON.stringify(行々)}`);
      return `${行}: ${出た?.replace(/\s+/g, " ") ?? "（行なし）"}`;
    },
  });

  // ⚠ **「この一帯は」で、⚠ 読めなかったことを「範囲の外です」と言わない**（2026-12-30。⚠ 実際に言っていた）。
  //   ⚠ **1 枚でも読めなければ、⚠ 割合を出さない**（Owner 判断。`docs/adr/0001` の追記）。
  //   ⚠ **欠けたまま数えると、⚠ 1 位が入れ替わる**（⚠ まん中と、⚠ ほかの 8 枚で、⚠ 色を変えてある）。
  {
    const 一部 = "明治期の地図の一部を、うまく読み込めませんでした。割合は出していません";
    const 読めず = "明治期の地図を、うまく読み込めませんでした";
    const 範囲外 = "このあたりは、この地図の範囲の外です";
    const 断る = (status) => (route) => route.fulfill({ status, body: "",
      headers: { "access-control-allow-origin": "*" } });
    const 透明 = 一色(0, 0, 0, 0), 田 = 一色(251, 247, 176, 255), 水 = 一色(147, 200, 254, 255);
    const 読める = (dx, dy) => (dx || dy ? 田 : 水);
    const [緯, 経] = TOYOSU.slice(3).split(",").map(Number), [中x, 中y] = tileNumber(経, 緯, 16);
    // [場合, 地点からの枚数で応答を選ぶ, 出る字（null は割合が出る）, 使った枚数 [読めた, 404, 読めない]]
    for (const [名, 選ぶ, 字, 枚数] of [
      ["全部読めた", 読める, null, [9, 0, 0]],
      ["全部が通信断", () => 落とす, 読めず, [0, 0, 9]],
      ["全部が 503", () => 断る(503), 読めず, [0, 0, 9]],
      ["全部が 403", () => 断る(403), 読めず, [0, 0, 9]],
      ["3 枚が 404、6 枚が 503", (dx) => 断る(dx ? 503 : 404), 読めず, [0, 3, 6]],
      ["端の 1 枚だけ 503", (dx, dy) => dx === 1 && dy === 1 ? 断る(503) : 読める(dx, dy), 一部, [8, 0, 1]],
      ["横 1 列が 503", (dx, dy) => dy === 1 ? 断る(503) : 読める(dx, dy), 一部, [6, 0, 3]],
      ["まん中の 1 枚だけ 503", (dx, dy) => dx || dy ? 田 : 断る(503), 一部, [8, 0, 1]],
      ["まん中の 1 枚だけ読めた", (dx, dy) => dx || dy ? 断る(503) : 水, 一部, [1, 0, 8]],
      ["読めた 1 枚が透明で、ほかは 503", (dx, dy) => dx || dy ? 断る(503) : 透明, 一部, [1, 0, 8]],
      ["全部 404", () => 断る(404), 範囲外, [0, 9, 0]],
      ["全部読めたが、色が無い", () => 透明, "この地図では、この場所に色が付いていません", [9, 0, 0]],
      ["全部読めたが、凡例に無い色", () => 一色(255, 0, 255, 255),
        "この地図からは、この場所の区分を読み取れませんでした", [9, 0, 0]],
      // ⚠ **この混ざり方の字は、⚠ まだ決めていない。**⚠ 決まるまで、⚠ 前の字から変えない
      ["3 枚が 404 で、ほかは色が無い", (dx) => dx ? 透明 : 断る(404), 範囲外, [6, 3, 0]],
    ]) CASES.push({
      name: `深掘りの一帯の明治期: ${名}`,
      path: `/deep?${TOYOSU}`, origin: NEXT_BASE, viewport: { width: 320, height: 640 },
      setup: (page) => page.route(明治期, (route) => {
        const [, x, y] = /\/swale\/16\/(\d+)\/(\d+)/.exec(route.request().url()).map(Number);
        return 選ぶ(x - 中x, y - 中y)(route);
      }),
      async check(page) {
        await 待つ(page, () => !document.getElementById("aroundFold").hidden || !document.getElementById("aroundMiss").hidden, "一帯の節");
        const r = await page.evaluate(async ({ w, s, e, n }) => {
          const 控え = Object.keys(sessionStorage).filter((k) => k.includes(":area:")).length;
          const { tiles } = await KonjakuLand.meijiArea({ northWest: { lon: w, lat: n }, southEast: { lon: e, lat: s } });
          return { 控え, 枚数: [tiles.ok, tiles.absent, tiles.unreachable],
            字: (document.getElementById("aroundMiss").textContent.replace(/^明治期の一帯: /, "") || document.getElementById("aroundLead").textContent).trim(),
            割合: [...document.querySelectorAll("#shares li")].map((e) => e.textContent.trim().replace(/\s+/g, "")),
            注: document.getElementById("aroundNote").textContent.trim(),
            横あふれ: document.documentElement.scrollWidth - innerWidth };
        }, areaAround(経, 緯));
        must(r.枚数.join() === 枚数.join(), `狙った応答になっていない（⚠ この検査が何も見ていない）: ${r.枚数}`);
        if (字 === null) {
          must(r.割合.join() === "74%田,26%河川・湖沼・海面", `全部読めたのに、割合が違う: ${r.割合}`);
          must(/で数えた [\d,]+ 画素の割合/.test(r.注), `割合に分母が無い: ${r.注}`);
        } else {
          must(r.字 === 字, `一帯の字が違う: ${r.字}`);
          must(!r.割合.length && !r.注, `割合が出ている: ${r.割合} ／ ${r.注}`);
        }
        must(r.控え === (枚数[0] && !枚数[2] ? 1 : 0), `控えの数が違う（読めないタイルがある回は控えない）: ${r.控え}`);
        must(r.横あふれ <= 0, `横に ${r.横あふれ}px あふれている`);
        return 字 === null ? r.割合.join(" / ") : `「${r.字}」・割合 0 行・控え ${r.控え}`;
      },
    });

    // ⚠ **数えるのは、⚠ 画面の字（約 1.2km × 0.8km）の範囲の画素だけ**（2026-12-30。`docs/adr/0030` の追記）。
    //   ⚠ **前はタイルの端まで数えていて、⚠ 範囲の外だけを見て割合を出す地点があった。**
    //   範囲の中と外で色を変えて塗り、⚠ **画面に出た画素数と割合だけ**で見る。1 画素ずれても落ちる。
    const 測る = (lat, lon) => {
      const { left, top, width, height } = areaPixels(lon, lat), 数 = width * height;
      const 枠 = { 左: left, 右: left + width, 上: top, 下: top + height };
      return { ...枠, 数, 広さ: 数 * metersPerPixel(lat, 16) ** 2,
        端: Math.floor(枠.右 / 256), はみ出し: 枠.右 % 256 };
    };
    const 色田 = [251, 247, 176, 255], 色水 = [147, 200, 254, 255], 色なし = [0, 0, 0, 0];
    const 足元 = (route) => route.fulfill({ status: 200, contentType: "application/json",
      headers: { "access-control-allow-origin": "*" },
      body: JSON.stringify({ type: "FeatureCollection", features: [{ type: "Feature",
        properties: { code: "10701" }, geometry: { type: "Polygon",
          coordinates: [[[120, 20], [150, 20], [150, 50], [120, 50], [120, 20]]] } }] }) });
    // [場合, 緯度, 経度, 中の色, 外の色, 範囲の右端が掛かるタイルを読めなくするか, その端に入る画素, 出る字（null は割合）]
    for (const [名, lat, lon, 中色, 外色, 端を落とす, 入る, 字] of [
      ["地点がタイルの中ほど", 35.6553, 139.7967, 色田, 色水, false, null, null],
      ["地点がタイルの角のすぐそば", 35.65730, 139.79553, 色田, 色水, false, null, null],
      ["北の土地（1 度の幅が違う）", 43.0621, 141.3544, 色田, 色水, false, null, null],
      ["範囲の中には色が無く、外にだけある", 35.6553, 139.7967, 色なし, 色田, false, null,
        "この地図では、この場所に色が付いていません"],
      ["読めないタイルに、範囲が 1 画素も掛からない", 35.6553, 139.7944, 色田, 色水, true, 0, null],
      ["読めないタイルに、範囲が 1 画素だけ掛かる", 35.6553, 139.79442, 色田, 色水, true, 1, 一部],
    ]) {
      const 枠 = 測る(lat, lon);
      let 頼んだ端 = 0;
      CASES.push({
        name: `深掘りの一帯の範囲: ${名}`,
        path: `/deep?ll=${lat},${lon}`, origin: NEXT_BASE, viewport: SP,
        async setup(page) {
          頼んだ端 = 0;
          await page.route((u) => u.hostname.endsWith("gsi.go.jp"), 無い);
          await page.route(/experimental_landformclassification1/, 足元);
          await page.route(明治期, (route) => {
            const [, x, y] = /\/swale\/16\/(\d+)\/(\d+)/.exec(route.request().url()).map(Number);
            if (端を落とす && x === 枠.端) { 頼んだ端++; return 断る(503)(route); }
            return 塗る((dx, dy) => {
              const px = x * 256 + dx, py = y * 256 + dy;
              return px >= 枠.左 && px < 枠.右 && py >= 枠.上 && py < 枠.下 ? 中色 : 外色;
            })(route);
          });
          // 前の数え方（度で決めた範囲）で控えた値が、タブに残っている形
          await page.addInitScript(([k, v]) => sessionStorage.setItem(k, v), [
            `konjaku:land:v2:area:16:${[lon - .006, lat - .004, lon + .006, lat + .004].map((v) => v.toFixed(5)).join()}`,
            JSON.stringify({ summary: { classCounts: { 荒地: 99 }, classifiedPixels: 99, transparentPixels: 0,
              unknownPixels: 0, tiles: { ok: 9, absent: 0, unreachable: 0 } } })]);
        },
        async check(page) {
          must(Math.abs(枠.広さ / 960000 - 1) < 0.01, `見る範囲が 1.2km × 0.8km でない: ${枠.広さ}`);
          must(入る === null || 枠.はみ出し === 入る, `端に掛かる画素が狙いと違う（⚠ この検査が何も見ていない）: ${枠.はみ出し}`);
          await 待つ(page, () => !document.getElementById("aroundFold").hidden || !document.getElementById("aroundMiss").hidden, "一帯の節");
          const r = await page.evaluate(() => ({
            字: (document.getElementById("aroundMiss").textContent.replace(/^明治期の一帯: /, "") || document.getElementById("aroundLead").textContent).trim(),
            割合: [...document.querySelectorAll("#shares li")].map((e) => e.textContent.trim().replace(/\s+/g, "")).join(),
            注: document.getElementById("aroundNote").textContent.trim(),
            鍵: Object.keys(sessionStorage).filter((k) => k.includes(":area:")).length }));
          if (字) must(r.字 === 字 && !r.割合, `字か割合が違う: ${JSON.stringify(r)}`);
          else {
            must(r.割合 === "100%田", `範囲の外を数えたか、前の控えを出している: ${JSON.stringify(r)}`);
            must(r.注 === `約 1.2km × 0.8km で数えた ${枠.数.toLocaleString()} 画素の割合です。`,
              `数えた画素が ${枠.数} でない: ${r.注}`);
          }
          must(r.鍵 === (字 === 一部 ? 1 : 2), `前の控えと同じ鍵を使っている: ${r.鍵}`);
          if (端を落とす) must(!!頼んだ端 === !!入る, `端のタイルを ${頼んだ端} 回頼んだ（掛からないなら読まない）`);
          return 字 ? `「${r.字}」` : `${r.割合}・${枠.数.toLocaleString()} 画素`;
        },
      });
    }
  }

  // ⚠ **「この一帯は」の割合に、⚠ 堤防を入れない**（2026-12-30。Owner 判断。`docs/adr/0109` の追記）。
  //   ⚠ **線の画素の数は、⚠ 線の太さで決まる。**⚠ 土地の広さではない。
  //   範囲の中の、上から何画素めかで色を変えて塗り、⚠ **画面に出た割合・分母・字**を見る。
  {
    const [lat, lon] = [35.6553, 139.7967], area = areaAround(lon, lat);
    const { left: 左, top: 上, width: 幅, height: 高 } = areaPixels(lon, lat), 数 = 幅 * 高;
    const 田 = [251, 247, 176, 255], 水 = [147, 200, 254, 255], 堤 = [144, 73, 11, 255], 無色 = [0, 0, 0, 0];
    const 堤防の字 = "堤防も描かれています。線なので、割合に入れていません。";
    const だけの字 = "描かれているのは、堤防だけです。線なので、割合は出していません。";
    const 凡例に無い色 = [255, 0, 255, 255];
    const 分母 = (n) => `約 1.2km × 0.8km で数えた ${n.toLocaleString()} 画素の割合です。`;
    const 答える = (status) => (route) => route.fulfill({ status, body: "",
      headers: { "access-control-allow-origin": "*" } });
    const こう = "明治期、この一帯はどうだったか";
    // [場合, 範囲の中の i 番めの画素の色, 範囲の外の色, 左端の列のタイルの応答（null は塗る）, 見出し, 割合, 注]
    for (const [名, 色, 外, 端, 見出し, 割合, 注] of [
      ["堤防がいちばん多くても、1 位にしない", (i) => i < 幅 * 100 ? 堤 : i < 幅 * 160 ? 水 : 田, 田, null,
        こう, [Math.round((高 - 160) / (高 - 100) * 100) + "%田", Math.round(60 / (高 - 100) * 100) + "%河川・湖沼・海面"],
        分母(幅 * (高 - 100)) + 堤防の字],
      ["堤防が 1 画素だけでも、外したと言う", (i) => i ? 田 : 堤, 田, null, こう, ["100%田"], 分母(数 - 1) + 堤防の字],
      ["堤防が無ければ、何も言わない", () => 田, 田, null, こう, ["100%田"], 分母(数)],
      ["堤防が範囲の外にだけあるときも、何も言わない", () => 田, 堤, null, こう, ["100%田"], 分母(数)],
      ["0.5% に満たない区分の数に、堤防を入れない", (i) => i < 5 ? 堤 : i < 10 ? 水 : 田, 田, null, こう, ["100%田"],
        分母(数 - 5) + "0.5% 未満の 1 区分は、省いています。" + 堤防の字],
      // 切る所と、断りの字の数が合っていること。前は 0.5% で切り、字は「1%」だった
      ["ちょうど 0.5% からは出し、断りを言わない", (i) => i < Math.ceil(数 * 0.005) ? 水 : 田, 田, null, こう,
        ["99%田", "1%河川・湖沼・海面"], 分母(数)],
      ["0.5% に 1 画素足りなければ出さず、0.5% と言う", (i) => i < Math.ceil(数 * 0.005) - 1 ? 水 : 田, 田, null, こう,
        ["100%田"], 分母(数) + "0.5% 未満の 1 区分は、省いています。"],
      // ⚠ **地図は読めている。**⚠ 「範囲の外です」「色が付いていません」と言わない
      ["堤防だけで、ほかに色が無い", (i) => i < 幅 * 3 ? 堤 : 無色, 無色, null, だけの字, [], ""],
      ["堤防だけで、404 のタイルが混じる", (i) => i % 幅 > 幅 - 9 ? 堤 : 無色, 無色, 404, だけの字, [], ""],
      // ⚠ **ほかの何かが描かれている。**⚠ 「だけです」と言わない
      ["堤防と、凡例に無い色があれば、「だけ」と言わない", (i) => i < 幅 * 3 ? 堤 : i < 幅 * 4 ? 凡例に無い色 : 無色, 無色, null,
        堤防の字, [], ""],
      ["堤防だけでも、読めないタイルがあれば、先にそう言う", (i) => i % 幅 > 幅 - 9 ? 堤 : 無色, 無色, 503,
        "明治期の地図の一部を、うまく読み込めませんでした。割合は出していません", [], ""],
      ["堤防があっても、読めないタイルがあれば割合を出さない", (i) => i % 2 ? 堤 : 田, 田, 503,
        "明治期の地図の一部を、うまく読み込めませんでした。割合は出していません", [], ""],
    ]) {
      let 端の数 = 0;
      CASES.push({
        name: `深掘りの一帯の堤防: ${名}`,
        path: `/deep?ll=${lat},${lon}`, origin: NEXT_BASE, viewport: { width: 320, height: 640 },
        async setup(page) {
          端の数 = 0;
          await page.route(明治期, (route) => {
            const [, x, y] = /\/swale\/16\/(\d+)\/(\d+)/.exec(route.request().url()).map(Number);
            if (端 && x === Math.floor(左 / 256)) { 端の数++; return 答える(端)(route); }
            return 塗る((dx, dy) => {
              const a = x * 256 + dx - 左, b = y * 256 + dy - 上;
              return a >= 0 && a < 幅 && b >= 0 && b < 高 ? 色(b * 幅 + a) : 外;
            })(route);
          });
          // 前の数え方の値が、同じ範囲の鍵でタブに残っている形（堤防も分母に入っている）
          await page.addInitScript(([k, v]) => sessionStorage.setItem(k, v), [
            `konjaku:land:v2:area:16:${[area.w, area.s, area.e, area.n].map((v) => v.toFixed(5)).join()}`,
            JSON.stringify({ summary: { classCounts: { 荒地: 60, 堤防: 39 }, classifiedPixels: 99,
              transparentPixels: 0, unknownPixels: 0, tiles: { ok: 9, absent: 0, unreachable: 0 } } })]);
        },
        async check(page) {
          await 待つ(page, () => !document.getElementById("aroundFold").hidden || !document.getElementById("aroundMiss").hidden, "一帯の節");
          const r = await page.evaluate(() => ({
            見出し: (document.getElementById("aroundMiss").textContent.replace(/^明治期の一帯: /, "") || document.getElementById("aroundLead").textContent).trim(),
            割合: [...document.querySelectorAll("#shares li")].map((e) => e.textContent.trim().replace(/\s+/g, "")),
            注: document.getElementById("aroundNote").textContent.trim(),
            鍵: Object.keys(sessionStorage).filter((k) => k.includes(":area:")).length,
            横あふれ: document.documentElement.scrollWidth - innerWidth }));
          must(!端 || 端の数, "端のタイルを頼んでいない（⚠ この検査が何も見ていない）");
          must(r.鍵 === 1, `前の控えと鍵が違う（⚠ この検査が何も見ていない）: ${r.鍵}`);
          must(r.見出し === 見出し, `見出しが違う: ${r.見出し}`);
          must(r.割合.join() === 割合.join(), `割合が違う: ${r.割合}`);
          must(r.注 === 注, `分母か断りが違う: ${r.注}`);
          must(r.横あふれ <= 0, `横に ${r.横あふれ}px あふれている`);
          return `${r.割合.join(" / ") || `「${r.見出し}」`}${注.includes(堤防の字) ? "・堤防の字あり" : ""}`;
        },
      });
    }
  }

  let 通す = () => {};
  CASES.push({
    name: "深掘りの空中写真: 遅れて届いた絵は、届いてから写真の枠になる",
    path: `/deep?${TOYOSU}`, origin: NEXT_BASE, viewport: SP,
    setup: (page) => {
      const 合図 = new Promise((ok) => { 通す = ok; });
      return 止める((id, 確認) => !確認 && id === "gazo1"
        && (async (route) => { await 合図; await route.fallback(); }))(page);
    },
    async check(page) {
      const 前 = (await 見る(page)).枠.filter((w) => !w.絵);
      must(前.length === 1 && 前[0].破線 && !前[0].窓の字,
        `待つあいだの枠が「絵の無い枠」1 つでない: ${JSON.stringify(前)}`);
      await page.locator(".photo__era", { hasText: 前[0].年 }).click();
      must(await page.locator("#photoThen.frame--none").count() === 1, "待つあいだに、写真の枠になっている");
      通す();
      await 待つ(page, () => !document.querySelector("#photoThen.frame--none"), "遅れて届く絵の枠");
      枠を確かめる(await 見る(page));
      return `${前[0].年}: 待つあいだは破線、届いたら写真の枠`;
    },
  });

  // ⚠ **真ん中の印が、⚠ その地点の画素に重なること**（2026-12-29）。
  //   ⚠ **絵を px で置いていたので、⚠ 窓が 160px でない幅では印がずれていた**
  //     （⚠ 実測: 幅 320 で縦横とも 37.5px）。⚠ **文は「真ん中の点がこの地点です」と言っていた。**
  // ⚠ **地点の画素は、⚠ 住所の緯度・経度と絵の URL から、⚠ ここで計算する**（⚠ 画面の印付けを借りない）。
  // ⚠ **1 度ひらいて、⚠ 幅だけを変えていく**（⚠ 回転や窓の大きさを変えたときも合うこと）。
  // ⚠ **写真を読めないと枠が 2 つに減り、⚠ 窓は 160px より大きくなる。**⚠ そちらも見る。
  const 印のずれ = ([worldX, worldY]) => {   // 段 0 のタイルの位置。段 z では 2 の z 乗倍
    return [...document.querySelectorAll(".frame")].filter((f) => f.checkVisibility() && f.querySelector("img")).map((f) => {
      const win = f.querySelector(".frame__win"), w = win.getBoundingClientRect();
      const 印 = getComputedStyle(win, "::after"), 動き = new DOMMatrix(印.transform);
      const 縁 = 印.boxSizing === "border-box" ? 0 : 2 * parseFloat(印.borderLeftWidth);
      const 印x = w.left + win.clientLeft + parseFloat(印.left) + 動き.e + (parseFloat(印.width) + 縁) / 2;
      const 印y = w.top + win.clientTop + parseFloat(印.top) + 動き.f + (parseFloat(印.height) + 縁) / 2;
      const 絵 = [...f.querySelectorAll("img")].map((i) => {
        const [z, x, y] = i.src.match(/\/(\d+)\/(\d+)\/(\d+)\.\w+$/).slice(1).map(Number);
        return { i, z, r: i.getBoundingClientRect(), u: worldX * 2 ** z - x, v: worldY * 2 ** z - y };
      });
      const 点 = 絵.find((e) => e.u >= 0 && e.u < 1 && e.v >= 0 && e.v < 1);
      return { 年: f.querySelector(".frame__y").textContent.trim(),
        横: 印x - (点.r.left + 点.u * 点.r.width), 縦: 印y - (点.r.top + 点.v * 点.r.height),
        // ⚠ 窓に写っている広さ（⚠ 縮尺が違っても比べられるよう、⚠ 地球 1 周に対する割合）
        広さ: win.clientWidth / 点.r.width / 2 ** 点.z,
        印付け: f.querySelectorAll("img[data-point]").length === 1 && 点.i.hasAttribute("data-point"),
        埋まる: Math.min(...絵.map((e) => e.r.left)) <= w.left + 1 && Math.max(...絵.map((e) => e.r.right)) >= w.right - 1
          && Math.min(...絵.map((e) => e.r.top)) <= w.top + 1 && Math.max(...絵.map((e) => e.r.bottom)) >= w.bottom - 1 };
    });
  };
  for (const [名, 枠の数, 決める] of [
    ["9 つの枠", 9, () => null],
    ["写真を読めず 2 つに減った枠", 2, (id) => id !== "seamlessphoto" && 落とす],
  ]) CASES.push({
    name: `深掘りの空中写真: 真ん中の印が、どの幅でもその地点に重なる（${名}）`,
    path: `/deep?${TOYOSU}`, origin: NEXT_BASE, viewport: { width: 320, height: 667 },
    setup: 止める(決める),
    async check(page) {
      await 見る(page);
      const [lat, lon] = TOYOSU.slice(3).split(",").map(Number), worldPosition = tilePosition(lon, lat, 0);
      const 最大 = [];
      let 前の広さ = null;
      for (const width of [320, 360, 390, 430, 667, 1280]) {
        await page.setViewportSize({ width, height: 667 });
        await page.waitForTimeout(150);
        const 年ごと = new Map();
        const 押す = await page.locator(".photo__era:visible").all();
        for (const b of 押す.length ? 押す : [null]) {
          await b?.click();
          for (const w of await page.evaluate(印のずれ, worldPosition)) 年ごと.set(w.年, w);
        }
        const r = [...年ごと.values()];
        must(r.length === 枠の数, `幅 ${width}: 絵の枠が ${枠の数} でない: ${r.length}`);
        for (const w of r) {
          must(Math.abs(w.横) <= 2 && Math.abs(w.縦) <= 2,
            `幅 ${width}: ${w.年}の印が、その地点から横 ${w.横.toFixed(1)}px・縦 ${w.縦.toFixed(1)}px ずれている`);
          must(w.印付け, `幅 ${width}: ${w.年}で、その地点の 1 枚に data-point が付いていない`);
          must(w.埋まる, `幅 ${width}: ${w.年}の窓に、絵の無い端がある`);
          前の広さ ??= w.広さ;
          must(Math.abs(w.広さ / 前の広さ - 1) < 0.02, `幅 ${width}: ${w.年}だけ、写っている広さが違う`);
        }
        最大.push(`${width}: ${Math.max(...r.flatMap((w) => [Math.abs(w.横), Math.abs(w.縦)])).toFixed(1)}px`);
      }
      return `いちばん大きいずれ ${最大.join(" ／ ")}`;
    },
  });
}

// 「なぜこうなった」で、人の手が入った地形を読めないとき、自然の地形だけを黙って出さない（掟 §1）。
//   実際に黙っていた（2026-12-29）。盛土の説明が消えるだけで、手が入っていない土地と見分けられなかった。
//   ⚠ 「無い」（404・その点に面が無い）ときは、読めなかったと言わない。
{
  const 人工 = /\/xyz\/experimental_landformclassification2\//;
  const 読めなかった = /盛土・埋立・切土のデータは、うまく読み込めませんでした。/;
  for (const [名, する, 盛土, 言う] of [
    ["を読めて、区分がある", null, true, false],
    ["を、通信が落ちて読めない", (r) => r.abort(), false, true],
    ["を、500 で読めない", (r) => r.fulfill({ status: 500, body: "" }), false, true],
    ["の資料が無い（404）", (r) => r.fulfill({ status: 404, body: "" }), false, false],
    ["を読めて、この点に区分が無い", (r) => r.fulfill({ status: 200, contentType: "application/json",
      body: '{"type":"FeatureCollection","features":[]}' }), false, false],
  ]) CASES.push({
    name: `深掘りの「なぜこうなった」: 人の手が入った地形${名}`,
    path: `/deep?${TOYOSU}`, origin: NEXT_BASE, viewport: SP,
    setup: async (page) => { if (する) await page.route(人工, する); },
    async check(page) {
      await 待つ(page, () => document.querySelector("#why .elev"), "なぜこうなった");
      const r = await page.evaluate(() => ({
        頭: document.getElementById("gloss").textContent.trim(),
        区分: document.getElementById("term").textContent.trim(),
        見出し: [...document.querySelectorAll("#why .why__k, #why summary")].map((e) => e.textContent.trim()),
        字: document.getElementById("why").innerText,
      }));
      must(r.区分 === "国土地理院の区分：旧水部" && r.見出し.includes("この土地の成り立ち"),
        `読めている自然の地形まで変わった: ${JSON.stringify(r)}`);
      must(r.見出し.some((k) => k.startsWith("人の手が入った土地")) === 盛土,
        `人の手が入った地形の説明が、${盛土 ? "出ていない" : "出ている"}: ${JSON.stringify(r.見出し)}`);
      must(読めなかった.test(r.字) === 言う,
        言う ? `読めなかったことを黙っている: ${JSON.stringify(r.見出し)}` : `読めたか無いのに、読めなかったと言っている: ${r.字}`);
      return `${r.見出し.join(" ／ ")}${言う ? " ／ 読めなかったと言う" : ""}`;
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
    await 待つ(page, () => !document.getElementById("share").hidden, "判定");
    await page.locator("#save").click();
    await 待つ(page,
      () => document.getElementById("save").getAttribute("aria-pressed") === "true", "保存ずみ");
    await 町名が入る(page);   // リンクには町名も載る
    // ⚠ **一覧は画面になった**（2026-09-01）。⚠ **地図の上の板は無い。**
    await page.goto(`${NEXT_BASE}/saved.html`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(400);
    // ⚠ **リンクの道は、⚠ 合言葉の板の中に畳んである**（2026-08-29。`docs/adr/0072`）。
    //   ⚠ **入口を押して板を開き、⚠ 畳みを開いてから触る。**
    await リンクの道を開く(page);
    const 的 = await page.evaluate(() => {
      const h = document.getElementById("handOut");
      const r = h.getBoundingClientRect();
      return { 見える: h.checkVisibility(), 字: h.textContent.trim(),
               w: Math.round(r.width), h: Math.round(r.height) };
    });
    must(的.見える, "保存があるのに、別の端末へ渡す口が出ない");
    must(的.h >= 44, `渡す口が 44 を割っている: ${的.w}x${的.h}`);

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
    const 別 = await page.context().browser().newContext({ viewport: { width: 1440, height: 950 } });
    const p2 = await 別.newPage();
    await p2.goto(url.replace(/^https?:\/\/[^/]+/, NEXT_BASE), { waitUntil: "domcontentloaded" });
    // ⚠ **見せてから押してもらう一歩は無い**（2026-08-30）。⚠ **そのまま一覧へ進む。**
    await p2.waitForFunction(() => location.pathname.endsWith("/saved")
      && document.querySelectorAll("#listItems li").length > 0, null, { timeout: 20000 });
    const 後 = await p2.evaluate(() => ({
      見出し: document.querySelector(".list__h")?.textContent.trim() ?? "",
      言った: document.getElementById("listSaid").textContent.trim(),
      控え: JSON.parse(localStorage.getItem("konjaku-next-saved-v1") ?? "[]").length,
      入口: document.querySelector(".brand__name")?.getAttribute("href") === "./",
      URLに残る: !!location.hash,
      深掘り: [...document.querySelectorAll("#listItems a")].map((a) => a.getAttribute("href")),
    }));
    must(/件を足しました/.test(後.言った), `何を足したかを言っていない: ${後.言った}`);
    must(後.控え > 0, `足したのに、控えが増えていない（${後.控え} 件）`);
    // ⚠ **足したあとに `?take=` を残さない**（2026-08-30 に踏んだ）。
    //   ⚠ **残ると、⚠ 読み込み直しでまた同じ問いが出る。**
    //   ⚠ **履歴とアドレス欄に荷物が残り、⚠ そのまま共有すると場所を配る。**
    must(!後.URLに残る, "足したのに、URL に take= が残っている");
    // ⚠ **受け取ったあと、⚠ 深掘りへ行ける**（`docs/adr/0049`「PC は深掘りする場所」）
    must(後.深掘り.length > 0 && 後.深掘り.every((h) => /deep\?ll=/.test(h)),
      `受け取った場所から深掘りへ行けない: ${JSON.stringify(後.深掘り)}`);
    must(/保存した場所/.test(後.見出し), `一覧へ進んでいない: ${後.見出し}`);
    must(後.入口, "足したのに、アプリへ戻る道が無い");
    await 別.close();
    return `${url.length} 文字のリンク → ${後.控え} 件（「${後.言った}」）`;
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
    globalThis.__渡した = null;
    Object.defineProperty(navigator, "share", {
      configurable: true,
      value: async (d) => { globalThis.__渡した = d; },
    });
  }),
  async check(page) {
    await waitAnswer(page);
    await 待つ(page, () => !document.getElementById("share").hidden, "判定");
    await page.locator("#save").click();
    await 待つ(page,
      () => document.getElementById("save").getAttribute("aria-pressed") === "true", "保存ずみ");
    await 町名が入る(page);   // リンクには町名も載る
    // ⚠ **一覧は画面になった**（2026-09-01）。⚠ **地図の上の板は無い。**
    await page.goto(`${NEXT_BASE}/saved.html`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(400);
    await リンクの道を開く(page);
    await page.locator("#handOut").click();
    await page.waitForTimeout(600);

    const 渡した = await page.evaluate(() => globalThis.__渡した);
    must(渡した, "共有シートへ何も渡していない");
    const キー = Object.keys(渡した).sort().join(",");
    must(キー === "url", `URL 以外も渡している（${キー}）。貼ったときに 1 本につながる`);
    const 非ASCII = [...渡した.url].filter((c) => c.charCodeAt(0) > 126);
    must(非ASCII.length === 0,
      `渡したものに ASCII でない字が混ざっている: ${非ASCII.slice(0, 12).join("")}`);
    must(/\/take#\S/.test(渡した.url), `渡したものがリンクの形をしていない: ${渡した.url.slice(0, 60)}`);
    return `渡したのは ${キー} だけ（${渡した.url.length} 文字・ASCII でない字 0）`;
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
    await 待つ(page, () => document.querySelectorAll("#eras .era").length > 0, "年代のボタン");
    await 待つ(page, () => {
      const a = document.querySelector(".attrib__btn");
      return !!a && a.checkVisibility();
    }, "出典");
    await ひらく(page);   // 説明を上げると、積み上げの上の端が、印の高さまで来る
    await page.waitForTimeout(600);
    // ⚠ **印が板の段に入っていることを、⚠ 先に確かめる。**
    //   ⚠ **入っていなければ、⚠ この検査は何も見ていない**（⚠ 幅や板の高さが変われば外れる）。
    const 段に入っている = await page.evaluate(() => {
      const q = document.querySelector(".me").getBoundingClientRect();
      const b = document.getElementById("bottom").getBoundingClientRect();
      const y = q.y + q.height / 2;
      return { 入っている: y > b.top && y < b.bottom,
               印y: Math.round(y), 板y: Math.round(b.top), 板下: Math.round(b.bottom) };
    });
    must(段に入っている.入っている,
      `地点の印が板の範囲に入っていない（印 y=${段に入っている.印y} ／ 板 ${段に入っている.板y}〜${段に入っている.板下}）`
      + "。⚠ このままでは、⚠ この検査は何も見ていない");
    // ⚠ **地図が動いたかは、⚠ タイルの絵の位置で見る**（⚠ URL は引いただけでは変わらない）
    const 絵 = () => page.evaluate(() => {
      const im = document.querySelector('[data-layer="base"] :is([data-tile], img)');
      if (!im) return null;
      const q = im.getBoundingClientRect();
      return `${Math.round(q.x)},${Math.round(q.y)}`;
    });
    const 引く = async (x, y) => {
      const 前 = await 絵();
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x - 100, y - 100, { steps: 12 });
      await page.mouse.up();
      await page.waitForTimeout(300);
      const 後 = await 絵();
      return { 前, 後, 動いた: !!前 && 前 !== 後 };
    };
    const 印 = await page.evaluate(() => {
      const q = document.querySelector(".me").getBoundingClientRect();
      const t = document.elementFromPoint(Math.round(q.x + q.width / 2), Math.round(q.y + q.height / 2));
      return { x: Math.round(q.x + q.width / 2), y: Math.round(q.y + q.height / 2),
               覆う: t ? (t.id || t.className || t.tagName) : "無し" };
    });
    must(印.覆う !== "bottom",
      `地点の印が、板の透けている段に入っている（触ると ${印.覆う} が返る）`);
    const r = await 引く(印.x, 印.y);
    must(r.動いた, `地点の印から地図を引いても動かない（${r.前} のまま）`);

    // ⚠ **札の上では動かないこと**（⚠ 打ち消しすぎると、⚠ 今度は札を読めなくなる）
    const 札 = await page.evaluate(() => {
      const q = document.getElementById("gloss").getBoundingClientRect();
      return { x: Math.round(q.x + q.width / 2), y: Math.round(q.y + q.height / 2) };
    });
    const s = await 引く(札.x, 札.y);
    must(!s.動いた, `答えの字を引いたら、⚠ 背面の地図が動いた（${s.前} → ${s.後}）`);
    // ⚠ **出典は押せたままであること**
    const 出典 = await page.evaluate(() => {
      const a = document.querySelector(".attrib__btn");
      const q = a.getBoundingClientRect();
      const t = document.elementFromPoint(Math.round(q.x + q.width / 2), Math.round(q.y + q.height / 2));
      return { 押せる: !!(t && a.contains(t)), 触ると: t ? (t.id || t.className || t.tagName) : "無し" };
    });
    must(出典.押せる, `出典が押せなくなっている（触ると ${出典.触ると} が返る）`);
    return `印(${印.x},${印.y}) ${r.前} → ${r.後} ／ 札は動かさない ／ 出典は押せる`;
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
      await 待つ(page, () => document.querySelectorAll("#eras .era").length > 0, "年代のボタン");
      // ⚠ **いちばん高くなる状態で測る**（⚠ 畳んだままでは、⚠ 伸びたときを見られない）
      await ひらく(page);
      await なぜを開く(page);
      await page.waitForTimeout(500);
      const r = await page.evaluate(() => {
        const doc = document.documentElement;
        const 見える = (id) => {
          const e = document.getElementById(id);
          return e && e.checkVisibility() ? e.getBoundingClientRect() : null;
        };
        const bar = 見える("bar"), bottom = 見える("bottom"), gloss = 見える("gloss");
        // ⚠ **押せるものは 44 を割らない**（⚠ 幅が変わっても同じ）
        const 小さい = [...document.querySelectorAll("button, a[href], input")]
          .filter((e) => e.checkVisibility())
          .map((e) => ({ e, q: e.getBoundingClientRect() }))
          .filter(({ q }) => q.height < 44 || q.width < 44)
          .map(({ e, q }) => `${e.id || e.className || e.tagName}=${Math.round(q.width)}x${Math.round(q.height)}`);
        return {
          横あふれ: doc.scrollWidth - doc.clientWidth,
          柱幅: bottom ? Math.round(bottom.width) : null,
          検索幅: bar ? Math.round(bar.width) : null,
          答えが見える: !!gloss && gloss.top >= 0 && gloss.bottom <= innerHeight,
          答え字数: (document.getElementById("gloss")?.textContent ?? "").trim().length,
          小さい,
        };
      });
      // ⚠ **横へあふれない**（⚠ 本文が横に流れると、⚠ 読む順が崩れる）
      must(r.横あふれ === 0, `横へ ${r.横あふれ}px あふれている`);
      // ⚠ **柱と検索窓は同じ幅**（⚠ 片方だけ伸びると、⚠ 目の動きが揃わない）
      must(r.柱幅 === r.検索幅, `柱 ${r.柱幅}px と検索窓 ${r.検索幅}px の幅が違う`);
      // ⚠ **板が検索窓を押し出さないことは、⚠ ここでは見ない。**
      //   ⚠ **タブレットでは、⚠ 板が上限に届かない**（⚠ 実測: 文字 20px ＋「なぜそう言える？」を
      //   ⚠ 開いても、⚠ 1024x768 で板の上端 444px ／ 検索窓の下端 72px）。
      //   ⚠ **柱が 760px 広いので、⚠ 中身が縦に伸びない。**
      //   ⚠ **届かない主張を置くと、⚠ 「見ている」ように読めて、⚠ 何も見ていない**
      //   （⚠ 実際に、⚠ 上限を 3 倍にしても素通りした）。
      //   ⚠ **上限が効くのは狭い幅。**⚠ **それは 320px の検査が見ている。**
      must(r.答えが見える && r.答え字数 > 10,
        `答えの 1 文が画面に収まっていない（${r.答え字数} 字）`);
      must(r.小さい.length === 0, `44 を割る操作要素がある: ${r.小さい.join(" / ")}`);
      return `あふれ 0 ／ 柱 ${r.柱幅}px ／ 答え ${r.答え字数} 字 ／ 44 未満 0 個`;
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
    //   ⚠ **形は `saved.js` が読むものと同じ。**⚠ 食い違うと、⚠ 画面が 0 件から始まって気づける。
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
    await リンクの道を開く(page);
    await page.locator("#handOut").click();
    await 待つ(page, () => globalThis.__shared.length > 0, "共有シートへ渡すもの");
    const 渡した = await page.evaluate(() => globalThis.__shared[0]);
    // ⚠ **荷物は `#` に載る**（2026-08-30）。⚠ **`?` だと配信元へ届く。**
    must(渡した.url && /\/take#\S/.test(渡した.url), `リンクに中身が入っていない: ${渡した.url}`);
    must(!/[?&]take=/.test(渡した.url), `荷物がクエリに載っている: ${渡した.url.slice(0, 60)}`);
    // ⚠ **以前の上限（2000）なら、⚠ ここで「渡せません」になっていた**
    must(渡した.url.length > 2000,
      `100 件のリンクが 2000 文字以下（${渡した.url.length} 文字）。⚠ この検査は何も見ていない`);
    must(渡した.url.length <= 12000, `渡す上限を超えている（${渡した.url.length} 文字）`);
    // ⚠ **渡すのは URL だけ**（2026-08-31 に主張を入れ替えた）。
    //   ⚠ **前はここで「題と説明が要る」を守っていた。**⚠ **それが不具合のほうだった。**
    //   ⚠ **受け取ったアプリが 1 本の字につなげるので、⚠ 貼っても開けない**
    //     （⚠ Owner が実機で 2 度踏んだ）。⚠ **件数は、⚠ 渡す前の画面で見えている。**
    must(Object.keys(渡した).sort().join(",") === "url",
      `共有に URL 以外が混ざっている: ${Object.keys(渡した).join(",")}`);
    // ⚠ **地名を入れない**（⚠ 共有シートの先に地名が残る。⚠ `docs/adr/0008` の主旨）
    must(!/豊洲/.test(渡した.url), `共有の URL に地名が入っている: ${渡した.url.slice(0, 60)}`);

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
    await 待つ(page, () => !document.getElementById("crossDev")?.hidden, "別の端末への入口");
    await リンクの道を開く(page);
    const 前の数 = await page.evaluate(() => Number(sessionStorage.getItem("__shared") ?? 0));
    await page.locator("#handOut").click();
    await 待つ(page, () => document.getElementById("codeNote").textContent, "渡せない知らせ");
    const 後 = await page.evaluate(() => ({
      字: document.getElementById("codeNote").textContent.trim(),
      渡した数: Number(sessionStorage.getItem("__shared") ?? 0),
    }));
    must(後.渡した数 === 前の数, "長すぎるのに渡してしまった");
    must(/渡せません/.test(後.字), `長すぎるときに言っていない: ${後.字}`);
    return `100 件 = ${渡した.url.length} 文字を渡した ／ 1500 件は「${後.字}」`;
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
    await 待つ(page, () => !document.getElementById("share").hidden, "判定");
    // ⚠ **地図の側で、⚠ 柱の幅を控える**（⚠ 検索窓と答えの板）
    await page.locator("#save").click();
    await 待つ(page,
      () => document.getElementById("save").getAttribute("aria-pressed") === "true", "保存ずみ");
    const 地図 = await page.evaluate(() => {
      const w = (id) => Math.round(document.getElementById(id).getBoundingClientRect().width);
      return { 検索: w("bar"), 答え: w("bottom"), 画面: innerWidth };
    });
    // ⚠ **一覧は画面になった**（2026-09-01）。⚠ **地図の上の板は無い。**
    //   ⚠ **相手が変わっても、⚠ 主張は同じ**: ⚠ **柱の幅がそろっていること。**
    await page.goto(`${NEXT_BASE}/saved.html`, { waitUntil: "domcontentloaded" });
    await 待つ(page, () => document.querySelectorAll("#listItems li").length > 0, "一覧の行");
    const r = await page.evaluate(() => {
      const 一覧 = document.querySelector(".list").getBoundingClientRect();
      const 行 = document.querySelector("#listItems a").getBoundingClientRect();
      return { 一覧: Math.round(一覧.width), 行: Math.round(行.width), 画面: innerWidth };
    });
    // ⚠ **踏んだのは「行が画面の端まで伸びる」形**（⚠ 1398px。⚠ 目が 1400px 動いた）。
    //   ⚠ **そこを見る。**⚠ **地図側の柱と 1px までそろえることは、⚠ いまの製品は満たしていない**
    //   （⚠ 実測 2026-09-01・1280px: ⚠ 一覧 311px ／ 地図側の柱 608px）。
    //   ⚠ **これは今回の変更で起きたのではない。**⚠ **develop でも 311px。**
    //   ⚠ **そろえるかどうかは Owner 判断**なので、⚠ ここでは主張しない。
    must(r.一覧 < r.画面 * 0.7,
      `柱が画面いっぱいに広がっている（${r.一覧}px ／ 画面 ${r.画面}px）`);
    // ⚠ **行も柱の中に収まること**（⚠ 実際に踏んだのは、⚠ 行の幅が 1398px になった形）
    must(r.行 <= r.一覧, `行が柱からはみ出している（行 ${r.行}px ／ 柱 ${r.一覧}px）`);
    return `一覧 ${r.一覧}px ／ 地図側の柱 ${地図.検索}px（⚠ そろっていない。⚠ 元から）`
      + `／ 画面 ${r.画面}px ／ 行 ${r.行}px`;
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
  setup: (page) => 合言葉の口(page, { env: { HANDOFF_TTL_SEC: "600" } }),
  async check(page) {
    await waitAnswer(page);
    await 待つ(page, () => !document.getElementById("share").hidden, "判定");
    await page.locator("#save").click();
    await 待つ(page,
      () => document.getElementById("save").getAttribute("aria-pressed") === "true", "保存ずみ");
    // ⚠ **答えの字の大きさは、⚠ 地図の画面で先に控える**（2026-09-01）。
    //   ⚠ **合言葉は `/saved` へ移したので、⚠ そこに `#gloss` は無い。**
    //   ⚠ **主張は「合言葉が答えより大きい」。**⚠ **比べる相手は変えていない。**
    const 答えの字 = await page.evaluate(() =>
      Math.round(parseFloat(getComputedStyle(document.getElementById("gloss")).fontSize)));
    // ⚠ **一覧は画面になった**（2026-09-01）。⚠ **地図の上の板は無い。**
    await page.goto(`${NEXT_BASE}/saved.html`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(400);
    await page.locator("#crossDev").click();
    await 待つ(page, () => !document.getElementById("code").hidden, "合言葉の板");
    await page.locator("#byCode").click();
    await 待つ(page,
      () => document.getElementById("codeWord").textContent.trim().length > 0, "合言葉");
    const r = await page.evaluate(() => {
      const t = (id) => document.getElementById(id).textContent.trim();
      const 語 = document.getElementById("codeWord");
      const q = 語.getBoundingClientRect();
      return { 住所: t("codeUrl"), 合言葉: t("codeWord"), 断り: t("codeLeft"),
               渡し方: document.getElementById("codeWays").checkVisibility(),
               字の大きさ: Math.round(parseFloat(getComputedStyle(語).fontSize)),
               板の中: q.bottom <= innerHeight && q.top >= 0 };
    });
    // ⚠ **合言葉は本物が作る**ので、⚠ 字そのものは決め打ちしない。⚠ **形だけ見る**
    must(/^[0-9A-HJKMNP-TV-Z]{8}$/.test(r.合言葉), `合言葉の形が違う: ${r.合言葉}`);
    // ⚠ **画面が出した住所を、⚠ そのまま開く**（⚠ 字を突き合わせない）。
    //   ⚠ **本番では `/take.html` が `/take` へ 307 で寄せられる**（⚠ 実測 2026-08-30）。
    //   ⚠ **手元の配信は寄せないので、⚠ 字で見ていると、⚠ 本番と 1 手ずれても気づけない。**
    //   ⚠ **だから「出した住所が本当に開くか」を見る。**
    must(/\/take$/.test(r.住所), `受け取り口の住所が出ていない: ${r.住所}`);
    const 開いた = await page.evaluate(async (u) => {
      // ⚠ **開けないことを、⚠ 例外のまま投げない。**⚠ **何が起きたかを字で返す**
      //   （⚠ 「Failed to fetch」だけだと、⚠ 住所が悪いのか配信が落ちたのか分からない）。
      try {
        const res = await fetch(`${location.protocol}//${u}`, { redirect: "follow" });
        return { status: res.status, 字: (await res.text()) };
      } catch (e) { return { status: 0, 字: "", 失敗: String(e).slice(0, 80) }; }
    }, r.住所);
    must(開いた.status === 200,
      `画面が出した住所が開かない（${r.住所} → ${開いた.失敗 ?? 開いた.status}）`);
    must(/<h1[^>]*>合言葉で受け取る</.test(開いた.字),
      `画面が出した住所が、受け取り口ではない（${r.住所}）`);
    // ⚠ **ttl_sec から作っていること**（⚠ 600 秒 → 10 分。⚠ 直書きなら 5 分のまま）
    must(/^あと (10 分 0|9 分 5\d) 秒使えます$/.test(r.断り), `残り時間が ttl_sec から作られていない: ${r.断り}`);
    must(!/消えます/.test(r.断り), `「消えます」と言っている: ${r.断り}`);
    // ⚠ **合言葉が主役。**⚠ **答えの字より大きい**（⚠ 打ち写すもの）
    must(r.字の大きさ > 答えの字,
      `合言葉が主役になっていない（合言葉 ${r.字の大きさ}px ／ 答え ${答えの字}px）`);
    must(!r.渡し方, "合言葉が出たのに、渡し方のボタンも残っている");
    must(r.板の中, "合言葉が画面に収まっていない");
    return `${r.合言葉}（${r.字の大きさ}px）／ ${r.住所} ／ ${r.断り.slice(0, 22)}…`;
  },
});

CASES.push({
  // ⚠ **預けられなかったとき**（`CLAUDE.md` §4-1）。⚠ **できないことから書き始めない。**
  //   ⚠ **代わりにできること（リンク）を、⚠ 開いて見せる。**
  // ⚠ **こちらの都合を、⚠ 相手や回線の都合のように言わない**（⚠ 「取得できませんでした」と書かない）。
  name: "合言葉を出せなかったとき、リンクの道は使えると言う",
  path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport: SP,
  setup: (page) => 合言葉の口(page, { 落とす: 503 }),
  async check(page) {
    await waitAnswer(page);
    await 待つ(page, () => !document.getElementById("share").hidden, "判定");
    await page.locator("#save").click();
    await 待つ(page,
      () => document.getElementById("save").getAttribute("aria-pressed") === "true", "保存ずみ");
    // ⚠ **一覧は画面になった**（2026-09-01）。⚠ **地図の上の板は無い。**
    await page.goto(`${NEXT_BASE}/saved.html`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(400);
    await page.locator("#crossDev").click();
    await 待つ(page, () => !document.getElementById("code").hidden, "合言葉の板");
    await page.locator("#byCode").click();
    await 待つ(page, () => document.getElementById("codeNote").textContent.trim().length > 0, "断り");
    const r = await page.evaluate(() => {
      const link = document.getElementById("handOut");
      return { 断り: document.getElementById("codeNote").textContent.trim(),
               合言葉: document.getElementById("codeWord").textContent.trim(),
               本体が出ている: !document.getElementById("codeBody").hidden,
               リンクが見える: link.checkVisibility(),
               入口: document.getElementById("byCodeText").textContent.trim() };
    });
    must(r.リンクが見える, "代わりの道（リンク）が開いていない");
    must(!r.本体が出ている && !r.合言葉,
      `合言葉が出せていないのに、器だけ出している（${JSON.stringify(r.合言葉)}）`);
    // ⚠ **「取得できませんでした」と書かない**（⚠ 利用者の回線の話に読める）
    must(!/取得できません|通信できません|届いていません/.test(r.断り),
      `こちらの都合を、相手や回線の都合のように言っている: ${r.断り}`);
    must(r.断り === "合言葉を出せませんでした。「リンクを送る」は使えます。", `代わりにできることを言っていない: ${r.断り}`);
    must(r.入口 === "合言葉で共有", `入口の字が戻っていない: ${r.入口}`);
    return `「${r.断り.slice(0, 30)}…」／ リンクの道が開いている`;
  },
});

// ⚠ **合言葉の口は、⚠ 本物の `worker.js` を呼ぶ。**⚠ **偽なのは D1 だけ。**
//
// ⚠ **前は「契約どおり返す偽物」を手で書いていた**（2026-08-29 にやめた）。
//   ⚠ **手で書くと、⚠ 本物が返す形を変えたときに、⚠ 画面側の検査だけ古いまま通る**
//   （`CLAUDE.md` §3「同じ問いに答える実装を 2 つ持たない」）。
//   ⚠ **突き合わせるのではなく、⚠ 1 つにした。**
// ⚠ **これで確かめられるのは「画面と口が噛み合っている」まで。**
//   ⚠ **本物の D1 と話せるかは、⚠ 出したあとにしか分からない**（`CLAUDE.md` §1）。
export const 合言葉の口 = async (page, opts = {}) => {
  const W = { default: WORKER_NEXT };
  const db = fakeDb();
  const env = { DB: db, ...(opts.env ?? {}) };
  await page.route("**/api/handoff*", async (route) => 送る(route, W, env, opts));
  await page.route("**/api/handoff/*", async (route) => 送る(route, W, env, opts));
  return db;
};
const 送る = async (route, W, env, opts) => {
  if (opts.落とす) return route.fulfill({ status: opts.落とす, contentType: "application/json",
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
  await 待つ(page, () => document.getElementById("codeNote").textContent, `${id} を押したあとの知らせ`);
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
    await 合言葉の口(page);
    await page.addInitScript(({ hasGzip, scale }) => {
      if (!hasGzip) delete globalThis.CompressionStream;
      globalThis.sentLinks = []; navigator.share = async (d) => { sentLinks.push(d.url); };
      addEventListener("DOMContentLoaded", () => { document.documentElement.style.fontSize = `${scale * 100}%`; });
    }, { hasGzip, scale });
  },
  async check(page) {
    const reopen = async () => { await page.locator("#codeClose").click(); await リンクの道を開く(page); };
    await putPlaces(page, bothFail);
    await リンクの道を開く(page);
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
    await 待つ(page, () => document.getElementById("codeWord").checkVisibility() && document.getElementById("codeWord").textContent.length === 8, "減らしたあとの合言葉");
    await page.locator("#codeBack").click();
    await pressAndRead(page, "handOut", "tooManyForLink");
    // もっと減って、リンクでも渡せる。前の知らせは残さない
    await putPlaces(page, 3);
    await page.locator("#handOut").click();
    await 待つ(page, () => sentLinks.length === 1 && !document.getElementById("codeNote").textContent, "減らしたあとのリンク");
    return `${bothFail} か所はどちらも不可 → ${onlyLinkFails} か所は合言葉だけ → 3 か所はリンクも`;
  },
});

CASES.push({
  name: "合言葉が 2 度断られたあと、1 度めより多いままの一覧で、リンクが合言葉を勧め直さない",
  path: "/saved", origin: NEXT_BASE, viewport: SP,
  setup: (page) => 合言葉の口(page),
  async check(page) {
    await putPlaces(page, 1150); await リンクの道を開く(page);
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
    await 合言葉の口(page);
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
    await putPlaces(page, 800); await リンクの道を開く(page);
    await pressFromBottom("handOut"); await noticeIs("tooManyForLink");
    await putPlaces(page, 3); await pressFromBottom("handOut");
    await 待つ(page, () => sentLinks.length === 1 && !document.getElementById("codeNote").textContent, "減らしたあとのリンク");
    const range = await boardRange(), top = await boardTop();
    await mustBeLong(range);
    must(top >= range - 1, `知らせを消しただけで、板が動いた: いちばん下は ${range}px、いまは ${top}px`);
    // 前の知らせも無いとき
    const bottom = await pressFromBottom("handOut");
    await mustBeLong(bottom);
    await 待つ(page, () => sentLinks.length === 2, "送ったリンク");
    must(await boardTop() === bottom, `知らせが無いのに、板が動いた: ${bottom} → ${await boardTop()}`);
    // 合言葉を出せなかった
    await pressFromBottom("byCode"); await noticeIs("出せない");
    must(await isNoticeInside(), "「合言葉を出せませんでした」が、画面の外に在る");
    // 使えなくなった合言葉から、渡し方へ戻したとき
    page.isFailing = false; await pressFromBottom("byCode");
    await 待つ(page, () => document.getElementById("codeWord").checkVisibility() && document.getElementById("codeWord").textContent.length === 8, "合言葉");
    must(await page.evaluate(() => !document.getElementById("codeNote").textContent), "合言葉が出たのに、前の知らせが残っている");
    await page.evaluate(() => { const board = document.getElementById("code"); board.scrollTop = board.scrollHeight; });
    await putPlaces(page, 4); await noticeIs("変わった");
    must(await isNoticeInside(), "「保存した場所が変わりました」が、画面の外に在る");
    // 閉じて開くと、知らせは無い
    await page.locator("#codeClose").click(); await リンクの道を開く(page);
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
    await 合言葉の口(page);
    page.isFailing = true;
    await page.route("**/api/handoff", (r) => (page.isFailing ? fail(r) : r.fallback()));
    await 上限を縮める(page);
    await page.addInitScript((scale) => {
      globalThis.sentLinks = []; navigator.share = async (d) => { sentLinks.push(d.url); };
      addEventListener("DOMContentLoaded", () => { document.documentElement.style.fontSize = `${scale * 100}%`; });
    }, scale);
  },
  async check(page) {
    await putPlaces(page, 800); await リンクの道を開く(page);
    // どの順に押しても、使えない渡し方を勧めない
    await pressAndRead(page, "byCode", "codeFailedNoLink"); await pressAndRead(page, "handOut", "tooManyForLink");
    await pressAndRead(page, "byCode", "codeFailedNoLink"); await pressAndRead(page, "handCopy", "tooManyForLink");
    await pressAndRead(page, "byCode", "codeFailedNoLink");
    if (label === "390px") { await page.waitForTimeout(3000); must(await page.evaluate(() => document.getElementById("codeNote").textContent === KonjakuAnswer.SHARE.codeFailedNoLink), "読み終わる前に、知らせが消えた"); }
    // 減って、リンクで渡せる。前の知らせは残さず、合言葉が出ないときの字は「リンクを送る」を勧める
    await putPlaces(page, 3); await page.locator("#handOut").click();
    await 待つ(page, () => sentLinks.length === 1 && !document.getElementById("codeNote").textContent, "減らしたあとのリンク");
    await pressAndRead(page, "byCode", "出せない");
    // 大きすぎると分かっている量なら、ほかのわけで出せなくても「少したってから」と言わない
    page.isFailing = false; await putPlaces(page, 1200); await pressAndRead(page, "byCode", "tooManyForBoth");
    page.isFailing = true; await pressAndRead(page, "byCode", "tooManyForBoth");
    return "合言葉 → リンク → 合言葉 と押しても、食い違わない";
  },
});

CASES.push({
  name: "受け取り口で合言葉を打つと、そのまま一覧へ進む",
  path: "/take", origin: NEXT_BASE, viewport: PC,
  setup: (page) => 合言葉の口(page),
  async check(page) {
    // ⚠ **預けるところから、⚠ 本物の口を通す**（⚠ 合言葉を手で決めない）。
    const code = await page.evaluate(async () => {
      const 圧縮 = async (t) => {
        const s = new Blob([t]).stream().pipeThrough(new CompressionStream("gzip"));
        return KonjakuSaved.bytes2b64(new Uint8Array(await new Response(s).arrayBuffer()));
      };
      const list = [
        { lat: 35.65531, lon: 139.79672, name: "東京都江東区豊洲三丁目", value: "旧水部", at: 3 },
        { lat: 35.64, lon: 139.79, name: "東京都江東区東雲一丁目", value: "埋立地", at: 2 },
      ];
      const payload = await KonjakuSaved.toText(list, 圧縮);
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
    await 待つ(page, () => document.querySelectorAll("#listItems li").length > 0, "一覧の行");
    const r = await page.evaluate(() => ({
      道: location.pathname,
      // ⚠ **言ったあと、⚠ URL から数を落とす**（⚠ 読み込み直しで、⚠ また同じことを言わない）
      残る: new URL(location.href).searchParams.has("added"),
      言った: document.getElementById("listSaid").textContent.trim(),
      見える: document.getElementById("listSaid").checkVisibility(),
      行: document.querySelectorAll("#listItems li").length,
      名前: (JSON.parse(localStorage.getItem("konjaku-next-saved-v1") ?? "[]")[0] ?? {}).name,
      控え: JSON.parse(localStorage.getItem("konjaku-next-saved-v1") ?? "[]").length,
    }));
    must(/\/saved$/.test(r.道), `一覧へ進んでいない（いま ${r.道}）`);
    must(r.控え === 2, `足したのに控えが 2 件でない（${r.控え} 件）`);
    must(r.行 === 2, `一覧に並んでいない（${r.行} 行）`);
    must(r.名前 === "東京都江東区豊洲三丁目", `名前が欠けている: ${JSON.stringify(r.名前)}`);
    // ⚠ **押したのに無言にしない**（`docs/adr/0026`）
    must(r.見える && /2 件を足しました/.test(r.言った),
      `何を足したかを言っていない: ${JSON.stringify(r.言った)}`);
    must(!r.残る, "言ったあとも URL に数が残っている（⚠ 読み込み直しで、また同じことを言う）");
    return `${code} を小文字と区切りつきで打って ${r.道} へ ／「${r.言った}」`;
  },
});

// ---- 地図を開いたまま、ほかのタブで保存した場所が変わったとき（docs/adr/0065 の追記） ----
//   前は、開いたときの一覧を丸ごと書いていたので、ほかのタブで足したものが消え、外したものが戻った。
//   1 つの器に 2 つのタブを開いて見る。最初から浦安が 1 件入っている。
//   待つのは、いつも画面か控えの変化。決まった時間では待たない。
//   別の器で開くので、走り終わりの「外へ出た本数」には入らない（判定の材料は地理院から取っている）。
const 控えの鍵 = "konjaku-next-saved-v1";
const 点の名 = { 豊洲: [35.6553, 139.7967], 浦安: [35.6536, 139.9021], 春日部: [35.9756, 139.7523], 東雲: [35.64, 139.79] };
const 点にする = (名, 足す = {}) => ({ lat: 点の名[名][0], lon: 点の名[名][1], name: 名, value: "低地", meiji: null, at: 1, ...足す });
// 押したあと、控えに書き終わるまで待つ。同じ順番の列に並び、自分の番が来たら、先の分は終わっている
const waitForWrite = (t) => t.evaluate((k) => navigator.locks.request(k, () => {}), 控えの鍵);
// 控えを変える順番を、このタブが持ったままにする。放すのは releaseTurn()
const holdTurn = (t) => t.evaluate((k) => new Promise((held) => {
  navigator.locks.request(k, () => new Promise((release) => { window.releaseTurn = release; held(); }));
}), 控えの鍵);
const タブで見る = async (page, 見る, { 控え = JSON.stringify([点にする("浦安")]) } = {}) => {
  const 器 = await page.context().browser().newContext({ viewport: SP, serviceWorkers: "block",
    storageState: { cookies: [], origins: [{ origin: NEXT_BASE, localStorage: [{ name: 控えの鍵, value: 控え }] }] } });
  const 例外 = [];
  try {
    await 合言葉の口(器);
    await 器.route("**/api/events", (r) => r.fulfill({ status: 204, body: "" }));
    await 器.route((u) => /\.(png|jpg)$/.test(u.pathname), (r) => r.abort());   // 絵は見ない
    // 町名は手元で返す。止めておくこともできる（止めた.聞かれた を待ってから、止めた.放す() で返す）
    const 止めた = { 待ち: null, 放す: () => {}, 届いた: () => {} };
    止めた.止める = () => {
      止めた.待ち = new Promise((f) => { 止めた.放す = f; });
      止めた.聞かれた = new Promise((f) => { 止めた.届いた = f; });
    };
    await 器.route("**://mreversegeocoder.gsi.go.jp/**", async (r) => {
      const 待ち = 止めた.待ち;
      止めた.届いた();
      await 待ち;
      await r.fulfill({ status: 200, contentType: "application/json",
        headers: { "access-control-allow-origin": "*" }, body: JSON.stringify({ results: { lv01Nm: "届いた町名" } }) });
    });
    // 町名を読み終えて、その続きまで走ったことの印
    await 器.addInitScript(() => {
      const 元 = Response.prototype.json;
      Response.prototype.json = async function () {
        const v = await 元.call(this);
        if (/LonLatToAddress/.test(this.url)) setTimeout(() => { window.町名を読んだ = true; });
        return v;
      };
    });
    const 開く = async (path, { 知らせを止める = false, withoutLocks = false } = {}) => {
      const t = await 器.newPage();
      if (withoutLocks) await t.addInitScript(() => Object.defineProperty(navigator, "locks", { value: undefined }));
      t.on("pageerror", (e) => 例外.push(String(e).slice(0, 160)));
      t.数えた = [];   // このタブが送った計測
      t.on("request", (q) => { if (/\/api\/events$/.test(q.url())) t.数えた.push(JSON.parse(q.postData())); });
      if (知らせを止める)
        await t.addInitScript(() => addEventListener("storage", (e) => e.stopImmediatePropagation(), true));
      await t.goto(NEXT_BASE + path, { waitUntil: "domcontentloaded" });
      return t;
    };
    const 地図 = async (名, opts) => {
      const t = await 開く(`/?ll=${点の名[名]}`, opts);
      await waitAnswer(t);
      await 待つ(t, () => !document.getElementById("share").hidden, "判定");
      return t;
    };
    const 印 = (t) => t.evaluate(() => document.getElementById("save").getAttribute("aria-pressed") === "true");
    const 印を待つ = (t, 要る, 何) => t.waitForFunction(
      (v) => document.getElementById("save").getAttribute("aria-pressed") === v, String(要る), { timeout: 8000 })
      .catch(() => { throw new Error(`${何}: 印が「${要る ? "保存ずみ" : "保存"}」にならない`); });
    const 押す = async (t) => { const 前 = await 印(t); await t.locator("#save").click(); await 印を待つ(t, !前, "押した"); };
    const 生 = (t) => t.evaluate((k) => localStorage.getItem(k), 控えの鍵);
    const 読む = async (t) => JSON.parse(await 生(t));
    const 名を引く = (r) => Object.keys(点の名).find((n) => Math.hypot(r.lat - 点の名[n][0], r.lon - 点の名[n][1]) < 0.0004) ?? "?";
    const 同じ = async (t, 要る, 何) => {
      const 在る = (await 読む(t)).map(名を引く).sort();
      must(在る.join() === [...要る].sort().join(), `${何}: 控えが ${在る.length} 件（${在る.join("・")}）。${要る.length} 件（${要る.join("・")}）のはず`);
    };
    const 預ける = (t, list) => t.evaluate(async (list) => {
      const res = await fetch("/api/handoff", { method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ payload: await KonjakuSaved.toText(list, null) }) });
      return (await res.json()).code;
    }, list);
    const r = await 見る({ 開く, 地図, 印, 印を待つ, 押す, 生, 読む, 同じ, 預ける, 止めた });
    must(!例外.length, `JSエラー: ${例外[0]}`);
    return r;
  } finally { await 器.close(); }
};

for (const [名, 見る, opts] of [
  ["ほかのタブで受け取った場所が、地図で保存しても消えない", async ({ 開く, 地図, 押す, 同じ, 預ける }) => {
    const A = await 地図("豊洲"), B = await 開く("/take");
    await B.locator("#recvIn").fill(await 預ける(B, [点にする("春日部"), 点にする("東雲")]));
    await B.locator("#recvGo").click();
    await B.waitForURL(/\/saved/);
    await 同じ(B, ["浦安", "春日部", "東雲"], "受け取った");
    await 押す(A);
    await 同じ(A, ["浦安", "春日部", "東雲", "豊洲"], "地図で保存した");
    return "3 件に 1 件足して 4 件";
  }],
  ["ほかのタブの地図で保存した場所が、地図で保存しても消えない", async ({ 地図, 押す, 同じ }) => {
    const A = await 地図("豊洲"), B = await 地図("春日部");
    await 押す(B);
    await 押す(A);
    await 同じ(A, ["浦安", "春日部", "豊洲"], "両方で保存した");
    await 押す(B);   // 外す
    await 同じ(B, ["浦安", "豊洲"], "片方で外した");
    return "1 件に両方で足して 3 件・片方を外して 2 件";
  }],
  ["ほかのタブで外した場所が、地図で保存しても戻らない", async ({ 地図, 押す, 同じ }) => {
    const A = await 地図("豊洲"), B = await 地図("浦安");
    await 押す(B);
    await 押す(A);
    await 同じ(A, ["豊洲"], "ほかのタブで外してから保存した");
    return "外したまま・足した 1 件だけ";
  }],
  ["同じ場所を両方のタブで保存しても 2 件にならず、先に保存したほうが残る", async ({ 地図, 押す, 同じ, 読む, 印 }) => {
    const A = await 地図("豊洲", { 知らせを止める: true }), B = await 地図("豊洲");
    await 押す(B);
    await B.waitForFunction((k) => /届いた町名/.test(localStorage.getItem(k)), 控えの鍵);
    const 前 = (await 読む(B)).find((r) => r.name === "届いた町名");
    must(!await 印(A), "知らせを止めたのに、印が変わった（この検査が何も見ていない）");
    await 押す(A);
    await 同じ(A, ["浦安", "豊洲"], "両方で同じ場所を保存した");
    must((await 読む(A)).some((r) => r.at === 前.at && r.name === 前.name), "先に保存したほうが、書き換わった");
    return "2 件のまま・時刻も町名も先のもの";
  }],
  ["ほかのタブで保存した・外したら、地図の印も合う", async ({ 地図, 押す, 印を待つ, 印, 同じ }) => {
    const A = await 地図("豊洲"), B = await 地図("豊洲");
    await 押す(B); await 印を待つ(A, true, "ほかのタブで保存した");
    await 押す(A); await 印を待つ(B, false, "ほかのタブで外した");
    await 同じ(A, ["浦安"], "片方で足して、もう片方で外した");
    // 「戻る」で画面がそのまま返るとき、しまわれていた間の知らせは届かない
    const C = await 地図("豊洲", { 知らせを止める: true });
    await 押す(A); await 印を待つ(B, true, "もう一度保存した");
    must(!await 印(C), "知らせを止めたのに、印が変わった（この検査が何も見ていない）");
    await C.evaluate(() => dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
    await 印を待つ(C, true, "「戻る」で返ってきた");
    return "保存・外す・「戻る」の 3 通りとも合う";
  }],
  ["町名が届くのを待つあいだに、ほかのタブで変わっても巻き戻さない", async ({ 地図, 押す, 同じ, 読む, 止めた }) => {
    // 知らせが届く前でも守れること（届けば手持ちも新しくなるので、書き方の誤りが隠れる）
    const A = await 地図("豊洲", { 知らせを止める: true }), B = await 地図("春日部");
    止めた.止める(); await 押す(A); await 止めた.聞かれた;
    止めた.待ち = null; await 押す(B); await B.waitForFunction(() => window.町名を読んだ);
    止めた.放す(); await A.waitForFunction(() => window.町名を読んだ);
    await 同じ(A, ["浦安", "春日部", "豊洲"], "待つあいだに、ほかのタブで足した");
    must((await 読む(A)).filter((r) => r.name === "届いた町名").length === 2, "町名が書き足されていない");
    // 待つあいだに、ほかのタブで外された
    await A.evaluate(() => { window.町名を読んだ = false; });
    await 押す(A);   // 外す
    止めた.止める(); await 押す(A); await 止めた.聞かれた;
    const C = await 地図("豊洲"); await 押す(C);
    await 同じ(C, ["浦安", "春日部"], "ほかのタブで外した");
    止めた.放す(); await A.waitForFunction(() => window.町名を読んだ);
    await 同じ(A, ["浦安", "春日部"], "外したあとに町名が届いた");
    return "足されたものは残り、町名は入り、外されたものは戻らない";
  }],
  ["受け取りの返事を待つあいだに、ほかのタブで保存しても消えない", async ({ 開く, 地図, 押す, 同じ, 預ける }) => {
    const B = await 開く("/take"), A = await 地図("豊洲");
    const 合言葉 = await 預ける(B, [点にする("春日部")]);
    let 放す; const 待ち = new Promise((f) => { 放す = f; });
    await B.route("**/api/handoff/*", async (r) => { await 待ち; await r.fallback(); });
    await B.locator("#recvIn").fill(合言葉); await B.locator("#recvGo").click();
    await 押す(A); 放す();
    await B.waitForURL(/\/saved/);
    await 同じ(B, ["浦安", "春日部", "豊洲"], "待つあいだに保存した");
    return "1 件に両方から足して 3 件";
  }],
  // 読んでから書くまでに間があくと、必ず重なる。順番を待たない書き方では、毎回どれかが消える
  ...[
    ["町名の書き足しと受け取り", "map"], ["受け取りと町名の書き足し", "take"], ["保存を押した瞬間と受け取り", "press"], ["受け取りと保存を押した瞬間", "receive"],
  ].map(([title, slowSide]) => [`2 つのタブの書き込みが重なっても、どちらも残る: ${title}`, async ({ 開く, 地図, 押す, 同じ, 読む, 預ける, 止めた }) => {
    const B = await 開く("/take"), A = await 地図("豊洲"), code = await 預ける(B, [点にする("春日部")]);
    let sendReply; const replied = new Promise((f) => { sendReply = f; });
    await B.route("**/api/handoff/*", async (r) => { await replied; await r.fallback(); });
    await B.locator("#recvIn").fill(code); await B.locator("#recvGo").click();
    const isPress = slowSide === "press" || slowSide === "receive";
    if (!isPress) { 止めた.止める(); await 押す(A); await 止めた.聞かれた; }
    const writeOnMap = () => isPress ? A.evaluate(() => { setTimeout(() => document.getElementById("save").click()); }) : 止めた.放す();
    const isMapFirst = slowSide === "map" || slowSide === "press";
    await (isMapFirst ? A : B).evaluate((key) => {   // 控えを読んでから 300ms、ほかのことをしない
      const original = Storage.prototype.getItem;
      Storage.prototype.getItem = function (k) { const v = original.call(this, k); if (k === key && !window.hasPaused) { window.hasPaused = true; const end = performance.now() + 300; while (performance.now() < end); } return v; };
    }, 控えの鍵);
    await (isMapFirst ? writeOnMap() : sendReply());
    await new Promise((f) => setTimeout(f, 120));   // 先の側が、読み終えて止まっているあいだ
    await (isMapFirst ? sendReply() : writeOnMap());
    await B.waitForURL(/\/saved/); await A.waitForFunction(() => window.町名を読んだ);
    await B.waitForFunction((k) => /届いた町名/.test(localStorage.getItem(k)), 控えの鍵, { timeout: 5000 }).catch(() => {});
    await 同じ(B, ["浦安", "春日部", "豊洲"], title);
    must((await 読む(B)).some((r) => r.name === "届いた町名"), "町名の書き足しが消えた");
    return "3 件とも在り、町名も入った";
  }]),
  ["2 つのタブから同時に 300 件ずつ足しても、1 件も消えない", async ({ 開く }) => {
    const tabs = [await 開く("/take"), await 開く("/take")];
    const failed = await Promise.all(tabs.map((t, side) => t.evaluate(async (side) => {
      let count = 0;
      for (let i = 0; i < 300; i++) if (!(await KonjakuSaved.change(localStorage, (list) => KonjakuSaved.add(list, { lat: 30 + i / 100, lon: 130 + side, at: i }))).ok) count++;
      return count;
    }, side)));
    const count = await tabs[0].evaluate(() => KonjakuSaved.load(localStorage).list.length);
    must(count === 601 && !failed.some(Boolean), `601 件のはずが ${count} 件（書けなかったと返したもの ${failed.join("・")}）`);
    return "601 件";
  }],
  ["順番が来るまで「保存しました」と言わず、2 秒で来なければ「保存できませんでした」と言い、あとから書かない", async ({ 開く, 地図, 同じ, 預ける, 印 }) => {
    const holder = await 開く("/about"), B = await 開く("/take"), A = await 地図("豊洲"), code = await 預ける(B, [点にする("春日部")]);
    await holdTurn(holder);
    await A.locator("#save").click();
    const early = await A.locator("#did").textContent();
    must(!early && !await 印(A), `書く前に、書けたと言っている: ${early}`);
    await 待つ(A, () => document.getElementById("did").textContent === "この端末に保存できませんでした", "保存できなかったと言う");
    must(!await 印(A), "書けていないのに「保存ずみ」と出ている");
    await B.locator("#recvIn").fill(code); await B.locator("#recvGo").click();
    await 待つ(B, () => document.getElementById("gotTitle").textContent === "この端末に保存できませんでした" && document.getElementById("gotTitle").checkVisibility(), "受け取りも、保存できなかったと言う");
    await holder.evaluate(() => window.releaseTurn());
    // 順番が空いたあと、同じ列に並んで自分の番が来るまで待つ。前の分が残っていれば、先に書かれている
    await holder.evaluate((k) => navigator.locks.request(k, () => {}), 控えの鍵);
    await 同じ(A, ["浦安"], "順番が空いたあと");
    await A.locator("#save").click(); await 待つ(A, () => document.getElementById("did").textContent.startsWith("この端末に保存しました"), "もう一度押せば保存できる");
    await 同じ(A, ["浦安", "豊洲"], "もう一度押した");
    return "言ったとおり、控えは 1 件のまま。もう一度押すと 2 件";
  }],
  ["保存を押してすぐ、ほかの画面へ移っても・閉じても残る（順番を待っているあいだでも）", async ({ 開く, 地図, 同じ }) => {
    const holder = await 開く("/about");
    for (const isHeld of [false, true]) for (const [how, leave] of [["移る", () => { document.getElementById("save").click(); location.href = "/about"; }], ["閉じる", null]]) {
      const A = await 地図("豊洲");
      if (isHeld) await holdTurn(holder);
      if (leave) { await A.evaluate(leave); await A.waitForURL(/\/about/); }
      else { await A.evaluate(() => document.getElementById("save").click()); await A.close({ runBeforeUnload: true }); while (!A.isClosed()) await new Promise((f) => setTimeout(f, 20)); }
      await 同じ(holder, ["浦安", "豊洲"], `${how}（${isHeld ? "ほかのタブが順番を持ったまま" : "ふつう"}）`);
      if (isHeld) await holder.evaluate(() => window.releaseTurn());
      await holder.evaluate((k) => KonjakuSaved.change(localStorage, (list) => list.filter((r) => r.name === "浦安")), 控えの鍵);
      if (leave) await A.close();
    }
    return "4 通りとも残る";
  }],
  ["順番待ちが無いブラウザでも、保存・外す・元に戻す・受け取りができる", async ({ 開く, 地図, 押す, 同じ, 預ける }) => {
    const A = await 地図("豊洲", { withoutLocks: true }), B = await 開く("/take", { withoutLocks: true });
    must(await A.evaluate(() => !navigator.locks) && await B.evaluate(() => !navigator.locks), "順番待ちを無くせていない（この検査が何も見ていない）");
    await 押す(A); await 押す(A); await 同じ(A, ["浦安"], "外した");
    await A.locator("#did button").click(); await 同じ(A, ["浦安", "豊洲"], "元に戻した");
    await B.locator("#recvIn").fill(await 預ける(B, [点にする("春日部")])); await B.locator("#recvGo").click(); await B.waitForURL(/\/saved/);
    await 同じ(B, ["浦安", "春日部", "豊洲"], "受け取った");
    return "4 つともできる";
  }],
  ["控えが読めないときは、保存でも受け取りでも上書きしない", async ({ 開く, 地図, 印, 生 }) => {
    const 元 = "読めない控え";
    const A = await 地図("豊洲");
    await A.locator("#save").click(); await waitForWrite(A);
    must(await 生(A) === 元, `読めない控えを、地図の保存が上書きした: ${(await 生(A)).slice(0, 80)}`);
    must(!await 印(A), "書いていないのに「保存ずみ」と出ている");
    const B = await 開く("/take#" + "1" + Buffer.from(JSON.stringify([[35.64, 139.79, "東雲", "低地", 1]])).toString("base64url"));
    await Promise.race([B.waitForURL(/\/saved/), B.locator("#recvGot").waitFor({ state: "visible" })]);
    must(await 生(B) === 元, `読めない控えを、受け取りが上書きした: ${(await 生(B)).slice(0, 80)}`);
    must(/保存できませんでした/.test(await B.locator("#gotTitle").textContent()), "残せなかったことを言っていない");
    return "どちらも元の字のまま";
  }, { 控え: "読めない控え" }],
]) CASES.push({
  name: `${名}（2 つのタブ）`, path: "/about", origin: NEXT_BASE, viewport: SP,
  check: (page) => タブで見る(page, 見る, opts),
});

// ---- 一覧（/saved）を開いたまま、ほかのタブで保存した場所が変わったとき ----
//   前は、開いたときの一覧を出し続け、別の端末へ渡す荷物にも古い一覧を入れていた。
const 一覧 = (t) => t.evaluate(() => {
  const 見える = (id) => document.getElementById(id).checkVisibility();
  return { 行: [...document.querySelectorAll("#listItems a")].map((e) => e.getAttribute("href")), 件: document.getElementById("listN").textContent,
    名: [...document.querySelectorAll("#listItems .list__name")].map((e) => e.textContent),
    空: 見える("listEmpty"), 空の字: document.querySelector(".list__emptyH").textContent, 断り: 見える("listNote"),
    入口: 見える("crossDev"), 板: 見える("code"), 合言葉: document.getElementById("codeWord").textContent.trim() };
});
const 行が = (t, n, 何) => t.waitForFunction((n) => document.querySelectorAll("#listItems li").length === n, n, { timeout: 8000 })
  .catch(async () => { throw new Error(`${何}: 一覧が ${(await 一覧(t)).行.length} 行のまま（${n} 行のはず）`); });
const 置く = (t, list) => t.evaluate(([k, v]) => localStorage.setItem(k, v),
  [控えの鍵, typeof list === "string" ? list : JSON.stringify(list)]);
// 合言葉の荷物を、受け取る側と同じ道で開く
const 荷物の件数 = (t, 合言葉) => t.evaluate(async (c) => {
  const { payload } = await (await fetch(`/api/handoff/${c}`)).json();
  const 解凍 = (x) => new Response(new Blob([KonjakuSaved.b642bytes(x)]).stream().pipeThrough(new DecompressionStream("gzip"))).text();
  return (await KonjakuSaved.fromText(payload, 解凍)).length;
}, 合言葉);
const 合言葉を出す = async (t) => {
  if (!(await 一覧(t)).板) await t.locator("#crossDev").click();
  await t.locator("#byCode").click();
  await 待つ(t, () => document.getElementById("codeWord").textContent.trim().length === 8, "合言葉");
  return (await 一覧(t)).合言葉;
};
const 共有を控える = (t) => t.evaluate(() => { window.渡した = []; navigator.share = async (d) => { window.渡した.push(d.url); }; });
const たくさん = (n, から = 0) => Array.from({ length: n }, (_, i) => ({ lat: 34 + (i + から) * 0.01, lon: 135, name: `場所 ${i + から}`, value: "低地", meiji: null, at: 1 }));

for (const [名, 見る, opts] of [
  ["開いたままの一覧に、ほかのタブで保存した・外した場所が合う", async ({ 開く, 地図, 押す }) => {
    const L = await 開く("/saved"), B = await 地図("豊洲");
    await 行が(L, 1, "開いた");
    await L.locator("#listItems a").focus();
    await L.evaluate(() => { window.元の行 = document.activeElement; });
    await 押す(B); await 行が(L, 2, "ほかのタブで保存した");
    await L.waitForFunction(() => document.querySelector("#listItems .list__name").textContent === "届いた町名");
    const 増えた = await 一覧(L);
    must(増えた.件 === "2 件", `件数の字が合わない: ${増えた.件}`);
    must(await L.evaluate(() => window.元の行.isConnected && document.activeElement === window.元の行), "変わっていない行を作り直した（フォーカスが飛ぶ）");
    // 合言葉を出したあとに増えたら、古い合言葉は消し、わけを言う。勝手には送らない
    let 預けた = 0; L.on("request", (q) => { if (/\/api\/handoff$/.test(q.url())) 預けた++; });
    const 語 = await 合言葉を出す(L);
    const C = await 地図("春日部"); await 押す(C); await 行が(L, 3, "合言葉を出したあとに保存した");
    const 後 = await 一覧(L);
    const 断り = () => L.locator("#codeNote").textContent();
    must(後.板 && !後.合言葉 && 預けた === 1 && await 断り() === "保存した場所が変わりました。もう一度「合言葉で共有」を押してください。", `出したあとに増えたら: ${JSON.stringify(後)} ${預けた} 回・${await 断り()}`);
    const 次 = await 合言葉を出す(L);
    must(次 !== 語 && 預けた === 2 && await 断り() === "保存した場所が変わったので、新しい合言葉を出しました。" && await 荷物の件数(L, 次) === 3, `押し直したら: ${次} ${預けた} 回・${await 断り()}`);
    await 押す(B); await 押す(C); await 行が(L, 1, "ほかのタブで外した");
    must(L.数えた.length === 1 && L.数えた[0].event_type === "page_load", `計測が ${L.数えた.length} 本（1 本のはず）`);
    return "1 → 2 → 3 → 1 行・フォーカスはそのまま・計測は 1 本";
  }],
  ["知らせが届いていなくても、渡す荷物はいまの控え", async ({ 開く, 生 }) => {
    const L = await 開く("/saved", { 知らせを止める: true }), B = await 開く("/about");
    await 行が(L, 1, "開いた");
    await 置く(B, たくさん(3));
    must((await 一覧(L)).行.length === 1, "知らせを止めたのに、一覧が変わった（この検査が何も見ていない）");
    const n = await 荷物の件数(L, await 合言葉を出す(L));
    must(n === 3 && (await 一覧(L)).行.length === 3, `合言葉の荷物が ${n} 件・一覧が ${(await 一覧(L)).行.length} 行（どちらも 3 のはず）`);
    await 共有を控える(L);
    await L.locator("#codeBack").click();
    await 置く(B, たくさん(4));
    await L.locator("#handOut").click();
    await L.waitForFunction(() => window.渡した.length === 1);
    const m = await L.evaluate(async () => {
      const 解凍 = (x) => new Response(new Blob([KonjakuSaved.b642bytes(x)]).stream().pipeThrough(new DecompressionStream("gzip"))).text();
      return (await KonjakuSaved.fromText(new URL(window.渡した[0]).hash.slice(1), 解凍)).length;
    });
    must(m === 4 && JSON.parse(await 生(L)).length === 4, `リンクの荷物が ${m} 件（4 件のはず）`);
    return "合言葉 3 件・リンク 4 件";
  }],
  ["控えが読めなくなったら、空も古い一覧も渡さない", async ({ 開く, 生 }) => {
    const L = await 開く("/saved", { 知らせを止める: true }), B = await 開く("/about");
    let 預けた = 0; L.on("request", (q) => { if (/\/api\/handoff$/.test(q.url())) 預けた++; });
    await 合言葉を出す(L); await L.locator("#codeBack").click(); await 共有を控える(L);
    await 置く(B, "読めない控え");
    await L.locator("#handOut").click();
    await L.waitForFunction(() => window.渡した.length || !document.querySelector("#listItems li"));
    const r = await 一覧(L);
    must(!(await L.evaluate(() => window.渡した.length)), "読めないのに、リンクを渡した");
    must(r.空の字 === "この端末に保存した場所を、読めませんでした" && r.空 && !r.入口 && !r.板, `読めないことを言っていない: ${JSON.stringify(r)}`);
    must(await 生(L) === "読めない控え", "一覧の画面が控えを書き換えた");
    // 読めるようになったら戻り、0 件の字も元どおり
    await 置く(B, [点にする("浦安")]);
    await L.evaluate(() => dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
    await 行が(L, 1, "読めるようになった");
    // 合言葉の口も同じ
    await 置く(B, "読めない控え"); const 前 = 預けた;
    await L.locator("#crossDev").click();
    await L.waitForFunction(() => !document.getElementById("code").hidden || !document.querySelector("#listItems li"));
    await L.evaluate(() => document.getElementById("byCode").click()); await L.waitForTimeout(300);
    must(預けた === 前 && !(await 一覧(L)).板, "読めないのに、合言葉を預けた");
    await 置く(B, []);
    await L.evaluate(() => dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
    must((await 一覧(L)).空の字 === "まだ 1 件も保存していません", `0 件の字に戻らない: ${(await 一覧(L)).空の字}`);
    return "リンクも合言葉も渡さず、読めないと言う";
  }],
  ["一覧が 0 件から増えた・0 件になったとき、渡す口も合う", async ({ 開く, 地図, 押す }) => {
    const L = await 開く("/saved"), B = await 地図("豊洲");
    const 零 = await 一覧(L);
    must(零.空 && !零.入口 && !零.断り && 零.件 === "", `0 件の画面が違う: ${JSON.stringify(零)}`);
    await 押す(B); await 行が(L, 1, "0 件から増えた");
    const 一 = await 一覧(L);
    must(!一.空 && 一.入口 && 一.断り && 一.件 === "1 件", `1 件の画面が違う: ${JSON.stringify(一)}`);
    must(await 荷物の件数(L, await 合言葉を出す(L)) === 1, "増えたあとに渡せない");
    await L.locator("#codeClose").focus();
    await 押す(B); await 行が(L, 0, "0 件になった");
    const 戻 = await 一覧(L);
    must(戻.空 && !戻.入口 && !戻.断り && !戻.板 && 戻.件 === "", `0 件に戻した画面が違う: ${JSON.stringify(戻)}`);
    must(await L.evaluate(() => document.activeElement.id) === "phoneBack", `フォーカスが行き先を失った: ${await L.evaluate(() => document.activeElement.tagName)}`);
    // 合言葉を待つあいだに 0 件になったら、板を出さない
    await 押す(B); await 行が(L, 1, "もう一度増えた");
    let 放す; const 待ち = new Promise((f) => { 放す = f; });
    let 来た; const 預けに来た = new Promise((f) => { 来た = f; });
    await L.route("**/api/handoff", async (q) => { 来た(); await 待ち; await q.fallback(); });
    await L.locator("#crossDev").click(); await L.locator("#byCode").click(); await 預けに来た;
    await 押す(B); await 行が(L, 0, "待つあいだに 0 件になった");
    放す(); await L.waitForFunction(() => document.getElementById("byCodeText").textContent === "合言葉で共有");
    must(!(await 一覧(L)).板, "渡すものが無いのに、合言葉の板が出た");
    return "0 → 1 → 0 件・板も口もフォーカスも合う";
  }, { 控え: "[]" }],
  ["一覧が変わっても、見ている位置とフォーカスが飛ばない", async ({ 開く }) => {
    const L = await 開く("/saved"), B = await 開く("/about");
    await 行が(L, 30, "開いた");
    await L.locator("#listItems a").nth(15).focus();
    await L.evaluate(() => window.scrollTo(0, 700));
    const 見る = () => L.evaluate(() => ({ y: Math.round(document.activeElement.getBoundingClientRect().top), 名: document.activeElement.querySelector(".list__name")?.textContent }));
    const 前 = await 見る();
    const 今 = [...たくさん(4, 100), ...たくさん(30)].filter((x) => x.name !== "場所 2" && x.name !== "場所 20");
    await 置く(B, 今); await 行が(L, 32, "上に 4 件足し、2 件外した");
    // 1 コマ描いてから見る（ブラウザの自動の調整も済んだあと）
    await L.evaluate(() => new Promise((f) => requestAnimationFrame(() => requestAnimationFrame(f))));
    const 後 = await 見る();
    must(後.名 === 前.名 && Math.abs(後.y - 前.y) <= 1, `見ていた行が動いた: ${JSON.stringify(前)} → ${JSON.stringify(後)}`);
    must((await 一覧(L)).名.join() === 今.map((x) => x.name).join(), "並びが控えと違う");
    await 置く(B, 今.filter((x) => x.name !== 前.名)); await 行が(L, 31, "見ていた行を外した");
    must((await 見る()).名 === "場所 16", `外した行の次へ移っていない: ${(await 見る()).名}`);
    return `${前.名} が ${前.y}px のまま・外すと次の行へ`;
  }, { 控え: JSON.stringify(たくさん(30)) }],
  ["一覧が「戻る」でそのまま返ってきたら、いまの控えに合う", async ({ 開く }) => {
    const L = await 開く("/saved", { 知らせを止める: true }), B = await 開く("/about");
    await 置く(B, たくさん(2));
    must((await 一覧(L)).行.length === 1, "知らせを止めたのに、一覧が変わった（この検査が何も見ていない）");
    await L.evaluate(() => dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
    await 行が(L, 2, "「戻る」で返ってきた");
    must(L.数えた.length === 1, `計測が ${L.数えた.length} 本（1 本のはず）`);
    return "1 → 2 行・計測は 1 本";
  }],
]) CASES.push({
  name: `${名}（2 つのタブ・一覧）`, path: "/about", origin: NEXT_BASE, viewport: SP,
  check: (page) => タブで見る(page, 見る, opts),
});

// ---- 保存を押した直後の 1 行と、元に戻す（2026-12-30） ----
const 言った = (t) => t.evaluate(() => {
  const d = document.getElementById("did"), 口 = d.querySelector(".did__go"), s = document.getElementById("save");
  return { 字: d.querySelector("span")?.textContent ?? "", 口: 口?.checkVisibility() ? 口.textContent : "",
    先: 口?.getAttribute("href") ?? null, 印: s.innerText.replace(/\s+/g, " ").trim(), 役: d.getAttribute("role") };
});
const 言うはず = async (t, 要る, 何) => {
  const r = await 言った(t);
  for (const k of Object.keys(要る)) must(r[k] === 要る[k], `${何}: ${k}が「${r[k]}」。「${要る[k]}」のはず`);
};
const 保存の数 = (t) => t.数えた.filter((e) => e.event_type === "save_place").length;
const 書けなくする = (t) => t.evaluate(() => {
  window.元の書き方 = Storage.prototype.setItem;
  Storage.prototype.setItem = () => { throw new DOMException("満杯", "QuotaExceededError"); };
});
const 書けるようにする = (t) => t.evaluate(() => { Storage.prototype.setItem = window.元の書き方; });
const 三件 = JSON.stringify([点にする("春日部", { at: 3 }), 点にする("豊洲", { at: 2, meiji: "水面", gloss: "説明" }), 点にする("浦安")]);
const した字 = { 字: "この端末に保存しました", 口: "保存した場所を見る →", 先: "./saved", 印: "★ 保存" };
const 外した字 = { 字: "保存した場所から外しました", 口: "元に戻す", 印: "☆ 保存" };
for (const [名, 見る, opts] of [
  ["保存した直後に、町名を待たずに、残ったことと見返す道が出る", async ({ 地図, 読む, 止めた }) => {
    const A = await 地図("豊洲");
    await 言うはず(A, { 字: "", 口: "", 印: "☆ 保存", 役: "status" }, "押す前");
    止めた.止める();
    await A.locator("#save").click(); await waitForWrite(A); await 止めた.聞かれた;
    await 言うはず(A, した字, "町名を待つあいだ");
    must((await 読む(A)).length === 2, "控えに足されていない");
    止めた.放す();
    await A.waitForFunction((k) => JSON.parse(localStorage.getItem(k))[0].name, 控えの鍵);
    await 言うはず(A, した字, "町名が届いたあと");
    must(保存の数(A) === 1, `save_place が ${保存の数(A)} 本（1 本のはず）`);
    await A.locator("#did a").click(); await A.waitForURL(/\/saved$/);
    return "町名の前に 1 行と道・押すと一覧へ";
  }],
  ["外しているあいだに届いた町名も、元に戻すと残る", async ({ 地図, 読む, 止めた }) => {
    const A = await 地図("豊洲");
    止めた.止める();
    await A.locator("#save").click(); await waitForWrite(A); await 止めた.聞かれた;
    await A.locator("#save").click(); await waitForWrite(A); await 言うはず(A, 外した字, "外した");
    await A.evaluate(() => { window.町名を読んだ = false; });
    止めた.放す(); await A.waitForFunction(() => window.町名を読んだ);
    must((await 読む(A)).length === 1, "届いた町名が、外した場所を戻した");
    await A.locator("#did button").click(); await waitForWrite(A);
    const 名前 = (await 読む(A))[0].name;
    must(名前 && 名前 !== "浦安", `戻した場所に町名が無い: ${名前}`);
    return `「${名前}」が残る`;
  }],
  ["戻すのは、画面の写しではなく、外す直前の控え", async ({ 開く, 地図 }) => {
    const A = await 地図("豊洲", { 知らせを止める: true }), B = await 開く("/about");
    const 今 = 三件.replace('"豊洲"', '"ほかで届いた町名"');
    await B.evaluate(([k, v]) => localStorage.setItem(k, v), [控えの鍵, 今]);
    await A.locator("#save").click(); await waitForWrite(A); await A.locator("#did button").press("Enter"); await waitForWrite(A);
    must(await A.evaluate((k) => localStorage.getItem(k), 控えの鍵) === 今, "ほかのタブで入った町名が、戻したら消えた");
    await 言うはず(A, { 字: "", 口: "", 印: "★ 保存" }, "戻した");
    must(await A.evaluate(() => document.activeElement.id) === "save", "押した口が消えて、行き先を失った");
    must(保存の数(A) === 0, "元に戻しただけなのに、保存として数えた");
    return "ほかのタブで入った町名ごと戻る・数えない";
  }, { 控え: 三件 }],
  ["端末に書けないとき、保存したと言わない", async ({ 地図, 生 }) => {
    const A = await 地図("豊洲"), 前 = await 生(A);
    await 書けなくする(A); await A.locator("#save").click(); await waitForWrite(A);
    await 言うはず(A, { 字: "この端末に保存できませんでした", 口: "", 印: "☆ 保存" }, "書けない");
    must(await 生(A) === 前 && 保存の数(A) === 0, "書けていないのに、控えが変わったか、保存として数えた");
    await 書けるようにする(A); await A.locator("#save").click(); await waitForWrite(A);
    await 言うはず(A, した字, "書けるようになって、もう一度");
    // 外したあと、戻すときだけ書けない。控えは持ったままで、もう一度押せる
    await A.locator("#save").click(); await waitForWrite(A); await 書けなくする(A); await A.locator("#did button").click(); await waitForWrite(A);
    await 言うはず(A, { 字: "この端末に保存できませんでした", 口: "元に戻す", 印: "☆ 保存" }, "戻せない");
    await 書けるようにする(A); await A.locator("#did button").click(); await waitForWrite(A);
    await 言うはず(A, { 字: "", 印: "★ 保存" }, "もう一度戻した");
    // 外せなかったら、印は保存ずみのまま
    await 書けなくする(A); await A.locator("#save").click(); await waitForWrite(A);
    await 言うはず(A, { 字: "この端末から外せませんでした", 口: "", 印: "★ 保存" }, "外せない");
    await 書けるようにする(A); await A.locator("#save").click(); await waitForWrite(A);
    await 言うはず(A, 外した字, "書けるようになって、外し直した");
    return "☆ のまま・数えない・書けるようになれば保存できる";
  }],
  ["控えが壊れて読めないとき、地図はそう言い、書かない。読めるようになれば消える", async ({ 地図, 開く, 生 }) => {
    const 読めない字 = { 字: "この端末に保存した場所を、読めませんでした", 口: "" };
    const A = await 地図("豊洲"), B = await 開く("/about");
    const 置く = (字) => B.evaluate(([k, v]) => localStorage.setItem(k, v), [控えの鍵, 字]);
    await A.locator("#save").click(); await waitForWrite(A);
    await 言うはず(A, { ...読めない字, 印: "☆ 保存" }, "開いたときから壊れている");
    must(await 生(A) === "{" && 保存の数(A) === 0, "読めない控えを書き換えたか、数えた");
    await 置く(三件); await 待つ(A, () => !document.getElementById("did").textContent, "読めるようになったら、1 行が消えること");
    // 保存ずみの印が出たあとで壊れた。印は変えない（端末の中が変わっていない）
    await 言うはず(A, { 印: "★ 保存" }, "読めるようになった");
    await 置く("{"); await A.locator("#save").click(); await waitForWrite(A);
    await 言うはず(A, { ...読めない字, 印: "★ 保存" }, "外そうとしたら壊れていた");
    // 戻すときに壊れていたら、控えは持ったまま。直れば戻せる
    await 置く(三件); await 待つ(A, () => !document.getElementById("did").textContent, "1 行が消えること");
    await A.locator("#save").click(); await waitForWrite(A); const 外した = await 生(A);
    await 置く("{"); await A.locator("#did button").click(); await waitForWrite(A);
    await 言うはず(A, { ...読めない字, 口: "元に戻す", 印: "☆ 保存" }, "戻そうとしたら壊れていた");
    must(await 生(A) === "{", "壊れた控えに書いた");
    must(外した !== 三件 && 保存の数(A) === 0, "外れていないか、数えた");
    return "足す・外す・戻すの 3 とおりで、書かずに言う";
  }, { 控え: "{" }],
  ["1 行は、場所が変わるか、ほかのタブで印が変わったら消える", async ({ 地図, 印を待つ, 押す }) => {
    const A = await 地図("豊洲"), B = await 地図("豊洲");
    await 押す(A); await 印を待つ(B, true, "A で保存した");
    await 押す(B); await 印を待つ(A, false, "B で外した");
    await 言うはず(A, { 字: "", 口: "" }, "B で外されたあとの A");
    await 言うはず(B, 外した字, "外した B");
    await 押す(A); await 印を待つ(B, true, "A で保存し直した");
    await 言うはず(B, { 字: "", 口: "" }, "A で保存し直されたあとの B");
    // 外した直後で見る。保存した直後だと、印が ☆ に変わるだけで消えてしまい、場所の分を見ていない
    await 押す(A); await 言うはず(A, 外した字, "場所を変える前");
    const 箱 = await A.locator("#map").boundingBox(), y = 箱.y + 箱.height * .3, x = 箱.x + 箱.width / 2;
    await A.mouse.move(x, y); await A.mouse.down(); await A.mouse.move(x - 150, y, { steps: 6 }); await A.mouse.up();
    await 待つ(A, () => !document.getElementById("did").textContent, "場所を変えたあと、1 行が消えること");
    return "どれも消える";
  }],
  ["順番を待つあいだに続けて押しても、効くのは初めの 1 回だけ", async ({ 地図, 読む }) => {
    const A = await 地図("豊洲"), 元 = await 読む(A);
    // 順番を持ったまま、続けて押す。放すのは押し終えてから
    const pressWhileWaiting = async (...selectors) => {
      await A.evaluate(([k, list]) => navigator.locks.request(k, () => { for (const s of list) document.querySelector(s).click(); }), [控えの鍵, selectors]);
      await waitForWrite(A);
    };
    await pressWhileWaiting("#save", "#save");
    await 言うはず(A, 外した字, "外すを 2 回");
    must((await 読む(A)).length === 2, "外すを 2 回押したら、1 件だけ外れていない");
    await pressWhileWaiting("#did button", "#save");
    await 言うはず(A, { 字: "", 口: "", 印: "★ 保存" }, "元に戻す、保存の順");
    must(JSON.stringify(await 読む(A)) === JSON.stringify(元), "元に戻したものが、前と違う");
    await pressWhileWaiting("#save");
    await pressWhileWaiting("#save", "#did button");
    await 言うはず(A, した字, "保存、元に戻すの順");
    must((await 読む(A)).length === 3 && 保存の数(A) === 1, `二重に足したか、数えた: ${(await 読む(A)).length} 件・${保存の数(A)} 回`);
    return "外す・元に戻す・保存の、どれも 1 回分";
  }, { 控え: 三件 }],
  ["順番を待つあいだに場所が変わったら、別の場所の下で「保存しました」と言わない。保存は残る", async ({ 地図, 印を待つ, 同じ }) => {
    const A = await 地図("豊洲");
    // 移った先の答えが出るまで、書くのを待たせる。2 秒であきらめる時計は止める（遅い機械で、先に「書けない」になる）
    await A.evaluate(() => { const real = globalThis.setTimeout; globalThis.setTimeout = (f, ms, ...rest) => (ms === 2000 ? 0 : real(f, ms, ...rest)); });
    await holdTurn(A);
    await A.locator("#save").click();
    await A.evaluate(([latitude, longitude]) => Object.defineProperty(navigator, "geolocation", { configurable: true,
      value: { getCurrentPosition: (done) => done({ coords: { latitude, longitude } }) } }), 点の名.浦安);
    await A.click("#here");
    await 印を待つ(A, true, "保存ずみの浦安へ移った");   // 豊洲はまだ書けていない。★ になるのは浦安だけ
    await 同じ(A, ["浦安"], "書く前");
    await A.evaluate(() => window.releaseTurn());
    await A.waitForFunction(() => window.町名を読んだ);   // 町名を聞くのは、書けて、1 行を決めたあと
    await 言うはず(A, { 字: "", 口: "", 印: "★ 保存" }, "浦安で待っている");
    await 同じ(A, ["浦安", "豊洲"], "書いたあと");
    must(保存の数(A) === 1, "保存として数えていない");
    return "黙って、豊洲は保存ずみ";
  }],
  ["控えを変えるときに例外が出ても、押せないまま残らない（保存・元に戻す・受け取り）", async ({ 開く, 地図, 同じ, 預ける }) => {
    // 次の 1 回だけ、変えるときに投げる。投げたことは、受け手の無い失敗として届く
    const throwOnce = (t) => t.evaluate(() => {
      const real = KonjakuSaved.change;
      window.threw = false;
      addEventListener("unhandledrejection", (e) => { if (e.reason?.message === "わざと") { e.preventDefault(); window.threw = true; } }, { once: true });
      KonjakuSaved.change = (store) => { KonjakuSaved.change = real; return real(store, () => { throw new Error("わざと"); }); };
    });
    const threw = (t) => 待つ(t, () => window.threw, "わざと投げた例外");
    const A = await 地図("豊洲"), B = await 開く("/take"), code = await 預ける(B, [点にする("春日部")]);
    await throwOnce(A); await A.locator("#save").click(); await threw(A);
    await 言うはず(A, { 字: "", 口: "", 印: "☆ 保存" }, "保存で例外が出た");
    await A.locator("#save").click(); await waitForWrite(A); await 言うはず(A, した字, "もう一度、保存を押した");
    await A.locator("#save").click(); await waitForWrite(A);
    await throwOnce(A); await A.locator("#did button").click(); await threw(A);
    await 言うはず(A, 外した字, "元に戻すで例外が出た");
    await A.locator("#did button").click(); await waitForWrite(A); await 言うはず(A, { 字: "", 印: "★ 保存" }, "もう一度、元に戻すを押した");
    await throwOnce(B); await B.locator("#recvIn").fill(code); await B.locator("#recvGo").click(); await threw(B);
    must(await B.locator("#recvGo").isEnabled(), "受け取りで例外が出たら、「受け取る」が押せないまま残った");
    await B.locator("#recvGo").click(); await B.waitForURL(/\/saved/);
    await 同じ(B, ["浦安", "春日部", "豊洲"], "もう一度、受け取った");
    return "3 つとも、もう一度押せばできる";
  }],
]) CASES.push({
  name: `${名}（保存の 1 行）`, path: "/about", origin: NEXT_BASE, viewport: SP,
  check: (page) => タブで見る(page, 見る, opts),
});

// 1 行とボタンの形。字を 2 倍にしても押せて、切れず、横にはみ出さない。
for (const [幅, 高, 倍] of [[320, 640, 1], [390, 844, 1], [1280, 800, 1], [320, 640, 2], [390, 844, 2], [1280, 800, 2]]) CASES.push({
  name: `保存の 1 行とボタンが、切れず、重ならず、44px を割らない（${幅}px${倍 > 1 ? "・字 200%" : ""}）`,
  path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport: { width: 幅, height: 高 },
  async check(page) {
    await waitAnswer(page);
    if (倍 > 1) await page.evaluate((b) => { document.documentElement.style.fontSize = `${b * 100}%`; }, 倍);
    const 測る = (何, 道) => page.evaluate(({ 何, 道, 倍 }) => {
      const 悪い = [], 板 = document.getElementById("card").getBoundingClientRect();
      const 見える = (e) => e?.checkVisibility();
      const 的 = [["保存", "#save"], ["この場所を共有", "#share"], ["くわしく", ".act__deep"], ["1 行の口", ".did__go"]]
        .map(([n, s]) => [n, document.querySelector(s)]).filter(([, e]) => 見える(e)).map(([n, e]) => [n, e, e.getBoundingClientRect()]);
      for (const [n, e, r] of 的) {
        if (r.height < 44 || r.width < 44) 悪い.push(`${n}が ${r.width}x${r.height}`);
        if (r.left < 板.left || r.right > 板.right || e.scrollWidth > e.clientWidth + 1) 悪い.push(`${n}がはみ出す・切れる`);
        for (const [m, , q] of 的) if (m > n && r.left < q.right - 1 && q.left < r.right - 1 && r.top < q.bottom - 1 && q.top < r.bottom - 1) 悪い.push(`${n}と${m}が重なる`);
      }
      if (document.documentElement.scrollWidth > innerWidth) 悪い.push("横にはみ出す");
      const 一行 = document.getElementById("did").getBoundingClientRect();
      // 押した結果が見えないと、保存できたか分からない。答えの段と、下の帯の外に出す
      const 帯 = document.querySelector(".tabs"), 狭い = getComputedStyle(帯).position === "fixed", 下 = 狭い ? 帯.getBoundingClientRect().top : innerHeight;
      if (道 !== null && (一行.top < 0 || 一行.bottom > 下 + 1 || 一行.height < 10)) 悪い.push(`1 行が画面に見えていない（${一行.top | 0}〜${一行.bottom | 0} ／ ${下 | 0}）`);
      if (道 !== null && 狭い && 一行.bottom > 板.top + 1) 悪い.push("1 行が、答えの段に重なる");
      // 狭い幅では浮いた保存の左に並ぶので、320px では「した」と「見る」で 2 段になる。それぞれの字の途中では折らない
      const lines = (e) => { const q = document.createRange(); q.selectNodeContents(e); return new Set([...q.getClientRects()].map((r) => Math.round(r.top))).size; };
      if (倍 === 1 && (一行.height > (innerWidth < 360 ? 64 : 45) || [...document.getElementById("did").children].some((e) => lines(e) > 1))) 悪い.push(`1 行が折れている（${一行.height}px）`);
      const 口 = document.querySelector(".did__go");
      if (道 !== null && !!見える(口) !== 道) 悪い.push(`1 行の口が${道 ? "出ていない" : "出ている"}`);
      return 悪い.length ? `${何}: ${悪い.join("・")}` : "";
    }, { 何, 道, 倍 });
    const 出た = [await 測る("押す前", null)];
    await page.locator("#save").click(); await waitForWrite(page);
    // 広い幅は、保存した場所の一覧への道を持たない（docs/adr/0077）
    出た.push(await 測る("保存した", 幅 < 700));
    await page.locator("#save").click(); await waitForWrite(page); 出た.push(await 測る("外した", true));
    must(!出た.some(Boolean), 出た.filter(Boolean).join(" ／ "));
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
    await page.evaluate((k) => new Promise((held) => { navigator.locks.request(k, () => new Promise((ok) => { window.releaseWrite = ok; held(); })); }), 控えの鍵);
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
      await 待つ(page, () => document.getElementById("card").scrollTop > 0, "板を下へ送ること");
      await page.mouse.wheel(0, -5000);
      await 待つ(page, () => document.getElementById("card").scrollTop === 0, "板をいちばん上まで送ること");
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
    await 待つ(page, late, "境目と色の一覧");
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
const 壊れ = '[{"lat":35.65';
CASES.push({
  name: `壊れた控えに、どの画面も書かず、「無い」と言わない（途中で切れた字）`, path: "/about", origin: NEXT_BASE, viewport: SP,
  check: (page) => タブで見る(page, async ({ 開く, 地図, 生 }) => {
    const 字 = "この端末に保存した場所を、読めませんでした";
    const そのまま = async (t, 何) => must(await 生(t) === 壊れ, `${何}が、壊れた控えを書き換えた: ${await 生(t)}`);
    const A = await 地図("豊洲");
    await A.locator("#save").click(); await waitForWrite(A); await 言うはず(A, { 字 }, "地図"); await そのまま(A, "地図");
    let 預けた = 0;
    const L = await 開く("/saved"); L.on("request", (q) => { if (/\/api\/handoff/.test(q.url())) 預けた++; });
    const 見る = () => L.evaluate(() => ({ 字: document.querySelector(".list__emptyH").textContent,
      添え: document.querySelector(".list__emptyP").checkVisibility(), 件: document.getElementById("listN").textContent,
      渡す口: document.getElementById("crossDev").checkVisibility() || document.getElementById("code").checkVisibility() }));
    const l = await 見る();
    must(l.字 === 字 && !l.添え && l.件 === "" && !l.渡す口, `一覧の言い方が違う: ${JSON.stringify(l)}`);
    // 隠れている口も、直に押して、預けも書きもしないこと
    await L.evaluate(() => { for (const id of ["crossDev", "byCode", "handOut", "handCopy"]) document.getElementById(id).click(); });
    await L.waitForTimeout(300);
    must(!預けた && !(await 見る()).渡す口, "読めないのに、渡す口が動いた"); await そのまま(L, "一覧");
    const 荷 = "1" + Buffer.from(JSON.stringify([[35.64, 139.79, "東雲", "低地", 1]])).toString("base64url");
    const T = await 開く("/take#" + 荷);
    await T.locator("#recvGot").waitFor({ state: "visible" });
    must(await T.locator("#gotTitle").textContent() === "この端末に保存できませんでした"
      && await T.locator("#gotBody").textContent() === 字, `受け取り口の理由が違う: ${await T.locator("#gotBody").textContent()}`);
    await そのまま(T, "受け取り口");
    const D = await 開く(`/deep?${TOYOSU}`); await waitAnswer(D); await そのまま(D, "読み物");
    return "地図・一覧・受け取り口・読み物の 4 つとも、元の字のまま";
  }, { 控え: 壊れ }),
});
CASES.push({
  name: "一部だけ読めない控えは、読めない行を残したまま、足して外せる", path: "/about", origin: NEXT_BASE, viewport: SP,
  check: (page) => タブで見る(page, async ({ 開く, 地図, 押す, 読む }) => {
    const 行 = { name: "座標の無い場所" };
    const A = await 地図("豊洲");
    const 残る = async (数, 何) => {
      const 今 = await 読む(A);
      must(今.length === 数 && 今.filter((r) => JSON.stringify(r) === JSON.stringify(行)).length === 1, `${何}: ${JSON.stringify(今)}`);
    };
    await 押す(A); await 残る(3, "足した"); await 押す(A); await 残る(2, "外した");
    const L = await 開く("/saved");
    must(await L.locator("#listItems li").count() === 1 && await L.locator("#listN").textContent() === "1 件", "戻れない行を並べたか、数えた");
    return "一覧は 1 件・端末には 2 行";
  }, { 控え: JSON.stringify([点にする("浦安"), { name: "座標の無い場所" }]) }),
});
// 読める行が 0 件になっても、書くのを止めない。止めると、最後の 1 件を外したあと、戻すことも足すこともできない。
//   受け取るときと、読める行が無いまま足すときは test/unit/saved.test.mjs が見る。
const 読めない行 = { name: "座標の無い場所" };
CASES.push({
  name: "一部の行だけ読めない控えで、外す → 元に戻す → 別の場所を保存（読めない行は残る）", path: "/about", origin: NEXT_BASE, viewport: SP,
  check: (page) => タブで見る(page, async ({ 開く, 地図, 押す, 印を待つ, 生 }) => {
    const A = await 地図("豊洲"), O = await 地図("豊洲"), 前 = await 生(A);
    await 押す(A); await 言うはず(A, 外した字, "外した");
    must(await 生(A) === JSON.stringify([読めない行]), `外したあとの控えが違う: ${await 生(A)}`);
    await 印を待つ(O, false, "ほかのタブで外した");
    // 読める場所が 0 件のあいだ、一覧は「無い」と言わない
    const L = await 開く("/saved");
    must(await L.locator(".list__emptyH").textContent() === "この端末に保存した場所を、読めませんでした" && !await L.locator("#crossDev").isVisible(), "読めない行だけのときの、一覧の言い方が違う");
    await A.locator("#did button").click(); await waitForWrite(A); await 言うはず(A, { 字: "", 印: した字.印 }, "戻した");
    must(await 生(A) === 前, `戻した控えが、外す前と違う: ${await 生(A)}`);
    const B = await 地図("春日部"); await 押す(B); await 言うはず(B, した字, "別の場所を保存した");
    return 点の並び(await 生(B), ["春日部", "豊洲"]);
  }, { 控え: JSON.stringify([点にする("豊洲", { at: 2, meiji: "水面" }), 読めない行]) }),
});
function 点の並び(字, 要る) {
  const 行 = JSON.parse(字), 末 = 行.pop();
  const 在る = 行.map((r) => Object.keys(点の名).find((n) => Math.hypot(r.lat - 点の名[n][0], r.lon - 点の名[n][1]) < 0.0004));
  must(在る.join() === 要る.join() && JSON.stringify(末) === JSON.stringify(読めない行), `控えが違う: ${字}`);
  return `${在る.join("・")} と、読めない 1 行`;
}

// ---- 見かたが在るかは、資料ごとに決まる ----
//   前は、地形が出ないと、写真を調べもしなかった。いまは、地形が無くても・読めなくても、写真と明治期を読む。
for (const [名, する, 要る] of [
  ["地形の地図が無い", (r) => r.fulfill({ status: 404, body: "" }), { state: "absent", hasMap: false, 成り立ち: "absent" }],
  ["地形の地図は在るが、この点に区分が無い", (r) => r.fulfill({ status: 200, contentType: "application/json",
    headers: { "access-control-allow-origin": "*" }, body: '{"type":"FeatureCollection","features":[]}' }), { state: "absent", hasMap: true, 成り立ち: "ok" }],
  ["地形を読めない", (r) => r.abort(), { state: "unreachable", hasMap: undefined, 成り立ち: "unreachable" }],
]) CASES.push({
  name: `${名}ときも、写真と明治期を調べる（明治期の答えを見出しに出し、地形が無いことと読めないことを下で言い分ける）`,
  path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport: SP,
  setup: async (page) => {
    page.写真 = new Set();
    page.on("request", (q) => { const m = q.url().match(/\/xyz\/(ort_\w+|gazo\d)\//); if (m) page.写真.add(m[1]); });
    await page.route("**/*.geojson", する);
  },
  async check(page) {
    await 待つ(page, () => /でした$/.test(document.getElementById("gloss").textContent), "地形が無くても答えが出ること");
    // 画面が自分で調べた分。下で同じ口を呼ぶ前に数える
    for (let i = 0; i < 40 && page.写真.size < 7; i++) await page.waitForTimeout(100);
    must(page.写真.size === 7, `写真を ${page.写真.size} 年代しか調べていない`);
    const r = await page.evaluate(async () => {
      const [lat, lon] = new URLSearchParams(location.search).get("ll").split(",").map(Number);
      const [terrain, meiji, photos] = await Promise.all([KonjakuLand.terrain({ lon, lat }), KonjakuLand.meijiAnswer({ lon, lat }), KonjakuLand.photos({ lon, lat })]);
      const m = KonjakuModes.見分ける({ terrain, meiji, photos });
      return { state: terrain.state, hasMap: terrain.hasMap, 成り立ち: m.land.state, 明治期: m.meiji.state, 写真: m.photo.state,
        字: document.getElementById("gloss").textContent, 下の字: document.getElementById("glossNote").textContent, 断り: document.getElementById("kickNote").textContent, 年代: document.getElementById("eras").checkVisibility() };
    });
    for (const k of Object.keys(要る)) must(r[k] === 要る[k], `${k} が ${r[k]}（${要る[k]} のはず）`);
    must(r.明治期 === "ok" && r.写真 === "ok", `地形のせいで、ほかの見かたが決まらない: ${JSON.stringify(r)}`);
    must(/^ここは .+ でした$/.test(r.字) && r.下の字 === (r.state === "absent" ? "この場所の地形は、まだ分類できていません" : "地形分類を、うまく読み込めませんでした") && !r.年代, `画面が前と違う: ${JSON.stringify(r)}`);
    must(r.断り === (r.state === "absent" ? "" : "少し待って、もう一度お試しください"), `読めないときと無いときで、次にすることが違う: 「${r.断り}」`);
    return `成り立ち ${r.成り立ち}・明治期 ok・写真 ok・写真 7 年代を調べた`;
  },
});

// ---- 明治期の地図の 1 枚を、絵と、画素ごとの区分にする（verify.js の swaleImage） ----
//   凡例は、映した絵と同じ画素から数える。別々に取ると、絵と凡例が食い違いうる。
CASES.push({
  name: "明治期の地図の絵と区分は、同じ 1 枚から作り、点の答えと合い、2 回取らない", path: `/?${KASUKABE}`, origin: NEXT_BASE, viewport: SP,
  setup: (page) => { page.取った = []; page.on("request", (q) => { if (/\/swale\//.test(q.url())) page.取った.push(q.url()); }); },
  async check(page) {
    await waitAnswer(page);
    const r = await page.evaluate(async () => {
      const [lat, lon] = new URLSearchParams(location.search).get("ll").split(",").map(Number);
      const t = Konjaku.tileOf({ lon, lat }, 16), 点 = await KonjakuLand.meijiAnswer({ lon, lat });
      const [a, b] = await Promise.all([Konjaku.swaleImage(t.x, t.y), Konjaku.swaleImage(t.x, t.y)]);
      const 絵 = a.絵.getContext("2d").getImageData(0, 0, 256, 256).data;
      // 絵の画素を、もう一度ふつうに読んで、区分と突き合わせる
      let 違い = 0, 色あり = 0;
      for (let i = 0; i < a.区分.length; i++) {
        const c = 絵[i * 4 + 3] ? KonjakuSwale.classify(絵[i * 4], 絵[i * 4 + 1], 絵[i * 4 + 2]) : null;
        const 要る = !絵[i * 4 + 3] ? 0 : c ? Konjaku.SWALE.indexOf(c) + 1 : 255;
        if (要る) 色あり++;
        if (要る !== a.区分[i]) 違い++;
      }
      return { 点: 点.value, 絵の点: Konjaku.SWALE[a.区分[t.py * 256 + t.px] - 1]?.name, 違い, 色あり, 同じ: a.絵 === b.絵, 状態: a.state };
    });
    must(r.状態 === "ok" && r.色あり > 0 && r.色あり < 65536 && r.違い === 0, `絵と区分が合わない: ${JSON.stringify(r)}`);
    must(r.点 && r.点 === r.絵の点, `点の答えと、絵の同じ点の区分が違う: ${JSON.stringify(r)}`);
    must(r.同じ && page.取った.length > 0 && new Set(page.取った).size === page.取った.length, `同じ画像を 2 回取っている: ${page.取った.length} 回`);
    return `${r.点}・色のある画素 ${r.色あり}・取ったのは ${page.取った.length} 枚`;
  },
});
CASES.push({
  name: "明治期の地図の 1 枚は、無い（404）と読めないを分け、読めなかったことは覚えない", path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport: SP,
  setup: (page) => { page.手 = (r) => r.abort(); return page.route(/\/swale\/16\/1\/[12]\.png/, (r) => page.手(r)); },
  async check(page) {
    await waitAnswer(page);
    const 読む = (y) => page.evaluate((y) => Konjaku.swaleImage(1, y).then((r) => r.state + (r.絵 ? "・絵" : "")), y);
    const 出た = [await 読む(1)];
    page.手 = (r) => r.fulfill({ status: 403, body: "" }); 出た.push(await 読む(1));
    page.手 = (r) => r.fulfill({ status: 404, body: "" }); 出た.push(await 読む(2));
    page.手 = (r) => r.fulfill({ status: 200, contentType: "image/png", body: Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64") });
    出た.push(await 読む(1));
    must(出た.join() === "unreachable,unreachable,absent,ok・絵", `状態が違う: ${出た.join(" → ")}`);
    return "通信断・403 は読めない、404 は無い、あとで届けば読める";
  },
});

// ---- 「くわしく →」1 回で、同じ場所の読み物へ ----
for (const [幅, 高] of [[320, 640], [390, 844], [1280, 800]]) CASES.push({
  name: `「くわしく →」を 1 回押すと、同じ場所の読み物が開く（${幅}px）`,
  path: "/", origin: NEXT_BASE, viewport: { width: 幅, height: 高 },
  async setup(page) {
    page.送った = [];
    page.on("request", (q) => { if (/\/api\/events$/.test(q.url())) page.送った.push(JSON.parse(q.postData())); });
    // 足元の判定を止めておき、場所が決まる前を見る
    page.判定を = {}; page.判定を.待つ = new Promise((f) => { page.判定を.放す = f; });
    await page.route("**/*.geojson", async (r) => { await page.判定を.待つ; await r.fallback(); });
  },
  async check(page) {
    const 前 = await page.locator("#deepLink").isVisible();
    page.判定を.放す();
    must(!前, "場所が決まる前から出ている（⚠ 押すと、場所の無い読み物が開く）");
    await waitAnswer(page); await waitEras(page);
    // 既定の場所のままでは、行き先が古くても気づけない。動かしてから見る
    if (幅 < 700) { await 地図で選ぶ(page); await ひらく(page); }
    const r = await page.evaluate(() => {
      const 上 = (s) => { const e = document.querySelector(s); return e.checkVisibility() ? Math.round(e.getBoundingClientRect().top) : null; };
      return { 口: [...document.querySelectorAll('a[href*="deep"]')].filter((a) => a.checkVisibility()).map((a) => a.textContent.trim()),
        段: [上("#save"), 上("#deepLink")].filter((y) => y !== null) };
    });
    must(r.口.join() === "くわしく →", `読み物への口が「くわしく →」1 つでない: ${r.口.join("・")}`);
    // 狭い幅の保存は、答えの段の右端に在る
    if (幅 >= 700) must(new Set(r.段).size === 1, `保存・くわしく が 1 段に並んでいない（上端 ${r.段.join(" ")}）`);
    must(await page.locator("#why").isVisible() === (幅 >= 700), "「なぜそう言える？」は、広い幅だけに出す");
    must(!page.送った.some((e) => e.event_type === "detail_view"), "やめたはずの detail_view を送っている");
    const 点 = await 答えの場所(page);
    await page.locator("#deepLink").click();
    await page.waitForURL(/\/deep\?/);
    const [lat, lon] = new URL(page.url()).searchParams.get("ll").split(",").map(Number);
    must(同じ所(点, { lat, lon }), `別の場所の読み物が開いた: ${page.url()}`);
    await 待つ(page, () => (document.getElementById("gloss")?.textContent ?? "").trim().length > 2, "読み物の答え");
    return `1 回・${lat},${lon}・口は 1 つ・1 段`;
  },
});
CASES.push({
  name: "足元の資料を読めなかったときも、「くわしく →」は、その場所の読み物へ行ける",
  path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport: SP,
  setup: (page) => page.route("**/*.geojson", (r) => r.abort()),
  async check(page) {
    await 待つ(page, () => /地形分類を、うまく読み込めませんでした/.test(document.getElementById("glossNote").textContent), "読めないと言うこと");
    await ひらく(page);
    must(await page.locator("#deepLink").isVisible(), "読み物への口が消えた（⚠ 前は「なぜそう言える？」の中から行けた）");
    const 先 = await page.locator("#deepLink").getAttribute("href");
    must(/[?&]ll=35\.65/.test(先), `行き先に場所が無い: ${先}`);
    return 先;
  },
});

// ---- 「別の端末に共有」を押したら、板が必ず見える範囲に出る ----
//   一覧が長いほど、ボタンはページの下に在る。板をページに留めていたときは、
//   20 件で板が画面の外に出て、押しても何も起きないように見えた。
for (const [何, 件, 幅, 高, 倍] of [
  ["20 件", 20, 390, 844, 1], ["20 件・広い幅", 20, 1280, 800, 1],
  ["2 件・狭い幅・字 200%", 2, 320, 640, 2], ["20 件・背の低い画面", 20, 667, 375, 1],
]) for (const 出せる of [true, false]) CASES.push({
  name: `渡す板は、押したら見える所に出る（${何}・合言葉を${出せる ? "出せた" : "出せなかった"}）`,
  path: "/saved", origin: NEXT_BASE, viewport: { width: 幅, height: 高 },
  setup: async (page) => {
    await page.route("**/api/handoff", (r) => r.fulfill(出せる
      ? { status: 200, contentType: "application/json", body: JSON.stringify({ code: "AB3CD4EF", ttl_sec: 300 }) }
      : { status: 503, contentType: "application/json", body: "{}" }));
    await page.addInitScript(([件, 倍]) => {
      localStorage.setItem("konjaku-next-saved-v1", JSON.stringify(Array.from({ length: 件 }, (_, i) =>
        ({ lat: 35 + i / 100, lon: 139, name: `場所 ${i + 1}`, value: "低地", at: 1 }))));
      addEventListener("DOMContentLoaded", () => { document.documentElement.style.fontSize = `${倍 * 100}%`; });
    }, [件, 倍]);
  },
  async check(page) {
    const 測る = () => page.evaluate(() => {
      const r = document.getElementById("code").getBoundingClientRect();
      const 帯 = document.querySelector(".tabs"), 下 = 帯?.checkVisibility() ? 帯.getBoundingClientRect().top : innerHeight;
      return { 上: Math.round(r.top), 下の空き: Math.round(下 - r.bottom), 左: Math.round(r.left),
        右: Math.round(document.documentElement.clientWidth - r.right), y: Math.round(scrollY),
        // 広い幅では、一覧だけが中で動く（read-wide.css）
        一覧: Math.round(document.getElementById("list").scrollTop) };
    });
    const 見える = (r, いつ) => {
      must(r.上 >= 0 && r.下の空き >= 0, `${いつ}: 板が見える範囲から出ている: ${JSON.stringify(r)}`);
      must(r.左 >= 0 && Math.abs(r.左 - r.右) <= 1, `${いつ}: 板が左右の真ん中に無い: ${JSON.stringify(r)}`);
    };
    await 待つ(page, () => document.getElementById("crossDev").checkVisibility(), "ボタン");
    // 狭い幅では、ボタンを下に留めているので、動かさなくても押せる。いちばん下まで動かして押す
    await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
    await page.locator("#crossDev").click();
    await 待つ(page, () => document.getElementById("code").checkVisibility(), "板");
    const 押した = await 測る();
    must(押した.y > 0 || 押した.一覧 > 0, "ページも一覧も動かさずに押せた（この検査が何も見ていない）");
    見える(押した, "押したとき");
    must(await page.evaluate(() => document.activeElement.id) === "code", "板へフォーカスが移っていない（読み上げで気づけない）");
    // ページを動かしても、板は残る
    await page.evaluate(() => scrollTo(0, 0)); 見える(await 測る(), "ページを上まで動かしたとき");
    await page.evaluate((y) => scrollTo(0, y), 押した.y);
    // 板が画面より高くても、中を動かせば、終わりまで読めて「閉じる」を押せる
    const 口 = await page.evaluate(() => {
      const c = document.getElementById("code"), b = document.getElementById("codeClose");
      c.scrollTop = c.scrollHeight;
      const r = b.getBoundingClientRect();
      return { 当たる: document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === b, 横: c.scrollWidth - c.clientWidth };
    });
    must(口.当たる && 口.横 <= 0, `板の終わりまで行けない: ${JSON.stringify(口)}`);
    await page.locator("#codeClose").click();
    const 後 = await page.evaluate(() => ({ 焦点: document.activeElement.id, y: Math.round(scrollY) }));
    must(後.焦点 === "crossDev" && 後.y === 押した.y, `閉じたら、見ていた所から動いた: ${JSON.stringify(後)}（前 ${押した.y}）`);
    return `板の上 ${押した.上}px・左右 ${押した.左}px・閉じると元の位置`;
  },
});

// ---- 狭い幅の一覧: 合言葉の板は、一覧の上に重なる ----
//   開いているあいだ、後ろは動かず、押せず、読み上げもされない。閉じると、見ていた所とボタンへ戻る。
const 一覧に置く = (件, 倍 = 1) => async (page) => {
  await page.route("**/api/handoff", (r) => r.fulfill(
    { status: 200, contentType: "application/json", body: JSON.stringify({ code: "WWWWWWWW", ttl_sec: 300 }) }));
  await page.addInitScript(([件, 倍]) => {
    localStorage.setItem("konjaku-next-saved-v1", JSON.stringify(Array.from({ length: 件 }, (_, i) =>
      ({ lat: 35 + i / 100, lon: 139, name: `東京都江東区豊洲 ${i + 1} 丁目`, value: "三角州・海岸低地", meiji: "河川・湖沼・海面", at: 1 }))));
    addEventListener("DOMContentLoaded", () => { document.documentElement.style.fontSize = `${倍 * 100}%`; });
    // 回したことが画面に届き、そのあと 2 回描かれるまでを数える（動かないことを、待つ時間で見ない）
    window.回した = 0;
    addEventListener("wheel", () => requestAnimationFrame(() => requestAnimationFrame(() => { window.回した++; })), { passive: true, capture: true });
  }, [件, 倍]);
};
const 回す = async (page, y) => {
  const 前 = await page.evaluate(() => window.回した);
  await page.mouse.move(SP.width / 2, y); await page.mouse.wheel(0, 600);
  await page.waitForFunction((n) => window.回した > n, 前, { timeout: 8000 });
};
const 板の様子 = (page) => page.evaluate(() => {
  const 板 = document.getElementById("code"), 上 = document.elementFromPoint(innerWidth / 2, 4);
  return { 出ている: 板.checkVisibility(), 焦点: document.activeElement.id, y: Math.round(scrollY),
    幕: 上.id === "phoneVeil", 役: 板.getAttribute("role"),
    押せる後ろ: [...document.querySelectorAll("a[href],button,summary")].filter((e) => !板.contains(e) && !e.closest("[inert]")).length };
});
CASES.push({
  name: "狭い幅の合言葉の板は、一覧の上に重なり、後ろは動かず、Esc でも閉じる",
  path: "/saved", origin: NEXT_BASE, viewport: SP, setup: 一覧に置く(20),
  async check(page) {
    const 開く = async () => {
      await page.locator("#crossDev").click();
      await 待つ(page, () => document.getElementById("code").checkVisibility(), "板");
    };
    const 重なる = async (いつ, y) => {
      const r = await 板の様子(page);
      must(r.出ている && r.幕 && r.役 === "dialog" && !r.押せる後ろ && r.y === y && r.焦点 === "code", `${いつ}: ${JSON.stringify(r)}`);
    };
    const 戻った = async (いつ, y) => {
      const r = await 板の様子(page);
      must(!r.出ている && !r.幕 && r.役 === null && r.押せる後ろ > 0 && r.y === y && r.焦点 === "crossDev", `${いつ}: ${JSON.stringify(r)}`);
    };
    await 待つ(page, () => document.getElementById("crossDev").checkVisibility(), "ボタン");
    must((await 板の様子(page)).押せる後ろ > 20, "一覧の行が押せない（この検査が何も見ていない）");
    await 回す(page, 300);
    const y = (await 板の様子(page)).y;
    must(y > 0, "板が無いのに、回しても一覧が動かない（この検査が何も見ていない）");
    await 開く(); await 重なる("開いた", y);
    // 後ろの上でも、板の上でも、回して一覧が動かない
    await 回す(page, 60); await 回す(page, SP.height - 60); await 重なる("回した", y);
    // 幕を押しても閉じない（打ち写している途中で、触れて消えないように）
    await page.mouse.click(SP.width / 2, 60); await 重なる("幕を押した", y);
    // 読み上げに届くのは、板の中だけ
    const c = await page.context().newCDPSession(page);
    const { nodes } = await c.send("Accessibility.getFullAXTree");
    const 届く = nodes.filter((n) => !n.ignored && ["link", "button", "heading"].includes(n.role?.value)).map((n) => n.name.value);
    must(届く.map((x) => x.replace(/ .*/, "")).sort().join() === ["別の端末に共有", "合言葉で共有", "リンクを送る", "リンクをコピー", "閉じる"].sort().join(), `板のほかも読み上げに届く: ${届く.join("・")}`);
    await page.keyboard.press("Escape"); await 戻った("Esc", y);
    await 開く(); await page.locator("#codeClose").click(); await 戻った("閉じるを押した", y);
    // 出したまま横に回しても、板と合言葉は残る。広い幅では重ねない
    await 開く(); await page.locator("#byCode").click(); await 待つ(page, () => document.getElementById("codeWord").textContent === "WWWWWWWW", "合言葉");
    await page.setViewportSize(PC);
    await 待つ(page, () => document.getElementById("phoneVeil").hidden && document.querySelector("#listItems a").getAttribute("href").startsWith("./deep?"), "広い幅の形");
    const 広い = await 板の様子(page);
    must(広い.出ている && 広い.役 === null && 広い.押せる後ろ > 20 && await page.locator("#codeWord").textContent() === "WWWWWWWW", `広い幅にしたら: ${JSON.stringify(広い)}`);
    await page.setViewportSize(SP);
    await 待つ(page, () => !document.getElementById("phoneVeil").hidden && document.querySelector("#listItems a").getAttribute("href").startsWith("./?"), "狭い幅の形");
    // ほかのタブで全部外したら、板も幕も消え、フォーカスは「← 地図」へ
    await page.evaluate(() => { const k = "konjaku-next-saved-v1"; localStorage.setItem(k, "[]"); dispatchEvent(new StorageEvent("storage", { key: k })); });
    const 無い = await 板の様子(page);
    must(!無い.出ている && !無い.幕 && 無い.押せる後ろ > 0 && 無い.焦点 === "phoneBack", `全部外したら: ${JSON.stringify(無い)}`);
    return "重なる・動かない・Esc と閉じるで戻る・回しても残る";
  },
});
// ---- 共有の板と「戻る」、2 度目の合言葉 ----
for (const [名, 大きさ] of [["狭い幅", SP], ["広い幅", PC]]) CASES.push({
  name: `共有の板は「戻る」で板だけが閉じ、使える間は同じ合言葉を出す（${名}）`, path: "/about", origin: NEXT_BASE, viewport: 大きさ,
  async setup(page) {
    page.預けた = 0; let n = 0;
    await 一覧に置く(20)(page);
    await page.route("**/api/handoff", (r) => { page.預けた++; return r.fulfill({ json: { code: `WWWWWWW${++n}`, ttl_sec: 300 } }); });
    // 時計だけを進められるようにする（5 分は待てない）
    await page.addInitScript(() => { const 元 = Date.now; window.進めた = 0; Date.now = () => 元() + window.進めた; });
  },
  async check(page) {
    await page.goto(`${NEXT_BASE}/saved`); await 待つ(page, () => document.getElementById("crossDev").checkVisibility(), "ボタン");
    const 見る = () => page.evaluate(() => ({ 道: location.pathname, 板: document.getElementById("code").checkVisibility(), 焦点: document.activeElement.id,
      語: document.getElementById("codeWord").textContent, 残り: document.getElementById("codeLeft").textContent, 断り: document.getElementById("codeNote").textContent, 履歴: history.length }));
    const 開く = async () => { await page.locator("#crossDev").click(); await 待つ(page, () => document.getElementById("byCode").checkVisibility(), "渡し方"); };
    const 出す = async () => { await 開く(); await page.locator("#byCode").click(); await 待つ(page, () => document.getElementById("codeWord").checkVisibility(), "合言葉"); return 見る(); };
    const 閉じた = async (いつ) => { await 待つ(page, () => !document.getElementById("code").checkVisibility() && !history.state?.共有, `${いつ}: 閉じること`);
      const r = await 見る(); must(r.道 === "/saved" && r.焦点 === "crossDev", `${いつ}: ${JSON.stringify(r)}`); };
    // 知らせの場所は、空でも消さない。先に在るので、出たときに読み上げられる
    await 開く(); must(await page.evaluate(() => { const e = document.getElementById("codeNote"); return !e.textContent && getComputedStyle(e).display !== "none"; }), "知らせの場所が、空のときに消えている");
    await page.locator("#codeClose").click(); await 閉じた("開いただけで閉じる");
    const 一 = await 出す();
    must(一.語 === "WWWWWWW1" && /^あと (5 分 0|4 分 5\d) 秒使えます$/.test(一.残り), `1 度目: ${JSON.stringify(一)}`);
    await page.evaluate(() => history.back()); await 閉じた("戻る");
    await page.evaluate(() => { window.進めた += 30000; });
    const 二 = await 出す();
    must(二.語 === 一.語 && page.預けた === 1 && /^あと 4 分 (30|2\d) 秒使えます$/.test(二.残り), `2 度目: ${page.預けた} 回送った ${JSON.stringify(二)}`);
    await page.locator("#codeClose").click(); await 閉じた("閉じる");
    // 開いて閉じるたびに履歴が積もらない
    const 前 = (await 見る()).履歴; await 開く(); await page.locator("#codeClose").click(); await 閉じた("もう一度閉じる");
    must((await 見る()).履歴 === 前, "開いて閉じるたびに、履歴が増える");
    // 広い幅では、板を出したまま別の場所を選べる。閉じて履歴が戻っても、選んだ場所を覚えている
    if (名 === "広い幅") {
      await 開く(); await page.locator("#listItems a").nth(2).click();
      await 待つ(page, () => history.state?.読む?.lat === 35.02, "選んだ場所");
      await page.locator("#codeClose").click(); await 閉じた("選んで閉じる");
      must(await page.evaluate(() => history.state?.読む?.lat) === 35.02, "板を閉じたら、選んだ場所が前のものに戻った");
    }
    // 期限が来たら、開いたままでも消える。押すと新しく出す
    await 出す(); await page.evaluate(() => { window.進めた += 300000; });
    await 待つ(page, () => document.getElementById("codeNote").textContent !== "", "期限の断り");
    const 切れた = await 見る();
    const 知らせ = () => page.evaluate(() => {
      const 四角 = (id) => document.getElementById(id).getBoundingClientRect(), 見出し = 四角(document.getElementById("codeTitle").checkVisibility() ? "codeTitle" : "codeBack");
      const e = document.getElementById("codeNote"), 次 = 四角(document.getElementById("byCode").checkVisibility() ? "byCode" : "codeBody"), q = e.getBoundingClientRect();
      return { 役: e.getAttribute("role"), 見える: e.checkVisibility(), 上から: Math.round(q.top - 見出し.bottom), 下まで: Math.round(次.top - q.bottom) };
    });
    const 出た = await 知らせ();
    must(出た.見える && 出た.役 === "status" && 出た.上から >= 0 && 出た.上から <= 16 && 出た.下まで >= 0, `知らせが、見出しのすぐ下に無い: ${JSON.stringify(出た)}`);
    must(切れた.板 && !切れた.語 && 切れた.断り === "この合言葉は、時間を過ぎたので使えません。" && page.預けた === 1, `期限: ${page.預けた} 回 ${JSON.stringify(切れた)}`);
    await page.locator("#byCode").click(); await 待つ(page, () => document.getElementById("codeWord").checkVisibility(), "新しい合言葉");
    const 三 = await 見る(); must(三.語 === "WWWWWWW2" && 三.断り === "" && page.預けた === 2, `出し直し: ${JSON.stringify(三)}`);
    // 板を出したまま読み込み直しても、「戻る」は空振りしない。合言葉は忘れる
    await page.reload(); await 待つ(page, () => document.getElementById("byCode").checkVisibility(), "読み込み直したあとの板");
    await page.evaluate(() => history.back()); await 閉じた("読み込み直して戻る");
    await page.evaluate(() => history.back()); await page.waitForURL(/\/about$/);
    return "戻るで板だけ・2 度目も同じ・期限で消える・もう一度戻ると前の画面";
  },
});
CASES.push({
  name: "一覧から受け取り口へ行って受け取ると、次の「戻る」1 回で前の画面へ", path: "/about", origin: NEXT_BASE, viewport: SP,
  check: (page) => タブで見る(page, async ({ 開く, 預ける }) => {
    const L = await 開く("/about");
    await L.evaluate(() => { location.href = "/saved"; }); await L.waitForURL(/\/saved$/);
    const 受け取る = async (字) => {
      await L.locator("#takeLink").click(); await L.waitForURL(/\/take$/);
      await L.locator("#recvIn").fill(await 預ける(L, [点にする("春日部"), 点にする("東雲")])); await L.locator("#recvGo").click();
      await L.waitForURL(/\/saved$/); await 待つ(L, () => document.getElementById("listSaid")?.checkVisibility(), "何件足したか");
      must(await L.locator("#listSaid").textContent() === 字, `言い方が違う: ${await L.locator("#listSaid").textContent()}`);
      must(await L.evaluate(() => sessionStorage.getItem("konjaku.received")) === null, "受け取った件数を、置いたままにしている");
    };
    await 受け取る("2 件を足しました。"); await 行が(L, 2, "受け取った");
    await L.evaluate(() => { document.getElementById("listSaid").hidden = true; });
    await 受け取る("2 件とも、もう保存してありました。");
    // 上の「← 保存した場所」でも、一覧が 2 つ並ばない
    await L.locator("#takeLink").click(); await L.waitForURL(/\/take$/);
    await L.locator("#phoneBack").click(); await L.waitForURL(/\/saved$/);
    await L.evaluate(() => history.back()); await L.waitForURL(/\/about$/, { timeout: 5000 });
    return "受け取る 2 回 → 戻る 1 回で前の画面";
  }, { 控え: "[]" }),
});
for (const [幅, 高, 倍, 留まる] of [[390, 664, 1, true], [320, 568, 1, true], [390, 664, 2, false], [320, 568, 2, false], [667, 375, 1, false]]) CASES.push({
  name: `狭い幅の一覧と合言葉の板が、切れず、44px を割らない（${幅}x${高}${倍 > 1 ? "・字 200%" : ""}）`,
  path: "/saved", origin: NEXT_BASE, viewport: { width: 幅, height: 高 }, setup: 一覧に置く(20, 倍),
  async check(page) {
    await 待つ(page, () => document.getElementById("crossDev").checkVisibility(), "ボタン");
    const 一覧 = await page.evaluate(() => {
      const 並び = document.querySelector(".list__give").getBoundingClientRect(), 悪い = [];
      for (const e of document.querySelectorAll(".phoneBack,.list__a,.list__name,.list__past-v,.list__go,.list__hand,.list__take,.menu__btn,.star")) {
        const q = e.getBoundingClientRect();
        if (q.left < 0 || q.right > innerWidth || e.scrollWidth > e.clientWidth + 1 && e.clientWidth) 悪い.push(`${e.className} がはみ出す・切れる`);
        if (e.matches("a,button,summary") && (q.width < 44 || q.height < 44)) 悪い.push(`${e.className} が ${q.width}x${q.height}`);
      }
      return { 横: document.documentElement.scrollWidth - innerWidth, 悪い: [...new Set(悪い)],
        留まる: 並び.bottom <= innerHeight + 1 && 並び.top < innerHeight, 占める: 並び.height / innerHeight };
    });
    must(一覧.横 <= 0 && !一覧.悪い.length, `一覧: 横 ${一覧.横}px ${一覧.悪い.join("・")}`);
    // 留めるのは、一覧が隠れないときだけ
    must(一覧.留まる === 留まる, `渡すボタンが、開いてすぐ${一覧.留まる ? "見えている" : "見えない"}`);
    if (留まる) must(一覧.占める < .3, `留めた並びが、画面の ${Math.round(一覧.占める * 100)}% を占める`);
    // いちばん下まで動かすと、最後の 1 件と「この端末に残っています」が、留めた並びに隠れずに読める
    await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
    const 終わり = await page.evaluate(() => {
      const 注 = document.getElementById("listNote"), q = 注.getBoundingClientRect();
      return { 字: 注.checkVisibility() && 注.textContent.trim(), 行から: q.top - document.querySelector("#listItems li:last-child").getBoundingClientRect().bottom,
        並びまで: document.querySelector(".list__give").getBoundingClientRect().top - q.bottom };
    });
    must(終わり.字 === "保存した場所は、この端末に残っています。" && 終わり.行から >= 0 && 終わり.並びまで >= 0, `一覧の終わり: ${JSON.stringify(終わり)}`);
    await page.locator("#crossDev").click();
    await 待つ(page, () => document.getElementById("code").checkVisibility(), "板");
    const 板を測る = () => page.evaluate(() => {
      const c = document.getElementById("code"), q = c.getBoundingClientRect(), 悪い = [];
      const g = document.createRange(); g.selectNodeContents(document.getElementById("codeWord"));
      const 語が在る = document.getElementById("codeWord").checkVisibility();
      if (語が在る && g.getClientRects().length !== 1) 悪い.push("合言葉が折れる");
      if (語が在る && g.getBoundingClientRect().right > q.right) 悪い.push("合言葉が切れる");
      for (const e of [...c.querySelectorAll("button,summary")].filter((e) => e.checkVisibility())) {
        e.scrollIntoView({ block: "nearest" });
        const b = e.getBoundingClientRect();
        if (b.width < 44 || b.height < 44) 悪い.push(`${e.textContent.trim()} が ${b.width}x${b.height}`);
        if (!e.contains(document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2))) 悪い.push(`${e.textContent.trim()} まで行けない`);
      }
      return { 上: q.top, 下: innerHeight - q.bottom, 横: c.scrollWidth - c.clientWidth, 悪い };
    });
    const よい = (板, 何) => must(板.上 >= 0 && Math.abs(板.下) <= 1 && 板.横 <= 0 && !板.悪い.length, `${何}: ${JSON.stringify(板)}`);
    const 板 = await 板を測る(); よい(板, "渡し方");
    await page.locator("#byCode").click();
    await 待つ(page, () => document.getElementById("codeWord").checkVisibility(), "合言葉");
    よい(await 板を測る(), "合言葉");
    return `渡すボタンは${留まる ? `下に留まる（${Math.round(一覧.占める * 100)}%）` : "一覧の終わり"}・板は上 ${Math.round(板.上)}px から`;
  },
});
CASES.push({
  name: "狭い幅で、一覧から地図を開いても、共有として数えず、場所も送らない", path: "/about", origin: NEXT_BASE, viewport: SP,
  check: (page) => タブで見る(page, async ({ 開く }) => {
    const L = await 開く("/saved");
    await L.locator("#crossDev").click();
    await 待つ(L, () => document.getElementById("code").checkVisibility(), "板");
    await L.keyboard.press("Escape");
    await L.locator("#listItems a").click();
    await L.waitForURL((u) => u.pathname === "/"); await waitAnswer(L);
    // 送ったことは、画面の字とは別の道で、少し遅れて届く。字だけを待って数えると、1 本足りないことがある
    for (const 終 = Date.now() + 15000; !L.数えた.some((e) => e.event_type === "map_opened") && Date.now() < 終;) await L.waitForTimeout(50);
    // 送ったのは、開いた 2 画面と、答えが出たこと。入口は、場所つきの URL を開いたときと同じ
    const 数え = L.数えた.map((e) => `${e.event_type}:${e.metadata?.page ?? ""}:${e.entry_point ?? ""}`);
    must(数え.join(" ") === "page_load:saved: page_load:map: map_opened::link", `記録が違う: ${数え.join(" ")}（答えの字「${await L.locator("#gloss").textContent()}」）`);
    must(!L.数えた.some((e) => e.referrer === "share"), "共有されたリンクから来た、と数えている");
    must(!/35\.6|139\.9|浦安/.test(JSON.stringify(L.数えた)), `場所を送っている: ${JSON.stringify(L.数えた)}`);
    return 数え.join(" ");
  }),
});

// 「戻る」で画面がそのまま返るとき、しまわれていた間の知らせは届かない。戻ったときに、控えを読み直す。
CASES.push({
  name: "「戻る」でそのまま返ってきた画面でも、上の帯の ★ の件数が、いまの控えに合う", path: "/about", origin: NEXT_BASE, viewport: SP,
  check: (page) => タブで見る(page, async ({ 開く }) => {
    const B = await 開く("/terms"), 見た = [];
    const 帯 = (t) => t.evaluate(() => ["starMark", "starCount"].map((id) => document.getElementById(id).textContent).join("") + " " + document.getElementById("star").getAttribute("aria-label"));
    for (const 画面 of ["/about", "/privacy", "/take"]) {
      await 置く(B, たくさん(1));
      const A = await 開く(画面, { 知らせを止める: true });
      await 待つ(A, () => document.getElementById("starCount").textContent === "1", `${画面} の ★ 1`);
      await 置く(B, たくさん(3));
      must(await 帯(A) === "★1 保存した場所 1 件", `${画面}: 知らせを止めたのに、件数が変わった（この検査が何も見ていない）: ${await 帯(A)}`);
      await A.evaluate(() => dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
      must(await 帯(A) === "★3 保存した場所 3 件", `${画面}: 「戻る」で返ってきたのに、件数が前のまま: ${await 帯(A)}`);
      await 置く(B, []);
      await A.evaluate(() => dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
      must(await 帯(A) === "☆0 保存した場所 0 件", `${画面}: 0 件になったのに、合わない: ${await 帯(A)}`);
      見た.push(画面);
    }
    return `${見た.join("・")} で 1 → 3 → 0 件`;
  }),
});

// ---- 1 件も無いときと、合言葉で受け取る口 ----
CASES.push({
  name: "1 件も無い一覧から、地図と受け取り口へ 1 押しで行け、受け取ると一覧に並ぶ", path: "/about", origin: NEXT_BASE, viewport: SP,
  check: (page) => タブで見る(page, async ({ 開く, 預ける }) => {
    const L = await 開く("/saved");
    const 口 = (t) => t.evaluate(() => Object.fromEntries([["地図", ".list__find"], ["受け取る", "#takeLink"], ["渡す", "#crossDev"]]
      .map(([k, s]) => [k, document.querySelector(s).checkVisibility()])));
    const 零 = await 口(L);
    must(零.地図 && 零.受け取る && !零.渡す, `0 件の口が違う: ${JSON.stringify(零)}`);
    await L.locator(".list__find").click();
    await L.waitForURL((u) => u.pathname === "/" && !u.search);
    await L.goBack(); await 待つ(L, () => document.getElementById("takeLink").checkVisibility(), "受け取り口への道");
    await L.locator("#takeLink").click();
    await L.waitForURL(/\/take$/);
    await L.locator("#recvIn").fill(await 預ける(L, [点にする("春日部"), 点にする("東雲")]));
    await L.locator("#recvGo").click();
    await L.waitForURL(/\/saved/); await 行が(L, 2, "受け取った");
    // 1 件でも在れば、地図へのボタンは引っ込み、受け取る口は残る
    const 二 = await 口(L);
    must(!二.地図 && 二.受け取る && 二.渡す, `2 件の口が違う: ${JSON.stringify(二)}`);
    // 書けない控えのときは、受け取っても残らないので誘わない
    await 置く(L, "読めない控え"); await L.reload();
    await 待つ(L, () => document.getElementById("listEmpty").checkVisibility(), "読めないときの字");
    const 読めない = await 口(L);
    must(!読めない.受け取る && !読めない.渡す && 読めない.地図, `読めないときの口が違う: ${JSON.stringify(読めない)}`);
    return "0 件 → 地図・受け取る → 2 件";
  }, { 控え: "[]" }),
});
for (const [幅, 高, 倍] of [[390, 664, 1], [320, 568, 1], [320, 568, 2], [1280, 800, 1]]) CASES.push({
  name: `1 件も無い一覧と受け取り口が、切れず、44px を割らない（${幅}x${高}${倍 > 1 ? "・字 200%" : ""}）`,
  path: "/saved", origin: NEXT_BASE, viewport: { width: 幅, height: 高 }, setup: async (page) => { await 合言葉の口(page); await 一覧に置く(0, 倍)(page); },
  async check(page) {
    const 測る = (何) => page.evaluate(() => {
      const 悪い = [];
      for (const e of document.querySelectorAll("main a,main button,main input,main p,main li,main h1,main h2")) {
        if (!e.checkVisibility()) continue;
        const q = e.getBoundingClientRect(), 名 = e.id || e.className;
        if (q.left < 0 || q.right > innerWidth + .5 || e.scrollWidth > e.clientWidth + 1 && e.clientWidth) 悪い.push(`${名} がはみ出す・切れる`);
        if (e.matches("a,button,input") && (q.width < 44 || q.height < 44)) 悪い.push(`${名} が ${q.width}x${q.height}`);
      }
      const 終 = Math.max(...[...document.querySelectorAll("main a,main button,main p")].filter((e) => e.checkVisibility()).map((e) => e.getBoundingClientRect().bottom)) + scrollY;
      return { 横: document.documentElement.scrollWidth - innerWidth, 悪い, 下の余白: document.documentElement.scrollHeight - 終 };
    }).then((r) => must(r.横 <= 0 && !r.悪い.length && r.下の余白 >= 16, `${何}: ${JSON.stringify(r)}`));
    await 待つ(page, () => document.getElementById("takeLink").checkVisibility(), "受け取り口への道");
    await 測る("0 件");
    // 行き来する 2 つの画面で、地の色が同じ。塗っていない所は、ブラウザの地の色（Canvas）
    const 地 = () => page.evaluate(() => { const e = document.body.appendChild(document.createElement("i")); e.style.color = "Canvas"; const 元 = getComputedStyle(e).color; e.remove();
      const 色 = getComputedStyle(document.body).backgroundColor; return 色 === "rgba(0, 0, 0, 0)" ? 元 : 色; });
    const 一覧の地 = await 地();
    await page.locator("#takeLink").click(); await page.waitForURL(/\/take$/);
    await 測る("受け取る");
    must(await 地() === 一覧の地, `地の色が、一覧（${一覧の地}）と違う: ${await 地()}`);
    must(await page.evaluate(() => getComputedStyle(document.getElementById("recvIn"), "::placeholder").fontWeight) === "400", "見本の字が、入っている字と同じ太さに見える");
    const 箱 = await page.evaluate(() => ({ 数: document.querySelectorAll("main input").length,
      縦: document.getElementById("recvGo").getBoundingClientRect().top >= document.getElementById("recvIn").getBoundingClientRect().bottom }));
    must(箱.数 === 1 && 箱.縦, `箱が 1 つで、ボタンがその下に無い: ${JSON.stringify(箱)}`);
    await page.locator("#recvIn").fill("01234567"); await page.locator("#recvGo").click();
    await 待つ(page, () => !document.getElementById("recvAgain").hidden, "出し直しの案内");
    await 測る("受け取れない");
    return "0 件・受け取る・受け取れない";
  },
});

// ⚠ **受け取れない 4 とおり。**⚠ **どれも本物の口に、⚠ 本当にその状態を作らせる**
//   （⚠ 状態番号を手で返さない。⚠ **返し方を変えたときに、⚠ ここだけ古いまま通るのを避ける**）。
const 受け取れない = {
  // ⚠ **期限を 1 秒にして預け、⚠ 過ぎてから取りに行く**
  410: { env: { HANDOFF_TTL_SEC: "1" }, 仕込む: async (page) => {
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
  404: { 仕込む: async () => "0123456789".slice(0, 8) },
  // ⚠ **試行の上限を 2 回にして、⚠ 3 回目を打つ**。窓は長くする。既定の 60 秒だと、分の変わり目をまたいだときに数え直しになる
  429: { env: { HANDOFF_ATTEMPT_LIMIT: "2", HANDOFF_ATTEMPT_WINDOW_SEC: "86400" }, 仕込む: async (page) => {
    await page.evaluate(async () => {
      for (let i = 0; i < 3; i++) await fetch("/api/handoff/22222222");
    });
    return "22222222";
  } },
  // ⚠ **口そのものが答えないとき**
  503: { 落とす: 503, 仕込む: async () => "33333333" },
};

for (const [status, 名, 要る] of [
  [410, "期限が切れていたとき", /過ぎ/],
  [404, "合言葉が無いとき", /打ち間違い/],
  [429, "続けて試したとき", /待って/],
  [503, "預かり先が答えないとき", /そのまま/],
]) {
  CASES.push({
    // ⚠ **できないことから書き始めない**（`CLAUDE.md` §4-1）。
    //   ⚠ **先に出すのは手順。**⚠ **手順は 410 も 404 も同じ。**⚠ **違うのは理由だけ。**
    name: `受け取り口は、${名}も次にすることを先に出す`,
    path: "/take", origin: NEXT_BASE, viewport: PC,
    setup: (page) => 合言葉の口(page, 受け取れない[status]),
    async check(page) {
      const code = await 受け取れない[status].仕込む(page);
      await page.locator("#recvIn").fill(code);
      await page.locator("#recvGo").click();
      await 待つ(page, () => !document.getElementById("recvAgain").hidden, "出し直しの案内");
      const r = await page.evaluate(() => {
        const 節 = document.getElementById("recvAgain");
        const 手 = document.querySelector(".recv__steps").getBoundingClientRect();
        const why = document.getElementById("recvWhy").getBoundingClientRect();
        return {
          頭: 節.firstElementChild.className,
          案内: document.getElementById("recvLead").textContent.trim(),
          手順: [...document.querySelectorAll(".recv__steps li")].map((e) => e.textContent.trim()),
          理由: document.getElementById("recvWhy").textContent.trim(),
          先に出ている: 手.top < why.top,
          入力欄: document.getElementById("recvIn").value,
          的: document.activeElement?.id,
          選んだ: String(getSelection()), 違う: document.getElementById("recvIn").getAttribute("aria-invalid"), 役: document.getElementById("recvWhy").getAttribute("role"),
          受け取った器: !document.getElementById("recvGot").hidden,
        };
      });
      must(r.頭 === "recv__steps" && /「別の端末に共有」の「合言葉で共有」を押す/.test(r.手順[0]), `先頭が、次にすることでない: ${r.頭} ／ ${r.手順[0]}`);
      must(r.手順.length === 2, `手順が 2 つでない（${r.手順.length}）`);
      // 共有はどの端末からもできる。渡す側をスマホと決めつけない
      must(![r.案内, ...r.手順].some((t) => /スマホ|PC/.test(t)) && /^共有する側の端末/.test(r.手順[0].replace(/^1\s*/, "")),
        `渡す側の端末を決めつけている: ${r.案内} ／ ${r.手順.join(" ／ ")}`);
      must(r.先に出ている, "理由が、手順より先に出ている");
      must(要る.test(r.理由), `理由が ${status} に合っていない: ${r.理由}`);
      // ⚠ **こちらの都合を、⚠ 相手や回線の都合のように言わない**
      must(!/取得できません|届いていません|通信できません/.test(r.理由),
        `相手や回線の都合のように言っている: ${r.理由}`);
      must(!r.受け取った器, "受け取れていないのに、中身の器を出している");
      // 打った字は残す。その合言葉では受け取れないなら、欄に戻して全部選ぶ。あとで同じ合言葉を試せるなら、「受け取る」に置く
      const 打ち直す = status === 410 || status === 404;
      must(r.入力欄 === code, `打った字が残っていない: 「${r.入力欄}」（「${code}」のはず）`);
      must(r.的 === (打ち直す ? "recvIn" : "recvGo"), `次にすることの所へ移っていない（いま ${r.的}）`);
      must(r.選んだ === (打ち直す ? code : ""), `選んだ字が違う: 「${r.選んだ}」`);
      must(r.違う === (打ち直す ? "true" : null) && r.役 === "alert", `受け取れないことが、読み上げに伝わらない: ${r.違う} ${r.役}`);
      if (打ち直す) {
        await page.keyboard.type("AB"); // そのまま打つと、入れ替わる
        const 後 = await page.evaluate(() => [document.getElementById("recvIn").value, document.getElementById("recvIn").getAttribute("aria-invalid")]);
        must(後[0] === "AB" && 後[1] === null, `打ち直せない: ${JSON.stringify(後)}`);
      }
      return `${status} → 「${r.できること}」＋手順 ${r.手順.length} ＋「${r.理由.slice(0, 20)}…」`;
    },
  });
}

// ---- 返事が、いつまでも来ないとき。黙って待たせず、待つ上限を過ぎたら、読めなかったと言う ----
//   上限の数は static-json.js が持つ。ここでは 1/8 に縮めて流し、縮める前の数が渡っていることも見る。
const 上限を縮める = (page) => page.addInitScript(() => {
  const もと = AbortSignal.timeout.bind(AbortSignal);
  globalThis.__上限 = [];
  AbortSignal.timeout = (ms) => { __上限.push(ms); return もと(ms / 8); };
});
const 来ない = [
  ["合言葉の受け取りは、合言葉を残し、押し直すと受け取れる", "/take", async (page) => {
    let 聞いた = 0;
    await page.route("**/api/handoff/*", (r) => (++聞いた === 1 ? undefined : r.fallback()));
    const 合言葉 = await page.evaluate(async () => {
      const 点 = [{ lat: 35.6553, lon: 139.7967, name: "豊洲", value: "旧水部", at: 1 }];
      const res = await fetch("/api/handoff", { method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ payload: await KonjakuSaved.toText(点, null) }) });
      return (await res.json()).code;
    });
    await page.locator("#recvIn").fill(合言葉);
    await page.locator("#recvGo").click();
    await 待つ(page, () => document.getElementById("recvSaid").checkVisibility(), "受け取れなかった知らせ");
    const r = await page.evaluate(() => ({ 知らせ: document.getElementById("recvSaid").textContent, 欄: document.getElementById("recvIn").value,
      ボタン: document.getElementById("recvGo").textContent, 押せる: !document.getElementById("recvGo").disabled, 的: document.activeElement.id,
      手順: document.getElementById("recvAgain").checkVisibility(), 件: KonjakuSaved.load(localStorage).list.length, 上限: __上限, 決まり: KonjakuStatic.合言葉MS }));
    must(/受け取れませんでした/.test(r.知らせ) && r.欄 === 合言葉 && r.ボタン === "受け取る" && r.押せる && r.的 === "recvGo" && !r.手順 && r.件 === 0,
      `合言葉を残していないか、押し直せない: ${JSON.stringify(r)}`);
    must(r.上限.includes(r.決まり), `待つ上限が、決めた秒でない: ${r.上限}`);
    await page.locator("#recvGo").click();
    await page.waitForURL(/\/saved/, { timeout: 15000 });
    await 出たら(page, () => document.querySelectorAll("#listItems a").length === 1);
    must(聞いた === 2, `聞いた回数が 2 でない: ${聞いた}`);
    return `${r.知らせ} → 押し直して 1 件`;
  }],
  ["合言葉を出す側は、出せなかったと言い、もう一度押せる", "/saved", async (page) => {
    let 聞いた = 0;
    await page.route("**/api/handoff", (r) => (++聞いた === 1 ? undefined : r.fallback()));
    await page.locator("#crossDev").click(); await page.locator("#byCode").click();
    await 待つ(page, () => document.getElementById("codeNote").textContent === KonjakuAnswer.SHARE.出せない, "出せなかった知らせ");
    const 上限 = await page.evaluate(() => __上限.includes(KonjakuStatic.合言葉MS));
    must(上限, "待つ上限が、決めた秒でない");
    await page.locator("#byCode").click();
    await 待つ(page, () => document.getElementById("codeWord").checkVisibility(), "合言葉");
    return "出せなかったと言い、押し直すと出る";
  }],
  ["読み物の地盤と揺れは、読み込めなかったと言う", `/deep?${TOYOSU}`, async (page) => {
    await 待つ(page, () => document.querySelectorAll("#groundSec:not([hidden]) .why__none").length === 2, "地盤と揺れの、読めなかった字");
    const r = await page.evaluate(() => [...document.querySelectorAll("#groundSec .why__none")].map((e) => e.textContent));
    must(r.every((t) => t.includes("うまく読み込めませんでした")), `字が違う: ${r}`);
    return r.join(" ／ ");
  }],
  ["一覧の右の読み物は、開けなかったと言い、もう一度開ける", "/saved", async (page) => {
    await 待つ(page, () => document.querySelector("#reader .reader__miss button")?.checkVisibility(), "開けなかった知らせ");
    return page.evaluate(() => document.querySelector("#reader .reader__miss p").textContent);
  }, PC],
];
for (const [名, path, check, viewport = SP] of 来ない) CASES.push({
  name: `返事が来ないとき、${名}`, path, origin: NEXT_BASE, viewport,
  async setup(page) {
    await 合言葉の口(page);
    await page.route((u) => /j-shis\.bosai\.go\.jp/.test(u.href), () => {});
    if (viewport === PC) await page.route((u) => u.pathname === "/deep", () => {});
    if (path === "/saved") await page.addInitScript(() => localStorage.getItem("konjaku-next-saved-v1")
      ?? localStorage.setItem("konjaku-next-saved-v1", JSON.stringify([{ lat: 35.6553, lon: 139.7967, name: "豊洲", value: "旧水部", at: 1788000000000 }])));
    await 上限を縮める(page);
  },
  check,
});

CASES.push({
  // ⚠ **字は届いたが、⚠ 読めなかったとき**（`CLAUDE.md` §1）。
  //   ⚠ **「0 件を受け取りました」と言わない。**⚠ **読めなかったことと、⚠ 0 件は違う。**
  // ⚠ **これは他の検査では見えない**（⚠ 実際に、⚠ この道を消しても素通りした）。
  name: "受け取り口は、読めない字を「0 件」と言わない",
  path: "/take", origin: NEXT_BASE, viewport: PC,
  setup: (page) => 合言葉の口(page),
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
    await 待つ(page, () => !document.getElementById("recvAgain").hidden, "出し直しの案内");
    const r = await page.evaluate(() => ({
      理由: document.getElementById("recvWhy").textContent.trim(),
      器: !document.getElementById("recvGot").hidden,
      見出し: document.getElementById("gotTitle").textContent.trim(),
      控え: JSON.parse(localStorage.getItem("konjaku-next-saved-v1") ?? "[]").length,
    }));
    must(!r.器, "読めなかったのに、受け取った中身の器を出している");
    must(!/0 件/.test(r.見出し + r.理由), `「0 件」と言っている: ${r.見出し} ／ ${r.理由}`);
    must(/読み取れません/.test(r.理由), `読めなかったと言っていない: ${r.理由}`);
    must(/そのまま/.test(r.理由), `保存が無事だと言っていない: ${r.理由}`);
    must(r.控え === 0, `読めなかったのに控えが増えている（${r.控え} 件）`);
    return `「${r.理由.slice(0, 34)}…」`;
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
const 画面がそろう = async (page, path) => {
  await page.waitForLoadState("load");
  if (path.startsWith("/?")) { await waitAnswer(page); await waitEras(page); }
  if (path.startsWith("/deep")) {
    await 深掘りがそろう(page);
    await 出たら(page, () => document.getElementById("hazard"));   // 揺れの返事のあとに作られる
  }
};
const 消えるか = (page) => page.evaluate(() => {
  const 消えない = [], 判定できない = [];
  const 閉じていた = [...document.querySelectorAll("details:not([open])")];
  for (const d of 閉じていた) d.open = true;
  for (const el of document.querySelectorAll("[id]")) {
    const 戻す = [];
    for (let a = el; a && a !== document.documentElement; a = a.parentElement) {
      if (a.hidden) { 戻す.push(a); a.hidden = false; }
    }
    const 元 = el.hidden;
    el.hidden = false;
    if (!el.checkVisibility()) 判定できない.push(el.id);
    else {
      el.hidden = true;
      if (el.checkVisibility()) 消えない.push(`${el.id}（${el.className || el.tagName}）`);
    }
    el.hidden = 元;
    for (const a of 戻す) a.hidden = true;
  }
  for (const d of 閉じていた) d.open = false;
  return { 消えない, 判定できない, 見た: document.querySelectorAll("[id]").length };
});

for (const [名, path, viewport, 形 = [null]] of [
  // 狭い幅の地図は、高さと見かたで出るものが違う。全部の形を通して、どれかで判定できること
  ["散歩中の画面", `/?${TOYOSU}`, SP, [["map", "more"], ["land", "more"], ["near", "more"], "PC の地図", "PC の成り立ち", "PC の写真"]],
  ["受け取り口", "/take", PC],
  ["深掘り画面", `/deep?${TOYOSU}`, PC],
]) {
  CASES.push({
    name: `${名}は、hidden にしたものが本当に消える`,
    path, origin: NEXT_BASE, viewport,
    async check(page) {
      await 画面がそろう(page, path);
      const 回 = [];
      for (const f of 形) {
        if (f === "PC の地図") { await page.setViewportSize(PC); await 席を押す(page, "map", "地図"); await なぜを開く(page); }
        else if (f === "PC の成り立ち") {   // 凡例は塗り終わるまで空なので、出るのを待つ
          await 成り立ちへ(page);
          await 待つ(page, () => document.querySelectorAll("#legend li").length > 0, "凡例");
        }
        else if (f === "PC の写真") await 写真へ(page);
        else if (f) await page.evaluate(([m, h]) => Object.assign(document.getElementById("app").dataset, { mode: m, tall: h }), f);
        await page.waitForTimeout(f ? 300 : 0);
        回.push(await 消えるか(page));
      }
      const r = { 見た: 回[0].見た, 消えない: [...new Set(回.flatMap((x) => x.消えない))],
        判定できない: 回[0].判定できない.filter((id) => 回.every((x) => x.判定できない.includes(id))) };
      must(r.見た > 10, `見た要素が少なすぎる（${r.見た} 件）。⚠ 画面が出ていない可能性`);
      must(!r.消えない.length,
        `hidden にしても消えないものがある: ${r.消えない.join(" / ")}`
        + "。⚠ **その規則に `[hidden]{display:none}` を足す**");
      // ⚠ **判定できなかったものを黙って通さない。**⚠ **数が増えたら、⚠ 見えていない範囲が広がっている**
      // 「← 地図」は、狭い幅だけに出る（広い幅では「地図」が在る）
      if (viewport === PC) r.判定できない = r.判定できない.filter((id) => id !== "phoneBack");
      must(!r.判定できない.length,
        `hidden かどうかを判定できなかった: ${r.判定できない.join(" ")}`
        + "。⚠ **親が隠れているか、⚠ 描かれていない**");
      return `${r.見た} 件を見て、⚠ 全部消えた`;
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
for (const [名, ll] of [["豊洲", TOYOSU], ["春日部", KASUKABE], ["軽井沢", "ll=36.3418,138.6353"]])
for (const [画面, path] of [["トップ", `/?${ll}`], ["深掘り", `/deep.html?${ll}`]]) {
  CASES.push({
    name: `${画面}の${名}で、見出しが「昔なんだったか」に答えている`,
    path, origin: NEXT_BASE, viewport: SP,
    async check(page) {
      await waitAnswer(page); await ひらく(page);   // 狭い幅の出典の名は、説明を上げた先に在る
      // ⚠ **器ではなく、⚠ 落ち着いたこと（出典ラベルの字）を待つ**（`CLAUDE.md` §9）。
      //   ⚠ **ラベルは明治期が返ってきてはじめて入る**ので、⚠ 両方の画面でこれが使える。
      await 待つ(page, () => {
        const e = document.getElementById("glossSrc");
        return e && !e.hidden && (e.textContent ?? "").trim().length > 0;
      }, "出典のラベル");
      const r = await page.evaluate(() => {
        const A = window.KonjakuAnswer;
        const t = (s) => (document.querySelector(s)?.textContent ?? "").trim();
        const 明治期の字 = t("#meiji");
        const src = document.getElementById("glossSrc");
        // ⚠ **器の名前が画面ごとに違う。**⚠ トップは `#sub`／`#name`、⚠ 深掘りは `#glossSub`／`#term`。
        const 二行目 = document.getElementById("sub") ? t("#sub") : t("#glossSub");
        const 区分 = document.getElementById("name") ? t("#name") : t("#term");
        const note = document.getElementById("glossNote");
        return {
          A: !!A,
          出典ラベル: src && !src.hidden && src.checkVisibility() ? t("#glossSrc") : null,
          SOURCE: A ? A.SOURCE : {},
          見出し: t("#gloss"),
          二行目, 区分,
          断り: note && !note.hidden ? t("#glossNote") : "",
          NONE: A ? A.MEIJI_NONE : {},
        };
      });
      must(r.A, "KonjakuAnswer が画面に読み込まれていない（⚠ この検査が何も見ていない）");
      must(r.見出し.length > 2, `見出しが出ていない: ${JSON.stringify(r.見出し)}`);

      // ⚠ **見出しは、⚠ どの資料の話かを名乗る**（2026-08-31。Owner 指示）。
      //   ⚠ **名乗らないと、⚠ 見出しと 2 行目が繰り返しに読まれた**（⚠ 利用者役 5 名中 3 名）。
      must(r.出典ラベル !== null && r.出典ラベル.length > 0,
        `出典のラベルが画面に出ていない: ${JSON.stringify(r.出典ラベル)}`);
      must(!r.見出し.includes(r.出典ラベル),
        `見出しが出典名を抱えている（⚠ ラベルと二重）: 「${r.出典ラベル}」／「${r.見出し}」`);

      // ⚠ **明治期が答えたかどうかで、⚠ 見るところが変わる。**
      //   ⚠ **明治期が答えなかったときは、⚠ 2026-09-06 から地形分類が見出しに来る**
      //     （Owner 判断。hidetzu/konjaku#495）。⚠ **無いことは、⚠ 答えの下の断りへ移した。**
      if (/^ここは .+ でした$/.test(r.見出し)) {
        // ⚠ **明治期が答えを返した土地。**
        must(r.出典ラベル === r.SOURCE.meiji,
          `明治期の答えなのに、ラベルが違う: ${r.出典ラベル}`);
        must(r.二行目.startsWith(r.SOURCE.terrain),
          `成り立ちが 2 行目に降りていない: ${JSON.stringify(r.二行目)}`);
      } else if (Object.values(r.NONE).includes(r.見出し)) {
        // ⚠ **明治期も地形分類も無い土地。**⚠ **言えるのは、⚠ なぜ無いかだけ。**
        must(r.出典ラベル === r.SOURCE.meiji,
          `無い理由を言うのに、ラベルが違う: ${r.出典ラベル}`);
      } else {
        // ⚠ **明治期は無いが、⚠ 地形分類が読めている土地。**
        must(r.出典ラベル === r.SOURCE.terrain,
          `地形分類が見出しなのに、⚠ ラベルが違う: ${r.出典ラベル}`);
        // ⚠ **無いことを消していないこと**（掟 §1）。⚠ **断りが引き受ける。**
        must(r.断り, "明治期が無いことを、⚠ どこにも書いていない（⚠ 限界が消えた）");
        must(r.断り.includes(r.SOURCE.meiji),
          `断りが、⚠ 何の資料の話か名乗っていない: ${JSON.stringify(r.断り)}`);
      }
      return `${r.出典ラベル}｜「${r.見出し}」／ 2 行目「${r.二行目 || "（無し）"}」`
        + `／ 断り「${r.断り || "（無し）"}」／ 区分 ${r.区分}`;
    },
  });
}

// 年代のボタンの上で「何のボタンか」を言う（2026-08-30。Owner が絵で決めた）。言わないと「いつ変わったか」と読まれた。
//   言うのは答えの見出し。同じことを 2 行で言わない。
for (const [名, ll, 数] of [["豊洲", TOYOSU, 7], ["軽井沢", "ll=36.3418,138.6353", 1]]) CASES.push({
  name: `${名}で、年代のボタンの上に「空中写真」と選んだ年代が 1 度だけ出る（広い幅）`,
  path: `/?${ll}`, origin: NEXT_BASE, viewport: PC,
  async check(page) {
    await waitAnswer(page); await waitEras(page); await 写真へ(page);
    const チップ = page.locator("#eras .era"), 出 = [];
    must(await チップ.count() === 数, `年代の数が違う: ${await チップ.count()}`);
    for (const n of new Set([0, 数 - 1])) {
      await チップ.nth(n).click();
      const r = await page.evaluate(() => ({
        行: [...document.querySelectorAll("#card *")].filter((e) => e.checkVisibility() && /空中写真/.test(e.textContent)
          && ![...e.children].some((c) => /空中写真/.test(c.textContent))).map((e) => e.textContent.trim()),
        選んだ: document.querySelector('.era[aria-pressed="true"]').textContent.replace(/\s/g, ""),
        上: document.getElementById("gloss").getBoundingClientRect().bottom <= document.getElementById("eras").getBoundingClientRect().top }));
      must(r.行.length === 1 && r.行[0].replace("空中写真 ", "") === r.選んだ && r.上, `年代のボタンの上の字が違う: ${JSON.stringify(r)}`);
      出.push(r.行[0]);
    }
    return 出.join(" ／ ");
  },
});

// ⚠ **災害の碑**（2026-08-31。Owner 判断）。
//   ⚠ **自然災害伝承碑は全国に存在するが、⚠ 散歩中の現在地点に対して提示できるほど
//     ⚠ 高密度ではなかった。**⚠ **だからスマホの 1 画面目には載せず、⚠ 深掘りで扱う。**
//   ⚠ **実測（分母 15 地点。⚠ 全国の話ではない）**: ⚠ 半径 1000m で **0 / 15**。
//
// ⚠ **相手先の答えに寄りかからない**（`CLAUDE.md` §9）。⚠ **配っている静的 JSON だけを読む。**
//   ⚠ **3 地点は、⚠ 3 つの状態を代表する**（⚠ 近い ／ 遠い ／ 5km 以内に無い）。
for (const [名, ll, 出る] of [
  ["春日部", KASUKABE, true],                  // ⚠ 1.1km
  ["軽井沢", "ll=36.3418,138.6353", true],     // ⚠ 4.8km（⚠ 5km にぎりぎり入る）
  ["関宿",   "ll=34.8556,136.3960", false],    // ⚠ 24.7km（⚠ 5km 以内に無い）
]) {
  CASES.push({
    name: `深掘りの${名}で、災害の碑を出す`,
    path: `/deep?${ll}`, origin: NEXT_BASE, viewport: PC,
    async check(page) {
      await 待つ(page, () => !document.getElementById("nearFrom").hidden, "災害の碑");
      const 断り = "碑があっても、この場所が被災したとは限りません。";
      const r = await page.evaluate(() => {
        const 字 = (id) => { const e = document.getElementById(id); return e.hidden ? "" : e.textContent.trim(); };
        return { 外: 字("monLead"), 中: 字("farNote"), 出典: 字("nearFrom"), 畳み: !document.getElementById("farFold").hidden,
          // 境目は「ここから」と言わない。碑だけを数える
          近い碑: [...document.querySelectorAll("#nearItems .near__item")].filter((e) => /ここから/.test(e.textContent)).length,
          遠い碑: [...document.querySelectorAll("#farItems .near__item")].map((e) => [...e.querySelectorAll("p")].map((p) => p.textContent.trim())),
          見出し: document.getElementById("farLead").textContent.trim(),
          横あふれ: document.documentElement.scrollWidth - document.documentElement.clientWidth };
      });
      must(/自然災害伝承碑/.test(r.出典), `出典を名乗っていない: ${r.出典}`);
      must(r.横あふれ === 0, `横にあふれている（${r.横あふれ}px）`);
      must(r.近い碑 === 0, `地図に入る碑が ${r.近い碑} 件ある（⚠ この検査の地点が狙いと違う）`);
      if (出る) {
        must(r.畳み && r.遠い碑.length > 0, "碑が在るはずなのに出ていない");
        must(r.見出し === `少し遠い碑（${r.遠い碑.length} つ）`, `数が合わない: ${r.見出し}`);
        // ⚠ **碑があること ≠ その地点が被災したこと。**断りは、碑の在る所で言う（2026-12-30）
        must(r.中 === 断り && !r.外, `断りの置き場所が違う: 外「${r.外}」中「${r.中}」`);
        // ⚠ **距離を必ず言う**（⚠ 4.8km を「この近く」と読ませない）
        must(r.遠い碑.every((x) => x.some((t) => /^ここから \d/.test(t))), `距離を言っていない: ${r.遠い碑[0]}`);
        // ⚠ **碑の建立年を、⚠ 災害の年と混ぜない**
        must(r.遠い碑.some((x) => x.some((t) => /^碑が建てられたのは \d{4} 年$/.test(t))), `碑の建立年を、そうと分かる形で言っていない: ${r.遠い碑[0]}`);
      } else {
        must(!r.畳み && !r.遠い碑.length && !r.中, "5km 以内に碑が無いはずなのに出ている");
        // ⚠ **「無い」と言い切る**（⚠ ここは実際に読めて 0 件。⚠ 取れなかったのではない）
        must(/以内に、この資料の碑はありません$/.test(r.外), `碑が無いことを言えていない: ${r.外}`);
      }
      return `${r.外 || r.見出し} ／ ${r.出典}`;
    },
  });
}

// ⚠ **トップに名乗りを足した**（2026-08-30。⚠ Owner が絵で決めた）。
//   ⚠ **何のサイトかを、⚠ 画面のどこにも書いていなかった**（⚠ 9 幅で数えて 0 件）。
//   ⚠ **利用者役**: 「地図の部品を貼り付けたページに見える」。
//   ⚠ **β 版が同じ問題を実測で踏んで、⚠ 同じ形で解いている。**
for (const [名, viewport] of [["スマホ", SP], ["PC", PC]]) {
  CASES.push({
    name: `${名}のトップに、この道具の名乗りが出る`,
    path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport,
    async check(page) {
      await waitAnswer(page);
      const r = await page.evaluate(() => {
        const b = document.querySelector(".brand");
        if (!b || !b.checkVisibility()) return { 無い: true };
        const q = b.getBoundingClientRect();
        const bar = document.getElementById("bar").getBoundingClientRect();
        const mark = b.querySelector(".brand__mark");
        // ⚠ **飾りの絵に、⚠ 読み上げの字を付けない**（⚠ 名乗りは字のほうが持つ）
        return {
          字: b.textContent.trim(),
          y: Math.round(q.y), 高さ: Math.round(q.height),
          幅: Math.round(q.width), 画面幅: innerWidth,
          検索y: Math.round(bar.y),
          印: !!mark, 印の代替: mark?.getAttribute("alt"),
          印が出た: !!mark && mark.checkVisibility() && mark.naturalWidth > 0,
          // ⚠ **地図が透けないこと**（⚠ 透けると、⚠ 地図の上で字が読めない）。
          //   ⚠ **書き方が 2 つある**: `rgba(r, g, b, a)` と `color(srgb r g b / a)`。
          //   ⚠ **両方から透明度を取り出す。**⚠ **無ければ 1（不透明）。**
          地: getComputedStyle(b).backgroundColor,
          透明度: (() => {
            const t = getComputedStyle(b).backgroundColor;
            const m = /\/\s*([\d.]+)\s*\)/.exec(t) || /rgba\([^,]+,[^,]+,[^,]+,\s*([\d.]+)\)/.exec(t);
            return m ? Number(m[1]) : 1;
          })(),
        };
      });
      must(!r.無い, "トップに名乗りが無い");
      // ⚠ **何のサイトかが分かる字**（⚠ 道具の名前だけでは、⚠ 何をするか分からない）
      must(/今昔/.test(r.字), `名乗りに道具の名前が無い: ${r.字}`);
      must(/昔/.test(r.字) && r.字.length >= 8,
        `名乗りが、何をする道具かを言っていない: ${r.字}`);
      // ⚠ **いちばん上。**⚠ **検索窓より上**（⚠ 下に置くと、⚠ 読む前に地図が始まる）
      must(r.y === 0, `名乗りが画面のいちばん上に無い（y=${r.y}）`);
      must(r.y < r.検索y, `名乗りが検索窓より下にある（名乗り ${r.y} ／ 検索 ${r.検索y}）`);
      must(r.幅 === r.画面幅, `名乗りが画面の幅いっぱいでない（${r.幅} / ${r.画面幅}）`);
      // ⚠ **不透明**（⚠ 半透明だと、⚠ 地図の絵の上で字が読めなくなる）。
      //   ⚠ **字面で `rgba(` を探さない**（2026-08-30 に踏んだ）。
      //   ⚠ **`color-mix` は `color(srgb … / 0.4)` の形で返る。**⚠ **`rgba(` では引っかからない。**
      //   ⚠ **透明度そのものを見る**（⚠ どの書き方でも、⚠ 末尾の `/ 数` か 4 つ目の数に出る）。
      must(r.透明度 === 1,
        `名乗りの地が透けている（透明度 ${r.透明度} ／ ${r.地}）`);
      // ⚠ **印は飾り**（⚠ `alt=""`）。⚠ **出ていること**（⚠ 404 だと絵が出ない）
      must(r.印, "名乗りに印が無い");
      must(r.印の代替 === "", `印に読み上げの字が付いている（alt=${JSON.stringify(r.印の代替)}）`);
      must(r.印が出た, "名乗りの印が出ていない（⚠ favicon.svg を配れていない）");
      return `「${r.字}」高さ ${r.高さ}px ／ 検索窓 y=${r.検索y}`;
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
    await 待つ(page, () => !document.getElementById("share").hidden, "判定");
    await page.locator("#save").click();
    await 待つ(page,
      () => document.getElementById("save").getAttribute("aria-pressed") === "true", "保存ずみ");
    await 町名が入る(page);   // リンクには町名も載る
    // ⚠ **一覧は画面になった**（2026-09-01）。⚠ **地図の上の板は無い。**
    await page.goto(`${NEXT_BASE}/saved.html`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(400);
    await リンクの道を開く(page);

    // ⚠ **写す口。**⚠ **URL だけが写ること**（⚠ 題も説明も混ざらない）
    await page.evaluate(() => navigator.clipboard.writeText(""));
    await page.locator("#handCopy").click();
    await 待つ(page, async () => (await navigator.clipboard.readText()).length > 0, "写した字");
    const 写した = await page.evaluate(() => navigator.clipboard.readText());
    must(/^https?:\/\/\S+$/.test(写した.trim()),
      `写した字が URL だけではない（${写した.length} 文字）: ${写した.slice(0, 80)}`);
    must(!/今昔|保存した場所|件/.test(写した),
      `写した字に題や説明が混ざっている: ${写した.slice(0, 80)}`);
    must(/\/take#/.test(写した), `写した URL が受け取り口を指していない: ${写した.slice(0, 60)}`);
    must(!/[?&]take=/.test(写した), `写した URL の荷物がクエリに載っている: ${写した.slice(0, 60)}`);

    // ⚠ **送る口も、⚠ URL だけを渡す**（2026-08-31 に主張を入れ替えた）。
    //   ⚠ **前はここで「題と説明が付くこと」を守っていた。**⚠ **それが不具合のほうだった。**
    //   ⚠ **受け取ったアプリが題・説明・URL をつなげて 1 本の字にするので、⚠ 貼っても開けない**
    //     （⚠ Owner が実機で 2 度踏んだ。⚠ 2 度目は URL の末尾に字が付いていた）。
    //   ⚠ **つなぎ方は向こうが決めるので、⚠ こちらでは前にも後ろにも置けない。**
    //   ⚠ **検査は守るべきことを固定する。**⚠ **間違った主張は、⚠ 間違ったまま固定される**
    //     （`CLAUDE.md` §9）。⚠ **だから主張ごと入れ替える。**
    await page.locator("#handOut").click();
    await 待つ(page, () => globalThis.__shared.length > 0, "共有シートへ渡すもの");
    const 送った = await page.evaluate(() => globalThis.__shared[0]);
    const 渡した鍵 = Object.keys(送った).sort().join(",");
    must(渡した鍵 === "url", `送る口が URL 以外も渡している（${渡した鍵}）`);
    must(送った.url === 写した.trim() || /\/take#/.test(送った.url),
      `送る口の URL が違う: ${送った.url?.slice(0, 60)}`);
    // ⚠ **地名を入れない**（⚠ 共有シートの先に地名が残る）
    must(!/豊洲/.test(送った.url), `送る口の URL に地名が入っている: ${送った.url.slice(0, 60)}`);
    return `写す ${写した.length} 文字（URL だけ）／ 送る url だけ`;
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
      板: !!document.getElementById("take"),
      受け取りの字: [...document.querySelectorAll("body *")]
        .filter((e) => e.checkVisibility() && /件の場所を受け取りました/.test(e.textContent)).length,
      控え: JSON.parse(localStorage.getItem("konjaku-next-saved-v1") ?? "[]").length,
    }));
    must(!r.板, "トップに受け取りの板が残っている（⚠ 受け取る画面は /take だけ）");
    must(r.受け取りの字 === 0, "トップが受け取りの字を出している");
    // ⚠ **勝手に足さない**（⚠ 見せずに混ぜるのが、⚠ いちばん悪い）
    must(r.控え === 0, `トップが黙って足している（控え ${r.控え} 件）`);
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
    const { 端, 字 } = await page.evaluate(() => ({ 字: document.getElementById("gloss").getBoundingClientRect().left,
      端: [".brand__inner", "#bar", "#corner"].map((s) => { const e = document.querySelector(s), b = e.getBoundingClientRect(), c = getComputedStyle(e);
        return [b.left + parseFloat(c.paddingLeft), b.right - parseFloat(c.paddingRight)]; }) }));
    must(new Set(端.map(String)).size === 1 && 字 === 端[0][0], `端がそろっていない（帯・検索欄・出典の段・答えの字）: ${端.map((x) => x.join("〜")).join(" ／ ")} ／ ${字}`);
    return 端[0].join("〜");
  },
});
for (const [名, viewport] of [
  ["タブレット横", { width: 1024, height: 768 }],
  ["PC", PC],
  ["広い PC", { width: 1920, height: 1080 }],
]) {
  CASES.push({
    name: `${名}では、柱の幅がそろっている`,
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
        const 除く = (e) => e.id === "map" || e.matches(".brand, .sr-only, .pin");
        const 面 = [...document.getElementById("app").children]
          .filter((e) => !除く(e) && getComputedStyle(e).position === "absolute");
        const out = [];
        for (const e of 面) {
          const 元 = e.hidden;
          e.hidden = false;
          const q = e.getBoundingClientRect();
          out.push({ id: e.id || e.className, w: Math.round(q.width) });
          e.hidden = 元;
        }
        return { 板: out, 画面: innerWidth };
      });
      // ⚠ **下限は「集め方が効いていない」を捕まえるためのもの**（⚠ 幅の主張ではない）。
      //   ⚠ **2026-09-01 に 5 → 4 へ下げた。**⚠ **保存の板（`#savedSheet`）と合言葉（`#code`）を
      //     ⚠ `/saved` へ移したので、⚠ 地図の画面の柱が 2 枚減った。**
      //   ⚠ **落ちたときは、⚠ 何が集まったかを字で出す**（⚠ 数だけだと直しようがない）。
      must(r.板.length >= 4,
        `柱が少なすぎる（${r.板.length} 枚: ${r.板.map((x) => x.id).join(" ")}）。⚠ 集め方が効いていない可能性`);
      const 幅 = [...new Set(r.板.map((x) => x.w))];
      must(幅.length === 1,
        `柱の幅がそろっていない: ${r.板.map((x) => `${x.id}=${x.w}`).join(" ")}`);
      // ⚠ **「そろっている」だけだと、⚠ 全部が全幅でも通る**
      must(幅[0] < r.画面 * 0.7,
        `柱が画面（${r.画面}px）いっぱいに広がっている（${幅[0]}px）`);
      return `${r.板.length} 枚とも ${幅[0]}px（画面 ${r.画面}px）`;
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
for (const [名, path] of [
  ["トップ", `/?${TOYOSU}`],
  ["受け取り口", "/take"],
  ["深掘り画面", `/deep?${TOYOSU}`],
]) {
  CASES.push({
    name: `${名}に、アプリへ戻る道がある`,
    path, origin: NEXT_BASE, viewport: PC,
    async check(page) {
      await 画面がそろう(page, path);
      const r = await page.evaluate(() => {
        const a = document.querySelector(".brand__name");
        if (!a) return { 無い: true };
        const q = a.getBoundingClientRect();
        return {
          tag: a.tagName, href: a.getAttribute("href"),
          字: a.textContent.trim(),
          w: Math.round(q.width), h: Math.round(q.height),
          押せる: (() => {
            const t = document.elementFromPoint(Math.round(q.x + q.width / 2),
                                                Math.round(q.y + q.height / 2));
            return !!(t && a.contains(t));
          })(),
        };
      });
      must(!r.無い, "名乗りが無い");
      must(r.tag === "A", `名乗りが押せない（${r.tag}）`);
      must(r.href === "./", `名乗りの行き先が違う: ${r.href}`);
      must(/今昔/.test(r.字), `名乗りに道具の名前が無い: ${r.字}`);
      // ⚠ **リンクにするだけでは 44 を割る**（⚠ 実測 2026-08-30: 中の字は 298×24 だった）
      must(r.h >= 44, `名乗りが 44 を割っている（${r.w}x${r.h}）`);
      must(r.押せる, "名乗りが、何かに覆われて押せない");
      // ⚠ **「戻る」と言わない**（⚠ 一度も見ていない場所には戻れない）
      must(!/もどる|戻る/.test(r.字), `名乗りが「戻る」と言っている: ${r.字}`);
      return `${r.字}（${r.w}x${r.h}）→ ${r.href}`;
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
  setup: (page) => 合言葉の口(page),
  async check(page) {
    const code = await page.evaluate(async () => {
      const 圧縮 = async (t) => {
        const s = new Blob([t]).stream().pipeThrough(new CompressionStream("gzip"));
        return KonjakuSaved.bytes2b64(new Uint8Array(await new Response(s).arrayBuffer()));
      };
      const payload = await KonjakuSaved.toText(
        [{ lat: 35.65531, lon: 139.79672, name: "東京都江東区豊洲三丁目", value: "旧水部", at: 3 }],
        圧縮);
      const res = await fetch("/api/handoff", { method: "POST",
        headers: { "content-type": "application/json" }, body: JSON.stringify({ payload }) });
      return (await res.json()).code;
    });
    await page.locator("#recvIn").fill(code);
    await page.locator("#recvGo").click();
    await 待つ(page, () => document.querySelectorAll("#listItems li").length > 0, "一覧の行");
    const r = await page.evaluate(() => ({
      // ⚠ **「地図をひらく」は置かない**（2026-08-30。⚠ Owner 判断）。
      //   ⚠ **保存した場所を地図にまとめて出す仕組みが、⚠ どこにも無い。**
      //   ⚠ **地図に出る印は「ここ」1 点だけ。**⚠ **前は受け取った 1 件目へ飛ばしていた。**
      地図をひらく: [...document.querySelectorAll("a,button")]
        .filter((e) => e.checkVisibility() && /地図をひらく/.test(e.textContent)).length,
      出口: [...document.querySelectorAll("a[href]")].filter((e) => e.checkVisibility())
        .map((e) => e.getAttribute("href")),
    }));
    must(r.地図をひらく === 0, "「地図をひらく」が残っている");
    // ⚠ **出口をゼロにしない**（⚠ 消すだけだと、⚠ 行き先が無くなる）
    must(r.出口.includes("./"), `アプリへ戻る道が無い: ${JSON.stringify(r.出口)}`);
    must(r.出口.some((h) => /deep\?ll=/.test(h)), `深掘りへの道が無い: ${JSON.stringify(r.出口)}`);
    return `「地図をひらく」0 件 ／ 出口 ${r.出口.join(" ")}`;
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
      受け取った: !document.getElementById("recvGot").hidden,
      入力欄: document.getElementById("recvIn").checkVisibility(),
      控え: JSON.parse(localStorage.getItem("konjaku-next-saved-v1") ?? "[]").length,
    }));
    must(!r.受け取った, "クエリの荷物を読んでいる（⚠ 開くだけで配信元へ届く形）");
    must(r.控え === 0, `クエリの荷物を黙って足している（${r.控え} 件）`);
    // ⚠ **画面は壊さない。**⚠ **合言葉を打つ道は残る**
    must(r.入力欄, "合言葉の入力欄が出ていない");
    return "クエリの荷物は読まない（受け取り 0 ／ 控え 0 ／ 入力欄は出る）";
  },
});

// ⚠ **保存した場所の一覧（`/saved`）**（2026-08-30。⚠ Owner が絵を見て決めた）。
//
// ⚠ **板（地図の上）は URL を持たない。**⚠ **リロードでも戻りでも出せない。**
//   ⚠ **画面にすると URL を持つので、⚠ `/deep` から戻ってこられる。**
// ⚠ **地図の入口（`#savedOpen`）は変えていない**（2026-08-30。Owner 判断）。
//   ⚠ **地図はスマホで触るもの。**⚠ **合言葉を出す入口が板の中にあるので、⚠ 板を残す。**
const 保存の種 = [
  { lat: 36.3418, lon: 138.6353, name: "長野県軽井沢町", value: "低地", at: 1788000000000 },
  { lat: 35.9756, lon: 139.7527, name: "埼玉県春日部市", value: "氾濫平野", at: 1787900000000 },
  { lat: 35.65531, lon: 139.79672, name: "東京都江東区豊洲", value: "旧水部", at: 1787800000000 },
];

for (const [名, viewport] of [["スマホ", SP], ["PC", PC]]) {
  CASES.push({
    name: `${名}の /saved が、保存した場所を並べる`,
    path: "/saved", origin: NEXT_BASE, viewport,
    setup: (page) => page.addInitScript((l) => {
      // ⚠ **控えを先に置く**（⚠ この画面は localStorage からしか作らない）
      localStorage.setItem("konjaku-next-saved-v1", JSON.stringify(l));
    }, 保存の種),
    async check(page) {
      await 待つ(page, () => document.querySelectorAll("#listItems li").length > 0, "一覧の行");
      const r = await page.evaluate(() => {
        const 行 = [...document.querySelectorAll("#listItems li")];
        return {
          件数: 行.length,
          見出し: document.querySelector(".list__h").textContent.trim(),
          // 1 行に押し先は 2 つだけ。場所を開くリンクと、その隣の「削除」。リンクの中にボタンは無い
          押し先: [...new Set(行.map((li) => [...li.querySelectorAll("a[href],button")].map((e) => `${e.parentElement === li ? "" : "中の"}${e.className}`).join()))],
          先: 行.map((li) => li.querySelector("a")?.getAttribute("href")),
          字: 行.map((li) => li.querySelector("a").textContent.replace(/\s+/g, " ").trim()),
          空: document.getElementById("listEmpty").checkVisibility(),
          断り: document.getElementById("listNote").textContent.trim(),
          小さい: [...document.querySelectorAll("a[href],button")]
            .filter((e) => e.checkVisibility())
            .map((e) => { const q = e.getBoundingClientRect();
              return { t: e.textContent.trim().slice(0, 8),
                       w: Math.round(q.width), h: Math.round(q.height) }; })
            .filter((x) => x.w < 44 || x.h < 44),
          あふれ: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        };
      });
      must(r.件数 === 3, `一覧の件数が違う（${r.件数}）`);
      must(/3 件/.test(r.見出し), `件数を言っていない: ${r.見出し}`);
      must(!r.空, "一覧が出ているのに「1 件も無い」が出ている");
      must(r.押し先.join(" ／ ") === "list__a,list__remove", `1 行の押し先が、リンクと「削除」の 2 つでない: ${JSON.stringify(r.押し先)}`);
      // 狭い幅は地図のその場所、広い幅は深掘り。URL に足すのは場所だけ
      const 頭 = 名 === "スマホ" ? "./" : "./deep";
      must(r.先.join() === 保存の種.map((q) => `${頭}?ll=${q.lat.toFixed(5)},${q.lon.toFixed(5)}`).join(),
        `行の行き先が違う: ${JSON.stringify(r.先)}`);
      must(r.字.every((t) => t.endsWith(名 === "スマホ" ? "地図で見る →" : "くわしく →")), `行の右端の字が、行き先と違う: ${r.字[0]}`);
      // ⚠ **板が出していた 3 つを落とさない**（⚠ 町名・保存日・足元の区分）
      must(/長野県軽井沢町/.test(r.字[0]), `町名が無い: ${r.字[0]}`);
      must(/低地/.test(r.字[0]), `足元の区分が無い: ${r.字[0]}`);
      must(/きょう|きのう|日前|週間前|か月前/.test(r.字[0]), `保存日が無い: ${r.字[0]}`);
      must(r.断り === "保存した場所は、この端末に残っています。", `この端末に残っていると言っていない: ${r.断り}`);
      must(!r.小さい.length, `44 を割る操作要素がある: ${r.小さい.map((x) => `${x.t}=${x.w}x${x.h}`).join(" ")}`);
      must(r.あふれ === 0, `横へ ${r.あふれ}px あふれている`);
      return `${r.件数} 件・1 行に、開くと削除・${r.先[0]}`;
    },
  });
}

// ---- 端末の外へ出すボタンは、押す前に、サーバに送ると言う ----
//   送るのは「合言葉で共有」だけ。言葉はボタンの中に在り、読み上げでも、ボタンの名前と一緒に届く。
//   板を開いて閉じただけでは、1 本も送らない。
const 送る字 = "合言葉で共有 サーバに送り、5 分だけ使える合言葉を出します", 送らない字 = "リンクを送る サーバには送りません。長いリンクを、自分あてに送ります";
const 読み上げ = async (page, selector) => {
  const c = await page.context().newCDPSession(page);
  const { root } = await c.send("DOM.getDocument");
  const { nodeId } = await c.send("DOM.querySelector", { nodeId: root.nodeId, selector });
  const { nodes: [n] } = await c.send("Accessibility.getPartialAXTree", { nodeId, fetchRelatives: false });
  return n.name?.value ?? "";
};
for (const [幅, 高, 倍] of [[320, 640, 1], [390, 844, 1], [1280, 800, 1], [320, 640, 2]]) CASES.push({
  name: `別の端末に共有する板は、押す前に、サーバに送ると言い、選ぶまで何も送らない（${幅}px${倍 > 1 ? "・字 200%" : ""}）`,
  path: "/saved", origin: NEXT_BASE, viewport: { width: 幅, height: 高 },
  setup: async (page) => {
    page.送った = [];
    page.on("request", (q) => { if (/\/api\/events$/.test(q.url())) page.送った.push(JSON.parse(q.postData())); });
    await page.route("**/api/handoff", (r) => r.fulfill({ status: 503, contentType: "application/json", body: "{}" }));
    await page.addInitScript(([倍]) => {
      localStorage.setItem("konjaku-next-saved-v1", JSON.stringify([{ lat: 35.6553, lon: 139.7967, name: "豊洲", value: "旧水部", at: 1 }]));
      addEventListener("DOMContentLoaded", () => { document.documentElement.style.fontSize = `${倍 * 100}%`; });
    }, [倍]);
  },
  async check(page) {
    let 要求 = [];
    await 待つ(page, () => document.getElementById("crossDev").checkVisibility(), "ボタン");
    await 待つ(page, () => performance.getEntriesByType("resource").some((e) => /\/api\/events$/.test(e.name)), "開いたことの計測");
    await page.waitForLoadState("networkidle");   // 広い幅では、右の読み物が読み終わってから数える
    page.on("request", (q) => 要求.push(q.url()));
    const 見る = async (いつ) => {
      await page.locator("#crossDev").click();
      await 待つ(page, () => document.getElementById("byCode").checkVisibility(), "渡し方");
      const r = await page.evaluate(() => ({ 見出し: document.querySelector("#code h2").textContent, 横: document.documentElement.scrollWidth - innerWidth,
        見える: ["byCode", "handOut"].every((id) => document.getElementById(id).querySelector("small").checkVisibility()) }));
      must(r.見出し === "別の端末に共有" && r.見える && r.横 <= 0, `${いつ}: ${JSON.stringify(r)}`);
      const 声 = [await 読み上げ(page, "#byCode"), await 読み上げ(page, "#handOut")];
      must(声[0] === 送る字 && 声[1] === 送らない字, `${いつ}: サーバに送るかどうかを、ボタンが言っていない: ${声.join(" ／ ")}`);
    };
    const 閉じる = async () => { await page.locator("#codeClose").click(); await page.waitForTimeout(400); };
    await 見る("1 度目"); await 閉じる(); await 見る("閉じたあと"); await 閉じる();
    must(!要求.length, `開いて閉じただけで、送っている: ${要求.join(" ")}`);
    await 見る("3 度目"); await page.locator("#byCode").click();
    await 待つ(page, () => document.getElementById("codeNote").textContent !== "", "返事");
    must(要求.length === 1 && /\/api\/handoff$/.test(要求[0]), `押したのに送っていないか、ほかへも送っている: ${要求.join(" ")}`);
    must(page.送った.length > 0, "計測が 1 本も飛んでいない（この検査が何も見ていない）");
    must(!page.送った.some((e) => /^share/.test(e.event_type)), "端末への受け渡しを、リンクの共有として数えている");
    // ほかのタブで全部外したら、口も板も消える
    await page.evaluate(() => { const k = "konjaku-next-saved-v1"; localStorage.setItem(k, "[]"); dispatchEvent(new StorageEvent("storage", { key: k })); });
    must(await page.evaluate(() => !["crossDev", "code"].some((id) => document.getElementById(id).checkVisibility())), "渡すものが無いのに残っている");
    return "選ぶ前は 0 本・押すと 1 本・全部外すと消える";
  },
});
for (const [名, 仕込む] of [
  ["1 件も無い", () => {}],
  ["控えが壊れている", () => localStorage.setItem("konjaku-next-saved-v1", "{")],
  ["置き場が無い", () => Object.defineProperty(window, "localStorage", { get() { throw new DOMException("使えない（わざと）", "SecurityError"); } })],
]) CASES.push({
  name: `渡すボタンが無いときは、サーバに送るとも言わない（${名}）`,
  path: "/saved", origin: NEXT_BASE, viewport: SP,
  setup: (page) => page.addInitScript(仕込む),
  async check(page) {
    await 待つ(page, () => document.getElementById("listEmpty").checkVisibility(), "空の案内");
    const r = await page.evaluate(() => ({ 口: document.getElementById("crossDev").checkVisibility(), 板: document.getElementById("code").checkVisibility(),
      字: document.getElementById("byCode").textContent.replace(/\s+/g, " ").trim(), 見える字: document.querySelector("main").innerText }));
    must(!r.口 && !r.板 && r.字.includes("サーバに送り") && !r.見える字.includes("サーバ"), `ボタンが無いのに、送ると言っている: ${JSON.stringify(r)}`);
    return "ボタンも、送るという字も出ない";
  },
});

CASES.push({
  // ⚠ **1 件も無いとき。**⚠ **空白にしない**（`CLAUDE.md` §4-1）。
  //   ⚠ **「無い」だけを言わない。**⚠ **何をすれば並ぶかを言う。**
  name: "/saved は、1 件も無いときに次にすることを言う",
  path: "/saved", origin: NEXT_BASE, viewport: SP,
  async check(page) {
    await 待つ(page, () => document.getElementById("listEmpty").checkVisibility(), "空の案内");
    const r = await page.evaluate(() => ({
      行: document.querySelectorAll("#listItems li").length,
      見出し: document.querySelector(".list__emptyH").textContent.trim(),
      本文: document.querySelector(".list__emptyP").textContent.replace(/\s+/g, " ").trim(),
      断り: document.getElementById("listNote").checkVisibility(),
      戻る道: [...document.querySelectorAll(".brand a")].find((e) => e.checkVisibility())?.getAttribute("href"),
    }));
    must(r.行 === 0, `1 件も無いはずなのに ${r.行} 行ある`);
    must(/保存していません/.test(r.見出し), `見出しが違う: ${r.見出し}`);
    // ⚠ **何をすれば並ぶか**（⚠ 保存の道と、⚠ 受け取る道の 2 つ）
    must(/保存/.test(r.本文) && /並びます/.test(r.本文), `保存の道を言っていない: ${r.本文}`);
    must(/合言葉/.test(r.本文), `別の端末から受け取る道を言っていない: ${r.本文}`);
    // ⚠ **0 件のときに、残っているとは言わない**（⚠ 残っているものが無い）
    must(!r.断り, "1 件も無いのに「この端末に残っています」を出している");
    must(r.戻る道 === "./", `アプリへ戻る道が無い: ${r.戻る道}`);
    return `「${r.見出し}」／ ${r.本文.slice(0, 30)}…`;
  },
});


//   置けなかった理由は 3 つに分ける。書けないだけのときは、理由を言わない（設定のせいだと言わない）。
for (const [名, 理由, 仕込む] of [
  ["書けない", "", () => {
    const 元 = Storage.prototype.setItem;
    Storage.prototype.setItem = function (k, v) {
      if (k === "konjaku-next-saved-v1") throw new DOMException("空きが足りない（わざと）", "QuotaExceededError");
      return 元.call(this, k, v);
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
  name: `受け取り口は、置けなかったときに一覧へ進まず、理由を言い分ける（${名}）`,
  path: "/take", origin: NEXT_BASE, viewport: PC,
  setup: async (page) => {
    await 合言葉の口(page);
    await page.addInitScript(仕込む);
  },
  async check(page) {
    const code = await page.evaluate(async () => {
      const 圧縮 = async (t) => {
        const s = new Blob([t]).stream().pipeThrough(new CompressionStream("gzip"));
        return KonjakuSaved.bytes2b64(new Uint8Array(await new Response(s).arrayBuffer()));
      };
      const payload = await KonjakuSaved.toText(
        [{ lat: 35.65531, lon: 139.79672, name: "東京都江東区豊洲三丁目", value: "旧水部", at: 3 }],
        圧縮);
      const res = await fetch("/api/handoff", { method: "POST",
        headers: { "content-type": "application/json" }, body: JSON.stringify({ payload }) });
      return (await res.json()).code;
    });
    await page.locator("#recvIn").fill(code);
    await page.locator("#recvGo").click();
    // ⚠ **見せてから押してもらう一歩は無い**（2026-08-30）。⚠ **押さずに足しに行く。**
    await 待つ(page, () => !document.getElementById("recvGot").hidden, "置けなかったときの断り");
    const r = await page.evaluate(() => ({
      道: location.pathname,
      見出し: document.getElementById("gotTitle")?.textContent.trim() ?? "",
      本文: document.getElementById("gotBody").textContent.trim(),
      // 見えていて、字の無い段落（読み上げにも残る）
      空の段落: [...document.querySelectorAll("#recv p, #recv h2")].filter((e) => e.checkVisibility() && !e.textContent.trim()).length,
      入力欄: document.getElementById("recvIn")?.checkVisibility() ?? false,
      控え: (() => { try { return localStorage.getItem("konjaku-next-saved-v1"); } catch { return null; } })(),
    }));
    must(!/\/saved$/.test(r.道), `置けていないのに一覧へ進んだ（${r.道}）`);
    // ⚠ **「足しました」と言わない**（⚠ 置けていない）
    must(!/足しました/.test(r.見出し), `置けていないのに足したと言っている: ${r.見出し}`);
    must(/保存できませんでした/.test(r.見出し), `置けなかったと言っていない: ${r.見出し}`);
    must(r.本文 === 理由, `置けない理由が違う: ${r.本文}`);
    must(!r.空の段落, `字の無い段落が ${r.空の段落} つ残っている`);
    // ⚠ **置けていないので、⚠ 控えは変わらない**（⚠ 変わっていたら、⚠ 断りのほうが嘘）
    must(r.控え === (名 === "控えが壊れている" ? "{" : null), `置けていないのに控えが変わった: ${r.控え}`);
    must(!r.入力欄, "置けなかったのに、入力欄が残っている");
    return `${r.道} に留まり「${r.見出し}${r.本文}」`;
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
    await 出たら(page, () => document.getElementById("back").getAttribute("href") !== "./");
    const r = await page.evaluate(() => {
      const a = document.getElementById("back");
      return { 字: a.textContent.trim(), 先: a.getAttribute("href"),
               referrer: document.referrer };
    });
    must(r.referrer === "", `直接ひらいたのに referrer がある: ${r.referrer}`);
    // ⚠ **見ていない場所に「もどる」とは言えない**（`CLAUDE.md` §4）
    must(!/もどる|戻る|ひとつ前/.test(r.字), `直接ひらいたのに戻ると言っている: ${r.字}`);
    must(/地図で見る/.test(r.字), `行き先を言っていない: ${r.字}`);
    // ⚠ **場所を渡す**（⚠ 既定の場所へ飛ばさない）
    must(/ll=\d/.test(r.先 ?? ""), `地図へ場所を渡していない: ${r.先}`);
    return `「${r.字}」→ ${r.先}`;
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
    await 待つ(page, () => document.querySelectorAll("#listItems li").length > 0, "一覧の行");
    // 広い幅の一覧は、右に読み物を出すので深掘りへ移らない。ここで見るのは「来た画面へ戻る」なので、リンクで移る
    await page.evaluate(() => {
      const a = document.createElement("a"); a.href = "./deep?ll=35.65531,139.79672";
      document.body.append(a); a.click();
    });
    await 待つ(page, () => location.pathname.includes("deep"), "深掘り画面");
    await 出たら(page, () => document.getElementById("back").getAttribute("href") !== "./");
    const 字 = await page.evaluate(() => document.getElementById("back").textContent.trim());
    must(/ひとつ前/.test(字), `同じサイトから来たのに、直前へ返す字でない: ${字}`);
    await page.locator("#back").click();
    // ⚠ **道が変わっただけでは待てていない。**⚠ **一覧が作り直されるのを待つ。**
    //   ⚠ **器（道）ではなく、⚠ 結果（行）を待つ**（`CLAUDE.md` §9）。
    //   ⚠ **元は道だけ待って行数を数えており、⚠ 手元で 4 回に 2 回落ちた**
    //     （2026-09-02。⚠ CI でも落ちた）。⚠ **作り直されないなら、⚠ ここで時間切れになる。**
    await 待つ(page,
      () => location.pathname.endsWith("/saved")
        && document.querySelectorAll("#listItems li").length > 0,
      "戻った先の一覧");
    const 戻り = await page.evaluate(() => ({
      道: location.pathname,
      行: document.querySelectorAll("#listItems li").length,
    }));
    must(/\/saved$/.test(戻り.道), `来た画面へ戻っていない（いま ${戻り.道}）`);
    must(戻り.行 === 1, `戻った先の行数が違う（${戻り.行} 行）`);
    return `「${字}」→ ${戻り.道}（${戻り.行} 件）`;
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
    await 出たら(page, () => document.getElementById("back").getAttribute("href") !== "./");
    const 前 = await page.evaluate(() => ({
      字: document.getElementById("back").textContent.trim(),
      referrer: document.referrer, 履歴: history.length,
    }));
    must(/ひとつ前/.test(前.字), `同じサイトの referrer なのに字が違う: ${前.字}`);
    await page.locator("#back").click();
    // ⚠ **戻れないので、⚠ 受け皿が働いて地図へ出る**（⚠ 押しても何も起きない、にしない）
    await page.waitForURL((u) => !/deep/.test(u.pathname), { waitUntil: "commit", timeout: 10000 }).catch(() => {});
    const 後 = await page.evaluate(() => ({
      道: location.pathname, 場所: new URL(location.href).searchParams.get("ll"),
    }));
    must(!/deep/.test(後.道), `押しても行き止まりのまま（いま ${後.道}）`);
    must(後.場所, `地図へ場所を渡していない（${後.道} ／ ll=${後.場所}）`);
    return `戻れない → ${後.道}?ll=${後.場所}`;
  },
});

const PCな幅 = { width: 1440, height: 950 };
const スマホな幅 = { width: 393, height: 830 };   // ⚠ **下の帯が出る高さ**（`tabs.css`）

// 上の帯は、どの画面でも同じ行き先（2026-12-30。Owner 判断）。
//   狭い幅は「今昔」☆ メニュー。/saved と /deep だけ、「今昔」の代わりに「← 地図」。
//   広い幅は「今昔」「地図」「保存した場所」メニュー。
//   DOM には両方の幅のものが在り、CSS が出し分ける。だから、見えて押せるかを画面で測る。
//   ページの下の案内はやめたので、帯は、下まで送っても見えていること。
for (const [名, viewport, 倍] of [["広い幅", PCな幅, 1], ["狭い幅", SP, 1], ["いちばん狭い幅", { width: 320, height: 640 }, 1],
  ["いちばん狭い幅・字 200%", { width: 320, height: 640 }, 2]]) for (const [面, path] of
  [["地図", `/?${TOYOSU}`], ["保存した場所", "/saved"], ["深掘り", `/deep?${TOYOSU}`], ["規約", "/terms"]]) CASES.push({
  name: `上の帯の行き先が、見えて押せる: ${面}（${名}）`, path, origin: NEXT_BASE, viewport,
  setup: (page) => page.addInitScript((倍) => {
    localStorage.setItem("konjaku-next-saved-v1", JSON.stringify([1, 2, 3].map((i) => ({ lat: 35 + i / 10, lon: 139, name: `場所 ${i}`, value: "低地", at: 1 }))));
    // 地図が別の場所を覚えていても、深掘りの「← 地図」は、いま読んでいる場所へ行く
    if (location.pathname === "/deep") sessionStorage.setItem("konjaku-place-v1", JSON.stringify({ lat: 36, lon: 138, from: "map", ll: "" }));
    addEventListener("DOMContentLoaded", () => { document.documentElement.style.fontSize = `${倍 * 100}%`; });
  }, 倍),
  async check(page) {
    await 待つ(page, () => document.getElementById("star").textContent.includes("3"), "☆ の件数");
    await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight)); await page.waitForTimeout(300);
    const r = await page.evaluate(() => ({
      口: [...document.querySelectorAll(".brand__inner > a, .menu__btn")].filter((e) => e.checkVisibility()).map((e) => {
        const b = e.getBoundingClientRect(), 上 = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2);
        return { 名: e.className, 先: e.getAttribute("href"), w: b.width, h: b.height, 左: b.left, 右: b.right, 押せる: e.contains(上) };
      }), 読み: document.getElementById("star").getAttribute("aria-label"), 幅: innerWidth, y: scrollY }));
    const 戻る = ["保存した場所", "深掘り", "受け取り"].includes(面);
    must(r.口.map((x) => x.名).join(" ") === (名 === "広い幅" ? "brand__name brand__map star menu__btn" : `${戻る ? "phoneBack" : "brand__name"} star menu__btn`),
      `帯に出ているものが違う: ${r.口.map((x) => x.名).join(" ")}`);
    for (const x of r.口) {
      must(x.w >= 44 && x.h >= 44, `${x.名} が 44 を割っている（${x.w}x${x.h}）`);
      must(x.押せる && x.左 >= 0 && x.右 <= r.幅, `${x.名} が覆われているか、はみ出している`);
    }
    r.口.slice(1).forEach((x, i) => must(x.左 >= r.口[i].右 - 1, `${r.口[i].名} と ${x.名} が重なっている`));
    must(r.読み === "保存した場所 3 件", `読み上げの名前が違う: ${r.読み}`);
    if (面 === "深掘り" && 名 !== "広い幅") must(/^\.\/\?ll=35\.\d+,139\.\d+$/.test(r.口[0].先), `「← 地図」が、この場所を渡していない: ${r.口[0].先}`);
    return `${r.口.map((x) => x.名).join(" ")}（${Math.round(r.y)}px 送ったあと）`;
  },
});

// 上の帯の左右の端は、その画面の中身の端とそろう（2026-12-30。Owner の指摘）。
//   見える所で測る: 左は印（狭い幅は「← 地図」）、右は三本線。中身は、器の余白の内側。
//   幅の正本は brand.css の .page と --page。広くした画面でも一緒に動くことを、--page を替えて見る。
//   狭い幅の地図だけは、浮かべた箱どうしなので、箱の余白の差（4px）までよしとする。
//   広い幅の地図は、左が板の中の字、右が画面の端（地図は画面の端まで在る）。
for (const [面, path] of [["地図", `/?${TOYOSU}`], ["深掘り", `/deep?${TOYOSU}`], ["保存した場所", "/saved"], ["受け取り", "/take"], ["このサイトについて", "/about"], ["プライバシー", "/privacy"], ["規約", "/terms"], ["無い URL", "/nai/fukai"]]) CASES.push({
  name: `上の帯と中身の、左右の端がそろっている: ${面}`, path, origin: NEXT_BASE, viewport: PCな幅,
  setup: (page) => page.addInitScript(() => localStorage.setItem("konjaku-next-saved-v1", JSON.stringify([{ lat: 35.6735, lon: 139.8255, name: "江東区北砂三丁目", value: "旧水部", at: 1 }]))),
  async check(page) {
    await 待つ(page, () => document.getElementById("star").textContent.includes("1"), "☆ の件数");
    const 測る = () => page.evaluate(() => {
      const 見える = (s) => [...document.querySelectorAll(s)].find((e) => e.checkVisibility()), 箱 = (e) => e.getBoundingClientRect();
      const 内 = (e) => { const c = getComputedStyle(e), q = 箱(e); return [q.left + parseFloat(c.paddingLeft), q.right - parseFloat(c.paddingRight)]; };
      // 一覧と読み物が並ぶときは、左は一覧の左、右は読み物の右。左に目次があるときは、左は目次の左
      const 左器 = 見える("main,#doc,#bar"), 右器 = 見える(".reader__doc") ?? 左器, 地 = 箱(document.querySelector(".brand"));
      return { 帯: [箱(見える(".phoneBack,.brand__name")).left, 箱(見える(".menu__bars")).right], 中身: [内(見える(".about--toc .toc") ?? 左器)[0], 内(右器)[1]],
        地: 地.left === 0 && 地.width === document.documentElement.clientWidth };
    });
    const 出 = [];
    for (const [幅, 広げる] of [[390], [700], [1024], [1280], [1600], [1600, "57rem"]]) {
      await page.setViewportSize({ width: 幅, height: 850 });
      await page.evaluate((v) => document.body.style.setProperty("--page", v ?? ""), 広げる ?? null);
      await page.waitForTimeout(100);
      if (面 === "保存した場所" && 幅 >= 700) await 待つ(page, () => !!document.querySelector(".reader__doc"), "右の読み物");
      const 広い地図 = 面 === "地図" && 幅 >= 700;
      if (広い地図 && 広げる) continue;   // 地図の帯は、いつも画面の幅
      const r = await 測る(); if (広い地図) r.中身[1] = 幅 - 12;
      const 差 = r.帯.map((x, i) => Math.abs(x - r.中身[i])), 許す = 面 === "地図" && 幅 < 700 ? 4.5 : 1;
      must(r.地, `帯の地が、画面の幅いっぱいでない（幅 ${幅}）`);
      must(差.every((d) => d <= 許す), `端がそろっていない（幅 ${幅}${広げる ? `・中身 ${広げる}` : ""}）: 帯 ${r.帯.map(Math.round)} ／ 中身 ${r.中身.map(Math.round)}`);
      const 広さ = r.中身[1] - r.中身[0];
      const 決め = Math.min(幅 - 48, 広げる ? 912 : { 深掘り: 912, 保存した場所: 1256, 規約: 848 }[面] ?? 608);
      must(幅 < 1280 || 広い地図 || Math.abs(広さ - 決め) <= 1, `中身の幅が、決めた幅でない（幅 ${幅}）: ${広さ}`);
      出.push(`${幅}: ${r.中身.map(Math.round).join("-")}`);
    }
    return 出.join(" ／ ");
  },
});

// サイトの案内と明るさは、どの幅でもメニューの中（2026-12-30。Owner 判断。ページの下の案内はやめた）。
for (const [名, viewport, 倍, js] of [["PC", PCな幅, 1, true], ["いちばん狭い幅", { width: 320, height: 640 }, 1, true],
  ["いちばん狭い幅・字 200%", { width: 320, height: 640 }, 2, true], ["JavaScript なし", SP, 1, false]]) CASES.push({
  name: `メニューが開いて、中の行き先へ行ける: ${名}`, path: "/terms", origin: NEXT_BASE, viewport,
  async check(page) {
    // JavaScript が動かないときは、帯の HTML と CSS だけで開けること（同じ字を、動かない画面で開き直す）
    const ctx = js ? null : await page.context().browser().newContext({ javaScriptEnabled: false, viewport });
    const p = ctx ? await ctx.newPage() : page;
    try {
      if (ctx) await p.goto(`${NEXT_BASE}/terms`);
      await p.evaluate((倍) => { document.documentElement.style.fontSize = `${倍 * 100}%`; }, 倍);
      await p.locator(".menu__btn").click();
      const 項目 = p.locator(".menu__item"), 先 = [];
      const 帯の下 = (await p.locator(".brand").boundingBox()).height;
      for (let i = 0; i < await 項目.count(); i++) {
        const a = 項目.nth(i); await a.scrollIntoViewIfNeeded();
        const b = await a.boundingBox(); must(b && b.height >= 44 && b.x >= 0 && b.x + b.width <= viewport.width, `${i + 1} 本目が小さいか、はみ出している: ${JSON.stringify(b)}`);
        先.push((await a.getAttribute("href")).replace(/^mailto:.*/, "メール"));
      }
      must(先.join(" ") === "./about ./privacy ./terms メール", `行き先が違う: ${先.join(" ")}`);
      const 板 = await p.locator(".menu__panel").boundingBox();
      must(板.y >= 帯の下 && 板.y + 板.height <= viewport.height, `板が帯に重なるか、画面から出ている: ${JSON.stringify(板)}`);
      must(await p.locator("#theme").isVisible() === js, js ? "明るさが出ていない" : "動かないのに、明るさが出ている");
      if (js) {   // キーボードだけで、順にたどれて閉じられる
        await p.locator(".menu__btn").focus(); const 順 = [];
        for (let i = 0; i < 5; i++) { await p.keyboard.press("Tab"); 順.push(await p.evaluate(() => document.activeElement.id || document.activeElement.getAttribute("href").replace(/^mailto:.*/, "メール"))); }
        must(順.join(" ") === "./about themeSelect ./privacy ./terms メール", `Tab の順が違う: ${順.join(" ")}`);
        await p.keyboard.press("Escape");
        must(await p.evaluate(() => !document.querySelector(".menu").open && document.activeElement.className === "menu__btn"), "Esc で閉じないか、焦点が戻らない");
      }
      if (js) await p.locator(".menu__btn").click();
      await 項目.nth(0).click(); await p.waitForURL(/\/about/);
      return `${先.join(" ")} ／ 板 ${Math.round(板.width)}x${Math.round(板.height)}`;
    } finally { await ctx?.close(); }
  },
});

// 件数は、保存したその場と、ほかのタブで変わったときにも合う。読めないときは、件数を言わない。
CASES.push({
  name: "上の帯の件数が、いまの控えと合う", path: "/terms", origin: NEXT_BASE, viewport: SP,
  async check(page) {
    const 見る = (p) => p.evaluate(() => [document.getElementById("starMark").textContent, document.getElementById("starCount").textContent, document.getElementById("star").getAttribute("aria-label")].join("|"));
    must(await 見る(page) === "☆|0|保存した場所 0 件", `0 件のとき: ${await 見る(page)}`);
    // ほかのタブの代わり。同じ置き場を持つ別の窓で書くと、この画面へ知らせが届く
    await page.evaluate(() => new Promise((ok) => { const f = document.createElement("iframe"); f.name = "別"; f.onload = ok; f.src = "./about"; document.body.append(f); }));
    const 別 = page.frame({ name: "別" });
    const 書く = (v) => 別.evaluate((v) => localStorage.setItem("konjaku-next-saved-v1", v), v);
    await 書く(JSON.stringify([{ lat: 35, lon: 139, name: "あ", value: "低地", at: 1 }]));
    await 待つ(page, () => document.getElementById("starCount").textContent === "1", "ほかのタブで足した件数");
    must(await 見る(page) === "★|1|保存した場所 1 件", `1 件のとき: ${await 見る(page)}`);
    await 書く("{壊れた");
    await 待つ(page, () => document.getElementById("starCount").textContent === "", "読めないとき");
    must(await 見る(page) === "☆||保存した場所", `読めないとき: ${await 見る(page)}`);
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
for (const [名, viewport] of [
  ["PC", PCな幅],
  ["スマホ", スマホな幅],
]) {
  CASES.push({
    name: `${名}の名乗りは、印と字が縦の真ん中でそろっている`,
    path: "/about", origin: NEXT_BASE, viewport,
    async check(page) {
      await page.waitForTimeout(800);
      const r = await page.evaluate(() => {
        const box = (sel) => {
          const e = document.querySelector(sel);
          if (!e) return null;
          const q = e.getBoundingClientRect();
          return { x: +q.x.toFixed(1), 右: +q.right.toFixed(1),
                   中心: +(q.y + q.height / 2).toFixed(1), 高: +q.height.toFixed(1) };
        };
        return { 名: box(".brand__name"), 印: box(".brand__mark"),
                 題: box(".brand__title"), 添: box(".brand__tag") };
      });
      for (const [k, v] of Object.entries(r)) must(v, `名乗りの ${k} が無い`);
      // ⚠ **3 つの中心が、⚠ 互いに 2px 以内**（⚠ 直す前は 12px 離れていた）
      const 中心 = [r.印.中心, r.題.中心, r.添.中心];
      const ずれ = +(Math.max(...中心) - Math.min(...中心)).toFixed(1);
      must(ずれ <= 2,
        `名乗りの印と字が縦にそろっていない（ずれ ${ずれ}px ／ `
        + `印 ${r.印.中心} 今昔 ${r.題.中心} 添え書き ${r.添.中心}）`);
      // ⚠ **帯の真ん中にいること**（⚠ 3 つそろって上や下へ寄っていないか）
      const 帯から = +(Math.abs(中心[0] - r.名.中心)).toFixed(1);
      must(帯から <= 2, `名乗りが帯の真ん中にいない（${帯から}px ずれ）`);
      // ⚠ **印と名前は 1 つのまとまり、⚠ 添え書きはその説明。**
      //   ⚠ **間を同じにすると 3 つが等間隔になり、⚠ 印が名前から離れて見える。**
      const 印から題 = +(r.題.x - r.印.右).toFixed(1);
      const 題から添 = +(r.添.x - r.題.右).toFixed(1);
      must(印から題 < 題から添,
        `印と名前の間が、名前と添え書きの間より狭くない（${印から題}px / ${題から添}px）`);
      return `ずれ ${ずれ}px（印 ${r.印.中心} 今昔 ${r.題.中心} 添 ${r.添.中心}）`
           + ` ／ 間 ${印から題}px → ${題から添}px`;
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
    const 字 = () => page.evaluate(() =>
      document.getElementById("kickText").textContent.trim());
    const 答え = () => page.evaluate(() =>
      (document.getElementById("gloss").textContent ?? "").trim());
    const 表 = await page.evaluate(() => window.KonjakuAnswer?.WHERE ?? null);
    must(表 && Object.keys(表).length === 7,
      "KonjakuAnswer.WHERE を読めていない（⚠ この検査が何も見ていない）");
    // ⚠ **7 通りが別の字であること**（⚠ 揃えて 1 つに潰さない）。
    must(new Set(Object.values(表)).size === 7,
      `名乗りの 7 通りに同じ字がある: ${Object.values(表).join(" / ")}`);

    // ⚠ 1. ⚠ **初めて開いたとき。**⚠ **位置情報は 1 度も求めていない。**
    await waitAnswer(page);
    const 既定 = await 字();
    must(既定 === 表.default, `初めて開いたときの名乗りが違う: 「${既定}」`);
    must(既定 !== 表.here, "初めて開いたのに、いる場所だと名乗っている");

    // ⚠ 2. ⚠ **地図を引いたあと。**
    //   ⚠ **引く場所を決め打ちしない。**⚠ **地図が受ける点を、⚠ その場で測って選ぶ。**
    //     ⚠ **実際に踏んだ（2026-09-02）**: ⚠ **(187,300) を決め打ちしたら、⚠ 単体では緑・
    //       ⚠ 全件で赤になった。**⚠ **豊洲は年代が 7 つあって板が高く、⚠ その点は板の上だった。**
    //       ⚠ **控えが冷えていると板が低くなるので、⚠ 単体では偶然地図に当たっていた。**
    //     ⚠ **「引けなかった」を「名乗りが変わらない」と読み違えていた。**
    const 引く点 = await page.evaluate(() => {
      // ⚠ **検索欄と、下から出る物のあいだ。**⚠ **ここが、⚠ いちばん広い地図の帯域。**
      const 欄 = document.getElementById("bar").getBoundingClientRect();
      const 帯 = { top: Math.min(...["card", "say"].map((i) => document.getElementById(i))
          .filter((e) => e.checkVisibility()).map((e) => e.getBoundingClientRect().top)) };   // 地図の下の端
      const x = Math.round(innerWidth / 2);
      const y = Math.round((欄.bottom + 帯.top) / 2);
      const t = document.elementFromPoint(x, y);
      return { x, y, 受ける: t ? (t.id || t.className || t.tagName) : "（何も無い）",
               地図: !!(t && (t.id === "map" || t.closest?.("#map"))),
               欄の下: Math.round(欄.bottom), 帯の上: Math.round(帯.top) };
    });
    must(引く点.地図,
      `地図を引ける点が無い（${引く点.x},${引く点.y} は ${引く点.受ける} が受ける ／ `
      + `検索欄の下 ${引く点.欄の下} ／ 帯の上 ${引く点.帯の上}）`);
    await page.mouse.move(引く点.x, 引く点.y);
    await page.mouse.down();
    await page.mouse.move(引く点.x - 60, 引く点.y - 40, { steps: 8 });
    await page.mouse.up();
    await page.waitForFunction(
      (w) => document.getElementById("kickText").textContent.trim() === w,
      表.map, { timeout: 30000 })
      .catch(async (e) => {
        const いま = await page.evaluate(() => ({
          字: document.getElementById("kickText").textContent.trim(),
          答: document.getElementById("gloss").textContent.trim(),
        }));
        throw new Error(`地図を引いても名乗りが変わらない: 待った「${表.map}」`
          + ` ／ いま「${いま.字}」／ 答え「${いま.答}」／ ${e.message.slice(0, 60)}`);
      });
    const 引いたあと = await 字();
    const 答え引いたあと = await 答え();
    must(答え引いたあと.length > 2, "地図を引いたら答えが消えた");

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
    const 失敗時 = await page.evaluate(() =>
      document.getElementById("say").textContent.trim());
    // ⚠ **名乗りは、⚠ 断りに置き換わらない**（⚠ どこを見ているかは残る）。
    must(await 字() === 表.map, `断りが、名乗りを消している: 「${await 字()}」`);
    const 失敗時の答え = await 答え();
    // ⚠ **答えは残っている**（Owner 判断。⚠ 消すと画面が空になる）。
    must(失敗時の答え === 答え引いたあと,
      `現在地が取れなかったら、答えが変わった: 「${答え引いたあと}」→「${失敗時の答え}」`);
    // ⚠ **ただし、⚠ 残っているものが何かを言い直している**（⚠ 断りだけだと嘘になる）。
    const 続き = await page.evaluate((f) => window.KonjakuAnswer.WHERE_STILL[f], "map");
    must(失敗時.includes(続き),
      `断りが、いま出ているものを言っていない: 「${失敗時}」（⚠ 「${続き}」が要る）`);
    must(!失敗時.includes("東京・豊洲"),
      `渋谷を見ている人に「東京・豊洲」と言っている: 「${失敗時}」`);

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
      表.here, { timeout: 30000 })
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
      表.search, { timeout: 30000 })
      .catch((e) => { throw new Error(
        `検索で選んだのに、そう名乗らない: ${e.message.slice(0, 120)}`); });

    return `既定「${既定}」→ 引いたあと「${引いたあと}」→ 取れないとき「${失敗時}」`
         + ` → 取れたとき「${表.here}」→ 検索「${表.search}」`
         + `（引いた点 ${引く点.x},${引く点.y}）`;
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
for (const [名, ll, 詳細版] of [
  ["詳細版が無い土地（軽井沢）", "ll=36.3428,138.6350", false],
  ["詳細版が在る土地（豊洲）", TOYOSU, true],
]) {
  CASES.push({
    name: `${名}で、⚠ 地図が答えと同じことを言う`,
    path: `/?${ll}`, origin: NEXT_BASE, viewport: SP,
    async check(page) {
      await waitAnswer(page);
      must(await page.locator("#legend li").count() === 0, "開いた直後から凡例が出ている（まだ塗っていない）");
      await 成り立ちへ(page);
      // ⚠ **器ではなく、⚠ 塗りが落ち着くのを待つ**（`CLAUDE.md` §9）
      await page.waitForFunction(() => {
        const c = document.querySelector('[data-layer="paint"]');
        if (!c) return false;
        const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
        let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 8) n++;
        const 前 = globalThis.__塗り ?? -1; globalThis.__塗り = n;
        return n === 前 && n > 0;
      }, null, { timeout: 30000, polling: 1200 })
        .catch(() => { throw new Error("地図が 1 画素も塗られないまま 30 秒たった"); });
      const r = await page.evaluate(() => {
        const c = document.querySelector('[data-layer="paint"]');
        const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
        let 塗り = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 8) 塗り++;
        const li = [...document.querySelectorAll("#legend li")];
        return { 塗り, 凡例: li.map((e) => e.textContent.trim()),
                 見えている: li.length > 0 && li[0].checkVisibility(),
                 段: new Set(li.map((e) => Math.round(e.getBoundingClientRect().top))).size,
                 見出し: document.getElementById("gloss").textContent.trim(),
                 二行目: document.getElementById("sub").textContent.trim() };
      });
      must(r.塗り > 0, "地図が 1 画素も塗られていない（⚠ 答えは区分を言っているのに）");
      // ⚠ **凡例は初期画面に出る**（⚠ 色の意味が無いと、⚠ 3/3 が緑を「森」と読んだ）
      must(r.見えている, "凡例が初期画面に出ていない（⚠ 色の意味が分からない）");
      // ⚠ **足元の区分が、⚠ 必ず 1 つ目**（⚠ 自分の立っているところが分からなくなる）
      must(/^[^、]+（ここ）/.test(r.凡例[0]), `凡例の 1 つ目が足元ではない: ${r.凡例[0]}`);
      // ⚠ **答えに出ている区分が、⚠ 凡例にも在る**（⚠ 文章と地図が同じことを言う）。
      //   ⚠ **どちらの行に出るかは土地による**（2026-09-06。hidetzu/konjaku#495）:
      //     ⚠ 明治期が答えた土地   → 2 行目（⚠ 見出しは明治期の答え）
      //     ⚠ 明治期が無い土地     → 見出し（⚠ 2 行目は空）
      const 足元 = r.凡例[0].split("（ここ）")[0];
      must(`${r.見出し}${r.二行目}`.includes(足元),
        `答えと凡例が違う区分を言っている: 凡例「${足元}」`
        + `／ 見出し「${r.見出し}」／ 2 行目「${r.二行目}」`);
      return `塗り ${r.塗り} 画素・凡例 ${r.段} 段 ${JSON.stringify(r.凡例)}`;
    },
  });
}

// 色の意味は、色ごとに 1 行。同じ色の区分を別々の行に出すと、地図で見分けられるように読める。
//   くわしい説明を上げたら隠し、下ろしたら戻す。
for (const [幅, 高, 所, ll] of [[320, 640, "軽井沢", "ll=36.3428,138.6350"], [390, 664, "軽井沢", "ll=36.3428,138.6350"], [390, 664, "豊洲", TOYOSU]]) CASES.push({
  name: `色の意味は、色ごとに 1 行で、「ここ」が先・四角が 1 行目に在り、答えと印に掛からない（${所}・${幅}px）`,
  path: `/?${ll}`, origin: NEXT_BASE, viewport: { width: 幅, height: 高 },
  async check(page) {
    await waitAnswer(page); await 成り立ちへ(page);
    await 待つ(page, () => document.querySelectorAll("#legend li i").length > 0, "色の意味");
    const r = await page.evaluate(() => {
      const 悪い = [], 箱 = (s) => document.querySelector(s).getBoundingClientRect(), L = 箱("#legend"), 板 = 箱("#card"), 印 = 箱(".me"), 出典 = 箱(".attrib__btn");
      const 重 = (a, b) => a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1;
      const li = [...document.querySelectorAll("#legend li")].filter((e) => e.querySelector("i"));
      const 色 = li.map((e) => getComputedStyle(e.querySelector("i")).backgroundColor);
      if (new Set(色).size !== 色.length) 悪い.push(`同じ色が 2 行に分かれている（${色.join()}）`);
      if (!/^[^、]+（ここ）/.test(li[0].textContent.trim())) 悪い.push("「ここ」が先頭でない");
      for (const e of li) {
        const i = e.querySelector("i").getBoundingClientRect(), q = document.createRange(); q.selectNodeContents(e.querySelector("span"));
        const 一 = q.getClientRects()[0], 中 = i.top + i.height / 2;
        if (中 < 一.top || 中 > 一.bottom) 悪い.push("色の四角が、名前の 1 行目に無い");
      }
      if (重(L, 印) || 重(L, 板) || 重(L, 出典)) 悪い.push("印・答え・出典のどれかに重なる");
      if (L.left < 0 || document.documentElement.scrollWidth > innerWidth) 悪い.push("横にはみ出す");
      return { 悪い, 字: li.map((e) => e.textContent.trim()) };
    });
    must(!r.悪い.length, r.悪い.join("・"));
    await ひらく(page);
    must(!await page.locator("#legend").isVisible(), "くわしい説明を上げても、色の意味が残っている");
    await page.locator("#tall").click();
    must(await page.locator("#legend").isVisible(), "説明を下ろしても、色の意味が戻らない（色だけが残る）");
    const 口 = page.locator("#legend button");
    if (await 口.count()) {
      await 口.click();
      const 全 = await page.evaluate(() => {
        const e = document.getElementById("sheet");
        const 色 = [...e.querySelectorAll("li i")].map((i) => getComputedStyle(i).backgroundColor), b = e.getBoundingClientRect();
        return { 行: 色.length, 種: new Set(色).size, 先: e.querySelector("li")?.textContent.trim() ?? "",
          前: [b.bottom - 6, b.top + 20].every((y) => e.contains(document.elementFromPoint(b.left + b.width / 2, y))) };
      });
      must(全.行 > 0 && 全.行 === 全.種, `ぜんぶの一覧で、同じ色が分かれている（${全.行} 行・${全.種} 色）`);
      must(/^[^、]+（ここ）/.test(全.先), `ぜんぶの一覧で「ここ」が先頭でない: ${全.先}`);
      must(全.前, "ぜんぶの一覧が、ほかの物の下に隠れている");
    }
    return r.字.join(" ／ ");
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
const 計測を捕まえる = async (page, 送った = []) => {
  await page.route("**/api/events", async (route) => {
    try { 送った.push(JSON.parse(route.request().postData() ?? "null")); } catch { 送った.push(null); }
    await route.fulfill({ status: 204, body: "" });
  });
  return 送った;
};

// 保存した場所を n 件置いてから開く（形は `saved.js` が読むものと同じ）。
const 控えを置く = (page, n) => page.addInitScript((n) => {
  localStorage.setItem("konjaku-next-saved-v1", JSON.stringify(Array.from({ length: n }, (_, i) => ({
    lat: 35.65531 + i * 0.01234, lon: 139.79672 + i * 0.01234,
    name: "東京都江東区豊洲", value: "埋立地", at: 1756400000000 + i * 86400000,
  }))));
}, n);

for (const [名, path, 待つの, 要る, 控え = null] of [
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
  const 送った = [];
  CASES.push({
    name: `${名}を開くと、⚠ 計測が 1 本だけ飛ぶ`,
    path, origin: NEXT_BASE, viewport: SP,
    setup: async (page) => {
      await watchTime(page); 送った.length = 0; await 計測を捕まえる(page, 送った);
      if (控え !== null) await 控えを置く(page, 控え);
    },
    async check(page) {
      await passTime(page, 待つの ?? 4000);
      // 置いた件数が並んでいること（並んでいないと、0 件の道を 2 回見ただけになる）
      if (控え !== null) {
        const 行 = await page.locator("#listItems .list__a").count();
        must(行 === 控え, `一覧に ${行} 件（${控え} 件のはず）`);
      }
      const 該当 = 送った.filter((b) => b && b.event_type === 要る.event_type);
      must(該当.length === 1,
        `${要る.event_type} が ${該当.length} 本（⚠ 1 本のはず）: ${JSON.stringify(送った)}`);
      const b = 該当[0];
      must(b.metadata?.page === 要る.page, `画面の名前が違う: ${JSON.stringify(b.metadata)}`);
      // 画面の名前のほかに、何も添えていないこと（保存の件数や場所を載せない）
      must(Object.keys(b.metadata).join() === "page", `画面の名前以外も送っている: ${JSON.stringify(b.metadata)}`);
      // ⚠ **入口は、⚠ 「共有リンクで開かれたか」を持つ唯一の記録**（`docs/adr/0104`）。
      //   ⚠ **`deep_accessed` を落とすとき、⚠ ここが消えていないことが条件だった。**
      must(b.entry_point === 要る.entry_point,
        `入口が違う: ${JSON.stringify(b.entry_point)}（⚠ ${JSON.stringify(要る.entry_point)} のはず）`);
      must(typeof b.session_id === "string" && b.session_id, "訪問の印が入っていない");
      must(typeof b.referrer === "string" && b.referrer, "流入元が入っていない");
      return `${要る.event_type}・画面 ${b.metadata.page}・入口 ${b.entry_point ?? "なし"}・流入元 ${b.referrer}`;
    },
  });
}

// ⚠ **場所のページの答えが、⚠ 地図の答えと食い違わないこと**（2026-10-10。hidetzu/konjaku#535）。
//
// ⚠ **これがこの機能の条件。**⚠ **事前に作った答えと、⚠ いま出る答えが違えば、⚠ 嘘を配る。**
//   ⚠ **判定そのものは 1 か所**（⚠ 生成も本番の画面を開いて写している）。
//   ⚠ **それでも、⚠ 写したのは作った時点の答え。**⚠ **資料が変われば食い違う。**
//   ⚠ **静的検査では捕まえられない**（⚠ 片方は本番の判定を走らせないと出ない）。
CASES.push({
  name: "場所のページの答えが、⚠ 地図で同じ座標を開いた答えと一致する",
  path: "/place/tokyo-station", origin: NEXT_BASE, viewport: SP,
  async check(page) {
    const 静 = await page.evaluate(() => {
      const t = (s) => document.querySelector(s)?.textContent?.replace(/\s+/g, " ").trim() ?? null;
      return {
        題: document.title,
        答え: t('[data-ans="head"]'),
        二行目: t('[data-ans="sub"]'),
        lang: document.documentElement.lang,
        canonical: document.querySelector('link[rel="canonical"]')?.getAttribute("href") ?? null,
        地図へ: document.querySelector('a[href^="/?ll="]')?.getAttribute("href") ?? null,
        深掘りへ: document.querySelector('a[href^="/deep?ll="]')?.getAttribute("href") ?? null,
        // ⚠ **画面に ⚠ を出していないこと**（⚠ あれは災害リスクの印。`CLAUDE.md` §4-1）
        危険の印: (document.querySelector("main")?.textContent ?? "").includes("⚠"),
      };
    });
    must(静.lang === "ja", `日本語だと名乗っていない: ${静.lang}`);
    must(/東京駅/.test(静.題), `題に地名が入っていない: ${静.題}`);
    must(静.答え && 静.二行目, `答えが載っていない: ${JSON.stringify(静)}`);
    must(静.canonical === "https://konjaku.hidetzu.work/place/tokyo-station",
      `索引の正本が違う: ${静.canonical}`);
    must(静.地図へ && 静.深掘りへ, "地図・深掘りへの導線が無い");
    must(!静.危険の印, "画面に ⚠ を出している（⚠ あれは災害リスクの印。CLAUDE.md §4-1）");

    // ⚠ **同じ座標を、⚠ 地図で開く**（⚠ 別の道で得た答えと突き合わせる。`CLAUDE.md` §9）
    await page.goto(`${NEXT_BASE}${静.地図へ}`, { waitUntil: "domcontentloaded" });
    await waitAnswer(page);
    const 動 = await page.evaluate(() => {
      const t = (s) => document.querySelector(s)?.textContent?.replace(/\s+/g, " ").trim() ?? null;
      return { 答え: t("#gloss"), 二行目: t("#sub") };
    });
    must(静.答え === 動.答え,
      `答えが食い違う（場所のページ「${静.答え}」／ 地図「${動.答え}」）`
      + "⚠ 事前に作った答えが古い。⚠ npm run build-place で作り直す");
    must(静.二行目 === 動.二行目,
      `2 行目が食い違う（場所のページ「${静.二行目}」／ 地図「${動.二行目}」）`);
    return `「${静.答え}」／ 2 行目も一致 ／ 題「${静.題.slice(0, 14)}…」`;
  },
});

CASES.push({
  // ⚠ **案A の本体**（2026-09-06。Owner 判断）。⚠ **座標は 1 つも送らない。**
  //   ⚠ **画面は座標を持っているので、⚠ 「送っていない」は検査でしか守れない。**
  //   ⚠ **一通り操作してから、⚠ 送った本文を全部見る。**
  name: "計測に、⚠ 座標も町名も user-agent も入らない",
  path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport: SP,
  async check(page) {
    const 送った = await 計測を捕まえる(page);
    await page.goto(`${NEXT_BASE}/?${TOYOSU}`, { waitUntil: "domcontentloaded" });
    await waitAnswer(page);
    // ⚠ **押せるものを一通り押す**（⚠ 送る口を全部通す）
    await ひらく(page);
    await 待つ(page, () => !document.getElementById("share").hidden, "判定");
    await page.locator("#save").click(); await waitForWrite(page);
    await 数まで(page, () => 送った.filter((b) => b?.event_type === "save_place").length, 1);
    await page.waitForTimeout(300);
    must(送った.length > 0, "計測が 1 本も飛んでいない（⚠ この検査が何も見ていない）");
    must(送った.every((b) => b !== null), "読めない本文を送っている");

    // ⚠ **座標・町名・user-agent が、⚠ どこにも入っていないこと**
    const 全部 = JSON.stringify(送った);
    // ⚠ **豊洲の座標そのもの**（⚠ 桁を落として送るのも許さない）
    for (const 印 of [/35\.65/, /139\.79/, /豊洲/, /Mozilla/, /latitude/, /longitude/, /user_agent/])
      must(!印.test(全部), `計測に ${印} が入っている: ${全部.slice(0, 300)}`);
    // ⚠ **鍵も、⚠ 決めた 5 つだけ**（⚠ 何でも入る器にしない）
    const 鍵 = new Set(送った.flatMap((b) => Object.keys(b)));
    const 余り = [...鍵].filter((k) =>
      !["event_type", "session_id", "referrer", "entry_point", "metadata"].includes(k));
    must(!余り.length, `決めていない鍵を送っている: ${余り.join("、")}`);
    // ⚠ **metadata も `page` だけ**
    const m鍵 = new Set(送った.flatMap((b) => Object.keys(b.metadata ?? {})));
    const m余り = [...m鍵].filter((k) => k !== "page");
    must(!m余り.length, `metadata に決めていない鍵がある: ${m余り.join("、")}`);
    // ⚠ **同じ訪問なら、⚠ 印は同じ**（⚠ 1 本ごとに作り直していないこと）
    const 印たち = new Set(送った.map((b) => b.session_id));
    must(印たち.size === 1, `訪問の印が ${印たち.size} 種ある（⚠ 同じ訪問なのに）`);
    // 送ったものを、そのまま本物の受け口へ渡す。形がずれると、本番で 1 件も入らないのに、ほかの検査は緑になる
    for (const b of 送った) {
      const 行 = [], 字 = JSON.stringify(b);
      const env = { DB: { prepare: () => ({ bind: (...a) => ({ run: async () => { 行.push(a); } }) }) } };
      const res = await WORKER_NEXT.fetch(new Request(`${NEXT_BASE}/api/events`, { method: "POST", body: 字,
        headers: { Origin: NEXT_BASE, "Content-Type": "application/json", "Content-Length": String(new TextEncoder().encode(字).length) } }), env);
      must(res.status === 204 && 行.length === 1, `受け口が数えていない（${res.status}・${行.length} 行）: ${字}`);
      must([b.event_type, b.session_id, b.referrer].every((v) => v && 行[0].includes(v)), `受け口が、送ったものを落とした: ${字} → ${JSON.stringify(行[0])}`);
    }
    return `${送った.length} 本（${[...new Set(送った.map((b) => b.event_type))].join(" / ")}）`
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
for (const [名, path] of [["深掘り", `/deep?${TOYOSU}`], ["地図", `/?${TOYOSU}`]]) {
  const 要求 = [];
  CASES.push({
    name: `場所つきの${名}から送る計測の Referer に、⚠ 座標も URL も載らない`,
    path, origin: NEXT_BASE, viewport: SP,
    setup: (page) => { 要求.length = 0; page.on("request", (r) => 要求.push(r)); },
    async check(page) {
      // 画面を開いたことと、判定が出たこと（地図）・境目（深掘り）の 2 本
      const 飛んだ = () => 要求.filter((r) => new URL(r.url()).pathname === "/api/events");
      await 数まで(page, () => 飛んだ().length, 2);
      await page.waitForTimeout(300);
      const 計測 = 飛んだ();
      must(計測.length > 0, "計測が 1 本も飛んでいない（⚠ この検査が何も見ていない）");

      const 行 = [];
      const env = { DB: { prepare: () => ({ bind: (...a) => ({ run: async () => { 行.push(a); } }) }) } };
      for (const r of 計測) {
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
      must(行.length === 計測.length, `受け口が数えたのは ${行.length} / ${計測.length} 本`);

      const ほか = 要求.find((r) => new URL(r.url()).pathname === "/measure-send.js");
      must(ほか, "measure-send.js の要求が見つからない（⚠ 対で見るものが無い）");
      const 対 = (await ほか.allHeaders()).referer ?? "";
      must(/ll=35\.65/.test(対),
        `ほかの要求の Referer まで消えている: 「${対}」（⚠ 同じサイトの中では残す方針）`);
      return `${計測.length} 本とも Referer なし・Origin あり・受け口が ${行.length} 本数えた`;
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
const 着いた = (page) => 待つ(page, () => !document.querySelector("#map[data-sliding]"), "すべり終わり");
const 印の下 = async (page) => { await 着いた(page); const { px, py, z, T } = await page.evaluate(() => {
  // ベクトルの 1 枚は 512px、画像の 1 枚は 256px
  const img = document.querySelector('[data-layer="base"] :is([data-tile], img)'), T = img.dataset.tile ? 512 : 256;
  const [z, x, y] = (img.dataset.tile ?? img.src.match(/\d+\/\d+\/\d+(?=\.png)/)[0]).split("/").map(Number);
  const 絵 = img.getBoundingClientRect(), 印 = document.querySelector("#map .me").getBoundingClientRect();
  const px = x * T + (印.left + 印.width / 2 - 絵.left), py = y * T + (印.top + 印.height / 2 - 絵.top);
  return { px, py, z, T };
}), [lon, lat] = placeAt(px / T, py / T, z); return { px, py, lon, lat }; };
// ⚠ **答えの場所。**⚠ **深掘りの行き先に入っている座標**（⚠ 保存と「この場所を共有」も同じものを使う）。
const 答えの場所 = (page) => page.evaluate(() => {
  const [lat, lon] = new URL(document.getElementById("deepLink").href).searchParams.get("ll").split(",").map(Number);
  return { lat, lon };
});
// ⚠ 1px は約 0.00002 度。⚠ **半端な px の丸めは許し、⚠ 数 px のずれは落とす**
const 同じ所 = (a, b) => Math.abs(a.lat - b.lat) < 0.00004 && Math.abs(a.lon - b.lon) < 0.00004;
const 答えが追いつく = async (page) => {
  const 今 = await 印の下(page);
  await page.waitForFunction(({ lat, lon }) => {
    const [a, b] = new URL(document.getElementById("deepLink").href).searchParams.get("ll").split(",").map(Number);
    return Math.abs(a - lat) < 0.00004 && Math.abs(b - lon) < 0.00004;
  }, 今, { timeout: 15000 }).catch(() => {});
  const 点 = await 印の下(page), 答 = await 答えの場所(page);
  must(同じ所(点, 答), `地図の真ん中と、答えの場所が違う（地図 ${点.lat.toFixed(5)},${点.lon.toFixed(5)}`
    + ` ／ 答え ${答.lat},${答.lon}）`);
  return 点;
};
const 指を作る = async (page) => {
  const s = await page.context().newCDPSession(page);
  const 送る = (type, 点) => s.send("Input.dispatchTouchEvent",
    { type, touchPoints: 点.map(([x, y, id], i) => ({ x, y, id: id ?? i })) });   // touchEnd に渡した点は、離す指
  const 引く = async ([x0, y0], [x1, y1], 終わり = "touchEnd") => {
    await 送る("touchStart", [[x0, y0]]);
    for (let i = 1; i <= 20; i++) {
      await 送る("touchMove", [[x0 + (x1 - x0) * i / 20, y0 + (y1 - y0) * i / 20]]);
      await page.waitForTimeout(16);
    }
    await 送る(終わり, []);
  };
  const 叩く = async (x, y) => { await 送る("touchStart", [[x, y]]); await 送る("touchEnd", []); };
  return { 送る, 引く, 叩く };
};

for (const [名, 終わり] of [["離す", "touchEnd"], ["途中で取り上げられる", "touchCancel"]]) CASES.push({
  name: `地図を指で引くと最後まで付いてきて、⚠ 答えも同じ場所になる（${名}）`,
  path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport: SP, hasTouch: true,
  async check(page) {
    await waitAnswer(page);
    const 指 = await 指を作る(page);
    for (const [向き, から, まで, dx, dy] of [
      ["横", [290, 200], [90, 200], 200, 0], ["縦", [180, 130], [180, 250], 0, -120]]) {
      const 前 = await 印の下(page);
      await 指.引く(から, まで, 終わり);
      const 後 = await 印の下(page);
      must(Math.abs(後.px - 前.px - dx) < 2 && Math.abs(後.py - 前.py - dy) < 2,
        `${向き}に引いたのに、付いてきたのは ${(後.px - 前.px).toFixed(0)}, ${(後.py - 前.py).toFixed(0)}px`
        + `（${dx}, ${dy}px のはず）`);
      await 答えが追いつく(page);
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
    const 前 = await 印の下(page);
    const 取り上げ = page.evaluate(() => new Promise((ok) => {
      document.getElementById("map").addEventListener("pointercancel", () => ok(true), { once: true });
      setTimeout(() => ok(false), 5000);
    }));
    await (await 指を作る(page)).引く([290, 200], [90, 200]);
    must(await 取り上げ, "ブラウザが取り上げなかった（⚠ この検査が何も見ていない）");
    const 後 = await 答えが追いつく(page);
    must(Math.abs(後.px - 前.px) > 5, "地図が 1 度も動いていない（⚠ この検査が何も見ていない）");
    return `${(後.px - 前.px).toFixed(0)}px 動いた所で取り上げられ、答えもそこになった`;
  },
});

CASES.push({
  name: "地図を叩くと、⚠ 叩いた所が選ばれる（⚠ 印・メニュー・検索欄では動かない）",
  path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport: SP, hasTouch: true,
  async check(page) {
    await waitAnswer(page);
    await waitEras(page);
    const 指 = await 指を作る(page);
    const 真ん中 = (sel) => page.evaluate((s) => {
      const r = document.querySelector(s).getBoundingClientRect();
      return [r.left + r.width / 2 + 4, r.top + r.height / 2 + 3];
    }, sel);
    const 始 = await 印の下(page);
    const 動かない = async (何) => {
      await page.waitForTimeout(500);
      const 今 = await 印の下(page);
      must(Math.abs(今.px - 始.px) < 1 && Math.abs(今.py - 始.py) < 1,
        `${何}のに、地点が ${(今.px - 始.px).toFixed(0)}, ${(今.py - 始.py).toFixed(0)}px 動いた`);
    };
    // 境目の印は、くわしい説明を上げているあいだだけ出る（言葉と一緒に出す）
    await ひらく(page);
    await 待つ(page, () => document.querySelector(".edge-mark .near-dot")?.checkVisibility(), "境目の印");
    await 指.叩く(...await 真ん中(".edge-mark .near-dot")); await 動かない("印（.edge-mark）を叩いた");
    await page.locator("#tall").click();
    for (const sel of [".me", ".me-label"]) {
      await 指.叩く(...await 真ん中(sel)); await 動かない(`印（${sel}）を叩いた`);
    }
    await 指.叩く(...await 真ん中(".menu__btn"));
    must(await page.evaluate(() => document.querySelector(".menu").open), "メニューが開いていない");
    await 指.叩く(60, 250); await 動かない("メニューを閉じるために叩いた");
    must(!await page.evaluate(() => document.querySelector(".menu").open), "地図を叩いてもメニューが閉じない");
    await 指.叩く(...await 真ん中("#q"));
    must(await page.evaluate(() => document.activeElement.id === "q"), "検索欄に入れていない");
    await 指.叩く(60, 250); await 動かない("文字盤を閉じるために叩いた");
    must(await page.evaluate(() => document.activeElement.id !== "q"), "地図を叩いても検索欄から出ない");

    // ⚠ **ここから、⚠ 叩いた所へ動くこと。**⚠ 指は数 px ぶれるので、⚠ ぶれも入れる
    const 印 = await page.evaluate(() => {
      const r = document.querySelector("#map .me").getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    });
    await 指.送る("touchStart", [[100, 150]]);
    await 指.送る("touchMove", [[103, 152]]);
    await 指.送る("touchEnd", []);
    await page.waitForTimeout(100);
    const 後 = await 印の下(page);
    const ずれ = [後.px - 始.px - (100 - 印.x), 後.py - 始.py - (150 - 印.y)];
    must(ずれ.every((v) => Math.abs(v) <= 3.5), `叩いた所から ${ずれ.map((v) => v.toFixed(0))}px ずれた所が選ばれた`);
    await 答えが追いつく(page);
    return `印 3 つ・メニュー・検索欄では動かず、(100, 150) を叩くとそこが選ばれた`;
  },
});

CASES.push({
  // ⚠ **`touch-action:none` にすると落ちる。**⚠ 画面を大きくする操作を奪わない。
  name: "地図を 2 本の指でつまむと画面が大きくなり、⚠ 地点は動かない（⚠ くわしい説明の中も送れる）",
  path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport: { width: 320, height: 480 }, hasTouch: true,
  async check(page) {
    await waitAnswer(page); await waitEras(page);
    await 成り立ちへ(page); await ひらく(page);   // 「地図」の説明は短く、送るものが無い
    const 指 = await 指を作る(page);
    const r = await page.evaluate(() => {
      const c = document.getElementById("card"), b = c.getBoundingClientRect();
      return { x: b.left + 20, y: b.bottom - 20, 余り: c.scrollHeight - c.clientHeight };
    });
    must(r.余り > 20, `カードの中に送るものが無い（余り ${r.余り}px。⚠ この検査が何も見ていない）`);
    await 指.引く([r.x, r.y], [r.x, r.y - 100]);
    await page.waitForTimeout(500);
    const 送り = await page.evaluate(() => document.getElementById("card").scrollTop);
    must(送り > 10, `カードの中が送れない（${送り}px）`);

    const 前 = await 印の下(page), 答 = await 答えの場所(page);
    // 2 本の指は、初めから 140px 離す。ブラウザは、指が約 125px 離れるまで、つまんだと数えない。
    //   30px から 150px へ開いていたときは、数えられるのが終わりの 2 回だけで、それが 1 回にまとまると、ちょうど 1.2 倍で落ちた。
    const つまむ = (i) => [[90 - i * 6, 90], [230 + i * 6, 90]];
    must(await page.evaluate((点) => 点.every(([x, y]) => document.elementFromPoint(x, y)?.closest("#map")), つまむ(0)),
      "指を置く所が、地図の上でない（この検査が何も見ていない）");
    await 指.送る("touchStart", [つまむ(0)[0]]);
    await 指.送る("touchStart", つまむ(0));
    for (let i = 1; i <= 12; i++) {
      await 指.送る("touchMove", つまむ(i));
      await page.waitForTimeout(16);
    }
    await 指.送る("touchEnd", []);
    await page.waitForTimeout(600);
    const 倍 = await page.evaluate(() => visualViewport.scale);
    must(倍 > 1.2, `つまんでも画面が大きくならない（${倍} 倍）`);
    const 後 = await 印の下(page), 答後 = await 答えの場所(page);
    must(Math.abs(後.px - 前.px) < 1 && Math.abs(後.py - 前.py) < 1 && 同じ所(答, 答後),
      `つまんだだけで地点が ${(後.px - 前.px).toFixed(0)}, ${(後.py - 前.py).toFixed(0)}px 動いた`);
    return `${倍.toFixed(1)} 倍・地点はそのまま・カードは ${送り.toFixed(0)}px 送れた`;
  },
});

CASES.push({
  // 前は、2 本目が地図の部品に乗ると、地図が 2 本目に気づかず、1 本目に引かれて（離すと、叩いたことになって）場所が動いた。
  name: "2 本の指のどちらかが、地図に重なる部品に乗っても、地点は動かない（1 本で押すのは効く）",
  path: "/?ll=35.672062,139.799647", origin: NEXT_BASE, viewport: { width: 390, height: 664 }, hasTouch: true,
  async check(page) {
    await waitAnswer(page); await waitEras(page);   // 板が伸びきってから、指を置く所を決める
    const 指 = await 指を作る(page), 動いた = [], 見た = [];
    const 倍率 = await page.context().newCDPSession(page);
    const 押す前 = await 印の下(page);
    for (const [sel, 効いた] of [["#q", () => document.activeElement?.id === "q"], [".menu__btn", () => !!document.querySelector(".menu[open]")],
      ['#modes [data-mode="land"]', () => document.getElementById("app").dataset.mode === "land"]]) {
      const b = await page.locator(sel).first().boundingBox();
      await 指.叩く(b.x + b.width / 2, b.y + b.height / 2);
      await 待つ(page, 効いた, `${sel} を 1 本の指で押す`);
      await page.evaluate(() => { document.activeElement?.blur(); document.querySelector(".menu").open = false; });
    }
    const 押した後 = await 印の下(page);
    must(Math.hypot(押した後.px - 押す前.px, 押した後.py - 押す前.py) < 1, "部品を 1 本の指で押しただけで、地点が動いた");

    // 離したあと、遅れて動くことがある。1 回ごとに待つ代わりに、次の回の始まりで、前の回から動いていないのを見る
    let last = null;
    const checkLateMove = (now) => { if (last && Math.hypot(now.px - last.px, now.py - last.py) >= 1) 動いた.push(`${last.言い方}のあと、遅れて`); };
    for (const [名, sel] of [["地図", "#map"], ["右上の部品", "#corner .attrib"], ["答えの板", "#card"], ["下の帯", '#modes [data-mode="land"]'], ["検索欄", "#q"], ["散歩道の番号", ".near-mark"]]) {
      if (sel === ".near-mark") {
        await page.waitForTimeout(150); checkLateMove(await 印の下(page)); last = null;
        await page.goto(`${NEXT_BASE}/?ll=35.672062,139.799647`); await waitAnswer(page); await waitEras(page);
        await page.locator('#modes [data-mode="near"]').click();
        await 待つ(page, () => [...document.querySelectorAll(".near-mark")].some((e) => e.checkVisibility()), "散歩道の番号");
      }
      for (const [先, つまむ, 離す] of [["地図", true, 0], ["地図", true, 1], ["部品", true, 0], ["部品", true, 1], ["地図", false, 0], ["地図", false, 1]]) {
        const 言い方 = `${名}（${先}が先、${つまむ ? "つまむ" : "触れるだけ"}、${離す + 1} 本目から離す）`;
        const 地図の指 = 先 === "地図" ? 0 : 1, 残り = 1 - 離す;
        const 初め = await 答えが追いつく(page), 答 = await 答えの場所(page);
        checkLateMove(初め);
        // 部品のいちばん上に出ている 1 点と、そこから離れる向きへ引ける地図の 1 点。板の高さが変わるので、毎回決める
        const 点 = await page.evaluate((sel) => {
          // まわりも地図の所だけ。ブラウザは、指の当たりを近くのボタンへ寄せる
          const 空き = (x, y) => [-30, 0, 30].every((dx) => [-30, 0, 30].every((dy) => {
            const t = document.elementFromPoint(x + dx, y + dy); return t?.closest("#map") && !t.closest("button");
          }));
          for (const e of document.querySelectorAll(sel)) {
            const r = e.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height * (sel === "#map" ? 0.2 : 0.5);
            if (!e.checkVisibility() || !document.elementFromPoint(x, y)?.closest(sel)) continue;
            let 近い = null;
            for (let my = 40; my < innerHeight; my += 10) for (let mx = 40; mx < innerWidth; mx += 10) {
              const 間 = Math.hypot(mx - x, my - y), vx = (mx - x) / 間, vy = (my - y) / 間;
              const 引く = Math.max(100, 間 / 2), 先x = mx + vx * 引く, 先y = my + vy * 引く;   // 離れているほど、長く引かないと広がらない
              if (間 > 140 && !(近い?.間 <= 間) && 空き(mx, my) && 先x > 5 && 先x < innerWidth - 5 && 先y > 5 && 先y < innerHeight - 5) 近い = { 間, 地図: [mx, my], 部品: [x, y], 向き: [vx * 引く / 10, vy * 引く / 10] };
            }
            if (近い) return 近い;
          }
          return null;
        }, sel);
        must(点, `${名}: 指を置く所が見つからない（この検査が何も見ていない）`);
        const 置く = (i) => [0, 1].map((k) => (k === 地図の指 ? 点.地図.map((v, 軸) => v + 点.向き[軸] * i) : 点.部品));
        await page.evaluate(() => { window.当たり = []; addEventListener("pointerdown", (e) => 当たり.push(e.target), { capture: true, signal: (window.やめる = new AbortController()).signal }); });
        await 指.送る("touchStart", [置く(0)[0]]); await 指.送る("touchStart", 置く(0));
        must(await page.evaluate(([sel, 地]) => { やめる.abort(); return 当たり.length === 2 && 当たり[1 - 地].closest(sel) && 当たり[地].closest("#map") && !当たり[地].closest("button"); }, [sel, 地図の指]),
          `${言い方}: 指が、地図と部品に 1 本ずつ乗っていない（この検査が何も見ていない）`);
        if (つまむ) for (const i of [2, 4, 6, 8, 10]) await 指.送る("touchMove", 置く(i));   // 画面が受け終わるまで返らない。5 回なら約 1.7 倍、4 回だと約 1.4 倍で、下限に近い
        const 終 = 置く(つまむ ? 10 : 0);
        await 指.送る("touchEnd", [[...終[離す], 離す]]);
        // つまんだあと、残った 1 本で続けて引く
        if (つまむ) for (const i of [2, 4, 6]) await 指.送る("touchMove", [[終[残り][0] + (終[残り][0] > 195 ? -i : i) * 10, 終[残り][1], 残り]]);
        await 指.送る("touchEnd", []); await page.evaluate(() => new Promise((f) => requestAnimationFrame(() => requestAnimationFrame(f))));
        const 倍 = await page.evaluate(() => visualViewport.scale);
        if (つまむ) must(倍 > 1.2, `${言い方}: つまんでも画面が大きくならない（${倍} 倍）`);
        const 後 = await 印の下(page), 答後 = await 答えの場所(page), ずれ = Math.hypot(後.px - 初め.px, 後.py - 初め.py);
        if (ずれ >= 1 || !同じ所(答, 答後)) 動いた.push(`${言い方}で ${ずれ.toFixed(0)}px`);
        見た.push(倍.toFixed(1)); last = { ...後, 言い方 };
        // 広がったままだと、次に指を置く所がずれる
        await 倍率.send("Emulation.setPageScaleFactor", { pageScaleFactor: 1 });
        await 待つ(page, () => visualViewport.scale === 1, "倍率が戻る");
      }
    }
    await page.waitForTimeout(150); checkLateMove(await 印の下(page));
    must(!動いた.length, `2 本の指で触れただけで、地点が動いた: ${動いた.join(" ／ ")}`);
    return `${見た.length} 通り、倍率 ${見た.join(" ")}`;
  },
});

CASES.push({
  // ⚠ **見るのは「選択が無い」こと。**⚠ 青くなっていたのは、⚠ 地図の上の物が字として選ばれていたから。
  name: "マウスで地図を引いても、⚠ 地図が青くならない", path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport: PC,
  async check(page) {
    await waitAnswer(page);
    const 前 = await 印の下(page);
    await page.mouse.move(900, 300); await page.mouse.down();
    await page.mouse.move(700, 240, { steps: 15 });
    const 選 = await page.evaluate(() => getSelection().type);
    await page.mouse.up();
    const 後 = await 印の下(page);
    must(Math.abs(後.px - 前.px - 200) < 2, "地図が付いてきていない（⚠ この検査が何も見ていない）");
    must(選 !== "Range", "地図の上の物が選ばれている（⚠ 地図が青くなる）");
    // ⚠ **右のボタンは、⚠ 場所を選ぶ操作ではない**
    await page.mouse.click(700, 300, { button: "right" });
    const 右 = await 印の下(page);
    must(Math.abs(右.px - 後.px) < 1 && Math.abs(右.py - 後.py) < 1, "右のボタンで地点が動いた");
    return `引いている間の選択は ${選}`;
  },
});

{
  let 待たせる = null;
  // 動かしてから次の答えが出るまで、カードには前の答えが出ている。その間に保存すると、残るのは印の在る場所。
  //   前の答えの区分は付けない（前の答えに、新しい座標が付いていたことがある）。
  for (const [label, viewport, fromX] of [["スマホ", SP, 330], ["PC", PC, 1000]]) CASES.push({
    name: `次の答えを待っている間に保存すると、印の在る場所が残り、出ている前の答えは付かない（${label}）`,
    path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport,
    setup: async (page) => {
      待たせる = null;
      await page.route(/experimental_landformclassification/, async (r) => { await 待たせる; await r.fallback(); });
    },
    async check(page) {
      await waitAnswer(page);
      await 待つ(page, () => !document.getElementById("share").hidden, "判定");
      const 前 = await 答えの場所(page);
      let 放す; 待たせる = new Promise((ok) => { 放す = ok; });
      try {
        // ⚠ **隣のタイルまで動かす**（⚠ 同じタイルの中だと、⚠ 取り終えたものですぐ答えが出る）
        for (let i = 0; i < 3; i++) {
          await page.mouse.move(fromX, 200); await page.mouse.down();
          await page.mouse.move(fromX - 290, 200, { steps: 6 }); await page.mouse.up();
        }
        await page.waitForTimeout(600);
        const 地図 = await 印の下(page);
        must(!同じ所(地図, 前), "地図が動いていない（⚠ この検査が何も見ていない）");
        await page.locator("#save").click(); await waitForWrite(page);
        const 控え = await page.evaluate(() => KonjakuSaved.load(localStorage).list[0]);
        must(控え, "保存されていない");
        must(同じ所(控え, 地図), `印の在る場所でなく、前の場所が残った: ${JSON.stringify(控え)}`);
        must(!控え.value && !控え.gloss && !控え.meiji, `前の答えに、別の場所の座標が付いた: ${JSON.stringify(控え)}`);
      } finally { 放す(); }
      await 答えが追いつく(page);
      await 待つ(page, () => KonjakuSaved.load(localStorage).list[0]?.value, "あとから届いた区分");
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
    const center = await 印の下(page);
    must(center.lon > 180.001, `世界の端の外まで引けていない（この検査が何も見ていない）: ${center.lon}`);
    const isEdge = (url) => { const [lat, lon] = (new URL(url, NEXT_BASE).searchParams.get("ll") ?? "").split(",").map(Number); return lon === 180 && Math.abs(lat - 35) < 0.001; };
    await 出たら(page, () => /,180\./.test(document.getElementById("deepLink").getAttribute("href")));
    const deep = await page.evaluate(() => { const a = document.getElementById("deepLink"); return { hidden: a.hidden, href: a.getAttribute("href") }; });
    must(!deep.hidden && isEdge(deep.href), `「くわしく」のリンクが、端の点でない: ${JSON.stringify(deep)}`);
    await 待つ(page, () => !document.getElementById("share").hidden, "この場所を共有");
    await waitAnswer(page); await ひらく(page);
    await page.locator("#share").click();
    await 待つ(page, () => globalThis.shared, "共有シートへ渡すもの");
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
  const isAt = (r, ll) => 同じ所(r, { lat: Number(ll.slice(3).split(",")[0]), lon: Number(ll.split(",")[1]) });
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
  const waitSettled = (page) => 待つ(page, () => !document.getElementById("tall").hidden && document.getElementById("gloss").textContent !== KonjakuAnswer.MAP.途中, "区分の返事");
  const openHeld = async (page) => {
    const release = page.hold();
    await page.goto(`${NEXT_BASE}/?${TOYOSU}`, { waitUntil: "domcontentloaded" });
    await 待つ(page, () => document.getElementById("save").checkVisibility() && document.getElementById("gloss").textContent === KonjakuAnswer.MAP.途中, "答えを待つあいだの保存");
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
      must(isAt(await 印の下(page), TOYOSU) && await page.locator("#save").getAttribute("aria-pressed") === "true", "一覧から、保存した場所が開かない");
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
      must(!isAt(await 印の下(page), TOYOSU), "場所が替わっていない（この検査が何も見ていない）");
      must(await page.locator("#save").getAttribute("aria-pressed") === "false", "替えた先の場所が、保存ずみに見える");
      release();
      await 待つ(page, () => KonjakuSaved.load(localStorage).list[0]?.value, "あとから届いた区分");
      await waitAnswer(page); await page.waitForTimeout(500);
      const list = await listSaved(page), real = await page.evaluate(async ([lon, lat]) => (await KonjakuLand.terrain({ lon, lat })).value, [first[0].lon, first[0].lat]);
      must(JSON.stringify(list[1]) === JSON.stringify(other), `別の場所の控えに書いた: ${JSON.stringify(list[1])}`);
      must(list.length === 2 && isAt(list[0], TOYOSU) && list[0].value === real && list[0].gloss && list[0].meiji && list[0].at === first[0].at, `書き足した控えが違う（${real}）: ${JSON.stringify(list)}`);
      return `${list[0].value}・${list[0].meiji}`;
    },
  }, {
    ...start, name: "答えを待つあいだに、押した場所を調べ始めるより先に保存しても、前の場所の区分を書かない",
    async check(page) {
      await page.goto(`${NEXT_BASE}/`, { waitUntil: "domcontentloaded" }); await waitAnswer(page);
      // このあと調べる場所の区分は、前の場所と違うものにする
      const before = await page.evaluate(() => { const real = KonjakuLand.terrain;
        KonjakuLand.terrain = async (...a) => ({ ...(await real(...a)), ok: true, state: "ok", value: "砂州・砂丘" }); return document.getElementById("gloss").textContent; });
      await page.mouse.click(80, 250); await page.evaluate(() => document.getElementById("save").click()); await waitForWrite(page);
      must((await listSaved(page)).length === 1, "押した直後に、保存できない");
      await 待つ(page, () => KonjakuSaved.load(localStorage).list[0].value, "あとから届いた区分");
      const [r] = await listSaved(page), here = await 印の下(page);
      must(r.value === "砂州・砂丘" && 同じ所(r, here), `前の場所の区分か座標が残った（${before}）: ${JSON.stringify(r)}`);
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
      const here = await 印の下(page), waiting = await see();
      must(page.ground.held > 0 && !isAt(here, TOYOSU) && waiting.tall === "hint" && waiting.gloss === before.gloss, `前の答えを出したまま、待っていない（この検査が何も見ていない）: ${JSON.stringify([before, waiting])}`);
      await press(page);
      const [first, ...rest] = await listSaved(page);
      must(!rest.length && 同じ所(first, here), `印の在る場所でなく、前の場所が残った: ${JSON.stringify(first)}`);
      must(!first.value && !first.gloss && !first.meiji, `前の場所の区分が付いた: ${JSON.stringify(first)}`);
      const said = await page.locator("#did").innerText();
      must((await see()).star === "true" && said.includes("保存しました"), `保存したのに、★ か 1 行が出ない: ${said}`);
      await page.evaluate(() => { globalThis.stars = []; const save = document.getElementById("save");
        new MutationObserver(() => stars.push(save.getAttribute("aria-pressed"))).observe(save, { attributes: true, attributeFilter: ["aria-pressed"] }); });
      release();
      await 待つ(page, () => KonjakuSaved.load(localStorage).list[0]?.value, "あとから届いた区分");
      await waitSettled(page); await page.waitForTimeout(500);
      const list = await listSaved(page), real = await page.evaluate(async ([lon, lat]) => (await KonjakuLand.terrain({ lon, lat })).value, [first.lon, first.lat]);
      must(list.length === 1 && 同じ所(list[0], here) && list[0].value === real, `書き足した控えが違う（${real}）: ${JSON.stringify(list)}`);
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
const 覚え = "konjaku-place-v1";
const 地図で選ぶ = async (page) => {
  await waitAnswer(page);
  await page.mouse.move(280, 220); await page.mouse.down();
  await page.mouse.move(130, 170, { steps: 6 }); await page.mouse.up();
  return 答えが追いつく(page);
};
const 開き直す = async (page, 操作) => {
  await 操作();
  await 待つ(page, () => !!document.getElementById("deepLink") && !document.getElementById("share").hidden, "判定");
  return 答えが追いつく(page);
};
const 名乗り = (page) => page.evaluate(() =>
  Object.keys(KonjakuAnswer.WHERE).find((k) => KonjakuAnswer.WHERE[k] === document.getElementById("kickText").textContent));

for (const [名, path] of [["場所なし", "/"], ["場所つきのリンク", `/?${KASUKABE}`]]) CASES.push({
  name: `選んだ場所が、⚠ 一覧・読み直し・読み物から戻っても残る（${名}で開いたとき）`,
  path, origin: NEXT_BASE, viewport: SP,
  async check(page) {
    const 選んだ = await 地図で選ぶ(page);
    const 残る = async (何, 操作) => {
      const 今 = await 開き直す(page, 操作);
      must(同じ所(今, 選んだ), `${何}、選んだ場所（${選んだ.lat.toFixed(5)},${選んだ.lon.toFixed(5)}）が`
        + ` ${今.lat.toFixed(5)},${今.lon.toFixed(5)} に変わった`);
      must(await 名乗り(page) === "map", `${何}、出どころが ${await 名乗り(page)} になった`);
    };
    await 残る("読み直したら", () => page.reload());
    await 残る("読み物から戻ったら", async () => {
      await page.evaluate(() => document.getElementById("deepLink").click());
      await page.waitForURL(/\/deep/); await page.waitForTimeout(800);
      await page.locator("#phoneBack").click();
      await page.waitForURL((u) => u.pathname === "/");
    });
    await 残る("一覧から地図へ進んだら", async () => {
      await page.locator("#star").click();
      await page.waitForURL(/\/saved/);
      await page.locator("#phoneBack").click();
      await page.waitForURL((u) => u.pathname === "/");
    });
    // ⚠ **場所つきのリンクを新しく開いたら、⚠ リンクの場所が勝つ**
    const リンク = await 開き直す(page, () => page.goto(`${NEXT_BASE}/?${URAYASU}`));
    must(同じ所(リンク, { lat: 35.6536, lon: 139.9021 }) && await 名乗り(page) === "link",
      `場所つきのリンクを開いたのに、覚えていた場所が出た（${リンク.lat.toFixed(5)},${リンク.lon.toFixed(5)}）`);
    return "3 通りとも同じ場所・リンクを開くとリンクの場所";
  },
});

CASES.push({
  name: "覚えた場所が壊れている・置けないときは、⚠ 覚えていないのと同じに動く",
  path: "/", origin: NEXT_BASE, viewport: SP,
  async check(page) {
    await waitAnswer(page);
    must(await page.evaluate((k) => sessionStorage.getItem(k), 覚え) === null, "何も選んでいないのに覚えている");
    for (const 字 of ["{", "null", "[]", '{"lat":35.7,"lon":999,"from":"map","ll":""}',
      '{"lat":35.7,"lon":139.7,"from":"toString","ll":""}', '{"lat":35.7,"lon":139.7,"from":"kept","ll":""}', '{"lat":null,"lon":null,"from":"map","ll":""}']) {
      await page.evaluate(([k, v]) => sessionStorage.setItem(k, v), [覚え, 字]);
      await 開き直す(page, () => page.reload());
      must(await 名乗り(page) === "default", `壊れた控え ${字} で、既定の場所が出ない: ${await 名乗り(page)}`);
    }
    await page.addInitScript(() => Object.defineProperty(window, "sessionStorage",
      { get() { throw new DOMException("使えない", "SecurityError"); } }));
    await 開き直す(page, () => page.reload());
    await 地図で選ぶ(page);
    must(await 名乗り(page) === "map", "置けないと、地図を動かせない");
    return "壊れた 7 通りは既定の場所・置けなくても地図は動く";
  },
});

{
  const 要求 = [];
  CASES.push({
    // 地図を動かしただけでは、動かした先の場所は配信元に届かない（`public/privacy.html` も、届くときに挙げていない）。
    //   ⚠ **覚えるようにしても、⚠ 変わらないこと。**
    name: "選んだ場所を覚えても、⚠ 配信元への要求に座標が載らず、⚠ 計測の入口も変わらない",
    path: "/", origin: NEXT_BASE, viewport: SP,
    setup: (page) => { 要求.length = 0; page.on("request", (r) => 要求.push(r)); },
    async check(page) {
      const 選んだ = await 地図で選ぶ(page);
      await 開き直す(page, () => page.reload());
      await 開き直す(page, async () => {
        await page.locator("#star").click(); await page.waitForURL(/\/saved/);
        await page.locator("#phoneBack").click(); await page.waitForURL((u) => u.pathname === "/");
      });
      must(await page.evaluate((k) => !!sessionStorage.getItem(k), 覚え), "覚えていない（⚠ この検査が何も見ていない）");
      await page.waitForTimeout(500);
      const 自分宛て = 要求.filter((r) => new URL(r.url()).origin === NEXT_BASE);
      must(自分宛て.length > 20, `自分宛ての要求が ${自分宛て.length} 本しか無い`);
      const 緯 = 選んだ.lat.toFixed(3), 経 = 選んだ.lon.toFixed(3);
      for (const r of 自分宛て) {
        const 全部 = decodeURIComponent(r.url()) + JSON.stringify(await r.allHeaders()) + (r.postData() ?? "");
        must(!全部.includes(緯) && !全部.includes(経) && !/[?&]ll=/.test(全部),
          `配信元への要求に座標が載っている: ${全部.slice(0, 300)}`);
      }
      const 入口 = 自分宛て.filter((r) => new URL(r.url()).pathname === "/api/events")
        .map((r) => JSON.parse(r.postData())).filter((b) => b.event_type === "map_opened").map((b) => b.entry_point);
      must(入口.join() === "default,map,map,map", `計測の入口が違う: ${入口.join()}`);
      return `自分宛て ${自分宛て.length} 本に座標なし・入口は ${入口.join(" → ")}`;
    },
  });
}

{
  const 入口 = [];
  // 出どころ・覚え・開き方の全部の組は test/unit/where.test.mjs が見る。画面は、字が切れやすい、いちばん狭い幅で通す
  CASES.push({
    // ⚠ **あとから開いたときに「いまいる場所」と言わない**（2026-12-30。Owner が字を決めた。`docs/adr/0125`）。
    //   ⚠ **選んだのは前なので、⚠ いまもそこに居るとは言えない。**
    // ⚠ **ブラウザが画面をそのまま返す「戻る」は、⚠ この検査のブラウザでは起きない**（⚠ 切ってある）。
    //   ⚠ **だから、⚠ その知らせ（`pageshow` の `persisted`）だけをこちらで送る。**
    name: `現在地で選んだ場所を、⚠ あとから開いたときは「いまいる場所」と言わない（幅 320）`,
    path: "/", origin: NEXT_BASE, viewport: { width: 320, height: 740 }, colorScheme: "dark",
    setup: async (page) => {
      入口.length = 0;
      page.on("request", (r) => { if (new URL(r.url()).pathname === "/api/events") {
        const b = JSON.parse(r.postData()); if (b.event_type === "map_opened") 入口.push(b.entry_point); } });
      await page.addInitScript(() => Object.defineProperty(navigator, "geolocation", { configurable: true,
        value: { getCurrentPosition: (ok, ng) => (window.取れない ? ng({ code: 1 })
          : ok({ coords: { latitude: 35.6536, longitude: 139.9021 } })) } }));
    },
    async check(page) {
      await waitAnswer(page);
      const 表 = await page.evaluate(() => ({ W: KonjakuAnswer.WHERE, S: KonjakuAnswer.WHERE_STILL }));
      // ⚠ **その場面の判定が届いて、⚠ 計測が飛ぶまで待つ。**⚠ **字だけを待たない。**
      //   ⚠ **字は判定より先に替わる。**⚠ 待たずに次へ進むと、⚠ 判定の前に画面を離れて 1 本減る
      //     （⚠ 並行で流したときに、⚠ たまに落ちた）。
      //   ⚠ **時間では待たない。**⚠ 本数がそろうのを待ち、⚠ 並びをそのつど突き合わせる
      //     （⚠ 多く飛んでも落ちる）。
      const 飛ぶはず = [];
      const 入口が合う = (何) => must(入口.join() === 飛ぶはず.join(),
        `${何}: 計測の入口が違う: ${入口.join()}（${飛ぶはず.join()} のはず）`);
      const 飛んだ = async (何, 名) => {
        飛ぶはず.push(名);
        for (const 終 = Date.now() + 15000; 入口.length < 飛ぶはず.length && Date.now() < 終;)
          await page.waitForTimeout(50);
        入口が合う(何);
      };
      await 飛んだ("初めて開いた", "default");
      // ⚠ `名` は、⚠ その場面で飛ぶはずの計測の入口。⚠ 判定し直さない場面では渡さない
      const 確かめる = async (何, 鍵, 名 = null) => {
        await page.waitForFunction((字) => document.getElementById("kickText").textContent === 字
          && !document.getElementById("share").hidden, 表.W[鍵], { timeout: 15000 }).catch(() => {});
        await ひらく(page);
        const r = await page.evaluate(() => ({
          字: document.getElementById("kickText").textContent,
          切れ: [...document.querySelectorAll(".kick span:not([aria-hidden])")].filter((e) => e.checkVisibility()
            && e.scrollWidth > e.clientWidth && getComputedStyle(e).display !== "inline").map((e) => e.textContent.trim()),
          的: ["share", "save"].map((i) => { const b = document.getElementById(i).getBoundingClientRect();
            return b.width >= 44 && b.height >= 44 && b.left >= 0 && b.right <= innerWidth; }),
          あふれ: document.documentElement.scrollWidth - innerWidth,
        }));
        must(r.字 === 表.W[鍵], `${何}: 「${表.W[鍵]}」のはずが「${r.字}」`);
        must(r.切れ.length === 0, `${何}: 字が切れている: ${r.切れ.join("・")}`);
        must(r.的.every(Boolean) && r.あふれ <= 0, `${何}: 共有・保存が潰れているか、はみ出している`);
        if (名) await 飛んだ(何, 名);
      };
      const 失敗の断り = async (鍵) => {
        await page.evaluate(() => { window.取れない = true; });
        await page.click("#here"); await page.waitForTimeout(200);
        const 断り = await page.locator("#kickNote").textContent();
        must(断り === `現在地を取得できませんでした。${表.S[鍵]}`, `断りが違う: 「${断り}」（「${表.S[鍵]}」のはず）`);
        must(await page.locator("#say").isVisible() && await page.locator("#say").textContent() === 断り, "狭い幅で、断りが見えていない");
        await page.evaluate(() => { window.取れない = false; });
      };
      const 地図へ = () => page.waitForURL((u) => u.pathname === "/");
      const 一覧へ = async () => {
        await page.goto(`${NEXT_BASE}/saved`); await page.waitForTimeout(300);
      };

      await page.click("#here");
      await 確かめる("その場で取った", "here", "here"); await 失敗の断り("here");
      // ⚠ 画面がそのまま返ってきた「戻る」。⚠ 出ている断りも一緒に替わること
      //   ⚠ **2 回送る。**⚠ 2 回目に、⚠ 字の鍵のほうを覚えてしまうと、⚠ 次に読み直したとき既定へ戻る
      await page.evaluate(() => { for (let i = 0; i < 2; i++)
        dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })); });
      await 確かめる("そのまま返ってきた", "kept");
      must((await page.locator("#kickNote").textContent()).endsWith(表.S.kept), "そのまま返ってきたのに、断りの字が前のまま");

      await page.reload(); await 確かめる("読み直した", "kept", "here"); await 失敗の断り("kept");
      await 一覧へ(); await page.goBack(); await 地図へ(); await 確かめる("「戻る」", "kept", "here");
      await 一覧へ(); await page.locator(".phoneBack:visible, .brand__map:visible").click(); await 地図へ(); await 確かめる("一覧から進んだ", "kept", "here");
      await page.evaluate(() => document.getElementById("deepLink").click());
      await page.waitForURL(/\/deep/); await page.waitForTimeout(800);
      await page.locator(".phoneBack:visible, .brand__map:visible").click(); await 地図へ(); await 確かめる("読み物から戻った", "kept", "here");

      await page.click("#here"); await 確かめる("取り直した", "here", "here"); await 失敗の断り("here");
      await page.reload(); await 確かめる("もう一度読み直した", "kept", "here");
      // 印の無い地面を選んで押す。説明が上がっていると、境目の輪があとから届いて、選んだ所に掛かりうる。下ろせば、輪は出ない
      await page.click("#tall"); await 待つ(page, () => document.getElementById("app").dataset.tall === "hint" && !document.querySelector(".edge-mark .near-dot")?.checkVisibility(), "輪の無い地図");
      const ground = await page.evaluate(() => { const marks = [...document.querySelectorAll(".me, .me-label, .near-dot, .near-mark")].filter((e) => e.checkVisibility()).map((e) => e.getBoundingClientRect());
        for (let y = 120; y < innerHeight; y += 20) for (let x = 40; x < innerWidth; x += 20)
          if (document.elementFromPoint(x, y)?.closest("#map") && marks.every((r) => x < r.left - 44 || x > r.right + 44 || y < r.top - 44 || y > r.bottom + 44)) return { x, y };
        return null; });
      must(ground, "地図に、印の無い地面が無い");
      await page.mouse.click(ground.x, ground.y); await 確かめる("地図で選んだ", "map", "map");
      await page.reload(); await 確かめる("地図で選んで読み直した", "map", "map");
      // ⚠ **字を替えても、⚠ 計測の入口は `here` のまま**
      //   ⚠ **そろったあとに、⚠ 余計な 1 本が来ないことを見る**（⚠ 届くのを待つ時間ではない）
      await page.waitForTimeout(1000);
      入口が合う("終わり");
      must(入口.join() === "default,here,here,here,here,here,here,here,map,map", `計測の入口が違う: ${入口.join()}`);
      return `「${表.W.here}」と「${表.W.kept}」が場面ごとに替わり、入口は here のまま`;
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
    const 見る = async (何, 出どころ, 点) => {
      await 待つ(page, () => !document.getElementById("share").hidden, "判定");
      await 答えが追いつく(page);
      const 置 = await page.evaluate(() => Object.fromEntries(Object.entries(sessionStorage)));
      const 場所 = JSON.parse(置[覚え] ?? "null");
      must(場所?.from === 出どころ && 同じ所(場所, 点), `${何}の場所を覚えていない: ${置[覚え]}`);
      const 鍵 = `${点.lat.toFixed(5)},${点.lon.toFixed(5)}`;
      must(Object.keys(置).some((k) => /^konjaku:land:/.test(k) && k.endsWith(鍵)),
        `${何}で調べた結果を置いていない: ${Object.keys(置).join(" ")}`);
      const ほか = Object.keys(置).filter((k) => k !== 覚え && !/^konjaku:land:/.test(k));
      must(ほか.length === 0, `決めた 2 種類のほかを置いている: ${ほか.join(" ")}`);
    };
    await 見る("リンク", "link", { lat: 35.9756, lon: 139.7523 });

    await page.evaluate(() => Object.defineProperty(navigator, "geolocation", { configurable: true,
      value: { getCurrentPosition: (ok) => ok({ coords: { latitude: 35.6536, longitude: 139.9021 } }) } }));
    await page.click("#here"); await page.waitForTimeout(500);
    await 見る("現在地", "here", { lat: 35.6536, lon: 139.9021 });

    await page.route("**/address-search/AddressSearch**", (route) => route.fulfill({
      status: 200, contentType: "application/json",
      body: JSON.stringify([{ geometry: { type: "Point", coordinates: [139.7016, 35.6580] },
        properties: { title: "東京都渋谷区渋谷", dataSource: "1", addressCode: "13113" } }]) }));
    await page.fill("#q", "渋谷"); await page.press("#q", "Enter");
    await page.click("#hits button"); await page.waitForTimeout(500);
    await 見る("検索", "search", { lat: 35.6580, lon: 139.7016 });

    await page.evaluate(() => document.getElementById("deepLink").click());
    await page.waitForURL(/\/deep/); await 画面がそろう(page, "/deep");
    const 深 = await page.evaluate(() => Object.keys(sessionStorage));
    must(深.every((k) => k === "konjaku-place-v1" || /^konjaku:land:/.test(k)),
      `深掘りが、決めた 2 種類のほかを置いている: ${深.join(" ")}`);
    return `リンク・現在地・検索とも覚えた／深掘りのあと ${深.length} 件とも 2 種類のどちらか`;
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
      答え: document.getElementById("gloss").textContent.trim(),
      年代: document.querySelectorAll(".era").length,
      保存が出る: !document.getElementById("save").hidden,
    }));
    must(r.答え.length > 2, `計測が落ちたら、答えも出なくなった: ${r.答え}`);
    must(r.年代 > 0, "計測が落ちたら、年代が出なくなった");
    must(r.保存が出る, "計測が落ちたら、保存が出なくなった");
    return `答え「${r.答え}」・年代 ${r.年代}・保存も出る`;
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
    const 本 = [];
    page.on("request", (r) => {
      if (/experimental_landformclassification/.test(r.url())) 本.push(r.url());
    });
    await waitAnswer(page); await waitEras(page);
    // ⚠ **塗りが落ち着くのを待つ**（⚠ 器ではなく、⚠ 本数が増えなくなること）
    let 前 = -1;
    for (let i = 0; i < 20 && 本.length !== 前; i++) { 前 = 本.length; await page.waitForTimeout(700); }
    const 重 = 本.length - new Set(本).size;
    must(本.length > 0, "地形分類のタイルを 1 本も引いていない（⚠ この検査が何も見ていない）");
    must(重 === 0,
      `同じタイルを 2 回引いている: ${重} 本 / 全 ${本.length} 本`
      + `（例 ${[...new Set(本.filter((u, i) => 本.indexOf(u) !== i))][0] ?? ""}）`);
    return `地形分類 ${本.length} 本・同じ URL 0 本`;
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
    const 候補 = await page.evaluate(() =>
      [...document.querySelectorAll("#hits button")].map((b) => b.textContent.trim()));
    const 打った = await page.inputValue("#q");
    const i = 候補.findIndex((t) => t !== 打った);
    must(i >= 0, `打った字と違う候補が無い: ${候補.join(" / ")}`);
    await page.click(`#hits button[data-i="${i}"]`);
    await page.waitForTimeout(1200);
    const r = await page.evaluate(() => ({
      窓: document.getElementById("q").value,
      候補が閉じた: document.getElementById("hits").hidden,
    }));
    must(r.窓 === 候補[i],
      `候補を押したのに、窓の字が変わっていない: 窓「${r.窓}」／ 押したのは「${候補[i]}」`);
    must(r.候補が閉じた, "候補の一覧が開いたまま");
    return `「${打った}」→ 候補 ${候補.length} 件 →「${候補[i]}」を押す → 窓も「${r.窓}」`;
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
    await waitAnswer(page); await ひらく(page);
    await page.waitForTimeout(500);
    const r = await page.evaluate(() => {
      const k = document.getElementById("kickText");
      const A = window.KonjakuAnswer;
      if (!A) return { 読めない: true };
      const 元 = k.textContent;
      const 行 = document.querySelector(".kick");
      // ⚠ **名乗りだけでなく、⚠ 押すものが潰れていないかも見る。**
      //   ⚠ **実際に踏んだ（2026-09-02）**: ⚠ **名乗りが 1px あふれたとき、
      //     ⚠ 「送る」まで一緒に「送…」になった。**⚠ **名乗りだけ見ていると気づけない。**
      const 測る = (字) => {
        k.textContent = 字;
        const 押す = [...行.querySelectorAll("button span:not([aria-hidden])")]
          .map((e) => ({ 字: e.textContent.trim(), 切れ: e.scrollWidth > e.clientWidth }));
        return { 字, 中身: k.scrollWidth, 器: k.clientWidth, 押す };
      };
      const 名 = Object.values(A.WHERE).map(測る);
      k.textContent = 元;
      const R = (s) => document.querySelector(s).getBoundingClientRect();
      const 板 = R("#card"), 出典 = R(".attrib__btn"), 欄 = R("#bar");
      const かぶる = (a, b) =>
        a.bottom > b.top && b.bottom > a.top && a.right > b.left && b.right > a.left;
      return {
        名,
        // ⚠ **帯は、⚠ 出典・板・検索欄の 3 つと重ならないこと。**
        //   ⚠ **実際に踏んだ（2026-09-02）**: ⚠ **上端から固定値で置いたら、
        //     ⚠ 320x640 で出典と 35px 重なった**（⚠ 板の高さは土地と幅で変わる）。
        //   ⚠ **板とだけ突き合わせていて、⚠ 出典を見ていなかった。**
        板と: かぶる(出典, 板), 検索欄と: かぶる(出典, 欄), 帯と: かぶる(出典, R(".tabs")),
        横あふれ: document.documentElement.scrollWidth > document.documentElement.clientWidth,
      };
    });
    must(!r.読めない, "KonjakuAnswer を読めていない（⚠ この検査が何も見ていない）");
    must(r.名.length === 7, `名乗りが 7 通りない（${r.名.length}）`);
    for (const n of r.名) {
      // ⚠ **許容を置かない。**⚠ **器は中身に合わせて縮むので、⚠ 余りは測れない。**
      //   ⚠ **見るのは「切れているか」そのもの。**
      //   ⚠ **前は +1px を許していて、⚠ 120/119 を通した**（⚠ 実際は切れていた）。
      must(n.中身 <= n.器,
        `名乗りが器に収まっていない: 「${n.字}」（${n.中身}px 要るが、器は ${n.器}px）`);
      for (const b of n.押す)
        must(!b.切れ, `名乗り「${n.字}」のとき、押すもの「${b.字}」が潰れている`);
    }
    // ⚠ **重ならない**（⚠ 固定値で避けない。⚠ 同じ積み上げに入れる。`CLAUDE.md` §9）
    must(!r.板と, "出典（国土地理院）が、答えの板と重なっている（⚠ 出典は隠さない）");
    must(!r.検索欄と && !r.帯と, "出典（国土地理院）が、検索欄か下の帯と重なっている");
    must(!r.横あふれ, "いちばん狭い幅で、画面が横にあふれている");
    return `名乗り ${r.名.map((n) => `${n.中身}/${n.器}`).join(" ")}`;
  },
});

// ⚠ **共有リンクで開いた人は、⚠ 別の名乗りになること。**
CASES.push({
  name: "共有リンクで開いたら、いる場所だとは名乗らない",
  path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport: SP,
  async check(page) {
    await waitAnswer(page);
    const r = await page.evaluate(() => ({
      字: document.getElementById("kickText").textContent.trim(),
      表: window.KonjakuAnswer?.WHERE ?? null,
    }));
    must(r.表, "KonjakuAnswer.WHERE を読めていない（⚠ この検査が何も見ていない）");
    must(r.字 === r.表.link, `共有リンクの名乗りが違う: 「${r.字}」`);
    must(r.字 !== r.表.here, "共有リンクで開いたのに、いる場所だと名乗っている");
    must(r.字 !== r.表.default, "共有リンクで開いたのに、既定の場所だと名乗っている");
    return `「${r.字}」`;
  },
});

// ⚠ **/about の冒頭に置いた、⚠ 今昔の実画面 2 枚**（2026-09-02。Owner 判断。`docs/adr/0084`）。
//
// ⚠ **静的検査は、⚠ 字と、⚠ ファイルが在ることしか見ない。**
//   ⚠ **本当に絵が出たか（`naturalWidth`）と、⚠ 外へ出ていないかは、⚠ ここでしか出ない。**
// ⚠ **読み物から、⚠ 読者の接続元を配信元へ出さないと決めた。**⚠ **だから 0 本を主張する。**
for (const [名, viewport] of [["PC", PCな幅], ["スマホ", SP], ["いちばん狭い幅", { width: 320, height: 640 }]]) {
  CASES.push({
    name: `${名}の /about は、実画面 2 枚を出し、外へ 1 本も出さない`,
    path: "/about", origin: NEXT_BASE, viewport,
    async check(page, reqs) {
      await 待つ(page,
        () => [...document.querySelectorAll(".entry__img")].every((i) => i.complete),
        "冒頭の 2 枚");
      const r = await page.evaluate(() => {
        const 絵 = [...document.querySelectorAll(".entry__img")];
        const 断り = document.querySelector(".about__figSrc");
        const 節 = [...document.querySelectorAll(".about__h2")]
          .find((e) => e.textContent.includes("言えないこと"));
        return {
          枚: 絵.length,
          // ⚠ **`complete` だけでは足りない**（⚠ 404 でも true になる）。⚠ **中身の幅を見る。**
          読めた: 絵.map((i) => i.naturalWidth),
          寸法: 絵.map((i) => {
            const q = i.getBoundingClientRect();
            return { w: Math.round(q.width), h: Math.round(q.height) };
          }),
          // ⚠ **2 枚は横に並ぶ**（⚠ 縦に積むと「昔 → いま」に読めない）
          横並び: 絵.length === 2
            && Math.abs(絵[0].getBoundingClientRect().top - 絵[1].getBoundingClientRect().top) < 2,
          断りが見える: !!断り && 断り.checkVisibility(),
          断り: (() => { const q = 断り.getBoundingClientRect(), 道 = document.querySelector(".entry__cta").getBoundingClientRect();
            return { 先: q.top < 道.top, 字: parseFloat(getComputedStyle(断り).fontSize), 本文: parseFloat(getComputedStyle(document.querySelector(".entry > .about__p")).fontSize) }; })(),
          画面: innerHeight,
          道の上: (() => { const a = document.querySelector(".entry__cta");
            return a ? Math.round(a.getBoundingClientRect().top + scrollY) : null; })(),
          言えないことがある: !!節,
          高さ: document.documentElement.scrollHeight,
          横あふれ: document.documentElement.scrollWidth > document.documentElement.clientWidth,
        };
      });
      must(r.枚 === 2, `冒頭の絵が 2 枚ではない（${r.枚} 枚）`);
      for (const [i, w] of r.読めた.entries())
        must(w > 0, `冒頭の ${i + 1} 枚目が読めていない（naturalWidth=${w}）`);
      // ⚠ **2026-09-02 に、⚠ 幅で並べ方を変えた**（`docs/adr/0087`）。
      //   ⚠ **狭い幅は縦**（⚠ 「昔 → ↓ おなじ場所 → いま」を上から下へ読ませる）。
      //   ⚠ **広い幅は横**（⚠ 縦に積むと 1 枚 382px になり、⚠ 道が最初の画面から出た）。
      const 広い = viewport.width >= 700;
      must(r.横並び === 広い,
        広い ? "広い幅なのに、⚠ 冒頭の 2 枚が縦に積まれている"
             : "狭い幅なのに、⚠ 冒頭の 2 枚が横に並んでいる");
      // ⚠ **地図へ行く道が、⚠ 最初の画面に入っていること**（⚠ これが入口の目的）
      must(r.道の上 !== null, "/about の入口に、⚠ 地図へ行く道が無い");
      must(r.道の上 < r.画面,
        `地図へ行く道が最初の画面から出ている（上端 y${r.道の上} ／ 画面 ${r.画面}px）`);
      must(r.断りが見える, "出典と加工の断りが見えていない");
      must(r.断り.先 === 広い && r.断り.字 < r.断り.本文, `断りの場所か字の大きさが違う（広い幅は絵のすぐ下、狭い幅は道の下。字は本文より小さい）: ${JSON.stringify(r.断り)}`);
      must(r.言えないことがある, "「言えないこと」の節が消えている");
      must(!r.横あふれ, "/about が横にあふれている");
      // ⚠ **読み物のまま。**⚠ **外へ 1 本も出さない**（⚠ これが作り置きにした理由）。
      const 外 = reqs.filter((u) => !u.startsWith(NEXT_BASE));
      must(外.length === 0,
        `/about が外へ ${外.length} 本出している: ${外.slice(0, 2).join(" ／ ")}`);
      return `${r.寸法.map((q) => `${q.w}x${q.h}`).join(" ")} ／ 道 y${r.道の上}（画面 ${r.画面}）`
           + ` ／ 高さ ${r.高さ}px ／ 外 0 本`;
    },
  });
}

// 明るさは、メニューの中の選択欄で選ぶ（2026-12-30。Owner 判断）。いまの値が、押す前から見えている。
//   端末の設定は「暗い」に固定して回す。勝てないなら、選ばせる意味が無い。
for (const [名, viewport] of [["PC", PCな幅], ["スマホ", SP], ["いちばん狭い幅", { width: 320, height: 640 }]]) CASES.push({
  name: `${名}で、明るさを 3 つから選べて、別の画面でも、次に開いても残る`,
  path: "/about", origin: NEXT_BASE, viewport, colorScheme: "dark",
  async check(page) {
    const 見る = () => page.evaluate(() => ({
      値: document.getElementById("themeSelect").value, 固定: document.documentElement.getAttribute("data-theme"),
      地: getComputedStyle(document.querySelector(".brand")).backgroundColor }));
    await page.locator(".menu__btn").click();
    const 欄 = page.getByRole("combobox", { name: "明るさ" });
    must((await 欄.locator("option").allTextContents()).join(" ") === "端末に合わせる 明るい 暗い", "選べるものが違う");
    const b = await 欄.boundingBox();
    must(b.height >= 44 && b.x >= 0 && b.x + b.width <= viewport.width, `欄が小さいか、はみ出している: ${JSON.stringify(b)}`);
    const はじめ = await 見る(), 色 = {};
    must(はじめ.値 === "auto" && はじめ.固定 === null, `はじめが「端末に合わせる」でない: ${JSON.stringify(はじめ)}`);
    for (const v of ["light", "dark", "auto", "light"]) {
      await 欄.selectOption(v); const r = await 見る(); 色[v] = r.地;
      must(r.固定 === (v === "auto" ? null : v), `「${v}」を選んだのに ${r.固定}`);
    }
    must(色.light !== 色.dark && 色.auto === 色.dark, `端末は暗いのに、色が合わない: ${JSON.stringify(色)}`);
    for (const 先 of ["/terms", "/about"]) {
      await page.goto(`${NEXT_BASE}${先}`); const r = await 見る();
      must(r.値 === "light" && r.固定 === "light" && r.地 === 色.light, `${先} で、選んだ明るさが残っていない: ${JSON.stringify(r)}`);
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
  const 面を返す = (page, lon0, 西, 東) => page.route(
    (u) => u.hostname === "maps.gsi.go.jp" && /landformclassification1/.test(u.pathname),
    (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({
      type: "FeatureCollection",
      features: [西, 東].filter(Boolean).map((code, i) => ({
        type: "Feature", properties: { code },
        geometry: { type: "Polygon", coordinates: [i === 0
          ? [[lon0 - .02, -90], [lon0, -90], [lon0, 90], [lon0 - .02, 90], [lon0 - .02, -90]]
          : [[lon0, -90], [lon0 + .02, -90], [lon0 + .02, 90], [lon0, 90], [lon0, -90]]] },
      })),
    }) }));

  // ⚠ **`landform.json` の実物から借りる**（⚠ 区分名をここに書き写さない）。
  const 表 = JSON.parse(readFileSync(join(ROOT, "public/data/landform.json"), "utf8"));
  // ⚠ **無い名前を渡したら、⚠ その場で落とす。**⚠ **黙って undefined を面へ入れない**
  //   （⚠ 実際に踏んだ: ⚠ 「氾濫平野」は無く、⚠ 実物は「氾濫平野・海岸平野」だった。
  //    ⚠ code が undefined になり、⚠ 面が 1 つも立たず、⚠ 30 秒待って落ちた）。
  const コード = (名) => {
    const c = Object.entries(表.codes).find(([, v]) => v === 名)?.[0];
    if (!c) throw new Error(`landform.json に「${名}」という区分が無い（⚠ 名前を書き写さない）`);
    return c;
  };
  const 西の名 = "氾濫平野・海岸平野", 東の名 = "台地･段丘";

  // ⚠ **どの土地で成立したかを数える**（2026-09-30。hidetzu/konjaku#481）。
  //   ⚠ **静的検査は「受け側が何を弾くか」を見るだけ。**⚠ **画面が送っていなければ、⚠ 弾きようがない。**
  //   ⚠ **`page` が混ざっていないことも、⚠ ここで見る**（⚠ 混ざると画面を開いた数に数え込まれる）。
  {
    const 送った = [];
    CASES.push({
      name: "境目が出たとき、⚠ 判定が 1 本だけ飛ぶ",
      path: `/deep?${KASUKABE}`, origin: NEXT_BASE, viewport: SP,
      async setup(page) {
        送った.length = 0;
        await 計測を捕まえる(page, 送った);
        await 面を返す(page, 139.7523 + 0.001, コード(西の名), コード(東の名));
      },
      async check(page) {
        await 待つ(page, () => /との境目/.test(document.getElementById("nearItems").textContent), "土地の境目");
        await page.waitForTimeout(1200);
        const 該当 = 送った.filter((b) => b && b.event_type === "border_judged");
        must(該当.length === 1,
          `判定が ${該当.length} 本（⚠ 1 本のはず）: ${JSON.stringify(送った.map((b) => b?.event_type))}`);
        const b = 該当[0];
        must(b.metadata?.border === "ok", `判定が ok でない: ${JSON.stringify(b.metadata)}`);
        // ⚠ **画面を開いた数に混ざらないこと**（`docs/adr/0104` で踏んだ形）。
        must(!("page" in (b.metadata ?? {})), `page が混ざっている: ${JSON.stringify(b.metadata)}`);
        // ⚠ **場所そのものは、⚠ 1 つも出ていないこと。**
        const 全部 = JSON.stringify(b);
        for (const 印 of [/35\.\d{3}/, /139\.\d{3}/, /台地/, /氾濫/, /\b90\b/])
          must(!印.test(全部), `判定に ${印} が入っている: ${全部}`);
        return `border_judged・判定 ${b.metadata.border}・page なし・流入元 ${b.referrer}`;
      },
    });
  }

  for (const [名, viewport] of [["PC", PCな幅], ["スマホ", SP], ["いちばん狭い幅", { width: 320, height: 640 }]]) {
    CASES.push({
      name: `${名}の「土地の境目」は、⚠ 1 地点だけを出す`,
      path: `/deep?${KASUKABE}`, origin: NEXT_BASE, viewport,
      async setup(page) {
        // ⚠ **調べる点より 0.001 度（約 90m）東に境目を置く**
        await 面を返す(page, 139.7523 + 0.001, コード(西の名), コード(東の名));
      },
      async check(page) {
        await 待つ(page, () => /との境目/.test(document.getElementById("nearItems").textContent), "土地の境目");
        const r = await page.evaluate(() => {
          const 行 = [...document.querySelectorAll("#nearItems .near__item")].filter((e) => /との境目/.test(e.textContent));
          return { 数: 行.length, 名: 行[0].querySelector(".near__name").textContent, 距離: 行[0].querySelector(".near__line").textContent,
            断り: document.getElementById("borderNote").textContent, 出典: document.getElementById("nearFrom").textContent,
            // 出典の札は、地理院タイルの利用の条件なので、ちょうど 1 つ在る。押せるものは、それだけ
            creditLinks: document.querySelectorAll('#nearMap > a.frame__cite[href="https://maps.gsi.go.jp/development/ichiran.html"]').length,
            otherControls: [...document.querySelectorAll("#near a, #near button, #near input")]
              .filter((e) => !e.matches('#nearMap > a.frame__cite[href="https://maps.gsi.go.jp/development/ichiran.html"]')).length,
            地図の番号: [...document.querySelectorAll("#nearMap .near__no")].map((e) => e.textContent).join(),
            一覧の番号: [...document.querySelectorAll("#nearItems .near__no")].map((e) => e.textContent).join(),
            横あふれ: document.documentElement.scrollWidth > document.documentElement.clientWidth };
        });
        // ⚠ **字は製品から借りる**（⚠ ここに書き写さない）
        const W = await page.evaluate((東) => ({ 断り: KonjakuAnswer.BORDER.断り, 名: KonjakuAnswer.BORDER.名(東) }), 東の名);
        // ⚠ **ガードレール**（2026-09-05。Owner 判断）: 1 地点だけ・押せない
        must(r.数 === 1, `境目が ${r.数} 個ある（⚠ 1 地点だけ）`);
        must(r.creditLinks === 1, `出典のリンクが ${r.creditLinks} 個ある（1 個のはず）`);
        must(r.otherControls === 0, `出典のほかに、押せるものが ${r.otherControls} 個ある（ここは行き先ではない）`);
        must(r.名 === W.名, `どことの境目かが違う: 「${r.名}」`);
        // ⚠ **距離と方角は出す。**⚠ **所要時間は出さない**（⚠ 実測していない）
        must(/^東へ \d+m$/.test(r.距離), `距離と方角の形が違う: 「${r.距離}」`);
        must(r.断り === W.断り, `断りが違う: 「${r.断り}」`);
        must(/国土地理院「地形分類/.test(r.出典), `出典を名乗っていない: 「${r.出典}」`);
        must(r.地図の番号 && r.地図の番号 === r.一覧の番号, `地図と一覧の番号が違う: ${r.地図の番号} ／ ${r.一覧の番号}`);
        must(!r.横あふれ, "画面が横にあふれている");
        return `${r.名}・${r.距離}・番号 ${r.地図の番号}`;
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
    const 表2 = JSON.parse(readFileSync(join(ROOT, "public/data/landform.json"), "utf8"));
    const 一色 = (名) => Object.entries(表2.codes).find(([, v]) => v === 名)?.[0];

    // ⚠ **出せなかったときも数える**（2026-09-30。hidetzu/konjaku#481）。
    //   ⚠ **ここが分母。**⚠ **出せたときだけ数えると、⚠ 「何回中の何回か」が言えない。**
    //   ⚠ **節は出ないが、⚠ 判定は飛ぶ。**⚠ **画面に出ないものを数えている、という形。**
    {
      const 送った2 = [];
      CASES.push({
        name: "境目が出せなかったときも、⚠ 判定は飛ぶ（⚠ これが分母）",
        path: `/deep?${KASUKABE}`, origin: NEXT_BASE, viewport: SP,
        async setup(page) {
          送った2.length = 0;
          await 計測を捕まえる(page, 送った2);
          const c = 一色("氾濫平野・海岸平野");
          await page.route("**/experimental_landformclassification1/**", (route) => route.fulfill({
            status: 200, contentType: "application/json",
            body: JSON.stringify({ type: "FeatureCollection", features: [{
              type: "Feature", properties: { code: c },
              geometry: { type: "Polygon", coordinates: [[[139.6, 35.9], [139.9, 35.9], [139.9, 36.1], [139.6, 36.1], [139.6, 35.9]]] } }] }),
          }));
        },
        async check(page) {
          await まわりがそろう(page);
          await 数まで(page, () => 送った2.filter((b) => b?.event_type === "border_judged").length, 1);
          await page.waitForTimeout(300);   // 2 本めが飛ばないこと
          const s = await page.evaluate(() => !/境目/.test(document.getElementById("nearSec").innerText));
          must(s, "境目の話が出ている（⚠ 出せないはずの形で突いている）");
          const 該当 = 送った2.filter((b) => b && b.event_type === "border_judged");
          must(該当.length === 1,
            `判定が ${該当.length} 本（⚠ 出せなくても 1 本のはず）: ${JSON.stringify(送った2.map((b) => b?.event_type))}`);
          const v = 該当[0].metadata?.border;
          must(BORDERS.has(v), `列挙に無い判定: ${JSON.stringify(該当[0].metadata)}`);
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
          送った2.length = 0;
          await 計測を捕まえる(page, 送った2);
          const c = 一色("氾濫平野・海岸平野"), 足元 = new Set();
          await page.route("**/experimental_landformclassification1/**", (route) => {
            // はじめに頼まれるのが足元のタイル（点の判定）。ほかは 500 を返す。
            const u = route.request().url();
            if (!足元.size) 足元.add(u);
            return 足元.has(u) ? route.fulfill({ status: 200, contentType: "application/json",
              body: JSON.stringify({ type: "FeatureCollection", features: [{
                type: "Feature", properties: { code: c },
                geometry: { type: "Polygon", coordinates: [[[139.6, 35.9], [139.9, 35.9], [139.9, 36.1], [139.6, 36.1], [139.6, 35.9]]] } }] }) })
              : route.fulfill({ status: 500, body: "" });
          });
        },
        async check(page) {
          for (let i = 0; i < 50 && !送った2.some((b) => b?.event_type === "border_judged"); i++) await page.waitForTimeout(200);
          const r = await page.evaluate(() => ({ 近く: document.getElementById("nearItems").textContent, 言う: document.getElementById("borderNote").textContent, 字: KonjakuAnswer.BORDER.読めない,
            区分: (document.getElementById("term")?.textContent ?? "").trim() }));
          must(r.区分.includes("氾濫平野・海岸平野"), `足元の区分が読めていない: 「${r.区分}」`);
          must(!/との境目/.test(r.近く) && r.言う === r.字, `読めなかったと言っていない: 「${r.言う}」`);
          const v = 送った2.filter((b) => b?.event_type === "border_judged").map((b) => b.metadata?.border);
          must(v.join() === "読めなかった", `数えた判定: ${v.join() || "なし"}`);
          return `足元は読めた（${r.区分}）／ 判定は ${v[0]}`;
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
            features: [{ type: "Feature", properties: { code: 一色("氾濫平野・海岸平野") },
              geometry: { type: "Polygon",
                coordinates: [[[-180, -90], [180, -90], [180, 90], [-180, 90], [-180, -90]]] } }],
          }) }));
      },
      async check(page) {
        // ⚠ **判定が出ていること。**⚠ **ここが出ないなら、⚠ この検査は境目を見ていない。**
        await 待つ(page, () => { const t = (document.getElementById("gloss")?.textContent ?? "").trim(); return t.length > 2 && !t.endsWith("調べています"); }, "判定");
        await まわりがそろう(page);
        const r = await page.evaluate(() => ({
          判定: (document.getElementById("gloss")?.textContent ?? "").trim(),
          区分: (document.getElementById("term")?.textContent ?? "").trim(),
          出ている: /境目/.test(document.getElementById("nearSec").innerText),
          全部の字: document.body.innerText,
        }));
        must(r.区分.includes("氾濫平野・海岸平野"),
          `足元の区分が読めていない（⚠ この検査が境目を見ていない）: 「${r.区分}」`);
        must(!r.出ている, "別の区分が無いのに、⚠ 節が出ている");
        // ⚠ **「無い」と言わない**（掟の一行目）。⚠ **見えている範囲の外は読んでいない。**
        for (const 悪 of ["境目はありません", "変わる場所はありません", "見つかりませんでした",
                          "変わりません"])
          must(!r.全部の字.includes(悪), `「${悪}」と書いている（⚠ 読んでいないだけ）`);
        return `判定は出る（${r.区分}）／ 節は出ない（⚠ 出せない理由も書かない）`;
      },
    });

    // 足元の 1 枚は読めて、まわりの 8 枚が無い・読めないとき。足元まで止めると、読み物は境目を調べる前に終わる。
    for (const [名, status] of [["この資料の対象範囲の外", 404], ["読み込めなかった", 500]]) {
      CASES.push({
        name: `土地の境目が${名}とき、⚠ 境目を出さない`,
        path: `/deep?${KASUKABE}`, origin: NEXT_BASE, viewport: SP,
        async setup(page) {
          const [lat, lon] = KASUKABE.replace("ll=", "").split(",").map(Number);
          const 足元 = `/16/${tileNumber(lon, lat, 16).join("/")}.geojson`;
          page.まわり = new Set();
          await page.route((u) => u.hostname === "maps.gsi.go.jp" && /landformclassification1/.test(u.pathname), (r) => {
            const 道 = new URL(r.request().url()).pathname;
            if (!道.endsWith(足元)) { page.まわり.add(道); return r.fulfill({ status, contentType: "application/json", body: "" }); }
            return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ type: "FeatureCollection",
              features: [{ type: "Feature", properties: { code: 一色("氾濫平野・海岸平野") }, geometry: { type: "Polygon",
                coordinates: [[[-180, -90], [180, -90], [180, 90], [-180, 90], [-180, -90]]] } }] }) });
          });
        },
        async check(page) {
          await まわりがそろう(page);
          const r = await page.evaluate(() => { const 断り = document.getElementById("borderNote"); return {
            区分: document.getElementById("term").textContent.trim(), 節: document.getElementById("nearSec").checkVisibility(),
            断り: 断り.checkVisibility() ? 断り.textContent.trim() : "", 読めない: KonjakuAnswer.BORDER.読めない,
            並び: document.getElementById("nearItems").innerText, 全部の字: document.body.innerText }; });
          must(r.区分.includes("氾濫平野・海岸平野") && r.節 && page.まわり.size === 8,
            `足元が読めて、まわりの 8 枚が読めない形になっていない（この検査が何も見ていない）: ${page.まわり.size} 枚・${r.区分}`);
          must(!/境目/.test(r.並び), `出せないのに、境目を並べている: ${r.並び}`);
          // 読めなかったときは、そう言う。資料の外なら、黙る
          must(r.断り === (status === 500 ? r.読めない : ""), `境目の言い方が違う: 「${r.断り}」`);
          for (const 悪 of ["境目はありません", "変わる場所はありません", "見つかりませんでした"])
            must(!r.全部の字.includes(悪), `「${悪}」と書いている`);
          return r.断り || "境目のことは言わない";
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
for (const [名, viewport] of [["PC", PCな幅], ["スマホ", SP], ["いちばん狭い幅", { width: 320, height: 640 }]]) {
  CASES.push({
    name: `${名}の地盤と揺れは、⚠ 0% と書かず、⚠ 断りを添える`,
    path: `/deep?${TOYOSU}`, origin: NEXT_BASE, viewport,
    async setup(page) {
      // ⚠ **軽井沢の実測値**（2026-09-02）。⚠ **震度6強以上 0.000261 が要点。**
      //   ⚠ **丸めると 0.0% になる。**⚠ **「起きない」と読まれる値。**
      const 面 = (props) => ({
        type: "FeatureCollection",
        features: [{ type: "Feature", properties: props,
          geometry: { type: "Polygon", coordinates: [[[0, 0], [0, 1], [1, 1], [1, 0], [0, 0]]] } }],
      });
      await page.route("**/sstrct/**", (r) => r.fulfill({ status: 200,
        contentType: "application/json",
        body: JSON.stringify(面({ JNAME: "砂礫質台地", ARV: "0.75", AVS: "562.3",
                                  meshcode: "5438450131N" })) }));
      await page.route("**/pshm/**", (r) => r.fulfill({ status: 200,
        contentType: "application/json",
        body: JSON.stringify(面({ T30_I45_PS: "0.582", T30_I50_PS: "0.153",
                                  T30_I55_PS: "0.012", T30_I60_PS: "0.000261",
                                  meshcode: "5438451022" })) }));
    },
    async check(page) {
      await 待つ(page, () => {
        const s = document.getElementById("groundSec");
        return s && !s.hidden && s.querySelectorAll(".ground__list li").length > 0;
      }, "地盤と揺れ");
      const r = await page.evaluate(() => {
        const s = document.getElementById("groundSec");
        const mon = document.getElementById("nearSec");
        return {
          見出し: document.getElementById("groundH").textContent.trim(),
          範囲: document.getElementById("groundScope").textContent.trim(),
          項: [...s.querySelectorAll(".why__k")].map((e) => e.textContent.trim()),
          値: [...s.querySelectorAll(".why__v")].map((e) => e.textContent.trim()),
          段: [...s.querySelectorAll(".ground__list li")].map((e) => ({
            k: e.querySelector(".ground__k").textContent.trim(),
            v: e.querySelector(".ground__v").textContent.trim(),
            h: Math.round(e.getBoundingClientRect().height),
          })),
          出典: document.getElementById("groundFrom").textContent.trim(),
          断り: document.getElementById("groundNote").textContent.trim(),
          断りが見える: document.getElementById("groundNote").checkVisibility(),
          // ⚠ **座標で比べない。**⚠ **隠れている節は top が 0 になり、⚠ 逆に見える**
          //   （⚠ 2026-09-02 に実際に踏んだ）。⚠ **DOM の並びで見る。**
          線より上: mon
            ? !!(s.compareDocumentPosition(mon) & Node.DOCUMENT_POSITION_FOLLOWING) : null,
          横あふれ: document.documentElement.scrollWidth > document.documentElement.clientWidth,
          全部の字: s.textContent.replace(/\s+/g, ""),
        };
      });
      must(r.見出し === "地盤と揺れ", `見出しが違う: ${r.見出し}`);
      // ⚠ **4 段とも出す**（⚠ 1 つだけ出すと切り取り）
      must(r.段.length === 4, `揺れの段が 4 つではない（${r.段.length}）`);
      must(r.段.map((x) => x.k).join(" ") === "震度5弱以上 震度5強以上 震度6弱以上 震度6強以上",
        `段の字が違う: ${r.段.map((x) => x.k).join(" ")}`);
      // ⚠ **0.000261 を「0%」と書かない**（⚠ これがこの検査の要点）
      const 六強 = r.段[3];
      must(六強.v === "ごくわずか", `0.000261 が「ごくわずか」になっていない: ${六強.v}`);
      // ⚠ **単独の 0% だけを見る。**⚠ **「20%」「70%」の中の「0%」を拾わない**
      //   （⚠ 2026-09-02 に、⚠ 本番の豊洲 20% で自分の判定が誤爆した。
      //    ⚠ 実描画は軽井沢の値に固定していたので、⚠ ここでは出ていなかった）。
      must(!/(^|[^\d.])0(\.0+)?%/.test(r.全部の字),
        `⚠ 画面に 0% と書いている: ${(/(^|[^\d.])0(\.0+)?%/.exec(r.全部の字) ?? [])[0]}`);
      // ⚠ **「無い」とも書かない**
      for (const 悪 of ["起きません", "ありません", "揺れません"])
        must(!六強.v.includes(悪), `震度6強に「${悪}」と書いている`);
      // ⚠ **「安全」「危険」を 1 度も使わない**
      for (const 悪 of ["安全", "危険"])
        must(!r.全部の字.includes(悪), `画面に「${悪}」がある`);
      // ⚠ **断りが見えていること**（⚠ 低い値を「安全」と読ませないため）
      must(r.断りが見える, "低い値についての断りが見えていない");
      must(/揺れない/.test(r.断り) && /意味ではありません/.test(r.断り),
        `断りが決めた字ではない: ${r.断り}`);
      // ⚠ **範囲を字の中に持つ**（⚠ 240m で区分名が変わる）
      must(/250m/.test(r.範囲), `範囲の字に 250m が無い: ${r.範囲}`);
      // ⚠ **出典と版**
      must(/J-SHIS/.test(r.出典) && /2024/.test(r.出典), `出典に版が無い: ${r.出典}`);
      // ⚠ **この地点そのものの話。**⚠ **まわりの記録より上。**
      must(r.線より上 !== false, "地盤と揺れが、⚠ まわりの記録より下にある");
      // ⚠ **押すものではないが、⚠ 行が潰れていないこと**
      for (const x of r.段) must(x.h >= 24, `「${x.k}」の行が低い（${x.h}px）`);
      must(!r.横あふれ, "地盤と揺れを置いたら、画面が横にあふれた");
      return `${r.値.join(" | ")} ／ ${r.段.map((x) => `${x.k}${x.v}`).join(" ")}`;
    },
  });
}

// ⚠ **取れなかったときと、⚠ 無いとき。**⚠ **「無い」と言わない**（`docs/adr/0056` と同じ 3 状態）。
for (const [名, 状態, 期待] of [
  ["読めなかった", 500, "うまく読み込めませんでした"],
  ["この資料の外", 404, "含んでいません"],
]) {
  CASES.push({
    name: `地盤と揺れが${名}とき、⚠ 「無い」と言わない`,
    path: `/deep?${TOYOSU}`, origin: NEXT_BASE, viewport: SP,
    async setup(page) {
      page.揺れの返事 = 0;
      page.on("response", (r) => { if (/j-shis/.test(r.url())) page.揺れの返事++; });
      // ⚠ **`**/j-shis…/**` は当たらない**（⚠ ホストは `www.j-shis…` で、⚠ 手前は `.` であって `/` ではない）。
      //   ⚠ **2026-09-02 に実際に踏んだ。**⚠ **述語で書く**（`CLAUDE.md` §9 と同じ轍）。
      await page.route((u) => /j-shis\.bosai\.go\.jp/.test(u.href), (r) =>
        r.fulfill(状態 === 404
          // 資料の外で、相手が本当に返す形（2026-12-30 に見た）
          ? { status: 404, contentType: "application/json", body: JSON.stringify({ status: "Error", type: "FeatureCollection",
            features: [{ geometry: { coordinates: [[]] } }], error: { code: "NOT_FOUND", message: "No data is found for the query" } }) }
          : { status: 状態, contentType: "text/plain", body: "x" }));
    },
    async check(page) {
      // 2 つの口（地盤、揺れ）の返事が届けば、節を出すか出さないかが決まる
      await 数まで(page, () => page.揺れの返事, 2);
      must(page.揺れの返事 >= 2, "地盤と揺れを聞いていない（この検査が何も見ていない）");
      if (状態 === 404) await page.waitForTimeout(500);
      else await 出たら(page, () => document.querySelectorAll("#groundSec:not([hidden]) .why__v").length >= 2);
      const r = await page.evaluate(() => {
        const s = document.getElementById("groundSec");
        if (!s || s.hidden) return { 出ない: true };
        return { 値: [...s.querySelectorAll(".why__v")].map((e) => ({
                   字: e.textContent.trim(), 弱い: e.classList.contains("why__none") })),
                 段: s.querySelectorAll(".ground__list li").length,
                 全部の字: s.textContent.replace(/\s+/g, "") };
      });
      if (状態 === 404) {
        // ⚠ **どちらも無いなら、⚠ 節ごと出さない**（⚠ 海の上がこれ）。
        must(r.出ない, "この資料の外なのに、⚠ 節を出している");
        return "節を出さない（⚠ この資料の対象範囲の外）";
      }
      must(!r.出ない, "読めなかったのに、⚠ 節ごと消えている（⚠ 黙ると「無い」と見分けられない）");
      must(r.段 === 0, `読めなかったのに、⚠ 段が ${r.段} 個出ている`);
      must(r.値.length >= 2 && r.値.every((v) => v.弱い),
        `読めなかった字が、⚠ 弱い見た目になっていない: ${r.値.map((v) => v.字).join(" ")}`);
      for (const v of r.値) must(v.字.includes(期待), `字が違う: ${v.字}`);
      // ⚠ **「無い」と言わない**
      for (const 悪 of ["ありません", "無い", "存在しません"])
        must(!r.全部の字.includes(悪) || r.全部の字.includes("意味ではありません"),
          `読めなかったのに「${悪}」と書いている`);
      return r.値.map((v) => v.字).join(" ／ ");
    },
  });
}

// ⚠ **散歩中は、⚠ 答えと保存だけあれば足りる**（2026-09-03。Owner 判断。`docs/adr/0091`）。
//
// ⚠ **実測（2026-09-03・375×667・春日部）**: ⚠ **板が画面の 57%、⚠ 見える地図は 130px。**
//   ⚠ **「どこの話か」を地図から読み取るには狭すぎた。**
// ⚠ **写真・根拠・凡例を畳んだ。**⚠ **答え・出典・2 行目・名乗り・保存は畳まない。**
// ⚠ **広い幅は畳まない**（⚠ 圧迫していない）。⚠ **覚えない**（⚠ 場所が変わったら閉じる）。
for (const [名, viewport, 畳む] of [
  ["スマホ", SP, true],
  ["いちばん狭い幅", { width: 320, height: 640 }, true],
  ["PC", PCな幅, false],
]) {
  CASES.push({
    name: `${名}で、答えと保存を残したまま板を畳む`,
    path: `/?${KASUKABE}`, origin: NEXT_BASE, viewport,
    async check(page) {
      await waitAnswer(page);
      // ⚠ **器ではなく、⚠ 結果を待つ**（`CLAUDE.md` §9）。
      //   ⚠ **1200ms の固定待ちにしていて、⚠ 手元で通り CI で落ちた**（2026-09-03）。
      //   ⚠ **PC は画面が広く、⚠ 読む枚数が多い。**⚠ **遅い側で間に合わなかった。**
      await waitEras(page);
      const 見る = () => page.evaluate(() => {
        const R = (s) => {
          const e = document.querySelector(s);
          if (!e || !e.checkVisibility()) return null;
          const q = e.getBoundingClientRect();
          return { 上: Math.round(q.top), 下: Math.round(q.bottom), 高: Math.round(q.height) };
        };
        const 板 = R("#card"), 欄 = R("#bar"), f = document.getElementById("fold");
        const 出す = (id) => !!document.getElementById(id)?.checkVisibility();
        return {
          板: 板?.高 ?? 0, 割合: Math.round((板?.高 ?? 0) / innerHeight * 100),
          // ⚠ **見える地図 ＝ 検索欄の下から板の上まで**（⚠ ここが 130px しかなかった）
          地図: (板?.上 ?? innerHeight) - (欄?.下 ?? 0),
          開いている: innerWidth < 700
            ? document.getElementById("app").dataset.tall === "more" : !!f?.checkVisibility(),
          押す口: !!document.getElementById("tall")?.checkVisibility(),
          年代: 出す("eras"), 凡例: 出す("legend"), なぜ: 出す("why"),
          // ⚠ **これは畳まない**（⚠ 散歩中に要るぶん）
          答え: (document.getElementById("gloss")?.textContent ?? "").trim(),
          出典: 出す("glossSrc"), 二行目: 出す("sub"),
          保存: 出す("save"), 名乗り: 出す("kickText"),
          横あふれ: document.documentElement.scrollWidth > document.documentElement.clientWidth,
        };
      });
      const r = await 見る();
      // ⚠ **どの幅でも、⚠ 答えと保存と名乗りと出典は初期表示にある**
      must(r.答え.length > 2, `答えが出ていない: 「${r.答え}」`);
      must(r.保存, "保存が初期表示から消えている");
      // 狭い幅の答えの段は、答えの字と、その限界と、保存だけ。出典の名・2 行目・名乗りは、説明を上げた先に在る（下で見る）
      must(畳む ? !r.出典 && !r.二行目 && !r.名乗り : r.出典 && r.二行目 && r.名乗り, `初めに出る物が違う: ${JSON.stringify(r)}`);
      must(!r.横あふれ, "板を畳んだら、画面が横にあふれた");

      if (!畳む) {
        // ⚠ **広い幅は畳まない。**⚠ **押す口も出さない**（⚠ 押しても何も起きない導線を置かない）
        must(r.開いている, "広い幅なのに、⚠ 板が畳まれている");
        must(!r.押す口, "広い幅なのに、⚠ 開く口が出ている");
        // 中身は、選んだ見かたのものだけ。「地図」は根拠、「成り立ち」は色の意味、「写真」は年代
        const 中身 = (x) => ["なぜ", "凡例", "年代"].filter((k) => x[k]).join("・");
        must(中身(r) === "なぜ", `「地図」の中身が違う: ${中身(r) || "無い"}`);
        await 成り立ちへ(page);
        await 待つ(page, () => document.querySelectorAll("#legend li").length > 0, "凡例");
        const 成 = 中身(await 見る()); must(成 === "凡例", `「成り立ち」の中身が違う: ${成 || "無い"}`);
        await 写真へ(page);
        const 写 = 中身(await 見る()); must(写 === "年代", `「写真」の中身が違う: ${写 || "無い"}`);
        return `畳まない（板 ${r.板}px・${r.割合}% ／ 地図 ${r.地図}px）`;
      }

      // ⚠ **狭い幅は畳む**
      must(!r.開いている, "狭い幅なのに、⚠ 板が開いている");
      must(r.押す口, "畳んだのに、⚠ 開く口が無い");
      // ⚠ **凡例は、⚠ 2026-09-06 に畳む側から外した**（Owner 判断。hidetzu/konjaku#494）。
      //   ⚠ **地図を色で塗るのに、⚠ 色の意味が初期画面に無かった。**
      //   ⚠ **利用者役 3 名（実在の利用者ではない）の 3/3 が、⚠ 緑を「森・公園・緑地」と読んだ。**
      //   ⚠ **だから、⚠ ここでは「出ていること」を求める**（⚠ 前は「出ていないこと」を求めていた）。
      must(!r.年代 && !r.なぜ,
        `畳んだのに中身が出ている（年代 ${r.年代} なぜ ${r.なぜ}）`);
      // 塗っていないあいだは、凡例を出さない。塗ったら必ず出す（下で「成り立ち」を押して見る）
      must(!r.凡例, "地図に色が無いのに、凡例が出ている");
      // ⚠ **畳んだ意味があること。**⚠ **板が画面の半分を超えない。**
      must(r.割合 <= 45, `畳んでも板が画面の ${r.割合}% を占めている`);
      const 閉 = r.板;

      // ⚠ **押すと開く**
      await page.click("#tall");
      await page.waitForTimeout(400);
      const 開 = await 見る();
      must(開.出典 && 開.二行目 && 開.名乗り && 開.保存, "説明を上げても、出典の名・2 行目・名乗り・保存のどれかが出ない");
      must(開.開いている, "押しても開かない（⚠ 押しても何も起きない導線になっている）");
      must(!開.年代 && !開.なぜ, "「地図」の説明に、年代か「なぜそう言える？」が出ている");   // 年代は「写真」、根拠は「くわしく」の中
      must(開.板 > 閉, `押しても板が伸びない（${閉} → ${開.板}）`);
      must(!開.横あふれ, "開いたら、画面が横にあふれた");

      // 場所を変えても、高さはそのまま（読み比べられる）。ただし、前の場所の中身は残さない
      const 点 = await page.evaluate(() => {
        const 欄 = document.getElementById("bar").getBoundingClientRect();
        const 帯 = { top: Math.min(...["card", "say"].map((i) => document.getElementById(i))
          .filter((e) => e.checkVisibility()).map((e) => e.getBoundingClientRect().top)) };   // 地図の下の端
        return { x: Math.round(innerWidth / 2), y: Math.round((欄.bottom + 帯.top) / 2) };
      });
      await page.mouse.move(点.x, 点.y);
      await page.mouse.down();
      await page.mouse.move(点.x - 60, 点.y - 40, { steps: 8 });
      await page.mouse.up();
      const 点の答え = await 答えが追いつく(page);
      must(点の答え, "動かした先の答えが来ない");
      await waitEras(page);
      const 後 = await 見る();
      must(後.開いている, "場所を変えたら、板が勝手に畳まれた");
      // × で答えの段へ。押したものが消えても、キーボードの行き先は残る
      await page.click("#close");
      const 下 = await 見る();
      must(!下.開いている && 下.保存 && 下.答え === 後.答え, "× で、答えの段に戻らない");
      must(await page.evaluate(() => document.activeElement?.id) === "tall", "× のあと、キーボードの行き先が無くなった");
      // 高さは覚えない
      await page.reload(); await waitAnswer(page);
      must(await page.evaluate(() => document.getElementById("app").dataset.tall) !== "more", "読み直しても、くわしい説明が上がったまま（⚠ 覚えないと決めてある）");
      return `閉 ${閉}px(${r.割合}%)・地図 ${r.地図}px → 開 ${開.板}px・× で答えの段へ`;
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
for (const [名, viewport] of [
  ["いちばん背の低い幅", { width: 360, height: 640 }],
  ["いちばん狭い幅", { width: 320, height: 640 }],
  ["スマホ", SP],
]) {
  CASES.push({
    name: `${名}で、⚠ 調べている点の印が答えの板に隠れない`,
    path: `/?${KASUKABE}`, origin: NEXT_BASE, viewport,
    async check(page) {
      await waitAnswer(page);
      // ⚠ **板が落ち着くのを待つ**（⚠ 年代・凡例・境目が後から来て高さが変わる）
      await page.waitForFunction(() => {
        const h = Math.round(document.getElementById("card").getBoundingClientRect().height);
        const 前 = globalThis.__板 ?? -1;
        globalThis.__板 = h;
        return h === 前 && h > 0;
      }, null, { timeout: 30000, polling: 1200 }).catch(() => {});
      const r = await page.evaluate(() => {
        const me = document.querySelector(".me"), lab = document.querySelector(".me-label");
        const c = document.getElementById("card").getBoundingClientRect();
        const m = document.getElementById("map").getBoundingClientRect();
        const R = (e) => e && e.checkVisibility()
          ? { 上: Math.round(e.getBoundingClientRect().top), 下: Math.round(e.getBoundingClientRect().bottom) }
          : null;
        return { 印: R(me), 字: R(lab),
          板上: Math.round(c.top), 板高: Math.round(c.height),
          地図の半分: Math.round(m.height / 2) };
      });
      must(r.印, "調べている点の印が出ていない（⚠ この検査が何も見ていない）");
      must(r.字, "現在地の字が出ていない（⚠ 色と位置だけで言わない）");
      // ⚠ **印も字も、⚠ 板より上に居ること**
      must(r.印.下 <= r.板上, `印が板に隠れている（印の下端 ${r.印.下} ／ 板の上端 ${r.板上}）`);
      must(r.字.上 <= r.板上, `現在地の字が板に隠れている（字の上端 ${r.字.上} ／ 板の上端 ${r.板上}）`);
      // ⚠ **板が「地図の半分」を超えたら、⚠ 印は追いてこられない**（`layoutAim` の上限）。
      //   ⚠ **超える前に止める。**⚠ **超えてからでは、⚠ 隠れた状態で気づくことになる。**
      must(r.板高 < r.地図の半分,
        `板が地図の半分を超えている（板 ${r.板高}px ／ 半分 ${r.地図の半分}px）`
        + "。⚠ これを超えると、⚠ 印は縦中央で止まり、⚠ 板に隠れる");
      return `印 ${r.板上 - r.印.下}px ／ 字 ${r.板上 - r.字.上}px ／ 板 ${r.板高}px（半分 ${r.地図の半分}px）`;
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
  const 表3 = JSON.parse(readFileSync(join(ROOT, "public/data/landform.json"), "utf8"));
  const コード3 = (名) => {
    const c = Object.entries(表3.codes).find(([, v]) => v === 名)?.[0];
    if (!c) throw new Error(`landform.json に「${名}」が無い`);
    return c;
  };
  const 西3 = "氾濫平野・海岸平野", 東3 = "台地･段丘";
  const 面を返す3 = (page, lon0) => page.route(
    (u) => u.hostname === "maps.gsi.go.jp" && /landformclassification1/.test(u.pathname),
    (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({
      type: "FeatureCollection",
      features: [[コード3(西3), 0], [コード3(東3), 1]].map(([code, i]) => ({
        type: "Feature", properties: { code },
        geometry: { type: "Polygon", coordinates: [i === 0
          ? [[lon0 - .02, -90], [lon0, -90], [lon0, 90], [lon0 - .02, 90], [lon0 - .02, -90]]
          : [[lon0, -90], [lon0 + .02, -90], [lon0 + .02, 90], [lon0, 90], [lon0, -90]]] },
      })),
    }) }));

  for (const [名, viewport] of [["スマホ", SP], ["いちばん狭い幅", { width: 320, height: 640 }]]) {
    CASES.push({
      name: `${名}の散歩中の画面は、⚠ 土地の境目を 1 行で言う`,
      path: `/?${KASUKABE}`, origin: NEXT_BASE, viewport,
      async setup(page) { await 面を返す3(page, 139.7523 + 0.001); },
      async check(page) {
        await waitAnswer(page);
        await 待つ(page, () => !document.getElementById("edge")?.hidden, "土地の境目の 1 行");
        await page.waitForTimeout(300);   // 印は、言葉のすぐあとに置かれる
        must(await page.evaluate(() => !document.querySelector(".edge-mark .near-dot")?.checkVisibility()), "境目の言葉が見えていないのに、地図に印だけ出ている");
        await ひらく(page);
        const r = await page.evaluate(() => {
          const e = document.getElementById("edge"), t = document.getElementById("edgeText");
          const c = document.getElementById("card").getBoundingClientRect();
          const 欄 = document.getElementById("bar").getBoundingClientRect();
          return {
            字: t.textContent.trim(),
            行: Math.round(e.getBoundingClientRect().height),
            板: Math.round(c.height), 地図: Math.round(c.top - 欄.bottom),
            // ⚠ **押せる導線を持たない**（⚠ ここは「行き先」ではない）
            押せる: e.querySelectorAll("a, button, input").length,
            // ⚠ **見出しを足さない**（⚠ 板は畳んだばかり。⚠ 段を増やさない）
            見出し: e.querySelectorAll("h1, h2, h3, h4, h5, h6").length,
            // ⚠ **切って「…」にしない**（⚠ 区分名が消えると、何に変わるか分からない）
            切れ: t.scrollWidth > t.clientWidth + 1,
            横あふれ: document.documentElement.scrollWidth > document.documentElement.clientWidth,
            // ⚠ **1 行が指している場所を、⚠ 地図の上でも示す**（2026-10-10）。
            //   ⚠ **同じ 1 回の判定から出る 2 つの表示なので、⚠ 同じケースで一緒に見る**
            //     （⚠ 別のケースにすると、⚠ 片方だけ出る形が通る）。
            印: (() => {
              const m = document.querySelector(".edge-mark .near-dot");
              if (!m || m.hidden || !m.checkVisibility()) return null;
              const b = m.getBoundingClientRect(), me = document.querySelector(".me").getBoundingClientRect();
              return { x: b.x + b.width / 2 - (me.x + me.width / 2),
                       y: b.y + b.height / 2 - (me.y + me.height / 2),
                       数: document.querySelectorAll(".edge-mark .near-dot").length,
                       押せる: m.matches("a, button, input"),
                       読み上げ: m.closest(".edge-mark").getAttribute("aria-hidden"),
                       字: m.textContent };
            })(),
          };
        });
        const W = await page.evaluate(() => globalThis.KonjakuAnswer.BORDER);
        // ⚠ **1 行だけで意味が通ること**（⚠ 見出しが無い）
        must(r.字.includes(東3), `変わった先を言っていない: 「${r.字}」`);
        // ⚠ **「土地が … に変わります」はやめた**（2026-09-05。Owner 指示）。
        //   ⚠ **向こうが「水部」のことがある。**⚠ **水部は土地ではない。**
        must(/境目/.test(r.字), `何の話かを言っていない: 「${r.字}」`);
        for (const 狭い of ["土地が", "地面が"])
          must(!r.字.includes(狭い), `「${狭い}」と言っている（⚠ 向こうが水部のことがある）: 「${r.字}」`);
        must(/[東西南北]/.test(r.字), `方角が無い: 「${r.字}」`);
        must(/\d/.test(r.字), `距離が無い: 「${r.字}」`);
        // ⚠ **所要時間は出さない**（⚠ 実測していない）
        for (const 悪 of [/徒歩/, /\d+\s*分/]) must(!悪.test(r.字), `所要時間を出している: 「${r.字}」`);
        must(r.押せる === 0, `押せるものが ${r.押せる} 個ある（⚠ ここは行き先ではない）`);
        must(r.見出し === 0, `見出しが ${r.見出し} 個ある（⚠ 足さないと決めてある）`);
        must(!r.切れ, `1 行が切れている: 「${r.字}」`);
        // ⚠ **いちばん長い区分名でも切れないこと。**⚠ **短い標本だけだと素通りする**
        //   （⚠ 実際に素通りした。⚠ `landform.json` から、⚠ いちばん長い名前を借りる）。
        const 長い = await page.evaluate(async () => {
          const 表 = await fetch("./data/landform.json").then((r) => r.json());
          const 名 = [...new Set(Object.values(表.codes))].sort((a, b) => b.length - a.length)[0];
          const t = document.getElementById("edgeText");
          t.textContent = globalThis.KonjakuAnswer.BORDER.一行({ 方角: "SE", m: 1200, 区分: 名 });
          return { 名, 字: t.textContent,
            切れ: t.scrollWidth > t.clientWidth + 1,
            行: Math.round(document.getElementById("edge").getBoundingClientRect().height),
            横あふれ: document.documentElement.scrollWidth > document.documentElement.clientWidth };
        });
        must(!長い.切れ, `いちばん長い区分名で切れる: 「${長い.字}」`);
        must(!長い.横あふれ, `いちばん長い区分名で横にあふれる: 「${長い.字}」`);
        must(!r.横あふれ, "画面が横にあふれている");
        // ⚠ **印が、⚠ 境目の上に在ること**（⚠ 字と絵を突き合わせる）。
        //   ⚠ **作り物の境目は経度 +0.001 の経線。**⚠ **z16 では 0.001 × 2^16 × 256 / 360 = 46.6px 東。**
        //   ⚠ **経線への最短点なので、⚠ 南北はずれない。**
        must(r.印, "1 行は出ているのに、⚠ 地図に印が出ていない");
        must(r.印.数 === 1, `印が ${r.印.数} 個ある（⚠ 1 地点だけと決めてある）`);
        must(Math.abs(r.印.x - 46.6) <= 2,
          `印が境目の上に無い（東へ ${r.印.x.toFixed(1)}px ／ 期待 46.6px）`);
        must(Math.abs(r.印.y) <= 2, `印が南北にずれている（${r.印.y.toFixed(1)}px ／ 期待 0px）`);
        // ⚠ **押せない・読み上げない・字を持たない**（⚠ 字は 1 行が全部言っている）
        must(!r.印.押せる, "印が押せるものになっている（⚠ ここは行き先ではない）");
        must(r.印.読み上げ === "true", `印に aria-hidden が無い（${r.印.読み上げ}）`);
        must(r.印.字 === "", `印が字を持っている（「${r.印.字}」。⚠ 1 行と 2 か所で言うことになる）`);
        return `「${r.字}」／ 行 ${r.行}px ／ 板 ${r.板}px ／ 地図 ${r.地図}px`
          + ` ／ 長い名（${長い.名}）でも 切れ 0・${長い.行}px`
          + ` ／ 印は東へ ${r.印.x.toFixed(1)}px（期待 46.6）`;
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
          features: [{ type: "Feature", properties: { code: コード3(西3) },
            geometry: { type: "Polygon",
              coordinates: [[[-180, -90], [180, -90], [180, 90], [-180, 90], [-180, -90]]] } }],
        }) }));
    },
    async check(page) {
      await waitAnswer(page);
      await passTime(page, 3000);
      const r = await page.evaluate(() => ({
        // ⚠ **1 行が出ないときは、⚠ 印も出さない**（⚠ 「無い境目」に印を置かない）
        印: [...document.querySelectorAll(".edge-mark .near-dot")].filter((m) => !m.hidden).length,
        出ている: !document.getElementById("edge")?.hidden,
        区分: (document.getElementById("gloss")?.textContent ?? "").trim(),
        板: Math.round(document.getElementById("card").getBoundingClientRect().height),
        全部の字: document.body.innerText,
      }));
      must(r.区分.length > 2, "判定が出ていない（⚠ この検査が 1 行を見ていない）");
      must(!r.出ている, "別の区分が無いのに、⚠ 1 行が出ている");
      must(r.印 === 0, `1 行が出ていないのに、⚠ 地図に印が ${r.印} 個ある`);
      // ⚠ **「無い」と言わない**（掟の一行目）
      for (const 悪 of ["境目はありません", "変わりません", "見つかりませんでした"])
        must(!r.全部の字.includes(悪), `「${悪}」と書いている`);
      return `判定は出る ／ 1 行は出ない（板 ${r.板}px）／ 印も 0 個`;
    },
  });

  // ⚠ **印が、⚠ 地図に貼りついていること**（2026-10-10）。
  //
  // ⚠ **印は DOM で置いている。**⚠ **`draw()` が毎回置き直す**（⚠ canvas には描かない）。
  //   ⚠ **`drawFace` と `drawEdge` は別の時計を持っているので、⚠ canvas を 2 人で書かない。**
  // ⚠ **ここで見るのは、⚠ 字の検査では見えない 4 つ**:
  //   ⚠ 地図を動かしたら追いてくる ／ ⚠ 増えない ／ ⚠ 写真の上に出ない ／ ⚠ 画面の外へ置かない
  CASES.push({
    name: "境目の印は、⚠ 地図に貼りつき、⚠ 増えず、⚠ 写真の上に出ない",
    path: `/?${KASUKABE}`, origin: NEXT_BASE, viewport: SP,
    async setup(page) { await 面を返す3(page, 139.7523 + 0.001); },
    async check(page) {
      await waitAnswer(page); await ひらく(page);
      await 待つ(page, () => !document.getElementById("edge")?.hidden, "土地の境目の 1 行");
      // ⚠ **位置は「ここ」の印からの差で測る**（⚠ 画面の絶対座標で測らない）。
      //   ⚠ **実際に踏んだ**: ⚠ 畳みを開け閉めすると板の高さが変わり、⚠ 狙点（`--aim-y`）が動く。
      //   ⚠ **「ここ」も印も同じだけ動くので、⚠ 差を見れば打ち消える**（⚠ 絶対座標だと 15px ずれた）。
      const 読む = () => page.evaluate(() => {
        const m = document.querySelector(".edge-mark .near-dot");
        const 出 = m && !m.hidden && m.checkVisibility();
        const b = 出 ? m.getBoundingClientRect() : null;
        const me = document.querySelector(".me").getBoundingClientRect();
        return {
          出: !!出,
          x: b ? b.x + b.width / 2 - (me.x + me.width / 2) : null,
          y: b ? b.y + b.height / 2 - (me.y + me.height / 2) : null,
          数: document.querySelectorAll(".edge-mark .near-dot").length,
          行: !document.getElementById("edge")?.hidden,
          あふれ: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        };
      });
      const 前 = await 読む();
      must(前.出, "印が出ていない（⚠ この検査が何も見ていない）");
      must(前.数 === 1, `印が ${前.数} 個ある（⚠ 1 地点だけと決めてある）`);
      void 前;

      // ⚠ **① 写真の上には出さない**（⚠ その年代にこの境目があった、と読める）。
      //   ⚠ **実際に踏んだ形**（`public/top.js` の「1936–42 の写真の全面に旧水部の青が乗っていた」）。
      //   ⚠ **先にこれを見る。**⚠ **地図を動かしたあとは年代が入れ替わるので、⚠ 落ち着いた形で測る。**
      // ⚠ **狭い幅では、⚠ 年代は畳みの中**（`docs/adr/0091`）。⚠ **利用者と同じ手順で開く。**
      //   ⚠ **開かずに押そうとすると、⚠ `checkVisibility()` が false のまま時間切れになる**
      //     （⚠ 実測 375×667・春日部: ⚠ 年代のボタンは y=617・63x44 で、⚠ 畳みの中）。
      await 写真へ(page);
      await page.locator("#eras .era").first().click();
      const 写真 = await 読む();
      must(!写真.出, "空中写真を出しているのに、⚠ 印が出ている");
      // ⚠ **地図に戻したら、⚠ 戻ること**（⚠ 消したきりにしない）
      await 写真をやめる(page);
      await ひらく(page);   // 狭い幅は、境目を言葉と一緒に、説明の中で出す
      await 待つ(page, () => {
        const m = document.querySelector(".edge-mark .near-dot");
        return !!m && !m.hidden && m.checkVisibility();
      }, "地図に戻したあとの印");
      const 戻り = await 読む();
      must(戻り.数 === 1, `地図に戻したら印が ${戻り.数} 個になった`);

      // ⚠ **② 地図を動かしたら、⚠ 同じだけ動く**（⚠ `.me` は画面に固定なので動かない）。
      //   ⚠ **判定が返る前に測る**（⚠ 350ms 止まってから投げるので、⚠ 指を離す前なら前の点のまま）。
      // ⚠ **板にかからない高さで引く**（⚠ 畳みを開いたぶん板が伸びている）。
      //   ⚠ **実際に踏んだ**: ⚠ y=300 で引いたら、⚠ 板の上だったので地図が 1px も動かなかった
      //     （⚠ `#card` は `pointer-events:auto`。`public/top.css`）。
      const 引くy = await page.evaluate(() => {
        const c = document.getElementById("card").getBoundingClientRect();
        const b = document.getElementById("bar").getBoundingClientRect();
        return Math.round((b.bottom + c.top) / 2);
      });
      await page.mouse.move(180, 引くy);
      await page.mouse.down();
      await page.mouse.move(240, 引くy, { steps: 6 });   // 離れる向きへ。「ここ」に近づくと、重ならないように外へずれる
      const 途中 = await 読む();
      await page.mouse.up();
      must(途中.出, "地図を動かしている間に、⚠ 印が消えた");
      must(Math.abs((途中.x - 戻り.x) - 60) <= 3,
        `印が地図に追いていない（${(途中.x - 戻り.x).toFixed(1)}px ／ 期待 60px）`);
      must(Math.abs(途中.y - 戻り.y) <= 3, `印が縦にずれた（${(途中.y - 戻り.y).toFixed(1)}px）`);
      // ⚠ **増えない**（⚠ `draw()` ごとに作っていたら、⚠ ここで 2 個目が出る）
      must(途中.数 === 1, `地図を動かしたら印が ${途中.数} 個になった`);
      must(途中.あふれ === 0, `印で画面が横にあふれた（${途中.あふれ}px）`);

      return `写真で消える ／ 戻ると 1 個 ／ 追従 ${(途中.x - 戻り.x).toFixed(1)}px（期待 60）`;
    },
  });

  for (const [名, viewport] of [["狭い幅", SP], ["広い幅", PC]]) CASES.push({
    name: `境目の輪を押すと、「ここ」は動かず、板の境目の 1 行が選ばれて見える（${名}）`,
    path: `/?${KASUKABE}`, origin: NEXT_BASE, viewport,
    async setup(page) { await 面を返す3(page, 139.7523 + 0.001); },
    async check(page) {
      await waitAnswer(page); if (viewport !== PC) await ひらく(page);
      await 待つ(page, () => document.querySelector(".edge-mark .near-dot")?.checkVisibility(), "境目の輪");
      const 元 = await 印の下(page);
      // 1 行を板の外へ送り出しておく。輪の絵の外（12px 離れた所）で、押しが地図に届く所を選ぶ（横は、出典の札が掛かることがある）
      const 点 = await page.evaluate(() => { const c = document.getElementById("card"); c.scrollTop = c.scrollHeight;
        const r = document.querySelector(".edge-mark .near-dot").getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2;
        return [[12, 0], [0, -12], [0, 12], [-12, 0]].map(([dx, dy]) => ({ x: x + dx, y: y + dy })).find((q) => document.elementFromPoint(q.x, q.y)?.closest("#map")) ?? null; });
      must(点, "輪の押せる広さの中に、押しが地図に届く所が無い");
      await page.mouse.click(点.x, 点.y);
      const r = await page.evaluate(() => { const e = document.getElementById("edge"), q = e.getBoundingClientRect(), c = document.getElementById("card").getBoundingClientRect(), 留 = document.querySelector(".act__row").getBoundingClientRect();   // 広い幅は、下に留めたボタンの上まで
        return { 選: e.getAttribute("aria-current"), 線: getComputedStyle(document.getElementById("edgeText")).textDecorationLine, 中: q.top >= c.top - 1 && q.bottom <= (留.height ? 留.top : c.bottom) + 1 }; });
      must(r.選 === "true" && r.線 === "underline" && r.中, `境目の 1 行を見せていない: ${JSON.stringify(r)}`);
      must(同じ所(元, await 印の下(page)), "境目の輪を押したら、「ここ」が動いた");
      return page.locator("#edgeText").textContent();
    },
  });

  // 「ここ」の印とほぼ同じ所に輪を重ねると、「ここ」の印がずれて見える（2026-12-30。Owner が実機で気づいた）。
  //   字を大きくした 320px では、「ここ」のすぐ上が検索欄、すぐ右下が出典。そこを避けないと、北と南東の輪が裏に隠れる。
  const NARROW = { width: 320, height: 640 }, fakeEdge = async (page, eastDeg, northDeg, direction) => { await 文字を大きく(page);
    await page.addInitScript(([lon, lat, direction]) => addEventListener("DOMContentLoaded", () => {
      Konjaku.border = async () => ({ ok: true, state: "ok", value: "水部", from: "旧水部", m: 20, 方角: direction, 点: { lon, lat }, evidence: { tiles: 9, absent: 0, unread: 0 } }); }), [139.7523 + eastDeg, 35.9756 + northDeg, direction]); };
  const edgeJustEast = (page) => 面を返す3(page, 139.7523 + 0.00004);   // 約 3.6m（1.9px）
  for (const [label, viewport, setup, edgeText] of [["320", NARROW, edgeJustEast, /すぐそば/], ["広い幅", PC, edgeJustEast, /すぐそば/],
    ["320・字を大きく・北", NARROW, (page) => fakeEdge(page, 0, 0.00009, "N"), /^北へ 20m/], ["320・字を大きく・南東", NARROW, (page) => fakeEdge(page, 0.00016, -0.00012, "SE"), /^南東へ 20m/]]) CASES.push({
    name: `境目が近くても、輪は「ここ」の印にも札にも重ならず、検索欄と出典にも掛からない（${label}）`,
    path: `/?${KASUKABE}`, origin: NEXT_BASE, viewport, setup,
    async check(page) {
      await waitAnswer(page); if (viewport !== PC) await ひらく(page);
      await 待つ(page, () => document.querySelector(".edge-mark .near-dot")?.checkVisibility(), "境目の輪");
      const r = await page.evaluate(() => {
        const 箱 = (e) => e.getBoundingClientRect(), d = 箱(document.querySelector(".edge-mark .near-dot"));
        return { 字: document.getElementById("edgeText").textContent, 線: document.querySelector(".edge-mark .near-marks__lead").getAttribute("d"),
          遠さ: Math.hypot(d.x + d.width / 2 - 箱(document.querySelector(".me")).x - 箱(document.querySelector(".me")).width / 2, d.y + d.height / 2 - 箱(document.querySelector(".me")).y - 箱(document.querySelector(".me")).height / 2),
          重: [".me", ".me-label", "#bar", "#attrib", "#card"].filter((s) => { const k = 箱(document.querySelector(s)); return k.width && d.left < k.right && k.left < d.right && d.top < k.bottom && k.top < d.bottom; }) };
      });
      must(edgeText.test(r.字), `思った境目になっていない（この検査が何も見ていない）: ${r.字}`);
      must(!r.重.length, `輪が ${r.重.join("・")} に重なる`);
      must(r.線, "ずらした輪から、本当の場所への線が無い");
      return `「${r.字}」・「ここ」から ${r.遠さ.toFixed()}px`;
    },
  });

  // ⚠ **画面の外の境目には、⚠ 印を置かない**（2026-10-10）。
  //
  // ⚠ **`#map` は `overflow:hidden` を持っていない**（`public/top.css`。⚠ `.layer` が各自で持つ）。
  //   ⚠ **外に子を置くと、⚠ `documentElement.scrollWidth` が伸びて横にあふれる。**
  // ⚠ **上限 600m は z16 で 309px。**⚠ **375px 幅の半分（187.5px）を超えうる。**
  //   ⚠ **実測の 20/20 地点（9〜283m）は入るが、⚠ 入らない形を作って確かめる。**
  CASES.push({
    name: "画面の外の境目には、⚠ 印を置かない（⚠ 字は出す）",
    path: `/?${KASUKABE}`, origin: NEXT_BASE, viewport: SP,
    // ⚠ **約 500m 東に境目を置く**（⚠ 0.0055° ≒ 497m。⚠ 375px の半分は約 364m）
    async setup(page) { await 面を返す3(page, 139.7523 + 0.0055); },
    async check(page) {
      await waitAnswer(page);
      await 待つ(page, () => !document.getElementById("edge")?.hidden, "土地の境目の 1 行");
      await page.waitForTimeout(600);
      const r = await page.evaluate(() => {
        const m = document.querySelector(".edge-mark .near-dot");
        return {
          字: document.getElementById("edgeText").textContent.trim(),
          印: !!(m && !m.hidden && m.checkVisibility()),
          幅: document.getElementById("map").clientWidth,
          あふれ: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        };
      });
      // ⚠ **字は出す。**⚠ **「読めなかった」ではない**（⚠ 境目は在る。⚠ 画面に入らないだけ）
      must(/境目/.test(r.字), `1 行が出ていない: 「${r.字}」`);
      must(!r.印, "画面の外の境目に、⚠ 印を置いている");
      must(r.あふれ === 0, `画面が横にあふれた（${r.あふれ}px）`);
      return `「${r.字}」／ 印は置かない（地図 ${r.幅}px）／ 横あふれ 0`;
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
    await 待つ(page, () => {
      const g = document.getElementById("gloss");
      return g && g.textContent.trim() && g.textContent.trim() !== "　";
    }, "答え");
    // 名は、畳んだ見出しが言う。解説は、押すと出る
    const 口 = page.locator("#why details > summary", { hasText: "明治期の区分" });
    await 口.waitFor({ timeout: 20000 })
      .catch(() => { throw new Error("明治期の区分の説明が、畳んだ見出しに無い"); });
    const 見る = () => page.evaluate(async () => {
      const 畳 = [...document.querySelectorAll("#why details")].filter((d) => /明治期の区分/.test(d.querySelector("summary").textContent));
      const 項 = 畳[0].querySelector(".why__item"), 字 = (s) => 項?.querySelector(s)?.textContent.trim() ?? "";
      const 凡例 = Object.values((await (await fetch("./data/swale-legend.json")).json()).classes);
      return { 数: 畳.length, 開く: 畳[0].open, 見える: !!項?.checkVisibility(), 口: 畳[0].querySelector("summary").textContent.trim(),
        解説: 字(".why__v"), 出典: 字(".why__from"), 凡例: 凡例.map((c) => [c.name, c.gloss]),
        見出し: (document.getElementById("gloss")?.textContent ?? "").trim() };
    });
    const 前 = await 見る();
    // ⚠ **明治期が代表回答のとき**だけを見る（⚠ ほかの土地では出なくてよい）
    const 区分 = 前.見出し.match(/^ここは (.+) でした$/)?.[1];
    must(区分, `明治期が代表回答でない（⚠ この検査が何も見ていない）: ${前.見出し}`);
    must(前.数 === 1 && 前.口.match(/明治期の区分「(.+?)」の説明/)?.[1] === 区分, `畳んだ見出しの区分が、答え（${区分}）と違う: ${前.数} つ・「${前.口}」`);
    must(!前.開く && !前.見える, "押す前から、解説が開いている");
    await 口.click();
    const r = await 見る();
    must(r.開く && r.見える, "押しても、解説が開かない");
    // ⚠ **要約していない**（⚠ 出典の字と、全文が同じ）
    const 元 = r.凡例.find(([名]) => 名 === 区分)?.[1]?.trim();
    must(元 && 元.length >= 20, `出典の解説を引けない（この検査が何も見ていない）: ${元}`);
    must(r.解説 === 元, `解説が、出典の全文と違う: 「${r.解説}」`);
    // ⚠ **出典を名乗る**
    must(/国土地理院/.test(r.出典), `解説が出典を名乗っていない: 「${r.出典}」`);
    return `${r.口}「${r.解説.slice(0, 24)}…」${r.出典}`;
  },
});

// ⚠ **明治期を読み取れなかったとき、⚠ 断定しない**（2026-10-03。`docs/adr/0109`）。
//
// ⚠ **前は「ここは 区分を特定できず でした」と見出しに出ていた**（⚠ 実測で再現した）。
//   ⚠ **内部語が出るうえ、⚠ 読み取れなかったことを「でした」と言い切っていた**（掟 §1・§4）。
// ⚠ **凡例のどの色とも一致しない画素**を返して突く（⚠ 不透明。⚠ 透明は別の経路＝該当なし）。
{
  const 凡例に無い色 = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAQAAAAEACAYAAABccqhmAAADG0lEQVR4nO3UoQEAAAiAMP9/Ws8wsLBOYnZ2gab5DgD+GACEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEGQCEHSWaLNR8PerJAAAAAElFTkSuQmCC", "base64");
  CASES.push({
    name: "明治期を読み取れないとき、⚠ 断定しない",
    path: `/deep?${TOYOSU}`, origin: NEXT_BASE, viewport: SP,
    async setup(page) {
      await page.route("**/swale/**", (r) =>
        r.fulfill({ status: 200, contentType: "image/png", body: 凡例に無い色 }));
    },
    async check(page) {
      await 待つ(page, () => {
        const g = document.getElementById("gloss");
        return g && g.textContent.trim() && g.textContent.trim() !== "　";
      }, "答え");
      await 深掘りがそろう(page);
      const r = await page.evaluate(() => {
        const 見 = (id) => (document.getElementById(id)?.textContent ?? "").trim();
        return { 見出し: 見("gloss"), ラベル: 見("glossSrc"), 断り: 見("glossNote"),
                 全文: document.body.innerText };
      });
      // ⚠ **内部語を出さない**
      must(!/区分を特定できず/.test(r.全文), `内部語が画面に出ている: ${r.見出し}`);
      // ⚠ **読み取れなかったものを「でした」と言い切らない**
      must(!/^ここは [^、]+ でした$/.test(r.見出し),
        `読み取れなかったのに断定している: ${r.見出し}`);
      // ⚠ **読み取れなかったことを、⚠ 黙らない**（2026-10-03。`docs/adr/0109` の残件）。
      //   ⚠ **前は「昔を名指す区分」のとき、⚠ 画面のどこにも出なかった**（⚠ 豊洲が実際にそう）。
      //   ⚠ **「無い」と混ぜない。**⚠ **「読み取れませんでした」が出ること。**
      must(/読み取れませんでした/.test(r.全文),
        `読み取れなかったことが、⚠ 画面のどこにも出ていない（⚠ 断り「${r.断り}」）`);
      must(!/色が付いていません|範囲の外です/.test(r.全文),
        `読み取れなかったのに、⚠ 「色が付いていません」か「範囲の外です」と書いている`);
      return `見出し「${r.見出し}」／ 断り「${r.断り}」`;
    },
  });
}

// 窓口はメールの 1 つ（SPEC 7 節）。どの画面でも、場所を開いていても、同じ中身になること。
//   押したときに書き換える作りも見つけるため、押した瞬間の href を読む（メールのアプリは開かせない）。
for (const [名, path] of [["地図", `/?${TOYOSU}`], ["深掘り", `/deep?${TOYOSU}`], ["保存の一覧", "/saved"], ["受け取り", "/take"],
  ["このサイトについて", "/about"], ["プライバシーポリシー", "/privacy"], ["利用規約", "/terms"]]) CASES.push({
  name: `窓口のメールは、件名と見出しだけが入り、場所も URL も入らない: ${名}`,
  path, origin: NEXT_BASE, viewport: SP,
  async check(page) {
    if (名 === "地図") await waitAnswer(page);
    if (名 === "深掘り") await 待つ(page, () => document.getElementById("gloss").textContent.trim().length > 2, "深掘りの答え");
    const r = await page.evaluate(() => {
      const 押した = [];
      addEventListener("click", (e) => { const a = e.target.closest("a"); if (a) { 押した.push(a.href); e.preventDefault(); } });
      const 口 = [...document.querySelectorAll("a")].filter((a) => /ご意見/.test(a.textContent) || /[?]subject=/.test(a.href));
      for (const a of 口) a.click();
      return { 押した, 本: 口.length, 字: 口.map((a) => a.textContent.trim()), 元: 口.map((a) => a.getAttribute("href")) };
    });
    const 本 = 名 === "このサイトについて" ? 2 : 1;   // about は、連絡先の節にもう 1 本
    must(r.本 === 本 && r.押した.length === 本, `窓口のリンクが ${r.本} 本（${本} 本のはず）`);
    must(r.字.filter((t) => t === "ご意見・不具合報告").length === 1, `字が違う: ${r.字}`);
    for (const h of r.押した) {
      const [宛, 後] = h.split("?"), 欄 = 後.split("&").map((x) => x.split("=").map(decodeURIComponent));
      must(宛 === "mailto:contact@konjaku.hidetzu.work", `宛先が違う: ${宛}`);
      must(JSON.stringify(欄) === JSON.stringify([["subject", "今昔へのご意見・不具合報告"], ["body", "見ていた場所：\r\n\r\n起きたこと：\r\n"]]),
        `中身が違う: ${JSON.stringify(欄)}`);
      must(!/[^\x21-\x7e]/.test(後), "符号にしていない字が残っている");
      must(!/\d{2}\.\d|https?|ll=|Mozilla/.test(decodeURIComponent(後)), `場所か URL か端末の情報が入っている: ${decodeURIComponent(後)}`);
    }
    must(new Set(r.押した).size === 1, "同じ画面の中で、中身が違う");
    return `${本} 本とも「今昔へのご意見・不具合報告」`;
  },
});

for (const [名, viewport] of [["PC", PCな幅], ["スマホ", SP], ["いちばん狭い幅", { width: 320, height: 640 }]]) {
  CASES.push({
    name: `${名}の連絡先はメールの 1 つで、アドレスが字でも見える`,
    path: "/about", origin: NEXT_BASE, viewport,
    async check(page) {
      const r = await page.evaluate(() => {
        const 節 = [...document.querySelectorAll(".about__sec")]
          .find((s) => s.querySelector(".about__h2")?.textContent.trim() === "資料とお問い合わせ");
        if (!節) return { 無い: true };
        const a = 節.querySelector('a[href^="mailto:"]'), q = a?.getBoundingClientRect();
        return {
          札: 節.querySelectorAll('a[href^="mailto:"]').length, 字: 節.textContent.replace(/\s+/g, " "),
          行き先: [...節.querySelectorAll("a")].map((x) => x.getAttribute("href")),
          アドレス: a?.checkVisibility() ? a.textContent.trim() : "", 右: q?.right ?? Infinity, 幅: innerWidth,
          帯: document.querySelectorAll(".menu__item").length,
          横あふれ: document.documentElement.scrollWidth > document.documentElement.clientWidth,
        };
      });
      must(!r.無い, "/about に連絡先の節が無い");
      must(r.札 === 1 && r.アドレス === "contact@konjaku.hidetzu.work" && r.右 <= r.幅, `アドレスが字で見えない: ${JSON.stringify(r)}`);
      must(!/GitHub|Issue/.test(r.字) && !r.行き先.some((h) => /github/.test(h)), "連絡先に GitHub の案内が残っている");
      // ⚠ **扱いは `/privacy` が持つ**（⚠ ここで約束を増やさない）
      must(r.行き先.some((h) => /privacy/.test(h)), "メールの扱いの行き先が無い");
      must(r.帯 === 4, `名乗りのメニューが ${r.帯} 本ある（⚠ 4 本のまま、と決めてある）`);
      must(!r.横あふれ, "画面が横にあふれている");
      return `${r.アドレス}（帯 ${r.帯} 本のまま）`;
    },
  });
}

// 読み物の、押すと開く所と目次（2026-12-30。Owner が形を決めた）。
//   /about は見出しだけを並べ、押すと開く。/terms の目次は、狭い幅は押すと開き、広い幅は左に出したままにする。
const 畳みを見る = (page) => page.evaluate(() => {
  const 目次 = document.querySelector(".toc"), q = 目次?.getBoundingClientRect(), 本文 = document.querySelector(".about__sec").getBoundingClientRect();
  return { 節: [...document.querySelectorAll(".about__sec > .fold")].map((d) => d.open ? "開" : "閉").join(""),
    目次: !!目次?.checkVisibility(), 目次が開く: !!目次?.querySelector("details").open,
    重なる: !!目次?.checkVisibility() && getComputedStyle(目次).position === "fixed" && (q.right > 本文.left || q.left < 0),
    低い: [...document.querySelectorAll(".fold__s,.toc__a,.entry__cta")].filter((e) => e.checkVisibility() && getComputedStyle(e).pointerEvents !== "none" && (e.getBoundingClientRect().height < 44 || e.getBoundingClientRect().height < parseFloat(getComputedStyle(e).fontSize) * 1.6)).map((e) => e.textContent.trim()),
    横: document.documentElement.scrollWidth - innerWidth };
});
for (const [名, viewport, 倍] of [["スマホ", SP, 1], ["スマホ・字 200%", SP, 2], ["いちばん狭い幅・字 200%", { width: 320, height: 640 }, 2], ["PC", PCな幅, 1], ["あいだの幅", { width: 900, height: 800 }, 1]]) CASES.push({
  name: `読み物の、押すと開く所と目次が、幅に合う形になる: ${名}`,
  path: "/terms", origin: NEXT_BASE, viewport,
  setup: (page) => page.addInitScript((倍) => addEventListener("DOMContentLoaded", () => { document.documentElement.style.fontSize = `${倍 * 100}%`; }), 倍),
  async check(page) {
    const 広い = viewport.width >= 1088;
    const 良い = (r, 何, 節) => must(r.節 === 節 && !r.重なる && !r.低い.length && r.横 <= 0, `${何}: ${JSON.stringify(r)}`);
    // 利用規約の条文は畳まない。目次だけ
    const r = await 畳みを見る(page); 良い(r, "/terms", "");
    must(r.目次 && r.目次が開く === 広い, `/terms の目次の形が違う: ${JSON.stringify(r)}`);
    if (!広い) await page.locator(".toc summary").click();
    良い(await 畳みを見る(page), "/terms の目次を開いた", "");
    await page.locator('.toc__a[href="#a8"]').click(); await page.waitForTimeout(200);
    const 条 = await page.evaluate(() => Math.round(document.querySelector("#a8 h2").getBoundingClientRect().top));
    must(条 >= 44 && 条 < viewport.height, `第8条へ飛んでも、見出しが見えない（y ${条}）`);
    // /about は、どの幅でも、はじめは見出しだけ
    await page.goto(`${NEXT_BASE}/about`); 良い(await 畳みを見る(page), "/about", "閉閉閉閉閉");
    await page.locator(".about__sec > .fold > summary").first().click(); 良い(await 畳みを見る(page), "/about を開いた", "開閉閉閉閉");
    return 広い ? "左の目次" : "押すと開く目次";
  },
});
CASES.push({
  name: "利用規約の目次は、幅を変えると開け閉めが替わり、JS が無くても読める",
  path: "/terms", origin: NEXT_BASE, viewport: SP,
  async check(page) {
    await page.setViewportSize(PCな幅); await 待つ(page, () => document.querySelector(".toc details").open, "広い幅で開く");
    await page.setViewportSize(SP); await 待つ(page, () => !document.querySelector(".toc details").open, "狭い幅で畳む");
    const c = await page.context().browser().newContext({ javaScriptEnabled: false, viewport: SP });
    try {
      const p = await c.newPage(); await p.goto(`${NEXT_BASE}/terms`);
      const 見える = await p.locator(".about__p, .toc__a").evaluateAll((a) => a.map((e) => e.checkVisibility()));
      must(見える.length > 30 && 見える.every(Boolean), `JS が無いと読めない所がある: ${見える.filter((x) => !x).length} / ${見える.length}`);
      return `JS なしで ${見える.length} 段が見える`;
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
    const 画面 = ["/", "/about", "/privacy", "/terms", "/deep", "/saved", "/take"];
    const 読めた = [];
    for (const u of 画面) {
      // ⚠ **答えは待たない**（⚠ 見るのは根の要素だけ。⚠ 地図の往復に付き合わない）
      await page.goto(NEXT_BASE + u, { waitUntil: "domcontentloaded" });
      const r = await page.evaluate(() => ({
        lang: document.documentElement.lang,
        属性: document.documentElement.getAttributeNames(),
      }));
      must(r.lang === "ja",
        `${u} が日本語だと名乗っていない（lang=${JSON.stringify(r.lang)}`
        + ` ／ 根の属性 ${r.属性.length ? r.属性.join(",") : "無し"}）`);
      読めた.push(u);
    }
    must(読めた.length === 画面.length, `回れていない（${読めた.length}/${画面.length} 画面）`);
    return `${読めた.length} 画面すべてで lang="ja"`;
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
  const 写真か = (u) => /\/xyz\/(ort_|gazo)/.test(u.href);
  const 番地 = (u) => u.match(/xyz\/([^/]+)\/\d+\/(\d+)\/(\d+)\./).slice(1);
  // ⚠ 1×1 の絵。⚠ **届いたことだけを作る**（⚠ 何が写っているかは見ない）
  const 絵 = { status: 200, contentType: "image/png", body: Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64") };
  const 届く = (route) => route.fulfill(絵);
  const 届かない = (route) => route.abort();
  const 開く = async (page) => {
    const 手 = { いま: (route) => route.fallback() };
    await page.route(写真か, (route) => 手.いま(route, 番地(route.request().url())));
    // ⚠ **手を入れてから開き直す**（⚠ `setup` に置くと、⚠ ここから切り替えられない）
    await page.reload({ waitUntil: "domcontentloaded" });
    await waitAnswer(page); await waitEras(page);
    await 写真へ(page); page.ずれ = 1;   // 1 つめの年代はもう届いている。まだ取っていない年代から押す
    // ⚠ **出た字を全部控える。**⚠ **最後の字だけ見ると、⚠ 一瞬の嘘を見逃す。**
    await page.evaluate(() => {
      const n = document.getElementById("eraNote");
      globalThis.__字 = [];
      new MutationObserver(() => { if (!n.hidden) globalThis.__字.push(n.textContent); })
        .observe(n, { childList: true, characterData: true, subtree: true, attributes: true });
    });
    return 手;
  };
  const 押す = async (page, i) => {
    await page.evaluate(() => { globalThis.__字 = []; });
    await page.locator("#eras .era").nth(i + page.ずれ).click();
  };
  const 読む = (page) => page.evaluate(() => {
    const n = document.getElementById("eraNote"), c = document.querySelector('[data-layer="paint"]');
    const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
    let 塗り = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 0) 塗り++;
    return { 隠れ: n.hidden, 字: n.textContent, 全部: globalThis.__字, 塗り,
      凡例: document.getElementById("legend").checkVisibility(),
      失敗: KonjakuWords.photoSay("fail"), まだ: KonjakuWords.photoSay("late") };
  });
  const 字を待つ = (page, 語, label) => page.waitForFunction(
    (w) => { const n = document.getElementById("eraNote"); return !n.hidden && n.textContent.includes(w); },
    語, { timeout: 15000 }).catch(async () => {
    throw new Error(`${label}（⚠ いまの字「${(await 読む(page)).字}」）`); });
  const 出す = "空中写真 ";   // 名乗り（answer.js の photoNow）の頭。読めないときの字は「この年代の写真を」で始まる
  // 出せたら、断りを消す。どの年代かは、狭い幅は帯、広い幅は見出しが示す（写真は届いている）。
  const 出たのを待つ = (page, label) => page.waitForFunction(
    () => document.getElementById("eraNote").hidden && [...document.querySelectorAll('[data-layer="photo"] img')].some((i) => i.complete && i.naturalWidth),
    null, { timeout: 15000 }).catch(async () => { throw new Error(`${label}（⚠ いまの字「${(await 読む(page)).字}」）`); });
  const 出ている = (r) => r.隠れ && !r.字;
  const 足す = (name, check, viewport = SP) => CASES.push({ name, path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport, check });
  // 届き方ごとの字は test/unit/photo.test.mjs が見る。画面は狭い幅で通し、広い幅は「遅れて届くとき」だけ。
  const 両方の幅で = (name, check) => { 足す(name, check); 足す(`${name}（広い幅）`, check, PC); };

  足す("写真が 1 枚も届かないとき、出していると言わず、押し直せば取り直す", async (page) => {
    const 手 = await 開く(page);
    手.いま = 届かない;
    await 押す(page, 0);
    const 失敗 = (await 読む(page)).失敗;
    await 字を待つ(page, 失敗, "1 枚も届かないのに、読み込めなかったと言わない");
    // ⚠ **猶予（1.2 秒）を過ぎても、⚠ 「まだ」に戻らない**
    await page.waitForTimeout(1600);
    const r = await 読む(page);
    must(!r.全部.some((t) => t.includes(出す)), `1 枚も届いていないのに「出しています」と言った: ${r.全部.join(" → ")}`);
    must(r.字.includes(失敗), `失敗を観測したあとに、別の字になった: ${r.字}`);
    must(!/（undefined）|（）/.test(r.字), `知らない理由の欄が字に出ている: ${r.字}`);
    must(r.塗り === 0 && !r.凡例, `写真を選んでいるのに、色か凡例が出ている（塗り ${r.塗り} 画素・凡例 ${r.凡例}）`);
    手.いま = 届く;
    await 押す(page, 0);
    await 出たのを待つ(page, "同じ年代を押し直しても、取り直していない");
    return `「${r.字}」→ 押し直すと「${(await 読む(page)).字.slice(0, 24)}…」`;
  });

  足す("写真が一部だけ届いたときは、読めなかったと言わない（真ん中が欠けても）", async (page) => {
    const 手 = await 開く(page);
    const [lat, lon] = TOYOSU.slice(3).split(",").map(Number);
    const 真ん中 = await page.evaluate(([a, b]) => {
      const t = Konjaku.tileOf({ lon: b, lat: a }, Konjaku.landformTiles.FINE); return `${t.x}/${t.y}`; }, [lat, lon]);
    const 出た = [];
    for (const [i, 名, 届くか] of [[0, "真ん中だけ", (k) => k === 真ん中], [1, "真ん中以外", (k) => k !== 真ん中]]) {
      const 数 = { 届: 0, 欠: 0 };
      手.いま = (route, [, x, y]) => {
        const ok = 届くか(`${x}/${y}`); 数[ok ? "届" : "欠"]++;
        return ok ? 届く(route) : route.fulfill({ status: 404, body: "" });
      };
      await 押す(page, i);
      await 出たのを待つ(page, `${名}届いたのに、出していると言わない`);
      await page.waitForTimeout(1600);
      const r = await 読む(page);
      must(数.届 > 0 && 数.欠 > 0, `一部だけ届く形を作れていない（${JSON.stringify(数)}）`);
      must(出ている(r), `${名}届いたのに、あとから字が変わった: ${r.字}`);
      出た.push(`${名}（届いた ${数.届}・欠けた ${数.欠}）`);
    }
    return 出た.join(" ／ ");
  });

  両方の幅で("写真が遅れて届くとき、届くまでは出していると言わない", async (page) => {
    const 手 = await 開く(page);
    const 待ち = [];
    手.いま = (route) => { 待ち.push(route); };
    await 押す(page, 0);
    const 直後 = await 読む(page);
    must(直後.字 === "", `押した直後に、まだ分からない写真のことを言っている: ${直後.字}`);
    await 字を待つ(page, 直後.まだ, "猶予を過ぎても、まだ出ていないと言わない");
    const 前 = await 読む(page);
    must(!前.全部.some((t) => t.includes(出す) || t.includes(前.失敗)),
      `成否が分からないうちに言い切った: ${前.全部.join(" → ")}`);
    must(待ち.length > 0, "写真を 1 枚も止めていない（⚠ この検査が何も見ていない）");
    for (const r of 待ち) await 届く(r);
    await 出たのを待つ(page, "遅れて届いたのに、出していると言わない");
    return `「${前.字.slice(0, 20)}…」→ 届いたら「${(await 読む(page)).字 || "（断りが消える）"}」（止めた ${待ち.length} 枚）`;
  });

  足す("前の年代の遅れた成否が、いまの表示を変えない", async (page) => {
    const 手 = await 開く(page);
    const ids = await page.evaluate(() => [...document.querySelectorAll("#eras .era")].map((b) => b.dataset.era));
    let 待ち = [];
    // ⚠ **止める年代は、⚠ 毎回変える**（⚠ 一度届いた絵はブラウザが持っていて、⚠ 取りに行かない）
    const 前を止める = (i, 次) => { 待ち = []; 手.いま = (route, [id]) => id === ids[i + page.ずれ] ? void 待ち.push(route) : 次(route); };
    const 放す = async (どう) => {
      must(待ち.length > 0, "前の年代を 1 枚も止めていない（⚠ この検査が何も見ていない）");
      for (const r of 待ち) await どう(r).catch(() => {});
      await page.waitForTimeout(500);
    };
    // ① 前が遅れて届く ／ いまは失敗
    前を止める(0, 届かない);
    await 押す(page, 0); await 押す(page, 1);
    const 失敗 = (await 読む(page)).失敗;
    await 字を待つ(page, 失敗, "いまの年代の失敗を言わない");
    await 放す(届く);
    let r = await 読む(page);
    must(r.字.includes(失敗) && !r.全部.some((t) => t.includes(出す)), `前の年代が届いて、いまの字が変わった: ${r.字}`);
    // ② 前が遅れて失敗する ／ いまは届いている
    前を止める(2, 届く);
    await 押す(page, 2); await 押す(page, 3);
    await 出たのを待つ(page, "いまの年代が届いたのに言わない");
    await 放す(届かない);
    r = await 読む(page);
    must(出ている(r), `前の年代の失敗で、いまの字が変わった: ${r.字}`);
    // ③ 地図に戻したあとに届く（⚠ 猶予の時計も一緒に止まること）
    前を止める(4, 届く);
    await 押す(page, 4);
    await 写真をやめる(page);
    await 放す(届く);
    await page.waitForTimeout(1300);
    r = await 読む(page);
    must(r.隠れ && r.塗り === 0 && !r.凡例, `地図に戻したのに、前の年代が表示を変えた（${JSON.stringify({ ...r, 全部: 0 })}）`);
    return "届く・失敗・地図に戻す の 3 通りとも、いまの表示のまま";   // 動かしても写真のまま（別の検査が見る）
  });

  // ⚠ **一部の年代だけ読めないことを、⚠ 年代の並びのすぐ隣で言う**（2026-12-29）。
  //   ⚠ **前は、⚠ 読めた年代だけを黙って並べていた**（⚠ 残っていないのと見分けられない。掟 §1）。
  const 読めない年代 = ["ort_USA10", "gazo1"];
  const 確認か = (route) => route.request().resourceType() === "fetch";
  const 断りを読む = (page) => page.evaluate(() => {
    const 箱 = (id) => document.getElementById(id).getBoundingClientRect();
    const m = document.getElementById("erasMiss"), 断り = 箱("erasMiss");
    return { 出る: m.checkVisibility(), 字: m.textContent, 高: 断り.height,
      切れない: m.scrollWidth <= m.clientWidth + 1 && m.scrollHeight <= m.clientHeight + 1 && 断り.bottom <= (getComputedStyle(document.getElementById("modes")).position === "fixed" ? 箱("modes").top : innerHeight),   // 狭い幅は、保存の隣なので折り返してよい
      一行: 断り.height < parseFloat(getComputedStyle(m).lineHeight) * 1.5,
      見出し: document.getElementById("gloss").textContent, チップ: document.querySelectorAll("#eras .era").length,
      並び: innerWidth >= 700 ? 断り.bottom <= 箱("eras").top : 箱("eras").bottom <= 断り.top,   // 狭い幅は、帯の下
      根拠の中: !!m.closest("#why"),
      横あふれ: document.documentElement.scrollWidth - document.documentElement.clientWidth };
  });
  for (const [名, 塞ぐ, 確かめる] of [
    ["一部の年代だけ読めないとき、年代の並びのすぐ隣で数を言う", 読めない年代, async (page) => {
      for (const width of [320, 360, 390, 430, 1280]) {
        await page.setViewportSize({ width, height: 800 });
        await page.waitForTimeout(150);
        await 写真へ(page);                 // ⚠ 幅を変えると、⚠ 畳み直される
        const r = await 断りを読む(page);
        must(r.出る && r.字 === "ほかの 2 年代は、うまく読み込めませんでした", `幅 ${width}: 読めない年代があると言っていない: ${JSON.stringify(r)}`);
        must(r.チップ === 5, `幅 ${width}: 読めた年代の数が合わない: ${r.見出し}・${r.チップ}`);
        must(r.並び && !r.根拠の中, `幅 ${width}: 断りが、決めた場所（広い幅は年代の上、狭い幅は帯の下）に無い`);
        must((r.一行 || (width < 700 && r.切れない)) && r.横あふれ <= 0, `幅 ${width}: 断りが 1 行に収まっていないか、折り返さずに切れている（高さ ${r.高}px・横あふれ ${r.横あふれ}px）`);
      }
    }],
    ["年代を全部読めたとき、断りの場所を取らない", [], async (page) => {
      const r = await 断りを読む(page);
      must(!r.出る && r.高 === 0 && r.チップ === 7, `全部読めたのに、断りが場所を取っている: ${JSON.stringify(r)}`);
    }],
  ]) CASES.push({ name: `地図の空中写真: ${名}`, path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport: SP,
    setup: (page) => page.route(写真か, (route) =>
      確認か(route) && 塞ぐ.includes(番地(route.request().url())[0]) ? route.abort() : route.fallback()),
    async check(page) {
      await waitAnswer(page); await waitEras(page); await 写真へ(page);
      await 確かめる(page);
      const r = await 断りを読む(page);
      return `${r.見出し}・断り「${r.字 || "（なし）"}」`;
    } });

  足す("地図の空中写真: 場所を変えたら、前の場所の断りが残らず、遅れても戻らない", async (page) => {
    // ⚠ **隣のタイルまで動かす**（⚠ 同じタイルだと、⚠ 前の場所の取得と 1 本にまとまる）。
    const 元 = await page.evaluate(([lat, lon]) => String(Konjaku.tileOf({ lon, lat }, 16).x),
      TOYOSU.slice(3).split(",").map(Number));
    const 待ち = [];
    let 止める = false;
    await page.route(写真か, (route) => {
      const [id, x] = 番地(route.request().url());
      if (!確認か(route)) return route.fallback();
      if (x !== 元) return 届く(route);
      if (!読めない年代.includes(id)) return route.fallback();
      return 止める ? void 待ち.push(route) : route.abort();
    });
    const 動かす = async () => {
      const y = await page.evaluate(() => Math.round((document.getElementById("bar").getBoundingClientRect().bottom
        + document.getElementById("card").getBoundingClientRect().top) / 2));
      await page.mouse.move(100, y); await page.mouse.down();
      await page.mouse.move(260, y, { steps: 6 }); await page.mouse.up();
      await 待つ(page, () => document.querySelectorAll("#eras .era").length === 7, "動かした先の 7 年代");
      await 写真へ(page);
    };
    const 断りなし = async (いつ) => {
      const r = await 断りを読む(page);
      must(!r.出る && r.チップ === 7, `${いつ}、前の場所の断りが出ている: ${JSON.stringify(r)}`);
    };
    // ① 断りが出たあとに動かす
    await page.reload({ waitUntil: "domcontentloaded" });
    await waitAnswer(page); await waitEras(page); await 写真へ(page);
    must((await 断りを読む(page)).出る, "前の場所で断りが出ていない（⚠ この検査が何も見ていない）");
    await 動かす();
    await 断りなし("動かしたあとに");
    // ② 前の場所の確認が、⚠ 動かしたあとに失敗する
    止める = true;
    await page.goto(`${NEXT_BASE}/?${TOYOSU}`, { waitUntil: "domcontentloaded" });
    await waitAnswer(page);
    for (let i = 0; i < 50 && 待ち.length < 2; i++) await page.waitForTimeout(100);
    must(待ち.length === 2, `前の場所の確認を 2 本止められていない: ${待ち.length}`);
    await 動かす();
    for (const r of 待ち) await r.abort().catch(() => {});
    await page.waitForTimeout(600);
    await 断りなし("遅れて失敗したあとに");
    return "動かしたあと・遅れて失敗したあとの、どちらも残らない";
  });
}

// ---- 下の帯の席を出し入れする決まり（public/mode-bar.js） ----
//   席はまだ 2 つなので、4 つ並べた作りもので見る。押しは本物（指の位置で押す）。
//   時計は止めて、こちらで進める。本物の時計だと、混んだ機械で 2 秒や 300ms の境目をまたいでしまう。
{
  const 並べる = (page) => page.evaluate(() => {
    document.getElementById("試し")?.remove();
    const el = document.createElement("div");
    el.id = "試し";
    el.style.cssText = "position:fixed;left:0;top:0;width:400px;height:60px;display:flex;z-index:999;background:#fff";
    el.innerHTML = ["map", "land", "meiji", "photo"].map((m) => `<button data-mode="${m}" style="flex:1">${m}</button>`).join("");
    document.body.append(el);
    for (const b of el.children) new MutationObserver(() => { b.style.display = b.hidden ? "none" : ""; }).observe(b, { attributes: true });
    const 記 = window.記 = [];
    window.帯 = KonjakuModeBar.作る(el, { 押した: (m, s) => 記.push(`${m}:${s?.state ?? "-"}`), 無かった: (m) => { 記.push(`無かった:${m}`); 帯.選ぶ("map"); } });
    window.言う = (o) => 帯.伝える(Object.fromEntries(["map", "land", "meiji", "photo"].map((m) => [m, { state: m === "map" ? "ok" : o[m] ?? "pending" }])));
    帯.選ぶ("map"); 帯.始める();
  });
  const 席 = (page) => page.evaluate(() => [...document.querySelectorAll("#試し button")].filter((b) => !b.hidden).map((b) => b.dataset.mode).join());
  const 記 = (page) => page.evaluate(() => window.記.splice(0).join());
  const 押す = (page, x) => page.mouse.click(x, 30);
  const 言う = (page, o) => page.evaluate((o) => window.言う(o), o);
  const 全部 = "map,land,meiji,photo";
  const 進む = (page, ms) => page.clock.runFor(ms);
  const 場合 = {
    "全部分かったら、無いものだけを 1 回で外す。読めないものは残す": async (page) => {
      await 言う(page, { land: "ok", photo: "absent" });
      must(await 席(page) === 全部, "そろう前に詰めた");
      await 言う(page, { land: "ok", meiji: "unreachable", photo: "absent" });
      must(await 席(page) === "map,land,meiji", `無いものだけが外れていない: ${await 席(page)}`);
      await 言う(page, { land: "absent", meiji: "unreachable", photo: "absent" });
      must(await 席(page) === "map,land,meiji", "同じ場所で 2 回詰めた");
    },
    "いつまでも返らないものがあっても、2 秒で、無いと分かった分だけ外す": async (page) => {
      await 言う(page, { land: "ok", photo: "absent" });
      await 進む(page, 1990);
      must(await 席(page) === 全部, "2 秒を待たずに詰めた");
      await 進む(page, 20);
      must(await 席(page) === "map,land,meiji", `2 秒たっても、分かった分が外れない: ${await 席(page)}`);
    },
    "2 秒のあとに無いと分かったら、席は残し、押したときに言えるようにする": async (page) => {
      await 進む(page, 2200);
      await 言う(page, { land: "ok", meiji: "absent", photo: "ok" });
      must(await 席(page) === 全部, "2 秒のあとに席が動いた");
      await 押す(page, 250);
      must(await 記(page) === "meiji:absent", "無いと分かった席を押しても、無いと伝わらない");
    },
    "詰める前に別の場所を選んだら、前の場所の「無い」で詰めない": async (page) => {
      await 言う(page, { land: "ok", photo: "absent" });
      await 進む(page, 1000);
      await page.evaluate(() => 帯.始める());
      await 進む(page, 1300);
      must(await 席(page) === 全部, "前の場所の期限か結果で詰めた");
    },
    "選んでいた見かたが無かったら、「地図」へ移ると伝える（2 秒のあとでも）": async (page) => {
      await page.evaluate(() => 帯.選ぶ("photo"));
      await 言う(page, { land: "ok", meiji: "ok", photo: "absent" });
      must(await 記(page) === "無かった:photo", "選んでいたものが外れたのに、伝わらない");
      await page.evaluate(() => { 帯.選ぶ("photo"); 帯.始める(); });
      await 進む(page, 2200);
      await 言う(page, { land: "ok", meiji: "ok", photo: "absent" });
      must(await 記(page) === "無かった:photo" && await 席(page) === 全部, "2 秒のあとに分かったとき、移らないか、席が動いた");
    },
    "並びが変わってから 300ms は、押しを受けない": async (page) => {
      await 進む(page, 350);
      await 言う(page, { land: "absent", meiji: "ok", photo: "ok" });
      await 進む(page, 290);
      await 押す(page, 200);
      must(await 記(page) === "", "並びが変わった直後の押しで、別の席が開いた");
      await 進む(page, 20);
      await 押す(page, 200);
      must(await 記(page) === "meiji:ok", "300ms を過ぎても押せない");
    },
    "指が触れている間は詰めず、触れた席として受けてから詰める": async (page) => {
      await 進む(page, 350);
      await page.mouse.move(250, 30); await page.mouse.down();
      await 言う(page, { land: "absent", meiji: "ok", photo: "ok" });
      must(await 席(page) === 全部, "指が触れているのに詰めた");
      await page.mouse.up();
      must(await 記(page) === "meiji:ok", "触れた席で受けていない");
      must(await 席(page) === "map,meiji,photo", "離しても詰めない");
    },
    "キーボードは、残る席に居れば、並びが変わった直後でも効く": async (page) => {
      await page.focus('#試し [data-mode="meiji"]');
      await 言う(page, { land: "absent", meiji: "ok", photo: "ok" });
      await page.keyboard.press("Enter");
      must(await 記(page) === "meiji:ok", "残った席の Enter が効かない");
    },
    "キーボードで居た席が無くなったら、「地図」へ移し、その 300ms は Enter も受けない": async (page) => {
      await page.focus('#試し [data-mode="photo"]');
      await 言う(page, { land: "ok", meiji: "ok", photo: "absent" });
      must(await page.evaluate(() => document.activeElement.dataset.mode) === "map", "居た席が消えて、行き先が無くなった");
      await page.keyboard.press("Enter");
      must(await 記(page) === "", "押そうとしたものと違う席が開いた");
      await 進む(page, 350);
      await page.keyboard.press("Enter");
      must(await 記(page) === "map:ok", "300ms を過ぎても Enter が効かない");
    },
  };
  CASES.push({
    name: "下の帯の席は、決めた 9 つの場合どおりに出し入れされる", path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport: SP,
    async check(page) {
      const 違う = [];
      await page.clock.install(); await page.clock.pauseAt(Date.now() + 60000);
      for (const [名, 見る] of Object.entries(場合)) {
        await 並べる(page);
        try { await 見る(page); } catch (e) { 違う.push(`${名}: ${e.message}`); }
      }
      must(!違う.length, 違う.join(" ／ "));
      return `${Object.keys(場合).length} 通りとも`;
    },
  });
}

// ---- 狭い幅の地図: 地図だけ → 答えの段 → くわしい説明・下の帯 ----
const 地図の状態 = (page) => page.evaluate(() => {
  const 出す = (id) => !!document.getElementById(id)?.checkVisibility(), a = document.getElementById("app").dataset;
  return { 高さ: a.tall, 見る: a.mode, 板: 出す("card"), 保存: 出す("save"), 続き: 出す("deepLink"), 凡例: 出す("legend"),
    一行: 出す("say") ? document.getElementById("say").textContent : "", 読み上げ: document.getElementById("voice").textContent,
    席: [...document.querySelectorAll("#modes .tabs__item")].filter((b) => b.checkVisibility()).map((b) => b.dataset.mode).join() };
});
CASES.push({
  name: "狭い幅の地図は「地図だけ」で始まり、場所を選ぶと答えの段、段を押すと説明が上がり、段・×・Esc で下りる",
  path: "/", origin: NEXT_BASE, viewport: SP,
  async check(page) {
    await waitAnswer(page);
    const 案内 = await page.evaluate(() => KonjakuAnswer.MAP.案内);
    const 初 = await 地図の状態(page);
    must(初.高さ === "map" && !初.板 && 初.一行 === 案内, `初めの画面が「地図だけ＋案内 1 行」でない: ${JSON.stringify(初)}`);
    must(初.席 === "map,land,meiji,photo,near", `下の帯の席が違う: ${初.席}`);
    // 案内は、地図への押しを止めない。1 度動かしたら消える
    must(await page.evaluate(() => { const r = document.getElementById("say").getBoundingClientRect();
      return !!document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)?.closest("#map"); }), "案内の 1 行が、地図への押しを止めている");
    await 地図で選ぶ(page);
    const 動 = await 地図の状態(page);
    must(動.高さ === "map" && !動.一行, `引いただけで高さが変わったか、案内が残っている: ${JSON.stringify(動)}`);
    must(動.読み上げ.length > 2, "場所を選んでも、読み上げに答えが流れない");
    await page.mouse.click(120, 330);   // 地図の別の所を叩く
    const 叩 = await 地図の状態(page);
    must(叩.高さ === "hint" && 叩.板, "地図を叩いても、答えの板が出ない");
    await 答えが追いつく(page); await waitAnswer(page);
    must(!叩.続き, "場所を選んだだけで、くわしい説明まで上がった");
    const 段 = page.locator("#tall");
    for (const [名, 下ろす] of [["段をもう 1 回", () => 段.click()], ["×", () => page.click("#close")], ["Esc", () => page.keyboard.press("Escape")]]) {
      await 段.focus(); await page.keyboard.press("Enter");   // キーボードだけでも上げられる
      must((await 地図の状態(page)).続き && await 段.getAttribute("aria-expanded") === "true", `${名}: 段を押しても、説明が上がらない`);
      await 下ろす();
      const 後 = await 地図の状態(page);
      must(後.高さ === "hint" && 後.保存 && await 段.getAttribute("aria-expanded") === "false", `${名}で、答えの段に戻らない: ${JSON.stringify(後)}`);
      must(await page.evaluate(() => document.activeElement?.id) === "tall", `${名}: 下ろしたあと、キーボードの行き先が無い`);
    }
    // 見かたを替えても、高さはそのまま。成り立ちの答えは、いまの地形だけを言う
    await 成り立ちへ(page);
    const 成 = await 地図の状態(page);
    must(成.高さ === "hint" && 成.見る === "land", `見かたを替えたら高さが変わった: ${JSON.stringify(成)}`);
    must(!/でした$/.test(await page.locator("#gloss").textContent()), "「成り立ち」の見出しが、明治期の答えのまま");
    return "地図だけ → 答えの段 ⇄ くわしい説明（段・×・Esc）";
  },
});
CASES.push({
  name: "地形の地図が無い所では、「成り立ち」の席を外し、選んでいたら「地図」へ移って 1 行で言う",
  path: "/", origin: NEXT_BASE, viewport: SP,
  setup: async (page) => {
    page.無い = false;
    await page.route("**/*.geojson", (r) => (page.無い ? r.fulfill({ status: 404, body: "" }) : r.fallback()));
    await page.addInitScript(() => Object.defineProperty(navigator, "geolocation", { configurable: true,
      value: { getCurrentPosition: (ok) => ok({ coords: { latitude: 35.6536, longitude: 139.9021 } }) } }));
  },
  async check(page) {
    await waitAnswer(page); await waitEras(page);
    await 成り立ちへ(page);
    page.無い = true;
    await page.click("#here");
    await page.waitForFunction(() => document.querySelector('.tabs__item[data-mode="land"]').hidden, null, { timeout: 15000 })
      .catch(() => { throw new Error("地形の地図が無いのに、「成り立ち」の席が残っている"); });
    const r = await 地図の状態(page);
    const 字 = await page.evaluate(() => KonjakuAnswer.MAP.地形が無い);
    // 境目が無いとは言えないので、「近く」は残る（near.js）
    must(r.席 === "map,meiji,photo,near" && r.見る === "map", `「地図」へ移っていない: ${JSON.stringify(r)}`);
    must(r.一行 === 字 && r.読み上げ === 字, `無いことを 1 行で言っていない: ${JSON.stringify(r)}`);
    return `席 ${r.席}・「${r.一行}」`;
  },
});
CASES.push({
  // 前の場所の結果が遅れて届いても、いまの場所の見かたに混ぜない（top.js の ask の「入れる」）。
  name: "場所を変えたあとに、前の場所の結果が遅れて届いても、見かたに混ざらない",
  path: "/", origin: NEXT_BASE, viewport: SP,
  setup: async (page) => {
    page.止める = true; page.待ち = [];
    await page.route("**/*.geojson", (r) => (page.止める ? void page.待ち.push(r) : r.fallback()));
    await page.addInitScript(() => Object.defineProperty(navigator, "geolocation", { configurable: true,
      value: { getCurrentPosition: (ok) => ok({ coords: { latitude: 35.6536, longitude: 139.9021 } }) } }));
  },
  async check(page) {
    for (let i = 0; i < 50 && !page.待ち.length; i++) await page.waitForTimeout(100);
    must(page.待ち.length > 0, "前の場所の地形を止められていない（この検査が何も見ていない）");
    page.止める = false;
    await page.click("#here");
    await waitAnswer(page); await 答えが追いつく(page);
    await 成り立ちへ(page);
    // 前の場所は、地形の地図が無かった、と遅れて届く。詳しい版と広い版の 2 段とも、無いと返す
    page.止める = true;
    let 放した = 0;
    for (let 回 = 0; 回 < 100 && 放した < 2; 回++) {
      const 束 = page.待ち.splice(0);
      for (const r of 束) await r.fulfill({ status: 404, body: "" }).catch(() => {});
      if (束.length) 放した++;
      await page.waitForTimeout(100);
    }
    must(放した === 2, `前の場所の 2 段を、無いと返せていない（${放した} 段。この検査が何も見ていない）`);
    await page.waitForTimeout(300);
    const r = await 地図の状態(page);
    must(r.見る === "land" && r.席 === "map,land,meiji,photo,near" && !r.一行,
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
    page.待ち = [];
    await page.route("**/*.geojson", (r) => void page.待ち.push(r));
    await page.addInitScript(() => { const 元 = globalThis.setTimeout;
      globalThis.setTimeout = (f, ms, ...a) => (ms === 350 ? 0 : 元(f, ms, ...a)); });
  },
  async check(page) {
    for (let i = 0; i < 100 && !page.待ち.length; i++) await page.waitForTimeout(50);
    must(page.待ち.length > 0, "地形の返事を止められていない（この検査が何も見ていない）");
    await page.mouse.click(100, 250);
    let 段 = 0;
    for (let i = 0; i < 40 && 段 < 2; i++) {
      const 束 = page.待ち.splice(0); for (const r of 束) await r.fulfill({ status: 404, body: "" }).catch(() => {});
      if (束.length) 段++;
      await page.waitForTimeout(50);
    }
    must(段 === 2, `前の場所の 2 段を、返せていない（${段} 段。この検査が何も見ていない）`);
    await page.waitForTimeout(300);
    const r = await page.evaluate(() => ({ 字: document.getElementById("gloss").textContent, 途中: KonjakuAnswer.MAP.途中, 保存: document.getElementById("save").checkVisibility() }));
    must(r.字 === r.途中, `選び直したのに、前の場所の答えが出た: ${JSON.stringify(r)}`);
    // 待つあいだも保存できる。残るのは、選び直した場所
    must(r.保存, "答えを待つあいだに、保存が出ない");
    await page.locator("#save").click(); await waitForWrite(page);
    const [kept] = await page.evaluate(() => KonjakuSaved.load(localStorage).list), here = await 印の下(page);
    must(同じ所(kept, here) && !kept.value, `選び直した場所でなく、前の場所か前の答えが残った: ${JSON.stringify(kept)}`);
    return `「${r.字}」のまま`;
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
    await 数まで(page, () => page.held, 1);
    must(page.held > 0, "前の場所の返事を止められていない（この検査が何も見ていない）");
    await page.mouse.move(280, 220); await page.mouse.down();
    await page.mouse.move(130, 170, { steps: 6 }); await page.mouse.up();
    must(await page.evaluate(() => !!globalThis.startAsking), "引いても、場所が替わっていない（この検査が何も見ていない）");
    page.release();
    await 待つ(page, () => !document.getElementById("tall").hidden, "前の場所の答え");
    const read = () => page.evaluate(() => ({ tall: document.getElementById("app").dataset.tall, gloss: document.getElementById("gloss").textContent, waiting: KonjakuAnswer.MAP.途中 }));
    const before = await read();
    must(before.tall === "map" && before.gloss !== before.waiting, `前の場所の答えが届いた「地図だけ」になっていない（この検査が何も見ていない）: ${JSON.stringify(before)}`);
    await 上げる(page);
    const raised = await read();
    must(raised.gloss === raised.waiting, `前の場所の答えが、いまの場所のものとして出た: ${JSON.stringify(raised)}`);
    await page.evaluate(() => globalThis.startAsking());
    await waitAnswer(page); await 答えが追いつく(page);
    return `「${raised.gloss}」のあと「${(await read()).gloss}」`;
  },
});
CASES.push({
  name: "答えが出たあと「地図だけ」のまま別の場所を押すと、前の場所の答えが段に出ず、保存は押した場所のもの",
  path: "/", origin: NEXT_BASE, viewport: { width: 390, height: 664 },
  setup: async (page) => { page.止める = false; page.待ち = [];
    await page.route("**/*.geojson", (r) => (page.止める ? void page.待ち.push(r) : r.fallback())); },
  async check(page) {
    await waitAnswer(page);
    const 見る = () => page.evaluate(() => ({ 高さ: document.getElementById("app").dataset.tall, 字: document.getElementById("gloss").textContent, 途中: KonjakuAnswer.MAP.途中,
      段: document.getElementById("card").innerText, 保存: document.getElementById("save").checkVisibility() }));
    const 前 = await 見る();
    must(前.高さ === "map" && 前.字 !== 前.途中, `答えが出た「地図だけ」になっていない（この検査が何も見ていない）: ${JSON.stringify(前)}`);
    page.止める = true;
    await page.evaluate(() => sessionStorage.clear());   // さっき調べた控えを使わせない
    // 押した、その描画のうちに見る。あとで直っても、一度出たら前の場所の答えを読ませている
    await page.evaluate(() => { const n = document.getElementById("app"), 控 = [];
      new MutationObserver(() => 控.push([n.dataset.tall, document.getElementById("gloss").textContent, document.getElementById("save").checkVisibility()])).observe(n, { attributes: true, attributeFilter: ["data-tall"] });
      globalThis.__控 = 控; });
    await page.mouse.click(100, 250);
    const 後 = await 見る(), 控 = await page.evaluate(() => globalThis.__控);
    must(後.高さ === "hint" && 控.length > 0, `段が出ていない（この検査が何も見ていない）: ${JSON.stringify(後)}`);
    must(後.字 === 後.途中 && 後.保存 && !後.段.includes(前.字), `押した直後の段に、前の場所の答えが出たか、保存が出ない: ${JSON.stringify(後)}`);
    must(控.every(([, 字]) => 字 === 後.途中), `一度、前の場所の答えが出た: ${JSON.stringify(控)}`);
    return `「${前.字}」のあと、別の場所を押すと「${後.字}」`;
  },
});
// 保存した直後の 1 行は、見かたを替えたら消す。残すと、いちばん小さい画面で答えの段が帯の下へ押し出される。
CASES.push({
  name: "保存した直後に見かたを替えると、1 行が消えて、出典と保存が押せる（320×568・字 200%）",
  path: "/about", origin: NEXT_BASE, viewport: SP,
  check: () => 字を替えて(2, { width: 320, height: 568 }, async (page) => {
    await page.goto(`${NEXT_BASE}/?${KASUKABE}`, { waitUntil: "domcontentloaded" });
    await waitAnswer(page); await waitEras(page);
    const 出た = [];
    for (const [m, 名] of [["land", "成り立ち"], ["meiji", "明治期"], ["photo", "写真"], ["near", "近く"]]) {
      await 席を押す(page, "map", "地図");
      const press = () => page.evaluate(() => document.getElementById("save").click()).then(() => waitForWrite(page));
      if (await page.evaluate(() => document.getElementById("save").getAttribute("aria-pressed") === "true")) await press();
      await press();
      const 言 = await page.locator("#did").innerText();
      must(/保存しました/.test(言), `保存した直後の 1 行が出ていない（この検査が何も見ていない）: ${言}`);
      await 席を押す(page, m, 名);
      await page.waitForTimeout(400);
      const r = await page.evaluate(() => ({ 行: document.getElementById("did").innerText, 悪い: [".attrib__btn", "#save"].filter((s) => { const e = document.querySelector(s), b = e.getBoundingClientRect();
        return !e.contains(document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2)); }) }));
      must(!r.行 && !r.悪い.length, `「${名}」へ替えたあと: 1 行「${r.行}」・押せない ${r.悪い}`);
      出た.push(名);
    }
    // 外したときの「元に戻す」は、替えても残す
    await page.evaluate(() => document.getElementById("save").click()); await waitForWrite(page);
    await 席を押す(page, "map", "地図");
    must(await page.locator("#did button").count() === 1, "見かたを替えたら、「元に戻す」が消えた");
    return `${出た.join("・")} のどれへ替えても押せる`;
  }),
});
for (const height of [568, 640]) CASES.push({
  name: `保存した直後の 1 行が、「ここ」の印に掛からない（320×${height}・字 200%）`,
  path: "/about", origin: NEXT_BASE, viewport: SP,
  check: () => 字を替えて(2, { width: 320, height }, async (page) => {
    await page.goto(`${NEXT_BASE}/?${KASUKABE}`, { waitUntil: "domcontentloaded" });
    await waitAnswer(page); await waitEras(page);
    const gaps = [];
    const readLayout = () => page.evaluate(() => ({ bar: getComputedStyle(document.getElementById("bar")).visibility, card: Math.round(document.getElementById("card").getBoundingClientRect().top) }));
    const before = JSON.stringify(await readLayout());
    for (const [m, modeName] of [["map", "地図"], ["land", "成り立ち"], ["meiji", "明治期"], ["photo", "写真"], ["near", "近く"]]) {
      await 席を押す(page, m, modeName); await page.waitForTimeout(400);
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
    await 席を押す(page, "map", "地図"); await page.waitForTimeout(400);
    const after = JSON.stringify(await readLayout());
    must(before.includes('"visible"') && after === before, `1 行が消えても、検索欄か答えの段が元に戻らない: ${before} → ${after}`);
    return `印の下の空き: ${gaps.join("・")}`;
  }),
});
// 5 つ並ぶのがいちばん狭い。字は、席の中に全部入る（2 行になるのはよい）。
for (const [幅, 倍] of [[320, 1], [390, 1], [320, 2], [390, 2]]) CASES.push({
  name: `下の帯の 5 つの席は、字が切れず、44px を割らない（${幅}px・字 ${倍 * 100}%）`,
  path: "/about", origin: NEXT_BASE, viewport: SP,
  check: () => 字を替えて(倍, { width: 幅, height: 664 }, async (page) => {
    await page.goto(`${NEXT_BASE}/`, { waitUntil: "domcontentloaded" });
    const r = await page.evaluate(() => [...document.querySelectorAll("#modes [data-mode]")].filter((b) => b.checkVisibility()).map((b) => {
      const 席 = b.getBoundingClientRect(), s = b.querySelector("span"), q = document.createRange(); q.selectNodeContents(s);
      const 字 = q.getBoundingClientRect(), 印 = b.querySelector("svg").getBoundingClientRect();
      return { 名: s.textContent, 幅: 席.width, 高: 席.height, 入る: 字.left >= 席.left && 字.right <= 席.right && 印.top >= 席.top && 字.bottom <= Math.min(席.bottom, innerHeight) && 印.bottom <= 字.top + 1,
        大きさ: parseFloat(getComputedStyle(s).fontSize) };
    }));
    must(r.map((x) => x.名).join() === "地図,成り立ち,明治期,写真,近く", `席が違う: ${r.map((x) => x.名)}`);
    must(r.every((x) => x.大きさ >= 11 * 倍 - .1), "字が、端末の大きさに合わせて大きくなっていない（この検査が何も見ていない）");
    const 悪い = r.filter((x) => !x.入る || x.幅 < 44 || x.高 < 44);
    must(!悪い.length, `切れるか、44px を割る: ${JSON.stringify(悪い)}`);
    must(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "横にはみ出している");
    return `1 つ ${Math.min(...r.map((x) => x.幅)).toFixed()}×${Math.min(...r.map((x) => x.高)).toFixed()}px`;
  }),
});
// 調べている最中に答えの段を出しても、いまの場所の答えは捨てない。
//   捨てると、場所が動いていないので調べ直すものが無く、「調べています」のまま止まる。
for (const [名, ll, 手] of [
  ["「ここ」の印を指で押す", "", (page) => 印を押す(page)],
  ["「ここ」の印で Enter", "", async (page) => { await page.focus("#pin"); await page.keyboard.press("Enter"); }],
  ["段を出してから、見かたを替える", "", async (page) => { await 印を押す(page); await 成り立ちへ(page); }],
  ["段を出してから、「近く」へ替えて戻す", "", async (page) => { await 印を押す(page); await 席を押す(page, "near", "近く"); await 席を押す(page, "map", "地図"); }],
  ["幅を広げて戻してから、印を押す", "", async (page) => { await page.setViewportSize(PC); await page.setViewportSize({ width: 390, height: 664 }); await 印を押す(page); }],
  ["共有リンクで、答えの段から始まる", `?${KASUKABE}`, async () => {}],
  ["共有リンクで開いて、読み直す", `?${KASUKABE}`, async (page) => { await page.reload({ waitUntil: "domcontentloaded" }); }],
]) CASES.push({
  name: `調べている最中でも、答えが出るまで止まらない（${名}）`,
  path: `/${ll}`, origin: NEXT_BASE, viewport: { width: 390, height: 664 },
  setup: async (page) => {
    page.止める = true; page.待ち = [];
    await page.route("**/*.geojson", (r) => (page.止める ? void page.待ち.push(r) : r.fallback()));
  },
  async check(page) {
    const 止まる = async () => { for (let i = 0; i < 100 && !page.待ち.length; i++) await page.waitForTimeout(50);
      must(page.待ち.length > 0, "地形の返事を止められていない（この検査が何も見ていない）"); };
    await 止まる();
    await 手(page);
    await 止まる();
    const 途 = await page.evaluate(() => ({ 高さ: document.getElementById("app").dataset.tall, 字: document.getElementById("gloss").textContent, 途中: KonjakuAnswer.MAP.途中 }));
    must(途.高さ === "hint" && 途.字 === 途.途中, `調べている途中の段になっていない（この検査が何も見ていない）: ${JSON.stringify(途)}`);
    page.止める = false;
    for (const r of page.待ち.splice(0)) await r.fallback().catch(() => {});
    await page.waitForFunction(() => document.getElementById("save").checkVisibility() && document.getElementById("gloss").textContent !== KonjakuAnswer.MAP.途中, null, { timeout: 15000 })
      .catch(async () => { throw new Error(`返事が届いたのに、答えと保存が出ない: ${JSON.stringify(await 地図の状態(page))}`); });
    await page.locator("#tall").click();
    must(await page.locator("#deepLink").isVisible(), "説明が上がらない");
    return await page.locator("#gloss").textContent();
  },
});
// ---- 狭い幅の「写真」と「明治期」 ----
//   年代の在る・無いは、確かめる要求（fetch）だけを作り替えて作る。絵は本物。
{
  const 動く = (page) => page.addInitScript(() => Object.defineProperty(navigator, "geolocation", { configurable: true,
    value: { getCurrentPosition: (ok) => ok({ coords: { latitude: 35.6536, longitude: 139.9021 } }) } }));
  const 写真か = (u) => /\/xyz\/(ort_|gazo)/.test(u.href), 確認か = (r) => r.request().resourceType() === "fetch";
  //   新しい場所の年代が並び直すのは、答えのあと。前の帯に印を付け、並び直したことを 新しい帯 で待つ
  const 移る = async (page) => { await page.evaluate(() => { sessionStorage.clear(); for (const b of document.querySelectorAll("#eras .era")) b.dataset.前 = "1"; }); await page.click("#here"); await 答えが追いつく(page); };
  const いま = (page) => page.evaluate(() => ({
    押: [...document.querySelectorAll('#eras .era[aria-pressed="true"]')].map((b) => b.dataset.era).join(),
    並: [...document.querySelectorAll("#eras .era")].map((b) => b.dataset.era),
    絵: [...new Set([...document.querySelectorAll('[data-layer="photo"] img')].map((i) => i.src.match(/xyz\/([^/]+)/)[1]))].join(),
    言: document.getElementById("voice").textContent,
    答え: ["gloss", "sub", "glossSrc", "glossNote"].filter((id) => document.getElementById(id).checkVisibility()).join(),
    保存: document.getElementById("save").checkVisibility() }));
  const 新しい帯 = (page) => 待つ(page, () => document.querySelector("#eras .era") && !document.querySelector("#eras .era[data-前]"), "動かした先の年代");
  const 年代になる = async (page, id, 何) => { await 新しい帯(page); await page.waitForFunction((i) => document.querySelector('#eras .era[aria-pressed="true"]')?.dataset.era === i
      && document.querySelector('[data-layer="photo"] img')?.src.includes(`/${i}/`), id, { timeout: 15000 })
    .catch(async () => { throw new Error(`${何}: ${JSON.stringify(await いま(page))}`); }); };

  CASES.push({
    name: "狭い幅の「写真」: 場所を替えても同じ年代、無ければいちばん古い年代を出し、読み上げで年代が分かる",
    path: "/", origin: NEXT_BASE, viewport: SP,
    async setup(page) {
      page.無い = []; await 動く(page);
      await page.route(写真か, (r) => 確認か(r) && page.無い.some((id) => r.request().url().includes(`/${id}/`)) ? r.fulfill({ status: 404, body: "" }) : r.fallback());
    },
    async check(page) {
      await waitAnswer(page); await waitEras(page); await 写真へ(page);   // 「地図だけ」のまま選んでも、年代は出る
      const 初 = await いま(page);
      must(初.押 === 初.並[0] && 初.絵 === 初.並[0] && !初.保存 && !初.答え, `場所を選ぶ前の「写真」が、いちばん古い年代だけになっていない: ${JSON.stringify(初)}`);
      // 撮った所の名は画面に出さない。読み上げには残す
      const 言う = [];
      for (const [i, 字] of [[1, "空中写真 1945–50（米軍撮影）"], [2, "空中写真 1961–69"], [0, "空中写真 1936–42（陸軍撮影）"], [2, "空中写真 1961–69"]]) {
        await page.locator("#eras .era").nth(i).click();
        must((await いま(page)).言 === 字, `読み上げで、年代が分からない: ${(await いま(page)).言}（要る字 ${字}）`); 言う.push(字);
        must(!/撮影|空中写真 \d|出しています/.test(await page.locator("#card").innerText()), "年代の下に、消したはずの行が出ている");
      }
      const 三 = 初.並[2];
      await 移る(page); await 年代になる(page, 三, "場所を替えたら、年代が変わった");
      const chosen = await いま(page); must(chosen.保存 && !chosen.答え, `場所を選んだ「写真」が、年代と保存だけになっていない: ${JSON.stringify(chosen)}`);
      must((await 地図の状態(page)).見る === "photo", "場所を替えたら、「写真」でなくなった");
      page.無い = [初.並[0], 三];
      await page.mouse.click(100, 250);   // 同じ一帯の別の点。確かめ直しで、その年代が無くなる
      await page.evaluate(() => sessionStorage.clear());
      await page.goto(`${NEXT_BASE}/?${TOYOSU}`); page.無い = []; await waitAnswer(page); await 写真へ(page);
      await page.locator(`#eras .era[data-era="${三}"]`).click();
      page.無い = [初.並[0], 三];
      await 移る(page); await 年代になる(page, 初.並[1], "その年代が無い所で、残る中のいちばん古い年代にならない");
      must((await いま(page)).言 === "空中写真 1945–50（米軍撮影）", "替わった年代を、読み上げで言っていない");
      return `${言う[0]} → 場所を替えても ${三} → 無い所では ${初.並[1]}`;
    },
  });
  CASES.push({
    name: "広い幅の「写真」: 地図を動かしても、選んだ年代の写真のまま",
    path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport: PC,
    // どの場所にも、どの年代も在ることにする。変わったら、写真が無いからではない
    setup: (page) => page.route(写真か, (r) => r.fulfill({ status: 200, contentType: "image/png", body: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64") })),
    async check(page) {
      await waitAnswer(page); await waitEras(page); await 席を押す(page, "photo", "写真");
      const era = (await いま(page)).並[2], href = () => page.evaluate(() => document.getElementById("deepLink").href);
      await page.locator(`#eras .era[data-era="${era}"]`).click(); await 年代になる(page, era, "押した年代にならない");
      const before = await href(), shown = [];
      for (const [dx, dy] of [[-260, 0], [0, 180]]) {
        const from = await href();
        await page.evaluate(() => { for (const b of document.querySelectorAll("#eras .era")) b.dataset.前 = "1"; });
        await page.mouse.move(900, 450); await page.mouse.down(); await page.mouse.move(900 + dx, 450 + dy, { steps: 8 }); await page.mouse.up();
        await page.waitForFunction((h) => document.getElementById("deepLink").href !== h, from, { timeout: 15000 }).catch(() => { throw new Error("地図を動かしても、場所が変わらない（この検査が何も見ていない）"); });
        await 答えが追いつく(page); await 年代になる(page, era, "地図を動かしたら、年代が変わった");
        const r = await いま(page);
        must(r.押 === era && r.絵 === era && (await 地図の状態(page)).見る === "photo", `動かしたあと、ほかの年代が混じる: ${JSON.stringify(r)}`);
        shown.push(era);
      }
      must(await href() !== before, "場所が変わっていない");
      return `${shown.join(" → ")}`;
    },
  });
  for (const [名, 答え, 席, 見る, 読めず] of [
    ["1 枚も残っていない所では、「地図」へ移って言い、読み上げにも入る", (r) => r.fulfill({ status: 404, body: "" }), "map,land,meiji,near", "map", 0],
    ["1 枚も読めないときは、席を残して言い、「地図」へ戻すと答えが出る", (r) => r.abort(), "map,land,meiji,photo,near", "photo", null],
  ]) CASES.push({
    name: `狭い幅の「写真」: ${名}`, path: "/", origin: NEXT_BASE, viewport: SP,
    async setup(page) { page.塞ぐ = false; await 動く(page); await page.route(写真か, (r) => page.塞ぐ ? 答え(r) : r.fallback()); },
    async check(page) {
      await waitAnswer(page); await waitEras(page); await 写真へ(page);
      page.塞ぐ = true;
      await 移る(page);
      const 待 = await page.evaluate((n) => KonjakuWords.写真({ 残る: 0, 読めず: n }).見出し, 読めず);
      await page.waitForFunction((t) => [...document.querySelectorAll("#say, #gloss")].some((e) => e.checkVisibility() && e.textContent === t && e.scrollWidth <= e.clientWidth + 1 && e.scrollHeight <= e.clientHeight + 1), 待, { timeout: 15000 })
        .catch(async () => { throw new Error(`「${待}」と、切らずに言わない: ${JSON.stringify(await 地図の状態(page))}`); });
      const r = await 地図の状態(page);
      must(r.席 === 席 && r.見る === 見る, `席か見かたが違う: ${JSON.stringify(r)}`);
      must(r.読み上げ === 待, `読み上げに入っていない: ${r.読み上げ}`);
      must(await page.locator('[data-layer="photo"] img').count() === 0 && r.保存, "前の場所の写真が残っているか、保存が消えた");
      if (見る === "photo") await 席を押す(page, "map", "地図");
      await page.waitForFunction(() => /^ここは .+ でした$/.test(document.getElementById("gloss").textContent) && document.getElementById("gloss").checkVisibility(), null, { timeout: 5000 })
        .catch(async () => { throw new Error(`「地図」で、その場所の答えが出ない: ${await page.locator("#gloss").textContent()}`); });
      return `「${待}」・席 ${r.席}・地図では「${await page.locator("#gloss").textContent()}」`;
    },
  });
  for (const viewport of [SP, PC]) CASES.push({
    name: `届かなかった写真は、壊れた絵の印も枠も出さず、読めなかったと言う（幅 ${viewport.width}）`, path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport,
    async setup(page) { page.塞ぐ = () => false; await page.route(写真か, (r) => !確認か(r) && page.塞ぐ(r.request().url()) ? r.abort() : r.fallback()); },
    async check(page) {
      await waitAnswer(page); await waitEras(page); await 写真へ(page);
      const 数 = () => page.evaluate(() => { const im = [...document.querySelectorAll('[data-layer="photo"] img')];
        return { 済: im.length > 0 && im.every((i) => i.complete), 壊れて見える: im.filter((i) => i.complete && !i.naturalWidth && i.checkVisibility()).length, 出た: im.filter((i) => i.naturalWidth && i.checkVisibility()).length, 断り: document.getElementById("eraNote").innerText }; });
      const 落ち着く = () => page.waitForFunction(() => { const im = [...document.querySelectorAll('[data-layer="photo"] img')]; return im.length && im.every((i) => i.complete); });
      page.塞ぐ = () => true;
      await page.locator("#eras .era").nth(3).click(); await 落ち着く();
      const 全 = await 数();
      must(!全.壊れて見える && !全.出た && /読み込めませんでした/.test(全.断り), `全部届かないとき: ${JSON.stringify(全)}`);
      page.塞ぐ = () => false;
      await page.locator("#eras .era").nth(3).click(); await 落ち着く();
      const 直 = await 数();
      must(直.出た > 0 && !直.壊れて見える && !/読み込めませんでした/.test(直.断り), `押し直して届いたのに、出ていない: ${JSON.stringify(直)}`);
      let n = 0; page.塞ぐ = () => n++ % 2 === 0;
      await page.locator("#eras .era").nth(4).click(); await 落ち着く();
      const 半 = await 数();
      must(半.出た > 0 && !半.壊れて見える, `半分だけ届いたとき: ${JSON.stringify(半)}`);
      return `全部 → 「${全.断り}」・押し直すと ${直.出た} 枚・半分なら ${半.出た} 枚`;
    },
  });

  // 明治期の地図。色と名前は資料のまま。凡例は、映した画素と同じものから数える。
  const swaleか = /\/swale\/16\//;
  const 色 = (page) => page.evaluate(() => {
    const c = document.querySelector('[data-layer="paint"]'), d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data, 数 = {}; let 塗 = 0;
    for (let i = 0; i < d.length; i += 4) { if (!d[i + 3]) continue; 塗++; const k = KonjakuSwale.classify(d[i], d[i + 1], d[i + 2])?.name; if (k) 数[k] = (数[k] ?? 0) + 1; }
    return { 塗, 名: Object.keys(数), 凡例: [...document.querySelectorAll("#legend li:not(.legend__more):not(.legend__miss)")].map((l) => ({
        名: l.innerText.replace("（ここ）", "").replace(/\s/g, ""), 色: l.querySelector("i").style.getPropertyValue("--paint").trim().replace(/,\s*/g, ", "), ここ: l.classList.contains("here") })),
      表: Object.fromEntries(Konjaku.SWALE.map((s) => [s.name, `rgb(${s.rgb.join(", ")})`])),
      欠け: document.querySelector("#legend .legend__miss")?.innerText ?? "", 見出し: document.getElementById("gloss").textContent };
  });
  CASES.push({
    name: "狭い幅の「明治期」: 色も名前も資料のままで、凡例は映した画素と合い、「ここ」が先に来る", path: `/?${KASUKABE}`, origin: NEXT_BASE, viewport: SP,
    async check(page) {
      await waitAnswer(page); await 成り立ちへ(page);
      await 待つ(page, () => document.querySelectorAll("#legend li").length > 0, "成り立ちの凡例");
      // 替えたその時に、前の見かたの色の名を残さない
      const 直 = await page.evaluate(() => { document.querySelector('.tabs__item[data-mode="meiji"]').click(); return document.getElementById("legend").innerText.trim(); });
      must(!直, `「明治期」へ替えたのに、「成り立ち」の色の名が残っている: ${直}`);
      await 待つ(page, () => document.querySelectorAll("#legend li").length > 0, "明治期の凡例");
      const r = await 色(page);
      must(r.塗 > 0 && r.凡例.length > 0, `明治期の色が塗られていない: ${JSON.stringify(r.凡例)}`);
      for (const l of r.凡例) must(r.表[l.名] === l.色 && r.名.includes(l.名), `資料に無い名前か色、または映っていない区分が凡例に在る: ${JSON.stringify(l)}`);
      must(r.凡例[0].ここ && r.見出し === `ここは ${r.凡例[0].名} でした` && !r.欠け, `「ここ」が先に無いか、見出しと違う: ${JSON.stringify([r.見出し, r.凡例[0], r.欠け])}`);
      await 席を押す(page, "map", "地図");
      must((await 色(page)).塗 === 0, "「地図」へ戻しても、明治期の色が残っている");
      return `${r.見出し}・凡例 ${r.凡例.map((l) => l.名).join("、")}`;
    },
  });
  // 読めない・範囲の外・在るが色が付いていない。3 つを混ぜない。点の資料と絵は同じ 1 枚。
  for (const [名, 手, 理由, 席在る] of [
    ["読めない", (r) => r.abort(), "unreachable", true],
    ["範囲の外", (r) => r.fulfill({ status: 404, body: "" }), "absent", false],
    ["在るが、色が付いていない", null, "noClass", true],
  ]) CASES.push({
    name: `狭い幅の「明治期」: 「${名}」の字を、ほかの 2 つと混ぜない`, path: `/?${KASUKABE}`, origin: NEXT_BASE, viewport: SP,
    async setup(page) {
      page.塞ぐ = false; await 動く(page);
      const 空 = await page.evaluate(() => { const c = document.createElement("canvas"); c.width = c.height = 256; return c.toDataURL("image/png").split(",")[1]; });
      await page.route(swaleか, (r) => !page.塞ぐ ? r.fallback() : 手 ? 手(r) : r.fulfill({ status: 200, contentType: "image/png", body: Buffer.from(空, "base64") }));
    },
    async check(page) {
      await waitAnswer(page); await 席を押す(page, "meiji", "明治期");
      page.塞ぐ = true; await 移る(page);
      const 字 = await page.evaluate((k) => ({ 要る: KonjakuAnswer.meijiNone(k, KonjakuAnswer.SOURCE.meiji), 全部: ["absent", "noClass", "unreachable", "unmatched"].map((x) => KonjakuAnswer.meijiNone(x, KonjakuAnswer.SOURCE.meiji)) }), 理由);
      await page.waitForFunction((t) => [...document.querySelectorAll("#say, #gloss")].some((e) => e.checkVisibility() && e.textContent === t), 字.要る, { timeout: 15000 })
        .catch(async () => { throw new Error(`「${字.要る}」と言わない: ${JSON.stringify([await 地図の状態(page), (await 色(page)).見出し])}`); });
      if (!席在る) await page.waitForFunction(() => document.querySelector('.tabs__item[data-mode="meiji"]').hidden, null, { timeout: 15000 })
        .catch(() => { throw new Error("範囲の外なのに、「明治期」の席が残っている"); });   // 席は、全部分かってから外す
      const 見 = await page.evaluate(() => document.getElementById("app").innerText), r = await 地図の状態(page), c = await 色(page);
      must(!字.全部.some((t) => t !== 字.要る && 見.includes(t)), `ほかの理由の字も出ている: ${見.slice(0, 200)}`);
      must(r.席.includes("meiji") === 席在る && r.見る === (席在る ? "meiji" : "map"), `席の扱いが違う: ${JSON.stringify(r)}`);
      must(c.塗 === 0 && c.凡例.length === 0, `色が無いのに、塗りか凡例が残っている: ${JSON.stringify(c.凡例)}`);
      must(!c.欠け, `見出しと同じことを、色の意味でもう一度言っている: ${c.欠け}`);
      return `「${字.要る}」・席 ${r.席}`;
    },
  });
  for (const viewport of [SP, PC]) CASES.push({
    name: `「成り立ち」: いまの道は灰色になり、いまの川は青いまま。「地図」へ戻すと元に戻る（幅 ${viewport.width}）`, path: `/?${KASUKABE}`, origin: NEXT_BASE, viewport,
    async check(page) {
      const readLayers = () => page.evaluate(() => { const base = document.querySelector('[data-layer="base"]'), water = document.querySelector('[data-layer="base-water"]');
        return { base: getComputedStyle(base).filter, paint: getComputedStyle(document.querySelector('[data-layer="paint"]')).filter, waterAboveBase: base.nextElementSibling === water && !!water, water: water && getComputedStyle(water).filter }; });
      await waitAnswer(page); await 成り立ちへ(page);
      const land = await readLayers();
      must(land.base === "grayscale(1)" && land.paint === "none", `灰色にする所が違う: ${JSON.stringify(land)}`);
      must(land.waterAboveBase && land.water === "none", `いまの川の青が、地図のすぐ上に出ていない: ${JSON.stringify(land)}`);
      await 席を押す(page, "map", "地図");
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
      await page.route(swaleか, (r) => hasGap && r.request().url().endsWith(west) ? (page.cutCount++, r.abort()) : r.fulfill({ status: 200, contentType: "image/png", headers: { "access-control-allow-origin": "*" }, body: Buffer.from(tilePng, "base64") }));
    },
    async check(page) {
      await waitAnswer(page); await page.locator('#modes [data-mode="meiji"]').click();
      await 待つ(page, () => document.querySelectorAll("#legend li").length > 0, "明治期の凡例");
      if (hasGap) {   // 描き直して、同じ 1 枚をもう一度読み損ねても、言わないまま
        const before = page.cutCount;
        await page.setViewportSize({ width: viewport.width, height: viewport.height - 6 });
        await 数まで(page, () => page.cutCount, before + 1); await page.waitForTimeout(300);
        must(before > 0 && page.cutCount > before, `同じ 1 枚を 2 度切れていない（この検査が何も見ていない）: ${before} → ${page.cutCount}`);
      }
      const r = await page.evaluate((ll) => { const [lat, lon] = ll.split("=")[1].split(",").map(Number), x = KonjakuGeo.横(lon, 16) * 256 % 256, styleOf = (s) => getComputedStyle(document.querySelector(s));
        const eastPx = x < 40 ? 40.5 - x : 296.5 - x, westPx = x > 43 ? x - 43.5 : x + 212.5, isEast = eastPx < westPx, m = Math.min(eastPx, westPx) * KonjakuGeo.タイル幅m(lat, 16) / 256;
        return { expected: KonjakuAnswer.oldWaterLine({ 方角: isEast ? "E" : "W", m }), text: document.getElementById("sub").textContent, visible: document.getElementById("sub").checkVisibility(), missNote: !!document.querySelector(".legend__miss"),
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
      await page.route(swaleか, (r) => r.fulfill({ status: 200, contentType: "image/png", headers: { "access-control-allow-origin": "*" }, body: Buffer.from(tilePng, "base64") }));
    },
    async check(page) {
      await waitAnswer(page); await 席を押す(page, "meiji", "明治期");
      const seen = [];
      const read = async (label, { hasWater, isEast }) => {
        const { lat, lon } = await 答えが追いつく(page);
        const expected = await page.evaluate(([la, lo, east]) => { const x = KonjakuGeo.横(lo, 16) * 256 % 256;
          return KonjakuAnswer.oldWaterLine({ 方角: east ? "E" : "W", m: (east ? 100.5 - x : x - 119.5) * KonjakuGeo.タイル幅m(la, 16) / 256 }); }, [lat, lon, isEast]);
        const look = () => page.evaluate(() => { const s = document.getElementById("sub"); return { head: document.getElementById("gloss").textContent, sub: s.checkVisibility() ? s.textContent : "" }; });
        const isRight = (r) => hasWater ? /河川・湖沼・海面/.test(r.head) && r.sub === "" : r.sub === expected;
        let r = await look();
        for (let i = 0; i < 60 && !isRight(r); i++) { await page.waitForTimeout(100); r = await look(); }
        must(isRight(r), `${label}: 2 行目が、いまの場所のものでない（正しくは「${hasWater ? "" : expected}」）: ${JSON.stringify(r)}`);
        seen.push(r.sub || "言わない");
      };
      // 地図を右へ引くと、場所は西へ動く。押した点が地図の上に残る幅で引く
      const dragBy = async (dx) => {
        const { px } = await 印の下(page), x = viewport === PC ? 900 : 180, y = viewport === PC ? 300 : 150;
        await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + dx, y, { steps: 8 }); await page.waitForTimeout(150); await page.mouse.up();
        must(Math.abs((await 印の下(page)).px - px) > Math.abs(dx) / 2, "地図が動いていない（この検査が何も見ていない）");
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
    async setup(page) { page.塞ぐ = false; await page.route(swaleか, (r) => page.塞ぐ ? r.abort() : r.fallback()); },
    async check(page) {
      await waitAnswer(page); page.塞ぐ = true;   // 足元の 1 枚は、もう読めている
      await 席を押す(page, "meiji", "明治期");
      const 要る = await page.evaluate(() => KonjakuAnswer.明治期の欠け(1));
      await 待つ(page, () => document.querySelector("#legend .legend__miss")?.checkVisibility(), "読めない所の断り");
      const r = await 色(page);
      must(r.欠け === 要る && r.塗 > 0 && r.凡例[0]?.ここ && /^ここは .+ でした$/.test(r.見出し), `読めた所と読めない所の言い分けが違う: ${JSON.stringify([r.欠け, r.凡例, r.見出し])}`);
      return `「${r.見出し}」と「${r.欠け}」`;
    },
  });
  CASES.push({
    name: "狭い幅の「明治期」: 一部を読めなくても、字 200% の小さい画面で、答えと断りの両方が見える", path: `/?${KASUKABE}`, origin: NEXT_BASE, viewport: { width: 320, height: 640 },
    async setup(page) { page.塞ぐ = false; await page.route(swaleか, (r) => page.塞ぐ ? r.abort() : r.fallback()); },
    async check(page) {
      await (await page.context().newCDPSession(page)).send("Page.setFontSizes", { fontSizes: { standard: 32, fixed: 26 } });
      await page.reload(); await waitAnswer(page); page.塞ぐ = true;
      await 席を押す(page, "meiji", "明治期");
      await 待つ(page, () => document.querySelector("#legend .legend__miss")?.checkVisibility(), "読めない所の断り");
      await page.waitForTimeout(300);
      const r = await page.evaluate(() => {
        const 箱 = (s) => document.querySelector(s).getBoundingClientRect(), 答 = 箱("#gloss"), 断 = 箱("#legend .legend__miss"), 板 = 箱("#card"), 帯 = 箱(".tabs"), 欄 = 箱("#bar");
        return { 答の下: 答.bottom - Math.min(帯.top, 板.bottom), 答の上: 板.top - 答.top, 断の上: 欄.bottom - 断.top, 断の下: 断.bottom - 板.top };
      });
      must(Object.values(r).every((v) => v <= 1), `答えか断りが、隠れているか切れている: ${JSON.stringify(r)}`);
      return "答えと断りの両方";
    },
  });
}
for (const [幅, 高, 倍] of [[320, 640, 1], [390, 664, 1], [390, 844, 1.25]])
for (const [所, ll] of [["豊洲", TOYOSU], ["軽井沢", "ll=36.3418,138.6353"]]) CASES.push({
  name: `くわしい説明を上げても、保存が見えたままで、説明は最後まで読める（${所}・${幅}px${倍 > 1 ? "・字 125%" : ""}）`,
  path: `/?${ll}`, origin: NEXT_BASE, viewport: { width: 幅, height: 高 },
  async check(page) {
    if (倍 > 1) await page.evaluate((b) => { document.documentElement.style.fontSize = `${b * 100}%`; }, 倍);
    await waitAnswer(page); await waitEras(page);
    const 出た = [];
    for (const 見る of ["地図", "成り立ち"]) {
      if (見る === "成り立ち") { await 成り立ちへ(page); await 待つ(page, () => document.querySelectorAll("#legend li").length > 1, "凡例"); }
      await ひらく(page);
      const r = await page.evaluate(() => {
        const 帯 = document.querySelector(".tabs").getBoundingClientRect().top, 悪い = [];
        const f = document.getElementById("card"), 窓 = f.getBoundingClientRect();
        const 押せる = (id) => {
          const e = document.getElementById(id), b = e.getBoundingClientRect();
          if (b.bottom > 帯 || b.height < 44) 悪い.push(`${id} が帯に隠れるか縮んでいる（下端 ${b.bottom | 0} ／ 帯 ${帯 | 0}）`);
          if (!e.contains(document.elementFromPoint(b.x + b.width / 2, b.bottom - 3))) 悪い.push(`${id} の下のほうが押せない`);
        };
        押せる("save"); document.getElementById("deepLink").scrollIntoView({ block: "center" }); 押せる("deepLink");
        f.scrollTop = f.scrollHeight; 押せる("save");
        const 端 = [...f.querySelectorAll(".era, .story p, #share")].filter((e) => e.checkVisibility()).pop()?.getBoundingClientRect();
        if (!端 || 端.bottom > 窓.bottom + 1) 悪い.push("続きの最後まで送れない");
        f.scrollTop = 0;
        return { 悪い, 窓: Math.round(窓.height) };
      });
      must(!r.悪い.length, `${見る}: ${r.悪い.join("・")}`);
      出た.push(`${見る} ${r.窓}px`);
    }
    return `続きの窓 ${出た.join("・")}`;
  },
});
for (const [幅, 倍] of [[320, 1], [390, 1.25], [320, 2], [390, 2]]) CASES.push({
  name: `見出しの「でした」を途中で折り返さず、横にもはみ出さない（${幅}px・字 ${倍 * 100}%）`,
  path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport: { width: 幅, height: 740 },
  async check(page) {
    await page.evaluate((b) => { document.documentElement.style.fontSize = `${b * 100}%`; }, 倍);
    await waitAnswer(page);
    const r = await page.evaluate(() => {
      const g = document.getElementById("gloss"), 字 = g.textContent, w = document.createTreeWalker(g, NodeFilter.SHOW_TEXT);
      const 上 = [];   // 「でした」の 3 文字が、それぞれどの高さに在るか
      for (let n, i = 0; (n = w.nextNode()); i += n.length) for (let k = 0; k < n.length; k++) if (i + k >= 字.length - 3) {
        const q = document.createRange(); q.setStart(n, k); q.setEnd(n, k + 1); 上.push(Math.round(q.getBoundingClientRect().top));
      }
      return { 字, 上, はみ出し: g.scrollWidth > g.clientWidth || document.documentElement.scrollWidth > innerWidth };
    });
    must(/でした$/.test(r.字), `見出しが「でした」で終わっていない（この検査が何も見ていない）: ${r.字}`);
    must(r.上.length === 3 && new Set(r.上).size === 1, `「でした」が途中で折れている: ${r.上.join()}`);
    must(!r.はみ出し, "見出しか画面が、横にはみ出している");
    return r.字;
  },
});
CASES.push({
  name: "「ここ」の印は、地図の色の上に出て、押しは受けない",
  path: "/?ll=36.3418,138.6353", origin: NEXT_BASE, viewport: SP,
  async check(page) {
    await waitAnswer(page);
    const 色 = async () => {   // 印の真ん中 6px 四方の絵
      const b = await page.locator(".me").boundingBox();
      return page.screenshot({ clip: { x: Math.round(b.x + b.width / 2) - 3, y: Math.round(b.y + b.height / 2) - 3, width: 6, height: 6 } });
    };
    const 前 = await 色();
    await 成り立ちへ(page);
    await 待つ(page, () => { const c = document.querySelector('[data-layer="paint"]');
      return c.getContext("2d").getImageData(0, 0, c.width, c.height).data.some((v, i) => i % 4 === 3 && v > 0); }, "地形分類の色");
    await page.waitForTimeout(500);
    must(前.equals(await 色()), "地図に色を付けたら、印の色が変わった（色の下に沈んでいる）");
    must(await page.evaluate(() => [".me", ".me-label"].every((s) => getComputedStyle(document.querySelector(s)).pointerEvents === "none")),
      "印が、地図への押しを受けている");
    return "色を付ける前と後で、印の色が同じ";
  },
});

// 端末の字の大きさを替えて見る。rem の幅や高さの境も、字と一緒に動く（html の fontSize を替えるだけでは動かない）。
const 字を替えて = async (倍, viewport, 見る) => {
  const { chromium } = await import("playwright");
  const b = await chromium.launch({ args: [`--blink-settings=defaultFontSize=${16 * 倍}`] });
  try {
    const p = await b.newPage({ viewport, serviceWorkers: "block" }), 例外 = [];
    p.on("pageerror", (e) => 例外.push(String(e).slice(0, 160)));
    await p.route("**/api/**", (r) => r.fulfill({ status: 204, body: "" }));
    const 出 = await 見る(p);
    must(!例外.length, `画面のエラー: ${例外.join("・")}`);
    return 出;
  } finally { await b.close(); }
};
for (const [幅, 高, 倍] of [[390, 664, 1], [320, 568, 1.5], [390, 664, 2], [320, 568, 2], [667, 375, 1], [320, 480, 1]]) CASES.push({
  name: `どの状態でも、選ぶ点は「ここ」の印の下・出典と検索欄と現在地は画面の中・保存は押せる（${幅}×${高}・字 ${倍 * 100}%）`,
  path: "/about", origin: NEXT_BASE, viewport: SP,
  check: () => 字を替えて(倍, { width: 幅, height: 高 }, async (page) => {
    await page.goto(`${NEXT_BASE}/?ll=36.3418,138.6353`, { waitUntil: "domcontentloaded" });
    await waitAnswer(page);
    const 見た = [];
    const 見る = async (何) => {
      await page.waitForTimeout(400);   // 大きさが変わったあとの測り直しは、次の描画で走る
      const 点 = await 印の下(page), 答 = await 答えの場所(page);
      must(同じ所(点, 答), `${何}: 印の下と、答えの場所が違う（${JSON.stringify(点)} ／ ${JSON.stringify(答)}）`);
      const r = await page.evaluate((除く) => {
        const 悪い = [], 箱 = (s) => document.querySelector(s).getBoundingClientRect(), 帯 = 箱(".tabs").top;
        const 入る = (名, s) => { const b = 箱(s); if (b.left < -1 || b.right > innerWidth + 1 || b.top < -1 || b.bottom > 帯 + 1 || b.width < 20) 悪い.push(`${名}が画面から出る`); };
        const 押せる = (名, s) => { const e = document.querySelector(s), b = e.getBoundingClientRect();
          if (!e.contains(document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2))) 悪い.push(`${名}が押せない`); };
        入る("出典", ".attrib__btn"); 押せる("出典", ".attrib__btn"); 押せる("保存", "#save");
        const 欄 = getComputedStyle(document.getElementById("bar")).visibility !== "hidden";
        if (欄) { 入る("検索欄", "#q"); 入る("現在地", "#here"); 押せる("現在地", "#here"); }
        // 印が、上に載るものの裏に入らない。いちばん小さい画面で字 200% の答えの段だけは、答えを優先して見ない
        const 印 = 箱(".me"), 重 = (b, 印の = 印) => 印の.left < b.right && b.left < 印の.right && 印の.top < b.bottom - 1 && b.top < 印の.bottom - 1;
        if (!(除く && document.getElementById("app").dataset.tall !== "more"))
          for (const [名, s] of [["検索欄", "#q"], ["答え", "#card"], ["色の意味", "#legend"], ["出典", ".attrib__btn"]])
            if ((s !== "#q" || 欄) && document.querySelector(s).checkVisibility() && 重(箱(s))) 悪い.push(`「ここ」の印が、${名}の裏に入る`);
        const 札 = document.querySelector(".me-label");
        if (!除く && 欄 && !document.getElementById("did").checkVisibility() && 札.checkVisibility() && 重(箱("#q"), 札.getBoundingClientRect())) 悪い.push("「ここ」の札が、検索欄の裏に入る");
        if (document.documentElement.scrollWidth > innerWidth) 悪い.push("横にはみ出す");
        return { 悪い, 欄 };
      }, 幅 === 320 && 倍 === 2);
      must(!r.悪い.length, `${何}: ${r.悪い.join("・")}`);
      見た.push(`${何}${r.欄 ? "" : "（検索欄なし）"}`);
      return r;
    };
    await 見る("地図");
    await page.locator("#tall").click(); await 見る("地図の説明");
    await page.locator("#tall").click(); must((await 見る("下ろした")).欄, "説明を下ろしても、検索欄が戻らない");
    await 成り立ちへ(page); await 見る("成り立ち");
    await page.locator("#tall").click(); await 見る("成り立ちの説明");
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
    await 見る("保存した直後");
    return 見た.join("・");
  }),
});

// ---- 保存した場所の一覧との行き来 ----
CASES.push({
  name: "一覧から開いた場所は「保存した場所」と名乗り、同じリンクを直に開くと「共有リンクの場所」。計測の入口は変えない",
  path: "/about", origin: NEXT_BASE, viewport: SP,
  check: (page) => タブで見る(page, async ({ 開く, 地図 }) => {
    const 名乗り = (t) => t.evaluate(() => document.getElementById("kickText").textContent);
    const 直 = await 地図("豊洲"); must(await 名乗り(直) === "共有リンクの場所", `直に開いたのに「${await 名乗り(直)}」`);
    const L = await 開く("/saved");
    const 行 = L.locator('#list a[href*="?ll="]:visible').first();
    const 先 = new URL(await 行.getAttribute("href"), `${NEXT_BASE}/saved`);
    must([...先.searchParams.keys()].join() === "ll", `リンクに印が付いている: ${先.search}`);
    await 行.click();
    await L.waitForURL(/\/\?ll=/); await waitAnswer(L);
    must(await 名乗り(L) === "保存した場所", `一覧から開いたのに「${await 名乗り(L)}」`);
    await L.reload(); await waitAnswer(L);
    must(await 名乗り(L) === "保存した場所", "読み直したら、名乗りが変わった");
    // 見かたを替えて、★ → 一覧 →「← 地図」。同じ場所・同じ見かた・同じ名乗りに戻る
    await 成り立ちへ(L);
    const 前 = await 答えの場所(L);
    await L.locator(".star").click(); await L.waitForURL(/\/saved/);
    await L.locator("#phoneBack").click(); await L.waitForURL((u) => u.pathname === "/"); await waitAnswer(L);
    const 後 = await 地図の状態(L);
    must(同じ所(await 答えの場所(L), 前) && 後.見る === "land" && 後.高さ === "hint" && await 名乗り(L) === "保存した場所",
      `「← 地図」で、元の場所と見かたに戻らない: ${JSON.stringify(後)}・「${await 名乗り(L)}」`);
    const 口 = (t) => [...new Set(t.数えた.map((e) => e.entry_point).filter(Boolean))].join();
    must(口(L) === 口(直) && 口(直), `計測の入口が違う: 一覧から「${口(L)}」 ／ 直に「${口(直)}」`);
    return `一覧から「保存した場所」・直に「共有リンクの場所」・入口はどちらも ${口(L)}`;
  }),
});
CASES.push({
  name: "地図 → 一覧 → 地図で、同じ場所と見かたに戻る。別のタブは地図だけ。覚えが壊れていても、使えなくても止まらない",
  path: "/about", origin: NEXT_BASE, viewport: SP,
  check: (page) => タブで見る(page, async ({ 開く, 地図 }) => {
    const 戻る口 = (t) => t.locator("#phoneBack");
    const A = await 地図("豊洲"); await 成り立ちへ(A);
    const 前 = await 答えの場所(A);
    for (const [名, 戻る] of [["一覧の口", () => 戻る口(A).click()], ["ブラウザの戻る", () => A.goBack()]]) {
      await A.goto(`${NEXT_BASE}/saved`); await 戻る();
      await A.waitForURL((u) => u.pathname === "/"); await waitAnswer(A);
      const r = await 地図の状態(A);
      must(同じ所(await 答えの場所(A), 前) && r.高さ === "hint" && r.見る === "land", `${名}: 元の場所と見かたに戻らない: ${JSON.stringify(r)}`);
    }
    const 初めから = async (t, 何) => { await t.waitForURL((u) => u.pathname === "/"); await waitAnswer(t);
      const r = await 地図の状態(t); must(r.高さ === "map" && r.見る === "map", `${何}: 地図だけで始まらない: ${JSON.stringify(r)}`); };
    const B = await 開く("/saved"); await 戻る口(B).click(); await 初めから(B, "別のタブ");
    await B.goto(`${NEXT_BASE}/saved`); await B.evaluate((k) => sessionStorage.setItem(k, "{こわれた"), 覚え);
    await 戻る口(B).click(); await 初めから(B, "壊れた覚え");
    const C = await 開く("/about");
    await C.addInitScript(() => Object.defineProperty(window, "sessionStorage", { get() { throw new DOMException("使えない", "SecurityError"); } }));
    await C.goto(`${NEXT_BASE}/`); await 初めから(C, "覚えられない端末");
    return "同じ場所へ 2 通り・別のタブ・壊れた覚え・覚えられない端末";
  }),
});
// 待つ間に見かたが替わったら、遅れて届いた明治期の絵は捨てる。塗りと凡例の、どちらにも混ぜない。
CASES.push({
  name: "狭い幅の「明治期」: 届く前に「成り立ち」へ替えたら、遅れて届いた明治期の色も凡例も出さない", path: `/?${KASUKABE}`, origin: NEXT_BASE, viewport: SP,
  async setup(page) {
    page.止める = false; page.待ち = [];
    const 絵 = await page.evaluate(() => { const c = document.createElement("canvas"), g = c.getContext("2d"); c.width = c.height = 256;
      g.fillStyle = "rgb(254, 227, 200)"; g.fillRect(0, 0, 256, 256); return c.toDataURL("image/png").split(",")[1]; });   // 一面の「砂礫地」
    page.返す = (r) => r.fulfill({ status: 200, contentType: "image/png", headers: { "access-control-allow-origin": "*" }, body: Buffer.from(絵, "base64") });
    await page.route(/\/swale\/16\//, (r) => page.止める ? void page.待ち.push(r) : r.fallback());
  },
  async check(page) {
    await waitAnswer(page); page.止める = true;   // 足元の 1 枚は、もう読めている。まわりを止める
    await 席を押す(page, "meiji", "明治期");
    for (let i = 0; i < 100 && !page.待ち.length; i++) await page.waitForTimeout(50);
    await 席を押す(page, "land", "成り立ち");
    await 待つ(page, () => document.querySelectorAll("#legend li").length > 0, "成り立ちの凡例");
    // 塗り直しが落ち着くまで待つ。途中だと、遅れて届いた色が塗り直しで消えて、見えない
    await page.waitForFunction(() => { const c = document.querySelector('[data-layer="paint"]'), 今 = c.toDataURL();
      const w = globalThis.__塗り ??= { 前: "", 同: 0 }; w.同 = 今 === w.前 ? w.同 + 1 : 0; w.前 = 今; return w.同 >= 10; });
    const 見る = () => page.evaluate(() => { const c = document.querySelector('[data-layer="paint"]'), d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data; let 砂 = 0;
      for (let i = 0; i < d.length; i += 4) if (d[i] === 254 && d[i + 1] === 227 && d[i + 2] === 200 && d[i + 3] === 255) 砂++;
      return { 砂, 凡例: document.getElementById("legend").innerText.trim() }; });
    const 前 = await 見る();
    // 凡例は、一度でも書き換わったら控える。書き換わると段の高さが変わり、塗り直しがすぐ元へ戻してしまう
    await page.evaluate(() => { const e = document.getElementById("legend"), 控 = globalThis.__凡例 = [];
      new MutationObserver(() => 控.push(e.innerText.trim())).observe(e, { childList: true, subtree: true, characterData: true }); });
    page.止める = false;
    const 束 = page.待ち.splice(0), 枚 = 束.map((r) => r.request().url().match(/swale\/16\/(\d+)\/(\d+)/).slice(1).map(Number));
    must(束.length > 0 && !前.砂 && 前.凡例, `明治期の絵を止められていない（この検査が何も見ていない）: ${束.length} 枚 ${JSON.stringify(前)}`);
    for (const r of 束) await page.返す(r);
    // 画面と同じ 1 枚を、同じ口で待つ。画面の続きが先に走るので、ここまで来れば、捨てたか塗ったかが決まっている
    const 届 = await page.evaluate(async (枚) => { const t = await Promise.all(枚.map(([x, y]) => Konjaku.swaleImage(x, y, 16)));
      await new Promise((f) => setTimeout(f)); return t.filter((x) => x.state === Konjaku.STATE.OK).length; }, 枚);
    must(届 === 束.length, `止めた絵が届いていない（この検査が何も見ていない）: ${届} / ${束.length} 枚`);
    const 後 = await 見る(), 違う = [...await page.evaluate(() => globalThis.__凡例), 後.凡例].filter((t) => t !== 前.凡例);
    must(!後.砂, `「成り立ち」の地図に、遅れて届いた明治期の色が ${後.砂} 画素混ざった`);
    must(!違う.length, `「成り立ち」の凡例が、遅れて届いた明治期で書き換わった: 「${前.凡例}」→「${違う[0]}」`);
    return `遅れて届いた ${束.length} 枚を捨てた`;
  },
});
CASES.push({
  name: "途中で切ると意味が変わる見出しは、答えの段でも切らずに全部出す。ほかは 2 行まで",
  path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport: { width: 320, height: 640 },
  async check(page) {
    await waitAnswer(page);
    const r = await page.evaluate(() => {
      const g = document.getElementById("gloss"), K = window.KonjakuWords, 出 = { 全部: 0, 切る: 0, 悪い: [] };
      for (const 名 of Object.keys(K.GROUND_GLOSS)) {
        const 切ってよい = K.glossCuttable(名);
        g.textContent = `ここは ${名}（${K.GROUND_GLOSS[名]}）`; g.classList.toggle("ans--cut", 切ってよい);
        const 行 = Math.round(g.clientHeight / parseFloat(getComputedStyle(g).lineHeight)), 隠れ = g.scrollHeight > g.clientHeight + 1 || getComputedStyle(g).webkitLineClamp !== "none";   // 字が大きいと切れる形も、切れたとみなす
        if (切ってよい ? 行 > 2 : 隠れ) 出.悪い.push(`${名}（${行} 行${隠れ ? "・切れた" : ""}）`);
        出[切ってよい ? "切る" : "全部"]++;
      }
      return 出;
    });
    must(r.全部 > 0 && r.切る > 0, `見る見出しが無い（この検査が何も見ていない）: ${JSON.stringify(r)}`);
    must(!r.悪い.length, r.悪い.join("・"));
    return `切らない ${r.全部}・2 行まで ${r.切る}`;
  },
});

// ---- 上の帯で行き来しても、同じ所へ戻る ----
//   読み物の「← 地図」、一覧の「← 地図」、読み物から ★ を通る道。どれで戻っても、
//   場所・見かた・名乗り・答えの段が、出る前と同じ。URL には何も足さない。
//   覚えて思い出すと同じになることは test/unit/where.test.mjs が見る。ここは、押せて、正しい画面へ行くこと。
for (const [どこから, 開く] of [
  ["地図で選んだ場所", async (page) => { await page.goto(`${NEXT_BASE}/`); await 地図で選ぶ(page); }],
  ["保存の一覧から開いた場所", async (page) => {
    await page.goto(`${NEXT_BASE}/saved`); await page.locator("#listItems a").first().click(); await page.waitForURL((u) => u.pathname === "/"); }],
  ["共有リンクの場所", (page) => page.goto(`${NEXT_BASE}/?${URAYASU}`)],
  ["はじめの場所", (page) => page.goto(`${NEXT_BASE}/`)],
]) CASES.push({
  name: `上の帯で行き来しても、場所・見かた・名乗りが変わらない: ${どこから}（幅 320）`,
  path: "/terms", origin: NEXT_BASE, viewport: { width: 320, height: 700 },
  setup: (page) => page.addInitScript(() => localStorage.setItem("konjaku-next-saved-v1", JSON.stringify(
    [{ lat: 35.6536, lon: 139.9021, name: "浦安市", value: "盛土地", at: 1 }]))),
  async check(page) {
    const 見る = async () => {
      await waitAnswer(page);
      const r = await page.evaluate(() => ({ 名乗り: document.getElementById("kickText").textContent, 段: document.getElementById("app").dataset.tall,
        見かた: document.querySelector('#modes [aria-pressed="true"]')?.dataset.mode, 先: document.getElementById("deepLink").getAttribute("href") }));
      return JSON.stringify(r);
    };
    const 地図へ戻る = async (押す) => { await page.locator(押す).click(); await page.waitForURL((u) => u.pathname === "/"); must(!new URL(page.url()).search, `戻った URL に、足したものが在る: ${page.url()}`); };
    await 開く(page); await waitAnswer(page);
    await 成り立ちへ(page); await 上げる(page); await waitAnswer(page);
    const 前 = await 見る();
    must(/"見かた":"land"/.test(前) && /"段":"hint"/.test(前) && /ll=\d/.test(前), `はじめの形が違う（この検査が何も見ていない）: ${前}`);
    const 同じ = async (道) => { const r = await 見る(); must(r === 前, `${道}: ${前} → ${r}`); };
    const 読み物へ = async () => { await ひらく(page); await page.locator("#deepLink").click(); await page.waitForURL((u) => u.pathname === "/deep"); };
    const 一覧へ = async () => { await page.locator("#star").click(); await page.waitForURL((u) => u.pathname === "/saved"); };
    await 読み物へ(); await 地図へ戻る("#phoneBack"); await 同じ("読み物の「← 地図」");
    await 一覧へ(); await 地図へ戻る("#phoneBack"); await 同じ("★ → 一覧の「← 地図」");
    await 読み物へ(); await 一覧へ(); await 地図へ戻る("#phoneBack"); await 同じ("読み物 → ★ → 一覧の「← 地図」");
    return JSON.parse(前).名乗り;
  },
});

// 無い URL を開いたときの画面。深い URL でも絵と行き先が切れず、開いた URL の場所をどこへも送らない。
//   番号が 404 になるのは Cloudflare の側（wrangler.jsonc）。ここは、手元の配信が同じに返すことまで。
for (const [名, viewport, 倍] of [["PC", PCな幅, 1], ["いちばん狭い幅・字 200%", { width: 320, height: 640 }, 2]]) CASES.push({
  name: `無い URL を開くと、見つからないことと地図への道が出る: ${名}`,
  path: "/nai/fukai/tokoro?ll=35.65531,139.79672", origin: NEXT_BASE, viewport,
  setup: (page) => { page.要求 = []; page.on("request", (r) => page.要求.push(r)); page.on("response", (r) => { if (r.request().isNavigationRequest()) page.番号 ??= r.status(); }); },
  async check(page) {
    await page.waitForTimeout(800);
    await page.evaluate((倍) => { document.documentElement.style.fontSize = `${倍 * 100}%`; }, 倍);
    must(page.番号 === 404, `番号が ${page.番号}`);
    must(await page.locator("h1").textContent() === "ページが見つかりません", "見出しが違う");
    const r = await page.evaluate(() => ({ 絵: [...document.images].every((i) => i.complete && i.naturalWidth > 0),
      css: getComputedStyle(document.querySelector(".brand")).position, 横: document.documentElement.scrollWidth > innerWidth }));
    must(r.絵 && r.css === "fixed" && !r.横, `絵か CSS が読めていないか、横にあふれている: ${JSON.stringify(r)}`);
    for (const q of page.要求.filter((q) => !q.isNavigationRequest())) {
      must(q.method() === "GET" && new URL(q.url()).origin === NEXT_BASE && !/\/api\/|35\.65/.test(q.url()), `余計なものを送っている: ${q.method()} ${q.url()}`);
    }
    const 前 = page.要求.length; must(前 >= 8, `要求が ${前} 本しか無い（この検査が何も見ていない）`);
    await page.locator(".entry__cta").click(); await page.waitForURL(`${NEXT_BASE}/`);
    return `404・要求 ${前} 本・地図へ戻れる`;
  },
});

// ---- 続けて 2 回押しても、1 回と同じ ----
//   間隔と近さの見分けは test/unit/tap.test.mjs。ここは、地図が 1 回だけ動き、1 回だけ調べること。
//   1 回目で動いてきた「近く」の番号を押さないことは near-mode.mjs。
//   狭い幅では、1 回目で板が上がる。2 回目が、地図に当たる所（別の場所へ行く）と、板を開くボタンに当たる所の、両方で見る。
//   場所の無い URL から始める。場所つきで開くと、狭い幅では初めから板が出ている
for (const viewport of [SP, PC]) for (const 指 of viewport === SP ? [true, false] : [false]) CASES.push({
  name: `地図を続けて 2 回押しても、1 回と同じ所へ行き、調べるのも 1 回（幅 ${viewport.width}・${指 ? "指" : "マウス"}）`,
  path: "/", origin: NEXT_BASE, viewport, hasTouch: 指,
  async setup(page) { page.調べた = 0;
    page.on("request", (q) => { if (/\/api\/events$/.test(q.url()) && JSON.parse(q.postData() ?? "{}").event_type === "map_opened") page.調べた++; }); },
  async check(page) {
    await waitAnswer(page);
    const 所 = () => page.evaluate(() => { const v = JSON.parse(sessionStorage.getItem("konjaku-place-v1") ?? "null"); return v && `${v.lat.toFixed(6)},${v.lon.toFixed(6)}`; });
    // 「ここ」のななめ下。指は近くのボタンに吸われるので、上下左右も空いている所
    const 空き = (dx, dy, 端 = 24) => page.evaluate(([dx, dy, 端]) => { const p = document.querySelector(".me").getBoundingClientRect(), m = document.getElementById("map").getBoundingClientRect();
      const x = p.x + p.width / 2 + dx, 地 = (x, y) => { const e = document.elementFromPoint(x, y); return !!e?.closest("#map") && !e.closest("button,details,a"); };
      for (let y = Math.max(m.top, Math.min(m.bottom, p.y + dy)), side = Math.sign(dy); (y - p.y) * side > 40; y -= 5 * side) if ([[0, 0], [端, 0], [-端, 0], [0, 端], [0, -端]].every(([a, b]) => 地(x + a, y + b))) return { x, y };
      return null; }, [dx, dy, 端]);
    const 点 = viewport === PC ? await 空き(-60, 120) : await 空き(-120, -260);
    must(点, "地図に、押せる所が無い（この検査が何も見ていない）");
    const 押す = (x, y) => (指 ? page.touchscreen.tap(x, y) : page.mouse.click(x, y));
    const 落ち着く = async (n, 何) => { await 答えが追いつく(page); await waitAnswer(page);
      for (const 終 = Date.now() + 10000; page.調べた < n && Date.now() < 終;) await page.waitForTimeout(50);
      must(page.調べた === n, `${何}: ${page.調べた} 回調べた（${n} 回のはず）`); return 所(); };
    await 落ち着く(1, "開いた");
    const 開き直す = async () => { await page.evaluate(() => sessionStorage.clear()); page.調べた = 0; await page.goto(`${NEXT_BASE}/`); await waitAnswer(page); await 落ち着く(1, "開き直した"); };
    await 押す(点.x, 点.y); const 一回 = await 落ち着く(2, "1 回押した");
    // 2 回目が当たるもの。地図でなければ、見分けが無くても何も起きず、この検査は何も見ない
    const isMapAt = (x, y) => page.evaluate(([x, y]) => { const e = document.elementFromPoint(x, y); return !!e?.closest("#map") && !e.closest("button,details,a"); }, [x, y]);
    const sheetLevel = () => page.evaluate(() => document.getElementById("app").dataset.tall);
    must(await isMapAt(点.x + 4, 点.y + 3), "2 回目が、地図に当たらない（この検査が何も見ていない）");
    const levelAfterOne = await sheetLevel(), button = await page.evaluate(() => { const r = document.getElementById("tall").getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
    // 元の所へ戻し、同じ所を続けて 2 回。どちらも同じ所に着く
    await 開き直す();
    await 押す(点.x, 点.y); await 押す(点.x + 4, 点.y + 3);
    const 二回 = await 落ち着く(2, "続けて 2 回押した");
    must(二回 === 一回, `続けて 2 回押すと、1 回と違う所へ行く: ${一回} → ${二回}`);
    if (viewport !== PC) {
      await 開き直す();
      const { x, y } = button;
      must(await isMapAt(x, y), "板が上がる前の、ボタンの所が、地図でない（この検査が何も見ていない）");
      // ボタンが指の下へ来るのを待って、続けて押す。間が空いて「続けて」でなくなったら、この検査は何も見ない
      await page.evaluate(() => { window.presses = []; addEventListener("pointerdown", (e) => presses.push({ t: e.timeStamp, onButton: !!e.target.closest("#tall") }), true); });
      await 押す(x, y); await page.waitForFunction(([x, y]) => document.elementFromPoint(x, y)?.closest("#tall"), [x, y], { timeout: 3000 }).catch(() => {}); await 押す(x, y);
      const [first, second] = await page.evaluate(() => presses);
      must(second.onButton && second.t - first.t < 500, `2 回目が、続けてボタンに当たっていない（この検査が何も見ていない）: ${Math.round(second.t - first.t)}ms`);
      await 落ち着く(2, "上がってくるボタンの所を続けて 2 回押した");
      const level = await sheetLevel();
      must(level === levelAfterOne, `続けて 2 回押したら、2 回目で板が開いた: ${levelAfterOne} → ${level}`);
    }
    // 離れた所は、ふつうに受ける
    const b = await 空き(100, 80); must(b, "離れた所に、押せる所が無い（この検査が何も見ていない）");
    await 押す(b.x, b.y); must(await 落ち着く(3, "離れた所を押した") !== 二回, "離れた所を押しても、動かない");
    return `${一回}・1 回ずつ`;
  },
});

// ---- 押した所へ、すべって着く ----
//   すべる速さは test/unit/tap.test.mjs。ここは時計を止めて、途中と着いた所を見る（本物の 0.2 秒は、器の速さで揺れる）
const 時計を持つ = (page) => page.addInitScript(() => {
  const 本物 = performance.now.bind(performance), 待ち = new Map(); let 番 = 0, 止 = null;
  window.時計 = { 止める() { 止 = 本物(); }, 進める(ms) { 止 += ms; const f = [...待ち.values()]; 待ち.clear(); f.forEach((g) => g(止)); },
    動かす() { 止 = null; for (const g of 待ち.values()) raf(g); 待ち.clear(); } };   // 出るのを待つ道具も同じ時計で動くので、待つ前に戻す
  performance.now = () => 止 ?? 本物();
  const raf = requestAnimationFrame.bind(window), caf = cancelAnimationFrame.bind(window);
  window.requestAnimationFrame = (g) => (止 === null ? raf(g) : (待ち.set(--番, g), 番));
  window.cancelAnimationFrame = (n) => { if (!待ち.delete(n)) caf(n); };
});
for (const 減らす of [false, true]) CASES.push({
  name: `地面を押すと、${減らす ? "「動きを減らす」設定ではすぐ移る" : "すべって着き、途中で触ると止まって指に従う"}。調べるのは着いた所の 1 回だけ`,
  path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport: PC,
  async setup(page) { await 時計を持つ(page); await page.emulateMedia({ reducedMotion: 減らす ? "reduce" : "no-preference" }); page.調べた = 0;
    page.on("request", (q) => { if (/\/api\/events$/.test(q.url()) && JSON.parse(q.postData() ?? "{}").event_type === "map_opened") page.調べた++; }); },
  async check(page) {
    await waitAnswer(page);
    // 地図の絵 1 枚の動きで、地面がどれだけ動いたかを測る
    const 印をつける = () => page.evaluate(() => { const m = document.querySelector(".me").getBoundingClientRect();
      window.絵 = [...document.querySelectorAll('[data-layer="base"] :is([data-tile], img)')].map((e) => ({ e, r: e.getBoundingClientRect() })).sort((a, b) => Math.hypot(a.r.x + a.r.width / 2 - m.x, a.r.y + a.r.height / 2 - m.y) - Math.hypot(b.r.x + b.r.width / 2 - m.x, b.r.y + b.r.height / 2 - m.y))[0]; });
    const 動いた = () => page.evaluate(() => { const r = 絵.e.getBoundingClientRect(); return 絵.e.isConnected ? [r.x - 絵.r.x, r.y - 絵.r.y].map(Math.round) : null; });
    const 止める = () => page.evaluate(() => 時計.止める()), 動かす = () => page.evaluate(() => 時計.動かす());
    const 進める = (ms) => page.evaluate((ms) => 時計.進める(ms), ms), 近い = (a, b) => a && Math.hypot(a[0] - b[0], a[1] - b[1]) <= 2;
    const p = await page.evaluate(() => { const r = document.querySelector(".me").getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
    const 数 = async (n, 何) => { for (const 終 = Date.now() + 10000; page.調べた < n && Date.now() < 終;) await page.waitForTimeout(50); must(page.調べた === n, `${何}: ${page.調べた} 回調べた（${n} 回のはず）`); };
    await 数(1, "開いた"); await 印をつける(); await 止める();
    await page.mouse.click(p.x - 100, p.y + 60);
    if (減らす) { const d = await 動いた(); must(近い(d, [100, -60]), `すぐ移っていない: ${d}`); await 数(2, "押した"); return "すぐ移る"; }
    must(近い(await 動いた(), [0, 0]), `押したとたんに移った: ${await 動いた()}`);
    await 進める(60); const 途中 = await 動いた();
    must(途中 && 途中[0] > 10 && 途中[0] < 90, `途中の所に居ない: ${途中}`);
    // 途中で触ると止まり、引いた分だけ動く
    await page.mouse.move(p.x + 150, p.y + 100); await page.mouse.down(); await 進める(60);
    must(近い(await 動いた(), 途中), `触っても止まらない: ${途中} → ${await 動いた()}`);
    await page.mouse.move(p.x + 180, p.y + 100, { steps: 3 }); await page.mouse.up(); await 進める(300);
    must(近い(await 動いた(), [途中[0] + 30, 途中[1]]), `指に従っていない: ${途中} から 30px 引いて ${await 動いた()}`);
    await 動かす(); await 答えが追いつく(page); await 数(2, "途中で引いた");
    // 途中で触らなければ、押した所に着く
    await 印をつける(); await 止める(); await page.mouse.click(p.x - 100, p.y + 60); await 進める(60); await 進める(200);
    must(近い(await 動いた(), [100, -60]), `押した所に着いていない: ${await 動いた()}`);
    await 動かす(); await 答えが追いつく(page); await 数(3, "押して着いた");
    return `途中 ${途中}`;
  },
});

// ---- マウスで引いた分だけ、地図が動く（hidetzu/konjaku#501） ----
//   層が押しを受けると、ブラウザが絵のドラッグとして取り上げ、途中で止まる。上に空の層が在って、隠れていただけだった。
for (const viewport of [SP, PC]) for (const 写真 of [false, true]) CASES.push({
  name: `幅 ${viewport.width}: マウスで 60px 引くと、${写真 ? "写真" : "地図"}が 60px 動く`,
  path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport,
  async check(page) {
    await waitAnswer(page); await waitEras(page);
    if (写真) { await 写真へ(page); await page.locator(".era").first().click(); }
    const 絵 = 写真 ? '[data-layer="photo"] img' : '[data-layer="base"] :is([data-tile], img)';
    await page.locator(絵).first().waitFor({ state: "attached" });
    await 待つ(page, () => [...document.querySelectorAll('[data-layer="base"] :is([data-tile], img)')].some((e) => e.dataset.state === "ok" || e.naturalWidth)
      && [...document.querySelectorAll('[data-layer="photo"]:not([hidden])')].every((e) => [...e.querySelectorAll("img")].some((i) => i.complete && i.naturalWidth)), "絵が届くこと");
    const r = await page.evaluate((n) => {
      globalThis.__取られた = 0; addEventListener("dragstart", () => { globalThis.__取られた++; }, true);
      // 何も重なっていない、地図だけの点を探す
      const m = document.getElementById("map"), b = m.getBoundingClientRect();
      for (let y = b.top + 90; y < b.bottom - 90; y += 15) for (let x = b.left + 90; x < b.right - 90; x += 15)
        if ([[0, 0], [-60, 0]].every(([dx]) => m.contains(document.elementFromPoint(x + dx, y)) && !document.elementFromPoint(x + dx, y).closest("button"))) {
          const im = document.querySelector(n); globalThis.__絵 = im;
          return { x, y, 左: im.getBoundingClientRect().left, 層の数: document.querySelectorAll("#map > .layer").length };
        }
      return null;
    }, 絵);
    must(r, "引ける点が見つからない（この検査は何も見ていない）");
    must(r.層の数 === 3, `絵の層が ${r.層の数} 枚ある（下地・写真・下地の字の 3 枚のはず）`);
    await page.mouse.move(r.x, r.y); await page.mouse.down();
    await page.mouse.move(r.x - 60, r.y, { steps: 12 });
    const 後 = await page.evaluate(() => ({ 左: globalThis.__絵.getBoundingClientRect().left, 取られた: globalThis.__取られた }));
    await page.mouse.up();
    must(後.取られた === 0, "ブラウザが、絵のドラッグとして取り上げた");
    must(Math.abs(後.左 - r.左 + 60) <= 1, `60px 引いて、${Math.round(r.左 - 後.左)}px しか動いていない`);
    return "60px 引いて 60px";
  },
});
