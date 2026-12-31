// 資料を読む部品を、あとから読んで作る口。

import { test } from "node:test";
import assert from "node:assert/strict";
import { loadScript } from "../lib.mjs";

const FILE = "./source/x.js";
// arrivals は、頼むたびに届くか
const setUp = (...arrivals) => {
  const events = [];
  const { KonjakuStatic } = loadScript("source/static-json.js", {
    document: { baseURI: "http://localhost/deep" }, URL, AbortSignal,
    fetch: async (file, { cache }) => {
      events.push(`頼む ${file} ${cache}`);
      if (!arrivals.shift()) throw new TypeError("届かない");
      return new Response("");
    },
    importModule: async (url) => { events.push(`読む ${url}`); return { createRead: (parts) => () => parts }; },
  });
  return { events, createLateSource: KonjakuStatic.createLateSource };
};

test("呼ばれるまで読まない。届いたのを確かめてから読み、渡した物で作る", async () => {
  const { events, createLateSource } = setUp(true), parts = { fetchFile: () => {} };
  const loadRead = createLateSource(FILE, "createRead", parts);
  assert.deepEqual(events, []);
  assert.equal((await loadRead())(), parts);
  assert.deepEqual(events, [`頼む ${FILE} default`, "読む http://localhost/source/x.js"]);
});

test("届かなければ、import せずに投げる。もう 1 度呼べば、控えを使わずに頼み直す", async () => {
  const { events, createLateSource } = setUp(false, true), loadRead = createLateSource(FILE, "createRead", {});
  await assert.rejects(loadRead());
  assert.deepEqual(events, [`頼む ${FILE} default`]);   // import は、1 度届かないと覚えて、頼み直さない
  await loadRead();
  assert.deepEqual(events.slice(1), [`頼む ${FILE} reload`, "読む http://localhost/source/x.js"]);
});
