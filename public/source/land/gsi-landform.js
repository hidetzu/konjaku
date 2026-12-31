// 国土地理院の地形分類を読む、ただ 1 か所。住所、拡大率、タイルと区分の表の使い回しは、ここだけが持つ。
//   「ベクトルタイル提供実験」なので、予告なく止まりうる。
//
// 環境: ブラウザと Node。<script src="./source/land/gsi-landform.js"></script> → globalThis.KonjakuGsiLandform
(function (g) {
  "use strict";

  const TILES = "https://maps.gsi.go.jp/xyz";
  // 詳しい地図（z14〜16）は主な平野だけ。広い地図（z5〜13）は全国
  const NATURAL = "experimental_landformclassification1", ARTIFICIAL = "experimental_landformclassification2";
  const DETAILED_ZOOM = 16, COARSE_ZOOM = 13;

  // 同じ住所は 1 回だけ読む。読めなかったことは覚えない
  const readOnce = (read) => {
    const results = new Map();
    return (url) => {
      if (!results.has(url)) results.set(url, read(url).then((result) => {
        if (result.state === "unreachable") results.delete(url);
        return result;
      }));
      return results.get(url);
    };
  };

  /**
   * 画面に 1 つだけ作る。2 つ作ると、同じタイルを 2 回読む。
   * readStatic は自分のサイトの物を読む口（static-json.js）。
   */
  const createGsiLandform = ({ readStatic, fetch, timeoutMs }) => {
    const readTable = readOnce(readStatic);
    const readTile = readOnce(async (url) => {
      try {
        const response = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
        // 「無い」と読んでよいのは 404 だけ。403 は、見せてもらえなかっただけ
        if (response.status === 404) return { state: "absent", json: null };
        if (!response.ok) return { state: "unreachable", json: null };
        return { state: "ok", json: await response.json() };
      } catch {
        return { state: "unreachable", json: null };
      }
    });
    const urlOf = (layer, z, x, y) => `${TILES}/${layer}/${z}/${x}/${y}.geojson`;

    // 境目と、地図の塗りが、生のタイルを読む口。どちらも範囲で読む口に移したら消す
    const landformTiles = {
      NAT: NATURAL, ART: ARTIFICIAL, FINE: DETAILED_ZOOM, COARSE: COARSE_ZOOM,
      url: urlOf,
      tile: (layer, z, x, y) => readTile(urlOf(layer, z, x, y)),
    };

    /** 区分の表（data/landform.json）。 */
    const readLandformTable = () => readTable("./data/landform.json");

    return { landformTiles, readLandformTable };
  };

  g.KonjakuGsiLandform = { createGsiLandform };
})(typeof window === "undefined" ? globalThis : window);
