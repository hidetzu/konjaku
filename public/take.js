// 受け取り口。合言葉を打つか、リンクで来ると、別の端末で保存した場所を受け取る。
//
// ここでやること:
//   合言葉を送る → 返ってきた字を解く → 足す → /saved へ進む
// ここでやらないこと:
//   同じ場所かどうかの判定、混ぜ方（saved.js が持つ）
//   地図、年代、判定（この画面は 1 つのことだけする）
//
// 見せてから押してもらう一歩は置かない（2026-08-30。Owner 判断。ADR 0069 / 0072 を直した）。
//   合言葉は自分で 8 文字を打つし、リンクも自分で押している。
//   何を足したかは、進んだ先（/saved）で字にする。押したあとに何が起きたかは必ず言う。
(() => {
  const $ = (id) => document.getElementById(id);
  const form = $("recvForm"), input = $("recvIn"), go = $("recvGo");
  const lead = $("recvLead"), said = $("recvSaid");
  const again = $("recvAgain"), why = $("recvWhy"), hint = $("recvHint");
  const got = $("recvGot"), gotTitle = $("gotTitle"), gotBody = $("gotBody");
  const S = globalThis.KonjakuSaved;

  // 置き場が読めないことと、1 件も無いことは違う。読めないときだけ断る。
  const store = (() => {
    try { const t = globalThis.localStorage; t.getItem(S.KEY); return t; } catch { return null; }
  })();

  // 解凍はブラウザが持つ。saved.js には持たせない（持たせると検査がブラウザ抜きで回せない）。
  const 解凍 = async (text) => {
    const bytes = S.b642bytes(text);
    const s = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
    return await new Response(s).text();
  };

  // 打ち写しの揺れを吸収する。大文字と小文字は区別せず、区切りは落とす。
  //   これは画面がそう言っているので、ここで必ず守る。
  const 整える = (s) => String(s ?? "").replace(/[\s-]/g, "").toUpperCase();

  // URL から荷物を落とす。読み込み直しで、また同じことが起きないように。
  //   残ると、履歴とアドレス欄に荷物が残り、そのまま共有すると場所を配る。
  const URLを掃除 = () => {
    if (!location.hash) return;
    const u = new URL(location.href);
    history.replaceState(null, "", u.pathname + u.search);
  };

  // 同じ理由が続いても読み上げられるように、字を入れ直す（textContent は、同じ字だと何も起きない）
  const 字を入れる = (el, t) => el.replaceChildren(document.createTextNode(t));

  // 押したあとに何が起きたかを、必ず字で言う。
  const 言う = (t) => { said.hidden = !t; 字を入れる(said, t ?? ""); };

  // 受け取れなかったとき。できることから書く（CLAUDE.md §4-1）。
  //   手順は、どの理由でも同じ。やることが同じだから。違うのは理由だけ。
  //   打った字は、いつも残す。1 字の打ち間違いで、全部を打ち直させない。
  //     打った合言葉では受け取れないとき → 全部選んでおく。打てば入れ替わり、触れれば 1 字だけ直せる
  //     その合言葉のまま、押し直せるとき（もう一度） → 欄は触らず、「受け取る」へ
  //   手順 = false は、押し直すだけでよいとき。出し直してもらう手順は出さず、理由だけを言う。
  function 出し直しへ(理由, { もう一度 = false, 手順 = true } = {}) {
    got.hidden = true;
    言う(手順 ? null : 理由);
    again.hidden = !手順;
    if (手順) {
      字を入れる(why, 理由);
      hint.textContent = "大文字と小文字は区別しません。";
    }
    if (もう一度) { go.focus(); return; }
    input.setAttribute("aria-invalid", "true");
    input.focus();
    input.select();
  }
  input.addEventListener("input", () => input.removeAttribute("aria-invalid"));

  // 1 つ前の画面が一覧か。分からないときは、違うとみなす。
  const 前は一覧 = () => {
    try {
      const n = globalThis.navigation;
      const 前 = n?.currentEntry ? n.entries()[n.currentEntry.index - 1]?.url
        : history.length > 1 ? document.referrer : "";
      return !!前 && new URL(前).origin === location.origin && /^\/saved(\.html)?$/.test(new URL(前).pathname);
    } catch { return false; }
  };

  // 一覧から来た人は、その一覧へ戻す。置き換えて進むと、一覧が 2 つ並び、次の「戻る」が空振りする。
  //   数は、このタブの置き場で渡す（一覧が 1 回読んで消す）。使えないときと、戻れなかったときは、URL に載せて進む。
  function 進む(数) {
    const 置き換える = () => location.replace(`./saved?${数}`);
    if (!前は一覧()) return 置き換える();
    try { sessionStorage.setItem("konjaku.received", 数); } catch { return 置き換える(); }
    const 待つ = setTimeout(() => { sessionStorage.removeItem("konjaku.received"); 置き換える(); }, 1000);
    addEventListener("pagehide", () => clearTimeout(待つ), { once: true });
    history.back();
  }
  $("phoneBack").addEventListener("click", (e) => {
    if (e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || !前は一覧()) return;
    e.preventDefault();
    history.back();
  });

  // 受け取ったものを足して、一覧へ進む。
  //   置けなかったときだけ、この画面に留まる。/saved は localStorage から作るので、
  //   置けていなければ何も並ばない。黙って空の一覧へ送ると「消えた」と読める。
  async function 足して進む(list) {
    again.hidden = true;
    言う(null);
    go.disabled = true;   // 順番を待つあいだに、もう一度受け取らない
    let r = null, 結果 = null;
    try { if (store) 結果 = await S.change(store, (いま) => (r = S.merge(いま, list)).list); }
    finally { go.disabled = false; }   // 例外が出たときも、押せないまま残さない
    URLを掃除();

    if (!結果?.ok) {
      got.hidden = false;
      gotTitle.textContent = KonjakuAnswer.SAVE.書けない;
      // 置き場が使えない・前の控えが壊れている・書けない（空き不足など）を分ける。
      //   書けない理由はこちらから分からないので、見出しだけにする。空の段落は残さない。
      gotBody.textContent = !store ? KonjakuAnswer.SAVE.覚えておけない
        : !結果.list ? KonjakuAnswer.SAVE.読めない : "";
      gotBody.hidden = !gotBody.textContent;
      form.hidden = true;
      lead.hidden = true;
      hint.hidden = true;
      return;
    }

    // 何が起きたかは、進んだ先で言う（docs/adr/0026）。
    //   戻ったときにこの画面へ戻らないようにする。戻れると二重に足しうる。
    進む(`added=${r.足した}&same=${r.重なった}`);
  }

  // リンク（#）で来た人。合言葉は要らない。荷物が URL に載っている。
  //   ? には載せない。クエリは HTTP のリクエスト行に載るので、開いた瞬間に配信元へ届く。
  async function リンクで受ける() {
    const t = location.hash.slice(1);
    if (!t) return false;
    const list = await S.fromText(t, 解凍).catch(() => null);
    if (!list) {
      // 読み取れなかった。「無い」とも「0 件」とも言わない。
      //   ここは合言葉を出し直しても解けない（リンクが壊れている）ので、字を分ける。
      again.hidden = false;
      why.textContent = "このリンクは読み取れませんでした。"
        + KonjakuAnswer.SAVE.そのまま;
      URLを掃除();
      return true;
    }
    足して進む(list);
    return true;
  }

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const code = 整える(input.value);
    if (!code) { input.focus(); return; }
    go.disabled = true;
    go.textContent = "受け取っています";
    let 結果 = null;
    try {
      const res = await fetch(`/api/handoff/${encodeURIComponent(code)}`, { signal: AbortSignal.timeout(KonjakuStatic.合言葉MS) });
      結果 = { status: res.status, body: res.ok ? await res.json() : null };
    } catch { 結果 = { status: 0, body: null }; }
    go.disabled = false;
    go.textContent = "受け取る";

    // 読めなかったことを、「無い」と言わない（CLAUDE.md §1）。
    if (結果.status === 410) {
      出し直しへ("この合言葉は、時間を過ぎたので使えません。");
      return;
    }
    if (結果.status === 404) {
      // 打ち間違いと、期限切れの 2 回目が、同じところへ来る。言い切らない。
      出し直しへ("この合言葉は使えません。"
        + "時間を過ぎたか、打ち間違いかもしれません。");
      return;
    }
    if (結果.status === 429) {
      出し直しへ("続けて試したので、しばらく受け取れません。少し待ってから、もう一度お試しください。", { もう一度: true });
      return;
    }
    if (結果.status !== 200 || !結果.body?.payload) {
      // 返事が来なかっただけなら、合言葉はまだ使える。押し直すだけで受け取れる。
      //   サーバは受け取られても消さない（handoff.js）。途中まで届いていても、もう一度受け取れる。
      出し直しへ(`いまは受け取れませんでした。${KonjakuAnswer.SAVE.そのまま}`, { もう一度: true, 手順: !!結果.status });
      return;
    }
    const list = await S.fromText(結果.body.payload, 解凍).catch(() => null);
    if (!list) {
      // 字は届いたが読めなかった。「0 件だった」と言わない。
      出し直しへ("受け取った中身を読み取れませんでした。"
        + KonjakuAnswer.SAVE.そのまま);
      return;
    }
    足して進む(list);
  });

  // 起動時。リンクで来ていれば、合言葉を待たずに受ける。
  リンクで受ける();
  Konjaku計測.起こす("page_load", { page: "take" });
})();
