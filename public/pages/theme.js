// 選んである明るさ（端末に合わせる／明るい／暗い）を、描く前に当てる。選ぶ口と、残すことは、上の帯をつなぐ所が持つ。
//
// 値は CSS の light-dark() が両方持っている。ここは color-scheme を切り替えるだけで、色を 1 つも持たない。
//
// 読み込みは <head> の中。body の終わりに置くと、端末の設定と選んだ色みが違うとき、最初の一瞬だけ前の色みで描かれる。
//   選んだものが無いときは何もしない（端末の設定に従う）。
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

  // 最初の描画より前に当てる。
  apply(read());
})();
