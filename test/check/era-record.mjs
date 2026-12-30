// 静的検査 — 写真の年代に入る、その地域の公式の記録
//
// public/era-record.js と nearby-words.js を、配っている area-record.json と
//   verify.js の年代で動かして確かめる。守っているのは 4 つ:
//     範囲の外と、記録が無い年代では、何も出さない
//     「この地点の記録ではありません」を先に言う
//     年代に入らない記録を混ぜない
//     読めなかったことを「無い」と言わない

import { readFileSync } from "node:fs";
import { createContext, runInContext } from "node:vm";
import { join } from "node:path";
import { ROOT, ok, bad, head, LINE_COMMENT } from "./lib.mjs";

head("写真の年代に入る、公式の記録");

const 読む = (f) => readFileSync(join(ROOT, "public", f), "utf8");
const 器 = createContext({});
for (const f of ["answer.js", "era-record.js", "nearby-words.js"]) runInContext(読む(f), 器);
const { KonjakuEraRecord: R, KonjakuNearbyWords: W } = 器;

const DATA = JSON.parse(読む("data/area-record.json"));
const 読めた = { state: "ok", data: DATA };
// 年代は verify.js の一覧から取る。ここに書き写さない。
const 年代 = [...読む("verify.js").matchAll(/id: "((?:ort_|gazo)\w+)", label: "([^"]+)"/g)].map((m) => ({ id: m[1], label: m[2] }));
const 豊洲 = [139.7967, 35.6553], 浦安 = [139.902, 35.654], 金沢 = [136.6625, 36.5641];

{
  const 欠け = [];
  // 年代ごとに出る年。式で作らず、並べておく。
  const 期待 = {
    豊洲: [豊洲, "東京港一帯", [[1941], [1945, 1950], [1967], [1974, 1977], [], [], []]],
    浦安: [浦安, "浦安一帯", [[], [], [1968], [1975, 1978], [1979, 1980, 1981], [], []]],
  };
  if (年代.length !== 7) 欠け.push(`年代を ${年代.length} 件しか読めていない（この検査が何も見ていない）`);
  for (const [名, [点, 地域, 年]] of Object.entries(期待))
    年代.forEach((era, i) => {
      const r = R.選ぶ(読めた, ...点, era), 出た = r.records.map((x) => x.year).join();
      if (出た !== 年[i].join()) 欠け.push(`${名} ${era.label}: ${出た || "なし"}`);
      if (r.state !== (年[i].length ? "ok" : "absent") || r.area?.label !== 地域) 欠け.push(`${名} ${era.label}: ${r.state}・${r.area?.label}`);
      const v = W.記録(r);
      if (!年[i].length) { if (v !== null) 欠け.push(`${名} ${era.label}: 記録が無いのに何か出す`); return; }
      if (v?.見出し !== `${era.label} 年ごろの、${地域}の公式の記録`) 欠け.push(`${名} ${era.label}: 見出し「${v?.見出し}」`);
      if (!v?.断り[0]?.startsWith("この地点の記録ではありません")) 欠け.push(`${名} ${era.label}: 断りが先に無い`);
      if (!v?.断り[1]?.includes("いつ陸になったかは、この資料からは分かりません")) 欠け.push(`${名} ${era.label}: いつ陸になったか分からないと言っていない`);
      if (!v?.出典?.url.startsWith("https://")) 欠け.push(`${名} ${era.label}: 出典が無い`);
      if (v?.知らせ || v?.項目.length !== 年[i].length) 欠け.push(`${名} ${era.label}: 記録の数か知らせが合わない`);
      // 原典の字のまま
      if (v?.項目.some((x) => !DATA.areas.some((a) => a.records.some((y) => y.text === x.文 && `${y.year}年` === x.年))))
        欠け.push(`${名} ${era.label}: 記録の文が原典と違う`);
    });
  欠け.length
    ? bad(`写真の年代に入る記録が違う: ${欠け.slice(0, 4).join(" ／ ")}`)
    : ok("写真の年代に入る記録だけを、原典の字のまま、断りを先にして出す。無い年代では何も出さない（2 範囲 × 7 年代）");
}

{
  const 欠け = [];
  // 年代の両端は含み、1 年外は含まない。重なる年代なら、両方に出る。
  const 一枚 = (years) => ({ state: "ok", data: { areas: [{ ...DATA.areas[0], records: years.map((year) => ({ year, text: String(year) })) }] } });
  const 年 = (label) => R.選ぶ(一枚([1951, 1950, 1945, 1944]), ...豊洲, { label }).records.map((x) => x.year).join();
  if (年("1945–50") !== "1945,1950") 欠け.push(`両端の扱い: ${年("1945–50")}`);
  if (年("1950–51") !== "1950,1951") 欠け.push(`重なる年代: ${年("1950–51")}`);
  if (年("1946–49") !== "") 欠け.push(`間に無い年代: ${年("1946–49")}`);
  // 年を持たない写真では、何も言わない
  for (const era of [null, undefined, {}, { label: "現在" }, { label: "1950–45" }])
    if (W.記録(R.選ぶ(読めた, ...豊洲, era)) !== null) 欠け.push(`年の無い写真で何か出す: ${JSON.stringify(era)}`);
  // 途中は黙り、読めなかったときは「分かっていない」と言う
  const e = 年代[1];
  if (W.記録(R.選ぶ(undefined, ...豊洲, e)) !== null || R.選ぶ(undefined, ...豊洲, e).state !== "pending") 欠け.push("途中の扱い");
  for (const [名, got] of Object.entries({ 失敗: null, 読めない: { state: "unreachable" }, 形が違う: { state: "ok", data: {} },
    記録の形が違う: { state: "ok", data: { areas: [{ ...DATA.areas[0], records: null }] } } })) {
    const r = R.選ぶ(got, ...豊洲, e), v = W.記録(r);
    if (r.state !== "unreachable" || !v?.知らせ.startsWith("うまく読み込めませんでした。") || !v.知らせ.includes("分かっていません") || !v.調べ直す) 欠け.push(`${名}: ${r.state}`);
  }
  const 前 = JSON.stringify(DATA);
  R.選ぶ(読めた, ...豊洲, e);
  if (JSON.stringify(DATA) !== 前) 欠け.push("渡した資料を書き換えている");
  欠け.length
    ? bad(`記録を選ぶときの端と失敗: ${欠け.join(" ／ ")}`)
    : ok("年代の両端を含み、年の無い写真では黙り、読めなかったことを「無い」と言わない");
}

{
  // 範囲の縁。0.00001 度は約 1m。
  const 欠け = [], 点たち = [];
  for (const a of DATA.areas) {
    const { w, s, e, n } = a.bbox, 中x = (w + e) / 2, 中y = (s + n) / 2, d = 0.00001;
    for (const [x, y, 内] of [[中x, 中y, 1], [w, 中y, 1], [e, 中y, 1], [中x, s, 1], [中x, n, 1], [w, s, 1], [e, n, 1],
      [w - d, 中y, 0], [e + d, 中y, 0], [中x, s - d, 0], [中x, n + d, 0]]) {
      点たち.push([x, y]);
      const r = R.選ぶ(読めた, x, y, 年代[3]);
      if ((r.area?.id === a.id) !== !!内) 欠け.push(`${a.label} ${x},${y}: ${r.area?.id ?? "外"}`);
      if (!内 && W.記録(r) !== null) 欠け.push(`${a.label} の外で何か出す: ${x},${y}`);
    }
  }
  点たち.push(金沢);
  if (W.記録(R.選ぶ(読めた, ...金沢, 年代[1])) !== null) 欠け.push("金沢で何か出す");

  // top.js と deep.js は、同じ判定を関数の中に持っている。同じ点で、同じ答えになること。
  //   この部品の口を使う形に変えたら、突き合わせる式は無くなってよい。
  for (const f of ["top.js", "deep.js"]) {
    const src = 読む(f).replace(LINE_COMMENT, "$1");
    if (!src.includes("area-record.json")) continue;
    const 式 = src.match(/return (b && lon >= b\.w[^;]+);/)?.[1];
    if (!式) { if (!src.includes("KonjakuEraRecord.範囲を引く")) 欠け.push(`${f} の範囲の判定を読めない（突き合わせていない）`); continue; }
    const あちら = new Function("b", "lon", "lat", `return ${式};`);
    for (const [x, y] of 点たち) {
      const 彼 = DATA.areas.find((a) => あちら(a.bbox, x, y))?.id, 我 = R.範囲を引く(DATA.areas, x, y)?.id;
      if (彼 !== 我) 欠け.push(`${f} と範囲の判定が違う: ${x},${y} ${彼}/${我}`);
    }
  }
  欠け.length
    ? bad(`記録を出す範囲: ${欠け.slice(0, 4).join(" ／ ")}`)
    : ok(`記録は範囲の縁までで、外では何も出さない。地図と読み物の判定とも同じ（${点たち.length} 点）`);
}
