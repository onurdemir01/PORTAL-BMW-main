'use strict';
// src/__tests__/sekme-listesi.test.js — Ctrl+K'nın sekme listesi sayfaların kendi listesiyle aynı
//
//   SL1 her sayfanın sekmeleri (kimlik + ad) config/sekmeler.ts'tekiyle birebir: eksik sekme aranınca bulunmaz,
//       fazla ya da eski ad kullanıcıyı olmayan yere götürür
//   SL2 adreste sekme taşıyan sayfalar listede

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const oku = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

/** `id: 'x', … label: 'Y'` çiftleri, verilen iki işaret arasında. */
function sayfaListesi(dosya, basi, sonu) {
  const src = oku(dosya);
  const i = src.indexOf(basi);
  assert.ok(i >= 0, `${dosya}: "${basi}" bulunamadi`);
  const j = src.indexOf(sonu, i);
  assert.ok(j > i, `${dosya}: "${sonu}" bulunamadi`);
  return [...src.slice(i, j).matchAll(/\bid: '([^']+)',\s*label: '([^']+)'/g)].map((m) => [
    m[1],
    m[2]
  ]);
}

const KAYNAK = {
  NginxConsole: ['components/nginx_console/NginxConsolePage.tsx', 'const HUB_TABS = [', 'type Tab'],
  ServerHub: ['components/server_hub/ServerHubPage.tsx', 'const SEKMELER = [', '] as const'],
  Denetim: ['components/DenetimPage.tsx', "{ id: 'ocp', label", '.filter('],
  Performance: ['components/dynatrace/DynatracePage.tsx', "{ id: 'problems', label", '];'],
  Admin: ['components/admin/AdminPage.tsx', "id: 'logxv2'", '\n];']
};

const LISTE = Object.fromEntries(
  oku('config/sekmeler.ts')
    .split("sayfa: '")
    .slice(1)
    .map((b) => [
      b.slice(0, b.indexOf("'")),
      [...b.matchAll(/\['([^']+)', '([^']+)'\]/g)].map((m) => [m[1], m[2]])
    ])
);

const sirali = (l) => l.map((x) => x.join(' | ')).sort((a, b) => a.localeCompare(b));

for (const [sayfa, kaynak] of Object.entries(KAYNAK)) {
  test(`SL1 ${sayfa}: arama listesi sayfanin sekmeleriyle ayni`, () => {
    const gercek = sayfaListesi(...kaynak);
    assert.ok(gercek.length >= 6, `${sayfa}: sekme listesi okunamadi (${gercek.length})`);
    assert.deepEqual(sirali(LISTE[sayfa] || []), sirali(gercek));
  });
}

test('SL2 listede baska sayfa yok', () => {
  assert.deepEqual(Object.keys(LISTE).sort(), Object.keys(KAYNAK).sort());
});
