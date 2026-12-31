// 作り物が動いている間に気づいた、検査の書き忘れ（書いていない土地や欄を頼まれた、など）の控え。走者が持ち、検査が終わるたびに必ず見る。
//   画面は例外を受け止めて「読めない」と描けるので、画面の姿にも、画面のエラーにも頼らない。
//   作り物は、console に印つきで書く。器（context）ごとに聞くので、検査が自分で開いたタブ・器・ブラウザの分も届く。閉じたあとの画面の分も残る。
export const MARK = "作り物: ";   // 作り物の側も、同じ字を付ける。食い違うと、計算の検査が落ちる

export const createMistakes = () => {
  const all = [], takeWhere = (isWanted) => {
    const found = all.filter((one) => !one.isTold && isWanted(one));
    for (const one of found) one.isTold = true;
    return found;
  };
  return {
    /** owner は、いま流している検査。 */
    watch: (context, owner) => { context.on("console", (message) => { const text = message.text(); if (text.startsWith(MARK)) all.push({ owner, text, isTold: false }); }); },
    /** その検査の分で、まだ言っていない物。 */
    take: (owner) => [...new Set(takeWhere((one) => one.owner === owner).map(({ text }) => text))],
    /** どの検査が終わるときにも、間に合わなかった物。 */
    takeRest: () => takeWhere(() => true),
  };
};

/** 検査を落とすわけ。無ければ null。expected は、わざとまちがえる検査だけが書く、出るはずの字の一部。書いたのに出なくても、ほかの物が出ても落ちる。 */
export const judgeMistakes = (found, expected = []) => {
  const extra = found.filter((text) => !expected.some((part) => text.includes(part))), missing = expected.filter((part) => !found.some((text) => text.includes(part)));
  if (extra.length) return extra.join(" ／ ");
  return missing.length ? `わざとまちがえたのに、作り物が言わない: ${missing.join(" ／ ")}` : null;
};
