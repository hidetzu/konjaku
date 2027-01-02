// 場所を探しているときと、見かたが無いときの 1 行の字。字は、ここに手で書いて持つ。
import { test } from "node:test";
import assert from "node:assert/strict";
import { describeFindNote, describeSearch, describeSearchVoice } from "../../../public/text/find-notes.js";

const TEXTS = [
  [null, ""],
  [{ kind: "asking", by: "here" }, "いまいる場所を調べています"],
  [{ kind: "hereUnavailable" }, "この端末では現在地を使えません"],
  [{ kind: "hereFailed" }, "現在地を取得できませんでした。地図から選んだ場所を表示しています"],
  [{ kind: "landUnread" }, "少し待って、もう一度お試しください"],
  [{ kind: "absent", mode: "land" }, "この場所の地形は、まだ分類できていません"],
  [{ kind: "absent", mode: "meiji" }, "このあたりは、明治期の地図の範囲の外です"],
  [{ kind: "absent", mode: "photo" }, "この場所には、昔の空中写真が残っていません"],
  [{ kind: "absent", mode: "near" }, "この近くに、災害の碑も土地の境目もありません"],
  [{ kind: "guiding" }, "地図を動かすと、その場所を調べます"],
];

test("出すと決めた物ごとに、字が決まる", () => {
  for (const [note, text] of TEXTS) assert.equal(describeFindNote(note, "map"), text, JSON.stringify(note));
  for (const [origin, text] of [["default", "東京・豊洲"], ["link", "共有リンクの場所"], ["opened", "リンクで開いた場所"], ["saved", "保存した場所"], ["search", "検索した場所"], ["here", "いまいる場所"], ["hereEarlier", "現在地で選んだ場所"]])
    assert.equal(describeFindNote({ kind: "hereFailed" }, origin), `現在地を取得できませんでした。${text}を表示しています`);
});

const UNREAD = "住所を、うまく読み込めませんでした。時間をおいて、もう一度検索してください";
test("検索は、候補と、読めないわけだけを欄に出す。見つからないことは、読み上げだけ", () => {
  const refused = (answer) => ({ kind: "refused", answer }), unread = (errorCode, status) => refused({ state: "unreachable", errorCode, evidence: { status } });
  for (const [state, shown, voice] of [
    [{ kind: "idle" }, {}, ""], [{ kind: "asking", by: "address" }, {}, ""], [{ kind: "asking", by: "here" }, {}, ""],
    [{ kind: "choosing", items: [{ title: "古町一丁目" }, { title: "古町二丁目" }] }, { candidates: [{ key: "0", label: "古町一丁目" }, { key: "1", label: "古町二丁目" }] }, ""],
    [refused({ state: "empty" }), {}, "その名前では見つかりませんでした"],
    [unread("timeout", null), { message: UNREAD }, ""], [unread("serverError", 503), { message: UNREAD }, ""], [unread("noConnection", null), { message: "通信できません" }, ""],
  ]) assert.deepEqual([describeSearch(state), describeSearchVoice(state)], [shown, voice], JSON.stringify(state));
});
