// src/components/scalex/SahipsizDurumPaneli.tsx - Yonetici: cluster'da ScaleX durum kaydi var, portalda kaydi yok.
//
// Uretim (2026-12-11): AWX'ten dogrudan durdurulan uygulamalar "Su an durdurulmus" listesinde hic gorunmuyordu ve
// `/adopt` ucunu cagiran bir ekran yoktu. Paket 25'te kendiliginden kapanan kaydin (tasinmis, kaldirilmis, portal
// disindan acilmis) artik ConfigMap'i de buraya duser; hicbir sey sessizce kaybolmaz. Liste taramadan gelir
// (server/scalex/sahipsiz.cjs); "Portala al" kaydi aynaya alir ve buradan dusurur.
import React, { useCallback, useMemo, useState } from 'react';
import { useAsyncEffect } from '@/hooks/useAsyncEffect';
import { useSonIstek } from '@/hooks/useSonIstek';
import { scalexApi, type ScaleXSahipsizKayit } from '@/api/scalexApi';
import { fmtRelative } from '@/utils/datetime';

interface Props {
  env?: string;
  tenant?: string;
  /** Degisince liste tazelenir (tarama / is bitimi). */
  reloadKey?: number;
  /** Bir kayit portala alininca "Su an durdurulmus" listesi tazelensin. */
  onAlindi: () => void;
}

const SOLUK = 'text-[var(--text-muted)]';

function anahtar(k: ScaleXSahipsizKayit): string {
  return [k.env, k.tenant, k.clusterName, k.namespace, k.appName].join('/');
}

function kunyeMetni(k: ScaleXSahipsizKayit): string {
  const parcalar = [`${k.env}/${k.tenant}/${k.namespace}`, k.clusterName];
  if (k.workloadKind) {
    parcalar.push(k.workloadKind);
  }
  if (k.createdBy) {
    parcalar.push(`durduran: ${k.createdBy}`);
  }
  parcalar.push(`son görülme ${fmtRelative(k.lastSeenAt)}`);
  return parcalar.join(' · ');
}

function oncekiMetni(k: ScaleXSahipsizKayit): string {
  if (k.previousReplicas == null) {
    return 'önceki replica bilinmiyor';
  }
  return `${k.previousReplicas} → 0`;
}

function dugmeBasligi(alinamaz: boolean): string {
  if (alinamaz) {
    return 'Önceki replica bilinmiyor; portala alınamaz';
  }
  return 'Kaydı portala al';
}

interface SatirProps {
  kayit: ScaleXSahipsizKayit;
  mesgul: boolean;
  baglam: AlimBaglami;
}

function SahipsizSatiri({ kayit, mesgul, baglam }: Readonly<SatirProps>) {
  const al = useCallback(() => {
    baglam.setMesgul(true);
    void portalaAl(kayit, baglam).finally(() => baglam.setMesgul(false));
  }, [kayit, baglam]);
  const alinamaz = kayit.previousReplicas == null;
  return (
    <li
      className="flex flex-wrap items-center gap-2 px-3 py-2"
      data-testid="scalex-sahipsiz-satiri"
    >
      <span className="font-mono text-[var(--text-primary)]">{kayit.appName}</span>
      <span className="tabular-nums">{oncekiMetni(kayit)}</span>
      <span className={SOLUK}>{kunyeMetni(kayit)}</span>
      <button
        type="button"
        onClick={al}
        disabled={mesgul || alinamaz}
        title={dugmeBasligi(alinamaz)}
        className="ml-auto text-[11px] text-[var(--accent)] hover:underline disabled:opacity-50"
      >
        Portala al
      </button>
    </li>
  );
}

function alimGovdesi(k: ScaleXSahipsizKayit) {
  const govde = { env: k.env, tenant: k.tenant, namespace: k.namespace, appName: k.appName };
  const ek = { clusters: [k.clusterName], previousReplicas: k.previousReplicas ?? undefined };
  return { ...govde, ...ek, workloadKind: k.workloadKind ?? undefined };
}

interface AlimBaglami {
  yukle: () => Promise<void>;
  onAlindi: () => void;
  setHata: (h: string | null) => void;
  setMesgul: (m: boolean) => void;
}

/** "Portala al": `/adopt`; basarida liste ve "Su an durdurulmus" tazelenir, hata ekranda kalir. */
async function portalaAl(k: ScaleXSahipsizKayit, b: AlimBaglami): Promise<void> {
  try {
    const r = await scalexApi.adopt(alimGovdesi(k));
    if (!r.ok) {
      b.setHata(`Portala alınamadı: ${r.message || 'sebep bildirilmedi'}`);
      return;
    }
    await b.yukle();
    b.onAlindi();
  } catch (e) {
    b.setHata(`Portala alınamadı: ${(e as Error).message}`);
  }
}

/** Yonetici bolumu: bos ise hic cizilmez (gurultu yok); okunamazsa sebebi soylenir. */
export default function SahipsizDurumPaneli(props: Readonly<Props>) {
  const { env = '', tenant = '', reloadKey = 0, onAlindi } = props;
  const [kayitlar, setKayitlar] = useState<ScaleXSahipsizKayit[] | null>([]); // null: okunamadi
  const [kirpildi, setKirpildi] = useState(false);
  const [hata, setHata] = useState<string | null>(null);
  const [mesgul, setMesgul] = useState(false);

  const sonIstek = useSonIstek();
  const yukle = useCallback(async () => {
    const guncel = sonIstek();
    try {
      const r = await scalexApi.sahipsiz(env, tenant);
      if (!r.ok) {
        throw new Error(r.message || 'sebep bildirilmedi');
      }
      if (guncel()) {
        setHata(null);
        setKayitlar(r.items || []);
        setKirpildi(r.kirpildi === true);
      }
    } catch (e) {
      if (guncel()) {
        setKayitlar(null);
        setHata(`Sahipsiz durum kayıtları okunamadı: ${(e as Error).message}`);
      }
    }
  }, [env, tenant, sonIstek]);

  useAsyncEffect(async () => {
    await yukle();
  }, [yukle, reloadKey]);

  const baglam = useMemo(() => ({ yukle, onAlindi, setHata, setMesgul }), [yukle, onAlindi]);

  if (!kayitlar?.length && !hata) {
    return null;
  }
  const sayi = kayitlar ? `${kayitlar.length}${kirpildi ? '+' : ''}` : 'okunamadı';
  return (
    <details
      className="rounded-xl border border-[var(--border)] text-xs"
      data-testid="scalex-sahipsiz"
    >
      <summary className="cursor-pointer px-3 py-2 text-sm font-semibold text-[var(--text-primary)]">
        Cluster&apos;da durum kaydı var, portalda yok ({sayi})
      </summary>
      <p className={`px-3 pb-1 ${SOLUK}`}>
        AWX&apos;ten doğrudan durdurulmuş ya da portal kaydı kendiliğinden kapanmış uygulamalar.
        “Portala al” kaydı listeye ekler; cluster&apos;a dokunulmaz.
      </p>
      {hata && (
        <p role="alert" className="px-3 pb-1 text-red-700">
          {hata}
        </p>
      )}
      <ul className="divide-y divide-[var(--border-subtle)]">
        {kayitlar?.map((k) => (
          <SahipsizSatiri key={anahtar(k)} kayit={k} mesgul={mesgul} baglam={baglam} />
        ))}
      </ul>
    </details>
  );
}
