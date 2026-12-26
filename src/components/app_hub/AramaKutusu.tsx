// src/components/app_hub/AramaKutusu.tsx — Uygulama adıyla JBoss / WebSphere / OpenShift araması.
// Application Hub sayfası ve Dashboard (ana karşılama) aynı kutuyu kullanır.
import React, { startTransition, useEffect, useRef, useState, ViewTransition } from 'react';
import { MagnifyingGlassIcon, ExclamationTriangleIcon } from '@heroicons/react/24/outline';
import { appHubApi, type AppAramaSonucu, type AppTip } from '@/api/appHubApi';
import LoadError from '@/components/common/LoadError';
import { TipHap, TIP_AD } from './ortak';
import { uygulamaGecisAdi } from './gecisAdi';

/** Son biten arama; `q` hangi metnin yanıtı olduğunu söyler. */
interface Cevap {
  q: string;
  sonuclar: AppAramaSonucu[];
  okunamayan: { tip: AppTip; hata: string }[];
  hata?: string;
}

/** Listenin üstündeki satır. `yanit`: YAZILAN metnin yanıtı; "bulunamadı" yalnız o gelince denir. */
function durumMetni(yanit: Cevap | null): string | null {
  if (!yanit) {
    return 'Aranıyor…';
  }
  if (yanit.hata || yanit.sonuclar.length) {
    return null;
  }
  return yanit.okunamayan.length
    ? 'Okunabilen envanterlerde bu adla uygulama bulunamadı.'
    : 'Bu adla JBoss, WebSphere ya da OpenShift uygulaması bulunamadı.';
}

export default function AramaKutusu({
  ilk,
  onSec,
  buyuk
}: Readonly<{
  ilk: string;
  onSec: (s: AppAramaSonucu) => void;
  buyuk: boolean;
}>) {
  const [q, setQ] = useState(ilk);
  const [cevap, setCevap] = useState<Cevap | null>(null);
  const [tur, setTur] = useState(0); // "Tekrar dene" yeni bir tur başlatır
  const [acik, setAcik] = useState(false);
  const [vurgu, setVurgu] = useState(0);
  const kutu = useRef<HTMLDivElement>(null);
  const aranan = q.trim();

  useEffect(() => {
    if (aranan.length < 2) {
      return undefined;
    }
    let canli = true;
    const zam = setTimeout(async () => {
      const yeni: Cevap = { q: aranan, sonuclar: [], okunamayan: [] };
      try {
        const r = await appHubApi.ara(aranan);
        yeni.sonuclar = r.sonuclar || [];
        yeni.okunamayan = r.okunamayan || [];
      } catch (e: unknown) {
        yeni.hata = e instanceof Error ? e.message : String(e);
      }
      if (canli) {
        setCevap(yeni);
        setVurgu(0);
      }
    }, 250);
    return () => {
      canli = false;
      clearTimeout(zam);
    };
  }, [aranan, tur]);

  useEffect(() => {
    const kapat = (e: MouseEvent) => {
      if (kutu.current && !kutu.current.contains(e.target as Node)) {
        setAcik(false);
      }
    };
    document.addEventListener('mousedown', kapat);
    return () => document.removeEventListener('mousedown', kapat);
  }, []);

  // Yazılan metnin yanıtı gelene dek önceki liste görünür kalır ama Enter onu SEÇMEZ.
  const yanit = cevap?.q === aranan ? cevap : null;
  const gorunen = aranan.length >= 2 ? (cevap?.sonuclar ?? []) : [];
  const durum = durumMetni(yanit);
  // Liste ile sayfa AYNI geçişte değişir: seçilen ad ayrıntı başlığına dönüşür.
  const sec = (s: AppAramaSonucu) =>
    startTransition(() => {
      setAcik(false);
      setQ(s.ad);
      onSec(s);
    });

  return (
    <div ref={kutu} className={`relative w-full ${buyuk ? 'max-w-2xl mx-auto' : 'max-w-xl'}`}>
      <MagnifyingGlassIcon
        className={`pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 ${buyuk ? 'w-6 h-6' : 'w-5 h-5'}`}
        style={{ color: 'var(--text-muted)' }}
      />
      <input
        type="search"
        role="combobox"
        aria-expanded={acik && gorunen.length > 0}
        aria-controls="apphub-sonuclar"
        aria-label="Uygulama adı"
        // autoFocus YOK (Sonar S9379): buyuk kutu Application Hub sayfasinin ilk yuklenen icerigi;
        // sayfa acilirken odagi tasimak ekran okuyucu kullanicisina sayfanin basini atlatir.
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          setAcik(true);
        }}
        onFocus={() => setAcik(true)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setVurgu((v) => Math.min(v + 1, gorunen.length - 1));
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setVurgu((v) => Math.max(v - 1, 0));
          } else if (e.key === 'Enter' && yanit && gorunen[vurgu]) {
            e.preventDefault();
            sec(gorunen[vurgu]);
          } else if (e.key === 'Escape') {
            setAcik(false);
          }
        }}
        placeholder="Uygulama adını yazın (ör. ORNINTERNETBRANCH, musteri-api)"
        className={`w-full rounded-full border outline-none transition-shadow focus:ring-2 ${buyuk ? 'pl-14 pr-5 py-4 text-[17px]' : 'pl-11 pr-4 py-2.5 text-[14px]'}`}
        style={{
          background: 'var(--bg-surface)',
          borderColor: 'var(--border)',
          color: 'var(--text-primary)',
          boxShadow: buyuk ? 'var(--shadow-md)' : undefined
        }}
      />
      {acik && aranan.length >= 2 && (
        <div
          className="absolute z-30 mt-2 w-full rounded-xl overflow-hidden"
          style={{
            background: 'var(--bg-elevated)',
            border: '1px solid var(--border)',
            boxShadow: 'var(--shadow-lg)'
          }}
        >
          {durum && (
            <div
              role="status"
              className="px-4 py-3 text-[13px]"
              style={{ color: 'var(--text-muted)' }}
            >
              {durum}
            </div>
          )}
          {yanit?.hata && (
            <LoadError
              compact
              title="Arama yapılamadı; sonuçlar okunamadı"
              message={yanit.hata}
              onRetry={() => {
                setCevap(null);
                setTur((n) => n + 1);
              }}
              testId="uygulama-arama-hatasi"
            />
          )}
          <ul
            id="apphub-sonuclar"
            role="listbox"
            aria-label="Uygulamalar"
            className="max-h-[22rem] overflow-y-auto"
          >
            {gorunen.map((s, i) => (
              <li key={`${s.tip}-${s.ad}`} role="option" aria-selected={i === vurgu}>
                <button
                  type="button"
                  onMouseEnter={() => setVurgu(i)}
                  onClick={() => sec(s)}
                  className="w-full flex items-center justify-between gap-3 px-4 py-2.5 text-left"
                  style={{ background: i === vurgu ? 'var(--ah-hue-soft)' : 'transparent' }}
                >
                  <span className="min-w-0">
                    <span
                      className="block truncate font-medium text-[14px]"
                      title={s.ad}
                      style={{ color: 'var(--text-primary)', fontFamily: 'var(--font-mono)' }}
                    >
                      <ViewTransition
                        /* Açık olan uygulamanın adı başlıkta durur: aynı ad iki kez verilmez. */
                        name={s.ad === ilk ? 'auto' : uygulamaGecisAdi(s.tip, s.ad)}
                        share="ad"
                        default="none"
                      >
                        <span>{s.ad}</span>
                      </ViewTransition>
                    </span>
                    {s.varyantlar && s.varyantlar.length > 1 && (
                      <span
                        className="block truncate text-[11px]"
                        title={s.varyantlar.join(', ')}
                        style={{ color: 'var(--text-muted)' }}
                      >
                        {s.varyantlar.join(', ')}
                      </span>
                    )}
                  </span>
                  <span className="flex items-center gap-2 flex-shrink-0">
                    <span className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
                      {s.ozet}
                    </span>
                    <TipHap tip={s.tip} />
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {!!yanit?.okunamayan.length && (
            <div
              className="px-4 py-2 text-[12px] flex items-center gap-1.5"
              style={{
                color: 'var(--status-warning-text)',
                borderTop: '1px solid var(--border-subtle)'
              }}
            >
              <ExclamationTriangleIcon className="w-4 h-4" />{' '}
              {yanit.okunamayan.map((o) => TIP_AD[o.tip]).join(', ')} envanteri okunamadı; sonuçlar
              eksik olabilir.
            </div>
          )}
        </div>
      )}
    </div>
  );
}
