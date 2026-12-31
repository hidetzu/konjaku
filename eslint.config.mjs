// 名前、コメント、失敗の扱いの決まり（.claude/rules/javascript.md）と、部品の境目（.claude/rules/components.md）を見る。
//   いまある違反は eslint-suppressions.json に、ファイルごとの数で控えてある。増えた分だけ落ちる。
//   減らしたときも、控えが古いと落ちる。npm run lint -- --prune-suppressions で、控えも減らす。

import { readdirSync, readFileSync } from "node:fs";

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
  { selector: pairOf(":function", parameterNamed), message: "地点は point を 1 つ受け取る（public/domain/point/point.js）。" },
  { selector: pairOf(":matches(CallExpression, NewExpression)", argumentNamed), message: "地点は point を 1 つ渡す（public/domain/point/point.js）。" },
];

// 取れなかったわけの名は、ERROR_CODE から引く。字で直に書くと、書き間違えても落ちない。refused は別の意味でも使うので、errorCode のそばだけを見る。
const errorCodeMessage = "取れなかったわけの名は、ERROR_CODE から引く（public/domain/error-code.js）。";
const errorCodeNames = [
  "Literal[value=/^(notFound|noConnection|timeout|serverError|tooManyRequests|badResponse)$/]",
  "Property[key.name='errorCode'] > Literal[value='refused']",
  "BinaryExpression:has(> MemberExpression[property.name='errorCode'], > Identifier[name='errorCode']) > Literal[value='refused']",
].map((selector) => ({ selector, message: errorCodeMessage }));

// 定義の無い名を使うと落とす（no-undef）。import を忘れた名や、消した関数の名が残ると、その所を通るまで気づけない。
//   はじめから在る名は、いま使っている物だけを並べる。新しく使うときに足す。
const namesOf = (text) => Object.fromEntries(text.split(/\s+/).map((name) => [name, "readonly"]));
const everywhereNames = namesOf(`AbortController AbortSignal Blob CompressionStream DecompressionStream Response TextDecoder TextEncoder URL URLSearchParams
  atob btoa clearInterval clearTimeout console crypto fetch performance setInterval setTimeout`);
// scripts/ も、開いた画面の中で動かす所で使う。
const screenNames = namesOf(`DOMParser Image ImageData MutationObserver OffscreenCanvas Path2D ResizeObserver
  addEventListener cancelAnimationFrame createImageBitmap devicePixelRatio document getComputedStyle history innerHeight innerWidth
  localStorage location matchMedia navigator removeEventListener reportError requestAnimationFrame scrollBy scrollTo scrollY sessionStorage window`);

// 検査（test/）は、画面の中で動かす所と、Node で動かす所が同じファイルに混ざる。そこは見分けられないので、両方の名を許す。
const testNames = namesOf("Buffer Headers Request process queueMicrotask setImmediate structuredClone");
const renderNames = namesOf(`CanvasRenderingContext2D DOMException DOMMatrix Event HTMLScriptElement InputEvent KeyboardEvent MouseEvent Node NodeFilter
  PageTransitionEvent Storage StorageEvent caches dispatchEvent getSelection indexedDB scheduler visualViewport`);
// 配る JS が画面に置く名（globalThis.Konjaku… = の形）。画面の中で動かす所は import できない。消えた名を許し続けないよう、配る JS から読む。
const publicFolder = new URL("public/", import.meta.url);
const pageNames = namesOf(readdirSync(publicFolder, { recursive: true }).filter((path) => path.endsWith(".js"))
  .flatMap((path) => readFileSync(new URL(path, publicFolder), "utf8").match(/(?<=^globalThis\.)Konjaku\w*(?= = )/gm) ?? []).join(" "));
// 検査が自分で画面に置いた名（window.near = … の形）。短い名が多いので、置いたファイルの中だけで許す。
const placedNames = {
  "choice": "box keys list read settle show told",
  "nearby-parts": "FUKAGAWA border finalOne findNearby listItems near pressed showNearby",
  "every/no-reply": "__limit",
  "lib-saved": "__limit",
  "map/basemap": "copyOf heldTurns isHolding made seenTiles",
  "map/border-mark": "borderRequests fakes seeBorder",
  "map/frame": "band",
  "map/move": "image nearestFeature presses quit timer",
  "map/near": "borderHere copyOf disappeared fakes glided held landProbe nearestFeature sendNone taken waterProbe",
  "map/save": "fakes stars",
  "map/show-answer": "fakes seePanel spoken",
  "saved/list": "sentLinks",
  "saved/share": "sentLinks",
  "search-box": "box candidates composing searchForm told",
  "walk": "T",
};

const compareTools = ["compare-screens", "compare-scenes", "review-diff", "code-text"].map((name) => `test/${name}.mjs`);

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
  // 検査（test/）は見ない。答えを別の計算で出すために、数を 2 つのまま扱う。前と後を比べる道具は、検査ではないので見る。
  { files: ["public/**/*.js", "scripts/**/*.mjs", "server/**/*.js", ...compareTools], rules: { "no-restricted-syntax": ["error", ...onePoint, ...errorCodeNames] } },
  { files: ["public/domain/error-code.js"], rules: { "no-restricted-syntax": ["error", ...onePoint] } },   // 名を決める所
  {
    files: ["public/components/**/*.js"],
    rules: { "no-restricted-syntax": ["error", ...onePoint, ...errorCodeNames, ...componentBoundary] },
  },
  // .js はモジュール。<script> で読むのは、次の 3 つだけ。
  { files: ["**/*.js"], languageOptions: { sourceType: "module" } },
  { files: ["public/pages/theme.js", "public/map/basemap-vector.js", "public/sw.js"], languageOptions: { sourceType: "script" } },
  { files: ["**/*.js", "**/*.mjs"], languageOptions: { globals: everywhereNames }, rules: { "no-undef": "error" } },
  { files: ["public/**/*.js", "scripts/**/*.mjs", ...compareTools], languageOptions: { globals: screenNames } },
  { files: ["scripts/**/*.mjs"], languageOptions: { globals: namesOf("Buffer process") } },
  { files: ["public/sw.js"], languageOptions: { globals: namesOf("caches self") } },
  { files: ["test/**/*.mjs"], languageOptions: { globals: testNames } },
  { files: ["test/render/**/*.mjs"], languageOptions: { globals: { ...screenNames, ...renderNames, ...pageNames } } },
  ...Object.entries(placedNames).map(([file, names]) => ({ files: [`test/render/${file}.mjs`], languageOptions: { globals: namesOf(names) } })),
];
