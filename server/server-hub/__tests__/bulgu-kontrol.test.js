// server/server-hub/__tests__/bulgu-kontrol.test.js - Bulgular "elle dogrulandi, burada bulgu yok" (2026-12-09).
//
//   BK1 kimlik: ayni sunucuda ayni kod iki hedefle iki ayri anahtar; ayni anahtar iki kez cikarsa metin ozetiyle
//       ayrilir; anahtar <= 400 ve kararli (ayni girdi ayni anahtar)
//   BK2 katman (saf): imza tutarsa 'ok' + elleKontrol (onceki seviye); tutmazsa bulgu aynen + elleKontrolGecersiz;
//       kayitlar null / yok -> katman yok
//   BK3 assess butunlugu: isaretli bulgu sunucu durumuna / sayaclarina GIRMEZ; flattenFindings anahtar / imza /
//       elleKontrol tasir; metin degisince (bayat kanit) isaret duser
//   BK4 depo girdi dogrulamasi: not >= 5, imza 32 hex, sonuc BULGU_YOK / GERI_AL (geri alma notsuz); yazim tek
//       transaction ve gecmis satiri
//   BK5 okunamadi != yok: DB hatasinda kontrolleriOku null
//   BK6 uc: 424 (kayitlar okunamadi), 409 (bulgu yok), 409 (kanit degisti), 200 (yazim + denetim + onbellek)
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const {
  assess: assessHam,
  flattenFindings,
  bulguAnahtarla,
  bulguImzasi,
  elleKontrolUygula
} = require('../assess.cjs');

const D = '2026-12-08';
const NOW = Date.parse(`${D}T12:00:00Z`);
const assess = (d, o) => assessHam(d, { now: NOW, ...(o || {}) });

/** Tek uygulama sunucusu: calisan + auto-start kapali JVM ve farkli init betigi (iki uyari bulgusu). */
const veri = () => ({
  hosts: [{ host: 'ODCRAAP07', scan_date: D, products: 'JBOSS7', wall_s: 3, cpu_s: 1 }],
  init: [{ host: 'ODCRAAP07', root: 'vhosting', file: 'functions.sh', status: 'DIFF' }],
  jboss: [
    { host: 'ODCRAAP07', gen: 7, host_name: 'master', host_state: 'running', cli: 'OK', note: '' }
  ],
  jvms: [
    {
      host: 'ODCRAAP07',
      gen: 7,
      jvm: 'fatura',
      grp: 'g',
      running: 1,
      auto_start: 'false',
      server_state: 'running',
      ports: '8080'
    }
  ],
  web: [],
  vhosts: [],
  ips: []
});

const sunucu = (r) => r.hosts.find((h) => h.host === 'ODCRAAP07');

test('BK1 kimlik: hedefe gore ayri, ayni anahtar metinle ayrilir, uzunluk sinirli ve kararli', () => {
  const F = [
    { area: 'jvm', code: 'AUTOSTART_OFF', text: 'a', fix: { action: 'x', gen: 7, jvm: 'fatura' } },
    { area: 'jvm', code: 'AUTOSTART_OFF', text: 'b', fix: { action: 'x', gen: 7, jvm: 'odeme' } },
    { area: 'init', code: 'INIT_DIFF', text: 'functions.sh farkli', fix: null },
    { area: 'init', code: 'INIT_DIFF', text: 'start.sh farkli', fix: null },
    { area: 'scan', code: 'UZUN', text: 'x', fix: { action: 'y', file: 'f'.repeat(600) } }
  ];
  bulguAnahtarla('odcraap07', F);
  const k = F.map((f) => f.anahtar);
  assert.equal(new Set(k).size, F.length, 'anahtarlar tekil degil');
  assert.equal(k[0], 'ODCRAAP07|jvm|AUTOSTART_OFF|7/fatura');
  assert.equal(k[1], 'ODCRAAP07|jvm|AUTOSTART_OFF|7/odeme');
  assert.match(k[2], /^ODCRAAP07\|init\|INIT_DIFF\|#[0-9a-f]{8}$/);
  assert.ok(k[4].length <= 400, `anahtar cok uzun: ${k[4].length}`);
  const tekrar = F.map((f) => ({ ...f, anahtar: undefined }));
  bulguAnahtarla('ODCRAAP07', tekrar);
  assert.deepEqual(
    tekrar.map((f) => f.anahtar),
    k
  );
});

test('BK2 katman: imza tutarsa ok + elleKontrol, tutmazsa gecersiz notu, kayit yoksa dokunulmaz', () => {
  const yap = () => [
    {
      area: 'init',
      code: 'INIT_DIFF',
      severity: 'warning',
      text: 'functions.sh farkli',
      anahtar: 'A'
    },
    { area: 'init', code: 'INIT_DIFF', severity: 'warning', text: 'start.sh farkli', anahtar: 'B' }
  ];
  const F = yap();
  const kayit = (imza) => ({
    imza,
    aciklama: 'elle bakildi',
    isaretleyen: 'adm',
    zaman: '2026-12-08T10:00:00.000Z'
  });
  const kontroller = new Map([
    ['A', kayit(bulguImzasi(F[0]))],
    ['B', kayit('0'.repeat(32))]
  ]);
  elleKontrolUygula(F, kontroller);
  assert.equal(F[0].severity, 'ok');
  assert.deepEqual(F[0].elleKontrol, {
    kim: 'adm',
    zaman: '2026-12-08T10:00:00.000Z',
    aciklama: 'elle bakildi',
    oncekiSeviye: 'warning'
  });
  assert.equal(F[1].severity, 'warning', 'kaniti degisen bulgu kapatildi');
  assert.equal(F[1].elleKontrol, undefined);
  assert.equal(F[1].elleKontrolGecersiz.kim, 'adm');
  for (const k of [null, undefined, new Map()]) {
    const G = yap();
    elleKontrolUygula(G, k);
    assert.deepEqual(
      G.map((f) => [f.severity, f.elleKontrol, f.elleKontrolGecersiz]),
      [
        ['warning', undefined, undefined],
        ['warning', undefined, undefined]
      ]
    );
    assert.match(G[0].imza, /^[0-9a-f]{32}$/);
  }
});

test('BK3 assess: isaretli bulgu sunucu durumuna ve sayaclara girmez; duz liste alanlari; metin degisince duser', () => {
  const once = sunucu(assess(veri()));
  // Eylem hedefli (fix) bulgu: bayat kanitta fix null olur; kimlik yine ayni kalmali.
  const hedef = once.findings.find((f) => f.fix && f.severity !== 'ok');
  assert.ok(hedef, 'duzenekte eylem hedefli bulgu yok');
  const digerleri = once.findings.filter((f) => f !== hedef && f.severity !== 'ok');
  const kontroller = new Map([
    [
      hedef.anahtar,
      {
        imza: hedef.imza,
        aciklama: 'sahada bakildi',
        isaretleyen: 'adm',
        zaman: '2026-12-08T10:00:00.000Z'
      }
    ]
  ]);
  const r = assess(veri(), { elleKontroller: kontroller });
  const h = sunucu(r);
  const f = h.findings.find((x) => x.anahtar === hedef.anahtar);
  assert.equal(f.severity, 'ok');
  assert.equal(f.elleKontrol.oncekiSeviye, hedef.severity);
  const sayac = (H) => H.counts.danger + H.counts.warning + H.counts.info;
  assert.equal(sayac(h), sayac(once) - 1, 'isaretli bulgu sayaca girdi');
  if (!digerleri.length) {
    assert.equal(h.status, 'ok', 'tek bulgu kapandi ama sunucu durumu dusmedi');
  }
  const duz = flattenFindings(r.hosts).find((x) => x.anahtar === hedef.anahtar);
  assert.equal(duz.imza, hedef.imza);
  assert.equal(duz.elleKontrol.kim, 'adm');
  // Bayat kanit metne eklenir: imza degisir, isaret DUSER (bulgu yeniden sayilir) ve not tasinir.
  const bayat = veri();
  bayat.hosts[0].scan_date = '2026-11-01';
  bayat.init[0].scan_date = '2026-11-01';
  const hb = sunucu(assess(bayat, { elleKontroller: kontroller }));
  const fb = hb.findings.find((x) => x.anahtar === hedef.anahtar);
  assert.ok(fb, 'anahtar bayat kanitta degisti (fix null olunca kimlik sabit kalmali)');
  assert.notEqual(fb.severity, 'ok');
  assert.equal(fb.elleKontrolGecersiz.aciklama, 'sahada bakildi');
});

/** db/index.cjs sahte: sorgulari kaydeder; hata verilirse firlatir. */
function sahteDb(davranis) {
  const yol = require.resolve('../../db/index.cjs');
  const sorgular = [];
  const eski = require.cache[yol];
  require.cache[yol] = {
    id: yol,
    filename: yol,
    loaded: true,
    exports: {
      query: async (sql, params) => {
        sorgular.push({ sql, params });
        return davranis(sql, params);
      }
    }
  };
  delete require.cache[require.resolve('../bulgu-kontrol.cjs')];
  return {
    K: require('../bulgu-kontrol.cjs'),
    sorgular,
    geri: () => {
      if (eski) {
        require.cache[yol] = eski;
      } else {
        delete require.cache[yol];
      }
      delete require.cache[require.resolve('../bulgu-kontrol.cjs')];
    }
  };
}
const IMZA = 'a'.repeat(32);

test('BK4 depo: girdi dogrulamasi ve tek transaction + gecmis', async () => {
  const s = sahteDb(() => ({ rows: [], rowCount: 1 }));
  try {
    const yaz = (o) =>
      s.K.kontrolYaz({
        anahtar: 'A|init|X|',
        sonuc: 'BULGU_YOK',
        aciklama: 'bakildi tamam',
        imza: IMZA,
        kim: 'adm',
        ...o
      });
    await assert.rejects(yaz({ aciklama: 'kisa' }), /Not zorunlu/);
    await assert.rejects(yaz({ imza: 'zz' }), /kanıt imzası/);
    await assert.rejects(yaz({ sonuc: 'DOGRULANDI' }), /Geçersiz sonuç/);
    await assert.rejects(yaz({ anahtar: '' }), /bulgu anahtarı/);
    assert.equal(s.sorgular.length, 0, 'gecersiz girdi veritabanina gitti');
    assert.deepEqual(await yaz({}), { anahtar: 'A|init|X|', sonuc: 'BULGU_YOK' });
    assert.deepEqual(await yaz({ sonuc: 'GERI_AL', aciklama: '' }), {
      anahtar: 'A|init|X|',
      sonuc: null
    });
    const [ekle, sil] = s.sorgular;
    assert.match(
      ekle.sql,
      /BEGIN TRAN[\s\S]*INSERT INTO server_hub_bulgu_kontrol \(anahtar[\s\S]*INSERT INTO server_hub_bulgu_kontrol_gecmisi[\s\S]*COMMIT/
    );
    assert.match(
      sil.sql,
      /DELETE FROM server_hub_bulgu_kontrol WHERE anahtar = \$1[\s\S]*server_hub_bulgu_kontrol_gecmisi/
    );
    assert.equal(sil.params[1], 'GERI_ALINDI');
  } finally {
    s.geri();
  }
});

test('BK5 okunamadi != yok: DB hatasinda null, bos tabloda bos Map', async () => {
  const hatali = sahteDb(() => {
    throw new Error('baglanti yok');
  });
  const uyari = console.warn;
  console.warn = () => {};
  try {
    assert.equal(await hatali.K.kontrolleriOku(), null);
  } finally {
    console.warn = uyari;
    hatali.geri();
  }
  const dolu = sahteDb(() => ({
    rows: [
      {
        anahtar: 'A',
        sonuc: 'BULGU_YOK',
        aciklama: 'n',
        imza: IMZA,
        isaretleyen: 'adm',
        isaretlendi: '2026-12-08T10:00:00Z'
      },
      {
        anahtar: 'B',
        sonuc: 'BILINMEYEN',
        aciklama: 'n',
        imza: IMZA,
        isaretleyen: 'adm',
        isaretlendi: null
      }
    ]
  }));
  try {
    const m = await dolu.K.kontrolleriOku();
    assert.deepEqual([...m.keys()], ['A']);
    assert.equal(m.get('A').zaman, '2026-12-08T10:00:00.000Z');
  } finally {
    dolu.geri();
  }
});

test('BK6 uc: 424 okunamadi, 409 bulgu yok / kanit degisti, 200 yazim + denetim + onbellek', async () => {
  const s = sahteDb(() => ({ rows: [], rowCount: 1 }));
  try {
    const uclar = {};
    const router = {
      put: (y, f) => (uclar[`PUT ${y}`] = f),
      get: (y, f) => (uclar[`GET ${y}`] = f)
    };
    let degerlendirme = { elleKontrol: { okunamadi: true }, hosts: [] };
    const denetim = [];
    let silindi = 0;
    s.K.mount(router, {
      getAssessment: async () => degerlendirme,
      onbellekSil: () => {
        silindi += 1;
      },
      audit: (req, d) => denetim.push(d)
    });
    const cagir = async (body) => {
      const res = {
        kod: 200,
        govde: null,
        status(k) {
          this.kod = k;
          return this;
        },
        json(g) {
          this.govde = g;
          return this;
        }
      };
      await uclar['PUT /bulgu-kontrol']({ body, session: { user: { username: 'adm' } } }, res);
      return res;
    };
    const govde = {
      anahtar: 'ODCRAAP07|init|INIT_DIFF|',
      imza: IMZA,
      sonuc: 'BULGU_YOK',
      aciklama: 'sahada bakildi'
    };
    assert.equal((await cagir(govde)).kod, 424);
    degerlendirme = { elleKontrol: { okunamadi: false }, hosts: [] };
    assert.equal((await cagir(govde)).kod, 409);
    const f = { anahtar: govde.anahtar, imza: 'b'.repeat(32), code: 'INIT_DIFF' };
    degerlendirme = {
      elleKontrol: { okunamadi: false },
      hosts: [{ host: 'ODCRAAP07', findings: [f] }]
    };
    const r409 = await cagir(govde);
    assert.deepEqual([r409.kod, r409.govde.imza], [409, 'b'.repeat(32)]);
    assert.equal(s.sorgular.length, 0, '409 yolunda yazim yapildi');
    f.imza = IMZA;
    const ok = await cagir(govde);
    assert.equal(ok.kod, 200);
    assert.equal(ok.govde.ok, true);
    assert.equal(s.sorgular.length, 1);
    assert.equal(s.sorgular[0].params[4], 'adm');
    assert.equal(silindi, 1, 'onbellek silinmedi');
    assert.deepEqual(denetim, [
      {
        op: 'bulgu_kontrol',
        anahtar: govde.anahtar,
        sonuc: 'BULGU_YOK',
        host: 'ODCRAAP07',
        code: 'INIT_DIFF'
      }
    ]);
  } finally {
    s.geri();
  }
});

test('BK7 baglanti: router modulu yukler, katalog iki tabloyu tanir', () => {
  const fs = require('node:fs');
  const kok = path.join(__dirname, '..', '..', '..');
  const idx = fs.readFileSync(path.join(kok, 'server/server-hub/index.cjs'), 'utf8');
  assert.match(idx, /require\('\.\/bulgu-kontrol\.cjs'\)\.mount\(router/);
  assert.match(idx, /require\('\.\/bulgu-kontrol\.cjs'\)\.kontrolleriOku\(\)/);
  const katalog = JSON.parse(
    fs.readFileSync(path.join(kok, 'server/katalog/tablolar.json'), 'utf8')
  );
  const adlar = new Set(katalog.map((t) => t.tablo));
  assert.ok(adlar.has('server_hub_bulgu_kontrol'));
  assert.ok(adlar.has('server_hub_bulgu_kontrol_gecmisi'));
});
