// 静的検査 — 画面の字の置き場
//
// 画面に出す字は、字のファイルだけに書く。集め終わったファイルに字を書いたら、ここで落ちる。
//   移し終えたファイルを、下の「集め終わった」に足していく。
//
// 自動で数えないもの: 注釈、正規表現、console に出す字、計測に送る名（起こす の中）、
//   オブジェクトの鍵、=== や includes で比べる相手。
// ほかの字（資料の区分の名、内側の状態の名、投げるエラーの字）は、画面の字と形で見分けられない。
//   だから、ファイルごとに 1 つずつ書いておく。使わなくなった名が残っていても落ちる。

import { ok, bad, head, src, stripJs } from "./lib.mjs";

head("画面の字の置き場");

const 集め終わった = {
  "photo.js": [],
  "ground.js": [],
  "basemap.js": ["読めない"],                         // console へ渡す理由
  "basemap-vector.js": [
    "高速自動車国道等",                                // 資料の道の種類
    "国道の番号", "寺", "神社", "郵便局", "学校",      // 描く物の種類と、記号の絵の名
    "下地を読めない（", "）", "下地のファイルの版が分からない", "地図のファイルが差し替わった",
    "下地のタイルに、知っている層が無い",              // 投げるエラー。行き先は console だけ
  ],
  "places.js": ["市区町村", "区", "駅"],               // 住所の区切り
  "border.js": ["遠い", "見えない", "足元が無い"],     // 境目が出ない理由の名。計測に送る
  "components/near-height/near-height.js": [],
};

const 字か = /[\u3040-\u30ff\u3400-\u9fff\uff01-\uff5e「」、。]/;

// 画面の字かもしれない文字列を、出てきた順に返す
export const 残る字 = (js, name = "") => {
  const 拾った = [], body = stripJs(js, name, (text, begin, 終) => 拾った.push({ text, begin, 終 }));
  // 文字列の中の括弧で、囲みの数え方がずれないように、中身を伏せる
  let 伏せ = body;
  for (const { begin, 終 } of 拾った) 伏せ = 伏せ.slice(0, begin) + "_".repeat(終 - begin) + 伏せ.slice(終);
  const 呼び出し = (i) => {           // いちばん内側で囲んでいる呼び出しの名
    for (let 深 = 0, k = i - 1; k >= 0; k--) {
      if (伏せ[k] === ")") 深++;
      else if (伏せ[k] === "(" && 深-- === 0) return 伏せ.slice(0, k).match(/[\w.$?\u3040-\u9fff]+$/)?.[0] ?? "";
    }
    return "";
  };
  return 拾った.filter(({ text, begin, 終 }) => {
    if (!字か.test(text)) return false;
    const before = 伏せ.slice(0, begin).trimEnd(), after = 伏せ.slice(終).trimStart(), 呼 = 呼び出し(begin);
    const key = /[{,]$/.test(before) && after.startsWith(":");
    const 比べる = /[=!]==?$/.test(before) || /^[=!]==?/.test(after) || /\bcase$/.test(before)
      || (/\.(includes|startsWith|endsWith|indexOf)$/.test(呼) && before.endsWith("("));
    return !(key || 比べる || /^console\./.test(呼) || /(^|\.)track$/.test(呼));
  }).map((x) => x.text);
};

{ // この検査が、字を見つけ、字でないものを見つけないこと
  const failures = [];
  for (const [caseName, js, 望む] of [
    ["字を書く", `el.textContent = "読めません";`, ["読めません"]],
    ["字を分けて書く", "el.title = a ? '近い' : `${n}件` + \"です\";", ["近い", "件", "です"]],
    ["穴の中に書く", "x = `<p>${b ? \"無い\" : `約${c}`}</p>`;", ["無い", "約"]],
    ["鍵の値に書く", `const W = { "鍵": "値の字" };`, ["値の字"]],
    ["console の外の関数へ渡す", `console.warn("記録", 言う("字"));`, ["字"]],
    ["注釈", `// 「読めない」と言う\n/* 字 */ const a = 1; // "字"`, []],
    ["正規表現", `const PREF = /^(東京都|"北海道)/, a = "b";`, []],
    ["計測の名", `KonjakuTelemetry?.track("page_load", { entry: "一覧", border: "遠い" });`, []],
    ["資料の鍵と、比べる相手", `const G = { "区": 0, "市": 1 }; if (a === "寺" || 名.endsWith("市")) b();`, []],
    ["console", `console.warn("下地を（画像の地図へ戻した", e);`, []],
  ]) {
    const actual = 残る字(js);
    if (actual.join("|") !== 望む.join("|")) failures.push(`${caseName}: ${JSON.stringify(actual)}（望むのは ${JSON.stringify(望む)}）`);
  }
  failures.length ? bad(`画面の字を見つける道具が壊れている: ${failures.join(" ／ ")}`)
             : ok("画面の字を見つける道具は、書いた字を見つけ、注釈・正規表現・計測の名・鍵・console では落とさない");
}

{
  const failures = [];
  for (const [f, nameList] of Object.entries(集め終わった)) {
    if (!src[f]) { failures.push(`${f} を読めない（この検査が何も見ていない）`); continue; }
    const actual = 残る字(src[f], f);
    for (const text of actual) if (!nameList.includes(text)) failures.push(`${f} に「${text}」`);
    for (const text of nameList) if (!actual.includes(text)) failures.push(`${f} の「${text}」は、もう無い（この検査の一覧から外す）`);
  }
  failures.length ? bad(`画面の字が、字のファイルの外に在る: ${failures.join("、")}。画面に出すなら words.js などへ、資料の鍵や内側の名なら、この検査の一覧へ`)
             : ok(`集め終わった ${Object.keys(集め終わった).length} 個のファイルに、画面の字は無い`);
}
