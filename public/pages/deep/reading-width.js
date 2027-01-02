// 読み物の幅。広いか狭いかと、rem で何個分か。幅が替わったら（回転、窓の大きさ）、知らせる。
const WIDE_REM = 36;   // これより広ければ、絵と字を横に並べられる

/** root は読み物の器。watchSize は、器の大きさが替わるたびに呼ぶ口で、無ければ、ブラウザの物を使う */
const createReadingWidth = (root, { watchSize = (element, changed) => new ResizeObserver(changed).observe(element) } = {}) => {
  const listeners = [];
  const remCount = () => root.clientWidth / parseFloat(getComputedStyle(root.ownerDocument.documentElement).fontSize);
  let last = null;
  return {
    WIDE_REM, remCount, isWide: () => remCount() >= WIDE_REM,
    /** 幅が替わったあとに呼ぶ。高さだけのときは呼ばない */
    watch(listener) {
      listeners.push(listener);
      if (listeners.length > 1) return;
      last = root.clientWidth;
      watchSize(root, () => {
        if (!root.clientWidth || root.clientWidth === last) return;
        last = root.clientWidth;
        // 知らせの中で高さを替えると、ブラウザが、知らせ残しの警告を出す
        requestAnimationFrame(() => { for (const notify of listeners) notify(); });
      });
    },
  };
};

export { createReadingWidth };
