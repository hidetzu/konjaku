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
import { join } from "node:path";
import { NEXT_BASE, must } from "./lib.mjs";
import { metersPerPixel, shiftPlace, tileNumber, tilePosition } from "../map-math.mjs";
// **判定の一覧は受け側が正本**（ここで持ち直すと、片方だけ古くなる）。
import { BORDERS } from "../../server/events.js";
import { TOYOSU, URAYASU, KASUKABE, SP, waitFor, whenShown, untilCount, deepReady, waitAnswer, openPage, PC, DESKTOP_WIDTH, captureTelemetry } from "./lib-page.mjs";
import { ROOT, isAnswerVisible } from "./lib-page.mjs";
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

export const CASES = [
];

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
