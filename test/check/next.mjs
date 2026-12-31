// 今昔 — ⚠ **本番（`public/`）が配っているものを見る。**
//
// ⚠ **2026-09-01 に、⚠ v0.1.0 を本番へ上げた**（`docs/adr/0080`）。
//   ⚠ **それまでは `public/` を見ていた**（⚠ β 版と混ざっていないことを見る検査だった）。
//   ⚠ **β 版が消え、⚠ 器が 1 つになったので、⚠ 境界を見る節は落とした**:
//     ⚠ ① 別の Worker として立っているか      ← ⚠ Worker は 1 つになった
//     ⚠ ② β 版のファイルを引き込んでいないか  ← ⚠ 引き込む相手が無い
//     ⚠ ③ 中身が無いとき β 版へ戻れるか        ← ⚠ 戻る先が無い
//     ⚠ ⑤ 運んだファイルが β 版とずれていないか ← ⚠ 突き合わせる相手が無い
//   ⚠ **番号は詰めない。**⚠ **落とした番号を再利用しない**（⚠ 過去の記録が別のものを指す）。
//
// ⚠ **ここが見るのは、⚠ 利用者に届くもの。**⚠ **作りの好みは見ない。**

import { execFileSync } from "node:child_process";
import { readFileSync, existsSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { asScript } from "../unit/lib.mjs";
import { align, screen as bandPages, recipient, mailSubject, body } from "../../scripts/build-band.mjs";
import { ROOT, ok, bad, head, HEAD_COMMENT, BLOCK_COMMENT, parseColor, contrast, LINE_COMMENT, listPublic, scriptsOf, htmlFiles } from "./lib.mjs";
import { loadScript } from "../unit/lib.mjs";
import { METERS_PER_DEGREE } from "../map-math.mjs";

head("本番が配っているもの");

const NEXT = join(ROOT, "public");
if (!existsSync(NEXT)) bad("public/ が無い（⚠ 本番が配る先）");
else {

  // ⚠ **配っているものを、⚠ 1 本ずつ数える。**⚠ **拡張子で絞らない**（⚠ `_headers` も配信物）。
  //   ⚠ **前は「β 版のファイルを引き込んでいないか」の節が作っていた。**
  //   ⚠ **その節は落としたが、⚠ この一覧は下の節が使う。**
  const files = [];
  const walk = (d) => { for (const e of readdirSync(d)) {
    const q = join(d, e);
    statSync(q).isDirectory() ? walk(q) : files.push(q); } };
  walk(NEXT);

  // ---- ⚠ ④ 配信物に、⚠ こちらの作業メモを載せていないか ----
  // ⚠ **2026-08-28 に実際に出した。**⚠ **HTML のコメントは、⚠ そのまま配信される。**
  //   ⚠ **`dev.konjaku.hidetzu.work` を開いたら、⚠ ADR の番号と、
  //   ⚠ 中で何を迷っているかが、⚠ 誰でも読める状態だった。**
  // ⚠ **ADR 自体は公開リポジトリにあるので秘密ではない。**
  //   ⚠ **問題は、⚠ 配信物にこちらの作業メモを載せていること**（`.claude/rules/git.md` の筋）。
  // ⚠ **なぜそう書いたかは、⚠ 配らない場所（`docs/` か PR の本文）に置く。**
  const workNoteMark = /docs\/adr\/|Owner 判断|⚠ \*\*まだ何も決まっていない|CLAUDE\.md|\.claude\//;
  const omissions = [];
  for (const f of files) {
    if (!/\.(html|js|css)$/.test(f)) continue;
    const src = readFileSync(f, "utf8");
    // ⚠ **コメントの中だけを見る**（⚠ 本文に出す語とは別の話）
    for (const m of src.matchAll(/<!--([\s\S]*?)-->/g))
      if (workNoteMark.test(m[1])) omissions.push(`${relative(ROOT, f)}（HTML コメント）`);
    for (const m of src.matchAll(/\/\*([\s\S]*?)\*\//g))
      if (workNoteMark.test(m[1])) omissions.push(`${relative(ROOT, f)}（ブロックコメント）`);
  }
  [...new Set(omissions)].length
    ? bad(`v0.1.0 の配信物に、こちらの作業メモが載っている: ${[...new Set(omissions)].join(" ／ ")}（⚠ 理由は、配らない場所に置く）`)
    : ok("v0.1.0 の配信物に、こちらの作業メモが載っていない");

  // ---- 画面が使わない種類のファイルを、配る場所に置いていないか ----
  // public/ に置いたものは、そのまま誰でも開ける。説明の文書（README.md）が、
  // 「ここは空の器」と古いことを書いたまま、本番の /README.md で読めていた（2026-12-30 に外した）。
  // 種類は、配ってよいもののほうを並べる。知らない種類は落とす。
  const servedTypes = /\.(html|js|css|json|svg|png|webp|xml|txt)$/;
  const unwanted = files.map((f) => relative(NEXT, f)).filter((f) => !servedTypes.test(f) && f !== "_headers");
  unwanted.length
    ? bad(`配る場所に、画面が使わない種類のファイルが在る: ${unwanted.join(" ／ ")}（説明は docs/ へ置く）`)
    : ok(`配る場所に、文書などの画面が使わない種類のファイルは無い（${files.length} 個を見た）`);


  // ---- ⚠ ⑥ 出典明示が、⚠ 配信物に在るか ----
  // ⚠ **地理院タイルは、⚠ 出典明示が利用の条件**（`public/peel.html` にも同じことが書いてある）。
  // ⚠ **v0.1.0 は地図を手で組んでいるので、⚠ MapLibre の帰属表示が付いてこない。**
  //   ⚠ **2026-08-29 に、⚠ 出典が 1 つも出ていない状態で `develop` に入っていた。**
  //
  // ⚠ **ここが言えるのは「配信物に書かれている」まで。**
  //   ⚠ **「画面に見えている」は、⚠ 実描画が見ている**（`test/render/next.mjs`。2026-08-29 に足した）。
  //   ⚠ **こちらは、⚠ 実描画が回らない変更でも落ちる**（⚠ 文書だけを触ったときなど）。
  //   ⚠ **2 つで違うことを言っている。**⚠ **どちらも要る。**
  const creditUrl = "maps.gsi.go.jp/development/ichiran.html";
  const creditText = "国土地理院";
  const hasCredit = files.filter((f) => f.endsWith(".html")).filter((f) => {
    const t = readFileSync(f, "utf8");
    // ⚠ **リンクと字の両方を求める。**⚠ **URL だけだと、⚠ 何の出典か読めない。**
    return t.includes(creditUrl) && t.includes(creditText);
  });
  hasCredit.length
    ? ok(`v0.1.0 の配信物に、地理院タイルの出典明示が書かれている（⚠ ${hasCredit.length} ファイル。⚠ 見えていることは実描画が見ている）`)
    : bad(`v0.1.0 の配信物に、地理院タイルの出典明示が無い（⚠ 出典明示は利用の条件。⚠ ${creditUrl} へのリンクと「${creditText}」の字を、⚠ 覆われない場所に置く）`);

  // ---- ⚠ ⑦ 「言えないとき」の字を、⚠ 2 か所で使い回していないか ----
  // ⚠ **出典が違えば、⚠ 言えない理由も違う**（2026-08-29。Owner 判断）。
  //   ⚠ **足元と明治期が、⚠ どちらも「この場所は、まだ分類されていません」だった。**
  //   ⚠ **「なぜそう言える？」を開くと、⚠ 同じ文が 2 行並ぶ。**
  //
  // ⚠ **実描画では確かめられない**（2026-08-29 に踏んだ）。
  //   ⚠ **足元が「言えないとき」の字になるのは、⚠ 区分が無い場所だけ**で、
  //   ⚠ **ふつうの地点では、⚠ 比べる相手が答えの文になる**（⚠ 必ず違うので素通りする）。
  //   ⚠ **字そのものを見るほうが強い。**
  {
    const top = readFileSync(join(NEXT, "pages/top.js"), "utf8");
    // ⚠ **「言えないとき」の字は 2 つの形で書かれている。**⚠ 両方を拾う
    const textList = [
      ...[...top.matchAll(/<span class="none">([^<]+)<\/span>/g)].map((m) => m[1]),
      ...[...top.matchAll(/glossEl\.textContent\s*=\s*"([^"]+)"/g)].map((m) => m[1]),
    ].filter((t) => !/\$\{/.test(t));   // ⚠ 差し込みのあるものは、⚠ 中身が場所ごとに変わる
    const count = new Map();
    for (const t of textList) count.set(t, (count.get(t) ?? 0) + 1);
    const overlapping = [...count].filter(([, n]) => n > 1).map(([t]) => t);
    overlapping.length
      ? bad(`v0.1.0 が、⚠ 「言えないとき」の字を 2 か所で使い回している: ${overlapping.map((t) => `「${t}」`).join(" ／ ")}（⚠ 出典が違えば理由も違う。⚠ 同じ文が 2 行並ぶ）`)
      : ok(`v0.1.0 の「言えないとき」の字は、⚠ どれも 1 か所だけ（⚠ ${textList.length} 通り）`);
  }

  // ---- ⚠ ⑧ 広い幅で、⚠ JavaScript が幅を見ていないか ----
  // ⚠ **一度、⚠ CSS と JavaScript の両方に切り替え点を書いた**（2026-08-29。⚠ 3 列にしたとき）。
  //   ⚠ **一覧を出したままにするか・根拠を開くかが、⚠ JavaScript の持つ状態だったため。**
  //   ⚠ **機械で突き合わせる検査も置いた**（`CLAUDE.md` §3）。
  //
  // ⚠ **3 列をやめた。**⚠ **スマホと同じ形を、⚠ そのまま中央に立てるだけにした。**
  //   ⚠ **JavaScript が幅を知る必要が無くなった。**⚠ **突き合わせるものが無くなった。**
  //   ⚠ **だから「同じか」ではなく「持たないか」を見る。**
  //   ⚠ **持たせると、⚠ また 2 か所に同じ数が生まれる。**
  {
    const js = readFileSync(join(NEXT, "pages/top.js"), "utf8");
    const width = [...js.matchAll(/matchMedia\(\s*"\(m(?:in|ax)-width:\s*(\d+)px\)"\s*\)/g)]
      .map((m) => m[1]);
    width.length
      ? bad(`v0.1.0 の JavaScript が幅を見ている（${width.join("・")}px）。⚠ 見せ方は CSS の 1 か所で決める。⚠ 2 か所に同じ数を持たない`)
      : ok("v0.1.0 の JavaScript は、⚠ 幅を見ていない（⚠ 見せ方は CSS の 1 か所）");
  }

  // ---- ⚠ ⑩ 色は 1 か所か。⚠ どの色みでも読めるか ----
  //
  // ⚠ **2026-08-30 に集めた**（⚠ `public/pages/theme.css`）。⚠ **それまでは誰も測っていなかった。**
  //   ⚠ **`test/check/color.mjs` は `public/css/theme.css` しか読まない。**
  //   ⚠ **v0.1.0 の色は、⚠ コントラストの検査を 1 つも受けていなかった。**
  //   ⚠ **集めた結果、⚠ 3 つが下限を割っていた**（⚠ `--ink-3` 明 3.95 ／ `--line-strong` 明暗 2.1 台）。
  //
  // ⚠ **色の計算は `lib.mjs` が持つ。**⚠ **ここで持ち直さない。**
  {
    const THEME = join(NEXT, "pages/theme.css");
    if (!existsSync(THEME)) bad("public/pages/theme.css が無い（⚠ 色を 1 か所に集める先）");
    else {
      const css = readFileSync(THEME, "utf8").replace(BLOCK_COMMENT, " ");

      // ⚠ **色みごとに、⚠ 名前 → 値の表を作る。**
      //   ⚠ **2026-09-02 に形が変わった**（`docs/adr/0086`）。⚠ **`@media` の 2 段ではなく、
      //   ⚠ 1 つの token が `light-dark(明, 暗)` で両方を持つ。**⚠ **値は 1 か所のまま。**
      //   ⚠ **読めないと、⚠ この節の色が表から落ち、⚠ コントラストの検査が黙って何も測らなくなる。**
      //     ⚠ **緑のまま何も見ない**ので、⚠ **落ちない不具合になる。**⚠ **だから読める形にする。**
      const light = {}, dark = {}, sameInBoth = [];
      {
        const LD = /^light-dark\(\s*([^,]+?)\s*,\s*([^)]+?)\s*\)$/;
        for (const m of css.matchAll(/--([\w-]+)\s*:\s*([^;]+);/g)) {
          const name = m[1], v = m[2].trim();
          const ld = LD.exec(v);
          if (ld) {
            if (!parseColor(ld[1]) || !parseColor(ld[2])) continue;
            light[name] = ld[1]; dark[name] = ld[2];
          } else if (parseColor(v)) {
            light[name] = v; dark[name] = v; sameInBoth.push(name);   // ⚠ 色みで変えないもの
          }
        }
      }
      if (Object.keys(light).length < 8)
        bad(`theme.css から色を ${Object.keys(light).length} 個しか読めていない`
          + "（⚠ **この節が何も見ていない**）");

      // ⚠ **色みで変えない色は、⚠ 決めたものだけ。**⚠ **書き忘れと区別がつかなくなる。**
      //   ⚠ **前は「暗い側の節に宣言があるか」で見ていた。**⚠ **節が無くなったので、
      //   ⚠ 「`light-dark()` で書かれているか」で見る。**⚠ **主張は同じ**（⚠ 片方の値がそこだけ残る）。
      const fixedColors = {
        "map-number-ink": "国道の番号の字と縁。どちらの色みでも、青い標識の地に乗る",
        // ⚠ **地図の上に置く印の縁。**⚠ **乗る相手は地図で、⚠ こちらの面ではない。**
        "pin-ring": "空中写真の上で、印が地図の記号に紛れないため",
        // ⚠ **影は、⚠ 明るい色みでも暗い。**
        "shadow": "影とスクリムは色みで反転しない",
        // 薄めて地図に重ねる前の色。薄まった色は、下の地（--map-land）と一緒に明暗で替わる
        ...Object.fromEntries(["terrace", "fan", "sand", "mountain", "low", "water", "past-water"].map((k) => [`land-${k}`, "土地の種類の色。どちらの色みでも、同じ種類は同じ色"])),
      };
      const unknown = sameInBoth.filter((k) => !(k in fixedColors));
      unknown.length
        ? bad(`色みで変わらない色があるが、⚠ 変えないと決めたものに入っていない: ${unknown.join(" ")}`
            + "。⚠ **書き忘れと区別がつかない。**⚠ **`light-dark()` にするか、⚠ 理由と一緒に一覧へ足す**")
        : ok(`色は ${Object.keys(light).length} 個。⚠ うち ${sameInBoth.length} 個は`
            + `色みで変えないと決めたもの（${sameInBoth.map((k) => `${k}=${fixedColors[k]}`).join(" ／ ")}）`);

      // ⚠ **色みを選ぶ口が、⚠ 色を 1 つも持たないこと**（2026-09-02。`docs/adr/0086`）。
      //   ⚠ **`[data-theme]` に色を書くと、⚠ 同じ値が 2 か所になる**（`.claude/rules/css.md`）。
      //   ⚠ **切り替えるのは `color-scheme` だけ。**⚠ **値は `light-dark()` が両方持つ。**
      {
        const failures = [];
        for (const m of css.matchAll(/:root\[data-theme="(\w+)"\]\s*\{([^}]*)\}/g)) {
          const inside = m[2];
          if (/#[0-9a-fA-F]{3,8}|rgba?\(|light-dark\(/.test(inside))
            failures.push(`data-theme="${m[1]}" に色の値がある`);
          if (!/color-scheme\s*:/.test(inside))
            failures.push(`data-theme="${m[1]}" が color-scheme を切り替えていない`);
        }
        const levels = [...css.matchAll(/:root\[data-theme="(\w+)"\]/g)].map((m) => m[1]).sort();
        if (levels.join(",") !== "dark,light")
          failures.push(`色みの固定が light と dark の 2 つになっていない: ${levels.join(",") || "（0 個）"}`);
        // ⚠ **既定は端末の設定に従う**（`docs/adr/0040` は変えていない）。
        if (!/:root\s*\{\s*color-scheme:\s*light dark\s*\}/.test(css))
          failures.push("既定が「端末の設定に従う」になっていない（:root の color-scheme: light dark）");
        // ⚠ **切り替える口も、⚠ 色を持たない。**
        const JS = existsSync(join(NEXT, "pages/theme.js"))
          ? readFileSync(join(NEXT, "pages/theme.js"), "utf8").replace(BLOCK_COMMENT, " ")
              .split("\n").filter((l) => !/^\s*\/\//.test(l)).join("\n")
          : null;
        if (JS === null) failures.push("色みを切り替える theme.js が無い");
        else {
          if (/#[0-9a-fA-F]{3,8}|rgba?\(/.test(JS)) failures.push("theme.js が色の値を持っている");
          // ⚠ **押しても何も起きない導線を置かない**（ADR 0026）。⚠ **動くまで出さない。**
          if (!/\.hidden\s*=\s*false/.test(JS))
            failures.push("theme.js が、⚠ 動くまで隠しておく形になっていない");
          // ⚠ **保存領域を触れない端末で落ちない**（⚠ プライベート窓）。
          if ((JS.match(/try\s*\{/g) ?? []).length < 2)
            failures.push("theme.js が、⚠ 保存領域を触れない端末を想定していない");
        }
        // ⚠ **最初の描画より前に当てる**（⚠ でないと、⚠ 一瞬だけ前の色みで描かれる）。
        for (const f of ["index.html", "about.html", "deep.html", "privacy.html",
                         "terms.html", "saved.html", "take.html", "404.html"]) {
          if (!existsSync(join(NEXT, f))) continue;
          const h = readFileSync(join(NEXT, f), "utf8").replace(/<!--[\s\S]*?-->/g, " ");
          const js = h.search(/src="\.?\/pages\/theme\.js"/);
          const body = h.search(/<(header|main|div id="app")/);
          if (js < 0) failures.push(`${f} が theme.js を読んでいない`);
          else if (body >= 0 && js > body)
            failures.push(`${f} が theme.js を、⚠ 中身より後で読んでいる（⚠ 一瞬だけ前の色みで描かれる）`);
          if (!/id="theme" hidden/.test(h) || !/id="themeSelect"/.test(h)) failures.push(`${f} に色みを切りかえる口が無い`);
        }
        failures.length
          ? bad(`色みを選ぶ口が決めた形になっていない: ${failures.join(" ／ ")}`)
          : ok("色みは、⚠ 端末の設定が既定で、⚠ 人が明るい／暗いに固定でき、"
              + "⚠ その口は色を 1 つも持たない（⚠ どの画面も、⚠ 描く前に当てている）");
      }

      // ⚠ **色の値が theme.css の外に無いか**（`.claude/rules/css.md` の MUST）
      //   ⚠ **`mask-image` の中は見ない**（⚠ 色ではなく「隠す／出す」の指定）。
      const outside = [], colorFiles = listPublic(/\.css$/, ["pages/theme.css"]);
      for (const f of colorFiles) {
        const t = readFileSync(join(NEXT, f), "utf8").replace(BLOCK_COMMENT, " ");
        for (const line of t.split("\n")) {
          if (/mask-image|url\(/.test(line)) continue;
          for (const m of line.matchAll(/#[0-9a-fA-F]{3,8}\b|rgba?\(/g)) outside.push(`${f}: ${m[0]}`);
        }
      }
      outside.length
        ? bad(`色の値が theme.css の外にある: ${outside.join(" / ")}`
            + "。⚠ **2 か所に持つと、⚠ 色みを足したとき片方だけ切り替わる**")
        : ok("色の値は theme.css にしかない（⚠ 画面の CSS には 1 つも無い。" + `${colorFiles.length} 本を見た）`);

      // ⚠ **読めるか。**⚠ **地は 3 つ**（`--bg` `--surface` `--surface-2`）。
      //   ⚠ **いちばん厳しい地に対して測る。**⚠ **面の上のほうが厳しいことがある**
      //   （⚠ β で実際に踏んでいる: ⚠ 地だけで測ると惜しいだけに見えた）。
      const ground = ["bg", "surface", "surface-2"];
      const AA = 4.5, frame = 3.0;
      const offenders = [], sourceLabel = [];
      for (const [colorScheme, t] of [["明るい", light], ["暗い", dark]]) {
        for (const [name, needed] of [["ink", AA], ["ink-2", AA], ["ink-3", AA], ["line-strong", frame]]) {
          if (!t[name]) continue;
          const valueList = ground.filter((g) => t[g])
            .map((g) => contrast(parseColor(t[name]), parseColor(t[g])));
          const min = Math.min(...valueList);
          sourceLabel.push(`${colorScheme} --${name} ${min.toFixed(2)}`);
          if (min < needed) offenders.push(`${colorScheme}の --${name} が ${min.toFixed(2)}（${needed} 未満）`);
        }
        // ⚠ **押せる色の上の文字は、⚠ 乗る相手に対して測る**（⚠ 地に対して測っても意味がない）
        if (t["action"] && t["action-ink"]) {
          const r = contrast(parseColor(t["action-ink"]), parseColor(t["action"]));
          sourceLabel.push(`${colorScheme} --action-ink ${r.toFixed(2)}`);
          if (r < AA) offenders.push(`${colorScheme}の --action-ink が ${r.toFixed(2)}（${AA} 未満・乗る相手は --action）`);
        }
      }
      offenders.length
        ? bad(`v0.1.0 の色が下限に届いていない: ${offenders.join(" ／ ")}`)
        : ok(`v0.1.0 の色は、⚠ 3 つの地すべてで下限を満たす（${sourceLabel.join(" ／ ")}）`);

      // ⚠ **3 つの画面が theme.css を読んでいるか**（⚠ 読まないと、⚠ 色が 1 つも効かない）
      const notRead = ["index.html", "take.html", "deep.html"]
        .filter((f) => existsSync(join(NEXT, f)))
        .filter((f) => !/href="\.\/pages\/theme\.css"/.test(readFileSync(join(NEXT, f), "utf8")));
      notRead.length
        ? bad(`theme.css を読んでいない画面がある: ${notRead.join(" ")}`)
        : ok("v0.1.0 の 3 つの画面が theme.css を読んでいる");
    }
  }

  // ---- ⚠ ⑪ 画面に、⚠ 誰も出さない部品が残っていないか ----
  //
  // ⚠ **`take.html` に「地図をひらく」が残っていた**（2026-08-31。⚠ 実際に踏んだ）。
  //   ⚠ **`hidden` を外す経路が 1 つも無く、⚠ 画面には一生出ない。**
  //   ⚠ **消し忘れは、⚠ 古いコメントと同じで、⚠ コードより強く誤誘導する**（`CLAUDE.md` §5）。
  //   ⚠ **読む側には「まだ使う予定のもの」に見える。**
  //
  // ⚠ **見るのは `id` だけ。**⚠ **class は見ない**（⚠ 当たっていない規則と区別できない）。
  // ⚠ **コメントは先に落とす**（`CLAUDE.md` §5。⚠ 落とさないと、⚠ 注記の字面を参照に数える）。
  // ⚠ **検査は参照元に数えない。**⚠ **検査しか見ていない `id` は、⚠ 画面では死んでいる。**
  {
    // ⚠ **参照する側**: ⚠ 同じ画面の中（`aria-labelledby` / `for` / `href="#…"`）と、
    //   ⚠ **その器が読む JavaScript・CSS。**
    const codeFiles = listPublic(/\.(js|css)$/), codeText = codeFiles
      .map((f) => readFileSync(join(NEXT, f), "utf8")
        .replace(BLOCK_COMMENT, "").replace(HEAD_COMMENT, ""))
      .join("\n");

    const dead = [];
    for (const f of htmlFiles) {
      const src = readFileSync(join(NEXT, f), "utf8").replace(/<!--[\s\S]*?-->/g, "");
      for (const m of src.matchAll(/\sid="([^"]+)"/g)) {
        const id = m[1];
        const samePage = src.split(id).length - 1 > 1;   // ⚠ 自分の宣言を 1 つ差し引く
        if (!samePage && !codeText.includes(id)) dead.push(`${f}: #${id}`);
      }
    }
    dead.length
      ? bad(`どこからも参照されていない id が在る: ${dead.join(" / ")}`
          + "。⚠ **出す経路が無いなら消す**（⚠ 残すと「まだ使う」に読める）")
      : ok(`v0.1.0 の画面に、⚠ 誰も出さない id は無い（JS と CSS ${codeFiles.length} 本を見た）`);
  }

  // ---- ⑫ 上の帯とメニューが、どの画面でも同じか ----
  //
  // 帯と、<head> の共通の行と、先読みの行は、scripts/build-band.mjs の 1 か所から、全部の HTML へ書き込む。
  //   JS で差し込まないのは、JS が落ちたときに案内が消えるから。写しなので、ずれを機械で見る。
  // どの画面からも、地図・保存した場所・サイトの案内へ行ける。ページの下には案内を置かない。
  {
    const failures = align({ dir: NEXT }).map((f) => `${f}: <head> か帯か先読みの行が、1 か所の形とずれている（node scripts/build-band.mjs で書き直す）`);
    // 場所のページ（place/）だけは、帯を持たない（作るのは scripts/build-place.mjs）
    const present = htmlFiles.filter((f) => !f.startsWith("place/")).sort().join(" ");
    const write = bandPages.map((p) => p.file).sort().join(" ");
    if (present !== write) failures.push(`帯を書き込む画面（${write}）と、在る画面（${present}）が違う`);
    for (const { file: f, here = "", back, root } of bandPages) {
      const original = readFileSync(join(NEXT, f), "utf8").replace(/<!--[\s\S]*?-->/g, "");
      // 404.html だけは / から書く。1 つでも ./ が在ると、深い URL で開いたときに切れる
      if (root && /(?:href|src)="(?!\/|mailto:)/.test(original)) failures.push(`${f}: / から始まらない行き先が在る`);
      const src = root ? original.replace(/(href|src)="\//g, '$1="./') : original;
      if (!src.includes('<a class="brand__name" href="./">')) failures.push(`${f}: 「今昔」が地図へ行かない`);
      if (!src.includes('<a class="star" id="star" href="./saved" aria-label="保存した場所"')) failures.push(`${f}: ☆ が保存した場所へ行かない`);
      const backLink = [...src.matchAll(/<a class="phoneBack" id="phoneBack" href="([^"]+)">← ([^<]+)<\/a>/g)].map((m) => `${m[1]} ${m[2]}`).join();
      if (backLink !== (back ?? []).join(" ")) failures.push(`${f}: 狭い幅の戻る道が違う: 「${backLink}」`);
      const guidance = [...src.matchAll(/<a class="menu__item" href="([^"]+)"/g)].map((m) => m[1].replace(/^mailto:.*/, "メール")).join(" ");
      if (guidance !== "./about ./privacy ./terms メール") failures.push(`${f}: メニューの行き先が違う: ${guidance}`);
      // 現在地の印は、いま開いている画面にだけ付く（下の帯のものは見ない）
      const band = src.match(/<header class="brand">[\s\S]*?<\/header>/)?.[0] ?? "";
      const current = [...band.matchAll(/<a [^>]*href="([^"]+)"[^>]*aria-current="page"/g)].map((m) => m[1]).join(" ");
      if (current !== here) failures.push(`${f}: 現在地の印が違う: 「${current}」（「${here}」のはず）`);
      // 書き込む範囲の外にもう 1 つ書くと、どちらが使われるか分からない
      const named = [...original.matchAll(/<title>|<link rel="canonical"|<link rel="stylesheet" href="[^"]+"|<meta (?:name|property)="(?:description|og:[^"]+|twitter:[^"]+)"/g)].map(([tag]) => tag);
      const repeated = named.filter((tag, i) => named.indexOf(tag) !== i);
      if (repeated.length) failures.push(`${f}: 2 つ在る: ${repeated.join(" ")}`);
      if (/class="foot|foot\.css/.test(src)) failures.push(`${f}: ページの下の案内が戻っている`);
      const order = ["source/saved/saved-places.js", "pages/saved-count.js", "pages/menu.js"].map((js) => scriptsOf(src).indexOf(js));
      if (order.some((i) => i < 0) || order[0] > order[1]) failures.push(`${f}: saved-places.js・saved-count.js・menu.js の読み込みが欠けているか、順が違う`);
    }
    failures.length
      ? bad(`上の帯か <head> か先読みの行がそろっていない: ${failures.join(" ／ ")}`)
      : ok(`上の帯は ${bandPages.length} 枚とも 1 か所から作った同じもので、地図・保存した場所・案内の 4 つへ行ける`);
  }

  // ---- ⑫-2 無い URL を開いたときの画面 ----
  //
  // ブラウザで開くと、404 の番号のまま public/404.html が出る（wrangler.jsonc の 1 行）。
  //   片方だけ在ると、本番は白紙に戻るか、置いた画面が出ない。手元の配信（serve.mjs）では、設定の抜けに気づけない。
  // 計測は送らない。開いた URL に、場所が入っていることがある。
  {
    const failures = [];
    const settings = readFileSync(join(ROOT, "wrangler.jsonc"), "utf8").replace(HEAD_COMMENT, "");
    if (!/"not_found_handling":\s*"404-page"/.test(settings)) failures.push("wrangler.jsonc の assets.not_found_handling が 404-page でない");
    if (/"run_worker_first"/.test(settings)) failures.push("run_worker_first が在る（ページを開くだけで Worker が動く）");
    const noIndex = htmlFiles
      .filter((f) => /<meta name="robots" content="[^"]*noindex/.test(readFileSync(join(NEXT, f), "utf8")));
    if (noIndex.join() !== "404.html") failures.push(`noindex は 404.html だけのはず: ${noIndex.join(" ") || "無い"}`);
    const body = existsSync(join(NEXT, "404.html")) ? readFileSync(join(NEXT, "404.html"), "utf8").replace(/<!--[\s\S]*?-->/g, "") : "";
    const js = [...body.matchAll(/<script[^>]*src="([^"]+)"/g)].map((m) => m[1]).join(" ");
    if (js !== "/pages/theme.js /pages/saved-count.js /pages/menu.js" || (body.match(/<script/g) ?? []).length !== 3) failures.push(`404.html が読むものが違う: ${js}`);
    if (!body.includes("リンクが古いか、URL が違うのかもしれません。地図から場所を選べます。")) failures.push("404.html に、次にできることの文が無い");
    if (!/<a class="entry__cta" href="\/">地図へ<\/a>/.test(body)) failures.push("404.html から地図へ行けない");
    failures.length
      ? bad(`無い URL を開いたときの画面が整っていない: ${failures.join(" ／ ")}`)
      : ok("無い URL は 404.html を出す設定で、計測を読まず、検索に載せず、地図へ戻れる");
  }

  // ---- ⚠ ⑬ 埋まっていない差し込みを、⚠ 配っていないか ----
  //
  // ⚠ **利用規約の原稿には `[運営者名]` `[メールアドレス…]` が空いたまま在った**（2026-08-31）。
  //   ⚠ **そのまま配ると、⚠ 画面に角括弧が出る。**⚠ **法的な文書でそれは効かない。**
  // ⚠ **落ちるのが正しい。**⚠ **埋まるまで配らない、を機械で止める。**
  {
    const gap = [];
    for (const f of htmlFiles) {
      const src = readFileSync(join(NEXT, f), "utf8").replace(/<!--[\s\S]*?-->/g, "");
      for (const m of src.matchAll(/\[[^\]\n]{2,30}\]/g)) gap.push(`${f}: ${m[0]}`);
    }
    gap.length
      ? bad(`埋まっていない差し込みが配信物に在る: ${gap.join(" / ")}`
          + "。⚠ **埋めるまで配らない**")
      : ok("v0.1.0 の画面に、⚠ 埋まっていない差し込みは無い");
  }

  // ---- ⚠ ⑨ 見出しは「問いへの近さ」順で決まっているか ----
  // ⚠ **2026-08-31。Owner 判断。**⚠ **前は「確実性の高い順」だった**（`docs/adr/0030`）。
  //   ⚠ **常に取れる地形分類が見出しで、⚠ 明治期はその下の小さい行**だった。
  //   ⚠ **実測（2026-08-30・利用者役 5 名中 3 名。⚠ 実在の利用者ではない）**:
  //     ⚠ **春日部と軽井沢で「これは昔の答えではない」と読まれた。**
  //     ⚠ **春日部は「明治期は 田」を既に出していた。**⚠ **見出しでなかっただけ。**
  //
  // ⚠ **ブラウザを立てずに見る**（`public/text/headline.js` は DOM も地図も持たない）。
  //   ⚠ **実描画は「画面にそう出ているか」を見る。**⚠ **ここは「規則そのもの」を見る。**
  {
    const files = ["domain/land/landform.js", "text/words.js", "text/answer.js", "text/headline.js"], missing = files.find((f) => !existsSync(join(NEXT, f)));
    if (missing) bad(`v0.1.0 に ${missing} が無い（⚠ この検査が何も見ていない）`);
    const { KonjakuAnswer: A, KonjakuWords: W, KonjakuHeadline: H, KonjakuJa: J } = missing ? {} : loadScript(files);
    if (!H?.composeHeadline || !A?.landLines || !W?.groundGloss) {
      bad("KonjakuHeadline.composeHeadline か KonjakuAnswer.landLines か KonjakuWords.groundGloss を読めていない（⚠ この検査が何も見ていない）");
    } else {
      const fails = [], namedPast = ["旧水部", "旧河道", "干拓地"];
      const headlineOf = (given, options) => H.composeHeadline(H.toHeadlineAnswers(given), options), COARSE_AFTER_NOTE = J.MESSAGES["gap.coarseAfterNote"];

      // ⚠ **⓪-0 明治期の 14 区分が、⚠ 出典の解説を持っていること**
      //   （2026-10-03。`docs/adr/0110`）。
      //   ⚠ **地形分類 36 区分は全部持っていたのに、⚠ 明治期は 1 つも持っていなかった。**
      //   ⚠ **`words.js` の Owner 決定 4「例外を作らない。答えに出うる区分は全部持つ」。**
      //   ⚠ **ここは「こちらの正しさ」だけを見る**（⚠ 相手先がいま何を返すかは主張しない。
      //     `CLAUDE.md` §9）。⚠ **出典の字と突き合わせる検査は作らない。**
      {
        const legend = JSON.parse(readFileSync(join(NEXT, "data/swale-legend.json"), "utf8"));
        const SW = readFileSync(join(NEXT, "domain/land/land-cover-classes.js"), "utf8").replace(BLOCK_COMMENT, " ");
        const landClass = [...SW.matchAll(/name:\s*"([^"]+)"/g)].map((m) => m[1]);
        if (landClass.length !== 14) fails.push(`land-cover-classes.js の区分が 14 件でない（${landClass.length} 件）`);
        for (const n of landClass) {
          const c = legend.classes?.[n];
          if (!c) { fails.push(`凡例に ${n} が無い（⚠ 例外を作らない）`); continue; }
          if (!c.gloss) fails.push(`${n} の解説が空`);
          if (!c.name) fails.push(`${n} の出典名が空`);
        }
        const leftovers = Object.keys(legend.classes ?? {}).filter((k) => !landClass.includes(k));
        if (leftovers.length) fails.push(`凡例に、land-cover-classes.js に無い区分がある: ${leftovers.join("、")}`);
        // ⚠ **要約していないこと。**⚠ **字数で切っていたら、⚠ それは要約**（掟 3）。
        //   ⚠ **出典のいちばん長い解説は 60 字を超える**（⚠ 18 字の独自要約は作らないと決めた）。
        const longest = Math.max(...Object.values(legend.classes ?? {}).map((c) => (c.gloss ?? "").length));
        if (longest < 40) fails.push(`解説が短すぎる（最長 ${longest} 字）＝⚠ 要約している疑い`);
        // ⚠ **出典を名乗っていること**
        if (!/gsi\.go\.jp/.test(legend.source ?? "")) fails.push("凡例が出典の URL を持っていない");
      }

      // ⚠ **⓪ 生の読み取りを、⚠ land.js が 1 か所で正規化していること**
      //   （2026-10-03。`docs/adr/0109`）。⚠ **5 経路を固定する。**
      //   ⚠ **前は `/deep` と `/` が、⚠ それぞれ生の返りを解釈していた**（掟 6）。
      //   ⚠ **そのせいで「ここは 区分を特定できず でした」「ここは 堤防 でした」が出ていた。**
      {
        // ⚠ **「この一帯は」の割合から、⚠ 線で描かれたもの（堤防）を分母ごと外す**（2026-12-30。`docs/adr/0109`）
        const w = loadScript(["source/land.js", "domain/land/land-cover-classes.js"], {
          Konjaku: { STATE: { UNREACHABLE: "unreachable", ABSENT: "absent", OK: "ok" } },
          localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} } });
        const tallied = { classCounts: { "田": 10, "堤防": 90, "茅": 30, "泥地": 0 }, classifiedPixels: 130 };
        const shares = JSON.stringify(w.KonjakuLand?.areaShares?.(tallied));
        if (shares !== JSON.stringify({ items: [["茅", 30], ["田", 10]], denominator: 40, line: ["堤防"] }))
          fails.push(`一帯の割合に、線で描かれたものが混じっている: ${shares}`);
        if (A.areaLineNote(["堤防"]) !== "堤防も描かれています。線なので、割合に入れていません。")
          fails.push(`一帯の堤防の字が、Owner の決めた字と違う: ${A.areaLineNote(["堤防"])}`);
        // ⚠ **堤防だけの範囲。**⚠ 色の無い所・404 が混じっても「だけです」、⚠ 凡例に無い色が在れば言わない
        const leveeOnly = (add) => A.areaNote({ tiles: { ok: 1, absent: 0, unreachable: 0 },
          transparentPixels: 0, unknownPixels: 0, ...add }, { items: [], denominator: 0, line: ["堤防"] });
        const onlyText = "描かれているのは、堤防だけです。線なので、割合は出していません。";
        for (const [caseName, add, text] of [
          ["ほかに色が無い", {}, onlyText],
          ["色の無い所が混じる", { transparentPixels: 9 }, onlyText],
          ["404 が混じる", { tiles: { ok: 1, absent: 1, unreachable: 0 } }, onlyText],
          ["凡例に無い色が混じる", { unknownPixels: 1 }, A.areaLineNote(["堤防"])],
          ["読めないタイルが混じる", { tiles: { ok: 1, absent: 1, unreachable: 1 } },
            "明治期の地図の一部を、うまく読み込めませんでした。割合は出していません"],
        ]) if (leveeOnly(add) !== text) fails.push(`堤防だけの範囲（${caseName}）の字が違う: ${leveeOnly(add)}`);
        // ⚠ 線の区分が増えたのに字が無いと、⚠ 分母から黙って外れる
        for (const c of w.KonjakuSwale.SWALE.filter((c) => c.line))
          if (!A.MEIJI_DRAWN_AROUND[c.name] || !A.MEIJI_DRAWN_ONLY?.[c.name] || !A.MEIJI_DRAWN[c.name])
            fails.push(`線の区分 ${c.name} を答えや割合から外すのに、そう言う字が無い`);
        const normalized = w.KonjakuLand?.toMeijiAnswer;
        if (typeof normalized !== "function") fails.push("land.js が 明治期の答え を出していない（⚠ この検査が何も見ていない）");
        else for (const [name, raw, expected] of [
          ["面の分類",   { state: "ok", ok: true, value: "泥地" },                  { kind: "area", value: "泥地" }],
          ["線型",       { state: "ok", ok: true, value: "堤防", line: true },      { kind: "structure", value: "堤防" }],
          ["読み取れず", { state: "ok", ok: false, value: null, unmatched: true },  { kind: "none", reason: "unmatched" }],
          ["該当なし",   { state: "ok", ok: true, value: null, none: true },        { kind: "none", reason: "noClass" }],
          ["資料の外",   { state: "absent", value: "データなし" },                  { kind: "none", reason: "absent" }],
          ["読み込めず", { state: "unreachable" },                                  { kind: "none", reason: "unreachable" }],
        ]) {
          const r = normalized(raw);
          if (JSON.stringify(r) !== JSON.stringify(expected))
            fails.push(`正規化（${name}）が ${JSON.stringify(r)}（⚠ ${JSON.stringify(expected)} のはず）`);
        }
        // ⚠ **線型と「読み取れず」は、⚠ 代表回答にしない**（⚠ ここが本体）。
        if (normalized) for (const [name, raw] of [
          ["線型",       { state: "ok", ok: true, value: "堤防", line: true }],
          ["読み取れず", { state: "ok", ok: false, value: null, unmatched: true }],
        ]) {
          const r = headlineOf({ landform: "台地･段丘", meiji: normalized(raw) });
          if (/^ここは [^、]+ でした$/.test(r.head))
            fails.push(`${name} が代表回答になっている: ${r.head}`);
        }
      }

      // ⚠ **⓪-2 どの見出しでも、⚠ 明治期の限界を同じところに出す**
      //   （2026-10-03。`docs/adr/0109` の残件）。
      //   ⚠ **前は「昔を名指す区分」のときだけ、⚠ 断りを出していなかった。**
      //   ⚠ **読み取れなかったことが、⚠ 画面のどこにも出なかった**（掟 §1）。
      {
        const pastNamingClass = "旧水部";   // 昔を名指す 3 区分の 1 つ
        for (const reason of ["unmatched", "absent", "unreachable", "noClass"]) {
          const r = headlineOf({ landform: pastNamingClass, meiji: { kind: "none", reason } });
          // ⚠ **ふつうの区分（下の枝）と、⚠ 同じ字であること。**⚠ **2 通りに分けない。**
          //   ⚠ **`MEIJI_NONE` と直に比べない**（⚠ あちらは主語が「この地図」。⚠ ここは「明治期の地図」）。
          const compare = headlineOf({ landform: "台地･段丘", meiji: { kind: "none", reason } });
          if (!r.note) fails.push(`昔を名指す区分のとき、${reason} の断りが出ていない`);
          else if (r.note !== compare.note)
            fails.push(`昔を名指す区分の断りが、⚠ ふつうの区分と違う字:「${r.note}」／「${compare.note}」`);
        }
        // 線（堤防）が描かれている所では、答えを変えずに、描かれていると言う（2026-12-30。Owner が決めた字）
        const drawnText = "明治期の地図では、この場所に堤防が描かれています";
        for (const landform of [pastNamingClass, "台地･段丘"]) for (const isCoarseClass of [false, true]) {
          const ask = (meiji) => headlineOf({ landform: landform, meiji, isCoarseClass });
          const { note, ...answer } = ask({ kind: "structure", value: "堤防" });
          const { note: _, ...noClass } = ask({ kind: "none", reason: "noClass" });
          if (note !== (isCoarseClass ? `${drawnText}。${COARSE_AFTER_NOTE}` : drawnText)) fails.push(`${landform}: 堤防の断りが違う:「${note}」`);
          if (JSON.stringify(answer) !== JSON.stringify(noClass)) fails.push(`${landform}: 堤防で、答えまで変わった: ${JSON.stringify(answer)}`);
          for (const reason of ["absent", "noClass", "unreachable", "unmatched"]) {
            const before = A.meijiNone(reason, A.SOURCE.meiji), actual = ask({ kind: "none", reason }).note;
            if (actual !== (isCoarseClass ? `${before}。${COARSE_AFTER_NOTE}` : before)) fails.push(`${landform}・${reason}: 断りの並びが違う:「${actual}」`);
          }
          if (ask({ kind: "area", value: "田" }).note !== (isCoarseClass ? A.COARSE_NOTE : "")) fails.push(`${landform}: 区分のある所に、余計な断りが出ている`);
        }
      }

      // ⚠ **① 明治期に区分があれば、⚠ それが見出し。**
      //   ⚠ **ここが残 3 の本体。**⚠ **春日部は答えを持っていたのに、⚠ 見出しでなかった。**
      const KASUKABE = headlineOf({ landform: "氾濫平野・海岸平野", meiji: { kind: "area", value: "田" } });
      if (!/^ここは 田 でした$/.test(KASUKABE.head))
        fails.push(`明治期の区分が見出しになっていない: ${KASUKABE.head}`);
      if (KASUKABE.head.startsWith("ここは、"))
        fails.push("明治期があるのに、⚠ 地形分類の言い方に戻っている（⚠ 確実性の順に逆戻り）");
      if (!KASUKABE.sub.includes(W.groundGloss("氾濫平野・海岸平野")))
        fails.push(`成り立ちが 2 行目に降りていない: ${KASUKABE.sub}`);

      // ⚠ **①-2 見出しは、⚠ どの出典の話かを名乗る**（2026-08-31。Owner 指示）。
      //   ⚠ **名乗らないと、⚠ 見出しと 2 行目が「同じことの繰り返し」に読まれた**
      //     （⚠ 利用者役 5 名中 3 名。⚠ 実在の利用者ではない）。
      //   ⚠ **2 つの資料が独立に同じことを言っているのが価値**（`docs/adr/0004`）。
      //   ⚠ **ラベルの語は「なぜそう言える？」の行の見出しと同じ**（⚠ 言葉は 1 か所から借りる）。
      if (KASUKABE.label !== A.SOURCE.meiji)
        fails.push(`明治期の答えなのに、出典を名乗っていない: ${JSON.stringify(KASUKABE.label)}`);
      if (KASUKABE.head.includes(A.SOURCE.meiji))
        fails.push(`見出しが出典名を抱えている（⚠ ラベルと二重）: ${KASUKABE.head}`);
      // ⚠ **2 行目は、⚠ 自分の出典を字の中に持つ**（⚠ だからラベルを付けない）
      if (!KASUKABE.sub.startsWith(A.SOURCE.landform))
        fails.push(`2 行目が出典を名乗っていない: ${KASUKABE.sub}`);

      // ⚠ **② 明治期が無くても、⚠ 地形分類が昔を名指すなら、⚠ それを見出しに使う。**
      //   ⚠ **2 行目に同じことを重ねない。**⚠ **ラベルは地形分類のほうを名乗る。**
      for (const landClass of namedPast) {
        const r = headlineOf({ landform: landClass, meiji: { kind: "none", reason: "absent" } });
        if (r.head !== `ここは、${W.groundGloss(landClass)}`)
          fails.push(`${landClass}: 地形分類が昔を名指しているのに、見出しに使っていない: ${r.head}`);
        if (r.sub !== "") fails.push(`${landClass}: 見出しと同じことを 2 行目でも言っている: ${r.sub}`);
        if (r.label !== A.SOURCE.landform)
          fails.push(`${landClass}: 見出しは地形分類なのに、⚠ 明治期の出典を名乗っている: ${r.label}`);
      }

      // ⚠ **③ 昔の根拠が無いとき。**
      //   ⚠ **2026-09-06 に順番を入れ替えた**（Owner 判断。hidetzu/konjaku#495）。
      //   ⚠ **前は「なぜ無いか」を見出しにしていた。**⚠ **地形分類は読めていて 2 行目に出ていたのに、
      //     ⚠ いちばん大きい字が「含んでいません」だった。**
      //   ⚠ **実測（2026-09-06・利用者役 3 名。⚠ 実在の利用者ではない）**:
      //     ⚠ **3/3 が「サイト全体がこの場所に対応していない」と読み、⚠ 2 名が「閉じそうになった」。**
      //     ⚠ **順を入れ替えた案を、⚠ 3 名とも 1 位に選んだ。**
      //   ⚠ **無いことは消していない**（`CLAUDE.md` §1）。⚠ **主語を付けて、⚠ 答えの下へ移した。**
      const state = ["absent", "noClass", "unreachable"];

      // ⚠ **③-1 地形分類が読めているなら、⚠ そちらが見出し。**
      for (const none of state) {
        const r = headlineOf({ landform: "低地", meiji: { kind: "none", reason: none } });
        if (r.head === A.MEIJI_NONE[none])
          fails.push(`${none}: 地形分類が読めているのに、⚠ 無いことを見出しにしている: ${r.head}`);
        if (!r.head.includes(W.groundGloss("低地")))
          fails.push(`${none}: 見出しが地形分類の答えになっていない: ${r.head}`);
        if (r.label !== A.SOURCE.landform)
          fails.push(`${none}: 見出しは地形分類なのに、⚠ 別の出典を名乗っている: ${JSON.stringify(r.label)}`);
        // ⚠ **無いことは、⚠ 断りへ移しただけ。**⚠ **消していないこと**（掟 §1）
        if (!r.note) fails.push(`${none}: 無いことを、⚠ どこにも書いていない`);
        // ⚠ **主語を書く。**⚠ **ラベルが「いまの地形」に変わるので、
        //   ⚠ 「この地図」のままだと、⚠ 背景に見えている地図のことだと読まれる**
        //   （⚠ 実測 2026-09-06: 利用者役 3/3 が、⚠ サイト全体のことだと最初に読んだ）。
        if (!r.note.includes(A.SOURCE.meiji))
          fails.push(`${none}: 断りが、⚠ 何の資料の話か名乗っていない: ${r.note}`);
      }
      // 見出しを「…」で切ってよいか。字を大きくしたときに切れる。
      //   切った形で読むと逆の意味になる区分と、読めない・分からないを言う字は、切ってよいと言わないこと。
      //   言わなければ切られないので、断る字が増えても安全な側に入る。
      {
        const untruncatable = ["干拓地", "改変工事中", "地すべり地形", "天井川等", "凹地・浅い谷"];
        const all = Object.keys(W.GROUND_GLOSS), absent = { kind: "none", reason: "absent" };
        for (const name of untruncatable) if (!all.includes(name)) fails.push(`切らない区分に、無い名前がある: ${name}`);
        for (const name of [...all, "知らない区分"]) {
          const needed = all.includes(name) && !untruncatable.includes(name);
          for (const r of [headlineOf({ landform: name, meiji: absent }, { shouldIncludeClassName: true }), headlineOf({ landform: name, meiji: absent }), A.landLines({ landform: name })])
            if (!!r.canTruncate !== needed) fails.push(`${r.head}: 切ってよいかが違う（${r.canTruncate}）`);
        }
        for (const reason of state) for (const cannotIssue of ["absent", "unread"]) if (headlineOf({ cannotIssue, meiji: { kind: "none", reason } }).canTruncate)
          fails.push(`${cannotIssue}・${reason}: 無いことを言う見出しを、切ってよいと言っている`);
        if (!headlineOf({ landform: "干拓地", meiji: { kind: "area", value: "田" } }).canTruncate)
          fails.push("「ここは 田 でした」を、切ってよいと言っていない（⚠ 2 行までに収まらない）");
      }
      // ⚠ **3 つの状態を、⚠ 断りでも言い分ける**（`docs/adr/0056`。⚠ 1 文にまとめない）
      const notes = state.map((none) => headlineOf({ landform: "低地", meiji: { kind: "none", reason: none } }).note);
      if (new Set(notes).size !== state.length)
        fails.push(`3 つの状態が同じ断りになっている: ${notes.join(" ／ ")}`);

      // ③-2 地形分類も言えないなら、言えるのは「なぜ言えないか」だけ。資料の名は、字の中で名乗る。
      for (const cannotIssue of ["absent", "unread"]) {
        const actual = state.map((reason) => headlineOf({ cannotIssue, meiji: { kind: "none", reason } }));
        for (const [i, reason] of state.entries()) {
          if (!actual[i].head) fails.push(`${cannotIssue}・${reason}: 見出しが空（何も言わないと、何も起きていないように見える）`);
          if (actual[i].label !== "") fails.push(`${cannotIssue}・${reason}: 答えていない資料の名を、見出しの上で名乗っている: ${actual[i].label}`);
        }
        // 明治期の地図を読めなかったことは、読めて何も無かったときと、別の字になる
        const saidWith = (reason) => `${actual[state.indexOf(reason)].head}／${actual[state.indexOf(reason)].note}`;
        for (const reason of ["absent", "noClass"]) if (saidWith(reason) === saidWith("unreachable")) fails.push(`${cannotIssue}: 明治期が ${reason} のときと、読めなかったときが、同じ字: ${saidWith(reason)}`);
      }
      // 「なぜそう言える？」の行の字。3 つの状態を言い分ける。行の見出しが資料の名なので、字の中では繰り返さない
      const actual = state.map((none) => A.MEIJI_NONE[none]);
      for (const [i, none] of state.entries()) {
        if (!actual[i]) fails.push(`${none}: 字が空`);
        else if (actual[i].includes(A.SOURCE.meiji)) fails.push(`${none}: 行の見出しと、資料の名が重なる: ${actual[i]}`);
      }
      if (new Set(actual).size !== state.length)
        fails.push(`3 つの状態が同じ字になっている: ${actual.join(" ／ ")}`);

      // ⚠ **③-3 広い区分で答えたことを言う**（hidetzu/konjaku#495）。
      //   ⚠ **詳細版が無い土地では、⚠ 判定が広域版へ落ちている。**⚠ **黙ると、⚠ 詳細版と同じ確かさに読める。**
      {
        const coarse = headlineOf({ landform: "低地", meiji: { kind: "area", value: "田" }, isCoarseClass: true });
        const thin = headlineOf({ landform: "低地", meiji: { kind: "area", value: "田" }, isCoarseClass: false });
        if (!coarse.note) fails.push("広い区分で答えたことを、⚠ どこにも書いていない");
        if (thin.note) fails.push(`詳細版で答えているのに、⚠ 広い区分だと言っている: ${thin.note}`);
        // ⚠ **`⚠` を付けない**（⚠ `⚠` は災害リスク専用。`CLAUDE.md` §4-1）
        if (/⚠/.test(coarse.note)) fails.push(`断りに ⚠ が入っている（⚠ 災害リスク専用）: ${coarse.note}`);
        // ⚠ **できないことから書き始めない**（`CLAUDE.md` §4-1）
        if (/^(まだ|整備|対応)/.test(A.COARSE_NOTE))
          fails.push(`広い区分の断りが、⚠ できないことから始まっている: ${A.COARSE_NOTE}`);
      }
      // ⚠ **否定された動作で言わない**（2026-08-31。Owner 指示）。
      //   ⚠ **「作られていません」は「まだ作っていない」「壊れている」に読まれた**
      //     （⚠ 利用者役 5 名中 2 名が「アプリが壊れているか、自分の通信のせいかと思った」）。
      //   ⚠ **限界は消していない。**⚠ 資料が どこを対象にしているか の事実として言う。
      if (/作られていません|ありません$/.test(A.MEIJI_NONE.absent))
        fails.push(`資料そのものが無いことを、⚠ 否定された動作で言っている: ${A.MEIJI_NONE.absent}`);

      // ④ 昔を名指す区分の綴りが、原典とずれていないかは、test/unit/land/land-tables.test.mjs が見る

      // ⚠ **⑤ `top.js` が字を書いていないこと。**⚠ **3 状態すべてを `answer.js` から引く。**
      const TOP = readFileSync(join(NEXT, "pages/top.js"), "utf8");
      for (const text of [...Object.values(A.MEIJI_NONE), ...Object.values(A.SOURCE), A.COARSE_NOTE, COARSE_AFTER_NOTE])
        if (TOP.includes(text)) fails.push(`top.js が answer.js の字を書き写している: ${text}`);
      // ⚠ **断りを画面へ出しているか**（⚠ 返しても描かなければ、⚠ 限界が消える）
      if (!/glossNoteEl\.textContent\s*=\s*note/.test(TOP))
        fails.push("top.js が、⚠ answer.js の返す断りを画面へ入れていない（⚠ 限界が消える）");
      if (!readFileSync(join(NEXT, "index.html"), "utf8").includes('id="glossNote"'))
        fails.push("index.html に断りの置き場が無い");
      // ⚠ **状態を作るのは land.js の 1 か所**（2026-10-03。`docs/adr/0109`）。
      //   ⚠ **前は top.js と deep.js が、⚠ それぞれ生の返りを解釈していた**（掟 6）。
      //   ⚠ **だから「画面が作っていること」ではなく、⚠ 「画面が作っていないこと」を見る。**
      const LAND = readFileSync(join(NEXT, "source/land.js"), "utf8");
      for (const none of [...state, "unmatched"]) {
        if (!LAND.includes(`"${none}"`)) fails.push(`land.js が ${none} の状態を作っていない`);
        if (new RegExp(`(none|reason):\\s*"${none}"`).test(TOP))
          fails.push(`top.js が ${none} を自分で作っている（⚠ land.js が決める）`);
      }
      // ⚠ **深掘り画面も、⚠ 同じ規則で見出しを決める**（2026-08-31。Owner 指示）。
      //   ⚠ **同じ場所で、⚠ トップは「ここは 田 でした」、⚠ 深掘りは「ここは、川や海が…」だった。**
      //   ⚠ **2 つの画面が、⚠ 別の答えを見出しにしていた。**
      const DEEP = readFileSync(join(NEXT, "pages/deep.js"), "utf8");
      for (const [name, code] of [["top.js", TOP], ["deep.js", DEEP]]) if (!/KonjakuHeadline\.composeHeadline\(/.test(code))
        fails.push(name + " が headline.js の規則を通っていない（⚠ 2 つの画面が、別の見出しになる）");
      if (!/glossSrcEl\.textContent\s*=\s*label/.test(DEEP))
        fails.push("deep.js が出典ラベルを描いていない");
      // ⚠ **「言えないとき」の字を、⚠ 自前で持たない。**
      //   ⚠ **2026-08-31 に踏んだ**: ⚠ **トップだけ言い直したら、⚠ deep.js が古い字のまま残った。**
      for (const text of [...Object.values(A.MEIJI_NONE), ...Object.values(A.MEIJI_DRAWN),
                        ...Object.values(A.MEIJI_DRAWN_AROUND), A.COARSE_NOTE, COARSE_AFTER_NOTE, A.PHOTO_NOTE])
        if (DEEP.includes(text)) fails.push(`deep.js が answer.js の字を書き写している: ${text}`);
      if (!/glossNoteEl\.textContent\s*=\s*note/.test(DEEP))
        fails.push("deep.js が、⚠ answer.js の返す断りを画面へ入れていない（⚠ 限界が消える）");
      if (!readFileSync(join(NEXT, "deep.html"), "utf8").includes('id="glossNote"'))
        fails.push("deep.html に断りの置き場が無い");
      if (/この地域では、この資料が作られていません|この場所には区分がありません/.test(DEEP))
        fails.push("deep.js が「言えないとき」の字を自前で持っている（⚠ 片方だけ古くなる）");
      if (!readFileSync(join(NEXT, "deep.html"), "utf8").includes('id="glossSrc"'))
        fails.push("deep.html に出典ラベルの置き場が無い");

      // ⚠ **ラベルを画面へ出しているか**（⚠ 返しても描かなければ、⚠ 何も変わらない）。
      //   ⚠ **語の有無で見てはいけない**（2026-08-31 に踏んだ）。⚠ **`glossSrcEl` は
      //     宣言と後始末にも出るので、⚠ 描く行だけ消しても素通りした。**
      //   ⚠ **代入そのものを見る。**⚠ **画面に出ているかは実描画が見る**（⚠ ここは配線だけ）。
      if (!/glossSrcEl\.textContent\s*=\s*label/.test(TOP))
        fails.push("top.js が、answer.js の返す label を出典ラベルへ入れていない");
      if (!readFileSync(join(NEXT, "index.html"), "utf8").includes('id="glossSrc"'))
        fails.push("index.html に出典ラベルの置き場が無い");

      fails.length
        ? bad(`見出しが「問いへの近さ」順になっていない: ${fails.join(" ／ ")}`)
        : ok(`見出しは「問いへの近さ」順で、⚠ 出典を名乗る`
            + `（⚠ 明治期 → 昔を名指す ${namedPast.length} 区分 → 無い理由 ${state.length} 通り。`
            + `⚠ 字とラベルは text/ja.js の 1 か所）`);
    }
  }

  // ---- ⚠ ⑭ 利用者からの窓口は、どの画面でもメールの 1 つで、同じ中身か ----
  //
  // 窓口はメールだけ（Owner 判断。SPEC 7 節）。場所・URL・端末の情報は、自動で入れない。
  //   静的な字だけで作るので、JavaScript がこのリンクを触っていないことも見る。
  {
    const failures = [];
    const positive = { recipient, mailSubject, body };   // 字は build-band.mjs の 1 か所
    const screen = htmlFiles;
    let count = 0;
    for (const f of screen) {
      const H = readFileSync(join(NEXT, f), "utf8").replace(/<!--[\s\S]*?-->/g, "");
      const button = [...H.matchAll(/<a\b([^>]*)>([^<]*)<\/a>/g)].filter((m) => /ご意見|不具合/.test(m[2]));
      const requiredCount = f.startsWith("place/") ? 0 : 1;   // 場所のページは、帯を持たない
      if (button.length !== requiredCount) failures.push(`${f}: 窓口のリンクが ${button.length} 本（${requiredCount} 本のはず）`);
      for (const [, label, text] of button) {
        count++;
        if (text !== "ご意見・不具合報告") failures.push(`${f}: 字が違う: ${text}`);
        if (/target=|\son\w+=|\sid=|data-/.test(label)) failures.push(`${f}: 静的なリンクでない: ${label.replace(/href="[^"]*"/, "")}`);
      }
      // 件名か本文の付いた mailto は、どこに在っても同じ中身
      for (const [, h] of H.matchAll(/href="(mailto:[^"]*)"/g)) {
        const u = new URL(h.replaceAll("&amp;", "&")), key = [...u.searchParams.keys()].join();
        if (u.pathname !== positive.recipient) failures.push(`${f}: 宛先が違う: ${u.pathname}`);
        if (!u.search) continue;                            // 連絡先としてのアドレスだけのリンク
        if (key !== "subject,body" || u.searchParams.get("subject") !== positive.mailSubject || u.searchParams.get("body") !== positive.body)
          failures.push(`${f}: メールの中身が違う: ${decodeURIComponent(u.search)}`);
      }
      if (button.some(([, label]) => !/href="mailto:[^"?]+\?subject=/.test(label))) failures.push(`${f}: 窓口がメールになっていない`);
      if (/github\.com\/[\w-]+\/konjaku\/issues/.test(H)) failures.push(`${f}: GitHub の Issue への案内が残っている`);
    }
    const contactFiles = listPublic(/\.js$/);
    for (const f of contactFiles)
      if (/mailto:|menu__item/.test(readFileSync(join(NEXT, f), "utf8").replace(LINE_COMMENT, "$1")))
        failures.push(`${f}: 窓口のリンクを触っている`);
    if (existsSync(join(ROOT, ".github/ISSUE_TEMPLATE/feedback.yml"))) failures.push("利用者向けの Issue Form が残っている");
    failures.length
      ? bad(`利用者からの窓口が整っていない: ${failures.join(" ／ ")}`)
      : ok(`利用者からの窓口はメールの 1 つ（${screen.length} 画面・${count} 本とも同じ件名と見出しだけで、場所も URL も入れない。JS ${contactFiles.length} 本は触らない）`);
  }

  // ---- ⚠ ⑮ 災害の碑が、⚠ 言えないことを言っていないか ----
  //
  // ⚠ **決めたこと**（2026-08-31。Owner 判断）: ⚠ **自然災害伝承碑は全国に存在するが、
  //   ⚠ 散歩中の現在地点に対して提示できるほど高密度ではなかった。**
  //   ⚠ **だからスマホの 1 画面目には載せず、⚠ PC / Deep の「周辺に残る歴史資料」として扱う。**
  //   ⚠ **実測（分母 15 地点。⚠ 全国の話ではない）**: ⚠ 半径 1000m で **0 / 15**、2000m で 3 / 15。
  //
  // ⚠ **碑があることと、⚠ その地点が被災したことは別。**⚠ **混ぜたら落とす。**
  {
    // ⚠ **コメントを先に落とす**（`CLAUDE.md` §5）。⚠ **落とさないと、⚠ 説明コメントに書いた
    //   ⚠ 字面を検査自身が拾う。**⚠ **2026-08-31 に踏んだ**: ⚠ **出典の字を消しても、
    //   ⚠ コメントに「自然災害伝承碑」と書いてあるだけで素通りした。**
    const stripComments = (f) => readFileSync(join(NEXT, f), "utf8")
      .replace(BLOCK_COMMENT, " ").replace(HEAD_COMMENT, " ");
    const failures = [];
    const D = join(NEXT, "data", "monument");
    // 配るのは、全国で 1 つの束だけ。地方ごとに分けると、見ている地方が配信元へ伝わる。
    //   実際に出た要求は、実描画が見る（「地図をどこへ動かしても…」「どの地方の場所を選んでも…」）。
    const present = readdirSync(D, { recursive: true }).map(String);
    if (present.join() !== "all.json") failures.push(`碑のファイルが 1 つでない: ${present.slice(0, 3).join(" ")}（${present.length} つ）`);
    const monumentFiles = listPublic(/\.js$/);
    for (const f of monumentFiles) {
      const button = stripComments(f).match(/[^"'`\s]*data\/monument[^"'`\s]*/g) ?? [];
      if (button.join() !== (f === "source/nearby/monuments.js" ? "./data/monument/all.json" : "")) failures.push(`${f} が、束のほかを読もうとしている: ${button}`);
      if (/tiles\.json/.test(stripComments(f))) failures.push(`${f} が、無くしたタイルの表を読もうとしている`);
    }
    {
      await import(new URL("../../public/domain/point.js", import.meta.url).href);
      await import(new URL("../../public/domain/displacement.js", import.meta.url).href);
      await import(new URL("../../public/domain/geo.js", import.meta.url).href);
      await import(new URL("../../public/source/nearby/monuments.js", import.meta.url).href);
      const { toMonument, createBundle } = await import("../../scripts/monument-bundle.mjs");
      const M = globalThis.KonjakuMonument, raw = readFileSync(join(D, "all.json"), "utf8"), d = JSON.parse(raw), bundle = M.unpackBundle(d) ?? [];
      // 解いて、束ね直すと、1 字も違わない。道具か、解き方か、配っているものの、どれかだけが変わると落ちる
      if (!bundle.length || JSON.stringify(createBundle(d.at, bundle)) !== raw) failures.push("束を解いて束ね直すと、配っているものと違う");
      // 突き合わせる元が手元に無いので、中身の印を持つ。取り込み直したら、道具が出す新しい値に替える
      const mark = (await import("node:crypto")).createHash("sha256").update(raw).digest("hex");
      if (mark !== "3ed8b4622b28193cfb20903e078515ca25faf98ccb46edec727aeec92d694af4") failures.push(`束の中身が、取り込んだときと違う（いまの SHA-256 は ${mark}）。取り込み直したのでなければ、手で書き替わっている`);
      if (!/^\d{4}-\d\d-\d\d$/.test(d.at) || !/国土地理院/.test(d.note)) failures.push("束に、取り込んだ日か出典が無い");
      if (new Set(bundle.map((m) => m.id)).size !== bundle.length) failures.push("同じ番号の碑が 2 つある");
      const changedValue = bundle.filter((m) => !(m.lon > 122 && m.lon < 154 && m.lat > 20 && m.lat < 46) || !m.name || !m.disasterName || !m.disasterKind
        || !(m.builtYear === null || Number.isInteger(m.builtYear)));
      if (changedValue.length) failures.push(`位置か字のおかしい碑が ${changedValue.length} 件: ${changedValue[0].id}`);
      const gz = (await import("node:zlib")).gzipSync(raw).length;   // 実測 2026-12-30: 58KB
      if (gz > 80 * 1024) failures.push(`全国の束が重すぎる: gz ${Math.round(gz / 1024)}KB（上限 80KB）`);

      // 取り込みは、出典の字を変えない。番号の無いものは落とす
      const original = { properties: { ID: "x-1", LoreName: "碑", DisasterName: "昭和13年洪水<br>(1938年6月ほか)", DisasterKind: "洪水・土砂災害", LoreYear: "不明" }, geometry: { coordinates: [139.12345678, 35.1] } };
      if (JSON.stringify(toMonument(original)) !== JSON.stringify({ id: "x-1", lon: 139.123457, lat: 35.1, name: "碑", disasterName: original.properties.DisasterName, disasterKind: "洪水・土砂災害", builtYear: null })
        || toMonument({ properties: {}, geometry: original.geometry }) !== null) failures.push("取り込みが、出典の字か位置を変えている");

      // 読み物の引き方。無いと、取れなかったを混ぜない
      const lookUp = (lon, lat, button) => M.nearby({ lon, lat }, button).then((r) => `${r.state} ${r.items.length}`);
      const isReadable = async (p) => JSON.parse(readFileSync(join(NEXT, p), "utf8")), deny = async () => { throw new Error("404"); };
      const output = [await lookUp(139.7996, 35.6719, isReadable), await lookUp(145, 30, isReadable), await lookUp(139.7996, 35.6719, deny), await lookUp(145, 30, deny), await lookUp(145, 30, async () => ({}))].join(" / ");
      if (output !== "ok 3 / absent 0 / unreachable 0 / unreachable 0 / unreachable 0") failures.push(`在る・無い・取れないを言い分けていない: ${output}`);
    }

    // ⚠ **碑があること ≠ 被災したこと。**⚠ **断りを、⚠ 画面が必ず言うこと。**
    const DEEP = stripComments("pages/deep.js");
    if (!DEEP.includes("KonjakuAnswer.MONUMENT_NOTE") || !/碑があっても、この場所が被災したとは限りません/.test(stripComments("text/answer.js")))
      failures.push("「碑があっても、この場所が被災したとは限りません」を言っていない");
    // ⚠ **この場所が被災した、と読める言い方をしていないか**（⚠ 掟 §1）。
    for (const bannedText of ["この場所は被災", "ここで被害", "この地点が浸水"])
      if (DEEP.includes(bannedText)) failures.push(`碑を被災の証拠として扱っている: ${bannedText}`);
    // ⚠ **取り出した年（derived）を画面に出していないこと**（⚠ 検索・並び替え用）。
    if (/derived\.years/.test(DEEP))
      failures.push("取り出した年（derived.years）を画面に出している（⚠ 検索・並び替え用と決めてある）");
    // ⚠ **出典を名乗ること**（⚠ 地理院の資料を出す条件）。
    if (!DEEP.includes("KonjakuAnswer.MONUMENT.credit") || !/credit: "出典 国土地理院「自然災害伝承碑」"/.test(stripComments("text/answer.js"))) failures.push("出典を名乗っていない");
    // ⚠ **3 状態を言い分けること**（`docs/adr/0056`）。
    const MON = stripComments("source/nearby/monuments.js");
    for (const st of ['"ok"', '"absent"', '"unreachable"'])
      if (!MON.includes(st)) failures.push(`source/nearby/monuments.js が ${st} を返していない（⚠ 無いと取れないを混ぜている）`);

    failures.length
      ? bad(`災害の碑が整っていない: ${failures.join(" ／ ")}`)
      : ok(`災害の碑は、⚠ 深掘りだけ・⚠ 出典つき・⚠ 「碑 ≠ 被災」を言う（束の口は JS ${monumentFiles.length} 本で見た）`
          + "（全国で 1 つの束だけを配り、重さは上限内、3 状態を言い分ける）");
  }

  // ---- ⚠ ⑯ 仮想利用者レビューで出た 3 つの読み違いが、⚠ 戻っていないか ----
  //   ⚠ **2026-09-01。**⚠ **利用者役 6 名に画面だけを見せた**（⚠ 実在の利用者ではない）。
  //   ⚠ **直した不具合は検査として残す**（`CLAUDE.md` §2）。
  {
    const failures = [];
    const stripComments = (f) => readFileSync(join(NEXT, f), "utf8")
      .replace(BLOCK_COMMENT, " ").replace(HEAD_COMMENT, " ");
    const DEEP = stripComments("pages/deep.js");
    // ⚠ **HTML のコメントを先に落とす。**⚠ **落とさないと、⚠ この検査を説明する
    //   コメントの字を、⚠ 検査自身が拾う**（`CLAUDE.md` §5。⚠ 何度も踏んでいる）。
    const HTML = readFileSync(join(NEXT, "deep.html"), "utf8").replace(/<!--[\s\S]*?-->/g, " ");

    // ⚠ 1. ⚠ **資料が無いときの字が、⚠ アプリ全体の話に読まれた**（⚠ 6 名中 3 名）。
    //   ⚠ **「対象」の持ち主が字の中に無かった。**⚠ **主語を字の中で名乗ること。**
    //   ⚠ **借りて見る。**⚠ **字を写すと、⚠ 製品ではなく検査が落ちる。**
    const win = loadScript(["text/words.js", "text/answer.js"]);
    // ⚠ **4 状態になった**（2026-10-03。`docs/adr/0109`）。
    //   ⚠ **`unmatched`（読み取れなかった）を足した。**⚠ **`noClass`（区分が無い）と別。**
    const stateTexts = win.KonjakuAnswer?.MEIJI_NONE ?? {};
    if (Object.keys(stateTexts).length !== 4)
      failures.push(`KonjakuAnswer.MEIJI_NONE を読めていない（⚠ この検査が何も見ていない。⚠ ${Object.keys(stateTexts).length} 件）`);
    for (const [k, text] of Object.entries(stateTexts)) {
      if (!text.includes("この地図"))
        failures.push(`資料が無いときの字（${k}）が、⚠ 何の話かを名乗っていない: 「${text}」`);
      // ⚠ **アプリ全体の話に読める語を、⚠ 主語なしで置かない。**
      for (const bannedText of ["対象の範囲の外", "対象外", "使えません", "調べられません"])
        if (text.includes(bannedText)) failures.push(`資料が無いときの字（${k}）に、⚠ アプリ全体に読める語がある: ${bannedText}`);
    }
    // ⚠ **3 つが別の字であること**（`docs/adr/0056`）。⚠ **主語を揃えて 1 つに潰さない。**
    if (new Set(Object.values(stateTexts)).size !== Object.keys(stateTexts).length)
      failures.push("資料が無いときの状態が、⚠ 同じ字になっている（⚠ 無い・区分が無い・読み取れなかった・読み込めなかったは別）");

    // ⚠ 2. ⚠ **近くの碑が、⚠ その地点そのものの履歴に読まれた**（⚠ 6 名中 2 名）。
    //   ⚠ **一段分離して、⚠ 重要な情報より下に置くこと。**
    //   碑は「近くにあるもの」の節に入れ、断りは畳んだ中に置かない（2026-12-30。Owner 判断）。
    const position = (id) => HTML.indexOf(`id="${id}"`);
    for (const top of ["timeSec", "whySec", "groundSec"])
      if (!(position(top) >= 0 && position("nearSec") > position(top)))
        failures.push(`近くにあるもの（nearSec）が、⚠ ${top} より上にある（⚠ 重要な情報より下と決めてある）`);
    const around = HTML.match(/<section[^>]*id="nearSec"[\s\S]*?<\/section>/)?.[0] ?? "";
    if (!/<h2>[\s\S]*?<span>近くにあるもの<\/span>/.test(around))
      failures.push("碑の節の見出しが、⚠ まわりの話だと言っていない");
    const outside = around.replace(/<details[\s\S]*?<\/details>/g, "");
    for (const id of ["nearItems", "borderNote", "monLead", "aroundMiss"])
      if (!outside.includes(`id="${id}"`)) failures.push(`「近くにあるもの」の ${id} が無いか、畳んだ中に在る（⚠ 断りと、読めなかったことは隠さない）`);

    // ⚠ 3. ⚠ **読んだ資料が、⚠ 生の URL のまま並んでいた。**⚠ **資料名を押す形にすること。**
    //   ⚠ **行き先は変えない**（⚠ 出典へ直接行けることは、⚠ 別の 1 名が挙げた利点）。
    if (/>\$\{esc\(u\)\}</.test(DEEP) || /<a[^>]*>\$\{esc\(u\)\}/.test(DEEP))
      failures.push("読んだ資料が、⚠ URL そのものを字にしている（⚠ 資料名を出すと決めてある）");
    const name = DEEP.match(/link\([^,)]+, *"([^"]+)"\)/g) ?? [];
    if (name.length < 4) failures.push(`読んだ資料の資料名が ${name.length} 本しかない（⚠ 地形分類 2・明治期・標高で 4 本）`);
    for (const m of name)
      if (!/国土地理院/.test(m)) failures.push(`資料名が出典を名乗っていない: ${m}`);

    failures.length
      ? bad(`仮想利用者レビューで直したことが戻っている: ${failures.join(" ／ ")}`)
      : ok("資料が無いときの字は「この地図」を主語に持ち、⚠ 近くの碑は重要な情報より下の「近くにあるもの」に在り、断りを畳まず、"
          + "⚠ 読んだ資料は資料名を押す形（⚠ 3 状態は別の字のまま）");
  }

  // ---- ⑰ 別の端末で受け取る道が残っているか ----
  //   「スマホで保存 → PC で読む」の口。保存した場所への道は、上の帯が全部の画面で持つ（⑫）。
  {
    const failures = [];
    const HTML = (f) => readFileSync(join(NEXT, f), "utf8").replace(/<!--[\s\S]*?-->/g, " ");
    const stripComments = (f) => readFileSync(join(NEXT, f), "utf8")
      .replace(BLOCK_COMMENT, " ").replace(HEAD_COMMENT, " ");

    // ⚠ **受け取りの道は残っていること。**⚠ **合言葉が案内する住所は /take。**
    //   ⚠ **ここが切れると、⚠ 「スマホで保存 → PC で読む」が成立しない。**
    if (!existsSync(join(NEXT, "take.html")))
      failures.push("受け取り口（take.html）が無い");
    // ⚠ **本文全体に `/take` が在るか、では見ない**（⚠ 実際に素通りした）。
    //   ⚠ **住所を組み立てているところが 2 か所ある**（⚠ リンクで渡す道と、⚠ 合言葉で見せる住所）。
    //   ⚠ **片方だけ壊しても、⚠ もう片方の字を拾って通ってしまった**（`CLAUDE.md` §9）。
    //   ⚠ **組み立てているところを全部取り出して、⚠ 1 つずつ見る。**
    const address = [...stripComments("pages/saved-page.js").matchAll(/\$\{location\.(?:origin|host)\}(\/[\w-]*)/g)]
      .map((m) => m[1]);
    if (address.length < 2)
      failures.push(`受け取り口の住所を組み立てているところが ${address.length} か所しかない（⚠ リンクと合言葉で 2 か所）`);
    for (const path of address)
      if (path !== "/take")
        failures.push(`合言葉が案内する住所が /take でない: ${path}（⚠ PC 側の受け取り口が分からなくなる）`);
    // 受け取ったら一覧へ進むこと
    if (!/location\.replace\(`\.\/saved/.test(stripComments("pages/take.js")))
      failures.push("受け取ったあと、⚠ 一覧へ進んでいない（足した件数を言えなくなる）");

    failures.length
      ? bad(`別の端末で受け取る道が切れている: ${failures.join(" ／ ")}`)
      : ok("受け取りの道（/take → ./saved）は残っている");
  }


  // ---- ⚠ ⑱ バージョンは 1 か所だけが出し、⚠ 「作りかけ」と言わないか ----
  //   ⚠ **2026-09-01。Owner 指示。**⚠ **前は about / privacy / terms の 3 枚と、
  //   ⚠ 全 7 画面の `<title>` に出ていた。**
  //
  //   ⚠ **「（作りかけ）」は、⚠ 出している答えの信用を下げていた。**
  //   ⚠ **実測（2026-08-29。⚠ 利用者役 3 名。⚠ 実在の利用者ではない）**: ⚠ **3 名が全員、
  //   ⚠ 同じ形の断りを問題にした**（⚠ 上の ③ に、⚠ そのときの言葉が残っている）。
  //   ⚠ **限界を消したのではない。**⚠ **何が言えて何が言えないかは、⚠ 各画面が言う**（掟 §1）。
  {
    const failures = [];
    const screen = htmlFiles;
    // ⚠ **`_headers` は配信されない**（⚠ Cloudflare の設定）。⚠ **それでも同じ語を置かない。**
    //   ⚠ **1 か所でも残ると、⚠ 次に触る人が「まだ作りかけなんだ」と読む。**
    //   ⚠ **`data/` は取り込んだ JSON**（⚠ 出典の字がそのまま入る）。⚠ **ここでは見ない。**
    const served = [];
    const collect = (d) => { for (const e of readdirSync(d)) {
      if (e === "data") continue;
      const q = join(d, e);
      statSync(q).isDirectory() ? collect(q) : served.push(q); } };
    collect(NEXT);

    // ⚠ **「作りかけ」は、⚠ 配るもの全部から探す**（2026-09-01。⚠ Owner の指摘で直した）。
    //   ⚠ **前は `*.html` だけを、⚠ コメントを落としてから見ていた。**⚠ **2 つ漏れていた。**
    //     ⚠ **`robots.txt`** — ⚠ **配信される。**⚠ **誰でも取得できる。**
    //     ⚠ **`about.html` の HTML コメント** — ⚠ **コメントも配信物。**
    //       ⚠ **この決めごとを説明する字が、⚠ 消したはずの語を配っていた。**
    //   ⚠ **だからここではコメントを落とさない。**⚠ **落とすと、⚠ 同じ穴がもう一度開く。**
    //   ⚠ **経緯は配信物に書かない**（⚠ `docs/adr/0079`）。⚠ **書くとこの検査が落ちる。**
    for (const f of served) {
      if (/作りかけ/.test(readFileSync(f, "utf8")))
        failures.push(`${relative(NEXT, f)} が「作りかけ」と言っている（⚠ 答えの信用を下げる）`);
    }

    // ⚠ **版の数は、⚠ 利用者に見える字だけを見る。**⚠ **ここはコメントを落とす。**
    //   ⚠ **落とさないと、⚠ 上のコメントに書いた `v0.1.0` を、⚠ 検査自身が拾う**（`CLAUDE.md` §5）。
    const stripComments = (f) => readFileSync(join(NEXT, f), "utf8").replace(/<!--[\s\S]*?-->/g, " ");
    const isShowing = [];
    for (const f of screen)
      for (const m of stripComments(f).matchAll(/v\d+\.\d+\.\d+/g)) isShowing.push(`${f}:${m[0]}`);
    if (isShowing.length !== 1)
      failures.push(`バージョンを出している画面が ${isShowing.length} か所ある: ${isShowing.join(" ")}`
        + "（⚠ 1 か所に寄せると決めてある）");
    // ⚠ **その 1 か所は、⚠ 規約系のページ**（⚠ 地図の画面には出さない）。
    else if (!/^(about|privacy|terms)\.html:/.test(isShowing[0]))
      failures.push(`バージョンが規約系のページに無い: ${isShowing[0]}`);

    failures.length
      ? bad(`バージョン表記が散らばっている: ${failures.join(" ／ ")}`)
      : ok(`バージョンは ${isShowing[0]} の 1 か所だけが出し、⚠ どの画面も「作りかけ」と言わない`);
  }


  // ---- ⚠ ⑳ 読み込みの順が、⚠ 依存より後になっていないか ----
  //   ⚠ **2026-09-01 に実際に踏んだ**（`docs/adr/0080`）。
  //   ⚠ **`source/place/search.js` を `gsi-address-search.js` より先に置いた。**
  //   ⚠ **`source/place/search.js` は読み込んだ時点で `TIMEOUT_MS` を読む**ので、⚠ `undefined` になり、
  //     ⚠ **ページのスクリプトが丸ごと止まった**（⚠ 実描画 83 件中 46 件が同じ 1 行で落ちた）。
  //   ⚠ **静的検査は緑のままだった。**⚠ **順は、⚠ 誰も見ていなかった。**
  //
  // ⚠ **字面では見分けられない**（⚠ 一度そう書いて、⚠ わざと壊しても素通りした）。
  //   ⚠ **依存を読む行は関数の中にあり、⚠ 呼ぶのが最上位**だった。
  //   ⚠ **字下げで「最上位か」を判定しても当たらない。**
  // ⚠ **だから、⚠ 実際に順に読み込んで、⚠ 落ちるかを見る**（⚠ ブラウザは要らない）。
  //   ⚠ **DOM は当たり障りのない作りもので埋める**（⚠ 見たいのは読み込みの順だけ）。
  {
    const failures = [];
    const screen = htmlFiles;
    const stripComments = (f) => readFileSync(join(NEXT, f), "utf8")
      .replace(BLOCK_COMMENT, " ").replace(HEAD_COMMENT, " ");

    // ⚠ **触られたら、⚠ 何にでも化ける作りもの**（⚠ DOM も地図も、⚠ ここでは中身に興味が無い）。
    // ⚠ **文字にも数にも化ける**（⚠ `${…}` に入れられても落ちない）。
    //   ⚠ **`then` は undefined**（⚠ 返さないと await で永久に待つ）。
    //   ⚠ **`Symbol.unscopables` も undefined**（⚠ `with` が名前を外へ逃がす）。
    const anything = () => new Proxy(function () {}, {
      get: (t, k) => {
        if (k === "then" || k === Symbol.unscopables) return undefined;
        if (k === Symbol.toPrimitive) return () => "";
        if (k === "length") return 0;
        if (k === "toString" || k === "valueOf") return () => "";
        return anything();
      },
      set: () => true,
      apply: () => anything(),
      construct: () => anything(),
    });

    // ⚠ **裸の名前も、⚠ この入れ物から引かせる**（⚠ `with`）。
    //   ⚠ **`verify.js` は `KonjakuSwale` を裸で読む**（⚠ `window.` を付けない）。
    //   ⚠ **`with` を使わないと、⚠ 本物の globalThis を見に行って、⚠ 順に関係なく落ちる。**
    // ⚠ **入っていない名前だけ作りものを返す**（⚠ 入っているものは、⚠ そのまま返す）。
    //   ⚠ **`has` は常に true**（⚠ そうしないと `with` が外へ抜ける）。
    const holder = () => {
      const content = {};
      // ⚠ **`window` / `globalThis` / `self` は、⚠ 入れ物そのものを指す。**
      //   ⚠ **どのファイルも `(function(global){…})(window)` の形で名前を置く。**
      //   ⚠ **ここを作りものにすると、⚠ 置いた名前がどこにも残らない**
      //     （⚠ 実際にそうなって、⚠ 順が正しいのに落ちた）。
      const own = new Proxy(content, {
        has: () => true,
        // ⚠ **`Konjaku*` は埋めない。**⚠ **まだ置かれていなければ undefined を返す。**
        //   ⚠ **ここを作りもので埋めると、⚠ 捕まえたい不具合をこの検査自身が隠す**
        //     （⚠ 実際にそう書いて、⚠ わざと壊しても素通りした）。
        //   ⚠ **埋めてよいのは、⚠ ブラウザが最初から持っているもの**（⚠ DOM・fetch など）。
        get: (t, k) => (k in t ? t[k]
          : (k === Symbol.unscopables || k === "undefined") ? undefined   // undefined も名前なので、ここへ来る
          : (typeof k === "string" && k.startsWith("Konjaku")) ? undefined
          : (k === "window" || k === "globalThis" || k === "self") ? own
          // ⚠ **`fetch` だけは本物の Promise を返す。**⚠ **作りものだと `.then` が無い。**
          //   ⚠ **手元（Node 25）では通り、⚠ CI（Node 22）で落ちた**（2026-09-01。⚠ 実際に踏んだ）。
          //   ⚠ **`fetch(…).then(…)` を最上位で書いている画面がある。**
          //   ⚠ **外へは出ない**（⚠ 返すのは作りもの。⚠ 通信はしない）。
          : k === "fetch" ? (() => Promise.resolve(anything()))
          : k === "Promise" ? Promise : k === "Map" ? Map   // 同じ理由。約束と、それを覚える所
          : k === "Object" ? Object : k === "Set" ? Set   // 見出しの字を作る所が、足りない値と余った値を数える。作りものだと、いつも余って例外になる
          : anything()),
        set: (t, k, v) => { t[k] = v; return true; },
      });
      return own;
    };

    for (const h of screen) {
      const order = scriptsOf(stripComments(h));
      if (!order.length) continue;
      // ⚠ **画面ごとに、⚠ まっさらな入れ物から始める**（⚠ 前の画面の名前を引き継がない）。
      const win = holder();
      let dropouts = null;
      for (const f of order) {
        try {
          new Function("__win", `with (__win) { ${asScript(readFileSync(join(NEXT, f), "utf8"), f)}\n }`)(win);
        } catch (e) {
          dropouts = `${f} が読み込みで落ちた: ${String(e.message).slice(0, 90)}`;
          break;
        }
      }
      if (dropouts) failures.push(`${h}: ${dropouts}（⚠ 読み込みの順を見直す）`);
    }

    // ⚠ **1 枚も読めていないなら、⚠ この検査は何も見ていない。**
    screen.length === 0 && failures.push("画面が 1 枚も無い（⚠ この検査が何も見ていない）");

    failures.length
      ? bad(`読み込みの順が、依存より後になっている: ${failures.join(" ／ ")}`)
      : ok(`読み込みの順は、⚠ 依存より後になっていない（⚠ ${screen.length} 画面を、⚠ 実際に順に読んだ）`);
  }


  // ---- ⚠ ㉒ この一帯の地盤と揺れが、⚠ 「安全」と読ませない形になっているか ----
  //   ⚠ **2026-09-02。Owner 判断。`docs/adr/0088`。**
  //   ⚠ **20 地点で見つけた危険（hidetzu/konjaku#442）に、⚠ 1 つずつ対応する。**
  {
    const failures = [];
    let win = null;
    try { win = loadScript(["text/words.js", "source/land/ground.js", "text/answer.js"]); } catch (e) { failures.push(`ground.js / answer.js を読めない: ${e.message}`); }
    const G = win?.KonjakuGround, W = win?.KonjakuAnswer?.GROUND, text = win?.KonjakuAnswer?.formatProbability;

    if (!G || !W || !text) {
      failures.push("地盤と揺れの口を読めていない（⚠ この検査が何も見ていない）");
    } else {
      // ⚠ 1. ⚠ **丸めると 0% になる値を、⚠ 数にしない**（⚠ 軽井沢 0.000261）。
      if (text(0.000261) !== "ごくわずか")
        failures.push(`0.000261 が「ごくわずか」にならない: ${text(0.000261)}`);
      if (/^0(\.0)?%$/.test(text(0.000261)))
        failures.push("⚠ 丸めて 0% と書いている（⚠ 「起きない」と読まれる）");
      // ⚠ **境目は決めたとおり**（0.5% 未満 ／ 99.5% 以上）
      if (G.negligible !== 0.005) failures.push(`「ごくわずか」の境目が 0.5% ではない: ${G.negligible}`);
      if (G.nearlyCertain !== 0.995) failures.push(`「ほぼ確実」の境目が 99.5% ではない: ${G.nearlyCertain}`);
      if (text(1.0) !== "ほぼ確実") failures.push(`1.0 が「ほぼ確実」にならない: ${text(1.0)}`);
      if (/100%/.test(text(1.0))) failures.push("⚠ 100% と書いている");
      // ⚠ **「無い」と書かない**（⚠ ごくわずか ≠ 起きない）
      for (const v of [0, 0.000261, 0.004])
        if (/無い|ありません|ゼロ/.test(text(v))) failures.push(`${v} に「無い」と書いている: ${text(v)}`);

      // ⚠ 2. ⚠ **低い値を「安全」と読ませない断り**（⚠ 削らない）。
      if (!/揺れない/.test(W.note) || !/意味ではありません/.test(W.note))
        failures.push(`断りに「低い値も『揺れない』という意味ではありません」が無い: ${W.note}`);
      // ⚠ **「安全」「危険」を使わない**（⚠ 文書 §7）
      for (const [name, t] of Object.entries(W))
        for (const bannedText of ["安全", "危険"])
          if (typeof t === "string" && t.includes(bannedText)) failures.push(`${name} に「${bannedText}」がある`);

      // ⚠ 3. ⚠ **範囲を字の中に入れる**（⚠ 240m で区分名が変わる）。
      if (!/250m/.test(W.range)) failures.push(`範囲の字に「250m 四方」が無い: ${W.range}`);
      if (!/少し離れると/.test(W.note)) failures.push("断りに「少し離れると別の区分になる」が無い");

      // ⚠ 4. ⚠ **4 段とも出す**（⚠ 1 つだけ出すと切り取り）。
      if (G.level.length !== 4) failures.push(`揺れの段が 4 つではない（${G.level.length}）`);
      if (W.heading !== "地盤と揺れ") failures.push(`見出しが決めた字ではない: ${W.heading}`);
      // ⚠ **期間と、⚠ 何の確率かを、⚠ 見出しの中に持つ**
      if (!/30 年/.test(W.forecast) || !/見込み/.test(W.forecast))
        failures.push(`見込みの見出しに期間が無い: ${W.forecast}`);

      // ⚠ 5. ⚠ **「無い」と「取れなかった」を分ける**（`docs/adr/0056` と同じ）。
      if (W.absent.soil === W.failed.soil) failures.push("「無い」と「読めなかった」が同じ字");
      for (const t of [W.absent.soil, W.absent.forecast])
        if (!/含んでいません/.test(t)) failures.push(`「無い」の字が資料の話になっていない: ${t}`);
    }

    // ⚠ **画面が、⚠ 因果でつないでいないか**（⚠ 矢印も接続詞も置かない）。
    {
      const HTML = readFileSync(join(NEXT, "deep.html"), "utf8").replace(/<!--[\s\S]*?-->/g, " ");
      const JS = readFileSync(join(NEXT, "pages/deep.js"), "utf8")
        .replace(BLOCK_COMMENT, " ").split("\n").filter((l) => !/^\s*\/\//.test(l)).join("\n");
      if (!/id="groundSec"/.test(HTML)) failures.push("deep.html に地盤と揺れの節が無い");
      // ⚠ **分離の線より上**（⚠ この地点そのものの話。⚠ まわりの記録ではない）
      const g = HTML.indexOf('id="groundSec"'), m = HTML.indexOf('id="nearSec"');
      if (g < 0 || m < 0 || g > m) failures.push("地盤と揺れが、⚠ まわりの記録より下にある");
      for (const bannedText of ["だから", "ため揺れ", "なので", "→"])
        if (JS.includes(`"${bannedText}`) || (typeof W?.note === "string" && W.note.includes(bannedText)))
          failures.push(`因果でつなぐ語がある: ${bannedText}`);
    }

    failures.length
      ? bad(`地盤と揺れが「安全」と読ませない形になっていない: ${failures.join(" ／ ")}`)
      : ok("地盤と揺れは、⚠ 0% と書かず（⚠ 0.5% 未満は「ごくわずか」・99.5% 以上は「ほぼ確実」）、"
          + "⚠ 範囲と断りを持ち、⚠ 4 段とも出し、⚠ 「無い」と「取れなかった」を分けている");
  }

  // ---- ㉑ /about が「できること」と「言えないこと」を必ず持つか（2026-09-02。Owner 判断） ----
  {
    const failures = [];
    // ⚠ **HTML のコメントを先に落とす**（`CLAUDE.md` §5。⚠ 何度も踏んでいる）。
    const HTML = (f) => readFileSync(join(NEXT, f), "utf8").replace(/<!--[\s\S]*?-->/g, " ");
    const TOP_HTML = HTML("index.html"), ABOUT = HTML("about.html");

    // 1. /about の「できること」は、見る・残す・読む の 3 つ（2026-12-30。Owner が形と字を決めた）。
    //   保存した場所がどこに残り、いつサーバへ行くかは、「残す」の中で言う。
    const splitSections = (heading) => ABOUT.split("</section>").find((x) => x.includes(`<h2 class="about__h2">${heading}</h2>`)) ?? "";
    const splitSentences = (h) => h.replace(/<[^>]+>/g, "").replace(/\s+/g, "").split("。");
    {
      const three = [...splitSections("できること").matchAll(/<p class="steps__k">([^<]*)<\/p>\s*<p class="steps__v">([\s\S]*?)<\/p>/g)];
      if (three.map((m) => m[1]).join(" ") !== "見る 残す 読む") failures.push(`/about のできることが違う: ${three.map((m) => m[1]).join(" ")}`);
      const keep = splitSentences(three[1]?.[2] ?? "");
      if (!keep.includes("「☆保存」を押すと、この端末に残ります")) failures.push("/about の「残す」が、この端末に残ると言っていない");
      if (!keep.includes("「合言葉で共有」を押すと、サーバに送られます")) failures.push("/about の「残す」が、いつサーバに送られるかを言っていない");
      if (!splitSentences(three[2]?.[2] ?? "").includes("読めるものは、場所によって変わります")) failures.push("/about の「読む」が、どこでも同じものを読めるように言っている");
    }

    // 3. 「言えないこと」。見出しを並べ、押すと開く。見出しだけにせず、開いた中身まで見る。
    {
      const four = [...splitSections("言えないこと").matchAll(/<details class="fold">\s*<summary class="fold__s">([^<]*)<\/summary>([\s\S]*?)<\/details>/g)];
      if (four.length !== 4) failures.push(`/about の「言えないこと」が ${four.length} 個（4 個と決めてある）`);
      // 中身は docs/SPEC.md「言わないと決めているもの」から来る。文で切ってから見る
      for (const [name, inspect] of [
        ["いつ陸になったか", (t) => /いつ.*埋め立て/.test(t) && /分かりません/.test(t)],
        ["どのくらい危ないか", (t) => /自分で作った確率/.test(t) && /出しません/.test(t)],
        ["どこまで細かい話か", (t) => /番地ではなく/.test(t) && /街区くらいまで/.test(t)],
        ["資料に無いとき", (t) => /資料に無い/.test(t) && /現実に無かった/.test(t)],
      ]) if (!splitSentences(four.find((m) => m[1] === name)?.[2] ?? "").some(inspect)) failures.push(`/about の「言えないこと」の「${name}」に、中身が無い`);
    }

    // ⚠ 5. ⚠ **名乗りの行には、⚠ 名乗りしか書かない。**
    //   ⚠ **名乗りは送る・保存と同じ行なので、⚠ 器が狭い**（⚠ 実測 320px で 122px）。
    //   ⚠ **断りを同じ行に書くと、⚠ 必ず切れる**（⚠ 実際に踏んだ。⚠ 通信 28 字・現在地 33 字）。
    //   ⚠ **代入が 1 か所であることを見る。**⚠ **増えたら、⚠ また切れる字が入る道ができる。**
    {
      const TOP = readFileSync(join(NEXT, "pages/top.js"), "utf8")
        .replace(BLOCK_COMMENT, " ").replace(HEAD_COMMENT, " ")
        .split("\n").filter((l) => !/^\s*\/\//.test(l)).join("\n");
      const assignment = [...TOP.matchAll(/kickText\.textContent\s*=\s*([^;\n]+)/g)].map((m) => m[1].trim());
      if (assignment.length !== 1)
        failures.push(`名乗りの行への代入が ${assignment.length} か所ある（⚠ 1 か所だけにする）: ${assignment.join(" ／ ")}`);
      else if (!/KonjakuAnswer\.WHERE\[/.test(assignment[0]))
        failures.push(`名乗りの行に、⚠ 名乗り以外を書いている: ${assignment[0]}`);
      // ⚠ **断りの行が在ること**（⚠ 器が別なら、⚠ 折り返せる）。
      if (!/id="kickNote"/.test(TOP_HTML))
        failures.push("断りの行（#kickNote）が無い（⚠ 断りは名乗りの行に入らない）");
      if (!/\.kick__note\[hidden\]\{display:none\}/.test(readFileSync(join(NEXT, "pages/top-later.css"), "utf8")))
        failures.push("断りの行に、⚠ hidden の打ち消しが無い（⚠ display を持つ規則には要る）");
    }

    // 6. 「資料とお問い合わせ」。読んでいる資料 5 つは押すと開き、連絡先はメールの 1 つ。
    {
      const section = splitSections("資料とお問い合わせ");
      const material = [...(section.match(/<details class="fold">[\s\S]*?<\/details>/)?.[0] ?? "").matchAll(/<dt class="about__k">([^<]*)<\/dt>/g)].map((m) => m[1]);
      if (material.join(" ") !== "いまの地形 明治期の地図 空中写真 地盤と揺れ 災害の碑") failures.push(`/about の読んでいる資料が違う: ${material.join(" ") || "無い"}`);
      for (const [caseName, mark] of [
        ["字で見えるアドレス", />contact@konjaku\.hidetzu\.work<\/a>/],   // メールのアプリが開かない人のため
        ["プライバシーポリシーへの道", /href="\.\/privacy"/], ["利用規約への道", /href="\.\/terms"/],
        ["何に使うか", /お返事と、不具合を直すためだけに使います/],
      ]) if (!mark.test(section)) failures.push(`/about の「資料とお問い合わせ」に「${caseName}」が無い`);
      for (const isNarrow of ["返信のためだけ", "第三者へ渡しません"])
        if (section.includes(isNarrow)) failures.push(`/about の連絡先に、⚠ 狭い言い方が残っている: ${isNarrow}`);
      // 規約も同じアドレスを名乗ること
      const article13 = readFileSync(join(NEXT, "terms.html"), "utf8").split("第13条").at(-1).split("</section>")[0];
      if (!/<dt class="about__k">運営者<\/dt>/.test(article13) || !/>contact@konjaku\.hidetzu\.work<\/a>/.test(article13))
        failures.push("利用規約の第 13 条が、運営者と連絡先のメールを名乗っていない");
      if (ABOUT.replace(/<[^>]+>/g, " ").includes("⚠")) failures.push("/about の字に ⚠ がある（⚠ 災害リスク専用）");
    }

    // 7. 押すと開く所と目次（fold.js・about.css）。
    //   JS が無くても読めるよう、利用規約の目次は開いた形で書いておく。条文は畳まない。
    {
      const h = HTML("terms.html"), items = (x) => x.map((m) => `${m[1]}:${m[2]}`).join("\n");
      const directory = [...(h.match(/<nav class="toc"[\s\S]*?<\/nav>/)?.[0] ?? "").matchAll(/<a class="toc__a" href="#([^"]+)">([^<]*)<\/a>/g)];
      const section = [...h.matchAll(/<section class="about__sec" id="([^"]+)">\s*<h2 class="about__h2">([^<]*)<\/h2>/g)];
      if (section.length !== 13 || items(directory) !== items(section)) failures.push("利用規約の目次が、見出しと合っていない");
      const foldedPart = [...h.matchAll(/<details class="fold"([^>]*)>/g)].map((m) => m[1]);
      if (foldedPart.join() !== " open") failures.push(`利用規約の畳む所が、開いた形の目次 1 つではない（${foldedPart.length} 個）`);
      if (!/src="\.\/pages\/fold\.js"/.test(h)) failures.push("利用規約が fold.js を読んでいない");
    }
    if (!/制定日：2026年8月31日<br>改定日：2026年12月30日/.test(HTML("terms.html"))) failures.push("利用規約に、制定日と改定日が無い");
    {
      const js = readFileSync(join(NEXT, "pages/fold.js"), "utf8").match(/\(min-width:([\d.]+rem)\)/)?.[1];
      if (!js || !readFileSync(join(NEXT, "pages/about.css"), "utf8").includes(`(min-width:${js})`)) failures.push("目次を出す幅が、fold.js と about.css で違う");
    }

    // 8. **冒頭の 1 組。**⚠ **今昔の実画面から作った、⚠ 作り置きの画像**
    //   （2026-09-02。Owner 判断。`docs/adr/0084`）。
    //   ⚠ **実行時にタイルを読まない。**⚠ **読み物から、⚠ 読者の接続元を配信元へ出さないため。**
    //     ⚠ **/about は、⚠ いま外へ 1 本も出していない**（⚠ 実描画が見ている）。
    //   ⚠ **出典と、⚠ こちらで加工したことを、⚠ 必ず添える。**
    {
      // ⚠ **2026-09-02 に、⚠ 冒頭を「入口」に作り替えた**（`docs/adr/0087`）。
      //   ⚠ **問い → 昔 → いま → 地図へ の 4 つを、⚠ 最初の画面に入れる。**
      //   ⚠ **見るものは変わっていない**（⚠ 2 枚・寸法・alt・出典と加工の断り）。
      const entry = ABOUT.match(/<div class="entry">([\s\S]*?)<\/div>/);
      const figure = ABOUT.match(/<figure class="entry__pair">([\s\S]*?)<\/figure>/);
      if (!entry || !figure) {
        failures.push("/about の冒頭に、今昔の実画面の 1 組（.entry__pair）が無い");
      } else {
        const inside = figure[1];
        const imageList = [...inside.matchAll(/<img[^>]*class="entry__img"[^>]*>/g)].map((m) => m[0]);
        // ⚠ **問いが、⚠ 見出しであること**（⚠ 「このサイトについて」ではなく、⚠ 価値を先に言う）
        if (!/<h1 class="entry__q">[^<]*なんだった[^<]*<\/h1>/.test(entry[1]))
          failures.push("/about の見出しが、⚠ 問いになっていない");
        // ⚠ **地図へ行く道が、⚠ 入口の中にあること**（⚠ 読み終える前に行ける）
        const path = entry[1].match(/<a class="entry__cta" href="([^"]*)"[^>]*>([^<]*)<\/a>/);
        if (!path) failures.push("/about の入口に、⚠ 地図へ行く道（.entry__cta）が無い");
        else if (path[1] !== "./") failures.push(`/about の入口の道が、⚠ 地図を指していない: ${path[1]}`);
        // ⚠ **絵の名前は、⚠ 絵の上に重ねる**（⚠ 下に置くと、⚠ 道が最初の画面から出る）
        const label = [...inside.matchAll(/<span class="entry__tag">([^<]*)<\/span>/g)].map((m) => m[1].trim());
        if (label.length !== 2) failures.push(`冒頭の絵の名前が 2 つではない（${label.length} 個）`);
        if (new Set(label).size !== label.length) failures.push(`冒頭の絵の名前が重なっている: ${label.join(" ／ ")}`);
        // ⚠ **増やさない。**⚠ **増やすと、⚠ 下の「言えないこと」まで届く人が減る。**
        //   ⚠ **実測（2026-09-02・375px）: 3 か所に足すと 2511 → 4469px になった。**
        if (imageList.length !== 2) failures.push(`冒頭の絵が 2 枚ではない（${imageList.length} 枚）`);
        for (const g of imageList) {
          // ⚠ **寸法を属性で持つ**（⚠ 無いと、⚠ 読み込む前に行が飛ぶ）。
          if (!/width="\d+"/.test(g) || !/height="\d+"/.test(g))
            failures.push(`冒頭の絵が寸法を持っていない: ${g.slice(0, 70)}`);
          const alt = g.match(/alt="([^"]*)"/)?.[1] ?? "";
          if (alt.length < 8) failures.push(`冒頭の絵の alt が短い: 「${alt}」`);
          // ⚠ **実行時に外から読まない**（⚠ 相対の道だけ）。
          const src = g.match(/src="([^"]*)"/)?.[1] ?? "";
          if (!/^\.\/[\w.-]+\.webp$/.test(src))
            failures.push(`冒頭の絵が、⚠ 手元の画像を指していない: ${src}`);
          else if (!existsSync(join(NEXT, src.slice(2))))
            failures.push(`冒頭の絵の実ファイルが無い: ${src}`);
        }
        // ⚠ **出典と加工の断り。**⚠ **文で切ってから、⚠ 主語と述語が結びついているかまで見る**
        //   （⚠ 本文全体の test() は、⚠ どこかに似た語があれば通る。2026-08-23 に踏んでいる）。
        const note = entry[1].match(/<p class="about__figSrc">([\s\S]*?)<\/p>/);
        if (!note) {
          failures.push("冒頭の 1 組に、出典と加工の断り（.about__figSrc）が無い");
        } else {
          const sentence = note[1].replace(/<[^>]+>/g, " ").split("。")
            .map((t) => t.replace(/\s+/g, "").trim()).filter(Boolean);
          const needed = [
            // ⚠ **「出典」と「国土地理院」が、⚠ 同じ文で結びついていること。**
            //   ⚠ **国土地理院という語があるだけでは通さない**（⚠ 実際に素通りした。
            //     ⚠ 「国土地理院が公開している地理院タイル…」という別の文が残っていた）。
            ["出典として国土地理院を名乗る文", (t) => /出典/.test(t) && /国土地理院/.test(t)],
            ["こちらで加工したこと", (t) => /今昔/.test(t) && /(切り取|加工|表示)/.test(t)],
            ["原図そのままではないこと", (t) => /原図/.test(t) && /ではありません/.test(t)],
          ];
          for (const [name, inspect] of needed)
            if (!sentence.some(inspect)) failures.push(`冒頭の断りに、${name}が書かれていない`);
          if (!/maps\.gsi\.go\.jp\/development\/ichiran\.html/.test(note[1]))
            failures.push("冒頭の断りに、地理院タイル一覧へのリンクが無い");
        }
      }
      // ⚠ **作り方が再現できること**（`CLAUDE.md` §6）。⚠ **manifest と実ファイルを突き合わせる。**
      //   ⚠ **ここでは撮り直さない**（⚠ 通信もブラウザも要らない口を呼ぶ）。
      try {
        execFileSync(process.execPath, ["scripts/generate-about-hero.mjs", "--check"],
          { cwd: ROOT, encoding: "utf8" });
      } catch (e) {
        failures.push(`冒頭の 1 組が、作り方の記録と合っていない: ${String(e.stderr || e.message).split("\n").find((l) => /Error|違い|ありません/.test(l)) ?? ""}`);
      }
    }

    failures.length
      ? bad(`初めて開いた人への案内が欠けている: ${failures.join(" ／ ")}`)
      : ok("/about は「見る・残す・読む」と「言えないこと」を持ち、"
          + "⚠ 冒頭は今昔の実画面 2 枚・出典と加工の断りつき。利用規約は、目次と見出しが合う");
  }

  // ---- ⚠ ㉓ 狭い幅で畳むとき、⚠ 散歩中に要るものまで畳んでいないか ----
  // ⚠ **実測（2026-09-03・375×667・春日部）**: ⚠ **板が画面の 57%、⚠ 見える地図は 130px しかなかった。**
  //   ⚠ **「どこの話か」を地図から読み取れない**（`docs/adr/0091`。Owner 判断）。
  // ⚠ **畳んだのは、⚠ 写真の年代・根拠・凡例。**
  //   ⚠ **答え・出典・2 行目・名乗り・保存は畳まない**（⚠ ADR 0083 は維持）。
  // ⚠ **実際に畳めているか・開くか・場所を変えると閉じるかは実描画が見る。**
  //   ⚠ **ここが見るのは、⚠ 器の中身の割り振りと、⚠ 幅の数を 2 か所に持っていないこと。**
  {
    const failures = [];
    const html = readFileSync(join(NEXT, "index.html"), "utf8");
    const css = ["pages/top.css", "pages/top-card.css", "pages/top-later.css"].map((f) => readFileSync(join(NEXT, f), "utf8")).join("\n");
    const js = readFileSync(join(NEXT, "pages/top.js"), "utf8");

    // 器そのもの。上げ下げするので `<div>`。開くのは外の button（aria-controls で結ぶ）。
    // ⚠ **入れ子を数えて切り出す**（⚠ 中にも `<div>` が入っている。
    //   ⚠ **非貪欲な正規表現だと、⚠ そこで閉じたことにして、⚠ 凡例が「外にある」と誤報した**）。
    const cut = () => {
      const i = html.search(/<div[^>]*id="fold"[^>]*>/);
      if (i < 0) return null;
      const begin = html.indexOf(">", i) + 1;
      let depth = 1, j = begin;
      const mark = /<div\b|<\/div>/g; mark.lastIndex = begin;
      for (let m; (m = mark.exec(html)); ) {
        depth += m[0] === "</div>" ? -1 : 1;
        if (depth === 0) { j = m.index; break; }
      }
      return depth === 0 ? html.slice(begin, j) : null;
    };
    const inside = cut();
    if (inside === null) failures.push("狭い幅で畳む器（#fold）が無い（⚠ 閉じていない）");
    else {
      // 押す口は、器の外にあること（中に置くと、畳んだときに口ごと消える）。
      const button = html.match(/<button[^>]*id="tall"[^>]*>/)?.[0] ?? "";
      if (!button || inside.includes(button)) failures.push("開く口（答えの段に重ねた #tall）が、器の外に無い");
      if (!/aria-controls="card"/.test(button) || !/aria-expanded="false"/.test(button) || !/aria-labelledby="gloss"/.test(button))
        failures.push("開く口が、何を開くか・開いているかを名乗っていない");
      // ⚠ **開いた状態を覚えない**（Owner 判断）。初めは「地図だけ」。
      if (!/data-tall="map"/.test(html))
        failures.push("初めの高さが「地図だけ」でない（⚠ 開いた状態は覚えないと決めてある）");
      if (/localStorage[^\n]*(fold|heightMode|tall)/.test(js))
        failures.push("開いた状態を localStorage に覚えている（⚠ 覚えないと決めてある）");

      // ⚠ **畳む側**（⚠ 立ち止まって読むもの）
      // ⚠ **`legend` は、⚠ 2026-09-06 に畳む側から外した**（Owner 判断。⚠ 絵を並べて決めた）。
      //   ⚠ **地図を色で塗るのに、⚠ 色の意味が初期画面に無かった。**
      //   ⚠ **利用者役 3 名（実在の利用者ではない）に色だけの画面を見せたら、
      //     ⚠ 3/3 が緑を「森・公園・緑地」と読んだ。**⚠ **1 名は「間違って覚えるくらいなら
      //     ⚠ 色がないほうがまし」と言った。**
      //   ⚠ **払う分は測ってある**（⚠ 320×640・軽井沢: 板 38% → 44%、見える地図 235 → 201px）。
      for (const id of ["erasMiss", "eras", "eraNote", "why"])
        if (!new RegExp(`id="${id}"`).test(inside))
          failures.push(`${id} が畳む器の外にある（⚠ 初期表示で地図を圧迫する）`);
      // ⚠ **畳まない側**（⚠ 散歩中に、⚠ 数秒で要るもの）
      for (const [id, whatKind] of [
        ["gloss", "答え"], ["glossSrc", "出典"], ["sub", "2 行目（成り立ち）"],
        ["kickText", "名乗り（どこの話か）"], ["save", "保存"],
        ["legend", "凡例（地図の色の意味）"],
      ]) {
        if (!new RegExp(`id="${id}"`).test(html)) { failures.push(`${whatKind}（#${id}）が無い`); continue; }
        if (new RegExp(`id="${id}"`).test(inside)) failures.push(`${whatKind}（#${id}）まで畳んでいる`);
      }
      // 読み物への口は 1 つだけ。畳む器の外に在り、/about が同じ字で案内している
      {
        const body = html.replace(/<!--[\s\S]*?-->/g, " ");
        const button = [...body.matchAll(/<a[^>]*href="\.\/deep[^"]*"[^>]*>([^<]*)<\/a>/g)].map((m) => m[1].trim());
        if (button.length !== 1 || button[0] !== "くわしく →") failures.push(`読み物への口が「くわしく →」1 つでない（${button.join("・") || "無い"}）`);
        if (/id="deepLink"/.test(inside)) failures.push("読み物への口が畳む器の中にある（⚠ 1 回で行けない）");
        if (!readFileSync(join(NEXT, "about.html"), "utf8").includes("「くわしく →」で"))
          failures.push("/about が、読み物への口を同じ字で案内していない");
      }
    }

    // ⚠ **幅の数を 2 か所に持たない**（`CLAUDE.md` §3）。
    //   ⚠ **畳むかどうかは CSS の 1 か所が決め、⚠ JavaScript はそれを読むだけ。**
    //   ⚠ **実際に一度 `matchMedia("(min-width:700px)")` と書いて、⚠ ここで落ちている。**
    if (!/\.fold::before\s*\{[^}]*content\s*:/.test(css))
      failures.push("畳むかどうかを CSS（.fold::before）が決めていない");
    // ⚠ **凡例に出す数も同じ形**（2026-09-06。hidetzu/konjaku#494）。
    //   ⚠ **一度 `innerWidth < 344` と JavaScript に書いて、⚠ 幅の数が 2 か所になった。**
    if (!/#legend::before\s*\{[^}]*content\s*:/.test(css))
      failures.push("凡例に出す数を CSS（#legend::before）が決めていない");
    if (!/@media\s*\(min-width:\s*\d+px\)[\s\S]{0,200}#legend::before\s*\{[^}]*content\s*:/.test(css))
      failures.push("凡例の数が幅で変わる指定（@media の #legend::before）が無い");
    if (/getComputedStyle\([^)]*legend[^)]*"::before"\)/.test(js) === false)
      failures.push("JavaScript が #legend::before を読んでいない（⚠ 数を自分で決めている）");
    if (!/@media\s*\(min-width:\s*700px\)[\s\S]{0,200}\.fold::before\s*\{[^}]*content\s*:\s*"open"/.test(css))
      failures.push("広い幅で畳まない指定（.fold::before の content:\"open\"）が無い");
    // ⚠ **`clientWidth` は見ない**（⚠ 地図の器の寸法に使っており、⚠ 幅の分岐ではない）。
    //   ⚠ **見るのは「幅で分岐する道具」と「幅の数そのもの」。**
    const stripped = js.replace(BLOCK_COMMENT, " ").replace(HEAD_COMMENT, " ");
    if (/matchMedia/.test(stripped))
      failures.push("JavaScript が matchMedia で幅を見ている（⚠ 幅の数は CSS の 1 か所だけが持つ）");
    if (/\b700\b/.test(stripped))
      failures.push("JavaScript に幅の数（700）が書いてある（⚠ CSS と 2 か所になる）");
    if (!/getComputedStyle\([^)]*fold[^)]*,\s*"::before"\)/.test(js))
      failures.push("JavaScript が、CSS の決めた畳み方を読んでいない");

    // ⚠ **広い幅では、⚠ 押す口を出さない**（⚠ 押しても何も起きない導線を置かない。ADR 0026）。
    if (!/^[^@{}]*\.head__open[^{}]*\{display:none\}/m.test(css))
      failures.push("広い幅で、開く口を隠していない（⚠ 畳まないのに押す口だけ出る）");

    failures.length
      ? bad(`狭い幅の畳み方が壊れている: ${failures.join(" ／ ")}`)
      : ok("狭い幅では写真の年代・根拠・凡例を畳み、⚠ 答え・出典・2 行目・名乗り・保存は畳まない"
          + "（⚠ 幅の数は CSS の 1 か所。⚠ 開いた状態は覚えない）");
  }

// ---- ⚠ ㉔ 土地の境目が 1 地点だけで、⚠ 探索画面になっていないか ----
  // ⚠ **v0.3.0 のテーマ**（2026-09-05。Owner 判断。`docs/adr/0092`）。
  //   ⚠ **`/peel` の「別の場所を探す導線を足さない」を、⚠ このテーマのために動かした。**
  //   ⚠ **動かしたぶん、⚠ ガードレールを検査で固定する**（⚠ 規則だけでは約束にしかならない）。
  //
  // ⚠ **実測（2026-09-04・24 地点・z16・3×3 タイル・上限 600m）**:
  //   ⚠ **出せる 17 地点（71%）／ 足元が無い 7 地点（29%）。**
  //   ⚠ **距離は 9〜283m・中央値 100m。**⚠ **「歩いて向かう場所」ではない。**
  {
    const failures = [];
    const html = readFileSync(join(NEXT, "deep.html"), "utf8");
    // ⚠ **コメントを先に落とす**（`CLAUDE.md` §5）。⚠ **落とさないと、
    //   ⚠ この節を説明したコメントの字を、⚠ 検査自身が拾う**（⚠ 実際に 2 件拾った）。
    const stripComments = (f) => readFileSync(join(NEXT, f), "utf8")
      .replace(BLOCK_COMMENT, " ").replace(HEAD_COMMENT, " ");
    const js = stripComments("pages/deep.js");
    const ans = readFileSync(join(NEXT, "text/answer.js"), "utf8");

    // 境目は「近くにあるもの」の中の 1 行（2026-12-30）。一覧にも、行き先にもしない。
    //   ⚠ **押せる導線を持たない。**⚠ **押しても何も起きない導線を置かない**（ADR 0026）。
    //   ⚠ **ここは「そこに在るという事実」であって、⚠ 行き先ではない。**
    if (!/id="near"[^>]*\shidden/.test(html)) failures.push("まわりの一覧（near）が既定で hidden ではない（⚠ 出せない土地でも出てしまう）");
    const build = js.match(/const surroundingRows = [\s\S]*?\n  \};/)?.[0] ?? "";
    if (!build) failures.push("deep.js の「surroundingRows」を読めない（⚠ この検査が何も見ていない）");
    if (/"(a|button|input)"/.test(build)) failures.push("まわりの行に押せるものがある（⚠ ここは行き先ではない）");

    // ⚠ **字は `answer.js` が持つ**（`domain.md`）。⚠ **画面のコードが字を決めない。**
    //   ⚠ **字を書き写さない。**⚠ **製品から借りて、⚠ 画面のコードに無いことを見る。**
    const band = ans.match(/const BORDER = \{[\s\S]*?\n\};/)?.[0] ?? "";
    if (!band) failures.push("answer.js の BORDER を読めない（⚠ この検査が何も見ていない）");
    else {
      const name = band.match(/name:\s*\([^)]*\)\s*=>\s*`([^`]*)`/)?.[1];
      if (!name) failures.push("answer.js が、境目の名を持っていない");
      else if (/との境目/.test(js)) failures.push("deep.js が境目の名の字を決めている");
      // ⚠ **「地面」とも「土地が変わる」とも言わない**（2026-09-05。Owner 指摘）。
      //   ⚠ **向こうが「水部」のことがある。**⚠ **水部は土地ではない。**
      //   ⚠ **`/` と同じく「境目」で言う**（⚠ 2 画面で言い方をそろえた）。
      for (const [caseName, mark] of [["地面", /地面/], ["土地が変わる", /土地が.*変わ/]])
        if (mark.test(name ?? "")) failures.push(`名が「${caseName}」と言っている: 「${name}」`);
      if (!/境目/.test(name ?? "")) failures.push(`名が「境目」と言っていない: 「${name}」`);
      // ⚠ **文も同じ。**⚠ **「A から B に変わります」は、⚠ B が水部のとき矛盾する。**
      const sentence = band.match(/sentence:\s*\([^)]*\)\s*=>\s*`([^`]*)`/)?.[1] ?? "";
      if (!sentence) failures.push("answer.js の文を読めない");
      else {
        if (/変わ/.test(sentence)) failures.push(`文が「変わる」と言っている: 「${sentence}」`);
        if (!/境目/.test(sentence)) failures.push(`文が「境目」と言っていない: 「${sentence}」`);
        for (const [caseName, mark] of [["どこから", /\$\{from\}/], ["どこへ", /\$\{to\}/]])
          if (!mark.test(sentence)) failures.push(`文に「${caseName}」が無い: 「${sentence}」`);
      }
    }
    for (const text of ["現地の見た目が変わるとは限りません"])
      if (js.includes(text)) failures.push(`deep.js が字を決めている: 「${text}」`);
    // ⚠ **現地の見た目の話にしない**（⚠ 地図の上の区分の境目でしかない）。
    if (!/現地の見た目が変わるとは限りません/.test(band))
      failures.push("断り（現地の見た目が変わるとは限らない）が無い");
    if (!/出典[^\n]*国土地理院/.test(band)) failures.push("出典（国土地理院）を名乗っていない");

    // ⚠ **所要時間を出さない**（⚠ 実測していない。⚠ 歩く速さも道のりも知らない）。
    for (const bannedText of [/徒歩\s*約?\s*\d/, /\d+\s*分(で|ほど|くらい|程度)/, /所要/])
      if (bannedText.test(band) || bannedText.test(js)) failures.push("所要時間を出している（⚠ 実測していない）");

    // ⚠ **ここもコメントを落としてから見る**（⚠ 落とさずに 1 本素通りさせた。
    //   ⚠ 説明の JSDoc に `{ state:"足元が無い" }` と書いてあり、⚠ それを拾っていた）。
    const bor = stripComments("domain/nearby/border.js");
    // ⚠ **判定は `border.js` の 1 か所**（⚠ 同じ問いに答える実装を 2 つ持たない）。
    if (!/KonjakuBorder/.test(stripComments("source/verify.js")))
      failures.push("verify.js が border.js を使っていない（⚠ 判定を 2 か所に持たない）");
    // ⚠ **対照表を渡していること**（⚠ 渡さないと、⚠ 名前が同じものを境目にしてしまう）
    if (!/classNames:\s*tbl\?\.codes/.test(stripComments("source/verify.js")))
      failures.push("verify.js が border.js へ対照表を渡していない（⚠ 名前が同じものを弾けない）");
    for (const bannedText of ["document.", "window.", "fetch("])
      if (bor.includes(bannedText))
        failures.push(`border.js が ${bannedText} を触っている（⚠ DOM も地図も fetch も持たない）`);
    // ⚠ **「無い」と「読めなかった」と「見えている範囲に無い」を分ける**（掟の一行目）。
    for (const st of ["足元が無い", "見えない", "遠い"])
      if (!bor.includes(`"${st}"`)) failures.push(`border.js が「${st}」を言い分けていない`);

    // ⚠ **字を読むだけでは足りない。**⚠ **実際に走らせて、⚠ 言い分けを確かめる。**
    //   ⚠ **ここでしか見つからないものがある**（⚠ 実描画は、⚠ 見えている範囲の外を作れない）。
    //   ⚠ **`ground.js` と同じ作法で借りる**（⚠ ブラウザ抜きで回る形にしてある）。
    {
      let win = {};
      try { win = loadScript(["domain/point.js", "domain/displacement.js", "domain/geo.js", "domain/nearby/border.js"]); }
      catch (e) { failures.push(`border.js を読めない: ${e.message}`); }
      const B = win.KonjakuBorder;
      if (!B) failures.push("border.js の口を読めていない（⚠ この検査が何も見ていない）");
      else {
        // ⚠ **東西に並べた 2 つの面。**⚠ **境目は経度 0。**⚠ **点は西側。**
        const polygon = (code, x0, x1) => ({ properties: { code }, geometry: { type: "Polygon",
          coordinates: [[[x0, -0.02], [x1, -0.02], [x1, 0.02], [x0, 0.02], [x0, -0.02]]] } });
        const west = polygon("A", -0.02, 0), east = polygon("B", 0, 0.02);

        // ⚠ 1. ⚠ **別の区分が在れば、⚠ 距離と方角を出す**
        const a = B.border([west, east], { lon: -0.0005, lat: 0 }, { visibleRangeM: 900 });
        if (a.state !== "ok" || a.toCode !== "B" || a.bearing !== "E")
          failures.push(`境目を出せていない: ${JSON.stringify(a)}`);

        // ⚠ 2. ⚠ **同じ区分の継ぎ目は、⚠ 境目ではない**（2026-09-05 に踏んだ）
        const b = B.border([west, polygon("A", 0, 0.005), polygon("B", 0.005, 0.02)], { lon: -0.0005, lat: 0 },
          { visibleRangeM: 900 });
        if (b.state === "ok" && b.m < 100)
          failures.push(`同じ区分の継ぎ目を境目と数えている: ${JSON.stringify(b)}`);

        // ⚠ 3. ⚠ **見えている範囲の外を、⚠ 「在る」と言わない**（掟の一行目）。
        //   ⚠ **実描画では作れない形**（⚠ あちらは世界を 1 色に塗るしかない）。
        const c = B.border([polygon("A", -0.02, 0.004), polygon("B", 0.004, 0.02)], { lon: -0.0005, lat: 0 },
          { visibleRangeM: 100 });
        if (c.state !== "見えない")
          failures.push(`見えている範囲の外を「在る」と言っている: ${JSON.stringify(c)}`);

        // ⚠ 4. ⚠ **足元に区分が無いとき、⚠ 「境目が無い」と言わない**
        const d = B.border([east], { lon: -0.01, lat: 0 }, { visibleRangeM: 900 });
        if (d.state !== "足元が無い")
          failures.push(`足元が無いのに、別のことを言っている: ${JSON.stringify(d)}`);

        // ⚠ 5. ⚠ **上限より遠い境目は出さない**（⚠ 歩いて確かめられる範囲まで）
        const e = B.border([polygon("A", -0.02, 0.01), polygon("B", 0.01, 0.02)], { lon: -0.0005, lat: 0 },
          { visibleRangeM: 5000 });
        if (e.state !== "遠い") failures.push(`上限より遠い境目を出している: ${JSON.stringify(e)}`);

        // ⚠ 6. ⚠ **コードが違っても、⚠ 表示名が同じなら境目にしない**（2026-09-05 に踏んだ）。
        //   ⚠ **実測: 仙台で「台地･段丘 → 台地･段丘」と出た。**
        //   ⚠ **画面に出るのは名前なので、⚠ 「同じものとの境目」に見える。**
        const sameName = B.border([west, east], { lon: -0.0005, lat: 0 },
          { visibleRangeM: 900, classNames: { A: "台地･段丘", B: "台地･段丘" } });
        if (sameName.state === "ok")
          failures.push(`表示名が同じものを境目にしている: ${JSON.stringify(sameName)}`);
        // ⚠ **名前が違えば、⚠ ちゃんと出す**（⚠ 何でも弾く形になっていないか）
        const alias = B.border([west, east], { lon: -0.0005, lat: 0 },
          { visibleRangeM: 900, classNames: { A: "台地･段丘", B: "水部" } });
        if (alias.state !== "ok" || alias.toCode !== "B")
          failures.push(`名前が違うのに境目を出していない: ${JSON.stringify(alias)}`);
        // ⚠ **対照表を渡さないときは、⚠ コードだけで見分ける**（⚠ 前と同じ挙動に落ちる）
        const withoutTable = B.border([west, east], { lon: -0.0005, lat: 0 }, { visibleRangeM: 900 });
        if (withoutTable.state !== "ok")
          failures.push(`対照表が無いときに、⚠ 境目を出さなくなっている: ${JSON.stringify(withoutTable)}`);

        // ⚠ **⑦ 最短点を返し、⚠ それが境目の上にあること**（2026-10-10 に足した）。
        //
        // ⚠ **`m` を測ったのと同じ点を返すだけ**（`border.js` の `nearestFeature` を `restore()` へ通す）。
        //   ⚠ **2 回目の計算をしない**（掟 6）。⚠ **地図に印を置く側は、⚠ この点を読むだけ。**
        // ⚠ **突き合わせる相手は、⚠ 別の道で得たものにする**（`CLAUDE.md` §9）:
        //   ⚠ **境目の経度は作り物の側が知っている。**⚠ **距離は返りの `m` と、⚠ ここで測り直す。**
        // ⚠ **赤道だけで確かめない。**⚠ **経度 1 度の距離が緯度で変わるので、⚠ 日本の緯度でも見る。**
        {
          const boundary = 139.7533;
          const frame = (code, x0, x1) => ({ properties: { code }, geometry: { type: "Polygon",
            coordinates: [[[x0, 35.96], [x1, 35.96], [x1, 35.98], [x0, 35.98], [x0, 35.96]]] } });
          const r = B.border([frame("A", 139.74, boundary), frame("B", boundary, 139.77)], { lon: 139.7523, lat: 35.97 },
            { visibleRangeM: 900 });
          if (r.state !== "ok") failures.push(`⑦ の作り物で境目が出ていない: ${JSON.stringify(r)}`);
          else if (![r.point?.lon, r.point?.lat].every(Number.isFinite))
            failures.push(`境目の点を返していない: ${JSON.stringify(r.point)}`);
          else {
            const { lon, lat } = r.point;
            // ⚠ **境目は経線なので、⚠ 点の経度は境目の経度・点の緯度は入力の緯度**
            if (Math.abs(lon - boundary) > 1e-6)
              failures.push(`境目の点が境目の上に無い（経度 ${lon} ／ 境目 ${boundary}）`);
            if (Math.abs(lat - 35.97) > 1e-6)
              failures.push(`境目の点の緯度が入力とずれている（${lat} ／ 入力 35.97）`);
            // ⚠ **ここで測り直して、⚠ 返りの `m` と合うこと**（⚠ 別の道で突き合わせる）
            const remeasured = Math.hypot((lon - 139.7523) * METERS_PER_DEGREE * Math.cos(35.97 * Math.PI / 180),
                                         (lat - 35.97) * METERS_PER_DEGREE);
            if (Math.abs(remeasured - r.m) > 1.5)
              failures.push(`点までの距離が m と合わない（測り直し ${remeasured.toFixed(1)}m ／ 返り ${r.m}m）`);
          }
          // ⚠ **出せないときは点も返さない**（⚠ 画面が「無い境目」に印を置かないため）
          for (const cannotIssue of [
            B.border([frame("B", boundary, 139.77)], { lon: 139.74, lat: 35.97 }, { visibleRangeM: 900 }),
            B.border([frame("A", 139.74, 139.77)], { lon: 139.7523, lat: 35.97 }, { visibleRangeM: 900 }),
          ]) if ("point" in cannotIssue) failures.push(`出せないのに点を返している: ${JSON.stringify(cannotIssue)}`);
        }
      }
    }

    // ⚠ **`docs/SPEC.md` が言っていることと、⚠ 画面が食い違っていないか**（2026-09-05）。
    //   ⚠ **SPEC は「何が言えるか」の正本。**⚠ **画面のガードレールと、⚠ 別々に古くならないようにする。**
    //   ⚠ **数はここに書かない。**⚠ **SPEC の字と、⚠ 画面の実物を突き合わせる。**
    {
      const SPEC = readFileSync(join(ROOT, "docs/SPEC.md"), "utf8");
      const row = SPEC.split("\n").find((l) => /\| 土地の境目 \|/.test(l));
      if (!row) failures.push("docs/SPEC.md が「土地の境目」を知らない");
      else {
        // ⚠ **1 地点だけ、と言っていること**（⚠ 画面もそうなっている）
        if (!/1 地点/.test(row)) failures.push(`SPEC が「1 地点だけ」と言っていない: ${row.slice(0, 60)}`);
        // ⚠ **限界を書いていること**（⚠ 現地の見た目・読んだ範囲・出せない土地）
        for (const [caseName, mark] of [
          ["現地の見た目とは別だという断り", /現地の見た目/],
          ["読んだ範囲の外は「無い」ではないこと", /読んでいない/],
          ["出せない土地があること", /出せない土地/],
        ]) if (!mark.test(row)) failures.push(`SPEC の「土地の境目」に${caseName}が無い`);
      }
    }

    // ⚠ **散歩中の画面（`/`）にも 1 行だけ出す**（2026-09-05。Owner 判断）。
    //   ⚠ **`/deep` は詳しい提示、⚠ `/` は気づきだけ**（⚠ 役割を分ける）。
    //   ⚠ **見出しを足さない。**⚠ **1 行だけで意味が通ること。**
    //   ⚠ **押せる導線にしない**（⚠ `/deep` と同じ）。
    {
      const TOP = readFileSync(join(NEXT, "index.html"), "utf8");
      const row = TOP.match(/<p class="edge" id="edge"[^>]*>([\s\S]*?)<\/p>/);
      if (!row) failures.push("/ に「土地の境目」の 1 行が無い");
      else {
        // ⚠ **既定で出さない**（⚠ 出せない土地では行ごと出さない）
        if (!/<p class="edge" id="edge"[^>]*\shidden/.test(TOP))
          failures.push("/ の 1 行が既定で hidden ではない（⚠ 出せない土地でも出てしまう）");
        // ⚠ **押せる導線を持たない**
        for (const bannedText of [/<a\b/, /<button\b/])
          if (bannedText.test(row[1])) failures.push("/ の 1 行に押せるものがある（⚠ ここは行き先ではない）");
        // ⚠ **見出しを足さない**（⚠ 板は畳んだばかり。⚠ 段を増やさない）
        if (/<h[1-6]\b/.test(row[1])) failures.push("/ の 1 行に見出しが足されている");
      }
      // ⚠ **字は answer.js が持つ**（⚠ `/` 用の 1 行）
      if (!/oneLine:\s*\(/.test(ans)) failures.push("answer.js が、/ 用の 1 行を持っていない");
      const oneLine = loadScript(["text/words.js", "text/answer.js"]).KonjakuAnswer.BORDER.oneLine({ bearing: "NE", m: 230, landClass: "水部" });
      if (!oneLine) failures.push("answer.js の 1 行を読めない（⚠ この検査が何も見ていない）");
      else {
        // ⚠ **1 行だけで意味が通ること**（⚠ 見出しが無い。⚠ 何が変わるのかを、⚠ その行が言う）
        for (const [caseName, mark] of [["方角", /北東/], ["距離", /230m/],
                                ["向こう側の区分", /水部/],
                                // ⚠ **何の話かを、⚠ その行が言う**（2026-09-05。Owner 指示）。
                                //   ⚠ **前は「土地が … に変わります」だった。**
                                //   ⚠ **向こうが「水部」のとき、⚠ 土地が水になると読めた。**
                                //   ⚠ **水部は土地ではない。**⚠ **「境目がある」と言う形にした。**
                                ["何の話か", /境目/]])
          if (!mark.test(oneLine)) failures.push(`/ の 1 行に「${caseName}」が無い: 「${oneLine}」`);
        // ⚠ **土地が別のものに「変わる」とは言わない**（⚠ 向こうが水部のことがある）
        for (const isNarrow of ["土地が", "地面が"])
          if (oneLine.includes(isNarrow))
            failures.push(`/ の 1 行が「${isNarrow}」と言っている（⚠ 向こうが水部のことがある）: 「${oneLine}」`);
      }
      // ⚠ **判定は border.js の 1 か所**（⚠ / も /deep も同じものを使う）
      const strippedTop = stripComments("pages/top.js");
      if (!/parts\.border\(/.test(strippedTop) || !/\{ border \} = Konjaku[,;]/.test(stripComments("pages/index-entry.js")))
        failures.push("top.js が border.js の判定を使っていない（⚠ 判定を 2 か所に持たない）");
      // ⚠ **古い結果で、いまの画面を上書きしない**（`.claude/rules/javascript.md`）。
      //   ⚠ **名前が在るだけでは足りない**（⚠ わざと壊しても素通りした）。
      //   ⚠ **増やす行と、⚠ 比べる行の両方を見る。**
      //   ⚠ **これは字の検査で、⚠ 挙動の証明ではない。**⚠ **そう分かるように書く。**
      for (const [caseName, mark] of [
        ["番号を増やす行", /\+\+\s*borderSequence/],
        ["いまの番号と比べる行", /!==\s*borderSequence/],
      ]) if (!mark.test(strippedTop))
        failures.push(`top.js の「古い結果を捨てる」に${caseName}が無い（⚠ 名前だけでは効かない）`);

      // ⚠ **地図の上の印**（2026-10-10。⚠ **1 行が指している場所を、⚠ 地図でも示す**）。
      //
      // ⚠ **なぜ要るか**: ⚠ **36 区分を 7 色（土地の種類）にまとめて塗る。**
      //   ⚠ **同じ種類どうしの境目は、⚠ 面の色では 1 画素も見えない。**
      //   ⚠ **`docs/adr/0052` が「面の色に任せる」と委託した先が、⚠ そこだけ果たせていない。**
      //
      // ⚠ **ここは字の検査。**⚠ **実際に出るか・どこに出るかは実描画が見る。**
      {
        // ⚠ **印は 1 つだけ**（`docs/adr/0092`「2 地点以上を出さない」）
        const sandbox = [...strippedTop.matchAll(/className\s*=\s*"edge-mark"/g)].length;
        if (sandbox !== 1) failures.push(`/ の境目の印の器が ${sandbox} 個ある（⚠ 1 つだけと決めてある）`);
        // ⚠ **押せない・字を持たない**（⚠ 字は `#edge` が全部言っている。⚠ 2 か所で言わない）
        if (!/edgeMark\.setAttribute\("aria-hidden", "true"\)/.test(strippedTop))
          failures.push("/ の境目の印に aria-hidden が無い（⚠ 字は #edge が言っている）");
        if (/edgeMark\.textContent/.test(strippedTop))
          failures.push("/ の境目の印に字を入れている（⚠ #edge と 2 か所で言うことになる）");
        if (!/\.edge-mark\{[^}]*pointer-events:\s*none/.test(stripComments("pages/top-later.css").replace(/\s+/g, (m) => m.includes("\n") ? "\n" : " ")))
          failures.push("/ の境目の印が pointer-events:none になっていない（⚠ ここは行き先ではない）");
        // ⚠ **描くのは 1 か所**（⚠ `drawEdge` は点を控えるだけ。⚠ `draw()` が置く）
        const put = [...strippedTop.matchAll(/function placeBorder\(/g)].length;
        if (put !== 1) failures.push(`placeBorder が ${put} 個ある（⚠ 描くのは 1 か所）`);
        // ⚠ **前の場所の点を持ち越さない。**⚠ **投げる前に消していること。**
        //
        // ⚠ **`drawEdge` の中だけを見る**（2026-10-10 に直した）。
        //   ⚠ **実際に素通りした**: ⚠ **消す行を丸ごと消しても、⚠ 宣言（`let 境目の点 = null`）が
        //     ⚠ `await` より前に在るので、⚠ 行番号の比べ方では通ってしまった。**
        //   ⚠ **`CLAUDE.md` §9「足した検査が、⚠ わざと壊しても素通りした」と同じ形。**
        const mainPart = strippedTop.match(/async function drawEdge\([\s\S]*?\n  \}/)?.[0] ?? "";
        if (!mainPart) failures.push("drawEdge の本体を読めない（⚠ この検査が何も見ていない）");
        else {
          const erase = mainPart.search(/borderPoint = null/);
          const throwError = mainPart.search(/await (?:nearby\.findBorder|parts\.border)\(/);
          if (erase < 0) failures.push("drawEdge が、⚠ borderPoint を消していない（⚠ 前の場所の印が残る）");
          else if (throwError >= 0 && erase > throwError)
            failures.push("borderPoint を消すのが、⚠ 判定を投げたあとになっている（⚠ 前の場所の印が残る）");
          // ⚠ **消したことを画面へ反映していること**（⚠ 変数だけ消しても、⚠ 印は残ったまま）。
          //   ⚠ **「本体のどこかに在る」では足りない**（⚠ 実際に素通りした。⚠ 末尾にも在るので）。
          //   ⚠ **消してから投げるまでの間に在ること**を見る。
          if (erase >= 0 && throwError > erase
              && !/replaceBorder\(\)/.test(mainPart.slice(erase, throwError)))
            failures.push("drawEdge が、⚠ 消したあと・投げる前に印を置き直していない（⚠ 画面に残る）");
        }
        // ⚠ **点は border.js から借りる。**⚠ **top.js で計算し直さない**（掟 6）
        for (const forbidden of ["6378137", "isInsideRing", "isInsidePolygon", "nearestOnSegment", "rings"])
          if (strippedTop.includes(forbidden))
            failures.push(`top.js に border.js の計算が写っている（${forbidden}）`);
        // ⚠ **写真の上に出さない**（⚠ その年代にこの境目があった、と読める）
        if (!/const isShown = [^;]*!era/.test(strippedTop))
          failures.push("境目の印が、⚠ 写真を出している間を見ていない");
        // ⚠ **`#edge` が出ているときだけ**（⚠ 正本を 2 つ持たない）
        if (!/const isShown = [^;]*edgeEl\.hidden/.test(strippedTop))
          failures.push("境目の印が、⚠ #edge の出す／出さないに従っていない");
        // ⚠ **色は css に置く**（⚠ `top.js` の色は、⚠ どの検査も見ていない）
        if (/edgeMark\.style\.(background|border|boxShadow)/.test(strippedTop))
          failures.push("境目の印の色を top.js で決めている（⚠ 色の検査が見ていない場所）");
      }
    }

    failures.length
      ? bad(`土地の境目の作りが壊れている: ${failures.join(" ／ ")}`)
      : ok("土地の境目は、⚠ 1 地点だけ・⚠ 押せる導線なし・⚠ 所要時間なしで、"
          + "⚠ 字は answer.js が持ち、⚠ 判定は border.js の 1 か所（⚠ 3 通りを言い分ける）");
  }

  // ---- ⚠ ㉕ 文字の大きさが、⚠ 段の外へ散っていないか ----
  // ⚠ **色は `theme.css` の 1 か所に集まったが、⚠ 文字は直書きのままだった**
  //   （hidetzu/konjaku#455）。⚠ **実測（2026-09-05）**: ⚠ **15 種・143 か所。**
  //   ⚠ **4 日で上位 4 つが +23 か所増えていた**（⚠ 放っておくと増え続ける）。
  //
  // ⚠ **上位 5 つだけを段にした**（2026-09-05。Owner 判断）。⚠ **117 か所を寄せた。**
  //   ⚠ **残りの 26 か所は直書きのまま。**⚠ **そこは落とさない**（⚠ 決めた範囲の外）。
  //   ⚠ **見た目は 1px も変えていない**（⚠ 14 画面・1829 要素を前後で突き合わせた）。
  //
  // ⚠ **見るのは 2 つ。**⚠ **段が在ること。**⚠ **段に在る値を、⚠ 直書きで書かないこと。**
  {
    const failures = [];
    const theme = readFileSync(join(NEXT, "pages/theme.css"), "utf8");
    // ⚠ **段は `theme.css` の 1 か所**（⚠ 色と同じ形）
    const level = {};
    for (const m of theme.matchAll(/--text-([\w-]+)\s*:\s*([^;]+);/g)) level[`--text-${m[1]}`] = m[2].trim();
    if (Object.keys(level).length < 5)
      failures.push(`文字の段が ${Object.keys(level).length} 個しかない（⚠ 5 段と決めてある）`);

    // ⚠ **段に在る値を、⚠ 直書きで書かない**（⚠ 段の外に同じ値が生えたら落とす）
    const valueName = new Map(Object.entries(level).map(([k, v]) => [v, k]));
    const hardcoded = [], sizeFiles = listPublic(/\.css$/);
    for (const f of sizeFiles) {
      const src = readFileSync(join(NEXT, f), "utf8").replace(BLOCK_COMMENT, " ");
      for (const m of src.matchAll(/font-size:\s*([^;}\s]+)/g)) {
        const v = m[1].trim();
        if (valueName.has(v)) hardcoded.push(`${f}: font-size:${v}（⚠ var(${valueName.get(v)}) にする）`);
      }
    }
    if (hardcoded.length)
      failures.push(`段に在る値を、⚠ 直書きしている: ${[...new Set(hardcoded)].join(" ／ ")}`);

    failures.length
      ? bad(`文字の大きさが段の外へ散っている: ${failures.join(" ／ ")}`)
      : ok(`文字の大きさは、⚠ ${Object.keys(level).length} 段が theme.css の 1 か所にあり、`
          + "⚠ 段に在る値を直書きしていない（⚠ 段の外の値は、⚠ まだ直書きのまま。" + `${sizeFiles.length} 本を見た）`);
  }

  // ⚠ **㉖ 静的に配っているものを取る口は 1 か所**（hidetzu/konjaku#99）。
  //
  // ⚠ **実測（2026-09-05・`172a680`）**: ⚠ **7 か所 / 4 ファイルで取っていた。**
  //   ⚠ **時間切れを持っていたのは 2 本だけ。**
  //   ⚠ **失敗したときの返し方も `null` / 例外 / `{ok:false}` とばらばらだった。**
  //
  // ⚠ **ばらばらだと、⚠ 「取れなかった」を「無い」に化けさせる経路が口の数だけ増える**
  //   （掟 §1）。⚠ **実際に踏んでいる**（2026-08-29。⚠ 資料を読めなくしても、
  //   ⚠ 画面は資料が無い場所とまったく同じだった）。
  //
  // ⚠ **外へ出る取得は、⚠ ここでは見ない**（⚠ 地理院・J-SHIS・受け渡しの API は別のスライス）。
  {
    const failures = [];
    const button = "source/static-json.js";
    if (!existsSync(join(NEXT, button))) failures.push(`${button} が無い（⚠ この検査が何も見ていない）`);

    // ⚠ **配り物へ `fetch(` を直に向けている場所が無いこと。**
    //   ⚠ **コメントを先に落とす**（`CLAUDE.md` §5。⚠ 落とさないと、⚠ 説明の字を拾う）。
    const direct = [], fetchFiles = listPublic(/\.(js|html)$/, [button]);
    for (const f of fetchFiles) {
      const src = readFileSync(join(NEXT, f), "utf8")
        .replace(BLOCK_COMMENT, " ").replace(HEAD_COMMENT, "");
      for (const m of src.matchAll(/fetch\(\s*[`"'][^`"']*data\//g))
        direct.push(`${f}: ${m[0].trim()}`);
    }
    if (direct.length) failures.push(`配り物を直に取りに行っている: ${direct.join(" ／ ")}`);

    // ⚠ **口を読み込んでいる画面が、⚠ 口を使う相手より先に読んでいること。**
    //   ⚠ **classic script は上から順に走る。**⚠ **後ろだと、⚠ 使う側から見えない。**
    for (const [html, active] of [["index.html", ["source/verify.js", "pages/top.js"]],
                                ["deep.html", ["source/verify.js", "pages/deep.js"]]]) {
      const src = readFileSync(join(NEXT, html), "utf8");
      const order = scriptsOf(src.replace(/<!--[\s\S]*?-->/g, "")), position = (n) => order.indexOf(n);   // 走る順。先読みの行の並びは、名前の順でしかない
      if (position(button) < 0) { failures.push(`${html} が ${button} を読み込んでいない`); continue; }
      for (const n of active)
        if (position(n) >= 0 && position(n) < position(button))
          failures.push(`${html} が ${n} を ${button} より先に読んでいる（⚠ 使う側から見えない）`);
    }

    // ⚠ **口が、⚠ 「無い」を返さないこと**（⚠ 返す形は 2 つだけ）。
    //   ⚠ **`absent` を返せるようにすると、⚠ 配信の失敗が「無い」に化ける道ができる。**
    if (existsSync(join(NEXT, button))) {
      const src = readFileSync(join(NEXT, button), "utf8")
        .replace(BLOCK_COMMENT, " ").replace(HEAD_COMMENT, "");
      const state = new Set([...src.matchAll(/state:\s*"(\w+)"/g)].map((m) => m[1]));
      if (!state.has("ok") || !state.has("unreachable"))
        failures.push(`${button} が ok / unreachable を返していない（⚠ 返す形が違う）`);
      if (state.has("absent"))
        failures.push(`${button} が absent を返している（⚠ 配信の失敗を「無い」に化けさせない）`);
      if (!/AbortSignal\.timeout/.test(src))
        failures.push(`${button} が時間切れを持っていない（⚠ 揃える先がここ）`);
    }

    // 返事を待つ所は、どこにも上限を付ける。無いと、来ない返事を黙って待ち続ける。数は口の 1 か所だけが持つ。
    //   計測を送る所は返事を待たない。下地の地図（basemap-vector.js）は、画像へ戻すまでの別の秒を持つ。
    const waitFiles = listPublic(/\.js$/, ["source/measure/measure-send.js"]);
    for (const f of waitFiles) {
      const src = readFileSync(join(NEXT, f), "utf8").replace(BLOCK_COMMENT, " ").replace(LINE_COMMENT, "$1");
      for (const m of src.matchAll(/\b(?:fetch|doFetch)\((?!\.\.\.)/g))
        if (!/signal\b/.test(src.slice(m.index, m.index + 260))) failures.push(`${f} に、待つ上限の無い取得がある: ${src.slice(m.index, m.index + 50).split("\n")[0]}`);
      if (f !== button && /AbortSignal\.timeout\(\s*\d|TIMEOUT_MS\s*=\s*\d|\b8000\b/.test(src)) failures.push(`${f} が、待つ上限の数を自分で持っている`);
    }

    failures.length
      ? bad(`静的に配っているものを取る口が 1 か所になっていない: ${failures.join(" ／ ")}`)
      : ok("静的に配っているものを取る口は static-json.js の 1 か所"
          + "（⚠ 時間切れと失敗の返し方も、⚠ そこが持つ。" + `直に取っていないかを ${fetchFiles.length} 本、待つ上限を ${waitFiles.length} 本で見た）`);
  }

  // ⚠ **㉗ 地形分類のベクトルタイルを取る口も 1 か所**（hidetzu/konjaku#494）。
  //
  // ⚠ **実測（2026-09-06・`87a35cc`）**: ⚠ **入口が 2 か所あった。**
  //   ⚠ **`verify.js` は点の判定、⚠ `top.js` は地図の面の塗り。**⚠ **キャッシュも別だった。**
  //   ⚠ **同じ URL が 2 回ずつ外へ出ていた**（⚠ / 豊洲 6/30 本・軽井沢 9/43 本）。
  //   ⚠ **`top.js` のコメントが「`verify.js` の LFC_FINE と揃える」と書いていた**
  //     （⚠ **揃わなくなりうる、という印そのもの**）。
  //
  // ⚠ **実際に食い違っていた**: ⚠ **軽井沢は詳細版が無く広域版へ落ちるので、
  //   ⚠ 文章は「いまの地形は 低地」と答えるのに、⚠ 地図は 0 画素だった。**
  {
    const failures = [];
    const button = "source/land/gsi-landform.js";
    // ⚠ **コメントを先に落とす**（`CLAUDE.md` §5）。⚠ **落とさないと、⚠ 説明の字を拾う。**
    const stripComments = (f) => readFileSync(join(NEXT, f), "utf8")
      .replace(BLOCK_COMMENT, " ").replace(HEAD_COMMENT, "");

    // ⚠ **タイルの URL を組み立てているのは、⚠ 口だけ**
    const build = [], layerFiles = listPublic(/\.js$/, [button]);
    for (const f of layerFiles) {
      for (const m of stripComments(f).matchAll(/experimental_landformclassification\d?/g))
        build.push(`${f}: ${m[0]}`);
    }
    if (build.length)
      failures.push(`レイヤ名を、⚠ 口の外に書いている: ${[...new Set(build)].join(" ／ ")}`);

    // ⚠ **配信元を組み立てているのも、⚠ 口だけ**
    //   ⚠ **レイヤ名を消しただけでは足りない**（⚠ ホストと縮尺だけでも URL は作れる）。
    const recipient = [], hostFiles = listPublic(/\.js$/, [button]);
    for (const f of hostFiles) {
      if (/maps\.gsi\.go\.jp\/xyz/.test(stripComments(f))) recipient.push(f);
    }
    if (recipient.length)
      failures.push(`タイルの配信元を、⚠ 口の外で組み立てている: ${recipient.join(" ／ ")}`);

    // ⚠ **縮尺も口が持つ**（⚠ 画面が 16 を直に書かない）
    const top = stripComments("pages/top.js");
    // ⚠ **口の `tile()` を実際に呼んでいること。**⚠ **名前が在るだけでは通さない**
    //   （⚠ 実際に素通りした。⚠ `Konjaku.landformTiles.FINE` が別の行に在るだけで通った）。
    if (!/(?:LF|Konjaku\.landformTiles)\.tile\(/.test(top))
      failures.push("top.js が口の tile() を呼んでいない（⚠ 別の口で引いている）");
    if (/const Z = 1[0-9]\b/.test(top))
      failures.push("top.js が縮尺を直に書いている（⚠ 口の FINE から取る）");

    // ⚠ **口が、⚠ 詳細版と広域版の両方を名乗ること**（⚠ 落ちる先を 1 か所で決める）
    const v = stripComments(button);
    for (const k of ["FINE", "COARSE", "NAT", "ART"])
      if (!new RegExp(`landformTiles[\\s\\S]{0,400}${k}\\s*:`).test(v))
        failures.push(`${button} の口が ${k} を持っていない`);

    failures.length
      ? bad(`地形分類のタイルを取る口が 1 か所になっていない: ${failures.join(" ／ ")}`)
      : ok("地形分類のベクトルタイルを取る口は source/land/gsi-landform.js の 1 か所"
          + `（⚠ 縮尺とレイヤ名も、⚠ そこが持つ。ほかの JS をレイヤ名で ${layerFiles.length} 本、配信元で ${hostFiles.length} 本見た）`);
  }


// ---------- 場所ごとのページ（⚠ 事前に作る 1 枚） ----------
head("場所ごとのページ");
// ⚠ **2026-10-10 に足した**（hidetzu/konjaku#535。`docs/adr/0115`）。
//
// ⚠ **検索での表示回数が 0 だった**（⚠ Search Console・2026-10-10・Owner 確認）。
//   ⚠ **索引の下地は生きている**（robots.txt 200 ／ sitemap.xml 200 ／ X-Robots-Tag 無し）。
//   ⚠ **足りないのは「検索される語」**。⚠ **索引にある 4 ページに地名が 1 つも無かった。**
//
// ⚠ **ここが見るのは「配っているものの形」だけ。**
//   ⚠ **答えが合っているかは、⚠ 実描画が見る**（⚠ 本番の判定を走らせないと出ない）。
//   ⚠ **`npm run build-place -- --check` は CI から呼ばない**
//     （⚠ 地理院を叩く。⚠ **検査が相手先の答えに依存してはいけない**。`CLAUDE.md` §9）。
{
  const failures = [];
  const creator = join(ROOT, "scripts", "build-place.mjs");
  if (!existsSync(creator)) failures.push("scripts/build-place.mjs が無い");
  else {
    // ⚠ **コメントを先に落とす**（`CLAUDE.md` §5。⚠ **落とさないと、⚠ 説明の字を拾う**）。
    const codeText = [creator, join(ROOT, "scripts", "place-page.mjs")].map((f) => readFileSync(f, "utf8")).join("\n").replace(BLOCK_COMMENT, " ")
      .split("\n").filter((l) => !/^\s*\/\//.test(l)).join("\n");
    // ⚠ **取れなかったら作らない**（⚠ 古い答えを配らない。`CLAUDE.md` §1）。
    //   ⚠ **「字があるか」では足りない**（2026-10-10。⚠ **実際に素通りさせた**）。
    //   ⚠ **`if (false)` に変えても、⚠ 関数の定義が残っていれば字は見つかる。**
    //   ⚠ **見るのは、⚠ 出すところで呼んでいるかどうか**（⚠ hidetzu/konjaku#505 と同じ型）。
    const used = (codeText.match(/isAnswerComplete\s*\(/g) ?? []).length;
    if (used < 1)
      failures.push("「答えが揃っているか」を、⚠ 定義しただけで使っていない（⚠ 取れなかったときに作ってしまう）");
    // ⚠ **判定を書いていないこと**（⚠ 本番の画面から写すだけ。`CLAUDE.md` §3）
    for (const word of ["classify", "SWALE", "GROUND_GLOSS", "inRing"])
      if (new RegExp(`\\b${word}\\b`).test(codeText))
        failures.push(`作る口が判定を持っている（${word}）。⚠ 本番の画面から写すだけにする`);
    const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));
    if (pkg.scripts?.["build-place"] !== "node scripts/build-place.mjs")
      failures.push(`package.json の build-place が違う: ${JSON.stringify(pkg.scripts?.["build-place"])}`);
  }

  // ⚠ **配っている 1 枚**（⚠ 顔ぶれと sitemap の一致は「索引の正本」の節が見ている）
  const PLACE = join(NEXT, "place");
  const tileCount = existsSync(PLACE) ? readdirSync(PLACE).filter((f) => f.endsWith(".html")) : [];
  if (!tileCount.length) failures.push("public/place/ に配るものが無い");
  for (const f of tileCount) {
    const h = readFileSync(join(PLACE, f), "utf8");
    if (!/これは生成物。手で直さない/.test(h))
      failures.push(`${f} に「生成物」の印が無い（⚠ 手で直されても気づけない）`);
    if (!/測った日: \d{4}-\d{2}-\d{2}/.test(h))
      failures.push(`${f} に測った日が無い（⚠ いつの答えか言えない。CLAUDE.md §6）`);
    // ⚠ **題に地名が入っていること**（⚠ これが無いと、⚠ 検索される語を持たない）
    const title = h.match(/<title>([^<]+)<\/title>/)?.[1] ?? "";
    if (!/は昔なんだったのか？/.test(title)) failures.push(`${f} の題が決めた形でない: ${title}`);
    if (/^は昔/.test(title)) failures.push(`${f} の題に地名が入っていない: ${title}`);
    // 出典の行に、国土地理院の名と、地理院タイル一覧へのリンクが在ること。別の行の字では数えない。
    const source = [...h.matchAll(/<p class="about__note">([\s\S]*?)<\/p>/g)].map((m) => m[1]).find((t) => t.startsWith("出典")) ?? "";
    if (!/^出典: 国土地理院「/.test(source) || !/<a href="https:\/\/maps\.gsi\.go\.jp\/development\/ichiran\.html"/.test(source))
      failures.push(`${f} の出典の行に、国土地理院の名か、地理院タイル一覧へのリンクが無い: ${source || "行が無い"}`);
    // 答えの 2 行は、別の資料から出ている。言っている分だけ、資料の名が要る。
    for (const [said, name] of [[/data-ans="head"><strong>[^<]*でした</, "「明治期の低湿地」"], [/data-ans="sub">いまの地形は/, "「地形分類（自然地形）」"]])
      if (said.test(h) && !source.includes(name)) failures.push(`${f} の出典の行に、${name} が無い: ${source || "行が無い"}`);
  }

  // ⚠ **どこかからリンクされていること**（2026-10-11。hidetzu/konjaku#535）。
  //   ⚠ **`sitemap.xml` にしか載っていないと、⚠ 孤立ページになる**（⚠ 実際にそうなっていた）。
  //   ⚠ **索引に入らない理由を 1 つ減らす。**⚠ **入るかどうかは相手が決める**（`CLAUDE.md` §9）。
  for (const f of tileCount) {
    const path = `place/${f.replace(/\.html$/, "")}`;
    const pasteOwner = readdirSync(NEXT).filter((g) => g.endsWith(".html"))
      .filter((g) => readFileSync(join(NEXT, g), "utf8").includes(`./${path}`));
    if (!pasteOwner.length)
      failures.push(`${f} が孤立している（⚠ sitemap だけ。⚠ どの画面からもリンクされていない）`);
  }

  failures.length
    ? bad(`場所ごとのページが決めたとおりでない: ${failures.join(" ／ ")}`)
    : ok(`場所ごとのページは ${tileCount.length} 枚（⚠ 生成物の印・測った日・題に地名。`
        + "⚠ 答えが合っているかは実描画が見る）");
}

}
