// 待っている間に、まちがった所や字や絵が、いっとき出ていなかったかを見る。終わりの姿だけを待つ検査（waitUntil）は、途中を見ない。
//   描かれるたびに、選んだ要素の姿を控える。秒は待たない。控えるのは、前と替わったときだけ。
// 時計を自分で進める検査（passTime）では使わない。
import { must } from "./lib.mjs";

// 画面の中で動く。描く直前（大きさの見張りが済んだあと）の姿を控える。描かれないまま直された姿は、控えない
const recordDrawn = (parts) => {
  const next = window.fakePending?.nextFrame ?? window.requestAnimationFrame.bind(window), begin = performance.now(), since = () => Math.round(performance.now() - begin);
  let log = [], last = null, frames = 0, observer = null;
  const read = (selector) => {
    const element = document.querySelector(selector);
    if (!element?.checkVisibility({ visibilityProperty: true, opacityProperty: true })) return null;
    const { left, top, right, bottom, width, height } = element.getBoundingClientRect(), background = getComputedStyle(element).backgroundImage;
    const image = element.tagName === "IMG" ? (element.complete && element.naturalWidth ? element.currentSrc : null) : background === "none" ? null : background;
    return { left, top, right, bottom, width, height, parent: element.parentElement?.id ?? "", text: element.textContent.replace(/\s+/g, " ").trim(), image };
  };
  const record = () => {
    const seen = Object.fromEntries(Object.entries(parts).map(([name, selector]) => [name, read(selector)])), text = JSON.stringify(seen);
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
const tellMain = (name, part) => (part ? `${name} 左 ${round(part.left)}・上 ${round(part.top)}・幅 ${round(part.width)}・高さ ${round(part.height)}「${part.text.slice(0, 20)}」${part.image ? ` 絵 ${part.image.slice(-40)}` : ""}` : `${name} 出ていない`);
const tellOther = ([name, part]) => (part ? `${name} 左 ${round(part.left)}・上 ${round(part.top)}` : `${name} 出ていない`);

/** 控えのうち、許す姿でない物を、いつからいつまで出ていたかを添えて返す。先頭の要素が同じままなら、続けて 1 つにする。 */
export const findStrays = ({ log, now }, isAllowed) => {
  const strays = [];
  for (const [i, { at, seen }] of log.entries()) {
    if (isAllowed(seen)) continue;
    const [[name, part], ...others] = Object.entries(seen), main = tellMain(name, part), to = log[i + 1]?.at ?? now, previous = strays.at(-1);
    if (previous?.main === main && previous.to === at) previous.to = to;
    else strays.push({ from: at, to, main, others: others.map(tellOther).join("、") });
  }
  return strays;
};
export const tellStrays = (strays) => strays.slice(0, 3).map(({ from, to, main, others }) => `${from}〜${to} ミリ秒に ${main}${others && `（${others}）`}`).join(" ／ ") + (strays.length > 3 ? ` ／ ほか ${strays.length - 3} 回` : "");

/**
 * 呼んだときから控える。初めの姿も見るなら、画面を開く前に呼ぶ。parts は { 名: 選び方 }。先頭に、見たい要素を書く。落ちたときに、字と大きさまで言う。
 *   check(label, isAllowed) は、前の check からあとに描かれた姿を、全部 isAllowed に渡す。1 つでも許さなければ落とす。返すのは控え。
 *   isAllowed が受け取るのは { 名: { left, top, right, bottom, width, height, parent, text, image } }。出ていない要素は null。parent は、入っている箱の id。
 *   許す姿は、検査に手で書いた数で決める。正しく動く途中（まだ出ていない、など）も書く。
 *   画面を開き直すと控えは消える。開き直す前に check を呼ぶ。呼んでいなければ、次の check で落とす。ただ、呼んだときに見る要素が 1 つも無い画面（/about など）の分は、見ずに捨てる。
 */
export const watchDrawn = async (page, parts) => {
  let isLost = false;
  await page.addInitScript(recordDrawn, parts);
  await page.evaluate(recordDrawn, parts);
  let isTaken = !await page.evaluate((selectors) => selectors.some((selector) => document.querySelector(selector)), Object.values(parts));
  page.on("domcontentloaded", () => { if (!isTaken) isLost = true; isTaken = false; });
  return { check: async (label, isAllowed) => {
    must(!isLost, `${label}: 控えを見る前に、画面を開き直した`);
    const taken = await page.evaluate(() => window.takeDrawn());
    isTaken = true;
    must(taken.frames, `${label}: 1 度も描かれていない（この見張りが何も見ていない）`);
    const strays = findStrays(taken, isAllowed);
    must(!strays.length, `${label}: 途中で、違う姿が出た: ${tellStrays(strays)}`);
    return taken.log;
  } };
};
