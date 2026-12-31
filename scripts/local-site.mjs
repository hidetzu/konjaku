// 手元の画面を、空いている口で配る。画面を撮る道具が使う。
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { join } from "node:path";

// 空いている口。決め打ちにすると、別の作業場所の画面が動いていたとき、それを撮ってしまう
const freePort = () => new Promise((done, fail) => {
  const s = createServer().once("error", fail);
  s.listen(0, "127.0.0.1", () => { const { port } = s.address(); s.close(() => done(port)); });
});

/**
 * root の作業場所の public/ を配る。配り始めてから返す。配れなければ投げる。
 * @param {string} root
 */
export async function serveSite(root) {
  const port = await freePort();
  const child = spawn(process.execPath, [join(root, "scripts/serve.mjs")],
    { env: { ...process.env, PORT: String(port), SERVE_ROOT: "public" }, stdio: ["ignore", "pipe", "inherit"] });
  await new Promise((done, fail) => {
    child.stdout.once("data", done);
    child.once("exit", (code) => fail(new Error(`手元の画面を配れない（${code}）`)));
  });
  return { origin: `http://localhost:${port}`, stop: () => child.kill() };
}
