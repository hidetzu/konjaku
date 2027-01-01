// 実描画の道具（2026-08-22。hidetzu/konjaku#187）。
// **ここは道具だけ。**ケースは問いごとの `top-*.mjs` / `peel-*.mjs` が持ち、
//   **`top.mjs` / `peel.mjs` はそれを束ねる**（2026-08-27。hidetzu/konjaku#277）。
// **走らせ方は `../render.mjs`。**ここには置かない。
// **`render.mjs` から切り出しただけ**で、中身は 1 行も変えていない
//   （変えると、切り出しの失敗と、直しの失敗が混ざって読めなくなる）。

// 実際にブラウザで描画させて、ページが機能しているかを確かめる。
//
// 静的検査（check.mjs）では捕まらない種類の壊れ方があるため必要。
// 実際、ヘッドレスで --disable-gpu を使うと WebGL が作れず MapLibre が
// 初期化に失敗し、以降のスクリプトが丸ごと止まる。それに気づかず
// 「HTTP 200 だから動いている」と誤認していた期間があった。
//
// 実行の前に: npm i --no-save playwright && npx playwright install chromium

import { readFileSync } from "node:fs";
import { deflateSync } from "node:zlib";
import { shiftPlace } from "../map-math.mjs";
// **ポートは env で変えられるようにする**（2026-08-22）。
//   同じ機械で別のワークツリーが実描画を回していると、**8099 を先に取られる。**
//   そのとき serve.js は EADDRINUSE で死ぬが、**stdio を捨てているので気づけない。**
//   ブラウザは**相手のワークツリーの画面**を開き、**黙って別のものを測る。**
//   実際に踏んだ（2026-08-22）: 相手は `main`、こちらは画面を変えた枝。
//     こちらの検査が 4 件落ち続け、**原因を自分の変更だと誤認しかけた。**
export const PORT = Number(process.env.KONJAKU_RENDER_PORT ?? 8099);
export const BASE = `http://127.0.0.1:${PORT}`;
// **v0.1.0（`public-next/`）は別の Worker。****実描画でも別のサーバに立てる**（2026-08-29）。
//   **本番と同じく、根が `/`。****同じサーバの下の階に置くと、URL の形が変わる。**
export const NEXT_PORT = PORT + 1;
export const NEXT_BASE = `http://127.0.0.1:${NEXT_PORT}`;
// 隠しディレクトリ（`.` 始まり）にしない。
//   `.artifacts/` に置いていたので actions/upload-artifact@v4 が既定で除外し、
//   **75 枚撮って 1 枚も保存されていなかった**（2026-08-15 に実測）。
export const OUT = "artifacts/render";

// 写真タイルだけを落とす。低湿地（swale）・標高・建物は生かしたまま、
// 「地表のラスタだけが1枚も届いていない」状態を作るための経路。
export const PHOTO_ROUTE = "**://cyberjapandata.gsi.go.jp/xyz/seamlessphoto/**";

// ---- 年代ごとの応答を作る道具 ----
// 「その年代のタイルは在るが、この地点は撮影範囲の外」＝真っ白なタイルを組み立てる。
// 白い画像をファイルとして置かない。fixture を置くと「画素を実際に読んで判定する」
//   という主張が、置いた画像に対する主張に化ける（CLAUDE.md の懸念そのもの）。
//   ここで組み立てて、page.route の応答にだけ使う。
export const pngOf = (size, fill, speckle = false) => {
  const stride = size * 3 + 1;                 // 1行 = フィルタ種別1バイト + RGB
  const raw = Buffer.alloc(stride * size);
  for (let y = 0; y < size; y++) raw.fill(fill, y * stride + 1, (y + 1) * stride);
  // **むらを入れる**（`speckle`）。画面は「平ら＆真っ白」を撮影範囲外と読むので、
  //   **写真のつもりの絵には、ばらつきが要る**（判定の規則は `public/infra/verify.js`）。
  if (speckle) for (let y = 0; y < size; y++)
    for (let x = (y % 3); x < size; x += 3) raw[y * stride + 1 + x * 3] = fill ^ 0x30;
  const T = (() => { const t = []; for (let n = 0; n < 256; n++) {
    let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
    return t; })();
  const crc32 = (b) => { let c = 0xffffffff;
    for (const x of b) c = T[(c ^ x) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type, "ascii"), data]);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 2;                    // 8bit / トゥルーカラー
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
};
// **「写真がある」と読まれる絵**（2026-08-22。hidetzu/konjaku#191）。
//   **画面は `mean > 250 かつ ばらつき < 1` を撮影範囲外と読む**（`public/infra/verify.js`）。
//   **白を返すと、アプリ自身がその年代を段から落とす。**
//   **実際に踏んだ（2026-08-22）**: 白で塞いだら、豊洲の帯が **9 段 → 3 段**になり、
//     **検査は落ちずに通った**（3 段の帯で「押せる」を見ていた）。
export const photoPng = (size = 256) => pngOf(size, 0x80, true);
export const eraRoute = (id) => `**://cyberjapandata.gsi.go.jp/xyz/${id}/**`;

// **地図の絵だけ差し替える**（2026-08-22。hidetzu/konjaku#191）。
//   **使ってよいのは「絵が本当に届くか」が主題でないケースだけ。**
//     **押せるか・並び・重なり・見えているか**を見るケースが対象。
//   **届くこと自体を見るケースには使わない**（使うと、その検査は何も確かめなくなる）。
//   **判定は 1 つも変えない。**減るのは外への本数だけ。
//   **fixture のファイルは置かない**（置くと「画素を読んで判定する」という主張が
//     置いた絵の話にすり替わる）。
// **実測（2026-08-22・手元）**: `--suite=top --group=search` の 9 件で、
//   **外へ出た本数 81 → 26 本（−68%）**。**絵は 55 → 0 本。**
//   **判定の材料 20 本と住所検索 6 本は、本物のまま変えていない。**
//   **時間は 58.4s → 58.7s で変わらない**（**待ちが理由で、通信ではない**）。
// 年代のキー（撮り始めの年）→ 写真のタイルの名。1 つでも抜けると、その年代の写真を、分からない物として数える
export const ERA_LAYERS = { 1936: "ort_riku10", 1945: "ort_USA10", 1961: "ort_old10", 1974: "gazo1", 1979: "gazo2", 1984: "gazo3", 1987: "gazo4" };
export const ERA_TILE_IDS = Object.values(ERA_LAYERS);
// **下地の地図**（絵であって、判定の材料ではない）。**差し替えてよい。**
export const BASEMAP_IDS = ["pale", "std", "blank", "optimal_bvmap-v1"];
// **空中写真**（`PHOTO_ROUTE` が塞ぐもの）。
export const PHOTO_ID = "seamlessphoto";
// **判定の材料**（低湿地・地形分類・標高）。**偽ると答えが変わる。差し替えない。**
//   **ここに無いものを、黙って材料に数えない**（分からないものは経路のまま出す）。
export const MATERIAL_ID_RE = /^(swale|lcmfc|experimental_l|landform|dem|relief)/;

// **外へ出た 1 本が何だったかを言う**（2026-08-22。hidetzu/konjaku#191）。
//   **「絵」の定義を 2 か所に持たない**（掟 §3）。**塞ぐ一覧と、数える物差しは同じもの。**
//   **分からないものは「その他」にしない。**経路をそのまま出して、次に分類する人へ渡す。
export const kindOfRequest = (url) => {
  let u; try { u = new URL(url); } catch { return "（?）"; }
  if (/address-search/.test(u.pathname)) return "（住所検索）";
  // `/xyz/<タイルの名前>/z/x/y.png`
  const seg = u.pathname.split("/");
  const id = seg[1] === "xyz" ? seg[2] : null;
  if (id) {
    if (id === PHOTO_ID || ERA_TILE_IDS.includes(id) || BASEMAP_IDS.includes(id)) return "（絵）";
    if (MATERIAL_ID_RE.test(id)) return "（判定の材料）";
  }
  return "（" + seg.slice(0, 4).join("/") + "）";
};

// **年代のタイルは塞がない**（2026-08-22 に踏んで直した。hidetzu/konjaku#191）。
//   **「その年代の写真があるか」は、タイルが返るかどうかで決まる**。
//   **塞ぐと、実在しない年代まで「撮影されている」ことになる。**
//   **実測（2026-08-22）**: 48 件に当てたら、**軽井沢のバッジが
//     「1974–78年から見られる（1年代）」→「1936–42年から見られる（7年代）」に化けた。**
//     **夢の島は 6年代 → 7年代。****どちらも検査は緑のまま通った**（年代数を主張していないので）。
//     **さらに「年代を動かす操作パネル」は、帯が変わって待ちが成立せず落ちた。**
//   **これは hidetzu/konjaku#199 の「白タイルで 9段→3段」と同じ事故の裏返し**（今度は増える方向）。
//   **`ERA_TILE_IDS` は、数える物差しとしてだけ使う。塞ぐ側には渡さない。**
export const stubMapPictures = async (page) => {
  const pic = (r) => r.fulfill({ status: 200, contentType: "image/png", body: photoPng() });
  // **現在の空中写真**（`LATEST`）。全国が対象なので、有無が答えになる土地が無い。
  await page.route(PHOTO_ROUTE, pic);
  // **下地の地図。**判定にも段にも出ない。
  //   **判定の材料（低湿地・地形分類）は塞がない**（偽ると答えが変わる）。
  for (const id of BASEMAP_IDS) await page.route(eraRoute(id), pic);
};

// 決まった秒を、本当に待たずに過ごす。画面の時計を ms だけ進めると、そのあいだに動くはずの物（setTimeout など）が全部動く。
//   「出ないこと」を見る所で使う。待つ長さは変わらない。頼んだものの返事は時計では進まないので、全部返るまで待つ。
//   AbortSignal.timeout も、画面の時計で進む。時計を進めた分だけ、画面が頼みに付けた上限も早く来る。
//   途中の姿の見張り（watchDrawn）が付いた画面では、進める前と、0.1 秒進めるたびに、1 回描かせる。飛ばした間は、ほとんど描かれないため。
//     見張りの無い画面では、何も足さない。
//   使う検査は、setup で watchTime を呼んでおく。
const watchFlying = (page) => {
  const flying = page.flying = new Set();
  page.on("request", (r) => flying.add(r));
  for (const end of ["requestfinished", "requestfailed"]) page.on(end, (r) => flying.delete(r));
};
export const watchTime = async (page) => { watchFlying(page); await page.clock.install(); };
// 時計を 0.1 秒ずつ進め、刻みごとに answered で返事を待つ。一度に進めると、返事のあとで仕掛けた次の時計が動かないまま終わる。
//   返事を 1 回挟むたびに、最大で 1 刻みぶん、見る長さが短くなる。
export const runInSteps = async (page, ms, answered) => {
  for (let left = ms; left > 0; left -= 100) { await page.clock.runFor(Math.min(100, left)); await answered(); }
};
//   検査が返事を止めてある要求は、isStuck（URL を見る）で除く。除かないと、刻みごとに 2 秒ずつ待つ。
export const passTime = async (page, ms, isStuck = () => false) => {
  // 返事を受けて次を頼むことがあるので、続けて 3 回、何も飛んでいないのを見る。長くても 2 秒まで
  //   作り物の返事は通信に出ないので、別に数える。使わない検査には、その口が無い
  const unanswered = async () => [...page.flying].some((r) => !isStuck(r.url())) || !!await page.countFlyingReplies?.();
  const settle = async () => {
    for (let i = 0, quiet = 0; i < 100 && quiet < 3; i++) {
      await new Promise((f) => setTimeout(f, 20));
      quiet = await unanswered() ? 0 : quiet + 1;
    }
  };
  const look = async () => { await page.lookDrawn?.(); };
  await settle();   // 返事のあとで仕掛ける時計が、全部そろってから進める
  await look();
  await runInSteps(page, ms, async () => { if (await unanswered()) await settle(); await look(); });
  await settle();
};

// 続けて 2 回押す。first・second は [x, y]。waitBetween は、1 回目のあと、2 回目を押す前に待つもの。
//   画面は、押しが持つ時刻で「続けて」を見分ける。その時刻をここで渡すので、機械が遅くても、間は gap（ミリ秒）のまま
export const pressTwice = async (page, first, second, { gap = 300, isFinger = false, waitBetween = () => {} } = {}) => {
  const input = await page.context().newCDPSession(page), start = Date.now() / 1000;
  const press = async ([x, y], timestamp) => {
    if (!isFinger) await page.mouse.move(x, y);
    for (const isDown of [true, false]) await (isFinger ? input.send("Input.dispatchTouchEvent", { type: isDown ? "touchStart" : "touchEnd", touchPoints: isDown ? [{ x, y }] : [], timestamp })
      : input.send("Input.dispatchMouseEvent", { type: isDown ? "mousePressed" : "mouseReleased", x, y, button: "left", clickCount: 1, timestamp }));
  };
  await press(first, start); await waitBetween(); await press(second, start + gap / 1000);
  await input.detach();
};

// 待つ上限（AbortSignal.timeout）を、本当に待たずに過ぎさせる。
//   setup で holdTimeouts を呼んでおき、返事を止めた要求（isStuck が真の URL）だけが残ったら、上限の合図を鳴らす。
//   ほかの返事は、遅くても切らない。画面が、決めた秒（ms）と違う上限を渡していれば、鳴らないので、検査が落ちる。
export const holdTimeouts = async (page) => {
  watchFlying(page);
  await page.addInitScript(() => {
    const timers = [];
    AbortSignal.timeout = (ms) => { const c = new AbortController(); timers.push({ ms, c }); return c.signal; };
    window.expireTimeouts = (ms) => { for (const t of timers) if (t.ms === ms) t.c.abort(new DOMException("signal timed out", "TimeoutError")); };
  });
};
export const expireTimeouts = async (page, isStuck, ms) => {
  const stuck = () => page.flying.size && [...page.flying].every((r) => isStuck(r.url()));
  for (let i = 0, quiet = 0; quiet < 3; i++) {
    must(i < 1000, "止めた返事だけが残るのを 20 秒待っても、そうならない");
    await new Promise((f) => setTimeout(f, 20));
    quiet = stuck() ? quiet + 1 : 0;
  }
  await page.evaluate((ms) => window.expireTimeouts(ms), ms);
};

// 画面の部品が import で受け取る関数を、作り物に替える。import した物は、あとから globalThis を書き替えても替わらない。
//   配る file の返事のうち、name の export だけを替える。画面の中で fakes.<name>.run に入れた物が動く。入れるまでは、本物（fakes.<name>.real）が動く。
//   通信の返事で同じ答えが作れるときは、そちらを使う。
//   setup で installFake を呼び、検査の終わりに mustUseFake で、入れた物がどれも呼ばれたことを確かめる。
//   呼ばれた数は、画面の外で数える。画面の中に置くと、読み込み直したときに消え、呼ばれていなくても通る。
const addFake = async (target, name) => {
  const calls = new Map(); (target.fakeCalls ??= {})[name] = calls;   // 入れた物ごとの番号 → 呼ばれた数
  await target.exposeFunction(`countFake_${name}`, (id, added) => { calls.set(id, (calls.get(id) ?? 0) + added); });
  await target.addInitScript((name) => {
    const count = globalThis[`countFake_${name}`]; let current = null;
    (globalThis.fakes ??= {})[name] = { get run() { return current ?? this.real; },
      set run(fake) { const id = Math.random(); count(id, 0); current = (...args) => { count(id, 1); return fake(...args); }; } };
  }, name);
};
// 配る file の返事のうち、name の export を、callFake（code に書く）に替える
const replaceExport = (target, file, name, code) => target.route(`**${file}`, async (r) => {
  const response = await r.fetch(), original = await response.text();
  await r.fulfill({ response, body: `${original.replace(new RegExp(`^(export \\{[^}]*?)\\b${name}\\b(?=[,\\s}])`, "m"), `$1callFake as ${name}`)}\n${code}\n` });
});
export const installFake = async (target, file, name) => {
  await addFake(target, name);
  await replaceExport(target, file, name, `fakes.${name}.real = ${name};
function callFake(...args) { return fakes.${name}.run(...args); }`);
};
// 入口が画面に渡す部品は、こちらで替える。部品がどのファイルへ移っても、名が同じなら届く。
//   file と name は、部品を受け取る関数。地図画面は start。入口が渡していない名なら、画面が動かずに落ちる
export const fakePart = async (target, file, name, part) => {
  await addFake(target, part);
  await replaceExport(target, file, name, `function callFake(parts) {
  if (!parts.${part}) throw new Error("入口が渡していない部品: ${part}");
  fakes.${part}.real = parts.${part};
  return ${name}({ ...parts, ${part}: (...args) => fakes.${part}.run(...args) });
}`);
};
// 画面が出しているはずの、地形と明治期の答えを聞く。部品は入口と同じに作り、タブの控えは通さない。
//   withPhotos は地図画面だけ。写真も調べ、見かたごとの状態を modes に入れる
export const askLand = (page, { lon, lat }, { withPhotos = false } = {}) => page.evaluate(async ([point, withPhotos]) => {
  const { GSI, readImage, readPixels, landforms } = Konjaku, { toLandformView, toLandCoverView } = KonjakuLandNames, port = { tilesUrl: GSI, readImage, readPixels };
  const { createAnswerLandform, createAnswerPhotoHistory, createAnswerPoint } = KonjakuAnswerPoint;
  let found;
  await createAnswerPoint({ answerLandform: createAnswerLandform({ landforms }), findLandCover: KonjakuGsiLandCover.createGsiLandCover(port).findAt,
    ...(withPhotos && { answerPhotoHistory: createAnswerPhotoHistory({ photos: KonjakuGsiPhotos.createGsiPhotos(port) }), photosAfter: "landform" }) })(point, { onUpdate: (update) => { found = update; } }).done;
  const modes = withPhotos ? Object.fromEntries(Object.entries(KonjakuModeBar.toModeStates(found.availability)).map(([mode, { state }]) => [mode, state])) : null;
  return { landform: toLandformView(found.landform), landCover: toLandCoverView(found.landCover), modes };
}, [{ lon, lat }, withPhotos]);
// 明治期の地図の 1 枚（拡大 16 の番号）を、画面が塗るときと同じ口で読む。絵の控えは、画面と同じ物
export const defineReadLandCoverTile = (page) => page.evaluate(() => {
  const { GSI, readImage, readPixels } = Konjaku, { longitude, latitude } = KonjakuGeo;
  const landCovers = KonjakuGsiLandCover.createGsiLandCover({ tilesUrl: GSI, readImage, readPixels });
  globalThis.readLandCoverTile = async (x, y) => {
    const at = (part) => ({ lon: longitude(x + part, 16), lat: latitude(y + part, 16) }), maps = [];
    await landCovers.readWithin({ northWest: at(.25), southEast: at(.75) }, { onMap: (map) => maps.push(map) });
    if (maps.length !== 1) throw new Error(`1 枚のはずが ${maps.length} 枚`);
    return maps[0];
  };
});
export const mustUseFake = async (page, name) => {
  await page.evaluate(() => {});   // 画面が知らせた数が、全部届くのを待つ
  const calls = [...page.fakeCalls[name].values()];
  must(calls.every((n) => n > 0), `作り物に替えた ${name} が、呼ばれていない（この検査が何も見ていない）: ${calls} 回`);
  return calls.length;
};

// 地形分類の返事を、2 つの区分だけの作り物にする。here から [東へ, 北へ]（m）の所が、いちばん近い境目になる。境目は、そこを通る、向きに直角な線。
const classCodes = Object.entries(JSON.parse(readFileSync(new URL("../../public/data/landform.json", import.meta.url), "utf8")).codes);
export const replyLandEdge = (page, here, [east, north], [own, beyond]) => {
  const m = Math.hypot(east, north), [e, n] = [east / m, north / m], far = 3000;
  const corner = (along, side) => shiftPlace(here.lon, here.lat, e * along - n * side, n * along + e * side);
  const areaOf = (name, from, to) => ({ type: "Feature", properties: { code: classCodes.find(([, v]) => v === name)[0] },
    geometry: { type: "Polygon", coordinates: [[[from, -far], [to, -far], [to, far], [from, far], [from, -far]].map((p) => corner(...p))] } });
  const body = JSON.stringify({ type: "FeatureCollection", features: [areaOf(own, -far, m), areaOf(beyond, m, far)] });
  return page.route(/experimental_landformclassification1/, (r) => r.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body }));
};

// どの画面も「動きを減らす」設定で開く。すべる途中に押すか、すべったことを見る検査だけ、setup でこれを呼ぶ
export const withMotion = (page) => page.emulateMedia({ reducedMotion: "no-preference" });

export function must(cond, msg) { if (!cond) throw new Error(msg); }
