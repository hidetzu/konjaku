// 名前とコメントの決まり（.claude/rules/javascript.md）と、使っていない変数を見る。
//   いまある違反は eslint-suppressions.json に、ファイルごとの数で控えてある。増えた分だけ落ちる。
//   減らしたときも、控えが古いと落ちる。npm run lint -- --prune-suppressions で、控えも減らす。
export default [
  { ignores: ["public/vendor/**", ".claude/worktrees/**"] },
  {
    files: ["**/*.js", "**/*.mjs"],
    languageOptions: { ecmaVersion: "latest" },
    rules: {
      "id-match": ["error", "^[$_A-Za-z0-9]+$", { properties: true, classFields: true, onlyDeclarations: false }],
      "no-unused-vars": "error",
      "no-warning-comments": ["error", { terms: ["⚠", "docs/adr"], location: "anywhere" }],
    },
  },
  // 画面と検査の .js は、<script> で読む形。直下の .js（Worker）だけがモジュール。
  { files: ["**/*.js"], languageOptions: { sourceType: "script" } },
  { files: ["*.js"], languageOptions: { sourceType: "module" } },
];
