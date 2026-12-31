// 保存した場所と、別の端末へ渡す 1 本の字。圧縮と解凍は、ブラウザの物を使う。
//   並びと、字への直し方（base64url）は、控えの側が持つ。渡す側と受け取る側で食い違うと、例外にならず「読めない」だけが返る。
//   名前つき 50 件で、圧縮しないと 5521 文字、すると 941 文字。
//
// 環境: ブラウザと Node。import で読む
import { b642bytes, bytes2b64, fromText, toText } from "./saved-places.js";

const compress = async (text) => {
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream("gzip"));
  return bytes2b64(new Uint8Array(await new Response(stream).arrayBuffer()));
};
const decompress = async (text) => {
  const stream = new Blob([b642bytes(text)]).stream().pipeThrough(new DecompressionStream("gzip"));
  return await new Response(stream).text();
};

/** 圧縮できないブラウザでは、そのままの字で渡す（件数は減るが、渡せる）。 @returns {Promise<string>} */
const packPlaces = (places) => toText(places, globalThis.CompressionStream ? compress : null);

/** 読めなければ null。0 件とは言わない。 @returns {Promise<object[] | null>} */
const unpackPlaces = (text) => fromText(text, decompress).catch(() => null);

export { packPlaces, unpackPlaces };
globalThis.KonjakuPlacesText = { packPlaces, unpackPlaces };   // 検査が、import を外して読むための橋
