// 静的検査 — 「近く」（災害の碑と、土地の境目）の見分けと字
//
// 「近く」の見分けと字の部品を、ブラウザ抜きで実際に動かして確かめる。
//   碑は本物の読み手と、配っているデータを通す。境目は、境目の答えの形を使い、本物も通す。
//   守っているのは 3 つ:
//     読めなかった・まだ返っていない を「無い」と言わない
//     碑があることを、その地点が被災したことにしない
//     言い切れないときに「いちばん近い」と言わない

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT, ok, bad, head, listPublic, LINE_COMMENT, BLOCK_COMMENT } from "./lib.mjs";
import { QUICK_RETRY, findNearbyWith, loadScript, readOutsideFrom, readOutsideWith } from "../unit/lib.mjs";

head("「近く」の見分け");

const read = (f) => readFileSync(join(ROOT, "public", f), "utf8");
// 器には何も渡さない。DOM・fetch・時計に依っていれば、呼んだところで落ちる。
const page = loadScript(["infra/nearby/monuments.js", "application/nearby/find-nearby.js", "map/near-mode.js"]);
const { KonjakuNearby: N, KonjakuFindNearby: F, KonjakuMonument: M, KonjakuNearbyWords: W, KonjakuAnswer: A } = page;
// 碑と境目の答えから、「近く」の知らせを作る。まとめる計算は本物
const classify = ({ monument, border, walk = { state: "empty", value: null } } = {}) => findNearbyWith(page, { monuments: monument, border, walk });
const nearbyState = ({ states }) => N.combineStates(states.monuments, states.border);

const monument = (distance, id = `m${distance}`) => ({ kind: "monument", id, point: { lon: 139, lat: 35 }, displacement: { distance, direction: "N" },
  subject: { id, name: `碑${distance}`, disasterName: "高潮<br>(1791年)", disasterKind: "高潮", builtYear: 1794, point: { lon: 139, lat: 35 } } });
const monumentsAt = (...distances) => ({ state: "ok", value: distances.map((distance) => monument(distance)) }), noMonuments = { state: "empty", value: null, asOf: "2001-02-03" };
// 境目の答え。partial は、読めない枚に、もっと近い物が在りうる
const TO = { key: "waterBody" }, FROM = { key: "formerWater" };
const boundary = (distance, state = "ok") => ({ state, reason: null, errorCode: state === "partial" ? "serverError" : null, value: { point: { lon: 139, lat: 35 }, displacement: { distance, direction: "SE" }, from: FROM, to: TO } });
const noBorder = (state, reason, errorCode = null) => ({ state, reason, errorCode, value: null });
const far = noBorder("empty", "borderBeyondLimit"), outOfView = noBorder("empty", "noBorderWithin");
const farPartly = noBorder("empty", "borderBeyondView"), outOfViewPartly = noBorder("empty", "notFullySeen"), noMapHere = noBorder("empty", "noLandformHere");

const monuments = {
  "在る": [monumentsAt(23), "found"],
  "範囲に 1 つも無い": [noMonuments, "none"],
  "取得先に無い": [{ state: "absent", value: null }, "unreachable"],
  "読めない": [{ state: "unreachable", value: null }, "unreachable"],
  "失敗": [null, "unreachable"],
  "途中": [undefined, "pending"],
  "知らない形": [{ state: "ok" }, "unreachable"],
  "知らない状態": [{ state: "まだ無い状態", value: null }, "unreachable"],
};
const borders = {
  "在る": [boundary(50), "found"],
  "一部のタイルを読めずに在る": [boundary(50, "partial"), "found"],
  "遠い": [far, "none"],
  "読んだ範囲に無い": [outOfView, "none"],
  "途中までしか見えず、見えた範囲に無い": [outOfViewPartly, "unknown"],
  "途中までしか見えず、見つけたものは遠い": [farPartly, "unknown"],
  "足元に区分が無い": [noBorder("empty", "noLandformHere"), "unknown"],
  "足元の地図が無い": [noMapHere, "unknown"],
  "読めないタイルが在って、見つからない": [noBorder("unreachable", null, "serverError"), "unreachable"],
  "見つかったが、区分の名が分からない": [noBorder("unreachable", null, "badResponse"), "unreachable"],
  "わけを言わない empty": [noBorder("empty", null), "unreachable"],
  "わけを言わない absent": [noBorder("absent", null), "unreachable"],
  "わけを言わない partial": [noBorder("partial", null), "unreachable"],
  "知らないわけ": [noBorder("empty", "まだ無いわけ"), "unknown"],
  "知らない状態": [noBorder("まだ無い状態", "noBorderWithin"), "unreachable"],
  "失敗": [null, "unreachable"],
  "途中": [undefined, "pending"],
};
// まとめた答えの表。式ではなく、決めたことをそのまま並べる。
const answer = {
  "found found": "found", "found none": "found", "found unreachable": "found", "found pending": "found",
  "none found": "found", "none none": "none", "none unreachable": "unreachable", "none pending": "pending",
  "unreachable found": "found", "unreachable none": "unreachable", "unreachable unreachable": "unreachable", "unreachable pending": "pending",
  "found unknown": "found", "none unknown": "unknown", "unreachable unknown": "unreachable", "pending unknown": "pending",
  "pending found": "found", "pending none": "pending", "pending unreachable": "pending", "pending pending": "pending",
};
const noMonument = "500m以内に、国土地理院に登録された碑はありません（2001年2月3日時点）";
// 一覧の前の字（碑が在る、境目が在る）。
const previousText = {
  "true true": "碑があっても、この場所が被災したとは限りません。",
  "true false": "碑があっても、この場所が被災したとは限りません。",
  "false true": "",
  "false false": "",
};

{
  const differences = [], passed = new Set();
  let count = 0;
  for (const [a, [monument, monumentOf]] of Object.entries(monuments))
    for (const [b, [border, borderOf]] of Object.entries(borders)) {
      count++;
      const before = JSON.stringify([monument, border]);
      const r = classify({ monument, border }), output = W.nearby(r), name = `碑=${a}・境目=${b}`;
      passed.add(`${monumentOf} ${borderOf}`);
      if (r.states.monuments !== monumentOf || r.states.border !== borderOf || nearbyState(r) !== answer[`${monumentOf} ${borderOf}`])
        differences.push(`${name}: ${r.states.monuments}/${r.states.border} → ${nearbyState(r)}`);
      if (JSON.stringify([monument, border]) !== before) differences.push(`${name}: 渡した結果を書き換えている`);
      // 画面の字。何も出さないのは両方とも無いときだけ。読めなかったものは、ほかが在っても言う。
      if ((output === null) !== (nearbyState(r) === "none")) differences.push(`${name}: 何も出さない条件が違う: ${JSON.stringify(output)}`);
      const v = output ?? { note: [], items: [], remark: null, notice: [], credit: [], retry: null, shortNote: null };
      const text = v.notice.join("\n");
      // 境目が分からない所では、分かっている碑のことだけを言う。境目には触れない
      const onlyNoMonument = monumentOf === "none" && borderOf === "unknown";
      // 言うのは答えの段で 1 回だけ。一覧では繰り返さない
      if ((v.shortNote === noMonument) !== onlyNoMonument || text.includes(noMonument)) differences.push(`${name}: 碑だけが無いことの言い方が違う: ${v.shortNote} ／ ${text}`);
      if (/ありません/.test(JSON.stringify(v).replaceAll(noMonument, ""))) differences.push(`${name}: 「無い」と言っている: ${JSON.stringify(v)}`);
      if (borderOf === "unknown" && /境目/.test(JSON.stringify(v))) differences.push(`${name}: 分からない境目のことを言っている: ${JSON.stringify(v)}`);
      if (text.includes("災害の碑を、うまく読み込めませんでした") !== (monumentOf === "unreachable")) differences.push(`${name}: 碑を読めないことを言っていない`);
      if (text.includes("土地の境目を、うまく読み込めませんでした") !== (borderOf === "unreachable")) differences.push(`${name}: 境目を読めないことを言っていない`);
      if (text.includes("調べています") !== [monumentOf, borderOf].includes("pending")) differences.push(`${name}: 途中であることを言っていない`);
      if (!!v.retry !== [monumentOf, borderOf].includes("unreachable")) differences.push(`${name}: 調べ直す口の有無が違う`);
      if (v.items.length !== (monumentOf === "found") + (borderOf === "found")) differences.push(`${name}: 項目が ${v.items.length} 件`);
      if (v.note.join("｜") !== (previousText[`${monumentOf === "found"} ${borderOf === "found"}`])) differences.push(`${name}: 一覧の前の字: ${v.note.join("｜")}`);
      if (v.remark !== (monumentOf === "found" ? "500m以内の碑を、近い順に 3 つまで" : null)) differences.push(`${name}: 一覧の下の字: ${v.remark}`);
      if (!!v.shortNote !== (!!v.items.length || onlyNoMonument)) differences.push(`${name}: ひとことの有無が違う`);
      if (v.credit.some((t) => t.includes("自然災害伝承碑")) !== (monumentOf === "found" || onlyNoMonument)) differences.push(`${name}: 碑の出典の有無が違う`);
      if (borderOf === "found" && !v.credit.includes(A.BORDER.credit)) differences.push(`${name}: 境目の出典が無い`);
    }
  if (passed.size !== 20) differences.push(`状態の組み合わせを ${passed.size}/20 しか通していない`);
  if (findNearbyWith(page, {}).summary !== "pending") differences.push("何も渡さないのに、途中と言わない");
  differences.length
    ? bad(`「近く」の見分けが違う（${differences.length} 件 / ${count} 通り）: ${differences.slice(0, 3).join(" ／ ")}`)
    : ok(`「近く」は、両方とも無いと確かめたときだけ何も出さず、読めなかったものを黙らない（${count} 通り）`);
}

{
  const failures = [];
  const say = (monument, border) => W.nearby(classify({ monument, border })).shortNote ?? "";
  const existing = monumentsAt;
  for (const [name, m, b, expected] of [
    ["両方読めた", existing(23, 151), boundary(50), "いちばん近い災害の碑は、20m 先"],
    ["境目のほうが近い", existing(151), boundary(50), "いちばん近い土地の境目は、南東へ 50m 先"],
    ["碑が無く境目だけ", noMonuments, boundary(50), "いちばん近い土地の境目は、南東へ 50m 先"],
    ["境目は遠い", existing(151), far, "いちばん近い災害の碑は、150m 先"],
    ["境目は遠く、一部が 404", existing(151), farPartly, "読めた中で近い災害の碑は、150m 先"],
    ["境目は読んだ範囲に無い", existing(151), outOfView, "読めた中で近い災害の碑は、150m 先"],
    ["境目を読めない", existing(151), null, "読めた中で近い災害の碑は、150m 先"],
    ["境目が途中", existing(151), undefined, "読めた中で近い災害の碑は、150m 先"],
    ["碑を読めない", null, boundary(50), "読めた中で近い土地の境目は、南東へ 50m 先"],
    ["境目のタイルを一部読めない", existing(23), boundary(50, "partial"), "読めた中で近い災害の碑は、20m 先"],
    ["碑を探した範囲より遠い境目", noMonuments, boundary(580), "読めた中で近い土地の境目は、南東へ 580m 先"],
  ]) if (say(m, b) !== expected) failures.push(`${name}: 「${say(m, b)}」`);
  const items = classify({ monument: existing(23, 151, 426), border: boundary(50) }).items.map((x) => x.id).join();
  if (items !== "m23,border,m151,m426") failures.push(`近い順になっていない: ${items}`);
  failures.length
    ? bad(`「近く」の並びと言い切り方: ${failures.join(" ／ ")}`)
    : ok("「近く」は近い順に並び、もっと近いものが在りうるときは「いちばん」と言わない");
}

{
  // 配っている束を、本物の計算に通す。
  const failures = [];
  const requested = [];
  const readOutside = readOutsideFrom(async (p) => { requested.push(p); return JSON.parse(read(p)); });
  const openMonuments = async (readOutside) => { const source = F.createMonumentSource(M.createMonuments({ readOutside }).readAll); await source.find({ lon: 0, lat: 0 }, {}); return source; };
  const bundle = await openMonuments(readOutside);
  const FUKAGAWA = bundle.peek({ lon: 139.7996, lat: 35.6719 });
  const r = classify({ monument: FUKAGAWA, border: boundary(50) });
  if (r.answers.monuments.value.length !== 3) failures.push(`深川の碑が ${r.answers.monuments.value.length} 件`);
  if (FUKAGAWA.value.some((x) => x.displacement.distance > N.MONUMENT_RANGES.nearby.radius)) failures.push("範囲より遠い碑が混じっている");
  const v = W.nearby(r), text = JSON.stringify(v);
  if (text.includes("<br>")) failures.push("災害名の <br> がそのまま出ている");
  if (!text.includes("関東大震災 (1923年9月1日)")) failures.push("災害名が出典の字のままでない");
  // 近くに碑が無い豊洲。
  const TOYOSU = bundle.peek({ lon: 139.7967, lat: 35.6553 });
  if (TOYOSU.state !== "empty") failures.push("豊洲の前提が変わった（この検査が何も見ていない）");
  if (classify({ monument: TOYOSU, border: outOfView }).summary !== "none") failures.push("0 件を「無い」にしていない");
  const corrupt = (f) => readOutsideFrom(async () => { const d = JSON.parse(read("data/monument/all.json")); f(d); return d; });
  for (const [name, loader] of [["取れない", readOutsideWith(async () => new Response("", { status: 500 }))], ["投げた", readOutsideWith(async () => { throw new TypeError("failed"); })],
    ["名前が 1 つ足りない", corrupt((d) => d.name.pop())], ["位置が数でない", corrupt((d) => { d.lat[9] = "x"; })], ["空", corrupt((d) => { d.count = 0; })]])
    if (classify({ monument: (await openMonuments(loader)).peek({ lon: 139.7996, lat: 35.6719 }), border: outOfView }).summary !== "unreachable") failures.push(`束が「${name}」のとき、「読めない」にならない`);
  if (F.createMonumentSource(null).peek({ lon: 139.7996, lat: 35.6719 }) !== null || classify({ monument: undefined, border: outOfView }).summary !== "pending") failures.push("束を読んでいるあいだが、途中にならない");
  if (requested.join() !== "./data/monument/all.json") failures.push(`束を 1 回だけ読んでいない: ${requested}`);
  if (/被災(した|しています|地)/.test(text.replace(/被災したとは限りません/g, ""))) failures.push("碑を被災の証拠として扱っている");
  // まとめた 5 つを、下の帯の字に直す。知らない字だと、帯が席を外したり、選べなくなったりする
  const source = read("map/near-mode.js");
  if (!source.includes('{ found: "ok", none: "absent" }')) failures.push("下の帯へ渡す字の直し方が違う");
  if (!read("application/place/modes.js").includes('const OK = "ok", ABSENT = "absent", UNREACHABLE = "unreachable", PENDING = "pending";') || !read("map/mode-bar.js").includes('const ABSENT = "absent", PENDING = "pending";')) failures.push("下の帯の状態の字が違う");
  failures.length
    ? bad(`「近く」と、配っているデータ: ${failures.join(" ／ ")}`)
    : ok("「近く」は、配っている碑をいまの計算で引き、出典の字のまま、被災と結びつけずに出す");
}

{
  // 散歩道を足した、画面に出す 1 つ。「ほかは無い」と読める字は、碑も境目も無いと確かめたときだけ。
  const failures = [], landmarksOnly = W.walkText.landmarksOnly, absent = A.MAP.nothingNearby;
  const path = { found: { state: "ok", value: { walk: { landmarks: [] }, currentNumber: null, note: "出典" } }, none: { state: "empty", value: null }, unreachable: { state: "unreachable", value: null }, pending: undefined };
  let actual = 0;
  for (const [monumentName, [m, monumentOf]] of Object.entries(monuments)) for (const [borderName, b, borderOf] of [["遠い", far, "none"], ["分からない", noMapHere, "unknown"], ["在る", boundary(50), "found"], ["読めない", null, "unreachable"], ["途中", undefined, "pending"]])
    for (const [ofPath, d] of Object.entries(path)) {
      const r = findNearbyWith(page, { monuments: m, border: b, walk: d }), v = W.fit(r), name = `碑 ${monumentName}・境目 ${borderName}・散歩道 ${ofPath}`;
      const bothAbsent = monumentOf === "none" && borderOf === "none";
      // 境目が分からなくても、散歩道の目印が在れば、在るもののほうを言う
      if ((v?.lead === landmarksOnly) !== (monumentOf === "none" && ["none", "unknown"].includes(borderOf) && ofPath === "found")) failures.push(`${name}: 頭が「${v?.lead}」`);
      if (v?.lead === landmarksOnly) actual++;
      // 帯が「無い」と言うのは、3 つとも無いと確かめたとき（mode-bar.js は absent のときだけ言う）
      if ((r.summary === "none") !== (bothAbsent && ofPath === "none")) failures.push(`${name}: 「${absent}」の条件が違う`);
      if (JSON.stringify(v ?? "").includes(absent)) failures.push(`${name}: 一覧に「${absent}」が出ている`);
      if ([monumentOf, borderOf, ofPath].includes("unreachable") && !(v?.notice.length && v.retry)) failures.push(`${name}: 読めなかったのに、黙っているか、調べ直せない`);
    }
  if (landmarksOnly !== "この近くに、散歩道の目印があります" || absent !== "この近くに、災害の碑も土地の境目もありません" || !actual) failures.push(`決めた字と違うか、1 度も出ていない: ${landmarksOnly} ／ ${absent}`);
  // 0m 先と言わない。4.9m までは「すぐそば」、5m からは数
  for (const [m, expected] of [[0, "いちばん近い災害の碑は、すぐそば"], [4.9, "いちばん近い災害の碑は、すぐそば"], [5, "いちばん近い災害の碑は、10m 先"]]) {
    const text = W.nearby(classify({ monument: monumentsAt(m), border: far })).shortNote;
    if (text !== expected) failures.push(`${m}m: ${text}`);
  }
  const farItem = [430, 0].map((m) => W.walkText.farLandmark({ name: "木場公園", bearing: "W", m })).join();
  if (farItem !== "いちばん近い目印は、木場公園（西へ 430m）,いちばん近い目印は、木場公園（すぐそば）") failures.push(`遠い目印: ${farItem}`);
  failures.length
    ? bad(`「近く」の、散歩道を足した字: ${failures.slice(0, 4).join(" ／ ")}`)
    : ok("「何も無い」と読める字は、碑も境目も読めて、どちらも無かったときだけ出る。5m 未満は「すぐそば」");
}

{
  // 本物の境目の答えにつなぐ。地理院の返事だけを差し替え、まわりの 1 枚だけを変える。
  //   返す数の名前が変わると、ここで「読めない」に落ちて分かる。
  const table = JSON.parse(read("data/landform.json")), landClass = Object.keys(table.codes)[0];
  const fullArea = { features: [{ properties: { code: landClass }, geometry: { type: "Polygon",
    coordinates: [[[139, 35], [140, 35], [140, 36], [139, 36], [139, 35]]] } }] };
  // statusOf は、何枚目か（1 から）を受けて、その返事の番号を返す
  const openBorder = (statusOf) => {
    let book = 0;
    const { Konjaku, KonjakuAnswerPoint } = loadScript(["infra/verify.js", "application/land/answer-point.js"], { ...QUICK_RETRY, AbortSignal, fetch: async (url) => {
      if (url === "./data/landform.json") return { ok: true, status: 200, json: async () => table };
      const status = statusOf(++book);
      return { ok: status === 200, status, json: async () => fullArea };
    } });
    const answerBorder = KonjakuAnswerPoint.createAnswerBorder(Konjaku.landforms);
    return async () => classify({ monument: noMonuments, border: await answerBorder({ lon: 139.7967, lat: 35.6553 }) });
  };
  // 読めない番号は 403。500 だと、読む口が自動でもう一度頼み、次の番号が返る
  const actual = [];
  for (const end of [200, 404, 403]) actual.push(nearbyState(await openBorder((n) => (n === 1 ? end : 200))()));
  actual.join() === "none,unknown,unreachable"
    ? ok("「近く」は、境目のタイルが全部在って読めたときだけ「無い」とし、1 枚でも 404 なら「分からない」、読めなければ「読めない」にする")
    : bad(`本物の境目の答えを通した「近く」（全部読めた・1 枚 404・1 枚 403）: ${actual.join("・")}`);

  // どこまで見えたら「無い」と言えるか。赤道の上の選んだ点から、読んだ範囲の東の端までの m と、面の並びを変える
  const { findBorder } = loadScript("domain/land/find-border.js").KonjakuFindBorder, degrees = (m) => m / (6378137 * Math.PI / 180);
  const mapOf = (...faces) => ({ state: "ok", value: { faces: faces.map(([landform, west, east]) => ({ landform, unknownCode: landform ? null : "99",
    shape: { type: "Polygon", coordinates: [[[west, -1], [east, -1], [east, 1], [west, 1], [west, -1]]] } })) } });
  const stateWith = (visible, ...maps) => nearbyState(classify({ monument: noMonuments, border: findBorder({ here: maps[0], maps,
    bounds: { northWest: { lon: -0.05, lat: 0.05 }, southEast: { lon: degrees(visible), lat: -0.05 } } }, { lon: 0, lat: 0 }) }));
  const same = mapOf([FROM, -1, 1]), farAway = mapOf([FROM, -1, degrees(700)], [TO, degrees(700), 1]), unnamed = mapOf([FROM, -1, degrees(50)], [null, degrees(50), 1]), beside = mapOf([FROM, -1, degrees(50)], [TO, degrees(50), 1]);
  const noMap = { state: "absent", value: null }, unread = { state: "unreachable", value: null, errorCode: "serverError" }, failures = [];
  for (const [name, state, expected] of [
    ["ちょうど 500m 先まで読めて、無い", stateWith(500.001, same), "none"], ["499m 先までしか読めない", stateWith(499.9, same), "unknown"],
    ["ちょうど 500m 先まで読めて、見つけたものは遠い", stateWith(500.001, farAway), "none"], ["499m 先までしか読めず、見つけたものは遠い", stateWith(499.9, farAway), "unknown"],
    ["地図の無い枚が在る", stateWith(800, same, noMap), "unknown"], ["地図の無い枚が在って、境目は在る", stateWith(800, beside, noMap), "found"],
    ["読めない枚が在る", stateWith(800, same, unread), "unreachable"], ["向こうの区分の名が無い", stateWith(800, unnamed), "unreachable"],
  ]) if (state !== expected) failures.push(`${name}: ${state}（${expected} のはず）`);
  failures.length
    ? bad(`「近く」が「無い」と言う条件: ${failures.join(" ／ ")}`)
    : ok("「近く」は、境目を 500m 先まで全部見たときだけ「無い」とし、途中までなら「分からない」、読めない枚か、名の無い区分が在れば「読めない」にする");

  // 軽井沢のように 9 枚とも配られていない所。読めない 1 枚が混ざれば「読めない」。もう一度調べて読めたら、その答えに替わる
  const none = await openBorder(() => 404)();
  const ask = openBorder((n) => (n === 9 ? 403 : n < 9 ? 404 : 200)), mixed = await ask(), again = await ask();
  const words = [none, mixed, again].map((r) => W.fit(r)).map((v) => `${v?.lead}${v?.retry ? "［調べ直す］" : ""}`);
  words.join("｜") === [noMonument, "土地の境目を、うまく読み込めませんでした［調べ直す］", noMonument].join("｜")
    ? ok("詳しい地形の地図が配られていない土地では碑のことだけを言い、1 枚でも読めなければ「読めない」と言って調べ直せる")
    : bad(`地図が無い・混ざる・調べ直した の字: ${words.join("｜")}`);
}

{
  const failures = [];
  const stripComments = (f) => read(f).replace(BLOCK_COMMENT, " ").replace(LINE_COMMENT, "$1");
  for (const f of ["domain/nearby/nearby.js", "application/nearby/find-nearby.js", "infra/nearby/monuments.js", "infra/nearby/walks.js", "text/nearby-words.js"])
    for (const forbidden of ["document", "fetch(", "setTimeout", "new Date", "Storage", "innerWidth"])
      if (stripComments(f).includes(forbidden)) failures.push(`${f} が ${forbidden} を触っている`);
  // 部品は、最初の答えのあとに near-late.js が読む。画面に書くと、「近く」を使わない人の答えまで遅くなる。
  const components = loadScript("map/near-late.js").KonjakuNearLate.components, screen = read("index.html");
  // 碑・散歩道・標高を読む 3 本は、住所を入口に書いて渡す
  const readers = [...read("entries/index-entry.js").matchAll(/createLateSource\("(\.\/[^"]+)"/g)].map((m) => m[1]), lateFiles = [...components, ...readers];
  if (readers.join() !== "./infra/nearby/monuments.js,./infra/nearby/walks.js,./infra/land/gsi-elevation.js") failures.push(`入口に書いた、あとから読む部品が違う: ${readers}`);
  for (const f of ["infra/nearby/monuments.js", "domain/nearby/nearby.js", "application/nearby/find-nearby.js", "infra/nearby/walks.js", "text/nearby-words.js", "map/near-mode.js", "near-list.js", "near-list.css", "near-marks.js", "near-marks.css", "near-height.js", "near-height.css"])
    if (lateFiles.filter((x) => x.endsWith(`/${f}`)).length !== 1) failures.push(`near-late.js と入口が、${f} を 1 回だけ読む形でない`);
  for (const x of lateFiles) {
    if (!existsSync(join(ROOT, "public", x))) failures.push(`near-late.js の ${x} が無い`);
    if (screen.includes(`"${x}"`)) failures.push(`index.html が ${x} を先に読んでいる`);
  }
  failures.length
    ? bad(`「近く」と記録の部品の境界: ${failures.join(" ／ ")}`)
    : ok("「近く」と記録の部品は、計算が画面と通信を持たず、地図の画面は最初の答えのあとに読む");
}

head("画面の部品の境目");
{ // 「近く」だけでなく、部品の置き場に在る物を全部見る。足した部品も、名を書かずに入る
  // 通信・URL・document から探すことは、置き場の検査が見る。ここでは、そこで拾えない書き方の在る物だけ
  const files = listPublic(/^components\/.*\.(js|css)$/), failures = [];
  // 段を通さずに書いてある値。いま在る分だけ。減らすだけで、増やさない
  const knownValues = {
    "button": ["gap .375rem", "gap normal"],
    "choice": ["font-size .625rem"],
    "color-legend": ["font-size .6875rem", "gap .125rem", "gap .25rem", "gap 0", "gap .5rem"],
  };
  const outsideValues = (css) => [...css.matchAll(/(?<![\w-])(font(?:-size)?|(?:row-|column-)?gap)\s*:\s*([^;}]+)/g)].flatMap(([, name, value]) =>
    (name === "font" ? [value.trim()].filter((x) => x !== "inherit") : value.trim().split(/\s+(?![^(]*\))/)).filter((x) => !(name.endsWith("gap") ? /^var\(--gap-[\w-]+\)$/ : /^var\(--text-[\w-]+\)$/).test(x)).map((x) => `${name} ${x}`));
  const sample = outsideValues("a{font:inherit; font-size:var(--text-xs); gap:var(--gap-sub) .3rem} b{font-size:1rem;column-gap:2px} c{font:700 1rem/1 serif; --x-gap:1px}");
  if (sample.join() !== "gap .3rem,font-size 1rem,column-gap 2px,font 700 1rem/1 serif") failures.push(`段の外の値の拾い方が違う: ${sample}`);
  const unused = new Set(Object.entries(knownValues).flatMap(([n, list]) => list.map((x) => `${n}: ${x}`)));
  for (const f of files) {
    const [, n, end] = f.match(/^components\/([^/]+)\/\1\.(js|css)$/) ?? [];
    if (!n) { failures.push(`${f} の置き方が違う（components/<名>/<名>.js か .css）`); continue; }
    const body = read(f).replace(BLOCK_COMMENT, " ").replace(LINE_COMMENT, "$1");
    if (end === "js") {
      for (const forbidden of ["getElementById", "innerHTML", "Storage", "Konjaku"])
        if (body.includes(forbidden)) failures.push(`${n}.js が ${forbidden} を触っている`);
      // 字は渡されたものだけ。near-height は console に出す字が在るので、字の置き場の検査が見る
      if (n !== "near-height" && (body.match(/"[^"\n]*"|'[^'\n]*'|`[^`\n]*`/g) ?? []).some((x) => /[ぁ-んァ-ヶ一-龠]/.test(x.replace(/\$\{[^}]*\}/g, "")))) failures.push(`${n}.js が画面の字を持っている`);
      continue;
    }
    if (/#[0-9a-fA-F]{3,8}\b|rgba?\(/.test(body)) failures.push(`${n}.css が色の値を持っている`);
    for (const value of outsideValues(body)) {
      unused.delete(`${n}: ${value}`);
      if (!knownValues[n]?.includes(value)) failures.push(`${n}.css が段の外の値を持っている: ${value}（字は --text-、余白は --gap- から選ぶ）`);
    }
  }
  for (const x of unused) failures.push(`段の外の値「${x}」は、もう無い（この検査の表から外す）`);
  failures.length ? bad(`画面の部品の境目: ${failures.join(" ／ ")}`)
    : ok(`部品の ${files.length} 個のファイルは、ページ・端末の控え・Konjaku… に触らず、字と色の値を持たず、字の大きさと余白を段から選ぶ（段の外は、残り ${Object.values(knownValues).flat().length}）`);
}
