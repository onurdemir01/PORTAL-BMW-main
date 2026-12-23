// src/components/app_hub/HikariHavuzlari.tsx — Application Hub OCP: HikariCP havuz ayarları (2026-12-23).
//
// Kaynak: uygulamanın bağladığı ConfigMap'teki application.json (server/app-hub/hikari.cjs). Değer ölçülemediyse
// sebebi yazar; "yok" yalnız dosya okunup havuz ayarı bulunmadığında yazılır.
import React from 'react';
import type { OcpHikari, OcpHikariHavuzu } from '@/api/appHubApi';
import { fmtNumber } from '@/utils/datetime';

const MONO = { fontFamily: 'var(--font-mono)' };
const SOLUK = { color: 'var(--text-muted)' };

const DURUM: Record<Exclude<OcpHikari['durum'], 'var'>, { kisa: string; uzun: string }> = {
  yok: { kisa: 'yok', uzun: 'Uygulamanın application.json dosyasında HikariCP havuz ayarı yok.' },
  configmap_yok: {
    kisa: 'dosya yok',
    uzun: "Uygulamaya bağlı bir ConfigMap'te application.json bulunamadı; HikariCP ayarı bilinmiyor."
  },
  okunamadi: {
    kisa: 'okunamadı',
    uzun: "HikariCP ayarı okunamadı: ConfigMap'e erişilemedi ya da dosya çok büyük."
  },
  bicim: {
    kisa: 'biçim farklı',
    uzun: 'Dosyada HikariCP ayarı var ama iç içe nesne biçiminde yazılmış; değerler okunamıyor.'
  },
  olculmedi: {
    kisa: 'ölçülmedi',
    uzun: 'HikariCP ayarı bu okumada toplanmadı (tarama betiğinin eski sürümü).'
  }
};

const ADRES: Record<OcpHikariHavuzu['adres'], string> = {
  var: 'tanımlı',
  bos: 'boş',
  yok: 'görülmedi'
};

/** Kendi havuz boyutu olan havuzlar (yalnız üst sınır taşıyan ortak satırlar hariç). */
const asilHavuzlar = (h: OcpHikari) =>
  h.havuzlar.filter((p) => p.ayarlar.maximumPoolSize || p.ayarlar.minimumIdle);

/** Milisaniye ayarı okunur metin: 60000 → "60 sn"; 0 HikariCP'de sınırsız demektir. */
export function sureMetni(v: string | undefined): string {
  if (v === undefined) {
    return '—';
  }
  if (v === '*') {
    return 'sayı değil';
  }
  const ms = Number(v);
  if (ms === 0) {
    return 'sınırsız';
  }
  const birimler: [number, string][] = [
    [3600000, 'sa'],
    [60000, 'dk'],
    [1000, 'sn']
  ];
  const b = birimler.find(([k]) => ms >= k && ms % k === 0);
  return b ? `${fmtNumber(ms / b[0])} ${b[1]}` : `${fmtNumber(ms)} ms`;
}

const sayiMetni = (v: string | undefined) => (v === '*' ? 'sayı değil' : (v ?? '—'));

/** Karşılaştırma tablosundaki kısa hücre: havuz başına "en az boşta – en çok". */
export function HikariHucresi({ h }: Readonly<{ h?: OcpHikari }>) {
  const durum = h?.durum ?? 'olculmedi';
  if (!h || durum !== 'var') {
    const d = DURUM[durum === 'var' ? 'olculmedi' : durum];
    return (
      <span style={SOLUK} title={d.uzun}>
        {d.kisa}
      </span>
    );
  }
  const liste = asilHavuzlar(h);
  if (!liste.length) {
    return <span style={SOLUK}>yalnız üst sınır</span>;
  }
  return (
    <>
      {liste.map((p) => (
        <div key={`${p.configmap}|${p.onEk}`} title={p.onEk}>
          <span style={MONO}>{p.ad}</span> {sayiMetni(p.ayarlar.minimumIdle)} –{' '}
          {sayiMetni(p.ayarlar.maximumPoolSize)}
        </div>
      ))}
    </>
  );
}

const KOLONLAR: { baslik: string; ipucu: string; deger: (p: OcpHikariHavuzu) => string }[] = [
  {
    baslik: 'En çok bağlantı',
    ipucu: 'maximum-pool-size (pod başına)',
    deger: (p) => sayiMetni(p.ayarlar.maximumPoolSize)
  },
  {
    baslik: 'Üst sınır',
    ipucu: 'maximum-pool-size-limit',
    deger: (p) => sayiMetni(p.ayarlar.maximumPoolSizeLimit)
  },
  {
    baslik: 'Boşta en az',
    ipucu: 'minimum-idle',
    deger: (p) => sayiMetni(p.ayarlar.minimumIdle ?? p.ayarlar.minimumIdleLimit)
  },
  {
    baslik: 'Bağlantı bekleme',
    ipucu: 'connection-timeout',
    deger: (p) => sureMetni(p.ayarlar.connectionTimeout)
  },
  {
    baslik: 'Boşta kapanma',
    ipucu: 'idle-timeout',
    deger: (p) => sureMetni(p.ayarlar.idleTimeout)
  },
  {
    baslik: 'En uzun ömür',
    ipucu: 'max-lifetime',
    deger: (p) => sureMetni(p.ayarlar.maxLifetime)
  }
];
const KOLONDA = new Set([
  'maximumPoolSize',
  'maximumPoolSizeLimit',
  'minimumIdle',
  'minimumIdleLimit',
  'connectionTimeout',
  'idleTimeout',
  'maxLifetime'
]);

const digerAyarlar = (p: OcpHikariHavuzu) =>
  Object.entries(p.ayarlar)
    .filter(([k]) => !KOLONDA.has(k))
    .map(([k, v]) => `${k}=${v}`)
    .join(' · ') || '—';

/** Ayrıntı kartındaki tam tablo. */
export function HikariTablosu({ h }: Readonly<{ h?: OcpHikari }>) {
  const durum = h?.durum ?? 'olculmedi';
  if (!h || durum !== 'var') {
    return (
      <p className="text-[12px]" style={SOLUK}>
        {DURUM[durum === 'var' ? 'olculmedi' : durum].uzun}
      </p>
    );
  }
  return (
    <div className="space-y-1.5" data-testid="hikari-tablosu">
      <div className="text-[12px] font-semibold" style={{ color: 'var(--text-primary)' }}>
        HikariCP havuzları
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-[12px]">
          <thead>
            <tr style={{ color: 'var(--text-secondary)' }}>
              <th className="px-3 py-1.5 text-left">Havuz</th>
              {KOLONLAR.map((k) => (
                <th key={k.baslik} className="px-3 py-1.5 text-left" title={k.ipucu}>
                  {k.baslik}
                </th>
              ))}
              <th className="px-3 py-1.5 text-left">Diğer</th>
              <th className="px-3 py-1.5 text-left">JDBC adresi</th>
            </tr>
          </thead>
          <tbody>
            {h.havuzlar.map((p) => (
              <tr
                key={`${p.configmap}|${p.onEk}`}
                style={{ borderTop: '1px solid var(--border-subtle)' }}
              >
                <td className="px-3 py-1.5" style={MONO} title={p.onEk}>
                  {p.ad}
                </td>
                {KOLONLAR.map((k) => (
                  <td key={k.baslik} className="px-3 py-1.5 tabular-nums">
                    {k.deger(p)}
                  </td>
                ))}
                <td className="px-3 py-1.5">{digerAyarlar(p)}</td>
                <td className="px-3 py-1.5">{ADRES[p.adres]}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-[12px]" style={SOLUK}>
        Değerler application.json dosyasından, pod başınadır. Dosyada yazılı olması havuzun
        kullanıldığını göstermez: çerçevenin varsayılanları (ör. db2, secondary) her uygulamada
        durabilir. JVM parametresi ya da ortam değişkeniyle ezilen değer burada görünmez.
      </p>
    </div>
  );
}
