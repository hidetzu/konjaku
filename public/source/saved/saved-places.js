// 今昔 v0.1.0 — 保存した場所の控え。
//
// ⚠ **DOM も地図も持たない。**⚠ **Node からそのまま呼べる**
//   （`.claude/rules/javascript.md`。⚠ **検査がブラウザ抜きで回せる**）。
//   ⚠ **置き場は引数で受け取る。**⚠ `localStorage` を直接触らない。
//
// ⚠ **文言を持たない**（`.claude/rules/domain.md`）。⚠ 数と意味だけ。
//   ⚠ 「きょう」「きのう」のような言い方は、⚠ **画面側が決める。**
(function (g) {
  "use strict";

  // 版。控えた形が変わったら上げる。⚠ **上げると前の版は読まれない**（混ざらない）
  const KEY = "konjaku-next-saved-v1";

  // 同じ場所を二重に保存しない距離。
  //   ⚠ **地図の中心は指で少し動く。**⚠ 厳密に一致することはまず無い。
  //   ⚠ 50m は「同じ交差点なら同じ場所」と読める幅。⚠ 建物 1 棟より広く、⚠ 街区より狭い。
  const SAME_M = 50;

  // 置き場が読めないことがある（⚠ プライベートモード・⚠ 容量切れ）。
  //   ⚠ **読めないときは空として扱い、⚠ 画面を止めない**（`javascript.md`）。
  //   ⚠ **「空」と「読めない」は返り値で分ける。**⚠ 画面側が言い分けられるように。
  //   ok は「読めた、と画面で言ってよいか」、書ける は「書いても消えるものが無いか」。
  //   一覧として読めていれば書ける。読めない行は、書くときに末尾へ戻すので消えない。
  function load(store) {
    try {
      const raw = store.getItem(KEY);
      if (raw === null) return { ok: true, canWrite: true, list: [], unreadableRows: [] };
      const v = JSON.parse(raw);
      if (!Array.isArray(v)) return { ok: false, canWrite: false, list: [] };
      // ⚠ **座標が無いものは一覧に出さない。**⚠ 戻れない記録だから。
      //   ただし端末からは消さない（読めない行 として返し、update が書き戻す）。
      //   1 件も読めなければ「無い」ではなく「読めない」。
      const isReadable = (r) => r && isFinite(r.lon) && isFinite(r.lat);
      const list = v.filter(isReadable), unreadableRows = v.filter((r) => !isReadable(r));
      return { ok: !unreadableRows.length || list.length > 0, canWrite: true, list, unreadableRows };
    } catch {
      return { ok: false, canWrite: false, list: [] };
    }
  }

  function save(store, list) {
    const text = JSON.stringify(list);
    try { store.setItem(KEY, text); return store.getItem(KEY) === text; }   // 書いたあとに読み直して、確かめる
    catch { return false; }   // ⚠ 容量切れ。⚠ 握りつぶさず、⚠ 失敗を返す
  }

  // 控えを変える。書く直前に読み直し、自分の変更だけを当てる（docs/adr/0065 の追記）。
  //   開いたときの一覧を丸ごと書くと、そのあいだにほかのタブで足したものが消え、外したものが戻る。
  //   控えの全体が読めないときは書かない（list は null）。空とみなして書くと、全部消える。
  //   一部の行だけ読めないときは、読める行が 0 件でも書く。止めると、最後の 1 件を外したあと戻せない。
  //   変える(list) が同じ list を返したら、変わっていないので書かない。
  function update(store, change) {
    const r = load(store);
    if (!r.canWrite) return { ok: false, list: null };
    const list = change(r.list);
    return { ok: list === r.list || save(store, [...list, ...r.unreadableRows]), list };
  }

  // 画面が控えを変える口は、ここだけ。タブどうしで順番を待ち、1 つずつ update する。
  //   待たないと、2 つのタブが同時に読んで書いたとき、後に書いたほうが、先の変更を消す。
  //   返すのは Promise。中身は update と同じ。書けたと言うのは、これが ok を返してから。
  //   WAIT_MS 待っても順番が来なければ、書かずに ok: false を返す。そのあと順番が来ても、もう書かない。
  //   待つあいだに画面を離れるときは、待たずに書く。離れたあとに、もう一度押してもらうことはできない。
  //   順番待ちが無いブラウザ（http で開いた所も）では、その場で書く。
  const WAIT_MS = 2000;
  const waiting = new Set();
  const writeAll = () => { for (const write of [...waiting]) write(); };
  g.addEventListener?.("pagehide", writeAll);
  g.addEventListener?.("visibilitychange", () => { if (g.document.visibilityState === "hidden") writeAll(); });

  const change = (store, changeList) => new Promise((resolve, reject) => {
    const locks = g.navigator?.locks;
    if (!locks) { resolve(update(store, changeList)); return; }
    const canceler = new AbortController();
    // 先に来た 1 つだけが効く。残りは取り消す
    const once = (answer) => () => {
      if (!waiting.delete(write)) return;
      clearTimeout(timer);
      canceler.abort();
      try { resolve(answer()); } catch (e) { reject(e); }
    };
    const write = once(() => update(store, changeList));
    const timer = setTimeout(once(() => ({ ok: false, list: [] })), WAIT_MS);
    waiting.add(write);
    // 順番待ちそのものを使えないと断られたら（置き場の設定など）、その場で書く
    locks.request(KEY, { signal: canceler.signal }, write).catch(write);
  });

  // いまの地点に一致する記録。50m 以内で、いちばん近いもの。無ければ null。
  //   控えの行を、つなぎとして、そのまま点の代わりに渡している。行が point を持つ形にするまで。
  //   保存した場所どうしは 50m より離れているが、その中ほどに立つと、2 件とも 50m 以内に入る。
  function findAt(list, point) {
    let nearest = null, nearestM = SAME_M;
    for (const r of list) {
      const m = g.KonjakuDisplacement.distanceBetween(point, r);
      if (nearest ? m < nearestM : m <= SAME_M) { nearest = r; nearestM = m; }
    }
    return nearest;
  }

  // 足す。⚠ **同じ場所が既に在れば、⚠ 増やさずにそのまま返す。**
  //   ⚠ **新しいものが先頭。**⚠ 一覧は上から新しい順に読む。
  function add(list, rec) {
    if (findAt(list, rec)) return list;
    return [rec, ...list];
  }

  // 外す。⚠ **一致するものだけ 1 件。**
  function remove(list, point) {
    const hit = findAt(list, point);
    return hit ? list.filter((r) => r !== hit) : list;
  }

  // 外して、元に戻すのに要る控え（undo）も返す。next は、外したもののすぐ後ろに在ったもの。
  //   無ければ list はそのまま、undo は null（ほかのタブで、先に外されていた）。
  //   地図の「★ 保存」と一覧の「削除」が使う。戻すのは putBack(list, undo.rec, undo.next)。
  function takeOut(list, point) {
    const rec = findAt(list, point);
    return { list: remove(list, point), undo: rec && { rec, next: list[list.indexOf(rec) + 1] ?? null } };
  }

  // 外したものを、元の並びへ戻す。次 は、外したときにすぐ後ろに在ったもの（無ければ null）。
  //   番号では覚えない。外しているあいだに、ほかのタブで上に足されると 1 つずれる。
  //   次 も外されていたら、保存した時刻の順（新しいものが先頭）で入れる。
  //   もう同じ場所が在るなら、増やさない。
  function putBack(list, rec, next) {
    if (findAt(list, rec)) return list;
    let i = next ? list.findIndex((r) => r.lon === next.lon && r.lat === next.lat && r.at === next.at) : -1;
    if (next && i < 0) i = list.findIndex((r) => (r.at ?? 0) < (rec.at ?? 0));
    return i < 0 ? [...list, rec] : [...list.slice(0, i), rec, ...list.slice(i)];
  }

  // ---- 別の端末へ手渡す ----
  //
  // ⚠ **サーバに置かない**（`docs/adr/0048`）。⚠ **URL に載せて渡す。**
  //   ⚠ **要るものが何も無く、⚠ 言えなくなることが 1 つも無い**（⚠ そこが 5 段目との違い）。
  //
  // ⚠ **控えの形をそのまま載せない。**⚠ **並びを決めて詰める**（⚠ 鍵の字が件数ぶん減る）。
  //   ⚠ **説明文（gloss）は載せない。**⚠ **区分名から作り直せる**（`words.js`）。
  //   ⚠ **同じ字を 2 か所に持たない**（`CLAUDE.md` §3）。
  //
  // ⚠ **実測（2026-08-29）**: ⚠ **圧縮なしで 17 件が 1900 文字。**
  //   ⚠ **圧縮すると 50 件で 1474 文字。**
  //   ⚠ **圧縮そのものはここに持たない。**⚠ **渡してもらう**（⚠ ブラウザは CompressionStream、
  //     ⚠ Node は zlib。⚠ ここが両方を知ると、⚠ 検査がブラウザ抜きで回せなくなる）。
  const version = { raw: "1", compressed: "2" };

  // 並び: [lat, lon, name, value, at, meiji]
  //   ⚠ **lat が先**（⚠ URL の ?ll= と同じ順。⚠ 逆にすると別の場所になる）
  //   ⚠ **meiji は末尾に足した**（2026-11-21。`docs/adr/0122`）。⚠ **版は上げない。**
  //     ⚠ 前の受け手は 6 つ目を読まずに捨て、⚠ 新しい受け手は 5 つの並びを null として読む。
  //     ⚠ **どちらの向きでも、⚠ 前からある 5 つは欠けない。**
  const pack = (list) => JSON.stringify(list.map((r) => [
    ...g.KonjakuPoint.formatPoint({ lon: Number(r.lon), lat: Number(r.lat) }).split(",").map(Number),
    r.name ?? null, r.value ?? null, r.at ?? 0, r.meiji ?? null,
  ]));

  // ⚠ **戻すのは Domain の形。**⚠ **説明文は画面が作る**（`domain.md`）。
  function parseText(text) {
    let v;
    try { v = JSON.parse(text); } catch { return null; }
    if (!Array.isArray(v)) return null;
    const out = [];
    for (const r of v) {
      if (!Array.isArray(r) || r.length < 5) continue;
      const [lat, lon, name, value, at, meiji] = r;
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;   // 座標が無いものは捨てる
      out.push({ lat, lon, name: name ?? null, value: value ?? null, at: Number(at) || 0,
                 meiji: typeof meiji === "string" && meiji ? meiji : null });
    }
    return out;
  }

  // 手渡しの字を作る。圧縮できるなら圧縮する。できなくても渡せる。
  //   ⚠ **圧縮できたかどうかを、⚠ 先頭 1 文字で名乗る。**⚠ **受け取る側が読み分ける。**
  async function toText(list, deflate) {
    const j = pack(list);
    if (deflate) {
      try { return version.compressed + await deflate(j); } catch { /* 生で渡す */ }
    }
    return version.raw + b64(j);
  }

  async function fromText(text, inflate) {
    if (typeof text !== "string" || !text) return null;
    const versionMark = text[0], content = text.slice(1);
    if (versionMark === version.raw) { const j = unb64(content); return j === null ? null : parseText(j); }
    if (versionMark === version.compressed) {
      if (!inflate) return null;                 // 読めない。読めなかったと返す（空ではない）
      try { return parseText(await inflate(content)); } catch { return null; }
    }
    return null;                                 // 知らない版。黙って空にしない
  }

  // base64url。⚠ **Node もブラウザも同じ答えになる形で書く。**
  //   ⚠ **`-` `_` と、⚠ 末尾の `=` を落とすことは、⚠ 渡す側と受け取る側で必ずそろえる。**
  //   ⚠ **食い違っても、⚠ どちらも例外を投げずに「読めない」で返ってくる**ので、
  //   ⚠ **黙って手渡しだけが通らなくなる。**⚠ **だから 1 か所に置く**（`CLAUDE.md` §3）。
  //   ⚠ **圧縮した中身（バイト列）を渡すのは呼ぶ側**なので、⚠ **バイト列の口も外へ出す。**
  const bytes2b64 = (bytes) => {
    let bin = "";
    for (const b of bytes) bin += String.fromCharCode(b);
    return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  };
  const b642bytes = (s) => {
    const b = atob(s.replace(/-/g, "+").replace(/_/g, "/"));
    return Uint8Array.from(b, (c) => c.charCodeAt(0));
  };
  const b64 = (s) => bytes2b64(new TextEncoder().encode(s));
  const unb64 = (s) => {
    try { return new TextDecoder().decode(b642bytes(s)); } catch { return null; }
  };

  // 受け取ったものを、いまの控えへ混ぜる。
  //   ⚠ **足すだけ。**⚠ **消さない**（⚠ 片方で消したものが両方から消えるのを避ける）。
  //   ⚠ **同じ場所は 50m で判定**（⚠ 保存のときと同じ道具）。
  //   ⚠ **ぶつかったら、⚠ 先に見つけたほう（at が古いほう）を残す。**
  //   ⚠ **name は在るほうを採る**（⚠ 取れなかったを「無い」にしない）。
  function merge(current, received) {
    const out = [...current];
    let added = 0, duplicated = 0;
    for (const r of received) {
      const hit = findAt(out, r);
      if (!hit) { out.push({ ...r }); added++; continue; }
      duplicated++;
      if (r.at && (!hit.at || r.at < hit.at)) hit.at = r.at;
      if (!hit.name && r.name) hit.name = r.name;
      if (!hit.value && r.value) hit.value = r.value;
      if (!hit.meiji && r.meiji) hit.meiji = r.meiji;
    }
    out.sort((a, b) => (b.at ?? 0) - (a.at ?? 0));   // 新しいものが先頭
    return { list: out, added, duplicated };
  }

  g.KonjakuSaved = { KEY, SAME_M, load, save, update, change, WAIT_MS, findAt, add, remove, takeOut, putBack,
                     toText, fromText, merge, bytes2b64, b642bytes };
})(typeof globalThis !== "undefined" ? globalThis : this);
