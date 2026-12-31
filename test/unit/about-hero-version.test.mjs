// 紹介画面の版の字と、冒頭の絵を撮った版が合うか（scripts/generate-about-hero.mjs）。撮る所は見ない。
import { test } from "node:test";
import assert from "node:assert/strict";
import { readVersion, rewriteVersion, versionProblem } from "../../scripts/generate-about-hero.mjs";

const page = (version, before = "") => `<main>${before}<p class="about__ver">今昔 ${version}</p></main>`;

test("版の字だけ上げると落ち、絵も同じ版で撮れば通る", () => {
  assert.match(versionProblem(page("v0.4.0"), { version: "v0.3.0" }), /v0\.4\.0 ですが、冒頭の絵は v0\.3\.0 の画面/);
  assert.equal(versionProblem(page("v0.4.0"), { version: "v0.4.0" }), null);
  assert.match(versionProblem(page("v0.4.0"), {}), /冒頭の絵は/, "記録に版が無い");
});

test("決まりの前の版だけは、前の絵のままで通る", () => {
  assert.equal(versionProblem(page("v0.3.0"), { version: "v0.1.0" }), null);
  assert.ok(versionProblem(page("v0.3.1"), { version: "v0.1.0" }));
});

test("試しの版と、版でない字は落ちる", () => {
  for (const version of ["v0.4.0-dev", "v0.4", "0.4.0", "v0.3.0-dev", ""])
    assert.ok(versionProblem(page(version), { version }), version);
  assert.ok(versionProblem("<main></main>", { version: "v0.4.0" }), "版の字が無い");
});

test("印を打つ所が先に読む版と、名乗る版が違えば落ちる", () => {
  assert.match(versionProblem(page("v0.4.0", "<!-- v0.2.0 -->"), { version: "v0.4.0" }), /最初に出てくる版が v0\.2\.0/);
});

test("書き替えるのは、版の字だけ", () => {
  const before = page("v0.3.0", "<p>前の字</p>");
  assert.equal(readVersion(rewriteVersion(before, "v0.4.0")), "v0.4.0");
  assert.equal(rewriteVersion(before, "v0.4.0"), page("v0.4.0", "<p>前の字</p>"));
});
