// 待っている間に、まちがった所や字や絵が、いっとき出ていなかったかを見る。終わりの姿だけを待つ検査（waitUntil）は、途中を見ない。
//   描かれるたびに、終わりに確かめるのと同じ読み方で読んで控える。秒は待たない。控えるのは、前と替わったときだけ。
// 時計を自分で進める検査（passTime）でも使える。見張りを先に始め、時計はそのあとで入れ替える（watchTime）。
//   時計を入れ替えると、窓の描く合図が、画面の時計で鳴る作り物に替わる。先に始めた見張りは、本物の合図を握ったままなので、描かれるたびに控えられる。
//   あとから始めると作り物を握り、途中を見逃す。そのときは、始めずに落とす。検査があとで開く別のタブは、時計が必ず先になるので、使えない。
//   時計を飛ばしている間は、ほとんど描かれない。passTime が、100 ミリ秒進めるたびに、1 回描かせる。
//   だから、言えるのは「画面の時計で 100 ミリ秒より長く続いた姿は、読む」まで。それより短い姿は、読めないことが在る。
//   使い方。順は、見張り → 時計 → 進める → 見る。setup で時計を入れ替える検査は、見張りも setup で、その前に始める。
//     const drawn = await watchDrawn(page, { save: "#save" });
//     await watchTime(page);
//     await passTime(page, 1500); await drawn.check("1.5 秒の間", ({ save }) => save?.top === 441);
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

// 画面の中で動く。描く直前（大きさの見張りが済んだあと）の姿を控える。描かれないまま直された姿は、控えない。
//   返すのは、握った合図が作り物か（時計を先に入れ替えた画面で始めた）
export const recordDrawn = (read) => {
  const held = window.fakePending?.nextFrame, next = held ?? window.requestAnimationFrame.bind(window), begin = performance.now(), since = () => Math.round(performance.now() - begin);
  const isClockFirst = held ? window.fakePending.hasRealFrame === false : window.Date.isFake === true;
  let log = [], last = null, frames = 0, drawnCount = 0, observer = null;
  const record = () => {
    if (!document.body) return;
    const seen = read(), text = JSON.stringify(seen);
    if (text !== last) log.push({ at: since(), seen });
    last = text;
  };
  const drawn = () => { observer.disconnect(); frames++; drawnCount++; record(); };
  const tick = () => {
    observer?.disconnect(); observer = new ResizeObserver(drawn);   // 毎回作ると、画面の見張りのあとに呼ばれる
    if (document.documentElement) observer.observe(document.documentElement);
    next(tick);
  };
  next(tick);
  window.takeDrawn = async () => {
    if (!frames) for (let i = 0; i < 2; i++) await new Promise((done) => next(done));   // 前に渡してから、まだ 1 度も描かれていない
    record();   // いまの姿も渡す
    const taken = { log, frames, now: since(), isClockFirst };
    log = []; frames = 0;
    return taken;
  };
  // いま 1 回、描かせる。時計を飛ばした直後は、まだ描かれていない。描かれるまで、握った合図を待つ（5 回まで）
  window.lookDrawn = async () => {
    const before = drawnCount;
    for (let i = 0; i < 5 && (i < 2 || drawnCount === before); i++) await new Promise((done) => next(done));
    return { isDrawn: drawnCount > before, isClockFirst };
  };
  return isClockFirst;
};

const CLOCK_FIRST = "時計を入れ替えた（watchTime）あとで、見張りを始めている。描く合図が作り物になり、途中を見逃す。見張りを先に始める（あとで開く別のタブでは、使えない）";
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
 *   時計を進める検査では、watchTime より前に呼ぶ。passTime が、100 ミリ秒進めるたびに 1 回描かせるので、その間の姿も見る（page.lookDrawn）。
 *   画面を開き直すと控えは消える。開き直す前に wait か check を呼ぶ。呼んでいなければ、次に落とす。ただ、watchDrawn を呼んだときに開いていた画面の分は、見ずに捨ててよい。
 */
export const watchDrawn = async (page, what, given) => {
  const [run, value] = typeof what === "function" ? [what, given] : [readParts, what], read = `(() => (${run})(${JSON.stringify(value)}))`, start = `(${recordDrawn})(${read})`;
  let isTaken = true, isLost = false, missed = 0;
  await page.addInitScript({ content: start });
  must(!await page.evaluate(start), `見張り: ${CLOCK_FIRST}`);
  // passTime が、時計を進める刻みごとに呼ぶ。見張りの無い画面（開く前など）では、何もしない
  page.lookDrawn = async () => {
    const looked = await page.evaluate(() => window.lookDrawn?.());
    if (!looked) return;
    must(!looked.isClockFirst, `見張り: ${CLOCK_FIRST}`);
    if (!looked.isDrawn) missed++;
  };
  page.on("domcontentloaded", () => { if (!isTaken) isLost = true; isTaken = false; });
  const check = async (label, isAllowed) => {
    must(!isLost, `${label}: 控えを見る前に、画面を開き直した`);
    const taken = await page.evaluate(() => window.takeDrawn());
    isTaken = true;
    must(!taken.isClockFirst, `${label}: ${CLOCK_FIRST}`);
    must(taken.frames, `${label}: 1 度も描かれていない（この見張りが何も見ていない）`);
    must(!missed, `${label}: 時計を進める間に、描かれないままの刻みが ${missed} 回在った（その間を見ていない）`);
    const strays = findStrays(taken, isAllowed);
    must(!strays.length, `${label}: 途中で、違う姿が出た: ${tellStrays(strays)}`);
  };
  return { check, wait: async (label, isExpected, { isAllowed = isExpected } = {}) => {
    const seen = await waitUntil(() => page.evaluate(`${read}()`), isExpected, { label });
    await check(label, isAllowed);
    return seen;
  } };
};

// 画面の中で動く。押す所のいちばん上に在る物が、押しを受けるはずの物か。出ていなければ null
const readPress = ({ selector, text, at, receiver }) => {
  const target = [...document.querySelectorAll(selector)].find((element) => element.textContent.includes(text) && element.checkVisibility()), box = target?.getBoundingClientRect();
  if (!box?.width || !box.height) return { canPress: null };
  const hit = document.elementFromPoint(box.x + (at?.x ?? box.width / 2), box.y + (at?.y ?? box.height / 2));
  return { canPress: receiver ? !!hit?.closest(receiver) && !hit.closest("button,details,a") : target.contains(hit), hit: hit && `${hit.tagName} ${hit.id || (hit.getAttribute("class") ?? "")}` };
};

/** 出るまで（canPress が null）は、無くてよい。1 度出たら、ずっと押せる。 */
export const createPressRule = () => {
  let isShown = false;
  return { isShown: () => isShown, isAllowed: ({ canPress }) => { isShown ||= canPress !== null; return !isShown || canPress === true; } };
};

/**
 * 押す物が、出たときから押すときまで、ずっと押せるかを見張る。押すだけの検査は、かぶさった物が消えるのを待ってから押すので（click と waitForEnd）、途中を見ない。
 *   target は { selector, text, at, receiver }。text は含む字、at は左上からの押す所（無ければ真ん中）。receiver は、自分で押しを受けない印のとき、代わりに受ける下の物（ボタンと link は除く）。
 *   出る前に呼び、押すすぐ前に check(label) を 1 回呼ぶ。1 度出たあとに消えても落とす。そのあと、ほかの見張り（watchDrawn）を始めてよい。
 */
export const watchPress = async (page, { selector, text = "", at = null, receiver = null }) => {
  const drawn = await watchDrawn(page, readPress, { selector, text, at, receiver });
  return { check: async (label) => {
    const rule = createPressRule();
    await drawn.check(`${label}、押せない間が在った`, rule.isAllowed);
    must(rule.isShown(), `${label}: 押す物が 1 度も出ていない（この見張りが何も見ていない）`);
  } };
};
