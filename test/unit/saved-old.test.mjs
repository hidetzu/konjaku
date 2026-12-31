// 前の版で保存した場所と、前の版が渡した字を、いまの控えが読めること。
//
// 下の字は、前の版の画面を動かして取った本物。いまのコードから作り直さない（作り直すと、形が変わっても気づけない）。
// 変えると、前から使っている人の保存した場所が読めなくなる。

import { test } from "node:test";
import assert from "node:assert/strict";
import { gunzipSync } from "node:zlib";
import { loadScript } from "./lib.mjs";

const S = loadScript(["domain/point.js", "domain/displacement.js", "saved.js"], { TextEncoder, TextDecoder, atob, btoa }).KonjakuSaved;
const 解凍 = (字) => gunzipSync(Buffer.from(字, "base64url")).toString("utf8");

const 前の版 = {
  "v0.1.0（明治期の区分が無い）": {
    控え: '[{"lon":136.6563,"lat":36.561299999999996,"name":"金沢市 丸の内","value":"台地･段丘","gloss":"周囲より階段状に高い、平らな土地","at":1798615749368},{"lon":136.6563,"lat":36.563,"name":null,"value":"台地･段丘","gloss":"周囲より階段状に高い、平らな土地","at":1798615747702}]',
    渡す字: "2H4sIAAAAAAAAA4uONjbTMzUzNNYxNDbTMzM1M9ZRetk-8dmmRU93NCk82bHjceO6p22tSjpKT_s3PJ2z4f3epc_WbX2yY4aSjqG5pYWZoam5iaWxmUWsDsQgJHPySnNy8GkzNzcwio0FAK2Ns_yBAAAA",
  },
  "v0.3.0 のあと（明治期の区分が在る）": {
    控え: '[{"lon":136.6563,"lat":36.561299999999996,"name":"金沢市 丸の内","value":"台地･段丘","meiji":"砂礫地","gloss":"周囲より階段状に高い、平らな土地","at":1798615752951},{"lon":136.6563,"lat":36.563,"name":null,"value":"台地･段丘","meiji":null,"gloss":"周囲より階段状に高い、平らな土地","at":1798615751285}]',
    渡す字: "2H4sIAAAAAAAAA4uONjbTMzUzNNYxNDbTMzM1M9ZRetk-8dmmRU93NCk82bHjceO6p22tSjpKT_s3PJ2z4f3epc_WbX2yY4aSjqG5pYWZoam5qZGlqaGO0vMFTc-XrH46Z4NSrA7EUCQz80pzcvAZYWhkYQpWFBsLAFtpYk2SAAAA",
  },
};

for (const [版, { 控え, 渡す字 }] of Object.entries(前の版)) {
  test(`${版}の控えは、欠けずに読めて、外して元に戻すと元の字に戻る`, () => {
    const 中 = { "konjaku-next-saved-v1": 控え };   // 鍵も、前の版が書いた字のまま
    const 置き場 = { getItem: (k) => 中[k] ?? null, setItem: (k, v) => { 中[k] = v; } };
    const 読めた = S.load(置き場);
    assert.equal(読めた.ok, true);
    assert.equal(JSON.stringify(読めた.list), 控え);
    読めた.list.forEach((r, i) => {
      assert.equal(S.update(置き場, (l) => S.remove(l, r)).list.length, 読めた.list.length - 1);
      S.update(置き場, (l) => S.putBack(l, r, 読めた.list[i + 1] ?? null));
      assert.equal(Object.values(中).join(), 控え);
    });
  });
  test(`${版}が渡した圧縮した字は、件数も順も中身も欠けずに読める`, async () => {
    const 要る = JSON.parse(控え).map((r) => ({ lat: Number(r.lat.toFixed(5)), lon: r.lon, name: r.name, value: r.value, at: r.at, meiji: r.meiji ?? null }));
    assert.equal(JSON.stringify(await S.fromText(渡す字, 解凍)), JSON.stringify(要る));
  });
}
