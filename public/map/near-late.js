// 「近く」の部品を、最初の答えが出たあとに読む。画面と near-mode.js のあいだに立つ、ただ 1 か所。
//
// 部品を先に読むと、「近く」を使わない人まで、最初の答えと地図が遅くなる（遅い回線と端末で、約 0.2 秒）。
//
// 読めるまでは、選んだ場所と、「近く」が選ばれているかを覚えておき、読めたら near-mode.js へ渡す。
//   途中と、読めなかったときは「無い」と扱わない。帯の席も残す。
// 碑と散歩道を読む部品（readers）も、ここで一緒に待つ。読んだあとに 1 つずつ待つと、資料が届くのが 1 往復おそくなる。
//
// 環境: ブラウザだけ。import で読む。橋は globalThis.KonjakuNearLate

// 届かなかった物だけを頼み直す。だから、この一覧の部品どうしは、読み込んだ時点では使い合わず、呼ばれてから使う。
//   使うと、相手が届かなかったときに止まったまま「届いた」と数えられ、「調べ直す」を 2 回押すまで直らない（test/unit/late-parts-retry.test.mjs が見る）。
//   画面の HTML が先に読む部品（点の部品・answer.js など）は、読み込んだ時点で使ってよい。
import * as KonjakuStatic from "../infra/static-json.js";
import * as KonjakuAnswer from "../text/answer.js";

const PENDING = "pending", UNREACHABLE = "unreachable";

const components = [
  "./components/near-list/near-list.css", "./components/near-marks/near-marks.css", "./components/near-height/near-height.css",
  "./domain/nearby/nearby.js", "./domain/land/elevation.js", "./application/nearby/find-nearby.js", "./application/nearby/height-source.js", "./text/nearby-words.js",
  "./components/near-list/near-list.js", "./components/near-marks/near-marks.js", "./components/near-height/near-height.js", "./map/map-range.js", "./map/near-mode.js",
];

const loadStyle = (file) => new Promise((resolve, reject) => {
  const link = document.createElement("link");
  link.rel = "stylesheet"; link.href = file;
  link.onload = resolve;
  link.onerror = () => { link.remove(); reject(new Error(file)); };
  document.head.append(link);
});
// components/ の部品は、ほかの部品を import しない。残りは import し合うので、全部届いてから読む（test/unit/script-order.test.mjs が見る）
const MODULES = components.filter((file) => file.endsWith(".js"));
const needsOf = (file) => (file.startsWith("./components/") ? [file] : MODULES);

const loadComponent = (file) => (file.endsWith(".css") ? loadStyle(file) : KonjakuStatic.loadModule(file, needsOf(file)));

const completed = new Map();
function loadOne(name, load = () => loadComponent(name)) {
  if (!completed.has(name)) {
    const loading = load();
    completed.set(name, loading);
    loading.catch(() => { if (completed.get(name) === loading) completed.delete(name); });
  }
  return completed.get(name);
}

// 渡すものと返すものは、読んだあとに組む「近く」の本体と同じ。ただし readMonuments・readWalks・elevation の代わりに、次の 3 つを渡す。
// loadReadMonuments() loadReadWalks() loadElevation()   それを持つ部品を読んで作る関数。届かなければ投げ、もう 1 度呼べば頼み直す
//   標高も、使う所に来てから読まない。見ている地方が配信元へ伝わる
function create({ loadReadMonuments, loadReadWalks, loadElevation, ...provide }) {
  const { listView, changed } = provide, text = KonjakuAnswer.MAP;
  let mainPart = null, currentPlace = null, isShown = false, hasRequested = false, hasFailed = false;

  const message = () => (hasFailed ? text.monumentsUnreadable : text.loading);
  function redraw() {
    if (!isShown || !currentPlace) { listView.replaceChildren(); return; }
    const p = document.createElement("p");
    p.className = "near__said"; p.textContent = message();
    listView.replaceChildren(p);
    if (!hasFailed) return;
    const b = document.createElement("button");
    b.type = "button"; b.className = "near__again"; b.textContent = text.retry;
    b.addEventListener("click", () => {
      loadComponents(); redraw(); changed();
      listView.tabIndex = -1; listView.focus({ preventScroll: true });   // 押したものが消えるので、居場所を残す
    });
    listView.append(b);
  }

  function failure() {
    if (mainPart || hasFailed) return;
    hasFailed = true;
    redraw(); changed();
  }
  function build([monuments, walks, elevation]) {
    if (mainPart) return;
    if (!globalThis.KonjakuNearbyView) { completed.clear(); failure(); return; }   // 届いたが、動かなかった
    mainPart = globalThis.KonjakuNearbyView.create({ ...provide, readMonuments: monuments.readAll, readWalks: walks.readAll, elevation });
    if (currentPlace) mainPart.moveTo(currentPlace.point, currentPlace.findBorder);
    mainPart.show(isShown);
    mainPart.load();
    changed();
  }
  // 時間切れのあとに届いたときも、組む。
  function loadComponents() {
    hasFailed = false;
    const timer = setTimeout(failure, KonjakuStatic.TIMEOUT_MS);
    Promise.all([loadOne("readMonuments", loadReadMonuments), loadOne("readWalks", loadReadWalks), loadOne("elevation", loadElevation), ...components.map((name) => loadOne(name))])
      .then((loaded) => { clearTimeout(timer); build(loaded); }, () => { clearTimeout(timer); failure(); });
  }

  // 土地の境目の輪を、「近く」のほかの見かたと広い幅でも、「近く」と同じ印で描く。読むのは印の部品だけ。
  let ringMark = null;
  const loadRingMark = (markHost) => Promise.all(components.filter((x) => x.includes("/near-marks/")).map((name) => loadOne(name)))
    .then(() => ringMark ??= globalThis.createNearMarks(markHost, { label: "" }));

  return {
    state: () => mainPart?.state() ?? { state: hasFailed ? UNREACHABLE : PENDING },
    loadRingMark,
    marks: () => mainPart?.marks() ?? [],
    describeMark: (mark) => mainPart.describeMark(mark),
    selectRow: (id) => mainPart.selectRow(id),
    answer: () => (mainPart ? mainPart.answer() : currentPlace && message()),
    render: () => mainPart?.render(),
    redraw: () => (mainPart ? mainPart.redraw() : redraw()),
    // 最初の答えが出たあとに呼ばれる。部品も、碑と散歩道のデータも、ここから先で読む。
    load() { if (!hasRequested) { hasRequested = true; loadComponents(); } },
    isLoading: () => (mainPart ? mainPart.isLoading() : !hasFailed),
    // point が null なら、しまう
    moveTo(point, findBorder) { if (mainPart) mainPart.moveTo(point, findBorder); else { currentPlace = point && { point, findBorder }; redraw(); } },
    show(v) { if (mainPart) mainPart.show(v); else { isShown = v; redraw(); } },
  };
}

export { create, components };
globalThis.KonjakuNearLate = { create, components };   // まだ globalThis から引いている側（画面の検査）のための橋
