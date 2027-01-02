// server/server-hub/__tests__/kopya-kapat.test.js - Kopya Durumu "Durdur + auto-start kapat" (2026-12-02).
//
// Kullanici: "tutarsiz uygulamalari bir tusla auto-start'ini kapatip jvm'ini durdurmam icin buton". Kurallar
// (kopya-kapat.cjs basligi, kullanici kararlari baglayici):
//   KK10 istemciden hedef alinmaz; bilinmeyen / YOK / PASIF grup 400; ogeler sunucuda turetilir (dokunulmaz oge degil)
//   KK11 PROD: kutu (prodOnay) + birebir uygulama adi olusturmada VE onayda; Smart yok; OpsX'e prodOnay gider
//   KK11b ikinci katman: ogede prodOnay yoksa atlanir
//   KK12 SIRA: stop -> (kanit) -> fix -> dogrulama -> sonraki kopya; kanit gelmeden fix yok; force yok
//   KK13 durdurma kaniti yok (KILL_FAIL / KILL_COKLU / KILL_OLCULEMEDI / girdi yok / is dustu): FAIL, fix yok,
//        kalanlar ATLANDI; KK13b durdurma baslatilamadi: ayni
//   KK14 STOPPED / KILL_OK / KILL_YOK -> fix adimi
//   KK15 betik "su an CALISIYOR" -> FAIL + kalanlar ATLANDI; yalniz auto-start ogesinin baska FAIL'i devam eder
//   KK16 onizleme karari cevirdi / sunucu yuklenmedi -> DUSTU; oge oncesi cogunluk degisti -> ATLANDI; KK16b onay ani
//   KK17 kilitler (baska is -> grup DUSTU; bu isin JVM kilidi; okunamazsa kendi kapisinda fail-closed); KK17b bekleyen
//        oge yalniz is acikken kilitler
//   KK18 belirsiz launch -> YARIM_KALDI + is durur + kilit; KK18b fix 20 dk -> FAIL + kilit AWX bitene kadar
//   KK19 kira dustu -> YARIM_KALDI, yeniden kosma yok
//   KK20 dogrulama taramasi: KAPANDI / KAPANMADI / yuklemedi FAIL
//   KK21 OpsX envanterinde olmayan calisan kopya plandan duser + neden
//   KK22 HTTP uclari ve yanit sekilleri; KK23 iptal; KK24 oge oncesi taze durum
//   KK25 durdurulan kopyada auto-start istegi belirsiz: kilit durdurma isine dusmez, auto-start suresince kalir
//   KK25b AWX'e istek gitmeden dusen auto-start adimi yeniden denenir; KK25c isi acilip numarasi yazilamayan denenmez
//   KK26 prod sinifi olusturmadan sonra degisti: onizleme / onay / oge oncesi dusurur
//   KK27 plandaki kapali kopya is sirasinda baslatildi: kalanlar ATLANDI (grup butun)
// TOPLU (2026-12-16, kullanici: "Kopya Durumu sayfasinda toplu islem yapabilmek istiyorum"; kararlar: PROD da girsin,
// hata veren grup atlanir ve devam):
//   KK28 govde anahtarlar[]: bos / tekrar / anahtar ile birlikte / uygun olmayan grup 400 (grup adiyla), is acilmaz;
//        ogeler grup grup (grup icinde once durdurulacak), her ogede kendi grubu
//   KK29 PROD tek onay: kutu + "<n> PROD GRUP" birebir, olusturmada VE onayda; onizleme gruplarin birlesik sunuculari
//   KK30 bir grubun durdurmasi basarisiz: YALNIZ o grubun kalanlari ATLANDI, sonraki grup islenir; KK30b sonraki
//        okuma / yazma duserse de kalanlar baslatilmaz
//   KK31 sonucu bilinmeyen durdurma: BUTUN is durur (oteki grubun ogeleri de ATLANDI); KK31b kalanlar durdurulamazsa
//        o tur is acilmaz, sonraki turda durur
//   KK32 toplam JVM tavani (KAPAT_MAX) toplu iste: 400 limit, is acilmaz
//   KK33 onizlemede bir grubun karari degisti: yalniz o grup DUSTU, oteki onaylanir (prod onayi kalan gruba gore)
//   KK34 acilan isin numarasi bir kez yazilamazsa (ya da yazilip yaniti kaybolursa) akis degismez
//   KK35 durdurma istegi AWX'e gitmedi / limit ayari okunamadi: kopya yeniden denenir, 10 dk surerse grup duser
'use strict';

const { test: nodeTest, beforeEach } = require('node:test');
const test = (ad, fn) => nodeTest(ad, { timeout: 15000 }, fn);
const assert = require('node:assert/strict');
const Module = require('node:module');

function stub(rel, exports) {
  const p = require.resolve(rel);
  const m = new Module(p);
  m.filename = p;
  m.loaded = true;
  m.exports = exports;
  require.cache[p] = m;
}

// ── SAHTE DB (toplu-restart.test.js ile ayni yorumlayici; oge 10 kolon + ek) ───────────────────────────
// dus: sorgu hic islenmez; yanitYok: islenir ama yaniti kaybolur.
const DB = {
  isler: [],
  ogeler: [],
  sira: 0,
  sorgular: [],
  kayma: 0,
  dus: null,
  yanitYok: null,
  uxYok: false
};
const simdi = () => new Date(Date.now() + DB.kayma);
const temiz = (q) => String(q).replace(/\s+/g, ' ').trim();
const tablo = (ad) => (ad === 'server_hub_toplu_isler' ? DB.isler : DB.ogeler);

function deger(ifade, p) {
  const e = ifade.trim();
  let m;
  if ((m = /^\$(\d+)$/.exec(e))) {
    return p[Number(m[1]) - 1];
  }
  if ((m = /^'([^']*)'$/.exec(e))) {
    return m[1];
  }
  if (e === 'NULL') {
    return null;
  }
  if (e === 'SYSUTCDATETIME()') {
    return simdi();
  }
  if ((m = /^DATEADD\(second, (\d+), SYSUTCDATETIME\(\)\)$/.exec(e))) {
    return new Date(simdi().getTime() + Number(m[1]) * 1000);
  }
  if (/^-?\d+$/.test(e)) {
    return Number(e);
  }
  throw new Error(`sahte DB: deger yorumlanamadi: ${e}`);
}

function bol(s, ayirici) {
  const out = [];
  let d = 0;
  let bas = 0;
  let tirnak = false;
  for (let i = 0; i < s.length; i += 1) {
    if (s[i] === "'") {
      tirnak = !tirnak;
    }
    if (tirnak) {
      continue;
    }
    if (s[i] === '(') {
      d += 1;
    } else if (s[i] === ')') {
      d -= 1;
    } else if (d === 0 && s.startsWith(ayirici, i)) {
      out.push(s.slice(bas, i));
      bas = i + ayirici.length;
      i += ayirici.length - 1;
    }
  }
  out.push(s.slice(bas));
  return out.map((x) => x.trim()).filter(Boolean);
}

// MSSQL gibi harf duyarsiz.
const esit = (a, b) =>
  a instanceof Date || b instanceof Date
    ? +a === +b
    : String(a).toLowerCase() === String(b).toLowerCase();

function kosul(c, row, p) {
  // `i.` : JOIN'deki toplu is satiri
  if (/^i\./.test(c.trim())) {
    return kosul(c.trim().slice(2), row.i, p);
  }
  const k = c.trim().replace(/^\w+\./, '');
  let m;
  if (
    (m = /^(NOT )?EXISTS \(SELECT 1 FROM (\w+)(?: \w+)?(?: WITH \([^)]*\))? WHERE (.*)\)$/.exec(k))
  ) {
    const var_ = tablo(m[2]).some((r) => kosullar(m[3], r, p));
    return m[1] ? !var_ : var_;
  }
  if ((m = /^\((.*)\)$/.exec(k))) {
    return bol(m[1], ' OR ').some((x) => kosullar(x, row, p));
  }
  const t = k.replace(/^(\w+)\.(\w+)/, '$2');
  if ((m = /^(\w+) IS NULL$/.exec(t))) {
    return row[m[1]] == null;
  }
  if ((m = /^(\w+) IS NOT NULL$/.exec(t))) {
    return row[m[1]] != null;
  }
  if ((m = /^(\w+) IN \((.*)\)$/.exec(t))) {
    return bol(m[2], ',').some((x) => esit(row[m[1]], deger(x, p)));
  }
  if ((m = /^(\w+) < SYSUTCDATETIME\(\)$/.exec(t))) {
    return row[m[1]] != null && row[m[1]] < simdi();
  }
  if ((m = /^(\w+) <> (.*)$/.exec(t))) {
    return !esit(row[m[1]], deger(m[2], p));
  }
  if ((m = /^(\w+) = (.*)$/.exec(t))) {
    return esit(row[m[1]], deger(m[2], p));
  }
  throw new Error(`sahte DB: kosul yorumlanamadi: ${c}`);
}
const kosullar = (w, row, p) => bol(w, ' AND ').every((c) => kosul(c, row, p));

function sayimlar(id) {
  const og = DB.ogeler.filter((o) => o.is_id === id);
  const n = (f) => og.filter(f).length;
  return {
    aday: og.length,
    plan_gecti: n((o) => !['SECIM', 'ADAY', 'PLANLANIYOR', 'DUSTU'].includes(o.durum)),
    dusen: n((o) => o.durum === 'DUSTU' || o.durum === 'ATLANDI'),
    ok_sayisi: n((o) => o.durum === 'KAPANDI'),
    skip_sayisi: n((o) => o.durum === 'KAPANMADI'),
    fail_sayisi: n((o) => o.durum === 'FAIL')
  };
}

async function yorumla(sql, p = []) {
  const q = temiz(sql);
  DB.sorgular.push(q);
  const dus = typeof DB.dus === 'function' ? DB.dus(q, p) : DB.dus;
  if (dus) {
    throw new Error(dus);
  }
  let m;
  if (/^SELECT TOP 1 \* FROM server_hub_toplu_isler WHERE tur = \$1 AND durum IN/.test(q)) {
    const w = /WHERE (.*) ORDER BY id DESC$/.exec(q)[1];
    return {
      rows: DB.isler
        .filter((r) => kosullar(w, r, p))
        .sort((a, b) => b.id - a.id)
        .slice(0, 1),
      rowCount: 0
    };
  }
  if (/^SELECT TOP 10 \* FROM server_hub_toplu_isler/.test(q)) {
    return {
      rows: DB.isler
        .filter((r) => r.tur === p[0])
        .sort((a, b) => b.id - a.id)
        .slice(0, 10)
    };
  }
  if (/^SELECT \* FROM server_hub_toplu_isler WHERE id = \$1 AND tur = \$2$/.test(q)) {
    return { rows: DB.isler.filter((r) => r.id === p[0] && r.tur === p[1]).map((r) => ({ ...r })) };
  }
  if (/^SELECT \* FROM server_hub_toplu_ogeler WHERE is_id = \$1 ORDER BY sira$/.test(q)) {
    return {
      rows: DB.ogeler
        .filter((r) => r.is_id === p[0])
        .sort((a, b) => a.sira - b.sira)
        .map((r) => ({ ...r }))
    };
  }
  if (
    /^SELECT \*, CASE WHEN kira_bitis IS NULL OR kira_bitis < SYSUTCDATETIME\(\) THEN 1 ELSE 0 END AS kira_dustu/.test(
      q
    )
  ) {
    const w = /WHERE (.*) ORDER BY id$/.exec(q)[1];
    return {
      rows: DB.isler
        .filter((r) => kosullar(w, r, p))
        .sort((a, b) => a.id - b.id)
        .map((r) => ({ ...r, kira_dustu: r.kira_bitis == null || r.kira_bitis < simdi() ? 1 : 0 }))
    };
  }
  if (
    (m =
      /^SELECT TOP 1 o\.is_id, o\.durum FROM server_hub_toplu_ogeler o JOIN server_hub_toplu_isler i ON i\.id = o\.is_id WHERE (.*) ORDER BY o\.is_id DESC$/.exec(
        q
      ))
  ) {
    const r = DB.ogeler
      .filter((o) => kosullar(m[1], { ...o, i: DB.isler.find((x) => x.id === o.is_id) || {} }, p))
      .sort((a, b) => b.is_id - a.is_id)[0];
    return { rows: r ? [{ is_id: r.is_id, durum: r.durum }] : [] };
  }
  if (
    /^SELECT o\.id, o\.is_id, o\.host, o\.gen, o\.jvm, o\.ek, o\.awx_server_id, o\.awx_job_id, o\.baslama_at FROM server_hub_toplu_ogeler o JOIN/.test(
      q
    )
  ) {
    // yetimRestartlar: durum YARIM_KALDI|FAIL, neden LIKE %iz%, bitis_at > simdi - N saat
    const saat = Number(/DATEADD\(hour, -(\d+), SYSUTCDATETIME\(\)\)/.exec(q)[1]);
    assert.match(q, /o\.durum IN \('YARIM_KALDI', 'FAIL'\) AND o\.neden LIKE \$2/);
    const iz = String(p[1]).replace(/^%|%$/g, '');
    const sinir = simdi().getTime() - saat * 3600 * 1000;
    return {
      rows: DB.ogeler
        .filter((o) => {
          const i = DB.isler.find((x) => x.id === o.is_id);
          return (
            i &&
            i.tur === p[0] &&
            ['YARIM_KALDI', 'FAIL'].includes(o.durum) &&
            String(o.neden || '').includes(iz) &&
            o.bitis_at &&
            +o.bitis_at > sinir
          );
        })
        .map((o) => ({ ...o }))
    };
  }
  if (/^INSERT INTO server_hub_toplu_isler/.test(q)) {
    const aktif = ['PLANLANIYOR', 'PLAN_HAZIR', 'CALISIYOR', 'IPTAL_ISTENDI'];
    if (!DB.uxYok && DB.isler.some((r) => r.tur === p[0] && aktif.includes(r.durum))) {
      throw new Error(
        "Cannot insert duplicate key row in object 'dbo.server_hub_toplu_isler' with unique index 'UX_shti_aktif'"
      );
    }
    DB.sira += 1;
    const r = {
      id: DB.sira,
      tur: p[0],
      durum: 'PLANLANIYOR',
      olusturan: p[1],
      ust_sinir: p[2],
      aday: p[3],
      kira_id: p[4],
      kira_bitis: deger('DATEADD(second, 120, SYSUTCDATETIME())', p),
      created_at: simdi(),
      plan_gecti: 0,
      dusen: 0,
      ok_sayisi: 0,
      skip_sayisi: 0,
      fail_sayisi: 0,
      onaylayan: null,
      iptal_eden: null,
      hata: null,
      plan_bitis_at: null,
      onay_at: null,
      bitis_at: null
    };
    DB.isler.push(r);
    return { rows: [{ id: r.id }], rowCount: 1 };
  }
  if (
    /^INSERT INTO server_hub_toplu_ogeler \(is_id, sira, host, env, gen, jvm, eylem, calisiyor, tarama_scan_date, ek, durum\)/.test(
      q
    )
  ) {
    const durumlar_ = [...q.matchAll(/'(ADAY|SECIM)'\)/g)].map((x) => x[1]);
    const n = durumlar_.length;
    for (let i = 0; i < n; i += 1) {
      const x = p.slice(i * 10, i * 10 + 10);
      DB.sira += 1;
      DB.ogeler.push({
        id: DB.sira,
        is_id: x[0],
        sira: x[1],
        host: x[2],
        env: x[3],
        gen: x[4],
        jvm: x[5],
        eylem: x[6],
        calisiyor: x[7],
        tarama_scan_date: x[8],
        ek: x[9],
        durum: durumlar_[i],
        neden: null,
        plan_awx_server_id: null,
        plan_job_id: null,
        awx_server_id: null,
        awx_job_id: null,
        sonuc_satiri: null,
        dogrulandi: 0,
        baslama_at: null,
        bitis_at: null
      });
    }
    return { rows: [], rowCount: n };
  }
  if (/^UPDATE server_hub_toplu_isler SET aday = \(SELECT COUNT/.test(q)) {
    const r = DB.isler.find((x) => x.id === p[0]);
    if (r) {
      Object.assign(r, sayimlar(r.id));
    }
    return { rows: [], rowCount: r ? 1 : 0 };
  }
  if ((m = /^UPDATE (\w+) SET (.*?) WHERE (.*)$/.exec(q))) {
    const atamalar = bol(m[2], ',').map((a) => {
      const [k, ...v] = a.split(' = ');
      return [k.trim(), v.join(' = ')];
    });
    let n = 0;
    for (const r of tablo(m[1])) {
      if (!kosullar(m[3], r, p)) {
        continue;
      }
      for (const [k, v] of atamalar) {
        r[k] = deger(v, p);
      }
      n += 1;
    }
    return { rows: [], rowCount: n };
  }
  throw new Error(`sahte DB: bilinmeyen sorgu: ${q.slice(0, 120)}`);
}
// Islem acikken havuzdan giden sorgu, gercek DB'de islemin tuttugu satirin kilidini beklerdi.
const query = async (sql, p) => {
  assert.ok(!DB.islemde, `islem acikken havuzdan sorgu: ${temiz(sql).slice(0, 90)}`);
  const r = await yorumla(sql, p);
  const kayip = DB.yanitYok?.(temiz(sql), p);
  if (kayip) {
    throw new Error(kayip);
  }
  return r;
};
/** Is hata verirse yazdiklarinin HEPSI geri alinir (satir nesneleri ayni kalir). */
const transaction = async (is) => {
  const once = [DB.isler, DB.ogeler].map((t) => t.map((r) => [r, { ...r }]));
  DB.islemde = true;
  try {
    return await is({ query: yorumla });
  } catch (e) {
    [DB.isler, DB.ogeler].forEach((t, i) => {
      t.splice(0, t.length, ...once[i].map(([r, eski]) => Object.assign(r, eski)));
    });
    throw e;
  } finally {
    DB.islemde = false;
  }
};
stub('../../db/index.cjs', { query, transaction });
// Denemeler gercek, aralari kisa.
const { tekrarDene } = require('../../util/tekrar-dene.cjs');
stub('../../util/tekrar-dene.cjs', { tekrarDene: (is) => tekrarDene(is, { araMs: 1 }) });

// Sahte AWX
const AWX = new Map();
stub('../../ansible/runner.cjs', {
  getJobStatusOnServer: async (_s, jobId) =>
    AWX.get(Number(jobId)) || { status: 'running', artifacts: {} }
});

// Sahte OpsX: kopyaDurdurBaslat cagrilarini kaydeder; envanter INV'den.
let durdurmalar;
let durdurHata;
let limitHata;
let olaylar;
const INV = new Map();
const OPSX = {
  extractStatsKey: (a, k) => (a && a[k] && typeof a[k] === 'object' ? a[k] : null),
  metadatahubHostMu: (h) =>
    String(h || '')
      .toUpperCase()
      .startsWith('ORABAT01'),
  hostsForApp: async (app) => INV.get(app) || [],
  legacyLimitKontrol: async () => {
    if (limitHata) {
      throw Object.assign(new Error(limitHata), { status: 409, code: 'limit_kabul_edilmiyor' });
    }
    return { templateId: 1, serverId: 1, keyName: 'opsx_legacy_operation' };
  },
  kopyaDurdurBaslat: async (x) => {
    if (durdurHata) {
      const h = typeof durdurHata === 'function' ? durdurHata(x) : durdurHata;
      if (h) {
        throw Object.assign(new Error(h.message), {
          status: h.status || 409,
          code: h.code,
          ...(h.belirsiz ? { launchBelirsiz: true } : {}),
          ...(h.postOncesi ? { postOncesi: true } : {})
        });
      }
    }
    const jobId = 900 + durdurmalar.length;
    durdurmalar.push({ ...x, user: x.req.session.user.username, jobId });
    olaylar.push(`stop:${x.host}`);
    return { jobId, awxServerId: 2, status: 'pending' };
  }
};
stub('../../opsx/index.cjs', OPSX);

const K = require('../kopya-kapat.cjs');
const AS = require('../autostart-dogrulama.cjs');

// ── FILO ──────────────────────────────────────────────────────────────────────────────────────────
// TEST|8|crm: APP01 calisiyor (trafik var), APP02 kapali (auto-start acik), APP03 kapali (auto-start kapali,
// dokunulmaz), APP04 kapali (auto-start acik) -> 1/4: APP01 DURDUR_VE_KAPAT, APP02 + APP04 YALNIZ_AUTOSTART_KAPAT.
// PROD|8|pay: PRD01 calisiyor, PRD02 + PRD03 kapali (auto-start acik).
// TEST|8|cok: 3/4 calisiyor (YOK). TEST|7|olc: olculemeyen kopya (PASIF).
const J = (name, ek) => ({
  name,
  gen: 8,
  running: false,
  runningKnown: true,
  autoStart: 'true',
  serverState: 'stopped',
  source: 'cli',
  cfgSrc: 'CLI',
  trafficState: 'NO_RECENT_TRAFFIC',
  req7d: 0,
  ...ek
});
const CALISIYOR = { running: true, serverState: 'running' };
const H = (ad, jvms, ek = {}) => ({
  host: ad,
  env: 'TEST',
  envGroup: 'Non-Production',
  fresh: true,
  schemaUnknown: false,
  scanDate: '2026-12-02',
  loadedAt: 100,
  loadExcluded: false,
  jvms,
  ...ek
});
const PROD = { env: 'PROD', envGroup: 'Production' };
let A;
function filo() {
  A = {
    hosts: [
      H('APP01', [
        J('crm', { ...CALISIYOR, trafficState: 'ACTIVE', req7d: 340 }),
        J('cok', CALISIYOR)
      ]),
      H('APP02', [J('crm'), J('cok', CALISIYOR), J('olc', { gen: 7 })]),
      H('APP03', [J('crm', { autoStart: 'false' }), J('cok', CALISIYOR), J('olc', { gen: 7 })]),
      H('APP04', [J('crm'), J('cok'), J('olc', { gen: 7, runningKnown: false })]),
      H('PRD01', [J('pay', CALISIYOR)], PROD),
      H('PRD02', [J('pay')], PROD),
      H('PRD03', [J('pay')], PROD)
    ]
  };
  INV.clear();
  INV.set('crm', [{ host: 'APP01', kurulum: '8' }]);
  INV.set('pay', [{ host: 'PRD01', kurulum: '8' }]);
}
const jvmBul = (host, jvm) => A.hosts.find((h) => h.host === host).jvms.find((j) => j.name === jvm);

let katman;
let launchlar;
let denetimler;
let launchHata;
let okumaHata;
let kilitler;
const istek = (u = 'ayse') => ({ session: { user: { username: u, role: 'Admin' } } });

function kurDeps() {
  K.kur({
    launch: async (req, key, ad, ev, detail) => {
      const h = typeof launchHata === 'function' ? launchHata(key, ev) : launchHata;
      if (h) {
        throw Object.assign(new Error(h.message || String(h)), {
          status: h.status || 500,
          ...(h.belirsiz ? { launchBelirsiz: true } : {}),
          ...(h.postOncesi ? { postOncesi: true } : {})
        });
      }
      const jobId = 500 + launchlar.length;
      launchlar.push({
        user: req.session.user.username,
        key,
        ad,
        ev: JSON.parse(JSON.stringify(ev)),
        detail,
        jobId
      });
      olaylar.push(
        `${key === 'server_hub_fix' ? 'fix' : 'scan'}:${ev.target_host || ev.target_hosts}`
      );
      return { jobId, status: 'pending', awxServerId: 1 };
    },
    getAssessment: async () => {
      const h = okumaHata && okumaHata();
      if (h) {
        throw new Error(h);
      }
      return A;
    },
    onbellekSil: () => {},
    autoStart: () => katman,
    ayarlar: { limit: async (ad) => (ad === 'tara' ? 50 : 500) },
    HOST_RE: /^[A-Z0-9][A-Z0-9.-]{0,63}$/,
    surenIsKilidi: async (h, g, j) => kilitler.get(`${h}|${g}|${j}`) || null,
    audit: (req, d) => denetimler.push({ user: req.session.user.username, ...d })
  });
}

function sifirla() {
  K._secimBeklemeSifirlaForTest();
  DB.isler.length = 0;
  DB.ogeler.length = 0;
  DB.sorgular.length = 0;
  DB.kayma = 0;
  DB.dus = null;
  DB.yanitYok = null;
  DB.uxYok = false;
  AWX.clear();
  katman = AS.kur();
  launchlar = [];
  durdurmalar = [];
  durdurHata = null;
  limitHata = null;
  denetimler = [];
  launchHata = null;
  okumaHata = null;
  kilitler = new Map();
  olaylar = [];
  filo();
  kurDeps();
}
beforeEach(sifirla);

const CRM = 'TEST|8|crm';
const PAY = 'PROD|8|pay';
const durumlar = () => Object.fromEntries(DB.ogeler.map((o) => [`${o.host}/${o.jvm}`, o.durum]));
const oge = (host, jvm) =>
  DB.ogeler.filter((o) => o.host === host && o.jvm === jvm).sort((a, b) => b.is_id - a.is_id)[0];
const ek = (host, jvm) => JSON.parse(oge(host, jvm).ek || '{}');
const sonIs = () => DB.isler[DB.isler.length - 1];
const taramaSonucu = (hosts) => ({
  status: 'successful',
  artifacts: { server_hub_scan_result: { hosts, rows: 10, loader: { rc: 0, excluded: [] } } }
});
const durdurmaSonucu = (host, jvm, stop, kill = '', status = 'successful') => ({
  status,
  artifacts: {
    opsx_serverconfig_ops_result: {
      [host]: [
        {
          name: jvm,
          jbossMajor: '8',
          host_controller: 'hx01',
          operation: 'stop',
          stop_state: stop,
          kill_result: kill,
          start_state: ''
        }
      ]
    }
  }
});
const fixSonucu = (durum, mesaj = 'auto-start false', status = 'successful') => ({
  status,
  artifacts: {
    server_hub_fix_result: {
      action: 'jboss_autostart_off',
      plan_only: false,
      line: `RESULT\tjboss_autostart_off\t${durum}\t${mesaj}`
    }
  }
});
const sonLaunch = () => launchlar[launchlar.length - 1];

/** Olustur + secim dogrulamasi + onizleme taramasi (tum grup sunuculari yuklenir) -> PLAN_HAZIR. */
async function onizle(anahtar = CRM, govde = {}, { once } = {}) {
  const r = await K.olustur(
    istek(),
    Array.isArray(anahtar) ? { anahtarlar: anahtar, ...govde } : { anahtar, ...govde }
  );
  await K.tick();
  const l = sonLaunch();
  const hosts = l.ev.target_hosts.split(',');
  if (once) {
    once();
  }
  for (const h of A.hosts) {
    if (hosts.includes(h.host)) {
      h.loadedAt += 10;
    }
  }
  AWX.set(l.jobId, taramaSonucu(hosts));
  await K.tick();
  await K.tick();
  return r.id;
}
async function onayli(anahtar = CRM, govde = {}) {
  const id = await onizle(anahtar, govde);
  await K.onayla(istek('mehmet'), id, govde);
  return id;
}
/** Suren durdurmayi kanitla bitirir (JVM taramada da durur). */
async function durdurmaBitir(stop = 'STOPPED', kill = '') {
  const d = durdurmalar[durdurmalar.length - 1];
  AWX.set(d.jobId, durdurmaSonucu(d.host, d.jvm, stop, kill));
  await K.tick();
}
/** Suren auto-start isini bitirir, dogrulama taramasini yukler (JVM durmus + auto-start false). */
async function fixBitir(
  durum = 'OK',
  mesaj,
  { sonra = { running: false, autoStart: 'false' } } = {}
) {
  const f = sonLaunch();
  assert.equal(f.key, 'server_hub_fix');
  AWX.set(f.jobId, fixSonucu(durum, mesaj));
  await K.tick();
  const t = sonLaunch();
  if (t.key !== 'server_hub_scan' || t === f) {
    return;
  }
  const host = t.ev.target_hosts;
  const h = A.hosts.find((x) => x.host === host);
  h.loadedAt += 10;
  Object.assign(jvmBul(host, f.ev.jvm), sonra);
  AWX.set(t.jobId, taramaSonucu([host]));
  await K.tick();
}

test('KK10 olustur: hedef istemciden alinmaz; bilinmeyen / YOK / PASIF grup 400; kayit acilmaz', async () => {
  await assert.rejects(
    K.olustur(istek(), { anahtar: CRM, secim: [{ host: 'APP09', gen: 8, jvm: 'crm' }] }),
    (e) => e.status === 400 && e.code === 'hedef_istemciden'
  );
  await assert.rejects(
    K.olustur(istek(), { anahtar: CRM, hostlar: ['APP09'] }),
    (e) => e.code === 'hedef_istemciden'
  );
  await assert.rejects(K.olustur(istek(), {}), (e) => e.status === 400);
  await assert.rejects(
    K.olustur(istek(), { anahtar: 'TEST|8|yok' }),
    (e) => e.status === 400 && e.code === 'grup_yok'
  );
  await assert.rejects(
    K.olustur(istek(), { anahtar: 'TEST|8|cok' }),
    (e) => e.status === 400 && e.code === 'karar_yok' && /azınlıkta değil/.test(e.message)
  );
  await assert.rejects(
    K.olustur(istek(), { anahtar: 'TEST|7|olc' }),
    (e) => e.status === 400 && e.code === 'karar_pasif' && /ölçülemedi ≠ kapalı/.test(e.message)
  );
  assert.equal(DB.isler.length, 0);
  const r = await K.olustur(istek(), { anahtar: CRM });
  assert.deepEqual([r.adet, r.prod, r.dogrulaniyor], [3, false, true]);
  // Ogeler sunucuda turetildi: calisan once, sonra auto-start; dokunulmaz (APP03) oge degil.
  assert.deepEqual(
    [...DB.ogeler].sort((a, b) => a.sira - b.sira).map((o) => `${o.host}:${o.eylem}`),
    ['APP01:DURDUR_VE_KAPAT', 'APP02:YALNIZ_AUTOSTART_KAPAT', 'APP04:YALNIZ_AUTOSTART_KAPAT']
  );
  assert.equal(sonIs().tur, 'KOPYA_KAPAT');
  assert.deepEqual(
    ek('APP01', 'crm').dokunulmaz.map((x) => x.host),
    ['APP03']
  );
  assert.deepEqual(ek('APP01', 'crm').trafik, { durum: 'VAR', req7d: 340 });
  assert.equal(denetimler[0].op, 'kopya_kapat_olustur');
  await assert.rejects(
    K.olustur(istek(), { anahtar: CRM }),
    (e) => e.status === 409 && e.code === 'aktif_is'
  );
});

test('KK11 PROD: olusturmada ve onayda kutu + birebir uygulama adi; Smart yok, OpsX prodOnay ile', async () => {
  await assert.rejects(
    K.olustur(istek(), { anahtar: PAY }),
    (e) => e.status === 400 && e.code === 'prod_onay'
  );
  for (const ad of [undefined, '', 'PAY', 'pay ', ' pay']) {
    await assert.rejects(
      K.olustur(istek(), { anahtar: PAY, prodOnay: true, onayAdi: ad }),
      (e) => e.status === 400 && e.code === 'prod_ad',
      String(ad)
    );
  }
  await assert.rejects(
    K.olustur(istek(), { anahtar: PAY, prodOnay: 'true', onayAdi: 'pay' }),
    (e) => e.code === 'prod_onay'
  );
  assert.equal(DB.isler.length, 0);
  const id = await onizle(PAY, { prodOnay: true, onayAdi: 'pay' });
  assert.equal(sonIs().durum, 'PLAN_HAZIR');
  await assert.rejects(
    K.onayla(istek('mehmet'), id, {}),
    (e) => e.status === 400 && e.code === 'prod_onay'
  );
  await assert.rejects(
    K.onayla(istek('mehmet'), id, { prodOnay: true, onayAdi: 'PAY' }),
    (e) => e.code === 'prod_ad'
  );
  assert.equal(sonIs().durum, 'PLAN_HAZIR', 'reddedilen onay isi ilerletmez');
  await K.onayla(istek('mehmet'), id, { prodOnay: true, onayAdi: 'pay' });
  assert.equal(sonIs().durum, 'CALISIYOR');
  const onay = denetimler.find((d) => d.op === 'kopya_kapat_onay');
  assert.deepEqual(
    [onay.prodOnay, onay.onayAdi, onay.prodHostlar],
    [true, 'pay', ['PRD01', 'PRD02', 'PRD03']]
  );
  await K.tick();
  assert.equal(durdurmalar.length, 1);
  assert.deepEqual(
    [durdurmalar[0].host, durdurmalar[0].prodOnay, durdurmalar[0].user, durdurmalar[0].application],
    ['PRD01', true, 'mehmet', 'pay']
  );
  const d = denetimler.find((x) => x.op === 'kopya_kapat_durdur');
  assert.deepEqual([d.prod, d.prodOnay, d.onaylayan], [true, true, 'mehmet']);
  // Prod kurali: ortam TEST ama ad kurali P ya da envanter grubu bilinmiyor -> prod.
  const g = (host, ek2 = {}) => ({
    env: 'TEST',
    copies: [
      { host: 'APP01', envGroup: 'Non-Production' },
      { host, envGroup: 'Non-Production', ...ek2 }
    ]
  });
  assert.equal(K.grupProdMu(g('APP02')), false);
  assert.equal(K.grupProdMu(g('ORJBOP18')), true, 'ad kurali P');
  assert.equal(K.grupProdMu(g('APP02', { envGroup: null })), true, 'ortam grubu bilinmiyor');
});

test('KK11b prod ikinci katman: ogenin ek alaninda prodOnay yoksa secim / oge atlanir', async () => {
  const id = await onayli(PAY, { prodOnay: true, onayAdi: 'pay' });
  for (const o of DB.ogeler.filter((x) => x.is_id === id)) {
    const e = JSON.parse(o.ek);
    e.prodOnay = false;
    o.ek = JSON.stringify(e);
  }
  await K.tick();
  assert.equal(durdurmalar.length, 0);
  assert.match(oge('PRD01', 'pay').neden, /^atlandı: prod onayı yok/);
});

test('KK12 SIRA: once durdurma, kanit gelmeden auto-start yok; sonra auto-start; extra_vars force yok', async () => {
  await onayli();
  olaylar.length = 0;
  await K.tick();
  assert.deepEqual(olaylar, ['stop:APP01']);
  assert.equal(oge('APP01', 'crm').durum, 'DURDURULUYOR');
  // Durdurma isi bitmeden birkac tick: auto-start isi ACILMAZ, siradaki kopya baslamaz.
  await K.tick();
  await K.tick();
  assert.deepEqual(olaylar, ['stop:APP01']);
  await durdurmaBitir('STOPPED');
  assert.deepEqual(olaylar, ['stop:APP01', 'fix:APP01']);
  assert.equal(oge('APP01', 'crm').durum, 'AS_KAPATILIYOR');
  assert.deepEqual(sonLaunch().ev, {
    target_host: 'APP01',
    action: 'jboss_autostart_off',
    plan_only: false,
    reload: false,
    gen: 8,
    jvm: 'crm'
  });
  assert.ok(!('force' in sonLaunch().ev), 'Portal force gondermez (canli ps kapisi betikte)');
  await fixBitir('OK');
  assert.equal(oge('APP01', 'crm').durum, 'KAPANDI');
  await K.tick();
  await fixBitir('OK');
  await K.tick();
  await fixBitir('SKIP', 'zaten false');
  await K.tick();
  assert.deepEqual(olaylar, [
    'stop:APP01',
    'fix:APP01',
    'scan:APP01',
    'fix:APP02',
    'scan:APP02',
    'fix:APP04',
    'scan:APP04'
  ]);
  assert.deepEqual(
    ['APP01', 'APP02', 'APP04'].map((h) => oge(h, 'crm').durum),
    ['KAPANDI', 'KAPANDI', 'KAPANDI']
  );
  assert.equal(sonIs().durum, 'BITTI');
  assert.equal(sonIs().ok_sayisi, 3);
  assert.ok(denetimler.some((d) => d.op === 'kopya_kapat_bitti' && d.kapandi === 3));
  assert.equal(durdurmalar.length, 1, 'yalniz calisan kopya durduruldu');
});

test('KK13 durdurma kaniti yok: FAIL, auto-start isi ACILMAZ, grubun kalanlari ATLANDI', async () => {
  const vakalar = [
    ['NOT_STOPPED', 'KILL_FAIL', 'successful', true],
    ['NOT_STOPPED', 'KILL_COKLU', 'successful', true],
    ['NOT_STOPPED', 'KILL_OLCULEMEDI', 'failed', true],
    ['', '', 'successful', false],
    ['', '', 'failed', false]
  ];
  for (const [stop, kill, status, girdi] of vakalar) {
    sifirla();
    await onayli();
    await K.tick();
    const d = durdurmalar[0];
    AWX.set(
      d.jobId,
      girdi
        ? durdurmaSonucu(d.host, d.jvm, stop, kill, status)
        : { status, artifacts: { opsx_serverconfig_ops_result: { APP01: [] } } }
    );
    await K.tick();
    const etiket = `${stop}/${kill}/${status}`;
    assert.equal(oge('APP01', 'crm').durum, 'FAIL', etiket);
    assert.match(
      oge('APP01', 'crm').neden,
      girdi ? /JVM durdurulamadı/ : /durdurma kanıtı yok/,
      etiket
    );
    assert.match(oge('APP01', 'crm').neden, /auto-start'a dokunulmadı/);
    await K.tick();
    assert.ok(!launchlar.some((l) => l.key === 'server_hub_fix'), `${etiket}: fix acilmamali`);
    assert.deepEqual(
      [oge('APP02', 'crm').durum, oge('APP04', 'crm').durum],
      ['ATLANDI', 'ATLANDI'],
      etiket
    );
    assert.equal(sonIs().durum, 'BITTI_HATALI', etiket);
  }
});

test('KK13b durdurma baslatilamadi (kesin ret): FAIL, auto-start yok, kalanlar ATLANDI', async () => {
  durdurHata = { message: 'uygulama sunucuya ait değil', status: 400 };
  await onayli();
  await K.tick();
  assert.equal(oge('APP01', 'crm').durum, 'FAIL');
  assert.match(oge('APP01', 'crm').neden, /durdurma başlatılamadı \(JVM'e dokunulmadı\)/);
  await K.tick();
  assert.deepEqual([oge('APP02', 'crm').durum, oge('APP04', 'crm').durum], ['ATLANDI', 'ATLANDI']);
  assert.ok(!launchlar.some((l) => l.key === 'server_hub_fix'));
});

test('KK14 durdurma kaniti: STOPPED, KILL_OK, KILL_YOK -> auto-start adimi', async () => {
  for (const [stop, kill] of [
    ['STOPPED', ''],
    ['NOT_STOPPED', 'KILL_OK'],
    ['NOT_STOPPED', 'KILL_YOK']
  ]) {
    sifirla();
    await onayli();
    await K.tick();
    await durdurmaBitir(stop, kill);
    assert.equal(oge('APP01', 'crm').durum, 'AS_KAPATILIYOR', `${stop}/${kill}`);
    assert.equal(sonLaunch().key, 'server_hub_fix');
    assert.deepEqual(
      [ek('APP01', 'crm').durdurma.stopState, ek('APP01', 'crm').durdurma.killResult],
      [stop, kill || null]
    );
  }
});

test('KK15 auto-start betigi "su an CALISIYOR": FAIL, kalanlar ATLANDI', async () => {
  await onayli();
  await K.tick();
  await durdurmaBitir('STOPPED');
  await fixBitir('FAIL', 'crm su an CALISIYOR (ps) - FORCE yok', {});
  assert.equal(oge('APP01', 'crm').durum, 'FAIL');
  assert.match(oge('APP01', 'crm').neden, /durdurma kanıtlandı ama JVM yeniden çalışıyor/);
  await K.tick();
  assert.deepEqual([oge('APP02', 'crm').durum, oge('APP04', 'crm').durum], ['ATLANDI', 'ATLANDI']);
  // Durdurulan kopyada auto-start CALISIYOR disi bir nedenle kapatilamadi: FAIL ve kalanlar yine ATLANDI.
  sifirla();
  await onayli();
  await K.tick();
  await durdurmaBitir('STOPPED');
  await fixBitir('FAIL', 'jboss-cli hatasi');
  assert.equal(oge('APP01', 'crm').durum, 'FAIL');
  assert.match(oge('APP01', 'crm').neden, /JVM durduruldu ama auto-start açık kalmış olabilir/);
  await K.tick();
  assert.deepEqual([oge('APP02', 'crm').durum, oge('APP04', 'crm').durum], ['ATLANDI', 'ATLANDI']);
  // Yalniz auto-start ogesinde baska FAIL: kalanlar DEVAM eder.
  sifirla();
  INV.clear();
  await onayli();
  await K.tick();
  assert.equal(oge('APP02', 'crm').durum, 'AS_KAPATILIYOR');
  await fixBitir('FAIL', 'jboss-cli hatasi');
  assert.equal(oge('APP02', 'crm').durum, 'FAIL');
  assert.match(oge('APP02', 'crm').neden, /auto-start kapatılamadı/);
  await K.tick();
  assert.equal(oge('APP04', 'crm').durum, 'AS_KAPATILIYOR', 'kalan oge devam eder');
});

test('KK16 onizleme taramasi karari cevirdi -> grup DUSTU; oge oncesi cogunluk degisti -> ATLANDI', async () => {
  // Onizleme: APP02 bu arada baslatilmis (2/4 esitlik) -> grubun tum ogeleri DUSTU, is BITTI (bos plan).
  await onizle(CRM, {}, { once: () => Object.assign(jvmBul('APP02', 'crm'), CALISIYOR) });
  assert.deepEqual(
    ['APP01', 'APP02', 'APP04'].map((h) => oge(h, 'crm').durum),
    ['DUSTU', 'DUSTU', 'DUSTU']
  );
  assert.match(oge('APP01', 'crm').neden, /^önizlemede düştü: grup kararı değişti/);
  assert.equal(sonIs().durum, 'BITTI');
  assert.equal(durdurmalar.length, 0);
  // Onizleme taramasi bir sunucuyu yuklemedi -> karar verilemez, DUSTU.
  sifirla();
  const r = await K.olustur(istek(), { anahtar: CRM });
  await K.tick();
  const l = sonLaunch();
  assert.deepEqual(
    l.ev.target_hosts.split(','),
    ['APP01', 'APP02', 'APP03', 'APP04'],
    'dokunulmaz kopya da taranir'
  );
  for (const h of A.hosts) {
    h.loadedAt += 10;
  }
  jvmBul('APP03', 'crm');
  A.hosts.find((h) => h.host === 'APP03').loadedAt = 100;
  AWX.set(l.jobId, taramaSonucu(['APP01', 'APP02', 'APP03', 'APP04']));
  await K.tick();
  assert.match(oge('APP01', 'crm').neden, /APP03 sunucusunu yüklemedi/);
  assert.ok(r.id);
  // Onaydan sonra, ilk oge oncesi: iki kopya baslatilmis (3/4) -> hepsi ATLANDI, durdurma yok.
  sifirla();
  await onayli();
  Object.assign(jvmBul('APP02', 'crm'), CALISIYOR);
  Object.assign(jvmBul('APP04', 'crm'), CALISIYOR);
  await K.tick();
  await K.tick();
  assert.equal(durdurmalar.length, 0);
  assert.deepEqual(
    ['APP01', 'APP02', 'APP04'].map((h) => oge(h, 'crm').durum),
    ['ATLANDI', 'ATLANDI', 'ATLANDI']
  );
  assert.match(oge('APP01', 'crm').neden, /grup kararı değişti/);
  // Onaydan sonra, ilk oge oncesi: bir kopya baslatilmis, grup tam ESITLIKTE (2/4) -> hepsi ATLANDI, durdurma yok.
  sifirla();
  await onayli();
  Object.assign(jvmBul('APP02', 'crm'), CALISIYOR);
  await K.tick();
  await K.tick();
  assert.equal(durdurmalar.length, 0);
  assert.deepEqual(
    ['APP01', 'APP02', 'APP04'].map((h) => oge(h, 'crm').durum),
    ['ATLANDI', 'ATLANDI', 'ATLANDI']
  );
  assert.match(oge('APP01', 'crm').neden, /grup kararı değişti.*azınlıkta değil/);
  // Karar UYGUN kalsa da kopya / eylem kumesi degisti (1/5 -> 2/5: APP02 auto-start'tan durdurmaya dondu):
  // onizlemede grup DUSTU, durdurma yok.
  sifirla();
  A.hosts.push(H('APP05', [J('crm')]));
  await onizle(CRM, {}, { once: () => Object.assign(jvmBul('APP02', 'crm'), CALISIYOR) });
  assert.deepEqual(
    ['APP01', 'APP02', 'APP04', 'APP05'].map((h) => oge(h, 'crm').durum),
    ['DUSTU', 'DUSTU', 'DUSTU', 'DUSTU']
  );
  assert.match(oge('APP01', 'crm').neden, /kopya kümesi ya da eylemler farklı/);
  assert.equal(durdurmalar.length, 0);
});

test('KK16b onay aninda karar degisti: hicbir JVM baslamaz', async () => {
  const id = await onizle();
  Object.assign(jvmBul('APP03', 'crm'), CALISIYOR);
  Object.assign(jvmBul('APP02', 'crm'), CALISIYOR);
  const r = await K.onayla(istek('mehmet'), id, {});
  assert.equal(r.adet, 0);
  assert.equal(sonIs().durum, 'BITTI');
  assert.match(oge('APP01', 'crm').neden, /^onay anında: grup kararı değişti/);
  // Limit kabul edilmiyorsa durdurmali grupta onay yok.
  sifirla();
  const id2 = await onizle();
  limitHata = 'Limit Prompt on launch kapali';
  await assert.rejects(
    K.onayla(istek('mehmet'), id2, {}),
    (e) => e.code === 'limit_kabul_edilmiyor'
  );
  assert.equal(sonIs().durum, 'PLAN_HAZIR');
  // Dokunulmaz (ATLA) kopyanin auto-start'i onizlemeden sonra acildi: eylem kumesi degisti -> onayda DUSTU.
  sifirla();
  const id3 = await onizle();
  jvmBul('APP03', 'crm').autoStart = 'true';
  const r3 = await K.onayla(istek('mehmet'), id3, {});
  assert.equal(r3.adet, 0);
  assert.match(oge('APP01', 'crm').neden, /^onay anında: .*kopya kümesi ya da eylemler farklı/);
  await K.tick();
  assert.equal(durdurmalar.length + launchlar.filter((l) => l.key === 'server_hub_fix').length, 0);
});

test('KK17 kilitler: baska islerin kilidi -> grup DUSTU; bu isin JVM kilidi; okunamazsa fail-closed', async () => {
  kilitler.set('APP04|8|crm', 'crm toplu restart isi #7 icinde');
  await K.olustur(istek(), { anahtar: CRM });
  await K.tick();
  assert.deepEqual(
    ['APP01', 'APP02', 'APP04'].map((h) => oge(h, 'crm').durum),
    ['DUSTU', 'DUSTU', 'DUSTU']
  );
  assert.match(oge('APP01', 'crm').neden, /APP04\/crm: crm toplu restart/);
  sifirla();
  const id = await onayli();
  assert.match(await K.topluKilidi('APP01', 8, 'crm'), new RegExp(`kopya kapatma işi #${id}`));
  assert.match(await K.topluKilidi('app01', 8, 'CRM'), /kopya kapatma/);
  assert.equal(await K.topluKilidi('APP01', 8, 'crm', { haricIs: id }), null);
  assert.equal(await K.topluKilidi('APP03', 8, 'crm'), null, 'dokunulmaz kopya kilitli degil');
  DB.dus = 'baglanti koptu';
  assert.match(
    await K.topluKilidi('APP01', 8, 'crm', { failClosed: true }),
    /kilidi okunamadı.*güvenli tarafta/
  );
  assert.equal(await K.topluKilidi('APP01', 8, 'crm'), null, 'disaridan okuma diger kilitler gibi');
  DB.dus = null;
  // Oge oncesi kilit: atlanir.
  kilitler.set('APP01|8|crm', 'crm auto-start isi #5 suruyor');
  await K.tick();
  assert.match(oge('APP01', 'crm').neden, /^atlandı: crm auto-start isi #5/);
  await K.tick();
  assert.equal(durdurmalar.length, 0);
  // Durdurulacak kopya calisir kaldi: grubun kalanlarinin auto-start'i kapatilmaz (kullanici karari).
  assert.deepEqual([oge('APP02', 'crm').durum, oge('APP04', 'crm').durum], ['ATLANDI', 'ATLANDI']);
  assert.match(oge('APP02', 'crm').neden, /APP01\/crm işlenmedi/);
  assert.ok(!launchlar.some((l) => l.key === 'server_hub_fix'));
});

test('KK17b kilit: bekleyen oge yalniz is acikken, suren oge is kapansa da kilitler', async () => {
  await onayli();
  const o = oge('APP01', 'crm');
  const kilit = () => K.topluKilidi('APP01', 8, 'crm');
  for (const durum of ['SECIM', 'ADAY', 'PLANLANIYOR', 'PLAN_GECTI', 'BEKLIYOR']) {
    o.durum = durum;
    sonIs().durum = 'CALISIYOR';
    assert.match(await kilit(), new RegExp(`\\(${durum}\\)`));
    sonIs().durum = 'IPTAL';
    assert.equal(await kilit(), null, `kapali is / ${durum}`);
  }
  for (const durum of ['DURDURULUYOR', 'AS_KAPATILIYOR', 'TARANIYOR']) {
    o.durum = durum;
    assert.match(await kilit(), new RegExp(`\\(${durum}\\)`), `kapali is / ${durum}`);
  }
});

test('KK18 durdurma istegi belirsiz: YARIM_KALDI, is durur, JVM kilidi AWX bitene kadar kalir', async () => {
  durdurHata = { message: 'socket hang up', status: 502, belirsiz: true };
  const id = await onayli();
  await K.tick();
  assert.equal(oge('APP01', 'crm').durum, 'YARIM_KALDI');
  assert.match(oge('APP01', 'crm').neden, new RegExp(K.BELIRSIZ_IZ));
  await K.tick();
  assert.deepEqual([oge('APP02', 'crm').durum, oge('APP04', 'crm').durum], ['ATLANDI', 'ATLANDI']);
  assert.ok(!launchlar.some((l) => l.key === 'server_hub_fix'));
  assert.equal(sonIs().durum, 'BITTI_HATALI');
  assert.match(sonIs().hata, /iş durduruldu/);
  assert.match(await K.topluKilidi('APP01', 8, 'crm'), /sonucu bilinmiyor/);
  assert.equal(await K.topluKilidi('APP01', 8, 'crm', { haricIs: id }), null);
  oge('APP01', 'crm').baslama_at = new Date(Date.now() - 25 * 60 * 1000);
  assert.equal(await K.topluKilidi('APP01', 8, 'crm'), null, 'is numarasi yok: 20 dk sonra kalkar');
});

test('KK18b auto-start isi suresinde bitmedi: FAIL + is durur; kilit AWX isi bitene kadar', async () => {
  await onayli();
  await K.tick();
  await durdurmaBitir('STOPPED');
  const f = sonLaunch();
  const o = oge('APP01', 'crm');
  o.ek = JSON.stringify({ ...JSON.parse(o.ek), fixBaslama: new Date(Date.now() - 21 * 60 * 1000) });
  await K.tick();
  assert.equal(oge('APP01', 'crm').durum, 'FAIL');
  assert.match(oge('APP01', 'crm').neden, /20 dakikada bitmedi/);
  await K.tick();
  assert.deepEqual([oge('APP02', 'crm').durum, oge('APP04', 'crm').durum], ['ATLANDI', 'ATLANDI']);
  assert.match(await K.topluKilidi('APP01', 8, 'crm'), new RegExp(`AWX işi #${f.jobId}`));
  AWX.set(f.jobId, fixSonucu('OK'));
  assert.equal(await K.topluKilidi('APP01', 8, 'crm'), null);
});

test('KK19 kirasi dusmus is: YARIM_KALDI, suren oge is numarasiyla, yeni is yok', async () => {
  await onayli();
  await K.tick();
  const is = sonIs();
  is.kira_id = 'baska-surec';
  is.kira_bitis = new Date(Date.now() - 1000);
  const once = launchlar.length + durdurmalar.length;
  await K.tick();
  assert.equal(is.durum, 'YARIM_KALDI');
  assert.equal(oge('APP01', 'crm').durum, 'YARIM_KALDI');
  assert.match(oge('APP01', 'crm').neden, new RegExp(K.BELIRSIZ_IZ));
  assert.deepEqual(
    [oge('APP02', 'crm').durum, oge('APP04', 'crm').durum],
    ['YARIM_KALDI', 'YARIM_KALDI']
  );
  assert.equal(launchlar.length + durdurmalar.length, once, 'yeniden kosma yok');
  assert.match(await K.topluKilidi('APP01', 8, 'crm'), /sonucu bilinmiyor.*AWX işi #900/);
});

test('KK20 dogrulama taramasi: durmus + auto-start false -> KAPANDI, degilse KAPANMADI; yuklemediyse FAIL', async () => {
  // Durdurulan kopya yeniden calisiyor -> KAPANMADI ve grubun kalanlari ATLANDI (kullanici karari: grup butun).
  await onayli();
  await K.tick();
  await durdurmaBitir('STOPPED');
  await fixBitir('OK', 'ok', { sonra: { running: true } });
  assert.equal(oge('APP01', 'crm').durum, 'KAPANMADI');
  assert.match(oge('APP01', 'crm').neden, /yeniden çalışıyor/);
  await K.tick();
  assert.deepEqual([oge('APP02', 'crm').durum, oge('APP04', 'crm').durum], ['ATLANDI', 'ATLANDI']);
  assert.match(oge('APP02', 'crm').neden, /APP01\/crm durduruldu ama doğrulanamadı/);
  assert.equal(launchlar.filter((l) => l.key === 'server_hub_fix').length, 1);
  // Durdurulan kopyanin dogrulama taramasi sunucuyu yuklemedi -> FAIL ve kalanlar ATLANDI.
  sifirla();
  await onayli();
  await K.tick();
  await durdurmaBitir('STOPPED');
  AWX.set(sonLaunch().jobId, fixSonucu('OK'));
  await K.tick();
  AWX.set(sonLaunch().jobId, taramaSonucu([]));
  await K.tick();
  assert.equal(oge('APP01', 'crm').durum, 'FAIL');
  assert.match(oge('APP01', 'crm').neden, /sunucuyu yüklemedi/);
  await K.tick();
  assert.deepEqual([oge('APP02', 'crm').durum, oge('APP04', 'crm').durum], ['ATLANDI', 'ATLANDI']);
  // Yalniz auto-start ogeleri (calisan kopya envanterde yok, plandan dustu): KAPANMADI kalanlari durdurmaz.
  sifirla();
  INV.clear();
  await onayli();
  await K.tick();
  await fixBitir('OK', 'ok', { sonra: { running: false, autoStart: 'true' } });
  assert.equal(oge('APP02', 'crm').durum, 'KAPANMADI');
  assert.match(oge('APP02', 'crm').neden, /auto-start true/);
  await K.tick();
  assert.equal(oge('APP04', 'crm').durum, 'AS_KAPATILIYOR', 'kalan oge devam eder');
  // Dogrulama taramasi sunucuyu yuklemedi -> FAIL (sessiz basari yok).
  AWX.set(sonLaunch().jobId, fixSonucu('OK'));
  await K.tick();
  AWX.set(sonLaunch().jobId, taramaSonucu([]));
  await K.tick();
  assert.equal(oge('APP04', 'crm').durum, 'FAIL');
  assert.match(oge('APP04', 'crm').neden, /sunucuyu yüklemedi/);
});

test('KK21 OpsX envanterinde olmayan calisan kopya plandan duser + neden; digerleri devam eder', async () => {
  INV.clear();
  await onizle();
  assert.equal(oge('APP01', 'crm').durum, 'DUSTU');
  assert.match(oge('APP01', 'crm').neden, /^OpsX envanterinde yok/);
  assert.deepEqual(
    [oge('APP02', 'crm').durum, oge('APP04', 'crm').durum],
    ['PLAN_GECTI', 'PLAN_GECTI']
  );
  assert.equal(sonIs().durum, 'PLAN_HAZIR');
});

test('KK22 HTTP: uclar, yanit sekilleri, confirmed sart', async () => {
  const express = require('express');
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.session = { user: { username: 'ayse', role: 'Admin' } };
    next();
  });
  const router = express.Router();
  K.mount(router, {
    launch: async (req, key, ad, ev) => {
      launchlar.push({ key, ev, jobId: 500 + launchlar.length });
      return { jobId: 500 + launchlar.length - 1, awxServerId: 1 };
    },
    getAssessment: async () => A,
    onbellekSil: () => {},
    autoStart: () => katman,
    ayarlar: { limit: async () => 50 },
    HOST_RE: /^[A-Z0-9][A-Z0-9.-]{0,63}$/,
    surenIsKilidi: async () => null,
    audit: () => {}
  });
  app.use('/api/server-hub', router);
  const srv = await new Promise((res) => {
    const s = app.listen(0, '127.0.0.1', () => res(s));
  });
  const kok = `http://127.0.0.1:${srv.address().port}/api/server-hub`;
  const cagir = async (yol, govde) => {
    const r = await fetch(
      kok + yol,
      govde === undefined
        ? undefined
        : {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(govde)
          }
    );
    return { status: r.status, body: await r.json() };
  };
  try {
    let r = await cagir('/kopya-kapat', { anahtar: PAY });
    assert.deepEqual([r.status, r.body.code], [400, 'prod_onay']);
    r = await cagir('/kopya-kapat', { anahtar: CRM });
    assert.deepEqual([r.status, r.body.ok, r.body.adet, r.body.prod], [200, true, 3, false]);
    const id = r.body.id;
    r = await cagir('/kopya-kapat');
    assert.deepEqual([r.body.aktif.id, r.body.son.length], [id, 1]);
    r = await cagir(`/kopya-kapat/${id}`);
    assert.deepEqual(Object.keys(r.body).sort(), [
      'grup',
      'gruplar',
      'is',
      'ogeler',
      'ok',
      'toplu'
    ]);
    assert.deepEqual(r.body.grup.app, 'crm');
    // tek grup isi: toplu degil, gruplar tek ogeli ve grup ile ayni
    assert.equal(r.body.toplu, false);
    assert.deepEqual(r.body.gruplar, [r.body.grup]);
    assert.deepEqual(
      r.body.ogeler.map((o) => [o.anahtar, o.app]),
      r.body.ogeler.map(() => [CRM, 'crm'])
    );
    assert.deepEqual(
      r.body.grup.dokunulmaz.map((x) => x.host),
      ['APP03']
    );
    assert.deepEqual(Object.keys(r.body.ogeler[0]).sort(), [
      'anahtar',
      'app',
      'autoStart',
      'baslamaAt',
      'bitisAt',
      'durdurmaJobId',
      'durum',
      'eylem',
      'fixJobId',
      'fixSonuc',
      'gen',
      'host',
      'id',
      'jvm',
      'killResult',
      'neden',
      'planJobId',
      'sira',
      'stopState',
      'taramaJobId',
      'trafik'
    ]);
    r = await cagir(`/kopya-kapat/${id}/onayla`, {});
    assert.equal(r.status, 400);
    r = await cagir(`/kopya-kapat/${id}/iptal`, {});
    assert.deepEqual([r.status, r.body.durum], [200, 'IPTAL_ISTENDI']);
  } finally {
    srv.close();
  }
});

test('KK23 iptal: suren oge tamamlanir (durdurulan JVM auto-start acik kalmaz), bekleyenler IPTAL', async () => {
  const id = await onayli();
  await K.tick();
  await K.iptal(istek('mehmet'), id);
  assert.deepEqual([oge('APP02', 'crm').durum, oge('APP04', 'crm').durum], ['IPTAL', 'IPTAL']);
  await durdurmaBitir('STOPPED');
  assert.equal(oge('APP01', 'crm').durum, 'AS_KAPATILIYOR');
  await fixBitir('OK');
  assert.equal(oge('APP01', 'crm').durum, 'KAPANDI');
  await K.tick();
  assert.equal(sonIs().durum, 'IPTAL');
  assert.equal(durdurmalar.length, 1);
});

test('KK24 oge oncesi taze durum: baskasi durdurmussa yalniz auto-start; auto-start zaten kapaliysa ATLANDI', async () => {
  await onayli();
  Object.assign(jvmBul('APP01', 'crm'), { running: false });
  jvmBul('APP02', 'crm').autoStart = 'false';
  await K.tick();
  assert.equal(durdurmalar.length, 0, 'durmus JVM yeniden durdurulmaz');
  assert.equal(oge('APP01', 'crm').durum, 'AS_KAPATILIYOR');
  assert.equal(sonLaunch().key, 'server_hub_fix');
  await fixBitir('OK');
  assert.match(oge('APP01', 'crm').neden, /durduruldu ve auto-start kapatıldı/);
  await K.tick();
  assert.equal(oge('APP02', 'crm').durum, 'ATLANDI');
  assert.match(oge('APP02', 'crm').neden, /auto-start zaten kapalı/);
  await K.tick();
  assert.equal(oge('APP04', 'crm').durum, 'AS_KAPATILIYOR', 'hedefe ulasmis kopya grubu durdurmaz');
});

test('KK25 durdurulan kopyada auto-start istegi belirsiz: kilit durdurma isine dusmez, auto-start suresince kalir', async () => {
  await onayli();
  await K.tick();
  launchHata = (key) =>
    key === 'server_hub_fix' ? { message: 'socket hang up', status: 502, belirsiz: true } : null;
  await durdurmaBitir('STOPPED');
  const o = oge('APP01', 'crm');
  assert.equal(o.durum, 'YARIM_KALDI');
  assert.equal(o.awx_job_id, 900, 'durdurma isi (AWX terminal)');
  assert.equal(ek('APP01', 'crm').fixJob, undefined);
  await K.tick();
  assert.deepEqual([oge('APP02', 'crm').durum, oge('APP04', 'crm').durum], ['ATLANDI', 'ATLANDI']);
  // Durdurma isi bitmis olsa da auto-start isi AWX'te kosuyor olabilir: kilit kalir.
  assert.match(await K.topluKilidi('APP01', 8, 'crm'), /sonucu bilinmiyor \(iş numarası yok/);
  // Kilit suresi durdurmanin baslamasina degil auto-start adiminin baslamasina gore.
  o.baslama_at = new Date(Date.now() - 60 * 60 * 1000);
  assert.match(await K.topluKilidi('APP01', 8, 'crm'), /sonucu bilinmiyor/);
  o.ek = JSON.stringify({
    ...JSON.parse(o.ek),
    fixBaslama: new Date(Date.now() - 21 * 60 * 1000).toISOString()
  });
  assert.equal(
    await K.topluKilidi('APP01', 8, 'crm'),
    null,
    'auto-start zaman asimindan sonra kalkar'
  );
});

test('KK25b auto-start adimi AWX isteginden once duserse yeniden denenir; 10 dk olmazsa yalniz o grup duser', async () => {
  // Durdurma kanitlandi, auto-start adiminin okumasi dustu.
  const durdurulduOkunamadi = async () => {
    await onayli([CRM, PAY], TOPLU_PROD);
    olaylar.length = 0;
    await K.tick();
    okumaHata = () => 'zaman asimi';
    await durdurmaBitir('STOPPED');
    assert.equal(oge('APP01', 'crm').durum, 'AS_KAPATILIYOR');
    assert.deepEqual(olaylar, ['stop:APP01']);
  };
  const eskit = (x, dk) => {
    x.ek = JSON.stringify({
      ...JSON.parse(x.ek),
      fixBaslama: new Date(Date.now() - dk * 60 * 1000)
    });
  };
  await durdurulduOkunamadi();
  await K.tick();
  okumaHata = null;
  launchHata = { message: 'AWX erisilemedi', postOncesi: true };
  await K.tick();
  launchHata = null;
  assert.equal(oge('APP01', 'crm').durum, 'AS_KAPATILIYOR');
  eskit(oge('APP01', 'crm'), 9);
  await K.tick();
  assert.deepEqual(olaylar, ['stop:APP01', 'fix:APP01'], 'JVM ikinci kez durdurulmaz');
  assert.ok(
    Date.now() - new Date(ek('APP01', 'crm').fixBaslama) < 60_000,
    'isin suresi acilisindan'
  );
  await fixBitir('OK');
  assert.equal(oge('APP01', 'crm').durum, 'KAPANDI');

  sifirla();
  await durdurulduOkunamadi();
  const o = oge('APP01', 'crm');
  eskit(o, 11);
  await K.tick();
  assert.equal(o.durum, 'FAIL');
  assert.equal(
    o.neden,
    'JVM durduruldu ama auto-start işi açılmadı, 10 dakika denendi: zaman asimi'
  );
  assert.equal(await K.topluKilidi('APP01', 8, 'crm'), null);
  okumaHata = null;
  await K.tick();
  assert.deepEqual([oge('APP02', 'crm').durum, oge('APP04', 'crm').durum], ['ATLANDI', 'ATLANDI']);
  assert.deepEqual(olaylar, ['stop:APP01', 'stop:PRD01'], 'oteki grup islenir');

  // Kesin ret yeniden denenmez.
  sifirla();
  await onayli();
  await K.tick();
  launchHata = { message: 'sablon reddetti', status: 409 };
  await durdurmaBitir('STOPPED');
  assert.deepEqual(
    [oge('APP01', 'crm').durum, oge('APP01', 'crm').neden],
    ['FAIL', 'JVM durduruldu ama auto-start işi açılmadı: sablon reddetti']
  );

  // Zaten durmus kopya: sahiplenme, adimin ek bilgisiyle tek yazimda; yeniden deneme onu okur.
  sifirla();
  await onayli();
  jvmBul('APP01', 'crm').running = false;
  okumaHata = () => (oge('APP01', 'crm').durum === 'AS_KAPATILIYOR' ? 'zaman asimi' : null);
  await K.tick();
  const e = ek('APP01', 'crm');
  assert.deepEqual([e.durdurmaGerekmedi, e.loadedAt > 0, !!e.fixBaslama], [true, true, true]);
  eskit(oge('APP01', 'crm'), 11);
  await K.tick();
  assert.match(
    oge('APP01', 'crm').neden,
    /^auto-start işi açılmadı \(JVM’e dokunulmadı\), 10 dakika/
  );
  okumaHata = null;
  await K.tick();
  assert.equal(oge('APP02', 'crm').durum, 'AS_KAPATILIYOR', 'durdurulan kopya yok: grup surer');
});

test('KK25c auto-start isi acildi ama numarasi yazilamadi: yeniden acilmaz, 10 dk sonra YARIM_KALDI', async () => {
  await onayli();
  olaylar.length = 0;
  await K.tick();
  DB.dus = (q) =>
    olaylar.includes('fix:APP01') && /^UPDATE server_hub_toplu_ogeler/.test(q)
      ? 'zaman asimi'
      : null;
  await durdurmaBitir('STOPPED');
  DB.dus = null;
  await K.tick();
  await K.tick();
  assert.deepEqual(olaylar, ['stop:APP01', 'fix:APP01']);
  const o = oge('APP01', 'crm');
  assert.equal(o.durum, 'AS_KAPATILIYOR');
  o.ek = JSON.stringify({ ...JSON.parse(o.ek), fixBaslama: new Date(Date.now() - 11 * 60 * 1000) });
  await K.tick();
  assert.equal(o.durum, 'YARIM_KALDI');
  assert.match(o.neden, /^iş numarası yazılamadı/);
  await K.tick();
  assert.equal(oge('APP02', 'crm').durum, 'ATLANDI');
  assert.deepEqual(olaylar, ['stop:APP01', 'fix:APP01']);
});

test('KK26 prod sinifi olusturmadan sonra degisti: onay / oge oncesi kutu + adsiz yazilmaz', async () => {
  // Onay aninda: bir sunucunun envanter grubu bilinmez oldu (prod sayilir) -> DUSTU, hicbir JVM'e dokunulmaz.
  const id = await onizle();
  A.hosts.find((h) => h.host === 'APP02').envGroup = null;
  const r = await K.onayla(istek('mehmet'), id, {});
  assert.equal(r.adet, 0);
  assert.match(oge('APP01', 'crm').neden, /prod sınıfı değişti \(şimdi PROD/);
  await K.tick();
  assert.equal(durdurmalar.length + launchlar.filter((l) => l.key === 'server_hub_fix').length, 0);
  // Onaydan sonra, oge oncesi: ayni degisiklik -> hepsi ATLANDI, durdurma ve auto-start yok.
  sifirla();
  await onayli();
  A.hosts.find((h) => h.host === 'APP02').envGroup = null;
  await K.tick();
  await K.tick();
  assert.deepEqual(
    ['APP01', 'APP02', 'APP04'].map((h) => oge(h, 'crm').durum),
    ['ATLANDI', 'ATLANDI', 'ATLANDI']
  );
  assert.match(oge('APP01', 'crm').neden, /prod sınıfı değişti/);
  assert.equal(durdurmalar.length + launchlar.filter((l) => l.key === 'server_hub_fix').length, 0);
  // Onizlemede: ayni degisiklik -> DUSTU.
  sifirla();
  await onizle(
    CRM,
    {},
    {
      once: () => {
        A.hosts.find((h) => h.host === 'APP02').envGroup = null;
      }
    }
  );
  assert.match(oge('APP01', 'crm').neden, /^önizlemede düştü: .*prod sınıfı değişti/);
});

test('KK27 plandaki kapali kopya is sirasinda baslatildi (grup hala azinlik): kalanlar ATLANDI', async () => {
  // 1/5; calisan APP01 envanterde yok (plandan duser) -> ogeler APP02, APP04, APP05 (yalniz auto-start).
  A.hosts.push(H('APP05', [J('crm')]));
  INV.clear();
  await onayli();
  Object.assign(jvmBul('APP02', 'crm'), CALISIYOR);
  await K.tick();
  assert.equal(oge('APP02', 'crm').durum, 'ATLANDI');
  assert.match(oge('APP02', 'crm').neden, /grup kararı değişti: kopya şimdi çalışıyor/);
  await K.tick();
  assert.deepEqual([oge('APP04', 'crm').durum, oge('APP05', 'crm').durum], ['ATLANDI', 'ATLANDI']);
  assert.ok(!launchlar.some((l) => l.key === 'server_hub_fix'));
});

// ── TOPLU ───────────────────────────────────────────────────────────────────────────────────────────

const TOPLU_PROD = { prodOnay: true, onayAdi: '1 PROD GRUP' };

test('KK28 toplu olustur: govde kapilari, uygun olmayan grup adiyla 400; ogeler grup grup', async () => {
  for (const govde of [
    { anahtarlar: [] },
    { anahtarlar: 'TEST|8|crm' },
    { anahtarlar: [CRM, CRM] },
    { anahtarlar: [CRM, ''] },
    { anahtar: CRM, anahtarlar: [CRM] }
  ]) {
    await assert.rejects(K.olustur(istek(), govde), (e) => e.status === 400, JSON.stringify(govde));
  }
  await assert.rejects(
    K.olustur(istek(), { anahtarlar: [CRM, 'TEST|8|cok'] }),
    (e) => e.status === 400 && e.code === 'karar_yok' && /^cok \(TEST, JBoss 8\): /.test(e.message)
  );
  await assert.rejects(
    K.olustur(istek(), { anahtarlar: [CRM, 'TEST|8|yok'] }),
    (e) => e.status === 400 && e.code === 'grup_yok'
  );
  await assert.rejects(
    K.olustur(istek(), { anahtarlar: [CRM], secim: [] }),
    (e) => e.code === 'hedef_istemciden'
  );
  assert.equal(DB.isler.length, 0);
  const r = await K.olustur(istek(), { anahtarlar: [CRM, PAY], ...TOPLU_PROD });
  assert.deepEqual([r.adet, r.prod, r.gruplar], [6, true, 2]);
  assert.deepEqual(
    [...DB.ogeler]
      .sort((a, b) => a.sira - b.sira)
      .map((o) => `${o.host}:${o.eylem}:${JSON.parse(o.ek).app}`),
    [
      'APP01:DURDUR_VE_KAPAT:crm',
      'APP02:YALNIZ_AUTOSTART_KAPAT:crm',
      'APP04:YALNIZ_AUTOSTART_KAPAT:crm',
      'PRD01:DURDUR_VE_KAPAT:pay',
      'PRD02:YALNIZ_AUTOSTART_KAPAT:pay',
      'PRD03:YALNIZ_AUTOSTART_KAPAT:pay'
    ]
  );
  assert.deepEqual(
    [
      ek('APP01', 'crm').toplu,
      ek('APP01', 'crm').prod,
      ek('PRD01', 'pay').prod,
      ek('PRD01', 'pay').env
    ],
    [true, false, true, 'PROD']
  );
  assert.deepEqual(
    ek('PRD02', 'pay').hostlar,
    ['PRD01', 'PRD02', 'PRD03'],
    'her ogede kendi grubunun sunuculari'
  );
  assert.equal(oge('PRD01', 'pay').env, 'PROD');
  const dn = denetimler.find((x) => x.op === 'kopya_kapat_olustur');
  assert.deepEqual(
    [dn.toplu, dn.apps, dn.prodApps, dn.onayAdi],
    [true, ['crm', 'pay'], ['pay'], '1 PROD GRUP']
  );
});

test('KK29 toplu PROD: tek onay "<n> PROD GRUP" olusturmada ve onayda; onizleme birlesik sunucular', async () => {
  await assert.rejects(
    K.olustur(istek(), { anahtarlar: [CRM, PAY] }),
    (e) =>
      e.status === 400 &&
      e.code === 'prod_onay' &&
      /1 PRODUCTION grup var \(pay\)/.test(e.message) &&
      e.ek?.prodGrupSayisi === 1
  );
  for (const ad of ['pay', '1 prod grup', '2 PROD GRUP', ' 1 PROD GRUP', undefined]) {
    await assert.rejects(
      K.olustur(istek(), { anahtarlar: [CRM, PAY], prodOnay: true, onayAdi: ad }),
      (e) => e.status === 400 && e.code === 'prod_ad' && e.ek?.prodGrupSayisi === 1,
      String(ad)
    );
  }
  // PROD'suz toplu: onay istenmez
  const r0 = await K.olustur(istek(), { anahtarlar: [CRM] });
  assert.equal(r0.prod, false);
  DB.isler.length = 0;
  DB.ogeler.length = 0;
  const id = await onizle([CRM, PAY], TOPLU_PROD);
  const tarama = launchlar.find((l) => l.detail?.op === 'kopya_kapat_onizleme');
  assert.deepEqual(tarama.ev.target_hosts.split(',').sort(), [
    'APP01',
    'APP02',
    'APP03',
    'APP04',
    'PRD01',
    'PRD02',
    'PRD03'
  ]);
  assert.equal(
    launchlar.filter((l) => l.detail?.op === 'kopya_kapat_onizleme').length,
    1,
    'tek tarama'
  );
  assert.equal(sonIs().durum, 'PLAN_HAZIR');
  assert.equal(DB.ogeler.filter((o) => o.durum === 'PLAN_GECTI').length, 6);
  await assert.rejects(K.onayla(istek('mehmet'), id, {}), (e) => e.code === 'prod_onay');
  await assert.rejects(
    K.onayla(istek('mehmet'), id, { prodOnay: true, onayAdi: 'pay' }),
    (e) => e.code === 'prod_ad'
  );
  assert.equal(sonIs().durum, 'PLAN_HAZIR');
  await K.onayla(istek('mehmet'), id, TOPLU_PROD);
  assert.equal(sonIs().durum, 'CALISIYOR');
  const onay = denetimler.find((x) => x.op === 'kopya_kapat_onay');
  assert.deepEqual(
    [onay.adet, onay.onayAdi, onay.prodApps, onay.prodHostlar],
    [6, '1 PROD GRUP', ['pay'], ['PRD01', 'PRD02', 'PRD03']]
  );
});

test('KK30 toplu: bir grubun durdurmasi basarisiz -> yalniz o grubun kalanlari ATLANDI, sonraki grup islenir', async () => {
  await onayli([CRM, PAY], TOPLU_PROD);
  olaylar.length = 0;
  await K.tick();
  assert.deepEqual(olaylar, ['stop:APP01']);
  await durdurmaBitir('NOT_STOPPED', 'KILL_FAIL');
  assert.equal(oge('APP01', 'crm').durum, 'FAIL');
  await K.tick();
  assert.deepEqual(
    [oge('APP02', 'crm').durum, oge('APP04', 'crm').durum],
    ['ATLANDI', 'ATLANDI'],
    'CRM grubunun kalanlari'
  );
  assert.deepEqual(
    ['PRD01', 'PRD02', 'PRD03'].map((h) => oge(h, 'pay').durum),
    ['DURDURULUYOR', 'BEKLIYOR', 'BEKLIYOR'],
    'PAY grubu islenir'
  );
  assert.deepEqual(olaylar, ['stop:APP01', 'stop:PRD01'], 'sira sonraki gruba gecti');
  assert.deepEqual(
    [durdurmalar[1].host, durdurmalar[1].prodOnay, durdurmalar[1].application],
    ['PRD01', true, 'pay']
  );
  await durdurmaBitir('STOPPED');
  await fixBitir('OK');
  await K.tick();
  await fixBitir('OK');
  await K.tick();
  await fixBitir('OK');
  await K.tick();
  assert.deepEqual(
    ['PRD01', 'PRD02', 'PRD03'].map((h) => oge(h, 'pay').durum),
    ['KAPANDI', 'KAPANDI', 'KAPANDI']
  );
  assert.equal(sonIs().durum, 'BITTI_HATALI');
  assert.equal(sonIs().ok_sayisi, 3);
});

test('KK30b islenemeyen kopyadan sonraki okuma ya da yazma duserse grubun kalanlari yine baslatilmaz', async () => {
  await onayli();
  await K.tick();
  AWX.set(durdurmalar[0].jobId, durdurmaSonucu('APP01', 'crm', 'NOT_STOPPED', 'KILL_FAIL'));
  DB.dus = () => (oge('APP01', 'crm').durum === 'FAIL' ? 'zaman asimi' : null);
  await K.tick();
  assert.equal(oge('APP01', 'crm').durum, 'FAIL');
  // Yalniz atlama yazimi duser (sahiplenme yazimi degil).
  DB.dus = (q) =>
    /^UPDATE server_hub_toplu_ogeler SET durum = \$2/.test(q) ? 'zaman asimi' : null;
  await K.tick();
  DB.dus = null;
  await K.tick();
  assert.deepEqual([oge('APP02', 'crm').durum, oge('APP04', 'crm').durum], ['ATLANDI', 'ATLANDI']);
  assert.ok(!launchlar.some((l) => l.key === 'server_hub_fix'));
  assert.equal(sonIs().durum, 'BITTI_HATALI');
});

test('KK31 toplu: sonucu bilinmeyen durdurma BUTUN isi durdurur (oteki grup da ATLANDI)', async () => {
  durdurHata = (x) =>
    x.host === 'APP01' ? { message: 'baglanti koptu', status: 502, belirsiz: true } : null;
  await onayli([CRM, PAY], TOPLU_PROD);
  await K.tick();
  await K.tick();
  await K.tick();
  assert.equal(durdurmalar.length, 0);
  assert.deepEqual(
    ['PRD01', 'PRD02', 'PRD03'].map((h) => oge(h, 'pay').durum),
    ['ATLANDI', 'ATLANDI', 'ATLANDI']
  );
  assert.match(oge('PRD01', 'pay').neden, /iş durduruldu: APP01\/crm/);
  assert.match(sonIs().hata || '', /iş durduruldu/);
});

// Kalanlari durduran adimin sorgulari (toplu-cekirdek.cjs bekleyenler, uc modulde ortak): her biri dusebilir.
const DURDURMA_SORGULARI = {
  okuma: /^SELECT \* FROM server_hub_toplu_ogeler WHERE is_id = \$1/,
  ogeler:
    /^UPDATE server_hub_toplu_ogeler SET durum = 'ATLANDI', neden = \$2, .* AND durum = 'BEKLIYOR'$/,
  'is hatasi': /^UPDATE server_hub_toplu_isler SET hata = \$2/
};
const dkOnce = (dk) => new Date(Date.now() - dk * 60 * 1000);
const bilinmiyor = (o) => ['YARIM_KALDI', 'FAIL'].includes(o.durum);

test('KK31b sonucu bilinmeyen is: kalanlar durdurulamazsa o tur is acilmaz, sonraki turda durur', async () => {
  const BELIRSIZ = { message: 'baglanti koptu', status: 502, belirsiz: true };
  const o = () => oge('APP01', 'crm');
  const fixEskit = (dk) => {
    o().ek = JSON.stringify({ ...JSON.parse(o().ek), fixBaslama: dkOnce(dk) });
  };
  const YOLLAR = [
    [
      'durdurma isteği belirsiz hatayla döndü',
      async () => {
        durdurHata = (x) => (x.host === 'APP01' ? BELIRSIZ : null);
        await K.tick();
      }
    ],
    [
      'iş numarası yazılamadı',
      async () => {
        await K.tick();
        Object.assign(o(), { awx_job_id: null, baslama_at: dkOnce(11) });
        await K.tick();
      }
    ],
    [
      'durdurma işi #900 20 dakikada bitmedi',
      async () => {
        await K.tick();
        o().baslama_at = dkOnce(21);
        await K.tick();
      }
    ],
    [
      'auto-start isteği belirsiz hatayla döndü',
      async () => {
        await K.tick();
        launchHata = (key) => (key === 'server_hub_fix' ? BELIRSIZ : null);
        await durdurmaBitir('STOPPED');
        launchHata = null;
      }
    ],
    [
      'iş numarası yazılamadı',
      async () => {
        await K.tick();
        await durdurmaBitir('STOPPED');
        o().ek = JSON.stringify({ ...JSON.parse(o().ek), fixJob: undefined });
        fixEskit(11);
        await K.tick();
      }
    ],
    [
      'auto-start işi #501 20 dakikada bitmedi',
      async () => {
        await K.tick();
        await durdurmaBitir('STOPPED');
        fixEskit(21);
        await K.tick();
      }
    ]
  ];
  for (const [i, [sebep, bilinmez]] of YOLLAR.entries()) {
    for (const [ad, sorgu] of Object.entries(DURDURMA_SORGULARI)) {
      const yol = `${i} ${sebep} / ${ad}`;
      sifirla();
      await onayli([CRM, PAY], TOPLU_PROD);
      const sunucu = A.hosts.find((h) => h.host === 'APP01');
      sunucu.loadedAt += 10;
      denetimler = [];
      DB.dus = (q) => (sorgu.test(q) && bilinmiyor(o()) ? 'zaman asimi' : null);
      await bilinmez();
      const acilan = olaylar.length;
      // Koruma neden metnine bagli degil.
      assert.ok(o().neden.includes(K.BELIRSIZ_IZ), yol);
      o().neden = 'metin degisti';
      await K.tick();
      await K.tick();
      assert.deepEqual([olaylar.length, sonIs().durum], [acilan, 'CALISIYOR'], yol);
      DB.dus = null;
      await K.tick();
      await K.tick();
      const metin = `iş durduruldu: APP01/crm ${sebep} — sonucu AWX'ten kontrol edin, sunucuyu yeniden tarayın`;
      assert.equal(olaylar.length, acilan, yol);
      assert.deepEqual(
        DB.ogeler.filter((x) => x.host !== 'APP01').map((x) => [x.durum, x.neden]),
        Array(5).fill(['ATLANDI', `atlandı: ${metin}`]),
        yol
      );
      assert.deepEqual([sonIs().durum, sonIs().hata], ['BITTI_HATALI', metin], yol);
      assert.deepEqual(
        denetimler.filter((d) => d.op === 'kopya_kapat_durduruldu').map((d) => d.adet),
        [5],
        yol
      );
      const e = ek('APP01', 'crm');
      assert.deepEqual(
        [e.anahtar, e.loadedAt],
        [CRM, sunucu.loadedAt],
        `${yol}: ogenin ayrintisi durur`
      );
    }
  }
  // Sebep, is o arada iptal edilse de yazilir.
  sifirla();
  const id = await onayli();
  durdurHata = BELIRSIZ;
  await K.tick();
  await K.iptal(istek(), id);
  await K.tick();
  assert.equal(sonIs().durum, 'IPTAL');
  assert.match(sonIs().hata, /^iş durduruldu: APP01\/crm/);
});

/** Acilan isin numarasini tasiyan ilk oge yazimi bir kez duser (kanca: DB.dus | DB.yanitYok). */
function numaraDussun(kanca, isNo) {
  const sayac = { dusen: 0 };
  DB[kanca] = (q, p) => {
    const no = isNo();
    const tasir = (x) => x === no || String(x).includes(`"jobId":${no}`);
    if (sayac.dusen || !no || !/^UPDATE server_hub_toplu_ogeler/.test(q) || !p.some(tasir)) {
      return null;
    }
    sayac.dusen += 1;
    return 'zaman asimi';
  };
  return sayac;
}

/** Acilan her isi basariyla bitirerek toplu isi sonuna kadar ilerletir. */
async function isiBitir() {
  for (let i = 0; i < 40 && sonIs().durum === 'CALISIYOR'; i += 1) {
    const d = durdurmalar[durdurmalar.length - 1];
    const l = sonLaunch();
    if (d && !AWX.has(d.jobId)) {
      await durdurmaBitir();
    } else if (l.key === 'server_hub_fix' && !AWX.has(l.jobId)) {
      await fixBitir();
    } else {
      await K.tick();
    }
  }
}

test('KK34 is numarasi yazimi bir kez duser ya da yaniti kaybolur: akis degismez, ikinci is acilmaz', async () => {
  const isNo = (bul) => () => launchlar.find(bul)?.jobId;
  const NUMARALAR = {
    dogrulama: isNo((l) => l.detail.op === 'kopya_kapat_dogrulama'),
    durdurma: () => durdurmalar[0]?.jobId,
    'auto-start': isNo((l) => l.key === 'server_hub_fix'),
    onizleme: isNo((l) => l.detail.op === 'kopya_kapat_onizleme')
  };
  const kos = async (kanca, no) => {
    sifirla();
    const sayac = kanca ? numaraDussun(kanca, no) : { dusen: 0 };
    await onayli();
    await isiBitir();
    return [sayac.dusen, olaylar, sonIs().durum, durumlar()];
  };
  const [, ...saglam] = await kos();
  assert.equal(saglam[1], 'BITTI');
  for (const kanca of ['dus', 'yanitYok']) {
    for (const [ad, no] of Object.entries(NUMARALAR)) {
      assert.deepEqual(await kos(kanca, no), [1, ...saglam], `${ad} / ${kanca}`);
    }
  }
});

test('KK35 durdurma istegi AWX e gitmedi ya da limit ayari okunamadi: kopya yeniden denenir; 10 dk surerse yalniz o grup duser', async () => {
  for (const hata of [
    { status: 503, code: 'limit_olculemedi', message: 'limit ayari okunamadi' },
    { status: 502, postOncesi: true, message: 'AWX erisilemedi' }
  ]) {
    const basla = async () => {
      sifirla();
      await onayli([CRM, PAY], TOPLU_PROD);
      olaylar.length = 0;
      durdurHata = (x) => (x.host === 'APP01' ? hata : null);
      await K.tick();
      await K.tick();
      const o = oge('APP01', 'crm');
      assert.deepEqual(
        [o.durum, o.neden, olaylar],
        ['BEKLIYOR', `bekliyor, yeniden denenecek: ${hata.message}`, []]
      );
      return o;
    };
    const o = await basla();
    durdurHata = null;
    await K.tick();
    assert.deepEqual([o.durum, o.neden, olaylar], ['DURDURULUYOR', null, ['stop:APP01']]);
    await isiBitir();
    assert.equal(sonIs().durum, 'BITTI', hata.message);
    assert.deepEqual([...new Set(Object.values(durumlar()))], ['KAPANDI'], hata.message);

    const eski = await basla();
    eski.ek = JSON.stringify({ ...JSON.parse(eski.ek), ilkDeneme: dkOnce(11) });
    await K.tick();
    assert.equal(eski.durum, 'FAIL', hata.message);
    assert.ok(
      eski.neden.startsWith(`durdurma başlatılamadı (JVM'e dokunulmadı): ${hata.message}`),
      eski.neden
    );
    await K.tick();
    assert.deepEqual(
      [oge('APP02', 'crm').durum, oge('APP04', 'crm').durum, olaylar],
      ['ATLANDI', 'ATLANDI', ['stop:PRD01']],
      'oteki grup islenir'
    );

    // Istek havadayken iptal edildi: siraya donen kopya acikta kalmaz.
    sifirla();
    await onayli();
    durdurHata = () => {
      sonIs().durum = 'IPTAL_ISTENDI';
      return hata;
    };
    await K.tick();
    assert.equal(oge('APP01', 'crm').durum, 'BEKLIYOR');
    await K.tick();
    assert.deepEqual(
      [sonIs().durum, ...Object.values(durumlar())],
      ['IPTAL', 'IPTAL', 'IPTAL', 'IPTAL']
    );
  }
});

test('KK32 toplu: toplam JVM tavani (KAPAT_MAX) asilirsa 400 limit, is acilmaz', async () => {
  // BUY: 1 calisan + 15 kapali (auto-start acik) -> grupta 16 JVM (tek basina UYGUN); CRM 3 + PAY 3 ile 22.
  A.hosts.push(H('BUY00', [J('buy', CALISIYOR)]));
  for (let i = 1; i <= 15; i++) {
    A.hosts.push(H(`BUY${String(i).padStart(2, '0')}`, [J('buy')]));
  }
  INV.set('buy', [{ host: 'BUY00', kurulum: '8' }]);
  const r1 = await K.olustur(istek(), { anahtarlar: ['TEST|8|buy'] });
  assert.equal(r1.adet, 16);
  DB.isler.length = 0;
  DB.ogeler.length = 0;
  await assert.rejects(
    K.olustur(istek(), { anahtarlar: ['TEST|8|buy', CRM, PAY], ...TOPLU_PROD }),
    (e) =>
      e.status === 400 &&
      e.code === 'limit' &&
      /en çok 20 JVM \(seçilen 3 grupta 22 JVM\)/.test(e.message) &&
      !/Admin/.test(e.message)
  );
  assert.equal(DB.isler.length, 0);
});

test('KK33 toplu onizleme: bir grubun karari degisti -> yalniz o grup DUSTU, oteki onaylanir', async () => {
  const id = await onizle([CRM, PAY], TOPLU_PROD, {
    once: () => Object.assign(jvmBul('PRD02', 'pay'), CALISIYOR)
  });
  assert.equal(sonIs().durum, 'PLAN_HAZIR');
  assert.deepEqual(
    ['PRD01', 'PRD02', 'PRD03'].map((h) => oge(h, 'pay').durum),
    ['DUSTU', 'DUSTU', 'DUSTU']
  );
  assert.match(oge('PRD01', 'pay').neden, /^önizlemede düştü: grup kararı değişti/);
  assert.deepEqual(
    ['APP01', 'APP02', 'APP04'].map((h) => oge(h, 'crm').durum),
    ['PLAN_GECTI', 'PLAN_GECTI', 'PLAN_GECTI']
  );
  // Kalan grup prod degil: prod onayi istenmez.
  await K.onayla(istek('mehmet'), id, {});
  assert.equal(sonIs().durum, 'CALISIYOR');
  const onay = denetimler.find((x) => x.op === 'kopya_kapat_onay');
  assert.deepEqual([onay.adet, onay.prodOnay], [3, undefined]);
  // tek aktif is kurali toplu iste de gecerli
  const r = await K.olustur(istek(), { anahtarlar: [CRM] }).catch((e) => e);
  assert.equal(r.code, 'aktif_is');
});
