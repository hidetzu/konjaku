// 実描画 — 保存した場所を読む画面（広い幅の /saved。左に一覧、右に読み物）。
//
// 外の資料は、すべてここで返す（国土地理院にも J-SHIS にも行かない）。
//   見ているのは画面の動きで、資料の中身ではない。
// 画面の字は書き写さない。字を直したときに、動きの検査まで落ちないように。
import { NEXT_BASE, must } from "./lib.mjs";
import { 合言葉の口 } from "./next.mjs";

const 控えの鍵 = "konjaku-next-saved-v1";
const 甲 = { lat: 35.67170, lon: 139.79650, name: "甲の町", value: "旧水部", at: 1788000000000 };
const 乙 = { lat: 36.56200, lon: 136.66250, name: "乙の町", value: "台地", at: 1787900000000 };
const 丙 = { lat: 43.06210, lon: 141.35440, name: "丙の町", value: "扇状地", at: 1787800000000 };
const 地図の = (p) => `./?ll=${p.lat.toFixed(5)},${p.lon.toFixed(5)}`;

// 場所ごとに違う区分を返す。混ざったときに、答えの字で分かる。
const 区分 = new Map([[甲, "10701"], [乙, "10301"], [丙, "10501"]]);
const タイル = (lon, z) => Math.floor((lon + 180) / 360 * 2 ** z);
const 何番 = (url) => /\/(\d+)\/(\d+)\/(\d+)\.\w+$/.exec(new URL(url).pathname).slice(1).map(Number);
const の場所 = (url) => { const [z, x] = 何番(url); return [甲, 乙, 丙].find((p) => Math.abs(タイル(p.lon, z) - x) <= 1); };
const 開ける = { "access-control-allow-origin": "*" };
const 絵 = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");

const 外を返す = async (page) => {
  await page.route((u) => u.origin !== NEXT_BASE, (r) => r.fulfill({ status: 404, headers: 開ける, body: "" }));
  await page.route((u) => /cyberjapandata\.gsi\.go\.jp$/.test(u.hostname) && /\.(png|jpg)$/.test(u.pathname),
    (r) => r.fulfill({ status: 200, headers: 開ける, contentType: "image/png", body: 絵 }));
  await page.route(/experimental_landformclassification1/, (r) => r.fulfill({ status: 200, headers: 開ける,
    contentType: "application/json", body: JSON.stringify({ type: "FeatureCollection", features: [{ type: "Feature",
      properties: { code: 区分.get(の場所(r.request().url())) }, geometry: { type: "Polygon",
        coordinates: [[[120, 20], [150, 20], [150, 50], [120, 50], [120, 20]]] } }] }) }));
};
const 置く = (page, 並び) => page.addInitScript(([鍵, 値]) => {
  if (localStorage.getItem(鍵) === null) localStorage.setItem(鍵, 値);   // 読み直しで書き戻さない
}, [控えの鍵, JSON.stringify(並び)]);

const 見る = (page) => page.evaluate(() => {
  const r = document.getElementById("reader"), t = (s) => r.querySelector(s)?.textContent.trim() ?? null;
  return {
    出る: r.checkVisibility(), 数: r.querySelectorAll("article").length,
    場所: t("#place"), 答え: t("#gloss"), 区分: t("#term"),
    地図へ: r.querySelector(".back")?.getAttribute("href") ?? null,
    選んだ: [...document.querySelectorAll("#listItems [aria-current]")].map((a) => a.querySelector(".list__name").textContent),
    行: document.querySelectorAll("#listItems a").length,
    開けない: r.querySelector(".reader__miss")?.textContent ?? null,
  };
});
// 答えと写真の節まで出たところを、読めたとする
const 読めた = (page, p) => page.waitForFunction((名) => {
  const r = document.getElementById("reader");
  return r.querySelector("#place")?.textContent === 名 && r.querySelector("#term")?.textContent
    && r.querySelector("#timeSec")?.hidden === false;
}, p.name, { timeout: 20000 });
const 揃う = (r, p, いつ) => must(r.数 === 1 && r.場所 === p.name && r.地図へ === 地図の(p)
  && r.選んだ.join() === p.name, `${いつ}、選んだ行と読み物が合わない: ${JSON.stringify(r)}`);
const 行 = (page, n) => page.locator("#listItems a").nth(n);

// ほかのタブの代わり。同じ置き場を持つ別の文書から書くと、画面へ知らせ（storage）が届く。
const 別のタブで = (page, 並び) => page.evaluate(async ([k, v]) => {
  let 別 = document.getElementById("別のタブ");
  if (!別) {
    別 = document.createElement("iframe"); 別.id = "別のタブ"; 別.hidden = true; 別.srcdoc = "<!doctype html>";
    await new Promise((ok) => { 別.onload = ok; document.body.append(別); });
  }
  別.contentWindow.localStorage.setItem(k, v);
}, [控えの鍵, JSON.stringify(並び)]);

export const CASES = [];
const 足す = (name, check, { 並び = [甲, 乙, 丙], width = 1280, height = 800, path = "/saved", setup } = {}) => CASES.push({
  name: `読む画面: ${name}`, path, origin: NEXT_BASE, viewport: { width, height },
  async setup(page) { await 外を返す(page); if (並び) await 置く(page, 並び); await setup?.(page); },
  check,
});

足す("はじめに 1 件目が開き、行を押すと右だけが替わる", async (page) => {
  await 読めた(page, 甲); 揃う(await 見る(page), 甲, "開いたとき");
  await page.evaluate(() => { window.同じ画面 = true; });
  const 一 = (await 見る(page)).区分;
  await 行(page, 1).click(); await 読めた(page, 乙);
  const r = await 見る(page);
  揃う(r, 乙, "押したあと");
  must(r.区分 !== 一, `場所を替えても、答えが同じ: ${r.区分}`);
  must(await page.evaluate(() => window.同じ画面 === true), "画面ごと移っている");
  return `${一} → ${r.区分}`;
});

足す("前の場所の答えが遅れて届いても、いまの場所に混ざらない", async (page) => {
  await 読めた(page, 甲);
  await page.unroute(/experimental_landformclassification1/);
  await 外を返す(page);
  const 止めた = [];
  await page.route(/experimental_landformclassification1/, (r) =>
    の場所(r.request().url()) === 乙 ? void 止めた.push(r) : r.fallback());
  await 行(page, 1).click();
  for (let i = 0; i < 100 && !止めた.length; i++) await page.waitForTimeout(50);
  must(止めた.length, "前の場所の資料を止められていない（この検査が何も見ていない）");
  await 行(page, 2).click(); await 読めた(page, 丙);
  const 前 = await 見る(page);
  for (const r of 止めた) await r.fallback();
  await page.waitForTimeout(1200);
  const 後 = await 見る(page);
  揃う(後, 丙, "遅れて届いたあと");
  must(後.答え === 前.答え && 後.区分 === 前.区分, `遅れて届いた答えが混ざった: ${前.区分} → ${後.区分}`);
  return `${後.場所}・${後.区分}`;
});

足す("続けて押したときは、途中の場所を読みに行かない", async (page) => {
  await 読めた(page, 甲);
  const 頼んだ = [];
  page.on("request", (r) => { if (/landformclassification1/.test(r.url())) 頼んだ.push(の場所(r.url())?.name); });
  // 1 つの動きの中で押す。道具の速さに寄りかからない
  await page.evaluate(() => { const a = document.querySelectorAll("#listItems a"); a[1].click(); a[2].click(); });
  const 直後 = await 見る(page);
  must(直後.数 === 0 && 直後.選んだ.join() === 丙.name, `押した直後に、前の読み物が残っている: ${JSON.stringify(直後)}`);
  await 読めた(page, 丙); 揃う(await 見る(page), 丙, "続けて押したあと");
  must(頼んだ.includes(丙.name) && !頼んだ.includes(乙.name), `途中の場所も読みに行った: ${[...new Set(頼んだ)]}`);
  return "最後の 1 件だけ";
});

{
  let 断る = true;
  足す("読み物を開けないとき、「無い」と言わず、もう一度開ける", async (page) => {
    await page.waitForFunction(() => document.querySelector(".reader__miss")?.checkVisibility(), null, { timeout: 15000 });
    const r = await 見る(page);
    must(!/無い|ありません|いません$|存在/.test(r.開けない), `「無い」と読める: ${r.開けない}`);
    must(r.行 === 3 && r.選んだ.join() === 甲.name, `一覧まで変わっている: ${JSON.stringify(r)}`);
    断る = false;
    await page.locator("#reader button").click(); await 読めた(page, 甲);
    揃う(await 見る(page), 甲, "開き直したあと");
    return r.開けない;
  }, { setup: (page) => { 断る = true; return page.route(`${NEXT_BASE}/deep`, (r) => (断る ? r.abort() : r.fallback())); } });
}

{
  // 配信元が /deep の HTML に差し込む script の代わり。広告ブロックと同じく、読みに行くと落ちる。
  const 差し込む = "https://insight.example/beacon.min.js";
  let 差した = 0, 読みに来た = 0;
  足す("/deep に外の script が差し込まれていても、借りずに開ける", async (page) => {
    await 読めた(page, 甲); 揃う(await 見る(page), 甲, "開いたとき");
    must(差した === 1, `外の script を差し込めていない（この検査が何も見ていない）: ${差した}`);
    const 在る = await page.evaluate((src) => [...document.scripts].some((s) => s.src === src), 差し込む);
    must(!在る && !読みに来た, `外の script まで借りている（読みに行った ${読みに来た} 回）`);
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
  足す("読み物の部品が遅れて届くあいだに別の行を押すと、その行だけが出る", async (page) => {
    for (let i = 0; i < 100 && !止めた; i++) await page.waitForTimeout(50);
    must(止めた && (await 見る(page)).選んだ.join() === 甲.name, "1 件目を開く途中で止められていない（この検査が何も見ていない）");
    const 頼んだ = [];
    page.on("request", (r) => { if (/landformclassification1/.test(r.url())) 頼んだ.push(の場所(r.url())?.name); });
    // 一瞬だけ出て替わるのも見つける。右に入った読み物を、すべて数える
    await page.evaluate(() => {
      window.入った = 0;
      new MutationObserver((ms) => { for (const m of ms) for (const n of m.addedNodes) if (n.nodeName === "ARTICLE") window.入った++; })
        .observe(document.getElementById("reader"), { childList: true });
    });
    await 行(page, 1).click();
    await page.waitForTimeout(500);   // 2 件目も、部品を待つ所まで進める
    放す();
    await 読めた(page, 乙); await page.waitForTimeout(500);
    揃う(await 見る(page), 乙, "遅れて届いたあと");
    const 入った = await page.evaluate(() => window.入った);
    must(入った === 1 && 頼んだ.includes(乙.name) && !頼んだ.includes(甲.name),
      `前に選んだ場所の読み物も作った: 右に入った ${入った} 件・読みに行った ${[...new Set(頼んだ)]}`);
    return `${乙.name}だけ`;
  }, { setup(page) {
    止めた = false;
    const 待つ = new Promise((ok) => { 放す = ok; });
    return page.route(`${NEXT_BASE}/deep`, async (r) => { 止めた = true; await 待つ; await r.fallback(); });
  } });
}

足す("読み込み直しても、地図から戻っても、同じ場所が開く", async (page) => {
  await 読めた(page, 甲); await 行(page, 1).click(); await 読めた(page, 乙);
  await page.reload(); await 読めた(page, 乙); 揃う(await 見る(page), 乙, "読み込み直したあと");
  await page.locator("#reader .back").click();
  await page.waitForURL((u) => u.pathname === "/");
  must(new URL(page.url()).search === 地図の(乙).slice(2), `地図の場所が違う: ${page.url()}`);
  await page.goBack(); await 読めた(page, 乙); 揃う(await 見る(page), 乙, "地図から戻ったあと");
  return 乙.name;
});

足す("目次で飛んでも、「戻る」1 回で前の画面へ帰れる", async (page) => {
  await 読めた(page, 甲);
  const 前 = await page.evaluate(() => history.length);
  await page.locator("#reader .toc a").last().click(); await page.waitForTimeout(900);
  const r = await page.evaluate(() => ({ 巻いた: scrollY, 履歴: history.length,
    焦点: document.activeElement?.closest("section")?.id ?? null }));
  must(r.巻いた > 100, `飛んでいない: ${JSON.stringify(r)}`);
  must(r.履歴 === 前, `履歴が増えている: ${前} → ${r.履歴}`);
  must(r.焦点 && r.焦点 !== "reader", `焦点が節へ移っていない: ${r.焦点}`);
  return `${r.焦点} へ`;
});

足す("別のタブで消えても、読んでいる物を取り上げない", async (page) => {
  await 読めた(page, 甲);
  for (const 並び of [[乙, 丙], []]) {
    await 別のタブで(page, 並び);
    await page.waitForFunction((n) => document.querySelectorAll("#listItems a").length === n, 並び.length);
    await page.waitForTimeout(400);
    const r = await 見る(page);
    must(r.出る && r.数 === 1 && r.場所 === 甲.name && r.区分, `読んでいる物が変わった（残り ${並び.length} 件）: ${JSON.stringify(r)}`);
    must(!r.選んだ.length, `無くなった場所の代わりに、別の行を選んだ印が付いた: ${r.選んだ}`);
  }
  return "1 件消えたとき・全部消えたとき";
});

足す("0 件のときは、右に何も出さない。別のタブで足すと開く", async (page) => {
  await page.waitForTimeout(800);
  const r = await 見る(page);
  must(!r.出る && r.数 === 0, `0 件なのに、右に何か出ている: ${JSON.stringify(r)}`);
  must(await page.locator("#listEmpty").isVisible(), "次にすることを言っていない");
  await 別のタブで(page, [乙]); await 読めた(page, 乙);
  揃う(await 見る(page), 乙, "足したあと");
  return "0 件 → 1 件";
}, { 並び: [] });

for (const [名, width, height, 字] of [["1280", 1280, 800, 1], ["700", 700, 900, 1], ["1280・字 200%", 1280, 800, 2]])
  足す(`${名}で、絵の出典が隠れず、横にあふれず、押すものが 44 を割らない`, async (page) => {
    if (字 > 1) await page.evaluate((n) => { document.documentElement.style.fontSize = `${n * 100}%`; }, 字);
    await 読めた(page, 甲); await page.waitForTimeout(500);
    const r = await page.evaluate(() => {
      const 枠 = [...document.querySelectorAll("#reader .frame__win")].filter((w) => w.querySelector("img"));
      return {
        絵: 枠.length,
        悪い: 枠.filter((w) => {
          w.scrollIntoView({ block: "center", behavior: "instant" });
          const c = w.querySelector(".frame__cite"); if (!c) return true;
          const a = w.getBoundingClientRect(), b = c.getBoundingClientRect();
          const 上 = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2);
          return !/国土地理院/.test(c.textContent) || 上 !== c || b.width < 1
            || a.right - b.right > 3 || a.bottom - b.bottom > 3 || b.left < a.left || c.scrollWidth > c.clientWidth + 1;
        }).length,
        あふれ: document.documentElement.scrollWidth - innerWidth,
        小さい: [...document.querySelectorAll("#list a, #list button, #reader .back, #reader .toc a")]
          .filter((e) => e.checkVisibility()).map((e) => [e.textContent.trim().slice(0, 10), e.getBoundingClientRect()])
          .filter(([, b]) => b.width < 44 || b.height < 44).map(([t]) => t),
      };
    });
    must(r.絵 >= 2, `絵が ${r.絵} 枚しか無い（この検査が何も見ていない）`);
    must(!r.悪い, `出典が隠れている・右下に無い絵が ${r.悪い} / ${r.絵} 枚`);
    must(r.あふれ <= 0, `横に ${r.あふれ}px あふれている`);
    must(!r.小さい.length, `44 を割る: ${r.小さい}`);
    return `絵 ${r.絵} 枚とも右下に出典`;
  }, { width, height });

足す("700 より狭い幅では、行はリンクのまま。広げると右に出る", async (page) => {
  await page.waitForFunction(() => document.querySelectorAll("#listItems a").length === 3);
  must(!(await 見る(page)).出る, "狭い幅で、右の読み物が出ている");
  await page.setViewportSize({ width: 700, height: 800 }); await 読めた(page, 甲);
  await page.setViewportSize({ width: 699, height: 800 });
  await page.waitForFunction(() => !document.querySelector("#reader article"));
  await 行(page, 1).click();
  await page.waitForURL((u) => u.searchParams.has("ll"));
  return new URL(page.url()).pathname;
}, { width: 699 });

足す("合言葉で受け取ると、件数を言い、1 件目の読み物が開く", async (page) => {
  const 合言葉 = await page.evaluate(async (並び) => {
    const payload = await KonjakuSaved.toText(並び, async (t) => {
      const s = new Blob([t]).stream().pipeThrough(new CompressionStream("gzip"));
      return KonjakuSaved.bytes2b64(new Uint8Array(await new Response(s).arrayBuffer()));
    });
    const res = await fetch("/api/handoff", { method: "POST",
      headers: { "content-type": "application/json" }, body: JSON.stringify({ payload }) });
    return (await res.json()).code;
  }, [甲, 乙]);
  await page.locator("#recvIn").fill(合言葉); await page.locator("#recvGo").click();
  await page.waitForURL((u) => u.pathname === "/saved"); await 読めた(page, 甲);
  const r = await 見る(page); 揃う(r, 甲, "受け取ったあと");
  must(r.行 === 2, `一覧が ${r.行} 件（2 件のはず）`);
  must(await page.locator("#listSaid").isVisible(), "何件足したかの 1 行が見えない");
  const 言った = await page.locator("#listSaid").innerText();
  must(/2/.test(言った), `何件足したかを言っていない: ${言った}`);
  return 言った;
}, { 並び: null, path: "/take", setup: (page) => 合言葉の口(page) });

{
  // 要求の並びが場所で変わると、見ている地方が配信元へ伝わる。3 つは、東京・金沢・札幌
  const 頼んだ = [];
  足す("どの地方の場所を選んでも、このサイトへ頼むものは同じ", async (page) => {
    const 組 = [];
    for (const [n, p] of [甲, 乙, 丙].entries()) {
      if (n) { 頼んだ.length = 0; await 行(page, n).click(); }
      await 読めた(page, p);
      await page.waitForFunction(() => document.getElementById("nearSec")?.hidden === false || document.getElementById("monSec")?.hidden === false, null, { timeout: 20000 });
      await page.waitForTimeout(1000);
      組.push([...頼んだ].sort());
    }
    // 区分の表（landform.json）は、場所によらず、開いて 1 回だけ読む
    const データ = 組.map((x) => x.filter((u) => u.startsWith("/data/") && u !== "/data/landform.json").join(" "));
    must(データ[0].includes("/data/monument/all.json"), `碑の束を読んでいない（この検査が何も見ていない）: ${データ[0]}`);
    must(データ[1] === データ[0] && データ[2] === データ[0], `場所で、読むデータが違う: ${データ.join(" ／ ")}`);
    must(組[1].join() === 組[2].join(), `場所で、要求が違う: ${組[1]} ／ ${組[2]}`);
    return `${データ[1]}`;
  }, { async setup(page) {
    頼んだ.length = 0;
    page.on("request", (r) => { const u = new URL(r.url()); if (u.origin === NEXT_BASE && u.pathname !== "/api/events") 頼んだ.push(u.pathname + u.search); });
  } });
}

// 場所が、どこへ届くか。/privacy の 4 の文と合わせて直すこと（ここが落ちたら、文も見る）。
{
  const J = "www.j-shis.bosai.go.jp", 地理院 = ["cyberjapandata.gsi.go.jp", "maps.gsi.go.jp"];
  const 先 = [];   // { 段, 宛先, 字, 本文 }
  let 段 = "";
  const 座標が載る = (字, p) => [p.lat, p.lon].some((n) => 字.includes(n.toFixed(2)));
  const 宛 = (名) => [...new Set(先.filter((r) => r.段 === 名 && r.宛先 !== "自分").map((r) => r.宛先))].sort().join(" ");
  足す("開いただけで 1 件目が、押すとその場所が、国土地理院と J-SHIS にだけ届く", async (page) => {
    await 読めた(page, 甲); await page.waitForTimeout(800);
    段 = "押す"; await 行(page, 1).click(); await 読めた(page, 乙);
    const 案内 = page.locator('#reader a[href*="disaportal"]');
    await 案内.waitFor();
    await page.evaluate(() => scrollTo({ top: document.body.scrollHeight, behavior: "instant" }));
    await page.waitForTimeout(800);
    for (const [名, p] of [["開く", 甲], ["押す", 乙]]) {
      must(宛(名) === [...地理院, J].sort().join(" "), `${名}: 宛先が違う: ${宛(名)}`);
      const 載る = new Set(先.filter((r) => r.段 === 名 && 座標が載る(r.字, p)).map((r) => r.宛先));
      must([...載る].join() === J, `${名}: 緯度・経度が届いた先が違う: ${[...載る]}`);
    }
    must(new URL(page.url()).search + new URL(page.url()).hash === "", `URL に何か載っている: ${page.url()}`);
    const 自分 = 先.filter((r) => r.宛先 === "自分");
    must(自分.length > 20, `自分のサイトへの要求を ${自分.length} 本しか見ていない`);
    const 計測 = 自分.filter((r) => /\/api\/events/.test(r.字)).map((r) => JSON.parse(r.本文));
    must(計測.length === 1 && 計測[0].event_type === "page_load" && 計測[0].metadata.page === "saved",
      `計測が 1 本でない: ${JSON.stringify(計測)}`);
    // 公式のハザードマップへは、押したときに初めて届く
    段 = "案内";
    const [開いた] = await Promise.all([page.waitForEvent("popup"), 案内.click()]);
    must(座標が載る(開いた.url(), 乙), `案内の行き先に場所が無い: ${開いた.url()}`);
    await 開いた.close();
    return `${宛("開く")} ／ 自分のサイトへ ${自分.length} 本・座標 0・計測 1 本`;
  }, {
    async setup(page) {
      先.length = 0; 段 = "開く";
      await page.context().route(/disaportal\.gsi\.go\.jp/, (r) => r.fulfill({ status: 200, contentType: "text/html", body: "" }));
      await page.route((u) => u.hostname === J, (r) => r.fulfill({ status: 503, headers: 開ける, body: "" }));   // 節は出る
      await page.route("**/*", async (r) => {
        const q = r.request(), u = new URL(q.url());
        先.push({ 段, 宛先: u.origin === NEXT_BASE ? "自分" : u.hostname, 本文: q.postData(),
          字: decodeURIComponent([q.url(), q.headers().referer ?? "", q.postData() ?? ""].join(" ")) });
        return u.pathname === "/api/events" ? r.fulfill({ status: 204, body: "" }) : r.fallback();
      });
    },
  });
}
