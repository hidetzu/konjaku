// 公開してはいけない物を、commit と push の前に止める。
//
//   npm run hooks          このリポジトリで有効にする。何回打っても同じ
//   npm run hooks -- off   やめる
//
// 有効にすると、git の設定に hook が 2 つ足る（使えるのは、hook を設定に書ける git だけ）。人が持っているほかの hook は、そのまま動く。
//   commit の前: 足した行と、ファイルの名
//   push の前:   まだ外に出ていない commit の、足した行・ファイルの名・文。--no-verify で作った commit も、ここで見る
// 調べられなかったときは、通さずに、わけを言う。見つけた中身は出さない。

import { execFileSync, spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { findPrivateKinds, isSecretFile } from "./private-rules.mjs";

const HOOKS = { "pre-commit": "konjaku-private-commit", "pre-push": "konjaku-private-push" };
const SHOWN = 20;

// 置き換えの控え（refs/replace）があると、送る物と違う中身を読んでしまう
const env = { ...process.env, GIT_NO_REPLACE_OBJECTS: "1" };
const git = (args, options = {}) => execFileSync("git", args, { encoding: "utf8", env, maxBuffer: 2 ** 28, stdio: ["pipe", "pipe", "pipe"], ...options });
const tryGit = (args) => { try { return git(args).trim(); } catch { return null; } };

// ---- git の出した差分を読む

// 1 行ずつ渡す。全部を一度に持たない（とても大きい差分のため）。1 バイトを 1 字にして読むので、画像でも崩れない。
async function readLines(args, input, onLine) {
  const child = spawn("git", args, { env, stdio: ["pipe", "pipe", "pipe"] });
  let rest = "", complaint = "";
  child.stdout.setEncoding("latin1").on("data", (chunk) => {
    const lines = chunk.split("\n");
    lines[0] = rest + lines[0];
    rest = lines.pop();
    for (const line of lines) onLine(line);
  });
  child.stderr.setEncoding("utf8").on("data", (chunk) => { complaint += chunk; });
  child.stdin.on("error", () => {});   // 読み終える前に git が止まったとき。わけは下で言う
  child.stdin.end(input);
  const code = await new Promise((resolve, reject) => { child.on("error", reject).on("close", resolve); });
  if (code !== 0) throw new Error(complaint.trim() || `git が ${code} で終わった`);
  if (rest) onLine(rest);
}

const toText = (bytes) => Buffer.from(bytes, "latin1").toString("utf8");

// 差分の 1 行（1 バイト 1 字）に在る物の種類。2 バイトで書く字（UTF-16）は、間の 0 を抜くと読める。
//   日本語の名は、字に戻さないと当たらない。UTF-8 でないファイルのために、戻す前の形も見る。
const findKindsInBytes = (bytes) => {
  const packed = bytes.replaceAll("\0", ""), kinds = findPrivateKinds(packed);
  return /[^\0-\x7f]/.test(packed) ? [...new Set([...kinds, ...findPrivateKinds(toText(packed))])] : kinds;
};

// 差分から、足した行だけを拾う。hunk の行数を数えて読むので、足した行が差分の見出しに似ていても、取り違えない。
//   マージの差分は、親の数だけ印が並ぶ。どの親にも無い行だけを、足した行とする（親に在る行は、その commit の側で見る）。
const createDiffReader = (onAdded) => {
  let commit = "", file = "", line = 0, left = [], newLeft = 0;
  return (text) => {
    if (newLeft > 0 || left.some((count) => count > 0)) {
      if (text.startsWith("\\")) return;   // 「終わりに改行が無い」の印
      const marks = text.slice(0, left.length), isRemoved = marks.includes("-");
      left = left.map((count, i) => count - (marks[i] === (isRemoved ? "-" : " ") ? 1 : 0));
      if (isRemoved) return;
      newLeft--;
      if (!marks.includes(" ")) onAdded({ commit, file, line, text: text.slice(left.length) });
      line++;
      return;
    }
    const hunk = /^(@@+) (.+?) \+(\d+)(?:,(\d+))? @@/.exec(text);
    if (hunk) {
      left = hunk[2].split(" ").map((range) => Number(range.split(",")[1] ?? 1));
      if (left.length !== hunk[1].length - 1) throw new Error("差分の形が読めない");
      line = Number(hunk[3]); newLeft = Number(hunk[4] ?? 1);
    } else if (text.startsWith("+++ ")) file = toText(text.slice(4).replace(/\t$/, "").replace(/^("?)b\//, "$1"));
    else if (/^[0-9a-f]{40,64}$/.test(text)) commit = text;
  };
};

// 人の設定に左右されない低い段の命令に、読み方を決めて渡す。--text は、画像や「差分を出さない」と決めたファイルも見るため。
const PATCH = ["-r", "-p", "-U0", "-M", "--text", "--no-ext-diff", "--no-textconv", "--no-color", "--no-relative", "--default-prefix", "--full-index"];
const NAMES = ["-r", "--raw", "-z", "--no-renames", "--no-relative"];
const plain = ["-c", "core.quotePath=false"];

// --raw -z の並びから、消していないファイルの名を拾う。[{ commit, file }]
const readNames = (raw) => {
  const names = [];
  let commit = "", isKept = null;
  for (const part of raw.split("\0")) {
    if (isKept !== null) { if (isKept) names.push({ commit, file: part }); isKept = null; }
    else if (part.startsWith(":")) isKept = !/ D+$/.test(part);
    else if (part) commit = part.trim();
  }
  return names;
};

// ---- 見つけた所

const createReport = () => {
  const found = new Set();
  // 名そのものに鍵が入っていることも在る。そのときは名を出さない。端末を操る字も、出さない
  const nameOf = (file) => findPrivateKinds(file).length ? "（名は伏せる）" : file.replace(/\p{Cc}/gu, "?");
  const placeOf = (commit, file) => `${commit ? `${commit.slice(0, 8)} ` : ""}${nameOf(file)}`;
  return {
    found,
    addLine: ({ commit, file, line, text }) => {
      for (const kind of findKindsInBytes(text)) found.add(`${placeOf(commit, file)}:${line}（${kind}）`);
    },
    addName: ({ commit, file }) => {
      if (isSecretFile(file)) found.add(`${placeOf(commit, file)}（秘密を書くファイル）`);
      for (const kind of findPrivateKinds(file)) found.add(`${placeOf(commit, file)}（ファイルの名に、${kind}）`);
    },
    addMessage: (label, message) => message.split("\n").forEach((text, i) => {
      for (const kind of findPrivateKinds(text)) found.add(`${label} ${i + 1} 行目（${kind}）`);
    }),
  };
};

// ---- commit の前

async function checkCommit(report) {
  // マージの途中なら、どの親にも無い行だけを見る。相手の枝に在る行で止めない
  const mergeFile = git(["rev-parse", "--git-path", "MERGE_HEAD"]).trim();
  const head = tryGit(["rev-parse", "--verify", "-q", "HEAD^{commit}"]) ?? git(["hash-object", "-t", "tree", "--stdin"], { input: "" }).trim();
  const parents = [head, ...(existsSync(mergeFile) ? readFileSync(mergeFile, "utf8").trim().split("\n") : [])];

  let lines = null, names = null;
  for (const parent of parents) {
    const addedLines = new Map();
    await readLines([...plain, "diff-index", "--cached", ...PATCH, parent, "--"], "", createDiffReader((added) => {
      const key = `${added.line}:${added.file}`;
      // 当たらない行は持たない
      if ((!lines || lines.has(key)) && findKindsInBytes(added.text).length) addedLines.set(key, added);
    }));
    lines = addedLines;
    const changed = readNames(git(["diff-index", "--cached", ...NAMES, parent, "--"])), known = names && new Set(names.map(({ file }) => file));
    names = known ? changed.filter(({ file }) => known.has(file)) : changed;
  }
  for (const added of lines.values()) report.addLine(added);
  names.forEach(report.addName);
}

// ---- push の前

// 同じ送り先か。ssh と https、終わりの .git の違いは見ない
const normalizeUrl = (url) => url.replace(/^[a-z+]+:\/\//i, "").replace(/^[^@/]+@/, "").replace(/^([^/:]+):(?!\d+\/)/, "$1/").replace(/\/+$/, "").replace(/\.git$/, "").toLowerCase();

// v0.1.0。ここまでの履歴は、とうに公開したので見ない。送り先の控えが無い写しからの push で、古い履歴を全部読まないため。
const LONG_PUBLIC = "aee67c22d94598da17e80b624169dd42efc5b149";

// もう外に出ている commit。送り先が持っていると分かる物だけ。
//   ほかの写しから取ってきただけの控え（refs/remotes）は、外に出たとは限らないので、送り先と同じ所から取った物だけを使う。
const findPublished = (url, remoteIds) => {
  const names = (tryGit(["remote"]) ?? "").split("\n").filter(Boolean).filter((name) => {
    const from = tryGit(["remote", "get-url", name]);
    return from !== null && normalizeUrl(from) === normalizeUrl(url);
  });
  const tips = names.flatMap((name) => git(["for-each-ref", "--format=%(objectname)", `refs/remotes/${name}/`]).split("\n").filter(Boolean));
  return [...new Set([...tips, ...remoteIds, LONG_PUBLIC])].filter((id) => tryGit(["cat-file", "-e", `${id}^{commit}`]) !== null);
};

async function checkPush(report, url, refs) {
  const isNothing = (id) => /^0+$/.test(id);
  const rows = refs.split("\n").filter(Boolean).map((row) => row.split(" "));
  if (!url || rows.some((row) => row.length !== 4 || !/^[0-9a-f]{40,64}$/.test(row[1]) || !/^[0-9a-f]{40,64}$/.test(row[3]))) throw new Error("git から渡された、送る枝の一覧が読めない");
  const sending = [...new Set(rows.map(([, id]) => id).filter((id) => !isNothing(id)))];   // 枝を消すだけの行は、送る物が無い
  if (!sending.length) return;

  // 名の付いた印（tag）は、それ自身も文を持つ。中が印のことも在る
  for (const id of sending) for (let target = id; git(["cat-file", "-t", target]).trim() === "tag";) {
    const body = git(["cat-file", "tag", target]);
    report.addMessage(`${target.slice(0, 8)} の tag の文`, body);
    target = /^object ([0-9a-f]+)$/m.exec(body)[1];
  }
  for (const id of sending) if (tryGit(["rev-parse", "--verify", "-q", `${id}^{commit}`]) === null) throw new Error("commit でない物を送ろうとしている");

  const published = findPublished(url, rows.map(([, , , id]) => id).filter((id) => !isNothing(id)));
  const range = `${[...sending, ...published.map((id) => `^${id}`)].join("\n")}\n`;
  const commits = git(["rev-list", "--stdin"], { input: range });
  if (!commits) return;

  // -c は、マージの commit では、どの親とも違う所だけを出す
  await readLines([...plain, "diff-tree", "--stdin", "--root", "-c", ...PATCH], commits, createDiffReader(report.addLine));
  readNames(git(["diff-tree", "--stdin", "--root", "-c", ...NAMES], { input: commits })).forEach(report.addName);
  for (const part of git(["rev-list", "--stdin", "--no-commit-header", "--encoding=UTF-8", "--format=%H%n%B%x00"], { input: range }).split("\0")) {
    const [commit, ...message] = part.trimStart().split("\n");
    if (commit) report.addMessage(`${commit.slice(0, 8)} のコミット文`, message.join("\n"));
  }
}

async function check(event, url) {
  const report = createReport(), action = event === "pre-commit" ? "commit" : "push";
  try {
    if (event === "pre-commit") await checkCommit(report);
    else await checkPush(report, url, readFileSync(0, "utf8"));
  } catch (error) {
    // git の言うことに、見つけた中身が混ざっていることも在る
    const reason = String(error.stderr || error.message).trim().split("\n").at(-1);
    console.error(`公開してはいけない物が無いかを、調べられませんでした。${action} を止めました。\n  わけ: ${findPrivateKinds(reason).length ? "（伏せる）" : reason}`);
    return 1;
  }
  const places = [...report.found];
  if (!places.length) return 0;
  console.error([`公開してはいけない物が見つかりました。${action} を止めました。`, ...places.slice(0, SHOWN).map((place) => `  ${place}`),
    ...(places.length > SHOWN ? [`  ほか ${places.length - SHOWN} か所`] : []),
    "本物の鍵なら、消すだけでなく、発行元で無効にしてください。"].join("\n"));
  return 1;
}

// ---- 有効にする、やめる

const SELF = "scripts/private-hooks.mjs";
// このファイルの無い古い枝では、1 行言って通す。止めると、確かめを飛ばして commit する癖が付くため。
//   在るのに動かないとき（リンク切れ、読めない、node が無い）は node の失敗になり、止まる。
const commandOf = (event) => `[ -e ${SELF} ] || [ -L ${SELF} ] || { echo 'この枝には見張りの道具が在りません。調べずに通します' >&2; exit 0; }; node ${SELF} ${event}`;

function turnOn() {
  // 書く前に、この git が設定の hook を読むかを、1 回だけの設定で確かめる
  const isUsable = Object.entries(HOOKS).every(([event, name]) =>
    (tryGit(["-c", `hook.${name}.event=${event}`, "-c", `hook.${name}.command=true`, "hook", "list", event]) ?? "").split("\n").includes(name));
  if (!isUsable) { console.error(`この git（${tryGit(["--version"]) ?? "版が分からない"}）では使えません。hook を設定に書ける、新しい git が要ります。何も変えていません。`); return 1; }
  for (const [event, name] of Object.entries(HOOKS)) {
    git(["config", "--local", "--replace-all", `hook.${name}.event`, event]);
    git(["config", "--local", "--replace-all", `hook.${name}.command`, commandOf(event)]);
  }
  console.log("有効にしました。このリポジトリの commit と push の前に、公開してはいけない物を調べます。やめるときは npm run hooks -- off");
  return 0;
}
function turnOff() {
  for (const name of Object.values(HOOKS)) if (tryGit(["config", "--local", "--get-regexp", `^hook\\.${name}\\.`])) git(["config", "--local", "--remove-section", `hook.${name}`]);
  console.log("やめました。commit と push の前には、もう調べません。");
  return 0;
}

const [mode = "on", , url] = process.argv.slice(2);
if (Object.hasOwn(HOOKS, mode)) process.exitCode = await check(mode, url);
else if (mode === "on") process.exitCode = turnOn();
else if (mode === "off") process.exitCode = turnOff();
else { console.error(`知らない引数です: ${mode}（on か off）`); process.exitCode = 1; }
