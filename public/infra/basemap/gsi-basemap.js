// 国土地理院の下地の地図を読む。層の名と、地図のファイルの読み方は、ここだけが持つ。
//   ベクトルの地図は、全国が入った約 17GB の 1 ファイル。要る所だけを Range で読む。試験公開なので、置き場が変わりうる。
//
// 環境: ブラウザと Node。import で読む

import { createAnswer } from "../../domain/answer.js";
import { ERROR_CODE } from "../../domain/error-code.js";
import { TILES } from "../gsi-tiles.js";
import { toExceptionCode, toStatusCode } from "../outside-reader.js";

const ARCHIVE_URL = `${TILES}/optimal_bvmap-v1/optimal_bvmap-v1.pmtiles`;
// 1 回の読みが、これより長くかかれば「読めない」。決めた値。
//   目次からタイルまでの 3〜4 回を合わせた時間では切らない。電波が弱くても進んでいるうちは待つ。
//   切って画像へ戻すと、もっと多い量を同じ電波で読み直すことになる。
const WAIT_MS = 4000;
// 覚えておく枚数。いちばん広い画面（2560×1440）に映る 24 枚より多くする。少ないと、映っている枚まで忘れる。1 枚は、ほどくと平均 25KB なので、全部で 1MB ほど
const KEEP_COUNT = 32;

const failWith = (errorCode, message) => Object.assign(new Error(message), { errorCode });
// 範囲で頼んだのに全部（200）が返るのは、断りではなく、形の違い
const toRangeStatusCode = (status) => (status < 400 ? ERROR_CODE.badResponse : toStatusCode(status));

// Range で読む口。
//   ブラウザの控えは使わない。鍵が URL だけなので 1 本ずつ待たされ、古い版と新しい版の切れ端も混ざる。
//   ファイルは年に数回、丸ごと差し替わる。目次を読んだときの版と違えば、その中身は使わない。
//   EtagMismatch を投げると、読む部品が目次から 1 回だけ読み直す。onReplaced は、その前に呼ぶ。
const createRangeReader = ({ EtagMismatch, fetch, timeoutSignal, onReplaced }) => ({
  getKey: () => ARCHIVE_URL,
  async getBytes(offset, length, signal, previousVersion) {
    const deadline = timeoutSignal(WAIT_MS);
    let response, data;
    try {
      response = await fetch(ARCHIVE_URL, { headers: { range: `bytes=${offset}-${offset + length - 1}` }, cache: "no-store",
        signal: signal ? AbortSignal.any([signal, deadline]) : deadline });
    } catch (error) { throw failWith(toExceptionCode(error), error.message); }
    if (response.status !== 206) throw failWith(toRangeStatusCode(response.status), `status ${response.status}`);
    const version = response.headers.get("etag") ?? response.headers.get("last-modified");
    // 版が分からないと、差し替わったことに気づけず、別の所の絵を出しうる
    if (!version) throw failWith(ERROR_CODE.badResponse, "no version");
    if (previousVersion && version !== previousVersion) { onReplaced(); throw new EtagMismatch("archive was replaced"); }
    try { data = await response.arrayBuffer(); } catch (error) { throw failWith(toExceptionCode(error), error.message); }
    return { data, etag: version };
  },
});

// 読んだ枚を覚える口。同じ枚は、待っているあいだも、読めたあとも、もう一度は頼まない。
//   読めなかった枚は覚えない。「無い」も覚えない。目次に無いと分かるだけで、頼む物が無い。
//   多すぎれば、いちばん長く使っていない枚から忘れる。まだ待っている枚は、数えず、忘れない。
const rememberTiles = (readOnce) => {
  const tiles = new Map(), readable = new Set();   // tiles の並びは、使った順
  return {
    read(...at) {
      const key = at.join("/");
      let reading = tiles.get(key);
      if (!reading) {
        reading = readOnce(...at).then((answer) => {
          if (tiles.get(key) !== reading) return answer;   // 待つあいだに、全部を忘れた
          if (answer.state !== "ok") { tiles.delete(key); return answer; }
          readable.add(key);
          if (readable.size > KEEP_COUNT) { const oldest = [...tiles.keys()].find((name) => readable.has(name)); tiles.delete(oldest); readable.delete(oldest); }
          return answer;
        });
      }
      tiles.delete(key); tiles.set(key, reading);   // 入れ直して、いちばん新しい物にする
      return reading;
    },
    forgetAll() { tiles.clear(); readable.clear(); },
  };
};

/**
 * vectorReader は、地図のファイルを読む外の部品で、渡さなければ、読み込んである物を使う。届いていなければ、どの 1 枚も「読めない」。
 * @param {{ vectorReader?: { PMTiles: Function, EtagMismatch: Function }, fetch?: typeof globalThis.fetch, timeoutSignal?: (ms: number) => AbortSignal }} [ports]
 * @returns {import("../../domain/land/land-repository.js").BasemapRepository}
 */
const createGsiBasemap = ({ vectorReader: given, fetch = (...args) => globalThis.fetch(...args), timeoutSignal = (ms) => AbortSignal.timeout(ms) } = {}) => {
  // 使うときに作る。読む部品は、あとから届くことがある
  let archive = null, isHeaderUnread = false;
  const open = () => {
    const vectorReader = given ?? globalThis.VTRead;
    return archive ??= vectorReader ? new vectorReader.PMTiles(createRangeReader({ EtagMismatch: vectorReader.EtagMismatch, fetch, timeoutSignal, onReplaced: () => remembered.forgetAll() })) : null;
  };
  const remembered = rememberTiles(async (z, x, y) => {
    const reading = open();
    if (!reading) return createAnswer({ errorCode: ERROR_CODE.badResponse });
    try {
      const tile = await reading.getZxy(z, x, y);
      return createAnswer(tile ? { value: new Uint8Array(tile.data) } : { errorCode: ERROR_CODE.notFound });
    } catch (error) {   // わけの無い例外は、届いた中身が地図のファイルでなかったということ
      return createAnswer({ errorCode: error.errorCode ?? ERROR_CODE.badResponse, evidence: { message: error.message } });
    }
  });
  return {
    urlAt: (z, x, y) => `${TILES}/pale/${z}/${x}/${y}.png`,
    // 読めなければ、タイルを読むときに分かる。読む部品は、読めなかった目次も覚えるので、もう一度呼ばれたら、作り直す
    preload() {
      if (isHeaderUnread) { archive = null; isHeaderUnread = false; }
      open()?.getHeader().catch(() => { isHeaderUnread = true; });
    },
    readTile: remembered.read,
  };
};

export { ARCHIVE_URL, createGsiBasemap };
