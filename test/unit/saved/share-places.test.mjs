// 保存した場所を渡す 2 つの道: どちらで渡せるか、渡せないときの言い分け。渡す字と、読み戻し。
import assert from "node:assert/strict";
import { test } from "node:test";
import { gunzipSync } from "node:zlib";
import { createSharePlaces, MAX_LINK_LENGTH } from "../../../public/application/saved/share-places.js";
import { packPlaces, unpackPlaces } from "../../../public/infra/saved/places-text.js";
import { SHARE } from "../../../public/text/answer.js";

const ORIGIN = "https://example.invalid", LONGEST = 12000 - `${ORIGIN}/take#`.length;
// places には、詰めたあとの字の長さを渡す
const create = (answers = []) => {
  const sent = [];
  return { sent, share: createSharePlaces({ origin: ORIGIN, pack: async (length) => "1".repeat(length), deposit: async (payload) => { sent.push(payload.length); return answers.shift(); } }) };
};
const TOO_LARGE = { state: "tooLarge" }, FAILED = { state: "failed" };

test("リンク: 12,000 字までは渡し、1 字でも超えたら渡さない。どこへも送らない", async () => {
  const { share, sent } = create();
  assert.equal(MAX_LINK_LENGTH, 12000);
  const { state, url } = await share.makeLink(LONGEST);
  assert.deepEqual([state, url], ["ok", `${ORIGIN}/take#${"1".repeat(LONGEST)}`]);
  assert.equal(url.length, 12000);
  assert.deepEqual(await share.makeLink(LONGEST + 1), { state: "tooManyForLink" });
  assert.deepEqual(sent, []);
});

test("合言葉: 出せたら、合言葉と使える秒を返す。預けるのは 1 回だけ", async () => {
  const { share, sent } = create([{ state: "issued", code: "ABCD2345", lifetimeSeconds: 300 }]);
  assert.deepEqual(await share.issueCode(LONGEST + 1), { state: "ok", code: "ABCD2345", lifetimeSeconds: 300 });
  assert.deepEqual(sent, [LONGEST + 1]);
});

test("合言葉を出せないとき: リンクも長すぎるなら、使えないリンクを勧めない", async () => {
  const { share, sent } = create([FAILED, FAILED]);
  assert.deepEqual(await share.issueCode(LONGEST), { state: "cannotIssue" });
  assert.deepEqual(await share.issueCode(LONGEST + 1), { state: "codeFailedNoLink" });
  assert.deepEqual(sent, [LONGEST, LONGEST + 1]);
});

test("大きすぎると断られた長さを、いちばん短いもので覚え、リンクと合言葉が同じことを言う", async () => {
  const { share } = create([TOO_LARGE, TOO_LARGE, TOO_LARGE, FAILED, FAILED]);
  assert.deepEqual(await share.issueCode(20001), { state: "tooManyForBoth" });
  assert.deepEqual([(await share.makeLink(20001)).state, (await share.makeLink(20000)).state], ["tooManyForBoth", "tooManyForLink"]);
  await share.issueCode(15000); await share.issueCode(18000);   // あとの長いほうで、覚え直さない
  assert.deepEqual([(await share.makeLink(15000)).state, (await share.makeLink(14999)).state], ["tooManyForBoth", "tooManyForLink"]);
  assert.deepEqual([(await share.issueCode(15000)).state, (await share.issueCode(14999)).state], ["tooManyForBoth", "codeFailedNoLink"]);
  assert.equal((await create().share.makeLink(15000)).state, "tooManyForLink", "別に作った物へ、覚えが移る");
});

test("合言葉: 詰める所や預ける所が投げても、投げずに「出せない」と答える", async (t) => {
  const onIssueError = t.mock.fn(), fail = async () => { throw new Error("壊れた"); };
  const deposit = t.mock.fn(async () => FAILED);
  assert.deepEqual(await createSharePlaces({ origin: ORIGIN, pack: fail, deposit, onIssueError }).issueCode([]), { state: "cannotIssue" });
  assert.equal(deposit.mock.callCount(), 0);
  assert.deepEqual(await createSharePlaces({ origin: ORIGIN, pack: async () => "1", deposit: fail, onIssueError }).issueCode([]), { state: "cannotIssue" });
  assert.deepEqual(onIssueError.mock.calls.map(({ arguments: [error] }) => error.message), ["壊れた", "壊れた"]);
});

test("渡せないときの名は、どれも画面の字に在る", () => {
  for (const state of ["tooManyForLink", "tooManyForBoth", "codeFailedNoLink", "cannotIssue"]) assert.ok(typeof SHARE[state] === "string" && SHARE[state], state);
});

const PLACES = [{ lat: 35.68123, lon: 139.76712, name: "甲の町", ts: 1700000000000 }, { lat: 34.70249, lon: 135.49595, name: "乙の町", ts: 1700000001000 }];
const pick = (places) => places.map(({ lat, lon, name }) => ({ lat, lon, name }));
test("渡す字: 圧縮できてもできなくても、同じ場所に戻る。圧縮したほうが短い", async (t) => {
  const many = Array.from({ length: 50 }, (_, i) => ({ ...PLACES[0], lat: 35 + i / 100 }));
  const packed = await packPlaces(PLACES), packedMany = await packPlaces(many);
  t.after(() => { globalThis.CompressionStream = original; });
  const original = globalThis.CompressionStream; delete globalThis.CompressionStream;
  const raw = await packPlaces(PLACES), rawMany = await packPlaces(many);
  assert.notEqual(packed[0], raw[0], "圧縮したかどうかの印が同じ");
  assert.ok(packedMany.length < rawMany.length / 2, `${packedMany.length} / ${rawMany.length}`);
  for (const text of [packed, raw]) assert.deepEqual(pick(await unpackPlaces(text)), pick(PLACES));
});

test("渡す字: 読めない字は null。0 件とは言わない", async () => {
  const packed = await packPlaces(PLACES);
  for (const text of ["", "9abc", "1***", packed.slice(0, -12)]) assert.equal(await unpackPlaces(text), null, JSON.stringify(text));
});

test("合言葉で預ける字に入るのは、場所・町の名前・土地の区分・保存した時刻だけ。1 件に知らない欄が在っても、混ぜない", async () => {
  const deposited = [], share = createSharePlaces({ origin: ORIGIN, pack: packPlaces, deposit: async (payload) => { deposited.push(payload); return { state: "issued", code: "ABCD2345", lifetimeSeconds: 300 }; } });
  await share.issueCode([{ lat: 35.6717, lon: 139.7965, name: "甲の町", value: "旧水部", at: 1, meiji: "水面", memo: "知らない物", photo: "知らない物" }, { lat: 36.562, lon: 136.6625, name: "乙の町", value: "台地", at: 2, memo: "知らない物" }]);
  assert.equal(deposited.length, 1);
  assert.equal(deposited[0][0], "2");
  // 読み戻す部品は知らない物を捨てるので、使わない
  assert.deepEqual(JSON.parse(gunzipSync(Buffer.from(deposited[0].slice(1), "base64url"))), [[35.6717, 139.7965, "甲の町", "旧水部", 1, "水面"], [36.562, 136.6625, "乙の町", "台地", 2, null]], "預ける物を変えるときは、/privacy の文も直す。");
});
