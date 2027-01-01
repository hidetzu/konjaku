// 保存した場所の控え。
//
// DOM も地図も持たない。置き場は引数で受け取り、localStorage を直接触らない。検査がブラウザ抜きで回せる。
// 文言を持たない。数と意味だけ。「きょう」「きのう」のような言い方は、画面側が決める。

// 版。控えた形が変わったら上げる。上げると前の版は読まれない（混ざらない）
import * as KonjakuPoint from "../../domain/point/point.js";
import * as KonjakuSavedPlaces from "../../domain/saved/saved-places.js";

const { SAME_M, findAt, add, remove, takeOut, putBack, merge } = KonjakuSavedPlaces;   // 使う画面を替えるまで、ここからも渡す

const KEY = "konjaku-next-saved-v1";

// 置き場が読めないことがある（プライベートモード・容量切れ）。読めないときは空として扱い、画面を止めない。
//   「空」と「読めない」は返り値で分ける。画面側が言い分けられるように。
//   読めない行は、書くときに末尾へ戻すので消えない。だから、一覧として読めていれば書ける。
function load(store) {
  try {
    const raw = store.getItem(KEY);
    if (raw === null) return { ok: true, canWrite: true, list: [], unreadableRows: [] };
    const v = JSON.parse(raw);
    if (!Array.isArray(v)) return { ok: false, canWrite: false, list: [] };
    // 座標が無いものは一覧に出さない。戻れない記録だから。
    //   ただし端末からは消さない（読めない行として返し、update が書き戻す）。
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
  catch { return false; }   // 容量切れ。握りつぶさず、失敗を返す
}

// 控えを変える。書く直前に読み直し、自分の変更だけを当てる。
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
globalThis.addEventListener?.("pagehide", writeAll);
globalThis.addEventListener?.("visibilitychange", () => { if (globalThis.document.visibilityState === "hidden") writeAll(); });

const change = (store, changeList) => new Promise((resolve, reject) => {
  const locks = globalThis.navigator?.locks;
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

// ---- 別の端末へ手渡す ----
//
// サーバに置かず、URL に載せて渡す。
// 控えの形をそのまま載せず、並びを決めて詰める（鍵の字が件数ぶん減る）。
//   説明文（gloss）は載せない。区分名から作り直せる。
// 圧縮しないと 17 件で 1900 文字、圧縮すると 50 件で 1474 文字。
//   圧縮そのものはここに持たず、渡してもらう（ブラウザは CompressionStream、Node は zlib。両方を知ると、検査がブラウザ抜きで回せなくなる）。
const version = { raw: "1", compressed: "2" };

// 並び: [lat, lon, name, value, at, meiji]
//   lat が先（URL の ?ll= と同じ順。逆にすると別の場所になる）
//   meiji は末尾に足し、版は上げていない。
//     前の受け手は 6 つ目を読まずに捨て、新しい受け手は 5 つの並びを null として読む。どちらの向きでも、ほかの 5 つは欠けない。
const pack = (list) => JSON.stringify(list.map((r) => [
  ...KonjakuPoint.formatPoint({ lon: Number(r.lon), lat: Number(r.lat) }).split(",").map(Number),
  r.name ?? null, r.value ?? null, r.at ?? 0, r.meiji ?? null,
]));

// 説明文は戻さない。画面が作る。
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
//   圧縮できたかどうかを、先頭 1 文字で名乗る。受け取る側が読み分ける。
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

// base64url。Node もブラウザも同じ答えになる形で書く。
//   「-」「_」と、末尾の「=」を落とすことは、渡す側と受け取る側で必ずそろえる。食い違うと、どちらも例外を投げずに「読めない」で返り、黙って手渡しだけが通らなくなる。
//   圧縮した中身（バイト列）を渡すのは呼ぶ側なので、バイト列の口も外へ出す。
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

/** その場所を保存したときの名を引く関数を作る。openStorage は置き場を返す関数（触れない端末では例外になる）。名が無い・読めないときは null */
const createReadSavedName = (openStorage) => (point) => {
  try {
    const { ok, list } = load(openStorage());
    return (ok ? findAt(list, point) : null)?.name ?? null;
  } catch { return null; }
};

/**
 * 置き場を結んだ控え。画面は置き場も鍵も知らずに、読む・変える・使えるかだけを見る。
 *   置き場が使えないことと、1 件も無いことは違う。canUse が false なのは、置き場そのものに触れないときだけ
 * @param {() => Storage} openStorage  置き場を返す関数。触れない端末では例外になる。はじめに 1 度だけ呼ぶ
 * @param {Pick<EventTarget, "addEventListener">} events  ほかのタブの知らせ（storage）が届く先
 */
const openSavedPlaces = (openStorage, events = globalThis) => {
  const store = (() => {
    try { const opened = openStorage(); opened.getItem(KEY); return opened; } catch { return null; }
  })();
  return {
    canUse: store !== null,
    load: () => load(store),
    /** 書けなかったときの list は、置き場に触れない・順番が来ないなら []、控えが壊れていて読めないなら null */
    change: async (changeList) => (store ? change(store, changeList) : { ok: false, list: [] }),
    /** ほかのタブが控えを変えたら呼ぶ。置き場が丸ごと消えたときは、鍵が null で来る */
    watch: (onChange) => { events.addEventListener("storage", ({ key }) => { if (key === KEY || key === null) onChange(); }); },
    findAt, add, takeOut, putBack, merge,
  };
};

export { KEY, SAME_M, load, save, update, change, WAIT_MS, findAt, add, remove, takeOut, putBack, toText, fromText, merge, bytes2b64, b642bytes, createReadSavedName, openSavedPlaces };
globalThis.KonjakuSaved = { KEY, SAME_M, load, save, update, change, WAIT_MS, findAt, add, remove, takeOut, putBack,
  toText, fromText, merge, bytes2b64, b642bytes, createReadSavedName, openSavedPlaces };   // まだ globalThis から引いている側（画面の検査）のための橋
