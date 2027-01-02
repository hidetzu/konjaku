// 実描画 — /privacy の文と、画面が実際に話す相手が合っているか。
//
// 文は、画面から読む。相手は、画面を動かして、出ていった要求から集める。
//   文だけ・動きだけを変えると落ちる。外の資料は、すべてここで返す。
import { NEXT_BASE, must } from "./lib.mjs";
import { SP, TOYOSU, waitAnswer } from "./lib-page.mjs";
import { handoffEndpoint } from "./lib-saved.mjs";
import { ALL_READ, createPlace } from "./fake/land.mjs";
import { withFakeLand } from "./fake/open.mjs";
import { PLACES } from "./fake/places.mjs";
import { waitUntil } from "./wait-until.mjs";
import { loaded, placeA, placeB, replyOutside, put } from "./saved/read-wide.mjs";

export const CASES = [];
const counterpartName = ["国土地理院", "防災科学技術研究所", "Cloudflare", "国土交通省", "Google"];
const words = "北砂三丁目";
const isWide = { width: 1280, height: 800 }, isNarrow = { width: 390, height: 844 };
// 足元の答えが出て、保存できるようになったところ
const hasAnswered = (page) => page.waitForFunction(() => !document.getElementById("share").hidden, null, { timeout: 20000 });
const arrange = (s) => [...s].sort().join("・") || "（なし）";

// 文から、「いつ」と「だれに」を読む。
const readSentence = (page) => page.evaluate(async ([name, BASE]) => {
  const d = new DOMParser().parseFromString(await (await fetch(`${BASE}/privacy`)).text(), "text/html");
  const section = [...d.querySelectorAll("section")].find((s) => /伝わりますか/.test(s.querySelector("h2")?.textContent));
  const isThere = (t) => name.filter((n) => t.replace(/「[^」]*」/g, "").includes(n));
  const levels = [...section.querySelectorAll("p")].map((p) => p.textContent);
  return {
    always: isThere(levels[0]), alsoWords: /検索すると、入れた言葉も伝わります/.test(levels[0]),
    scene: [...section.querySelectorAll("li")].map((li) => ({ whenAt: li.querySelector("b").textContent, who: isThere(li.textContent) })),
    alsoSaved: /場所を保存するか、くわしく見ると、町の名前を調べるために、その場所も伝わります/.test(levels[0]),
    onDevice: Object.fromEntries(Object.entries({ "場所": /^最後に見ていた場所と/, "結果": /調べた結果、/, "明るさ": /選んだ明るさも/ }).map(([k, r]) => [k,
      [...d.querySelectorAll("main p")].flatMap((p) => p.textContent.split("。")).some((x) => /お使いの端末に残します$/.test(x) && r.test(x))])),
    together: levels.some((t) => /どの相手にも、IP アドレスと端末の種類が一緒に伝わります/.test(t)),
  };
}, [counterpartName, NEXT_BASE]);

// 出ていった要求を集める。
const collect = async (page) => {
  const linkTarget = [];
  await replyOutside(page);
  await page.route("https://www.j-shis.bosai.go.jp/**", (r) => r.fulfill({ status: 503, headers: { "access-control-allow-origin": "*" }, body: "" }));   // 節は出る
  await page.context().route(/disaportal\.gsi\.go\.jp|www\.google\.com/, (r) => r.fulfill({ status: 200, contentType: "text/html", body: "" }));
  await page.route("**/address-search/AddressSearch**", (r) => r.fulfill({ status: 200, contentType: "application/json",
    headers: { "access-control-allow-origin": "*" },
    body: JSON.stringify([{ geometry: { type: "Point", coordinates: [placeB.lon, placeB.lat] }, properties: { title: words, dataSource: "1", addressCode: "13108" } }]) }));
  await page.route(`${NEXT_BASE}/api/events`, (r) => r.fulfill({ status: 204, body: "" }));
  page.context().on("request", (q) => {
    const u = new URL(q.url());
    linkTarget.push({ addressee: u.origin === NEXT_BASE ? "自分" : u.hostname, path: u.pathname, body: q.postData() ?? "", url: q.url(), referer: q.headers().referer ?? "",
      text: decodeURIComponent([q.url(), q.headers().referer ?? "", q.postData() ?? ""].join(" ")) });
  });
  return linkTarget;
};
const carriesPlace = (text) => /[?&]ll=/.test(text) || [placeA, placeB].some((p) => [p.lat, p.lon].some((n) => text.includes(n.toFixed(3))));
// 自分のサイトへの要求は、場所が載ったものだけを「Cloudflare に伝わった」と数える。知らない相手は、そのままの名で残す。
const who = (linkTarget) => new Set(linkTarget.filter((r) => r.addressee !== "自分" || carriesPlace(r.text)).map((r) =>
  r.addressee === "自分" ? "Cloudflare" : r.addressee === "disaportal.gsi.go.jp" ? "国土交通省" : r.addressee === "www.google.com" ? "Google"
    : /(^|\.)gsi\.go\.jp$/.test(r.addressee) ? "国土地理院" : /(^|\.)j-shis\.bosai\.go\.jp$/.test(r.addressee) ? "防災科学技術研究所" : r.addressee));

// 碑の束と散歩道は、全国の分を 1 つで読む。見ている地方ごとに分けたり、場所を添えたりすると、どこを見ているかが伝わる
//   あとから読む物は、動かし終えるまで止めておく。場所が、いま開いている URL に入ったあとの頼み方を見るため
{
  let linkTarget = null, release = () => {};
  CASES.push({
    name: "地図を別の地方へ動かしても、このサイトへの通信に、場所も地方の番号も出ない", path: "/", origin: NEXT_BASE, viewport: isNarrow,
    async setup(page) {
      linkTarget = await collect(page);
      const moved = new Promise((done) => { release = done; });
      await page.route(/\/(data\/(monument|walk)|infra\/nearby\/)/, async (route) => { await moved; await route.continue(); });
    },
    async check(page) {
      const kanazawa = { lat: 36.5613, lon: 136.6563 };
      await hasAnswered(page);
      await page.evaluate(({ lat: latitude, lon: longitude }) => Object.defineProperty(navigator, "geolocation", { configurable: true, value: { getCurrentPosition: (done) => done({ coords: { latitude, longitude } }) } }), kanazawa);
      await page.click("#here");
      await page.waitForFunction((lat) => new URL(document.getElementById("deepLink").href).searchParams.get("ll")?.startsWith(lat), String(kanazawa.lat));
      must(await page.evaluate((lat) => new URL(location.href).searchParams.get("ll")?.startsWith(lat), String(kanazawa.lat)), "開いている URL に、場所が入っていない（この検査が何も見ていない）");
      release();
      // 碑と散歩道は、最初の答えのあとに、見かたに関わらず読む
      const own = () => linkTarget.filter(({ addressee }) => addressee === "自分"), countOf = (folder) => own().filter(({ path }) => path.startsWith(folder)).length;
      await waitUntil(() => [countOf("/data/monument/"), countOf("/data/walk")], ([monuments, walks]) => monuments > 0 && walks > 0, { label: "碑の束と散歩道を読む" });
      const told = own().filter(({ text }) => carriesPlace(text) || text.includes("36.56") || text.includes("136.65") || /\d+\/\d+\.json|tiles\.json/.test(text));
      must(!told.length, `場所か地方の番号が、このサイトへの通信に出ている: ${told.map(({ text }) => text)}`);
      return `${own().length} 本の通信`;
    },
  });
}

const readingPage = /「くわしく」の内容を表示/, link = /場所の入ったリンク/, single = /スマホで保存した 1 件/, chosen = /地図で場所を選んだあとに、今昔のページやデータを読み込んだとき/, guidance = /「重ねるハザードマップ」/, streetView = /「Google ストリートビュー」/;
const readingShown = (page) => page.waitForFunction(() => document.querySelector("#timeSec")?.hidden === false && document.querySelector("#term")?.textContent, null, { timeout: 20000 });
const send = async (page) => { await page.evaluate(() => scrollTo({ top: document.body.scrollHeight, behavior: "instant" })); await page.waitForTimeout(1200); };

// 外のページへのリンクを押す。押す前に伝わっていないことを見て、押したあとの相手を残す。読む画面が先に頼んでいた資料は数えない
const isReading = ({ addressee }) => addressee === "自分" || /(^|\.)(gsi|j-shis\.bosai)\.go\.jp$/.test(addressee);
const pressLink = (host, whom, given) => async (page, linkTarget) => {
  await readingShown(page);
  const link = page.locator(`a[href*="${host}"]`).first();
  await link.waitFor();
  must(!who(linkTarget).has(whom), `押す前に、${whom}へ伝わっている`);
  linkTarget.length = 0;
  const [opened] = await Promise.all([page.context().waitForEvent("page"), link.click()]);
  await opened.waitForLoadState(); await opened.close();
  const told = linkTarget.filter((one) => one.addressee === host || !isReading(one)), asked = told.filter((one) => one.addressee === host);
  must(asked.length && (given || asked.every((one) => carriesPlace(one.text))), `押しても、${whom}へ場所が伝わっていない`);
  for (const one of given ? asked : []) {
    const sent = [...new URL(one.url).searchParams].map(([key, value]) => `${key}=${value}`);
    must(arrange(sent) === arrange(given) && !one.body && !/[?&]ll=/.test(one.referer), `${whom}へ、場所のほかの物を渡している: ${sent} ／ ${one.referer}`);
  }
  linkTarget.splice(0, linkTarget.length, ...told);
};

const cache = { items: [placeA, placeB] };
for (const { name, path, viewport = isWide, isHit, wideList, onlyPressed, move } of [
  { name: "地図を動かして、住所を検索する", path: "/", viewport: isNarrow, isHit: [chosen], async move(page, linkTarget, sentence) {
    await hasAnswered(page);
    await page.mouse.click(150, 200); await page.waitForTimeout(800);
    await page.fill("#q", words); await page.press("#q", "Enter");
    await page.click(".search-box__item"); await page.waitForTimeout(1200);
    must(sentence.alsoWords === linkTarget.some((r) => r.addressee === "msearch.gsi.go.jp" && r.text.includes(words)), "検索の言葉が国土地理院に伝わることが、文と合わない");
    await page.reload(); await hasAnswered(page);
  } },
  { name: "場所の入ったリンクを開く", path: `/?ll=${placeA.lat},${placeA.lon}`, viewport: isNarrow, isHit: [link], move: hasAnswered },
  { name: "読む画面を開く", path: `/deep?ll=${placeA.lat},${placeA.lon}`, isHit: [readingPage], async move(page) { await readingShown(page); await send(page); } },
  { name: "スマホで、保存した 1 件を開く", path: "/saved", viewport: isNarrow, isHit: [single], async move(page, linkTarget) {
    await page.locator("#listItems a").first().waitFor(); await page.waitForTimeout(500);
    must(!who(linkTarget).size, `一覧を開いただけで、場所が伝わっている: ${arrange(who(linkTarget))}`);
    await page.locator("#listItems a").first().click(); await page.waitForURL(/[?&]ll=/); await hasAnswered(page);
  } },
  { name: "広い画面で、保存した場所を開く", path: "/saved", isHit: [readingPage], wideList: true, async move(page) { await readingShown(page); await send(page); } },
  { name: "重ねるハザードマップを押す", path: `/deep?ll=${placeA.lat},${placeA.lon}`, isHit: [guidance], onlyPressed: true, move: pressLink("disaportal.gsi.go.jp", "国土交通省") },
  { name: "Google ストリートビューを押す", path: `/deep?ll=${placeA.lat},${placeA.lon}`, isHit: [streetView], onlyPressed: true, move: pressLink("www.google.com", "Google", ["api=1", "map_action=pano", `viewpoint=${placeA.lat},${placeA.lon}`]) },
]) {
  let linkTarget = null;
  CASES.push({
    name: `/privacy の言う相手と、実際に話す相手が合う: ${name}`, path, origin: NEXT_BASE, viewport,
    async setup(page) { linkTarget = await collect(page); await put(page, cache.items); },
    async check(page) {
      const sentence = await readSentence(page);
      must(sentence.together, "IP アドレスと端末の種類が一緒に伝わることを、言っていない");
      for (const x of sentence.scene) must([readingPage, link, single, chosen, guidance, streetView].some((r) => r.test(x.whenAt)), `動きで確かめていない場面が、文に在る: ${x.whenAt}`);
      const say = new Set(onlyPressed ? [] : sentence.always);
      for (const r of isHit ?? []) {
        const x = sentence.scene.find((x) => r.test(x.whenAt));
        must(x, `この場面を、文が言っていない: ${r}`);
        for (const n of x.who) say.add(n);
      }
      await move(page, linkTarget, sentence);
      const actually = who(linkTarget);
      // 広い画面の一覧では、場所を URL に入れないので、Cloudflare には伝わらない。文は「くわしく」の 1 行にまとめ、多めに言っている
      if (wideList) { must(!actually.has("Cloudflare"), "広い画面の一覧から、場所が Cloudflare に伝わっている"); say.delete("Cloudflare"); }
      must(arrange(say) === arrange(actually), `文は「${arrange(say)}」、実際は「${arrange(actually)}」`);
      // どの場面でも: 押していないのに一覧を送らない。記録に、場所も言葉も入れない
      must(!linkTarget.some((r) => r.path.startsWith("/api/handoff")), "「合言葉で共有」を押していないのに、サーバへ送っている");
      for (const r of linkTarget.filter((r) => r.path === "/api/events"))
        must(!carriesPlace(r.text) && !r.text.includes(words) && ![placeA, placeB].some((p) => r.text.includes(p.name)), `記録に場所か言葉が入っている: ${r.text}`);
      return arrange(actually);
    },
  });
}

{
  let linkTarget = null;
  // 端末に残る物の鍵 → 文の言い方。ここに無い鍵が残ったら、文に書いていない物を残している
  const leftBehind = [[/^konjaku-next-saved-v1$/, "保存"], [/^konjaku-visit-v1$/, "目印"], [/^konjaku-place-v1$/, "場所"],
    [/^konjaku:land:/, "結果"], [/^konjaku:theme$/, "明るさ"]];
  CASES.push({
    name: "/privacy の言うとおり、保存した場所は国土地理院だけに伝わり、端末に残す物は、文に並べた物で全部", path: "/", origin: NEXT_BASE, viewport: isWide,
    async setup(page) { linkTarget = await collect(page); },
    async check(page) {
      const sentence = await readSentence(page);
      await hasAnswered(page);
      await page.mouse.click(700, 300); await page.waitForTimeout(1200); await hasAnswered(page);
      const here = await page.evaluate(() => JSON.parse(sessionStorage.getItem("konjaku-place-v1")));
      const isListed = (r) => [here.lat, here.lon].every((n) => r.text.includes(n.toFixed(6).slice(0, -2)));   // 小数 4 桁まで。丸めると、送った数の頭と合わないことがある
      must(!linkTarget.some(isListed), "保存する前に、選んだ場所の緯度・経度を送っている");
      await page.click("#save"); await page.waitForTimeout(1200);
      const sent = [...new Set(linkTarget.filter(isListed).map((r) => r.addressee))];
      must(sent.every((h) => /(^|\.)gsi\.go\.jp$/.test(h)), `保存した場所が、国土地理院のほかにも伝わっている: ${sent}`);
      must(sentence.alsoSaved === (sent.length > 0), `保存すると国土地理院に伝わることが、文と合わない（実際は「${sent}」）`);

      await page.locator(".menu__btn").click(); await page.selectOption("#themeSelect", "dark");
      await page.goto(`${NEXT_BASE}/deep?ll=${placeA.lat},${placeA.lon}`); await readingShown(page); await send(page);
      const leftOver = await page.evaluate(async () => ({
        key: [...Object.keys(localStorage), ...Object.keys(sessionStorage)], cookies: document.cookie,
        cached: await caches.keys(), vault: (await indexedDB.databases()).map((d) => d.name), staff: (await navigator.serviceWorker.getRegistrations()).length,
      }));
      must(!leftOver.cookies && !(await page.context().cookies()).length && !leftOver.cached.length && !leftOver.vault.length && !leftOver.staff,
        `文に無い置き方で端末に残している: ${JSON.stringify(leftOver)}`);
      const name = new Set(leftOver.key.map((k) => leftBehind.find(([r]) => r.test(k))?.[1] ?? `文に無い ${k}`));
      must(![...name].some((x) => x.startsWith("文に無い")), `端末に残している: ${arrange(name)}`);
      must(name.has("保存") && name.has("目印"), `保存か目印が残っていない（この検査が見ていない）: ${arrange(name)}`);
      for (const [k, say] of Object.entries(sentence.onDevice)) must(say === name.has(k), `端末に「${k}」を残すことが、文と合わない（残った物は「${arrange(name)}」）`);
      return `${sent} ／ ${arrange(name)}`;
    },
  });
}

{
  let linkTarget = null;
  // 1 件に、残せる物をすべて持たせる。知らない物も 1 つ持たせ、送る側がそれを混ぜないことも見る
  const sentThing = [{ ...placeA, meiji: "河川・湖沼・海面", others: "知らない物" }, { ...placeB, meiji: null }];
  // 送った並びの 1 つずつ → 文の言い方。増えたら、文を直してから足す（明治期の区分も「土地の区分」）
  const orderName = [["lat", "場所"], ["lon", "場所"], ["name", "町の名前"], ["value", "土地の区分"], ["at", "保存した時刻"], ["meiji", "土地の区分"]];
  CASES.push({
    name: "/privacy の言うとおり、「合言葉で共有」を押したときだけ、保存した場所を全部、文に並べた物だけと一緒に送る", path: "/saved", origin: NEXT_BASE, viewport: isNarrow,
    async setup(page) {
      linkTarget = await collect(page); await put(page, sentThing); await handoffEndpoint(page);
      await page.addInitScript(() => { delete window.CompressionStream; });   // 送った中身を、そのまま読むため
    },
    async check(page) {
      const button = () => linkTarget.filter((r) => r.path.startsWith("/api/handoff"));
      await page.locator("#crossDev").waitFor(); await page.waitForTimeout(500);
      must(!button().length, "押す前に送っている");
      // 板を開いて閉じただけでは、サーバへ 1 本も送らない
      const before = linkTarget.length;
      await page.locator("#crossDev").click(); await page.locator("#byCode").waitFor(); await page.waitForTimeout(500);
      await page.locator("#codeClose").click(); await page.waitForTimeout(500);
      must(linkTarget.length === before, `板を開いて閉じただけで送っている: ${linkTarget.slice(before).map((r) => r.path)}`);
      await page.locator("#crossDev").click(); await page.locator("#byCode").click(); await page.waitForFunction(() => document.getElementById("codeWord").textContent.trim().length > 3);
      must(button().length === 1, `${button().length} 回送っている`);
      // 読む側（fromText）は知らない物を捨てるので、使わない。送った字を、そのまま開く
      const body = JSON.parse(button()[0].body);
      must(Object.keys(body).join() === "payload" && body.payload[0] === "1", `送った形が違う: ${button()[0].body.slice(0, 80)}`);
      const sent = JSON.parse(Buffer.from(body.payload.slice(1), "base64url").toString("utf8"));
      const expectation = sentThing.map((p) => orderName.map(([k]) => p[k]));
      must(JSON.stringify(sent) === JSON.stringify(expectation), `送った中身が、全件の「${[...new Set(orderName.map(([, name]) => name))].join("・")}」で全部ではない: ${JSON.stringify(sent)}`);
      const say = await page.evaluate(async (BASE) => {
        const d = new DOMParser().parseFromString(await (await fetch(`${BASE}/privacy`)).text(), "text/html");
        return [...d.querySelectorAll("main p")].flatMap((p) => p.textContent.split("。")).find((x) => /^保存した.*今昔のサーバに送ります$/.test(x)) ?? "";
      }, NEXT_BASE);
      const items = say.replace(/と一緒に、今昔のサーバに送ります$/, "").replace(/^保存した場所を全部/, "場所").split("、");
      const nameEntries = [...new Set(orderName.map(([, x]) => x))];
      must(arrange(items) === arrange(nameEntries), `文は「${arrange(items)}」、送った物は「${arrange(nameEntries)}」`);
      return `${sent.length} 件 ／ ${nameEntries.join("・")}`;
    },
  });
}

for (const [width, fontScale] of [[320, 1], [390, 1], [1280, 1], [320, 2]]) CASES.push({
  // 前の版に在った番号（#p4 など）で来ても、ページの頭が出る
  name: `/privacy が、切れずに頭から読める（幅 ${width}${fontScale > 1 ? "・字 200%" : ""}）`, path: "/privacy#p4", origin: NEXT_BASE, viewport: { width: width, height: 800 },
  async check(page) {
    await page.evaluate((fontScale) => { document.documentElement.style.fontSize = `${fontScale * 100}%`; }, fontScale);
    const r = await page.evaluate(() => ({
      y: scrollY, x: document.documentElement.scrollWidth - innerWidth,
      clipped: [...document.querySelectorAll("main *")].filter((e) => { const b = e.getBoundingClientRect(); return !e.checkVisibility() || b.left < 0 || b.right > innerWidth + .5; }).map((e) => e.textContent.slice(0, 12)),
      answer: [...document.querySelectorAll("main h2 + p > b:first-child")].filter((b) => +getComputedStyle(b).fontWeight >= 600).length,
      query: document.querySelectorAll("main h2").length,
    }));
    must(r.y === 0 && r.x <= 0 && !r.clipped.length, `頭が出ていないか、切れている: ${JSON.stringify(r)}`);
    must(r.query > 0 && r.answer === r.query, `太字の答えが足りない: ${r.answer} / ${r.query}`);
    return `問い ${r.query}`;
  },
});

// ---- 何を、いつ頼むか ----
//   相手の住所と、送る中身は、静的と計算の検査が見る。ここで見るのは、押すまで頼まないことだけ。
//   数えるのは、作り物のリポジトリが頼まれた回数。町の名前・絵・預ける口は作り物を通らないので、出ていった要求を数える。
const SAVED_LAND = { places: [placeA, placeB].map((one) => createPlace(one.name, `${one.lat},${one.lon}`, ALL_READ)), townName: "偽物町" };
const LAND_SOURCES = ["landform", "landCover", "photos", "elevation", "ground", "monuments", "walks", "addresses"];
const watchSent = (page) => {
  const sent = [];
  page.on("request", (request) => sent.push(request));
  return { count: (part) => sent.filter((one) => one.url().includes(part)).length, own: () => sent.filter((one) => one.url().startsWith(NEXT_BASE)), outside: () => sent.filter((one) => /^https?:/.test(one.url()) && !one.url().startsWith(NEXT_BASE)) };
};

CASES.push(withFakeLand(SAVED_LAND, {
  name: "保存した一覧を開いただけでは、どこにも頼まず、預けもしない。1 件を開くと、場所を調べる", path: "/saved", origin: NEXT_BASE, viewport: isNarrow,
  async setup(page) { page.sent = watchSent(page); await put(page, [placeA, placeB]); },
  async check(page, _requests, replies) {
    const rows = page.locator("#listItems a"), count = () => LAND_SOURCES.map((name) => replies.countAsked(name)).reduce((sum, one) => sum + one, page.sent.outside().length);
    await rows.nth(1).waitFor(); await replies.waitForEnd();
    must(count() === 0, `一覧を開いただけで、場所を ${count()} 回調べている`);
    must(page.sent.count("/api/handoff") === 0, "「合言葉で共有」を押していないのに、預けている");
    await rows.first().click(); await page.waitForURL(/[?&]ll=/); await waitAnswer(page); await replies.waitForEnd();
    must(count() > 0, "1 件を開いても、場所を調べていない（この検査が何も見ていない）");
    must(page.sent.count("/api/handoff") === 0, "1 件を開いただけで、預けている");
    return `開いたあと ${count()} 回`;
  },
}));

CASES.push(withFakeLand({ places: PLACES, townName: "偽物町" }, {
  name: "町の名前は、場所を選んだだけでは頼まず、「保存」を押したら 1 回だけ頼む", path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport: SP,
  async setup(page) { page.sent = watchSent(page); },
  async check(page, _requests, replies) {
    const count = () => page.sent.count("LonLatToAddress"), before = () => page.evaluate(() => sessionStorage.getItem("konjaku-place-v1"));
    await waitAnswer(page); await replies.waitForEnd();
    const first = await before();
    await page.mouse.click(150, 200); await replies.waitForEnd();
    must(await before() !== first, "地図を押しても、場所が替わらない（この検査が何も見ていない）");
    must(count() === 0, `「保存」を押す前に、町の名前を ${count()} 回頼んでいる`);
    await page.locator("#save").click(); await replies.waitForEnd();
    must(count() === 1, `「保存」を押したら、町の名前を ${count()} 回頼んだ`);
    return "0 回 → 1 回";
  },
}));

for (const [name, saved, expected] of [["くわしく画面を開くと、文の言うとおり、町の名前を国土地理院へ 1 回だけ頼む", [placeB], { shown: "偽物町", asked: 1 }],
  ["保存した場所をくわしく画面で開くと、残した名前を出し、町の名前を外へ頼まない", [placeA, placeB], { shown: placeA.name, asked: 0 }]])
  CASES.push(withFakeLand(SAVED_LAND, {
    name, path: `/deep?ll=${placeA.lat},${placeA.lon}`, origin: NEXT_BASE, viewport: SP,
    async setup(page) { page.sent = watchSent(page); await put(page, saved); },
    async check(page, _requests, replies) {
      await readingShown(page); await replies.waitForEnd();
      const shown = await waitUntil(() => page.evaluate(() => document.getElementById("place").textContent), (text) => text === expected.shown, { label: "町の名前" });
      const asked = page.sent.outside().map((one) => new URL(one.url())).filter(({ pathname }) => pathname.includes("LonLatToAddress"));
      must(asked.length === expected.asked && asked.every(({ hostname }) => /(^|\.)gsi\.go\.jp$/.test(hostname)), `町の名前を頼んだ回数か相手が違う: ${asked}`);
      must((await readSentence(page)).alsoSaved, "くわしく見ると町の名前を調べることを、文が言っていない");
      return `${shown} ／ ${asked.length} 回`;
    },
  }));

CASES.push(withFakeLand({ places: PLACES, addresses: { [words]: [] } }, {
  name: "検索の言葉は、入れただけでは頼まず、決めたら 1 回だけ頼む", path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport: SP,
  async check(page, _requests, replies) {
    await waitAnswer(page); await replies.waitForEnd();
    await page.locator("#q").pressSequentially(words); await replies.waitForEnd();
    must(replies.countAsked("addresses") === 0, `決める前に、検索の言葉を ${replies.countAsked("addresses")} 回頼んでいる`);
    await page.locator("#q").press("Enter"); await replies.waitForEnd();
    must(replies.countAsked("addresses") === 1, `決めたら、検索の言葉を ${replies.countAsked("addresses")} 回頼んだ`);
    return "0 回 → 1 回";
  },
}));

CASES.push(withFakeLand(SAVED_LAND, {
  name: "広い画面の一覧で 1 件を開いても、今昔のサーバへの頼みに、場所が載らない", path: "/saved", origin: NEXT_BASE, viewport: isWide,
  async setup(page) { page.sent = watchSent(page); await put(page, [placeA, placeB]); },
  async check(page, _requests, replies) {
    await loaded(page, placeA); await replies.waitForEnd();
    await page.locator("#listItems a").nth(1).click(); await loaded(page, placeB); await replies.waitForEnd();
    const own = page.sent.own().map((one) => decodeURIComponent([one.url(), one.headers().referer ?? "", one.postData() ?? ""].join(" ")));
    must(own.some((text) => text.includes("/deep")), "読み物を借りていない（この検査が何も見ていない）");
    const leaks = own.filter(carriesPlace);
    must(!leaks.length, `今昔のサーバへの頼みに、場所が載っている: ${leaks.join(" ／ ")}`);
    return `${own.length} 回の頼み`;
  },
}));
