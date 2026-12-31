// 住所検索の口の作り。
//   外へは 1 本も出ない。fetch を差し替えて、本番の口をそのまま動かす。
//
// ここが見る物: 1 検索 1 リクエスト、頼み直しの回数と上限、読めないときのわけと字、URL の組み立て、位置のおかしい候補
// ここが見ない物: 並び（検索の並びの検査が 42 語で見る）、相手が生きているか（本物に頼む検査が見る）、
//   前の検索の返事が遅れて届いたとき（画面の検査が見る）
//
// 実行: node test/repository-check.mjs
import { createOutsideReader } from "../public/infra/outside-reader.js";
import { loadScript, readOutsideWith } from "./unit/lib.mjs";

const { createGsiAddressSearch } = loadScript("infra/place/gsi-address-search.js").KonjakuGsiAddressSearch;
const { addressNote } = loadScript("text/words.js").KonjakuWords;

let failed = 0, count = 0;
const check = (name, actual, expected) => {
  const isSame = JSON.stringify(actual) === JSON.stringify(expected);
  count++; if (!isSame) failed++;
  console.log(isSame ? `  \x1b[32m✓\x1b[0m ${name}` : `  \x1b[31m✗\x1b[0m ${name}: ${JSON.stringify(actual)}（${JSON.stringify(expected)} のはず）`);
};

console.log("\x1b[1m住所検索の口（外へは出ない）\x1b[0m");

const place = (title, coordinates) => ({ properties: { title }, geometry: { coordinates } });
const reply = (body) => async () => ({ ok: true, status: 200, json: async () => body });
const fail = (error) => async () => { throw error; };
const failOnce = (then) => { let isFirst = true; return async () => { if (isFirst) { isFirst = false; throw new Error("boom"); } return then(); }; };
// 画面が出す物と、頼んだ回数
const search = async (fetch) => {
  const urls = [];
  const { searchAddress } = createGsiAddressSearch({ readOutside: readOutsideWith((url) => { urls.push(url); return fetch(); }) });
  const answer = await searchAddress("渋谷");
  return { urls, seen: [answer.state, answer.state === "ok" ? answer.value.map(({ title }) => title).join("、") : addressNote(answer), urls.length] };
};
const shibuya = place("東京都渋谷区", [139.7, 35.66]), timeout = Object.assign(new Error("timeout"), { name: "TimeoutError" });

// 頼む回数は地理院への約束。落ち続けても 2 回で止まる。1 回目だけ落とす形では、上限を増やしても気づけない
const TABLE = [
  ["読めたら、頼むのは 1 回", reply([shibuya]), ["ok", "東京都渋谷区", 1]],
  ["0 件なら「見つからない」。頼み直さない", reply([]), ["empty", "その名前では見つかりませんでした", 1]],
  ["1 回だけ落ちたら、もう 1 回頼む", failOnce(reply([shibuya])), ["ok", "東京都渋谷区", 2]],
  ["落ち続けたら、2 回で止まる", fail(new Error("boom")), ["unreachable", "通信できません", 2]],
  ["503 なら、2 回で止まり、番号を言う", async () => ({ ok: false, status: 503 }), ["unreachable", "サーバが 503 を返しました", 2]],
  ["時間切れは、頼み直さない", fail(timeout), ["unreachable", "時間切れ", 1]],
  ["200 でも一覧でなければ、「無い」と言わない", reply({ message: "ng" }), ["unreachable", "応答が一覧の形をしていません", 2]],
  ["位置の無い物・おかしい物は出さず、残りを出す", reply([place("無い"), place("外", [999, 35]), place("字", ["139", "35"]), null, shibuya]), ["ok", "東京都渋谷区", 1]],
  ["位置が全部おかしければ、「無い」と言わない", reply([place("無い"), place("外", [999, 35])]), ["unreachable", "応答が一覧の形をしていません", 1]],
];
for (const [name, fetch, expected] of TABLE) check(name, (await search(fetch)).seen, expected);

check("URL に、検索の字が入っている", (await search(reply([]))).urls.map((url) => new URL(url).searchParams.get("q")), ["渋谷"]);
let thrown = null;
try { createOutsideReader({ fetch: reply([]) }); } catch (error) { thrown = error.message; }
check("待つ時間を渡さなければ、作る時点で落ちる", thrown, "timeoutMs is required");

console.log(`\n${"─".repeat(52)}`);
if (failed) { console.log(`\x1b[31m${count} 件のうち ${failed} 件の問題\x1b[0m`); process.exit(1); }
console.log(`\x1b[32m問題なし（${count} 件）\x1b[0m`);
