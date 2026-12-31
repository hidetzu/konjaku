// 静的検査 — 「近く」（災害の碑と、土地の境目）の見分けと字
//
// public/near.js と nearby-words.js を、ブラウザ抜きで実際に動かして確かめる。
//   碑は本物の monument.js と、配っているデータを通す。境目は本物の border.js を通した形を使う。
//   守っているのは 3 つ:
//     読めなかった・まだ返っていない を「無い」と言わない
//     碑があることを、その地点が被災したことにしない
//     言い切れないときに「いちばん近い」と言わない

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT, ok, bad, head, LINE_COMMENT, BLOCK_COMMENT } from "./lib.mjs";
import { loadScript } from "../unit/lib.mjs";

head("「近く」の見分け");

const 読む = (f) => readFileSync(join(ROOT, "public", f), "utf8");
// 器には何も渡さない。DOM・fetch・時計に依っていれば、呼んだところで落ちる。
const { KonjakuNear: N, KonjakuMonument: M, KonjakuNearbyWords: W, KonjakuAnswer: A }
  = loadScript(["domain/point.js", "domain/displacement.js", "domain/bounds.js", "geo.js", "monument.js", "answer.js", "near.js", "walk.js", "nearby-words.js"]);

const 碑 = (distM, id = `m${distM}`) => ({ id, name: `碑${distM}`, disasterName: "高潮<br>(1791年)",
  disasterKind: "高潮", builtYear: 1794, lat: 35, lon: 139, distM });
// 枚数は、読めた・404・読めなかった。
const 枚数 = ([tiles, absent, unread]) => ({ tiles, absent, unread });
const 境 = (m, 枚 = [9, 0, 0]) => ({ ok: true, state: "ok", value: "水部", from: "旧水部", m, 方角: "SE",
  点: { lon: 139, lat: 35 }, evidence: 枚数(枚) });
// readableMeters は、読んだ範囲が、その場所から何 m 先まで在るか。
const 無境 = (why, 枚 = [9, 0, 0], readableMeters = 547) => ({ ok: false, state: "absent", value: null, why, evidence: { ...枚数(枚), readableMeters } });

const 碑たち = {
  在る: [{ state: "ok", items: [碑(23)] }, "ok"],
  "範囲に 1 つも無い": [{ state: "ok", items: [] }, "absent"],
  "表に無い": [{ state: "absent", items: [] }, "absent"],
  読めない: [{ state: "unreachable", items: [] }, "unreachable"],
  失敗: [null, "unreachable"],
  途中: [undefined, "pending"],
  知らない形: [{ state: "ok" }, "unreachable"],
  知らない状態: [{ state: "まだ無い状態", items: [] }, "unreachable"],
};
const 境目たち = {
  在る: [境(50), "ok"],
  "一部のタイルを読めずに在る": [境(50, [8, 0, 1]), "ok"],
  "一部が 404 で在る": [境(50, [8, 1, 0]), "ok"],
  遠い: [無境("遠い"), "absent"],
  "読んだ範囲に無い": [無境("見えない"), "absent"],
  "ちょうど 500m 先まで読めて、無い": [無境("見えない", [9, 0, 0], 500), "absent"],
  "499m 先までしか読めない": [無境("見えない", [9, 0, 0], 499), "unknown"],
  "499m 先までしか読めず、見つけたものは遠い": [無境("遠い", [9, 0, 0], 499), "unknown"],
  "読んだ範囲を言わない": [無境("見えない", [9, 0, 0], null), "unknown"],
  "一部が 404 で、見えない": [無境("見えない", [7, 2, 0]), "unknown"],
  "一部が 404 で、遠い": [無境("遠い", [8, 1, 0]), "unknown"],
  "全部読めたが、足元に区分が無い": [無境("足元が無い"), "unknown"],
  "一部が 404 で、足元が無い": [無境("足元が無い", [1, 8, 0]), "unknown"],
  "9 枚とも配られていない": [無境("足元が無い", [0, 9, 0]), "unknown"],
  "地形の区分が無いと、先に分かっている": [{ ok: false, state: "absent", why: "足元が無い", evidence: { unread: 0 } }, "unknown"],
  "一部を読めずに、見えない": [無境("見えない", [8, 0, 1]), "unreachable"],
  "404 と読めないが混じる": [無境("足元が無い", [1, 7, 1]), "unreachable"],
  "枚数を言わない無い": [{ ok: false, state: "absent", why: "遠い" }, "unreachable"],
  "区分の名前を読めない": [{ ...境(50), value: null }, "unreachable"],
  "足元の名前を読めない": [{ ...境(50), from: null }, "unreachable"],
  読めない: [{ ok: false, state: "unreachable", value: null }, "unreachable"],
  失敗: [null, "unreachable"],
  途中: [undefined, "pending"],
};
// まとめた答えの表。式ではなく、決めたことをそのまま並べる。
const 答え = {
  "ok ok": "ok", "ok absent": "ok", "ok unreachable": "ok", "ok pending": "ok",
  "absent ok": "ok", "absent absent": "absent", "absent unreachable": "unreachable", "absent pending": "pending",
  "unreachable ok": "ok", "unreachable absent": "unreachable", "unreachable unreachable": "unreachable", "unreachable pending": "pending",
  "ok unknown": "ok", "absent unknown": "unknown", "unreachable unknown": "unreachable", "pending unknown": "pending",
  "pending ok": "ok", "pending absent": "pending", "pending unreachable": "pending", "pending pending": "pending",
};
const noMonument = "500m以内に、この資料の碑はありません";
// 一覧の前の字（碑が在る、境目が在る）。
const 前の字 = {
  "true true": "碑があっても、この場所が被災したとは限りません。",
  "true false": "碑があっても、この場所が被災したとは限りません。",
  "false true": "",
  "false false": "",
};

{
  const 違い = [], 通った = new Set();
  let 数 = 0;
  for (const [a, [monument, 碑の]] of Object.entries(碑たち))
    for (const [b, [border, 境の]] of Object.entries(境目たち)) {
      数++;
      const 前 = JSON.stringify([monument, border]);
      const r = N.見分ける({ monument, border }), 出 = W.近く(r), 名 = `碑=${a}・境目=${b}`;
      通った.add(`${碑の} ${境の}`);
      if (r.monument.state !== 碑の || r.border.state !== 境の || r.state !== 答え[`${碑の} ${境の}`])
        違い.push(`${名}: ${r.monument.state}/${r.border.state} → ${r.state}`);
      if (JSON.stringify([monument, border]) !== 前) 違い.push(`${名}: 渡した結果を書き換えている`);
      // 画面の字。何も出さないのは両方とも無いときだけ。読めなかったものは、ほかが在っても言う。
      if ((出 === null) !== (r.state === "absent")) 違い.push(`${名}: 何も出さない条件が違う: ${JSON.stringify(出)}`);
      const v = 出 ?? { 断り: [], 項目: [], 注: null, 知らせ: [], 出典: [], 調べ直す: null, ひとこと: null };
      const 字 = v.知らせ.join("\n");
      // 境目が分からない所では、分かっている碑のことだけを言う。境目には触れない
      const onlyNoMonument = 碑の === "absent" && 境の === "unknown";
      // 言うのは答えの段で 1 回だけ。一覧では繰り返さない
      if ((v.ひとこと === noMonument) !== onlyNoMonument || 字.includes(noMonument)) 違い.push(`${名}: 碑だけが無いことの言い方が違う: ${v.ひとこと} ／ ${字}`);
      if (/ありません/.test(JSON.stringify(v).replaceAll(noMonument, ""))) 違い.push(`${名}: 「無い」と言っている: ${JSON.stringify(v)}`);
      if (境の === "unknown" && /境目/.test(JSON.stringify(v))) 違い.push(`${名}: 分からない境目のことを言っている: ${JSON.stringify(v)}`);
      if (字.includes("災害の碑を、うまく読み込めませんでした") !== (碑の === "unreachable")) 違い.push(`${名}: 碑を読めないことを言っていない`);
      if (字.includes("土地の境目を、うまく読み込めませんでした") !== (境の === "unreachable")) 違い.push(`${名}: 境目を読めないことを言っていない`);
      if (字.includes("調べています") !== [碑の, 境の].includes("pending")) 違い.push(`${名}: 途中であることを言っていない`);
      if (!!v.調べ直す !== [碑の, 境の].includes("unreachable")) 違い.push(`${名}: 調べ直す口の有無が違う`);
      if (v.項目.length !== (碑の === "ok") + (境の === "ok")) 違い.push(`${名}: 項目が ${v.項目.length} 件`);
      if (v.断り.join("｜") !== (前の字[`${碑の === "ok"} ${境の === "ok"}`])) 違い.push(`${名}: 一覧の前の字: ${v.断り.join("｜")}`);
      if (v.注 !== (碑の === "ok" ? "500m以内の碑を、近い順に 3 つまで" : null)) 違い.push(`${名}: 一覧の下の字: ${v.注}`);
      if (!!v.ひとこと !== (!!v.項目.length || onlyNoMonument)) 違い.push(`${名}: ひとことの有無が違う`);
      if (v.出典.some((t) => t.includes("自然災害伝承碑")) !== (碑の === "ok" || onlyNoMonument)) 違い.push(`${名}: 碑の出典の有無が違う`);
      if (境の === "ok" && !v.出典.includes(A.BORDER.出典)) 違い.push(`${名}: 境目の出典が無い`);
    }
  if (通った.size !== 20) 違い.push(`状態の組み合わせを ${通った.size}/20 しか通していない`);
  if (N.見分ける().state !== "pending") 違い.push("何も渡さないのに、途中と言わない");
  違い.length
    ? bad(`「近く」の見分けが違う（${違い.length} 件 / ${数} 通り）: ${違い.slice(0, 3).join(" ／ ")}`)
    : ok(`「近く」は、両方とも無いと確かめたときだけ何も出さず、読めなかったものを黙らない（${数} 通り）`);
}

{
  const 欠け = [];
  const 言う = (monument, border) => W.近く(N.見分ける({ monument, border })).ひとこと ?? "";
  const 在 = (...d) => ({ state: "ok", items: d.map((x) => 碑(x)) });
  for (const [名, m, b, 期待] of [
    ["両方読めた", 在(23, 151), 境(50), "いちばん近い災害の碑は、20m 先"],
    ["境目のほうが近い", 在(151), 境(50), "いちばん近い土地の境目は、南東へ 50m 先"],
    ["碑が無く境目だけ", { state: "ok", items: [] }, 境(50), "いちばん近い土地の境目は、南東へ 50m 先"],
    ["境目は遠い", 在(151), 無境("遠い"), "いちばん近い災害の碑は、150m 先"],
    ["境目は遠く、一部が 404", 在(151), 無境("遠い", [8, 1, 0]), "読めた中で近い災害の碑は、150m 先"],
    ["境目は読んだ範囲に無い", 在(151), 無境("見えない"), "読めた中で近い災害の碑は、150m 先"],
    ["境目を読めない", 在(151), null, "読めた中で近い災害の碑は、150m 先"],
    ["境目が途中", 在(151), undefined, "読めた中で近い災害の碑は、150m 先"],
    ["碑を読めない", null, 境(50), "読めた中で近い土地の境目は、南東へ 50m 先"],
    ["境目のタイルを一部読めない", 在(23), 境(50, [8, 0, 1]), "読めた中で近い災害の碑は、20m 先"],
    ["境目のタイルの一部が 404", 在(23), 境(50, [8, 1, 0]), "いちばん近い災害の碑は、20m 先"],
    ["碑を探した範囲より遠い境目", { state: "ok", items: [] }, 境(580), "読めた中で近い土地の境目は、南東へ 580m 先"],
  ]) if (言う(m, b) !== 期待) 欠け.push(`${名}: 「${言う(m, b)}」`);
  const 並び = N.並べる(N.見分ける({ monument: 在(23, 151, 426), border: 境(50) })).map((x) => x.id).join();
  if (並び !== "m23,border,m151,m426") 欠け.push(`近い順になっていない: ${並び}`);
  欠け.length
    ? bad(`「近く」の並びと言い切り方: ${欠け.join(" ／ ")}`)
    : ok("「近く」は近い順に並び、もっと近いものが在りうるときは「いちばん」と言わない");
}

{
  // 配っている束を、本物の計算に通す。
  const 欠け = [];
  const 頼んだ = [];
  const 取る = async (p) => { 頼んだ.push(p); return { state: "ok", data: JSON.parse(読む(p)) }; };
  const 束 = await M.束を読む(取る);
  const 深川 = N.碑を引く(束, { lon: 139.7996, lat: 35.6719 });
  const r = N.見分ける({ monument: 深川, border: 境(50) });
  if (r.monument.items.length !== 3) 欠け.push(`深川の碑が ${r.monument.items.length} 件`);
  if (深川.items.some((x) => x.distM > N.碑の範囲.radiusM)) 欠け.push("範囲より遠い碑が混じっている");
  const v = W.近く(r), 字 = JSON.stringify(v);
  if (字.includes("<br>")) 欠け.push("災害名の <br> がそのまま出ている");
  if (!字.includes("関東大震災 (1923年9月1日)")) 欠け.push("災害名が出典の字のままでない");
  // 近くに碑が無い豊洲。
  const 豊洲 = N.碑を引く(束, { lon: 139.7967, lat: 35.6553 });
  if (豊洲.state !== "ok" || 豊洲.items.length) 欠け.push("豊洲の前提が変わった（この検査が何も見ていない）");
  if (N.見分ける({ monument: 豊洲, border: 無境("見えない") }).state !== "absent") 欠け.push("0 件を「無い」にしていない");
  const 崩す = (f) => async () => { const d = JSON.parse(読む("data/monument/all.json")); f(d); return { state: "ok", data: d }; };
  for (const [名, 口] of [["取れない", async () => ({ state: "unreachable" })], ["投げた", async () => { throw new Error("x"); }],
    ["名前が 1 つ足りない", 崩す((d) => d.name.pop())], ["位置が数でない", 崩す((d) => { d.lat[9] = "x"; })], ["空", 崩す((d) => { d.count = 0; })]])
    if (N.見分ける({ monument: N.碑を引く(await M.束を読む(口), { lon: 139.7996, lat: 35.6719 }), border: 無境("見えない") }).state !== "unreachable") 欠け.push(`束が「${名}」のとき、「読めない」にならない`);
  if (N.見分ける({ monument: N.碑を引く(undefined, { lon: 139.7996, lat: 35.6719 }), border: 無境("見えない") }).state !== "pending") 欠け.push("束を読んでいるあいだが、途中にならない");
  if (頼んだ.join() !== "./data/monument/all.json") 欠け.push(`束を 1 回だけ読んでいない: ${頼んだ}`);
  if (/被災(した|しています|地)/.test(字.replace(/被災したとは限りません/g, ""))) 欠け.push("碑を被災の証拠として扱っている");
  // 状態の字は、verify.js と同じもの。
  const V = 読む("verify.js");
  if (!V.includes(`const OK = "${N.OK}", ABSENT = "${N.ABSENT}", UNREACHABLE = "${N.UNREACHABLE}";`)) 欠け.push("状態の字が verify.js と違う");
  欠け.length
    ? bad(`「近く」と、配っているデータ: ${欠け.join(" ／ ")}`)
    : ok("「近く」は、配っている碑をいまの計算で引き、出典の字のまま、被災と結びつけずに出す");
}

{
  // 散歩道を足した、画面に出す 1 つ。「ほかは無い」と読める字は、碑も境目も無いと確かめたときだけ。
  const 欠け = [], 目印だけ = W.散歩道の字.目印だけ, 無い = A.MAP.近くに無い;
  const 道 = { ok: { state: "ok", note: "出典" }, absent: { state: "absent" }, unreachable: { state: "unreachable" }, pending: { state: "pending" } };
  let 出た = 0;
  for (const [碑名, [m, 碑の]] of Object.entries(碑たち)) for (const [境名, b, 境の] of [["遠い", 無境("遠い"), "absent"], ["分からない", 無境("足元が無い", [0, 9, 0]), "unknown"], ["在る", 境(50), "ok"], ["読めない", null, "unreachable"], ["途中", undefined, "pending"]])
    for (const [道の, d] of Object.entries(道)) {
      const r = N.見分ける({ monument: m, border: b }), v = W.合わせる(r, d), 名 = `碑 ${碑名}・境目 ${境名}・散歩道 ${道の}`;
      const 両方無い = 碑の === "absent" && 境の === "absent";
      // 境目が分からなくても、散歩道の目印が在れば、在るもののほうを言う
      if ((v?.頭 === 目印だけ) !== (碑の === "absent" && ["absent", "unknown"].includes(境の) && 道の === "ok")) 欠け.push(`${名}: 頭が「${v?.頭}」`);
      if (v?.頭 === 目印だけ) 出た++;
      // 帯が「無い」と言うのは、3 つとも無いと確かめたとき（mode-bar.js は absent のときだけ言う）
      if ((N.まとめる(r.monument.state, r.border.state, 道の) === "absent") !== (両方無い && 道の === "absent")) 欠け.push(`${名}: 「${無い}」の条件が違う`);
      if (JSON.stringify(v ?? "").includes(無い)) 欠け.push(`${名}: 一覧に「${無い}」が出ている`);
      if ([碑の, 境の, 道の].includes("unreachable") && !(v?.知らせ.length && v.調べ直す)) 欠け.push(`${名}: 読めなかったのに、黙っているか、調べ直せない`);
    }
  if (目印だけ !== "この近くに、散歩道の目印があります" || 無い !== "この近くに、災害の碑も土地の境目もありません" || !出た) 欠け.push(`決めた字と違うか、1 度も出ていない: ${目印だけ} ／ ${無い}`);
  // 0m 先と言わない。4.9m までは「すぐそば」、5m からは数
  for (const [m, 期待] of [[0, "いちばん近い災害の碑は、すぐそば"], [4.9, "いちばん近い災害の碑は、すぐそば"], [5, "いちばん近い災害の碑は、10m 先"]]) {
    const 字 = W.近く(N.見分ける({ monument: { state: "ok", items: [碑(m)] }, border: 無境("遠い") })).ひとこと;
    if (字 !== 期待) 欠け.push(`${m}m: ${字}`);
  }
  const 遠 = [430, 0].map((m) => W.散歩道の字.遠い目印({ 名: "木場公園", 方角: "W", m })).join();
  if (遠 !== "いちばん近い目印は、木場公園（西へ 430m）,いちばん近い目印は、木場公園（すぐそば）") 欠け.push(`遠い目印: ${遠}`);
  欠け.length
    ? bad(`「近く」の、散歩道を足した字: ${欠け.slice(0, 4).join(" ／ ")}`)
    : ok("「何も無い」と読める字は、碑も境目も読めて、どちらも無かったときだけ出る。5m 未満は「すぐそば」");
}

{
  // 本物の border につなぐ。地理院の返事だけを差し替え、まわりの 1 枚だけを変える。
  //   返す数の名前が変わると、ここで「読めない」に落ちて分かる。
  const 表 = JSON.parse(読む("data/landform.json")), 区分 = Object.keys(表.codes)[0];
  const 全面 = { features: [{ properties: { code: 区分 }, geometry: { type: "Polygon",
    coordinates: [[[139, 35], [140, 35], [140, 36], [139, 36], [139, 35]]] } }] };
  // statusOf は、何枚目か（1 から）を受けて、その返事の番号を返す
  const openBorder = (statusOf) => {
    const KonjakuStatic = { 取る: async () => ({ state: "ok", data: 表 }), TIMEOUT_MS: 8000 };
    let 本 = 0;
    const { Konjaku } = loadScript(["domain/point.js", "domain/displacement.js", "geo.js", "swale.js", "border.js", "domain/land/landform-keys.js", "domain/land/display-keys.js", "domain/answer.js", "domain/land/landform-table.js", "source/land/gsi-landform.js", "application/land/answer-landform.js", "verify.js"], { KonjakuStatic, AbortSignal, fetch: async () => {
      const status = statusOf(++本);
      return { ok: status === 200, status, json: async () => 全面 };
    } });
    return async () => N.見分ける({ monument: { state: "ok", items: [] }, border: await Konjaku.border({ lon: 139.7967, lat: 35.6553 }) });
  };
  const 出た = [];
  for (const 端 of [200, 404, 500]) 出た.push((await openBorder((n) => (n === 1 ? 端 : 200))()).state);
  出た.join() === "absent,unknown,unreachable"
    ? ok("「近く」は、境目のタイルが全部在って読めたときだけ「無い」とし、1 枚でも 404 なら「分からない」、読めなければ「読めない」にする")
    : bad(`本物の border を通した「近く」（全部読めた・1 枚 404・1 枚 500）: ${出た.join("・")}`);

  // 軽井沢のように 9 枚とも配られていない所。読めない 1 枚が混ざれば「読めない」。もう一度調べて読めたら、その答えに替わる
  const none = await openBorder(() => 404)();
  const ask = openBorder((n) => (n === 9 ? 500 : n < 9 ? 404 : 200)), mixed = await ask(), again = await ask();
  const words = [none, mixed, again].map((r) => W.合わせる(r, { state: "absent" })).map((v) => `${v?.頭}${v?.調べ直す ? "［調べ直す］" : ""}`);
  words.join("｜") === [noMonument, "土地の境目を、うまく読み込めませんでした［調べ直す］", noMonument].join("｜")
    ? ok("詳しい地形の地図が配られていない土地では碑のことだけを言い、1 枚でも読めなければ「読めない」と言って調べ直せる")
    : bad(`地図が無い・混ざる・調べ直した の字: ${words.join("｜")}`);
}

{
  const 欠け = [];
  const 素 = (f) => 読む(f).replace(BLOCK_COMMENT, " ").replace(LINE_COMMENT, "$1");
  for (const f of ["near.js", "walk.js", "nearby-words.js"])
    for (const 禁 of ["document", "fetch(", "setTimeout", "new Date", "Storage", "innerWidth"])
      if (素(f).includes(禁)) 欠け.push(`${f} が ${禁} を触っている`);
  for (const n of ["near-list", "near-marks", "near-height"]) {
    const js = 素(`components/${n}/${n}.js`), css = 素(`components/${n}/${n}.css`);
    for (const 禁 of ["getElementById", "document.query", "fetch(", "location", "innerHTML", "Storage", "Konjaku"])
      if (js.includes(禁)) 欠け.push(`${n}.js が ${禁} を触っている`);
    // 部品は字を持たない。字は渡されたものだけ。near-height は、console の字を許す screen-words.mjs が見る。
    if (n !== "near-height" && (js.match(/"[^"\n]*"|'[^'\n]*'|`[^`\n]*`/g) ?? []).some((x) => /[ぁ-んァ-ヶ一-龠]/.test(x.replace(/\$\{[^}]*\}/g, "")))) 欠け.push(`${n}.js が画面の字を持っている`);
    // 直下の CSS にかかる決まり（色は theme.css・字の段・余白の段）を、部品にも当てる。
    if (/#[0-9a-fA-F]{3,8}\b|rgba?\(/.test(css)) 欠け.push(`${n}.css が色の値を持っている`);
    const 大きさ = [...css.matchAll(/font-size:\s*([^;}]+)/g)].map((m) => m[1]);
    const 間 = [...css.matchAll(/(?<![\w-])gap:\s*([^;}]+)/g)].map((m) => m[1]);
    if (!大きさ.length || (n !== "near-marks" && !間.length)) 欠け.push(`${n}.css を読めていない（この検査が何も見ていない）`);
    if (大きさ.some((x) => !/^var\(--text-/.test(x))) 欠け.push(`${n}.css が字の段の外の値を持っている`);
    if (間.some((x) => x.split(/\s+/).some((y) => !/^var\(--gap-/.test(y)))) 欠け.push(`${n}.css が余白の段の外の値を持っている`);
  }
  // 部品は、最初の答えのあとに near-late.js が読む。画面に書くと、「近く」を使わない人の答えまで遅くなる。
  const 部品 = loadScript("near-late.js").KonjakuNearLate.部品, 画面 = 読む("index.html");
  for (const f of ["bounds.js", "monument.js", "near.js", "walk.js", "nearby-words.js", "near-mode.js", "near-list.js", "near-list.css", "near-marks.js", "near-marks.css", "near-height.js", "near-height.css"])
    if (部品.filter((x) => x.endsWith(`/${f}`)).length !== 1) 欠け.push(`near-late.js が ${f} を 1 回だけ読む形でない`);
  for (const x of 部品) {
    if (!existsSync(join(ROOT, "public", x))) 欠け.push(`near-late.js の ${x} が無い`);
    if (画面.includes(`"${x}"`)) 欠け.push(`index.html が ${x} を先に読んでいる`);
  }
  欠け.length
    ? bad(`「近く」と記録の部品の境界: ${欠け.join(" ／ ")}`)
    : ok("「近く」と記録の部品は、計算が画面と通信を、描く側が字と通信を持たず、地図の画面は最初の答えのあとに読む");
}
