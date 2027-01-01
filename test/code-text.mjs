// コードの字を読む。コメントだけ、または字句だけを取り出す。動かさず、外の部品も使わない。
//
// 使うのは、コメントの検査と、2 つの版を比べる道具。
// 言語ごとに、字の中の // や /* を、コメントと間違えない所までを読む。文の形の正しさは見ない。

// ---- コメントを取り出す。返すのは [始まり, 終わり] の並び ----
// 引用符の中を飛ばしながら、始まりの印を探す。marks は [始まり, 終わり] の組。終わりが改行なら行コメント
const scanPlain = (text, quotes, marks) => {
  const out = [];
  for (let i = 0; i < text.length;) {
    if (quotes.includes(text[i])) {
      const quote = text[i++];
      while (i < text.length && text[i] !== quote) i += text[i] === "\\" ? 2 : 1;
      i++;
      continue;
    }
    const mark = marks.find(([open]) => text.startsWith(open, i));
    if (!mark) { i++; continue; }
    const at = text.indexOf(mark[1], i + mark[0].length), end = at < 0 ? text.length : at + (mark[1] === "\n" ? 0 : mark[1].length);
    out.push([i, end]);
    i = end;
  }
  return out;
};
// `/` が割り算でなく正規表現の始まりになる、1 つ前の字と語
const BEFORE_REGEX = /(?:^|[(,=:[!&|?{};+\-*%~^<>]|\b(?:return|typeof|case|in|of|delete|void|throw|new|else|do|await|yield))$/;
const PUNCTUATION = />>>=?|\.\.\.|===|!==|\*\*=?|<<=?|>>=?|&&=?|\|\|=?|\?\?=?|\?\.(?!\d)|=>|\+\+|--|[+\-*/%&|^<>=!]=|[\s\S]/y, WORD = /[\w$\u0080-\uffff]+/y;
// コメントの並びと、字句の並び。字句は { kind, value, at }。kind は word・string・template・regex・mark
const readJs = (text) => {
  const out = [], tokens = [], holes = [];   // holes: テンプレートの ${ } の中の、開いた波かっこの数
  let i = 0, before = "";       // before: コメントと空白を除いた、直前の字
  const add = (end, kind) => { tokens.push({ kind, value: text.slice(i, end), at: i }); before = (before + text.slice(i, end)).slice(-12); i = end; };
  const template = () => {      // ` か } から、閉じる ` か ${ まで
    const at = i++, push = () => tokens.push({ kind: "template", value: text.slice(at, i), at });
    while (i < text.length) {
      if (text[i] === "\\") i += 2;
      else if (text[i] === "`") { i++; before = "`"; push(); return; }
      else if (text.startsWith("${", i)) { i += 2; before = "{"; holes.push(0); push(); return; }
      else i++;
    }
    push();
  };
  while (i < text.length) {
    const c = text[i];
    if (/\s/.test(c)) { before += /\w$/.test(before) ? " " : ""; i++; continue; }
    if (text.startsWith("//", i) || text.startsWith("/*", i)) {
      const close = text[i + 1] === "/" ? "\n" : "*/", at = text.indexOf(close, i + 2);
      const end = at < 0 ? text.length : at + (close === "\n" ? 0 : 2);
      out.push([i, end]);
      i = end;
    } else if (c === '"' || c === "'") {
      let end = i + 1;
      while (end < text.length && text[end] !== c) end += text[end] === "\\" ? 2 : 1;
      add(end + 1, "string");
    } else if (c === "`") template();
    else if (c === "}" && holes.length && holes.at(-1) === 0) { holes.pop(); template(); }
    else if (c === "/" && BEFORE_REGEX.test(before.trimEnd())) {
      let end = i + 1;
      for (let inClass = false; end < text.length && (inClass || text[end] !== "/"); end++) {
        if (text[end] === "\\") end++;
        else if (text[end] === "[") inClass = true;
        else if (text[end] === "]") inClass = false;
      }
      for (end++; /[a-z]/.test(text[end] ?? ""); end++);   // うしろの g や u
      add(end, "regex");
    } else {
      if (holes.length && c === "{") holes[holes.length - 1]++;
      if (holes.length && c === "}") holes[holes.length - 1]--;
      const rule = /[\w$\u0080-\uffff]/.test(c) ? WORD : PUNCTUATION;
      rule.lastIndex = i;
      add(i + rule.exec(text)[0].length, rule === WORD ? "word" : "mark");
    }
  }
  return { comments: out, tokens };
};
const scanJs = (text) => readJs(text).comments;
export const tokensOf = (text) => readJs(text).tokens;
const scanCss = (text) => scanPlain(text, `"'`, [["/*", "*/"]]);
// <script> と <style> の中は、それぞれの読み方で見る
const scanHtml = (text) => {
  const out = [], block = /<!--[\s\S]*?-->|<(script|style)\b[^>]*>([\s\S]*?)<\/\1>/gi;
  for (const m of text.matchAll(block)) {
    if (!m[1]) { out.push([m.index, m.index + m[0].length]); continue; }
    const from = m.index + m[0].indexOf(">") + 1, scan = m[1].toLowerCase() === "script" ? scanJs : scanCss;
    out.push(...scan(m[2]).map(([a, b]) => [from + a, from + b]));
  }
  return out;
};
const SCANNERS = {
  js: scanJs, mjs: scanJs, css: scanCss, html: scanHtml,
  jsonc: (text) => scanPlain(text, '"', [["//", "\n"], ["/*", "*/"]]),
  sql: (text) => scanPlain(text, `'"`, [["--", "\n"], ["/*", "*/"]]),
};
export const READABLE = /\.(?:js|mjs|css|html|jsonc|sql)$/;
export const commentsOf = (file, text) => SCANNERS[file.split(".").at(-1)](text);
