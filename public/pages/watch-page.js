// ページ全体で起きたことを聞き、部品へ渡す。部品は自分の外を聞かないので、部品を置く画面が、初めに 1 回呼ぶ。
//
// 環境: 呼ぶのは、ブラウザだけ

/** @param {{ notePointerOver: (target: Node) => void, notePageHidden: (isHidden: boolean) => void }} notice */
const watchPage = (notice) => {
  const tellHidden = () => notice.notePageHidden(document.hidden);
  document.addEventListener("pointerover", ({ target }) => notice.notePointerOver(target));
  document.addEventListener("visibilitychange", tellHidden);
  tellHidden();   // 初めから裏に在るページでは、替わった合図が来ない
};

/** 画面の明暗が替わったかもしれないときに知らせる。替えるのは、端末の設定と、ヘッダーの切り替え。初めの明暗は、知らせない。
 *  @param {() => void} changed */
const watchTheme = (changed) => {
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", changed);
  new MutationObserver(changed).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
};

/** 共有の板を出しているあいだ、履歴に 1 つ足しておく。端末の「戻る」で、板だけが閉じる。控えを 1 度渡してから呼ぶ。
 *    印の付いた所を読み込み直しても、板を出す。出さないと「戻る」が 1 回空振りする。
 *  @param {EventTarget & { noteHistory: (hasMark: boolean) => void }} sheet */
const watchSheetHistory = (sheet) => {
  const hasMark = () => !!history.state?.["共有"];
  sheet.addEventListener("historyadd", () => {
    history.scrollRestoration = "manual";   // 戻ったときに、見ていた所から動かさない
    history.pushState({ ...history.state, "共有": true }, "");
  });
  sheet.addEventListener("historyback", () => history.back());
  addEventListener("popstate", () => {
    if (!hasMark()) history.scrollRestoration = "auto";   // 渡すより先に。渡すと、待っていた板が出て、また足すことがある
    sheet.noteHistory(hasMark());
  });
  if (hasMark()) sheet.noteHistory(true);
};

export { watchPage, watchTheme, watchSheetHistory };
