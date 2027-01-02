// src/components/server_hub/KopyaKapatPaneli.tsx — Server Hub › Kopya Durumu › "Durdur + auto-start kapat" paneli
// (2026-12-02).
//
// Kullanıcı: "Server Hub -> Kopya Durumu kısmında tutarsız uygulamaları bir tuşla auto-start'ını kapatıp jvm'ini
// durdurmam için buton ekler misin?" Karar kuralı SUNUCUDA (kopya-durumu.cjs kapatKarari); ekran yalnız gösterir ve
// hedef listesi GÖNDERMEZ (yalnız grup anahtarı). Akış (server/server-hub/kopya-kapat.cjs, tür KOPYA_KAPAT):
//   1. Önizleme: satırdaki karardan plan tablosu (sunucu, kopya, eylem, trafik, dokunulmazlar + neden). "Planla" grubun
//      TÜM sunucularını salt okunur yeniden tarar; karar değişirse hiçbir JVM'e dokunulmaz.
//   2. Onay (plan 15 dk geçerli): çalışanlar önce OpsX stop ile durdurulur, durduğu kanıtlanınca auto-start kapatılır;
//      sonra kapalı kopyaların açık auto-start'ı kapatılır. Durdurma başarısızsa o kopyanın auto-start'ına dokunulmaz,
//      grubun kalanı ATLANIR.
//   3. İlerleme öğe öğe (AWX iş numaraları), sonuç özeti, iptal.
// PROD: Smart YOK; oluşturmada VE onayda kırmızı onay kutusu + uygulama adı elle (ProdOnayPenceresi); sunucu ikisini de
// doğrular (400 prod_onay / prod_ad → pencere sunucu mesajıyla yeniden açılır). Trafik: çalışan kopyanın vhost trafiği
// (7 gün) VAR → kırmızı uyarı, ölçülemedi → "ölçülemedi" (yok sayılmaz); engel değil.
// TOPLU (2026-12-16, kullanıcı: "Kopya Durumu sayfasında toplu işlem yapabilmek istiyorum"): tablodan seçilen birden
// çok UYGUN grup tek işte sırayla işlenir (topluGruplar). Bir grubun durdurması başarısızsa yalnız o grubun kalanı
// atlanır, sonraki grup devam eder; sonucu bilinmeyen AWX işi bütün işi durdurur. PROD da girer: tek onay = kırmızı
// kutu + "<n> PROD GRUP" elle (tek ad yazılamaz); sunucu oluşturmada ve onayda doğrular.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ExclamationTriangleIcon } from '@heroicons/react/24/outline';
import {
  serverHubApi,
  type ShKopyaGrubu,
  type ShKopyaKapatEylem,
  type ShKopyaKapatGrup,
  type ShKopyaKapatOge,
  type ShKopyaKapatOgeDurum,
  type ShKopyaTrafik,
  type ShTopluIs
} from '@/api/serverHubApi';
import { fmtNumber } from '@/utils/datetime';
import LoadError from '@/components/common/LoadError';
import { useOnay } from '@/components/common/OnayPenceresi';
import { BTN, btnStil } from './RetireEtiketleri';
import { ProdOnayPenceresi } from './ProdOnayPenceresi';
import {
  TopluIsBasligi,
  planKalanMs,
  useIlkDurumOkuma,
  useIzlenenMi,
  useTopluYoklama
} from './topluOrtak';
import { useSekmeGorunur } from './sekmeGorunurlugu';

/** Prod onay kutusunun metni (tasarım önerisi; Smart onayı yok). */
export const KOPYA_PROD_ONAY_METNI =
  "Prod'daki bu uygulamanın çalışan kopyaları durdurulsun ve auto-start'ları kapatılsın (Smart onayı yok)";
/** Toplu işte prod onay kutusunun metni. */
export const KOPYA_TOPLU_PROD_ONAY_METNI =
  "Prod'daki seçilen uygulamaların çalışan kopyaları durdurulsun ve auto-start'ları kapatılsın (Smart onayı yok)";
/** Toplu prod onayında elle yazılan ifade (sunucu kopya-kapat.cjs topluProdIfadesi ile aynı). */
export const topluProdIfadesi = (n: number) => `${n} PROD GRUP`;
const YOKLAMA_MS = 4000;
const PLAN_YOKLAMA_MS = 30000;
const PLAN_GECERLILIK_MS = 15 * 60 * 1000;
/** Sunucu AKTIF kümesi (kopya-kapat.cjs): bu durumlarda tür başına tek iş, yenisi açılmaz. */
export const KK_AKTIF = new Set(['PLANLANIYOR', 'PLAN_HAZIR', 'CALISIYOR', 'IPTAL_ISTENDI']);
const YURUYEN = new Set(['PLANLANIYOR', 'CALISIYOR', 'IPTAL_ISTENDI']);
const SUREN_OGE = new Set<ShKopyaKapatOgeDurum>(['DURDURULUYOR', 'AS_KAPATILIYOR', 'TARANIYOR']);
const MUTED: React.CSSProperties = { color: 'var(--text-muted)' };
const KIRMIZI: React.CSSProperties = {
  borderColor: 'var(--status-danger)',
  background: 'var(--status-danger-bg)',
  color: 'var(--status-danger-text)'
};
const SARI: React.CSSProperties = {
  borderColor: 'var(--status-warning)',
  background: 'var(--status-warning-bg)',
  color: 'var(--status-warning-text)'
};

export const EYLEM_ETIKETI: Record<ShKopyaKapatEylem, string> = {
  DURDUR_VE_KAPAT: 'durdur + auto-start kapat',
  YALNIZ_AUTOSTART_KAPAT: 'yalnız auto-start kapat',
  ATLA: 'dokunulmaz'
};

type Ton = 'iyi' | 'kotu' | 'uyari' | 'suren' | 'notr';
export const OGE_DURUMU: Record<ShKopyaKapatOgeDurum, { etiket: string; ton: Ton }> = {
  SECIM: { etiket: 'seçim doğrulanıyor', ton: 'suren' },
  ADAY: { etiket: 'aday', ton: 'notr' },
  PLANLANIYOR: { etiket: 'önizleme taraması', ton: 'suren' },
  PLAN_GECTI: { etiket: 'plan geçti', ton: 'notr' },
  DUSTU: { etiket: 'düştü', ton: 'uyari' },
  BEKLIYOR: { etiket: 'bekliyor', ton: 'notr' },
  DURDURULUYOR: { etiket: 'durduruluyor', ton: 'suren' },
  AS_KAPATILIYOR: { etiket: 'auto-start kapatılıyor', ton: 'suren' },
  TARANIYOR: { etiket: 'doğrulama taraması', ton: 'suren' },
  KAPANDI: { etiket: 'kapandı', ton: 'iyi' },
  KAPANMADI: { etiket: 'kapanmadı', ton: 'kotu' },
  FAIL: { etiket: 'başarısız', ton: 'kotu' },
  ATLANDI: { etiket: 'atlandı', ton: 'uyari' },
  IPTAL: { etiket: 'iptal', ton: 'notr' },
  YARIM_KALDI: { etiket: 'yarım kaldı', ton: 'kotu' }
};
const IS_ETIKETI: Record<string, string> = {
  PLANLANIYOR: 'önizleme taraması sürüyor',
  PLAN_HAZIR: 'onay bekliyor',
  CALISIYOR: 'uygulanıyor',
  IPTAL_ISTENDI: 'iptal istendi',
  BITTI: 'bitti',
  BITTI_HATALI: 'hatalı bitti',
  IPTAL: 'iptal edildi',
  YARIM_KALDI: 'yarım kaldı',
  PLAN_HATA: 'plan hatası',
  PLAN_ESKIDI: 'plan süresi doldu'
};
const TON_RENGI: Record<Ton, string> = {
  iyi: 'var(--status-success)',
  kotu: 'var(--status-danger)',
  uyari: 'var(--status-warning-text)',
  suren: 'var(--status-info)',
  notr: 'var(--text-secondary)'
};

/** Trafik metni (saf): VAR sayıyla, ölçülemedi "yok" sayılmaz, ölçüm yoksa (durdurulmayan kopya) tire. */
export function trafikMetni(t: ShKopyaTrafik | null | undefined): string {
  if (!t) {
    return '—';
  }
  if (t.durum === 'VAR') {
    return t.req7d == null ? 'var' : `var (${fmtNumber(t.req7d)} istek)`;
  }
  if (t.durum === 'YOK') {
    return 'yok';
  }
  return 'ölçülemedi';
}

interface TrafikOgesi {
  host: string;
  jvm: string;
  eylem: ShKopyaKapatEylem;
  trafik: ShKopyaTrafik | null;
  durum?: ShKopyaKapatOgeDurum;
}
/** Durdurulacak kopyaların trafik özeti (saf): VAR olanlar ve ölçülemeyenler ayrı. */
export function trafikOzeti(ogeler: TrafikOgesi[]): {
  var: TrafikOgesi[];
  olculemedi: TrafikOgesi[];
} {
  const d = ogeler.filter((o) => o.eylem === 'DURDUR_VE_KAPAT' && o.durum !== 'DUSTU');
  return {
    var: d.filter((o) => o.trafik?.durum === 'VAR'),
    olculemedi: d.filter((o) => !o.trafik || o.trafik.durum === 'OLCULEMEDI')
  };
}

/** Sunucunun prod onayı reddi (400 prod_onay / prod_ad): yanıt gövdesi ya da fırlatılan hata. */
export const kopyaProdRedMi = (x: unknown) => {
  const c = !!x && typeof x === 'object' ? (x as { code?: unknown }).code : undefined;
  return c === 'prod_onay' || c === 'prod_ad';
};

/** Yalnız durdurulacak kopyada çizilir: ölçüm yoksa (null) "ölçülemedi" (trafikOzeti ile aynı; tire "yok" okunur). */
function TrafikHucresi({ t }: Readonly<{ t: ShKopyaTrafik | null | undefined }>) {
  const metin = t ? trafikMetni(t) : 'ölçülemedi';
  if (t?.durum === 'VAR') {
    return (
      <span className="font-semibold" style={{ color: 'var(--status-danger)' }} data-trafik="VAR">
        {metin}
      </span>
    );
  }
  return (
    <span
      style={t?.durum === 'YOK' ? undefined : MUTED}
      title={t?.durum === 'YOK' ? undefined : `ölçülemedi: ${t?.neden || 'ölçüm yok'}`}
      data-trafik={t?.durum || 'YOK_OLCUM'}
    >
      {metin}
    </span>
  );
}

function TrafikUyarisi({ ogeler }: Readonly<{ ogeler: TrafikOgesi[] }>) {
  const t = trafikOzeti(ogeler);
  return (
    <>
      {t.var.length > 0 && (
        <div
          role="alert"
          data-testid="kk-trafik-var"
          className="rounded-lg border px-3 py-2 text-xs flex items-start gap-2"
          style={KIRMIZI}
        >
          <ExclamationTriangleIcon className="w-4 h-4 shrink-0" aria-hidden />
          <span>
            Durdurulacak kopyada son 7 günde trafik VAR:{' '}
            {t.var.map((o) => `${o.host} (${trafikMetni(o.trafik)})`).join(', ')}. Bu kopya
            kullanılıyor olabilir; önce uygulama sahibine sorun. Yine de onaylayabilirsiniz.
          </span>
        </div>
      )}
      {t.olculemedi.length > 0 && (
        <div
          data-testid="kk-trafik-olculemedi"
          className="rounded-lg border px-3 py-2 text-xs"
          style={SARI}
        >
          Trafik ölçülemedi: {t.olculemedi.map((o) => o.host).join(', ')}. Ölçülemedi, trafik yok
          demek değildir.
        </div>
      )}
    </>
  );
}

function Uyarilar({
  durdur,
  aktifPasif,
  toplu = false
}: Readonly<{ durdur: number; aktifPasif: string; toplu?: boolean }>) {
  return (
    <ul className="text-xs list-disc pl-5 space-y-0.5" style={{ color: 'var(--text-secondary)' }}>
      {durdur > 0 && (
        <li className="font-semibold" style={{ color: 'var(--status-danger-text)' }}>
          {toplu
            ? 'Bu işlemden sonra seçilen uygulamaların o ortamlarda HİÇBİR kopyası çalışmayacak.'
            : 'Bu işlemden sonra bu uygulamanın bu ortamda HİÇBİR kopyası çalışmayacak.'}
        </li>
      )}
      {toplu && (
        <li>
          Gruplar sırayla işlenir. Bir grupta durdurma başarısız olursa yalnız o grubun kalan
          kopyaları atlanır, sonraki gruba geçilir; sonucu bilinmeyen bir AWX işi olursa bütün iş
          durur.
        </li>
      )}
      <li>{aktifPasif}</li>
      {durdur > 0 && (
        <li>
          Durdurma sert olabilir: JVM kısa sürede durmazsa süreç zorla (kill -9) sonlandırılır. Her
          durdurma Teams kartı atar. Durdurma kanıtlanamazsa o kopyanın auto-start’ına dokunulmaz ve
          grubun kalan kopyaları atlanır.
        </li>
      )}
      <li>
        {toplu
          ? '“Planla” önce seçilen grupların tüm sunucularını salt okunur yeniden tarar; kararı değişen grup plandan düşer (o grubun hiçbir JVM’ine dokunulmaz).'
          : '“Planla” önce grubun tüm sunucularını salt okunur yeniden tarar; karar değişirse hiçbir JVM’e dokunulmaz.'}{' '}
        Uygulama için ayrıca onay istenir (plan 15 dakika geçerli).
      </li>
    </ul>
  );
}

function ProdRozeti() {
  return (
    <span
      className="text-[10px] font-semibold px-1.5 py-0.5 rounded border"
      style={{ color: 'var(--status-danger)', borderColor: 'var(--status-danger)' }}
      title="Production: onay kutusu + uygulama adı (toplu işte “<n> PROD GRUP”) elle yazılır (Smart onayı yok)."
    >
      PROD
    </span>
  );
}

const TH = 'px-2 py-1 font-medium text-left';
const TD = 'px-2 py-1 align-top';

/** Oluşturma öncesi önizleme: satırdaki karardan (sunucu kapatKarari) plan tablosu. */
function Onizleme({ g }: Readonly<{ g: ShKopyaGrubu }>) {
  const k = g.kapat;
  if (!k) {
    return null;
  }
  return (
    <div
      className="overflow-x-auto rounded-lg border"
      style={{ borderColor: 'var(--border-subtle)' }}
    >
      <table className="w-full text-xs" data-testid="kk-plan">
        <caption className="sr-only">Plan önizlemesi</caption>
        <thead style={{ background: 'var(--bg-elevated)', color: 'var(--text-secondary)' }}>
          <tr>
            <th className={TH}>Sunucu</th>
            <th className={TH}>Kopya</th>
            <th className={TH}>Şimdi</th>
            <th className={TH}>Yapılacak</th>
            <th className={TH}>Trafik (7 gün)</th>
            <th className={TH}>Neden</th>
          </tr>
        </thead>
        <tbody>
          {k.ogeler.map((o) => {
            const kopya = g.copies.find((c) => c.host === o.host);
            return (
              <tr
                key={`${o.host}|${o.jvm}`}
                className="border-t"
                style={{ borderColor: 'var(--border-subtle)' }}
                data-eylem={o.eylem}
              >
                <td className={`${TD} font-mono font-semibold`}>{o.host}</td>
                <td className={`${TD} font-mono`}>{o.jvm}</td>
                <td className={TD}>
                  {kopya?.durum === 'calisiyor' ? 'çalışıyor' : 'kapalı'} · auto-start{' '}
                  {o.autoStart === 'true' ? 'açık' : o.autoStart === 'false' ? 'kapalı' : '?'}
                </td>
                <td
                  className={`${TD} font-semibold`}
                  style={o.eylem === 'ATLA' ? MUTED : { color: 'var(--status-danger-text)' }}
                >
                  {EYLEM_ETIKETI[o.eylem]}
                </td>
                <td className={TD}>
                  {o.eylem === 'DURDUR_VE_KAPAT' ? <TrafikHucresi t={o.trafik} /> : '—'}
                </td>
                <td className={TD} style={MUTED}>
                  {o.neden}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

const isNo = (n: number | null) => (n == null ? '—' : `#${n}`);

/** İş görünümü: öğe öğe durum (AWX iş numaraları), dokunulmazlar, sonuç özeti. */
function IsOgeleri({
  ogeler,
  gruplar,
  toplu
}: Readonly<{ ogeler: ShKopyaKapatOge[]; gruplar: ShKopyaKapatGrup[]; toplu: boolean }>) {
  const dokunulmaz = gruplar.flatMap((g) =>
    g.dokunulmaz.map((x) => `${toplu ? `${g.app}: ` : ''}${x.host} ${x.jvm} (${x.neden})`)
  );
  return (
    <div className="space-y-2">
      <div
        className="overflow-x-auto rounded-lg border"
        style={{ borderColor: 'var(--border-subtle)' }}
      >
        <table className="w-full text-xs" data-testid="kk-ogeler">
          <caption className="sr-only">Kopya kapatma öğeleri</caption>
          <thead style={{ background: 'var(--bg-elevated)', color: 'var(--text-secondary)' }}>
            <tr>
              <th className={TH}>#</th>
              {toplu && <th className={TH}>Uygulama</th>}
              <th className={TH}>Sunucu</th>
              <th className={TH}>Kopya</th>
              <th className={TH}>Eylem</th>
              <th className={TH}>Durum</th>
              <th className={TH}>Trafik (7 gün)</th>
              <th className={TH}>AWX (plan / durdur / auto-start / tarama)</th>
              <th className={TH}>Neden</th>
            </tr>
          </thead>
          <tbody>
            {ogeler.map((o) => {
              const d = OGE_DURUMU[o.durum] || { etiket: o.durum, ton: 'notr' };
              return (
                <tr
                  key={o.id}
                  className="border-t"
                  style={{ borderColor: 'var(--border-subtle)' }}
                  data-durum={o.durum}
                >
                  <td className={`${TD} tabular-nums`}>{o.sira}</td>
                  {toplu && <td className={`${TD} font-mono`}>{o.app || '?'}</td>}
                  <td className={`${TD} font-mono font-semibold`}>{o.host}</td>
                  <td className={`${TD} font-mono`}>{o.jvm}</td>
                  <td className={TD}>{EYLEM_ETIKETI[o.eylem]}</td>
                  <td className={`${TD} font-semibold`} style={{ color: TON_RENGI[d.ton] }}>
                    {d.etiket}
                  </td>
                  <td className={TD}>
                    {o.eylem === 'DURDUR_VE_KAPAT' ? <TrafikHucresi t={o.trafik} /> : '—'}
                  </td>
                  <td className={`${TD} font-mono tabular-nums`} style={MUTED}>
                    {[o.planJobId, o.durdurmaJobId, o.fixJobId, o.taramaJobId]
                      .map(isNo)
                      .join(' / ')}
                    {o.stopState || o.killResult ? (
                      <div>{[o.stopState, o.killResult].filter(Boolean).join(' · ')}</div>
                    ) : null}
                  </td>
                  <td className={TD} style={MUTED}>
                    {o.neden || ''}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {dokunulmaz.length > 0 && (
        <div className="text-xs" style={MUTED} data-testid="kk-dokunulmaz">
          Dokunulmaz: {dokunulmaz.join(', ')}
        </div>
      )}
    </div>
  );
}

/** Bitmiş işin özeti (saf sayım; test edilir). */
export function sonucOzeti(ogeler: Pick<ShKopyaKapatOge, 'durum'>[]) {
  const say = (d: ShKopyaKapatOgeDurum) => ogeler.filter((o) => o.durum === d).length;
  return {
    kapandi: say('KAPANDI'),
    kapanmadi: say('KAPANMADI'),
    fail: say('FAIL'),
    atlandi: say('ATLANDI'),
    dustu: say('DUSTU'),
    iptal: say('IPTAL'),
    yarim: say('YARIM_KALDI')
  };
}

/**
 * Bitmiş işin sonuç tonu (saf): başarısız / kapanmadı / yarım kaldı -> kötü; yalnız atlanan / düşen kopya varsa
 * uyarı (iş "kapandı 0" ile bitebilir ve uygulama hâlâ çalışan kopyaya sahip olabilir: sessiz başarı yok).
 */
export function sonucTonu(oz: ReturnType<typeof sonucOzeti>): 'kotu' | 'uyari' | 'notr' {
  if (oz.fail || oz.kapanmadi || oz.yarim) {
    return 'kotu';
  }
  if (oz.atlandi || oz.dustu) {
    return 'uyari';
  }
  return 'notr';
}

interface PencereDurumu {
  tur: 'plan' | 'uygula';
  /** Sunucu prod saydı (ekran saymadıysa da): pencere prod kutusu + adla yeniden açılır. */
  prodZorla?: boolean;
  uyari?: string;
  /** Toplu prod reddinde sunucunun saydığı PROD grup sayısı: ifade bununla istenir (ekranın listesi bayat olabilir). */
  prodSayisi?: number;
}

export default function KopyaKapatPaneli({
  grup,
  topluGruplar = null,
  isId,
  aktifPasif,
  onIsAcildi,
  onIsDurumu,
  onBitti,
  onKapat
}: Readonly<{
  /** Önizleme için seçilen satır (isId yokken). */
  grup: ShKopyaGrubu | null;
  /** Toplu önizleme: tablodan seçilen UYGUN gruplar (isId yokken; verilirse grup yok sayılır). */
  topluGruplar?: ShKopyaGrubu[] | null;
  /** İzlenen iş (oluşturulmuş ya da sunucunun aktif işi). */
  isId: number | null;
  aktifPasif: string;
  onIsAcildi: (id: number) => void;
  onIsDurumu: (is: ShTopluIs | null) => void;
  /** İş bitti (terminal): Kopya Durumu tazelenir. */
  onBitti: () => void;
  onKapat: () => void;
}>) {
  const gorunur = useSekmeGorunur();
  const { onayla, onayPenceresi } = useOnay();
  const [is, setIs] = useState<ShTopluIs | null>(null);
  const [isGrup, setIsGrup] = useState<ShKopyaKapatGrup | null>(null);
  const [isGruplar, setIsGruplar] = useState<ShKopyaKapatGrup[]>([]);
  const [isToplu, setIsToplu] = useState(false);
  const [ogeler, setOgeler] = useState<ShKopyaKapatOge[]>([]);
  const [mesaj, setMesaj] = useState('');
  const [gonderiliyor, setGonderiliyor] = useState(false);
  const [pencere, setPencere] = useState<PencereDurumu | null>(null);
  const [simdi, setSimdi] = useState(() => Date.now());
  const oncekiDurum = useRef<string | null>(null);

  const izlenenMi = useIzlenenMi(isId);
  const durumOku = useCallback(
    async (id: number) => {
      const r = await serverHubApi.kopyaKapatDurum(id);
      if (!izlenenMi(id)) {
        return null;
      }
      if (!r.ok || !r.is) {
        return r.message || 'Sunucu hatası.';
      }
      setIs(r.is);
      setIsGrup(r.grup ?? null);
      setIsGruplar(r.gruplar ?? (r.grup ? [r.grup] : []));
      setIsToplu(r.toplu === true);
      setOgeler(r.ogeler || []);
      onIsDurumu(r.is);
      const once = oncekiDurum.current;
      oncekiDurum.current = r.is.durum;
      if (once && KK_AKTIF.has(once) && !KK_AKTIF.has(r.is.durum)) {
        onBitti();
      }
      return null;
    },
    [izlenenMi, onIsDurumu, onBitti]
  );

  useEffect(() => {
    setOgeler([]);
    oncekiDurum.current = null;
  }, [isId]);
  const ilkOkuma = useIlkDurumOkuma(isId, durumOku);

  const gosterilenIs = is && is.id === isId ? is : null;
  const yuruyor =
    !!gosterilenIs &&
    (YURUYEN.has(gosterilenIs.durum) ||
      (gosterilenIs.durum === 'YARIM_KALDI' && ogeler.some((o) => SUREN_OGE.has(o.durum))));
  const onayBekliyor = gosterilenIs?.durum === 'PLAN_HAZIR';
  useTopluYoklama({
    gorunur,
    izlenen: isId,
    yuruyor,
    onayBekliyor,
    durumOku,
    yoklamaMs: YOKLAMA_MS,
    planYoklamaMs: PLAN_YOKLAMA_MS
  });
  useEffect(() => {
    if (!onayBekliyor) {
      return undefined;
    }
    const t = setInterval(() => setSimdi(Date.now()), 1000);
    return () => clearInterval(t);
  }, [onayBekliyor]);
  const kalanMs = planKalanMs(onayBekliyor, gosterilenIs?.planBitisAt, PLAN_GECERLILIK_MS, simdi);
  const planDoldu = kalanMs != null && kalanMs <= 0;

  // Toplu: önizlemede seçilen gruplar, işte sunucunun toplu işareti.
  const secilen: ShKopyaGrubu[] = topluGruplar ?? (grup ? [grup] : []);
  const toplu = isId == null ? topluGruplar != null : isToplu;
  const k = toplu ? undefined : grup?.kapat;
  const gecen = ogeler.filter((o) => o.durum === 'PLAN_GECTI');
  const prodAnahtar = new Set(isGruplar.filter((g) => g.prod).map((g) => g.anahtar));
  // Prod grup sayısı: önizlemede seçimdeki, onayda plandan geçen (sunucu aynı sayıyı ister), işte tüm gruplar.
  const prodSayisi =
    isId == null
      ? (pencere?.prodSayisi ?? secilen.filter((g) => g.kapat?.prod).length)
      : pencere?.tur === 'uygula'
        ? new Set(gecen.filter((o) => prodAnahtar.has(o.anahtar ?? null)).map((o) => o.anahtar))
            .size
        : prodAnahtar.size;
  const topluAd = (gs: { app: string | null }[]) =>
    `${fmtNumber(gs.length)} grup (${gs.map((g) => g.app || '?').join(', ')})`;
  const app = toplu
    ? topluAd(isId == null ? secilen : isGruplar)
    : isId == null
      ? (grup?.app ?? '')
      : (isGrup?.app ?? '');
  const prod = toplu ? prodSayisi > 0 : isId == null ? !!k?.prod : !!isGrup?.prod;
  const topluOgeler = secilen.flatMap((g) => g.kapat?.ogeler || []);
  const topluOzet = secilen.reduce(
    (t, g) => ({
      durdur: t.durdur + (g.kapat?.ozet.durdur ?? 0),
      autostartKapat: t.autostartKapat + (g.kapat?.ozet.autostartKapat ?? 0),
      dokunulmaz: t.dokunulmaz + (g.kapat?.ozet.dokunulmaz ?? 0)
    }),
    { durdur: 0, autostartKapat: 0, dokunulmaz: 0 }
  );

  const olustur = async (prodOnay: boolean, onayAdi: string) => {
    if (!secilen.length) {
      return;
    }
    setGonderiliyor(true);
    setMesaj('');
    const baslangic = Date.now();
    try {
      const r = await serverHubApi.kopyaKapatOlustur(
        toplu ? secilen.map((g) => g.anahtar) : secilen[0].anahtar,
        prodOnay ? { prodOnay: true, onayAdi } : undefined
      );
      if (r.ok && r.id != null) {
        onIsAcildi(r.id);
      } else if (kopyaProdRedMi(r)) {
        setPencere({
          tur: 'plan',
          prodZorla: true,
          uyari: `Sunucu prod onayını reddetti: ${r.message || r.code}`,
          prodSayisi: typeof r.prodGrupSayisi === 'number' ? r.prodGrupSayisi : undefined
        });
      } else {
        setMesaj(r.message || 'Kopya kapatma işi açılamadı.');
      }
    } catch (e) {
      const m = e instanceof Error ? e.message : String(e);
      if (kopyaProdRedMi(e)) {
        setPencere({ tur: 'plan', prodZorla: true, uyari: `Sunucu prod onayını reddetti: ${m}` });
        return;
      }
      // Sonucu belirsiz istek: iş açılmış olabilir; aktif işi oku (yeniden göndermeden önce).
      let acilan: ShTopluIs | null = null;
      try {
        const l = await serverHubApi.kopyaKapatListe();
        const a = l.ok ? l.aktif : null;
        if (a && (!a.createdAt || new Date(a.createdAt).getTime() >= baslangic - 60000)) {
          acilan = a;
        }
      } catch {
        // okunamadı: mesaj aşağıda söyler
      }
      if (acilan) {
        onIsAcildi(acilan.id);
      }
      setMesaj(
        acilan
          ? `İstek sonucu belirsiz (${m}); açılmış iş #${acilan.id} gösteriliyor.`
          : `İstek sonucu belirsiz (${m}). Yeniden göndermeden önce listeyi yenileyin.`
      );
    } finally {
      setGonderiliyor(false);
    }
  };

  /** Onay / iptal sonrası okuma: düşerse sebep panelde yazar. */
  const sonucuOku = async (id: number) => {
    const hata = await durumOku(id);
    if (hata) {
      setMesaj(hata);
    }
  };

  const onayGonder = async (prodOnay: boolean, onayAdi: string) => {
    if (!gosterilenIs || gosterilenIs.durum !== 'PLAN_HAZIR') {
      return;
    }
    const id = gosterilenIs.id;
    setGonderiliyor(true);
    setMesaj('');
    try {
      const r = await serverHubApi.kopyaKapatOnayla(
        id,
        prodOnay ? { prodOnay: true, onayAdi } : undefined
      );
      if (!r.ok && kopyaProdRedMi(r)) {
        setPencere({
          tur: 'uygula',
          prodZorla: true,
          uyari: `Sunucu prod onayını reddetti: ${r.message || r.code}`
        });
      } else if (!r.ok) {
        setMesaj(r.message || 'Onay verilemedi.');
      }
      await sonucuOku(id);
    } catch (e) {
      const m = e instanceof Error ? e.message : String(e);
      if (kopyaProdRedMi(e)) {
        setPencere({ tur: 'uygula', prodZorla: true, uyari: `Sunucu prod onayını reddetti: ${m}` });
      } else {
        setMesaj(m);
      }
      await durumOku(id).catch(() => {});
    } finally {
      setGonderiliyor(false);
    }
  };

  const iptalEt = async () => {
    if (!gosterilenIs) {
      return;
    }
    if (
      !(await onayla({
        baslik: 'Kopya kapatma işini iptal et',
        metin:
          gosterilenIs.durum === 'CALISIYOR'
            ? 'Yeni kopyaya geçilmez; şu an süren AWX işi iptal EDİLMEZ, bitmesi beklenir ve sonucu yazılır.'
            : 'Plan iptal edilir; hiçbir JVM’e dokunulmaz.',
        onayMetni: 'İptal et',
        iptalMetni: 'Devam etsin',
        tehlikeli: true
      }))
    ) {
      return;
    }
    try {
      const r = await serverHubApi.kopyaKapatIptal(gosterilenIs.id);
      if (!r.ok) {
        setMesaj(r.message || 'İptal edilemedi.');
      }
      await sonucuOku(gosterilenIs.id);
    } catch (e) {
      setMesaj(e instanceof Error ? e.message : String(e));
    }
  };

  const pencereOnayla = (prodOnay: boolean, onayAdi: string) => {
    const p = pencere;
    setPencere(null);
    if (!p) {
      return;
    }
    if (p.tur === 'plan') {
      void olustur(prodOnay, onayAdi);
    } else {
      void onayGonder(prodOnay, onayAdi);
    }
  };

  // Pencere kapsamı: önizlemede satır kararı, onayda plandan geçen öğeler.
  const kapsam: TrafikOgesi[] =
    pencere?.tur === 'uygula'
      ? gecen
      : (toplu ? topluOgeler : k?.ogeler || []).filter((o) => o.eylem !== 'ATLA');
  const durdurSayisi = kapsam.filter((o) => o.eylem === 'DURDUR_VE_KAPAT').length;
  const bitti = !!gosterilenIs && !KK_AKTIF.has(gosterilenIs.durum);
  const oz = sonucOzeti(ogeler);
  const durdurVar = durdurSayisi || (toplu ? topluOzet.durdur : (k?.ozet.durdur ?? 0));
  const baslik = `${toplu ? 'Toplu ' : ''}${durdurVar ? (toplu ? 'durdur' : 'Durdur') + ' + auto-start kapat' : (toplu ? 'auto-start' : 'Auto-start') + ' kapat'} — ${app}`;
  const kapsamAnahtari = (o: TrafikOgesi & { app?: string | null }) =>
    `${o.host}|${o.jvm}|${o.app ?? ''}`;

  return (
    <section
      className="rounded-xl border p-4 space-y-3"
      style={{ borderColor: 'var(--border-subtle)', background: 'var(--bg-surface)' }}
      aria-label="Kopya kapatma"
      data-testid="kopya-kapat-paneli"
    >
      {onayPenceresi}
      <ProdOnayPenceresi
        acik={pencere !== null}
        baslik={pencere?.tur === 'uygula' ? `${baslik} — uygula` : `${baslik} — plan`}
        onayMetni={pencere?.tur === 'uygula' ? 'Onayla ve uygula' : 'Planla'}
        prodVar={prod || !!pencere?.prodZorla}
        prodMetni={toplu ? KOPYA_TOPLU_PROD_ONAY_METNI : KOPYA_PROD_ONAY_METNI}
        adGerekli={toplu ? topluProdIfadesi(Math.max(prodSayisi, 1)) : app}
        adIfade={toplu}
        uyari={pencere?.uyari}
        onIptal={() => setPencere(null)}
        onOnayla={pencereOnayla}
        aciklama={
          <p>
            {pencere?.tur === 'uygula'
              ? `${fmtNumber(kapsam.length)} kopya sırayla: önce çalışanlar durdurulur (${fmtNumber(durdurSayisi)}), durduğu kanıtlanınca auto-start kapatılır; sonra kapalı kopyaların auto-start’ı kapatılır.`
              : `Önce ${toplu ? 'seçilen grupların' : 'grubun'} tüm sunucuları salt okunur yeniden taranır; hiçbir JVM’e dokunulmaz. Uygulama için plandan sonra ayrıca onay istenir.`}
          </p>
        }
      >
        {toplu && prodSayisi > 0 && (
          <p className="text-xs font-semibold" data-testid="kk-toplu-prod-sayisi">
            Kapsamda {fmtNumber(prodSayisi)} PROD grup var.
          </p>
        )}
        <TrafikUyarisi ogeler={kapsam} />
        <ul className="text-[12px] font-mono" data-testid="kk-onay-kapsam">
          {kapsam.map((o) => (
            <li key={kapsamAnahtari(o)}>
              {o.host} {o.jvm}: {EYLEM_ETIKETI[o.eylem]}
            </li>
          ))}
        </ul>
      </ProdOnayPenceresi>

      {gosterilenIs ? (
        <TopluIsBasligi
          is={gosterilenIs}
          baslik={`Kopya kapatma #${gosterilenIs.id} — ${app}`}
          rozet={
            <span className="text-[11px] font-semibold" data-testid="kk-is-durumu">
              {IS_ETIKETI[gosterilenIs.durum] || gosterilenIs.durum}
              {prod && (
                <>
                  {' '}
                  <ProdRozeti />
                </>
              )}
            </span>
          }
          onayMetni="Onayla ve uygula"
          gecen={gecen.length}
          gonderiliyor={gonderiliyor}
          planDoldu={planDoldu}
          onOnay={() => setPencere({ tur: 'uygula' })}
          onIptal={() => void iptalEt()}
        />
      ) : toplu ? (
        <div className="flex items-center gap-2 flex-wrap">
          <h2 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
            {baslik}
          </h2>
          {prod && <ProdRozeti />}
        </div>
      ) : (
        grup &&
        k && (
          <div className="flex items-center gap-2 flex-wrap">
            <h2 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
              {baslik}
            </h2>
            <span style={MUTED} className="text-xs">
              {grup.env} · JBoss {grup.gen} · çalışan {grup.running} / {grup.total}
            </span>
            {k.prod && <ProdRozeti />}
          </div>
        )
      )}

      {mesaj && (
        <div role="alert" className="rounded-lg border px-3 py-2 text-xs" style={KIRMIZI}>
          {mesaj}
        </div>
      )}
      {!gosterilenIs && ilkOkuma.hata && (
        <LoadError
          compact
          testId="toplu-is-okunamadi"
          title={`Kopya kapatma #${isId} okunamadı`}
          message={ilkOkuma.hata}
          onRetry={ilkOkuma.yenidenOku}
        />
      )}

      {isId == null && toplu && secilen.length > 0 && (
        <>
          <p className="text-xs" style={MUTED} data-testid="kk-toplu-ozet">
            {fmtNumber(secilen.length)} grup: durdurulacak {fmtNumber(topluOzet.durdur)}, yalnız
            auto-start kapatılacak {fmtNumber(topluOzet.autostartKapat)}, dokunulmaz{' '}
            {fmtNumber(topluOzet.dokunulmaz)} kopya
            {prodSayisi > 0 ? ` · ${fmtNumber(prodSayisi)} PROD grup (ek onay istenir)` : ''}.
          </p>
          <TrafikUyarisi ogeler={topluOgeler} />
          <Uyarilar durdur={topluOzet.durdur} aktifPasif={aktifPasif} toplu />
          {secilen.map((g) => (
            <div key={g.anahtar} className="space-y-1" data-testid="kk-toplu-grup">
              <div className="flex items-center gap-2 flex-wrap text-xs">
                <span className="font-mono font-semibold" style={{ color: 'var(--text-primary)' }}>
                  {g.app}
                </span>
                <span style={MUTED}>
                  {g.env} · JBoss {g.gen} · çalışan {g.running} / {g.total}
                </span>
                {g.kapat?.prod && <ProdRozeti />}
              </div>
              <Onizleme g={g} />
            </div>
          ))}
          <div className="flex items-center gap-2">
            <button
              type="button"
              className={BTN}
              style={btnStil(true)}
              disabled={gonderiliyor || secilen.some((g) => g.kapat?.durum !== 'UYGUN')}
              onClick={() => setPencere({ tur: 'plan' })}
            >
              Planla — önizleme taraması ({fmtNumber(secilen.length)} grup,{' '}
              {fmtNumber(topluOgeler.filter((o) => o.eylem !== 'ATLA').length)} JVM)
            </button>
            <button type="button" className={BTN} style={btnStil()} onClick={onKapat}>
              Kapat
            </button>
          </div>
        </>
      )}

      {isId == null && !toplu && grup && k && (
        <>
          <p className="text-xs" style={MUTED}>
            Durdurulacak {fmtNumber(k.ozet.durdur)}, yalnız auto-start kapatılacak{' '}
            {fmtNumber(k.ozet.autostartKapat)}, dokunulmaz {fmtNumber(k.ozet.dokunulmaz)} kopya.
          </p>
          <TrafikUyarisi ogeler={k.ogeler} />
          <Uyarilar durdur={k.ozet.durdur} aktifPasif={aktifPasif} />
          <Onizleme g={grup} />
          <div className="flex items-center gap-2">
            <button
              type="button"
              className={BTN}
              style={btnStil(true)}
              disabled={gonderiliyor || k.durum !== 'UYGUN'}
              onClick={() => setPencere({ tur: 'plan' })}
            >
              Planla — önizleme taraması (
              {fmtNumber(k.ogeler.filter((o) => o.eylem !== 'ATLA').length)} JVM)
            </button>
            <button type="button" className={BTN} style={btnStil()} onClick={onKapat}>
              Kapat
            </button>
          </div>
        </>
      )}

      {gosterilenIs && (
        <>
          {onayBekliyor && kalanMs != null && (
            <p className="text-xs" style={planDoldu ? { color: 'var(--status-danger)' } : MUTED}>
              {planDoldu
                ? 'Plan süresi doldu: yeniden planlayın.'
                : `Onay için kalan süre: ${Math.floor(kalanMs / 60000)} dk ${Math.floor((kalanMs % 60000) / 1000)} sn`}
            </p>
          )}
          {gosterilenIs.hata && (
            <div role="alert" className="rounded-lg border px-3 py-2 text-xs" style={KIRMIZI}>
              {gosterilenIs.hata}
            </div>
          )}
          {!bitti && <TrafikUyarisi ogeler={ogeler} />}
          <IsOgeleri ogeler={ogeler} gruplar={isGruplar} toplu={isToplu} />
          {bitti && (
            <div
              className="rounded-lg border px-3 py-2 text-xs"
              data-testid="kk-sonuc"
              role="status"
              data-ton={sonucTonu(oz)}
              style={
                {
                  kotu: KIRMIZI,
                  uyari: SARI,
                  notr: { borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }
                }[sonucTonu(oz)]
              }
            >
              Sonuç: kapandı {oz.kapandi}, kapanmadı {oz.kapanmadi}, başarısız {oz.fail}, atlandı{' '}
              {oz.atlandi}, düştü {oz.dustu}, iptal {oz.iptal}, yarım kaldı {oz.yarim}.
              {sonucTonu(oz) === 'uyari' &&
                ' Atlanan / düşen kopya var: uygulama hâlâ çalışan kopyaya sahip olabilir — Kopya Durumu’nu yenileyip bakın.'}
            </div>
          )}
          {bitti && (
            <button type="button" className={BTN} style={btnStil()} onClick={onKapat}>
              Kapat
            </button>
          )}
        </>
      )}
    </section>
  );
}
