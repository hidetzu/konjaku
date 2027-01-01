// 実描画 — 「近く」。部品だけを、地図も外の通信も無しで開く。
//
// 碑は配っているデータを、いまの計算で引く。境目は地理院のタイルが要るので、
//   境目の答えの形をここで渡す。
import { NEXT_BASE } from "./lib.mjs";

const must = (c, m) => { if (!c) throw new Error(m); };
const path = "/__nearby-parts";
const JS = ["infra/static-json", "infra/outside-reader", "infra/nearby/monuments", "text/answer", "application/nearby/find-nearby", "text/nearby-words",
  "components/near-list/near-list"];
const HTML = `<!doctype html><html lang="ja"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>部品</title><link rel="stylesheet" href="./pages/theme.css">
<link rel="stylesheet" href="./components/near-list/near-list.css">
<style>body{margin:0;padding:12px;background:var(--surface);font-family:sans-serif}</style>
<div id="near"></div>
${JS.map((f) => `<script type="module" src="./${f}.js"></script>`).join("")}
<script type="module">
  const border = { state: "ok", reason: null, value: { from: { key: "formerWater" }, to: { key: "waterBody" }, displacement: { distance: 50, direction: "SE" }, point: { lon: 139.8, lat: 35.6716 } } };
  const pressed = [];
  const listItems = createNearList(near, { onSelect: (id) => { pressed.push(id); showNearby(finalOne, id); }, onRetry: () => pressed.push("retry") });
  let finalOne;
  // 資料ごとの答えから、「近く」の知らせを作る。まとめる計算は本物
  const findNearby = ({ monuments, border, walk }) => {
    const F = KonjakuFindNearby, answers = { monuments, border, walk }, nearby = F.createNearby();
    for (const source of [F.createMonumentSource(null), F.createWalkSource(null), F.createBorderSource(null)])
      nearby.register({ kind: source.kind, toItems: source.toItems, find: () => (answers[source.kind] === undefined ? new Promise(() => {}) : answers[source.kind]) });
    let found; nearby.subscribe((latest) => { found = latest; }); nearby.moveTo({ lon: 139.7996, lat: 35.6719 });
    return found;
  };
  const showNearby = (r, id) => { finalOne = r; listItems.update(KonjakuNearbyWords.nearby(findNearby({ monuments: r.monument, border: r.border, walk: { state: "empty", value: null } })), id); };
  const FUKAGAWA = async () => KonjakuFindNearby.createMonumentSource(KonjakuMonument.createMonuments({ readOutside: KonjakuOutsideReader.createOutsideReader({ fetch: (...given) => fetch(...given), timeoutMs: KonjakuStatic.TIMEOUT_MS }).read }).readAll).find({ lon: 139.7996, lat: 35.6719 }, {});
  Object.assign(globalThis, { border, pressed, listItems, showNearby, findNearby, FUKAGAWA });   // 検査の側から使う
  Object.defineProperty(globalThis, "finalOne", { get: () => finalOne });
</script></html>`;

export const CASES = [];
const addCase = (name, check, more = {}) => CASES.push({
  name: `「近く」の部品: ${name}`, path: path, origin: NEXT_BASE, viewport: { width: 390, height: 844 }, ...more,
  async setup(page) {
    await page.route(NEXT_BASE + path, (r) => r.fulfill({ contentType: "text/html; charset=utf-8", body: HTML }));
    await more.setup?.(page);
  },
  async check(page, reqs) {
    const text = await check(page);
    const outside = reqs.filter((u) => /^https?:/.test(u) && !u.startsWith(NEXT_BASE));
    must(!outside.length, `部品が外へ出ている: ${outside[0]}`);
    return text;
  },
});
const both = (page) => page.evaluate(async () => showNearby({ monument: await FUKAGAWA(), border: border }, "border"));

addCase("碑と境目を近い順に出し、断りが先に読まれる", async (page) => {
  await both(page);
  const r = await page.evaluate(() => ({
    name: [...near.querySelectorAll(".near-list__name")].map((e) => e.textContent),
    nearItem: near.innerText,
  }));
  must(r.name.join() === "復興記念碑,旧水部と水部の境目です,地蔵菩薩大慈大悲碑,波除碑", `並びが違う: ${r.name}`);
  must(r.nearItem.startsWith("碑があっても、この場所が被災したとは限りません。"), `一覧の前の字が違う: ${r.nearItem.slice(0, 60)}`);
  must(r.nearItem.indexOf("500m以内の碑を、近い順に 3 つまで") > r.nearItem.indexOf("波除碑"), "探した範囲を、一覧の下で言っていない");
  return `${r.name.length} 行・断りから`;
});

addCase("キーボードで選べ、選んだことが色のほかでも分かり、読み直しても居場所を失わない", async (page) => {
  await both(page);
  await page.evaluate(() => showNearby(finalOne, null));
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  const r = await page.evaluate(() => {
    const selectedRow = near.querySelector('[aria-pressed="true"]'), otherItem = near.querySelector('[aria-pressed="false"]');
    return { pressed, isStaying: document.activeElement === selectedRow, count: near.querySelectorAll('[aria-pressed="true"]').length,
      frame: [getComputedStyle(selectedRow).borderTopWidth, getComputedStyle(otherItem).borderTopWidth],
      outline: getComputedStyle(document.activeElement).outlineStyle };
  });
  must(r.pressed.join() === "border" && r.count === 1, `選んだものが違う: ${JSON.stringify(r)}`);
  must(r.isStaying, "描き直したあと、選んだ行にフォーカスが無い");
  must(r.frame[0] !== r.frame[1], "選んだ行が色でしか分からない");
  must(r.outline !== "none", "フォーカスの輪郭が無い");
  return `Enter で ${r.pressed}・枠 ${r.frame.join(" / ")}`;
});

addCase("読めないときは「無い」と言わず、押せば調べ直しを頼む", async (page) => {
  await page.evaluate(() => showNearby({ monument: null, border: null }));
  const text = await page.evaluate(() => near.innerText);
  must(!text.includes("ありません"), `読めないのに「無い」と言う: ${text}`);
  must(text.includes("災害の碑を、うまく読み込めませんでした") && text.includes("土地の境目を、うまく読み込めませんでした") && text.split("うまく読み込めませんでした").length === 3, `読めなかったと言わない: ${text}`);
  for (const b of await page.getByRole("button", { name: "もう一度調べる" }).all()) await b.click();
  must(await page.evaluate(() => pressed.join()) === "retry", "調べ直しを頼めない");
  // 押した口が消えても、フォーカスは器の中に残る
  const remaining = await page.evaluate(() => {
    near.querySelector("button").focus(); showNearby({});
    return near.contains(document.activeElement);
  });
  must(remaining, "調べ直しを押したあと、フォーカスが外へ飛ぶ");
  return "2 つとも、分かっていないと言う";
});

addCase("碑が無く、境目が分からないときは、碑の 1 文と出典だけになり、前の場所の字も「無い」も出さない", async (page) => {
  await both(page);
  const r = await page.evaluate(() => {
    const before = near.innerText, answer = { monument: { state: "empty", value: null, asOf: "2001-02-03" }, border: { state: "empty", reason: "noLandformHere", value: null } };
    showNearby(answer);
    return { before, headline: KonjakuNearbyWords.fit(findNearby({ monuments: answer.monument, border: answer.border, walk: { state: "empty", value: null } }))?.lead, list: near.innerText.trim(), buttons: near.querySelectorAll("button").length };
  });
  must(r.before.includes("復興記念碑"), "前の場所の字が出ていない（この検査が何も見ていない）");
  must(r.headline === "500m以内に、国土地理院に登録された碑はありません（2001年2月3日時点）", `答えの段の字が違う: ${r.headline}`);
  must(r.list === "出典 国土地理院「自然災害伝承碑」" && !r.buttons, `一覧に、出典のほかのものが在る: ${JSON.stringify(r)}`);
  return `${r.headline}・${r.list}`;
});

addCase("出すものが無いときは、前の場所の字を残さない", async (page) => {
  await both(page);
  // 碑も境目も無い場所。器を空にする。
  const rest = await page.evaluate(() => {
    const before = near.childElementCount;
    showNearby({ monument: { state: "empty", value: null }, border: { state: "empty", reason: "borderBeyondLimit", value: null } });
    return { before, nearby: near.childNodes.length };
  });
  must(rest.before === 1 && rest.nearby === 0, JSON.stringify(rest));
  return "碑も境目も無い場所";
});

addCase("出典の字を HTML として読まない", async (page) => {
  const n = await page.evaluate(async () => {
    const bannedText = '<img src=x onerror="window.__pwned=1">';
    const m = await FUKAGAWA();
    m.value[0].subject.name = m.value[0].subject.disasterName = bannedText;
    // 境目の名は、区分の表に在る字だけ。表にこの字が入った形を、描く直前の行に作る
    const list = KonjakuNearbyWords.nearby(findNearby({ monuments: m, border }));
    list.items.find(({ id }) => id === "border").name = bannedText;
    listItems.update(list);
    return { image: document.querySelectorAll("img").length, text: document.body.innerText.split("<img").length - 1 };
  });
  must(n.image === 0 && n.text >= 3, `HTML として読まれている: ${JSON.stringify(n)}`);
  return `字のまま ${n.text} か所`;
});

// 幅 320 と、字 200%（根の字 16 → 32px）。段は rem なので、根を変えると全部が追いてくる。
for (const [name, width, root] of [["幅 320", 320, 16], ["幅 320・字 200%", 320, 32], ["幅 390・字 200%", 390, 32]])
  addCase(`${name}で切れず、押せるものが 44×44 を割らない`, async (page) => {
    await page.evaluate((n) => { document.documentElement.style.fontSize = `${n}px`; }, root);
    const measure = () => page.evaluate(() => {
      const whole = [...document.querySelectorAll("#near *")];
      return {
        x: document.documentElement.scrollWidth - innerWidth,
        clipped: whole.filter((e) => e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== "inline").map((e) => e.className),
        outside: whole.filter((e) => e.getBoundingClientRect().right > innerWidth).map((e) => e.className),
        small: [...document.querySelectorAll("button, a")].map((e) => e.getBoundingClientRect())
          .filter((b) => b.width < 44 || b.height < 44).map((b) => `${b.width}×${b.height}`),
        pressable: document.querySelectorAll("button, a").length,
      };
    });
    await both(page);
    const a = await measure();
    await page.evaluate(() => showNearby({ monument: null, border: null }));
    const b = await measure();
    for (const r of [a, b]) must(r.x <= 0 && !r.clipped.length && !r.outside.length && !r.small.length, JSON.stringify(r));
    must(a.pressable === 4 && b.pressable === 1, `押せるものの数が違う: ${a.pressable} / ${b.pressable}`);
    return `押せるもの ${a.pressable} + ${b.pressable} とも 44×44 以上`;
  }, { viewport: { width, height: 700 } });
