// 外部から来た文字列を、HTML として実行させない。
//
// 地図のラベルや住所検索の応答は第三者のデータで、こちらが中身を保証できない。
// 取り込み側では落とさず、描くときにここを通す。取り込み済みの土地と、実行時に問い合わせる土地で、答えを変えないため。
//
// 表示される文字は変えない。実体参照はブラウザが元の文字に戻して描くので、「＆」や「<」を含む正しい地名がそのまま出る。
// 読み上げ（SpeechSynthesis）には通さない。あちらは HTML ではない。通す先は「タグを含む文字列を組み立てているところ」だけ。
//
// 静的検査が、使う画面がこれを読み込んでいることと、外部由来の受け皿が esc() を通っていることを見ている。

// ' も落とす。属性を '…' で囲む書き方が1つでも混ざると、" だけでは破れる
const MAP = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

// null / undefined は空文字。"null" と描かない
const esc = (v) => v == null ? "" : String(v).replace(/[&<>"']/g, (c) => MAP[c]);

// href に入れてよい URL か。
//   esc() だけでは href="javascript:..." は塞げない。引用符を実体参照にしても、押した瞬間に実行される。
//   判定は字面の先頭一致ではなく、URL として解いた結果の scheme で見る。
//   「 javascript:」（前置の空白）・「JavaScript:」・「java\tscript:」は、字面の比べをすり抜ける。
//   http/https 以外は空文字を返す。呼ぶ側は、空ならリンクそのものを出さない（押しても何も起きない導線を置かない）。
const escUrl = (v) => {
  const s = String(v ?? "").trim();
  let u;
  try { u = new URL(s, document.baseURI); } catch { return ""; }
  return (u.protocol === "http:" || u.protocol === "https:") ? esc(u.href) : "";
};

export { esc, escUrl };
globalThis.KonjakuEsc = { esc, escUrl };   // まだ import していない側のための橋
