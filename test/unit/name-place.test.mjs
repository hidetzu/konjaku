// 場所の名を言う手順。この端末に残した名が在れば、外へは聞かない。無いときだけ、1 回聞く。

import { test } from "node:test";
import assert from "node:assert/strict";
import { createNamePlace } from "../../public/application/place/name-place.js";
import { joinPlaceName } from "../../public/text/words.js";

const HERE = { lon: 139.7967, lat: 35.6553 };
const nameHere = (savedName, value) => {
  const asked = [], said = [];
  const namePlace = createNamePlace({ readSavedName: () => savedName, findPlaceName: async (point) => { asked.push(point); return { state: value ? "ok" : "unreachable", value }; }, toName: joinPlaceName });
  return { asked, said, done: namePlace(HERE, (name) => said.push(name)) };
};

test("残した名は、待たずに言い、外へは聞かない", () => {
  const { asked, said } = nameHere("江東区 豊洲三丁目", { municipality: "中央区", town: null });
  assert.deepEqual([said, asked], [["江東区 豊洲三丁目"], []]);
});

test("残した名が無ければ、その場所を 1 回だけ聞く。名が無いか、読めなければ、何も言わない", async () => {
  for (const [value, expected] of [[{ municipality: "江東区", town: "富岡一丁目" }, ["江東区 富岡一丁目"]], [null, []]]) {
    const { asked, said, done } = nameHere(null, value);
    await done;
    assert.deepEqual([said, asked], [expected, [HERE]]);
  }
});
