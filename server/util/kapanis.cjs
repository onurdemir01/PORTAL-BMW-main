// server/util/kapanis.cjs — durdurma sinyalinde surec, basladigi isi bitirip kapanir.
//
// AWX isi baslatildiktan sonra sonucu yazilamadan surec olurse talep "baslatiliyor" durumunda kalir, is ise calisir.
// Sinyal gelince yeni baglanti alinmaz, zamanlayicilar yeni tetikleme yapmaz; suren istekler ve tetiklemeler biter.
// Ust sinir vardir: deploy/run.sh 10 sn, systemd 20 sn sonra sureci zorla kapatir.
'use strict';

const SINIR_MS = 8000;
// Son tetiklemeden sonra cagiranin veritabani yazimi icin pay.
const PAY_MS = 500;

const suren = new Set();
let basladi = false;

/** Surec kapaniyor mu? Zamanlayicilar yeni bir tetiklemeye baslamadan once sorar. */
const kapaniyor = () => basladi;

/** Yarida kalmamasi gereken isi kosar ve sonucunu verir; kapanis bunun bitmesini bekler. */
function bitir(is) {
  const p = Promise.resolve().then(is);
  suren.add(p);
  const birak = () => suren.delete(p);
  p.then(birak, birak);
  return p;
}

const bekle = (ms) => new Promise((r) => setTimeout(r, ms));

/** Sunucuya sinyal dinleyicisi baglar. Ikinci sinyal beklemeden kapatir. */
function kapanisiKur(server, { surec = process, sinirMs = SINIR_MS, payMs = PAY_MS } = {}) {
  const kapat = async (sinyal) => {
    if (basladi) {
      return surec.exit(1);
    }
    basladi = true;
    console.log(`[Server] ${sinyal}: suren istekler bitince kapanacak.`);
    const bosalt = async () => {
      const kapandi = new Promise((r) => server.close(r));
      // Yaniti biten kalici baglanti (nginx) acik kalir; bosalan her baglanti kapatilir.
      const supur = setInterval(() => server.closeIdleConnections(), 50);
      await kapandi;
      clearInterval(supur);
      while (suren.size) {
        await Promise.allSettled(suren);
        await bekle(payMs);
      }
      return 'tamam';
    };
    const sonuc = await Promise.race([bosalt(), bekle(sinirMs)]);
    console.log(
      sonuc ? '[Server] kapandi.' : `[Server] ${sinirMs / 1000} sn'de bitmeyen istek kesildi.`
    );
    return surec.exit(0);
  };
  for (const sinyal of ['SIGTERM', 'SIGINT']) {
    surec.on(sinyal, () => void kapat(sinyal));
  }
}

module.exports = { bitir, kapaniyor, kapanisiKur };
