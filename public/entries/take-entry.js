// 受け取り画面の始まり。画面の部品を、この順に読む。1 つでも届かなければ、どれも動かない（HTML に書いた知らせが出る）。
import "../pages/take.js";
import "../pages/saved-count.js";
import "../pages/menu.js";

document.documentElement.dataset.started = "";   // 最後まで動いた印
