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

test('YTE-1 sayfa: Tab birlesimi, TABS, HUB_TABS, kaynak notu ve gorunurluk kapisi', () => {
  const page = oku(...NGINX, 'NginxConsolePage.tsx');
  // Birlesim tek ya da cok satirda olabilir (Prettier): bildirim ';'e kadar okunur.
  const tabTipi = blok(page, 'type Tab =', ';', 'Tab');
  assert.ok(tabTipi && tabTipi.includes("'yuktesti'"), 'Tab birlesiminde yuktesti yok');
  const tabs = blok(page, 'const TABS: readonly Tab[] = [', '];', 'TABS');
  assert.ok(
    tabs && tabs.includes("'yuktesti'"),
    "TABS dizisinde yuktesti yok (?tab=yuktesti baglantisi Dashboard'a duser)"
  );
  // 2026-11-13: Yuk Testi BMW Hub menusune tasindi (/yuk-testi); Nginx Hub sekme seridinde ARTIK YOK, eski
  // ?tab=yuktesti adresi App.tsx'te TasinanSekme ile yeni sayfaya yonlenir (bmw-hub-sekmeler BS6 da bakar).
  assert.ok(
    !blok(page, 'const HUB_TABS = [', '] as const;', 'HUB_TABS').includes("id: 'yuktesti'"),
    'Yuk Testi Nginx Hub seridinde hala var'
  );
  assert.match(
    oku('src', 'App.tsx'),
    esnek(
      /<TasinanSekme param="tab" deger="yuktesti" hedef="\/yuk-testi">\s*<NginxConsolePage \/>\s*<\/TasinanSekme>/
    ),
    'eski ?tab=yuktesti yonlenmiyor'
  );
  // Onek eslesmesi: kapi + isAdmin sart; sonradan eklenen prop'lar (kullaniciAdi, 2026-11) bekciyi bozmasin.
  assert.ok(
    iceriyor(
      page,
      "{tab === 'yuktesti' && canSee('tab:nginx:yuktesti') && (<YukTestiTab isAdmin={isAdmin}"
    ) ||
      iceriyor(
        page,
        "{tab === 'yuktesti' && canSee('tab:nginx:yuktesti') && <YukTestiTab isAdmin={isAdmin}"
      ),
    'sekme icerigi gorunurluk kapisindan gecmiyor ya da isAdmin verilmiyor'
  );
  assert.ok(
    blok(page, 'const SOURCE_OF: Record<Tab, SourceKey | null> = {', '};', 'SOURCE_OF').includes(
      "yuktesti: 'yuktesti'"
    ),
    'SOURCE_OF kaydi yok ya da baska kaynaga bagli'
  );
  assert.ok(
    page.includes("import { YukTestiTab } from './YukTestiTab';"),
    'YukTestiTab ice aktarilmiyor'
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

test('YTE-3 kaynak notu: kendi kaynak anahtari; var olan bir AWX isini sahiplenmez', () => {
  const note = oku(...NGINX, 'SourceNote.tsx');
  const tip = blok(note, 'export type SourceKey =', ';', 'SourceKey');
  assert.ok(tip && tip.includes("'yuktesti'"), 'SourceKey birlesiminde yuktesti yok');
  const kaynaklar = blok(note, 'const SOURCES: Record<SourceKey', '\n};', 'SOURCES');
  // Son kayit: kapanis virgulsuz (trailingComma: none); blok, kaydin kendi girintisindeki `}`ye kadar.
  const yuk = blok(kaynaklar, 'yuktesti: {', '\n  }', 'yuktesti kaynagi');
  // Diger kaynaklarin is adlari (nginx_console_fetch, nginx_audit, nginx_cis, ...) bu notta GECMEZ.
  const digerIsler = [...kaynaklar.replace(yuk, '').matchAll(/job: '([^']+)'/g)]
    .flatMap((m) => m[1].split(/[^a-z_]+/))
    .filter((x) => /^[a-z]+_[a-z_]+$/.test(x));
  // Okuma bekcisi: bilinen dokum / denetim islerinin HEPSI okunmus olmali (sayi degil ad; 2026-12-04'te SPA
  // Uygulamalari'nin nginx_config_audit + route_inventory notu kalkti, sayi 7'den 5'e indi).
  for (const is of [
    'nginx_console_fetch',
    'nginx_audit',
    'nginx_cis',
    'nginx_ratelimit_inventory',
    'nginx_metadata'
  ]) {
    assert.ok(
      digerIsler.includes(is),
      `diger kaynaklarin is adlari okunamadi: ${is} :: ${digerIsler.join(',')}`
    );
  }
  for (const ad of digerIsler) {
    assert.ok(!yuk.includes(ad), `yuktesti notu var olan '${ad}' isini sahipleniyor`);
  }
  assert.match(yuk, /job: '[^']*nginx_loadtest/, "notta yuk testi playbook'u yazmiyor");
  assert.match(
    yuk,
    /Zamanlanmış tarama yok/,
    'notta verinin zamanlanmis taramadan gelmedigi yazmiyor'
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
