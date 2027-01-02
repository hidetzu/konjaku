// 地図画面の、土地の境目の検査。境目の 1 行と印の出方を見る。
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { NEXT_BASE, must, watchTime, passTime, replyLandEdge } from "../lib.mjs";
import { belowMark, isSamePlace, isStacked } from "../lib-map.mjs";
import { KASUKABE, SP, waitFor, waitAnswer, openPage, enlargeText, PC } from "../lib-page.mjs";
import { toPhoto, leavePhoto } from "../lib-map.mjs";
import { ROOT } from "../lib-page.mjs";

export const CASES = [];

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
      await page.locator("#eras .era:not([data-era=meiji])").first().click();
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
      // 境目の 1 行で板が伸びると、輪は、同じコマの終わりに置き直される。その前は、まだ描かれていない途中の形。
      //   続けて 2 コマ、コマの頭で板も輪も同じなら、間に置き直しは無かった。そのコマで、すぐ読む。重なったまま止まれば、下で落ちる
      const r = await page.evaluate(async () => {
        const boxOf = (e) => e.getBoundingClientRect(), nextFrame = () => new Promise((done) => requestAnimationFrame(done));
        const placeNow = () => JSON.stringify([".edge-mark .near-dot", ".me", "#card", "#attrib"].map((s) => { const e = document.querySelector(s); return e && boxOf(e); }));
        let last = null, now = "", frames = 0;
        for (; now !== last && frames < 600; frames++) { last = now; await nextFrame(); now = placeNow(); }
        if (now !== last) throw new Error("板と輪が、600 コマのあいだ動き続けている（どこで測ればよいか決まらない）");
        const d = boxOf(document.querySelector(".edge-mark .near-dot"));
        return { text: document.getElementById("edgeText").textContent, line: document.querySelector(".edge-mark .near-marks__lead").getAttribute("d"),
          distanceText: Math.hypot(d.x + d.width / 2 - boxOf(document.querySelector(".me")).x - boxOf(document.querySelector(".me")).width / 2, d.y + d.height / 2 - boxOf(document.querySelector(".me")).y - boxOf(document.querySelector(".me")).height / 2),
          overlapCount: [".me", ".me-label", "#bar", "#attrib", "#card"].filter((s) => { const k = boxOf(document.querySelector(s)); return k.width && d.left < k.right && k.left < d.right && d.top < k.bottom && k.top < d.bottom; }) };
      });
      must(edgeText.test(r.text), `思った境目になっていない（この検査が何も見ていない）: ${r.text}`);
      must(!r.overlapCount.length, `輪が ${r.overlapCount.join("・")} に重なる`);
      must(r.line, "ずらした輪から、本当の場所への線が無い");
      must(await page.evaluate(isStacked, [".edge-mark", ".me-label"]), "輪から引く線が、「ここ」の札の上に出る");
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
