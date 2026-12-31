// 画面を撮る道具が、頼んだ作業場所の画面を配るか。小さなページを置いた仮の場所で、本物の配る道具を動かす。
import { test } from "node:test";
import assert from "node:assert/strict";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ROOT } from "../check/lib.mjs";
import { serveSite } from "../../scripts/local-site.mjs";

const createPlace = (t, words) => {
  const folder = mkdtempSync(join(tmpdir(), "konjaku-site-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  for (const name of ["scripts", "public"]) mkdirSync(join(folder, name));
  copyFileSync(join(ROOT, "scripts/serve.mjs"), join(folder, "scripts/serve.mjs"));
  writeFileSync(join(folder, "public/index.html"), words);
  return folder;
};

test("2 つの作業場所を同時に配っても、それぞれの画面が返る", async (t) => {
  const sites = [];
  for (const words of ["前の画面", "後の画面"]) {
    const site = await serveSite(createPlace(t, words));
    t.after(site.stop);
    sites.push({ words, origin: site.origin });
  }
  for (const { words, origin } of sites) assert.equal(await (await fetch(origin)).text(), words);
});

test("配る道具が起きなければ、投げる", async (t) => {
  const folder = createPlace(t, "画面");
  writeFileSync(join(folder, "scripts/serve.mjs"), "process.exit(3);");
  await assert.rejects(serveSite(folder), /手元の画面を配れない（3）/);
});

test("止めたら、もう返らない", async (t) => {
  const site = await serveSite(createPlace(t, "画面"));
  site.stop();
  for (let i = 0; i < 100 && await fetch(site.origin).then(() => true, () => false); i++) await new Promise((ok) => { setTimeout(ok, 20); });
  await assert.rejects(fetch(site.origin));
});
