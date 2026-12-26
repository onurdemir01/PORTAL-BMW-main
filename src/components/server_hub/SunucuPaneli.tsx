// src/components/server_hub/SunucuPaneli.tsx — Bulgular › sunucuya tıklayınca açılan panel (2026-11-06).
//
// Kullanıcı: "bulgular ekranında bir sunucuya tıklanırsa da ui simple aksiyona yönelik ve açılır kapanır
// şekilde detay gösteren gerçek sonuç gösteren şekilde olsun". Bölümler açılır-kapanır; yalnız "Ne
// yapmalı" açık başlar. Her değer kaynağıyla (Server Hub taraması / Uygulama Envanteri) ve tarihiyle.
// Zincir: JVM → bağlı EAR (domain.xml / host.xml) → web sunucusu (aynı makine ya da ayrı) → trafik.
// 2026-11-07: üstte özet kartları (her kart kendi bölümünü açar), "Sonraki adım" düğmeleri, zincir kartı
// önce tek satır rozet; Sunucular › Ayrıntı penceresinin "Özet" sekmesi de bu paneldir (detay verilir).
import React, { useId, useMemo, useState } from 'react';
import {
  serverHubApi,
  type ShEtiketKurali,
  type ShFinding,
  type ShFix,
  type ShHostDetail,
  type ShRetireEtiketHer,
  type ShRetireSonuc,
  type ShSeverity
} from '@/api/serverHubApi';
import { useAsyncEffect } from '@/hooks/useAsyncEffect';
import { fmtDateTime, fmtNumber } from '@/utils/datetime';
import LoadError from '@/components/common/LoadError';
import { LoadingLogo } from '@/components/common/LoadingLogo';
import { SeviyeRozeti } from './KurallarTab';
import { BTN, btnStil, EtiketAyrinti, EtiketRozeti, KomutSatiri } from './RetireEtiketleri';
import { useKodAdi, useKodGorunur } from './kodGorunurlugu';
import {
  ETIKET_SEVIYE,
  KONTROL_DURUM,
  bulgudanJvm,
  deploymentMetni,
  dogrulamaAdimlari,
  earDurumMetni,
  hostEtiketleri,
  konuMetni,
  retirementUygulamasi,
  zincirKartlari
} from './retireEtiket';
import DurumRozeti from './DurumRozeti';
import { kullanimDurumu, surecMetni, utcMs } from './earEnvanter';
import type { EarKullanim } from '@/api/earEnvanterApi';
import { isMetni, type AutoStartIsDurumu } from './autoStartIsi';
import AnalizRozeti, { sunucuAnahtari } from './AnalizRozeti';
import { ozetKartlari, zincirRozetleri, type BolumId } from './sunucuOzet';
import { jvmNesilEtiketi, jvmSayisiMetni } from './jvmNesil';
import { IsDugmesi } from '@/components/common/IsDugmesi';
import { taraIsi } from './taraIsi';

const SIRA: Record<ShSeverity, number> = { danger: 3, warning: 2, info: 1, ok: 0 };

/**
 * JVM'e bağlı olmayan EAR'ın dizin kullanımı (2026-11-17, ODCRPAP01: domain.xml'de olmayan EAR'da canlı
 * Node.js). Referans Uygulama Envanteri'nin tarama anı; ölçülmediyse bunu söyler ("kullanılmıyor" denmez).
 */
export function BagsizKullanim({
  k,
  taramaMs
}: Readonly<{
  k: EarKullanim | null | undefined;
  taramaMs: number | null;
}>) {
  const [acilis] = useState(() => Date.now());
  const d = kullanimDurumu(k, taramaMs ?? acilis);
  if (!k || !d) {
    return (
      <span className="ml-2" data-testid="bagsiz-kullanim">
        <DurumRozeti
          metin="kullanım ölçülmedi"
          ton="uyari"
          title="Eski tarayıcı: dizin kullanımı ölçülmedi"
        />
      </span>
    );
  }
  return (
    <span className="ml-2" data-testid="bagsiz-kullanim">
      <DurumRozeti metin={d.etiket} ton={d.ton === 'bilgi' ? 'notr' : d.ton} title={d.aciklama} />
      {k.surecler.length > 0 && (
        <span className="ml-2">{k.surecler.slice(0, 3).map(surecMetni).join(', ')}</span>
      )}
      {k.son_yazma != null && (
        <span className="ml-2">son yazma {fmtDateTime(k.son_yazma * 1000)}</span>
      )}
    </span>
  );
}

function Bolum({
  baslik,
  acik,
  onAcik,
  domId,
  children,
  testId
}: Readonly<{
  baslik: React.ReactNode;
  acik: boolean;
  onAcik: (acik: boolean) => void;
  domId: string;
  children: React.ReactNode;
  testId?: string;
}>) {
  return (
    <details
      id={domId}
      open={acik}
      onToggle={(e) => onAcik(e.currentTarget.open)}
      className="rounded-lg border scroll-mt-4"
      style={{ borderColor: 'var(--border-subtle)', background: 'var(--bg-surface)' }}
      data-testid={testId}
    >
      <summary className="cursor-pointer px-3 py-2 text-xs font-semibold select-none">
        {baslik}
      </summary>
      <div className="px-3 pb-3 pt-1 space-y-2 text-xs">{children}</div>
    </details>
  );
}

/** "R1 · Kapalı + auto-start açık + trafik yok" — kod tek başına anlamsız; adıyla birlikte. */
// Kodlar kapaliyken (Bulgular > "Kodlari goster", 2026-11-11) yalniz ad; adi bilinmiyorsa kod kalir.
const kurallarMetni = (kodlar: string[], kurallar: ShEtiketKurali[], kodGoster = true) =>
  kodlar
    .map((k) => {
      const ad = kurallar.find((x) => x.kural === k)?.ad || '';
      return kodGoster || !ad ? `${k} · ${ad}`.replace(/ · $/, '') : ad;
    })
    .join(' + ');

/** Etiket satiri: ayrinti (eslenik kopyalar) YALNIZ acilinca cizilir ve indirilir. */
function AcilirEtiket({
  e,
  kurallar,
  onDegisti,
  onRetirementAc
}: Readonly<{
  e: ShRetireEtiketHer;
  kurallar: ShEtiketKurali[];
  onDegisti: () => void;
  onRetirementAc?: (uygulama: string, not: string) => void;
}>) {
  const [acik, setAcik] = useState(false);
  const kodGoster = useKodGorunur();
  return (
    <details
      className="rounded border px-2 py-1"
      style={{ borderColor: 'var(--border-subtle)' }}
      onToggle={(x) => setAcik(x.currentTarget.open)}
    >
      <summary className="cursor-pointer flex flex-wrap items-center gap-2">
        <EtiketRozeti b={ETIKET_SEVIYE[e.seviye]} kucuk />
        <span className="font-mono text-[11px]">{konuMetni(e)}</span>
        <span style={{ color: 'var(--text-muted)' }}>
          {kurallarMetni(e.kurallar, kurallar, kodGoster)} · {e.ortam} · {e.hostlar.length} sunucu
        </span>
        <EtiketRozeti b={KONTROL_DURUM[e.durum]} kucuk />
      </summary>
      {acik && (
        <div className="mt-2">
          <EtiketAyrinti
            e={e}
            kurallar={kurallar}
            onDegisti={onDegisti}
            onRetirementAc={onRetirementAc}
          />
        </div>
      )}
    </details>
  );
}

export default function SunucuPaneli({
  host,
  retire,
  retireHata,
  onEtiketDegisti,
  onRetirementAc,
  onAutoStart,
  asBusy,
  detay,
  onTara
}: Readonly<{
  host: string;
  retire: ShRetireSonuc | null;
  /** Etiketler okunamadıysa sebebi (son okuma; '' = okundu ya da okunuyor). */
  retireHata: string;
  onEtiketDegisti: () => void;
  onRetirementAc?: (uygulama: string, not: string) => void;
  onAutoStart?: (f: { host: string; code: string; fix: ShFix }) => void;
  /** Süren auto-start işleri (autoStartIsi.ts; anahtar `${host}|${gen}|${jvm}`): iş bitene kadar düğme meşgul. */
  asBusy?: ReadonlyMap<string, AutoStartIsDurumu> | null;
  /** Ayrıntı zaten okunduysa (Ayrıntı penceresi): panel yeniden istemez. */
  detay?: ShHostDetail | null;
  /** "Yeniden tara" düğmesi (verilmezse düğme yok). */
  onTara?: (host: string) => Promise<void> | void;
}>) {
  const kodGoster = useKodGorunur();
  const kodAdi = useKodAdi();
  // Dogrulama adimi basligi: bulgu kodu ya da "R1 · ad"; kodlar kapaliyken okunur ad.
  const adimBasligi = (b: string) =>
    kodGoster ? b : /^R\d+ · /.test(b) ? b.replace(/^R\d+ · /, '') : kodAdi(b);
  const [yuklenen, setD] = useState<ShHostDetail | null>(null);
  const [hata, setHata] = useState('');
  const [tazele, setTazele] = useState(0);
  // Bölümler kontrollü: özet kartı / sonraki adım bir bölümü açıp oraya kaydırır. Yalnız "Ne yapmalı" açık başlar.
  const [acik, setAcik] = useState<Partial<Record<BolumId, boolean>>>({ neYapmali: true });
  const kok = useId();
  const domId = (b: BolumId) => `${kok}-${b}`;
  const bolumProps = (b: BolumId) => ({
    acik: !!acik[b],
    onAcik: (v: boolean) => setAcik((a) => (!!a[b] === v ? a : { ...a, [b]: v })),
    domId: domId(b)
  });
  const bolumeGit = (b: BolumId) => {
    setAcik((a) => ({ ...a, [b]: true }));
    document.getElementById(domId(b))?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' });
  };
  const d = detay ?? yuklenen;
  useAsyncEffect(
    async (alive) => {
      if (detay) {
        return;
      }
      try {
        const r = await serverHubApi.host(host);
        if (!alive()) {
          return;
        }
        setHata('');
        if (r.ok) {
          setD(r.host);
        } else {
          setHata(r.message || 'Sunucu ayrıntısı alınamadı.');
        }
      } catch (e) {
        if (alive()) {
          setHata(e instanceof Error ? e.message : String(e));
        }
      }
    },
    [host, tazele, detay ? 1 : 0]
  );
  const etiketler = useMemo(() => hostEtiketleri(retire?.etiketler, host), [retire, host]);
  const bulgular = useMemo(
    () => (d ? [...d.findings].sort((a, b) => SIRA[b.severity] - SIRA[a.severity]) : []),
    [d]
  );
  if (hata) {
    return (
      <LoadError
        title={`${host} ayrıntısı okunamadı`}
        message={hata}
        onRetry={() => setTazele((n) => n + 1)}
      />
    );
  }
  if (!d) {
    return (
      <div className="py-6 flex justify-center">
        <LoadingLogo />
      </div>
    );
  }
  const { kartlar, bagsizEarlar } = zincirKartlari(d);
  const autoStartlar = bulgular.filter(
    (f): f is ShFinding & { fix: ShFix } =>
      !!f.fix && (f.fix.action === 'jboss_autostart_on' || f.fix.action === 'jboss_autostart_off')
  );
  const kritik = bulgular.filter((f) => f.severity === 'danger');
  const adimlar = dogrulamaAdimlari(bulgular, etiketler, retire?.kurallar || [], bulgudanJvm);
  const kaynak = `Server Hub taraması ${d.scanDate || '?'}${d.fresh === false ? ' (bayat)' : ''}`;
  const kartlarOzet = ozetKartlari(d, retire ? etiketler : null, !!retireHata);
  const etiketYokken = retireHata ? 'okunamadı' : '…';
  return (
    <div className="space-y-2" data-testid="sunucu-paneli">
      {/* OZET KARTLARI: her kart kendi bolumunu acar ve oraya kaydirir. */}
      <div
        className="grid gap-2 grid-cols-2 sm:grid-cols-3 lg:grid-cols-5"
        role="group"
        aria-label="Özet"
        data-testid="ozet-kartlari"
      >
        {kartlarOzet.map((k) => (
          <button
            key={k.id}
            type="button"
            onClick={() => bolumeGit(k.bolum)}
            title={k.title}
            aria-label={`${k.baslik}: ${k.deger}`}
            className="text-left rounded-lg border px-2.5 py-1.5"
            style={{ borderColor: 'var(--border-subtle)', background: 'var(--bg-surface)' }}
          >
            <span className="block text-[10px]" style={{ color: 'var(--text-muted)' }}>
              {k.baslik}
            </span>
            <DurumRozeti metin={k.deger} ton={k.ton} />
          </button>
        ))}
      </div>
      {/* RETIREMENT ANALIZI: ayni karar, analiz sekmesiyle tek kaynak (salt okuma). */}
      <AnalizRozeti anahtar={sunucuAnahtari(host)} />
      <Bolum baslik="Ne yapmalı" {...bolumProps('neYapmali')} testId="bolum-ne-yapmali">
        <div style={{ color: 'var(--text-muted)' }}>
          {kaynak} · {earDurumMetni(d.ear)}
        </div>
        {(onTara || adimlar.length > 0 || etiketler.length > 0) && (
          <div className="flex flex-wrap items-center gap-2" data-testid="sonraki-adim">
            <span style={{ color: 'var(--text-muted)' }}>Sonraki adım:</span>
            {onTara && (
              <IsDugmesi
                anahtar={taraIsi([host]).anahtar}
                className={BTN}
                style={btnStil()}
                onBaslat={() => onTara(host)}
              >
                Yeniden tara
              </IsDugmesi>
            )}
            {adimlar.length > 0 && (
              <button
                type="button"
                className={BTN}
                style={btnStil()}
                onClick={() => bolumeGit('dogrulama')}
              >
                Elle kontrol et ({fmtNumber(adimlar.length)} adım)
              </button>
            )}
            {etiketler.length > 0 && (
              <button
                type="button"
                className={BTN}
                style={btnStil()}
                onClick={() => bolumeGit('etiketler')}
              >
                Retirement etiketleri ({fmtNumber(etiketler.length)})
              </button>
            )}
          </div>
        )}
        {kritik.length === 0 && etiketler.length === 0 && autoStartlar.length === 0 && (
          <div>
            {retire
              ? 'Bu sunucuda eylem gerektiren bulgu ya da retirement etiketi yok.'
              : `Bu sunucuda eylem gerektiren bulgu yok (retirement etiketleri: ${etiketYokken}).`}
          </div>
        )}
        {kritik.length > 0 && (
          <div>
            <b>{fmtNumber(kritik.length)} kritik bulgu:</b>
            <ul className="list-disc ml-5">
              {kritik.slice(0, 5).map((f, i) => (
                <li key={f.code + i}>{f.text}</li>
              ))}
            </ul>
            <div style={{ color: 'var(--text-muted)' }}>
              Nasıl doğrulanacağı “Doğrulama adımları” bölümünde.
            </div>
          </div>
        )}
        {autoStartlar.length > 0 && onAutoStart && (
          <div className="flex flex-wrap items-center gap-2">
            {autoStartlar.map((f) => {
              const k = `${host}|${f.fix.gen}|${f.fix.jvm}`;
              return (
                <button
                  key={k}
                  type="button"
                  className={BTN}
                  style={btnStil()}
                  disabled={!!asBusy?.get(k)}
                  onClick={() => onAutoStart({ host, code: f.code, fix: f.fix })}
                >
                  {asBusy?.get(k)
                    ? `${f.fix.jvm}: ${isMetni(asBusy.get(k)!)}`
                    : `${f.fix.jvm}: auto-start ${f.fix.action === 'jboss_autostart_on' ? 'AÇ' : 'KAPAT'}`}
                </button>
              );
            })}
          </div>
        )}
        {etiketler.map((e) => {
          const uyg = retirementUygulamasi(e);
          return (
            <div key={e.anahtar} className="flex flex-wrap items-center gap-2">
              <EtiketRozeti b={ETIKET_SEVIYE[e.seviye]} kucuk />
              <span className="font-mono text-[11px]">{konuMetni(e)}</span>
              <span style={{ color: 'var(--text-muted)' }}>
                {kurallarMetni(e.kurallar, retire?.kurallar || [], kodGoster)}
              </span>
              <EtiketRozeti b={KONTROL_DURUM[e.durum]} kucuk />
              {e.retirementHazir && uyg && onRetirementAc ? (
                <button
                  type="button"
                  className={BTN}
                  style={btnStil(true)}
                  onClick={() =>
                    onRetirementAc(
                      uyg,
                      `Server Hub retirement etiketi (${e.kurallar.join(', ')}; ${e.ortam}): ${e.kontrol?.isaretleyen || '?'} doğruladı — ${e.kontrol?.aciklama || ''}`
                    )
                  }
                >
                  Retirement kaydı aç
                </button>
              ) : (
                <span style={{ color: 'var(--text-muted)' }}>
                  {e.durum === 'DOGRULANDI'
                    ? 'doğrulandı'
                    : 'elle kontrol et → “Retirement etiketleri” bölümü'}
                </span>
              )}
            </div>
          );
        })}
      </Bolum>

      <Bolum
        baslik={`Uygulamalar (${jvmSayisiMetni(kartlar.map((k) => k.jvm))})`}
        {...bolumProps('uygulamalar')}
        testId="bolum-uygulamalar"
      >
        <div style={{ color: 'var(--text-muted)' }}>
          kaynak: JVM ve web — {kaynak}; EAR —{' '}
          {d.ear?.taranma
            ? `Uygulama Envanteri ${fmtDateTime(d.ear.taranma)}`
            : 'Uygulama Envanteri verisi yok'}
        </div>
        {kartlar.length === 0 && <div>Bu sunucuda JVM yok.</div>}
        {kartlar.map(({ jvm: j, earlar, katman }) => (
          <div
            key={`${j.gen}|${j.name}`}
            className="rounded-lg border px-3 py-2 space-y-1"
            style={{ borderColor: 'var(--border-subtle)' }}
            data-testid="zincir-karti"
          >
            {/* ILK SATIR: rozetler (JVM · EAR · web · trafik); ayrinti tiklayinca. */}
            <div className="flex flex-wrap items-center gap-1.5">
              <b className="font-mono text-[11px] mr-1">{j.name}</b>
              <span style={{ color: 'var(--text-muted)' }} data-testid="jvm-nesil">
                {jvmNesilEtiketi(j)}
              </span>
              {zincirRozetleri(d, j, earlar.length, katman).map((r) => (
                <DurumRozeti key={r.metin} {...r} />
              ))}
              {j.tier && <span style={{ color: 'var(--text-muted)' }}>tier {j.tier}</span>}
            </div>
            <details>
              <summary
                className="cursor-pointer text-[11px]"
                style={{ color: 'var(--text-muted)' }}
              >
                ayrıntı: EAR, deployment, web
              </summary>
              <div className="mt-1 space-y-1">
                <div>
                  <span style={{ color: 'var(--text-muted)' }}>EAR: </span>
                  {earlar.length === 0
                    ? d.ear?.durum === 'VAR'
                      ? 'domain.xml / host.xml bu JVM’e EAR bağlamıyor'
                      : 'Uygulama Envanteri verisi yok'
                    : earlar
                        .map((u) => `${u.kok}/${u.ad} (${u.warSayisi ?? '?'} WAR, ${u.durum})`)
                        .join(' · ')}
                </div>
                {(() => {
                  const dm = deploymentMetni(d, j);
                  const renk = {
                    kotu: 'var(--status-danger-text)',
                    uyari: 'var(--status-warning-text)',
                    notr: 'var(--text-muted)',
                    bilgi: 'var(--text-primary)'
                  }[dm.ton];
                  return (
                    <div data-testid="deployment-satiri">
                      <span style={{ color: 'var(--text-muted)' }}>Deployment (JBoss CLI): </span>
                      <span style={{ color: renk }}>{dm.metin}</span>
                    </div>
                  );
                })()}
                <div>
                  <span style={{ color: 'var(--text-muted)' }}>
                    Web (
                    {katman === 'ayni-sunucu'
                      ? 'aynı sunucu'
                      : katman === 'ayri-web'
                        ? 'ayrı web sunucusu'
                        : 'eşlenemedi'}
                    ):{' '}
                  </span>
                  {(j.vhosts || []).length === 0
                    ? 'web katmanında eşleşen vhost yok — trafik bilinmiyor'
                    : (j.vhosts || []).map((v) => (
                        <span
                          key={`${v.host}|${v.serverName}`}
                          className="font-mono text-[11px] mr-3"
                        >
                          {v.host === d.host ? '' : `${v.host}/`}
                          {v.serverName || '?'} → <b>{v.trafficState || '?'}</b>
                          {v.req7d != null && v.req7d >= 0
                            ? ` (${fmtNumber(v.req7d)} / 7 gün)`
                            : ''}
                        </span>
                      ))}
                </div>
              </div>
            </details>
          </div>
        ))}
        {bagsizEarlar.length > 0 && (
          <div>
            <b>Hiçbir JVM’e bağlanmayan EAR’lar:</b>
            <ul className="list-disc ml-5">
              {bagsizEarlar.map((u) => (
                <li key={`${u.kok}/${u.ad}`} className="font-mono text-[11px]">
                  {u.kok}/{u.ad} — {u.warSayisi ?? '?'} WAR ·{' '}
                  {u.xml == null
                    ? 'eşleme ölçülmedi'
                    : u.xml.durum === 'OLCULEMEDI'
                      ? `yapılandırma okunamadı (${u.xml.neden || '?'})`
                      : u.xml.durum === 'JVM_YOK'
                        ? `JVM yok (${u.xml.neden || 'TANIM_YOK'})`
                        : 'eşlendi'}
                  {u.xml?.durum === 'JVM_YOK' && (
                    <BagsizKullanim k={u.kullanim} taramaMs={utcMs(d.ear?.taranma)} />
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
      </Bolum>

      <Bolum
        baslik={`Bulgular (${bulgular.length})`}
        {...bolumProps('bulgular')}
        testId="bolum-bulgular"
      >
        {bulgular.length === 0 && <div>Bulgu yok.</div>}
        {bulgular.map((f, i) => (
          <details
            key={f.code + i}
            className="rounded border px-2 py-1"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            <summary className="cursor-pointer flex flex-wrap items-center gap-2">
              <SeviyeRozeti s={f.severity} kucuk />
              {kodGoster && <span className="font-mono text-[11px]">{f.code}</span>}
              <span>{f.text}</span>
            </summary>
            {f.dogrulama ? (
              <div className="mt-1.5 space-y-1" style={{ color: 'var(--text-secondary)' }}>
                <div>
                  <b>Neden:</b> {f.dogrulama.neden}
                </div>
                <div>
                  <b>Ne eksik olabilir:</b> {f.dogrulama.eksik}
                </div>
              </div>
            ) : (
              <div className="mt-1.5" style={{ color: 'var(--text-muted)' }}>
                Bu bulgu için doğrulama metni yok.
              </div>
            )}
          </details>
        ))}
      </Bolum>

      <Bolum
        baslik={`Retirement etiketleri (${retire ? etiketler.length : etiketYokken})`}
        {...bolumProps('etiketler')}
        testId="bolum-etiketler"
      >
        {retireHata && (
          <LoadError
            compact
            testId="etiketler-okunamadi"
            title="Retirement etiketleri okunamadı"
            message={retireHata}
            onRetry={onEtiketDegisti}
          />
        )}
        {!retire && !retireHata && (
          <div style={{ color: 'var(--text-muted)' }}>Etiketler yükleniyor…</div>
        )}
        {retire && etiketler.length === 0 && <div>Bu sunucuda retirement etiketi yok.</div>}
        {etiketler.map((e) => (
          <AcilirEtiket
            key={e.anahtar}
            e={e}
            kurallar={retire?.kurallar || []}
            onDegisti={onEtiketDegisti}
            onRetirementAc={onRetirementAc}
          />
        ))}
      </Bolum>

      <Bolum
        baslik={`Doğrulama adımları (${adimlar.length})`}
        {...bolumProps('dogrulama')}
        testId="bolum-dogrulama"
      >
        {adimlar.length === 0 && <div>Elle kontrol gerektiren bulgu yok.</div>}
        {adimlar.map((a) => (
          <div key={a.baslik} className="space-y-1">
            <div className="font-semibold">{adimBasligi(a.baslik)}</div>
            <div style={{ color: 'var(--text-secondary)' }}>
              Ne eksik olabilir: {a.dogrulama.eksik}
            </div>
            {a.komutlar.map((k) => (
              <KomutSatiri key={k} komut={k} />
            ))}
          </div>
        ))}
      </Bolum>
    </div>
  );
}
