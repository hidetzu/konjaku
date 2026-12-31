// /about の冒頭に置く 2 枚を、手元の画面から作る。今昔の実画面を撮ったもので、描いた絵ではない。
//   同じ地点・同じ倍率で、1936–42 の空中写真と、いまの画面を 1 枚ずつ。
//   作り置きなのは、読み物の /about から、読む人の接続元を配信元へ出さないため。
//
//   npm run about-hero -- v0.4.0   2 枚を撮り、about.html の版の字と hero.json を書き替える（Playwright と通信が要る）
//   npm run about-hero -- --check  撮らずに、版・絵・記録が合うかだけ見る（通信もブラウザも要らない）
//
// 版を上げるときは、about.html の字を手で直さず、これを流す。字だけ上げると、検査で落ちる。
// 絵の説明（alt）と出典の字は、直さない。流した終わりに、画面が名乗った資料と並べて出すので、人が読んで直す。
// 版が同じあいだに画面だけ変わったことは、検査では分からない。
import { createHash } from "node:crypto";
import { spawn } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { createServer } from "node:net";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const file = (p) => join(ROOT, p);
const MANIFEST = "assets/about/hero.json", ABOUT = "public/about.html";

// お台場。1936 年も一面が水面なので、写真と答えが食い違わない。
//   豊洲は 1936 年に既に陸（飛行場）で、写真が言っていないことを言ってしまう。
const place = { name: "東京・お台場", ll: "35.6300,139.7750" };

// 切り取る広さ。8:5。正方形にすると、PC で画面を占領する（実測 2026-09-02）。
const W = 800, H = 500, SCALE = 2, OUT_W = 720, QUALITY = 0.76;
// 切り取る真ん中を、2 枚とも、地点からこれだけ西と北へずらす（画面の px）。
//   1936 年の写真は、この地点の南東で終わっていて、真ん中のままだと右下の角に写真の無い所が入る。「ここ」の点は、地点のまま。
const WEST = 40, NORTH = 70;

const SHOTS = [
  { id: "mukashi", era: "ort_riku10", out: "public/about-1936.webp",
    label: "1936–42 の空中写真", note: "一面が水面",
    alt: "1936〜42年の空中写真。お台場のあたりは一面が水面" },
  { id: "ima", era: null, out: "public/about-ima.webp",
    label: "いまの画面", note: "台場の街",
    alt: "いまの今昔の画面。お台場の街と、地形分類の色" },
];

// ---- 版 ----

// 決まりを入れる前の版。このときの絵は v0.1.0 の画面で、撮り直していない。次の版からは、必ず撮り直す。
const VERSION_BEFORE_RULE = "v0.3.0";
const RELEASE = /^v\d+\.\d+\.\d+$/;
const VERSION_LINE = /(<p class="about__ver">今昔 )([^<]*)(<\/p>)/;

export const readVersion = (html) => VERSION_LINE.exec(html)?.[2] ?? null;
export const rewriteVersion = (html, version) => html.replace(VERSION_LINE, (_, before, old, after) => before + version + after);

// 版が合わないわけ。合っていれば null
export function versionProblem(html, manifest) {
  const version = readVersion(html);
  if (!version) return `${ABOUT} に、版の字（.about__ver）がありません`;
  if (!RELEASE.test(version)) return `${ABOUT} の版が「${version}」です。出す版は v1.2.3 の形だけです（試しの字のままだと、出していない版の印が付きます）`;
  // 出したあとに印を打つ所（check.yml）は、ファイルの中で最初に出てくる版を読む
  const tagged = /v[0-9]+\.[0-9]+\.[0-9]+/.exec(html)[0];
  if (tagged !== version) return `${ABOUT} で最初に出てくる版が ${tagged} で、名乗っている ${version} と違います`;
  if (version === VERSION_BEFORE_RULE || version === manifest.version) return null;
  return `${ABOUT} は ${version} ですが、冒頭の絵は ${manifest.version} の画面です。npm run about-hero -- ${version} を実行してください`;
}

// ---- 絵と記録 ----

const sha256 = (b) => createHash("sha256").update(b).digest("hex");

// WebP の大きさは、ヘッダから読む（外の道具に頼らない）。
function webpSize(buf) {
  if (buf.subarray(0, 4).toString("ascii") !== "RIFF"
    || buf.subarray(8, 12).toString("ascii") !== "WEBP")
    throw new Error("WebP ではありません");
  const kind = buf.subarray(12, 16).toString("ascii");
  if (kind === "VP8X")
    return { width: (buf.readUIntLE(24, 3) & 0xffffff) + 1, height: (buf.readUIntLE(27, 3) & 0xffffff) + 1 };
  if (kind === "VP8L") {
    const b = buf.readUInt32LE(21);
    return { width: (b & 0x3fff) + 1, height: ((b >> 14) & 0x3fff) + 1 };
  }
  if (kind === "VP8 ")
    return { width: buf.readUInt16LE(26) & 0x3fff, height: buf.readUInt16LE(28) & 0x3fff };
  throw new Error(`知らない WebP の形: ${kind}`);
}

const metaOf = (s, buf) => ({
  id: s.id, output: s.out, sha256: sha256(buf), bytes: buf.length,
  ...webpSize(buf), label: s.label, note: s.note, alt: s.alt,
  era: s.era ?? "（年代を選んでいない＝いまの画面）",
});

function check() {
  const m = JSON.parse(readFileSync(file(MANIFEST), "utf8"));
  const problem = versionProblem(readFileSync(file(ABOUT), "utf8"), m);
  if (problem) throw new Error(problem);
  if (m.place !== place.name || m.ll !== place.ll)
    throw new Error("manifest の場所が、この台本と違います");
  for (const s of SHOTS) {
    if (!existsSync(file(s.out))) throw new Error(`${s.out} がありません`);
    const buf = readFileSync(file(s.out));
    const actual = metaOf(s, buf);
    const rec = m.shots.find((x) => x.id === s.id);
    if (JSON.stringify(rec) !== JSON.stringify(actual))
      throw new Error(`${s.out} が manifest と違います。npm run about-hero を実行してください`);
    if (actual.width !== OUT_W)
      throw new Error(`${s.out} の幅が ${OUT_W} ではありません（${actual.width}）`);
  }
  console.log(`/about の冒頭 ${SHOTS.length}枚は manifest と一致（${place.name}・${m.version} の画面）`);
}

// ---- 撮る ----

// 空いている口。決め打ちにすると、別の作業場所の画面が動いていたとき、それを撮ってしまう
const freePort = () => new Promise((done, fail) => {
  const s = createServer().once("error", fail);
  s.listen(0, "127.0.0.1", () => { const { port } = s.address(); s.close(() => done(port)); });
});

async function serve() {
  const port = await freePort();
  const child = spawn(process.execPath, [file("scripts/serve.mjs")],
    { env: { ...process.env, PORT: String(port), SERVE_ROOT: "public" }, stdio: ["ignore", "pipe", "inherit"] });
  await new Promise((done, fail) => {
    child.stdout.once("data", done);
    child.once("exit", (code) => fail(new Error(`手元の画面を配れない（${code}）`)));
  });
  return { origin: `http://localhost:${port}`, stop: () => child.kill() };
}

// 配信元の住所から、何の資料かの名だけを取る（…/xyz/<名>/…）
const layerOf = (url) => /\/xyz\/([^/]+)\//.exec(url)?.[1] ?? new URL(url).hostname;

// 地図の箱。地点はいつも箱の真ん中に出るので、ずらす分の 2 倍だけ大きく出して、左上を切り取る
const BOX = { width: W + WEST * 2, height: H + NORTH * 2 };
// はじめの窓。板 400 と上の帯 44 を足した大きさ。合わなければ、下で測って直す
const START = { width: BOX.width + 400, height: BOX.height + 44 };

async function shoot(browser, origin, s) {
  const context = await browser.newContext({ viewport: START, deviceScaleFactor: SCALE, colorScheme: "light" });
  const p = await context.newPage(), asked = {}, unread = [], absent = new Set();
  const isOutside = (url) => /^https?:/.test(url) && !url.startsWith(origin);
  p.on("request", (r) => { if (isOutside(r.url())) asked[layerOf(r.url())] = (asked[layerOf(r.url())] ?? 0) + 1; });
  p.on("requestfailed", (r) => { if (isOutside(r.url())) unread.push(r.url()); });
  // 404 は「そこに資料が無い」という答え。中身を読まれない返事は、あとで失敗としても届くので、分けて覚える
  p.on("response", (r) => {
    if (!isOutside(r.url()) || r.status() < 400) return;
    if (r.status() === 404) absent.add(r.url()); else unread.push(r.url());
  });

  // 広い幅では、答えの板は地図の左に在る。地図の箱が決めた大きさになるように、窓を合わせる
  await p.goto(`${origin}/?ll=${place.ll}`, { waitUntil: "domcontentloaded", timeout: 60000 });
  const mapBox = () => p.locator("#map").boundingBox();
  const first = await mapBox();
  await p.setViewportSize({ width: Math.round(START.width + BOX.width - first.width), height: Math.round(START.height + BOX.height - first.height) });
  const box = await mapBox();
  if (box.width !== BOX.width || box.height !== BOX.height) throw new Error(`地図の箱が ${BOX.width}×${BOX.height} にならない（${box.width}×${box.height}）`);
  const clip = { x: box.x, y: box.y, width: W, height: H };

  const mode = s.era ? "photo" : "land";
  await p.click(`#modes [data-mode="${mode}"]`, { timeout: 60000 });
  if (s.era) await p.click(`.era[data-era="${s.era}"]`, { timeout: 60000 });
  // 秒では待たない。下地と、重ねる物が出そろうまで待つ。読めなかった物が在れば、下で止める
  await p.waitForFunction((era) => {
    const base = [...document.querySelectorAll('[data-layer="base"] [data-tile]')];
    const photos = [...document.querySelectorAll('[data-layer="photo"] img')];
    const isPainted = era
      ? document.querySelector(`.era[data-era="${era}"]`).getAttribute("aria-pressed") === "true" && photos.length > 0 && photos.every((i) => i.complete)
      : document.querySelectorAll("#legend li").length > 0;
    return isPainted && (document.querySelector('[data-layer="pale"]') || base.length > 0 && base.every((t) => t.dataset.state !== "pending"));
  }, s.era, { timeout: 60000 });

  // 絵に出る資料が 1 枚でも読めていなければ、欠けた絵を残さない
  const shown = s.era ? [s.era, "optimal_bvmap-v1"] : ["experimental_landformclassification1", "optimal_bvmap-v1"];
  const lost = unread.filter((url) => !absent.has(url) && shown.includes(layerOf(url)));
  if (lost.length) throw new Error(`${s.label}: 絵に出る資料を ${lost.length} 枚読めなかったので、書き替えない\n  ${lost.join("\n  ")}`);
  if (await p.locator('[data-layer="pale"]').count()) throw new Error(`${s.label}: 下地が、画像の地図に替わっている`);

  const uncovered = s.era ? await uncoveredRatio(p, clip) : 0;
  if (uncovered) throw new Error(`${s.label}: 切り取る中の ${(uncovered * 100).toFixed(2)}% に写真が無い（資料がそこで終わっている）ので、書き替えない。切り取る所（WEST・NORTH）を替えてください`);

  // 地図だけを残す。出典は、/about の添え書きが名乗る。
  //   写真の上には、いまの町や駅の名が重なる。「いまのもの」という断りも消えるので、名ごと消す
  await p.addStyleTag({ content: `#app > :not(#map), .edge-mark, .nearby, .map-hint${s.era ? ', [data-layer="base-text"]' : ""}{visibility:hidden!important}` });
  const credit = await p.locator("#attribWhat").textContent();
  await p.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  const png = await p.screenshot({ clip });
  // 縮めて WebP にするのも、このブラウザでやる（ほかの道具を要らなくする）
  const webp = await p.evaluate(async ([source, width, quality]) => {
    const image = await createImageBitmap(await (await fetch(source)).blob());
    const canvas = document.createElement("canvas");
    canvas.width = width; canvas.height = Math.round(image.height * width / image.width);
    const pen = canvas.getContext("2d");
    pen.imageSmoothingQuality = "high";
    pen.drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/webp", quality).split(",")[1];
  }, [`data:image/png;base64,${png.toString("base64")}`, OUT_W, QUALITY]);
  await context.close();
  return { shot: s, buf: Buffer.from(webp, "base64"), asked,
    materials: `${credit}${s.era ? "" : "。地形分類の色"}` };
}

// 切り取る中で、写真が覆っていない広さの割合。写真の下を、写真に無い色だけにして数える。
//   写真の無いタイル（404）も、1 枚の途中で写真が終わっている所も、同じに見つかる
async function uncoveredRatio(p, clip) {
  const style = await p.addStyleTag({ content: `#app > :not(#map), #map > :not([data-layer="photo"]){visibility:hidden!important}
    #map{background:#f0f!important}` });
  const png = await p.screenshot({ clip });
  await style.evaluate((el) => el.remove());
  return p.evaluate(async (source) => {
    const image = await createImageBitmap(await (await fetch(source)).blob());
    const pen = Object.assign(document.createElement("canvas"), { width: image.width, height: image.height }).getContext("2d");
    pen.drawImage(image, 0, 0);
    const { data } = pen.getImageData(0, 0, image.width, image.height);
    let count = 0;
    for (let i = 0; i < data.length; i += 4) if (data[i] === 255 && data[i + 1] === 0 && data[i + 2] === 255) count++;
    return count / (data.length / 4);
  }, `data:image/png;base64,${png.toString("base64")}`);
}

// 撮れた物を、まとめて書く。途中で落ちたら、1 つも書き替えない
function record(version, taken, browser) {
  mkdirSync(file("assets/about"), { recursive: true });
  for (const { shot, buf } of taken) writeFileSync(file(shot.out), buf);
  writeFileSync(file(ABOUT), rewriteVersion(readFileSync(file(ABOUT), "utf8"), version));
  writeFileSync(file(MANIFEST), JSON.stringify({
    generatedBy: "npm run about-hero",
    // どの版の画面を撮ったか（いつ撮ったかは、このファイルの commit の日）。検査は、この版と about.html の版を突き合わせる
    version,
    source: `手元の public/（/?ll=${place.ll}）`,
    place: place.name, ll: place.ll,
    viewport: `${W}x${H}@${SCALE}x（地点から西へ ${WEST}・北へ ${NORTH} ずらす）`, outputWidth: OUT_W,
    browser, encoder: `ブラウザの WebP（質 ${QUALITY}）`,
    materials: taken.map((t) => `${t.shot.label}: ${t.materials}`),
    shots: taken.map((t) => metaOf(t.shot, t.buf)),
  }, null, 2) + "\n");
}

async function generate(version) {
  if (!/^v\d+\.\d+\.\d+(-dev)?$/.test(version ?? ""))
    throw new Error("版を渡してください（例: npm run about-hero -- v0.4.0）");
  if (!readVersion(readFileSync(file(ABOUT), "utf8"))) throw new Error(`${ABOUT} に、版の字（.about__ver）がありません`);
  const { chromium } = await import("playwright");
  const site = await serve();
  let browser = null;
  const taken = [];
  try {
    browser = await chromium.launch();
    for (const s of SHOTS) taken.push(await shoot(browser, site.origin, s));
    record(version, taken, `chromium ${browser.version()}`);
  } finally { await browser?.close(); site.stop(); }

  const html = readFileSync(file(ABOUT), "utf8");
  for (const { shot, buf, asked } of taken)
    console.log(`${shot.out}  ${buf.length} bytes  外へ ${Object.values(asked).reduce((a, n) => a + n, 0)} 回 ${JSON.stringify(asked)}`);
  console.log(`\n人が読んで合わせる所（${ABOUT}）`);
  for (const { shot, materials } of taken) {
    const alt = html.match(new RegExp(`${shot.out.replace("public/", "")}"[^>]*alt="([^"]*)"`))?.[1];
    console.log(`  ${shot.label}\n    画面の資料: ${materials}\n    絵の説明:   ${alt}`);
  }
  const credit = html.match(/<p class="about__figSrc">([\s\S]*?)<\/p>/)?.[1].replace(/<[^>]+>/g, "").replace(/\s+/g, "");
  console.log(`  出典の字: ${credit}\n`);
  if (RELEASE.test(version)) check();
  else console.log(`${version} は試しの版です。このまま commit すると、検査で落ちます`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    if (process.argv.includes("--check")) check();
    else await generate(process.argv[2]);
  } catch (e) {   // わけの 1 行だけを出す。静的検査が、この行を読んで出す
    console.error(`Error: ${e.message}`);
    process.exitCode = 1;
  }
}
