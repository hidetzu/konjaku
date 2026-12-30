// 計算の検査の道具。
//
// public/ のファイルはブラウザの classic script なので、別の器で動かして、globalThis に置いた物を受け取る。
//   器には、渡した物と JavaScript そのものしか無い。DOM や通信に頼っていれば、読み込みか呼び出しで落ちる。

import { readFileSync } from "node:fs";
import { createContext, runInContext } from "node:vm";

export const 読み込む = (ファイル, 渡す物 = {}) => {
  const 器 = createContext({ ...渡す物 });
  器.window = 器;
  runInContext(readFileSync(new URL(`../../public/${ファイル}`, import.meta.url), "utf8"), 器, { filename: ファイル });
  return 器;
};
