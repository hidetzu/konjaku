// 検証器 — 座標から「事実」を取り出す。
//
// このプロジェクトの中心は地図ではなく、判定に根拠を要求する仕組みのほう。
// ここが返すのは「答え」ではなく、**根拠つきの事実の集合**である。
//
// 原則（掟: 根拠のないことは書かない / 掟: 確率を出さない。実測値そのものを出す）:
//   - 出すのは実測値そのものと、その取り方と、既知の限界だけ
//   - 確率は出さない。「確信度85%」の85に根拠が無ければ、
//     それは検証器の顔をした生成でしかない
//   - 断定できないものは断定しない（「該当なし」は「陸だった」ではない）
//   - **取れなかったことを「無い」と言わない**（掟: 取れなかったを「無い」と言わない）
//
// 事実の形:
//   { key, label, value, method, evidence, caveat, ok, state }
//     method   : ⚠ **画面に出る字ではなく、鍵**（"read" | "readVector" | "calc" | "est"）。
//                いまの画面は出していない
//                ⚠ **いま実際に使っているのは "read" と "readVector" だけ**
//     evidence : 参照したタイル・画素・生の値。**読めたときだけ入る**
//     caveat   : そのデータ固有の限界（無ければ null）
//     state    : "ok" | "absent" | "unreachable" | "partial"

(function (global) {
  "use strict";

  const GSI = "https://cyberjapandata.gsi.go.jp/xyz";

  // ---- 取得結果の3状態（掟: 取れなかったを「無い」と言わない）----
  //   ok          … 読めた
  //   absent      … サーバが「無い」と答えた（404）。データが本当に存在しない
  //   unreachable … 読めなかった（通信断・タイムアウト・CORS拒否・403・5xx）
  //
  // ここを区別していなかったため、GSI への通信が落ちただけの豊洲に
  // 「整備対象外」「標高データが無い」「空中写真は残っていない」と、
  // しかも根拠UI付きで書いていた。最も権威ありげな見た目で最も誤ったことを言う状態。
  // 判定の厳密さ（meiji() が a===0 で黙ること）を、通信層にも通す。
  //
  // ⚠ **403 を absent に入れない。** 拒まれたのは「見せてもらえなかった」であって、
  //   「そこにデータが無い」の証拠ではない（掟: 取れなかったを「無い」と言わない）。
  //   国土地理院の資料にも、403 を不在として読んでよいという記述は無い。
  //   実測（2026-08-16 / 5地点 × 6経路 = 30本）では、不在の応答は全部 404 で、
  //   403 は 0 本だった。つまりここを 404 だけに絞っても、整備範囲外の土地
  //   （札幌・帯広など）の「整備対象外」表示は変わらない。
  const OK = "ok", ABSENT = "absent", UNREACHABLE = "unreachable";

  // タイムアウト。GSI は通常 0.1〜0.3 秒で返る（判定確定まで実測 約280ms）。
  // 8秒はその20倍以上の余裕があり、地下鉄・低速回線でも取れるものは取れる。
  // 一方で、無応答のまま「判定中…」で固まる時間の上限をここで決めている
  // （以前は上限が無く、25秒待っても復帰手段が無かった）。
  //   数は static-json.js が持つ。
  const { TIMEOUT_MS } = global.KonjakuStatic;

  // 明治期の土地を「面」で数えるときの、中心からの半径（m）。**変えるのはここ 1 行だけ。**
  //
  // ⚠ **見えている範囲（約 490m 四方）に合わせていない。** 合わせると、
  //   端末の画面幅で数える範囲が変わり、**同じ場所なのに割合が端末ごとに変わる**
  //   （掟4: 数字は必ず主張範囲の分母で書く。その分母が端末依存になってはいけない）。
  //   固定にしたうえで、**数えた範囲は写真に白い枠で描く**（言葉ではなく枠で示す）。
  // ⚠ SPEC §3 は明治期を「かなりの位置誤差を含むため**街区単位まで**」としている。
  //   100m（＝約 200m 四方）はその辺り。細かくすると位置誤差より小さい話をすることになる。
  // ⚠ **値を変えたら首位が入れ替わることがある。** 実測（2026-08-17 / 浦安）:
  //     100m（200m 四方） … 荒地 47.9% / 泥地 43.8%
  //     250m（500m 四方） … 泥地 47.6% が首位
  //   変えるときは、いくつかの地点を同じ半径で測り、
  //   地点ごとの答えがどう動くかを見てから決める。
  // ⚠ 実行中にも変えられる（`Konjaku.AREA.halfM = 250` → もう一度場所を選ぶ）。
  //   手元で見比べるためのもので、画面から触らせる気は無い。
  const AREA = { halfM: 100 };

  // 明治期の低湿地の14区分と、1画素の分類は **swale.js の1か所**にある。
  // ⚠ ここに書き写さない。同じ表が 4 か所に散っていて、`check.mjs` の突き合わせからも
  //   1 か所（build-water.js）が漏れていた（2026-08-17 に寄せた）。
  //   ⚠ build-water.js は 2026-10-10 に消した（hidetzu/konjaku#538）。
  const SWALE = KonjakuSwale.SWALE;

  const ERAS = [
    { id: "ort_riku10", label: "1936–42", sub: "陸軍撮影", ext: "png", min: 13, max: 18 },
    { id: "ort_USA10", label: "1945–50", sub: "米軍撮影", ext: "png", min: 10, max: 17 },
    { id: "ort_old10", label: "1961–69", sub: "", ext: "png", min: 10, max: 17 },
    { id: "gazo1", label: "1974–78", sub: "", ext: "jpg", min: 10, max: 17 },
    { id: "gazo2", label: "1979–83", sub: "", ext: "jpg", min: 10, max: 17 },
    { id: "gazo3", label: "1984–86", sub: "", ext: "jpg", min: 10, max: 17 },
    { id: "gazo4", label: "1987–90", sub: "", ext: "jpg", min: 10, max: 17 },
  ];

  // 最新の空中写真。
  //
  // ⚠ ERAS には入れない。photos() が答えるのは「**残っている**空中写真」＝過去の話で、
  //   そこに現在を混ぜると年代数（「7年代を確認」）の意味が変わる。
  //   現在の写真は判定の材料ではなく、並べて見せるときの右端でしかない。
  const LATEST = { id: "seamlessphoto", label: "現在", sub: "最新の空中写真",
    ext: "jpg", min: 2, max: 18 };

  // ---- タイル座標 ----
  const { 横, 縦, 位置, タイル幅m, 面の中 } = global.KonjakuGeo;
  function tileOf(point, z) {
    const { x: xf, y: yf } = 位置(point, z);
    const x = Math.floor(xf), y = Math.floor(yf);
    return { x, y, px: Math.floor((xf - x) * 256), py: Math.floor((yf - y) * 256), z };
  }

  // ---- 画像タイル ----
  // Image の onerror では 404 と通信失敗を区別できない。だから fetch で取り、
  // HTTP のステータスを見てから画像に起こす。返すのは { state, image, status }。
  //
  // 失敗（unreachable）はキャッシュに残さない。残すと再試行が何もしなくなる。
  const imgCache = new Map();
  function loadImage(url) {
    if (!imgCache.has(url)) imgCache.set(url, readImage(url));
    return imgCache.get(url);
  }
  async function readImage(url) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
      // 404 はサーバが「無い」と答えた確定的な不在。これは事実として使える。
      // 403 はここに入れない。下の !r.ok に落ちて unreachable になり、
      // キャッシュにも残らないので、拒否が解けたら再試行で取れる。
      if (r.status === 404)
        return { state: ABSENT, image: null, status: r.status };
      if (!r.ok) { imgCache.delete(url); return { state: UNREACHABLE, image: null, status: r.status }; }
      return { state: OK, image: await decodeImage(await r.blob()), status: r.status };
    } catch (e) {
      imgCache.delete(url);
      return { state: UNREACHABLE, image: null, error: e.name };
    }
  }
  // canvas を汚さずに読むため blob から起こす（GSI は ACAO:* を返すが、
  // blob 経由なら crossOrigin 属性の付け忘れで汚染される事故も起きない）。
  function decodeImage(blob) {
    if (typeof createImageBitmap === "function") return createImageBitmap(blob);
    return new Promise((res, rej) => {
      const im = new Image(), u = URL.createObjectURL(blob);
      im.onload = () => { URL.revokeObjectURL(u); res(im); };
      im.onerror = () => { URL.revokeObjectURL(u); rej(new Error("decode")); };
      im.src = u;
    });
  }

  let cv = null, cx = null;
  function ctx() {
    if (!cx) { cv = document.createElement("canvas"); cv.width = cv.height = 256;
      cx = cv.getContext("2d", { willReadFrequently: true }); }
    return cx;
  }

  const classify = KonjakuSwale.classify;

  // ---- 明治期の地形 ----
  // 近傍の一致率も出す。実測ではほぼ100%になるが（掟: 確率を出さない。実測値そのものを出す）、
  // 境界付近だけは下がるので、そこを黙って断定しないために見る。
  async function meiji(point) {
    const z = 16, t = tileOf(point, z);
    const url = `${GSI}/swale/${z}/${t.x}/${t.y}.png`;
    const base = { key: "meiji", label: "明治期の地形", method: "read",
      caveat: "原典は三角点整備前の資料のため位置誤差を含む。街区単位の判断に留めること" };

    const res = await loadImage(url);
    // 読めなかったときは根拠を持たない。evidence を空にするのは意図的で、
    // 参照タイルのリンクや画素座標を出すと「読んでいないのに読んだ顔」になる。
    //
    // ⚠ 文言で原因を名指ししない。ここには通信断・タイムアウト・403（拒否）が
    //   まとめて来る。「通信エラー」と書くと、通信が成立している 403 のときに
    //   測っていない原因を書くことになる（掟: 出すのは実測値そのものだけ）。
    if (res.state === UNREACHABLE)
      return { ...base, ok: false, state: UNREACHABLE, value: null, evidence: {}, caveat: null,
        note: "明治期の低湿地データを、うまく読み込めませんでした。この土地が整備対象かどうかも、まだ分かっていません" };
    // 404 は「このタイルは存在しない」という確定的な答え。読んだ画素は無いので載せない。
    if (res.state === ABSENT)
      return { ...base, ok: false, state: ABSENT, value: "データなし",
        evidence: { tile: url, status: res.status },
        note: "この範囲は明治期の低湿地データの整備対象外（全国の主要都市周辺のみ）" };

    const fact = { ...base, state: OK,
      evidence: { tile: url, pixel: [t.x, t.y, t.px, t.py] } };
    const g = ctx();
    g.clearRect(0, 0, 256, 256); g.drawImage(res.image, 0, 0);
    const [r, gr, b, a] = g.getImageData(t.px, t.py, 1, 1).data;
    fact.evidence.rgba = [r, gr, b, a];

    // 近傍15×15の一致率
    const half = 7;
    const d = g.getImageData(Math.max(0, t.px - half), Math.max(0, t.py - half), 15, 15).data;
    const cnt = {};
    for (let i = 0; i < d.length; i += 4) {
      const k = d[i + 3] === 0 ? "" : (classify(d[i], d[i + 1], d[i + 2])?.name ?? "?");
      cnt[k] = (cnt[k] || 0) + 1;
    }
    const total = Object.values(cnt).reduce((x, y) => x + y, 0);
    const top = Object.entries(cnt).sort((x, y) => y[1] - x[1])[0];
    fact.evidence.agreement = total ? +(top[1] / total).toFixed(3) : null;

    // ---- 面（この範囲の内訳）----
    // ⚠ **点だけでは足りない。** 浦安は 1 点では「荒地」だが、範囲で数えると
    //   荒地 47.9% / 泥地 43.8% / 水 5.9% で**一つに言い切れない**（2026-08-17 実測）。
    //   点だけを出していたので、初見の 3 人が「だまされた気分」「軽い嘘に見える」と答えた。
    //   掟3「出すのは実測値そのものと、その取り方と、既知の限界だけ」。
    // ⚠ **範囲は狭めない。** SPEC は明治期を「街区単位まで」としているので、その辺りで取る。
    //   広げると答えが変わる（浦安は 200m 四方で荒地、500m 四方だと泥地が首位になる）。
    // ⚠ **端では、数えられた大きさをそのまま返す。** タイルの縁に近いと窓が切れる。
    //   縮んだのに「200m 四方」と書くと、分母が嘘になる（掟4）。
    //   隣のタイルまで取りに行けば埋まるが、そのぶん地理院への要求が増える。ここでは取らない。
    const M_PER_PX = タイル幅m(point.lat, z) / 256;
    const want = Math.round(AREA.halfM / M_PER_PX);   // 中心からの半径（m）→ 画素
    const x0 = Math.max(0, t.px - want), y0 = Math.max(0, t.py - want);
    const x1 = Math.min(255, t.px + want), y1 = Math.min(255, t.py + want);
    const w = x1 - x0 + 1, h = y1 - y0 + 1;
    const box = g.getImageData(x0, y0, w, h).data;
    const tal = KonjakuSwale.tally(box);
    fact.area = {
      ...tal,
      // 実際に数えた大きさ（縮んだならそのまま小さい値）
      meters: { w: Math.round(w * M_PER_PX), h: Math.round(h * M_PER_PX) },
      box: [x0, y0, w, h],
      clipped: w < 2 * want + 1 || h < 2 * want + 1,
    };
    fact.evidence.area = { box: fact.area.box, meters: fact.area.meters,
      classified: tal.classified, scanned: tal.scanned };

    if (a === 0) {
      // 凡例に「草地・荒地は山地や台地上のものは取得しない」とある。
      // つまり「該当なし」は「低湿地でなかった」とは限らない。断定しない。
      return { ...fact, ok: true, value: null, none: true,
        note: "低湿地に該当しなかったか、そもそも取得対象外だったかを、このデータからは区別できない" };
    }
    const c = classify(r, gr, b);
    // ⚠ **読み取れなかった。**⚠ **「区分が無い」ではない**（掟 §1）。
    //   ⚠ **以前は value に「区分を特定できず」を入れていた。**⚠ **画面が代表回答として
    //     「ここは 区分を特定できず でした」と断定していた**（2026-10-03。`docs/adr/0109`）。
    //   ⚠ **ここは事実だけ返す。**⚠ **今昔の語彙へ直すのは land.js。**
    if (!c) return { ...fact, ok: false, value: null, unmatched: true,
      note: "凡例のどの色とも一致しない（境界のにじみの可能性）" };
    // 実測では大半が100%だが、境界付近では下がる（大阪此花で71.1%）。
    // 下がっているときは断定を弱める。数値は作らず、実測した割合をそのまま使う。
    const mixed = fact.evidence.agreement != null && fact.evidence.agreement < 0.9;
    // ⚠ **線型（堤防）かどうかも、⚠ 事実として返す。**⚠ **代表回答に使うかは land.js が決める。**
    return { ...fact, ok: true, value: c.name, water: !!c.water, line: !!c.line, mixed,
      note: mixed
        ? `周囲は単一の区分ではない（近傍の ${(fact.evidence.agreement*100).toFixed(0)}% がこの区分）。区分の境目にあたる可能性がある`
        : null };
  }

  // ---- 明治期の「面」（この範囲で何がどれだけあったか）----
  //
  // ⚠ **「点」とは別の問い**（ADR 0030 ／ hidetzu/konjaku#121 の Owner Decision）。
  //   meiji(point)   … この地点は何だったか        ⚠ トップが使う
  //   swaleArea(bounds) … この範囲で何がどれだけか   ⚠ /deep の「この一帯は」が使う
  //   ⚠ **点の結果から面を推測しない。**⚠ **面を点の代用にしない。**
  //
  // ⚠ **2026-08-20 に peel3d.js から移した**（hidetzu/konjaku#126）。
  //   ⚠ 以前は画面コードの中に、⚠ **タイル URL の組み立て・複数枚の取得・canvas の画素読み・
  //     分類・集計・失敗の数え方・キャッシュ**が全部あった（74 行）。
  //   ⚠ **取り方を知っているのはこの層だけ**（docs/DOMAIN.md §3-3）。
  //
  // ⚠ **返すのは値だけ。**⚠ **GeoJSON を作らない**（描き方の都合は画面が持つ。
  //   hidetzu/konjaku#126 の Owner 判断＝案B）。
  //
  // ⚠ **tiles を ok / absent / unreachable に分けて返す。**⚠ **ここを潰すと掟の一行目に反する**
  //   （1 枚も読めていないのに「データがありません」と書くことになる）。
  const swaleTiles = new Map();
  function swaleTile(x, y, z) {
    const k = `${z}/${x}/${y}`;
    if (!swaleTiles.has(k)) swaleTiles.set(k, readSwaleTile(x, y, z, k));
    return swaleTiles.get(k);
  }
  async function readSwaleTile(x, y, z, k) {
    const res = await loadImage(`${GSI}/swale/${z}/${x}/${y}.png`);
    // ⚠ **失敗は覚えない。**覚えると再試行が空振りする
    if (res.state === UNREACHABLE) { swaleTiles.delete(k); return { state: UNREACHABLE, data: null }; }
    if (res.state === ABSENT) return { state: ABSENT, data: null };
    const g = ctx();
    g.clearRect(0, 0, 256, 256); g.drawImage(res.image, 0, 0);
    return { state: OK, data: g.getImageData(0, 0, 256, 256).data };
  }

  // 1 枚を、映すための絵と、画素ごとの区分にする。凡例は、映した絵と同じ画素から数える。
  //   区分 は 0 が色の無い所、255 が凡例に当てはまらない色、ほかは SWALE の順番に 1 を足したもの。
  //   返すのは { state, 絵, 区分 }。読めなかったものは覚えない（swaleTile と同じ）。
  const 絵にしたもの = new WeakMap();
  async function swaleImage(x, y, z = 16) {
    const { state, data } = await swaleTile(x, y, z);
    if (state !== OK) return { state };
    if (!絵にしたもの.has(data)) {
      const 絵 = document.createElement("canvas"); 絵.width = 絵.height = 256;
      絵.getContext("2d").putImageData(new ImageData(data, 256, 256), 0, 0);
      const 区分 = new Uint8Array(256 * 256), 色 = new Map();
      for (let i = 0; i < 区分.length; i++) {
        const [r, g, b, a] = [data[i * 4], data[i * 4 + 1], data[i * 4 + 2], data[i * 4 + 3]];
        if (a === 0) continue;
        const k = (r << 16) | (g << 8) | b;
        if (!色.has(k)) { const c = classify(r, g, b); 色.set(k, c ? SWALE.indexOf(c) + 1 : 255); }
        区分[i] = 色.get(k);
      }
      絵にしたもの.set(data, { 絵, 区分 });
    }
    return { state, ...絵にしたもの.get(data) };
  }

  // bounds（domain/bounds.js）の範囲を、z のタイル群から読んで数える。
  //   数えるのは範囲の中の画素だけ。タイルの端まで数えない（2026-12-30。docs/adr/0030 の追記）。
  //     端まで数えると、広さが地点ごとに変わり（東京で 1.5〜2.0km × 1.0〜1.5km）、
  //     範囲の外だけを見て割合を出す地点があった（三鷹）。
  //   範囲に 1 画素も掛からないタイルは読まない。割合に効かないので、読めたかどうかも数えない。
  // 返すもの:
  //   mask              水の画素を 1 にした Uint8Array（TW×TH）。⚠ **控えない**（1.25MB になる）
  //   tw / th / x0 / y0 mask の大きさと左上のタイル座標（⚠ 画面が経緯度へ戻すのに要る）
  //   waterPx           水の画素数
  //   classCounts       14 区分ごとの画素数
  //   classifiedPixels / transparentPixels / unknownPixels
  //   tiles             {ok, absent, unreachable}
  //   ratio             水の割合（範囲の画素すべてに対する）
  async function swaleArea({ northWest, southEast }, z = 16) {
    // 範囲を画素で持つ。左と上は含み、右と下（px1・py1）は含まない
    const px0 = Math.floor(横(northWest.lon, z) * 256), px1 = Math.floor(横(southEast.lon, z) * 256);
    const py0 = Math.floor(縦(northWest.lat, z) * 256), py1 = Math.floor(縦(southEast.lat, z) * 256);
    const x0 = Math.floor(px0 / 256), x1 = Math.floor((px1 - 1) / 256);
    const y0 = Math.floor(py0 / 256), y1 = Math.floor((py1 - 1) / 256);
    const tw = (x1 - x0 + 1) * 256, th = (y1 - y0 + 1) * 256;
    const mask = new Uint8Array(tw * th);
    let waterPx = 0, classifiedPixels = 0, transparentPixels = 0, unknownPixels = 0;
    const classCounts = Object.fromEntries(SWALE.map((c) => [c.name, 0]));
    // ⚠ タイルごとの結末を数える。⚠ **absent（404）と unreachable（読めず）を分けて持つ**
    const tiles = { ok: 0, absent: 0, unreachable: 0 };

    const jobs = [];
    for (let ty = y0; ty <= y1; ty++) for (let tx = x0; tx <= x1; tx++)
      jobs.push(swaleTile(tx, ty, z).then((r) => ({ tx, ty, ...r })));
    for (const { tx, ty, state, data: d } of await Promise.all(jobs)) {
      if (state !== OK) { tiles[state]++; continue; }
      tiles.ok++;
      const ox = (tx - x0) * 256, oy = (ty - y0) * 256;
      const 左 = Math.max(0, px0 - tx * 256), 右 = Math.min(256, px1 - tx * 256);
      const 上 = Math.max(0, py0 - ty * 256), 下 = Math.min(256, py1 - ty * 256);
      for (let y = 上; y < 下; y++) for (let x = 左; x < 右; x++) {
        const i = (y * 256 + x) * 4;
        if (d[i + 3] === 0) { transparentPixels++; continue; }
        const c = classify(d[i], d[i + 1], d[i + 2]);
        if (!c) { unknownPixels++; continue; }
        classCounts[c.name]++; classifiedPixels++;
        if (c.water) { mask[(oy + y) * tw + (ox + x)] = 1; waterPx++; }
      }
    }
    return { mask, tw, th, x0, y0, z, waterPx, classCounts,
      classifiedPixels, transparentPixels, unknownPixels, tiles,
      ratio: waterPx / ((px1 - px0) * (py1 - py0) || 1) };
  }

  // ---- 地形分類 ----
  // 「その土地はどうやってできたか」の主たる手法（掟: 主題は「成り立ち」。明治期は手法のひとつ）。明治期の低湿地は
  // 同じ問いに別の角度から答える、もうひとつの手法として残してある。
  //
  // ラスタではなくベクトル（GeoJSON）で取る。色ではなく属性なので、凡例の色合わせが
  // 要らない。土地条件図・治水地形分類図のラスタは凡例を機械的に対応づけられない。
  //
  // ⚠ 国土地理院自身が「ベクトルタイル提供実験」と呼んでいる（レイヤ名が experimental_）。
  //   住所検索と同じで、止まりうる依存として扱う（掟: 外部APIは「止まりうる依存」として扱う）。
  const LFC = "https://maps.gsi.go.jp/xyz";
  const LFC_NAT = "experimental_landformclassification1";
  const LFC_ART = "experimental_landformclassification2";
  // z14〜16 が詳細版（主要平野部のみ）、z5〜13 が広域版・地域版（全国）。
  // 詳細版が無いところで広域版に落ちるが、粗くなったことは必ず言う。
  // 「詳細版が無い」と「分類が無い」は別のこと。
  const LFC_FINE = 16, LFC_COARSE = 13;

  // 水に由来する区分。地図の色を分けるためだけに使う。
  // 判定そのものは変えない（ここで区分を作り直すと、国土地理院の分類ではなくなる）。
  // ⚠ **この 6 語を書き写さない。** 下の isWatery を呼ぶこと。
  //   実測（2026-08-18）: 同じ並びが share.js に 1 か所・index.html に 2 か所あり、
  //   **同じ問いに 4 か所が答えていた**。片方だけ直すと、画面の色と文章がずれる。
  // ⚠ 明治期の低湿地区分（swale.js の isWater）とは**別の問い**。混ぜない。
  //   あちらは「明治期の地図で水域だったか」、こちらは「いまの地形分類が水に由来するか」。
  // ⚠ **`旧河道` を足した**（2026-10-10）。⚠ **抜けていた。**
  //   ⚠ **実測（本番・`ll=35.87629,139.60119`）**: ⚠ **カードは「ここは、かつて川が流れていた、
  //     ⚠ 低い土地」と言い、⚠ 地図は `#7aab6a`（緑＝それ以外）を塗っていた。**
  //   ⚠ **国土地理院の記述も「かつて河川の流路だった場所」**（`public/data/landform.json`）。
  //   ⚠ **`answer.js` の `PAST_IN_TERRAIN` は、⚠ 最初から 旧河道 を「昔の姿」に数えていた。**
  //   ⚠ **同じ主題に答える一覧が 2 つあって、⚠ 突き合わせていなかった**（掟 6）。
  //   ⚠ **いまは検査が包含を見る**（`test/check/next.mjs` の ㉔-2）。
  const WATERY = new Set(["水部", "旧水部", "河川敷･浜", "湖", "干拓地", "落堀", "旧河道"]);
  const isWatery = (value) => WATERY.has(value);

  let tableP = null;
  function table() {
    // 相手先ではなく自分の配信物。落ちたらこちらの不備なので、失敗を覚えない。
    // 取りに行くのは static-json.js の 1 か所（hidetzu/konjaku#99）。時間切れもそこが持つ。
    if (!tableP) tableP = global.KonjakuStatic.取る("./data/landform.json").then((r) => {
      if (r.state !== "ok") { tableP = null; throw new Error(`landform.json ${r.why}`); }
      return r.data;
    });
    return tableP;
  }

  // ⚠ **明治期の凡例**（2026-10-03。`docs/adr/0110`）。⚠ **landform.json と同じ作法。**
  //   ⚠ **出典の字をそのまま持つ**（`public/data/swale-legend.json`）。⚠ **要約しない**（掟 3）。
  let swaleLegendP = null;
  function swaleLegend() {
    if (!swaleLegendP) swaleLegendP = global.KonjakuStatic.取る("./data/swale-legend.json").then((r) => {
      if (r.state !== "ok") { swaleLegendP = null; throw new Error(`swale-legend.json ${r.why}`); }
      return r.data;
    });
    return swaleLegendP;
  }

  const geoCache = new Map();
  async function geojson(url) {
    if (!geoCache.has(url)) geoCache.set(url, readGeo(url));
    return geoCache.get(url);
  }
  async function readGeo(url) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
      // 不在と読んでよいのは 404 だけ（403 は下の !r.ok で unreachable になる）
      if (r.status === 404) return { state: ABSENT, json: null, status: r.status };
      if (!r.ok) { geoCache.delete(url); return { state: UNREACHABLE, json: null, status: r.status }; }
      return { state: OK, json: await r.json(), status: r.status };
    } catch (e) {
      geoCache.delete(url);
      return { state: UNREACHABLE, json: null, error: e.name };
    }
  }

  // ⚠ 地形分類のベクトルタイルを読む口は、ここ 1 か所（hidetzu/konjaku#494）。
  //
  // なぜ要るか（実測 2026-09-06・`87a35cc`）:
  //   点の判定（ここ）と、地図の面の塗り（top.js）が、別々に同じタイルを引いていた。
  //   キャッシュも別だったので、同じ URL が 2 回ずつ外へ出ていた
  //   （/ 豊洲 6/30 本・軽井沢 9/43 本）。
  //   縮尺とレイヤ名も 2 か所にあり、top.js のコメントが
  //   「verify.js の LFC_FINE と揃える」と書いていた（＝揃わなくなりうる印）。
  //
  // 実際に食い違っていた: 軽井沢は詳細版（z16）が無く広域版（z13）に落ちるので、
  //   文章は「いまの地形は 低地」と答えるのに、地図は 0 画素だった。
  //
  // 返す形は geojson() と同じ（{ state, json, status }）。
  //   404 は ABSENT。「そこに区分が無い」であって「読めなかった」ではない。
  const landformTiles = {
    NAT: LFC_NAT, ART: LFC_ART, FINE: LFC_FINE, COARSE: LFC_COARSE,
    url: (layer, z, x, y) => `${LFC}/${layer}/${z}/${x}/${y}.geojson`,
    tile: (layer, z, x, y) => geojson(`${LFC}/${layer}/${z}/${x}/${y}.geojson`),
  };

  async function codeAt(layer, point, z) {
    const t = tileOf(point, z);
    const url = `${LFC}/${layer}/${z}/${t.x}/${t.y}.geojson`;
    const res = await geojson(url);
    if (res.state !== OK) return { ...res, url };
    for (const f of res.json?.features ?? [])
      if (面の中(point, f.geometry)) return { state: OK, url, code: String(f.properties?.code ?? "") };
    // タイルは在るが、この点に重なる面が無い。これも確定的な「無い」
    return { state: OK, url, code: null };
  }

  // ---- 区分が変わるところ（境目）----
  // 「この土地は昔なんだったか」を読んだ人が、次に足で確かめられる唯一の場所
  //   （2026-09-05。v0.3.0）。
  //
  // ⚠ **ここは取ってくるだけ。** どこが境目かは public/border.js が決める。
  //   ⚠ **新しいデータを作らない。** 地形分類は既にベクトル（面）なので、縁がそのまま境目。
  //
  // ⚠ **3×3 タイルまでしか読まない。** その外は「読んでいない」であって「無い」ではない。
  //   ⚠ 読んだ範囲を border.js へ渡し、あちらに言い分けさせる（掟の一行目）。
  const 境目のZ = LFC_FINE;   // z16。広域版（z13）は面が粗すぎて「歩く」に使えない

  async function border(point) {
    const base = { key: "border", label: "区分が変わるところ", method: "readVector",
      caveat: "国土地理院の提供実験（ベクトルタイル）。予告なく止まる可能性がある" };
    const B = global.KonjakuBorder;
    if (!B) return { ...base, ok: false, state: UNREACHABLE, value: null,
      note: "境目の判定を読み込めませんでした" };

    const z = 境目のZ, t = 位置(point, z);
    const cx = Math.floor(t.x), cy = Math.floor(t.y);
    const features = [];
    // 9 枚を 3 つに分けて数える。404 は「そこにタイルが無い」で、読めなかったのとは違う。
    let 読めた = 0, 無かった = 0, 読めない = 0;
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
      const url = `${LFC}/${LFC_NAT}/${z}/${cx + dx}/${cy + dy}.geojson`;
      const res = await geojson(url);
      if (res.state === OK) { 読めた++; features.push(...(res.json?.features ?? [])); }
      else if (res.state === ABSENT) 無かった++;
      else 読めない++;
    }
    const 枚数 = { tiles: 読めた, absent: 無かった, unread: 読めない };

    // 見えている範囲＝点から 3×3 の外周までの最短。ここを超えたら「読んでいない」
    const タイルm = タイル幅m(point.lat, z);
    const 見えている範囲m = Math.min(
      (t.x - cx + 1) * タイルm, (cx + 2 - t.x) * タイルm,
      (t.y - cy + 1) * タイルm, (cy + 2 - t.y) * タイルm);

    // ⚠ **対照表を先に読む。**⚠ **名前が同じものを境目にしないため**（2026-09-05）。
    //   ⚠ **読めなければ、⚠ コードだけで見分ける**（⚠ 前と同じ挙動に落ちる）。
    //   ⚠ **その場合「同じ名前との境目」が出うるので、⚠ 黙って落とさない。**
    let tbl = null;
    try { tbl = await table(); } catch { /* 対照表が無くても、距離と方角は言える */ }

    const r = B.境目(features, point, { 見えている範囲m, 名前: tbl?.codes ?? null });
    // 境目が見つからなくても、読めなかったタイルに在りうる。1 枚でも在れば「無い」と言わない。
    //   見つかったときは、そのまま返す（在ることは本当）。もっと近いものが在りうることは unread で分かる。
    if (r.state !== "ok" && 読めない)
      return { ...base, ok: false, state: UNREACHABLE, value: null,
        note: "この土地の区分を、うまく読み込めませんでした", evidence: { zoom: z, ...枚数 } };
    if (r.state !== "ok")
      return { ...base, ok: false, state: ABSENT, value: null, why: r.state,
        evidence: { zoom: z, ...枚数, readableMeters: Math.floor(見えている範囲m) } };
    return { ...base, ok: true, state: OK,
      value: tbl?.codes?.[r.toCode] ?? null,
      from: tbl?.codes?.[r.code] ?? null,
      m: r.m, 方角: r.方角, 点: r.点,
      evidence: { zoom: z, ...枚数, code: r.code, toCode: r.toCode } };
  }

  async function landform(point) {
    const base = { key: "landform", label: "地形分類", method: "readVector",
      caveat: "国土地理院の提供実験（ベクトルタイル）。予告なく止まる可能性がある" };
    let tbl;
    try { tbl = await table(); }
    catch { return { ...base, ok: false, state: UNREACHABLE, value: null, evidence: {}, caveat: null,
      note: "地形分類の対照表を読み込めませんでした" }; }

    // 詳細版（z16）→ 無ければ広域版（z13）。粗くなったことは fine で持ち回る
    //   hasMap は「この点の面は無くても、地図は在った」。区分の無い所と、地図の無い所を分ける。
    let hit = null, fine = true, hasMap = false;
    for (const z of [LFC_FINE, LFC_COARSE]) {
      const r = await codeAt(LFC_NAT, point, z);
      if (r.state === UNREACHABLE)
        return { ...base, ok: false, state: UNREACHABLE, value: null, evidence: {}, caveat: null,
          note: "地形分類を、うまく読み込めませんでした。この土地が対象かどうかも、まだ分かっていません" };
      if (r.state === OK) hasMap = true;
      if (r.state === OK && r.code && tbl.codes[r.code]) { hit = { ...r, z }; break; }
      fine = false;
    }
    if (!hit)
      return { ...base, ok: false, state: ABSENT, value: null, hasMap,
        note: "この地点には地形分類のデータが無い" };

    const name = tbl.codes[hit.code];
    const cls = tbl.classes[name] ?? {};
    const fact = { ...base, ok: true, state: OK, value: name,
      why: cls.why ?? null, risk: cls.risk ?? null, fine,
      evidence: { tile: hit.url, code: hit.code, zoom: hit.z,
                  detail: fine ? "詳細版（z14〜16）" : "広域版・地域版（z5〜13）" },
      // 粗いほうに落ちたことを黙らない。「詳細版が無い」と「分類が無い」は別のこと
      note: fine ? null
        : "この範囲には詳細版が整備されていないため、広い区分で答えています（より細かい分類は分かっていません）" };

    // 人工地形は別レイヤ。盛土・埋立・切土は「どうやってできたか」の核心なので、
    // 取れたときだけ足す。取れなかったことを「無い」とは言わない。
    const a = await codeAt(LFC_ART, point, LFC_FINE);
    if (a.state === OK && a.code && tbl.codes[a.code]) {
      fact.artificial = tbl.codes[a.code];
      fact.artificialWhy = tbl.classes[fact.artificial]?.why ?? null;
      fact.artificialRisk = tbl.classes[fact.artificial]?.risk ?? null;
      fact.evidence.artificialTile = a.url;
      fact.evidence.artificialCode = a.code;
    } else if (a.state === UNREACHABLE) {
      fact.artificialUnread = true;
      // 落ちたのは人工地形レイヤだけ。「地形分類を読み込めませんでした」と出すと、
      // 成功している自然地形まで失敗したように読める
      fact.unreadLabel = "盛土・埋立のデータ";
    }
    return fact;
  }

  // ---- 標高 ----
  // dem5a（5mメッシュ）を優先し、無ければ dem（10mメッシュ）に落とす。
  // 画像タイルと同じ3状態。素の fetch は 404 も通信断も同じ null にしていた。
  const demCache = new Map();
  async function fetchDem(src, z, x, y) {
    const url = `${GSI}/${src}/${z}/${x}/${y}.txt`;
    if (!demCache.has(url)) demCache.set(url, readDem(url));
    return { url, ...(await demCache.get(url)) };
  }
  async function readDem(url) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
      // 不在と読んでよいのは 404 だけ（403 は下の !r.ok で unreachable になる）
      if (r.status === 404) return { state: ABSENT, text: null, status: r.status };
      if (!r.ok) { demCache.delete(url); return { state: UNREACHABLE, text: null, status: r.status }; }
      return { state: OK, text: await r.text(), status: r.status };
    } catch (e) {
      demCache.delete(url);   // 失敗を覚えると再試行が空振りする
      return { state: UNREACHABLE, text: null, error: e.name };
    }
  }

  async function elevation(point) {
    const fact = { key: "elevation", label: "標高", method: "read", evidence: {}, caveat: null };
    let unreachable = false;
    for (const [src, z, mesh] of [["dem5a", 15, "5mメッシュ"], ["dem", 14, "10mメッシュ"]]) {
      const t = tileOf(point, z);
      const { url, state, text } = await fetchDem(src, z, t.x, t.y);
      // 5m→10m の落とし方は「5mメッシュに無い」ときのためのもの。
      // 通信で落ちたなら 10m も落ちる。順に待つと待ち時間が倍になるだけなので、
      // ここで打ち切って「取れなかった」に倒す。
      if (state === UNREACHABLE) { unreachable = true; break; }
      if (!text) continue;
      const v = text.trim().split("\n")[t.py]?.split(",")[t.px];
      if (!v || v === "e") continue;          // e = 欠測
      const m = Number(v);
      if (!Number.isFinite(m)) continue;
      return { ...fact, ok: true, state: OK, value: m,
        evidence: { tile: url, pixel: [t.x, t.y, t.px, t.py], raw: v, source: mesh } };
    }
    // 1枚でも読めなかったなら「無い」とは言えない。読めなかった、とだけ言う。
    if (unreachable)
      return { ...fact, ok: false, state: UNREACHABLE, value: null, evidence: {},
        note: "標高データを、うまく読み込めませんでした" };
    return { ...fact, ok: false, state: ABSENT, value: null, note: "この地点の標高データが無い" };
  }

  // ---- 残っている空中写真 ----
  // タイルが存在しても、その地点が真っ白（撮影範囲外）のことがある。
  // タイルの有無だけでは見抜けないので、画素まで見る（掟: 確率を出さない。実測値そのものを出す）。
  //
  // 返り値は2段になっている。
  //   value … 「この地点に**残っている**写真」だけ。帯（トップ）と年代の数はこれで数える
  //   eras  … 7年代**全部**の結末（ok / absent / unreachable と、白紙だったか）
  //
  // ⚠ eras を足したのは、`/peel` が年代の段を自前の固定表で組んでいたから
  //   （掟: 同じ問いに答える実装を2つ持たない）。固定 8 段のうち、この地点に存在しない
  //   年代まで地図レイヤとして可視にしていたため、広島で写真タイルの 404 を
  //   **202 件**送っていた（2026-08-16 実測。長崎 出島では 491 件）。
  //   「どの年代を段に出すか」に答えるのは、ここ1か所にする。
  async function photos(point) {
    // 7年代を順番に待つと、無応答のときタイムアウト×7 まで伸びる。
    // 独立した取得なので並べる。通常時も速くなる。
    const jobs = ERAS.map(async (e) => {
      const z = Math.min(Math.max(16, e.min), e.max);
      const t = tileOf(point, z);
      const tile = `${GSI}/${e.id}/${z}/${t.x}/${t.y}.${e.ext}`;
      return { e, t, tile, res: await loadImage(tile) };
    });

    const found = [], unread = [], eras = [];
    // canvas は1枚を使い回すので、画素の判定は同期のループでまとめてやる
    for (const { e, t, tile, res } of await Promise.all(jobs)) {
      // 年代ごとの結末は、どの枝を通っても必ず1件残す。
      // ⚠ ここで push を落とすと、`/peel` の段からその年代が黙って消える
      //   （「取れなかった」が「無い」になる経路がもう1本できる）。
      const era = { id: e.id, label: e.label, sub: e.sub, ext: e.ext,
        min: e.min, max: e.max, tile, px: t.px, py: t.py, z: t.z,
        state: res.state, status: res.status ?? null, blank: false };
      eras.push(era);
      if (res.state === UNREACHABLE) { unread.push(e); continue; }
      if (res.state === ABSENT) continue;      // その年代の写真は存在しない
      let blank = false;
      try {
        const g = ctx();
        g.clearRect(0, 0, 256, 256); g.drawImage(res.image, 0, 0);
        const half = 7;
        const d = g.getImageData(Math.max(0, t.px - half), Math.max(0, t.py - half), 15, 15).data;
        let sum = 0, n = 0;
        for (let i = 0; i < d.length; i += 4) { sum += 0.299*d[i] + 0.587*d[i+1] + 0.114*d[i+2]; n++; }
        const mean = sum / n;
        let vv = 0;
        for (let i = 0; i < d.length; i += 4) vv += ((0.299*d[i]+0.587*d[i+1]+0.114*d[i+2]) - mean) ** 2;
        blank = mean > 250 && Math.sqrt(vv / n) < 1;
      } catch { /* 読めない場合は残す */ }
      // ⚠ ERAS の要素をそのまま push してはいけない。
      //   ERAS はモジュール全体で共有している定数で、ここに座標を書き足すと
      //   前に調べた場所のタイルURLが次の場所に残る。必ず複製に持たせる。
      //
      // tile / px / py は「この年代の写真を、実際にどこの画素で確かめたか」。
      // 判定のためにもう取得してある画像なので、これを画面に出すのに再取得は要らない
      // （同じURLなのでブラウザのキャッシュから出る）。
      era.blank = blank;
      if (!blank) found.push({ ...e, tile, px: t.px, py: t.py, z: t.z });
    }
    // ⚠ 並べて取ったので、返る順は取得の速さで変わる。時系列（古い順）に直す。
    //   ここを揃えないと、同じ地点でも読むたびに段の並びが入れ替わる
    const order = new Map(ERAS.map((e, i) => [e.id, i]));
    eras.sort((a, b) => order.get(a.id) - order.get(b.id));
    found.sort((a, b) => order.get(a.id) - order.get(b.id));
    // 「1本も取れていないのに 7年代を確認」と書いていたのがここ。
    // 確認できた年代の数しか evidence に載せず、読めなかった分は隠さず数える。
    const checked = ERAS.length - unread.length;
    const fact = { key: "photos", label: "残っている空中写真", method: "read",
      value: found, eras, unread: unread.length, caveat: null,
      evidence: checked ? { checked } : {} };
    if (unread.length && !found.length)
      return { ...fact, ok: false, state: UNREACHABLE,
        note: KonjakuWords.写真({ 残る: 0, 読めず: null }).見出し };
    if (unread.length)
      return { ...fact, ok: true, state: "partial",
        note: KonjakuWords.写真の一部(unread.length, checked) };
    return { ...fact, ok: found.length > 0, state: OK,
      note: found.length ? null : KonjakuWords.写真({ 残る: 0, 読めず: 0 }).見出し };
  }

  // 1 枚の住所（…/z/x/y.png）から、番号を外した元。まわりのタイルの住所を作るのに使う。
  const タイルの元 = (url) => url.replace(/\/\d+\/\d+\/\d+\.\w+$/, "");

  global.Konjaku = { GSI, SWALE, ERAS, LATEST, AREA, tileOf, loadImage, classify, isWatery,
    landform, landformTiles, border, meiji, swaleArea, swaleImage, elevation, photos,
    swaleLegend, タイルの元,
    STATE: { OK, ABSENT, UNREACHABLE }, TIMEOUT_MS };
})(window);
