// src/components/oco/OcoGecmis.tsx — OCO ayrıntı sayfasının "Geçmiş" sekmesi ve senkron notları (2026-12-14).
//
// Kullanıcı: "bu kayıt hem hedeften sync olmalı hem de DB'de bir yeri olmalı". Portal, takvim her çekildiğinde
// OCO'yu DB'ye yazar (server/oco/senkron.cjs); durum, planlanan / gerçekleşen pencere ya da etki değişince eski → yeni
// satırı düşer. Burası onu zaman çizgisi olarak gösterir: durumlar takvimle aynı renkte (DURUM_TON).
import React from 'react';
import { ExclamationTriangleIcon } from '@heroicons/react/24/outline';
import { fmtDateTime } from '@/utils/datetime';
import { Chip, DURUM_TON } from '@/components/oco/OcoOrtak';
import type { OcoGecmisSatiri, OcoSenkron } from '@/components/oco/ocoKayit';

const ALAN_ADI: Record<string, string> = { durum: 'OCO durumu', etki: 'Etki' };
ALAN_ADI.plan_bas = 'Planlanan başlangıç';
ALAN_ADI.plan_bit = 'Planlanan bitiş';
ALAN_ADI.ger_bas = 'Gerçekleşen başlangıç';
ALAN_ADI.ger_bit = 'Gerçekleşen bitiş';
const TARIH_ALANI = new Set(['plan_bas', 'plan_bit', 'ger_bas', 'ger_bit']);
const SOLUK = 'text-[var(--text-muted)]';

function Deger({ alan, deger }: Readonly<{ alan: string; deger: string | null }>) {
  if (!deger) {
    return <span className={SOLUK}>(boş)</span>;
  }
  if (alan === 'durum') {
    return <Chip tone={DURUM_TON[deger]}>{deger}</Chip>;
  }
  if (TARIH_ALANI.has(alan)) {
    return <span>{fmtDateTime(deger)}</span>;
  }
  return <span>{deger}</span>;
}

interface GecmisProps {
  gecmis: readonly OcoGecmisSatiri[];
  senkron: OcoSenkron | null;
}

export function OcoGecmis({ gecmis, senkron }: Readonly<GecmisProps>) {
  if (!senkron) {
    return (
      <p className={`text-[12px] ${SOLUK}`} data-testid="oco-gecmis-yok">
        Bu OCO Portal veritabanında henüz yok: senkron takvim servisten çekildiğinde yazar. Geçmiş o
        andan sonraki değişiklikleri gösterir.
      </p>
    );
  }
  if (gecmis.length === 0) {
    return (
      <p className={`text-[12px] ${SOLUK}`} data-testid="oco-gecmis-bos">
        Portal bu OCO'yu {fmtDateTime(senkron.ilkGorulme)} tarihinde ilk gördüğünden beri durum,
        pencere ya da etki değişmedi.
      </p>
    );
  }
  return (
    <ol className="space-y-2" data-testid="oco-gecmis" aria-label="OCO değişiklik geçmişi">
      {gecmis.map((g) => (
        <li key={`${g.zaman}-${g.alan}`} className="flex flex-wrap items-center gap-2 text-xs">
          <span className={`font-mono text-[11px] ${SOLUK}`}>{fmtDateTime(g.zaman)}</span>
          <span className="font-medium text-[var(--text-secondary)]">
            {ALAN_ADI[g.alan] ?? g.alan}
          </span>
          <Deger alan={g.alan} deger={g.eski} />
          <span aria-hidden="true" className={SOLUK}>
            →
          </span>
          <span className="sr-only">yeni değer</span>
          <Deger alan={g.alan} deger={g.yeni} />
        </li>
      ))}
    </ol>
  );
}

/** Servis okunamadı, Portal'daki son senkron gösteriliyor: kullanıcı bunu bilmeli ("okunamadı" != "yok"). */
interface UyariProps {
  hata?: string;
  zaman?: string | null;
}

// SMART AÇILAMADI (2026-12-15): numara Smart'ın adım kimliğini istiyorsa sunucu Smart'a sorar; alamazsa bu sayfayı
// ?smart=<sebep>[&alanlar=a,b] ile açar. Alanlar Smart yanıtının yalnız ADLARI (değer değil): hangi uca geçileceği
// bu listeden anlaşılır.
const SMART_SEBEBI: Record<string, string> = {};
SMART_SEBEBI.yok = 'Smart bu OCO için adım kimliğini (StateInstanceId) döndürmedi.';
SMART_SEBEBI.hata = "Smart'a sorulamadı (bağlantı ya da yetki); ayrıntı sunucu günlüğünde.";
SMART_SEBEBI.yapilandirilmamis = 'Smart bağlantısı yapılandırılmamış (Admin > Sistem > Smart).';
const AZAMI_SMART_ALANI = 30;

interface SmartUyarisiProps {
  /** ?smart= değeri (sunucunun yönlendirme sebebi). */
  kod: string | null;
  /** ?alanlar= değeri (Smart yanıtının alan adları, virgüllü). */
  alanlar: string | null;
}

export function SmartUyarisi({ kod, alanlar: ham }: Readonly<SmartUyarisiProps>) {
  // Yalniz tanimli sebepler: adresten gelen deger nesnenin kendi anahtari olmali (`constructor` vb. degil).
  const anahtar = kod || '';
  if (!Object.hasOwn(SMART_SEBEBI, anahtar)) {
    return null;
  }
  const sebep = SMART_SEBEBI[anahtar];
  const alanlar = (ham || '').split(',').filter(Boolean).slice(0, AZAMI_SMART_ALANI);
  return (
    <output
      data-testid="oco-smart-uyari"
      className="flex items-start gap-2 rounded-lg border border-[var(--status-warning)] bg-[var(--status-warning-bg)] px-3 py-2 text-[12px] text-[var(--status-warning-text)]"
    >
      <ExclamationTriangleIcon aria-hidden="true" className="h-4 w-4 shrink-0" />
      <span className="min-w-0 break-words">
        Smart sayfası açılamadı: {sebep}
        {alanlar.length > 0 && ` Smart'ın döndürdüğü alanlar: ${alanlar.join(', ')}.`}
      </span>
    </output>
  );
}

export function DbYedegiUyarisi({ hata, zaman }: Readonly<UyariProps>) {
  return (
    <output
      data-testid="oco-db-yedegi"
      className="flex items-start gap-2 rounded-lg border border-[var(--status-warning)] bg-[var(--status-warning-bg)] px-3 py-2 text-[12px] text-[var(--status-warning-text)]"
    >
      <ExclamationTriangleIcon aria-hidden="true" className="h-4 w-4 shrink-0" />
      <span className="min-w-0 break-words">
        OCO servisi şu an okunamadı{hata && ` (${hata})`}. Portal'daki son senkron gösteriliyor
        {zaman && ` (${fmtDateTime(zaman)})`}; tüm alanlar servis dönünce görünür.
      </span>
    </output>
  );
}
