// URL を渡す。端末の共有を先に使い、無いか、使えなければ写す。
//   返すのは、どうなったかの名だけ。字にするのは画面。
//   渡すのは URL だけ。題や説明を付けると、受け取ったアプリが URL とつないでしまい、開けないことがある。
//
// 環境: ブラウザと Node。import で読む

/** @typedef {{ share?: (data: { url: string }) => Promise<void>, clipboard?: { writeText: (text: string) => Promise<void> } }} Device */

/** 写す。 @param {string} url @param {Device} [device] @returns {Promise<"copied" | "failed">} */
const copyUrl = async (url, device = globalThis.navigator) => {
  try { await device.clipboard.writeText(url); return "copied"; } catch { return "failed"; }
};

/** cancelled は、利用者がやめただけ。失敗ではないので、写さない。
 *  @param {string} url @param {Device} [device] @returns {Promise<"shared" | "cancelled" | "copied" | "failed">} */
const shareUrl = async (url, device = globalThis.navigator) => {
  if (device.share) {
    try { await device.share({ url }); return "shared"; } catch (error) { if (error?.name === "AbortError") return "cancelled"; }
  }
  return copyUrl(url, device);
};

export { shareUrl, copyUrl };
globalThis.KonjakuShareUrl = { shareUrl, copyUrl };   // 検査が、import を外して読むための橋
