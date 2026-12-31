// これは「働かない Service Worker」。自分を消すためだけに在る。
//
// 昔の版は Service Worker を登録していた。開いたことのある端末には、入ったまま残っている。
//   配信より先に応答するので、消さないと、その端末には昔の画面が出続ける。
// ファイルを消すだけでは足りない、と考えて残す。「404 になれば登録も消える」という挙動は、確かめていない。
//
// オフラインは持たない。ここに機能を足さない。
// このファイルは控えさせない（配信の設定で no-store）。控えられると、消しに来た本人が古いまま残る。

// 待たずに引き継ぐ。古いものを、すぐ置き換える。
self.addEventListener("install", () => self.skipWaiting());

self.addEventListener("activate", (e) => {
  e.waitUntil((async () => {
    // 昔の版が作った控えを、名前で選ばずに全部消す。名前で選ぶと、取り残すことがある。この origin の控えは、もう誰も使わない。
    for (const k of await caches.keys()) await caches.delete(k);

    // 自分を消す。
    await self.registration.unregister();

    // 開いている頁を読み直させる。unregister() は、いま制御している頁を手放さない。
    //   読み直さないと、その頁は閉じるまで昔の版のまま。
    for (const c of await self.clients.matchAll({ type: "window" })) c.navigate(c.url);
  })());
});

// 何も横取りしない。fetch を持たない SW は、配信をそのまま通す。
