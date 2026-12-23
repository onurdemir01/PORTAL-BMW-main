// src/components/nginx_console/__tests__/yuk-testi-erisim.test.js — Nginx Hub "Yük Testi" sekme kaydi bekcisi
// (2026-10-27, RVP-9 / RVP-10 deseni).
//
// Sekme bes yerde birden kayitli olmali; biri eksikse ya herkese acilir (canSee kayitsiz anahtarda ACIK doner) ya
// da Admin ekranindan hic yetkilendirilemez. YTE-6: HAR dosyasi tarayicidan CIKMAZ - sunucuya giden govdede
// dosya metni / adi yok, ayristirici ag cagrisi yapmaz.
'use strict';
const { esnek, iceriyor, konum } = require('../../../../server/__tests__/fixtures/kod-deseni.cjs');

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { flatten } = require('../../../../server/util/guard-text.cjs');

const KOK = path.join(__dirname, '..', '..', '..', '..');
const oku = (...p) => fs.readFileSync(path.join(KOK, ...p), 'utf8');
const NGINX = ['src', 'components', 'nginx_console'];
/** `bas` ile baslayan blogu `son`a kadar keser (bulunamazsa bekci KIRMIZI). */
function blok(metin, bas, son, ad) {
  const i = metin.indexOf(bas);
  assert.ok(i >= 0, `${ad}: '${bas}' bulunamadi`);
  const j = metin.indexOf(son, i + bas.length);
  assert.ok(j > i, `${ad}: blok sonu '${son}' bulunamadi`);
  return metin.slice(i, j);
}

test('YTE-1 ekran: BMW Hub sayfasi (/yuk-testi); eski Nginx Hub sekmesinin adresi oraya yonlenir', () => {
  // 2026-11-13: Yuk Testi BMW Hub menusune tasindi; eski ?tab=yuktesti adresi App.tsx'te TasinanSekme ile yeni
  // sayfaya yonlenir (bmw-hub-sekmeler BS6 da bakar). Nginx Hub sayfasinda parcasi kalmadi (2026-12-23).
  assert.match(
    oku('src', 'App.tsx'),
    esnek(
      /<TasinanSekme param="tab" deger="yuktesti" hedef="\/yuk-testi">\s*<NginxConsolePage \/>\s*<\/TasinanSekme>/
    ),
    'eski ?tab=yuktesti yonlenmiyor'
  );
  assert.ok(
    !oku(...NGINX, 'NginxConsolePage.tsx').includes('YukTestiTab'),
    'Yuk Testi ekrani Nginx Hub sayfasinda da ciziliyor'
  );
});

test('YTE-2 sunucu: NGINX_TAB_KEYS ve DB seed (varsayilan KAPALI, ebeveyn NginxConsole)', () => {
  const vis = oku('server', 'auth', 'visibility-routes.cjs');
  assert.ok(
    blok(vis, 'const NGINX_TAB_KEYS = [', '];', 'NGINX_TAB_KEYS').includes("'yuktesti'"),
    "NGINX_TAB_KEYS'te yok - Admin ekranindan YETKILENDIRILEMEZ"
  );
  const db = oku('server', 'db', 'mssql-setup.cjs');
  const j = db.indexOf("element_key: 'tab:nginx:yuktesti',");
  assert.ok(j > 0, 'DB seed kaydi yok');
  const kayit = db.slice(j, j + 300);
  assert.ok(kayit.includes("parent_key: 'NginxConsole'"), 'seed parent yanlis');
  assert.ok(kayit.includes('default_visible: 0'), 'seed varsayilani ACIK');
  assert.ok(
    blok(db, 'const NGINX_TAB_KEYS_SEED = [', '];', 'NGINX_TAB_KEYS_SEED').includes("'yuktesti'"),
    "NGINX_TAB_KEYS_SEED'te yok"
  );
});

test('YTE-4 Admin > Nginx Hub Erişimi etiketi', () => {
  const t = oku('src', 'components', 'admin', 'tabs', 'NginxAccessTab.tsx');
  assert.ok(
    iceriyor(
      blok(t, 'const TAB_LABELS: Record<string, string> = {', '};', 'TAB_LABELS'),
      "yuktesti: 'Yük Testi',"
    ),
    'TAB_LABELS kaydi yok (panelde ham anahtar gorunur)'
  );
});

test('YTE-5 Admin olmayan icin is baslatan / silen dugme cizilmez', () => {
  const tab = oku(...NGINX, 'YukTestiTab.tsx');
  assert.ok(
    tab.includes("{ id: 'yeni', ad: 'Yeni koşu', ikon: PlayCircleIcon, yalnizAdmin: true }"),
    "'Yeni koşu' yalniz Admin isaretli degil"
  );
  // Govde tek satirda (`&& <YeniKosu`) ya da parantezli blokta (`&& (` ... `<YeniKosu` ... `)}`) olabilir.
  const yeniKapi = "{etkin === 'yeni' && isAdmin && ";
  const yi = tab.indexOf(yeniKapi);
  const yeniGovde = (() => {
    if (yi < 0) {
      return '';
    }
    return tab.slice(
      yi + yeniKapi.length,
      tab.indexOf(')}', yi) < 0 ? undefined : tab.indexOf(')}', yi)
    );
  })();
  assert.ok(
    yeniGovde.startsWith('<YeniKosu') ||
      (yeniGovde.startsWith('(') && yeniGovde.includes('<YeniKosu')),
    "'Yeni koşu' govdesi isAdmin kapisindan gecmiyor"
  );
  assert.equal(
    tab.split('<YeniKosu').length - 1,
    1,
    "'Yeni koşu' govdesi ikinci (kapisiz) bir yerde ciziliyor"
  );
  const ayr = oku(...NGINX, 'yukTesti', 'KosuAyrinti.tsx');
  // Durdur / "Kalan süreçleri durdur" ve "Sonucu yeniden oku" (2026-10-27) ayni Admin kapisindan; baska yerde cizilmez.
  assert.ok(
    ayr.includes('{isAdmin && (aktif || kalanDurdur) && ('),
    'Durdur dugmesi isAdmin kapisindan gecmiyor'
  );
  assert.ok(
    ayr.includes('{isAdmin && yenidenOku && ('),
    "'Sonucu yeniden oku' dugmesi isAdmin kapisindan gecmiyor"
  );
  assert.equal(
    ayr.split('onClick={() => setDurdurSor(true)}').length - 1,
    1,
    'Durdur penceresini acan ikinci (kapisiz) bir dugme var'
  );
  assert.equal(
    ayr.split('onClick={() => void yenidenOkut()}').length - 1,
    1,
    "'Sonucu yeniden oku' ucunu cagiran ikinci (kapisiz) bir dugme var"
  );
  assert.ok(
    iceriyor(ayr, "...(isAdmin ? ['cikti' as const] : []),"),
    'İş çıktısı sekmesi (Admin ucu /durum) herkese aciliyor'
  );
  const sen = flatten(oku(...NGINX, 'yukTesti', 'Senaryolar.tsx'));
  assert.match(
    sen,
    /\{isAdmin && yeniAcik && \(?\s*<YeniSenaryo/,
    'Yeni senaryo paneli isAdmin kapisindan gecmiyor'
  );
  assert.match(
    sen,
    /\{isAdmin && \(?\s*<button type="button" onClick=\{\(\) => setSilinecek\(s\)\}/,
    'Sil dugmesi isAdmin kapisindan gecmiyor'
  );
});

test('YTE-6 HAR tarayicidan cikmaz: sunucuya yalniz yol satirlari, ayristirici ag kullanmaz', () => {
  const har = oku(...NGINX, 'yukTesti', 'harSenaryo.ts');
  for (const kotu of ['fetch(', 'XMLHttpRequest', 'navigator.sendBeacon', "from '@/api"]) {
    assert.ok(!har.includes(kotu), `harSenaryo.ts ag kullaniyor: ${kotu}`);
  }
  const api = oku('src', 'api', 'nginxLoadtestApi.ts');
  for (const kotu of ['FormData', 'multipart', 'Blob(']) {
    assert.ok(!api.includes(kotu), `API dosya yukluyor: ${kotu}`);
  }
  const sen = flatten(oku(...NGINX, 'yukTesti', 'Senaryolar.tsx'));
  // kaydet(): OZET hazirligi + POST govdesi (yanit denetimine kadar).
  const govde = blok(sen, 'async function kaydet() {', 'if (!r.ok) { setKayitHata(', 'kaydet()')
    .replace(/,\s*\}/g, ' }')
    .replace(/,\s*\)/g, ')');
  assert.ok(
    govde.includes('nginxLoadtestApi.senaryoKaydet({'),
    'kaydet() senaryoKaydet cagirmiyor (blok yanlis yerde)'
  );
  for (const kotu of ['metin', 'dosya', '.ad,', 'ozetMetni']) {
    assert.ok(!govde.includes(kotu), `senaryo govdesinde HAR izi: ${kotu}`);
  }
  assert.ok(
    govde.includes(
      'satirlar: satirlar.map((s) => ({ agirlik: s.agirlik, har: s.har, tur: s.tur, boyut: s.boyut, yol: s.yol }))'
    ),
    'satirlar alan alan secilmiyor'
  );
  assert.ok(
    govde.includes('gonderilecekOzet(harSonuc.r.ozet)'),
    'OZET dosya adlarindan arindirilmadan gidiyor'
  );
});
