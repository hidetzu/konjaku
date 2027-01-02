// 計算の部品を、画面なしで読む口。検査が public/ の部品を動かすときは、ここを通す。
//
// public/ のファイルは、import に替えた物と、まだ <script> で読む物が混ざっている。どちらも別の器で動かして、globalThis に置いた物を受け取る。
//   器には、渡した物と JavaScript そのものしか無い。DOM や通信に頼っていれば、読み込みか呼び出しで落ちる。
//   document と通信の口だけは、触ると落ちる物を置く。無いままだと、「在れば使う」と書かれたときに気づけない。

import { readFileSync } from "node:fs";
import { posix } from "node:path";
import { createContext, runInContext } from "node:vm";
import { LEGEND } from "../../public/domain/land/land-cover.js";
import { createOutsideReader } from "../../public/infra/outside-reader.js";

const FORBIDDEN = ["document", "fetch", "XMLHttpRequest"];
const throwOnUse = (name) => {
  const fail = () => { throw new Error(`計算の部品が ${name} に頼っている`); };
  return new Proxy(function () {}, { get: fail, set: fail, has: fail, apply: fail, construct: fail });
};

// import に替えたファイルを、<script> と同じに動かせる字にする。外へ出す行を外し、囲いに入れる。橋（globalThis.KonjakuXxx = …）は残る。
//   import の行も外す。「import * as KonjakuGeo」の名は、橋の名と同じなので、呼んだ時に globalThis から引ける。要る部品は、loadScript が先に読む。
//   橋の無い部品は、名指しで受け取る。動かした時に、外へ出す物を器の importedParts に道筋の名で置き、import した側は、そこから受け取る。
export const asScript = (code, file) => {
  if (!/^(?:export|import) /m.test(code)) return code;
  const bad = code.match(/^import (?!"\.[^"]+";$|(?:\* as (?:Konjaku[\p{L}\p{N}_]*)|\{ \w+(?:, \w+)* \}) from "\.[^"]+";$).*$/mu);
  if (bad) throw new Error(`${file} の、この import は、検査では引けない: ${bad[0]}`);
  const readBridge = (to) => readFileSync(new URL(`../../public/${to}`, import.meta.url), "utf8").match(/^(?:export const \w+ = )?globalThis\.([\p{L}\p{N}_]+) = /mu)?.[1];
  const partOf = (to) => `(globalThis.importedParts ??= {})[${JSON.stringify(to)}]`;
  code = code.replace(/^import (\{ .*? \}) from "(\.[^"]+)";$/gm, (line, names, from) => {
    const to = posix.join(posix.dirname(file), from);
    return readBridge(to) ? line : `const ${names} = ${partOf(to)};`;
  });
  // 名指しで受け取る「import { placeHint }」は、相手の橋（globalThis.KonjakuHint）から同じ名を引く。create… の部品は、その名のまま globalThis に在る
  code = code.replace(/^import (\{ (?!create[A-Z]).*? \}) from "(\.[^"]+)";$/gm, (_, names, from) => {
    const bridge = readBridge(posix.join(posix.dirname(file), from));
    return `const ${names} = globalThis.${bridge};`;
  }).replace(/^import .*$/gm, "").replace(/\bimport\(/g, "importModule(");   // あとから読む口は、検査が渡す importModule を呼ぶ
  const exported = [...code.matchAll(/^export \{([^}]*)\};/gm)].map((m) => m[1].replace(/(\w+) as (\w+)/g, "$2: $1")).join(",");   // import した側と同じ物を、囲いの返りで受け取れるように
  return `${partOf(posix.normalize(file))} = (() => { "use strict"; ${code.replace(/^export \{[^}]*\};/gm, (all) => all.replace(/[^\n]/g, "")).replace(/^export (?=const |function |async |class )/gm, "")}\nreturn {${exported}};\n})();`;
};

const importsOf = (code, file) => [...code.matchAll(/^import\b[^;"']*["'](\.[^"']+)["']/gm)].map((m) => posix.join(posix.dirname(file), m[1]));
// 画面が読む、自分の JS（public/ からの道筋。走る順）。HTML に書いた物と、そこから import でたどれる物。どちらに書いてあっても同じ並びになる。
//   「./名前.js」だけを拾うと、フォルダの中の部品を見ないまま緑になる。外から来た物（vendor/）は並べない。
export const scriptsOf = (html) => {
  const out = new Set(), visit = (file, path = []) => {
    if (out.has(file) || path.includes(file)) return;
    const code = readFileSync(new URL(`../../public/${file}`, import.meta.url), "utf8");
    for (const next of importsOf(code, file)) visit(next, [...path, file]);
    out.add(file);
  };
  for (const [, file] of html.replace(/<!--[\s\S]*?-->/g, "").matchAll(/<script\b[^>]*\bsrc="\.?\/([^"?#]+)"/g)) if (!file.startsWith("vendor/")) visit(file);
  return [...out];
};

// files は 1 つか、読む順の並び。import でたどれる物は、先に読む。globals は、部品が使ってよい物。偽物を渡した名の部品は、たどっても読まない。
export const loadScript = (files, globals = {}) => {
  const context = createContext({ ...Object.fromEntries(FORBIDDEN.map((name) => [name, throwOnUse(name)])), customElements: { get: () => true }, ...globals });   // 要素は、もう登録してある形にする
  context.window = context;
  const loaded = new Set(), load = (file) => {
    if (loaded.has(file)) return;
    loaded.add(file);
    const code = readFileSync(new URL(`../../public/${file}`, import.meta.url), "utf8");
    for (const next of importsOf(code, file)) {
      const [, name] = readFileSync(new URL(`../../public/${next}`, import.meta.url), "utf8").match(/^(?:export const \w+ = )?globalThis\.([\p{L}\p{N}_]+) = /mu) ?? [];
      if (!(name in globals)) load(next);
    }
    runInContext(asScript(code, file), context, { filename: file });
  };
  [files].flat().forEach(load);
  return context;
};

/** 偽の返事 1 つ。中身は json でも blob でも読める。 */
export const createReply = (body, status = 200) => ({ status, ok: status === 200, json: async () => body, blob: async () => body });

/** 読む口の時計。自動でもう一度頼む前に待たず、すぐ進む。時間そのものは、読む口の検査が見る。器に渡す。 */
export const QUICK_RETRY = { performance: { now: () => 0 }, setTimeout: (run) => { setImmediate(run); } };

/** 外から読む口を、偽の返事につなぐ。区分の表と、ほかの住所は、別の関数で答える。page は loadScript の返りで、その口を読んだもの。 */
export const createFakeOutside = (page, { table, fetch, timeoutMs = 8000 }) =>
  page.KonjakuOutsideReader.createOutsideReader({ timeoutMs, fetch: async (url, options) => (url === "./data/landform.json" ? table : fetch)(url, options) }).read;

/** 状態の名から、答えを作る。createAnswer は state を受けないので、その状態になる物を渡す。知らない名は、知らない形のまま返す。 */
export const createAnswerIn = (createAnswer, state, { value = null, reason = "noClass", errorCode = "serverError" } = {}) => {
  const given = { ok: { value }, partial: { value, errorCode }, empty: { reason }, absent: { errorCode: "notFound" }, unreachable: { errorCode } }[state];
  return given ? createAnswer(given) : { state, value, reason: null };
};

// 地形と明治期の答えを、区分名で書くための道具。見出しの部品が受け取る形にする。
//   loaded は loadScript の返り。答えの形・地形・明治期・区分名の部品を読んだもの。
//   表に無い名は、明治期は「読み取れない」、地形は「まだ分類できていない」になる。

const LAND_COVER_GAPS = { noClass: { reason: "noClass" }, absent: { errorCode: "notFound" }, unreachable: { errorCode: "serverError" } };

/** cannotIssue は、地形を言えないわけ: "absent"（区分が無い）か "unread"（読めなかった）。まだ届いていない物は null か undefined で渡す。 */
export const createHeadlineAnswers = ({ KonjakuAnswerType: { createAnswer }, KonjakuLandform, KonjakuLandNames }) => {
  const landCovers = new Map(LEGEND.map((landCover) => [KonjakuLandNames.findLandCoverName(landCover.key), landCover]));
  const toLandform = (name, isCoarse) => {
    const natural = KonjakuLandform.findLandform(name);
    return createAnswer(natural ? { value: { natural, artificial: null, isCoarse } } : { reason: "noClass" });
  };
  const toLandCover = ({ value, reason }) => createAnswer(landCovers.has(value) ? { value: landCovers.get(value) }
    : LAND_COVER_GAPS[reason] ?? { reason: "unknownColor" });
  return ({ landform, cannotIssue, isCoarseClass = false, meiji }) => ({
    landform: cannotIssue ? createAnswer(cannotIssue === "unread" ? { errorCode: "serverError" } : { reason: "noClass" }) : landform ? toLandform(landform, isCoarseClass) : null,
    landCover: meiji ? toLandCover(meiji) : null,
  });
};

/** 控えの 1 か所を、消した物と、null にした物を、全部作る */
export const damage = (whole) => {
  const pathsOf = (value, path = []) => (value && typeof value === "object" ? Object.keys(value).flatMap((key) => [[...path, key], ...pathsOf(value[key], [...path, key])]) : []);
  return pathsOf(whole).flatMap((path) => [false, true].map((isNull) => {
    const copy = JSON.parse(JSON.stringify(whole)), parent = path.slice(0, -1).reduce((at, key) => at[key], copy);
    if (isNull) parent[path.at(-1)] = null; else delete parent[path.at(-1)];
    return { path: path.join("."), copy };
  }));
};

// 資料ごとの答えを直に渡して、「近く」の知らせを受け取る。まとめる計算は本物。
//   answers は { monuments, walk, border }。渡さない物は「まだ」、null は「失敗した」。
export const findNearbyWith = ({ KonjakuFindNearby: F }, answers, point = { lon: 139.7996, lat: 35.6719 }) => {
  const nearby = F.createNearby();
  for (const source of [F.createMonumentSource(null), F.createWalkSource(null), F.createBorderSource(null)])
    nearby.register({ kind: source.kind, toItems: source.toItems, find: () => (answers[source.kind] === undefined ? new Promise(() => {}) : answers[source.kind]) });
  let found;
  nearby.subscribe((latest) => { found = latest; });
  nearby.moveTo(point);
  return found;
};

// 外から読む口を、偽の返事で作る。口は本物。fetch は、住所 → 返事。投げれば「つながらない」
export const readOutsideWith = (fetch) => createOutsideReader({ fetch, timeoutMs: 8000 }).read;
// 住所 → 中身。いつも 200 で返す。JSON に書けない値も、そのまま渡す
export const readOutsideFrom = (load) => readOutsideWith(async (url) => { const body = await load(url); return { ok: true, status: 200, json: async () => body }; });

// 地図画面の部品を、ブラウザなしで動かすための、作り物の板。id ごとに 1 つの要素を返す
export const createFakeRoot = () => {
  const elements = new Map(), page = { active: null };
  const createElement = () => {
    const listeners = {};
    return { hidden: true, textContent: "", innerHTML: "", added: [], listeners,
      addEventListener: (type, listener) => { listeners[type] = listener; }, append(...more) { this.added.push(...more); }, replaceChildren() { this.innerHTML = ""; this.added = []; },
      querySelector() { return this.added.at(-1)?.added[0] ?? null; }, contains: (one) => !!one?.isInside, focus() { page.active = this; } };
  };
  const element = (id) => { if (!elements.has(id)) elements.set(id, createElement()); return elements.get(id); };
  globalThis.document = { createElement, get activeElement() { return page.active; } };
  globalThis.addEventListener = (type, listener) => { page[type] = listener; };
  return { root: { querySelector: element }, element, page };
};
