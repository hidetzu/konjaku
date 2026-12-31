// 出した合言葉を、もう一度出してよいか。計算だけ。画面・通信・置き場には触らない。
//
//   控え = 控える({ word, ttl秒, 押した, 中身 })
//   見分ける(控え, 中身, 今)  "無い"｜"使える"｜"切れた"｜"変わった"
//   残りの字(控え, 今)        "あと 4 分 30 秒使えます"
//
// 時刻はどれもミリ秒。中身は、いまの保存を 1 本にした字。同じかどうかしか見ない。
//
// 環境: classic script。<script src="./domain/saved/share-code.js"></script> → globalThis.KonjakuShareCode
(function (g) {
  "use strict";

  // 期限は、押した時刻から数える。返事が来た時刻から数えると、サーバの期限より後まで「使えます」と言う。
  const remember = ({ word, ttlSeconds, pressed, content }) => ({ word, deadline: pressed + ttlSeconds * 1000, content });

  // 中身が変わっていたら、期限が残っていても出さない。その合言葉で渡るのは、前の保存だから。
  const classify = (issued, content, now) =>
    !issued ? "無い" : now >= issued.deadline ? "切れた" : issued.content !== content ? "変わった" : "使える";

  // 切り上げる。使えるあいだは「0 秒」と言わない。
  const remainingText = (issued, now) => {
    const seconds = Math.max(0, Math.ceil((issued.deadline - now) / 1000)), minutes = Math.floor(seconds / 60);
    return `あと ${minutes ? `${minutes} 分 ` : ""}${seconds % 60} 秒使えます`;
  };

  g.KonjakuShareCode = { remember, classify, remainingText };
})(typeof window === "undefined" ? globalThis : window);
