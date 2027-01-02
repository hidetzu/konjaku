// くわしく画面の「昔」の、移り変わり。この画面の主役。
//   大きい 2 枚は、昔と、いま。下の帯で、昔の 1 枚を選ぶ。明治期の地図も、昔の 1 枚。
//   帯の絵は、その年代が在るかを確かめた 1 枚から切り取るので、増えるのは、いまの 1 枚だけ。大きい絵は、選ばれてから読む。
//
//   絵の中身は読まない。「この年代に何が写っているか」はこちらでは言わない。推定を実測のように見せることになる。
//     言うのは「いつの絵か」までで、読むのは利用者。
//
// 渡された答えを描くだけで、頼まない。もう一度呼んでも、押して選んだ年代は、並びに残っていればそのまま見せる。
import { arrangePhotos } from "../../application/land/arrange-photos.js";
import { cropTile } from "../../map/map-range.js";
import * as KonjakuAnswer from "../../text/answer.js";
import { toPastJump, toPastMessage } from "../../text/deep-words.js";
import * as KonjakuEraNames from "../../text/era-names.js";
import * as KonjakuEsc from "../../text/escape-html.js";
import { formatMessage } from "../../text/format-message.js";
import * as KonjakuLandNames from "../../text/land-names.js";
import * as KonjakuWords from "../../text/words.js";

const WINDOW = { width: 320, height: 240 };   // 大きい絵に切り取る広さ（タイルの px）。東京で約 620m × 460m
const THUMB = { width: 192, height: 144 };   // 帯の絵に切り取る広さ。同じ形で、1 枚のタイルに収まる

/**
 * root は読み物の器。photoImages は、写真の絵の住所を引く口。readImage は、(住所, 取得先の名) → 絵の答えで、同じ住所は 1 回だけ読む。
 * layBase は、地図に敷く下地を返す関数。renewBase は、読めなかった下地を、次から読み直す形にする関数。meijiColors は、地図に重ねる明治期の色。say・createMap は、読み物の節が一緒に使う道具
 */
const createPhotosSection = (root, { photoImages, readImage, layBase, renewBase, meijiColors, say, createMap }) => {
  const $ = (id) => root.querySelector(`#${id}`), { esc } = KonjakuEsc, textOf = (key) => formatMessage({ key }, "ja");
  const photoThen = $("photoThen"), photoNow = $("photoNow"), photoEras = $("photoEras"), names = $("names"), namesText = $("namesText");
  let selectedKey = null;   // 押して選んだ年代。押していなければ null
  let withNames = [];   // 地名を重ねる地図。いま出ている写真

  $("changesHead").textContent = textOf("past.changes");
  const layNames = () => { for (const map of withNames) map.show({ base: names.checked ? layBase() : null }); };
  namesText.textContent = textOf("past.names");
  names.addEventListener("change", layNames);
  // 線の地図を読めないと、下地は字の無い画像に替わる。切り替えても何も出ないので、そう言って止める
  const noteBase = ({ detail: { credit, hasLabels } }) => {
    if (!credit || hasLabels || names.disabled) return;
    names.checked = false; names.disabled = true; namesText.textContent = textOf("past.namesUnread");
    Promise.resolve().then(layNames);   // 知らせは、地図が描いている途中に来る
  };

  // 絵を読めなかった枠の、窓の中身。
  const unreadableWindow = () => `<p class="frame__miss">${esc(KonjakuWords.UNREAD)}</p>`;

  // この地点を真ん中に置いた絵を、枠に入れ、届いたかを見る。
  //   残っていると確かめたあとでも、絵は届かないことがある。空の枠のままだと、写真があるように見える。
  //   見るのはその地点の 1 枚だけ。まわりの 3 枚は窓の外に出ることがあり、届いても絵は見えない。
  //   届くまでは「絵の無い枠」（破線）。届いたら外す。読めなかったら、枠は残して字で言う
  //     （枠ごと隠すと、残っている年代まで消える）。
  //   絵の失敗からは、404 か通信かが分からない。「無い」とは言わない。
  //   枠は使い回す。中身を替えると前の地図は外れ、その返事は、もう来ない。
  const fillFrame = (frame, point, { year, explanation, shown }) => {
    frame.className = "frame frame--none";
    frame.innerHTML = `<div class="frame__win"><p class="frame__y">${esc(year)}</p></div><figcaption class="frame__t">${esc(explanation)}</figcaption>`;
    const win = frame.querySelector(".frame__win"), map = createMap(point, { ...shown, span: WINDOW });
    const noteArrival = (center) => {
      if (center === "loaded") frame.classList.remove("frame--none");
      if (center !== "failed") return;
      frame.classList.add("frame--unread");
      map.remove();   // いつの絵かは残す。絵が無いので、出典も一緒に外れる
      win.insertAdjacentHTML("afterbegin", unreadableWindow());
    };
    map.addEventListener("photo-arrive", ({ detail }) => noteArrival(detail.center));
    map.addEventListener("colors-arrive", ({ detail: { state, loaded, failed } }) => {
      if (state !== "done") return;
      noteArrival(loaded ? "loaded" : "failed");
      if (loaded && failed) frame.querySelector(".frame__t").textContent = KonjakuAnswer.meijiGapNote(loaded);   // 欠けた所を、色の無い所と読ませない
    });
    map.addEventListener("base-change", noteBase);
    win.prepend(map);
    return map;
  };

  const render = ({ point, landCover, photoHistory }) => {
    const view = KonjakuLandNames.toLandCoverView(landCover), { remaining, failedCount } = KonjakuEraNames.toPhotosView(photoHistory);
    const { past, latest, choices } = arrangePhotos({ landCover, photoHistory, selectedKey });

    const describe = (key) => {
      // 面の分類のときだけ「○○ でした」と言い切る。ほかは、なぜ言えないかを字にする。
      //   線（堤防）は、描かれているとだけ言う。
      if (key === "landCover") return { year: "明治期",
        explanation: view.kind === "area" ? `${view.value} でした`
          : (view.kind === "structure" && KonjakuAnswer.MEIJI_DRAWN[view.value]) || KonjakuAnswer.MEIJI_NONE[view.reason] };
      const { label, sub } = KonjakuEraNames.findEraName(key);
      return { year: label, explanation: sub || "空中写真" };
    };
    // 明治期の色は、いまの地図に重ねる。写真には、選んであれば、いまの地名だけを重ねる
    const showIn = (frame, { key }) => fillFrame(frame, point, { ...describe(key), shown: key === "landCover" ? { base: layBase(), colors: meijiColors }
      : { photo: { key, ...photoImages.of(key) }, base: names.checked ? layBase() : null } });

    // 帯の 1 つ。絵が届かなければ、そう言う
    const createThumb = ({ key, tile }, tag) => {
      const cell = document.createElement(tag), { zoom, urlAt } = key === "landCover" ? { zoom: meijiColors.zoom } : photoImages.of(key), { x, y, left, top, spot } = cropTile(point, zoom, THUMB);
      cell.className = `photo__era${key === "landCover" ? " photo__era--colors" : ""}`; cell.dataset.key = key;
      cell.innerHTML = `<span class="photo__thumb"><canvas width="${THUMB.width}" height="${THUMB.height}"></canvas><span class="photo__spot" style="left:${spot.left}%;top:${spot.top}%"></span></span><span class="photo__year">${esc(describe(key).year)}</span>`;
      const canvas = cell.querySelector("canvas");
      readImage(tile ?? urlAt(zoom, x, y), key === "landCover" ? "landCover" : "photos").then(({ state, value }) => {
        if (state !== "ok") throw new Error(state);
        canvas.getContext("2d").drawImage(value, -left, -top);
      }).catch(() => { cell.querySelector(".photo__thumb").innerHTML = unreadableWindow(); });
      return cell;
    };
    const buttons = choices.map((picture) => {
      const button = createThumb(picture, "button");
      button.type = "button";
      button.addEventListener("click", () => { selectedKey = picture.key; select(picture); });
      return button;
    });
    const nowMap = showIn(photoNow, latest);
    const select = (picture) => {
      withNames = [nowMap];
      photoThen.hidden = !picture;
      if (picture) { const map = showIn(photoThen, picture); if (picture.key !== "landCover") withNames.push(map); } else photoThen.replaceChildren();
      for (const button of buttons) button.setAttribute("aria-pressed", String(button.dataset.key === picture.key));
    };
    photoEras.replaceChildren(...buttons, ...(buttons.length ? [createThumb(latest, "div")] : []));
    photoEras.hidden = !buttons.length;
    select(past);

    const first = toPastMessage(landCover, remaining.length);
    say($("timeLead"), first ? formatMessage(first, "ja") : "");
    $("timeNote").textContent = (past ? textOf(buttons.length ? "past.note.strip" : "past.note.pair") : "") + KonjakuAnswer.PHOTO_NOTE;
    // 明治期の絵を出せないわけと、読めない年代が在ること。絵が無いので、帯には出ない。
    //   「含んでいない（404）」「色が無い」「読めなかった」は、別の字で言う。
    say($("timeMiss"), view.kind === "none" && past?.key !== "landCover" && !choices.some(({ key }) => key === "landCover") ? KonjakuAnswer.meijiNone(view.reason, KonjakuAnswer.SOURCE.meiji) : "");
    const { heading, others } = KonjakuWords.photo({ remaining: remaining.length, failedCount });
    say($("photoMiss"), remaining.length ? others : heading);
    $("timeSec").hidden = false;
    return toPastJump(landCover, remaining.length);   // いちばん上の行の字
  };

  /** 地名を読めずに止めた切り替えを、動く形に戻し、読み直す。止めていなければ、何もしない */
  const retryNames = () => {
    if (!names.disabled) return;
    renewBase();
    names.disabled = false; names.checked = true; namesText.textContent = textOf("past.names");
    layNames();
  };
  return { render, retryNames };
};

export { createPhotosSection };
