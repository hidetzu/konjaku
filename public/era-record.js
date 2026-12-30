// その地域の公式の記録を選ぶ。口は 3 つ。
//   地域を引く   この場所を含む地域の、記録の全部（読み物の年表）
//   はじめの1件   場所だけで決まる 1 件（地図の「この周辺の記録」）
//   選ぶ         見ている写真の年代に入るもの
//
// 記録は data/area-record.json（2 範囲・17 件）。原典に座標は無く、地点の記録ではない。
//   言えるのは「この周辺について、こういう記録がある」まで。いつ陸になったかは言えない。
//
// DOM・通信・画面の字は持たない（字は nearby-words.js）。
//
// 環境:
//   ブラウザ  <script src="./era-record.js"></script> → globalThis.KonjakuEraRecord
//   Node      await import("../public/era-record.js") → globalThis.KonjakuEraRecord
(function (g) {
  "use strict";

  const OK = "ok", ABSENT = "absent", UNREACHABLE = "unreachable", PENDING = "pending", UNDECIDED = "undecided";

  // この点を含む範囲。縁は含む。
  const 範囲を引く = (areas, lon, lat) => areas.find(({ bbox: b }) =>
    b && lon >= b.w && lon <= b.e && lat >= b.s && lat <= b.n) ?? null;

  // 年代の名前（"1936–42"）から、初めと終わりの年を読む。年代の定義は verify.js の ERAS だけが持つ。
  //   年を持たないもの（「現在」）は null。
  const 年代の幅 = (era) => {
    const m = /^(\d{4})[–-](\d{2})$/.exec(era?.label ?? "");
    if (!m) return null;
    const 初 = Number(m[1]), 終 = Number(m[1].slice(0, 2) + m[2]);
    return 終 >= 初 ? { 初, 終 } : null;
  };

  const 無い = { state: ABSENT, area: null, era: null, records: [] };

  // この点を含む地域の資料。got は static-json.js の 取る() の返り。
  //   ok           地域が在る（area）
  //   absent       資料を読めて、この場所を含む地域が無い
  //   unreachable  資料を読めなかったか、壊れている。黙ると、記録の無い場所と見分けられない
  //     範囲の無い地域が 1 つでも在れば、どこの記録か分からないので、どの場所でも unreachable。
  //     出典の無い地域は、記録を確かめようがないので、その地域だけ unreachable。
  const 並びか = (v) => Array.isArray(v) && v.every(Boolean);
  const 範囲か = (b) => !!b && [b.w, b.s, b.e, b.n].every(Number.isFinite);
  const 地域を引く = (got, lon, lat) => {
    const areas = got?.state === OK ? got.data?.areas : null;
    if (!並びか(areas) || !areas.every((a) => 範囲か(a.bbox))) return { state: UNREACHABLE, area: null };
    const area = 範囲を引く(areas, lon, lat);
    if (!area) return { state: ABSENT, area: null };
    if (!並びか(area.records) || !area.source?.name || !area.source.url) return { state: UNREACHABLE, area: null };
    return { state: OK, area };
  };

  // はじめに出す 1 件。どれを出すかは資料の shown が決めていて、ここでは選ばない。
  //   返すものは 地域を引く と同じで、record が付く。地域は在るが 1 件が決まっていないときは undecided。
  const はじめの1件 = (got, lon, lat) => {
    const { state, area } = 地域を引く(got, lon, lat);
    if (state !== OK) return { state, area, record: null };
    const record = area.records.find((r) => r.year === area.shown) ?? null;
    return { state: record ? OK : UNDECIDED, area, record };
  };

  // got は static-json.js の 取る() の返り。undefined は「まだ返っていない」、null は「失敗した」。
  //   範囲の外と、年を持たない写真では area が null。
  //   範囲の中で、年代に入る記録が無いときは area を持った absent。どちらも画面は何も出さない。
  const 選ぶ = (got, lon, lat, era) => {
    const 幅 = 年代の幅(era);
    if (!幅) return 無い;
    if (got === undefined) return { ...無い, state: PENDING };
    const { state, area } = 地域を引く(got, lon, lat);
    if (state !== OK) return { ...無い, state };
    const records = area.records
      .filter((r) => r.year >= 幅.初 && r.year <= 幅.終)
      .sort((a, b) => a.year - b.year);
    return { state: records.length ? OK : ABSENT, area, era, records };
  };

  g.KonjakuEraRecord = { OK, ABSENT, UNREACHABLE, PENDING, UNDECIDED, 範囲を引く, 年代の幅, 地域を引く, はじめの1件, 選ぶ };
})(typeof window === "undefined" ? globalThis : window);
