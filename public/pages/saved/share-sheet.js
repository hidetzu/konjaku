// 別の端末に共有する板 <konjaku-share-sheet>。渡し方を選ぶ段と、合言葉を出す段を、1 枚で見せる。
//   どの段で何を言うか、合言葉をまだ使えるかは、計算（application/saved/share-sheet）が決める。
//   控えを読む、合言葉とリンクを作る、写す、履歴を足す・戻す、焦点を共有のボタンへ戻すのは、画面が持つ。
//   中は 2 つ。振る舞い（DOM も本物の時計も知らない）と、要素（DOM に触るのはここだけ。決めない）。
//
// 使い方: 画面の初めに defineShareSheet() を 1 回呼ぶ。中身は画面の HTML に在る物を使う。頼むのはメソッド、知らせるのはイベント
// 環境: import は、ブラウザと Node。defineShareSheet は、ブラウザだけ

import { checkCode, closeSheet, createShareSheet, followHistory, pressIssue, receiveIssued, receiveLink, showWays, startLink } from "../../application/saved/share-sheet.js";
import { FLASH_MS } from "../../components/button/button.js";
import { COPY, SHARE } from "../../text/answer.js";

/** @typedef {"code" | "send" | "copy"} SendKey  合言葉で共有、リンクを送る、リンクをコピー */

// ---- 振る舞い ----

const TICK_MS = 1000, BACK_LIMIT_MS = 1000;   // BACK_LIMIT_MS を過ぎたら、戻れなかったと見て、また開けるようにする

/**
 * @param {object} ports
 * @param {{ now: () => number, after: (ms: number, run: () => void) => any, every: (ms: number, run: () => void) => any, cancel: (timer: any) => void }} ports.clock
 * @param {object} ports.view
 * @param {(isOpen: boolean) => void} ports.view.setOpen
 * @param {(look: { step: "ways" | "code", note: string | null }) => boolean} ports.view.drawStep  返りは、焦点の在ったボタンが隠れたか
 * @param {(code: { word: string, seconds: number } | null) => void} ports.view.drawCode
 * @param {(key: SendKey, label: "preparing" | "copied" | "failed" | null) => void} ports.view.drawLabel  null なら、元の字
 * @param {(target: "sheet" | "code") => void} ports.view.focus
 * @param {(type: "open" | "close" | "press" | "historyadd" | "historyback", detail?: object) => void} ports.tell
 */
const createShareSheetBehavior = ({ clock, view, tell }) => {
  let sheet = createShareSheet(), places = [], content = "[]", asked = null;
  let isRunning = false, hasMark = false, isGoingBack = false, shouldOpen = false;   // hasMark は、いまの履歴に板の印が在るか
  let ticker = null, backTimer = null;
  const busy = new Set(), flashes = new Map();

  const change = (next) => {
    if (next === sheet) return false;
    sheet = next;
    if (sheet.step !== "code") clock.cancel(ticker);
    return sheet.step !== "closed" && view.drawStep({ step: sheet.step, note: sheet.note });   // 閉じるときは描き直さない。次に開くときに描く
  };
  const present = (next) => {
    if (next === sheet) return;
    change(next);
    const isOpen = sheet.step !== "closed";
    view.setOpen(isOpen);
    tell(isOpen ? "open" : "close");
    if (isOpen) view.focus("sheet");   // ボタンに残すと、読み上げでは板が出たことが分からない
  };

  const openNow = () => {
    if (!places.length) return;
    if (!hasMark) { hasMark = true; tell("historyadd"); }
    present(showWays(sheet, places.length));
  };
  const close = () => {
    if (sheet.step === "closed") return;
    present(closeSheet(sheet));
    if (isGoingBack) return;
    isGoingBack = true; waitForBack();
    tell("historyback");
  };
  const waitForBack = () => { if (isRunning && isGoingBack) backTimer = clock.after(BACK_LIMIT_MS, endBack); };
  const endBack = () => {
    clock.cancel(backTimer);
    isGoingBack = false;
    if (shouldOpen) { shouldOpen = false; openNow(); }
  };

  const drawCode = () => {
    if (sheet.step !== "code") return;
    const { sheet: next, code } = checkCode(sheet, { content, now: clock.now() });
    view.drawCode(code);
    if (change(next)) view.focus("sheet");
  };
  const startTicker = () => { clock.cancel(ticker); if (isRunning && sheet.step === "code") ticker = clock.every(TICK_MS, drawCode); };
  const showCode = () => { if (sheet.step !== "code") return; startTicker(); drawCode(); view.focus("sheet"); };

  const endFlash = (key) => { clock.cancel(flashes.get(key)); if (flashes.delete(key)) view.drawLabel(key, null); };

  return {
    setPlaces(next) {
      places = next; content = JSON.stringify(next);
      if (places.length) drawCode(); else close();
    },
    open() { if (isGoingBack) shouldOpen = true; else openNow(); },   // 戻り終える前に足すと、足した分まで戻る
    isOpen: () => sheet.step !== "closed",
    noteHistory(next) {
      hasMark = next;
      present(followHistory(sheet, { hasMark, placeCount: places.length }));
      endBack();
    },
    /** @param {SendKey | "close" | "back"} key */
    press(key) {
      if (key === "close") { close(); return; }
      if (key === "back") { change(showWays(sheet, places.length)); view.focus("code"); return; }
      if (busy.has(key)) return;
      busy.add(key);
      if (key !== "code") change(startLink(sheet));
      tell("press", { key });
    },
    askCode() {
      const pressed = clock.now(), { sheet: next, shouldIssue } = pressIssue(sheet, { content, now: pressed, placeCount: places.length });
      change(next); showCode();
      if (shouldIssue) { asked = { content, pressed }; view.drawLabel("code", "preparing"); }
      return shouldIssue;
    },
    receiveCode(result) { view.drawLabel("code", null); change(receiveIssued(sheet, result, asked)); showCode(); },
    receiveLink(result) { change(receiveLink(sheet, result)); },
    finish(key, said) {
      busy.delete(key);
      if (!isRunning || (said !== "copied" && said !== "failed")) return;
      endFlash(key);
      view.drawLabel(key, said);
      flashes.set(key, clock.after(FLASH_MS, () => endFlash(key)));
    },
    /** 画面に付いた。付け直したときは、続きから。 */
    start() { isRunning = true; startTicker(); drawCode(); waitForBack(); },
    /** 画面から外れた。段も、出した合言葉も、待っている返事も持ったまま、時計を止める。 */
    stop() {
      isRunning = false;
      clock.cancel(ticker); clock.cancel(backTimer);
      for (const key of [...flashes.keys()]) endFlash(key);
    },
  };
};

// ---- 要素 ----

const TAG = "konjaku-share-sheet";
const browserClock = { now: () => Date.now(), after: (ms, run) => setTimeout(run, ms), every: (ms, run) => setInterval(run, ms), cancel: (timer) => clearTimeout(timer) };
const KEYS = { codeClose: "close", codeBack: "back", byCode: "code", handOut: "send", handCopy: "copy" };
const LABEL_IDS = { code: "byCodeText", send: "handOutText", copy: "handCopyText" }, LABELS = { preparing: SHARE.preparing, copied: SHARE.copied, failed: COPY.failed };

/**
 * 要素を登録する。2 回呼んでもよい。
 * イベントは、どれも親へは上がらない:
 *   press        渡し方のボタンを押した。detail は { key }。終わったら、画面が finish(key) を呼ぶ。呼ぶまで、同じボタンの次の押しは知らせない
 *   open・close  板が出た、閉じた。閉じたとき、焦点をどこへ戻すかは、画面が決める
 *   historyadd   履歴に、板の印を付けて 1 つ足してほしい
 *   historyback  足した分を、1 つ戻してほしい。戻ったら noteHistory で渡す
 */
const defineShareSheet = () => {
  if (customElements.get(TAG)) return;
  customElements.define(TAG, class extends HTMLElement {
    #listening = null;
    #isFilled = false;
    #find = (id) => this.querySelector(`#${id}`);
    #behavior = createShareSheetBehavior({ clock: browserClock, tell: (type, detail) => this.dispatchEvent(new CustomEvent(type, { detail })),
      view: {
        setOpen: (isOpen) => { this.hidden = !isOpen; },
        drawStep: (look) => this.#drawStep(look),
        drawCode: (code) => {
          this.#find("codeWord").textContent = code ? code.word : "";
          this.#find("codeLeft").textContent = code ? SHARE.remaining(code.seconds) : "";
        },
        drawLabel: (key, label) => {
          const el = this.#find(LABEL_IDS[key]), { dataset } = el.closest("button");
          el.textContent = label ? LABELS[label] : SHARE[el.dataset.say];
          if (label === "preparing") dataset.busy = ""; else delete dataset.busy;   // 待っている見た目
        },
        focus: (target) => (target === "sheet" ? this : this.#find("byCode")).focus({ preventScroll: true }),
      } });

    constructor() {
      super();
      const internals = this.attachInternals?.();
      if (internals) internals.role = "region";   // 名の在る section と同じに読み上げる。重ねるときは、画面が付ける role が勝つ
    }
    connectedCallback() {
      if (!this.#isFilled) for (const el of this.querySelectorAll("[data-say]")) el.textContent = SHARE[el.dataset.say];
      this.#isFilled = true;
      this.#listening = new AbortController();
      this.addEventListener("click", ({ target }) => { const key = KEYS[target.closest("button")?.id]; if (key) this.#behavior.press(key); }, { signal: this.#listening.signal });
      this.#behavior.start();
    }
    disconnectedCallback() { this.#listening.abort(); this.#behavior.stop(); }

    /** いま並べている控え。替わるたびに渡す。1 件も無ければ閉じ、合言葉を出していれば、まだ使えるかを見直す。 @param {object[]} places */
    setPlaces(places) { this.#behavior.setPlaces(places); }
    /** 受け取る側で開く住所。打ち写すものなので、https は付けない。 @param {string} address */
    setAddress(address) { this.#find("codeUrl").textContent = address; }
    /** 板を出す。渡す物が無ければ、出さない。 */
    open() { this.#behavior.open(); }
    get isOpen() { return this.#behavior.isOpen(); }
    /** いまの履歴に、板の印が在るか。行き来したときと、初めに、画面が渡す。 @param {boolean} hasMark */
    noteHistory(hasMark) { this.#behavior.noteHistory(hasMark); }
    /** 合言葉を頼んでよいか。まだ使える物が在れば、それを出して false。控えを渡し直してから呼ぶ。 @returns {boolean} */
    askCode() { return this.#behavior.askCode(); }
    /** @param {import("../../application/saved/share-places.js").CodeResult} result */
    receiveCode(result) { this.#behavior.receiveCode(result); }
    /** @param {import("../../application/saved/share-places.js").LinkResult} result */
    receiveLink(result) { this.#behavior.receiveLink(result); }
    /** 押されて始めたことが終わった。うまくいかなかったときも呼ぶ。 @param {SendKey} key @param {string} [said]  copied か failed なら、押した所の字で少しの間だけ言う */
    finish(key, said) { this.#behavior.finish(key, said); }

    #drawStep({ step, note }) {
      const isCode = step === "code", isBackFocused = document.activeElement === this.#find("codeBack");
      for (const id of ["codeTitle", "codeWays"]) this.#find(id).hidden = isCode;
      for (const id of ["codeBack", "codeBody"]) this.#find(id).hidden = !isCode;
      this.#find("codeNote").textContent = note ? SHARE[note] : "";
      if (note) this.scrollTop = 0;   // 板の下のほうを押した人にも、知らせが見えるように
      return isBackFocused && !isCode;
    }
  });
};

export { createShareSheetBehavior, defineShareSheet };
