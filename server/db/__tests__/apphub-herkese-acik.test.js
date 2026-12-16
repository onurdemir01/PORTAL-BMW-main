// server/db/__tests__/apphub-herkese-acik.test.js - AA1..AA4 (2026-12-16).
//
// Kullanici: "Application Hub'i genel herkesin kullanimina acmani rica ediyorum" + "sahip oldugu tum
// ozellikleri devreye alabiliriz". Seed yalniz YENI satir yazdigi icin kurulu ortamda AppHub yalniz Admin
// rol kuraliyla kalirdi; tek seferlik openAppHubToUsers() User rol kuralini ekler.
//   AA1 seed: AppHub roller Admin + User (yeni kurulum dogrudan acik)
//   AA2 kurulu ortam: User kurali yoksa eklenir, legacy page_visibility senkronlanir, isaret yazilir
//   AA3 isaret varsa hicbir sey yapmaz (adminin sonraki daraltmasi ezilmez); User kurali varsa ikinci kez eklenmez
//   AA4 sunucu: Application Hub router'i Admin degil oturum kapisi kullanir
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { _openAppHubToUsers, _ELEMENT_SEED } = require('../mssql-setup.cjs');

function sahteHavuz({ kurallar = [], isaretler = new Set() } = {}) {
  const yaz = [];
  return {
    kurallar,
    isaretler,
    yaz,
    request() {
      const p = {};
      return {
        input(k, v) {
          p[k] = v;
          return this;
        },
        async query(sql) {
          const s = String(sql).replace(/\s+/g, ' ').trim();
          if (s.startsWith('SELECT 1 FROM portal_config_blobs')) {
            return { recordset: isaretler.has(p.n) ? [{ x: 1 }] : [] };
          }
          if (s.startsWith('INSERT INTO portal_config_blobs')) {
            isaretler.add(p.n);
            return { recordset: [] };
          }
          if (s.startsWith('SELECT 1 FROM portal_element_visibility')) {
            const var_ = kurallar.some(
              (k) =>
                k.element_key === 'AppHub' &&
                k.principal_type === 'role' &&
                k.principal_id === 'User'
            );
            return { recordset: var_ ? [{ x: 1 }] : [] };
          }
          if (s.startsWith('INSERT INTO portal_element_visibility')) {
            yaz.push('kural');
            kurallar.push({
              element_key: 'AppHub',
              principal_type: 'role',
              principal_id: 'User',
              allow: 1
            });
            return { recordset: [] };
          }
          if (s.startsWith('UPDATE page_visibility')) {
            yaz.push('legacy');
            return { recordset: [] };
          }
          throw new Error(`beklenmeyen SQL: ${s}`);
        }
      };
    }
  };
}

test('AA1 seed: AppHub Admin + User', () => {
  const el = _ELEMENT_SEED.find((e) => e.element_key === 'AppHub');
  assert.ok(el, 'AppHub seed yok');
  assert.deepEqual([...el.roles].sort(), ['Admin', 'User']);
});

test('AA2 kurulu ortam: User kurali eklenir, legacy senkronlanir, isaret yazilir', async () => {
  const h = sahteHavuz({
    kurallar: [{ element_key: 'AppHub', principal_type: 'role', principal_id: 'Admin', allow: 1 }]
  });
  await _openAppHubToUsers(h);
  assert.deepEqual(h.yaz, ['kural', 'legacy']);
  assert.ok(h.kurallar.some((k) => k.principal_id === 'User' && k.allow === 1));
  assert.ok(h.isaretler.has('migration:apphub-herkese-acik-2026-12-16'));
});

test('AA3 isaret varsa dokunmaz; User kurali zaten varsa ikinci kez eklenmez', async () => {
  const isaretli = sahteHavuz({ isaretler: new Set(['migration:apphub-herkese-acik-2026-12-16']) });
  await _openAppHubToUsers(isaretli);
  assert.deepEqual(isaretli.yaz, [], 'isaretten sonra yeniden calisti (admin daraltmasi ezilir)');
  const varolan = sahteHavuz({
    kurallar: [{ element_key: 'AppHub', principal_type: 'role', principal_id: 'User', allow: 1 }]
  });
  await _openAppHubToUsers(varolan);
  assert.deepEqual(varolan.yaz, ['legacy']);
  assert.equal(varolan.kurallar.length, 1);
});

test('AA4 Application Hub router oturum kapisinda, Admin kapisinda degil', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', '..', 'app-hub', 'index.cjs'), 'utf8');
  assert.match(src, /router\.use\(requireAuth\)/);
  assert.doesNotMatch(src, /router\.use\(requireAdmin\)/);
  const app = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'src', 'App.tsx'), 'utf8');
  const i = app.indexOf('/application-hub/jvm-karsilastir');
  assert.ok(i > 0);
  assert.doesNotMatch(
    app.slice(Math.max(0, i - 200), i),
    /AdminRoute/,
    'karsilastirma rotasi hala AdminRoute icinde'
  );
});
