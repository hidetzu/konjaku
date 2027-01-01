// くわしく画面の「この一帯の地盤と揺れ」（J-SHIS）と、公式のハザードマップへの道。
//   微地形と揺れの見込みを、因果でつながない。別々の項目として並べるだけ。
//   低い値を「安全」と読ませない。断りは必ず添える（削らない）。
//   「無い」と「取れなかった」を分ける。
//
// 渡された答えを描くだけで、頼まない。何度呼んでも、いちばん新しい答えだけが残る。
import * as KonjakuAnswer from "../../text/answer.js";
import { toMissingText } from "../../text/error-text.js";

/** root は読み物の器。fold は、押すと開く 1 段を作る関数。描き直しても開いたままにするための名を、最後に渡す */
const createGroundSection = (root, { fold }) => {
  const $ = (id) => root.querySelector(`#${id}`);
  const groundSec = $("groundSec"), groundH = $("groundH"), groundScope = $("groundScope");
  const groundEl = $("ground"), groundFrom = $("groundFrom"), groundNote = $("groundNote");
  const groundMore = $("groundMore");

  const render = ({ point, soil, forecast }) => {
    groundSec.hidden = true;
    groundEl.innerHTML = ""; groundMore.replaceChildren();
    const W = KonjakuAnswer.GROUND;
    // どちらも無いなら、節ごと出さない（海の上がこれ）。黙るのではなく、
    //   そこはそもそも「この資料の対象範囲」ではない。
    if (soil.state === "absent" && forecast.state === "absent") return;

    groundH.textContent = W.heading;
    groundScope.textContent = W.range;
    groundSec.hidden = false;

    const appendTerm = (k, v, weak, offsetPoint = groundEl) => {
      const d = document.createElement("div"); d.className = "why__item";
      const a = document.createElement("p"); a.className = "why__k"; a.textContent = k;
      const b = document.createElement("p");
      b.className = weak ? "why__v why__none" : "why__v"; b.textContent = v;
      d.append(a, b); offsetPoint.append(d); return d;
    };

    // 揺れやすさの値は、押すと開く。読めなかった・資料が無いときは、畳まずに言う。
    if (soil.state === "ok") {
      const contents = document.createElement("div"); contents.className = "why";
      if (soil.value.microLandform) appendTerm(W.microLandform, soil.value.microLandform, false, contents);
      if (soil.value.amplification !== null) {
        const d = appendTerm(W.amplification, String(soil.value.amplification), false, contents);
        // 数字の右に、同じ行のまま目盛りを置く（行が増えない）。
        //   1.0 を基準の目印にする。目盛りの端は 3.0（J-SHIS の表層地盤で見る範囲の上）。
        //   ここで「危険／安全」の判定はしない。値をそのまま長さにするだけ。
        const tick = document.createElement("span");
        tick.className = "scale"; tick.setAttribute("aria-hidden", "true");
        tick.style.setProperty("--p", Math.max(0, Math.min(1, soil.value.amplification / 3)));
        tick.style.setProperty("--base", 1 / 3);
        d.querySelector(".why__v").append(tick);
        // 何に対する比かを、出典の定義の言葉で言う（読み方の足場）。
        const scale = document.createElement("p");
        scale.className = "scale__note"; scale.textContent = W.amplificationScale;
        d.append(scale);
      }
      if (contents.children.length) groundMore.append(fold(W.valueWithReading, [contents], "soil"));
    } else {
      appendTerm(W.microLandform, toMissingText(soil.state, "soil"), true);
    }

    if (forecast.state === "ok") {
      const d = appendTerm(W.forecast, "");
      d.querySelector(".why__v").remove();
      const ul = document.createElement("ul"); ul.className = "ground__list";
      for (const x of forecast.value) {
        const li = document.createElement("li");
        const k = document.createElement("span"); k.className = "ground__k";
        k.textContent = W.intensity(x.intensity);
        const v = document.createElement("span"); v.className = "ground__v";
        v.textContent = KonjakuAnswer.formatProbability(x.probability);
        // 4 つの値を見くらべられるようにする。長さは確率そのもの。
        //   読み上げからは外す（隣に同じ値の字がある）。
        const band = document.createElement("span");
        band.className = "ground__bar"; band.setAttribute("aria-hidden", "true");
        band.style.setProperty("--p", Math.max(0, Math.min(1, x.probability)));
        li.append(k, band, v); ul.append(li);
      }
      d.append(ul);
    } else {
      appendTerm(W.forecast, toMissingText(forecast.state, "forecast"), true);
    }

    // 値の断りと出典は、値を 1 つでも出したときだけ
    const hasValue = soil.state === "ok" || forecast.state === "ok";
    groundFrom.textContent = hasValue ? W.credit : "";
    groundNote.textContent = hasValue ? W.note : "";
    groundFrom.hidden = groundNote.hidden = !hasValue;

    // 公式のハザードマップへ渡す。洪水・津波・高潮・土砂災害は、こちらでは判定しない。
    //   この節を出すときだけ置く（押しても何も無い導線を作らない）。
    $("hazard")?.remove();
    const H = KonjakuAnswer.HAZARD;
    const a = document.createElement("a");
    a.id = "hazard"; a.className = "hazard";
    a.href = H.url(point);
    a.target = "_blank"; a.rel = "noopener";
    const k = document.createElement("span"); k.className = "hazard__k"; k.textContent = H.viewLink;
    const v = document.createElement("span"); v.className = "hazard__v"; v.textContent = H.suffix;
    a.append(k, v);
    groundSec.append(a);
  };

  return { render };
};

export { createGroundSection };
globalThis.KonjakuGroundSection = { createGroundSection };   // globalThis から引いている側（計算の検査）のための橋
