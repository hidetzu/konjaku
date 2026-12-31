// 前の版で保存した場所と、前の版が渡した字を、いまの控えが読めること。
//
// 下の字は、前の版の画面を動かして取った本物。いまのコードから作り直さない（作り直すと、形が変わっても気づけない）。
// 変えると、前から使っている人の保存した場所が読めなくなる。

import { test } from "node:test";
import assert from "node:assert/strict";
import { gunzipSync } from "node:zlib";
import { loadScript } from "./lib.mjs";

const S = loadScript(["domain/point/point.js", "domain/point/displacement.js", "source/saved/saved-places.js"], { TextEncoder, TextDecoder, atob, btoa }).KonjakuSaved;
const decompress = (text) => gunzipSync(Buffer.from(text, "base64url")).toString("utf8");

const previousVersion = {
  "v0.1.0（明治期の区分が無い）": {
    cached: '[{"lon":136.6563,"lat":36.561299999999996,"name":"金沢市 丸の内","value":"台地･段丘","gloss":"周囲より階段状に高い、平らな土地","at":1798615749368},{"lon":136.6563,"lat":36.563,"name":null,"value":"台地･段丘","gloss":"周囲より階段状に高い、平らな土地","at":1798615747702}]',
    providedText: "2H4sIAAAAAAAAA4uONjbTMzUzNNYxNDbTMzM1M9ZRetk-8dmmRU93NCk82bHjceO6p22tSjpKT_s3PJ2z4f3epc_WbX2yY4aSjqG5pYWZoam5iaWxmUWsDsQgJHPySnNy8GkzNzcwio0FAK2Ns_yBAAAA",
  },
  "v0.3.0 のあと（明治期の区分が在る）": {
    cached: '[{"lon":136.6563,"lat":36.561299999999996,"name":"金沢市 丸の内","value":"台地･段丘","meiji":"砂礫地","gloss":"周囲より階段状に高い、平らな土地","at":1798615752951},{"lon":136.6563,"lat":36.563,"name":null,"value":"台地･段丘","meiji":null,"gloss":"周囲より階段状に高い、平らな土地","at":1798615751285}]',
    providedText: "2H4sIAAAAAAAAA4uONjbTMzUzNNYxNDbTMzM1M9ZRetk-8dmmRU93NCk82bHjceO6p22tSjpKT_s3PJ2z4f3epc_WbX2yY4aSjqG5pYWZoam5qZGlqaGO0vMFTc-XrH46Z4NSrA7EUCQz80pzcvAZYWhkYQpWFBsLAFtpYk2SAAAA",
  },
};

for (const [version, { cached: cache, providedText }] of Object.entries(previousVersion)) {
  test(`${version}の控えは、欠けずに読めて、外して元に戻すと元の字に戻る`, () => {
    const inside = { "konjaku-next-saved-v1": cache };   // 鍵も、前の版が書いた字のまま
    const storage = { getItem: (k) => inside[k] ?? null, setItem: (k, v) => { inside[k] = v; } };
    const loaded = S.load(storage);
    assert.equal(loaded.ok, true);
    assert.equal(JSON.stringify(loaded.list), cache);
    loaded.list.forEach((r, i) => {
      assert.equal(S.update(storage, (l) => S.remove(l, r)).list.length, loaded.list.length - 1);
      S.update(storage, (l) => S.putBack(l, r, loaded.list[i + 1] ?? null));
      assert.equal(Object.values(inside).join(), cache);
    });
  });
  test(`${version}が渡した圧縮した字は、件数も順も中身も欠けずに読める`, async () => {
    const needed = JSON.parse(cache).map((r) => ({ lat: Number(r.lat.toFixed(5)), lon: r.lon, name: r.name, value: r.value, at: r.at, meiji: r.meiji ?? null }));
    assert.equal(JSON.stringify(await S.fromText(providedText, decompress)), JSON.stringify(needed));
  });
}
