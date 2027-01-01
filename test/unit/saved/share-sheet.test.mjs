// 「別の端末に共有」の板。段の移り方、見出しの下で言うこと、合言葉を送るか送らないか。
import assert from "node:assert/strict";
import { test } from "node:test";
import * as sheets from "../../../public/application/saved/share-sheet.js";

const NOW = 1_000_000, BEFORE = "前の中身", CONTENT = "いまの中身", ISSUED = { state: "ok", code: "NEW12345", lifetimeSeconds: 300 };
const issuedWith = (content, deadline = NOW + 60_000) => ({ word: "ABCD1234", deadline, content });
const at = (step, more = {}) => ({ step, note: null, issued: null, ...more });
const press = (sheet, placeCount = 2) => sheets.pressIssue(sheet, { content: CONTENT, now: NOW, placeCount });
const receive = (sheet, result = ISSUED) => sheets.receiveIssued(sheet, result, { content: CONTENT, pressed: NOW });
const check = (sheet) => sheets.checkCode(sheet, { content: CONTENT, now: NOW });

test("はじめは閉じていて、合言葉も断りも無い", () => assert.deepEqual(sheets.createShareSheet(), at("closed")));

test("渡し方の段は、どこから出しても断りが無く、出した合言葉は覚えている。渡す物が無ければ替わらない", () => {
  const issued = issuedWith(CONTENT);
  for (const step of ["closed", "ways", "code"]) {
    const before = at(step, { note: "expired", issued });
    assert.deepEqual(sheets.showWays(before, 1), at("ways", { issued }));
    assert.equal(sheets.showWays(before, 0), before);
  }
});

test("閉じても、出した合言葉は覚えている。もう閉じていれば、同じ物", () => {
  const issued = issuedWith(CONTENT), closed = at("closed", { issued });
  for (const step of ["ways", "code"]) assert.deepEqual(sheets.closeSheet(at(step, { issued })), closed);
  assert.equal(sheets.closeSheet(closed), closed);
});

test("履歴の行き来: 印が在れば出し、無ければ閉じる。もうそのとおりなら替わらない", () => {
  const go = (sheet, hasMark, placeCount = 1) => sheets.followHistory(sheet, { hasMark, placeCount }), closed = at("closed");
  assert.deepEqual(go(closed, true), at("ways"));
  assert.equal(go(closed, true, 0), closed);
  assert.equal(go(closed, false), closed);
  for (const step of ["ways", "code"]) {
    const open = at(step);
    assert.equal(go(open, true), open);
    assert.deepEqual(go(open, false), closed);
  }
});

test("合言葉を押す: 送るのは、使える合言葉が無いときだけ。前の断りは消える", () => {
  const usable = issuedWith(CONTENT);
  assert.deepEqual(press(at("ways", { note: "cannotIssue", issued: usable })), { sheet: at("code", { issued: usable }), shouldIssue: false });
  for (const issued of [null, issuedWith(BEFORE), issuedWith(CONTENT, NOW)])
    assert.deepEqual(press(at("ways", { note: "cannotIssue", issued })), { sheet: at("ways", { issued }), shouldIssue: true });
  const closed = at("closed", { issued: usable }), nothing = press(closed, 0);
  assert.deepEqual([nothing.sheet === closed, nothing.shouldIssue], [true, false]);
});

test("合言葉が出た: 期限は押した時刻から。保存が変わって出し直したときだけ、わけを言う", () => {
  const issued = { word: "NEW12345", deadline: NOW + 300_000, content: CONTENT };
  for (const [before, note] of [[null, null], [issuedWith(CONTENT, NOW), null], [issuedWith(BEFORE), "reissued"]])
    assert.deepEqual(receive(at("ways", { issued: before })), at("code", { note, issued }));
  // 待つあいだに閉じた人には出さず、覚えるだけ
  assert.deepEqual(receive(at("closed")), at("closed", { issued }));
});

test("合言葉を出せなかった: わけを言い、前の合言葉は替えない。閉じていれば、何も替えない", () => {
  const issued = issuedWith(BEFORE), closed = at("closed", { issued });
  for (const state of ["tooManyForBoth", "codeFailedNoLink", "cannotIssue"]) {
    assert.deepEqual(receive(at("ways", { issued }), { state }), at("ways", { note: state, issued }));
    assert.equal(receive(closed, { state }), closed);
  }
});

test("合言葉の段: 使えるあいだは字と残りを出す。使えなくなったら渡し方の段へ戻り、わけを言う", () => {
  const usable = at("code", { note: "reissued", issued: issuedWith(CONTENT) }), shown = check(usable);
  assert.equal(shown.sheet, usable);
  assert.deepEqual(shown.code, { word: "ABCD1234", seconds: 60 });
  for (const [issued, note] of [[issuedWith(CONTENT, NOW), "expired"], [issuedWith(BEFORE), "changed"]])
    assert.deepEqual(check(at("code", { note: "reissued", issued })), { sheet: at("ways", { note, issued }), code: null });
  for (const step of ["closed", "ways"]) {
    const other = at(step, { issued: issuedWith(BEFORE) }), checked = check(other);
    assert.deepEqual([checked.sheet === other, checked.code], [true, null], step);
  }
});

test("リンク: 前に言った「多い」だけを、作り始めに消す。作れなければわけを言い、作れたら何も替えない", () => {
  for (const note of ["tooManyForLink", "tooManyForBoth", "codeFailedNoLink"]) assert.deepEqual(sheets.startLink(at("ways", { note })), at("ways"));
  for (const note of [null, "expired", "changed", "cannotIssue"]) {
    const sheet = at("ways", { note });
    assert.equal(sheets.startLink(sheet), sheet);
    assert.equal(sheets.receiveLink(sheet, { state: "ok", url: "x" }), sheet);
    assert.deepEqual(sheets.receiveLink(sheet, { state: "tooManyForLink" }), at("ways", { note: "tooManyForLink" }));
  }
});
