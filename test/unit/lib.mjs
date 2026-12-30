// 計算の部品を、画面なしで読む口。検査が public/ の部品を動かすときは、ここを通す。
//
// public/ のファイルはブラウザの classic script なので、別の器で動かして、globalThis に置いた物を受け取る。
//   器には、渡した物と JavaScript そのものしか無い。DOM や通信に頼っていれば、読み込みか呼び出しで落ちる。
//   document と通信の口だけは、触ると落ちる物を置く。無いままだと、「在れば使う」と書かれたときに気づけない。

import { readFileSync } from "node:fs";
import { createContext, runInContext } from "node:vm";

const FORBIDDEN = ["document", "fetch", "XMLHttpRequest"];
const throwOnUse = (name) => {
  const fail = () => { throw new Error(`計算の部品が ${name} に頼っている`); };
  return new Proxy(function () {}, { get: fail, set: fail, has: fail, apply: fail, construct: fail });
};

// files は 1 つか、読む順の並び。globals は、部品が使ってよい物。
export const loadScript = (files, globals = {}) => {
  const context = createContext({ ...Object.fromEntries(FORBIDDEN.map((name) => [name, throwOnUse(name)])), ...globals });
  context.window = context;
  for (const file of [files].flat())
    runInContext(readFileSync(new URL(`../../public/${file}`, import.meta.url), "utf8"), context, { filename: file });
  return context;
};
