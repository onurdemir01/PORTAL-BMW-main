// src/components/common/sihirbaz/UygulamaAramaAdimi.tsx — Telnet ve FileX sihirbazlarinin ORTAK uygulama
// secimi (2026-11-24; iki kopyaydi). OpsX'in AppSearchStep'iyle ayni davranis: aranabilir liste (250 ms
// gecikmeli arama), eksik / eski liste uyarisi, okunamayan liste "Sonuc yok" degil "okunamadi".
import React, { useEffect, useRef, useState } from 'react';
import { MagnifyingGlassIcon } from '@heroicons/react/24/outline';
import { acilincaOdakla } from '@/components/common/pencereKlavye';
import { guncelOku } from '@/hooks/useSonIstek';
import AramaListesiNotu, { type AramaDurumu } from './AramaListesiNotu';

const UygulamaAramaAdimi: React.FC<{
  onSelect: (app: string) => void;
  busy?: boolean;
  /** Modulun uygulama arama ucu (searchApps). */
  ara: (search: string) => Promise<{ ok: boolean; apps?: string[] } & AramaDurumu>;
  /**
   * Adim acilinca odak arama kutusuna (adim kullanici secimiyle aciliyorsa). Kutu sayfanin ILK icerigiyse odak
   * tasinmaz: ekran okuyucu kullanicisi sayfanin basini atlamasin (Sonar S9379; autoFocus yok).
   */
  odakla?: boolean;
}> = ({ onSelect, busy, ara, odakla = false }) => {
  const [search, setSearch] = useState('');
  const [apps, setApps] = useState<string[]>([]);
  const [durum, setDurum] = useState<AramaDurumu>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // Arama yalniz metin degisince kosar; sarmalayicinin her render'da yeni `ara` vermesi aramayi tetiklemez.
  const araRef = useRef(ara);
  useEffect(() => {
    araRef.current = ara;
  }, [ara]);

  useEffect(() => {
    let guncel = true;
    const timer = setTimeout(() => {
      setLoading(true);
      setError(null);
      void guncelOku(() => guncel, araRef.current(search), {
        yaz: (r) => {
          setApps(r.apps ?? []);
          setDurum(r);
        },
        hata: setError,
        bitti: () => setLoading(false)
      });
    }, 250);
    return () => {
      guncel = false;
      clearTimeout(timer);
    };
  }, [search]);

  return (
    <div className="space-y-3">
      <AramaListesiNotu durum={durum} />
      <div className="relative">
        <MagnifyingGlassIcon className="w-4 h-4 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
        <input
          // Odak acilista bir kez (autoFocus degil; bkz. pencereKlavye).
          ref={odakla ? acilincaOdakla : undefined}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Uygulama adı ara..."
          aria-label="Uygulama adı ara"
          className="w-full pl-9 pr-3 py-2.5 text-sm border border-[var(--border)] rounded-xl outline-none focus:border-[var(--accent)] focus:ring-1 focus:ring-[var(--accent)] transition"
        />
      </div>
      {error && <p className="text-sm text-red-600">{error}</p>}
      <div className="max-h-72 overflow-y-auto border border-[var(--border)] rounded-xl divide-y divide-[var(--border)]">
        {loading ? (
          <p className="text-sm text-[var(--text-muted)] text-center py-6">Aranıyor...</p>
        ) : error ? (
          <p className="text-sm text-[var(--text-muted)] text-center py-6">Liste okunamadı.</p>
        ) : apps.length === 0 ? (
          <p className="text-sm text-[var(--text-muted)] text-center py-6">Sonuç yok.</p>
        ) : (
          apps.map((app) => (
            <button
              key={app}
              onClick={() => onSelect(app)}
              disabled={busy}
              className="w-full text-left px-4 py-2.5 text-sm text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] transition-colors active:bg-[var(--bg-elevated)] disabled:opacity-50 disabled:pointer-events-none"
            >
              {app}
            </button>
          ))
        )}
      </div>
    </div>
  );
};

export default UygulamaAramaAdimi;
