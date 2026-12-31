// 実描画 — /privacy の文と、画面が実際に話す相手が合っているか。
//
// 文は、画面から読む。相手は、画面を動かして、出ていった要求から集める。
//   文だけ・動きだけを変えると落ちる。外の資料は、すべてここで返す。
import { NEXT_BASE, must } from "./lib.mjs";
import { 合言葉の口 } from "./next.mjs";
import { 甲, 乙, 外を返す, put } from "./read-wide.mjs";

export const CASES = [];
const 相手の名 = ["国土地理院", "防災科学技術研究所", "Cloudflare", "国土交通省"];
const words = "北砂三丁目";
const isWide = { width: 1280, height: 800 }, isNarrow = { width: 390, height: 844 };
// 足元の答えが出て、保存できるようになったところ
const hasAnswered = (page) => page.waitForFunction(() => !document.getElementById("share").hidden, null, { timeout: 20000 });
const arrange = (s) => [...s].sort().join("・") || "（なし）";

// 文から、「いつ」と「だれに」を読む。
const 文を読む = (page) => page.evaluate(async ([name, BASE]) => {
  const d = new DOMParser().parseFromString(await (await fetch(`${BASE}/privacy`)).text(), "text/html");
  const 節 = [...d.querySelectorAll("section")].find((s) => /伝わりますか/.test(s.querySelector("h2")?.textContent));
  const いる = (t) => name.filter((n) => t.replace(/「[^」]*」/g, "").includes(n));
  const levels = [...節.querySelectorAll("p")].map((p) => p.textContent);
  return {
    いつも: いる(levels[0]), 言葉も: /検索すると、入れた言葉も伝わります/.test(levels[0]),
    場面: [...節.querySelectorAll("li")].map((li) => ({ いつ: li.querySelector("b").textContent, だれ: いる(li.textContent) })),
    保存も: /場所を保存すると、町の名前を調べるために、その場所も伝わります/.test(levels[0]),
    端末に: Object.fromEntries(Object.entries({ "場所": /^最後に見ていた場所と/, "結果": /調べた結果、/, "明るさ": /選んだ明るさも/ }).map(([k, r]) => [k,
      [...d.querySelectorAll("main p")].flatMap((p) => p.textContent.split("。")).some((x) => /お使いの端末に残します$/.test(x) && r.test(x))])),
    一緒に: levels.some((t) => /どの相手にも、IP アドレスと端末の種類が一緒に伝わります/.test(t)),
  };
}, [相手の名, NEXT_BASE]);

// 出ていった要求を集める。
const 集める = async (page) => {
  const linkTarget = [];
  await 外を返す(page);
  await page.route("https://www.j-shis.bosai.go.jp/**", (r) => r.fulfill({ status: 503, headers: { "access-control-allow-origin": "*" }, body: "" }));   // 節は出る
  await page.context().route(/disaportal\.gsi\.go\.jp/, (r) => r.fulfill({ status: 200, contentType: "text/html", body: "" }));
  await page.route("**/address-search/AddressSearch**", (r) => r.fulfill({ status: 200, contentType: "application/json",
    headers: { "access-control-allow-origin": "*" },
    body: JSON.stringify([{ geometry: { type: "Point", coordinates: [乙.lon, 乙.lat] }, properties: { title: words, dataSource: "1", addressCode: "13108" } }]) }));
  await page.route(`${NEXT_BASE}/api/events`, (r) => r.fulfill({ status: 204, body: "" }));
  page.context().on("request", (q) => {
    const u = new URL(q.url());
    linkTarget.push({ 宛: u.origin === NEXT_BASE ? "自分" : u.hostname, path: u.pathname, body: q.postData() ?? "",
      text: decodeURIComponent([q.url(), q.headers().referer ?? "", q.postData() ?? ""].join(" ")) });
  });
  return linkTarget;
};
const 場所が載る = (text) => /[?&]ll=/.test(text) || [甲, 乙].some((p) => [p.lat, p.lon].some((n) => text.includes(n.toFixed(3))));
// 自分のサイトへの要求は、場所が載ったものだけを「Cloudflare に伝わった」と数える。知らない相手は、そのままの名で残す。
const だれ = (linkTarget) => new Set(linkTarget.filter((r) => r.宛 !== "自分" || 場所が載る(r.text)).map((r) =>
  r.宛 === "自分" ? "Cloudflare" : r.宛 === "disaportal.gsi.go.jp" ? "国土交通省"
    : /(^|\.)gsi\.go\.jp$/.test(r.宛) ? "国土地理院" : /(^|\.)j-shis\.bosai\.go\.jp$/.test(r.宛) ? "防災科学技術研究所" : r.宛));

const 読む画面 = /「くわしく」の内容を表示/, link = /場所の入ったリンク/, single = /スマホで保存した 1 件/, guidance = /「重ねるハザードマップ」/;
const 読み物が出た = (page) => page.waitForFunction(() => document.querySelector("#timeSec")?.hidden === false && document.querySelector("#term")?.textContent, null, { timeout: 20000 });
const send = async (page) => { await page.evaluate(() => scrollTo({ top: document.body.scrollHeight, behavior: "instant" })); await page.waitForTimeout(1200); };

const cache = { items: [甲, 乙] };
for (const { name, path, viewport = isWide, isHit, 広い一覧, 動かす } of [
  { name: "地図を動かして、住所を検索する", path: "/", viewport: isNarrow, isHit: [], async 動かす(page, linkTarget, sentence) {
    await hasAnswered(page);
    await page.mouse.click(150, 200); await page.waitForTimeout(800);
    await page.fill("#q", words); await page.press("#q", "Enter");
    await page.click("#hits button"); await page.waitForTimeout(1200);
    must(sentence.言葉も === linkTarget.some((r) => r.宛 === "msearch.gsi.go.jp" && r.text.includes(words)), "検索の言葉が国土地理院に伝わることが、文と合わない");
  } },
  { name: "場所の入ったリンクを開く", path: `/?ll=${甲.lat},${甲.lon}`, viewport: isNarrow, isHit: [link], 動かす: hasAnswered },
  { name: "読む画面を開く", path: `/deep?ll=${甲.lat},${甲.lon}`, isHit: [読む画面], async 動かす(page) { await 読み物が出た(page); await send(page); } },
  { name: "スマホで、保存した 1 件を開く", path: "/saved", viewport: isNarrow, isHit: [single], async 動かす(page, linkTarget) {
    await page.locator("#listItems a").first().waitFor(); await page.waitForTimeout(500);
    must(!だれ(linkTarget).size, `一覧を開いただけで、場所が伝わっている: ${arrange(だれ(linkTarget))}`);
    await page.locator("#listItems a").first().click(); await page.waitForURL(/[?&]ll=/); await hasAnswered(page);
  } },
  { name: "広い画面で、保存した場所を開く", path: "/saved", isHit: [読む画面], 広い一覧: true, async 動かす(page) { await 読み物が出た(page); await send(page); } },
  { name: "重ねるハザードマップを押す", path: `/deep?ll=${甲.lat},${甲.lon}`, isHit: [guidance], async 動かす(page, linkTarget) {
    await 読み物が出た(page);
    must(!だれ(linkTarget).has("国土交通省"), "押す前に、国土交通省へ伝わっている");
    linkTarget.length = 0;
    const [開いた] = await Promise.all([page.context().waitForEvent("page"), page.locator('a[href*="disaportal"]').first().click()]);
    await 開いた.waitForLoadState(); await 開いた.close();
    // 押したことで伝わる相手だけを見る。読む画面が先に頼んでいた資料は、ここには数えない
    for (let i = linkTarget.length - 1; i >= 0; i--) if (linkTarget[i].宛 !== "disaportal.gsi.go.jp" || !場所が載る(linkTarget[i].text.replace(/%2C/g, ","))) linkTarget.splice(i, 1);
  } },
]) {
  let linkTarget = null;
  CASES.push({
    name: `/privacy の言う相手と、実際に話す相手が合う: ${name}`, path, origin: NEXT_BASE, viewport,
    async setup(page) { linkTarget = await 集める(page); await put(page, cache.items); },
    async check(page) {
      const sentence = await 文を読む(page);
      must(sentence.一緒に, "IP アドレスと端末の種類が一緒に伝わることを、言っていない");
      for (const x of sentence.場面) must([読む画面, link, single, guidance].some((r) => r.test(x.いつ)), `動きで確かめていない場面が、文に在る: ${x.いつ}`);
      const say = new Set(name === "重ねるハザードマップを押す" ? [] : sentence.いつも);
      for (const r of isHit ?? []) {
        const x = sentence.場面.find((x) => r.test(x.いつ));
        must(x, `この場面を、文が言っていない: ${r}`);
        for (const n of x.だれ) say.add(n);
      }
      await 動かす(page, linkTarget, sentence);
      const 実際 = だれ(linkTarget);
      // 広い画面の一覧では、場所を URL に入れないので、Cloudflare には伝わらない。文は「くわしく」の 1 行にまとめ、多めに言っている
      if (広い一覧) { must(!実際.has("Cloudflare"), "広い画面の一覧から、場所が Cloudflare に伝わっている"); say.delete("Cloudflare"); }
      must(arrange(say) === arrange(実際), `文は「${arrange(say)}」、実際は「${arrange(実際)}」`);
      // どの場面でも: 押していないのに一覧を送らない。記録に、場所も言葉も入れない
      must(!linkTarget.some((r) => r.path.startsWith("/api/handoff")), "「合言葉で共有」を押していないのに、サーバへ送っている");
      for (const r of linkTarget.filter((r) => r.path === "/api/events"))
        must(!場所が載る(r.text) && !r.text.includes(words) && ![甲, 乙].some((p) => r.text.includes(p.name)), `記録に場所か言葉が入っている: ${r.text}`);
      return arrange(実際);
    },
  });
}

{
  let linkTarget = null;
  // 端末に残る物の鍵 → 文の言い方。ここに無い鍵が残ったら、文に書いていない物を残している
  const 残る物 = [[/^konjaku-next-saved-v1$/, "保存"], [/^konjaku-visit-v1$/, "目印"], [/^konjaku-place-v1$/, "場所"],
    [/^konjaku:land:/, "結果"], [/^konjaku:theme$/, "明るさ"]];
  CASES.push({
    name: "/privacy の言うとおり、保存した場所は国土地理院だけに伝わり、端末に残す物は、文に並べた物で全部", path: "/", origin: NEXT_BASE, viewport: isWide,
    async setup(page) { linkTarget = await 集める(page); },
    async check(page) {
      const sentence = await 文を読む(page);
      await hasAnswered(page);
      await page.mouse.click(700, 300); await page.waitForTimeout(1200); await hasAnswered(page);
      const here = await page.evaluate(() => JSON.parse(sessionStorage.getItem("konjaku-place-v1")));
      const 載る = (r) => [here.lat, here.lon].every((n) => r.text.includes(n.toFixed(6).slice(0, -2)));   // 小数 4 桁まで。丸めると、送った数の頭と合わないことがある
      must(!linkTarget.some(載る), "保存する前に、選んだ場所の緯度・経度を送っている");
      await page.click("#save"); await page.waitForTimeout(1200);
      const 送った = [...new Set(linkTarget.filter(載る).map((r) => r.宛))];
      must(送った.every((h) => /(^|\.)gsi\.go\.jp$/.test(h)), `保存した場所が、国土地理院のほかにも伝わっている: ${送った}`);
      must(sentence.保存も === (送った.length > 0), `保存すると国土地理院に伝わることが、文と合わない（実際は「${送った}」）`);

      await page.locator(".menu__btn").click(); await page.selectOption("#themeSelect", "dark");
      await page.goto(`${NEXT_BASE}/deep?ll=${甲.lat},${甲.lon}`); await 読み物が出た(page); await send(page);
      const 残った = await page.evaluate(async () => ({
        key: [...Object.keys(localStorage), ...Object.keys(sessionStorage)], クッキー: document.cookie,
        cached: await caches.keys(), 庫: (await indexedDB.databases()).map((d) => d.name), 係: (await navigator.serviceWorker.getRegistrations()).length,
      }));
      must(!残った.クッキー && !(await page.context().cookies()).length && !残った.cached.length && !残った.庫.length && !残った.係,
        `文に無い置き方で端末に残している: ${JSON.stringify(残った)}`);
      const name = new Set(残った.key.map((k) => 残る物.find(([r]) => r.test(k))?.[1] ?? `文に無い ${k}`));
      must(![...name].some((x) => x.startsWith("文に無い")), `端末に残している: ${arrange(name)}`);
      must(name.has("保存") && name.has("目印"), `保存か目印が残っていない（この検査が見ていない）: ${arrange(name)}`);
      for (const [k, say] of Object.entries(sentence.端末に)) must(say === name.has(k), `端末に「${k}」を残すことが、文と合わない（残った物は「${arrange(name)}」）`);
      return `${送った} ／ ${arrange(name)}`;
    },
  });
}

{
  let linkTarget = null;
  // 1 件に、残せる物をすべて持たせる。知らない物も 1 つ持たせ、送る側がそれを混ぜないことも見る
  const 送る物 = [{ ...甲, meiji: "河川・湖沼・海面", others: "知らない物" }, { ...乙, meiji: null }];
  // 送った並びの 1 つずつ → 文の言い方。増えたら、文を直してから足す（明治期の区分も「土地の区分」）
  const 並びの名 = [["lat", "場所"], ["lon", "場所"], ["name", "町の名前"], ["value", "土地の区分"], ["at", "保存した時刻"], ["meiji", "土地の区分"]];
  CASES.push({
    name: "/privacy の言うとおり、「合言葉で共有」を押したときだけ、保存した場所を全部、文に並べた物だけと一緒に送る", path: "/saved", origin: NEXT_BASE, viewport: isNarrow,
    async setup(page) {
      linkTarget = await 集める(page); await put(page, 送る物); await 合言葉の口(page);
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
      const 送った = JSON.parse(Buffer.from(body.payload.slice(1), "base64url").toString("utf8"));
      const 望み = 送る物.map((p) => 並びの名.map(([k]) => p[k]));
      must(JSON.stringify(送った) === JSON.stringify(望み), `送った中身が、全件の「${[...new Set(並びの名.map(([, name]) => name))].join("・")}」で全部ではない: ${JSON.stringify(送った)}`);
      const say = await page.evaluate(async (BASE) => {
        const d = new DOMParser().parseFromString(await (await fetch(`${BASE}/privacy`)).text(), "text/html");
        return [...d.querySelectorAll("main p")].flatMap((p) => p.textContent.split("。")).find((x) => /^保存した.*今昔のサーバに送ります$/.test(x)) ?? "";
      }, NEXT_BASE);
      const items = say.replace(/と一緒に、今昔のサーバに送ります$/, "").replace(/^保存した場所を全部/, "場所").split("、");
      const nameEntries = [...new Set(並びの名.map(([, x]) => x))];
      must(arrange(items) === arrange(nameEntries), `文は「${arrange(items)}」、送った物は「${arrange(nameEntries)}」`);
      return `${送った.length} 件 ／ ${nameEntries.join("・")}`;
    },
  });
}

for (const [width, 倍] of [[320, 1], [390, 1], [1280, 1], [320, 2]]) CASES.push({
  // 前の版に在った番号（#p4 など）で来ても、ページの頭が出る
  name: `/privacy が、切れずに頭から読める（幅 ${width}${倍 > 1 ? "・字 200%" : ""}）`, path: "/privacy#p4", origin: NEXT_BASE, viewport: { width: width, height: 800 },
  async check(page) {
    await page.evaluate((倍) => { document.documentElement.style.fontSize = `${倍 * 100}%`; }, 倍);
    const r = await page.evaluate(() => ({
      y: scrollY, x: document.documentElement.scrollWidth - innerWidth,
      切れ: [...document.querySelectorAll("main *")].filter((e) => { const b = e.getBoundingClientRect(); return !e.checkVisibility() || b.left < 0 || b.right > innerWidth + .5; }).map((e) => e.textContent.slice(0, 12)),
      answer: [...document.querySelectorAll("main h2 + p > b:first-child")].filter((b) => +getComputedStyle(b).fontWeight >= 600).length,
      query: document.querySelectorAll("main h2").length,
    }));
    must(r.y === 0 && r.x <= 0 && !r.切れ.length, `頭が出ていないか、切れている: ${JSON.stringify(r)}`);
    must(r.query > 0 && r.answer === r.query, `太字の答えが足りない: ${r.answer} / ${r.query}`);
    return `問い ${r.query}`;
  },
});
