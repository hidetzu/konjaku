// くわしく画面の「近く」に並べる碑と、動かない地図に付ける印。いちばん近い碑が入らなければ、地図を出さないこと。
import { test } from "node:test";
import assert from "node:assert/strict";
import { arrangeNearby } from "../../../public/application/nearby/arrange-nearby.js";
import { createNearbyItem } from "../../../public/domain/nearby/nearby.js";
import { fitPlaces } from "../../../public/map/map-range.js";

const HERE = { lon: 139.7967, lat: 35.6553 }, north = (meters) => ({ lon: HERE.lon, lat: HERE.lat + meters / 111320 });
const monumentAt = (id, meters) => createNearbyItem("monument", { id, point: north(meters) }, HERE);
const borderAt = (distance) => ({ point: north(distance), displacement: { distance, direction: "N" }, to: { key: "terrace" } });
const near = monumentAt("近い碑", 100), middle = monumentAt("中の碑", 500), far = monumentAt("遠い碑", 900);
// 引かなければ 300m、1 段引けば 600m までの点が、地図に入る
const arrange = ({ border = null, monuments = [], isSmall = false }) => {
  const asked = [], { map, monuments: listed } = arrangeNearby({ border, monuments, isSmall, fitPoints: (points, stepsBack) => {
    asked.push(stepsBack);
    return { stepsBack, inside: points.flatMap((point, index) => ((point.lat - HERE.lat) * 111320 < 300.5 * (stepsBack + 1) ? [{ index, left: index * 10, top: 50 }] : [])) };
  } });
  return { listed: listed.map(({ id }) => id).join(), marks: map?.marks.map(({ number }) => number ?? "境").join(), stepsBack: map?.fit.stepsBack, asked: asked.join() };
};

test("いちばん近い碑が入る縮尺を選ぶ。1 段引いても入らなければ、境目が入っても、地図は無い。碑は、どれも一覧に並ぶ", () => {
  for (const [given, listed, marks, stepsBack, asked] of [
    [{}, "", undefined, undefined, ""],
    [{ border: borderAt(150) }, "", "境", 0, "0"],
    [{ monuments: [far, near] }, "近い碑,遠い碑", "1", 0, "0"],
    [{ border: borderAt(50), monuments: [near, middle] }, "近い碑,中の碑", "境,1", 0, "0"],
    [{ border: borderAt(150), monuments: [near] }, "近い碑", "1,境", 0, "0"],
    [{ border: borderAt(150), monuments: [far, middle] }, "中の碑,遠い碑", "境,1", 1, "0,1"],
    [{ border: borderAt(150), monuments: [far] }, "遠い碑", undefined, undefined, "0,1"],
  ]) assert.deepEqual(arrange(given), { listed, marks, stepsBack, asked }, JSON.stringify(given));
});

test("小さい地図では、全部が入るまで引く。引ける所まで引いても入らなければ、いちばん近い碑が入る、いちばん細かい縮尺", () => {
  const tooFar = monumentAt("入らない碑", 2000);
  for (const [monuments, marks, stepsBack, asked] of [[[near], "1", 0, "0"], [[near, far], "1,2", 2, "0,1,2"], [[middle, tooFar], "1", 1, "0,1,2,3,4"], [[tooFar], undefined, undefined, "0,1,2,3,4"]])
    assert.deepEqual(arrange({ monuments, isSmall: true }), { listed: monuments.map(({ id }) => id).join(), marks, stepsBack, asked }, marks);
});

test("地図を出さないときは、地図に入るかを聞かず、碑だけを近い順に並べる。渡した並びは変えない", () => {
  const monuments = Object.freeze([far, near]), { map, monuments: listed } = arrangeNearby({ border: borderAt(10), monuments, fitPoints: null });
  assert.deepEqual([map, listed.map(({ id }) => id)], [null, ["近い碑", "遠い碑"]]);
});

test("点の無い碑は、地図に入らない（本物の、地図に入れる計算を通す）", () => {
  const unplaced = { kind: "monument", id: "点が無い", displacement: { distance: 50, direction: null }, subject: {} };
  const { map, monuments } = arrangeNearby({ border: borderAt(100), monuments: [unplaced], fitPoints: (points) => fitPlaces(HERE, points, { zoom: 16, width: 480, height: 360, margin: 24 }) });
  assert.deepEqual([map, monuments.length], [null, 1]);
});
