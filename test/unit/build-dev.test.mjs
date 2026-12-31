// 試しの版で配る物の作り方（scripts/build-dev.mjs）。使い捨てのフォルダを枝に見立てる。
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { buildDev, workerFiles } from "../../scripts/build-dev.mjs";

const ROOT = join(import.meta.dirname, "../..");
const SHA = "0123456789abcdef0123456789abcdef01234567";
const base = realpathSync(mkdtempSync(join(tmpdir(), "konjaku-dev-")));
after(() => rmSync(base, { recursive: true, force: true }));

let count = 0;
function branchWith(files = {}) {
  const from = join(base, String(count++));
  const all = {
    "public/_headers": "/*\n  Referrer-Policy: same-origin\n",
    "public/index.html": '<title>今昔</title><a class="brand__name" href="./">今昔</a>',
    "public/data/a.json": "{}",
    "worker.js": 'import { a } from "./server/a.js";\nexport default a;\n',
    "server/a.js": 'export { b as a } from "../public/b.js";\n',
    "public/b.js": "export const b = 1;\n",
    "wrangler.jsonc": '{"name":"konjaku"}', "package.json": '{"scripts":{"build":"false"}}', "scripts/x.mjs": "", ".env": "KEY=1",
    ...files,
  };
  for (const [rel, text] of Object.entries(all)) {
    mkdirSync(dirname(join(from, rel)), { recursive: true });
    writeFileSync(join(from, rel), text);
  }
  return from;
}
const build = (from) => { const out = `${from}-out`; buildDev({ from, sha: SHA, out }); return out; };

test("試しの版: 枝から写すのは、public/ と、worker.js が読む物だけ", () => {
  const out = build(branchWith());
  for (const rel of ["public/index.html", "public/data/a.json", "worker.js", "server/a.js"]) assert.ok(existsSync(join(out, rel)), rel);
  for (const rel of ["wrangler.jsonc", "package.json", "scripts", ".env"]) assert.ok(!existsSync(join(out, rel)), rel);
});

test("試しの版: 検索に載せないヘッダーが付き、もとのヘッダーも残る", () => {
  const headers = readFileSync(join(build(branchWith()), "public/_headers"), "utf8");
  assert.match(headers, /Referrer-Policy: same-origin/);
  assert.match(headers, /^https:\/\/:version\.:subdomain\.workers\.dev\/\*\n {2}X-Robots-Tag: noindex, nofollow$/m);
});

test("試しの版: どの画面にも、印と版が 1 つずつ付く（いまの画面で）", () => {
  const out = join(base, "real");
  const { pages } = buildDev({ from: ROOT, sha: SHA, out });
  assert.ok(pages >= 9);
  for (const page of ["index", "deep", "saved", "take", "about", "404", "place/tokyo-station"]) {
    const html = readFileSync(join(out, "public", `${page}.html`), "utf8");
    assert.equal(html.split("試しの版 0123456</span>").length, 2, page);
    assert.match(html, /<title>【試しの版】/, page);
  }
});

test("試しの版: 印を付けられない画面が在れば、止まる", () => {
  assert.throws(() => build(branchWith({ "public/plain.html": "<title>x</title><p>x</p>" })), /印を付けられない: public\/plain\.html/);
});

test("試しの版: 枝の外を指すリンクは、写さずに止まる", () => {
  const secret = join(base, "secret.txt");
  writeFileSync(secret, "外");
  const inPublic = branchWith();
  symlinkSync(secret, join(inPublic, "public/x.txt"));
  assert.throws(() => build(inPublic), /ふつうのファイルでない: public\/x\.txt/);
  const folder = branchWith({ "worker.js": 'import "./linked/a.js";\n' });
  symlinkSync(join(folder, "server"), join(folder, "linked"));
  assert.throws(() => build(folder), /ふつうのファイルでない: linked\/a\.js/);
});

// リンクを見逃すと、鍵のある箱に在る別のファイルが、だれでも開ける所へ出る
test("試しの版: public/ の中のリンクは、どんな形でも、何かを出す前に止まる", () => {
  const outside = join(base, "outside");
  mkdirSync(outside);
  writeFileSync(join(outside, "_headers"), "/*\n  X: 1\n");
  writeFileSync(join(outside, "b.js"), "export const b = 1;\n");
  const cases = {
    "外のフォルダ": (from) => symlinkSync(outside, join(from, "public/folder")),
    "上へ出る相対の道": (from) => symlinkSync("../.env", join(from, "public/env.txt")),
    "枝の中の別のファイル": (from) => symlinkSync("index.html", join(from, "public/copy.txt")),
    "先の無いリンク": (from) => symlinkSync(join(outside, "none"), join(from, "public/none.txt")),
    "深い所": (from) => symlinkSync(outside, join(from, "public/data/deep")),
    "public/ そのもの": (from) => { rmSync(join(from, "public"), { recursive: true }); symlinkSync(outside, join(from, "public")); },
    "worker.js そのもの": (from) => { rmSync(join(from, "worker.js")); symlinkSync(join(from, "server/a.js"), join(from, "worker.js")); },
  };
  for (const [what, link] of Object.entries(cases)) {
    const from = branchWith();
    link(from);
    assert.throws(() => build(from), what === "先の無いリンク" ? /ENOENT/ : /ふつうのファイルでない/, what);
    assert.ok(!existsSync(`${from}-out`), `${what}: 止まったのに、配る物が残っている`);
  }
});

test("試しの版: worker.js が枝の外や、たどれない物を読んでいたら、止まる", () => {
  for (const code of ['import x from "../../x.js";', 'import x from "/etc/x.js";', 'import x from "left-pad";', 'import x from "./.env";', 'const x = await import("./server/a.js");', 'const x = require("./server/a.js");'])
    assert.throws(() => build(branchWith({ "worker.js": code })), /JS でない物|たどれない/, code);
});

test("試しの版: commit が 40 字の sha でなければ、止まる", () => {
  for (const sha of [undefined, "main", "0123456", `${SHA}"`]) assert.throws(() => buildDev({ from: branchWith(), sha, out: join(base, "no") }), /sha/);
});

test("試しの版: いまの worker.js が読むファイルを、全部たどれる", () => {
  assert.deepEqual(workerFiles(realpathSync(ROOT)), ["events.js", "handoff.js", "record-date.js", "worker.js"]);
});
