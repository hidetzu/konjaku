// 文書の置き場は、検査の中ではここだけに書く。検査が読む道も、落ちたときの字も、ここから取る。
//
// ほかの所（コメント、決まり、道具の案内）は、呼び名で指す。

const doc = (label, path) => Object.freeze({ label, path });
export const DOC = Object.freeze({
  guide: doc("作業の決まり", "CLAUDE.md"),
  spec: doc("仕様", "docs/SPEC.md"),
  workflow: doc("進め方の決まり", ".claude/rules/workflow.md"),
  claims: doc("言うことと言葉", ".claude/rules/claims.md"),
  code: doc("コードの決まり", ".claude/rules/code.md"),
  css: doc("CSS の決まり", ".claude/rules/css.md"),
  testing: doc("検査の決まり", ".claude/rules/testing.md"),
  licenses: doc("権利の表", "LICENSES.md"),
  notices: doc("部品の条文", "THIRD_PARTY_NOTICES.md"),
  trademarks: doc("名前の決まり", "TRADEMARKS.md"),
  security: doc("安全の説明", "SECURITY.md"),
  contributing: doc("参加の手引き", "CONTRIBUTING.md"),
  readme: doc("README", "README.md"),
});
export const ALL = Object.values(DOC);
/** もう無い文書の名。前の名で書いた所も、文書の道の検査が拾う */
export const RETIRED = ["evidence.md", "words.md", "domain.md", "javascript.md", "components.md", "owner-decisions.md"];
/** 道を呼び名にする。文書でなければ、そのまま返す */
export const nameOf = (path) => ALL.find((d) => d.path === path)?.label ?? path;

/** 名で呼ぶ手順。消すときは、名を書いた所も直す */
export const SKILLS = ["change-review", "dispatch", "issue-claim", "pr-handoff", "tidy-docs", "ui-ux-review", "verify"];
export const skillPath = (name) => `.claude/skills/${name}/SKILL.md`;
