// 受け取った件数を、受け取り画面から保存一覧画面へ渡す。件数の読み方、置いた物が残らないこと、一覧で言う字。
import assert from "node:assert/strict";
import { test } from "node:test";
import { createReceivedMemory, readReceived } from "../../../public/infra/saved/received-memory.js";
import { SAVE } from "../../../public/text/answer.js";

const KEY = "konjaku.received";
const device = (content = {}) => ({ content, getItem: (k) => content[k] ?? null, setItem: (k, v) => { content[k] = v; }, removeItem: (k) => { delete content[k]; } });
const brokenDevice = () => { throw new Error("触れない"); };

test("件数は URL を先に読み、無ければ置き場の字を読む。どちらにも無ければ、何も受け取っていない", () => {
  for (const [search, kept, expected] of [
    ["", null, null], ["?same=3", null, null], ["?lang=ja", null, null],
    ["?added=2&same=1", null, { added: 2, duplicated: 1 }],
    ["", "added=2&same=1", { added: 2, duplicated: 1 }],
    ["?added=5&same=0", "added=2&same=1", { added: 5, duplicated: 0 }],
    ["?added=5", "added=2&same=1", { added: 5, duplicated: 0 }],
    ["?same=9", "added=2&same=1", { added: 2, duplicated: 1 }],
    ["?added=", null, { added: 0, duplicated: 0 }], ["?added=<b>&same=x", null, { added: 0, duplicated: 0 }],
    ["?added=-4&same=-1", null, { added: 0, duplicated: 0 }], ["", "", { added: 0, duplicated: 0 }],
  ]) assert.deepEqual(readReceived(search, kept), expected, `${search}・${kept}`);
});

test("置いた件数は、このタブの決まった鍵に入り、1 度取ると消える。ほかの物には触らない", () => {
  const storage = device({ other: "x" }), memory = createReceivedMemory(() => storage);
  assert.equal(memory.keep({ added: 3, duplicated: 1, list: ["場所"] }), true);
  assert.deepEqual(storage.content, { other: "x", [KEY]: "added=3&same=1" });
  assert.deepEqual(memory.take(""), { added: 3, duplicated: 1 });
  assert.deepEqual(storage.content, { other: "x" });
  assert.equal(memory.take(""), null);
});

test("URL で来たときも、置き場の件数は消す。次に開いたとき、前の知らせを出さない", () => {
  const storage = device({ [KEY]: "added=3&same=1" }), memory = createReceivedMemory(() => storage);
  assert.deepEqual(memory.take("?added=7&same=0"), { added: 7, duplicated: 0 });
  assert.deepEqual(storage.content, {});
});

test("戻れなかったときは、置いた件数を取り下げる", () => {
  const storage = device(), memory = createReceivedMemory(() => storage);
  memory.keep({ added: 1, duplicated: 0 });
  memory.drop();
  assert.deepEqual(storage.content, {});
});

test("置き場に触れない端末でも止まらない。置けなかったと返し、URL の件数は読める", () => {
  const memory = createReceivedMemory(brokenDevice);
  assert.equal(memory.keep({ added: 1, duplicated: 0 }), false);
  assert.doesNotThrow(memory.drop);
  assert.equal(memory.take(""), null);
  assert.deepEqual(memory.take(`?${memory.toQuery({ added: 2, duplicated: 4 })}`), { added: 2, duplicated: 4 });
});

test("一覧で言う字は、足した件数と、もう在った件数で替わる。0 件のときも黙らない", () => {
  for (const [added, duplicated, text] of [[2, 0, "2 件を足しました。"], [2, 1, "2 件を足しました。1 件は、もう保存してありました。"], [0, 3, "3 件とも、もう保存してありました。"], [0, 0, "足すものがありませんでした。"]])
    assert.equal(SAVE.received({ added, duplicated }), text);
});
