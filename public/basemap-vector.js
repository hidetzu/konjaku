// 下地を、国土地理院最適化ベクトルタイル（試験公開）から自前で描く。
//
// 返す口は basemap.js の「描き方の口」のとおり。画像へ戻すのは basemap.js の仕事で、ここは「読めない」と言うだけ。
//
// 配信元は、全国が入った約 17GB の 1 ファイル。要る所だけを Range で読む（public/vendor/vtread.js）。
//   試験公開なので、置き場・層・属性の名前が変わりうる。知っている層が 1 つも無いタイルは「読めない」に数える。
//   数えないと、名前が変わった日から、何も無い土地の絵を黙って出し続ける。
//
// 環境: ブラウザだけ。vendor/vtread.js のあとに読む → globalThis.KonjakuBasemapVector
(function (g) {
  "use strict";

  const 置き場 = "https://cyberjapandata.gsi.go.jp/xyz/optimal_bvmap-v1/optimal_bvmap-v1.pmtiles";
  // 1 回の読みが、これより長くかかれば「読めない」。決めた値。
  //   目次からタイルまでの 3〜4 回を合わせた時間では切らない。電波が弱くても進んでいるうちは待つ。
  //   切って画像へ戻すと、もっと多い量を同じ電波で読み直すことになる。
  const 待つMS = 4000;
  const S = 512;         // 縮尺 z の画像 4 枚（2×2）の広さを、z-1 のタイル 1 枚で描く

  // 層の名。描く順は 塗り分け() が持つ
  const 層の名 = ["TpgphArea", "WA", "RvrCL", "Cntr", "RdCL", "RailCL", "Anno"];
  const 高速 = "高速自動車国道等";
  const 太さ = { "19.5m以上": 9, "13m-19.5m未満": 6.5, "5.5m-13m未満": 3.6, "3m-5.5m未満": 2 };   // 縮尺 16 での px
  const 道の色 = { 国道: "road-1", 都道府県道: "road-2" };
  const 道の順 = { [高速]: 9, 国道: 3, 都道府県道: 2 };
  // 注記の番号 → 大きさと色。ここに無い番号の字は出さない
  const 字の形 = { 210: [18, "town"], 322: [16, "river"], 422: [18, "station"] };
  for (const c of [532, 534, 631, 661, 662, 673]) 字の形[c] = [16, "spot"];
  const 縁 = 4.5, 一行 = 8;   // 字の縁の太さ（px）と、折り返すまでの字数
  // 端末に在る字だけを使う。字を配信元へ取りに行かない
  const 字体 = '"Hiragino Sans","Noto Sans CJK JP","Noto Sans JP",sans-serif';
  // 値は theme.css の --map-* が持つ
  const 色の名 = ["land", "park", "water", "contour", "road", "road-1", "road-2", "highway", "rail",
    "town", "river", "station", "spot", "halo"];

  // Range で読む口。
  //   ブラウザの控えは使わない。鍵が URL だけなので 1 本ずつ待たされ、古い版と新しい版の切れ端も混ざる。
  //   ファイルは年に数回、丸ごと差し替わる。目次を読んだときの版と違えば、その中身は使わない。
  //   EtagMismatch を投げると、PMTiles が目次から 1 回だけ読み直す。
  const 読む口 = {
    getKey: () => 置き場,
    async getBytes(offset, length, signal, 前の版) {
      const 期限 = AbortSignal.timeout(待つMS);
      const r = await fetch(置き場, { headers: { range: `bytes=${offset}-${offset + length - 1}` }, cache: "no-store",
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
  const pm = new g.VTRead.PMTiles(読む口);
  const 先に読む = () => { pm.getHeader().catch(() => {}); };   // 読めなければ、タイルを読むときに分かる

  // 続けて何枚も描くと、そのあいだ、答えの字を出す番が来ない。1 枚ごとに譲る
  const 譲る = () => new Promise((ok) => (g.scheduler?.postTask ? g.scheduler.postTask(ok, { priority: "background" }) : setTimeout(ok)));

  function 作る({ 変わった }) {
    const { VectorTile, PbfReader } = g.VTRead;
    const タイル = new Map(), dpr = Math.min(devicePixelRatio || 1, 3);
    const 面 = document.createElement("div"), 字 = document.createElement("canvas");
    面.style.cssText = "position:absolute;inset:0";
    字.style.cssText = "position:absolute;inset:0;width:100%;height:100%";
    const 物差し = document.createElement("canvas").getContext("2d");
    const 色 = {};
    let 範囲 = { left: 0, top: 0, w: 0, h: 0, z: 0 }, 置いた = [], 読めない = false, 片づけた = false;

    function 色を読む() {
      const e = document.body.appendChild(document.createElement("i"));
      for (const n of 色の名) { e.style.color = `var(--map-${n})`; 色[n] = getComputedStyle(e).color; }
      e.remove();
      面.style.background = 色.land;
    }

    function 塗り分け(t) {
      const c = t.el, 細 = Math.min(dpr, 2);   // 面は 2 倍まで。3 倍にすると、引いたときに重い
      c.width = c.height = S * 細;
      const p = c.getContext("2d");
      p.scale(細, 細);
      p.lineCap = p.lineJoin = "round";
      const 細め = Math.max(.5, 2 ** ((t.z + 1 - 16) * .8));   // 引いたぶんだけ、線を細くする
      const 道筋 = ({ 形, k }) => {
        p.beginPath();
        for (const r of 形) r.forEach((q, i) => (i ? p.lineTo(q.x * k, q.y * k) : p.moveTo(q.x * k, q.y * k)));
      };
      const 塗る = (名, 色名) => {
        p.fillStyle = 色[色名];
        for (const f of t.層[名]) if (f.type === 3) { 道筋(f); p.fill("evenodd"); }
      };
      const 引く = (f, 色名, 幅) => {
        if (f.type !== 2) return;
        道筋(f);
        p.strokeStyle = 色[色名]; p.lineWidth = Math.max(.6, 幅 * 細め); p.stroke();
      };
      塗る("TpgphArea", "park"); 塗る("WA", "water");
      for (const f of t.層.RvrCL) if (f.属性.vt_code !== 5322) 引く(f, "water", 1.5);
      for (const f of t.層.Cntr) 引く(f, "contour", 1);
      const 順 = (f) => 道の順[f.属性.vt_rdctg] ?? 1;
      for (const f of [...t.層.RdCL].sort((a, b) => 順(a) - 順(b))) {
        const 種 = f.属性.vt_rdctg;
        種 === 高速 ? 引く(f, "highway", 7) : 引く(f, 道の色[種] ?? "road", 太さ[f.属性.vt_rnkwidth] ?? 1);
      }
      for (const f of t.層.RailCL) if (f.属性.vt_railstate !== "地下") 引く(f, "rail", 1.6);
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
        const 形と色 = 字の形[属性.vt_code], q = 形[0]?.[0];
        if (type !== 1 || !形と色 || !属性.vt_text || !q) continue;
        const x = q.x * k, y = q.y * k;
        if (x < 0 || y < 0 || x >= S || y >= S) continue;   // 隣のタイルの分
        t.字.push({ x: t.x * S + x, y: t.y * S + y, 文: 属性.vt_text, 大: 形と色[0], 色名: 形と色[1] });
      }
    }

    // 大きい字から置き、重なるものは出さない
    function 字を置く() {
      const 塞 = [];
      置いた = [];
      for (const a of [...タイル.values()].flatMap((t) => t.字 ?? []).sort((a, b) => b.大 - a.大)) {
        const font = `600 ${a.大}px ${字体}`, 全 = [...a.文], 行 = [];
        for (let i = 0; i < 全.length; i += 一行) 行.push(全.slice(i, i + 一行).join(""));
        物差し.font = font;
        const w = Math.max(...行.map((s) => 物差し.measureText(s).width)) + 12, h = 行.length * a.大 * 1.2 + 12;
        const x = a.x - w / 2, y = a.y - h / 2;
        if (塞.some((b) => x < b.x + b.w && x + w > b.x && y < b.y + b.h && y + h > b.y)) continue;
        塞.push({ x, y, w, h });
        置いた.push({ ...a, 行, font });
      }
    }

    function 字を描く() {
      const { left, top, w, h } = 範囲, W = Math.round(w * dpr), H = Math.round(h * dpr);
      if (字.width !== W || 字.height !== H) { 字.width = W; 字.height = H; }
      const p = 字.getContext("2d");
      p.setTransform(dpr, 0, 0, dpr, 0, 0);
      p.clearRect(0, 0, w, h);
      p.textAlign = "center"; p.textBaseline = "middle"; p.lineJoin = "round";
      p.strokeStyle = 色.halo; p.lineWidth = 縁;
      for (const a of 置いた) {
        const x = a.x - left, y = a.y - top;
        if (x < -80 || y < -40 || x > w + 80 || y > h + 40) continue;
        p.font = a.font; p.fillStyle = 色[a.色名];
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
        const r = await pm.getZxy(t.z, t.x, t.y);
        if (r) await (列 = 列.then(譲る));
        if (!要る()) return;
        // 目次に無いタイル（遠い海など）は「無い」。読めたうえでの答えなので、地の色のまま
        if (r) { 読み解く(t, r.data); 塗り分け(t); 字を頼む(); }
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
      面, 字, 出典: { 文: "国土地理院最適化ベクトルタイルを加工して作成", 加工: true },
      描く(次) {
        範囲 = 次;
        const { left, top, w, h, z } = 次, 要る = new Set();
        let 替わった = false;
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
          }
        for (const [鍵, t] of タイル) if (!要る.has(鍵)) { t.el.remove(); タイル.delete(鍵); 替わった = true; }
        if (替わった) 字を置く();
        字を描く();
      },
      色み() {
        色を読む();
        for (const t of タイル.values()) if (t.層) 塗り分け(t);
        字を描く();
      },
      様子: () => (読めない ? "unreachable"
        : [...タイル.values()].some((t) => t.el.dataset.state === "pending") ? "pending" : "ok"),
      片づける() { 片づけた = true; タイル.clear(); 面.remove(); 字.remove(); },
    };
  }

  g.KonjakuBasemapVector = { 作る, 先に読む };
})(window);
