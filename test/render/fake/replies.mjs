// 作り物の土地を画面に渡し、返事が、いつ、どう届くかを決める。土地の書き方（何が在るか）とは別に、検査が書く。秒では遅らせない。止めて、放す。
//   name は「photos」のように 1 つの読む口か、「landCover.readWithin」のように、その中の 1 つ（範囲の絵だけ）。
import { must } from "../lib.mjs";
import { checkError, createLand } from "./land.mjs";

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
// 読む口の名。中に 2 つ以上在る口だけ、その中も選べる。書き間違えると、何も止まらないまま緑になるので、知らない名は落とす
const PARTS = { landform: ["findAt", "findAlong", "readOrigin", "readAround", "readWithin"], landCover: ["findAt", "readWithin"], photos: [], elevation: ["findAt", "findAlong", "readWithin"], ground: ["findSoilAt", "findForecastAt"], town: ["findAt", "readWithin"], monuments: [], walks: [], addresses: [], savedPlaces: [] };
// 絵。画面が、リポジトリを通らずに、住所からじかに読む。作り物の絵の置き場を知っているのは、ここと、作り物のリポジトリだけ。
//   写真は、年代か "latest"（いまの写真）ごと。明治期の地図は 1 つ
const PICTURES = { photos: ["1936", "1945", "1961", "1974", "1979", "1984", "1987", "latest"], landCover: [] };
const PICTURE_URL = /\/xyz\/fake-(photo|landCover)(?:-(\w+))?\/\d+\/(\d+)\/(\d+)\./;
const NAMES = Object.entries(PARTS).flatMap(([name, parts]) => [name, ...parts.map((part) => `${name}.${part}`)]);
const checkName = (name, names = NAMES) => must(names.includes(name), `作り物の返事: 知らない口 ${name}（在るのは ${names.join("・")}）`);
// 控えだけは、外から読む物でない。書けないわけは、順番が来なかった（noTurn）の 1 つだけ
const checkWhy = (name, error) => { if (name === "savedPlaces") must(error === "noTurn", `作り物の返事: 控えの書けないわけは noTurn だけ: ${error}`); else checkError(name, error); };
const RANGES = ["landCover", "landCover.readWithin", "landform", "landform.readWithin", "elevation.readWithin", "town.readWithin"], TILED = [...RANGES, "landform.readAround"];

// 画面の中で動く。終わったかを見るために、待っている物を数える。待つ長さも順も、替えない
const watchPending = () => {
  const LONG = 1000, { setTimeout: set, clearTimeout: clear } = window, next = window.requestAnimationFrame.bind(window), cancel = window.cancelAnimationFrame.bind(window);
  const pending = window.fakePending = { timers: new Map(), frames: new Map(), jobs: new Map(), nextFrame: next, hasRealFrame: !window.Date.isFake }, { timers, frames, jobs } = pending, nameOf = (run) => String(run).replace(/\s+/g, " ").slice(0, 80);
  // 1 秒より長い時計は、時間切れや、知らせを消すための物なので、数えない。繰り返す時計（setInterval）も、終わりが無いので数えない。合言葉の残り秒だけが使う
  window.setTimeout = (run, ms = 0, ...given) => { const id = set(() => { timers.delete(id); run(...given); }, ms); if (ms <= LONG) timers.set(id, nameOf(run)); return id; };
  window.clearTimeout = (id) => { timers.delete(id); clear(id); };
  // 地図のすべりと、下地の字。すべっている印（data-sliding）は使わない。指で止めているあいだも付いたままなので、終わらない
  window.requestAnimationFrame = (run) => { const id = next((at) => { frames.delete(id); run(at); }); frames.set(id, nameOf(run)); return id; };
  window.cancelAnimationFrame = (id) => { frames.delete(id); cancel(id); };
  // 返りを待つ物。通信が終わってから、中身を読んで絵にするまでのあいだも、終わったと見ない
  let last = 0;
  const watch = (owner, name, isCounted = () => true) => {
    const original = owner?.[name];
    if (typeof original !== "function") return;
    owner[name] = function (...given) {
      const result = original.apply(this, given);
      if (!isCounted(given)) return result;
      const id = ++last; jobs.set(id, name);
      return result.finally(() => jobs.delete(id));
    };
  };
  // 計測の送信は待たない。返りを画面が使わない
  watch(window, "fetch", ([to]) => new URL(to.url ?? to, location.href).pathname !== "/api/events");
  for (const name of ["arrayBuffer", "blob", "json", "text"]) watch(Response.prototype, name);
  watch(window, "createImageBitmap"); watch(window.scheduler, "postTask"); watch(navigator.clipboard, "writeText");
  // なめらかな送り。頼んでから動き出すまでが、描く番 2 回より長いことが在るので、頼んだときから、止まった知らせ（scrollend）まで数える。
  //   数えるのは scrollTo・scrollBy・scroll だけ。scrollIntoView と、印へのリンクでの送りは、見ない
  const watchScroll = (owner, boxOf) => { for (const name of ["scrollTo", "scrollBy", "scroll"]) { const original = owner[name]; owner[name] = function (...given) {
    const box = boxOf(this), [first, second] = given, from = [box.scrollLeft, box.scrollTop], room = [box.scrollWidth - box.clientWidth, box.scrollHeight - box.clientHeight];
    const goal = (typeof first === "object" ? [first.left, first.top] : [first, second]).map((value, i) => (value === undefined ? from[i] : Math.max(0, Math.min((name === "scrollBy" ? from[i] : 0) + value, room[i]))));
    original.apply(this, given);
    const isSmooth = (first?.behavior ?? "auto") === "auto" ? getComputedStyle(box).scrollBehavior === "smooth" : first.behavior === "smooth";
    if (!isSmooth || goal.every((value, i) => Math.abs(value - [box.scrollLeft, box.scrollTop][i]) < 1)) return;   // すぐ着く送りか、動かない送り
    const id = ++last; jobs.set(id, name);
    (box === document.scrollingElement ? document : box).addEventListener("scrollend", () => jobs.delete(id), { once: true });
  }; } };
  watchScroll(window, () => document.scrollingElement); watchScroll(window.Element.prototype, (element) => element);
  const locate = navigator.geolocation?.getCurrentPosition.bind(navigator.geolocation);
  if (locate) navigator.geolocation.getCurrentPosition = (done, fail, options) => {
    const id = ++last, finish = (run) => (value) => { jobs.delete(id); run?.(value); };
    jobs.set(id, "getCurrentPosition"); locate(finish(done), finish(fail), options);
  };
};
// 画面の中で動く。残っている物を返す。何も残っていなければ null。held は、検査が止めている返事の数
const lookPending = async ({ held, heldFetches }) => {
  const leftNow = () => {
    const { timers, frames, jobs } = window.fakePending;
    let heldLeft = heldFetches;   // 検査が止めている絵を、画面が fetch で読んでいる分
    const left = { replies: (window.fakeReplies?.flying ?? 0) - held, timers: [...timers.values()], frames: [...frames.values()], jobs: [...jobs.values()].filter((job) => job !== "fetch" || heldLeft-- <= 0),
      moving: document.getAnimations().filter((one) => one.playState === "running").map((one) => `${one.effect.target?.id || one.effect.target?.className || "?"} の ${one.animationName ?? one.transitionProperty ?? "動き"}`),
      images: [...document.images].filter((one) => one.loading !== "lazy" && !one.complete).map((one) => one.src), fonts: document.fonts.status === "loading" ? 1 : 0 };
    const kept = Object.entries(left).filter(([, value]) => (Array.isArray(value) ? value.length : value > 0));
    return kept.length ? Object.fromEntries(kept) : null;
  };
  const left = leftNow(), before = [window.scrollX, window.scrollY].join();
  if (left) return left;
  await new Promise((done) => window.fakePending.nextFrame(() => window.fakePending.nextFrame(done)));   // 大きさの見張り（ResizeObserver）は、この間に来る
  return leftNow() ?? (before === [window.scrollX, window.scrollY].join() ? null : { scrolling: true });
};

/** 画面を開く前に作る。画面を開き直しても、書いた届き方は残る。land は createLand に渡す形。土地は、検査があとから開くタブにも渡る。届き方と待つ口は、page だけ。 */
export const createReplies = async (page, land) => {
  await page.context().addInitScript((given) => { globalThis.fakeLand = given; }, createLand(land));
  const gates = new Map(), plans = new Map(), failed = new Set(), failCounts = new Map(), flying = new Set(), asked = [], isAbout = (name) => ([key]) => name === key || name.startsWith(`${key}.`);
  // given は、頼んだ物の並びの JSON。検索の字を決めた止めは、その字の頼みだけに掛かる
  const gateOf = (name, given) => [...gates.values()].find((gate) => isAbout(name)([gate.name]) && (gate.query === null || JSON.parse(given)[0] === gate.query));
  const countHeld = () => [...gates.values()].reduce((sum, { waiting }) => sum + waiting, 0);
  // 時計を自分で進める検査（passTime）が見る。まだ返していない数。検査が止めている分は除く。画面が移っている間は、まだと見る
  page.countFlyingReplies = () => page.evaluate(() => window.fakeReplies?.flying ?? 0).then((count) => count - countHeld(), () => 1);
  await page.exposeFunction("askDelivery", (name, given) => {
    asked.push(name);
    const gate = gateOf(name, given), plan = Object.assign({}, ...[...plans].filter(isAbout(name)).map(([, one]) => one)), { onceError, onceLimit, ...rest } = plan, request = `${name} ${given}`;
    const isFirst = !!onceError && !failed.has(request) && !(failCounts.get(name) >= onceLimit);
    if (isFirst) { failed.add(request); failCounts.set(name, (failCounts.get(name) ?? 0) + 1); }
    const isStopped = gate && (gate.left === undefined || gate.left-- > 0);
    return { ...rest, ...(isFirst && { error: onceError }), ...(isStopped && (gate.after ? { holdAfter: gate.after } : { isHeld: true })) };
  });
  await page.exposeFunction("waitRelease", (name, given) => { const gate = gateOf(name, given); if (gate) gate.waiting++; return gate?.opened; });
  // 前のページの頼みは、終わりを知らされないまま消える。移ると頼んだときと、移り終わったときに忘れる。前のページは、その間も動いていて、まだ頼む
  const isMove = (request) => request.isNavigationRequest() && request.frame() === page.mainFrame();
  const forgetPrevious = () => { flying.clear(); for (const gate of gates.values()) gate.waiting = 0; };
  let arrived = null;   // 中身が届き始めた、移る先。住所だけを書き替えたとき（replaceState）も framenavigated は来るので、見分ける
  page.on("response", (response) => { if (isMove(response.request())) arrived = response.request(); });
  page.on("framenavigated", (frame) => {
    if (!arrived || frame !== page.mainFrame()) return;
    const isLoading = flying.has(arrived);
    forgetPrevious();
    if (isLoading) flying.add(arrived);
    arrived = null;
  });
  page.on("request", (request) => {
    if (isMove(request)) forgetPrevious();
    if (new URL(request.url()).pathname !== "/api/events") flying.add(request);   // 計測の送信は待たない。終わりも知らされない
  });
  for (const end of ["requestfinished", "requestfailed"]) page.on(end, (request) => flying.delete(request));
  // 絵の届き方。決まりは「photos 1974」か、年代を省いた「photos」の名で持つ
  const pictureRules = new Map(), pictureAsked = [], heldPictures = new Set();
  const ruleName = (name, key) => {
    must(name in PICTURES, `作り物の返事: 知らない絵 ${name}（在るのは ${Object.keys(PICTURES).join("・")}）`);
    must(key === undefined || PICTURES[name].includes(key), `作り物の返事: ${name} に、知らない絵 ${key}（在るのは ${PICTURES[name].join("・") || "無し。省く"}）`);
    return key === undefined ? name : `${name} ${key}`;
  };
  const isPicture = (asked, rule) => asked === rule || asked.startsWith(`${rule} `);
  await page.route(PICTURE_URL, async (route) => {
    const request = route.request(), [, kind, key, x, y] = PICTURE_URL.exec(request.url()), asked = kind === "photo" ? `photos ${key}` : "landCover";
    pictureAsked.push(asked);
    const ruleOf = () => [...pictureRules].find(([rule]) => isPicture(asked, rule))?.[1];
    const held = ruleOf()?.opened;
    if (held) { heldPictures.add(request); await held; heldPictures.delete(request); }
    return (ruleOf()?.isBroken?.({ x: Number(x), y: Number(y) }) ? route.abort() : route.fallback()).catch(() => {});   // 待つ間に画面が移っていることが在る
  });
  await page.addInitScript(watchPending);
  const plan = (name, more) => { plans.set(name, { ...plans.get(name), ...more }); };

  return {
    /** 止めておく。after なら、範囲の絵を何枚か届けてから止める。query なら、その字の住所検索だけを止める。count なら、これから頼む count 回だけを止め、そのあとの頼みはすぐ届く。返りの release() で放す。 */
    hold: (name, { after = 0, query = null, count } = {}) => {
      checkName(name, after ? RANGES : NAMES);
      must(query === null || name === "addresses", `作り物の返事: ${name} に、検索の字は付けられない`);
      const key = query === null ? name : `${name}「${query}」`;
      let open;
      const opened = new Promise((done) => { open = done; });
      gates.set(key, { name, query, opened, after, left: count, waiting: 0 });
      return { release: () => { gates.delete(key); open(); } };
    },
    /**
     * その絵が届かない。読めたという答えは、そのまま届く。key は写真だけで、年代か "latest"。省くと、その name の絵の全部。返りの restore() で、また届く。
     *   isBroken({ x, y }) を渡すと、届かないのは、それが true を返す枚だけ。一部だけ届く場面に使う。
     */
    failPicture: (name, key, isBroken = () => true) => {
      const rule = ruleName(name, key);
      pictureRules.set(rule, { isBroken });
      return { restore: () => pictureRules.delete(rule) };
    },
    /** その絵を止めておく。返りの release() で放す。放す前に failPicture を書けば、放したときに届かない。止めている絵は、waitForEnd が待たない。 */
    holdPicture: (name, key) => {
      const rule = ruleName(name, key), before = pictureRules.get(rule);
      let open;
      pictureRules.set(rule, { ...before, opened: new Promise((done) => { open = done; }) });
      // 止めている間に failPicture を書いていたら、それは残す
      return { release: () => { const { isBroken } = pictureRules.get(rule) ?? {}; if (isBroken) pictureRules.set(rule, { isBroken }); else pictureRules.delete(rule); open(); } };
    },
    /** 画面に置かれた絵の住所から、どの絵かを返す。写真は年代か "latest"、明治期の地図は "landCover"。作り物の絵でなければ落とす。 */
    keyOfPicture: (url) => { const [, kind, key] = PICTURE_URL.exec(url) ?? must(false, `作り物の返事: 作り物の絵でない ${url}`); return kind === "photo" ? key : "landCover"; },
    /** その絵を頼んだ枚数。画面を開き直しても続けて数える。 */
    countPictures: (name, key) => { const rule = ruleName(name, key); return pictureAsked.filter((asked) => isPicture(asked, rule)).length; },
    /** 範囲の絵が count 枚届いて、残りは読めない。返りの restore() で、また全部読める。 */
    breakAfter: (name, count, error) => {
      checkName(name, TILED); checkError(name, error);
      plan(name, { breakAfter: count, breakError: error });
      return { restore: () => plan(name, { breakAfter: undefined }) };
    },
    /** 地形の区分の表を読めない。範囲の絵は 1 枚も届かず、読めないと返る。画面を開く前に書く。返りの restore() で読める。 */
    breakTable: (error) => {
      checkError("地形の区分の表", error);
      plan("landform", { tableError: error });
      return { restore: () => plan("landform", { tableError: undefined }) };
    },
    /**
     * 同じ頼みの、1 回目だけ読めない。2 回目は読める。画面の「もう一度調べる」で頼み直す場面に使う。1 回目が返る前に重なった同じ頼みは、一緒に読めない。
     *   limit なら、その口で読めないのは、初めの何回かだけ。並べて頼む地図の、1 枚だけを落とすときに使う。
     *   自動の頼み直しには使わない。それは外から読む共通の口の中の仕事で、作り物のリポジトリは通らない。
     *   savedPlaces は、次に書く 1 回だけ、順番が来なかった形（noTurn）で返る。
     */
    failOnce: (name, error, { limit } = {}) => { checkName(name); checkWhy(name, error); plan(name, { onceError: error, onceLimit: limit }); },
    /** 作り物の控えの、いまの中身。 */
    readSavedPlaces: () => page.evaluate(() => window.fakeSavedPlaces.load().list),
    /** ほかのタブが、控えを変えた。change は、いまの並びから、次の並びを作る関数。isTold が false なら、知らせが届く前の形。 */
    changeFromOtherTab: async (change, { isTold = true } = {}) => {
      const list = change(await page.evaluate(() => window.fakeSavedPlaces.load().list));
      await page.evaluate(([next, isTold]) => window.fakeSavedPlaces.changeFromOtherTab(() => next, { isTold }), [list, isTold]);
    },
    /** ここまでに頼まれた回数。画面を開き直しても続けて数える。返る前に重なった同じ頼みは、本物と同じく 1 回。頼まないこと、頼み直したことを見る。 */
    countAsked: (name) => { checkName(name); return asked.filter((one) => isAbout(one)([name])).length; },
    /** 範囲の絵が、逆の順で届く。 */
    reverse: (name) => { checkName(name, RANGES); plan(name, { isReversed: true }); },
    /**
     * 全部終わるまで待つ。返事（作り物と通信）が返って読み終わり、短い時計と描く番が済み、動きと送りが止まり、そのあと描き直しが 1 回済むまで。
     *   止めたままの返事が在れば、終わらないので、すぐ落とす。止めたまま見るときは isHeldFine を渡す（止めた物のほかが、終わるまで待つ）。
     *   送りは、scrollTo・scrollBy・scroll で頼んだなめらかな送りを、止まるまで待つ。scrollIntoView と、印へのリンクでの送りは、動き出す前に終わったと見ることが在る。
     *   待たない物: 1 秒より長い時計と、繰り返す時計。ほかのタブからの知らせ（storage）と、「戻る」で移る先（popstate）。そこは、出るはずの値を waitUntil で見る。
     *   時計を自分で進める検査では使えない。短い時計が、自分では鳴らない。そこでは passTime が、作り物の返事も待つ。
     */
    waitForEnd: async ({ isHeldFine = false, limit = 5000 } = {}) => {
      must(isHeldFine || !gates.size, `止めたままの返事が在るので、終わらない: ${[...gates.keys()].join("・")}`);
      // 見ている間に画面が移ったら、移った先で見直す
      const look = () => page.evaluate(lookPending, { held: isHeldFine ? countHeld() : 0, heldFetches: [...heldPictures].filter((request) => request.resourceType() === "fetch").length }).catch((error) => { if (/context was destroyed|navigation/i.test(error.message)) return { moving: ["ほかの画面へ移る途中"] }; throw error; });
      const listWaited = () => [...flying].filter((request) => !heldPictures.has(request));   // 検査が止めている絵は、待たない
      let timer, isLate = false, seen = { frames: ["画面が描き直されない"] };
      const late = new Promise((done) => { timer = setTimeout(() => { isLate = true; done(seen); }, limit); });
      try {
        for (;;) {
          const waited = listWaited();
          const left = waited.length ? { requests: waited.map((request) => request.url()) } : await Promise.race([look(), late]);
          if (!left && !listWaited().length) return;   // 見ている間に出た頼みも在るので、数え直す
          seen = left ?? seen;
          must(!isLate, `${limit / 1000} 秒たっても終わらない: ${JSON.stringify(left)}`);
          await sleep(10);
        }
      } finally { clearTimeout(timer); }
    },
  };
};
