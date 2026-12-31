// 整理の前と後で、画面に出た字が同じかを比べる。
//
//   node scripts/compare-screens.mjs <前の作業場所> <後の作業場所> [--only=字] [--pictures] [--lanes=6] [--out=置き場所]
//
// コードの名前（id、class、関数、ファイル）には頼らない。使うのは、URL、画面に見えている字、押せる物の名前だけ。
//   名前やフォルダを変えるだけの PR でも、同じ道具で比べられる。
// 外へは出ない。外の返事は KONJAKU_SHELF の控えから返す（: で区切って何か所でも）。J-SHIS と、保存に付ける町名は、いつも作った返事。年代を替える場面の写真 45 枚は、作り物の絵。
//   控えに無い物が 1 つでも在った場面は、「同じ」と数えず、場面の名と、無かった物を挙げて「比べられない」と言う。前と後で同じように欠けていても同じ。
// 比べる物: 見えている字、読み上げ（役と名前と状態、選んでいる印）、押せない・隠した、知らせの字、題、URL、外へ頼んだ物（住所の集まり）、サーバーへ送った中身（計測、合言葉）、端末に残した物（保存、タブ、履歴）。
//   画面の時計は止めておき、頼んだ物も計算も残っていないときだけ、道具が進める。箱が混んでいても、時間切れや待ちの起きる順は変わらない。
//   そのため、起きる順の入れ替わりと、待ち時間だけの変わりは、ここでは見つからない。それは画面の検査が見る。
//   頼んだ回数は、合否に入れず、数だけを出す。同じ版どうしでも、返事の届く順で、もう 1 度頼むかが変わるため。
//   --pictures を付けると、絵を画素でも比べる。合否には入れず、違う所の四角だけを出す。
// NaN、日本の外の緯度と経度（順の逆も、ここで分かる）が、前か後に 1 つでも出たら、前と後が同じでも「比べ切れていない」。
// 前と後の両方で空なら、「同じ」ではない。字・読み上げ・頼んだ住所・端末に残した物は、場面の一覧に置いた、画面ごとの線より少なければ「比べ切れていない」。
// 前と後の両方で、場面の思う画面でない物（無い URL の画面、始まらない画面）が開いたら、場面の名を挙げて「比べ切れていない」。
// 終わりの番号
//   0  全部の場面を比べて、違いが 0
//   1  違いが在る
//   2  違いは見つからないが、比べられなかった所が在る（控えに無い、開かない、違う画面が開いた、止まらない、押せない、字などが少なすぎる、場面が足りない、--only、書きかけの変更が在る）
// 終わりの 1 行は、PR の本文にそのまま貼る。
import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { gunzipSync } from "node:zlib";
import { chromium } from "playwright";
import { FAILURES, findBlanks, findWrongScreens, kindOf, SCENES, late, made, painted, strange } from "./compare-scenes.mjs";

const flags = Object.fromEntries(process.argv.slice(2).filter((a) => a.startsWith("--")).map((a) => { const [, k, v] = /^--([^=]+)(?:=(.*))?$/.exec(a); return [k, v ?? true]; }));
const dirs = process.argv.slice(2).filter((a) => !a.startsWith("--")).map((d) => resolve(d));
const SHELF = process.env.KONJAKU_SHELF, OUT = resolve(String(flags.out ?? join(tmpdir(), "konjaku-compare")));
if (dirs.length !== 2 || !SHELF) { console.error("使い方: KONJAKU_SHELF=控え node scripts/compare-screens.mjs <前> <後> [--only=字] [--pictures] [--lanes=6] [--out=置き場所]"); process.exit(2); }
mkdirSync(OUT, { recursive: true });

// 比べた版。箱の中に git が無ければ、呼ぶ側が渡す。書きかけの変更が在れば、そう言う
const shas = dirs.map((dir, side) => {
  try {
    const git = (...a) => execFileSync("git", ["-C", dir, ...a], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
    return git("rev-parse", "HEAD") + (git("status", "--porcelain") ? "+書きかけ" : "");
  } catch { return process.env[["BEFORE_SHA", "AFTER_SHA"][side]] || null; }
});

const NOW = new Date("2026-12-31T03:00:00Z");   // 「きょう」などが、流した日で変わらないように
const giveUp = (why) => { console.error(`比べ切れていない: ${why}`); process.exit(2); };
// 空いている口を OS に選ばせる。決まった番号だと、先に居たほかのサーバーを比べて「同じ」と言いうる
const freePort = () => new Promise((ok, ng) => { const s = createServer(); s.once("error", ng); s.listen(0, "127.0.0.1", () => { const { port } = s.address(); s.close(() => ok(port)); }); });
const PORTS = [await freePort(), await freePort()], origin = (side) => `http://127.0.0.1:${PORTS[side]}`;
const servers = dirs.map((dir, side) => spawn(process.execPath, [join(dir, "scripts/serve.mjs")], { env: { ...process.env, PORT: String(PORTS[side]) }, stdio: "ignore" }));
const stop = () => servers.forEach((s) => s.kill());
process.on("exit", stop);
// 配っている中身が、その作業場所の物か。全部の HTML・JS・CSS を、ファイルと 1 字ずつ合わせる
const serving = async (side) => {
  if (servers[side].exitCode !== null) return "サーバーが立っていない";
  const root = join(dirs[side], "public"), files = readdirSync(root, { recursive: true }).filter((f) => /\.(html|js|css)$/.test(f));
  if (!files.length) return "public/ に何も無い";
  for (const f of files) {
    const body = await fetch(`${origin(side)}/${f}`).then(async (r) => (r.ok ? Buffer.from(await r.arrayBuffer()) : null), () => null);
    if (!body?.equals(readFileSync(join(root, f)))) return `配っている物が違う: ${f}`;
  }
  return null;
};
for (const side of [0, 1]) {
  for (let i = 0; i < 50 && !await fetch(origin(side)).then((r) => r.ok, () => false); i++) await new Promise((ok) => setTimeout(ok, 100));
  const wrong = await serving(side);
  if (wrong) giveUp(`${["前", "後"][side]}の ${wrong}`);
}

// 届かなくする部品の置き場。ファイルの名と置き場は版で変わるので、その部品が出す口の名で、版ごとに探す。ちょうど 1 つでなければ、比べない
// 口の無い部品（画面そのもの）は、ファイルの名で探す
const partPath = (side, part) => {
  const root = join(dirs[side], "public"), found = readdirSync(root, { recursive: true }).filter((f) => f.endsWith(".js") && (part.endsWith(".js") ? basename(f) === part : new RegExp(`\\b(g|globalThis|window)\\.${part} = `).test(readFileSync(join(root, f), "utf8"))));
  return found.length === 1 ? `/${found[0]}` : null;
};

const fromShelf = (key) => {
  const name = createHash("sha1").update(key.trim()).digest("hex");
  for (const dir of SHELF.split(":")) try {
    const { status, headers } = JSON.parse(readFileSync(join(dir, `${name}.json`), "utf8"));
    return { status, headers, body: readFileSync(join(dir, name)) };
  } catch { /* 次の置き場を見る */ }
  return null;
};

// 作り物の写真。256×256 の灰色 1 色
const PICTURE = await (async () => {
  const { crc32, deflateSync } = await import("node:zlib");
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]), size = Buffer.alloc(4), sum = Buffer.alloc(4);
    size.writeUInt32BE(data.length); sum.writeUInt32BE(crc32(body));
    return Buffer.concat([size, body, sum]);
  };
  const rows = Buffer.alloc(257 * 256, 128);
  for (let y = 0; y < 256; y++) rows[y * 257] = 0;
  return Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), chunk("IHDR", Buffer.from("00000100000001000800000000", "hex")), chunk("IDAT", deflateSync(rows)), chunk("IEND", Buffer.alloc(0))]);
})();

// 画面が出そろうのを、秒でなく、しるしで待つ。
//   残り仕事: 返っていない通信、返りの読み取り、画像を開く、順番待ちの仕事（postTask）、終わる動き（CSS）
//   しるし: 残り仕事が無く、描く番を 2 回と、いちばん低い順の仕事を 1 回まわしても、何も変わらない。それが 2 回続くこと
const watch = () => {
  const work = globalThis.konjakuWork = { open: 0, count: 0, entries: performance.getEntriesByType.bind(performance) };
  const track = (owner, name) => {
    const original = owner?.[name];
    if (!original) return;
    owner[name] = function (...args) {
      const result = original.apply(this, args), end = () => { work.open--; work.count++; };
      if (typeof result?.then === "function") { work.open++; work.count++; result.then(end, end); }
      return result;
    };
  };
  const frame = requestAnimationFrame.bind(globalThis), task = globalThis.scheduler?.postTask?.bind(globalThis.scheduler), later = setTimeout.bind(globalThis);
  for (const [owner, names] of [[globalThis, ["fetch", "createImageBitmap"]], [globalThis.scheduler, ["postTask"]], [globalThis.HTMLImageElement.prototype, ["decode"]], [globalThis.crypto?.subtle, ["digest"]],
    ...[Response, globalThis.Request, Blob].map((x) => [x.prototype, ["arrayBuffer", "blob", "json", "text", "bytes"]])]) for (const name of names) track(owner, name);
  // 毎回変わる印は、前と後で同じ並びにする
  let turn = 0;
  crypto.randomUUID = () => `00000000-0000-4000-8000-${String(++turn).padStart(12, "0")}`;
  Math.random = () => (turn++ * 0.618034) % 1;
  // 時間切れも、止めた時計で数える
  AbortSignal.timeout = (ms) => { const c = new AbortController(); setTimeout(() => c.abort(new globalThis.DOMException("signal timed out", "TimeoutError")), ms); return c.signal; };
  // 同じ字を書き直しただけなら、数えない
  const same = (m) => m.type === "childList" && [m.addedNodes, m.removedNodes].every((x) => [...x].every((n) => n.nodeType === 3)) && [...m.addedNodes].map((n) => n.data).join("") === [...m.removedNodes].map((n) => n.data).join("");
  new MutationObserver((list) => { work.count += list.filter((m) => !same(m)).length; }).observe(document, { subtree: true, childList: true, characterData: true, attributes: true });
  work.round = async () => {
    for (let i = 0; i < 2; i++) await new Promise(frame);
    await new Promise((ok) => (task ? task(ok, { priority: "background" }) : later(ok)));
    const moving = document.getAnimations().filter((x) => x.playState === "running" && Number.isFinite(x.effect?.getComputedTiming().endTime)).length;
    const pictures = [...document.images].filter((x) => x.getAttribute("src") && !x.complete && x.loading !== "lazy").length;
    return { open: work.open + moving + pictures, count: work.count };
  };
};
const LIMIT = 60000;
const quiet = async (page, net, until) => {
  for (let last = null, calm = 0; Date.now() < until;) {
    const { open, count } = await page.evaluate(() => globalThis.konjakuWork.round()).catch(() => ({ open: 1, count: "画面が移るところ" })), mark = `${count} ${net.count}`;
    calm = open === net.held && net.open.size === 0 && mark === last ? calm + 1 : 0;
    last = mark;
    if (calm === 2) return mark;
  }
  return null;
};
// 出そろったら時計を 0.5 秒ずつ進め、3 秒ぶん続けて何も起きなければ、止まったとする。返すのは、そのときのしるし
//   毎秒変わる字が在る所（ticking）は、止まらない。3 秒ぶん進めた所で比べる
const settle = async (page, net, ticking) => {
  const until = Date.now() + LIMIT;
  let last = await quiet(page, net, until);
  for (let still = 0; last && still < 6;) {
    await page.clock.runFor(500);
    const mark = await quiet(page, net, until);
    still = ticking || mark === last ? still + 1 : 0; last = mark;
  }
  return last;
};

// 見えている物だけを写す。CSS が足す字（::before など）も見える
const read = (page) => page.evaluate(() => {
  const added = [], words = (e) => e.textContent.trim().replace(/\s+/g, " ").slice(0, 60);
  // 共有や検索に出る説明
  for (const e of document.querySelectorAll("meta[content]")) { const key = e.getAttribute("name") ?? e.getAttribute("property"); if (key) added.push(`meta ${key}: ${e.content}`); }
  for (const e of document.querySelectorAll("body *")) {
    if (e.hidden) added.push(`hidden: ${words(e)}`);
    if (!e.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
    for (const p of ["::before", "::after"]) {
      const s = getComputedStyle(e, p), t = s.content;
      if (/^"[^"]/.test(t) && s.display !== "none") added.push(t);
    }
    for (const a of ["alt", "title", "placeholder"]) if (e.getAttribute(a)) added.push(`${a}: ${e.getAttribute(a)}`);
    // 読み上げの写しに出ない印（選んでいる行の aria-current など）。id を指す物は、名前を変えるだけで変わるので除く
    for (const { name, value } of e.attributes) if (/^aria-/.test(name) && !/^aria-(controls|labelledby|describedby|details|errormessage|flowto|owns|activedescendant)$/.test(name)) added.push(`${name}=${value}: ${words(e)}`);
    if (e.disabled) added.push(`disabled: ${words(e)}`);
    if (e.tagName === "A") added.push(`link: ${e.textContent.trim()} → ${e.getAttribute("href")}`);
    if (e.tagName === "INPUT") added.push(`value: ${e.value}`);
  }
  // 焦点の在る所。id や class は、名前を変えるだけで替わるので、種類と字で言う
  const at = document.activeElement, focus = !at || at === document.body ? "無い" : `${at.tagName.toLowerCase()}: ${at.getAttribute("aria-label") ?? ((at.getAttribute("aria-labelledby") ?? "").split(" ").map((id) => document.getElementById(id)?.textContent.trim()).filter(Boolean).join(" ") || words(at))}`;
  return { focus, title: document.title, url: location.pathname + location.search, alerts: [...document.querySelectorAll("[role=alert]")].filter((e) => e.checkVisibility()).map((e) => e.innerText.trim()), text: document.body.innerText.split("\n").map((x) => x.trim()).filter(Boolean), added };
});

const browser = await chromium.launch();
const viewer = await browser.newPage();   // 絵を比べるためだけの窓

async function open(scene, side) {
  const context = await browser.newContext({ viewport: scene.size, hasTouch: scene.touch ?? scene.size.width < 700, serviceWorkers: "block", colorScheme: "light", reducedMotion: "reduce", locale: "ja-JP", timezoneId: "Asia/Tokyo" });
  const page = await context.newPage(), net = { open: new Set(), count: 0, held: 0 }, seen = { asked: [], sent: [], missing: new Set(), painted: new Set(), errors: [], lost: 0, pages: 0, holdsPage: false, pressed: [], stirring: [], opened: false, statuses: new Map() };
  await page.addInitScript(watch);   // 時計を止める前に、もとの描く番を取っておく
  await page.clock.install({ time: NOW });
  await page.clock.pauseAt(new Date(NOW.getTime() + 1000));
  // 通信は、道具が返したときでなく、画面が受け取り終えたときに終わりとする
  page.on("request", (x) => { net.open.add(x); net.count++; });
  for (const end of ["requestfinished", "requestfailed"]) page.on(end, (x) => { net.open.delete(x); net.count++; });
  // 次の画面が届いたら、前の画面が頼んだ物の終わりは、もう届かないことがある（離れる直前に送る計測など）。待つ相手から外す。頼んだこと自体は asked と sent に残る
  page.on("response", (x) => { if (x.request().isNavigationRequest()) { seen.statuses.set(new URL(x.url()).pathname, x.status()); for (const old of net.open) if (old !== x.request()) net.open.delete(old); net.count++; } });
  page.on("pageerror", (e) => seen.errors.push(String(e).split("\n")[0].replaceAll(origin(side), "")));
  // 場面が「遅れる」と決めた返事は、合図（step.releases）まで返さない。待っているあいだも、ほかが止まれば「止まった」とする
  let release; const released = new Promise((ok) => { release = ok; });
  const fail = FAILURES[scene.failure ?? "全部読める"], lost = scene.lostPart && partPath(side, scene.lostPart);
  await context.route("**/*", async (route) => {
    const request = route.request(), url = request.url(), own = url.startsWith(origin(side));
    if (!/^https?:/.test(url)) return route.continue();
    try {
      const path = own ? url.slice(origin(side).length) : url;
      if (!own || /^\/(api|data)\//.test(path)) seen.asked.push(`${request.method()} ${path} ${request.headers().range ?? ""}`.trim());
      if (request.method() !== "GET") {
        const body = (request.postData() ?? "");
        seen.sent.push(`${request.method()} ${path} ${body}`);
        // 合言葉。預かった字を、受け取りでそのまま返す
        if (path === "/api/handoff") {
          seen.handed = JSON.parse(body).payload;
          seen.sent.push(`預けた中身: ${(seen.handed[0] === "2" ? gunzipSync(Buffer.from(seen.handed.slice(1), "base64url")) : Buffer.from(seen.handed.slice(1), "base64url")).toString()}`);
          return await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ code: "ABCD2345", ttl_sec: 300 }) });
        }
        return await route.fulfill({ status: 204, body: "" });
      }
      if (!seen.healed && lost === path.split("?")[0]) { seen.lost++; return await route.fulfill({ status: 503, body: "" }); }
      if (!seen.healed && fail(url, scene)) return await route.fulfill({ status: 503, headers: { "access-control-allow-origin": "*" }, body: "" });
      if (path.startsWith("/api/handoff/")) return await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ payload: seen.handed ?? scene.handed }) });
      // 読み直しを、合図（step.releases）まで止めておく。そのあいだ、前の画面が残る
      if (own && request.isNavigationRequest()) {
        seen.pages++;
        if (seen.holdsPage) { net.open.delete(request); net.count++; await released; net.open.add(request); net.count++; }
      }
      if (own) return await route.continue();
      if (late(url)) {
        net.held++; net.open.delete(request); net.count++;
        await released;
        net.held--; net.open.add(request); net.count++;
      }
      const answer = made(url, scene);
      if (answer) return await route.fulfill({ status: answer.status, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify(answer.body) });
      const saved = fromShelf(`${url} ${request.headers().range ?? ""}`);
      if (saved) return await route.fulfill(saved);
      if (painted(url, scene)) { seen.painted.add(url); return await route.fulfill({ status: 200, contentType: "image/png", headers: { "access-control-allow-origin": "*" }, body: PICTURE }); }
      seen.missing.add(`${url} ${request.headers().range ?? ""}`.trim());
      return await route.abort();
    } catch { /* 画面が先へ移ると、返す相手がいない */ }
  });
  await page.addInitScript(([rows, here]) => {
    if (rows) for (const [k, v] of Object.entries(rows)) if (localStorage.getItem(k) === null) localStorage.setItem(k, v);
    // 読み上げの知らせは、すぐ消える物もあるので、出た字を順に関係なく全部ためる。重ねると出る名も、同じようにためる
    globalThis.saidWords = [];
    // 止めた時計は、画面の開き方（戻る・読み直し）も空にする。それだけは、ブラウザの本当の答えを返す
    const none = performance.getEntriesByType.bind(performance);
    performance.getEntriesByType = (type) => (type === "navigation" ? globalThis.konjakuWork.entries(type) : none(type));
    // 現在地は、場面が決めた 1 点
    if (here) navigator.geolocation.getCurrentPosition = (ok) => { globalThis.queueMicrotask(() => ok({ coords: { latitude: here[0], longitude: here[1], accuracy: 10 }, timestamp: Date.now() })); };
    // 共有は、いつも「写す」の道を通し、写した字も知らせと一緒に比べる
    Object.defineProperty(navigator, "share", { value: undefined });
    if (navigator.clipboard) navigator.clipboard.writeText = async (text) => { globalThis.saidWords.push(`写した: ${text}`); };
    // HTML を読んでいる途中は、隠れた知らせの字が途中までしか無い。読み終えた所（画面の部品が動く前）で、まとめて読む
    const said = "[role=status],[role=alert],[aria-live],[role=tooltip]";
    const hear = (e) => {
      const words = e?.textContent.trim(), isHidden = words && !!e.closest("[hidden]"), t = isHidden ? `隠れたまま: ${words}` : words;
      if (t && !(isHidden && document.readyState === "loading") && !globalThis.saidWords.includes(t)) globalThis.saidWords.push(t);
    };
    document.addEventListener("readystatechange", () => { if (document.readyState === "interactive") for (const e of document.querySelectorAll(said)) if (e.closest("[hidden]")) hear(e); });
    new MutationObserver((list) => { for (const m of list) {
      const at = m.target.nodeType === 1 ? m.target : m.target.parentElement;
      // 隠した箱の字は、出た字と分ける。あとから hidden を外して出す字も拾う
      for (const e of [at?.closest?.(said), ...(m.type === "attributes" ? at.querySelectorAll(said) : [])]) hear(e);
    } }).observe(document, { subtree: true, childList: true, characterData: true, attributeFilter: ["hidden"] });
  }, [scene.store ?? null, scene.here ?? null]);
  // 保存とタブの中身が JSON なら、鍵を名の順に並べて写す。鍵の並びは、返事の届いた順で変わるだけで、読む側は名で引く。
  // 配列の並び（保存した順など）は、そのまま比べる
  const sorted = (text) => {
    const order = (x) => (Array.isArray(x) ? x.map(order) : x && typeof x === "object" ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, order(x[k])])) : x);
    try { return JSON.stringify(order(JSON.parse(text))); } catch { return text; }
  };
  // 保存の鍵と中身、タブの覚え、履歴に持たせた物。名前を変えると、前に保存した場所が読めなくなる
  const kept = () => page.evaluate(() => [["保存", localStorage], ["タブ", sessionStorage]].flatMap(([name, box]) => Object.entries(box).map(([k, v]) => [`${name} ${k}`, v, true]))
    .concat([["履歴", JSON.stringify(history.state)]])).then((rows) => rows.map(([name, text, byName]) => `${name} = ${byName ? sorted(text) : text}`.replaceAll(origin(side), "")).sort(), () => ["読めない"]);
  // 読んでいる間に動いたら、読み直す
  const own = (x) => x.replaceAll(origin(side), "").replaceAll(origin(side).slice(7), "（この住所）");
  const look = async (ticking) => {
    for (let again = 0; ; again++) {
      const mark = await settle(page, net, ticking), { title, url, text, added, focus, alerts } = await read(page);
      const spoken = (await page.locator("body").ariaSnapshot());
      if (mark && again < 5 && mark !== await quiet(page, net, Date.now() + LIMIT)) continue;
      if (!mark || again >= 5) seen.stirring.push(`${again} 回読み直した。返っていない物: ${[...net.open].map((x) => `${x.method()} ${x.url().replace(origin(side), "")}`).join("、") || "無い"}。残り仕事: ${JSON.stringify(await page.evaluate(() => globalThis.konjakuWork.round()).catch(() => "読めない"))}`);
      return { "止まったか": [String(!!mark && again < 5)], "開いた画面": [kindOf({ status: seen.statuses.get(url.split("?")[0]), title, alerts })], "題と URL": [title, url], "焦点": [own(focus)], "見える字": text.map(own), "足した字とリンク": added.map(own), "読み上げ": own(spoken).split("\n"), "知らせ": (await page.evaluate(() => [...globalThis.saidWords].sort())).map(own), "端末に残した物": await kept() };
    }
  };
  // 頼んだ物は、終わりに 1 度だけ比べる
  const total = async () => ({ "外へ頼んだ物": [...new Set(seen.asked)].sort(), "送った中身": [...seen.sent].sort(), "エラー": [...seen.errors], ...(scene.steps?.some((x) => x.holdsPage) ? { "画面を頼んだ回数": [String(seen.pages)], "読み直しが届くまでの知らせ": seen.pressed } : {}) });
  const go = () => page.goto(origin(side) + scene.path, { waitUntil: "load", timeout: 45000 }).then(() => { seen.opened = true; });
  return { page, seen, look, total, go, release, close: () => context.close() };
}

async function runBoth(scene, which = [0, 1]) {
  const sides = await Promise.all(which.map((side) => open(scene, side))), states = [{}, {}], shots = [[], []];
  const put = (name, pair) => pair.forEach((x, i) => { states[i][name] = x; });
  const keep = async (name, ticking) => {
    put(name, await Promise.all(sides.map((x) => x.look(ticking))));
    if (flags.pictures) for (const i of [0, 1]) shots[i].push([name, await sides[i].page.screenshot({ animations: "disabled" })]);
  };
  const stuck = [];   // 前と後の両方で押せなかった、決めてない物と、押せないはずなのに押せた物
  let expected = 0;
  try {
    await Promise.all(sides.map((x) => x.go()));
    await keep("開いたとき");
    for (const step of scene.steps ?? []) {
      if (step.holdsPage) for (const x of sides) x.seen.holdsPage = true;
      if (step.releases) for (const x of sides) x.release();
      if (step.heals) for (const x of sides) x.seen.healed = true;   // ここから先は、読めなかった物が届く
      // 片方だけ押せないなら、違い。両方で押せないのは、場面に「押せないはず」と書いてある所だけ許す
      const failed = await Promise.all(sides.map((x) => step.do(x.page, x).then(() => null, (e) => `できない: ${e.message.split("\n")[0].replace(/\d+ms/, "")}`)));
      const cannot = step.cannot?.(scene) ?? false;
      if (failed.every(Boolean)) { if (cannot) expected++; else stuck.push(`${step.name}（押せない）`); } else if (cannot) stuck.push(`${step.name}（押せないはずが、押せた）`);
      if (failed.every(Boolean)) put(step.name, failed.map((x) => ({ "押せたか": [x] })));
      else { await keep(step.name, step.ticking); failed.forEach((x, i) => { if (x) states[i][step.name]["押せたか"] = [x]; }); }
    }
  } catch (e) { for (const x of sides) x.seen.errors.push(`途中で止まった: ${e.message.split("\n")[0].replace(/http:\/\/127\.0\.0\.1:\d+/g, "")}`); stuck.push("途中で止まった"); }
  put("全体", await Promise.all(sides.map((x) => x.total())));
  for (const x of sides) x.release();
  await Promise.all(sides.map((x) => x.close()));
  return sides.map(({ seen }, i) => ({ lost: seen.lost, stirring: seen.stirring, asked: seen.asked, stuck, expected, states: states[i], shots: shots[i], missing: [...seen.missing], painted: [...seen.painted], opened: seen.opened }));
}

// 行ごとの違い（前だけ・後だけ）。同じ行が何度も出るので、数も見る。並びだけの違いも言う
const diff = (a, b) => {
  const count = new Map();
  for (const x of a) count.set(x, (count.get(x) ?? 0) + 1);
  for (const x of b) count.set(x, (count.get(x) ?? 0) - 1);
  const out = [...count].flatMap(([x, n]) => (n > 0 ? [`前だけ: ${x}`] : n < 0 ? [`後だけ: ${x}`] : []));
  return out.length || a.join("\n") === b.join("\n") ? out : ["並びだけが違う"];
};
const pixels = (a, b) => (a.equals(b) ? null : viewer.evaluate(async ([p, q]) => {
  const load = async (s) => { const i = await createImageBitmap(await (await fetch(`data:image/png;base64,${s}`)).blob()), c = new OffscreenCanvas(i.width, i.height).getContext("2d"); c.drawImage(i, 0, 0); return c.getImageData(0, 0, i.width, i.height); };
  const [x, y] = [await load(p), await load(q)];
  if (x.width !== y.width || x.height !== y.height) return "大きさが違う";
  let n = 0, clear = 0, l = Infinity, t = Infinity, r = -1, d = -1;
  for (let i = 0; i < x.data.length; i += 4) {
    const gap = Math.abs(x.data[i] - y.data[i]) + Math.abs(x.data[i + 1] - y.data[i + 1]) + Math.abs(x.data[i + 2] - y.data[i + 2]);
    if (!gap) continue;
    if (gap > 6) clear++;
    const px = (i / 4) % x.width, py = Math.floor(i / 4 / x.width); n++; l = Math.min(l, px); r = Math.max(r, px); t = Math.min(t, py); d = Math.max(d, py);
  }
  return n ? `${n} 画素（色の差が 6 を超える ${clear}）、左 ${l} 上 ${t} 幅 ${r - l + 1} 高さ ${d - t + 1}` : null;
}, [a.toString("base64"), b.toString("base64")]));

// --only は | で区切って何通りでも。終わりに $ を付けると、名がちょうど同じ場面だけ
const scenes = SCENES.filter((s) => !flags.only || String(flags.only).split("|").some((x) => (x.endsWith("$") ? s.name === x.slice(0, -1) : s.name.includes(x))));
if (!scenes.length) { console.error("比べる場面が 1 つも無い"); process.exit(2); }
let shortest = { length: Infinity };
const report = []; const asks = [0, 0], again = [];
let expected = 0, stuck = 0, odd = 0, alike = 0, unsure = 0, changed = 0, differences = 0, lines = 0, pictures = 0; const missing = new Set(), pretend = new Set(), holes = new Map();
const hole = (why, name) => holes.set(why, (holes.get(why) ?? new Set()).add(name));
const queue = [...scenes], started = Date.now();
const compare = async (scene) => {
  const [a, b] = await runBoth(scene), found = [], looks = []; let count = 0;
  for (const state of new Set([...Object.keys(a.states), ...Object.keys(b.states)])) {
    const p = a.states[state] ?? {}, q = b.states[state] ?? {};
    if (p["止まったか"]?.[0] === "false" || q["止まったか"]?.[0] === "false") hole("画面が 60 秒で止まらない", scene.name);
    for (const part of new Set([...Object.keys(p), ...Object.keys(q)])) {
      count += p[part]?.length ?? 0;
      if (part === "止まったか") continue;   // 止まらない画面は、違いではなく「比べ切れていない」。字の違いは、そのまま違いに数える
      for (const d of diff(p[part] ?? [], q[part] ?? [])) found.push(`${state}・${part}: ${d}`);
    }
  }
  for (const [i, [name, png]] of a.shots.entries()) {
    const other = b.shots[i]?.[1], d = other ? await pixels(png, other) : "絵が無い";
    if (!d) continue;
    looks.push(`${name}: ${d}`);
    const base = join(OUT, `${scene.name}-${name}`.replace(/[^\p{L}\p{N}-]/gu, "_"));
    writeFileSync(`${base}-before.png`, png); if (other) writeFileSync(`${base}-after.png`, other);
  }
  for (const m of [...a.missing, ...b.missing]) { missing.add(m); hole("控えに無い物が在る", scene.name); }
  for (const m of [...a.painted, ...b.painted]) pretend.add(m);
  for (const [side, x] of [a, b].entries()) for (const [state, parts] of Object.entries(x.states)) for (const [part, rows] of Object.entries(parts)) for (const row of rows)
    if (part !== "エラー" && strange(row)) { odd++; hole(`場所の値がおかしい（${["前", "後"][side]}）: ${state}・${part}: ${row.slice(0, 160)}`, scene.name); }
  for (const [side, x] of [a, b].entries()) for (const why of x.stirring) console.log(`止まらない: ${scene.name}（${["前", "後"][side]}）: ${why}`);
  if (scene.lostPart && !(a.lost && b.lost)) { hole(`届かないはずの部品が、${a.lost ? "後" : b.lost ? "前" : "両方"}で止まっていない`, scene.name); a.stirring.push("届かないはずの部品が届いた"); }
  if (!a.opened || !b.opened) hole("開かない", scene.name);
  const blanks = [a, b].flatMap((x, side) => findBlanks(scene, x.states).map((why) => `${["前", "後"][side]}: ${why}`));
  for (const why of blanks) { console.log(`少なすぎる: ${scene.name}（${why}）`); hole(why.split(": ")[1], scene.name); }
  const wrong = [a, b].flatMap((x, side) => findWrongScreens(scene, x.states).map((why) => [["前", "後"][side], why]));
  for (const [side, why] of wrong) { console.log(`画面が違う: ${scene.name}（${side}: ${why}）`); hole(why.split(": ")[0], scene.name); }
  for (const x of [a, b]) for (const [state, parts] of Object.entries(x.states)) { const length = parts["見える字"]?.join("").length; if (length < shortest.length) shortest = { length, scene: scene.name, state }; }
  for (const x of a.stuck) hole(x === "途中で止まった" ? x : `押す所が決めと違う: ${x}`, scene.name);
  // 前にも後にも在る住所の、頼んだ回数だけの違い
  const times = diff([...a.asked].sort(), [...b.asked].sort()).filter((x) => { const path = x.replace(/^.だけ: /, ""); return a.asked.includes(path) && b.asked.includes(path); });
  asks[0] += a.asked.length; asks[1] += b.asked.length;
  if (times.length) again.push({ scene: scene.name, times });
  expected += a.expected; stuck += a.stuck.length;
  return { found, looks, count, asked: [a.asked, b.asked], states: a.states, lost: [...new Set([...a.missing, ...b.missing])], broken: blanks.length > 0 || wrong.length > 0 || a.stuck.length > 0 || a.stirring.length > 0 || b.stirring.length > 0 || !a.states["開いたとき"] || !a.opened || !b.opened };
};
const finish = (scene, { found, looks, count, asked, states, lost, broken }) => {
  lines += count; differences += found.length; pictures += looks.length;
  const mark = found.length ? "✗" : lost.length || broken ? "？" : "✓";
  if (found.length) changed++; else if (mark === "？") unsure++; else alike++;
  report.push({ scene: scene.name, found, looks, lost, asked, states });
  console.log(`${mark} ${scene.name}${found.length ? `: 違い ${found.length} 行` : ""}${lost.length ? `: 控えに無い物 ${lost.length}。比べられない` : ""}`);
  for (const x of lost) console.log(`    無い: ${x}`);
  for (const f of found.slice(0, 8)) console.log(`    ${f.slice(0, 260)}`);
  for (const l of looks) console.log(`    絵: ${l}`);
};
await Promise.all(Array.from({ length: Number(flags.lanes ?? 6) }, async () => {
  for (let scene; (scene = queue.shift());) {
    finish(scene, await compare(scene));
  }
}));
// 頼んだ住所の集まりが違った場面は、前どうしをもう 2 回流して、前だけでも出たり出なかったりする住所（揺れ）と、そうでない物に分ける。
//   分けるだけで、どちらも違いに数える
let steady = 0, wobbly = 0;
for (const x of report.filter((r) => r.found.some((f) => f.startsWith("全体・外へ頼んだ物")))) {
  const scene = scenes.find((s) => s.name === x.scene), before = [x.asked[0]];
  for (let i = 0; i < 2; i++) before.push(...(await runBoth(scene, [0, 0])).map((s) => s.asked));
  for (const path of new Set(x.asked.flat())) {
    if (x.asked[0].includes(path) === x.asked[1].includes(path)) continue;
    const times = before.filter((list) => list.includes(path)).length, wobble = times > 0 && times < before.length;
    if (wobble) wobbly++; else steady++;
    console.log(`${wobble ? "揺れ" : "本物"}: ${x.scene}: ${x.asked[1].includes(path) ? "後" : "前"}だけ ${path}（前を ${before.length} 回開いて ${times} 回）`);
  }
}
await browser.close();
writeFileSync(join(OUT, "report.json"), JSON.stringify(report, null, 1));
writeFileSync(join(OUT, "again.json"), JSON.stringify(again, null, 1));
writeFileSync(join(OUT, "missing.txt"), [...missing].sort().join("\n"));
if (report.length < SCENES.length) hole("場面が足りない", `${report.length}/${SCENES.length}`);
shas.forEach((sha, side) => {
  if (!sha) hole("版が分からない", ["前", "後"][side]);
  else if (sha.endsWith("+書きかけ")) hole("書きかけの変更か、追跡していないファイルが在る", ["前", "後"][side]);
});
for (const side of [0, 1]) { const wrong = await serving(side); if (wrong) hole(`終わりに見ると、${wrong}`, ["前", "後"][side]); }
if (!lines) hole("1 行も比べていない", "");
for (const [why, names] of holes) console.log(`比べられない所: ${why}（${names.size} 場面。${[...names].slice(0, 3).join("、")}${names.size > 3 ? " ほか" : ""}）`);
const places = new Set(scenes.map((x) => x.at.join())), short = (x) => x?.replace(/^([0-9a-f]{12})[0-9a-f]*/, "$1") ?? "不明";
const verdict = differences ? "違いあり" : holes.size ? "比べ切れていない" : "同じ";
console.log(`比べた結果: ${verdict} ／ 同じ ${alike} 場面・違い ${changed} 場面（${differences} 行）・比べられない ${unsure} 場面 ／ 開いた場面 ${report.length}/${SCENES.length}・場所 ${places.size}・${lines} 行 ／ 比べられない所 ${holes.size} 種（控えに無い物 ${missing.size}） ／ 作り物で返した写真 ${pretend.size} ／ 押せなかった所 ${stuck + expected}（決めてある ${expected}・決めと違う ${stuck}） ／ おかしな場所の値 ${odd} ／ いちばん短い字 ${shortest.length} 字（${shortest.scene}・${shortest.state}） ／ 頼んだ数 前 ${asks[0]}・後 ${asks[1]}（回数だけの違い ${again.length} 場面。合否に入れない）・住所の違い 本物 ${steady}・揺れ ${wobbly}${flags.pictures ? ` ／ 絵の違い ${pictures}` : ""} ／ 前 ${short(shas[0])} → 後 ${short(shas[1])} ／ ${Math.round((Date.now() - started) / 1000)} 秒`);
process.exit(differences ? 1 : holes.size ? 2 : 0);
