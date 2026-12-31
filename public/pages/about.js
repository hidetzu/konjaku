// このサイトについて ── 開いたことだけを数える。
//   ⚠ ここが外からの入口（AppVillage / tsukutta.app が登録しているのはこの画面）。
//   ⚠ 字も動きも持たない。数えるだけ。
import * as KonjakuTelemetry from "../source/measure/measure-send.js";

KonjakuTelemetry.track("page_load", { page: "about" });
