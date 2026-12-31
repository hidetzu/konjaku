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

// 地点は { lon, lat } の 1 つの値で渡す。順が lon, lat と lat, lon で混ざると、逆に渡しても落ちず、別の場所の答えが出る。
const lonName = "(?!d[A-Z])(?:.*(?:[a-z0-9]Lon|[a-z0-9]Lng|[a-z0-9]Longitude)(?![a-z]).*|(?:.*[0-9_$])?(?:lon|lng|longitude|lo)(?![a-z]).*|.*経度.*)$";
const latName = `(?!${lonName})(?!d[A-Z])(?:.*[a-z0-9](?:Lat|Latitude)(?![a-z]).*|(?:.*[0-9_$])?(?:lat|latitude|la)(?![a-z]).*|.*緯度.*)$`;
const parameterNamed = (name) => `:matches(Identifier.params[name=/^${name}/], AssignmentPattern.params[left.name=/^${name}/])`;
// 渡す側で見えるのは、lon、p.lon、+lon、Number(lon)、toLon(x) まで。配列で渡す所は見えない。
const argumentPaths = ["name", "property.name", "argument.name", "argument.property.name", "callee.name", "callee.property.name", "arguments.0.name", "arguments.0.property.name"];
const argumentNamed = (name) => `:matches(${argumentPaths.map((path) => `.arguments[${path}=/^${name}/]`).join(", ")})`;
const pairOf = (node, named) => `${node}:has(> ${named(lonName)}):has(> ${named(latName)})`;
const onePoint = [
  { selector: pairOf(":function", parameterNamed), message: "地点は point を 1 つ受け取る（public/domain/point.js）。" },
  { selector: pairOf(":matches(CallExpression, NewExpression)", argumentNamed), message: "地点は point を 1 つ渡す（public/domain/point.js）。" },
];

// 定義の無い名を使うと落とす（no-undef）。import を忘れた名や、消した関数の名が残ると、その所を通るまで気づけない。
//   はじめから在る名は、いま使っている物だけを並べる。新しく使うときに足す。
const namesOf = (text) => Object.fromEntries(text.split(/\s+/).map((name) => [name, "readonly"]));
const everywhereNames = namesOf(`AbortController AbortSignal Blob CompressionStream DecompressionStream Response TextDecoder TextEncoder URL URLSearchParams
  atob btoa clearInterval clearTimeout console crypto fetch performance setInterval setTimeout`);
// scripts/ も、開いた画面の中で動かす所で使う。
const screenNames = namesOf(`DOMParser Image ImageData MutationObserver OffscreenCanvas Path2D ResizeObserver
  addEventListener cancelAnimationFrame createImageBitmap devicePixelRatio document getComputedStyle history innerHeight innerWidth
  localStorage location matchMedia navigator removeEventListener reportError requestAnimationFrame scrollBy scrollTo scrollY sessionStorage window`);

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
  // 検査（test/）は見ない。答えを別の計算で出すために、数を 2 つのまま扱う。
  { files: ["public/**/*.js", "scripts/**/*.mjs", "server/**/*.js"], rules: { "no-restricted-syntax": ["error", ...onePoint] } },
  {
    files: ["public/components/**/*.js"],
    rules: { "no-restricted-syntax": ["error", ...onePoint, ...componentBoundary] },
  },
  // .js はモジュール。<script> で読むのは、次の 3 つだけ。
  { files: ["**/*.js"], languageOptions: { sourceType: "module" } },
  { files: ["public/pages/theme.js", "public/map/basemap-vector.js", "public/sw.js"], languageOptions: { sourceType: "script" } },
  // 検査（test/）は見ない。
  { files: ["public/**/*.js", "scripts/**/*.mjs", "server/**/*.js", "*.mjs"], languageOptions: { globals: everywhereNames }, rules: { "no-undef": "error" } },
  { files: ["public/**/*.js", "scripts/**/*.mjs"], languageOptions: { globals: screenNames } },
  { files: ["scripts/**/*.mjs"], languageOptions: { globals: namesOf("Buffer process") } },
  { files: ["public/sw.js"], languageOptions: { globals: namesOf("caches self") } },
  // 一時の名。くわしく画面を、入口で渡す形にする PR で消す。
  { files: ["public/pages/read-wide.js", "public/pages/deep.js"], languageOptions: { globals: namesOf("KonjakuDeepPage") } },
];
