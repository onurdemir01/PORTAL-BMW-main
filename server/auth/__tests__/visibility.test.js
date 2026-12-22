// server/auth/__tests__/visibility.test.js — Gorunurluk motorunun SAF karar mantigi
// (DB gerektirmez). Cozunurluk onceligini dogrular: enabled kill-switch → admin → user
// kurali > role kurali → default_visible. Bkz. server/auth/visibility.cjs.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const db = require('../../db/index.cjs');
const {
  _decide: decide,
  _buildRuleIndex: buildRuleIndex,
  requireVisiblePrefix
} = require('../visibility.cjs');

function mockRes() {
  return {
    statusCode: 0,
    body: null,
    headers: {},
    // `setHeader`: oturum 401'leri `oturumYok(res)` ile imzalaniyor (P1-3).
    // Sahte res bunu tasimazsa gercek kod yolu TypeError ile duser.
    setHeader(k, v) {
      this.headers[String(k).toLowerCase()] = v;
      return this;
    },
    status(c) {
      this.statusCode = c;
      return this;
    },
    json(b) {
      this.body = b;
      return this;
    }
  };
}

const EL = (over = {}) => ({ element_key: 'page:x', enabled: 1, default_visible: 1, ...over });

test('disabled element herkese kapalı — admin dahil (global kill-switch)', () => {
  const idx = buildRuleIndex([]);
  assert.equal(decide(EL({ enabled: 0 }), idx, 'Admin', 'jdoe'), false);
  assert.equal(decide(EL({ enabled: 0 }), idx, 'User', 'jdoe'), false);
});

test('enabled element: admin her zaman görür (kurallardan bağımsız)', () => {
  const idx = buildRuleIndex([
    { element_key: 'page:x', principal_type: 'role', principal_id: 'Admin', allow: 0 }
  ]);
  assert.equal(decide(EL(), idx, 'Admin', 'jdoe'), true);
});

test('user kuralı role kuralını EZER (user deny > role allow)', () => {
  const idx = buildRuleIndex([
    { element_key: 'page:x', principal_type: 'role', principal_id: 'User', allow: 1 },
    { element_key: 'page:x', principal_type: 'user', principal_id: 'jdoe', allow: 0 }
  ]);
  assert.equal(decide(EL(), idx, 'User', 'jdoe'), false);
});

test('user allow, role deny → user allow kazanır', () => {
  const idx = buildRuleIndex([
    { element_key: 'page:x', principal_type: 'role', principal_id: 'User', allow: 0 },
    { element_key: 'page:x', principal_type: 'user', principal_id: 'jdoe', allow: 1 }
  ]);
  assert.equal(decide(EL(), idx, 'User', 'jdoe'), true);
});

test('yalnızca role kuralı: allow → görünür, deny → gizli', () => {
  const allow = buildRuleIndex([
    { element_key: 'page:x', principal_type: 'role', principal_id: 'User', allow: 1 }
  ]);
  const deny = buildRuleIndex([
    { element_key: 'page:x', principal_type: 'role', principal_id: 'User', allow: 0 }
  ]);
  assert.equal(decide(EL({ default_visible: 0 }), allow, 'User', 'jdoe'), true);
  assert.equal(decide(EL({ default_visible: 1 }), deny, 'User', 'jdoe'), false);
});

test('hiç kural yoksa default_visible geçerli', () => {
  const idx = buildRuleIndex([]);
  assert.equal(decide(EL({ default_visible: 1 }), idx, 'User', 'jdoe'), true);
  assert.equal(decide(EL({ default_visible: 0 }), idx, 'User', 'jdoe'), false);
});

test('principal_id eşleşmesi büyük/küçük harf duyarsız', () => {
  const idx = buildRuleIndex([
    { element_key: 'page:x', principal_type: 'user', principal_id: 'JDoe', allow: 0 }
  ]);
  // decide username'i lowercase bekler (resolveVisibility oyle gecirir)
  assert.equal(decide(EL(), idx, 'User', 'jdoe'), false);
});

test('email kurali group/role kurallarini ezer (vis-email-rule mutasyon oldurucu)', () => {
  const denyOverGroup = buildRuleIndex([
    { element_key: 'page:x', principal_type: 'group', principal_id: 'grp_ops', allow: 1 },
    { element_key: 'page:x', principal_type: 'email', principal_id: 'jdoe@bank.tr', allow: 0 }
  ]);
  assert.equal(
    decide(EL(), denyOverGroup, 'User', 'jdoe', new Set(['grp_ops']), 'jdoe@bank.tr'),
    false
  );

  const allowOverRole = buildRuleIndex([
    { element_key: 'page:x', principal_type: 'role', principal_id: 'User', allow: 0 },
    { element_key: 'page:x', principal_type: 'email', principal_id: 'jdoe@bank.tr', allow: 1 }
  ]);
  assert.equal(decide(EL(), allowOverRole, 'User', 'jdoe', new Set(), 'jdoe@bank.tr'), true);
});

test('group kurallari birden fazla grupta allow onceligini korur (vis-group-break mutasyon oldurucu)', () => {
  const mixed = buildRuleIndex([
    { element_key: 'page:x', principal_type: 'group', principal_id: 'grp_a', allow: 0 },
    { element_key: 'page:x', principal_type: 'group', principal_id: 'grp_b', allow: 1 },
    { element_key: 'page:x', principal_type: 'role', principal_id: 'User', allow: 0 }
  ]);
  assert.equal(decide(EL(), mixed, 'User', 'jdoe', new Set(['grp_a', 'grp_b'])), true);

  const onlyDeny = buildRuleIndex([
    { element_key: 'page:x', principal_type: 'group', principal_id: 'grp_a', allow: 0 },
    { element_key: 'page:x', principal_type: 'role', principal_id: 'User', allow: 1 }
  ]);
  assert.equal(decide(EL(), onlyDeny, 'User', 'jdoe', new Set(['grp_a'])), false);
});

test('requireVisiblePrefix: exempt yol (ör. /health) auth/görünürlük kontrolüne girmeden geçer', () => {
  const mw = requireVisiblePrefix('Envanter', { exempt: ['/health'] });
  let nexted = false;
  const res = mockRes();
  mw({ path: '/health', headers: {}, session: undefined }, res, () => {
    nexted = true;
  });
  assert.equal(nexted, true);
  assert.equal(res.statusCode, 0); // hic yanit yazilmadi
});

test('requireVisiblePrefix: exempt olmayan yol, session/secret yoksa 401 (auth zorlanır)', () => {
  const mw = requireVisiblePrefix('Envanter', { exempt: ['/health'] });
  let nexted = false;
  const res = mockRes();
  // getRequestUser: session yok + PORTAL_TRUSTED_HEADER_SECRET yok → null → 401
  mw({ path: '/tables', headers: {}, session: undefined }, res, () => {
    nexted = true;
  });
  assert.equal(nexted, false);
  assert.equal(res.statusCode, 401);
  // Bu yol da OTURUM 401'idir: imzasiz kalirsa istemci kapisi burada ateslenmez
  // ve sayfa-onekli uclar 401 firtinasina katki vermeye devam ederdi.
  assert.equal(res.headers['x-portal-session'], 'expired');
});

// canSeeKayitli (2026-12-10, Crypto Hub prod goruntuleme incelemesi): kayitsiz oge canSee'de ACIK,
// canSeeKayitli'de KAPALI; kayitli + kurallaysa ikisi de acik; Admin kayitli ogeyi gorur.
test('canSeeKayitli(): kayitsiz oge gizli (canSee acik sayar); kural ve Admin muafiyeti korunur', async (t) => {
  const { canSee, canSeeKayitli, bumpVersion } = require('../visibility.cjs');
  let elemanlar = [{ element_key: 'CryptoHub', enabled: 1, default_visible: 1 }];
  const kurallar = [
    { element_key: 'yetki:x', principal_type: 'user', principal_id: 'ali', allow: 1 }
  ];
  t.mock.method(db, 'query', async (sql) =>
    /portal_elements/.test(sql) ? { rows: elemanlar } : { rows: kurallar }
  );
  bumpVersion();
  const ali = { username: 'ali', role: 'User' };
  assert.equal(
    await canSee(ali, 'yetki:x'),
    true,
    'canSee kayitsizi acik saymiyor (beklenen eski davranis)'
  );
  assert.equal(await canSeeKayitli(ali, 'yetki:x'), false, 'kayitsiz oge siki kontrolde ACIK');
  assert.equal(await canSeeKayitli({ username: 'admin', role: 'Admin' }, 'yetki:x'), false);
  elemanlar = [...elemanlar, { element_key: 'yetki:x', enabled: 1, default_visible: 0 }];
  bumpVersion();
  assert.equal(await canSeeKayitli(ali, 'yetki:x'), true);
  assert.equal(await canSeeKayitli({ username: 'veli', role: 'User' }, 'yetki:x'), false);
  assert.equal(await canSeeKayitli({ username: 'admin', role: 'Admin' }, 'yetki:x'), true);
  bumpVersion();
});
