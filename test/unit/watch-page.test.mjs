// ページ全体で起きたことが、お知らせの部品へ渡るか。document は作り物。
import { test } from "node:test";
import assert from "node:assert/strict";
import { watchPage } from "../../public/pages/watch-page.js";

test("ページが裏に在るかを、初めに 1 回と、替わるたびに渡す。マウスが入った物も渡す", (t) => {
  for (const isHiddenAtFirst of [false, true]) {
    const listeners = new Map(), page = { hidden: isHiddenAtFirst, addEventListener: (type, run) => listeners.set(type, run) }, told = [];
    const send = (type, given) => listeners.get(type)?.(given);
    globalThis.document = page; t.after(() => { delete globalThis.document; });
    watchPage({ notePointerOver: (target) => told.push(["over", target]), notePageHidden: (isHidden) => told.push(["hidden", isHidden]) });
    assert.deepEqual(told.splice(0), [["hidden", isHiddenAtFirst]], "初めの様子を渡さない");
    page.hidden = !isHiddenAtFirst; send("visibilitychange");
    page.hidden = isHiddenAtFirst; send("visibilitychange");
    assert.deepEqual(told.splice(0), [["hidden", !isHiddenAtFirst], ["hidden", isHiddenAtFirst]], "替わったことを渡さない");
    send("pointerover", { target: "外の物" });
    assert.deepEqual(told, [["over", "外の物"]], "マウスが入った物を渡さない");
  }
});
