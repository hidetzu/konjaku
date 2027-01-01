// 文書の置き場は、検査の中ではここだけに書く。検査が読む道も、落ちたときの字も、ここから取る。
//
// ほかの所（コメント、決まり、道具の案内）は、呼び名で指す。呼び名が 1 つでも、文書がいくつかに分かれていることが在る。

const doc = (label, path) => Object.freeze({ label, path });
export const DOC = Object.freeze({
  guide: doc("作業の決まり", "CLAUDE.md"),
  spec: doc("仕様", "docs/SPEC.md"),
  git: doc("進め方の決まり", ".claude/rules/git.md"),
  ownerDecisions: doc("進め方の決まり", ".claude/rules/owner-decisions.md"),
  roles: doc("進め方の決まり", ".claude/rules/roles.md"),
  evidence: doc("言うことと言葉", ".claude/rules/evidence.md"),
  words: doc("言うことと言葉", ".claude/rules/words.md"),
  domain: doc("コードの決まり", ".claude/rules/domain.md"),
  javascript: doc("コードの決まり", ".claude/rules/javascript.md"),
  components: doc("コードの決まり", ".claude/rules/components.md"),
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
/** 道を呼び名にする。文書でなければ、そのまま返す */
export const nameOf = (path) => ALL.find((d) => d.path === path)?.label ?? path;

/** 名で呼ぶ手順。消すときは、名を書いた所も直す */
export const SKILLS = ["change-review", "dispatch", "issue-claim", "pr-handoff", "tidy-docs", "ui-ux-review", "verify"];
export const skillPath = (name) => `.claude/skills/${name}/SKILL.md`;
