// 地図画面の検査がよく使う土地。どこも、外から来る番号・色・「無い」だけを書いてある。
import { NEXT_BASE } from "../lib.mjs";
import { LAND_COVER, LANDFORM, createPlace } from "./land.mjs";
import { withFakeLand } from "./open.mjs";

export const PLACES = [
  createPlace("豊洲", "35.6553,139.7967", { landform: LANDFORM.formerWater, artificialLandform: LANDFORM.filledLand, landCover: LAND_COVER.openWater, photos: "ok",
    eastSide: { from: 150, landform: LANDFORM.floodPlain, landCover: LAND_COVER.paddy } }),
  createPlace("金沢", "36.5613,136.6563", { landform: LANDFORM.terrace, artificialLandform: "absent", landCover: LAND_COVER.paddy, photos: { 1936: "absent", rest: "ok" },
    eastSide: { from: 200, landform: LANDFORM.floodPlain } }),
];

/**
 * 上の土地で、検査を 1 件流す形にする。書き方は、ふつうの検査と同じ。
 *   path は、/about を開いて支度をしてから開く。前のページの頼みを、数えてしまわないため。
 */
export const onPlaces = ({ path, check, ...rest }) => withFakeLand({ places: PLACES, townName: "偽物町" }, { ...rest, path: "/about", origin: NEXT_BASE,
  async check(page, requests, replies) {
    if (path !== "/about") await page.goto(NEXT_BASE + path, { waitUntil: "domcontentloaded" });
    return check(page, requests, replies);
  } });
