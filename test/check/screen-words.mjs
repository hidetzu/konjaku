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

const collectedFiles = {
  "map/photo.js": [],
  "source/land/ground.js": [],
  "map/basemap.js": ["読めない"],                         // console へ渡す理由
  "map/basemap-vector.js": [
    "高速自動車国道等",                                // 資料の道の種類
    "国道の番号", "寺", "神社", "郵便局", "学校",      // 描く物の種類と、記号の絵の名
    "下地を読めない（", "）", "下地のファイルの版が分からない", "地図のファイルが差し替わった",
    "下地のタイルに、知っている層が無い",              // 投げるエラー。行き先は console だけ
  ],
  "domain/nearby/border.js": ["遠い", "見えない", "足元が無い"],     // 境目が出ない理由の名。計測に送る
  "components/near-height/near-height.js": [],
};

const isText = /[\u3040-\u30ff\u3400-\u9fff\uff01-\uff5e「」、。]/;

// 画面の字かもしれない文字列を、出てきた順に返す
export const remainingTexts = (js, name = "") => {
  const picked = [], body = stripJs(js, name, (text, begin, last) => picked.push({ text, begin, last }));
  // 文字列の中の括弧で、囲みの数え方がずれないように、中身を伏せる
  let masked = body;
  for (const { begin, last } of picked) masked = masked.slice(0, begin) + "_".repeat(last - begin) + masked.slice(last);
  const callee = (i) => {           // いちばん内側で囲んでいる呼び出しの名
    for (let depthCount = 0, k = i - 1; k >= 0; k--) {
      if (masked[k] === ")") depthCount++;
      else if (masked[k] === "(" && depthCount-- === 0) return masked.slice(0, k).match(/[\w.$?\u3040-\u9fff]+$/)?.[0] ?? "";
    }
    return "";
  };
  return picked.filter(({ text, begin, last }) => {
    if (!isText.test(text)) return false;
    const before = masked.slice(0, begin).trimEnd(), after = masked.slice(last).trimStart(), calleeName = callee(begin);
    const key = /[{,]$/.test(before) && after.startsWith(":");
    const compare = /[=!]==?$/.test(before) || /^[=!]==?/.test(after) || /\bcase$/.test(before)
      || (/\.(includes|startsWith|endsWith|indexOf)$/.test(calleeName) && before.endsWith("("));
    return !(key || compare || /^console\./.test(calleeName) || /(^|\.)track$/.test(calleeName));
  }).map((x) => x.text);
};

{ // この検査が、字を見つけ、字でないものを見つけないこと
  const failures = [];
  for (const [caseName, js, wanted] of [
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
    const actual = remainingTexts(js);
    if (actual.join("|") !== wanted.join("|")) failures.push(`${caseName}: ${JSON.stringify(actual)}（望むのは ${JSON.stringify(wanted)}）`);
  }
  failures.length ? bad(`画面の字を見つける道具が壊れている: ${failures.join(" ／ ")}`)
             : ok("画面の字を見つける道具は、書いた字を見つけ、注釈・正規表現・計測の名・鍵・console では落とさない");
}

{
  const failures = [];
  for (const [f, nameList] of Object.entries(collectedFiles)) {
    if (!src[f]) { failures.push(`${f} を読めない（この検査が何も見ていない）`); continue; }
    const actual = remainingTexts(src[f], f);
    for (const text of actual) if (!nameList.includes(text)) failures.push(`${f} に「${text}」`);
    for (const text of nameList) if (!actual.includes(text)) failures.push(`${f} の「${text}」は、もう無い（この検査の一覧から外す）`);
  }
  failures.length ? bad(`画面の字が、字のファイルの外に在る: ${failures.join("、")}。画面に出すなら words.js などへ、資料の鍵や内側の名なら、この検査の一覧へ`)
             : ok(`集め終わった ${Object.keys(collectedFiles).length} 個のファイルに、画面の字は無い`);
}

// 「読めない」と「無い」の言い分けは、字のファイルの 1 か所で読めるようにする。ほかのファイルに書くと、片方だけが古くなる。
//   いま在る分は、ファイルごとの数。減らすだけで、増やさない。
//   見えない所: 言い回しの途中で 2 つの文字列に分けた字と、HTML に直に書いた字。
const claims = /読み込めませんでした|ありません/g;
const knownClaims = { "pages/deep.js": 2, "pages/saved-page.js": 1, "source/verify.js": 6 };
const countClaims = (js, name = "") => remainingTexts(js, name).join("\n").match(claims)?.length ?? 0;
{
  const failures = [];
  const sample = countClaims("// ありません\nsay(`<b>${name}</b>を、うまく読み込めませんでした`, a ? \"ありません\" : ''); /* 読み込めませんでした */");
  if (sample !== 2) failures.push(`数え方が違う: ${sample}（2 のはず）`);
  const files = Object.keys(src).filter((f) => f.endsWith(".js") && !/^(text|vendor)\//.test(f));
  if (files.length < 50) failures.push(`${files.length} ファイルしか見ていない（この検査が何も見ていない）`);
  for (const f of new Set([...files, ...Object.keys(knownClaims)])) {
    const now = src[f] ? countClaims(src[f], f) : 0, known = knownClaims[f] ?? 0;
    if (now > known) failures.push(`${f} で ${known} から ${now} に増えた。字のファイルに書いて、そこから借りる`);
    if (now < known) failures.push(`${f} で ${known} から ${now} に減った。この検査の数も減らす`);
  }
  failures.length ? bad(`「読み込めませんでした」「ありません」が、字のファイルの外に在る: ${failures.join("、")}`)
    : ok(`「読み込めませんでした」「ありません」は、字のファイルの外で増えていない（残り ${Object.values(knownClaims).reduce((a, b) => a + b, 0)}、${files.length} ファイルを見た）`);
}
