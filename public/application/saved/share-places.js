// 保存した場所を別の端末へ渡す 2 つの道（リンクと合言葉）。どちらで渡せるか、渡せないならどう言い分けるかを決める。
//   字は持たない。state の名は、画面の字の名と同じ。0 件のときに呼ばないことは、画面が守る。
//
// 環境: ブラウザと Node。import で読む

/**
 * @typedef {{ state: "ok", url: string } | { state: "tooManyForLink" | "tooManyForBoth" }} LinkResult
 * @typedef {{ state: "ok", code: string, lifetimeSeconds: number }
 *   | { state: "tooManyForBoth" }  大きすぎる。リンクも同じ字を運ぶので、どちらでも渡せない
 *   | { state: "codeFailedNoLink" }  ほかのわけで出せず、リンクも長すぎる。使えないリンクを勧めない
 *   | { state: "cannotIssue" }} CodeResult  出せない。リンクは使える
 */

// 渡せる長さの上限。18172 文字で、配信側のヘッダ上限（16KB）に当たって 431 になる。その手前で止める。
//   受け取る側（LINE やメール）が折り返すかどうかは測っていない。だから余白を残す。
const MAX_LINK_LENGTH = 12000;

/**
 * @param {object} parts
 * @param {(places: object[]) => Promise<string>} parts.pack  渡す 1 本の字にする
 * @param {import("../../domain/saved/handoff-repository.js").HandoffRepository["deposit"]} parts.deposit
 * @param {string} parts.origin  受け取る画面のサイト
 * @param {(error: unknown) => void} parts.onIssueError  合言葉の荷物を作れなかったわけを、開発者向けに控える
 */
const createSharePlaces = ({ pack, deposit, origin, onIssueError }) => {
  // サーバーが「大きすぎる」と断った字の長さの、いちばん短いもの。リンクも同じ字を運ぶので、これより短くなるまでは、どちらでも渡せない。
  //   覚えないと、合言葉は「リンクも」、リンクは「合言葉を」と、言うことが食い違う。
  let refusedLength = Infinity;
  // 荷物は # に載せる。? だと、開いた瞬間に、保存した場所ぜんぶが配信元へ届く。
  //   # から後ろはリクエストに含まれない。画面は「サーバを通さずに渡す」と言っている。
  const linkFor = (payload) => `${origin}/take#${payload}`;
  const isLinkTooLong = (payload) => linkFor(payload).length > MAX_LINK_LENGTH;

  return {
    /** リンクを作る。どこへも送らない。 @returns {Promise<LinkResult>} */
    makeLink: async (places) => {
      const payload = await pack(places);
      if (!isLinkTooLong(payload)) return { state: "ok", url: linkFor(payload) };
      return { state: payload.length >= refusedLength ? "tooManyForBoth" : "tooManyForLink" };
    },
    /** 合言葉を出す。1 回だけ預ける。投げない。呼んでよいのは「合言葉で共有」を押したときだけ。 @returns {Promise<CodeResult>} */
    issueCode: async (places) => {
      let payload = "", result = { state: "failed" };
      try {
        payload = await pack(places);
        result = await deposit(payload);
      } catch (error) { onIssueError(error); }
      if (result.state === "issued") return { state: "ok", code: result.code, lifetimeSeconds: result.lifetimeSeconds };
      if (result.state === "tooLarge") refusedLength = Math.min(refusedLength, payload.length);
      if (payload.length >= refusedLength) return { state: "tooManyForBoth" };
      return { state: isLinkTooLong(payload) ? "codeFailedNoLink" : "cannotIssue" };
    },
  };
};

export { createSharePlaces, MAX_LINK_LENGTH };
globalThis.KonjakuSharePlaces = { createSharePlaces };   // 検査が、import を外して読むための橋
