// 今昔のサーバの入口。口は 2 つだけで、どちらも静的なファイルに一致しない要求のときだけ動く。
//   /api/events     計測（events.js）
//   /api/handoff*   合言葉で共有（handoff.js）
// ほかに、1 時間ごとの掃除（scheduled）が在る。間隔は wrangler.jsonc の triggers。
//
// 何を記録し、何を記録しないかは events.js が持つ。
//   前の版の計測の表（tick、health）は消していない。書く側が無いだけ。
//
// ここから export default 以外を出さない。字や関数を名前つきで出すと、手元の wrangler dev --local が起動しない。
//   workerd が、名前つきの export も入口として検査するため。deploy --dry-run では気づけないので、検査が見張る。
//
// 手元で本物に近い形で動かす（`/take` と `/take.html` の行き来まで、本番と同じになる。`npm run serve` はならない）:
//   npx wrangler d1 migrations apply konjaku --local
//   npx wrangler dev --local
import { route as handoff, cleanUpExpired } from "./handoff.js";
import { route as events, deleteOldEvents } from "./events.js";

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    // 知らない /api/handoff/… の 404 も、handoff.js が返す
    if (url.pathname === "/api/handoff" || url.pathname.startsWith("/api/handoff/"))
      return handoff(req, env);
    if (url.pathname === "/api/events") return events(req, env);
    return new Response(null, { status: 404 });
  },
  // 期限の切れた共有データと、13 か月より古い計測の記録を消す。何を消すかは `handoff.js` と `events.js` が持つ。
  //   どちらも失敗を中で受け止めるので、片方が落ちても、もう片方は動く
  async scheduled(controller, env) {
    await cleanUpExpired(env);
    await deleteOldEvents(env);
  },
};
