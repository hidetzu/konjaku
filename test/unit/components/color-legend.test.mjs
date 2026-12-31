// 色と字を並べる所。要素は作り物を使う。
import { afterEach, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createColorLegend } from "../../../public/components/color-legend/color-legend.js";

const createElement = (tagName) => ({
  tagName, className: "", textContent: "", style: {}, children: [],
  append(...children) { this.children.push(...children); },
  replaceChildren(...children) { this.children = children; },
  set innerHTML(_) { assert.fail("字を HTML として入れた"); },
});
beforeEach(() => { globalThis.document = { createElement }; });
afterEach(() => { delete globalThis.document; });
const read = (el) => el.children.map(({ className, children: [swatch, text] }) => [swatch.style.background, text.textContent, className.includes("--current")]);

test("渡した順に、色と字を並べ、強める行だけを強める。記号の入った字も、そのまま出す", () => {
  const el = createElement("ul");
  createColorLegend(el).render([{ color: "#df830a", label: "台地･段丘（ここ）", isCurrent: true }, { color: "rgb(1,2,3)", label: "<b>&水部 ほか" }]);
  assert.deepEqual(read(el), [["#df830a", "台地･段丘（ここ）", true], ["rgb(1,2,3)", "<b>&水部 ほか", false]]);
});

test("描き直すと、前の行は残らない。ほかの所が入れた物も消す。空なら、何も出さない", () => {
  const el = createElement("ul"), legend = createColorLegend(el);
  legend.render([{ color: "red", label: "一" }, { color: "blue", label: "二" }]);
  el.append(createElement("li"));
  legend.render([{ color: "blue", label: "三" }]);
  assert.deepEqual(read(el), [["blue", "三", false]]);
  legend.render([]);
  assert.deepEqual(el.children, []);
});

test("部品が付ける class は、部品の CSS に在る", () => {
  const css = readFileSync(new URL("../../../public/components/color-legend/color-legend.css", import.meta.url), "utf8"), el = createElement("ul");
  createColorLegend(el).render([{ color: "red", label: "一", isCurrent: true }]);
  const names = [el.children[0], ...el.children[0].children].flatMap(({ className }) => className.split(" ")).filter(Boolean);
  assert.deepEqual(names, ["color-legend__row", "color-legend__row--current", "color-legend__swatch"]);
  for (const name of names) assert.match(css, new RegExp(`\\.${name}(?![\\w-])`));
});
