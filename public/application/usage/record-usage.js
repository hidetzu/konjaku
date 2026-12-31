// 使われ方を 1 件送る。送るたびに、今日の訪問の印を決める。
//
// 環境: ブラウザと Node。import で読む

import { dateString } from "../../domain/record-date.js";
import { toReferrer, findVisit, toUsageBody } from "../../domain/usage/usage-event.js";

/**
 * 画面に 1 つだけ作る。2 つ作ると、印を置けない端末で、別の訪問に数える。
 * arrival は、開いたときの ?from= の字と、来た相手の住所。
 * @param {{ visits: import("../../domain/usage/usage-event.js").VisitStore, usage: import("../../domain/usage/usage-event.js").UsageRepository, arrival: { from: string | null, referrer: string } }} ports
 * @returns {(event: import("../../domain/usage/usage-event.js").UsageEvent, now: number) => void}
 */
const createRecordUsage = ({ visits, usage, arrival }) => {
  const referrer = toReferrer(arrival);
  let visit = null;
  // 何も待たない。待つと、すぐ閉じた人が数から落ちる
  return (event, now) => {
    const day = dateString(now);
    visit = findVisit({ day, stored: visits.read(), previous: visit }) ?? visits.create(day);
    const body = toUsageBody(event, { visitId: visit.id, referrer });
    if (body) usage.send(body);
  };
};

export { createRecordUsage };
