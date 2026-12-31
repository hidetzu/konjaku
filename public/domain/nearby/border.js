// 「この足元の区分が、どこで別の区分に変わるか」だけを答える、ただ 1 か所。
//
// なぜ要るか（2026-09-05。v0.3.0）:
//   今昔は「この土地は昔なんだったか」に答える。答えを読んだ人が、次にできることが無かった。
//   境目は、その答えを足で確かめられる唯一の場所。地面が変わるところは、現地でも分かる。
//
// ⚠ **新しいデータを作らない。** 地形分類はベクトル（GeoJSON の面）で取っている。
//   境目は、その面の縁そのもの。事前処理を増やさずに出せる。
//
// ⚠ **ここは DOM も地図も fetch も持たない。** 面を渡されて、距離と方角を返すだけ。
//   だから Node からそのまま呼べて、検査がブラウザ抜きで回せる
//   （land-cover-classes.js / ground.js / land.js と同じ作り）。取りに行くのは verify.js の仕事。
//
// 環境:
//   ブラウザ  <script src="./domain/nearby/border.js"></script> → globalThis.KonjakuBorder
//   Node      await import("../public/domain/nearby/border.js") → globalThis.KonjakuBorder
(function (g) {
  "use strict";

  // ⚠ **遠すぎる候補を出さないための安全弁。** これより遠い境目は出さない。
  //   ⚠ **測って出した値ではない。**⚠ **決めた値**（2026-09-05。Owner 判断）。
  //
  // ⚠ **測った事実**（2026-09-05）: ⚠ **31 点で、⚠ 1 度も効いていない。**
  //     24 地点（都市に偏る）   9〜283m
  //     14 点（無作為・480 点打って区分が在ったもの） 9〜260m ／ 中央 68m ／ p90 255m
  //   ⚠ **どちらも 600m を 1 件も超えなかった。**
  //   ⚠ **効いていないので変えないが、⚠ 「実測から導いた」とは言わない。**
  const maxM = 600;

  // ⚠ **縁の向こう側を見に行く距離。** 縁ちょうどだと、どちらの面にも入らないことがある。
  //   小さすぎると面の外に出られず、大きすぎると隣の隣を読む。
  const crossingM = 20;

  // 緯度経度を、その場かぎりの平面へ。1km 程度なら、この近似で足りる。
  //   ⚠ **遠くには使えない。** 上限m を超える距離を、この式で測らない。
  const project = (lat0) => {
    const R = g.KonjakuGeo.radius, k = Math.PI / 180;
    const mx = R * k * Math.cos(lat0 * k);   // 経度 1 度ぶんの東西距離
    const my = R * k;                        // 緯度 1 度ぶんの南北距離
    return {
      xy: ([lon, lat]) => [lon * mx, lat * my],
      restore: (x, y) => g.KonjakuPoint.createPoint({ lon: x / mx, lat: y / my }),
    };
  };

  // 点から線分への最短点。t を [0,1] に閉じるので、線分の外へは出ない。
  const nearestOnSegment = (px, py, ax, ay, bx, by) => {
    const dx = bx - ax, dy = by - ay;
    const d2 = dx * dx + dy * dy;
    if (d2 === 0) return [ax, ay];
    let t = ((px - ax) * dx + (py - ay) * dy) / d2;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    return [ax + t * dx, ay + t * dy];
  };

  const rings = (geom) => g.KonjakuGeo.polygons(geom).flat();

  const classCodeOf = (f) => String(f?.properties?.code ?? "");

  /**
   * 足元の区分が、どこで別の区分に変わるか。
   *
   * @param features 読み込めた面（複数タイルぶんを混ぜてよい）
   * @param point    調べる点
   * @param opts.maxM       これより遠い境目は出さない（既定 600）
   * @param opts.visibleRangeM  読み込んだタイルが、この点から何 m 先まで在るか。
   *          ⚠ **「境目が無い」と「見えている範囲に無い」を分けるために要る。**
   * @param opts.classNames  コード → 表示名の対照表。⚠ **渡すと、⚠ 名前が同じものを境目にしない。**
   *          ⚠ **渡さないとコードだけで見分ける**（⚠ 名前が同じでも別の区分として扱う）。
   *
   * @returns
   *   { state:"ok",   code, toCode, m, 方角, 点 }  境目が在って、向こう側の区分も読めた
   *          ⚠ **`borderPoint` は、⚠ 最短点そのもの**（⚠ `m` を測ったのと同じ点）。
   *          ⚠ **向きではない。**⚠ **境界線の接線は返さない**（⚠ こちらは知らない）。
   *   { state:"遠い",  近いm }                       境目は在るが、上限より遠い
   *   { state:"見えない", 見えている範囲m }            読み込んだ範囲に別の区分が無い（⚠ 無いとは言えない）
   *   { state:"足元が無い" }                          この点に区分が無い（対象範囲の外）
   */
  function border(features, point, opts = {}) {
    const limit = Number(opts.maxM ?? maxM);
    // ⚠ **コードが違っても、⚠ 表示名が同じなら境目ではない**（2026-09-05 に踏んだ）。
    //   ⚠ **実測: 仙台で「台地･段丘 → 台地･段丘」と出た。**⚠ **コードは違うが、⚠ 名前が同じ。**
    //   ⚠ **画面に出るのは名前なので、⚠ 利用者には「同じものとの境目」に見える。**
    //   ⚠ **`toCode !== 自分` だけでは足りなかった**（⚠ 名前レベルの取りこぼし）。
    const classNames = opts.classNames ?? null;
    const identityOf = (code) => (classNames && classNames[code]) ? classNames[code] : `code:${code}`;
    const visibleRange = opts.visibleRangeM == null ? null : Number(opts.visibleRangeM);
    const fs = (features ?? []).filter((f) => f && f.geometry && classCodeOf(f));

    const here = fs.find((f) => g.KonjakuGeo.isInsidePolygon(point, f.geometry));
    if (!here) return { state: "足元が無い" };
    const own = classCodeOf(here);
    const ownName = identityOf(own);

    const projectPoint = project(point.lat);
    const [px, py] = projectPoint.xy([point.lon, point.lat]);

    // ⚠ **「区分が変わるまでの距離」を、⚠ そのまま測る。**
    //   ⚠ **自分の面の縁を見るだけでは足りない**（2026-09-05 に踏んだ）。
    //   ⚠ **同じ区分の面が隣り合っていることがある。**⚠ **その継ぎ目は、⚠ 区分の境目ではない。**
    //   ⚠ **実測（24 地点）**: ⚠ 縁だけを見ていたとき、⚠ 高知 1m・長野 9m・網走 14m と出た。
    //   ⚠ **どれも「同じ区分の面の継ぎ目」だった。**⚠ **歩いて確かめる相手ではない。**
    let nearest = Infinity, nearestFeature = null, otherSide = null;
    for (const f of fs) {
      // ⚠ 同じ区分は、⚠ 境目の向こうではない。⚠ **名前が同じものも同じ扱い。**
      if (identityOf(classCodeOf(f)) === ownName) continue;
      for (const ring of rings(f.geometry)) {
        for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
          const [ax, ay] = projectPoint.xy(ring[j]);
          const [bx, by] = projectPoint.xy(ring[i]);
          const [qx, qy] = nearestOnSegment(px, py, ax, ay, bx, by);
          const d = Math.hypot(qx - px, qy - py);
          if (d < nearest) { nearest = d; nearestFeature = [qx, qy]; otherSide = f; }
        }
      }
    }
    // ⚠ **読み込んだ範囲に、⚠ 別の区分が 1 つも無かった。**⚠ **「無い」とは言わない。**
    if (!nearestFeature || !Number.isFinite(nearest))
      return { state: "見えない", visibleRangeM: visibleRange == null ? null : Math.round(visibleRange) };

    const m = Math.round(nearest);
    if (m > limit) return { state: "遠い", nearestM: m };
    // ⚠ **読み込んだ範囲の外を、⚠ 「境目が無い」と言わない**（掟の一行目）。
    if (visibleRange != null && m > visibleRange)
      return { state: "見えない", visibleRangeM: Math.round(visibleRange) };

    // ⚠ **最短点を、⚠ 経緯度へ戻して返す**（2026-10-10 に足した）。
    //   ⚠ **計算はすでに在る。**⚠ **返していなかっただけ**（⚠ `nearestFeature` は上のループが持っている）。
    //   ⚠ **`restore` は `project()` が最初から持っていた口。**⚠ **ここが最初の使い手。**
    //   ⚠ **2 回目の計算をしない**（掟 6）。⚠ **`m` を測ったのと同じ点・同じ近似。**
    //   ⚠ **返すのは点だけ。**⚠ **向き（接線）は返さない。**⚠ **面の縁の位置精度は公表されていない**
    //     （`docs/SPEC.md` の「地図の上で区分が変わる場所。現地の見た目が変わるとは限らない」）。
    const borderPoint = projectPoint.restore(nearestFeature[0], nearestFeature[1]);
    return { state: "ok", code: own, toCode: classCodeOf(otherSide), m, bearing: g.KonjakuDisplacement.directionBetween(point, borderPoint), point: borderPoint };
  }

  g.KonjakuBorder = { border, maxM, crossingM };
})(typeof window === "undefined" ? globalThis : window);
