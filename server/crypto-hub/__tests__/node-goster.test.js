// server/crypto-hub/__tests__/node-goster.test.js - Indexer / Node "Goster" (tikla-goster) bekcileri.
//
// Kullanici (2026-12-10): "sansurlu **** kisimlari kaldir" -> secim: tikla-goster, yalniz ekran,
// test + prod. Kilitlenen iddialar:
//   G1 /node-read tek seferlik RSA-3072 ACIK anahtar gonderir; gizli anahtar yanitta / DB'de yok.
//   G2 /nodes varsayilan MASKELI: ham deger ve sifreli metin yanitta yok; grup `acilabilir`, okuma
//      `gosterim` isaretleri.
//   G3 /node-reveal: ham deger yalniz bu ucun yanitinda; no-store; denetim ONCE ve degersiz; log,
//      denetim, DB, Smart temiz.
//   G4 yetki okuma kapisiyla ayni: yetkisiz / yalniz Wyden 403; prod goruntuleyici prod'da acar.
//   G5 denetim yazilamazsa deger DONMEZ (503).
//   G6 anahtar yok (Portal yeniden basladi) / okuma bayat / baska okuma -> 409, deger yok.
//   G7 tasinmis parca (onek) -> 'hata'; sha tutarsiz -> 'tutarsiz'; deger donmez.
//   G9 anahtar omru: okuma bitisinden 10 dk sonra supurulur (yeni okuma olmasa da); ayni kiracinin
//      yeni okumasi eski anahtari siler; denetim beklenirken okuma degisirse 409.
//   G8 parseRevealLines: baska kiraci, bozuk base64, parca sayisi uyusmazligi, cok_uzun; NODEENVX
//      parseNodeLines'a (ekran / Smart / plan) karismaz.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const H = require('./_node_harness.cjs');

const { K, T, G_EVM, G_BTC, VAL, SIR } = H;
const P = 'metaco_das_prod';

async function ile(fn) {
  const h = await H.kur();
  try {
    await fn(h);
  } finally {
    await h.kapat();
  }
}

/** Okuma isini baslatir, betik ciktisini (sifreli satirlarla) bitirir, sonucu bellege alir. */
async function oku(h, kim = K.metacocu, t = T, o = {}) {
  let r = await h.istek('POST', '/node-read', kim, { tenant: t });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const jobId = r.body.jobId;
  const pub = h.d.launches.at(-1).extraVars.crypto_hub_node_reveal_pub_b64;
  const lines = o.anahtarsiz ? H.satirlar({ t }) : H.revealSatirlari(H.satirlar({ t }), pub, o);
  h.bitir(jobId, lines, 'successful', t);
  r = await h.istek('GET', `/node-read/1/${jobId}`, kim);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.bitti, true);
  return { jobId, pub, lines };
}

const hamYok = (metin, neden) => {
  for (const v of [VAL.a, VAL.b, VAL.btcRpc, VAL.dotAuth, SIR, 'KEYA', 'KEYB']) {
    assert.ok(!metin.includes(v), `${neden}: ham deger (${v.slice(0, 12)}...)`);
  }
};

test('G1 /node-read tek seferlik RSA-3072 acik anahtar; gizli anahtar disari cikmaz', () =>
  ile(async (h) => {
    const { pub, jobId } = await oku(h);
    const k = crypto.createPublicKey({
      key: Buffer.from(pub, 'base64'),
      format: 'der',
      type: 'spki'
    });
    assert.equal(k.asymmetricKeyType, 'rsa');
    assert.equal(k.asymmetricKeyDetails.modulusLength, 3072);
    const kayit = h.NODE.ACMA_ANAHTARLARI.get(`1:${jobId}`);
    assert.ok(kayit, 'gizli anahtar kaydi yok');
    assert.equal(kayit.tenantKey, T);
    const pem = kayit.anahtar.export({ type: 'pkcs8', format: 'pem' });
    const govde = pem.split('\n').slice(1, 3).join('');
    const her = JSON.stringify({ h: h.d.history, db: h.d.dbParams, l: h.d.logs, a: h.d.audits });
    assert.ok(!her.includes(govde), 'gizli anahtar is gecmisinde / DB / log / denetimde');
    // Ikinci okuma YENI anahtar (tek seferlik)
    h.d.jobs.clear();
    const ikinci = await oku(h, K.metacocu, T);
    assert.notEqual(ikinci.pub, pub, 'anahtar okumalar arasinda yeniden kullanildi');
  }));

test('G2 /nodes varsayilan maskeli; acilabilir / gosterim isaretleri; sifreli metin yanitta yok', () =>
  ile(async (h) => {
    const { lines } = await oku(h);
    const r = await h.istek('GET', `/nodes?tenant=${T}`, K.metacocu);
    assert.equal(r.status, 200);
    assert.equal(r.body.okuma.gosterim, 'var');
    const g = r.body.gruplar.find((x) => x.id === G_EVM);
    assert.equal(g.acilabilir, true);
    const govde = JSON.stringify(r.body);
    hamYok(govde, '/nodes');
    for (const l of lines.filter((x) => x.startsWith('NODEENVX'))) {
      assert.ok(!govde.includes(l.split('\t')[8].slice(0, 40)), '/nodes yanitinda sifreli metin');
    }
    assert.ok(
      g.envler.every((e) => !('deger' in e)),
      'envler deger alani tasiyor'
    );
  }));

test('G3 /node-reveal: ham deger yalniz yanitta, no-store; denetim degersiz; log / DB / Smart temiz', () =>
  ile(async (h) => {
    const { jobId } = await oku(h);
    const r = await h.istek('POST', '/node-reveal', K.metacocu, { tenant: T, grup: G_EVM });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.headers['cache-control'], 'no-store');
    assert.equal(r.body.jobId, jobId);
    const okunan = h.NODE.NODE_OKUMA.get(T).parsed.envler.filter(
      (e) => e.grup === G_EVM && e.kaynak === 'literal'
    );
    assert.equal(r.body.degerler.length, okunan.length);
    for (const d of r.body.degerler) {
      assert.equal(d.durum, 'tam', JSON.stringify(d));
      assert.ok([VAL.a, VAL.b].includes(d.deger), `cozulen deger beklenmedik: ${d.deger}`);
    }
    assert.ok(r.body.degerler.some((d) => d.deger === VAL.a));
    const a = h.d.audits.filter((x) => x.action === 'crypto_hub_node_env_reveal');
    assert.equal(a.length, 1, 'denetim kaydi yok');
    const detay = JSON.parse(a[0].opts.detail);
    assert.equal(detay.tenant, T);
    assert.equal(detay.jobId, jobId);
    assert.equal(detay.grup, G_EVM);
    assert.ok(detay.envler.length > 0);
    hamYok(JSON.stringify(h.d.audits), 'denetim');
    hamYok(JSON.stringify(h.d.logs), 'log');
    hamYok(
      JSON.stringify({ db: h.d.dbParams, hi: h.d.history, sm: h.d.smartTickets }),
      'DB / Smart'
    );
    // Baska grup yalniz kendi degerlerini dondurur (eski tip: btc)
    const b = await h.istek('POST', '/node-reveal', K.metacocu, { tenant: T, grup: G_BTC });
    assert.equal(b.status, 200, JSON.stringify(b.body));
    assert.ok(
      b.body.degerler.every((d) => ![VAL.a, VAL.b].includes(d.deger)),
      'grup disi deger'
    );
    assert.ok(b.body.degerler.some((d) => d.deger === VAL.btcRpc));
  }));

test('G4 yetki okuma kapisiyla ayni; prod goruntuleyici prod degerini acar', () =>
  ile(async (h) => {
    await oku(h);
    for (const [kim, kod] of [
      [K.yetkisiz, 403],
      [K.wydenci, 403]
    ]) {
      const r = await h.istek('POST', '/node-reveal', kim, { tenant: T, grup: G_EVM });
      assert.equal(r.status, kod, kim.username);
      hamYok(JSON.stringify(r.body), kim.username);
    }
    let r = await h.istek('POST', '/node-reveal', K.metacocu, { tenant: T, grup: 'gecersiz grup' });
    assert.equal(r.status, 400);
    r = await h.istek('POST', '/node-reveal', K.nodecu, { tenant: T, grup: G_EVM });
    assert.equal(r.status, 200, 'node yetkilisi gosteremedi');
    // Prod: salt goruntuleyici (ayri oge) prod okumasinda gosterir; prod'da yetkisiz kapali.
    await oku(h, K.prodcu, P);
    r = await h.istek('POST', '/node-reveal', K.prodcu, { tenant: P, grup: G_EVM });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.ok(r.body.degerler.some((d) => d.deger === VAL.a));
    r = await h.istek('POST', '/node-reveal', K.wydenci, { tenant: P, grup: G_EVM });
    assert.equal(r.status, 403);
    // Motor okunamazsa kapali
    r = await h.istek(
      'POST',
      '/node-reveal',
      { ...K.prodcu, motorBozuk: true },
      { tenant: P, grup: G_EVM }
    );
    assert.equal(r.status, 403);
  }));

test('G5 denetim yazilamazsa deger donmez (503)', () =>
  ile(async (h) => {
    await oku(h);
    h.d.auditRed = true;
    const r = await h.istek('POST', '/node-reveal', K.metacocu, { tenant: T, grup: G_EVM });
    assert.equal(r.status, 503);
    assert.equal(r.body.blocked, 'node_acma_denetim');
    hamYok(JSON.stringify(r.body), '503 govdesi');
    assert.equal(r.body.degerler, undefined);
  }));

test('G6 anahtar yok / bayat okuma / anahtarsiz betik -> 409, deger yok', () =>
  ile(async (h) => {
    await oku(h);
    // Portal yeniden basladi: gizli anahtar bellekte yok
    h.NODE.ACMA_ANAHTARLARI.clear();
    let r = await h.istek('POST', '/node-reveal', K.metacocu, { tenant: T, grup: G_EVM });
    assert.equal(r.status, 409);
    assert.equal(r.body.blocked, 'node_acma_yok');
    r = await h.istek('GET', `/nodes?tenant=${T}`, K.metacocu);
    assert.equal(r.body.okuma.gosterim, 'yeniden_oku');
    assert.ok(r.body.gruplar.every((g) => g.acilabilir === false));

    // Bayat okuma (10 dk'dan eski)
    h.d.jobs.clear();
    await oku(h);
    h.NODE.NODE_OKUMA.get(T).at -= 11 * 60 * 1000;
    r = await h.istek('POST', '/node-reveal', K.metacocu, { tenant: T, grup: G_EVM });
    assert.equal(r.status, 409);
    r = await h.istek('GET', `/nodes?tenant=${T}`, K.metacocu);
    assert.equal(r.body.okuma.gosterim, 'bayat');
    assert.ok(r.body.gruplar.every((g) => g.acilabilir === false));

    // Eski betik (NODEENVX basmaz): dugme yok, gosterim 'yok'
    h.d.jobs.clear();
    await oku(h, K.metacocu, T, { anahtarsiz: true });
    r = await h.istek('GET', `/nodes?tenant=${T}`, K.metacocu);
    assert.equal(r.body.okuma.gosterim, 'yok');
    assert.ok(r.body.gruplar.every((g) => g.acilabilir === false));
    r = await h.istek('POST', '/node-reveal', K.metacocu, { tenant: T, grup: G_EVM });
    assert.equal(r.status, 200);
    assert.ok(r.body.degerler.every((d) => d.deger === null && d.durum === 'yok'));
  }));

test('G7 tasinmis parca ve sha tutarsizligi: deger donmez', () =>
  ile(async (h) => {
    await oku(h, K.metacocu, T, { bozuk: (env) => env.e === 'NODE_ADDR' });
    let r = await h.istek('POST', '/node-reveal', K.metacocu, { tenant: T, grup: G_EVM });
    assert.equal(r.status, 200);
    const tasinan = r.body.degerler.filter((d) => d.env === 'NODE_ADDR');
    assert.ok(tasinan.length > 0);
    assert.ok(
      tasinan.every((d) => d.deger === null && d.durum === 'hata'),
      JSON.stringify(tasinan)
    );
    assert.ok(r.body.degerler.some((d) => d.env !== 'NODE_ADDR' && d.durum === 'tam'));

    h.d.jobs.clear();
    await oku(h, K.metacocu, T, { deger: () => 'https://sahte.invalid/' });
    r = await h.istek('POST', '/node-reveal', K.metacocu, { tenant: T, grup: G_EVM });
    assert.ok(r.body.degerler.every((d) => d.deger === null && d.durum === 'tutarsiz'));
    assert.ok(!JSON.stringify(r.body).includes('sahte.invalid'));
  }));

test('G8 parseRevealLines: kiraci, bicim, parca sayisi, cok_uzun; parseNodeLines karismaz', () => {
  const NODE = require('../node.cjs');
  const { publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 3072 });
  const pub = publicKey.export({ type: 'spki', format: 'der' }).toString('base64');
  const lines = H.revealSatirlari(H.satirlar(), pub);
  const x = lines.filter((l) => l.startsWith('NODEENVX'));
  assert.ok(x.length > 0);
  const { sifreli, arac } = NODE.parseRevealLines(lines, T);
  assert.equal(arac, 'var');
  assert.ok([...sifreli.values()].every((s) => s.durum === 'tam'));
  assert.equal(
    NODE.parseRevealLines(lines, 'metaco_baska').sifreli.size,
    0,
    'baska kiraci kabul edildi'
  );

  const f = x[0].split('\t');
  const k = `${f[3]}\u0000${f[4]}\u0000${f[5]}`;
  const bozuk = (yeni) =>
    NODE.parseRevealLines([...lines.filter((l) => l !== x[0]), yeni], T).sifreli.get(k);
  assert.equal(
    bozuk([...f.slice(0, 8), 'a$b'].join('\t')).durum,
    'hata',
    'bozuk base64 kabul edildi'
  );
  assert.equal(
    bozuk([...f.slice(0, 6), '0', '2', f[8]].join('\t')).durum,
    'eksik',
    'tek parca / 2'
  );
  const celiski = [...lines, [...f.slice(0, 6), '1', '2', f[8]].join('\t')];
  assert.equal(NODE.parseRevealLines(celiski, T).sifreli.get(k).durum, 'hata', 'n uyusmazligi');
  assert.equal(bozuk([...f.slice(0, 6), '0', '99', f[8]].join('\t')).durum, 'hata', 'parca siniri');
  assert.equal(
    NODE.parseRevealLines([...lines.filter((l) => l !== x[0])], T).sifreli.get(k)?.durum ?? 'eksik',
    'eksik'
  );
  assert.equal(
    NODE.parseRevealLines(
      [['NODEENVX', T, G_EVM, f[3], f[4], f[5], 0, 0, 'cok_uzun'].join('\t')],
      T
    ).sifreli.get(k).durum,
    'cok_uzun'
  );
  const p = NODE.parseNodeLines(lines);
  const pj = JSON.stringify(p, (_k, v) => (v instanceof Map ? [...v] : v));
  assert.ok(!pj.includes(f[8].slice(0, 40)), 'sifreli metin parseNodeLines ciktisina karisti');
  assert.ok(!p.hatalar.length, JSON.stringify(p.hatalar));
});

test('G9 anahtar omru: bitisten 10 dk sonra supurulur; yeni okuma eskisini siler; denetim sirasinda degisim 409', () =>
  ile(async (h) => {
    const ilk = await oku(h);
    const A = h.NODE.ACMA_ANAHTARLARI;
    assert.ok(A.has(`1:${ilk.jobId}`));
    // Ayni kiracinin yeni okumasi: eski (bitmis) anahtar hemen gider
    h.d.jobs.clear();
    const ikinci = await oku(h);
    assert.ok(!A.has(`1:${ilk.jobId}`), 'eski anahtar yeni okumadan sonra bellekte');
    assert.ok(A.has(`1:${ikinci.jobId}`));
    // Yeni okuma baslatilmasa da: bitisten 10 dk sonra supurme anahtari siler
    h.NODE.acmaSupur(Date.now() + 9 * 60 * 1000);
    assert.ok(A.has(`1:${ikinci.jobId}`), 'taze okumanin anahtari erken silindi');
    h.NODE.acmaSupur(Date.now() + 11 * 60 * 1000);
    assert.equal(A.size, 0, 'bayat okumanin gizli anahtari bellekte kaldi');

    // Uzun is: launch'tan 25 dk sonra biten okumanin anahtari bitisten itibaren 10 dk yasar
    A.set('9:9', {
      tenantKey: T,
      at: Date.now() - 25 * 60 * 1000,
      okumaAt: Date.now(),
      sifreli: new Map()
    });
    h.NODE.acmaSupur();
    assert.ok(A.has('9:9'), 'uzun isin taze okumasinin anahtari launch yasina gore silindi');
    // Bitmemis is: launch + is siniri + 10 dk sonra gider
    A.set('9:8', { tenantKey: T, at: Date.now() - 21 * 60 * 1000, okumaAt: null, sifreli: null });
    h.NODE.acmaSupur();
    assert.ok(!A.has('9:8'), 'bitmeyen isin anahtari sinirsiz kaldi');
    A.clear();

    // Denetim beklenirken okuma degisir -> 409, deger yok
    h.d.jobs.clear();
    await oku(h);
    const NODE = h.NODE;
    h.d.auditKanca = () => {
      NODE.NODE_OKUMA.get(T).at -= 11 * 60 * 1000;
    };
    const r = await h.istek('POST', '/node-reveal', K.metacocu, { tenant: T, grup: G_EVM });
    assert.equal(r.status, 409, JSON.stringify(r.body));
    hamYok(JSON.stringify(r.body), 'denetim sonrasi bayat');
  }));
