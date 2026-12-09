// server/server-hub/bulgu-kontrol.cjs - Bulgular sekmesi: "elle dogrulandi, burada bulgu yok" (2026-12-09).
//
// Kullanici: "Retirement Analizi sekmesinde bulguyu dogrulama var. Ayni sey Bulgular sekmesinde de olsun. Elle bu
// dogrulandi burada artik bulgu yok secenegi ciksin." Kararlar (2026-12-09):
//   - Dogrulanan bulgu hicbir sayacta / kartta / sunucu durumunda SAYILMAZ (seviye 'ok', Admin "sorun yok" ile ayni
//     anlam); Bulgular'da varsayilan gizli, "Elle dogrulananlar" suzgeciyle gorunur ve geri alinir.
//   - KANIT IMZALI (retire-kontrol.cjs deseni): isaret, bulgunun O ANKI imzasini tasir; veri degisince isaret
//     DUSER, bulgu yeniden sayilir ve "onceki elle kontrol: veri degisti" notu tasinir (eski dogrulama yeni
//     duruma sessizce uygulanmaz).
// DEPO: Portal DB server_hub_bulgu_kontrol (anahtar -> son karar) + server_hub_bulgu_kontrol_gecmisi (her isaretleme
// ve geri alma); karar + gecmis tek transaction. OKUNAMAZSA null: katman uygulanmaz, ekran soyler (okunamadi != yok).
// Anahtar ve imza assess.cjs (bulguAnahtarla / bulguImzasi); uclar yalniz GUNCEL degerlendirmedeki bulguyu yazar.
'use strict';

const db = () => require('../db/index.cjs');
const kirp = (s) => String(s ?? '').trim();
const SONUC = 'BULGU_YOK';
const GERI_AL = 'GERI_AL';
const ANAHTAR_MAX = 400;
const NOT_MIN = 5;
const NOT_MAX = 1000;
const GECMIS_VARSAYILAN = 50;
const GECMIS_UC = 100;
const GECMIS_TAVAN = 500;
const HTTP = Object.freeze({ GECERSIZ: 400, CATISMA: 409, BAGIMLILIK: 424, SUNUCU: 500 });
const IMZA_RE = /^[0-9a-f]{32}$/;

function hata(status, message) {
  return Object.assign(new Error(message), { status });
}

/** DB zamani -> ISO metin; yoksa null. */
function isoOf(d) {
  if (!d) {
    return null;
  }
  return new Date(d).toISOString();
}

/** @returns {Promise<Map<string, {sonuc: string, aciklama: string, imza: string, isaretleyen: string|null, zaman: string|null}>|null>} */
async function kontrolleriOku() {
  try {
    const { rows } = await db().query(
      `SELECT anahtar, sonuc, aciklama, imza, isaretleyen, isaretlendi FROM server_hub_bulgu_kontrol`
    );
    const out = new Map();
    for (const r of (rows || []).filter((x) => kirp(x.sonuc) === SONUC)) {
      out.set(kirp(r.anahtar), {
        sonuc: SONUC,
        aciklama: r.aciklama || '',
        imza: kirp(r.imza),
        isaretleyen: r.isaretleyen || null,
        zaman: isoOf(r.isaretlendi)
      });
    }
    return out;
  } catch (e) {
    console.warn('[ServerHub] bulgu elle kontrol kayitlari okunamadi:', e?.message || e);
    return null;
  }
}

/** Girdi dogrulamasi (yazimdan ONCE; gecersiz girdi veritabanina gitmez). */
function girdiDogrula({ anahtar, sonuc, aciklama, imza }) {
  if (!anahtar || anahtar.length > ANAHTAR_MAX) {
    throw hata(HTTP.GECERSIZ, 'Geçersiz bulgu anahtarı.');
  }
  if (sonuc !== SONUC && sonuc !== GERI_AL) {
    throw hata(HTTP.GECERSIZ, `Geçersiz sonuç: ${sonuc || '(boş)'} (BULGU_YOK / GERI_AL)`);
  }
  if (sonuc !== GERI_AL && aciklama.length < NOT_MIN) {
    throw hata(HTTP.GECERSIZ, 'Not zorunlu (en az 5 karakter): neye bakıldı, neden bulgu yok?');
  }
  if (!IMZA_RE.test(imza)) {
    throw hata(HTTP.GECERSIZ, 'Geçersiz kanıt imzası.');
  }
}

/** Karar tablosunun ifadesi: geri almada silme, isaretlemede kilitli upsert. */
function kararSql(sonuc) {
  if (sonuc === GERI_AL) {
    return `DELETE FROM server_hub_bulgu_kontrol WHERE anahtar = $1;`;
  }
  return `UPDATE server_hub_bulgu_kontrol WITH (UPDLOCK, HOLDLOCK)
           SET sonuc = $2, aciklama = $3, imza = $4, isaretleyen = $5, isaretlendi = SYSUTCDATETIME()
         WHERE anahtar = $1;
         IF @@ROWCOUNT = 0
           INSERT INTO server_hub_bulgu_kontrol (anahtar, sonuc, aciklama, imza, isaretleyen)
           VALUES ($1, $2, $3, $4, $5);`;
}

/**
 * Tek bulgunun kararini yazar; GERI_AL kaydi siler (gecmiste kalir). Bulgunun VAR oldugu ve imzanin GUNCEL
 * oldugu cagiran (mount) tarafindan dogrulanir; burada girdi ve yazim.
 */
async function kontrolYaz({ anahtar, sonuc, aciklama, imza, kim }) {
  const g = {
    anahtar: kirp(anahtar),
    sonuc: kirp(sonuc),
    aciklama: kirp(aciklama).slice(0, NOT_MAX),
    imza: kirp(imza)
  };
  girdiDogrula(g);
  const geriAl = g.sonuc === GERI_AL;
  await db().query(
    `SET XACT_ABORT ON;
     IF OBJECT_ID(N'server_hub_bulgu_kontrol', N'U') IS NULL OR OBJECT_ID(N'server_hub_bulgu_kontrol_gecmisi', N'U') IS NULL
       THROW 50001, N'Bulgu kontrol tablolari hazir degil.', 1;
     BEGIN TRAN;
     ${kararSql(g.sonuc)}
     INSERT INTO server_hub_bulgu_kontrol_gecmisi (anahtar, sonuc, aciklama, imza, isaretleyen)
     VALUES ($1, $2, $3, $4, $5);
     COMMIT;`,
    [g.anahtar, geriAl ? 'GERI_ALINDI' : g.sonuc, g.aciklama || null, g.imza, kim]
  );
  return { anahtar: g.anahtar, sonuc: geriAl ? null : g.sonuc };
}

/** Bir bulgunun (ya da tumunun) gecmisi, en yeni once. */
async function kontrolGecmisi(anahtar, n = GECMIS_VARSAYILAN) {
  const ust = Math.max(1, Math.min(GECMIS_TAVAN, Number(n) || GECMIS_VARSAYILAN));
  const secim = `SELECT TOP ${ust} anahtar, sonuc, aciklama, isaretleyen, zaman FROM server_hub_bulgu_kontrol_gecmisi`;
  const sorgu = anahtar
    ? db().query(`${secim} WHERE anahtar = $1 ORDER BY id DESC`, [kirp(anahtar)])
    : db().query(`${secim} ORDER BY id DESC`);
  const { rows } = await sorgu;
  return (rows || []).map((r) => ({
    anahtar: r.anahtar,
    sonuc: r.sonuc,
    aciklama: r.aciklama || '',
    isaretleyen: r.isaretleyen,
    zaman: isoOf(r.zaman)
  }));
}

/** Guncel degerlendirmede anahtari tasiyan bulgu (sunucu + bulgu) ya da null. */
function bulguBul(hosts, anahtar) {
  for (const h of hosts || []) {
    const f = (h.findings || []).find((x) => x.anahtar === anahtar);
    if (f) {
      return { h, f };
    }
  }
  return null;
}

const kimOf = (req) => req.session?.user?.username || 'bilinmiyor';

/** Yazim on kosullari: okunamadi (424), bulgu yok / kanit degisti (409). Gecerse { h, f }, degilse hata. */
function onKosul(a, govde) {
  if (a.elleKontrol?.okunamadi) {
    throw hata(
      HTTP.BAGIMLILIK,
      'Elle kontrol kayıtları okunamadı; şimdi yazılamaz. Biraz sonra yeniden deneyin.'
    );
  }
  const bulunan = bulguBul(a.hosts, kirp(govde.anahtar));
  if (!bulunan) {
    throw hata(
      HTTP.CATISMA,
      'Bu bulgu artık yok (son taramada değişti ya da kalktı). Listeyi yenileyin.'
    );
  }
  if (bulunan.f.imza !== kirp(govde.imza)) {
    throw Object.assign(
      hata(
        HTTP.CATISMA,
        'Bulgunun kanıtı siz bakarken değişti. Listeyi yenileyip yeniden kontrol edin.'
      ),
      { imza: bulunan.f.imza }
    );
  }
  return bulunan;
}

/**
 * PUT /bulgu-kontrol { anahtar, imza, sonuc: BULGU_YOK | GERI_AL, aciklama }  ve  GET /bulgu-kontrol/gecmis.
 * Router zaten yalniz Admin + gorunurluk kapisinin arkasinda (index.cjs).
 */
function mount(router, { getAssessment, onbellekSil, audit }) {
  router.put('/bulgu-kontrol', async (req, res) => {
    const b = req.body || {};
    try {
      const { h, f } = onKosul(await getAssessment(true), b);
      const r = await kontrolYaz({
        anahtar: f.anahtar,
        sonuc: b.sonuc,
        aciklama: b.aciklama,
        imza: f.imza,
        kim: kimOf(req)
      });
      audit(req, {
        op: 'bulgu_kontrol',
        anahtar: r.anahtar,
        sonuc: r.sonuc || 'GERI_ALINDI',
        host: h.host,
        code: f.code
      });
      onbellekSil();
      const yeni = bulguBul((await getAssessment(true)).hosts, r.anahtar);
      return res.json({ ok: true, bulgu: yeni?.f ?? null });
    } catch (err) {
      return res
        .status(err.status || HTTP.SUNUCU)
        .json({ ok: false, message: err.message, ...(err.imza && { imza: err.imza }) });
    }
  });

  router.get('/bulgu-kontrol/gecmis', async (req, res) => {
    const anahtar = kirp(req.query.anahtar).slice(0, ANAHTAR_MAX) || null;
    try {
      return res.json({ ok: true, gecmis: await kontrolGecmisi(anahtar, GECMIS_UC) });
    } catch (err) {
      // null = gecmis OKUNAMADI (bos liste ile ayni sey degil)
      return res.json({ ok: true, gecmis: null, message: err.message });
    }
  });
}

module.exports = { kontrolleriOku, kontrolYaz, kontrolGecmisi, mount, bulguBul, SONUC };
