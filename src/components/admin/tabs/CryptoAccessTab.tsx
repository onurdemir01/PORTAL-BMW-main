// src/components/admin/tabs/CryptoAccessTab.tsx — Admin > "Crypto Hub Erişimi" (2026-10-01).
//
// Kullanıcı: "Admin merkezinde Crypto Hub'ın görünümünü komple ayır, erişime, Nginx Hub
// erişimi gibi ekle. Çünkü Metaco ve Wyden tarafını farklı ekiplere göstereceğiz."
//
// Model Nginx Hub ile aynı: sayfa + SEÇİLEN uygulamalar. Fark, buradaki öğelerin SIKI
// olması — Crypto Hub sayfası zaten sıkı (kullanıcının 2026-09-26 isteği), uygulama
// öğeleri de öyle. Açık kural olmadan hiçbiri görünmez ve admin muafiyeti de yoktur.
//
// E-POSTA SEÇENEĞİ VAR: Crypto Hub kuralları üretimde e-postayla giriliyor (LDAP kullanıcı
// adı bilinmeden). Denetim/Nginx panelleri eskisi gibi yalnız kullanıcı + grup gösterir.
import React from 'react';
import { cryptoAccessApi } from '@/api/adminApi';
import { TabAccessPanel } from './TabAccessPanel';

const APP_LABELS: Record<string, string> = {
  metaco: 'Metaco',
  wyden: 'Wyden',
  // Yalnız bu seçilirse kişi Crypto Hub'da YALNIZ "Indexer / Node" sekmesini görür ve talep
  // açabilir; Metaco'nun diğer sekmeleri ve işlemleri kapalı kalır (2026-11-02).
  node: 'Indexer / Node değişikliği talebi',
  // Yalnız bu seçilirse kişi Metaco production ortamlarında YALNIZ Indexer / Node değerlerini
  // görür (maskeli, salt okunur); talep, işlem ve test ortamları kapalı kalır (2026-12-10).
  prod: 'Production görüntüleme (salt okunur)'
};

export default function CryptoAccessTab() {
  return (
    <TabAccessPanel
      api={cryptoAccessApi}
      labels={APP_LABELS}
      subject="Crypto Hub"
      title="Crypto Hub uygulama erişimi"
      principalTypes={['email', 'user', 'group']}
      tabWord="uygulama"
      emptyText="Henüz kimseye açılmamış — Crypto Hub'ı kimse görmüyor (yöneticiler dahil)."
      intro={
        <>
          Crypto Hub <b>sıkı</b> bir sayfadır: açık bir kural olmadan <b>yönetici bile</b> göremez.
          Buradan bir <b>e-postaya</b>, <b>kullanıcıya</b> ya da <b>LDAP (AD) grubuna</b> sayfayı ve{' '}
          <b>seçtiğiniz uygulamaları</b> açarsınız.
          <br />
          Seçilmeyen uygulama hem seçim ağacında görünmez hem de verisi{' '}
          <b>sunucu tarafında kapalıdır</b> — tenant anahtarı elle gönderilse bile 403 döner.
          Örneğin yalnız <code className="px-1 rounded bg-[var(--bg-elevated)]">Metaco</code>{' '}
          seçilirse kişi Wyden ortamlarını hiç görmez.
          <br />
          <b>Production görüntüleme</b> yalnız Metaco production ortamlarının Indexer / Node
          değerlerini salt okunur açar; tek başına seçilirse kişi test ortamlarını ve işlemleri
          görmez, değişiklik talebi açamaz. <b>Metaco</b> ya da <b>Indexer / Node</b> yetkisi olan
          kişi production'ı da aynı şekilde salt okunur görür; yalnız Wyden yetkisi production'ı
          açmaz.
          <br />
          Kaydı <b>kaldırmak</b> kişinin Crypto Hub erişimini tamamen kapatır. Grup için CN adı ya
          da tam DN girilebilir; eşleşme oturumdaki{' '}
          <code className="px-1 rounded bg-[var(--bg-elevated)]">memberOf</code> listesine göre
          yapılır ve değişiklik anında yayılır.
        </>
      }
    />
  );
}
