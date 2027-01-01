// 地図画面の、動かす検査。引く、叩く、つまむ、印や席を押したときの、場所と答えの動きを見る。
import { NEXT_BASE, must, withMotion, pressTwice } from "../lib.mjs";
import { pressSeat, raise, toFormation, belowMark, answerPlace, isSamePlace, answerCatchesUp, mapState } from "../lib-map.mjs";
import { TOYOSU, SP, waitFor, whenShown, untilCount, waitAnswer, waitEras, openPage, PC } from "../lib-page.mjs";
import { waitForWrite } from "../lib-saved.mjs";
import { toPhoto } from "../lib-map.mjs";
import { LANDFORM, createPlace } from "../fake/land.mjs";
import { withFakeLand } from "../fake/open.mjs";

export const CASES = [];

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

// ---- 続けて 2 回押しても、1 回と同じ ----
//   間隔と近さの見分けは test/unit/tap.test.mjs。ここは、地図が 1 回だけ動き、1 回だけ調べること。
//   1 回目で動いてきた「近く」の番号を押さないことは、ここでは見ない。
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

// 地図を指かマウスで押さえたまま、キーボードで番号を選んだとき。すべらせると、押さえているあいだは止まったままで、答えだけが先に替わる。すぐ着くこと
//   散歩道は、本物の道の範囲の近くでしか読まない。深川の道の範囲の中に置く
const WALK_AT = "35.6800,139.8000", NUMBERS = [{ lat: 35.68, lon: 139.8008 }, { lat: 35.68, lon: 139.8028 }].map((point, i) => ({ id: `mark-${i + 1}`, number: i + 1, name: `目印 ${i + 1}`, point }));
CASES.push(withFakeLand({ places: [createPlace("検査の台地", WALK_AT, { landform: LANDFORM.terrace, artificialLandform: "absent", landCover: "absent", photos: "absent", elevation: 3 })],
  walks: { walks: [{ id: "walk", name: "検査の道", landmarks: NUMBERS }], note: "出典" } }, {
  name: "「近く」で地図を押さえたまま、キーボードで番号を選ぶと、すべらずに、すぐその番号へ着く",
  path: `/?ll=${WALK_AT}`, origin: NEXT_BASE, viewport: PC, setup: withMotion,
  async check(page, _requests, replies) {
    await waitAnswer(page); await pressSeat(page, "near", "近く"); await replies.waitForEnd();
    const mark = page.locator(".near-mark:visible").last(), farFrom = () => page.evaluate(() => {
      const [me, last] = [document.querySelector("#map .me"), [...document.querySelectorAll(".near-mark")].filter((e) => e.checkVisibility()).at(-1)].map((e) => { const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; });
      return Math.round(Math.hypot(last[0] - me[0], last[1] - me[1])); });
    must(await farFrom() > 60, "番号が「ここ」の近くに在る（この検査が何も見ていない）");
    const me = await page.locator("#map .me").boundingBox();
    await page.mouse.move(me.x - 150, me.y - 60); await page.mouse.down();
    await mark.focus();
    const isSliding = await mark.evaluate((e) => { e.click(); return document.getElementById("map").hasAttribute("data-sliding"); });
    must(!isSliding, "押さえているのに、すべり始めた");
    const rest = await farFrom();
    must(rest < 30, `番号へ着いていない: あと ${rest}px`);
    await page.mouse.up(); await replies.waitForEnd();
    return "すぐ着く";
  },
}));
