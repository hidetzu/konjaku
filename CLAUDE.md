# 今昔（konjaku）— 作業の決まり

どの作業でも要る決まりだけを置く。画面と動きは `docs/SPEC.md`、何が言えるかは `docs/SOURCES.md` に、そう決めた理由と一緒に在る。くわしい決まりは `.claude/rules/`。

始める前に、`docs/SPEC.md` の「掟」と、下の表の「いつも」の 3 つを読む。
このリポジトリの外のフォルダで始めたセッションでは、`.claude/rules/` は自動では読まれないことがある。自分で開く。

## いつも守ること

1. **取れなかったことを「無い」と言わない。** 確認していないことを「確認済み」と言わない。推定を実測のように見せない。
2. **直す前に測る。** いまどうなっているかを、px と件数で出す。
3. **観測（実測値、スクショ）と推測（解釈）を分けて報告する。**
4. **頼まれた範囲の外へ広げない。** 目的を満たす最小の変更にする。
5. **新しい仕組みを増やすより、同じ意味の処理を 1 つにまとめる。** 同じ問いに答える実装を 2 つ持たない。
6. **`git push` とマージは、そのつどオーナーの許可を取る。** 例外は `.claude/rules/git.md` に書いてあるものだけ。
7. **公開リポジトリなので、commit、PR、Issue に、秘密、作業セッションの URL、手元の絶対パスを書かない。**
8. **画面の言葉、作業の範囲、何が言えるかを変えるときは、オーナーに聞く。** 決まったら、理由を添えて `docs/SPEC.md` か `docs/SOURCES.md` を直す。
9. **直した不具合は検査として残し、わざと壊して落ちることを確かめる。** `npm run check` だけでは足りない。CI が緑でも、仕様が正しいとは限らない。
10. **同じことを 2 か所に書かない。** 片方だけ古くなる。

## いつ、どれを読むか

| いつ | 読むもの |
|---|---|
| いつも | [証拠と数字](.claude/rules/evidence.md)、[git と公開の文](.claude/rules/git.md)、[オーナーに聞くこと](.claude/rules/owner-decisions.md) |
| 画面の言葉を書く | [words.md](.claude/rules/words.md) |
| コードを書く | [javascript.md](.claude/rules/javascript.md)、[domain.md](.claude/rules/domain.md) |
| CSS を書く | [css.md](.claude/rules/css.md) |
| 画面の部品（public/components/）を足す、直す | [components.md](.claude/rules/components.md) |
| 検査を足す、直す | [testing.md](.claude/rules/testing.md) |
| 検査を回す | [verify](.claude/skills/verify/SKILL.md) |
| 役に分かれて進める | [roles.md](.claude/rules/roles.md) |

## 古い番号の行き先

コードのコメントにある「CLAUDE.md §N」は、前の版の節を指す。

| 番号 | いまの場所 |
|---|---|
| §1、§6 | evidence.md |
| §2、§9 | testing.md |
| §3、§5 | javascript.md |
| §4、§4-1 | words.md |
| §7 | この文書の「いつも守ること」 |
| §7-1、§7-2、§7-3 | owner-decisions.md |
| §8、§8-1 | git.md |
