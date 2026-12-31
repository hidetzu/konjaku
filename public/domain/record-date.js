// 記録と資料につける日付。決めるのは、ここ 1 か所
//   （計測を書く server/events.js、読む stats・gate、資料を作る道具と、検索の検査の控えが使う）。
//
// 日本時間の日付。前は UTC で、1 日が日本時間の朝 9 時に始まっていた。
//   表の注記（migrations/0003_events.sql）に UTC と在るのは、前の意味。当てたファイルは書き換えない。
// 画面の側（public/source/measure/measure.js の印）も、同じ境目で替わる。あちらはモジュールを読めないので式を持つが、
//   ずれたら検査が落とす（test/check/measure.mjs）。
const ONE_DAY_MS = 86400e3;

export const dateString = (now = Date.now()) => new Date(now + 9 * 3600e3).toISOString().slice(0, 10);   // YYYY-MM-DD
export const daysAgo = (days, now = Date.now()) => dateString(now - days * ONE_DAY_MS);
// 日本時間の今日から、月の数だけ前の、同じ日。
//   その月に同じ日が無ければ、月の終わりの日にする（3 月 31 日の 13 か月前は、前の年の 2 月 28 日か 29 日）。
//   次の月へ送ると境が後ろへずれ、記録を早く消してしまう（使うのは server/events.js の deleteOldEvents）。
export const monthsBefore = (months, now = Date.now()) => {
  const [year, month, day] = dateString(now).split("-").map(Number);
  const lastDay = new Date(Date.UTC(year, month - months, 0)).getUTCDate();
  return new Date(Date.UTC(year, month - 1 - months, Math.min(day, lastDay))).toISOString().slice(0, 10);
};
// 始めの日も入れて数える。始めが先の日なら 0 以下
export const dayNumber = (startedAt, now = Date.now()) => (Date.parse(dateString(now)) - Date.parse(startedAt)) / ONE_DAY_MS + 1;
