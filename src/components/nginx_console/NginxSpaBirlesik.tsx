// src/components/nginx_console/NginxSpaBirlesik.tsx — "SPA" ve "Gerçek SPA Keşfi"
// sekmeleri BİRLEŞTİRİLDİ (kullanıcı, 2026-10-08).
//
// Kullanıcı: "Bu Nginx Hub'daki SPA ile Gerçek SPA Keşfi sayfalarını birleştirelim
// istiyorum, çünkü kafa karıştırmaya başladı. Şimdi bu SPA sayfasında Dev/Test/QA/Prod
// diye çıkan bar gösterimleri var, bir de Production Taşımaları sayfası var. Bunlar
// olduğu gibi Gerçek SPA Keşfi sayfasına taşıyabiliriz."
// Production Taşımaları katmanı 2026-11-30 kaldırıldı (kullanıcı kararı).
// "Ortamlar" bölümü (eski NginxSpaAudit: Dev/Test/QA/Prod kapsam barları, route istatistikleri,
// PROD taşıma özeti) 2026-12-01 kaldırıldı: SPA'yı AD kalıbıyla (-app-) sınıflıyordu, internet
// hücresi de ad kalıbından geliyordu; yerini "Özet" (SpaEnvanterOzet) aldı.
//
// Bu kabuk yalnızca ALT SEKME tutar; bölümlerin her biri kendi bileşenidir.
//
// ── YETKİ ──────────────────────────────────────────────────────────────────────────
// İki sekmenin AYRI görünürlük anahtarı vardı (`tab:nginx:spa`, `tab:nginx:spadiscovery`).
// Anahtarlardan birini çöpe atmak, yalnız ona yetkisi olan kullanıcının erişimini SESSİZCE
// kaldırırdı. Ortamlar kalkınca (2026-12-01) `tab:nginx:spa` yetkisi de Özet / Uygulamalar /
// Envanter'i açar: `gorunur` dışarıdan iki anahtarın VEYA'sı olarak gelir. Sunucu da aynı kuralı
// uygular (server/nginx-console/index.cjs SEKME_YOLLARI: /spa-discovery/* iki anahtardan birini
// ister). networkDomain, sınıf ve ondan türeyen alanlar herkese gider (kullanıcı kararı 2026-12-02; sunucu
// yanıtı rolden bağımsız).
//
// ── ENVANTER (kullanıcı, 2026-11-30) ─────────────────────────────────────────────────
// Tutarlılık'taki Servisler / Paketler buraya "Envanter" alt sekmesi olarak taşındı (SpaEnvanter).
//
// ── ÖZET (2026-12-01) ────────────────────────────────────────────────────────────────
// "SPA Envanter Özeti" (SpaEnvanterOzet) ilk ve VARSAYILAN bölümdür: sınıflama matrisi, PROD Nginx
// sağlığı ve risk kartları tek ekranda. Uçları /spa-discovery/envanter/ozet.
// BÖLÜM ADRESTE: `?tab=spadiscovery&bolum=ozet|kesif|envanter` okunur; bölüm değişince yazılır
// (`replace`; IntranetSpaPage kalıbı). Geçersiz bölüm (eski `bolum=kapsam` yer imleri dahil)
// varsayılana düşer. Özet'ten çıkınca Özet'in süzgeç parametreleri (OZET_PARAMLARI) silinir.
import React from 'react';
import { useSearchParams } from 'react-router-dom';
import NginxSpaDiscovery from './NginxSpaDiscovery';
import SpaEnvanter from './SpaEnvanter';
import SpaEnvanterOzet from './SpaEnvanterOzet';
import { OZET_PARAMLARI } from './spaEnvanterOzetSaf';

type Bolum = 'ozet' | 'kesif' | 'envanter';
const BOLUMLER: readonly Bolum[] = ['ozet', 'kesif', 'envanter'];

interface Props {
  /** `tab:nginx:spadiscovery` VEYA eski `tab:nginx:spa` yetkisi — tüm bölümleri açar. */
  gorunur: boolean;
  /** Envanter'deki sunucu bağlantısı: Konfigürasyon sekmesinde o sunucuyu açar. */
  onOpen: (host: string) => void;
}

export default function NginxSpaBirlesik({ gorunur, onOpen }: Props) {
  const [searchParams, setSearchParams] = useSearchParams();
  const adres = searchParams.get('bolum');
  const etkin: Bolum = BOLUMLER.includes(adres as Bolum) ? (adres as Bolum) : 'ozet';
  const setBolum = (id: Bolum) =>
    setSearchParams(
      (p) => {
        const n = new URLSearchParams(p);
        if (id !== 'ozet') for (const k of OZET_PARAMLARI) n.delete(k);
        n.set('tab', 'spadiscovery');
        n.set('bolum', id);
        return n;
      },
      { replace: true },
    );

  const bolumler: { id: Bolum; label: string; aciklama: string }[] = [
    {
      id: 'ozet',
      label: 'Özet',
      aciklama:
        'SPA Envanter Özeti — ortam × internet / intranet, PROD Nginx deploy / sürüm / konfig / eşlenik, yanlış filo ve 404 riski',
    },
    {
      id: 'kesif',
      label: 'Uygulamalar',
      aciklama:
        'OpenShift (ARK) SPA uygulamaları — pod içinde nginx ölçümü, istek ve reverse proxy durumu',
    },
    {
      id: 'envanter',
      label: 'Envanter',
      aciklama:
        'Yeni PROD SPA filolarında (Glomo / Non-Glomo / Intranet) servis ve paket envanteri — tanım, sürüm ve networkDomain uygunluğu',
    },
  ];

  // YETKİ YOKSA bunu AÇIKÇA söyle. Boş bir kabuk göstermek, kullanıcının veri bekleyip
  // beklemediğini bilmemesi demekti.
  if (!gorunur) {
    return (
      <div className="text-sm px-4 py-6" style={{ color: 'var(--text-muted)' }}>
        Bu bölüm için görünürlük yetkiniz yok.
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div
        className="flex items-center gap-1 p-1 rounded-lg w-fit"
        style={{ background: 'var(--bg-elevated)' }}
      >
        {bolumler.map((b) => (
          <button
            key={b.id}
            type="button"
            onClick={() => setBolum(b.id)}
            title={b.aciklama}
            className={`px-3 py-1.5 text-xs font-medium rounded-md ${etkin === b.id ? 'shadow-sm' : ''}`}
            style={{
              background: etkin === b.id ? 'var(--bg-surface)' : 'transparent',
              color: etkin === b.id ? 'var(--text-primary)' : 'var(--text-muted)',
            }}
          >
            {b.label}
          </button>
        ))}
      </div>
      {etkin === 'ozet' && <SpaEnvanterOzet onOpen={onOpen} />}
      {etkin === 'kesif' && <NginxSpaDiscovery />}
      {etkin === 'envanter' && <SpaEnvanter onOpen={onOpen} />}
    </div>
  );
}
