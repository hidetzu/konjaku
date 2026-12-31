// 静的検査 — 散歩道（データの形、出典、計算、取り込みの道具）
//
// 外へは出ない。道具は、ここで作った小さなタイルと偽の fetch で動かす。
import { readFileSync, mkdtempSync, rmSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ROOT, ok, bad, head } from "./lib.mjs";
import { loadScript } from "../unit/lib.mjs";
import { placeAt, tilePosition } from "../map-math.mjs";
import { ARCHIVE, README, oneSentence, compare, diff, gather, makeGet, tileId } from "../../scripts/walk-landmarks.mjs";

head("散歩道");

const { KonjakuWalk: W, KonjakuNear: N, KonjakuNearbyWords: text, KonjakuDisplacement, KonjakuMonument }
  = loadScript(["domain/point.js", "domain/displacement.js", "domain/bounds.js", "geo.js", "monument.js", "answer.js", "near.js", "walk.js", "nearby-words.js"]), { distanceBetween } = KonjakuDisplacement;
const 碑まで = 150;   // 「目印の碑」と言ってよい距離。決めた値
const read = (...p) => readFileSync(join(ROOT, ...p), "utf8");
const verdict = (caseName, missing) => missing.length ? bad(`${caseName}: ${missing.join(" ／ ")}`) : ok(caseName);
const D = JSON.parse(read("public", "data", "walk.json"));
const all = D.walks.flatMap((w) => w.stops.map((s) => ({ ...s, path: w.name })));
const monument = new Map();
{
  for (const m of KonjakuMonument.unpackBundle(JSON.parse(read("public", "data", "monument", "all.json"))) ?? []) monument.set(m.id, m);
}

{ // データの形。知らない項目を許さないので、土地の答えや碑の文を写すと落ちる
  const failures = [];
  const 余り = (o, 許す, name) => { for (const k of Object.keys(o)) if (!許す.includes(k)) failures.push(`${name} に知らない項目 ${k}`); };
  余り(D, ["note", "source", "fetched", "walks"], "全体");
  if (D.walks.map((w) => w.name).join() !== "深川,金沢") failures.push(`道が深川と金沢の 2 本でない: ${D.walks.map((w) => w.name)}`);
  for (const w of D.walks) 余り(w, ["id", "name", "stops"], w.name);
  if (!all.length || !monument.size) failures.push("目印か碑が 1 つも読めない（この検査が何も見ていない）");
  for (const s of all) {
    const name = `${s.path} ${s.n} ${s.name}`;
    余り(s, ["n", "name", "code", "lat", "lon", "fix", "anno", "one", "path"], name);
    if (!Number.isInteger(s.code)) failures.push(`${name} に注記の種類が無い`);
    if (!!s.fix !== !!s.anno) failures.push(`${name} は、直した理由と注記の位置が片方しか無い`);
    if (s.fix && !/国土地理院の空中写真/.test(s.fix)) failures.push(`${name} が、空中写真のほかを見て直されている`);
    if (s.anno && distanceBetween(s, s.anno) > 300) failures.push(`${name} が、注記から 300m より離れた`);
    if (!s.one) continue;
    余り(s.one, s.one.from === "monument" ? ["from", "id"] : ["from"], `${name} のならでは`);
    if (s.one.from === "monument") {
      const m = monument.get(s.one.id);
      if (!m) failures.push(`${name} の碑 ${s.one.id} が、配っている碑のデータに無い`);
      else if (distanceBetween(s, m) > 碑まで) failures.push(`${name} の碑が ${碑まで}m より遠い`);
    } else if (s.one.from !== "border") failures.push(`${name} のならではの出どころが分からない: ${s.one.from}`);
  }
  // ならではの碑は、番号を押したあとの一覧に出る。3 つまでに入らなくなったら、出す所が無い
  const bundle = await KonjakuMonument.loadBundle(async (p) => ({ state: "ok", data: JSON.parse(read("public", p.replace("./", ""))) }));
  for (const s of all.filter((s) => s.one?.from === "monument")) {
    const r = N.findMonuments(bundle, s);
    if (!r.items.some((x) => x.id === s.one.id)) failures.push(`${s.name} の碑が、「近く」の一覧に入らない`);
  }
  verdict(`散歩道のデータは ${D.walks.length} 本・${all.length} か所で、形が決まりどおり（土地の答えも碑の文も写していない）`, failures);
}

{ // 出典。3 か所のどれが抜けても落ちる
  const failures = [], name = "国土地理院最適化ベクトルタイル";
  const row = read("LICENSES.md").split("\n").find((l) => l.startsWith("| `data/walk.json`")) ?? "";
  const provide = text.walk(W.classify(await W.load(async () => ({ state: "ok", data: D })), { lon: 139.7996, lat: 35.6718 })).credit.join("");
  for (const [spot, text] of [["LICENSES.md の表", row], ["データの note", D.note], ["画面に渡す中身", provide]]) {
    if (!text.includes(name)) failures.push(`${spot}に「${name}」が無い`);
    if (!text.includes(D.fetched)) failures.push(`${spot}に、取った日 ${D.fetched} が無い`);
    if (!/今昔が選/.test(text) || !/直し/.test(text)) failures.push(`${spot}に、加工したことと加工した人が無い`);
  }
  // 見えていることは、実描画が見る
  verdict("散歩道の出典は、LICENSES.md・データの note・画面の 3 か所にある", failures);
}

{ // SPEC の数
  const m = read("docs", "SPEC.md").match(/`data\/walk\.json` の \*\*(\d+) 本・(\d+) か所\*\*/);
  m && +m[1] === D.walks.length && +m[2] === all.length ? ok("SPEC の散歩道の数は、データと同じ")
    : bad(`SPEC の散歩道の数が、データ（${D.walks.length} 本・${all.length} か所）と違う`);
}

{ // 計算
  const failures = [], expectThat = (c, t) => { if (!c) failures.push(t); };
  const loaded = await W.load(async (p) => (p === W.storage ? { state: "ok", data: D } : null));
  expectThat(loaded.state === "ok" && loaded.walks.length === 2, "読めたデータを読めない");
  const 壊れ = (f) => async () => { const c = structuredClone(D); f(c); return { state: "ok", data: c }; };
  for (const [caseName, fetchFile] of [["つながらない", async () => ({ state: "unreachable" })], ["投げた", async () => { throw 1; }],
    ["空の道", 壊れ((c) => { c.walks = []; })], ["番号の抜け", 壊れ((c) => { c.walks[0].stops.splice(2, 1); })],
    ["出典なし", 壊れ((c) => { delete c.note; })]])
    expectThat((await W.load(fetchFile)).state === "unreachable", `${caseName}のとき、読めなかったと返さない`);

  const [深, 金] = D.walks, 近 = (la, lo, d = loaded) => W.classify(d, { lon: lo, lat: la }), 無 = (r) => r.state === "absent" && r.walk === null && r.note === null;
  // 500m は、選んだ場所から、どれか 1 つの目印まで。目印の真北へ動かして境を見る
  expectThat(N.monumentRange.radiusM === 500, "近さが 500m でない");
  const 旧 = 深.stops[0], 北へ = (m) => 近(旧.lat + m / KonjakuDisplacement.EARTH_RADIUS * 180 / Math.PI, 旧.lon);
  const [内, 外] = [北へ(499), 北へ(501)];
  expectThat(内.state === "ok" && 内.walk === 深 && Math.abs(内.m - 499) < .5 && 内.n === null && 内.note === D.note, `499m で出ない: ${JSON.stringify([内.state, 内.m])}`);
  expectThat(無(外), "501m で出ている");
  // 1 つ近ければ、道の全部を出す
  expectThat(近(35.6718, 139.7996).walk?.stops.length === 8, "1 つが近いときに、道の全部を返さない");
  expectThat(近(36.566, 136.656).walk === 金, "金沢の町なかが金沢にならない");
  expectThat(無(近(35.6337, 139.7898)), "お台場で道を出している");
  // 点線までの距離では測っていない。点線の上でも、どの目印からも 500m より遠ければ出さない
  let 線の上 = 0;
  for (const w of D.walks) for (let i = 1; i < 8; i++) for (let t = 0; t <= 1; t += .05) {
    const [p, q] = [w.stops[i - 1], w.stops[i]], la = p.lat + (q.lat - p.lat) * t, lo = p.lon + (q.lon - p.lon) * t;
    const m = Math.min(...all.map((s) => distanceBetween({ lon: lo, lat: la }, s)));
    if (m > 500) { 線の上++; expectThat(無(近(la, lo)), `点線の上でも、目印から ${Math.round(m)}m なら出さない、になっていない`); }
  }
  expectThat(線の上 > 0, "点線の上で 500m を超える点が無い（この検査が何も見ていない）");

  // 番号を押した場所は、その番号になる。URL の 5 桁を通っても同じ
  for (const w of D.walks) for (const s of w.stops) {
    const r = [近(s.lat, s.lon), 近(+s.lat.toFixed(5), +s.lon.toFixed(5))];
    expectThat(r.every((x) => x.walk === w && x.n === s.n), `${s.name} を選んでも、${s.n} 番にならない`);
    expectThat(近(s.lat + .00003, s.lon).n === null, `${s.name} の 3m となりが、番号の場所になっている`);
  }

  // 先に持っている道の範囲。データから出し直したものと同じで、目印の近くを取りこぼさない
  for (const w of D.walks) {
    const la = w.stops.map((s) => s.lat), lo = w.stops.map((s) => s.lon), bottom = (v) => Math.floor(v * 1e4) / 1e4, top = (v) => Math.ceil(v * 1e4) / 1e4;
    const 正 = [bottom(Math.min(...la)), bottom(Math.min(...lo)), top(Math.max(...la)), top(Math.max(...lo))];
    const { northWest, southEast } = W.getBoundsByWalk()[w.id] ?? {}, current = [southEast?.lat, northWest?.lon, northWest?.lat, southEast?.lon];
    expectThat(current.join() === 正.join(), `walk.js の範囲が walk.json とずれた: ${w.id} は、南・西・北・東の順に [${正.join(", ")}]`);
    for (let a = 正[0] - .006; a < 正[2] + .006; a += .0005) for (let b = 正[1] - .007; b < 正[3] + .007; b += .0005)
      if (w.stops.some((s) => distanceBetween({ lon: b, lat: a }, s) <= 500) && !W.isNearWalk({ lon: b, lat: a })) { expectThat(false, `目印の近くなのに、範囲の外と言う: ${a},${b}`); a = b = Infinity; }
  }
  expectThat(Object.keys(W.getBoundsByWalk()).length === D.walks.length, "walk.js の範囲に、データに無い道がある");

  // 読めない・途中。遠くでは、どちらでも「無い」と言える
  for (const [caseName, d, state] of [["読めない", { state: "unreachable" }, "unreachable"], ["失敗", null, "unreachable"], ["途中", undefined, "pending"]]) {
    expectThat(W.classify(d, { lon: 139.7996, lat: 35.6718 }).state === state, `${caseName}のとき、近くで ${state} にならない`);
    expectThat(無(W.classify(d, { lon: 139.7898, lat: 35.6337 })), `${caseName}のとき、遠くの土地で「無い」にならない`);
  }
  const say = (d, la = 35.6718, lo = 139.7996) => { const r = text.walk(W.classify(d, { lon: lo, lat: la })); return r && [r.note, r.notice, r.retry ?? [], r.credit].flat().join("｜"); };
  expectThat(say(loaded) === `点線は、歩く道を示すものではありません。｜${D.note}`, `番号を出すときの字が違う: ${say(loaded)}`);
  expectThat(say(null) === "散歩道を、うまく読み込めませんでした｜もう一度調べる", `読めないときの字が違う: ${say(null)}`);
  expectThat(say(undefined) === null && say(loaded, 35.6337, 139.7898) === null && say(null, 35.6337, 139.7898) === null, "近くに無いか途中なのに、何か言っている");
  // 帯に「近く」を残すか。碑と境目が無くても、番号が在れば残る
  expectThat(N.combine("absent", 近(36.578, 136.6478).state) === "ok" && N.combine("absent", "absent") === "absent"
    && N.combine("absent", "unreachable") === "unreachable", "散歩道だけの場所で、「近く」が消える");

  // 印。道が無ければ番号は 0 個で、碑と境目は残る
  const listItems = [{ id: "a", kind: "monument", point: { lon: 139.8, lat: 35.67 } }, { id: "border", kind: "border", point: undefined }];
  const px = ({ lon, lat }) => [lon, lat], 有 = W.mark(近(深.stops[2].lat, 深.stops[2].lon), listItems, px, [1, 2]), 無印 = W.mark(外, listItems, px, [1, 2]);
  expectThat(有.landmark.length === 8 && 有.selection === 3 && 有.landmark[2].x === 深.stops[2].lon && 有.landmark[2].name === "新大橋", "番号の印が違う");
  expectThat(無印.landmark.length === 0 && 無印.selection === null && 無印.nearby.length === 1 && 無印.nearby[0].y === 35.67, `道が無いときの印が違う: ${JSON.stringify(無印)}`);

  // 地図の縮尺 16 では、どの 2 つの番号も、押す所（44px）が重ならない
  const pointOf = (s) => tilePosition(s.lon, s.lat, 16 + 8);   // 画素
  for (const w of D.walks) for (const a of w.stops) for (const b of w.stops) if (a.n < b.n) {
    const [p, q] = [pointOf(a), pointOf(b)];
    if (Math.max(Math.abs(p[0] - q[0]), Math.abs(p[1] - q[1])) < 44) failures.push(`${a.name} と ${b.name} の押す所が重なる`);
  }
  verdict("散歩道の計算と字（目印から 500m、番号は場所から引く、読めないとき、印）", failures);
}

{ // 取り込みの道具。小さな PMTiles を 1 枚ぶん作り、偽の fetch で読ませる
  const failures = [], expectThat = (c, t) => { if (!c) failures.push(t); };
  const v = (n) => { const a = []; while (n > 127) { a.push(n % 128 + 128); n = Math.floor(n / 128); } return Buffer.from([...a, n]); };
  const encodeField = (n, b) => Buffer.concat([v(n * 8 + 2), v(b.length), b]);
  // 番号の決まりは PMTiles の仕様書の例
  expectThat([[0, 0, 0, 0], [1, 0, 0, 1], [1, 0, 1, 2], [1, 1, 1, 3], [1, 1, 0, 4], [2, 0, 0, 5]]
    .every(([z, x, y, id]) => tileId(z, x, y) === id), "タイルの番号が仕様と違う");
  const [X, Y] = [29108, 12903];
  const point = encodeField(2, Buffer.concat([encodeField(2, Buffer.from([0, 0, 1, 1])), v(24), v(1),
    encodeField(4, Buffer.concat([v(9), v(1024 * 2), v(2048 * 2)]))]));
  const layer = (name) => encodeField(3, Buffer.concat([encodeField(1, Buffer.from(name)), point, encodeField(3, Buffer.from("vt_text")), encodeField(3, Buffer.from("vt_code")),
    encodeField(4, encodeField(1, Buffer.from("試し寺"))), encodeField(4, Buffer.concat([v(40), v(662)])), v(40), v(4096)]));
  const image = gzipSync(Buffer.concat([layer("Road"), layer("Anno")]));
  const directory = gzipSync(Buffer.concat([v(1), v(tileId(15, X, Y)), v(1), v(image.length), v(1)]));
  const header = Buffer.alloc(127); header.write("PMTiles"); header[7] = 3; header[97] = header[98] = 2;
  for (const [o, n] of [[8, 127], [16, directory.length], [40, 0], [56, 20000]]) header.writeBigUInt64LE(BigInt(n), o);
  const 書庫 = Buffer.concat([header, directory, Buffer.alloc(20000 - 127 - directory.length), image]);
  // タイルの左から 1/4、上から 1/2 の点
  const [経, 緯] = placeAt(X + .25, Y + .5, 15);
  const stop = { n: 1, name: "試し寺", code: 662, lat: 緯, lon: 経 };
  const 試す = async (変え = {}) => {
    const cache = mkdtempSync(join(tmpdir(), "walk-check-")), actual = [];
    let inside = 0, 重なり = 0, before = 0, nearest = Infinity;
    const f = async (url, { headers }) => {
      actual.push(`${url} ${headers.range ?? ""}`); 重なり = Math.max(重なり, ++inside);
      if (before) nearest = Math.min(nearest, Date.now() - before);
      await new Promise((r) => setTimeout(r, 5)); inside--; before = Date.now();
      if (url === README) return new Response(変え.sentence ?? `x${oneSentence}が、x`);
      if (url !== ARCHIVE) throw new Error("知らない相手");
      const [a, b] = headers.range.match(/\d+/g).map(Number);
      return new Response(書庫.subarray(a, b + 1), { status: 変え.refuse && a ? 403 : 206, headers: { etag: 変え.入替 ? String(actual.length) : "1" } });
    };
    try {
      const path = [{ id: "t", stops: [stop] }];
      const annos = await gather(path, makeGet({ cache, fetch: f, wait: 30 }).get);
      const 一回め = actual.length;
      await gather(path, makeGet({ cache, fetch: f, offline: true }).get);
      return { annos, actual, 控えで済んだ: actual.length === 一回め, 重なり, nearest };
    } catch (e) { return { e: e.message, actual }; } finally { rmSync(cache, { recursive: true }); }
  };
  const r = await 試す(), a = r.annos?.[0];
  expectThat(r.annos?.length === 1 && a.text === "試し寺" && a.code === 662 && distanceBetween({ lon: 経, lat: 緯 }, a) < .2,
    `注記を読めない: ${r.e ?? JSON.stringify(r.annos)}`);
  expectThat(r.控えで済んだ && new Set(r.actual).size === r.actual?.length, "同じものを 2 回取りに行った");
  expectThat(r.重なり === 1 && r.nearest >= 25, `1 度に 1 つ・間をあける、になっていない: ${r.重なり} 本・${r.nearest}ms`);
  const sentence = await 試す({ sentence: "基本測量成果です" });
  expectThat(/もう一度確かめる/.test(sentence.e ?? "") && sentence.actual.length === 1, "readme の文が変わったのに、止まらない");
  expectThat(/403/.test((await 試す({ refuse: true })).e ?? ""), "断られたのに、止まらない");
  expectThat(/入れ替わった/.test((await 試す({ 入替: true })).e ?? ""), "途中で中身が替わったのに、止まらない");
  if (a) {
    const 状 = (s) => compare([{ id: "t", stops: [{ ...stop, lat: a.lat, lon: a.lon, ...s }] }], [a])[0];
    expectThat(状({}).state === "同じ", "同じ注記を、違うと言う");
    expectThat(状({ lat: a.lat + .001 }).state === "動いた" && 状({ lat: a.lat + .001 }).m === 111, "動いた距離が違う");
    expectThat(状({ lat: a.lat + .001, anno: { lat: a.lat, lon: a.lon } }).state === "同じ", "直した位置のほうと、くらべている");
    expectThat(状({ lat: a.lat + .02 }).state === "見つからない", "遠い同じ名前を、同じ物とみなしている");
    expectThat(状({ code: 1 }).state === "種類が変わった", "種類の違いを言わない");
    const difference = diff([a], [{ ...a, text: "新しい寺" }]);
    expectThat(difference.increased[0]?.text === "新しい寺" && difference.disappeared[0]?.text === "試し寺", "増えた・消えたが違う");
  }
  // データへ書く口が無い
  const 道具 = read("scripts", "walk-landmarks.mjs");
  expectThat(!/writeFile\((DATA|new URL)/.test(道具) && (道具.match(/writeFile\(/g) ?? []).length === 2, "道具が、控えと --out のほかへ書いている");
  const interval = Number(/INTERVAL_MS = (\d+)/.exec(道具)?.[1]);
  expectThat(interval >= 800, `要求の間が 0.8 秒より短い: ${interval}`);
  verdict("取り込みの道具は、1 度に 1 つ取りに行き、変わった所を言い、データを書き換えない（外へは出ていない）", failures);
}
