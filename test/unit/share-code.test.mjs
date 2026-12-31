import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { classify, remainingSeconds, remember } from "../../public/domain/saved/share-code.js";
import { HANDOFF_CODE_TIMEOUT_MS } from "../../public/infra/static-json.js";
import { SHARE } from "../../public/text/answer.js";

const remainingText = (issued, now) => SHARE.remaining(remainingSeconds(issued, now));
const cache = remember({ word: "ABCD2345", ttlSeconds: 300, pressed: 1000, content: "あ" });

test("合言葉: 使える間で、中身が同じときだけ、もう一度出せる", () => {
  assert.equal(classify(null, "あ", 1000), "none");
  assert.equal(classify(cache, "あ", 1000), "usable");
  assert.equal(classify(cache, "あ", 300999), "usable");
  assert.equal(classify(cache, "あ", 301000), "expired");
  assert.equal(classify(cache, "い", 2000), "changed");
  assert.equal(classify(cache, "い", 301000), "expired");
});

test("合言葉: 残りの時間は、使えるあいだ 0 秒と言わず、1 分を切ったら秒だけ", () => {
  assert.equal(remainingText(cache, 1000), "あと 5 分 0 秒使えます");
  assert.equal(remainingText(cache, 31000), "あと 4 分 30 秒使えます");
  assert.equal(remainingText(cache, 241000), "あと 1 分 0 秒使えます");
  assert.equal(remainingText(cache, 242000), "あと 59 秒使えます");
  assert.equal(remainingText(cache, 300999), "あと 1 秒使えます");
  assert.deepEqual([301000, 999000].map((now) => remainingSeconds(cache, now)), [0, 0], "時間切れのあとは 0");
});

test("合言葉を預けるときも受け取るときも、返事を 20 秒待つ（短くすると、遅い回線で 2 万字が届かない）", () => {
  assert.equal(HANDOFF_CODE_TIMEOUT_MS, 20000);
  const read = (f) => readFileSync(new URL(`../../public/${f}`, import.meta.url), "utf8");
  assert.deepEqual(read("infra/saved/handoff-api.js").match(/AbortSignal\.timeout\([^)]*\)/g), Array(2).fill("AbortSignal.timeout(timeoutMs)"));
  for (const f of ["entries/take-entry.js", "entries/saved-entry.js"]) assert.match(read(f), /createHandoffApi\(\{ timeoutMs: KonjakuStatic\.HANDOFF_CODE_TIMEOUT_MS \}\);/, f);
});
