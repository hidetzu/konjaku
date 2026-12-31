// 前後の画面を比べる道具が、空と空も、違う画面どうしも「同じ」と言わないこと。
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { NOT_FOUND, NOT_STARTED, ORDINARY, SCENES, findBlanks, findWrongScreens, kindOf } from "../../scripts/compare-scenes.mjs";

const LONG = ["字".repeat(9999)];
const look = (path, add = {}) => ({ "題と URL": ["題", path], "焦点": ["無い"], "見える字": LONG, "足した字とリンク": LONG, "読み上げ": LONG, "知らせ": [], "端末に残した物": ["タブ 訪問 = 1"], ...add });
const all = (asked, sent = ["計測 開いた"]) => ({ "外へ頼んだ物": Array.from({ length: asked }, (_, i) => `GET ${i}`), "送った中身": sent, "エラー": [] });
const sceneOf = (name) => SCENES.find((x) => x.name === name) ?? assert.fail(`場面が無い: ${name}`);
const blanksOf = (name, path, add, asked = 99) => findBlanks(sceneOf(name), { "開いたとき": look(path, add), "全体": all(asked) });
const DEEP = ["くわしく画面・豊洲・PC・読めない物=全部読める", "/deep?ll=35.6553,139.7967"];

test("字・読み上げ・残した物・頼んだ住所の、どれが空でも、1 つずつ言う", () => {
  assert.deepEqual(blanksOf(...DEEP), []);
  for (const [part, rows] of [["見える字", []], ["読み上げ", [""]], ["端末に残した物", ["履歴 = null"]], ["端末に残した物", ["読めない"]], ["焦点", [""]], ["足した字とリンク", []]]) {
    const blanks = blanksOf(...DEEP, { [part]: rows });
    assert.deepEqual([blanks.length, blanks[0]?.startsWith(part)], [1, true], `${part}: ${blanks}`);
  }
  assert.match(blanksOf(...DEEP, {}, 0).join(), /^頼んだ住所が少なすぎる: 0 個/);
  assert.deepEqual(findBlanks(sceneOf(DEEP[0]), { "開いたとき": look(DEEP[1]), "全体": all(99, []) }), ["送った中身が空: 全体"]);
});

test("線を決めていない画面は、低い線を当てずに、そう言う", () => {
  assert.deepEqual(blanksOf(DEEP[0], "/new-page"), ["線を決めていない画面: /new-page"]);
});

test("帯の字だけが残り、画面の中身が空のときも言う", () => {
  assert.match(blanksOf(...DEEP, { "見える字": ["今昔 地図 保存した場所 メニュー 地図で見る"] }).join(), /^見える字が少なすぎる/);
});

test("もともと空でよいのは、決めた場面だけ", () => {
  const nothing = { "端末に残した物": ["履歴 = null"] };
  assert.deepEqual(blanksOf("利用規約・PC", "/terms", nothing, 0), []);
  assert.equal(blanksOf("紹介画面・PC", "/about", nothing, 0).length, 2);
  // 同じ場面でも、押したあとの段は別
  assert.deepEqual(findBlanks(sceneOf("利用規約・PC"), { "明るさを暗いにする": look("/terms", nothing), "全体": all(0) }), ["端末に残した物が無い: 明るさを暗いにする"]);
});

test("部品が届かない段だけは、知らせの 1 行でよい。届いたあとは、ふだんの線で見る", () => {
  const scene = sceneOf("くわしく画面の戻る道・直に来た・読み直したあと・スマホ"), few = look("/deep", { "見える字": ["画面を読み込めませんでした。読み直す← 地図今昔保存した場所"] });
  assert.deepEqual(findBlanks(scene, { "開いたとき": few, "全体": all(99) }), []);
  const healed = scene.steps.find((x) => x.heals).name;
  assert.equal(findBlanks(scene, { "開いたとき": few, [healed]: few, "全体": all(99) }).length, 1);
});

test("画面の種類は、返事の番号と、題と、見えている知らせで決める", () => {
  const page = { status: 200, title: "今昔", alerts: [] };
  assert.equal(kindOf(page), ORDINARY);
  assert.equal(kindOf({ ...page, alerts: ["災害の碑を、うまく読み込めませんでした"] }), ORDINARY);
  assert.equal(kindOf({ ...page, status: 404 }), NOT_FOUND);
  assert.equal(kindOf({ ...page, title: "ページが見つかりません — 今昔" }), NOT_FOUND);
  assert.equal(kindOf({ ...page, alerts: ["画面を読み込めませんでした。読み直す"] }), NOT_STARTED);
  assert.equal(kindOf({ ...page, status: undefined }), "返事の番号が undefined の画面");
});

test("場面の思う画面と違えば、段の名を挙げて言う。始まらないはずの場面が始まったときも言う", () => {
  const opened = (kind) => ({ "開いた画面": [kind] });
  const about = sceneOf("紹介画面・PC"), lost = sceneOf("くわしく画面の戻る道・地図画面から来た・読み直したあと・PC"), healed = lost.steps.find((x) => x.heals).name;
  assert.deepEqual(findWrongScreens(about, { "開いたとき": opened(ORDINARY), "全部開く": opened(ORDINARY), "全体": all(0) }), []);
  assert.deepEqual(findWrongScreens(about, { "開いたとき": opened(NOT_FOUND) }), ["ふつうの画面のはずが、無い URL の画面が開いた: 開いたとき"]);
  assert.deepEqual(findWrongScreens(lost, { "開いたとき": opened(ORDINARY), "くわしく画面へ": opened(NOT_STARTED), [healed]: opened(ORDINARY), "戻る道を押す": opened(ORDINARY) }), []);
  assert.deepEqual(findWrongScreens(lost, { "くわしく画面へ": opened(ORDINARY), [healed]: opened(NOT_STARTED) }).length, 2);
});

const PUBLIC = join(import.meta.dirname, "../../public");
// 道具は手元で流す物なので、場面が古くなったことは、画面を開かずにここで見つける
test("どの場面も、いま在る画面を開く。無い URL を開く場面は、そう書いてある", () => {
  for (const { name, path, shows = ORDINARY } of SCENES) {
    const { pathname } = new URL(path, "http://x"), file = pathname === "/" ? "/index.html" : `${pathname}.html`;
    assert.equal(existsSync(PUBLIC + file) && file !== "/404.html", shows !== NOT_FOUND, `${name}: ${path}`);
  }
});

test("届かなくする部品は、ちょうど 1 つ在る。画面がはじめに読む部品なら、始まらない画面と書いてある", () => {
  const files = readdirSync(PUBLIC, { recursive: true }).filter((x) => x.endsWith(".js"));
  for (const { name, path, lostPart, shows = ORDINARY } of SCENES.filter((x) => x.lostPart)) {
    const found = files.filter((x) => (lostPart.endsWith(".js") ? basename(x) === lostPart : readFileSync(join(PUBLIC, x), "utf8").includes(`globalThis.${lostPart} = `)));
    assert.equal(found.length, 1, `${name}: ${lostPart} は ${found.length} つ`);
    const { pathname } = new URL(path, "http://x"), html = readFileSync(`${PUBLIC}${pathname === "/" ? "/index" : pathname}.html`, "utf8");
    assert.equal(html.includes(`"./${found[0]}"`), shows === NOT_STARTED, `${name}: ${found[0]}`);
  }
});
