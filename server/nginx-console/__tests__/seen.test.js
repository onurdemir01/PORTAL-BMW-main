// server/nginx-console/__tests__/seen.test.js — "Cogu sunucu Offline" (2026-09-22).
//
// fetch playbook'u parmak izi degismeyen sunucuda dokumu yeniden yazmaz; Portal "online"i
// dokum mtime'indan turetiyordu -> konfigurasyonu degismeyen her sunucu Offline gorunuyordu.
// Simdi raw/_seen.json ({at, hosts:{HOST: iso}}) okunur, son gorulme = max(dokum, seen).
// Ayrica: dump betigi nginx -t'yi estate standardiyla (dzdo, -e /web_log/error.log) kosar.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nc-seen-'));
fs.mkdirSync(path.join(dir, 'raw'));
process.env.NGINX_CONSOLE_DIR = dir;
const nc = require('../index.cjs');
const seenAtOf = nc._seenAtOfForTest;
const seenMap = nc._seenMapForTest;
const seenPath = path.join(dir, 'raw', '_seen.json');

test('SEEN1 _seen.json yokken son gorulme = dokum mtime; dokum da yoksa null', () => {
  assert.equal(seenAtOf('ORNGXP40', null), null);
  assert.equal(seenAtOf('ORNGXP40', '2026-09-20T01:00:00.000Z'), '2026-09-20T01:00:00.000Z');
});

test('SEEN2 host bazli kayit: seen > dokum ise seen; baska host etkilenmez; kucuk harf host', () => {
  fs.writeFileSync(
    seenPath,
    JSON.stringify({
      at: '2026-09-22T02:00:00Z',
      hosts: { ORNGXP40: '2026-09-22T02:00:00Z', orngxp41: '2026-09-21T02:00:00Z' }
    })
  );
  assert.equal(seenAtOf('ORNGXP40', '2026-09-20T01:00:00.000Z'), '2026-09-22T02:00:00.000Z');
  assert.equal(seenAtOf('orngxp41', null), '2026-09-21T02:00:00.000Z');
  // dokum daha yeni ise dokum kazanir
  assert.equal(seenAtOf('ORNGXP41', '2026-09-22T05:00:00.000Z'), '2026-09-22T05:00:00.000Z');
  assert.equal(seenAtOf('ORNGXP99', null), null);
  assert.equal(seenMap().at, '2026-09-22T02:00:00.000Z');
});

test('SEEN3 dosya degisince yeniden okunur (mtime); eski liste bicimi (hosts: []) da kabul', async () => {
  await new Promise((r) => setTimeout(r, 20));
  fs.writeFileSync(seenPath, JSON.stringify({ at: '2026-09-23T02:00:00Z', hosts: ['ORNGXP50'] }));
  const now = new Date();
  fs.utimesSync(seenPath, now, now);
  assert.equal(seenAtOf('ORNGXP50', null), '2026-09-23T02:00:00.000Z');
  assert.equal(seenAtOf('ORNGXP40', null), null, 'yeni dosyada olmayan host dusmeli');
});

test('SEEN4 bozuk JSON: hata firlatmaz, yalniz dokum mtime kullanilir', async () => {
  await new Promise((r) => setTimeout(r, 20));
  fs.writeFileSync(seenPath, '{bozuk');
  const now = new Date();
  fs.utimesSync(seenPath, now, now);
  assert.equal(seenAtOf('ORNGXP50', '2026-09-01T00:00:00.000Z'), '2026-09-01T00:00:00.000Z');
});

test("SEEN5 playbook _seen.json yazar (birlestirerek) ve dump betigi nginx -t'yi dzdo + -e ile kosar", () => {
  const pb = fs.readFileSync(
    path.join(
      __dirname,
      '..',
      '..',
      'ansible',
      'playbooks',
      'bmw_portal',
      'nginx_console',
      'nginx_console_fetch.yml'
    ),
    'utf8'
  );
  assert.ok(pb.includes('/raw/_seen.json'), 'playbook _seen.json yazmali');
  assert.ok(
    /ansible\.builtin\.slurp:[\s\S]*_seen\.json/.test(pb),
    'once mevcut dosya okunmali (secili yenileme digerlerini silmesin)'
  );
  assert.ok(/combine\(seen_new\)/.test(pb), 'onceki kayitlarla birlestirilmeli');
  assert.ok(
    /selectattr\('ok'\)/.test(pb.slice(pb.indexOf('seen_hosts:'))),
    'yalniz ulasilan (ok) hostlar yazilmali'
  );
  const sh = fs.readFileSync(
    path.join(
      __dirname,
      '..',
      '..',
      'ansible',
      'playbooks',
      'bmw_portal',
      'nginx_console',
      'files',
      'nginx_console_dump.sh'
    ),
    'utf8'
  );
  assert.ok(
    /dzdo -n "\$\{NGINX_T_CMD\[@\]\}"/.test(sh),
    'nginx -t dzdo ile kosmali (estate standardi)'
  );
  assert.ok(
    /-e "\$\{NGINX_ERRLOG:-\/web_log\/error\.log\}" -t/.test(sh),
    'nginx -t -e /web_log/error.log ile kosmali'
  );
  assert.ok(
    /elif out="\$\("\$\{NGINX_T_CMD\[@\]\}" 2>&1\)"/.test(sh),
    'dzdo olmazsa eski yol denenmeli'
  );
});

test("SEEN6 Nginx Hub UI: Online = son gorulme (seenAt), Denetim nginx sekmeleri Hub'da, seed temiz", () => {
  const nim = fs.readFileSync(
    path.join(__dirname, '..', '..', '..', 'src', 'components', 'nginx_console', 'NimTabs.tsx'),
    'utf8'
  );
  assert.ok(
    /export function lastSeen\(h: NcHost\)/.test(nim),
    'isOnline lastSeen uzerinden olmali'
  );
  assert.ok(/const s = lastSeen\(h\);/.test(nim), 'isOnline lastSeen uzerinden olmali');
  assert.ok(nim.includes('Production: Pendik / Ankara'), 'Dashboard kaynak + lokasyon kartlari');
  assert.ok(nim.includes('title="Kaynaklar"'), 'Dashboard kaynak + lokasyon kartlari');
  assert.ok(
    /baslik: 'Son görülme'[\s\S]*baslik: 'Son dokum'/.test(nim),
    'Instances: son gorulme ve son dokum ayri sutun'
  );
  const hub = fs.readFileSync(
    path.join(
      __dirname,
      '..',
      '..',
      '..',
      'src',
      'components',
      'nginx_console',
      'NginxConsolePage.tsx'
    ),
    'utf8'
  );
  // Kapi (canSee) arada olabilir: sekmenin BIR BILESEN actigini dogrula, yazimini degil.
  // 'spa' ARTIK AYRI SEKME DEGIL: 2026-10-08'de 'spadiscovery' ile birlesti (NginxSpaBirlesik);
  // "Ortamlar" alt bolumu 2026-12-01'de kalkti. Yetki anahtari `tab:nginx:spa` YASIYOR -
  // 'spadiscovery' ile VEYA'lanip tum bolumleri aciyor (bkz. nginx-hub-access NH-A5).
  for (const id of ['spadiscovery', 'api', 'envanter', 'audit']) {
    assert.ok(new RegExp(`\\{tab === '${id}'[\\s\\S]{0,80}<`).test(hub), `Hub sekmesi yok: ${id}`);
  }
  // Birlesik sayfa UC bolumu de aciyor olmali (Ozet, Uygulamalar, Nginx filolari): biri dusunce oteki sessizce
  // kaybolmasin. 2026-12-02: Ozet SpaOzetGenel. 2026-12-04 (P1): veri tazeligi satiri (SpaVeriTazeligi) bolumlerden
  // ONCE, her bolumde. 2026-12-04 (P7, I53): Bulgular (SpaEnvanterOzet) kalkti; sorunlar Uygulamalar'in Sorun
  // sutununda, sayfanin onOpen'i (Konfigurasyon'da sunucu acar) Uygulamalar'a gider.
  const bir = fs.readFileSync(
    path.join(
      __dirname,
      '..',
      '..',
      '..',
      'src',
      'components',
      'nginx_console',
      'NginxSpaBirlesik.tsx'
    ),
    'utf8'
  );
  assert.ok(
    /etkin === 'ozet' && <SpaOzetGenel \/>/.test(bir),
    'birlesik sayfa Ozet ve Uygulamalar bolumlerini acmali'
  );
  assert.ok(
    /etkin === 'kesif' && <NginxSpaDiscovery onOpen=\{onOpen\} \/>/.test(bir),
    'birlesik sayfa Ozet ve Uygulamalar bolumlerini acmali'
  );
  assert.ok(!/SpaEnvanterOzet\b/.test(bir), 'kaldirilan Bulgular bolumu geri gelmis');
  assert.ok(!/'bulgular'/.test(bir), 'kaldirilan Bulgular bolumu geri gelmis');
  assert.ok(
    !fs.existsSync(
      path.join(
        __dirname,
        '..',
        '..',
        '..',
        'src',
        'components',
        'nginx_console',
        'SpaEnvanterOzet.tsx'
      )
    ),
    'kaldirilan Bulgular dosyasi (SpaEnvanterOzet.tsx) geri gelmis'
  );
  assert.ok(!/<NginxSpaAudit\b/.test(bir), 'kaldirilan Ortamlar bolumu geri gelmis');
  assert.ok(
    !/from '@\/components\/DenetimPage'/.test(bir),
    'kaldirilan Ortamlar bolumu geri gelmis'
  );
  // Nginx filolari (2026-11-30 Tutarlilik'tan "Envanter" olarak tasindi; 2026-12-04 adi degisti) de acilmali;
  // bolumler tek gorunurluk kapisina (`gorunur` = tab:nginx:spadiscovery VEYA tab:nginx:spa; uclar ayni VEYA'yi
  // uygular) bagli.
  assert.ok(
    /etkin === 'filo' && <SpaEnvanter \/>/.test(bir),
    'birlesik sayfa Nginx filolari bolumunu acmiyor'
  );
  const tazelik = bir.indexOf('<SpaVeriTazeligi />');
  assert.ok(
    tazelik > 0,
    'veri tazeligi satiri gorunurluk kapisindan sonra, bolumlerden once (her bolumde) cizilmeli'
  );
  assert.ok(
    tazelik < bir.indexOf("etkin === 'ozet' &&"),
    'veri tazeligi satiri gorunurluk kapisindan sonra, bolumlerden once (her bolumde) cizilmeli'
  );
  assert.ok(
    tazelik > bir.indexOf('if (!gorunur) {'),
    'veri tazeligi satiri gorunurluk kapisindan sonra, bolumlerden once (her bolumde) cizilmeli'
  );
  assert.ok(
    /export default function NginxSpaBirlesik\(\{ gorunur, onOpen \}/.test(bir),
    'SPA Uygulamalari bolumleri gorunurluk kapisina bagli degil'
  );
  assert.ok(
    /if \(!gorunur\) \{/.test(bir),
    'SPA Uygulamalari bolumleri gorunurluk kapisina bagli degil'
  );
  const den = fs.readFileSync(
    path.join(__dirname, '..', '..', '..', 'src', 'components', 'DenetimPage.tsx'),
    'utf8'
  );
  assert.ok(!/id: 'nginx(api|env|audit)?'/.test(den), 'Denetim sekme cubugunda nginx kalmamali');
  assert.ok(/export const NGINX_DENETIM_HELP/.test(den), 'yardim export');
  assert.ok(!/NginxSpaAudit/.test(den), 'kaldirilan Ortamlar bileseni (NginxSpaAudit) geri gelmis');
  const setup = fs.readFileSync(path.join(__dirname, '..', '..', 'db', 'mssql-setup.cjs'), 'utf8');
  assert.ok(!/element_key: 'tab:denetim:nginx/.test(setup), "tab:denetim:nginx* seed'i kalmamali");
  assert.ok(/await removeMovedDenetimTabs\(pool\)/.test(setup), 'eski satirlar acilista silinmeli');
  const gate = fs.readFileSync(path.join(__dirname, '..', '..', 'audit', 'denetim.cjs'), 'utf8');
  // Kural ayni, YAZIMI degisti (ic ice sekme kapisi eklendi): metin yerine ANLAM aranir.
  const i = gate.indexOf('NGINX_PATH.test(req.path)');
  assert.ok(i > 0, 'nginx denetim uclari icin ayri yol suzgeci yok');
  assert.match(
    gate.slice(i, i + 400),
    /requireVisible\('NginxConsole'\)/,
    'nginx denetim uclari NginxConsole sayfa kapisiyla'
  );
  const vis = fs.readFileSync(
    path.join(__dirname, '..', '..', 'auth', 'visibility-routes.cjs'),
    'utf8'
  );
  assert.ok(
    !/DENETIM_TAB_KEYS = \[[^\]]*'nginx'/.test(vis),
    'Denetim Erisimi listesinde nginx kalmamali'
  );
});
