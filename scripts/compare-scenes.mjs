// 比べる場面。どの所を、どの画面で、どう押し、何を読めなくするか。
//   場所は、整理の設計（付録 5）の 11 か所。押す物は、画面に見えている名前で探す。

const PLACES = {
  "深川": [35.67206, 139.79965], "お台場": [35.6337, 139.7898], "金沢": [36.5613, 136.6563], "軽井沢": [36.3418, 138.6353],
  "西の水辺": [35.63479, 139.7683], "お台場の沖": [35.62828, 139.77411], "広い区分の境": [35.63442, 139.77196], "豊洲": [35.6553, 139.7967],
  "春日部": [35.9756, 139.7523], "松江": [35.47, 133.05], "北海道の山": [43.45, 142.95],
};
const SIZES = { "スマホ": { width: 390, height: 844 }, PC: { width: 1280, height: 800 } };

const tile = ([lat, lon], z = 16) => {
  const n = 2 ** z, r = lat * Math.PI / 180;
  return [Math.floor((lon + 180) / 360 * n), Math.floor((1 - Math.asinh(Math.tan(r)) / Math.PI) / 2 * n)];
};
const LANDFORM = /landformclassification/, MEIJI = /\/xyz\/swale\//, PHOTO = /\/xyz\/(gazo|ort|seamlessphoto|nendophoto)/, HEIGHT = /\/xyz\/dem/;
const outside = (url) => !url.startsWith("http://127.0.0.1");
// 読めなくする物。URL だけで見分ける
export const FAILURES = {
  "全部読める": () => false,
  "地形": (url) => LANDFORM.test(url),
  "明治期": (url) => MEIJI.test(url),
  "写真": (url) => PHOTO.test(url),
  "標高": (url) => HEIGHT.test(url),
  "碑": (url) => /\/data\/monument/.test(url),
  "J-SHIS": (url) => /j-shis/.test(url),
  "全部": (url) => outside(url),
  // 足元の区分は、詳しい地図に載っていなければ、広い地図で見る。その広い地図が読めない
  "広い地形": (url) => LANDFORM.test(url) && !url.includes("/16/"),
  // となりの面が 1 枚だけ読めない。「在る」と言えるが「無い」とは言えない所
  "地形の1枚": (url, scene) => { const [x, y] = tile(scene.at); return LANDFORM.test(url) && url.includes(`/16/${x + 1}/${y}.`); },
};

// J-SHIS の代わりに返す、作った返事。値の切れ目（0.5% と 99.5%）の両側と、無い・読めない・欠けを、場所ごとに分けて置く
const CHANCES = { "深川": [0.9999, 0.995, 0.35, 0.005], "お台場": [0.9949, 0.6, 0.12, 0.0049], "金沢": [0.72, 0.31, 0.04, 0.003], "軽井沢": [0.52, 0.11, 0.006, 0.000261],
  "西の水辺": "無い", "お台場の沖": "無い", "広い区分の境": "印の無い 404", "豊洲": [0.998, 0.86, 0.47, 0.061], "春日部": [0.9951, 0.79, 0.45, 0.05], "松江": "3 段だけ", "北海道の山": "壊れた返事" };
// 住所検索の、作った返事。位置は [経度, 緯度]。6 桁目が 5 の点と、桁の長い点を入れて、丸めの違いが出るようにする
const FOUND = [["石川県金沢市", 136.656285, 36.561315], ["東京都江東区豊洲", 139.796705, 35.655285], ["埼玉県春日部市", 139.752312345678, 35.975623456789]];
// 打った字で、返事を替える。「遅い」で始まれば合図まで届かない。「0 件」「503」が付けば、そう返す
const asked = (url) => (url.startsWith("https://msearch.gsi.go.jp/") ? new URL(url).searchParams.get("q") : "");
export const late = (url) => asked(url).startsWith("遅い");
export const made = (url, scene) => {
  if (asked(url).endsWith("503")) return { status: 503, body: {} };
  if (asked(url).endsWith("0 件")) return { status: 200, body: [] };
  if (late(url)) return { status: 200, body: [{ type: "Feature", geometry: { type: "Point", coordinates: [139.6503, 35.6762] }, properties: { addressCode: "", title: "遅れて届いた町" } }] };
  if (url.startsWith("https://msearch.gsi.go.jp/")) return { status: 200, body: FOUND.map(([title, lon, lat]) => ({ type: "Feature", geometry: { type: "Point", coordinates: [lon, lat] }, properties: { addressCode: "", title } })) };
  if (url.startsWith("https://mreversegeocoder.gsi.go.jp/")) return { status: 200, body: { results: { muniCd: "13108", lv01Nm: "作った町名" } } };
  if (!/^https:\/\/www\.j-shis\.bosai\.go\.jp\//.test(url)) return null;
  const place = Object.keys(PLACES).find((k) => PLACES[k].join() === scene.at.join()), value = CHANCES[place] ?? CHANCES["豊洲"], i = Object.keys(PLACES).indexOf(place);
  if (value === "無い") return { status: 404, body: { error: { code: "NOT_FOUND" } } };
  if (value === "印の無い 404") return { status: 404, body: {} };
  if (value === "壊れた返事") return { status: 200, body: { features: [] } };
  const [a, b, c, d] = value === "3 段だけ" ? [0.8, 0.4, 0.1, undefined] : value;
  const properties = url.includes("/sstrct/") ? { JNAME: ["埋立地", "三角州・海岸低地", "砂丘", "火山灰台地"][i % 4], ARV: String(1.2 + i * 0.1), AVS: String(320 - i * 15) }
    : { T30_I45_PS: a, T30_I50_PS: b, T30_I55_PS: c, T30_I60_PS: d };
  return { status: 200, body: { type: "FeatureCollection", features: [{ type: "Feature", properties }] } };
};
// 年代を替える場面だけ、控えに無い空中写真を、いつも同じ 1 枚の作り物の絵で返す。住所は、1 つずつ名指しする。
//   比べるのは、写真が届いたときの字だけ。ここに無い住所は、「控えに無い物」として止まる
const PAINTED = new Set([
  ["gazo1", "jpg", [56987, 56988, 56989, 56990], [25852, 25853, 25854, 25855]], ["gazo1", "jpg", [57643, 57644, 57645, 57646, 57647], [25606, 25607, 25608, 25609]],
  ["gazo4", "jpg", [58215], [25810]], ["ort_USA10", "png", [58215], [25810, 25811, 25812, 25813]], ["ort_USA10", "png", [58216, 58217], [25810, 25814]], ["ort_USA10", "png", [58218], [25810, 25811]],
].flatMap(([layer, type, xs, ys]) => xs.flatMap((x) => ys.map((y) => `https://cyberjapandata.gsi.go.jp/xyz/${layer}/16/${x}/${y}.${type}`)))
  .filter((url) => !/gazo1\/16\/(56989\/25853|57645\/25608)/.test(url)));   // この 2 つは、控えに在る
export const painted = (url, scene) => scene.painted && PAINTED.has(url);

// 開いた画面の種類。場面は「ふつうの画面」が開くと思って比べる。ほかが開くはずの場面と段は、shows で書く（そこから先の段にも続く。heals の段で、ふつうに戻る）
export const ORDINARY = "ふつうの画面", NOT_FOUND = "無い URL の画面", NOT_STARTED = "始まらない画面";
/** status は画面の返事の番号、title は題、alerts は見えている知らせの字 */
export const kindOf = ({ status, title, alerts }) => {
  if (status === 404 || title.startsWith("ページが見つかりません")) return NOT_FOUND;
  if (alerts.some((x) => x.startsWith("画面を読み込めませんでした"))) return NOT_STARTED;
  return status === 200 ? ORDINARY : `返事の番号が ${status} の画面`;
};

const press = (name) => ({ name, do: (page) => page.getByRole("button", { name, exact: true }).and(page.locator(":visible")).first().click({ timeout: 4000 }) });
// 閉じている答えの板を開く。名前は答えの字なので、開け閉めの状態で探す
const openSheet = (mode) => ({ name: `${mode}・板を上げる`, do: async (page) => {
  const closed = page.locator("button[aria-expanded=false]:visible");
  if (!await closed.count()) throw new Error("上げる板が無い");
  await closed.first().click({ timeout: 4000 });
} });
const openAll = { name: "全部開く", do: (page) => page.evaluate(() => { for (const d of document.querySelectorAll("details")) if (!d.closest("header")) d.open = true; }) };
const down = (step) => ({ ...step, do: async (page) => { await page.keyboard.press("Escape"); await step.do(page); } });

const MODES = ["成り立ち", "明治期", "写真", "近く", "地図"];
// 押せないはずの所。資料の範囲の外の見かたは、ボタンごと出ない。ここに無いのに押せないとき、ここに在るのに押せたときは「比べ切れていない」
const NOT_OFFERED = {
  "明治期": ({ place, failure }) => ["軽井沢", "松江", "北海道の山"].includes(place) && !["明治期", "全部"].includes(failure),
  "近く": ({ place, failure }) => ["お台場", "お台場の沖"].includes(place) && ["全部読める", "明治期", "写真", "標高", "J-SHIS"].includes(failure),
};
// 答えの板は、スマホだけ。「写真」には無い
const mapSteps = (size) => {
  const sheet = (mode) => (size === "スマホ" && mode !== "写真" ? [{ ...openSheet(mode), cannot: mode === "近く" ? NOT_OFFERED[mode] : undefined }] : []);
  return [...sheet("地図"), ...MODES.flatMap((mode) => [{ ...down(press(mode)), cannot: NOT_OFFERED[mode] }, ...sheet(mode)]), openAll];
};

// 押して使う。年代を替える、保存する・外す・元に戻す、共有、一覧とくわしく画面へ移って戻る
const era = (name, i) => ({ name, do: (page) => page.getByRole("group", { name: "空中写真の年代" }).getByRole("button").nth(i).click({ timeout: 4000 }) });
const as = (name, step) => ({ ...step, name });
const follow = (name, link) => ({ name, do: (page) => page.getByRole("link", { name: link }).and(page.locator(":visible")).first().click({ timeout: 4000 }) });
const back = (name) => ({ name, do: (page) => page.goBack({ timeout: 10000 }) });
const useSteps = (size) => [press("写真"), era("年代・2 つ目", 1), era("年代・終わり", -1), down(press("地図")), as("保存する", press("保存")), as("外す", press("保存")), press("元に戻す"),
  follow("一覧へ移る", /^保存した場所/), back("一覧から戻る"), ...(size === "スマホ" ? [openSheet("共有とくわしく")] : []), press("この場所を共有"), follow("くわしく画面へ移る", /くわしく/), back("くわしく画面から戻る")];

// 場所の値が出る所を見る。NaN と、日本の外の緯度・経度・タイル。緯度と経度を逆にすると、必ず外に出る
const inLat = (x) => +x > 20 && +x < 46.5, inLon = (x) => +x > 122 && +x < 154.5;
const tileInside = ([, z, x, y]) => {
  const n = 2 ** z, lat = (v) => Math.atan(Math.sinh(Math.PI * (1 - 2 * v / n))) * 180 / Math.PI;
  return (+x + 1) / n * 360 - 180 > 122 && x / n * 360 - 180 < 154.5 && lat(+y) > 20 && lat(+y + 1) < 46.5;
};
export const strange = (text) => /NaN|undefined|Infinity/.test(text)
  || [...text.matchAll(/[?&]ll=([-\d.]+)(?:,|%2C)([-\d.]+)/g), ...text.matchAll(/konjaku:land:v2:([-\d.]+),([-\d.]+)/g), ...text.matchAll(/[?&]lat=([^&\s]+)&lon=([^&\s]+)/g), ...text.matchAll(/^預けた中身: \[\[([-\d.]+),([-\d.]+)/g)].some(([, lat, lon]) => !inLat(lat) || !inLon(lon))
  || [...text.matchAll(/[?&]position=([^,&]+)(?:,|%2C)([^&\s]+)/g)].some(([, lon, lat]) => !inLat(lat) || !inLon(lon))
  || [...text.matchAll(/"lat":"?([^,}"]+)/g)].some(([, x]) => !inLat(x)) || [...text.matchAll(/"lon":"?([^,}"]+)/g)].some(([, x]) => !inLon(x))
  || [...text.matchAll(/\/xyz\/[^/\s]+\/(\d+)\/(-?\d+)\/(-?\d+)\./g)].some((m) => !tileInside(m));

// 場所を動かす。地図を引く、押す、矢印キー、住所検索、現在地
const onMap = (name, act) => ({ name, do: async (page) => {
  await page.keyboard.press("Escape");
  const box = await page.getByRole("application", { name: /^地図/ }).boundingBox(), wide = box.width > 700;
  await act(page, box.x + box.width * (wide ? 0.574 : 0.35), box.y + box.height * (wide ? 0.43 : 0.45));
} });
const drag = onMap("地図を引く", async (page, x, y) => { await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x - 20, y + 9, { steps: 4 }); await page.mouse.up(); });
const tap = onMap("地図を押す", (page, x, y) => page.mouse.click(x, y));
const arrow = { name: "矢印キーで動かす", do: async (page) => { await page.getByRole("application", { name: /^地図/ }).focus(); await page.keyboard.press("ArrowRight"); await page.keyboard.press("ArrowDown"); } };
const search = { name: "住所を検索する", do: async (page) => { const box = page.getByRole("searchbox", { name: "住所・場所を検索" }); await box.fill("作った町", { timeout: 4000 }); await box.press("Enter"); } };
const choose = (title) => ({ name: `候補から選ぶ・${title}`, do: (page) => page.getByRole("button", { name: title, exact: true }).click({ timeout: 4000 }) });
// 地図の上を、マウスで 24px おきになぞる。重ねると出る名（印と、塗りの色）が、全部たまる
const sweep = (mode) => ({ name: `${mode}・地図をなぞる`, do: async (page) => {
  const box = await page.getByRole("application", { name: /^地図/ }).boundingBox();
  for (let y = box.y + 12; y < box.y + box.height; y += 24) for (let x = box.x + 12; x < box.x + box.width; x += 24) await page.mouse.move(x, y);
} });
// 「近く」の番号
const number = (page, i) => page.getByRole("application", { name: /^地図/ }).getByRole("listitem").getByRole("button").and(page.locator(":visible")).nth(i);
const pick = (name, i) => ({ name, do: (page) => number(page, i).click({ timeout: 4000 }) });
const focusOn = (name, i) => ({ name, do: async (page) => { await page.keyboard.press("Shift"); await number(page, i).focus({ timeout: 4000 }); } });
const enter = (name) => ({ name, do: (page) => page.keyboard.press("Enter") });
const again = (name, heals) => ({ ...as(name, press("もう一度調べる")), heals });

// 地図を指で 1 回押す。所は、地図の真ん中（「ここ」の印）からの px。続けて 2 回押したことにならないよう、本当の時計で 0.6 秒あける
const finger = (name, dx, dy) => ({ name, do: async (page) => {
  await page.waitForTimeout(600);
  const box = await page.getByRole("application", { name: /^地図/ }).boundingBox();
  await page.touchscreen.tap(box.x + box.width / 2 + dx, box.y + box.height / 2 + dy);
} });
const touch = (name, find) => ({ name, do: async (page) => { await page.waitForTimeout(600); await find(page).and(page.locator(":visible")).first().tap({ timeout: 4000 }); } });
const openMenu = touch("メニューを開く", (page) => page.locator("summary").and(page.getByLabel("メニュー", { exact: true })));
const openCredit = touch("出典を開く", (page) => page.locator("summary").filter({ hasText: /出典 国土地理院/ }));
const theme = (name) => ({ name: `明るさを${name}にする`, do: (page) => page.getByRole("combobox", { name: /明るさ/ }).selectOption({ label: name }, { timeout: 4000 }) });

// 続けて検索する。1 回目の返事だけが遅れる
const type = async (page, text, isSent = true) => { const box = page.getByRole("searchbox", { name: "住所・場所を検索" }); await box.fill(text, { timeout: 4000 }); if (isSent) await box.press("Enter"); };
const searchFor = (...texts) => ({ name: `「${texts.join("」「")}」を続けて検索する`, do: async (page) => { for (const x of texts) await type(page, x); } });
const rewrite = (text) => ({ name: `検索して、欄を「${text}」にする`, do: async (page) => { await type(page, "遅い町"); await type(page, text, false); } });
// Escape を押すと、検索欄が空になる。ここでは押さない
const tapNear = { name: "地図を押す", do: async (page) => { const box = await page.getByRole("application", { name: /^地図/ }).boundingBox(); await page.mouse.click(box.x + box.width / 2 + 60, box.y + box.height / 2 + 10); } };
// 字は替わらないのに input だけが届く（変換の確定など）
const sameWords = { name: "同じ字のまま、input が届く", do: async (page) => { const box = page.getByRole("searchbox", { name: "住所・場所を検索" }), before = await box.inputValue(); await box.dispatchEvent("input"); if (await box.inputValue() !== before) throw new Error("字が替わった"); } };
const arrives = { name: "遅れた返事が届く", releases: true, do: async () => {} };

// 動かしたあとに、どれも通る道
const afterMove = (size, mark) => [down(press("地図")), as(`${mark}・保存する`, press("保存")), as(`${mark}・外す`, press("保存")), press("元に戻す"), down(press("成り立ち")), down(press("地図")),
  ...(size === "スマホ" ? [openSheet(`${mark}・共有とくわしく`)] : []), as(`${mark}・共有`, press("この場所を共有")), as(`${mark}・くわしく画面へ`, follow("", /くわしく/)), as(`${mark}・戻る`, back(""))].map((x) => (x.name.startsWith(mark) ? x : as(`${mark}・${x.name}`, x)));

// 動かしてすぐ「保存」。止めた時計のまま押すので、調べ直しの始まる前に、いつも同じ所で押せる
const saveAtOnce = (step) => ({ name: `${step.name}＋すぐ保存する`, do: async (page) => { await step.do(page); await press("保存").do(page); } });

const remove = (name, i) => ({ name, do: (page) => page.getByRole("button", { name: /^削除/ }).and(page.locator(":visible")).nth(i).click({ timeout: 4000 }) });

// 合言葉。預けて、受け取り口で打つ
const receive = { name: "合言葉を打つ", do: async (page) => { const box = page.getByRole("textbox", { name: "合言葉" }); await box.fill("abcd-2345", { timeout: 4000 }); await box.press("Enter"); } };
const goto = (path) => ({ name: `${path} を開く`, do: (page) => page.goto(new URL(path, page.url()).href, { timeout: 45000 }) });
const HANDED = `1${Buffer.from(JSON.stringify([[35.65528, 139.79671, "江東区 豊洲", "埋立地", Date.parse("2026-12-30T03:00:00Z"), null], [36.56131, 136.65629, "金沢市", "低地", Date.parse("2026-12-20T03:00:00Z"), null]])).toString("base64url")}`;

// 3 件の保存。1 件は、町名も明治期の区分も無い、前の形
const store = { "konjaku-next-saved-v1": JSON.stringify([
  { lat: 35.6553, lon: 139.7967, name: "東京都江東区豊洲", value: "旧水部", meiji: "河川・湖沼・海面", at: Date.parse("2026-12-30T03:00:00Z") },
  { lat: 36.3418, lon: 138.6353, name: "長野県軽井沢町", value: "低地", at: Date.parse("2026-12-10T03:00:00Z") },
  { lat: 35.9756, lon: 139.7523, at: Date.parse("2026-10-01T03:00:00Z") }]) };

// 保存した時刻の順でない並び。元に戻す所を、時刻でなく、後ろに在った場所で決めていることが分かる
const mixed = Object.fromEntries(Object.entries(store).map(([key, text]) => [key, JSON.stringify(JSON.parse(text).map((x, i) => ({ ...x, at: Date.parse(`2026-12-${10 + i * 5}T03:00:00Z`) })))]));

// 足元の区分を、広い地図で見る場所
const WIDE_ONLY = ["軽井沢", "西の水辺", "広い区分の境", "北海道の山"];

const scenes = [];
for (const [size, view] of Object.entries(SIZES)) {
  for (const [place, at] of Object.entries(PLACES)) for (const failure of Object.keys(FAILURES).filter((x) => x !== "広い地形" || WIDE_ONLY.includes(place))) {
    const base = { size: view, at, place, failure }, ll = `ll=${at.join(",")}`;
    scenes.push({ ...base, name: `地図画面・${place}・${size}・読めない物=${failure}`, path: `/?${ll}`, steps: mapSteps(size) });
    scenes.push({ ...base, name: `くわしく画面・${place}・${size}・読めない物=${failure}`, path: `/deep?${ll}`, steps: [openAll] });
  }
  for (const failure of ["全部読める", "全部"]) scenes.push({ size: view, at: PLACES["豊洲"], failure, store, name: `保存一覧画面・3 件・${size}・読めない物=${failure}`, path: "/saved",
    steps: [openAll, press("別の端末に共有")] });
  for (const place of ["豊洲", "金沢", "松江"]) for (const failure of ["全部読める", "明治期"])
    scenes.push({ size: view, at: PLACES[place], place, failure, name: `押して使う・${place}・${size}・読めない物=${failure}`, path: `/?ll=${PLACES[place].join(",")}`, painted: true, steps: useSteps(size) });
  const at = PLACES["豊洲"], toyosu = { size: view, at, place: "豊洲" };
  // 近く。番号に重ねる、マウスで選ぶ、キーボードで選ぶ。なぞるのは PC だけ（重ねて名が出るのは、広い幅だけ）
  //   選ぶのは、移った先の地図が控えに在る番号（画面に見えている順）
  const NUMBERS = [["深川", 1], ["金沢", size === "PC" ? 3 : 2]];
  for (const [place, i] of NUMBERS) {
    const near = { size: view, at: PLACES[place], place, path: `/?ll=${PLACES[place].join(",")}` };
    scenes.push({ ...near, name: `近くの番号・マウス・${place}・${size}`, steps: [...(size === "PC" ? [sweep("地図")] : []), press("近く"), ...(size === "PC" ? [sweep("近く")] : []), pick("番号を選ぶ", i)] });
    scenes.push({ ...near, name: `近くの番号・キーボード・${place}・${size}`, steps: [press("近く"), focusOn("番号へ移る", i), enter("番号を選ぶ")] });
  }
  // 指で押す。開いている物を地図の押しで閉じる、「近く」の印を押す、板が上がってボタンの来る所を押す
  //   印の所は、国土地理院の控えの上での、「ここ」からの px
  const MARKS = { "深川": [["境目", 36.9, 24], ["碑", -26.5, 5.8]], "金沢": [["境目", -20.6, 22.9]], "豊洲": [["境目", 3.8, -69.5]] };
  const nearByFinger = touch("近く", (page) => page.getByRole("button", { name: "近く", exact: true }));
  for (const place of Object.keys(MARKS)) {
    const by = { size: view, touch: true, at: PLACES[place], place, path: `/?ll=${PLACES[place].join(",")}` };
    // 右と左へ交互に押して、控えの在る範囲に居る
    scenes.push({ ...by, name: `指で押す・開いた物を閉じる・${place}・${size}`, steps: [openMenu, finger("地図を押してメニューを閉じる", 60, 10), as("もう一度メニューを開く", openMenu), theme("暗い"), finger("地図を押して明るさを閉じる", 60, 10),
      openCredit, finger("地図を押して出典を閉じる", 60, 10), search, finger("地図を押して候補を閉じる", -60, -10), as("もう一度地図を押す", finger("", -60, -10))] });
    for (const [mark, x, y] of MARKS[place]) scenes.push({ ...by, name: `指で押す・近くの${mark}・${place}・${size}`, steps: [nearByFinger, finger(`${mark}の印を押す`, x, y), finger("地図を押す", 70, 10)] });
  }
  for (const [place, i] of NUMBERS) scenes.push({ size: view, touch: true, at: PLACES[place], place, path: `/?ll=${PLACES[place].join(",")}`, name: `指で押す・近くの番号・${place}・${size}`,
    steps: [nearByFinger, { name: "番号を押す", do: async (page) => { await page.waitForTimeout(600); await number(page, i).tap({ timeout: 4000 }); } }] });
  for (const [x, y] of [[-135, -200], [0, -200], [135, -200], [-135, 0], [0, 60], [135, 0], [-135, 120], [0, 120], [135, 120]])
    for (const [from, path] of [["場所なし", "/"], ["豊洲", `/?ll=${PLACES["豊洲"].join(",")}`]]) scenes.push({ size: view, touch: true, at: PLACES["豊洲"], place: "豊洲", name: `指で押す・地図の ${x},${y}・${from}・${size}`, path, steps: [finger("地図を 1 回押す", x, y)] });
  // 答えが出ると「保存」の来る所。場所を選ぶ前だけ、そこがまだ地図。背の低いスマホなら、押した先が控えの在る範囲に収まる
  if (size === "スマホ") scenes.push({ size: { width: 390, height: 640 }, touch: true, at: PLACES["豊洲"], place: "豊洲", name: "指で押す・「保存」の来る所・場所なし・スマホ", path: "/",
    steps: [finger("地図を 1 回押す", 155, 122), touch("保存を押す", (page) => page.getByRole("button", { name: "保存", exact: true }))] });
  // 読めなかった物を、調べ直す。データが読めないときと、あとから読む部品が 1 つ届かないとき
  const openNear = [press("近く"), ...(size === "スマホ" ? [openSheet("近く")] : [])];
  const fukagawa = { size: view, at: PLACES["深川"], place: "深川", path: `/?ll=${PLACES["深川"].join(",")}` };
  for (const failure of ["碑", "地形"]) scenes.push({ ...fukagawa, failure, name: `近くを調べ直す・${size}・読めない物=${failure}`, steps: [...openNear, again("まだ読めないまま、調べ直す"), again("届くようになって、調べ直す", true)] });
  for (const [part, lostPart] of [["碑", "KonjakuMonument"], ["散歩道", "KonjakuWalk"], ["字", "KonjakuNearbyWords"]]) scenes.push({ ...fukagawa, lostPart, name: `近くを調べ直す・${size}・届かない部品=${part}`, steps: [...openNear, again("届くようになって、調べ直す", true)] });
  // 同じ見かたをもう 1 度押す。背の低い画面でも
  scenes.push({ ...fukagawa, name: `近くを 2 度押す・${size}`, steps: [press("近く"), as("近くをもう 1 度押す", press("近く")), press("地図"), as("近くへ戻る", press("近く"))] });
  if (size === "スマホ") scenes.push({ ...fukagawa, size: { width: 390, height: 470 }, name: "近くを 2 度押す・背の低いスマホ", steps: [press("近く"), as("近くをもう 1 度押す", press("近く"))] });
  // 畳みとメニューを、本当に押して開く。全部開く（openAll）は、押さずに開いている
  const fold = (name, words) => ({ name, do: (page) => page.locator("summary").filter({ hasText: words }).and(page.locator(":visible")).first().click({ timeout: 4000 }) });
  const menu = size === "スマホ" ? openMenu : { name: openMenu.name, do: (page) => page.locator("summary").and(page.getByLabel("メニュー", { exact: true })).click({ timeout: 4000 }) };
  const readings = [fold("「この一帯」を押す", "この一帯はどうだったか"), fold("「少し遠い碑」を押す", "少し遠い碑"), fold("「この一帯」をもう 1 度押す", "この一帯はどうだったか")];
  for (const [screen, path] of [["くわしく画面", `/deep?ll=${at.join(",")}`], ["保存一覧画面", "/saved"], ["受け取り画面", "/take"], ["紹介画面", "/about"], ["プライバシー", "/privacy"], ["利用規約", "/terms"], ["無い URL", "/404"]])
    scenes.push({ ...toyosu, store, name: `メニューを開く・${screen}・${size}`, path, shows: screen === "無い URL" ? NOT_FOUND : ORDINARY, steps: [menu, theme("暗い"), theme("明るい"), { name: "Escape を押す", do: (page) => page.keyboard.press("Escape") }] });
  scenes.push({ ...toyosu, name: `畳みを押す・くわしく画面・${size}`, path: `/deep?ll=${at.join(",")}`, steps: readings });
  if (size === "PC") scenes.push({ ...toyosu, store, name: "畳みを押す・保存一覧の右の読み物", path: "/saved", steps: [follow("1 件目を開く", /豊洲/), ...readings, press("明治期"), press("1974–78")] });
  // PC は凡例に全部出るので、「ほか」が無い
  if (size === "スマホ") for (const place of ["金沢", "軽井沢"]) scenes.push({ size: view, at: PLACES[place], place, name: `凡例の残りを見る・${place}・${size}`, path: `/?ll=${PLACES[place].join(",")}`, steps: [press("成り立ち"), { name: "「ほか」を押す", do: (page) => page.getByRole("button", { name: /^ほか .* 種を見る$/ }).and(page.locator(":visible")).first().click({ timeout: 4000 }) }, press("閉じる")] });
  for (const [screen, path] of [["紹介画面", "/about"], ["無い URL", "/404"]]) scenes.push({ ...toyosu, name: `地図へ移る・${screen}・${size}`, path, shows: screen === "無い URL" ? NOT_FOUND : ORDINARY, steps: [{ ...follow("地図へ移る", /地図へ|地図で見る/), shows: ORDINARY }] });
  // メニューの開け閉めと、焦点の行き先。ほかの物が開いているときは、メニューをキーボードで開く（押すと、先に開いていた物が閉じる）
  const key = (name, k) => ({ name, do: (page) => page.keyboard.press(k) });
  const byKey = (name, find) => ({ name, do: async (page) => { await find(page).focus({ timeout: 4000 }); await page.keyboard.press("Enter"); } });
  const menuByKey = byKey("メニューをキーボードで開く", (page) => page.locator("summary").and(page.getByLabel("メニュー", { exact: true })));
  const creditByKey = byKey("出典をキーボードで開く", (page) => page.locator("summary").filter({ hasText: /出典 国土地理院/ }));
  const escapes = [key("Esc を押す", "Escape"), key("もう 1 度 Esc を押す", "Escape"), key("さらに Esc を押す", "Escape")];
  const outside = (name, find) => ({ name, do: async (page) => { const box = await find(page).boundingBox(); await page.mouse.click(box.x + 6, box.y + 6); } });
  const legendOpen = [press("成り立ち"), { name: "「ほか」を押す", do: (page) => page.getByRole("button", { name: /^ほか .* 種を見る$/ }).click({ timeout: 4000 }) }];
  const onMapOf = (place) => ({ size: view, at: PLACES[place], place, path: `/?ll=${PLACES[place].join(",")}` });
  for (const [name, base, before] of [["何も開いていない", onMapOf("豊洲"), []], ["出典も開いている", onMapOf("豊洲"), [creditByKey]], ["検索の候補も出ている", onMapOf("豊洲"), [search]], ["近くの番号の名も出ている", onMapOf("深川"), [press("近く"), focusOn("番号へ移る", 1)]],
    ...(size === "スマホ" ? [["板も上がっている", onMapOf("豊洲"), [openSheet("地図")]], ["凡例の残りも開いている", onMapOf("金沢"), legendOpen], ["板と出典も開いている", onMapOf("豊洲"), [openSheet("地図"), creditByKey]]] : [])])
    scenes.push({ ...base, name: `メニューを Esc で閉じる・${name}・${size}`, steps: [...before, menuByKey, ...escapes] });
  for (const [screen, path] of [["くわしく画面", `/deep?ll=${at.join(",")}`], ["保存一覧画面", "/saved"]])
    scenes.push({ ...toyosu, store, name: `メニューを Esc で閉じる・${screen}・${size}`, path, steps: [menuByKey, key("Tab で中へ移る", "Tab"), ...escapes, menu, outside("メニューの外を押す", (page) => page.getByRole("heading", { level: 1 }).and(page.locator(":visible")).first())] });
  scenes.push({ ...onMapOf("豊洲"), name: `メニューの外を押す・地図画面・${size}`, steps: [menu, tapNear, as("もう一度メニューを開く", menu), key("Tab で中へ移る", "Tab"), outside("検索の欄を押す", (page) => page.getByRole("searchbox", { name: "住所・場所を検索" })), as("3 度目にメニューを開く", menu), press("成り立ち"), as("4 度目にメニューを開く", menu), as("メニューのボタンで閉じる", menu)] });
  // はじめに読む部品が届かないまま開き、届くようになって読み直す。「読み直す」が在れば押し、無ければブラウザの読み直し
  //   押した直後の字と、もう 1 度押しても頼み直さないことを、読み直しの返事を止めておいて見る。
  //   返事を待つあいだ、外からは画面の中を読めない（Chromium が答えない）。字は画面の中でため、sessionStorage で次へ渡し、読んだら消す
  const reload = [{ name: "読み直すを押し、届く前にもう 1 度押す", heals: true, holdsPage: true, do: async (page, { seen, release }) => {
    const button = page.getByRole("alert").getByRole("button").and(page.locator(":visible")), wait = () => new Promise((ok) => { setTimeout(ok, 500); }), box = await button.count() ? await button.boundingBox() : null;
    const moved = page.waitForEvent("framenavigated", { timeout: 45000 });
    if (box) {
      await page.evaluate(() => {
        const alert = [...document.querySelectorAll("[role=alert]")].find((e) => e.checkVisibility()), rows = [];
        const record = () => { const row = `${alert.checkVisibility() ? alert.innerText.trim().replace(/\s+/g, " ") : "見えない"}${alert.querySelector(":disabled") ? "（disabled）" : ""}${alert.querySelector("[aria-disabled=true]") ? "（aria-disabled）" : ""}${alert.contains(document.activeElement) ? "（焦点あり）" : ""}`; if (row !== rows.at(-1)) { rows.push(row); sessionStorage.setItem("compare-pressed", JSON.stringify(rows)); } };
        const note = () => { record(); globalThis.scheduler.postTask(note, { delay: 20 }); };
        globalThis.compareRecord = record;
        note();
      });
      // 押し下げると焦点が当たり、離すと字が替わる。その間は機械の速さで伸び縮みするので、間に必ず 1 回控える。2 度目は、焦点がもう在る
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down(); await page.evaluate(() => globalThis.compareRecord()); await page.mouse.up(); await wait();
      await page.mouse.down(); await page.mouse.up(); await wait();
    } else page.reload({ timeout: 45000 }).catch(() => {});
    release();
    await moved; await page.waitForLoadState("load", { timeout: 45000 });
    // 受け取り画面は、届くとすぐ一覧へ移る。読む途中で移ったら、移った先で読む
    const read = () => page.evaluate(() => { const rows = JSON.parse(sessionStorage.getItem("compare-pressed")); sessionStorage.removeItem("compare-pressed"); return rows; });
    seen.pressed = box ? await read().catch(async () => { await page.waitForLoadState("load", { timeout: 45000 }); return read(); }) : ["知らせのボタンが無い"];
  } }];
  for (const [screen, path] of [["地図画面", `/?ll=${at.join(",")}`], ["くわしく画面", `/deep?ll=${at.join(",")}`], ["保存一覧画面", "/saved"], ["受け取り画面", `/take#${HANDED}`]])
    for (const [part, lostPart] of [["保存", "KonjakuSaved"], ["時刻の字", "KonjakuWhen"]]) if (part === "保存" || screen === "保存一覧画面") scenes.push({ ...toyosu, store, lostPart, shows: NOT_STARTED, name: `はじめの部品が届かない・${screen}・${size}・届かない部品=${part}`, path, steps: reload });
  // くわしく画面の戻る道の字と、押した先。来方で替わるので、ふだんと、読み直したあとを、それぞれ見る
  const wayBack = { name: "戻る道を押す", do: (page) => page.getByRole("link", { name: /^(← )?ひとつ前へ$|^地図で見る$|^← 地図$/ }).and(page.locator(":visible")).first().click({ timeout: 4000 }) };
  for (const [state, lostPart, middle, shows] of [["ふだん", null, [], ORDINARY], ["読み直したあと", "deep.js", reload, NOT_STARTED]]) {
    const base = { ...toyosu, ...(lostPart ? { lostPart } : {}) };
    scenes.push({ ...base, name: `くわしく画面の戻る道・直に来た・${state}・${size}`, path: `/deep?ll=${at.join(",")}`, shows, steps: [...middle, wayBack] });
    scenes.push({ ...base, name: `くわしく画面の戻る道・地図画面から来た・${state}・${size}`, path: `/?ll=${at.join(",")}`, steps: [...(size === "スマホ" ? [openSheet("地図")] : []), { ...follow("くわしく画面へ", /くわしく/), shows }, ...middle, wayBack] });
  }
  // 一覧の右の読み物が開けなかったあとの、開き直し。右に出るのは PC だけ
  if (size === "PC") for (const [part, lostPart] of [["位置の計算", "KonjakuGeo"], ["読み物", "deep.js"]]) scenes.push({ size: view, at: PLACES["豊洲"], store, lostPart, name: `読み物を開き直す・届かない部品=${part}`, path: "/saved",
    steps: [follow("1 件目を開く", /豊洲/), { ...as("届くようになって、もう一度開く", press("もう一度開く")), heals: true }] });
  // 豊洲の PC では、押した先の写真が控えに無いので、地図を押すのは金沢だけ
  for (const place of ["豊洲", "金沢"]) scenes.push({ size: view, at: PLACES[place], place, name: `場所を動かす・地図・${place}・${size}`, path: `/?ll=${PLACES[place].join(",")}`,
    steps: [drag, ...afterMove(size, "引いたあと"), ...(size === "PC" && place === "豊洲" ? [] : [tap, ...afterMove(size, "押したあと")]), ...(size === "PC" ? [arrow, ...afterMove(size, "矢印のあと")] : [])] });
  scenes.push({ ...toyosu, name: `場所を動かす・住所検索・${size}`, path: `/?ll=${at.join(",")}`, steps: [search, choose("石川県金沢市"), ...afterMove(size, "金沢"), as("もう一度検索する", search), choose("埼玉県春日部市"), ...afterMove(size, "春日部")] });
  for (const [name, steps] of [
    ["前が遅れる", [searchFor("遅い町", "作った町"), arrives]],
    ["いまが 503、前が遅れる", [searchFor("遅い町", "町 503"), arrives]], ["いまが 0 件、前が遅れる", [searchFor("遅い町", "町 0 件"), arrives]],
    ["前が遅れて 503", [searchFor("遅い町 503", "作った町"), arrives]], ["前が遅れて 0 件", [searchFor("遅い町 0 件", "作った町"), arrives]],
    ["欄を空にする", [rewrite(""), arrives]], ["欄を書き替える", [rewrite("別の町"), arrives]],
    ["同じ字のまま input が届く", [searchFor("遅い町"), sameWords, arrives]],
    ["候補を選んだあとに届く", [searchFor("遅い町", "作った町"), choose("石川県金沢市"), arrives]],
    ["前が 503、次は成功", [searchFor("町 503"), searchFor("作った町")]], ["前が 0 件、次は成功", [searchFor("町 0 件"), searchFor("作った町")]],
    ["地図を押したあとに届く", [searchFor("遅い町"), tapNear, arrives]], ["現在地の断りのあとに検索する", [press("いまいる場所から"), searchFor("作った町")]],
  ]) scenes.push({ ...toyosu, name: `続けて検索する・${name}・${size}`, path: `/?ll=${at.join(",")}`, steps });
  scenes.push({ ...toyosu, name: `場所を動かす・現在地・${size}`, path: `/?ll=${at.join(",")}`, here: [35.975634567891, 139.752345678912], steps: [press("いまいる場所から"), ...afterMove(size, "現在地")] });
  scenes.push({ ...toyosu, name: `場所を動かす・すぐ保存・${size}`, path: `/?ll=${at.join(",")}`, here: [35.975634567891, 139.752345678912],
    steps: [saveAtOnce(drag), as("外す", press("保存")), press("元に戻す"), search, saveAtOnce(choose("石川県金沢市")), saveAtOnce(press("いまいる場所から")), follow("一覧へ移る", /^保存した場所/), back("一覧から戻る")] });
  scenes.push({ ...toyosu, store: mixed, name: `保存一覧で削除する・${size}`, path: "/saved", steps: [remove("2 件目を削除", 1), as("2 件目を元に戻す", press("元に戻す")), remove("1 件目を削除", 0), as("1 件目を元に戻す", press("元に戻す")), remove("終わりを削除", -1)] });
  scenes.push({ ...toyosu, store, name: `合言葉・渡して受け取る・${size}`, path: "/saved", steps: [press("別の端末に共有"), as("リンクを送る", { do: (page) => page.getByRole("button", { name: /^リンクを送る/ }).click({ timeout: 4000 }) }),
    as("合言葉で共有", { ticking: true, do: (page) => page.getByRole("button", { name: /^合言葉で共有/ }).click({ timeout: 4000 }) }), goto("/take"), receive] });
  scenes.push({ ...toyosu, handed: HANDED, name: `合言葉・新しく受け取る・${size}`, path: "/take", steps: [receive, follow("受け取った場所を開く", /豊洲/)] });
  scenes.push({ ...toyosu, name: `リンクで受け取る・${size}`, path: `/take#${HANDED}`, steps: [follow("受け取った場所を開く", /金沢/)] });
  // PC では、画面は移らず、右に読み物が出る。
  scenes.push({ size: view, at: PLACES["豊洲"], store, name: `保存一覧から地図へ・${size}`, path: "/saved", steps: [follow("1 件目を開く", /豊洲/), ...(size === "スマホ" ? [back("一覧へ戻る")] : [follow("2 件目を開く", /軽井沢/)])] });
  for (const [name, path] of [["保存一覧画面・0 件", "/saved"], ["受け取り画面", "/take"], ["紹介画面", "/about"], ["プライバシー", "/privacy"], ["利用規約", "/terms"], ["無い URL", "/404"], ["地図画面・場所なし", "/"]])
    scenes.push({ size: view, at: PLACES["豊洲"], name: `${name}・${size}`, path, shows: name === "無い URL" ? NOT_FOUND : ORDINARY, isEmptyList: name === "保存一覧画面・0 件", steps: [openAll] });
}
export const SCENES = scenes;

// 段の名ごとの、開いているはずの画面
const wantedScreens = (scene) => {
  let wanted = scene.shows ?? ORDINARY;
  return new Map([["開いたとき", wanted], ...(scene.steps ?? []).map((step) => [step.name, wanted = step.heals ? ORDINARY : step.shows ?? wanted])]);
};
/** 場面の思う画面と違う画面が開いた所。前と後で同じように違っても、比べたことにならない。states は findBlanks と同じ。返すのは、わけの字の並び */
export const findWrongScreens = (scene, states) => [...wantedScreens(scene)].flatMap(([state, wanted]) => {
  const kind = states[state]?.["開いた画面"]?.[0];
  return !kind || kind === wanted ? [] : [`${wanted}のはずが、${kind}が開いた: ${state}`];
});

// ---- 空と空を「同じ」と言わないための線 ----
// 画面ごと・幅ごとに、626 場面を開いて数えた、いちばん短い所の [見える字の数, 読み上げの字の数, 頼んだ住所の数]（main 49a7ebdc）。
//   この 8 割より少なければ、前と後が同じでも「比べ切れていない」。画面の字を大きく減らしたときは、数え直す
const LEAST = {
  "/": { "スマホ": [95, 443, 27], PC: [114, 494, 29] },
  "/deep": { "スマホ": [307, 988, 31], PC: [348, 1185, 34] },
  "/saved": { "スマホ": [75, 360, 1], PC: [206, 785, 35] },
  "/take": { "スマホ": [89, 268, 1], PC: [106, 300, 1] },
  "/about": { "スマホ": [609, 1825, 1], PC: [617, 1852, 1] },
  "/privacy": { "スマホ": [1143, 1630, 0], PC: [1151, 1657, 0] },
  "/terms": { "スマホ": [2719, 4099, 0], PC: [2892, 5151, 0] },
  "/404": { "スマホ": [69, 240, 0], PC: [77, 266, 0] },
};
const LEAST_EMPTY_LIST = { "スマホ": [80, 297, 1], PC: [104, 367, 1] };   // 保存が 0 件の一覧
// 画面の部品が届かず、「読み込めませんでした」だけが出ている段。地図画面は、このときも上の線に届く
const LEAST_DOWN = { "/deep": { "スマホ": [30, 222, 0], PC: [56, 294, 0] }, "/saved": { "スマホ": [37, 217, 0], PC: [61, 287, 0] } };
const SHARE = 0.8;

// もともと空でよい物。ここに無い場面で空なら、比べたことにしない
//   頼んだ住所が 0 でよいのは、上の表で 0 の画面（プライバシー、利用規約、無い URL）。資料も計測も頼まない。ほかの画面は、計測を必ず送る
const MAY_KEEP_NOTHING = [
  { scenes: /^(プライバシー|利用規約|無い URL|地図へ移る・無い URL)・/, states: ["開いたとき", "全部開く"], why: "場所も明るさも選んでいないので、端末に残す物が無い" },
  { scenes: /^くわしく画面の戻る道・直に来た・読み直したあと・/, states: ["開いたとき"], why: "部品が届かず、まだ何も動いていない" },
];
//   知らせとエラーは、何も起きなければ空なので、線を置かない

const size = (rows) => rows.join("").length;
/** 少なすぎて、比べたことにならない所。states は、片側の、段の名から写した物。返すのは、わけの字の並び */
export const findBlanks = (scene, states) => {
  const width = scene.size.width < 700 ? "スマホ" : "PC", wanted = wantedScreens(scene), out = [];
  let asks = 0;
  for (const [state, parts] of Object.entries(states)) {
    if (!parts["見える字"]) continue;   // 押せなかった段と、終わりのまとめ
    const path = new URL(parts["題と URL"][1], "http://x").pathname;
    const usual = scene.isEmptyList ? LEAST_EMPTY_LIST : LEAST[path];
    if (!usual) { out.push(`線を決めていない画面: ${path}`); continue; }
    const [text, spoken, asked] = (wanted.get(state) === NOT_STARTED && LEAST_DOWN[path] || usual)[width];
    asks = Math.max(asks, asked);
    for (const [part, least] of [["見える字", text], ["読み上げ", spoken]]) if (size(parts[part]) < least * SHARE) out.push(`${part}が少なすぎる: ${state}（${path}）で ${size(parts[part])} 字。線は ${Math.ceil(least * SHARE)} 字`);
    for (const part of ["題と URL", "焦点", "足した字とリンク"]) if (!size(parts[part])) out.push(`${part}が空: ${state}`);
    if (!parts["端末に残した物"].some((x) => !["履歴 = null", "読めない"].includes(x)) && !MAY_KEEP_NOTHING.some((x) => x.scenes.test(scene.name) && x.states.includes(state))) out.push(`端末に残した物が無い: ${state}`);
  }
  const asked = states["全体"]["外へ頼んだ物"].length;
  if (asks && !size(states["全体"]["送った中身"])) out.push("送った中身が空: 全体");
  if (asked < asks * SHARE) out.push(`頼んだ住所が少なすぎる: ${asked} 個。線は ${Math.ceil(asks * SHARE)} 個`);
  return out;
};
