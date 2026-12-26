// src/components/server_hub/ServerHubPage.tsx — Server Hub (2026-09-21).
//
// Kullanici: "sunucu reboot oldugunda her sey dogru acilacak mi ve sunucularda atil bir sey var mi;
// Nginx Hub gibi ama RAPOR gibi gozuksun: once genel durum bar ve yuvarlak grafiklerle".
// Veri: gunluk server_hub_scan (dbo.Server_Hub_*), degerlendirme sunucuda (server/server-hub/assess.cjs).
// Sunucu satiri -> "Simdi tara" (reboot oncesi tek sunucu) ve "Duzelt" (once PLAN, sonra onay).
import HelpModal from '@/components/common/HelpModal';
import YardimDugmesi from '@/components/common/YardimDugmesi';
import AkanSayi from '@/components/common/AkanSayi';
import React, { useCallback, useDeferredValue, useEffect, useMemo, useState } from 'react';
import {
  ServerStackIcon,
  ArrowPathIcon,
  MagnifyingGlassIcon,
  BoltIcon,
  WrenchScrewdriverIcon,
  XMarkIcon,
  ExclamationTriangleIcon,
  InformationCircleIcon,
  CheckCircleIcon,
  ShieldExclamationIcon,
  BookOpenIcon
} from '@heroicons/react/24/outline';
import {
  serverHubApi,
  type ShOverview,
  type ShHostRow,
  type ShHostDetail,
  type ShFindingRow,
  type ShReadiness,
  type ShFinding,
  type ShSeverity,
  type ShFindingsResult,
  type ShJvm,
  type ShSummary,
  type ShEnvBlock,
  type ShStaleFleet,
  type ShRollback,
  type ShUnattributed,
  type ShFix,
  type ShVeriGelmeyen
} from '@/api/serverHubApi';
import { useJobTracker } from '@/contexts/JobTrackerContext';
import { Modal } from '@/components/common/Modal';
import { useEscIleKapat } from '@/components/common/pencereKlavye';
import { TableEmptyRow } from '@/components/common/EmptyState';
import { TekrarRozeti } from '@/components/server_hub/TekrarRozeti';
import { fmtNumber, fmtDate } from '@/utils/datetime';
import { toast } from '@/hooks/useToast';
import { IsDugmesi } from '@/components/common/IsDugmesi';
import { taraIsi } from './taraIsi';
import { useAsyncEffect } from '@/hooks/useAsyncEffect';
import { useNavigate } from 'react-router-dom';
import KurallarTab from './KurallarTab';
import TopluAutoStartTab from './TopluAutoStartTab';
import TopluRestartTab from './TopluRestartTab';
import KopyaDurumuTab from './KopyaDurumuTab';
import { useAuth } from '@/contexts/AuthContext';
import Uygulama360Tab from './Uygulama360Tab';
import RetirementAnaliziSekmesi from './RetirementAnaliziSekmesi';
import {
  ElleKontrolHucresi,
  ElleKontrolIsareti,
  ElleKontrolPenceresi,
  elleKontrolGeriAl,
  elleSuzgec
} from './BulguElleKontrol';
import { AnalizAcContext } from './AnalizRozeti';
import { EarTablo, type EarGorunum, type EarKolon } from './EarTablo';
import { useOrtakGorunumler } from './ortakGorunumler';
import { useSunucuLimiti, LimitNotu, sunucuAdlari, limitAsildi } from './sunucuLimiti';
import { LoadingLogo } from '@/components/common/LoadingLogo';
import LoadError from '@/components/common/LoadError';
import { guncelOku, useSonIstek } from '@/hooks/useSonIstek';
import { SekmeKabi, useSekmeGorunur } from './sekmeGorunurlugu';
import * as shOnbellek from './shOnbellek';
import KodRehberi from './KodRehberi';
import { KodGorunurSaglayici, useKodGorunur, useKodGosterSecimi } from './kodGorunurlugu';
import SunucuPaneli from './SunucuPaneli';
import { useRetireEtiketleri } from './useRetireEtiketleri';
import { jvmNesilEtiketi, jvmSayisiMetni } from './jvmNesil';
import { useOnay } from '@/components/common/OnayPenceresi';
import Donut from '@/components/common/Donut';
import {
  XmlAutoStartKapatPenceresi,
  xmlKapatAdaylari,
  xmlKapatilabilir,
  xmlKapatSunucuEngeli
} from './XmlAutoStartKapat';
import {
  autoStartAnahtari,
  autoStartBaslat,
  isMetni,
  kapatEngeli,
  useAutoStartIsleri,
  autoStartIsVar,
  autoStartBittiDinle,
  useAutoStartSonuclari,
  type AutoStartIsDurumu,
  type AutoStartBitisi
} from './autoStartIsi';
import { ArkaPlan } from '@/components/common/ArkaPlan';
import VeriKaynagi from '@/components/common/VeriKaynagi';
import { lazyWithRetry } from '@/utils/lazyWithRetry';
import { SekmeIsareti } from '@/components/common/SekmeIsareti';
import { useAdresSekmesi } from '@/hooks/useAdresSekmesi';

// Agir sekmeler sayfayla degil, ilk acilislarinda iner (sinir: SekmeKabi).
const EarEnvanterTab = lazyWithRetry(() => import('./EarEnvanterTab'));
const EarTemizlikTab = lazyWithRetry(() => import('./EarTemizlikTab'));

const SM_BTN =
  'inline-flex items-center gap-1 h-7 px-2.5 text-[11px] font-medium leading-none rounded-lg border whitespace-nowrap disabled:opacity-40';
const smBtn = (primary = false): React.CSSProperties =>
  primary
    ? // Eskiden tanimsiz --accent-fg -> #fff: koyu temada acik mavi uzerinde 1.45:1 idi (gercek Chrome, 2026-11-07).
      { background: 'var(--accent)', borderColor: 'var(--accent)', color: 'var(--text-on-accent)' }
    : {
        borderColor: 'var(--border)',
        background: 'var(--bg-surface)',
        color: 'var(--text-primary)'
      };
const TERMINAL = new Set(['successful', 'failed', 'error', 'canceled']);
const nf = (n: number | null | undefined) => (n == null ? '—' : fmtNumber(n));

const SEV: Record<
  ShSeverity,
  {
    label: string;
    color: string;
    bg: string;
    icon: React.ComponentType<{ className?: string; style?: React.CSSProperties }>;
  }
> = {
  ok: {
    label: 'sorun yok',
    color: 'var(--status-success)',
    bg: 'var(--status-success-bg)',
    icon: CheckCircleIcon
  },
  info: {
    label: 'bilgi',
    color: 'var(--status-info)',
    bg: 'var(--status-info-bg)',
    icon: InformationCircleIcon
  },
  warning: {
    label: 'uyarı',
    color: 'var(--status-warning)',
    bg: 'var(--status-warning-bg)',
    icon: ExclamationTriangleIcon
  },
  danger: {
    label: 'kritik',
    color: 'var(--status-danger)',
    bg: 'var(--status-danger-bg)',
    icon: ShieldExclamationIcon
  }
};
const AREA: Record<string, string> = {
  init: 'Init script',
  jboss: 'JBoss',
  jvm: 'JVM',
  web: 'Web sunucu',
  ip: 'IP',
  ssh: 'SSH',
  scan: 'Tarama',
  ear: 'Uygulama (EAR)',
  capraz: 'Çapraz kontrol',
  sunucu: 'Sunucu'
};

// ── Sozlesme v3, dalga 1: "OLCULEMEDI" ILE "YOK / KAPALI / 0" AYRI ──────────────────────
//
// Kural 6: okunamayan sey ekranda 0 / yok / kapali / temiz diye GOSTERILMEZ. Sunucu (assess +
// index) olculemeyeni artik ayri tasiyor (runningKnown, runningSrc, jvmsUnmeasured,
// summary.jvm.unmeasured, notRunningUnmeasured, 'unverified' IP, INIT UNREADABLE, staleFleet);
// bu blok o alanlari OKUR ve ayri etiketle basar.
//
// YEREL TIP GENISLETMESI: alanlarin bir kismi burada yerel (sayaclar, runningKnown). Dalga 2 ile
// eklenenler (staleFleet, rollback, schemaUnknown, targetsTruncated, unattributed) serverHubApi.ts'te;
// tur 4: targetsDynamic, trafficState/trafficReason, unattributed[].reason, cfgSrc, fresh.
// Yeni alanlarin hepsi ISTEGE BAGLIDIR: eski sunucu yaniti alani tasimaz, ekran o zaman eski
// davranisi gosterir ve eksik sayaci "0" diye UYDURMAZ (alan yoksa satir hic basilmaz).
//
// Bekci: server/server-hub/__tests__/ui-v2.test.js (bu yardimcilari kaynaktan derleyip cagirir;
// bantlari jsx fabrikasiyla CAGIRIR, yerlesimi AST ile denetler).
type ShHostRowV3 = ShHostRow & { jvmsUnmeasured?: number };
type ShJvmV3 = ShJvm & { runningKnown?: boolean | null; runningSrc?: string | null };
type ShWebV3 = ShHostDetail['web'][number] & { runningSrc?: string | null };
/** scanVer / note: index.cjs hostDetail BUNLARI ZATEN DONUYOR (bkz. tarayiciKimligi). */
type ShHostDetailV3 = Omit<ShHostDetail, 'jvms' | 'web'> & {
  jvms: ShJvmV3[];
  web: ShWebV3[];
  scanVer?: string | null;
  note?: string | null;
};
type TaramadanDusen = NonNullable<ShFindingsResult['taramadanDusen']>;
type ShSummaryV3 = ShSummary & {
  jvm: ShSummary['jvm'] & { unmeasured?: number; retireBlockedByWebTier?: number };
  /** unverified: sozlesmede donuk DEGIL; gelirse ayri dilim, gelmezse etiket durumu soyler. */
  ips: ShSummary['ips'] & { unverified?: number };
  /** unreadableFiles: assess HESAPLIYOR ama ekran okumuyordu - cogunluk kurulamadiginda kart
   *  "0 uyumlu / 0 farkli" diyor ve OZELLIK BOZUK gibi gorunuyordu (bkz. initUyumMetni). */
  init: ShSummary['init'] & {
    unreadableFiles?: number;
    /** olcutDosyasi / otherDiffFiles: uyum yalniz start.sh uzerinden olculur (2026-10-06). */
    olcutDosyasi?: string | null;
    otherDiffFiles?: number;
  };
  /** syntaxUnknown: ayni korluk web tarafinda - nginx -t erisimden duserse sinif UNKNOWN olur,
   *  kart yalniz syntaxOk/syntaxFail bastigi icin "0 / N OK, 0 hatali" cikiyordu. */
  web: Record<
    string,
    ShSummary['web'][string] & { notRunningUnmeasured?: number; syntaxUnknown?: number }
  >;
  byEnv?: Record<string, ShEnvBlock & { jvmUnmeasured?: number }>;
  /** URUN BASINA KART (kullanici 2026-10-06): her urunun kendi init bari. `olcutHosts` payda,
   *  `noOlcutHosts` ise olcut dosyasi (/vhosting agaci) HIC olmayan sunucular - onlar
   *  "uyumsuz" DEGIL "olculemedi"dir ve paydaya girmez. Alan gelmezse ekran eski tek
   *  "Init script uyumu" kartina duser (0 uydurulmaz). */
  productInit?: Record<
    string,
    ShSummaryV3['init'] & { olcutHosts?: number; noOlcutHosts?: number }
  >;
  /** JBoss'un sozdizimi olcumu YOK; karsiligi "yapilandirma okunabildi mi" (jboss-cli). */
  jbossCli?: {
    hosts: number;
    ok: number;
    fail: number;
    denied: number;
    skip: number;
    noRow: number;
    /** kalinti JBoss dizini olan sunucu (CLI paydasina girmez) */
    kalinti?: number;
  };
  /** Son tam taramada gorulmeyen sunucular (silinmis/envanterden cikmis) - sayilara girmez. */
  taramadanDusen?: TaramadanDusen;
  /** Kartlar AYRIK KUME DEGIL: ayni sunucu birden fazla urun tasiyabilir (RHA+JBOSS8,
   *  IHS+JBOSS7, hatta dordu birden). Bu sayi olmazsa kart toplamlari filo sayisini asar
   *  ve ekran "sayilar sisik" gibi okunur. */
  productOverlap?: { multi: number; combos: { combo: string; hosts: number }[] };
};
type ShOverviewV3 = Omit<ShOverview, 'hosts' | 'summary'> & {
  hosts: ShHostRowV3[];
  summary: ShSummaryV3 | null;
};
type CalismaKaniti = {
  running: boolean;
  runningKnown?: boolean | null;
  runningSrc?: string | null;
};

/** Sayi alani GELDIYSE sayidir; gelmediyse (eski sunucu) "bilinmiyor" - asla 0 degil. */
const sayiMi = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);

/**
 * runningKnown (sozlesme v3) = running_src !== 'UNMEASURED'. hidepid'li sunucuda ps baskasinin
 * surecini gostermez; JVM'in "running=0" satiri o zaman "kapali" DEGIL "bilinmiyor"dur.
 * Alan yoksa (eski satir / eski sunucu) bilinen sayilir - C'nin NULL kurali ile ayni.
 */
function jvmCalismaBilinir(j: {
  runningKnown?: boolean | null;
  runningSrc?: string | null;
}): boolean {
  if (j.runningKnown === false) {
    return false;
  }
  return String(j.runningSrc || '').toUpperCase() !== 'UNMEASURED';
}

/**
 * JVM tablosu "Durum" hucresi. `sema` = sunucu ayrintisinin schemaUnknown'u (C3): sys.columns
 * okunamadiginda running_src hic secilmez ve running=0 satiri "bilinmiyor" gelir. Sebep o zaman
 * hidepid/ps korlugu DEGIL semadir; yanlis sebep operatoru yanlis yere baktirir.
 */
function jvmDurumu(
  j: CalismaKaniti,
  sema = false
): { metin: string; renk: string; aciklama: string } {
  if (!jvmCalismaBilinir(j)) {
    return sema
      ? {
          metin: 'bilinmiyor (şema okunamadı)',
          renk: SEV.warning.color,
          aciklama:
            'Çalışma durumu ölçülemedi: Server Hub şeması (sys.columns) okunamadığı için çalışma kaynağı (running_src) seçilemedi. Bu "kapalı" demek DEĞİL.'
        }
      : {
          metin: 'bilinmiyor (süreç görünmüyor)',
          renk: SEV.warning.color,
          aciklama:
            'Çalışma durumu ölçülemedi: sunucuda süreç listesi kısıtlı (hidepid) ve JBoss CLI durum vermedi. Bu "kapalı" demek DEĞİL.'
        };
  }
  if (j.running) {
    return { metin: 'çalışıyor', renk: SEV.ok.color, aciklama: '' };
  }
  return { metin: 'kapalı', renk: 'var(--status-neutral)', aciklama: '' };
}

/** Web urunu karti: running_src=UNMEASURED iken "calismiyor" DEGIL. `sema`: bkz. jvmDurumu. */
function webDurumu(
  w: { running: boolean; runningSrc?: string | null },
  sema = false
): {
  metin: string;
  renk: string;
} {
  if (String(w.runningSrc || '').toUpperCase() === 'UNMEASURED') {
    return {
      metin: sema ? 'bilinmiyor (şema okunamadı)' : 'bilinmiyor (süreç görünmüyor)',
      renk: 'var(--status-neutral)'
    };
  }
  if (w.running) {
    return { metin: 'çalışıyor', renk: SEV.ok.color };
  }
  return { metin: 'çalışmıyor', renk: SEV.warning.color };
}

/**
 * Sunucular sekmesindeki ozet kartlari ve liste hucresi basliklari icin OLCULEMEYEN calisma
 * durumunun SEBEBI. `sema` = /overview schemaUnknown (C3): sys.columns okunamadiginda running_src
 * hic secilmez; sebep o zaman hidepid/ps korlugu DEGIL semadir (bkz. jvmDurumu).
 */
function olcumSebebi(sema: boolean): string {
  return sema ? 'şema okunamadı' : 'süreç görünmüyor';
}
function olculemeyenAciklama(tur: 'jvm' | 'web', sema: boolean): string {
  if (sema) {
    return tur === 'jvm'
      ? "Server Hub şeması (sys.columns) okunamadı: çalışma kaynağı (running_src) seçilemedi — bu JVM'ler ne çalışan ne kapalı sayıldı."
      : "Server Hub şeması (sys.columns) okunamadı: web sürecinin çalışma kaynağı (running_src) seçilemedi — 'çalışmıyor' sayılmadı.";
  }
  return tur === 'jvm'
    ? "Süreç listesi kısıtlı (hidepid) ve CLI durum vermedi: bu JVM'ler ne çalışan ne kapalı sayıldı."
    : "Süreç listesi kısıtlı (hidepid): bu sunucularda web sürecinin çalışıp çalışmadığı ölçülemedi — 'çalışmıyor' sayılmadı.";
}

/**
 * Init uyum kartinin alt satiri ve tonu (kural 6, uretim bulgusu 2026-10-05).
 *
 * OKUNAMAYAN DOSYA "FARKLI DEGIL" DEMEK DEGILDIR. Cogunluk hesabi okunamayan dosyalari DISARIDA
 * BIRAKIR (assess.cjs; dogru karar - yoksa okunamayan sunuculardaki ortak bos sha "filo
 * cogunlugu" olur ve gercek dosyalar DIFF gorunurdu). Ama bunun sonucu su: TUM dosyalar
 * okunamadiginda cogunluk HIC KURULAMAZ, `compliant` ve `diffFiles` ikisi de 0 kalir ve kart
 * "0 / N sunucu cogunlukla ayni - 0 dosya cogunluktan farkli" diyerek OZELLIGIN KENDISI BOZUK
 * gibi gorunur. Sunucu `unreadableFiles`i zaten sayiyordu (assess.cjs); ekran OKUMUYORDU.
 *
 * Okunamayan varken o sayi BASA alinir: kartin bas cumlesi "olcemedik" olmali, "uyumsuz" degil.
 * Alan gelmiyorsa (eski sunucu yaniti) satir eski haliyle basilir; 0 UYDURULMAZ.
 */
function initUyumMetni(init: ShSummaryV3['init']): { metin: string; tone: ShSeverity } {
  const okunamadi = sayiMi(init.unreadableFiles) ? init.unreadableFiles : null;
  const olculemedi = okunamadi != null && okunamadi > 0;
  const hicOlculemedi = olculemedi && !init.compliant && !init.diffFiles;
  const parca: string[] = [];
  if (olculemedi) {
    parca.push(
      `${okunamadi} dosya OKUNAMADI${hicOlculemedi ? ' — çoğunluk kurulamadı, aşağıdaki sayılar ölçüm değil' : ' (çoğunluk hesabına girmez)'}`
    );
  }
  parca.push(`${init.diffFiles} dosya çoğunluktan farklı`);
  if (init.missingFiles) {
    parca.push(`${init.missingFiles} eksik`);
  }
  if (init.refDiffFiles?.length) {
    parca.push(`${init.refDiffFiles.length} dosyada çoğunluk repo referansından farklı`);
  }
  // OLCUT DOSYASI (kullanici 2026-10-06): uyum yalniz start.sh uzerinden olculuyor. Bunu
  // kartta YAZMAK zorunlu: aksi halde "N / M uyumlu" hangi dosyanin sayisi belli olmaz ve
  // olcut disi dosyalardaki farklar "gorulmemis" sanilir. Alan gelmiyorsa (eski sunucu
  // yaniti) satir basilmaz - eski davranis korunur, 0 uydurulmaz.
  if (init.olcutDosyasi) {
    parca.push(`ölçüt: ${init.olcutDosyasi}`);
  }
  if (sayiMi(init.otherDiffFiles) && init.otherDiffFiles > 0) {
    parca.push(`${init.otherDiffFiles} fark ölçüt dışı dosyada (sayıma katılmaz)`);
  }
  return {
    metin: parca.join(' · '),
    tone: olculemedi ? 'warning' : init.diffFiles ? 'warning' : 'ok'
  };
}

/**
 * Web (RHA/IHS/Nginx) syntax kartinin "sozdizimi olculemedi" cumlesi ve kart tonu. Ayni korluk:
 * `nginx -t` bir dosyaya erisemedigi icin dustugunde sinif UNKNOWN/UNVERIFIED olur, kart ise
 * yalniz syntaxOk / syntaxFail bastigi icin "0 / N sunucu OK - 0 hatali" diyordu; yesil cerceve
 * de "sorun yok" izlenimi veriyordu. `syntaxUnknown` assess.cjs'te HESAPLANIYOR, ekranda yoktu.
 * Alan gelmiyorsa satir basilmaz (0 uydurulmaz), ton eski davranista kalir.
 */
function webSyntaxOlculemedi(w: ShSummaryV3['web'][string]): number | null {
  return sayiMi(w.syntaxUnknown) && w.syntaxUnknown > 0 ? w.syntaxUnknown : null;
}
function webKartTonu(w: ShSummaryV3['web'][string]): ShSeverity {
  if (w.syntaxFail) {
    return 'danger';
  }
  return webSyntaxOlculemedi(w) == null ? 'ok' : 'warning';
}

/** Dashboard kart basliklari. JBOSS7/JBOSS8 TEK kart: ayni sunucuda ikisi birden olabiliyor
 *  ve init agaci (/vhosting, /vhosting8) ortak. assess.cjs URUN_KARTLARI ile ayni sira. */
const URUN_KARTLARI = ['NGINX', 'JBOSS', 'RHA', 'IHS'] as const;
type UrunKarti = (typeof URUN_KARTLARI)[number];
const URUN_ADI: Record<UrunKarti, string> = {
  NGINX: 'Nginx',
  JBOSS: 'JBoss',
  RHA: 'Red Hat Apache',
  IHS: 'IBM HTTP Server'
};

/**
 * Bir urunun init barinin sayilari ve metni.
 *
 * OLCUT `/vhosting*` AGACINDADIR: `start.sh` yalnizca JBoss kurulumu olan sunucuda bulunur.
 * Saf bir Nginx sunucusunda olcut dosyasi YOKTUR - o sunucu "uyumsuz" DEGIL, "olculemedi"dir.
 * Bu yuzden payda `olcutHosts`tir, `hosts` DEGIL: aksi halde kart "1 / 120 uyumlu" diyip
 * ozellik bozuk gibi gorunur (ayni tuzaga 2026-10-05'te dusuldu). Olcut dosyasi olmayan
 * sunucu sayisi metinde AYRICA soylenir - sessizce paydadan dusurmek de yaniltici olurdu.
 */
function urunInitBari(pi: NonNullable<ShSummaryV3['productInit']>[string]): {
  pay: number;
  payda: number;
  metin: string;
  tone: ShSeverity;
} {
  const payda = sayiMi(pi.olcutHosts) ? pi.olcutHosts : pi.hosts;
  const olcutsuz = sayiMi(pi.noOlcutHosts) ? pi.noOlcutHosts : null;
  const okunamadi = sayiMi(pi.unreadableFiles) ? pi.unreadableFiles : null;
  const parca: string[] = [];
  if (okunamadi != null && okunamadi > 0) {
    parca.push(
      `${okunamadi} dosya OKUNAMADI${!pi.compliant && !pi.diffFiles ? ' — çoğunluk kurulamadı' : ''}`
    );
  }
  parca.push(`${pi.diffFiles} farklı`);
  if (olcutsuz != null && olcutsuz > 0) {
    parca.push(`${olcutsuz} sunucuda ölçüt dosyası yok (ölçülemedi)`);
  }
  if (sayiMi(pi.otherDiffFiles) && pi.otherDiffFiles > 0) {
    parca.push(`${pi.otherDiffFiles} fark ölçüt dışı dosyada`);
  }
  return {
    pay: pi.compliant,
    payda,
    metin: parca.join(' · '),
    tone: okunamadi != null && okunamadi > 0 ? 'warning' : pi.diffFiles ? 'warning' : 'ok'
  };
}

/** JBoss kartinin ust bari: sozdizimi DEGIL, "yapilandirma okunabildi mi" (jboss-cli).
 *  Tarayici JBoss icin `nginx -t` karsiligi bir komut kosturmuyor; bunu "syntax" diye
 *  etiketlemek uydurma olurdu. */
function jbossCliMetni(j: NonNullable<ShSummaryV3['jbossCli']>): {
  metin: string;
  tone: ShSeverity;
} {
  const parca: string[] = [];
  if (j.denied) {
    parca.push(`${j.denied} yetki reddi`);
  }
  if (j.fail) {
    parca.push(`${j.fail} erişilemedi`);
  }
  if (j.skip) {
    parca.push(`${j.skip} hiç denenmedi`);
  }
  if (j.noRow) {
    parca.push(`${j.noRow} sunucuda CLI satırı gelmedi`);
  }
  if (j.kalinti) {
    parca.push(`${j.kalinti} sunucuda kalıntı JBoss dizini (sayılmadı)`);
  }
  if (!parca.length) {
    parca.push('tüm sunucularda okundu');
  }
  return {
    metin: parca.join(' · '),
    tone: j.denied || j.fail || j.noRow ? 'warning' : j.skip ? 'info' : 'ok'
  };
}

/**
 * Bu satirlari HANGI tarayici surumu, HANGI kullanici(lar) uretti (uretim bulgusu 2026-10-05).
 *
 * `scan_ver` ve HOST.note ("kosan: www (www)", iki gecisde "kosan: was (was); faz=was; ...")
 * sunucu yanitinda ZATEN vardi (index.cjs hostDetail) ama ekranda hic gorunmuyordu: "AWX'teki
 * tarayici benim yazdigim surum mu, hangi kullaniciyla kostu" sorusu ekrandan cevaplanamiyordu
 * ve her seferinde AWX job logu aciliyordu. Alan yoksa parca hic basilmaz (uydurma yok).
 */
function tarayiciKimligi(d: { scanVer?: string | null; note?: string | null }): string {
  const parca: string[] = [];
  if (d.scanVer) {
    parca.push(`tarayıcı v${d.scanVer}`);
  }
  const kosan = /kosan:\s*([^;]+)/.exec(String(d.note || ''));
  if (kosan) {
    parca.push(`koşan: ${kosan[1].trim()}`);
  }
  const faz = String(d.note || '').match(/faz=(\w+)/g);
  if (faz && faz.length) {
    parca.push(`geçiş: ${faz.map((f) => f.slice(4)).join('+')}`);
  }
  return parca.length ? ` · ${parca.join(' · ')}` : '';
}

/** Sunucu listesi JVM hucresi: "calisan/toplam" + olculemeyen varsa "? N". */
function jvmSayimMetni(h: { jvms: number; jvmsRunning: number; jvmsUnmeasured?: number }): string {
  if (!h.jvms) {
    return '—';
  }
  const u = sayiMi(h.jvmsUnmeasured) ? h.jvmsUnmeasured : 0;
  return `${h.jvmsRunning}/${h.jvms}${u > 0 ? ` · ? ${u}` : ''}`;
}

/**
 * Tek-JVM auto-start onayi. Olculemeyen JVM'de dugme admine ACIK kalir (kural 7) ama kullanici
 * neyi bilmeden degistirdigini gorur.
 */
function autoStartOnayMetni(
  host: string,
  j: { gen: number; name: string; source?: string; yalnizEnvanter?: boolean } & CalismaKaniti,
  ac: boolean,
  sema = false
): string {
  const uyari = jvmCalismaBilinir(j)
    ? ''
    : `UYARI: bu JVM'in çalışma durumu ölçülemedi (${sema ? 'Server Hub şeması okunamadı' : 'süreç görünmüyor'}) — çalışıyor da olabilir, kapalı da. ` +
      'Kararı bunu bilerek verin.\n\n';
  return (
    `${host} üzerinde ${j.name} (${jvmNesilEtiketi(j)}) için auto-start ${ac ? 'AÇILACAK' : 'KAPATILACAK'}.\n\n` +
    uyari +
    'Yalnız bu JVM etkilenir. Devam edilsin mi?'
  );
}

/**
 * Tek-JVM auto-start dugmesi gosterilsin mi (tur 4). Sunucu /jvm-autostart su durumlarda 400 doner
 * ve is ACMAZ; dugme de gizlenir, yerine sebep yazilir (tiklayip hata toast'i almak yerine):
 *   - cfg_src=UNAVAILABLE (EK-7.6): JVM tanim kaynaginda yok - degistirilecek bir auto-start yok
 *   - sema okunamadi (EK-6.13) ya da bayat / son yuklemede disarida kalan sunucu (v3)
 * Calisma durumu OLCULEMEYEN JVM'de dugme ACIK kalir (v3, kural 7): onay metni uyarir.
 */
function autoStartDugmesi(
  j: {
    source?: string;
    cfgSrc?: string | null;
    yalnizEnvanter?: boolean;
    domainKapali?: boolean;
    gen?: number;
  },
  h: { schemaUnknown?: boolean; fresh?: boolean } | null | undefined
): { goster: boolean; neden: string } {
  // YALNIZ ENVANTERDE (2026-11-14): taramada JVM'i yok (MWAppsInventory satiri); sunucu 400 doner.
  if (j.yalnizEnvanter === true || j.source === 'envanter') {
    return {
      goster: false,
      neden: "yalnız envanterde — taramada JVM'i yok, auto-start değiştirilemez"
    };
  }
  if (
    String(j.source || 'cli') === 'cli' &&
    String(j.cfgSrc || '').toUpperCase() === 'UNAVAILABLE'
  ) {
    return {
      goster: false,
      neden: "tanım kaynağında yok (ps'te tanımsız süreç) — auto-start değiştirilemez"
    };
  }
  // DOMAIN KAPALI (2026-11-15): taramada host controller çalışmıyordu; sunucu 400 döner (iş açılmaz).
  if (j.domainKapali === true) {
    return {
      goster: false,
      neden: `JBoss ${j.gen ?? ''} domain kapalı (taramada host controller çalışmıyordu) — auto-start canlı okunamaz; iş açılmaz. Domain sonradan açıldıysa önce sunucuyu yeniden tarayın`
    };
  }
  if (h?.schemaUnknown === true) {
    return { goster: false, neden: 'Server Hub şeması okunamadı — eylemler kapalı' };
  }
  if (h?.fresh === false) {
    return { goster: false, neden: 'tarama bayat ya da son yükleme dışlandı — eylemler kapalı' };
  }
  return { goster: true, neden: '' };
}

/** IP "Kullanan" hucresi. 'unverified' BOSTA degildir ve urun adi da degildir. */
function ipKullanan(usedBy: string): {
  etiket: string;
  renk: string;
  kalin: boolean;
  aciklama: string;
} {
  const u = String(usedBy || '').toLowerCase();
  if (u === 'none') {
    return {
      etiket: 'BOŞTA',
      renk: SEV.warning.color,
      kalin: true,
      aciklama: 'hiçbir vhost/soket kullanmıyor'
    };
  }
  if (u === 'unverified') {
    return {
      etiket: 'DOĞRULANAMADI',
      renk: SEV.info.color,
      kalin: true,
      aciklama:
        'Kullanım doğrulanamadı: web sunucusu ölçülemedi ya da soketler görünmüyor. Boşta SAYILMAZ.'
    };
  }
  if (u === 'wildcard') {
    return {
      etiket: 'joker dinleyici (*)',
      renk: 'var(--text-primary)',
      kalin: false,
      aciklama: ''
    };
  }
  if (u === 'other') {
    return { etiket: 'web dışı soket', renk: 'var(--text-primary)', kalin: false, aciklama: '' };
  }
  return {
    etiket: String(usedBy || '').toUpperCase(),
    renk: 'var(--text-primary)',
    kalin: false,
    aciklama: ''
  };
}

/** Log kaniti OLCULDU mu: okundu VE sayi >= 0. -1 / null olcum DEGILDIR. */
const logOlculdu = (l: { read: boolean; req7d: number | null }) =>
  !!l.read && l.req7d != null && l.req7d >= 0;

/**
 * sampled=1 (EK-7.3): sayi ALT SINIRDIR. Iki sebebi var: log kuyrugu 7 gunu kapsamadi (kesildi /
 * boyut bilinmiyor) YA DA trafigin bir kismi okunan logda yok (location duzeyi ya da kosullu log,
 * acilamayan include). Eski metin yalniz ilkini soyluyordu; logu 7 gunu kapsayan satirda yanlis kok
 * neden olurdu.
 */
const ALT_SINIR_ACIKLAMA =
  'sayı alt sınır: log kuyruğu 7 günü kapsamadı ya da trafiğin bir kısmı bu logda yok (location düzeyi / koşullu log, açılamayan include)';

/** Log kaniti satirinin sayi kismi. Okunamayan dosya "7g 0" ya da "7g -1" diye BASILMAZ. */
function logKanitMetni(l: { read: boolean; req7d: number | null; sampled: boolean }): string {
  if (!logOlculdu(l)) {
    return ' · OKUNAMADI — bu dosya kanıt sayılmaz';
  }
  return ` · 7g ${l.req7d}${l.sampled ? ' (alt sınır: kuyruk 7 günü kapsamadı ya da trafiğin bir kısmı bu logda yok)' : ''}`;
}

/**
 * vhost tablosu trafik sebebi (tur 4). '?' hucresi eskiden hep "log okunamadi" diye
 * aciklaniyordu; oysa UNVERIFIED satirlarin cogunda log OKUNDU (LOCATION_LOG, CONDITIONAL_LOG,
 * INCLUDE_UNRESOLVED, NO_HOST_FIELD, WINDOW_NOT_COVERED): sayi kanit degildir ama sebep "okunamadi"
 * DEGIL. UNREADABLE'da (log ya da conf okunamadi) "okunamadi" dogrudur. Bilinmeyen sebep ham kodla.
 */
const TRAFIK_SEBEP_ETIKET: Record<string, string> = {
  CONF_UNREADABLE: "vhost conf'u okunamadı (hedefleri de görülmedi)",
  NO_VHOST_LOG: 'vhost için access log tanımı görülmedi',
  LOG_OFF: 'access_log off',
  PIPED_LOG_UNRESOLVED: 'log bir programa yönlendiriliyor (dosyası çözülemedi)',
  UNSUPPORTED_LOG_TARGET: 'desteklenmeyen log hedefi (syslog vb.)',
  READ_ERROR: 'log okunamadı',
  EMPTY_LOG: 'log okundu ama boş',
  NO_TIMESTAMP: 'log okundu ama zaman damgası çözülemedi',
  DZDO_DENIED: 'log okunamadı (dzdo izni yok)',
  PERM_DENIED: 'log okunamadı (dosya izni yok)',
  TIMEOUT: 'log okunamadı (zaman aşımı)',
  LOG_MISSING: 'log dosyası yok',
  BUDGET_EXCEEDED: 'log okunamadı (tarama bütçesi)',
  DEADLINE: 'log okunamadı (tarama süresi doldu)',
  NO_HOST_FIELD: "log okundu ama paylaşımlı logda bu vhost'un istekleri ayırt edilemedi",
  WINDOW_NOT_COVERED: 'log okundu ama 7 günü kapsamıyor',
  VHOST_INVENTORY_PARTIAL: 'vhost envanteri kısmi (yapılandırma tam çözülemedi)',
  LOCATION_LOG: "log okundu ama proxy'li bir location başka loga yazıyor (ya da logu kapalı)",
  INCLUDE_UNRESOLVED: 'log okundu ama server bloğundaki bir include açılamadı',
  CONDITIONAL_LOG: 'log okundu ama koşullu (yalnız koşulu tutan istekler yazılıyor)'
};
const TRAFIK_DURUM_ETIKET: Record<string, string> = {
  ACTIVE: 'istek var',
  NO_RECENT_TRAFFIC: '7 gündür istek yok (log okundu)',
  UNVERIFIED: 'doğrulanamadı — sayı kanıt değil',
  UNREADABLE: 'ölçülemedi'
};
function vhostTrafikAciklamasi(v: {
  trafficState?: string | null;
  trafficReason?: string | null;
  sampled?: boolean;
}): string {
  const ts = String(v.trafficState || '').toUpperCase();
  const rs = String(v.trafficReason || '').toUpperCase();
  const parca: string[] = [];
  if (ts) {
    parca.push(TRAFIK_DURUM_ETIKET[ts] || ts);
  }
  if (rs && rs !== 'OK') {
    parca.push(`sebep: ${TRAFIK_SEBEP_ETIKET[rs] || rs}`);
  }
  if (v.sampled) {
    parca.push(ALT_SINIR_ACIKLAMA);
  }
  return parca.join(' · ');
}

/** Init script durumu. UNREADABLE (bakilamadi) "yok" DEGILDIR. */
function initDurumu(status: string): { etiket: string; renk: string } {
  const s = String(status || '').toUpperCase();
  if (s === 'OK') {
    return { etiket: 'referansla aynı', renk: SEV.ok.color };
  }
  if (s === 'DIFF') {
    return { etiket: 'FARKLI', renk: SEV.warning.color };
  }
  if (s === 'MISSING') {
    return { etiket: 'yok', renk: 'var(--status-neutral)' };
  }
  if (s === 'UNREADABLE') {
    return { etiket: 'okunamadı (ölçülemedi)', renk: SEV.info.color };
  }
  return { etiket: `bilinmiyor (${s || '—'})`, renk: SEV.info.color };
}

/**
 * Bulgu kodu etiketleri. Ham kod listede kalir (arama/CSV icin); yaninda ne demek oldugu yazar.
 * v3 dalga 1 kodlarinin HEPSI burada olmali (bekci D1-U03/U09); EK-3/EK-5 kodlari dahil.
 * EK-6.13: assess.cjs kaynagindaki HER add(..., 'KOD') ve code: 'KOD' degismezi burada olmali;
 * ui-v2 bekcisi kaynagi tarar, etiketsiz kod KIRMIZI. Kod adini sablon dizgeyle/degiskenle
 * ureten add() cagrisi da KIRMIZI (etiketi denetlenemez).
 * Acilis hazirliginda 'unknown' sayilan her kod (reboot-readiness KOD_ANLAMI) ve hazirlik sebep
 * kodlari (SCHEMA_UNKNOWN, STALE_EVIDENCE) da burada olmali: bekci bunu GERCEK modulden okur.
 */
const KOD_ETIKET: Record<string, string> = {
  RUNNING_UNMEASURED:
    'JVM çalışma durumu ölçülemedi (süreç görünmüyor ya da şema okunamadı) — kapalı sayılmadı',
  TRAFFIC_UNVERIFIED: 'JVM kapalı, web trafiği doğrulanamadı — retire kanıtı yok',
  INIT_UNREADABLE: 'init script okunamadı — eksik ya da farklı sayılmadı',
  LOAD_EXCLUDED:
    'sunucu son taramada yazılamadı ya da erişilemedi — önceki tarama gösteriliyor, eylemler kapalı',
  JVM_DATA_MISSING: 'JBoss var ama taramada JVM verisi yok (ölçülemedi)',
  JVM_INVENTORY_UNMEASURED:
    "tanımlı JVM envanteri ölçülemedi (CLI ve host XML okunamadı) — durmuş JVM'ler listede olmayabilir",
  // T2-C2 (cfg_src=UNAVAILABLE): tanim kaynagi OKUNDU; sorun erisim degil tanim.
  JVM_UNDEFINED_PROCESS:
    "çalışan JVM tanım kaynağında yok (ps'te tanımsız süreç) — tanım listesi alındı; reboot sonrası kimin açacağı bilinmiyor",
  SCAN_PARTIAL: 'tarama kısmi (zaman bütçesi ya da çıktı sigortası)',
  LOAD_DUPLICATE: 'aynı makine AWX envanterinde iki adla',
  // C1/C4: engel artik KATMAN genisliginde (ortam+site); hedef baska sunucuda olabilir.
  // Tur 4 (EK-7.5): HEDEF nedenleri - cozulemeyen, dinamik (hedef kaydi yok), JVM'siz/taranmamis
  // hedef sunucu, okunamayan vhost conf'u.
  TRAFFIC_UNATTRIBUTED:
    "web katmanında hiçbir JVM'e atfedilemeyen proxy trafiği (port; çözülemeyen ya da dinamik hedef; JVM'siz ya da taranmamış hedef sunucu; okunamayan vhost conf'u; kesik hedef listesi) — retire önerilmez",
  WEB_PRESENCE_UNKNOWN: 'web ürününün varlığı ölçülemedi — "kurulu değil" sayılmadı',
  PRODUCT_NOT_SCANNED: 'envanterdeki ürün taramada görülemedi — "kurulu değil" sayılmadı',
  AUTOSTART_UNKNOWN: 'JVM auto-start durumu bilinmiyor — "kapalı" sayılmadı (sebep bulgu metninde)',
  CLI_FAIL: 'JBoss CLI okunamadı',
  CLI_SKIP: 'JBoss CLI hiç çalıştırılamadı (kurulum/süreç)',
  CLI_DENIED: 'JBoss CLI yetki reddi (dzdo kuralı eksik)',
  JBOSS_KALINTI:
    'JBoss dizini var ama kullanılan kurulum yok (kalıntı) — JBoss CLI sayımına girmez',
  // Acilis hazirligi sebep kodlari (bulgu degil; reboot-readiness.cjs SEMA / BAYAT)
  SCHEMA_UNKNOWN:
    'Server Hub şeması (sys.columns) okunamadı — tarayıcı şema sürümü bilinmiyor, eylemler kapalı',
  STALE_EVIDENCE: 'tarama bayat ya da son yükleme dışlandı — güncel durum bilinmiyor',
  REBOOT_RISK: 'JVM çalışıyor ama auto-start kapalı — reboot sonrası açılmaz',
  STOPPED_AUTOSTART_ON: "JVM kapalı ama auto-start açık — reboot'ta açılır",
  RETIRE_CANDIDATE: 'JVM kapalı ve web katmanında 7 gündür istek yok — retire adayı',
  NO_LOAD: 'JVM çalışıyor ama 7 gündür istek yok',
  ONLY_REPEAT_TRAFFIC:
    'web katmanına 7 gündür yalnız tekrar eden istek geliyor (olası health check) — JVM kapalıysa retire adayı olabilir',
  SYNTAX_FAIL: 'web sunucusu sözdizimi hatalı',
  SYNTAX_UNVERIFIED: 'web sözdizimi doğrulanamadı (dosya erişimi)',
  SYNTAX_UNKNOWN: 'web sözdizimi ölçülemedi',
  INIT_MISSING: 'init script yok',
  IP_UNUSED: 'boşta IP',
  // EK-6.13: assess.cjs'in urettigi kalan kodlar (bekci: kaynaktaki her add(..., 'KOD') etiketli).
  // Olculmus durumlar olculmus diye, olculemeyenler "bilinmiyor" diye yazilir (kural 6).
  HOST_RESTART:
    'JBoss host controller restart/reload bekliyor (restart-required / reload-required)',
  JBOSS_DOMAIN_DOWN:
    "JBoss domain kapalı (taramada host controller çalışmıyordu) — JVM bazında auto-start bulgusu yok; durmuş JVM'lerin auto-start'ı host XML ile kapatılabilir",
  RESTART_REQUIRED:
    "JVM restart/reload bekliyor — runtime'da etkin olmayan yapılandırma değişikliği var",
  INIT_DIFF: 'init script filo çoğunluğundan farklı',
  INIT_DIFF_OLCUT_DISI: 'init script farklı (ölçüt dışı dosya — uyum sayımına katılmaz)',
  INIT_HOST_SPECIFIC:
    'sunucuya özel init dosyası çoğunluktan farklı — beklenen durum, uyumsuzluk sayılmaz',
  INV_MISMATCH:
    'JVM envanteri (MWAppsInventory) ile tarama çelişiyor (çalışma durumu ya da auto-start)',
  INV_JVM_COUNT: 'envanterin JVM sayısı taramada eşleşen JVM sayısından farklı (bilgi notu)',
  INV_ONLY_APP:
    "uygulama yalnız envanterde (MWAppsInventory) — taramada JVM'i bulunamadı; eylem önerilmez",
  STOPPED:
    'JVM kapalı, auto-start kapalı; web katmanı eşlenemedi — trafiği bilinmiyor, retire önerilmez',
  NOT_RUNNING: 'web sunucusu çalışmıyor (süreç listesinde görülmedi) ama vhost tanımları var',
  VHOST_IDLE: "JVM'e eşlenmemiş vhost'a 7 gündür istek yok (access log okundu)",
  // Retirement kurallari (2026-11-06). EAR alani Uygulama Envanteri'nin son taramasindan gelir.
  JVM_PARAM_FARKI:
    "JVM çalışıyor ama yapılandırılan parametreler çalışan süreçtekinden farklı — restart'ta değişir",
  EAR_WAR_YOK: 'EAR içinde WAR yok — çalıştıracak web modülü yok, silinebilir olabilir',
  KOK_EAR_DISI: '/vhosting kökünde .ear ile bitmeyen girdi — retire şüphesi',
  EAR_JVM_YOK: "EAR diskte var ama domain.xml / host.xml onu hiçbir JVM'e bağlamıyor",
  EAR_JBOSS_DISI_KULLANIM:
    "EAR JBoss'a bağlı değil ama dizin kullanımda (süreç ya da son 7 günde yazma)",
  EAR_XML_OLCULEMEDI:
    'JBoss yapılandırması okunamadı — EAR ↔ JVM eşlemesi yapılamadı ("JVM yok" sayılmaz)',
  // Faz 2 (2026-11-06): calisan JVM'lerin deployment durumu (JBoss CLI; Uygulama Envanteri ayari).
  DEPLOY_YOK: 'JVM ayakta ama üzerinde hiçbir deployment yok — boşta çalışan JVM',
  DEPLOY_FAILED: 'deployment durumu FAILED — uygulama JVM’de çalışmıyor',
  DEPLOY_KAPALI: 'deployment tanımlı ama devre dışı (enabled=false)',
  DEPLOY_OLCULEMEDI: 'deployment durumu ölçülemedi (JBoss CLI) — "deployment yok" sayılmadı',
  // Capraz kontrol (2026-11-06): kopyalar, ortamlar, OpenShift ve Retirement kaydi.
  KOPYA_TUTARSIZ: 'aynı ortamdaki kopyalarla tutarsız — biri kapalı ya da auto-start farklı',
  ORTAM_KALINTISI: "prod'da çalışmıyor ama DEV / TEST / QA kopyası çalışıyor",
  OCP_KOPYASI: "OpenShift'te de var (aynı ortam) — taşınmış olabilir",
  RETIRE_KAYDI_CELISKI: 'Retirement kaydıyla çelişiyor — STOP / silme yapıldı ama sunucu farklı',
  RETIRE_DOGRULAMA_BEKLIYOR:
    'Retirement doğrulaması bekliyor — tarama STOP / silmeden önce alınmış, bir sonraki tarama doğrular',
  RETIRE_AYNI_GUN_DOGRULA:
    'Retirement STOP günü taraması — JVM çalışıyor / auto-start açık görünüyor, sıra bilinmiyor: yeniden tarayın',
  PRODUCT_NOT_IN_INVENTORY: 'taramada bulunan ürün envanterde (dbo.Inventory) yok',
  SSH_SESSIONS_NEAR:
    'sshd açık oturum sayısı MaxSessions sınırına yakın (mux_client_request_session riski)',
  SSH_MAXSESSIONS_LOW:
    'sshd MaxSessions düşük (10 ya da altı, varsayılan) — Ansible delegate/forks ile tıkanabilir',
  SCAN_COST: "tarama 10 sn'den fazla CPU harcadı",
  // Sunucu retire (2026-11-28): makinenin kendisi kapatilip silinebilir; tek kosul olculemediyse uretilmez.
  SUNUCU_RETIRE_ADAYI:
    "sunucuda yalnız JBoss 7 / IHS var; tüm JVM'ler kapalı ve tüm vhost'lar 7 gündür istek almıyor — sunucu retire edilebilir"
};

/** Kodun yalniz okunur adi (kodlar kapaliyken); etiketsiz kod oldugu gibi. */
const kodAdi = (code: string): string => KOD_ETIKET[code] || code;

/** "KOD — anlami"; etiketsiz kod oldugu gibi. */
function kodEtiketi(code: string): string {
  const e = KOD_ETIKET[code];
  return e ? `${code} — ${e}` : code;
}

/**
 * Acilis hazirligi sebep satiri: sunucunun aciklamasi; bossa ekran etiketi; o da yoksa kod.
 * SCHEMA_UNKNOWN / STALE_EVIDENCE gibi hazirlik kodlari ham kod olarak basilmasin diye.
 */
function hazirlikSebebi(r: { code: string; aciklama?: string | null }): string {
  return String(r.aciklama || '').trim() || KOD_ETIKET[r.code] || r.code;
}

/**
 * summary.jvm.autoUnknownBy anahtarlari (assess AUTOSTART_SEBEP). "Bilinmiyor" hicbirinde
 * "KAPALI" demek DEGILDIR. tanimsiz-surec (T2-C2): tanim kaynagi OKUNDU, bu JVM orada yok -
 * "CLI cevap vermedi" DEGIL.
 */
const AUTOSTART_SEBEP_ETIKET: Record<string, string> = {
  'cli-okunamadi': 'CLI cevap vermedi',
  'envanterde-yok': 'envanterde alan boş',
  'envanter-celiskili': 'envanter çelişkili',
  'tanimsiz-surec': "JVM tanımda yok (ps'te tanımsız süreç)"
};

/** autoUnknownBy kirilimi; etiketi olmayan (yeni) anahtar DUSURULMEZ, ham adiyla yazilir. */
function autoBilinmiyorKirilimi(by: Record<string, number> | null | undefined): string {
  if (!by || typeof by !== 'object') {
    return '';
  }
  const bilinen = Object.keys(AUTOSTART_SEBEP_ETIKET);
  const sira = [
    ...bilinen,
    ...Object.keys(by)
      .filter((k) => !bilinen.includes(k))
      .sort((a, b) => a.localeCompare(b))
  ];
  return sira
    .filter((k) => sayiMi(by[k]) && by[k] > 0)
    .map((k) => `${AUTOSTART_SEBEP_ETIKET[k] || k}: ${by[k]}`)
    .join(' · ');
}

/**
 * Tarama isinin yukleyici sonucu (server_hub_scan_result.loader = LOADER_RESULT json'u).
 * Sonuc YOKSA "hepsi yazildi" DENMEZ: kac sunucunun yazildigi bilinmiyordur.
 */
function yukleyiciOzeti(result: unknown): { satirlar: string[]; sorun: boolean } {
  let ld: unknown =
    result && typeof result === 'object' ? (result as { loader?: unknown }).loader : null;
  if (typeof ld === 'string') {
    try {
      ld = JSON.parse(ld);
    } catch {
      ld = null;
    }
  }
  const o = (ld && typeof ld === 'object' ? ld : {}) as {
    hosts_total?: number;
    hosts_written?: number;
    hosts_excluded?: number;
    hosts_not_attempted?: number;
    hosts_unreachable?: number;
    excluded?: { host?: string; issue?: string }[];
    unreachable?: { host?: string; issue?: string }[];
  };
  if (!sayiMi(o.hosts_total) && !sayiMi(o.hosts_written) && !sayiMi(o.hosts_excluded)) {
    return {
      satirlar: ['Yükleyici sonucu okunamadı — kaç sunucunun veritabanına yazıldığı bilinmiyor.'],
      sorun: true
    };
  }
  const satirlar: string[] = [];
  if (sayiMi(o.hosts_written) && sayiMi(o.hosts_total)) {
    satirlar.push(`${o.hosts_written}/${o.hosts_total} sunucu yazıldı`);
  }
  const ex = sayiMi(o.hosts_excluded) ? o.hosts_excluded : 0;
  const na = sayiMi(o.hosts_not_attempted) ? o.hosts_not_attempted : 0;
  if (ex > 0) {
    const liste = Array.isArray(o.excluded) ? o.excluded : [];
    const sebep = liste
      .slice(0, 5)
      .map((x) => `${x.host || '?'}: ${x.issue || '?'}`)
      .join(', ');
    satirlar.push(
      `${ex} sunucu yazılamadı (${sebep || 'sebep bildirilmedi'}${liste.length > 5 ? ` +${liste.length - 5}` : ''}) — bu sunucularda önceki tarama gösterilir`
    );
  }
  if (na > 0) {
    satirlar.push(`${na} sunucu denenmedi (NOT_ATTEMPTED — yükleyici veritabanı hatasında durdu)`);
  }
  // Erisilemeyen (2026-12-16): bilgi; retire / kapali sunucu her gece burada olur, "sorun" sayilmaz.
  const er = sayiMi(o.hosts_unreachable) ? o.hosts_unreachable : 0;
  if (er > 0) {
    const liste = Array.isArray(o.unreachable) ? o.unreachable : [];
    const adlar = liste
      .slice(0, 5)
      .map((x) => x.host || '?')
      .join(', ');
    satirlar.push(
      `${er} sunucuya erişilemedi ya da veri gelmedi${adlar ? ` (${adlar}${er > 5 ? ` +${er - 5}` : ''})` : ''} — önceki tarama gösterilir, eylem önerilmez`
    );
  }
  return { satirlar, sorun: ex > 0 || na > 0 };
}

/** EK-2 kirmizi bant metni; bayat degilse null. */
function bayatFiloMetni(sf: ShStaleFleet | undefined): string | null {
  if (!sf) {
    return null;
  }
  return sayiMi(sf.ageDays)
    ? `Son başarılı yükleme ${sf.ageDays} gün önce — eylemler kapalı`
    : 'Son başarılı yükleme zamanı bilinmiyor — eylemler kapalı';
}

/**
 * Retirement ayrimi metni (saf; test edilir; 2026-12-16, kullanici: "ulasilamayan erisilemeyen sunucular buyuk
 * ihtimalle retire olmus oluyor"). Retirement'ta = iptal edilmemis bir kayitta uygulamasi durdurulmus / silinmis
 * sunucu: kapatilmis olabilir, beklenen. Sayilari degistirmez. null = Retirement okunamadi (0 denmez).
 */
export function retirementAyrimMetni(toplam: number, ret: number | null | undefined): string {
  if (ret === undefined) {
    return '(silinmiş ya da AWX envanterinden çıkmış olabilir; son görülme tarihi aşağıda)';
  }
  if (ret === null) {
    return '(Retirement okunamadı: hangilerinin retire edildiği ayrılamadı; son görülme tarihi aşağıda)';
  }
  if (ret === 0) {
    return `(hiçbiri Retirement'ta değil — beklenmedik olabilir; son görülme tarihi aşağıda)`;
  }
  return `(${ret} tanesi Retirement'ta, uygulaması durdurulmuş / silinmiş — kapatılmış olabilir, beklenen; ${toplam - ret} tanesi açıklanmamış, listede üstte)`;
}

/**
 * TARAMADAN DUSEN SUNUCULAR (2026-10-08, kullanici: "artik varolmayan silinmis sunucularin da
 * bilgisi geliyor ... onlari ana sayidan dusmemiz lazim sayilar kafa karistirmasin"). Son tam
 * taramada gorulmeyen sunucular kartlara, listeye ve bulgulara girmez; burada son gorulme
 * tarihleriyle ayri listelenir - sessizce kaybolmazlar.
 */
function TaramadanDusenBandi({ td }: Readonly<{ td: TaramadanDusen | null | undefined }>) {
  const [acik, setAcik] = useState(false);
  if (!td?.sayi) {
    return null;
  }
  return (
    <div
      className="rounded-xl border px-4 py-2 text-[12px]"
      style={{
        borderColor: 'var(--border)',
        background: 'var(--bg-elevated)',
        color: 'var(--text-secondary)'
      }}
    >
      <button
        type="button"
        onClick={() => setAcik((x) => !x)}
        className="font-semibold hover:underline"
        style={{ color: 'var(--text-primary)' }}
      >
        {td.sayi} sunucu son taramada yok — sayılara ve bulgulara katılmadı {acik ? '▴' : '▾'}
      </button>
      <span className="ml-2" data-testid="td-retirement">
        {retirementAyrimMetni(td.sayi, td.retirementSayisi)}
      </span>
      {acik && (
        <div
          className="mt-2 max-h-56 overflow-auto font-mono text-[11px] grid gap-x-4 gap-y-0.5"
          style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(16rem, 1fr))' }}
        >
          {td.sunucular.map((s) => (
            <div
              key={s.host}
              title={(s.products || []).join(', ')}
              data-retirement={s.retirement ? 'evet' : 'hayir'}
            >
              {s.host}{' '}
              <span style={{ color: 'var(--text-muted)' }}>
                · {s.scanDate ? fmtDate(s.scanDate) : '?'}
                {s.env ? ` · ${s.env}` : ''}
                {s.retirement &&
                  ` · Retirement ${s.retirement.kayitlar.map((k) => `#${k}`).join(', ')}`}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** Cift satir (2026-11-14): DB'de ayni tarama satiri iki kez vardi; ekran tek satir gosterir ama bunu SOYLER. */
function CiftSatirBandi({
  c
}: Readonly<{
  c: { toplam: number; tablolar: Record<string, number> } | null | undefined;
}>) {
  const ciftVar = c != null && c.toplam > 0;
  if (!ciftVar) {
    return null;
  }
  const ayrinti = Object.entries(c.tablolar || {})
    .map(([t, n]) => `${t.replace(/^Server_Hub_/, '')} ${n}`)
    .join(', ');
  return (
    <div
      className="rounded-xl border px-4 py-2 text-[12px]"
      style={{
        borderColor: 'var(--border)',
        background: 'var(--bg-elevated)',
        color: 'var(--text-secondary)'
      }}
      title="Aynı sunucu, aynı gün ve aynı anahtar için veritabanında birden fazla satır var; en son yüklenen kullanıldı. Kalıcı temizlik: Server Hub README 'Çift satır'."
    >
      <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>
        {c.toplam} çift tarama satırı ayıklandı
      </span>
      <span className="ml-2">(en son yükleme kullanıldı{ayrinti ? `; ${ayrinti}` : ''})</span>
    </div>
  );
}

function BayatFiloBandi({ sf }: Readonly<{ sf: ShStaleFleet | undefined }>) {
  const metin = bayatFiloMetni(sf);
  if (!metin) {
    return null;
  }
  return (
    <div
      role="alert"
      className="rounded-xl border px-4 py-2.5 text-[12px] font-semibold"
      style={{
        borderColor: 'var(--status-danger)',
        background: 'var(--status-danger-bg)',
        color: 'var(--status-danger)'
      }}
      title="Tarama verisi bayat: düzeltme eylemleri sunucuda kapatıldı (bayat kanıtla satır yorumlanmaz, JVM emekliye ayrılmaz). Açılış hazırlığı bu sunucular için 'bilinmiyor' der."
    >
      {metin}
      {sf?.lastLoad ? (
        <span className="ml-2 font-normal">(son yükleme {fmtDate(sf.lastLoad)})</span>
      ) : null}
    </div>
  );
}

/**
 * EK-1 geri alma bandi metni. Yalniz sunucu ACIKCA allowed=false dediginde metin doner; alan
 * yoksa (eski Portal yaniti) ya da allowed=true ise null. Sunucunun mesaji oldugu gibi basilir,
 * mesaj bossa v3Hosts'tan kurulur. schemaUnknown (C3): v3 sayimi YAPILAMADI - "N sunucu yeni
 * tarayicidan" denmez (bilinmiyor), sebep sema okunamamasidir.
 */
function geriAlmaMetni(rb: ShRollback | null | undefined): string | null {
  if (!rb || rb.allowed !== false) {
    return null;
  }
  const ayrinti =
    (rb.message || '').trim() ||
    (rb.schemaUnknown === true
      ? 'Server Hub şeması okunamadı — kaç sunucunun yeni tarayıcıdan tarandığı bilinmiyor; Portal eski sürüme geri alınmamalı'
      : `${sayiMi(rb.v3Hosts) ? rb.v3Hosts : 'Bazı'} sunucunun son taraması yeni tarayıcıdan (scan_ver dolu) — Portal eski sürüme geri alınmamalı`);
  return `Portal'ı geri almadan önce: ${ayrinti}`;
}

/**
 * C3 SEMA BILINMIYOR bandi: sys.columns okunamadi -> sunucu TUM eylemleri kapatti, running_src /
 * vhost_trust / scan_errors secilemedi. /overview, /findings ve sunucu ayrintisi schemaUnknown
 * tasir; alan yoksa (eski yanit) ya da false ise bant yok.
 */
const SEMA_ACIKLAMA =
  "Server Hub tablolarının kolon listesi (sys.columns) okunamadı: verinin hangi tarayıcı sürümünden geldiği ve v3 kanıtları (running_src, vhost_trust, scan_errors) seçilemedi. Düzeltme eylemleri sunucuda kapatıldı; çalışma durumu kanıtsız satırlar 'bilinmiyor (şema okunamadı)' gösterilir — süreç görünürlüğü (hidepid) ile ilgisi yok. Sayfayı yenileyin.";
function semaBilinmiyorMetni(su: boolean | null | undefined): string | null {
  return su === true ? 'Tarayıcı şema sürümü bilinmiyor; eylemler kapalı' : null;
}
function SemaBandi({ su }: Readonly<{ su: boolean | null | undefined }>) {
  const metin = semaBilinmiyorMetni(su);
  if (!metin) {
    return null;
  }
  return (
    <div
      role="alert"
      className="rounded-xl border px-4 py-2.5 text-[12px] font-semibold"
      style={{
        borderColor: 'var(--status-danger)',
        background: 'var(--status-danger-bg)',
        color: 'var(--status-danger)'
      }}
      title={SEMA_ACIKLAMA}
    >
      {metin}
    </div>
  );
}

/** Envanter gibi istege bagli bir tablo okunamadiysa: ona dayanan sayi "0" degil bilinmiyordur. */
function OkunamayanKaynakBandi({ k }: Readonly<{ k: string[] | undefined }>) {
  if (!k?.length) {
    return null;
  }
  return (
    <div
      role="alert"
      className="rounded-xl border px-4 py-2.5 text-[12px]"
      style={{
        borderColor: 'var(--status-warning)',
        background: 'var(--status-warning-bg)',
        color: 'var(--status-warning-text)'
      }}
    >
      Okunamayan kaynak: <b>{k.join(', ')}</b>. Buna dayanan sayı ve bulgular eksik ya da yanlış
      olabilir; Yenile ile tekrar okuyun.
    </div>
  );
}

/**
 * C4 rozeti: yukleyici proxy hedef listesini kesti (~); kesilen kisimdaki sunucu:port bilinmez.
 * EK-6.9: kesik liste katmandaki durmus JVM'in retire'ini JVM'in port bilgisinden (otoriter
 * cfg_ports dahil) BAGIMSIZ olarak engeller; aciklama engeli "portu bilinmeyen" ile daraltmaz.
 */
function hedefKesikRozeti(
  kesik: boolean | null | undefined
): { metin: string; aciklama: string } | null {
  if (kesik !== true) {
    return null;
  }
  return {
    metin: 'hedef listesi kesik',
    aciklama:
      "Proxy hedef listesi yükleyicide kesildi (~): kesilen kısımda hangi sunucu:port olduğu bilinmiyor. Kesilen kısımdaki hedef bilinmediği için katmandaki durmuş JVM'lere (port bilgisinden bağımsız) retire önerilmez."
  };
}
function HedefKesikRozeti({ kesik }: Readonly<{ kesik: boolean | null | undefined }>) {
  const r = hedefKesikRozeti(kesik);
  if (!r) {
    return null;
  }
  return (
    <span
      className="mt-0.5 inline-flex px-1.5 py-0.5 rounded-full border font-sans text-[9px] font-semibold whitespace-nowrap"
      style={{ color: SEV.warning.color, borderColor: SEV.warning.color }}
      title={r.aciklama}
    >
      {r.metin}
    </span>
  );
}

/**
 * Tur 4 (EK-7.4/7.5) rozeti: vhosts[].targetsDynamic - proxy_targets '~DYNAMIC'. Trafik conf'ta
 * hedef kaydi birakmayan bir mekanizmayla tasiniyor ya da vhost conf'u okunamadi / blogu
 * bulunamadi: hedef bilinmez. "Proxy yok" DEGIL; kesik liste de degil (liste tam, hedef yok).
 */
function dinamikProxyRozeti(
  dinamik: boolean | null | undefined
): { metin: string; aciklama: string } | null {
  if (dinamik !== true) {
    return null;
  }
  return {
    metin: 'dinamik proxy',
    aciklama:
      "Bu vhost'un trafiği conf'ta hedef kaydı bırakmayan bir mekanizmayla (RewriteRule [P], JkMount, Include, mod_proxy_cluster, fastcgi/uwsgi/grpc_pass) taşınıyor ya da vhost conf'u okunamadığı / bloğu bulunamadığı için hedefleri görülmedi (~DYNAMIC). Hedef bilinmediği için trafiği varsa ya da ölçülemediyse katmandaki durmuş JVM'lere (port bilgisinden bağımsız) retire önerilmez."
  };
}
function DinamikProxyRozeti({ dinamik }: Readonly<{ dinamik: boolean | null | undefined }>) {
  const r = dinamikProxyRozeti(dinamik);
  if (!r) {
    return null;
  }
  return (
    <span
      className="mt-0.5 inline-flex px-1.5 py-0.5 rounded-full border font-sans text-[9px] font-semibold whitespace-nowrap"
      style={{ color: SEV.warning.color, borderColor: SEV.warning.color }}
      title={r.aciklama}
    >
      {r.metin}
    </span>
  );
}

/**
 * EK-3 unattributed[].kind -> ekran etiketi. Bilinmeyen tur ham adiyla yazilir. HEDEF genel
 * etikettir ("hedefi bilinmeyen proxy"); NEDENI (EK-7.5 reason) ATF_NEDEN'den eklenir. Eski
 * etiket "hedef hicbir sunucuya cozulemedi" JVMSIZ / TARANMAMIS / DINAMIK icin yanlis kok
 * nedendi (o hedefler bir sunucuya cozuldu ya da hic hedef kaydi yok).
 */
const ATF_TUR: Record<string, string> = {
  PORT: "port hiçbir JVM'e ait değil",
  HEDEF: 'hedefi bilinmeyen proxy',
  EKSIK: 'hedef listesi kesik'
};
/** EK-7.5 unattributed[].reason (yalniz HEDEF) -> ekran etiketi; assess metniyle ayni kok neden. */
const ATF_NEDEN: Record<string, string> = {
  COZULEMEDI: 'hedef hiçbir sunucuya çözülemedi (balancer / VIP / DNS adı)',
  DINAMIK: 'dinamik proxy — hedef kaydı yok',
  JVMSIZ: 'hedef sunucuda JVM ya da bu portu dinleyen ölçülmüş vhost yok',
  TARANMAMIS: 'hedef sunucu taranmamış',
  CONF_OKUNAMADI: "vhost conf'u okunamadı — hedefleri görülmedi"
};
/** TRAFFIC_UNATTRIBUTED ekindeki tek kayit: nereden -> nereye · tur (neden) · trafik. */
function atfedilemeyenSatiri(x: ShUnattributed): string {
  const kind = String(x.kind || '');
  const tur0 = ATF_TUR[kind] || `tür: ${kind || '—'}`;
  const nd = kind === 'HEDEF' && x.reason ? ATF_NEDEN[x.reason] || `neden: ${x.reason}` : '';
  const tur = nd ? `${tur0} (${nd})` : tur0;
  const hedef =
    kind === 'EKSIK'
      ? '~ (kesilen kısım bilinmiyor)'
      : kind === 'PORT'
        ? `:${x.port ?? '?'}`
        : `${x.target || '?'}${x.target && x.port != null && !String(x.target).endsWith(`:${x.port}`) ? ` (:${x.port})` : ''}`;
  const trafik =
    x.trafficState || (sayiMi(x.req7d) && x.req7d > 0 ? `7g ${x.req7d}` : 'trafik ölçülemedi');
  return `${x.host || '?'}/${x.serverName || '?'} → ${hedef} · ${tur} · ${trafik}`;
}
/** Bulgunun ayrinti paneli: atfedilemeyen proxy kayitlari (kind + target). */
function AtfedilemeyenTrafik({ f }: Readonly<{ f: ShFinding }>) {
  const liste = Array.isArray(f.unattributed) ? f.unattributed : [];
  if (!liste.length) {
    return null;
  }
  return (
    <details className="mt-1">
      <summary
        className="text-[10px] cursor-pointer select-none"
        style={{ color: 'var(--text-muted)' }}
      >
        Atfedilemeyen proxy: {liste.length}
      </summary>
      <ul className="mt-1 space-y-0.5">
        {liste.map((x, i) => (
          <li
            key={i}
            className="text-[10px] font-mono break-all"
            style={{ color: 'var(--text-secondary)' }}
          >
            {atfedilemeyenSatiri(x)}
          </li>
        ))}
      </ul>
    </details>
  );
}

/** SUNUCU_RETIRE_ADAYI (2026-11-28): sunucu panelinde ölçülmüş kanıt ve elle doğrulanacak kontroller. */
export function SunucuRetireKanit({ f }: Readonly<{ f: ShFinding }>) {
  const k = f.sunucuRetire;
  if (!k) {
    return null;
  }
  const ozet = [
    k.urunler.join(' + '),
    k.jvmSayisi ? `${k.jvmSayisi} kapalı JVM` : '',
    k.vhostSayisi ? `${k.vhostSayisi} boş vhost` : '',
    k.hcToplam24h > 0 ? `LB sağlık kontrolü 24 saatte ${k.hcToplam24h}` : ''
  ]
    .filter(Boolean)
    .join(' · ');
  return (
    <details className="mt-1" data-testid="sunucu-retire-kanit">
      <summary
        className="text-[10px] cursor-pointer select-none"
        style={{ color: 'var(--text-muted)' }}
      >
        Sunucu retire kanıtı: {ozet}
      </summary>
      <ul className="mt-1 space-y-0.5">
        {k.kontrol.map((x) => (
          <li key={x} className="text-[10px]" style={{ color: 'var(--text-secondary)' }}>
            {x}
          </li>
        ))}
      </ul>
    </details>
  );
}

function GeriAlmaBandi({ rb }: Readonly<{ rb: ShRollback | null | undefined }>) {
  const metin = geriAlmaMetni(rb);
  if (!metin) {
    return null;
  }
  return (
    <div
      role="note"
      className="rounded-xl border px-4 py-1.5 text-[11px] truncate"
      style={{
        borderColor: 'var(--status-warning)',
        background: 'var(--status-warning-bg)',
        color: 'var(--text-secondary)'
      }}
      title={metin}
    >
      {metin}
    </div>
  );
}

// SORUNSUZ PAY HEP YESIL (kullanici, 2026-10-08: "bar renkleri sorunsuz olanlar icin yesil
// olsun"). Eskiden dolu kisim kartin GENEL tonuyla boyaniyordu: tek bir uyari, sorunsuz
// sunuculari da turuncu gosteriyordu. Simdi `value` (sorunsuz) yesil; kalan pay kartin tonu
// sorunluysa o tonun ACIK rengiyle (`restColor`) - sorun yine gorunur, ama "iyi" kisim iyi gorunur.
function Bar({
  value,
  total,
  color = 'var(--accent)',
  restColor,
  title
}: Readonly<{
  value: number;
  total: number;
  color?: string;
  restColor?: string;
  title?: string;
}>) {
  const pct = total > 0 ? Math.round((value / total) * 100) : 0;
  return (
    <div
      className="h-2 rounded-full overflow-hidden flex"
      style={{ background: 'var(--bg-elevated)' }}
      title={title || `${value}/${total} (%${pct})`}
    >
      <div
        className="h-full"
        style={{ width: `${pct}%`, background: color, transition: 'width .3s' }}
      />
      {restColor && pct < 100 && (
        <div className="h-full flex-1" style={{ background: restColor, transition: 'width .3s' }} />
      )}
    </div>
  );
}

function Kpi({
  title,
  children,
  tone,
  onClick
}: Readonly<{
  title: string;
  children: React.ReactNode;
  tone?: ShSeverity;
  onClick?: () => void;
}>) {
  return (
    <section
      className={`rounded-xl border p-4 ${onClick ? 'cursor-pointer hover:shadow-sm' : ''}`}
      style={{
        borderColor: tone && tone !== 'ok' ? SEV[tone].color : 'var(--border-subtle)',
        background: 'var(--bg-surface)'
      }}
      onClick={onClick}
      role={onClick ? 'button' : undefined}
      tabIndex={onClick ? 0 : undefined}
      onKeyDown={
        onClick
          ? (e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onClick();
              }
            }
          : undefined
      }
      title={onClick ? 'Bulgu detayını aç' : undefined}
    >
      <h3
        className="text-[11px] font-semibold uppercase tracking-wide mb-2 truncate"
        style={{ color: 'var(--text-muted)' }}
        title={title}
      >
        {title}
      </h3>
      {children}
    </section>
  );
}

// Kapsama tablosunun satiri. MODUL DUZEYINDE (2026-10-03): eskiden KapsamaPaneli'nin
// render'i icinde tanimliydi; her render'da YENI bir bilesen turu olusuyor, React tum
// satirlari sokup yeniden kuruyordu (react-hooks/static-components).
const VERI_NEDENI: Readonly<Record<string, string>> = {
  HOST_UNREACHABLE:
    'Son taramada AWX sunucuya bağlanamadı (DNS’te yok, kapalı ya da SSH erişimi yok)',
  SCAN_NO_OUTPUT: 'Sunucuya bağlanıldı ama tarama veri getirmedi',
  YUKLENEMEDI: 'Tarandı ama veritabanına yazılamadı',
  SON_TARAMADA_YOK: 'Eskiden taranıyordu, son taramada yok (AWX envanterinden çıkmış olabilir)',
  HIC_TARANMADI: 'Hiç taranmamış: dbo.Inventory’de var, AWX envanterinde olmayabilir',
  URUN_GORULMEDI: 'Sunucu tarandı, bu ürün görülmedi (envanter kaydı eski olabilir)'
};

/** Verisi gelmeyen sunucular, nedene göre gruplu; kalabalık grup üstte. Saf. */
export function veriNedeniGruplari(l: readonly ShVeriGelmeyen[]): [string, ShVeriGelmeyen[]][] {
  const m = new Map<string, ShVeriGelmeyen[]>();
  for (const x of l) {
    m.set(x.sebep, [...(m.get(x.sebep) || []), x]);
  }
  return [...m].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]));
}

function VeriGelmeyenListesi({ l }: Readonly<{ l: readonly ShVeriGelmeyen[] }>) {
  return (
    <div className="space-y-2 text-left text-[11px]" data-testid="veri-gelmeyen">
      {veriNedeniGruplari(l).map(([neden, sunucular]) => (
        <div key={neden}>
          <div className="font-semibold">
            {VERI_NEDENI[neden] || neden}: {fmtNumber(sunucular.length)}
          </div>
          <div
            className="mt-0.5 max-h-56 overflow-auto font-mono grid gap-x-4 gap-y-0.5"
            style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(16rem, 1fr))' }}
          >
            {sunucular.map((s) => (
              <div key={s.host}>
                {s.host}
                <span style={{ color: 'var(--text-muted)' }}>
                  {s.env && ` · ${s.env}`}
                  {s.sonTarama && ` · son tarama ${fmtDate(s.sonTarama)}`}
                  {s.iz && ` · ${s.iz}`}
                  {s.retirement && ` · Retirement ${s.retirement.map((k) => `#${k}`).join(', ')}`}
                </span>
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

function KapsamaSatiri({
  ad,
  env,
  tar,
  eksikHosts,
  eksikDetay,
  birim = 'sunucu',
  envBilinmiyor = false,
  eksikAlt
}: Readonly<{
  ad: string;
  env: number;
  tar: number;
  eksikHosts?: string[];
  /** Verisi gelmeyen sunucular ve nedenleri; doluysa hücre listeyi açar. */
  eksikDetay?: ShVeriGelmeyen[];
  birim?: string;
  /** Veri gelmeyen hücresinin altına küçük açıklama (ör. "Retirement'ta: 2"). */
  eksikAlt?: string;
  /** Envanterde bu ürünün sütunu YOK — sayı 0 değil, BİLİNMİYOR. */
  envBilinmiyor?: boolean;
}>) {
  const [acik, setAcik] = useState(false);
  // "SUTUN YOK" ILE "ENVANTERDE YOK" AYRI: ikisini 0 diye gostermek, envanterde hic
  // kayit olmadigi izlenimi verir ve kapsama yuzdesi uydurma olur.
  if (envBilinmiyor) {
    return (
      <tr className="border-t" style={{ borderColor: 'var(--border-subtle)' }}>
        <td className="px-2.5 py-1.5 font-semibold">{ad}</td>
        <td
          className="px-2.5 py-1.5 text-right"
          colSpan={2}
          style={{ color: SEV.warning.color }}
          title="dbo.Inventory'de bu ürünün sürüm sütunu yok — envanter tarafı ölçülemiyor."
        >
          envanter sütunu yok
        </td>
        <td className="px-2.5 py-1.5 text-right" style={{ color: 'var(--text-muted)' }}>
          —
        </td>
        <td
          className="px-2.5 py-1.5 text-right tabular-nums"
          style={{ color: 'var(--text-muted)' }}
        >
          taramada {fmtNumber(tar)}
        </td>
      </tr>
    );
  }
  const p = env > 0 ? Math.round((tar / env) * 100) : 0;
  // RENK OLCUTU KAPSAMA: %100 yesil, %90+ sari, altinda kirmizi. Dusuk kapsama bir
  // "bulgu yok" degil, "bakamadik" demektir.
  const renk =
    env === 0
      ? 'var(--status-neutral)'
      : p >= 100
        ? SEV.ok.color
        : p >= 90
          ? SEV.warning.color
          : SEV.danger.color;
  const eksikMetni = env - tar > 0 ? `${fmtNumber(env - tar)} ${birim}` : '—';
  const acilir = env - tar > 0 && !!eksikDetay?.length;
  const satir = (
    <tr className="border-t" style={{ borderColor: 'var(--border-subtle)' }}>
      <td className="px-2.5 py-1.5 font-semibold">{ad}</td>
      <td className="px-2.5 py-1.5 text-right tabular-nums">{fmtNumber(env)}</td>
      <td
        className="px-2.5 py-1.5 text-right tabular-nums"
        style={{ color: renk, fontWeight: 600 }}
      >
        {fmtNumber(tar)}
      </td>
      <td className="px-2.5 py-1.5 text-right tabular-nums" style={{ color: renk }}>
        %{p}
      </td>
      <td
        className="px-2.5 py-1.5 text-right tabular-nums"
        style={{ color: env - tar > 0 ? SEV.danger.color : 'var(--text-muted)' }}
        title={
          eksikHosts?.length
            ? `Veri gelmeyen (ilk ${eksikHosts.length}): ${eksikHosts.join(', ')}`
            : undefined
        }
      >
        {acilir ? (
          <button
            type="button"
            className="underline"
            aria-expanded={acik}
            title="Hangi sunucular, neden"
            onClick={() => setAcik((x) => !x)}
          >
            {eksikMetni} {acik ? '▴' : '▾'}
          </button>
        ) : (
          eksikMetni
        )}
        {eksikAlt && (
          <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
            {eksikAlt}
          </div>
        )}
      </td>
    </tr>
  );
  return (
    <>
      {satir}
      {acilir && acik && (
        <tr>
          <td colSpan={5} className="px-2.5 py-2" style={{ background: 'var(--bg-elevated)' }}>
            <VeriGelmeyenListesi l={eksikDetay} />
          </td>
        </tr>
      )}
    </>
  );
}

/**
 * Erisilemeyen sunucularin Retirement ayrimi (2026-12-16): envanterden silinmemis retire sunucusu "erisilemeyen"i
 * ve kapsama yuzdesini bozar. Sayi degismez; kacinin Retirement'ta oldugu ve onlar haric kapsama yazilir.
 */
function KapsamaRetirementNotu({
  h
}: Readonly<{ h: NonNullable<NonNullable<ShOverview['summary']>['scanCoverage']>['hosts'] }>) {
  if (!h.missing || h.missingRetirement === undefined) {
    return null;
  }
  if (h.missingRetirement === null) {
    return (
      <span data-testid="kapsama-retirement">
        Retirement okunamadı: veri gelmeyen sunucuların hangilerinin retire edildiği
        ayrılamadı.{' '}
      </span>
    );
  }
  const ret = h.missingRetirement;
  if (ret === 0) {
    return (
      <span data-testid="kapsama-retirement">
        Veri gelmeyen {fmtNumber(h.missing)} sunucunun hiçbiri Portal’daki Retirement kayıtlarında
        değil; hangileri ve neden: yukarıdaki sayıya tıklayın.{' '}
      </span>
    );
  }
  const payda = h.inventory - ret;
  const yuzde = payda > 0 ? Math.round((h.scanned / payda) * 100) : 0;
  return (
    <span data-testid="kapsama-retirement" title={(h.missingRetirementHosts || []).join(', ')}>
      Veri gelmeyen {fmtNumber(h.missing)} sunucu: <b>{fmtNumber(ret)} tanesi Retirement’ta</b>{' '}
      (uygulaması durdurulmuş / silinmiş — kapatılmış olabilir, beklenen);{' '}
      <b>{fmtNumber(h.missing - ret)} tanesi</b> açıklanmamış. Retirement’takiler hariç sunucu
      kapsaması %{yuzde}.{' '}
    </span>
  );
}

/**
 * Envanter <-> tarama kapsamasi.
 *
 * IKI KAYNAK AYRI TUTULUR: envanter `dbo.Inventory` (urun sutunlari) ve
 * `dbo.MWAppsInventory` (JVM sayisi); tarama ise `Server_Hub_*` tablolari. Biri otekini
 * DUZELTMEZ - aradaki fark bilgidir ve gosterilmesi gereken sey tam olarak odur.
 */
type KapsamaHosts = NonNullable<NonNullable<ShOverview['summary']>['scanCoverage']>['hosts'];

/** Taramada cikip dbo.Inventory'de olmayan sunucular (2026-12-17): sayiya tiklaninca ad, urun, son tarama. */
function EnvanterDisiNotu({ h }: Readonly<{ h: KapsamaHosts }>) {
  const [acik, setAcik] = useState(false);
  const l = h.notInInventoryDetail || [];
  if (!h.scannedNotInInventory) {
    return null;
  }
  const sayi = `${fmtNumber(h.scannedNotInInventory)} sunucu`;
  return (
    <>
      {l.length ? (
        <button
          type="button"
          className="underline"
          aria-expanded={acik}
          title="Hangi sunucular"
          onClick={() => setAcik((x) => !x)}
        >
          {sayi} {acik ? '▴' : '▾'}
        </button>
      ) : (
        sayi
      )}{' '}
      taramada çıktı ama <b>envanterde yok</b> — envanter eksik olabilir.{' '}
      {acik && (
        <div
          data-testid="envanter-disi"
          className="my-1 max-h-56 overflow-auto font-mono text-[11px] grid gap-x-4 gap-y-0.5"
          style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(16rem, 1fr))' }}
        >
          {l.map((s) => (
            <div key={s.host}>
              {s.host}
              {s.products.length > 0 && ` · ${s.products.join(', ')}`}
              {s.sonTarama && ` · son tarama ${fmtDate(s.sonTarama)}`}
            </div>
          ))}
        </div>
      )}
    </>
  );
}

function KapsamaPaneli({ c }: Readonly<{ c: NonNullable<ShOverview['summary']>['scanCoverage'] }>) {
  if (!c) {
    return null;
  }
  return (
    <div
      className="rounded-xl border overflow-hidden"
      style={{ borderColor: 'var(--border-subtle)' }}
    >
      <div
        className="px-3 py-2 text-[12px] font-semibold border-b"
        style={{ borderColor: 'var(--border-subtle)', background: 'var(--bg-elevated)' }}
      >
        <span>Kapsama — envanterde ne var, tarama neye erişebildi</span>
        <span className="ml-2 font-normal" style={{ color: 'var(--text-muted)' }}>
          envanter = dbo.Inventory; aşağıdaki kartlar yalnız <b>taranan</b> sunuculardan hesaplanır
        </span>
      </div>
      <table className="w-full text-xs border-collapse">
        <thead style={{ background: 'var(--bg-surface)' }}>
          <tr style={{ color: 'var(--text-muted)' }}>
            <th className="px-2.5 py-1.5 text-left text-[11px] font-semibold">Kapsam</th>
            <th className="px-2.5 py-1.5 text-right text-[11px] font-semibold">Envanter</th>
            <th className="px-2.5 py-1.5 text-right text-[11px] font-semibold">Veri çekilen</th>
            <th className="px-2.5 py-1.5 text-right text-[11px] font-semibold">Kapsama</th>
            <th className="px-2.5 py-1.5 text-right text-[11px] font-semibold">Veri gelmeyen</th>
          </tr>
        </thead>
        <tbody>
          <KapsamaSatiri
            ad="Sunucu (tümü)"
            env={c.hosts.inventory}
            tar={c.hosts.scanned}
            eksikDetay={c.hosts.missingDetail}
            eksikAlt={
              c.hosts.missing > 0 && c.hosts.missingRetirement
                ? `Retirement'ta: ${fmtNumber(c.hosts.missingRetirement)}`
                : undefined
            }
          />
          <KapsamaSatiri
            ad="JBoss"
            env={c.products.JBOSS.inventory}
            tar={c.products.JBOSS.scanned}
            eksikHosts={c.products.JBOSS.missingHosts}
            eksikDetay={c.products.JBOSS.missingDetail}
            envBilinmiyor={c.products.JBOSS.inventoryUnknown}
          />
          <KapsamaSatiri ad="JVM" env={c.jvm.inventory} tar={c.jvm.scanned} birim="JVM" />
          <KapsamaSatiri
            ad="Red Hat Apache"
            env={c.products.RHA.inventory}
            tar={c.products.RHA.scanned}
            eksikHosts={c.products.RHA.missingHosts}
            eksikDetay={c.products.RHA.missingDetail}
            envBilinmiyor={c.products.RHA.inventoryUnknown}
          />
          <KapsamaSatiri
            ad="IBM HTTP Server"
            env={c.products.IHS.inventory}
            tar={c.products.IHS.scanned}
            eksikHosts={c.products.IHS.missingHosts}
            eksikDetay={c.products.IHS.missingDetail}
            envBilinmiyor={c.products.IHS.inventoryUnknown}
          />
          <KapsamaSatiri
            ad="Nginx"
            env={c.products.NGINX.inventory}
            tar={c.products.NGINX.scanned}
            eksikHosts={c.products.NGINX.missingHosts}
            eksikDetay={c.products.NGINX.missingDetail}
            envBilinmiyor={c.products.NGINX.inventoryUnknown}
          />
        </tbody>
      </table>
      <div className="px-3 py-1.5 text-[10px]" style={{ color: 'var(--text-muted)' }}>
        <KapsamaRetirementNotu h={c.hosts} />
        {(c.hosts.specialScanned || 0) > 0 && (
          <>
            {fmtNumber(c.hosts.specialScanned || 0)} EVM / PRV sunucusu bu tabloda sayılır,
            aşağıdaki kartlara girmez.{' '}
          </>
        )}
        {/* ENVANTERDE OLMAYAN AMA TARAMADA CIKAN: envanterin eksik oldugunu gosterir,
            gizlenmemeli - "kapsama %100" yazip envanteri kusursuz sanmak yaniltici olurdu. */}
        <EnvanterDisiNotu h={c.hosts} />
        {/* JVM FAZLASI (2026-11-11): "veri cekilen" artik envanteri asamaz (%108 sorusu); taramanin
            envanterde karsiligi olmayan JVM'leri burada yazilir - envanter eksik sayiyor demektir. */}
        {(c.jvm.scannedOverInventory || 0) + (c.jvm.scannedNotInInventory || 0) > 0 && (
          <>
            Taramada toplam {fmtNumber(c.jvm.scannedTotal ?? 0)} JVM çıktı;{' '}
            {(c.jvm.scannedOverInventory || 0) > 0 && (
              <>
                {fmtNumber(c.jvm.scannedOverInventory || 0)}’i envanterin o sunucu için yazdığı
                sayıdan <b>fazla</b>
                {(c.jvm.scannedNotInInventory || 0) > 0 ? ', ' : ''}
              </>
            )}
            {(c.jvm.scannedNotInInventory || 0) > 0 && (
              <>
                {fmtNumber(c.jvm.scannedNotInInventory || 0)}’i envanterde JBoss olarak{' '}
                <b>görünmeyen</b> {fmtNumber(c.jvm.scannedNotInInventoryHosts || 0)} sunucuda
              </>
            )}{' '}
            — “veri çekilen”e sayılmadı; JVM envanteri eksik olabilir.{' '}
          </>
        )}
        {c.jvm.fromInventory > 0 && (
          <>
            {c.jvm.fromInventory} uygulama <b>yalnız envanterde</b> (taramada JVM’i bulunamadı) —
            &quot;veri çekilen&quot; sayısına dahil değil.
          </>
        )}
      </div>
    </div>
  );
}

/**
 * "Bu sunucular sorunsuz acilir mi?" — kullanici (2026-10-01): "sunucu listesi verdigimde
 * ... bana bir executive summary gibi vermeni istiyorum."
 *
 * SORU "SORUN VAR MI" DEGIL, "YENIDEN BASLATSAM GERI GELIR MI". Server Hub bulgularinin
 * cogu (atil vhost, SSH tavani, envanter uyusmazligi) yeniden baslatmayi etkilemez ve
 * ozeti kalabaliklastirirdi; yalniz ilgili olanlar siniflanir.
 *
 * TARANMAMIS SUNUCU "HAZIR" SAYILMAZ - ayri kova. Onu yesil saymak, bu raporun
 * verebilecegi en pahali yanlis olurdu.
 */
function ReadinessTab() {
  const [metin, setMetin] = useState('');
  const hazirlikLimiti = useSunucuLimiti('hazirlik');
  const girilen = sunucuAdlari(metin).length;
  const [r, setR] = useState<ShReadiness | null>(null);
  const [busy, setBusy] = useState(false);

  const calistir = async () => {
    if (!metin.trim()) {
      return;
    }
    setBusy(true);
    try {
      const cevap = await serverHubApi.rebootReadiness(metin);
      if (!cevap.ok) {
        toast.error(cevap.message || 'Rapor alınamadı.');
      }
      setR(cevap.ok ? cevap : null);
    } catch (e: unknown) {
      setR(null);
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const K: Record<string, { label: string; color: string; aciklama: string }> = {
    blocked: {
      label: 'AÇILMAZ',
      color: SEV.danger.color,
      aciklama: 'yeniden başlatınca servis gelmez'
    },
    unknown: {
      label: 'BİLİNMİYOR',
      color: SEV.warning.color,
      aciklama: 'ölçülemedi — "sorun yok" demek değil'
    },
    risk: { label: 'DİKKAT', color: SEV.info.color, aciklama: 'açılır ama sürpriz var' },
    ok: { label: 'HAZIR', color: SEV.ok.color, aciklama: 'bilinen engel yok' },
    notScanned: {
      label: 'TARANMADI',
      color: 'var(--status-neutral)',
      aciklama: 'bu sunucu taramada yok'
    }
  };
  const s = r?.summary;

  return (
    <div className="space-y-3">
      <div
        className="rounded-xl border p-3 space-y-2"
        style={{ borderColor: 'var(--border-subtle)' }}
      >
        <div className="text-xs font-semibold">Sunucu listesi</div>
        <textarea
          value={metin}
          onChange={(e) => setMetin(e.target.value)}
          rows={3}
          placeholder="SUNUCU01, SUNUCU02 … (virgül, boşluk ya da satır ile ayırın; FQDN de olur)"
          className="w-full px-2 py-1.5 text-xs font-mono border rounded-lg"
          style={{ borderColor: 'var(--border)', background: 'var(--bg-surface)' }}
        />
        <div className="flex items-center gap-2">
          <button
            onClick={calistir}
            disabled={busy || !metin.trim() || limitAsildi(hazirlikLimiti, girilen)}
            className={SM_BTN}
            style={smBtn(true)}
          >
            {busy ? 'Bakılıyor…' : 'Açılır mı?'}
          </button>
          <LimitNotu limit={hazirlikLimiti} sayi={girilen} />
          <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
            Salt okunur — hiçbir iş başlatmaz. Son taramanın verisine bakar
            {r?.latestScan ? ` (${r.latestScan})` : ''}.
          </span>
        </div>
      </div>

      {s && (
        <>
          <div className="rounded-xl border p-3" style={{ borderColor: 'var(--border-subtle)' }}>
            <div className="text-sm">
              <b>{s.requested}</b> sunucu soruldu.{' '}
              {s.blocked > 0 ? (
                <b style={{ color: SEV.danger.color }}>
                  {s.blocked} tanesi şu an yeniden başlatılırsa sorunsuz açılmaz.{' '}
                </b>
              ) : (
                <>
                  Bilinen bir açılış engeli <b>yok</b>.{' '}
                </>
              )}
              {s.unknown > 0 && (
                <>
                  <b style={{ color: SEV.warning.color }}>{s.unknown} sunucuda ölçüm yapılamadı</b>{' '}
                  — bunlar için güvence verilemez.{' '}
                </>
              )}
              {s.notScanned > 0 && (
                <>
                  <b>{s.notScanned} sunucu hiç taranmamış</b>; listede duruyor ama hakkında bir şey
                  söylenemez.{' '}
                </>
              )}
              {s.risk > 0 && (
                <>{s.risk} sunucuda açılışta sürpriz var (durdurulmuş JVM kalkar gibi).</>
              )}
            </div>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {(['blocked', 'unknown', 'risk', 'ok', 'notScanned'] as const).map((k) => (
                <span
                  key={k}
                  className="px-2 py-0.5 text-[11px] rounded-full border"
                  title={K[k].aciklama}
                  style={{ borderColor: K[k].color, color: K[k].color }}
                >
                  {K[k].label} {s[k]}
                </span>
              ))}
            </div>
          </div>

          {!!r?.topReasons?.length && (
            <div className="rounded-xl border p-3" style={{ borderColor: 'var(--border-subtle)' }}>
              <div className="text-xs font-semibold mb-1">Sebepler</div>
              {r.topReasons.map((t) => (
                <div key={t.code} className="text-[11px] py-0.5" title={kodEtiketi(t.code)}>
                  <span
                    style={{
                      color:
                        t.tip === 'blocker'
                          ? SEV.danger.color
                          : t.tip === 'unknown'
                            ? SEV.warning.color
                            : SEV.info.color
                    }}
                  >
                    ●
                  </span>{' '}
                  {hazirlikSebebi(t)} — <b>{t.hostCount}</b> <span>sunucu</span>
                  <span className="ml-1 font-mono" style={{ color: 'var(--text-muted)' }}>
                    {t.hosts.slice(0, 8).join(', ')}
                    {t.hostCount > 8 ? ` +${t.hostCount - 8}` : ''}
                  </span>
                </div>
              ))}
            </div>
          )}

          <div
            className="rounded-xl border overflow-hidden"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            <table className="w-full text-xs border-collapse">
              <thead style={{ background: 'var(--bg-elevated)' }}>
                <tr style={{ color: 'var(--text-muted)' }}>
                  {['Sunucu', 'Sonuç', 'Sebep'].map((h) => (
                    <th key={h} className="px-2.5 py-1.5 text-left text-[11px] font-semibold">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {(r?.rows || []).map((x) => (
                  <tr
                    key={x.host}
                    className="border-t"
                    style={{ borderColor: 'var(--border-subtle)' }}
                  >
                    <td className="px-2.5 py-1.5 font-mono font-semibold">{x.host}</td>
                    <td
                      className="px-2.5 py-1.5 font-semibold"
                      style={{ color: K[x.verdict].color }}
                      title={K[x.verdict].aciklama}
                    >
                      {K[x.verdict].label}
                    </td>
                    <td className="px-2.5 py-1.5" style={{ color: 'var(--text-secondary)' }}>
                      {x.note ||
                        x.reasons.map((y) => hazirlikSebebi(y)).join(' · ') ||
                        'bilinen engel yok'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}

/** Admin'in degistirdigi seviye sayisi / ayarlar okunamadi (Kurallar & Limitler). */
function SeviyeAyarBandi({
  ayar
}: Readonly<{
  ayar?: { okunamadi: boolean; seviyeDegisen: number } | null;
}>) {
  if (!ayar || (!ayar.okunamadi && !ayar.seviyeDegisen)) {
    return null;
  }
  return (
    <div
      className="text-[12px] rounded-lg border px-3 py-2"
      style={{
        borderColor: ayar.okunamadi ? 'var(--status-warning)' : 'var(--border-subtle)',
        color: ayar.okunamadi ? 'var(--status-warning-text)' : 'var(--text-secondary)'
      }}
    >
      {ayar.okunamadi
        ? 'Server Hub ayarları okunamadı: bu raporda varsayılan seviyeler uygulandı.'
        : `Bu raporda ${ayar.seviyeDegisen} bulgu kodunun seviyesi Admin tarafından değiştirildi (Kurallar & Limitler sekmesi). Değişen bulgular “seviye değiştirildi” işaretiyle görünür.`}
    </div>
  );
}

/** Bulgu seviyesi Admin tarafindan degistirildiyse varsayilani yazan isaret. */
function SeviyeDegistiIsareti({
  d,
  ortam,
  prod
}: Readonly<{
  d?: ShSeverity;
  ortam?: boolean;
  prod?: ShSeverity;
}>) {
  if (!d) {
    return null;
  }
  // NON-PROD TAVANI (2026-11-15): Non-Production sunucuda kritik bulgu uyari sayilir; gizlenmez, isaretlenir.
  // prod: prod'daki etkin seviye (Admin degisikligi dahil); eski rapor satirinda yoksa varsayilan.
  if (ortam) {
    const p = SEV[prod ?? d];
    return (
      <span
        className="text-[10px]"
        style={{ color: 'var(--text-muted)' }}
        title={`Non-Production sunucu: seviye ortam tavanıyla düşürüldü. Prod'da bu bulgu ${p.label}.`}
      >
        non-prod · prod'da {p.label}
      </span>
    );
  }
  return (
    <span
      className="text-[10px]"
      style={{ color: 'var(--text-muted)' }}
      title="Seviye Server Hub › Kurallar & Limitler'den değiştirildi"
    >
      seviye değiştirildi · varsayılan {SEV[d].label}
    </span>
  );
}

function SevPill({ s, n }: Readonly<{ s: ShSeverity; n?: number }>) {
  const t = SEV[s];
  const I = t.icon;
  return (
    <span
      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold border whitespace-nowrap"
      // --status-warning acik temada kendi zemininde ~2:1 (gercek Chrome olcumu, 2026-11-06): metin -text tokeni.
      style={{
        color: s === 'warning' ? 'var(--status-warning-text)' : t.color,
        background: t.bg,
        borderColor: t.color
      }}
    >
      <I className="w-3 h-3" />
      {t.label}
      {n == null ? '' : ` · ${n}`}
    </span>
  );
}

const SEKMELER = [
  { id: 'hosts', label: 'Sunucular' },
  { id: 'findings', label: 'Bulgular' },
  { id: 'kopyadurumu', label: 'Kopya Durumu' },
  { id: 'uygulama360', label: 'Uygulama 360' },
  { id: 'analiz', label: 'Retirement Analizi' },
  { id: 'readiness', label: 'Açılış Hazırlığı' },
  { id: 'envanter', label: 'Uygulama Envanteri' },
  { id: 'kurallar', label: 'Kurallar & Limitler' },
  { id: 'topluautostart', label: 'Toplu Auto-Start' },
  { id: 'toplurestart', label: 'Toplu Restart' },
  { id: 'eartemizlik', label: 'EAR Temizliği' }
] as const;
type SekmeId = (typeof SEKMELER)[number]['id'];

// ── Sayfa ────────────────────────────────────────────────────────────────────────────
const SEKME_KISA: Record<SekmeId, string> = {
  hosts: 'Reboot hazırlığı ve atıl kaynaklar',
  findings: 'Son taramanın bulguları',
  kopyadurumu: 'Aynı uygulamanın kopyaları kaç sunucuda çalışıyor',
  uygulama360: 'Bir uygulamanın bütün ortam ve sunuculardaki kopyaları',
  analiz: 'App, web ve IP birlikte: ne yapılabilir, kanıtı ne',
  readiness: 'Sunucu yeniden başlatılırsa sorunsuz geri gelir mi',
  envanter: 'EAR/WAR uygulamaları; tarama salt okunur',
  kurallar: 'Neyin tarandığı ve bulguların seviyesi',
  topluautostart: 'Auto-start’ı uyumsuz JVM’leri tek işlemde düzeltir',
  toplurestart: 'Parametresi değişmiş JVM’leri sırayla restart eder; prod OpsX’ten',
  eartemizlik: 'İçinde WAR olmayan EAR’ları yedekleyip siler'
};

/** Yardım penceresi: sekmenin tam açıklaması. */
const SEKME_ACIKLAMA: Record<SekmeId, string> = {
  hosts:
    'Reboot sonrası her şey doğru açılacak mı, sunucularda atıl bir şey var mı? Günlük tarama: init script referans uyumu, JBoss 7/8 JVM’leri (auto-start, kapalı, restart-required), RHA/IHS/Nginx syntax ve vhost yükü (hc.html/hc.jsp hariç), boşta IP, sshd sınırları.',
  findings:
    'Son taramada kritik, uyarı ve bilgi seviyesine giren her şey; sunucu, alan ve seviyeye göre süzülür. Seviyeler Kurallar & Limitler sekmesinden değişir.',
  kopyadurumu:
    'Aynı uygulamanın kopyaları kaç sunucuda çalışıyor: aynı ortam + JBoss nesli + JVM adı başına “çalışan x / y”, kapalı sunucular ve auto-start farkı. Varsayılan yalnız tutarsız gruplar; prod önce.',
  uygulama360:
    'Uygulama bazında bakış: bir uygulamanın bütün ortam ve sunuculardaki kopyaları, auto-start uyumu, OpenShift karşılığı, Retirement kaydı ve etiketleri tek satırda.',
  analiz:
    'Bir uygulama, sunucu, vhost ya da IP yazın: app + web + IP katmanları birlikte okunur, ne yapılabileceği ve şüphe sade bir kartta; neden ve kanıt ayrıntıda. Retirement etiketleri (R1–R13) listesi ve elle kontrol de burada. Ekran hiçbir şey çalıştırmaz.',
  readiness:
    'Sunucu listesi verin: yeniden başlatılırsa sorunsuz geri gelir mi, son taramadan özetlenir (taranmamış sunucu “hazır” sayılmaz). Reboot Kontrolü ve Retirement operasyonları BMW Hub’da.',
  envanter:
    '/vhosting (JBoss 7) ve /vhosting8 (JBoss 8) altındaki EAR/WAR uygulamaları: Spring / log4j sürümleri, JSP / TLD sayıları, tanımlayıcılar, eşlenik sunucu farkları ve dosya ağacı. Tarama salt okunurdur; otomatik planla (haftada / ayda bir) ya da elle.',
  kurallar:
    'Hangi maddeler taranıyor, hangi çıktı kritik / uyarı / bilgi / sorun yok sayılıyor; seviyeleri ve tek seferde girilebilecek sunucu sayısını buradan değiştirin.',
  topluautostart:
    'Taze taramada auto-start’ı uyumsuz JVM’ler (çalışıyor ama kapalı → AÇ, durmuş ama açık → KAPAT). Tek düğme önce canlı değeri salt okunur bir planla okur, onaydan sonra sunucu başına tek iş açar ve sunucuları sırayla işler.',
  toplurestart:
    'Taze taramada yapılandırılan JVM parametreleri çalışan süreçtekinden farklı olan çalışan JVM’ler. Tek düğme önce sunucuları salt okunur yeniden tarar, onaydan sonra JVM’leri tek tek restart eder ve her restart sonrası farkın kapandığını tarar. Prod sunucular OpsX’ten tek tek.',
  eartemizlik:
    'Uygulama Envanteri’nde “EAR içinde WAR yok” uyarısı olan EAR’lar. Ön kontrol dizine salt okunur bakar (ls -ltr); çıktıyı görüp teyit ettikten sonra EAR yedeklenip silinir. Uyarı, ardından başlatılan Uygulama Envanteri taraması bitince kalkar.'
};

export default function ServerHubPage() {
  const [yardim, setYardim] = useState(false);
  // Sekmeler: Server Hub envanter + goruntuleme. OPERASYON AKISLARI (Reboot Kontrolu, Retirement)
  // 2026-11-11'de BMW Hub'a tasindi (kullanici: "Server Hub'i sadece envanterleme ve goruntuleme
  // amacli kullaniyoruz"); 2026-11-13'ten beri BMW Hub menusunde ayri sayfa (/retirement), gecis oraya.
  const navigate = useNavigate();
  // TOPLU AUTO-START (2026-11-14): gorunurluk anahtari tab:serverhub:topluautostart (seed default_visible 0;
  // Admin her zaman gorur). Uclar zaten yalniz Admin. AuthProvider yoksa (birim test) sekme gizli.
  const { canSee } = useAuth();
  const topluAutoStartGorur =
    typeof canSee === 'function' && canSee('tab:serverhub:topluautostart');
  // TOPLU RESTART (2026-11-14, JVM_PARAM_FARKI): ayni desen, anahtar tab:serverhub:toplurestart (default_visible 0).
  const topluRestartGorur = typeof canSee === 'function' && canSee('tab:serverhub:toplurestart');
  // EAR TEMIZLIGI (2026-11-16, EAR_WAR_YOK): ayni desen, anahtar tab:serverhub:eartemizlik (default_visible 0; uclar Admin).
  const earTemizlikGorur = typeof canSee === 'function' && canSee('tab:serverhub:eartemizlik');
  // KOPYA DURUMU (2026-11-14): anahtar tab:serverhub:kopyadurumu, Bulgular gibi varsayilan ACIK (seed default_visible 1);
  // AuthProvider yoksa (birim test) Bulgular gibi gorunur.
  const kopyaDurumuGorur = typeof canSee !== 'function' || canSee('tab:serverhub:kopyadurumu');
  // Kapali sekme adresten de acilmaz (?tab=, useAdresSekmesi).
  const sekmeler = SEKMELER.filter(
    (t) =>
      (t.id !== 'topluautostart' || topluAutoStartGorur) &&
      (t.id !== 'toplurestart' || topluRestartGorur) &&
      (t.id !== 'eartemizlik' || earTemizlikGorur) &&
      (t.id !== 'kopyadurumu' || kopyaDurumuGorur)
  );
  const [tab, setTab] = useAdresSekmesi<SekmeId>(
    sekmeler.map((t) => t.id),
    'hosts'
  );
  // HIZ (2026-11-05): ziyaret edilen sekme sokulmez, gizlenir (veri / suzgec / kaydirma kalir; yeniden
  // indirme yok). Gizli sekme yoklama yapmaz ve pencere acmaz (useSekmeGorunur).
  const [acilan, setAcilan] = useState<Set<SekmeId>>(() => new Set<SekmeId>([tab]));
  // Adres disaridan da degisir (Ctrl+K, geri tusu): acilanlar secili sekmeden turer.
  if (!acilan.has(tab)) {
    setAcilan(new Set(acilan).add(tab));
  }
  // Karttan Bulgular'a gecis: sekme acik kaldigi icin hazir suzgec yeni bir kurulumla uygulanir.
  const [bulguNo, setBulguNo] = useState(0);
  // Kartlardan bulgu detayina gecis (kullanici, 2026-09-22): kart -> Bulgular sekmesi + hazir suzgec
  const [findingsFilter, setFindingsFilter] = useState<{
    area?: string;
    code?: string;
    product?: string;
    envGroup?: string;
    q?: string;
  } | null>(null);
  // RETIREMENT ETIKETINDEN KAYIT (2026-11-06): KESIN + DOGRULANDI etiket Retirement kayit formunu
  // uygulama adi ve kontrol notuyla acar (kayit acmak yine kullanicinin onayidir). Retirement artik
  // BMW Hub > Retirement sayfasinda (/retirement, 2026-11-13): oneri yonlendirme durumu (location.state) ile tasinir,
  // URL'e uygulama adi yazilmaz.
  const retirementAc = (uygulama: string, not: string) => {
    void navigate('/retirement', { state: { retireOneri: { uygulama, not } } });
  };
  // RETIREMENT ANALIZI ROZETI (2026-11-07): Uygulama 360 / sunucu paneli "Analizde ac" -> analiz sekmesi
  // o kayit secili (tek kaynak, iki giris). Context: rozet panelin icinde, prop zinciri gerekmez.
  const [analizOneri, setAnalizOneri] = useState<{ anahtar: string; no: number } | null>(null);
  const analizAc = useCallback(
    (anahtar: string) => {
      setAnalizOneri((o) => ({ anahtar, no: (o ? o.no : 0) + 1 }));
      setTab('analiz');
    },
    [setTab]
  );
  const goFindings = (f: {
    area?: string;
    code?: string;
    product?: string;
    envGroup?: string;
    q?: string;
  }) => {
    setFindingsFilter(f);
    setBulguNo((n) => n + 1);
    setTab('findings');
  };
  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h1 className="text-xl font-semibold flex items-center gap-2">
            <ServerStackIcon className="w-6 h-6" style={{ color: 'var(--accent)' }} />{' '}
            <span className="nginx-hub-label">
              <span>Server</span>{' '}
              <span
                className="nginx-hub-word"
                style={{ color: 'var(--accent)', textShadow: 'none', animation: 'none' }}
              >
                Hub
              </span>
            </span>
            <YardimDugmesi onClick={() => setYardim(true)} />
          </h1>
          <p className="text-sm mt-0.5 max-w-4xl" style={{ color: 'var(--text-muted)' }}>
            {SEKME_KISA[tab]}
          </p>
          <VeriKaynagi
            className="mt-1.5 max-w-4xl"
            isler={tab === 'envanter' ? ['server_hub_ear_envanter'] : ['server_hub_scan']}
          />
        </div>
        <div
          className="flex flex-wrap gap-1 rounded-lg p-0.5"
          style={{ background: 'var(--bg-elevated)' }}
        >
          {sekmeler.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              aria-pressed={tab === t.id}
              className="relative isolate px-3 py-1.5 text-xs font-medium rounded-md"
              style={{
                color: tab === t.id ? 'var(--text-primary)' : 'var(--text-muted)'
              }}
            >
              {tab === t.id && <SekmeIsareti grup="server-hub" tur="hap" />}
              {t.label}
            </button>
          ))}
        </div>
      </div>
      <HelpModal
        open={yardim}
        onClose={() => setYardim(false)}
        title="Server Hub — nasıl kullanılır?"
        sections={sekmeler.map((t) => ({
          icon: ServerStackIcon,
          title: t.label,
          body: SEKME_ACIKLAMA[t.id]
        }))}
      />
      <AnalizAcContext.Provider value={analizAc}>
        {acilan.has('hosts') && (
          <SekmeKabi id="hosts" etkin={tab}>
            <HostsTab onGoFindings={goFindings} />
          </SekmeKabi>
        )}
        {acilan.has('findings') && (
          <SekmeKabi id="findings" etkin={tab}>
            <FindingsTab key={bulguNo} initial={findingsFilter} onRetirementAc={retirementAc} />
          </SekmeKabi>
        )}
        {kopyaDurumuGorur && acilan.has('kopyadurumu') && (
          <SekmeKabi id="kopyadurumu" etkin={tab}>
            <KopyaDurumuTab
              onGoFindings={goFindings}
              onRetirement={() => navigate('/retirement')}
            />
          </SekmeKabi>
        )}
        {acilan.has('uygulama360') && (
          <SekmeKabi id="uygulama360" etkin={tab}>
            <Uygulama360Tab onRetirementAc={retirementAc} />
          </SekmeKabi>
        )}
        {acilan.has('analiz') && (
          <SekmeKabi id="analiz" etkin={tab}>
            <RetirementAnaliziSekmesi onRetirementAc={retirementAc} baslangic={analizOneri} />
          </SekmeKabi>
        )}
        {acilan.has('readiness') && (
          <SekmeKabi id="readiness" etkin={tab}>
            <ReadinessTab />
          </SekmeKabi>
        )}
        {acilan.has('envanter') && (
          <SekmeKabi id="envanter" etkin={tab}>
            <EarEnvanterTab />
          </SekmeKabi>
        )}
        {acilan.has('kurallar') && (
          <SekmeKabi id="kurallar" etkin={tab}>
            <KurallarTab />
          </SekmeKabi>
        )}
        {topluAutoStartGorur && acilan.has('topluautostart') && (
          <SekmeKabi id="topluautostart" etkin={tab}>
            <TopluAutoStartTab />
          </SekmeKabi>
        )}
        {topluRestartGorur && acilan.has('toplurestart') && (
          <SekmeKabi id="toplurestart" etkin={tab}>
            <TopluRestartTab />
          </SekmeKabi>
        )}
        {earTemizlikGorur && acilan.has('eartemizlik') && (
          <SekmeKabi id="eartemizlik" etkin={tab}>
            <EarTemizlikTab />
          </SekmeKabi>
        )}
      </AnalizAcContext.Provider>
    </div>
  );
}

// ── SUNUCULAR LISTESI (2026-11-07): EarTablo kolonlari ve hazir gorunumler ───────────────────────
const sevSirasi: Record<ShSeverity, number> = { danger: 3, warning: 2, info: 1, ok: 0 };
function sunucuKolonlari(
  olcumMetni: string,
  mesgul: boolean,
  onTara: (host: string) => void,
  onAyrinti: (host: string) => void
): EarKolon<ShHostRowV3>[] {
  const soluk: React.CSSProperties = { color: 'var(--text-muted)' };
  const sayi = (
    anahtar: string,
    baslik: string,
    aciklama: string,
    f: (h: ShHostRowV3) => number | null,
    varsayilan = false
  ): EarKolon<ShHostRowV3> => ({
    anahtar,
    baslik,
    aciklama,
    suzgec: 'sayi',
    sirala: true,
    varsayilan,
    deger: f,
    hucre: (h) => {
      const v = f(h);
      return <span className="tabular-nums">{v == null ? '—' : v || '—'}</span>;
    }
  });
  return [
    {
      anahtar: 'host',
      baslik: 'Sunucu',
      aciklama: 'Satıra tıklayınca sunucu paneli açılır.',
      suzgec: 'metin',
      sirala: true,
      deger: (h) => h.host,
      hucre: (h) => <span className="font-mono font-semibold">{h.host}</span>
    },
    {
      anahtar: 'ortam',
      baslik: 'Ortam',
      aciklama: 'Sunucunun ortamı (envanter ya da sunucu adından).',
      suzgec: 'secim',
      sirala: true,
      deger: (h) => h.env || null,
      hucre: (h) => <span style={soluk}>{h.env || h.envGroup || '—'}</span>
    },
    {
      anahtar: 'durum',
      baslik: 'Durum',
      aciklama: 'En kötü bulgunun seviyesi ve bulgu sayısı.',
      suzgec: 'secim',
      secenekler: [
        { deger: 'danger', etiket: 'kritik' },
        { deger: 'warning', etiket: 'uyarı' },
        { deger: 'info', etiket: 'bilgi' },
        { deger: 'ok', etiket: 'sorun yok' }
      ],
      deger: (h) => h.status,
      hucre: (h) => (
        <SevPill
          s={h.status}
          n={h.status === 'ok' ? undefined : h.counts.danger + h.counts.warning + h.counts.info}
        />
      )
    },
    sayi('kritik', 'Kritik', 'Kritik bulgu sayısı.', (h) => h.counts.danger),
    sayi('uyari', 'Uyarı', 'Uyarı sayısı.', (h) => h.counts.warning),
    sayi('bilgi', 'Bilgi', 'Bilgi sayısı.', (h) => h.counts.info),
    {
      anahtar: 'urunler',
      baslik: 'Ürünler',
      aciklama: 'Taramada bulunan ürünler.',
      suzgec: 'secim',
      deger: (h) => h.products,
      hucre: (h) => (
        <span className="text-[10px]" style={{ color: 'var(--text-secondary)' }}>
          {h.products.join(' · ') || '—'}
        </span>
      )
    },
    {
      anahtar: 'jvm',
      baslik: 'JVM',
      aciklama: 'Çalışan / toplam JVM; "?" çalışma durumu ölçülemeyen (kapalı sayılmaz).',
      suzgec: 'sayi',
      sirala: true,
      deger: (h) => h.jvms,
      hucre: (h) => (
        <span
          className="tabular-nums"
          title={
            (h.jvmsUnmeasured || 0) > 0
              ? `çalışan/toplam · ? ${h.jvmsUnmeasured} = çalışma durumu ölçülemeyen JVM (${olcumMetni}) — kapalı sayılmadı`
              : undefined
          }
        >
          {jvmSayimMetni(h)}
        </span>
      )
    },
    sayi(
      'olculemeyen',
      'Ölçülemeyen JVM',
      'Çalışma durumu ölçülemeyen JVM (hidepid / ps körlüğü).',
      (h) => (sayiMi(h.jvmsUnmeasured) ? h.jvmsUnmeasured : null)
    ),
    sayi('vhost', 'vhost', 'Web sunucusu vhost sayısı.', (h) => h.vhosts, true),
    sayi('bostaIp', 'Boşta IP', 'Hiçbir şeyin dinlemediği ikincil IP.', (h) => h.unusedIps, true),
    {
      anahtar: 'enOnemli',
      baslik: 'En önemli bulgu',
      aciklama: 'Sunucunun en yüksek seviyeli bulgusu.',
      suzgec: 'metin',
      deger: (h) => h.topFinding,
      hucre: (h) => (
        <div
          className="truncate max-w-[28rem]"
          title={h.topFinding || ''}
          style={{ color: 'var(--text-secondary)' }}
        >
          {h.topFinding || <span style={{ color: SEV.ok.color }}>temiz</span>}
        </div>
      )
    },
    {
      anahtar: 'tarama',
      baslik: 'Tarama',
      aciklama: 'Son tarama günü ve taramanın CPU süresi.',
      suzgec: 'tarih',
      sirala: true,
      deger: (h) => h.scanDate,
      hucre: (h) => (
        <span className="text-[10px]" style={soluk}>
          {h.scanDate ? fmtDate(h.scanDate) : '—'}
          {h.cpuS == null ? '' : ` · ${h.cpuS.toFixed(1)}s cpu`}
        </span>
      )
    },
    {
      anahtar: 'taze',
      baslik: 'Taze',
      aciklama: 'Tarama taze mi (bayat sunucuda eylem önerilmez).',
      suzgec: 'bit',
      varsayilan: false,
      deger: (h) => h.fresh !== false,
      hucre: (h) =>
        h.fresh === false ? (
          <span style={{ color: 'var(--status-warning-text)' }}>bayat</span>
        ) : (
          'taze'
        )
    },
    {
      anahtar: 'seviyeSira',
      baslik: 'Önem sırası',
      aciklama: 'Durumu sayıya çevirir (kritik 3 … sorun yok 0): sıralamak için.',
      suzgec: 'sayi',
      sirala: true,
      varsayilan: false,
      deger: (h) => sevSirasi[h.status],
      hucre: (h) => sevSirasi[h.status]
    },
    {
      anahtar: 'islem',
      baslik: 'İşlem',
      aciklama: 'Ayrıntı penceresi (JVM, web, init, IP) ve reboot öncesi tek sunucu tarama.',
      hucre: (h) => (
        // Hucredeki dugmeler satir tiklamasini tetiklemesin: sarmalayici yalniz kabaran olayi
        // durdurur, kendisi bir kontrol degil (role="presentation", jsx-a11y'nin kalibi).
        <span
          role="presentation"
          className="flex items-center gap-1"
          onClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            onClick={() => onAyrinti(h.host)}
            className={SM_BTN}
            style={smBtn()}
            title="Sunucu ayrıntısı: JVM, web, init, IP sekmeleri"
          >
            Ayrıntı
          </button>
          <IsDugmesi
            anahtar={taraIsi([h.host]).anahtar}
            disabled={mesgul}
            onBaslat={() => onTara(h.host)}
            ikon={<BoltIcon className="w-3.5 h-3.5" />}
            className={SM_BTN}
            style={smBtn()}
            title="Reboot öncesi şimdi tara (geceden beri değişiklik olmuş olabilir)"
          >
            Şimdi tara
          </IsDugmesi>
        </span>
      )
    }
  ];
}
/** Hazır görünümler (kişisel olanlar tarayıcıda). */
const SUNUCU_GORUNUMLERI: EarGorunum[] = [
  {
    ad: 'Kritik sunucular',
    aciklama: 'En az bir kritik bulgusu olan sunucular.',
    f: [{ k: 'durum', op: 'in', v: ['danger'] }]
  },
  {
    ad: 'Prod kritik',
    aciklama: 'Production ortamında kritik bulgusu olan sunucular.',
    f: [
      { k: 'durum', op: 'in', v: ['danger'] },
      { k: 'ortam', op: 'in', v: ['PROD'] }
    ]
  },
  {
    ad: 'Bayat tarama',
    aciklama: 'Taraması bayat ya da son yüklemede dışarıda kalan sunucular.',
    f: [{ k: 'taze', op: 'hayir' }],
    kolonlar: ['host', 'ortam', 'durum', 'tarama', 'taze', 'islem']
  },
  {
    ad: 'Ölçülemeyen JVM',
    aciklama: 'Çalışma durumu ölçülemeyen JVM’i olan sunucular.',
    f: [{ k: 'olculemeyen', op: 'min', v: 1 }]
  },
  {
    ad: 'Boşta IP',
    aciklama: 'Kullanılmayan ikincil IP’si olan sunucular.',
    f: [{ k: 'bostaIp', op: 'min', v: 1 }]
  },
  {
    ad: 'En çok bulgu',
    aciklama: 'Önem sırasına, sonra kritik sayısına göre.',
    f: [],
    s: 'kritik:desc'
  }
];

function HostsTab({
  onGoFindings
}: Readonly<{
  onGoFindings: (f: { area?: string; code?: string; product?: string; envGroup?: string }) => void;
}>) {
  const { addJob } = useJobTracker();
  // Tek seferde taranabilecek sunucu (2026-10-20): Admin Kurallar & Limitler'den degistirir.
  const taraLimiti = useSunucuLimiti('tara');
  const gorunur = useSekmeGorunur();
  // Admin'in kaydettigi ortak gorunumler (Gorunumler menusu).
  const ortakSunucu = useOrtakGorunumler('server-hub-sunucular', gorunur);
  // Sayfaya donuste son yanit hemen gorunur (logo yok); eskiyse arkada sessizce tazelenir.
  const [data, setData] = useState<ShOverviewV3 | null>(() =>
    shOnbellek.oku<ShOverviewV3>('overview')
  );
  const [loading, setLoading] = useState(() => !shOnbellek.oku('overview'));
  const [err, setErr] = useState('');
  // Son tarama isinin yukleyici sonucu (D1-U04/U09): toast gecicidir, bant kalici.
  const [yukleme, setYukleme] = useState<{
    baslik: string;
    satirlar: string[];
    sorun: boolean;
  } | null>(null);
  const [q, setQ] = useState('');
  const [sev, setSev] = useState<'all' | ShSeverity>('all');
  const [product, setProduct] = useState('all');
  // OREVM*/ORPRV* genel envanterden ayri (kullanici, 2026-09-24): ozet ve varsayilan liste
  // GENEL envanteri gosterir, bu sunucular kendi sekmelerinde listelenir.
  const [cls, setCls] = useState<'genel' | 'ozel'>('genel');
  const [openHost, setOpenHost] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  // Tablonun suzgec + aramasindan sonra EKRANDA kalan sunucular: "Listedekileri tara" bunlari alir.
  const [listedekiler, setListedekiler] = useState<ShHostRowV3[]>([]);
  // Satir acilinca sunucu paneli: etiket verisi yalniz bir panel acilinca iner (Bulgular ile ayni).
  const [panelAcildi, setPanelAcildi] = useState(false);
  const { retire, retireHata, retireYukle } = useRetireEtiketleri(gorunur && panelAcildi);
  const sonIstek = useSonIstek();
  const load = useCallback(
    async (fresh = false) => {
      setLoading(true);
      await guncelOku(sonIstek(), serverHubApi.overview(fresh), {
        yaz: (r) => {
          setData(r);
          shOnbellek.yaz('overview', r);
          setErr('');
        },
        hata: setErr,
        bitti: () => setLoading(false)
      });
    },
    [sonIstek]
  );
  useAsyncEffect(async () => {
    if (gorunur && shOnbellek.yas('overview') > shOnbellek.TAZE_MS) {
      await load();
    }
  }, [gorunur, load]);

  function trackJob(
    title: string,
    r: { jobId: number | null; awxServerId: number },
    onDone?: (status: string, result: unknown) => void,
    anahtar?: string
  ) {
    if (r.jobId == null) {
      return;
    }
    let done = false;
    addJob({
      title,
      anahtar,
      yol: `/api/server-hub/job-status/${r.awxServerId}/${r.jobId}`,
      fetchStatus: async () => {
        const s = await serverHubApi.jobStatus(r.awxServerId, r.jobId as number);
        if (!s.ok) {
          throw new Error(s.message || 'Durum okunamadı.');
        }
        if (TERMINAL.has(s.status) && !done) {
          done = true;
          onDone?.(s.status, s.result);
        }
        return { status: s.status, output: s.output || '', result: s.result };
      }
    });
  }

  const scanNow = async (hosts: string[]) => {
    setBusy('scan');
    try {
      const r = await serverHubApi.scan(hosts);
      if (!r.ok) {
        toast.error(r.message || 'Tarama başlatılamadı.');
        return;
      }
      toast.success(
        `Tarama ${r.mevcut ? 'zaten sürüyor' : 'başladı'} (iş #${r.jobId}). Bitince liste yenilenir.`
      );
      const is = taraIsi(hosts);
      const baslik = `Tarama #${r.jobId} (${hosts.length === 1 ? hosts[0] : hosts.length + ' sunucu'})`;
      trackJob(
        is.baslik,
        r,
        (status, result) => {
          // YUKLEYICI SONUCU GORUNUR (D1-U04/U09): dislanan sunucu "yazildi" sanilmasin;
          // NOT_ATTEMPTED yukleyicinin durdugunu gosterir. Sonuc yoksa "bilinmiyor" denir.
          const oz = yukleyiciOzeti(result);
          setYukleme({ baslik: `${baslik}: ${status}`, ...oz });
          if (oz.sorun) {
            toast.warning(`${baslik}: ${oz.satirlar.join(' · ')}`);
          }
          void load(true);
        },
        is.anahtar
      );
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  const products = useMemo(() => {
    const s = new Set<string>();
    for (const h of data?.hosts || []) {
      for (const p of h.products) {
        s.add(p);
      }
    }
    return [...s].sort((a, b) => a.localeCompare(b));
  }, [data]);
  // Yazarken kutu takilmaz: suzme ertelenmis degerle (React 19), cizim siniri suzgec degisince 300'e doner.
  const qErtelenmis = useDeferredValue(q);
  const rows = useMemo(() => {
    const needle = qErtelenmis.trim().toUpperCase();
    return (data?.hosts || []).filter(
      (h) =>
        (h.hostClass || 'genel') === cls &&
        (sev === 'all' || h.status === sev) &&
        (product === 'all' || h.products.includes(product)) &&
        (!needle || h.host.includes(needle) || (h.topFinding || '').toUpperCase().includes(needle))
    );
  }, [data, qErtelenmis, sev, product, cls]);
  // Satirdaki "Simdi tara" KARARLI bir setter'la istek birakir (kolonlar her cizimde yeniden kurulmasin:
  // EarTablo suzulen kumeyi bildirir, kararsiz kolonlar dongu yapardi); taramayi effect baslatir.
  const [taraIstegi, setTaraIstegi] = useState<string | null>(null);
  useAsyncEffect(async () => {
    if (!taraIstegi) {
      return;
    }
    setTaraIstegi(null);
    await scanNow([taraIstegi]);
  }, [taraIstegi]);
  // C3: sema okunamadiysa olculemeyen sayaclarin sebebi hidepid DEGIL sema (kart basliklari, liste).
  // Kolonlar erken donuslerden once kurulur; bayrak da burada (tek tanim).
  const sema = data?.schemaUnknown === true;
  const mesgul = busy != null;
  const kolonlar = useMemo(
    () => sunucuKolonlari(olcumSebebi(sema), mesgul, setTaraIstegi, setOpenHost),
    [sema, mesgul]
  );
  const clsCounts = useMemo(() => {
    const all = data?.hosts || [];
    return {
      genel: all.filter((h) => (h.hostClass || 'genel') === 'genel').length,
      ozel: all.filter((h) => h.hostClass === 'ozel').length
    };
  }, [data]);

  // Tazeleme düşerse eldeki liste silinmez: ekran, listenin önceki okumadan kaldığını yazar.
  const okumaHatasi = err && (
    <LoadError
      compact={!!data}
      title={data ? 'Sunucular tazelenemedi; liste önceki okumadan' : 'Sunucular okunamadı'}
      message={err}
      onRetry={() => void load(true)}
      retrying={loading}
      testId="sunucular-hatasi"
    />
  );
  if (!data) {
    return okumaHatasi || <LoadingLogo compact />;
  }
  const s = data.summary;

  return (
    <div className="space-y-4">
      {okumaHatasi}
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <span className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
          Son tarama: <b>{data.latestScan ? fmtDate(data.latestScan) : '—'}</b>
        </span>
        <button onClick={() => load(true)} className={SM_BTN} style={smBtn()}>
          <ArrowPathIcon className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Yenile
        </button>
      </div>

      {/* EK-2: son basarili yukleme bayatsa KIRMIZI bant - sunucu tum fix eylemlerini kapatir. */}
      <BayatFiloBandi sf={data.staleFleet} />
      <TaramadanDusenBandi td={data.summary?.taramadanDusen} />
      <CiftSatirBandi c={data.summary?.ciftSatir} />
      {/* C3: sys.columns okunamadi - tarayici sema surumu bilinmiyor, tum eylemler kapali. */}
      <SemaBandi su={data.schemaUnknown} />
      <OkunamayanKaynakBandi k={data.okunamayanKaynak} />
      {/* EK-1: v3 tarayici verisi varken Portal eski surume geri ALINMAZ - tek satir uyari. */}
      <GeriAlmaBandi rb={data.rollback} />
      {/* Kurallar & Limitler (2026-10-20): Admin seviye degistirdiyse rapor bunu SOYLER. */}
      <SeviyeAyarBandi ayar={data.ayar} />

      {yukleme && (
        <div
          className="rounded-xl border px-4 py-2.5 text-[12px] flex items-start gap-2"
          style={{
            borderColor: yukleme.sorun ? 'var(--status-warning)' : 'var(--border-subtle)',
            background: yukleme.sorun ? 'var(--status-warning-bg)' : 'var(--bg-surface)',
            color: 'var(--text-secondary)'
          }}
        >
          <div className="min-w-0 flex-1">
            <b>{yukleme.baslik}</b>
            {yukleme.satirlar.map((s, i) => (
              <div key={i}>{s}</div>
            ))}
          </div>
          <button
            onClick={() => setYukleme(null)}
            className="p-0.5 rounded"
            style={{ color: 'var(--text-muted)' }}
            title="Kapat"
          >
            <XMarkIcon className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {data.tableMissing && (
        <div
          className="rounded-xl border px-4 py-3 text-[12px]"
          style={{
            borderColor: 'var(--status-warning)',
            background: 'var(--status-warning-bg)',
            color: 'var(--text-secondary)'
          }}
        >
          {data.message}
        </div>
      )}

      {s && (
        <>
          {/* ── KAPSAMA: envanterde kac var, tarama kacina erisebildi ──────────────
              Kullanici (2026-10-01): "envanterde kac JBoss oldugunu, ancak Server Hub'in
              kacina erisip veri cekebildigini... Inventory tablosunda 1800-1900 kusur
              sunucu var, Server Hub playbook'undan su kadarina erisebildik gibi bir sey
              yapabilir miyiz?"

              EN BASTA DURUYOR cunku altindaki TUM sayilar yalnizca TARANAN sunuculardan
              hesaplaniyor. Erisilemeyen sunucu hicbir bulgu uretmez; kapsama gorunmezse
              "sorun yok" ile "bakamadik" ayni okunur. */}
          {s.scanCoverage && !data.okunamayanKaynak?.includes('dbo.Inventory') && (
            <KapsamaPaneli c={s.scanCoverage} />
          )}

          {/* ── Genel durum: yuvarlak + bar ── */}
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
            <Kpi
              title="Sunucular"
              tone={s.hosts.danger ? 'danger' : s.hosts.warning ? 'warning' : 'ok'}
              onClick={() => onGoFindings({})}
            >
              <Donut
                label={String(s.hosts.total)}
                sub="sunucu"
                parts={[
                  { value: s.hosts.ok, color: SEV.ok.color, title: 'sorun yok' },
                  { value: s.hosts.info, color: SEV.info.color, title: 'bilgi' },
                  { value: s.hosts.warning, color: SEV.warning.color, title: 'uyarı' },
                  { value: s.hosts.danger, color: SEV.danger.color, title: 'kritik' }
                ]}
              />
            </Kpi>
            <Kpi
              title="JBoss JVM auto-start"
              tone={s.jvm.rebootRisk ? 'danger' : 'ok'}
              onClick={() => onGoFindings({ area: 'jvm' })}
            >
              <Donut
                label={String(s.jvm.total)}
                sub="JVM"
                parts={[
                  { value: s.jvm.autoOn, color: SEV.ok.color, title: 'auto-start açık' },
                  { value: s.jvm.autoOff, color: SEV.warning.color, title: 'auto-start kapalı' },
                  {
                    value: s.jvm.autoUnknown,
                    color: 'var(--status-neutral)',
                    // NE BILINMIYOR (kullanici, 2026-09-28): tek kelime dort apayri durumu
                    // ortuyordu. "Bilinmiyor" hicbirinde "KAPALI" demek DEGILDIR.
                    title: `bilinmiyor${autoBilinmiyorKirilimi(s.jvm.autoUnknownBy) ? ` — ${autoBilinmiyorKirilimi(s.jvm.autoUnknownBy)}` : ''}`
                  }
                ]}
              />
              <div
                className="mt-2 text-[11px]"
                style={{ color: 'var(--text-secondary)' }}
                title="auto-start ve durum önce JBoss CLI'dan, CLI okuyamazsa dbo.MWAppsInventory (middleware_applications_inventory/jboss job'ı) kaydından alınır; iki kaynak çelişirse satırda işaretlenir."
              >
                <b style={{ color: SEV.danger.color }}>{s.jvm.rebootRisk}</b> reboot riski ·{' '}
                <b>{s.jvm.restartRequired}</b> restart gerekli
                {(s.jvm.fromInventory ?? 0) > 0 && (
                  <>
                    {' '}
                    · <b>{s.jvm.fromInventory}</b> uygulama yalnız envanterde
                  </>
                )}
                {(s.jvm.mismatched ?? 0) > 0 && (
                  <>
                    {' '}
                    · <b style={{ color: SEV.warning.color }}>{s.jvm.mismatched}</b> envanterle
                    çelişiyor
                  </>
                )}
              </div>
            </Kpi>
            <Kpi
              title="JVM durumu / trafik"
              tone={s.jvm.retireCandidates ? 'warning' : 'ok'}
              onClick={() => onGoFindings({ area: 'jvm', code: 'RETIRE_CANDIDATE' })}
            >
              <Donut
                label={String(s.jvm.running)}
                sub="çalışıyor"
                parts={[
                  { value: s.jvm.running, color: SEV.ok.color, title: 'çalışıyor' },
                  { value: s.jvm.stopped, color: 'var(--status-neutral)', title: 'kapalı' },
                  // OLCULEMEYEN AYRI DILIM (v3): hidepid'li sunucuda gorunmeyen JVM "kapali"
                  // dilimine KARISMAZ. Alan yoksa (eski sunucu) dilim de yok - 0 uydurulmaz.
                  ...(sayiMi(s.jvm.unmeasured)
                    ? [
                        {
                          value: s.jvm.unmeasured,
                          color: SEV.warning.color,
                          title: `bilinmiyor (${olcumSebebi(sema)})`
                        }
                      ]
                    : [])
                ]}
              />
              {/* Kullanici (2026-09-22): "ne gosteriyor anlamadim" -> her sayi acik yazilir */}
              <div
                className="mt-2 text-[11px]"
                style={{ color: 'var(--text-secondary)' }}
                title="Trafik: JVM'in önündeki web sunucusu vhost'unun access log'unda son 7 günde istek var mı (hc.html/hc.jsp hariç). Eşleme: vhost proxy hedefi (host:port) = JVM portu; olmazsa server_name içinde JVM adı."
              >
                <b style={{ color: SEV.warning.color }}>{s.jvm.retireCandidates}</b> retire adayı
                (kapalı + 7 gün istek yok) · <b>{s.jvm.noLoad}</b> çalışıyor ama 7 gün istek yok ·{' '}
                {s.jvm.mapped}/{s.jvm.total} JVM web vhost'una eşlendi
                {sayiMi(s.jvm.unmeasured) && (
                  <>
                    {' '}
                    ·{' '}
                    <b
                      style={s.jvm.unmeasured ? { color: SEV.warning.color } : undefined}
                      title={olculemeyenAciklama('jvm', sema)}
                    >
                      {s.jvm.unmeasured}
                    </b>{' '}
                    JVM'in çalışma durumu ölçülemedi
                  </>
                )}
                {sayiMi(s.jvm.retireBlockedByWebTier) && (
                  <>
                    {' '}
                    ·{' '}
                    <b title="RETIRE_CANDIDATE bulgusu duruyor ama aynı ortam+sitedeki web katmanında ölçülemeyen sunucu olduğu için retire eylemi önerilmedi.">
                      {s.jvm.retireBlockedByWebTier}
                    </b>{' '}
                    retire adayı eylemsiz (web katmanında ölçülemeyen sunucu var)
                  </>
                )}
              </div>
            </Kpi>
            <Kpi
              title="Boşta IP"
              // Bilgi, uyarı değil (kullanıcı, 2026-10-19): boşta IP sunucuyu sorunlu göstermez.
              tone={s.ips.unused ? 'info' : 'ok'}
              onClick={() => onGoFindings({ area: 'ip' })}
            >
              <Donut
                label={String(s.ips.unused)}
                sub="boşta"
                parts={
                  // 'unverified' IP (v3) BOSTA da KULLANIMDA da degildir. Sunucu ayri sayi
                  // verirse ayri dilim; vermezse "bosta degil" dilimi onu da icerdigini SOYLER.
                  sayiMi(s.ips.unverified)
                    ? [
                        {
                          value: s.ips.total - s.ips.unused - s.ips.unverified,
                          color: SEV.ok.color,
                          title: 'kullanımda'
                        },
                        { value: s.ips.unverified, color: SEV.info.color, title: 'doğrulanamadı' },
                        { value: s.ips.unused, color: SEV.info.color, title: 'boşta' }
                      ]
                    : [
                        {
                          value: s.ips.total - s.ips.unused,
                          color: SEV.ok.color,
                          title: 'boşta değil (doğrulanamayan dahil)'
                        },
                        { value: s.ips.unused, color: SEV.info.color, title: 'boşta' }
                      ]
                }
              />
              {s.ssh && s.ssh.hosts > 0 && (
                <div
                  className="mt-2 text-[11px]"
                  style={{ color: 'var(--text-secondary)' }}
                  title="sshd MaxSessions ≤ 10 olan sunucular — Ansible delegate/forks ile mux_client_request_session hatası verir"
                >
                  SSH:{' '}
                  <b style={s.ssh.near ? { color: SEV.warning.color } : undefined}>{s.ssh.near}</b>{' '}
                  sınıra yakın · <b>{s.ssh.lowMaxSessions}</b>/{s.ssh.hosts} MaxSessions ≤ 10
                </div>
              )}
            </Kpi>
          </div>

          {/* URUN BASINA KART (kullanici 2026-10-06): "o karti Nginx olarak isimlendir,
              Syntax uyumu diye bir bar olsun, bir de Nginx iceren sunuculardaki init script
              uyumunu ayri bir barda goreyim. Ayni islemi JBoss / Red Hat Apache / IBM Apache
              icin de yap."

              ORTAK SUNUCU (kullanicinin sordugu durum): RHA+JBOSS8, IHS+JBOSS7, hatta dordu
              birden ayni sunucuda olabiliyor. Sunucu TASIDIGI HER URUNUN kartinda sayilir -
              kartlar ayrik kume DEGILDIR. Alternatifi (sunucuyu tek bir "ana urune" atamak)
              uydurma olurdu: ayni sunucudaki Nginx sorunu JBoss kartina yazilinca kaybolurdu.
              Ortusme kart izgarasinin ALTINDA sayiyla soylenir ki toplamlar yanlis okunmasin.

              `productInit` gelmiyorsa (eski sunucu yaniti) eski tek "Init script uyumu" karti
              basilir - 0 uydurulmaz. */}
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
            {!s.productInit && (
              <Kpi
                title="Init script uyumu"
                tone={initUyumMetni(s.init).tone}
                onClick={() => onGoFindings({ area: 'init' })}
              >
                <div className="text-2xl font-bold tabular-nums">
                  <AkanSayi deger={s.init.compliant} />{' '}
                  <span className="text-sm font-normal" style={{ color: 'var(--text-muted)' }}>
                    / {s.init.hosts} sunucu filo çoğunluğuyla aynı
                  </span>
                </div>
                <div className="mt-2">
                  <Bar
                    value={s.init.compliant}
                    total={s.init.hosts}
                    color={SEV.ok.color}
                    restColor={
                      initUyumMetni(s.init).tone === 'ok'
                        ? undefined
                        : SEV[initUyumMetni(s.init).tone].bg
                    }
                  />
                </div>
                <div
                  className="mt-1 text-[11px]"
                  style={{ color: 'var(--text-secondary)' }}
                  title="Ölçüt Denetim › Init Script ile aynı: dosya başına en kalabalık sha çoğunluktur. OKUNAMAYAN dosya çoğunluk hesabına girmez — hepsi okunamadıysa çoğunluk hiç kurulamaz ve 'farklı' sayısı ölçüm değildir."
                >
                  {initUyumMetni(s.init).metin}
                </div>
              </Kpi>
            )}
            {URUN_KARTLARI.map((p) => {
              const jb = p === 'JBOSS';
              const w = jb ? null : s.web[p];
              const jc = jb ? s.jbossCli : null;
              const pi = s.productInit?.[p];
              // Ne web satiri ne JBoss olcumu yoksa kart BASILMAZ: bos bir kart "bu urun
              // yok" izlenimi verir, oysa tarama o urunu hic gormemis olabilir.
              if (!w && !jc && !pi) {
                return null;
              }
              const ustPay = jb ? (jc?.ok ?? 0) : (w?.syntaxOk ?? 0);
              const ustPayda = jb ? (jc?.hosts ?? 0) : (w?.hosts ?? 0);
              const ustTon: ShSeverity = jb
                ? jc
                  ? jbossCliMetni(jc).tone
                  : 'ok'
                : w
                  ? webKartTonu(w)
                  : 'ok';
              const ib = pi ? urunInitBari(pi) : null;
              const kartTonu: ShSeverity = ustTon === 'ok' ? (ib?.tone ?? 'ok') : ustTon;
              const kapsama = jb ? s.coverage?.JBOSS : s.coverage?.[p];
              return (
                <Kpi
                  key={p}
                  title={URUN_ADI[p]}
                  tone={kartTonu}
                  onClick={() => onGoFindings(jb ? { area: 'jboss' } : { area: 'web', product: p })}
                >
                  <div
                    className="text-[10px] font-semibold uppercase tracking-wide"
                    style={{ color: 'var(--text-muted)' }}
                    title={
                      jb
                        ? "JBoss'un sözdizimi ölçümü YOKTUR: tarayıcı nginx -t / apachectl -t karşılığı bir komut koşturmuyor. Karşılığı yapılandırmanın okunabilmesidir (jboss-cli). Bir sunucu ancak TÜM nesilleri (JBoss7 ve JBoss8) okunduğunda sayılır."
                        : 'nginx -t / apachectl -t sonucu. Erişimden düşen komut OK da FAIL da değildir: ölçülemedi.'
                    }
                  >
                    {jb ? 'Yapılandırma okundu (CLI)' : 'Sözdizimi uyumu'}
                  </div>
                  <div className="text-2xl font-bold tabular-nums">
                    {ustPay}{' '}
                    <span className="text-sm font-normal" style={{ color: 'var(--text-muted)' }}>
                      / {ustPayda} sunucu
                    </span>
                  </div>
                  <div className="mt-1">
                    <Bar
                      value={ustPay}
                      total={ustPayda}
                      color={SEV.ok.color}
                      restColor={ustTon === 'ok' ? undefined : SEV[ustTon].bg}
                    />
                  </div>
                  <div className="mt-1 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                    {jb && jc ? (
                      jbossCliMetni(jc).metin
                    ) : w ? (
                      <>
                        <span
                          style={
                            w.syntaxFail ? { color: SEV.danger.color, fontWeight: 600 } : undefined
                          }
                        >
                          {w.syntaxFail} hatalı
                        </span>{' '}
                        {webSyntaxOlculemedi(w) != null && (
                          <span
                            style={{ color: SEV.warning.color, fontWeight: 600 }}
                            title="nginx/apachectl -t bir dosyaya erişemediği için düştü (yetki ya da eksik dosya): sözdizimi DOĞRULANAMADI. 'Hatalı' değil, 'OK' da değil — ölçülemedi. Bulgular: SYNTAX_UNVERIFIED / SYNTAX_UNKNOWN."
                          >
                            · {webSyntaxOlculemedi(w)} sözdizimi ölçülemedi{' '}
                          </span>
                        )}
                        · {w.notRunning} çalışmıyor
                        {sayiMi(w.notRunningUnmeasured) && (
                          <span
                            style={
                              w.notRunningUnmeasured ? { color: SEV.warning.color } : undefined
                            }
                            title={olculemeyenAciklama('web', sema)}
                          >
                            {' '}
                            · {w.notRunningUnmeasured} durumu ölçülemedi
                          </span>
                        )}{' '}
                        · {w.vhosts} vhost, {w.idleVhosts} yüksüz
                      </>
                    ) : null}
                  </div>

                  {ib && (
                    <div
                      className="mt-3 pt-3"
                      style={{ borderTop: '1px solid var(--border-subtle)' }}
                    >
                      <div
                        className="text-[10px] font-semibold uppercase tracking-wide"
                        style={{ color: 'var(--text-muted)' }}
                        title={`Ölçüt ${pi?.olcutDosyasi || 'start.sh'}: dosya başına en kalabalık sha çoğunluktur. Ölçüt /vhosting ağacındadır, yani yalnızca JBoss kurulumu olan sunucuda bulunur — bu üründe ölçüt dosyası olmayan sunucu "uyumsuz" DEĞİL "ölçülemedi"dir ve paydaya girmez. OKUNAMAYAN dosya çoğunluk hesabına girmez.`}
                      >
                        Init script uyumu{' '}
                        <span style={{ textTransform: 'none', fontWeight: 400 }}>
                          ({URUN_ADI[p]} olan sunucularda)
                        </span>
                      </div>
                      <div className="text-lg font-bold tabular-nums">
                        {ib.pay}{' '}
                        <span
                          className="text-xs font-normal"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          / {ib.payda} sunucu çoğunlukla aynı
                        </span>
                      </div>
                      <div className="mt-1">
                        <Bar
                          value={ib.pay}
                          total={ib.payda}
                          color={SEV.ok.color}
                          restColor={ib.tone === 'ok' ? undefined : SEV[ib.tone].bg}
                        />
                      </div>
                      <div className="mt-1 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                        {ib.metin}
                      </div>
                    </div>
                  )}

                  {kapsama && (
                    <div
                      className="mt-2 text-[11px]"
                      style={{
                        color:
                          kapsama.inventory > kapsama.scanned
                            ? 'var(--status-warning)'
                            : 'var(--text-muted)'
                      }}
                      title="Envanter (dbo.Inventory) bu ürünü kaç sunucuda gösteriyor, tarama kaçında görebildi. Fark, ürünün yok olduğu anlamına gelmez - tarama yetki ya da yol farkı yüzünden görememiş olabilir."
                    >
                      Envanter: {nf(kapsama.inventory)} sunucu · tarama {nf(kapsama.scanned)}{' '}
                      tanesinde gördü
                      {kapsama.inventory > kapsama.scanned
                        ? ` · ${nf(kapsama.inventory - kapsama.scanned)} eksik`
                        : ''}
                      {kapsama.scannedNotInInventory
                        ? ` · envanterde olmayan ${nf(kapsama.scannedNotInInventory)}`
                        : ''}
                    </div>
                  )}
                </Kpi>
              );
            })}
          </div>

          {/* KARTLAR AYRIK KUME DEGIL. Bu satir olmazsa kart paydalarinin toplami filo
              sayisini asar ve ekran "sayilar sisik" gibi okunur. */}
          {!!s.productOverlap && s.productOverlap.multi > 0 && (
            <div
              className="rounded-lg border px-3 py-2 text-[11px]"
              style={{
                borderColor: 'var(--border-subtle)',
                background: 'var(--bg-surface)',
                color: 'var(--text-secondary)'
              }}
            >
              <b>{nf(s.productOverlap.multi)}</b> sunucu birden fazla ürün taşıyor; o sunucular
              taşıdıkları <b>her</b> ürünün kartında sayılır — kartlar ayrık küme değildir ve
              paydaların toplamı filo sayısından büyüktür. Init script tek bir dosya kümesidir: aynı
              sunucunun uyumu, taşıdığı her ürünün barına aynı şekilde yansır.
              {s.productOverlap.combos.length > 0 && (
                <>
                  {' '}
                  En sık birliktelikler:{' '}
                  {s.productOverlap.combos
                    .map(
                      (c) =>
                        `${c.combo
                          .split('+')
                          .map((x) => URUN_ADI[x as UrunKarti] || x)
                          .join(' + ')} (${nf(c.hosts)})`
                    )
                    .join(' · ')}
                  .
                </>
              )}
            </div>
          )}

          {s.byEnv && Object.keys(s.byEnv).length > 0 && (
            <div
              className="rounded-xl border p-4"
              style={{ borderColor: 'var(--border-subtle)', background: 'var(--bg-surface)' }}
            >
              <h3
                className="text-[11px] font-semibold uppercase tracking-wide mb-2"
                style={{ color: 'var(--text-muted)' }}
              >
                Ortam kırılımı
              </h3>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="text-left" style={{ color: 'var(--text-muted)' }}>
                      <th className="px-2 py-1">Ortam</th>
                      <th className="px-2 py-1 text-right">Sunucu</th>
                      <th className="px-2 py-1 text-right">Kritik</th>
                      <th className="px-2 py-1 text-right">Uyarı</th>
                      <th className="px-2 py-1 text-right">JVM</th>
                      <th className="px-2 py-1 text-right">Çalışan</th>
                      <th
                        className="px-2 py-1 text-right"
                        title={`Çalışma durumu ölçülemeyen JVM (${olcumSebebi(sema)}) — kapalı sayılmadı`}
                      >
                        Ölçülemeyen
                      </th>
                      <th className="px-2 py-1 text-right">auto-start kapalı</th>
                      <th className="px-2 py-1 text-right">Reboot riski</th>
                      <th className="px-2 py-1 text-right">Init farkı</th>
                      <th className="px-2 py-1">Sözdizimi hatası</th>
                    </tr>
                  </thead>
                  <tbody>
                    {Object.entries(s.byEnv).map(([g, e]) => (
                      <tr
                        key={g}
                        className="border-t cursor-pointer hover:bg-[var(--bg-elevated)]"
                        style={{ borderColor: 'var(--border-subtle)' }}
                        onClick={() => onGoFindings({ envGroup: g })}
                        title="Bu ortamın bulgularını aç"
                      >
                        <td className="px-2 py-1 font-semibold">{g}</td>
                        <td className="px-2 py-1 text-right tabular-nums">{nf(e.hosts)}</td>
                        <td
                          className="px-2 py-1 text-right tabular-nums"
                          style={{ color: e.danger ? SEV.danger.color : undefined }}
                        >
                          {nf(e.danger)}
                        </td>
                        <td
                          className="px-2 py-1 text-right tabular-nums"
                          style={{ color: e.warning ? SEV.warning.color : undefined }}
                        >
                          {nf(e.warning)}
                        </td>
                        <td className="px-2 py-1 text-right tabular-nums">{nf(e.jvms)}</td>
                        <td className="px-2 py-1 text-right tabular-nums">{nf(e.jvmRunning)}</td>
                        <td
                          className="px-2 py-1 text-right tabular-nums"
                          style={e.jvmUnmeasured ? { color: SEV.warning.color } : undefined}
                        >
                          {nf(e.jvmUnmeasured)}
                        </td>
                        <td className="px-2 py-1 text-right tabular-nums">{nf(e.autoOff)}</td>
                        <td
                          className="px-2 py-1 text-right tabular-nums"
                          style={{ color: e.rebootRisk ? SEV.danger.color : undefined }}
                        >
                          {nf(e.rebootRisk)}
                        </td>
                        <td className="px-2 py-1 text-right tabular-nums">{nf(e.initDiff)}</td>
                        <td
                          className="px-2 py-1 text-[11px]"
                          style={{ color: 'var(--text-secondary)' }}
                        >
                          {(['RHA', 'IHS', 'NGINX'] as const).map((p) =>
                            e.web?.[p]?.syntaxFail ? (
                              <span key={p} className="mr-2">
                                {p}:{' '}
                                <b style={{ color: SEV.danger.color }}>{e.web[p].syntaxFail}</b>
                              </span>
                            ) : null
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}

      {cls === 'ozel' && (
        <div
          className="rounded-xl border px-4 py-2.5 text-[12px]"
          style={{
            borderColor: 'var(--border)',
            background: 'var(--bg-elevated)',
            color: 'var(--text-secondary)'
          }}
        >
          …EVM* ve …PRV* sunucuları <b>genel envanterden ayrı</b> tutulur: yukarıdaki özet ve ortam
          kırılımı bunları saymaz. Taranırlar, bulguları ve “şimdi tara / düzelt” işlemleri çalışır.
        </div>
      )}

      {/* ── Sunucu listesi ── */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative">
          <MagnifyingGlassIcon
            className="w-4 h-4 absolute left-2.5 top-1/2 -translate-y-1/2"
            style={{ color: 'var(--text-muted)' }}
          />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="sunucu ya da bulgu ara"
            aria-label="ön süzgeç: sunucu ya da bulgu"
            className="pl-8 pr-2.5 py-1.5 text-xs border rounded-lg w-64"
            style={{
              borderColor: 'var(--border)',
              background: 'var(--bg-surface)',
              color: 'var(--text-primary)'
            }}
          />
        </div>
        <div className="flex gap-1 rounded-lg p-0.5" style={{ background: 'var(--bg-elevated)' }}>
          {(['all', 'danger', 'warning', 'info', 'ok'] as const).map((k) => (
            <button
              key={k}
              onClick={() => setSev(k)}
              className="px-2.5 py-1 text-[11px] font-medium rounded-md"
              style={{
                background: sev === k ? 'var(--bg-surface)' : 'transparent',
                color: sev === k ? 'var(--text-primary)' : 'var(--text-muted)'
              }}
            >
              {k === 'all' ? 'tümü' : SEV[k].label}
              {s ? ` · ${k === 'all' ? s.hosts.total : s.hosts[k]}` : ''}
            </button>
          ))}
        </div>
        <select
          value={product}
          onChange={(e) => setProduct(e.target.value)}
          aria-label="ürün"
          className="text-xs border rounded-lg px-2 py-1.5"
          style={{
            borderColor: 'var(--border)',
            background: 'var(--bg-surface)',
            color: 'var(--text-primary)'
          }}
        >
          <option value="all">tüm ürünler</option>
          {products.map((p) => (
            <option key={p} value={p}>
              {p}
            </option>
          ))}
        </select>
        <div className="flex gap-1 rounded-lg p-0.5" style={{ background: 'var(--bg-elevated)' }}>
          {(
            [
              { id: 'genel', label: 'Genel envanter' },
              { id: 'ozel', label: '…EVM / …PRV' }
            ] as const
          ).map((c) => (
            <button
              key={c.id}
              onClick={() => setCls(c.id)}
              className="px-2.5 py-1 text-[11px] font-medium rounded-md"
              style={{
                background: cls === c.id ? 'var(--bg-surface)' : 'transparent',
                color: cls === c.id ? 'var(--text-primary)' : 'var(--text-muted)'
              }}
              title={
                c.id === 'ozel'
                  ? 'Genel envanterden ayrı tutulur: özet ve ortam kırılımı bu sunucuları saymaz'
                  : 'Özet ve ortam kırılımı bu sunuculardan hesaplanır'
              }
            >
              {c.label} · {nf(clsCounts[c.id])}
            </button>
          ))}
        </div>
        <span
          className="text-xs tabular-nums"
          style={{ color: 'var(--text-muted)' }}
          title="Tablonun sütun süzgeçleri ve araması da uygulanmış hâli; Listedekileri tara bunları tarar"
        >
          {nf(listedekiler.length)} / {nf(cls === 'ozel' ? clsCounts.ozel : clsCounts.genel)} sunucu
        </span>
        <div className="ml-auto flex items-center gap-2">
          <IsDugmesi
            disabled={
              busy != null ||
              listedekiler.length === 0 ||
              limitAsildi(taraLimiti, listedekiler.length)
            }
            anahtar={taraIsi(listedekiler.map((h) => h.host)).anahtar}
            onBaslat={() => scanNow(listedekiler.map((h) => h.host))}
            ikon={<BoltIcon className="w-3.5 h-3.5" />}
            className={SM_BTN}
            style={smBtn(true)}
            title={`Listedeki sunucuları şimdi tara (tek seferde en fazla ${taraLimiti.enCok ?? '…'}; Admin Kurallar & Limitler'den değiştirir)`}
          >
            Listedekileri tara
          </IsDugmesi>
          <LimitNotu limit={taraLimiti} sayi={listedekiler.length} />
        </div>
      </div>

      {/* SUTUN SUZGECLI LISTE (2026-11-07): ustteki arama / onem / urun / sinif on suzgectir; kolon
          dropdown'lari, siralama, sayfa (cizim siniri), kayitli gorunumler ve CSV tabloda. Satira tiklayinca
          sunucu paneli; "Ayrinti" eski ayrinti penceresini acar. */}
      <div style={{ containerType: 'inline-size' }}>
        <EarTablo<ShHostRowV3>
          kimlik="server-hub-sunucular"
          kolonlar={kolonlar}
          satirlar={rows}
          satirAnahtari={(h) => h.host}
          satirEtiketi={(h) => h.host}
          onSuzuldu={setListedekiler}
          gorunumler={SUNUCU_GORUNUMLERI}
          ortak={ortakSunucu}
          yerelCsv={`server_hub_${new Date().toISOString().slice(0, 10)}`}
          csvAdi="server_hub_secili"
          araEtiketi="tabloda ara (sunucu, ürün, bulgu)"
          bosMetin={
            data.hosts.length
              ? 'Süzgeçle eşleşen sunucu yok.'
              : 'Henüz tarama verisi yok: server_hub_scan job’ı bir kez koşunca burası dolar.'
          }
          acilir={(h) => (
            <PanelAcildi onAcildi={() => setPanelAcildi(true)}>
              <div className="sticky left-3 py-3" style={{ width: 'calc(100cqw - 1.5rem)' }}>
                <SunucuPaneli
                  host={h.host}
                  retire={retire}
                  retireHata={retireHata}
                  onEtiketDegisti={() => retireYukle(false)}
                  onTara={setTaraIstegi}
                />
              </div>
            </PanelAcildi>
          )}
        />
      </div>

      {openHost && (
        <HostModal
          host={openHost}
          onClose={() => setOpenHost(null)}
          onScan={() => scanNow([openHost])}
          trackJob={trackJob}
          reload={() => load(true)}
        />
      )}
    </div>
  );
}

function HostModal({
  host,
  onClose,
  onScan,
  trackJob,
  reload
}: Readonly<{
  host: string;
  onClose: () => void;
  onScan: () => Promise<void>;
  trackJob: (
    title: string,
    r: { jobId: number | null; awxServerId: number },
    onDone?: (status: string, result: unknown) => void
  ) => void;
  reload: () => void;
}>) {
  const { onayla, onayPenceresi } = useOnay();
  // v3 alanlari (runningKnown, runningSrc) yerel tipte ve istege bagli; API tipi aynen atanir.
  // HIZ (2026-11-14, B3): ayni sunucu penceresi yeniden acilinca son ayrinti HEMEN gorunur (modul duzeyi
  // onbellek); her acilista arkada tazelenir (sunucu onbellegi sicakken ucuz).
  const [d, setD] = useState<ShHostDetailV3 | null>(() =>
    shOnbellek.oku<ShHostDetailV3>(`host:${host}`)
  );
  const [err, setErr] = useState('');
  // Onbellekteki ayrinti gosterilirken arka plan tazelemesi duserse sessiz kalinmaz (inceleme 2026-11-14).
  const [tazeHata, setTazeHata] = useState('');
  // "Ozet" (2026-11-07) Bulgular'daki sunucu panelinin aynisidir: tek kaynak, iki giris.
  const [tab, setTab] = useState<'ozet' | 'findings' | 'jvm' | 'web' | 'init' | 'ip'>('ozet');
  // HIZ (2026-11-14, B1): Ozet sekmesi yalniz BU sunucunun etiketlerini indirir.
  const { retire, retireHata, retireYukle } = useRetireEtiketleri(tab === 'ozet', host);
  const [fix, setFix] = useState<{
    f: ShFinding;
    phase: 'ask' | 'planning' | 'planned' | 'applying';
    plan?: string;
    jobId?: number;
    reload: boolean;
  } | null>(null);
  // Duzelt katmani: ESC arka plan tiklamasiyla AYNI kurala uyar (plan / uygulama surerken
  // kapatmaz) ve yalniz katmani kapatir; alttaki sunucu penceresi acik kalir.
  useEscIleKapat(!!fix, () => {
    if (fix && (fix.phase === 'ask' || fix.phase === 'planned')) {
      setFix(null);
    }
  });
  // DOMAIN KAPALIYKEN HOST XML ile auto-start KAPAT (2026-11-15; XmlAutoStartKapat.tsx): JVM satiri (1 JVM) ya da
  // JBOSS_DOMAIN_DOWN bulgusu (domain'in durmus + auto-start acik JVM'leri). Once plan, sonra onay.
  const [xmlKapat, setXmlKapat] = useState<{ gen: number; jvms: string[] } | null>(null);
  const xmlBitti = () => {
    reload();
    serverHubApi
      .host(host, true)
      .then((x) => {
        if (x.ok) {
          setD(x.host);
          shOnbellek.yaz(`host:${host}`, x.host);
        }
      })
      .catch(() => {});
  };

  // SATIR BAZINDA AUTO-START (kullanici, 2026-10-01): "satir satir hangi jvm'lerde auto
  // start kapaliysa onun saginda bir buton olsun ben tikladigimda acilsin veya ben
  // tikladigimda kapansin. Toplu islem sakin olmasin cok tehlikeli."
  //
  // ONAY TARAYICIDA: tek satir icin ayri bir plan turu, kullaniciyi her JVM'de iki tiklamaya
  // zorlardi. Yine de sessiz DEGIL - ne yapilacagi ve hangi sunucuda oldugu aciklanir.
  //
  // IS SURERKEN MESGUL (2026-11-14): dugme is TERMINAL olana kadar kapali kalir ve "#is · kosuyor" yazar
  // (autoStartIsi.ts; ayni JVM icin ikinci is acilamaz, pencere kapanip acilsa da). Bitince betigin sonuc
  // satiri (OK / SKIP / FAIL + mesaj) gosterilir; OK/SKIP'te CLI ile DOGRULANAN deger satira hemen yazilir
  // (tarama beklenmez; sunucu da /host'ta ayni degeri tasir). Liste (overview) YENIDEN OKUNMAZ: is
  // Server_Hub tablolarina yazmaz, tam filo okumasi yalniz bekletirdi.
  const { addJob } = useJobTracker();
  const asIsleri = useAutoStartIsleri();
  // OLCULEMEYEN JVM (v3, kural 7): dugme admine ACIK kalir; onay metni "calisma durumu
  // olculemedi" uyarisini tasir (bkz. autoStartOnayMetni).
  const jvmAutoStart = async (j: ShJvmV3) => {
    const ac = j.autoStart !== 'true';
    if (asIsleri.has(autoStartAnahtari(host, j.gen, j.name))) {
      return;
    }
    if (
      !(await onayla({
        baslik: 'Auto-start',
        metin: autoStartOnayMetni(host, j, ac, d?.schemaUnknown === true),
        onayMetni: ac ? 'Auto-start aç' : 'Auto-start kapat'
      }))
    ) {
      return;
    }
    await autoStartBaslat({ host, gen: j.gen, jvm: j.name, ac, addJob });
  };
  // BITIS HER ACIK PENCEREYE (inceleme 2026-11-14): eskiden sonuc, isi BASLATAN pencere ornegine bagliydi;
  // pencere kapanip yeniden acilinca yeni ornek bitisi hic gormuyor, satir eski degere donuyordu. Simdi
  // bu sunucuyu gosteren pencere (hangi ekrandan baslatilmis olursa olsun) bitisi dinler.
  useEffect(
    () =>
      autoStartBittiDinle((e: AutoStartBitisi) => {
        if (e.host !== host) {
          return;
        }
        const son = e.sonuc;
        if (son.deger) {
          const deger = son.deger;
          const at = new Date().toISOString();
          setD((cur) =>
            cur
              ? {
                  ...cur,
                  jvms: cur.jvms.map((x) =>
                    x.gen === e.gen && x.name === e.jvm
                      ? {
                          ...x,
                          autoStart: deger,
                          autoStartTarama:
                            x.autoStartTarama ?? (x.autoStart === deger ? undefined : x.autoStart),
                          autoStartDogrulama: { jobId: son.jobId ?? 0, at }
                        }
                      : x
                  )
                }
              : cur
          );
        }
        // Sunucu ayni dogrulanmis degeri /host'ta (JVM + bulgular) tasir. Taze filo okumasi GEREKMEZ.
        serverHubApi
          .host(host)
          .then((x) => {
            if (x.ok) {
              setD(x.host);
              setTazeHata('');
              shOnbellek.yaz(`host:${host}`, x.host);
            }
          })
          .catch(() => {});
      }),
    [host]
  );
  const asSonuclari = useAutoStartSonuclari();

  useEffect(() => {
    let alive = true;
    const onceki = shOnbellek.oku<ShHostDetailV3>(`host:${host}`);
    const dustu = (m: string) => {
      if (!alive) {
        return;
      }
      if (onceki) {
        setTazeHata(m);
      } else {
        setErr(m);
      }
    };
    serverHubApi
      .host(host)
      .then((r) => {
        if (!alive) {
          return;
        }
        if (r.ok) {
          setD(r.host);
          setTazeHata('');
          shOnbellek.yaz(`host:${host}`, r.host);
        } else {
          dustu(r.message || 'Sunucu verisi alınamadı.');
        }
      })
      .catch((e) => dustu(e instanceof Error ? e.message : String(e)));
    return () => {
      alive = false;
    };
  }, [host]);

  const runFix = async (confirmed: boolean) => {
    if (!fix) {
      return;
    }
    setFix({ ...fix, phase: confirmed ? 'applying' : 'planning' });
    try {
      const r = await serverHubApi.fix({
        host,
        code: fix.f.code,
        fix: fix.f.fix!,
        confirmed,
        reload: fix.reload
      });
      if (!r.ok) {
        toast.error(r.message || 'İş başlatılamadı.');
        setFix({ ...fix, phase: 'ask' });
        return;
      }
      trackJob(
        `Server Hub: ${confirmed ? 'düzelt' : 'plan'} ${fix.f.fix!.action} @ ${host}`,
        r,
        (status, result) => {
          const line = (result as { line?: string } | null)?.line || '';
          const msg = line.split('\t').slice(2).join(' — ') || status;
          if (confirmed) {
            if (status === 'successful') {
              toast.success(`Uygulandı: ${msg}`);
              setFix(null);
              reload();
              serverHubApi
                .host(host, true)
                .then((x) => x.ok && setD(x.host))
                .catch(() => {});
            } else {
              toast.error(`Düzeltme başarısız: ${msg}`);
              setFix((cur) => (cur ? { ...cur, phase: 'planned', plan: msg } : cur));
            }
          } else {
            setFix((cur) =>
              cur ? { ...cur, phase: 'planned', plan: msg, jobId: r.jobId ?? undefined } : cur
            );
          }
        }
      );
      toast.success(
        `${confirmed ? 'Düzeltme' : 'Plan'} işi başladı (#${r.jobId}). Sonuç bu pencerede görünecek.`
      );
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : String(e));
      setFix({ ...fix, phase: 'ask' });
    }
  };

  const tabs = [
    { id: 'ozet', label: 'Özet' },
    { id: 'findings', label: `Bulgular${d ? ` · ${d.findings.length}` : ''}` },
    { id: 'jvm', label: d ? `JVM · ${jvmSayisiMetni(d.jvms).replace(/ JVM/, '')}` : 'JVM' },
    { id: 'web', label: `Web / vhost${d ? ` · ${d.vhosts.length}` : ''}` },
    { id: 'init', label: `Init${d ? ` · ${d.init.length}` : ''}` },
    { id: 'ip', label: `IP${d ? ` · ${d.ips.length}` : ''}` }
  ] as const;

  return (
    <Modal
      open
      onClose={onClose}
      title={host}
      subtitle={
        d
          ? `${d.products.join(' · ') || 'ürün yok'} · son tarama ${d.scanDate ? fmtDate(d.scanDate) : '—'}${d.cpuS == null ? '' : ` · tarama ${d.cpuS.toFixed(1)} sn CPU`}${tarayiciKimligi(d)}`
          : undefined
      }
      icon={ServerStackIcon}
      size="xl"
      footer={
        <div className="flex items-center gap-2 w-full">
          <IsDugmesi
            anahtar={taraIsi([host]).anahtar}
            onBaslat={onScan}
            ikon={<BoltIcon className="w-3.5 h-3.5" />}
            className={SM_BTN}
            style={smBtn()}
          >
            Şimdi tara
          </IsDugmesi>
          <span className="ml-auto" />
          <button onClick={onClose} className={SM_BTN} style={smBtn()}>
            Kapat
          </button>
        </div>
      }
    >
      {onayPenceresi}
      {err && (
        <div
          className="text-sm px-3 py-2 rounded-xl border"
          style={{
            color: 'var(--status-danger)',
            background: 'var(--status-danger-bg)',
            borderColor: 'var(--status-danger)'
          }}
        >
          {err}
        </div>
      )}
      {!d && !err && <LoadingLogo compact />}
      {d && tazeHata && (
        <div
          className="text-xs px-3 py-1.5 rounded-xl border"
          style={{ color: 'var(--status-warning)', borderColor: 'var(--status-warning)' }}
          role="status"
          data-testid="ayrinti-tazelenemedi"
        >
          Ayrıntı tazelenemedi — gösterilen veri bu sekmede daha önce okunmuş hâli ({tazeHata}).
        </div>
      )}
      {d && (
        <div className="space-y-3">
          {/* C3: bu sunucuda sema okunamadi - eylem yok; durum hucreleri sebebi soyler. */}
          <SemaBandi su={d.schemaUnknown} />
          <div
            className="flex gap-1 rounded-lg p-0.5 w-fit"
            style={{ background: 'var(--bg-elevated)' }}
          >
            {tabs.map((t) => (
              <button
                key={t.id}
                onClick={() => setTab(t.id)}
                aria-pressed={tab === t.id}
                className="relative isolate px-3 py-1.5 text-xs font-medium rounded-md"
                style={{ color: tab === t.id ? 'var(--text-primary)' : 'var(--text-muted)' }}
              >
                {tab === t.id && <SekmeIsareti grup="server-hub-sunucu" tur="hap" />}
                {t.label}
              </button>
            ))}
          </div>

          {tab === 'ozet' && (
            <SunucuPaneli
              host={host}
              detay={d}
              retire={retire}
              retireHata={retireHata}
              onEtiketDegisti={() => void retireYukle(true)}
              onTara={onScan}
            />
          )}
          {tab === 'findings' &&
            (d.findings.length === 0 ? (
              <div
                className="rounded-xl border px-4 py-3 text-sm"
                style={{
                  borderColor: SEV.ok.color,
                  background: SEV.ok.bg,
                  color: 'var(--text-secondary)'
                }}
              >
                <b style={{ color: SEV.ok.color }}>Sorun yok.</b> Reboot için engel görünmüyor.
              </div>
            ) : (
              <ul className="space-y-1.5">
                {d.findings.map((f, i) => {
                  const t = SEV[f.severity];
                  const I = t.icon;
                  return (
                    <li
                      key={i}
                      className="flex items-start gap-2.5 rounded-xl border px-3 py-2"
                      style={{
                        borderColor: 'var(--border-subtle)',
                        background: 'var(--bg-surface)',
                        boxShadow: `inset 3px 0 0 ${t.color}`
                      }}
                    >
                      <I className="w-4 h-4 shrink-0 mt-0.5" style={{ color: t.color }} />
                      <div className="min-w-0 flex-1">
                        <div className="text-[13px]" style={{ color: 'var(--text-primary)' }}>
                          {f.text}
                        </div>
                        <div className="text-[10px] mt-0.5" style={{ color: 'var(--text-muted)' }}>
                          {AREA[f.area] || f.area} · {kodEtiketi(f.code)}
                          {f.defaultSeverity ? ' · ' : ''}
                          <SeviyeDegistiIsareti
                            d={f.defaultSeverity}
                            ortam={f.ortamTavani}
                            prod={f.prodSeverity}
                          />
                          <ElleKontrolIsareti f={f} />
                        </div>
                        <LogKanit f={f} />
                        <AtfedilemeyenTrafik f={f} />
                        <SunucuRetireKanit f={f} />
                      </div>
                      {f.fix && (
                        <button
                          onClick={() => setFix({ f, phase: 'ask', reload: false })}
                          className={SM_BTN}
                          style={smBtn(true)}
                          title={`Düzelt: ${f.fix.action}`}
                        >
                          <WrenchScrewdriverIcon className="w-3.5 h-3.5" /> Düzelt
                        </button>
                      )}
                      {f.code === 'JBOSS_DOMAIN_DOWN' &&
                        !xmlKapatSunucuEngeli(d) &&
                        (() => {
                          const ad = xmlKapatAdaylari(d.jvms, f.gen);
                          if (!ad.length) {
                            return null;
                          }
                          return (
                            <button
                              onClick={() => setXmlKapat({ gen: Number(f.gen), jvms: ad })}
                              className={SM_BTN}
                              style={{
                                ...smBtn(),
                                whiteSpace: 'normal',
                                height: 'auto',
                                paddingTop: 4,
                                paddingBottom: 4
                              }}
                              data-testid="xml-kapat-domain"
                              title={`Domain kapalı: ${ad.join(', ')} — auto-start host XML'de false yapılır (önce plan)`}
                            >
                              <WrenchScrewdriverIcon className="w-3.5 h-3.5 shrink-0" /> Bu
                              domain&apos;deki auto-start&apos;ı açık {ad.length} durmuş JVM&apos;in
                              auto-start&apos;ını kapat (host XML)
                            </button>
                          );
                        })()}
                    </li>
                  );
                })}
              </ul>
            ))}

          {tab === 'jvm' && (
            <div
              className="overflow-auto rounded-lg border"
              style={{ borderColor: 'var(--border-subtle)' }}
            >
              <table className="w-full text-xs border-collapse">
                <thead style={{ background: 'var(--bg-elevated)' }}>
                  <tr>
                    {[
                      'Nesil',
                      'JVM',
                      'Grup',
                      'Durum',
                      'Auto-start',
                      'server-state',
                      'Portlar',
                      'Web katmanı',
                      '24 sa',
                      '7 gün'
                    ].map((h) => (
                      <th
                        key={h}
                        className="px-2.5 py-1.5 text-left text-[11px] font-semibold"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {d.jvms.length === 0 ? (
                    <TableEmptyRow colSpan={10} title="Bu sunucuda JBoss JVM tanımı yok." />
                  ) : (
                    d.jvms.map((j) => (
                      <tr
                        key={j.gen + j.name}
                        className="border-t"
                        style={{ borderColor: 'var(--border-subtle)' }}
                      >
                        <td className="px-2.5 py-1.5" data-testid="jvm-nesil">
                          {jvmNesilEtiketi(j)}
                        </td>
                        <td className="px-2.5 py-1.5 font-mono font-semibold">{j.name}</td>
                        <td className="px-2.5 py-1.5" style={{ color: 'var(--text-muted)' }}>
                          {j.group || '—'}
                        </td>
                        <td className="px-2.5 py-1.5">
                          {/* OLCULEMEDI != KAPALI (v3): hidepid'li sunucuda gorunmeyen JVM
                              "kapali" yazilmaz (runningKnown=false). Sema okunamadiysa (C3)
                              sebep hidepid DEGIL sema: ayrintinin schemaUnknown'u verilir. */}
                          <span
                            style={{
                              color: jvmDurumu(j, d.schemaUnknown === true).renk,
                              fontWeight: 600
                            }}
                            title={
                              [
                                jvmDurumu(j, d.schemaUnknown === true).aciklama,
                                j.runningSrc ? `kaynak: ${j.runningSrc}` : ''
                              ]
                                .filter(Boolean)
                                .join(' · ') || undefined
                            }
                          >
                            {jvmDurumu(j, d.schemaUnknown === true).metin}
                          </span>
                        </td>
                        <td className="px-2.5 py-1.5">
                          <span
                            style={{
                              color:
                                j.autoStart === 'true'
                                  ? SEV.ok.color
                                  : j.autoStart === 'false'
                                    ? SEV.warning.color
                                    : 'var(--status-neutral)',
                              fontWeight: 600
                            }}
                            title={
                              j.autoStartDogrulama
                                ? `İş #${j.autoStartDogrulama.jobId} ile CLI'dan doğrulandı (${fmtDate(j.autoStartDogrulama.at)}); son tarama ${j.autoStartTarama === 'true' ? 'açık' : j.autoStartTarama === 'false' ? 'kapalı' : 'aynı değeri'} gösteriyor — bir sonraki taramada güncellenir.`
                                : undefined
                            }
                          >
                            {j.autoStart === 'true'
                              ? 'açık'
                              : j.autoStart === 'false'
                                ? 'kapalı'
                                : '?'}
                          </span>
                          {j.autoStartDogrulama && (
                            <span
                              className="ml-1 text-[10px]"
                              style={{ color: 'var(--text-muted)' }}
                              data-testid="autostart-dogrulandi"
                            >
                              ✓ iş #{j.autoStartDogrulama.jobId} · tarama bekleniyor
                            </span>
                          )}
                          {(() => {
                            // Son is BASARISIZ bittiyse sebep satirda kalir (bildirim 12 sn'de kaybolur).
                            const son = asSonuclari.get(autoStartAnahtari(host, j.gen, j.name));
                            if (
                              !son ||
                              son.tur !== 'fail' ||
                              asIsleri.has(autoStartAnahtari(host, j.gen, j.name))
                            ) {
                              return null;
                            }
                            return (
                              <span
                                className="ml-1 text-[10px]"
                                style={{ color: 'var(--status-danger)' }}
                                data-testid="autostart-basarisiz"
                                title={son.mesaj}
                              >
                                ✗ iş #{son.jobId ?? '?'} başarısız: {son.mesaj}
                              </span>
                            );
                          })()}
                          {/* TEK SATIR, TEK TIK. Toplu islem 2026-10-01'de kaldirildi:
                              yanlis bir tarama sonucu yuzlerce sunucuya yayilirdi. Tur 4: tanimsiz
                              surec (UNAVAILABLE), sema okunamadi ya da bayat sunucuda dugme YOK
                              (sunucu 400 doner); sebep yazilir. */}
                          {asIsleri.get(autoStartAnahtari(host, j.gen, j.name)) ? (
                            <span
                              className="ml-2 px-1.5 py-0.5 text-[10px] border rounded"
                              style={{ borderColor: 'var(--border)', color: 'var(--text-muted)' }}
                              role="status"
                              title="Auto-start işi sürüyor; bitene kadar bu JVM için yeni iş açılmaz. Sonuç burada ve bildirimde görünür."
                            >
                              {isMetni(asIsleri.get(autoStartAnahtari(host, j.gen, j.name))!)}
                            </span>
                          ) : autoStartDugmesi(j, d).goster &&
                            j.autoStart === 'true' &&
                            kapatEngeli(j) ? (
                            <span
                              className="ml-2 text-[10px]"
                              style={{ color: 'var(--text-muted)' }}
                              title={kapatEngeli(j)}
                            >
                              çalışıyor — kapatılamaz
                            </span>
                          ) : autoStartDugmesi(j, d).goster ? (
                            <button
                              onClick={() => jvmAutoStart(j)}
                              className="ml-2 px-1.5 py-0.5 text-[10px] border rounded disabled:opacity-50"
                              style={{ borderColor: 'var(--border)' }}
                              title={
                                (j.autoStart === 'true'
                                  ? `${j.name} için auto-start'ı KAPAT (yalnız bu JVM)`
                                  : j.autoStart === 'false'
                                    ? `${j.name} için auto-start'ı AÇ (yalnız bu JVM)`
                                    : `${j.name} için auto-start ölçülemedi — AÇ'a basarsanız açıkça açılır`) +
                                (jvmCalismaBilinir(j) ? '' : ' · çalışma durumu ölçülemedi')
                              }
                            >
                              {j.autoStart === 'true' ? 'Kapat' : 'Aç'}
                            </button>
                          ) : xmlKapatilabilir(j) && !xmlKapatSunucuEngeli(d) ? (
                            // DOMAIN KAPALI (2026-11-15): CLI yolu yok; host XML ile YALNIZ kapatma (once plan).
                            <button
                              onClick={() => setXmlKapat({ gen: j.gen, jvms: [j.name] })}
                              className="ml-2 px-1.5 py-0.5 text-[10px] border rounded"
                              style={{ borderColor: 'var(--status-warning)' }}
                              title={`${j.name}: JBoss ${j.gen} domain kapalı — auto-start host XML'de false yapılır (önce plan, sonra onay)`}
                            >
                              Auto-start&apos;ı kapat (host XML)
                            </button>
                          ) : (
                            <span
                              className="ml-2 text-[10px]"
                              style={{ color: 'var(--text-muted)' }}
                              title={autoStartDugmesi(j, d).neden}
                            >
                              değiştirilemez
                            </span>
                          )}
                        </td>
                        <td
                          className="px-2.5 py-1.5"
                          style={
                            /required/.test(j.serverState)
                              ? { color: SEV.warning.color, fontWeight: 600 }
                              : undefined
                          }
                        >
                          {j.serverState}
                        </td>
                        <td className="px-2.5 py-1.5 font-mono text-[10px]">
                          {j.ports.join(', ') || '—'}
                        </td>
                        <td className="px-2.5 py-1.5 text-[10px]">
                          {j.vhosts.length ? (
                            j.vhosts.map((v) => (
                              <div
                                key={v.host + v.serverName}
                                title={`${v.product} @ ${v.host} (${j.matchKind === 'proxy' ? 'proxy hedefi' : 'ad eşleşmesi'})`}
                              >
                                {v.serverName}{' '}
                                <span style={{ color: 'var(--text-muted)' }}>@{v.host}</span>
                              </div>
                            ))
                          ) : (
                            <span style={{ color: 'var(--text-muted)' }}>eşlenemedi</span>
                          )}
                        </td>
                        {/* Esli vhost var ama sayi yok = trafik DOGRULANAMADI ("?"), "—" degil. */}
                        <td
                          className="px-2.5 py-1.5 tabular-nums text-right"
                          title={
                            j.req24h == null && j.vhosts.length
                              ? 'trafik doğrulanamadı (log okunamadı ya da web katmanı ölçülemedi)'
                              : undefined
                          }
                        >
                          {j.req24h == null && j.vhosts.length ? '?' : nf(j.req24h)}
                        </td>
                        <td
                          className="px-2.5 py-1.5 tabular-nums text-right"
                          style={
                            j.req7d === 0
                              ? { color: SEV.warning.color, fontWeight: 600 }
                              : undefined
                          }
                          title={
                            j.req7d == null && j.vhosts.length
                              ? 'trafik doğrulanamadı (log okunamadı ya da web katmanı ölçülemedi)'
                              : undefined
                          }
                        >
                          {j.req7d == null && j.vhosts.length ? '?' : nf(j.req7d)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
              {d.jboss.map((b) => (
                <div
                  key={b.gen}
                  className="px-2.5 py-1.5 text-[10px] border-t"
                  style={{ color: 'var(--text-muted)', borderColor: 'var(--border-subtle)' }}
                >
                  JBoss {b.gen} host controller "{b.hostName}": {b.hostState} · CLI {b.cli}
                  {b.note ? ` — ${b.note}` : ''}
                </div>
              ))}
            </div>
          )}

          {tab === 'web' && (
            <div className="space-y-2">
              {d.web.map((w) => (
                <div
                  key={w.product}
                  className="rounded-lg border px-3 py-2 text-xs flex items-center gap-3"
                  style={{ borderColor: 'var(--border-subtle)', background: 'var(--bg-surface)' }}
                >
                  <b>{w.product}</b>
                  {/* running_src=UNMEASURED (hidepid ya da sema okunamadi) "calismiyor" DEGIL */}
                  <span
                    style={{ color: webDurumu(w, d.schemaUnknown === true).renk }}
                    title={w.runningSrc ? `kaynak: ${w.runningSrc}` : undefined}
                  >
                    {webDurumu(w, d.schemaUnknown === true).metin}
                  </span>
                  <span
                    style={{
                      color:
                        w.syntax === 'OK'
                          ? SEV.ok.color
                          : w.syntax === 'FAIL'
                            ? SEV.danger.color
                            : 'var(--text-muted)',
                      fontWeight: 600
                    }}
                  >
                    syntax {w.syntax}
                  </span>
                  <span
                    className="truncate"
                    style={{ color: 'var(--text-muted)' }}
                    title={w.detail}
                  >
                    {w.detail}
                  </span>
                </div>
              ))}
              <div
                className="overflow-auto rounded-lg border"
                style={{ borderColor: 'var(--border-subtle)' }}
              >
                <table className="w-full text-xs border-collapse">
                  <thead style={{ background: 'var(--bg-elevated)' }}>
                    <tr>
                      {[
                        'Ürün',
                        'Listen',
                        'server_name',
                        'Proxy hedefi',
                        'JVM',
                        '24 sa',
                        '7 gün',
                        'hc 24 sa',
                        'Log'
                      ].map((h) => (
                        <th
                          key={h}
                          className="px-2.5 py-1.5 text-left text-[11px] font-semibold"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {d.vhosts.length === 0 ? (
                      <TableEmptyRow colSpan={9} title="vhost tanımı yok." />
                    ) : (
                      d.vhosts.map((v, i) => (
                        <tr
                          key={i}
                          className="border-t"
                          style={{ borderColor: 'var(--border-subtle)' }}
                        >
                          <td className="px-2.5 py-1.5">{v.product}</td>
                          <td className="px-2.5 py-1.5 font-mono text-[10px]">{v.listen}</td>
                          <td className="px-2.5 py-1.5">
                            <div
                              className="truncate max-w-[16rem]"
                              title={`${v.serverName} ${v.aliases}`}
                            >
                              {v.serverName}
                              {v.aliases ? (
                                <span style={{ color: 'var(--text-muted)' }}>
                                  {' '}
                                  +{v.aliases.split(' ').filter(Boolean).length}
                                </span>
                              ) : null}
                            </div>
                          </td>
                          <td className="px-2.5 py-1.5 font-mono text-[10px]">
                            <div className="truncate max-w-[14rem]" title={v.proxyTargets}>
                              {v.proxyTargets || '—'}
                            </div>
                            {/* C4: kesik liste rozeti truncate disinda - her zaman gorunur */}
                            <HedefKesikRozeti kesik={v.targetsTruncated} />
                            {/* EK-7.4/7.5: '~DYNAMIC' - hedef bilinmiyor ("proxy yok" DEGIL) */}
                            <DinamikProxyRozeti dinamik={v.targetsDynamic} />
                          </td>
                          <td className="px-2.5 py-1.5 text-[10px]">
                            {v.jvm || <span style={{ color: 'var(--text-muted)' }}>—</span>}
                          </td>
                          <td className="px-2.5 py-1.5 tabular-nums text-right">
                            {v.req24h == null || v.req24h < 0 ? '?' : nf(v.req24h)}
                          </td>
                          <td
                            className="px-2.5 py-1.5 tabular-nums text-right"
                            style={
                              v.req7d === 0
                                ? { color: SEV.warning.color, fontWeight: 600 }
                                : undefined
                            }
                            title={vhostTrafikAciklamasi(v) || undefined}
                          >
                            {v.req7d == null || v.req7d < 0 ? '?' : nf(v.req7d)}
                            {v.sampled ? '~' : ''}
                            <TekrarRozeti v={v} />
                          </td>
                          <td
                            className="px-2.5 py-1.5 tabular-nums text-right"
                            style={{ color: 'var(--text-muted)' }}
                          >
                            {v.hc24h == null || v.hc24h < 0 ? '?' : nf(v.hc24h)}
                          </td>
                          <td className="px-2.5 py-1.5 font-mono text-[10px]">
                            <div className="truncate max-w-[14rem]" title={v.accessLog}>
                              {v.accessLog || '—'}
                              {v.shared ? ' (paylaşımlı)' : ''}
                            </div>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
              <p className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                "~" = sayı alt sınır (log kuyruğu 7 günü kapsamadı ya da trafiğin bir kısmı bu logda
                yok). Sayılar hc.html/hc.jsp hariç; "?" = sayı yok: log ya da conf okunamadı veya
                trafik bu logdan doğrulanamadı — sebep hücrenin üzerinde. "olası HC" = birkaç
                istemciden düzenli tekrar eden GET/HEAD isteği (hc.html/hc.jsp dışında bir health
                check); "yalnız tekrar" = 7 gündür başka istek yok, retire adayı olabilir.
              </p>
            </div>
          )}

          {tab === 'init' && (
            <div
              className="overflow-auto rounded-lg border"
              style={{ borderColor: 'var(--border-subtle)' }}
            >
              <table className="w-full text-xs border-collapse">
                <thead style={{ background: 'var(--bg-elevated)' }}>
                  <tr>
                    {['Kök', 'Dosya', 'Durum'].map((h) => (
                      <th
                        key={h}
                        className="px-2.5 py-1.5 text-left text-[11px] font-semibold"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {d.init.length === 0 ? (
                    <TableEmptyRow
                      colSpan={3}
                      title="Init script dizini yok ya da referans verilmedi."
                    />
                  ) : (
                    d.init.map((i, k) => (
                      <tr
                        key={k}
                        className="border-t"
                        style={{ borderColor: 'var(--border-subtle)' }}
                      >
                        <td className="px-2.5 py-1.5 font-mono text-[10px]">{i.root}</td>
                        <td className="px-2.5 py-1.5 font-mono">{i.file}</td>
                        <td className="px-2.5 py-1.5">
                          {/* UNREADABLE (bakilamadi) "yok" DEGIL - kural 6. */}
                          <span
                            style={{ color: initDurumu(i.status).renk, fontWeight: 600 }}
                            title={
                              String(i.status).toUpperCase() === 'UNREADABLE'
                                ? 'Dosyaya bakılamadı (yetki reddi ya da okunamadı) — eksik ya da farklı sayılmadı.'
                                : undefined
                            }
                          >
                            {initDurumu(i.status).etiket}
                          </span>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}

          {tab === 'ip' && (
            <div
              className="overflow-auto rounded-lg border"
              style={{ borderColor: 'var(--border-subtle)' }}
            >
              <table className="w-full text-xs border-collapse">
                <thead style={{ background: 'var(--bg-elevated)' }}>
                  <tr>
                    {['IP', 'Arayüz', 'Kullanan', ''].map((h, i) => (
                      <th
                        key={h + i}
                        className="px-2.5 py-1.5 text-left text-[11px] font-semibold"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {d.ips.length === 0 ? (
                    <TableEmptyRow colSpan={4} title="IP bilgisi yok." />
                  ) : (
                    d.ips.map((ip) => (
                      <tr
                        key={ip.ip}
                        className="border-t"
                        style={{ borderColor: 'var(--border-subtle)' }}
                      >
                        <td className="px-2.5 py-1.5 font-mono">{ip.ip}</td>
                        <td className="px-2.5 py-1.5">{ip.iface}</td>
                        <td className="px-2.5 py-1.5">
                          {/* 'unverified' (v3): kullanim DOGRULANAMADI - bosta sayilmaz, urun
                              adi gibi buyuk harfle de basilmaz (D1-U01). */}
                          {(() => {
                            const k = ipKullanan(ip.usedBy);
                            return (
                              <span
                                style={{ color: k.renk, fontWeight: k.kalin ? 600 : 400 }}
                                title={k.aciklama || undefined}
                              >
                                {k.etiket}
                              </span>
                            );
                          })()}
                        </td>
                        <td
                          className="px-2.5 py-1.5 text-[10px]"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          {ip.primary ? 'birincil' : ''}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
              {d.sshd && (
                <div
                  className="px-2.5 py-1.5 text-[11px] border-t"
                  style={{ color: 'var(--text-secondary)', borderColor: 'var(--border-subtle)' }}
                >
                  sshd: MaxSessions <b>{d.sshd.maxSessions ?? '?'}</b> · MaxStartups{' '}
                  <b>{d.sshd.maxStartups || '?'}</b> · açık ssh oturumu{' '}
                  <b>{d.sshd.activeSessions ?? '?'}</b>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {xmlKapat && (
        <XmlAutoStartKapatPenceresi
          host={host}
          gen={xmlKapat.gen}
          jvms={xmlKapat.jvms}
          envGroup={d?.envGroup ?? null}
          trackJob={trackJob}
          onClose={() => setXmlKapat(null)}
          onBitti={xmlBitti}
        />
      )}
      {/* ── Duzelt: once PLAN, sonra onay ── */}
      {fix && (
        <ArkaPlan
          className="fixed inset-0 z-[60] flex items-center justify-center p-4"
          style={{ background: 'rgba(0,0,0,.45)' }}
          onKapat={() => (fix.phase === 'ask' || fix.phase === 'planned' ? setFix(null) : null)}
        >
          <div
            className="w-full max-w-lg rounded-2xl border p-5 space-y-3"
            style={{ background: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
            role="dialog"
            aria-modal="true"
            aria-label={`Düzelt — ${fix.f.fix!.action}`}
          >
            <div className="flex items-start gap-2">
              <WrenchScrewdriverIcon
                className="w-5 h-5 shrink-0"
                style={{ color: 'var(--accent)' }}
              />
              <div className="min-w-0 flex-1">
                <div className="text-sm font-semibold">Düzelt — {fix.f.fix!.action}</div>
                <div className="text-[12px] mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                  {fix.f.text}
                </div>
              </div>
              <button
                onClick={() => setFix(null)}
                className="p-1 rounded-lg"
                style={{ color: 'var(--text-muted)' }}
              >
                <XMarkIcon className="w-4 h-4" />
              </button>
            </div>
            <div
              className="rounded-xl border px-3 py-2 text-[12px] font-mono"
              style={{ borderColor: 'var(--border-subtle)', background: 'var(--bg-elevated)' }}
            >
              {Object.entries(fix.f.fix!)
                .filter(([k]) => k !== 'action')
                .map(([k, v]) => (
                  <div key={k}>
                    <span style={{ color: 'var(--text-muted)' }}>{k}=</span>
                    {String(v)}
                  </div>
                ))}
              <div>
                <span style={{ color: 'var(--text-muted)' }}>host=</span>
                {host}
              </div>
            </div>
            {fix.f.fix!.action.startsWith('apache_') && (
              <label
                className="flex items-center gap-2 text-[12px]"
                style={{ color: 'var(--text-secondary)' }}
              >
                <input
                  type="checkbox"
                  checked={fix.reload}
                  onChange={(e) => setFix({ ...fix, reload: e.target.checked })}
                  disabled={fix.phase !== 'ask' && fix.phase !== 'planned'}
                />{' '}
                Sözdizimi geçerse <b>graceful reload</b> da yap
              </label>
            )}
            {fix.phase === 'ask' && (
              <p className="text-[12px]" style={{ color: 'var(--text-secondary)' }}>
                Önce sunucuda <b>plan</b> koşulur: ne değişeceği gösterilir, hiçbir şey değişmez.
                Planı gördükten sonra onaylarsınız. Her değişiklikten önce yedek alınır;
                sözdizimi/doğrulama geçmezse geri alınır.
              </p>
            )}
            {fix.phase === 'planning' && (
              <p className="text-[12px]" style={{ color: 'var(--text-secondary)' }}>
                Plan koşuyor… (iş penceresinden izlenebilir)
              </p>
            )}
            {fix.phase === 'planned' && (
              <div
                className="rounded-xl border px-3 py-2 text-[12px]"
                style={{
                  borderColor: 'var(--status-info)',
                  background: 'var(--status-info-bg)',
                  color: 'var(--text-primary)'
                }}
              >
                <b>Plan:</b> {fix.plan}
              </div>
            )}
            {fix.phase === 'applying' && (
              <p className="text-[12px]" style={{ color: 'var(--text-secondary)' }}>
                Uygulanıyor…
              </p>
            )}
            <div className="flex items-center gap-2 justify-end">
              <button
                onClick={() => setFix(null)}
                className={SM_BTN}
                style={smBtn()}
                disabled={fix.phase === 'planning' || fix.phase === 'applying'}
              >
                İptal
              </button>
              {fix.phase === 'ask' && (
                <button onClick={() => runFix(false)} className={SM_BTN} style={smBtn(true)}>
                  Planı göster
                </button>
              )}
              {fix.phase === 'planned' && !/FAIL/.test(fix.plan || '') && (
                <button
                  onClick={() => runFix(true)}
                  className={SM_BTN}
                  style={{
                    ...smBtn(true),
                    background: 'var(--status-danger)',
                    borderColor: 'var(--status-danger)'
                  }}
                >
                  Onayla ve uygula
                </button>
              )}
            </div>
          </div>
        </ArkaPlan>
      )}
    </Modal>
  );
}

// ── Bulgular sekmesi (2026-09-22) ─────────────────────────────────────────────────
// Kullanici: "Init script / RHA / IHS sözdizimi sorunlarını toplu halde liste şeklinde nasıl
// görebilirim?" Tüm sunucuların bulguları tek tabloda; alan (init/web/jvm/…), kod, önem ve
// ürün süzgeci; CSV. Satırdaki sunucuya tıklayınca sunucu penceresi açılır (Sunucular sekmesi).
/**
 * Bulgunun DAYANDIĞI log dosyaları.
 *
 * Kullanıcı (2026-09-28): "NO_LOAD bulguları için en son hangi log dosyasının okunduğunu
 * da görmek istiyorum." Bulgu metni en fazla iki vhost gösterip gerisini "+3" diye
 * kısıyordu; eksik kalan tam da bakılması gereken satır olabilirdi.
 *
 * OKUNAN ile OKUNAMAYAN AYRI GÖSTERİLİR: okunamayan bir log "0 istek" değildir, ölçüm
 * yokluğudur — "7 gündür istek yok" iddiasının dayanağı sayılamaz.
 */
function LogKanit({ f }: Readonly<{ f: ShFinding }>) {
  if (!f.logs?.length) {
    return null;
  }
  // OLCULDU = okundu VE sayi >= 0 (v3: -1 degismezi). Sunucu read=true dese bile -1/null kanit degil.
  const okunan = f.logs.filter((l) => logOlculdu(l));
  const okunamayan = f.logs.filter((l) => !logOlculdu(l));
  return (
    <details className="mt-1">
      <summary
        className="text-[10px] cursor-pointer select-none"
        style={{ color: 'var(--text-muted)' }}
      >
        Okunan log: {okunan.length}
        {okunamayan.length ? ` · okunamayan: ${okunamayan.length}` : ''}
        {f.scanDate ? ` · tarama ${f.scanDate}` : ''}
      </summary>
      <ul className="mt-1 space-y-0.5">
        {f.logs.map((l, i) => (
          <li
            key={i}
            className="text-[10px] font-mono break-all"
            style={{ color: logOlculdu(l) ? 'var(--text-secondary)' : 'var(--status-warning)' }}
          >
            {l.path || '(access_log tanımsız)'}
            <span className="font-sans" style={{ color: 'var(--text-muted)' }}>
              {' — '}
              {l.host}/{l.serverName || '?'}
              {logKanitMetni(l)}
              {l.shared ? ' · paylaşımlı log' : ''}
            </span>
          </li>
        ))}
      </ul>
    </details>
  );
}

const AREA_TR: Record<string, string> = {
  init: 'Init script',
  jboss: 'JBoss host',
  jvm: 'JVM',
  web: 'Web syntax / vhost',
  ip: 'IP',
  ssh: 'SSH',
  scan: 'Tarama',
  ear: 'Uygulama (EAR)',
  capraz: 'Çapraz kontrol',
  sunucu: 'Sunucu'
};
// ── BULGULAR TABLOSU (2026-11-07): EarTablo kolonlari ve hazir gorunumler ─────────────────────────
// TOPLU ISLEM YOK: Islem kolonu her satirda TEK (host, jvm) auto-start duzeltmesi ister (ayri onay).
const autoStartFix = (f: ShFindingRow) =>
  !!f.fix && (f.fix.action === 'jboss_autostart_on' || f.fix.action === 'jboss_autostart_off');
function bulguKolonlari(
  autoStartDuzelt: (f: { host: string; fix?: ShFix | null }) => void,
  asBusy: ReadonlyMap<string, AutoStartIsDurumu>,
  kodGoster = true,
  elle?: { ac: (f: ShFindingRow) => void; geriAl: (f: ShFindingRow) => void }
): EarKolon<ShFindingRow>[] {
  const soluk: React.CSSProperties = { color: 'var(--text-muted)' };
  return [
    {
      anahtar: 'host',
      baslik: 'Sunucu',
      aciklama: 'Satıra tıklayınca sunucu paneli açılır: ne yapmalı, zincir, etiketler.',
      suzgec: 'metin',
      sirala: true,
      deger: (f) => f.host,
      hucre: (f) => <span className="font-mono font-semibold">{f.host}</span>
    },
    {
      anahtar: 'ortam',
      baslik: 'Ortam',
      aciklama: 'Sunucunun ortamı (envanter ya da sunucu adından).',
      suzgec: 'secim',
      sirala: true,
      deger: (f) => f.env || null,
      hucre: (f) => (
        <span className="text-[11px]" style={soluk}>
          {f.env || f.envGroup || '—'}
        </span>
      )
    },
    {
      anahtar: 'onem',
      baslik: 'Önem',
      aciklama: 'Bulgunun seviyesi (Admin Kurallar & Limitler’den değiştirebilir).',
      suzgec: 'secim',
      secenekler: [
        { deger: 'danger', etiket: 'kritik' },
        { deger: 'warning', etiket: 'uyarı' },
        { deger: 'info', etiket: 'bilgi' },
        { deger: 'ok', etiket: 'sorun yok' }
      ],
      deger: (f) => f.severity,
      hucre: (f) => (
        <>
          <SevPill s={f.severity} />
          {f.defaultSeverity && (
            <div>
              <SeviyeDegistiIsareti
                d={f.defaultSeverity}
                ortam={f.ortamTavani}
                prod={f.prodSeverity}
              />
            </div>
          )}
        </>
      )
    },
    {
      anahtar: 'alan',
      baslik: 'Alan',
      aciklama: 'Tarama maddesinin alanı.',
      suzgec: 'secim',
      secenekler: Object.entries(AREA_TR).map(([deger, etiket]) => ({ deger, etiket })),
      deger: (f) => f.area,
      hucre: (f) => AREA_TR[f.area] || f.area
    },
    {
      anahtar: 'kod',
      // Kodlar kapaliyken (2026-11-11) baslik, siralama, kolon suzgeci ve arama okunur ada gore.
      baslik: kodGoster ? 'Kod' : 'Bulgu türü',
      aciklama: kodGoster
        ? 'Bulgu kodu ve okunur adı.'
        : 'Bulgunun türü (kodlar “Kodları göster” ile açılır).',
      suzgec: 'secim',
      sirala: true,
      deger: (f) => (kodGoster ? f.code : kodAdi(f.code)),
      hucre: (f) => <KodHucresi kod={f.code} soluk={soluk} />
    },
    {
      anahtar: 'bulgu',
      baslik: 'Bulgu',
      aciklama: 'Bulgu metni (tamamı üzerine gelince).',
      suzgec: 'metin',
      deger: (f) => f.text,
      hucre: (f) => (
        <div className="max-w-[40rem] truncate" title={f.text}>
          {f.text}
        </div>
      )
    },
    {
      anahtar: 'urunler',
      baslik: 'Ürünler',
      aciklama: 'Sunucudaki ürünler (tarama).',
      suzgec: 'secim',
      deger: (f) => f.products,
      hucre: (f) => (
        <span className="text-[11px]" style={soluk}>
          {f.products.join(' · ')}
        </span>
      )
    },
    {
      anahtar: 'sinif',
      baslik: 'Sınıf',
      aciklama: 'Genel envanter ya da …EVM / …PRV.',
      suzgec: 'secim',
      varsayilan: false,
      secenekler: [
        { deger: 'genel', etiket: 'genel envanter' },
        { deger: 'ozel', etiket: '…EVM / …PRV' }
      ],
      deger: (f) => f.hostClass || 'genel',
      hucre: (f) => ((f.hostClass || 'genel') === 'ozel' ? '…EVM / …PRV' : 'genel')
    },
    {
      anahtar: 'tarama',
      baslik: 'Tarama',
      aciklama: 'Sunucunun son tarama günü.',
      suzgec: 'tarih',
      sirala: true,
      varsayilan: false,
      deger: (f) => f.scanDate || null,
      hucre: (f) => f.scanDate || '—'
    },
    {
      anahtar: 'islem',
      baslik: 'İşlem',
      aciklama:
        'Satır bazında auto-start düzeltmesi (her biri ayrı onay ister) ve "Bulgu yok (elle)": elle kontrol edilip sorun olmadığı görülen bulgu, notla kaydedilir ve sayılmaz.',
      suzgec: 'bit',
      deger: (f) => autoStartFix(f),
      hucre: (f) => {
        const elleHucre = elle && (
          <ElleKontrolHucresi f={f} onAc={elle.ac} onGeriAl={elle.geriAl} />
        );
        const asHucre = autoStartHucresi(f);
        if (!elleHucre) {
          return asHucre;
        }
        return (
          <span className="inline-flex flex-col items-start gap-1">
            {asHucre}
            {elleHucre}
          </span>
        );
      }
    }
  ];
  function autoStartHucresi(f: ShFindingRow) {
    if (f.autoStartDogrulama) {
      return (
        <span
          style={soluk}
          data-testid="bulgu-autostart-dogrulandi"
          title="Auto-start işi CLI ile doğruladı; bulgu bir sonraki taramada kalkar."
        >
          ✓ iş #{f.autoStartDogrulama.jobId} · tarama bekleniyor
        </span>
      );
    }
    if (!autoStartFix(f) || !f.fix) {
      return <span style={soluk}>—</span>;
    }
    const k = `${f.host}|${f.fix.gen}|${f.fix.jvm}`;
    const ac = f.fix.action === 'jboss_autostart_on';
    const is = asBusy.get(k);
    return (
      <button
        type="button"
        onClick={(e) => {
          // Satir acilimini tetiklemesin.
          e.stopPropagation();
          autoStartDuzelt(f);
        }}
        disabled={!!is}
        title={
          ac
            ? `${f.fix.jvm} için auto-start'ı AÇ (yalnız bu JVM)`
            : `${f.fix.jvm} için auto-start'ı KAPAT (yalnız bu JVM)`
        }
        className="px-1.5 py-0.5 text-[10px] border rounded disabled:opacity-50"
        style={{ borderColor: 'var(--border)' }}
      >
        {is ? isMetni(is) : ac ? 'Auto-start AÇ' : 'Auto-start KAPAT'}
      </button>
    );
  }
}
/** Hazır görünümler (kişisel olanlar tarayıcıda; görünüm tablonun süzgeci olur). */
const BULGU_GORUNUMLERI: EarGorunum[] = [
  {
    ad: 'Kritikler',
    aciklama: 'Yalnız kritik bulgular.',
    f: [{ k: 'onem', op: 'in', v: ['danger'] }]
  },
  {
    ad: 'Prod kritikler',
    aciklama: 'Production ortamındaki kritik bulgular.',
    f: [
      { k: 'onem', op: 'in', v: ['danger'] },
      { k: 'ortam', op: 'in', v: ['PROD'] }
    ]
  },
  {
    ad: 'Auto-start uyumsuz',
    aciklama: 'Çalışıyor + auto-start kapalı ya da kapalı + auto-start açık.',
    f: [{ k: 'kod', op: 'in', v: ['REBOOT_RISK', 'STOPPED_AUTOSTART_ON'] }]
  },
  {
    ad: 'Çapraz kontrol',
    aciklama: 'Kopyalar, ortamlar, OpenShift ve Retirement kaydı.',
    f: [{ k: 'alan', op: 'in', v: ['capraz'] }]
  },
  {
    ad: 'Retire adayı ve Retirement çelişkisi',
    aciklama: 'Kapalı + trafiksiz JVM’ler ve Retirement kaydıyla çelişenler.',
    f: [{ k: 'kod', op: 'in', v: ['RETIRE_CANDIDATE', 'RETIRE_KAYDI_CELISKI'] }]
  },
  {
    ad: 'Retire edilebilir sunucular (JBoss 7 / IHS)',
    aciklama:
      'Makinenin kendisi kapatılıp silinebilir: yalnız JBoss 7 / IHS, tüm JVM’ler kapalı, tüm vhost’lar 7 gündür boş.',
    f: [{ k: 'kod', op: 'in', v: ['SUNUCU_RETIRE_ADAYI'] }]
  },
  {
    ad: 'Satırdan düzeltilebilir',
    aciklama: 'Auto-start düzeltmesi satırdan yapılabilen bulgular.',
    f: [{ k: 'islem', op: 'evet' }]
  }
];
/**
 * Kodlar kapalıyken (varsayılan, 2026-11-11) Kod kolonunun değeri okunur addır (kodAdi): hazır görünümün kod
 * süzgeci de okunur ada çevrilir, yoksa kodla süzen görünüm (ör. "Retire edilebilir sunucular") boş kalır.
 */
function gorunumKodAdiyla(g: EarGorunum): EarGorunum {
  return {
    ...g,
    f: g.f.map((x) =>
      x.k === 'kod' && Array.isArray(x.v) ? { ...x, v: x.v.map((k) => kodAdi(String(k))) } : x
    )
  };
}
const BULGU_GORUNUMLERI_ADLI = BULGU_GORUNUMLERI.map(gorunumKodAdiyla);
/** Açılan satırın içeriği ilk kez çizilince haber verir (etiket verisi o zaman iner). */
function PanelAcildi({
  onAcildi,
  children
}: Readonly<{ onAcildi: () => void; children: React.ReactNode }>) {
  useAsyncEffect(() => {
    onAcildi();
  }, []);
  return <>{children}</>;
}

/** "Elle doğrulananlar" düğmesinin iki hâli (görünüm açık / kapalı); `sayi` null: liste okunmadı. */
function elleDugmesi(
  acik: boolean,
  sayi: number | null
): { title: string; metin: string; birim: string; stil: React.CSSProperties } {
  if (acik) {
    return {
      title: 'Etkin bulgulara dön',
      metin: '← Etkin bulgular',
      birim: 'elle doğrulanan bulgu',
      stil: { borderColor: 'var(--accent)', color: 'var(--accent)' }
    };
  }
  const adet = sayi === null ? '' : ` (${fmtNumber(sayi)})`;
  return {
    title:
      'Elle kontrol edilip "burada bulgu yok" diye kaydedilen bulgular (sayılmaz); not, kim, ne zaman ve Geri al',
    metin: `Elle doğrulananlar${adet}`,
    birim: 'bulgu',
    stil: {}
  };
}

export function FindingsTab({
  initial,
  onRetirementAc
}: Readonly<{
  initial?: {
    area?: string;
    code?: string;
    product?: string;
    envGroup?: string;
    q?: string;
  } | null;
  /** KESIN + DOGRULANDI retirement etiketinden Retirement sayfasinda (/retirement) kayit acar (2026-11-06). */
  onRetirementAc?: (uygulama: string, not: string) => void;
}>) {
  const { onayla, onayPenceresi } = useOnay();
  const gorunur = useSekmeGorunur();
  // Admin'in kaydettigi ortak gorunumler (Gorunumler menusu).
  const ortakBulgu = useOrtakGorunumler('server-hub-bulgular', gorunur);
  // Sayfaya / sekmeye donuste son yanit hemen gorunur; eskiyse arkada sessizce tazelenir.
  const [data, setData] = useState<ShFindingsResult | null>(() =>
    shOnbellek.oku<ShFindingsResult>('findings')
  );
  const [loading, setLoading] = useState(() => !shOnbellek.oku('findings'));
  const [hata, setHata] = useState('');
  // Kopya Durumu sekmesinden gecis uygulama adiyla arar (2026-11-14).
  const [q, setQ] = useState(initial?.q || '');
  const [area, setArea] = useState<string>(initial?.area || 'all');
  const [code, setCode] = useState<string>(initial?.code || 'all');
  const [sev, setSev] = useState<'all' | ShSeverity>('all');
  const [product, setProduct] = useState<string>(initial?.product || 'all');
  const [envGroup, setEnvGroup] = useState<string>(initial?.envGroup || 'all');
  const [fCls, setFCls] = useState<'genel' | 'ozel' | 'all'>('genel');
  // ELLE KONTROL (2026-12-09): elle dogrulanan bulgu varsayilan gizli; "Elle dogrulananlar" yalniz onlari gosterir.
  const [elleGoster, setElleGoster] = useState(false);
  const [elleForm, setElleForm] = useState<ShFindingRow | null>(null);
  // RETIREMENT ETIKETLERI: 2026-11-06'da burada ayri bir alt gorunumdu; 2026-11-11'de Retirement
  // Analizi sekmesine tasindi (kullanici: "Bulgular sayfasi tek basina olsun"). Sunucu paneli etiketleri
  // gostermeye devam eder: veri yalniz bir satirin paneli acilinca indirilir.
  // KODLAR (2026-11-11): ham kodlar kullaniciya kapatilabilir; kapaliyken okunur ad yazilir.
  const [kodGoster, setKodGoster] = useKodGosterSecimi();
  const [rehberAcik, setRehberAcik] = useState(false);
  const rehberKapat = useCallback(() => setRehberAcik(false), []);
  // Bir satirin sunucu paneli acildi mi: etiket verisi yalniz o zaman indirilir (satir acilimi EarTablo'da).
  const [panelAcildi, setPanelAcildi] = useState(false);
  const { retire, retireHata, retireYukle } = useRetireEtiketleri(gorunur && panelAcildi);
  // SATIR BAZINDA AUTO-START (kullanici, 2026-10-01). Dugme once yalniz sunucu detayinin
  // JVM sekmesindeydi; auto-start sorunlarina BAKILAN yer ise burasi - her bulgu icin
  // sunucuyu acip JVM sekmesine gecmek gereksiz bir tur attiriyordu.
  //
  // TOPLU ISLEM YOK (kullanici: "cok tehlikeli"): her satir kendi onayini ister, her tiklama
  // TEK (host, jvm) hedefler.
  // IS TAKIBI (2026-11-14): eskiden yalniz "is baslatildi" toast'i vardi, sonuc HIC gosterilmiyordu. Simdi
  // Ayrinti penceresiyle AYNI yol (autoStartIsi.ts): is bitene kadar dugme mesgul, sonuc OK/SKIP/FAIL + mesaj.
  const { addJob } = useJobTracker();
  const asBusy = useAutoStartIsleri();
  const autoStartDuzelt = useCallback(
    async (f: { host: string; fix?: ShFix | null }) => {
      const fix = f.fix;
      if (!fix?.jvm || fix.gen == null) {
        return;
      }
      const ac = fix.action === 'jboss_autostart_on';
      if (autoStartIsVar(autoStartAnahtari(f.host, fix.gen, fix.jvm))) {
        return;
      }
      if (
        !(await onayla({
          baslik: 'Auto-start',
          metin:
            `${f.host} üzerinde ${fix.jvm} (JBoss ${fix.gen}) için auto-start ` +
            `${ac ? 'AÇILACAK' : 'KAPATILACAK'}.\n\nYalnız bu JVM etkilenir. Devam edilsin mi?`,
          onayMetni: ac ? 'Auto-start aç' : 'Auto-start kapat'
        }))
      ) {
        return;
      }
      await autoStartBaslat({ host: f.host, gen: fix.gen, jvm: fix.jvm, ac, addJob });
    },
    [onayla, addJob]
  );

  // Yalniz son okuma yazar: arkadaki tazelemenin gec yaniti, elle kaydedilen isareti geri getirmez.
  const sonIstek = useSonIstek();
  const load = useCallback(
    async (fresh = false) => {
      setLoading(true);
      await guncelOku(sonIstek(), serverHubApi.findings(fresh), {
        yaz: (r) => {
          setData(r);
          setHata('');
          shOnbellek.yaz('findings', r);
        },
        hata: setHata,
        bitti: () => setLoading(false)
      });
    },
    [sonIstek]
  );
  useAsyncEffect(async () => {
    if (gorunur && shOnbellek.yas('findings') > shOnbellek.TAZE_MS) {
      await load();
    }
  }, [gorunur, load]);
  // Auto-start isi bitince (hangi ekrandan baslatilmis olursa olsun) liste tazelenir: sunucu dogrulanan
  // bulgunun dugmesini kaldirip "is #N ile dogrulandi" isareti tasir. Taze filo okumasi DEGIL (onbellek).
  // Toplu Auto-Start (2026-11-14) bir host isinde N JVM'i ayni anda yayar: olaylar 500 ms toplanir, TEK okuma.
  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | null = null;
    const birak = autoStartBittiDinle((e) => {
      if (!e.sonuc.deger) {
        return;
      }
      if (t) {
        clearTimeout(t);
      }
      t = setTimeout(() => {
        t = null;
        void load();
      }, 500);
    });
    return () => {
      birak();
      if (t) {
        clearTimeout(t);
      }
    };
  }, [load]);
  // useMemo: `|| []` her render'da YENI dizi uretiyordu; asagidaki dort useMemo her seferinde
  // yeniden hesaplaniyordu (react-hooks/exhaustive-deps).
  const all = useMemo(() => data?.findings || [], [data?.findings]);
  const codes = useMemo(
    () =>
      [...new Set(all.filter((f) => area === 'all' || f.area === area).map((f) => f.code))].sort(
        (a, b) => a.localeCompare(b)
      ),
    [all, area]
  );
  const products = useMemo(
    () => [...new Set(all.flatMap((f) => f.products))].sort((a, b) => a.localeCompare(b)),
    [all]
  );
  // Yazarken kutu takilmaz: suzme ertelenmis degerle.
  const qErtelenmis = useDeferredValue(q);
  const rows = useMemo(() => {
    const n = qErtelenmis.trim().toLowerCase();
    return all.filter(
      (f) =>
        (area === 'all' || f.area === area) &&
        (code === 'all' || f.code === code) &&
        (sev === 'all' || f.severity === sev) &&
        (product === 'all' || f.products.includes(product)) &&
        (envGroup === 'all' || (f.envGroup || 'Bilinmiyor') === envGroup) &&
        (fCls === 'all' || (f.hostClass || 'genel') === fCls) &&
        elleSuzgec(f, elleGoster) &&
        (!n || f.host.toLowerCase().includes(n) || f.text.toLowerCase().includes(n))
    );
  }, [all, qErtelenmis, area, code, sev, product, envGroup, fCls, elleGoster]);
  const elleSayisi = useMemo(() => all.filter((f) => f.elleKontrol).length, [all]);
  const elleDugme = elleDugmesi(elleGoster, data && elleSayisi);
  const elleDegistir = useCallback(() => setElleGoster((x) => !x), []);
  const elleKapat = useCallback(() => setElleForm(null), []);
  const elleYenile = useCallback(() => void load(true), [load]);
  // Satir anahtari: bulgunun tum listedeki sirasi (ayni sunucuda ayni kod birden cok kez olabilir).
  const anahtarOf = useMemo(
    () => new Map((data?.findings || []).map((f, i) => [f, `${f.host}|${f.code}|${i}`])),
    [data]
  );
  const elleIslem = useMemo(
    () => ({
      ac: (f: ShFindingRow) => setElleForm(f),
      geriAl: (f: ShFindingRow) => void elleKontrolGeriAl(f, onayla, () => void load(true))
    }),
    [onayla, load]
  );
  const kolonlar = useMemo(
    () => bulguKolonlari(autoStartDuzelt, asBusy, kodGoster, elleIslem),
    [autoStartDuzelt, asBusy, kodGoster, elleIslem]
  );
  const byCode = useMemo(() => {
    const m = new Map<string, number>();
    for (const f of rows) {
      m.set(f.code, (m.get(f.code) || 0) + 1);
    }
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [rows]);
  // Rehber sayaci kod suzgeci HARIC: bir kod secildikten sonra rehber yine listedeki tum turleri gosterir.
  const kodSayaci = useMemo(() => {
    const m = new Map<string, number>();
    const n = qErtelenmis.trim().toLowerCase();
    for (const f of all) {
      if (
        (area === 'all' || f.area === area) &&
        (sev === 'all' || f.severity === sev) &&
        (product === 'all' || f.products.includes(product)) &&
        (envGroup === 'all' || (f.envGroup || 'Bilinmiyor') === envGroup) &&
        (fCls === 'all' || (f.hostClass || 'genel') === fCls) &&
        elleSuzgec(f, elleGoster) &&
        (!n || f.host.toLowerCase().includes(n) || f.text.toLowerCase().includes(n))
      ) {
        m.set(f.code, (m.get(f.code) || 0) + 1);
      }
    }
    return m;
  }, [all, qErtelenmis, area, sev, product, envGroup, fCls, elleGoster]);
  const sel = 'h-8 px-2 text-xs border rounded-lg';
  const selStyle: React.CSSProperties = {
    borderColor: 'var(--border)',
    background: 'var(--bg-surface)',
    color: 'var(--text-primary)'
  };
  return (
    <div className="space-y-3">
      {onayPenceresi}
      <BayatFiloBandi sf={data?.staleFleet} />
      <TaramadanDusenBandi td={data?.taramadanDusen} />
      <SemaBandi su={data?.schemaUnknown} />
      <OkunamayanKaynakBandi k={data?.okunamayanKaynak} />
      {hata && (
        <LoadError
          compact
          title={data ? 'Bulgular tazelenemedi; liste önceki okumadan' : 'Bulgular okunamadı'}
          message={hata}
          onRetry={() => void load(true)}
          retrying={loading}
          testId="bulgular-hatasi"
        />
      )}
      {data?.elleKontrol?.okunamadi && (
        <output
          className="block px-3 py-2 text-xs rounded-lg border"
          style={{ borderColor: 'var(--status-warning)', color: 'var(--text-primary)' }}
          data-testid="bulgu-elle-okunamadi"
        >
          Elle kontrol kayıtları okunamadı — "bulgu yok" işaretleri uygulanmadı; işaretli bulgular
          şu an yeniden sayılıyor. Biraz sonra yenileyin.
        </output>
      )}
      {elleForm && (
        <ElleKontrolPenceresi f={elleForm} onClose={elleKapat} onKaydedildi={elleYenile} />
      )}
      <KodGorunurSaglayici goster={kodGoster} ad={kodAdi}>
        <div className="flex flex-wrap items-center gap-2">
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="sunucu ya da bulgu metni ara"
            aria-label="ön süzgeç: sunucu ya da bulgu metni"
            className="h-8 px-3 text-xs border rounded-lg w-64"
            style={selStyle}
          />
          <select
            value={area}
            onChange={(e) => {
              setArea(e.target.value);
              setCode('all');
            }}
            className={sel}
            style={selStyle}
            aria-label="alan"
          >
            <option value="all">tüm alanlar</option>
            {Object.entries(AREA_TR).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
          <select
            value={code}
            onChange={(e) => setCode(e.target.value)}
            className={sel}
            style={selStyle}
            aria-label="bulgu türü"
          >
            <option value="all">tüm bulgu türleri</option>
            {(code !== 'all' && !codes.includes(code) ? [...codes, code] : codes).map((c) => (
              <option key={c} value={c}>
                {kodGoster ? kodEtiketi(c) : kodAdi(c)}
              </option>
            ))}
          </select>
          <select
            value={sev}
            onChange={(e) => setSev(e.target.value as 'all' | ShSeverity)}
            className={sel}
            style={selStyle}
            aria-label="önem"
          >
            <option value="all">tüm önemler</option>
            <option value="danger">kritik</option>
            <option value="warning">uyarı</option>
            <option value="info">bilgi</option>
            <option value="ok">sorun yok (seviyesi değiştirilen)</option>
          </select>
          <select
            value={product}
            onChange={(e) => setProduct(e.target.value)}
            className={sel}
            style={selStyle}
            aria-label="ürün"
          >
            <option value="all">tüm ürünler</option>
            {products.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <select
            value={fCls}
            onChange={(e) => setFCls(e.target.value as 'genel' | 'ozel' | 'all')}
            className={sel}
            style={selStyle}
            aria-label="envanter sınıfı"
          >
            <option value="genel">genel envanter</option>
            <option value="ozel">…EVM / …PRV</option>
            <option value="all">hepsi</option>
          </select>
          <select
            value={envGroup}
            onChange={(e) => setEnvGroup(e.target.value)}
            className={sel}
            style={selStyle}
            aria-label="ortam"
          >
            <option value="all">tüm ortamlar</option>
            <option value="Production">Production</option>
            <option value="Non-Production">Non-Production</option>
            <option value="Bilinmiyor">Bilinmiyor</option>
          </select>
          <button
            type="button"
            onClick={elleDegistir}
            aria-pressed={elleGoster}
            title={elleDugme.title}
            className="h-8 px-2 text-xs border rounded-lg"
            style={{ ...selStyle, ...elleDugme.stil }}
          >
            {elleDugme.metin}
          </button>
          {data && (
            <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
              {fmtNumber(rows.length)} {elleDugme.birim} ·{' '}
              {fmtNumber(new Set(rows.map((f) => f.host)).size)} sunucu
              {data.latestScan ? ` · son tarama ${data.latestScan}` : ''}
            </span>
          )}
          <div className="ml-auto flex items-center gap-2">
            <label
              className="inline-flex items-center gap-1.5 text-xs cursor-pointer select-none"
              style={{ color: 'var(--text-secondary)' }}
            >
              <input
                type="checkbox"
                checked={kodGoster}
                onChange={(e) => setKodGoster(e.target.checked)}
              />
              <span>Kodları göster</span>
            </label>
            <button
              type="button"
              onClick={() => setRehberAcik(true)}
              className="px-2.5 py-1.5 text-xs border rounded-lg inline-flex items-center gap-1"
              style={{ borderColor: 'var(--border)' }}
              aria-haspopup="dialog"
            >
              <BookOpenIcon className="w-3.5 h-3.5" /> Kod rehberi
            </button>
            <button
              onClick={() => load(true)}
              className="px-2.5 py-1.5 text-xs border rounded-lg"
              style={{ borderColor: 'var(--border)' }}
            >
              <ArrowPathIcon className={`w-3.5 h-3.5 inline ${loading ? 'animate-spin' : ''}`} />{' '}
              Yenile
            </button>
          </div>
        </div>
        {byCode.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {byCode.map(([c, n]) => (
              <button
                key={c}
                onClick={() => setCode(code === c ? 'all' : c)}
                title={kodGoster ? kodEtiketi(c) : c}
                aria-pressed={code === c}
                className="px-2 py-0.5 rounded-full border text-[11px]"
                style={{
                  borderColor: code === c ? 'var(--accent)' : 'var(--border-subtle)',
                  background: 'var(--bg-surface)',
                  color: 'var(--text-secondary)'
                }}
              >
                {kodGoster ? c : kodAdi(c)} <b className="tabular-nums">{fmtNumber(n)}</b>
              </button>
            ))}
          </div>
        )}
        {/* SUTUN SUZGECLI TABLO (2026-11-07): ustteki seciciler on suzgectir; kolon dropdown'lari, siralama,
          kolon secici, sayfa, kayitli gorunumler ve CSV (suzulenlerin tamami) tabloda. Satira tiklayinca
          sunucu paneli acilir. Sunucu paneli bu kabin GORUNEN genisligine sigar (100cqw). */}
        {!data && !hata && <LoadingLogo compact />}
        {data && (
          <div style={{ containerType: 'inline-size' }}>
            <EarTablo<ShFindingRow>
              kimlik="server-hub-bulgular"
              kolonlar={kolonlar}
              satirlar={rows}
              satirAnahtari={(f) => anahtarOf.get(f) || `${f.host}|${f.code}`}
              satirEtiketi={(f) => `${f.host} · ${f.code}`}
              gorunumler={kodGoster ? BULGU_GORUNUMLERI : BULGU_GORUNUMLERI_ADLI}
              ortak={ortakBulgu}
              yerelCsv={`server_hub_bulgular_${new Date().toISOString().slice(0, 10)}`}
              csvAdi="server_hub_bulgular_secili"
              araEtiketi={
                kodGoster
                  ? 'tabloda ara (sunucu, kod, bulgu)'
                  : 'tabloda ara (sunucu, bulgu türü, bulgu)'
              }
              bosMetin={
                all.length
                  ? 'Süzgeçle eşleşen bulgu yok.'
                  : data.tableMissing
                    ? "Bulgu yok: server_hub_scan job'ı henüz koşmadı."
                    : 'Bulgu yok.'
              }
              acilir={(f) => (
                <PanelAcildi onAcildi={() => setPanelAcildi(true)}>
                  <div className="sticky left-3 py-3" style={{ width: 'calc(100cqw - 1.5rem)' }}>
                    <SunucuPaneli
                      host={f.host}
                      retire={retire}
                      retireHata={retireHata}
                      onEtiketDegisti={() => retireYukle(false)}
                      onRetirementAc={onRetirementAc}
                      onAutoStart={autoStartDuzelt}
                      asBusy={asBusy}
                    />
                  </div>
                </PanelAcildi>
              )}
            />
          </div>
        )}
        <KodRehberi
          acik={rehberAcik}
          onKapat={rehberKapat}
          ad={kodAdi}
          listede={kodSayaci}
          seciliKod={code}
          onSec={(c) => {
            setCode(c);
            setRehberAcik(false);
          }}
        />
      </KodGorunurSaglayici>
    </div>
  );
}

/** Bulgu tablosundaki kod hucresi: kodlar kapaliyken yalniz okunur ad (2026-11-11). */
function KodHucresi({ kod, soluk }: Readonly<{ kod: string; soluk: React.CSSProperties }>) {
  const goster = useKodGorunur();
  if (!goster) {
    return (
      <span className="text-[12px]" title={kod}>
        {KOD_ETIKET[kod] || kod}
      </span>
    );
  }
  return (
    <span className="font-mono text-[11px]" title={kodEtiketi(kod)}>
      {kod}
      {KOD_ETIKET[kod] ? (
        <span className="block font-sans text-[10px]" style={soluk}>
          {KOD_ETIKET[kod]}
        </span>
      ) : null}
    </span>
  );
}
