// 保存した場所の控え（public/infra/saved/saved-places.js）。壊れた控え、2 つのタブ、受け取り、元に戻す。

import { test } from "node:test";
import assert from "node:assert/strict";
import * as S from "../../public/infra/saved/saved-places.js";

const URAYASU = { lon: 139.9, lat: 35.65, name: "浦安", at: 1 }, TOYOSU = { lon: 139.79, lat: 35.65, name: "豊洲", at: 2 }, KASUKABE = { lon: 139.75, lat: 35.98, name: "春日部", at: 3 };
const unreadableRows = { name: "座標の無い行" };

// 端末に 1 つの控え。タブは、これを分け合う
const storage = (text) => ({ text, written: 0, getItem() { return this.text; }, setItem(_, v) { this.text = v; this.written++; } });
const content = (s) => JSON.parse(s.text), nameFor = (s) => content(s).map((r) => r.name);
const add = (s, r) => S.update(s, (l) => S.add(l, r)), detach = (s, r) => S.update(s, (l) => S.remove(l, r));

test("壊れた控えは、どの壊れ方でも書き換えず、読めないと返す", () => {
  for (const text of ['[{"lon":139', '{"a":1}', "null", ""]) for (const change of [add, detach]) {
    const s = storage(text), r = change(s, TOYOSU);
    assert.deepEqual([r.ok, r.list, s.text, s.written], [false, null, text, 0], `控えが ${JSON.stringify(text)} のとき`);
  }
});

test("ほかのタブで足した場所は消えず、外した場所は戻らない", () => {
  const s = storage(JSON.stringify([URAYASU]));
  S.load(s);                       // 片方のタブが、古い一覧を手に持つ
  add(s, KASUKABE);                 // もう片方が足す
  add(s, TOYOSU);
  assert.deepEqual(nameFor(s), ["豊洲", "春日部", "浦安"]);
  detach(s, URAYASU);
  add(s, URAYASU); detach(s, KASUKABE);
  assert.deepEqual(nameFor(s), ["浦安", "豊洲"]);
});

test("同じ場所を 2 つのタブで保存しても 2 件にならず、先に保存したほうが残る", () => {
  const s = storage(JSON.stringify([TOYOSU]));
  const r = add(s, { ...TOYOSU, lat: TOYOSU.lat + 0.0001, name: null, at: 9 });   // 11m となり
  assert.ok(r.ok);
  assert.deepEqual(content(s), [TOYOSU]);
});

test("一部の行だけ読めない控えに受け取っても、読めない行が残る", () => {
  for (const before of [[unreadableRows], [URAYASU, unreadableRows]]) {
    const s = storage(JSON.stringify(before));
    let r; assert.ok(S.update(s, (l) => (r = S.merge(l, [TOYOSU])).list).ok);
    assert.equal(r.added, 1);
    assert.deepEqual(content(s), [TOYOSU, ...before]);
  }
});

test("読める行が 1 つも無い控えは、「無い」ではなく「読めない」と返し、足すことはできる", () => {
  const s = storage(JSON.stringify([TOYOSU, unreadableRows]));
  detach(s, TOYOSU);
  const r = S.load(s);
  assert.deepEqual([r.ok, r.canWrite, r.list.length], [false, true, 0]);
  assert.ok(add(s, KASUKABE).ok);
  assert.deepEqual(content(s), [KASUKABE, unreadableRows]);
});

test("外してから元に戻すと、控えの字が 1 字も変わらない", () => {
  const before = JSON.stringify([KASUKABE, { ...TOYOSU, value: "埋立地", meiji: "海", gloss: "説明" }, URAYASU, unreadableRows]);
  for (const i of [0, 1, 2]) {
    const s = storage(before), rec = content(s)[i], next = i < 2 ? content(s)[i + 1] : null;
    detach(s, rec);
    assert.equal(content(s).length, 3);
    S.update(s, (l) => S.putBack(l, rec, next));
    assert.equal(s.text, before);
  }
});

test("外す口は、戻すのに要る控えも返す。戻すと、どの場所でも元の並びになる", () => {
  const list = [KASUKABE, TOYOSU, URAYASU];
  for (const [i, rec] of list.entries()) {
    const taken = S.takeOut(list, rec);
    assert.deepEqual([...taken.list], list.filter((r) => r !== rec));
    assert.deepEqual({ ...taken.undo }, { rec, next: list[i + 1] ?? null });
    assert.deepEqual([...S.putBack(taken.list, taken.undo.rec, taken.undo.next)], list);
  }
});

test("もう無い場所を外しても、一覧は変わらず、戻すものも無い", () => {
  const list = [KASUKABE, URAYASU], taken = S.takeOut(list, TOYOSU);
  assert.equal(taken.list, list);
  assert.equal(taken.undo, null);
});

// 緯度を北へずらした場所。半径 6,378,137m の球では、緯度 1 度が 111,319.49m
const north = (m) => ({ ...TOYOSU, lat: TOYOSU.lat + m / 111319.49, name: `${m}m 北` });
const names = (list) => [...list].map((r) => r.name);

test("足しても、受け取っても、元に戻しても、50m 以内に 2 件は並ばない", () => {
  assert.deepEqual(names(S.add([TOYOSU], north(49))), ["豊洲"]);
  assert.deepEqual(names(S.add([TOYOSU], north(51))), ["51m 北", "豊洲"]);
  assert.deepEqual([49.9, 50.1].map((m) => S.add([TOYOSU], north(m)).length), [1, 2]);
  assert.deepEqual(names(S.merge([TOYOSU], [north(49), north(51), north(60)]).list), ["豊洲", "51m 北"]);   // 受け取った中どうしも見る
  assert.deepEqual(names(S.putBack([north(49)], TOYOSU, null)), ["49m 北"]);   // 外しているあいだに、隣が保存された
});

test("2 件のあいだに立つと、近いほうが選ばれ、外れるのもその 1 件だけ", () => {
  const list = [TOYOSU, north(90)];
  for (const [m, near] of [[42, "豊洲"], [48, "90m 北"]]) for (const order of [list, [...list].reverse()]) {
    const { list: rest, undo } = S.takeOut(order, north(m));
    assert.equal(undo.rec.name, near);
    assert.deepEqual(names(rest), names(order).filter((name) => name !== near));
    assert.deepEqual(names(S.putBack(rest, undo.rec, undo.next)), names(order));
  }
});

test("隣が 30m の控えでも、行の場所で消すと、上の行も下の行も、その行だけが消える", () => {
  const list = [TOYOSU, north(30)];   // いまの画面では作れない並び
  for (const row of list) assert.deepEqual([...S.takeOut(list, row).list], list.filter((r) => r !== row));
});

// 距離の計算は、点でない物に例外を投げる。端末の控えと、受け取った字からは、そこへ届かない
const ODD_VALUES = [undefined, null, "", "139.79", "abc", true, [], {}, 1e308, -1e308, 999, "1e999"];
const oddRows = [null, 3, "行", ...ODD_VALUES.flatMap((lon) => ODD_VALUES.map((lat) => ({ lon, lat, at: 5 })))];
test("おかしい行が混ざった控えでも、止まらず、正しい行を探せて、足せて、外せる", () => {
  for (const row of oddRows) {
    const s = storage(JSON.stringify([row, TOYOSU])), label = JSON.stringify(row);
    assert.equal(S.findAt(S.load(s).list, TOYOSU).name, "豊洲", label);
    assert.equal(add(s, URAYASU).ok, true, label);
    assert.equal(detach(s, TOYOSU).ok, true, label);
    assert.deepEqual(content(s).map((r) => r?.name).filter(Boolean), ["浦安"], label);
    assert.equal(content(s).length, 2, `${label}: おかしい行を消した`);
  }
});

test("おかしい行が混ざった字を受け取っても、止まらず、正しい場所だけを足せる", async () => {
  for (const row of oddRows) {
    const packed = [row && typeof row === "object" ? [row.lat, row.lon, null, null, 5] : row, [35.98, 139.75, "春日部", null, 3]];
    const rows = await S.fromText("1" + Buffer.from(JSON.stringify(packed)).toString("base64url"), null);
    const merged = S.merge([TOYOSU], rows);
    assert.ok(merged.list.some((r) => r.name === "春日部") && merged.list.some((r) => r.name === "豊洲"), JSON.stringify(row));
  }
});

test("保存した名を引く: 在れば名、名が無い・遠い・読めない・置き場に触れないときは null", () => {
  const point = { lon: 139.7967, lat: 35.6553 }, nameFrom = (raw, at = point) => S.createReadSavedName(() => ({ getItem: () => raw }))(at);
  const stored = JSON.stringify([{ ...point, name: "豊洲" }]);
  assert.equal(nameFrom(stored), "豊洲");
  assert.equal(nameFrom(stored, { ...point, lat: 35.7 }), null);
  assert.equal(nameFrom(JSON.stringify([{ ...point, name: null }])), null);
  assert.equal(nameFrom(null), null);
  assert.equal(nameFrom("{"), null);
  assert.equal(S.createReadSavedName(() => { throw new Error("触れない"); })(point), null);
});

test("受け取り: 同じ場所は、古いほうの時刻を残し、こちらに無い欄だけを埋める。在る欄は替えない", () => {
  const received = { ...TOYOSU, name: "受けた名", value: "埋立地", meiji: "海", at: 1 };
  const bare = S.merge([{ lon: TOYOSU.lon, lat: TOYOSU.lat, at: 5 }], [received]);
  assert.deepEqual(bare, { list: [received], added: 0, duplicated: 1 });
  const own = { ...TOYOSU, name: "豊洲", value: "低地", meiji: "田", at: 1 };
  assert.deepEqual(S.merge([{ ...own }], [{ ...received, at: 5 }]).list, [own]);
  assert.equal(S.merge([{ ...TOYOSU, at: undefined }], [received]).list[0].at, 1, "時刻の無い行は、届いた時刻にする");
});

// 時刻の無い行は、いちばん古い物として扱う
const OLDEST = { lon: 139.6, lat: 35.5, name: "時刻なし" };
test("受け取り: 新しい順に並べ、時刻の無い行は最後", () => {
  for (const list of [[OLDEST, URAYASU, KASUKABE], [KASUKABE, URAYASU, OLDEST], [URAYASU, OLDEST, KASUKABE]]) assert.deepEqual(names(S.merge(list, [TOYOSU]).list), ["春日部", "豊洲", "浦安", "時刻なし"]);
});

test("元に戻す: すぐ後ろに在った行も外されていたら、時刻の順の所へ。時刻の無い行は最後へ", () => {
  const gone = { lon: 139.5, lat: 35.4, at: 9 };
  assert.deepEqual(names(S.putBack([KASUKABE, URAYASU], TOYOSU, gone)), ["春日部", "豊洲", "浦安"]);
  assert.deepEqual(names(S.putBack([KASUKABE, OLDEST], TOYOSU, gone)), ["春日部", "豊洲", "時刻なし"]);
  assert.deepEqual(names(S.putBack([KASUKABE, URAYASU], OLDEST, gone)), ["春日部", "浦安", "時刻なし"]);
  // 経度か時刻だけが同じ行を、すぐ後ろに在った行と取り違えない
  for (const other of [{ lon: gone.lon, lat: 36.4, at: 4, name: "ほか" }, { lon: 139.1, lat: 36.4, at: gone.at, name: "ほか" }]) assert.deepEqual(names(S.putBack([other, KASUKABE], TOYOSU, gone)), ["ほか", "春日部", "豊洲"]);
});
