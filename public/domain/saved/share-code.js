// 出した合言葉を、もう一度出してよいか。計算だけ。画面・通信・置き場には触らない。
//
//   issued = remember({ word, ttlSeconds, pressed, content })
//   classify(issued, content, now)  "none"（出していない）｜"usable"｜"expired"（時間切れ）｜"changed"（保存が変わった）
//   remainingSeconds(issued, now)   あと何秒使えるか
//
// 時刻はどれもミリ秒。中身は、いまの保存を 1 本にした字。同じかどうかしか見ない。
//
// 環境: import で読む。まだ import していない側には、globalThis.KonjakuShareCode

// 期限は、押した時刻から数える。返事が来た時刻から数えると、サーバの期限より後まで「使えます」と言う。
const remember = ({ word, ttlSeconds, pressed, content }) => ({ word, deadline: pressed + ttlSeconds * 1000, content });

// 中身が変わっていたら、期限が残っていても出さない。その合言葉で渡るのは、前の保存だから。
const classify = (issued, content, now) =>
  !issued ? "none" : now >= issued.deadline ? "expired" : issued.content !== content ? "changed" : "usable";

// 切り上げる。使えるあいだは「0 秒」と言わない。
const remainingSeconds = (issued, now) => Math.max(0, Math.ceil((issued.deadline - now) / 1000));

export { remember, classify, remainingSeconds };
globalThis.KonjakuShareCode = { remember, classify, remainingSeconds };   // まだ import していない側のための橋
