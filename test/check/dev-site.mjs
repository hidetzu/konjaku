// 静的検査 — 試しの版（konjaku-dev）が、本番に触らないか
//
// 見るのは、設定（wrangler.dev.jsonc）と手順（.github/workflows/dev.yml）の字。Cloudflare には聞かない。
// 配る物の作り方は test/unit/build-dev.test.mjs が見る。
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT, ok, bad, head } from "./lib.mjs";
import { configProblems, readConfig } from "../../scripts/build-dev.mjs";

const read = (path) => readFileSync(join(ROOT, path), "utf8");
const report = (what, wrong) => (wrong.length ? bad(`${what}: ${wrong.join(" ／ ")}`) : ok(what));

head("試しの版");

{ // 設定。出すときも、同じ見張り（configProblems）が止める
  const config = readConfig(read("wrangler.dev.jsonc")), production = readConfig(read("wrangler.jsonc"));
  const wrong = configProblems(config).map((k) => `${k} が決めた形と違う`);
  if (config.name === production.name) wrong.push("名が本番と同じ");
  if (config.compatibility_date !== production.compatibility_date) wrong.push("compatibility_date が本番と違う");
  // 見張りの側が効いているか。本番の物を 1 つずつ入れて、どれも止まること
  const mixed = { name: production.name, d1_databases: production.d1_databases, triggers: production.triggers, vars: production.vars,
    main: production.main, assets: production.assets, env: { dev: {} }, routes: ["example.com/*"], build: { command: "true" } };
  for (const [key, value] of Object.entries(mixed)) {
    if (value === undefined) wrong.push(`本番の設定に ${key} が無い（この検査が何も見ていない）`);
    if (!configProblems({ ...config, [key]: value }).includes(key)) wrong.push(`${key} に本番の物を入れても止まらない`);
  }
  report(`試しの版の設定は、本番の名も D1 も cron も持たない（${Object.keys(mixed).length} 通り入れて、どれも止まる）`, wrong);
}

{ // 手順。鍵のある段で、枝のコードを動かさない
  const wrong = [], must = (condition, what) => { if (!condition) wrong.push(what); };
  const yml = read(".github/workflows/dev.yml").split("\n").filter((l) => !/^\s*#/.test(l)).join("\n");
  const [top, body] = yml.split(/^jobs:\n/m);
  const jobs = Object.fromEntries([...`${body}\n  end:\n`.matchAll(/^ {2}([\w-]+):\n([\s\S]*?)(?=^ {2}[\w-]+:\n)/gm)].map(([, id, text]) => [id, text]));
  const { pick = "", check = "", "deploy-dev": deploy = "" } = jobs;
  must(Object.keys(jobs).join() === "pick,check,deploy-dev", `段が 3 つでない: ${Object.keys(jobs)}`);
  must(/^on:\n {2}workflow_dispatch:\n/m.test(top) && !/^ {2}(push|pull_request\w*|schedule|workflow_run|repository_dispatch|issue_comment):/m.test(top), "人が押したとき以外にも動く");
  must(/^permissions:\n {2}contents: read\n/m.test(top) && !/permissions:/.test(body), "読むほかの権限を持つ");

  must(/RUN_REF: \$\{\{ github\.ref \}\}/.test(pick) && pick.includes('"$RUN_REF" != "refs/heads/main"'), "main 以外から動いても、最初に止まらない");
  must(pick.includes('git ls-remote --heads "$REPO_URL" "refs/heads/$BRANCH"'), "このリポジトリの枝かを確かめていない");
  must(/^ {4}needs: pick$/m.test(check) && /^ {4}needs: \[pick, check\]$/m.test(deploy), "前の段を待っていない");
  must(/^ {4}if: \$\{\{ github\.ref == 'refs\/heads\/main' \}\}$/m.test(deploy), "出す段が main に閉じていない");

  // 欄の字を run に直に埋めると、字がそのまま命令になる
  const uses = [...yml.matchAll(/^.*\$\{\{[^}]*inputs\.[^}]*\}\}.*$/gm)].map(([line]) => line.trim());
  must(uses.length === 1 && uses[0] === "BRANCH: ${{ inputs.branch }}", `欄の字を、環境変数のほかで使っている: ${uses.join(" ｜ ")}`);

  const refs = (job) => [...job.matchAll(/^ {10}ref: (.+)$/gm)].map(([, ref]) => ref).join();
  for (const [name, job] of Object.entries({ check, deploy }))
    must(refs(job) === "refs/heads/main,${{ needs.pick.outputs.sha }}" && /^ {10}path: branch$/m.test(job), `${name} の取り方が、main と、branch/ に置く枝の 2 つでない`);
  must(!/secrets\./.test(top + pick + check), "出す段のほかに、鍵を渡している");
  const steps = deploy.split(/^ {6}- /m).slice(1), withKey = steps.filter((s) => /secrets\./.test(s));
  must(withKey.length === 1 && steps.at(-1) === withKey[0], "鍵を渡すのが、最後の 1 手だけでない");
  must(!/working-directory|\bnpm\b|test\/|branch\/|cd /.test(deploy), "鍵のある段で、枝の中か、npm を動かしている");
  const commands = [...deploy.matchAll(/^ {8}run: (?!\|)(.+)$/gm)].map(([, command]) => command);
  must(commands.join("\n") === 'node scripts/build-dev.mjs --from=branch --sha="$SHA"\n'
    + 'npx --yes "wrangler@$WRANGLER_VERSION" deploy --config wrangler.dev.jsonc --name konjaku-dev', `鍵のある段の命令が違う: ${commands.join(" ｜ ")}`);
  must(/npm ci --ignore-scripts/.test(check) && !/npm (ci|i|install)(?! --ignore-scripts)/.test(check), "npm の部品が持つ命令を動かしている");
  // 版は check.yml の 1 か所。手順の中の取り出し方と同じ形で書いてあるか
  must(/^ {2}WRANGLER_VERSION: "\d+\.\d+\.\d+"$/m.test(read(".github/workflows/check.yml")), "check.yml から wrangler の版を取り出せない");
  report("試しの版の手順は main からだけ動き、鍵のある段で枝のコードを動かさない", wrong);
}
