// その地域の公式の記録を選ぶ。口は 2 つ。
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
  //   deep.js も同じ判定を関数の中に持っていて、外から呼べない。
  //   食い違わないことは test/check/era-record.mjs が突き合わせる。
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

  // はじめに出す 1 件。どれを出すかは資料の shown が決めていて、ここでは選ばない。got は static-json.js の 取る() の返り。
  //   ok           その地域の記録が在る（area と record）
  //   absent       資料を読めて、この場所を含む地域が無い
  //   undecided    地域は在るが、はじめに出す 1 件が決まっていない
  //   unreachable  資料を読めなかった
  //
  // 資料は読めたが、中の並びが壊れているとき（areas か records が配列でない）は、壊れ: true を付ける。
  //   下の 選ぶ は、同じときに unreachable を返す。画面で言うことが違うので、そろえていない（どちらにするかは未決）。
  const はじめの1件 = (got, lon, lat) => {
    const 返す = (state, area = null, record = null, 壊れ = false) => ({ state, area, record, 壊れ });
    if (got?.state !== OK) return 返す(UNREACHABLE);
    const areas = got.data?.areas;
    if (!Array.isArray(areas)) return 返す(ABSENT, null, null, true);
    const area = 範囲を引く(areas, lon, lat);
    if (!area) return 返す(ABSENT);
    if (!Array.isArray(area.records)) return 返す(UNDECIDED, area, null, true);
    const record = area.records.find((r) => r.year === area.shown);
    return record ? 返す(OK, area, record) : 返す(UNDECIDED, area);
  };

  // got は static-json.js の 取る() の返り。undefined は「まだ返っていない」、null は「失敗した」。
  //   範囲の外と、年を持たない写真では area が null。
  //   範囲の中で、年代に入る記録が無いときは area を持った absent。どちらも画面は何も出さない。
  const 選ぶ = (got, lon, lat, era) => {
    const 幅 = 年代の幅(era);
    if (!幅) return 無い;
    if (got === undefined) return { ...無い, state: PENDING };
    const areas = got?.state === OK ? got.data?.areas : null;
    if (!Array.isArray(areas)) return { ...無い, state: UNREACHABLE };
    const area = 範囲を引く(areas, lon, lat);
    if (!area) return 無い;
    if (!Array.isArray(area.records)) return { ...無い, state: UNREACHABLE };
    const records = area.records
      .filter((r) => r.year >= 幅.初 && r.year <= 幅.終)
      .sort((a, b) => a.year - b.year);
    return { state: records.length ? OK : ABSENT, area, era, records };
  };

  g.KonjakuEraRecord = { OK, ABSENT, UNREACHABLE, PENDING, UNDECIDED, 範囲を引く, 年代の幅, はじめの1件, 選ぶ };
})(typeof window === "undefined" ? globalThis : window);
