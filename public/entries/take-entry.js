// 受け取り画面の始まり。部品を作り、画面へ渡して、動かす。1 つでも届かなければ、どれも動かない（HTML に書いた知らせが出る）。
//   書いてよいのは、import・部品を作る行・start を 1 回呼ぶ行・export だけ。infra を読んでよいのも、入口だけ
import * as KonjakuTake from "../pages/take.js";
import * as KonjakuTelemetry from "../infra/measure/measure-send.js";
import * as KonjakuHandoffApi from "../infra/saved/handoff-api.js";
import * as KonjakuPlacesText from "../infra/saved/places-text.js";
import * as KonjakuReceivedMemory from "../infra/saved/received-memory.js";
import * as KonjakuSaved from "../infra/saved/saved-places.js";
import * as KonjakuThemeMemory from "../infra/theme-memory.js";
import * as KonjakuStatic from "../infra/static-json.js";

const saved = KonjakuSaved.openSavedPlaces(() => localStorage), received = KonjakuReceivedMemory.createReceivedMemory(() => sessionStorage);
const { track } = KonjakuTelemetry, { unpackPlaces } = KonjakuPlacesText, { writeTheme } = KonjakuThemeMemory;
const handoff = KonjakuHandoffApi.createHandoffApi({ timeoutMs: KonjakuStatic.HANDOFF_CODE_TIMEOUT_MS });
KonjakuTake.start({ saved, received, handoff, unpackPlaces, track, writeTheme });

document.documentElement.dataset.started = "";   // 最後まで動いた印
