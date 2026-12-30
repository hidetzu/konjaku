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
// 日本時間の今日から、月の数だけ前の、同じ日。
//   その月に同じ日が無ければ、月の終わりの日にする（3 月 31 日の 13 か月前は、前の年の 2 月 28 日か 29 日）。
//   次の月へ送ると境が後ろへずれ、記録を早く消してしまう（使うのは events.js の deleteOldEvents）。
export const monthsBefore = (months, now = Date.now()) => {
  const [year, month, day] = 日付(now).split("-").map(Number);
  const lastDay = new Date(Date.UTC(year, month - months, 0)).getUTCDate();
  return new Date(Date.UTC(year, month - 1 - months, Math.min(day, lastDay))).toISOString().slice(0, 10);
};
// 始めの日も入れて数える。始めが先の日なら 0 以下
export const 何日目 = (始め, now = Date.now()) => (Date.parse(日付(now)) - Date.parse(始め)) / 一日 + 1;
