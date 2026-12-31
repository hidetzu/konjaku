// 下地を、国土地理院最適化ベクトルタイル（試験公開）から自前で描く。
//
// 返す口は basemap.js の「描き方の口」のとおり。画像へ戻すのは basemap.js の仕事で、ここは「読めない」と言うだけ。
//
// 配信元は、全国が入った約 17GB の 1 ファイル。要る所だけを Range で読む（public/vendor/vector-tile-reader.js）。
//   試験公開なので、置き場・層・属性の名前が変わりうる。知っている層が 1 つも無いタイルは「読めない」に数える。
//   数えないと、名前が変わった日から、何も無い土地の絵を黙って出し続ける。
//
// 環境: 描くのはブラウザだけ。vendor/vector-tile-reader.js のあとに読む → globalThis.KonjakuBasemapVector
//   scripts/walk-landmarks.mjs が、同じ地図データの住所（ARCHIVE_URL）を Node から借りる。読み込んだだけでは、何も始めない。
(function (g) {
  "use strict";

  const ARCHIVE_URL = "https://cyberjapandata.gsi.go.jp/xyz/optimal_bvmap-v1/optimal_bvmap-v1.pmtiles";
  // 1 回の読みが、これより長くかかれば「読めない」。決めた値。
  //   目次からタイルまでの 3〜4 回を合わせた時間では切らない。電波が弱くても進んでいるうちは待つ。
  //   切って画像へ戻すと、もっと多い量を同じ電波で読み直すことになる。
  const waitMs = 4000;
  const S = 512;         // 縮尺 z の画像 4 枚（2×2）の広さを、z-1 のタイル 1 枚で描く

  // 層の名。描く順は fillGroups() が持つ
  const LAYER_NAMES = ["TpgphArea", "WA", "RvrCL", "Cntr", "RdCL", "RailCL", "BldA", "Anno"];
  const EXPRESSWAY = "高速自動車国道等";
  const roadWidths = { "19.5m以上": 9, "13m-19.5m未満": 6.5, "5.5m-13m未満": 3.6, "3m-5.5m未満": 2 };   // 縮尺 16 での px
  const roadColors = { "国道": "road-1", "都道府県道": "road-2" };
  const roadOrder = { [EXPRESSWAY]: 9, "国道": 3, "都道府県道": 2 };
  // 記号の線。16×16 の枠の中。国道の番号の地だけ 20×20
  const symbolPaths = {
    "寺": "M3 8H13M8 3V13M13 3V8M8 3H3M3 8V13M8 13H13",
    "神社": "M2 3H14M3 7H13M5 3V14M11 3V14",
    "学校": "M3 5H13M8 2V5M4 5Q7 11 13 14M12 5Q9 11 3 14",
    "郵便局": "M3 3H13M3 7H13M8 7V14",
    "国道の番号": "M3 2Q10 -1 17 2Q20 3 19 7Q17 14 10 18Q3 14 1 7Q0 3 3 2Z",
  };
  // 注記の番号 → 大きさ、色、置く順（小さいほうが先）、絵。ここに無い番号の注記は出さない。
  //   町・川・駅などの名が先。あとの物は、空いた所にだけ置き、名を押しのけない
  const labelStyles = { 210: [18, "town", 0], 322: [16, "river", 0], 422: [18, "station", 0],
    2901: [20, "number", 1, "国道の番号"], 413: [14, "bridge", 2], 220: [14, "town", 2],
    3232: [16, "symbol", 3, "寺"], 3231: [16, "symbol", 3, "神社"], 3218: [16, "symbol", 3, "郵便局"] };
  for (const c of [532, 534, 631, 661, 662, 673]) labelStyles[c] = [16, "spot", 0];
  for (const c of [3212, 3213, 3214]) labelStyles[c] = [16, "symbol", 3, "学校"];
  const SAME_NAME_GAP = 300;   // 同じ名は、この近さ（px）に 1 つ。駅の名は、路線ごとに在る（新宿駅は 239px の中に 5 つ）
  const OUTLINE_WIDTH = 4.5, MAX_LINE_CHARS = 8;   // 字の縁の太さ（px）と、折り返すまでの字数
  // 端末に在る字だけを使う。字を配信元へ取りに行かない
  const FONT_FAMILY = '"Hiragino Sans","Noto Sans CJK JP","Noto Sans JP",sans-serif';
  // 値は theme.css の --map-* が持つ
  const COLOR_NAMES = ["land", "park", "water", "contour", "road", "road-1", "road-2", "highway", "rail",
    "building", "town", "river", "station", "spot", "bridge", "symbol", "number", "number-ink", "halo"];

  // ---- 何を出し、どこに置くか。画面に触らない（test/unit/basemap-vector.test.mjs が、ブラウザなしで試す） ----

  // 注記 1 つを、出すものに直す。出さないものは null
  function pickLabels({ vt_code, vt_text }) {
    if (!labelStyles[vt_code]) return null;
    const [large, colorName, after, image] = labelStyles[vt_code], sentence = vt_text ?? "";
    return sentence || (image && image !== "国道の番号") ? { sentence, large, colorName, after, image } : null;   // 字の無いものは、記号だけ
  }

  // 昔の写真に重ねる名。いまどこを見ているかが分かる、町・駅・神社・寺の名だけ。川や橋の名、番号、記号は重ねない
  const isPhotoLabel = (code) => [210, 220, 422, 661, 662].includes(code);

  // 先に置くものから、大きい順に置く。重なるものと、近くに同じ名があるものは出さない。字の幅(文, 大) は、呼ぶ側が渡す
  //   印の名 は、地図の上の印が名を出している所 [{ 文, x, y }]。近くの同じ名は出さない
  function placeLabels(candidates, textWidth, markNames = []) {
    const blocked = [], placed = [];
    for (const a of [...candidates].sort((a, b) => a.after - b.after || b.large - a.large)) {
      if (!a.image && [...markNames, ...placed].some((b) => b.sentence === a.sentence && Math.hypot(b.x - a.x, b.y - a.y) < SAME_NAME_GAP)) continue;
      const characters = [...a.sentence], rowList = [];
      for (let i = 0; i < characters.length; i += MAX_LINE_CHARS) rowList.push(characters.slice(i, i + MAX_LINE_CHARS).join(""));
      const w = a.image ? a.large + 4 : Math.max(...rowList.map((s) => textWidth(s, a.large))) + 12;
      const h = a.image ? a.large + 4 : rowList.length * a.large * 1.2 + 12;
      const x = a.x - w / 2, y = a.y - h / 2;
      if (blocked.some((b) => x < b.x + b.w && x + w > b.x && y < b.y + b.h && y + h > b.y)) continue;
      blocked.push({ x, y, w, h });
      placed.push({ ...a, rows: rowList });
    }
    return placed;
  }

  // 上から隠れている所に掛かるか。下半分だけ見える名は、読めないので出さない。y は字の真ん中
  const isUnderMarks = ({ large, image, rows: row }, y, top) => y - (image ? large : row.length * large * 1.2) / 2 < top;

  // Range で読む口。
  //   ブラウザの控えは使わない。鍵が URL だけなので 1 本ずつ待たされ、古い版と新しい版の切れ端も混ざる。
  //   ファイルは年に数回、丸ごと差し替わる。目次を読んだときの版と違えば、その中身は使わない。
  //   EtagMismatch を投げると、PMTiles が目次から 1 回だけ読み直す。
  const reader = {
    getKey: () => ARCHIVE_URL,
    async getBytes(offset, length, signal, previousVersion) {
      const deadline = AbortSignal.timeout(waitMs);
      const r = await fetch(ARCHIVE_URL, { headers: { range: `bytes=${offset}-${offset + length - 1}` }, cache: "no-store",
        signal: signal ? AbortSignal.any([signal, deadline]) : deadline });
      if (r.status !== 206) throw new Error(`下地を読めない（${r.status}）`);
      const version = r.headers.get("etag") ?? r.headers.get("last-modified");
      // 版が分からないと、差し替わったことに気づけず、別の所の絵を出しうる
      if (!version) throw new Error("下地のファイルの版が分からない");
      if (previousVersion && version !== previousVersion) throw new g.VTRead.EtagMismatch("地図のファイルが差し替わった");
      return { data: await r.arrayBuffer(), etag: version };
    },
  };

  const align = (px) => Math.round(px * devicePixelRatio) / devicePixelRatio;

  // 目次の頭は、場所が決まる前から読める。ほかの部品がそろうのを待たずに始める
  const archive = g.VTRead && new g.VTRead.PMTiles(reader);
  const preload = () => { archive.getHeader().catch(() => {}); };   // 読めなければ、タイルを読むときに分かる

  // 続けて何枚も描くと、そのあいだ、答えの字を出す番が来ない。1 枚ごとに譲る
  const yieldToMain = () => new Promise((ok) => (g.scheduler?.postTask ? g.scheduler.postTask(ok, { priority: "background" }) : setTimeout(ok)));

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

  function create({ changed }) {
    const { VectorTile, PbfReader } = g.VTRead;
    const tile = new Map(), dpr = Math.min(devicePixelRatio || 1, 3);
    const surface = document.createElement("div"), text = document.createElement("canvas");
    surface.style.cssText = "position:absolute;inset:0";
    text.style.cssText = "position:absolute;inset:0;width:100%;height:100%";
    const scale = document.createElement("canvas").getContext("2d");
    const color = {}, symbols = Object.fromEntries(Object.entries(symbolPaths).map(([n, d]) => [n, new Path2D(d)]));
    const water = document.createElement("div");
    water.style.cssText = "position:absolute;inset:0";
    let range = { left: 0, top: 0, w: 0, h: 0, z: 0 }, placed = [], hasFailed = false, isDisposed = false, isWaterShown = false;

    function readColors() {
      const e = document.body.appendChild(document.createElement("i"));
      for (const n of COLOR_NAMES) { e.style.color = `var(--map-${n})`; color[n] = getComputedStyle(e).color; }
      e.remove();
      surface.style.background = color.land;
    }

    // 水の所だけを、面の絵から写し取る。橋や道も一緒に写るので、水が橋を隠すことはない
    function copyWater(t) {
      release(t.water);
      const c = t.water = document.createElement("canvas"), size = t.el.width;
      c.dataset.water = t.key;
      drawPicture(c, size, (p) => {
        p.scale(size / S, size / S);
        drawWater(p, t);
        p.setTransform(1, 0, 0, 1, 0, 0);
        p.globalCompositeOperation = "source-in";
        p.drawImage(t.el, 0, 0);
      });
      c.style.cssText = t.el.style.cssText;
      water.appendChild(c);
    }

    // 描く道具。p は、1 枚の広さを S とした canvas
    function pen(p, t) {
      p.lineCap = p.lineJoin = "round";
      const thinning = Math.max(.5, 2 ** ((t.z + 1 - 16) * .8));   // 引いたぶんだけ、線を細くする
      const tracePath = ({ shape, k }) => {
        p.beginPath();
        for (const r of shape) r.forEach((q, i) => (i ? p.lineTo(q.x * k, q.y * k) : p.moveTo(q.x * k, q.y * k)));
      };
      return {
        paint(name, colorName) {
          p.fillStyle = color[colorName];
          for (const f of t.layer[name]) if (f.type === 3) { tracePath(f); p.fill("evenodd"); }
        },
        lookUp(f, colorName, width) {
          if (f.type !== 2) return;
          tracePath(f);
          p.strokeStyle = color[colorName]; p.lineWidth = Math.max(.6, width * thinning); p.stroke();
        },
      };
    }
    function drawWater(p, t) {
      const { paint, lookUp: strokeLine } = pen(p, t);
      paint("WA", "water");
      for (const f of t.layer.RvrCL) if (f.attributes.vt_code !== 5322) strokeLine(f, "water", 1.5);
    }

    // 下地と水の絵を、同じコマで見せる。字も、それまで置かない
    function showTile(t) {
      t.isShown = true;
      for (const c of [t.el, t.water]) if (c) c.style.visibility = "";
    }

    function fillGroups(t, withWater = isWaterShown) {
      const thin = Math.min(dpr, 2);   // 面は 2 倍まで。3 倍にすると、引いたときに重い
      drawPicture(t.el, S * thin, (p) => {
        p.scale(thin, thin);
        const { paint, lookUp: strokeLine } = pen(p, t);
        paint("TpgphArea", "park"); paint("BldA", "building");
        drawWater(p, t);
        for (const f of t.layer.Cntr) strokeLine(f, "contour", 1);
        const order = (f) => roadOrder[f.attributes.vt_rdctg] ?? 1;
        for (const f of [...t.layer.RdCL].sort((a, b) => order(a) - order(b))) {
          const roadClass = f.attributes.vt_rdctg;
          roadClass === EXPRESSWAY ? strokeLine(f, "highway", 7) : strokeLine(f, roadColors[roadClass] ?? "road", roadWidths[f.attributes.vt_rnkwidth] ?? 1);
        }
        for (const f of t.layer.RailCL) if (f.attributes.vt_railstate !== "地下") strokeLine(f, "rail", 1.6);
      });
      if (withWater) copyWater(t);
    }

    function decode(t, content) {
      const layer = new VectorTile(new PbfReader(new Uint8Array(content))).layers;
      if (!LAYER_NAMES.some((n) => layer[n])) throw new Error("下地のタイルに、知っている層が無い");
      t.layer = {};
      for (const n of LAYER_NAMES) {
        const l = layer[n];
        t.layer[n] = l ? Array.from({ length: l.length }, (_, i) => {
          const f = l.feature(i);
          return { type: f.type, attributes: f.properties, shape: f.loadGeometry(), k: S / l.extent };
        }) : [];
      }
      t.text = [];
      for (const { type, attributes, shape, k } of t.layer.Anno) {
        const labelStyle = pickLabels(attributes), q = shape[0]?.[0];
        if (type !== 1 || !labelStyle || !q) continue;
        const x = q.x * k, y = q.y * k;
        if (x < 0 || y < 0 || x >= S || y >= S) continue;   // 隣のタイルの分
        t.text.push({ x: t.x * S + x, y: t.y * S + y, code: attributes.vt_code, ...labelStyle });
      }
    }

    const fontOf = (large) => `600 ${large}px ${FONT_FAMILY}`;
    let markNames = [];
    function layoutText() {
      placed = placeLabels([...tile.values()].flatMap((t) => (t.isShown && t.text) || []).filter((a) => !range.photoMode || isPhotoLabel(a.code)),
        (sentence, large) => { scale.font = fontOf(large); return scale.measureText(sentence).width; }, markNames);
    }

    function drawSymbol(p, { image, large, sentence }, x, y) {
      const line = symbols[image];
      p.save();
      p.translate(align(x - large / 2), align(y - large / 2));
      if (image === "国道の番号") {
        p.fillStyle = color.number; p.fill(line);
        p.strokeStyle = p.fillStyle = color["number-ink"]; p.lineWidth = 1.5; p.stroke(line);
        p.font = `700 ${sentence.length > 2 ? 8 : 10}px ${FONT_FAMILY}`; p.fillText(sentence, 10, 8);
      } else {
        p.translate(.25, .25);   // 1.5px の線の端を、画素の境に合わせる
        p.lineCap = "round"; p.lineWidth = 4; p.stroke(line);   // 縁
        p.strokeStyle = color.symbol; p.lineWidth = 1.5; p.stroke(line);
      }
      p.restore();
    }

    function drawText() {
      const { left, top, w, h, coveredTop = 0 } = range, W = Math.round(w * dpr), H = Math.round(h * dpr);
      if (text.width !== W || text.height !== H) { text.width = W; text.height = H; }
      const p = text.getContext("2d");
      p.setTransform(dpr, 0, 0, dpr, 0, 0);
      p.clearRect(0, 0, w, h);
      p.textAlign = "center"; p.textBaseline = "middle"; p.lineJoin = "round";
      p.strokeStyle = color.halo; p.lineWidth = OUTLINE_WIDTH;
      for (const a of placed) {
        const x = a.x - left, y = a.y - top;
        if (x < -80 || y < -40 || x > w + 80 || y > h + 40 || (coveredTop > 0 && isUnderMarks(a, y, coveredTop))) continue;
        if (a.image) { drawSymbol(p, a, x, y); continue; }
        p.font = fontOf(a.large); p.fillStyle = color[a.colorName];
        a.rows.forEach((s, i) => {
          const lineY = y + (i - (a.rows.length - 1) / 2) * a.large * 1.2;
          p.strokeText(s, x, lineY); p.fillText(s, x, lineY);
        });
      }
    }

    let listItems = Promise.resolve(), textSequence = 0;
    // 字は、タイルが続けて届いても 1 コマに 1 回だけ置く
    const requestText = () => { textSequence ||= requestAnimationFrame(() => { textSequence = 0; if (!isDisposed) { layoutText(); drawText(); } }); };

    async function read(t) {
      const isNeeded = () => !isDisposed && tile.get(t.key) === t;
      try {
        const r = await archive.getZxy(t.z, t.x, t.y);
        if (r) await (listItems = listItems.then(yieldToMain));
        if (!isNeeded()) return;
        // 目次に無いタイル（遠い海など）は「無い」。読めたうえでの答えなので、地の色のまま
        if (r) {
          decode(t, r.data);
          fillGroups(t, false);
          if (isWaterShown) {   // 2 枚を続けて描くと、引いている指が止まる。隠しておき、水の絵は別の番で描く
            t.el.style.visibility = "hidden";
            await yieldToMain();
            if (!isNeeded()) return;
            if (isWaterShown && !t.water) copyWater(t);   // 待つあいだに、見かたや明るさが替わっていることがある
          }
          showTile(t); requestText();
        }
        t.el.dataset.state = r ? "ok" : "absent";
      } catch (e) {
        if (!isNeeded()) return;
        console.warn("下地のベクトルタイルを読めない", t.key, e);
        t.el.dataset.state = "unreachable";
        hasFailed = true;
      }
      changed();
    }

    readColors();
    return {
      surface, text, water, credit: { sentence: g.KonjakuWords.basemapCredits.vector, isProcessed: true },
      render(next) {
        let hasSwitched = !range.photoMode !== !next.photoMode;
        range = next;
        const { left, top, w, h, z } = next, needed = new Set();
        for (let x = Math.floor(left / S); x <= Math.floor((left + w) / S); x++)
          for (let y = Math.floor(top / S); y <= Math.floor((top + h) / S); y++) {
            const key = `${z - 1}/${x}/${y}`; needed.add(key);
            let t = tile.get(key);
            if (!t) {
              t = { key, z: z - 1, x, y, el: document.createElement("canvas") };
              t.el.dataset.tile = key; t.el.dataset.state = "pending";
              t.el.style.cssText = `position:absolute;width:${S}px;height:${S}px`;
              surface.appendChild(t.el);
              tile.set(key, t);
              read(t);
            }
            // 画面の画素にそろえる。半端な所に置くと、タイルの境に地の色の線が出る
            t.el.style.left = `${align(x * S - left)}px`;
            t.el.style.top = `${align(y * S - top)}px`;
            if (t.water) { t.water.style.left = t.el.style.left; t.water.style.top = t.el.style.top; }
          }
        for (const [key, t] of tile) if (!needed.has(key)) { release(t.el); release(t.water); tile.delete(key); hasSwitched = true; }
        if (hasSwitched) layoutText();
        drawText();
      },
      colorScheme() {
        readColors();
        for (const t of tile.values()) if (t.layer) fillGroups(t);
        drawText();
      },
      setWaterVisible(shouldReveal) {
        isWaterShown = shouldReveal;
        for (const t of tile.values()) if (shouldReveal) { if (t.layer) copyWater(t); } else { release(t.water); t.water = null; }
      },
      excludeMarkNames(next) { markNames = next; layoutText(); if (range) drawText(); },
      getStatus: () => (hasFailed ? "unreachable"
        : [...tile.values()].some((t) => t.el.dataset.state === "pending") ? "pending" : "ok"),
      dispose() { isDisposed = true; for (const t of tile.values()) { release(t.el); release(t.water); } tile.clear(); surface.remove(); text.remove(); water.remove(); },
    };
  }

  // vendor/vector-tile-reader.js が届かなければ、描く口を出さない。basemap.js が、はじめから画像の地図を選ぶ
  g.KonjakuBasemapVector = { ARCHIVE_URL, ...(archive && { create, preload }), pickLabels, isPhotoLabel, placeLabels, isUnderMarks };
})(typeof window === "undefined" ? globalThis : window);
