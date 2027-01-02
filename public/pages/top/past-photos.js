// 地図画面の昔の写真。年代の帯を並べ、選んだ年代の写真を地図に敷き、届いたかを 1 行で言う。
//   どの年代を出すか、押されたあとに見かたを替えること、見出しと年代の読み上げは、画面が持つ。
import { sizeEraBar } from "../../map/map-layout.js";
import * as KonjakuPhoto from "../../map/photo.js";
import * as KonjakuEraNames from "../../text/era-names.js";
import { esc } from "../../text/escape-html.js";
import * as KonjakuWords from "../../text/words.js";

/** @typedef {{ key: string, label: string }} Era */

// 年は 2 行に割る（「1936」「–42」）。1 行だと 7 つが画面に収まらない
const toButton = ({ key, label }) => {
  const [, year = label, rest = ""] = String(label).match(/^(\d{4})(.*)$/) ?? [];
  return `<button type="button" class="era" data-era="${esc(key)}"><span class="era__y">${esc(year)}</span>${rest && `<span class="era__t">${esc(rest)}</span>`}</button>`;
};

/**
 * @param {HTMLElement} root  帯と、断りと、写真の 1 行が在る板
 * @param {object} ports
 * @param {HTMLElement} ports.map  地図の部品
 * @param {{ of: (key: string) => object }} ports.photoImages
 * @param {() => boolean} ports.isOpen  帯を出す見かたか
 * @param {() => boolean} ports.isMeiji  明治期の地図を出しているか
 * @param {() => number} ports.readTextSize
 * @param {(pressed: { key: string, era: Era | null }) => void} ports.onPress  明治期を押したら、era は null
 * @param {() => void} ports.onChange  地図に見えている写真が替わった
 * @param {(text: string) => void} ports.announce
 */
const createPastPhotos = (root, { map, photoImages, isOpen, isMeiji, readTextSize, onPress, onChange, announce }) => {
  const bar = root.querySelector("#eras"), unread = root.querySelector("#erasMiss"), note = root.querySelector("#eraNote");
  let era = null, since = 0, timer = null;   // 出している年代と、それを選んだ時刻。null は、写真を出していない
  let laidKey = null, arrival = KonjakuPhoto.NONE;   // 地図に敷いてある年代と、その届いた数

  const buttons = () => [...bar.querySelectorAll(".era")];
  const markBar = () => { const current = isMeiji() ? "meiji" : era?.key; for (const button of buttons()) button.setAttribute("aria-pressed", String(button.dataset.era === current)); };
  const clearBar = () => { unread.hidden = true; bar.hidden = true; bar.innerHTML = ""; };
  const fitBar = () => {
    if (!isOpen() || bar.hidden) return;
    const box = bar.parentElement, extra = getComputedStyle(box), count = buttons().filter((button) => button.dataset.era !== "meiji").length;
    const width = box.clientWidth - parseFloat(extra.paddingLeft) - parseFloat(extra.paddingRight) - (bar.offsetWidth - bar.clientWidth);
    const size = sizeEraBar({ width, textSize: readTextSize(), eraCount: count, hasMeiji: count < bar.children.length });
    bar.style.setProperty("--era-w", `${size.era}px`); bar.style.setProperty("--meiji-w", `${size.meiji}px`);
    const current = bar.querySelector('[aria-pressed="true"]');
    if (current) bar.scrollLeft = current.offsetLeft - (bar.clientWidth - current.offsetWidth) / 2;
  };
  // 言い方は、届いた数と、選んでからの時間で決まる。同じ字は書き直さない（地図を引くたびに呼ばれる）
  const drawNote = () => {
    onChange();
    if (!era) return;
    const text = KonjakuWords.photoSay(KonjakuPhoto.arrival(arrival, Date.now() - since));
    if (note.textContent !== text) { note.textContent = text; if (text) announce(text); }
    note.hidden = !text;
  };
  const hide = () => { map.show({ photo: null }); laidKey = null; arrival = KonjakuPhoto.NONE; };

  map.addEventListener("photo-arrive", ({ detail }) => { if (detail.key === era?.key) { arrival = detail; drawNote(); } });

  return {
    /** 出している年代。 @returns {Era | null} */
    shown: () => era,
    /** 出している写真の、届いた数。 */
    arrival: () => (era ? arrival : KonjakuPhoto.NONE),
    /** 出す年代を替える。地図と 1 行は、まだ替えない。画面が見出しと色の意味を直してから、refresh を呼ぶ。 @param {Era | null} next */
    select(next) {
      era = next; since = Date.now();
      clearTimeout(timer);
      if (era) timer = setTimeout(drawNote, KonjakuPhoto.grace);
      markBar();
      note.hidden = !era;
    },
    /** 1 行を、選んだ年代のものにする。敷いてある年代を選び直したのなら、読めなかった絵を頼み直す。 */
    refresh() { drawNote(); if (era && laidKey === era.key) map.reloadPhoto(); },

    /** 選んだ年代の写真を敷く。 */
    lay() {
      if (era && laidKey !== era.key) { laidKey = era.key; map.show({ photo: { key: laidKey, ...photoImages.of(laidKey) } }); }
      onChange();
    },
    hide,
    /** 替わった年代の写真を、地図を動かす前にしまう。残すと、前の年代の、次の所の絵まで頼む。 */
    dropOld() { if (laidKey && laidKey !== era?.key) hide(); },

    /** 帯を並べ直す。残っていて、白紙でない年代だけを、古い順に出す。
     *  @param {{ photoHistory: import("../../domain/past/photo-history.js").PhotoHistory | null, hasMeiji: boolean }} found  photoHistory は、まだ届いていなければ null */
    renderBar({ photoHistory, hasMeiji }) {
      clearBar();
      const { remaining, failedCount } = photoHistory ? KonjakuEraNames.toPhotosView(photoHistory) : { remaining: [], failedCount: 0 };
      if (!remaining.length && !hasMeiji) return;
      // 読めなかった年代は、帯に出ない。黙ると「残っていない」と読まれるので、数を言う
      const text = KonjakuWords.photo({ remaining: remaining.length, failedCount });
      unread.textContent = remaining.length || !failedCount ? text.others : text.heading;
      unread.hidden = !unread.textContent;
      bar.hidden = false;
      bar.innerHTML = [...(hasMeiji ? [{ key: "meiji", label: "明治期" }] : []), ...remaining].map(toButton).join("");
      for (const button of buttons()) button.addEventListener("click", () => {
        const key = button.dataset.era;
        onPress({ key, era: key === "meiji" ? null : remaining.find((one) => one.key === key) });
      });
      markBar(); fitBar();
    },
    clearBar, fitBar,
    /** 選べる物が 2 つ以上、帯に出ているか。 */
    hasChoices: () => !bar.hidden && bar.children.length > 1,
    /** @param {string} key */
    focus(key) { bar.querySelector(`[data-era="${key}"]`)?.focus({ preventScroll: true }); },
  };
};

export { createPastPhotos };
