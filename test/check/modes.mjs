// 静的検査 — 見かた（地図・成り立ち・明治期・写真）が在るかの見分け
//
// public/application/modes.js を、ブラウザ抜きで実際に動かして確かめる。
//   守っているのは 3 つ:
//     読めなかった・まだ返っていない を「無い」と言わない（CLAUDE.md §1）
//     1 つの資料の結果で、ほかの見かたを決めない
//     DOM・通信・時計・画面の字を持たない

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT, ok, bad, head, LINE_COMMENT } from "./lib.mjs";
import { loadScript } from "../unit/lib.mjs";

head("見かたの見分け");

const read = (f) => readFileSync(join(ROOT, "public", f), "utf8");
const src = read("application/modes.js"), VERIFY = read("source/verify.js");

// 器には何も渡さない。DOM・fetch・時計に依っていれば、ここか下の呼び出しで落ちる。
const { KonjakuModes: M } = loadScript(["source/land.js", "application/modes.js"]);   // land.js は、残っている年代の数え方

// 生の読み取りから通すため、land.js の正規化も本物を使う（置き場も通信も渡さない）。
const STATE = { OK: "ok", ABSENT: "absent", UNREACHABLE: "unreachable" };
const meiji = loadScript("source/land.js", { Konjaku: { STATE } }).KonjakuLand.toMeijiAnswer;

const arrange = (r) => `${r.map.state}/${r.land.state}/${r.meiji.state}/${r.photo.state}`;
const yearOf = (state, blank = false, id = "e") => ({ id, state, blank });
const seven = (...s) => ({ state: "x", eras: Array.from({ length: 7 }, (_, i) => yearOf(s[i] ?? s.at(-1), false, `e${i}`)) });

const landformAnswer = {
  "在る": [{ ok: true, state: "ok", value: "旧水部", fine: true }, "ok", null],
  "在る（人工地形だけ読めない）": [{ ok: true, state: "ok", value: "旧水部", artificialUnread: true }, "ok", null],
  "無い": [{ ok: false, state: "absent", value: null, hasMap: false }, "absent"],
  "地図は在るが、この点に区分が無い": [{ ok: false, state: "absent", value: null, hasMap: true }, "ok", "noClass"],
  "印の無い、前の控え": [{ ok: false, state: "absent", value: null }, "absent"],
  "読めない": [{ ok: false, state: "unreachable", value: null }, "unreachable"],
  "失敗": [null, "unreachable"],
  "途中": [undefined, "pending"],
  "読めたと言うのに値が無い": [{ ok: true, state: "ok", value: null }, "unreachable"],
};
const meijiValue = {
  "面の区分": [meiji({ state: "ok", ok: true, value: "田" }), "ok", null],
  "堤防": [meiji({ state: "ok", ok: true, value: "堤防", line: true }), "ok", null],
  "この点に区分が無い": [meiji({ state: "ok", ok: true, value: null, none: true }), "ok", "noClass"],
  "この点の色を読み取れない": [meiji({ state: "ok", ok: false, value: null, unmatched: true }), "ok", "unmatched"],
  "無い": [meiji({ state: "absent", value: "データなし" }), "absent"],
  "読めない": [meiji({ state: "unreachable", value: null }), "unreachable"],
  "失敗": [null, "unreachable"],
  "途中": [undefined, "pending"],
  "知らない訳": [{ kind: "none", reason: "まだ無い訳" }, "unreachable"],
  "知らない種類": [{ kind: "まだ無い種類" }, "unreachable"],
};
const photo = {
  "7 年代とも在る": [seven("ok"), "ok", 7, 0],
  "1 年代だけ在る": [seven("ok", "absent"), "ok", 1, 0],
  "1 年代だけ在り、ほかは読めない": [seven("ok", "unreachable"), "ok", 1, 6],
  "7 年代とも無い": [seven("absent"), "absent", 0, 0],
  "7 年代とも白紙": [{ eras: seven("ok").eras.map((e) => ({ ...e, blank: true })) }, "absent", 0, 0],
  "7 年代とも読めない": [seven("unreachable"), "unreachable", 0, 7],
  "6 年代が無く、1 年代を読めない": [seven("unreachable", "absent"), "unreachable", 0, 1],
  "白紙と、読めない年代だけ": [{ eras: [yearOf("ok", true), yearOf("unreachable")] }, "unreachable", 0, 1],
  "年代の結果が無い": [{ state: "ok" }, "unreachable", 0, 0],
  "年代が 0 件": [{ state: "ok", eras: [] }, "unreachable", 0, 0],
  "失敗": [null, "unreachable", 0, 0],
  "途中": [undefined, "pending", 0, 0],
};

// 全部の組み合わせを通す。1 つの資料が、ほかの見かたの答えを変えないことも、これで見える。
{
  const differences = [];
  let count = 0;
  for (const [a, [landform, ground, groundTranslation]] of Object.entries(landformAnswer))
    for (const [b, [meiji, light, reasonText]] of Object.entries(meijiValue))
      for (const [c, [photos, photoItem, tileCount, unknown]] of Object.entries(photo)) {
        count++;
        const r = M.classify({ landform, meiji, photos });
        const name = `地形=${a}・明治期=${b}・写真=${c}`;
        if (arrange(r) !== `ok/${ground}/${light}/${photoItem}`) differences.push(`${name}: ${arrange(r)}`);
        else if (r.land.reason !== groundTranslation) differences.push(`${name}: 成り立ちの訳が ${r.land.reason}`);
        else if (r.meiji.reason !== reasonText) differences.push(`${name}: 明治期の訳が ${r.meiji.reason}`);
        else if (r.photo.eras.length !== tileCount || r.photo.unread !== unknown)
          differences.push(`${name}: 出せる ${r.photo.eras.length}・読めない ${r.photo.unread}`);
      }
  differences.length
    ? bad(`見かたの見分けが違う（${differences.length}/${count}）: ${differences.slice(0, 3).join(" ／ ")}`)
    : ok(`見かたの見分けは、資料ごとに独立で、読めない・途中を「無い」と言わない（${count} 通り）`);
}

{
  const failures = [];
  // 何も渡さない = 全部これから
  if (arrange(M.classify()) !== "ok/pending/pending/pending") failures.push(`何も渡さないとき ${arrange(M.classify())}`);
  // 古い順のまま、渡された年代そのものを返し、渡したものを書き換えない
  const v = seven("ok", "absent", "ok", "unreachable", "ok"), before = JSON.stringify(v);
  const canShow = M.classify({ photos: v }).photo.eras;
  if (canShow.map((e) => e.id).join() !== "e0,e2,e4,e5,e6" || canShow[0] !== v.eras[0]) failures.push(`年代の並びが変わった: ${canShow.map((e) => e.id)}`);
  if (JSON.stringify(v) !== before) failures.push("渡した結果を書き換えている");
  // 場所を替えても同じ年代。無ければ、残る中でいちばん古いもの
  const selectedRow = (before, listItems = canShow) => M.selectEra(listItems, before)?.id ?? null;
  const selected = [selectedRow("e4"), selectedRow("e1"), selectedRow(null), selectedRow("e4", [])].join();
  if (selected !== "e4,e0,e0,") failures.push(`出す年代の選び方が違う: ${selected}`);
  // 状態の字は verify.js と同じもの
  if (!VERIFY.includes(`const OK = "${M.OK}", ABSENT = "${M.ABSENT}", UNREACHABLE = "${M.UNREACHABLE}";`))
    failures.push("状態の字が verify.js と違う");
  // どの年代も、地図の縮尺（top.js の Z）で出せること。出せない年代が混じると「在るのに出せない」が生まれ、
  //   この見分けでは言い分けられない。
  const Z = read("pages/top.js").includes("const Z = Konjaku.landformTiles.FINE;")
    && Number(read("source/land/gsi-landform.js").match(/\bDETAILED_ZOOM = (\d+)/)?.[1]);
  const zoom = [...VERIFY.matchAll(/id: "(?:ort_|gazo)\w+".*?min: (\d+), max: (\d+)/g)].map((m) => [+m[1], +m[2]]);
  if (!Z || zoom.length !== 7) failures.push(`縮尺を読めていない（この検査が何も見ていない）: Z=${Z}・${zoom.length} 年代`);
  else if (zoom.some(([min, max]) => Z < min || Z > max)) failures.push(`地図の縮尺 ${Z} で出せない年代がある`);
  // 持たないもの（コメントを除いて見る）
  const stripped = src.replace(LINE_COMMENT, "$1");
  for (const forbidden of ["document", "fetch", "setTimeout", "Date", "Storage", "KonjakuAnswer", "innerWidth"])
    if (stripped.includes(forbidden)) failures.push(`modes.js が ${forbidden} を触っている`);
  failures.length
    ? bad(`見かたの見分けの作り: ${failures.join(" ／ ")}`)
    : ok("見かたの見分けは、画面・通信・時計を持たず、渡されたものを変えない");
}
