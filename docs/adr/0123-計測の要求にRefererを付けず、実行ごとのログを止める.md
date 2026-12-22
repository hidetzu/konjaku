# 0123. 計測の要求に Referer を付けず、実行ごとのログを止める

- 日付: 2026-12-19
- 状態: 採用
- 決めた人: Owner（「動きを直して約束を守る」）

## 何が起きていたか

「調べた場所の座標も町名も送りません」と約束しているのに、場所つきの URL（`/deep?ll=…` と `/?ll=…`）を
開いていると、`POST /api/events` の **Referer に座標ごとの URL が載っていた**（2026-12-19 に手元で実測）。

```text
0008   Referer を止めた（画面全体を no-referrer）
0080   same-origin に変えた（「← ひとつ前へ」が document.referrer を読むため）
       ⚠ 外へは出ないが、⚠ 自分宛ての要求には付く。⚠ 計測もその 1 つだった
```

`/api/events` は静的な配信ではなく Worker を通る。Cloudflare の Workers Logs は、
[実行ごとのログ（invocation logs）](https://developers.cloudflare.com/workers/observability/logs/workers-logs/)が
既定で有効で、要求の URL とヘッダーが入りうる（文書では、一部が伏せられることがある）。
同じ理由で、合言葉（`/api/handoff/<合言葉>` の URL）と接続元 IP（`cf-connecting-ip`）も残りうる状態だった。

⚠ **本番のログに実際に載っていたかは、見ていない。**
計測の表（D1）に入るのは列挙した名前と訪問の印などだけで、座標は入っていない。

## 決めたこと

文を弱めるのではなく、動きを約束に合わせる。

- **計測の要求だけ、Referer を付けない**（`public/measure-send.js` の `referrerPolicy: "no-referrer"`）。
  画面全体の方針は `same-origin` のまま
- **実行ごとのログを止める**（`wrangler.jsonc` の `observability.logs.invocation_logs: false`）。
  Workers Logs そのものは残す（計測を書き込めなかったことを `console.log` で残しているため）

## 引き換えに見えなくなるもの

1 回ごとの記録（URL・メソッド・ヘッダー・応答コード・結果・処理時間など。どこまで入るかは Cloudflare 側が決める）。
合言葉の口（`handoff.js`）は `console` に何も出さないので、失敗を 1 件ずつ追う手がかりが無くなる。

## そうしなかったこと

- **画面全体を `no-referrer` に戻す** … 「← ひとつ前へ」が直前の画面へ返せなくなる（0080 で実際に踏んだ）
- **約束の文のほうを弱める** … 座標を受け取る必要が無いのに、受け取ると書くことになる
- **Workers Logs を丸ごと止める** … 計測が書き込めていないことを、どこからも読めなくなる

## 言えないこと

- 実行ごとのログを止めたあとも `console.log` と例外の記録が残るか、そこに要求の URL が添えられるかは、
  Cloudflare の文書に明記が無い（2026-12-19 に確認）
- Cloudflare が配信のために扱う記録は、この設定の外にある

## これを守っているもの

- `npm run render` — 場所つきの `/deep` と `/` で、実際に送られた計測のヘッダーに Referer も座標も無いこと。
  Origin は残り、受け口が数えること。同じ画面のほかの要求には Referer が残ること
- `npm run check` — `/api/events` へ送る口のすべてが Referer を付けないこと。
  `invocation_logs` が `false` で、Workers Logs が有効で、`traces` が有効でないこと
