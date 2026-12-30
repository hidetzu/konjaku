// 散歩道（名前のある目印を、番号順につないだもの）の計算と字。DOM も地図も持たない。Node から呼べる。
//
// データは data/walk.json。土地の答え（地形・明治期・境目）は入っていない。
//   入れると、地図の答えと食い違う日が来る。開いたときに読んだものを、呼ぶ側が渡す。
//
// 点線は順番で、道案内ではない。距離は、目印から目印までの直線。
(function (g) {
  "use strict";

  const 置き場 = "./data/walk.json";

  // 「道の近く」とみなす、点線までの距離。測って出した値ではなく、決めた値。
  //   替えるのはここだけ。
  const 近いM = 1000;
  const 碑まで = 150;   // 「近くの碑」と言ってよい、目印からの距離。これも決めた値

  const 字 = {
    順番: "点線は順番です",
    次: (名, m) => `次は ${名}　約 ${m}m →`,
    読めない: "散歩道を、うまく読み込めませんでした",
    碑が読めない: "近くの碑を、うまく読み込めませんでした",
    境目が読めない: "土地の境目を、うまく読み込めませんでした",
    碑の断り: "碑があるからといって、ここが被災したとは限りません。",
    // ここから下は、まだ決まっていない字（仮）
    道: (名) => `${名}の散歩道`,
    何番目: (n, 総) => `${n} / ${総}`,
    前: "‹",
    前の読み: (名) => `前の目印　${名}`,
    はじめへ: "はじめの目印へ戻る",
    閉じる: "散歩道を閉じる",
    目印たち: (名) => `${名}の散歩道の目印`,
    碑: (名, 災害) => `近くの碑：${名}　${災害}`,
    碑の出典: "出典 国土地理院「自然災害伝承碑」",
  };

  const 数か = (v) => typeof v === "number" && Number.isFinite(v);
  const 目印か = (s, i) => !!s && s.n === i + 1 && typeof s.name === "string" && !!s.name
    && 数か(s.lat) && 数か(s.lon);
  const 道か = (w) => !!w && !!w.id && !!w.name && Array.isArray(w.stops) && w.stops.length >= 2
    && w.stops.every(目印か);

  // 取る は KonjakuStatic.取る（検査は偽物を渡せる）。
  //   { state: "ok", walks, note }   読めた
  //   { state: "unreachable" }       読めなかった。形が崩れているときも、ここ。
  // 「散歩道が無い」は返さない。無いと言えるのは、読めたうえで 近くの道 が null のときだけ。
  async function 読む(取る) {
    const r = await 取る(置き場).catch(() => null);
    const d = r && r.state === "ok" ? r.data : null;
    if (!d || !d.note || !Array.isArray(d.walks) || !d.walks.length || !d.walks.every(道か))
      return { state: "unreachable" };
    return { state: "ok", walks: d.walks, note: d.note };
  }

  // 点から点線までの距離（m）。数 km なら平面とみなせる
  const 線まで = (stops, lat, lon) => {
    const my = 111320, mx = my * Math.cos(lat * Math.PI / 180);
    const p = stops.map((s) => [(s.lon - lon) * mx, (s.lat - lat) * my]);
    let 最短 = Infinity;
    for (let i = 1; i < p.length; i++) {
      const [ax, ay] = p[i - 1], dx = p[i][0] - ax, dy = p[i][1] - ay, d2 = dx * dx + dy * dy;
      const t = d2 ? Math.min(1, Math.max(0, -(ax * dx + ay * dy) / d2)) : 0;
      最短 = Math.min(最短, Math.hypot(ax + t * dx, ay + t * dy));
    }
    return 最短;
  };

  const 直線 = (a, b) => g.KonjakuMonument.距離(a.lat, a.lon, b.lat, b.lon);

  const 丸め = (m) => Math.round(m / 10) * 10;

  // その場所の近くを通る道。無ければ null
  //   n は、いちばん近い目印の番号
  function 近くの道(walks, lat, lon, 上限 = 近いM) {
    const 候補 = walks.map((walk) => ({ walk, m: 線まで(walk.stops, lat, lon) }))
      .filter((x) => x.m <= 上限).sort((a, b) => a.m - b.m)[0];
    if (!候補) return null;
    const ここ = { lat, lon };
    const n = 候補.walk.stops.reduce((a, b) => (直線(ここ, b) < 直線(ここ, a) ? b : a)).n;
    return { ...候補, n };
  }

  // ならではの 1 行を、いま配っている碑のデータと、いまの境目の計算から作る。
  //   データが持つのは「どれを出すか」だけ。文を写すと、元が変わったときに食い違う。
  //   返り: { 文, 断り, 出典 } ／ 言えないときは null ／ 読めなかったときは { 文: 読めなかったという字 }
  //   取る は KonjakuStatic.取る、境目 は (lon, lat) => Konjaku.border(lon, lat)
  async function ならでは(stop, { 取る, 境目 }) {
    const o = stop.one, A = g.KonjakuAnswer, M = g.KonjakuMonument;
    if (!o) return null;
    if (o.from === "monument") {
      const 引く = async (p) => { const r = await 取る(p); if (r.state !== "ok") throw new Error(r.why); return r.data; };
      const r = await M.nearby(stop.lon, stop.lat, 引く, { radiusM: 碑まで, limit: Infinity });
      if (r.state === "unreachable") return { 文: 字.碑が読めない };
      const m = r.items.find((x) => x.id === o.id);
      return m ? { 文: 字.碑(m.name, m.disasterName.replace(/<br>/g, " ").trim()), 断り: 字.碑の断り, 出典: 字.碑の出典 } : null;
    }
    const b = await 境目(stop.lon, stop.lat).catch(() => null);
    if (!b || b.state === "unreachable") return { 文: 字.境目が読めない };
    if (!b.ok || !b.value || 丸め(b.m) === 0) return null;   // 「0m に境目があります」は、読んでも分からない
    return { 文: A.BORDER.一行(b.方角, A.距離の字(b.m), b.value), 断り: A.BORDER.断り, 出典: A.BORDER.出典 };
  }

  // 押された目印の中身。答え（KonjakuAnswer.lines の返り）と ならでは（上の返り）は、
  //   届いたものから渡して描き直す。届く前は null のまま。
  function 中身(walk, n, { note = "", 答え = null, ならでは: 一言 = null } = {}) {
    const 総 = walk.stops.length, s = walk.stops[n - 1];
    if (!s) return null;
    const 前 = walk.stops[n - 2] ?? null, 次 = walk.stops[n] ?? null;
    const m = 次 ? 丸め(直線(s, 次)) : null;
    return {
      n, 総, 名前: s.name, lat: s.lat, lon: s.lon,
      道: 字.道(walk.name), 何番目: 字.何番目(n, 総), 順番: 字.順番, 閉じる: 字.閉じる,
      答え, ならでは: 一言, 出典: note,
      前: 前 && { n: 前.n, 字: 字.前, 読み: 字.前の読み(前.name) },
      // 終わりの目印でも、口は残す。消すと、押していた人の居場所がなくなる
      次: 次 ? { n: 次.n, m, 字: 字.次(次.name, m) } : { n: 1, m: null, 字: 字.はじめへ },
    };
  }

  // 地図に置く番号の印。画面の座標は、地図を持つ側が決める（px は [x, y] を返す）
  const 印 = (walk, 選択, px) => ({
    読み: 字.目印たち(walk.name), 選択,
    目印: walk.stops.map((s) => { const [x, y] = px(s.lat, s.lon); return { n: s.n, 名前: s.name, x, y }; }),
  });

  g.KonjakuWalk = { 置き場, 近いM, 碑まで, 字, 読む, 近くの道, ならでは, 中身, 印 };
})(typeof window === "undefined" ? globalThis : window);
