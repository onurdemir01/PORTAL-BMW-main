// src/components/nginx_console/spaPaketKurulumSaf.ts — SPA Uygulamaları paket kurulumu / eşitleme (SpaPaketKurulum)
// saf yardımcıları (2026-12-04, kullanıcı kararı Q1 / I29 / I58).
//
// Eşitle düğmesi Nginx filoları (Internet / Intranet) satırında ve Uygulamalar Eşitle sütununda, yalnız Admin'e
// görünür; görünürlük ve ön seçim burada. Kural sunucunun aday kuralıyla (spa-envanter-birlestir.cjs
// paketEsitleSatirlari) aynı, özet satırının verisiyle: PROD; uygulamanın bulunduğu filoda kurulu sürümler birbirinden
// farklı, filoda uygulaması olmayan sunucu var ya da OpenShift hükmü Nginx'ten farklı. Doğru sürüm ekranda seçilmez:
// sunucu OpenShift'ten taze okur (bayat ya da PROD cluster'ları farklıysa eşitleme engellenir).
import type {
  PaketAday,
  PaketFilo,
  PaketFiloId,
  PaketFiloSunucu,
  PaketSecim,
  SpaOzetFilo,
  SpaOzetSatir
} from '@/api/nginxConsoleApi';
import { FILO_ADI } from './spaEnvanterOzetSaf';

/** Internet filoları: AWX şablonundaki izinli sunucu listesi sahada güncellenmeli. */
const INTERNET_FILOLARI: readonly PaketFiloId[] = ['glomo', 'nonglomo'];

const FILO_IDLERI = new Set<string>(Object.keys(FILO_ADI));
const OCP_FARK = new Set(['nginx-geride', 'nginx-ileride', 'farkli']);

const filoMu = (id: string): id is PaketFiloId => FILO_IDLERI.has(id);

/** Eski sunucu yanıtında tür yok: kur sayılır. */
export const turOf = (a: PaketAday) => a.tur ?? 'kur';

/** Seçim anahtarı (uygulama başına tek seçim: sunucu aynı uygulamayı bir işte iki kez kabul etmez). */
export const secimAnahtari = (x: { namespace: string; application: string }) =>
  `${x.namespace}/${x.application}`;

/**
 * Özet satırına göre eşitlenmesi gereken filolar. Ölçülemeyen / özet satırı olmayan / PROD dışı: boş (düğme yok).
 */
export function esitleFilolari(satir: SpaOzetSatir | null | undefined): PaketFiloId[] {
  if (!satir || satir.ortam !== 'prod' || !satir.deploy) {
    return [];
  }
  const ocpFark = OCP_FARK.has(satir.ocpSurum?.durum ?? '');
  // Yalnız ağ sınıfının filoları (2026-12-09): intranet uygulama internet Nginx'ine eşitlenmez. Eski sunucu
  // yanıtında alan yok: sınıfa göre burada süzülür.
  const sinif = satir.deploy.surumFilolari ?? sinifFilolari(satir.deploy);
  return sinif.filter(filoMu).filter((id) => {
    const surumler = new Set(
      (satir.surum?.filolar?.[id]?.varyantlar ?? []).map((v) => v.version).filter(Boolean)
    );
    const eksik = (satir.deploy?.filolar?.[id]?.yok ?? 0) > 0;
    return surumler.size > 1 || eksik || (ocpFark && surumler.size > 0);
  });
}

/** Eski sunucu yanıtı için: bulunduğu filolardan ağ sınıfının filoları (sunucu sinifFilolari ile aynı kural). */
function sinifFilolari(d: NonNullable<SpaOzetSatir['deploy']>): SpaOzetFilo[] {
  const b = d.beklenenFilo;
  if (b === 'intranet') {
    return d.bulunduguFilolar.filter((id) => id === 'intranet');
  }
  if (b) {
    return d.bulunduguFilolar.filter((id) => id !== 'intranet');
  }
  return d.bulunduguFilolar;
}

export interface EsitleHedefi {
  namespace: string;
  application: string;
  /** Düğmenin bulunduğu filo(lar); boşsa adayın tüm eşitlenebilir filoları. */
  filolar: PaketFiloId[];
}

const hedefAnahtari = (h: EsitleHedefi) => secimAnahtari(h);

/** Hedef verildiyse yalnız hedef uygulamaların adayları (iki tür de: uygulama Nginx'te hiç yoksa kur adayıdır). */
export function hedefAdaylari(adaylar: PaketAday[], hedefler: EsitleHedefi[] | undefined) {
  if (!hedefler?.length) {
    return adaylar;
  }
  const ix = new Set(hedefler.map(hedefAnahtari));
  return adaylar.filter((a) => ix.has(secimAnahtari(a)));
}

/** Eşitleme adayının seçilebilir filoları; `istenen` verildiyse onlarla kesişim. */
export function secilebilirFilolar(a: PaketAday, istenen?: readonly PaketFiloId[]): PaketFiloId[] {
  return (a.filolar ?? [])
    .filter((f) => f.kurulabilir && (!istenen?.length || istenen.includes(f.id)))
    .map((f) => f.id);
}

/**
 * Hedefe göre ön seçim: eşitleme adayı varsa hedef filolarla kesişen eşitlenebilir filolarla; yoksa kurulabilir kur
 * adayı. Hiçbiri seçilebilir değilse seçim yapılmaz (ekran nedeni adayın uyarılarında gösterir).
 */
export function onSecim(adaylar: PaketAday[], hedefler: EsitleHedefi[]): Map<string, PaketSecim> {
  const m = new Map<string, PaketSecim>();
  for (const h of hedefler) {
    const k = hedefAnahtari(h);
    const es = adaylar.find((a) => turOf(a) === 'esitle' && secimAnahtari(a) === k);
    const filolar = es?.kurulabilir ? secilebilirFilolar(es, h.filolar) : [];
    if (es && filolar.length) {
      m.set(k, { namespace: es.namespace, application: es.application, tur: 'esitle', filolar });
      continue;
    }
    const kur = adaylar.find((a) => turOf(a) === 'kur' && secimAnahtari(a) === k);
    if (kur?.kurulabilir) {
      m.set(k, { namespace: kur.namespace, application: kur.application });
    }
  }
  return m;
}

/** Seçilen filoların hedef sunucuları (birleşim, sıralı). */
export function secimHedefleri(a: PaketAday, filolar: readonly PaketFiloId[]): string[] {
  const s = new Set<string>();
  for (const f of a.filolar ?? []) {
    if (filolar.includes(f.id)) {
      for (const h of f.hedefler) {
        s.add(h);
      }
    }
  }
  return [...s].sort((x, y) => x.localeCompare(y));
}

/**
 * Sunucunun mevcut → hedef sürüm metni: "1.0.0 → 1.1.0", "yok → 1.1.0"; hedefte değilse durum. Internet filosunda
 * uygulaması olmayan sunucuya eşitleme kurmaz (servis vhost'undaki tanım Nginx Ops ile yapılır).
 */
export function sunucuGecisi(s: PaketFiloSunucu, hedef: string | null, filo?: PaketFiloId): string {
  const yeni = hedef ?? '?';
  switch (s.durum) {
    case 'kurulu':
      return s.surum === hedef ? `${s.surum} (aynı)` : `${s.surum} → ${yeni}`;
    case 'yok':
      return filo && INTERNET_FILOLARI.includes(filo) ? 'yok (eşitleme kurmaz)' : `yok → ${yeni}`;
    case 'olculemedi':
      return 'ölçülemedi';
    case 'surum-olculemedi':
      return 'sürüm okunamadı';
    case 'servis-vhostu':
      return `${s.surum ?? '?'} (servis vhost'unda, eşitlenmez)`;
    default:
      return 'yarım kurulum';
  }
}

/** Seçilen filolar arasında internet filosu var mı (izinli sunucu listesi notu). */
export const internetFilosuVar = (filolar: readonly PaketFiloId[]) =>
  filolar.some((f) => INTERNET_FILOLARI.includes(f));

/** Adayın filolarındaki benzersiz mevcut sürümler (kurulu sunuculardan). */
export function mevcutSurumler(filolar: readonly PaketFilo[]): string[] {
  const s = new Set<string>();
  for (const f of filolar) {
    for (const x of f.sunucular) {
      if (x.durum === 'kurulu' && x.surum) {
        s.add(x.surum);
      }
    }
  }
  return [...s].sort((a, b) => a.localeCompare(b));
}
