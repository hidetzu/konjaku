// 使われ方を自分のサーバーへ送る口と、訪問の印の置き場。
//
// 環境: ブラウザと Node。import で読む

// 印の置き場は、Cookie ではなく、端末の localStorage
const KEY = "konjaku-visit-v1";

/**
 * openStorage は localStorage を返す。触れない端末では例外になる。createId は、新しい印の字を作る。
 * @returns {import("../../domain/usage/usage-event.js").VisitStore}
 */
const createVisitStore = ({ openStorage, createId }) => {
  let storage = null;
  try { const opened = openStorage(); opened.getItem(KEY); storage = opened; } catch { /* 触れない端末では、印なしで数える */ }

  const read = () => {
    try { return JSON.parse(storage.getItem(KEY)); } catch { return null; }
  };
  const create = (day) => {
    if (!storage) return { id: null, day, isStored: false };
    const id = createId();
    try { storage.setItem(KEY, JSON.stringify({ id, day })); } catch { return { id, day, isStored: false }; }
    return { id, day, isStored: true };
  };
  return { read, create };
};

/** @returns {import("../../domain/usage/usage-event.js").UsageRepository} */
const createUsageApi = ({ fetch }) => ({
  send(body) {
    try {
      fetch("/api/events", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        keepalive: true,   // 画面を離れるときも届ける
        // 場所つきの住所を開いていると、Referer に座標が載る。
        //   mode は足さない。cors のほかにすると、サーバーが見る Origin が null になりうる
        referrerPolicy: "no-referrer",
      }).catch(() => {});
    } catch { /* 数えられなかっただけ。画面は続ける */ }
  },
});

export { createVisitStore, createUsageApi };
