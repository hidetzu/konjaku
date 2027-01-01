// 保存した場所の一覧。
//
// ここでやること: 控えを読む → 並べる → 1 件を選んだら渡す（広い幅はくわしく画面、狭い幅は地図のその場所）
//   1 件を消す・元に戻す
//   別の端末へ手渡す
// ここでやらないこと:
//   保存する（地図の画面が持つ）
//   同じ場所かの判定・外し方と戻し方・混ぜ方（saved-places.js が持つ）
//   何日前かの言葉（when.js が持つ）
//   狭い幅で板を重ねる動き（saved-phone.js が持つ）
//
// ファイル名が saved-page.js なのは、saved-places.js が控えの置き場として先にあるから。
//   同じ名前にすると、どちらを読んでいるか分からなくなる。
import { arrangeList, finishRemoving, finishRestoring, NO_NOTICE } from "../application/saved/saved-list.js";
import * as KonjakuShareSheet from "../application/saved/share-sheet.js";
import { copyUrl, shareUrl } from "../application/share-url.js";
import { createButton } from "../components/button/button.js";
import * as KonjakuPlaceArg from "../application/place/url.js";
import * as KonjakuTap from "../map/tap.js";
import * as KonjakuBack from "./back.js";
import * as KonjakuStar from "./saved-count.js";
import * as KonjakuSavedPhone from "./saved-phone.js";
import * as KonjakuAnswer from "../text/answer.js";
import * as KonjakuEsc from "../text/escape-html.js";
import * as KonjakuWhen from "../text/when.js";

// 渡されるのは、入口が用意した部品。控えの読み書き、受け取った件数、別の端末へ渡す手順、計測、右の読み物の始まり
const start = (parts) => {
  const $ = (id) => document.getElementById(id);
  const S = parts.saved, Sheet = KonjakuShareSheet;
  const { esc } = KonjakuEsc;
  const text = KonjakuAnswer.SHARE;
  const crossDev = $("crossDev"), codeEl = $("code"), codeNote = $("codeNote");
  const byCode = $("byCode"), handOut = $("handOut");
  for (const e of codeEl.querySelectorAll("[data-say]")) e.textContent = text[e.dataset.say];

  const narrowQuery = KonjakuSavedPhone;

  // 1 件の行き先。狭い幅は地図のその場所、広い幅は深掘り。座標の桁は、URL を作る部品の 1 か所が持つ。
  //   見方や年代は足さない（URL は配信元へ届く。増やさない）。
  const destination = (r) => (narrowQuery.isNarrow() ? "./" : "./deep") + KonjakuPlaceArg.placeLink(r);

  // 地図へ戻る道。深掘りと同じ形（back.js の 1 か所）。
  //   一覧はどの場所の一覧でもないので、行き先は地図そのもの。
  //   同じサイトから来ていれば「← ひとつ前へ」になり、いた場所の地図へ帰れる。
  KonjakuBack.wire($("back"), "./", "地図へ");
  const backLink = () => $(narrowQuery.isNarrow() ? "phoneBack" : "back");

  const items = $("listItems");
  let list = [];   // いま並べている控え。正本は置き場にある（ほかのタブも書く）

  // 受け取り口から来たとき、何が起きたかを言う。
  //   数は URL か、このタブの置き場（受け取り口から「戻る」で帰ってきたとき）で渡ってくる。
  function announceReceipt() {
    const u = new URL(location.href), received = parts.received.take(u.search);
    if (!received) return;
    const said = $("listSaid");
    said.hidden = false;
    said.textContent = KonjakuAnswer.SAVE.received(received);
    // 読み込み直しで、また同じことを言わないように落とす。
    if (!u.searchParams.has("added")) return;
    u.searchParams.delete("added");
    u.searchParams.delete("same");
    history.replaceState(history.state, "", u.pathname + u.search);
  }
  announceReceipt();

  // ---- 並べる ----
  //
  // ほかのタブが控えを変えたら、並べ直す。
  //   変わっていない行には触らない。作り直すと、読んでいる所とフォーカスが飛ぶ。
  const emptyTitle = document.querySelector(".list__emptyH"), emptyNote = document.querySelector(".list__emptyP");
  //   置き場そのものが使えないときだけ、理由を添える。控えが壊れているのは、設定のせいではない。
  const EMPTY_TEXTS = { absent: [emptyTitle.textContent, emptyNote.textContent],
    unreadable: [KonjakuAnswer.SAVE.failed, ""], unusable: [KonjakuAnswer.SAVE.failed, KonjakuAnswer.SAVE.cannotRemember] };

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
    createButton(row.removeButton, { onPress: () => removePlace(row.rec) });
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
    createButton(a, { onPress: putPlaceBack });
    li.append(note, a);
    return { href: UNDO, li, a, note };
  })();

  // 消した直後の 1 件と、消せなかった行（行き先で覚える）。次を消すか、画面を離れるまで持つ。
  let notice = NO_NOTICE;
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
    const loaded = S.load(), arranged = arrangeList(loaded, notice, S.canUse), { shown, count } = arranged;
    const previousRows = rows;
    const focus = document.activeElement;
    const focusedRow = previousRows.findIndex((x) => x.li.contains(focus));
    ({ notice } = arranged);
    // 画面のいちばん上に見えているもの。並べ直しても残るものから選ぶ
    const remaining = new Set(shown.map(rowKey));
    //   右に読み物が出ているときは、巻いているのは読み物なので、動かさない（read-wide.js）
    const landmark = scrollY > 0 && codeEl.hidden && !document.body.classList.contains("is-reading")
      ? [...previousRows.filter((x) => remaining.has(x.href)).map((x) => x.li), crossDev]
        .find((el) => el.getBoundingClientRect().bottom > 0) : null;
    const previousIndex = landmark?.getBoundingClientRect().top;

    list = loaded.list;
    syncRows(shown);
    $("listN").textContent = count ? `${count} 件` : "";
    $("listNote").hidden = !count;
    // 1 件も無いうちは出さない（渡すものが無い）。出ている板も閉じる。
    crossDev.hidden = !count;
    if (count) drawHandoffCode(); else closeSheet();
    // 1 件も無い。空白にしない。何をすれば並ぶかを言う。
    //   読めなかったときは、別のことを言う（「無い」と言わない）。
    //   最後の 1 件を消した直後は、「元に戻す」の行が在るので、まだ言わない。その行が消えたら言う。
    $("listEmpty").hidden = !arranged.isEmpty;
    $("takeLink").hidden = !arranged.canTake;
    [emptyTitle.textContent, emptyNote.textContent] = EMPTY_TEXTS[arranged.emptyReason];
    emptyNote.hidden = !emptyNote.textContent;

    // 見ている位置を保つ。上に行が増えたり減ったりしたぶんだけ、巻き直す。
    if (landmark && !landmark.hidden) scrollBy(0, landmark.getBoundingClientRect().top - previousIndex);
    // 選んでいたものが消えたら、近くの行へ移す。1 件も無ければ、地図へ戻る道へ。
    if (focus && focus !== document.body && (!focus.isConnected || focus.closest("[hidden]")))
      (rows[Math.min(Math.max(focusedRow, 0), rows.length - 1)]?.a ?? backLink()).focus({ preventScroll: true });
    return loaded.ok;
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
    try { return await S.change(change); } finally { isChanging = false; }
  }

  // 続けて 2 回押しても、1 回と同じ。1 回目で並びが変わり、同じ所に「元に戻す」や、次の行が来る。
  //   2 回目かどうかは、地図と同じ決まり（tap.js）。
  const isRowButton = (target) => !!target.closest?.("#listItems button");
  let lastPress = null;
  document.addEventListener("click", (e) => {
    const { last, shouldIgnore } = KonjakuTap.watchPress(lastPress, { isKeyboard: !e.detail, isWatched: isRowButton(e.target), x: e.clientX, y: e.clientY, t: e.timeStamp });
    lastPress = last;
    if (shouldIgnore) { e.preventDefault(); e.stopPropagation(); }
  }, true);
  document.addEventListener("keydown", (e) => {
    const { last, shouldIgnore } = KonjakuTap.watchKey(lastPress, { key: e.key, isHeld: e.repeat, isWatched: isRowButton(e.target) });
    lastPress = last;
    if (shouldIgnore) e.preventDefault();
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
    const after = finishRemoving(notice, { result, place: r, undo, rowName: destination(r) });
    ({ notice } = after);
    fit();
    KonjakuStar.render();   // 上の帯の件数。知らせ（storage）は、書いたタブには来ない
    if (after.isRemoved && undoRow.li.isConnected) undoRow.a.focus();
  }

  async function putPlaceBack() {
    const started = notice.removed;
    if (!started) return;
    const { undo } = started, result = await changeList((now) => S.putBack(now, undo.rec, undo.next));
    if (!result) return;
    notice = finishRestoring(notice, { result, started });
    fit();
    KonjakuStar.render();
    if (result.ok) rows.find((x) => x.href === destination(undo.rec))?.a.focus();
  }

  // ---- 別の端末へ手渡す ----
  //
  // 渡せるか、渡せないならどう言うかは、渡す計算の側が決める。ここは、押されたら聞いて、答えを出すだけ。

  // ---- 合言葉（引換券）----
  //
  // 渡す側の端末が出して、受け取る側で打つ。本人確認ではない。荷物の引換券。
  //   預けるのは saved-places.js が詰めた 1 本の字。サーバは中を読まない（docs/sync-api.md）。
  //
  // どの段で何を言うかは、板の計算が決める。ここは、値を渡し、返りのとおりに描く。
  let sheet = Sheet.createShareSheet(), timer = 0, awaitingBack = null;
  const currentContent = () => JSON.stringify(list);

  // 見出しの下の知らせは、どれもここから出す。次に何かを押すまで残る。
  //   板の下のほうを押した人にも見えるように、板の頭まで戻す。空にするときは、動かさない。
  const showNotice = (text) => { codeNote.textContent = text; if (text) codeEl.scrollTop = 0; };

  // 板の 2 つの段。知らせ（codeNote）は、どちらの段でも、見出しのすぐ下に出る。
  function updateSheet(next) {
    if (next === sheet) return;
    sheet = next;
    const isCode = sheet.step === "code";
    if (!isCode) clearInterval(timer);
    if (sheet.step === "closed") return;   // 隠れるので、中は描き直さない。次に開くときに描く
    for (const id of ["codeTitle", "codeWays"]) $(id).hidden = isCode;
    for (const id of ["codeBack", "codeBody"]) $(id).hidden = !isCode;
    showNotice(sheet.note ? text[sheet.note] : "");
  }

  // 板を出しているあいだは、履歴に 1 つ足しておく。端末の「戻る」で、板だけが閉じる。
  //   足した印（共有）が付いた所を読み込み直しても、板を出す。出さないと「戻る」が 1 回空振りする。
  const hasSheetHistory = () => !!history.state?.["共有"];
  function openSheet() {
    if (!list.length) return;
    if (!hasSheetHistory()) {
      history.scrollRestoration = "manual";   // 戻ったときに、見ていた所から動かさない
      history.pushState({ ...history.state, "共有": true }, "");
    }
    presentSheet(Sheet.showWays(sheet, list.length));
  }
  function presentSheet(next) {
    if (next === sheet) return;
    updateSheet(next);
    const isClosed = sheet.step === "closed";
    codeEl.hidden = isClosed;
    narrowQuery.fitSheet();
    // 板へ移す。ボタンに残すと、読み上げでは板が出たことが分からない。閉じるとボタンへ戻る
    (isClosed ? crossDev : codeEl).focus({ preventScroll: true });
  }
  function closeSheet() {
    const next = Sheet.closeSheet(sheet);
    if (next === sheet) return;
    presentSheet(next);
    if (hasSheetHistory() && !awaitingBack) awaitingBack = new Promise((ok) => {
      const onReturned = () => { awaitingBack = null; ok(); };
      addEventListener("popstate", onReturned, { once: true });
      setTimeout(onReturned, 1000);   // 戻れなかったときも、次に開けるように
      history.back();
    });
  }
  addEventListener("popstate", () => {
    const hasMark = hasSheetHistory();
    presentSheet(Sheet.followHistory(sheet, { hasMark, placeCount: list.length }));
    if (!hasMark) history.scrollRestoration = "auto";
  });
  createButton(crossDev, { onPress: async () => {
    fit();
    await awaitingBack;   // 閉じてすぐ押されたとき。戻り終える前に足すと、足した分まで戻る
    openSheet();
  } });
  createButton($("codeClose"), { onPress: closeSheet });

  function showHandoffCode() {
    // 受け取り口の住所。打ち写すものなので、scheme は出さない
    $("codeUrl").textContent = `${location.host}/take`;
    clearInterval(timer);
    timer = setInterval(drawHandoffCode, 1000);
    drawHandoffCode();
    codeEl.focus({ preventScroll: true });
  }
  function drawHandoffCode() {
    if (sheet.step !== "code") return;
    const { sheet: next, code } = Sheet.checkCode(sheet, { content: currentContent(), now: Date.now() });
    $("codeWord").textContent = code ? code.word : "";
    $("codeLeft").textContent = code ? text.remaining(code.seconds) : "";
    const hadFocusInside = document.activeElement === $("codeBack");
    updateSheet(next);
    if (!code && hadFocusInside) codeEl.focus({ preventScroll: true });
  }
  createButton($("codeBack"), { onPress: () => { updateSheet(Sheet.showWays(sheet, list.length)); byCode.focus({ preventScroll: true }); } });

  const issueButton = createButton(byCode, { textElement: $("byCodeText"), onPress: async () => {
    fit();   // 預けるのは、いまの控え（リンクと同じ）
    const content = currentContent(), pressed = Date.now();
    const { sheet: asked, shouldIssue } = Sheet.pressIssue(sheet, { content, now: pressed, placeCount: list.length });
    updateSheet(asked);
    if (sheet.step === "code") showHandoffCode();
    if (!shouldIssue) return;
    issueButton.update({ text: text.preparing });
    const result = await parts.sharePlaces.issueCode(list);
    issueButton.update({ text: text.byHandoffCode });
    updateSheet(Sheet.receiveIssued(sheet, result, { content, pressed }));
    if (sheet.step === "code") showHandoffCode();
  } });

  // リンクを作る。長すぎれば、わけを言って null。
  //   何件なら渡せるかは言えない（1 件あたりの長さは名前の長さで変わる）。
  //   だから「多い」とだけ言う。数を出すと、その数で必ず渡せるように読める。
  const makeLink = async () => {
    updateSheet(Sheet.startLink(sheet));
    // 渡すのは、いまの控え。知らせが届いていないこともあるので、作る直前に読み直す。
    //   読めない・1 件も無いときは渡さない（null）。何が起きたかは、合わせた画面が言う。
    fit();
    if (!list.length) return null;
    const result = await parts.sharePlaces.makeLink(list);
    updateSheet(Sheet.receiveLink(sheet, result));
    return result.url ?? null;
  };

  // 写したかどうかは、押した所の字で言う。共有できたときと、やめたときは、何も言わない
  const COPY_TEXTS = { copied: text.copied, failed: KonjakuAnswer.COPY.failed };
  const createLinkButton = (el, textElement, send) => {
    const button = createButton(el, { textElement, onPress: async () => {
      const url = await makeLink();
      if (!url) return;
      const said = COPY_TEXTS[await send(url)];
      if (said) button.flash(said);
    } });
  };
  createLinkButton(handOut, $("handOutText"), shareUrl);
  // 共有シートの「コピー」で貼っても開けないことがあるので、写す口を分ける
  createLinkButton($("handCopy"), $("handCopyText"), copyUrl);

  fit();
  narrowQuery.onWidthChange(fit);   // 行き先と字が幅で違う
  if (hasSheetHistory()) openSheet();

  // 受け取るのは受け取り画面だけ。同じ問いに答える画面が 2 つあると、片方だけ直る。

  // ほかのタブが控えを変えたとき。
  //   「戻る」で画面がそのまま返ってきたときは、しまわれていた間の知らせが届かないので、読み直す。
  addEventListener("storage", (e) => { if (S.isChangedBy(e.key)) fit(); });
  addEventListener("pageshow", (e) => { if (e.persisted) { notice = NO_NOTICE; fit(); announceReceipt(); } });

  // ---- 計測 ----
  //   開いたことだけを数える。何件あるか・どこを保存したかは送らない。
  //   1 件以上でも、0 件でも、読めなくても、必ずここを 1 回だけ通す（合わせる の中に置かない）。
  parts.track("page_load", { page: "saved" });

  parts.readWide.start();   // 並べたあとに始める。はじめに読む 1 件を、並んだ行から選ぶ
};

export { start };
globalThis.KonjakuSavedPage = { start };   // globalThis から引いている側（検査）のための橋
