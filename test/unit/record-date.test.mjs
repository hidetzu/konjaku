// 記録と資料につける日付。何日前か、始めてから何日目か。答えの日は、暦を見て手で書く。
import { test } from "node:test";
import assert from "node:assert/strict";
import { dateString, dayNumber, daysAgo } from "../../public/domain/record-date.js";

const jst = (text) => Date.parse(`${text}+09:00`);

test("何日前か: 日本時間の日付で数える。朝 9 時より前（UTC では前の日）も、月と年の境も、うるう日も", () => {
  for (const [now, days, expected] of [
    ["2028-06-15T12:00:00", 0, "2028-06-15"], ["2028-06-15T12:00:00", 14, "2028-06-01"],
    ["2028-06-15T00:00:00", 1, "2028-06-14"], ["2028-06-15T08:59:59.999", 1, "2028-06-14"], ["2028-06-14T23:59:59.999", 1, "2028-06-13"],
    ["2028-01-01T00:00:00", 1, "2027-12-31"], ["2028-03-01T12:00:00", 1, "2028-02-29"], ["2027-03-01T12:00:00", 1, "2027-02-28"],
  ]) assert.equal(daysAgo(days, jst(now)), expected, `${now} の ${days} 日前`);
});

test("何日目か: 始めの日が 1 日目。日本時間の 0 時に進み、始めが先の日なら 0 以下", () => {
  for (const [startedAt, now, expected] of [
    ["2028-06-15", "2028-06-15T00:00:00", 1], ["2028-06-15", "2028-06-15T23:59:59.999", 1], ["2028-06-15", "2028-06-16T00:00:00", 2],
    ["2028-06-01", "2028-06-15T08:59:59", 15], ["2028-02-28", "2028-03-01T12:00:00", 3], ["2027-12-31", "2028-01-01T12:00:00", 2],
    ["2028-06-16", "2028-06-15T12:00:00", 0], ["2028-06-17", "2028-06-15T12:00:00", -1],
  ]) assert.equal(dayNumber(startedAt, jst(now)), expected, `${startedAt} から ${now}`);
});

test("時刻を渡さなければ、いまの日付", () => {
  const before = dateString(Date.now()), actual = [daysAgo(0), dayNumber(before)], after = dateString(Date.now());
  assert.ok(before !== after || (actual[0] === before && actual[1] === 1), `${actual} と ${before}`);
});
