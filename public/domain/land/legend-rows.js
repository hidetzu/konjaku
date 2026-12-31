// 地図に塗った土地の説明に、どの行を、どの順で並べるか。地形も明治期も、同じ計算。
//   同じ土地の種類は、1 行にまとめる。色の値ではまとめない。色を直しても、行の数は替わらない。
//   名は、使う側がキーから引く。いくつ出すかも、置く所の広さで決まるので、使う側が切る。
//
// 環境: ブラウザと Node。import で読む。画面にも通信にも触らない

/**
 * @param {Iterable<[key: string, area: number]>} areas  画面に映っている区分の資料キーと、その広さ
 * @param {object} options
 * @param {string | null} options.currentKey  いまいる所の区分。映っていなければ、足さない（色の無い説明になる）
 * @param {(key: string) => string | null} [options.findGroup]  何でまとめるか。地形は、土地の種類。省けば、まとめない（明治期は、区分ごとに資料の色が在る）
 * @param {(key: string) => string | null} options.findColor  塗った色。null の区分は、塗っていないので行にしない
 * @returns {{ color: string, keys: string[], isCurrent: boolean }[]}
 *   いまいる所の行が先頭。残りは、広さの合計が大きい順。同じなら、いちばん広い区分を比べ、それも同じなら渡された順。
 *   keys は広い順で、いまいる所の区分だけは先頭
 */
const groupLegendRows = (areas, { currentKey, findGroup = (key) => key, findColor }) => {
  const rows = new Map();
  for (const [key, area] of [...areas].sort((a, b) => b[1] - a[1])) {
    const group = findGroup(key), color = findColor(key);
    if (!color) continue;
    const row = rows.get(group) ?? { color, keys: [], isCurrent: false, area: 0 };
    rows.set(group, row);
    row.area += area;
    if (key === currentKey) { row.isCurrent = true; row.keys.unshift(key); } else row.keys.push(key);
  }
  return [...rows.values()].sort((a, b) => b.isCurrent - a.isCurrent || b.area - a.area).map(({ color, keys, isCurrent }) => ({ color, keys, isCurrent }));
};

export { groupLegendRows };
