// src/components/nginx_console/NginxSpaBirlesik.tsx — "SPA" ve "Gerçek SPA Keşfi"
// sekmeleri BİRLEŞTİRİLDİ (kullanıcı, 2026-10-08).
//
// Kullanıcı: "Bu Nginx Hub'daki SPA ile Gerçek SPA Keşfi sayfalarını birleştirelim
// istiyorum, çünkü kafa karıştırmaya başladı. Şimdi bu SPA sayfasında Dev/Test/QA/Prod
// diye çıkan bar gösterimleri var, bir de Production Taşımaları sayfası var. Bunlar
// olduğu gibi Gerçek SPA Keşfi sayfasına taşıyabiliriz."
// Production Taşımaları katmanı 2026-11-30 kaldırıldı (kullanıcı kararı).
//
// ── NEDEN SARMALAYICI, NEDEN BİLEŞENLERİN İÇİNE GİRİLMEDİ ──────────────────────────
// `NginxSpaDiscovery` 2.500 satır, `NginxSpaAudit` kendi katman anahtarını (internet /
// intranet) taşıyor. İkisini tek bileşene eritmek, davranışı korumak istediğimiz
// yerde (kullanıcı "olduğu gibi" dedi) en riskli yol olurdu. Bu kabuk yalnızca ALT SEKME
// tutar; iki sayfa da olduğu gibi kalır.
//
// ── YETKİ ──────────────────────────────────────────────────────────────────────────
// İki sekmenin AYRI görünürlük anahtarı vardı (`tab:nginx:spa`, `tab:nginx:spadiscovery`).
// Birleşince anahtarlardan birini çöpe atmak, yalnız ona yetkisi olan kullanıcının
// erişimini SESSİZCE kaldırırdı. Bu yüzden `kapsamGorunur` dışarıdan gelir: Kapsam alt
// sekmesi yalnız eski `tab:nginx:spa` yetkisi olanlara görünür.
//
// ── ENVANTER (kullanıcı, 2026-11-30) ─────────────────────────────────────────────────
// Tutarlılık'taki Servisler / Paketler buraya "Envanter" alt sekmesi olarak taşındı (SpaEnvanter).
// Uçları (/spa-discovery/envanter/*) sunucuda `tab:nginx:spadiscovery`'ye bağlı; bu yüzden bölüm
// `kesifGorunur` ile açılır — yalnız `tab:nginx:spa` yetkisi olan kullanıcıya 403 veren bir
// ekran gösterilmez.
//
// ── ÖZET (2026-12-01) ────────────────────────────────────────────────────────────────
// "SPA Envanter Özeti" (SpaEnvanterOzet) ilk ve VARSAYILAN bölümdür: sınıflama matrisi, PROD Nginx
// sağlığı ve risk kartları tek ekranda. Uçları /spa-discovery/envanter/ozet (sekme spadiscovery), bu yüzden
// o da `kesifGorunur` ile açılır. `tab:nginx:spa` eşlemesi DEĞİŞMEDİ (yetki genişlemesi kullanıcı onayı ister).
// BÖLÜM ADRESTE: `?tab=spadiscovery&bolum=ozet|kesif|envanter|kapsam` okunur; bölüm değişince yazılır
// (`replace`; IntranetSpaPage kalıbı). Geçersiz ya da yetkisiz bölüm varsayılana düşer. Özet'ten çıkınca
// Özet'in süzgeç parametreleri (OZET_PARAMLARI) silinir.
import React from 'react';
import { useSearchParams } from 'react-router-dom';
import NginxSpaDiscovery from './NginxSpaDiscovery';
import { NginxSpaAudit } from '@/components/DenetimPage';
import SpaEnvanter from './SpaEnvanter';
import SpaEnvanterOzet from './SpaEnvanterOzet';
import { OZET_PARAMLARI } from './spaEnvanterOzetSaf';

type Bolum = 'ozet' | 'kesif' | 'envanter' | 'kapsam';
const BOLUMLER: readonly Bolum[] = ['ozet', 'kesif', 'envanter', 'kapsam'];

interface Props {
  /** Eski `tab:nginx:spa` yetkisi — Ortamlar alt sekmesini açar. */
  kapsamGorunur: boolean;
  /** Eski `tab:nginx:spadiscovery` yetkisi — Gerçek Keşif alt sekmesini açar. */
  kesifGorunur: boolean;
  /** Envanter'deki sunucu bağlantısı: Konfigürasyon sekmesinde o sunucuyu açar. */
  onOpen: (host: string) => void;
}

export default function NginxSpaBirlesik({ kapsamGorunur, kesifGorunur, onOpen }: Props) {
  // İLK BÖLÜM YETKİYE GÖRE: yalnız Kapsam yetkisi olan kullanıcıya boş bir "Özet"
  // ekranı açmak, "veri yok" ile "yetkin yok"u karıştırmak olurdu.
  const [searchParams, setSearchParams] = useSearchParams();
  const adres = searchParams.get('bolum');
  const bolum: Bolum = BOLUMLER.includes(adres as Bolum) ? (adres as Bolum) : 'ozet';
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

  const bolumler: { id: Bolum; label: string; aciklama: string; gorunur: boolean }[] = [
    {
      id: 'ozet',
      label: 'Özet',
      aciklama:
        'SPA Envanter Özeti — ortam × internet / intranet, PROD Nginx deploy / sürüm / konfig / eşlenik, yanlış filo ve 404 riski',
      gorunur: kesifGorunur,
    },
    {
      id: 'kesif',
      label: 'Uygulamalar',
      aciklama:
        'OpenShift (ARK) SPA uygulamaları — pod içinde nginx ölçümü, istek ve reverse proxy durumu',
      gorunur: kesifGorunur,
    },
    {
      id: 'envanter',
      label: 'Envanter',
      aciklama:
        'Yeni PROD SPA filolarında (Glomo / Non-Glomo / Intranet) servis ve paket envanteri — tanım, sürüm ve networkDomain uygunluğu',
      gorunur: kesifGorunur,
    },
    {
      id: 'kapsam',
      label: 'Ortamlar',
      aciklama: 'Dev/Test/QA/Prod kapsam barları, route istatistikleri ve PROD taşıma özeti',
      gorunur: kapsamGorunur,
    },
  ];
  const acik = bolumler.filter((b) => b.gorunur);

  // HİÇBİR BÖLÜME YETKİ YOKSA bunu AÇIKÇA söyle. Boş bir kabuk göstermek, kullanıcının
  // veri bekleyip beklemediğini bilmemesi demekti.
  if (acik.length === 0) {
    return (
      <div className="text-sm px-4 py-6" style={{ color: 'var(--text-muted)' }}>
        Bu bölüm için görünürlük yetkiniz yok.
      </div>
    );
  }

  const etkin = acik.some((b) => b.id === bolum) ? bolum : acik[0].id;

  return (
    <div className="space-y-3">
      {/* Tek bölüm görünüyorsa alt sekme çubuğu GÖSTERİLMEZ: tıklanacak tek şey olan
          bir sekme çubuğu gürültüdür. */}
      {acik.length > 1 && (
        <div
          className="flex items-center gap-1 p-1 rounded-lg w-fit"
          style={{ background: 'var(--bg-elevated)' }}
        >
          {acik.map((b) => (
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
      )}
      {etkin === 'ozet' && <SpaEnvanterOzet onOpen={onOpen} />}
      {etkin === 'kesif' && <NginxSpaDiscovery />}
      {etkin === 'envanter' && <SpaEnvanter onOpen={onOpen} />}
      {etkin === 'kapsam' && <NginxSpaAudit />}
    </div>
  );
}
