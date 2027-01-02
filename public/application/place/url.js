// URL で渡された「場所の指定」を読む。DOM も地図も持たない。
//
// 3 つを分ける。どれも「その場所が存在しない」ではない。そう読ませない。
//   ok    座標が読めた
//   none  座標の指定が無い。利用者は場所を選んでいない
//   bad   指定はあったが、読み取れない。共有元と別のものを見ることになる
// none と bad を混ぜない。何も指定していない人に「読み取れませんでした」と言うのは嘘。

// 形の判定を緩めない。緩めると、読めない座標で地図を初期化して別の場所が出る。
import * as KonjakuPoint from "../../domain/point/point.js";

const SHAPE = /^-?[\d.]+,-?[\d.]+$/;

// 受け取るのは URLSearchParams でも、get を持たないただの入れ物でもよい。検査がブラウザ抜きで回せる。
const pick = (sp, k) => (typeof sp?.get === "function" ? sp.get(k) : (sp?.[k] ?? null));

// 返すのは状態だけ。字は words.js。
const readPlace = (sp) => {
  const ll = pick(sp, "ll");
  const q = pick(sp, "q");
  // 空文字は「指定が無い」（?ll= は形が違うのではなく、書かれていないのと同じ）
  if (ll === null || ll === "") return { state: "none", q: q || null };
  if (!SHAPE.test(ll)) return { state: "bad", q: q || null };
  const [lat, lon] = ll.split(",").map(Number), point = KonjakuPoint.createPoint({ lon, lat });
  // 数として読めない・地球の外は bad（1e999,0 は SHAPE を通るが数にならない）
  if (!point) return { state: "bad", q: q || null };
  return { state: "ok", point, q: q || null };
};

// 場所のリンクの、後ろに付ける字（?ll=緯度,経度）を作る、ただ 1 か所。readPlace が、同じ場所に読み戻せる。
//   画面の名前（./ や ./deep）は、使う側が前に付ける。
//   点 は { lat, lon }。名前や年代が入っていても載せない（URL は配信元へ届く）。
//   共有 が真なら、送ったリンクから来たと分かる印を足す。
//   座標が読めなければ、空の字。すでに渡したリンクが開けなくなるので、形を変えない。
const placeLink = (place, isShare = false) => {
  const { createPoint, formatPoint } = KonjakuPoint, point = createPoint({ lon: Number(place?.lon), lat: Number(place?.lat) });
  return point ? `?ll=${formatPoint(point)}${isShare ? "&from=share" : ""}` : "";
};

// 地図画面の URL の、見かたの所。{ mode, sub, era } の字。どの字が在るかは、見かたの表が決める。
const VIEW_KEYS = ["mode", "sub", "era"];

// 地図画面の URL を読む、ただ 1 か所。writeMapQuery で書いた字が、もとに戻る。
//   place     readPlace の答えのまま
//   view      見かたの字のまま。知っている名かは見ない。無ければ null
//   isShared  共有したリンクの印が在るか
const readMapQuery = (params) => ({
  place: readPlace(params), view: Object.fromEntries(VIEW_KEYS.map((key) => [key, pick(params, key)])), isShared: pick(params, "from") === "share",
});

// 地図画面の URL の、後ろに付ける字を作る。見かたは、場所の後ろに足す。無い物は足さないので、地図のときは placeLink と同じ字になる。
//   場所が読めなければ、見かたも載せず、空の字。ほかの物は、渡されても載せない。
const writeMapQuery = ({ point, view = {}, isShare = false }) => {
  const link = placeLink(point, isShare);
  return link && link + VIEW_KEYS.filter((key) => view?.[key] && typeof view[key] === "string").map((key) => `&${key}=${encodeURIComponent(view[key])}`).join("");
};

// 読み物から地図へ戻る URL。remembered は、このタブが覚えている場所の字（無ければ null）。
//   地図が同じ場所を覚えているなら、何も付けない。付けると、選んだ場所が「リンクで開いた場所」に変わる。
//   違う場所なら、場所と、覚えている見かたを付ける。リンクで読み物を直に開いた人は覚えが無いので、場所だけ。
const mapUrl = (place, remembered) => {
  const q = place?.state === "ok" ? placeLink(place.point) : "";
  if (!q) return "./";
  try {
    const v = JSON.parse(remembered);
    return placeLink(v) === q ? "./" : "./" + writeMapQuery({ point: place.point, view: v.view });
  } catch { return "./" + q; }   // 読めない覚えは、無いのと同じ
};

export { readPlace, placeLink, readMapQuery, writeMapQuery, mapUrl };
globalThis.KonjakuPlaceArg = { readPlace, placeLink, readMapQuery, writeMapQuery, mapUrl };   // まだ globalThis から引いている側（画面の検査）のための橋
