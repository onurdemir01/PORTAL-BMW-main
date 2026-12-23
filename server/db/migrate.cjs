#!/usr/bin/env node
// server/db/migrate.cjs - veritabani gocu calistirici
// Run: node server/db/migrate.cjs  (or: npm run migrate)
//
// Not: PostgreSQL migration sistemi kaldirildi — portal tamamen MSSQL kullanir.
// Tum sema (tablolar + kolon ekleme/genisletme migration'lari) tek yerden,
// idempotent olarak yonetilir: server/db/mssql-setup.cjs (sunucu boot'unda da
// otomatik calisir). Bu script yalnizca ayni kurulumu elle tetiklemek icindir.
'use strict';

// ORTAM YUKLEME SUNUCUYLA AYNI YERDEN (server/util/ortam-yukle.cjs). Eskiden burada yalnizca .env.local
// okunuyordu; portal .env.prod ile calisirken "npm run migrate" BASKA bir veritabanina baglanabiliyor,
// komut "tamamlandi" diyor ama portalin gordugu DB'ye hic islemiyordu.
const { ortamAdi, ortamYukle } = require('../util/ortam-yukle.cjs');
const APP_ENV = ortamAdi();
try {
  ortamYukle({ ortam: APP_ENV });
} catch (e) {
  console.error(`[migrate] ${e.message}`);
  process.exit(1);
}
// Hangi veritabanina baglanildigi ACIKCA yazilir - "calistirdim ama degismedi"
// durumunda ilk bakilacak yer burasi (bkz. server/db/portal-mssql.cjs degisken adlari).
console.log(
  `[migrate] APP_ENV=${APP_ENV || '(yok)'} DB=${process.env.PORTAL_DB_DATABASE || process.env.MSSQL_DATABASE || '(tanimsiz)'} @ ${process.env.PORTAL_DB_SERVER || process.env.MSSQL_SERVER || '(tanimsiz)'}`
);

const { setupTables } = require('./mssql-setup.cjs');

setupTables()
  .then(() => {
    console.log('[migrate] MSSQL sema kurulumu tamamlandi (idempotent).');
    process.exit(0);
  })
  .catch((err) => {
    console.error('[migrate]', err.message);
    process.exit(1);
  });
