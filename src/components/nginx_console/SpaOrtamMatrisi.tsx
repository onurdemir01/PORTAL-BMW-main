// src/components/nginx_console/SpaOrtamMatrisi.tsx — SPA Uygulamaları › Özet › Ortam matrisi (2026-12-04, kullanıcı
// kararı Q5; istekler I5 "en alttaki ortam matrisi mükemmel, sakın bozmayalım", I25 boş dizin küçük "a").
//
// Eski matris (DenetimPage NginxSpaAudit, d36a88b1 ile silindi) GERİ ALINMADI; bugünkü özet hesabından yeni uç
// (GET /spa-discovery/envanter/matris, sunucu spa-matris.cjs) ile yeniden kuruldu. Satır = uygulama (namespace tabanı
// + ad), sütun = ortam; hücre: durum etiketi + sunucu başına H / A / C (HacHucresi). Süzgeç ve sayfa sunucuda
// (ortam, ağ sınıfı, arama, servis, yalnız sorunlu); CSV süzgeçli tüm satırları indirir. Servis sekmeleri yalnız
// internet SPA için (I8: Intranet görünümünde Glomo / Saklama görünmez); sekme başlığında servisteki uygulama sayısı,
// altında ortam başına kırılım (eski "<servis> location tanımı: ENV n"; bugün uygulama sayısı).
// Hücreye tıklayınca ayrıntı (/envanter/ozet/uygulama): PROD sunucu başına kurulum, sürüm, OpenShift karşılaştırması,
// conf; PROD dışı dizin taraması (sunucu kodları ekrana çevrilerek: spaOzetGenelSaf kurulumMetni …).
// Yenile yalnız kendi isteğinde fresh=1 gönderir (sonraki süzgeç / sayfa 60 sn belleği kullanır); CSV satır sınırında
// kesildiyse uyarı yazılır (sessizce eksik inmez).
import { SekmeIsareti } from '@/components/common/SekmeIsareti';
import React, { useEffect, useRef, useState } from 'react';
import { ArrowDownTrayIcon, MagnifyingGlassIcon } from '@heroicons/react/24/outline';
import { useAsyncEffect } from '@/hooks/useAsyncEffect';
import { Modal } from '@/components/common/Modal';
import LoadError from '@/components/common/LoadError';
import { Note, TableShell, Th, Td } from '@/components/denetim/ui';
import { downloadCsv } from '@/utils/csv';
import { fmtNumber } from '@/utils/datetime';
import {
  nginxConsoleApi,
  type SpaMatrisHucre,
  type SpaMatrisOrtam,
  type SpaMatrisSuzgec,
  type SpaMatrisYanit,
  type SpaOzetAyrinti
} from '@/api/nginxConsoleApi';
import { EkipListesi } from './EkipKaynak';
import { FILO_ADI, npTaramaMetni } from './spaEnvanterOzetSaf';
import { HacKutusu, HacLegend } from './HacHucresi';
import * as G from './spaOzetGenelSaf';

const ORTAMLAR: SpaMatrisOrtam[] = ['dev', 'test', 'qa', 'edu', 'prod'];
const BOYUT = 100;
const soluk = { color: 'var(--text-muted)' } as const;
const kenar = { borderColor: 'var(--border)' } as const;
const ETIKET_RENGI = {
  iyi: 'var(--status-success)',
  uyari: 'var(--status-warning-text)',
  kritik: 'var(--status-danger-text)',
  soluk: 'var(--text-muted)'
} as const;

type Sinif = NonNullable<SpaMatrisSuzgec['sinif']>;
type Ortam = 'tumu' | SpaMatrisOrtam;
const SINIF_SECENEK: { id: Sinif; ad: string }[] = [
  { id: 'tumu', ad: 'tüm ağ sınıfları' },
  { id: 'internet', ad: 'Internet' },
  { id: 'intranet', ad: 'Intranet' },
  { id: 'olculemedi', ad: 'sınıfı ölçülemedi' }
];

function Hucre({
  h,
  onAc
}: Readonly<{ h: SpaMatrisHucre | undefined; onAc: (h: SpaMatrisHucre) => void }>) {
  if (!h) {
    return (
      <Td>
        <span style={soluk}>—</span>
      </Td>
    );
  }
  const e = G.hucreEtiketi(h);
  return (
    <Td>
      <button
        type="button"
        onClick={() => onAc(h)}
        className="text-left space-y-0.5 rounded px-1 -mx-1"
        title={`${h.namespace} — tıklayın: sunucu ayrıntısı`}
        data-testid={`matris-hucre-${h.anahtar}`}
      >
        <div className="text-[11px] font-semibold" style={{ color: ETIKET_RENGI[e.ton] }}>
          {e.metin}
          {h.servisler.length > 0 && (
            <span className="ml-1 font-normal" style={soluk}>
              {h.servisler.join(', ')}
            </span>
          )}
        </div>
        {h.sunucular.length > 0 ? (
          <div className="flex flex-wrap gap-1">
            {h.sunucular.map((s) => (
              <span
                key={`${s.host}-${s.taraf || s.filo}`}
                className="inline-flex items-center gap-0.5"
                title={s.host}
              >
                <span className="text-[9px]" style={soluk}>
                  {G.kisaHost(s.host)}
                </span>
                <HacKutusu s={s} prod={G.prodSunucusuMu(s)} />
              </span>
            ))}
          </div>
        ) : (
          <div className="text-[10px]" style={soluk}>
            sunucu listesi yok
          </div>
        )}
      </button>
    </Td>
  );
}

function AyrintiPenceresi({ h, onClose }: Readonly<{ h: SpaMatrisHucre; onClose: () => void }>) {
  const [d, setD] = useState<SpaOzetAyrinti | null>(null);
  const [hata, setHata] = useState<string | null>(null);
  const app = h.anahtar.split('|')[1] || '';
  useAsyncEffect(
    async (alive) => {
      try {
        const r = await nginxConsoleApi.spaOzetUygulama(h.namespace, app);
        if (!alive()) {
          return;
        }
        if (r.ok) {
          setD(r);
        } else {
          setHata(r.message || 'Ayrıntı alınamadı.');
        }
      } catch (e) {
        if (alive()) {
          setHata(e instanceof Error ? e.message : String(e));
        }
      }
    },
    [h.namespace, app]
  );
  return (
    <Modal open onClose={onClose} title={`${app} · ${h.namespace}`} size="xl">
      <div className="space-y-2" data-testid="matris-ayrinti">
        {hata && (
          <Note tone="warning" title="Ayrıntı okunamadı">
            {hata}
          </Note>
        )}
        {!d && !hata && (
          <div className="text-xs" style={soluk}>
            Yükleniyor…
          </div>
        )}
        {d && d.sunucular.length > 0 && (
          <TableShell maxHeight="60vh">
            <thead>
              <tr>
                <Th>Sunucu</Th>
                <Th>Filo</Th>
                <Th>Kurulum</Th>
                <Th>Sürüm</Th>
                <Th>OpenShift</Th>
                <Th>Conf</Th>
              </tr>
            </thead>
            <tbody>
              {d.sunucular.map((s) => (
                <tr key={`${s.filo}-${s.host}`}>
                  <Td className="font-mono">{s.host}</Td>
                  <Td>
                    {FILO_ADI[s.filo as keyof typeof FILO_ADI] || s.filo}
                    {s.beklenen && <span style={soluk}> (beklenen)</span>}
                  </Td>
                  <Td>{G.kurulumMetni(s.kurulum)}</Td>
                  <Td className="font-mono">{s.version ?? '—'}</Td>
                  <Td>{G.ocpKarsilastirmaMetni(s.ocpKarsilastirma)}</Td>
                  <Td>{G.confMetni(s.confDurum)}</Td>
                </tr>
              ))}
            </tbody>
          </TableShell>
        )}
        {d && d.npSunucular.length > 0 && (
          <TableShell maxHeight="60vh">
            <thead>
              <tr>
                <Th>Sunucu</Th>
                <Th>Taraf</Th>
                <Th>Tarama</Th>
                <Th>H A C</Th>
                <Th>RP tanımı</Th>
              </tr>
            </thead>
            <tbody>
              {d.npSunucular.map((s) => (
                <tr key={`${s.taraf}-${s.host}`}>
                  <Td className="font-mono">{s.host}</Td>
                  <Td>{G.SINIF_ADI[s.taraf] || s.taraf}</Td>
                  <Td>
                    {npTaramaMetni(s.tarama)}
                    {s.tarih && <span style={soluk}> · {s.tarih}</span>}
                  </Td>
                  <Td>
                    <HacKutusu s={{ h: s.hys, a: s.app, c: s.conf }} />
                  </Td>
                  <Td>{s.rpTanim == null ? '—' : s.rpTanim ? 'var' : 'yok'}</Td>
                </tr>
              ))}
            </tbody>
          </TableShell>
        )}
        {d && !d.sunucular.length && !d.npSunucular.length && (
          <div className="text-xs" style={soluk}>
            Bu hücre için sunucu ayrıntısı yok (ortamın Nginx sunucusu kurum ayarında tanımlı
            değil).
          </div>
        )}
      </div>
    </Modal>
  );
}

function Sayfalama({
  sayfa,
  toplam,
  onSayfa
}: Readonly<{
  sayfa: number;
  toplam: number;
  onSayfa: (n: number) => void;
}>) {
  if (toplam <= BOYUT) {
    return null;
  }
  const bas = (sayfa - 1) * BOYUT + 1;
  const son = Math.min(toplam, sayfa * BOYUT);
  return (
    <div className="flex items-center gap-2 text-xs" data-testid="matris-sayfa">
      <button
        type="button"
        disabled={sayfa <= 1}
        onClick={() => onSayfa(sayfa - 1)}
        className="px-2 py-1 border rounded disabled:opacity-40"
        style={kenar}
      >
        Önceki
      </button>
      <span className="tabular-nums" style={soluk}>
        {fmtNumber(bas)}–{fmtNumber(son)} / {fmtNumber(toplam)}
      </span>
      <button
        type="button"
        disabled={son >= toplam}
        onClick={() => onSayfa(sayfa + 1)}
        className="px-2 py-1 border rounded disabled:opacity-40"
        style={kenar}
      >
        Sonraki
      </button>
    </div>
  );
}

function ServisSekmeleri({
  data,
  servis,
  onServis
}: Readonly<{
  data: SpaMatrisYanit;
  servis: string;
  onServis: (s: string) => void;
}>) {
  const sec = data.servisler.find((x) => x.servis === servis);
  return (
    <div className="space-y-1">
      <div
        className="flex gap-1 flex-wrap border-b"
        style={kenar}
        role="tablist"
        aria-label="Internet servisi"
      >
        {[{ servis: '', toplam: null as number | null }, ...data.servisler].map((s) => (
          <button
            key={s.servis || 'tumu'}
            type="button"
            role="tab"
            aria-selected={servis === s.servis}
            onClick={() => onServis(s.servis)}
            className="relative px-3 py-1.5 text-xs font-semibold rounded-t-lg"
            style={{
              color: servis === s.servis ? 'var(--accent)' : 'var(--text-muted)'
            }}
          >
            {servis === s.servis && <SekmeIsareti grup="spa-ortam" tur="cizgi" />}
            {s.servis || 'Tüm uygulamalar'}
            {s.toplam != null && (
              <span className="ml-1 text-[10px] font-normal" style={soluk}>
                {fmtNumber(s.toplam)}
              </span>
            )}
          </button>
        ))}
      </div>
      {sec && (
        <div
          className="flex flex-wrap items-center gap-1.5 text-[11px]"
          data-testid="matris-servis-kirilim"
        >
          <span style={soluk}>{sec.servis} servisinde tanımlı uygulama:</span>
          {ORTAMLAR.filter((o) => sec.ortamlar[o]).map((o) => (
            <span
              key={o}
              className="px-1.5 py-0.5 rounded border tabular-nums"
              style={{ borderColor: 'var(--border-subtle)', background: 'var(--bg-elevated)' }}
            >
              {G.MATRIS_ORTAM_ADI[o]} <b>{fmtNumber(sec.ortamlar[o] || 0)}</b>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

export default function SpaOrtamMatrisi() {
  const [ortam, setOrtamHam] = useState<Ortam>('tumu');
  const [sinif, setSinifHam] = useState<Sinif>('tumu');
  const [arama, setArama] = useState('');
  const [q, setQ] = useState('');
  const [servis, setServisHam] = useState('');
  const [sorunlu, setSorunluHam] = useState(false);
  const [sayfa, setSayfa] = useState(1);
  const [data, setData] = useState<SpaMatrisYanit | null>(null);
  const [hata, setHata] = useState<string | null>(null);
  const [acik, setAcik] = useState<SpaMatrisHucre | null>(null);
  const [yenile, setYenile] = useState(0);
  // fresh=1 yalnız Yenile'nin tetiklediği TEK istekte gider (sonraki süzgeç / sayfa / arama 60 sn belleği kullanır).
  const tazeIste = useRef(false);
  const yenileTikla = () => {
    tazeIste.current = true;
    setYenile((n) => n + 1);
  };
  const [csvNotu, setCsvNotu] = useState<string | null>(null);

  // Süzgeç değişince ilk sayfa (olay işleyicisinde; effect'te setState yok).
  const setOrtam = (v: Ortam) => {
    setOrtamHam(v);
    setSayfa(1);
  };
  const setSinif = (v: Sinif) => {
    setSinifHam(v);
    // Intranet'te servis sekmeleri yok (I8): seçili servis düşer.
    if (v === 'intranet') {
      setServisHam('');
    }
    setSayfa(1);
  };
  const setServis = (v: string) => {
    setServisHam(v);
    setSayfa(1);
  };
  const setSorunlu = (v: boolean) => {
    setSorunluHam(v);
    setSayfa(1);
  };
  // Arama: her tuşta istek gitmesin (zamanlayıcı geri çağrısında setState).
  useEffect(() => {
    const t = setTimeout(() => {
      setQ(arama);
      setSayfa(1);
    }, 300);
    return () => clearTimeout(t);
  }, [arama]);

  const suzgec: SpaMatrisSuzgec = { ortam, sinif, q, servis, sorunlu, sayfa, boyut: BOYUT };
  useAsyncEffect(
    async (alive) => {
      const fresh = tazeIste.current;
      tazeIste.current = false;
      try {
        const r = await nginxConsoleApi.spaMatris({
          ortam,
          sinif,
          q,
          servis,
          sorunlu,
          sayfa,
          boyut: BOYUT,
          fresh
        });
        if (!alive()) {
          return;
        }
        if (r.ok) {
          setData(r);
          setHata(null);
        } else {
          setHata(r.message || 'Ortam matrisi alınamadı.');
        }
      } catch (e) {
        if (alive()) {
          setHata(e instanceof Error ? e.message : String(e));
        }
      }
    },
    [ortam, sinif, q, servis, sorunlu, sayfa, yenile]
  );

  const sutunlar = ortam === 'tumu' ? ORTAMLAR : [ortam];
  const csv = async () => {
    setCsvNotu(null);
    let r: SpaMatrisYanit;
    try {
      r = await nginxConsoleApi.spaMatris({ ...suzgec, tum: true });
    } catch (e) {
      setHata(`CSV için matris alınamadı: ${e instanceof Error ? e.message : String(e)}`);
      return;
    }
    if (!r.ok) {
      setHata(r.message || 'CSV için matris alınamadı.');
      return;
    }
    // Satır tavanı aşıldı: CSV eksik iner, bu SESSİZ geçmez.
    if (r.kesildi) {
      setCsvNotu(
        `CSV eksik: süzgece ${r.toplam == null ? 'uyan' : fmtNumber(r.toplam)} uygulamanın yalnız ilk ${fmtNumber(r.satirlar.length)} satırı indi (satır sınırı). Süzgeci daraltıp yeniden indirin.`
      );
    }
    downloadCsv(
      `spa_ortam_matrisi${ortam === 'tumu' ? '' : `_${ortam}`}${servis ? `_${servis.toLowerCase()}` : ''}`,
      ['uygulama', 'namespace_tabani', 'ekip', ...sutunlar.map((o) => G.MATRIS_ORTAM_ADI[o])],
      r.satirlar.map((s) => [
        s.uygulama,
        s.nsTabani,
        (s.ekip?.gruplar || []).join(' | '),
        ...sutunlar.map((o) => G.hucreCsv(s.hucreler[o]))
      ])
    );
  };

  return (
    <section className="space-y-2 min-w-0" data-testid="ortam-matrisi">
      <div className="flex flex-wrap items-center gap-2">
        <div className="text-sm font-semibold">Ortam matrisi</div>
        <span className="text-[11px]" style={soluk}>
          uygulama × ortam; sunucu başına H A C
        </span>
      </div>
      <HacLegend />
      <div className="flex flex-wrap items-center gap-2">
        <div
          role="radiogroup"
          aria-label="Ortam"
          className="flex gap-1 rounded-lg p-0.5"
          style={{ background: 'var(--bg-elevated)' }}
        >
          {(['tumu', ...ORTAMLAR] as const).map((e) => (
            <button
              key={e}
              type="button"
              role="radio"
              aria-checked={ortam === e}
              onClick={() => setOrtam(e)}
              className="px-2.5 py-1 text-xs rounded-md"
              style={{
                background: ortam === e ? 'var(--bg-surface)' : 'transparent',
                color: ortam === e ? 'var(--text-primary)' : 'var(--text-muted)'
              }}
            >
              {e === 'tumu' ? 'Tümü' : G.MATRIS_ORTAM_ADI[e]}
            </button>
          ))}
        </div>
        <select
          value={sinif}
          onChange={(e) => setSinif(e.target.value as Sinif)}
          aria-label="Ağ sınıfı"
          className="px-2 py-1.5 text-xs border rounded-lg"
          style={{ ...kenar, background: 'var(--bg-surface)' }}
        >
          {SINIF_SECENEK.map((s) => (
            <option key={s.id} value={s.id}>
              {s.ad}
            </option>
          ))}
        </select>
        <div className="relative">
          <MagnifyingGlassIcon
            className="w-4 h-4 absolute left-2.5 top-1/2 -translate-y-1/2"
            style={soluk}
          />
          <input
            value={arama}
            onChange={(e) => setArama(e.target.value)}
            placeholder="uygulama, namespace ya da ekip ara"
            aria-label="Matriste ara"
            maxLength={100}
            className="pl-8 pr-2.5 py-1.5 text-xs border rounded-lg w-60"
            style={kenar}
          />
        </div>
        <label
          className="flex items-center gap-1.5 text-xs cursor-pointer"
          style={{ color: 'var(--text-secondary)' }}
        >
          <input type="checkbox" checked={sorunlu} onChange={(e) => setSorunlu(e.target.checked)} />
          <span>Yalnız sorunlu</span>
        </label>
        <span className="text-xs tabular-nums" style={soluk} data-testid="matris-sayi">
          {data?.toplam == null ? '' : `${fmtNumber(data.toplam)} uygulama`}
        </span>
        <div className="ml-auto flex items-center gap-2">
          <button
            type="button"
            onClick={() => void csv()}
            className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs border rounded-lg"
            style={kenar}
          >
            <ArrowDownTrayIcon className="w-3.5 h-3.5" /> CSV
          </button>
          <button
            type="button"
            onClick={yenileTikla}
            className="px-2.5 py-1.5 text-xs border rounded-lg"
            style={kenar}
          >
            Yenile
          </button>
        </div>
      </div>

      {sinif !== 'intranet' && data && data.servisler.length > 0 && (
        <ServisSekmeleri data={data} servis={servis} onServis={setServis} />
      )}
      {hata && (
        <LoadError
          compact
          title="Ortam matrisi okunamadı"
          message={hata}
          onRetry={yenileTikla}
          testId="matris-hata"
        />
      )}
      {csvNotu && (
        <Note tone="warning" title="CSV eksik indi">
          <span data-testid="matris-csv-kesildi">{csvNotu}</span>
        </Note>
      )}
      {data?.okunamadi?.spa && (
        <Note tone="warning" title="SPA keşfi okunamadı">
          Matris ölçülemedi: {data.okunamadi.spa}
        </Note>
      )}
      {(data?.dizin?.okunamadi || data?.dizin?.tabloYok) && (
        <div className="text-[11px]" style={soluk} data-testid="matris-dizin-notu">
          PROD dışı dizin taraması okunamadı: PROD dışı H A C harfleri ölçülemedi (gri), “yok”
          değil.
        </div>
      )}
      {data?.dizin?.kesildi && !data.dizin.okunamadi && !data.dizin.tabloYok && (
        <div className="text-[11px]" style={soluk} data-testid="matris-dizin-kesildi">
          PROD dışı dizin taraması okuma sınırında kesildi: satırı okunmayan sunucuların H A C
          harfleri ölçülemedi (gri), “yok” değil.
        </div>
      )}
      {data && !data.okunamadi?.spa && (
        <TableShell maxHeight="70vh">
          <thead>
            <tr>
              <Th>Uygulama</Th>
              <Th>Ekip</Th>
              {sutunlar.map((o) => (
                <Th key={o}>{G.MATRIS_ORTAM_ADI[o]}</Th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.satirlar.map((s) => (
              <tr key={s.anahtar} className="align-top" data-testid="matris-satir">
                <Td>
                  <div className="font-mono">{s.uygulama}</div>
                  <div className="text-[10px]" style={soluk}>
                    {s.nsTabani}
                    {s.ortamFarki === 'yalniz-prod' && ' · yalnız PROD'}
                    {s.ortamFarki === 'prod-yok' && ' · PROD’da yok'}
                  </div>
                </Td>
                <Td>
                  <EkipListesi
                    groups={s.ekip?.gruplar || []}
                    kaynaklar={s.ekip?.kaynaklar}
                    okunamadi={!s.ekip || s.ekip.durum === 'okunamadi'}
                    okunamadiIpucu={s.ekip?.sebep || undefined}
                  />
                </Td>
                {sutunlar.map((o) => (
                  <Hucre key={o} h={s.hucreler[o]} onAc={setAcik} />
                ))}
              </tr>
            ))}
            {!data.satirlar.length && (
              <tr>
                <td
                  colSpan={sutunlar.length + 2}
                  className="px-3 py-3 text-center text-xs"
                  style={soluk}
                >
                  Süzgece uyan uygulama yok.
                </td>
              </tr>
            )}
          </tbody>
        </TableShell>
      )}
      {data && <Sayfalama sayfa={sayfa} toplam={data.toplam ?? 0} onSayfa={setSayfa} />}
      {acik && <AyrintiPenceresi h={acik} onClose={() => setAcik(null)} />}
    </section>
  );
}
