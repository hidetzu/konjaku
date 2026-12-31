// 別の端末から受け取った件数を、受け取り画面から保存一覧画面へ渡す。URL の ? に載せるか、このタブの置き場（sessionStorage）に 1 度だけ置く。
//   数えるのは受け取り画面。ここでは数え直さない（2 か所で数えると食い違う）。
//   どこにも送らない。
//
// 環境: ブラウザと Node。import で読む。置き場は引数で受け取る

const KEY = "konjaku.received";

/**
 * @typedef {{ added: number, duplicated: number }} Received  足した件数と、もう保存してあった件数
 */

const toCount = (text) => Math.max(0, Number(text) || 0);

/** URL の ? に続ける字。置き場に置くのも、同じ字 @param {Received} received */
const toQuery = ({ added, duplicated }) => `added=${added}&same=${duplicated}`;

/**
 * 件数を読む。URL に在れば、そちらを使う。どちらにも無ければ null
 * @param {string} search  いまの URL の ? から後ろ
 * @param {string | null} kept  置き場に在った字
 * @returns {Received | null}
 */
const readReceived = (search, kept) => {
  const linked = new URLSearchParams(search);
  if (!linked.has("added") && kept === null) return null;
  const params = linked.has("added") ? linked : new URLSearchParams(kept);
  return { added: toCount(params.get("added")), duplicated: toCount(params.get("same")) };
};

/** @param {() => Storage} openStorage  置き場を返す関数。触れない端末では例外になる */
const createReceivedMemory = (openStorage) => {
  const drop = () => { try { openStorage().removeItem(KEY); } catch { /* 触れなければ、置いた物も無い */ } };
  // 取ったら消す。残すと、次に開いたときにも同じ知らせが出る
  const pick = () => {
    try {
      const storage = openStorage(), kept = storage.getItem(KEY);
      if (kept !== null) storage.removeItem(KEY);
      return kept;
    } catch { return null; }   // 置き場が使えない端末では、URL で来る
  };
  return {
    toQuery,
    /** 置けたかを返す @param {Received} received */
    keep: (received) => { try { openStorage().setItem(KEY, toQuery(received)); return true; } catch { return false; } },
    drop,
    /** URL で来たときも、置き場の物は消す @param {string} search */
    take: (search) => readReceived(search, pick()),
  };
};

export { createReceivedMemory, readReceived };
globalThis.KonjakuReceivedMemory = { createReceivedMemory, readReceived };   // 検査が、import を外して読むための橋
