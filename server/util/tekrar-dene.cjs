// server/util/tekrar-dene.cjs — kaybolmamasi gereken yazma (baslamis bir isin sonucu) icin artan araliklarla deneme.
'use strict';

async function tekrarDene(is, { deneme = 3, araMs = 300 } = {}) {
  for (let i = 1; ; i += 1) {
    try {
      return await is();
    } catch (e) {
      if (i >= deneme) {
        throw e;
      }
      await new Promise((r) => setTimeout(r, araMs * i));
    }
  }
}

module.exports = { tekrarDene };
