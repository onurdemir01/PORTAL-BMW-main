// server/__tests__/fixtures/gorunurluk-on.cjs — uc-yetki-matrisi.test.js'in alt surecine `node -r` ile yuklenir.
//
// Gorunurluk motoru DB'siz kosuda da KARAR verir: okudugu iki tablo GORUNURLUK_DOSYA'daki JSON'dan gelir
// ({ ogeler, kurallar }). Motor okunamasaydi her kapi 503 verirdi ve hic kapanmayan bir kapi (kayitsiz oge
// anahtari) kapali gorunurdu.
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const db = require(path.join(__dirname, '..', '..', 'db', 'index.cjs'));
const { ogeler, kurallar } = JSON.parse(fs.readFileSync(process.env.GORUNURLUK_DOSYA, 'utf8'));

const asilSorgu = db.query;
db.query = async (sql, ...gerisi) => {
  const tablo = /\bFROM (portal_elements|portal_element_visibility)\b/.exec(sql)?.[1];
  if (!tablo) {
    return asilSorgu(sql, ...gerisi);
  }
  const rows = tablo === 'portal_elements' ? ogeler : kurallar;
  return { rows, rowCount: rows.length };
};
