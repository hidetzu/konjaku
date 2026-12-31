// 実描画 — 検査が自分で開く画面（別のタブ、別のブラウザ）でも、外から取った返事を使い回し、検査が仕込んだ返事はそれより先に勝つか。
//
// 使い回しは render.mjs が付ける。順が逆になると、読めない・無いを仕込んだ検査が、取ってある本物の返事で緑になる。
// 外の代わりに、ここで立てる小さいサーバを使う（別のポートなので、render.mjs は外として扱う）。本物の外へは出ない。
import { createServer } from "node:http";
import { gzipSync } from "node:zlib";
import { NEXT_BASE, must } from "./lib.mjs";

const own = (r) => r.fulfill({ status: 418, contentType: "text/plain", body: "own" });
// 途中で切れる返事。Content-Length より短いまま閉じる物と、長さを言わずに送る途中で接続が切れる物。圧縮した返事でも同じ
const CUT = { short: (r, body) => { r.writeHead(200, { "content-type": "text/plain", "content-length": body.length * 2 }); r.write(body, () => r.socket.end()); },
  broken: (r, body) => { r.writeHead(200, { "content-type": "text/plain" }); r.write(body, () => r.socket.resetAndDestroy()); },
  "short-gzip": (r, body) => { const packed = gzipSync(body); r.writeHead(200, { "content-type": "text/plain", "content-encoding": "gzip", "content-length": packed.length }); r.write(packed.subarray(0, -4), () => r.socket.end()); } };
const PREPARED = [["返事", own, "418 own"], ["失敗", (r) => r.abort(), null],
  ["遅れ", async (r) => { await new Promise((ok) => { setTimeout(ok, 50); }); await own(r); }, "418 own"]];

export const CASES = [{
  name: "検査が自分で開く画面でも、取った返事を使い回し、仕込んだ返事・失敗・遅れが先に勝つ。500 番台と、途中で切れた返事は使い回さない",
  path: "/about", origin: NEXT_BASE,
  async check(page) {
    // 1 回目は道の名の番号、2 回目からは 200 を返す。中身は、何回目に聞かれたか
    const asked = new Map();
    const server = createServer((q, r) => {
      const n = (asked.get(q.url) ?? 0) + 1, first = Number(/^\/(\d+)$/.exec(q.url)?.[1]);
      asked.set(q.url, n);
      const cut = CUT[q.url.slice(1)];
      if (cut && n === 1) return cut(r, Buffer.from("cut"));
      if (cut) { r.writeHead(200, { "content-type": "text/plain" }); return r.end(`${n}`); }
      r.writeHead(!first ? 204 : n === 1 ? first : 200, { "content-type": "text/plain" }); r.end(first ? `${n}` : "");
    });
    await new Promise((ok) => { server.listen(0, "127.0.0.1", ok); });
    const url = (path) => `http://127.0.0.1:${server.address().port}/${path}`;
    // 器を 1 つ開いて読む。layer に、返事を仕込む先（画面か器）を渡せる
    const read = async (browser, path, layer, answer) => {
      const context = await browser.newContext({ serviceWorkers: "block" });
      try {
        if (layer === "器") await context.route(url("*"), answer);
        const p = await context.newPage();
        if (layer === "画面") await p.route(url("*"), answer);
        const r = await p.goto(url(path)).catch(() => null);
        return r && `${r.status()} ${await r.text()}`;
      } finally { await context.close(); }
    };
    const { chromium } = await import("playwright"), other = await chromium.launch();
    const wrong = [];
    const same = (what, got, want) => { if (got !== want) wrong.push(`${what}: ${got}（${want} のはず）`); };
    try {
      const mine = page.context().browser(), browsers = [["同じブラウザ", mine], ["別のブラウザ", other]];
      for (const [where, browser] of browsers) same(`${where}の使い回し`, await read(browser, "200"), "200 1");
      for (const [where, browser] of browsers) for (const layer of ["画面", "器"]) for (const [what, answer, want] of PREPARED)
        same(`${where}の${layer}に仕込んだ${what}`, await read(browser, "200", layer, answer), want);
      for (const [status, after] of [[404, "404 1"], [403, "403 1"], [429, "429 1"], [500, "200 2"], [503, "200 2"]]) {
        same(`${status} の 1 回目`, await read(mine, status), `${status} 1`);
        same(`${status} のあと`, await read(other, status), after);
      }
      for (const kind of Object.keys(CUT)) {
        same(`途中で切れた返事（${kind}）の 1 回目`, await read(mine, kind), null);
        same(`途中で切れた返事（${kind}）のあと`, await read(other, kind), "200 2");
      }
    } finally { await other.close(); server.closeAllConnections(); server.close(); }
    must(!wrong.length, wrong.join(" ／ "));
    return "使い回し・仕込み・500 番台・途中で切れた返事が、同じブラウザでも別のブラウザでも、決めたとおり";
  },
}];
