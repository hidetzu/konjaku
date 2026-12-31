// 計算の部品を、画面なしで読む口。検査が public/ の部品を動かすときは、ここを通す。
//
// public/ のファイルは、import に替えた物と、まだ <script> で読む物が混ざっている。どちらも別の器で動かして、globalThis に置いた物を受け取る。
//   器には、渡した物と JavaScript そのものしか無い。DOM や通信に頼っていれば、読み込みか呼び出しで落ちる。
//   document と通信の口だけは、触ると落ちる物を置く。無いままだと、「在れば使う」と書かれたときに気づけない。

import { readFileSync } from "node:fs";
import { posix } from "node:path";
import { createContext, runInContext } from "node:vm";

const FORBIDDEN = ["document", "fetch", "XMLHttpRequest"];
const throwOnUse = (name) => {
  const fail = () => { throw new Error(`計算の部品が ${name} に頼っている`); };
  return new Proxy(function () {}, { get: fail, set: fail, has: fail, apply: fail, construct: fail });
};

// import に替えたファイルを、<script> と同じに動かせる字にする。外へ出す行を外し、囲いに入れる。橋（globalThis.KonjakuXxx = …）は残る。
//   ほかの部品を import するファイルは、まだ動かせない。黙って空の物を渡さず、落とす。
export const asScript = (code, file) => {
  if (!/^export /m.test(code)) return code;
  if (/^import /m.test(code)) throw new Error(`${file} は、ほかの部品を import している。検査の読み方（test/unit/lib.mjs）を import() に替える`);
  return `(() => { "use strict"; ${code.replace(/^export \{[^}]*\};$/gm, (all) => all.replace(/[^\n]/g, "")).replace(/^export (?=const |function |async |class )/gm, "")}\n})();`;
};

// 画面が読む、自分の JS（public/ からの道筋。走る順）。HTML に書いた物と、そこから import でたどれる物。どちらに書いてあっても同じ並びになる。
//   「./名前.js」だけを拾うと、フォルダの中の部品を見ないまま緑になる。外から来た物（vendor/）は並べない。
export const scriptsOf = (html) => {
  const out = new Set(), visit = (file, path = []) => {
    if (out.has(file) || path.includes(file)) return;
    const code = readFileSync(new URL(`../../public/${file}`, import.meta.url), "utf8");
    for (const [, to] of code.matchAll(/^import\b[^;"']*["'](\.[^"']+)["']/gm)) visit(posix.join(posix.dirname(file), to), [...path, file]);
    out.add(file);
  };
  for (const [, file] of html.replace(/<!--[\s\S]*?-->/g, "").matchAll(/<script\b[^>]*\bsrc="\.?\/([^"?#]+)"/g)) if (!file.startsWith("vendor/")) visit(file);
  return [...out];
};

// files は 1 つか、読む順の並び。globals は、部品が使ってよい物。
export const loadScript = (files, globals = {}) => {
  const context = createContext({ ...Object.fromEntries(FORBIDDEN.map((name) => [name, throwOnUse(name)])), ...globals });
  context.window = context;
  for (const file of [files].flat())
    runInContext(asScript(readFileSync(new URL(`../../public/${file}`, import.meta.url), "utf8"), file), context, { filename: file });
  return context;
};
