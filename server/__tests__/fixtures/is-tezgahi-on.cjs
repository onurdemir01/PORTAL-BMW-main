// server/__tests__/fixtures/is-tezgahi-on.cjs — is-baslatma-kapisi.test.js'in alt surecine `node -r` ile yuklenir
// (gorunurluk-on.cjs'ten sonra).
//
// Is baslatma yollari veritabanina ihtiyac duyar. Bu dosya yalniz DEPO katmanini bellekte tutar; kapilar, talep
// yoklayicisi ve AWX istemcisi uretimdeki kodun kendisidir. Baslangic verisi TEZGAH_DOSYA'dan, sonraki degisiklik
// ust surecten mesajla gelir: { ayar: {...} } durumu birlestirir, { talep: id, alanlar } bir talebi degistirir.
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const S = (y) => require(path.join(__dirname, '..', '..', y));
const durum = JSON.parse(fs.readFileSync(process.env.TEZGAH_DOSYA, 'utf8'));

const db = S('db/index.cjs');
const asilSorgu = db.query;
const TABLOLAR = [
  [/FROM ansible_ss_items\b/, () => durum.servisler],
  [
    /FROM ansible_ss_customizations\b/,
    () => {
      if (durum.ayarKapali) {
        throw new Error('sahte: servis ayarlari okunamadi');
      }
      return durum.ayarlar;
    }
  ],
  [/FROM ansible_ss_migrations\b/, () => []],
  [
    /FROM user_role_overrides\b/,
    (p) => (durum.roller || []).filter((r) => !p?.length || r.username === p[0])
  ],
  [
    /FROM ansible_playbook_registry WHERE key_name/,
    ([ad]) =>
      durum.herPlaybook
        ? [
            {
              id: 1,
              key_name: ad,
              awx_template_id: durum.herPlaybook,
              awx_server_id: 1,
              enabled: 1
            }
          ]
        : (durum.playbooklar || []).filter((r) => r.key_name === ad)
  ],
  [
    /FROM logx_v2_restrictions r/,
    (p) => (durum.kisitlar || []).filter((r) => p?.includes(r.anahtar))
  ],
  [/FROM ansible_job_history/, () => durum.gecmis || []],
  [/FROM portal_config_blobs/, () => durum.bloblar || []],
  [/FROM portal_user_preferences\b/, () => []],
  [/FROM portal_users\b/, () => []]
];
db.query = async (sql, params, ...gerisi) => {
  if (durum.dbKapali) {
    throw new Error('sahte: veritabani kapali');
  }
  if (/^\s*UPDATE ansible_ss_items\b/.test(sql)) {
    const [enabled, access_mode, access_groups, id] = params;
    const satir = durum.servisler.find((r) => r.id === id);
    Object.assign(satir, { enabled, access_mode, access_groups });
    return { rows: [], rowCount: 1 };
  }
  const tablo = TABLOLAR.find(([re]) => re.test(sql));
  if (!tablo) {
    return asilSorgu(sql, params, ...gerisi);
  }
  const rows = tablo[1](params);
  return { rows, rowCount: rows.length };
};

// Envanter: host -> ortam.
const envanter = S('inventory/mssql.cjs');
envanter.query = async () => {
  if (durum.envanterKapali) {
    throw new Error('sahte: envanter kapali');
  }
  return { recordset: durum.envanter };
};
envanter.getPool = async () => ({
  request() {
    const girdi = {};
    return {
      input(ad, deger) {
        girdi[ad] = deger;
        return this;
      },
      query: async () => ({
        recordset: (durum.uygulamalar || []).filter((r) => r.app === girdi.app)
      })
    };
  }
});

/** Bellekte depo: satirlar + kosullu durum gecisi (gercek deponun WHERE status = ... kurali). */
function depo(modul, islevler) {
  const satirlar = new Map();
  let no = 0;
  const kopya = (r) => (r ? structuredClone(r) : null);
  const ac = (alanlar) => {
    no += 1;
    const r = {
      id: no,
      status: 'PENDING',
      createdAt: new Date().toISOString(),
      ...JSON.parse(JSON.stringify(alanlar))
    };
    satirlar.set(no, r);
    return kopya(r);
  };
  const gec = (id, beklenen, alanlar) => {
    const r = satirlar.get(Number(id));
    if (!r || (beklenen && ![beklenen].flat().includes(r.status))) {
      return null;
    }
    Object.assign(r, alanlar);
    return kopya(r);
  };
  Object.assign(S(modul), islevler({ satirlar, ac, gec, kopya }));
  return { satirlar, ac, gec };
}

// Acilista okunamayan liste 30 sn yerine hemen yeniden okunur.
const awxToken = S('ansible/awx-sunucu-token.cjs');
const { basaranaKadar } = awxToken;
awxToken.basaranaKadar = (yukle) => basaranaKadar(yukle, durum.ayarKapali ? 100 : undefined);

const talepler = depo('smart/store.cjs', ({ satirlar, ac, gec, kopya }) => ({
  createTicket: async (t) => ac(t),
  getTicket: async (id) => kopya(satirlar.get(Number(id))),
  listPending: async () => [...satirlar.values()].filter((r) => r.status === 'PENDING').map(kopya),
  claimForLaunch: async (id) => gec(id, 'PENDING', { status: 'LAUNCHING' }),
  cancelTicket: async (id, kim, admin, _not, _yapan, beklenen = 'PENDING') =>
    admin || satirlar.get(Number(id))?.username === kim
      ? gec(id, beklenen, { status: 'CANCELLED' })
      : null,
  markApproved: async () => true,
  markState: async (id, { status, awxJobId, errorMessage, expected }) =>
    !!gec(id, expected, { status, awxJobId, errorMessage }),
  findByOcoRecordIds: async () => new Map()
}));
// Portal kapaliyken bekleyen talepler.
(durum.talepler || []).forEach((r) => talepler.ac(r));

const zamanlar = depo('oco/store.cjs', ({ satirlar, ac, gec, kopya }) => ({
  create: async (r) => ac({ ...r, status: 'SCHEDULED' }),
  createAwxScheduled: async (r) => ac({ ...r, status: 'AWX_SCHEDULED' }),
  get: async (id) => kopya(satirlar.get(Number(id))),
  listScheduled: async () =>
    [...satirlar.values()].filter((r) => r.status === 'SCHEDULED').map(kopya),
  listPendingApproval: async () => [],
  claimForLaunch: async (id) => gec(id, 'SCHEDULED', { status: 'LAUNCHING' }),
  markLaunched: async (id, awxJobId) => !!gec(id, 'LAUNCHING', { status: 'LAUNCHED', awxJobId }),
  markPendingApproval: async (id) => !!gec(id, 'LAUNCHING', { status: 'PENDING_APPROVAL' }),
  markPendingApprovalAtRequest: async (id) =>
    !!gec(id, 'SCHEDULED', { status: 'PENDING_APPROVAL' }),
  markAwxScheduledAfterApproval: async (id) =>
    !!gec(id, 'PENDING_APPROVAL', { status: 'AWX_SCHEDULED' }),
  markApprovedLaunched: async (id) => !!gec(id, 'PENDING_APPROVAL', { status: 'LAUNCHED' }),
  markApprovalResolved: async (id, { status, message }) =>
    !!gec(id, 'PENDING_APPROVAL', { status, errorMessage: message }),
  markDeneme: async (id, status, m) => !!gec(id, 'LAUNCHING', { status, errorMessage: m }),
  markFailed: async (id, m) => !!gec(id, null, { status: 'FAILED', errorMessage: m }),
  markExpired: async (id) => !!gec(id, null, { status: 'EXPIRED' })
}));

// Dizin: kayitlar bellekte; `sifre` alani girisi, `dizinKapali` ulasilamamayi taklit eder.
if (durum.dizin) {
  const { ldaptsKayitlari } = require('./ldapts-kaydi.cjs');
  require('ldapts').Client = class {
    async bind(dn, sifre) {
      if (durum.dizinKapali) {
        throw Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' });
      }
      const kisi = durum.dizin.find((k) => k.dn === dn);
      if (dn !== process.env.LDAP_BIND_DN && (!kisi || kisi.sifre !== sifre)) {
        throw new Error('AcceptSecurityContext error, data 52e, v4563');
      }
    }
    async search(_taban, { filter, attributes }) {
      const kosullar = [...filter.matchAll(/\((\w+)=([^()]*)\)/g)];
      const uyan = durum.dizin.filter((k) =>
        kosullar.some(([, ad, deger]) => String(k[ad]).toLowerCase() === deger.toLowerCase())
      );
      return { searchEntries: ldaptsKayitlari(uyan, attributes) };
    }
    async unbind() {}
  };
}

process.on('message', (m) => {
  if (m.ayar) {
    Object.assign(durum, m.ayar);
    // Dizin sonucu 5 dakika saklanir; degisiklik hemen gorulsun.
    (durum.dizin || []).forEach((k) => S('auth/dizin-tazeleme.cjs').unut(k.sAMAccountName));
  }
  if (m.talep) {
    talepler.gec(m.talep, null, m.alanlar);
  }
  process.send({
    tamam: m.no,
    talepler: [...talepler.satirlar.values()],
    zamanlar: [...zamanlar.satirlar.values()]
  });
});
module.exports = { durum };
