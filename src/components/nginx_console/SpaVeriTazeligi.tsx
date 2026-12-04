// src/components/nginx_console/SpaVeriTazeligi.tsx — Nginx Hub › SPA Uygulamaları sayfasının tepesindeki VERİ
// TAZELİĞİ satırı (kullanıcı kararı P1, 2026-12-04). Kabuk (NginxSpaBirlesik) çizer; her bölümde görünür.
//
// Tek satır: sayfayı besleyen üç AWX işi adıyla ve son koşusuyla (SPA Applications, SPA Route Metrics Prometheus,
// SPA Route Metrics Dynatrace) + Nginx Hub dökümü (sunucu sayısı, en eski döküm yaşı); bayat olan sarı. Eski iki
// kaynak notu ('spa' sekme notu ve Envanter'in döküm notu) bunun yerine kalktı.
//
// Altında YALNIZ SORUN VARSA kısa uyarı satırları: veri sağlığı kaynakları (Bulgular ile aynı liste), SPA keşfinin
// kapsamı (taranamayan / kısmi / önceki koşudan cluster), eşleşme kanıtı (ad benzerliği oranı), kapsam dışı
// uygulamalar (SPA olmayan, platform namespace'i), reverse proxy kaynakları ve filo uyarıları. Bunlar Uygulamalar'ın
// "Tarama kapsamı ve veri notları" katlanırından, Özet'in keşif notundan ve Envanter'in filo uyarılarından taşındı.
//
// Veri: GET /spa-discovery/envanter/ozet?tazelik=1 (özetle aynı hesap, 60 sn bellek; satırlar gelmez). Bir bölümün
// "Yenile"si özet hesabını tazeleyince (spaOzetTazelendiDinle) satır da yeniden okunur: bölüm ile satır aynı hesabı
// gösterir. Ölçülemeyen zaman "okunamadı" yazar; sayı gelmeyen not çizilmez ("0" yazılmaz).
import React, { useEffect, useState } from 'react';
import { ExclamationTriangleIcon } from '@heroicons/react/24/outline';
import { useAsyncEffect } from '@/hooks/useAsyncEffect';
import { GuncellemeRozeti } from '@/components/common/GuncellemeRozeti';
import { fmtNumber } from '@/utils/datetime';
import {
  nginxConsoleApi,
  spaOzetTazelendiDinle,
  type NgSpaCoverage,
  type NgSpaRpHost,
  type NgSpaRpKapsam,
  type SpaKesifNotlari,
  type SpaTazelikYanit
} from '@/api/nginxConsoleApi';
import * as T from './spaVeriTazeligiSaf';

const nf = (n: number) => fmtNumber(n);
const SOLUK = 'var(--text-muted)';

type Durum =
  | { durum: 'yukleniyor' }
  | { durum: 'hata'; sebep: string }
  | { durum: 'hazir'; d: SpaTazelikYanit };

export default function SpaVeriTazeligi() {
  const [s, setS] = useState<Durum>({ durum: 'yukleniyor' });
  // Bölümün "Yenile"si sunucu hesabını tazeledi: satır aynı hesabı yeniden okur (önceki değer okunurken kalır).
  const [surum, setSurum] = useState(0);
  useEffect(() => spaOzetTazelendiDinle(() => setSurum((n) => n + 1)), []);
  useAsyncEffect(
    async (alive) => {
      try {
        const r = await nginxConsoleApi.spaVeriTazeligi();
        if (!alive()) {
          return;
        }
        setS(
          r.ok
            ? { durum: 'hazir', d: r }
            : { durum: 'hata', sebep: r.message || 'Veri tazeliği okunamadı.' }
        );
      } catch (e) {
        if (alive()) {
          setS({ durum: 'hata', sebep: e instanceof Error ? e.message : String(e) });
        }
      }
    },
    [surum]
  );

  const vs = s.durum === 'hazir' ? s.d.veriSagligi : null;
  return (
    <section className="space-y-1 min-w-0" data-testid="spa-veri-tazeligi">
      <div
        className="flex flex-wrap items-center gap-1.5 text-[11px] min-w-0"
        style={{ color: 'var(--text-secondary)' }}
        data-testid="spa-tazelik-satiri"
      >
        <span className="font-semibold">Veri tazeliği:</span>
        {s.durum === 'yukleniyor' ? (
          <span style={{ color: SOLUK }}>yükleniyor…</span>
        ) : (
          <>
            {T.VERI_ISLERI.map((is) => (
              <Zaman key={is.id} ad={is.ad} z={T.isZamani(is, vs)} testId={`tazelik-${is.id}`} />
            ))}
            <Zaman
              ad="Nginx Hub dökümü"
              z={T.dokumOzeti(vs, s.durum === 'hazir' ? s.d.filo?.haric : undefined)}
              testId="tazelik-dokum"
            />
          </>
        )}
      </div>
      {s.durum === 'hata' && (
        <Uyari tehlike testId="tazelik-hata">
          Veri tazeliği okunamadı: {s.sebep}
        </Uyari>
      )}
      {s.durum === 'hazir' && <Uyarilar d={s.d} />}
    </section>
  );
}

/** İşin zamanı: taze ise hafif vurgulu rozet; bayat / okunamadı sarı. */
function Zaman({ ad, z, testId }: Readonly<{ ad: string; z: T.IsZamani; testId: string }>) {
  if (!z.bayat) {
    return (
      <span data-testid={testId} data-bayat="0">
        <GuncellemeRozeti etiket={ad} tarih={z.metin} title={z.ipucu} />
      </span>
    );
  }
  return (
    <span
      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border whitespace-nowrap"
      style={{
        background: 'var(--status-warning-bg)',
        borderColor: 'var(--status-warning)',
        color: 'var(--status-warning-text)'
      }}
      title={z.ipucu}
      data-testid={testId}
      data-bayat="1"
    >
      <ExclamationTriangleIcon className="w-3 h-3 flex-shrink-0" aria-hidden="true" />
      {ad} <span className="font-semibold tabular-nums">{z.metin}</span>
    </span>
  );
}

/** Kısa uyarı satırı. `soluk`: bilgi (sorunun kapsamı), sarı değil. */
function Uyari({
  children,
  tehlike = false,
  soluk = false,
  title,
  testId
}: Readonly<{
  children: React.ReactNode;
  tehlike?: boolean;
  soluk?: boolean;
  title?: string;
  testId?: string;
}>) {
  let renk = 'var(--status-warning-text)';
  if (tehlike) {
    renk = 'var(--status-danger-text)';
  } else if (soluk) {
    renk = SOLUK;
  }
  return (
    <div
      className="text-[11px] leading-snug min-w-0"
      style={{ color: renk }}
      title={title}
      data-testid={testId}
    >
      {children}
    </div>
  );
}

function Uyarilar({ d }: Readonly<{ d: SpaTazelikYanit }>) {
  const vs = d.veriSagligi;
  const kaynaklar = T.tazeOlmayanKaynaklar(vs);
  // Keşif taze değilse sayıların neden eski / eksik olabileceği (eski Özet notu); bayatsa kapsam satırı ayrıca hangi
  // cluster'ların güncel olmadığını söyler, iş koşmayı bıraktıysa not son koşu gününü verir.
  const kesifNotu = T.kesifSaglikNotu(vs.kesif);
  return (
    <div className="space-y-0.5 min-w-0" data-testid="spa-tazelik-uyarilari">
      {kaynaklar.length > 0 && (
        <Uyari testId="tazelik-kaynaklar">
          Veri: {vs.ozet.taze}/{vs.ozet.toplam} kaynak taze —{' '}
          {kaynaklar.map((id, i) => (
            <span key={id} title={T.kaynakIpucu(id, vs)}>
              {i > 0 && ' · '}
              {T.VERI_KAYNAK_ADI[id]}: <b>{T.kaynakDurumMetni(vs[id].durum)}</b>
            </span>
          ))}
        </Uyari>
      )}
      {kesifNotu && <Uyari testId="tazelik-kesif-notu">{kesifNotu}</Uyari>}
      {d.kesifNotlari && <KesifNotlari n={d.kesifNotlari} />}
      <FiloUyarilari filo={d.filo} />
    </div>
  );
}

const DURUM_ETIKETI: Record<string, string> = {
  ok: 'tarandı',
  kismi: 'kısmi',
  login: 'giriş yapılamadı',
  hata: 'taranamadı',
  erisilemedi: 'sonuç gelmedi',
  bilinmiyor: 'durum bilinmiyor'
};

/** Keşif taramasının notları: kapsam, eşleşme kanıtı, kapsam dışı, reverse proxy kaynakları. */
function KesifNotlari({ n }: Readonly<{ n: SpaKesifNotlari }>) {
  // ── ESLESME KANITI ORANI (kullanici bulgusu 2026-10-08) ─────────────────────────────
  // `selector` = servis selector'u okundu, route'un arkasindaki is yuku KESIN.
  // `ad`       = servis OKUNAMADI, servisle ayni adi tasiyan is yukune dusuldu - ZAYIF.
  // ''         = hic eslesmedi.
  const bm = n.byMatch || {};
  const bmSelector = bm.selector || 0;
  const bmAd = bm.ad || 0;
  const bmOlculen = bmSelector + bmAd;
  // YUZDE YALNIZ ESLESENLER UZERINDEN: eslesmeyenleri paydaya koymak "kanit kalitesi"
  // sorusunu "kapsam" sorusuyla karistirirdi; eslesmeyen sayisi ayrica gosteriliyor.
  const bmAdYuzde = bmOlculen > 0 ? Math.round((bmAd / bmOlculen) * 1000) / 10 : null;
  // TARAMA EKSIGI: "adi kurala uymayan SPA yok" cumlesi ancak tam taramada nitelemesiz soylenir.
  const cv = n.coverage;
  const eksikTarama = [
    cv && cv.failed > 0 ? `${nf(cv.failed)} cluster taranamadı` : '',
    cv && cv.partial > 0 ? `${nf(cv.partial)} cluster kısmi tarandı` : '',
    cv && (cv.error || (!cv.measured && (n.uygulama || 0) > 0)) ? 'cluster kapsamı bilinmiyor' : ''
  ]
    .filter(Boolean)
    .join(', ');
  const spaDegil = n.spaDegil || 0;
  const platform = n.platformHidden?.routes ? n.platformHidden : null;
  return (
    <>
      {cv && <Kapsam k={cv} eksikTarama={eksikTarama} />}
      {/* KANIT ZEMINI: 'ad' esleşmesi baskınsa bunu SOYLE. "12.458 SPA" ile "12.458 SPA, cogu ad benzerligine
          dayali" ayni guven duzeyinde okunmasin. */}
      {bmAdYuzde != null && bmAd > 0 && (
        <div
          className="text-[11px] leading-snug"
          style={
            bmAdYuzde >= 50
              ? { color: 'var(--status-warning-text)' }
              : { color: 'var(--text-muted)' }
          }
          data-testid="tazelik-eslesme"
        >
          <b>Eşleşme kanıtı:</b> {nf(bmSelector)} satır servis <b>selector</b>’ü ile (kesin),{' '}
          {nf(bmAd)} satır yalnız <b>ad benzerliği</b> ile (zayıf — %{bmAdYuzde})
          {bm[''] ? `, ${nf(bm[''])} satır hiç eşleşmedi` : ''}.
          {bmAdYuzde >= 50 && (
            <>
              {' '}
              Servis okunamadığı için route’lar servisle aynı adı taşıyan iş yüküne bağlandı;
              <b> yanlış iş yüküne</b> bakılmış olabilir. Düzeltmesi kod değil <b>yetki</b>:{' '}
              <code>services</code> (get/list) okuma izni.
            </>
          )}
        </div>
      )}
      {(spaDegil > 0 || platform) && (
        <Uyari soluk testId="tazelik-kapsam-disi">
          Listelere girmeyen:{' '}
          {spaDegil > 0 && (
            <span data-testid="spa-degil-notu">
              {nf(spaDegil)} uygulama SPA değil (route'unun ardındaki iş yükünde nginx yok)
            </span>
          )}
          {spaDegil > 0 && platform && ' · '}
          {platform && (
            <span title="openshift-*, kube-*, default: konsol, oauth, monitoring gibi platform route'ları; uygulama değil">
              OpenShift platform namespace'leri kapsam dışı ({nf(platform.namespaces)} namespace,{' '}
              {nf(platform.routes)} route)
            </span>
          )}
          .
        </Uyari>
      )}
      {n.rpKapsam && <RpKaynaklari k={n.rpKapsam} />}
    </>
  );
}

/**
 * CLUSTER KAPSAMI (2026-10-01, ilk üretim koşusu): 43 cluster'ın 27'si hiç veri üretmedi ama ekran yalnız "0 SPA"
 * diyordu. "Taranamadı" ile "SPA'sı yok" AYRILIR; yalnız sorunlu cluster varsa tek satır, ayrıntısı ipucunda.
 */
function Kapsam({ k, eksikTarama }: Readonly<{ k: NgSpaCoverage; eksikTarama: string }>) {
  if (k.error) {
    return (
      <Uyari testId="tazelik-kapsam">
        SPA keşfinin cluster kapsamı ölçülemedi: {k.error} — hangi cluster'ların taranamadığı şu an
        bilinmiyor.
      </Uyari>
    );
  }
  if (!k.measured) {
    return (
      <Uyari soluk testId="tazelik-kapsam">
        Cluster tarama durumu kaydı yok (yükleyicinin eski sürümüyle yüklenmiş veri) — hangi
        cluster'ların taranamadığı bilinmiyor.
      </Uyari>
    );
  }
  const sorunlu = k.clusters.filter((c) => c.bucket !== 'guncel');
  if (!sorunlu.length) {
    return null;
  }
  const ipucu = sorunlu
    .map((c) => {
      const e =
        c.bucket === 'onceki'
          ? `son koşuya dahil değildi (son tarama ${c.runDate})`
          : DURUM_ETIKETI[c.status] || DURUM_ETIKETI.bilinmiyor;
      let veri = `veri ${c.dataDate}`;
      if (c.noData) {
        veri = 'ekranda verisi yok';
      } else if (c.stale) {
        veri = `ekrandaki veri ${c.dataDate} tarihli, önceki koşudan`;
      }
      return `${c.cluster}: ${e}; ${veri}${c.reason ? `; ${c.reason}` : ''}`;
    })
    .join('\n');
  const adlar = sorunlu.slice(0, 5).map((c) => c.cluster);
  return (
    <Uyari tehlike={k.failed > 0} title={ipucu} testId="tazelik-kapsam">
      SPA keşfi kapsamı ({nf(k.total)} cluster): {nf(k.ok)} son koşuda tam tarandı
      {eksikTarama ? ` · eksik: ${eksikTarama}` : ''}
      {k.older > 0 && <> · {nf(k.older)} önceki koşudan</>}
      {k.unknown > 0 && <> · {nf(k.unknown)} durumu bilinmiyor</>}
      {k.noData > 0 && <> ({nf(k.noData)} cluster’ın ekranda hiç verisi yok)</>} —{' '}
      <span className="font-mono">{adlar.join(', ')}</span>
      {sorunlu.length > adlar.length && ` +${nf(sorunlu.length - adlar.length)}`}
    </Uyari>
  );
}

/** Tablo durumu + tarih: "2026-10-01" | "tablo yok" | "okunamadı". */
const kaynakMetni = (durum: string | undefined, tarih: string) => {
  if (durum === 'yok') {
    return 'tablo yok';
  }
  if (durum === 'okunamadi') {
    return 'okunamadı';
  }
  return tarih || 'satır yok';
};
const kovaToplam = (k?: NgSpaRpHost['kova']) => (k ? k.eslesmeyen + k.ip + k.alansiz : 0);

/**
 * REVERSE PROXY KAYNAKLARI: "ölçülemedi"nin NEREDEN geldiği. Bir ortamın "tanımsız" sayısı yalnız o ortamın tüm RP
 * sunucuları taranmışsa anlamlıdır; yalnız sorun varsa satır.
 */
function RpKaynaklari({ k }: Readonly<{ k: NgSpaRpKapsam }>) {
  const t = k.tablolar || ({} as NgSpaRpKapsam['tablolar']);
  const hostlar = k.hostlar || [];
  const eksikler = Object.entries(k.taranmayan || {});
  const cozulemeyen = Object.entries(k.cozulemeyen || {}).filter(([, n]) => n > 0);
  const hedefYok = Object.entries(k.hedefCozulemeyen || {}).filter(([, n]) => n > 0);
  // YENI PROD host kipi: o gun hicbir sunucuda '@' satiri yoksa dizin tanimlari olculmez.
  const yeniProd = hostlar.filter((h) => h.rol === 'prod-yeni');
  const hostKipiYok = t.trf === 'var' && k.hostKipi === false && yeniProd.length > 0;
  const kovali = hostlar.filter((h) => kovaToplam(h.kova) > 0);
  const tabloSorunu = (['cfg', 'dir', 'trf', 'ups'] as const).some(
    (x) => t[x] === 'yok' || t[x] === 'okunamadi'
  );
  const tarih = `config ${kaynakMetni(t.cfg, k.configTarih)} · dizin ${kaynakMetni(t.dir, k.dizinTarih)} · trafik ${kaynakMetni(t.trf, k.trafikTarih)} · upstream ${kaynakMetni(t.ups, k.upsTarih)}`;
  return (
    <>
      {(tabloSorunu || k.proxyKolonu === false) && (
        <Uyari testId="tazelik-rp-tablo">
          Reverse proxy kaynakları: {tarih}
          {k.proxyKolonu === false && ' · proxy kolonları yok (PROD "tanımsız" denmiyor)'}
        </Uyari>
      )}
      {eksikler.map(([env, l]) => (
        <Uyari key={env} title={tarih}>
          {l.join(', ')} son taramada yok → {env} için "tanımsız" ve "RP isteği yok" denmiyor
          (ölçülemedi / kısmi).
        </Uyari>
      ))}
      {k.dizinFarkli && (
        <Uyari>
          Dizin taraması (Nginx_Intranet_Audit {k.dizinTarih || '?'}) config taramasından (
          {k.configTarih || '?'}) farklı günden → yeni PROD sunucuları o gün taranmış sayılmıyor;
          PROD için "tanımsız" denmiyor (ölçülemedi).
        </Uyari>
      )}
      {hedefYok.length > 0 && (
        <Uyari>
          Gerçek arka ucu bulunamayan upstream takma adlı proxy tanımı:{' '}
          {hedefYok.map(([e, n]) => `${e} ${nf(n)}`).join(' · ')} (upstream{' '}
          {kaynakMetni(t.ups, k.upsTarih)}) → bu ortamlarda "tanımsız" denmiyor (ölçülemedi).
        </Uyari>
      )}
      {hostKipiYok && (
        <Uyari soluk testId="rp-host-kipi-yok">
          Yeni PROD uygulama vhost'ları için host kipi ölçümü yok (trafik taramasında '@' satırı
          üretilmedi) → dizin tanımlarının RP isteği "ölçüm kaynağı yok".
        </Uyari>
      )}
      {kovali.length > 0 && (
        <Uyari soluk>
          Hiçbir uygulamaya yazılamayan RP isteği (7 gün):{' '}
          {kovali.map((h) => `${h.host} ${nf(kovaToplam(h.kova))}`).join(' · ')} — bu sunuculardaki
          uygulamaların 0 isteği alt sınırdır (kısmi).
        </Uyari>
      )}
      {k.envanterOkunamadi && (
        <Uyari>
          Route envanteri okunamadı — "Route envanteri" ve Ağ çapraz kontrolü ölçülemedi.
        </Uyari>
      )}
      {k.dynatraceOkunamadi && (
        <Uyari>Dynatrace ölçümü okunamadı — "Uygulama isteği" tüm satırlarda ölçülemedi.</Uyari>
      )}
      {cozulemeyen.length > 0 && (
        <Uyari soluk>
          Keşifteki hiçbir uygulamaya bağlanamayan RP tanımı:{' '}
          {cozulemeyen.map(([e, n]) => `${e} ${nf(n)}`).join(' · ')}
          {k.belirsiz > 0 && <> · {nf(k.belirsiz)} belirsiz (birden çok aday)</>} (keşfe girmeyen
          cluster, API ya da özel alan adı olabilir).
        </Uyari>
      )}
    </>
  );
}

/**
 * Üç SPA filosunun (Glomo / Non-Glomo / Intranet) kurum ayarı uyarıları (server/nginx-console/filolar.cjs): ayar
 * okunamadıysa, aynı sunucu iki filodaysa, filo boşsa ya da sunucu sayısı beklenenden farklıysa. Filo dışında kalan
 * sunucular sorun değil (bilgi): satır çizmez, Nginx Hub dökümü ipucundadır (dokumOzeti).
 */
function FiloUyarilari({ filo }: Readonly<{ filo: SpaTazelikYanit['filo'] }>) {
  if (!filo) {
    return null;
  }
  const { hata, uyarilar } = filo;
  if (!hata && uyarilar.length === 0) {
    return null;
  }
  return (
    <div className="space-y-0.5" data-testid="filo-uyarilari">
      {hata && <Uyari tehlike>Filo listesi kurum ayarından okunamadı: {hata}</Uyari>}
      {uyarilar.map((u) => (
        <Uyari key={`${u.kod}-${u.host || u.filo}`}>{T.filoUyariMetni(u)}</Uyari>
      ))}
    </div>
  );
}
