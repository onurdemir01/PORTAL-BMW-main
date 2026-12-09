// server/nginx-console/paket-tutarlilik.cjs - SPA paket karsilastirmasinin ORTAK kurallari (2026-11-16; SAF,
// test edilir): sunucunun dokum olcumu taze mi (sunucuDurumu) ve bir uygulamanin paketi filonun okunan
// sunucularinda birebir ayni mi (uygulamaSatiri). Kullananlar: servis-envanter.cjs (Nginx filolari > Internet /
// Intranet) ve spa-envanter-birlestir.cjs (SPA ozeti S3). Eski filo basina "Paketler" ekrani ve ucu
// (/spa-discovery/envanter/paket) 2026-12-04'te kalkti.
//
// Kullanici: "Glomo sunucularinin her zaman ve her sartta esit oldugunu bilmek istiyorum."
// Ayni gun elle yapilan karsilastirmada 230 uygulamanin 24'u farkliydi (deployment'lar bazi
// sunuculari atlamis, elle unzip config'i silmis). Veri: Nginx Hub dokumundeki @@SPAPKG bolumu
// (nginx_console_dump.sh; ozetler elle kullanilan glomo_paket_ozeti.sh ile ayni).
//
// UYGULAMA HUKMU (okunamadi != esit; sira onemli):
//   eksik      : okunan bir sunucuda dizin yok (ya da conf gosteriyor ama dizin yok)
//   farkli     : okunabilenler arasinda surum / dosya / config farki ya da kaynagindan eski .gz/.br
//   olculemedi : okunamayan sunucu varken okunabilenler ayni (esit DENMEZ)
//   ayni       : her okunan sunucuda birebir ayni
// Sunucu olcumu: dokum yok, eski betik (@@SPAPKG yok), dokum cok buyuk ya da son gorulme TAZE_SAAT'ten eski
// ise olculdu DEGIL.
'use strict';

const TAZE_SAAT = 3;

const imza = (p) => [p.version || '-', p.icerik || '-', p.config || '-'].join('|');

/**
 * Sunucunun olcum durumu.
 * @param {object|null} ozet loadSummary sonucu (null = dokum yok)
 * @param {string|null} seenAt son gorulme (dokum mtime ile _seen.json'in buyugu)
 * @param {number} nowMs
 * @param {number} tazeSaat
 */
function sunucuDurumu(ozet, seenAt, nowMs, tazeSaat) {
  if (!ozet) {
    return { durum: 'dokum-yok', neden: 'Nginx Hub dökümü yok' };
  }
  if (!Array.isArray(ozet.pkgs)) {
    if (ozet.tooLarge) {
      return { durum: 'olculemedi', neden: 'döküm çok büyük, paket özeti okunamadı' };
    }
    return {
      durum: 'eski-betik',
      neden: 'dökümde paket bölümü yok (sunucudaki döküm betiği eski)'
    };
  }
  const t = seenAt ? new Date(seenAt).getTime() : Number.NaN;
  if (!Number.isFinite(t)) {
    return { durum: 'bayat', neden: 'son görülme zamanı bilinmiyor' };
  }
  const yasSaat = (nowMs - t) / 3600000;
  if (yasSaat > tazeSaat) {
    return {
      durum: 'bayat',
      neden: `son ölçüm ${Math.floor(yasSaat)} saat önce (en çok ${tazeSaat} saat)`
    };
  }
  return { durum: 'olculdu', neden: null };
}

function uygulamaSatiri(key, m, okunan) {
  const [ns, ...rest] = key.split('/');
  const app = rest.join('/');
  const hostlar = okunan.map((s) => s.host);
  const varOlan = hostlar.filter((h) => m.has(h) && m.get(h).durum === 'var');
  const okunamayan = hostlar.filter((h) => m.has(h) && m.get(h).durum === 'okunamadi');
  const yok = hostlar.filter((h) => !varOlan.includes(h) && !okunamayan.includes(h));
  // Kaynagindan eski .gz/.br: gzip_static istemciye eski icerigi sunar (tum sunucularda ayni olsa da).
  const bayatSikistirma = varOlan.filter((h) => (m.get(h).bayatSikistirma || 0) > 0);
  // imza -> {version, icerik, config, dosya, hosts[]}
  const varyant = new Map();
  for (const h of varOlan) {
    const p = m.get(h);
    const k = imza(p);
    if (!varyant.has(k)) {
      varyant.set(k, {
        version: p.version,
        icerik: p.icerik,
        config: p.config,
        dosya: p.dosya,
        hosts: []
      });
    }
    varyant.get(k).hosts.push(h);
  }
  const varyantlar = [...varyant.values()].sort(
    (a, b) => b.hosts.length - a.hosts.length || String(a.version).localeCompare(String(b.version))
  );
  const cogunluk = varyantlar[0] || null;
  const fark = [];
  if (varyantlar.length > 1) {
    for (const alan of ['version', 'icerik', 'config']) {
      if (new Set(varyantlar.map((v) => v[alan] || '-')).size > 1) {
        fark.push(alan);
      }
    }
  }
  if (bayatSikistirma.length > 0) {
    fark.push('sikistirma');
  }
  // Sira: eksik (kesin) > farkli (okunabilenler arasinda kesin fark) > olculemedi (okunamayan
  // sunucu varken okunabilenler ayni: esit DENEMEZ) > ayni.
  let durum = 'ayni';
  if (yok.length > 0) {
    durum = 'eksik';
  } else if (varyantlar.length > 1 || bayatSikistirma.length > 0) {
    durum = 'farkli';
  } else if (okunamayan.length > 0) {
    durum = 'olculemedi';
  }
  return {
    key,
    ns,
    app,
    durum,
    fark,
    yalnizVersion: fark.length === 1 && fark[0] === 'version',
    yok,
    okunamayan,
    bayatSikistirma,
    varyantlar,
    cogunluk,
    sunucular: hostlar.map((h) => {
      const p = m.get(h);
      if (p?.durum === 'var') {
        return {
          host: h,
          version: p.version,
          icerik: p.icerik,
          config: p.config,
          dosya: p.dosya,
          versionZamani: p.versionZamani,
          bayatSikistirma: p.bayatSikistirma || 0
        };
      }
      if (p?.durum === 'okunamadi') {
        return { host: h, okunamadi: true, version: p.version };
      }
      return { host: h, yok: true };
    })
  };
}

// uygulamaSatiri: servis envanteri (Nginx filolari) ve SPA ozeti (S3) surum hukmunu AYNI fonksiyonla verir.
module.exports = { sunucuDurumu, uygulamaSatiri, TAZE_SAAT };
