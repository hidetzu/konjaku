// 帰宅後の深掘り画面（/deep）。
//
// 散歩中の画面（top.js）とは、問いも時間も違う（docs/adr/0048）。
//   散歩中  ここは昔なんだった？  5 秒   地図が主役
//   帰宅後  なぜこうなった？      10 分  読み物
//
// ⚠ 地図を持たない。ここは読む画面。場所は URL から受け取る。
// ⚠ 取得は land.js / verify.js の 1 か所から。作り直さない（CLAUDE.md §3）。
//
// 1 つの読み物は、1 つの器（<article>）と 1 つの場所で決まる。
//   使うのは 2 か所。この画面（/deep）と、広い幅の /saved の右側（read-wide.js）。
//   場所を替えるときは、器ごと新しくする。遅れて届いた前の場所の答えは、
//   外した器にしか書けないので、いまの場所に混ざらない。
//   器の外（document・URL）には触らない。計測も、知らせるだけで、送るかは呼び手が決める。
globalThis.KonjakuDeep = function (root, arg, 口) {
  "use strict";
  const { 戻る道, 境目を数える } = 口 ?? {};

  const $ = (id) => root.querySelector(`#${id}`);
  const { esc } = window.KonjakuEsc ?? { esc: (s) => s };
  const backEl = $("back"), placeEl = $("place"), glossEl = $("gloss"), termEl = $("term");
  const glossSrcEl = $("glossSrc"), glossSubEl = $("glossSub"), glossNoteEl = $("glossNote");
  const whySec = $("whySec"), whyEl = $("why");
  const groundSec = $("groundSec"), groundH = $("groundH"), groundScope = $("groundScope");
  const groundEl = $("ground"), groundFrom = $("groundFrom"), groundNote = $("groundNote");
  const groundMore = $("groundMore");
  const nearSec = $("nearSec"), nearEl = $("near"), nearMap = $("nearMap"), nearItems = $("nearItems");
  const borderNote = $("borderNote"), monLead = $("monLead"), nearFrom = $("nearFrom");
  const farFold = $("farFold"), farLead = $("farLead"), farItems = $("farItems"), farNote = $("farNote");
  const yearsFold = $("yearsFold"), yearsLead = $("yearsLead"), yearsEl = $("years");
  const yearsMiss = $("yearsMiss"), yearsFrom = $("yearsFrom"), nearNote = $("nearNote");
  const readSec = $("readSec"), readEl = $("read"), readMiss = $("readMiss");
  const timeSec = $("timeSec"), timeLead = $("timeLead"), timeNote = $("timeNote"), timeMiss = $("timeMiss");
  const photo = $("photo"), photoThen = $("photoThen"), photoNow = $("photoNow"), photoEras = $("photoEras");
  const aroundFold = $("aroundFold"), aroundLead = $("aroundLead"), aroundMiss = $("aroundMiss");
  const sharesEl = $("shares"), aroundNote = $("aroundNote");

  // 1 行を出す。空なら、行ごと隠す（中身の無い枠を残さない）。
  const 言う = (el, 字) => { el.textContent = 字; el.hidden = !字; };
  // 押すと開く 1 段。見出しは、読まなくても中身が分かる字にする。
  const 畳む = (見出し, 中) => {
    const d = document.createElement("details"); d.className = "fold";
    const s = document.createElement("summary"); s.textContent = 見出し;
    d.append(s, ...中);
    return d;
  };

  // 戻る道。入口が 3 つあるので、行き先を名指しできない。
  //   地図 → ここ         地図へ戻るのが自然
  //   保存の一覧 → ここ   一覧へ戻るのが自然
  //   共有リンクで直接    どちらでもない。「もどる」は嘘になる
  //
  // 同じサイトから来たかは document.referrer で分かる。history.length では分からない
  //   （実測 2026-08-30: 直接ひらいても 2 になる）。
  // 戻る道。同じ形を保存の一覧も持つので、back.js の 1 か所に出した（2026-09-01）。
  const 地図へ = (() => {
    let 覚え = null;
    try { 覚え = sessionStorage.getItem(KonjakuPlaceArg.MEMORY); } catch { /* 使えない端末では、場所つきで戻す */ }
    return KonjakuPlaceArg.mapUrl(arg, 覚え);
  })();
  戻る道?.(backEl, 地図へ);

  // 保存した控えから、この地点の名前を引く。控えの形は saved.js が持つ。
  //   名前が無いこともある（地理院に聞けなかった保存）。そのときは黙る。
  function nameOf(lon, lat) {
    try {
      const r = KonjakuSaved.load(localStorage);
      const hit = r.ok ? KonjakuSaved.findAt(r.list, lon, lat) : null;
      return hit?.name ?? null;
    } catch { return null; }
  }

  async function draw() {
    if (arg.state !== "ok") {
      // 場所が無い／読めない。どちらも「その場所が存在しない」ではない（place-arg.js）
      glossEl.textContent = arg.state === "bad"
        ? "この住所は読み取れませんでした"
        : "場所が選ばれていません";
      placeEl.textContent = "";
      whySec.hidden = true;
      return;
    }
    const { lon, lat } = arg;
    const 名 = nameOf(lon, lat);
    placeEl.textContent = 名 ?? KonjakuAnswer.WHERE.map;

    // 見出しは「問いへの近さ」順（docs/adr/0075）。散歩中の画面と同じ規則を使う。
    //   同じ場所で、トップは「ここは 田 でした」、ここは「ここは、川や海が…」だった。
    //   land.js が覚えているので、取りに行く回数は増えない。
    // ⚠ 正規化済みを受け取る（2026-10-03。`docs/adr/0109`）。⚠ ここで生の返りを解釈しない
    const 明治期の約束 = KonjakuLand.meijiAnswer(lon, lat);
    const t = await KonjakuLand.terrain(lon, lat).catch(() => null);
    if (!t || t.state === Konjaku.STATE.UNREACHABLE) {
      glossEl.textContent = KonjakuAnswer.MAP.読めない;
      whySec.hidden = true;
      return;
    }
    if (!t.ok || !t.value) {
      glossEl.textContent = KonjakuAnswer.MAP.地形が無い;
      whySec.hidden = true;
      return;
    }
    // 言葉は answer.js / words.js から借りる。ここで書かない（domain.md）
    // ⚠ 何に落とすかは land.js が決めている（掟 6。⚠ 前はここと top.js の 2 か所にあった）
    const meiji = await 明治期の約束;
    const { label, head, sub, 断り, 結び = "" } =
      KonjakuAnswer.lines({ terrain: t.value, meiji, 広い区分: !t.fine });
    glossSrcEl.textContent = label; glossSrcEl.hidden = !label;
    glossEl.replaceChildren(head.slice(0, head.length - 結び.length));
    if (結び) {   // 「でした」の途中で折らない（地図の答えと同じ）
      const b = document.createElement("span");
      b.className = "ans__end"; b.textContent = 結び;
      glossEl.append(b);
    }
    glossSubEl.textContent = sub; glossSubEl.hidden = !sub;
    // 答えの限界。字は answer.js が持つ（ここでは書かない）。
    glossNoteEl.textContent = 断り; glossNoteEl.hidden = !断り;
    termEl.textContent = KonjakuAnswer.landTerm(t.value);
    drawTime(lon, lat);
    drawWhy(lon, lat, t, meiji);
    drawGround(lon, lat);
    drawNear(lon, lat);
    drawAround(lon, lat);
    drawYears(lon, lat);
    drawRead(lon, lat, t);
  }

  // 1 回の深掘りで 1 回だけ数える（⚠ 同じ地点を数え直さない）。
  //   ⚠ 画面が再描画されても、⚠ 分母が水増しされないようにする。
  let 数えた = false;
  const 数える = (判定) => {
    if (数えた) return;
    数えた = true;
    境目を数える?.(判定);
  };

  // 近くにあるもの ── 土地の境目と、災害の碑。
  //   小さい地図に番号で示し、下に同じ番号で、名前と、ここからの距離を言う。
  //   地図に入らない碑は「少し遠い碑」に畳む。
  //
  //   ⚠ 碑があることと、この場所が被災したことは別。だから断りを必ず添える。
  //     碑が 1 つも無いときも黙らない（掟 §1）。
  //   ⚠ 地形分類が無い土地では、境目は何も言わない（2026-09-05。できないことから書き始めない）。
  //   ⚠ 災害の名と種別は、出典の字をそのまま出す。年を 1 つに丸めない（「(1884、他)」もある）。
  //   ⚠ 距離は、選んだ場所から測っている。「現在地から」とは言わない。
  const 被災の断り = KonjakuAnswer.MONUMENT_NOTE;
  const 番号の地図 = { z: 16, 幅: 480, 高: 360, 余白: 24 };   // 東京で約 930m × 700m

  async function drawNear(lon, lat) {
    const 取る = (p) => KonjakuStatic.取る(p)
      .then((r) => (r.state === "ok" ? r.data : Promise.reject(new Error(r.why))));
    const [b, m] = await Promise.all([
      Konjaku.border(lon, lat).catch(() => null),
      KonjakuMonument.nearby(lon, lat, 取る).catch(() => ({ state: "unreachable", items: [] })),
    ]);
    // どの土地で成立するかを数える（2026-09-30。hidetzu/konjaku#481）。
    //   ⚠ 出せたときだけ数えると、分母が作れない。出せなかったときも送る。
    //   ⚠ 送るのは 5 通りのどれか、だけ。座標も距離も区分名も送らない。
    //   ⚠ 判定は ok でも区分名が引けないことがある（対照表が読めなかったとき）。
    数える(!b ? "読めなかった"
      : b.ok ? (b.value && b.from ? "ok" : "読めなかった")
      : (b.why && globalThis.KonjakuMeasure?.BORDERS?.has(b.why)) ? b.why
      : "読めなかった");

    const B = KonjakuAnswer.BORDER, km = KonjakuAnswer.距離の字;
    const 境目 = b?.ok && b.value && b.from
      ? { 点: b.点, m: b.m, 名: B.名(b.value), 行: [B.的(b.方角, b.m)] } : null;
    const 碑 = m.items.map((it) => ({
      点: [it.lon, it.lat], m: it.distM, 名: it.name,
      行: [KonjakuAnswer.MONUMENT.ここから(it.distM),
        // <br> は改行の印。消すと 2 つの文がつながる
        `${it.disasterName.replace(/<br>/g, " ").trim()}　［${it.disasterKind}］`,
        // 碑の建立年。災害の年ではない（混同させない）
        ...(it.builtYear ? [KonjakuAnswer.MONUMENT.建てた年(it.builtYear)] : [])],
    }));

    const { 入る, 入らない, 枠 } = 地図に入れる(lon, lat, [...(境目 ? [境目] : []), ...碑].sort((x, y) => x.m - y.m));
    // 境目は畳まない。地図に入らないときは、番号なしで並べる
    nearItems.replaceChildren(...入る.map((x, i) => まわりの行(x, i + 1)),
      ...入らない.filter((x) => x === 境目).map((x) => まわりの行(x)));
    const 遠い碑 = 入らない.filter((x) => x !== 境目);
    nearEl.hidden = !nearItems.children.length;
    nearMap.hidden = !入る.length;
    if (入る.length) nearMap.innerHTML = 絵を敷く({ base: `${Konjaku.GSI}/pale`, ext: "png", ...枠 })
      + 番号を置く(入る, 枠.点)
      + `<span class="near__here" style="left:${枠.点.左}%;top:${枠.点.上}%"></span>`
      + 出典の札;
    farFold.hidden = !遠い碑.length;
    farLead.textContent = `少し遠い碑（${遠い碑.length} つ）`;
    farItems.replaceChildren(...遠い碑.map((x) => まわりの行(x)));

    // 区分の境目であって、現地の見た目の境目ではない。読めなかったときは、そう言う
    言う(borderNote, 境目 ? B.断り
      : !b || b.ok || b.state === Konjaku.STATE.UNREACHABLE ? B.読めない : "");
    言う(monLead, m.state === "unreachable"
      ? KonjakuAnswer.MAP.碑を読めない
      : !碑.length ? `${km(KonjakuMonument.半径M)}以内に、この資料の碑はありません`
      : 碑.length > 遠い碑.length ? 被災の断り : "");
    // 断りは、碑の在る所に置く。碑が「少し遠い碑」にだけ在るときは、その中で言う
    言う(farNote, 碑.length && 碑.length === 遠い碑.length ? 被災の断り : "");
    言う(nearFrom, [境目 ? B.出典 : "",
      m.state === "unreachable" ? "" : KonjakuAnswer.MONUMENT.出典].filter(Boolean).join("　"));
    nearSec.hidden = false;
  }

  // 番号は、その場所に置く。選んだ場所に近いものだけ、外へずらして、元の場所と線で結ぶ。
  //   境目は 10m ほどのこともある。その場所に置くと、選んだ場所の点か番号のどちらかが読めない。
  function 番号を置く(並び, ここ) {
    const { 幅, 高 } = 番号の地図;
    // 地図の px で測る。地図がいちばん狭い（約 296px）ときの大きさで見れば、広いときも重ならない
    const rem = parseFloat(getComputedStyle(root.ownerDocument.documentElement).fontSize) * 幅 / 296;
    const 離す = 1.5, 番号の幅 = 1.75 * rem;
    const 所 = (p) => [p.左 / 100 * 幅, p.上 / 100 * 高], [hx, hy] = 所(ここ);
    const 置く所 = 並び.map(所), 線 = [];
    const 番 = 並び.map((x, i) => {
      const [px, py] = 置く所[i], 遠さ = Math.hypot(px - hx, py - hy);
      let a = 0, b = 0;
      if (遠さ < 離す * rem) {
        // 外向きか、その左右。ほかの番号からいちばん遠い向きにする（外向きだけだと、別の番号に乗ることがある）
        const 先 = ([u, v]) => [px + u * 離す * rem, py + v * 離す * rem];
        const 空き = (向き) => Math.min(番号の幅, ...置く所.filter((_, j) => j !== i)
          .map(([qx, qy]) => Math.hypot(先(向き)[0] - qx, 先(向き)[1] - qy)));
        const [u, v] = 遠さ ? [(px - hx) / 遠さ, (py - hy) / 遠さ] : [0, -1];
        const 向き = [[u, v], [-v, u], [v, -u]].reduce((p, q) => (空き(q) > 空き(p) ? q : p));
        置く所[i] = 先(向き);   // 次の番号は、ずらした先を避ける
        [a, b] = 向き;
        線.push(`<span class="near__lead" style="left:${x.左}%;top:${x.上}%;transform:rotate(${Math.atan2(b, a).toFixed(3)}rad)"></span>`);
      }
      const ずらす = (n) => `${(n * 離す).toFixed(3)}rem`;
      return `<span class="near__no" style="--x:calc(${x.左}% + ${ずらす(a)});--y:calc(${x.上}% + ${ずらす(b)})">${i + 1}</span>`;
    });
    return 線.join("") + 番.join("");
  }

  const まわりの行 = (x, 番) => {
    const li = document.createElement("li"); li.className = "near__item";
    if (番) {
      const n = document.createElement("span"); n.className = "near__no"; n.textContent = 番;
      li.append(n);
    }
    const 体 = document.createElement("div"); 体.className = "near__body";
    const 足す = (cls, t) => { const p = document.createElement("p"); p.className = cls; p.textContent = t; 体.append(p); };
    足す("near__name", x.名);
    for (const t of x.行) 足す("near__line", t);
    li.append(体);
    return li;
  };

  // 近い順に、地図へ入るだけ入れる。選んだ場所は、必ず入れる。
  //   入りきらないときは、真ん中をずらす（縮尺は変えない。字の大きさが場所ごとに変わるため）。
  function 地図に入れる(lon, lat, 並び) {
    const { z, 幅, 高, 余白 } = 番号の地図;
    const 画素 = (lo, la) => { const t = Konjaku.tileOf(lo, la, z); return [t.x * 256 + t.px, t.y * 256 + t.py]; };
    const ここ = 画素(lon, lat);
    let 左 = ここ[0], 右 = ここ[0], 上 = ここ[1], 下 = ここ[1];
    const 入る = [], 入らない = [];
    for (const x of 並び) {
      const p = Array.isArray(x.点) ? 画素(...x.点) : null;
      const n = p && [Math.min(左, p[0]), Math.max(右, p[0]), Math.min(上, p[1]), Math.max(下, p[1])];
      if (!n || n[1] - n[0] > 幅 - 余白 * 2 || n[3] - n[2] > 高 - 余白 * 2) { 入らない.push(x); continue; }
      [左, 右, 上, 下] = n; 入る.push({ x, p });
    }
    // 選んだ場所を真ん中に置き、はみ出すぶんだけ寄せる
    const 寄せる = (中, 小, 大, 長) => Math.min(Math.max(中 - 長 / 2, 大 + 余白 - 長), 小 - 余白);
    const x0 = Math.round(寄せる(ここ[0], 左, 右, 幅)), y0 = Math.round(寄せる(ここ[1], 上, 下, 高));
    const 位置 = ([x, y]) => ({ 左: (x - x0) / 幅 * 100, 上: (y - y0) / 高 * 100 });
    return { 入る: 入る.map(({ x, p }) => ({ ...x, ...位置(p) })), 入らない,
      枠: { z, x0, y0, 幅, 高, 点: 位置(ここ) } };
  }

  // この一帯の地盤と揺れ（J-SHIS）。
  //   微地形と揺れの見込みを、因果でつながない。別々の項目として並べるだけ。
  //   低い値を「安全」と読ませない。断りは必ず添える（削らない）。
  //   「無い」と「取れなかった」を分ける（docs/adr/0056）。
  async function drawGround(lon, lat) {
    groundSec.hidden = true;
    groundEl.innerHTML = ""; groundMore.replaceChildren();
    const W = KonjakuAnswer.GROUND;
    // 失敗は、番号と中身を付けて投げる。ground.js が「無い」と「取れなかった」を分けるのに要る。
    const 取る = async (u) => {
      const r = await fetch(u, { signal: AbortSignal.timeout(Konjaku.TIMEOUT_MS) });
      if (r.ok) return r.json();
      throw Object.assign(new Error(String(r.status)), { status: r.status, 中身: await r.json().catch(() => null) });
    };
    const r = await KonjakuGround.nearby(lon, lat, 取る)
      .catch(() => ({ 地盤: { state: "unreachable" }, 見込み: { state: "unreachable" } }));
    // どちらも無いなら、節ごと出さない（海の上がこれ）。黙るのではなく、
    //   そこはそもそも「この資料の対象範囲」ではない。
    if (r.地盤.state === "absent" && r.見込み.state === "absent") return;

    groundH.textContent = W.見出し;
    groundScope.textContent = W.範囲;
    groundSec.hidden = false;

    const 項 = (k, v, 弱い, 先 = groundEl) => {
      const d = document.createElement("div"); d.className = "why__item";
      const a = document.createElement("p"); a.className = "why__k"; a.textContent = k;
      const b = document.createElement("p");
      b.className = 弱い ? "why__v why__none" : "why__v"; b.textContent = v;
      d.append(a, b); 先.append(d); return d;
    };

    // 揺れやすさの値は、押すと開く。読めなかった・資料が無いときは、畳まずに言う。
    if (r.地盤.state === "ok") {
      const 中 = document.createElement("div"); 中.className = "why";
      if (r.地盤.微地形) 項(W.微地形, r.地盤.微地形, false, 中);
      if (r.地盤.増幅率 !== null) {
        const d = 項(W.増幅率, String(r.地盤.増幅率), false, 中);
        // 数字の右に、同じ行のまま目盛りを置く（行が増えない）。
        //   1.0 を基準の目印にする。目盛りの端は 3.0（J-SHIS の表層地盤で見る範囲の上）。
        //   ⚠ ここで「危険／安全」の判定はしない。値をそのまま長さにするだけ。
        const 目盛 = document.createElement("span");
        目盛.className = "scale"; 目盛.setAttribute("aria-hidden", "true");
        目盛.style.setProperty("--p", Math.max(0, Math.min(1, r.地盤.増幅率 / 3)));
        目盛.style.setProperty("--base", 1 / 3);
        d.querySelector(".why__v").append(目盛);
        // 何に対する比かを、出典の定義の言葉で言う（読み方の足場）。
        const 物差し = document.createElement("p");
        物差し.className = "scale__note"; 物差し.textContent = W.増幅率の物差し;
        d.append(物差し);
      }
      if (中.children.length) groundMore.append(畳む(W.値と読み方, [中]));
    } else {
      項(W.微地形, r.地盤.state === "absent" ? W.無い.地盤 : W.読めない.地盤, true);
    }

    if (r.見込み.state === "ok") {
      const d = 項(W.見込み, "");
      d.querySelector(".why__v").remove();
      const ul = document.createElement("ul"); ul.className = "ground__list";
      for (const x of r.見込み.段) {
        const li = document.createElement("li");
        const k = document.createElement("span"); k.className = "ground__k";
        k.textContent = W.震度(x.key);
        const v = document.createElement("span"); v.className = "ground__v";
        v.textContent = KonjakuAnswer.確率の字(x.確率);
        // 4 つの値を見くらべられるようにする。字と字のあいだの空きに置くので、行は増えない。
        //   ⚠ 読み上げからは外す（隣に同じ値の字がある）。⚠ 長さは確率そのもの。
        const 帯 = document.createElement("span");
        帯.className = "ground__bar"; 帯.setAttribute("aria-hidden", "true");
        帯.style.setProperty("--p", Math.max(0, Math.min(1, x.確率)));
        li.append(k, 帯, v); ul.append(li);
      }
      d.append(ul);
    } else {
      項(W.見込み, r.見込み.state === "absent" ? W.無い.見込み : W.読めない.見込み, true);
    }

    // 値の断りと出典は、値を 1 つでも出したときだけ
    const 値が在る = r.地盤.state === "ok" || r.見込み.state === "ok";
    groundFrom.textContent = 値が在る ? W.出典 : "";
    groundNote.textContent = 値が在る ? W.断り : "";
    groundFrom.hidden = groundNote.hidden = !値が在る;

    // 公式のハザードマップへ渡す（hidetzu/konjaku#446。docs/adr/0090）。
    //   洪水・津波・高潮・土砂災害は、こちらでは判定しない。
    //   ⚠ この節を出すときだけ置く（押しても何も無い導線を作らない。docs/adr/0026）。
    //   ⚠ 座標が読めていないときは置かない（渡す場所が無い）。
    if (!$("hazard") && arg.state === "ok") {
      const H = KonjakuAnswer.HAZARD;
      const a = document.createElement("a");
      a.id = "hazard"; a.className = "hazard";
      a.href = H.url(arg.lat, arg.lon);
      a.target = "_blank"; a.rel = "noopener";
      const k = document.createElement("span"); k.className = "hazard__k"; k.textContent = H.見る;
      const v = document.createElement("span"); v.className = "hazard__v"; v.textContent = H.添え;
      a.append(k, v);
      groundSec.append(a);
    }
  }

  // 標高。散歩中は出さないと決めてある（docs/adr/0059）。
  //   その 1 行に紙面を割く値打ちが、散歩中の判断には無かった。
  //   帰宅後は前提が違う。「なぜ液状化のリスクがあるのか」に直接効く（2026-08-29。Owner 判断）。
  //   3 状態を言い分ける。取れなかったことを「無い」と言わない。
  //   値は畳んだ中に置く。読めなかったこと、記録が無いことは、畳まずに言う。
  const 標高の行 = (e) => {
    const p = document.createElement("p");
    p.className = "elev";
    if (!e || e.state === Konjaku.STATE.UNREACHABLE) {
      p.innerHTML = `<span class="why__none">標高は、うまく読み込めませんでした</span>`;
      return { p, 在る: false };
    }
    if (!e.ok || !Number.isFinite(e.value)) {
      p.innerHTML = `<span class="why__none">この場所の標高は、記録されていません</span>`;
      return { p, 在る: false };
    }
    // 海面より低いかどうかは、そのまま言う。言い換えない
    const 低い = e.value < 0;
    p.innerHTML =
      `標高 <span class="v">${esc(e.value.toFixed(2))}m</span>`
      + (低い ? "（海面より低い）" : "")
      + `<span class="from">${esc(e.evidence?.source ?? "国土地理院")}から読んだ、この 1 点だけの値です</span>`;
    return { p, 在る: true };
  };

  // この画面が読んだ資料。どこから引いたのかを、読んだ人がたどれるようにする。
  //   「読んだもの」だと、何を読んだ話なのかが伝わらなかった（2026-08-29。Owner 指摘）。
  //   β 版も同じものを出していた。読み物としては重いので、いちばん下に置く。
  //   ⚠ 取れなかったものは、取れなかったと書く。空欄にしない（掟 §1）。
  async function drawRead(lon, lat, t) {
    const 行 = [];
    let 読めない = false;   // 読めなかった資料が 1 つでも在るか
    const 足す = (名, 中身) => 行.push(
      `<div><dt>${esc(名)}</dt><dd>${中身}</dd></div>`);
    // 生の URL を並べない（2026-09-01。Owner 指示）。
    //   仮想利用者 6 名のうち 1 名が「生 URL そのものではなく、資料名を押すと
    //   出典に行ける形だと使いやすい」と答えた。行き先は変えていないので、
    //   出典へ直接行けること（別の 1 名が挙げた利点）は失っていない。
    //
    //   資料名は、こちらで要約しない。verify.js が実際に読んでいるタイルの
    //   名乗りをそのまま書く（LFC_NAT / LFC_ART / swale / dem）。
    const リンク = (u, 名) => `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(名)}</a>`;

    // 読めなかった行は、消さずにそう言う。資料が無い（404）ときは、これまでどおり言わない（掟 §1）。
    const 読めなかった = (名) => { 読めない = true; 足す(名, `うまく${esc(KonjakuWords.UNREAD)}`); };

    const ev = t.evidence ?? {};
    if (ev.tile) 足す("いまの地形分類", `${リンク(ev.tile, "国土地理院「地形分類（自然地形）」")}<br>区分コード ${esc(String(ev.code ?? "—"))}`
      + (ev.detail ? `・${esc(ev.detail)}` : ""));
    if (ev.artificialTile) 足す(KonjakuAnswer.人の手(t.artificial),
      `${リンク(ev.artificialTile, "国土地理院「地形分類（人工地形）」")}<br>区分コード ${esc(String(ev.artificialCode ?? "—"))}`);
    else if (t.artificialUnread) 読めなかった(KonjakuAnswer.人の手());

    const m = await KonjakuLand.meijiPoint(lon, lat).catch(() => null);
    if (m?.evidence?.tile) {
      const px = m.evidence.pixel;
      足す("明治期の低湿地", `${リンク(m.evidence.tile, "国土地理院「明治期の低湿地」")}`
        + (px ? `<br>タイル ${esc(String(px[0]))}/${esc(String(px[1]))} の画素 (${esc(String(px[2]))}, ${esc(String(px[3]))})` : ""));
    } else if (KonjakuLand.明治期の答え(m).reason === "unreachable") 読めなかった("明治期の低湿地");
    const e = await KonjakuLand.elevation(lon, lat).catch(() => null);
    if (e?.evidence?.tile) 足す("標高", `${リンク(e.evidence.tile, "国土地理院「標高タイル」")}`
      + (e.evidence.source ? `<br>${esc(e.evidence.source)}` : ""));
    else if (!e || e.state === Konjaku.STATE.UNREACHABLE) 読めなかった("標高");

    const f = await KonjakuLand.photos(lon, lat).catch(() => null);
    if (f?.eras?.length) {
      const 残る = f.eras.filter((x) => x.state === Konjaku.STATE.OK && !x.blank);
      const 読めず = f.eras.filter((x) => x.state === Konjaku.STATE.UNREACHABLE);
      if (読めず.length) 読めない = true;
      足す("空中写真", KonjakuWords.写真の記録({ 残る: 残る.length, 読めず: 読めず.length, 全部: f.eras.length })
        .map(esc).join("<br>"));
    }
    if (!行.length) return;
    // 読めなかった資料が在ることは、畳んだままでも分かるようにする。
    //   数は言わない。ここに並ぶのは画面が読む資料の一部で、碑や揺れの値は入っていない。
    言う(readMiss, 読めない ? "うまく読み込めなかったものがあります" : "");
    readSec.hidden = false;
    readEl.innerHTML = 行.join("");
  }

  // この一帯の明治期。点ではなく面で数える。
  //   点は「ここは何だったか」、面は「まわりはどうだったか」。混ぜない（ADR 0030）。
  //   散歩中の画面は点しか出していない。帰宅後は「一帯」まで広げる。
  //
  //   ⚠ 割合には、必ず分母を添える（CLAUDE.md §6）。
  //     数えられなかった画素（透明）がある。実測（2026-08-29）: 春日部で 313,326 数えて
  //     276,498 が透明だった。分母を書かないと、透明を「無い」と読ませてしまう。
  //   範囲はメートルで持ち、地点を真ん中に置く。度で持つと、広さが緯度で変わる
  //   （前の ±0.006 度は、東京で 1.08km、札幌で 0.98km だった）。
  const AROUND = { 東西m: 600, 南北m: 400 };   // 地点から片側。合わせて約 1.2km × 0.8km

  async function drawAround(lon, lat) {
    aroundFold.hidden = true; 言う(aroundMiss, "");
    const 度 = 180 / Math.PI / KonjakuGeo.半径;     // 1m ぶんの緯度
    const dLat = AROUND.南北m * 度, dLon = AROUND.東西m * 度 / Math.cos(lat * Math.PI / 180);
    const a = await KonjakuLand.meijiArea({
      w: lon - dLon, s: lat - dLat, e: lon + dLon, n: lat + dLat,
    }).catch(() => null);
    if (!a) return;                                  // 取れなかった。黙る（年表のほうは出る）
    // 土地の区分だけの割合。堤防は線なので入っていない（land.js）
    const 割 = KonjakuLand.一帯の割合(a);
    // 読めないタイルがある／この地域では作られていない／土地の区分の画素が無い
    const 断り = KonjakuAnswer.一帯の断り(a, 割);
    if (断り) {
      // 字は answer.js の 1 か所から借りる。畳まずに言う。
      //   2026-08-31 に踏んだ: トップだけ言い直したら、ここが古い字のまま残った。
      //   読めなかったときの字は、自分で「明治期の地図」と名乗る。ほかの字は名乗らないので、頭に付ける。
      言う(aroundMiss, a.tiles.unreachable ? 断り : `明治期の一帯: ${断り}`);
      nearSec.hidden = false;
      return;
    }
    // 0% に丸まるものは出さない。出すと「在るのに 0」に見える。
    //   下の断りの数も、ここから作る。別に書くと、切る所と字がずれる（1% と書いていた）
    const 出す下限 = 0.005;
    const 出す = 割.並び.filter(([, n]) => n / 割.分母 >= 出す下限);
    aroundFold.hidden = false;
    nearSec.hidden = false;
    aroundLead.textContent = "明治期、この一帯はどうだったか";
    sharesEl.innerHTML = 出す.map(([名, n]) => {
      const pc = Math.round(n / 割.分母 * 100);
      return `<li><span class="bar"><i style="width:${pc}%"></i></span>`
        + `<span class="pc">${pc}%</span><span class="nm">${esc(名)}</span></li>`;
    }).join("");
    // 分母を必ず書く。数えられなかったぶんも隠さない
    const 残り = 割.並び.length - 出す.length;
    aroundNote.textContent =
      `約 1.2km × 0.8km で数えた ${割.分母.toLocaleString()} 画素の割合です。`
      + (a.transparentPixels
        ? `ほかに、色の付いていない画素が ${a.transparentPixels.toLocaleString()} ありました。`
          + `「何も無かった」という意味ではありません。`
        : "")
      + (残り ? `${出す下限 * 100}% 未満の ${残り} 区分は、省いています。` : "")
      + KonjakuAnswer.一帯の線(割.線);
  }

  // まわり ── この一帯について、公式資料から言えること。
  //   散歩中は 1 件だけ出している（3 件並べると、どれもこの場所の話ではないので
  //   なぜその 3 件なのかを説明できなかった。docs/adr/0062）。
  //   帰宅後は全部出す。読み物として、年表で読める。
  //   ⚠ この地点の記録ではないことは、散歩中と同じくいちばん先に言う。
  //     利用者役 3 名中 1 名が、1 件でも年をこの地点のものとして読んだ。

  // 記録の印。⚠ 種類ごとに形を変える（飾りではない）。⚠ 字は answer.js が持つ。
  //   線だけの小さな形にする。色は文字の色を継ぐので、色みが変わっても一緒に動く。
  const 印 = (d) => `<svg viewBox="0 0 16 16" width="14" height="14" fill="none"`
    + ` stroke="currentColor" stroke-width="1.4" stroke-linecap="round"`
    + ` stroke-linejoin="round">${d}</svg>`;
  const RECORD_ICON = {
    開港:   印('<path d="M8 3v10M4.5 5.5h7"/><path d="M2.5 9c1.5 3 9.5 3 11 0"/>'),
    完成:   印('<path d="M2.5 13h11"/><path d="M4.5 13V6l3.5-3 3.5 3v7"/><path d="M7 13v-3h2v3"/>'),
    工事:   印('<path d="M3 13.5h10"/><path d="M4.5 13.5V3.5h7"/><path d="M11.5 3.5v3"/><path d="M4.5 6l4-2.5"/>'),
    接収:   印('<path d="M4 14V2"/><path d="M4 3h8l-2 2.5L12 8H4"/>'),
    制度:   印('<path d="M3.5 2.5h6l3 3v8h-9z"/><path d="M9.2 2.5v3.3h3.3"/><path d="M5.5 9h5M5.5 11h5"/>'),
    計画:   印('<path d="M2.5 4.5h11v7h-11z"/><path d="M2.5 7h11"/><path d="M5.5 9.5h5"/>'),
    その他: 印('<circle cx="8" cy="8" r="2.5"/>'),
  };
  async function drawYears(lon, lat) {
    yearsFold.hidden = true; 言う(yearsMiss, "");
    // 取りに行くのは static-json.js の 1 か所（hidetzu/konjaku#99）。時間切れもそこが持つ。
    const got = await KonjakuStatic.取る("./data/area-record.json");
    const j = got.state === "ok" ? got.data : null;
    if (!j) {
      // 読めなかった。黙ると、その地域の資料が無い場所と見分けられない（掟 §1）
      nearSec.hidden = false;
      言う(yearsMiss, "地域の記録を、うまく読み込めませんでした");
      return;
    }
    const a = (j.areas ?? []).find((x) => {
      const b = x.bbox;
      return b && lon >= b.w && lon <= b.e && lat >= b.s && lat <= b.n;
    });
    if (!a) return;   // その地域の資料が無い。黙る（空の節を出すと「無い」の主張に読まれる）

    nearSec.hidden = false;
    yearsFold.hidden = false;
    yearsLead.textContent = `${a.label}の、公式の記録（${(a.records ?? []).length} 件）`;
    // 古い順。年表として読むので、時の流れの向きに並べる。
    //   散歩中は新しい順に 1 件だけ出しているが、あちらは「1 件を選ぶ」話で、
    //   ここは「並べて読む」話。目的が違うので並びも違ってよい。
    const 並び = [...(a.records ?? [])].sort((x, y) => x.year - y.year);
    // 出来事の種類を、記録の文から見分ける（字と語は answer.js が持つ）。
    //   ⚠ 当たらない記録には何も付けない。⚠ 付けたことは、下の読み方に書く。
    //   印は年の左の細い列に置く。年と同じ行なので、縦は増えない。
    yearsEl.innerHTML = 並び.map((r) => {
      const k = KonjakuAnswer.recordKind(r.text);
      return `<li class="rec ${r.year === a.shown ? "shown" : ""}">`
        + `<span class="rec__mark" aria-hidden="true">${RECORD_ICON[k ? k.kind : "その他"]}</span>`
        + `<p class="rec__t"><b class="rec__y">${esc(String(r.year))}年</b>`
        + (k ? `<span class="rec__kind">${esc(k.label)}</span>` : "")
        + `${esc(r.text)}</p></li>`;
    }).join("");
    // 断りは本文に埋めず、まとめて 1 か所に出す（字は answer.js）。
    const N = KonjakuAnswer.RECORD_NOTE;
    nearNote.innerHTML =
      `<b class="note__k">${esc(N.見出し)}</b>`
      + `<span class="note__list">`
      + [...N.行, ...(a.place_note ? [a.place_note] : [])]
          .map((t) => `<span class="note__row">${esc(t)}</span>`).join("")
      + `</span>`;
    yearsFrom.innerHTML =
      `${KonjakuAnswer.RECORD_NOTE.出典.前}<a href="${esc(a.source.url)}" target="_blank" rel="noopener">`
      + `${esc(a.source.name)}</a>${esc(KonjakuAnswer.RECORD_NOTE.出典.後(a.source.retrieved_at))}`;
  }

  // どう変わったか。この画面の主役。
  //   大きい 1 枚に、年代のボタン。幅があるときは、右に「現在」を並べて見くらべる（deep.css）。
  //   読むのは、いま見せている絵だけ。ほかの年代は、押されてから読む。
  //
  //   ⚠ 絵の中身は読まない。「この年代に何が写っているか」はこちらでは言わない。
  //     判定にすると、推定を実測のように見せることになる（掟 §1）。
  //     言うのは「いつの絵か」までで、読むのは利用者。
  const 写真の窓 = { 幅: 320, 高: 240 };   // 切り取る広さ（タイルの px）。東京で約 620m × 460m

  // タイルを、窓に掛かるぶんだけ敷く。x0・y0 は、窓の左上（その縮尺の、世界の px）。
  //   ⚠ 置く位置と大きさは、窓に対する割合（%）で書く。窓の幅は画面で変わる。
  //     px で書くと、真ん中の印がこの地点からずれる（実際にずれていた）。
  function 絵を敷く({ base, ext, z, x0, y0, 幅, 高, 点タイル }) {
    const out = [];
    for (let x = Math.floor(x0 / 256); x * 256 < x0 + 幅; x++)
      for (let y = Math.floor(y0 / 256); y * 256 < y0 + 高; y++) {
        // その地点が乗っている 1 枚に印を付ける。絵が届いたかは、この 1 枚で見る（届きを見る）
        const 地点 = 点タイル && x === 点タイル.x && y === 点タイル.y ? " data-point" : "";
        out.push(`<img src="${esc(`${base}/${z}/${x}/${y}.${ext}`)}" alt="" loading="lazy"${地点}`
          + ` style="left:${(x * 256 - x0) / 幅 * 100}%;top:${(y * 256 - y0) / 高 * 100}%;`
          + `width:${256 / 幅 * 100}%;height:${256 / 高 * 100}%">`);
      }
    return out.join("");
  }
  // この地点を真ん中に置いた、写真の窓
  const 窓 = (base, z, x, y, px, py, ext) => 絵を敷く({ base, ext, z, ...写真の窓, 点タイル: { x, y },
    x0: x * 256 + px - 写真の窓.幅 / 2, y0: y * 256 + py - 写真の窓.高 / 2 });

  // 空中写真の見出し。数えるだけ。字は words.js の 写真。
  //   ⚠ 明治期の地図が作られていない地域（absent）と、読めなかったとき（unreachable）は、
  //     明治期を見せていない。地図は在るが、この点に区分が無い・読み取れない・線（堤防）のときは、見せている。
  function 写真の見出し(f, 明治期の理由) {
    const eras = f?.eras ?? [];
    return KonjakuWords.写真({
      残る: eras.filter((e) => e.state === Konjaku.STATE.OK && !e.blank).length,
      読めず: eras.length ? eras.filter((e) => e.state === Konjaku.STATE.UNREACHABLE).length : null,
      明治期: 明治期の理由 !== "absent" && 明治期の理由 !== "unreachable",
    }).見出し;
  }

  // 絵の出典。どの絵の右下にも、いつも出す（地図の画面と同じ置き場所）。
  const 出典の札 = `<span class="frame__cite">出典 国土地理院</span>`;

  // 絵を読めなかった枠の、窓の中身。
  const 読めない窓 = () => `<p class="frame__miss">${esc(KonjakuWords.UNREAD)}</p>`;

  // 並べた絵が届いたかを、枠ごとに見る。
  //   残っていると確かめたあとでも、絵は届かないことがある。空の枠のままだと、写真があるように見える。
  //   見るのはその地点の 1 枚だけ。まわりの 3 枚は窓の外に出ることがあり、届いても絵は見えない。
  //   届くまでは「絵の無い枠」（破線）。届いたら外す。読めなかったら、枠は残して字で言う
  //     （枠ごと隠すと、残っている年代まで消える）。
  //   ⚠ <img> の失敗からは、404 か通信かが分からない。「無い」とは言わない。
  function 届きを見る(frame) {
    for (const img of frame.querySelectorAll("img[data-point]")) {
      const win = img.closest(".frame__win");
      // 枠は使い回す。続けて選ばれたときに、前の絵の返事で、いまの絵の枠を書き替えない
      const いまの絵か = () => frame.contains(img);
      img.addEventListener("load", () => { if (いまの絵か()) frame.classList.remove("frame--none"); });
      img.addEventListener("error", () => {
        if (!いまの絵か()) return;
        frame.classList.add("frame--unread");
        // いつの絵かは残す。絵が無いので、出典は外す
        for (const e of win.querySelectorAll("img, .frame__cite")) e.remove();
        win.insertAdjacentHTML("afterbegin", 読めない窓());
      });
    }
  }

  async function drawTime(lon, lat) {
    timeSec.hidden = true;
    const 枠 = [];
    let 無い = "";

    // ① 明治期の地図。タイルの URL は verify.js が控えている
    const m = await KonjakuLand.meijiPoint(lon, lat).catch(() => null);
    const a = KonjakuLand.明治期の答え(m);
    // 画素の位置まで控えているときだけ絵を出す。
    //   資料が作られていない地域では、タイルは控えていても画素が無い（実際に踏んだ）。
    if (m?.evidence?.tile && Array.isArray(m.evidence.pixel) && m.evidence.pixel.length === 4) {
      const px = m.evidence.pixel;   // [x, y, px, py]
      const base = m.evidence.tile.replace(/\/\d+\/\d+\/\d+\.\w+$/, "");
      const z = Number(m.evidence.tile.match(/\/(\d+)\/\d+\/\d+\.\w+$/)?.[1] ?? 16);
      // ⚠ **ここも断定していた**（2026-10-03。`docs/adr/0109`）。
      //   ⚠ **読み取れなかったときと、⚠ 線型（堤防）のときに、⚠ 「○○ でした」と書いていた。**
      //   ⚠ **面の分類のときだけ言い切る。**⚠ **ほかは、なぜ言えないかを字にする。**
      //   線（堤防）は、描かれているとだけ言う（字は answer.js。字を決めていない線は、前のまま）。
      枠.push({ 絵: 窓(base, z, px[0], px[1], px[2], px[3], "png"),
                年: "明治期",
                説: a.kind === "area" ? `${a.value} でした`
                  : (a.kind === "structure" && KonjakuAnswer.MEIJI_DRAWN[a.value])
                    || (KonjakuAnswer.MEIJI_NONE[a.reason] ?? KonjakuAnswer.MEIJI_NONE.noClass) });
    } else {
      // 絵を出せないときも、枠は消さない。「含んでいない（404）」と「読めなかった」は別の字で言う。
      //   前は読めなかったときに枠ごと消えていて、明治期の資料が無い画面に見えた。
      //   絵が無いので、ボタンは作らない。なぜ無いかを、下に 1 行で言う。
      無い = KonjakuAnswer.MEIJI_NONE[a.reason] ? `明治期: ${KonjakuAnswer.MEIJI_NONE[a.reason]}` : "";
    }

    // ② 空中写真。残っている年代だけ。古い順は verify.js が並べ替えている
    const f = await KonjakuLand.photos(lon, lat).catch(() => null);
    const 残る = (f?.eras ?? []).filter((e) => e.state === Konjaku.STATE.OK && !e.blank);
    for (const e of 残る) {
      const base = e.tile.replace(/\/\d+\/\d+\/\d+\.\w+$/, "");
      const t = Konjaku.tileOf(lon, lat, e.z);
      枠.push({ 絵: 窓(base, e.z, t.x, t.y, t.px, t.py, e.ext),
                年: e.label, 説: e.sub || "空中写真" });
    }

    // ③ いま。最新の空中写真（verify.js の LATEST）
    const L = Konjaku.LATEST;
    if (L) {
      const z = Math.min(Math.max(16, L.min), L.max);
      const t = Konjaku.tileOf(lon, lat, z);
      枠.push({ 絵: 窓(`${Konjaku.GSI}/${L.id}`, z, t.x, t.y, t.px, t.py, L.ext),
                年: L.label, 説: L.sub });
    }

    if (!枠.length) return;
    timeSec.hidden = false;
    timeLead.textContent = 写真の見出し(f, a.reason);
    言う(timeMiss, 無い);

    const 絵にする = (frame, k) => {
      frame.className = "frame frame--none" + (frame === photoNow ? " photo__now" : "");
      frame.innerHTML = `<div class="frame__win">${k.絵 + 出典の札}<p class="frame__y">${esc(k.年)}</p></div>`
        + `<figcaption class="frame__t">${esc(k.説)}</figcaption>`;
      届きを見る(frame);
    };
    const いま = L ? 枠.at(-1) : null;
    const 選ぶ = (k) => {
      絵にする(photoThen, k);
      photo.classList.toggle("photo--now", k === いま);   // 幅があるとき、同じ絵を 2 枚並べない
      for (const [b, x] of ボタン) b.setAttribute("aria-pressed", String(x === k));
    };
    const ボタン = 枠.map((k) => {
      const b = document.createElement("button");
      b.type = "button"; b.textContent = k.年;
      b.className = "photo__era" + (k === いま ? " photo__era--now" : "");
      b.addEventListener("click", () => 選ぶ(k));
      return [b, k];
    });
    // 選べる絵が 1 つなら、ボタンは出さない（押しても何も変わらない）
    photoEras.replaceChildren(...(枠.length > 1 ? ボタン.map(([b]) => b) : []));
    photoEras.hidden = 枠.length < 2;
    if (いま) 絵にする(photoNow, いま);
    選ぶ(枠[0]);
    // 絵の読み方は、こちらでは言わない。何が写っているかは利用者が読む
    timeNote.textContent =
      "どれも同じ場所、同じ広さです。真ん中の点が、この地点です。"
      + KonjakuAnswer.PHOTO_NOTE;
  }

  // 成因と、起こりうること。
  //   どちらも国土地理院の記述そのもの。要約しない・言い換えない（CLAUDE.md §5）。
  //   36 区分すべてに why があるが、risk は 0 字の区分がある。
  //   そのとき「無い」と言わない。「この区分には書かれていない」と言う（掟 §1）。
  //
  //   人工地形（盛土地･埋立地など）は、自然の区分とは別の資料。
  //   在るときだけ足す。混ぜない。読めなかったときは、そう言う（無いときは言わない）。
  // ⚠ **明治期の区分の解説も、⚠ ここへ添える**（2026-10-03。`docs/adr/0110`）。
  //   ⚠ **地形分類は 36 区分すべてが説明を持つのに、⚠ 明治期の 14 区分は 1 つも持たなかった。**
  //   ⚠ **字は出典のまま**（`public/data/swale-legend.json`）。⚠ **こちらで短くしない**（掟 3）。
  //   ⚠ **見出しは出典の名称そのもの。**⚠ **新しい字を作らない。**
  //   ⚠ **面の分類が読めたときだけ**（⚠ 線型・読み取れずのときは出さない）。
  //
  // 開いたままにするのは、いまの地形の成り立ちと「起こりうること」。
  //   人の手が入った地形の説明、明治期の区分の説明、標高は、押すと開く（2026-12-30。Owner 判断）。
  //   ⚠ 畳む見出しで、中に「起こりうること」が在ることを言う。
  //   ⚠ 読めなかったこと、書かれていないことは、畳まずに言う。
  async function drawWhy(lon, lat, t, meiji) {
    const 項 = (見出し, 文, 相手, cls = "") => {
      const d = document.createElement("div"); d.className = `why__item ${cls}`.trim();
      const 行 = (c, 字) => { const p = document.createElement("p"); p.className = c; p.textContent = 字; d.append(p); };
      if (見出し) 行("why__k", 見出し);
      行("why__v", 文); 行("why__from", `— ${相手}`);
      return d;
    };
    const 断る = (文) => { const p = document.createElement("p"); p.className = "why__v why__none"; p.textContent = 文; return p; };
    // 字も、何を断るかも、地図の画面と同じ landStory（answer.js）が決める。ここは置き場所だけ。
    const 出す = [], 人工 = [];
    let 人工の危険 = "";
    for (const r of KonjakuAnswer.landStory(t)) {
      const 危険 = r.種 === "risk";
      if (r.人工 && 危険) 人工の危険 = r.見出し;
      if (!r.見出し) 出す.push(断る(r.文));
      // 人工地形の名は、畳んだ見出しが言う。中でもう一度は言わない
      else (r.人工 ? 人工 : 出す).push(項(r.人工 && !危険 ? "" : r.見出し, r.文, r.相手, 危険 ? "why--risk" : ""));
    }
    if (人工.length) 出す.push(畳む(KonjakuAnswer.人の手(t.artificial)
      + (人工の危険 && `と、${人工の危険}`), 人工));
    whySec.hidden = false;
    whyEl.replaceChildren(...出す);

    // 明治期の区分の説明と、標高。どちらも後から届く。
    //   ⚠ 凡例は自分の配信物。落ちても節は出す（解説が添わないだけ）。
    //   ⚠ 解説の字は出典のまま。見出しは出典の名称（swale.js の字と 4 件違う）。
    const 面 = meiji?.kind === "area" && meiji.value;
    const [凡例, e] = await Promise.all([
      面 ? Konjaku.swaleLegend().catch(() => null) : null,
      KonjakuLand.elevation(lon, lat).catch(() => null)]);
    const c = 面 ? 凡例?.classes?.[面] : null;
    const 標 = 標高の行(e);
    if (!標.在る) whyEl.append(標.p);
    const 中 = [...(c?.gloss ? [項("", c.gloss, "国土地理院")] : []), ...(標.在る ? [標.p] : [])];
    if (中.length) whyEl.append(畳む([...(c?.gloss ? [`明治期の区分「${c.name}」の説明`] : []),
      ...(標.在る ? ["この地点の標高"] : [])].join("と、"), 中));
  }

  // 答えまで描けたら終わる約束を返す。続く節は、届いた順にあとから出る。
  return draw();
};

// ---- /deep の画面 ----
//   場所は URL から。読む口は place-arg.js の 1 か所（同じ問いに答える実装を 2 つ持たない）。
//   器が HTML に在るのは /deep だけ。/saved では、read-wide.js が器を作って呼ぶ。
(() => {
  const root = document.getElementById("doc");
  if (!root) return;
  const arg = KonjakuPlaceArg.readPlace(new URLSearchParams(location.search));
  KonjakuDeep(root, arg, {
    戻る道: (el, 行き先) => {
      KonjakuBack.wire(el, 行き先, "地図で見る");
      document.getElementById("phoneBack").href = 行き先;   // 狭い幅の「← 地図」（上の帯）
    },
    境目を数える: (判定) => globalThis.Konjaku計測?.起こす("border_judged", { 境目: 判定 }),
  });
  // ---- 計測 ----
  //   ⚠ **深掘りを開いたことだけ数える。**⚠ **どこを深掘りしたかは送らない。**
  //   ⚠ **出どころも一緒に送る**（⚠ 共有リンクから来たのか、⚠ 地図から来たのか）。
  Konjaku計測.起こす("page_load", { page: "deep", 入口: arg.state === "ok" ? "link" : "default" });
})();
