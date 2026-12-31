// 「近くにあるもの」の小さい地図の計算。どれを地図に入れるか、番号をどこに置くか。
//
// 画面・通信・字は持たない。入れた数だけで答えが決まる。描くのは deep.js。
//
// 環境: ブラウザと Node。<script src="./domain/nearby/map-range.js"></script> → globalThis.KonjakuNearMap（geo.js が先）
(function (g) {
  "use strict";

  const TILE = 256;

  // 渡した順（近い順）に、地図へ入るだけ入れる。選んだ場所は、必ず入れる。
  //   入りきらないときは、真ん中をずらす（縮尺は変えない。字の大きさが場所ごとに変わるため）。
  //   here は選んだ点。points は点の並びで、場所の分からないものは null。
  //   返す inside・outside は、points の何番目か。left・top は、地図の幅と高さに対する %。
  function fitPlaces(here, points, { zoom, width, height, margin }) {
    const toPixel = (point) => {
      const p = g.KonjakuGeo.position(point, zoom);
      return [Math.floor(p.x * TILE), Math.floor(p.y * TILE)];
    };
    const [hereX, hereY] = toPixel(here);
    let west = hereX, east = hereX, north = hereY, south = hereY;
    const inside = [], outside = [];
    points.forEach((point, index) => {
      if (!point) { outside.push(index); return; }
      const [x, y] = toPixel(point);
      const w = Math.min(west, x), e = Math.max(east, x), n = Math.min(north, y), s = Math.max(south, y);
      if (e - w > width - margin * 2 || s - n > height - margin * 2) { outside.push(index); return; }
      west = w; east = e; north = n; south = s;
      inside.push({ index, x, y });
    });
    // 選んだ場所を真ん中に置き、はみ出すぶんだけ寄せる
    const shift = (center, low, high, size) => Math.min(Math.max(center - size / 2, high + margin - size), low - margin);
    const x0 = Math.round(shift(hereX, west, east, width)), y0 = Math.round(shift(hereY, north, south, height));
    const toPercent = (x, y) => ({ left: (x - x0) / width * 100, top: (y - y0) / height * 100 });
    return { inside: inside.map(({ index, x, y }) => ({ index, ...toPercent(x, y) })), outside,
      x0, y0, here: toPercent(hereX, hereY) };
  }

  // 番号は、その場所に置く。選んだ場所に近いものだけ、外へずらす。
  //   境目は 10m ほどのこともある。その場所に置くと、選んだ場所の点か番号のどちらかが読めない。
  //   spots と here は地図の px。gap（ずらす長さ）と labelSize（番号の幅）は rem で、rem はその 1 つ分の px。
  //   返すのは、ずらす向き（長さ 1）。ずらさないものは null。
  function placeNumbers(spots, here, { gap, labelSize, rem }) {
    const [hereX, hereY] = here, placed = [...spots];
    return spots.map(([x, y], index) => {
      const distance = Math.hypot(x - hereX, y - hereY);
      if (distance >= gap * rem) return null;
      // 外向きか、その左右。ほかの番号からいちばん遠い向きにする（外向きだけだと、別の番号に乗ることがある）
      const moved = ([u, v]) => [x + u * gap * rem, y + v * gap * rem];
      const clearance = (direction) => {
        const [mx, my] = moved(direction);
        return Math.min(labelSize * rem, ...placed.filter((_, other) => other !== index).map(([ox, oy]) => Math.hypot(mx - ox, my - oy)));
      };
      const [u, v] = distance ? [(x - hereX) / distance, (y - hereY) / distance] : [0, -1];
      const best = [[u, v], [-v, u], [v, -u]].reduce((p, q) => (clearance(q) > clearance(p) ? q : p));
      placed[index] = moved(best);   // 次の番号は、ずらした先を避ける
      return best;
    });
  }

  g.KonjakuNearMap = { fitPlaces, placeNumbers };
})(typeof window === "undefined" ? globalThis : window);
