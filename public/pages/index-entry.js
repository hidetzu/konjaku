// index.html の始まり。部品を作り、画面へ渡して、動かす。1 つでも届かなければ、どれも動かない（HTML に書いた知らせが出る）。
//   書いてよいのは、import・部品を作る行・start を 1 回呼ぶ行・export だけ。source を読んでよいのも、入口だけ
import "./saved-count.js";
import * as KonjakuTop from "./top.js";
import "./menu.js";
import * as KonjakuLand from "../source/land.js";
import * as KonjakuTelemetry from "../source/measure/measure-send.js";
import * as KonjakuGsiAddressSearch from "../source/place/gsi-address-search.js";
import * as KonjakuPlaceMemory from "../source/place/place-memory.js";
import * as KonjakuStatic from "../source/static-json.js";
import * as Konjaku from "../source/verify.js";

const { landform, meijiAnswer, photos } = KonjakuLand, { border } = Konjaku, { track } = KonjakuTelemetry;
const { readPlaceMemory, writePlaceMemory } = KonjakuPlaceMemory;
const { searchAddress } = KonjakuGsiAddressSearch.createGsiAddressSearch({ timeoutMs: KonjakuStatic.TIMEOUT_MS });
KonjakuTop.start({ landform, meijiAnswer, photos, border, track, searchAddress, readPlaceMemory, writePlaceMemory });

document.documentElement.dataset.started = "";   // 最後まで動いた印
