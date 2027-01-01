// 地図画面の、置き場所と見た目の検査。板・帯・出典・名乗りが、どの幅でも切れず、重ならないことを見る。
import { NEXT_BASE, must, watchTime, runInSteps } from "../lib.mjs";
import { isSaveFloating, isSaveInCard, lookSave, orHidden, pressSeat, readSave, toFormation, belowMark, answerPlace, isSamePlace, raise, answerCatchesUp, chooseOnMap, mapState } from "../lib-map.mjs";
import { TOYOSU, KASUKABE, SP, waitFor, whenShown, waitAnswer, waitEras, openPage, measureCrowding, PC, DESKTOP_WIDTH } from "../lib-page.mjs";
import { waitForWrite } from "../lib-saved.mjs";
import { toPhoto, leavePhoto, openWhy } from "../lib-map.mjs";
import { changeText } from "../lib-page.mjs";
import { ALL_READ, createPlace } from "../fake/land.mjs";
import { repliesOf, withFakeLand } from "../fake/open.mjs";
import { onPlaces } from "../fake/places.mjs";
import { waitUntil } from "../wait-until.mjs";
import { watchDrawn } from "../watch-drawn.mjs";

export const CASES = [];
// 「ここ」の印を、指の位置で押す
const pressMark = async (page) => {
  const b = await page.locator(".me").boundingBox();
  await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
};
// 空中写真の年代が並ぶところまで行く。押したときに、いちばん古い年代がもう出ている。
// 見かたを替えて、置き直しが済むのを待ってから、「保存」の場所を読む
const seeSave = async (page, m) => {
  if (m) await pressSeat(page, m, m);
  await page.waitForTimeout(350);
  return readSave(page);
};
CASES.push(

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
);
CASES.push(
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
);
CASES.push(
  // 浮かべる所が残らない低い画面では、答えの右。境のすぐ前とすぐ後を見る（top.js の seatSave。字の大きさの 20.5 個分）
  ...[[390, 656, 2, true], [390, 655, 2, false], [320, 568, 2, false], [667, 375, 1, true], [667, 328, 1, true], [667, 327, 1, false], [667, 375, 1.5, false]].map(([width, height, scale, isFloating]) => onPlaces({
    name: `低い画面の「保存」は、${isFloating ? "浮いたまま" : "答えの右"}で、5 つの見かたとも見えて押せる（${width}×${height}・字 ${scale * 100}%）`,
    path: "/about", origin: NEXT_BASE, viewport: SP,
    check: () => changeText(scale, { width, height }, async (page) => {
      const drawn = await watchDrawn(page, lookSave), floating = isSaveFloating(scale === 2 ? { size: 80, right: 24, canRise: true } : {});   // 字 200% では、出典が 114px に届く
      await page.goto(`${NEXT_BASE}/?ll=36.5613,136.6563`, { waitUntil: "domcontentloaded" }); await waitAnswer(page); await waitEras(page);
      const seen = [], replies = repliesOf(page);
      await replies.waitForEnd(); await drawn.check("開いたとき", orHidden(isFloating ? floating : isSaveInCard));
      let last = "map";
      for (const m of ["map", "land", "meiji", "photo", "near"]) {
        const previous = last, floats = isFloating || (m === "photo" && width < 480);   // 縦長の「写真」は、中の切り替えに幅が要るので浮いたまま
        const isInPlace = floats ? floating : isSaveInCard;
        await pressSeat(page, m, m); await replies.waitForEnd();
        const r = await drawn.wait(`${m}: 「保存」が${floats ? "浮いていない" : "答えの板に無い"}か、見えないか、押せないか、重なる`, (r) => isInPlace(r) && r.mode === m, { isAllowed: (r) => isInPlace(r) && [previous, m].includes(r.mode) });   // 途中で選ばれていてよいのは、前の見かたか、押した見かただけ
        last = m;
        seen.push(`${m} ${r.visible}px`);
      }
      return seen.join("・");
    }),
  })),
);

// 狭くて字が大きいと、板がいちばん高くなる。開いて、押す物・出典・検索欄が、切れも重なりもしないことを見る。
//   名乗りは、画面の操作では 1 度に全部を出せないので、1 つずつ入れて測る
CASES.push(onPlaces({
  name: "狭い幅で字を大きくしても、押せる物は重ならず 44px を割らず、出典が板や検索欄と重ならない。どの名乗りも、ふだんの字では切れない", path: "/about", viewport: SP,
  check: () => changeText(2, { width: 320, height: 568 }, async (page) => {
    await page.goto(`${NEXT_BASE}/?${TOYOSU}`, { waitUntil: "domcontentloaded" }); await waitAnswer(page);
    const waitForDrawing = () => page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
    const measure = async (state, hasSearch) => {
      await repliesOf(page).waitForEnd(); await waitForDrawing();   // 大きさが変わったあとの測り直しは、次の描画で走る
      const crowding = await page.evaluate(measureCrowding);
      const seen = await page.evaluate(() => {
        const boxOf = (selector) => { const e = document.querySelector(selector); return e.checkVisibility({ visibilityProperty: true }) ? e.getBoundingClientRect() : null; };
        const isOver = (a, b) => !!a && !!b && a.bottom > b.top && b.bottom > a.top && a.right > b.left && b.right > a.left;
        const card = boxOf("#card"), credit = boxOf(".attrib__btn"), search = boxOf("#bar"), parts = { "答えの板": card, "検索欄": search, "下の帯": boxOf(".tabs") };
        return { hasCard: !!card, hasCredit: !!credit, hasSearch: !!search, over: Object.keys(parts).filter((name) => isOver(credit, parts[name])), isOnSearch: isOver(card, search), below: Math.round((card?.bottom ?? 0) - innerHeight), height: Math.round(card?.height ?? 0) };
      });
      must(seen.hasCard && seen.hasSearch === hasSearch, `${state}: 板か検索欄の出方が、思った形でない（この検査が何も見ていない）: ${JSON.stringify(seen)}`);
      // 1 つ目で止めず、崩れた所を全部言う
      const offenders = [
        crowding.overlapping.length && `押せるもの同士が重なった（${crowding.overlapping.join(" / ")}）`,
        crowding.smallOnes.length && `44×44 を割った（${crowding.smallOnes.map((t) => `${t.text} ${t.w}x${t.h}`).join(" / ")}）`,
        crowding.horizontalOverflow && "画面が横にあふれている",
        seen.below > 0 && `板が画面の下へ ${seen.below}px はみ出している`, seen.isOnSearch && "板が検索欄に掛かっている",
        !seen.hasCredit && "出典が見えない", seen.over.length && `出典が重なっている（${seen.over.join("・")}）`,
      ].filter(Boolean);
      must(!offenders.length, `${state}: ${offenders.join(" ／ ")}`);
      return `${state}の板 ${seen.height}px`;
    };
    // 低い画面では、説明を上げると検索欄が隠れる。検索欄との重なりは、上げる前に見る
    await raise(page); const heights = [await measure("答えの段", true)];
    await openPage(page); heights.push(await measure("説明を上げたとき", false));
    // 名乗りは、ふだんの字の大きさで、同じ幅に全部入る
    await page.evaluate(() => { document.documentElement.style.fontSize = "16px"; }); await waitForDrawing();
    const { labels, cut } = await page.evaluate(() => {
      const text = document.getElementById("kickText"), labels = Object.values(KonjakuAnswer.WHERE);
      return { labels: labels.length, cut: labels.filter((label) => { text.textContent = label; return !text.clientWidth || text.scrollWidth > text.clientWidth; }) };
    });
    must(labels > 5 && !cut.length, `名乗りが切れる: ${cut.join("・")}`);
    return `${heights.join("・")}・名乗り ${labels} 通り`;
  }),
}));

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

);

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
  // CSS は読まない。字の太さや、開いているかの印が替わるかは、ここでは見ない。
  name: "状態を、色と位置だけで言わない",
  path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport: SP,
  async check(page) {
    await waitAnswer(page); await waitEras(page);
    const capture = (sel) => page.evaluate((s) => {
      const e = document.querySelector(s);
      return { text: e.textContent.trim(), pressed: e.getAttribute("aria-pressed") };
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
    return `保存「${beforeSave.text}」→「${afterSave.text}」・年代 aria-pressed ${eraBefore.pressed}→${eraAfter.pressed}`;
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
    await waitFor(page, () => {
      const sandbox = document.getElementById("map").getBoundingClientRect(), mark = document.querySelector("#map .me").getBoundingClientRect();
      return Math.abs(mark.top + mark.height / 2 - sandbox.top - sandbox.height / 2) <= 1 && Math.abs(mark.left + mark.width / 2 - sandbox.left - sandbox.width / 2) <= 1;
    }, `「ここ」が、地図の見えている所の真ん中に在る形`);
    const r = await page.evaluate(() => {
      const boxOf = (s) => { const b = document.querySelector(s).getBoundingClientRect(); return { left: b.left, top: b.top, right: b.right, bottom: b.bottom }; };
      const pressable = [...document.querySelectorAll("button, a, summary, input")].filter((e) => e.checkVisibility() && !e.closest(".brand, .attrib"));
      const credit = boxOf(".attrib"), inside = document.elementFromPoint((credit.left + credit.right) / 2, (credit.top + credit.bottom) / 2);
      return { map: boxOf("#map"), band: boxOf(".brand"), sheet: boxOf("#card"), search: boxOf("#bar"), credit, label: boxOf(".me-label"), mark: boxOf(".me"),
        count: pressable.length, outside: pressable.filter((e) => { const b = e.getBoundingClientRect(); return b.left < 0 || b.right > document.getElementById("map").getBoundingClientRect().left; }).map((e) => e.id || e.className),
        creditVisible: !!inside?.closest(".attrib"), screen: [innerWidth, innerHeight], x: document.documentElement.scrollWidth - innerWidth };
    });
    must(r.map.left > 0 && r.map.right === PC.width && r.map.top === r.band.bottom && r.map.bottom === PC.height, `地図が、板と帯の残り全部でない: ${JSON.stringify(r.map)}`);
    must(r.count >= 6 && !r.outside.length, `押すものが、左の板の外に在る（${r.count} 個のうち ${r.outside.join("・")}）`);
    must(r.sheet.left >= 0 && r.sheet.right <= r.map.left && r.sheet.top >= r.search.bottom && r.sheet.bottom <= PC.height && r.sheet.bottom - r.sheet.top > 80, `答えの板が、検索の下から画面の下までに収まっていない: ${JSON.stringify(r.sheet)}`);
    must(r.creditVisible && r.credit.left >= r.map.left && r.credit.right <= PC.width && r.credit.bottom <= PC.height && r.credit.bottom > PC.height - 60 && r.credit.right > PC.width - 60, `出典が、地図の右下に見えていない: ${JSON.stringify(r.credit)}`);
    for (const caseName of ["label", "mark"]) must(r[caseName].right < r.credit.left || r[caseName].bottom < r.credit.top, `出典が「ここ」に掛かっている`);
    must(r.x <= 0, `横に ${r.x}px あふれている`);
    // 板の中を送っても、出典は動かない
    const before = (await page.locator(".attrib").boundingBox()).y;
    await page.evaluate(() => { document.querySelector(".head").insertAdjacentHTML("afterend", '<p style="height:60rem"></p>'); });
    const couldSend = await page.locator("#card").evaluate((e) => { e.scrollTop = 200; return e.scrollTop; });
    must(couldSend > 0, "板の中を送れない（この検査が何も見ていない）");
    must((await page.locator(".attrib").boundingBox()).y === before, "板の中を送ると、出典も動く");
    return "板は左、地図は残り全部、出典は右下";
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
    const r = await page.evaluate(() => {
      const boxOf = (e) => e.getBoundingClientRect(), [field, items, sheet] = ["bar", "modes", "card"].map((id) => document.getElementById(id));
      const slotButtons = [...items.querySelectorAll("[data-mode]")].filter((b) => b.checkVisibility());
      return { name: slotButtons.map((b) => b.textContent.trim()).join(),
        offenders: slotButtons.filter((b) => { const q = document.createRange(); q.selectNodeContents(b.querySelector("span")); const text = q.getBoundingClientRect(), s = boxOf(b);
          return s.width < 44 || s.height < 44 || text.left < s.left || text.right > s.right || s.left < 0 || s.right > boxOf(document.getElementById("map")).left; }).map((b) => b.textContent.trim()),
        visualOrder: boxOf(field).bottom <= boxOf(items).top && boxOf(items).bottom <= boxOf(sheet).top + 1,
        tabOrder: [[field, items], [items, sheet]].every(([a, b]) => a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) };
    });
    must(r.name === "地図,成り立ち,明治期,写真,近く" && !r.offenders.length, `席が違うか、切れるか、44px を割る: ${JSON.stringify(r)}`);
    must(r.visualOrder && r.tabOrder, `検索・見かた・中身の順でない: ${JSON.stringify(r)}`);
    // 狭い幅へ替えると下の帯になり、選んでいた見かたは残る
    await pressSeat(page, "land", "成り立ち");
    await page.setViewportSize(SP);
    await waitFor(page, () => { const m = document.getElementById("modes"); return getComputedStyle(m).position === "fixed" && !!(document.getElementById("card").compareDocumentPosition(m) & Node.DOCUMENT_POSITION_FOLLOWING); }, "狭い幅の下の帯");
    must(await page.evaluate(() => document.getElementById("app").dataset.mode) === "land", "幅を替えたら、選んでいた見かたが消えた");
    return "検索 → 見かた → 中身";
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
  name: "広い幅では、保存・くわしく・共有をいつも板の下に見せ、答えの 1 行めも見える",
  path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport: PC, setup: watchTime,
  async check(page) {
    await waitAnswer(page); await waitEras(page);
    await waitFor(page, () => !document.getElementById("save").hidden && !document.getElementById("share").hidden, "3 つのボタン");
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
      must(!r.offenders.length && r.x <= 0, `${shownMarks}: 押せないか、切れる: ${JSON.stringify(r)}`);
      must(r.spot.every((y) => y === r.bottom) && r.clearance >= 8, `${shownMarks}: 板の下に留まらないか、中身とくっつく: ${JSON.stringify(r)}`);
      must(r.isVisible >= Math.floor(r.oneLine), `${shownMarks}: 答えが 1 行も見えない: ${JSON.stringify(r)}`);
      must(r.level === 1 && r.lineCount <= 2 && Math.max(...r.width) - Math.min(...r.width) <= 1, `${shownMarks}: 同じ幅の 1 列でない: ${JSON.stringify(r)}`);
    }
    // 保存した直後の 1 行も、留めた所に出る
    await page.locator("#save").click(); await waitForWrite(page);
    const oneLine = await page.locator("#did").boundingBox(), save = await page.locator("#save").boundingBox();
    must(/保存しました/.test(await page.locator("#did").innerText()) && oneLine.y + oneLine.height <= save.y && save.y + save.height <= PC.height, `保存した直後の 1 行が、ボタンの上に出ない: ${JSON.stringify({ oneLine, save })}`);
    // 境目や色の一覧は、保存より遅れて届くことがある。中身が伸びても、1 行は動かない（前は、画面の外へ押し下げられた）
    await page.evaluate(() => { document.querySelector(".head").insertAdjacentHTML("afterend", '<p style="height:60rem"></p>'); });
    must(JSON.stringify(await page.locator("#did").boundingBox()) === JSON.stringify(oneLine), "中身が遅れて伸びると、保存した直後の 1 行が動く");
    return "5 つの見かたと、保存した直後";
  },
});

// 低くて、字も大きい横の画面。ブラウザの字の設定では @media の rem も変わり、html の字だけを替えると変わらない。崩れ方が違うので、両方見る。
for (const [font, scale] of [[24, 1], [16, 2]]) CASES.push(onPlaces({
  name: `背の低い横の画面で字を大きくしても、初めから答えが見え、保存して外した直後も答えとボタンが切れない（${scale > 1 ? "字 200%" : `ブラウザの字 ${font}px`}）`,
  path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport: { width: 844, height: 390 },
  async check(page, _requests, replies) {
    // 3 つのボタンと知らせの口は、44px 以上で、切れず、上も下も押せる。答えの 1 行めは、送らなくても見える。「保存」は、柱の下の端の左（端からの空きは、字の大きさで決まる）
    const rem = font * scale, isRight = (r) => r.isReady && !r.bad.length && r.didWide <= 0 && r.scrolled === 0 && r.shown >= r.line * .9 && r.saveLeft === rem * .75 && r.saveFoot === rem / 4;
    const lookRow = () => {
      const box = (e) => e.getBoundingClientRect(), stack = document.querySelector(".stack"), row = document.querySelector(".act__row"), gloss = document.getElementById("gloss"), did = document.getElementById("did");
      const [save, ...others] = ["save", "deepLink", "share"].map((id) => document.getElementById(id));
      const range = document.createRange(); range.selectNodeContents(gloss);
      const line = range.getClientRects()[0], bad = [];
      if (save.hidden || !line) return { isReady: false };
      for (const b of [save, ...others, ...did.querySelectorAll("button")]) {
        const q = box(b), hit = (x, y) => b.contains(document.elementFromPoint(x, y)), mid = q.left + q.width / 2;
        if (q.height < 44 || q.width < 44 || q.bottom > innerHeight || b.scrollWidth > b.clientWidth + 1 || !hit(mid, q.top + 3) || !hit(mid, q.bottom - 3)) bad.push([b.textContent.trim(), q.top, q.bottom]);
      }
      return { isReady: true, bad, scrolled: stack.scrollTop, line: line.height, shown: Math.min(line.bottom, box(row).top) - Math.max(line.top, box(stack).top), did: did.textContent, didWide: did.scrollWidth - did.clientWidth,
        saveLeft: box(save).left, saveFoot: innerHeight - box(save).bottom,
        mode: document.querySelector('#modes [data-mode][aria-pressed="true"]')?.dataset.mode };
    };
    let drawn;
    if (scale > 1) {
      await page.evaluate((n) => { document.documentElement.style.fontSize = `${n * 100}%`; }, scale);
      drawn = await watchDrawn(page, lookRow);
    } else {
      await (await page.context().newCDPSession(page)).send("Page.setFontSizes", { fontSizes: { standard: font, fixed: Math.round(font * 0.8125) } });
      await waitAnswer(page); await replies.waitForEnd();   // 途中で読み込み直すと、前のページの頼みの終わりが分からない
      drawn = await watchDrawn(page, lookRow); await drawn.check("字を替える前", () => true);
      await page.reload();
    }
    must(await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).fontSize)) === rem, "字が大きくなっていない");
    await waitAnswer(page); await waitEras(page);
    await waitFor(page, () => !document.getElementById("save").hidden && !document.getElementById("share").hidden, "3 つのボタン");
    const seen = [];
    const look = async (label, isExpected = isRight, given) => {
      await replies.waitForEnd();
      const r = await drawn.wait(`${label}: 押せないか、切れるか、答えの 1 行めが見えないか、「保存」が動いた`, isExpected, given);
      seen.push(`${label} ${Math.round(r.shown)}/${Math.round(r.line)}`);
      return r;
    };
    // 途中で許すのは、まだ「保存」が出ていないことと、押す前の見かたと知らせだけ
    await look("開いたとき", isRight, { isAllowed: (r) => !r.isReady || isRight(r) });
    let last = "map", lastDid = "";
    for (const [mode, name] of [["land", "成り立ち"], ["meiji", "明治期"], ["photo", "写真"], ["near", "近く"], ["map", "地図"]]) {
      const previous = last;
      await pressSeat(page, mode, name);
      await look(name, (r) => isRight(r) && r.mode === mode && r.did === "", { isAllowed: (r) => isRight(r) && [previous, mode].includes(r.mode) && r.did === "" });
      last = mode;
    }
    for (const [label, word] of [["保存した", /保存しました/], ["外した", /外しました.*元に戻す/]]) {
      await page.locator("#save").click(); await waitForWrite(page);
      const previous = lastDid;
      const seenRow = await look(`${label}（直後の 1 行が出ている）`, (r) => isRight(r) && r.mode === last && word.test(r.did), { isAllowed: (r) => isRight(r) && r.mode === last && (["", previous].includes(r.did) || word.test(r.did)) });
      lastDid = seenRow.did;
    }
    // 字の幅は端末の字の種類で変わる。1 割広い字でも、同じように見える
    await page.evaluate(() => { for (const e of document.querySelectorAll(".act__row *")) e.style.letterSpacing = ".1em"; });
    await look("外した・1 割広い字", (r) => isRight(r) && r.mode === last && r.did === lastDid);
    return seen.join(" ／ ");
  },
}));

// hidden の指定は共通の CSS に 1 つだけ在り、部品の display に勝つ。CSS の字は読まず、付けた物が本当に見えなくなるかを見る
CASES.push(withFakeLand({ places: [createPlace("豊洲", "35.6553,139.7967", ALL_READ)], townName: "偽物町" }, {
  name: "hidden にした物は、地図・くわしく・受け取りのどの画面でも、消えて見えない", path: "/about", origin: NEXT_BASE, viewport: PC,
  async check(page, _requests, replies) {
    const seen = [];
    for (const path of [`/?${TOYOSU}`, `/deep?${TOYOSU}`, "/take"]) {
      await page.goto(NEXT_BASE + path, { waitUntil: "load" }); await replies.waitForEnd();
      const { count, remaining } = await page.evaluate(() => {
        const shown = [...document.querySelectorAll("[id]")].filter((element) => !element.hidden && element.checkVisibility());
        return { count: shown.length, remaining: shown.filter((element) => { element.hidden = true; const isLeft = element.checkVisibility(); element.hidden = false; return isLeft; }).map(({ id }) => id) };
      });
      must(count > 5, `${path}: 見えている物が少なすぎる（この検査が何も見ていない）: ${count}`);
      must(!remaining.length, `${path}: hidden にしても、消えない物がある: ${remaining.join("・")}`);
      seen.push(count);
    }
    return `${seen.join("・")} 個とも消える`;
  },
}));

// 何のサイトかが、開いてすぐ分かること。名乗りが無いと、地図の部品を貼ったページに見える
CASES.push(onPlaces({
  name: "地図画面のいちばん上に、この道具の名乗りと印が見える", path: `/?${TOYOSU}`, viewport: SP,
  async check(page) {
    await waitAnswer(page);
    const brand = await waitUntil(() => page.evaluate(() => {
      const e = document.querySelector(".brand"), mark = e?.querySelector(".brand__mark");
      if (!e?.checkVisibility()) return { isShown: false };
      const box = e.getBoundingClientRect(), hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
      return { isShown: e.contains(hit), text: e.textContent.trim(), isFirst: box.top >= 0 && box.bottom <= document.getElementById("bar").getBoundingClientRect().top, hasMark: !!mark?.checkVisibility() && mark.naturalWidth > 0, alternative: mark?.getAttribute("alt") };
    }), (r) => !r.isShown || r.hasMark, { label: "名乗りの印の絵" });
    must(brand.isShown, "トップに名乗りが無いか、覆われている");
    must(/今昔/.test(brand.text) && brand.text.length >= 8, `名乗りが、何をする道具かを言っていない: ${brand.text}`);
    must(brand.isFirst, "名乗りが、検索欄より上に無い");
    must(brand.alternative === "", `飾りの印に、読み上げの字が付いている: ${brand.alternative}`);
    return brand.text;
  },
}));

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
// 5 つ並ぶのがいちばん狭い。字は、席の中に全部入る（2 行になるのはよい）。
CASES.push({
  name: "下の帯の 5 つの席は、狭い幅で字を大きくしても、字が切れず、44px を割らない",
  path: "/about", origin: NEXT_BASE, viewport: SP,
  check: () => changeText(2, { width: 320, height: 568 }, async (page) => {
    await page.goto(`${NEXT_BASE}/`, { waitUntil: "domcontentloaded" });
    const r = await page.evaluate(() => [...document.querySelectorAll("#modes [data-mode]")].filter((b) => b.checkVisibility()).map((b) => {
      const slot = b.getBoundingClientRect(), s = b.querySelector("span"), q = document.createRange(); q.selectNodeContents(s);
      const text = q.getBoundingClientRect(), mark = b.querySelector("svg").getBoundingClientRect();
      return { name: s.textContent, width: slot.width, height: slot.height, fits: text.left >= slot.left && text.right <= slot.right && mark.top >= slot.top && text.bottom <= Math.min(slot.bottom, innerHeight) && mark.bottom <= text.top + 1,
        size: parseFloat(getComputedStyle(s).fontSize) };
    }));
    must(r.map((x) => x.name).join() === "地図,成り立ち,明治期,写真,近く", `席が違う: ${r.map((x) => x.name)}`);
    must(r.every((x) => x.size >= 21.9), "字が、端末の大きさに合わせて大きくなっていない（この検査が何も見ていない）");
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
// 色の意味がいちばん長くなる、軽井沢で見る
CASES.push({
  name: "くわしい説明を上げても、保存が見えたままで、説明は最後まで読める",
  path: "/?ll=36.3418,138.6353", origin: NEXT_BASE, viewport: SP,
  async check(page) {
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
for (const [width, height, fontScale] of [[SP.width, SP.height, 1], [320, 568, 2], [667, 375, 1]]) CASES.push({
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
