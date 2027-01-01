// 保存一覧画面の、渡す板の検査。合言葉とリンク、出せなかったときの出方。
import { NEXT_BASE, must, watchTime } from "../lib.mjs";
import { TOYOSU, SP, waitFor, townNameFilled, waitAnswer, PC, announcement } from "../lib-page.mjs";
import { watchDrawn } from "../watch-drawn.mjs";
import { openLinkRoute, handoffEndpoint, putPlaces, seedList, lowerLimit, watchEnd, openList, lookSheet, isSheetFine, inOrder } from "../lib-saved.mjs";

export const CASES = [];

// ---- 共有と写しは、終わるまで 2 度目を受けない。終わり方のどれでも、また押せる ----
CASES.push({
  name: "保存一覧のリンクは、共有や写しのあいだの 2 度目を受けず、終わればまた押せる",
  path: "/saved", origin: NEXT_BASE, viewport: SP,
  setup: async (page) => {
    // 見張り → 時計 → 終わりを待つ口、の順。共有と写しを偽物に替えるのは、そのあと
    page.drawn = await watchDrawn(page, () => {
      const send = document.getElementById("handOutText"), copy = document.getElementById("handCopyText");
      return send && copy && { asked: (globalThis.asked ?? []).map(({ kind }) => kind).join(","), send: send.textContent, copy: copy.textContent };
    });
    await watchTime(page); await watchEnd(page);
    await page.addInitScript(() => {
      localStorage.setItem("konjaku-next-saved-v1", JSON.stringify([{ lat: 35.6553, lon: 139.7967, name: "豊洲", value: "旧水部", at: 1 }]));
      globalThis.asked = [];
      const ask = (kind) => () => new Promise((resolve, reject) => { globalThis.asked.push({ kind, resolve, fail: (name) => reject(Object.assign(new Error("わざと"), { name })) }); });
      Object.defineProperty(navigator, "share", { configurable: true, value: ask("share") });
      Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: ask("copy") } });
    });
  },
  async check(page) {
    await openLinkRoute(page);
    const texts = await page.evaluate(() => ({ copied: KonjakuAnswer.SHARE.copied, failed: KonjakuAnswer.COPY.failed }));
    const waitAsked = (n, text) => page.waitForFunction((count) => globalThis.asked.length === count, n, { timeout: 5000 }).catch(() => { throw new Error(text); });
    const askedKinds = () => page.evaluate(() => globalThis.asked.map(({ kind }) => kind).join(","));
    const textOf = (id) => page.evaluate((x) => document.getElementById(x).textContent, id);
    const waitText = (id, text) => page.waitForFunction(([x, y]) => document.getElementById(x).textContent === y, [id, text], { timeout: 5000 });
    // 替わった字が、2.6 秒たって元に戻ること
    const waitTextBack = async (id, text) => { await page.clock.fastForward(2600); await waitText(id, text); };
    const sendText = await textOf("handOutText"), copyText = await textOf("handCopyText");
    // 呼んだ順と、2 つのボタンの字。呼んだ順は、期待した並びの頭からの一部だけ。字は、書いた順にだけ替わる
    const { drawn } = page;
    await drawn.check("押す前", inOrder((r) => r === null, (r) => !r.asked && !r.send && !r.copy, (r) => !r.asked && r.send === sendText && r.copy === copyText));
    const watchStep = (label, asked, send = [sendText], copy = [copyText]) => drawn.check(label, inOrder(...send.flatMap((sendNow) => copy.map((copyNow) => (r) => asked.startsWith(r.asked) && r.send === sendNow && r.copy === copyNow))));
    // 1 度目が終わる前に 2 回重ねる。リンクを作る時間（圧縮）も待ってから、聞いた数を見る
    const pressTwiceMore = async (id) => { await page.locator(id).click(); await page.locator(id).press("Enter"); await page.waitForEnd(); };

    await page.locator("#handOut").click(); await waitAsked(1, "共有を始めていない"); await pressTwiceMore("#handOut");
    must(await askedKinds() === "share", `共有を開いているあいだに、もう 1 回走った: ${await askedKinds()}`);
    await watchStep("共有しているあいだ", "share");
    await page.evaluate(() => globalThis.asked[0].fail("AbortError"));
    await page.locator("#handOut").click(); await waitAsked(2, "やめたあと、また共有できない");
    must(await askedKinds() === "share,share" && await textOf("handOutText") === sendText, `やめただけなのに、写したか、字が替わった: ${await askedKinds()}`);
    await watchStep("共有をやめたあと", "share,share");
    await page.evaluate(() => globalThis.asked[1].fail("NotAllowedError")); await waitAsked(3, "共有が使えないのに、写していない");
    await page.evaluate(() => globalThis.asked[2].resolve()); await waitText("handOutText", texts.copied);
    await watchStep("共有の代わりに写した", "share,share,copy", [sendText, texts.copied]); await waitTextBack("handOutText", sendText); await watchStep("字が戻る", "share,share,copy", [texts.copied, sendText]);

    await page.locator("#handCopy").click(); await waitAsked(4, "写し始めていない"); await pressTwiceMore("#handCopy");
    must(await askedKinds() === "share,share,copy,copy", `写しているあいだに、もう 1 回走ったか、共有を開いた: ${await askedKinds()}`);
    await watchStep("写しているあいだ", "share,share,copy,copy");
    await page.evaluate(() => globalThis.asked[3].fail("NotAllowedError")); await waitText("handCopyText", texts.failed);
    await watchStep("写せなかった", "share,share,copy,copy", [sendText], [copyText, texts.failed]); await waitTextBack("handCopyText", copyText); await watchStep("字が戻る", "share,share,copy,copy", [sendText], [texts.failed, copyText]);
    await page.locator("#handCopy").click(); await waitAsked(5, "写せなかったあと、また押せない");
    await page.evaluate(() => globalThis.asked[4].resolve()); await waitText("handCopyText", texts.copied);
    await watchStep("もう一度写した", "share,share,copy,copy,copy", [sendText], [copyText, texts.copied]);
    return "共有も写しも、待つあいだは 1 回。やめても、失敗しても、また押せる";
  },
});

CASES.push({
  // **渡せる長さは、実測で決めている**（2026-08-29・`tmp/measure-urllen.mjs`）。
  //   **50 件 1168 文字 / 100 件 2033 / 500 件 9172 / 700 件 12829 まで開けた。**
  //   **1000 件 18172 文字で 431**（配信側のヘッダ上限）。
  //   **以前は 2000 文字で止めていた。****実測の 6 分の 1 で、100 件の手前で止まっていた。**
  // **だから、100 件が渡せることを検査で押さえる**（戻したら落ちる）。
  name: "保存が 100 件でも渡せて、多すぎるときは渡さないと言う",
  path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport: SP,
  setup: (page) => page.addInitScript(() => {
    // **控えを先に置いてから画面を開く**（100 件を手で保存させない）。
    //   **形は `saved-places.js` が読むものと同じ。**食い違うと、画面が 0 件から始まって気づける。
    const list = Array.from({ length: 100 }, (_, i) => ({
      lat: 35.65531 + i * 0.01234, lon: 139.79672 + i * 0.01234,
      name: `東京都江東区豊洲${"一二三四五六七八九十"[i % 10]}丁目`,
      value: ["旧水部", "埋立地", "低地", "台地"][i % 4],
      gloss: "かつて水面で、その後陸地にされた土地",
      at: 1756400000000 + i * 86400000,
    }));
    // **`addInitScript` は読み込み直しでも走る。****無条件に書くと、控えを戻してしまう**
    //   （実際に踏んだ: 多すぎる控えに入れ替えて読み込み直したら、100 件へ戻っていた）。
    if (!localStorage.getItem("konjaku-next-saved-v1"))
      localStorage.setItem("konjaku-next-saved-v1", JSON.stringify(list));
    // **共有シートを差し替えて、何を渡したかを控える。**
    //   **ここが無いと、題と説明を落としても気づけない**（書き写しに来ない）。
    // **控えは読み込み直しで消える**ので、**数は `sessionStorage` に持ち越す**
    globalThis.__shared = [];
    navigator.share = (d) => {
      globalThis.__shared.push(d);
      sessionStorage.setItem("__shared", String(Number(sessionStorage.getItem("__shared") ?? 0) + 1));
      return Promise.resolve();
    };
  }),
  async check(page) {
    await waitAnswer(page);
    // **一覧は画面になった**（2026-09-01）。**地図の上の板は無い。**
    await page.goto(`${NEXT_BASE}/saved.html`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(400);
    await openLinkRoute(page);
    await page.locator("#handOut").click();
    await waitFor(page, () => globalThis.__shared.length > 0, "共有シートへ渡すもの");
    const provided = await page.evaluate(() => globalThis.__shared[0]);
    // **荷物は `#` に載る**（2026-08-30）。**`?` だと配信元へ届く。**
    must(provided.url && /\/take#\S/.test(provided.url), `リンクに中身が入っていない: ${provided.url}`);
    must(!/[?&]take=/.test(provided.url), `荷物がクエリに載っている: ${provided.url.slice(0, 60)}`);
    // **以前の上限（2000）なら、ここで「渡せません」になっていた**
    must(provided.url.length > 2000,
      `100 件のリンクが 2000 文字以下（${provided.url.length} 文字）。⚠ この検査は何も見ていない`);
    must(provided.url.length <= 12000, `渡す上限を超えている（${provided.url.length} 文字）`);
    // **渡すのは URL だけ**（2026-08-31 に主張を入れ替えた）。
    //   **前はここで「題と説明が要る」を守っていた。****それが不具合のほうだった。**
    //   **受け取ったアプリが 1 本の字につなげるので、貼っても開けない**
    //     （Owner が実機で 2 度踏んだ）。**件数は、渡す前の画面で見えている。**
    must(Object.keys(provided).sort().join(",") === "url",
      `共有に URL 以外が混ざっている: ${Object.keys(provided).join(",")}`);
    // **地名を入れない**（共有シートの先に地名が残る。`docs/adr/0008` の主旨）
    must(!/豊洲/.test(provided.url), `共有の URL に地名が入っている: ${provided.url.slice(0, 60)}`);

    // **多すぎるときは、渡さないと言う**（黙って切らない）
    await page.evaluate(() => {
      const big = Array.from({ length: 1500 }, (_, i) => ({
        lat: 35 + i * 0.001, lon: 139 + i * 0.001,
        name: "非常に長い名前を持つ架空の町名でリンクを膨らませるための行",
        value: "旧水部", gloss: "かつて水面", at: 1756400000000 + i,
      }));
      localStorage.setItem("konjaku-next-saved-v1", JSON.stringify(big));
    });
    // **手渡しは `/saved` が持つ**（2026-09-01）。**地図へ戻る必要が無い。**
    //   **前はここで地図を読み込み直して待っていた。****いる場所が `/saved` に変わった。**
    //   **直さないと、地図の答えを `/saved` で待って止まる。**
    // **一覧は画面になった**（2026-09-01）。**地図の上の板は無い。**
    await page.goto(`${NEXT_BASE}/saved.html`, { waitUntil: "domcontentloaded" });
    await waitFor(page, () => !document.getElementById("crossDev")?.hidden, "別の端末への入口");
    await openLinkRoute(page);
    const previousCount = await page.evaluate(() => Number(sessionStorage.getItem("__shared") ?? 0));
    await page.locator("#handOut").click();
    await waitFor(page, () => document.getElementById("codeNote").textContent, "渡せない知らせ");
    const after = await page.evaluate(() => ({
      text: document.getElementById("codeNote").textContent.trim(),
      providedCount: Number(sessionStorage.getItem("__shared") ?? 0),
    }));
    must(after.providedCount === previousCount, "長すぎるのに渡してしまった");
    must(/渡せません/.test(after.text), `長すぎるときに言っていない: ${after.text}`);
    return `100 件 = ${provided.url.length} 文字を渡した ／ 1500 件は「${after.text}」`;
  },
});

CASES.push({
  // **合言葉の板**（`docs/adr/0072`）。**サーバはまだ無い**ので、**契約どおり返す偽物を置く。**
  //   **偽物は `docs/sync-api.md` の形に合わせる。****ずれたら、本物で動かない。**
  // **残り時間の字は、返ってきた `ttl_sec` から作られること**を見る。
  //   **直書きだと、設定を変えたとき画面だけ前の数字のまま残る。**
  //   **だから 300 ではなく 600 を返して、「10 分」に変わることを確かめる。**
  name: "合言葉を出すと、住所と合言葉と残り時間が出る",
  path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport: SP,
  // **本物の口を呼ぶ。****期限は環境変数で 600 秒にする**（既定は 300）。
  //   **画面が `ttl_sec` から文を作っているなら「10 分」になる。**
  //   **既定のままだと、直書きと区別がつかない。**
  setup: (page) => handoffEndpoint(page, { env: { HANDOFF_TTL_SEC: "600" } }),
  async check(page) {
    await waitAnswer(page);
    await waitFor(page, () => !document.getElementById("share").hidden, "判定");
    await page.locator("#save").click();
    await waitFor(page,
      () => document.getElementById("save").getAttribute("aria-pressed") === "true", "保存ずみ");
    // **答えの字の大きさは、地図の画面で先に控える**（2026-09-01）。
    //   **合言葉は `/saved` へ移したので、そこに `#gloss` は無い。**
    //   **主張は「合言葉が答えより大きい」。****比べる相手は変えていない。**
    const answerText = await page.evaluate(() =>
      Math.round(parseFloat(getComputedStyle(document.getElementById("gloss")).fontSize)));
    // **一覧は画面になった**（2026-09-01）。**地図の上の板は無い。**
    await openList(page);
    const drawn = await watchDrawn(page, lookSheet);
    await page.locator("#crossDev").click();
    await waitFor(page, () => !document.getElementById("code").hidden, "合言葉の板");
    await page.locator("#byCode").click();
    await waitFor(page,
      () => document.getElementById("codeWord").textContent.trim().length > 0, "合言葉");
    const r = await page.evaluate(() => {
      const t = (id) => document.getElementById(id).textContent.trim();
      const word = document.getElementById("codeWord");
      const q = word.getBoundingClientRect();
      return { address: t("codeUrl"), handoffCode: t("codeWord"), note: t("codeLeft"),
               shareMethod: document.getElementById("codeWays").checkVisibility(),
               textSize: Math.round(parseFloat(getComputedStyle(word).fontSize)),
               insideSheet: q.bottom <= innerHeight && q.top >= 0 };
    });
    // **合言葉は本物が作る**ので、字そのものは決め打ちしない。**形だけ見る**
    must(/^[0-9A-HJKMNP-TV-Z]{8}$/.test(r.handoffCode), `合言葉の形が違う: ${r.handoffCode}`);
    // **画面が出した住所を、そのまま開く**（字を突き合わせない）。
    //   **本番では `/take.html` が `/take` へ 307 で寄せられる**（実測 2026-08-30）。
    //   **手元の配信は寄せないので、字で見ていると、本番と 1 手ずれても気づけない。**
    //   **だから「出した住所が本当に開くか」を見る。**
    must(/\/take$/.test(r.address), `受け取り口の住所が出ていない: ${r.address}`);
    // 途中も同じ。合言葉の段が出たら、はじめから、住所・合言葉・残り時間がそろい、収まっている。出した住所が開くかは、検査が自分で開くので、途中は見ない
    const isWhole = (seen) => /\/take$/.test(seen.address) && /^[0-9A-HJKMNP-TV-Z]{8}$/.test(seen.word) && /^あと (10 分 0|9 分 5\d) 秒使えます$/.test(seen.left) && seen.wordSize > answerText && seen.isWordInside;
    await drawn.wait("合言葉の段に、足りない物が在る", (seen) => seen.isCodeShown && isSheetFine({ isCodeFine: isWhole })(seen), { isAllowed: inOrder((seen) => !seen?.isOpen, (seen) => !seen.isCodeShown && isSheetFine()(seen), isSheetFine({ isCodeFine: isWhole })) });
    const opened = await page.evaluate(async (u) => {
      // **開けないことを、例外のまま投げない。****何が起きたかを字で返す**
      //   （「Failed to fetch」だけだと、住所が悪いのか配信が落ちたのか分からない）。
      try {
        const res = await fetch(`${location.protocol}//${u}`, { redirect: "follow" });
        return { status: res.status, text: (await res.text()) };
      } catch (e) { return { status: 0, text: "", failure: String(e).slice(0, 80) }; }
    }, r.address);
    must(opened.status === 200,
      `画面が出した住所が開かない（${r.address} → ${opened.failure ?? opened.status}）`);
    must(/<h1[^>]*>合言葉で受け取る</.test(opened.text),
      `画面が出した住所が、受け取り口ではない（${r.address}）`);
    // **ttl_sec から作っていること**（600 秒 → 10 分。直書きなら 5 分のまま）
    must(/^あと (10 分 0|9 分 5\d) 秒使えます$/.test(r.note), `残り時間が ttl_sec から作られていない: ${r.note}`);
    must(!/消えます/.test(r.note), `「消えます」と言っている: ${r.note}`);
    // **合言葉が主役。****答えの字より大きい**（打ち写すもの）
    must(r.textSize > answerText,
      `合言葉が主役になっていない（合言葉 ${r.textSize}px ／ 答え ${answerText}px）`);
    must(!r.shareMethod, "合言葉が出たのに、渡し方のボタンも残っている");
    must(r.insideSheet, "合言葉が画面に収まっていない");
    return `${r.handoffCode}（${r.textSize}px）／ ${r.address} ／ ${r.note.slice(0, 22)}…`;
  },
});

CASES.push({
  // **預けられなかったとき**（`CLAUDE.md` §4-1）。**できないことから書き始めない。**
  //   **代わりにできること（リンク）を、開いて見せる。**
  // **こちらの都合を、相手や回線の都合のように言わない**（「取得できませんでした」と書かない）。
  name: "合言葉を出せなかったとき、リンクの道は使えると言う",
  path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport: SP,
  setup: (page) => handoffEndpoint(page, { drop: 503 }),
  async check(page) {
    await waitAnswer(page);
    await waitFor(page, () => !document.getElementById("share").hidden, "判定");
    await page.locator("#save").click();
    await waitFor(page,
      () => document.getElementById("save").getAttribute("aria-pressed") === "true", "保存ずみ");
    // **一覧は画面になった**（2026-09-01）。**地図の上の板は無い。**
    await page.goto(`${NEXT_BASE}/saved.html`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(400);
    await page.locator("#crossDev").click();
    await waitFor(page, () => !document.getElementById("code").hidden, "合言葉の板");
    await page.locator("#byCode").click();
    await waitFor(page, () => document.getElementById("codeNote").textContent.trim().length > 0, "断り");
    const r = await page.evaluate(() => {
      const link = document.getElementById("handOut");
      return { note: document.getElementById("codeNote").textContent.trim(),
               handoffCode: document.getElementById("codeWord").textContent.trim(),
               mainShown: !document.getElementById("codeBody").hidden,
               linkVisible: link.checkVisibility(),
               entry: document.getElementById("byCodeText").textContent.trim() };
    });
    must(r.linkVisible, "代わりの道（リンク）が開いていない");
    must(!r.mainShown && !r.handoffCode,
      `合言葉が出せていないのに、器だけ出している（${JSON.stringify(r.handoffCode)}）`);
    // **「取得できませんでした」と書かない**（利用者の回線の話に読める）
    must(!/取得できません|通信できません|届いていません/.test(r.note),
      `こちらの都合を、相手や回線の都合のように言っている: ${r.note}`);
    must(r.note === "合言葉を出せませんでした。「リンクを送る」は使えます。", `代わりにできることを言っていない: ${r.note}`);
    must(r.entry === "合言葉で共有", `入口の字が戻っていない: ${r.entry}`);
    return `「${r.note.slice(0, 30)}…」／ リンクの道が開いている`;
  },
});
// 押すたびに知らせを空にしておく。前の知らせが残っていて通る、を避ける
const pressAndRead = async (page, id, key) => {
  await page.evaluate(() => { document.getElementById("codeNote").textContent = ""; });
  await page.locator(`#${id}`).click();
  await waitFor(page, () => document.getElementById("codeNote").textContent, `${id} を押したあとの知らせ`);
  const r = await page.evaluate((key) => {
    const note = document.getElementById("codeNote"), board = document.getElementById("code"), a = note.getBoundingClientRect(), b = board.getBoundingClientRect();
    return { said: note.textContent, expected: KonjakuAnswer.SHARE[key], role: note.getAttribute("role"),
      isInside: a.top >= Math.max(0, b.top) && a.bottom <= Math.min(innerHeight, b.bottom) && a.left >= 0 && a.right <= innerWidth,
      isCut: note.scrollWidth > note.clientWidth || note.scrollHeight > note.clientHeight + 1 || board.scrollWidth > board.clientWidth,
      buttons: ["byCodeText", "handOutText", "handCopyText"].map((x) => document.getElementById(x).textContent).join("、") };
  }, key);
  must(r.said === r.expected, `${id} の知らせが違う: ${r.said}`);
  must(r.isInside && !r.isCut && r.role === "status", `知らせが見えないか、切れている: ${JSON.stringify(r)}`);
  must(r.buttons === "合言葉で共有、リンクを送る、リンクをコピー", `ボタンの字が替わったまま: ${r.buttons}`);
};
for (const [label, hasGzip, onlyLinkFails, bothFail, width, height, scale] of [
  ["390px", true, 800, 1200, 390, 664, 1], ["320px", true, 800, 1200, 320, 568, 1], ["320px・字 200%", true, 800, 1200, 320, 568, 2],
  ["PC", true, 800, 1200, 1280, 800, 1], ["圧縮できないブラウザ・320px・字 200%", false, 150, 300, 320, 568, 2],
]) CASES.push({
  name: `保存した場所が多すぎて渡せないとき、使えない渡し方を勧めず、字が切れない（${label}）`,
  path: "/saved", origin: NEXT_BASE, viewport: { width, height },
  async setup(page) {
    await handoffEndpoint(page);
    await page.addInitScript(({ hasGzip, scale }) => {
      if (!hasGzip) delete globalThis.CompressionStream;
      globalThis.sentLinks = []; navigator.share = async (d) => { sentLinks.push(d.url); };
      addEventListener("DOMContentLoaded", () => { document.documentElement.style.fontSize = `${scale * 100}%`; });
    }, { hasGzip, scale });
  },
  async check(page) {
    const reopen = async () => { await page.locator("#codeClose").click(); await openLinkRoute(page); };
    await putPlaces(page, bothFail);
    await openLinkRoute(page);
    // リンクが先。合言葉はまだ試していないので、勧める
    await pressAndRead(page, "handOut", "tooManyForLink"); await pressAndRead(page, "handCopy", "tooManyForLink");
    // 合言葉も断られたら、どれを押しても同じことを言う。板を開き直しても覚えている
    await pressAndRead(page, "byCode", "tooManyForBoth"); await pressAndRead(page, "handOut", "tooManyForBoth"); await pressAndRead(page, "handCopy", "tooManyForBoth");
    await reopen();
    must(await page.evaluate(() => !document.getElementById("codeNote").textContent), "開き直しても、前の知らせが残っている");
    await pressAndRead(page, "handOut", "tooManyForBoth");
    // ボタンの字がもとに戻る 2.6 秒を過ぎても、残っている
    if (label === "390px") { await page.waitForTimeout(3000); must(await page.evaluate(() => document.getElementById("codeNote").textContent === KonjakuAnswer.SHARE.tooManyForBoth), "読み終わる前に、知らせが消えた"); }
    must(await page.evaluate((n) => KonjakuSaved.load(localStorage).list.length === n && !sentLinks.length, bothFail), "保存が減ったか、多すぎるのに送った");
    // 減って、合言葉なら渡せる
    await putPlaces(page, onlyLinkFails);
    await pressAndRead(page, "handOut", "tooManyForLink");
    await page.locator("#byCode").click();
    await waitFor(page, () => document.getElementById("codeWord").checkVisibility() && document.getElementById("codeWord").textContent.length === 8, "減らしたあとの合言葉");
    await page.locator("#codeBack").click();
    await pressAndRead(page, "handOut", "tooManyForLink");
    // もっと減って、リンクでも渡せる。前の知らせは残さない
    await putPlaces(page, 3);
    await page.locator("#handOut").click();
    await waitFor(page, () => sentLinks.length === 1 && !document.getElementById("codeNote").textContent, "減らしたあとのリンク");
    return `${bothFail} か所はどちらも不可 → ${onlyLinkFails} か所は合言葉だけ → 3 か所はリンクも`;
  },
});

CASES.push({
  name: "合言葉が 2 度断られたあと、1 度めより多いままの一覧で、リンクが合言葉を勧め直さない",
  path: "/saved", origin: NEXT_BASE, viewport: SP,
  setup: (page) => handoffEndpoint(page),
  async check(page) {
    await putPlaces(page, 1150); await openLinkRoute(page);
    await pressAndRead(page, "byCode", "tooManyForBoth");
    await putPlaces(page, 1400); await pressAndRead(page, "byCode", "tooManyForBoth");
    // 1 度めより多いので、合言葉でも渡せないと分かっている
    await putPlaces(page, 1250); await pressAndRead(page, "handOut", "tooManyForBoth"); await pressAndRead(page, "handCopy", "tooManyForBoth");
    return "1150・1400 で断られ、1250 でも「どちらでも渡せない」のまま";
  },
});

// 大きさのほかのわけで、合言葉を出せなかったとき。リンクも長すぎるなら、リンクを勧めない。
for (const [reason, label, fail, width, height, scale] of [
  ["続けて試した（429）", "320px・字 200%", (r) => r.fulfill({ status: 429, contentType: "application/json", body: '{"error":"x"}' }), 320, 568, 2],
  ["サーバが答えられない（503）", "320px", (r) => r.fulfill({ status: 503, body: "" }), 320, 568, 1],
  ["つながらない", "390px", (r) => r.abort(), 390, 664, 1],
  ["返事が来ない", "PC", () => {}, 1280, 800, 1],
]) CASES.push({
  name: `合言葉を出せず、リンクも長すぎるとき、使えないリンクを勧めない（${reason}・${label}）`,
  path: "/saved", origin: NEXT_BASE, viewport: { width, height },
  async setup(page) {
    await handoffEndpoint(page);
    page.isFailing = true;
    await page.route("**/api/handoff", (r) => (page.isFailing ? fail(r) : r.fallback()));
    await lowerLimit(page);
    await page.addInitScript((scale) => {
      globalThis.sentLinks = []; navigator.share = async (d) => { sentLinks.push(d.url); };
      addEventListener("DOMContentLoaded", () => { document.documentElement.style.fontSize = `${scale * 100}%`; });
    }, scale);
  },
  async check(page) {
    await putPlaces(page, 800); await openLinkRoute(page);
    // どの順に押しても、使えない渡し方を勧めない
    await pressAndRead(page, "byCode", "codeFailedNoLink"); await pressAndRead(page, "handOut", "tooManyForLink");
    await pressAndRead(page, "byCode", "codeFailedNoLink"); await pressAndRead(page, "handCopy", "tooManyForLink");
    await pressAndRead(page, "byCode", "codeFailedNoLink");
    if (label === "390px") { await page.waitForTimeout(3000); must(await page.evaluate(() => document.getElementById("codeNote").textContent === KonjakuAnswer.SHARE.codeFailedNoLink), "読み終わる前に、知らせが消えた"); }
    // 減って、リンクで渡せる。前の知らせは残さず、合言葉が出ないときの字は「リンクを送る」を勧める
    await putPlaces(page, 3); await page.locator("#handOut").click();
    await waitFor(page, () => sentLinks.length === 1 && !document.getElementById("codeNote").textContent, "減らしたあとのリンク");
    await pressAndRead(page, "byCode", "cannotIssue");
    // 大きすぎると分かっている量なら、ほかのわけで出せなくても「少したってから」と言わない
    page.isFailing = false; await putPlaces(page, 1200); await pressAndRead(page, "byCode", "tooManyForBoth");
    page.isFailing = true; await pressAndRead(page, "byCode", "tooManyForBoth");
    return "合言葉 → リンク → 合言葉 と押しても、食い違わない";
  },
});

// ---- 「別の端末に共有」を押したら、板が必ず見える範囲に出る ----
//   一覧が長いほど、ボタンはページの下に在る。板をページに留めていたときは、
//   20 件で板が画面の外に出て、押しても何も起きないように見えた。
for (const [caseName, itemCount, width, height, fontScale] of [
  ["20 件", 20, 390, 844, 1], ["20 件・広い幅", 20, 1280, 800, 1],
  ["2 件・狭い幅・字 200%", 2, 320, 640, 2], ["20 件・背の低い画面", 20, 667, 375, 1],
]) for (const canShow of [true, false]) CASES.push({
  name: `渡す板は、押したら見える所に出る（${caseName}・合言葉を${canShow ? "出せた" : "出せなかった"}）`,
  path: "/saved", origin: NEXT_BASE, viewport: { width: width, height: height },
  setup: async (page) => {
    await page.route("**/api/handoff", (r) => r.fulfill(canShow
      ? { status: 200, contentType: "application/json", body: JSON.stringify({ code: "AB3CD4EF", ttl_sec: 300 }) }
      : { status: 503, contentType: "application/json", body: "{}" }));
    await page.addInitScript(([itemCount, fontScale]) => {
      localStorage.setItem("konjaku-next-saved-v1", JSON.stringify(Array.from({ length: itemCount }, (_, i) =>
        ({ lat: 35 + i / 100, lon: 139, name: `場所 ${i + 1}`, value: "低地", at: 1 }))));
      addEventListener("DOMContentLoaded", () => { document.documentElement.style.fontSize = `${fontScale * 100}%`; });
    }, [itemCount, fontScale]);
  },
  async check(page) {
    const measure = () => page.evaluate(() => {
      const r = document.getElementById("code").getBoundingClientRect();
      const band = document.querySelector(".tabs"), bottom = band?.checkVisibility() ? band.getBoundingClientRect().top : innerHeight;
      return { top: Math.round(r.top), bottomGap: Math.round(bottom - r.bottom), left: Math.round(r.left),
        right: Math.round(document.documentElement.clientWidth - r.right), y: Math.round(scrollY),
        // 広い幅では、一覧だけが中で動く（read-wide.css）
        listView: Math.round(document.getElementById("list").scrollTop) };
    });
    const isVisible = (r, whenAt) => {
      must(r.top >= 0 && r.bottomGap >= 0, `${whenAt}: 板が見える範囲から出ている: ${JSON.stringify(r)}`);
      must(r.left >= 0 && Math.abs(r.left - r.right) <= 1, `${whenAt}: 板が左右の真ん中に無い: ${JSON.stringify(r)}`);
    };
    await waitFor(page, () => document.getElementById("crossDev").checkVisibility(), "ボタン");
    // 狭い幅では、ボタンを下に留めているので、動かさなくても押せる。いちばん下まで動かして押す
    await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
    await page.locator("#crossDev").click();
    await waitFor(page, () => document.getElementById("code").checkVisibility(), "板");
    const pressed = await measure();
    must(pressed.y > 0 || pressed.listView > 0, "ページも一覧も動かさずに押せた（この検査が何も見ていない）");
    isVisible(pressed, "押したとき");
    must(await page.evaluate(() => document.activeElement.id) === "code", "板へフォーカスが移っていない（読み上げで気づけない）");
    // ページを動かしても、板は残る
    await page.evaluate(() => scrollTo(0, 0)); isVisible(await measure(), "ページを上まで動かしたとき");
    await page.evaluate((y) => scrollTo(0, y), pressed.y);
    // 板が画面より高くても、中を動かせば、終わりまで読めて「閉じる」を押せる
    const button = await page.evaluate(() => {
      const c = document.getElementById("code"), b = document.getElementById("codeClose");
      c.scrollTop = c.scrollHeight;
      const r = b.getBoundingClientRect();
      return { isHit: document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === b, x: c.scrollWidth - c.clientWidth };
    });
    must(button.isHit && button.x <= 0, `板の終わりまで行けない: ${JSON.stringify(button)}`);
    await page.locator("#codeClose").click();
    const after = await page.evaluate(() => ({ focus: document.activeElement.id, y: Math.round(scrollY) }));
    must(after.focus === "crossDev" && after.y === pressed.y, `閉じたら、見ていた所から動いた: ${JSON.stringify(after)}（前 ${pressed.y}）`);
    return `板の上 ${pressed.top}px・左右 ${pressed.left}px・閉じると元の位置`;
  },
});
const runAll = async (page, y) => {
  const before = await page.evaluate(() => window.ran);
  await page.mouse.move(SP.width / 2, y); await page.mouse.wheel(0, 600);
  await page.waitForFunction((n) => window.ran > n, before, { timeout: 8000 });
};
const sheetStatus = (page) => page.evaluate(() => {
  const sheet = document.getElementById("code"), top = document.elementFromPoint(innerWidth / 2, 4);
  return { isShown: sheet.checkVisibility(), focus: document.activeElement.id, y: Math.round(scrollY),
    scrim: top.id === "phoneVeil", roleName: sheet.getAttribute("role"),
    pressableBehind: [...document.querySelectorAll("a[href],button,summary")].filter((e) => !sheet.contains(e) && !e.closest("[inert]")).length };
});
CASES.push({
  name: "狭い幅の合言葉の板は、一覧の上に重なり、後ろは動かず、Esc でも閉じる",
  path: "/saved", origin: NEXT_BASE, viewport: SP, setup: seedList(20),
  async check(page) {
    const open = async () => {
      await page.locator("#crossDev").click();
      await waitFor(page, () => document.getElementById("code").checkVisibility(), "板");
    };
    const isOverlapping = async (whenAt, y) => {
      const r = await sheetStatus(page);
      must(r.isShown && r.scrim && r.roleName === "dialog" && !r.pressableBehind && r.y === y && r.focus === "code", `${whenAt}: ${JSON.stringify(r)}`);
    };
    const cameBack = async (whenAt, y) => {
      const r = await sheetStatus(page);
      must(!r.isShown && !r.scrim && r.roleName === null && r.pressableBehind > 0 && r.y === y && r.focus === "crossDev", `${whenAt}: ${JSON.stringify(r)}`);
    };
    await waitFor(page, () => document.getElementById("crossDev").checkVisibility(), "ボタン");
    must((await sheetStatus(page)).pressableBehind > 20, "一覧の行が押せない（この検査が何も見ていない）");
    await runAll(page, 300);
    const y = (await sheetStatus(page)).y;
    must(y > 0, "板が無いのに、回しても一覧が動かない（この検査が何も見ていない）");
    await open(); await isOverlapping("開いた", y);
    // 後ろの上でも、板の上でも、回して一覧が動かない
    await runAll(page, 60); await runAll(page, SP.height - 60); await isOverlapping("回した", y);
    // 幕を押しても閉じない（打ち写している途中で、触れて消えないように）
    await page.mouse.click(SP.width / 2, 60); await isOverlapping("幕を押した", y);
    // 読み上げに届くのは、板の中だけ
    const c = await page.context().newCDPSession(page);
    const { nodes } = await c.send("Accessibility.getFullAXTree");
    const arrives = nodes.filter((n) => !n.ignored && ["link", "button", "heading"].includes(n.role?.value)).map((n) => n.name.value);
    must(arrives.map((x) => x.replace(/ .*/, "")).sort().join() === ["別の端末に共有", "合言葉で共有", "リンクを送る", "リンクをコピー", "閉じる"].sort().join(), `板のほかも読み上げに届く: ${arrives.join("・")}`);
    await page.keyboard.press("Escape"); await cameBack("Esc", y);
    await open(); await page.locator("#codeClose").click(); await cameBack("閉じるを押した", y);
    // 出したまま横に回しても、板と合言葉は残る。広い幅では重ねない
    await open(); await page.locator("#byCode").click(); await waitFor(page, () => document.getElementById("codeWord").textContent === "WWWWWWWW", "合言葉");
    await page.setViewportSize(PC);
    await waitFor(page, () => document.getElementById("phoneVeil").hidden && document.querySelector("#listItems a").getAttribute("href").startsWith("./deep?"), "広い幅の形");
    const isWide = await sheetStatus(page);
    must(isWide.isShown && isWide.roleName === null && isWide.pressableBehind > 20 && await page.locator("#codeWord").textContent() === "WWWWWWWW", `広い幅にしたら: ${JSON.stringify(isWide)}`);
    await page.setViewportSize(SP);
    await waitFor(page, () => !document.getElementById("phoneVeil").hidden && document.querySelector("#listItems a").getAttribute("href").startsWith("./?"), "狭い幅の形");
    // ほかのタブで全部外したら、板も幕も消え、フォーカスは「← 地図」へ
    await page.evaluate(() => { const k = "konjaku-next-saved-v1"; localStorage.setItem(k, "[]"); dispatchEvent(new StorageEvent("storage", { key: k })); });
    const absent = await sheetStatus(page);
    must(!absent.isShown && !absent.scrim && absent.pressableBehind > 0 && absent.focus === "phoneBack", `全部外したら: ${JSON.stringify(absent)}`);
    return "重なる・動かない・Esc と閉じるで戻る・回しても残る";
  },
});

CASES.push({
  // **写す口と送る口を分けた**（2026-08-30。Owner が実機で踏んだ）。
  //   **共有シートの「コピー」は、題と説明と URL をつなげて写す。****貼っても開けない。**
  //   **消すのではなく分ける**（`docs/adr/0072` は「共有シートの先で何のリンクか字で分かる」を
  //   求めている。**両方を立てる**）。
  name: "リンクは、送る口と写す口が分かれている",
  path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport: SP,
  setup: (page) => Promise.all([
    page.context().grantPermissions(["clipboard-read", "clipboard-write"], { origin: NEXT_BASE }),
    page.addInitScript(() => {
      globalThis.__shared = [];
      navigator.share = (d) => { globalThis.__shared.push(d); return Promise.resolve(); };
    }),
  ]),
  async check(page) {
    await waitAnswer(page);
    await waitFor(page, () => !document.getElementById("share").hidden, "判定");
    await page.locator("#save").click();
    await waitFor(page,
      () => document.getElementById("save").getAttribute("aria-pressed") === "true", "保存ずみ");
    await townNameFilled(page);   // リンクには町名も載る
    // **一覧は画面になった**（2026-09-01）。**地図の上の板は無い。**
    await page.goto(`${NEXT_BASE}/saved.html`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(400);
    await openLinkRoute(page);

    // **写す口。****URL だけが写ること**（題も説明も混ざらない）
    await page.evaluate(() => navigator.clipboard.writeText(""));
    await page.locator("#handCopy").click();
    await waitFor(page, async () => (await navigator.clipboard.readText()).length > 0, "写した字");
    const didCopy = await page.evaluate(() => navigator.clipboard.readText());
    must(/^https?:\/\/\S+$/.test(didCopy.trim()),
      `写した字が URL だけではない（${didCopy.length} 文字）: ${didCopy.slice(0, 80)}`);
    must(!/今昔|保存した場所|件/.test(didCopy),
      `写した字に題や説明が混ざっている: ${didCopy.slice(0, 80)}`);
    must(/\/take#/.test(didCopy), `写した URL が受け取り口を指していない: ${didCopy.slice(0, 60)}`);
    must(!/[?&]take=/.test(didCopy), `写した URL の荷物がクエリに載っている: ${didCopy.slice(0, 60)}`);

    // **送る口も、URL だけを渡す**（2026-08-31 に主張を入れ替えた）。
    //   **前はここで「題と説明が付くこと」を守っていた。****それが不具合のほうだった。**
    //   **受け取ったアプリが題・説明・URL をつなげて 1 本の字にするので、貼っても開けない**
    //     （Owner が実機で 2 度踏んだ。2 度目は URL の末尾に字が付いていた）。
    //   **つなぎ方は向こうが決めるので、こちらでは前にも後ろにも置けない。**
    //   **検査は守るべきことを固定する。****間違った主張は、間違ったまま固定される**
    //     （`CLAUDE.md` §9）。**だから主張ごと入れ替える。**
    await page.locator("#handOut").click();
    await waitFor(page, () => globalThis.__shared.length > 0, "共有シートへ渡すもの");
    const sent = await page.evaluate(() => globalThis.__shared[0]);
    const providedKey = Object.keys(sent).sort().join(",");
    must(providedKey === "url", `送る口が URL 以外も渡している（${providedKey}）`);
    must(sent.url === didCopy.trim() || /\/take#/.test(sent.url),
      `送る口の URL が違う: ${sent.url?.slice(0, 60)}`);
    // **地名を入れない**（共有シートの先に地名が残る）
    must(!/豊洲/.test(sent.url), `送る口の URL に地名が入っている: ${sent.url.slice(0, 60)}`);
    return `写す ${didCopy.length} 文字（URL だけ）／ 送る url だけ`;
  },
});

// ---- 端末の外へ出すボタンは、押す前に、サーバに送ると言う ----
//   送るのは「合言葉で共有」だけ。言葉はボタンの中に在り、読み上げでも、ボタンの名前と一緒に届く。
//   板を開いて閉じただけでは、1 本も送らない。
const sentText = "合言葉で共有 サーバに送り、5 分だけ使える合言葉を出します", unsentTexts = "リンクを送る サーバには送りません。長いリンクを、自分あてに送ります";
for (const [width, height, fontScale] of [[320, 640, 1], [390, 844, 1], [1280, 800, 1], [320, 640, 2]]) CASES.push({
  name: `別の端末に共有する板は、押す前に、サーバに送ると言い、選ぶまで何も送らない（${width}px${fontScale > 1 ? "・字 200%" : ""}）`,
  path: "/saved", origin: NEXT_BASE, viewport: { width: width, height: height },
  setup: async (page) => {
    page.sent = [];
    page.on("request", (q) => { if (/\/api\/events$/.test(q.url())) page.sent.push(JSON.parse(q.postData())); });
    await page.route("**/api/handoff", (r) => r.fulfill({ status: 503, contentType: "application/json", body: "{}" }));
    await page.addInitScript(([fontScale]) => {
      localStorage.setItem("konjaku-next-saved-v1", JSON.stringify([{ lat: 35.6553, lon: 139.7967, name: "豊洲", value: "旧水部", at: 1 }]));
      addEventListener("DOMContentLoaded", () => { document.documentElement.style.fontSize = `${fontScale * 100}%`; });
    }, [fontScale]);
  },
  async check(page) {
    let requests = [];
    await waitFor(page, () => document.getElementById("crossDev").checkVisibility(), "ボタン");
    await waitFor(page, () => performance.getEntriesByType("resource").some((e) => /\/api\/events$/.test(e.name)), "開いたことの計測");
    await page.waitForLoadState("networkidle");   // 広い幅では、右の読み物が読み終わってから数える
    page.on("request", (q) => requests.push(q.url()));
    const inspect = async (whenAt) => {
      await page.locator("#crossDev").click();
      await waitFor(page, () => document.getElementById("byCode").checkVisibility(), "渡し方");
      const r = await page.evaluate(() => ({ heading: document.querySelector("#code h2").textContent, x: document.documentElement.scrollWidth - innerWidth,
        isVisible: ["byCode", "handOut"].every((id) => document.getElementById(id).querySelector("small").checkVisibility()) }));
      must(r.heading === "別の端末に共有" && r.isVisible && r.x <= 0, `${whenAt}: ${JSON.stringify(r)}`);
      const voiceText = [await announcement(page, "#byCode"), await announcement(page, "#handOut")];
      must(voiceText[0] === sentText && voiceText[1] === unsentTexts, `${whenAt}: サーバに送るかどうかを、ボタンが言っていない: ${voiceText.join(" ／ ")}`);
    };
    const close = async () => { await page.locator("#codeClose").click(); await page.waitForTimeout(400); };
    await inspect("1 度目"); await close(); await inspect("閉じたあと"); await close();
    must(!requests.length, `開いて閉じただけで、送っている: ${requests.join(" ")}`);
    await inspect("3 度目"); await page.locator("#byCode").click();
    await waitFor(page, () => document.getElementById("codeNote").textContent !== "", "返事");
    must(requests.length === 1 && /\/api\/handoff$/.test(requests[0]), `押したのに送っていないか、ほかへも送っている: ${requests.join(" ")}`);
    must(page.sent.length > 0, "計測が 1 本も飛んでいない（この検査が何も見ていない）");
    must(!page.sent.some((e) => /^share/.test(e.event_type)), "端末への受け渡しを、リンクの共有として数えている");
    // ほかのタブで全部外したら、口も板も消える
    await page.evaluate(() => { const k = "konjaku-next-saved-v1"; localStorage.setItem(k, "[]"); dispatchEvent(new StorageEvent("storage", { key: k })); });
    must(await page.evaluate(() => !["crossDev", "code"].some((id) => document.getElementById(id).checkVisibility())), "渡すものが無いのに残っている");
    return "選ぶ前は 0 本・押すと 1 本・全部外すと消える";
  },
});
for (const [name, setUp] of [
  ["1 件も無い", () => {}],
  ["控えが壊れている", () => localStorage.setItem("konjaku-next-saved-v1", "{")],
  ["置き場が無い", () => Object.defineProperty(window, "localStorage", { get() { throw new DOMException("使えない（わざと）", "SecurityError"); } })],
]) CASES.push({
  name: `渡すボタンが無いときは、サーバに送るとも言わない（${name}）`,
  path: "/saved", origin: NEXT_BASE, viewport: SP,
  setup: (page) => page.addInitScript(setUp),
  async check(page) {
    await waitFor(page, () => document.getElementById("listEmpty").checkVisibility(), "空の案内");
    const r = await page.evaluate(() => ({ button: document.getElementById("crossDev").checkVisibility(), sheet: document.getElementById("code").checkVisibility(),
      text: document.getElementById("byCode").textContent.replace(/\s+/g, " ").trim(), visibleText: document.querySelector("main").innerText }));
    must(!r.button && !r.sheet && r.text.includes("サーバに送り") && !r.visibleText.includes("サーバ"), `ボタンが無いのに、送ると言っている: ${JSON.stringify(r)}`);
    return "ボタンも、送るという字も出ない";
  },
});
