// くわしく画面の、答えと読み物の検査。見出し、根拠、読めないときの言い分けを見る。
import { NEXT_BASE, must } from "../lib.mjs";
import { TOYOSU, URAYASU, KASUKABE, SP, waitFor, whenShown, deepReady, waitAnswer, openPage, PC, sayNoMonument } from "../lib-page.mjs";
import { isAnswerVisible } from "../lib-page.mjs";
import { createForward, sameOnceShown, surroundingsReady } from "../lib-page.mjs";
import { ALL_READ, createPlace } from "../fake/land.mjs";
import { withFakeLand } from "../fake/open.mjs";
import { watchDrawn } from "../watch-drawn.mjs";

export const CASES = [];
// 作り物の土地。どの取得先も読めて、値が在る
const land = { places: [createPlace("豊洲", TOYOSU.slice(3), ALL_READ)], townName: "偽物町" };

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
      //   **「この画面が読んだデータ」の資料名も国土地理院を名乗る**（静的検査 ⑯ が見ている）。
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

  withFakeLand(land, {
    // **押しても何も起きない導線を置かない**（`docs/adr/0026`）。
    //   **深掘り画面へ行く道が無ければ、作った意味が無い。**
    name: "散歩中の画面から、深掘り画面へ行ける",
    path: "/about", origin: NEXT_BASE, viewport: SP,
    async check(page, _requests, replies) {
      // 地図画面では入口を、くわしく画面では答えと節の数を読む
      const read = () => {
        const a = document.getElementById("deepLink");
        if (!a) return document.getElementById("readSec") ? { answer: document.getElementById("gloss").textContent.trim(), section: document.querySelectorAll(".why__k").length } : { isBlank: true };
        const b = a.getBoundingClientRect();
        return { linkTarget: a.getAttribute("href"), text: a.textContent.trim(),
                 w: Math.round(b.width), h: Math.round(b.height), isVisible: a.checkVisibility() };
      };
      const verifyEntry = (r) => {
        must(r.isVisible, "深掘りへの入口が見えない");
        must(r.h >= 44, `深掘りへの入口が 44 を割っている: ${r.w}x${r.h}`);
        must(/[?&]ll=/.test(r.linkTarget ?? ""), `入口に場所が入っていない: ${r.linkTarget}`);
      };
      const drawn = await watchDrawn(page, read);
      await page.goto(`${NEXT_BASE}/?${TOYOSU}`, { waitUntil: "domcontentloaded" });
      await waitAnswer(page); await openPage(page); await replies.waitForEnd();
      const r = await page.evaluate(read);
      verifyEntry(r);
      await drawn.check("深掘りへの入口", sameOnceShown(verifyEntry, (now) => !now.isVisible));   // 説明を上げるまでは、入口は隠れている
      // **押して、本当に読めること**（行き先が 404 では意味が無い）
      await page.locator("#deepLink").click();
      await waitFor(page,
        () => (document.getElementById("gloss")?.textContent ?? "").trim().length > 2, "深掘りの答え");
      await deepReady(page); await replies.waitForEnd();
      const linkTarget = await page.evaluate(read);
      // **深掘り画面も、トップと同じ規則**（上と同じ）。
      await isAnswerVisible(page, "深掘り画面");
      const verifySection = ({ section }) => must(section >= 2, `深掘り画面で成り立ちが出ない（${section} 節）`);
      verifySection(linkTarget);
      const goAnswer = createForward(), goSection = createForward();
      await drawn.check("深掘りの答え", sameOnceShown((now) => {
        goAnswer(!now.answer ? 0 : now.answer === linkTarget.answer ? 2 : 1, now.answer); goSection(now.section, `${now.section} 節`);
        must(!now.answer || /調べています$/.test(now.answer) || now.answer === linkTarget.answer, `見出しが違う: ${now.answer}`);   // 返事が届くまでの字は、空か「調べています」
        if (now.section) verifySection(now);   // 返事が届くまでは、節は 1 つも無い
      }));
      return `「${r.text}」${r.w}x${r.h} → ${linkTarget.section} 節`;
    },
  }),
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
      // **字を書き写さない。****製品（`KonjakuAnswer`）から借りる**（コードの決まり）。
      //   **2026-08-31 に踏んだ**: **ここが `/作られていません/` を書き写しており、
      //     言い直したら製品ではなく検査が落ちた。**
      //   **主張の本体は「資料そのものが無い、と言えていること」**であって、字面ではない。
      must(r.NONE !== null, "KonjakuAnswer が読み込まれていない（⚠ この検査が何も見ていない）");
      must(r.surroundingArea === "明治期の一帯: このあたりは、明治期の地図の範囲の外です",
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

CASES.push(withFakeLand(land, {
  // **深掘り画面の主役は「どう変わったか」**（2026-08-29。Owner 判断）。
  //   **時間の流れが、いちばん先に理解できること。**
  //   **明治期 → 空中写真の年代 → いま を、並べる**（切り替えない）。
  //     **切り替えると、前の絵を覚えていないと比べられない。**
  // **絵の中身は読まない。****「この年代に何が写っているか」はこちらでは言わない**（掟 §1）。
  name: "深掘り画面は、どう変わったかを先に見せる",
  path: "/about", origin: NEXT_BASE, viewport: PC,
  async check(page, _requests, replies) {
    const read = () => (!document.getElementById("readSec") ? { isBlank: true } : {
      section: [...document.querySelectorAll(".sec")].filter((e) => !e.hidden)
        .map((e) => e.querySelector("h2").textContent.trim()),
      frame: [...document.querySelectorAll(".frame__y")].map((e) => e.textContent.trim()),
      era: [...document.querySelectorAll(".photo__era")].map((e) => e.textContent.trim()),
      image: document.querySelectorAll(".frame__win img").length,
      note: document.getElementById("timeNote").textContent.trim(),
      mark: !!document.querySelector(".frame__win"),
    });
    const verifyTime = (r) => {
      // **順**: どう変わったか → なぜこうなった → まわり → 資料
      must(r.section[0] === "どう変わったか", `主役が先頭に無い: ${r.section.join(" → ")}`);
      must(r.section.indexOf("なぜこうなった") === 1, `2 番目が「なぜこうなった」でない: ${r.section.join(" → ")}`);
      // **明治期から今まで、時の流れの向きに並ぶ**
      //   大きい 1 枚と「現在」を並べ、ほかの年代はボタンで選ぶ（2026-12-30。Owner 判断）
      must(r.frame.join() === "明治期,現在", `明治期と現在が並んでいない: ${r.frame}`);
      must(r.era[0] === "明治期" && r.era.at(-1) === "現在", `年代が、明治期から現在へ並んでいない: ${r.era}`);
      must(r.era.length >= 5, `選べる年代が少ない（${r.era.length}）`);
      must(r.image >= r.frame.length, `絵が読み込まれていない（枠 ${r.frame.length} / 絵 ${r.image}）`);
      // **こちらでは判定していない、と断る**
      must(/何が写っているかは、調べていません。/.test(r.note), `絵の中身を調べていないと断っていない: ${r.note}`);
      must(/同じ広さ/.test(r.note), `同じ広さで切り取っていると言っていない: ${r.note}`);
    };
    const verifyLast = (r) => must(r.section[r.section.length - 1].includes("読んだデータ"), `最後が「読んだデータ」でない: ${r.section.join(" → ")}`);
    const drawn = await watchDrawn(page, read);
    await page.goto(`${NEXT_BASE}/deep?${TOYOSU}`, { waitUntil: "domcontentloaded" });
    await waitFor(page, () => document.querySelectorAll(".frame").length > 0, "並べた絵");
    await deepReady(page); await replies.waitForEnd();
    const r = await page.evaluate(read);
    verifyTime(r); verifyLast(r);
    let shown = [];
    await drawn.check("並べた絵と節の順", sameOnceShown((now) => {
      // 節は、返事が届いた物から出る。出ている物の順は、終わりと同じ。出た節は、消えない
      must(shown.every((name) => now.section.includes(name)), `出ていた節が消えた: ${shown.join(" → ")} ／ いま ${now.section.join(" → ")}`);
      shown = now.section;
      if (now.section.includes("どう変わったか")) verifyTime(now); else must(now.section[0] === "なぜこうなった", `先頭の節が違う: ${now.section.join(" → ")}`);
      if (now.section.some((name) => name.includes("資料"))) verifyLast(now);
    }));
    return `${r.section.join(" → ")}・${r.frame.length} 枚と年代 ${r.era.length}`;
  },
}));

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
        must(r.outside === sayNoMonument("5km"), `碑が無いことを言えていない: ${r.outside}`);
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
CASES.push(withFakeLand(land, {
  name: "深掘り画面を直接ひらいたら、行き先を言う字にする",
  path: "/about", origin: NEXT_BASE, viewport: PC,
  async check(page, _requests, replies) {
    const read = () => {
      const a = document.getElementById("back");
      if (!a) return { isBlank: true };
      return { text: a.textContent.trim(), linkTarget: a.getAttribute("href"),
               referrer: document.referrer };
    };
    const verifyText = (r) => {
      // **見ていない場所に「もどる」とは言えない**（`CLAUDE.md` §4）
      must(!/もどる|戻る|ひとつ前/.test(r.text), `直接ひらいたのに戻ると言っている: ${r.text}`);
      must(/地図で見る/.test(r.text), `行き先を言っていない: ${r.text}`);
    };
    // **場所を渡す**（既定の場所へ飛ばさない）
    const verifyTarget = (r) => must(/ll=\d/.test(r.linkTarget ?? ""), `地図へ場所を渡していない: ${r.linkTarget}`);
    const drawn = await watchDrawn(page, read);
    await page.goto(`${NEXT_BASE}/deep?${TOYOSU}`, { waitUntil: "domcontentloaded" });
    await deepReady(page); await replies.waitForEnd();
    const r = await page.evaluate(read);
    must(r.referrer === "", `直接ひらいたのに referrer がある: ${r.referrer}`);
    verifyText(r); verifyTarget(r);
    const goTarget = createForward();
    await drawn.check("戻る口", sameOnceShown((now) => { verifyText(now); goTarget(now.linkTarget === "./" ? 0 : 1, now.linkTarget); if (now.linkTarget !== "./") verifyTarget(now); }));   // 「./」は、画面が動き出す前の行き先
    return `「${r.text}」→ ${r.linkTarget}`;
  },
}));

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
