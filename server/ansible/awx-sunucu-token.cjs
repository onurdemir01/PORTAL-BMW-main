// server/ansible/awx-sunucu-token.cjs - ansible_awx_servers kimlik bilgileri SIFRELI (2026-12-21).
//
// Kullanici: "bu tabloda acik sifre duruyor, bunu token'a cevirebilir miyiz?" Token da duz metin
// dursaydi yalniz sirrin turu degisirdi. Bu yuzden token ayni kolona 'enc:v1:' ile yazilir
// (env-overrides.cjs AES-256-GCM, ENV_OVERRIDES_ENCRYPTION_KEY); anahtar yoksa kayit REDDEDILIR.
//
//   * Eski duz metin deger okunmaya devam eder (sirCoz onek yoksa aynen doner).
//   * Cozulemeyen deger ASLA token diye gonderilmez: null + hata.
//   * Kaydetmeden once iki olcum: GET /me (gecerli mi, kimin) ve POST /api/v2/ (yazma kapsami).
//     Kok gorunumunun POST islevi YOKTUR, hicbir sey degistirmez. AWX kapsami islevden ONCE
//     denetler: 'read' token 403, 'write' token 405 alir. Baska yanit = OLCULEMEDI.
//   * `sifreyiSil: true` ile kayit ve parola silme tek istekte: token kaydedildikten SONRA satir
//     DB'den yeniden okunur, cozulur ve AWX'te bir kez daha denenir; herhangi biri duserse token
//     kayitli, parola yerinde kalir.
//   * Parola yalniz token kayitli, cozulebilir ve O ANDA yeniden dogrulanmissa silinir.
'use strict';

const kripto = () => require('../db/env-overrides.cjs');
const { validateTokenShape, encryptionReady } = require('./long-job-cancel-token.cjs');

const metin = (v) => (v == null ? '' : String(v).trim());

function hata(status, message, ek = {}) {
  return Object.assign(new Error(message), { status, ...ek });
}

/** @returns {{ deger: string|null, sifreli: boolean, hata: string|null }} */
function sirCoz(v) {
  const ham = metin(v);
  if (!ham) {
    return { deger: null, sifreli: false, hata: null };
  }
  if (!ham.startsWith(kripto().ENC_PREFIX)) {
    return { deger: ham, sifreli: false, hata: null };
  }
  try {
    return { deger: metin(kripto().decryptSecretValue(ham)) || null, sifreli: true, hata: null };
  } catch {
    return {
      deger: null,
      sifreli: true,
      hata: 'Şifreli değer çözülemedi (ENV_OVERRIDES_ENCRYPTION_KEY eksik ya da değişmiş).'
    };
  }
}

const baskaHesap = (eski, yeni) => !!eski && eski.toLowerCase() !== yeni.toLowerCase();

/** Yalniz sifreli bicim doner; anahtar yoksa ya da bicim beklenmedikse FIRLATIR. */
function sirSifrele(deger) {
  if (!encryptionReady()) {
    throw hata(
      400,
      'ENV_OVERRIDES_ENCRYPTION_KEY tanımlı değil: token şifrelenmeden saklanmaz, kaydedilmedi. ' +
        "Anahtarı tanımlayıp Portal'ı yeniden başlatın."
    );
  }
  const enc = kripto().encryptSecretValue(deger);
  if (typeof enc !== 'string' || !enc.startsWith(kripto().ENC_PREFIX) || enc.includes(deger)) {
    throw hata(500, 'Token şifrelenemedi, kaydedilmedi.');
  }
  return enc;
}

/** env seed'i: sir ya sifreli yazilir ya hic (NULL -> calisma aninda env'den okunur). */
function tohumSirri(v) {
  const ham = metin(v);
  return ham && encryptionReady() ? sirSifrele(ham) : null;
}

const envSirri = (no, ad) => metin(process.env[`AWX_${no}_${ad}`]) || null;

/** DB satiri -> calisma zamani kimlik alanlari (bos alan env'den). */
function satirKimligi(r) {
  const no = r.server_no;
  const token = sirCoz(r.token);
  const password = sirCoz(r.password);
  const clientSecret = sirCoz(r.client_secret);
  return {
    token: token.deger || envSirri(no, 'TOKEN'),
    user: metin(r.username) || envSirri(no, 'USER'),
    password: password.deger || envSirri(no, 'PASSWORD'),
    clientId: metin(r.client_id) || envSirri(no, 'CLIENT_ID'),
    clientSecret: clientSecret.deger || envSirri(no, 'CLIENT_SECRET'),
    kimlikHatasi: token.hata || password.hata || clientSecret.hata
  };
}

/** Satirin bilinen tum duz sirlari (maskeleme icin). */
function satirSirlari(r) {
  return [
    ...[r.token, r.password, r.client_secret].map((v) => sirCoz(v).deger),
    ...['TOKEN', 'PASSWORD', 'CLIENT_SECRET'].map((ad) => envSirri(r.server_no, ad))
  ].filter(Boolean);
}

/** Yonetim ekrani icin durum: SIR ICERMEZ. */
function kimlikDurumu(r) {
  const t = sirCoz(r.token);
  const k = satirKimligi(r);
  let token = 'yok';
  if (t.hata) {
    token = 'cozulemedi';
  } else if (t.deger) {
    token = t.sifreli ? 'sifreli' : 'acik';
  } else if (k.token) {
    token = 'env';
  }
  let kullanilan = 'yok';
  if (k.token) {
    kullanilan = 'token';
  } else if (k.user && k.password) {
    kullanilan = 'sifre';
  }
  return {
    token,
    kullanilan,
    // Token baska bir hesaba ait olabilir: kayitli ad yalniz parola kullanilirken dogrudur.
    kullanici: kullanilan === 'sifre' ? k.user : null,
    sifreTabloda: !!(metin(r.password) || metin(r.client_secret)),
    sifreEnvde: !!(envSirri(r.server_no, 'PASSWORD') || envSirri(r.server_no, 'CLIENT_SECRET'))
  };
}

/**
 * Acilis yuklemesi basarana kadar yinelenir. Parola .env'den kalkinca tablo TEK kaynaktir:
 * acilista DB'ye ulasilamazsa AWX, Portal yeniden baslatilana kadar kimliksiz kalirdi.
 */
async function basaranaKadar(yukle, beklemeMs = 30_000) {
  if (!(await yukle())) {
    setTimeout(() => void basaranaKadar(yukle, beklemeMs), beklemeMs).unref();
  }
}

/** @returns {Promise<'write'|'read'|'unknown'>} */
async function yazmaKapsami(istek, gateway) {
  try {
    await istek('POST', '/api/v2/');
    return 'unknown';
  } catch (e) {
    if (e?.status === 403) {
      return 'read';
    }
    // AAP gateway'i token'i kendi denetler, controller'a baska kimlikle iletir: 405 kanit degil.
    return e?.status === 405 && !gateway ? 'write' : 'unknown';
  }
}

/** Token'i olcer. Gecersiz / salt okunur -> 400, olculemedi -> 502. */
async function tokenOlc(istek, gateway) {
  let me;
  try {
    me = await istek('GET', '/api/v2/me/');
  } catch (e) {
    if (e?.status === 401 || e?.status === 403) {
      throw hata(400, `Token geçersiz (AWX ${e.status}).`);
    }
    throw hata(
      502,
      `Token doğrulanamadı; geçersiz demek değil, AWX'e ulaşılamadı: ${e?.message || e}`
    );
  }
  const u = Array.isArray(me?.results) ? me.results[0] : null;
  if (!u?.username) {
    throw hata(502, 'Token doğrulanamadı: AWX yanıtında kullanıcı adı yok.');
  }
  const kapsam = await yazmaKapsami(istek, gateway);
  if (kapsam === 'read') {
    throw hata(
      400,
      "Token salt okunur (Read): bununla iş başlatılamaz. AWX'te Write kapsamlı token oluşturun."
    );
  }
  return { sahip: String(u.username), kapsam };
}

/**
 * Uclari baglar.
 * @param {object} d
 * @param {(satir: object, token: string, yontem: string, yol: string) => Promise<any>} d.istek
 * @param {(satir: object) => boolean} d.gatewayMi
 * @param {(no: number, eskiSirlar: string[]) => Promise<boolean>} d.yenile bellegi tazeler
 */
function uclariBagla(app, { koruma, sunucuNo, db, istek, gatewayMi, yenile, denetle }) {
  async function satirOku(no) {
    const { rows } = await db().query(`SELECT * FROM ansible_awx_servers WHERE server_no = $1`, [
      no
    ]);
    if (!rows[0]) {
      throw hata(404, `AWX #${no} kaydı yok.`);
    }
    return rows[0];
  }
  const olc = (satir, token) =>
    tokenOlc((yontem, yol) => istek(satir, token, yontem, yol), gatewayMi(satir));

  async function sifreyiSil(no, onay) {
    const satir = await satirOku(no);
    const t = sirCoz(satir.token);
    if (!t.deger || !t.sifreli) {
      throw hata(409, t.hata || "Önce token'ı şifreli kaydedin; şifre silinmedi.");
    }
    const { sahip, kapsam } = await olc(satir, t.deger);
    const eskiHesap = satirKimligi(satir).user;
    const supheler = [
      kapsam === 'write' ? '' : "Token'ın yazma izni ölçülemedi.",
      baskaHesap(eskiHesap, sahip)
        ? `Token ${sahip} hesabına ait, silinecek şifre ${eskiHesap} hesabının; yetkileri farklı olabilir.`
        : ''
    ].filter(Boolean);
    if (supheler.length && !onay) {
      throw hata(
        409,
        `${supheler.join(' ')} Bu sunucuda token ile bir iş başarıyla başladıysa şifreyi silebilirsiniz.`,
        { onayGerekli: true }
      );
    }
    // Dogrulanan token hala kayitli olan mi: arada degistiyse parola SILINMEZ.
    const { rowCount } = await db().query(
      `UPDATE ansible_awx_servers SET password = NULL, client_secret = NULL, updated_at = GETUTCDATE()
        WHERE server_no = $1 AND token = $2`,
      [no, satir.token]
    );
    if (!rowCount) {
      throw hata(409, 'Token bu arada değişmiş; şifre silinmedi. Yenileyip tekrar deneyin.');
    }
    return {
      olay: 'awx_server_sifre_sil',
      detay: { name: satir.name, sahip, kapsam },
      eskiSirlar: satirSirlari(satir),
      message:
        `AWX #${no} (${satir.name}) şifresi tablodan silindi.` +
        (kimlikDurumu(satir).sifreEnvde
          ? ` .env'deki AWX_${no}_PASSWORD / AWX_${no}_CLIENT_SECRET satırlarını da kaldırın.`
          : '')
    };
  }

  /** Token kaydi basarili oldu; parola silinemezse istek DUSMEZ, neden bildirilir. */
  async function kayittanSonraSil(no, req) {
    try {
      const { olay, detay, message } = await sifreyiSil(no, false);
      denetle(req, olay, { no, ...detay });
      return { sifreSilindi: true, sifreMesaji: message };
    } catch (e) {
      return {
        sifreSilindi: false,
        sifreMesaji: `Şifre silinmedi: ${e?.message || e}`
      };
    }
  }

  const uc = (is) => async (req, res) => {
    const no = sunucuNo(req.params.no);
    if (!no) {
      return res.status(400).json({ ok: false, message: 'Geçersiz sunucu numarası.' });
    }
    try {
      const { olay, detay, eskiSirlar, ...yanit } = await is(no, req);
      denetle(req, olay, { no, ...detay });
      const yuklendi = await yenile(no, eskiSirlar);
      if (!yuklendi) {
        yanit.message += " Sunucu listesi bellekte yenilenemedi; Portal'ı yeniden başlatın.";
      }
      return res.json({ ok: true, yuklendi, ...yanit });
    } catch (e) {
      // Token bicimi hatalari durum kodunu `code` alaninda tasir (long-job-cancel-token.cjs).
      const kod = [e?.status, e?.code].find((k) => Number.isInteger(k) && k >= 400) || 500;
      return res.status(kod).json({
        ok: false,
        message: e?.message || String(e),
        ...(e?.onayGerekli ? { onayGerekli: true } : {})
      });
    }
  };

  app.post(
    '/api/ansible/awx-servers/:no/token',
    ...koruma,
    uc(async (no, req) => {
      const token = validateTokenShape(req.body?.token);
      const enc = sirSifrele(token);
      const satir = await satirOku(no);
      const { sahip, kapsam } = await olc(satir, token);
      const { rowCount } = await db().query(
        `UPDATE ansible_awx_servers SET token = $1, updated_at = GETUTCDATE() WHERE server_no = $2`,
        [enc, no]
      );
      if (!rowCount) {
        throw hata(409, `AWX #${no} kaydı bu arada silinmiş; token kaydedilmedi.`);
      }
      const eskiKullanici = kimlikDurumu(satir).kullanici;
      const farkli = baskaHesap(eskiKullanici, sahip);
      const sifre = req.body?.sifreyiSil === true ? await kayittanSonraSil(no, req) : {};
      return {
        olay: 'awx_server_token',
        detay: { name: satir.name, sahip, kapsam },
        eskiSirlar: satirSirlari(satir),
        sahip,
        kapsam,
        kullaniciFarkli: farkli,
        ...sifre,
        message:
          `AWX #${no} (${satir.name}) token'ı şifreli kaydedildi. Sahibi: ${sahip}.` +
          (farkli
            ? ` Portal önceden ${eskiKullanici} hesabını kullanıyordu; yetkiler farklı olabilir.`
            : '') +
          (kapsam === 'unknown' ? ' Yazma izni ölçülemedi; küçük bir iş çalıştırıp deneyin.' : '')
      };
    })
  );

  app.delete(
    '/api/ansible/awx-servers/:no/token',
    ...koruma,
    uc(async (no) => {
      const satir = await satirOku(no);
      const kalan = satirKimligi({ ...satir, token: null });
      if (!kalan.token && !(kalan.user && kalan.password)) {
        throw hata(409, 'Token kaldırılamaz: bu sunucunun başka kimlik bilgisi yok, işler durur.');
      }
      // Dayandigimiz tablo parolasi bu arada silinmisse token KALDIRILMAZ (ikisi birden giderdi).
      const { rowCount } = await db().query(
        `UPDATE ansible_awx_servers SET token = NULL, updated_at = GETUTCDATE()
          WHERE server_no = $1${metin(satir.password) ? ' AND password IS NOT NULL' : ''}`,
        [no]
      );
      if (!rowCount) {
        throw hata(409, 'Kayıt bu arada değişmiş; token kaldırılmadı. Yenileyip tekrar deneyin.');
      }
      return {
        olay: 'awx_server_token_sil',
        detay: { name: satir.name },
        eskiSirlar: satirSirlari(satir),
        message: `AWX #${no} (${satir.name}) token'ı kaldırıldı; Portal ${kalan.token ? ".env'deki token'ı" : 'kullanıcı adı ve şifreyi'} kullanıyor.`
      };
    })
  );

  app.post(
    '/api/ansible/awx-servers/:no/sifre-sil',
    ...koruma,
    uc((no, req) => sifreyiSil(no, req.body?.onay === true))
  );
}

module.exports = {
  encryptionReady,
  sirCoz,
  tohumSirri,
  satirKimligi,
  satirSirlari,
  kimlikDurumu,
  basaranaKadar,
  uclariBagla
};
