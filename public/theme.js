// 明るさ（色み）の切り替え。端末に合わせる／明るい／暗い の 3 つから、押して選ぶ。
//
// 値は theme.css の light-dark() が両方持っている。ここは color-scheme を切り替えるだけで、
// 色を 1 つも持たない。2 か所に色を持たない、という決めごとを守るための形。
//
// ⚠ 読み込みは <head> の中。body の終わりに置くと、
//   端末の設定と選んだ色みが違うとき、最初の一瞬だけ前の色みで描かれる。
//   選んだものが無いときは何もしない（＝端末の設定に従う）ので、その場合は一切影響しない。
//
// 選ぶ口は、メニューの中の select。いまの値が見えて、指・キーボード・読み上げはブラウザが受け持つ。
(function () {
  "use strict";

  var KEY = "konjaku:theme";
  var CHOICES = ["auto", "light", "dark"];

  function read() {
    try {
      var v = localStorage.getItem(KEY);
      return CHOICES.indexOf(v) >= 0 ? v : "auto";
    } catch (e) {
      // 保存領域を触れない端末がある（プライベート窓など）。そのときは既定で動く。
      return "auto";
    }
  }

  function apply(v) {
    var root = document.documentElement;
    if (v === "auto") root.removeAttribute("data-theme");
    else root.setAttribute("data-theme", v);
  }

  // ⚠ 最初の描画より前に当てる。ここから下は DOM を触らない。
  apply(read());

  function connect() {
    var box = document.getElementById("theme"), sel = document.getElementById("themeSelect");
    if (!box || !sel) return;
    sel.value = read();
    box.hidden = false;   // 動くまで出さない。押しても何も起きないものを置かないため
    sel.addEventListener("change", function () {
      if (CHOICES.indexOf(sel.value) < 0) return;
      try { localStorage.setItem(KEY, sel.value); } catch (e) { /* 残せなくても、この画面では効く */ }
      apply(sel.value);
    });
  }

  if (document.readyState === "loading")
    document.addEventListener("DOMContentLoaded", connect);
  else connect();
})();
