// src/components/scalex/steps/OperationStep.tsx — işlem seçimi ve ona bağlı alanlar.
//
// İKİ KURAL BU DOSYADA:
//
// 1. KULLANICI PLAYBOOK DEĞİŞKENİ GÖRMEZ. `execution_mode`, `allow_partial_execution`,
//    `change_confirmation`, `bulk_change_confirmation` kelimeleri ekranda YOKTUR;
//    sunucu üretir (server/scalex/launch.cjs).
//
// 2. YÖNLENDİRME YOK. "Önce kontrol et" ile "Uygula" EŞİT ağırlıkta iki seçenektir:
//    "Önerilen" rozeti yok, biri önceden seçili gelmiyor, renk/boyut farkı yok. Ekran
//    ne olacağını ANLATIR, kullanıcı adına karar VERMEZ.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDownIcon, ExclamationTriangleIcon } from '@heroicons/react/24/outline';
import type { ScaleXAction, ScaleXMode, ScaleXWorkload } from '@/api/scalexApi';
import type { ScaleXLimits } from '@/hooks/useScaleXLimits';
import Collapse from '@/components/common/Collapse';

/** Bu adımda verilen kararların tamamı. */
export interface ScaleXIslemSecimi {
  action: ScaleXAction;
  executionMode: ScaleXMode;
  targetReplicas?: string;
  verificationTimeout: string;
  allowPartial: boolean;
  mailCc: string;
  hpaPin: boolean;
}

interface Props {
  apps: string[];
  workloads: ScaleXWorkload[];
  clusterCount: number;
  busy: boolean;
  /** Ayrı adım olarak kullanılırken "Önizle" düğmesinin hedefi. */
  onSubmit?: (v: ScaleXIslemSecimi) => void;
  /**
   * GÖMÜLÜ KİP (2026-10-13, "İşlem ve onay" tek adım). Verilirse "Önizle" düğmesi
   * çizilmez: seçim her değiştiğinde bildirilir — eksik/geçersizken `null`. Nadir
   * ayarlar (bekleme süresi, rapor CC, kısmi devam) "Gelişmiş" altında toplanır.
   */
  onChange?: (v: ScaleXIslemSecimi | null) => void;
  /**
   * Kullanicinin DAHA ONCE bu adimda verdigi kararlar. Ilk gelisinde `undefined`
   * olmalidir — dolu gelirse ekran on-secili gorunur ve notr sunum bozulurdu.
   */
  previous?: {
    action: ScaleXAction | null;
    executionMode: ScaleXMode | null;
    targetReplicas?: string;
    verificationTimeout: string;
    allowPartial: boolean;
    mailCc: string;
    hpaPin: boolean;
  };
  /** SUNUCUDAN gelen sinirlar; verilmezse asagidaki fabrika degerleri kullanilir. */
  limits?: ScaleXLimits;
}

// Her işlem TEK CÜMLEYLE ne yaptığını söyler — kullanıcı adını okuyup tahmin etmesin.
const ACTION_INFO: Record<ScaleXAction, { label: string; text: string }> = {
  stop: {
    label: 'Durdur',
    text: "Replica sayısını 0 yapar. Önceki değer cluster'da saklanır, istediğinde geri alabilirsin. HPA'ya dokunulmaz."
  },
  restore: {
    label: 'Geri Al',
    text: 'Daha önce durdurulan uygulamayı saklanan replica sayısına döndürür. Yalnızca kayıtlı durumu olan uygulamalar için seçilebilir.'
  },
  scale: {
    label: 'Ölçekle',
    text: "Replica sayısını verdiğin değere çeker. Artırma da azaltma da olabilir. HPA'ya dokunulmaz."
  }
};

// SONUC KONTROL BUTCESI — SANIYE.
//
// Eskiden uc onayarli secenek vardi (30/60/120 sn). Kullanici karari (2026-09-17):
// varsayilan 5 dakika, ekstra isteyen SANIYE cinsinden girsin. Sunucu tarafi ayni
// araligi bagimsiz dogrular (server/scalex/launch.cjs) — burasi yalnizca erken
// geri bildirim.
//
// DISA ACIK cunku sihirbaz sayfasi da AYNI varsayilani tohum olarak kullaniyor.
// Iki yerde iki sayi tutmak bu hatayi uretti: PR #98 burayi 300 yapti, `ScaleXPage`
// 60'ta kaldi ve kullanicinin isi 5 dk yerine 1 dk bekledi (2026-09-17).
//
// ARTIK YALNIZCA FABRIKA DEGERI. Gercek sinirlar SUNUCUDAN geliyor (`limits`
// prop'u, bkz. src/hooks/useScaleXLimits.ts) cunku admin onlari Admin > Sistem
// ekranindan degistirebiliyor ve degisiklik ANINDA gecerli oluyor. Ekran sayiyi
// elde tutsaydi, admin varsayilani 600 yaptiginda kullanici hala "30-3600 arasi"
// gorur, girdigi degeri sunucu reddeder ve sebebi hicbir yerde yazmazdi.
export const TIMEOUT_DEFAULT = '300';
export const TIMEOUT_MIN = 30;
export const TIMEOUT_MAX = 3600;

/** "300" -> "5 dk", "90" -> "1 dk 30 sn" — kullanici saniyeyi zihninde cevirmesin. */
export function humanSeconds(raw: string): string {
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) {
    return '';
  }
  const m = Math.floor(n / 60);
  const s = n % 60;
  if (!m) {
    return `${s} sn`;
  }
  return s ? `${m} dk ${s} sn` : `${m} dk`;
}

/**
 * Kapatmada "kaç dakikada başarısız sayılır" cümlesi. Çarpan Admin > Sistem ayarıdır
 * (`SCALEX_VERIFY_FAIL_MULTIPLIER`); ekran eskiden `× 2` diye kendisi hesaplıyordu ve admin
 * çarpanı değiştirince iş başka bir sürede başarısız sayılırken ekran eski süreyi yazıyordu.
 * Ayar okunamadıysa süre vaat edilmez.
 */
export function kapatmaMetni(timeout: string, limits?: ScaleXLimits): string {
  if (!limits || limits.stale) {
    return 'uyarı yazılır ama 0 olana kadar beklenir; başarısız sayılma süresi yönetici ayarından gelir (şu an okunamadı).';
  }
  if (limits.failMultiplier <= 1) {
    return 'bu süre içinde 0 olmazsa başarısız sayılır.';
  }
  const sure = humanSeconds(String(Number(timeout) * limits.failMultiplier));
  return `uyarı yazılır ama 0 olana kadar beklenir; ${sure} geçilirse başarısız sayılır.`;
}

const OperationStep: React.FC<Props> = ({
  apps,
  workloads,
  clusterCount,
  busy,
  onSubmit,
  onChange,
  previous,
  limits
}) => {
  const gomulu = !!onChange;
  // SINIRLAR SUNUCUDAN; gelmediyse fabrika degerleri (eski davranis).
  const tMin = limits?.timeoutMin ?? TIMEOUT_MIN;
  const tMax = limits?.timeoutMax ?? TIMEOUT_MAX;
  const tDefault = limits?.timeoutDefault ?? TIMEOUT_DEFAULT;
  // ILK SUNUM NOTR KALIR: `previous` YALNIZCA kullanici bu adimi bir kez doldurup
  // ilerledikten sonra dolar; ilk gelisinde `undefined`tir ve hicbir sey secili gelmez.
  // Kendi verdigi karari geri donunce hatirlamak yonlendirme DEGILDIR — tersine, bos
  // bir form gosterip "Önizle"ye basmasini istemek, `hpaPin`/`allowPartial` gibi
  // ayarlarini sessizce sifirliyordu.
  const [action, setAction] = useState<ScaleXAction | null>(previous?.action ?? null);
  // Önceden seçili DEĞİL — kullanıcı bilinçli olarak seçsin (bkz. dosya başı, kural 2).
  const [mode, setMode] = useState<ScaleXMode | null>(previous?.executionMode ?? null);
  const [replicas, setReplicas] = useState(previous?.targetReplicas ?? '');
  // VARSAYILAN ADMIN AYARINI IZLER (2026-10-14). Eskiden ilk render'daki deger donduruluyordu:
  // sinirlar (`/config`) adim acildiktan SONRA gelirse alan fabrika degerinde (300) kalir,
  // is admin'in varsayilaniyla degil o degerle calisirdi. Kullanici alana yazana kadar
  // deger HER render'da guncel varsayilandan turetilir; yazdigi an onun degeri kalir.
  const [timeoutGirilen, setTimeoutValue] = useState<string | null>(
    previous?.verificationTimeout ?? null
  );
  const timeout = timeoutGirilen ?? tDefault;
  const [allowPartial, setAllowPartial] = useState(previous?.allowPartial ?? true);
  // Sunucu ayni araligi bagimsiz dogrular; bu yalnizca erken geri bildirim ve
  // "Devam" dugmesini kapatmak icin.
  const timeoutNum = Number(timeout);
  const timeoutBad = !/^[0-9]{1,7}$/.test(timeout.trim()) || timeoutNum < tMin || timeoutNum > tMax;
  const [mailCc, setMailCc] = useState(previous?.mailCc ?? '');
  // HPA sabitleme ONCEDEN SECILI DEGIL: HPA'ya dokunmak politikanin tersi, kullanici
  // bilinçli olarak istemeli.
  const [hpaPin, setHpaPin] = useState(previous?.hpaPin ?? false);

  const picked = useMemo(() => workloads.filter((w) => apps.includes(w.name)), [workloads, apps]);
  // `Geri Al` YALNIZCA kayıtlı durumu olan uygulamalarda seçilebilir. Bugün bu, iş
  // çalıştıktan SONRA `STATE;FAIL` ("Run stop first") olarak öğreniliyor.
  // TEKILLESTIRME SART: `picked` (cluster × uygulama) satirlarindan geliyor, yani ayni
  // uygulama uc cluster'da bulunuyorsa listede UC KEZ cikiyordu — "api, api, api için
  // HPA tanımlı" gibi. Ad bazinda tekillestirip, gerektiginde HANGI cluster oldugunu
  // ayrica soyluyoruz.
  const uniq = (ws: typeof picked) => [...new Set(ws.map((w) => w.name))];

  const notRestorable = uniq(picked.filter((w) => !w.restorable));
  const restoreBlocked = notRestorable.length > 0;
  // KISMEN geri alinabilir uygulamalar: A cluster'inda kayit var, B'de yok. Kesif
  // listesinde mavi "geri alınabilir" rozeti gorunurken burada "geri alınamaz" yazmasi
  // kullaniciyi iki ekran arasinda birakiyordu; hangi cluster oldugunu SOYLUYORUZ.
  const partiallyRestorable = notRestorable.filter((n) =>
    picked.some((w) => w.name === n && w.restorable)
  );
  const blockingClusters = [...new Set(picked.filter((w) => !w.restorable).map((w) => w.cluster))];
  const alreadyStopped = uniq(picked.filter((w) => w.specReplicas === 0));
  const withHpa = uniq(picked.filter((w) => w.hasHpa));

  // HPA SABITLEME yalnizca `Ölçekle`/`Geri Al` ve hedef >= 1 icin anlamli:
  //   * `Durdur`da gereksiz — replica 0'da HPA kendiliğinden devre dışı kalır
  //     (`ScalingActive=False`), üstelik `minReplicas` 0 olamaz.
  //   * `Geri Al`da hedef, durdurma sırasında saklanan sayıdır ve 0 OLABİLİR
  //     (zaten 0 replikadayken durdurulmuş uygulamalar). Hedefi 0 ya da bilinmeyen bir
  //     geri almada sabitleme ya API tarafından reddedilir ya da uygulamayı 0'da
  //     KİLİTLER — yani "geri al" hiçbir şeyi ayağa kaldırmaz. O yüzden sabitleme
  //     yalnızca hedefi BİLİNEN ve >= 1 olan geri almalarda sunulur.
  const restoreTargets = picked.map((w) => w.previousReplicas);
  const restoreTargetsKnown =
    restoreTargets.length > 0 && restoreTargets.every((n) => typeof n === 'number' && n >= 1);
  const pinRelevant =
    (action === 'scale' && /^[1-9][0-9]*$/.test(replicas)) ||
    (action === 'restore' && restoreTargetsKnown);
  const pinOffered = pinRelevant && withHpa.length > 0 && mode === 'apply';
  // `Ölçekle` ile 0, geri alınacak kayıt BIRAKMAZ (playbook durumu yalnızca `Durdur`
  // dalında saklar). İki yol da 0'a götürürken birinin hafızası olması, diğerinin
  // olmaması bir tuzaktı — sunucu da ayrıca reddediyor.
  const scaleToZero = action === 'scale' && replicas.trim() === '0';
  const replicasValid = action !== 'scale' || (/^[0-9]+$/.test(replicas) && !scaleToZero);
  // `timeoutBad` de kapiya girer: gecersiz bir saniye degeri sunucuda 400 doner,
  // kullaniciyi oraya kadar goturmenin anlami yok.
  const canSubmit =
    !!action && !!mode && replicasValid && !timeoutBad && !(action === 'restore' && restoreBlocked);

  const secim: ScaleXIslemSecimi | null = canSubmit
    ? {
        action: action!,
        executionMode: mode!,
        ...(action === 'scale' ? { targetReplicas: replicas } : {}),
        verificationTimeout: timeout,
        allowPartial,
        mailCc: mailCc.trim(),
        hpaPin: pinOffered && hpaPin
      }
    : null;
  // GÖMÜLÜ KİPTE seçim üst bileşene bildirilir. Bağımlılık nesnenin KENDİSİ değil düz
  // metnidir: nesne her render'da yeni referanstır ve bildirim sonsuz döngüye girerdi.
  const secimAnahtari = JSON.stringify(secim);
  const bildir = useRef(onChange);
  useEffect(() => {
    bildir.current = onChange;
  });
  useEffect(() => {
    bildir.current?.(JSON.parse(secimAnahtari) as ScaleXIslemSecimi | null);
  }, [secimAnahtari]);

  // "Gelişmiş" kullanıcı açana kadar kapalı; içinde GEÇERSİZ bir değer varsa hata
  // gizli kalmasın diye kendiliğinden açık çizilir.
  const [gelismisAcik, setGelismisAcik] = useState(false);
  const gelismisGorunur = !gomulu || gelismisAcik || timeoutBad;
  // Varsayılandan farklı bırakılan ayarlar kapalıyken de söylenir (sessiz ayar olmasın).
  const gelismisOzeti = [
    timeout !== tDefault ? `bekleme ${humanSeconds(timeout) || timeout}` : '',
    mailCc.trim() ? 'rapor CC' : '',
    clusterCount > 1 && !allowPartial ? 'hepsi ya da hiçbiri' : ''
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <div className="space-y-6">
      <div>
        <p className="text-xs font-medium text-[var(--text-muted)] mb-2">İşlem</p>
        <div className="grid gap-2 sm:grid-cols-3">
          {(Object.keys(ACTION_INFO) as ScaleXAction[]).map((a) => {
            const disabled = busy || (a === 'restore' && restoreBlocked);
            const active = action === a;
            return (
              <button
                key={a}
                type="button"
                disabled={disabled}
                onClick={() => setAction(a)}
                // SECILI DURUM EKRAN OKUYUCUYA ILETILMELI: secim yalnizca kenarlik ve
                // arka plan RENGIYLE anlatiliyordu. Yikici bir araçta "hangi işlem
                // seçili" bilgisini göremeyen kullanıcı, kör bir onaya sürüklenir.
                aria-pressed={active}
                className={`text-left rounded-xl border p-3 transition-colors ${
                  active
                    ? 'border-[var(--accent)] bg-[var(--accent-bg)]'
                    : 'border-[var(--border)] hover:border-[var(--border-strong)]'
                } ${disabled ? 'opacity-50 cursor-not-allowed' : ''}`}
              >
                <span className="block text-sm font-semibold text-[var(--text-primary)]">
                  {ACTION_INFO[a].label}
                </span>
                <span className="block mt-1 text-xs text-[var(--text-muted)]">
                  {ACTION_INFO[a].text}
                </span>
              </button>
            );
          })}
        </div>
        {/* Devre disi birakilan kartin ACIKLAMASI ekranin en soluk metni olmamali —
            amber cerceve. Ayrica NE YAPILACAGINI da soyluyor: eskiden yalnizca
            "seçilemiyor" yaziyordu ve kullanici geri gidip elle desecmesi gerektigini
            kendi bulmak zorundaydi. */}
        {/* GOMULU KIPTE TEK SATIR (2026-10-14). Bu aciklama her DURDURMA isleminde amber bir
            kutu olarak cikiyordu: durdurulacak bir uygulamanin kayitli durumu dogal olarak
            yoktur, yani kutu neredeyse her ziyarette goruluyor ve asil secimi asagi itiyordu.
            Bilgi kaybolmadi — kartin altinda tek satir, ayrintisi bir tik uzakta. */}
        {restoreBlocked && gomulu && (
          <details className="mt-2 text-xs text-[var(--text-secondary)]">
            <summary className="cursor-pointer select-none">
              <strong>Geri Al</strong> şu an seçilemiyor — neden?
            </summary>
            <p className="mt-1 rounded-lg border border-amber-200 bg-amber-50 p-2 text-amber-900">
              <span>
                <strong>Geri Al</strong> seçilemiyor: <strong>{notRestorable.join(', ')}</strong>{' '}
                için portalda kayıtlı durum yok
                {blockingClusters.length > 0 && (
                  <>
                    {' '}
                    (<span className="font-mono">{blockingClusters.join(', ')}</span>)
                  </>
                )}
                .
                {partiallyRestorable.length > 0 && (
                  <>
                    {' '}
                    <strong>{partiallyRestorable.join(', ')}</strong> bazı cluster'larda geri
                    alınabilir, hepsinde değil — bu yüzden işlem tümü için kapalı.
                  </>
                )}{' '}
                Geri almak için bir önceki adıma dönüp bu uygulamaları seçimden çıkarın.
              </span>
            </p>
          </details>
        )}
        {restoreBlocked && !gomulu && (
          <div className="mt-2 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
            <ExclamationTriangleIcon aria-hidden="true" className="w-4 h-4 flex-shrink-0 mt-0.5" />
            <span>
              <strong>Geri Al</strong> seçilemiyor: <strong>{notRestorable.join(', ')}</strong> için
              portalda kayıtlı durum yok
              {blockingClusters.length > 0 && (
                <>
                  {' '}
                  (<span className="font-mono">{blockingClusters.join(', ')}</span>)
                </>
              )}
              .
              {partiallyRestorable.length > 0 && (
                <>
                  {' '}
                  <strong>{partiallyRestorable.join(', ')}</strong> bazı cluster'larda geri
                  alınabilir, hepsinde değil — bu yüzden işlem tümü için kapalı.
                </>
              )}{' '}
              Geri almak için bir önceki adıma dönüp bu uygulamaları seçimden çıkarın.
            </span>
          </div>
        )}
      </div>

      {action === 'scale' && (
        <div>
          <label
            htmlFor="scalex-replicas"
            className="block text-xs font-medium text-[var(--text-muted)] mb-1.5"
          >
            Hedef replica sayısı
          </label>
          <input
            id="scalex-replicas"
            type="number"
            min={0}
            value={replicas}
            disabled={busy}
            onChange={(e) => setReplicas(e.target.value)}
            className="w-40 px-3 py-2 text-sm rounded-lg border border-[var(--border)] bg-[var(--bg-surface)]
                       text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
          />
          {scaleToZero && (
            <p className="mt-1.5 text-xs text-red-600">
              0 için <strong>Durdur</strong> işlemini kullanın — önceki değer saklanır ve geri
              alabilirsiniz. "Ölçekle" ile 0 verildiğinde geri alınacak bir kayıt oluşmaz.
            </p>
          )}
          {!replicasValid && !scaleToZero && replicas !== '' && (
            <p className="mt-1 text-xs text-red-600">1 veya daha büyük bir tam sayı girin.</p>
          )}
        </div>
      )}

      {action === 'stop' && alreadyStopped.length > 0 && (
        <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
          <ExclamationTriangleIcon aria-hidden="true" className="w-4 h-4 flex-shrink-0 mt-0.5" />
          <span>{alreadyStopped.join(', ')} zaten 0 replica ile çalışıyor.</span>
        </div>
      )}

      {withHpa.length > 0 && action === 'stop' && (
        <p className="text-xs text-[var(--text-muted)]">
          {withHpa.join(', ')} için HPA tanımlı. <strong>Sorun değil:</strong> replica 0 olduğunda
          Kubernetes HPA'yı devre dışı bırakır, uygulama 0'da kalır. HPA'ya dokunulmaz ve iş bunu
          çalıştıktan sonra doğrular.
        </p>
      )}

      {withHpa.length > 0 && action !== 'stop' && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 space-y-2 text-xs text-amber-900">
          <p>
            <strong>{withHpa.join(', ')} için HPA tanımlı.</strong> Replica 1'in üstüne çıktığı anda
            HPA devreye girer ve 15–60 saniye içinde kendi hesabına döner —{' '}
            <strong>verdiğin değer kalıcı olmayabilir.</strong>
          </p>
          {pinOffered && (
            <label className="flex items-start gap-2 cursor-pointer">
              <input
                type="checkbox"
                className="mt-0.5"
                checked={hpaPin}
                disabled={busy}
                onChange={(e) => setHpaPin(e.target.checked)}
              />
              <span>
                HPA'yı bu işlem süresince <strong>geçici olarak sabitle</strong>
                <span className="block mt-0.5 text-amber-800">
                  Mevcut min/max saklanır, işlem bitince iade edilir — iş yarıda kesilse bile.
                  HPA'ya dokunulduğu için denetim kaydına yazılır.
                </span>
              </span>
            </label>
          )}
        </div>
      )}

      {/* NÖTR SUNUM. İki seçenek aynı boyut, aynı çerçeve, aynı renk; hiçbiri
          önceden seçili değil ve hiçbirinde "Önerilen" etiketi yok. */}
      <div>
        <p className="text-xs font-medium text-[var(--text-muted)] mb-2">Nasıl çalıştırılsın?</p>
        <div className="grid gap-2 sm:grid-cols-2">
          {/* `aria-pressed`: bu ekrandaki EN TEHLIKELI bilgi hangi modun secili
              oldugudur ("Önce kontrol et" mi, "Uygula" mı) ve yalnizca renkle
              anlatiliyordu. `disabled` gorunumu de islem kartlariyla ayni tutuldu —
              ayni ekranda iki farkli devre disi gorunumu vardi. */}
          <button
            type="button"
            disabled={busy}
            onClick={() => setMode('dry_run')}
            aria-pressed={mode === 'dry_run'}
            className={`text-left rounded-xl border p-3 transition-colors ${
              mode === 'dry_run'
                ? 'border-[var(--accent)] bg-[var(--accent-bg)]'
                : 'border-[var(--border)] hover:border-[var(--border-strong)]'
            } ${busy ? 'opacity-50 cursor-not-allowed' : ''}`}
          >
            <span className="block text-sm font-semibold text-[var(--text-primary)]">
              Önce kontrol et
            </span>
            <span className="block mt-1 text-xs text-[var(--text-muted)]">
              Bağlantı, yetki ve hedefler denetlenir. Hiçbir şey değiştirilmez.
            </span>
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => setMode('apply')}
            aria-pressed={mode === 'apply'}
            className={`text-left rounded-xl border p-3 transition-colors ${
              mode === 'apply'
                ? 'border-[var(--accent)] bg-[var(--accent-bg)]'
                : 'border-[var(--border)] hover:border-[var(--border-strong)]'
            } ${busy ? 'opacity-50 cursor-not-allowed' : ''}`}
          >
            <span className="block text-sm font-semibold text-[var(--text-primary)]">Uygula</span>
            <span className="block mt-1 text-xs text-[var(--text-muted)]">
              Değişiklik gerçekten yapılır. Prod ortamında onay adımları devreye girer.
            </span>
          </button>
        </div>
      </div>

      {/* Dugme ve icerik TEK sarmalayicida: kapaliyken icerik sifir yukseklikte kalir ama
          ust kapsayicinin `space-y` boslugu bos bir satir daha acardi. */}
      <div>
        {gomulu && (
          <button
            type="button"
            onClick={() => setGelismisAcik((v) => !v)}
            aria-expanded={gelismisGorunur}
            aria-controls="scalex-gelismis"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            <ChevronDownIcon
              aria-hidden="true"
              className={`w-3.5 h-3.5 transition-transform ${gelismisGorunur ? 'rotate-180' : ''}`}
            />
            Gelişmiş
            {!gelismisGorunur && gelismisOzeti && (
              <span className="font-normal text-[var(--text-muted)]">— {gelismisOzeti}</span>
            )}
          </button>
        )}
        <Collapse open={gelismisGorunur}>
          <div
            id="scalex-gelismis"
            className={`space-y-6 ${gomulu ? 'pt-4' : ''}`}
            {...(gelismisGorunur ? {} : { inert: true })}
          >
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="scalex-timeout"
                  className="block text-xs font-medium text-[var(--text-muted)] mb-1.5"
                >
                  Sonucu ne kadar bekleyelim? (saniye)
                </label>
                <input
                  id="scalex-timeout"
                  type="number"
                  inputMode="numeric"
                  min={tMin}
                  max={tMax}
                  step={30}
                  value={timeout}
                  disabled={busy}
                  onChange={(e) => setTimeoutValue(e.target.value)}
                  aria-describedby="scalex-timeout-help"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-[var(--border)] bg-[var(--bg-surface)]
                           text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
                />
                {timeoutBad ? (
                  <p className="mt-1 text-xs text-red-600">
                    {tMin}–{tMax} arası bir saniye değeri girin.
                  </p>
                ) : (
                  <p id="scalex-timeout-help" className="mt-1 text-xs text-[var(--text-muted)]">
                    {humanSeconds(timeout)} · <strong>Açarken</strong> bu süre dolunca uyarı yazılır
                    ve iş başarılı biter. <strong>Kapatırken</strong>{' '}
                    {kapatmaMetni(timeout, limits)}
                  </p>
                )}
              </div>
              <div>
                <label
                  htmlFor="scalex-cc"
                  className="block text-xs font-medium text-[var(--text-muted)] mb-1.5"
                >
                  Rapor CC (isteğe bağlı)
                </label>
                <input
                  id="scalex-cc"
                  type="text"
                  value={mailCc}
                  disabled={busy}
                  placeholder="ekip@ornekbanka.invalid"
                  onChange={(e) => setMailCc(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-[var(--border)] bg-[var(--bg-surface)]
                           text-[var(--text-primary)] placeholder-[var(--text-muted)]
                           focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
                />
                <p className="mt-1 text-xs text-[var(--text-muted)]">
                  Rapor her durumda sana gönderilir.
                </p>
              </div>
            </div>

            {clusterCount > 1 && (
              <label className="flex items-start gap-2.5 text-sm cursor-pointer">
                <input
                  type="checkbox"
                  className="mt-1"
                  checked={allowPartial}
                  disabled={busy}
                  onChange={(e) => setAllowPartial(e.target.checked)}
                />
                {/* Baslik etiketin ikinci duzeyinde (Sonar S6853: ic ice uc duzeyde ad okunmuyor). */}
                <span className="text-[var(--text-primary)]">
                  <span>Bir hedef başarısız olursa diğerlerine devam et</span>
                  <span className="block text-xs text-[var(--text-muted)] mt-0.5">
                    Kapatırsan “hepsi ya da hiçbiri” çalışır: tek bir ön kontrol hatası tüm işlemi
                    iptal eder ve cluster'da hiçbir değişiklik olmaz.
                  </span>
                </span>
              </label>
            )}
          </div>
        </Collapse>
      </div>

      {!gomulu && (
        <div className="flex justify-end border-t border-[var(--border)] pt-4">
          <button
            type="button"
            className="btn-primary"
            disabled={busy || !secim}
            onClick={() => secim && onSubmit?.(secim)}
          >
            Önizle
          </button>
        </div>
      )}
    </div>
  );
};

export default OperationStep;
