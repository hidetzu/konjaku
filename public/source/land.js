// 同じ土地について「もう取ってあるもの」を管理する、ただ1か所。
//
// ⚠ **ここに DOM も地図も無い。** 場所を渡すと、取得済みなら即返し、
//   無ければ verify.js（取得の層）へ頼んで、取れたものを控えるだけ。
//   だから Node からそのまま呼べて、検査がブラウザを立てずに回せる
//   （words.js / photos.js / prov.js / land-cover-classes.js と同じ作り）。
//
// なぜ切り出したか（実測 2026-08-20・main = d410455・豊洲・375x667・Service Worker 無効）:
//   トップ              地形分類 2本 ／ 明治期ラスタ  5本 ／ 標高 1本 ／ 建物 1本
//   /peel（トップ経由）  地形分類 2本 ／ 明治期ラスタ 43本 ／ 標高 0本 ／ 建物 5本
//   ⚠ **地形分類を、遷移したあとにもう一度取っていた。**
//     トップで同じ座標の同じ答えを取り終えているのに、/peel が知らないだけだった。
//
// ⚠ **持ち主の分担**（docs/DOMAIN.md §5）
//     verify.js   外から取ってくる層。⚠ **ここは取り方を知らない**
//     ここ        取得済みを控える層。⚠ **画面はここだけを見る**
//     index.html / peel3d.js   置き方だけ。⚠ **取得の層を直接呼ばない**
(function (g) {
  "use strict";

  // 版。控えた形が変わったら上げる。⚠ **上げると前の版は読まれない**（混ざらない）
  //   ⚠ **v2（2026-10-03。`docs/adr/0109`）**: ⚠ 明治期の返りが変わった
  //     （⚠ 読み取れないときは value を入れず `unmatched`、⚠ 線型は `line`）。
  //     ⚠ **上げないと、⚠ 古い控えの「区分を特定できず」が代表回答に戻る。**
  const V = "v2";
  const PREFIX = "konjaku:land:" + V + ":";

  // ⚠ **小数5桁。URL の ll と同じ粒度**（index.html の共有リンク・peel3d.js の遷移が
  //   どちらも toFixed(5)）。★ の keyOf は4桁だが、⚠ **あちらは「同じ場所とみなす」ための
  //   丸めで、こちらは「同じ座標か」の照合**。⚠ 別の問いなので合わせない。
  //   並びも URL と同じ lat,lon にする（読んだときに突き合わせられる）。
  const key = (point) => g.KonjakuPoint.formatPoint(point);

  // sessionStorage は、使えないことがある（Safari のプライベート・容量超過・
  // 埋め込み枠での遮断）。⚠ **使えないだけで画面が壊れてはいけない**ので、
  // 読み書きは必ずここを通す。落ちたら「控えが無い」として扱う。
  const store = () => {
    try { return g.sessionStorage ?? null; } catch { return null; }
  };

  // ⚠ **壊れた控えは、無かったことにする。**例外を投げない。
  //   （古い版の残り・別のタブが書いた途中・手で書き換えられた、のどれでも同じ扱い）
  const read = (k) => {
    const s = store();
    if (!s) return null;
    let raw = null;
    try { raw = s.getItem(PREFIX + k); } catch { return null; }
    if (!raw) return null;
    try {
      const v = JSON.parse(raw);
      // 形が違うものを信じない。オブジェクトでなければ控えとして扱わない
      return v && typeof v === "object" && !Array.isArray(v) ? v : null;
    } catch { return null; }
  };

  const write = (k, field, value) => {
    const s = store();
    if (!s) return;
    const now = read(k) ?? {};
    now[field] = value;
    // 容量が尽きたら、控えないだけ。⚠ **画面は止めない**
    try { s.setItem(PREFIX + k, JSON.stringify(now)); } catch { /* 控えないだけ */ }
  };

  // ⚠ **取れなかったものを控えない。**
  //   控えると、一度つながらなかった土地が、その先ずっと「取れない土地」になる。
  //   掟: 取得できなかった ≠ 存在しなかった。
  // ⚠ 「資料の範囲外」は控える。⚠ **それは答えであって、失敗ではない。**
  const keepable = (v) => {
    if (!v || typeof v !== "object") return false;
    const UNREACHABLE = g.Konjaku?.STATE?.UNREACHABLE ?? "unreachable";
    if (v.state === UNREACHABLE) return false;
    // 一部だけ読めた回も控えない。⚠ **次に開いたとき、欠けたまま固まる**
    if (v.state === "partial") return false;
    if (v.artificialUnread) return false;
    return true;
  };

  // 取得の層のどれを呼ぶか。⚠ **ここに取り方を書かない**（verify.js が持つ）
  const SOURCE = {
    // 鍵は terrain のまま。開いているタブの控えに残っている
    terrain:    (point) => g.Konjaku.landform(point),
    meijiPoint: (point) => g.Konjaku.meiji(point),
    elevation:  (point) => g.Konjaku.elevation(point),
    photos:     (point) => g.Konjaku.photos(point),
  };

  // 同じ画面のうちに同じものを2回頼まれたら、1回にまとめる。
  // ⚠ **控えに入る前（取得中）にもう一度呼ばれる**ことがある（/peel は地形分類と
  //   写真をほぼ同時に頼む）。ここが無いと、控えがあっても本数が減らない。
  const inflight = new Map();

  async function get(field, point) {
    if (!SOURCE[field]) throw new Error("知らない項目: " + field);
    const k = key(point);
    const cached = read(k);
    if (cached && cached[field] !== undefined) return cached[field];

    const id = field + "@" + k;
    if (inflight.has(id)) return inflight.get(id);
    const p = (async () => {
      const v = await SOURCE[field](point);
      if (keepable(v)) write(k, field, v);
      return v;
    })().finally(() => inflight.delete(id));
    inflight.set(id, p);
    return p;
  }

  const landform    = (point) => get("terrain", point);
  const meijiPoint = (point) => get("meijiPoint", point);

  // ⚠ **明治期の読み取りを、⚠ 今昔の語彙へ直す**（2026-10-03。`docs/adr/0109`）。
  //
  // ⚠ **ここ 1 か所でやる。**⚠ **前は `/deep` と `/` が、⚠ それぞれ生の返りを解釈していた**
  //   （⚠ 同じ判断が 2 か所。掟 6）。⚠ **3 か所目もあった**（⚠ 年代を並べる節）。
  // ⚠ **`verify.js` は事実を返す**（⚠ 読めた／読めない・⚠ 何に分類した・⚠ 線型か）。
  //   ⚠ **画面は、⚠ ここが返したものを描くだけ。**⚠ **低レイヤーの状態を漏らさない。**
  //
  //   kind: "area"       ⚠ 面の分類が読めた。⚠ **代表回答に使えるのはこれだけ**
  //   kind: "structure"  ⚠ 線型地物（堤防）。⚠ **土地が何だったかの答えではない。**⚠ **捨てない**
  //   kind: "none"       ⚠ reason: unreachable / absent / unmatched / noClass
  //
  // ⚠ **`unmatched` と `noClass` を混ぜない**（掟 §1）。
  //   ⚠ `unmatched` … 凡例のどの色とも一致しない＝**読み取れなかった**
  //   ⚠ `noClass`   … その画素に色が無い＝**低湿地に該当しなかったか、取得対象外か**
  const toMeijiAnswer = (m) => {
    const S = g.Konjaku?.STATE ?? {};
    if (!m || m.state === S.UNREACHABLE) return { kind: "none", reason: "unreachable" };
    if (m.state === S.ABSENT) return { kind: "none", reason: "absent" };
    if (m.unmatched) return { kind: "none", reason: "unmatched" };
    if (!m.value) return { kind: "none", reason: "noClass" };
    if (m.line) return { kind: "structure", value: m.value };
    return { kind: "area", value: m.value };
  };
  const meijiAnswer = (point) =>
    meijiPoint(point).catch(() => null).then(toMeijiAnswer);
  const elevation  = (point) => get("elevation", point);
  const photos     = (point) => get("photos", point);

  // ---- 明治期の「面」（この範囲で何がどれだけあったか）----
  //
  // ⚠ **「点」とは別の入口・別のキー**（ADR 0030）。⚠ **混ぜない。**
  //   meijiPoint(point)  この地点は何だったか        キー 5 桁の lat,lon
  //   meijiArea(bounds)     この範囲で何がどれだけか    キー 5 桁の 西,南,東,北
  //   ⚠ **点の結果から面を推測しない。**⚠ **面を点の代用にしない。**
  //
  // ⚠ **控えるのは集計だけ**（2026-08-20。hidetzu/konjaku#126）。
  //   ⚠ **mask は控えない。**⚠ 実測: 豊洲で 1,310,720 バイト（1.25 MB）・渋谷で 1.00 MB。
  //     ⚠ **sessionStorage は約 5MB。**⚠ **2 地点で埋まる。**
  //   ⚠ **mask はメモリの中で画面へ渡すだけ。**⚠ 同じ画面のうちは inflight が効く。
  const areaKey = ({ northWest, southEast }, z) =>
    "area:" + z + ":" + [northWest.lon, southEast.lat, southEast.lon, northWest.lat].map((v) => v.toFixed(5)).join(",");

  // 控えてよい部分だけを取り出す。⚠ **mask を含めない**
  const areaSummary = (a) => ({
    tw: a.tw, th: a.th, x0: a.x0, y0: a.y0, z: a.z, waterPx: a.waterPx,
    classCounts: a.classCounts, classifiedPixels: a.classifiedPixels,
    transparentPixels: a.transparentPixels, unknownPixels: a.unknownPixels,
    tiles: a.tiles, ratio: a.ratio,
  });

  async function meijiArea(bounds, z = 16) {
    const id = areaKey(bounds, z);
    if (inflight.has(id)) return inflight.get(id);
    const p = (async () => {
      const a = await g.Konjaku.swaleArea(bounds, z);
      // ⚠ **読めないタイルが 1 枚でもある回は控えない**（掟: 取得できなかった ≠ 存在しなかった）。
      //   ⚠ 控えると、一度つながらなかった範囲がその先ずっと「読めない範囲」や、欠けたままの数になる。
      if (a && a.tiles && a.tiles.ok > 0 && !a.tiles.unreachable) write(id, "summary", areaSummary(a));
      return a;
    })().finally(() => inflight.delete(id));
    inflight.set(id, p);
    return p;
  }

  // 面の集計から、土地の区分だけを割合にする形へ直す（2026-12-30。Owner 判断。docs/adr/0109 の追記）。
  //   線で描かれたもの（堤防）は、画素の数が線の太さで決まる。土地の広さではないので、分母にも入れない。
  //   集計（控えるもの）は変えず、出すときに分ける。前に控えた値からも、同じ答えになる。
  //   返り: { 並び: [[区分, 画素数], …] 多い順, 分母: 並びの画素数の和, 線: 描かれている線の名前 }
  const areaShares = (a) => {
    const present = Object.entries(a.classCounts).filter(([, n]) => n > 0);
    const isLine = ([name]) => g.KonjakuSwale.isLine(name);
    const rankedShares = present.filter((x) => !isLine(x)).sort((x, y) => y[1] - x[1]);
    return { items: rankedShares, denominator: rankedShares.reduce((s, [, n]) => s + n, 0),
      line: present.filter(isLine).map(([name]) => name) };
  };

  // 写真の残っている年代。読めて、この点が白紙でないもの。古い順のまま。f は photos の返り。
  //   地図の帯も、読み物の見出しと絵も、これで数える。
  const remainingEras = (f) => (Array.isArray(f?.eras) ? f.eras : []).filter((e) => e.state === "ok" && !e.blank);
  // 読めなかった年代。「無い」（absent）は入れない。
  const unreadableEras = (f) => (Array.isArray(f?.eras) ? f.eras : []).filter((e) => e.state !== "ok" && e.state !== "absent");

  g.KonjakuLand = { V, PREFIX, key, areaKey, keepable, landform, meijiPoint, meijiAnswer,
                    toMeijiAnswer, elevation, photos, meijiArea, areaShares, remainingEras, unreadableEras };
})(typeof window === "undefined" ? globalThis : window);
