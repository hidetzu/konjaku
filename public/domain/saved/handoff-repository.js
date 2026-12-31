// 合言葉で預ける口と、受け取る口の約束。型だけで、画面は読み込まない。
//   サーバーの番号は、ここに出さない。どちらの口も投げない。

/**
 * @typedef {{ state: "issued", code: string, lifetimeSeconds: number }
 *   | { state: "tooLarge" }  荷物が長すぎると断られた
 *   | { state: "failed" }} DepositResult  出せない。返事が来なかったときも
 *
 * @typedef {{ state: "received", payload: string }
 *   | { state: "expired" }  時間切れ
 *   | { state: "unknownCode" }  打ち間違いか、時間切れで消えたあと。どちらかは分からない
 *   | { state: "tooManyAttempts" }  続けて試したので、しばらく受け取れない
 *   | { state: "failed" }  返事は来たが、受け取れない
 *   | { state: "noReply" }} ReceiveResult  返事が来ないか、途中で切れた。合言葉はまだ使える
 *
 * @typedef {object} HandoffRepository
 * @property {(payload: string) => Promise<DepositResult>} deposit  呼んだその場で送る。呼んでよいのは「合言葉で共有」を押したときだけ
 * @property {(code: string) => Promise<ReceiveResult>} receive  1 回が、試した回数に数えられる。自動で頼み直さない
 */
