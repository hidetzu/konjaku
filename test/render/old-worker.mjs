// 昔の版の Service Worker が入ったままの端末で、いまの版が、それを消すこと。
//
// 昔の版は、配信より先に応答して、控えた昔の画面を出していた。消えないと、その端末には昔の画面が出続ける。
//   昔の版に見立てた Service Worker を登録し、控えを 1 つ作らせる。そのあと、配信の中身（いまの版）に替える。
//   登録も控えも無くなり、開いていた画面が読み直されて、配信の中身が出ることを見る。
// ふだんの検査は Service Worker を止めて流す。ここだけ、許す器を自分で開く。
import { NEXT_BASE, must } from "./lib.mjs";

export const CASES = [];

const OLD_WORDS = "昔の版が控えた画面";
// 昔の版の見立て。開いた画面を、控えから返す
const OLD_WORKER = `
self.addEventListener("install", (e) => { self.skipWaiting(); e.waitUntil(caches.open("old-shell").then((c) => c.put("/about", new Response("<!doctype html><title>old</title><p id=old>${OLD_WORDS}</p>", { headers: { "content-type": "text/html; charset=utf-8" } })))); });
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("fetch", (e) => { if (e.request.mode === "navigate") e.respondWith(caches.match("/about").then((r) => r ?? fetch(e.request))); });
`;

CASES.push({
  name: "昔の版の Service Worker が入った端末: いまの版に替わると、登録も控えも消え、開いていた画面が配信の中身に読み直される",
  path: "/about", origin: NEXT_BASE, viewport: { width: 390, height: 664 },
  async check(page) {
    const context = await page.context().browser().newContext({ viewport: { width: 390, height: 664 }, serviceWorkers: "allow" });
    try {
      let isOld = true;
      await context.route((u) => u.pathname === "/sw.js", (route) => (isOld
        ? route.fulfill({ contentType: "text/javascript; charset=utf-8", headers: { "cache-control": "no-store" }, body: OLD_WORKER }) : route.fallback()));
      const old = await context.newPage();
      await old.goto(`${NEXT_BASE}/about`);
      // 昔の版を入れ、それが画面を受け持ってから、開き直す。控えた昔の画面が出る
      await old.evaluate(async () => {
        await navigator.serviceWorker.register("/sw.js");
        await navigator.serviceWorker.ready;
        if (!navigator.serviceWorker.controller) await new Promise((done) => navigator.serviceWorker.addEventListener("controllerchange", done, { once: true }));
      });
      await old.reload();
      const before = await old.evaluate(async () => ({ words: document.querySelector("#old")?.textContent ?? "", held: await caches.keys(), count: (await navigator.serviceWorker.getRegistrations()).length }));
      must(before.words.length > 0 && before.held.length === 1 && before.count === 1, `昔の版を入れられていない（この検査が見ていない）: ${JSON.stringify(before)}`);

      // いまの版に替える。画面が読み直されて、配信の中身が出るのを待つ
      isOld = false;
      await old.evaluate(async () => { (await navigator.serviceWorker.getRegistration()).update().catch(() => {}); });
      const isServed = await old.waitForFunction(() => !document.querySelector("#old") && !!document.querySelector("main"), null, { timeout: 20000 }).then(() => true, () => false);
      // 読み直された画面が落ち着くまでに、登録が片づく。読み直されなかったときも、残った物を全部言う
      const isGone = await old.waitForFunction(async () => (await navigator.serviceWorker.getRegistrations()).length === 0, null, { timeout: isServed ? 10000 : 1000 }).then(() => true, () => false);
      const after = await old.evaluate(async () => ({ held: await caches.keys(), isRuled: !!navigator.serviceWorker.controller }));
      const left = [
        !isServed && "開いていた画面が昔の版のまま（読み直されていない）",
        !isGone && "Service Worker の登録が残っている",
        after.held.length > 0 && `昔の版の控えが残っている（${after.held}）`,
        isServed && after.isRuled && "読み直した画面を、まだ Service Worker が受け持っている",
      ].filter(Boolean);
      must(left.length === 0, `いまの版に替わっても、${left.join(" ／ ")}`);
      return "登録 0・控え 0・配信の中身";
    } finally { await context.close(); }
  },
});
