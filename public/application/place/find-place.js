// 場所を探している途中の状態。住所検索と現在地で 1 つ。
//   待っている頼みは、いつも 1 つだけ。遅れて届いた返事は、頼んだときの状態がまだ続いているときだけ受ける。
//   場所についての断り（notice）は、状態とは別に持つ。次の場所を調べ始めると消える。
//   頼むこと、地図を動かすこと、字にすることは、画面がする。
//
// 環境: ブラウザと Node。import で読む

/**
 * @typedef {import("../../domain/place/address-candidates.js").AddressCandidate} AddressCandidate
 *
 * @typedef {{ kind: "idle" }
 *   | { kind: "asking", by: "address", query: string }
 *   | { kind: "asking", by: "here" }
 *   | { kind: "choosing", items: AddressCandidate[] }
 *   | { kind: "refused", answer: import("../../domain/answer.js").Answer }} FindState  answer は、住所検索の返りのまま
 * @typedef {{ kind: "hereFailed" | "hereUnavailable" | "landUnread" } | { kind: "asking", by: "here" }} Notice
 *   現在地を取れなかった、この端末では現在地を使えない、地形を読めなかった、現在地を待ち終えたが次の場所をまだ調べ始めていない
 * @typedef {{ state: FindState, notice: Notice | null }} Finding
 */

const IDLE = Object.freeze({ kind: "idle" });

/** @returns {Finding} */
const createFinding = () => ({ state: IDLE, notice: null });

// 下の関数は、替わらないときは同じ物を返す。画面は、同じ物なら描き直さない
const stop = (finding) => ({ ...finding, state: IDLE });

// ---- 頼む。返りの state を取っておき、返事と一緒に渡す ----

/** 検索する。同じ字でも、新しい頼みになる。 @returns {Finding} */
const askAddress = (finding, query) => ({ ...finding, state: { kind: "asking", by: "address", query } });

/** 現在地を押す。前の断りは、これに替わる。 @returns {Finding} */
const askHere = () => ({ state: { kind: "asking", by: "here" }, notice: null });

/** その頼みを、まだ待っているか。 */
const isWaitingFor = (finding, asked) => asked.kind === "asking" && finding.state === asked;

// 現在地を待ち終えても、次の場所を調べ始めるまでは、待っていた字を出しておく
const stopHere = ({ state }) => ({ state: IDLE, notice: state });

// ---- 返事 ----

/** 住所検索の返事。typed は、いまの欄の字（頼むときと同じく、前後の空きを除く）。頼んだ字と違えば、候補も断りも出さない。 @returns {Finding} */
const receiveAddress = (finding, asked, answer, typed) => {
  if (!isWaitingFor(finding, asked)) return finding;
  if (typed !== asked.query) return stop(finding);
  if (answer.state === "ok") return { ...finding, state: { kind: "choosing", items: answer.value } };
  return { ...finding, state: { kind: "refused", answer } };
};

/** 現在地が届いた。地図を動かしてよいかは、呼ぶ前に isWaitingFor で見る。 @returns {Finding} */
const receiveHere = (finding, asked) => (isWaitingFor(finding, asked) ? stopHere(finding) : finding);

/** 現在地がだめだった。前の断りは、これに替わる。 @returns {Finding} */
const failHere = (finding, asked, kind = "hereFailed") => (isWaitingFor(finding, asked) ? { state: IDLE, notice: { kind } } : finding);

// ---- 待つあいだと、出しているあいだに起きること ----

/** 場所が決まった。待っている頼みは捨てる。 @returns {Finding} */
const choosePlace = (finding) => (finding.state.by === "here" ? stopHere(finding) : finding.state.by === "address" ? stop(finding) : finding);

/** 印を選んだ。場所を選び直したのではないので、現在地は待ち続ける。 @returns {Finding} */
const chooseMark = (finding) => (finding.state.by === "address" ? stop(finding) : finding);

/** 地図を押した（文字盤を閉じるだけのときも）。候補を閉じる。 @returns {Finding} */
const pressMap = (finding) => (finding.state.kind === "choosing" ? stop(finding) : finding);

/** 候補を選んだ。 @returns {Finding} */
const chooseCandidate = pressMap;

/** 次の場所を調べ始めた。前の場所の断りは残さない。 @returns {Finding} */
const startPlaceAnswer = (finding) => {
  const next = finding.state.kind === "refused" ? stop(finding) : finding;
  return next.notice ? { ...next, notice: null } : next;
};

/** 地形を読めなかった。 @returns {Finding} */
const failLand = (finding) => ({ ...finding, notice: { kind: "landUnread" } });

/** 1 行で言うこと。状態に言うことが在ればそれ、無ければ場所の断り。 @returns {FindState | Notice | null} */
const selectNote = ({ state, notice }) => (state.by === "here" ? state : notice);

/** 検索をやめる。打ち直したか、欄を閉じた。現在地は待ち続ける。 @returns {Finding} */
const endSearch = (finding) => (finding.state.kind === "idle" || finding.state.by === "here" ? finding : stop(finding));

/** 検索欄の外を押した。返事を待っているあいだは、待ち続ける。 @returns {Finding} */
const pressOutside = (finding) => (finding.state.kind === "asking" ? finding : endSearch(finding));

/**
 * 地図の上（広い幅では板の中）の 1 行に出す物。広い幅では、断りは板の名乗りの下に出るので、ここでは言わない。
 * @typedef {"land" | "meiji" | "photo" | "near"} ModeName
 * @param {Finding} finding
 * @param {{ isNarrow: boolean, absentMode: ModeName | null, isGuiding: boolean }} now
 *   absentMode は、この場所には無いと言う見かた。isGuiding は、はじめの案内をまだ出しているか
 * @returns {FindState | Notice | { kind: "absent", mode: ModeName } | { kind: "guiding" } | null}
 */
const selectLine = (finding, { isNarrow, absentMode, isGuiding }) => {
  const absent = absentMode ? { kind: "absent", mode: absentMode } : null;
  return isNarrow ? selectNote(finding) ?? absent ?? (isGuiding ? { kind: "guiding" } : null) : absent;
};

export { createFinding, askAddress, askHere, isWaitingFor, receiveAddress, receiveHere, failHere, choosePlace, chooseMark, pressMap, chooseCandidate, startPlaceAnswer, failLand, endSearch, pressOutside, selectNote, selectLine };
globalThis.KonjakuFind = { createFinding, askAddress, askHere, isWaitingFor, receiveAddress, receiveHere, failHere, choosePlace, chooseMark, pressMap, chooseCandidate, startPlaceAnswer, failLand, endSearch, pressOutside, selectNote, selectLine };   // 検査が、import を外して読むための橋
