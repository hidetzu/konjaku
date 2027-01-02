// 静的に配っているものを取る、ただ 1 つの口。返事を待つ上限の秒も、ここだけが持つ。
//
// 口を 1 つにするのは、「取れなかった」を「無い」に化けさせる経路が、口の数だけ増えるから。
//
// DOM も地図も持たない。fetch は呼ぶ側が渡せるので、検査がブラウザ抜きで回せる。

// 外への口と同じ 8 秒にする。別の値にする根拠が、測れていない。
//   速い回線では 1 秒もかからないが、遅い回線でどこまで伸びるかは測っていない。
//   測っていない値で短く切ると、読めるはずのものを「読めなかった」にする。
const TIMEOUT_MS = 8000;

// 合言葉の預け入れと受け取りだけは長くする。
//   人が打って待っている 1 回で、切れると押し直しになる。荷物は最大 2 万字で、1 秒に 1,000 字しか
//   進まない回線でも届く。合言葉は 5 分使えるので、待ちきれなくても、使えるうちに押し直せる。
//   速さは測っていない。
const HANDOFF_CODE_TIMEOUT_MS = 20000;

// 返す形は 2 つだけ。
//   { state: "ok", data }               読めた
//   { state: "unreachable", why, status } 読めなかった
//
// 「無い」は返さない。
//   配っていないものを取りに行くのは、こちらの不具合であって、利用者に「無い」と言ってよいことではない。
//   何が無いかの判断は、呼ぶ側が、読めた中身を見て決める。
async function fetchFile(path, opt) {
  const f = opt?.fetch ?? globalThis.fetch;
  if (typeof f !== "function") return { state: "unreachable", why: "取りに行けない" };
  let r;
  try {
    // 開いている画面の URL には、選んだ場所が入る。データを頼むときに、それを載せない
    r = await f(path, { referrerPolicy: "no-referrer", signal: AbortSignal.timeout(opt?.timeoutMs ?? TIMEOUT_MS) });
  } catch (e) {
    // 時間切れも、つながらないのも、ここへ来る。どちらも「読めなかった」
    return { state: "unreachable", why: e?.name === "TimeoutError" ? "時間切れ" : "つながらない" };
  }
  if (!r.ok) return { state: "unreachable", why: String(r.status), status: r.status };
  try { return { state: "ok", data: await r.json() }; }
  catch { return { state: "unreachable", why: "読めない形" }; }
}

// 画面が動き出したあとで、module を読む。要る物が全部届いたのを確かめてから import する。
// import は、1 度届かないと、それを覚えて、同じ住所を頼み直さない（Chromium・Firefox・WebKit で確かめた）。
//   その module が import する先でも、<script type="module"> や preload でも同じ。覚えられると、人が「もう一度」を押しても、画面を開き直すまで戻らない。
//   fetch は覚えないので、届かなければここで止まり、次に呼ばれたときに頼み直せる。頼み直しは、端末の控えを使わない（控えが壊れていても、取り直せる）。
// 返すのは、読んだ module（export した物）
// file   読む module（画面から見た「./」の道筋）
// needs  file と、file から import でたどる物のうち、まだ読んでいない物
// 上限は長くする。呼ぶ側が 8 秒で断りを出したあとに届いた物も使うため。付けないと、途切れた頼みを「もう一度」が待ち続ける。60 秒は測った値ではない
const MODULE_TIMEOUT_MS = 60000;
const arrived = new Map(), failed = new Set();
const waitForArrival = (file) => {
  if (!arrived.has(file)) arrived.set(file, (async () => {
    try {
      const response = await fetch(file, { referrerPolicy: "no-referrer", signal: AbortSignal.timeout(MODULE_TIMEOUT_MS), cache: failed.has(file) ? "reload" : "default" });
      if (!response.ok) throw new Error(`${file} ${response.status}`);
      await response.arrayBuffer();
    } catch (error) { arrived.delete(file); failed.add(file); throw error; }
  })());
  return arrived.get(file);
};
const loadModule = async (file, needs) => {
  await Promise.all(needs.map(waitForArrival));
  return import(new URL(file, document.baseURI).href);
};

// 資料を読む部品を、画面が動き出したあとで読んで作る関数を返す。画面の入口が、読む部品の住所を画面に持たせずに渡すため。
//   返した関数は、部品が届かなければ投げる。もう 1 度呼べば、頼み直す。
// file   その部品。import する物は、もう読んである物だけにする
// name   その部品が export する、作る関数の名
// parts  作る関数に渡す物
const createLateSource = (file, name, parts) => async () => (await loadModule(file, [file]))[name](parts);

export { fetchFile, loadModule, createLateSource, TIMEOUT_MS, HANDOFF_CODE_TIMEOUT_MS };
globalThis.KonjakuStatic = { fetchFile, loadModule, createLateSource, TIMEOUT_MS, HANDOFF_CODE_TIMEOUT_MS };   // まだ import していない側のための橋
