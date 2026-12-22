// src/components/logx_v2/steps/legacy/AppSearchStep.tsx — uygulama envanterine dayalı aranabilir
// uygulama seçimi. DB erişilemezse (fallbackMode) otomatik olarak son bilinen snapshot'a
// düşer ve kullanıcıya bunu açıkça bildirir (plan dosyası karar §2 — sayfa-geneli otomatik
// fallback).
import React, { useEffect, useRef, useState } from 'react';
import {
  MagnifyingGlassIcon,
  ExclamationTriangleIcon,
  PlusIcon
} from '@heroicons/react/24/outline';
import { logxV2Api } from '@/api/logxV2Api';
import { tekTamEslesme } from '@/utils/derinBaglanti';
import { acilincaOdakla } from '@/components/common/pencereKlavye';

// Sunucudaki `SAFE_MANUAL_APP_RE` ile AYNI (server/logx/v2/legacy.cjs). Eskiden
// istemci yalnizca uzunluga bakiyordu; kotu bicimli bir ad (bosluk iceren gibi)
// kullanici sunuculari da sectikten SONRA, kesif aninda reddediliyordu.
const SAFE_MANUAL_APP_RE = /^[A-Za-z0-9._-]{1,128}$/;

// ÖN-DOLUM (Application Hub derin bağlantısı, 2026-11-08): `initialSearch` kutuyu doldurur;
// `autoSelectExact` açıksa İLK aramada liste tek satırsa ve o satır aranan adın kendisiyse
// uygulama kendiliğinden seçilir. Taban ad + -D/-T/-Q varyantlarında seçim YAPILMAZ, kullanıcı
// seçer (OpsX AppSearchStep ile aynı kural). Listede hiç yoksa Enter / "adıyla devam et" yolu açık.
const AppSearchStep: React.FC<{
  onSelect: (app: string) => void;
  busy?: boolean;
  initialSearch?: string;
  autoSelectExact?: boolean;
}> = ({ onSelect, busy, initialSearch, autoSelectExact }) => {
  const [search, setSearch] = useState(initialSearch ?? '');
  const [onDolumNotu, setOnDolumNotu] = useState<string | null>(null);
  // Otomatik seçim YALNIZ ilk aramada denenir; kullanıcı yazmaya başladıysa bir daha asla.
  const otomatikRef = useRef<string | null>(
    autoSelectExact && initialSearch ? initialSearch : null
  );
  const onSelectRef = useRef(onSelect);
  useEffect(() => {
    onSelectRef.current = onSelect;
  }, [onSelect]);
  const [apps, setApps] = useState<string[]>([]);
  const [fallbackMode, setFallbackMode] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      setLoading(true);
      setError(null);
      logxV2Api
        .searchLegacyApps(search)
        .then((r) => {
          const liste = r.apps ?? [];
          setApps(liste);
          setFallbackMode(!!r.fallbackMode);
          const hedef = otomatikRef.current;
          if (hedef === null) {
            return;
          }
          otomatikRef.current = null;
          if (search !== hedef) {
            return;
          }
          const tam = tekTamEslesme(liste, hedef);
          if (tam) {
            onSelectRef.current(tam);
            return;
          }
          setOnDolumNotu(
            liste.length === 0
              ? `“${hedef}” envanterde bulunamadı — adıyla devam edebilir ya da başka uygulama arayabilirsiniz.`
              : `“${hedef}” için ${liste.length} eşleşme var — log alınacak uygulamayı seçin.`
          );
        })
        .catch((err) => setError(err instanceof Error ? err.message : String(err)))
        .finally(() => setLoading(false));
    }, 250);
    return () => clearTimeout(timer);
  }, [search]);

  // GONDERILECEK DEGER: envanterle ayni bicimde olmasi icin BUYUK HARF.
  const typed = search.trim().toUpperCase();
  // Listede zaten varsa serbest metin dugmesi CIKMAZ — kullanici ayni adi iki
  // farkli yoldan girip yinelenen kayit uretmesin.
  const exactExists = apps.some((a) => a.toUpperCase() === typed);
  const typedFormatBad = typed.length > 0 && !SAFE_MANUAL_APP_RE.test(typed);
  const canAddFreeText = typed.length >= 2 && !loading && !exactExists && !typedFormatBad;

  return (
    <div className="space-y-3">
      {onDolumNotu && (
        <div
          data-testid="logx-app-ondolum-notu"
          className="flex items-start gap-2 rounded-xl border border-[var(--status-warning)] bg-[var(--status-warning-bg)] p-3 text-xs text-[var(--status-warning-text)]"
        >
          <ExclamationTriangleIcon className="w-4 h-4 flex-shrink-0 mt-0.5" />
          <span>{onDolumNotu}</span>
        </div>
      )}
      {fallbackMode && (
        <div className="flex items-start gap-2 bg-amber-50 border border-amber-100 rounded-xl p-3 text-xs text-amber-800">
          <ExclamationTriangleIcon className="w-4 h-4 flex-shrink-0 mt-0.5" />
          <span>
            Envanter veritabanına şu an erişilemiyor — son bilinen uygulama listesi (snapshot)
            gösteriliyor.
          </span>
        </div>
      )}
      <div className="relative">
        <MagnifyingGlassIcon className="w-4 h-4 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
        <input
          // Adim kullanici secimiyle acilir: odak arama kutusuna; sayfa ilk yuklenirken tasinmaz (autoFocus degil; bkz. pencereKlavye).
          ref={acilincaOdakla}
          value={search}
          onChange={(e) => {
            otomatikRef.current = null;
            setSearch(e.target.value);
          }}
          // ENTER: tam eslesme varsa onu, listede yoksa yazilan adi, tek sonuc varsa
          // onu secer; fareye gerek kalmadan ilerlenir.
          onKeyDown={(e) => {
            if (e.key !== 'Enter' || busy) {
              return;
            }
            const tam = apps.find((a) => a.toUpperCase() === typed);
            if (tam) {
              onSelect(tam);
            } else if (canAddFreeText) {
              onSelect(typed);
            } else if (!loading && apps.length === 1) {
              onSelect(apps[0]);
            } else {
              return;
            }
            e.preventDefault();
          }}
          placeholder="Uygulama adı ara ya da yazın (Enter ile devam)..."
          className="w-full pl-9 pr-3 py-2.5 text-sm border border-[var(--border)] rounded-xl outline-none focus:border-[var(--accent)] focus:ring-1 focus:ring-[var(--accent)] transition"
        />
      </div>
      {error && <p className="text-sm text-red-600">{error}</p>}
      {typedFormatBad && (
        <p className="text-xs text-[var(--status-danger)]" data-testid="logx-app-bicim">
          Geçersiz karakter. Uygulama adında yalnızca harf, rakam, nokta, alt çizgi ve tire
          kullanılabilir (boşluk olamaz).
        </p>
      )}

      {/* LISTEDE OLMAYAN UYGULAMA — SERBEST METIN.
          Uygulama SADECE envanter listesinden secilebiliyordu; envantere henuz
          girmemis (ya da adi farkli kaydedilmis) bir uygulama icin kullanicinin
          hicbir yolu yoktu ve akis orada BITIYORDU.

          ONGORULUR: dugmenin uzerinde tam olarak NE gonderilecegi (BUYUK HARFE
          cevrilmis hali) yaziyor — kullanici yazdigini degil GONDERILECEGI goruyor.
          Ayrica listede zaten varsa dugme HIC cikmaz (yinelenen giris uretmesin). */}
      {canAddFreeText && (
        <button
          type="button"
          onClick={() => onSelect(typed)}
          disabled={busy}
          className="w-full flex items-start gap-2 rounded-xl border border-dashed border-[var(--accent)] bg-[var(--accent-bg)] p-3 text-left disabled:opacity-50"
        >
          <PlusIcon
            aria-hidden="true"
            className="w-4 h-4 flex-shrink-0 mt-0.5 text-[var(--accent)]"
          />
          <span className="min-w-0">
            <span className="block text-sm text-[var(--text-primary)]">
              Listede yok — <span className="font-mono font-semibold">{typed}</span> adıyla devam et
            </span>
            <span className="mt-0.5 block text-xs text-[var(--text-muted)]">
              Bu ad envanterde bulunamadı. Yazdığınız değer büyük harfe çevrilerek gönderilir;
              sonraki adımda sunucuyu da elle girebilirsiniz.
            </span>
            {/* NE OLACAGINI SOYLE. Kullanici elle yazdigi adin envantere KAYDEDILDIGINI
                sanabilir — hicbir yerde aksi yazmiyordu. Portal envanter tablosuna
                (MWAppsInventory, kurumsal DB) YAZMAZ; oraya duzenli tarama yazar. */}
            <span className="mt-1 block text-xs text-[var(--text-muted)]">
              Bu değer <strong>envantere kaydedilmez</strong>. Envanter düzenli taramayla
              güncellenir; ad eklendiğinde listede kendiliğinden görünür.
            </span>
          </span>
        </button>
      )}

      <div className="max-h-72 overflow-y-auto border border-[var(--border)] rounded-xl divide-y divide-[var(--border)]">
        {loading ? (
          <p className="text-sm text-[var(--text-muted)] text-center py-6">Aranıyor...</p>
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

export default AppSearchStep;
