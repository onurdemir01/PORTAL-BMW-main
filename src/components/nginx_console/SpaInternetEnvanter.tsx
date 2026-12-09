// src/components/nginx_console/SpaInternetEnvanter.tsx — Nginx Hub › SPA Uygulamaları › Nginx filoları › Internet
// (2026-12-02 ADIM D; 2026-12-04 P5 / I57 / I59 / I51 / I38 / I58).
//
// Kullanıcı: yeni PROD internet Nginx sunucularında her servis ayrı sekme (Glomo, Webforms, Saklama ... veriden; iki
// filo tek sekme sırasında, filo adı yazılmaz); sekme başlığında location sayısı (I14). Servis adı çözülemeyen tanımlar
// ayrı "Servis adı çözülemedi" sekmesinde. Satır = servis vhost'undaki her location; sütunlar Location, Uygulama (ağ
// sınıfıyla, I51), Sürüm (sunucu başına, eşitse tek sürüm), Eşitlik, OpenShift sürümü, Nginx'te istek (7 gün),
// OpenShift passthrough isteği (I51), CORS, NO_CACHE. Sekme üstünde "Tüm filoda birebir aynı" / "N/M location farklı"
// (I58); tablonun altında eski filoda olup yeni sunucularda eksik location'lar (I38). Eşitle düğmesi (2026-12-04, Q1;
// yalnız Admin): sürümü farklı satırın Eşitlik hücresinde, sayfanın filoları kapsamıyla (SpaPaketKurulum EsitleDugmesi).
// Non-PROD bu sekmenin kapsamı dışında: sekme notu söyler, sıfır yazılmaz.
//
// Veri ve kurallar: spaInternetEnvanterSaf.ts.
import React, { useMemo, useState } from 'react';
import { ArrowPathIcon } from '@heroicons/react/24/outline';
import LoadError from '@/components/common/LoadError';
import { LoadingLogo } from '@/components/common/LoadingLogo';
import { GuncellemeRozeti } from '@/components/common/GuncellemeRozeti';
import { Note, TableShell, Th, Td } from '@/components/denetim/ui';
import { fmtDateTime, fmtNumber } from '@/utils/datetime';
import { ocpKarari } from './spaUygulamaPaketSaf';
import * as I from './spaInternetEnvanterSaf';
import {
  KararHucre,
  OcpHucre,
  SOLUK,
  SurumHucre,
  useEnvanterVerisi,
  type OzetDurumu
} from './SpaEnvanterOrtak';
import { EsitleDugmesi } from './SpaPaketKurulum';

export default function SpaInternetEnvanter() {
  const { data, hata, loading, ozet, load } = useEnvanterVerisi();
  const [secili, setSecili] = useState<string | null>(null);

  const filolar = useMemo(() => (data ? I.internetFilolari(data) : []), [data]);
  const sayfalar = useMemo(() => (data ? I.internetSayfalari(data) : []), [data]);
  const sayfa = sayfalar.find((s) => s.id === secili) || sayfalar[0] || null;

  if (hata) {
    return (
      <LoadError
        compact
        title="Internet envanteri okunamadı"
        message={hata}
        onRetry={() => void load(true)}
        retrying={loading}
        testId="internet-hata"
      />
    );
  }
  if (!data) {
    return <LoadingLogo compact />;
  }
  const tanimsiz = filolar.filter((f) => !f.hosts.length);
  const olculenVar = filolar.some((f) => f.sunucular.some((s) => s.durum === 'olculdu'));

  return (
    <div className="space-y-3 min-w-0" data-testid="internet-envanter">
      <div className="flex flex-wrap items-center gap-2">
        <div className="text-sm font-semibold">Internet envanteri</div>
        {data.generatedAt && (
          <GuncellemeRozeti etiket="hesaplandı" tarih={fmtDateTime(data.generatedAt)} />
        )}
        <button
          type="button"
          onClick={() => void load(true)}
          className="ml-auto px-2.5 py-1.5 text-xs border rounded-lg"
          style={{ borderColor: 'var(--border)' }}
        >
          <ArrowPathIcon className={`w-3.5 h-3.5 inline ${loading ? 'animate-spin' : ''}`} /> Yenile
        </button>
      </div>
      <div className="text-[11px]" style={{ color: SOLUK }} data-testid="internet-kapsam">
        Yalnız yeni PROD internet Nginx sunucuları; her servis ayrı sekme. QA, Test, Development ve
        Education şimdilik kapsam dışı: bu ortamlar için sayı yazılmaz.
      </div>
      {tanimsiz.length > 0 && (
        <Note tone="warning" title="Filo tanımlı değil">
          {tanimsiz.length === filolar.length || !filolar.length
            ? 'Internet Nginx sunucu listesi kurum ayarında yok; servisler ölçülemedi.'
            : `${tanimsiz[0].id === 'glomo' ? 'Glomo' : 'Glomo dışı servislerin'} sunucu listesi kurum ayarında yok; o servisler ölçülemedi.`}
        </Note>
      )}

      {sayfalar.length ? (
        <>
          <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Servis">
            {sayfalar.map((s) => {
              const etkin = sayfa?.id === s.id;
              return (
                <button
                  key={s.id}
                  type="button"
                  role="tab"
                  aria-selected={etkin}
                  onClick={() => setSecili(s.id)}
                  title={`${fmtNumber(s.locationSayisi)} location · ${fmtNumber(s.uygulamaSayisi)} uygulama`}
                  className="px-2.5 py-1 text-xs rounded-md border"
                  style={{
                    borderColor: etkin ? 'var(--accent)' : 'var(--border-subtle)',
                    background: etkin ? 'var(--accent-bg)' : 'var(--bg-surface)',
                    color:
                      s.servis === I.SERVIS_COZULEMEDI
                        ? 'var(--status-warning-text)'
                        : 'var(--text-primary)'
                  }}
                >
                  {s.ad}{' '}
                  <span className="tabular-nums" style={{ color: SOLUK }}>
                    · {fmtNumber(s.locationSayisi)} location
                  </span>
                </button>
              );
            })}
          </div>
          {sayfa && <ServisSayfasi sayfa={sayfa} ozet={ozet} />}
        </>
      ) : (
        filolar.some((f) => f.hosts.length) && (
          <Note tone="warning" title="Servis bulunamadı">
            {olculenVar
              ? "Ölçülen sunucularda servis vhost'u (conf.d/<SERVİS>-<ORTAM>.conf) bulunamadı."
              : 'Hiçbir sunucu ölçülemedi; servis listesi çıkarılamadı.'}
          </Note>
        )
      )}
    </div>
  );
}

function ServisSayfasi({ sayfa, ozet }: Readonly<{ sayfa: I.Sayfa; ozet: OzetDurumu }>) {
  const bagOf = (r: I.Satir['r']): I.OzetBagi => {
    if (ozet.durum === 'yukleniyor') {
      return { durum: 'yukleniyor' };
    }
    if (ozet.durum === 'hata') {
      return { durum: 'hata', sebep: ozet.sebep };
    }
    const s = I.ozetSatiriBul(r, ozet.harita);
    return s ? { durum: 'satir', satir: s } : { durum: 'satir-yok' };
  };
  // İstek uygulama toplamıdır: aynı uygulamanın sonraki satırları sayıyı tekrar etmez.
  const tekrar = I.istekTekrarlari(sayfa.satirlar);
  const satirlar = sayfa.satirlar.map((s) => {
    const bag = bagOf(s.r);
    return {
      s,
      bag,
      esitlik: I.esitlikKarari(s.r, s.hostlar),
      sinif: I.sinifKarari(bag)
    };
  });
  // I58: birim sekme başlığındaki gibi tekil location (aynı location'daki birden çok uygulama bir kez).
  const filoEsit = I.locationEsitligi(
    satirlar.map((x) => ({ location: x.s.location, esitlik: x.esitlik }))
  );
  const intranetSayisi = new Set(
    satirlar
      .filter((x) => x.bag.durum === 'satir' && x.bag.satir.agSinifi?.deger === 'intranet')
      .map((x) => x.s.r.key)
  ).size;
  return (
    <div className="space-y-2" data-testid={`internet-sayfa-${sayfa.id}`}>
      <div
        className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px]"
        style={{ color: 'var(--text-secondary)' }}
      >
        <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>
          {sayfa.ad}
        </span>
        <span>
          <span className="tabular-nums">{fmtNumber(sayfa.locationSayisi)}</span> location ·{' '}
          <span className="tabular-nums">{fmtNumber(sayfa.uygulamaSayisi)}</span> uygulama ·{' '}
          <span className="tabular-nums" title={sayfa.hostlar.join(', ')}>
            {fmtNumber(sayfa.hostlar.length)}
          </span>{' '}
          sunucu
        </span>
        {filoEsit && <KararHucre k={filoEsit} testId="filo-esitligi" />}
        {intranetSayisi > 0 && (
          <span style={{ color: 'var(--status-danger)' }} data-testid="internet-intranet-sayi">
            {fmtNumber(intranetSayisi)} uygulamanın sınıfı intranet (internet filosunda olmamalı)
          </span>
        )}
      </div>
      {sayfa.servis === I.SERVIS_COZULEMEDI && (
        <div
          className="text-[11px]"
          style={{ color: SOLUK }}
          data-testid="internet-cozulemedi-notu"
        >
          Servis adı tanımdan çözülemeyen tanımlar: Glomo dışı sunucularda uygulamanın kendi vhost'u
          (conf.d/&lt;uygulama&gt;-&lt;namespace&gt;.conf) ya da hiçbir servis vhost'una
          bağlanamayan kurulum. Servis adı uydurulmaz.
        </div>
      )}
      {sayfa.olculemeyen.length > 0 && (
        <div
          className="text-[11px]"
          style={{ color: 'var(--status-warning-text)' }}
          data-testid="internet-olculemeyen"
          title={sayfa.olculemeyen.map((o) => `${o.host}: ${o.neden || '?'}`).join('\n')}
        >
          {fmtNumber(sayfa.olculemeyen.length)} sunucu ölçülemedi (
          {sayfa.olculemeyen.map((o) => o.host).join(', ')}); bu sunucularda eşitlik söylenmez.
        </div>
      )}
      {satirlar.length === 0 ? (
        <div className="text-[11px]" style={{ color: SOLUK }} data-testid="internet-bos">
          {bosMetni(sayfa)}
        </div>
      ) : (
        <TableShell maxHeight="36rem">
          <thead>
            <tr>
              <Th>Location</Th>
              <Th>Uygulama</Th>
              <Th>Sürüm</Th>
              <Th>Eşitlik</Th>
              <Th>OpenShift sürümü</Th>
              <Th align="right">Nginx'te istek (7 gün)</Th>
              <Th>OpenShift passthrough isteği</Th>
              <Th>CORS</Th>
              <Th>NO_CACHE</Th>
            </tr>
          </thead>
          <tbody>
            {satirlar.map(({ s, bag, esitlik, sinif }) => (
              <tr
                key={s.id}
                className="border-t"
                style={{ borderColor: 'var(--border-subtle)' }}
                data-testid="internet-satir"
              >
                <Td className="font-mono whitespace-nowrap">
                  {s.location ?? <span style={{ color: SOLUK }}>—</span>}
                </Td>
                <Td className="whitespace-nowrap">
                  <span className="font-mono">
                    <span style={{ color: SOLUK }}>{s.r.ns}/</span>
                    {s.r.app}
                  </span>{' '}
                  <span className="text-[10px]">
                    <KararHucre k={sinif} testId="sinif" />
                  </span>
                  {s.kaynak && (
                    <span
                      className="ml-1 text-[10px]"
                      style={{ color: SOLUK }}
                      data-testid="satir-kaynak"
                    >
                      {I.kaynakNotu(s.kaynak === 'kendi-vhost' ? '@host' : '?')}
                    </span>
                  )}
                </Td>
                <Td>
                  <SurumHucre k={I.surumKarari(s.r, s.hostlar)} />
                </Td>
                <Td>
                  <KararHucre k={esitlik} testId="esitlik" />
                  <EsitleDugmesi
                    satir={bag.durum === 'satir' ? bag.satir : null}
                    kapsam={sayfa.filolar}
                  />
                </Td>
                <Td>
                  <OcpHucre k={ocpKarari(bag, 'prod')} />
                </Td>
                <Td align="right">
                  <KararHucre
                    k={
                      tekrar.has(s.id)
                        ? I.istekTekrarKarari(tekrar.get(s.id) ?? null)
                        : I.istekKarari(bag)
                    }
                    testId="istek"
                    sayi
                  />
                </Td>
                <Td>
                  <KararHucre k={I.passthroughKarari(bag)} testId="passthrough" />
                </Td>
                <Td>
                  <KararHucre k={I.corsKarari(s.r.cors, s.r.hucreler)} testId="cors" />
                </Td>
                <Td>
                  <KararHucre k={I.noCacheKarari(s.r.noCache, s.r.hucreler)} testId="nocache" />
                </Td>
              </tr>
            ))}
          </tbody>
        </TableShell>
      )}
      <EksikLocationlar e={sayfa.eksik} />
    </div>
  );
}

/**
 * Satırı olmayan servis sayfasının notu. Ölçülemeyen yeni sunucu varken "yok" denmez; servis vhost'u varsa ama SPA
 * uygulaması tanımlı değilse "location'ı yok" denmez (vhost'un SPA dışı location'ları olabilir).
 */
function bosMetni(sayfa: I.Sayfa): string {
  if (sayfa.yeniVar) {
    return "Bu servisin yeni sunuculardaki vhost'unda SPA uygulama tanımı yok.";
  }
  const kismi = sayfa.olculemeyen.length > 0;
  return kismi
    ? 'Ölçülen yeni sunucularda bu servisin vhost\'u yok; ölçülemeyen sunucular için "yok" denmez.'
    : "Bu servisin yeni sunucularda vhost'u yok (location'larının hepsi eski filoda).";
}

/** Yeni yer metni: '@host' kendi vhost'u, öteki servis adı. */
const yerMetni = (y: readonly string[]) =>
  y.map((x) => (x === '@host' ? "kendi vhost'unda" : `${I.servisAdi(x)} servisinde`)).join(', ');

/** I38: eski filoda olup yeni sunucularda eksik location'lar (SPA kuralına bakılmadan). */
function EksikLocationlar({ e }: Readonly<{ e: I.EksikListesi }>) {
  if (e.durum === 'uygulanamaz') {
    return null;
  }
  const baslik = (
    <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>
      Eski filoda olup yeni sunucularda eksik location'lar
    </span>
  );
  if (e.durum === 'tanimsiz') {
    return (
      <div className="text-[11px]" style={{ color: SOLUK }} data-testid="eksik-location">
        {baslik}: eski filonun sunucu listesi kurum ayarında yok; karşılaştırılamadı.
      </div>
    );
  }
  if (e.durum === 'olculemedi') {
    return (
      <div className="text-[11px]" data-testid="eksik-location" title={e.ipucu}>
        {baslik}:{' '}
        <span style={{ color: 'var(--status-warning-text)' }}>
          ölçülemedi (eski ya da yeni filonun dökümü yok); "eksik yok" denmez.
        </span>
      </div>
    );
  }
  const baskaYerde = e.satirlar.filter((x) => x.yeniYer.length).length;
  return (
    <div className="space-y-1" data-testid="eksik-location">
      <div
        className="text-[11px]"
        style={{ color: 'var(--text-secondary)' }}
        title="Yalnız servis vhost'larının location'ları karşılaştırılır; uygulamanın kendi vhost'u karşılaştırmaya girmez. Uygulaması yeni sunucuda başka yerde tanımlı location yine eksiktir (servis vhost'unda yol yok), ama uygulama kurulu değil sanılmaz."
      >
        {baslik}:{' '}
        <span className="tabular-nums" data-testid="eksik-sayi">
          {fmtNumber(e.satirlar.length)}
        </span>{' '}
        {baskaYerde > 0 && (
          <span data-testid="eksik-baska-yerde">
            ({fmtNumber(baskaYerde)} tanesinin uygulaması yeni sunucularda başka yerde tanımlı){' '}
          </span>
        )}
        <span style={{ color: SOLUK }}>
          (eski filoda bu serviste {fmtNumber(e.eskiLocation)} location)
        </span>
        {e.durum === 'kismi' && (
          <span
            className="ml-1"
            style={{ color: 'var(--status-warning-text)' }}
            data-testid="eksik-kismi"
          >
            · ölçülemeyen sunucu: {e.olculemeyen.join(', ')}; liste eksik olabilir
          </span>
        )}
      </div>
      {e.satirlar.length > 0 && (
        <TableShell maxHeight="20rem">
          <thead>
            <tr>
              <Th>Location</Th>
              <Th>Eski filodaki hedef</Th>
              <Th>Eksik olduğu yeni sunucular</Th>
              <Th>Uygulama yeni sunucularda</Th>
            </tr>
          </thead>
          <tbody>
            {e.satirlar.map((x) => (
              <tr
                key={x.location}
                className="border-t"
                style={{ borderColor: 'var(--border-subtle)' }}
                data-testid="eksik-satir"
              >
                <Td className="font-mono whitespace-nowrap">{x.location}</Td>
                <Td className="font-mono">
                  {x.hedefler.length ? (
                    x.hedefler.join(', ')
                  ) : (
                    <span style={{ color: SOLUK }}>—</span>
                  )}
                </Td>
                <Td title={x.eksikHostlar.join(', ')}>
                  {x.tumunde ? 'hepsinde' : x.eksikHostlar.join(', ')}
                </Td>
                <Td>
                  {x.yeniYer.length ? (
                    <span data-testid="eksik-yeni-yer">{yerMetni(x.yeniYer)}</span>
                  ) : (
                    <span style={{ color: SOLUK }}>—</span>
                  )}
                </Td>
              </tr>
            ))}
          </tbody>
        </TableShell>
      )}
    </div>
  );
}
