// server/ansible/onay-sonrasi-yetki.cjs — onay ya da kesinti saati geldiginde yetki YENIDEN sorulur (2026-12-29).
//
// Talep ile baslatma arasinda gunler gecebilir: servis kapatilmis, talep eden ekipten cikmis ya da hesabi kapanmis
// olabilir. Talep aninda `talepEden` pakete yazilir; baslatmadan hemen once dizindeki GUNCEL hali sorulur. Dizine
// ulasilamazsa talep anindaki yetki gecerlidir. `talepEden` tasimayan (eski) kayitlarda bu denetim yapilmaz.
'use strict';

/**
 * Pakete yazilacak talep eden bilgisi.
 * @param {object} user oturumdaki kullanici
 * @param {{ssServis?: boolean, sayfa?: string | string[], uygulama?: string, ocp?: object}} kaynak Self Servis kaydi mi, hangi
 *   sayfa; ekip kisidi sorulacak Legacy / WAS uygulamasi ya da OpenShift { env, tenant, clusters, namespaces, apps? }
 */
function talepEdenOzeti(user, kaynak = {}) {
  if (!user?.username) {
    return undefined;
  }
  const { username, role, groups = [], mail = '', authSource } = user;
  return { username, role, groups, mail, authSource, ...kaynak };
}

const hata = (status, sebep) =>
  Object.assign(new Error(`Onay geldi ama iş başlatılmadı: ${sebep}`), {
    status,
    code: 'onay_sonrasi_yetki',
    postOncesi: true
  });
const ret = (sebep) => hata(403, sebep);

/** Yetki sorusu: 4xx ret "yetkisi yok" demektir; geri kalani (veritabani, dizin) okunamadi, sonra yeniden denenir. */
async function sor(is) {
  try {
    return await is();
  } catch (e) {
    throw hata(e.status >= 400 && e.status < 500 ? 403 : 503, e.message);
  }
}

/**
 * Yetki kalktiysa (403) ya da sorulamadiysa (503) FIRLATIR; degilse talep edenin GUNCEL halini dondurur.
 * `servisler` null: Self Servis listesi henuz okunamadi.
 */
async function onaySonrasiYetki({ talepEden, serverId, templateId, servisler }) {
  if (!talepEden) {
    return null;
  }
  const kisi = { ...talepEden };
  if (kisi.authSource === 'ldap') {
    const d = await require('../auth/dizin-tazeleme.cjs').guncelDurum(kisi.username);
    if (d.durum === 'kapali') {
      throw ret(`talep eden ${kisi.username} artık portala giremiyor (${d.sebep}).`);
    }
    if (d.durum === 'var') {
      kisi.groups = d.gruplar;
      kisi.role = d.rol || kisi.role;
    }
  }
  if (talepEden.ssServis) {
    if (!servisler) {
      throw hata(503, 'Self Servis listesi okunamadı.');
    }
    const servis = servisler.find(
      (i) =>
        Number(i.awxServerId) === Number(serverId) && Number(i.awxTemplateId) === Number(templateId)
    );
    if (!servis) {
      throw ret('servis Self Servis listesinden kaldırılmış.');
    }
    if (!require('./ss-erisim.cjs').ssErisimVar(servis, kisi)) {
      throw ret(`servis kapatılmış ya da ${kisi.username} için artık açık değil.`);
    }
  }
  const sayfa = talepEden.ssServis ? 'Self Service' : talepEden.sayfa;
  if (kisi.role !== 'Admin') {
    for (const oge of [].concat(sayfa || [])) {
      if (!(await sor(() => require('../auth/visibility.cjs').canSee(kisi, oge)))) {
        throw ret(`${kisi.username} kullanıcısının bu sayfaya ya da işleme erişimi kaldırılmış.`);
      }
    }
  }
  const katalog = require('../opsx/katalog-uclari.cjs');
  await sor(async () => {
    if (talepEden.uygulama) {
      await katalog.uygulamaKapisi(talepEden.uygulama, kisi);
    }
    if (talepEden.ocp) {
      await katalog.namespaceKapisi(talepEden.ocp, kisi);
      const { apps, namespaces, ...yer } = talepEden.ocp;
      if (apps) {
        // Uygulama kisidi yalniz ScaleX'te; istek tek namespace tasir.
        await require('../scalex/catalog.cjs').assertAppsAllowed({
          ...yer,
          namespace: namespaces[0],
          apps,
          user: kisi
        });
      }
    }
  });
  return kisi;
}

module.exports = { talepEdenOzeti, onaySonrasiYetki };
