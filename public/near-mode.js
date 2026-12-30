// 下の帯の「近く」。碑・土地の境目・散歩道を集めて、地図の印と、説明の一覧に出す、ただ 1 か所。
//
// 決まり:
//   碑と散歩道のデータは、「近く」を選んでいるあいだだけ読む。碑のデータは地方ごとに分かれていて、
//     読むと、見ている地方が配信元へ伝わる。地図を動かしただけでは、読まない。
//   土地の境目は、どの見かたでも使う（板の 1 行）。ここで 1 回だけ引き、板にも渡す。
//   点線が見えているあいだは、「点線は順番です」を答えの段に出す。出すのも消すのも、点線と同じ時。
//
// 見分けるのは near.js と walk.js、字は nearby-words.js、描くのは components/ の 2 つ。
//
// 環境: ブラウザだけ。<script src="./near-mode.js"></script> → globalThis.KonjakuNearMode
(function (g) {
  "use strict";

  const 読む = (p) => g.KonjakuStatic.取る(p)
    .then((r) => (r.state === "ok" ? r.data : Promise.reject(new Error(r.why))));

  // 地図   印を置く器（地図と同じ大きさ）   一覧   説明の中の器   札   答えの段の 1 行
  // 写す(lat, lon)   地図の上の [x, y]      見える()   隠れていない範囲の { 上, 下 }
  // 避ける()         「ここ」の印と札の四角 { 左, 右, 上, 下 }
  // 境目(lon, lat)   verify.js の border（失敗は null）
  // 選ぶ(目印)       番号が押された         変わった() 答えの段と帯を描き直してほしいとき
  function 作る({ 地図, 一覧, 札, 写す, 見える, 避ける, 境目, 選ぶ, 変わった }) {
    const N = g.KonjakuNear, D = g.KonjakuWalk, 字 = g.KonjakuNearbyWords;
    const 印 = g.createNearMarks(地図, { label: 字.散歩道の字.目印たち, onSelect: 選ぶ });
    // 番号の押しを、下の地図への押しにしない（地図が指を取ると、番号に届かない）
    地図.addEventListener("pointerdown", (e) => { if (e.target.closest("button")) e.stopPropagation(); });
    const 列 = g.createNearList(一覧, { onRetry: () => { 調べる(true); 描き直す(); } });
    let 所 = null;            // いまの場所と、読めたもの。場所が替わったら、丸ごと替える
    let 道 = undefined;       // walk.js の 読む の返り。場所によらないので、1 回読めたら使い回す
    let 出ている = false;

    const 近い = () => N.見分ける(所 ?? {});
    const 道の = () => D.見分ける(道, 所.lat, 所.lon);

    // 帯に席を残すか。碑を読むのは押したあとなので、それまでは「在る」としておく。
    const 状態 = () => {
      if (!所 || !所.読んだ) return { state: N.OK };
      const r = 近い();
      return { state: N.まとめる(r.monument.state, r.border.state, 道の().state) };
    };

    const 境目を引く = () => {
      const この = 所;
      この.境目の約束 ??= 境目(この.lon, この.lat).then((v) => {
        この.border = v;
        if (この === 所) 変わった();
        return v;
      });
      return この.境目の約束;
    };

    // やり直し のときは、読めなかったものだけを引き直す。
    function 調べる(やり直し = false) {
      const この = 所;
      if (!この || !出ている) return;
      const r = 近い();
      if (!この.読んだ || (やり直し && r.monument.state === N.UNREACHABLE)) {
        この.読んだ = true; この.monument = undefined;
        N.碑を引く(この.lon, この.lat, 読む).catch(() => null)
          .then((v) => { この.monument = v; if (この === 所) 変わった(); });
      }
      if (やり直し && r.border.state === N.UNREACHABLE) { この.境目の約束 = null; この.border = undefined; }
      境目を引く();
      if (道 === undefined && !道を読んでいる || 道 && 道.state !== D.OK && やり直し) {
        道 = undefined; 道を読んでいる = true;
        D.読む(g.KonjakuStatic.取る).then((v) => { 道 = v; 道を読んでいる = false; 変わった(); });
      }
    }
    let 道を読んでいる = false;

    // 線分が、四角に掛かるか
    function 掛かる([x1, y1], [x2, y2], 幅, 上, 下) {
      let a = 0, b = 1;
      for (const [p, q] of [[x1 - x2, x1], [x2 - x1, 幅 - x1], [y1 - y2, y1 - 上], [y2 - y1, 下 - y1]]) {
        if (p === 0) { if (q < 0) return false; } else if (p < 0) a = Math.max(a, q / p); else b = Math.min(b, q / p);
      }
      return a <= b;
    }
    // 答えの段に出す、散歩道の 1 行。
    //   点線か番号が見えているときだけ、「点線は順番です」と言う。番号が 1 つも見えないときは、いちばん近い目印の方角と距離を言う。
    function 道の札(r) {
      const { 上, 下 } = 見える(), 幅 = 地図.clientWidth, 点 = r.walk.stops.map((s) => 写す(s.lat, s.lon));
      const 番号が = 点.some(([x, y]) => x >= 0 && x <= 幅 && y >= 上 && y <= 下);
      const 線が = 番号が || 点.some((p, i) => i && 掛かる(点[i - 1], p, 幅, 上, 下));
      const 順番 = 線が ? [字.散歩道の字.順番] : [];
      if (番号が) return 順番;
      const s = r.walk.stops.find((s) => g.KonjakuMonument.距離(所.lat, 所.lon, s.lat, s.lon) === r.m);
      const [x, y] = 写す(s.lat, s.lon), [x0, y0] = 写す(所.lat, 所.lon);
      return [...順番, 字.散歩道の字.遠い目印(s.name, g.KonjakuBorder.方角(Math.atan2(x - x0, y0 - y) * 180 / Math.PI), r.m)];
    }

    // 地図を動かすたびに呼ばれる。印の場所と、札だけを合わせる。
    function 描く() {
      const r = 出ている && 所 ? 道の() : null;
      const 順番 = r?.state === D.OK ? 道の札(r).join("。") : "";
      if (札.textContent !== 順番) 札.textContent = 順番;
      札.hidden = !順番;
      印.update(r && D.印(r, N.並べる(近い()), 写す, 避ける()));
    }

    // 答えの段に出す字。番号を選んでいるときは null（ふつうの場所と同じ答えを出す）。
    //   場所がまだ決まっていないときも null。
    const 答え = () => {
      if (!所) return null;
      const r = 道の();
      return r.n != null ? null : 字.合わせる(近い(), r)?.頭 ?? "";
    };

    function 描き直す() {
      列.update(出ている && 所 ? 字.合わせる(近い(), 道の()) : null);
      描く();
    }

    return {
      状態, 境目を引く, 答え, 描く, 描き直す, 調べる,
      途中か: () => [近い().monument.state, 近い().border.state].includes(N.PENDING),
      場所: (lon, lat) => { 所 = { lon, lat, 読んだ: false }; 調べる(); 描き直す(); },
      しまう: () => { 所 = null; 描き直す(); },
      出す: (v) => { 出ている = v; 調べる(); 描き直す(); },
    };
  }

  g.KonjakuNearMode = { 作る };
})(window);
