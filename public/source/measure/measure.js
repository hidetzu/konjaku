// 計測。何が起きたかを日ごとに数える。
// どこから来た人が、どこまで進み、どこでやめたかを見えるようにする。無いと、画面を直しても効いたかどうかが分からない。
//
// 記録しないもの: 座標、町名、user-agent、検索した語。画面が「ここに書いていないことは、していません」と言っているので、書いていないことはしない。
//
// 訪問の印は、端末の中で作る。Cookie ではない。記録と一緒に送り、サーバの記録にも残る（画面もそう言っている）。
//   日が変わると別の印になるので、「昨日も来た人」は数えられない。リピーター率はこの形では出せない。
//
// DOM も地図も fetch も持たない（fetch は呼ぶ側が渡す）。検査がブラウザ抜きで回せる。

// 送ってよいイベント。書いていないものは送らない・受け取らない。
//   増やすときは、ここと worker 側の両方に足す（検査が突き合わせる）。
//   画面を開いたことは page_load 1 本で表し、どの画面かは metadata が持つ。画面ごとに別の名前を作ると、同じ問いに答える名前が 2 つになる。
const EVENTS = new Set([
  "page_load",     // 画面を開いた（metadata.page がどの画面か）
  "map_opened",    // 地図で足元の判定が出た（＝場所を調べた）
  // 前の記録には、もう送らない detail_view と deep_accessed が残っている。集計は deep_accessed も見る。
  "save_place",    // 「☆ 保存」を押して、端末に書けた。元に戻したときは数えない
  "shared",        // 「この場所を共有」を押した
  // 「土地の境目」の判定。出せなかったときも送る。出せた数しか無いと、「何回中の何回か」が言えない。
  //   送るのは 5 通りのどれか、だけ。座標も距離も区分名も送らない。
  "border_judged",
]);

// 境目の判定（境目の答えを、くわしく画面が下の 5 つの字に直す）。
//   字を替えない。前に送った記録と、同じ問いの名が 2 つになる。
//   「読めなかった」を落とすと、分母が縮んで「出せた割合」が高く見える。
const BORDERS = new Set(["ok", "遠い", "見えない", "足元が無い", "読めなかった"]);

// 画面の名前。metadata.page に入れる。
const PAGES = new Set(["about", "map", "deep", "saved", "take", "privacy", "terms"]);

// いま出している場所の出どころ。画面が既に判定しているものを、そのまま借りる。ここは鍵だけ。
const ENTRIES = new Set(["default", "link", "map", "search", "here"]);

// 流入元。列挙したものだけ記録する。
// 任意の字を通すと、外から好きなラベルを増やせて、この表が信用できなくなる。
//   生の URL は残さない。ここに在る名前へ畳んでから送る。
const SOURCES = new Set([
  "app-village",   // ?from=app-village / www.app-village.jp
  "tsukutta.app",  // ?from=tsukutta / tsukutta.app
  "konjaku",       // 同じサイトの中から
  "search",        // 検索から（どの検索かは残さない）
  "share",         // 共有された URL から
                   //   「この場所を共有」から出た URL だけに付く印。
                   //   自分の別の端末へ渡すときは付けない（あれは共有ではない。画面が「自分あてに送るもの」と言っている）。
  "other",         // 列挙の外から来た（どこかは残さない）
  "direct",        // どこからも来ていない（直接開いた・ブックマーク）
]);

// 列挙の外の相手を、どの名前へ畳むか。
//   ホスト名だけ見る。パスもクエリも見ない（他人の閲覧元を集めない）。
//
// 検索は 1 つの名前へ畳む。分けないと other になり、誰かが貼ったリンクと区別できない。
//   検索の入口だけを合わせる。docs.google.com や news.yahoo.co.jp は検索ではない。広く合わせると、書類の共有リンクまで「検索から来た」になる。
//   網羅したとは言わない。ここに無い相手は「検索ではない」ではなく「知らない」なので、other へ落ちる。
const HOSTS = [
  [/(^|\.)app-village\.jp$/, "app-village"],
  [/(^|\.)tsukutta\.app$/, "tsukutta.app"],
  [/(^|\.)konjaku\.hidetzu\.work$/, "konjaku"],
  // Google は国ごとに別のホスト名（google.com / google.co.jp …）。www. と裸だけを合わせる。
  [/^(www\.)?google\.[a-z]{2,3}(\.[a-z]{2})?$/, "search"],
  [/^(www\.)?bing\.com$/, "search"],
  // Yahoo! は検索だけ。news.yahoo.co.jp から来るのは記事のリンク。
  [/^search\.yahoo\.(co\.jp|com)$/, "search"],
  [/^(html\.|lite\.)?duckduckgo\.com$/, "search"],
  [/^(www\.)?ecosia\.org$/, "search"],
  [/^(www\.)?startpage\.com$/, "search"],
];

// ?from= の字を、列挙の名前へ直す。
const FROM = { "app-village": "app-village", tsukutta: "tsukutta.app", "tsukutta.app": "tsukutta.app",
               share: "share" };

// 流入元を決める。順番に意味がある。
//   1 こちらが貼ったリンクの印（?from=）があれば、それ
//   2 無ければ、来た相手のホスト名を列挙の名前へ畳む
//   3 どちらも無ければ direct
// 返すのは必ず SOURCES の中の 1 つ。生の字は返さない。
const referralSource = ({ from = null, referrer = "" } = {}) => {
  const key = String(from ?? "").toLowerCase();
  const token = Object.hasOwn(FROM, key) ? FROM[key] : null;   // じかに引くと、constructor のような、どの物にも在る名で、字でない物が返る
  if (token) return token;
  // 知らない印が付いていたら、direct に落とさない。direct は「どこからも来ていない」の意味で、流入に数えない。
  //   ?from= が在ること自体が「こちらが貼ったリンクから来た」という観測。知らないのは「どこから」だけ。
  //   知らない印でも、ホスト名が読めるならそちらが正しい（?from=note を検索で見つけて来た人は search）。
  const hasUnknownToken = !!from && !token;
  if (!referrer) return hasUnknownToken ? "other" : "direct";
  let host = "";
  try { host = new URL(referrer).hostname; } catch { return "other"; }
  for (const [token, name] of HOSTS) if (token.test(host)) return name;
  return "other";
};

// 訪問の印。端末の中で作り、記録と一緒に送る。日が変わると別の印になる。
//   置き場は呼ぶ側が渡す。触れないことがある（プライベートモードなど）。そのときは印なしで進む。
const KEY = "konjaku-visit-v1";
// 日の境目は、日本時間の 0 時。端末の時刻帯では決めない（旅先でも、同じ時に替わる）。
const japanDate = (now) => new Date(now + 9 * 3600e3).toISOString().slice(0, 10);   // YYYY-MM-DD
// 置き場の字は、この画面の外でも書き換えられる。自分で作る印の形（UUID）でなければ使わない。知らない字を、印として送らないため。
const MARK_FORM = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
// 送るたびに呼ぶ。タブを開いたまま日をまたいでも、前の日の印を使わない。
//   控え は、前に呼んだときの返り。置けなかった印は置き場に無いので、同じ日のあいだはこれを使う
//   （使わないと、1 件ごとに別の訪問になる）。
const visit = (store, { now = Date.now(), createId = () => crypto.randomUUID(), cached: cache = null } = {}) => {
  const day = japanDate(now);
  if (!store) return { id: null, day, isNew: false, isStored: false };
  let previousVisit = null;
  try { previousVisit = JSON.parse(store.getItem(KEY) ?? "null"); } catch { previousVisit = null; }
  if (previousVisit && previousVisit.day === day && typeof previousVisit.id === "string" && MARK_FORM.test(previousVisit.id))
    return { id: previousVisit.id, day, isNew: false, isStored: true };
  if (cache && cache.id && !cache.isStored && cache.day === day) return { ...cache, isNew: false };
  const id = createId();
  try { store.setItem(KEY, JSON.stringify({ id, day })); }
  catch { return { id, day, isNew: true, isStored: false }; }
  return { id, day, isNew: true, isStored: true };
};

// 送る本文を作る。列挙の外は作らない（null を返す）。
//   ここで弾いても、受け側でもう一度弾く。片方だけに頼らない。
// page と border は、同時に入れない。「どの画面が開かれたか」は metadata.page で引いているので、判定の行に page を入れると、画面を開いた数に混ざる。
const body = ({ event, visitId = null, referralSource: visitSource = "direct", entry = null, page = null, border = null } = {}) => {
  if (!EVENTS.has(event)) return null;
  if (!SOURCES.has(visitSource)) return null;
  if (entry !== null && !ENTRIES.has(entry)) return null;
  if (page !== null && !PAGES.has(page)) return null;
  if (border !== null && !BORDERS.has(border)) return null;
  if (page !== null && border !== null) return null;
  return {
    event_type: event,
    session_id: typeof visitId === "string" && visitId ? visitId : null,
    referrer: visitSource,
    entry_point: entry,
    metadata: page ? { page } : (border ? { border: border } : null),
  };
};

export { EVENTS, PAGES, ENTRIES, SOURCES, BORDERS, KEY, referralSource, visit, body };
globalThis.KonjakuMeasure = { EVENTS, PAGES, ENTRIES, SOURCES, BORDERS, KEY, referralSource, visit, body };   // まだ import していない側のための橋
