// 下の帯（地図の見かた）の席を出し入れし、押しを受ける、ただ 1 か所。
//
// 決まり:
//   場所が決まるたびに、席を全部出す。全部の見かたが分かるか、2 秒たったら、
//   「無い」と分かったものだけを 1 回で外して詰める。場所 1 つにつき 1 回だけ。
//   読めなかったものと、まだ分からないものは外さない（取れなかった ≠ 無い）。
//   並びが変わってから 300ms は、押しを受けない。変わる前に決めた押しで、別の席が開かないように。
//   押しは、触れたときの席で決める。指が触れている間は詰めない。
//
// どの見かたが在るかは modes.js、選んだあとに何を出すかは top.js が決める。字も地図も持たない。
//
// 環境: ブラウザだけ。<script src="./mode-bar.js"></script> → globalThis.KonjakuModeBar
(function (g) {
  "use strict";

  // どちらも案の長さ。実機で決める。
  // 並びが変わった直後に押しを受けないのは、動いて入れ替わった別の席を押させないため。
  const 待つ = 2000, 反応しない = 300;

  // el      席（data-mode を持つ button）の入れ物
  // 押した   (見かた, 状態) を受ける
  // 無かった (見かた) を受ける。いま選んでいる見かたが「無い」と分かり、席を詰め終えたとき
  function 作る(el, { 押した, 無かった }) {
    const { ABSENT, PENDING } = g.KonjakuModes;
    const 席 = [...el.querySelectorAll("[data-mode]")];
    const 名 = (b) => b.dataset.mode;
    const いま = () => performance.now();
    let 状態 = {}, 詰めた = true, 期限 = null, 触った = null;
    let 受けない = 0;      // この時刻までは、指とマウスの押しを受けない
    let 鍵も受けない = 0;  // 居た席が無くなったときだけ、Enter も受けない
    let 離した = -Infinity;

    let 選んだ = "map";   // 「地図」は、いつも在る
    const 無い = (m) => 状態[m]?.state === ABSENT;

    function 並べる(出す) {
      const 変わる = 席.filter((b) => b.hidden === 出す(b));
      if (!変わる.length) return;
      const 居た = 席.find((b) => b === document.activeElement);
      if (居た && !出す(居た)) { 席.find(出す).focus(); 鍵も受けない = いま() + 反応しない; }
      for (const b of 変わる) b.hidden = !出す(b);
      受けない = いま() + 反応しない;
    }

    function 詰める() {
      if (詰めた || 触った) return;   // 触れている間は、離すまで待つ（離す が呼び直す）
      if (席.some((b) => (状態[名(b)]?.state ?? PENDING) === PENDING) && いま() < 期限の時刻) return;
      詰めた = true;
      clearTimeout(期限);
      並べる((b) => !無い(名(b)));
      if (無い(選んだ)) 無かった(選んだ);
    }

    let 期限の時刻 = 0;
    function 始める() {
      clearTimeout(期限);
      状態 = {}; 詰めた = false;
      並べる(() => true);
      期限の時刻 = いま() + 待つ;
      期限 = setTimeout(詰める, 待つ + 1);
    }

    // 見かたの状態（modes.js の返り）を受ける。前の場所の結果を渡さないのは、呼ぶ側の役目。
    function 伝える(s) {
      状態 = s;
      if (!詰めた) 詰める();
      else if (無い(選んだ)) 無かった(選んだ);   // 詰めたあとに分かった。席は動かさない
    }

    const 選ぶ = (m) => { 選んだ = m; for (const b of 席) b.setAttribute("aria-pressed", String(名(b) === m)); };

    el.addEventListener("pointerdown", (e) => {
      if (触った || e.button !== 0) return;
      const b = e.target.closest("[data-mode]");
      触った = { id: e.pointerId, m: b && 名(b), 枠: b?.getBoundingClientRect(), 効く: いま() >= 受けない };
    });
    function 離す(e, 押し) {
      if (触った?.id !== e.pointerId) return;
      const { m, 枠, 効く } = 触った;
      触った = null; 離した = いま();
      const 中 = 枠 && e.clientX >= 枠.left && e.clientX <= 枠.right && e.clientY >= 枠.top && e.clientY <= 枠.bottom;
      if (押し && m && 効く && 中) 押した(m, 状態[m]);
      詰める();
    }
    addEventListener("pointerup", (e) => 離す(e, true));
    addEventListener("pointercancel", (e) => 離す(e, false));
    // キーボードと読み上げの押し。指とマウスの分は、上で済んでいる。
    el.addEventListener("click", (e) => {
      const b = e.target.closest("[data-mode]");
      if (!b || (e.detail !== 0 && いま() - 離した < 700) || いま() < 鍵も受けない) return;
      押した(名(b), 状態[名(b)]);
    });

    return { 始める, 伝える, 選ぶ };
  }

  g.KonjakuModeBar = { 作る, 待つ, 反応しない };
})(window);
