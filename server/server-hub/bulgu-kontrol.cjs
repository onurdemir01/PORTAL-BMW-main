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
// Anahtar ve imza assess.cjs (bulguAnahtari / bulguImzasi); uclar yalniz GUNCEL degerlendirmedeki bulguyu yazar.
'use strict';

const db = () => require('../db/index.cjs');
const T = (s) => String(s == null ? '' : s).trim();
const SONUC = 'BULGU_YOK';
const ANAHTAR_MAX = 400;

function hata(status, message) {
  return Object.assign(new Error(message), { status });
}

/** @returns {Promise<Map<string, {sonuc: string, aciklama: string, imza: string, isaretleyen: string|null, zaman: string|null}>|null>} */
async function kontrolleriOku() {
  try {
    const { rows } = await db().query(
      `SELECT anahtar, sonuc, aciklama, imza, isaretleyen, isaretlendi FROM server_hub_bulgu_kontrol`
    );
    const out = new Map();
    for (const r of rows || []) {
      if (T(r.sonuc) !== SONUC) {
        continue;
      }
      out.set(T(r.anahtar), {
        sonuc: SONUC,
        aciklama: r.aciklama || '',
        imza: T(r.imza),
        isaretleyen: r.isaretleyen || null,
        zaman: r.isaretlendi ? new Date(r.isaretlendi).toISOString() : null
      });
    }
    return out;
  } catch (e) {
    console.warn('[ServerHub] bulgu elle kontrol kayitlari okunamadi:', e?.message || e);
    return null;
  }
}

/**
 * Tek bulgunun kararini yazar; GERI_AL kaydi siler (gecmiste kalir). Bulgunun VAR oldugu ve imzanin GUNCEL
 * oldugu cagiran (mount) tarafindan dogrulanir; burada girdi ve yazim.
 */
async function kontrolYaz({ anahtar, sonuc, aciklama, imza, kim }) {
  const a = T(anahtar);
  const s = T(sonuc);
  const not = T(aciklama).slice(0, 1000);
  if (!a || a.length > ANAHTAR_MAX) {
    throw hata(400, 'Geçersiz bulgu anahtarı.');
  }
  if (s !== SONUC && s !== 'GERI_AL') {
    throw hata(400, `Geçersiz sonuç: ${s || '(boş)'} (BULGU_YOK / GERI_AL)`);
  }
  if (s !== 'GERI_AL' && not.length < 5) {
    throw hata(400, 'Not zorunlu (en az 5 karakter): neye bakıldı, neden bulgu yok?');
  }
  if (!/^[0-9a-f]{32}$/.test(T(imza))) {
    throw hata(400, 'Geçersiz kanıt imzası.');
  }
  const sql =
    s === 'GERI_AL'
      ? `DELETE FROM server_hub_bulgu_kontrol WHERE anahtar = $1;`
      : `UPDATE server_hub_bulgu_kontrol WITH (UPDLOCK, HOLDLOCK)
           SET sonuc = $2, aciklama = $3, imza = $4, isaretleyen = $5, isaretlendi = SYSUTCDATETIME()
         WHERE anahtar = $1;
         IF @@ROWCOUNT = 0
           INSERT INTO server_hub_bulgu_kontrol (anahtar, sonuc, aciklama, imza, isaretleyen)
           VALUES ($1, $2, $3, $4, $5);`;
  await db().query(
    `SET XACT_ABORT ON;
     IF OBJECT_ID(N'server_hub_bulgu_kontrol', N'U') IS NULL OR OBJECT_ID(N'server_hub_bulgu_kontrol_gecmisi', N'U') IS NULL
       THROW 50001, N'Bulgu kontrol tablolari hazir degil.', 1;
     BEGIN TRAN;
     ${sql}
     INSERT INTO server_hub_bulgu_kontrol_gecmisi (anahtar, sonuc, aciklama, imza, isaretleyen)
     VALUES ($1, $2, $3, $4, $5);
     COMMIT;`,
    [a, s === 'GERI_AL' ? 'GERI_ALINDI' : s, not || null, T(imza), kim]
  );
  return { anahtar: a, sonuc: s === 'GERI_AL' ? null : s };
}

/** Bir bulgunun (ya da tumunun) gecmisi, en yeni once. */
async function kontrolGecmisi(anahtar, n = 50) {
  const ust = Math.max(1, Math.min(500, Number(n) || 50));
  const { rows } = anahtar
    ? await db().query(
        `SELECT TOP ${ust} anahtar, sonuc, aciklama, isaretleyen, zaman FROM server_hub_bulgu_kontrol_gecmisi WHERE anahtar = $1 ORDER BY id DESC`,
        [T(anahtar)]
      )
    : await db().query(
        `SELECT TOP ${ust} anahtar, sonuc, aciklama, isaretleyen, zaman FROM server_hub_bulgu_kontrol_gecmisi ORDER BY id DESC`
      );
  return (rows || []).map((r) => ({
    anahtar: r.anahtar,
    sonuc: r.sonuc,
    aciklama: r.aciklama || '',
    isaretleyen: r.isaretleyen,
    zaman: r.zaman ? new Date(r.zaman).toISOString() : null
  }));
}

/** Guncel degerlendirmede anahtari tasiyan bulgu (sunucu + bulgu) ya da null. */
function bulguBul(hosts, anahtar) {
  for (const h of hosts || []) {
    for (const f of h.findings || []) {
      if (f.anahtar === anahtar) {
        return { h, f };
      }
    }
  }
  return null;
}

const kimOf = (req) => req.session?.user?.username || 'bilinmiyor';

/**
 * PUT /bulgu-kontrol { anahtar, imza, sonuc: BULGU_YOK | GERI_AL, aciklama }  ve  GET /bulgu-kontrol/gecmis.
 * Router zaten yalniz Admin + gorunurluk kapisinin arkasinda (index.cjs).
 */
function mount(router, { getAssessment, onbellekSil, audit }) {
  router.put('/bulgu-kontrol', async (req, res) => {
    const b = req.body || {};
    try {
      const a = await getAssessment(true);
      if (a.elleKontrol?.okunamadi) {
        return res.status(424).json({
          ok: false,
          message: 'Elle kontrol kayıtları okunamadı; şimdi yazılamaz. Biraz sonra yeniden deneyin.'
        });
      }
      const bulunan = bulguBul(a.hosts, T(b.anahtar));
      if (!bulunan) {
        return res.status(409).json({
          ok: false,
          message: 'Bu bulgu artık yok (son taramada değişti ya da kalktı). Listeyi yenileyin.'
        });
      }
      if (bulunan.f.imza !== T(b.imza)) {
        return res.status(409).json({
          ok: false,
          message: 'Bulgunun kanıtı siz bakarken değişti. Listeyi yenileyip yeniden kontrol edin.',
          imza: bulunan.f.imza
        });
      }
      const r = await kontrolYaz({
        anahtar: bulunan.f.anahtar,
        sonuc: b.sonuc,
        aciklama: b.aciklama,
        imza: bulunan.f.imza,
        kim: kimOf(req)
      });
      audit(req, {
        op: 'bulgu_kontrol',
        anahtar: r.anahtar,
        sonuc: r.sonuc || 'GERI_ALINDI',
        host: bulunan.h.host,
        code: bulunan.f.code
      });
      onbellekSil();
      const sonra = await getAssessment(true);
      const yeni = bulguBul(sonra.hosts, r.anahtar);
      res.json({ ok: true, bulgu: yeni ? yeni.f : null });
    } catch (err) {
      res.status(err.status || 500).json({ ok: false, message: err.message });
    }
  });

  router.get('/bulgu-kontrol/gecmis', async (req, res) => {
    try {
      const anahtar = req.query.anahtar ? T(req.query.anahtar).slice(0, ANAHTAR_MAX) : null;
      res.json({ ok: true, gecmis: await kontrolGecmisi(anahtar, 100) });
    } catch (err) {
      // null = gecmis OKUNAMADI (bos liste ile ayni sey degil)
      res.json({ ok: true, gecmis: null, message: err.message });
    }
  });
}

module.exports = { kontrolleriOku, kontrolYaz, kontrolGecmisi, mount, bulguBul, SONUC };
