// deep.html の始まり。部品を作り、画面へ渡して、動かす。1 つでも届かなければ、どれも動かない（HTML に書いた知らせが出る）。
//   書いてよいのは、import・部品を作る行・start を 1 回呼ぶ行・export だけ。source を読んでよいのも、入口だけ
import * as KonjakuDeep from "./deep.js";
import "./saved-count.js";
import "./menu.js";
import * as KonjakuLand from "../source/land.js";
import * as KonjakuTelemetry from "../source/measure/measure-send.js";
import * as KonjakuPlaceMemory from "../source/place/place-memory.js";
import * as Konjaku from "../source/verify.js";

const { landform, meijiAnswer } = KonjakuLand, { border } = Konjaku, { track } = KonjakuTelemetry, { readPlaceMemory } = KonjakuPlaceMemory;
const drawDeep = KonjakuDeep.createDeepPage({ landform, meijiAnswer, border, readPlaceMemory });
KonjakuDeep.start({ drawDeep, track });

export { drawDeep };   // 広い幅の保存一覧画面（read-wide.js）が受け取る
document.documentElement.dataset.started = "";   // 最後まで動いた印
