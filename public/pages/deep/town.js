// くわしく画面の「近く」に出す、街の立体。その場所に建物の資料が在るときだけ。どこの町かは見ない。
//   マウスの在る広い画面だけ。ほかの画面では、パソコンなら見られると言うだけ。
//   押すまでは、番号の地図の下のボタンだけ。部品も街も地面も、押されてから読み、そろってから、番号の地図と入れ替わる。描けなくなったら、番号の地図に戻る。
//   立体にするのは、いまの建物だけ。どの建物が水面の上かは、言わない。
import { canReadMore } from "../../application/town/read-town-scene.js";
import { formatMessage } from "../../text/format-message.js";
import { toTownCredit, toTownHeading, toTownNotes } from "../../text/town-words.js";
import { watchTheme } from "../watch-page.js";
import { drawTownGround } from "./town-ground.js";

const MIN_REM = 36;   // 読み物がこれより狭ければ、出さない
const PIN_HEIGHT = 34;   // 「ここ」の札の高さ（m）
const textOf = (key) => formatMessage({ key }, "ja");

// 明暗が替わったら、いちばんあとに開いた街を描き直す。見張りは、ページに 1 つ
let repaintLatest = null, isWatching = false;
const keepPainted = (repaint) => {
  repaintLatest = repaint;
  if (!isWatching) watchTheme(() => repaintLatest());
  isWatching = true;
};

/** root は読み物の器。loadTownView は、立体の部品を読んで使えるようにする口。onChange は、立体が出たか、しまわれたときに呼ぶ。readTownScene は街の材料を読む口。createGroundPainter は下地の描き手を作る口で、届いていなければ null を返す */
const createTownSection = (root, { loadTownView, readTownScene, createGroundPainter, say, onChange }) => {
  const $ = (id) => root.querySelector(`#${id}`);
  const part = $("town"), frame = $("townFrame"), cover = $("townCover"), said = $("townSaid"), openButton = $("townOpen"), turnRow = $("townTurn"), waterButton = $("townWater"), notes = $("townNotes"), retryButton = $("townRetry"), from = $("townFrom"), onPc = $("townOnPc"), lead = $("nearLead");
  const moves = { townLeft: (view) => view.turn(-1), townRight: (view) => view.turn(1), townNear: (view) => view.zoom(1), townFar: (view) => view.zoom(-1), townReset: (view) => view.reset() };
  let point = null, view = null, scene = null, ground = null, isReading = false, isWaterShown = true;

  // この画面で、街の立体を出せるか
  const canShow = () => root.clientWidth >= MIN_REM * parseFloat(getComputedStyle(root.ownerDocument.documentElement).fontSize) && matchMedia("(pointer:fine)").matches;
  const drawGround = () => {
    const { color: water, backgroundColor: land } = getComputedStyle($("townPaint"));
    return drawTownGround(scene, { createPainter: createGroundPainter, colors: { water, land } });
  };
  const groundNow = () => (isWaterShown ? ground.withWater : ground.plain);
  const showCover = (text, button = "") => { cover.hidden = !text && !button; say(said, text); openButton.hidden = !button; openButton.textContent = button; };
  const showWater = () => { const hasWater = scene.meiji.maps.length > 0; waterButton.disabled = !hasWater; waterButton.setAttribute("aria-pressed", String(hasWater && isWaterShown)); };
  const closeView = () => { view?.remove(); view = null; frame.classList.remove("town__frame--open"); turnRow.hidden = retryButton.hidden = notes.hidden = from.hidden = true; };
  const showUnable = () => { closeView(); showCover(textOf("town.unable")); onChange(); };

  const showScene = () => {
    closeView();
    view = document.createElement("konjaku-town-view");
    view.setAttribute("label", textOf("town.label"));
    view.addEventListener("fail", showUnable);
    frame.append(view); frame.classList.add("town__frame--open");
    view.show({ buildings: scene.buildings, ground: groundNow(), area: scene.area, pins: [{ x: 0, y: PIN_HEIGHT, z: 0, label: textOf("town.here") }] });
    if (!view) return;   // この端末では描けず、もう片付けた
    showCover("");
    turnRow.hidden = notes.hidden = from.hidden = false; retryButton.hidden = !canReadMore(scene);
    showWater();
    notes.replaceChildren(...toTownNotes(scene).map((text) => { const line = document.createElement("span"); line.textContent = text; return line; }));
    from.replaceChildren(...toTownCredit(scene).map(({ text, href }) => {
      if (!href) return text;
      const link = document.createElement("a"); link.textContent = text; link.href = href; link.target = "_blank"; link.rel = "noopener";
      return link;
    }));
    keepPainted(async () => {
      if (!view?.isConnected) return;
      const painted = await drawGround();
      if (!view?.isConnected) return;
      ground = painted; view.setGround(groundNow()); view.recolor();
    });
    onChange();
    say(lead, formatMessage(toTownHeading(scene), "ja"));
    frame.scrollIntoView({ block: "nearest" });   // 番号の地図が消えて、立体が上へ動くので
    view.focus({ preventScroll: true });
  };

  const open = async () => {
    if (isReading) return;
    isReading = true;
    if (view) { retryButton.textContent = textOf("town.reading"); } else showCover(textOf("town.reading"));
    let isShown = false;
    try {
      const [found] = await Promise.all([readTownScene(point), loadTownView()]);
      if (root.isConnected && found.state !== "unreachable") { scene = found; ground = await drawGround(); isShown = true; }
    } catch (error) { console.warn("街を出せない:", error); }
    isReading = false; retryButton.textContent = textOf("retry.button");
    if (!root.isConnected) return;
    if (isShown) showScene(); else if (!view) showCover(textOf("error.unread.town"), textOf("retry.button"));
  };

  for (const [id, act] of Object.entries(moves)) { $(id).textContent = textOf(`town.${id.slice(4).toLowerCase()}`); $(id).addEventListener("click", () => view && act(view)); }
  waterButton.textContent = textOf("town.water");
  waterButton.addEventListener("click", () => { isWaterShown = !isWaterShown; showWater(); view?.setGround(groundNow()); });
  openButton.addEventListener("click", open); retryButton.addEventListener("click", open);

  return {
    /** いま立体が出ているときの、いちばん上の行の字。出ていなければ null。 */
    shownMessage: () => (view ? toTownHeading(scene) : null),
    /** 資料が在る場所で、開くボタンか、パソコンなら見られるという 1 行を出す。描き直しでは、開いた街をそのまま残す。 */
    render(here) {
      if (point) return;
      point = here;
      if (canShow()) { part.hidden = false; showCover("", textOf("town.open")); } else say(onPc, textOf("town.onPc"));
    },
  };
};

export { createTownSection };
