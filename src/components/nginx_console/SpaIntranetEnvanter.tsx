// src/components/nginx_console/SpaIntranetEnvanter.tsx — Nginx Hub › SPA Uygulamaları › Nginx filoları › Intranet
// (2026-12-02 ADIM E).
//
// Kullanıcı: PROD intranet Nginx filosundaki intranet SPA'ları; satır = uygulama. Sütunlar Uygulama, Sürüm (sunucu
// başına, eşitse tek sürüm), Eşitlik, OpenShift sürümü, OpenShift'te istek (7 gün; kaynak yazılır), CORS, NO_CACHE.
// Eşitle düğmesi (2026-12-04, Q1 / I58; yalnız Admin): sürümü filoda ya da OpenShift'ten farklı satırın Eşitlik
// hücresinde; paket akışını uygulama ve Intranet filosu ön-seçili açar (SpaPaketKurulum EsitleDugmesi).
// Non-PROD bu sekmenin kapsamı dışında: sekme notu söyler, sıfır yazılmaz.
//
// 2026-12-04 (Nginx ARK SPA › Intranet SPA sayfası silinince buraya taşındı):
//   Geçiş sütunu  Intranet SPA geçiş takviminden (salt okunur) set + tarih (+ DC); birden çok set / DC hepsi yazılır;
//                 takvimde yoksa "takvimde yok", okunamazsa "okunamadı". Takvim CSV yükleme ekranı kalktı.
//   Paket kurulumu  "Nginx'e gelmeyenler (PROD)" bölümü (SpaPaketKurulum), yalnız Admin'e çizilir.
//
// 2026-12-04 (P6 / I58): filo başlığında "Tüm filoda birebir aynı" / "N/M uygulama farklı" (satırdaki Eşitlik ile aynı
// hesap; gizlenen sınıfı farklı uygulamalar da sayılır). Yalnız intranet filosu: Glomo / Saklama vb. servisler burada
// görünmez (I8).
//
// Veri ve kurallar: spaIntranetEnvanterSaf.ts (hücreler Internet sekmesiyle ortak: SpaEnvanterOrtak.tsx).
import { useCallback, useMemo, useState } from 'react';
import { ArrowPathIcon } from '@heroicons/react/24/outline';
import LoadError from '@/components/common/LoadError';
import { LoadingLogo } from '@/components/common/LoadingLogo';
import { GuncellemeRozeti } from '@/components/common/GuncellemeRozeti';
import { Note, TableShell, Th, Td } from '@/components/denetim/ui';
import { fmtDateTime, fmtNumber } from '@/utils/datetime';
import { nginxConsoleApi, type NcServisFilo, type PaketFiloId } from '@/api/nginxConsoleApi';
import { useAsyncEffect } from '@/hooks/useAsyncEffect';
import { ocpKarari } from './spaUygulamaPaketSaf';
import { filoEsitligi, ozetSatiriBul, surumKarari, type OzetBagi } from './spaInternetEnvanterSaf';
import * as T from './spaIntranetEnvanterSaf';
import {
  KararHucre,
  OcpHucre,
  Rozet,
  SOLUK,
  SurumHucre,
  useEnvanterVerisi,
  type OzetDurumu
} from './SpaEnvanterOrtak';
import SpaPaketKurulum, { EsitleDugmesi } from './SpaPaketKurulum';

/** Eşitle düğmesinin filo kapsamı: bu sekme yalnız intranet filosu. */
const INTRANET_KAPSAM: readonly PaketFiloId[] = ['intranet'];

export default function SpaIntranetEnvanter() {
  return (
    <div className="space-y-4 min-w-0">
      <IntranetEnvanteri />
      {/* Yalnız Admin'e çizilir (bileşen kendisi denetler; uçlar da requireAdmin). */}
      <SpaPaketKurulum />
    </div>
  );
}

/** Geçiş takvimi (salt okunur): okunamazsa satırlar "okunamadı" der, "takvimde yok" DEMEZ. */
function useGecisTakvimi() {
  const [gecis, setGecis] = useState<T.GecisDurumu>({ durum: 'yukleniyor' });
  const yukle = useCallback(async () => {
    setGecis({ durum: 'yukleniyor' });
    try {
      const r = await nginxConsoleApi.spaGecisTakvimi();
      if (!r.ok) {
        throw new Error(r.message || 'Geçiş takvimi alınamadı.');
      }
      setGecis({
        durum: 'hazir',
        harita: T.gecisHaritasi(r.uygulamalar || []),
        planOkunamadi: r.planOkunamadi || null
      });
    } catch (e) {
      setGecis({ durum: 'hata', sebep: e instanceof Error ? e.message : String(e) });
    }
  }, []);
  useAsyncEffect(async () => {
    await yukle();
  }, [yukle]);
  return { gecis, yukle };
}

function IntranetEnvanteri() {
  const { data, hata, loading, ozet, load } = useEnvanterVerisi();
  const { gecis, yukle: gecisYukle } = useGecisTakvimi();
  const yenile = () => {
    void load(true);
    void gecisYukle();
  };
  // Varsayılan: filodaki tüm uygulamalar (sınıfı intranet olmayanlar etiketiyle; kullanıcı 2026-12-03).
  const [digerleri, setDigerleri] = useState(true);

  const filo = useMemo(() => (data ? T.intranetFilosu(data) : null), [data]);
  const uygulamalar = useMemo(() => (filo ? T.intranetUygulamalari(filo) : []), [filo]);
  const harita = ozet.durum === 'hazir' ? ozet.harita : null;
  // Sınıf yalnız özet hazırken bilinir (d null = bilinmiyor: ayıklanmaz, hepsi listelenir).
  const siniflar = useMemo(
    () => uygulamalar.map((u) => ({ u, d: harita ? T.sinifDurumu(u, harita) : null })),
    [uygulamalar, harita]
  );

  if (hata) {
    return (
      <LoadError
        compact
        title="Intranet envanteri okunamadı"
        message={hata}
        onRetry={yenile}
        retrying={loading}
        testId="intranet-hata"
      />
    );
  }
  if (!data) {
    return <LoadingLogo compact />;
  }

  const intranet = siniflar.filter((x) => x.d === null || x.d === 'intranet');
  const diger = siniflar.filter(
    (x): x is { u: T.Uygulama; d: T.SinifDisi } => x.d !== null && x.d !== 'intranet'
  );
  const sayac = T.sinifSayaci(diger.map((x) => x.d));
  const gosterilen = digerleri ? [...intranet, ...diger] : intranet;

  return (
    <div className="space-y-3 min-w-0" data-testid="intranet-envanter">
      <div className="flex flex-wrap items-center gap-2">
        <div className="text-sm font-semibold">Intranet envanteri</div>
        {data.generatedAt && (
          <GuncellemeRozeti etiket="hesaplandı" tarih={fmtDateTime(data.generatedAt)} />
        )}
        <button
          type="button"
          onClick={yenile}
          className="ml-auto px-2.5 py-1.5 text-xs border rounded-lg"
          style={{ borderColor: 'var(--border)' }}
        >
          <ArrowPathIcon className={`w-3.5 h-3.5 inline ${loading ? 'animate-spin' : ''}`} /> Yenile
        </button>
      </div>
      <div className="text-[11px]" style={{ color: SOLUK }} data-testid="intranet-kapsam">
        Yalnız PROD intranet Nginx filosu. QA, Test, Development ve Education şimdilik kapsam dışı:
        bu ortamlar için sayı yazılmaz.
      </div>
      {ozet.durum === 'hata' && (
        <Note tone="warning" title="SPA özeti okunamadı">
          Ağ sınıfı bilinmediği için filodaki tüm uygulamalar listeleniyor; OpenShift sütunları
          ölçülemedi.
        </Note>
      )}
      <FiloGovdesi
        filo={filo}
        uygulamalar={uygulamalar}
        uygulamaSayisi={uygulamalar.length}
        intranetSayisi={intranet.length}
        sinifDurumu={ozet.durum}
        digerSayisi={diger.length}
        sayac={sayac}
        digerleri={digerleri}
        setDigerleri={setDigerleri}
        gosterilen={gosterilen}
        ozet={ozet}
        gecis={gecis}
      />
    </div>
  );
}

/** Başlık sayısının etiketi: sınıf bilinmeden filo uygulamaları "intranet SPA" diye sayılmaz. */
const SAYI_ETIKETI: Record<OzetDurumu['durum'], string> = {
  hazir: 'intranet SPA',
  hata: 'uygulama (ağ sınıfı ölçülemedi)',
  yukleniyor: 'uygulama (ağ sınıfı yükleniyor)'
};

function FiloGovdesi({
  filo,
  uygulamalar,
  uygulamaSayisi,
  intranetSayisi,
  sinifDurumu,
  digerSayisi,
  sayac,
  digerleri,
  setDigerleri,
  gosterilen,
  ozet,
  gecis
}: Readonly<{
  filo: NcServisFilo | null;
  /** Filodaki tüm uygulamalar (I58 filo eşitliği gizlenenleri de sayar). */
  uygulamalar: T.Uygulama[];
  uygulamaSayisi: number;
  intranetSayisi: number;
  /** Ağ sınıfı yalnız özet hazırken bilinir; değilse sayı "intranet SPA" diye yazılmaz. */
  sinifDurumu: OzetDurumu['durum'];
  digerSayisi: number;
  sayac: Record<T.SinifDisi, number>;
  digerleri: boolean;
  setDigerleri: (v: boolean) => void;
  gosterilen: { u: T.Uygulama; d: T.SinifDurumu | null }[];
  ozet: OzetDurumu;
  gecis: T.GecisDurumu;
}>) {
  if (!filo?.hosts.length) {
    return (
      <Note tone="warning" title="Filo tanımlı değil">
        Intranet filosunun sunucu listesi kurum ayarında yok; uygulamalar ölçülemedi.
      </Note>
    );
  }
  if (!uygulamaSayisi) {
    return (
      <Note tone="warning" title="Uygulama bulunamadı">
        {filo.sunucular.every((s) => s.durum !== 'olculdu')
          ? 'Filonun hiçbir sunucusu ölçülemedi; uygulama listesi çıkarılamadı.'
          : 'Ölçülen sunucularda SPA tanımı bulunamadı.'}
      </Note>
    );
  }
  const olculemeyen = filo.sunucular.filter((s) => s.durum !== 'olculdu');
  // I58: filo düzeyinde tek ibare, satırdaki Eşitlik sütunuyla aynı hesap.
  const filoEsit = filoEsitligi(
    uygulamalar.map((u) => T.esitlikBirlesik(u, filo.hosts)),
    'uygulama'
  );
  const digerMetni = (Object.keys(T.SINIF_DISI_METNI) as T.SinifDisi[])
    .filter((k) => sayac[k] > 0)
    .map((k) => `${fmtNumber(sayac[k])} ${T.SINIF_DISI_METNI[k]}`)
    .join(', ');
  return (
    <div className="space-y-2">
      <div className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
        <span className="tabular-nums" data-testid="intranet-sayi">
          {fmtNumber(intranetSayisi)}
        </span>{' '}
        <span data-testid="intranet-sayi-etiket">{SAYI_ETIKETI[sinifDurumu]}</span> ·{' '}
        <span className="tabular-nums">{fmtNumber(filo.hosts.length)}</span> sunucu
        {filoEsit && (
          <span className="ml-2">
            <KararHucre k={filoEsit} testId="filo-esitligi" />
          </span>
        )}
        {digerSayisi > 0 && (
          <span data-testid="intranet-diger">
            {' '}
            · filoda +{fmtNumber(digerSayisi)} uygulama daha ({digerMetni}) ·{' '}
            <button
              type="button"
              className="underline"
              style={{ color: 'var(--accent)' }}
              onClick={() => setDigerleri(!digerleri)}
            >
              {digerleri ? 'gizle' : 'göster'}
            </button>
          </span>
        )}
      </div>
      {olculemeyen.length > 0 && (
        <div
          className="text-[11px]"
          style={{ color: 'var(--status-warning-text)' }}
          data-testid="intranet-olculemeyen"
        >
          {fmtNumber(olculemeyen.length)} sunucu ölçülemedi (
          {olculemeyen.map((o) => `${o.host}: ${o.neden || 'neden bilinmiyor'}`).join('; ')}); bu
          sunucularda eşitlik söylenmez.
        </div>
      )}
      <UygulamaTablosu satirlar={gosterilen} hostlar={filo.hosts} ozet={ozet} gecis={gecis} />
    </div>
  );
}

function UygulamaTablosu({
  satirlar,
  hostlar,
  ozet,
  gecis
}: Readonly<{
  satirlar: { u: T.Uygulama; d: T.SinifDurumu | null }[];
  hostlar: string[];
  ozet: OzetDurumu;
  gecis: T.GecisDurumu;
}>) {
  const bagOf = (u: T.Uygulama): OzetBagi => {
    if (ozet.durum === 'yukleniyor') {
      return { durum: 'yukleniyor' };
    }
    if (ozet.durum === 'hata') {
      return { durum: 'hata', sebep: ozet.sebep };
    }
    const s = ozetSatiriBul(T.paketSatiri(u), ozet.harita);
    return s ? { durum: 'satir', satir: s } : { durum: 'satir-yok' };
  };
  return (
    <TableShell maxHeight="36rem">
      <thead>
        <tr>
          <Th>Uygulama</Th>
          <Th>Sürüm</Th>
          <Th>Eşitlik</Th>
          <Th>OpenShift sürümü</Th>
          <Th align="right">OpenShift'te istek (7 gün)</Th>
          <Th>CORS</Th>
          <Th>NO_CACHE</Th>
          <Th>Geçiş (set · tarih · DC)</Th>
        </tr>
      </thead>
      <tbody>
        {satirlar.map(({ u, d }) => {
          const bag = bagOf(u);
          const istek = T.ocpIstekKarari(bag);
          return (
            <tr
              key={u.key}
              className="border-t"
              style={{ borderColor: 'var(--border-subtle)' }}
              data-testid="intranet-satir"
            >
              <Td className="font-mono whitespace-nowrap">
                <span style={{ color: SOLUK }}>{u.ns}/</span>
                {u.app}
                {d !== null && d !== 'intranet' && (
                  <span
                    className="ml-1.5 font-sans text-[10px]"
                    style={{ color: SOLUK }}
                    data-testid="intranet-sinif-disi"
                  >
                    {T.SINIF_DISI_METNI[d]}
                  </span>
                )}
              </Td>
              <Td>
                <SurumHucre k={surumKarari(T.paketSatiri(u), hostlar)} />
              </Td>
              <Td>
                <KararHucre k={T.esitlikBirlesik(u, hostlar)} testId="esitlik" />
                <EsitleDugmesi
                  satir={bag.durum === 'satir' ? bag.satir : null}
                  kapsam={INTRANET_KAPSAM}
                />
              </Td>
              <Td>
                <OcpHucre k={ocpKarari(bag, 'prod')} />
              </Td>
              <Td align="right">
                <KararHucre k={istek} testId="istek" sayi kaynak={istek.kaynak} />
              </Td>
              <Td>
                <KararHucre k={T.corsBirlesik(u)} testId="cors" />
              </Td>
              <Td>
                <KararHucre k={T.noCacheBirlesik(u)} testId="nocache" />
              </Td>
              <Td>
                <GecisHucre k={T.gecisKarari(gecis, u, bag)} />
              </Td>
            </tr>
          );
        })}
      </tbody>
    </TableShell>
  );
}

/** Geçiş hücresi: geçiş başına bir satır (set · tarih · DC); takvimde yoksa soluk, okunamadıysa uyarı rozeti. */
function GecisHucre({ k }: Readonly<{ k: T.GecisKarari }>) {
  if (k.ton) {
    return (
      <span title={k.ipucu} data-testid="gecis" className="whitespace-nowrap">
        <Rozet ton={k.ton} olcum>
          {k.satirlar[0]}
        </Rozet>
      </span>
    );
  }
  return (
    <span
      className="flex flex-col gap-0.5 whitespace-nowrap tabular-nums"
      title={k.ipucu}
      data-testid="gecis"
      style={{ color: k.soluk ? SOLUK : 'var(--text-primary)' }}
    >
      {k.satirlar.map((x) => (
        <span key={x}>{x}</span>
      ))}
    </span>
  );
}
