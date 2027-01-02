// 地図画面の答えの板。見出し、根拠の表、「くわしく」と「この場所を共有」を、渡された答えのとおりに描く。
//   何を読み上げるか、板の上げ下げ、ボタンをどこに置くかは、画面が持つ。
import * as KonjakuPlaceArg from "../../application/place/url.js";
import { shareUrl } from "../../application/share-url.js";
import { createButton } from "../../components/button/button.js";
import { createCard } from "../../components/card/card.js";
import { COPY } from "../../text/answer.js";
import { esc } from "../../text/escape-html.js";

const toRow = (row) => (!row ? "" : row.isMissing ? `<span class="none">${esc(row.text)}</span>` : `${row.name && `<b>${esc(row.name)}</b>`}${esc(row.text)}`);
const toStory = ({ heading, sentence, provider }) => heading
  ? `<h2>${esc(heading)}</h2><p>${esc(sentence)}<span>— ${esc(provider)}</span></p>`
  : `<p class="none">${esc(sentence)}</p>`;
// 同じ中身なら触らない
const putHtml = (el, html) => { if (el.innerHTML !== html) el.innerHTML = html; };

/**
 * @param {HTMLElement} root  板
 * @param {object} ports
 * @param {() => string | null} ports.takeShareUrl  共有を押したときに呼ぶ。送る URL が無ければ null
 * @param {(text: string) => void} ports.announce  写せたかを読み上げる
 */
const createAnswerCard = (root, { takeShareUrl, announce }) => {
  const $ = (id) => root.querySelector(`#${id}`);
  const card = createCard(root), title = $("gloss"), edge = $("edge"), story = $("story"), openButton = $("tall"), deepLink = $("deepLink");
  // 「なぜそう言える？」の表。どの取得先が、何と言ったか。広い幅だけに出す（狭い幅は「くわしく」で確かめる）
  const sources = { landform: [$("name")], landCover: [$("meiji"), $("meijiRow")], photo: [$("photo"), $("photoRow")] };
  const shareText = $("shareText"), shareLabels = { full: shareText.textContent, short: shareText.dataset.short };

  // 押したあとに何が起きたかを、必ず字で言う。共有をやめただけなら、失敗ではないので、何も言わない
  const shareButton = createButton($("share"), { textElement: shareText, async onPress() {
    const url = takeShareUrl(), said = url && { copied: COPY.done, failed: COPY.failed }[await shareUrl(url)];
    if (said) { shareButton.flash(said); announce(said); }
  } });

  return {
    /** 板を、答えから丸ごと描く。前に何が出ていたかは見ない。
     *  @param {ReturnType<typeof import("../../text/headline.js").toPlaceText>} text
     *  @param {import("../../application/land/view-place.js").PlaceView} view */
    render(text, view) {
      card.render({ label: text.label, title: text.title, text: text.text, detail: text.detail, note: text.note });
      title.classList.toggle("ans--cut", text.canTruncate);
      edge.hidden = !text.detail;
      putHtml(story, text.story.map(toStory).join(""));
      for (const [name, [cell, row]] of Object.entries(sources)) {
        putHtml(cell, toRow(text.sources[name]));
        if (row) row.hidden = !text.sources[name];
      }
      // 答えが出るまで送らせない。開いた人が何も読めない URL を配らせない。くわしくは、読めなくても出す
      shareButton.update({ isShown: view.canShare }); openButton.hidden = !view.canExpand;
      const link = view.link && KonjakuPlaceArg.placeLink(view.link);
      deepLink.hidden = !link; if (link) deepLink.href = `./deep${link}`;
    },
    /** 共有の字。3 つ並べるときは、短い字にする。 @param {boolean} isShort */
    shortenShare(isShort) { shareButton.update({ text: shareLabels[isShort ? "short" : "full"] }); },
  };
};

export { createAnswerCard };
