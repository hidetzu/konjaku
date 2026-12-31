// saved.html の始まり。画面の部品を、この順に読む。1 つでも届かなければ、どれも動かない（HTML に書いた知らせが出る）。
import "./saved-count.js";
import "./saved-page.js";
import "./read-wide.js";
import "./menu.js";

document.documentElement.dataset.started = "";   // 最後まで動いた印
