// 名前、コメント、失敗の扱いの決まり（.claude/rules/javascript.md）と、部品の境目（.claude/rules/components.md）を見る。
//   いまある違反は eslint-suppressions.json に、ファイルごとの数で控えてある。増えた分だけ落ちる。
//   減らしたときも、控えが古いと落ちる。npm run lint -- --prune-suppressions で、控えも減らす。

// 部品が触ってはいけないもの。文字列で呼ぶ形（g["location"]）も同じに見る。
const outsideNames = "fetch|XMLHttpRequest|WebSocket|EventSource|sendBeacon|location|history|indexedDB";
const outsideParts = "getElementById|ownerDocument|innerHTML|Storage|Konjaku";
const outside = `/^(${outsideNames})$|${outsideParts}/`;
const componentMessage = "部品は、渡された器の中だけを持つ。ページ全体、通信、URL、地図、端末の控えに触らない（.claude/rules/components.md）。";
const componentBoundary = [
  // document は、要素を作ることと、いまのフォーカスを見ることだけ。別の名に移すのもだめ。
  "MemberExpression[object.name='document']:not([computed=false][property.name=/^(createElement|createElementNS|createTextNode|createDocumentFragment|activeElement)$/])",
  ":not(MemberExpression) > Identifier[name='document']",
  "MemberExpression > Identifier.property[name='document']",
  "Literal[value='document']",
  `Identifier[name=${outside}]`,
  `Literal[value=${outside}]`,
  `TemplateElement[value.raw=${outside}]`,
].map((selector) => ({ selector, message: componentMessage }));

export default [
  { ignores: ["public/vendor/**", ".claude/worktrees/**"] },
  {
    files: ["**/*.js", "**/*.mjs"],
    languageOptions: { ecmaVersion: "latest" },
    linterOptions: { noInlineConfig: true },   // その場のコメントでは黙らせられない
    rules: {
      "id-match": ["error", "^[$_A-Za-z0-9]+$", { properties: true, classFields: true, onlyDeclarations: false }],
      "no-unused-vars": "error",
      "no-var": "error",
      "no-empty": "error",   // わけのコメントが在れば通る
      "id-denylist": ["error", "data1", "tmp", "obj", "info2", "flag1"],
      "no-warning-comments": ["error", { terms: ["⚠", "docs/adr"], location: "anywhere" }],
    },
  },
  {
    files: ["public/components/**/*.js"],
    rules: { "no-restricted-syntax": ["error", ...componentBoundary] },
  },
  // 画面と検査の .js は、<script> で読む形。直下の .js（Worker）だけがモジュール。
  { files: ["**/*.js"], languageOptions: { sourceType: "script" } },
  { files: ["*.js"], languageOptions: { sourceType: "module" } },
];
