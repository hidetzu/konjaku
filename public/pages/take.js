// 受け取り口。合言葉を打つか、リンクで来ると、別の端末で保存した場所を受け取る。
//
// 同じ場所かどうかの判定、混ぜ方、地図、年代は、ここでは扱わない。
//
// 見せてから押してもらう一歩は置かない。合言葉は自分で 8 文字を打つし、リンクも自分で押している。
//   何を足したかは、進んだ先の一覧で字にする。押したあとに何が起きたかは必ず言う。
import { createButton } from "../components/button/button.js";
import * as KonjakuTelemetry from "../source/measure/measure-send.js";
import * as KonjakuSaved from "../source/saved/saved-places.js";
import * as KonjakuStatic from "../source/static-json.js";
import * as KonjakuAnswer from "../text/answer.js";

(() => {
  const $ = (id) => document.getElementById(id);
  const form = $("recvForm"), input = $("recvIn"), go = $("recvGo");
  const lead = $("recvLead"), said = $("recvSaid");
  const again = $("recvAgain"), why = $("recvWhy"), hint = $("recvHint");
  const got = $("recvGot"), gotTitle = $("gotTitle"), gotBody = $("gotBody");
  const S = KonjakuSaved;

  // 置き場が読めないことと、1 件も無いことは違う。読めないときだけ断る。
  const store = (() => {
    try { const t = globalThis.localStorage; t.getItem(S.KEY); return t; } catch { return null; }
  })();

  // 解凍はブラウザが持つ。保存の計算の側に持たせると、検査がブラウザ抜きで回せない。
  const decompress = async (text) => {
    const bytes = S.b642bytes(text);
    const s = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
    return await new Response(s).text();
  };

  // 打ち写しの揺れを吸収する。大文字と小文字は区別せず、区切りは落とす。
  //   これは画面がそう言っているので、ここで必ず守る。
  const normalize = (s) => String(s ?? "").replace(/[\s-]/g, "").toUpperCase();

  // URL から荷物を落とす。読み込み直しで、また同じことが起きないように。
  //   残ると、履歴とアドレス欄に荷物が残り、そのまま共有すると場所を配る。
  const cleanUrl = () => {
    if (!location.hash) return;
    const u = new URL(location.href);
    history.replaceState(null, "", u.pathname + u.search);
  };

  // 同じ理由が続いても読み上げられるように、字を入れ直す（textContent は、同じ字だと何も起きない）
  const setText = (el, t) => el.replaceChildren(document.createTextNode(t));

  // 押したあとに何が起きたかを、必ず字で言う。
  const say = (t) => { said.hidden = !t; setText(said, t ?? ""); };

  // 受け取れなかったとき。できることから書く。
  //   手順は、どの理由でも同じ。やることが同じだから。違うのは理由だけ。
  //   打った字は、いつも残す。1 字の打ち間違いで、全部を打ち直させない。
  //     打った合言葉では受け取れないとき → 全部選んでおく。打てば入れ替わり、触れれば 1 字だけ直せる
  //     その合言葉のまま、押し直せるとき（もう一度） → 欄は触らず、「受け取る」へ
  //   手順 = false は、押し直すだけでよいとき。出し直してもらう手順は出さず、理由だけを言う。
  function toReissue(reason, { canRetry = false, steps: shouldShowSteps = true } = {}) {
    got.hidden = true;
    say(shouldShowSteps ? null : reason);
    again.hidden = !shouldShowSteps;
    if (shouldShowSteps) {
      setText(why, reason);
      hint.textContent = "大文字と小文字は区別しません。";
    }
    if (canRetry) { go.focus(); return; }
    input.setAttribute("aria-invalid", "true");
    input.focus();
    input.select();
  }
  input.addEventListener("input", () => input.removeAttribute("aria-invalid"));

  // 1 つ前の画面が一覧か。分からないときは、違うとみなす。
  const cameFromList = () => {
    try {
      const n = globalThis.navigation;
      const previousUrl = n?.currentEntry ? n.entries()[n.currentEntry.index - 1]?.url
        : history.length > 1 ? document.referrer : "";
      return !!previousUrl && new URL(previousUrl).origin === location.origin && /^\/saved(\.html)?$/.test(new URL(previousUrl).pathname);
    } catch { return false; }
  };

  // 一覧から来た人は、その一覧へ戻す。置き換えて進むと、一覧が 2 つ並び、次の「戻る」が空振りする。
  //   数は、このタブの置き場で渡す（一覧が 1 回読んで消す）。使えないときと、戻れなかったときは、URL に載せて進む。
  function proceed(stepCount) {
    const replace = () => location.replace(`./saved?${stepCount}`);
    if (!cameFromList()) return replace();
    try { sessionStorage.setItem("konjaku.received", stepCount); } catch { return replace(); }
    const fallbackTimer = setTimeout(() => { sessionStorage.removeItem("konjaku.received"); replace(); }, 1000);
    addEventListener("pagehide", () => clearTimeout(fallbackTimer), { once: true });
    history.back();
  }
  $("phoneBack").addEventListener("click", (e) => {
    if (e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || !cameFromList()) return;
    e.preventDefault();
    history.back();
  });

  // 受け取っているあいだの印。リンクで来たときは押していないので、ボタンは知らない。
  //   disabled にすると焦点が外れるので、押せないことは aria-disabled で伝える。
  let isReceiving = false;
  const setReceiving = (value) => {
    isReceiving = value;
    if (value) go.setAttribute("aria-disabled", "true"); else go.removeAttribute("aria-disabled");
  };

  // 受け取ったものを足して、一覧へ進む。
  //   置けなかったときだけ、この画面に留まる。/saved は localStorage から作るので、
  //   置けていなければ何も並ばない。黙って空の一覧へ送ると「消えた」と読める。
  async function addAndProceed(list) {
    again.hidden = true;
    say(null);
    setReceiving(true);   // 順番を待つあいだに、もう一度受け取らない
    let r = null, result = null;
    try { if (store) result = await S.change(store, (current) => (r = S.merge(current, list)).list); }
    finally { setReceiving(false); }   // 例外が出たときも、押せないまま残さない
    cleanUrl();

    if (!result?.ok) {
      got.hidden = false;
      gotTitle.textContent = KonjakuAnswer.SAVE.cannotSave;
      // 置き場が使えない・前の控えが壊れている・書けない（空き不足など）を分ける。
      //   書けない理由はこちらから分からないので、見出しだけにする。空の段落は残さない。
      gotBody.textContent = !store ? KonjakuAnswer.SAVE.cannotRemember
        : !result.list ? KonjakuAnswer.SAVE.failed : "";
      gotBody.hidden = !gotBody.textContent;
      form.hidden = true;
      lead.hidden = true;
      hint.hidden = true;
      return;
    }

    // 何が起きたかは、進んだ先で言う。
    //   戻ったときにこの画面へ戻らないようにする。戻れると二重に足しうる。
    proceed(`added=${r.added}&same=${r.duplicated}`);
  }

  // リンク（#）で来た人。合言葉は要らない。荷物が URL に載っている。
  //   ? には載せない。クエリは HTTP のリクエスト行に載るので、開いた瞬間に配信元へ届く。
  async function receiveByLink() {
    const t = location.hash.slice(1);
    if (!t) return false;
    const list = await S.fromText(t, decompress).catch(() => null);
    if (!list) {
      // 読み取れなかった。「無い」とも「0 件」とも言わない。
      //   ここは合言葉を出し直しても解けない（リンクが壊れている）ので、字を分ける。
      again.hidden = false;
      why.textContent = "このリンクは読み取れませんでした。"
        + KonjakuAnswer.SAVE.asIs;
      cleanUrl();
      return true;
    }
    addAndProceed(list);
    return true;
  }

  async function receiveByCode() {
    if (isReceiving) return;
    const code = normalize(input.value);
    if (!code) { input.focus(); return; }
    setReceiving(true);
    button.update({ text: "受け取っています" });
    let result = null;
    try {
      const res = await fetch(`/api/handoff/${encodeURIComponent(code)}`, { signal: AbortSignal.timeout(KonjakuStatic.HANDOFF_CODE_TIMEOUT_MS) });
      result = { status: res.status, body: res.ok ? await res.json() : null };
    } catch { result = { status: 0, body: null }; }
    setReceiving(false);
    button.update({ text: "受け取る" });

    // 読めなかったことを、「無い」と言わない。
    if (result.status === 410) {
      toReissue("この合言葉は、時間を過ぎたので使えません。");
      return;
    }
    if (result.status === 404) {
      // 打ち間違いと、期限切れの 2 回目が、同じところへ来る。言い切らない。
      toReissue("この合言葉は使えません。"
        + "時間を過ぎたか、打ち間違いかもしれません。");
      return;
    }
    if (result.status === 429) {
      toReissue("続けて試したので、しばらく受け取れません。少し待ってから、もう一度お試しください。", { canRetry: true });
      return;
    }
    if (result.status !== 200 || !result.body?.payload) {
      // 返事が来なかっただけなら、合言葉はまだ使える。押し直すだけで受け取れる。
      //   サーバは受け取られても消さない。途中まで届いていても、もう一度受け取れる。
      toReissue(`いまは受け取れませんでした。${KonjakuAnswer.SAVE.asIs}`, { canRetry: true, steps: !!result.status });
      return;
    }
    const list = await S.fromText(result.body.payload, decompress).catch(() => null);
    if (!list) {
      // 字は届いたが読めなかった。「0 件だった」と言わない。
      toReissue("受け取った中身を読み取れませんでした。"
        + KonjakuAnswer.SAVE.asIs);
      return;
    }
    await addAndProceed(list);
  }
  // 欄で Enter を押したときも、ブラウザが先にボタンの click を起こす。submit では、画面が移るのを止めるだけ
  const button = createButton(go, { onPress: receiveByCode });
  form.addEventListener("submit", (e) => e.preventDefault());

  // 起動時。リンクで来ていれば、合言葉を待たずに受ける。
  receiveByLink();
  KonjakuTelemetry.track("page_load", { page: "take" });
})();
