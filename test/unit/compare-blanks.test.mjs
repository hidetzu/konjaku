// 前後の画面を比べる道具が、空と空を「同じ」と言わないこと。
import { test } from "node:test";
import assert from "node:assert/strict";
import { SCENES, findBlanks } from "../../scripts/compare-scenes.mjs";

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
