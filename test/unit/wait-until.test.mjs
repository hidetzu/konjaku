// 決まった秒の代わりに画面を見て進む口が、早く進みすぎず、進めないときは最後の値を言うこと。
import { test } from "node:test";
import assert from "node:assert/strict";
import { waitUntil } from "../render/wait-until.mjs";

const readFrom = (values) => { let at = 0; return () => values[Math.min(at++, values.length - 1)]; };
const wait = (values, expected, limit = 40) => waitUntil(readFrom(values), (value) => value === expected, { label: "場所", gap: 1, limit });

test("期待した値で止まったら進み、その値を返す", async () => { assert.equal(await wait([90, 100, 114, 114], 114, 5000), 114); });
test("期待した値を通り過ぎただけでは、進まない", async () => { await assert.rejects(wait([114, 120, 120], 114), /^Error: 場所: 0\.04 秒たっても、期待した値にならない: 120$/); });
test("期待した形のまま動き続けるなら、止まらないと言う", async () => {
  let at = 0;
  await assert.rejects(waitUntil(() => at++, () => true, { label: "場所", gap: 1, limit: 40 }), /場所: 0\.04 秒たっても、止まらない: \d+$/);
});
