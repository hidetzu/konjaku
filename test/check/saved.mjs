// 静的検査 — 保存した場所の控え（⚠ **何を保存し、⚠ どこに置き、⚠ 何を送らないか**）
//
// ⚠ **`public/source/saved/saved-places.js` は DOM も地図も持たない**（`.claude/rules/javascript.md`）。
//   ⚠ **だからここで、⚠ ブラウザ抜きで実際に動かして確かめられる。**
//   ⚠ **字面を見るだけの検査にしない**（⚠ 字面は、⚠ 中身を消しても残る）。
//
// ⚠ **守っているのは 3 つ**:
//     ⚠ 同じ場所を二重に持たない（⚠ 地図の中心は指で動くので、⚠ 厳密一致では防げない）
//     ⚠ 置き場が読めないことと、⚠ 1 件も無いことを分ける（`CLAUDE.md` §1）
//     ⚠ 控えに、⚠ こちらへ送る仕掛けが無い

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT, ok, bad, head, BLOCK_COMMENT, LINE_COMMENT, listPublic, htmlFiles } from "./lib.mjs";
import { loadScript } from "../unit/lib.mjs";

head("保存した場所");

const NEXT = join(ROOT, "public");
const src = readFileSync(join(NEXT, "source/saved/saved-places.js"), "utf8");

// ⚠ **実際に動かす。**⚠ **classic script なので、⚠ 別の器を作って評価する。**
// ⚠ **器に、⚠ ブラウザにも Node にも在るものだけを渡す。**
//   ⚠ **`saved-places.js` が使ってよいのは、⚠ ここに書いたものだけ**という宣言でもある。
//   ⚠ **DOM も `localStorage` も渡さない。**⚠ 渡すと、⚠ 依っていても気づけない。
const { KonjakuSaved: S, KonjakuDisplacement } = loadScript(["domain/point.js", "domain/displacement.js", "source/saved/saved-places.js"], {
  TextEncoder, TextDecoder,
  btoa: (s) => Buffer.from(s, "binary").toString("base64"),
  atob: (s) => Buffer.from(s, "base64").toString("binary"),
});

{
  // ---- 書く直前に読み直し、自分の変更だけを当てる（docs/adr/0065 の追記） ----
  //   画面どうしの食い違いは実描画（2 つのタブ）が見る。ここは、読めないときに書かないこと。
  const a = { lon: 139.7967, lat: 35.6553, at: 1 }, b = { lon: 139.9020, lat: 35.6540, at: 2 };
  const storage = (text, breakIt = {}) => ({ text, written: 0,
    getItem() { if (breakIt.load) throw new Error("読めない"); return this.text; },
    setItem(k, v) { if (breakIt.write) throw new Error("容量切れ"); this.text = v; this.written++; } });
  const add = (l) => S.add(l, b);
  const normal = storage(JSON.stringify([a])), r1 = S.update(normal, add);
  const isSecond = S.update(normal, add);
  const hasFailed = [storage("{"), storage('{"a":1}'), storage(JSON.stringify([a]), { load: true })];
  const before = hasFailed.map((s) => s.text), r2 = hasFailed.map((s) => S.update(s, add));
  const notYet = storage(null); S.update(notYet, add);
  // 一部の行だけ読めない。読める行が 0 件になっても、外す・足すができ、読めない行は残る
  const nameOnly = { name: "x" }, partial = storage(JSON.stringify([a, nameOnly])), beforePartial = partial.text;
  const detach = S.update(partial, (l) => S.remove(l, a)), rest = partial.text;
  const restore = S.update(partial, (l) => S.putBack(l, a, null)), returned = partial.text;
  detach.ok && restore.ok && rest === JSON.stringify([nameOnly]) && returned === beforePartial
    ? ok("一部の行だけ読めない控えは、読める行が 0 件になっても書けて、読めない行を残す")
    : bad(`一部の行だけ読めない控えの変え方が違う（${JSON.stringify([detach, rest, restore, returned])}）`);
  const full = storage(JSON.stringify([a]), { write: true }), r3 = S.update(full, add);
  r1.ok && JSON.parse(normal.text).length === 2 && isSecond.ok && normal.written === 1
    && notYet.text && JSON.parse(notYet.text).length === 1
    && r2.every((r) => !r.ok && r.list === null) && hasFailed.every((s, i) => s.text === before[i] && !s.written)
    && !r3.ok && JSON.parse(full.text).length === 1
    ? ok("控えは、書く直前に読み直して変える（読めない 3 通りでは書かない・変わらなければ書かない・書けなければ失敗を返す）")
    : bad(`控えの変え方が違う（${JSON.stringify([r1, isSecond, r2, r3, normal.written, hasFailed.map((s) => s.text)])}）`);
}

{
  // ---- 控えに書く口は 1 つだけ（順番を待ち、読めたかを見てから書く change） ----
  const stripComments = (f) => readFileSync(join(ROOT, "public", f), "utf8").replace(BLOCK_COMMENT, " ").replace(LINE_COMMENT, "$1");
  const whole = listPublic(/\.(js|html)$/, ["source/saved/saved-places.js"]);
  const offenders = [];
  const mainPart = stripComments("source/saved/saved-places.js");
  if ((mainPart.match(/\.(setItem|removeItem|clear)\(/g) ?? []).length !== 1) offenders.push("saved-places.js に、置き場を触る所が 2 つ以上ある");
  if ((mainPart.match(/(?<!function )\bsave\(/g) ?? []).length !== 1 || !/function update[\s\S]*?if \(!r\.canWrite\) return[\s\S]*?\bsave\(/.test(mainPart))
    offenders.push("saved-places.js の save を、update の外で呼んでいる");
  // 順番を待たずに書くと、ほかのタブの変更を消す。update を呼ぶのは change の中だけ
  const changeBody = mainPart.match(/const change = [\s\S]*?\n\}\);/)?.[0] ?? "";
  const countCalls = (t) => (t.match(/(?<!function )\bupdate\(/g) ?? []).length;
  if (!/locks\.request\(/.test(changeBody) || countCalls(changeBody) !== 2 || countCalls(mainPart) !== 2) offenders.push("saved-places.js の update を、change の外で呼んでいる");
  for (const f of whole) {
    const text = stripComments(f);
    if (/\b(KonjakuSaved|S)\??\.update\b/.test(text) || /\{[^}]*\b(update|save)\b[^}]*\}\s*=\s*[\w.]*(KonjakuSaved|\bS\b)/.test(text)) offenders.push(`${f} が、順番を待たずに書く update を使う`);
    if (/\b(KonjakuSaved|S)\.save\(/.test(text)) offenders.push(`${f} が save を直に呼ぶ`);
    if (/konjaku-next-saved/.test(text) || /(setItem|removeItem)\(\s*(KonjakuSaved|S)\.KEY/.test(text)) offenders.push(`${f} が控えの鍵を直に触る`);
    if (/localStorage\.clear\(/.test(text)) offenders.push(`${f} が置き場を丸ごと消す`);
  }
  offenders.length ? bad(`壊れた控えを上書きしうる口がある: ${offenders.join(" ／ ")}`)
    : ok(`控えに書く口は saved-places.js の change 1 つだけ（ほかの ${whole.length} ファイルを見た。順番を待ち、読めなければ書かない）`);
}

{
  // ---- 外したものを、元の並びへ戻す ----
  const [a, b, c, d] = [4, 3, 2, 1].map((at) => ({ lon: 139 + at / 10, lat: 35, at }));
  const items = (l) => l.map((r) => r.at).join("");
  const output = [S.putBack([a, c], b, c), S.putBack([a, b], c, null), S.putBack([d, a, c], b, c),
    S.putBack([a, d], b, c), S.putBack([a, b, c], { ...b }, c)].map(items).join(" ");
  output === "432 432 1432 431 432"
    ? ok("外したものは、元の並びへ戻る（途中・最後・上に足されたあと・次も外されたあと・もう在るとき）")
    : bad(`外したものの戻り方が違う: ${output}`);
}

{
  // ---- 保存のボタンの字は、どの画面でも同じ ----
  const sentence = (f) => readFileSync(join(ROOT, "public", f), "utf8").replace(/<!--[\s\S]*?-->/g, "");
  const name = loadScript("text/answer.js").KonjakuAnswer.SAVE.name;
  const differing = [["index.html", `id="saveMark">☆</span><span>${name}<`], ["saved.html", `「☆ ${name}」を押すと`], ["privacy.html", `「${name}」と「`]]
    .filter(([f, text]) => !sentence(f).includes(text)).map(([f]) => f);
  const old = htmlFiles.filter((f) => sentence(f).includes("あとで読む"));
  !differing.length && !old.length
    ? ok(`保存のボタンの字は、地図・一覧・ポリシーで同じ（☆ ${name}）`)
    : bad(`保存のボタンの字がそろっていない: ${[...differing, ...old].join("・")}`);
}

{
  // ---- ⚠ ① 同じ場所を二重に持たない ----
  // ⚠ **地図の中心は指で少し動く。**⚠ **厳密一致では、⚠ 同じ交差点が何件も溜まる。**
  const TOYOSU = { lon: 139.7967, lat: 35.6553, at: 1 };
  const adjacent = { lon: 139.7968, lat: 35.6553, at: 2 };   // ⚠ 約 9m
  const URAYASU = { lon: 139.9020, lat: 35.6540, at: 3 };
  let l = S.add(S.add([], TOYOSU), adjacent);
  const duplicate = l.length;
  l = S.add(l, URAYASU);
  const another = l.length;
  const head = l[0] === URAYASU;
  const neighborIsSame = !!S.findAt([TOYOSU], adjacent);
  const farIsAnother = !S.findAt([TOYOSU], URAYASU);
  duplicate === 1 && another === 2 && head && neighborIsSame && farIsAnother
    ? ok(`同じ場所は二重に持たない（⚠ 約 9m 離れた点は同じ ／ ⚠ ${Math.round(KonjakuDisplacement.distanceBetween(TOYOSU, URAYASU))}m は別 ／ ⚠ 新しいものが先頭）`)
    : bad(`保存の控えが、⚠ 同じ場所を二重に持つか、⚠ 並びが違う（二重=${duplicate} 別=${another} 先頭=${head} 隣=${neighborIsSame} 遠い=${farIsAnother}）`);
}

{
  // ---- ⚠ ② 「読めなかった」と「1 件も無い」を分ける ----
  // ⚠ **混ぜると、⚠ 保存したのに消えたのか、⚠ まだ保存していないのかが分からなくなる。**
  const empty = S.load({ getItem: () => null });
  const broken = S.load({ getItem: () => "{" });
  const notArray = S.load({ getItem: () => '{"a":1}' });
  const withoutCoordinates = S.load({ getItem: () => '[{"name":"x"},{"lon":139,"lat":35}]' });
  const allWithoutCoordinates = S.load({ getItem: () => '[{"name":"x"}]' });
  empty.ok && empty.list.length === 0 && empty.canWrite
    && !broken.ok && !notArray.ok && !broken.canWrite && !notArray.canWrite
    && !allWithoutCoordinates.ok && allWithoutCoordinates.canWrite
    && withoutCoordinates.ok && withoutCoordinates.list.length === 1
    ? ok("保存の控えは、⚠ 「読めなかった」と「1 件も無い」を分ける（⚠ 座標の無い記録は捨てる）")
    : bad(`保存の控えが、⚠ 読めなかったことと 1 件も無いことを混ぜている（空=${empty.ok}/${empty.list.length} 壊れ=${broken.ok} 配列でない=${notArray.ok} 座標なし=${withoutCoordinates.ok}/${withoutCoordinates.list.length}）`);
}

{
  // ---- ⚠ ③ 置き場に書けなかったら、⚠ 失敗を返す ----
  // ⚠ **握りつぶすと、⚠ 保存できていないのに「保存ずみ」と出る。**
  const box = {}, wrote = S.save({ setItem: (k, v) => { box[k] = v; }, getItem: (k) => box[k] ?? null }, []);
  const isSilent = S.save({ setItem: () => {}, getItem: () => null }, []);   // 投げずに、書いてもいない
  const cannotSave = S.save({ setItem: () => { throw new Error("満杯"); } }, []);
  wrote === true && cannotSave === false && isSilent === false
    ? ok("保存の控えは、⚠ 置き場に書けなかったことを握りつぶさない")
    : bad(`保存の控えが、⚠ 書き込みの失敗を握りつぶしている（書けた=${wrote} 書けない=${cannotSave} 黙って書かない=${isSilent}）`);
}

{
  // ---- ⚠ ④ 控えを、⚠ こちらへ送らない ----
  // ⚠ **このサービスは「地名も座標も送らない」を設計にしている**（`server/worker.js`）。
  //   ⚠ **保存の控えは、⚠ 地名と座標そのもの。**⚠ **送る仕掛けを持たせない。**
  const send = /\bfetch\s*\(|XMLHttpRequest|sendBeacon|WebSocket|navigator\.connection/;
  send.test(src)
    ? bad("保存の控えに、⚠ 外へ送る仕掛けが入っている（⚠ 地名と座標そのものなので、⚠ 送らない）")
    : ok("保存の控えは、⚠ 外へ送る仕掛けを持たない（⚠ 端末の中だけ）");
}

{
  // ---- ⚠ ⑤ 市区町村の表 ----
  // ⚠ **町名だけでは、⚠ どこの町か分からない**（⚠ 利用者役 3 名中 1 名: 「猫実」が浦安だと分からない）。
  // ⚠ **市区町村名だけでも足りない。**⚠ **1,919 件のうち 27 件が重なる**（⚠ 府中市・伊達市 ほか）。
  //   ⚠ **重なるものにだけ都道府県を足す**（⚠ 判定は `scripts/build-muni.mjs` の事前処理）。
  //
  // ⚠ **ここで見るのは、⚠ 表そのものの主張が守られているか。**
  //   ⚠ **件数は書かない**（⚠ 走者が名乗る。`CLAUDE.md` §6）。⚠ **表から数える。**
  let t = null;
  try { t = JSON.parse(readFileSync(join(NEXT, "data", "muni.json"), "utf8")); } catch { /* 下で落とす */ }
  if (!t?.muni) {
    bad("市区町村の表が無いか、読めない（⚠ `node scripts/build-muni.mjs` で作る）");
  } else {
    const name = Object.values(t.muni);
    const count = new Map();
    for (const v of name) count.set(v, (count.get(v) ?? 0) + 1);
    const overlapping = [...count].filter(([, n]) => n > 1).map(([k]) => k).sort();
    const declared = [...(t.unresolved ?? [])].sort();
    // ⚠ **残っている重なりを、⚠ 表が自分で申告しているか。**⚠ **黙って持たない。**
    const isSame = overlapping.length === declared.length && overlapping.every((v, i) => v === declared[i]);
    isSame
      ? ok(`市区町村の表は、⚠ 残っている同名を自分で申告している（⚠ ${name.length} 件中 ${overlapping.length} 件 ／ ⚠ ${overlapping.join("・") || "無し"}）`)
      : bad(`市区町村の表の同名が、⚠ 申告と合っていない（⚠ 実際 ${overlapping.join("・") || "無し"} ／ ⚠ 申告 ${declared.join("・") || "無し"}）`);

    // ⚠ **出典が無い表を配らない**（⚠ 確かめようがない）
    t.source?.url && t.source?.name && t.source?.retrieved_at
      ? ok(`市区町村の表は、⚠ 出典と取得日を名乗る（${t.source.name} ／ ${t.source.retrieved_at}）`)
      : bad("市区町村の表に、⚠ 出典か取得日が無い（⚠ どこから来た表か確かめられない）");
  }
}

{
  // ---- ⚠ ⑥ 別の端末へ手渡す ----
  // ⚠ **サーバに置かない**（`docs/adr/0048` の 3）。⚠ **URL に載せて渡す。**
  // ⚠ **`saved-places.js` は DOM も圧縮も持たない。**⚠ **圧縮は渡してもらう**
  //   （⚠ ブラウザは `CompressionStream`、⚠ ここは `node:zlib`）。
  //   ⚠ **持たせると、⚠ 検査がブラウザ抜きで回せなくなる。**
  const { gzipSync, gunzipSync } = await import("node:zlib");
  const gz = (t) => gzipSync(Buffer.from(t, "utf8"), { level: 9 }).toString("base64url");
  const ungz = (t) => gunzipSync(Buffer.from(t, "base64url")).toString("utf8");
  // ⚠ **座標は、⚠ 細かい桁まで入れる。**⚠ **キリのよい値だと、⚠ 桁を落としても気づけない**
  //   （⚠ 実際に踏んだ: ⚠ 0.01 刻みだと 2 桁に丸めても同じ値になり、⚠ 素通りした）。
  //   ⚠ **桁は 50m の判定（`SAME_M`）に効く。**⚠ **2 桁だとおよそ 1km で、⚠ 別の場所が同じになる。**
  // ⚠ **明治期は半分だけ持たせる**（⚠ 控えていない行が null のまま戻ることも見る。`docs/adr/0122`）。
  const create = (n) => Array.from({ length: n }, (_, i) => ({
    lat: 35.65531 + i * 0.01234, lon: 139.79672 + i * 0.01234,
    name: "東京都江東区豊洲三丁目", value: "旧水部", at: 1756400000000 + i * 86400000,
    meiji: i % 2 ? "河川・湖沼・海面" : null }));

  const raw = await S.toText(create(50), null);
  const packedText = await S.toText(create(50), gz);
  const restoredRaw = await S.fromText(raw, null);
  const restoredPacked = await S.fromText(packedText, ungz);
  // ⚠ **件数だけを見ない。**⚠ **中身も戻っているかを見る**
  //   （⚠ 実際に踏んだ: ⚠ **名前を捨てても件数は 50 のままで、⚠ 素通りした**）。
  //   ⚠ **座標は 5 桁で丸めて渡している**（⚠ おおよそ 1m）ので、⚠ **こちらも丸めて比べる。**
  const original = create(50);
  const isIntact = (returned) => Array.isArray(returned) && returned.length === original.length &&
    original.every((r, i) => {
      const b = returned[i];
      return b && Number(r.lat.toFixed(5)) === b.lat && Number(r.lon.toFixed(5)) === b.lon &&
             r.name === b.name && r.value === b.value && r.at === b.at && r.meiji === b.meiji;
    });
  isIntact(restoredRaw) && isIntact(restoredPacked) && packedText.length < raw.length
    ? ok(`保存した場所は、⚠ 名前も年代も明治期の区分も欠けずに URL で渡して戻せる（⚠ 50 件で 生 ${raw.length} 文字 → 圧縮 ${packedText.length} 文字）`)
    : bad(`保存した場所が、⚠ URL から欠けずに戻らない（生 ${JSON.stringify(restoredRaw?.[0])} / 圧縮 ${JSON.stringify(restoredPacked?.[0])}）`);

  // サーバに置かずに URL で渡せるのは、50 件が 2,000 文字（どのブラウザでも通る長さ）に収まるから。
  //   同じ町名を並べると、圧縮が効きすぎて測れない。町名も区分も時刻もばらす。
  const town = ["東京都江東区豊洲三丁目", "東京都墨田区向島二丁目", "大阪府大阪市西区川口", "神奈川県横浜市中区山下町", "福岡県福岡市博多区住吉",
    "北海道札幌市北区北七条", "愛知県名古屋市熱田区神宮", "宮城県仙台市青葉区国分町", "千葉県浦安市堀江", "石川県金沢市主計町"];
  const minutes = ["旧水部", "氾濫平野", "台地・段丘", "盛土地・埋立地", "自然堤防", "砂州・砂丘", "後背低地"];
  const breakUp = Array.from({ length: 50 }, (_, i) => ({
    lat: 35 + (i * 0.13717) % 8, lon: 135 + (i * 0.91153) % 8, name: town[i % 10], value: minutes[i % 7],
    at: 1756400000000 + i * 8220137, meiji: i % 2 ? "河川・湖沼・海面" : null }));
  const lengthOf = (await S.toText(breakUp, gz)).length;
  lengthOf < 2000 ? ok(`保存した場所 50 件は、URL で渡せる 2,000 文字に収まる（${lengthOf} 文字）`)
    : bad(`保存した場所 50 件が、URL で渡せる 2,000 文字を超えた（${lengthOf} 文字）`);

  // ⚠ **明治期は末尾に足しただけで、⚠ 版は上げていない**（2026-11-21。`docs/adr/0122`）。
  //   ⚠ **両向きを見る。**
  //   ⚠ 前の端末が出した 5 つの並びを、⚠ いまの受け手が読める（明治期は null）。
  //   ⚠ いまの並びの先頭 5 つが、⚠ 前の受け手の読む順のまま（⚠ 前の受け手は 6 つ目を捨てる）。
  {
    const previousText = "1" + Buffer.from(JSON.stringify([[35.65531, 139.79672, "豊洲", "旧水部", 100]]), "utf8")
      .toString("base64url");
    const fromFront = await S.fromText(previousText, null);
    const currentOrder = JSON.parse(Buffer.from(raw.slice(1), "base64url").toString("utf8"));
    const firstFive = currentOrder[1].slice(0, 5), base1 = create(2)[1];
    fromFront?.length === 1 && fromFront[0].name === "豊洲" && fromFront[0].at === 100 && fromFront[0].meiji === null
      && currentOrder.every((r) => r.length === 6)
      && firstFive[2] === base1.name && firstFive[3] === base1.value && firstFive[4] === base1.at && currentOrder[1][5] === base1.meiji
      ? ok("明治期を足した手渡しは、⚠ 前の端末の字も読め、⚠ 前の受け手が読む 5 つの順も変えていない")
      : bad(`明治期を足した手渡しが、⚠ 前の形と食い違う（前から ${JSON.stringify(fromFront)} / いまの 2 件目 ${JSON.stringify(currentOrder[1])}）`);
  }

  // ⚠ **知らない版を、⚠ 黙って空にしない**（⚠ 「0 件だった」と読ませない）
  const unknownArgs = await S.fromText("9abc", ungz);
  const broken = await S.fromText("1***", ungz);
  unknownArgs === null && broken === null
    ? ok("手渡しの字が読めないときは、⚠ 空ではなく「読めない」を返す")
    : bad(`読めない字を、⚠ 空として返している（知らない版 ${JSON.stringify(unknownArgs)} / 壊れ ${JSON.stringify(broken)}）`);

  // ⚠ **混ぜるのは足すだけ。**⚠ **消さない。**⚠ **先に見つけたほうを残す。**
  const current = [{ lat: 35, lon: 139, name: null, value: "旧水部", at: 200, meiji: null }];
  const received = [{ lat: 35.0001, lon: 139.0001, name: "豊洲", value: "旧水部", at: 100, meiji: "泥地" },
                { lat: 36, lon: 140, name: "別", value: "低地", at: 300 }];
  const m = S.merge(current, received);
  const sameItem = m.list.find((r) => Math.abs(r.lat - 35) < 0.001);
  m.list.length === 2 && m.added === 1 && m.duplicated === 1
    && sameItem.at === 100 && sameItem.name === "豊洲" && sameItem.meiji === "泥地"
    ? ok("手渡しを混ぜると、⚠ 足すだけで消さない（⚠ 先に見つけた時刻を残し、⚠ 名前と明治期の区分は在るほうを採る）")
    : bad(`手渡しの混ぜ方が違う（${m.list.length} 件・足した ${m.added}・重なった ${m.duplicated}・at ${sameItem?.at}・name ${sameItem?.name}・meiji ${sameItem?.meiji}）`);

  // ⚠ **一覧の 1 行は、⚠ 出典を名乗る**（2026-11-21。Owner 判断。`docs/adr/0122`）。
  //   ⚠ **控えていない行には何も出さない**（⚠ 「無かった」と言わない）。
  {
    const A = loadScript("text/answer.js").KonjakuAnswer;
    const returnedValue = A?.savedPast?.("田");
    const text = returnedValue ? returnedValue.sourceLabel + returnedValue.landClass : null;
    const empty = [null, undefined, ""].map((v) => A?.savedPast?.(v));
    text === `${A?.SOURCE?.meiji}では 田` && /^明治期の地図/.test(text) && returnedValue.landClass === "田"
      && empty.every((v) => v === null)
      ? ok(`一覧の明治期の行は出典を名乗り（「${text}」）、⚠ 控えていない行には何も出さない`)
      : bad(`一覧の明治期の行が違う（「${text}」／ 空のとき ${JSON.stringify(empty)}）`);
  }

  // ⚠ **座標が無いものは渡さない**（⚠ 戻れない記録を混ぜない）
  const withoutCoordinates = await S.fromText(await S.toText(
    [{ lat: NaN, lon: 139, name: "x", value: "y", at: 1 }, ...create(1)], null), null);
  withoutCoordinates?.length === 1
    ? ok("手渡しは、⚠ 座標の無い記録を渡さない")
    : bad(`座標の無い記録を渡している（${withoutCoordinates?.length} 件）`);
}
