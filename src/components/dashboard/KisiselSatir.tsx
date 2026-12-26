// src/components/dashboard/KisiselSatir.tsx — ana sayfadaki kişisel kartlar (2026-12-26).
// Her kart yalnız ilgili sayfa / sekme kullanıcıya açıksa çizilir ve istek atar. Okunamayan kart "yok" demez.
import React, { useCallback, useContext, useState } from 'react';
import { Link } from 'react-router-dom';
import { AuthContext } from '@/contexts/AuthContext';
import { ansibleApi, type JobHistoryRecord, type SmartTicketSummary } from '@/api/ansibleApi';
import { nginxConsoleApi, type NcCertsResult } from '@/api/nginxConsoleApi';
import { useAsyncEffect } from '@/hooks/useAsyncEffect';
import { guncelOku, useSonIstek } from '@/hooks/useSonIstek';
import { SON_UYGULAMALAR, useTercihListesi } from '@/hooks/useTercihListesi';
import { fmtNumber, fmtRelative } from '@/utils/datetime';
import AkanSayi from '@/components/common/AkanSayi';

/** İş başlatan sayfalar: hiçbiri açık değilse "son işlerim" kartı da yok. */
const IS_SAYFALARI = ['Self Service', 'OpsX', 'ScaleX', 'Telnet', 'FileX', 'CryptoHub', 'Ansible'];
const TALEP_SAYFALARI = ['Self Service', 'ScaleX', 'CryptoHub'];
const BEKLEYEN = new Set(['PENDING', 'LAUNCHING', 'SCHEDULED']);
const SATIR = 3;

const IS_DURUMU: Record<string, { ad: string; renk: string }> = {
  successful: { ad: 'başarılı', renk: 'var(--status-success)' },
  failed: { ad: 'başarısız', renk: 'var(--status-danger)' },
  error: { ad: 'hata', renk: 'var(--status-danger)' },
  canceled: { ad: 'iptal', renk: 'var(--status-neutral)' },
  running: { ad: 'sürüyor', renk: 'var(--status-info)' },
  pending: { ad: 'kuyrukta', renk: 'var(--status-info)' },
  waiting: { ad: 'kuyrukta', renk: 'var(--status-info)' }
};

/** Geçmişe son durum yalnız iş izlenince yazılır: bir günü geçmiş "kuyrukta" kaydı bugünün durumu değildir. */
function isDurumu(j: JobHistoryRecord): { ad: string; renk: string } {
  const suren = ['running', 'pending', 'waiting'].includes(j.status);
  if (suren && Date.now() - Date.parse(j.started_at) > 86_400_000) {
    return { ad: 'sonucu izlenmedi', renk: 'var(--text-muted)' };
  }
  return IS_DURUMU[j.status] ?? { ad: j.status, renk: 'var(--text-muted)' };
}

function useOku<T extends { ok: boolean; message?: string }>(istek: () => Promise<T>) {
  const [veri, setVeri] = useState<T | null>(null);
  const [hata, setHata] = useState('');
  const sonIstek = useSonIstek();
  const yukle = useCallback(async () => {
    setHata('');
    await guncelOku(sonIstek(), istek(), { yaz: setVeri, hata: setHata });
  }, [istek, sonIstek]);
  useAsyncEffect(yukle, [yukle]);
  return { veri, hata, yukle };
}

function Kart({
  baslik,
  to,
  sayi,
  hata,
  bekliyor,
  yenile,
  bos,
  children
}: Readonly<{
  baslik: string;
  to?: string;
  sayi?: number;
  hata?: string;
  bekliyor?: boolean;
  yenile?: () => void;
  bos: string;
  children: React.ReactNode[];
}>) {
  let govde: React.ReactNode = <ul className="space-y-1.5">{children}</ul>;
  if (hata) {
    govde = (
      <p role="alert" style={{ color: 'var(--status-danger-text)' }}>
        Okunamadı: {hata}{' '}
        <button type="button" className="underline" onClick={yenile}>
          Tekrar dene
        </button>
      </p>
    );
  } else if (bekliyor) {
    govde = <div className="h-12 skeleton rounded" aria-label="Yükleniyor" />;
  } else if (!children.length) {
    govde = <p style={{ color: 'var(--text-muted)' }}>{bos}</p>;
  }
  return (
    <section className="card px-5 py-4 min-w-0" aria-label={baslik}>
      <div className="flex min-h-7 items-center justify-between gap-2 mb-2">
        <h2 className="text-[0.875rem] font-medium" style={{ color: 'var(--text-primary)' }}>
          {to ? (
            <Link to={to} className="hover:underline">
              {baslik}
            </Link>
          ) : (
            baslik
          )}
        </h2>
        {!hata && !bekliyor && sayi !== undefined && (
          <span className="text-lg font-semibold tabular-nums">
            <AkanSayi deger={sayi} />
          </span>
        )}
      </div>
      <div className="text-[0.8125rem]">{govde}</div>
    </section>
  );
}

function Satir({
  to,
  ad,
  not,
  renk
}: Readonly<{ to?: string; ad: string; not: string; renk?: string }>) {
  return (
    <li className="flex items-baseline justify-between gap-2">
      {to ? (
        <Link to={to} className="truncate" style={{ color: 'var(--accent)' }} title={ad}>
          {ad}
        </Link>
      ) : (
        <span className="truncate" style={{ color: 'var(--text-primary)' }} title={ad}>
          {ad}
        </span>
      )}
      <span className="shrink-0 text-[0.75rem]" style={{ color: renk || 'var(--text-muted)' }}>
        {not}
      </span>
    </li>
  );
}

const talepAdi = (t: SmartTicketSummary) => t.templateName || `Talep ${t.id}`;

function Taleplerim({ to }: Readonly<{ to: string }>) {
  const { veri, hata, yukle } = useOku(ansibleApi.smartTicketsMine);
  const bekleyen = (veri?.tickets ?? []).filter((t) => BEKLEYEN.has(t.status));
  return (
    <Kart
      baslik="Bekleyen taleplerim"
      to={to}
      sayi={bekleyen.length}
      hata={hata}
      bekliyor={!veri}
      yenile={yukle}
      bos="Bekleyen talebiniz yok."
    >
      {bekleyen.slice(0, SATIR).map((t) => (
        <Satir key={t.id} ad={talepAdi(t)} not={fmtRelative(t.createdAt)} />
      ))}
    </Kart>
  );
}

const kendiIslerim = () => ansibleApi.history(30, true);

function SonIslerim() {
  const { veri, hata, yukle } = useOku<{ ok: boolean; history: JobHistoryRecord[] }>(kendiIslerim);
  return (
    <Kart
      baslik="Son işlerim"
      hata={hata}
      bekliyor={!veri}
      yenile={yukle}
      bos="Son 30 günde iş başlatmadınız."
    >
      {(veri?.history ?? []).slice(0, SATIR).map((j) => {
        const d = isDurumu(j);
        return (
          <Satir
            key={j.id}
            ad={`${j.template_name || 'İş'} #${j.job_id}`}
            not={`${d.ad} · ${fmtRelative(j.started_at)}`}
            renk={d.renk}
          />
        );
      })}
    </Kart>
  );
}

const TIP_ADI: Record<string, string> = { jboss: 'JBoss', was: 'WAS', ocp: 'OpenShift' };

function SonUygulamalar() {
  const [liste] = useTercihListesi(SON_UYGULAMALAR);
  return (
    <Kart
      baslik="Son baktığım uygulamalar"
      to="/application-hub"
      bos="Application Hub'da açtığınız uygulamalar burada durur."
    >
      {liste.slice(0, SATIR).map((x) => {
        const [tip, ...kalan] = x.split(':');
        const ad = kalan.join(':');
        return (
          <Satir
            key={x}
            to={`/application-hub?tip=${encodeURIComponent(tip)}&ad=${encodeURIComponent(ad)}`}
            ad={ad}
            not={TIP_ADI[tip] ?? tip}
          />
        );
      })}
    </Kart>
  );
}

const yaklasan = (): Promise<NcCertsResult & { message?: string }> =>
  nginxConsoleApi.certs({ sort: 'daysLeft', limit: SATIR });

function Sertifikalar() {
  const { veri, hata, yukle } = useOku(yaklasan);
  const ozet = veri?.summary;
  return (
    <Kart
      baslik="Süresi yaklaşan sertifikalar"
      to="/nginx-console?tab=certs"
      sayi={ozet ? ozet.expired + ozet.within30 : undefined}
      hata={hata}
      bekliyor={!veri}
      yenile={yukle}
      bos="30 gün içinde süresi dolan sertifika yok."
    >
      {(veri?.certs ?? [])
        .filter((c) => c.daysLeft != null && c.daysLeft <= 30)
        .slice(0, SATIR)
        .map((c) => {
          const gun = c.daysLeft as number;
          return (
            <Satir
              key={c.fingerprint || c.cn || c.hosts[0]?.path}
              ad={c.cn || c.subject || 'Sertifika'}
              not={gun < 0 ? 'süresi doldu' : `${fmtNumber(gun)} gün`}
              renk={gun <= 7 ? 'var(--status-danger-text)' : 'var(--status-warning-text)'}
            />
          );
        })}
    </Kart>
  );
}

export default function KisiselSatir() {
  const { canViewPage, canSee, visibilityReady } = useContext(AuthContext);
  if (!visibilityReady) {
    return null;
  }
  const talep = TALEP_SAYFALARI.find(canViewPage);
  const kartlar = [
    talep && (
      <Taleplerim
        key="talep"
        to={
          { 'Self Service': '/self-service', ScaleX: '/scalex', CryptoHub: '/crypto-hub' }[
            talep
          ] as string
        }
      />
    ),
    IS_SAYFALARI.some(canViewPage) && <SonIslerim key="is" />,
    canViewPage('AppHub') && <SonUygulamalar key="uygulama" />,
    canViewPage('NginxConsole') && canSee('tab:nginx:certs') && <Sertifikalar key="sertifika" />
  ].filter(Boolean);
  return kartlar.length ? (
    <div className="sirali grid gap-4 grid-cols-[repeat(auto-fit,minmax(15rem,1fr))]">
      {kartlar}
    </div>
  ) : null;
}
