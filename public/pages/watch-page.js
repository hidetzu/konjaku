// ページ全体で起きたことを聞き、お知らせの部品へ渡す。部品は自分の外を聞かないので、お知らせを置く画面が、初めに 1 回呼ぶ。
//
// 環境: 呼ぶのは、ブラウザだけ

/** @param {{ notePointerOver: (target: Node) => void, notePageHidden: (isHidden: boolean) => void }} notice */
const watchPage = (notice) => {
  const tellHidden = () => notice.notePageHidden(document.hidden);
  document.addEventListener("pointerover", ({ target }) => notice.notePointerOver(target));
  document.addEventListener("visibilitychange", tellHidden);
  tellHidden();   // 初めから裏に在るページでは、替わった合図が来ない
};

export { watchPage };
