// このサイトについて。開いたことだけを数える。ここが外からの入口（ほかのサイトが登録しているのはこの画面）。
import * as KonjakuTelemetry from "../source/measure/measure-send.js";

KonjakuTelemetry.track("page_load", { page: "about" });
