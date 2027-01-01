// 保存一覧画面の「別の端末に共有」の板。開け閉めと履歴、2 つの段、合言葉とリンクのボタン、見出しの下の知らせ。
//   渡せるか、渡せないならどう言うか、どの段で何を言うかは、計算が決める。ここは、値を渡し、返りのとおりに描く。
//   控えは読まない。並べている物は、画面に聞く。狭い幅で板を重ねる動きも持たない。
//
// 環境: ブラウザ。import で読む。橋は globalThis.KonjakuSavedSheet

import * as KonjakuShareSheet from "../../application/saved/share-sheet.js";
import { copyUrl, shareUrl } from "../../application/share-url.js";
import { createButton } from "../../components/button/button.js";
import * as KonjakuAnswer from "../../text/answer.js";
import * as KonjakuSavedPhone from "../saved-phone.js";

/**
 * 画面に 1 つだけ作る。作った所から、「戻る」を聞き始める。
 * @param {object} ports
 * @param {() => object[]} ports.getPlaces  いま並べている控え。読み直さない
 * @param {() => void} ports.refresh  控えを読み直して、画面を合わせる。板を開く前と、渡す物を作る前に呼ぶ
 * @param {object} ports.sharePlaces  合言葉とリンクを作る部品
 */
const createSavedSheet = ({ getPlaces, refresh, sharePlaces }) => {
  const $ = (id) => document.getElementById(id);
  const Sheet = KonjakuShareSheet;
  const text = KonjakuAnswer.SHARE;
  const crossDev = $("crossDev"), codeEl = $("code"), codeNote = $("codeNote");
  const byCode = $("byCode"), handOut = $("handOut");
  for (const e of codeEl.querySelectorAll("[data-say]")) e.textContent = text[e.dataset.say];

  // ---- 合言葉（引換券）----
  //
  // 渡す側の端末が出して、受け取る側で打つ。本人確認ではない。荷物の引換券。
  //   サーバは、預かった字の中を読まない。
  let sheet = Sheet.createShareSheet(), timer = 0, awaitingBack = null;
  const currentContent = () => JSON.stringify(getPlaces());

  // 見出しの下の知らせは、どれもここから出す。次に何かを押すまで残る。
  //   板の下のほうを押した人にも見えるように、板の頭まで戻す。空にするときは、動かさない。
  const showNotice = (text) => { codeNote.textContent = text; if (text) codeEl.scrollTop = 0; };

  // 板の 2 つの段。知らせ（codeNote）は、どちらの段でも、見出しのすぐ下に出る。
  function updateSheet(next) {
    if (next === sheet) return;
    sheet = next;
    const isCode = sheet.step === "code";
    if (!isCode) clearInterval(timer);
    if (sheet.step === "closed") return;   // 隠れるので、中は描き直さない。次に開くときに描く
    for (const id of ["codeTitle", "codeWays"]) $(id).hidden = isCode;
    for (const id of ["codeBack", "codeBody"]) $(id).hidden = !isCode;
    showNotice(sheet.note ? text[sheet.note] : "");
  }

  // 板を出しているあいだは、履歴に 1 つ足しておく。端末の「戻る」で、板だけが閉じる。
  //   足した印（共有）が付いた所を読み込み直しても、板を出す。出さないと「戻る」が 1 回空振りする。
  const hasSheetHistory = () => !!history.state?.["共有"];
  function openSheet() {
    if (!getPlaces().length) return;
    if (!hasSheetHistory()) {
      history.scrollRestoration = "manual";   // 戻ったときに、見ていた所から動かさない
      history.pushState({ ...history.state, "共有": true }, "");
    }
    presentSheet(Sheet.showWays(sheet, getPlaces().length));
  }
  function presentSheet(next) {
    if (next === sheet) return;
    updateSheet(next);
    const isClosed = sheet.step === "closed";
    codeEl.hidden = isClosed;
    KonjakuSavedPhone.fitSheet();
    // 板へ移す。ボタンに残すと、読み上げでは板が出たことが分からない。閉じるとボタンへ戻る
    (isClosed ? crossDev : codeEl).focus({ preventScroll: true });
  }
  function closeSheet() {
    const next = Sheet.closeSheet(sheet);
    if (next === sheet) return;
    presentSheet(next);
    if (hasSheetHistory() && !awaitingBack) awaitingBack = new Promise((ok) => {
      const onReturned = () => { awaitingBack = null; ok(); };
      addEventListener("popstate", onReturned, { once: true });
      setTimeout(onReturned, 1000);   // 戻れなかったときも、次に開けるように
      history.back();
    });
  }
  addEventListener("popstate", () => {
    const hasMark = hasSheetHistory();
    presentSheet(Sheet.followHistory(sheet, { hasMark, placeCount: getPlaces().length }));
    if (!hasMark) history.scrollRestoration = "auto";
  });
  createButton(crossDev, { onPress: async () => {
    refresh();
    await awaitingBack;   // 閉じてすぐ押されたとき。戻り終える前に足すと、足した分まで戻る
    openSheet();
  } });
  createButton($("codeClose"), { onPress: closeSheet });

  function showHandoffCode() {
    // 受け取り口の住所。打ち写すものなので、scheme は出さない
    $("codeUrl").textContent = `${location.host}/take`;
    clearInterval(timer);
    timer = setInterval(drawHandoffCode, 1000);
    drawHandoffCode();
    codeEl.focus({ preventScroll: true });
  }
  function drawHandoffCode() {
    if (sheet.step !== "code") return;
    const { sheet: next, code } = Sheet.checkCode(sheet, { content: currentContent(), now: Date.now() });
    $("codeWord").textContent = code ? code.word : "";
    $("codeLeft").textContent = code ? text.remaining(code.seconds) : "";
    const hadFocusInside = document.activeElement === $("codeBack");
    updateSheet(next);
    if (!code && hadFocusInside) codeEl.focus({ preventScroll: true });
  }
  createButton($("codeBack"), { onPress: () => { updateSheet(Sheet.showWays(sheet, getPlaces().length)); byCode.focus({ preventScroll: true }); } });

  const issueButton = createButton(byCode, { textElement: $("byCodeText"), onPress: async () => {
    refresh();   // 預けるのは、いまの控え（リンクと同じ）
    const content = currentContent(), pressed = Date.now();
    const { sheet: asked, shouldIssue } = Sheet.pressIssue(sheet, { content, now: pressed, placeCount: getPlaces().length });
    updateSheet(asked);
    if (sheet.step === "code") showHandoffCode();
    if (!shouldIssue) return;
    issueButton.update({ text: text.preparing });
    const result = await sharePlaces.issueCode(getPlaces());
    issueButton.update({ text: text.byHandoffCode });
    updateSheet(Sheet.receiveIssued(sheet, result, { content, pressed }));
    if (sheet.step === "code") showHandoffCode();
  } });

  // リンクを作る。長すぎれば、わけを言って null。
  //   何件なら渡せるかは言えない（1 件あたりの長さは名前の長さで変わる）。
  //   だから「多い」とだけ言う。数を出すと、その数で必ず渡せるように読める。
  const makeLink = async () => {
    updateSheet(Sheet.startLink(sheet));
    // 渡すのは、いまの控え。知らせが届いていないこともあるので、作る直前に読み直す。
    //   読めない・1 件も無いときは渡さない（null）。何が起きたかは、合わせた画面が言う。
    refresh();
    if (!getPlaces().length) return null;
    const result = await sharePlaces.makeLink(getPlaces());
    updateSheet(Sheet.receiveLink(sheet, result));
    return result.url ?? null;
  };

  // 写したかどうかは、押した所の字で言う。共有できたときと、やめたときは、何も言わない
  const COPY_TEXTS = { copied: text.copied, failed: KonjakuAnswer.COPY.failed };
  const createLinkButton = (el, textElement, send) => {
    const button = createButton(el, { textElement, onPress: async () => {
      const url = await makeLink();
      if (!url) return;
      const said = COPY_TEXTS[await send(url)];
      if (said) button.flash(said);
    } });
  };
  createLinkButton(handOut, $("handOutText"), shareUrl);
  // 共有シートの「コピー」で貼っても開けないことがあるので、写す口を分ける
  createLinkButton($("handCopy"), $("handCopyText"), copyUrl);

  return {
    /** 板の印が付いた履歴で開いたとき、板を出す。画面を 1 度合わせてから呼ぶ。 */
    start() { if (hasSheetHistory()) openSheet(); },
    /** 控えに合わせる。1 件も無ければ閉じ、合言葉を出していれば、まだ使えるかを見直す。 */
    follow() { if (getPlaces().length) drawHandoffCode(); else closeSheet(); },
    /** 板が出ているか。出ているあいだは、画面が、見ている位置を動かさない。 */
    isOpen: () => !codeEl.hidden,
  };
};

export { createSavedSheet };
globalThis.KonjakuSavedSheet = { createSavedSheet };   // globalThis から引いている側（検査）のための橋
