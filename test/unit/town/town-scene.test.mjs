// 立体で見せる街の材料と、添える字。読む口は作り物で、外へは出ない。
import { test } from "node:test";
import assert from "node:assert/strict";
import { canReadMore, createReadTownScene } from "../../../public/application/town/read-town-scene.js";
import { createAnswer } from "../../../public/domain/answer.js";
import { createLandCoverMap } from "../../../public/domain/land/land-cover.js";
import { toTownCredit, toTownHeading, toTownNotes } from "../../../public/text/town-words.js";

const HERE = { lon: 139.798, lat: 35.673 }, WATER = [147, 200, 254, 255], PADDY = [251, 247, 176, 255];
const SOURCES = [["区の一", "省"], ["区の二", "省"]].map(([name, provider], i) => ({ name, provider, year: 2025, pageUrl: `https://${i}.example/` }));
// 縮尺 16 の (58217, 25808) と、その右へ right 枚。数は、地図の図法の式から別に出した
const boundsAt = (right) => ({ northWest: { lon: 139.79553222656 + right * 360 / 65536, lat: 35.67514743609 }, southEast: { lon: 139.79553222656 + (right + 1) * 360 / 65536, lat: 35.67068466 } });
const box = [[-1, 1], [1, 1], [1, -1]].map(([x, y]) => ({ lon: HERE.lon + x * .0001, lat: HERE.lat + y * .0001 }));
const town = createAnswer({ value: { bounds: boundsAt(0), buildings: [{ height: 20, rings: [box] }], sources: SOURCES } });
const coverOf = (color) => createAnswer({ value: { bounds: boundsAt(0), map: createLandCoverMap(new Uint8ClampedArray([...color, ...PADDY, ...PADDY, ...PADDY]), 2) } });
const ABSENT = createAnswer({ errorCode: "notFound" }), BROKEN = createAnswer({ errorCode: "timeout" });
// 見せる範囲の外の枚。水面が在っても、絵には出ない
const OUTSIDE = createAnswer({ value: { ...coverOf(WATER).value, bounds: boundsAt(2) } });
const read = async (tiles, covers, state = "ok") => {
  const asked = [], give = (name, answers, result) => async (_bounds, { onMap }) => { asked.push(name); answers.forEach(onMap); return result; };
  const scene = await createReadTownScene({ readTown: give("街", tiles, { state }), readLandCovers: give("明治期", covers, { state: "ok" }) })(HERE);
  return { scene, asked: asked.join() };
};

test("街の材料: 選んだ場所からの m にそろえ、水面の在る枚だけを持つ", async () => {
  const { scene } = await read([town], [coverOf(WATER), coverOf(PADDY), OUTSIDE]);
  assert.deepEqual([scene.state, scene.hasGap, scene.buildings.length, scene.meiji.state, scene.meiji.maps.length, canReadMore(scene)], ["ok", false, 1, "ok", 1, false]);
  const [corner] = scene.buildings[0].rings[0], { left, top, width, height } = scene.area;
  assert.ok(corner.x < -8 && corner.x > -10 && corner.z < -10 && corner.z > -12, JSON.stringify(corner));
  assert.ok(Math.abs(left + 450) < 3 && Math.abs(top + 450) < 3 && Math.abs(width - 900) < 6 && Math.abs(height - 900) < 6, JSON.stringify(scene.area));
});

test("街の材料: 建物を 1 枚も読めなければ、明治期の地図は頼まない", async () => {
  for (const [tiles, state] of [[[BROKEN, ABSENT], "ok"], [[ABSENT], "ok"], [[], "unreachable"]]) assert.deepEqual(await read(tiles, [], state), { scene: { state: "unreachable" }, asked: "街" });
});

test("街の字: 途切れ、一部だけ読めない、明治期が読めない・無いを分け、在ると分かった物だけを言う", async () => {
  const NOTE = "建物は、いまの形です。昔の建物ではありません。", SHIFT = "明治期の水面の位置には、ずれが在ります。";
  for (const [tiles, covers, notes, isMore] of [
    [[town], [coverOf(WATER)], [NOTE + SHIFT], false],
    [[town, ABSENT], [coverOf(PADDY)], ["街が切れている先は、建物のデータがありません。", NOTE], false],
    [[town, BROKEN], [coverOf(WATER), BROKEN], ["街の建物の一部を、うまく読み込めませんでした", "明治期の地図の一部を、うまく読み込めませんでした", NOTE + SHIFT], true],
    [[town], [BROKEN], ["明治期の地図を、うまく読み込めませんでした", NOTE], true],
    [[town], [ABSENT], ["このあたりは、明治期の地図の範囲の外です", NOTE], false],
  ]) { const { scene } = await read(tiles, covers); assert.deepEqual([toTownNotes(scene), canReadMore(scene)], [notes, isMore]); }
});

test("街の字: 見せている所に水面が在るときだけ、水面と言う。出典は、資料ごとに頁へつなぐ", async () => {
  for (const [cover, key] of [[coverOf(WATER), "town.headingWater"], [coverOf(PADDY), "town.heading"], [OUTSIDE, "town.heading"], [BROKEN, "town.heading"]]) assert.equal(toTownHeading((await read([town], [cover])).scene).key, key);
  const credit = async (color) => toTownCredit((await read([town], [coverOf(color)])).scene), textOf = (parts) => parts.map(({ text }) => text).join("");
  assert.equal(textOf(await credit(WATER)), "出典: 区の一、区の二（省）、明治期の低湿地、最適化ベクトルタイル（国土地理院）を加工して作成");
  assert.equal(textOf(await credit(PADDY)), "出典: 区の一、区の二（省）、最適化ベクトルタイル（国土地理院）を加工して作成");
  assert.deepEqual((await credit(WATER)).filter(({ href }) => href).map(({ href }) => href).slice(0, 2), ["https://0.example/", "https://1.example/"]);
});
