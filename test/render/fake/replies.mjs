// 作り物の返事が、いつ、どう届くか。土地の書き方（何が在るか）とは別に、検査が書く。秒では遅らせない。止めて、放す。
//   name は「photos」のように 1 つの読む口か、「landCover.readWithin」のように、その中の 1 つ（範囲の絵だけ）。
import { must } from "../lib.mjs";

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

/** 画面を開く前に作る。画面を開き直しても、書いた届き方は残る。 */
export const createReplies = async (page) => {
  const gates = new Map(), plans = new Map(), failed = new Set(), flying = new Set(), isAbout = (name) => ([key]) => name === key || name.startsWith(`${key}.`);
  const gateOf = (name) => [...gates].find(isAbout(name))?.[1];
  await page.exposeFunction("askDelivery", (name, given) => {
    const gate = gateOf(name), plan = Object.assign({}, ...[...plans].filter(isAbout(name)).map(([, one]) => one)), { onceError, ...rest } = plan, request = `${name} ${given}`;
    const isFirst = !!onceError && !failed.has(request);
    if (isFirst) failed.add(request);
    return { ...rest, ...(isFirst && { error: onceError }), ...(gate && (gate.after ? { holdAfter: gate.after } : { isHeld: true })) };
  });
  await page.exposeFunction("waitRelease", (name) => gateOf(name)?.opened);
  // 計測の送信は待たない。返りを画面が使わず、終わりも知らされない
  page.on("request", (request) => {
    if (request.isNavigationRequest() && request.frame() === page.mainFrame()) flying.clear();   // 前のページの頼みは、終わりを知らされないまま消える
    if (new URL(request.url()).pathname !== "/api/events") flying.add(request);
  });
  for (const end of ["requestfinished", "requestfailed"]) page.on(end, (request) => flying.delete(request));
  // 画面が仕掛けた短い時計を数える。長い物は、時間切れや、知らせを消すための物なので、待たない
  await page.addInitScript(() => {
    const { setTimeout: set, clearTimeout: clear } = window, timers = window.shortTimers = new Set(), LONG = 1000;
    window.setTimeout = (run, ms = 0, ...given) => { const id = set(() => { timers.delete(id); run(...given); }, ms); if (ms <= LONG) timers.add(id); return id; };
    window.clearTimeout = (id) => { timers.delete(id); clear(id); };
  });
  const plan = (name, more) => { plans.set(name, { ...plans.get(name), ...more }); };

  return {
    /** 止めておく。after なら、範囲の絵を何枚か届けてから止める。返りの release() で放す。 */
    hold: (name, { after = 0 } = {}) => {
      let open;
      const opened = new Promise((done) => { open = done; });
      gates.set(name, { opened, after });
      return { release: () => { gates.delete(name); open(); } };
    },
    /** 範囲の絵が count 枚届いて、残りは読めない。返りの restore() で、また全部読める。 */
    breakAfter: (name, count, error) => {
      plan(name, { breakAfter: count, breakError: error });
      return { restore: () => plan(name, { breakAfter: undefined }) };
    },
    /**
     * 同じ頼みの、1 回目だけ読めない。2 回目は読める。画面の「もう一度調べる」で頼み直す場面に使う。
     *   自動の頼み直しには使わない。それは外から読む共通の口の中の仕事で、作り物のリポジトリは通らない。
     */
    failOnce: (name, error) => plan(name, { onceError: error }),
    /** 範囲の絵が、逆の順で届く。 */
    reverse: (name) => plan(name, { isReversed: true }),
    /**
     * 1 秒より長い時計で動く物は待たない。それで起きる不具合は、ここでは見つからない。
     * 全部終わるまで待つ。返事（作り物と通信）が全部返り、短い時計が鳴り終わり、動きが 1 つも残らず、そのあと描き直しが 1 回済むまで。
     *   止めたままの返事が在れば、終わらないので、すぐ落とす。止めたまま見るときは isHeldFine を渡す（止めた物のほかが、終わるまで待つ）。
     */
    waitForEnd: async ({ isHeldFine = false, limit = 5000 } = {}) => {
      must(isHeldFine || !gates.size, `止めたままの返事が在るので、終わらない: ${[...gates.keys()].join("・")}`);
      const start = Date.now(), look = () => page.evaluate(async () => {
        const leftNow = () => {
          const left = { replies: (window.fakeReplies?.flying ?? 0) - (window.fakeReplies?.held ?? 0), timers: window.shortTimers.size,
            moving: document.getAnimations().filter((one) => one.playState === "running").map((one) => `${one.effect.target?.id || one.effect.target?.className || "?"} の ${one.animationName ?? one.transitionProperty ?? "動き"}`) };
          return left.replies > 0 || left.timers > 0 || left.moving.length ? left : null;
        };
        const left = leftNow();
        if (left) return left;
        await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
        return leftNow();
      });
      for (;;) {
        const left = flying.size ? { requests: [...flying].map((request) => request.url()) } : await look();
        if (!left && !flying.size) return;
        must(Date.now() - start < limit, `${limit / 1000} 秒たっても終わらない: ${JSON.stringify(left)}`);
        await sleep(10);
      }
    },
  };
};
