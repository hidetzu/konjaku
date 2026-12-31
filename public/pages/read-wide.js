// 保存した場所を読む画面（広い幅の /saved）。左に一覧、右に読み物。
//
// ここでやること: 左で選んだ 1 件の読み物を、右に出す
// ここでやらないこと:
//   一覧を並べる（saved-page.js）。読み物の中身を作る（deep.js）
//   狭い幅。行はそのままリンクとして働き、右の器は出ない
//
// 読み物の骨組みと、要る script は、deep.html から借りる。
//   ここに写すと、/deep と 2 つになり、片方だけ直る。広い幅で要るときに 1 回だけ読む。
import * as KonjakuPlaceArg from "../domain/place/url.js";
import * as KonjakuStatic from "../source/static-json.js";
import * as KonjakuAnswer from "../text/answer.js";

(() => {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const isWide = matchMedia("(min-width:700px)");
  const items = $("listItems"), reader = $("reader"), said = $("readerSaid");

  // いま右に出している場所の印。同じ場所を選び直しても、読み直さない。
  let current = null;
  let pending = null;

  // 行の行き先から、場所を取り出す。字の形は domain/place/url.js が読む。
  const place = (a) => {
    const p = KonjakuPlaceArg.readPlace(new URL(a.href).searchParams);
    return p.state === "ok" ? p : null;
  };
  const key = ({ lat, lon }) => `${lat},${lon}`;
  const listRows = () => [...items.querySelectorAll("a[href]")];

  // ---- 借りるもの ----
  let borrowed = null, added = [];
  // 次に押したとき、もう一度、全部読みに行く。届いた物も、読めなかった物を使っていれば壊れている。
  //   どれも、口を 1 つ置くだけなので、2 度動いてよい。
  const forget = () => {
    for (const script of added) script.remove();
    added = []; borrowed = null;
  };
  const borrow = () => {
    borrowed ??= (async () => {
      const res = await fetch("./deep", { signal: AbortSignal.timeout(KonjakuStatic.TIMEOUT_MS) });
      if (!res.ok) throw new Error(`deep ${res.status}`);
      const d = new DOMParser().parseFromString(await res.text(), "text/html");
      const docContainer = d.getElementById("doc");
      if (!docContainer) throw new Error("deep に器が無い");
      // 並びは deep.html のまま。もう在るものは読まない（menu.js も、こちらが持っている）。
      // 借りるのは、自分のサイトのもの（「./」で始まる）だけ。配信元が HTML に足す集計の script まで借りると、
      //   止められていれば読み物が開かず、止められていなければ集計が 2 回動く。
      const isAvailable = (src) => [...document.scripts].some((s) => s.getAttribute("src") === src);
      const filesOf = (selector, name) => [...d.querySelectorAll(selector)].map((e) => ({ src: e.getAttribute(name), type: e.type ?? "" })).filter(({ src }) => src.startsWith("./") && !isAvailable(src));
      const scripts = filesOf("script[src]", "src");
      // module は、1 度届かないと、ブラウザがそれを覚えて頼み直さない。先読みの行（import でたどる物）も、届くのを確かめてから読む
      await Promise.all([...scripts.filter(({ type }) => type === "module"), ...filesOf('link[rel="modulepreload"]', "href")].map(async ({ src }) => {
        const response = await fetch(src, { signal: AbortSignal.timeout(KonjakuStatic.TIMEOUT_MS) });
        if (!response.ok) throw new Error(`${src} ${response.status}`);
        await response.arrayBuffer();
      }));
      added = scripts.map(({ src, type }) => Object.assign(document.createElement("script"), { type, async: false, src }));   // module も、並びの順に走る
      await Promise.all(added.map((script) => new Promise((ok, ng) => {
        script.onload = ok;
        script.onerror = () => ng(new Error(script.src));
        document.head.append(script);
      })));
      if (typeof globalThis.KonjakuDeepPage !== "function") throw new Error("deep.js が動いていない");
      return docContainer;
    })();
    borrowed.catch(forget);
    return borrowed;
  };

  // ---- 出す ----
  const selectedMark = () => {
    for (const a of listRows()) {
      const p = place(a);
      if (p && key(p.point) === current) a.setAttribute("aria-current", "true");
      else a.removeAttribute("aria-current");
    }
  };

  const cannotOpen = (p) => {
    const box = document.createElement("div");
    box.className = "reader__miss";
    const text = document.createElement("p");
    text.textContent = `いま、読み物を開けませんでした。${KonjakuAnswer.SAVE.asIs}`;
    const canRetry = document.createElement("button");
    canRetry.type = "button"; canRetry.className = "reader__again"; canRetry.textContent = "もう一度開く";
    canRetry.addEventListener("click", () => { current = null; open(p); });
    box.append(text, canRetry);
    reader.replaceChildren(box);
    said.textContent = text.textContent;
  };

  // 続けて押したときは、最後の 1 件だけを読みに行く（国土地理院への要求を増やさない）。
  //   前の場所の読み物は、押した時に外す。残すと、選んだ行と違う場所の答えが見える。
  const interval = 200;
  function open(p, { isImmediate = false } = {}) {
    if (key(p.point) === current) return;
    current = key(p.point);
    document.body.classList.add("is-reading");
    reader.hidden = false;
    reader.replaceChildren();
    said.textContent = "";
    selectedMark();
    scrollTo({ top: 0, behavior: "instant" });
    // 読み込み直しと、地図から戻ったときに、同じ場所を開く。
    //   URL には載せない（載せると、保存した場所の座標が配信元へ届く）。
    history.replaceState({ ...history.state, "読む": { lat: p.point.lat, lon: p.point.lon } }, "");
    clearTimeout(pending);
    pending = setTimeout(() => render(p), isImmediate ? 0 : interval);
  }

  async function render(p) {
    const token = key(p.point);
    let template;
    try { template = await borrow(); }
    catch (e) {
      console.warn("読み物を開けない:", e);
      if (current === token) cannotOpen(p);
      return;
    }
    if (current !== token) return;   // 待つあいだに、別の場所が選ばれた
    const root = document.importNode(template, true);
    root.removeAttribute("id");
    root.classList.add("reader__doc");
    reader.replaceChildren(root);
    try {
      await KonjakuDeepPage(root, p, {
        backLink: (el, destination) => {
          el.href = destination; el.textContent = "地図で見る";
          el.removeAttribute("id");   // 一覧の側にも #back がある
        },
      });
    } catch (e) {
      // 答えがまだ空なら、開けなかったと言う。答えが出ているか、もう別の読み物なら、画面は触らず、例外だけ残す。
      if (!root.isConnected || root.querySelector("#gloss").textContent.trim()) { reportError(e); return; }
      console.warn("読み物を描けない:", e);
      forget(); cannotOpen(p);
      return;
    }
    // 読み上げの人に、右が替わったことを伝える。字は読み物から借りる。
    if (current === token)
      said.textContent = [root.querySelector("#place"), root.querySelector("#gloss")]
        .map((e) => e.textContent.trim()).filter(Boolean).join("。");
  }

  // ---- 押されたとき ----
  items.addEventListener("click", (e) => {
    const a = e.target.closest("a[href]");
    if (!a || !isWide.matches) return;
    // 別のタブで開く操作は、リンクのまま通す
    if (e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const p = place(a);
    if (!p) return;
    e.preventDefault();
    open(p);
  });

  // ---- 一覧と幅に合わせる ----
  //   はじめは、前に読んでいた場所。無ければ、いちばん上の 1 件。
  //   一覧から消えた場所を読んでいる途中なら、読み物は取り上げない。
  function fit() {
    if (!isWide.matches) {
      clearTimeout(pending);
      current = null;
      document.body.classList.remove("is-reading");
      reader.hidden = true; reader.replaceChildren(); said.textContent = "";
    } else if (current === null) {
      const items = listRows().map(place).filter(Boolean);
      const savedPosition = history.state?.["読む"];
      const p = (savedPosition && items.find((x) => key(x.point) === key(savedPosition))) ?? items[0];
      if (p) open(p, { isImmediate: true });
    }
    selectedMark();
  }
  new MutationObserver(fit).observe(items, { childList: true });
  isWide.addEventListener("change", fit);
  // 共有の板を閉じると、履歴が 1 つ戻る（saved-page.js）。板を出しているあいだに選んだ場所を、戻った所にも書く。
  addEventListener("popstate", () => {
    const p = current && listRows().map(place).find((x) => x && key(x.point) === current);
    if (p) history.replaceState({ ...history.state, "読む": { lat: p.point.lat, lon: p.point.lon } }, "");
  });
  fit();
})();
