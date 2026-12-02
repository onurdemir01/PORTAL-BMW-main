// src/components/nginx_console/SpaEnvanter.tsx — Nginx Hub › SPA Uygulamaları › Envanter (2026-11-30).
//
// Kullanıcı: "Bunu tutarlılıktan SPA uygulamalarına taşıyalım mı? Gerekirse SPA uygulamalarının
// altında envanter sekmesi olsun ve oradan görüntüleyeyim." Tutarlılık'taki "Servisler"
// (ServisEnvanter) ve "Paketler" (PaketTutarlilik) buraya taşındı; hesap, filolar, ölçülemedi/yok
// ayrımı, networkDomain kuralı ve Kural A/B DEĞİŞMEDİ — yalnız konum ve yetki (uçlar
// /spa-discovery/envanter/*, sekme spadiscovery).
//
// KAYNAK NOTU: sekmenin tepesindeki not SPA Uygulamaları'nın (denetim tabloları + route envanteri)
// kaynağını yazar; bu bölümün verisi ise Nginx Hub dökümünden gelir. Not burada ayrıca çizilir ki
// kullanıcı yanlış işi tazelemesin.
//
// INTERNET (2026-12-02 ADIM D, varsayılan): yeni PROD internet filolarında servis başına sayfa (SpaInternetEnvanter).
// Servisler ve Paketler KALIR: Internet sekmesinde olmayanları taşırlar (Intranet filosu, Kural A "intranete
// dönüştürülmeli" listesi, networkDomain uygunluğu, dosya içeriği / config / sıkıştırma farkı, tanımsız dizin).
// INTRANET (2026-12-02 ADIM E): PROD intranet filosunda uygulama başına satır (SpaIntranetEnvanter); hücreler ve
// veri yüklemesi Internet ile ortak (SpaEnvanterOrtak).
import React, { useState } from 'react';
import { PaketTutarlilik } from './PaketTutarlilik';
import { ServisEnvanter } from './ServisEnvanter';
import SpaInternetEnvanter from './SpaInternetEnvanter';
import SpaIntranetEnvanter from './SpaIntranetEnvanter';
import { SourceNote } from './SourceNote';

type Gorunum = 'internet' | 'intranet' | 'servis' | 'paket';

export default function SpaEnvanter({ onOpen }: { onOpen: (host: string) => void }) {
  const [gorunum, setGorunum] = useState<Gorunum>('internet');
  return (
    <div className="space-y-3">
      <div
        className="inline-flex rounded-lg border p-0.5"
        style={{ borderColor: 'var(--border-subtle)', background: 'var(--bg-elevated)' }}
        role="tablist"
        aria-label="Envanter görünümü"
      >
        {(
          [
            ['internet', 'Internet'],
            ['intranet', 'Intranet'],
            ['servis', 'Servisler'],
            ['paket', 'Paketler'],
          ] as const
        ).map(([id, ad]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={gorunum === id}
            onClick={() => setGorunum(id)}
            className={`px-3 py-1 text-xs font-medium rounded-md ${gorunum === id ? 'shadow-sm' : ''}`}
            style={{
              background: gorunum === id ? 'var(--bg-surface)' : 'transparent',
              color: gorunum === id ? 'var(--text-primary)' : 'var(--text-secondary)',
            }}
          >
            {ad}
          </button>
        ))}
      </div>
      <SourceNote source="console" />
      {gorunum === 'internet' && <SpaInternetEnvanter />}
      {gorunum === 'intranet' && <SpaIntranetEnvanter />}
      {gorunum === 'servis' && <ServisEnvanter onOpen={onOpen} />}
      {gorunum === 'paket' && <PaketTutarlilik onOpen={onOpen} />}
    </div>
  );
}
