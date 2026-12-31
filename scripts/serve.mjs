// 最小の静的ファイルサーバ。配るのは画面と vendor/ だけ（地図のタイルは、画面が地理院から直接取る）。
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, normalize, join } from "node:path";

// 配るのは public/ のみ（本番の設定の assets.directory と揃える）。このファイルは scripts/ に在るので、1 つ上へ辿る。
//   配る先は SERVE_ROOT で差し替えられる。
const ROOT = join(import.meta.dirname, "..", process.env.SERVE_ROOT ?? "public");
const PORT = Number(process.env.PORT ?? 8081);

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".geojson": "application/geo+json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
};

// 本番（public/_headers）と揃える。食い違うと、ローカルと CI でだけ起きる／起きないが生まれる。同じ文字にして、字面で確かめられるようにする。
//   vendor/  … 長く持たせない。版が替わってもファイル名は同じなので、上げても古いものが返り続ける
//   それ以外 … 毎回確認させる（索引と束が食い違うと、古い束を根拠に断定してしまう）
const CACHE_REVALIDATE = "public, max-age=0, must-revalidate";
const CACHE_NONE = "no-cache";

const respond = async (req, res) => {
  // 読めない住所（`/%` や `//`）は、ここで投げる。受けないと、サーバごと落ちる。
  let path;
  try { path = decodeURIComponent(new URL(req.url, "http://x").pathname); }
  catch { res.writeHead(404).end("not found"); return; }
  const rel = normalize(path === "/" ? "/index.html" : path).replace(/^(\.\.[/\\])+/, "");
  // 先頭の `/` を落としたもので判定する。`rel` は `/vendor/…` の形なので、`rel.startsWith("vendor")` は常に false になる。
  const relPath = rel.replace(/^[/\\]+/, "");
  try {
    // Workers Assets は /peel に、同じ名の HTML を返す（既定の html_handling）。
    // ローカルでも同じ挙動にしておかないと、本番だけ動く／壊れるが起きる。
    let target = join(ROOT, rel);
    if (!extname(rel)) {
      try { await readFile(target); }
      catch { target = join(ROOT, rel + ".html"); }
    }
    const body = await readFile(target);
    res.writeHead(200, {
      "content-type": TYPES[extname(rel) || ".html"] ?? "application/octet-stream",
      // MapLibre は 1MB あるのでキャッシュさせる
      "cache-control": relPath.startsWith("vendor/") ? CACHE_REVALIDATE : CACHE_NONE,
    });
    res.end(body);
  } catch {
    // 本番と同じ。ブラウザで開いたときだけ、「見つかりません」の画面を 404 の番号で返す（本番の設定の not_found_handling）
    const screen = req.headers["sec-fetch-mode"] === "navigate" ? await readFile(join(ROOT, "404.html")).catch(() => null) : null;
    if (screen) res.writeHead(404, { "content-type": TYPES[".html"], "cache-control": CACHE_NONE }).end(screen);
    else res.writeHead(404).end("not found");
  }
};

// この PC からだけ開ける。相手を書かずに listen すると、同じネットワークの機械からも開ける。
//   localhost は IPv4（127.0.0.1）にも IPv6（::1）にも引かれるので、両方で待つ。
const listenOn = (host) => new Promise((done, fail) => {
  createServer(respond).once("error", fail).listen(PORT, host, done);
});
await listenOn("127.0.0.1");
await listenOn("::1").catch((e) => {
  // IPv6 が無い機械では、IPv4 だけで配る。ほか（ポートが取られている など）は、これまでどおり落とす。
  if (!["EADDRNOTAVAIL", "EAFNOSUPPORT"].includes(e.code)) throw e;
});
console.log(`serving ${ROOT} on http://localhost:${PORT}`);
