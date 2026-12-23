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
// hücresi de ad kalıbından geliyordu; yerini "Özet" aldı (sınıflama ekranı sonra Bulgular oldu, 2026-12-04 kalktı).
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
// ── ÖZET (2026-12-02); BULGULAR KALKTI (2026-12-04, kullanıcı kararı P3 / P7 / I53) ─────────────────
// "Özet" (SpaOzetGenel) ilk ve VARSAYILAN bölümdür: SPA / internet / intranet / ad kalıbı kartları ve ortam ×
// internet / intranet tablosu (kaçı Nginx'te). Bulgular bölümü (eski Özet: sınıflama matrisi, S1-S8 kartları, satır
// tablosu) 2026-12-04'te kalktı: satırın sorunları Uygulamalar'ın "Sorun" sütununda ve süzgecinde (altı soru +
// sayı), hükümlerin nedenleri satır açılımında.
// BÖLÜM ADRESTE: `?tab=spadiscovery&bolum=ozet|kesif|filo` okunur (spaBolumCoz); bölüm değişince yazılır
// (`replace`: geri tuşu bölüm geçmişiyle dolmaz). Eski `bolum=envanter` yer imi Nginx filoları'na düşer; eski
// `bolum=bulgular` ve sorun parametresi (`?soru=` / `?sorun=`, SORUN_PARAMLARI) taşıyan `bolum=ozet` / bölümsüz
// derin link Uygulamalar'ı açar ve sorun Uygulamalar'ın Sorun süzgecine düşer; geçersiz bölüm (eski `bolum=kapsam`
// dahil) varsayılana. Uygulamalar'dan çıkınca sorun parametreleri, bölüm değişince Bulgular'ın öteki (artık okunmayan)
// parametreleri (ESKI_BULGULAR_PARAMLARI) silinir.
//
// ── VERİ TAZELİĞİ (kullanıcı kararı P1, 2026-12-04) ─────────────────────────────────────
// Bölüm seçicinin üstünde, her bölümde görünen tek satır (SpaVeriTazeligi): sayfayı besleyen üç AWX işi ve Nginx Hub
// dökümü; altında yalnız sorun varsa kısa uyarı satırları. Eski sekme kaynak notu ve bölüm içi veri notları kalktı.
import React from 'react';
import { useSearchParams } from 'react-router-dom';
import NginxSpaDiscovery from './NginxSpaDiscovery';
import SpaEnvanter from './SpaEnvanter';
import SpaOzetGenel from './SpaOzetGenel';
import SpaVeriTazeligi from './SpaVeriTazeligi';
import {
  ESKI_BULGULAR_PARAMLARI,
  SORUN_PARAMLARI,
  spaBolumCoz,
  type SpaBolum as Bolum
} from './spaEnvanterOzetSaf';

interface Props {
  /** `tab:nginx:spadiscovery` VEYA eski `tab:nginx:spa` yetkisi — tüm bölümleri açar. */
  gorunur: boolean;
  /** Uygulamalar açılımındaki sunucu adı: Konfigürasyon'da o sunucuyu, dizini biliniyorsa uygulamayı da açar. */
  onOpen: (host: string, ns?: string, app?: string) => void;
}

export default function NginxSpaBirlesik({ gorunur, onOpen }: Readonly<Props>) {
  const [searchParams, setSearchParams] = useSearchParams();
  const etkin: Bolum = spaBolumCoz(searchParams);
  const setBolum = (id: Bolum) =>
    setSearchParams(
      (p) => {
        const n = new URLSearchParams(p);
        if (id !== 'kesif') {
          for (const k of SORUN_PARAMLARI) {
            n.delete(k);
          }
        }
        for (const k of ESKI_BULGULAR_PARAMLARI) {
          n.delete(k);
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
        'OpenShift’teki SPA uygulamalarının tek listesi: istek, route kapsamı, Nginx servisleri ve eşitliği, Nginx / OpenShift sürümü, ekip ve sorunlar'
    },
    {
      id: 'filo',
      label: 'Nginx filoları',
      aciklama:
        'Yeni PROD Nginx sunucuları — Internet: servis başına location, sürüm, eşitlik, OpenShift, istek, CORS ve NO_CACHE; Intranet: uygulama başına aynı bilgiler ve geçiş takvimi'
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
      {etkin === 'kesif' && <NginxSpaDiscovery onOpen={onOpen} />}
      {etkin === 'filo' && <SpaEnvanter />}
    </div>
  );
}
