// 地図画面の、置き場所と見た目の検査。板・帯・出典・名乗りが、どの幅でも切れず、重ならないことを見る。
import { NEXT_BASE, must, watchTime, passTime, runInSteps } from "../lib.mjs";
import { pressSeat, toFormation, belowMark, answerPlace, isSamePlace, answerCatchesUp, chooseOnMap, mapState } from "../lib-map.mjs";
import { TOYOSU, KASUKABE, SP, waitFor, whenShown, waitAnswer, waitEras, openPage, measureCrowding, enlargeText, PC, screenReady, DESKTOP_WIDTH } from "../lib-page.mjs";
import { waitForWrite } from "../lib-saved.mjs";
import { toPhoto, leavePhoto, openWhy } from "../lib-map.mjs";
import { changeText } from "../lib-page.mjs";

export const CASES = [];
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
);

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
