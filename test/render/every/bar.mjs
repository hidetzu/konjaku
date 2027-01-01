// どの画面にも在る物の検査。上の帯、メニュー、名乗り、窓口、明るさ。
import { NEXT_BASE, must } from "../lib.mjs";
import { TOYOSU, SP, waitFor, waitAnswer, measureCrowding, enlargeText, PC, screenReady, DESKTOP_WIDTH } from "../lib-page.mjs";

export const CASES = [];

// **同じことを、残りの画面でも見る**（2026-09-05。hidetzu/konjaku#313）。
//
// **測ったこと（2026-09-05・本番・`bccaa7f`）**: **4 画面 × 3 幅（320 / 375 / 1280）で
//   文字を 20px にして、重なり 0・横あふれ 0。****いまは壊れていない。**
// **壊れていなくても残す**（`CLAUDE.md` §2）。**次に固定値を足したら、ここで止まる。**
//
// **44×44 は、ここでは主張しない。**
//   **深掘りと このサイトについて には、本文の中に混ざったリンクが在る**
//     （実測 375×667・文字 16px: 深掘り 5 本・このサイトについて 4 本）。
//   **これは文字を大きくしたから起きたのではない。****前から在る。**
//   **この変更の責任にしない**（`ui-ux-review` §3）。**数は返す字に出す。**
for (const [name, path, viewport, pending] of [
  ["深掘り・広い幅", `/deep?${TOYOSU}`, { width: 1280, height: 800 }, "節"],
  ["深掘り・いちばん狭い幅", `/deep?${TOYOSU}`, { width: 320, height: 640 }, "節"],
  ["このサイトについて", "/about", { width: 320, height: 640 }, null],
  ["控えの一覧", "/saved", { width: 320, height: 640 }, null],
]) {
  CASES.push({
    name: `${name}は、⚠ 文字を大きくしても重ならず・はみ出さない`,
    path, origin: NEXT_BASE, viewport,
    setup: enlargeText,
    async check(page) {
      if (pending === "節") {
        // **器ではなく、節が出そろうのを待つ**（増えなくなったら落ち着いたとみなす）
        await page.waitForFunction(() => {
          const n = document.querySelectorAll("article > section.sec:not([hidden])").length;
          const before = globalThis.__sections ?? -1;
          globalThis.__sections = n;
          return n === before && n >= 3;
        }, null, { timeout: 30000, polling: 1500 })
          .catch(() => { throw new Error("節が出そろわないまま 30 秒たった"); });
      } else {
        await waitFor(page, () => document.querySelectorAll("a").length >= 3, "行き先");
      }
      const r = await page.evaluate(measureCrowding);
      // **名乗りの帯が、中身にかぶっていないこと。**
      //   **押せるもの同士の重なりだけでは、これは見えない**（2026-09-05 に実際に素通りした）。
      //   **帯の高さは `2.75rem`。****中身の上端を px で決めると、文字を大きくしたとき帯が下りてくる。**
      //   **これが hidetzu/konjaku#313 の言う事故そのもの**（「隣が伸びたら重なる」）。
      //   **葉だけ見る**（親は子を含んで大きいので、どの器も帯に触れてしまう）。
      const band = await page.evaluate(() => {
        const b = document.querySelector(".brand").getBoundingClientRect();
        const covering = [...document.querySelectorAll("body *")].filter((e) => {
          if (e.closest(".brand") || e.children.length || !e.checkVisibility()) return false;
          const q = e.getBoundingClientRect();
          return q.width > 0 && q.height > 0 && q.top < b.bottom && q.bottom > b.top;
        }).map((e) => (e.textContent || e.tagName).trim().slice(0, 16));
        return { bottomEdge: Math.round(b.bottom), covering };
      });
      must(!r.overlapping.length,
        `文字を大きくしたら、押せるもの同士が重なった: ${r.overlapping.join(" / ")}`);
      must(!band.covering.length,
        `文字を大きくしたら、名乗りの帯が中身にかぶった: ${band.covering.join(" / ")}`);
      must(!r.horizontalOverflow, "文字を大きくしたら、画面が横にあふれた");
      return `押せるもの ${r.pressables} 個・重なり 0・帯のかぶり 0（下端 ${band.bottomEdge}px）・横あふれ なし`
        + (r.smallOnes.length ? `（⚠ 44 割れ ${r.smallOnes.length} 本は本文中のリンク。⚠ 前から在る）` : "");
    },
  });
}

// 上の測り方が、本当に見えている所だけを、重なりに数えるか。切り取る器の中に、置き方を替えた物を入れ、実際に押せるか（elementFromPoint）と比べる
CASES.push({
  name: "重なりの測り方は、切り取られて見えない物だけを外し、器からはみ出して見えている物は外さない", path: "/about", origin: NEXT_BASE, viewport: SP,
  async check(page) {
    await page.evaluate(() => { document.body.replaceChildren(); document.body.style.margin = "0"; });
    const button = (style) => `<button id="target" style="width:60px;height:50px;${style}">上</button>`, atTop = "position:absolute;left:0;top:60px", box = (position, inside) => `<div style="position:${position};left:0;top:0">${inside}</div>`, flow = `<div style="height:60px"></div>${button("display:block")}`;
    const seen = [];
    for (const [name, inside, isShown] of [
      ["普通の流れ", flow, false],
      ["relative の中の absolute", box("relative", button(atTop)), false],
      ["absolute", button(atTop), true],
      ["fixed の中の普通の流れ", box("fixed", flow), true],
      ["absolute の中の普通の流れ", box("absolute", flow), true],
      ["fixed の中の relative の中の absolute", box("fixed", box("relative", button(atTop))), true],
      ["absolute の中の relative の中の absolute", box("absolute", box("relative", button(atTop))), true],
    ]) {
      // 切り取る器は高さ 50px。中のボタンは 60px から下に在る
      await page.evaluate((html) => { document.body.innerHTML = `<button id="other" style="width:60px;height:50px;position:absolute;left:0;top:60px">下</button><div style="width:100px;height:50px;overflow:hidden">${html}</div>`; }, inside);
      const canPress = await page.evaluate(() => document.elementFromPoint(30, 85)?.id === "target"), { overlapping } = await page.evaluate(measureCrowding);
      must(canPress === isShown, `${name}: 作った形が、思った形でない（この検査が何も見ていない）`);
      if ((overlapping.length === 1) !== canPress) seen.push(`${name}は${canPress ? "見えているのに、重なりに数えない" : "見えないのに、重なりに数える"}`);
    }
    must(!seen.length, seen.join(" ／ "));
    return "7 つの置き方とも、実際と合う";
  },
});

// **3 画面に、アプリへ戻る道が在る**（2026-08-30。Owner 判断）。
//
// **`/take` と `/deep` は、リンクで直接ひらかれる。**
//   **その端末では、トップを一度も見ていない。****履歴も無い。**
//   **だから `history.back()` は使えないし、「戻る」とも言えない**（`CLAUDE.md` §4）。
//   **名乗りが home を兼ねる。****どのサイトでもそうなので説明が要らない。**
//
// **字で探さない。****押せる要素の行き先で見る**（名乗りの字が在るだけで通ってしまう）。
for (const [name, path] of [
  ["トップ", `/?${TOYOSU}`],
  ["受け取り口", "/take"],
  ["深掘り画面", `/deep?${TOYOSU}`],
]) {
  CASES.push({
    name: `${name}に、アプリへ戻る道がある`,
    path, origin: NEXT_BASE, viewport: PC,
    async check(page) {
      await screenReady(page, path);
      const r = await page.evaluate(() => {
        const a = document.querySelector(".brand__name");
        if (!a) return { absent: true };
        const q = a.getBoundingClientRect();
        return {
          tag: a.tagName, href: a.getAttribute("href"),
          text: a.textContent.trim(),
          w: Math.round(q.width), h: Math.round(q.height),
          pressable: (() => {
            const t = document.elementFromPoint(Math.round(q.x + q.width / 2),
                                                Math.round(q.y + q.height / 2));
            return !!(t && a.contains(t));
          })(),
        };
      });
      must(!r.absent, "名乗りが無い");
      must(r.tag === "A", `名乗りが押せない（${r.tag}）`);
      must(r.href === "./", `名乗りの行き先が違う: ${r.href}`);
      must(/今昔/.test(r.text), `名乗りに道具の名前が無い: ${r.text}`);
      // **リンクにするだけでは 44 を割る**（実測 2026-08-30: 中の字は 298×24 だった）
      must(r.h >= 44, `名乗りが 44 を割っている（${r.w}x${r.h}）`);
      must(r.pressable, "名乗りが、何かに覆われて押せない");
      // **「戻る」と言わない**（一度も見ていない場所には戻れない）
      must(!/もどる|戻る/.test(r.text), `名乗りが「戻る」と言っている: ${r.text}`);
      return `${r.text}（${r.w}x${r.h}）→ ${r.href}`;
    },
  });
}
const PHONE_WIDTH = { width: 393, height: 830 };   // **下の帯が出る高さ**（`tabs.css`）

// 上の帯は、どの画面でも同じ行き先（2026-12-30。Owner 判断）。
//   狭い幅は「今昔」☆ メニュー。/saved と /deep だけ、「今昔」の代わりに「← 地図」。
//   広い幅は「今昔」「地図」「保存した場所」メニュー。
//   DOM には両方の幅のものが在り、CSS が出し分ける。だから、見えて押せるかを画面で測る。
//   ページの下の案内はやめたので、帯は、下まで送っても見えていること。
for (const [name, viewport, fontScale] of [["広い幅", DESKTOP_WIDTH, 1], ["狭い幅", SP, 1], ["いちばん狭い幅", { width: 320, height: 640 }, 1],
  ["いちばん狭い幅・字 200%", { width: 320, height: 640 }, 2]]) for (const [polygon, path] of
  [["地図", `/?${TOYOSU}`], ["保存した場所", "/saved"], ["深掘り", `/deep?${TOYOSU}`], ["規約", "/terms"]]) CASES.push({
  name: `上の帯の行き先が、見えて押せる: ${polygon}（${name}）`, path, origin: NEXT_BASE, viewport,
  setup: (page) => page.addInitScript((fontScale) => {
    localStorage.setItem("konjaku-next-saved-v1", JSON.stringify([1, 2, 3].map((i) => ({ lat: 35 + i / 10, lon: 139, name: `場所 ${i}`, value: "低地", at: 1 }))));
    // 地図が別の場所を覚えていても、深掘りの「← 地図」は、いま読んでいる場所へ行く
    if (location.pathname === "/deep") sessionStorage.setItem("konjaku-place-v1", JSON.stringify({ lat: 36, lon: 138, from: "map", ll: "" }));
    addEventListener("DOMContentLoaded", () => { document.documentElement.style.fontSize = `${fontScale * 100}%`; });
  }, fontScale),
  async check(page) {
    await waitFor(page, () => document.getElementById("star").textContent.includes("3"), "☆ の件数");
    await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight)); await page.waitForTimeout(300);
    const r = await page.evaluate(() => ({
      button: [...document.querySelectorAll(".brand__inner > a, .menu__btn")].filter((e) => e.checkVisibility()).map((e) => {
        const b = e.getBoundingClientRect(), top = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2);
        return { name: e.className, linkTarget: e.getAttribute("href"), w: b.width, h: b.height, left: b.left, right: b.right, pressable: e.contains(top) };
      }), reading: document.getElementById("star").getAttribute("aria-label"), width: innerWidth, y: scrollY }));
    const back = ["保存した場所", "深掘り", "受け取り"].includes(polygon);
    must(r.button.map((x) => x.name).join(" ") === (name === "広い幅" ? "brand__name brand__map star menu__btn" : `${back ? "phoneBack" : "brand__name"} star menu__btn`),
      `帯に出ているものが違う: ${r.button.map((x) => x.name).join(" ")}`);
    for (const x of r.button) {
      must(x.w >= 44 && x.h >= 44, `${x.name} が 44 を割っている（${x.w}x${x.h}）`);
      must(x.pressable && x.left >= 0 && x.right <= r.width, `${x.name} が覆われているか、はみ出している`);
    }
    r.button.slice(1).forEach((x, i) => must(x.left >= r.button[i].right - 1, `${r.button[i].name} と ${x.name} が重なっている`));
    must(r.reading === "保存した場所 3 件", `読み上げの名前が違う: ${r.reading}`);
    if (polygon === "深掘り" && name !== "広い幅") must(/^\.\/\?ll=35\.\d+,139\.\d+$/.test(r.button[0].linkTarget), `「← 地図」が、この場所を渡していない: ${r.button[0].linkTarget}`);
    return `${r.button.map((x) => x.name).join(" ")}（${Math.round(r.y)}px 送ったあと）`;
  },
});

// 上の帯の左右の端は、その画面の中身の端とそろう（2026-12-30。Owner の指摘）。
//   見える所で測る: 左は印（狭い幅は「← 地図」）、右は三本線。中身は、器の余白の内側。
//   幅の正本は brand.css の .page と --page。広くした画面でも一緒に動くことを、--page を替えて見る。
//   狭い幅の地図だけは、浮かべた箱どうしなので、箱の余白の差（4px）までよしとする。
//   広い幅の地図は、左が板の中の字、右が画面の端（地図は画面の端まで在る）。
for (const [polygon, path] of [["地図", `/?${TOYOSU}`], ["深掘り", `/deep?${TOYOSU}`], ["保存した場所", "/saved"], ["受け取り", "/take"], ["このサイトについて", "/about"], ["プライバシー", "/privacy"], ["規約", "/terms"], ["無い URL", "/nai/fukai"]]) CASES.push({
  name: `上の帯と中身の、左右の端がそろっている: ${polygon}`, path, origin: NEXT_BASE, viewport: DESKTOP_WIDTH,
  setup: (page) => page.addInitScript(() => localStorage.setItem("konjaku-next-saved-v1", JSON.stringify([{ lat: 35.6735, lon: 139.8255, name: "江東区北砂三丁目", value: "旧水部", at: 1 }]))),
  async check(page) {
    await waitFor(page, () => document.getElementById("star").textContent.includes("1"), "☆ の件数");
    const measure = () => page.evaluate(() => {
      const isVisible = (s) => [...document.querySelectorAll(s)].find((e) => e.checkVisibility()), boxOf = (e) => e.getBoundingClientRect();
      const insideRing = (e) => { const c = getComputedStyle(e), q = boxOf(e); return [q.left + parseFloat(c.paddingLeft), q.right - parseFloat(c.paddingRight)]; };
      // 一覧と読み物が並ぶときは、左は一覧の左、右は読み物の右。左に目次があるときは、左は目次の左
      const leftContainer = isVisible("main,#doc,#bar"), rightContainer = isVisible(".reader__doc") ?? leftContainer, ground = boxOf(document.querySelector(".brand"));
      return { band: [boxOf(isVisible(".phoneBack,.brand__name")).left, boxOf(isVisible(".menu__bars")).right], content: [insideRing(isVisible(".about--toc .toc") ?? leftContainer)[0], insideRing(rightContainer)[1]],
        ground: ground.left === 0 && ground.width === document.documentElement.clientWidth };
    });
    const output = [];
    for (const [width, expand] of [[390], [700], [1024], [1280], [1600], [1600, "57rem"]]) {
      await page.setViewportSize({ width: width, height: 850 });
      await page.evaluate((v) => document.body.style.setProperty("--page", v ?? ""), expand ?? null);
      await page.waitForTimeout(100);
      if (polygon === "保存した場所" && width >= 700) await waitFor(page, () => !!document.querySelector(".reader__doc"), "右の読み物");
      const wideMap = polygon === "地図" && width >= 700;
      if (wideMap && expand) continue;   // 地図の帯は、いつも画面の幅
      const r = await measure(); if (wideMap) r.content[1] = width - 12;
      const difference = r.band.map((x, i) => Math.abs(x - r.content[i])), allow = polygon === "地図" && width < 700 ? 4.5 : 1;
      must(r.ground, `帯の地が、画面の幅いっぱいでない（幅 ${width}）`);
      must(difference.every((d) => d <= allow), `端がそろっていない（幅 ${width}${expand ? `・中身 ${expand}` : ""}）: 帯 ${r.band.map(Math.round)} ／ 中身 ${r.content.map(Math.round)}`);
      const area = r.content[1] - r.content[0];
      const decision = Math.min(width - 48, expand ? 912 : { "深掘り": 912, "保存した場所": 1256, "規約": 848 }[polygon] ?? 608);
      must(width < 1280 || wideMap || Math.abs(area - decision) <= 1, `中身の幅が、決めた幅でない（幅 ${width}）: ${area}`);
      output.push(`${width}: ${r.content.map(Math.round).join("-")}`);
    }
    return output.join(" ／ ");
  },
});

// サイトの案内と明るさは、どの幅でもメニューの中（2026-12-30。Owner 判断。ページの下の案内はやめた）。
for (const [name, viewport, fontScale, js] of [["PC", DESKTOP_WIDTH, 1, true], ["いちばん狭い幅", { width: 320, height: 640 }, 1, true],
  ["いちばん狭い幅・字 200%", { width: 320, height: 640 }, 2, true], ["JavaScript なし", SP, 1, false]]) CASES.push({
  name: `メニューが開いて、中の行き先へ行ける: ${name}`, path: "/terms", origin: NEXT_BASE, viewport,
  async check(page) {
    // JavaScript が動かないときは、帯の HTML と CSS だけで開けること（同じ字を、動かない画面で開き直す）
    const ctx = js ? null : await page.context().browser().newContext({ javaScriptEnabled: false, viewport });
    const p = ctx ? await ctx.newPage() : page;
    try {
      if (ctx) await p.goto(`${NEXT_BASE}/terms`);
      await p.evaluate((fontScale) => { document.documentElement.style.fontSize = `${fontScale * 100}%`; }, fontScale);
      await p.locator(".menu__btn").click();
      const items = p.locator(".menu__item"), linkTarget = [];
      const bandBottom = (await p.locator(".brand").boundingBox()).height;
      for (let i = 0; i < await items.count(); i++) {
        const a = items.nth(i); await a.scrollIntoViewIfNeeded();
        const b = await a.boundingBox(); must(b && b.height >= 44 && b.x >= 0 && b.x + b.width <= viewport.width, `${i + 1} 本目が小さいか、はみ出している: ${JSON.stringify(b)}`);
        linkTarget.push((await a.getAttribute("href")).replace(/^mailto:.*/, "メール"));
      }
      must(linkTarget.join(" ") === "./about ./privacy ./terms メール", `行き先が違う: ${linkTarget.join(" ")}`);
      const sheet = await p.locator(".menu__panel").boundingBox();
      must(sheet.y >= bandBottom && sheet.y + sheet.height <= viewport.height, `板が帯に重なるか、画面から出ている: ${JSON.stringify(sheet)}`);
      must(await p.locator("#theme").isVisible() === js, js ? "明るさが出ていない" : "動かないのに、明るさが出ている");
      if (js) {   // キーボードだけで、順にたどれて閉じられる
        await p.locator(".menu__btn").focus(); const order = [];
        for (let i = 0; i < 5; i++) { await p.keyboard.press("Tab"); order.push(await p.evaluate(() => document.activeElement.id || document.activeElement.getAttribute("href").replace(/^mailto:.*/, "メール"))); }
        must(order.join(" ") === "./about themeSelect ./privacy ./terms メール", `Tab の順が違う: ${order.join(" ")}`);
        await p.keyboard.press("Escape");
        must(await p.evaluate(() => !document.querySelector(".menu").open && document.activeElement.className === "menu__btn"), "Esc で閉じないか、焦点が戻らない");
      }
      if (js) await p.locator(".menu__btn").click();
      await items.nth(0).click(); await p.waitForURL(/\/about/);
      return `${linkTarget.join(" ")} ／ 板 ${Math.round(sheet.width)}x${Math.round(sheet.height)}`;
    } finally { await ctx?.close(); }
  },
});

// 出典とメニューは、別のファイルが閉じる。両方が開いているときの焦点は、開いた順にも、読み込む順にもよらない
for (const [name, viewport] of [["スマホ", SP], ["PC", DESKTOP_WIDTH]]) CASES.push({
  name: `出典とメニューをキーボードで開いて Esc を押すと、両方が閉じ、焦点はメニューのボタンへ戻る（${name}）`, path: "/", origin: NEXT_BASE, viewport,
  async check(page) {
    const parts = { "出典": ".attrib__btn", "メニュー": ".menu__btn" };
    const press = async (names) => {
      for (const name of names) { await page.locator(parts[name]).focus(); await page.keyboard.press("Enter"); }
      const opened = await page.evaluate(() => [...document.querySelectorAll(".attrib[open], .menu[open]")].length);
      must(opened === names.length, `${names.join("→")}: 開いていない（この検査が何も見ていない）`);
      await page.keyboard.press("Escape");
      return page.evaluate(() => [document.querySelectorAll(".attrib[open], .menu[open]").length, document.activeElement.className].join(" "));
    };
    for (const [names, wanted] of [[["出典", "メニュー"], "0 menu__btn"], [["メニュー", "出典"], "0 menu__btn"], [["出典"], "0 attrib__btn"], [["メニュー"], "0 menu__btn"]]) {
      const seen = await press(names);
      must(seen === wanted, `${names.join("→")} のあと Esc: ${seen}（${wanted} のはず）`);
    }
    return "2 つの順と、片方だけ";
  },
});

// 件数は、保存したその場と、ほかのタブで変わったときにも合う。読めないときは、件数を言わない。
CASES.push({
  name: "上の帯の件数が、いまの控えと合う", path: "/terms", origin: NEXT_BASE, viewport: SP,
  async check(page) {
    const inspect = (p) => p.evaluate(() => [document.getElementById("starMark").textContent, document.getElementById("starCount").textContent, document.getElementById("star").getAttribute("aria-label")].join("|"));
    must(await inspect(page) === "☆|0|保存した場所 0 件", `0 件のとき: ${await inspect(page)}`);
    // ほかのタブの代わり。同じ置き場を持つ別の窓で書くと、この画面へ知らせが届く
    await page.evaluate(() => new Promise((ok) => { const f = document.createElement("iframe"); f.name = "別"; f.onload = ok; f.src = "./about"; document.body.append(f); }));
    const another = page.frame({ name: "別" });
    const write = (v) => another.evaluate((v) => localStorage.setItem("konjaku-next-saved-v1", v), v);
    await write(JSON.stringify([{ lat: 35, lon: 139, name: "あ", value: "低地", at: 1 }]));
    await waitFor(page, () => document.getElementById("starCount").textContent === "1", "ほかのタブで足した件数");
    must(await inspect(page) === "★|1|保存した場所 1 件", `1 件のとき: ${await inspect(page)}`);
    await write("{壊れた");
    await waitFor(page, () => document.getElementById("starCount").textContent === "", "読めないとき");
    must(await inspect(page) === "☆||保存した場所", `読めないとき: ${await inspect(page)}`);
    return "0 件・1 件・読めない";
  },
});

// **名乗りは、印と字が縦の真ん中でそろう**（2026-09-01。Owner 指示で直した）。
//
// **実測（2026-09-01・直す前）**: **帯の中で、字だけが上端へ貼り付いていた。**
//     印の中心 y22 ／ 今昔 y10 ／ 添え書き y10.5   **12px ずれていた**
//   **`align-items:baseline` にしていたので、字の塊は cross-start へ寄り、
//     `align-self:center` を持つ印だけが真ん中にいた。**
//
// **静的検査では出ない。****規則を読んでも、何 px ずれるかは分からない。**
// **数を書き写さない。****3 つの中心が、互いにそろっているかで見る。**
for (const [name, viewport] of [
  ["PC", DESKTOP_WIDTH],
  ["スマホ", PHONE_WIDTH],
]) {
  CASES.push({
    name: `${name}の名乗りは、印と字が縦の真ん中でそろっている`,
    path: "/about", origin: NEXT_BASE, viewport,
    async check(page) {
      await page.waitForTimeout(800);
      const r = await page.evaluate(() => {
        const box = (sel) => {
          const e = document.querySelector(sel);
          if (!e) return null;
          const q = e.getBoundingClientRect();
          return { x: +q.x.toFixed(1), right: +q.right.toFixed(1),
                   center: +(q.y + q.height / 2).toFixed(1), height: +q.height.toFixed(1) };
        };
        return { name: box(".brand__name"), mark: box(".brand__mark"),
                 title: box(".brand__title"), caption: box(".brand__tag") };
      });
      for (const [k, v] of Object.entries(r)) must(v, `名乗りの ${k} が無い`);
      // **3 つの中心が、互いに 2px 以内**（直す前は 12px 離れていた）
      const center = [r.mark.center, r.title.center, r.caption.center];
      const offset = +(Math.max(...center) - Math.min(...center)).toFixed(1);
      must(offset <= 2,
        `名乗りの印と字が縦にそろっていない（ずれ ${offset}px ／ `
        + `印 ${r.mark.center} 今昔 ${r.title.center} 添え書き ${r.caption.center}）`);
      // **帯の真ん中にいること**（3 つそろって上や下へ寄っていないか）
      const fromBand = +(Math.abs(center[0] - r.name.center)).toFixed(1);
      must(fromBand <= 2, `名乗りが帯の真ん中にいない（${fromBand}px ずれ）`);
      // **印と名前は 1 つのまとまり、添え書きはその説明。**
      //   **間を同じにすると 3 つが等間隔になり、印が名前から離れて見える。**
      const markToTitle = +(r.title.x - r.mark.right).toFixed(1);
      const titleToCaption = +(r.caption.x - r.title.right).toFixed(1);
      must(markToTitle < titleToCaption,
        `印と名前の間が、名前と添え書きの間より狭くない（${markToTitle}px / ${titleToCaption}px）`);
      return `ずれ ${offset}px（印 ${r.mark.center} 今昔 ${r.title.center} 添 ${r.caption.center}）`
           + ` ／ 間 ${markToTitle}px → ${titleToCaption}px`;
    },
  });
}

// 明るさは、メニューの中の選択欄で選ぶ（2026-12-30。Owner 判断）。いまの値が、押す前から見えている。
//   端末の設定は「暗い」に固定して回す。勝てないなら、選ばせる意味が無い。
for (const [name, viewport] of [["PC", DESKTOP_WIDTH], ["スマホ", SP], ["いちばん狭い幅", { width: 320, height: 640 }]]) CASES.push({
  name: `${name}で、明るさを 3 つから選べて、別の画面でも、次に開いても残る`,
  path: "/about", origin: NEXT_BASE, viewport, colorScheme: "dark",
  async check(page) {
    const inspect = () => page.evaluate(() => ({
      value: document.getElementById("themeSelect").value, fixed: document.documentElement.getAttribute("data-theme"),
      ground: getComputedStyle(document.querySelector(".brand")).backgroundColor }));
    await page.locator(".menu__btn").click();
    const field = page.getByRole("combobox", { name: "明るさ" });
    must((await field.locator("option").allTextContents()).join(" ") === "端末に合わせる 明るい 暗い", "選べるものが違う");
    const b = await field.boundingBox();
    must(b.height >= 44 && b.x >= 0 && b.x + b.width <= viewport.width, `欄が小さいか、はみ出している: ${JSON.stringify(b)}`);
    const beginning = await inspect(), color = {};
    must(beginning.value === "auto" && beginning.fixed === null, `はじめが「端末に合わせる」でない: ${JSON.stringify(beginning)}`);
    for (const v of ["light", "dark", "auto", "light"]) {
      await field.selectOption(v); const r = await inspect(); color[v] = r.ground;
      must(r.fixed === (v === "auto" ? null : v), `「${v}」を選んだのに ${r.fixed}`);
    }
    must(color.light !== color.dark && color.auto === color.dark, `端末は暗いのに、色が合わない: ${JSON.stringify(color)}`);
    for (const linkTarget of ["/terms", "/about"]) {
      await page.goto(`${NEXT_BASE}${linkTarget}`); const r = await inspect();
      must(r.value === "light" && r.fixed === "light" && r.ground === color.light, `${linkTarget} で、選んだ明るさが残っていない: ${JSON.stringify(r)}`);
    }
    return `欄 ${Math.round(b.width)}x${Math.round(b.height)}・開き直しても明るい`;
  },
});

// 窓口はメールの 1 つ（SPEC 7 節）。どの画面でも、場所を開いていても、同じ中身になること。
//   押したときに書き換える作りも見つけるため、押した瞬間の href を読む（メールのアプリは開かせない）。
for (const [name, path] of [["地図", `/?${TOYOSU}`], ["深掘り", `/deep?${TOYOSU}`], ["保存の一覧", "/saved"], ["受け取り", "/take"],
  ["このサイトについて", "/about"], ["プライバシーポリシー", "/privacy"], ["利用規約", "/terms"]]) CASES.push({
  name: `窓口のメールは、件名と見出しだけが入り、場所も URL も入らない: ${name}`,
  path, origin: NEXT_BASE, viewport: SP,
  async check(page) {
    if (name === "地図") await waitAnswer(page);
    if (name === "深掘り") await waitFor(page, () => document.getElementById("gloss").textContent.trim().length > 2, "深掘りの答え");
    const r = await page.evaluate(() => {
      const pressed = [];
      addEventListener("click", (e) => { const a = e.target.closest("a"); if (a) { pressed.push(a.href); e.preventDefault(); } });
      const button = [...document.querySelectorAll("a")].filter((a) => /ご意見/.test(a.textContent) || /[?]subject=/.test(a.href));
      for (const a of button) a.click();
      return { pressed, book: button.length, text: button.map((a) => a.textContent.trim()), original: button.map((a) => a.getAttribute("href")) };
    });
    const book = name === "このサイトについて" ? 2 : 1;   // about は、連絡先の節にもう 1 本
    must(r.book === book && r.pressed.length === book, `窓口のリンクが ${r.book} 本（${book} 本のはず）`);
    must(r.text.filter((t) => t === "ご意見・不具合報告").length === 1, `字が違う: ${r.text}`);
    for (const h of r.pressed) {
      const [addressee, after] = h.split("?"), field = after.split("&").map((x) => x.split("=").map(decodeURIComponent));
      must(addressee === "mailto:contact@konjaku.hidetzu.work", `宛先が違う: ${addressee}`);
      must(JSON.stringify(field) === JSON.stringify([["subject", "今昔へのご意見・不具合報告"], ["body", "見ていた場所：\r\n\r\n起きたこと：\r\n"]]),
        `中身が違う: ${JSON.stringify(field)}`);
      must(!/[^\x21-\x7e]/.test(after), "符号にしていない字が残っている");
      must(!/\d{2}\.\d|https?|ll=|Mozilla/.test(decodeURIComponent(after)), `場所か URL か端末の情報が入っている: ${decodeURIComponent(after)}`);
    }
    must(new Set(r.pressed).size === 1, "同じ画面の中で、中身が違う");
    return `${book} 本とも「今昔へのご意見・不具合報告」`;
  },
});

for (const [name, viewport] of [["PC", DESKTOP_WIDTH], ["スマホ", SP], ["いちばん狭い幅", { width: 320, height: 640 }]]) {
  CASES.push({
    name: `${name}の連絡先はメールの 1 つで、アドレスが字でも見える`,
    path: "/about", origin: NEXT_BASE, viewport,
    async check(page) {
      const r = await page.evaluate(() => {
        const section = [...document.querySelectorAll(".about__sec")]
          .find((s) => s.querySelector(".about__h2")?.textContent.trim() === "資料とお問い合わせ");
        if (!section) return { absent: true };
        const a = section.querySelector('a[href^="mailto:"]'), q = a?.getBoundingClientRect();
        return {
          label: section.querySelectorAll('a[href^="mailto:"]').length, text: section.textContent.replace(/\s+/g, " "),
          destination: [...section.querySelectorAll("a")].map((x) => x.getAttribute("href")),
          emailAddress: a?.checkVisibility() ? a.textContent.trim() : "", right: q?.right ?? Infinity, width: innerWidth,
          band: document.querySelectorAll(".menu__item").length,
          horizontalOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
        };
      });
      must(!r.absent, "/about に連絡先の節が無い");
      must(r.label === 1 && r.emailAddress === "contact@konjaku.hidetzu.work" && r.right <= r.width, `アドレスが字で見えない: ${JSON.stringify(r)}`);
      must(!/GitHub|Issue/.test(r.text) && !r.destination.some((h) => /github/.test(h)), "連絡先に GitHub の案内が残っている");
      // **扱いは `/privacy` が持つ**（ここで約束を増やさない）
      must(r.destination.some((h) => /privacy/.test(h)), "メールの扱いの行き先が無い");
      must(r.band === 4, `名乗りのメニューが ${r.band} 本ある（⚠ 4 本のまま、と決めてある）`);
      must(!r.horizontalOverflow, "画面が横にあふれている");
      return `${r.emailAddress}（帯 ${r.band} 本のまま）`;
    },
  });
}

CASES.push({
  // **どの言語の文書かを、ブラウザが読めること**（2026-10-10 に足した）。
  //
  // **静的検査は「配信物に `lang="ja"` の字が在る」を見ている。**
  //   **ここが見るのは、解釈された結果**（`document.documentElement.lang`）。
  //   **同じ主張を 2 か所でしているのではない。****字が在ることと、根の要素に
  //     属性として付くことは別**（`<html>` を省いた文書では、字を足す場所が無い）。
  //
  // **実際に踏んだ（2026-10-10・本番）**: **7 画面すべてで空だった。**
  //   **根の要素に属性が 1 つも無かった**（`<html>` を書いていなかったので）。
  //   **読み上げの声の言語は `lang` で決まる。****日本語を日本語として読まない。**
  //
  // **1 ケースで 7 画面を回る**（画面ごとに分けると、地図を 7 回立ち上げることになる）。
  name: "どの画面も、日本語だと名乗っている",
  path: "/", origin: NEXT_BASE, viewport: SP,
  async check(page) {
    const screen = ["/", "/about", "/privacy", "/terms", "/deep", "/saved", "/take"];
    const loaded = [];
    for (const u of screen) {
      // **答えは待たない**（見るのは根の要素だけ。地図の往復に付き合わない）
      await page.goto(NEXT_BASE + u, { waitUntil: "domcontentloaded" });
      const r = await page.evaluate(() => ({
        lang: document.documentElement.lang,
        attributes: document.documentElement.getAttributeNames(),
      }));
      must(r.lang === "ja",
        `${u} が日本語だと名乗っていない（lang=${JSON.stringify(r.lang)}`
        + ` ／ 根の属性 ${r.attributes.length ? r.attributes.join(",") : "無し"}）`);
      loaded.push(u);
    }
    must(loaded.length === screen.length, `回れていない（${loaded.length}/${screen.length} 画面）`);
    return `${loaded.length} 画面すべてで lang="ja"`;
  },
});
