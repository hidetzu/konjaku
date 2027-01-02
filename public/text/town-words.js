// くわしく画面の、街の立体に添える字。最初の 1 文、注、出典。
//
// 環境: ブラウザと Node。import で読む

import { toErrorText, toMissingText } from "./error-text.js";
import { formatMessage } from "./format-message.js";
import { tileCredit } from "./map-credit.js";
import { ERROR_CODE } from "../domain/error-code.js";

const textOf = (key) => formatMessage({ key }, "ja");

/** 見せている所に水面が在るときだけ、水面と言う。 @param {import("../application/town/read-town-scene.js").TownScene} scene */
const toTownHeading = ({ meiji }) => ({ key: meiji.maps.length ? "town.headingWater" : "town.heading" });

/** @param {import("../application/town/read-town-scene.js").TownScene} scene @returns {string[]} */
const toTownNotes = ({ state, hasGap, meiji }) => {
  const partial = (source) => toErrorText(ERROR_CODE.badResponse, source, { isPartial: true }).text;
  return [
    state === "partial" && partial("town"),
    hasGap && textOf("town.gap"),
    meiji.state === "partial" ? partial("landCover") : meiji.state !== "ok" && toMissingText(meiji.state, "landCover"),
    meiji.maps.length ? textOf("town.note") : textOf("town.noteBuildings"),
  ].filter(Boolean);
};

/** 出典。加工して作ったことと、資料の頁への道が、利用の条件。 @returns {{ text: string, href?: string }[]} */
const toTownCredit = ({ sources, meiji }) => {
  const between = (parts) => parts.flatMap((part, i) => (i ? [{ text: "、" }, part] : [part]));
  const providers = [...new Set(sources.map(({ provider }) => provider))];
  return [
    { text: "出典: " },
    ...between(providers.map((provider) => sources.filter((source) => source.provider === provider))).flatMap((group) => (group.text ? [group] : [...between(group.map(({ name, pageUrl }) => ({ text: name, href: pageUrl }))), { text: `（${group[0].provider}）` }])),
    { text: "、" }, { text: meiji.maps.length ? "明治期の低湿地、最適化ベクトルタイル" : "最適化ベクトルタイル", href: tileCredit.href },
    { text: "（国土地理院）を加工して作成" },
  ];
};

export { toTownHeading, toTownNotes, toTownCredit };
