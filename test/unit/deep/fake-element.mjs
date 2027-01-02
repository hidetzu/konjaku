// くわしく画面の節の検査が使う、偽の要素と、偽の器。

// 子の並びと、押したときの動きだけを持つ、偽の要素
export class FakeElement {
  kids = []; parent = null; hidden = false; textContent = ""; attributes = {}; style = { setProperty(name, value) { this[name] = value; } }; dataset = {}; listeners = {}; found = {}; html = "";
  classes = new Set();
  classList = { toggle() {}, add: (name) => this.classes.add(name), remove: (name) => this.classes.delete(name) };
  get className() { return [...this.classes].join(" "); }
  set className(names) { this.classes = new Set(names.split(" ").filter(Boolean)); }
  get innerHTML() { return this.html; }
  set innerHTML(html) { this.html = html; this.found = {}; this.kids = []; }   // 前の中身は、外れる
  querySelector(selector) { return (this.found[selector] ??= new FakeElement()); }
  insertAdjacentHTML(_at, html) { this.html += html; }
  show(given) { this.given = { ...this.given, ...given }; }
  getContext() { return { drawImage: (...given) => { this.drawn = given; } }; }
  get children() { return this.kids; }
  removeAttribute(name) { delete this.attributes[name]; }
  clear() { this.given = null; }
  setAttribute(name, value) { this.attributes[name] = value; }
  addEventListener(type, listener) { this.listeners[type] = listener; }
  click() { this.listeners.click(); }
  querySelectorAll() { return []; }
  remove() { if (this.parent) this.parent.kids = this.parent.kids.filter((one) => one !== this); this.parent = null; }
  adopt(rows) { for (const row of rows) { row.remove?.(); row.parent = this; } return rows; }
  append(...rows) { this.kids = [...this.kids, ...this.adopt(rows)]; }
  prepend(...rows) { this.kids = [...this.adopt(rows), ...this.kids]; }
  replaceChildren(...rows) { this.kids = this.adopt(rows); }
}
globalThis.matchMedia = () => ({ matches: true });
globalThis.document = { createElement: () => new FakeElement() };
globalThis.getComputedStyle = () => ({ fontSize: "16px" });
globalThis.customElements = { get: () => true };   // 部品は、もう登録してある
/** width は、読み物の幅（px） */
export const createRoot = (width = 0) => { const parts = {}; return { parts, clientWidth: width, ownerDocument: {}, querySelector: (selector) => (parts[selector] ??= new FakeElement()) }; };
export const say = (element, text) => { element.textContent = text; element.hidden = !text; };
