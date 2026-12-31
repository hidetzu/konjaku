// 下の帯の「近く」。碑・土地の境目・散歩道を集めて、地図の印と、説明の一覧に出す、ただ 1 か所。
//
// 決まり:
//   碑と散歩道のデータは、どこを見ていても同じ 2 つのファイルを、1 回だけ読む。
//     場所によって読むものや、読むかどうかを変えると、見ている地方が配信元へ伝わる。
//   読めるまでと、読めなかったときは「無い」と扱わない。
//   土地の境目は、どの見かたでも使う（板の 1 行）。ここで 1 回だけ引き、板にも渡す。
//   点線が見えているあいだは、「点線は、散歩道の順番です」を答えの段に出す。出すのも消すのも、点線と同じ時。
//
// 見分けるのは near.js と walk.js、字は nearby-words.js、描くのは components/ の 3 つ。
//
// 環境: ブラウザだけ。読み込むのは near-late.js（最初の答えのあと） → globalThis.KonjakuNearMode
(function (g) {
  "use strict";

  // 地図   印を置く器（地図と同じ大きさ）   一覧   説明の中の器   札   答えの段の 1 行
  // 写す(lat, lon)   地図の上の [x, y]      見える()   隠れていない範囲の { 上, 下 }
  // 避ける()         「ここ」の印と札の四角 { 左, 右, 上, 下 }
  // 高さの層・高さの説明   土地の高さの色と、その説明を入れる器
  // 標高(z, x, y)    標高タイル 1 枚（verify.js の loadImage の返り）
  // 高さが変わった()   土地の高さの色が、出たか消えた
  // markLegend       いま見えている印の名を並べる器（ul）。「近く」を出しているあいだだけ、ここが書く
  // 映す所()         地図の真ん中 { lat, lon } と、映っている { 範囲 }
  // 名が出た(目印たち)  番号の横に名を出している目印。地図の側の同じ名を消すため
  // 境目(lon, lat)   verify.js の border（失敗は null）
  // 選ぶ(目印)       番号が押された。  選んだ(印) 番号の中で、碑か境目の印のほうが近かった
  //                         変わった() 答えの段と帯を描き直してほしいとき
  function 作る({ 地図, 一覧, markLegend, 札, 写す, 見える, 避ける, 高さの層, 高さの説明, 標高, 高さが変わった, 映す所, 名が出た, 境目, 選ぶ, 選んだ, 変わった }) {
    const N = g.KonjakuNear, D = g.KonjakuWalk, 字 = g.KonjakuNearbyWords;
    const 印 = g.createNearMarks(地図, { label: 字.散歩道の字.目印たち, onSelect: (目印, 点) => {
      const 近いの = 点 && g.KonjakuTap.何を押したか(点, 印.印たち());
      if (近いの && !近いの.目印) 選んだ(近いの); else 選ぶ(目印);
    } });
    // 番号の押しを、下の地図への押しにしない（地図が指を取ると、番号に届かない）
    地図.addEventListener("pointerdown", (e) => { if (e.target.closest("button")) e.stopPropagation(); });
    const 列 = g.createNearList(一覧, { onRetry: 調べ直す });
    const 高さ = g.createNearHeight(高さの層, 高さの説明, 字.高さの字, 標高, 高さが変わった);
    let 所 = null;            // いまの場所と、そこの境目・碑。場所が替わったら、丸ごと替える
    let 束, 道;               // 碑と散歩道。undefined は、まだ返っていない。場所によらないので、使い回す
    let 頼んだ = false, 出ている = false;

    const 近い = () => {
      if (所) 所.monument ??= N.碑を引く(束, 所.lon, 所.lat);
      return N.見分ける(所 ?? {});
    };
    const 道の = () => D.見分ける(道, 所.lat, 所.lon);

    // 帯に席を残すか。
    const 状態 = () => {
      if (!所) return { state: N.PENDING };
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

    const 碑を頼む = () => { 束 = undefined; if (所) 所.monument = undefined; g.KonjakuMonument.束を読む(g.KonjakuStatic.取る).then((v) => { 束 = v; 変わった(); }); };
    const 道を頼む = () => { 道 = undefined; D.読む(g.KonjakuStatic.取る).then((v) => { 道 = v; 変わった(); }); };
    // 最初の答えが出たあとに、1 回だけ呼ばれる。場所を渡さない（渡さなければ、場所で変えようがない）。
    function 読む() {
      if (頼んだ) return;
      頼んだ = true;
      碑を頼む(); 道を頼む();
    }
    // 「もう一度調べる」。読めなかったものだけを引き直す。
    //   束と散歩道を読み直すのは、これが押されたときだけ。動かすたびに取りに行かない。
    function 調べ直す() {
      if (束 && 束.state !== N.OK) 碑を頼む();
      if (道 && 道.state !== D.OK) 道を頼む();
      if (近い().border.state === N.UNREACHABLE) { 所.境目の約束 = null; 所.border = undefined; 境目を引く(); }
      描き直す();
    }

    // 線分が、四角に掛かるか
    function 掛かる([x1, y1], [x2, y2], 幅, 上, 下) {
      let a = 0, b = 1;
      for (const [p, q] of [[x1 - x2, x1], [x2 - x1, 幅 - x1], [y1 - y2, y1 - 上], [y2 - y1, 下 - y1]]) {
        if (p === 0) { if (q < 0) return false; } else if (p < 0) a = Math.max(a, q / p); else b = Math.min(b, q / p);
      }
      return a <= b;
    }
    // 答えの段に出す、散歩道の 1 行。
    //   点線か番号が見えているときだけ、「点線は、散歩道の順番です」と言う。番号が 1 つも見えないときは、いちばん近い目印の方角と距離を言う。
    function 道の札(r) {
      const { 上, 下 } = 見える(), 幅 = 地図.clientWidth, 点 = r.walk.stops.map((s) => 写す(s.lat, s.lon));
      const 番号が = 点.some(([x, y]) => x >= 0 && x <= 幅 && y >= 上 && y <= 下);
      const 線が = 番号が || 点.some((p, i) => i && 掛かる(点[i - 1], p, 幅, 上, 下));
      const 順番 = 線が ? [字.散歩道の字.順番] : [];
      if (番号が) return 順番;
      const s = r.walk.stops.find((s) => g.KonjakuGeo.距離(所.lat, 所.lon, s.lat, s.lon) === r.m);
      const [x, y] = 写す(s.lat, s.lon), [x0, y0] = 写す(所.lat, 所.lon);
      return [...順番, 字.散歩道の字.遠い目印({ 名: s.name, 方角: g.KonjakuBorder.方角(Math.atan2(x - x0, y0 - y) * 180 / Math.PI), m: r.m })];
    }

    // 散歩道が近くに在るあいだだけ、土地の高さを重ねる。どの散歩道で出すかは near-height.js が決める。
    //   選んだ場所ではなく、地図の真ん中で見る。検索や現在地で遠くへ移ると、答えが出るまで選んだ場所は前のままで、
    //   移った先の標高を読んで、金沢の段で塗ってしまう。
    function 高さを描く() {
      const { lat, lon, 範囲 } = 映す所(), r = 出ている ? D.見分ける(道, lat, lon) : null;
      高さ.出す(r?.state === D.OK ? r.walk.id : null, 範囲);
    }

    // いま見えている印だけを、種類ごとに 1 行で。板や検索欄の裏の印は、数えない。
    const kindLabels = [["monument", 字.近くの字.碑], ["border", 字.近くの字.境目], ["stop", 字.散歩道の字.目印たち]];
    const defaultLabel = markLegend.getAttribute("aria-label");   // 色の説明のときの名
    let shownKey = null;
    function drawMarkLegend() {
      if (!出ている) { if (shownKey !== null) markLegend.setAttribute("aria-label", defaultLabel); shownKey = null; return; }
      const { 上, 下 } = 見える(), visibleKinds = new Set(印.印たち().filter((s) => s.y >= 上 && s.y <= 下).map((s) => s.種類));
      const shown = kindLabels.filter(([kind]) => visibleKinds.has(kind)), key = shown.join();
      if (key === shownKey) return;   // 地図を引くたびに呼ばれる
      shownKey = key;
      markLegend.setAttribute("aria-label", 字.近くの字.見出し);
      markLegend.replaceChildren(...shown.map(([kind, label]) => {
        const li = document.createElement("li"), s = document.createElement("span");
        s.textContent = label;
        li.append(g.createNearMarkSample(kind), s);
        return li;
      }));
    }

    // 地図を動かすたびに呼ばれる。印の場所と、札だけを合わせる。
    function 描く() {
      const r = 出ている && 所 ? 道の() : null;
      const 順番 = r?.state === D.OK ? 道の札(r).join("。") : "";
      if (札.textContent !== 順番) 札.textContent = 順番;
      札.hidden = !順番;
      名が出た(印.update(r && D.印(r, N.並べる(近い()), 写す, 写す(所.lat, 所.lon), 避ける())));
      drawMarkLegend();
      高さを描く();
    }

    // 答えの段に出す字。番号を選んでいるときは null（ふつうの場所と同じ答えを出す）。
    //   場所がまだ決まっていないときも null。
    const 答え = () => {
      if (!所) return null;
      const r = 道の();
      return r.n != null ? null : 字.合わせる(近い(), r)?.頭 ?? "";
    };

    function 描き直す() {
      列.update(出ている && 所 ? 字.合わせる(近い(), 道の()) : null, 所?.行);
      描く();
    }

    return {
      状態, 境目を引く, 答え, 描く, 描き直す, 読む,
      印たち: () => 印.印たち(),
      // 印の名と、ひとこと。一覧と同じ字
      describeMark: (mark) => {
        if (mark.目印) return { name: mark.目印.名前, detail: 字.散歩道の字.目印たち };
        const item = 字.近く(近い())?.項目.find(({ id }) => id === mark.id);
        return item ? { name: item.名, detail: `${item.種類} ${item.遠さ}` } : null;
      },
      // 碑か境目の印が押された。一覧のその行を選び、行を返す。場所か見かたを替えるまで、選んだまま
      行を選ぶ: (id) => { 所.行 = id; 描き直す(); return 一覧.querySelector("[aria-current]"); },
      途中か: () => [近い().monument.state, 近い().border.state].includes(N.PENDING),
      // border は、頼まなくても分かっている境目の答え。無ければ undefined（あとで 境目を引く が入れる）
      //   約束 は、もう頼んである境目の答え。在れば、頼み直さない。
      場所: (lon, lat, border, 約束 = null) => {
        const この = 所 = { lon, lat, border, 境目の約束: 約束 };
        約束?.then((v) => { この.border = v; if (この === 所) 変わった(); });
        描き直す();
      },
      しまう: () => { 所 = null; 描き直す(); },
      出す: (v) => { 出ている = v; if (所) 所.行 = null; 描き直す(); },
    };
  }

  g.KonjakuNearMode = { 作る };
})(window);
