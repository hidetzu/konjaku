// 使われ方を送る所。
//   いまの画面にも同じことをさせて、送る物、端末に残る物、送るまでに待つ物を比べる。

import { test } from "node:test";
import assert from "node:assert/strict";
import { loadScript } from "../lib.mjs";
import { createRecordUsage } from "../../../public/application/usage/record-usage.js";
import { createVisitStore, createUsageApi } from "../../../public/source/usage/usage-sender.js";

const KEY = "konjaku-visit-v1", at = (time) => Date.parse(`${time}+09:00`), NOON = at("2026-12-30T12:00:00");
const BORDERS = { found: "ok", tooFar: "遠い", outOfView: "見えない", noLandform: "足元が無い", unread: "読めなかった" };

// 作り物の端末。時計は自分では進まず、画面が何かを待とうとしたとき（タイマー、返事）に waits が増える。
//   broken: open は置き場に触れない、blocked は触れるが何も読めない、read は開いたあと読めない、write は置けない
const ID = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;   // 端末が n 番めに作る印
const createDevice = ({ items = {}, broken = null, url = "https://example.test/", referrer = "", now = NOON, reply = () => new Promise(() => {}) } = {}) => {
  const device = { items: new Map(Object.entries(items)), sent: [], now, waits: 0, isOpened: false, ids: 0, url, referrer };
  const wait = () => { device.waits++; };
  device.fetch = (address, options) => {
    device.sent.push({ address, options: { ...options, headers: { ...options.headers } }, waits: device.waits });
    const answer = reply();
    return { then: (...args) => { wait(); return answer.then(...args); }, catch: (...args) => answer.catch(...args) };
  };
  device.wait = wait;
  device.storage = broken === "open" ? undefined : {
    getItem: (key) => { if (broken === "blocked" || (broken === "read" && device.isOpened)) throw new Error("読めない"); device.isOpened = true; return device.items.get(key) ?? null; },
    setItem: (key, value) => { if (broken === "write") throw new Error("置けない"); device.items.set(key, value); },
  };
  device.createId = () => ID(++device.ids);
  return device;
};
const openNow = (device) => {
  const { KonjakuTelemetry } = loadScript(["source/measure/measure.js", "source/measure/measure-send.js"], { URL, setTimeout: device.wait, requestIdleCallback: device.wait, queueMicrotask: device.wait, fetch: device.fetch, localStorage: device.storage, crypto: { randomUUID: device.createId },
    location: { href: device.url }, document: { referrer: device.referrer }, Date: class extends Date { static now() { return device.now; } } });
  return ({ name, page, entryPoint, border }) => { KonjakuTelemetry.track(name, { page, entry: entryPoint, border: BORDERS[border] }); };
};
const openNext = (device) => {
  const recordUsage = createRecordUsage({
    visits: createVisitStore({ openStorage: () => { if (!device.storage) throw new Error("触れない"); return device.storage; }, createId: device.createId }),
    usage: createUsageApi({ fetch: device.fetch }),
    arrival: { from: new URL(device.url).searchParams.get("from"), referrer: device.referrer },
  });
  return (event) => recordUsage(event, device.now);
};
// いまの画面と新しい部品に同じことをさせ、同じだったと確かめてから、新しいほうを返す
const playBoth = (options, play) => {
  const [now, next] = [openNow, openNext].map((open) => {
    const device = createDevice(options), tabs = [open(device)];
    play({ device, record: tabs[0], openTab: () => open(device) });
    return device;
  });
  assert.deepEqual([next.sent, [...next.items], next.waits], [now.sent, [...now.items], now.waits]);
  return next;
};
const bodies = (device) => device.sent.map(({ options }) => JSON.parse(options.body));
const visitIds = (device) => bodies(device).map(({ session_id }) => session_id);
const OPENED = { name: "page_load", page: "map" };

test("送り方: 自分のサーバーへ、画面を離れても届く形で、Referer を付けずに送る", () => {
  const { sent } = playBoth({ url: "https://example.test/?ll=35.6553,139.7967&from=share", referrer: "https://www.google.com/" }, ({ record }) => record({ name: "map_opened", entryPoint: "link" }));
  assert.deepEqual(sent, [{ address: "/api/events", waits: 0, options: { method: "POST", headers: { "Content-Type": "application/json" }, keepalive: true, referrerPolicy: "no-referrer",
    body: `{"event_type":"map_opened","session_id":"${ID(1)}","referrer":"share","entry_point":"link","metadata":null}` } }]);
});

test("送るまでに待つ物: 0。どの 1 件も、呼んだその場で送る。前の返事が来なくても、次を送る", () => {
  const events = [OPENED, { name: "map_opened", entryPoint: "default" }, { name: "save_place" }, { name: "shared" }, ...Object.keys(BORDERS).map((border) => ({ name: "border_judged", border }))];
  for (const broken of [null, "open", "blocked", "read", "write"]) {
    const device = playBoth({ broken }, ({ device: { sent }, record }) => events.forEach((event, i) => { record(event); assert.equal(sent.length, i + 1); }));
    assert.deepEqual(device.sent.map(({ waits }) => waits), events.map(() => 0));
    assert.deepEqual(bodies(device).map((body) => body.event_type), events.map(({ name }) => name));
  }
});

test("一覧に無い 1 件は送らない", () => {
  const device = playBoth({}, ({ record }) => { record({ name: "page_load", page: "豊洲" }); record({ name: "detail_view" }); });
  assert.deepEqual(device.sent, []);
});

test("送れなくても、例外を外へ出さない", async () => {
  for (const reply of [() => Promise.reject(new Error("つながらない")), () => { throw new Error("送れない"); }]) {
    assert.equal(playBoth({ reply }, ({ record }) => { record(OPENED); record(OPENED); }).sent.length, 2);
    await new Promise(setImmediate);   // 受け損ねた失敗が在れば、ここで検査が落ちる
  }
});

test("訪問の印: 日本時間の 0 時で替わる。開いたままでも、別のタブでも、同じ日は同じ印", () => {
  const device = playBoth({ now: at("2026-12-30T00:00:00") }, ({ device: played, record, openTab }) => {
    for (const time of ["2026-12-30T00:00:00", "2026-12-30T08:59:59", "2026-12-30T09:00:00", "2026-12-30T23:59:59.999", "2026-12-31T00:00:00", "2026-12-31T00:00:01"]) { played.now = at(time); record(OPENED); }
    openTab()(OPENED);
  });
  assert.deepEqual(visitIds(device), [1, 1, 1, 1, 2, 2, 2].map(ID));
  assert.deepEqual([...device.items], [[KEY, `{"id":"${ID(2)}","day":"2026-12-31"}`]]);
});

test("訪問の印: 置けない端末でも、同じ日は 1 つの訪問。置き場に触れない端末では、印なしで送る", () => {
  const play = ({ device, record }) => { record(OPENED); record(OPENED); device.now = at("2026-12-31T00:00:00"); record(OPENED); record(OPENED); };
  assert.deepEqual(visitIds(playBoth({ broken: "write" }, play)), [1, 1, 2, 2].map(ID));
  for (const broken of ["open", "blocked"]) assert.deepEqual(visitIds(playBoth({ broken }, play)), [null, null, null, null]);
  playBoth({ broken: "read" }, play);   // 答えは決めない。いまと同じことだけを見る
});

const TODAY = "2026-12-30", GOOD = "3f2b8c1e-9d47-4a6b-8e05-7c1d2f3a4b5c", mark = (id, day = TODAY) => JSON.stringify({ id, day });
const BROKEN = {
  "置いていない": null, "空の字": "", "JSON でない": "{", "null": "null", "数": "5", "並び": "[]", "字だけ": JSON.stringify(GOOD),
  "印が無い": JSON.stringify({ day: TODAY }), "印が空": mark(""), "印が数": mark(5), "印が物": mark({}),
  "短い字": mark("abc"), "場所の名": mark("豊洲"), "座標の字": mark("35.65528,139.79671"), "とても長い字": mark("a".repeat(2000)),
  "区切りが無い": mark(GOOD.replaceAll("-", "")), "1 字足りない": mark(GOOD.slice(1)), "前に字": mark(`x${GOOD}`), "後ろに字": mark(`${GOOD}0`),
  "後ろに改行": mark(`${GOOD}\n`), "16 進でない字": mark(GOOD.replace("3f", "zz")), "大きい字": mark(GOOD.toUpperCase()), "前の日の印": mark(GOOD, "2026-12-29"),
};
const recordTwice = ({ record }) => { record(OPENED); record(OPENED); };

test("訪問の印: 形の合う今日の印は、そのまま使い、書き直さない", () => {
  const device = playBoth({ items: { [KEY]: mark(GOOD) } }, recordTwice);
  assert.deepEqual([visitIds(device), device.items.get(KEY)], [[GOOD, GOOD], mark(GOOD)]);
});

for (const [name, stored] of Object.entries(BROKEN)) test(`訪問の印: 使えない印は送らず、1 つだけ作り直して使う: ${name}`, () => {
  const items = stored === null ? {} : { [KEY]: stored }, device = playBoth({ items }, recordTwice);
  assert.deepEqual([visitIds(device), device.items.get(KEY)], [[ID(1), ID(1)], mark(ID(1))]);
  const unwritable = playBoth({ items, broken: "write" }, recordTwice);
  assert.deepEqual([visitIds(unwritable), unwritable.items.get(KEY) ?? null], [[ID(1), ID(1)], stored], "置き場に書けないとき");
});

// 右は手で書いた答え
const FROM = { "app-village": "app-village", tsukutta: "tsukutta.app", "tsukutta.app": "tsukutta.app", share: "share", SHARE: "share", note: "other", "": "direct" };
test("どこから来たか: ?from= の字ごとに、決めた名で送る。物に元から在る名は、知らない名として数える", () => {
  const names = Object.getOwnPropertyNames(Object.prototype), sources = (url, referrer) => bodies(playBoth({ url, referrer }, ({ record }) => record(OPENED))).map((body) => body.referrer);
  assert.ok(names.includes("constructor") && names.includes("__proto__"));
  for (const [from, expected] of Object.entries(FROM)) assert.deepEqual(sources(`https://example.test/?from=${from}`), [expected], from);
  for (const from of names) for (const [referrer, expected] of [["", "other"], ["https://www.google.com/", "search"]])
    assert.deepEqual(sources(`https://example.test/?from=${from}`, referrer), [expected], `${from}、来た相手「${referrer}」`);
});

test("訪問の印: 画面を開いたあとで、別のタブが置いた印に合わせる。自分が置けなかった印より、端末に在る物が先", () => {
  for (const broken of [null, "write"]) {
    const device = playBoth({ broken }, ({ device: played, record }) => { record(OPENED); played.items.set(KEY, `{"id":"${ID(9)}","day":"2026-12-30"}`); record(OPENED); });
    assert.deepEqual(visitIds(device), [ID(1), ID(9)]);
  }
});
