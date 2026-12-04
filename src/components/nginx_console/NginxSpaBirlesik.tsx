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
// Nginx filoları'nı açar: `gorunur` dışarıdan iki anahtarın VEYA'sı olarak gelir. Sunucu da aynı kuralı
// uygular (server/nginx-console/index.cjs SEKME_YOLLARI: /spa-discovery/* iki anahtardan birini
// ister). networkDomain, sınıf ve ondan türeyen alanlar herkese gider (kullanıcı kararı 2026-12-02; sunucu
// yanıtı rolden bağımsız).
//
// ── NGINX FİLOLARI (kullanıcı, 2026-11-30; 2026-12-04 P5-P7) ──────────────────────────────
// Tutarlılık'taki Servisler / Paketler 2026-11-30'da "Envanter" alt sekmesi olarak buraya taşındı; 2026-12-04'te
// ikisi kalktı, bölümün adı "Nginx filoları" oldu: yalnız Internet ve Intranet görünümleri (SpaEnvanter).
//
// ── ÖZET ve BULGULAR (2026-12-02) ────────────────────────────────────────────────────
// "Özet" (SpaOzetGenel) ilk ve VARSAYILAN bölümdür: SPA / internet / intranet / ad kalıbı kartları ve ortam ×
// internet / intranet tablosu (kaçı Nginx'te). Eski Özet (SpaEnvanterOzet: sınıflama matrisi, S1-S8 kartları,
// satır tablosu) davranışı değişmeden dördüncü bölüm "Bulgular"a taşındı (Uygulamalar'a sorun süzgeci gelince
// kalkacak). Uçları /spa-discovery/envanter/ozet.
// BÖLÜM ADRESTE: `?tab=spadiscovery&bolum=ozet|kesif|filo|bulgular` okunur (spaBolumCoz); bölüm değişince
// yazılır (`replace`: geri tuşu bölüm geçmişiyle dolmaz). Eski `bolum=envanter` yer imi Nginx filoları'na düşer;
// geçersiz bölüm (eski `bolum=kapsam` dahil) varsayılana; `bolum=ozet` ya da bölümsüz eski derin link Bulgular
// süzgeç parametresi (OZET_PARAMLARI: soru, sorun, ac ...) taşıyorsa Bulgular açılır. Bulgular'dan çıkınca bu
// parametreler silinir.
//
// ── VERİ TAZELİĞİ (kullanıcı kararı P1, 2026-12-04) ─────────────────────────────────────
// Bölüm seçicinin üstünde, her bölümde görünen tek satır (SpaVeriTazeligi): sayfayı besleyen üç AWX işi ve Nginx Hub
// dökümü; altında yalnız sorun varsa kısa uyarı satırları. Eski sekme kaynak notu ve bölüm içi veri notları kalktı.
import React from 'react';
import { useSearchParams } from 'react-router-dom';
import NginxSpaDiscovery from './NginxSpaDiscovery';
import SpaEnvanter from './SpaEnvanter';
import SpaEnvanterOzet from './SpaEnvanterOzet';
import SpaOzetGenel from './SpaOzetGenel';
import SpaVeriTazeligi from './SpaVeriTazeligi';
import { OZET_PARAMLARI, spaBolumCoz, type SpaBolum as Bolum } from './spaEnvanterOzetSaf';

interface Props {
  /** `tab:nginx:spadiscovery` VEYA eski `tab:nginx:spa` yetkisi — tüm bölümleri açar. */
  gorunur: boolean;
  /** Bulgular satırındaki sunucu bağlantısı: Konfigürasyon sekmesinde o sunucuyu açar. */
  onOpen: (host: string) => void;
}

export default function NginxSpaBirlesik({ gorunur, onOpen }: Props) {
  const [searchParams, setSearchParams] = useSearchParams();
  const etkin: Bolum = spaBolumCoz(searchParams);
  const setBolum = (id: Bolum) =>
    setSearchParams(
      (p) => {
        const n = new URLSearchParams(p);
        if (id !== 'bulgular') {
          for (const k of OZET_PARAMLARI) {
            n.delete(k);
          }
        }
        n.set('tab', 'spadiscovery');
        n.set('bolum', id);
        return n;
      },
      { replace: true }
    );

  const bolumler: { id: Bolum; label: string; aciklama: string }[] = [
    {
      id: 'ozet',
      label: 'Özet',
      aciklama: 'Her ortamda kaç internet ve intranet SPA var, kaçı Nginx’e kurulmuş'
    },
    {
      id: 'kesif',
      label: 'Uygulamalar',
      aciklama:
        'OpenShift’teki SPA uygulamalarının tek listesi: istek alıyor mu, Nginx’te sürümü, reverse proxy durumu'
    },
    {
      id: 'filo',
      label: 'Nginx filoları',
      aciklama:
        'Yeni PROD Nginx sunucuları — Internet: servis başına location, sürüm, eşitlik, OpenShift, istek, CORS ve NO_CACHE; Intranet: uygulama başına aynı bilgiler ve geçiş takvimi'
    },
    {
      id: 'bulgular',
      label: 'Bulgular',
      aciklama:
        'PROD’da kurulmamış, sürümü farklı, konfigürasyonu sorunlu, yanlış filodaki ve 404 riski taşıyan uygulamalar'
    }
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
      <SpaVeriTazeligi />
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
              color: etkin === b.id ? 'var(--text-primary)' : 'var(--text-muted)'
            }}
          >
            {b.label}
          </button>
        ))}
      </div>
      {etkin === 'ozet' && <SpaOzetGenel />}
      {etkin === 'kesif' && <NginxSpaDiscovery />}
      {etkin === 'filo' && <SpaEnvanter />}
      {etkin === 'bulgular' && <SpaEnvanterOzet onOpen={onOpen} />}
    </div>
  );
}
