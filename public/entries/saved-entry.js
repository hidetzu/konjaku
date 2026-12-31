// saved.html の始まり。部品を作り、画面へ渡して、動かす。1 つでも届かなければ、どれも動かない（HTML に書いた知らせが出る）。
//   書いてよいのは、import・部品を作る行・start を 1 回呼ぶ行・export だけ。infra を読んでよいのも、入口だけ
import "../pages/saved-count.js";
import * as KonjakuSavedPage from "../pages/saved-page.js";
import * as KonjakuReadWide from "../pages/read-wide.js";
import "../pages/menu.js";
import * as KonjakuTelemetry from "../infra/measure/measure-send.js";
import * as KonjakuHandoffApi from "../infra/saved/handoff-api.js";
import * as KonjakuSaved from "../infra/saved/saved-places.js";
import * as KonjakuStatic from "../infra/static-json.js";

const saved = KonjakuSaved, { track } = KonjakuTelemetry, readWide = KonjakuReadWide;
const handoff = KonjakuHandoffApi.createHandoffApi({ timeoutMs: KonjakuStatic.HANDOFF_CODE_TIMEOUT_MS });
KonjakuSavedPage.start({ saved, handoff, track, readWide });

document.documentElement.dataset.started = "";   // 最後まで動いた印
