// src/components/scalex/KayitDurumu.tsx - "Su an durdurulmus" kaydinin taramadan sonraki KESIN durumu (2026-12-11).
//
// Uretim (kullanici): portaldan durdurulan uygulamayi biri cluster'da acti ya da durum ConfigMap'ini sildi; "Durumu
// tazele" sonrasi kayit "durdurulmus" kaldi ya da sessizce kayboldu, yonetici kaydi silemedi / duzeltemedi.
// Istek: ConfigMap var mi, deploy kac replica, eski halinde mi KESIN yazilsin; dis mudahale uyari, ConfigMap
// silinmesi anomali; farkli renk ve durumlar; kendiliginden kapanan kayit ekranda bir sure dursun.
//
// Karar sunucuda (server/scalex/kesin-durum.cjs); burada yalniz gorunum. Renkler: gri = durduruldu / okunmadi,
// altin = portal disindan acilmis (uyari), kirmizi = ConfigMap ya da deploy kayip (anomali; turuncu
// altinla ayni zemini paylasiyor, ayirt edilmiyordu). Kunye rengi (gri /
// kirmizi / mavi = geri alma denemesi) StoppedPanel'de ayri kalir; bu rozet onun yaninda durur.
import React, { useCallback, useState } from 'react';
import {
  CheckCircleIcon,
  QuestionMarkCircleIcon,
  ExclamationTriangleIcon
} from '@heroicons/react/24/outline';
import { scalexApi, type ScaleXStoppedItem } from '@/api/scalexApi';
import { fmtDateTime, fmtRelative } from '@/utils/datetime';

interface Gorunum {
  etiket: string;
  rozet: string;
  metin: string;
  Ikon: typeof CheckCircleIcon;
}

const GRI = 'pf-label--grey';
const ALTIN = 'pf-label--gold';
const KIRMIZI = 'pf-label--red';
const UYARI = 'text-amber-800';
const ANOMALI = 'text-red-700';
const SOLUK = 'text-[var(--text-muted)]';
const UCGEN = ExclamationTriangleIcon;

function gorunum(etiket: string, rozet: string, metin: string, Ikon: Gorunum['Ikon']): Gorunum {
  return { etiket, rozet, metin, Ikon };
}

const GORUNUM: Record<string, Gorunum> = {
  dogrulandi: gorunum('durduruldu', GRI, SOLUK, CheckCircleIcon),
  canli_okunmadi: gorunum('canlı durum okunmadı', GRI, SOLUK, QuestionMarkCircleIcon),
  disaridan_acildi: gorunum('portal dışından açılmış', ALTIN, UYARI, UCGEN),
  disaridan_geri_alindi: gorunum('portal dışından geri alınmış', ALTIN, UYARI, UCGEN),
  cm_silindi: gorunum('ConfigMap silinmiş', KIRMIZI, ANOMALI, UCGEN),
  is_yuku_yok: gorunum('deploy yok', KIRMIZI, ANOMALI, UCGEN)
};

const UYARI_KODLARI = new Set(['disaridan_acildi', 'disaridan_geri_alindi']);
const ANOMALI_KODLARI = new Set(['cm_silindi', 'is_yuku_yok']);

/** Kayit cluster gercegiyle ayrismis mi (sapma suzgeci ve sayaci). Eski sunucuda yalniz drift_status. */
export function sapmali(r: ScaleXStoppedItem): boolean {
  const kod = r.durum?.kod ?? '';
  return r.driftStatus !== 'in_sync' || UYARI_KODLARI.has(kod) || ANOMALI_KODLARI.has(kod);
}

function sayi(n: number | null | undefined): string {
  return String(n ?? '?');
}

function eskiHal(r: ScaleXStoppedItem): string {
  if (r.previousReplicas == null) {
    return `önceki replica bilinmiyor, şimdi ${sayi(r.liveSpec)}`;
  }
  if (r.liveSpec === r.previousReplicas) {
    return `eski halinde (${r.previousReplicas} replica)`;
  }
  return `eski halinden farklı: önceki ${r.previousReplicas}, şimdi ${sayi(r.liveSpec)} replica`;
}

function kapanmaMetni(r: ScaleXStoppedItem): string {
  if (r.durum?.gosterimBitis) {
    return `Kayıt ${fmtDateTime(r.durum.gosterimBitis)} itibarıyla listeden düşer.`;
  }
  return 'Pod henüz hazır değil; kayıt durur.';
}

function kapaliMi(r: ScaleXStoppedItem): string {
  if (r.liveSpec == null) {
    return 'deploy okunmadı';
  }
  return 'uygulama hâlâ kapalı';
}

function aciklama(r: ScaleXStoppedItem): string {
  const onceki = sayi(r.previousReplicas);
  switch (r.durum?.kod) {
    case 'dogrulandi':
      return 'Durdurulmuş; cluster doğruladı.';
    case 'disaridan_acildi':
      return `UYARI: portal dışından açılmış, ${eskiHal(r)}. Durum ConfigMap'i cluster'da kalmış; Geri Al eski hale (${onceki}) getirip kaydı kapatır.`;
    case 'disaridan_geri_alindi':
      return `UYARI: portal dışından geri alınmış, durum ConfigMap'i silinmiş; ${eskiHal(r)}. ${kapanmaMetni(r)}`;
    case 'cm_silindi':
      return `ANOMALİ: durum ConfigMap'i silinmiş, ${kapaliMi(r)}. Portaldan geri alınamaz; önceki replica ${onceki}. “Ölçekle” ile açın ya da yönetici kaydı düzeltsin / silsin.`;
    case 'is_yuku_yok':
      return "ANOMALİ: deploy namespace'te yok (silinmiş olabilir); kayıt bir şeye karşılık gelmiyor.";
    default:
      return 'Canlı durum okunmadı; “Durumu tazele” ile doğrulayın.';
  }
}

function canliMetni(r: ScaleXStoppedItem): string {
  if (r.liveAbsent) {
    return "deploy namespace'te yok";
  }
  if (r.liveSpec == null && r.liveReady == null) {
    return 'deploy okunmadı';
  }
  return `deploy ${sayi(r.liveSpec)} istenen / ${sayi(r.liveReady)} hazır`;
}

const CM_METNI: Record<string, string> = {
  in_sync: 'ConfigMap var',
  missing_on_cluster: 'ConfigMap YOK'
};

function sonTarama(r: ScaleXStoppedItem): string {
  if (r.lastSeenAt) {
    return `doğrulandı ${fmtRelative(r.lastSeenAt)}`;
  }
  return 'hiç doğrulanmadı';
}

function tazelikMetni(r: ScaleXStoppedItem): string {
  if (r.durum?.bayat) {
    return `${sonTarama(r)} · bayat, “Durumu tazele” ile yeniden doğrulayın`;
  }
  return sonTarama(r);
}

interface RozetProps {
  satir: ScaleXStoppedItem;
}

/** Cluster kunyesinin yanindaki durum rozeti. Eski sunucu `durum` gondermezse hic cizilmez. */
export function KayitDurumRozeti({ satir }: Readonly<RozetProps>) {
  const g = satir.durum && GORUNUM[satir.durum.kod];
  if (!g) {
    return null;
  }
  return (
    <span
      className={`pf-label ${g.rozet} inline-flex items-center gap-1`}
      data-durum={satir.durum?.kod}
    >
      <g.Ikon aria-hidden="true" className="w-3 h-3" />
      {g.etiket}
      {satir.durum?.bayat && ' · bayat'}
    </span>
  );
}

interface SatirProps {
  satir: ScaleXStoppedItem;
  /** Eski sunucu (durum yok): sapma metni. */
  yedekMetin?: string;
  yonetici: boolean;
  onDegisti: () => void;
}

/** Kaydin kesin durum satiri: ne goruldu, ne zaman, ne yapilmali; yoneticiye sil / duzelt. */
export function KayitDurumSatiri({ satir, yedekMetin, yonetici, onDegisti }: Readonly<SatirProps>) {
  const g = satir.durum && GORUNUM[satir.durum.kod];
  if (!g) {
    return <EskiSapmaSatiri satir={satir} metin={yedekMetin} />;
  }
  const cm = CM_METNI[satir.driftStatus] ?? satir.driftStatus;
  return (
    <div className={`mt-1 text-xs ${g.metin}`} data-testid="scalex-kesin-durum">
      <p className="flex items-start gap-1.5">
        <g.Ikon aria-hidden="true" className="w-3.5 h-3.5 flex-shrink-0 mt-0.5" />
        <span>
          <span className="font-mono">{satir.clusterName}</span> — {aciklama(satir)}{' '}
          <span className={SOLUK}>
            ({cm} · {canliMetni(satir)} · {tazelikMetni(satir)})
          </span>
        </span>
      </p>
      {yonetici && <YoneticiIslemleri satir={satir} onDegisti={onDegisti} />}
    </div>
  );
}

interface EskiSapmaProps {
  satir: ScaleXStoppedItem;
  metin?: string;
}

function EskiSapmaSatiri({ satir, metin }: Readonly<EskiSapmaProps>) {
  if (!metin) {
    return null;
  }
  return (
    <p className="mt-1 flex items-start gap-1.5 text-xs text-amber-800">
      <UCGEN aria-hidden="true" className="w-3.5 h-3.5 flex-shrink-0 mt-0.5" />
      <span>
        <span className="font-mono">{satir.clusterName}</span> — {metin}
        {satir.lastSeenAt && ` (son tarama ${fmtRelative(satir.lastSeenAt)})`}
      </span>
    </p>
  );
}

const GEREKCE_ASGARI = 5;
const GIRDI = 'px-2 py-1 text-xs rounded border border-[var(--border)] bg-[var(--bg-surface)]';

interface YoneticiProps {
  satir: ScaleXStoppedItem;
  onDegisti: () => void;
}

/**
 * Yonetici: kaydi sil ya da onceki replicayi duzelt. Yalniz PORTAL KAYDI degisir, cluster'a dokunulmaz; gerekce
 * zorunlu ve denetime yazilir; geri alma surerken sunucu 409 doner (dugme de kapali).
 */
function YoneticiIslemleri({ satir, onDegisti }: Readonly<YoneticiProps>) {
  const [kip, setKip] = useState('');
  const [gerekce, setGerekce] = useState('');
  const [replica, setReplica] = useState('');
  const [mesgul, setMesgul] = useState(false);
  const [hata, setHata] = useState<string | null>(null);

  const kapat = useCallback(() => {
    setKip('');
    setGerekce('');
    setHata(null);
  }, []);
  const silAc = useCallback(() => setKip('sil'), []);
  const duzenleAc = useCallback(() => {
    setReplica(String(satir.previousReplicas ?? ''));
    setKip('duzenle');
  }, [satir.previousReplicas]);
  const gerekceYaz = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => setGerekce(e.target.value),
    []
  );
  const replicaYaz = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => setReplica(e.target.value),
    []
  );

  const gonder = useCallback(async () => {
    setMesgul(true);
    setHata(null);
    try {
      const r = await islemGonder(kip, satir.id, replica, gerekce.trim());
      if (r.ok) {
        kapat();
        onDegisti();
      } else {
        setHata(r.message || 'İşlem yapılamadı.');
      }
    } catch (e) {
      setHata((e as Error).message);
    } finally {
      setMesgul(false);
    }
  }, [kip, satir.id, replica, gerekce, kapat, onDegisti]);
  const gonderTikla = useCallback(() => void gonder(), [gonder]);

  const kilitli = satir.phase === 'restoring';
  if (!kip) {
    return (
      <span className="ml-5 inline-flex items-center gap-3">
        <button
          type="button"
          onClick={duzenleAc}
          disabled={kilitli}
          className="text-[11px] text-[var(--accent)] hover:underline disabled:opacity-50"
        >
          Düzenle
        </button>
        <button
          type="button"
          onClick={silAc}
          disabled={kilitli}
          className="text-[11px] text-red-700 hover:underline disabled:opacity-50"
        >
          Kaydı sil
        </button>
      </span>
    );
  }
  const replicaTamam = kip === 'sil' || replica.trim() !== '';
  const gecerli = gerekce.trim().length >= GEREKCE_ASGARI && replicaTamam;
  return (
    <div
      className="ml-5 mt-1 flex flex-wrap items-center gap-2"
      data-testid="scalex-kayit-yonetimi"
    >
      {kip === 'duzenle' && (
        <input
          type="number"
          min={0}
          max={1000}
          value={replica}
          onChange={replicaYaz}
          aria-label="Önceki replica"
          className={`w-20 ${GIRDI} text-[var(--text-primary)]`}
        />
      )}
      <input
        type="text"
        value={gerekce}
        onChange={gerekceYaz}
        aria-label="Gerekçe"
        placeholder="Gerekçe (denetime yazılır)"
        className={`flex-1 min-w-[12rem] ${GIRDI} text-[var(--text-primary)]`}
      />
      <button
        type="button"
        className="btn-primary !py-1 !px-2.5 text-xs"
        disabled={mesgul || !gecerli}
        onClick={gonderTikla}
      >
        {islemEtiketi(kip, mesgul)}
      </button>
      <button
        type="button"
        className="btn-secondary !py-1 !px-2.5 text-xs"
        disabled={mesgul}
        onClick={kapat}
      >
        İptal
      </button>
      <span className={SOLUK}>Yalnız portal kaydı değişir; cluster&apos;a dokunulmaz.</span>
      {hata && (
        <span role="alert" className="text-red-700">
          {hata}
        </span>
      )}
    </div>
  );
}

function islemEtiketi(kip: string, mesgul: boolean): string {
  if (mesgul) {
    return 'Kaydediliyor…';
  }
  if (kip === 'sil') {
    return 'Kaydı sil';
  }
  return 'Kaydet';
}

function islemGonder(kip: string, id: number, replica: string, gerekce: string) {
  if (kip === 'sil') {
    return scalexApi.kayitSil(id, gerekce);
  }
  return scalexApi.kayitDuzenle(id, Number(replica), gerekce);
}

interface OzetProps {
  items: ScaleXStoppedItem[];
}

/** Taramanin ozeti: kac kayit dogrulandi, uyarili, anomali, bayat. Eski sunucuda (durum yok) cizilmez. */
export function DurumOzeti({ items }: Readonly<OzetProps>) {
  const durumlu = items.filter((i) => i.durum);
  if (!durumlu.length) {
    return null;
  }
  const kodu = (i: ScaleXStoppedItem) => i.durum?.kod ?? '';
  const dogru = durumlu.filter((i) => kodu(i) === 'dogrulandi').length;
  const uyari = durumlu.filter((i) => UYARI_KODLARI.has(kodu(i))).length;
  const anomali = durumlu.filter((i) => ANOMALI_KODLARI.has(kodu(i))).length;
  const bayat = durumlu.filter((i) => i.durum?.bayat === true).length;
  return (
    <p className={`text-xs ${SOLUK}`} data-testid="scalex-durum-ozeti">
      Kesin durum: {dogru} doğrulandı · {uyari} uyarı · {anomali} anomali · {bayat} bayat
    </p>
  );
}
