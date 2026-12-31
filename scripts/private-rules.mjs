// 公開してはいけない物の決まり。commit と push の前に止める所と、すり抜けた物を見つける検査が、ここだけを読む。
//   当たったら、種類の名だけを返す。中身は返さない（端末やログに残さないため）。
//   ここに例を書くときは、鍵の形をそのまま書かない。GitHub が push を断り、検査も自分の行を拾う。

import { homedir } from "node:os";

const SECRETS = [
  ["Slack の鍵", /(?:xox[abeprs]|xapp)-[A-Za-z0-9]{8}/],
  ["Slack の送り先", /hooks\.slack\.com\/(?:services|workflows|triggers)\/[A-Za-z0-9]/],
  ["GitHub の鍵", /gh[opsur]_[A-Za-z0-9]{36}|github_pat_[A-Za-z0-9_]{40}/],
  ["AWS の鍵", /(?:AKIA|ASIA)[0-9A-Z]{16}|(?:aws_secret_access_key|AWS_SECRET_ACCESS_KEY)["']?\s*[=:]\s*["']?[A-Za-z0-9+/]{40}/],
  ["Google の鍵", /AIza[0-9A-Za-z_-]{35}|GOCSPX-[0-9A-Za-z_-]{20}/],
  ["AI の鍵", /sk-(?:ant|proj|svcacct)-[A-Za-z0-9_-]{20}|\bsk-[A-Za-z0-9]{40}/],
  ["秘密鍵", /-----BEGIN (?:[A-Z]+ )*PRIVATE KEY(?: BLOCK)?-----/],
  ["名前から見て秘密の値", /[A-Z0-9]_?(?:TOKEN|SECRET|PASSWORD|API_KEY|PRIVATE_KEY)["']?\s*[=:]\s*["']?[A-Za-z0-9_+/-]{24}/],
];

/** AI の作業セッションの URL。番号の続いた物だけ。説明の「session_…」は当たらない。 */
export const SESSION_URL = /claude\.ai\/code\/session_[A-Za-z0-9]{8}/;

// だれの手元でもない名。CI の機械と、説明の例。
const NOBODY = "(?:runner|user|username|you|name|example)";
const escapePattern = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/**
 * 手元のパス。ホームの下の道筋と、AI の道具がホームから作るフォルダの名（区切りが「-」になる）。
 * @param {string} home  この端末のホーム。ふつうの置き場（/home や /Users の下）でなくても見つけるため
 */
export const createHomePath = (home) => {
  const shapes = [
    `(?:(?<![\\w.~-])|(?<=\\s-[A-Z]))/(?:home|Users)/(?!${NOBODY}/)[A-Za-z0-9_.-]+/`,
    `[A-Za-z]:(?:\\\\{1,2}|/)Users(?:\\\\{1,2}|/)(?!${NOBODY}[\\\\/])[A-Za-z0-9_.-]+[\\\\/]`,
    `\\.claude/projects/-(?:home|Users)-(?!${NOBODY}-)[A-Za-z0-9]`,
  ];
  // 「/」や「/root」は、説明の字にも出る。2 段より深いときだけ、終わりの「/」が無くても見る
  if (/^\/[^/]+\/[^/]+/.test(home) && !new RegExp(`/${NOBODY}$`).test(home))
    shapes.push(`${escapePattern(home)}(?![A-Za-z0-9_])`, `${escapePattern(home.replace(/[/.]/g, "-"))}(?![A-Za-z0-9_])`);
  return new RegExp(shapes.join("|"));
};
export const HOME_PATH = createHomePath(homedir());

const RULES = [...SECRETS, ["作業セッションの URL", SESSION_URL], ["手元のパス", HOME_PATH]];

/** 1 行に在る、公開してはいけない物の種類。無ければ空の並び。 */
export const findPrivateKinds = (line) => RULES.filter(([, pattern]) => pattern.test(line)).map(([kind]) => kind);

/** 秘密を書くファイルか。.env.example のような見本は通す。 */
export const isSecretFile = (path) => {
  const name = path.slice(path.lastIndexOf("/") + 1);
  return /^\.envrc$/i.test(name) || (/^\.env(?:\.|$)/i.test(name) && !/\.(?:example|sample|template)$/i.test(name));
};
