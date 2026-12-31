// 保存した場所を読む画面（広い幅の /saved）。左に一覧、右に読み物。
//
// ここでやること: 左で選んだ 1 件の読み物を、右に出す
// ここでやらないこと:
//   一覧を並べる（saved-page.js）。読み物の中身を作る（deep.js）
//   狭い幅。行はそのままリンクとして働き、右の器は出ない
//
// 読み物の骨組みと、要る script は、deep.html から借りる。
//   ここに写すと、/deep と 2 つになり、片方だけ直る。広い幅で要るときに 1 回だけ読む。
(() => {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const 広い = matchMedia("(min-width:700px)");
  const items = $("listItems"), reader = $("reader"), said = $("readerSaid");

  // いま右に出している場所の印。同じ場所を選び直しても、読み直さない。
  let いま = null;
  let 待ち = null;

  // 行の行き先から、場所を取り出す。字の形は place-arg.js が読む。
  const 場所 = (a) => {
    const p = KonjakuPlaceArg.readPlace(new URL(a.href).searchParams);
    return p.state === "ok" ? p : null;
  };
  const 鍵 = ({ lat, lon }) => `${lat},${lon}`;
  const 行 = () => [...items.querySelectorAll("a[href]")];

  // ---- 借りるもの ----
  let 借りた = null;
  const 借りる = () => {
    借りた ??= (async () => {
      const res = await fetch("./deep", { signal: AbortSignal.timeout(KonjakuStatic.TIMEOUT_MS) });
      if (!res.ok) throw new Error(`deep ${res.status}`);
      const d = new DOMParser().parseFromString(await res.text(), "text/html");
      const 器 = d.getElementById("doc");
      if (!器) throw new Error("deep に器が無い");
      // 並びは deep.html のまま。もう在るものは読まない（menu.js も、こちらが持っている）。
      // 借りるのは、自分のサイトのもの（「./」で始まる）だけ。配信元が HTML に足す集計の script まで借りると、
      //   止められていれば読み物が開かず、止められていなければ集計が 2 回動く。
      const 在る = (src) => [...document.scripts].some((s) => s.getAttribute("src") === src);
      await Promise.all([...d.querySelectorAll("script[src]")]
        .map((s) => s.getAttribute("src")).filter((src) => src.startsWith("./") && !在る(src))
        .map((src) => new Promise((ok, ng) => {
          const s = document.createElement("script");
          s.async = false; s.src = src;
          s.onload = ok;
          s.onerror = () => { s.remove(); ng(new Error(src)); };
          document.head.append(s);
        })));
      if (typeof globalThis.KonjakuDeepPage !== "function") throw new Error("deep.js が動いていない");
      return 器;
    })();
    借りた.catch(() => { 借りた = null; });   // 次に押したとき、もう一度読みに行く
    return 借りた;
  };

  // ---- 出す ----
  const 選んだ印 = () => {
    for (const a of 行()) {
      const p = 場所(a);
      if (p && 鍵(p.point) === いま) a.setAttribute("aria-current", "true");
      else a.removeAttribute("aria-current");
    }
  };

  const 開けない = (p) => {
    const 箱 = document.createElement("div");
    箱.className = "reader__miss";
    const 字 = document.createElement("p");
    字.textContent = `いま、読み物を開けませんでした。${KonjakuAnswer.SAVE.そのまま}`;
    const もう一度 = document.createElement("button");
    もう一度.type = "button"; もう一度.className = "reader__again"; もう一度.textContent = "もう一度開く";
    もう一度.addEventListener("click", () => { いま = null; 開く(p); });
    箱.append(字, もう一度);
    reader.replaceChildren(箱);
    said.textContent = 字.textContent;
  };

  // 続けて押したときは、最後の 1 件だけを読みに行く（国土地理院への要求を増やさない）。
  //   前の場所の読み物は、押した時に外す。残すと、選んだ行と違う場所の答えが見える。
  const 間 = 200;
  function 開く(p, { すぐ = false } = {}) {
    if (鍵(p.point) === いま) return;
    いま = 鍵(p.point);
    document.body.classList.add("is-reading");
    reader.hidden = false;
    reader.replaceChildren();
    said.textContent = "";
    選んだ印();
    scrollTo({ top: 0, behavior: "instant" });
    // 読み込み直しと、地図から戻ったときに、同じ場所を開く。
    //   URL には載せない（載せると、保存した場所の座標が配信元へ届く）。
    history.replaceState({ ...history.state, 読む: { lat: p.point.lat, lon: p.point.lon } }, "");
    clearTimeout(待ち);
    待ち = setTimeout(() => 描く(p), すぐ ? 0 : 間);
  }

  async function 描く(p) {
    const 私 = 鍵(p.point);
    let 型;
    try { 型 = await 借りる(); }
    catch (e) {
      console.warn("読み物を開けない:", e);
      if (いま === 私) 開けない(p);
      return;
    }
    if (いま !== 私) return;   // 待つあいだに、別の場所が選ばれた
    const root = document.importNode(型, true);
    root.removeAttribute("id");
    root.classList.add("reader__doc");
    const 描けた = KonjakuDeepPage(root, p, {
      戻る道: (el, 行き先) => {
        el.href = 行き先; el.textContent = "地図で見る";
        el.removeAttribute("id");   // 一覧の側にも #back がある
      },
    });
    reader.replaceChildren(root);
    await 描けた;
    // 読み上げの人に、右が替わったことを伝える。字は読み物から借りる。
    if (いま === 私)
      said.textContent = [root.querySelector("#place"), root.querySelector("#gloss")]
        .map((e) => e.textContent.trim()).filter(Boolean).join("。");
  }

  // ---- 押されたとき ----
  items.addEventListener("click", (e) => {
    const a = e.target.closest("a[href]");
    if (!a || !広い.matches) return;
    // 別のタブで開く操作は、リンクのまま通す
    if (e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const p = 場所(a);
    if (!p) return;
    e.preventDefault();
    開く(p);
  });

  // ---- 一覧と幅に合わせる ----
  //   はじめは、前に読んでいた場所。無ければ、いちばん上の 1 件。
  //   一覧から消えた場所を読んでいる途中なら、読み物は取り上げない。
  function 合わせる() {
    if (!広い.matches) {
      clearTimeout(待ち);
      いま = null;
      document.body.classList.remove("is-reading");
      reader.hidden = true; reader.replaceChildren(); said.textContent = "";
    } else if (いま === null) {
      const 並び = 行().map(場所).filter(Boolean);
      const 前 = history.state?.読む;
      const p = (前 && 並び.find((x) => 鍵(x.point) === 鍵(前))) ?? 並び[0];
      if (p) 開く(p, { すぐ: true });
    }
    選んだ印();
  }
  new MutationObserver(合わせる).observe(items, { childList: true });
  広い.addEventListener("change", 合わせる);
  // 共有の板を閉じると、履歴が 1 つ戻る（saved-page.js）。板を出しているあいだに選んだ場所を、戻った所にも書く。
  addEventListener("popstate", () => {
    const p = いま && 行().map(場所).find((x) => x && 鍵(x.point) === いま);
    if (p) history.replaceState({ ...history.state, 読む: { lat: p.point.lat, lon: p.point.lon } }, "");
  });
  合わせる();
})();
