// src/components/server_hub/RebootKontroluTab.tsx — Server Hub > Reboot Kontrolü (2026-10-08).
//
// Kullanıcı: "Çalışma öncesi ve sonrası çalıştıralım, sunucunun sorunsuz olduğundan emin olalım."
// Kural (kullanıcı, "mesele çok basit"): Nginx / Red Hat Apache / IBM Apache / CTG / JBoss 7 / JBoss 8 / WAS
// reboot öncesi çalışıyorduysa sonra da çalışmalı (kapalıysa açılır). JBoss ve WAS JVM'lerinde önce çalışıp
// kapanan açılır, önce yokken çalışan kapatılır — tek JVM. 2026-11-15 ("nasıl bulduysan öyle bırak"): reboot öncesi
// çalışmayan ÜRÜN de kapatılır (onay penceresi bunu kalın uyarıyla söyler). Python vb. izlenmez. Ekran ürün başına:
// "çalışıyordu → çalışıyor ✓". Ölçülemeyen sunucu sorunsuz SAYILMAZ.
// v4 (2026-11-16, rapor yöneticiye gidiyor): tek nedeni önce-boş olan sunucu uyarı değil, nötr "Karşılaştırma dışı";
// yönetici özeti ve sunucu↔komut köprüsü sunucudan (reboot-check.cjs yoneticiOzeti / komutSayaci) gelir.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowPathIcon,
  CameraIcon,
  ChevronRightIcon,
  WrenchScrewdriverIcon,
  CheckCircleIcon,
  ExclamationTriangleIcon,
  DocumentTextIcon,
  InformationCircleIcon
} from '@heroicons/react/24/outline';
import {
  rebootCheckApi,
  type RcAlimDurumu,
  type RcAlimIs,
  type RcKayit,
  type RcSunucuSonuc,
  type RcDegerlendirme,
  type RcOtomasyon,
  type RcYonetici,
  type RcSeviye,
  type RcKova
} from '@/api/rebootCheckApi';
import { serverHubApi } from '@/api/serverHubApi';
import { useJobTracker } from '@/contexts/JobTrackerContext';
import { Modal } from '@/components/common/Modal';
import LoadError from '@/components/common/LoadError';
import { fmtDateTime } from '@/utils/datetime';
import { toast } from '@/hooks/useToast';
import { useAsyncEffect } from '@/hooks/useAsyncEffect';
import { useSunucuLimiti, LimitNotu, limitAsildi } from './sunucuLimiti';
import { useSekmeGorunur } from './sekmeGorunurlugu';
import PatchSetAnalizi from './PatchSetAnalizi';
import {
  DURUM,
  SONRA_ACIK,
  URUN_ADI,
  betikEskiBandi,
  betikEtkisi,
  bilgiAyristir,
  goruntuAyristir,
  islemAyristir,
  kapatmaKorunan,
  nedenListesi,
  onceBos,
  onceNesilCevir,
  onceOzeti,
  onceTamamGoruntu,
  rebootOldu,
  sunucuListesi,
  urunTablosu,
  type Durum,
  type IslemSatiri
} from './rebootKontrolu';

// 2026-11-14 (ilk gerçek koşu): önce görüntüsü boş sunucu yeşil gösteriliyordu ve sonra "Sorunsuz" çıkıyordu.
// v3 (2026-11-15 akşam): boş önce görüntüsünde web ürünleri (Nginx/Apache/IHS) yine kapatılır.
// v4 (2026-11-16, kullanıcı seçimi "Her yerde kapat"): boş önce görüntüsünde çalışan HER ürün kapatılır (prod dahil).
const ONCE_BOS_METNI =
  'Önce görüntüsünde izlenen ürün yok — uygulamalar zaten kapalıyken mi alındı? Reboot sonrası kontrol bu sunucuda çalışan her ürünü (Nginx/Apache/IHS/CTG/JBoss/WAS, prod dahil) kapatır; kapatılan her ürün kontrol edilecek.';
// 2026-11-22 (kullanıcı: "büyük sorun varmış gibi gözüküyor, korkutuyor"): önce görüntüsünde boş sunucular kart
// kart sarı uyarı yerine 1. bölümün EN ALTINDA tek, kapalı, gri bir grupta toplanır; uyarı onay penceresinde kalır.
// İnceleme: not duruma göre — reboot sonrası kontrol koştuysa geçmiş zaman, "yeniden alın" denmez. Kaydın TÜM
// sunucuları boşsa (görüntü büyük olasılıkla uygulamalar kapalıyken alındı) grup açık ve uyarı renginde kalır.
function onceBosGrupNotu(sonraOldu: boolean): string {
  return sonraOldu
    ? 'Bu sunucularda reboot öncesi izlenen ürün (Nginx/Apache/IHS/CTG/JBoss/WAS) çalışmıyordu. Reboot sonrası kontrol, burada çalışır bulduğu her ürünü (prod dahil) kapattı; sonuç aşağıda, 2. bölümde.'
    : 'Bu sunucularda reboot öncesi izlenen ürün (Nginx/Apache/IHS/CTG/JBoss/WAS) çalışmıyordu; bu tek başına bir hata değil. Reboot sonrası kontrol, burada çalışır bulduğu her ürünü (prod dahil) kapatıp reboot öncesi haline döndürür ve "Kontrol gerekli" diye işaretler. Uygulamalar aslında açık olmalıysa (ör. görüntü bakım sırasında alındıysa) reboot sonrası kontrolden önce görüntüyü yeniden alın.';
}
/** Kaydın önce görüntüsü boş (BOOT var, izlenen satır yok) sunucuları. */
function bosOnceSunuculari(k: RcKayit): string[] {
  const s = k.once.sonuc?.sunucular || {};
  return k.hosts.filter((h) => !!s[h]?.goruntu_ok && onceBos(goruntuAyristir(s[h]?.goruntu)));
}

const TERMINAL = new Set(['successful', 'failed', 'error', 'canceled']);
const TON: Record<string, { renk: string; zemin: string }> = {
  ok: { renk: 'var(--status-success)', zemin: 'var(--status-success-bg)' },
  warning: { renk: 'var(--status-warning)', zemin: 'var(--status-warning-bg)' },
  danger: { renk: 'var(--status-danger)', zemin: 'var(--status-danger-bg)' },
  info: { renk: 'var(--status-info)', zemin: 'var(--status-info-bg)' },
  muted: { renk: 'var(--text-muted)', zemin: 'var(--bg-elevated)' }
};
const BTN =
  'inline-flex items-center gap-1.5 h-8 px-3 text-xs font-medium rounded-lg border whitespace-nowrap disabled:opacity-40';

function Rozet({ ton, children }: Readonly<{ ton: string; children: React.ReactNode }>) {
  const t = TON[ton] || TON.muted;
  return (
    <span
      className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold"
      style={{ color: t.renk, background: t.zemin }}
    >
      {children}
    </span>
  );
}

// CANLI GOSTERGE (2026-10-09, kullanici: "is calisiyorsa ekranda donen bir simge istiyorum; 'Suruyor'
// kelimesi isin gercekten calisip calismadigini anlamaya yetmiyor"). Donen simge + AWX'in ANLIK durumu
// (kuyrukta / calisiyor / okunamadi) + is numarasi + saniye saniye gecen sure.
function Doner({ renk = 'var(--status-info)' }: Readonly<{ renk?: string }>) {
  return (
    <span
      aria-hidden
      className="inline-block w-3.5 h-3.5 rounded-full border-2 animate-spin motion-reduce:animate-none"
      style={{ borderColor: renk, borderTopColor: 'transparent' }}
    />
  );
}
const AWX_DURUM: Record<string, string> = {
  new: "AWX'te oluşturuldu",
  pending: 'AWX kuyruğunda bekliyor',
  waiting: 'başlamak üzere',
  running: "AWX'te çalışıyor",
  okunamadi: 'AWX okunamadı — yeniden deneniyor',
  numarasiz: "iş numarası bekleniyor; gelmezse AWX'ten kontrol edin"
};
function gecen(bas: string | null | undefined, simdi: number): string {
  if (!bas) {
    return '';
  }
  const s = Math.max(0, Math.floor((simdi - new Date(bas).getTime()) / 1000));
  return s < 60 ? `${s} sn` : `${Math.floor(s / 60)} dk ${String(s % 60).padStart(2, '0')} sn`;
}
function IsCanli({ k }: Readonly<{ k: RcKayit }>) {
  const [simdi, setSimdi] = useState(() => Date.now());
  useEffect(() => {
    const z = window.setInterval(() => setSimdi(Date.now()), 1000);
    return () => globalThis.clearInterval(z);
  }, []);
  const once = k.durum === 'once_kosuyor';
  const jobId = once ? k.once.jobId : k.sonra.jobId;
  const okunamadi = k.awxDurum === 'okunamadi';
  return (
    <div
      role="status"
      aria-live="polite"
      className="flex flex-wrap items-center gap-2 rounded-lg border px-3 py-2 text-[12px]"
      style={{
        borderColor: okunamadi ? 'var(--status-warning)' : 'var(--status-info)',
        background: okunamadi ? 'var(--status-warning-bg)' : 'var(--status-info-bg)'
      }}
    >
      <Doner renk={okunamadi ? 'var(--status-warning)' : 'var(--status-info)'} />
      <b>
        {once ? 'Reboot öncesi görüntü alınıyor' : 'Reboot sonrası kontrol ve düzeltme çalışıyor'}
      </b>
      <span>
        · {k.awxDurum ? AWX_DURUM[k.awxDurum] || `AWX: ${k.awxDurum}` : 'AWX durumu okunuyor…'}
      </span>
      {jobId ? <span style={{ color: 'var(--text-muted)' }}>· iş #{jobId}</span> : null}
      {k.fazBasladi && (
        <span className="tabular-nums" style={{ color: 'var(--text-muted)' }}>
          · {gecen(k.fazBasladi, simdi)}
        </span>
      )}
      <span className="ml-auto text-[11px]" style={{ color: 'var(--text-muted)' }}>
        5 sn'de bir tazelenir
      </span>
    </div>
  );
}

/** Kayit durumu; kosan fazda donen simgeyle (liste ve ayrinti basligi). */
function DurumRozeti({ durum }: Readonly<{ durum: string }>) {
  const d = DURUM[durum];
  return (
    <Rozet ton={d?.ton || 'muted'}>
      <span className="inline-flex items-center gap-1">
        {/_kosuyor$/.test(durum) && <Doner />}
        {d?.etiket || durum}
      </span>
    </Rozet>
  );
}

/** AWX'te (workflow ya da elle) kosan isten alinan kayit (2026-11-17); Portal kaydinda hicbir sey cizilmez. */
function KaynakRozeti({ k }: Readonly<{ k: Pick<RcKayit, 'kaynak' | 'awxWorkflowId'> }>) {
  if (k.kaynak !== 'AWX') {
    return null;
  }
  return (
    <span
      title={
        k.awxWorkflowId
          ? `AWX workflow #${k.awxWorkflowId} içinde çalıştı; Portal sonucu AWX'ten okudu`
          : 'AWX’te Portal dışından çalıştı; Portal sonucu AWX’ten okudu'
      }
    >
      <Rozet ton="muted">AWX{k.awxWorkflowId ? ` · WF #${k.awxWorkflowId}` : ''}</Rozet>
    </span>
  );
}

function sunucuRozeti(d: RcDegerlendirme | undefined) {
  if (!d) {
    return <Rozet ton="muted">—</Rozet>;
  }
  if (d.durum === 'sorunsuz') {
    return <Rozet ton="ok">Sorunsuz</Rozet>;
  }
  if (d.durum === 'sorunlu') {
    return <Rozet ton="danger">{d.kalan} fark kaldı</Rozet>;
  }
  if (d.durum === 'kontrol') {
    return <Rozet ton="warning">Kontrol gerekli</Rozet>;
  }
  // v4: önce görüntüsü boş (tek neden) — uyarı değil, nötr.
  if (d.durum === 'kapsam_disi') {
    return <Rozet ton="muted">Karşılaştırma dışı</Rozet>;
  }
  return <Rozet ton="warning">Ölçülemedi</Rozet>;
}

const DURUM_RENK: Record<Durum, string> = {
  ok: 'var(--status-success)',
  sorun: 'var(--status-danger)',
  bilgi: 'var(--status-warning)'
};
const DURUM_ISARET: Record<Durum, string> = { ok: '✓', sorun: '✗', bilgi: 'i' };

function IslemNotu({ x }: Readonly<{ x?: IslemSatiri }>) {
  if (!x) {
    return null;
  }
  const renk =
    x.sonuc === 'OK'
      ? 'var(--status-success)'
      : x.sonuc === 'FAIL'
        ? 'var(--status-danger)'
        : 'var(--text-muted)';
  const ne = x.islem === 'baslat' ? 'açma' : 'kapatma';
  const sonuc =
    x.sonuc === 'OK'
      ? 'yapıldı'
      : x.sonuc === 'FAIL'
        ? 'BAŞARISIZ'
        : x.sonuc === 'SKIP'
          ? 'gerek kalmadı'
          : '?';
  return (
    <span className="text-[11px]" style={{ color: renk }} title={x.mesaj}>
      {ne} {sonuc}
      {x.sonuc === 'FAIL' && x.mesaj ? ` — ${x.mesaj}` : ''}
    </span>
  );
}

function SunucuSonra({
  host,
  once,
  etkiOnce,
  r,
  d
}: Readonly<{
  host: string;
  once: string[] | undefined;
  etkiOnce: string[] | undefined;
  r: RcSunucuSonuc | undefined;
  d: RcDegerlendirme | undefined;
}>) {
  const [acik, setAcik] = useState(d?.durum !== 'sorunsuz' && d?.durum !== 'kapsam_disi');
  // Eski sürüm önce görüntüsünün JBoss satırları yeni nesil kuralına çevrilir (2026-11-15; sunucu ve betikle aynı).
  const karsi = r?.son_olculdu ? r?.son_goruntu : r?.goruntu;
  const og = goruntuAyristir(onceNesilCevir(once, karsi).satirlar);
  const ig = goruntuAyristir(r?.goruntu);
  const sg = r?.son_olculdu ? goruntuAyristir(r?.son_goruntu) : null;
  const islem = islemAyristir(r?.islemler);
  // 2026-11-15: önce çalışmayan ürün kapatılır; yalnız kapatma kapısının koruduğu ürün "dokunulmadı" der.
  const tablo = urunTablosu(
    og,
    ig,
    sg,
    islem,
    new Set(),
    kapatmaKorunan(once),
    betikEtkisi(etkiOnce, r)
  );
  const hata = bilgiAyristir(r?.plan).filter((b) => b.tur === 'HATA');
  const uyari = d?.neden || [];
  const bilgi = d?.bilgi || [];
  // Boş önce / eski sürüm zaten uyarı satırında yazılıysa plan notlarında tekrar edilmez.
  const neden = nedenListesi(
    r?.plan,
    uyari.length || bilgi.length ? ['BOS', 'ESKI', 'BELIRSIZ'] : []
  );
  const reboot = rebootOldu(og, ig);
  return (
    <div className="rounded-lg border" style={{ borderColor: 'var(--border-subtle)' }}>
      <button
        type="button"
        onClick={() => setAcik((x) => !x)}
        className="w-full flex items-center gap-3 px-3 py-2 text-left"
      >
        <span className="font-mono text-sm font-semibold">{host}</span>
        {sunucuRozeti(d)}
        {reboot === false && <Rozet ton="warning">reboot olmamış görünüyor</Rozet>}
        {d?.otomasyon && (
          <Rozet ton={OTOMASYON[d.otomasyon.sinif].ton}>
            {OTOMASYON[d.otomasyon.sinif].etiket}
          </Rozet>
        )}
        <TeknolojiCipleri o={d?.otomasyon} />
        {d?.sebep && d.durum !== 'kontrol' && (
          <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
            · {d.sebep}
          </span>
        )}
        <span className="ml-auto text-xs" style={{ color: 'var(--text-muted)' }}>
          {acik ? '▴' : '▾'}
        </span>
      </button>
      {acik && (
        <div className="px-3 pb-3 space-y-2 text-[12px]">
          {reboot !== null && (
            <div style={{ color: reboot ? 'var(--text-muted)' : 'var(--status-warning)' }}>
              {reboot
                ? 'Reboot doğrulandı (açılış kimliği değişmiş).'
                : 'Açılış kimliği reboot öncesiyle aynı — sunucu yeniden başlamamış olabilir.'}
            </div>
          )}
          {hata.map((b, i) => (
            <div key={i} style={{ color: 'var(--status-danger)' }}>
              {b.mesaj}
            </div>
          ))}
          {uyari.map((x, i) => (
            <div
              key={`k${i}`}
              className="flex items-start gap-1"
              style={{ color: 'var(--status-warning)' }}
            >
              <ExclamationTriangleIcon className="w-3.5 h-3.5 mt-0.5 shrink-0" /> <span>{x}</span>
            </div>
          ))}
          {bilgi.map((x, i) => (
            <div
              key={`b${i}`}
              className="flex items-start gap-1"
              style={{ color: 'var(--text-muted)' }}
            >
              <InformationCircleIcon className="w-3.5 h-3.5 mt-0.5 shrink-0" /> <span>{x}</span>
            </div>
          ))}
          {!r?.son_olculdu && (
            <div style={{ color: 'var(--status-warning)' }}>
              Son durum ölçülemedi — sorunsuz sayılmadı.
            </div>
          )}
          {r?.durulma === 'timeout' && (
            <div style={{ color: 'var(--text-muted)' }}>
              JVM planından önce süreç listesi beklenen sürede durulmadı; plan son görüntüyle
              yapıldı.
            </div>
          )}
          {r?.durulma === 'error' && (
            <div style={{ color: 'var(--status-warning)' }}>
              Durulma beklemesinde süreç listesi hiç okunamadı; JVM planı çalışmadı — JVM'ler açılıp
              kapatılmadı.
            </div>
          )}
          {neden.length > 0 && (
            <div
              className="rounded border px-2 py-1"
              style={{ borderColor: 'var(--border-subtle)' }}
            >
              <div className="text-[11px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                Plan notları — neden dokunulmadı / nasıl sayıldı
              </div>
              <ul className="list-disc pl-4 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                {neden.map((x, i) => (
                  <li key={i}>{x}</li>
                ))}
              </ul>
            </div>
          )}
          {tablo.length === 0 ? (
            <div style={{ color: 'var(--text-muted)' }}>
              Bu sunucuda izlenen ürün (Nginx, Apache, IHS, CTG, JBoss, WAS) yok.
            </div>
          ) : (
            <ul className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
              {tablo.map((u) => (
                <li key={u.urun} className="py-1.5">
                  <div className="flex flex-wrap items-baseline gap-x-2">
                    <span
                      className="w-4 text-center font-semibold"
                      style={{ color: DURUM_RENK[u.durum] }}
                    >
                      {DURUM_ISARET[u.durum]}
                    </span>
                    <span className="font-semibold w-36">{u.ad}</span>
                    <span
                      style={{
                        color: u.durum === 'ok' ? 'var(--text-secondary)' : DURUM_RENK[u.durum]
                      }}
                    >
                      {u.metin}
                    </span>
                    <IslemNotu x={u.islem} />
                    {u.onceCikarim && (
                      <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                        (önce görüntüsünde ürün satırı yoktu — JVM'inden çalışıyor sayıldı)
                      </span>
                    )}
                  </div>
                  {(u.jvmAyni > 0 || u.jvmDegisim.length > 0) && (
                    <div className="pl-[10.5rem] mt-0.5 space-y-0.5">
                      {u.jvmAyni > 0 && (
                        <div style={{ color: 'var(--text-muted)' }}>
                          {u.jvmAyni} JVM önceki gibi çalışıyor
                        </div>
                      )}
                      {u.jvmDegisim.map((j) => (
                        <div key={j.ad} className="flex flex-wrap items-baseline gap-x-2">
                          <span className="w-4 text-center" style={{ color: DURUM_RENK[j.durum] }}>
                            {DURUM_ISARET[j.durum]}
                          </span>
                          <span className="font-mono text-[11px]">{j.ad}</span>
                          <span
                            style={{
                              color:
                                j.durum === 'ok' ? 'var(--text-secondary)' : DURUM_RENK[j.durum]
                            }}
                          >
                            {j.metin}
                          </span>
                          <IslemNotu x={j.islem} />
                        </div>
                      ))}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

// OTOMASYON + SON DURUM FİLTRESİ (v3, kullanıcı: "otomasyon başarılı ve başarısızı net ayırmıyor, dokunmayı da ayırmıyor;
// sunucuda hangi teknolojiyi çalıştırdın çalıştırmadın belirt"). Otomasyon sınıfı ve teknoloji listesi SUNUCUDAN gelir
// (reboot-check.cjs otomasyonOzeti; rapor aynı kaynağı kullanır) — istemci yeniden hesaplamaz. İki grup AND ile uygulanır.
type OFiltre = 'tum' | 'basarili' | 'basarisiz' | 'dokunmadi';
type SFiltre = 'tum' | 'sorunsuz' | 'kontrol' | 'sorunlu' | 'kapsam_disi';
const O_ADI: Record<OFiltre, string> = {
  tum: 'Tümü',
  basarili: 'Başarılı',
  basarisiz: 'Başarısız',
  dokunmadi: 'Dokunmadı'
};
const S_ADI: Record<SFiltre, string> = {
  tum: 'Tümü',
  sorunsuz: 'Sorunsuz',
  kontrol: 'Kontrol gerekli',
  sorunlu: 'Sorun kaldı',
  kapsam_disi: 'Karşılaştırma dışı'
};
const OTOMASYON: Record<RcOtomasyon['sinif'], { etiket: string; ton: string; renk: string }> = {
  basarili: { etiket: 'Otomasyon başarılı', ton: 'ok', renk: 'var(--status-success)' },
  basarisiz: { etiket: 'Otomasyon başarısız', ton: 'danger', renk: 'var(--status-danger)' },
  dokunmadi: { etiket: 'Otomasyon dokunmadı', ton: 'muted', renk: 'var(--text-secondary)' }
};
const SON_RENK: Record<Exclude<SFiltre, 'tum'>, string> = {
  sorunsuz: 'var(--status-success)',
  kontrol: 'var(--status-warning)',
  sorunlu: 'var(--status-danger)',
  kapsam_disi: 'var(--text-secondary)'
};
/** Son durum grubu: ölçülemeyen "Sorun kaldı" sayılır (sorunsuz SAYILMAZ); v4 karşılaştırma dışı ayrı grup. */
function sonDurum(d: RcDegerlendirme | undefined): Exclude<SFiltre, 'tum'> {
  if (d?.durum === 'sorunsuz' || d?.durum === 'kontrol' || d?.durum === 'kapsam_disi') {
    return d.durum;
  }
  return 'sorunlu';
}

/** Sunucu başlığındaki teknoloji çipleri: çalıştırılanlar (✓/✗ özetiyle) ve "çalıştırılmadı: … (neden)". */
function TeknolojiCipleri({ o }: Readonly<{ o?: RcOtomasyon }>) {
  if (!o) {
    return (
      <span
        className="text-[11px]"
        style={{ color: 'var(--text-muted)' }}
        title="Kayıt otomasyon özeti olmadan hesaplanmış"
      >
        —
      </span>
    );
  }
  const ad = (u: string, yedek: string) => URUN_ADI[u] || yedek;
  const calisan = o.teknoloji.filter((t) => t.calistirildi);
  const calismayan = o.teknoloji.filter((t) => !t.calistirildi);
  return (
    <span className="flex flex-wrap items-center gap-1 text-[11px]">
      {o.not && <span style={{ color: 'var(--status-danger)' }}>{o.not}</span>}
      {calisan.map((t) => (
        <span
          key={t.urun}
          className="px-1.5 py-0.5 rounded"
          style={
            t.sonuc === 'hata'
              ? { color: 'var(--status-danger)', background: 'var(--status-danger-bg)' }
              : { color: 'var(--status-success)', background: 'var(--status-success-bg)' }
          }
        >
          {ad(t.urun, t.ad)}: {t.ozet}
        </span>
      ))}
      {calismayan.length > 0 && (
        <span style={{ color: 'var(--text-muted)' }}>
          çalıştırılmadı: {calismayan.map((t) => `${ad(t.urun, t.ad)} (${t.ozet})`).join(', ')}
        </span>
      )}
    </span>
  );
}

function FiltreGrubu<F extends string>({
  etiket,
  adlar,
  secili,
  sec,
  say
}: Readonly<{
  etiket: string;
  adlar: Record<F, string>;
  secili: F;
  sec: (f: F) => void;
  say: (f: F) => number;
}>) {
  return (
    <div
      role="group"
      aria-label={`${etiket} filtresi`}
      className="flex flex-wrap items-center gap-1.5"
    >
      <span className="text-[11px] font-semibold w-20" style={{ color: 'var(--text-muted)' }}>
        {etiket}
      </span>
      {(Object.keys(adlar) as F[]).map((f) => (
        <button
          key={f}
          type="button"
          aria-pressed={secili === f}
          onClick={() => sec(f)}
          className="h-7 px-2.5 rounded-full border text-[11px] font-medium"
          style={
            secili === f
              ? {
                  background: 'var(--accent)',
                  borderColor: 'var(--accent)',
                  color: 'var(--text-on-accent)'
                }
              : { borderColor: 'var(--border)', color: 'var(--text-secondary)' }
          }
        >
          {adlar[f]} <span className="tabular-nums">({say(f)})</span>
        </button>
      ))}
    </div>
  );
}

// YÖNETİCİ ÖZETİ (v4, kullanıcı: "%'sel olarak işin öncesi/sonrası ne kadar karşılandı … executive summary gibi"). Sayılar
// sunucudan (reboot-check.cjs yoneticiOzeti; Durum Raporu aynı kaynağı kullanır) — istemci yeniden hesaplamaz.
function YoneticiOzeti({ y }: Readonly<{ y: RcYonetici }>) {
  // İnceleme Y7: ana metrik (bırakılan) kontrol notlu sunucuyu da sayar; altında kontrol notlu / gerçekten kontrol bekleyen /
  // sorun kalan yazılır (Durum Raporu anaEk ile aynı). Alan yoksa (eski kayıt) satır yazılmaz.
  const sn = y.sunucu;
  const anaEk =
    sn.birakilanKontrolNotlu === undefined || sn.kontrolBekleyen === undefined
      ? ''
      : `kontrol notlu ${sn.birakilanKontrolNotlu} · kontrol bekleyen ${sn.kontrolBekleyen} · sorun kalan ${sn.sorunlu}`;
  const kutular: [string, RcYonetici['oran']['birakildi'], string][] = [
    ['Bulunduğu gibi bırakıldı', y.oran.birakildi, 'sunucu'],
    ['Reboot öncesi hale dönüş', y.oran.donus, 'öğe'],
    // İnceleme Y10: payda komut sayısıdır (ürün kapatma tek komutla JVM'lerini de kapatır).
    ['Otomasyon başarı oranı', y.oran.otomasyon, 'komut'],
    ['İlk sapmalardan kapatılan', y.oran.kapanan, 'öğe']
  ];
  return (
    <div
      role="group"
      aria-label="Yönetici özeti"
      className="rounded-lg border px-3 py-2 space-y-1.5"
      style={{ borderColor: 'var(--border-subtle)', background: 'var(--bg-elevated)' }}
    >
      <div className="text-[11px] font-semibold" style={{ color: 'var(--text-muted)' }}>
        Yönetici özeti
      </div>
      <div
        className="grid gap-1.5 text-[12px]"
        style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(9.5rem, 1fr))' }}
      >
        {kutular.map(([etiket, o, birim], i) => (
          <div
            key={etiket}
            className="rounded-lg border px-3 py-1.5"
            style={{ borderColor: 'var(--border-subtle)', background: 'var(--bg-surface)' }}
          >
            <div
              className="text-lg font-semibold tabular-nums"
              style={{ color: 'var(--text-primary)' }}
            >
              {o.metin}
            </div>
            <div className="text-[11px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
              {o.pay} / {o.payda} {birim}
            </div>
            <div style={{ color: 'var(--text-secondary)' }}>{etiket}</div>
            {i === 0 && anaEk && (
              <div className="text-[11px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
                {anaEk}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

// SUNUCU SEVİYESİ ÖZET (2026-11-17, kullanıcı: "bilmemiz gereken sadece ve sadece sunucu seviyesinde başarı oranı ... sayılara
// tıklarsam detaylar ortaya çıksın"; "uzun paragraf yazılarını kaldır"). Sayılar sunucudan (reboot-check.cjs sunucuSeviyesi;
// Durum Raporu aynı kaynak). Her sunucu tek bir gruptadır; bir sayıya tıklayınca o grubun sunucuları, yapılan işlemler ve neden açılır.
const KOVA: Record<RcKova, { ad: string; renk: string; zemin: string }> = {
  mudahalesiz: {
    ad: 'Müdahalesiz açıldı',
    renk: 'var(--status-success)',
    zemin: 'var(--status-success-bg)'
  },
  duzeltildi: {
    ad: 'Otomasyonla eski haline getirildi',
    renk: 'var(--status-success)',
    zemin: 'var(--status-success-bg)'
  },
  yapilamadi: {
    ad: 'Hiç işlem yapılamadı',
    renk: 'var(--status-danger)',
    zemin: 'var(--status-danger-bg)'
  },
  hatali: {
    ad: 'İşlem yapıldı, eski haline getirilemedi',
    renk: 'var(--status-danger)',
    zemin: 'var(--status-danger-bg)'
  },
  kontrol: {
    ad: 'Kontrol bekliyor',
    renk: 'var(--status-warning)',
    zemin: 'var(--status-warning-bg)'
  }
};
const YAPILAMADI_NEDEN = {
  ulasilamadi: 'Sunucuya ulaşılamadı',
  once_yok: 'Reboot öncesi görüntüsü yok',
  olculemedi: 'Son durum ölçülemedi',
  komutsuz: 'Fark kaldı, komut çalışmadı'
} as const;
const ISLEM_ADI: Record<string, string> = { baslat: 'açma', durdur: 'kapatma' };
const URUN_KISA: Record<string, string> = {
  NGINX: 'Nginx',
  RHA: 'Apache',
  IHS: 'IHS',
  CTG: 'CTG',
  JBOSS7: 'JBoss 7',
  JBOSS8: 'JBoss 8',
  WAS: 'WebSphere'
};
function SeviyeOzeti({ s }: Readonly<{ s: RcSeviye }>) {
  const [acik, setAcik] = useState<RcKova | null>(null);
  const basarili = s.sayi.mudahalesiz + s.sayi.duzeltildi;
  return (
    <div
      role="group"
      aria-label="Yönetici özeti"
      className="rounded-lg border px-3 py-2.5 space-y-2"
      style={{ borderColor: 'var(--border-subtle)', background: 'var(--bg-elevated)' }}
    >
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <span
          className="text-2xl font-bold tabular-nums"
          style={{ color: 'var(--text-primary)' }}
          data-testid="seviye-basari"
        >
          {s.basari.metin}
        </span>
        <span className="text-[12px] tabular-nums" style={{ color: 'var(--text-secondary)' }}>
          <b>{basarili}</b> / {s.toplam} sunucu reboot öncesi haliyle çalışıyor
        </span>
        <span className="text-[12px] tabular-nums ml-auto" style={{ color: 'var(--text-muted)' }}>
          {s.islemYapilan} sunucuda işlem yapıldı · {s.sayi.duzeltildi} tanesi eski haline getirildi
        </span>
      </div>
      {/* v2 (2026-11-17): Durum Raporu ile ayni hikaye - uc yol; "Otomasyon devreye girdi" iki sonucu (getirildi / getirilemedi)
          ayni kartta tasir; kontrol bekleyenler serit. Her sayi dugmesi o grubun sunucularini acar. */}
      <div
        className="grid gap-2"
        style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(13rem, 1fr))' }}
      >
        {[
          {
            baslik: 'Müdahale gerekmedi',
            renk: 'var(--status-success)',
            kovalar: ['mudahalesiz'] as RcKova[]
          },
          {
            baslik: 'Otomasyon devreye girdi',
            renk: 'var(--accent)',
            kovalar: ['duzeltildi', 'hatali'] as RcKova[]
          },
          {
            baslik: 'Otomasyon işlem yapamadı',
            renk: 'var(--status-danger)',
            kovalar: ['yapilamadi'] as RcKova[]
          }
        ].map((yol) => (
          <div
            key={yol.baslik}
            className="rounded-lg border px-3 py-2 space-y-1.5"
            style={{
              borderColor: 'var(--border-subtle)',
              borderTop: `3px solid ${yol.renk}`,
              background: 'var(--bg-surface)'
            }}
          >
            <div className="text-[12px] font-semibold" style={{ color: 'var(--text-primary)' }}>
              {yol.baslik}
            </div>
            {yol.kovalar.map((k) => (
              <button
                key={k}
                type="button"
                disabled={!s.sayi[k]}
                aria-expanded={acik === k}
                onClick={() => setAcik(acik === k ? null : k)}
                className="w-full flex items-baseline gap-2 text-left rounded-md px-2 py-1 disabled:cursor-default focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                style={{
                  background: acik === k ? KOVA[k].zemin : 'transparent',
                  outline: acik === k ? `1px solid ${KOVA[k].renk}` : undefined
                }}
                data-testid={`seviye-${k}`}
              >
                <span
                  className="text-xl font-semibold tabular-nums"
                  style={{ color: s.sayi[k] ? KOVA[k].renk : 'var(--text-muted)' }}
                >
                  {s.sayi[k]}
                </span>
                <span className="text-[12px]" style={{ color: 'var(--text-secondary)' }}>
                  {yol.kovalar.length > 1
                    ? k === 'duzeltildi'
                      ? '✓ Eski haline getirildi'
                      : '✗ Eski haline getirilemedi'
                    : KOVA[k].ad}
                </span>
              </button>
            ))}
            {yol.kovalar[0] === 'mudahalesiz' && !!s.etiketSay?.izlenenYok && (
              <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                {s.etiketSay.izlenenYok} sunucuda izlenen uygulama yoktu
              </div>
            )}
            {yol.kovalar[0] === 'yapilamadi' && s.yapilamadiNeden && (
              <div className="text-[11px] space-y-0.5" style={{ color: 'var(--text-muted)' }}>
                {(
                  Object.entries(YAPILAMADI_NEDEN) as [
                    keyof NonNullable<RcSeviye['yapilamadiNeden']>,
                    string
                  ][]
                )
                  .filter(([n]) => s.yapilamadiNeden?.[n])
                  .map(([n, ad]) => (
                    <div key={n}>
                      {ad}: <b className="tabular-nums">{s.yapilamadiNeden?.[n]}</b>
                    </div>
                  ))}
              </div>
            )}
          </div>
        ))}
      </div>
      {s.sayi.kontrol > 0 && (
        <button
          type="button"
          aria-expanded={acik === 'kontrol'}
          onClick={() => setAcik(acik === 'kontrol' ? null : 'kontrol')}
          className="w-full flex items-center gap-2 text-left rounded-lg border px-3 py-1.5 text-[12px] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
          style={{
            borderColor: 'var(--status-warning)',
            background: 'var(--status-warning-bg)',
            color: 'var(--status-warning-text)'
          }}
          data-testid="seviye-kontrol"
        >
          <b className="tabular-nums">{s.sayi.kontrol}</b> sunucu elle kontrol bekliyor — fark yok
          ama bakılması gereken bir not var; başarı sayılmadı.
        </button>
      )}
      {acik && (
        <div
          className="rounded-lg border overflow-x-auto"
          style={{ borderColor: KOVA[acik].renk }}
          data-testid="seviye-ayrinti"
        >
          <table className="w-full text-[12px]">
            <thead>
              <tr style={{ color: 'var(--text-muted)' }}>
                <th className="text-left px-2 py-1">Sunucu</th>
                <th className="text-left px-2 py-1">Yapılan işlemler</th>
                <th className="text-left px-2 py-1">Not / neden</th>
              </tr>
            </thead>
            <tbody>
              {[...s.kova[acik]]
                .sort((a, b) => Number(a > b) - Number(a < b))
                .map((h) => {
                  const x = s.sunucu[h];
                  return (
                    <tr
                      key={h}
                      className="border-t"
                      style={{ borderColor: 'var(--border-subtle)' }}
                    >
                      <td className="px-2 py-1 font-mono">{h}</td>
                      <td className="px-2 py-1">
                        {x?.komutlar.length ? (
                          x.komutlar.map((y, i) => (
                            <div
                              key={i}
                              style={{
                                color:
                                  y.sonuc === 'FAIL'
                                    ? 'var(--status-danger)'
                                    : y.hedefte
                                      ? 'var(--status-success)'
                                      : 'var(--status-warning)'
                              }}
                            >
                              {URUN_KISA[y.urun] || y.urun}
                              {y.ad ? ` JVM ${y.ad}` : ''} {ISLEM_ADI[y.islem] || y.islem}{' '}
                              {y.sonuc === 'FAIL' ? '— hata' : y.hedefte ? '✓' : '— hedefte değil'}
                            </div>
                          ))
                        ) : (
                          <span style={{ color: 'var(--text-muted)' }}>
                            {x?.bilinmiyor ? 'bilinmiyor (sonuç gelmedi)' : 'işlem yok'}
                          </span>
                        )}
                      </td>
                      <td className="px-2 py-1" style={{ color: 'var(--text-secondary)' }}>
                        {[...(x?.etiket || []), ...(x?.neden || [])].join(' · ') || '—'}
                      </td>
                    </tr>
                  );
                })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function Kutu({ sayi, etiket, renk }: Readonly<{ sayi: number; etiket: string; renk: string }>) {
  return (
    <div className="rounded-lg border px-3 py-1.5" style={{ borderColor: 'var(--border-subtle)' }}>
      <div className="text-lg font-semibold tabular-nums" style={{ color: renk }}>
        {sayi}
      </div>
      <div style={{ color: 'var(--text-muted)' }}>{etiket}</div>
    </div>
  );
}

/** "x / y sunucu sorunsuz": karşılaştırma dışı sunucular paydadan çıkarılır (v4). */
function SorunsuzOzeti({ s }: Readonly<{ s: NonNullable<NonNullable<RcKayit['ozet']>['sonra']> }>) {
  const payda = s.toplam - (s.kapsamDisi || 0);
  let renk = 'var(--status-danger)';
  if (payda === 0) {
    renk = 'var(--text-muted)';
  } else if (s.sorunsuz === payda) {
    renk = 'var(--status-success)';
  } else if (s.sorunsuz + (s.kontrol || 0) === payda) {
    renk = 'var(--status-warning)';
  }
  return (
    <span className="ml-2" style={{ color: renk }}>
      {s.sorunsuz} / {payda} sunucu sorunsuz
    </span>
  );
}

/** Sunucu sayan kutular ile komut sayan Otomatik Düzeltme arasındaki köprü (v4; sayılar sunucu komutSayaci'ndan). */
function KomutKoprusu({ c }: Readonly<{ c: RcYonetici['komut'] }>) {
  return (
    <span className="block mt-0.5 tabular-nums">
      {/* 2026-11-17 ("uzun paragraflari kaldir"): yalniz sayilar. */}
      Komut bazında: <b>{c.ok}</b> başarılı · <b>{c.fail}</b> başarısız · <b>{c.skip}</b> gerek
      kalmadı · <b>{c.okHedefteDegil}</b> başarılı ama hedefte değil
      {c.okOlculemedi ? (
        <>
          {' '}
          · <b>{c.okOlculemedi}</b> başarılı ama doğrulanamadı
        </>
      ) : null}{' '}
      ({c.sunucu} sunucuda {c.komut} komut)
    </span>
  );
}

// AWX ALIMI (2026-11-21, kullanici: "job'i calistirdim ancak Reboot Kontrolu sayfasina hicbir sey gelmedi ...
// Yenile butonu calismiyor"): AWX'te kosan isin neden alinmadigi ekranda yazar; Yenile AWX'i hemen tarar.
const ALIM_NEDENI: Record<string, string> = {
  portal_bilinen: 'Portal kaydında zaten var',
  portal_gecmisi:
    "Portal'dan başlatılmış (Portal iş geçmişinde var); yalnız Portal dışında koşan işler alınır",
  gecmis_okunamadi: 'Portal iş geçmişi okunamadı; sonraki taramada yeniden denenir',
  baska_sablon: 'Başka bir AWX şablonunun işi',
  set_stats_yok:
    "İşte reboot_check_result yok (iş sonuç yazmadan bitti ya da AWX'teki playbook eski)",
  host_yok: 'Sonuçta geçerli sunucu adı yok',
  zaten_alindi: 'Başka bir Portal süreci aldı',
  hata: 'Alınırken hata'
};
function alimSatiri(x: RcAlimIs): string {
  const faz = x.faz === 'once' ? 'önce' : x.faz === 'sonra' ? 'sonra' : '';
  if (x.sonuc === 'alindi') {
    return `iş #${x.jobId}: kayıt #${x.kayitId}${faz ? ` (${faz})` : ''} olarak alındı`;
  }
  const neden = ALIM_NEDENI[x.neden || ''] || x.neden || 'bilinmeyen neden';
  return `iş #${x.jobId}: alınmadı — ${neden}${x.mesaj ? `: ${x.mesaj}` : ''}`;
}
function AlimNotu({ a }: Readonly<{ a: RcAlimDurumu | null }>) {
  if (!a) {
    return null;
  }
  const uyari = a.neden === 'template_yok' || !!a.hata;
  const zaman = a.sonTarama ? fmtDateTime(a.sonTarama) : 'henüz taranmadı';
  return (
    <div
      data-testid="rc-awx-alim"
      className="px-3 py-2 border-b text-[11px] space-y-1"
      style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
    >
      {a.neden === 'template_yok' ? (
        <div style={{ color: 'var(--status-warning)' }}>
          AWX alımı kapalı: Admin › Playbook Kayıtları'nda reboot_check şablonu tanımlı değil ya da
          kapalı. AWX'te koşan işler Portal'a gelmez.
        </div>
      ) : (
        <div title="Portal yalnız bu AWX sunucusundaki bu şablonun işlerini görür; başka AWX'te ya da başka şablonla çalıştırılan iş gelmez.">
          {a.tariyor && (
            <span className="inline-flex items-center gap-1 mr-1">
              <Doner /> taranıyor ·
            </span>
          )}
          AWX'ten alım: {a.sablon?.sunucuAdi ? `${a.sablon.sunucuAdi} · ` : ''}şablon #
          {a.sablon?.templateId ?? '—'} · son tarama {zaman}
          {a.bulunan != null && ` · son ${a.geriGun} günde ${a.bulunan} biten iş`}
        </div>
      )}
      {a.hata && <div style={{ color: 'var(--status-warning)' }}>AWX okunamadı: {a.hata}</div>}
      {!uyari && a.isler.length === 0 && a.bulunan === 0 && (
        <div style={{ color: 'var(--text-muted)' }}>
          Bu şablonda son {a.geriGun} günde biten iş yok. İş başka bir AWX'te ya da başka bir
          şablonla çalıştırıldıysa Portal onu görmez.
        </div>
      )}
      {a.isler.slice(0, 5).map((x) => (
        <div
          key={x.jobId}
          style={{
            color:
              x.sonuc === 'alindi'
                ? 'var(--status-success)'
                : x.sonuc === 'hata'
                  ? 'var(--status-danger)'
                  : 'var(--text-secondary)'
          }}
        >
          {alimSatiri(x)}
        </div>
      ))}
    </div>
  );
}

function Ayrinti({
  k,
  onSonra,
  busy
}: Readonly<{ k: RcKayit; onSonra: () => void; busy: boolean }>) {
  const onceS = k.once.sonuc?.sunucular || {};
  const sonraS = k.sonra.sonuc?.sunucular || {};
  const deg = k.ozet?.sonra?.sunucu || {};
  const sonraHazir = SONRA_ACIK.includes(k.durum);
  const [oFiltre, setOFiltre] = useState<OFiltre>('tum');
  const [sFiltre, setSFiltre] = useState<SFiltre>('tum');
  const tumHosts = Object.keys(deg);
  const oUyar = (h: string, f: OFiltre) => f === 'tum' || deg[h]?.otomasyon?.sinif === f;
  const sUyar = (h: string, f: SFiltre) => f === 'tum' || sonDurum(deg[h]) === f;
  // Düğme sayıları diğer grubun seçimiyle daraltılır (iki grup AND); kutular tüm sunucuları sayar.
  const oSay = (f: OFiltre) => tumHosts.filter((h) => oUyar(h, f) && sUyar(h, sFiltre)).length;
  const sSay = (f: SFiltre) => tumHosts.filter((h) => sUyar(h, f) && oUyar(h, oFiltre)).length;
  const oToplam = (f: OFiltre) => tumHosts.filter((h) => oUyar(h, f)).length;
  const sToplam = (f: SFiltre) => tumHosts.filter((h) => sUyar(h, f)).length;
  const sonraHosts = tumHosts.filter((h) => oUyar(h, oFiltre) && sUyar(h, sFiltre));
  // SÜRÜM BANDI (v3 B3): AWX'teki betik eskiyse kayıt düzeyinde TEK bant (sunucu kartlarında ayrıca neden olarak yazılır).
  // 2026-11-16: yalnız betiğin eskiliği o sunucuda ETKİLİYSE sayılır (betikEtkisi; sürüm 3 yalnız boş önce + çalışan CTG/JBoss/WAS).
  const eskiHosts =
    k.durum === 'sonra_kosuyor'
      ? []
      : tumHosts.filter(
          (h) =>
            sonraS[h] &&
            !sonraS[h].sonuc_yok &&
            betikEtkisi(onceTamamGoruntu(onceS[h]), sonraS[h]).eski
        );
  const eskiEtiket = [
    ...new Set(eskiHosts.map((h) => betikEtkisi(onceTamamGoruntu(onceS[h]), sonraS[h]).etiket))
  ];
  // Önce görüntüsü boş sunucular ayrı grupta, en altta (görüntü alınırken gruplanmaz: kartlar "alınıyor" der).
  const onceBosHosts = k.durum === 'once_kosuyor' ? [] : bosOnceSunuculari(k);
  const onceKartHosts = k.hosts.filter((h) => !onceBosHosts.includes(h));
  const hepsiBos = onceBosHosts.length > 1 && onceKartHosts.length === 0;
  const sonraOldu = !!k.sonra.at || k.durum === 'sonra_kosuyor';
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-semibold">Kayıt #{k.id}</span>
        <DurumRozeti durum={k.durum} />
        <KaynakRozeti k={k} />
        <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
          {k.olusturan} · {fmtDateTime(k.olusturuldu)}
          {k.not ? ` · ${k.not}` : ''}
        </span>
        {/* DURUM RAPORU: ekip arkadasinin patch-aggregate-report.py tasarimi (server/server-hub/reboot-rapor.cjs). */}
        <a
          href={`/api/server-hub/reboot-check/${k.id}/rapor`}
          target="_blank"
          rel="noopener noreferrer"
          className={`${BTN} ml-auto no-underline`}
          style={{ borderColor: 'var(--border)', color: 'var(--text-primary)' }}
          title="Patch Reboot Durum Raporu — yeni sekmede açılır, e-postaya yapıştırılabilir"
        >
          <DocumentTextIcon className="w-4 h-4" /> Durum raporu
        </a>
        <button
          type="button"
          disabled={!sonraHazir || busy}
          onClick={onSonra}
          className={BTN}
          style={{
            background: 'var(--accent)',
            borderColor: 'var(--accent)',
            color: 'var(--text-on-accent)'
          }}
          title={sonraHazir ? 'Reboot yapıldıktan sonra çalıştırın' : 'Önce görüntüsü hazır değil'}
        >
          <WrenchScrewdriverIcon className="w-4 h-4" /> Reboot sonrası kontrol et ve düzelt
        </button>
      </div>

      {k.durum === 'once_kosuyor' && <IsCanli k={k} />}
      {eskiHosts.length > 0 && (
        <div
          role="alert"
          className="flex items-start gap-1.5 rounded-lg border px-3 py-2 text-[12px]"
          style={{
            borderColor: 'var(--status-danger)',
            background: 'var(--status-danger-bg)',
            color: 'var(--status-danger)'
          }}
        >
          <ExclamationTriangleIcon className="w-4 h-4 mt-0.5 shrink-0" />
          <span>
            <b>{betikEskiBandi(eskiEtiket, eskiHosts.length)}</b>
          </span>
        </div>
      )}

      <section className="space-y-1.5">
        <div className="text-xs font-semibold" style={{ color: 'var(--text-muted)' }}>
          1 · Reboot öncesi görüntü {k.once.at ? `(${fmtDateTime(k.once.at)})` : ''}
        </div>
        {onceKartHosts.length > 0 && (
          <div
            className="grid gap-1.5"
            style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(18rem, 1fr))' }}
          >
            {onceKartHosts.map((h) => {
              const r = onceS[h];
              const g = goruntuAyristir(r?.goruntu);
              const oz = onceOzeti(g);
              const alindi = !!r?.goruntu_ok && g.bicimTamam;
              return (
                <details
                  key={h}
                  className="rounded-lg border px-3 py-2"
                  style={{ borderColor: 'var(--border-subtle)' }}
                >
                  <summary className="cursor-pointer flex items-center gap-2 text-sm">
                    <span className="font-mono font-semibold">{h}</span>
                    {k.durum === 'once_kosuyor' ? (
                      <Rozet ton="info">
                        <span className="inline-flex items-center gap-1">
                          <Doner /> alınıyor
                        </span>
                      </Rozet>
                    ) : alindi ? (
                      <Rozet ton="ok">{`${oz.length} ürün kaydedildi`}</Rozet>
                    ) : r?.goruntu_ok ? (
                      // BOOT satiri yok = gorutuyu ESKI playbook (patch-snapshot.sh) aldi. Yeni kayitta
                      // gorunuyorsa AWX projesindeki reboot_check.yml guncel degildir (2026-10-09, job 3391026).
                      <span title="Görüntüyü eski playbook aldı (patch-snapshot.sh). AWX projesindeki reboot_check.yml ve scripts/reboot_goruntu.sh güncel değil — ZIP'i uygulayıp projeyi Sync edin, sonra yeniden alın.">
                        <Rozet ton="warning">eski playbook — AWX güncel değil</Rozet>
                      </span>
                    ) : (
                      <Rozet ton="danger">alınamadı</Rozet>
                    )}
                  </summary>
                  {alindi && oz.length > 0 ? (
                    <ul className="mt-1 text-[12px] space-y-0.5">
                      {oz.map((o) => (
                        <li key={o.urun}>
                          {o.ad}
                          {o.jvm === null ? null : (
                            <span style={{ color: 'var(--text-muted)' }}> · {o.jvm} JVM</span>
                          )}
                          {o.urunSatiriYok && (
                            <span style={{ color: 'var(--status-warning)' }}>
                              {' '}
                              · ürün satırı yok (JVM'inden çalışıyor sayılır)
                            </span>
                          )}
                        </li>
                      ))}
                    </ul>
                  ) : r?.goruntu_hata ? (
                    <div className="mt-1 text-[11px]" style={{ color: 'var(--status-danger)' }}>
                      {r.goruntu_hata}
                    </div>
                  ) : null}
                </details>
              );
            })}
          </div>
        )}
        {onceBosHosts.length > 0 && (
          <details
            data-testid="rc-once-bos-grup"
            open={hepsiBos || undefined}
            className="group rounded-lg border px-3 py-2"
            style={{ borderColor: hepsiBos ? 'var(--status-warning)' : 'var(--border)' }}
          >
            <summary
              className="cursor-pointer flex items-center gap-2 text-sm"
              style={{ color: hepsiBos ? 'var(--status-warning)' : 'var(--text-muted)' }}
            >
              <ChevronRightIcon
                className="h-3.5 w-3.5 shrink-0 transition-transform group-open:rotate-90 motion-reduce:transition-none"
                aria-hidden
              />
              <span>Reboot öncesi çalışan izlenen ürünü olmayan sunucular</span>
              <Rozet ton={hepsiBos ? 'warning' : 'muted'}>{onceBosHosts.length}</Rozet>
            </summary>
            {hepsiBos ? (
              <div
                className="mt-1 flex items-start gap-1 text-[12px]"
                style={{ color: 'var(--status-warning)' }}
              >
                <ExclamationTriangleIcon className="w-3.5 h-3.5 mt-0.5 shrink-0" />{' '}
                <span>
                  Kayıttaki sunucuların hiçbirinde izlenen ürün çalışmıyordu. {ONCE_BOS_METNI}
                </span>
              </div>
            ) : (
              <div className="mt-1 text-[12px]" style={{ color: 'var(--text-muted)' }}>
                {onceBosGrupNotu(sonraOldu)}
              </div>
            )}
            <div className="mt-1.5 flex flex-wrap gap-1.5 font-mono text-[12px]">
              {onceBosHosts.map((h) => (
                <span
                  key={h}
                  className="rounded border px-1.5 py-0.5"
                  style={{ borderColor: 'var(--border)' }}
                >
                  {h}
                </span>
              ))}
            </div>
          </details>
        )}
      </section>

      <section className="space-y-1.5">
        <div className="text-xs font-semibold" style={{ color: 'var(--text-muted)' }}>
          2 · Reboot sonrası kontrol ve düzeltme {k.sonra.at ? `(${fmtDateTime(k.sonra.at)})` : ''}
          {k.ozet?.sonra && <SorunsuzOzeti s={k.ozet.sonra} />}
          {k.ozet?.sonra?.kontrol ? (
            <span className="ml-2" style={{ color: 'var(--status-warning)' }}>
              {k.ozet.sonra.kontrol} sunucuda kontrol gerekli
            </span>
          ) : null}
          {k.ozet?.sonra?.kapsamDisi ? (
            <span className="ml-2" style={{ color: 'var(--text-muted)' }}>
              {k.ozet.sonra.kapsamDisi} sunucu karşılaştırma dışı
            </span>
          ) : null}
        </div>
        {k.durum === 'sonra_kosuyor' ? (
          <IsCanli k={k} />
        ) : tumHosts.length === 0 ? (
          <div className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
            Henüz çalıştırılmadı. Reboot'u yaptıktan sonra yukarıdaki düğmeyi kullanın.
          </div>
        ) : (
          <div className="space-y-2">
            {k.ozet?.sonra?.seviye ? (
              <SeviyeOzeti s={k.ozet.sonra.seviye} />
            ) : (
              k.ozet?.sonra?.yonetici && <YoneticiOzeti y={k.ozet.sonra.yonetici} />
            )}
            <div
              className="grid gap-1.5 text-[12px]"
              style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(9.5rem, 1fr))' }}
            >
              {(['basarili', 'basarisiz', 'dokunmadi'] as const).map((f) => (
                <Kutu
                  key={f}
                  sayi={oToplam(f)}
                  etiket={OTOMASYON[f].etiket}
                  renk={OTOMASYON[f].renk}
                />
              ))}
            </div>
            <div
              className="grid gap-1.5 text-[12px]"
              style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(9.5rem, 1fr))' }}
            >
              {(['sorunsuz', 'kontrol', 'sorunlu', 'kapsam_disi'] as const).map((f) => (
                <Kutu key={f} sayi={sToplam(f)} etiket={S_ADI[f]} renk={SON_RENK[f]} />
              ))}
            </div>
            <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
              {k.ozet?.sonra?.yonetici && <KomutKoprusu c={k.ozet.sonra.yonetici.komut} />}
            </div>
            <FiltreGrubu
              etiket="Otomasyon"
              adlar={O_ADI}
              secili={oFiltre}
              sec={setOFiltre}
              say={oSay}
            />
            <FiltreGrubu
              etiket="Son durum"
              adlar={S_ADI}
              secili={sFiltre}
              sec={setSFiltre}
              say={sSay}
            />
            {sonraHosts.length === 0 ? (
              <div className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
                Bu filtrede sunucu yok.
              </div>
            ) : (
              <div className="space-y-1.5">
                {sonraHosts.map((h) => (
                  <SunucuSonra
                    key={h}
                    host={h}
                    once={onceS[h]?.goruntu}
                    etkiOnce={onceTamamGoruntu(onceS[h])}
                    r={sonraS[h]}
                    d={deg[h]}
                  />
                ))}
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}

export default function RebootKontroluTab() {
  const { addJob } = useJobTracker();
  // null: liste henuz okunmadi. Okunamayan liste "kayit yok" DEGILDIR (2026-12-22).
  const [kayitlar, setKayitlar] = useState<RcKayit[] | null>(null);
  const [kayitHatasi, setKayitHatasi] = useState<string | null>(null);
  const [secili, setSecili] = useState<RcKayit | null>(null);
  const [metin, setMetin] = useState('');
  const [not, setNot] = useState('');
  const [busy, setBusy] = useState(false);
  const [onay, setOnay] = useState(false);
  const [bilinen, setBilinen] = useState<Set<string> | null>(null);
  const [alim, setAlim] = useState<RcAlimDurumu | null>(null);
  const [yenileniyor, setYenileniyor] = useState(false);
  const [aciliyor, setAciliyor] = useState<number | null>(null);
  const gorunur = useSekmeGorunur();
  const seciliId = useRef<number | null>(null);

  const yukle = useCallback(async () => {
    try {
      const r = await rebootCheckApi.list();
      if (r.ok) {
        setKayitlar(r.kayitlar || []);
      }
      setKayitHatasi(r.ok ? null : r.message || 'Sunucu yanıt vermedi.');
    } catch (e: unknown) {
      setKayitHatasi(e instanceof Error ? e.message : String(e));
    }
  }, []);
  const ac = useCallback(async (id: number, sessiz = false) => {
    // Sessiz tazeleme (koşan kaydın 5 sn yoklaması, Yenile) seçimi DEĞİŞTİRMEZ: kullanıcı bu arada başka kayda
    // tıkladıysa yoklama onu geri alıp tıklamayı yutardı ("kayda ilk girdiğimizde tıklanmıyor", 2026-11-21).
    if (sessiz && seciliId.current !== id) {
      return;
    }
    const onceki = seciliId.current;
    seciliId.current = id;
    // Kayıt okunurken (koşan fazda AWX sonucu da okunur) tıklama karşılıksız görünmesin.
    if (!sessiz) {
      setAciliyor(id);
    }
    let olmadi = false;
    try {
      const r = await rebootCheckApi.get(id);
      if (r.ok && r.kayit && seciliId.current === id) {
        setSecili(r.kayit);
      } else if (!r.ok) {
        olmadi = true;
        toast.error(r.message || 'Kayıt alınamadı.');
      }
    } catch (e: unknown) {
      olmadi = true;
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      // Açılamayan kayıt seçili sayılmaz: panel hâlâ önceki kaydı gösteriyor.
      if (olmadi && !sessiz && seciliId.current === id) {
        seciliId.current = onceki;
      }
      if (!sessiz) {
        setAciliyor((x) => (x === id ? null : x));
      }
    }
  }, []);
  // Yenile: AWX'i hemen tarar (2 dk sınırı beklenmez), sonra kayıtları ve açık kaydı tazeler.
  const yenile = useCallback(async () => {
    setYenileniyor(true);
    try {
      // AWX taraması düşse de kayıtlar tazelenir.
      try {
        const a = await rebootCheckApi.awxAlim(true);
        if (a.ok && a.durum) {
          setAlim(a.durum);
        } else if (!a.ok) {
          toast.error(a.message || 'AWX alımı okunamadı.');
        }
      } catch (e: unknown) {
        toast.error(e instanceof Error ? e.message : String(e));
      }
      await yukle();
      if (seciliId.current != null) {
        await ac(seciliId.current, true);
      }
    } finally {
      setYenileniyor(false);
    }
  }, [yukle, ac]);
  useAsyncEffect(
    async (alive) => {
      if (alive()) {
        await yukle();
      }
    },
    [yukle]
  );
  useEffect(() => {
    rebootCheckApi
      .awxAlim()
      .then((a) => {
        if (a.ok && a.durum) {
          setAlim(a.durum);
        }
      })
      .catch(() => {});
  }, []);
  // Tarama sürüyorsa (sayfa açılışında liste ucu başlatır) bitince not ve kayıtlar tazelenir.
  useEffect(() => {
    if (!alim?.tariyor || !gorunur) {
      return;
    }
    const t = window.setTimeout(() => {
      rebootCheckApi
        .awxAlim()
        .then((a) => {
          if (a.ok && a.durum) {
            setAlim(a.durum);
            if (!a.durum.tariyor) {
              void yukle();
            }
          }
        })
        .catch(() => {});
    }, 3000);
    return () => globalThis.clearTimeout(t);
  }, [alim, gorunur, yukle]);
  useEffect(() => {
    // Yalniz sunucu adlari: tum filo degerlendirmesini (/overview) indirmez.
    serverHubApi
      .hostAdlari()
      .then((o) => {
        if (o.ok) {
          setBilinen(new Set(o.hosts));
        }
      })
      .catch(() => {});
  }, []);
  // Koşan kayıt açıksa 10 sn'de bir tazele (sunucu AWX sonucunu okuyup kayda yazar).
  useEffect(() => {
    if (!secili || !/_kosuyor$/.test(secili.durum) || !gorunur) {
      return;
    }
    const t = window.setInterval(() => {
      void ac(secili.id, true);
      void yukle();
    }, 5000);
    return () => globalThis.clearInterval(t);
  }, [secili, ac, yukle, gorunur]);

  const izle = (
    baslik: string,
    serverId: number | undefined,
    jobId: number | null | undefined,
    id: number
  ) => {
    if (!jobId) {
      return;
    }
    let bitti = false;
    addJob({
      title: baslik,
      yol: `/api/server-hub/job-status/${Number(serverId ?? 0)}/${jobId}`,
      fetchStatus: async () => {
        const s = await serverHubApi.jobStatus(Number(serverId ?? 0), jobId);
        if (!s.ok) {
          throw new Error(s.message || 'Durum okunamadı.');
        }
        if (TERMINAL.has(s.status) && !bitti) {
          bitti = true;
          globalThis.setTimeout(() => {
            void ac(id);
            void yukle();
          }, 1500);
        }
        return { status: s.status, output: s.output || '', result: s.result };
      }
    });
  };

  const hosts = sunucuListesi(metin);
  // Tek seferde sunucu sayisi (2026-10-20): Admin Server Hub > Kurallar & Limitler'den degistirir.
  const rebootLimiti = useSunucuLimiti('reboot');
  const bilinmeyen = bilinen ? hosts.filter((h) => !bilinen.has(h)) : [];

  const onceAl = async () => {
    if (!hosts.length) {
      return;
    }
    setBusy(true);
    try {
      const r = await rebootCheckApi.once(hosts, not);
      if (!r.ok || !r.id) {
        toast.error(r.message || 'İş başlatılamadı.');
        return;
      }
      toast.success(`Reboot öncesi görüntü alınıyor (#${r.jobId}).`);
      izle(`Reboot kontrolü: ÖNCE ${hosts.length} sunucu`, r.awxServerId, r.jobId, r.id);
      setMetin('');
      setNot('');
      await ac(r.id);
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      await yukle();
      setBusy(false);
    }
  };

  const sonraBaslat = async () => {
    if (!secili) {
      return;
    }
    setOnay(false);
    setBusy(true);
    try {
      const r = await rebootCheckApi.sonra(secili.id);
      if (!r.ok) {
        toast.error(r.message || 'İş başlatılamadı.');
        return;
      }
      toast.success(
        `Reboot sonrası kontrol ve düzeltme başladı (#${r.jobId})${r.disarida?.length ? ` — önce görüntüsü olmayan ${r.disarida.length} sunucu dahil edilmedi` : ''}.`
      );
      izle(`Reboot kontrolü: SONRA #${secili.id}`, r.awxServerId, r.jobId, secili.id);
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      // Hata alan istekte de kayıt değişmiş olabilir: sonucu bilinmeyen iş "sürüyor" kalır.
      await ac(secili.id, true);
      await yukle();
      setBusy(false);
    }
  };

  const onayBos = secili ? bosOnceSunuculari(secili) : [];
  const inputStil: React.CSSProperties = {
    borderColor: 'var(--border)',
    background: 'var(--bg-surface)',
    color: 'var(--text-primary)'
  };
  return (
    <div className="space-y-4">
      <div
        className="rounded-xl border p-4 space-y-3"
        style={{ borderColor: 'var(--border-subtle)', background: 'var(--bg-surface)' }}
      >
        <div className="text-sm font-semibold">Yeni reboot kontrolü</div>
        <ol
          className="text-[12px] space-y-0.5 list-decimal pl-5"
          style={{ color: 'var(--text-secondary)' }}
        >
          <li>
            <b>Reboot öncesi</b> görüntüyü alın — Nginx, Red Hat Apache, IBM Apache, CTG, JBoss 7/8,
            WAS ve JVM'leri; Portal'da saklanır.
          </li>
          <li>Reboot'u (patch) yapın.</li>
          <li>
            <b>Reboot sonrası kontrol et ve düzelt</b> — sunucu reboot öncesi nasılsa öyle
            bırakılır: önce çalışan ürün kapalıysa açılır,{' '}
            <b>önce çalışmayan ürün çalışıyorsa kapatılır</b>; JBoss/WAS'ta önce çalışan JVM açılır,
            önce olmayan JVM kapatılır.
          </li>
        </ol>
        <div className="grid gap-2 md:grid-cols-[1fr_16rem]">
          <textarea
            value={metin}
            onChange={(e) => setMetin(e.target.value)}
            rows={2}
            placeholder="Sunucular (virgül, boşluk ya da satır): ORJBOP18, ORJBOAP18 …"
            aria-label="Reboot kontrolü sunucuları"
            className="w-full px-3 py-2 text-xs font-mono border rounded-lg"
            style={inputStil}
          />
          <input
            value={not}
            onChange={(e) => setNot(e.target.value)}
            placeholder="Not (ör. Ekim patch'i)"
            aria-label="Reboot kontrolü notu"
            className="w-full px-3 py-2 text-xs border rounded-lg h-fit"
            style={inputStil}
          />
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={!hosts.length || limitAsildi(rebootLimiti, hosts.length) || busy}
            onClick={onceAl}
            className={BTN}
            style={{
              background: 'var(--accent)',
              borderColor: 'var(--accent)',
              color: 'var(--text-on-accent)'
            }}
          >
            <CameraIcon className="w-4 h-4" /> Reboot öncesi görüntüyü al ({hosts.length})
          </button>
          <LimitNotu limit={rebootLimiti} sayi={hosts.length} />
          {bilinmeyen.length > 0 && (
            <span
              className="inline-flex items-center gap-1 text-[11px]"
              style={{ color: 'var(--status-warning)' }}
            >
              <ExclamationTriangleIcon className="w-3.5 h-3.5" /> Server Hub'da bilinmeyen:{' '}
              {bilinmeyen.join(', ')} — adı kontrol edin
            </span>
          )}
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-[20rem_1fr]">
        <div
          className="rounded-xl border overflow-hidden"
          style={{ borderColor: 'var(--border-subtle)', background: 'var(--bg-surface)' }}
        >
          <div
            className="flex items-center px-3 py-2 border-b"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            <span className="text-xs font-semibold">Kayıtlar</span>
            <button
              type="button"
              onClick={() => void yenile()}
              disabled={yenileniyor}
              aria-busy={yenileniyor}
              title="AWX'te biten reboot_check işlerini şimdi tarar ve kayıtları tazeler"
              className="ml-auto text-xs inline-flex items-center gap-1 disabled:opacity-60"
              style={{ color: 'var(--accent)' }}
            >
              <ArrowPathIcon className={`w-3.5 h-3.5 ${yenileniyor ? 'animate-spin' : ''}`} />{' '}
              {yenileniyor ? 'Yenileniyor…' : 'Yenile'}
            </button>
          </div>
          <AlimNotu a={alim} />
          {kayitHatasi && (
            <div className="p-3">
              <LoadError
                compact
                title="Kayıtlar okunamadı"
                message={kayitHatasi}
                onRetry={() => void yukle()}
                testId="rc-kayit-hata"
              />
            </div>
          )}
          {!kayitHatasi && !kayitlar?.length && (
            <div className="p-3 text-[12px]" style={{ color: 'var(--text-muted)' }}>
              {kayitlar ? 'Henüz kayıt yok.' : 'Yükleniyor…'}
            </div>
          )}
          {!!kayitlar?.length && (
            <ul>
              {kayitlar.map((k) => (
                <li key={k.id}>
                  <button
                    type="button"
                    onClick={() => void ac(k.id)}
                    aria-busy={aciliyor === k.id}
                    className="w-full text-left px-3 py-2 border-b hover:bg-[var(--bg-elevated)]"
                    style={{
                      borderColor: 'var(--border-subtle)',
                      background: secili?.id === k.id ? 'var(--bg-elevated)' : undefined
                    }}
                  >
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-semibold">#{k.id}</span>
                      <DurumRozeti durum={k.durum} />
                      <KaynakRozeti k={k} />
                      {aciliyor === k.id && (
                        <span className="ml-auto">
                          <Doner />
                        </span>
                      )}
                    </div>
                    <div
                      className="text-[11px] font-mono truncate"
                      style={{ color: 'var(--text-secondary)' }}
                      title={k.hosts.join(', ')}
                    >
                      {k.hosts.join(', ')}
                    </div>
                    <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                      {k.olusturan} · {fmtDateTime(k.olusturuldu)}
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div
          className="rounded-xl border p-4"
          style={{ borderColor: 'var(--border-subtle)', background: 'var(--bg-surface)' }}
        >
          {aciliyor != null && secili?.id !== aciliyor ? (
            <div
              data-testid="rc-kayit-yukleniyor"
              className="text-[12px] flex items-center gap-2"
              style={{ color: 'var(--text-muted)' }}
            >
              <Doner /> Kayıt #{aciliyor} yükleniyor…
            </div>
          ) : secili ? (
            <Ayrinti k={secili} onSonra={() => setOnay(true)} busy={busy} />
          ) : (
            <div
              className="text-[12px] flex items-center gap-2"
              style={{ color: 'var(--text-muted)' }}
            >
              <CheckCircleIcon className="w-4 h-4" /> Ayrıntı için soldan bir kayıt seçin.
            </div>
          )}
        </div>
      </div>

      {/* Seçili kaydın Patch Set Analizi: snapshot sürecinin parçası, kendiliğinden (tam genişlik: 8 sütunlu tablo). */}
      {secili && aciliyor == null && <PatchSetAnalizi kayit={secili} />}

      <Modal
        open={onay}
        onClose={() => setOnay(false)}
        title="Reboot sonrası kontrol et ve düzelt"
        size="md"
        footer={
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setOnay(false)} className={BTN} style={inputStil}>
              İptal
            </button>
            <button
              type="button"
              onClick={sonraBaslat}
              disabled={busy}
              className={BTN}
              style={{
                background: 'var(--status-danger)',
                borderColor: 'var(--status-danger)',
                color: '#fff'
              }}
            >
              Onayla ve başlat
            </button>
          </div>
        }
      >
        <div className="space-y-2 text-[12px]" style={{ color: 'var(--text-secondary)' }}>
          <p>
            Sunucuların reboot'u <b>tamamlandıysa</b> devam edin. Her sunucuda:
          </p>
          <ul className="list-disc pl-5 space-y-0.5">
            <li>
              Reboot öncesi çalışan <b>Nginx / Red Hat Apache / IBM Apache / CTG / JBoss / WAS</b>{' '}
              kapalıysa estate başlatma yoluyla <b>açılır</b>.
            </li>
            <li>
              Reboot öncesi <b>çalışmayan</b> ürün şimdi çalışıyorsa estate durdurma komutuyla{' '}
              <b>kapatılır</b> (önce açmalar, sonra kapatmalar).
            </li>
            <li>
              JBoss ve WAS'ta, ürünü reboot öncesi çalışıyor olan JVM'ler için: önce çalışıp şimdi
              kapalı olan JVM <b>açılır</b>; önce çalışmayıp şimdi çalışan JVM <b>kapatılır</b>.
              Ürünü reboot öncesi çalışmayanın JVM'leri ürünle birlikte kapanır.
            </li>
            <li>
              JVM'lere geçmeden önce süreç listesinin durulması beklenir (sunucu başına en çok ~5
              dk); bu sırada geç kalkan, reboot öncesi çalışmayan ürün de <b>kapatılır</b>.
            </li>
            <li>Kalan JVM'ler tek tek işlenir; süreç öldürülmez (kill yok).</li>
          </ul>
          <div
            role="alert"
            className="rounded-lg border px-3 py-2"
            style={{
              borderColor: 'var(--status-danger)',
              background: 'var(--status-danger-bg)',
              color: 'var(--status-danger)'
            }}
          >
            <b>Dikkat: reboot öncesi çalışmayan ürün KAPATILIR.</b> JBoss domain'i (Host
            Controller), WAS (uygulama sunucuları, nodeagent, dmgr) ya da CTG kapatılınca{' '}
            <b>üzerindeki her şey kapanır</b>. Karar tamamen "önce" görüntüsüne dayanır; "önce"den
            sonra bilerek açılmış bir ürün varsa devam etmeyin. Önce görüntüsü boş olan sunucularda
            çalışan her ürün (Nginx/Apache/IHS/CTG/JBoss/WAS, prod dahil) kapatılır; önce görüntüsü
            eski betik sürümüyle alınmış sunucularda JBoss 7/8 kapatılmaz. Otomasyonun kapattığı her
            ürün sonuçta <b>kontrol edilecek</b> olarak işaretlenir.
          </div>
          <p>Yalnız "önce" görüntüsü alınmış sunucular işlenir.</p>
          {onayBos.length > 0 && (
            <div
              role="alert"
              className="rounded-lg border px-3 py-2 space-y-1"
              style={{
                borderColor: 'var(--status-warning)',
                background: 'var(--status-warning-bg)',
                color: 'var(--status-warning)'
              }}
            >
              <div className="flex items-center gap-1 font-semibold">
                <ExclamationTriangleIcon className="w-4 h-4" /> Önce görüntüsü boş sunucular (
                {onayBos.length})
              </div>
              <div className="font-mono">{onayBos.join(', ')}</div>
              <div>
                {ONCE_BOS_METNI} Başka bir neden yoksa sonuç "Karşılaştırma dışı" olur (uyarı
                değil).
              </div>
            </div>
          )}
        </div>
      </Modal>
    </div>
  );
}
