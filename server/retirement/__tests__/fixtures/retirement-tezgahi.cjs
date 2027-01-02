// server/retirement/__tests__/fixtures/retirement-tezgahi.cjs - gercek router + gercek zamanlayici; SQL CALISIR.
//
// Oteki testlerin sahte db'si her UPDATE'e "1 satir yazildi" der: WHERE kosulundaki bir yanlis orada gorunmez.
// Burada sorgular node:sqlite uzerinde kosar (tablolar mssql-setup.cjs'in kendi tanimindan kurulur), saat ileri
// alinir (bekleme gun gun yasanir) ve AWX sahtedir: her is hemen biter, acilan isler sayilir.
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { mock } = require('node:test');
const { DatabaseSync } = require('node:sqlite');

const SERVER = path.join(__dirname, '..', '..', '..');
const GUN_MS = 86400000;
const SABLON = {
  app_retirement_stop: 11,
  app_retirement_delete: 12,
  app_retirement_rollback: 13,
  server_hub_fix: 14
};
const ANAHTAR = new Map(Object.entries(SABLON).map(([k, v]) => [v, k]));

// ── Veritabani ──────────────────────────────────────────────────────────────────────
const SEMA = fs.readFileSync(path.join(SERVER, 'db', 'mssql-setup.cjs'), 'utf8');
const TABLOLAR = [
  'retirement_records',
  'retirement_targets',
  'retirement_events',
  'ansible_job_history',
  'portal_config_blobs'
];
function tabloSql(ad) {
  const bas = SEMA.indexOf(`CREATE TABLE ${ad} (`);
  const tablo = SEMA.slice(bas, SEMA.indexOf('`', bas));
  // Kurulumdaki gibi: sonradan eklenen sutun yalniz tabloda yoksa eklenir.
  const ek = [...SEMA.matchAll(new RegExp(`ALTER TABLE ${ad} ADD (\\w+) [^\`]+`, 'g'))]
    .filter((m) => !new RegExp(`^\\s*${m[1]}\\s`, 'm').test(tablo))
    .map((m) => m[0]);
  return [tablo, ...ek].map((s) =>
    s
      .replaceAll(/INT IDENTITY\(1,\s*1\)/g, 'INTEGER')
      .replaceAll('NVARCHAR(MAX)', 'TEXT')
      .replaceAll(/(?:GETUTCDATE|SYSUTCDATETIME)\(\)/g, '(SIMDI())')
  );
}
const SEMA_SQL = TABLOLAR.flatMap(tabloSql);
const sutunlar = (tip) =>
  new Set(
    SEMA_SQL.flatMap((s) =>
      [...s.matchAll(new RegExp(`(\\w+)\\s+${tip}\\b`, 'g'))].map((m) => m[1])
    )
  );
const ZAMAN = sutunlar('DATETIME2');
const TARIH = sutunlar('DATE');

// T-SQL -> SQLite: yalniz bu modulun kullandigi kaliplar.
function cevir(sql) {
  const ust = /^\s*SELECT TOP (\d+) /.exec(sql);
  const s = sql
    .replaceAll('WITH (UPDLOCK, HOLDLOCK)', '')
    .replaceAll(/GETUTCDATE\(\)|SYSUTCDATETIME\(\)/g, 'SIMDI()')
    .replaceAll('dbo.', '');
  return ust ? `${s.replace(/SELECT TOP \d+ /, 'SELECT ')} LIMIT ${ust[1]}` : s;
}
const yaz = (v) => {
  if (v instanceof Date) {
    return v.toISOString();
  }
  return typeof v === 'boolean' ? Number(v) : (v ?? null);
};
// Surucu DATE ve DATETIME2 alanini Date dondurur; takma ad (hedef_delete_now_at) alanin adiyla biter.
const oku = (satir) =>
  Object.fromEntries(
    Object.entries(satir).map(([k, v]) => {
      const biter = (kume) => [...kume].some((c) => k === c || k.endsWith(`_${c}`));
      if (v === null) {
        return [k, v];
      }
      if (biter(TARIH)) {
        return [k, new Date(`${String(v).slice(0, 10)}T00:00:00Z`)];
      }
      return [k, biter(ZAMAN) ? new Date(v) : v];
    })
  );

function dbKur() {
  const ham = new DatabaseSync(':memory:');
  ham.function('SIMDI', () => new Date().toISOString());
  for (const s of SEMA_SQL) {
    ham.exec(s);
  }
  const db = { ham, dusur: null };
  const query = async (sql, params = []) => {
    if (db.dusur?.(sql, params)) {
      throw new Error('veritabani yanit vermedi');
    }
    const degerler = [];
    const metin = cevir(sql).replaceAll(/\$(\d+)/g, (_, n) => {
      degerler.push(yaz(params[Number(n) - 1]));
      return '?';
    });
    if (/^\s*SELECT/i.test(metin)) {
      const rows = ham
        .prepare(metin)
        .all(...degerler)
        .map(oku);
      return { rows, rowCount: rows.length };
    }
    return { rows: [], rowCount: Number(ham.prepare(metin).run(...degerler).changes) };
  };
  // Tek baglanti: islemler sirayla kosar; hata verilirse yazdiklari geri alinir.
  let sira = Promise.resolve();
  const transaction = (work) => {
    const islem = sira.then(async () => {
      ham.exec('BEGIN');
      try {
        const s = await work({ query });
        ham.exec('COMMIT');
        return s;
      } catch (e) {
        ham.exec('ROLLBACK');
        throw e;
      }
    });
    sira = islem.catch(() => {});
    return islem;
  };
  const ekle = (tablo, satir) => {
    const k = Object.keys(satir);
    ham
      .prepare(`INSERT INTO ${tablo} (${k.join(', ')}) VALUES (${k.map(() => '?').join(', ')})`)
      .run(...Object.values(satir).map(yaz));
  };
  return Object.assign(db, { query, transaction, ekle });
}

// ── AWX: is hemen biter; sonuc satirinin bicimi playbook'unkiyle aynidir ─────────────
// Onay kimligi ise ozeldir (stop-sonuc.cjs ONAY_ONEKI): STOP'un izin listesi silmeye gecmez.
const ONAY = { app_retirement_delete: 'onay:sil:', app_retirement_rollback: 'onay:geri-al:' };
function sonuc({ anahtar, ev }, kod) {
  const satir = (k) => [ev.target_host, ev.application || ev.server_name, k, 'tamam'].join('\t');
  const ortak = {
    plan_only: !!ev.plan_only,
    line: satir(ev.plan_only ? 'PLAN' : kod),
    onkontrol: ['ONKONTROL\tdosya\tpaket.old'],
    izinler: [`${ONAY[anahtar] || 'onay:'}${ev.application}|JBoss7|ctl`, 'islem:1']
  };
  return { [`${anahtar}_result`]: ortak };
}
function awxKur(smartNo, hedefler) {
  const isler = [];
  // Hedeflerin kurulurken bitmis STOP on kontrolu (last_job_id: 50).
  const onKontrol = {
    id: 50,
    anahtar: 'app_retirement_stop',
    ev: {
      plan_only: true,
      smart_no: smartNo,
      rt_hedefler: hedefler.map((h) => ({
        host: h.host,
        application: h.app_name,
        jboss_gen: '7',
        app_path: ''
      }))
    }
  };
  const awx = {
    isler,
    /** Baslatma: 'kesin' is acilmaz; 'yanitsiz' is acilir ama yanit gelmez; 'acilmadi' yanit da is de yok. */
    baslatma: () => null,
    /** Isin sonuc kodu (OK / FAIL / SKIP); null: is suruyor. */
    kod: () => 'OK',
    /** AWX'in is listesi yaniti (yeniden eskiye); test kisaltir, bozar ya da firlatir. */
    liste: (l) => l
  };
  awx.runner = {
    redactSecrets: (s) => s,
    getServerById: (id) => ({ id, name: 'awx' }),
    launchJobOnServer: async (_sunucu, sablon, ev) => {
      const is = {
        id: 100 + isler.length,
        anahtar: ANAHTAR.get(sablon),
        ev,
        acildi: new Date().toISOString()
      };
      const hata = awx.baslatma(is);
      if (!hata || hata === 'yanitsiz') {
        isler.push(is);
      }
      if (hata) {
        throw Object.assign(
          new Error('AWX yanit vermedi'),
          hata === 'kesin' ? { postOncesi: true } : { launchBelirsiz: true, status: 424 }
        );
      }
      return { jobId: is.id, status: 'pending' };
    },
    getJobStatusOnServer: async (_sunucu, id) => {
      const is = [onKontrol, ...isler].find((i) => i.id === Number(id));
      const kod = awx.kod(is);
      return {
        jobId: is.id,
        status: kod === null ? 'running' : 'successful',
        artifacts: kod === null ? {} : sonuc(is, kod),
        templateId: SABLON[is.anahtar],
        playbook: `${is.anahtar}.yml`,
        created: is.acildi,
        extraVarsHam: JSON.stringify(is.ev)
      };
    },
    getJobOutputOnServer: async () => ({ output: '' }),
    listTemplateJobsOnServer: async (_sunucu, sablon, { enAzId }) =>
      awx.liste(
        [onKontrol, ...isler]
          .filter((i) => SABLON[i.anahtar] === sablon && i.id >= enAzId)
          .map((i) => ({ id: i.id, status: 'successful', extraVarsHam: JSON.stringify(i.ev) }))
          .reverse()
      )
  };
  return awx;
}

// ── Tezgah ──────────────────────────────────────────────────────────────────────────
const sahte = (rel, exports) => {
  const f = path.join(SERVER, rel);
  require.cache[f] = { id: f, filename: f, loaded: true, exports };
};
const gec = (_req, _res, next) => next();

/**
 * `simdi`: sanal saat (ISO). `kayit` / `hedefler`: tablo satirlari (DB adlariyla); verilmeyen alan varsayilanda.
 * `oco`: [baslangic, bitis] (ISO) - OCO kaydindaki kesinti penceresi.
 */
function tezgahKur({ simdi, kayit = {}, hedefler = [], oco = [] }) {
  // poller.cjs db'yi dosya basinda baglar: her tezgah taze modul ister.
  for (const k of Object.keys(require.cache)) {
    if (k.startsWith(SERVER + path.sep) && !k.includes(`${path.sep}__tests__${path.sep}`)) {
      delete require.cache[k];
    }
  }
  const db = dbKur();
  const awx = awxKur(kayit.smart_no ?? 'S1', hedefler);
  mock.timers.enable({ apis: ['Date'], now: Date.parse(simdi) });
  sahte('db/index.cjs', { query: db.query, transaction: db.transaction });
  sahte('auth/index.cjs', { requireAuth: gec, requireAdmin: gec });
  sahte('auth/visibility.cjs', {
    requireVisible: () => gec,
    requireVisiblePrefix: () => gec,
    canSee: async () => true
  });
  sahte('audit/index.cjs', { auditPortal: () => {}, auditMutations: () => gec });
  sahte('ansible/playbook-registry.cjs', {
    getByKey: async (k) =>
      SABLON[k] ? { key: k, enabled: true, awxServerId: 0, awxTemplateId: SABLON[k] } : null,
    getEffectiveTemplateId: (r) => r?.awxTemplateId ?? null
  });
  sahte('ansible/template-preflight.cjs', {
    assertRegistryPlaybook: async () => {},
    assertTemplateAcceptsExtraVars: async () => {},
    BEKLENEN_PLAYBOOK: Object.fromEntries(Object.keys(SABLON).map((k) => [k, `${k}.yml`]))
  });
  sahte('ansible/runner.cjs', awx.runner);
  const [PlannedStartDate, PlannedEndDate] = oco.map((t) => `/Date(${Date.parse(t)})/`);
  sahte('oco/client.cjs', {
    getChangeOrder: async () => {
      // Dis servis: yaniti gelene kadar baska istekler ilerler.
      await new Promise((r) => setTimeout(r, 5));
      return {
        payload: {
          GetChangeOrderByWfInstanceIdResult: { Result: { PlannedStartDate, PlannedEndDate } }
        }
      };
    }
  });

  let router = null;
  require(path.join(SERVER, 'retirement', 'index.cjs')).initRetirement({
    use: (yol, r) => {
      if (yol === '/api/retirement') {
        router = r;
      }
    }
  });
  const poller = require(path.join(SERVER, 'retirement', 'poller.cjs'));
  db.ekle('retirement_records', {
    id: 1,
    app: 'CRM',
    smart_no: 'S1',
    requested_by: 'adm1',
    ...kayit
  });
  hedefler.forEach((h, i) =>
    db.ekle('retirement_targets', {
      id: i + 1,
      record_id: 1,
      jboss_gen: 7,
      web_json: '[]',
      last_job_id: 50,
      // Basarili bir STOP on kontrolu: onayli STOP yalniz bunun izin listesiyle kosar.
      stop_izin_json: JSON.stringify({ jobId: 50, at: simdi, izinler: ['onay:CRM|JBoss7|ctl'] }),
      ...h
    })
  );

  const ilerle = (ms) => mock.timers.setTime(Date.now() + ms);
  const tur = async (n = 1) => {
    for (let i = 0; i < n; i++) {
      ilerle(60000);
      await poller.tick();
    }
  };
  return {
    db,
    awx,
    poller,
    tur,
    /** Sanal saati verilen ana getirir. */
    saat: (iso) => mock.timers.setTime(Date.parse(iso)),
    /** Her gece 23:10 ve 23:20'de (TR) birer tur: on kontrol + silme. */
    geceler: async (n) => {
      for (let i = 0; i < n; i++) {
        const gece = new Date(Date.now()).toISOString().slice(0, 10);
        mock.timers.setTime(Date.parse(`${gece}T20:10:00Z`));
        await tur(4);
        ilerle(GUN_MS / 2);
      }
    },
    hedef: (id) =>
      oku(db.ham.prepare('SELECT * FROM retirement_targets WHERE id = ?').get(Number(id))),
    /** On kontroller dahil acilan is sayisi. */
    tumIsler: (anahtar) => awx.isler.filter((i) => i.anahtar === anahtar).length,
    /** Acilan gercek (plan olmayan) isler: hedef sunucu adlari. */
    isler: (anahtar) =>
      awx.isler
        .filter((i) => i.anahtar === anahtar && !i.ev.plan_only)
        .map((i) => i.ev.target_host),
    olaylar: () =>
      db.ham
        .prepare('SELECT text FROM retirement_events ORDER BY id')
        .all()
        .map((o) => o.text),
    istek: (method, url, body = {}) =>
      new Promise((resolve, reject) => {
        const res = {
          statusCode: 200,
          setHeader() {},
          getHeader() {},
          status(k) {
            this.statusCode = k;
            return this;
          },
          json(b) {
            resolve({ kod: this.statusCode, b });
          }
        };
        const req = { method, url, headers: {}, body, query: {} };
        req.session = { user: { username: 'adm1', role: 'Admin' } };
        router.handle(req, res, (e) => reject(e || new Error(`uc yok: ${method} ${url}`)));
      }),
    kapat: () => {
      poller.stopPoller();
      db.ham.close();
      mock.timers.reset();
    }
  };
}

module.exports = { tezgahKur };
