// くわしく画面の「どう変わったか」。この画面の主役。
//   大きい 1 枚に、年代のボタン。幅があるときは、右に「現在」を並べて見くらべる。
//   読むのは、いま見せている絵だけ。ほかの年代は、押されてから読む。
//
//   絵の中身は読まない。「この年代に何が写っているか」はこちらでは言わない。推定を実測のように見せることになる。
//     言うのは「いつの絵か」までで、読むのは利用者。
//
// 渡された答えを描くだけで、頼まない。もう一度呼んでも、押して選んだ年代は、並びに残っていればそのまま見せる。
import * as KonjakuArrangePhotos from "../../application/land/arrange-photos.js";
import * as KonjakuAnswer from "../../text/answer.js";
import * as KonjakuEraNames from "../../text/era-names.js";
import * as KonjakuEsc from "../../text/escape-html.js";
import * as KonjakuLandNames from "../../text/land-names.js";
import * as KonjakuWords from "../../text/words.js";

/** root は読み物の器。photoImages は、写真の絵の住所を引く口。say は、読み物の節が一緒に使う道具 */
const createPhotosSection = (root, { photoImages, say }) => {
  const $ = (id) => root.querySelector(`#${id}`), { esc } = KonjakuEsc;
  const timeSec = $("timeSec"), timeLead = $("timeLead"), timeNote = $("timeNote"), timeMiss = $("timeMiss");
  const photo = $("photo"), photoThen = $("photoThen"), photoNow = $("photoNow"), photoEras = $("photoEras");
  const photoWindow = { width: 320, height: 240 };   // 切り取る広さ（タイルの px）。東京で約 620m × 460m

  let selectedKey = null;   // 押して選んだ年代。押していなければ null

  // 空中写真の見出し。数えるだけ。
  //   明治期の地図が作られていない地域（absent）と、読めなかったとき（unreachable）は、
  //     明治期を見せていない。地図は在るが、この点に区分が無い・読み取れない・線（堤防）のときは、見せている。
  function photoHeading(photos, meijiReason) {
    return KonjakuWords.photo({
      remaining: photos.remaining.length,
      failedCount: photos.failedCount,
      meiji: meijiReason !== "absent" && meijiReason !== "unreachable",
    }).heading;
  }

  // 絵を読めなかった枠の、窓の中身。
  const unreadableWindow = () => `<p class="frame__miss">${esc(KonjakuWords.UNREAD)}</p>`;

  // この地点を真ん中に置いた写真を、枠に入れ、届いたかを見る。
  //   残っていると確かめたあとでも、絵は届かないことがある。空の枠のままだと、写真があるように見える。
  //   見るのはその地点の 1 枚だけ。まわりの 3 枚は窓の外に出ることがあり、届いても絵は見えない。
  //   届くまでは「絵の無い枠」（破線）。届いたら外す。読めなかったら、枠は残して字で言う
  //     （枠ごと隠すと、残っている年代まで消える）。
  //   絵の失敗からは、404 か通信かが分からない。「無い」とは言わない。
  //   枠は使い回す。中身を替えると前の地図は外れ、その返事は、もう来ない。
  const putMap = (frame, point, photo) => {
    const map = document.createElement("konjaku-map"), win = frame.querySelector(".frame__win");
    for (const [name, value] of [["readonly", ""], ["loading", "lazy"]]) map.setAttribute(name, value);
    map.addEventListener("photo-arrive", ({ detail }) => {
      if (detail.center === "loaded") frame.classList.remove("frame--none");
      if (detail.center !== "failed") return;
      frame.classList.add("frame--unread");
      map.remove();   // いつの絵かは残す。絵が無いので、出典も一緒に外れる
      win.insertAdjacentHTML("afterbegin", unreadableWindow());
    });
    map.moveTo(point);
    map.show({ photo, span: photoWindow });
    win.prepend(map);
  };

  const render = ({ point, landCover, photoHistory }) => {
    timeSec.hidden = true;
    const a = KonjakuLandNames.toLandCoverView(landCover);
    const { pictures, first } = KonjakuArrangePhotos.arrangePhotos({ landCover, photoHistory, hasLatest: true, selectedKey });
    if (!first) return;

    const describePicture = (picture) => {
      // 面の分類のときだけ「○○ でした」と言い切る。ほかは、なぜ言えないかを字にする。
      //   線（堤防）は、描かれているとだけ言う。
      if (picture.key === "landCover") return { year: "明治期",
        explanation: a.kind === "area" ? `${a.value} でした`
          : (a.kind === "structure" && KonjakuAnswer.MEIJI_DRAWN[a.value])
            || (KonjakuAnswer.MEIJI_NONE[a.reason] ?? KonjakuAnswer.MEIJI_NONE.noClass) };
      const { label, sub } = KonjakuEraNames.findEraName(picture.key);
      return { year: label, explanation: sub || "空中写真" };
    };
    const imageOf = ({ key, tile }) => {
      if (key !== "landCover") return photoImages.of(key);
      const [, base, zoom] = tile.match(/^(.+)\/(\d+)\/\d+\/\d+\.\w+$/) ?? ["", tile, 16];   // まわりのタイルも並べるので、番号を外した元にする
      return { zoom: Number(zoom), urlAt: (z, x, y) => `${base}/${z}/${x}/${y}.png` };
    };
    const frame = pictures.map((picture) => ({ key: picture.key, photo: { key: picture.key, ...imageOf(picture) }, ...describePicture(picture) }));

    timeSec.hidden = false;
    timeLead.textContent = photoHeading(KonjakuEraNames.toPhotosView(photoHistory), a.reason);
    // 明治期の絵を出せないときは、なぜ無いかを、下に 1 行で言う。絵が無いので、ボタンは作らない。
    //   「含んでいない（404）」と「読めなかった」は別の字で言う。
    const hasLandCover = frame.some(({ key }) => key === "landCover");
    say(timeMiss, hasLandCover ? "" : KonjakuAnswer.meijiNone(a.reason, KonjakuAnswer.SOURCE.meiji));

    const toImage = (frame, k) => {
      frame.className = "frame frame--none" + (frame === photoNow ? " photo__now" : "");
      frame.innerHTML = `<div class="frame__win"><p class="frame__y">${esc(k.year)}</p></div>`
        + `<figcaption class="frame__t">${esc(k.explanation)}</figcaption>`;
      putMap(frame, point, k.photo);
    };
    const current = frame.find(({ key }) => key === "latest") ?? null;
    const select = (k) => {
      toImage(photoThen, k);
      photo.classList.toggle("photo--now", k === current);   // 幅があるとき、同じ絵を 2 枚並べない
      for (const [b, x] of buttons) b.setAttribute("aria-pressed", String(x === k));
    };
    const buttons = frame.map((k) => {
      const b = document.createElement("button");
      b.type = "button"; b.textContent = k.year;
      b.className = "photo__era" + (k === current ? " photo__era--now" : "");
      b.addEventListener("click", () => { selectedKey = k.key; select(k); });
      return [b, k];
    });
    // 選べる絵が 1 つなら、ボタンは出さない（押しても何も変わらない）
    photoEras.replaceChildren(...(frame.length > 1 ? buttons.map(([b]) => b) : []));
    photoEras.hidden = frame.length < 2;
    if (current) toImage(photoNow, current);
    select(frame[pictures.indexOf(first)]);
    // 絵の読み方は、こちらでは言わない。何が写っているかは利用者が読む
    timeNote.textContent =
      "どれも同じ場所、同じ広さです。真ん中の点が、この地点です。"
      + KonjakuAnswer.PHOTO_NOTE;
  };

  return { render };
};

export { createPhotosSection };
globalThis.KonjakuPhotosSection = { createPhotosSection };   // globalThis から引いている側（計算の検査）のための橋
