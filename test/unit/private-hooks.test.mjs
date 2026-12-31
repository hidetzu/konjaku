// 公開してはいけない物を、commit と push の前に止める。決まりと、使い捨てのリポジトリでの動き。
//   偽の鍵は、流すときに組み立てる。そのまま書くと、GitHub が push を断り、道具が自分の行を拾う。
//   push はしない。git が push の前に渡す字を、道具に直に渡す。人の git の設定も読まない。

import { after, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createHomePath, findPrivateKinds, isSecretFile } from "../../scripts/private-rules.mjs";

const TOOL = new URL("../../scripts/private-hooks.mjs", import.meta.url).pathname;
const BODY = "a1B2".repeat(12), SLACK = ["xoxb", BODY].join("-"), SESSION = ["claude.ai", "code", `session_${BODY}`].join("/");
const HOME = ["", "home", "taro"].join("/");
const NONE = "0".repeat(40), OUTSIDE = "https://example.test/open/site.git";

const STOPS = {
  "Slack の鍵": [SLACK, ["xoxe", BODY].join("-"), ["xapp", BODY].join("-"), ["xoxc", BODY].join("-")],
  "Slack の送り先": [["https://hooks.slack", "com/services/T0/B0"].join("."), ["https://hooks.slack", "com/workflows/T0"].join(".")],
  "GitHub の鍵": [["ghp", BODY].join("_"), ["ghs", BODY].join("_"), ["github", "pat", BODY].join("_")],
  "AWS の鍵": [["AK", "IA"].join("") + "B2C3".repeat(4), ["aws_secret", "access_key = "].join("_") + BODY],
  "Google の鍵": [["AI", "za"].join("") + BODY, ["GOCSPX", BODY].join("-")],
  "AI の鍵": [["sk", "ant", BODY].join("-"), ["sk", "proj", BODY].join("-"), ["sk", BODY].join("-")],
  "npm の鍵": [["npm", BODY].join("_"), `//registry.example.test/:_auth=${["npm", BODY].join("_")}`],
  "GitLab の鍵": ["glpat", "gloas", "gldt", "glrt", "glrtr", "glcbt", "gljsrt", "glptt", "glft", "glimt", "glagent", "glwt", "glsoat", "glffct", "glhcat"].map((head) => [head, BODY].join("-")),
  "Stripe の鍵": ["sk_live", "sk_test", "rk_live", "rk_test", "sk_org_live", "whsec"].map((head) => [head, BODY].join("_")),
  "秘密鍵": ["", "RSA ", "OPENSSH ", "ENCRYPTED "].map((kind) => `-----BEGIN ${kind}${["PRIVATE", "KEY"].join(" ")}-----`),
  "名前から見て秘密の値": [["CLOUDFLARE_API", `TOKEN=${BODY}`].join("_"), ["DB", `PASSWORD: "${BODY}"`].join("_"), `"${["MAP_API", "KEY"].join("_")}": "${BODY}"`,
    [`const api`, `token = "${BODY}";`].join("_"), ["api", `Key: '${BODY}'`].join(""), ["pass", `word=${BODY}`].join(""), ["API", `TOKEN=${BODY.slice(0, 24)} (本番)`].join("_"),
    ["API", `TOKEN=${"abcdef0-".repeat(4)}`].join("_"), ["API", `TOKEN=${"a1b2".repeat(6)}.${BODY}`].join("_")],
  "作業セッションの URL": [`https://${SESSION}`],
  "手元のパス": [`${HOME}/work/x`, `cc -I${HOME}/x`, `file://${HOME}/x`, ["", "Users", "taro", "x"].join("/"), ["C:", "Users", "taro", "x"].join("\\"), ["~/.claude/projects/", "home", "taro-work"].join("-"),
    ...["太郎", "山田 太郎".replace(" ", "."), "ﾀﾛｳ", "佐々木", "ガク".normalize("NFD"), "名取"].flatMap((name) => [["", "home", name, "x"].join("/"), ["C:", "Users", name, "x"].join("\\")]), ["~/.claude/projects/", "home", "", "", "", "work"].join("-")],
};
for (const [kind, lines] of Object.entries(STOPS)) test(`止める: ${kind}`, () => {
  for (const line of lines) for (const text of [line, `前の字 ${line} 後の字`]) assert.deepEqual(findPrivateKinds(text), [kind], text.slice(0, 12));
});
test("通す: 鍵や手元のパスに似た、ふつうの字", () => {
  for (const line of ["const token = process.env.SLACK_TOKEN", "API_TOKEN: ${{ secrets.CLOUDFLARE_API_TOKEN }}", "SLACK_TOKEN=", "GITHUB_TOKEN=xxxx", "CSRF_TOKEN = readTokenFromSessionStorage()", "const RESET_PASSWORD = createTemporaryPassword2ForUser(user);", "const token = readBase64TokenFromSessionStorage(key)",
    "API_TOKEN=ここに-cloudflare-の鍵", `SLACK_TOKEN="your-slack-token-goes-here-please"`, "password: showPasswordFieldInTheDialog", "const tokenCount = 123456789012345678901234", "token: 123456789012345678901234567",
    "npm_config_registry=https://example.test", "npm_package_devDependencies_playwright", "glpat- で始まる", "sk_test_… と sk_live_…", "disk_test_" + BODY, ["pk", "live", BODY].join("_"), "whsec_", "hooks.slack.com は送り先",
    "xoxb- で始まる", "claude.ai/code/session_…", "/home/<名前>/…", "/home/名前/x", "/home/ユーザー名/x", "/Users/ユーザー/x", "C:\\Users\\利用者名\\x", "/home/…/x", "https://example.test/home/太郎/page", "/home/runner/work/konjaku", "https://example.test/home/taro/page", "./public/home/taro/x.js", "task-list-of-the-very-long-name-of-something-in-page",
    "-----BEGIN PUBLIC KEY-----", "sha512-" + BODY, ""]) assert.deepEqual(findPrivateKinds(line), [], line);
});
test("ふつうでない置き場のホームも、そのフォルダの名も見つける。似た名の別の人は当てない", () => {
  const pattern = createHomePath("/data/people/taro.y");
  assert.deepEqual(["/data/people/taro.y", "/data/people/taro.y/x", "-data-people-taro-y-work", "/data/people/taro.y2/x", "/data/people"].map((text) => pattern.test(text)), [true, true, true, false, false]);
  assert.deepEqual(["/root", "/"].map((home) => createHomePath(home).test("/root/x")), [false, false], "短すぎるホームでは、説明の字にも当たる");
});
test("秘密を書くファイルを、名で見分ける", () => {
  assert.deepEqual([".env", ".env.local", ".envrc", "a b/.env", "日本/.env.production", ".ENV"].filter((path) => !isSecretFile(path)), []);
  assert.deepEqual([".env.example", ".env.sample", "a/.env.template", ".env.local.example", "env.js", ".environment", "x.env.md"].filter(isSecretFile), []);
});

// ---- 使い捨てのリポジトリで

const folders = [];
after(() => folders.forEach((folder) => rmSync(folder, { recursive: true, force: true })));
const createRepository = () => {
  const top = mkdtempSync(join(tmpdir(), "konjaku-hooks-")), folder = join(top, "写し 1");
  folders.push(top); mkdirSync(folder);
  // 検査が hook の中から流れても、外のリポジトリの設定を引き継がない
  const env = { ...Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith("GIT_"))), HOME, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1",
    GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.test", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.test" };
  const git = (...args) => execFileSync("git", args, { cwd: folder, env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  const run = (args, input = "") => { const r = spawnSync(process.execPath, [TOOL, ...args], { cwd: folder, env, input, encoding: "utf8" }); return { code: r.status, said: r.stdout + r.stderr }; };
  const put = (file, content) => { mkdirSync(dirname(join(folder, file)), { recursive: true }); writeFileSync(join(folder, file), content); git("add", "-f", "--", file); };
  const commit = (message = "chore: x", ...options) => { git("commit", "-q", "--no-verify", "--allow-empty", "-m", message, ...options); return git("rev-parse", "HEAD"); };
  // git に hook を動かさせる。push は、送らずに、push の前の hook だけを git に動かさせる
  const start = (args, path = env.PATH) => { const r = spawnSync("git", args, { cwd: folder, env: { ...env, PATH: path }, encoding: "utf8" }); return { code: r.status, said: r.stderr }; };
  const tryCommit = (path) => start(["commit", "-qm", "chore: x"], path);
  const tryPush = (path, there = NONE) => { const list = join(top, "list"); writeFileSync(list, `refs/heads/trial ${git("rev-parse", "HEAD")} refs/heads/trial ${there}\n`); return start(["hook", "run", `--to-stdin=${list}`, "pre-push", "--", "origin", OUTSIDE], path); };
  git("init", "-q", "-b", "trial");
  return { folder, env, git, run, put, commit, tryCommit, tryPush, beforeCommit: () => run(["pre-commit"]),
    beforePush: ({ id = git("rev-parse", "HEAD"), there = NONE, url = OUTSIDE } = {}) => run(["pre-push", "origin", url], `refs/heads/trial ${id} refs/heads/trial ${there}\n`) };
};
const passes = (result, why) => assert.deepEqual([result.code, result.said], [0, ""], why);
// 止まり、場所と種類を言い、中身は言わない
const stops = (result, ...places) => {
  assert.equal(result.code, 1, result.said);
  for (const place of places) assert.ok(result.said.includes(place), `「${place}」と言わない: ${result.said}`);
  assert.ok(!result.said.includes(BODY.slice(0, 12)) && !result.said.includes("taro"), "見つけた中身を出している");
};

test("commit の前: 初めての commit から、足した行とファイルの名を見る", () => {
  const { put, beforeCommit } = createRepository();
  passes(beforeCommit(), "何も無い");
  put("a.txt", "ふつう\n"); passes(beforeCommit());
  put("日本 語.txt", `1\n2\n${SLACK}\n`); put("b/.env", ""); put(`${SLACK}.txt`, "x");
  stops(beforeCommit(), "日本 語.txt:3（Slack の鍵）", "b/.env（秘密を書くファイル）", "（名は伏せる）（ファイルの名に、Slack の鍵）");
});

test("commit の前: 消す・名を替える・となりを直すでは止めず、.env への名の替えと、画像と UTF-16 の中は見る", () => {
  const { put, git, commit, beforeCommit } = createRepository();
  put("old.txt", `${"行\n".repeat(20)}${SLACK}\n`); put("gone.txt", SLACK); put(".env", "x"); put("plain", "ふつう\n"); commit();
  git("rm", "-q", "gone.txt", ".env"); git("mv", "old.txt", "new name.txt"); passes(beforeCommit(), "消す、名を替える");
  put("new name.txt", `${"行\n".repeat(19)}直した\n${SLACK}\n`); passes(beforeCommit(), "前から在る行は、足した行でない");
  put("image.png", Buffer.from([0x89, 0x50, 0, 0xff, 0x0a, 0, 1])); passes(beforeCommit(), "ふつうの画像");
  commit();
  put("image.png", Buffer.concat([Buffer.from([0x89, 0, 0xff]), Buffer.from(`${HOME}/x`), Buffer.from([0])])); put("wide.txt", Buffer.from(SLACK, "utf16le")); put(".gitattributes", "*.txt -diff\n");
  git("mv", "plain", ".env.local");
  stops(beforeCommit(), "image.png:1（手元のパス）", "wide.txt:1（Slack の鍵）", ".env.local（秘密を書くファイル）");
});

test("日本語の名のホームも、git が動かす hook が、差分・名・文から見つける。UTF-8 でないファイルも見る", () => {
  const { put, git, run, commit, tryCommit, tryPush, ...direct } = createRepository(), isOn = run([]).code === 0;   // CI の git が古いときは、道具を直に動かす
  for (const file of ["private-hooks.mjs", "private-rules.mjs"]) put(`scripts/${file}`, readFileSync(join(dirname(TOOL), file)));
  const beforeCommit = isOn ? tryCommit : direct.beforeCommit, beforePush = ({ there }) => isOn ? tryPush(undefined, there) : direct.beforePush({ there });
  put("a.txt", "1\n"); let there = commit();
  const names = ["太郎", "佐々木", "ﾀﾛｳ", "ガク".normalize("NFD"), "山田.太郎"], paths = names.flatMap((name) => [["", "home", name, "x"].join("/"), ["C:", "Users", name, "x"].join("\\")]);
  put("a.txt", paths.map((path) => `前の字 ${path} 後の字\n`).join(""));
  const isAllFound = (result, head) => { stops(result, ...paths.map((_, i) => `${head}a.txt:${i + 1}（手元のパス）`)); assert.ok(!names.some((name) => result.said.includes(name)), "見つけた中身を出している"); };
  isAllFound(beforeCommit(), ""); const id = commit(); isAllFound(beforePush({ there }), `${id.slice(0, 8)} `);
  put("a.txt", "1\n"); there = commit();
  const path = ["", "home", "太郎", "x"].join("/");
  git("config", "i18n.logOutputEncoding", "Shift_JIS"); const said = commit("chore: x", "-m", path); stops(beforePush({ there }), `${said.slice(0, 8)} のコミット文 3 行目（手元のパス）`);
  put(`a${["C:", "Users", "太郎", "x"].join("\\")}`, "1\n"); stops(beforeCommit(), "（名は伏せる）（ファイルの名に、手元のパス）"); commit();
  // 崩れた並びのとなりの鍵と、Shift_JIS の半角カナの名
  put("sjis.txt", Buffer.concat([Buffer.from([0x91, 0xbe, 0xe3, 0x81]), Buffer.from(SLACK), Buffer.from([0xe3]), Buffer.from("\n/home/"), Buffer.from([0xc0, 0xdb, 0xb3]), Buffer.from("/x\n")]));
  stops(beforeCommit(), "sjis.txt:1（Slack の鍵）", "sjis.txt:2（手元のパス）");
  put("sjis.txt", ["", "home", "名前", "x"].join("/")); passes(beforeCommit(), "説明の例の名");
});

test("commit の前: 差分の見出しに似た行のあとも、人の差分の設定の下でも、見落とさない", () => {
  const { put, git, commit, beforeCommit } = createRepository();
  put("a.txt", "1\n"); commit();
  for (const [name, value] of [["diff.noprefix", "true"], ["diff.external", "true"], ["color.ui", "always"], ["diff.context", "9"]]) git("config", name, value);
  put("a.txt", `1\n++ b/x\n@@ -1 +1 @@\ndiff --git a/x b/x\n${SLACK}`);
  stops(beforeCommit(), "a.txt:5（Slack の鍵）");
});

test("マージ: 相手の枝に在る行では止めず、手で足した行では止める。commit の前も、push の前も", () => {
  const { folder, put, git, commit, beforeCommit, beforePush } = createRepository();
  put("a.txt", "1\n"); const base = commit();
  git("checkout", "-q", "-b", "theirs"); put("a.txt", `相手\n${HOME}/x\n`); put("theirs.txt", `${HOME}/x\n`); const theirs = commit();
  git("checkout", "-q", "trial"); put("a.txt", "こちら\n"); commit();
  assert.throws(() => git("merge", "-q", "--no-edit", "theirs"));   // ぶつかる
  put("a.txt", `両方\n${HOME}/x\n`); passes(beforeCommit(), "相手の行だけ");
  put("a.txt", `両方\n${HOME}/x\n${SLACK}\n`); stops(beforeCommit(), "a.txt:3（Slack の鍵）");
  const merge = commit(); assert.ok(existsSync(join(folder, "theirs.txt")));
  git("update-ref", "refs/remotes/origin/theirs", theirs); git("update-ref", "refs/remotes/origin/base", base); git("remote", "add", "origin", OUTSIDE);
  const result = beforePush({ id: merge });
  stops(result, `${merge.slice(0, 8)} a.txt:3（Slack の鍵）`); assert.ok(!result.said.includes("手元のパス"), "もう外に出ている行で止めている");
});

test("push の前: 初めてなら全部、2 回目はまだ出ていない commit だけを、中身・名・文まで見る", () => {
  const { put, git, commit, beforePush } = createRepository();
  put("a.txt", SLACK); const first = commit();
  put("a.txt", "消した\n"); const second = commit();
  stops(beforePush(), `${first.slice(0, 8)} a.txt:1（Slack の鍵）`);   // あとで消しても、途中の commit は出ていく
  passes(beforePush({ there: first }), "送り先に在る物は、もう見ない");
  put(".env", "x"); const third = commit("chore: x", "-m", `後の行\nhttps://${SESSION}`);
  stops(beforePush({ there: second }), `${third.slice(0, 8)} .env（秘密を書くファイル）`, `${third.slice(0, 8)} のコミット文 4 行目（作業セッションの URL）`);
  passes(beforePush({ id: NONE, there: third }), "枝を消す");
  git("tag", "-a", "v1", "-m", `${HOME}/x`, first);
  stops(beforePush({ id: git("rev-parse", "v1"), there: first }), "の tag の文 6 行目（手元のパス）");
});

test("push の前: ほかの写しから取った控えを、もう外に出た物と取り違えない", () => {
  const { put, git, commit, beforePush } = createRepository();
  put("a.txt", SLACK); const first = commit();
  git("update-ref", "refs/remotes/origin/trial", first);
  git("remote", "add", "origin", "../ほかの写し"); stops(beforePush(), "a.txt:1（Slack の鍵）");
  git("remote", "set-url", "origin", "git@example.test:open/site"); passes(beforePush(), "同じ送り先（書き方だけ違う）");
});

test("調べられないときは、通さずに、わけを言う", () => {
  const { folder, git, put, commit, run, beforeCommit, beforePush } = createRepository();
  put("a.txt", "1\n"); commit();
  for (const result of [run(["pre-push", "origin", OUTSIDE], "読めない字\n"), beforePush({ id: "1".repeat(40) })]) {
    assert.equal(result.code, 1); assert.match(result.said, /調べられませんでした。push を止めました。\n {2}わけ: \S/);
  }
  put("b.txt", "2\n"); commit(); writeFileSync(join(folder, "b.txt"), "3\n");   // 手元のファイルが同じだと、git はそちらを読む
  const blob = git("rev-parse", "HEAD:b.txt"); rmSync(join(folder, ".git/objects", blob.slice(0, 2), blob.slice(2)));   // 中身だけが読めない
  const unread = beforePush(); assert.equal(unread.code, 1); assert.match(unread.said, /調べられませんでした/);
  writeFileSync(join(folder, ".git/index"), "壊れた");
  const broken = beforeCommit();
  assert.equal(broken.code, 1); assert.match(broken.said, /調べられませんでした。commit を止めました。\n {2}わけ: \S/);
});

test("とても大きい差分でも、終わりまで見る", () => {
  const { put, beforeCommit } = createRepository();
  put("big.json", `${"0123456789,".repeat(3e6)}\n${"行\n".repeat(3e5)}${SLACK}`);
  stops(beforeCommit(), "big.json:300002（Slack の鍵）");
});

test("有効にする: 2 回打っても同じ形。人の hook も残り、やめると元に戻る。使えない git では、何も変えずに失敗にする", () => {
  const { folder, env, git, run, put, tryCommit, tryPush } = createRepository(), config = () => readFileSync(join(folder, ".git/config"), "utf8"), before = config();
  const own = join(folder, ".git/hooks/pre-commit"); mkdirSync(dirname(own), { recursive: true }); writeFileSync(own, "#!/bin/sh\necho 人の hook >&2\n", { mode: 0o755 });
  const first = run([]);
  if (first.code !== 0) {   // CI の git が古いとき。黙って飛ばさず、失敗の形を見る
    assert.match(first.said, /使えません/); assert.equal(config(), before); return;
  }
  const once = config(); run(["on"]); assert.equal(config(), once);
  git("config", "hook.konjaku-private-commit.command", "exit 1"); git("config", "hook.konjaku-private-push.command", "exit 1");   // 前の形で有効にした写し
  run([]); assert.equal(config(), once, "打ち直しても、新しい形にならない");
  assert.ok(!once.includes("hooksPath"));
  const missing = "この枝には見張りの道具が在りません。調べずに通します\n";   // 道具の無い枝
  put("a.txt", "1\n"); assert.deepEqual([tryCommit(), tryPush()], [{ code: 0, said: `${missing}人の hook\n` }, { code: 0, said: missing }]);
  // 道具が在るのに動かない。通さない
  const isStopped = (why, path) => { for (const result of [tryCommit(path), tryPush(path)]) { assert.notEqual(result.code, 0, why); assert.ok(result.said && !result.said.includes(missing), why); } };
  const tool = join(folder, "scripts/private-hooks.mjs"); mkdirSync(dirname(tool)); symlinkSync("nowhere.mjs", tool); put("a.txt", "2\n"); isStopped("リンク切れ"); rmSync(tool);
  put("scripts/private-hooks.mjs", readFileSync(TOOL)); isStopped("決まりのファイルが無い");
  put("scripts/private-rules.mjs", readFileSync(join(dirname(TOOL), "private-rules.mjs")));
  const bare = join(folder, "../bare"); mkdirSync(bare); symlinkSync(execFileSync("sh", ["-c", "command -v git"], { encoding: "utf8" }).trim(), join(bare, "git")); isStopped("node が無い", bare);
  assert.deepEqual(tryCommit(), { code: 0, said: "人の hook\n" });
  passes(tryPush());
  put("a.txt", SLACK); stops(tryCommit(), "a.txt:1（Slack の鍵）");
  git("config", "hook.own.event", "post-commit"); git("config", "hook.own.command", "true"); run(["off"]); run(["off"]);
  assert.deepEqual([git("config", "--local", "--get-regexp", "^hook\\."), tryCommit().code], ["hook.own.event post-commit\nhook.own.command true", 0]);

  const bin = join(folder, "../bin"), real = execFileSync("sh", ["-c", "command -v git"], { encoding: "utf8" }).trim(), kept = config(); mkdirSync(bin);
  writeFileSync(join(bin, "git"), `#!/bin/sh\nfor word; do [ "$word" = hook ] && exit 129; done\nexec '${real}' "$@"\n`, { mode: 0o755 });
  const old = spawnSync(process.execPath, [TOOL], { cwd: folder, env: { ...env, PATH: `${bin}:${env.PATH}` }, encoding: "utf8" });
  assert.equal(old.status, 1); assert.match(old.stderr, /では使えません/); assert.equal(config(), kept);
});
