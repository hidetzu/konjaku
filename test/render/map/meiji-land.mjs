// 地図画面の、明治期と成り立ちの見かたの検査。色の意味、区分、読めないときの出方を見る。
import { NEXT_BASE, must, askLand, defineReadLandCoverTile } from "../lib.mjs";
import { tileNumber } from "../../map-math.mjs";
import { pressSeat, toFormation, belowMark, answerCatchesUp, isStacked, mapState, PAINTED } from "../lib-map.mjs";
import { TOYOSU, KASUKABE, SP, waitFor, untilCount, waitAnswer, waitEras, openPage, PC } from "../lib-page.mjs";
import { toPhoto } from "../lib-map.mjs";
import { LAND_COVER, LANDFORM, createPlace } from "../fake/land.mjs";
import { repliesOf, withFakeLand } from "../fake/open.mjs";
import { onPlaces } from "../fake/places.mjs";
import { waitUntil } from "../wait-until.mjs";

export const CASES = [];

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
      const t = Konjaku.tileOf(where, 16), { classifyPixel, landCoverAt, NO_CLASS } = await import("/domain/land/land-cover.js");
      const [a, b] = (await Promise.all([globalThis.readLandCoverTile(t.x, t.y), globalThis.readLandCoverTile(t.x, t.y)])).map(({ state, value }) => ({ state, ...value }));
      const painted = Object.assign(document.createElement("canvas"), { width: 256, height: 256 }).getContext("2d"); painted.drawImage(a.image, 0, 0);
      const image = painted.getImageData(0, 0, 256, 256).data;
      // 絵の画素を、もう一度ふつうに読んで、区分と突き合わせる
      let differences = 0, hasColor = 0;
      for (let i = 0; i < 65536; i++) {
        const needed = classifyPixel(image.slice(i * 4, i * 4 + 4));
        if (needed !== NO_CLASS) hasColor++;
        if (needed !== landCoverAt(a.map, { left: i % 256, top: Math.floor(i / 256) })) differences++;
      }
      return { point: point.value, imagePoint: KonjakuLandNames.findLandCoverName(landCoverAt(a.map, { left: t.px, top: t.py }).key), differences, hasColor, sameItem: a.image === b.image, state: a.state };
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
        const c = document.querySelector('[data-layer="paint"] canvas');
        if (!c) return false;
        const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
        let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 8) n++;
        const before = globalThis.__fills ?? -1; globalThis.__fills = n;
        return n === before && n > 0;
      }, null, { timeout: 30000, polling: 1200 })
        .catch(() => { throw new Error("地図が 1 画素も塗られないまま 30 秒たった"); });
      const r = await page.evaluate(() => {
        const c = document.querySelector('[data-layer="paint"] canvas');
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
CASES.push({
  name: "地形の地図が無い所では、「土地」の席を外し、選んでいたら「地図」へ移って 1 行で言う",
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
      .catch(() => { throw new Error("地形の地図が無いのに、「土地」の席が残っている"); });
    const r = await mapState(page);
    const text = await page.evaluate(() => KonjakuAnswer.MAP.noLandClass);
    // 境目が無いとは言えないので、「近く」は残る
    must(r.slot === "map,past,near" && r.viewLink === "map", `「地図」へ移っていない: ${JSON.stringify(r)}`);
    must(r.oneLine === text && r.announcement === text, `無いことを 1 行で言っていない: ${JSON.stringify(r)}`);
    return `席 ${r.slot}・「${r.oneLine}」`;
  },
});
// ---- 狭い幅の「写真」と「明治期」 ----
//   土地は作り物。年代の在る・無い・読めないは、土地に書く。「現在地」は、photos を替えた先の土地へ移る
//   「現在地」の東に、別の地形を置く。境目が在るので、「近く」の席が残る
{
  const FIELDS = { landform: LANDFORM.formerWater, artificialLandform: LANDFORM.filledLand, landCover: LAND_COVER.openWater }, AWAY = "35.6536,139.9021", MISSING = "35.7536,139.9021";
  const landTo = (photos, more = []) => ({ places: [createPlace("豊洲", TOYOSU.slice(3), { ...FIELDS, photos: "ok" }), createPlace("現在地", AWAY, { ...FIELDS, photos, eastSide: { from: 150, landform: LANDFORM.floodPlain } }), ...more], townName: "偽物町" });
  const locateAt = ([latitude, longitude]) => Object.defineProperty(navigator, "geolocation", { configurable: true, value: { getCurrentPosition: (ok) => ok({ coords: { latitude, longitude } }) } });
  const moves = (page, at = AWAY) => page.addInitScript(locateAt, at.split(",").map(Number));
  //   新しい場所の年代が並び直すのは、答えのあと。前の帯に印を付け、並び直したことを 新しい帯 で待つ
  const transition = async (page) => { await page.evaluate(() => { sessionStorage.clear(); for (const b of document.querySelectorAll("#eras .era:not([data-era=meiji])")) b.dataset.before = "1"; }); await page.click("#here"); await answerCatchesUp(page); };
  //   image は、敷いた写真が、どの年代の絵か。絵の置き場は、作り物の返事が知っている
  const current = async (page) => {
    const { images, ...seen } = await page.evaluate(() => ({
      pressItem: [...document.querySelectorAll('#eras .era[aria-pressed="true"]')].map((b) => b.dataset.era).join(),
      inOrder: [...document.querySelectorAll("#eras .era:not([data-era=meiji])")].map((b) => b.dataset.era),
      images: [...document.querySelectorAll('[data-layer="photo"] img')].map((i) => i.src),
      saidText: document.getElementById("voice").textContent,
      answer: ["gloss", "sub", "glossSrc", "glossNote"].filter((id) => document.getElementById(id).checkVisibility()).join(),
      save: document.getElementById("save").checkVisibility() }));
    return { ...seen, image: [...new Set(images.map(repliesOf(page).keyOfPicture))].join() };
  };
  const newBand = (page) => waitFor(page, () => document.querySelector("#eras .era:not([data-era=meiji])") && !document.querySelector("#eras .era[data-before]"), "動かした先の年代");
  const becomesEra = async (page, id, caseName) => { await newBand(page);
    await waitUntil(() => current(page), (now) => now.pressItem === id && now.image === id, { label: caseName }); };

  CASES.push(withFakeLand(landTo("ok", [createPlace("2 年代が無い所", MISSING, { ...FIELDS, photos: { 1936: "absent", 1961: "absent", rest: "ok" } })]), {
    name: "狭い幅の「写真」: 場所を替えても同じ年代、無ければいちばん古い年代を出し、読み上げで年代が分かる",
    path: "/", origin: NEXT_BASE, viewport: SP,
    setup: (page) => moves(page),
    async check(page) {
      await waitAnswer(page); await waitEras(page); await toPhoto(page);   // 「地図だけ」のまま選んでも、年代は出る
      const first = await current(page);
      must(first.pressItem === first.inOrder[0] && first.image === first.inOrder[0] && !first.save && !first.answer, `場所を選ぶ前の「写真」が、いちばん古い年代だけになっていない: ${JSON.stringify(first)}`);
      // 撮った所の名は画面に出さない。読み上げには残す
      const announcements = [];
      for (const [i, text] of [[1, "空中写真 1945–50（米軍撮影）"], [2, "空中写真 1961–69"], [0, "空中写真 1936–42（陸軍撮影）"], [2, "空中写真 1961–69"]]) {
        await page.locator("#eras .era:not([data-era=meiji])").nth(i).click();
        must((await current(page)).saidText === text, `読み上げで、年代が分からない: ${(await current(page)).saidText}（要る字 ${text}）`); announcements.push(text);
        must(!/撮影|空中写真 \d|出しています/.test(await page.locator("#card").innerText()), "年代の下に、消したはずの行が出ている");
      }
      const third = first.inOrder[2];
      await transition(page); await becomesEra(page, third, "場所を替えたら、年代が変わった");
      const chosen = await current(page); must(chosen.save && !chosen.answer, `場所を選んだ「写真」が、年代と保存だけになっていない: ${JSON.stringify(chosen)}`);
      must((await mapState(page)).viewLink === "photo", "場所を替えたら、「写真」でなくなった");
      await page.evaluate(() => sessionStorage.clear());
      await page.goto(`${NEXT_BASE}/?${TOYOSU}`); await waitAnswer(page); await toPhoto(page);
      await page.locator(`#eras .era[data-era="${third}"]`).click();
      await page.evaluate(locateAt, MISSING.split(",").map(Number));   // こんどの「現在地」は、いちばん古い年代と、選んだ年代が無い所
      await transition(page); await becomesEra(page, first.inOrder[1], "その年代が無い所で、残る中のいちばん古い年代にならない");
      must((await current(page)).saidText === "空中写真 1945–50（米軍撮影）", "替わった年代を、読み上げで言っていない");
      return `${announcements[0]} → 場所を替えても ${third} → 無い所では ${first.inOrder[1]}`;
    },
  }));
  CASES.push(onPlaces({
    name: "広い幅の「写真」: 地図を動かしても、選んだ年代の写真のまま",
    path: `/?${TOYOSU}`, viewport: PC,
    // どこへ動かしても、どの年代も在る土地。変わったら、写真が無いからではない
    async check(page) {
      await waitAnswer(page); await waitEras(page); await pressSeat(page, "photo", "写真");
      const era = (await current(page)).inOrder[2], href = () => page.evaluate(() => document.getElementById("deepLink").href);
      await page.locator(`#eras .era[data-era="${era}"]`).click(); await becomesEra(page, era, "押した年代にならない");
      const before = await href(), shown = [];
      for (const [dx, dy] of [[-260, 0], [0, 180]]) {
        const from = await href();
        await page.evaluate(() => { for (const b of document.querySelectorAll("#eras .era:not([data-era=meiji])")) b.dataset.before = "1"; });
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
  }));
  for (const [name, photos, slot, inspect, failedCount] of [
    ["1 枚も残っていない所では、明治期を出して言い、読み上げにも入る", "absent", "map,past,land,near", "meiji", 0],
    ["1 枚も読めないときは、ボタンを残して言い、「地図」へ戻すと答えが出る", { error: "timeout" }, "map,past,land,near", "photo", null],
  ]) CASES.push(withFakeLand(landTo(photos), {
    name: `狭い幅の「写真」: ${name}`, path: "/", origin: NEXT_BASE, viewport: SP,
    setup: (page) => moves(page),
    async check(page) {
      await waitAnswer(page); await waitEras(page); await toPhoto(page);
      await transition(page);
      const waiting = await page.evaluate((n) => KonjakuWords.photo({ remaining: 0, failedCount: n }).heading, failedCount);
      await page.waitForFunction((t) => [...document.querySelectorAll("#say, #gloss")].some((e) => e.checkVisibility() && e.textContent === t && e.scrollWidth <= e.clientWidth + 1 && e.scrollHeight <= e.clientHeight + 1), waiting, { timeout: 15000 })
        .catch(async () => { throw new Error(`「${waiting}」と、切らずに言わない: ${JSON.stringify(await mapState(page))}`); });
      const r = await mapState(page);
      must(r.slot === slot && r.viewLink === inspect, `席か見かたが違う: ${JSON.stringify(r)}`);
      must(r.announcement === waiting, `読み上げに入っていない: ${r.announcement}`);
      must(await page.locator('[data-layer="photo"] img').count() === 0 && r.save, "前の場所の写真が残っているか、保存が消えた");
      await pressSeat(page, "map", "地図");
      await page.waitForFunction(() => /^ここは .+ でした$/.test(document.getElementById("gloss").textContent) && document.getElementById("gloss").checkVisibility(), null, { timeout: 5000 })
        .catch(async () => { throw new Error(`「地図」で、その場所の答えが出ない: ${await page.locator("#gloss").textContent()}`); });
      return `「${waiting}」・席 ${r.slot}・地図では「${await page.locator("#gloss").textContent()}」`;
    },
  }));
  // 絵が届くかは、作り物の土地で替える。写真が在るという答えは、そのまま届く
  for (const viewport of [SP, PC]) CASES.push(onPlaces({
    name: `届かなかった写真は、壊れた絵の印も枠も出さず、読めなかったと言う（幅 ${viewport.width}）`, path: `/?${TOYOSU}`, viewport,
    async check(page, _requests, replies) {
      await waitAnswer(page); await waitEras(page); await toPhoto(page);
      const keys = await page.evaluate(() => [...document.querySelectorAll("#eras .era:not([data-era=meiji])")].map((button) => button.dataset.era));
      const countOf = () => page.evaluate(() => { const im = [...document.querySelectorAll('[data-layer="photo"] img')];
        return { looksBroken: im.filter((i) => i.complete && !i.naturalWidth && i.checkVisibility()).length, actual: im.filter((i) => i.naturalWidth && i.checkVisibility()).length, note: document.getElementById("eraNote").innerText }; });
      const press = async (i) => { await page.locator("#eras .era:not([data-era=meiji])").nth(i).click(); await replies.waitForEnd(); return countOf(); };
      const broken = replies.failPicture("photos", keys[3]), whole = await press(3);
      must(replies.countPictures("photos", keys[3]) > 0, "絵を 1 枚も頼んでいない（この検査が何も見ていない）");
      must(!whole.looksBroken && !whole.actual && /読み込めませんでした/.test(whole.note), `全部届かないとき: ${JSON.stringify(whole)}`);
      broken.restore();
      const direct = await press(3);
      must(direct.actual > 0 && !direct.looksBroken && !/読み込めませんでした/.test(direct.note), `押し直して届いたのに、出ていない: ${JSON.stringify(direct)}`);
      let n = 0; replies.failPicture("photos", keys[4], () => n++ % 2 === 0);
      const half = await press(4);
      must(half.actual > 0 && !half.looksBroken && n > 1, `半分だけ届いたとき: ${JSON.stringify(half)}`);
      return `全部 → 「${whole.note}」・押し直すと ${direct.actual} 枚・半分なら ${half.actual} 枚`;
    },
  }));

  // 明治期の地図。色と名前は資料のまま。凡例は、映した画素と同じものから数える。
  const isSwale = /\/swale\/16\//;
  const colorOf = (page) => page.evaluate(async (painted) => {
    const { LEGEND, classifyPixel } = await import("/domain/land/land-cover.js"), { findLandCoverName } = KonjakuLandNames;
    const count = {}; let fillColor = 0;
    for (const c of document.querySelectorAll(painted)) for (let i = 0, d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data; i < d.length; i += 4) { if (!d[i + 3]) continue; fillColor++; const k = findLandCoverName(classifyPixel(d.slice(i, i + 4)).key); if (k) count[k] = (count[k] ?? 0) + 1; }
    return { fillColor, name: Object.keys(count), legend: [...document.querySelectorAll("#legend li:not(.legend__more):not(.legend__miss)")].map((l) => ({
        name: l.innerText.replace("（ここ）", "").replace(/\s/g, ""), color: l.querySelector("i").style.getPropertyValue("--paint").trim().replace(/,\s*/g, ", "), here: l.classList.contains("here") })),
      table: Object.fromEntries(LEGEND.map(({ key, color }) => [findLandCoverName(key), `rgb(${Object.values(color).join(", ")})`])),
      missing: document.querySelector("#legend .legend__miss")?.innerText ?? "", heading: document.getElementById("gloss").textContent };
  }, PAINTED);
  CASES.push({
    name: "狭い幅の「明治期」: 色も名前も資料のままで、凡例は映した画素と合い、「ここ」が先に来る", path: `/?${KASUKABE}`, origin: NEXT_BASE, viewport: SP,
    async check(page) {
      await waitAnswer(page); await toFormation(page);
      await waitFor(page, () => document.querySelectorAll("#legend li").length > 0, "成り立ちの凡例");
      // 替えたその時に、前の見かたの色の名を残さない
      const direct = await page.evaluate(() => { document.querySelector('.tabs__item[data-mode="past"]').click(); return document.getElementById("legend").innerText.trim(); });
      must(!direct, `「明治期」へ替えたのに、「土地」の色の名が残っている: ${direct}`);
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
      if (!hasSeat) await page.waitForFunction(() => document.querySelector('#eras .era[data-era="meiji"]') === null, null, { timeout: 15000 })
        .catch(() => { throw new Error("範囲の外なのに、「明治期」を選べる"); });   // 席は、全部分かってから外す
      const shownMarks = await page.evaluate(() => document.getElementById("app").innerText), r = await mapState(page), c = await colorOf(page);
      must(!text.all.some((t) => t !== text.needed && shownMarks.includes(t)), `ほかの理由の字も出ている: ${shownMarks.slice(0, 200)}`);
      must(r.slot === "map,past,land,near" && r.viewLink === (hasSeat ? "meiji" : "photo"), `席の扱いが違う: ${JSON.stringify(r)}`);
      must(c.fillColor === 0 && c.legend.length === 0, `色が無いのに、塗りか凡例が残っている: ${JSON.stringify(c.legend)}`);
      must(!c.missing, `見出しと同じことを、色の意味でもう一度言っている: ${c.missing}`);
      return `「${text.needed}」・席 ${r.slot}`;
    },
  });
  for (const viewport of [SP, PC]) CASES.push({
    name: `「土地」: いまの道は灰色になり、いまの川は青いまま。「地図」へ戻すと元に戻る（幅 ${viewport.width}）`, path: `/?${KASUKABE}`, origin: NEXT_BASE, viewport,
    async check(page) {
      const readLayers = () => page.evaluate(() => { const base = document.querySelector('[data-layer="base"]'), paint = document.querySelector('[data-layer="paint"]'), water = document.querySelector('[data-layer="base-water"]');
        return { base: getComputedStyle(base).filter, paint: paint && getComputedStyle(paint).filter, waterAboveBase: base.nextElementSibling === water && !!water, water: water && getComputedStyle(water).filter }; });
      await waitAnswer(page); await toFormation(page);
      const land = await readLayers();
      must(land.base === "grayscale(1)" && land.paint === "none", `灰色にする所が違う: ${JSON.stringify(land)}`);
      must(land.waterAboveBase && land.water === "none", `いまの川の青が、地図のすぐ上に出ていない: ${JSON.stringify(land)}`);
      must(await page.evaluate(isStacked, ['[data-layer="base"]', '[data-layer="base-water"]', '[data-layer="paint"]', '[data-layer="base-text"]', ".me"]), "下から 地図・水・塗り・字・印 の順に描いていない");
      await pressSeat(page, "map", "地図");
      const back = await readLayers();
      must(back.base === "none" && !back.water && !back.paint, `「地図」へ戻しても、元に戻らない: ${JSON.stringify(back)}`);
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
      await waitAnswer(page); await pressSeat(page, "meiji", "明治期");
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
  CASES.push(withFakeLand({ places: [createPlace("春日部", KASUKABE.slice(3), { landform: LANDFORM.floodPlain, artificialLandform: "absent", landCover: LAND_COVER.paddy, photos: "ok", elevation: 3 })] }, {
    name: "狭い幅の「明治期」: 一部を読めなくても、字 200% の小さい画面で、「ここ」の色の意味と断りの両方が見える", path: "/about", origin: NEXT_BASE, viewport: { width: 320, height: 640 },
    async check(page, _requests, replies) {
      await (await page.context().newCDPSession(page)).send("Page.setFontSizes", { fontSizes: { standard: 32, fixed: 26 } });
      replies.breakAfter("landCover.readWithin", 1, "timeout");   // 「ここ」の 1 枚だけが読める
      await page.goto(`${NEXT_BASE}/?${KASUKABE}`, { waitUntil: "domcontentloaded" }); await replies.waitForEnd();
      await pressSeat(page, "meiji", "明治期"); await replies.waitForEnd();
      const r = await page.evaluate(() => {
        const boxOf = (s) => document.querySelector(s).getBoundingClientRect(), here = document.querySelector("#legend li.here"), hereItem = boxOf("#legend li.here"), noteItem = boxOf("#legend .legend__miss"), sheet = boxOf("#card"), field = boxOf("#bar");
        return { text: here.checkVisibility() ? here.textContent : "", hereTop: field.bottom - hereItem.top, hereBottom: hereItem.bottom - sheet.top, noteTop: field.bottom - noteItem.top, noteBottom: noteItem.bottom - sheet.top };
      });
      const { text, ...gaps } = r;
      must(/（ここ）/.test(text) && Object.values(gaps).every((v) => v <= 1), `「ここ」の色の意味か断りが、隠れているか切れている: ${JSON.stringify(r)}`);
      return `${text}と断りの両方`;
    },
  }));
}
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
    await waitFor(page, () => { const c = document.querySelector('[data-layer="paint"] canvas');
      return c.getContext("2d").getImageData(0, 0, c.width, c.height).data.some((v, i) => i % 4 === 3 && v > 0); }, "地形分類の色");
    await page.waitForTimeout(500);
    must(before.equals(await colorOf()), "地図に色を付けたら、印の色が変わった（色の下に沈んでいる）");
    must(await page.evaluate(() => [".me", ".me-label"].every((s) => getComputedStyle(document.querySelector(s)).pointerEvents === "none")),
      "印が、地図への押しを受けている");
    return "色を付ける前と後で、印の色が同じ";
  },
});
// 待つ間に見かたが替わったら、遅れて届いた明治期の絵は捨てる。塗りと凡例の、どちらにも混ぜない。
CASES.push({
  name: "狭い幅の「明治期」: 届く前に「土地」へ替えたら、遅れて届いた明治期の色も凡例も出さない", path: `/?${KASUKABE}`, origin: NEXT_BASE, viewport: SP,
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
    await pressSeat(page, "land", "土地");
    await waitFor(page, () => document.querySelectorAll("#legend li").length > 0, "成り立ちの凡例");
    // 塗り直しが落ち着くまで待つ。途中だと、遅れて届いた色が塗り直しで消えて、見えない
    await page.waitForFunction(() => { const c = document.querySelector('[data-layer="paint"] canvas'), now = c.toDataURL();
      const w = globalThis.__fills ??= { before: "", same: 0 }; w.same = now === w.before ? w.same + 1 : 0; w.before = now; return w.same >= 10; });
    const inspect = () => page.evaluate((painted) => { let sand = 0;
      for (const c of document.querySelectorAll(painted)) for (let i = 0, d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data; i < d.length; i += 4) if (d[i] === 254 && d[i + 1] === 227 && d[i + 2] === 200 && d[i + 3] === 255) sand++;
      return { sand, legend: document.getElementById("legend").innerText.trim() }; }, PAINTED);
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
    must(!after.sand, `「土地」の地図に、遅れて届いた明治期の色が ${after.sand} 画素混ざった`);
    must(!differing.length, `「土地」の凡例が、遅れて届いた明治期で書き換わった: 「${before.legend}」→「${differing[0]}」`);
    return `遅れて届いた ${bundle.length} 枚を捨てた`;
  },
});

CASES.push(onPlaces({
  name: "「明治期」で「昔」を押し直すと、読めなかった枚が在るときだけ頼み直し、凡例は、頼み直さなくても元のまま出る", path: `/?${TOYOSU}`, viewport: SP,
  async check(page, _requests, replies) {
    const broken = replies.breakAfter("landCover.readWithin", 1, "timeout");
    await waitAnswer(page); await pressSeat(page, "meiji", "明治期"); await replies.waitForEnd();
    const pressAgain = async () => { const before = replies.countAsked("landCover.readWithin"); await page.locator('.tabs__item[data-mode="past"]').click(); await replies.waitForEnd();
      return { asked: replies.countAsked("landCover.readWithin") - before, rows: await page.locator("#legend li:not(.legend__miss)").allInnerTexts(), missing: await page.locator("#legend .legend__miss").count() }; };
    const unread = await pressAgain(); broken.restore();
    const read = await pressAgain(), kept = await pressAgain();
    must(unread.asked > 0 && unread.missing === 1, `読めないままなのに、頼み直していないか、断りが無い: ${JSON.stringify(unread)}`);
    must(read.asked > 0 && !read.missing && read.rows.length > 0, `読めるようになったのに、出ていない: ${JSON.stringify(read)}`);
    must(!kept.asked && JSON.stringify(kept) === JSON.stringify({ ...read, asked: 0 }), `全部読めているのに、頼み直したか、凡例が替わった: ${JSON.stringify([read, kept])}`);
    return read.rows.join("・");
  },
}));

CASES.push(withFakeLand({ places: [
  createPlace("田", TOYOSU.slice(3), { landform: LANDFORM.formerWater, artificialLandform: "absent", landCover: LAND_COVER.paddy, photos: "ok", elevation: 3 }),
  // 後に書いた土地が、上に塗られる。泥地は東へ 870m（地図の右の端の近く）、堤防は北へ 220m。地図が横に長いので、置く位置の左と上を取り違えると、泥地が外れる
  createPlace("泥地", "35.6553,139.8063", { reach: 90, landform: LANDFORM.formerWater, artificialLandform: "absent", landCover: LAND_COVER.muddyGround, photos: "ok", elevation: 3 }),
  createPlace("堤防", "35.6573,139.7967", { reach: 30, landform: LANDFORM.formerWater, artificialLandform: "absent", landCover: LAND_COVER.levee, photos: "ok", elevation: 3 }),
] }, {
  name: "「明治期」の凡例は、地図の端に映る区分も、線で描かれた堤防も、広い順に言う", path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport: { width: 1600, height: 700 },
  async check(page, _requests, replies) {
    await waitAnswer(page); await pressSeat(page, "meiji", "明治期"); await replies.waitForEnd();
    const rows = await page.locator("#legend li").allInnerTexts();
    must(rows.join("・") === "田（ここ）・泥地・堤防", `凡例が、地図に映っている物と違う: ${rows.join("・")}`);
    return rows.join("・");
  },
}));
