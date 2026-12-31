// 保存した場所の一覧（/saved）。
//
// ここでやること: 控えを読む → 並べる → 1 件を選んだら渡す（広い幅は深掘り、狭い幅は地図のその場所）
//   1 件を消す・元に戻す
//   別の端末へ手渡す（2026-09-01 にここへ移した。前は地図の画面の板にあった）
// ここでやらないこと:
//   保存する（地図の画面が持つ）
//   同じ場所かの判定・外し方と戻し方・混ぜ方（saved-places.js が持つ）
//   何日前かの言葉（when.js が持つ）
//   狭い幅で板を重ねる動き（saved-phone.js が持つ）
//
// ファイル名が saved-page.js なのは、saved-places.js が控えの置き場として先にあるから。
//   同じ名前にすると、どちらを読んでいるか分からなくなる。
import * as KonjakuSavedNotice from "../application/saved/saved-notice.js";
import * as KonjakuPlaceArg from "../domain/place/url.js";
import * as KonjakuShareCode from "../domain/saved/share-code.js";
import * as KonjakuTap from "../map/tap.js";
import * as KonjakuBack from "./back.js";
import * as KonjakuStar from "./saved-count.js";
import * as KonjakuSavedPhone from "./saved-phone.js";
import * as KonjakuTelemetry from "../source/measure/measure-send.js";
import * as KonjakuSaved from "../source/saved/saved-places.js";
import * as KonjakuStatic from "../source/static-json.js";
import * as KonjakuAnswer from "../text/answer.js";
import * as KonjakuEsc from "../text/escape-html.js";
import * as KonjakuWhen from "../text/when.js";

(() => {
  const $ = (id) => document.getElementById(id);
  const S = KonjakuSaved, N = KonjakuSavedNotice;
  const { esc } = KonjakuEsc;
  const text = KonjakuAnswer.SHARE, C = KonjakuShareCode;
  const crossDev = $("crossDev"), codeEl = $("code"), codeNote = $("codeNote");
  const byCode = $("byCode"), handOut = $("handOut");
  for (const e of codeEl.querySelectorAll("[data-say]")) e.textContent = text[e.dataset.say];

  // 置き場が読めないことと、1 件も無いことは違う。読めないときだけ断る。
  const store = (() => {
    try { const t = globalThis.localStorage; t.getItem(S.KEY); return t; } catch { return null; }
  })();

  const read = () => {
    if (!store) return { ok: false, list: [] };
    return S.load(store);
  };

  const narrowQuery = KonjakuSavedPhone;

  // 1 件の行き先。狭い幅は地図のその場所、広い幅は深掘り。座標の桁は domain/place/url.js の 1 か所が持つ。
  //   見方や年代は足さない（URL は配信元へ届く。増やさない）。
  const destination = (r) => (narrowQuery.isNarrow() ? "./" : "./deep") + KonjakuPlaceArg.placeLink(r);

  // 地図へ戻る道。深掘りと同じ形（back.js の 1 か所）。
  //   一覧はどの場所の一覧でもないので、行き先は地図そのもの。
  //   同じサイトから来ていれば「← ひとつ前へ」になり、いた場所の地図へ帰れる。
  KonjakuBack.wire($("back"), "./", "地図へ");
  const backLink = () => $(narrowQuery.isNarrow() ? "phoneBack" : "back");

  const items = $("listItems");
  let list = [];   // いま並べている控え。正本は置き場にある（ほかのタブも書く）

  // 受け取り口から来たとき、何が起きたかを言う（docs/adr/0026）。
  //   数は URL か、このタブの置き場（受け取り口から「戻る」で帰ってきたとき）で渡ってくる。
  //   0 件のときも黙らない（「押したのに何も起きない」に見える）。
  //   ⚠ 数えたのは受け取り口。ここでは数え直さない（2 か所で数えると食い違う）。
  function announceReceipt() {
    const u = new URL(location.href);
    let receiptParams = u.searchParams.has("added") ? u.searchParams : null;
    try {
      const t = sessionStorage.getItem("konjaku.received");
      if (t !== null) { sessionStorage.removeItem("konjaku.received"); receiptParams ??= new URLSearchParams(t); }
    } catch { /* 置き場が使えない端末では、URL で来る */ }
    if (!receiptParams) return;
    const added = Math.max(0, Number(receiptParams.get("added")) || 0);
    const duplicated = Math.max(0, Number(receiptParams.get("same")) || 0);
    const said = $("listSaid");
    said.hidden = false;
    said.textContent = added
      ? `${added} 件を足しました。`
        + (duplicated ? `${duplicated} 件は、もう保存してありました。` : "")
      : duplicated
        ? `${duplicated} 件とも、もう保存してありました。`
        : "足すものがありませんでした。";
    // 読み込み直しで、また同じことを言わないように落とす。
    if (!u.searchParams.has("added")) return;
    u.searchParams.delete("added");
    u.searchParams.delete("same");
    history.replaceState(history.state, "", u.pathname + u.search);
  }
  announceReceipt();

  // ---- 並べる ----
  //
  // ほかのタブが控えを変えたら、並べ直す（docs/adr/0065 の追記）。
  //   変わっていない行には触らない。作り直すと、読んでいる所とフォーカスが飛ぶ。
  const emptyText = { h: document.querySelector(".list__emptyH"), p: document.querySelector(".list__emptyP") };
  emptyText.absent = [emptyText.h.textContent, emptyText.p.textContent];
  //   置き場そのものが使えないときだけ、理由を添える。控えが壊れているのは、設定のせいではない。
  emptyText.failed = [KonjakuAnswer.SAVE.failed, store ? ""
    : KonjakuAnswer.SAVE.cannotRemember];

  const rowContent = (r) => {
    // 外から来た字は、組み立てる前に 1 か所で通す。
    //   条件の中で生の値に触ると、出しているのか確かめているのかが読めない。
    //   区分が無い行もあるので、空を落としてから 1 本の字にする。
    const name = esc(r.name ?? KonjakuAnswer.WHERE.map);
    const suffix = esc([KonjakuWhen.text(r.at), r.value].filter(Boolean).join("　"));
    // 保存したときの明治期の区分。控えていない行は出さない（字は answer.js が持つ）。
    //   区分名は 1 かたまりで折る（狭い幅で「河川・湖沼・／海面」と割らない）。
    const past = KonjakuAnswer.savedPast(r.meiji);
    return `<span class="list__body">`
      + `<span class="list__name">${name}</span>`
      + (past ? `<span class="list__past">${esc(past.sourceLabel)}`
          + `<span class="list__past-v">${esc(past.landClass)}</span></span>` : "")
      + `<span class="list__meta">${suffix}</span>`
      + `</span><span class="list__go" aria-hidden="true">${narrowQuery.isNarrow() ? "地図で見る" : "くわしく"} →</span>`;
  };

  // 1 行に押し先は 2 つ。場所を開くリンクと、その隣の「削除」。
  //   リンクの中にボタンを入れない（入れると、どちらを押したかが読み上げで分からない）。
  const createRow = (href) => {
    const row = { href, li: document.createElement("li"), a: document.createElement("a"),
      removeButton: document.createElement("button"), text: null, rec: null };
    row.li.className = "list__row";
    row.a.className = "list__a";
    row.a.setAttribute("href", href);
    row.removeButton.className = "list__remove";
    row.removeButton.type = "button";
    row.removeButton.textContent = KonjakuAnswer.SAVE.remove;
    row.removeButton.addEventListener("click", () => removePlace(row.rec));
    row.li.append(row.a, row.removeButton);
    return row;
  };
  const fillRow = (row, r) => {
    const text = rowContent(r);
    row.rec = r;
    if (row.text !== text) { row.a.innerHTML = text; row.text = text; }
    // 名前は外から来る。属性には、組み立てた HTML ではなく、値として渡す
    row.removeButton.setAttribute("aria-label", `${KonjakuAnswer.SAVE.remove} ${r.name ?? KonjakuAnswer.WHERE.map}`);
    const isFailed = notice.failedAt === row.href, shown = row.li.querySelector(".list__miss");
    if (!isFailed) shown?.remove();
    else if (!shown) {
      const miss = document.createElement("p");
      miss.className = "list__miss";
      miss.setAttribute("role", "alert");
      miss.textContent = KonjakuAnswer.SAVE.cannotRemove;
      row.li.append(miss);
    }
  };

  // 消した所に出す行。消したことと「元に戻す」。a は、フォーカスの行き先（ほかの行のリンクに当たる）。
  const UNDO = "undo";
  const undoRow = (() => {
    const li = document.createElement("li"), note = document.createElement("span"), a = document.createElement("button");
    li.className = "list__row list__row--undo";
    note.className = "list__undoNote"; note.id = "undoNote"; note.setAttribute("role", "status");
    a.className = "list__undo"; a.type = "button"; a.textContent = KonjakuAnswer.SAVE.restore;
    a.setAttribute("aria-describedby", note.id);   // フォーカスが来たとき、何が起きたかも読まれる
    a.addEventListener("click", putPlaceBack);
    li.append(note, a);
    return { href: UNDO, li, a, note };
  })();

  // 消した直後の 1 件。戻せるのは、最後に消したものだけ。次を消すか、画面を離れるまで持つ。
  //   消せなかった断りは、別の行に、同時に出ることがある。failedAt は、消せなかった行の行き先
  const notice = { removed: null, failedAt: null };
  const rowKey = (r) => (r === notice.removed?.undo.rec ? UNDO : destination(r));

  // 同じ場所の行（行き先が同じ）は使い回し、字が変わったときだけ中を書き換える。
  let rows = [];   // { href, li, a, … }。並びは shown と同じ
  function syncRows(shown) {
    const rest = [...rows];
    const next = shown.map((r) => {
      const href = rowKey(r);
      const i = rest.findIndex((x) => x.href === href);
      const found = i < 0 ? null : rest.splice(i, 1)[0];
      if (href === UNDO) {
        const text = KonjakuAnswer.SAVE[notice.removed.note];
        if (undoRow.note.textContent !== text) undoRow.note.textContent = text;
        return undoRow;
      }
      const row = found ?? createRow(href);
      fillRow(row, r);
      return row;
    });
    for (const x of rest) x.li.remove();
    next.forEach((x, i) => { if (items.children[i] !== x.li) items.insertBefore(x.li, items.children[i] ?? null); });
    rows = next;
  }

  // 控えを読み直して、画面を合わせる。読めたかを返す。
  function fit() {
    const r = read();
    const previousRows = rows;
    const focus = document.activeElement;
    const focusedRow = previousRows.findIndex((x) => x.li.contains(focus));
    // 消した 1 件は、戻る所に「元に戻す」の行を出す。どこへ戻るかは putBack が決める。
    //   ほかのタブで、同じ場所がもう保存されていれば、戻すものは無い
    const undo = notice.removed?.undo, shown = r.canWrite && undo ? S.putBack(r.list, undo.rec, undo.next) : r.list;
    if (r.canWrite && shown === r.list) notice.removed = null;
    // 画面のいちばん上に見えているもの。並べ直しても残るものから選ぶ
    const remaining = new Set(shown.map(rowKey));
    //   右に読み物が出ているときは、巻いているのは読み物なので、動かさない（read-wide.js）
    const landmark = scrollY > 0 && codeEl.hidden && !document.body.classList.contains("is-reading")
      ? [...previousRows.filter((x) => remaining.has(x.href)).map((x) => x.li), crossDev]
        .find((el) => el.getBoundingClientRect().bottom > 0) : null;
    const previousIndex = landmark?.getBoundingClientRect().top;

    list = r.list;
    syncRows(shown);
    const hasPlaces = list.length > 0;
    $("listN").textContent = hasPlaces ? `${list.length} 件` : "";
    $("listNote").hidden = !hasPlaces;
    // 1 件も無いうちは出さない（渡すものが無い）。出ている板も閉じる。
    crossDev.hidden = !hasPlaces;
    if (!hasPlaces) closeSheet();
    else if (!codeEl.hidden) drawHandoffCode();
    // 1 件も無い。空白にしない。何をすれば並ぶかを言う。
    //   読めなかったときは、別のことを言う（「無い」と言わない）。
    //   最後の 1 件を消した直後は、「元に戻す」の行が在るので、まだ言わない。その行が消えたら言う。
    $("listEmpty").hidden = shown.length > 0;
    // 置けない・控えが壊れているときは、受け取っても残らないので、受け取り口へ誘わない
    $("takeLink").hidden = !r.canWrite;
    [emptyText.h.textContent, emptyText.p.textContent] = r.ok ? emptyText.absent : emptyText.failed;
    emptyText.p.hidden = !emptyText.p.textContent;

    // 見ている位置を保つ。上に行が増えたり減ったりしたぶんだけ、巻き直す。
    if (landmark && !landmark.hidden) scrollBy(0, landmark.getBoundingClientRect().top - previousIndex);
    // 選んでいたものが消えたら、近くの行へ移す。1 件も無ければ、地図へ戻る道へ。
    if (focus && focus !== document.body && (!focus.isConnected || focus.closest("[hidden]")))
      (rows[Math.min(Math.max(focusedRow, 0), rows.length - 1)]?.a ?? backLink()).focus({ preventScroll: true });
    return r.ok;
  }

  // ---- 1 件を消す・元に戻す ----
  //
  // 確かめの窓は出さない。すぐ消して、同じ所に「元に戻す」を出す。地図の画面の「★ 保存」と同じ流れ。
  //   言うのは、書けたと分かってから。書けなければ、行はそのまま。
  //   どちらも数えない（計測は、保存したときだけ。top.js）。
  let isChanging = false;   // 書けるまで、次の押しを受けない
  async function changeList(change) {
    if (isChanging) return null;
    isChanging = true;
    try { return await S.change(store, change); } finally { isChanging = false; }
  }

  // 続けて 2 回押しても、1 回と同じ。1 回目で並びが変わり、同じ所に「元に戻す」や、次の行が来る。
  //   2 回目かどうかは、地図と同じ決まり（tap.js）。キーボードは、フォーカスが移っても同じ所を押したと見る。
  let lastPress = null;
  document.addEventListener("click", (e) => {
    const press = { x: e.detail ? e.clientX : 0, y: e.detail ? e.clientY : 0, t: e.timeStamp };
    if (KonjakuTap.isRepeat(lastPress, press)) { e.preventDefault(); e.stopPropagation(); return; }
    lastPress = e.target.closest?.("#listItems button") ? press : null;
  }, true);
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" && e.key !== " ") lastPress = null;   // ほかの行へ移ってから押すのは、続けて押したのではない
    else if (e.repeat && e.target.closest?.("#listItems button")) e.preventDefault();   // 押したまま
  });

  async function removePlace(r) {
    if (isChanging) return;
    items.querySelector(".list__miss")?.remove();   // 続けて消せなかったときも、もう一度読まれるように
    let undo = null;
    const result = await changeList((now) => {
      const taken = S.takeOut(now, r);
      undo = taken.undo;
      return taken.list;
    });
    if (!result) return;
    const after = N.afterRemove({ outcome: N.toOutcome(result), point: r, undo }), isRemoved = after.kind === "removed";
    notice.failedAt = after.reason === "cannotRemove" ? destination(r) : null;
    if (isRemoved) notice.removed = after;
    fit();
    KonjakuStar.render();   // 上の帯の件数。知らせ（storage）は、書いたタブには来ない
    if (isRemoved && undoRow.li.isConnected) undoRow.a.focus();
  }

  async function putPlaceBack() {
    const started = notice.removed;
    if (!started) return;
    const { undo } = started, result = await changeList((now) => S.putBack(now, undo.rec, undo.next));
    if (!result) return;
    const outcome = N.toOutcome(result);
    notice.failedAt = null;
    if (outcome === "written") notice.removed = null;
    else if (outcome === "unwritable") notice.removed = N.afterRestore({ outcome, started, current: notice.removed });   // 控えが壊れていたら、ページ全体の断りに任せる
    fit();
    KonjakuStar.render();
    if (result.ok) rows.find((x) => x.href === destination(undo.rec))?.a.focus();
  }

  // ---- 別の端末へ手渡す ----
  //
  // サーバに置かない（docs/adr/0048）。URL に載せて渡す。
  //   要るものが何も無く、言えなくなることが 1 つも無い。そこが 5 段目（同期）との違い。
  // 詰め方と混ぜ方は saved-places.js の 1 か所。ここは口を呼ぶだけ。
  //
  // 圧縮はブラウザの CompressionStream。無い環境では生で渡す（件数は減るが渡せる）。
  //   実測（2026-08-29・test/check/saved.mjs）: 名前つき 50 件で 生 5521 文字 → 圧縮 941 文字。
  //   字への直し方（base64url）は saved-places.js が持つ。ここで書き直さない。
  //     渡す側と受け取る側で食い違うと、例外にならず「読めない」だけが返る。
  const compressed = async (text) => {
    if (!globalThis.CompressionStream) throw new Error("圧縮できない");
    const s = new Blob([text]).stream().pipeThrough(new CompressionStream("gzip"));
    return S.bytes2b64(new Uint8Array(await new Response(s).arrayBuffer()));
  };

  // 受け取るのは /take（2026-08-30）。地図の上では受けない。
  //   前は location.pathname に戻していたので、トップで受けていた。
  //
  // 荷物は # に載せる。? だと配信元へ届く（2026-08-30 に直した）。
  //   クエリは HTTP のリクエスト行に載るので、開いた瞬間に保存した場所ぜんぶが
  //   配信元（Cloudflare）へ届いていた。画面は「サーバを通さずに渡す」と言っている。
  //   フラグメントはリクエストに含まれない。ブラウザの中だけに残る。
  //   これで、画面の字が字義どおりになる（ADR 0069 の意図）。
  async function handUrl() {
    // 渡すのは、いまの控え。知らせが届いていないこともあるので、作る直前に読み直す。
    //   読めない・1 件も無いときは渡さない（null）。何が起きたかは、合わせた画面が言う。
    fit();
    if (!list.length) return null;
    const t = await S.toText(list, globalThis.CompressionStream ? compressed : null);
    return linkFor(t);
  }
  const linkFor = (payload) => `${location.origin}/take#${payload}`;

  // 渡せる長さの上限。実測で決めている（2026-08-29・Chromium・tmp/measure-urllen.mjs）。
  //   50 件 1168 文字 / 100 件 2033 / 500 件 9172 / 700 件 12829 まで開けた。
  //   1000 件 18172 文字で 431（配信側のヘッダ上限。16KB）。
  //   ⚠ 以前は 2000 文字で止めていた。実測の 6 分の 1 で、100 件の手前で止まっていた。
  //     止めていたのは受け取る側ではなく、こちらの自主規制だった。
  //   ⚠ 12000 にするのは、配信の 16KB より手前で止めるため。
  //     受け取る側（LINE やメール）が折り返すかどうかは測っていない。だから余白を残す。
  const MAX_LINK_LENGTH = 12000;

  // ---- 合言葉（引換券）----
  //
  // 渡す側の端末が出して、受け取る側で打つ。本人確認ではない。荷物の引換券。
  //   預けるのは saved-places.js が詰めた 1 本の字。サーバは中を読まない（docs/sync-api.md）。
  //
  // 出した合言葉は、この変数だけが覚える。端末には残さないので、読み込み直すと忘れる。
  //   使える間に、中身が同じまま押し直されたら、送らずに同じものを出す（決め方は share-code.js）。
  let issued = null, isSending = false, timer = 0, awaitingBack = null;
  const currentContent = () => JSON.stringify(list);

  // サーバが「大きすぎる」と断った字の長さの、いちばん短いもの。リンクも同じ字を運ぶので、これより短くなるまでは、どちらでも渡せない。
  //   覚えないと、合言葉は「リンクも」、リンクは「合言葉を」と、言うことが食い違う。
  let refusedLength = Infinity;
  // 見出しの下の知らせは、どれもここから出す。次に何かを押すまで残る。
  //   板の下のほうを押した人にも見えるように、板の頭まで戻す。空にするときは、動かさない。
  const showNotice = (text) => { codeNote.textContent = text; if (text) codeEl.scrollTop = 0; };
  const tooManyTexts = [text.tooManyForLink, text.tooManyForBoth, text.codeFailedNoLink];

  // 板を出しているあいだは、履歴に 1 つ足しておく。端末の「戻る」で、板だけが閉じる。
  //   足した印（共有）が付いた所を読み込み直しても、板を出す。出さないと「戻る」が 1 回空振りする。
  const hasSheetHistory = () => !!history.state?.["共有"];
  function openSheet() {
    if (!list.length) return;
    if (!hasSheetHistory()) {
      history.scrollRestoration = "manual";   // 戻ったときに、見ていた所から動かさない
      history.pushState({ ...history.state, "共有": true }, "");
    }
    showShareOptions();
    codeEl.hidden = false;
    narrowQuery.fitSheet();
    // 板へ移す。ボタンに残すと、読み上げでは板が出たことが分からない。閉じるとボタンへ戻る
    codeEl.focus({ preventScroll: true });
  }
  function dispose() {
    if (codeEl.hidden) return;
    clearInterval(timer);
    codeEl.hidden = true;
    narrowQuery.fitSheet();
    crossDev.focus({ preventScroll: true });
  }
  function closeSheet() {
    if (codeEl.hidden) return;
    dispose();
    if (hasSheetHistory() && !awaitingBack) awaitingBack = new Promise((ok) => {
      const onReturned = () => { awaitingBack = null; ok(); };
      addEventListener("popstate", onReturned, { once: true });
      setTimeout(onReturned, 1000);   // 戻れなかったときも、次に開けるように
      history.back();
    });
  }
  addEventListener("popstate", () => {
    if (hasSheetHistory()) { if (codeEl.hidden) openSheet(); return; }
    dispose();
    history.scrollRestoration = "auto";
  });
  crossDev.addEventListener("click", async () => {
    fit();
    await awaitingBack;   // 閉じてすぐ押されたとき。戻り終える前に足すと、足した分まで戻る
    openSheet();
  });
  $("codeClose").addEventListener("click", closeSheet);

  // 板の 2 つの段。知らせ（codeNote）は、どちらの段でも、見出しのすぐ下に出る。
  function switchStep(shouldShowHandoffCode) {
    for (const id of ["codeTitle", "codeWays"]) $(id).hidden = shouldShowHandoffCode;
    for (const id of ["codeBack", "codeBody"]) $(id).hidden = !shouldShowHandoffCode;
  }
  function showShareOptions(note = "") {
    clearInterval(timer);
    switchStep(false);
    showNotice(note);
  }
  function showHandoffCode(note = "") {
    switchStep(true);
    // 受け取り口の住所。打ち写すものなので、scheme は出さない
    $("codeUrl").textContent = `${location.host}/take`;
    showNotice(note);
    clearInterval(timer);
    timer = setInterval(drawHandoffCode, 1000);
    drawHandoffCode();
    codeEl.focus({ preventScroll: true });
  }
  // 使えなくなった合言葉は、出したままにしない。渡し方の段へ戻して、わけを言う。
  //   勝手に出し直さない（出し直すと、押さずに送る）。
  function drawHandoffCode() {
    if ($("codeBody").hidden) return;
    const now = Date.now(), status = C.classify(issued, currentContent(), now), isUsable = status === "使える";
    $("codeWord").textContent = isUsable ? issued.word : "";
    $("codeLeft").textContent = isUsable ? C.remainingText(issued, now) : "";
    if (isUsable) return;
    const hadFocusInside = document.activeElement === $("codeBack");
    showShareOptions(status === "変わった" ? text.changed : text.expired);
    if (hadFocusInside) codeEl.focus({ preventScroll: true });
  }
  $("codeBack").addEventListener("click", () => { showShareOptions(); byCode.focus({ preventScroll: true }); });

  byCode.addEventListener("click", async () => {
    fit();   // 預けるのは、いまの控え（handUrl と同じ）
    if (!list.length || isSending) return;
    const content = currentContent(), pressed = Date.now(), status = C.classify(issued, content, pressed);
    if (status === "使える") { showHandoffCode(); return; }
    isSending = true;
    showNotice("");
    $("byCodeText").textContent = text.preparing;
    let result = null, payload = "";
    try {
      payload = await S.toText(list,
        globalThis.CompressionStream ? compressed : null);
      const res = await fetch("/api/handoff", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ payload }), signal: AbortSignal.timeout(KonjakuStatic.HANDOFF_CODE_TIMEOUT_MS),
      });
      if (res.status === 413) refusedLength = Math.min(refusedLength, payload.length);
      if (res.ok) result = await res.json();
    } catch (e) { console.warn("合言葉を出せない:", e); }
    isSending = false;
    $("byCodeText").textContent = text.byHandoffCode;
    if (result?.code) issued = C.remember({ word: result.code, ttlSeconds: result.ttl_sec ?? 300, pressed, content });
    // 待つあいだに閉じた人の前へ、板を出し直さない。次に押したとき、出した合言葉が出る
    if (codeEl.hidden || $("codeWays").hidden) return;
    if (result?.code) showHandoffCode(status === "変わった" ? text.reissued : "");
    else if (payload.length >= refusedLength) showNotice(text.tooManyForBoth);
    else if (linkFor(payload).length > MAX_LINK_LENGTH) showNotice(text.codeFailedNoLink);   // 使えないリンクを勧めない
    else showShareOptions(text.cannotIssue);
  });

  // 押したあとに何が起きたかを、押した所の字で言う。少したつと、もとの字に戻る。
  const sayButton = (el) => {
    const originalText = el.textContent;
    let timer = null;
    return (t) => {
      el.textContent = t;
      clearTimeout(timer);
      timer = setTimeout(() => { el.textContent = originalText; }, 2600);
    };
  };
  const sendButtonSays = sayButton($("handOutText")), copyButtonSays = sayButton($("handCopyText"));
  const copyTo = async (url, say) => {
    try { await navigator.clipboard.writeText(url); say(text.copied); }
    catch { say(KonjakuAnswer.COPY.failed); }
  };

  // リンクを作る。長すぎれば、わけを言って null。
  //   何件なら渡せるかは言えない（1 件あたりの長さは名前の長さで変わる）。
  //   だから「多い」とだけ言う。数を出すと、その数で必ず渡せるように読める。
  const makeLink = async () => {
    // 前に言った「多い」は、作り直すあいだ消す。同じことをもう一度言うときも、読み上げに届くように
    if (tooManyTexts.includes(codeNote.textContent)) showNotice("");
    const url = await handUrl();
    if (!url || url.length <= MAX_LINK_LENGTH) return url;
    const payloadLength = url.length - url.indexOf("#") - 1;
    showNotice(payloadLength >= refusedLength ? text.tooManyForBoth : text.tooManyForLink);
    return null;
  };

  handOut.addEventListener("click", async () => {
    const url = await makeLink();
    if (!url) return;
    // 送る口。⚠ URL だけを渡す。題も説明も付けない（2026-08-31 に外した）。
    //   付けていたときは、共有シートの先で題・説明・URL がつながり、
    //   貼っても開けなかった（Owner が実機で 2 度踏んだ。2 度目は URL の末尾に字が付いていた）。
    //   つなぎ方は受け取ったアプリが決めるので、こちらでは前にも後ろにも置けない。
    //   場所を送る口（#share）も、前から URL だけを渡している。そちらに揃えた。
    if (navigator.share) {
      try { await navigator.share({ url }); return; }
      catch (e) { if (e?.name === "AbortError") return; }
    }
    // 共有シートが無い端末（PC の多く）。ここは写すしかない。
    await copyTo(url, sendButtonSays);
  });

  // 写す口。⚠ URL だけを写す。題も説明も付けない。
  //   共有シートの「コピー」で貼っても開けない、という報告から分けた（2026-08-30）。
  $("handCopy").addEventListener("click", async () => {
    const url = await makeLink();
    if (!url) return;
    await copyTo(url, copyButtonSays);
  });

  fit();
  narrowQuery.onWidthChange(fit);   // 行き先と字が幅で違う
  if (hasSheetHistory()) openSheet();

  // 受け取るのは /take だけ（2026-08-30。Owner 判断）。
  //   前はここにも板があり、リンクで来た人を地図の上で受けていた。
  //   同じ問いに答える画面が 2 つあると、片方だけ直る。実際にそうなった
  //   （URL の掃除が「いまはしない」にしか無かった）。
  //   だから手渡しのリンクも /take へ向ける（下の handUrl）。

  // ほかのタブが控えを変えたとき。
  //   「戻る」で画面がそのまま返ってきたときは、しまわれていた間の知らせが届かないので、読み直す。
  addEventListener("storage", (e) => { if (e.key === S.KEY || e.key === null) fit(); });
  addEventListener("pageshow", (e) => { if (e.persisted) { notice.removed = notice.failedAt = null; fit(); announceReceipt(); } });

  // ---- 計測 ----
  //   開いたことだけを数える。何件あるか・どこを保存したかは送らない。
  //   ⚠ 1 件以上でも、0 件でも、読めなくても、必ずここを 1 回だけ通す（合わせる の中に置かない）。
  //     前は 1 件以上のとき手前で抜けていて、その人の分が届いていなかった（docs/adr/0102 の追記）。
  KonjakuTelemetry.track("page_load", { page: "saved" });
})();
