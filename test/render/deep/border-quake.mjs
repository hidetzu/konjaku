// くわしく画面の、土地の境目、地盤と揺れ、災害の碑の検査。読めないときに「無い」と言わないことも、ここで見る。
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { NEXT_BASE, must } from "../lib.mjs";
import { tileNumber } from "../../map-math.mjs";
import { BORDERS } from "../../../server/events.js";
import { TOYOSU, KASUKABE, SP, waitFor, whenShown, untilCount, deepReady, DESKTOP_WIDTH, captureTelemetry } from "../lib-page.mjs";
import { ROOT } from "../lib-page.mjs";
import { surroundingsReady } from "../lib-page.mjs";

export const CASES = [];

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
