// 保存した場所の一覧（/saved）。
//
// ここでやること: 控えを読む → 並べる → 1 件を選んだら渡す（広い幅は深掘り、狭い幅は地図のその場所）
//   別の端末へ手渡す（2026-09-01 にここへ移した。前は地図の画面の板にあった）
// ここでやらないこと:
//   保存する・消す（地図の画面が持つ）。控えには書かない
//   同じ場所かの判定・混ぜ方（saved.js が持つ）
//   何日前かの言葉（when.js が持つ）
//   狭い幅で板を重ねる動き（saved-phone.js が持つ）
//
// ファイル名が saved-page.js なのは、saved.js が控えの置き場として先にあるから。
//   同じ名前にすると、どちらを読んでいるか分からなくなる。
(() => {
  const $ = (id) => document.getElementById(id);
  const S = globalThis.KonjakuSaved;
  const { esc } = window.KonjakuEsc;
  const crossDev = $("crossDev"), crossDevText = $("crossDevText");
  const handOut = $("handOut"), handOutText = $("handOutText");
  const handCopy = $("handCopy"), handCopyText = $("handCopyText");
  const codeEl = $("code"), codeUrl = $("codeUrl"), codeWord = $("codeWord");
  const codeNote = $("codeNote"), codeAlt = $("codeAlt"), codeBody = $("codeBody");

  // 置き場が読めないことと、1 件も無いことは違う。読めないときだけ断る。
  const store = (() => {
    try { const t = globalThis.localStorage; t.getItem(S.KEY); return t; } catch { return null; }
  })();

  const 読む = () => {
    if (!store) return { ok: false, list: [] };
    return S.load(store);
  };

  const 狭い幅 = globalThis.KonjakuSavedPhone;

  // 1 件の行き先。狭い幅は地図のその場所、広い幅は深掘り。座標の桁は place-arg.js の 1 か所が持つ。
  //   placeQuery は ?q=&ll=… を返す。町名は q に入れず、空の q は落とす
  //   （トップの deepLink と同じ形。/deep は q を使わない）。
  //   見方や年代は足さない（URL は配信元へ届く。増やさない）。
  const 行き先 = (r) => {
    const q = KonjakuPlaceArg.placeQuery({ lat: r.lat, lon: r.lon });
    return (狭い幅.狭い() ? "./" : "./deep") + (q ? q.replace(/^\?q=&/, "?") : "");
  };

  // 地図へ戻る道。深掘りと同じ形（back.js の 1 か所）。
  //   一覧はどの場所の一覧でもないので、行き先は地図そのもの。
  //   同じサイトから来ていれば「← ひとつ前へ」になり、いた場所の地図へ帰れる。
  KonjakuBack.wire($("back"), "./", "地図で調べる");
  const 戻る道 = () => $(狭い幅.狭い() ? "phoneBack" : "back");

  const items = $("listItems");
  let list = [];   // いま並べている控え。正本は置き場にある（ほかのタブも書く）

  // 受け取り口から来たとき、何が起きたかを言う（docs/adr/0026）。
  //   数は URL で渡ってくる。0 件のときも黙らない（「押したのに何も起きない」に見える）。
  //   ⚠ 数えたのは受け取り口。ここでは数え直さない（2 か所で数えると食い違う）。
  {
    const sp = new URLSearchParams(location.search);
    if (sp.has("added")) {
      const 足した = Math.max(0, Number(sp.get("added")) || 0);
      const 重なった = Math.max(0, Number(sp.get("same")) || 0);
      const said = $("listSaid");
      said.hidden = false;
      said.textContent = 足した
        ? `${足した} 件を足しました。`
          + (重なった ? `${重なった} 件は、すでにこの端末にありました。` : "")
        : 重なった
          ? `${重なった} 件とも、すでにこの端末にありました。`
          : "足すものがありませんでした。";
      // 読み込み直しで、また同じことを言わないように落とす。
      const u = new URL(location.href);
      u.searchParams.delete("added");
      u.searchParams.delete("same");
      history.replaceState(null, "", u.pathname + u.search);
    }
  }

  // ---- 並べる ----
  //
  // ほかのタブが控えを変えたら、並べ直す（docs/adr/0065 の追記）。
  //   変わっていない行には触らない。作り直すと、読んでいる所とフォーカスが飛ぶ。
  const 空の字 = { h: document.querySelector(".list__emptyH"), p: document.querySelector(".list__emptyP") };
  空の字.無い = [空の字.h.textContent, 空の字.p.textContent];
  //   置き場そのものが使えないときだけ、理由を添える。控えが壊れているのは、設定のせいではない。
  空の字.読めない = [KonjakuAnswer.SAVE.読めない, store ? ""
    : "この端末では、保存した場所を覚えておけません（ブラウザの設定によります）。"
      + "地図で保存しても、ここには並びません。"];

  const 行の中身 = (r) => {
    // 外から来た字は、組み立てる前に 1 か所で通す。
    //   条件の中で生の値に触ると、出しているのか確かめているのかが読めない。
    //   区分が無い行もあるので、空を落としてから 1 本の字にする。
    const 名 = esc(r.name ?? "地図から選んだ場所");
    const 添え = esc([KonjakuWhen.text(r.at), r.value].filter(Boolean).join("　"));
    // 保存したときの明治期の区分。控えていない行は出さない（字は answer.js が持つ）。
    //   区分名は 1 かたまりで折る（狭い幅で「河川・湖沼・／海面」と割らない）。
    const 昔 = KonjakuAnswer.savedPast(r.meiji);
    return `<span class="list__body">`
      + `<span class="list__name">${名}</span>`
      + (昔 ? `<span class="list__past">${esc(昔.名乗り)}`
          + `<span class="list__past-v">${esc(昔.区分)}</span></span>` : "")
      + `<span class="list__meta">${添え}</span>`
      + `</span><span class="list__go" aria-hidden="true">${狭い幅.狭い() ? "地図で見る" : "深く読む"} →</span>`;
  };

  // 行そのものが 1 つの押し先。行の中に別の押し先を置かない。
  //   同じ場所の行（行き先が同じ）は使い回し、字が変わったときだけ中を書き換える。
  let 行たち = [];   // { href, li, a, 字 }。並びは list と同じ
  function 行をそろえる() {
    const 残り = [...行たち];
    const 次 = list.map((r) => {
      const href = 行き先(r), 字 = 行の中身(r);
      const i = 残り.findIndex((x) => x.href === href);
      let 行 = i < 0 ? null : 残り.splice(i, 1)[0];
      if (!行) {
        行 = { href, li: document.createElement("li"), a: document.createElement("a"), 字: null };
        行.a.className = "list__a";
        行.a.setAttribute("href", href);
        行.li.append(行.a);
      }
      if (行.字 !== 字) { 行.a.innerHTML = 字; 行.字 = 字; }
      return 行;
    });
    for (const x of 残り) x.li.remove();
    次.forEach((x, i) => { if (items.children[i] !== x.li) items.insertBefore(x.li, items.children[i] ?? null); });
    行たち = 次;
  }

  // 控えを読み直して、画面を合わせる。読めたかを返す。
  function 合わせる() {
    const r = 読む();
    const 前 = 行たち;
    const 焦点 = document.activeElement;
    const 焦点の行 = 前.findIndex((x) => x.a === 焦点);
    // 画面のいちばん上に見えているもの。並べ直しても残るものから選ぶ
    const 残る = new Set(r.list.map(行き先));
    //   右に読み物が出ているときは、巻いているのは読み物なので、動かさない（read-wide.js）
    const 目印 = scrollY > 0 && codeEl.hidden && !document.body.classList.contains("is-reading")
      ? [...前.filter((x) => 残る.has(x.href)).map((x) => x.li), crossDev]
        .find((el) => el.getBoundingClientRect().bottom > 0) : null;
    const 前の位置 = 目印?.getBoundingClientRect().top;

    list = r.list;
    行をそろえる();
    const 在る = list.length > 0;
    $("listN").textContent = 在る ? `${list.length} 件` : "";
    $("listNote").hidden = !在る;
    // 1 件も無いうちは出さない（渡すものが無い）。出ている板も閉じる。
    crossDev.hidden = !在る;
    $("crossDevNote").hidden = !在る;
    if (!在る) { codeEl.hidden = true; 狭い幅.板を合わせる(); }
    // 1 件も無い。空白にしない。何をすれば並ぶかを言う。
    //   読めなかったときは、別のことを言う（「無い」と言わない）。
    $("listEmpty").hidden = 在る;
    // 置けない・控えが壊れているときは、受け取っても残らないので、受け取り口へ誘わない
    $("takeLink").hidden = !r.書ける;
    [空の字.h.textContent, 空の字.p.textContent] = r.ok ? 空の字.無い : 空の字.読めない;
    空の字.p.hidden = !空の字.p.textContent;

    // 見ている位置を保つ。上に行が増えたり減ったりしたぶんだけ、巻き直す。
    if (目印 && !目印.hidden) scrollBy(0, 目印.getBoundingClientRect().top - 前の位置);
    // 選んでいたものが消えたら、近くの行へ移す。1 件も無ければ、地図へ戻る道へ。
    if (焦点 && 焦点 !== document.body && (!焦点.isConnected || 焦点.closest("[hidden]")))
      (行たち[Math.min(Math.max(焦点の行, 0), 行たち.length - 1)]?.a ?? 戻る道()).focus({ preventScroll: true });
    return r.ok;
  }
  合わせる();
  狭い幅.幅が変わったら(合わせる);   // 行き先と字が幅で違う

  // ---- 別の端末へ手渡す ----
  //
  // サーバに置かない（docs/adr/0048）。URL に載せて渡す。
  //   要るものが何も無く、言えなくなることが 1 つも無い。そこが 5 段目（同期）との違い。
  // 詰め方と混ぜ方は saved.js の 1 か所。ここは口を呼ぶだけ。
  //
  // 圧縮はブラウザの CompressionStream。無い環境では生で渡す（件数は減るが渡せる）。
  //   実測（2026-08-29・test/check/saved.mjs）: 名前つき 50 件で 生 5521 文字 → 圧縮 941 文字。
  //   字への直し方（base64url）は saved.js が持つ。ここで書き直さない。
  //     渡す側と受け取る側で食い違うと、例外にならず「読めない」だけが返る。
  const 圧縮 = async (text) => {
    if (!globalThis.CompressionStream) throw new Error("圧縮できない");
    const s = new Blob([text]).stream().pipeThrough(new CompressionStream("gzip"));
    return S.bytes2b64(new Uint8Array(await new Response(s).arrayBuffer()));
  };
  const 解凍 = async (text) => {
    const s = new Blob([S.b642bytes(text)]).stream()
      .pipeThrough(new DecompressionStream("gzip"));
    return await new Response(s).text();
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
    合わせる();
    if (!list.length) return null;
    const t = await S.toText(list, globalThis.CompressionStream ? 圧縮 : null);
    return `${location.origin}/take#${t}`;
  }

  // 渡せる長さの上限。実測で決めている（2026-08-29・Chromium・tmp/measure-urllen.mjs）。
  //   50 件 1168 文字 / 100 件 2033 / 500 件 9172 / 700 件 12829 まで開けた。
  //   1000 件 18172 文字で 431（配信側のヘッダ上限。16KB）。
  //   ⚠ 以前は 2000 文字で止めていた。実測の 6 分の 1 で、100 件の手前で止まっていた。
  //     止めていたのは受け取る側ではなく、こちらの自主規制だった。
  //   ⚠ 12000 にするのは、配信の 16KB より手前で止めるため。
  //     受け取る側（LINE やメール）が折り返すかどうかは測っていない。だから余白を残す。
  const 渡せる長さ = 12000;

  // ---- 合言葉（引換券）----
  //
  // 渡す側の端末が出して、受け取る側で打つ。本人確認ではない。荷物の引換券。
  //   預けるのは saved.js が詰めた 1 本の字。サーバは中を読まない（docs/sync-api.md）。
  //
  // 残り時間の文は、サーバが返す ttl_sec から作る。ここに分数を直書きしない。
  //   直書きすると、設定を変えたとき画面だけ前の数字のまま残る。
  const 分で言う = (sec) => {
    const m = Math.round(sec / 60);
    return m >= 1 ? `${m} 分` : `${Math.max(1, Math.round(sec))} 秒`;
  };

  function 板を出す({ url, word, note, リンクを開く }) {
    codeUrl.textContent = url ?? "";
    codeWord.textContent = word ?? "";
    codeBody.hidden = !word;          // 合言葉が無いときは、住所も出さない
    codeNote.textContent = note ?? "";
    codeAlt.open = !!リンクを開く;
    codeEl.hidden = false;
    狭い幅.板を合わせる();
    // 板へ移す。ボタンに残すと、読み上げでは板が出たことが分からない。閉じるとボタンへ戻る
    codeEl.focus({ preventScroll: true });
  }

  crossDev.addEventListener("click", async () => {
    合わせる();   // 預けるのは、いまの控え（handUrl と同じ）
    if (!list.length) return;
    crossDevText.textContent = "用意しています";
    let 結果 = null;
    try {
      const payload = await S.toText(list,
        globalThis.CompressionStream ? 圧縮 : null);
      const res = await fetch("/api/handoff", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ payload }),
      });
      if (res.ok) 結果 = await res.json();
      else 結果 = { だめ: res.status };
    } catch { 結果 = { だめ: "通信" }; }
    crossDevText.textContent = "別の端末に共有";
    if (!list.length) return;   // 待つあいだに 1 件も無くなった

    if (結果?.code) {
      // 受け取り口の住所。打ち写すものなので、scheme は出さない
      板を出す({
        url: `${location.host}/take`,
        word: 結果.code,
        note: `${分で言う(結果.ttl_sec ?? 300)}で使えなくなります。`
          + "そのあとは、もう一度押すと新しく出ます。",
        リンクを開く: false,
      });
      return;
    }
    // 合言葉を出せなかった。できることから言う（CLAUDE.md §4-1）。
    //   代わりの道（リンク）は畳んである。ここでは開いて見せる。
    //   ⚠ 「取得できませんでした」と書かない。利用者の回線の話に読める。
    板を出す({
      url: null, word: null,
      note: 結果?.だめ === "通信"
        ? "いまは合言葉を出せませんでした。下のリンクなら、通信が戻らなくても渡せます。"
        : "いまは合言葉を出せませんでした。下のリンクで渡せます。"
          + "この端末に保存した場所は、そのままです。",
      リンクを開く: true,
    });
  });

  $("codeClose").addEventListener("click", () => {
    codeEl.hidden = true;
    狭い幅.板を合わせる();
    crossDev.focus();
  });

  let handTimer = null;
  handOut.addEventListener("click", async () => {
    const url = await handUrl();
    if (!url) return;
    if (url.length > 渡せる長さ) {
      // 何件なら渡せるかは言えない（1 件あたりの長さは名前の長さで変わる）。
      //   だから「減らす」とだけ言う。数を出すと、その数で必ず渡せるように読める。
      handOutText.textContent = "件数が多くて渡せません";
      clearTimeout(handTimer);
      handTimer = setTimeout(() => { handOutText.textContent = "リンクを作って送る"; }, 3000);
      return;
    }
    const 言う = (t) => {
      handOutText.textContent = t;
      clearTimeout(handTimer);
      handTimer = setTimeout(() => { handOutText.textContent = "リンクを作って送る"; }, 2600);
    };
    // 送る口。⚠ URL だけを渡す。題も説明も付けない（2026-08-31 に外した）。
    //   付けていたときは、共有シートの先で題・説明・URL がつながり、
    //   貼っても開けなかった（Owner が実機で 2 度踏んだ。2 度目は URL の末尾に字が付いていた）。
    //   つなぎ方は受け取ったアプリが決めるので、こちらでは前にも後ろにも置けない。
    //   このリンクは自分あてに送るもの（画面がそう言っている）。説明する相手がいない。
    //   場所を送る口（#share）も、前から URL だけを渡している。そちらに揃えた。
    if (navigator.share) {
      try { await navigator.share({ url }); return; }
      catch (e) { if (e?.name === "AbortError") return; }
    }
    // 共有シートが無い端末（PC の多く）。ここは写すしかない。
    try { await navigator.clipboard.writeText(url); 言う("リンクを写しました"); }
    catch { 言う("この端末では写せません"); }
  });

  // 写す口。⚠ URL だけを写す。題も説明も付けない。
  //   共有シートの「コピー」で貼っても開けない、という報告から分けた（2026-08-30）。
  let copyTimer = null;
  handCopy.addEventListener("click", async () => {
    const url = await handUrl();
    if (!url) return;
    const 言う = (t) => {
      handCopyText.textContent = t;
      clearTimeout(copyTimer);
      copyTimer = setTimeout(() => { handCopyText.textContent = "リンクだけを写す"; }, 2600);
    };
    if (url.length > 渡せる長さ) { 言う("件数が多くて渡せません"); return; }
    try { await navigator.clipboard.writeText(url); 言う("写しました"); }
    catch { 言う("この端末では写せません"); }
  });

  // 受け取るのは /take だけ（2026-08-30。Owner 判断）。
  //   前はここにも板があり、リンクで来た人を地図の上で受けていた。
  //   同じ問いに答える画面が 2 つあると、片方だけ直る。実際にそうなった
  //   （URL の掃除が「いまはしない」にしか無かった）。
  //   だから手渡しのリンクも /take へ向ける（下の handUrl）。

  // ほかのタブが控えを変えたとき。
  //   「戻る」で画面がそのまま返ってきたときは、しまわれていた間の知らせが届かないので、読み直す。
  addEventListener("storage", (e) => { if (e.key === S.KEY || e.key === null) 合わせる(); });
  addEventListener("pageshow", (e) => { if (e.persisted) 合わせる(); });

  // ---- 計測 ----
  //   開いたことだけを数える。何件あるか・どこを保存したかは送らない。
  //   ⚠ 1 件以上でも、0 件でも、読めなくても、必ずここを 1 回だけ通す（合わせる の中に置かない）。
  //     前は 1 件以上のとき手前で抜けていて、その人の分が届いていなかった（docs/adr/0102 の追記）。
  Konjaku計測.起こす("page_load", { page: "saved" });
})();
