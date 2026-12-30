// 下地を、国土地理院最適化ベクトルタイル（試験公開）から自前で描く。
//
// 返す口は basemap.js の「描き方の口」のとおり。画像へ戻すのは basemap.js の仕事で、ここは「読めない」と言うだけ。
//
// 配信元は、全国が入った約 17GB の 1 ファイル。要る所だけを Range で読む（public/vendor/vtread.js）。
//   試験公開なので、置き場・層・属性の名前が変わりうる。知っている層が 1 つも無いタイルは「読めない」に数える。
//   数えないと、名前が変わった日から、何も無い土地の絵を黙って出し続ける。
//
// 環境: 描くのはブラウザだけ。vendor/vtread.js のあとに読む → globalThis.KonjakuBasemapVector
//   scripts/walk-landmarks.mjs が、同じ地図データの住所（ARCHIVE_URL）を Node から借りる。読み込んだだけでは、何も始めない。
(function (g) {
  "use strict";

  const ARCHIVE_URL = "https://cyberjapandata.gsi.go.jp/xyz/optimal_bvmap-v1/optimal_bvmap-v1.pmtiles";
  // 1 回の読みが、これより長くかかれば「読めない」。決めた値。
  //   目次からタイルまでの 3〜4 回を合わせた時間では切らない。電波が弱くても進んでいるうちは待つ。
  //   切って画像へ戻すと、もっと多い量を同じ電波で読み直すことになる。
  const 待つMS = 4000;
  const S = 512;         // 縮尺 z の画像 4 枚（2×2）の広さを、z-1 のタイル 1 枚で描く

  // 層の名。描く順は 塗り分け() が持つ
  const 層の名 = ["TpgphArea", "WA", "RvrCL", "Cntr", "RdCL", "RailCL", "BldA", "Anno"];
  const 高速 = "高速自動車国道等";
  const 太さ = { "19.5m以上": 9, "13m-19.5m未満": 6.5, "5.5m-13m未満": 3.6, "3m-5.5m未満": 2 };   // 縮尺 16 での px
  const 道の色 = { 国道: "road-1", 都道府県道: "road-2" };
  const 道の順 = { [高速]: 9, 国道: 3, 都道府県道: 2 };
  // 記号の線。16×16 の枠の中。国道の番号の地だけ 20×20
  const 記号の線 = {
    寺: "M3 8H13M8 3V13M13 3V8M8 3H3M3 8V13M8 13H13",
    神社: "M2 3H14M3 7H13M5 3V14M11 3V14",
    学校: "M3 5H13M8 2V5M4 5Q7 11 13 14M12 5Q9 11 3 14",
    郵便局: "M3 3H13M3 7H13M8 7V14",
    国道の番号: "M3 2Q10 -1 17 2Q20 3 19 7Q17 14 10 18Q3 14 1 7Q0 3 3 2Z",
  };
  // 注記の番号 → 大きさ、色、置く順（小さいほうが先）、絵。ここに無い番号の注記は出さない。
  //   町・川・駅などの名が先。あとの物は、空いた所にだけ置き、名を押しのけない
  const 注記の形 = { 210: [18, "town", 0], 322: [16, "river", 0], 422: [18, "station", 0],
    2901: [20, "number", 1, "国道の番号"], 413: [14, "bridge", 2], 220: [14, "town", 2],
    3232: [16, "symbol", 3, "寺"], 3231: [16, "symbol", 3, "神社"], 3218: [16, "symbol", 3, "郵便局"] };
  for (const c of [532, 534, 631, 661, 662, 673]) 注記の形[c] = [16, "spot", 0];
  for (const c of [3212, 3213, 3214]) 注記の形[c] = [16, "symbol", 3, "学校"];
  const 同じ名の間 = 300;   // 同じ名は、この近さ（px）に 1 つ。駅の名は、路線ごとに在る（新宿駅は 239px の中に 5 つ）
  const 縁 = 4.5, 一行 = 8;   // 字の縁の太さ（px）と、折り返すまでの字数
  // 端末に在る字だけを使う。字を配信元へ取りに行かない
  const 字体 = '"Hiragino Sans","Noto Sans CJK JP","Noto Sans JP",sans-serif';
  // 値は theme.css の --map-* が持つ
  const 色の名 = ["land", "park", "water", "contour", "road", "road-1", "road-2", "highway", "rail",
    "building", "town", "river", "station", "spot", "bridge", "symbol", "number", "number-ink", "halo"];

  // ---- 何を出し、どこに置くか。画面に触らない（test/unit/basemap-vector.test.mjs が、ブラウザなしで試す） ----

  // 注記 1 つを、出すものに直す。出さないものは null
  function 注記を選ぶ({ vt_code, vt_text }) {
    if (!注記の形[vt_code]) return null;
    const [大, 色名, 後, 絵] = 注記の形[vt_code], 文 = vt_text ?? "";
    return 文 || (絵 && 絵 !== "国道の番号") ? { 文, 大, 色名, 後, 絵 } : null;   // 字の無いものは、記号だけ
  }

  // 昔の写真に重ねる名。いまどこを見ているかが分かる、町・駅・神社・寺の名だけ。川や橋の名、番号、記号は重ねない
  const isPhotoLabel = (code) => [210, 220, 422, 661, 662].includes(code);

  // 先に置くものから、大きい順に置く。重なるものと、近くに同じ名があるものは出さない。字の幅(文, 大) は、呼ぶ側が渡す
  //   印の名 は、地図の上の印が名を出している所 [{ 文, x, y }]。近くの同じ名は出さない
  function 置く所を決める(候補, 字の幅, 印の名 = []) {
    const 塞 = [], 置いた = [];
    for (const a of [...候補].sort((a, b) => a.後 - b.後 || b.大 - a.大)) {
      if (!a.絵 && [...印の名, ...置いた].some((b) => b.文 === a.文 && Math.hypot(b.x - a.x, b.y - a.y) < 同じ名の間)) continue;
      const 全 = [...a.文], 行 = [];
      for (let i = 0; i < 全.length; i += 一行) 行.push(全.slice(i, i + 一行).join(""));
      const w = a.絵 ? a.大 + 4 : Math.max(...行.map((s) => 字の幅(s, a.大))) + 12;
      const h = a.絵 ? a.大 + 4 : 行.length * a.大 * 1.2 + 12;
      const x = a.x - w / 2, y = a.y - h / 2;
      if (塞.some((b) => x < b.x + b.w && x + w > b.x && y < b.y + b.h && y + h > b.y)) continue;
      塞.push({ x, y, w, h });
      置いた.push({ ...a, 行 });
    }
    return 置いた;
  }

  // 上から隠れている所に掛かるか。下半分だけ見える名は、読めないので出さない。y は字の真ん中
  const 上に掛かる = ({ 大, 絵, 行 }, y, 上) => y - (絵 ? 大 : 行.length * 大 * 1.2) / 2 < 上;

  // Range で読む口。
  //   ブラウザの控えは使わない。鍵が URL だけなので 1 本ずつ待たされ、古い版と新しい版の切れ端も混ざる。
  //   ファイルは年に数回、丸ごと差し替わる。目次を読んだときの版と違えば、その中身は使わない。
  //   EtagMismatch を投げると、PMTiles が目次から 1 回だけ読み直す。
  const 読む口 = {
    getKey: () => ARCHIVE_URL,
    async getBytes(offset, length, signal, 前の版) {
      const 期限 = AbortSignal.timeout(待つMS);
      const r = await fetch(ARCHIVE_URL, { headers: { range: `bytes=${offset}-${offset + length - 1}` }, cache: "no-store",
        signal: signal ? AbortSignal.any([signal, 期限]) : 期限 });
      if (r.status !== 206) throw new Error(`下地を読めない（${r.status}）`);
      const 版 = r.headers.get("etag") ?? r.headers.get("last-modified");
      // 版が分からないと、差し替わったことに気づけず、別の所の絵を出しうる
      if (!版) throw new Error("下地のファイルの版が分からない");
      if (前の版 && 版 !== 前の版) throw new g.VTRead.EtagMismatch("地図のファイルが差し替わった");
      return { data: await r.arrayBuffer(), etag: 版 };
    },
  };

  const そろえる = (px) => Math.round(px * devicePixelRatio) / devicePixelRatio;

  // 目次の頭は、場所が決まる前から読める。ほかの部品がそろうのを待たずに始める
  const archive = g.VTRead && new g.VTRead.PMTiles(読む口);
  const 先に読む = () => { archive.getHeader().catch(() => {}); };   // 読めなければ、タイルを読むときに分かる

  // 続けて何枚も描くと、そのあいだ、答えの字を出す番が来ない。1 枚ごとに譲る
  const 譲る = () => new Promise((ok) => (g.scheduler?.postTask ? g.scheduler.postTask(ok, { priority: "background" }) : setTimeout(ok)));

  // canvas に、size 四方の絵を 1 度だけ描く。draw(p) が、裏の canvas に描く。
  //   ふつうの canvas は、置き場所が動くだけのコマでも、中身をブラウザへ渡し直すことがある。地図を引くあいだ、それだけで重い（GPU を CPU で真似た Chromium で実測）。
  //   描き終えた 1 枚の絵として渡せば、描き直すまで渡し直さない。使えないブラウザでは、じかに描く。
  //   どちらで描くかは、初めに 1 度だけ決める。1 つの canvas に、2 つのやり方は混ぜられない
  const canHandOver = (() => {
    try { return !!(new OffscreenCanvas(1, 1).getContext("2d") && document.createElement("canvas").getContext("bitmaprenderer")); }
    catch { return false; }
  })();
  function drawPicture(canvas, size, draw) {
    canvas.width = canvas.height = size;   // 前の絵を消す。じかに描くときは、描き方の設定も初めに戻る
    if (!canHandOver) return draw(canvas.getContext("2d"));
    const back = new OffscreenCanvas(size, size);
    draw(back.getContext("2d"));
    canvas.getContext("bitmaprenderer").transferFromImageBitmap(back.transferToImageBitmap());
  }

  // 要らなくなった絵を、片づけの番を待たずに手放す。大きいので、積もると古い端末で落ちうる
  const release = (canvas) => { if (canvas) { canvas.remove(); canvas.width = canvas.height = 0; } };

  function 作る({ 変わった }) {
    const { VectorTile, PbfReader } = g.VTRead;
    const タイル = new Map(), dpr = Math.min(devicePixelRatio || 1, 3);
    const 面 = document.createElement("div"), 字 = document.createElement("canvas");
    面.style.cssText = "position:absolute;inset:0";
    字.style.cssText = "position:absolute;inset:0;width:100%;height:100%";
    const 物差し = document.createElement("canvas").getContext("2d");
    const 色 = {}, 記号 = Object.fromEntries(Object.entries(記号の線).map(([n, d]) => [n, new Path2D(d)]));
    const 水 = document.createElement("div");
    水.style.cssText = "position:absolute;inset:0";
    let 範囲 = { left: 0, top: 0, w: 0, h: 0, z: 0 }, 置いた = [], 読めない = false, 片づけた = false, 水を見せる = false;

    function 色を読む() {
      const e = document.body.appendChild(document.createElement("i"));
      for (const n of 色の名) { e.style.color = `var(--map-${n})`; 色[n] = getComputedStyle(e).color; }
      e.remove();
      面.style.background = 色.land;
    }

    // 水の所だけを、面の絵から写し取る。橋や道も一緒に写るので、水が橋を隠すことはない
    function 水を写す(t) {
      release(t.水);
      const c = t.水 = document.createElement("canvas"), size = t.el.width;
      c.dataset.water = t.鍵;
      drawPicture(c, size, (p) => {
        p.scale(size / S, size / S);
        水を描く(p, t);
        p.setTransform(1, 0, 0, 1, 0, 0);
        p.globalCompositeOperation = "source-in";
        p.drawImage(t.el, 0, 0);
      });
      c.style.cssText = t.el.style.cssText;
      水.appendChild(c);
    }

    // 描く道具。p は、1 枚の広さを S とした canvas
    function 筆(p, t) {
      p.lineCap = p.lineJoin = "round";
      const 細め = Math.max(.5, 2 ** ((t.z + 1 - 16) * .8));   // 引いたぶんだけ、線を細くする
      const 道筋 = ({ 形, k }) => {
        p.beginPath();
        for (const r of 形) r.forEach((q, i) => (i ? p.lineTo(q.x * k, q.y * k) : p.moveTo(q.x * k, q.y * k)));
      };
      return {
        塗る(名, 色名) {
          p.fillStyle = 色[色名];
          for (const f of t.層[名]) if (f.type === 3) { 道筋(f); p.fill("evenodd"); }
        },
        引く(f, 色名, 幅) {
          if (f.type !== 2) return;
          道筋(f);
          p.strokeStyle = 色[色名]; p.lineWidth = Math.max(.6, 幅 * 細め); p.stroke();
        },
      };
    }
    function 水を描く(p, t) {
      const { 塗る, 引く } = 筆(p, t);
      塗る("WA", "water");
      for (const f of t.層.RvrCL) if (f.属性.vt_code !== 5322) 引く(f, "water", 1.5);
    }

    // 下地と水の絵を、同じコマで見せる。字も、それまで置かない
    function showTile(t) {
      t.isShown = true;
      for (const c of [t.el, t.水]) if (c) c.style.visibility = "";
    }

    function 塗り分け(t, withWater = 水を見せる) {
      const 細 = Math.min(dpr, 2);   // 面は 2 倍まで。3 倍にすると、引いたときに重い
      drawPicture(t.el, S * 細, (p) => {
        p.scale(細, 細);
        const { 塗る, 引く } = 筆(p, t);
        塗る("TpgphArea", "park"); 塗る("BldA", "building");
        水を描く(p, t);
        for (const f of t.層.Cntr) 引く(f, "contour", 1);
        const 順 = (f) => 道の順[f.属性.vt_rdctg] ?? 1;
        for (const f of [...t.層.RdCL].sort((a, b) => 順(a) - 順(b))) {
          const 種 = f.属性.vt_rdctg;
          種 === 高速 ? 引く(f, "highway", 7) : 引く(f, 道の色[種] ?? "road", 太さ[f.属性.vt_rnkwidth] ?? 1);
        }
        for (const f of t.層.RailCL) if (f.属性.vt_railstate !== "地下") 引く(f, "rail", 1.6);
      });
      if (withWater) 水を写す(t);
    }

    function 読み解く(t, 中身) {
      const 層 = new VectorTile(new PbfReader(new Uint8Array(中身))).layers;
      if (!層の名.some((n) => 層[n])) throw new Error("下地のタイルに、知っている層が無い");
      t.層 = {};
      for (const n of 層の名) {
        const l = 層[n];
        t.層[n] = l ? Array.from({ length: l.length }, (_, i) => {
          const f = l.feature(i);
          return { type: f.type, 属性: f.properties, 形: f.loadGeometry(), k: S / l.extent };
        }) : [];
      }
      t.字 = [];
      for (const { type, 属性, 形, k } of t.層.Anno) {
        const 出す = 注記を選ぶ(属性), q = 形[0]?.[0];
        if (type !== 1 || !出す || !q) continue;
        const x = q.x * k, y = q.y * k;
        if (x < 0 || y < 0 || x >= S || y >= S) continue;   // 隣のタイルの分
        t.字.push({ x: t.x * S + x, y: t.y * S + y, code: 属性.vt_code, ...出す });
      }
    }

    const 字の書体 = (大) => `600 ${大}px ${字体}`;
    let 印の名 = [];
    function 字を置く() {
      置いた = 置く所を決める([...タイル.values()].flatMap((t) => (t.isShown && t.字) || []).filter((a) => !範囲.photoMode || isPhotoLabel(a.code)),
        (文, 大) => { 物差し.font = 字の書体(大); return 物差し.measureText(文).width; }, 印の名);
    }

    function 記号を描く(p, { 絵, 大, 文 }, x, y) {
      const 線 = 記号[絵];
      p.save();
      p.translate(そろえる(x - 大 / 2), そろえる(y - 大 / 2));
      if (絵 === "国道の番号") {
        p.fillStyle = 色.number; p.fill(線);
        p.strokeStyle = p.fillStyle = 色["number-ink"]; p.lineWidth = 1.5; p.stroke(線);
        p.font = `700 ${文.length > 2 ? 8 : 10}px ${字体}`; p.fillText(文, 10, 8);
      } else {
        p.translate(.25, .25);   // 1.5px の線の端を、画素の境に合わせる
        p.lineCap = "round"; p.lineWidth = 4; p.stroke(線);   // 縁
        p.strokeStyle = 色.symbol; p.lineWidth = 1.5; p.stroke(線);
      }
      p.restore();
    }

    function 字を描く() {
      const { left, top, w, h, 上 = 0 } = 範囲, W = Math.round(w * dpr), H = Math.round(h * dpr);
      if (字.width !== W || 字.height !== H) { 字.width = W; 字.height = H; }
      const p = 字.getContext("2d");
      p.setTransform(dpr, 0, 0, dpr, 0, 0);
      p.clearRect(0, 0, w, h);
      p.textAlign = "center"; p.textBaseline = "middle"; p.lineJoin = "round";
      p.strokeStyle = 色.halo; p.lineWidth = 縁;
      for (const a of 置いた) {
        const x = a.x - left, y = a.y - top;
        if (x < -80 || y < -40 || x > w + 80 || y > h + 40 || (上 > 0 && 上に掛かる(a, y, 上))) continue;
        if (a.絵) { 記号を描く(p, a, x, y); continue; }
        p.font = 字の書体(a.大); p.fillStyle = 色[a.色名];
        a.行.forEach((s, i) => {
          const 段 = y + (i - (a.行.length - 1) / 2) * a.大 * 1.2;
          p.strokeText(s, x, 段); p.fillText(s, x, 段);
        });
      }
    }

    let 列 = Promise.resolve(), 字の番 = 0;
    // 字は、タイルが続けて届いても 1 コマに 1 回だけ置く
    const 字を頼む = () => { 字の番 ||= requestAnimationFrame(() => { 字の番 = 0; if (!片づけた) { 字を置く(); 字を描く(); } }); };

    async function 読む(t) {
      const 要る = () => !片づけた && タイル.get(t.鍵) === t;
      try {
        const r = await archive.getZxy(t.z, t.x, t.y);
        if (r) await (列 = 列.then(譲る));
        if (!要る()) return;
        // 目次に無いタイル（遠い海など）は「無い」。読めたうえでの答えなので、地の色のまま
        if (r) {
          読み解く(t, r.data);
          塗り分け(t, false);
          if (水を見せる) {   // 2 枚を続けて描くと、引いている指が止まる。隠しておき、水の絵は別の番で描く
            t.el.style.visibility = "hidden";
            await 譲る();
            if (!要る()) return;
            if (水を見せる && !t.水) 水を写す(t);   // 待つあいだに、見かたや明るさが替わっていることがある
          }
          showTile(t); 字を頼む();
        }
        t.el.dataset.state = r ? "ok" : "absent";
      } catch (e) {
        if (!要る()) return;
        console.warn("下地のベクトルタイルを読めない", t.鍵, e);
        t.el.dataset.state = "unreachable";
        読めない = true;
      }
      変わった();
    }

    色を読む();
    return {
      面, 字, 水, 出典: { 文: g.KonjakuWords.下地の出典.ベクトル, 加工: true },
      描く(次) {
        let 替わった = !範囲.photoMode !== !次.photoMode;
        範囲 = 次;
        const { left, top, w, h, z } = 次, 要る = new Set();
        for (let x = Math.floor(left / S); x <= Math.floor((left + w) / S); x++)
          for (let y = Math.floor(top / S); y <= Math.floor((top + h) / S); y++) {
            const 鍵 = `${z - 1}/${x}/${y}`; 要る.add(鍵);
            let t = タイル.get(鍵);
            if (!t) {
              t = { 鍵, z: z - 1, x, y, el: document.createElement("canvas") };
              t.el.dataset.tile = 鍵; t.el.dataset.state = "pending";
              t.el.style.cssText = `position:absolute;width:${S}px;height:${S}px`;
              面.appendChild(t.el);
              タイル.set(鍵, t);
              読む(t);
            }
            // 画面の画素にそろえる。半端な所に置くと、タイルの境に地の色の線が出る
            t.el.style.left = `${そろえる(x * S - left)}px`;
            t.el.style.top = `${そろえる(y * S - top)}px`;
            if (t.水) { t.水.style.left = t.el.style.left; t.水.style.top = t.el.style.top; }
          }
        for (const [鍵, t] of タイル) if (!要る.has(鍵)) { release(t.el); release(t.水); タイル.delete(鍵); 替わった = true; }
        if (替わった) 字を置く();
        字を描く();
      },
      色み() {
        色を読む();
        for (const t of タイル.values()) if (t.層) 塗り分け(t);
        字を描く();
      },
      水を出す(見せる) {
        水を見せる = 見せる;
        for (const t of タイル.values()) if (見せる) { if (t.層) 水を写す(t); } else { release(t.水); t.水 = null; }
      },
      印の名を除く(次) { 印の名 = 次; 字を置く(); if (範囲) 字を描く(); },
      様子: () => (読めない ? "unreachable"
        : [...タイル.values()].some((t) => t.el.dataset.state === "pending") ? "pending" : "ok"),
      片づける() { 片づけた = true; for (const t of タイル.values()) { release(t.el); release(t.水); } タイル.clear(); 面.remove(); 字.remove(); 水.remove(); },
    };
  }

  // vendor/vtread.js が届かなければ、描く口を出さない。basemap.js が、はじめから画像の地図を選ぶ
  g.KonjakuBasemapVector = { ARCHIVE_URL, ...(archive && { 作る, 先に読む }), 注記を選ぶ, isPhotoLabel, 置く所を決める, 上に掛かる };
})(typeof window === "undefined" ? globalThis : window);
