// 静的検査 — 散歩道（データの形、出典、計算、取り込みの道具）
//
// 外へは出ない。道具は、ここで作った小さなタイルと偽の fetch で動かす。
import { readFileSync, readdirSync, mkdtempSync, rmSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ROOT, ok, bad, head, HEAD_COMMENT } from "./lib.mjs";
import "../../public/words.js";
import "../../public/monument.js";
import "../../public/answer.js";
import "../../public/walk.js";
import { ARCHIVE, README, 一文, compare, diff, gather, makeGet, tileId } from "../../scripts/walk-landmarks.mjs";

head("散歩道");

const W = globalThis.KonjakuWalk, 距離 = globalThis.KonjakuMonument.距離;
const 読む = (...p) => readFileSync(join(ROOT, ...p), "utf8");
const 判定 = (何, 欠け) => 欠け.length ? bad(`${何}: ${欠け.join(" ／ ")}`) : ok(何);
const D = JSON.parse(読む("public", "data", "walk.json"));
const 全部 = D.walks.flatMap((w) => w.stops.map((s) => ({ ...s, 道: w.name })));
const 碑 = new Map();
{
  const d = join(ROOT, "public", "data", "monument", "8");
  for (const f of readdirSync(d, { recursive: true })) if (/[/\\]\d+\.json$/.test(f))
    for (const m of JSON.parse(readFileSync(join(d, f), "utf8")).items) 碑.set(m.id, m);
}

{ // データの形。知らない項目を許さないので、土地の答えや碑の文を写すと落ちる
  const 欠け = [];
  const 余り = (o, 許す, 名) => { for (const k of Object.keys(o)) if (!許す.includes(k)) 欠け.push(`${名} に知らない項目 ${k}`); };
  余り(D, ["note", "source", "fetched", "walks"], "全体");
  if (D.walks.map((w) => w.name).join() !== "深川,金沢") 欠け.push(`道が深川と金沢の 2 本でない: ${D.walks.map((w) => w.name)}`);
  for (const w of D.walks) 余り(w, ["id", "name", "stops"], w.name);
  if (!全部.length || !碑.size) 欠け.push("目印か碑が 1 つも読めない（この検査が何も見ていない）");
  for (const s of 全部) {
    const 名 = `${s.道} ${s.n} ${s.name}`;
    余り(s, ["n", "name", "code", "lat", "lon", "fix", "anno", "one", "道"], 名);
    if (!Number.isInteger(s.code)) 欠け.push(`${名} に注記の種類が無い`);
    if (!!s.fix !== !!s.anno) 欠け.push(`${名} は、直した理由と注記の位置が片方しか無い`);
    if (s.fix && !/国土地理院の空中写真/.test(s.fix)) 欠け.push(`${名} が、空中写真のほかを見て直されている`);
    if (s.anno && 距離(s.lat, s.lon, s.anno.lat, s.anno.lon) > 300) 欠け.push(`${名} が、注記から 300m より離れた`);
    if (!s.one) continue;
    余り(s.one, s.one.from === "monument" ? ["from", "id"] : ["from"], `${名} のならでは`);
    if (s.one.from === "monument") {
      const m = 碑.get(s.one.id);
      if (!m) 欠け.push(`${名} の碑 ${s.one.id} が、配っている碑のデータに無い`);
      else if (距離(s.lat, s.lon, m.lat, m.lon) > W.碑まで) 欠け.push(`${名} の碑が ${W.碑まで}m より遠い`);
    } else if (s.one.from !== "border") 欠け.push(`${名} のならではの出どころが分からない: ${s.one.from}`);
  }
  判定(`散歩道のデータは ${D.walks.length} 本・${全部.length} か所で、形が決まりどおり（土地の答えも碑の文も写していない）`, 欠け);
}

{ // 出典。3 か所のどれが抜けても落ちる
  const 欠け = [], 名 = "国土地理院最適化ベクトルタイル";
  const 行 = 読む("LICENSES.md").split("\n").find((l) => l.startsWith("| `data/walk.json`")) ?? "";
  const 渡す = W.中身(D.walks[0], 2, { note: D.note }).出典;
  for (const [所, 字] of [["LICENSES.md の表", 行], ["データの note", D.note], ["画面に渡す中身", 渡す]]) {
    if (!字.includes(名)) 欠け.push(`${所}に「${名}」が無い`);
    if (!字.includes(D.fetched)) 欠け.push(`${所}に、取った日 ${D.fetched} が無い`);
    if (!/今昔が選/.test(字) || !/直し/.test(字)) 欠け.push(`${所}に、加工したことと加工した人が無い`);
  }
  // 見えていることは、実描画が見る
  if (!/書く\(出典, s\.出典\)/.test(読む("public", "walk-view.js").replace(HEAD_COMMENT, " "))) 欠け.push("部品が、出典を描いていない");
  判定("散歩道の出典は、LICENSES.md・データの note・画面の 3 か所にある", 欠け);
}

{ // SPEC の数
  const m = 読む("docs", "SPEC.md").match(/`data\/walk\.json` の \*\*(\d+) 本・(\d+) か所\*\*/);
  m && +m[1] === D.walks.length && +m[2] === 全部.length ? ok("SPEC の散歩道の数は、データと同じ")
    : bad(`SPEC の散歩道の数が、データ（${D.walks.length} 本・${全部.length} か所）と違う`);
}

{ // 計算
  const 欠け = [], 見る = (c, t) => { if (!c) 欠け.push(t); };
  const 読めた = await W.読む(async (p) => (p === W.置き場 ? { state: "ok", data: D } : null));
  見る(読めた.state === "ok" && 読めた.walks.length === 2, "読めたデータを読めない");
  const 壊れ = (f) => async () => { const c = structuredClone(D); f(c); return { state: "ok", data: c }; };
  for (const [何, 取る] of [["つながらない", async () => ({ state: "unreachable" })], ["投げた", async () => { throw 1; }],
    ["空の道", 壊れ((c) => { c.walks = []; })], ["番号の抜け", 壊れ((c) => { c.walks[0].stops.splice(2, 1); })],
    ["出典なし", 壊れ((c) => { delete c.note; })]])
    見る((await W.読む(取る)).state === "unreachable", `${何}のとき、読めなかったと返さない`);

  const [深, 金] = D.walks, 近 = (la, lo) => W.近くの道(D.walks, la, lo);
  見る(近(35.6718, 139.7996)?.walk === 深 && 近(35.6718, 139.7996).n === 7, "富岡の近くが深川の 7 番にならない");
  見る(近(36.57, 136.655)?.walk === 金, "金沢の町なかが金沢にならない");
  見る(近(35.6337, 139.7898) === null, "お台場で道を出している");
  // 2 番と 3 番のまんなか。どの目印からも 300m 以上ある。目印ではなく点線から測っていること
  const [p, q] = 深.stops.slice(1, 3), 間 = 近((p.lat + q.lat) / 2, (p.lon + q.lon) / 2);
  見る(間 && 間.m < 10, `点線の上なのに ${間?.m}m`);

  // 先に持っている道の範囲。データから出し直したものと同じで、近くの道 が在る所を取りこぼさない
  for (const w of D.walks) {
    const la = w.stops.map((s) => s.lat), lo = w.stops.map((s) => s.lon), 下 = (v) => Math.floor(v * 1e4) / 1e4, 上 = (v) => Math.ceil(v * 1e4) / 1e4;
    const 正 = [下(Math.min(...la)), 下(Math.min(...lo)), 上(Math.max(...la)), 上(Math.max(...lo))];
    見る(W.範囲[w.id]?.join() === 正.join(), `walk.js の範囲が walk.json とずれた: ${w.id} は [${正.join(", ")}]`);
    for (let a = 正[0] - .012; a < 正[2] + .012; a += .001) for (let b = 正[1] - .014; b < 正[3] + .014; b += .001)
      if (近(a, b) && !W.範囲の近く(a, b)) { 見る(false, `道の近くなのに、範囲の外と言う: ${a},${b}`); a = b = Infinity; }
  }
  見る(Object.keys(W.範囲).length === D.walks.length, "walk.js の範囲に、データに無い道がある");
  見る(!W.範囲の近く(35.6337, 139.7898), "お台場を、範囲の近くと言う");
  const 読 = { state: "ok", walks: D.walks }, 落 = { state: "unreachable" }, 口 = (...a) => W.入口(...a)?.字 ?? null;
  見る(口(読, 35.6718, 139.7996) === "深川の散歩道" && 口(読, 35.6337, 139.7898) === null && 口(null, 35.6718, 139.7996) === null
    && 口(落, 35.6718, 139.7996) === W.字.読めない && 口(落, 35.6337, 139.7898) === null
    && 口(読, 0, 0, { 開いた道: 深 }) === W.字.閉じる && 口(読, 35.6718, 139.7996, { 開いた道: 深, 選択: 3 }) === null, "帯の上の 1 行の出し分けが違う");

  const c = W.中身(深, 1), 終 = W.中身(深, 8);
  見る(c.次.字 === "次は 回向院　約 600m →" && c.順番 === "点線は順番です", `決めた字と違う: ${c.次.字}`);
  // はじめから見せるのは、答えと、ならではと、碑の断りだけ。ほかの断りと出典は「もう少し」
  const 分 = W.中身(深, 2, { 答え: { label: "い", head: "ろ", sub: "は", 断り: "に" }, ならでは: { 文: "ほ", 断り: "へ", 続き: ["と"] } });
  見る(Object.values(分.はじめ).join("") === "いろほへ" && 分.もう少し.行.join("") === "はにと", `分け方が違う: ${JSON.stringify([分.はじめ, 分.もう少し])}`);
  見る(W.中身(深, null) === null && W.印(深, null, () => [0, 0]).目印.length === 8, "番号を選んでいないとき、道まで消える");
  見る(c.前 === null && 終.次.n === 1 && W.中身(深, 9) === null, "端の扱いが違う");

  const 手元 = async (p) => ({ state: "ok", data: JSON.parse(読む("public", p.replace("./", ""))) });
  for (const s of 全部.filter((s) => s.one?.from === "monument")) {
    const r = await W.ならでは(s, { 取る: 手元 }), m = 碑.get(s.one.id);
    見る(r?.文.includes(m.name) && r.文.includes(m.disasterName.split("<br>")[0]) && !/<br>/.test(r.文)
      && /^碑があるからといって、ここが被災したとは限りません。$/.test(r.断り) && /自然災害伝承碑/.test(r.続き), `${s.name} の碑の行が違う: ${r?.文}`);
  }
  const 落ちる = async () => ({ state: "unreachable" });
  見る((await W.ならでは(深.stops[1], { 取る: 落ちる }))?.文 === W.字.碑が読めない, "碑が読めないとき、そう言わない");
  見る(await W.ならでは(深.stops[0], { 取る: 落ちる }) === null, "言えない目印で、何か言っている");
  const 境 = async (b) => (await W.ならでは(金.stops[0], { 境目: async () => b }))?.文 ?? null;
  const 在る = { ok: true, state: "ok", value: "低地", 方角: "北", m: 250 };
  見る(await 境(在る) === globalThis.KonjakuAnswer.BORDER.一行("北", "250m", "低地"), "境目の行が、いまの画面の字と違う");
  見る(await 境({ ...在る, m: 4 }) === null && await 境({ ok: false, state: "absent" }) === null, "0m の境目か、無い境目を出している");
  見る(await 境({ ok: false, state: "unreachable" }) === W.字.境目が読めない, "境目が読めないとき、そう言わない");
  判定("散歩道の計算（読めないとき、道の近く、次まで、ならでは）", 欠け);
}

{ // 取り込みの道具。小さな PMTiles を 1 枚ぶん作り、偽の fetch で読ませる
  const 欠け = [], 見る = (c, t) => { if (!c) 欠け.push(t); };
  const v = (n) => { const a = []; while (n > 127) { a.push(n % 128 + 128); n = Math.floor(n / 128); } return Buffer.from([...a, n]); };
  const 欄 = (n, b) => Buffer.concat([v(n * 8 + 2), v(b.length), b]);
  // 番号の決まりは PMTiles の仕様書の例
  見る([[0, 0, 0, 0], [1, 0, 0, 1], [1, 0, 1, 2], [1, 1, 1, 3], [1, 1, 0, 4], [2, 0, 0, 5]]
    .every(([z, x, y, id]) => tileId(z, x, y) === id), "タイルの番号が仕様と違う");
  const [X, Y] = [29108, 12903];
  const 点 = 欄(2, Buffer.concat([欄(2, Buffer.from([0, 0, 1, 1])), v(24), v(1),
    欄(4, Buffer.concat([v(9), v(1024 * 2), v(2048 * 2)]))]));
  const 層 = (名) => 欄(3, Buffer.concat([欄(1, Buffer.from(名)), 点, 欄(3, Buffer.from("vt_text")), 欄(3, Buffer.from("vt_code")),
    欄(4, 欄(1, Buffer.from("試し寺"))), 欄(4, Buffer.concat([v(40), v(662)])), v(40), v(4096)]));
  const 絵 = gzipSync(Buffer.concat([層("Road"), 層("Anno")]));
  const 目次 = gzipSync(Buffer.concat([v(1), v(tileId(15, X, Y)), v(1), v(絵.length), v(1)]));
  const 頭 = Buffer.alloc(127); 頭.write("PMTiles"); 頭[7] = 3; 頭[97] = 頭[98] = 2;
  for (const [o, n] of [[8, 127], [16, 目次.length], [40, 0], [56, 20000]]) 頭.writeBigUInt64LE(BigInt(n), o);
  const 書庫 = Buffer.concat([頭, 目次, Buffer.alloc(20000 - 127 - 目次.length), 絵]);
  // タイルの左から 1/4、上から 1/2 の点
  const 経 = (X + .25) / 2 ** 15 * 360 - 180;
  const 緯 = Math.atan(Math.sinh(Math.PI * (1 - 2 * (Y + .5) / 2 ** 15))) * 180 / Math.PI;
  const stop = { n: 1, name: "試し寺", code: 662, lat: 緯, lon: 経 };
  const 試す = async (変え = {}) => {
    const cache = mkdtempSync(join(tmpdir(), "walk-check-")), 出た = [];
    let 中 = 0, 重なり = 0, 前 = 0, 最短 = Infinity;
    const f = async (url, { headers }) => {
      出た.push(`${url} ${headers.range ?? ""}`); 重なり = Math.max(重なり, ++中);
      if (前) 最短 = Math.min(最短, Date.now() - 前);
      await new Promise((r) => setTimeout(r, 5)); 中--; 前 = Date.now();
      if (url === README) return new Response(変え.文 ?? `x${一文}が、x`);
      if (url !== ARCHIVE) throw new Error("知らない相手");
      const [a, b] = headers.range.match(/\d+/g).map(Number);
      return new Response(書庫.subarray(a, b + 1), { status: 変え.断る && a ? 403 : 206, headers: { etag: 変え.入替 ? String(出た.length) : "1" } });
    };
    try {
      const 道 = [{ id: "t", stops: [stop] }];
      const annos = await gather(道, makeGet({ cache, fetch: f, wait: 30 }).get);
      const 一回め = 出た.length;
      await gather(道, makeGet({ cache, fetch: f, offline: true }).get);
      return { annos, 出た, 控えで済んだ: 出た.length === 一回め, 重なり, 最短 };
    } catch (e) { return { e: e.message, 出た }; } finally { rmSync(cache, { recursive: true }); }
  };
  const r = await 試す(), a = r.annos?.[0];
  見る(r.annos?.length === 1 && a.text === "試し寺" && a.code === 662 && 距離(緯, 経, a.lat, a.lon) < .2,
    `注記を読めない: ${r.e ?? JSON.stringify(r.annos)}`);
  見る(r.控えで済んだ && new Set(r.出た).size === r.出た?.length, "同じものを 2 回取りに行った");
  見る(r.重なり === 1 && r.最短 >= 25, `1 度に 1 つ・間をあける、になっていない: ${r.重なり} 本・${r.最短}ms`);
  const 文 = await 試す({ 文: "基本測量成果です" });
  見る(/もう一度確かめる/.test(文.e ?? "") && 文.出た.length === 1, "readme の文が変わったのに、止まらない");
  見る(/403/.test((await 試す({ 断る: true })).e ?? ""), "断られたのに、止まらない");
  見る(/入れ替わった/.test((await 試す({ 入替: true })).e ?? ""), "途中で中身が替わったのに、止まらない");
  if (a) {
    const 状 = (s) => compare([{ id: "t", stops: [{ ...stop, lat: a.lat, lon: a.lon, ...s }] }], [a])[0];
    見る(状({}).state === "同じ", "同じ注記を、違うと言う");
    見る(状({ lat: a.lat + .001 }).state === "動いた" && 状({ lat: a.lat + .001 }).m === 111, "動いた距離が違う");
    見る(状({ lat: a.lat + .001, anno: { lat: a.lat, lon: a.lon } }).state === "同じ", "直した位置のほうと、くらべている");
    見る(状({ lat: a.lat + .02 }).state === "見つからない", "遠い同じ名前を、同じ物とみなしている");
    見る(状({ code: 1 }).state === "種類が変わった", "種類の違いを言わない");
    const 差 = diff([a], [{ ...a, text: "新しい寺" }]);
    見る(差.増えた[0]?.text === "新しい寺" && 差.消えた[0]?.text === "試し寺", "増えた・消えたが違う");
  }
  // データへ書く口が無い
  const 道具 = 読む("scripts", "walk-landmarks.mjs");
  見る(!/writeFile\((DATA|new URL)/.test(道具) && (道具.match(/writeFile\(/g) ?? []).length === 2, "道具が、控えと --out のほかへ書いている");
  const 間 = Number(/間隔MS = (\d+)/.exec(道具)?.[1]);
  見る(間 >= 800, `要求の間が 0.8 秒より短い: ${間}`);
  判定("取り込みの道具は、1 度に 1 つ取りに行き、変わった所を言い、データを書き換えない（外へは出ていない）", 欠け);
}
