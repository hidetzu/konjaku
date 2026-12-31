// 決まった秒を待つ代わりに、画面を見て進む。期待した値になり、続けて 2 回同じなら進む。ならなければ、上限で落とす。
//   期待した値になっただけでは進まない。動いている途中で、たまたま通り過ぎることがある。
// 「何も起きない」を見る所には使わない。起きる前に進んでしまう。そこは、時計を進めて見る。
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

/**
 * read は、いまの値を読む（字か数か、それを並べた物）。isExpected の期待値は、検査に手で書いた数で決める。
 * gap は、見る間（ミリ秒）。limit は上限。落とすときは、label と最後の値を言う。返すのは、最後の値。
 */
export const waitUntil = async (read, isExpected, { label, gap = 50, limit = 5000 }) => {
  const start = Date.now();
  for (let last = null; ;) {
    const value = await read(), text = JSON.stringify(value), isSame = text === last, isRight = await isExpected(value);
    if (isRight && isSame) return value;
    if (Date.now() - start >= limit) throw new Error(`${label}: ${limit / 1000} 秒たっても、${isRight ? "止まらない" : "期待した値にならない"}: ${text}`);
    last = text;
    await sleep(gap);
  }
};
