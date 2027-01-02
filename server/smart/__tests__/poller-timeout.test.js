// server/smart/__tests__/poller-timeout.test.js — Smart onay zaman asimi icin GUVENLIK
// regresyon testleri (DB / gercek Smart API gerektirmez).
//
// KRITIK DAVRANIS: suresi dolmus bir talep, Smart o anda "Tamamlandi" donse BILE
// otomasyonu (AWX job'i) TETIKLEMEMELIDIR. Bu, kullanicinin acik talebidir
// ("15 dakika icinde onaylanmazsa ... otomasyon asla tetiklenmesin") ve poller'daki
// kontrol SIRASINA baglidir - sure kontrolu launch blogundan ONCE gelmek zorunda.
// Sira yanlislikla degistirilirse bu test kirilir.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const Module = require('node:module');
const { sirAyari } = require('../../__tests__/fixtures/sahte-sir.cjs');

function withEnv(vars, fn) {
  const saved = {};
  for (const k of Object.keys(vars)) {
    saved[k] = process.env[k];
  }
  Object.assign(process.env, vars);
  const restore = () => {
    for (const k of Object.keys(vars)) {
      if (saved[k] === undefined) {
        delete process.env[k];
      } else {
        process.env[k] = saved[k];
      }
    }
  };
  let result;
  try {
    result = fn();
  } catch (err) {
    restore();
    throw err;
  }
  if (result && typeof result.then === 'function') {
    return result.finally(restore);
  }
  restore();
  return result;
}

// poller.cjs'in require ettigi store/client'i, gercek modulleri diske dokunmadan
// degistirmek icin require cache'ine sahte modul yerlestirilir.
function loadPollerWith({ tickets, statusFor, claimResult }) {
  const storePath = require.resolve('../store.cjs');
  const clientPath = require.resolve('../client.cjs');
  const configPath = require.resolve('../config.cjs');
  const pollerPath = require.resolve('../poller.cjs');
  const savedStore = require.cache[storePath];
  const savedClient = require.cache[clientPath];
  const savedPoller = require.cache[pollerPath];

  const marks = [];
  const claims = [];
  const fakeStore = {
    listPending: async () => tickets,
    // CLAIM DESENI (2026-08-28): poller artik AWX'i tetiklemeden ONCE bileti
    // PENDING -> LAUNCHING yapip sahipleniyor. Sahte store bunu taklit eder;
    // `claimResult` veren testler "iptal edilmis bilet" senaryosunu kurabilir.
    claimForLaunch: async (id) => {
      claims.push(id);
      const r = typeof claimResult === 'function' ? claimResult(id) : claimResult;
      return r === undefined ? { id } : r;
    },
    markState: async (id, patch) => {
      marks.push({ id, ...patch });
      return true;
    }
  };
  const fakeClient = { checkTicketStatus: async (extId) => statusFor(extId) };

  require.cache[storePath] = new Module(storePath, null);
  require.cache[storePath].exports = fakeStore;
  require.cache[storePath].loaded = true;
  require.cache[clientPath] = new Module(clientPath, null);
  require.cache[clientPath].exports = fakeClient;
  require.cache[clientPath].loaded = true;
  delete require.cache[pollerPath];
  delete require.cache[configPath]; // env degisikligi taze okunsun

  const poller = require('../poller.cjs');
  const restore = () => {
    if (savedStore) {
      require.cache[storePath] = savedStore;
    } else {
      delete require.cache[storePath];
    }
    if (savedClient) {
      require.cache[clientPath] = savedClient;
    } else {
      delete require.cache[clientPath];
    }
    if (savedPoller) {
      require.cache[pollerPath] = savedPoller;
    } else {
      delete require.cache[pollerPath];
    }
    delete require.cache[configPath];
  };
  return { poller, marks, claims, restore };
}

const SMART_ENV = {
  SMART_API_URL: 'https://smart.example', // isConfigured() true olsun
  SMART_API_USERNAME: 'u',
  ...sirAyari('SMART_API_PASSWORD')
};

function ticketAgedMinutes(min) {
  return {
    id: 1,
    externalTicketId: '999',
    createdAt: new Date(Date.now() - min * 60000).toISOString(),
    smartStateName: 'Onay Bekliyor'
  };
}

// 2026-09-24 (kullanici): sure siniri KALKTI. Onay akisi birden fazla kisiden gecebiliyor,
// kullanici sayfayi kapatip sonra onaylayabiliyor; 15 dakikalik sinir talebi sessizce iptal
// ediyordu. Varsayilan artik SINIRSIZ; OCO'dan dogan (production) talepte sinir kesinti
// penceresinin SONUDUR.
test('varsayilan SINIRSIZ (null) - sure siniri yok', () => {
  withEnv({ ...SMART_ENV, SMART_TICKET_TIMEOUT_MINUTES: undefined }, () => {
    delete require.cache[require.resolve('../config.cjs')];
    const { getConfig } = require('../config.cjs');
    assert.strictEqual(getConfig().ticketTimeoutMinutes, null);
  });
});

test('bayat DB degeri kod varsayilanini EZEMEZ: anahtar env-overrides allowlistinde DEGIL', () => {
  const src = require('node:fs').readFileSync(
    require('node:path').join(__dirname, '..', '..', 'db', 'env-overrides.cjs'),
    'utf8'
  );
  assert.ok(
    !src.includes('SMART_TICKET_TIMEOUT_MINUTES'),
    'anahtar allowlistte kalirsa Admin > Sistem uzerinden yazilmis eski bir 15 degeri sinirsizligi sessizce geri alir'
  );
});

test('bayat SMART_TICKET_TIMEOUT_HOURS degeri ARTIK OKUNMUYOR (sinirsiz korunur)', () => {
  withEnv(
    { ...SMART_ENV, SMART_TICKET_TIMEOUT_HOURS: '24', SMART_TICKET_TIMEOUT_MINUTES: undefined },
    () => {
      delete require.cache[require.resolve('../config.cjs')];
      const { getConfig } = require('../config.cjs');
      assert.strictEqual(getConfig().ticketTimeoutMinutes, null);
    }
  );
});

test('16 dakikalik talep TIMEOUT olur ve otomasyon TETIKLENMEZ (Smart "Tamamlandi" dese bile)', async () => {
  await withEnv({ ...SMART_ENV, SMART_TICKET_TIMEOUT_MINUTES: '15' }, async () => {
    let launched = 0;
    const { poller, marks, restore } = loadPollerWith({
      tickets: [ticketAgedMinutes(16)],
      // Smart onaylamis olsa BILE launch olmamali - kritik senaryo.
      statusFor: () => ({
        completed: true,
        rejected: false,
        stateName: 'Tamamlandı',
        statusCode: '1000'
      })
    });
    try {
      poller.startPoller(async () => {
        launched++;
        return { jobId: 123 };
      });
      await poller.tick();
      assert.strictEqual(launched, 0, 'suresi dolmus talep otomasyonu TETIKLEMEMELI');
      assert.strictEqual(marks.length, 1);
      assert.strictEqual(marks[0].status, 'TIMEOUT');
      assert.strictEqual(marks[0].resolved, true);
      assert.match(marks[0].errorMessage, /15 dakika/);
    } finally {
      poller.stopPoller();
      restore();
    }
  });
});

test('14 dakikalik ONAYLI talep normal sekilde tetiklenir (timeout erken calismamali)', async () => {
  await withEnv({ ...SMART_ENV, SMART_TICKET_TIMEOUT_MINUTES: '15' }, async () => {
    let launched = 0;
    const { poller, marks, restore } = loadPollerWith({
      tickets: [ticketAgedMinutes(14)],
      statusFor: () => ({
        completed: true,
        rejected: false,
        stateName: 'Tamamlandı',
        statusCode: '1000'
      })
    });
    try {
      poller.startPoller(async () => {
        launched++;
        return { jobId: 77 };
      });
      await poller.tick();
      assert.strictEqual(launched, 1, 'suresi DOLMAMIS onayli talep tetiklenmeli');
      assert.strictEqual(marks[0].status, 'LAUNCHED');
      assert.strictEqual(marks[0].awxJobId, 77);
    } finally {
      poller.stopPoller();
      restore();
    }
  });
});

test('gecersiz/sifir SMART_TICKET_TIMEOUT_MINUTES sinirsiza duser (yarim yamalak deger kisa sinir kurmasin)', () => {
  for (const bad of ['0', '-5', 'abc', '']) {
    withEnv({ ...SMART_ENV, SMART_TICKET_TIMEOUT_MINUTES: bad }, () => {
      delete require.cache[require.resolve('../config.cjs')];
      const { getConfig } = require('../config.cjs');
      assert.strictEqual(
        getConfig().ticketTimeoutMinutes,
        null,
        `deger "${bad}" icin sinirsiz beklendi`
      );
    });
  }
});

// PRODUCTION (OCO) TALEBI: sinir kesinti penceresinin SONU. Pencere acikken talep
// TIMEOUT olmaz - onay akisi saatler surse bile; pencere kapaninca is tetiklenmez.
test('OCO talebi: pencere KAPANMADAN timeout olmaz, KAPANINCA tetiklenmez', async () => {
  await withEnv({ ...SMART_ENV, SMART_TICKET_TIMEOUT_MINUTES: undefined }, async () => {
    const acik = ticketAgedMinutes(600); // 10 saattir bekliyor
    acik.pendingLaunch = { ocoWindowEndIso: new Date(Date.now() + 3600 * 1000).toISOString() };
    let launched = 0;
    let r = loadPollerWith({
      tickets: [acik],
      statusFor: () => ({
        completed: true,
        rejected: false,
        stateName: 'Tamamlandı',
        statusCode: '1000'
      })
    });
    try {
      r.poller.startPoller(async () => {
        launched++;
        return { jobId: 1 };
      });
      await r.poller.tick();
      assert.strictEqual(launched, 1, 'pencere acikken 10 saatlik talep hala tetiklenebilmeli');
      assert.ok(
        !r.marks.some((m) => m.status === 'TIMEOUT'),
        'pencere acikken TIMEOUT yazilmamali'
      );
    } finally {
      r.poller.stopPoller();
      r.restore();
    }

    const kapali = ticketAgedMinutes(600);
    kapali.pendingLaunch = { ocoWindowEndIso: new Date(Date.now() - 60 * 1000).toISOString() };
    launched = 0;
    r = loadPollerWith({
      tickets: [kapali],
      statusFor: () => ({
        completed: true,
        rejected: false,
        stateName: 'Tamamlandı',
        statusCode: '1000'
      })
    });
    try {
      r.poller.startPoller(async () => {
        launched++;
        return { jobId: 2 };
      });
      await r.poller.tick();
      assert.strictEqual(launched, 0, 'pencere kapandiktan sonra is TETIKLENMEMELI');
      assert.strictEqual(r.marks[0].status, 'TIMEOUT');
      assert.match(r.marks[0].errorMessage, /pencere/i);
    } finally {
      r.poller.stopPoller();
      r.restore();
    }
  });
});

test('onayi gelmis ama baslatilamamis talebin zaman asimi metni onay yok DEMEZ', async () => {
  await withEnv({ ...SMART_ENV, SMART_TICKET_TIMEOUT_MINUTES: '15' }, async () => {
    const onayli = (ek) => ({
      ...ticketAgedMinutes(16),
      approvedAt: new Date().toISOString(),
      errorMessage: 'Onay alındı, iş henüz başlatılamadı; yeniden denenecek: AWX yok',
      ...ek
    });
    for (const [talep, sure] of [
      [onayli(), 'süre dolana'],
      [
        onayli({ pendingLaunch: { ocoWindowEndIso: new Date(Date.now() - 60_000).toISOString() } }),
        'kesinti penceresi kapanana'
      ]
    ]) {
      const { poller, marks, restore } = loadPollerWith({
        tickets: [talep],
        statusFor: () => ({ completed: true, rejected: false, stateName: 'Tamamlandı' })
      });
      try {
        poller.startPoller(async () => assert.fail('suresi dolan talep baslatilmaz'));
        await poller.tick();
        assert.equal(marks[0].status, 'TIMEOUT');
        assert.equal(
          marks[0].errorMessage,
          `Smart onayı alınmıştı ancak iş ${sure} kadar başlatılamadı; iş tetiklenmedi. Yeni talep açın. Son hata: AWX yok`
        );
      } finally {
        poller.stopPoller();
        restore();
      }
    }
  });
});

// ZAMANLAMASI IPTAL EDILEN IS BASLAMAZ (2026-12-23): Admin zamanlamayi iptal ettiyse, talebi acik kalmis
// olsa bile sonradan gelen onay isi baslatmaz. Kayit okunamazsa bu tur beklenir, sonraki turda yeniden bakilir.
test('zamanlama kaydi iptal edilmis talep onaylansa da baslatilmaz; kayit okunamazsa bu tur beklenir', async (t) => {
  const ocoStore = require('../../oco/store.cjs');
  t.mock.method(console, 'warn', () => {});
  t.mock.method(console, 'log', () => {});
  t.mock.method(ocoStore, 'markApprovedLaunched', async () => true);
  const oku = t.mock.method(ocoStore, 'get', async () => null);
  await withEnv({ ...SMART_ENV, SMART_TICKET_TIMEOUT_MINUTES: undefined }, async () => {
    const dene = async (kayit) => {
      oku.mock.mockImplementation(async (id) => {
        assert.strictEqual(id, 5);
        if (kayit instanceof Error) {
          throw kayit;
        }
        return kayit;
      });
      const talep = { ...ticketAgedMinutes(5), pendingLaunch: { ocoRecordId: 5 } };
      const { poller, marks, claims, restore } = loadPollerWith({
        tickets: [talep],
        statusFor: () => ({ completed: true, rejected: false, stateName: 'Tamamlandı' })
      });
      let launched = 0;
      try {
        poller.startPoller(async () => {
          launched++;
          return { jobId: 9 };
        });
        await poller.tick();
      } finally {
        poller.stopPoller();
        restore();
      }
      return { launched, marks, claims };
    };

    const iptal = await dene({ status: 'CANCELLED' });
    assert.strictEqual(iptal.launched, 0, 'iptal edilen zamanlama onayla yeniden basladi');
    assert.strictEqual(iptal.claims.length, 0);
    assert.deepStrictEqual(
      iptal.marks.map((m) => [m.status, m.resolved, m.expected]),
      [['CANCELLED', true, 'PENDING']]
    );

    const okunamadi = await dene(new Error('DB yok'));
    assert.strictEqual(okunamadi.launched, 0, 'kayit okunamadan is basladi');
    assert.strictEqual(okunamadi.marks.length, 0, 'okunamayan kayit talebi kapatti');

    for (const acik of [{ status: 'PENDING_APPROVAL' }, null]) {
      assert.strictEqual((await dene(acik)).launched, 1, JSON.stringify(acik));
    }
  });
});

// Onay pencereden once gelirse is AWX'e zamanlanir; numara talep satirinda da durur (kayda yazim duserse tek iz odur).
test('onay sonrasi zamanlanan talep SCHEDULED kapanir ve AWX zamanlama numarasini tasir', async (t) => {
  t.mock.method(console, 'log', () => {});
  await withEnv({ ...SMART_ENV, SMART_TICKET_TIMEOUT_MINUTES: undefined }, async () => {
    for (const [awxScheduleId, metin] of [
      [55, 'Onay alındı; iş 01.12 22:00 zamanlandı (AWX schedule #55).'],
      [null, 'Onay alındı; iş 01.12 22:00 zamanlandı.']
    ]) {
      const { poller, marks, restore } = loadPollerWith({
        tickets: [ticketAgedMinutes(5)],
        statusFor: () => ({ completed: true, rejected: false, stateName: 'Tamamlandı' })
      });
      try {
        poller.startPoller(async () => ({
          jobId: null,
          scheduled: true,
          runAtText: '01.12 22:00',
          awxScheduleId
        }));
        await poller.tick();
        assert.deepStrictEqual(
          marks.map((m) => [m.status, m.errorMessage, m.expected]),
          [['SCHEDULED', metin, 'LAUNCHING']]
        );
      } finally {
        poller.stopPoller();
        restore();
      }
    }
  });
});

test('sinirsizda bekleyen talep (30 gun) TIMEOUT OLMAZ', async () => {
  await withEnv({ ...SMART_ENV, SMART_TICKET_TIMEOUT_MINUTES: undefined }, async () => {
    let launched = 0;
    const { poller, marks, restore } = loadPollerWith({
      tickets: [ticketAgedMinutes(60 * 24 * 30)],
      statusFor: () => ({
        completed: false,
        rejected: false,
        stateName: 'Onay Bekliyor',
        statusCode: null
      })
    });
    try {
      poller.startPoller(async () => {
        launched++;
        return { jobId: 3 };
      });
      await poller.tick();
      assert.strictEqual(launched, 0, 'onaylanmadan tetiklenmemeli');
      assert.ok(!marks.some((m) => m.status === 'TIMEOUT'), 'sure sinirsizken TIMEOUT yazilmamali');
    } finally {
      poller.stopPoller();
      restore();
    }
  });
});
