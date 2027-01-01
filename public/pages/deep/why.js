// くわしく画面の「成り立ち」と、その下に添える、明治期の区分の説明と標高。
// 成因と、起こりうること。どちらも国土地理院の記述そのもの。要約しない・言い換えない。
//   risk が 0 字の区分がある。「無い」と言わず、「この区分には書かれていない」と言う。
//
//   人工地形（盛土地･埋立地など）は、自然の区分とは別の資料。在るときだけ足す。混ぜない。読めなかったときは、そう言う。
//
// 明治期の区分の解説も、ここへ添える。面の分類が読めたときだけ。
//   見出しも字も出典のまま。こちらで短くしない。
//
// 開いたままにするのは、いまの地形の成り立ちと「起こりうること」。人の手が入った地形、明治期の区分、標高は、押すと開く。
//   畳む見出しで、中に「起こりうること」が在ることを言う。
//   読めなかったこと、書かれていないことは、畳まずに言う。
//
// 渡された答えを描くだけで、頼まない。成り立ちと、あとから届く物は、別々に何度でも描き直せる。片方を描き直しても、もう片方には触らない。
import * as KonjakuAnswer from "../../text/answer.js";
import { toMissingText } from "../../text/error-text.js";
import * as KonjakuEsc from "../../text/escape-html.js";

/** root は読み物の器。fold は、押すと開く 1 段を作る関数。描き直しても開いたままにするための名を、最後に渡す */
const createWhySection = (root, { fold }) => {
  const whySec = root.querySelector("#whySec"), whyEl = root.querySelector("#why"), { esc } = KonjakuEsc;
  let storyRows = [], detailRows = [];

  const appendTerm = (heading, sentence, provider, cls = "") => {
    const d = document.createElement("div"); d.className = `why__item ${cls}`.trim();
    const rowOf = (c, text) => { const p = document.createElement("p"); p.className = c; p.textContent = text; d.append(p); };
    if (heading) rowOf("why__k", heading);
    rowOf("why__v", sentence); rowOf("why__from", `— ${provider}`);
    return d;
  };
  const refuse = (sentence) => { const p = document.createElement("p"); p.className = "why__v why__none"; p.textContent = sentence; return p; };

  // 標高。地図の画面では出さないが、ここでは「なぜ液状化のリスクがあるのか」に直接効く。
  //   3 状態を言い分ける。取れなかったことを「無い」と言わない。
  //   値は畳んだ中に置く。読めなかったこと、記録が無いことは、畳まずに言う。
  const elevationRow = (e) => {
    const p = document.createElement("p");
    p.className = "elev";
    if (!e || e.state === "unreachable") {
      p.innerHTML = `<span class="why__none">${esc(toMissingText("unreachable", "elevation"))}</span>`;
      return { p, present: false };
    }
    if (!e.ok || !Number.isFinite(e.value)) {
      p.innerHTML = `<span class="why__none">${esc(toMissingText("absent", "elevation"))}</span>`;
      return { p, present: false };
    }
    // 海面より低いかどうかは、そのまま言う。言い換えない
    const isBelowSea = e.value < 0;
    p.innerHTML =
      `標高 <span class="v">${esc(e.value.toFixed(2))}m</span>`
      + (isBelowSea ? "（海面より低い）" : "")
      + `<span class="from">${esc(e.evidence?.source ?? "国土地理院")}から読んだ、この 1 点だけの値です</span>`;
    return { p, present: true };
  };

  // 前の分だけを外して、置き直す。成り立ちが上、あとから届く物が下
  const replaceRows = (before, after, place) => {
    for (const row of before) row.remove();
    whyEl[place](...after);
    whySec.hidden = !whyEl.children.length;
    return after;
  };

  /** landform は、いまの地形の答えを画面の形にした物 */
  const renderStory = (landform) => {
    // 字も、何を断るかも、地図の画面と同じ landStory が決める。ここは置き場所だけ。
    const rows = [], artificialNote = [];
    let artificialRisk = "";
    for (const r of landform.value ? KonjakuAnswer.landStory(landform) : []) {   // 区分が無ければ、成り立ちは何も言わない
      const isRisk = r.type === "risk";
      if (r.isArtificial && isRisk) artificialRisk = r.heading;
      if (!r.heading) rows.push(refuse(r.sentence));
      // 人工地形の名は、畳んだ見出しが言う。中でもう一度は言わない
      else (r.isArtificial ? artificialNote : rows).push(appendTerm(r.isArtificial && !isRisk ? "" : r.heading, r.sentence, r.provider, isRisk ? "why--risk" : ""));
    }
    if (artificialNote.length) rows.push(fold(KonjakuAnswer.humanMadeLabel(landform.artificial)
      + (artificialRisk && `と、${artificialRisk}`), artificialNote, "artificial"));
    storyRows = replaceRows(storyRows, rows, "prepend");
  };

  /** landCoverClass は、明治期の区分の説明 { name, gloss }。面の分類でない・説明が無いときは無し。elevation は標高の答え。読めなかったときは null */
  const renderDetails = ({ landCoverClass, elevation }) => {
    // 解説の字は出典のまま。見出しは出典の名称（画面のほかの所の字と 4 件違う）。
    const { p, present } = elevationRow(elevation), hasGloss = !!landCoverClass?.gloss;
    const contents = [...(hasGloss ? [appendTerm("", landCoverClass.gloss, "国土地理院")] : []), ...(present ? [p] : [])];
    const heading = [...(hasGloss ? [`明治期の区分「${landCoverClass.name}」の説明`] : []), ...(present ? ["この地点の標高"] : [])].join("と、");
    detailRows = replaceRows(detailRows, [...(present ? [] : [p]), ...(contents.length ? [fold(heading, contents, "details")] : [])], "append");
  };

  return { renderStory, renderDetails };
};

export { createWhySection };
globalThis.KonjakuWhySection = { createWhySection };   // globalThis から引いている側（計算の検査）のための橋
