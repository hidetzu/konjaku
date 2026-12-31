// 字のキーから、画面に出す字を作る。
//
// 環境: ブラウザと Node。import で読む。橋は globalThis.KonjakuFormatMessage

import * as KonjakuJa from "./ja.js";

const LANGUAGES = new Map([["ja", KonjakuJa]]);
const languageOf = (code) => {
  if (!LANGUAGES.has(code)) throw new RangeError(`字の表が無い言語: ${code}`);
  return LANGUAGES.get(code);
};

/** 知らないキー、足りない値、余った値は例外。穴の空いた字を画面に出さない。 */
const formatMessage = ({ key, values = {} }, code) => {
  const { MESSAGES } = languageOf(code);
  if (!Object.hasOwn(MESSAGES, key)) throw new RangeError(`字の表に無いキー: ${key}`);
  const unused = new Set(Object.keys(values));
  const text = MESSAGES[key].replace(/\{(\w+)\}/g, (_, name) => {
    if (!values[name]) throw new TypeError(`${key} に ${name} が渡っていない`);
    unused.delete(name);
    return values[name];
  });
  if (unused.size) throw new TypeError(`${key} が使わない値: ${[...unused].join()}`);
  return text;
};

/** 何文かを 1 つに並べる。1 つも無ければ ""。 */
const formatSentences = (messages, code) => messages.map((message) => formatMessage(message, code)).join(languageOf(code).SENTENCE_BREAK);

/**
 * 見出しの置き方。ending は、途中で折り返さない終わりの字（無ければ ""）。
 * canCut は、入りきらないときに途中で切ってよいか。
 */
const findHeadlineStyle = (message, code) => {
  const { UNBROKEN_ENDING, WHOLE_HEADLINES } = languageOf(code);
  return { ending: formatMessage(message, code).endsWith(UNBROKEN_ENDING) ? UNBROKEN_ENDING : "", canCut: !WHOLE_HEADLINES.has(message.key) };
};

export { formatMessage, formatSentences, findHeadlineStyle };
globalThis.KonjakuFormatMessage = { formatMessage, formatSentences, findHeadlineStyle };   // globalThis から引いている側（検査）のための橋
