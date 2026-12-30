// 記録と資料につける日付。決めるのは、ここ 1 か所
//   （計測を書く events.js、読む stats・gate、資料を作る道具と、検索の検査の控えが使う）。
//
// 日本時間の日付。前は UTC で、1 日が日本時間の朝 9 時に始まっていた。
//   表の注記（migrations/0003_events.sql）に UTC と在るのは、前の意味。当てたファイルは書き換えない。
// 画面の側（public/measure.js の印）も、同じ境目で替わる。あちらはモジュールを読めないので式を持つが、
//   ずれたら検査が落とす（test/check/measure.mjs）。
const 一日 = 86400e3;

export const 日付 = (now = Date.now()) => new Date(now + 9 * 3600e3).toISOString().slice(0, 10);   // YYYY-MM-DD
export const 日前 = (日数, now = Date.now()) => 日付(now - 日数 * 一日);
// 始めの日も入れて数える。始めが先の日なら 0 以下
export const 何日目 = (始め, now = Date.now()) => (Date.parse(日付(now)) - Date.parse(始め)) / 一日 + 1;
