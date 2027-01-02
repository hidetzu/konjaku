// 場所の名を言う手順。この端末に残した名が在れば、それを使い、外へは聞かない。無いときだけ、1 回聞く。
//
// 環境: ブラウザと Node。import で読む

/**
 * @typedef {import("../../domain/point/point.js").Point} Point
 * @typedef {import("../../domain/place/place-name.js").PlaceName} PlaceName
 */
/**
 * @param {object} ports
 * @param {(point: Point) => string | null} ports.readSavedName  保存したときの名。保存していないか、名が無ければ null
 * @param {(point: Point) => Promise<import("../../domain/answer.js").Answer<PlaceName>>} ports.findPlaceName
 * @param {(placeName: PlaceName | null) => string} ports.toName  画面に出す 1 つの字。無ければ空
 * @returns {(point: Point, onName: (name: string) => void) => Promise<void>}  残した名なら、待たずに onName へ渡す。名が無い・読めないときは呼ばない
 */
const createNamePlace = ({ readSavedName, findPlaceName, toName }) => async (point, onName) => {
  const name = readSavedName(point) || toName((await findPlaceName(point)).value);
  if (name) onName(name);
};

export { createNamePlace };
