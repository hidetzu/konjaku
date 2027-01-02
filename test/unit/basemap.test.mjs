// 地図の下地に、どの描き方を、どの順で渡すか。描けることは、画面の検査が見る。
import { test } from "node:test";
import assert from "node:assert/strict";
import { createBase, ZOOM } from "../../public/map/basemap.js";

const createSource = () => { const asked = []; return { asked, readTile: () => {}, urlAt: () => "", preload: () => asked.push("先読み") }; };

test("下地を作ると、場所が決まる前に、先読みを 1 回だけ頼む。描き手は、まだ作らない", () => {
  const source = createSource(); let made = 0;
  createBase(source, () => { made++; });
  assert.deepEqual([source.asked, made], [["先読み"], 0]);
});

test("描き手は、自前、画像の順。自前には、下地の読み方と、知らせる口を渡す", () => {
  const source = createSource(), given = [], changed = () => {}, base = createBase(source, (ports) => { given.push(ports); return "自前"; });
  assert.deepEqual([base.zoom, base.painters.length, base.painters[0]({ changed }), given], [ZOOM, 2, "自前", [{ readTile: source.readTile, changed }]]);
});

test("自前の描き方が届いていなければ、描き手は画像だけで、先読みもしない", () => {
  const source = createSource(), base = createBase(source, undefined);
  assert.deepEqual([base.painters.length, source.asked], [1, []]);
});
