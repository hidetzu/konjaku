// 静的検査 — 届け方（⚠ **配ったものが、⚠ 意図したとおり届くか**）
//
// ⚠ **`test/check.mjs` から逐語で移しただけ**（2026-08-24。hidetzu/konjaku#232 の 3 本目）。
//   ⚠ **1 文字も変えていない。**⚠ **主張を強くも弱くもしていない。**
//   ⚠ **順番も変えていない**（⚠ 節の並びは、⚠ そのまま判定の字の並びになる）。
//
// ⚠ **なぜこの 4 節をひとまとめにしたか**:
//   ⚠ **どれも「配ったものが届くか」を守っている。**⚠ 画面の中身の話ではない。
//
//     デプロイ設定        ⚠ 何を配るか（⚠ `assets.directory` が `.` だと node_modules ごと上がる）
//     Service Worker の版 ⚠ 中身を変えたのに、⚠ 古い画面が出続けないこと
//     配信中の版          ⚠ いま本番に出ているものが、⚠ 手元と同じか
//     CI の固定           ⚠ 検査そのものが、⚠ 走る形で固定されているか
//
// ⚠ **元の節番号は 2 / 2.5 / 2.6 / 8 とバラバラだった**（⚠ 8 は遠く離れていた）。
//   ⚠ **番号は「いつ足したか」しか表していなかった。**
//
// ⚠ **道具は `test/check/lib.mjs` の 1 か所**（⚠ ここで持ち直さない）。

import { readFile } from "node:fs/promises";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { execFileSync, spawnSync } from "node:child_process";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { ROOT, PUB, ok, bad, head, seen, BLOCK_COMMENT, HEAD_COMMENT } from "./lib.mjs";
import { loadScript, readOutsideWith } from "../unit/lib.mjs";

// ⚠ **`test/check.mjs` から一緒に持ってきた道具**（2026-08-25。hidetzu/konjaku#232 の 29 本目）。
//   ⚠ **この 1 塊しか使わない。**⚠ **`../../` になった**（⚠ 1 階層深くなった）。
// ⚠ **住所検索の口は `public/infra/place/gsi-address-search.js` の1か所**（hidetzu/konjaku#181）。
//   ⚠ **この検査も写さない。**⚠ 本番の口に URL を組み立てさせて借りる。
const gsiSearchUrl = (q) => {
  const win = loadScript("infra/place/gsi-address-search.js");
  let seen = "";
  win.KonjakuGsiAddressSearch.createGsiAddressSearch({
    readOutside: readOutsideWith((u) => { seen = u; return Promise.resolve({ ok: true, json: async () => [] }); }),
  }).searchAddress(q);
  return seen;
};

// ⚠ **必須チェックにしている名前**（ruleset「main を守る」）。
//   ⚠ **repo の外にあるものを控えている。**⚠ **ruleset を変えたら、⚠ ここも直す。**
//   ⚠ **`test/check.mjs` から一緒に持ってきた**（2026-08-24。⚠ ここでしか使わない）。
const REQUIRED_CHECKS = ["静的検査・外部リンク", "検索の並び（42語・fixture）", "実描画"];
// PR で必ず動くが、ruleset にはまだ無い名前。ruleset に足したら、上へ移す
const NOT_YET_REQUIRED = ["計算の検査"];
// 出す段が待つ物と、名乗るジョブが要る物
const GATES = [...REQUIRED_CHECKS, ...NOT_YET_REQUIRED];

// CI の流れ。1 つでも見落とさないよう、フォルダを歩いて集める。text はコメントの行を落とした字
const FLOW_DIR = ".github/workflows";
const FLOWS = readdirSync(join(ROOT, FLOW_DIR)).filter((f) => /\.ya?ml$/.test(f)).sort().map((file) => {
  const raw = readFileSync(join(ROOT, FLOW_DIR, file), "utf8");
  const text = raw.split("\n").filter((l) => !/^\s*#/.test(l)).join("\n");
  // 最後のジョブも切り出せるように、番人を足す
  const jobs = [...`${text.split(/^jobs:\n/m)[1] ?? ""}\n  __end__:\n`.matchAll(/^  ([\w-]+):\n([\s\S]*?)(?=^  [\w-]+:\n)/gm)]
    .map(([, id, body]) => ({ id, body, name: /^    name:\s*(.+?)\s*$/m.exec(body)?.[1] ?? null }));
  return { file, raw, text, jobs };
});


// ---------- 2. デプロイ設定 ----------
head("2. デプロイ設定");
{
  const raw = await readFile(join(ROOT, "wrangler.jsonc"), "utf8");
  const conf = JSON.parse(raw.replace(HEAD_COMMENT, ""));
  const dir = conf.assets?.directory;
  if (dir === "./public") ok(`assets.directory = ${dir}`);
  else bad(`assets.directory が ${JSON.stringify(dir)}。"." だと node_modules ごと上げてデプロイが落ちる`);

  const lock = await readFile(join(ROOT, "package-lock.json"), "utf8").catch(() => null);
  lock ? ok("package-lock.json がある（npm ci に必要）")
       : bad("package-lock.json が無い。Pages/Workers の npm clean-install が失敗する");
}

// ============================================================
// ⚠ 配信ヘッダ（public/_headers）が、二重に当たっていないか
// ============================================================
// ⚠ **`test/check.mjs` から逐語で移しただけ**（2026-08-24。hidetzu/konjaku#232 の 13 本目）。
//   ⚠ **1 文字も変えていない。**⚠ **主張を強くも弱くもしていない。**
// ⚠ **ここが「届け方」の仲間である理由**: ⚠ **配ったものに、⚠ どのヘッダが付いて届くか。**
//   ⚠ **画面の中身の話ではない。**⚠ 元は「6. まだ問いで分けていないもの」にあった。
// ⚠ Cloudflare の _headers は、一致した規則を**全部**適用して連結する。
//   「より細かい規則が勝つ」ではない。同じヘッダを2つの規則が書くと、
//   本番では `max-age=86400, max-age=0, must-revalidate` のように連結され、
//   どちらが効くかは実装依存になる（実測でそうなっていた）。
//   実ファイルに当てて、同じヘッダが二重に当たっていないかを見る。
{
  const { readFileSync: rfh, readdirSync: rdh, statSync: sth } = await import("node:fs");
  const lines = rfh("public/_headers", "utf8").split("\n");
  const rules = [];
  for (const raw of lines) {
    if (!raw.trim() || raw.trim().startsWith("#")) continue;
    if (!raw.startsWith(" ") && !raw.startsWith("\t")) { rules.push({ pat: raw.trim(), h: [] }); continue; }
    const i = raw.indexOf(":");
    if (i > 0 && rules.length) rules[rules.length - 1].h.push(raw.slice(0, i).trim().toLowerCase());
  }
  // _headers の * は / も跨いで一致する（/data/* が /data/ev/index.json に当たっていた）
  const re = (pat) => new RegExp("^" + pat.replace(/[.+?^${}()|[\]\\]/g, "\\$&")
    .replace(/\*/g, ".*") + "$");
  const pats = rules.map((r) => ({ ...r, re: re(r.pat) }));
  const files = [];
  (function walk(d, url) {
    for (const e of rdh(d)) {
      if (e === "_headers" || e === "_redirects") continue;
      const p2 = `${d}/${e}`;
      sth(p2).isDirectory() ? walk(p2, `${url}/${e}`) : files.push(`${url}/${e}`);
    }
  })("public", "");
  const clash = [];
  for (const f of files) {
    const hit = pats.filter((r) => r.re.test(f));
    const seen = new Map();
    for (const r of hit) for (const h of r.h) {
      if (h === "referrer-policy") continue;     // 全体に1つだけ書いてある。重ならない
      seen.has(h) ? clash.push(`${f}: ${h} が ${seen.get(h)} と ${r.pat} で二重`)
        : seen.set(h, r.pat);
    }
  }
  clash.length
    ? bad(`_headers の規則が重なっている（本番で連結され、どちらが効くか決まらない）:\n      `
        + clash.slice(0, 4).join("\n      ") + (clash.length > 4 ? `\n      ほか ${clash.length - 4} 件` : ""))
    : ok(`_headers の規則が重なっていない（${files.length} ファイルに当てて確認）`);
}
// ============================================================
// ⚠ /vendor/ が immutable の約束を守っているか
// ============================================================
// ⚠ **`test/check.mjs` の「5. OGP」から逐語で移しただけ**（2026-08-24。hidetzu/konjaku#232 の 14 本目）。
//   ⚠ **1 文字も変えていない。**⚠ **主張を強くも弱くもしていない。**
//   ⚠ **元の節名は「OGP」だったが、⚠ 中身は OGP ではなかった**
//     （⚠ 実測 2026-08-24: ⚠ **471 行のうち OGP は 41 行**）。
// ⚠ **ここが「2. デプロイ設定」の仲間である理由**: ⚠ **`_headers` が何を約束しているか。**
//   ⚠ 上の `_headers` の検査と、⚠ 同じファイルの、⚠ 同じ約束を見ている。
// ⚠ **`immutable` と名乗るなら、中身が変わったら名前も変わること。**
//   ⚠ **いま `_headers` は `immutable` を付けていない**（2026-08-16 に外した）。
//   実ファイル名が maplibre-gl.js / .css で**固定**で、「中身が変われば名前が変わる」が
//   嘘だったため。**この検査は、いまは自動的に無効になる**（下の `if (!immutable)`）。
//
//   ⚠ **消さずに残しておく。** ファイル名をハッシュ付きにできた時点で `immutable` へ戻すが、
//   そのとき**この検査がまた効く**。immutable は「この URL の中身は二度と変わらない」という
//   約束で、ブラウザは1年間、確認すらしない。名前を変えずに中身を差し替えると、
//   **一度来た人は1年間、古い地図エンジンを使い続ける**。
{
  const { createHash } = await import("node:crypto");
  // 中身の指紋。⚠ 更新したらここも直す。**直さずに済ませられないのが要点。**
  const PINNED = {
    "maplibre-gl.js": "45a9b07a9189ce56",
    "maplibre-gl.css": "ab1e70d59ec40465",
  };
  const hdr = await readFile(join(PUB, "_headers"), "utf8");
  const immutable = /\/vendor\/\*[\s\S]{0,80}?immutable/.test(hdr);
  if (!immutable) ok("/vendor/ は immutable を名乗っていない（改名の縛りは無い）");
  else {
    const off = [];
    for (const [f, want] of Object.entries(PINNED)) {
      const buf = await readFile(join(PUB, "vendor", f)).catch(() => null);
      if (!buf) { off.push(`${f}（無い）`); continue; }
      const got = createHash("sha256").update(buf).digest("hex").slice(0, 16);
      if (got !== want) off.push(`${f}（${want} → ${got}）`);
    }
    off.length
      ? bad(`/vendor/ は immutable を名乗っているのに、名前を変えずに中身が変わった: ${off.join("、")}`
          + `（一度来た人は1年間、古いものを使い続ける。改名するか immutable をやめるか決めること。`
          + `決めたら test/check/deliver.mjs の PINNED を直す）`)
      : ok(`/vendor/ は immutable の約束を守っている（${Object.keys(PINNED).length} 本の中身が変わっていない）`);
  }
}
// ⚠ **「2.5 Service Worker の版」と「2.6 配信中の版」は落とした**（2026-09-01。`docs/adr/0080`）。
//   ⚠ **どちらも β 版の仕組み。**
//     ⚠ **SW の版**: ⚠ β は自前アセットとタイルを控えていた。⚠ **v0.1.0 はオフラインを持たない**
//       （Owner 判断）。⚠ **`public/sw.js` は残っているが、⚠ あれは「自分を消すためだけの SW」。**
//       ⚠ **`SHELL` を持たないので、⚠ 版を数える意味が無い。**
//     ⚠ **`/version.json`**: ⚠ β の `npm run build` が書いていた。⚠ **v0.1.0 は持たない**
//       （⚠ 出たかどうかは `scripts/check-deploy.mjs` が別の道で見る）。
//   ⚠ **オフラインを持つと決めたら、⚠ そのとき改めて版の検査を置く。**

// ⚠ **Action を上げるとき**（Dependabot の PR。`.github/dependabot.yml`・週次・まとめて 1 PR）。
//   ⚠ **緑だからといって、そのまま入れない。**次を見る。
//     SHA が、コメントのタグを実際に指しているか   ⚠ **ここだけは、この検査も CI も見ていない**
//     リリースノート（メジャーが上がるとき）        既定値の変更は、検査を通り抜けることがある
//     `--links-new` が「origin/main と比べた」と言っているか
//                                                  checkout の既定が変わると、比べる相手を見失う（一度落ちた）
//     実描画が通っているか                          静的検査は DOM の壊れを見つけられない
//
//   SHA の照合（⚠ annotated tag は一段たどる。1 行目が返すのは、タグ自身の SHA のことがある）:
//     gh api repos/actions/checkout/git/ref/tags/<タグ> -q '.object.sha + " " + .object.type'
//     gh api repos/actions/checkout/git/tags/<上の SHA> -q .object.sha      type が "tag" のときだけ
//
//   ⚠ **Playwright は Dependabot では上がらない。**⚠ `check.yml` の `PLAYWRIGHT_VERSION` を手で上げ、
//     CONTRIBUTING.md の版も揃える（下で突き合わせている）。
head("8. CI の固定");
{
  const wf = FLOWS.map((f) => f.raw).join("\n");
  if (!wf) bad(`${FLOW_DIR} に流れが 1 つも無い`);
  else {
    const uses = [...wf.matchAll(/uses:\s*([^\s#]+)/g)].map((m) => m[1]);
    if (!uses.length) bad("workflow に uses が1つも無い（この検査が何も見ていない）");
    // 同じリポジトリの、在る流れを呼ぶ行だけは、SHA が要らない（その commit の物が使われる）
    const own = FLOWS.map((f) => `./${FLOW_DIR}/${f.file}`);
    const loose = uses.filter((u) => !/@[0-9a-f]{40}$/.test(u) && !own.includes(u));
    loose.length
      ? bad(`Action が SHA で固定されていない: ${loose.join("、")}（タグは動かせる）`)
      : ok(`Action は全部 SHA で固定されている（${uses.filter((u) => !own.includes(u)).length} 箇所）`);

    // ⚠ 版の出どころは workflow の env 1か所だけ。入れる版とキャッシュのキーの両方が
    //   これを見る。**別々に書くと「別の版のブラウザを、この版のキーで拾う」がいつか起きる。**
    const pin = /PLAYWRIGHT_VERSION:\s*"?(\d+\.\d+\.\d+)"?/.exec(wf)?.[1];
    if (!pin) bad("workflow に PLAYWRIGHT_VERSION が x.y.z で定義されていない");
    else {
      // 版を書いている箇所が、env の参照以外に無いこと（出どころを2つ持たない）
      const direct = [...wf.matchAll(/playwright@(?!\$\{\{)([^\s]+)/g)].map((m) => m[1]);
      direct.length
        ? bad(`Playwright の版を env 以外にも書いている: ${direct.join("、")}`
            + `（出どころは PLAYWRIGHT_VERSION だけにする）`)
        : ok(`Playwright の版は1か所で固定されている（${pin}）`);

      // ⚠ **手順書は、その 1 か所を見られない。** 人が読んで手で打つものなので、
      //   版を書き写すしかない。掟「やむを得ず2つ持つときは、機械で突き合わせる」。
      //   ⚠ ここがずれると**手元では通るのに CI で落ちる／その逆**が起きる。
      //   ⚠ Dependabot は Playwright を上げないので、**手で上げたときにだけずれる**。
      //     つまり、ずれるのは決まって人が急いでいるときになる。
      const guide = await readFile(join(ROOT, "CONTRIBUTING.md"), "utf8").catch(() => "");
      const inGuide = [...guide.matchAll(/playwright@(\d+\.\d+\.\d+)/g)].map((m) => m[1]);
      if (!inGuide.length) bad("CONTRIBUTING.md に playwright の版が書かれていない（手順が版なしになっている）");
      else {
        const off = [...new Set(inGuide)].filter((v) => v !== pin);
        off.length
          ? bad(`CONTRIBUTING.md の Playwright が CI と違う: 手順 ${off.join("、")} / CI ${pin}`
              + `（手元と CI で別の版になる）`)
          : ok(`CONTRIBUTING.md の Playwright が CI と揃っている（${pin}・${inGuide.length} 箇所）`);
      }
    }

  // ── node の版（⚠ 手元は mise.toml、⚠ CI は setup-node）─────────────
  // ⚠ **2026-10-16 に足した。**⚠ 手元の node は、⚠ 入れた道具しだいで勝手に新しくなる
  //   （⚠ 実測: Arch の pacman の node は 26、⚠ CI は 22）。⚠ `mise.toml` で手元を CI に揃える。
  // ⚠ **出どころが 2 つになる。**⚠ setup-node は `mise.toml` を読まない。
  //   掟「やむを得ず2つ持つときは、機械で突き合わせる」（上の Playwright と同じ形）。
  //   ⚠ ずれると、⚠ **手元では通るのに CI で落ちる／その逆**が起きる。
  {
    const mise = await readFile(join(ROOT, "mise.toml"), "utf8").catch(() => "");
    const want = /^\s*node\s*=\s*"([^"]+)"/m.exec(mise)?.[1];
    if (!want) bad("mise.toml に node の版が書かれていない（手元の node が CI と揃わない）");
    else {
      const inCi = [...wf.matchAll(/node-version:\s*"?([^"\s]+)"?/g)].map((m) => m[1]);
      if (!inCi.length) bad("CI に node-version が無い（mise.toml と突き合わせる相手が居ない）");
      else {
        const off = [...new Set(inCi)].filter((v) => v !== want);
        off.length
          ? bad(`mise.toml の node が CI と違う: mise.toml ${want} / CI ${off.join("、")}`
              + `（手元と CI で別の版になる）`)
          : ok(`mise.toml の node が CI と揃っている（${want}・CI ${inCi.length} 箇所）`);
      }
    }
  }
  }
}

// ============================================================
// ⚠ CI と実描画の回し方（⚠ 元は「9. 画面の言葉」の中にあった）
// ============================================================
// ⚠ **`test/check.mjs` から逐語で移しただけ**（2026-08-24。hidetzu/konjaku#232 の 4 本目）。
//   ⚠ **1 文字も変えていない。**
//
// ⚠ **なぜここへ来たか**: ⚠ **「9. 画面の言葉」の中に、⚠ 届け方が 7 件混ざっていた。**
//   ⚠ **節 8（CI の固定）と節 9 に、⚠ 同じ主題が分かれて入っていた**
//     （⚠ どちらも「必須チェックの名前を名乗るジョブが居るか」を見ている）。
//   ⚠ **画面の言葉の話ではない。**⚠ **検査そのものが、⚠ 走る形になっているか。**

// ── 年代のタイルを、⚠ 実描画が塞いでいないか ────────────────────
// ⚠ **2026-08-22 に踏んで、⚠ 主張ごと入れ替えた**（hidetzu/konjaku#191）。
// ⚠ **前はここで「アプリが読む年代 ⊆ 塞ぐ一覧」を見ていた**（＝全部塞げ、という主張）。
//   ⚠ **それが間違いだった。**⚠ **「その年代の写真があるか」は、⚠ タイルが返るかで決まる**。
//     ⚠ **塞ぐと、⚠ 実在しない年代まで「ある」ことになる。**
//   ⚠ **実測（2026-08-22・48 件に当てた）**: 軽井沢のバッジが
//     ⚠ **「1974–78年から見られる（1年代）」→「1936–42年から見られる（7年代）」**に化けた。
//     ⚠ **夢の島は 6年代 → 7年代。**⚠ **どちらも検査は緑のまま通った。**
//     ⚠ **「年代を動かす操作パネル」は、⚠ 帯が変わって待ちが成立せず落ちた。**
// ⚠ **いまの主張は逆。**⚠ **年代のタイルを、⚠ 1 つも塞いでいないこと。**
{
  const eras = await readFile(join(ROOT, "public/infra/past/gsi-photos.js"), "utf8");
  const lib  = await readFile(join(ROOT, "test/render/lib.mjs"), "utf8");
  const block = /const LAYERS = \{([\s\S]*?)\n\};/.exec(eras);
  const ids = block ? [...block[1].matchAll(/\blayer:\s*"([^"]+)"/g)].map((m) => m[1]) : [];
  // ⚠ **塞いでいる本体だけを見る**（⚠ `ERA_TILE_IDS` は数える物差しなので、⚠ 宣言はあってよい）
  const fn = /export const stubMapPictures = async \(page\) => \{([\s\S]*?)\n\};/.exec(lib);
  if (!ids.length) {
    bad("public/infra/past/gsi-photos.js から年代の写真の名を 1 つも拾えなかった（⚠ この検査は何も見ていない）");
  } else if (!fn) {
    bad("test/render/lib.mjs の stubMapPictures を読めなかった（⚠ この検査は何も見ていない）");
  } else if (/ERA_TILE_IDS/.test(fn[1])) {
    bad("実描画が年代のタイルを塞いでいる"
      + "（⚠ **塞ぐと、⚠ 実在しない年代まで「撮影されている」ことになる。**"
      + "⚠ 実測: 軽井沢が 1年代 → 7年代 に化け、⚠ 検査は緑のまま通った）");
  } else {
    ok(`実描画は年代のタイルを塞いでいない（アプリが読む ${ids.length} 年代は、実物を取りに行く）`);
  }
}

// ── 字の控えが、使えないときに元の道へ戻るか ──────────────────────
// 字が無いか違うと、実描画が測る寸法が変わる。控えは速くするだけのもので、使えなければ --with-deps で取る。
{
  const yml = await readFile(join(ROOT, ".github/workflows/check.yml"), "utf8");
  const job = yml.split(/^  render-run:\n/m)[1]?.split(/^  \S/m)[0].split("\n").filter((l) => !/^\s*#/.test(l)).join("\n") ?? "";
  const at = (text) => job.indexOf(text), step = (name) => job.split(/^ {6}- /m).find((x) => x.startsWith(`name: ${name}\n`)) ?? "";
  const install = step("ブラウザと、その依存（フォント含む）"), verify = step("日本語の字が入ったか"), broken = [];
  if (!install.includes("DEPS: ${{ steps.cached.outputs.ok != 'yes' && '--with-deps' || '' }}") || !/timeout 360 npx playwright install \$DEPS chromium/.test(install))
    broken.push("控えから入れ終えたとき以外に、--with-deps で取っていない");
  if (!/for i in 1 2 3; do/.test(install) || /^ {8}if:/m.test(install)) broken.push("取り直しの 3 回が無いか、段に条件が付いた");
  if (!/key: ci-fonts-ubuntu\$\{\{ steps\.os\.outputs\.version \}\}-playwright\$\{\{ env\.PLAYWRIGHT_VERSION \}\}/.test(job)) broken.push("控えの鍵に、Ubuntu と Playwright の版が入っていない");
  if (!/::error::[^\n]*\n\s*exit 1/.test(verify) || /^ {8}(if|continue-on-error):/m.test(verify)
    || !(at("name: ブラウザと") < at("name: 日本語の字が入ったか") && at("name: 日本語の字が入ったか") < at("node test/render.mjs"))) broken.push("字が無いまま、検査が流れうる");
  // 控えを作る段を、作り物の包みで流す。作れなかったときは、フォルダごと無いこと（空でも在ると、空の控えができて、作り直されない）
  for (const [debs, kept] of [[["fonts-a.deb", "xfonts-b.deb"], 3], [["fonts-a.deb"], 0], [[], 0]]) {
    const home = mkdtempSync(join(tmpdir(), "ci-fonts-")), box = join(home, ".cache/ci-fonts"), archives = join(home, "archives");
    try {
      mkdirSync(archives); mkdirSync(join(home, "bin"));
      for (const f of [...debs, "other.deb"]) writeFileSync(join(archives, f), f);
      writeFileSync(join(home, "font.ttf"), "x");
      writeFileSync(join(home, "bin/dpkg-query"), `#!/bin/sh\necho ${join(home, "font.ttf")}\n`, { mode: 0o755 });
      const script = verify.split("run: |\n")[1]?.replaceAll("/var/cache/apt/archives", archives) ?? "exit 9";
      execFileSync("bash", ["-e", "-c", script], { env: { PATH: `${join(home, "bin")}:${process.env.PATH}`, HOME: home, HIT: "" }, stdio: "ignore" });
      const got = existsSync(box) ? readdirSync(box).length : 0;
      if (got !== kept || existsSync(box) !== kept > 0) broken.push(`包みが ${debs.length} 個のとき、控えが ${existsSync(box) ? `${got} 個` : "無い"}`);
    } catch (e) { broken.push(`包みが ${debs.length} 個のとき、段が落ちた（${e.message.split("\n")[0].slice(0, 80)}）`); }
    finally { rmSync(home, { recursive: true, force: true }); }
  }
  broken.length
    ? bad(`CI の字の用意: ${broken.join(" ／ ")}`)
    : ok("CI の字は、控えが使えなければ --with-deps で取り、入ったことを見てから検査を流す");
}

// ── 必須チェックの名前を、⚠ 名乗るジョブが居るか ──────────────────
// ⚠ **2026-08-22 に踏んだ**（hidetzu/konjaku#190）。⚠ **実描画を matrix に分けると、
//   ⚠ ジョブ名が `実描画 top/core` のように変わる。**⚠ **必須チェックは名前で照合するので、
//   ⚠ 名乗る者が居なくなると、⚠ 報告が来ないまま PR が永久に待ちになる**（⚠ 落ちるのではない）。
// ⚠ **ruleset は repo の中に無いので、⚠ 名前をここに控えて突き合わせる。**
//   ⚠ **これは「ruleset がそうなっている」ことの検証ではない。**⚠ 片側しか見ていない。
//   ⚠ **ruleset を変えるときは、⚠ ここも一緒に直す。**
{
  const yml = await readFile(join(ROOT, ".github/workflows/check.yml"), "utf8");
  // ⚠ **`name:` の字をそのまま拾う**（⚠ ジョブの id ではない。⚠ 照合されるのは name のほう）
  //   PR でじかに動く流れだけを見る。paths などで絞った流れは、起動しない PR があるので数えない
  const names = FLOWS.filter((f) => /^on:\n(?:[ ].*\n|\n)*?  pull_request:[ ]*\n(?! {4})/m.test(f.text)).flatMap((f) => f.jobs.map((j) => j.name));
  const twice = GATES.filter((c) => names.filter((n) => n === c).length > 1);
  const missing = GATES.filter((c) => !names.includes(c));
  // ⚠ **0 件で緑にしない**（2026-08-24。⚠ **わざと壊して分かった**）。
  //   ⚠ `REQUIRED_CHECKS` を空にしたら、⚠ **「0 件」と名乗って緑になった。**
  //   ⚠ **落ちない。**⚠ **確かめる相手が居なくなるだけなので、⚠ 気づけない。**
  //   ⚠ **移設で持ち込んだものではない。**⚠ **元からあった穴。**⚠ 見つけたので塞ぐ。
  if (!REQUIRED_CHECKS.length) {
    bad("必須チェックの一覧が空（⚠ この検査が何も見ていない）"
      + "。⚠ ruleset「main を守る」が要求している名前を、⚠ ここに控える");
  } else if (missing.length) {
    bad(`必須チェックの名前を名乗るジョブが居ない: ${missing.join(" / ")}`
      + "（⚠ **落ちるのではなく、⚠ 報告が来ないまま永久に待ちになる。**"
      + "⚠ ジョブ名を変えたなら、⚠ ruleset と、⚠ この検査の一覧も直す）");
  } else if (twice.length) {
    bad(`必須チェックの名前を、2 つのジョブが名乗っている: ${twice.join(" / ")}（どちらの結果で通ったのか分からない）`);
  } else {
    ok(`必須チェックの名前を、それぞれジョブが名乗っている（${REQUIRED_CHECKS.length} 件と、まだ必須でない ${NOT_YET_REQUIRED.length} 件）`);
  }
  // ⚠ **門番は `always()` でないと、⚠ 上が落ちたときに黙る**（⚠ そこが永久待ちの入口）
  const gate = /^  render:\n(?:.*\n)*?    if: >-\n((?:\s+.*\n)+?)\s{4}runs-on:/m.exec(yml);
  if (!gate) {
    bad("実描画の門番（jobs.render）の実行条件を読めなかった（⚠ この検査が何も見ていない）");
  } else if (!/always\(\)/.test(gate[1])) {
    bad("実描画の門番が always() で走らない"
      + "（⚠ **上の段が落ちると、⚠ 必須チェックの報告が来ないまま永久に待ちになる**）");
  } else {
    ok("実描画の門番は、上が落ちても必ず結果を返す（always()）");
  }
}

// ── main で画面の検査を飛ばすとき、門番がわけを確かめるか ──────────────
// 飛ばしてよいかは scripts/render-skip.mjs が決める（崩した形は test/unit/render-skip.test.mjs）。ここは、つなぎ方を見る。
{
  const yml = await readFile(join(ROOT, ".github/workflows/check.yml"), "utf8");
  const job = (id) => yml.split(new RegExp(`^  ${id}:\\n`, "m"))[1]?.split(/^  [\w-]+:\n/m)[0].split("\n").filter((l) => !/^\s*#/.test(l)).join("\n") ?? "";
  const plan = job("render-plan"), gate = job("render"), broken = [];
  if (!plan.includes("TESTED: ${{ steps.skip.outcome == 'success' && steps.skip.outputs.tested || 'no' }}")
    || !plan.includes('if [ "$EVENT" = "push" ] && [ "$TESTED" = "yes" ]; then')) broken.push("確かめられなかった回を、飛ばしうる");
  if (!/if: github\.event_name == 'push' && needs\.render-plan\.outputs\.run != 'yes'\n(?: {8}.*\n)*? {8}run: node scripts\/render-skip\.mjs --require\n/.test(gate)
    || /continue-on-error/.test(gate)) broken.push("門番が、飛ばしたわけを確かめ直していない");
  // 続けて入れた 2 本目は、main の前の commit から木を合わせ直す。計画と門番の両方に、前の commit が要る
  for (const [name, body] of [["計画", plan], ["門番", gate]])
    if (!/^ {10}fetch-depth: 0$/m.test(body.split("render-skip.mjs")[0])) broken.push(`${name}が、main の前の commit を取っていない`);
  // 門番の字をそのまま流す。[できごと, 計画, 回すか, わけ, 結果, 緑か]
  const script = /- name: 実描画が全部通ったか\n[\s\S]*?run: \|\n([\s\S]*)$/.exec(gate)?.[1] ?? "exit 9";
  for (const [EVENT, PLAN, RUN, SKIP, RESULT, green] of [
    ["push", "success", "yes", "skipped", "success", true], ["push", "success", "yes", "skipped", "failure", false],
    ["push", "success", "no", "success", "skipped", true], ["push", "success", "no", "failure", "skipped", false],
    ["push", "success", "no", "skipped", "skipped", false], ["push", "failure", "", "success", "skipped", false],
    ["push", "success", "", "", "skipped", false], ["pull_request", "success", "no", "skipped", "skipped", true],
    ["pull_request", "success", "yes", "skipped", "skipped", false], ["pull_request", "failure", "", "skipped", "skipped", false]]) {
    let passed = true;
    try { execFileSync("bash", ["-e", "-c", script], { env: { PATH: process.env.PATH, EVENT, PLAN, RUN, SKIP, RESULT }, stdio: "ignore" }); } catch { passed = false; }
    if (passed !== green) broken.push(`${EVENT} 計画=${PLAN} 回すか=${RUN} わけ=${SKIP} 結果=${RESULT} で、門番が${passed ? "緑" : "赤"}`);
  }
  broken.length
    ? bad(`main で画面の検査を飛ばす形: ${broken.join(" ／ ")}`)
    : ok("main で画面の検査を飛ばすのは、わけを確かめられた回だけ（門番がもう一度確かめ、10 通りで緑と赤が合う）");
}

// ── PR ではじかに、ほかでは check.yml から呼ばれて動く流れの、つなぎ方 ──────────────
// 呼ぶ段の結果は、中のジョブをまとめた物になる。中に飛ばせるジョブがあると、流れていないのに緑になり、そのまま本番に出うる。
for (const [id, label] of [["static", "静的と検索を呼ぶ"], ["unit", "計算の検査を呼ぶ"]]) {
  const file = `${id}.yml`, flow = FLOWS.find((f) => f.file === file), broken = [];
  const caller = FLOWS.find((f) => f.file === "check.yml")?.jobs.find((j) => j.id === id)?.body.trimEnd();
  if (!flow?.jobs.length) broken.push("読めない");
  else {
    if (!/^on:\n  pull_request:\n  workflow_call:\n\n/m.test(flow.text)) broken.push("起動が、絞らない PR と、呼ばれたときの 2 つでない");
    if (!/^permissions:\n  contents: read\n\n/m.test(flow.text) || flow.text.match(/permissions:/g).length !== 1) broken.push("許しが contents: read だけでない");
    if (/secrets/.test(flow.text)) broken.push("秘密を使っている");
    if (!flow.text.includes(`  group: ${id}-\${{ github.event.pull_request.number || github.run_id }}\n  cancel-in-progress: \${{ github.event_name == 'pull_request' }}\n`)) broken.push("ほかの実行を止めるか、待ち合う");
    for (const j of flow.jobs) if (/^ {4}(if|needs|continue-on-error|strategy):/m.test(j.body)) broken.push(`${j.id} が、飛ぶか、落ちても緑になりうる`);
  }
  if (caller !== `    name: ${label}\n    if: github.event_name != 'pull_request'\n    uses: ./${FLOW_DIR}/${file}`) broken.push("呼ぶ段が、PR 以外で必ず呼ぶ形でないか、余計な物を渡している");
  broken.length
    ? bad(`${file}: ${broken.join(" ／ ")}`)
    : ok(`${file} は、PR ではじかに、ほかでは呼ばれて動く（中の ${flow.jobs.length} つは飛ばず、秘密は渡さない）`);
}
{
  const text = FLOWS.find((f) => f.file === "static.yml")?.text ?? "", unit = FLOWS.find((f) => f.file === "unit.yml")?.text ?? "";
  // 足したリンクを見るのは、このリポジトリの枝からの PR だけ（知らない人が書いた宛先へ、CI から出ない）
  text.includes("          LINKS: ${{ github.event_name == 'pull_request' && github.event.pull_request.head.repo.full_name == github.repository && format('--links-new=origin/{0}', github.event.pull_request.base.ref) || '' }}\n        run: node test/check.mjs ${LINKS:+\"$LINKS\"}\n")
    && text.match(/links-new/g).length === 1
    ? ok("足したリンクを見るのは、このリポジトリの枝からの PR だけ")
    : bad("足したリンクを見る相手が、このリポジトリの PR だけでない");
  // 必須でないうちに静的検査から外すと、計算が壊れていても入れられる
  const both = /^await import\("\.\/unit\/run\.mjs"\);/m.test(readFileSync(join(ROOT, "test/check.mjs"), "utf8"));
  /^ {6}- run: node test\/unit\/run\.mjs$/m.test(unit) && both
    ? ok("計算の検査は、unit.yml でも、静的検査の中でも流れる")
    : bad(`計算の検査が、${both ? "unit.yml" : "静的検査の中"}で流れない`);
}

// ── v0.1.0 を出す段が、⚠ β 版を出さないか ────────────────────────
// ⚠ **2026-08-29 に足した**（Owner 判断。`docs/adr/0070`）。
// ⚠ **ここが守っているのは 2 つ。**
//   ⚠ ① **利用者がいる β 版（`konjaku`）を、⚠ この段が出してしまわないこと。**
//      ⚠ `-c wrangler.next.jsonc` を外すと、⚠ 既定の `wrangler.jsonc` が読まれて β 版が出る。
//      ⚠ **落ちない。**⚠ **成功して、⚠ 利用者のいる側が入れ替わる**（`docs/adr/0047` の観測が壊れる）。
//   ⚠ ② **検査が緑になる前に出さないこと。**⚠ 門番 3 つの後ろに居ること。
// ⚠ **`develop` が push のトリガに居ることも、⚠ ここで見る。**
//   ⚠ **居ないと、⚠ この段は一度も走らない**（⚠ 落ちるのではなく、⚠ 黙って何も起きない）。
// ⚠ **コメントを先に落とす**（`CLAUDE.md` §5）。⚠ **落とさないと、⚠ 上に書いた注記の字面を拾う。**
{
  const raw = await readFile(join(ROOT, ".github/workflows/check.yml"), "utf8");
  // ⚠ **行頭が `#` の行だけ落とす**（⚠ `run:` の中の bash のコメントも、⚠ 一緒に落ちてよい）
  const cleaned = raw.split("\n").filter((l) => !/^\s*#/.test(l)).join("\n");
  // ⚠ **最後のジョブを切り出せるように、⚠ 番人を足す**（⚠ 次のジョブの頭を目印にしているため）
  const scan = cleaned + "\n  __end__:\n";
  const jobs = [...scan.matchAll(/^  ([\w-]+):\n([\s\S]*?)(?=^  [\w-]+:\n)/gm)]
    .map(([, id, body]) => ({ id, body, name: /^    name:\s*(.+?)\s*$/m.exec(body)?.[1] ?? null }));

  // ⚠ **トリガ**（⚠ ここが `main` を含まないと、⚠ 出す段が一度も呼ばれない）
  //   ⚠ **2026-09-01 に `develop` を消した**（`docs/adr/0082`）。⚠ **枝は `main` の 1 本だけ。**
  const push = /^on:\n(?:.*\n)*?  push:\n((?:\s{4}.*\n)+)/m.exec(cleaned)?.[1] ?? "";
  /\bmain\b/.test(push)
    ? ok("push のトリガに main が居る（⚠ いまの主線。ここでしか全部は回らない）")
    : bad("push のトリガに main が居ない"
        + "（⚠ **落ちるのではなく、⚠ 取り込んだあとの検査も、⚠ 出す段も、⚠ 黙って何も走らない**）");

  // ⚠ **2026-09-01 に `deploy-next` → `deploy` へ**（`docs/adr/0080`）。
  //   ⚠ **器が 1 つになったので、⚠ 出す先も 1 つ。**
  const dep = jobs.find((j) => j.id === "deploy");
  if (!dep) {
    bad("本番を出すジョブ（jobs.deploy）が居ない（⚠ この検査が何も見ていない）");
  } else {
    // ⚠ ① **出す先。**⚠ **設定は `wrangler.jsonc` の 1 つだけ。**
    //   ⚠ **`-c` で別の設定を渡していないこと**（⚠ 渡す相手がもう無い。⚠ 渡していたら消し忘れ）。
    const calls = [...dep.body.matchAll(/^\s*run:\s*(.*wrangler.*)$/gm)].map((m) => m[1]);
    if (!calls.length) {
      bad("出すジョブに wrangler の呼び出しが無い（⚠ この検査が何も見ていない）");
    } else {
      const loose = calls.filter((c) => /\s-c\s/.test(c));
      loose.length
        ? bad(`出すジョブが、別の設定を渡している: ${loose.join(" ／ ")}`
            + "（⚠ **本番の設定は `wrangler.jsonc` の 1 つだけ。**⚠ **渡す相手はもう無い**）")
        : ok(`出すのは本番（konjaku）だけ（wrangler の呼び出し ${calls.length} 箇所）`);
      // ⚠ **版は env の 1 か所**（⚠ Playwright と同じ。⚠ `npx wrangler` だと、その日の最新が降る）
      const pinned = calls.every((c) => /wrangler@\$\{\{\s*env\.WRANGLER_VERSION\s*\}\}/.test(c));
      const ver = /WRANGLER_VERSION:\s*"?(\d+\.\d+\.\d+)"?/.exec(cleaned)?.[1];
      (pinned && ver)
        ? ok(`wrangler の版は env の1か所で固定されている（${ver}）`)
        : bad(`wrangler の版が1か所で固定されていない（env=${ver ?? "無し"}）`
            + "（⚠ **配信の道具が、⚠ こちらの差分なしに入れ替わる**）");
    }

    // ⚠ ② **門番の後ろ。**⚠ **id を字で書かず、⚠ 必須チェックの名前から引く**
    //   （⚠ ジョブ名を変えたときに、⚠ ここだけ古くならないようにする）
    //   別の流れに在る物は、その流れを呼ぶジョブを待つ。
    const waitFor = (n) => jobs.find((j) => j.name === n)?.id
      ?? jobs.find((j) => FLOWS.some((f) => f.jobs.some((x) => x.name === n) && j.body.includes(`    uses: ./${FLOW_DIR}/${f.file}\n`)))?.id;
    const found = GATES.map(waitFor).filter(Boolean), gateIds = [...new Set(found)];
    const needs = /^    needs:\s*\[([^\]]*)\]/m.exec(dep.body)?.[1].split(",").map((s) => s.trim()) ?? [];
    const notWaited = gateIds.filter((id) => !needs.includes(id));
    if (found.length !== GATES.length) {
      bad("必須チェックの名前から、ジョブの id を引けなかった（⚠ この検査が何も見ていない）");
    } else if (notWaited.length) {
      bad(`出す段が、検査を待っていない: ${notWaited.join(" / ")} を needs に持たない`
        + "（⚠ **赤のまま出る**）");
    } else {
      ok(`出す段は、検査 ${found.length} 件が全部緑のときだけ走る（needs: ${needs.join(", ")}）`);
    }

    // 実描画を飛ばした回は、GitHub がこの段まで飛ばさないように、条件を自分で書いている。書くなら、待つ物の全部に緑を求めること
    {
      const text = /^    if:\s*(.+?)\s*$/m.exec(dep.body)?.[1] ?? "";
      const loose = gateIds.filter((id) => !text.includes(`needs.${id}.result == 'success' &&`));
      loose.length || !/^\$\{\{ !cancelled\(\) && /.test(text)
        ? bad(`出す段の条件が、検査の緑を求めていない: ${loose.join(" / ") || text}`)
        : ok(`出す段は、画面の検査を飛ばした回も、${gateIds.join(" と ")} の緑を確かめてから走る`);
    }

    // ⚠ **`main` への push に閉じているか**（2026-09-01。`docs/adr/0081`）。
    //   ⚠ **前は `develop` だった。**⚠ **取り込む操作と、⚠ 出す操作が同じだった。**
    //   ⚠ **見ている主張は変えていない**: ⚠ **1 つの枝への push だけ。**⚠ **PR では走らない**
    //     （⚠ PR で走ると、⚠ fork へ秘密を晒す口になる）。
    const cond = /^    if:\s*(.+?)\s*$/m.exec(dep.body)?.[1] ?? "";
    (/refs\/heads\/main/.test(cond) && /event_name\s*==\s*'push'/.test(cond))
      ? ok("出す段は main への push でだけ走る")
      : bad(`出す段の実行条件が main への push に閉じていない: ${JSON.stringify(cond)}`
          + "（⚠ **PR で走ると、⚠ fork からの PR に秘密を渡す口になる**）");



    // ⚠ **出す枝は 1 つだけ**（2026-09-01。`docs/adr/0082`）。
    //   ⚠ **`||` で枝を足すと、⚠ どこから出たのかが追えなくなる。**
    //   ⚠ **大きな開発の枝を切っても、⚠ そこからは出さない。**
    /\|\||&&\s*github\.ref[\s\S]*github\.ref/.test(cond)
      ? bad(`出す段の枝が 1 つでない: ${JSON.stringify(cond)}`
          + "（⚠ **どこから本番が出たのかが追えなくなる**）")
      : ok("出す段の枝は 1 つだけ（⚠ どこから出たのかが追える）");

    // ⚠ **印を残す段が在り、⚠ 出たことを確かめた後に居ること**（⚠ 順を入れ替えない）。
    //   ⚠ **先に打つと、⚠ 出ていないものに「出た」の印が付く。**
    {
      const levels = [...dep.body.matchAll(/^      - name:\s*(.+?)\s*$/gm)].map((m) => m[1]);
      const verification = levels.findIndex((n) => /出たものが、手元と同じか/.test(n));
      const mark = levels.findIndex((n) => /版の印/.test(n));
      mark < 0
        ? bad("出したあと、⚠ 版の印を残す段が無い（⚠ 戻す先を言えない）")
        : verification < 0
          ? bad("出たものを確かめる段が無い（⚠ この検査が何も見ていない）")
          : mark < verification
            ? bad(`版の印が、⚠ 出たことを確かめる前に来ている（${levels.join(" → ")}）`
                + "（⚠ **出ていないものに「出た」の印が付く**）")
            : ok(`版の印は、⚠ 出たことを確かめた後に残す（${levels[verification]} → ${levels[mark]}）`);

      // ⚠ **版は `public/about.html` の 1 か所から読むこと**（⚠ 数字を書き写さない）。
      //   ⚠ **コメントと `::error::` の字を落としてから見る**（2026-09-01。⚠ 実際に素通りした）。
      //     ⚠ **読む先を別のファイルへ変えても、⚠ 説明の字が残って通っていた**（`CLAUDE.md` §5）。
      //   ⚠ **見るのは、⚠ 実際に版を取り出している行だけ。**
      const tokenContent = (/- name:[^\n]*版の印[\s\S]*?(?=\n      - name:|$)/.exec(dep.body)?.[0] ?? "")
        .split("\n").filter((l) => !/^\s*#/.test(l) && !/::error::/.test(l)).join("\n");
      const extract = /v\[0-9\]\+\\\.\[0-9\]\+\\\.\[0-9\]\+'\s+(\S+)/.exec(tokenContent)?.[1] ?? "";
      extract === "public/about.html"
        ? ok("版は public/about.html の 1 か所から読む（⚠ 数字を 2 か所に持たない）")
        : bad(`版を読む先が public/about.html でない: ${extract || "読めない"}`
            + "（⚠ 数字が 2 か所になる。⚠ 静的検査 ⑱ が守っているのは about.html の 1 か所）");
      // ⚠ **既に在る印を打ち直さないこと**（⚠ 動かすと、⚠ 前に見た人と中身が変わる）。
      /打ち直さない|exit 0/.test(tokenContent)
        ? ok("同じ版の印が既に在れば、⚠ 打ち直さない")
        : bad("同じ版の印を打ち直しうる（⚠ 前にその印で見た人と、⚠ 中身が変わる）");
    }
    // ⚠ **出しっぱなしにしない。**⚠ 「デプロイが成功した」は「出ている」ではない（`CLAUDE.md` §1）
    // ⚠ **判定は走者が 1 か所で持つ**（⚠ 下でその `judge()` を直に呼んでいる）
    /scripts\/check-deploy\.mjs/.test(dep.body)
      ? ok("出したあと、配った実体を取り直して手元と突き合わせている")
      : bad("出したあと、⚠ 配った実体を確かめていない"
          + "（⚠ **「デプロイが成功した」は、⚠ 「出ている」ではない**）");

    // ⚠ **必須チェックにしない。**⚠ PR では走らないので、⚠ 必須にすると報告が来ず永久に待ちになる
    REQUIRED_CHECKS.includes(dep.name)
      ? bad(`出す段が必須チェックの一覧に入っている（${dep.name}）`
          + "（⚠ **PR では走らないので、⚠ 報告が来ないまま永久に待ちになる**）")
      : ok("出す段は必須チェックにしていない（⚠ PR では走らないため）");
  }
}


// ── 出したものの照合が、⚠ 何を許して何を許さないか ────────────────
// ⚠ **2026-08-29 に足した**（`docs/adr/0070`）。⚠ **初回の自動デプロイで、⚠ 実際に落ちた。**
//   ⚠ **`robots.txt` だけが 3 回とも違った。**⚠ **Cloudflare の Managed robots.txt が、
//     ⚠ こちらの `robots.txt` の前に `User-agent: *` ＋ `Allow: /` を挿入していた。**
//   ⚠ **例外を作ると、⚠ そこは誰も見なくなる。**⚠ **だから例外そのものを検査する。**
// ⚠ **走者の `judge()` を直に呼ぶ**（⚠ 字面を写さない。`CLAUDE.md` §3）。
//   ⚠ **読み込んでも外へは出ない**（⚠ 走者は「自分が起動されたときだけ」動く形にしてある）。
{
  const { judge, NOT_SERVED, PREPENDED, nextAction, compareDeploy, fetchFile, intervalMs, deadlineMs }
    = await import("../../scripts/check-deploy.mjs");

  // ⚠ **配られないものを、⚠ 「届いていない」と読まない**（⚠ `_headers` は 404 になる）
  NOT_SERVED.has("_headers")
    ? ok("配られないもの（_headers）は、照合の対象から外れている")
    : bad("_headers を照合しようとしている"
        + "（⚠ **Cloudflare が消費するので 404 になる。**⚠ **毎回落ちる**）");

  const cases = [
    ["中身が同じなら通る", judge("pages/top.js", "a=1\n", "a=1\n"), true],
    ["⚠ 1 バイト違えば落ちる", judge("pages/top.js", "a=1\n", "a=2\n"), false],
    ["⚠ 取れなかったら落ちる", judge("pages/top.js", "a=1\n", null), false],
    ["⚠ 前に足されただけの robots.txt は通る",
      judge("robots.txt", "User-agent: *\nDisallow: /\n",
        "# Cloudflare\nAllow: /\n\nUser-agent: *\nDisallow: /\n"), true],
    ["⚠ 中身が入っていない robots.txt は落ちる",
      judge("robots.txt", "User-agent: *\nDisallow: /\n", "# Cloudflare\nAllow: /\n"), false],
    ["⚠ robots.txt 以外は、前に足されたら落ちる",
      judge("index.html", "<p>x</p>", "<!--足された-->\n<p>x</p>"), false],
  ];
  const wrong = cases.filter(([, got, want]) => got.ok !== want).map(([label]) => label);
  wrong.length
    ? bad(`照合の判定が仕様どおりでない: ${wrong.join(" ／ ")}`)
    : ok(`照合の判定は、⚠ 許すものと許さないものを分けている（${cases.length} 通り）`);

  // ⚠ **例外に理由が書いてあること**（⚠ 空の許可を作らない。⚠ 増えたときに読み返せるように）
  const noWhy = [...PREPENDED].filter(([, why]) => !why || why.length < 20).map(([k]) => k);
  noWhy.length
    ? bad(`前に足されることを許しているのに、理由が書かれていない: ${noWhy.join(" ／ ")}`)
    : ok(`前に足されることを許しているものは、⚠ 全部に理由がある（${PREPENDED.size} 件）`);

  // ── 待ち方（2026-12-29。`docs/adr/0070` の追記）──
  // 出した直後は新旧が混ざって返る。一致したファイルが、次に古いほうへ戻ることもある。
  //   ゆるめると「たまたま 1 回そろった」で通り、きつくすると反映の遅れだけで赤くなる。
  // 各回の結果を順に渡し、「続ける」以外が出た回と、その答えを見る。1 回の取り直しは 9 秒とみなす。
  const runAll = (isMatch, total = 173) => {
    const attempt = [];
    for (let elapsedMs = 9000; elapsedMs < deadlineMs * 2; elapsedMs += intervalMs + 9000) {
      attempt.push(isMatch(attempt.length));
      const action = nextAction({ total, attempt, elapsedMs });
      if (action !== "続ける") return `${action}@${attempt.length}`;
    }
    return "終わらない";
  };
  const listItems = (...x) => (i) => x[i] ?? false;
  // 締め切りまで回せるのは 13 回（24 秒ごと。13 回目が 297 秒に終わり、次は間に合わない）
  const waitMethod = [
    ["続けて 2 回そろえば通る", runAll(listItems(true, true)), "通す@2"],
    ["1 回そろって戻ったら、数え直す", runAll(listItems(true, false, true, true)), "通す@4"],
    ["そろう・違うが交互なら、締め切りで赤", runAll((i) => i % 2 === 0), "赤@13"],
    ["ずっとそろわなければ（違う・取れない）、締め切りで赤", runAll(() => false), "赤@13"],
    ["締め切りの直前に 1 回だけそろっても、通さない", runAll((i) => i === 12), "赤@13"],
    ["締め切りの直前に続けて 2 回そろえば、通る", runAll((i) => i >= 11), "通す@13"],
    ["締め切りを過ぎてからそろっても、通さない",
      nextAction({ total: 173, attempt: [true, true], elapsedMs: deadlineMs }), "赤"],
    ["照合するファイルが 0 件なら赤", nextAction({ total: 0, attempt: [true, true], elapsedMs: 0 }), "赤"],
  ];
  const mismatches = waitMethod.filter(([, got, want]) => got !== want).map(([name, got, want]) => `${name}: ${got}（${want} のはず）`);
  mismatches.length
    ? bad(`照合の待ち方が仕様どおりでない: ${mismatches.join(" ／ ")}`)
    : ok(`照合は、全部そろった回が続けて 2 回で通り、締め切りで赤になる（${waitMethod.length} 通り）`);

  // 実際に回す側。外へは出ない（取り方と時計を差し替える）。
  //   a.js は 1 回目に一致し、2 回目に古いほうへ戻る。b.js は 1 回目だけ取れない。
  {
    const version = { "a.js": ["新", "古", "新", "新"], "b.js": [null, "新", "新", "新"] }, count = { "a.js": 0, "b.js": 0 };
    const record = [];
    let t = 0;
    const passed = await compareDeploy([["a.js", "新"], ["b.js", "新"]], (rel) => rel, {
      fetcher: async (rel) => { t += 4000; const body = version[rel][count[rel]++];
        return { body, place: "NRT", why: "HTTP 500" }; },
      now: () => t, waitFor: async (ms) => { t += ms; }, log: (l) => record.push(l) });
    const text = record.join("\n");
    passed && count["a.js"] === 4 && count["b.js"] === 4
      ? ok("照合は、一致したファイルも毎回取り直す（戻ったことを見逃さない）")
      : bad(`一致したファイルを取り直していない: 通った=${passed} 取った回数 ${JSON.stringify(count)}（4 ずつのはず）`);
    /a\.js: .*返ってきた [0-9a-f]{12} ／ 手元 [0-9a-f]{12} ／ 場所 NRT/.test(text) && /b\.js: .*HTTP 500/.test(text)
      ? ok("通らなかったものは、返ってきた中身のハッシュ・状態の番号・返した場所を残す")
      : bad(`通らなかった理由を見分けられない: ${text}`);

    // 1 回の取り直しが長引いても、締め切りで切る（10 秒かかる取得が 100 件 ＝ 1 回で 1000 秒）
    t = 0;
    const slow = await compareDeploy(Array.from({ length: 100 }, (_, i) => [`${i}.js`, "新"]), (rel) => rel, {
      fetcher: async () => { t += 10_000; return { body: "新", place: "NRT" }; },
      now: () => t, waitFor: async (ms) => { t += ms; }, log: () => {} });
    !slow && t <= deadlineMs + 10_000
      ? ok("1 回の取り直しが長引いても、締め切りで切って赤にする")
      : bad(`締め切りを越えて取り続けている: ${t / 1000} 秒・通った=${slow}`);
  }
  // 返らない取得を、待ち続けない（手元に、返事をしないサーバを立てる）
  {
    const srv = createServer(() => {}).listen(0, "127.0.0.1");
    await new Promise((r) => srv.once("listening", r));
    const answer = await Promise.race([fetchFile(`http://127.0.0.1:${srv.address().port}/`, { single: 200 }),
      new Promise((r) => { setTimeout(r, 3000, null).unref(); })]);
    srv.closeAllConnections(); srv.close();
    answer && answer.body === null && /返らない/.test(answer.why)
      ? ok("返らない取得は、時間で切って「取れなかった」にする")
      : bad(`返らない取得を待ち続けている: ${JSON.stringify(answer)}`);
  }
  // 出す段の上限に、待つ時間が収まること（出す時間のぶんを 3 分残す）
  {
    const y = await readFile(join(ROOT, ".github/workflows/check.yml"), "utf8");
    const minutes = Number(/^  deploy:[\s\S]*?^    timeout-minutes:\s*(\d+)/m.exec(y)?.[1]);
    minutes * 60_000 - deadlineMs >= 3 * 60_000
      ? ok(`照合の締め切り（${deadlineMs / 60_000} 分）は、出す段の上限（${minutes} 分）に収まる`)
      : bad(`照合の締め切り（${deadlineMs / 60_000} 分）が、出す段の上限（${minutes} 分）に近すぎる`
          + "（⚠ 上限で切られると、⚠ 何が違ったかが残らない）");
  }
}


// 実描画のケースが、書いてあるだけで何件か。走者を通さずに数える。
//   ケースを持つファイルは、実際に歩いて集める（一覧を書き写すと、足したときに数え漏らす）。
//   下のフォルダも歩く。歩かないと、下に置いた検査が流れなくても、数が合ってしまう。
async function writtenCount() {
  let itemCount = 0;
  for (const f of readdirSync(join(ROOT, "test/render"), { recursive: true }).map(String).filter((x) => x.endsWith(".mjs")))
    itemCount += (await import(pathToFileURL(join(ROOT, "test/render", f)).href)).CASES?.length ?? 0;
  return itemCount;
}

// ── 画面の検査を、置いただけで集められるか ─────────────────────────
// 走者は、集められないと流さずに止まる。ここでは、止まるわけを 1 つずつ出す。
{
  const { readCases } = await import(pathToFileURL(join(ROOT, "test/render-cases.mjs")).href);
  const { cases, problems } = await readCases();
  for (const p of problems) bad(`画面の検査を集められない: ${p}`);
  if (!problems.length) ok(`画面の検査は、フォルダを読んで全部集まる（${cases.length} 件。出していないファイル、0 件のファイル、同じ名は無い）`);
}

// ── lint の控えに、もう無いファイルが残っていないか ───────────────────
// ESLint は、無いファイルの行に気づかない。移したり消したりしたあとに、行だけが残る。
{
  const KNOWN = "eslint-suppressions.json";
  const files = Object.keys(JSON.parse(readFileSync(join(ROOT, KNOWN), "utf8")));
  const gone = files.filter((f) => !existsSync(join(ROOT, f)));
  if (!files.length) bad(`${KNOWN} を読めなかった（この検査が何も見ていない）`);
  else gone.length
    ? bad(`${KNOWN} に、もう無いファイルの行が残っている（${gone.length} 件）: ${gone.join("、")}`)
    : ok(`lint の控えに在るファイルは、全部在る（${files.length} ファイル）`);
}

// ── ベクトルの地図の見張り（週 1 回）が、壊れ方を見分けるか ──────────
// 外へは出ない。偽の返事で、緑 1 通りと赤 3 通りを見る。本番の描き方が変わって見張りが動かなくなったときも、ここで分かる。
{
  const { watch, requirements } = await import(pathToFileURL(join(ROOT, "test/vector-live-check.mjs")).href);
  const { map, tile } = await import(pathToFileURL(join(ROOT, "test/render/basemap-fake.mjs")).href);
  const reply = (wholeText) => async (_, { headers }) => {
    const [, a, b] = /bytes=(\d+)-(\d+)/.exec(headers.range).map(Number);
    return new Response(wholeText.subarray(a, b + 1), { status: 206, headers: { etag: '"a"' } });
  };
  // 偽物に在るのは、水面と町の名だけ
  const needed = requirements.filter(([name]) => ["水面", "町の名"].includes(name)), differences = [];
  for (const [caseName, fetchFile, required, expectation] of [
    ["読める", reply(map()), needed, "✓"],
    ["断られる", async () => new Response("", { status: 403 }), needed, "届かない"],
    ["通信が落ちる", async () => { throw new TypeError("fetch failed"); }, needed, "届かない"],
    ["地図でない中身", reply(Buffer.alloc(20000, 65)), needed, "形が違う"],
    ["層の名が全部違う", reply(map({ content: tile.unknownLayer })), needed, "層や項目が無い"],
    ["一部の層が無い", reply(map()), requirements, "層や項目が無い"],
  ]) {
    const textList = [], green = await watch({ fetchFile, needed: required, interval: 0, pending: [0], log: (s) => textList.push(s) });
    if (green !== (expectation === "✓") || !textList[0].includes(expectation) || textList.length !== (green ? 1 : 3)) differences.push(`${caseName}: ${textList.join(" ／ ")}`);
  }
  differences.length
    ? bad(`ベクトルの地図の見張りが、壊れ方を見分けない: ${differences.join(" ｜ ")}`)
    : ok("ベクトルの地図の見張りは、読めれば緑、届かない・形が違う・層や項目が無いは、やり直しても赤にする");
}

// ── 分けて回しても、⚠ 1 件も落ちないか ──────────────────────────
// ⚠ **2026-08-22 に足した**（hidetzu/konjaku#190）。
// ⚠ **`--shard=1/2` で分けたとき、⚠ 足して元に戻ることを見る。**
//   ⚠ **落ちるのではなく、⚠ 静かに減るのが怖い**（⚠ 減ったぶんは誰も検査しないまま緑になる）。
// ⚠ **走者に数えさせる**（`--count`）。⚠ **ここで別に数え直さない**（掟 §3）。
{
  const runner = join(ROOT, "test/render.mjs");
  // 走者が止まったときは 0 件と読む（止まるわけは、集める所の検査が言う）
  const count = (args) => Number(spawnSync(process.execPath, [runner, "--count", ...args],
    { encoding: "utf8" }).stdout.trim().split(/\s+/).pop());
  const bad3 = [];
  let seen = 0;
  // 知らない引数や、中身の無い引数では、止まる（--count を添えるので、止まらなくても画面は流れない）
  for (const args of ["--help", "--only", "--only="])
    if (spawnSync(process.execPath, [runner, "--count", args]).status !== 1) bad3.push(`${args} で止まらない`);
  // ⚠ **2026-09-01: β の suite を落とした**（`docs/adr/0080`）。⚠ 残るのは v0.1.0 だけ。
  for (const [suite, group] of [["next", "core"], ["next", "search"]]) {
    const whole = count([`--suite=${suite}`, `--group=${group}`]);
    seen += whole;
    for (const n of [2, 3, 4]) {
      let sum = 0;
      for (let i = 1; i <= n; i++)
        sum += count([`--suite=${suite}`, `--group=${group}`, `--shard=${i}/${n}`]);
      if (sum !== whole) bad3.push(`${suite}/${group} を ${n} 分割: ${sum} 件（全部で ${whole} 件）`);
    }
  }
  // ⚠ **足し算だけでは足りない**（2026-08-22 に踏んだ）。
  //   ⚠ **全体も同じ走者が数えているので、⚠ 全体からも同じだけ減ると気づけない。**
  //   ⚠ わざと 1 件落としてみたら、⚠ **この検査は緑のままだった。**
  // ⚠ **だから、⚠ ケースの一覧そのものと突き合わせる**（⚠ 走者を通さない道）。
  //   ⚠ **掟 §3 は「2 つ持つなら機械で突き合わせろ」。**⚠ これがその突き合わせ。
  const declared = await writtenCount();
  if (seen !== declared) {
    bad3.push(`走者が回すのは ${seen} 件だが、⚠ 書いてあるのは ${declared} 件`);
  }
  if (!seen) {
    bad("実描画のケースを 1 件も数えられなかった（⚠ この検査が何も見ていない）");
  } else if (bad3.length) {
    bad(`分けて回すと件数が合わない（${bad3.length} 件）: ${bad3.join(" ／ ")}`
      + "（⚠ **落ちるのではなく、⚠ 静かに減る。**⚠ 減ったぶんは誰も検査しない）");
  } else {
    ok(`分けて回しても 1 件も落ちない（${seen} 件 × 2・3・4 分割 ／ 書いてある ${declared} 件と一致）`);
  }
}

// ⚠ **「この画面だけが読む」の節は落とした**（2026-09-01。`docs/adr/0080`）。
//   ⚠ **suite が `next` の 1 つになり、⚠ 割り当てを間違えようが無い。**
//   ⚠ **2 つ目の suite を足したら、⚠ この検査も戻す**（⚠ 間違えると、⚠ 走らないまま緑になる）。

// ── 控えが、⚠ 返ってきたものをそのまま返すか ─────────────────────
// ⚠ **2026-08-22 に足した**（hidetzu/konjaku#191）。
// ⚠ **控えが状態を書き換えたら、⚠ 「その年代の写真があるか」の答えが変わる。**
//   ⚠ **404 を 200 にしてしまうと、⚠ 実在しない年代まで「撮影されている」ことになる**
//     （⚠ hidetzu/konjaku#211 で、⚠ 絵を偽って軽井沢が 1年代 → 7年代 に化けた）。
// ⚠ **控えはブラウザを知らない形にしてあるので、⚠ ここで直接動かせる。**
{
  const { createShelf } = await import(pathToFileURL(join(ROOT, "test/render/shelf.mjs")).href);
  const wrong4 = [];
  {
    // ⚠ **404 は 404 のまま**（⚠ 2 回目に別のものを渡しても、⚠ 控えが勝つ）
    const sh = createShelf();
    const a = await sh.get("u", async () => ({ status: 404, body: "x" }));
    const b = await sh.get("u", async () => ({ status: 200, body: "y" }));
    if (a.status !== 404 || b.status !== 404) wrong4.push(`404 が ${b.status} になった`);
    if (b.body !== "x") wrong4.push("控えたはずの中身が違う");
    const t = sh.stats();
    if (t.real !== 1 || t.replayed !== 1) wrong4.push(`数え方が違う: ${JSON.stringify(t)}`);
  }
  {
    // ⚠ **別の URL は、⚠ 別に取りに行く**（⚠ 全部を 1 つに混ぜない）
    const sh = createShelf();
    await sh.get("a", async () => ({ status: 200, body: "A" }));
    const b = await sh.get("b", async () => ({ status: 200, body: "B" }));
    if (b.body !== "B") wrong4.push("別の URL に、別のものが返っていない");
    if (sh.stats().real !== 2) wrong4.push("別の URL を取りに行っていない");
  }
  {
    // ⚠ **取りに行けなかったものは控えない**（⚠ 「取れなかった」を答えに変えない）
    const sh = createShelf();
    let threw = false;
    try { await sh.get("u", async () => { throw new Error("届かなかった"); }); }
    catch { threw = true; }
    if (!threw) wrong4.push("届かなかったのに、控えが黙って何かを返した");
    const after = await sh.get("u", async () => ({ status: 200, body: "後から取れた" }));
    if (after.body !== "後から取れた") wrong4.push("届かなかったことを控えてしまっている");
  }
  wrong4.length
    ? bad(`控えが、返ってきたものをそのまま返していない（${wrong4.length} 件）: ${wrong4.join(" ／ ")}`
        + "（⚠ **状態を書き換えると、⚠ 実在しない年代まで「ある」ことになる**）")
    : ok("控えは、返ってきたものをそのまま返す（404 のまま ／ URL ごとに別 ／ 失敗は控えない）");
}

// ── 回す先を決める口が、⚠ CI と同じ書き方で動くか ────────────────
// ⚠ **2026-08-22 に踏んだ**（hidetzu/konjaku#190）。
// ⚠ **`--json` を先に書くと、⚠ 範囲が `--json` だと解釈されて `git diff` が失敗し、
//   ⚠ 「分からなければ全部に倒す」規則で ⚠ **黙って全部走っていた。**
//   ⚠ **落ちない。**⚠ **安全な側に倒れるので、⚠ 気づけない。**
// ⚠ **`--files=` と `--all --json` は試したのに、⚠ CI が使う形だけ試していなかった。**
// ⚠ **だから、⚠ CI が実際に打つ形をそのまま試す。**
{
  const scope = join(ROOT, "test/render-scope.mjs");
  const run = (args) => execFileSync(process.execPath, [scope, ...args],
    { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  const wrong5 = [];
  // ⚠ **必ず「範囲を通る道」で試す**（2026-08-22 に 2 回踏んだ）。
  //   ⚠ **最初は `--files=` で試していて、⚠ わざと壊しても素通りした。**
  //   ⚠ **`--files=` は範囲を見ないので、⚠ 不具合のある道をそもそも通らない。**
  //   ⚠ **`HEAD...HEAD` は必ず在って、⚠ 必ず空。**⚠ だから答えは「回さない」で決まる。
  const EMPTY = "HEAD...HEAD";
  try {
    const out = run(["--json", EMPTY]);
    if (out !== "[]") {
      wrong5.push(`--json を先に書くと、⚠ 変更が無いのに「${out.slice(0, 50)}」と答える`);
    }
  } catch (e) { wrong5.push(`--json を先に書くと落ちる: ${String(e.message).slice(0, 60)}`); }
  // ⚠ **順番を変えても同じ答えか**（⚠ 引数の順に寄りかからない）
  try {
    const a = run(["--json", EMPTY]);
    const b = run([EMPTY, "--json"]);
    if (a !== b) wrong5.push(`引数の順で答えが変わる: 「${a.slice(0, 40)}」と「${b.slice(0, 40)}」`);
  } catch (e) { wrong5.push(`順を変えると落ちる: ${String(e.message).slice(0, 60)}`); }
  wrong5.length
    ? bad(`実描画を回す先を決める口が、CI と同じ書き方で動かない（${wrong5.length} 件）: `
        + wrong5.join(" ／ ")
        + "（⚠ **落ちるのではなく、⚠ 全部に倒れて黙って全部走る**）")
    : ok("実描画を回す先を決める口は、CI と同じ書き方でも、引数の順を変えても同じ答えを返す");
}

// ── CI の計画を全部足すと、書いてあるケースの全部になるか ──────────────
// 門番（check.yml の「実描画」）は、計画に載ったものしか知らない。計画から 1 本抜けても緑になる。
//   だから、CI が使う口から計画を取り、走者に数えさせて、足す。
{
  const scope = join(ROOT, "test/render-scope.mjs"), runner = join(ROOT, "test/render.mjs");
  const run = (file, args) => spawnSync(process.execPath, [file, ...args], { encoding: "utf8" }).stdout.trim();
  const isWritten = await writtenCount();
  const differences = [];
  let requestCount = 0;
  for (const [where, args] of [["main 向け", ["--all"]], ["PR 向け", ["--files=public/pages/top.js"]]]) {
    const plan = JSON.parse(run(scope, ["--json", ...args]));
    requestCount = plan.length;
    let sum = 0;
    const responders = new Map();
    for (const p of plan) {
      const n = Number(run(runner, ["--count", `--suite=${p.suite}`, `--group=${p.group}`,
        ...(p.shard ? [`--shard=${p.shard}`] : [])]).split(/\s+/).pop());
      if (!n) differences.push(`${where}: ${p.name} が 0 件`);
      sum += n;
      const k = `${p.suite}/${p.group}`;
      responders.set(k, [...(responders.get(k) ?? []), p.shard || "1/1"]);
    }
    // 件数が合っていても、同じ番号が 2 本あれば、ほかの番号が抜けている
    for (const [k, v] of responders) {
      const inTotal = Number(v[0].split("/")[1]);
      const needed = Array.from({ length: inTotal }, (_, i) => `${i + 1}/${inTotal}`);
      if ([...v].sort().join() !== needed.sort().join()) differences.push(`${where}: ${k} の分け方が ${v.join("、")}`);
    }
    if (sum !== isWritten) differences.push(`${where}: 計画を足すと ${sum} 件、書いてあるのは ${isWritten} 件`);
    for (const k of ["name", "id"])
      if (new Set(plan.map((p) => p[k])).size !== plan.length) differences.push(`${where}: ${k} が重なっている`);
  }
  differences.length
    ? bad(`CI の実描画の計画に、抜けか重なりがある: ${differences.join(" ／ ")}`)
    : ok(`CI の実描画の計画（${requestCount} 本）を足すと、書いてあるケースの全部になる`);
}

// ── ⚠ 「実描画が読まない」という主張を、⚠ 実物の import と突き合わせる ──
// ⚠ **2026-08-24 に踏んだ。**⚠ hidetzu/konjaku#232 で `check.mjs` を 11 本へ割ったとき、
//   ⚠ **`NO_RENDER` が `test/check.mjs` だけを挙げたままだった。**
//   ⚠ **落ちない。**⚠ **多く回す向きに倒れるので、⚠ CI は緑のまま。**
//   ⚠ **検査コードだけを触った PR でも、⚠ 実描画が 5 本（約 9 分）走っていた。**
//
// ⚠ **同じ轍を踏まないために、⚠ 一覧を突き合わせる相手を「別の道」で作る**
//   （`CLAUDE.md` §9）。⚠ **`render.mjs` の `import` を実際にたどる。**
//   ⚠ **`render-scope.mjs` の正規表現を読まない**（⚠ 読むと、⚠ 同じ字を 2 回見るだけになる）。
//
// ⚠ **聞く相手は、⚠ 決める口そのもの**（`--files=`）。⚠ **正規表現を写して真似しない。**
//
// ⚠ **見るのは 2 方向。**⚠ **効くのは 2 つ目のほう。**
//   ① 読まないファイル → ⚠ 回さないと答えること（⚠ 無駄に 9 分走らせない）
//   ② ⚠ **読むファイル → ⚠ 必ず回すと答えること**（⚠ **見張りが外れていないこと**）
{
  const { readFileSync: rfD, existsSync: exD, readdirSync: rdD } = await import("node:fs");
  const { resolve: resD, dirname: dirD, relative: relD } = await import("node:path");
  const SCOPE = join(ROOT, "test/render-scope.mjs");

  // ⚠ **コメントを先に落とす**（`CLAUDE.md` §5）。⚠ **落とさないと、⚠ 説明に書いたパスを拾う。**
  //   ⚠ **道具は `lib.mjs` の 1 か所から借りる**（⚠ ここで正規表現を持ち直さない）。
  //   ⚠ **行頭の `//` だけ落とす**（`HEAD_COMMENT`）。⚠ **`https://` を巻き込まない形。**
  const bare = (src2) => src2.replace(BLOCK_COMMENT, " ").replace(HEAD_COMMENT, " ");

  // ⚠ **import をたどる**（⚠ 静的・動的の両方）。⚠ **外部と `node:` は追わない。**
  const readsOf = (entry) => {
    const seen = new Set(), queue = [resD(ROOT, entry)];
    while (queue.length) {
      const f = queue.shift();
      if (seen.has(f) || !exD(f)) continue;
      seen.add(f);
      const src2 = bare(rfD(f, "utf8"));
      // ⚠ **改行をまたぐ import を落とさない**（2026-08-24。⚠ **実際に落とした**）。
      //   ⚠ `import {\n … \n} from "./render/lib.mjs"` の形が ⚠ **1 つも拾えていなかった。**
      //   ⚠ **`[^;\n]` にすると、⚠ 1 行に収まっているものだけが見える。**
      for (const re of [/(?:import|export)[^;]{0,300}?from\s+["']([^"']+)["']/g,
                        /\bimport\s*\(\s*["']([^"']+)["']\s*\)/g]) {
        let m;
        while ((m = re.exec(src2))) if (m[1].startsWith(".")) queue.push(resD(dirD(f), m[1]));
      }
    }
    return new Set([...seen].map((f) => relD(ROOT, f)));
  };

  const reads = readsOf("test/render.mjs");
  // 検査のファイルは、走者がフォルダごと読む。import の字には出ないので、ここで足す
  const { CASE_FOLDER } = await import(pathToFileURL(join(ROOT, "test/render-cases.mjs")).href);
  const scanCases = (d) => {
    for (const e of rdD(join(ROOT, d), { withFileTypes: true })) {
      if (e.isDirectory()) scanCases(`${d}/${e.name}`);
      else if (e.name.endsWith(".mjs")) for (const f of readsOf(`${d}/${e.name}`)) reads.add(f);
    }
  };
  if (reads.has("test/render-cases.mjs")) scanCases(CASE_FOLDER);
  // ⚠ **`test/` の下の `.mjs` を実際に読む**（⚠ 一覧を書き写さない。⚠ 足したら自動で対象）
  const found = [];
  const scanD = (d) => {
    for (const e of rdD(join(ROOT, d), { withFileTypes: true })) {
      const rel = `${d}/${e.name}`;
      if (e.isDirectory()) scanD(rel);
      else if (rel.endsWith(".mjs")) found.push(rel);
    }
  };
  scanD("test");

  // ⚠ **決める口そのものに聞く**（⚠ 正規表現を真似しない）
  const askScope = (list) => execFileSync(process.execPath, [SCOPE, `--files=${list.join(",")}`],
    { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

  // ⚠ **当人は外す。**⚠ **回すものを決める本人**なので、⚠ 変えたら実際に回して確かめる
  const SELF = "test/render-scope.mjs";
  const readByRender = found.filter((f) => reads.has(f));
  const notRead = found.filter((f) => !reads.has(f) && f !== SELF);
  const wrongR = [];

  if (!readByRender.length) wrongR.push("render.mjs が test/ の .mjs を 1 つも読んでいない（⚠ たどれていない）");
  if (!notRead.length) wrongR.push("render.mjs が読まない test/ の .mjs が 1 つも無い（⚠ この検査が何も見ていない）");

  // ① ⚠ **読まないものを、⚠ まとめて渡す。**⚠ 1 つでも回ると答えたら、⚠ 空ではなくなる
  if (notRead.length) {
    const said = askScope(notRead);
    if (said) wrongR.push(`読まないはずの ${notRead.length} 件で「${said.split("\n").join(" / ")}」と答える`);
  }
  // ② ⚠ **読むものは、⚠ 1 つずつ聞く**（⚠ まとめると、⚠ 1 つが効いているだけで通ってしまう）
  for (const f of readByRender) {
    const said = askScope([f]);
    if (!said) wrongR.push(`${f} は render.mjs が読むのに「回さない」と答える（⚠ 見張りが外れている）`);
  }

  wrongR.length
    ? bad(`実描画を回すかどうかの判定が、実物の import と食い違う: ${wrongR.join(" ／ ")}`
        + `（⚠ **落ちるのではなく、⚠ 黙って全部走る／黙って見張りが外れる**）`)
    : ok(`実描画を回すかどうかの判定が、render.mjs の import と合っている`
        + `（⚠ 読む ${readByRender.length} 件は全部「回す」・読まない ${notRead.length} 件は「回さない」。`
        + `⚠ ${SELF} は当人なので外した）`);
}

// ── 日本語名のファイルでも、⚠ 回す先が同じか ────────────────────
// ⚠ **2026-08-23 に踏んだ**（hidetzu/konjaku#222 の CI で発覚）。
// ⚠ **`git diff --name-only` は、⚠ 非 ASCII のパスを C 形式で引用して返す**
//   （`core.quotepath` の既定が `true`）。⚠ **先頭に二重引用符が付く。**
// ⚠ **すると `/^docs\//` に一致せず、⚠ 「知らないもの」として全部に倒れる。**
// ⚠ **`docs/adr/` はほぼ全部が日本語名。**⚠ **ADR を触るたびに実描画が 5 本走っていた。**
// ⚠ **落ちない。**⚠ **多く回す向きなので、⚠ CI は緑のまま。**
// ⚠ **手元でも気づけない**（⚠ `core.quotepath=false` を個人設定にしていると再現しない）。
//
// ⚠ **本物の git で確かめる**（⚠ 引用は git がやるので、⚠ 文字列を作って渡しても意味が無い）。
// ⚠ **`core.quotepath=true` を環境変数で押しつける**（⚠ 走らせる人の設定に寄りかからない）。
// ⚠ **一時のリポジトリを作る**（⚠ このリポジトリの履歴に寄りかからない）。
{
  const { mkdtempSync, rmSync: rmq, mkdirSync: mkq, writeFileSync: wfq } = await import("node:fs");
  const { tmpdir: tmpq } = await import("node:os");
  const dir = mkdtempSync(join(tmpq(), "konjaku-quote-"));
  const wrongQ = [];
  try {
    const git = (...a) => execFileSync("git", a, { cwd: dir, encoding: "utf8", stdio: "pipe" });
    // ⚠ **コミットのことばは Conventional Commits にする。**
    //   ⚠ **人によっては global の hook がそれを強制している**（2026-08-23 に踏んだ）。
    //   ⚠ **CI には無いので、⚠ 手元だけが落ちる。**
    git("init", "-q", "-b", "main");
    git("config", "user.email", "t@example.invalid");
    git("config", "user.name", "t");
    const put = (rel, body) => {
      const full = join(dir, rel);
      mkq(join(full, ".."), { recursive: true });
      wfq(full, body);
    };
    put("docs/x/0099-日本語の名前.md", "a\n");
    put("public/peel3d.js", "// a\n");
    git("add", "-A"); git("commit", "-qm", "chore: 1");
    put("docs/x/0099-日本語の名前.md", "b\n");
    git("add", "-A"); git("commit", "-qm", "chore: 2");
    // ⚠ **文書だけを変えたコミット。**⚠ 回す先は空のはず
    const runQ = (range) => execFileSync(process.execPath,
      [join(ROOT, "test/render-scope.mjs"), "--json", range],
      { cwd: dir, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"],
        env: { ...process.env, GIT_CONFIG_COUNT: "1",
               GIT_CONFIG_KEY_0: "core.quotepath", GIT_CONFIG_VALUE_0: "true" } }).trim();
    const docsOnly = runQ("HEAD~1...HEAD");
    if (docsOnly !== "[]") {
      wrongQ.push(`日本語名の文書だけを変えたのに「${docsOnly.slice(0, 60)}」と答える`);
    }
    // ⚠ **空を返すだけの口になっていないか。**⚠ 画面に届く変更では、⚠ 実際に回ること
    // ⚠ **2026-09-01 に相手を変えた**（⚠ `peel3d.js` は本番から消えた。`docs/adr/0080`）。
    put("public/pages/top.js", "// b\n");
    git("add", "-A"); git("commit", "-qm", "chore: 3");
    const withCode = runQ("HEAD~1...HEAD");
    if (!withCode.includes('"suite":"next"')) {
      wrongQ.push(`画面に届く変更なのに next を回さない（「${withCode.slice(0, 60)}」）`);
    }
  } catch (e) {
    const why = String(e.stderr ?? "").split("\n").filter(Boolean)[0] ?? String(e.message).split("\n")[0];
    wrongQ.push(`確かめられなかった: ${why.slice(0, 100)}`);
  } finally {
    rmq(dir, { recursive: true, force: true });
  }
  wrongQ.length
    ? bad(`回す先を決める口が、日本語名のファイルで狂う（${wrongQ.length} 件）: ${wrongQ.join(" ／ ")}`
        + "（⚠ **落ちるのではなく、⚠ 全部に倒れて黙って全部走る**）")
    : ok("回す先を決める口は、⚠ 日本語名のファイルでも同じ答えを返す"
        + "（⚠ 本物の git ／ ⚠ `core.quotepath=true` を押しつけて確認）");
}

// ⚠ **`SHELL` と `TILE_HOSTS` の節は落とした**（2026-09-01。`docs/adr/0080`）。
//   ⚠ **どちらも β 版の Service Worker のもの。**⚠ **v0.1.0 はオフラインを持たない**
//     （Owner 判断）。⚠ **`public/sw.js` は残っているが、⚠ あれは自分を消すためだけの SW。**
//   ⚠ **控える一覧（`SHELL`）も、⚠ 控えるタイルの相手（`TILE_HOSTS`）も持たない。**
//   ⚠ **移行用の SW が本当に自分を消すことは、⚠ `next.mjs` が別に見ている。**
//   ⚠ **オフラインを持つと決めたら、⚠ そのとき改めてここを戻す。**
