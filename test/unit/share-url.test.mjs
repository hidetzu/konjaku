// URL を渡す。端末の共有、だめなら写す。結果の名 4 つと、呼んだ物の順を見る。
import { test } from "node:test";
import assert from "node:assert/strict";
import { shareUrl, copyUrl } from "../../public/application/share-url.js";

const URL_TEXT = "https://example.test/?ll=35.65530,139.79670", fail = (name) => async () => { throw Object.assign(new Error("わざと"), { name }); }, done = async () => {};
// share・copy は、その口がすること。無ければ、口が無い端末
const createDevice = ({ share, copy }) => {
  const calls = [];
  return { calls, ...(share && { share: (data) => { calls.push(["share", data]); return share(); } }), ...(copy && { clipboard: { writeText: (text) => { calls.push(["copy", text]); return copy(); } } }) };
};
const SHARE = ["share", { url: URL_TEXT }], COPY = ["copy", URL_TEXT];   // 渡すのは URL だけ

for (const [name, ports, expected, calls] of [
  ["共有できた。写さない", { share: done, copy: done }, "shared", [SHARE]],
  ["共有を途中でやめた。写さない", { share: fail("AbortError"), copy: done }, "cancelled", [SHARE]],
  ["共有が使えなかった。写す", { share: fail("NotAllowedError"), copy: done }, "copied", [SHARE, COPY]],
  ["共有の口がその場で落ちた。写す", { share: () => { throw new TypeError("わざと"); }, copy: done }, "copied", [SHARE, COPY]],
  ["共有の口が無い。写す", { copy: done }, "copied", [COPY]],
  ["共有も写すのも、使えなかった", { share: fail("NotAllowedError"), copy: fail("NotAllowedError") }, "failed", [SHARE, COPY]],
  ["どちらの口も無い", {}, "failed", []],
]) test(`渡す: ${name}`, async () => {
  const device = createDevice(ports);
  assert.equal(await shareUrl(URL_TEXT, device), expected);
  assert.deepEqual(device.calls, calls);
});

test("押した時に、その場で共有か写しを始める。待ってからだと、ブラウザに断られる", () => {
  for (const [ports, call] of [[{ share: done, copy: done }, SHARE], [{ copy: done }, COPY]]) { const device = createDevice(ports); shareUrl(URL_TEXT, device); assert.deepEqual(device.calls, [call]); }
});

test("写すだけ: 共有の口が在っても使わない", async () => {
  for (const [ports, expected] of [[{ share: done, copy: done }, "copied"], [{ share: done, copy: fail("NotAllowedError") }, "failed"], [{ share: done }, "failed"]]) {
    const device = createDevice(ports);
    assert.equal(await copyUrl(URL_TEXT, device), expected);
    assert.ok(!device.calls.some(([name]) => name === "share"));
  }
});
