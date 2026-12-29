# 0124. dispatcher とワーカーは、作業ブランチへの push と draft の PR を聞かずにしてよい

- 日付: 2026-12-20
- 状態: 採用
- 決めた人: Owner（dispatcher のセッションの中で、Owner が直接答えた）

## 何が起きていたか

`git push` はそのつど許可を取る決まりで、例外は Loop Controller の 1 つだけだった（`.claude/rules/git.md`）。
作業を複数のセッションに分けると（`.claude/rules/roles.md`）、作業ブランチへの push のたびに確認が要る。

## 決めたこと

dispatcher とそのワーカーは、自分の役の設定ファイルの `allow` にある範囲で、
**自分の作業ブランチへの push** と **draft の PR の作成**を、聞かずにしてよい。

- `allow` にあることは、自分で設定ファイルを読んで確かめる。⚠ **許可の確認が出なかったことは、根拠にしない**
- `allow` に無ければ、そのつど聞く

⚠ **決まりの本文の正本は `.claude/rules/git.md`（「コミットと push」の例外 2）。**ここには写さない。
決まりそのものは、対になる決まりの PR（ブランチ `docs/role-push-rule`）が `git.md` に足した。

## 入らないもの

`allow` にあっても、次はこの例外に入らない。いままでどおり、そのつど許可を取る。

```text
main への push
force push
ブランチやタグの削除
タグの push（公開）
draft でない PR の作成と、そのブランチへの push
draft を外すこと
マージ
```

- ⚠ **`pr-open.sh` が作る PR は draft ではない**ので、この例外に入らない
- PM・reviewer と、役のセッションでないときは含まない

## なぜ

影響が作業ブランチと draft の PR に収まる操作だけを、確認から外す。
⚠ **マージの前の人の確認は残す。**

## 変えていないもの

- `.claude/roles.conf` の `MERGE_AUTHORITY` は `owner` のまま
- Loop Controller の例外（`git.md` の例外 1）はそのまま
- `.claude/rules/roles.md` は変えていない（Dispatcher は決まりを変えない。共有の決まりを変えるのは PM だけ）。
  ⚠ **決まりの PR は、その例外として、Owner が今回に限り dispatcher のワーカーに書かせた**

## 追記（2026-12-30）: `pr-open.sh` は、draft で PR を作るようになった

上の「入らないもの」に「`pr-open.sh` が作る PR は draft ではない」とあるのは、決めた日の記録。
2026-12-30 の変更（hidetzu/konjaku#576）で、新しい PR は draft で作るようになった。
`--update` は、相手の PR が draft でなければ、push せずに止まる。

**決めたことは変わっていない。**`allow` に無ければ、道具を通してもそのつど聞く。
draft でない PR の作成とそのブランチへの push、draft を外すこと、マージは、いまもこの例外に入らない。
