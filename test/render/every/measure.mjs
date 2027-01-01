// 計測の検査。開いたときに 1 本だけ飛ぶことと、場所が載らないことを見る。
import { NEXT_BASE, must, watchTime, passTime } from "../lib.mjs";
import WORKER_NEXT from "../../../server/worker.js";
import { TOYOSU, SP, waitFor, untilCount, waitAnswer, waitEras, openPage, captureTelemetry } from "../lib-page.mjs";
import { waitForWrite } from "../lib-saved.mjs";

export const CASES = [];

// 保存した場所を n 件置いてから開く（形は `saved-places.js` が読むものと同じ）。
const seedCache = (page, n) => page.addInitScript((n) => {
  localStorage.setItem("konjaku-next-saved-v1", JSON.stringify(Array.from({ length: n }, (_, i) => ({
    lat: 35.65531 + i * 0.01234, lon: 139.79672 + i * 0.01234,
    name: "東京都江東区豊洲", value: "埋立地", at: 1756400000000 + i * 86400000,
  }))));
}, n);

for (const [name, path, waitingOnes, needed, cache = null] of [
  ["このサイトについて", "/about", null, { event_type: "page_load", page: "about", entry_point: null }],
  // **深掘りも `page_load`**（2026-09-08。`docs/adr/0104`）。
  //   **名前は消したが、情報は消していない。**
  //   **共有リンクで開かれたことは `entry_point`（link）が持つ。****ここで固定する。**
  ["深掘り", `/deep?${TOYOSU}`, null, { event_type: "page_load", page: "deep", entry_point: "link" }],
  // **一覧は、0 件と 1 件以上の両方で見る。**通る道が違う。
  //   1 件以上のとき、計測の手前で抜けていて 1 本も飛んでいなかった（`docs/adr/0102` の追記）。
  ["保存 0 件の一覧", "/saved", null, { event_type: "page_load", page: "saved", entry_point: null }, 0],
  ["保存 2 件の一覧", "/saved", null, { event_type: "page_load", page: "saved", entry_point: null }, 2],
]) {
  // **開く前に控え始め、1 回しか開かない**（2026-09-07）。
  //   **前は「走者が開く → 控え始める → もう一度開く」だった。**
  //   **1 回目に飛んだぶんは、誰も見ていない。**
  //   **CI（`main` の定期実行 2026-09-07 03:53 UTC）で、`page_load` が 2 本に見えて落ちた。**
  //     **手元では再現しない**（実測: 同じ流れ 88 回・`--group=core` 全 143 件・
  //     CPU 20 倍遅く・回線 200ms でも 0 回）。**なぜ 2 本になったかは、まだ分かっていない。**
  //   **分かっていないので、「直した」とは言わない。****2 回開くのをやめただけ。**
  //     **こうすると、2 本出たときは「1 回開いて 2 本送った」以外に読めなくなる**
  //     （主張はむしろ強くなる）。
  const sent = [];
  CASES.push({
    name: `${name}を開くと、⚠ 計測が 1 本だけ飛ぶ`,
    path, origin: NEXT_BASE, viewport: SP,
    setup: async (page) => {
      await watchTime(page); sent.length = 0; await captureTelemetry(page, sent);
      if (cache !== null) await seedCache(page, cache);
    },
    async check(page) {
      await passTime(page, waitingOnes ?? 4000);
      // 置いた件数が並んでいること（並んでいないと、0 件の道を 2 回見ただけになる）
      if (cache !== null) {
        const row = await page.locator("#listItems .list__a").count();
        must(row === cache, `一覧に ${row} 件（${cache} 件のはず）`);
      }
      const applicable = sent.filter((b) => b && b.event_type === needed.event_type);
      must(applicable.length === 1,
        `${needed.event_type} が ${applicable.length} 本（⚠ 1 本のはず）: ${JSON.stringify(sent)}`);
      const b = applicable[0];
      must(b.metadata?.page === needed.page, `画面の名前が違う: ${JSON.stringify(b.metadata)}`);
      // 画面の名前のほかに、何も添えていないこと（保存の件数や場所を載せない）
      must(Object.keys(b.metadata).join() === "page", `画面の名前以外も送っている: ${JSON.stringify(b.metadata)}`);
      // **入口は、「共有リンクで開かれたか」を持つ唯一の記録**（`docs/adr/0104`）。
      //   **`deep_accessed` を落とすとき、ここが消えていないことが条件だった。**
      must(b.entry_point === needed.entry_point,
        `入口が違う: ${JSON.stringify(b.entry_point)}（⚠ ${JSON.stringify(needed.entry_point)} のはず）`);
      must(typeof b.session_id === "string" && b.session_id, "訪問の印が入っていない");
      must(typeof b.referrer === "string" && b.referrer, "流入元が入っていない");
      return `${needed.event_type}・画面 ${b.metadata.page}・入口 ${b.entry_point ?? "なし"}・流入元 ${b.referrer}`;
    },
  });
}

CASES.push({
  // **案A の本体**（2026-09-06。Owner 判断）。**座標は 1 つも送らない。**
  //   **画面は座標を持っているので、「送っていない」は検査でしか守れない。**
  //   **一通り操作してから、送った本文を全部見る。**
  name: "計測に、⚠ 座標も町名も user-agent も入らない",
  path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport: SP,
  async check(page) {
    const sent = await captureTelemetry(page);
    await page.goto(`${NEXT_BASE}/?${TOYOSU}`, { waitUntil: "domcontentloaded" });
    await waitAnswer(page);
    // **押せるものを一通り押す**（送る口を全部通す）
    await openPage(page);
    await waitFor(page, () => !document.getElementById("share").hidden, "判定");
    await page.locator("#save").click(); await waitForWrite(page);
    await untilCount(page, () => sent.filter((b) => b?.event_type === "save_place").length, 1);
    await page.waitForTimeout(300);
    must(sent.length > 0, "計測が 1 本も飛んでいない（⚠ この検査が何も見ていない）");
    must(sent.every((b) => b !== null), "読めない本文を送っている");

    // **座標・町名・user-agent が、どこにも入っていないこと**
    const all = JSON.stringify(sent);
    // **豊洲の座標そのもの**（桁を落として送るのも許さない）
    for (const mark of [/35\.65/, /139\.79/, /豊洲/, /Mozilla/, /latitude/, /longitude/, /user_agent/])
      must(!mark.test(all), `計測に ${mark} が入っている: ${all.slice(0, 300)}`);
    // **鍵も、決めた 5 つだけ**（何でも入る器にしない）
    const key = new Set(sent.flatMap((b) => Object.keys(b)));
    const leftovers = [...key].filter((k) =>
      !["event_type", "session_id", "referrer", "entry_point", "metadata"].includes(k));
    must(!leftovers.length, `決めていない鍵を送っている: ${leftovers.join("、")}`);
    // **metadata も `page` だけ**
    const meterKey = new Set(sent.flatMap((b) => Object.keys(b.metadata ?? {})));
    const meterRemainder = [...meterKey].filter((k) => k !== "page");
    must(!meterRemainder.length, `metadata に決めていない鍵がある: ${meterRemainder.join("、")}`);
    // **同じ訪問なら、印は同じ**（1 本ごとに作り直していないこと）
    const marks = new Set(sent.map((b) => b.session_id));
    must(marks.size === 1, `訪問の印が ${marks.size} 種ある（⚠ 同じ訪問なのに）`);
    // 送ったものを、そのまま本物の受け口へ渡す。形がずれると、本番で 1 件も入らないのに、ほかの検査は緑になる
    for (const b of sent) {
      const rowList = [], text = JSON.stringify(b);
      const env = { DB: { prepare: () => ({ bind: (...a) => ({ run: async () => { rowList.push(a); } }) }) } };
      const res = await WORKER_NEXT.fetch(new Request(`${NEXT_BASE}/api/events`, { method: "POST", body: text,
        headers: { Origin: NEXT_BASE, "Content-Type": "application/json", "Content-Length": String(new TextEncoder().encode(text).length) } }), env);
      must(res.status === 204 && rowList.length === 1, `受け口が数えていない（${res.status}・${rowList.length} 行）: ${text}`);
      must([b.event_type, b.session_id, b.referrer].every((v) => v && rowList[0].includes(v)), `受け口が、送ったものを落とした: ${text} → ${JSON.stringify(rowList[0])}`);
    }
    return `${sent.length} 本（${[...new Set(sent.map((b) => b.event_type))].join(" / ")}）`
      + `・座標 0・鍵は決めた 5 つだけ・受け口が 1 行ずつ数えた`;
  },
});

// **計測の要求の Referer に、場所つきの URL が載らないこと**（2026-12-19。Owner 判断）。
//
// **上の検査は「本文」だけを見ていた。****座標は、本文ではなくヘッダーに載っていた。**
//   **実測（2026-12-19・手元）**: `/deep?ll=…` と `/?ll=…` のどちらでも、
//     `POST /api/events` の Referer が、座標ごとの URL だった。
//
// **横取りしない。****実際に送られたヘッダーを読む**（`allHeaders()`）。
//   行き先は検査が立てた静的サーバで、404 が返るだけ。**本番の数には足さない。**
// **対で見るもの**: **同じ画面の、ほかの要求には Referer が載っていること。**
//   **載っていなければ、読めていないか、画面ごと止めたか**（「← ひとつ前へ」が壊れる）。
for (const [name, path] of [["深掘り", `/deep?${TOYOSU}`], ["地図", `/?${TOYOSU}`]]) {
  const requests = [];
  CASES.push({
    name: `場所つきの${name}から送る計測の Referer に、⚠ 座標も URL も載らない`,
    path, origin: NEXT_BASE, viewport: SP,
    setup: (page) => { requests.length = 0; page.on("request", (r) => requests.push(r)); },
    async check(page) {
      // 画面を開いたことと、判定が出たこと（地図）・境目（深掘り）の 2 本
      const jumped = () => requests.filter((r) => new URL(r.url()).pathname === "/api/events");
      await untilCount(page, () => jumped().length, 2);
      await page.waitForTimeout(300);
      const telemetry = jumped();
      must(telemetry.length > 0, "計測が 1 本も飛んでいない（⚠ この検査が何も見ていない）");

      const rowList = [];
      const env = { DB: { prepare: () => ({ bind: (...a) => ({ run: async () => { rowList.push(a); } }) }) } };
      for (const r of telemetry) {
        const h = await r.allHeaders();
        must(!("referer" in h), `計測の Referer に URL が載っている: ${h.referer}`);
        // **Referer 以外のどのヘッダーにも、座標が無いこと**
        must(!/35\.65|139\.79/.test(decodeURIComponent(JSON.stringify(h))),
          `計測のヘッダーに座標が載っている: ${JSON.stringify(h)}`);
        // **Origin は残ること**（消えると、受け側が 1 件も数えない）
        must(h.origin === NEXT_BASE, `計測の Origin が違う: ${h.origin}`);
        // **送ったヘッダーのまま、本物の受け口へ渡す**
        const body = r.postData();
        const res = await WORKER_NEXT.fetch(new Request(r.url(), { method: "POST", body,
          headers: { Origin: h.origin,
            "Content-Length": String(new TextEncoder().encode(body).length) } }), env);
        must(res.status === 204, `受け口が ${res.status} を返した`);
      }
      must(rowList.length === telemetry.length, `受け口が数えたのは ${rowList.length} / ${telemetry.length} 本`);

      const others = requests.find((r) => new URL(r.url()).pathname === "/infra/measure/measure-send.js");
      must(others, "measure-send.js の要求が見つからない（⚠ 対で見るものが無い）");
      const against = (await others.allHeaders()).referer ?? "";
      must(/ll=35\.65/.test(against),
        `ほかの要求の Referer まで消えている: 「${against}」（⚠ 同じサイトの中では残す方針）`);
      return `${telemetry.length} 本とも Referer なし・Origin あり・受け口が ${rowList.length} 本数えた`;
    },
  });
}

CASES.push({
  // **計測が落ちても、画面は止まらない**（コードの決まり）。
  //   **計測のために利用者を待たせない。****数えられなかっただけ。**
  name: "計測が落ちても、⚠ 画面は動く",
  path: `/?${TOYOSU}`, origin: NEXT_BASE, viewport: SP,
  setup: (page) => page.route("**/api/events", (r) => r.abort()),
  async check(page) {
    await waitAnswer(page); await waitEras(page);
    const r = await page.evaluate(() => ({
      answer: document.getElementById("gloss").textContent.trim(),
      era: document.querySelectorAll(".era:not([data-era=meiji])").length,
      saveShown: !document.getElementById("save").hidden,
    }));
    must(r.answer.length > 2, `計測が落ちたら、答えも出なくなった: ${r.answer}`);
    must(r.era > 0, "計測が落ちたら、年代が出なくなった");
    must(r.saveShown, "計測が落ちたら、保存が出なくなった");
    return `答え「${r.answer}」・年代 ${r.era}・保存も出る`;
  },
});
