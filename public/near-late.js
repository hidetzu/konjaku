// 「近く」の部品を、最初の答えが出たあとに読む。画面と near-mode.js のあいだに立つ、ただ 1 か所。
//
// なぜ要るか: 部品を先に読むと、「近く」を使わない人まで、最初の答えと地図が遅くなる
//   （実測 2026-12-30・390px・下り 1.6Mbps・往復 150ms・CPU 4 倍遅く: 約 0.2 秒）。
//
// 読めるまでは、選んだ場所と、「近く」が選ばれているかを覚えておき、読めたら near-mode.js へ渡す。
//   途中と、読めなかったときは「無い」と扱わない。帯の席も残す。
// 土地の境目は、どの見かたでも使うので、部品を待たせずにここで引き、同じ答えを渡す。
//
// 環境: ブラウザだけ。<script src="./near-late.js"></script> → globalThis.KonjakuNearLate
(function (g) {
  "use strict";

  // 届かなかった物だけを頼み直す。だから、この一覧の部品どうしは、読み込んだ時点では使い合わず、呼ばれてから使う。
  //   使うと、相手が届かなかったときに止まったまま「届いた」と数えられ、「調べ直す」を 2 回押すまで直らない（test/unit/late-parts-retry.test.mjs が見る）。
  //   画面の HTML が先に読む部品（point.js・answer.js など）は、読み込んだ時点で使ってよい。
  const 部品 = [
    "./components/near-list/near-list.css", "./components/near-marks/near-marks.css", "./components/near-height/near-height.css",
    "./domain/bounds.js", "./monument.js", "./near.js", "./walk.js", "./nearby-words.js",
    "./components/near-list/near-list.js", "./components/near-marks/near-marks.js", "./components/near-height/near-height.js", "./near-mode.js",
  ];

  const 済み = new Map();
  function 一つ読む(名) {
    if (!済み.has(名)) 済み.set(名, new Promise((ok, ng) => {
      const css = 名.endsWith(".css"), e = document.createElement(css ? "link" : "script");
      if (css) { e.rel = "stylesheet"; e.href = 名; } else { e.async = false; e.src = 名; }
      e.onload = ok;
      e.onerror = () => { e.remove(); 済み.delete(名); ng(new Error(名)); };
      document.head.append(e);
    }));
    return 済み.get(名);
  }

  // 渡すものと返すものは、near-mode.js の 作る と同じ。
  function 作る(渡す) {
    const { 一覧, 境目, 変わった } = 渡す, 字 = g.KonjakuAnswer.MAP, { PENDING, UNREACHABLE } = g.KonjakuModes;
    let 本体 = null, 所 = null, 出ている = false, 頼んだ = false, 読めない = false;

    const 言うこと = () => (読めない ? 字.碑を読めない : 字.途中);
    function 描き直す() {
      if (!出ている || !所) { 一覧.replaceChildren(); return; }
      const p = document.createElement("p");
      p.className = "near__said"; p.textContent = 言うこと();
      一覧.replaceChildren(p);
      if (!読めない) return;
      const b = document.createElement("button");
      b.type = "button"; b.className = "near__again"; b.textContent = 字.調べ直す;
      b.addEventListener("click", () => {
        部品を読む(); 描き直す(); 変わった();
        一覧.tabIndex = -1; 一覧.focus({ preventScroll: true });   // 押したものが消えるので、居場所を残す
      });
      一覧.append(b);
    }

    function 失敗() {
      if (本体 || 読めない) return;
      読めない = true;
      描き直す(); 変わった();
    }
    function 組む() {
      if (本体) return;
      if (!g.KonjakuNearbyView) { 済み.clear(); 失敗(); return; }   // 届いたが、動かなかった
      本体 = g.KonjakuNearbyView.作る(渡す);
      if (所) 本体.場所(所.point, 所.border, 所.約束);
      本体.出す(出ている);
      本体.読む();
      変わった();
    }
    // 時間切れのあとに届いたときも、組む。
    function 部品を読む() {
      読めない = false;
      const 時計 = setTimeout(失敗, g.KonjakuStatic.TIMEOUT_MS);
      let 残り = 部品.length;
      for (const 名 of 部品) 一つ読む(名).then(() => { if (!--残り) { clearTimeout(時計); 組む(); } }, () => { clearTimeout(時計); 失敗(); });
    }

    // 土地の境目の輪を、「近く」のほかの見かたと広い幅でも、「近く」と同じ印で描く。読むのは印の部品だけ。
    let 輪 = null;
    const 輪を読む = (器) => Promise.all(部品.filter((x) => x.includes("/near-marks/")).map(一つ読む))
      .then(() => 輪 ??= g.createNearMarks(器, { label: "" }));

    const 境目を引く = () => {
      const この = 所;
      この.約束 ??= 境目(この.point).then((v) => {
        この.border = v;
        if (この === 所 && !本体) 変わった();
        return v;
      });
      return この.約束;
    };

    return {
      状態: () => 本体?.状態() ?? { state: 読めない ? UNREACHABLE : PENDING },
      境目を引く: () => (本体 ? 本体.境目を引く() : 境目を引く()),
      輪を読む,
      印たち: () => 本体?.印たち() ?? [],
      describeMark: (mark) => 本体.describeMark(mark),
      行を選ぶ: (id) => 本体.行を選ぶ(id),
      答え: () => (本体 ? 本体.答え() : 所 && 言うこと()),
      描く: () => 本体?.描く(),
      描き直す: () => (本体 ? 本体.描き直す() : 描き直す()),
      // 最初の答えが出たあとに呼ばれる。部品も、碑と散歩道のデータも、ここから先で読む。
      読む() { if (!頼んだ) { 頼んだ = true; 部品を読む(); } },
      途中か: () => (本体 ? 本体.途中か() : !読めない),
      場所(point, border) { if (本体) 本体.場所(point, border); else { 所 = { point, border }; 描き直す(); } },
      しまう() { if (本体) 本体.しまう(); else { 所 = null; 描き直す(); } },
      出す(v) { if (本体) 本体.出す(v); else { 出ている = v; 描き直す(); } },
    };
  }

  g.KonjakuNearLate = { 作る, 部品 };
})(window);
