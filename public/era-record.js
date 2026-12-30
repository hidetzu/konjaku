// 見ている写真の年代に入る、その地域の公式の記録を選ぶ。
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

  const OK = "ok", ABSENT = "absent", UNREACHABLE = "unreachable", PENDING = "pending";

  // この点を含む範囲。縁は含む。
  //   top.js と deep.js も同じ判定を関数の中に持っていて、外から呼べない。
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

  g.KonjakuEraRecord = { OK, ABSENT, UNREACHABLE, PENDING, 範囲を引く, 年代の幅, 選ぶ };
})(typeof window === "undefined" ? globalThis : window);
