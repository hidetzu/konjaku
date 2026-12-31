// 実描画 — 保存した場所を読む画面（広い幅の /saved。左に一覧、右に読み物）。
//
// 外の資料は、すべてここで返す（国土地理院にも J-SHIS にも行かない）。
//   見ているのは画面の動きで、資料の中身ではない。
// 画面の字は書き写さない。字を直したときに、動きの検査まで落ちないように。
import { NEXT_BASE, must } from "./lib.mjs";
import { tileNumber } from "../map-math.mjs";
import { 合言葉の口 } from "./next.mjs";

export const 控えの鍵 = "konjaku-next-saved-v1";
export const 甲 = { lat: 35.67170, lon: 139.79650, name: "甲の町", value: "旧水部", at: 1788000000000 };
export const 乙 = { lat: 36.56200, lon: 136.66250, name: "乙の町", value: "台地", at: 1787900000000 };
export const 丙 = { lat: 43.06210, lon: 141.35440, name: "丙の町", value: "扇状地", at: 1787800000000 };
const 地図の = (p) => `./?ll=${p.lat.toFixed(5)},${p.lon.toFixed(5)}`;

// 場所ごとに違う区分を返す。混ざったときに、答えの字で分かる。
const landClass = new Map([[甲, "10701"], [乙, "10301"], [丙, "10501"]]);
const 何番 = (url) => /\/(\d+)\/(\d+)\/(\d+)\.\w+$/.exec(new URL(url).pathname).slice(1).map(Number);
const の場所 = (url) => { const [z, x] = 何番(url); return [甲, 乙, 丙].find((p) => Math.abs(tileNumber(p.lon, p.lat, z)[0] - x) <= 1); };
const 開ける = { "access-control-allow-origin": "*" };
const image = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");

export const 外を返す = async (page) => {
  await page.route((u) => u.origin !== NEXT_BASE, (r) => r.fulfill({ status: 404, headers: 開ける, body: "" }));
  await page.route((u) => /cyberjapandata\.gsi\.go\.jp$/.test(u.hostname) && /\.(png|jpg)$/.test(u.pathname),
    (r) => r.fulfill({ status: 200, headers: 開ける, contentType: "image/png", body: image }));
  await page.route(/experimental_landformclassification1/, (r) => r.fulfill({ status: 200, headers: 開ける,
    contentType: "application/json", body: JSON.stringify({ type: "FeatureCollection", features: [{ type: "Feature",
      properties: { code: landClass.get(の場所(r.request().url())) }, geometry: { type: "Polygon",
        coordinates: [[[120, 20], [150, 20], [150, 50], [120, 50], [120, 20]]] } }] }) }));
};
export const put = (page, items) => page.addInitScript(([key, value]) => {
  if (localStorage.getItem(key) === null) localStorage.setItem(key, value);   // 読み直しで書き戻さない
}, [控えの鍵, JSON.stringify(items)]);

export const inspect = (page) => page.evaluate(() => {
  const r = document.getElementById("reader"), t = (s) => r.querySelector(s)?.textContent.trim() ?? null;
  return {
    出る: r.checkVisibility(), count: r.querySelectorAll("article").length,
    place: t("#place"), answer: t("#gloss"), landClass: t("#term"),
    toMap: r.querySelector(".back")?.getAttribute("href") ?? null,
    selected: [...document.querySelectorAll("#listItems [aria-current]")].map((a) => a.querySelector(".list__name").textContent),
    rows: document.querySelectorAll("#listItems a").length,
    cannotOpen: r.querySelector(".reader__miss")?.textContent ?? null,
  };
});
// 答えと写真の節まで出たところを、読めたとする
export const loaded = (page, p) => page.waitForFunction((name) => {
  const r = document.getElementById("reader");
  return r.querySelector("#place")?.textContent === name && r.querySelector("#term")?.textContent
    && r.querySelector("#timeSec")?.hidden === false;
}, p.name, { timeout: 20000 });
// 地図がその場所を覚えているときは、「地図で見る」は「./」になる（場所を URL に載せずに、同じ場所へ戻る）
const 揃う = (r, p, いつ, toMap = 地図の(p)) => must(r.count === 1 && r.place === p.name && r.toMap === toMap
  && r.selected.join() === p.name, `${いつ}、選んだ行と読み物が合わない: ${JSON.stringify(r)}`);
const rowOf = (page, n) => page.locator("#listItems a").nth(n);

// ほかのタブの代わり。同じ置き場を持つ別の文書から書くと、画面へ知らせ（storage）が届く。
export const 別のタブで = (page, items) => page.evaluate(async ([k, v]) => {
  let 別 = document.getElementById("別のタブ");
  if (!別) {
    別 = document.createElement("iframe"); 別.id = "別のタブ"; 別.hidden = true; 別.srcdoc = "<!doctype html>";
    await new Promise((ok) => { 別.onload = ok; document.body.append(別); });
  }
  別.contentWindow.localStorage.setItem(k, v);
}, [控えの鍵, JSON.stringify(items)]);

export const CASES = [];
const add = (name, check, { items = [甲, 乙, 丙], width = 1280, height = 800, path = "/saved", setup } = {}) => CASES.push({
  name: `読む画面: ${name}`, path, origin: NEXT_BASE, viewport: { width, height },
  async setup(page) { await 外を返す(page); if (items) await put(page, items); await setup?.(page); },
  check,
});

add("はじめに 1 件目が開き、行を押すと右だけが替わる", async (page) => {
  await loaded(page, 甲); 揃う(await inspect(page), 甲, "開いたとき");
  await page.evaluate(() => { window.同じ画面 = true; });
  const 一 = (await inspect(page)).landClass;
  await rowOf(page, 1).click(); await loaded(page, 乙);
  const r = await inspect(page);
  揃う(r, 乙, "押したあと");
  must(r.landClass !== 一, `場所を替えても、答えが同じ: ${r.landClass}`);
  must(await page.evaluate(() => window.同じ画面 === true), "画面ごと移っている");
  return `${一} → ${r.landClass}`;
});

add("前の場所の答えが遅れて届いても、いまの場所に混ざらない", async (page) => {
  await loaded(page, 甲);
  await page.unroute(/experimental_landformclassification1/);
  await 外を返す(page);
  const 止めた = [];
  await page.route(/experimental_landformclassification1/, (r) =>
    の場所(r.request().url()) === 乙 ? void 止めた.push(r) : r.fallback());
  await rowOf(page, 1).click();
  for (let i = 0; i < 100 && !止めた.length; i++) await page.waitForTimeout(50);
  must(止めた.length, "前の場所の資料を止められていない（この検査が何も見ていない）");
  await rowOf(page, 2).click(); await loaded(page, 丙);
  const before = await inspect(page);
  for (const r of 止めた) await r.fallback();
  await page.waitForTimeout(1200);
  const after = await inspect(page);
  揃う(after, 丙, "遅れて届いたあと");
  must(after.answer === before.answer && after.landClass === before.landClass, `遅れて届いた答えが混ざった: ${before.landClass} → ${after.landClass}`);
  return `${after.place}・${after.landClass}`;
});

add("続けて押したときは、途中の場所を読みに行かない", async (page) => {
  await loaded(page, 甲);
  const requested = [];
  page.on("request", (r) => { if (/landformclassification1/.test(r.url())) requested.push(の場所(r.url())?.name); });
  // 1 つの動きの中で押す。道具の速さに寄りかからない
  await page.evaluate(() => { const a = document.querySelectorAll("#listItems a"); a[1].click(); a[2].click(); });
  const 直後 = await inspect(page);
  must(直後.count === 0 && 直後.selected.join() === 丙.name, `押した直後に、前の読み物が残っている: ${JSON.stringify(直後)}`);
  await loaded(page, 丙); 揃う(await inspect(page), 丙, "続けて押したあと");
  must(requested.includes(丙.name) && !requested.includes(乙.name), `途中の場所も読みに行った: ${[...new Set(requested)]}`);
  return "最後の 1 件だけ";
});

{
  let refuse = true;
  add("読み物を開けないとき、「無い」と言わず、もう一度開ける", async (page) => {
    await page.waitForFunction(() => document.querySelector(".reader__miss")?.checkVisibility(), null, { timeout: 15000 });
    const r = await inspect(page);
    must(!/無い|ありません|いません$|存在/.test(r.cannotOpen), `「無い」と読める: ${r.cannotOpen}`);
    must(r.rows === 3 && r.selected.join() === 甲.name, `一覧まで変わっている: ${JSON.stringify(r)}`);
    refuse = false;
    await page.locator("#reader button").click(); await loaded(page, 甲);
    揃う(await inspect(page), 甲, "開き直したあと");
    return r.cannotOpen;
  }, { setup: (page) => { refuse = true; return page.route(`${NEXT_BASE}/deep`, (r) => (refuse ? r.abort() : r.fallback())); } });
}

{
  // 配信元が /deep の HTML に差し込む script の代わり。広告ブロックと同じく、読みに行くと落ちる。
  const 差し込む = "https://insight.example/beacon.min.js";
  let 差した = 0, 読みに来た = 0;
  add("/deep に外の script が差し込まれていても、借りずに開ける", async (page) => {
    await loaded(page, 甲); 揃う(await inspect(page), 甲, "開いたとき");
    must(差した === 1, `外の script を差し込めていない（この検査が何も見ていない）: ${差した}`);
    const present = await page.evaluate((src) => [...document.scripts].some((s) => s.src === src), 差し込む);
    must(!present && !読みに来た, `外の script まで借りている（読みに行った ${読みに来た} 回）`);
    return "自分のサイトの script だけ";
  }, { async setup(page) {
    差した = 0; 読みに来た = 0;
    await page.route(差し込む, (r) => { 読みに来た++; return r.abort(); });
    await page.route(`${NEXT_BASE}/deep`, async (r) => {
      const res = await r.fetch(); 差した++;
      await r.fulfill({ response: res, body: `${await res.text()}<script defer src="${差し込む}"></script>` });
    });
  } });
}

{
  let 放す, 止めた = false;
  add("読み物の部品が遅れて届くあいだに別の行を押すと、その行だけが出る", async (page) => {
    for (let i = 0; i < 100 && !止めた; i++) await page.waitForTimeout(50);
    must(止めた && (await inspect(page)).selected.join() === 甲.name, "1 件目を開く途中で止められていない（この検査が何も見ていない）");
    const requested = [];
    page.on("request", (r) => { if (/landformclassification1/.test(r.url())) requested.push(の場所(r.url())?.name); });
    // 一瞬だけ出て替わるのも見つける。右に入った読み物を、すべて数える
    await page.evaluate(() => {
      window.入った = 0;
      new MutationObserver((ms) => { for (const m of ms) for (const n of m.addedNodes) if (n.nodeName === "ARTICLE") window.入った++; })
        .observe(document.getElementById("reader"), { childList: true });
    });
    await rowOf(page, 1).click();
    await page.waitForTimeout(500);   // 2 件目も、部品を待つ所まで進める
    放す();
    await loaded(page, 乙); await page.waitForTimeout(500);
    揃う(await inspect(page), 乙, "遅れて届いたあと");
    const 入った = await page.evaluate(() => window.入った);
    must(入った === 1 && requested.includes(乙.name) && !requested.includes(甲.name),
      `前に選んだ場所の読み物も作った: 右に入った ${入った} 件・読みに行った ${[...new Set(requested)]}`);
    return `${乙.name}だけ`;
  }, { setup(page) {
    止めた = false;
    const waitFor = new Promise((ok) => { 放す = ok; });
    return page.route(`${NEXT_BASE}/deep`, async (r) => { 止めた = true; await waitFor; await r.fallback(); });
  } });
}

add("読み込み直しても、地図から戻っても、同じ場所が開く", async (page) => {
  await loaded(page, 甲); await rowOf(page, 1).click(); await loaded(page, 乙);
  await page.reload(); await loaded(page, 乙); 揃う(await inspect(page), 乙, "読み込み直したあと");
  await page.locator("#reader .back").click();
  await page.waitForURL((u) => u.pathname === "/");
  must(new URL(page.url()).search === 地図の(乙).slice(2), `地図の場所が違う: ${page.url()}`);
  await page.goBack(); await loaded(page, 乙); 揃う(await inspect(page), 乙, "地図から戻ったあと", "./");
  return 乙.name;
});

add("別のタブで消えても、読んでいる物を取り上げない", async (page) => {
  await loaded(page, 甲);
  for (const items of [[乙, 丙], []]) {
    await 別のタブで(page, items);
    await page.waitForFunction((n) => document.querySelectorAll("#listItems a").length === n, items.length);
    await page.waitForTimeout(400);
    const r = await inspect(page);
    must(r.出る && r.count === 1 && r.place === 甲.name && r.landClass, `読んでいる物が変わった（残り ${items.length} 件）: ${JSON.stringify(r)}`);
    must(!r.selected.length, `無くなった場所の代わりに、別の行を選んだ印が付いた: ${r.selected}`);
  }
  return "1 件消えたとき・全部消えたとき";
});

add("0 件のときは、右に何も出さない。別のタブで足すと開く", async (page) => {
  await page.waitForTimeout(800);
  const r = await inspect(page);
  must(!r.出る && r.count === 0, `0 件なのに、右に何か出ている: ${JSON.stringify(r)}`);
  must(await page.locator("#listEmpty").isVisible(), "次にすることを言っていない");
  await 別のタブで(page, [乙]); await loaded(page, 乙);
  揃う(await inspect(page), 乙, "足したあと");
  return "0 件 → 1 件";
}, { items: [] });

for (const [name, width, height, text] of [["1280", 1280, 800, 1], ["700", 700, 900, 1], ["1280・字 200%", 1280, 800, 2]])
  add(`${name}で、絵の出典が隠れず、横にあふれず、押すものが 44 を割らない`, async (page) => {
    if (text > 1) await page.evaluate((n) => { document.documentElement.style.fontSize = `${n * 100}%`; }, text);
    await loaded(page, 甲); await page.waitForTimeout(500);
    const r = await page.evaluate(() => {
      const frame = [...document.querySelectorAll("#reader .frame__win, #reader .near__map")]
        .filter((w) => w.checkVisibility() && w.querySelector("img"));
      return {
        image: frame.length,
        悪い: frame.filter((w) => {
          w.scrollIntoView({ block: "center", behavior: "instant" });
          const c = w.querySelector(".frame__citeText"), link = c?.closest('a[href="https://maps.gsi.go.jp/development/ichiran.html"]'); if (!link) return true;
          const a = w.getBoundingClientRect(), b = c.getBoundingClientRect();
          const top = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2);
          return !/国土地理院/.test(c.textContent) || !link.contains(top) || b.width < 1
            || a.right - b.right > 3 || a.bottom - b.bottom > 3 || b.left < a.left || c.scrollWidth > c.clientWidth + 1;
        }).length,
        あふれ: document.documentElement.scrollWidth - innerWidth,
        小さい: [...document.querySelectorAll("#list a, #list button, #reader .frame__cite, #reader .back, #reader .photo__era, #reader summary")]
          .filter((e) => e.checkVisibility()).map((e) => [e.textContent.trim().slice(0, 10), e.getBoundingClientRect()])
          .filter(([, b]) => b.width < 44 || b.height < 44).map(([t]) => t),
      };
    });
    must(r.image >= 1, `絵が ${r.image} 枚しか無い（この検査が何も見ていない）`);
    must(!r.悪い, `出典が隠れている・右下に無い絵が ${r.悪い} / ${r.image} 枚`);
    must(r.あふれ <= 0, `横に ${r.あふれ}px あふれている`);
    must(!r.小さい.length, `44 を割る: ${r.小さい}`);
    return `絵 ${r.image} 枚とも右下に出典`;
  }, { width, height });

add("700 より狭い幅では、行はリンクのまま。広げると右に出る", async (page) => {
  await page.waitForFunction(() => document.querySelectorAll("#listItems a").length === 3);
  must(!(await inspect(page)).出る, "狭い幅で、右の読み物が出ている");
  await page.setViewportSize({ width: 700, height: 800 }); await loaded(page, 甲);
  await page.setViewportSize({ width: 699, height: 800 });
  await page.waitForFunction(() => !document.querySelector("#reader article"));
  await rowOf(page, 1).click();
  await page.waitForURL((u) => u.searchParams.has("ll"));
  return new URL(page.url()).pathname;
}, { width: 699 });

add("合言葉で受け取ると、件数を言い、1 件目の読み物が開く", async (page) => {
  const handoffCode = await page.evaluate(async (items) => {
    const payload = await KonjakuSaved.toText(items, async (t) => {
      const s = new Blob([t]).stream().pipeThrough(new CompressionStream("gzip"));
      return KonjakuSaved.bytes2b64(new Uint8Array(await new Response(s).arrayBuffer()));
    });
    const res = await fetch("/api/handoff", { method: "POST",
      headers: { "content-type": "application/json" }, body: JSON.stringify({ payload }) });
    return (await res.json()).code;
  }, [甲, 乙]);
  await page.locator("#recvIn").fill(handoffCode); await page.locator("#recvGo").click();
  await page.waitForURL((u) => u.pathname === "/saved"); await loaded(page, 甲);
  const r = await inspect(page); 揃う(r, 甲, "受け取ったあと");
  must(r.rows === 2, `一覧が ${r.rows} 件（2 件のはず）`);
  must(await page.locator("#listSaid").isVisible(), "何件足したかの 1 行が見えない");
  const said = await page.locator("#listSaid").innerText();
  must(/2/.test(said), `何件足したかを言っていない: ${said}`);
  return said;
}, { items: null, path: "/take", setup: (page) => 合言葉の口(page) });

{
  // 要求の並びが場所で変わると、見ている地方が配信元へ伝わる。3 つは、東京・金沢・札幌
  const requested = [];
  add("どの地方の場所を選んでも、このサイトへ頼むものは同じ", async (page) => {
    const pairs = [];
    for (const [n, p] of [甲, 乙, 丙].entries()) {
      if (n) { requested.length = 0; await rowOf(page, n).click(); }
      await loaded(page, p);
      await page.waitForFunction(() => document.getElementById("nearSec")?.hidden === false, null, { timeout: 20000 });
      await page.waitForTimeout(1000);
      pairs.push([...requested].sort());
    }
    // 区分の表（landform.json）は、場所によらず、開いて 1 回だけ読む
    const データ = pairs.map((x) => x.filter((u) => u.startsWith("/data/") && u !== "/data/landform.json").join(" "));
    must(データ[0].includes("/data/monument/all.json"), `碑の束を読んでいない（この検査が何も見ていない）: ${データ[0]}`);
    must(データ[1] === データ[0] && データ[2] === データ[0], `場所で、読むデータが違う: ${データ.join(" ／ ")}`);
    must(pairs[1].join() === pairs[2].join(), `場所で、要求が違う: ${pairs[1]} ／ ${pairs[2]}`);
    return `${データ[1]}`;
  }, { async setup(page) {
    requested.length = 0;
    page.on("request", (r) => { const u = new URL(r.url()); if (u.origin === NEXT_BASE && u.pathname !== "/api/events") requested.push(u.pathname + u.search); });
  } });
}

// 場所が、どこへ届くか。/privacy の文と合うことは privacy.mjs が見る。
{
  const J = "www.j-shis.bosai.go.jp", 地理院 = ["cyberjapandata.gsi.go.jp", "maps.gsi.go.jp"];
  const linkTarget = [];   // { 段, 宛先, 字, 本文 }
  let level = "";
  const 座標が載る = (text, p) => [p.lat, p.lon].some((n) => text.includes(n.toFixed(2)));
  const 宛 = (name) => [...new Set(linkTarget.filter((r) => r.level === name && r.recipient !== "自分").map((r) => r.recipient))].sort().join(" ");
  add("開いただけで 1 件目が、押すとその場所が、国土地理院と J-SHIS にだけ届く", async (page) => {
    await loaded(page, 甲); await page.waitForTimeout(800);
    level = "押す"; await rowOf(page, 1).click(); await loaded(page, 乙);
    const guidance = page.locator('#reader a[href*="disaportal"]');
    await guidance.waitFor();
    await page.evaluate(() => scrollTo({ top: document.body.scrollHeight, behavior: "instant" }));
    await page.waitForTimeout(800);
    for (const [name, p] of [["開く", 甲], ["押す", 乙]]) {
      must(宛(name) === [...地理院, J].sort().join(" "), `${name}: 宛先が違う: ${宛(name)}`);
      const 載る = new Set(linkTarget.filter((r) => r.level === name && 座標が載る(r.text, p)).map((r) => r.recipient));
      must([...載る].join() === J, `${name}: 緯度・経度が届いた先が違う: ${[...載る]}`);
    }
    must(new URL(page.url()).search + new URL(page.url()).hash === "", `URL に何か載っている: ${page.url()}`);
    const own = linkTarget.filter((r) => r.recipient === "自分");
    must(own.length > 20, `自分のサイトへの要求を ${own.length} 本しか見ていない`);
    const 計測 = own.filter((r) => /\/api\/events/.test(r.text)).map((r) => JSON.parse(r.body));
    must(計測.length === 1 && 計測[0].event_type === "page_load" && 計測[0].metadata.page === "saved",
      `計測が 1 本でない: ${JSON.stringify(計測)}`);
    // 公式のハザードマップへは、押したときに初めて届く
    level = "案内";
    const [開いた] = await Promise.all([page.waitForEvent("popup"), guidance.click()]);
    must(座標が載る(開いた.url(), 乙), `案内の行き先に場所が無い: ${開いた.url()}`);
    await 開いた.close();
    return `${宛("開く")} ／ 自分のサイトへ ${own.length} 本・座標 0・計測 1 本`;
  }, {
    async setup(page) {
      linkTarget.length = 0; level = "開く";
      await page.context().route(/disaportal\.gsi\.go\.jp/, (r) => r.fulfill({ status: 200, contentType: "text/html", body: "" }));
      await page.route((u) => u.hostname === J, (r) => r.fulfill({ status: 503, headers: 開ける, body: "" }));   // 節は出る
      await page.route("**/*", async (r) => {
        const q = r.request(), u = new URL(q.url());
        linkTarget.push({ level, recipient: u.origin === NEXT_BASE ? "自分" : u.hostname, body: q.postData(),
          text: decodeURIComponent([q.url(), q.headers().referer ?? "", q.postData() ?? ""].join(" ")) });
        return u.pathname === "/api/events" ? r.fulfill({ status: 204, body: "" }) : r.fallback();
      });
    },
  });
}
