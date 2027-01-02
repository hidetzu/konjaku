// 画面の検査の手。地図画面の段・席・印を動かし、選んだ場所を読む。
import { must } from "./lib.mjs";
import { placeAt } from "../map-math.mjs";
import { waitFor, waitAnswer } from "./lib-page.mjs";

// 狭い幅の地図は「地図だけ」で始まる。真ん中の印を押すと、答えの板が出る。
//   押す場所は、画面に出ている印から取る（利用者と同じ手順）。上がっていれば何もしない。
export const raise = async (page) => {
  if (!await page.evaluate(() => document.getElementById("app")?.dataset.tall === "map"
    && getComputedStyle(document.getElementById("modes")).position === "fixed")) return false;   // 広い幅では、見かたは板の頭に在る
  const b = await page.locator(".me").boundingBox();
  await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
  await page.waitForFunction(() => document.getElementById("app").dataset.tall === "hint", null, { timeout: 5000 })
    .catch(() => { throw new Error("真ん中の印を押しても、答えの板が出ない"); });
  return true;
};
// 年代の帯の、写真の年代
export const PHOTO_ERA = "#eras .era:not([data-era=meiji])";
// 見かたの席を押す（狭い幅は下の帯、広い幅は板の頭）。席が外れた直後の 0.3 秒は押しを受けないと決めてあるので、受けるまで押し直す。
//   明治期と写真は、「昔」を押してから、年代の帯で選ぶ。写真は、選んだ年代が在ればその年代、無ければいちばん古い年代
export const pressSeat = async (page, m, name) => {
  if (m === "meiji" || m === "photo") {
    await pressSeat(page, "past", "昔");
    const readSubmode = () => page.evaluate(() => document.getElementById("app").dataset.submode);
    if (await readSubmode() !== m) await page.locator(m === "meiji" ? "#eras .era[data-era=meiji]" : PHOTO_ERA).first().click();
    must(await readSubmode() === m, `「${name}」を押しても、選ばれない`);
    return;
  }
  const slot = page.locator(`.tabs__item[data-mode="${m}"]`);
  for (let i = 0; i < 20 && await slot.getAttribute("aria-pressed") !== "true"; i++) { if (i) await page.waitForTimeout(100); await slot.click(); }
  must(await slot.getAttribute("aria-pressed") === "true", `「${name}」を押しても、選ばれない`);
};
// 見かたを替える途中で、選ばれていてよい物。明治期と写真は、「昔」で前に選んだ方を通ることがある
export const modesOnWay = (from, to) => (to === "meiji" || to === "photo" ? [from, "meiji", "photo"] : [from, to]);
// 狭い幅の「保存」の場所と、重なっている物
//   画面の中で動く。終わりに確かめるときも、途中の見張りも、これで読む
export const lookSave = () => {
  const box = (e) => (e?.checkVisibility({ visibilityProperty: true }) && e.getBoundingClientRect().height ? e.getBoundingClientRect() : null);
  const save = document.getElementById("save"), s = box(save);
  const modes = [...document.querySelectorAll("#modes [data-mode]")].filter((b) => b.checkVisibility()).map((b) => b.dataset.mode).join(), mode = document.getElementById("app")?.dataset.submode ?? document.querySelector('#modes [data-mode][aria-pressed="true"]')?.dataset.mode;
  if (!s) return { isFloating: false, hits: [], visible: 0, isPressable: false, modes, mode };
  const tabs = document.getElementById("modes").getBoundingClientRect(), isFloating = save.parentElement.id === "bottom", card = isFloating ? null : box(document.getElementById("card"));
  const others = { "出典": ".attrib__box", "色の意味": "#legend", "高さの説明": "#heightKey > *", "印": ".me", "札": ".me-label", "案内": "#say", "一行": "#did", "くわしく": "#deepLink", "説明": ":is(.stack, .act__row) > #tall", "検索": "#bar", "名乗り": ".brand", ...(isFloating && { "答え": "#card" }) };
  const hits = Object.entries(others).filter(([, q]) => { const r = box(document.querySelector(q)); return r && r.left < s.right - .5 && r.right > s.left + .5 && r.top < s.bottom - .5 && r.bottom > s.top + .5; }).map(([name]) => name);
  const top = Math.max(s.top, card?.top ?? 0), bottom = Math.min(s.bottom, card?.bottom ?? Infinity, tabs.top);
  // 保存の真下に来る、出典の札と色の意味の、いちばん上
  const below = Math.max(...["#attribText", "#legend"].map((q) => box(document.querySelector(q))).map((r) => (r && r.right > s.left ? tabs.top - r.top : 0)));
  const sheet = document.getElementById("card").getBoundingClientRect(), edge = tabs.top - document.getElementById("attrib").getBoundingClientRect().top;
  return { below, edge, cardFoot: tabs.top - sheet.bottom, modes, mode, pressed: save.getAttribute("aria-pressed"),
    isFloating, bottom: Math.round((tabs.top - s.bottom) * 10) / 10, right: Math.round((innerWidth - s.right) * 10) / 10, width: s.width, height: s.height, hits, visible: Math.round(bottom - top),
    isPressable: bottom > top && save.contains(document.elementFromPoint((s.left + s.right) / 2, (top + bottom) / 2)) };
};
export const readSave = (page) => page.evaluate(lookSave);
const isNear = (a, b) => Math.abs(a - b) < .2;
// 狭い幅の「保存」の正しい姿。どこに在っても、24px より多く見えて、押せて、何とも重ならない。答えの板は、下のボタンのすぐ上に在る
const isSaveUsable = (r) => r.isPressable && r.visible >= 24 && !r.hits.length && isNear(r.cardFoot, 0);
// 地図の上: 右の端（right）と、下のボタンから 114px。size は、丸の大きさ。字の大きさで替わる
//   canRise は、出典か色の意味が 114px に届いて、そのすぐ上（4px）へ逃げてよい場面だけで渡す。渡さなければ、114px から動いたら落とす
export const isSaveFloating = ({ size = 56, right = 12, canRise = false } = {}) => (r) => r.isFloating && isSaveUsable(r) && r.width === size && r.height === size && r.right === right
  && isNear(r.bottom, canRise && r.below > 114 ? Math.max(r.below, r.edge) + 4 : 114);
// 途中の見張りに渡す。初めて出るまでは、まだ無くてよい（isYet）。1 度出たあとに消えたら落とす。前の姿を覚えるので、1 回の check に 1 つ作る
export const onceShown = (isRight, isYet) => {
  let isShown = false;
  return (r) => { isShown ||= !isYet(r); return !isShown || isRight(r); };
};
// 開いてから、「保存」がまだ出ていないあいだは、よい
export const orHidden = (isRight) => onceShown(isRight, (r) => r.width === undefined);
// 「土地」を選んだときだけ、地図に色が付く。
export const toFormation = async (page) => {
  await pressSeat(page, "land", "土地");
};

// **地図を、指で動かす**（2026-12-29）。
//
// **前の検査は、どれもマウスで引いていた。****マウスでは最後まで付いてくるので、気づけなかった。**
//   **実測（2026-12-29・手元・375×667）**: 指で横へ 200px 引くと、**20px で止まり、
//     `pointercancel` が来て、地図だけ動いて答えは前の場所のまま**だった。
//
// **指は CDP の `Input.dispatchTouchEvent` で送る。****`PointerEvent` を自分で作らない。**
//   作ったものはブラウザの送りの判断を通らないので、**直す前でも 200px 動いてしまう**（実測）。
//   `Input.synthesizeScrollGesture` も同じで、直す前でも取り上げられなかった（実測）。
// **実機の代わりにはならない。**

// 土地の色を塗った絵。塗らない見かたでは、層ごと無い
export const PAINTED = '[data-layer="paint"] canvas';

// 地図の上に描かれた物の上下。選び方を、下に在るはずの順に渡す。1 つでも、無いか、順が違えば false
//   DOM の並びでなく、ブラウザが描いた順を、いちばん上のはずの物の真ん中で読む。層は押しを受けないので、読むあいだだけ受けるようにする。画面の中で動き、外の物は使わない
export const isStacked = (fromBottom) => {
  const mark = document.querySelector(fromBottom.at(-1)).getBoundingClientRect(), sheet = new window.CSSStyleSheet(), before = [...document.adoptedStyleSheets];   // 写しを取る。元の並びは、足すと一緒に替わり、戻せない
  sheet.replaceSync("#map *{pointer-events:auto!important}");
  document.adoptedStyleSheets = [...before, sheet];
  const fromTop = document.elementsFromPoint(mark.left + mark.width / 2, mark.top + mark.height / 2);
  document.adoptedStyleSheets = before;
  const depths = fromBottom.map((selector) => fromTop.findIndex((e) => e.closest(selector)));
  return depths.every((depth, i) => depth >= 0 && (i === 0 || depth < depths[i - 1]));
};
// **「ここ」の印の下に、地図のどこが在るか。****敷いてあるタイルの位置から読む**
//   （製品の変数を覗かない。目に見えているものと、渡す座標を突き合わせる）。
// 押した所へすべっているあいだは、着くまで待つ
export const landed = (page) => waitFor(page, () => !document.querySelector("#map [data-sliding]"), "すべり終わり");
export const belowMark = async (page) => { await landed(page); const { px, py, z, T } = await page.evaluate(() => {
  // ベクトルの 1 枚は 512px、画像の 1 枚は 256px
  const img = document.querySelector('[data-layer="base"] :is([data-tile], img)'), T = img.dataset.tile ? 512 : 256;
  const [z, x, y] = (img.dataset.tile ?? img.src.match(/\d+\/\d+\/\d+(?=\.png)/)[0]).split("/").map(Number);
  const image = img.getBoundingClientRect(), mark = document.querySelector("#map .me").getBoundingClientRect();
  const px = x * T + (mark.left + mark.width / 2 - image.left), py = y * T + (mark.top + mark.height / 2 - image.top);
  return { px, py, z, T };
}), [lon, lat] = placeAt(px / T, py / T, z); return { px, py, z, T, lon, lat }; };
// **答えの場所。****深掘りの行き先に入っている座標**（保存と「この場所を共有」も同じものを使う）。
export const answerPlace = (page) => page.evaluate(() => {
  const [lat, lon] = new URL(document.getElementById("deepLink").href).searchParams.get("ll").split(",").map(Number);
  return { lat, lon };
});
// 1px は約 0.00002 度。**半端な px の丸めは許し、数 px のずれは落とす**
export const isSamePlace = (a, b) => Math.abs(a.lat - b.lat) < 0.00004 && Math.abs(a.lon - b.lon) < 0.00004;
export const answerCatchesUp = async (page) => {
  const now = await belowMark(page);
  await page.waitForFunction(({ lat, lon }) => {
    const [a, b] = new URL(document.getElementById("deepLink").href).searchParams.get("ll").split(",").map(Number);
    return Math.abs(a - lat) < 0.00004 && Math.abs(b - lon) < 0.00004;
  }, now, { timeout: 15000 }).catch(() => {});
  const point = await belowMark(page), answerTexts = await answerPlace(page);
  must(isSamePlace(point, answerTexts), `地図の真ん中と、答えの場所が違う（地図 ${point.lat.toFixed(5)},${point.lon.toFixed(5)}`
    + ` ／ 答え ${answerTexts.lat},${answerTexts.lon}）`);
  return point;
};

// **選んだ場所が、タブの中で残る**（2026-12-29）。
//   **前は、一覧から戻る・読み直す・読み物から戻る、のどれでも豊洲（かリンクの場所）へ戻っていた。**
export const remembered = "konjaku-place-v1";
export const chooseOnMap = async (page) => {
  await waitAnswer(page);
  await page.mouse.move(280, 220); await page.mouse.down();
  await page.mouse.move(130, 170, { steps: 6 }); await page.mouse.up();
  return answerCatchesUp(page);
};
export const reopen = async (page, operation) => {
  await operation();
  await waitFor(page, () => !!document.getElementById("deepLink") && !document.getElementById("share").hidden, "判定");
  return answerCatchesUp(page);
};
export const sourceLabel = (page) => page.evaluate(() =>
  Object.keys(KonjakuAnswer.WHERE).find((k) => KonjakuAnswer.WHERE[k] === document.getElementById("kickText").textContent));

// ---- 狭い幅の地図: 地図だけ → 答えの段 → くわしい説明・下の帯 ----
export const mapState = (page) => page.evaluate(() => {
  const show = (id) => !!document.getElementById(id)?.checkVisibility(), a = document.getElementById("app").dataset;
  return { heightMode: a.tall, viewLink: a.submode ?? a.mode, sheet: show("card"), save: show("save"), isContinuing: show("deepLink"), legend: show("legend"),
    oneLine: show("say") ? document.getElementById("say").textContent : "", announcement: document.getElementById("voice").textContent,
    slot: [...document.querySelectorAll("#modes .tabs__item")].filter((b) => b.checkVisibility()).map((b) => b.dataset.mode).join() };
});
export const toPhoto = async (page) => {
  await pressSeat(page, "photo", "写真");
  await page.locator("#eras .era[aria-pressed='true']").first().waitFor({ state: "visible" });
};
// 写真をやめて、地図に戻す。
export const leavePhoto = (page) => pressSeat(page, "map", "地図");
