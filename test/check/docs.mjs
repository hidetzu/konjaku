// 静的検査 — 文書と数（⚠ **文書が言っていることと、⚠ 配っている現物が合うか**）
//
// ⚠ **`test/check.mjs` から逐語で移しただけ**（2026-08-24。hidetzu/konjaku#232 の 5 本目）。
//   ⚠ **1 文字も変えていない。**⚠ **主張を強くも弱くもしていない。**
//
// ⚠ **元は「9. 画面の言葉」の中にあった。**⚠ **画面の言葉の話ではない。**
//   ⚠ 1773 行・43 件を読んだところ、⚠ **4 つに分かれていた**（2026-08-24）:
//     1〜25 件   ⚠ 画面の言葉・1 か所か（⚠ 節の名前どおり）
//     26〜34 件  ⚠ **文書と数** ← ここ
//     36〜42 件  ⚠ CI と実描画の回し方（⚠ hidetzu/konjaku#236 で `deliver.mjs` へ）
//     35 件目    版の名乗り（⚠ 言葉の側に残す）
//
// ⚠ **ここが守っているもの**:
//     SPEC に件数・寸法を書いていない   ⚠ **数は走らせて数える**（書き戻すと落ちる）
//     文書が長くなりすぎていない         ⚠ 人が読める量に収める（上限を変えるのは Owner だけ）
//     文書が挙げるファイルが実在する     ⚠ 無いものを指すと、読んだ人が迷う
//     住所検索の口は 1 か所              ⚠ **性質は「1 か所か」寄り。**⚠ 下を見る
//     fixture が 42 語・取得日が分かる   ⚠ 控えがいつのものか言えること
//     SPEC の数字が現物と合っている      ⚠ 文書は誰も実行しないので、ずれても気づかない
//
// ⚠ **「住所検索の口は 1 か所」だけ、⚠ 性質が違う**（⚠ 本当は「1 か所か」の主題）。
//   ⚠ **`26〜34` の真ん中に挟まっており、⚠ そこだけ抜くほうが不自然**なので一緒に運んだ。
//   ⚠ **「1 か所か」を切り出すときに、⚠ 見直す。**
//
// ⚠ **道具は `test/check/lib.mjs` の 1 か所**（⚠ ここで持ち直さない）。

import { readFile, readdir } from "node:fs/promises";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { ROOT, PUB, ok, bad, warn, head, src , BLOCK_COMMENT, HTML_COMMENT, HEAD_COMMENT, LINE_COMMENT, dropComment, listPublic, htmlFiles } from "./lib.mjs";

// ⚠ **SPEC の「静的 N件」が、本当に N 件か。**
//   上の検査は「空・0・書き方」だけを見ていて、**中身のずれは見ていなかった**。
//   実測（2026-08-19）: 検査を 1 件足したのに SPEC は 148 のままで、**緑のまま main へ出た**。
//   ⚠ 文書は誰も実行しないので、ずれても誰も気づかない（掟: 実装 → 検査 → … → SPEC）。
// ⚠ **この検査自身も 1 件に数える。**数えないと、足すたびに 1 ずれる。
// ⚠ どれかが落ちていると ✓ が減るので、ここも一緒に落ちる。
//   **落ちた側を直すのが先**で、SPEC の数字を合わせにいく話ではない。
// ⚠ **外へ出る指定（--links / --links-new）のときは数えない。**
//   その指定でしか走らない検査があるぶん、必ず多くなる。
//   実測（2026-08-19）: 手元も CI の 1 回目も 151 件だったが、CI は同じジョブで
//   `--links-new` をもう一度回しており、そちらが **153 件**で落ちた。
//   ⚠ **黙って飛ばさない。**数えなかったことを、その場で名乗る。
{
  // ⚠ **`docs/SPEC.md` に検査の件数を書かない**（2026-08-22。hidetzu/konjaku#184。Owner 判断）。
  //   ⚠ **前は「SPEC の件数 == 実際の数」を見ていた。**⚠ その主張自体は正しかったが、
  //     ⚠ **検査を 1 件足すたびに人が同じ行を書き換える**ことになり、
  //     ⚠ **良い変更を並行して 2 本走らせると必ず競合した**（2026-08-22 に同じ日で 3 回）。
  //   ⚠ **競合中は CI が走らない**ので、⚠ 「CI が出ない」という形で詰まる。
  // ⚠ **守るものを置き換えた。**⚠ 「直し忘れ」は、⚠ **書く場所を無くせば起きない。**
  //   ⚠ 代わりに ⚠ **書き戻したら落ちる**ことと、⚠ **0 件で緑にしない**ことを見る。
  // ⚠ **走った数は、この下で必ず名乗る**（⚠ 数が読めなくなったわけではない）。
  const spec = await readFile(join(ROOT, "docs", "SPEC.md"), "utf8").catch(() => "");
  const back = [/静的[^\n]*?\*\*\d+件\*\*/, /実描画[^\n]*?\*\*\d+件\*\*/,
                /--group=(core|search)`?（\*\*\d+件\*\*/]
    .filter((re) => re.test(spec));
  back.length
    ? bad(`docs/SPEC.md に検査の件数が書かれている（${back.length} か所）`
        + "。⚠ 件数は走者が出力する。⚠ 書くと、⚠ **並行作業で必ず競合する**")
    : ok("docs/SPEC.md に検査の件数が書かれていない（⚠ 数は走らせて数える）");
  // ⚠ **`docs/SPEC.md` に画面の寸法を書かない**（2026-08-22。Owner 判断）。
  //   ⚠ **寸法は、⚠ 画面を変えるたびに古くなる。**⚠ **実際に古くなった**: hidetzu/konjaku#194 が
  //     `#era` と畳むボタンを消したのに、⚠ SPEC は「年代の箱の頭は細く保つ／開閉は記号だけ」と
  //     ⚠ **言い続けていた**（4 幅で測って、⚠ **どの幅にも存在しなかった**）。
  //   ⚠ **消すのは数字であって、主張ではない**（掟 §1）。⚠ 「1 行に収める」「刻みは的にしない」は残す。
  //   ⚠ **いまの姿は検査が持ち、⚠ 経緯は ADR / Issue が持つ**（`CLAUDE.md` 冒頭）。
  //   ⚠ **`44×44` は寸法ではなく決まり**なので、⚠ `px` を付けずに書く（`.claude/rules/css.md` と同じ字）。
  const px = [...spec.matchAll(/[^\n。]{0,30}(?:\d+px|[xy]=-?\d+)[^\n。]{0,20}/g)].map((m) => m[0].trim());
  px.length
    ? bad(`docs/SPEC.md に画面の寸法が書かれている（${px.length} か所）: ${px.slice(0, 3).join(" ／ ")}`
        + "。⚠ 寸法は画面を変えるたびに古くなる。⚠ **いまの姿は検査が持つ**")
    : ok("docs/SPEC.md に画面の寸法が書かれていない（⚠ いまの姿は検査が持つ）");
}

// ⚠ **住所検索の口を、⚠ 2 か所に書かない**（2026-08-22。hidetzu/konjaku#181）。
//   ⚠ **実際に踏んだ**: 画面の部品と、並びの検査が同じ URL を持ち、
//     ⚠ **42 語の回帰が、⚠ 本番の取得経路を 1 度も通っていなかった。**
//     ⚠ **検査が確かめていたのは「検査自身が書いた通信」**で、⚠ 出荷するコードではなかった。
//   ⚠ **口は `public/infra/place/gsi-address-search.js` だけが持つ。**
//   ⚠ **ホスト名だけを挙げる所は別**（⚠ 外部リンクの確認・⚠ 出典の一覧）。⚠ **口の形で見る。**
{
  // ⚠ **探す字を、⚠ そのまま書かない**（⚠ 書くと ⚠ **この検査が自分を拾う**。CLAUDE.md §5）。
  //   ⚠ **実際に踏んだ**（2026-08-22）。
  const NEEDLE = "address-" + "search/Address" + "Search";
  const OWNER = "public/infra/place/gsi-address-search.js";
  const { readdirSync: rdj } = await import("node:fs");
  const ownFiles = listPublic(/\.(m?js|html)$/, ["infra/place/gsi-address-search.js"]);
  const cand = [...ownFiles.map((f) => `public/${f}`),
    ...rdj(join(ROOT, "server")).filter((f) => f.endsWith(".js")).map((f) => `server/${f}`),
    ...rdj(join(ROOT, "test")).filter((f) => f.endsWith(".mjs")).map((f) => `test/${f}`),
    ...rdj(join(ROOT, "scripts")).filter((f) => f.endsWith(".mjs")).map((f) => `scripts/${f}`)];
  // コメントを落とし、+ でつないだ字を 1 つにする
  const joined = (t) => t.replace(HTML_COMMENT, " ").replace(BLOCK_COMMENT, " ").replace(LINE_COMMENT, "$1").replace(/(["'`])\s*\+\s*(["'`])/g, "");
  // 住所をまるごと書いた所は、落とす前の字で見る（"//" で始まる住所は、コメントとして落ちるため）。名前だけなら、コメントに書いてよい
  const holds = (t) => new RegExp(`["'\`][^"'\`\\n]*${NEEDLE}`).test(t) || /\bAddressSearch\b|AddressSearch\?q=/.test(joined(t));
  const holders = [];
  for (const f of cand) if (holds(await readFile(join(ROOT, f), "utf8"))) holders.push(f);
  const lost = !joined(await readFile(join(ROOT, OWNER), "utf8")).includes(`${NEEDLE}?q=`);
  holders.length || lost
    ? bad(holders.length
      ? `住所検索の口を書き写している: ${holders.join("、")}。⚠ **口は ${OWNER} の1か所。**⚠ 写すと、⚠ **検査が本番の経路を通らなくなる**`
      : `${OWNER} に、住所検索の住所が無い（移したなら、この検査の置き場所も直す）`)
    : ok(`住所検索の口は ${OWNER} の1か所（⚠ ${cand.length} ファイルを見た。public は HTML も入れて ${ownFiles.length} 本）`);
}

// ============================================================
// ⚠ 住所検索を叩いているのが 1 か所だけか
// ============================================================
// ⚠ **`test/check.mjs` の「5. OGP」から逐語で移しただけ**（2026-08-24。hidetzu/konjaku#232 の 14 本目）。
//   ⚠ **1 文字も変えていない。**⚠ **主張を強くも弱くもしていない。**
//   ⚠ **元の節名は「OGP」だったが、⚠ 中身は OGP ではなかった**
//     （⚠ 実測 2026-08-24: ⚠ **471 行のうち OGP は 41 行**）。
// ⚠ **ここが「住所検索の口」の続きである理由**: ⚠ **すぐ上が「口を書き写していないか」。**
//   ⚠ こちらは ⚠ **その口を、⚠ 実際に叩いているのが 1 か所か。**⚠ 同じ問いの表と裏。
// ⚠ **住所検索を叩く実装は1か所だけ。**
//   以前は index.html と peel3d.js が同じものを持っていて、**実際に食い違っていた**
//   （/peel だけ時間切れも再試行も追い越し防止も無く、取れなかったときに
//   「見つかりませんでした」と書いていた）。揃え直したあとも「揃えてあるだけ」で、
//   片方だけ直す事故が起きうる状態だった（掟: 同じ問いに答える実装を2つ持たない）。
{
  const files = ["index.html", "peel.html", "domain/place/address-candidates.js", "infra/place/gsi-address-search.js", "peel3d.js", "infra/verify.js", "events.js", "share.js", "text/escape-html.js", "sw.js"];
  const hits = [];
  for (const f of files) {
    const t = await readFile(join(PUB, f), "utf8").catch(() => "");
    // ⚠ コメントは落とす。落とさないと、この決まりを説明したコメントを拾う。
    //   ⚠ `//` を素朴に落とすと URL を食うので、直前が `:` なら落とさない。
    const bare = t.replace(HTML_COMMENT, " ").replace(BLOCK_COMMENT, " ")
      .replace(LINE_COMMENT, "$1");
    const n = (bare.match(/AddressSearch\?q=/g) ?? []).length;
    if (n) hits.push(`${f}×${n}`);
  }
  // ⚠ **2026-08-22 に、⚠ 口を `gsi-address-search.js` へ切り出した**（hidetzu/konjaku#181）。
  //   ⚠ **期待する場所が変わっただけ。**⚠ 「1 か所だけ」という主張は変えていない。
  hits.length === 1 && hits[0].startsWith("infra/place/gsi-address-search.js")
    ? ok(`住所検索を叩くのは gsi-address-search.js の1か所だけ（${hits[0]}）`)
    : bad(`住所検索を叩く箇所が1つでない: ${hits.join("、") || "0 か所"}`
      + `（画面ごとに持つと、片方だけ直す事故が起きる。gsi-address-search.js を使うこと）`);
}
// ⚠ **42 語すべてに fixture があるか**（2026-08-22。hidetzu/konjaku#204）。
//   ⚠ **走らせる前に分かる。**⚠ **走らせてから気づくと、⚠ 1 語ぶん静かに減る。**
//   ⚠ **実際に踏んだ**: 控えを別名で戻して fixture を 1 つ壊したとき、
//     ⚠ **検査は「取れなかった」として保留にし、⚠ 緑のままだった。**
{
  const sc = await readFile(join(ROOT, "test", "search-check.mjs"), "utf8").catch(() => "");
  const head = sc.slice(0, sc.indexOf("const WORDS = ["));
  const words = [...head.matchAll(/\n\s*\["([^"]+)",/g)].map((m) => m[1]);
  const fixDir = join(ROOT, "test", "fixtures", "search");
  const fixFiles = (await readdir(fixDir).catch(() => []))
    .filter((f) => f.endsWith(".json") && f !== "_meta.json")
    .map((f) => decodeURIComponent(f.replace(/\.json$/, "")));
  if (!words.length) {
    bad("test/search-check.mjs から語を読めない（⚠ この検査が何も見ていない）");
  } else {
    const lack = words.filter((w) => !fixFiles.includes(w));
    const extra = fixFiles.filter((w) => !words.includes(w));
    lack.length || extra.length
      ? bad("検索の fixture が語と合っていない"
          + (lack.length ? ` — 足りない ${lack.length} 語: ${lack.slice(0, 5).join("、")}` : "")
          + (extra.length ? ` — 余り ${extra.length}: ${extra.slice(0, 5).join("、")}` : "")
          + "。⚠ node test/search-check.mjs --update-fixtures で取り直す")
      : ok(`検索の fixture が ${words.length} 語ぶん揃っている（⚠ 余りも無い）`);
    // ⚠ **いつ取ったかが分かること。**⚠ **分からないと、⚠ いつの応答で回したか言えない**
    const fm = await readFile(join(fixDir, "_meta.json"), "utf8").then(JSON.parse).catch(() => null);
    fm?.takenAt
      ? ok(`検索の fixture の取得日が分かる（${fm.takenAt}）`
          + "。⚠ **本物との疎通は test/search-live-check.mjs が別に見る**")
      : bad("検索の fixture の取得日が分からない（test/fixtures/search/_meta.json の takenAt）");
  }
}

// ⚠ **建物タイルを数える節は落とした**（2026-09-01。`docs/adr/0080`）。
//   ⚠ **数えていたのは β 版の `public/data/bl`。**⚠ **本番から消えた。**
//   ⚠ **v0.1.0 は建物を使わない**（⚠ 使い始めたら、⚠ そのとき改めて数える）。

// ============================================================
// 言葉の持ち主が 1 か所ずつ在り、使わないと決めた語が画面に出ていないか
// ============================================================
// 同じ言葉を 2 か所で決めると、片方だけ古くなる。持ち主はこの表が正（文書には書き写さない）。
{
  const fails = [];
  const OWNERS = [["public/text/answer.js", "MEIJI_NONE"], ["public/text/words.js", "GROUND_GLOSS"],
                  ["public/domain/land/land-cover-classes.js", "SWALE"], ["public/text/era-names.js", "ERA_NAMES"],
                  ["public/application/nearby/find-nearby.js", "createFindNearbyMonuments"], ["public/infra/saved/saved-places.js", "merge"]];
  for (const [f, sym] of OWNERS) {
    const inside = src[f.slice(7)];
    if (inside == null) fails.push(`${f} を読めない`);
    else if (!inside.includes(sym)) fails.push(`${f} に ${sym} が無い（持ち主が変わったら、この表も直す）`);
  }
  // コメントは先に落とす（落とさないと、説明に書いた字を拾う）。
  const strip = (t) => (t ?? "").split("\n").map(dropComment).join("\n").replace(HTML_COMMENT, " ");
  const BAN = [{ w: "この場所は", why: "場所は「この土地は」と指す" }];
  for (const f of ["index.html", "pages/top.js", "pages/deep.js"])
    for (const g of BAN) {
      const n = [...strip(src[f]).matchAll(new RegExp(g.w, "g"))].length;
      if (n) fails.push(`${f} に「${g.w}」が ${n} 箇所（${g.why}）`);
    }
  fails.length
    ? bad(`言葉の持ち主か、画面の語がずれている: ${fails.join(" / ")}`)
    : ok(`言葉の持ち主 ${OWNERS.length} つは実在し、使わないと決めた語は画面に出ていない`);
}

// ============================================================
// SPEC に書いた数が、配っている現物と合っているか
// ============================================================
// 文書は誰も実行しないので、取り込み直しても数だけ古いまま残る。現物から数えて比べる。
{
  head("SPEC の数が、配っている現物と合っているか");
  const spec = await readFile(join(ROOT, "docs", "SPEC.md"), "utf8").catch(() => "");
  const read = async (f) => JSON.parse(await readFile(join(PUB, "data", f), "utf8"));
  const monumentCount = (await read("monument/all.json")).id.length;
  const countOf = (re, t) => Number(re.exec(t ?? "")?.[1]?.replace(/,/g, "") ?? NaN);
  const era = /const ERA_NAMES = \{([\s\S]*?)\n\};/.exec(src["text/era-names.js"])?.[1] ?? "";
  const compare = [
    ["明治期の区分", /明治期の低湿地」。([\d,]+) 区分/, Object.keys((await read("swale-legend.json")).classes).length],
    ["地形分類の区分", /地形分類。([\d,]+) 区分/, Object.keys((await read("landform.json")).classes).length],
    ["空中写真の年代", /までの ([\d,]+) 年代/, [...era.matchAll(/label:/g)].length],
    ["災害の碑", /([\d,]+) 件を配っている/, monumentCount],
    ["碑を出す範囲（km）", /半径 ([\d,]+)km の近い順/, countOf(/detail: Object\.freeze\(\{ radius: (\d+)/, src["domain/nearby/nearby.js"]) / 1000],
    ["碑を出す件数", /近い順に ([\d,]+) 件/, countOf(/detail: Object\.freeze\(\{ radius: \d+, limit: (\d+)/, src["domain/nearby/nearby.js"])],
    ["境目を探す距離（m）", /([\d,]+)m より先は/, countOf(/BORDER_LIMIT = (\d+)/, src["domain/land/find-border.js"])],
  ];
  const mismatches = compare.map(([name, re, actualItem]) => [name, countOf(re, spec), actualItem]).filter(([, writtenValue, actualValue]) => !(writtenValue === actualValue && actualValue > 0));
  mismatches.length
    ? bad(`docs/SPEC.md の数が、現物と違う: ${mismatches.map(([name, writtenValue, actualValue]) =>
        `${name}（SPEC ${Number.isNaN(writtenValue) ? "に見つからない" : writtenValue} ／ 現物 ${actualValue}）`).join("、")}`)
    : ok(`docs/SPEC.md の数は、配っている現物と合っている（${compare.length} つ）`);
}

// ============================================================
// 文書が、人の読める長さに収まっているか
// ============================================================
// 2026-12-30 に Owner が決めた。書き足すうちに、だれも読めない量になっていた。
//   字は、空白と記号も含めて数える。細かい値と手順は、使うコードのすぐ横に書く。
{
  head("文書の長さ");
  const limit = [["README.md", 1500], ["docs/SPEC.md", 6000], ["CONTRIBUTING.md", 2000], ["CLAUDE.md", 2000]];
  const exceeded = [], seen = [];
  for (const [f, atMost] of limit) {
    const t = await readFile(join(ROOT, f), "utf8").catch(() => null);
    if (t === null) { exceeded.push(`${f} を読めない`); continue; }
    const n = [...t].length;
    seen.push(`${f} ${n}/${atMost} 字`);
    if (n > atMost) exceeded.push(`${f} が ${n} 字（上限 ${atMost}）`);
  }
  exceeded.length
    ? bad(`文書が長すぎる: ${exceeded.join("、")}。上限を上げるのはオーナーの判断。`
        + "まず削るか、細かい値と手順を、使うコードのすぐ横へ移す")
    : ok(`文書は、決めた長さに収まっている（${seen.join("、")}）`);
}

// ============================================================
// 文書が挙げるファイルが、実在するか
// ============================================================
// リンクは links.mjs が見る。ここは、字で書いた名前（`public/pages/top.js` など）を見る。
{
  head("文書が挙げるファイルが、実在するか");
  const { execFileSync } = await import("node:child_process");
  const tracked = execFileSync("git", ["ls-files", "-z"], { cwd: ROOT, encoding: "utf8" }).split("\0").filter(Boolean);
  const all = new Set(tracked), nameOnly = new Set(tracked.map((f) => f.split("/").pop()));
  // 無いと分かっていて挙げているもの。理由を添える。使われなくなったら、ここも落とす。
  const exceptions = new Map([
    [".claude/skills/dispatch/SKILL.md " + "tmp/" + "brief-N.md", "使うときに作るファイル"],
    [".claude/skills/ui-ux-review/SKILL.md compare.html", "使うときに作るファイル"],
    ["CONTRIBUTING.md Node.js", "ソフトの名前"],
    ["LICENSES.md style.js", "国土地理院が配っているファイル"],
    ["LICENSES.md muni.js", "国土地理院が配っているファイル"],
    ...["peel.html", "peel3d.js", "share.js", "icon-192.png", "icon-512.png", "icon-maskable.png", "ogp-peel.png"]
      .map((n) => [`LICENSES.md ${n}`, "権利の文書。直すのは別の変更で、Owner の判断"]),
    ...["icon-192.png", "icon-512.png", "icon-maskable.png", "ogp-peel.png"]
      .map((n) => [`TRADEMARKS.md ${n}`, "権利の文書。直すのは別の変更で、Owner の判断"]),
    ["THIRD_PARTY_NOTICES.md glfx.js", "使っているライブラリの中のファイル"],
  ]);
  const classNames = /(?<![\w./@-])((?:\.\.?\/)*[\w.@-]+(?:\/[\w.@-]+)*\.(?:mjs|js|css|html|json|jsonc|jsonl|sql|yml|sh|toml|md|txt|xml|png|webp|webmanifest))(?![\w-])/g;
  const missingItems = [], used = new Set();
  let itemCount = 0;
  for (const f of tracked.filter((x) => x.endsWith(".md"))) {
    const rowList = (await readFile(join(ROOT, f), "utf8").catch(() => "")).split("\n");
    rowList.forEach((l, i) => {
      for (const [, n] of l.matchAll(classNames)) {
        itemCount++;
        const candidates = [n, join(f, "..", n), `public/${n}`, `docs/${n}`, `.claude/${n}`].map((x) => join(x));
        // 道筋つきは道筋ごと、名前だけなら同じ名前が 1 つでも在ればよい
        if (candidates.some((x) => all.has(x)) || (!n.includes("/") && nameOnly.has(n))) continue;
        const key = `${f} ${n}`;
        if (exceptions.has(key)) { used.add(key); continue; }
        missingItems.push(`${f}:${i + 1} ${n}`);
      }
    });
  }
  const leftovers = [...exceptions.keys()].filter((k) => !used.has(k));
  if (!itemCount) bad("文書からファイルの名前を 1 つも拾えない（この検査が何も見ていない）");
  else if (missingItems.length) bad(`文書が、無いファイルを挙げている: ${missingItems.join("、")}`);
  else if (leftovers.length) bad(`もう使っていない例外が残っている: ${leftovers.join("、")}`);
  else ok(`文書が挙げるファイルは実在する（${itemCount} か所。分かっていて挙げている ${exceptions.size} つは、理由つきで一覧に在る）`);
}

// ============================================================
// ⚠ 掟は「番号」ではなく「名前」で引いているか
// ============================================================
// ⚠ **`test/check.mjs` から逐語で移しただけ**（2026-08-24。hidetzu/konjaku#232 の 13 本目）。
//   ⚠ **1 文字も変えていない。**⚠ **主張を強くも弱くもしていない。**
// ⚠ **ここが「文書と数」の仲間である理由**: ⚠ **文書を消すと、⚠ 番号は宙に浮く。**
//   ⚠ **落ちない。**⚠ 誰にとっても意味を持たない文字列が、⚠ コードに残るだけ。
// ⚠ 掟は「番号」ではなく「名前」で引く。
//   以前はコードに「節番号」（章記号＋3.23 のような数）が141箇所あり、
//   削除済みの長文設計メモの節を指していた。
//   ただし調べると**参照ではなく引用**で、掟の中身はその場に書いてあった。
//   番号は誰にとっても意味を持たない文字列で、しかも文書を消すと宙に浮く。
//   → 名前で引く（`（掟: 取れなかったを「無い」と言わない）`）。番号に戻さない。
{
  const { readFileSync: rfk, readdirSync: rdk } = await import("node:fs");
  const files = [...listPublic(/\.(html|js)$/).map((f) => `public/${f}`),
    ...rdk("scripts").filter((f) => f.endsWith(".mjs")).map((f) => `scripts/${f}`),
    // ⚠ **検査は `test/` にある**（2026-08-22）。⚠ **ここを落とすと、⚠ 検査の中の §番号を見なくなる。**
    ...rdk("test").filter((f) => f.endsWith(".mjs")).map((f) => `test/${f}`),
    ...rdk("test/render", { recursive: true }).map(String).filter((f) => f.endsWith(".mjs")).map((f) => `test/render/${f}`), "server/worker.js"];
  const hit = [];
  for (const f of files) {
    let t = ""; try { t = rfk(f, "utf8"); } catch { continue; }
    const m = t.match(/§\d+\.\d+/g);
    if (m) hit.push(`${f}(${m.length})`);
  }
  hit.length
    ? bad(`節番号での参照が戻っている: ${hit.join("、")}。掟は名前で引くこと`)
    : ok(`掟は名前で引いている（節番号での参照は 0 件）`);
}

// ============================================================
// ⚠ docs/SPEC.md に空の強調が残っていないか
// ============================================================
// ⚠ **`test/check.mjs` の「9. 画面の言葉」から逐語で移しただけ**
//   （2026-08-25。hidetzu/konjaku#232 の 18 本目）。
//   ⚠ **1 文字も変えていない。**⚠ **主張を強くも弱くもしていない。**
//   ⚠ **この 2 つは、⚠ 節 9 の道具（`seen` / `stripJs`）に触っていない**
//     （⚠ 実測 2026-08-24）。⚠ **だから、⚠ 道具を動かす前に出せる。**
// ⚠ **ここが「文書と数」の仲間である理由**: ⚠ **すぐ上に SPEC の検査が 2 つある。**
//   ⚠ **文書は誰も実行しないので、⚠ 壊れても誰も気づかない**（⚠ 一度出した）。
// ⚠ **空の強調が残っていないか。**
//   実測（2026-08-18）: SPEC の「静的 **N件**」が **`****`** になったまま main へ出た。
//   置換に使ったシェル変数が空に展開されて、数字が消えていた。
//   ⚠ **文書は誰も実行しないので、壊れても誰も気づかない。**（一度出した）
// ⚠ **2026-08-22 に、⚠ 件数そのものを SPEC から外した**（hidetzu/konjaku#184。Owner 判断）。
//   ⚠ **「4 つとも数字で書かれているか」は、⚠ もう見ない**（⚠ 書かないと決めたので、主張が反転した）。
//   ⚠ **書いてあったら落とすほう**は、上の「件数が書かれていない」検査が見る。
//   ⚠ **ここに残すのは、⚠ 空の強調そのもの**（⚠ 件数に限らず、⚠ 置換の失敗は今後も起こりうる）。
{
  const spec = await readFile(join(ROOT, "docs", "SPEC.md"), "utf8").catch(() => "");
  if (!spec) bad("docs/SPEC.md を読めない");
  else {
    const empty = [...spec.matchAll(/\*\*\s*\*\*/g)].length;
    empty
      ? bad(`docs/SPEC.md に空の強調が ${empty} 箇所ある`
          + "（置換に失敗しても、文書は誰も実行しないので気づけない）")
      : ok("docs/SPEC.md に空の強調は無い");
  }
}

// ⚠ **追跡ファイルが、⚠ 追跡していない場所（`tmp/`）を指していないか** ----
//
// ⚠ **`tmp/` は git に追跡していない。**⚠ **上書き・削除されても誰も気づけない。**
//   ⚠ **実際に失われた**（2026-08-31 に数えた）: ⚠ **ADR が「原文」と呼んでいたものが、
//   ⚠ 別の内容に上書きされていた。**⚠ **12 件から参照されていて、⚠ もう読めないものもある。**
// ⚠ **v0.1.0 が何を解決するのかを書いた文書は、⚠ 7 件から参照されていたので `docs/` へ移した**
//   （⚠ 移す前に消えていたら、⚠ どこにも無くなっていた）。
//
// ⚠ **コメントを先に落とす**（`CLAUDE.md` §5）。⚠ **落とさないと、⚠ この説明に書いた字面を、
//   ⚠ 検査自身が拾う**（⚠ 2026-08-31 に踏んだ。⚠ **この節を書いた直後に、⚠ 自分で落ちた**）。
//
// ⚠ **既に失われたものは、⚠ 理由と一緒に一覧へ書く**（⚠ 消えた記録を、⚠ 無かったことにしない）。
//   ⚠ **これから増えるものを止めるのが、⚠ この検査の目的。**
{
  const { existsSync: ex } = await import("node:fs");
  const { execFileSync } = await import("node:child_process");

  // ⚠ **もう読めないと分かっているもの**（2026-08-31 に実測）。⚠ **増やさない。**
  const lost = new Map([
    ["tmp/measure-urllen.mjs", "その場で測った走り書き。⚠ 数字は、指しているコメントに控えてある"],
  ]);

  const tracked = execFileSync("git", ["ls-files", "docs", "test", "public-next", "wrangler.next.jsonc"],
    { cwd: ROOT, encoding: "utf8" }).split("\n").filter((f) => /\.(md|mjs|js|jsonc|html)$/.test(f));
  const dead = new Map(), alive = new Set();
  for (const f of tracked) {
    // ⚠ **落とし方は `lib.mjs` から借りる**（⚠ コピーが増えると、⚠ どれが正か分からなくなる）。
    const stripped = (await readFile(join(ROOT, f), "utf8").catch(() => ""))
      .replace(HTML_COMMENT, " ")
      .replace(BLOCK_COMMENT, " ")
      .replace(HEAD_COMMENT, " ");
    // ⚠ **日本語のファイル名と空白も拾う**（2026-08-31 に踏んだ。⚠ **`[A-Za-z0-9._-]` だけだと、
    //   ⚠ `tmp/今昔 利用規約.md` のようなものを一生見ない**。⚠ **その日に直した相手がそれだった**）。
    //   ⚠ **区切りになる字だけ外す**（⚠ 引用符・括弧・読点。⚠ ここで欲張ると隣の文まで飲む）。
    for (const m of stripped.matchAll(/tmp\/[^\n`"'、。（）()\[\]<>|]+?\.(?:md|mjs|json|jsonc|txt|png)/g)) {
      const linkTarget = m[0];
      if (lost.has(linkTarget)) continue;
      if (ex(join(ROOT, linkTarget))) { alive.add(linkTarget); continue; }
      if (!dead.has(linkTarget)) dead.set(linkTarget, []);
      dead.get(linkTarget).push(f);
    }
  }

  dead.size
    ? bad(`追跡ファイルが、⚠ 存在しない ${dead.size} 件を指している: `
        + [...dead].map(([linkTarget, where]) => `${linkTarget}（${where.join("・")}）`).join(" ／ ")
        + "。⚠ **参照される文書は `docs/` へ移す**"
        + "（⚠ もう読めないものは、⚠ この検査の一覧に理由と一緒に書く）")
    : alive.size
      ? warn(`追跡ファイルが、⚠ 追跡外の ${alive.size} 件をまだ指している: `
          + `${[...alive].join(" ／ ")}。⚠ **いま在るが、⚠ 消えても誰も気づけない**`)
      : ok(`追跡ファイルは、⚠ 追跡していない場所を指していない`
          + `（⚠ もう読めないと分かっているもの ${lost.size} 件は、⚠ 理由つきで一覧に在る）`);
}

// ⚠ **規則が、⚠ 実在しない画面の話をしていないか**（2026-09-05 に踏んだ）。
//
// ⚠ **`.claude/rules/domain.md` は「`/peel` は…」と書き続けていた。**
//   ⚠ **`/peel` は 2026-09-01 に降ろしている**（`docs/adr/0080`）。⚠ **4 日間、⚠ 誰も気づかなかった。**
// ⚠ **古くなった規則は、⚠ コードより強く誤誘導する**（`CLAUDE.md` §5）。
//
// ⚠ **見るのは `MUST` / `SHOULD` の行だけ。**⚠ **経緯の説明は残ってよい**
//   （⚠ 「`/peel` はもう無い」と書くために、⚠ その名前が要る）。
{
  head("規則が、実在しない画面を指していないか");
  const screen = new Set();
  for (const f of htmlFiles) screen.add(`/${f.replace(/\.html$/, "")}`);
  screen.add("/");   // ⚠ index.html は `/` で指す

  const omissions = [];
  const rules = join(ROOT, ".claude/rules");
  for (const f of readdirSync(rules)) {
    if (!f.endsWith(".md")) continue;
    const rowList = readFileSync(join(rules, f), "utf8").split("\n");
    rowList.forEach((l, i) => {
      // ⚠ **決めごとの行だけ**（⚠ `- MUST:` `- SHOULD:` `- MAY:` `- AVOID:`）
      if (!/^\s*-\s*(MUST NOT|MUST|SHOULD NOT|SHOULD|MAY|AVOID)\s*:/.test(l)) return;
      for (const m of l.matchAll(/`(\/[a-z][\w-]*)`/g))
        if (!screen.has(m[1])) omissions.push(`${f}:${i + 1} ${m[1]}`);
    });
  }
  omissions.length
    ? bad(`規則が、⚠ 実在しない画面を決めごとにしている: ${omissions.join(" ／ ")}`
        + "（⚠ **古くなった規則は、⚠ コードより強く誤誘導する**。`CLAUDE.md` §5）")
    : ok(`規則の決めごとは、⚠ いま在る画面だけを指している（⚠ ${screen.size} 枚）`);
}

// CLAUDE.md は、どの作業でも読む短い文書。くわしい決まりは .claude/rules/ に置き、表から案内する。
//   表に載っていない決まりは、誰にも読まれない。だから、全部のファイルが載っていることを見る。
{
  head("CLAUDE.md の表に、.claude/rules/ の全部が載っているか");
  const guide = await readFile(join(ROOT, "CLAUDE.md"), "utf8");
  const ruleFiles = readdirSync(join(ROOT, ".claude/rules")).filter((f) => f.endsWith(".md"));
  const section = guide.split(/\n(?=## )/).find((s) => s.startsWith("## いつ、どれを読むか")) ?? "";
  const listed = new Set();
  for (const row of section.split("\n").filter((l) => l.startsWith("|")))
    for (const [, f] of row.matchAll(/\]\(\.claude\/rules\/([\w-]+\.md)\)/g)) listed.add(f);

  const problems = [
    ...ruleFiles.filter((f) => !listed.has(f)).map((f) => `${f} が表に無い`),
    ...[...listed].filter((f) => !ruleFiles.includes(f)).map((f) => `表の ${f} が無い`),
  ];
  if (!listed.size || !ruleFiles.length) bad("CLAUDE.md の表か .claude/rules/ を読めていない（この検査が何も見ていない）");
  else if (problems.length) bad(`CLAUDE.md の表と .claude/rules/ が合わない: ${problems.join("、")}`);
  else ok(`.claude/rules/ の ${ruleFiles.length} ファイルが、全部 CLAUDE.md の表に載っている`);
}
