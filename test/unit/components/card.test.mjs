// カードの段に字を入れる所。要素は作り物を使う。
import { afterEach, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { createCard } from "../../../public/components/card/card.js";

const ALL = ["label", "title", "text", "detail", "note"];
const createElement = (tagName) => ({
  tagName, className: "", hidden: false, attributes: {}, children: [],
  get textContent() { return this.children.map((child) => typeof child === "string" ? child : child.textContent).join(""); },
  set textContent(text) { this.children = [text]; },
  replaceChildren(...children) { this.children = children; },
  set innerHTML(_) { assert.fail("字を HTML として入れた"); },
});
const setUp = (names = ALL) => {
  const slots = Object.fromEntries(names.map((name) => [name, createElement("p")]));
  const card = createCard({ querySelector: (selector) => slots[selector.replace(".card__", "")] ?? null });
  const read = () => Object.fromEntries(names.map((name) => [name, slots[name].hidden ? null : slots[name].textContent]));
  return { slots, card, read };
};
beforeEach(() => { globalThis.document = { createElement }; });
afterEach(() => { delete globalThis.document; });

const FULL = { label: "資料の名", title: "見出し", text: "2 行目", detail: "境目", note: "限界" };

test("渡した字が、それぞれの段に出る", () => {
  const { card, read } = setUp();
  card.render(FULL);
  assert.deepEqual(read(), FULL);
});

for (const name of ALL) for (const [how, change] of [["渡さない", (all) => Object.fromEntries(Object.entries(all).filter(([key]) => key !== name))], ["空の字", (all) => ({ ...all, [name]: "" })], ["null", (all) => ({ ...all, [name]: null })]])
  test(`${name} が${how}なら、その段だけ隠れ、前の字は残らない。次に渡せば、また出る`, () => {
    const { slots, card, read } = setUp();
    card.render(FULL);
    card.render(change(FULL));
    assert.deepEqual(read(), { ...FULL, [name]: null });
    assert.equal(slots[name].textContent, "", "隠れた段に、前の字が残った");
    card.render(FULL);
    assert.deepEqual(read(), FULL);
  });

test("見出しを並びで渡すと、1 つめはふつうの字、後ろは折り返さない字になる", () => {
  const { slots, card } = setUp();
  card.render({ title: ["ここは昔、", "水面", "でした"] });
  const [first, ...keeps] = slots.title.children;
  assert.equal(first, "ここは昔、");
  assert.deepEqual(keeps.map((keep) => [keep.tagName, keep.className, keep.textContent]), [["span", "card__keep", "水面"], ["span", "card__keep", "でした"]]);
  card.render({ title: ["見出し", ""] });
  assert.deepEqual(slots.title.children, ["見出し"], "空の区切りが、空の要素になった");
  for (const empty of [[], ["", ""]]) { card.render({ title: empty }); assert.equal(slots.title.hidden, true); }
});

test("記号の入った字も、HTML にせず、そのまま出す", () => {
  const { card, read } = setUp(), text = "<b>a</b> & \"b\"";
  card.render({ title: ["", text], text });
  assert.deepEqual([read().title, read().text], [text, text]);
});

test("置いていない段は、渡さないか空なら何もしない。字を渡すと、何も替えずに例外を出す", () => {
  const { card, read } = setUp(["title", "text"]);
  card.render({ title: "前", text: "前の 2 行目", note: "", detail: null });
  assert.throws(() => card.render({ title: "次", note: "限界" }), /note/);
  assert.throws(() => card.render({ titel: "綴りちがい" }), /titel/);
  assert.deepEqual(read(), { title: "前", text: "前の 2 行目" }, "例外の前に、書き替え始めた");
});

test("画面が段に付けた印は、字を入れ直しても残る", () => {
  const { slots, card } = setUp();
  slots.title.className = "card__title is-cut"; slots.detail.attributes["aria-current"] = "true";
  card.render(FULL);
  assert.equal(slots.title.className, "card__title is-cut");
  assert.deepEqual(slots.detail.attributes, { "aria-current": "true" });
});

test("部品が付ける class は、部品の CSS に在る", () => {
  const read = (end) => readFileSync(new URL(`../../../public/components/card/card.${end}`, import.meta.url), "utf8");
  const names = [...read("js").matchAll(/className = "([^"]+)"/g)].map(([, name]) => name);
  assert.ok(names.length, "class を読めていない（この検査は何も見ていない）");
  for (const name of names) assert.ok(read("css").includes(`.${name}{`), name);
});

// 箱の見た目は、部品の CSS の 1 か所。画面の CSS が、部品の名を選んで上書きし始めていないこと
const PUBLIC = new URL("../../../public/", import.meta.url), CARD_CSS = "components/card/card.css";
const readPublic = (f) => readFileSync(new URL(f, PUBLIC), "utf8").replace(/\/\*[\s\S]*?\*\/|<!--[\s\S]*?-->/g, "");
const listPublic = (end) => readdirSync(PUBLIC, { recursive: true }).filter((f) => f.endsWith(end) && !f.startsWith("vendor/"));

test("画面の CSS は、部品の名（.card）を選ばない", () => {
  assert.match(readPublic(CARD_CSS), /\.card\{/, "部品の CSS を読めていない（この検査は何も見ていない）");
  assert.deepEqual(listPublic(".css").filter((f) => f !== CARD_CSS && /\.card(?![\w-])|\.card(--|__)/.test(readPublic(f))), []);
});

// 角は、あとで 1 か所を替えて試せるように、名で持つ。共通の CSS を読まない画面では、角が無くなる
test("カードの角は、theme.css の --radius-card を使う", () => {
  assert.match(readPublic("pages/theme.css"), /:root\{[^}]*--radius-card:[\d.]+rem;/);
  assert.deepEqual([...readPublic(CARD_CSS).matchAll(/border(?:-\w+)*-radius:\s*([^;}]+)/g)].map((m) => m[1]), ["var(--radius-card)"]);
});

test("カードを使う画面は、theme.css のあと、画面の CSS より先に、card.css を 1 回だけ読む", () => {
  const pages = listPublic(".html").filter((f) => [...readPublic(f).matchAll(/\bclass="([^"]*)"/g)].some(([, names]) => names.split(/\s+/).includes("card")));
  assert.ok(pages.length >= 2, "カードを使う画面を見つけられていない（この検査は何も見ていない）");
  for (const f of pages) {
    const links = [...readPublic(f).matchAll(/<link\b[^>]*\brel="stylesheet"[^>]*\bhref="\.\/([^"]+)"/g)].map((m) => m[1]);
    assert.equal(links.filter((x) => x === CARD_CSS).length, 1, f);
    assert.equal(links[0], "pages/theme.css", `${f}: ${links}`);
    assert.ok(links.indexOf(CARD_CSS) < links.findIndex((x) => x.startsWith("pages/") && x !== "pages/theme.css"), `${f}: ${links}`);
  }
});
