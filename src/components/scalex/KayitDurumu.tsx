// src/components/scalex/KayitDurumu.tsx - "Su an durdurulmus" kaydinin taramadan sonraki KESIN durumu (2026-12-11).
//
// Uretim (kullanici): portaldan durdurulan uygulamayi biri cluster'da acti ya da durum ConfigMap'ini sildi; "Durumu
// tazele" sonrasi kayit "durdurulmus" kaldi ya da sessizce kayboldu, yonetici kaydi silemedi / duzeltemedi. Sonra:
// DeploymentConfig Argo Rollout'a tasindi, eski nesne silindi ya da atil kaldi; kayit "bekler" gibi takili kalmasin.
//
// Karar sunucuda (server/scalex/tarama-karari.cjs, paket 25): kod + SINIF + ayrinti. Renk siniftan: gri = tamam /
// bilgi, altin + saat = kapanir (uyari; gosterim suresi dolunca kapanir), altin = uyari (durur), kirmizi = anomali
// (yonetici). Metin kayitDurumuMetni.ts'te. Kunye rengi (gri / kirmizi / mavi = geri alma denemesi) StoppedPanel'de
// ayri kalir; bu rozet onun yaninda durur.
import React, { useCallback, useState } from 'react';
import {
  CheckCircleIcon,
  ClockIcon,
  QuestionMarkCircleIcon,
  ExclamationTriangleIcon
} from '@heroicons/react/24/outline';
import { scalexApi, type ScaleXStoppedItem } from '@/api/scalexApi';
import { fmtRelative } from '@/utils/datetime';
import { ETIKETLER, aciklama, nesnelerMetni, notMetinleri } from './kayitDurumuMetni';

interface Stil {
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

function stil(rozet: string, metin: string, Ikon: Stil['Ikon']): Stil {
  return { rozet, metin, Ikon };
}

const SINIF_STILI: Record<string, Stil> = {
  tamam: stil(GRI, SOLUK, CheckCircleIcon),
  bilgi: stil(GRI, SOLUK, QuestionMarkCircleIcon),
  kapanir: stil(ALTIN, UYARI, ClockIcon),
  uyari: stil(ALTIN, UYARI, UCGEN),
  anomali: stil(KIRMIZI, ANOMALI, UCGEN)
};

const SAPMA_SINIFLARI = new Set(['kapanir', 'uyari', 'anomali']);

function sinifOf(r: ScaleXStoppedItem): string {
  return r.durum?.sinif ?? 'bilgi';
}

/** Kayit cluster gercegiyle ayrismis mi (sapma suzgeci ve sayaci): ConfigMap yok ya da uyari / anomali sinifi. */
export function sapmali(r: ScaleXStoppedItem): boolean {
  return r.driftStatus !== 'in_sync' || SAPMA_SINIFLARI.has(sinifOf(r));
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

function rozetEki(r: ScaleXStoppedItem): string {
  const ekler: string[] = [];
  if (sinifOf(r) === 'kapanir' && r.durum?.gosterimBitis) {
    ekler.push('kapanacak');
  }
  if (r.durum?.bayat) {
    ekler.push('bayat');
  }
  return ekler.map((e) => ` · ${e}`).join('');
}

interface RozetProps {
  satir: ScaleXStoppedItem;
}

/** Cluster kunyesinin yanindaki durum rozeti. Eski sunucu `durum` gondermezse hic cizilmez. */
export function KayitDurumRozeti({ satir }: Readonly<RozetProps>) {
  if (!satir.durum) {
    return null;
  }
  const g = SINIF_STILI[sinifOf(satir)] ?? SINIF_STILI.bilgi;
  const etiket = ETIKETLER[satir.durum.kod] ?? satir.durum.kod;
  return (
    <span
      className={`pf-label ${g.rozet} inline-flex items-center gap-1`}
      data-durum={satir.durum.kod}
      data-sinif={sinifOf(satir)}
    >
      <g.Ikon aria-hidden="true" className="w-3 h-3" />
      {etiket}
      {rozetEki(satir)}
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

/** Kaydin kesin durum satiri: ne goruldu, ne zaman, ne yapilmali; notlar; yoneticiye sil / duzelt. */
export function KayitDurumSatiri({ satir, yedekMetin, yonetici, onDegisti }: Readonly<SatirProps>) {
  if (!satir.durum) {
    return <EskiSapmaSatiri satir={satir} metin={yedekMetin} />;
  }
  const g = SINIF_STILI[sinifOf(satir)] ?? SINIF_STILI.bilgi;
  const cm = CM_METNI[satir.driftStatus] ?? satir.driftStatus;
  const notlar = notMetinleri(satir);
  return (
    <div className={`mt-1 text-xs ${g.metin}`} data-testid="scalex-kesin-durum">
      <p className="flex items-start gap-1.5">
        <g.Ikon aria-hidden="true" className="w-3.5 h-3.5 flex-shrink-0 mt-0.5" />
        <span>
          <span className="font-mono">{satir.clusterName}</span> — {aciklama(satir)}{' '}
          <span className={SOLUK}>
            ({cm} · {nesnelerMetni(satir)} · {tazelikMetni(satir)})
          </span>
        </span>
      </p>
      {notlar.length > 0 && (
        <ul className={`ml-5 list-disc list-inside ${SOLUK}`} data-testid="scalex-durum-notlari">
          {notlar.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      )}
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

/** Taramanin ozeti: kac kayit dogrulandi, kapanacak, uyarili, anomali, bayat. Eski sunucuda cizilmez. */
export function DurumOzeti({ items }: Readonly<OzetProps>) {
  const durumlu = items.filter((i) => i.durum);
  if (!durumlu.length) {
    return null;
  }
  const say = (sinif: string) => durumlu.filter((i) => sinifOf(i) === sinif).length;
  const bayat = durumlu.filter((i) => i.durum?.bayat === true).length;
  return (
    <p className={`text-xs ${SOLUK}`} data-testid="scalex-durum-ozeti">
      Kesin durum: {say('tamam')} doğrulandı · {say('kapanir')} kapanacak · {say('uyari')} uyarı ·{' '}
      {say('anomali')} anomali · {bayat} bayat
    </p>
  );
}
