// 2 つの版を比べ、人が読む所を減らす。何も書き替えない。外の部品も、通信も使わない。
//
//   node scripts/review-diff.mjs moved   [前] [後]   「移しただけ」かを、ファイルごとに「同じ／違う」で出す。違えば終わりの番号が 1
//   node scripts/review-diff.mjs touches [前] [後]   人に聞く物に触れるかと、守る約束の検査が替わったかを出す。
//                                                    約束の表の検査が見つからなければ、終わりの番号が 1
//   前は省くと origin/main と分かれた所、後は省くと HEAD。commit していない直しは見ない。
//
// moved の見方: コメント・空白・import の道を除き、いちばん外側の文ごとに比べる。消えたファイルと足したファイルは、中身の近さで組にする。
//   import の道は、行き先が「移った先」か「その名が移った先」と確かめられた物だけを除く。動いたファイルの道を書いた字も、移った先へ読み替える。
//   除いた物は、「同じ」のファイルでも、本数と 前 → 後 を出す。
// moved で見つけられない物:
//   ・ファイルをまたぐ文の順、読み込む順、CSS がどちらを上書きするか。移した先で、同じ名が別の物を指すこと
//   ・export の付け外し（知らせるだけで、違うとは言わない）、名を引く import が消えたこと（除いた物の一覧には出る）。import の文は、名と行き先だけを見る
//   ・文の中の改行の移し方で意味が替わること（return のすぐあとだけは見る）
//   ・フォルダの場所から組み立てる道（import.meta.url から数える ".." など）が、移した先で別の所を指すこと
// touches で見つけられない物:
//   ・JS の中の、英数字だけの字。字や色を、計算や、組み立てた名で決めている所。JS が付け外す class や style
//   ・答えが替わるか。字も CSS も同じまま、計算が替わったもの（moved の「違う」を読む）
//   ・約束の表に書いていない検査。表の検査が使う偽の返事や、製品の側が替わったこと
//   ・検査が弱くなったか。替わった行を出すだけで、良し悪しは言わない

import { execFileSync } from "node:child_process";
import { posix } from "node:path";
import { pathToFileURL } from "node:url";
import { READABLE, commentsOf, tokensOf } from "./code-text.mjs";

const PROMISES = "test/promises.json";
const JS = /\.m?js$/;
const isVendor = (file) => file.startsWith("public/vendor/");
const isCode = (file) => READABLE.test(file) && !isVendor(file);

// ---- 文に分ける ----
const withoutComments = (file, text) => {
  let out = "", at = 0;
  for (const [a, b] of commentsOf(file, text)) { out += text.slice(at, a) + text.slice(a, b).replace(/[^\n]/g, " "); at = b; }
  return out + text.slice(at);
};
const lineAt = (text, at) => text.slice(0, at).split("\n").length;
const CONTINUES = /^(?:else|catch|finally|from|[)\]}.,?:]|\?\.|&&|\|\||=>?)$/;
const deeper = (t) => t.kind === "template" ? t.value.endsWith("${") - t.value.startsWith("}") : t.kind !== "mark" ? 0 : "([{".includes(t.value) ? 1 : ")]}".includes(t.value) ? -1 : 0;

const JOIN = "\u0001";
const keyOf = (file, tokens, text, rewrite) => {
  // import("…") の道は、フォルダの根からの道に直して比べる
  const read = (t, i) => t.kind === "string" && /^.\.\.?\//.test(t.value) && tokens[i - 1]?.value === "(" && tokens[i - 2]?.value === "import"
    ? `import ${rewrite(posix.join(posix.dirname(file), t.value.slice(1, -1)))}` : rewrite(t.value);
  const words = tokens.map((t, i) => (t.kind === "string" || t.kind === "template" ? read(t, i) : t.value)
    + (/^(?:return|throw|break|continue|yield)$/.test(t.value) && tokens[i + 1] && text.slice(t.at, tokens[i + 1].at).includes("\n") ? "\n" : ""));
  return (words[0] === "export" && words[1] !== "{" && words[1] !== "*" ? words.slice(words[1] === "default" ? 2 : 1) : words).join(JOIN);
};
const importOf = (file, tokens) => {
  const [first, second] = tokens, from = tokens.findLastIndex((t) => t.value === "from");
  if (!(first.value === "import" && !["(", "."].includes(second?.value)) && !(first.value === "export" && from > 0 && ["{", "*"].includes(second?.value))) return null;
  const source = tokens.slice(from + 1).find((t) => t.kind === "string")?.value.slice(1, -1);
  if (source === undefined) return null;
  const target = source.startsWith(".") ? posix.join(posix.dirname(file), source) : source;
  const names = [], list = from < 0 ? [] : tokens.slice(1, from);
  for (let i = 0; i < list.length; i++) {
    if (["{", "}", ","].includes(list[i].value)) continue;
    const local = list[i + 1]?.value === "as" ? list[i + 2].value : list[i].value;
    const inBraces = list.slice(0, i).some((t) => t.value === "{");
    names.push({ imported: list[i].value === "*" ? "*" : inBraces ? list[i].value : "default", local });
    if (list[i + 1]?.value === "as") i += 2;
  }
  return { source, target, names, isExport: first.value === "export" };
};
const nameOf = (tokens) => {
  const words = tokens.map((t) => t.value).filter((v, i) => i > 6 || !["export", "default", "async", "*"].includes(v));
  return /^(?:const|let|var|function|class)$/.test(words[0]) && /^[\w$\u0080-\uffff]+$/.test(words[1]) ? words[1] : null;
};
const splitJs = (file, text, rewrite) => {
  const units = [], bare = withoutComments(file, text);
  let current = null, depth = 0;
  for (const t of tokensOf(text)) {
    if (!current || (depth === 0 && (t.at === 0 || text[t.at - 1] === "\n") && !CONTINUES.test(t.value))) units.push(current = { file, at: t.at, tokens: [] });
    current.tokens.push(t);
    depth += deeper(t);
  }
  return units.map(({ at, tokens }) => {
    const end = tokens.at(-1).at + tokens.at(-1).value.length;
    return { file, tokens, line: lineAt(text, at), end: lineAt(text, end), code: bare.slice(at, end), key: keyOf(file, tokens, text, rewrite),
      name: nameOf(tokens), isExported: tokens[0].value === "export", import: importOf(file, tokens) };
  });
};
const tight = (text) => text.replace(/\s+/g, " ").replace(/ ?([{};,]) ?/g, "$1").trim();
const splitCss = (file, text, rewrite) => {
  const bare = withoutComments(file, text), units = [];
  let depth = 0, from = 0;
  for (const m of bare.matchAll(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[{};]/g)) {
    if (m[0] === "{") depth++;
    if (m[0] === "}") depth--;
    if (depth > 0 || !"};".includes(m[0])) continue;
    const end = m.index + 1, start = from + bare.slice(from, end).search(/\S/);
    units.push({ file, line: lineAt(bare, start), end: lineAt(bare, end), code: bare.slice(start, end), key: tight(rewrite(bare.slice(start, end))) });
    from = end;
  }
  if (bare.slice(from).trim()) units.push({ file, line: lineAt(bare, from), end: lineAt(bare, bare.length), code: bare.slice(from), key: tight(rewrite(bare.slice(from))) });
  return units;
};
// HTML などは、1 行を 1 つの文と見る。字下げに意味が在りうる物は、空白を残す
const splitLines = (file, text, rewrite) => (isCode(file) ? withoutComments(file, text) : text).split("\n")
  .map((code, i) => ({ file, line: i + 1, end: i + 1, code, key: rewrite(isCode(file) ? code.replace(/\s+/g, " ").trim() : code.trimEnd()) })).filter((u) => u.key);
const split = (file, text, rewrite = (s) => s) => !isCode(file) ? splitLines(file, text, rewrite)
  : JS.test(file) ? splitJs(file, text, rewrite) : file.endsWith(".css") ? splitCss(file, text, rewrite) : splitLines(file, text, rewrite);

// ---- 移しただけか ----
const countOf = (list) => { const out = new Map(); for (const x of list) out.set(x, (out.get(x) ?? 0) + 1); return out; };
const closeness = (a, b) => {
  let both = 0;
  const x = countOf(a), y = countOf(b);
  for (const [k, n] of x) both += Math.min(n, y.get(k) ?? 0);
  return 2 * both / (a.length + b.length || 1);
};
const bag = (file, text) => JS.test(file) && isCode(file) ? tokensOf(text).map((t) => t.value) : (isCode(file) ? withoutComments(file, text) : text).split(/\s+/).filter(Boolean);
// 消えたファイルと足したファイルを、中身の近い順に組にする
export const pairFiles = (before, after) => {
  const gone = [...before.keys()].filter((f) => !after.has(f)), added = [...after.keys()].filter((f) => !before.has(f)), found = [];
  const bags = new Map([...gone.map((f) => [f, bag(f, before.get(f))]), ...added.map((f) => [f, bag(f, after.get(f))])]);
  for (const a of gone) for (const b of added) if (posix.extname(a) === posix.extname(b) || (JS.test(a) && JS.test(b))) {
    const near = closeness(bags.get(a), bags.get(b));
    if (near >= 0.5) found.push([near + (posix.basename(a) === posix.basename(b) ? 0.01 : 0), a, b]);
  }
  const pairs = new Map();
  for (const [, a, b] of found.sort((x, y) => y[0] - x[0])) if (!pairs.has(a) && ![...pairs.values()].includes(b)) pairs.set(a, b);
  return pairs;
};
const linesLeft = (units, others) => {
  const rest = countOf(others.flatMap((u) => u.code.split("\n").map((l) => tight(l))));
  return units.flatMap((u) => u.code.split("\n").map((l, i) => ({ line: u.line + i, text: l.trim() })).filter(({ text }) => {
    const key = tight(text), n = rest.get(key) ?? 0;
    if (!key) return false;
    if (n) rest.set(key, n - 1);
    return !n;
  }));
};
// before・after は、変わったファイルだけの「道 → 字」。片方にしか無い物は、足したか消えたファイル
export const compareMoved = (before, after) => {
  const pairs = pairFiles(before, after), files = [];
  const rewrites = [...pairs].flatMap(([a, b]) => [[a, b], ...(a.startsWith("public/") && b.startsWith("public/") ? [[a.slice(7), b.slice(7)]] : [])]).sort((x, y) => y[0].length - x[0].length);
  const rewrite = (s) => rewrites.length ? s.replace(new RegExp(`(?<![\\w-])(?:${rewrites.map(([a]) => a.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})(?![\\w-])`, "g"), (m) => rewrites.find(([a]) => a === m)[1]) : s;
  const A = new Map([...before].map(([f, text]) => [f, split(f, text, rewrite)])), B = new Map([...after].map(([f, text]) => [f, split(f, text)]));
  const partner = (f) => after.has(f) ? f : pairs.get(f);
  const usedA = new Map(), usedB = new Set();   // 前の文 → 後の文、使った後の文
  const match = (unitsA, unitsB) => {
    const waiting = new Map();
    for (const u of unitsB) if (!u.import && !usedB.has(u)) (waiting.get(u.key) ?? waiting.set(u.key, []).get(u.key)).push(u);
    for (const u of unitsA) { const hit = !u.import && !usedA.has(u) && waiting.get(u.key)?.shift(); if (hit) { usedA.set(u, hit); usedB.add(hit); } }
  };
  for (const f of before.keys()) if (partner(f)) match(A.get(f), B.get(partner(f)));
  const all = (map) => [...map.values()].flat();
  match(all(A), all(B));

  // import の行き先。名が前にも同じ所（か、その移った先）を指していたか、その名の文がそこへ移っていれば、道が替わっただけ
  const movedTo = (target) => pairs.get(target) ?? target;
  const known = new Set(all(A).filter((u) => u.import).flatMap((u) => u.import.names.map((n) => `${n.imported} ${movedTo(u.import.target)}`)));
  for (const [a, b] of usedA) if (a.name) known.add(`${a.name} ${b.file}`);
  const importProblems = (f, g) => {
    const out = [], sides = (units) => units.filter((u) => u.import && !u.import.names.length).map((u) => movedTo(u.import.target));
    const had = sides(A.get(f) ?? []), has = sides(B.get(g) ?? []);
    for (const t of had) if (!has.includes(t)) out.push(`− 読むだけの import が消えた: ${t}`);
    for (const t of has) if (!had.includes(t)) out.push(`＋ 読むだけの import が増えた: ${t}`);
    for (const u of B.get(g) ?? []) for (const n of u.import?.names ?? []) if (!known.has(`${n.imported} ${u.import.target}`)) out.push(`＋ ${u.line} 行目 ${n.imported} の行き先が、前に無い: ${u.import.target}`);
    const binding = (units, map) => new Map(units.filter((u) => u.import).flatMap((u) => u.import.names.map((n) => [n.local, `${n.imported} ${map(u.import.target)}`])));
    const old = binding(A.get(f) ?? [], movedTo), now = binding(B.get(g) ?? [], (t) => t);
    for (const [local, to] of now) if (old.has(local) && old.get(local) !== to) {
      const [name, target] = to.split(" ");
      if (![...usedA].some(([a, b]) => a.name === name && b.file === target && a.file !== b.file)) out.push(`＋ ${local} の行き先が替わった: ${old.get(local)} → ${to}`);
    }
    return out;
  };

  // 比べるときに除いた物。import は名ごとに前と後の道を、ほかは読み替えた字を並べる
  const setAside = (f, g) => {
    const paths = (units) => new Map(units.filter((u) => u.import).flatMap((u) => (u.import.names.length ? u.import.names.map((n) => n.local) : [`（読むだけ）${movedTo(u.import.target)}`]).map((n) => [n, { line: u.line, source: u.import.source }])));
    const old = paths(A.get(f) ?? []), now = paths(B.get(g) ?? []), rows = new Map();
    for (const name of new Set([...old.keys(), ...now.keys()])) {
      const from = old.get(name)?.source, to = now.get(name)?.source;
      if (from === to) continue;
      const key = `${from ?? "（無し）"} → ${to ?? "（無し）"}`;
      (rows.get(key) ?? rows.set(key, { line: (now.get(name) ?? old.get(name)).line, key, names: [] }).get(key)).names.push(name);
    }
    const strings = [];
    for (const u of A.get(f) ?? []) {
      const other = usedA.get(u);
      if (!other) continue;
      // JS は字を 1 つずつ、ほかは文ごとに見る。CSS と HTML の空白だけの違いは言わない
      const pick = (x) => x.tokens ? x.tokens.filter((t) => t.kind === "string" || t.kind === "template").map((t) => ({ text: t.value, line: x.line + lineAt(x.code, t.at - x.tokens[0].at) - 1 })) : [{ text: x.code.trim(), line: x.line }];
      const [x, y] = [pick(u), pick(other)];
      x.forEach(({ text }, i) => { if (u.tokens ? text !== y[i].text : tight(text) !== tight(y[i].text)) strings.push({ line: y[i].line, key: `${text} → ${y[i].text}` }); });
    }
    return { imports: [...rows.values()], strings };
  };

  for (const g of new Set([...[...before.keys()].map((f) => partner(f) ?? f), ...after.keys()])) {
    const f = before.has(g) ? g : [...pairs].find(([, b]) => b === g)?.[0], unitsA = A.get(f) ?? [], unitsB = B.get(g) ?? [];
    const leftA = unitsA.filter((u) => !u.import && !usedA.has(u)), leftB = unitsB.filter((u) => !u.import && !usedB.has(u));
    const stayed = unitsA.filter((u) => usedA.get(u)?.file === g).map((u) => usedA.get(u));
    const problems = importProblems(f, g);
    if (stayed.some((u, i) => i && unitsB.indexOf(u) < unitsB.indexOf(stayed[i - 1]))) problems.push("文の順が替わった");
    const minus = linesLeft(leftA, leftB), plus = linesLeft(leftB, leftA);
    if ((leftA.length || leftB.length) && !minus.length && !plus.length) problems.push(`同じ行が残るのに、合わない: ${[...leftB, ...leftA][0].line} 行目から（行の順、切り方、動いたファイルの前の道のまま、のどれか）`);
    files.push({ from: f, to: after.has(g) ? g : undefined, ...(f && after.has(g) ? setAside(f, g) : { imports: [], strings: [] }), minus, plus, problems, isSame: !minus.length && !plus.length && !problems.length,
      out: unitsA.filter((u) => usedA.has(u) && usedA.get(u).file !== g).map((u) => ({ from: `${u.file}:${u.line}-${u.end}`, to: `${usedA.get(u).file}:${usedA.get(u).line}-${usedA.get(u).end}`, name: u.name })),
      exports: unitsA.filter((u) => usedA.has(u) && u.isExported !== usedA.get(u).isExported).map((u) => `${u.name ?? `${u.line} 行目`} ${u.isExported ? "から外れた" : "に付いた"}`) });
  }
  return files;
};

// ---- 人に聞く物 ----
const ASK_FILES = [
  ["文書", /^(?:docs\/|(?:README|CONTRIBUTING|SECURITY)\.md$)/], ["ライセンス", /^LICENSES?(?:\.md)?$/],
  ["/privacy", /^public\/privacy\.html$/], ["/terms", /^public\/terms\.html$/],
  ["AI への指示と設定", /^(?:\.claude\/|CLAUDE\.md$|AGENTS\.md$)/], ["CI", /^\.github\//],
  ["部品の一覧", /^package(?:-lock)?\.json$/], ["サーバーの設定", /^wrangler[^/]*\.(?:jsonc?|toml)$/], ["データベース", /^migrations\//],
  ["配信の設定", /^public\/_(?:headers|redirects)$/], ["配るデータ", /^public\/data\//], ["外から来た部品", /^public\/vendor\//],
  ["守る約束の表", new RegExp(`^${PROMISES.replace(".", "\\.")}$`)],
];
const JAPANESE = /[^\x00-\x7f]/;
const wordsOf = (file, text) => {   // 画面に出る字。JS は、英数字だけの字（鍵や道と見分けられない）を除く
  if (JS.test(file)) return tokensOf(text).filter((t) => /string|template/.test(t.kind) && JAPANESE.test(t.value))
    .map((t) => ({ file, line: lineAt(text, t.at), text: t.value }));
  const bare = withoutComments(file, text), blank = (s) => s.replace(/[^\n]/g, " "), out = [];
  const body = bare.replace(/(<(script|style)\b[^>]*>)([\s\S]*?)(?=<\/\2>)/gi, (_, open, tag, inside) => open + blank(inside));
  for (const m of body.matchAll(/<[^>]*>|[^<]+/g)) {
    if (m[0][0] !== "<") { if (m[0].trim()) out.push({ file, line: lineAt(body, m.index + m[0].search(/\S/)), text: m[0].replace(/\s+/g, " ").trim() }); }
    else for (const a of m[0].matchAll(/\b(aria-label|aria-description|title|alt|placeholder|content|value|label)=(?:"([^"]*)"|'([^']*)')/g)) out.push({ file, line: lineAt(body, m.index + a.index), text: `${a[1]}=${a[2] ?? a[3]}` });
  }
  for (const m of bare.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)) for (const t of tokensOf(m[1])) if (/string|template/.test(t.kind) && JAPANESE.test(t.value)) out.push({ file, line: lineAt(bare, m.index + m[0].indexOf(">") + 1 + t.at), text: t.value });
  return out;
};
const stylesOf = (file, text) => {   // 「どの部分の、どの値」を 1 つずつ
  const bare = withoutComments(file, text), out = [];
  const read = (css, base) => {
    const path = [];
    let from = 0;
    for (const m of css.matchAll(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[{};]/g)) {
      if (!"{};".includes(m[0])) continue;
      const piece = tight(css.slice(from, m.index)), line = lineAt(bare, base + from + Math.max(0, css.slice(from).search(/\S/)));
      if (m[0] === "{") path.push(piece); else if (piece) out.push({ file, line, text: `${path.join(" ")} { ${piece} }` });
      if (m[0] === "}") path.pop();
      from = m.index + 1;
    }
  };
  if (file.endsWith(".css")) read(bare, 0);
  else {
    for (const m of bare.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)) read(m[1], m.index + m[0].indexOf(">") + 1);
    for (const m of bare.matchAll(/\bstyle="([^"]*)"/g)) out.push({ file, line: lineAt(bare, m.index), text: m[0] });
  }
  return out;
};
const checkNamesOf = (file, text) => {
  const t = tokensOf(text), out = [];
  for (let i = 2; i < t.length; i++) if (/string|template/.test(t[i].kind) && ((t[i - 2].value === "name" && t[i - 1].value === ":")
    || (/^(?:test|it|add|addCase|ok)$/.test(t[i - 2].value) && t[i - 1].value === "(")
    || (t[i - 1].value === "[" && t[i + 1]?.value === "," && ["async", "("].includes(t[i + 2]?.value))))   // ["名", async () => …] の並び
    out.push({ file, line: lineAt(text, t[i].at), text: t[i].value });
  return out;
};
const difference = (a, b) => { const rest = countOf(b.map((x) => x.text)); return a.filter((x) => { const n = rest.get(x.text) ?? 0; if (n) rest.set(x.text, n - 1); return !n; }); };
export const findTouches = (before, after) => {
  const names = [...new Set([...before.keys(), ...after.keys()])].sort(), out = [];
  for (const [label, rule] of ASK_FILES) for (const f of names) if (rule.test(f)) out.push({ label, file: f, minus: [], plus: [], note: !before.has(f) ? "足した" : !after.has(f) ? "消えた" : "変わった" });
  const compare = (label, rule, read) => {
    const list = (map) => [...map].filter(([f]) => rule.test(f) && !isVendor(f)).flatMap(([f, text]) => read(f, text));
    const a = list(before), b = list(after), minus = difference(a, b), plus = difference(b, a);
    if (minus.length || plus.length) out.push({ label, minus, plus });
  };
  compare("画面の字", /^public\/.*\.(?:html|js)$/, wordsOf);
  compare("CSS の値", /^public\/.*\.(?:html|css)$/, stylesOf);
  compare("検査の名", /^test\/.*\.mjs$/, checkNamesOf);
  const server = compareMoved(before, after).filter((r) => !r.isSame && [r.from, r.to].some((f) => f?.startsWith("server/")));
  for (const r of server) out.push({ label: "サーバーの動き", file: r.to ?? r.from, minus: r.minus, plus: r.plus, note: r.problems.join("、") });
  return out;
};

// ---- 守る約束の検査 ----
// 表の名を持つ検査を探し、その検査と、そこから呼ぶ道具（検査のフォルダの中だけ）の文を集める
const partOf = (u, tokens) => {
  const start = u.tokens[0].at, from = tokens[0].at - start, line = u.line + u.code.slice(0, from).split("\n").length - 1;
  const code = u.code.slice(from, tokens.at(-1).at - start + tokens.at(-1).value.length);
  return { ...u, tokens, line, end: line + code.split("\n").length - 1, code, key: tokens.map((t) => t.value).join(JOIN) };
};
const checkUnits = (units) => units.flatMap((u) => {
  const open = u.tokens.findIndex((t) => t.value === "[");
  if (u.name !== "CASES" || open < 0) return [u];
  const parts = [[]];   // CASES = [ … ] は、並びの 1 つずつを 1 つの検査と見る
  let depth = 0;
  for (const t of u.tokens.slice(open)) {
    depth += deeper(t);
    if (depth === 1 && t.value === ",") parts.push([]); else parts.at(-1).push(t);
  }
  return parts.filter((p) => p.length > 1).map((tokens) => partOf(u, tokens));
});
// 静的検査は、{ } だけの区切りを重ねて書いてある。名の在るいちばん内側の区切りを検査と見る。
//   外側の行（隣の区切りは除く）は、検査が使う道具として扱う
const narrow = (u, at) => {
  const blocks = [], open = [];
  u.tokens.forEach((t, i) => {
    if (t.value === "{" && t.kind === "mark") open.push({ from: i, isBare: i === 0 || ["{", "}", ";"].includes(u.tokens[i - 1].value) });
    else if (t.kind === "template" && t.value.endsWith("${") && !t.value.startsWith("}")) open.push({ from: i, isBare: false });
    else if (t.value === "}" && t.kind === "mark" || (t.kind === "template" && t.value.startsWith("}") && !t.value.endsWith("${"))) { const b = open.pop(); if (b?.isBare) blocks.push([b.from, i]); }
  });
  const around = blocks.filter(([a, b]) => a <= at && at <= b).sort((x, y) => y[0] - x[0]);
  if (!around.length || around[0][0] === 0) return { unit: u, outside: null };
  const siblings = blocks.filter((b) => !around.slice(1).includes(b));
  return { unit: partOf(u, u.tokens.slice(around[0][0], around[0][1] + 1)), outside: u.tokens.filter((_, i) => !siblings.some(([a, b]) => a <= i && i <= b)) };
};
const reader = (readFile) => {
  const memo = new Map();
  return (file) => { if (!memo.has(file)) { const text = readFile(file); memo.set(file, text === null ? null : splitJs(file, text, (s) => s)); } return memo.get(file); };
};
const findCheck = (read, { file, name }) => {
  const units = read(file);
  if (!units) return null;
  const found = checkUnits(units).map((u) => [u, u.tokens.findIndex((t) => /string|template/.test(t.kind) && t.value.includes(name))]).filter(([, at]) => at >= 0).map(([u, at]) => narrow(u, at));
  if (!found.length) return null;
  const roots = found.map((x) => x.unit), helpers = new Map(), follow = (f, tokens, own) => {
    for (const t of tokens) if (t.kind === "word" && t.value !== "CASES" && t.value !== own) {
      const here = read(f)?.find((u) => u.name === t.value);
      const from = here ? null : read(f)?.find((u) => u.import?.names.some((n) => n.local === t.value))?.import;
      const target = here ? f : from?.target.startsWith("test/") ? from.target : null;
      const wanted = here ? t.value : from?.names.find((n) => n.local === t.value).imported;
      const unit = here ?? (target && read(target)?.find((u) => u.name === wanted));
      if (!unit || helpers.has(`${target} ${wanted}`)) continue;
      helpers.set(`${target} ${wanted}`, unit);
      follow(target, unit.tokens, unit.name);
    }
  };
  for (const { unit, outside } of found) {
    follow(file, unit.tokens, unit.name);
    if (!outside) continue;
    const key = outside.map((t) => t.value).join(JOIN), name = `${file} 外側の行`;
    helpers.set(name, { key: `${helpers.get(name)?.key ?? ""}${key}` });
    follow(file, outside, unit.name);
  }
  return { roots, helpers };
};
// 名の形に当たる検査を全部見て、消えた・足した・中が替わった名を返す
const watchNames = (sides, p) => {
  const rule = new RegExp(p.watch), strict = (name) => p.checks.some((c) => name.includes(c.name));
  const [old, now] = sides.map(({ read, names }) => new Map(names.filter((n) => rule.test(n.text) && !strict(n.text))
    .map((n) => [n.text, findCheck(read, { file: n.file, name: n.text })?.roots.map((u) => u.key).join(JOIN)])));
  return { count: now.size, lines: [...[...old.keys()].filter((n) => !now.has(n)).map((n) => `消えたか、名が替わった: ${n}`),
    ...[...now].flatMap(([n, key]) => !old.has(n) ? [`足したか、名が替わった: ${n}`] : old.get(n) !== key ? [`中が替わった: ${n}`] : [])] };
};
// promises は [{ id, promise, checks: [{ file, name }], watch, unchecked }]。readBefore・readAfter は、道から字（無ければ null）を返す
//   checks: 無ければ落とす。watch: 名の形（正規表現）。替わったら知らせるだけで、落とさない。unchecked: 見る検査の無い物
//   testsBefore・testsAfter は、検査のファイルの道の並び。watch だけが使う
export const comparePromises = (promisesBefore, promises, readBefore, readAfter, testsBefore = [], testsAfter = []) => {
  const before = reader(readBefore), after = reader(readAfter), out = [], missing = [];
  const sides = !promises.some((p) => p.watch) ? [] : [[before, readBefore, testsBefore], [after, readAfter, testsAfter]].map(([read, text, tests]) => ({ read, names: tests.flatMap((f) => checkNamesOf(f, text(f) ?? "")) }));
  const rows = new Map(promises.map((p) => [p.id, p]));
  for (const p of promisesBefore) {
    const now = rows.get(p.id);
    if (!now) { out.push({ id: p.id, promise: p.promise, what: "表から、この番号が消えた" }); continue; }
    if (now.promise !== p.promise) out.push({ id: p.id, promise: now.promise, what: `約束の字が替わった（前: ${p.promise}）` });
    if (now.watch !== p.watch) out.push({ id: p.id, promise: now.promise, what: `知らせる名の形が替わった（前: ${p.watch ?? "無し"}）` });
    if (String(now.unchecked ?? "") !== String(p.unchecked ?? "")) out.push({ id: p.id, promise: now.promise, what: `「見る検査が無い」の並びが替わった（前: ${p.unchecked?.join("、") ?? "無し"}）` });
    for (const c of p.checks) if (!now.checks.some((x) => x.file === c.file && x.name === c.name)) out.push({ id: p.id, promise: p.promise, what: `表から、この検査が消えた・替わった: ${c.file}「${c.name}」` });
  }
  for (const p of promises) for (const c of p.checks) {
    const now = findCheck(after, c), old = findCheck(before, c), title = `${c.file}「${c.name}」`;
    if (!now) { missing.push({ id: p.id, promise: p.promise, what: `検査が見つからない（消えたか、名が替わった）: ${title}` }); continue; }
    if (!old) { out.push({ id: p.id, promise: p.promise, what: `前の版に無い検査（足したか、名かファイルが替わった）: ${title}` }); continue; }
    const minus = linesLeft(old.roots, now.roots), plus = linesLeft(now.roots, old.roots);
    if (old.roots.map((u) => u.key).join(JOIN) !== now.roots.map((u) => u.key).join(JOIN)) out.push({ id: p.id, promise: p.promise, what: `検査の中が替わった: ${title}`, minus, plus });
    const helpers = [...new Set([...old.helpers.keys(), ...now.helpers.keys()])].filter((k) => old.helpers.get(k)?.key !== now.helpers.get(k)?.key && old.helpers.has(k) && now.helpers.has(k));
    if (helpers.length) out.push({ id: p.id, promise: p.promise, what: `検査が呼ぶ道具が替わった: ${title}`, helpers });
  }
  const notices = promises.filter((p) => p.watch).map((p) => ({ id: p.id, promise: p.promise, ...watchNames(sides, p) }));
  return { changed: out, missing, notices };
};

// ---- 動かす ----
const git = (...args) => execFileSync("git", args, { encoding: "utf8", maxBuffer: 1 << 30, stdio: ["ignore", "pipe", "pipe"] });
const show = (ref, file) => { try { return git("show", `${ref}:${file}`); } catch { return null; } };
const cut = (s) => s.length > 160 ? `${s.slice(0, 160)}…` : s;
const printLines = ({ minus = [], plus = [] }, file) => {
  for (const [sign, list] of [["−", minus], ["＋", plus]]) {
    for (const x of list.slice(0, 40)) console.log(`    ${sign} ${x.file ?? file ?? ""}${x.file ?? file ? ":" : ""}${x.line} ${cut(x.text)}`);
    if (list.length > 40) console.log(`    ${sign} ほか ${list.length - 40} 行`);
  }
};
const main = () => {
  const [mode, from, to = "HEAD"] = process.argv.slice(2);
  if (!["moved", "touches"].includes(mode)) { console.error("使い方: node scripts/review-diff.mjs moved|touches [前] [後]"); return 2; }
  const a = git("rev-parse", "--verify", `${from ?? git("merge-base", "origin/main", to).trim()}^{commit}`).trim(), b = git("rev-parse", "--verify", `${to}^{commit}`).trim();
  const changes = git("diff", "--no-renames", "--name-status", "-z", a, b).split("\0"), before = new Map(), after = new Map();
  for (let i = 0; i + 1 < changes.length; i += 2) {
    if (changes[i] !== "A") before.set(changes[i + 1], show(a, changes[i + 1]) ?? "");
    if (changes[i] !== "D") after.set(changes[i + 1], show(b, changes[i + 1]) ?? "");
  }
  console.log(`${a.slice(0, 8)} → ${b.slice(0, 8)}: ${new Set([...before.keys(), ...after.keys()]).size} ファイル`);
  if (mode === "moved") {
    const files = compareMoved(before, after), different = files.filter((r) => !r.isSame);
    for (const r of files) {
      console.log(`${r.isSame ? "同じ" : "違う"}  ${r.from === r.to ? r.to : `${r.from ?? "（足した）"} → ${r.to ?? "（消えた）"}`}`);
      for (const m of r.out) console.log(`    移った ${m.name ?? ""} ${m.from} → ${m.to}`);
      if (r.imports.length) console.log(`    除いた import の道 ${r.imports.length} 本`);
      for (const p of r.imports) console.log(`      ${p.line} 行目 ${p.key}（${p.names.join("、")}）`);
      if (r.strings.length) console.log(`    移った先へ読み替えた字 ${r.strings.length} か所`);
      for (const p of r.strings) console.log(`      ${p.line} 行目 ${cut(p.key)}`);
      if (r.exports.length) console.log(`    export: ${r.exports.join("、")}`);
      for (const p of r.problems) console.log(`    ${p}`);
      printLines({ minus: r.minus }, r.from);
      printLines({ plus: r.plus }, r.to);
    }
    console.log(different.length ? `違うファイル ${different.length}、同じ ${files.length - different.length}` : `${files.length} ファイルとも、移しただけ（見つけられない物は、この道具の頭に書いてある）`);
    return different.length ? 1 : 0;
  }
  const touches = findTouches(before, after);
  console.log(`\n人に聞く物: ${touches.length ? "" : "触れていない"}`);
  for (const t of touches) { console.log(`  ${t.label}${t.file ? `: ${t.file}` : ""}${t.note ? `（${t.note}）` : ""}${t.minus.length || t.plus.length ? ` −${t.minus.length} ＋${t.plus.length}` : ""}`); printLines(t, t.file); }
  const table = show(b, PROMISES);
  if (table === null) { console.error(`${PROMISES} が無い`); return 1; }
  const testsAt = (ref) => git("ls-tree", "-r", "-z", "--name-only", ref, "test/").split("\0").filter((f) => f.endsWith(".mjs"));
  const { changed, missing, notices } = comparePromises(JSON.parse(show(a, PROMISES) ?? "[]"), JSON.parse(table), (f) => show(a, f), (f) => show(b, f), testsAt(a), testsAt(b));
  console.log(`\n守る約束の検査: ${changed.length || missing.length ? "" : "替わっていない"}`);
  for (const x of [...missing, ...changed]) {
    console.log(`  ★${x.id} ${x.promise}\n    ${x.what}`);
    if (x.helpers) console.log(`    ${x.helpers.join("、")}`);
    printLines(x);
  }
  for (const x of notices) {
    console.log(`\n知らせるだけ ★${x.id} ${x.promise}: 名の形に当たる検査 ${x.count} 件${x.lines.length ? "" : "、替わっていない"}`);
    for (const l of x.lines) console.log(`    ${cut(l)}`);
  }
  if (missing.length) console.log(`\n約束の表の検査が ${missing.length} 件見つからない。名を替えたなら、${PROMISES} も直す`);
  return missing.length ? 1 : 0;
};
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = main();
