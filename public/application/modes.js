// 「地図・成り立ち・明治期・写真」が、選んだ場所に在るかだけを答える、ただ 1 か所。
//
// なぜ要るか:
//   無い見かたは帯から外すが、読めなかったものは外さない（掟 §1。取れなかった ≠ 無い）。
//   資料ごとに「無い」の形が違う（404・区分の面が無い・7 年代とも残っていない）ので、
//   使う側がそれぞれ解釈すると、どこかで「読めなかった」が「無い」になる。
//
// 1 つの資料の結果で、ほかを決めない。地形を読めなくても、写真は在ると言える。
//
// DOM も地図も fetch も持たない。読んだ結果を渡されて、状態を返すだけ。
//   帯の並べ方・待つ時間・画面の字も持たない（置き方と字は、使う側と answer.js）。
//
// 環境:
//   ブラウザ  <script src="./application/modes.js"></script> → globalThis.KonjakuModes
//   Node      await import("../public/application/modes.js") → globalThis.KonjakuModes
(function (g) {
  "use strict";

  // 在る・無い・読めない は verify.js の STATE と同じ字。途中（pending）だけ、ここで足す。
  const OK = "ok", ABSENT = "absent", UNREACHABLE = "unreachable", PENDING = "pending";

  // どの資料も undefined は「まだ返っていない」、null は「失敗した」。
  //   知らない形が来たら「読めない」にする。「無い」と言うのは、無いと確かめたときだけ。

  // いまの地形。v は land.js の landform。
  //   地図が在れば、この点に区分が無くても「在る」（海の上など。まわりの岸には塗れる面が在る）。
  const classifyFormation = (v) => {
    if (v === undefined) return { state: PENDING };
    if (v?.ok && v.value) return { state: OK, reason: null };
    if (v?.state === ABSENT) return v.hasMap ? { state: OK, reason: "noClass" } : { state: ABSENT };
    return { state: UNREACHABLE };
  };

  // 明治期の地図。v は land.js の meijiAnswer（正規化済み）。
  //   地図が在れば、この点に区分が無くても・読み取れなくても「在る」。その訳は reason で渡す。
  const classifyMeiji = (v) => {
    if (v === undefined) return { state: PENDING };
    if (v?.kind === "area" || v?.kind === "structure") return { state: OK, reason: null };
    if (v?.kind === "none") {
      if (v.reason === "noClass" || v.reason === "unmatched") return { state: OK, reason: v.reason };
      if (v.reason === "absent") return { state: ABSENT };
    }
    return { state: UNREACHABLE };
  };

  // 空中写真。v は land.js の photos。
  //   eras   出せる年代（残っていて、この点が白紙でないもの。古い順のまま）
  //   unread 読めなかった年代の数。在っても 1 つ以上出せれば「在る」。黙らずに数を渡す
  //   1 つも出せず、読めなかった年代があるなら「無い」とは言えない。
  const classifyPhoto = (v) => {
    if (v === undefined) return { state: PENDING, eras: [], unread: 0 };
    const all = Array.isArray(v?.eras) ? v.eras : [];
    const eras = g.KonjakuLand.remainingEras(v);
    const unread = g.KonjakuLand.unreadableEras(v).length;
    const state = eras.length ? OK : unread || !all.length ? UNREACHABLE : ABSENT;
    return { state, eras, unread };
  };

  // 渡すのは { landform, meiji, photos }。まだ返っていないものは、渡さなくてよい。
  const classify = ({ landform, meiji, photos } = {}) => ({
    map: { state: OK },                 // 地図は、いつも在る
    land: classifyFormation(landform),
    meiji: classifyMeiji(meiji),
    photo: classifyPhoto(photos),
  });

  // 場所を替えたときに出す年代。前 は、選んでいた年代の id（まだ選んでいなければ null）。
  //   同じ年代が残っていれば、それ。無ければ、残る中でいちばん古いもの。1 つも無ければ null。
  const selectEra = (eras, previousId) => eras.find((e) => e.id === previousId) ?? eras[0] ?? null;

  g.KonjakuModes = { OK, ABSENT, UNREACHABLE, PENDING, classify, selectEra };
})(typeof window === "undefined" ? globalThis : window);
