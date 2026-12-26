// src/components/common/CommandPalette.tsx — komut paleti
import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { MagnifyingGlassIcon, ArrowRightIcon } from '@heroicons/react/24/outline';
import { useCommandPalette } from '@/hooks/useCommandPalette';
import { useAuth } from '@/contexts/AuthContext';
import { PAGES as PAGE_ELEMENTS } from '@/config/elements';
import { SAYFA_SEKMELERI } from '@/config/sekmeler';
import { appHubApi, type AppAramaSonucu } from '@/api/appHubApi';
import { aramaUyar } from '@/utils/aramaMetni';
import { uygulamaLinkleri } from '@/utils/derinBaglanti';
import { ArkaPlan } from '@/components/common/ArkaPlan';

interface PaletteItem {
  id: string;
  label: string;
  description: string;
  to: string;
  keywords?: string;
  /** Aynı uygulamayla açılan diğer sayfalar */
  ek?: { ad: string; to: string }[];
}

// Sayfa listesi artık merkezi elements.ts kaydından türetilir — eskiden burada AYRI bir
// sabit liste vardı ve yeni sayfalar (OpsX/Telnet/AI Analist) hiç görünmüyor, kaldırılan
// izinler dikkate alınmıyordu. Açıklama/anahtar kelimeler yalnızca arama kolaylığı içindir.
const META: Record<string, { description: string; keywords?: string }> = {
  Dashboard: { description: 'Ana sayfa', keywords: 'home ana' },
  Envanter: { description: 'Sunucu ve uygulama envanteri', keywords: 'server sunucu liste' },
  LogX: { description: 'Güvenli log dosyası indirme', keywords: 'log analiz openshift indirme' },
  OpsX: { description: 'Uygulama operasyonları', keywords: 'restart stop start jboss openshift' },
  Telnet: { description: 'Bağlantı (ip/port) testi', keywords: 'telnet port baglanti test' },
  'Self Service': {
    description: 'Ansible servis istekleri',
    keywords: 'ansible servis self otomasyon'
  },
  Ansible: { description: 'Template ve job yönetimi', keywords: 'playbook template awx' },
  Performance: {
    description: 'Dynatrace/Instana metrikler',
    keywords: 'dynatrace instana metric alarm'
  },
  'AI Analist': { description: 'AI destekli analiz sohbeti', keywords: 'ai analist llm' },
  Nöbet: { description: 'Nöbet çizelgesi', keywords: 'nobet roster' },
  Admin: { description: 'Sistem yönetimi', keywords: 'admin yonetim' }
};

const PAGES: PaletteItem[] = PAGE_ELEMENTS.map((p) => ({
  id: p.id,
  label: p.label,
  to: p.route,
  description: META[p.id]?.description ?? '',
  keywords: META[p.id]?.keywords
}));

const PAGE_BY_ID = new Map(PAGES.map((p) => [p.id, p]));

/** Uygulama aramasının son yanıtı; `q` hangi metne ait olduğunu söyler. */
interface UygulamaYaniti {
  q: string;
  ogeler: PaletteItem[];
  not?: string;
}

const TIP_AD = { jboss: 'JBoss', was: 'WebSphere', ocp: 'OpenShift' } as const;

function uygulamaOgesi(s: AppAramaSonucu, canViewPage: (id: string) => boolean): PaletteItem {
  const { opsx, logx } = uygulamaLinkleri(s.tip, s.ad, s.varyantlar);
  return {
    id: `app:${s.tip}:${s.ad}`,
    label: s.ad,
    description: `${TIP_AD[s.tip]} · ${s.ozet}`,
    to: `/application-hub?tip=${s.tip}&ad=${encodeURIComponent(s.ad)}`,
    ek: [
      ...(opsx && canViewPage('OpsX') ? [{ ad: 'OpsX', to: opsx }] : []),
      ...(logx && canViewPage('LogX') ? [{ ad: 'LogX', to: logx }] : [])
    ]
  };
}

export function CommandPalette() {
  const { open, setOpen } = useCommandPalette();
  const { canViewPage, canSee, visibilityReady } = useAuth();
  const [query, setQuery] = useState('');
  const navigate = useNavigate();
  const inputRef = useRef<HTMLInputElement>(null);
  const listeRef = useRef<HTMLDivElement>(null);
  const [activeIdx, setActiveIdx] = useState(0);
  const [prevOpen, setPrevOpen] = useState(open);
  const [uygulama, setUygulama] = useState<UygulamaYaniti | null>(null);

  if (open !== prevOpen) {
    setPrevOpen(open);
    if (open) {
      setQuery('');
      setActiveIdx(0);
      setUygulama(null);
    }
  }

  useEffect(() => {
    if (open) {
      const t = setTimeout(() => inputRef.current?.focus(), 50);
      return () => clearTimeout(t);
    }
  }, [open]);

  const q = query.trim();
  // Uygulamalar Application Hub'in aramasindan gelir: sayfa kapaliysa istek de atilmaz.
  const uygulamaAranir = open && q.length >= 2 && visibilityReady && canViewPage('AppHub');
  useEffect(() => {
    if (!uygulamaAranir) {
      return undefined;
    }
    let canli = true;
    const t = setTimeout(async () => {
      const yeni: UygulamaYaniti = { q, ogeler: [] };
      try {
        const r = await appHubApi.ara(q);
        yeni.ogeler = (r.sonuclar || []).slice(0, 8).map((s) => uygulamaOgesi(s, canViewPage));
        if (r.okunamayan?.length) {
          yeni.not = `${r.okunamayan.map((o) => TIP_AD[o.tip]).join(', ')} envanteri okunamadı; uygulamalar eksik olabilir.`;
        }
      } catch (e: unknown) {
        yeni.not = `Uygulamalar aranamadı: ${e instanceof Error ? e.message : String(e)}`;
      }
      if (canli) {
        setUygulama(yeni);
      }
    }, 250);
    return () => {
      canli = false;
      clearTimeout(t);
    };
  }, [uygulamaAranir, q, canViewPage]);

  // Kullanıcının GÖREMEDİĞİ sayfa ve sekme listelenmez: eskiden filtre yoktu ve palette
  // kapalı bir sayfaya yönlendirip 403 aldırıyordu.
  const sayfalar = PAGES.filter(
    (p) => canViewPage(p.id) && aramaUyar(q, p.label, p.description, p.keywords)
  );
  const sekmeler =
    q.length >= 2 && visibilityReady
      ? SAYFA_SEKMELERI.filter((s) => canViewPage(s.sayfa)).flatMap(
          ({ sayfa, onek, sekmeler: l }) => {
            const p = PAGE_BY_ID.get(sayfa)!;
            return l
              .filter(
                ([id, ad]) =>
                  aramaUyar(q, p.label, ad) &&
                  // SPA Uygulamalari'ni eski 'spa' yetkisi de acar (NginxConsolePage spaGorunur).
                  (canSee(onek + id) || (id === 'spadiscovery' && canSee(`${onek}spa`)))
              )
              .map(
                ([id, ad]): PaletteItem => ({
                  id: `${sayfa}:${id}`,
                  label: `${p.label} › ${ad}`,
                  description: '',
                  to: `${p.to}?tab=${id}`
                })
              );
          }
        )
      : [];
  const yanit = uygulamaAranir && uygulama?.q === q ? uygulama : null;
  const gruplar = [
    { ad: 'Sayfalar', ogeler: sayfalar },
    { ad: 'Sekmeler', ogeler: sekmeler.slice(0, 12) },
    { ad: 'Uygulamalar', ogeler: yanit?.ogeler ?? [] }
  ].filter((g) => g.ogeler.length > 0);
  const filtered = gruplar.flatMap((g) => g.ogeler);
  const araniyor = uygulamaAranir && !yanit;

  useEffect(() => {
    listeRef.current?.querySelector('[data-etkin="true"]')?.scrollIntoView?.({ block: 'nearest' });
  }, [activeIdx]);

  function go(to: string) {
    void navigate(to);
    setOpen(false);
  }

  function onKey(e: React.KeyboardEvent) {
    if (e.key === 'ArrowDown') {
      setActiveIdx((i) => Math.min(i + 1, filtered.length - 1));
      e.preventDefault();
    } else if (e.key === 'ArrowUp') {
      setActiveIdx((i) => Math.max(i - 1, 0));
      e.preventDefault();
    } else if (e.key === 'Enter' && filtered[activeIdx]) {
      go(filtered[activeIdx].to);
    } else if (e.key === 'Escape') {
      setOpen(false);
    }
  }

  if (!open || typeof document === 'undefined') {
    return null;
  }

  // Kendine özgü "üstte hizalı" (pt-[15vh]) konumlandırma korunur — merkezde
  // hizalanan diğer modallerden farklı, bilinçli bir tasarım tercihi. Yalnızca
  // dış katmana overflow-y-auto + kutuya max-h eklenir ki çok kısa bir
  // viewport'ta sonuç listesi kaybolmadan kaydırılabilsin.
  return createPortal(
    <ArkaPlan
      className="fixed inset-0 z-[2000] flex items-start justify-center pt-[15vh] px-4 pb-4 bg-black/50 backdrop-blur-sm animate-fade-in overflow-y-auto"
      onKapat={() => setOpen(false)}
    >
      <div
        // Yardimci teknolojiye bunun bir ILETISIM KUTUSU oldugu soylenir (eskiden rolsuz bir
        // div idi: ekran okuyucu arkadaki sayfayi okumaya devam ediyordu).
        role="dialog"
        aria-modal="true"
        aria-label="Sayfa ara"
        className="w-full max-w-lg bg-white rounded-2xl shadow-2xl border border-gray-100 flex flex-col max-h-[75dvh] animate-scale-in"
      >
        {/* Search input */}
        <div className="flex items-center gap-3 px-4 py-3.5 border-b border-gray-100 flex-shrink-0">
          <MagnifyingGlassIcon className="w-5 h-5 text-gray-400 flex-shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIdx(0);
            }}
            onKeyDown={onKey}
            placeholder="Sayfa, sekme ya da uygulama ara…"
            aria-label="Sayfa ara"
            className="flex-1 text-sm text-gray-900 placeholder-gray-400 outline-none bg-transparent"
          />
          <kbd className="hidden sm:inline-flex items-center px-2 py-0.5 text-xs text-gray-400 border border-gray-200 rounded-md font-mono">
            ESC
          </kbd>
        </div>

        {/* Results */}
        <div ref={listeRef} className="flex-1 overflow-y-auto py-2">
          {filtered.length === 0 && !yanit?.not && (
            <p role="status" className="px-4 py-8 text-center text-sm text-gray-500">
              {araniyor ? 'Aranıyor…' : 'Sonuç bulunamadı.'}
            </p>
          )}
          {gruplar.map((g) => (
            <section key={g.ad} aria-label={g.ad}>
              <h3 className="px-4 pt-2 pb-1 text-xs font-medium text-gray-500">{g.ad}</h3>
              {g.ogeler.map((item) => {
                const idx = filtered.indexOf(item);
                const etkin = idx === activeIdx;
                return (
                  <div
                    key={item.id}
                    data-etkin={etkin}
                    className={`flex items-center pr-4 ${etkin ? 'bg-blue-50' : 'hover:bg-gray-50'}`}
                  >
                    <button
                      onClick={() => go(item.to)}
                      className="flex-1 min-w-0 flex items-center gap-3 pl-4 py-2.5 text-left"
                    >
                      <div className="flex-1 min-w-0">
                        <p
                          className={`text-sm font-medium truncate ${etkin ? 'text-[#1A56DB]' : 'text-gray-900'}`}
                          title={item.label}
                        >
                          {item.label}
                        </p>
                        {item.description && (
                          <p className="text-xs text-gray-500 truncate" title={item.description}>
                            {item.description}
                          </p>
                        )}
                      </div>
                      {!item.ek?.length && (
                        <ArrowRightIcon
                          className={`w-3.5 h-3.5 flex-shrink-0 ${etkin ? 'text-[#1A56DB]' : 'text-gray-300'}`}
                        />
                      )}
                    </button>
                    {item.ek?.map((x) => (
                      <button
                        key={x.ad}
                        onClick={() => go(x.to)}
                        aria-label={`${item.label}: ${x.ad} ile aç`}
                        className="ml-2 px-2 py-1 text-xs border border-gray-200 rounded-md text-gray-700 bg-white"
                      >
                        {x.ad}
                      </button>
                    ))}
                  </div>
                );
              })}
            </section>
          ))}
          {filtered.length > 0 && araniyor && (
            <p role="status" className="px-4 py-2 text-xs text-gray-500">
              Uygulamalar aranıyor…
            </p>
          )}
          {yanit?.not && (
            <p
              role="alert"
              className="px-4 py-2 text-xs"
              style={{ color: 'var(--status-warning-text)' }}
            >
              {yanit.not}
            </p>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center gap-4 px-4 py-2.5 border-t border-gray-100 bg-gray-50/50 flex-shrink-0">
          <span className="text-xs text-gray-400 flex items-center gap-1">
            <kbd className="px-1.5 py-0.5 text-xs border border-gray-200 rounded font-mono bg-white">
              ↑↓
            </kbd>
            <span>Gezin</span>
          </span>
          <span className="text-xs text-gray-400 flex items-center gap-1">
            <kbd className="px-1.5 py-0.5 text-xs border border-gray-200 rounded font-mono bg-white">
              ↵
            </kbd>
            <span>Aç</span>
          </span>
          <span className="ml-auto text-xs text-gray-400">
            <kbd className="px-1.5 py-0.5 text-xs border border-gray-200 rounded font-mono bg-white">
              Ctrl K
            </kbd>{' '}
            aç/kapat
          </span>
        </div>
      </div>
    </ArkaPlan>,
    document.body
  );
}
