// saved.html の始まり。部品を作り、画面へ渡して、動かす。1 つでも届かなければ、どれも動かない（HTML に書いた知らせが出る）。
//   書いてよいのは、import・部品を作る行・start を 1 回呼ぶ行・export だけ。infra を読んでよいのも、入口だけ
import * as KonjakuSharePlaces from "../application/saved/share-places.js";
import * as KonjakuSavedPage from "../pages/saved-page.js";
import * as KonjakuReadWide from "../pages/read-wide.js";
import * as KonjakuTelemetry from "../infra/measure/measure-send.js";
import * as KonjakuHandoffApi from "../infra/saved/handoff-api.js";
import * as KonjakuPlacesText from "../infra/saved/places-text.js";
import * as KonjakuReceivedMemory from "../infra/saved/received-memory.js";
import * as KonjakuSaved from "../infra/saved/saved-places.js";
import * as KonjakuThemeMemory from "../infra/theme-memory.js";
import * as KonjakuStatic from "../infra/static-json.js";

const saved = KonjakuSaved.openSavedPlaces(() => localStorage), received = KonjakuReceivedMemory.createReceivedMemory(() => sessionStorage);
const { track } = KonjakuTelemetry, readWide = KonjakuReadWide, { writeTheme } = KonjakuThemeMemory;
const handoff = KonjakuHandoffApi.createHandoffApi({ timeoutMs: KonjakuStatic.HANDOFF_CODE_TIMEOUT_MS });
const sharePlaces = KonjakuSharePlaces.createSharePlaces({ pack: KonjakuPlacesText.packPlaces, deposit: handoff.deposit, origin: location.origin, onIssueError: (error) => console.warn("合言葉を出せない:", error) });
KonjakuSavedPage.start({ saved, received, sharePlaces, track, readWide, writeTheme });

document.documentElement.dataset.started = "";   // 最後まで動いた印
