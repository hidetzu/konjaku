// 待っている間に、まちがった所や字や絵が、いっとき出ていなかったかを見る。終わりの姿だけを待つ検査（waitUntil）は、途中を見ない。
//   描かれるたびに、終わりに確かめるのと同じ読み方で読んで控える。秒は待たない。控えるのは、前と替わったときだけ。
// 時計を自分で進める検査（passTime）では使わない。
import { must } from "./lib.mjs";
import { waitUntil } from "./wait-until.mjs";

// 画面の中で動く。要素の一覧を渡されたときの読み方
const readParts = (parts) => {
  const read = (selector) => {
    const element = document.querySelector(selector);
    if (!element?.checkVisibility({ visibilityProperty: true, opacityProperty: true })) return null;
    const { left, top, right, bottom, width, height } = element.getBoundingClientRect(), background = getComputedStyle(element).backgroundImage;
    const image = element.tagName === "IMG" ? (element.complete && element.naturalWidth ? element.currentSrc : null) : background === "none" ? null : background;
    return { left, top, right, bottom, width, height, parent: element.parentElement?.id ?? "", text: element.textContent.replace(/\s+/g, " ").trim(), image };
  };
  return Object.fromEntries(Object.entries(parts).map(([name, selector]) => [name, read(selector)]));
};

// 画面の中で動く。描く直前（大きさの見張りが済んだあと）の姿を控える。描かれないまま直された姿は、控えない
const recordDrawn = (read) => {
  const next = window.fakePending?.nextFrame ?? window.requestAnimationFrame.bind(window), begin = performance.now(), since = () => Math.round(performance.now() - begin);
  let log = [], last = null, frames = 0, observer = null;
  const record = () => {
    if (!document.body) return;
    const seen = read(), text = JSON.stringify(seen);
    if (text !== last) log.push({ at: since(), seen });
    last = text;
  };
  const drawn = () => { observer.disconnect(); frames++; record(); };
  const tick = () => {
    observer?.disconnect(); observer = new ResizeObserver(drawn);   // 毎回作ると、画面の見張りのあとに呼ばれる
    if (document.documentElement) observer.observe(document.documentElement);
    next(tick);
  };
  next(tick);
  window.takeDrawn = async () => {
    if (!frames) for (let i = 0; i < 2; i++) await new Promise((done) => next(done));   // 前に渡してから、まだ 1 度も描かれていない
    record();   // いまの姿も渡す
    const taken = { log, frames, now: since() };
    log = []; frames = 0;
    return taken;
  };
};

const round = (value) => Math.round(value * 10) / 10;
const isPart = (value) => value === null || (typeof value === "object" && "left" in value && "text" in value);
const tellMain = (name, part) => (part ? `${name} 左 ${round(part.left)}・上 ${round(part.top)}・幅 ${round(part.width)}・高さ ${round(part.height)}「${part.text.slice(0, 20)}」${part.image ? ` 絵 ${part.image.slice(-40)}` : ""}` : `${name} 出ていない`);
const tellOther = ([name, part]) => (part ? `${name} 左 ${round(part.left)}・上 ${round(part.top)}` : `${name} 出ていない`);
// 要素の一覧なら、先頭だけくわしく言う。自分で書いた読み方なら、読んだ物をそのまま言う
const tellSeen = (seen) => {
  const [first, ...others] = Object.entries(seen);
  return isPart(first[1]) ? { main: tellMain(...first), others: others.map(tellOther).join("、") } : { main: JSON.stringify(seen), others: "" };
};

/** 控えのうち、許す姿でない物を、いつからいつまで出ていたかを添えて返す。先頭の要素が同じままなら、続けて 1 つにする。 */
export const findStrays = ({ log, now }, isAllowed) => {
  const strays = [];
  for (const [i, { at, seen }] of log.entries()) {
    if (isAllowed(seen)) continue;
    const { main, others } = tellSeen(seen), to = log[i + 1]?.at ?? now, previous = strays.at(-1);
    if (previous?.main === main && previous.to === at) previous.to = to;
    else strays.push({ from: at, to, main, others });
  }
  return strays;
};
export const tellStrays = (strays) => strays.slice(0, 3).map(({ from, to, main, others }) => `${from}〜${to} ミリ秒に ${main}${others && `（${others}）`}`).join(" ／ ") + (strays.length > 3 ? ` ／ ほか ${strays.length - 3} 回` : "");

/**
 * 呼んだときから控える。初めの姿も見るなら、画面を開く前に呼ぶ。
 *   what は、終わりに確かめるのと同じ読み方（画面の中で動く関数。外の物は使えない。要る値は given で渡す）。要素の一覧 { 名: 選び方 } でもよい。先頭に、見たい要素を書く。
 *     一覧のときに読む物は { 名: { left, top, right, bottom, width, height, parent, text, image } }。出ていない要素は null。parent は、入っている箱の id。
 *   wait(label, isExpected) は、期待した姿で止まるまで待ち、待っている間に描かれた姿も、全部同じ条件で見る。返すのは、終わりの姿。
 *     途中だけ許す物（まだ出ていない、など）が在るときは isAllowed を渡す。終わりだけ見て途中で見ない物が在れば、わけを検査に書く。
 *   check(label, isAllowed) は、途中だけを見る。終わりを別に待ったときに使う。
 *   どちらも、前に見たあとに描かれた姿を見る。1 つでも許さなければ落とす。許す姿は、検査に手で書いた数で決める。
 *   画面を開き直すと控えは消える。開き直す前に wait か check を呼ぶ。呼んでいなければ、次に落とす。ただ、watchDrawn を呼んだときに開いていた画面の分は、見ずに捨ててよい。
 */
export const watchDrawn = async (page, what, given) => {
  const [run, value] = typeof what === "function" ? [what, given] : [readParts, what], read = `(() => (${run})(${JSON.stringify(value)}))`, start = `(${recordDrawn})(${read})`;
  let isTaken = true, isLost = false;
  await page.addInitScript({ content: start });
  await page.evaluate(start);
  page.on("domcontentloaded", () => { if (!isTaken) isLost = true; isTaken = false; });
  const check = async (label, isAllowed) => {
    must(!isLost, `${label}: 控えを見る前に、画面を開き直した`);
    const taken = await page.evaluate(() => window.takeDrawn());
    isTaken = true;
    must(taken.frames, `${label}: 1 度も描かれていない（この見張りが何も見ていない）`);
    const strays = findStrays(taken, isAllowed);
    must(!strays.length, `${label}: 途中で、違う姿が出た: ${tellStrays(strays)}`);
  };
  return { check, wait: async (label, isExpected, { isAllowed = isExpected } = {}) => {
    const seen = await waitUntil(() => page.evaluate(`${read}()`), isExpected, { label });
    await check(label, isAllowed);
    return seen;
  } };
};
