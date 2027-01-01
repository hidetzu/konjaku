// 外から読む口の、答えの形。作り物・保存した返事・本当の返事に、同じ物を当てる。
//   見るのは、状態、取得先の名、わけの名、記録に在る項目と、その種類。値の中身は見ない。
//   表は手で書く。読む部品から作ると、そこの間違いに気づけない
const isText = (value) => typeof value === "string" && value !== "", isWhole = (value) => Number.isInteger(value) && value >= 0;
const FIELDS = {
  tile: (value) => isText(value) && value.startsWith("https://"),
  zoom: isWhole,
  code: (value) => value === null || isText(value),
  pixel: (value) => Array.isArray(value) && value.length === 4 && value.every(isWhole) && value.slice(2).every((at) => at < 256),   // タイルの番号 2 つと、その中の画素 2 つ
  raw: isText,
  meshMeters: (value) => value === 5 || value === 10,
  status: (value) => value === null || isWhole(value),
};
const ERRORS = { absent: ["notFound"], unreachable: ["noConnection", "timeout", "serverError", "tooManyRequests", "refused", "badResponse"] };
// 取得先ごとの、わけの名と、状態ごとの記録の項目。null は、記録が無い。書いていない状態は、その取得先では起きない
//   isDated は、読めたとき、いつの物かを日付で言う取得先
//   mayLackStatus は、届いた中身を部品があとで読めないと言うので、番号の記録が無いことがある物
const SHAPES = {
  landform: { reasons: ["noClass", "unknownCode"], ok: ["tile", "zoom", "code"], empty: ["tile", "zoom", "code"], absent: null },
  landCover: { asOf: "meiji", mayLackStatus: true, reasons: ["noClass", "unknownColor"], ok: ["tile", "pixel"], empty: ["tile", "pixel"], absent: ["tile"] },
  photos: { reasons: ["blank"], ok: ["tile", "zoom"], empty: ["tile", "zoom"], absent: null },
  elevation: { mayLackStatus: true, reasons: ["noValue"], ok: ["tile", "pixel", "raw", "meshMeters"], empty: null, absent: null },
  // 場所を送る口。記録に、場所も住所も残さない
  soil: { ok: ["status"], absent: ["status"] },
  forecast: { ok: ["status"], absent: ["status"] },
  addressSearch: { mayLackStatus: true, reasons: ["noMatch"], ok: null, empty: null },
  monuments: { isDated: true, ok: ["status"] },
  walks: { ok: ["status"] },
};
const KEYS = ["asOf", "basis", "errorCode", "evidence", "reason", "source", "state", "value"];
const show = (value) => JSON.stringify(value) ?? String(value);

/** 形が合わないわけを、字で返す。合っていれば null。source は、頼んだ取得先の名。 */
export const findShapeFault = (answer, source) => {
  const shape = SHAPES[source];
  if (!shape) return `知らない取得先 ${show(source)}`;
  if (show(Object.keys(answer ?? {}).sort()) !== show(KEYS)) return `答えの欄が違う: ${Object.keys(answer ?? {}).join("・")}`;
  const { state, value, reason, errorCode, evidence } = answer;
  if (answer.source !== source) return `取得先の名が違う: ${show(answer.source)}`;
  const isRightDate = shape.isDated && state === "ok" ? /^\d{4}-\d\d-\d\d$/.test(answer.asOf) : answer.asOf === (shape.asOf ?? null);
  if (!isRightDate || answer.basis !== "measured") return `いつの物か、測った物かが違う: ${show([answer.asOf, answer.basis])}`;
  if (state !== "unreachable" && !Object.hasOwn(shape, state)) return `起きない状態: ${show(state)}`;
  if ((value !== null) !== (state === "ok")) return `状態 ${state} と、値の在る無しが合わない`;
  if (state === "empty" ? !shape.reasons.includes(reason) : reason !== null) return `わけの名が違う: ${show(reason)}`;
  if (ERRORS[state] ? !ERRORS[state].includes(errorCode) : errorCode !== null) return `読めないわけの名が違う: ${show(errorCode)}`;
  if (shape.mayLackStatus && errorCode === "badResponse" && evidence === null) return null;
  const fields = state === "unreachable" ? ["status"] : shape[state];
  if (fields === null || evidence === null) return fields === evidence ? null : `記録の在る無しが違う: ${show(evidence)}`;
  if (show(Object.keys(evidence).sort()) !== show(fields.toSorted())) return `記録の項目が違う: ${Object.keys(evidence).join("・")}`;
  const wrong = fields.find((name) => !FIELDS[name](evidence[name]));
  return wrong ? `記録の ${wrong} の形が違う: ${show(evidence[wrong])}` : null;
};
