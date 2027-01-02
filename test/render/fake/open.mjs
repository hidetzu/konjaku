// 画面の検査に、作り物の土地を渡す。外へは 1 本も出ない。出ようとしたら、その検査を落とす。
//   替わるのは、外から読むリポジトリだけ。答え・見出し・地図の塗り・控え・保存は、本物が動く。
// 検査が自分で開いたタブ・器・ブラウザにも、同じ土地と、待つ口と、外へ出ない見張りが、開いたときに付く。検査は何も書かない。
//   土地の書き忘れは、ここでは見ない。走者が、開いた器の全部を見ている。
//   返事の届き方は、ページごとに別。渡されたページのほかは、repliesOf(ページ) で受け取る
import { readFileSync } from "node:fs";
import { map as createBasemap, respondWith } from "../basemap-fake.mjs";
import { BASE, NEXT_BASE, must, photoPng } from "../lib.mjs";
import { FAKE_ENTRIES } from "./entries.mjs";
import { createReplies } from "./replies.mjs";

// 画面へ配る物。本番の入口の代わりの入口と、作り物。作り物の import は、画面での道に替える
const REPOSITORIES = "/entries/fake-repositories.js";
const SCRIPTS = { ...FAKE_ENTRIES, [REPOSITORIES]: readFileSync(new URL("./repositories.mjs", import.meta.url), "utf8").replaceAll('"../../../public/', '"/') };
const basemap = createBasemap(), photo = photoPng(), OPEN = { "access-control-allow-origin": "*" };
const png = (body) => (route) => route.fulfill({ status: 200, contentType: "image/png", headers: OPEN, body });
// リポジトリを通らずに、画面がじかに頼む物。くわしく画面は、答えに添えた住所から、明治期の絵と写真をもう一度読む。ここに無い物は、外へ出ようとした物として落とす
const DIRECT = [
  [/\/xyz\/optimal_bvmap-v1\/.*\.pmtiles$/, (route) => respondWith(route, basemap)],
  [/\/xyz\/(pale|fake-landCover|fake-photo-\w+)\//, png(photo)],
];
// 使わない検査が、書かなくて済む物。どこも「1 つも無い」
const DEFAULTS = { monuments: [], walks: { walks: [], note: "出典" }, addresses: {} };

const allReplies = new WeakMap();
/** そのページの、返事の届き方。検査が自分で開いたページにも在る。 */
export const repliesOf = (page) => {
  must(allReplies.has(page), "作り物の土地を渡していないページ");
  return allReplies.get(page);
};
const equipPage = async (page, land) => { allReplies.set(page, await createReplies(page, land)); return page; };

// 器 1 つに、作り物の入口と見張りを付ける。中で開くタブにも効く。土地と待つ口は、タブを開くたびに付く
/** 町名を聞く住所か。検査が、町名の返事だけを止めるときに使う。 */
export const isTownNameUrl = (url) => String(url).includes("/LonLatToAddress?");
const equipContext = async (context, { townName, land, problems, used }) => {
  const isOwn = (url) => !/^https?:/.test(url.href) || url.href.startsWith(BASE) || url.href.startsWith(NEXT_BASE);
  await context.route((url) => !isOwn(url), (route) => {
    const url = route.request().url(), [, respond] = DIRECT.find(([pattern]) => pattern.test(url)) ?? [];
    if (respond) return respond(route);
    // くわしく画面は、いつも町名を聞く。検査が町名を書いていなければ、名の無い所として返す
    if (isTownNameUrl(url) && townName === null && /^\/(deep|saved)$/.test(new URL(route.request().frame().url()).pathname)) return route.fulfill({ status: 200, contentType: "application/json", headers: OPEN, body: "{}" });
    if (isTownNameUrl(url) && townName !== null) return route.fulfill({ status: 200, contentType: "application/json", headers: OPEN, body: JSON.stringify({ results: { muniCd: "", lv01Nm: townName } }) });
    problems.add(`外へ出ようとした: ${url}`);
    return route.abort();
  });
  for (const [path, body] of Object.entries(SCRIPTS))
    await context.route(`${NEXT_BASE}${path}`, (route) => { used.add(path); return route.fulfill({ status: 200, contentType: "text/javascript", body }); });
  const openPage = context.newPage.bind(context);
  context.newPage = async () => equipPage(await openPage(), land);
};

// いま流している検査の支度。その間に開く器には、どれにも付ける
let current = null;
const watched = new WeakSet();
const watchBrowser = (browser) => {
  if (watched.has(browser)) return browser;
  watched.add(browser);
  const open = browser.newContext.bind(browser);   // browser.newPage も、中でこれを呼ぶ
  browser.newContext = async (options) => { const context = await open(options); if (current) await equipContext(context, current); return context; };
  return browser;
};
const watchLaunch = (browserType) => {
  if (watched.has(browserType)) return;
  watched.add(browserType);
  const launch = browserType.launch.bind(browserType);
  browserType.launch = async (options) => watchBrowser(await launch(options));
};

/** 検査 1 件を、作り物の土地で流す形にする。land は { places, monuments, walks, addresses, savedPlaces, townName }。savedPlaces を書くと、地図・保存一覧・受け取りの控えも作り物になる。setup と check は、終わりに、返事の届き方（replies）を受け取る。 */
export const withFakeLand = ({ townName = null, ...land }, { setup, check, ...rest }) => {
  const opened = new WeakMap(), given = { ...DEFAULTS, ...land };
  return { ...rest, noShelf: true,
    async setup(page) {
      const kit = { townName, land: given, problems: new Set(), used: new Set() }, browser = page.context().browser();
      opened.set(page, kit);
      watchLaunch(browser.browserType()); watchBrowser(browser);
      current = kit;
      page.once("close", () => { if (current === kit) current = null; });
      await equipContext(page.context(), kit); await equipPage(page, given);
      await setup?.(page, repliesOf(page));
    },
    async check(page, requests) {
      const { problems, used } = opened.get(page), tell = (error) => [error?.message, ...problems].filter(Boolean).join(" ／ ");
      let said;
      try { said = await check(page, requests, repliesOf(page)); } catch (error) { throw problems.size ? new Error(tell(error)) : error; }
      must(!problems.size, tell());
      must(used.has(REPOSITORIES), "検査用の入口が読まれていない（作り物でなく、本物の入口で動いた）");
      return said;
    } };
};
