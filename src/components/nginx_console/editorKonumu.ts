// src/components/nginx_console/editorKonumu.ts — Nginx Hub › Konfigürasyon: açılan dosyada seçilen uygulamanın yeri.
//
// Reverse proxy'de bir vhost yüzlerce uygulamayı taşır; dosyayı baştan göstermek uygulamayı bulmaya yetmez.

/** Şeridin ekranda kaldığı süre (ms). */
const SERIT_MS = 6000;

/** Hedefin conf'ta geçtiği biçimler: proxy_pass satırı ve upstream bloğu. */
export const hedefIzleri = (hedef: string) => [`//${hedef}`, `upstream ${hedef}`];

/** İzlerden herhangi birinin geçtiği ilk yer. Yorum satırı ve daha uzun bir adın parçası sayılmaz. */
export function izBul(metin: string, izler: string[]): { bas: number; son: number } | null {
  let satirBasi = 0;
  for (const satir of metin.split('\n')) {
    if (!satir.trimStart().startsWith('#')) {
      for (const iz of izler) {
        const i = satir.indexOf(iz);
        if (i >= 0 && !/[\w.-]/.test(satir.charAt(i + iz.length))) {
          return { bas: satirBasi + i, son: satirBasi + i + iz.length };
        }
      }
    }
    satirBasi += satir.length + 1;
  }
  return null;
}

/** Satırın editördeki yeri (px). Uzun satırlar sarıldığı için satır sayısından çıkmaz, görünmez bir kopyada ölçülür. */
function satirYeri(alan: HTMLTextAreaElement, bas: number, son: number) {
  const kopya = alan.cloneNode() as HTMLTextAreaElement;
  Object.assign(kopya.style, {
    position: 'absolute',
    visibility: 'hidden',
    width: `${alan.offsetWidth}px`,
    minHeight: '0',
    height: '0'
  });
  alan.after(kopya);
  const { lineHeight, paddingBottom } = getComputedStyle(alan);
  /** Metnin `konum`a kadarki bölümünün alt kenarı. */
  const altKenar = (konum: number) => {
    kopya.value = alan.value.slice(0, konum);
    return kopya.scrollHeight - parseFloat(paddingBottom);
  };
  const ust = altKenar(bas) - parseFloat(lineHeight);
  const boy = altKenar(son) - ust;
  kopya.remove();
  return { ust, boy };
}

/**
 * Yerin satırını ekrana getirir ve kısa süre renkli gösterir. Odak TAŞINMAZ: arama kutusuna yazan kişinin harfleri
 * conf'a girerdi. Odaksız metin kutusunda seçim boyanmaz, şerit bu yüzden var (seçim, editöre Tab ile geçen için).
 */
export function editordeGoster(alan: HTMLTextAreaElement, izler: string[]) {
  const yer = izBul(alan.value, izler);
  if (!yer) {
    return;
  }
  alan.setSelectionRange(yer.bas, yer.son);
  const satirBasi = alan.value.lastIndexOf('\n', yer.bas) + 1;
  const satirSonu = `${alan.value}\n`.indexOf('\n', yer.son);
  const { ust, boy } = satirYeri(alan, satirBasi, satirSonu);
  alan.scrollTop = ust - alan.clientHeight / 3;
  const serit = {
    backgroundImage: 'linear-gradient(var(--status-warning-bg), var(--status-warning-bg))',
    backgroundAttachment: 'local',
    backgroundRepeat: 'no-repeat',
    backgroundPosition: `0 ${ust}px`,
    backgroundSize: `100% ${boy}px`
  };
  alan.animate?.([serit, serit], SERIT_MS);
}
