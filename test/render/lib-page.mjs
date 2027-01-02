// 画面の検査の手。画面を開く、出るまで待つ、字を大きくする、決まった場所と幅。
import { must } from "./lib.mjs";
import { raise } from "./lib-map.mjs";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

// **`?ll=` は緯度,経度の順**。**逆に書くと、黙って既定の場所になる。**
export const TOYOSU = "ll=35.6553,139.7967";     // 旧水部・空中写真 7 年代
export const URAYASU = "ll=35.6536,139.9021";   // 明治期が「泥地」・地形分類が「旧水部」
export const KASUKABE = "ll=35.9756,139.7523";   // 氾濫平野

// **v0.1.0 は散歩中のスマホが相手**（`docs/adr/0064`）。**既定の 1200px では測る意味が薄い。**
//   **実際に踏んだ**（2026-08-29）: **年代が横に流れる不具合を、1200px では捕まえられなかった**
//     （幅があるので 7 つとも収まってしまう）。**狭い幅で回す。**
export const SP = { width: 375, height: 667 };

// **器ではなく、結果の字を待つ**（`CLAUDE.md` §9）。
//   **「器がある」を待つと、速い環境では偶然中身も間に合い、CI でだけ落ちる。**
export const waitFor = (page, fn, label) =>
  page.waitForFunction(fn, null, { timeout: 30000 })
    .catch(() => { throw new Error(`${label}が出ないまま 30 秒たった`); });

// 出たら先へ進む。10 秒たっても出なければ、そのまま進んで、あとの must に訳を言わせる。
//   決まった秒を待つ代わりに使う。「何も起きない」を見る所には使わない。
export const whenShown = (page, fn, arg = null) => page.waitForFunction(fn, arg, { timeout: 10000 }).catch(() => {});
// 画面の外の数え（届いた返事、飛んだ計測）が 数 に届くまで
export const untilCount = async (page, read, count) => { for (let i = 0; i < 200 && read() < count; i++) await page.waitForTimeout(50); };
export const townNameFilled = (page) => whenShown(page, () => JSON.parse(localStorage.getItem("konjaku-next-saved-v1") ?? "[]")[0]?.name);
// 途中の姿を、終わりと同じ確かめに通す（watchDrawn の check に渡す）。verify は、違えば落とす関数。isBlank は、読む物がまだ画面に無い姿
export const sameAsEnd = (verify) => (now) => {
  try { must(!now.isBlank, "出ていた物が消えた"); verify(now); } catch (error) { throw new Error(`待っている途中に出た姿: ${error.message}`); }
  return true;
};
// 同じ。ただ、初めて出るまでは、まだ無くてよい。1 度出たあとに消えたら落とす
export const sameOnceShown = (verify, isYet = () => false) => {
  let isShown = false;
  return (now) => {
    if (!isShown && (now.isBlank || isYet(now))) return true;
    isShown = true;
    return sameAsEnd((seen) => { must(!isYet(seen), "出ていた物が消えた"); verify(seen); })(now);
  };
};
// 進むだけで、戻らないことを見る。step は、いくつ目の姿か
export const createForward = () => {
  let reached = 0;
  return (step, what) => { must(step >= reached, `前の姿に戻った: ${what}`); reached = step; };
};
export const deepReady = (page) => whenShown(page, () => !document.getElementById("readSec").hidden);

export const waitAnswer = (page) => waitFor(page,
  () => { const t = (document.getElementById("gloss")?.textContent ?? "").trim(); return t.length > 2 && !t.endsWith("調べています"); }, "判定");
export const waitEras = (page) => waitFor(page,
  () => document.querySelectorAll(".era:not([data-era=meiji])").length > 0, "年代");

// **狭い幅では、写真の年代・根拠・凡例が畳まれている**（`docs/adr/0091`）。
//   **押して開ける**。**開いていれば何もしない**（広い幅・畳む器が無い画面）。
//   **`fold.open = true` と直に書かない。****利用者と同じ手順で開く**
//     （押しても開かない形になったら、ここで落ちてほしい）。
export const openPage = async (page) => {
  await raise(page);
  const button = page.locator("#tall");   // 答えの段。狭い幅だけに在る
  if (await button.count() === 0 || !await button.isVisible()) return false;           // 広い幅（畳んでいない）
  if (await button.getAttribute("aria-expanded") === "true") return false;
  await button.click();
  await page.waitForFunction(() => document.getElementById("app").dataset.tall === "more", null, { timeout: 5000 })
    .catch(() => { throw new Error("答えの段を押しても、くわしい説明が上がらない"); });
  return true;
};

// **文字を大きくしても、押せるもの同士が重ならないこと**（`ui-ux-review` §3）。
//   **4 画面で使い回す**（2026-09-05。hidetzu/konjaku#313）。
//   **前は最初の画面にしか無かった。****深掘り・このサイトについて・控えは 1 度も見ていなかった。**
//   **hidetzu/konjaku#313 は「隣が伸びたら重なる形を画面から無くす」。**
//     **実測（2026-09-05）: 位置を固定値で決める規則は 12 → 2 に減っていた**（どちらも 1px）。
//     **対象は消えたが、見張りが 1 画面にしか無い。**
//     **次に固定値を足したとき、他の画面では誰も気づけない。**
//
// **これはページの中で走る**（外の変数に頼らない。頼ると渡した先で落ちる）。
export function measureCrowding() {
    // **`checkVisibility()` は `overflow` の切り取りを見ない**（2026-09-03 に踏んだ）。
    //   **板は中で送るので、送られて外へ出たものが「見えている」ままになる。**
    //   **実測: 板 238–560 のとき、`.kick` が 68–112 と読め、検索窓と重なって見えた。**
    //   **実際には板に切り取られていて、画面には出ていない。**
    // **なので、送る器の矩形で切ってから測る。****切ったら消えるものは、数えない。**
    // **切り取られない置き方がある**（わざと重ねたら素通りして、ここで気づいた）。
    //   **`fixed` は、送る器に切り取られない。****`absolute` は、基準になった祖先までしか切られない。**
    //   **全部を切ると、本当に重なっているものまで「切り取られている」ことにしてしまう。**
    const clippedRect = (e) => {
      let placement = getComputedStyle(e).position;
      const q = e.getBoundingClientRect();
      let b = { left: q.left, right: q.right, top: q.top, bottom: q.bottom,
                width: q.width, height: q.height };
      if (placement === "fixed") return b.width > 0 && b.height > 0 ? b : null;
      for (let a = e.parentElement; a; a = a.parentElement) {
        const o = getComputedStyle(a);
        // **`absolute` は、位置の基準にならない祖先には切り取られない**
        const canBeReference = o.position !== "static";
        if (placement === "absolute" && !canBeReference) continue;
        if (o.overflowX !== "visible" || o.overflowY !== "visible") {
          const c = a.getBoundingClientRect();
          b = { left: Math.max(b.left, c.left), right: Math.min(b.right, c.right),
                top: Math.max(b.top, c.top), bottom: Math.min(b.bottom, c.bottom) };
          b.width = b.right - b.left; b.height = b.bottom - b.top;
          if (b.width <= 0 || b.height <= 0) return null;
        }
        // ここから先は、いま越えた器の置き方で切られる。fixed の器は、外の器に切られない
        if (o.position === "fixed") break;
        placement = o.position;
      }
      return b;
    };
    const pressable = [...document.querySelectorAll("button, a, summary, input")]
      .filter((e) => e.checkVisibility({ visibilityProperty: true }) && clippedRect(e));
    const smallOnes = pressable.map((e) => {
      const b = e.getBoundingClientRect();
      return { text: (e.textContent || e.id || e.tagName).trim().slice(0, 10),
               w: Math.round(b.width), h: Math.round(b.height) };
    }).filter((t) => t.w > 0 && (t.w < 44 || t.h < 44));
    // **重なりも、切ったあとの矩形で見る**（切り取られた部分は、誰とも重ならない）
    const boxList = pressable.map((e) => ({ e, r: clippedRect(e) })).filter((x) => x.r.width > 0);
    const overlapping = [];
    for (let i = 0; i < boxList.length; i++) for (let j = i + 1; j < boxList.length; j++) {
      const a = boxList[i].r, c = boxList[j].r;
      if (boxList[i].e.contains(boxList[j].e) || boxList[j].e.contains(boxList[i].e)) continue;
      if (!(a.right <= c.left || a.left >= c.right || a.bottom <= c.top || a.top >= c.bottom))
        overlapping.push(`${(boxList[i].e.textContent || boxList[i].e.id).trim().slice(0, 8)} × ${(boxList[j].e.textContent || boxList[j].e.id).trim().slice(0, 8)}`);
    }
    // 上の帯の下に、見えている物が入り込んでいないか。枠に切り取られた絵の、外の分は数えない。親は子を含んで大きいので、葉だけを見る
    const brand = document.querySelector(".brand"), band = brand?.getBoundingClientRect();
    const isUnderBand = (r) => r && r.width > 0 && r.height > 0 && r.top < band.bottom && r.bottom > band.top;
    const coveredByBand = (brand ? [...document.querySelectorAll("body *")] : []).filter((e) => !brand.contains(e) && !e.children.length && e.checkVisibility() && isUnderBand(clippedRect(e)))
      .map((e) => (e.textContent || e.tagName).trim().slice(0, 16));
  return { pressables: pressable.length, smallOnes, overlapping, coveredByBand, bandBottom: Math.round(band?.bottom ?? 0),
           horizontalOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth };
}

// **文字を大きくする**（端末の文字サイズ設定に相当）。**4 画面で同じ手で当てる。**
export const enlargeText = (page) => page.addInitScript(() => addEventListener("DOMContentLoaded", () => {
  const s = document.createElement("style");
  s.textContent = "html{font-size:20px}";
  document.head.append(s);
}));

// **広い幅（帰宅後）**。**`docs/adr/0048` は「散歩＝スマホ、家＝PC＝掘る」と分けている。**
//   **実測（2026-08-29・1280×950）**: **スマホの形が横に伸びているだけだった。**
//     答えの 1 文が 1238px 幅の 1 行 ／ 年代が 1 つ 173px ／ 右側の空きが 8px。
export const PC = { width: 1440, height: 950 };

// ---- 保存を押した直後の 1 行と、元に戻す（2026-12-30） ----
export const said = (t) => t.evaluate(() => {
  const d = document.getElementById("did"), button = d.querySelector(".did__go"), s = document.getElementById("save");
  return { text: d.querySelector("span")?.textContent ?? "", button: button?.checkVisibility() ? button.textContent : "",
    linkTarget: button?.getAttribute("href") ?? null, mark: s.innerText.replace(/\s+/g, " ").trim(), roleName: d.getAttribute("role") };
});
export const shouldSay = async (t, needed, caseName) => {
  const r = await said(t);
  for (const k of Object.keys(needed)) must(r[k] === needed[k], `${caseName}: ${k}が「${r[k]}」。「${needed[k]}」のはず`);
};


// **`hidden` にしたら、本当に消えるか**（2026-08-30。実際に踏んだ）。
//
// **このファイル群は、規則ごとに `[hidden]{display:none}` を書く作り。**
//   **書き忘れると、`hidden` が効かない。****属性は付くので、属性で見ていると素通りする。**
//   **受け取り口で踏んだ**: 「足しました」と出したあとも「この端末に足す」が押せた。
//
// **一覧を書き写さない。****画面に在る `id` を全部見る**
//   （書き写す形にすると、**足し忘れたものが黙って通る**）。
// **親が隠れていると判定できない**ので、**先に親を開く。**
//   **閉じた `<details>` の中も描かれない**ので、**開いてから測る**（`CLAUDE.md` §9）。
export const screenReady = async (page, path) => {
  await page.waitForLoadState("load");
  if (path.startsWith("/?")) { await waitAnswer(page); await waitEras(page); }
  if (path.startsWith("/deep")) {
    await deepReady(page);
    await whenShown(page, () => document.getElementById("hazard"));   // 揺れの返事のあとに作られる
  }
};
export const announcement = async (page, selector) => {
  const c = await page.context().newCDPSession(page);
  const { root } = await c.send("DOM.getDocument");
  const { nodeId } = await c.send("DOM.querySelector", { nodeId: root.nodeId, selector });
  const { nodes: [n] } = await c.send("Accessibility.getPartialAXTree", { nodeId, fetchRelatives: false });
  return n.name?.value ?? "";
};

export const DESKTOP_WIDTH = { width: 1440, height: 950 };

// **計測**（2026-09-06。Owner 判断。`docs/adr/0102`）。
//
// **静的検査は「受け側が何を弾くか」を見る**（`test/check/safety.mjs` 1.7）。
//   **ここが見るのは「画面が実際に何を送るか」。****送っていないものは弾きようがない。**
//
// **いちばん大事なのは、座標が 1 つも出ていないこと**（Owner 判断＝案A）。
//   **画面は座標を持っている。****持っているものを送らない、というのは検査でしか守れない。**
// **控える先を渡せる**（2026-09-07）。**開く前に足すときは、先に器が要る。**
export const captureTelemetry = async (page, sent = []) => {
  await page.route("**/api/events", async (route) => {
    try { sent.push(JSON.parse(route.request().postData() ?? "null")); } catch { sent.push(null); }
    await route.fulfill({ status: 204, body: "" });
  });
  return sent;
};
export const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

// 碑が無いと言う字。日付は、配っている碑の控えに在る、取り込んだ日から作る
const [year, month, day] = JSON.parse(readFileSync(join(ROOT, "public/data/monument/all.json"), "utf8")).at.split("-").map(Number);
export const sayNoMonument = (range) => `${range}以内に、国土地理院に登録された碑はありません（${year}年${month}月${day}日時点）`;

// **見出しは「問いへの近さ」順**（2026-08-31。Owner 判断。`public-next/answer.js`）。
//   **前は「確実性の高い順」**で、**どの土地でも「ここは、…」で始まっていた**（`docs/adr/0030`）。
//   **いまは 4 通りある**（4 つ目は 2026-09-06 に足した。hidetzu/konjaku#495。Owner 判断）:
//     明治期に区分がある      ここは 田 でした（上のラベルが「明治期の地図」と名乗る）
//     地形分類が昔を名指す    ここは、かつて水面で、その後陸地にされた土地
//     明治期は無いが地形は在る ここは 低地（水の流れがつくった、平らな低い土地）
//                             **無いことは、答えの下の断りへ移した**（消していない）
//     どちらも無い            なぜ無いかを、状態ごとに言い分ける（`docs/adr/0056`）
// **字を書き写さない。****製品（`KonjakuAnswer`）から借りる。**
//   書き写すと、**言い直したときに製品ではなく検査が落ちる**（コードの決まり）。
export const headingShape = (page) => page.evaluate(() => {
  const s = (document.getElementById("gloss")?.textContent ?? "").trim();
  const A = window.KonjakuAnswer;
  if (!A) return { s, shape: null, reason: "KonjakuAnswer が読み込まれていない（この検査が何も見ていない）" };
  if (/^ここは .+ でした$/.test(s)) return { s, shape: "明治期" };
  if (/^ここは、.+/.test(s)) return { s, shape: "地形" };
  // **明治期が無く、地形分類が読めているとき**（区分名を添える形）
  if (/^ここは .+（.+）$/.test(s)) return { s, shape: "地形" };
  const none = Object.keys(A.MEIJI_NONE).find((k) => A.MEIJI_NONE[k] === s);
  return none ? { s, shape: none } : { s, shape: null, reason: "どの形にも当てはまらない" };
});
export const isAnswerVisible = async (page, where) => {
  const r = await headingShape(page);
  must(r.shape !== null, `${where}で見出しが出ていない（${r.reason ?? ""}）: ${r.s}`);
  return r;
};

// 端末の字の大きさを替えて見る。rem の幅や高さの境も、字と一緒に動く（html の fontSize を替えるだけでは動かない）。
export const changeText = async (fontScale, viewport, inspect, { args = [] } = {}) => {
  const { chromium } = await import("playwright");
  const b = await chromium.launch({ args: [`--blink-settings=defaultFontSize=${16 * fontScale}`, ...args] });
  try {
    const p = await b.newPage({ viewport, serviceWorkers: "block" }), exceptions = [];
    p.on("pageerror", (e) => exceptions.push(String(e).slice(0, 160)));
    await p.route("**/api/**", (r) => r.fulfill({ status: 204, body: "" }));
    const output = await inspect(p);
    must(!exceptions.length, `画面のエラー: ${exceptions.join("・")}`);
    return output;
  } finally { await b.close(); }
};
// 境目と碑の返事が両方そろうと、碑の 1 行（無い・読めない・断りのどれか）が必ず出る
export const surroundingsReady = (page) => whenShown(page, () => document.getElementById("monLead").textContent.trim() || document.getElementById("farNote").textContent.trim());
