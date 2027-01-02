// くわしく画面の「この土地の成り立ち」。
// 成因と、起こりうること。どちらも国土地理院の記述そのもの。要約しない・言い換えない。
//   risk が 0 字の区分がある。「無い」と言わず、「この区分には書かれていない」と言う。
//
//   人工地形（盛土地･埋立地など）は、自然の区分とは別の資料。在るときだけ足す。混ぜない。読めなかったときは、そう言う。
//
// 開いたままにするのは、いまの地形の成り立ちと「起こりうること」。人の手が入った地形は、押すと開く。
//   畳む見出しで、中に「起こりうること」が在ることを言う。
//   読めなかったこと、書かれていないことは、畳まずに言う。
//
// 渡された答えを描くだけで、頼まない。何度呼んでも、いちばん新しい答えだけが残る。
import * as KonjakuAnswer from "../../text/answer.js";

/** root は読み物の器。fold は、押すと開く 1 段を作る関数。描き直しても開いたままにするための名を、最後に渡す */
const createWhySection = (root, { fold }) => {
  const whySec = root.querySelector("#whySec"), whyEl = root.querySelector("#why");

  const appendTerm = (heading, sentence, provider, cls = "") => {
    const d = document.createElement("div"); d.className = `why__item ${cls}`.trim();
    const rowOf = (c, text) => { const p = document.createElement("p"); p.className = c; p.textContent = text; d.append(p); };
    if (heading) rowOf("why__k", heading);
    rowOf("why__v", sentence); rowOf("why__from", `— ${provider}`);
    return d;
  };
  const refuse = (sentence) => { const p = document.createElement("p"); p.className = "why__v why__none"; p.textContent = sentence; return p; };

  /** landform は、いまの地形の答えを画面の形にした物 */
  const renderStory = (landform) => {
    // 字も、何を断るかも、地図の画面と同じ landStory が決める。ここは置き場所だけ。
    const rows = [], artificialNote = [];
    let artificialRisk = "";
    for (const r of landform.value ? KonjakuAnswer.landStory(landform) : []) {   // 区分が無ければ、成り立ちは何も言わない
      const isRisk = r.type === "risk";
      if (r.isArtificial && isRisk) artificialRisk = r.heading;
      if (!r.heading) rows.push(refuse(r.sentence));
      // 成り立ちの名は、節の見出しと、畳んだ見出しが言う。中でもう一度は言わない
      else (r.isArtificial ? artificialNote : rows).push(appendTerm(isRisk ? r.heading : "", r.sentence, r.provider, isRisk ? "why--risk" : ""));
    }
    if (artificialNote.length) rows.push(fold(KonjakuAnswer.humanMadeLabel(landform.artificial)
      + (artificialRisk && `と、${artificialRisk}`), artificialNote, "artificial"));
    whyEl.replaceChildren(...rows);
    whySec.hidden = !rows.length;
  };

  return { renderStory };
};

export { createWhySection };
globalThis.KonjakuWhySection = { createWhySection };   // globalThis から引いている側（計算の検査）のための橋
