// 国土地理院の下地の地図を読む。層の名と、地図のファイルの読み方は、ここだけが持つ。
//   ベクトルの地図は、全国が入った約 17GB の 1 ファイル。要る所だけを Range で読む。試験公開なので、置き場が変わりうる。
//
// 環境: ブラウザと Node。import で読む。橋は globalThis.KonjakuGsiBasemap

import { createAnswer } from "../../domain/answer.js";
import { ERROR_CODE } from "../../domain/error-code.js";
import { toExceptionCode, toStatusCode } from "../outside-reader.js";

const TILES = "https://cyberjapandata.gsi.go.jp/xyz";
const ARCHIVE_URL = `${TILES}/optimal_bvmap-v1/optimal_bvmap-v1.pmtiles`;
// 1 回の読みが、これより長くかかれば「読めない」。決めた値。
//   目次からタイルまでの 3〜4 回を合わせた時間では切らない。電波が弱くても進んでいるうちは待つ。
//   切って画像へ戻すと、もっと多い量を同じ電波で読み直すことになる。
const WAIT_MS = 4000;

const failWith = (errorCode, message) => Object.assign(new Error(message), { errorCode });
// 範囲で頼んだのに全部（200）が返るのは、断りではなく、形の違い
const toRangeStatusCode = (status) => (status < 400 ? ERROR_CODE.badResponse : toStatusCode(status));

// Range で読む口。
//   ブラウザの控えは使わない。鍵が URL だけなので 1 本ずつ待たされ、古い版と新しい版の切れ端も混ざる。
//   ファイルは年に数回、丸ごと差し替わる。目次を読んだときの版と違えば、その中身は使わない。
//   EtagMismatch を投げると、読む部品が目次から 1 回だけ読み直す。
const createRangeReader = ({ EtagMismatch, fetch, timeoutSignal }) => ({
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
    if (previousVersion && version !== previousVersion) throw new EtagMismatch("archive was replaced");
    try { data = await response.arrayBuffer(); } catch (error) { throw failWith(toExceptionCode(error), error.message); }
    return { data, etag: version };
  },
});

/**
 * vectorReader は、地図のファイルを読む外の部品。届いていなければ、どの 1 枚も「読めない」。
 * @param {{ vectorReader?: { PMTiles: Function, EtagMismatch: Function }, fetch?: typeof globalThis.fetch, timeoutSignal?: (ms: number) => AbortSignal }} ports
 * @returns {import("../../domain/land/land-repository.js").BasemapRepository}
 */
const createGsiBasemap = ({ vectorReader, fetch = (...args) => globalThis.fetch(...args), timeoutSignal = (ms) => AbortSignal.timeout(ms) }) => {
  const archive = vectorReader ? new vectorReader.PMTiles(createRangeReader({ EtagMismatch: vectorReader.EtagMismatch, fetch, timeoutSignal })) : null;
  return {
    urlAt: (z, x, y) => `${TILES}/pale/${z}/${x}/${y}.png`,
    preload() { archive?.getHeader().catch(() => {}); },   // 読めなければ、タイルを読むときに分かる
    async readTile(z, x, y) {
      if (!archive) return createAnswer({ errorCode: ERROR_CODE.badResponse });
      try {
        const tile = await archive.getZxy(z, x, y);
        return createAnswer(tile ? { value: new Uint8Array(tile.data) } : { errorCode: ERROR_CODE.notFound });
      } catch (error) {   // わけの無い例外は、届いた中身が地図のファイルでなかったということ
        return createAnswer({ errorCode: error.errorCode ?? ERROR_CODE.badResponse, evidence: { message: error.message } });
      }
    },
  };
};

export { ARCHIVE_URL, createGsiBasemap };
globalThis.KonjakuGsiBasemap = { ARCHIVE_URL, createGsiBasemap };   // globalThis から引いている側（検査）のための橋
