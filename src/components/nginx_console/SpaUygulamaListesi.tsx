// src/components/nginx_console/SpaUygulamaListesi.tsx — SPA Uygulamaları › Özet: sayıya tıklayınca açılan uygulama
// listesi (2026-12-04, kullanıcı kararı P2 / I20; eski NginxSpaSummary MissingAppsModal yeniden kuruldu).
//
// Kullanıcı: "tıkladığımda ilgili ortamda henüz Nginx'e deploy olmamış uygulamaları ve sahipliklerini getirsin" —
// non-PROD dahil. Satırlar Özet yanıtının kendi satırlarından (spaOzetGenelSaf listeSuz; sayılar ortam dağılımıyla
// aynı kural). Ekip EkipKaynak ile (uygulama sahibi; yoksa namespace sahibi işaretli). E-posta yanıta girmez
// (sunucu ekipOf yalnız grup adı verir): "Ekipleri kopyala" grup adlarını panoya yazar; CSV indirilir. "Durum"
// sütunu listenin türüne göre: RP listelerinde reverse proxy kararı, gerisinde Nginx kurulumu (satirDurumMetni).
import React, { useMemo, useState } from 'react';
import { ArrowDownTrayIcon, ClipboardDocumentIcon, UsersIcon } from '@heroicons/react/24/outline';
import { Modal } from '@/components/common/Modal';
import { toast } from '@/hooks/useToast';
import { downloadCsv } from '@/utils/csv';
import { fmtNumber } from '@/utils/datetime';
import type { SpaOzetSatir } from '@/api/nginxConsoleApi';
import { EkipListesi } from './EkipKaynak';
import * as G from './spaOzetGenelSaf';

const ekipMetni = (r: SpaOzetSatir) => (r.ekip?.gruplar || []).join(' | ');

export default function SpaUygulamaListesi({
  baslik,
  tur,
  satirlar,
  ekipOkunamadi,
  onClose
}: Readonly<{
  baslik: string;
  /** Listenin türü: "Durum" sütunu buna göre (RP listesinde RP kararı). */
  tur: G.ListeTuru;
  satirlar: SpaOzetSatir[];
  /** Sahiplik tabloları okunamadı (Özet yanıtı okunamadi.ekip): "bilinmiyor" değil, okunamadı. */
  ekipOkunamadi: string | null;
  onClose: () => void;
}>) {
  const [q, setQ] = useState('');
  const liste = useMemo(() => {
    const n = q.trim().toLocaleLowerCase('tr');
    if (!n) {
      return satirlar;
    }
    return satirlar.filter((r) =>
      `${r.uygulama} ${r.namespace} ${ekipMetni(r)}`.toLocaleLowerCase('tr').includes(n)
    );
  }, [satirlar, q]);
  const ekipler = useMemo(() => G.ekipAdlari(liste), [liste]);
  const ekipSayisi = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of liste) {
      const g = r.ekip?.gruplar?.[0];
      if (g) {
        m.set(g, (m.get(g) || 0) + 1);
      }
    }
    return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8);
  }, [liste]);
  const kopyala = async () => {
    try {
      await navigator.clipboard.writeText(ekipler.join('; '));
      toast.success(`${ekipler.length} ekip adı panoya kopyalandı.`);
    } catch {
      toast.error('Panoya kopyalanamadı; CSV indirip oradan alın.');
    }
  };
  const csv = () =>
    downloadCsv(
      'spa_' + baslik.replace(/[^a-z0-9]+/gi, '_').toLowerCase(),
      ['ortam', 'uygulama', 'namespace', 'ag_sinifi', 'ekip', 'ekip_kaynagi', 'durum'],
      liste.map((r) => [
        G.GENEL_ORTAM_ADI[r.ortam as keyof typeof G.GENEL_ORTAM_ADI] || r.ortam,
        r.uygulama,
        r.namespace,
        r.agSinifi?.deger || '',
        ekipMetni(r),
        (r.ekip?.kaynaklar || []).join(' | '),
        G.satirDurumMetni(r, tur)
      ])
    );
  return (
    <Modal
      open
      onClose={onClose}
      title={baslik}
      subtitle="Uygulama, namespace ve sorumlu ekip"
      icon={UsersIcon}
      size="wide"
      footer={
        <div className="flex items-center justify-between gap-2 flex-wrap w-full">
          <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
            {fmtNumber(liste.length)} uygulama · {fmtNumber(ekipler.length)} farklı ekip
            {ekipOkunamadi && (
              <span style={{ color: 'var(--status-warning)' }}>
                {' '}
                · sahiplik tabloları okunamadı
              </span>
            )}
          </span>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={csv}
              className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs border rounded-lg"
              style={{ borderColor: 'var(--border)' }}
            >
              <ArrowDownTrayIcon className="w-3.5 h-3.5" /> CSV
            </button>
            <button
              type="button"
              onClick={() => void kopyala()}
              disabled={!ekipler.length}
              className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded-lg text-white disabled:opacity-50"
              style={{ background: 'var(--accent)' }}
              data-testid="liste-ekip-kopyala"
            >
              <ClipboardDocumentIcon className="w-3.5 h-3.5" /> Ekipleri kopyala
            </button>
          </div>
        </div>
      }
    >
      <div className="space-y-2 text-[12px]" data-testid="spa-liste">
        <div className="flex items-center gap-2 flex-wrap">
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="uygulama, namespace ya da ekip ara"
            aria-label="Listede ara"
            className="px-2.5 py-1.5 text-xs border rounded-lg w-72"
            style={{ borderColor: 'var(--border)', background: 'var(--bg-surface)' }}
          />
          {ekipSayisi.map(([t, n]) => (
            <button
              key={t}
              type="button"
              onClick={() => setQ(t)}
              className="px-1.5 py-0.5 rounded border text-[11px]"
              style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
              title="bu ekibe süz"
            >
              {t} <b>{n}</b>
            </button>
          ))}
        </div>
        <div
          className="overflow-auto max-h-[65vh] rounded-lg border"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <table className="w-full text-[11px]">
            <thead
              className="sticky top-0"
              style={{ background: 'var(--bg-elevated)', color: 'var(--text-muted)' }}
            >
              <tr>
                <th className="text-left px-2 py-1.5 font-semibold">Uygulama</th>
                <th className="text-left px-2 py-1.5 font-semibold">Namespace</th>
                <th className="text-left px-2 py-1.5 font-semibold">Ekip</th>
                <th className="text-left px-2 py-1.5 font-semibold">Durum</th>
              </tr>
            </thead>
            <tbody>
              {liste.map((r) => (
                <tr
                  key={r.anahtar}
                  style={{ borderTop: '1px solid var(--border-subtle)' }}
                  data-testid="spa-liste-satir"
                >
                  <td className="px-2 py-1 font-mono">{r.uygulama}</td>
                  <td className="px-2 py-1 font-mono" style={{ color: 'var(--text-muted)' }}>
                    {r.namespace}
                  </td>
                  <td className="px-2 py-1">
                    <EkipListesi
                      groups={r.ekip?.gruplar || []}
                      kaynaklar={r.ekip?.kaynaklar}
                      okunamadi={!r.ekip || r.ekip.durum === 'okunamadi'}
                      okunamadiIpucu={r.ekip?.sebep || ekipOkunamadi || undefined}
                    />
                  </td>
                  <td className="px-2 py-1">{G.satirDurumMetni(r, tur)}</td>
                </tr>
              ))}
              {!liste.length && (
                <tr>
                  <td
                    colSpan={4}
                    className="px-2 py-3 text-center"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    Eşleşen uygulama yok.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </Modal>
  );
}
