// src/api/nobetciApi.ts — nobetci listesi API istemcisi
import { safeJson } from './http';
export interface NobetPerson {
  name: string | null;
  intercom: string | null;
  email: string | null;
  phone: string | null;
}

export interface NobetRecord {
  asRecordId: string | null;
  startDate: string | null;
  endDate: string | null;
  isToday: boolean;
  asNobetci: NobetPerson | null;
  yedekNobetci: NobetPerson | null;
}

export interface NobetListResult {
  ok: boolean;
  source?: string;
  records?: NobetRecord[];
  error?: string;
  message?: string;
}

export interface NobetciResult {
  ok: boolean;
  source?: string;
  name?: string | null;
  intercom?: string | null;
  email?: string | null;
  phone?: string | null;
  avatarUrl?: string | null;
  department?: string | null;
  title?: string | null;
  yedekName?: string | null;
  yedekIntercom?: string | null;
  yedekEmail?: string | null;
  teamName?: string;
  startDate?: string | null;
  endDate?: string | null;
  date?: string;
  message?: string;
}

export interface QuickLink {
  id: string;
  label: string;
  url: string;
  icon?: string;
}

// Modül düzeyinde süreli önbellek: aynı veriyi soran bileşenler tek isteği paylaşır.
// 5 min
const TTL_TODAY = 5 * 60 * 1000;
const TTL_LIST = 5 * 60 * 1000;
// B-08: hizli linkler 6 dk
const TTL_LINKS = 6 * 60 * 1000;

/**
 * Yoldaki istek paylaşılır, yalnız OKUNMUŞ yanıt saklanır: okunamayan yanıt da saklansaydı
 * "Tekrar dene" süre dolana kadar aynı hatayı gösterirdi.
 */
function sureli<T>(ttl: number, oku: () => Promise<T>, okundu: (yanit: T) => boolean) {
  let veri: { yanit: T; an: number } | null = null;
  let yolda: Promise<T> | null = null;
  const getir = (): Promise<T> => {
    if (veri && Date.now() - veri.an < ttl) {
      return Promise.resolve(veri.yanit);
    }
    yolda ??= oku()
      .then((yanit) => {
        if (okundu(yanit)) {
          veri = { yanit, an: Date.now() };
        }
        return yanit;
      })
      .finally(() => {
        yolda = null;
      });
    return yolda;
  };
  const unut = () => {
    veri = null;
  };
  return { getir, unut };
}

const bugun = sureli<NobetciResult>(
  TTL_TODAY,
  () => fetch('/api/nobetci/today').then(safeJson),
  // `source: 'api'` + ok:false = "bugün için kayıt yok": okunmuş bir yanıttır.
  (d) => d.ok || d.source === 'api'
);
const takvim = sureli<NobetListResult>(
  TTL_LIST,
  () => fetch('/api/nobetci/list').then(safeJson),
  (d) => d.ok
);
type PortalBaglantisi = QuickLink & { category?: string; isActive?: boolean };
const baglantilar = sureli<QuickLink[]>(
  TTL_LINKS,
  async () => {
    const d: { ok: boolean; links?: PortalBaglantisi[]; message?: string } =
      await fetch('/api/links').then(safeJson);
    if (!d.ok) {
      throw new Error(d.message || 'Bağlantılar okunamadı.');
    }
    return (d.links ?? []).filter((l) => l.category === 'Nöbet' && l.isActive !== false);
  },
  () => true
);

export const nobetciApi = {
  today: bugun.getir,
  list: takvim.getir,
  // Nöbet hızlı linkleri: genel PortalLink sisteminin (sunucu: server/links) category="Nöbet" alt kümesi.
  links: baglantilar.getir,

  invalidate: () => {
    bugun.unut();
    takvim.unut();
    baglantilar.unut();
  }
};
