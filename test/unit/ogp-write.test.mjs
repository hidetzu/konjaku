// 共有の絵を作る道具が、途中で落ちたときに、前の絵と記録を書き替えないか。写しの中で、偽の rsvg-convert を使って流す。
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, copyFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { ROOT } from "../check/lib.mjs";

const WRITTEN = ["assets/ogp/index.svg", "assets/ogp/manifest.json", "public/ogp.png"];

// fake: 偽の rsvg-convert の中身。前の絵と記録は「前」という字にしておく
const generateWith = (t, fake) => {
  const folder = mkdtempSync(join(tmpdir(), "konjaku-ogp-test-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  cpSync(join(ROOT, "assets/ogp"), join(folder, "assets/ogp"), { recursive: true });
  for (const file of ["package.json", "scripts/generate-ogp.mjs", "scripts/site.mjs", "public/text/escape-html.js", "public/index.html"]) {
    mkdirSync(dirname(join(folder, file)), { recursive: true });
    copyFileSync(join(ROOT, file), join(folder, file));
  }
  for (const file of WRITTEN) writeFileSync(join(folder, file), "前");
  mkdirSync(join(folder, "bin"));
  const tool = join(folder, "bin/rsvg-convert");
  writeFileSync(tool, `#!/bin/sh\n${fake}\n`);
  chmodSync(tool, 0o755);
  const run = spawnSync(process.execPath, [join(folder, "scripts/generate-ogp.mjs")],
    { encoding: "utf8", env: { ...process.env, PATH: `${join(folder, "bin")}${delimiter}${process.env.PATH}` } });
  return { status: run.status, stderr: run.stderr, contents: WRITTEN.map((file) => readFileSync(join(folder, file))) };
};

test("絵を作れなかったら、SVG も絵も記録も書き替えない", (t) => {
  const { status, contents } = generateWith(t, "exit 1");
  assert.notEqual(status, 0);
  assert.deepEqual(contents.map(String), ["前", "前", "前"]);
});

test("絵を作れたら、3 つとも書き、最後の確かめまで通る", (t) => {
  const { status, stderr, contents } = generateWith(t, `[ "$1" = --version ] && { echo fake; exit; }\ncp "${join(ROOT, "public/ogp.png")}" "$6"`);
  assert.equal(status, 0, stderr);
  assert.deepEqual(contents[2], readFileSync(join(ROOT, "public/ogp.png")));
  assert.equal(String(contents[0]), readFileSync(join(ROOT, "assets/ogp/index.svg"), "utf8"));
});
