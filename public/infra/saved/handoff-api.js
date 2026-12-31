// 合言葉の預け入れと受け取り。サーバーの返す番号を、画面が言い分ける答えに替える。画面の字は持たない。
//
// 環境: ブラウザと Node。import で読む

const RECEIVE_STATE = { 404: "unknownCode", 410: "expired", 429: "tooManyAttempts" };

/** @param {{ timeoutMs: number }} parts  @returns {import("../../domain/saved/handoff-repository.js").HandoffRepository} */
const createHandoffApi = ({ timeoutMs }) => ({
  async deposit(payload) {
    try {
      const response = await fetch("/api/handoff", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ payload }), signal: AbortSignal.timeout(timeoutMs),
      });
      if (response.status === 413) return { state: "tooLarge" };
      const body = response.ok ? await response.json() : null;
      if (body?.code) return { state: "issued", code: body.code, lifetimeSeconds: body.ttl_sec ?? 300 };
    } catch (error) { console.warn("handoff deposit failed:", error); }
    return { state: "failed" };
  },
  async receive(code) {
    let response, body;
    try {
      response = await fetch(`/api/handoff/${encodeURIComponent(code)}`, { signal: AbortSignal.timeout(timeoutMs) });
      body = response.ok ? await response.json() : null;
    } catch { return { state: "noReply" }; }
    if (RECEIVE_STATE[response.status]) return { state: RECEIVE_STATE[response.status] };
    return response.status === 200 && body?.payload ? { state: "received", payload: body.payload } : { state: "failed" };
  },
});

export { createHandoffApi };
globalThis.KonjakuHandoffApi = { createHandoffApi };   // 検査が、import を外して読むための橋
