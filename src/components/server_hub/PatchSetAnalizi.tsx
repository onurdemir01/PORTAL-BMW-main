// src/components/server_hub/PatchSetAnalizi.tsx — Reboot Kontrolü › Patch Set Analizi (2026-12-09).
//
// Patch Remediation: yapıştırılan "sunucu;patch_set[;reboot_zamani]" listesi Server Hub ilişki grafiği (Web ↔ App)
// ve Reboot Kontrolü "önce" görüntüsüyle (snapshot) analiz edilir (server/server-hub/patch-analizi.cjs). SALT OKUNUR:
// hiçbir işi durdurmaz; yalnız anomali, risk ve önerilen aksiyon üretir. Doğrulanamayan başarılı sayılmaz.
import React, { useMemo, useState } from 'react';
import { rebootCheckApi, type PaRisk, type PaSonuc, type RcKayit } from '@/api/rebootCheckApi';
import { toast } from '@/hooks/useToast';
import { fmtDateTime, fmtNumber } from '@/utils/datetime';
import { downloadCsv } from '@/utils/csv';

const RISK_STIL: Record<PaRisk, { renk: string; isaret: string }> = {
  CRITICAL: { renk: 'var(--status-danger)', isaret: '⛔' },
  WARNING: { renk: 'var(--status-warning)', isaret: '⚠' },
  INFO: { renk: 'var(--text-muted)', isaret: 'ℹ' }
};
const RISKLER: PaRisk[] = ['CRITICAL', 'WARNING', 'INFO'];
const KENAR = 'var(--border)';
const ORNEK =
  'sunucu;patch_set;reboot_zamani\nORAPP01;Set 1;2026-12-10 01:00\nORWEB01;Set 1\nORAPP02;Set 2';
const CSV_BASLIK = [
  'Uygulama',
  'Etkilenen sunucular',
  'OS Patch Set',
  'Anomali tipi',
  'Risk',
  'Açıklama',
  'Snapshot uygunluğu',
  'Önerilen aksiyon',
  'Manuel kontrol'
];

function RiskRozeti({ risk }: Readonly<{ risk: PaRisk }>) {
  const s = RISK_STIL[risk];
  return (
    <span
      className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-semibold border rounded"
      style={{ borderColor: s.renk, color: 'var(--text-primary)' }}
    >
      <span aria-hidden>{s.isaret}</span>
      {risk}
    </span>
  );
}

function kayitEtiketi(k: RcKayit): string {
  const not = k.not ? ` · ${k.not}` : '';
  return `#${k.id} · ${fmtDateTime(k.olusturuldu)} · ${k.hosts.length} sunucu${not}`;
}

export default function PatchSetAnalizi({ kayitlar }: Readonly<{ kayitlar: RcKayit[] }>) {
  const [metin, setMetin] = useState('');
  const [kayitId, setKayitId] = useState('');
  const [busy, setBusy] = useState(false);
  const [sonuc, setSonuc] = useState<PaSonuc | null>(null);
  const [hata, setHata] = useState<string | null>(null);
  const [risk, setRisk] = useState<PaRisk | 'hepsi'>('hepsi');

  const analizEt = async () => {
    setBusy(true);
    setHata(null);
    try {
      const r = await rebootCheckApi.patchAnalizi(metin, Number(kayitId) || null);
      if (r.ok) {
        setSonuc(r);
      } else {
        setSonuc(null);
        setHata(r.message || 'Analiz yapılamadı.');
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const satirlar = useMemo(
    () => (sonuc?.bulgular || []).filter((b) => risk === 'hepsi' || b.risk === risk),
    [sonuc, risk]
  );
  const csvIndir = () =>
    downloadCsv(
      'patch_set_analizi',
      CSV_BASLIK,
      (sonuc?.bulgular || []).map((b) => [
        b.uygulama,
        b.sunucular.join(' '),
        b.patchSet,
        b.tip,
        b.risk,
        b.aciklama,
        b.snapshot,
        b.aksiyon,
        b.manuel ? 'evet' : ''
      ])
    );

  const o = sonuc?.ozet;
  return (
    <section
      className="rounded-xl border p-4 space-y-3"
      style={{ borderColor: 'var(--border-subtle)', background: 'var(--bg-surface)' }}
      aria-label="Patch Set Analizi"
    >
      <div className="text-sm font-semibold">Patch Set Analizi</div>
      <p className="text-[12px]" style={{ color: 'var(--text-secondary)' }}>
        Patch planındaki sunucuları yapıştırın: Web ↔ App bağımlılığı, snapshot uygunluğu, aynı
        patch set'teki yedekli sunucular ve genel anomaliler raporlanır. <b>Salt okunur</b>: hiçbir
        işi durdurmaz; reboot sonrası otomatik process eşitlemeye dahil edilmemesi gereken
        sunucuları söyler.
      </p>
      <div className="grid gap-2 md:grid-cols-[1fr_18rem]">
        <textarea
          value={metin}
          onChange={(e) => setMetin(e.target.value)}
          rows={4}
          placeholder={ORNEK}
          aria-label="Patch set listesi"
          className="w-full px-3 py-2 text-xs font-mono border rounded-lg"
          style={{ borderColor: KENAR, background: 'var(--bg-surface)' }}
        />
        <div className="space-y-2">
          <label className="block text-xs">
            <span className="font-semibold">Snapshot kaynağı</span>
            <select
              value={kayitId}
              onChange={(e) => setKayitId(e.target.value)}
              aria-label="Snapshot kaynağı"
              className="mt-1 w-full h-8 px-2 text-xs border rounded-lg"
              style={{ borderColor: KENAR, background: 'var(--bg-surface)' }}
            >
              <option value="">Otomatik: listedeki sunucuları içeren son kayıt</option>
              {kayitlar.map((k) => (
                <option key={k.id} value={String(k.id)}>
                  {kayitEtiketi(k)}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            onClick={analizEt}
            disabled={busy || !metin.trim()}
            className="h-8 px-3 text-xs font-semibold border rounded-lg disabled:opacity-50"
            style={{ borderColor: 'var(--accent)', color: 'var(--accent)' }}
          >
            {busy ? 'Analiz ediliyor…' : 'Analiz et'}
          </button>
        </div>
      </div>
      {hata && (
        <output
          className="block px-3 py-2 text-xs border rounded-lg"
          style={{ borderColor: 'var(--status-danger)' }}
        >
          {hata}
        </output>
      )}
      {sonuc && o && (
        <div className="space-y-3" data-testid="patch-analizi-sonuc">
          <div className="flex flex-wrap gap-2 text-xs">
            <span>{fmtNumber(o.uygulama)} uygulama</span>·<span>{fmtNumber(o.sunucu)} sunucu</span>·
            <span>{fmtNumber(o.critical)} CRITICAL</span>·
            <span>{fmtNumber(o.warning)} WARNING</span>·<span>{fmtNumber(o.info)} INFO</span>·
            <span>{fmtNumber(o.manuel)} manuel kontrol</span>
            <span style={{ color: 'var(--text-muted)' }}>
              · snapshot:{' '}
              {sonuc.kayit
                ? `Reboot Kontrolü #${sonuc.kayit.id}`
                : 'kayıt yok (snapshot doğrulanamadı)'}
            </span>
          </div>
          {o.kesildi && (
            <output className="block text-xs" style={{ color: 'var(--status-warning)' }}>
              Liste sınırı aşıldı; fazlası analize alınmadı.
            </output>
          )}
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Risk süzgeci">
            {(['hepsi', ...RISKLER] as const).map((r) => (
              <button
                key={r}
                type="button"
                aria-pressed={risk === r}
                onClick={() => setRisk(r)}
                className="h-7 px-2 text-[11px] border rounded-lg"
                style={{ borderColor: risk === r ? 'var(--accent)' : KENAR }}
              >
                {r === 'hepsi' ? 'Hepsi' : r}
              </button>
            ))}
            <button
              type="button"
              onClick={csvIndir}
              className="ml-auto h-7 px-2 text-[11px] border rounded-lg"
              style={{ borderColor: KENAR }}
            >
              CSV
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-[11px]">
              <thead>
                <tr className="text-left" style={{ color: 'var(--text-muted)' }}>
                  {CSV_BASLIK.slice(0, 8).map((b) => (
                    <th key={b} className="px-2 py-1 font-semibold">
                      {b}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {satirlar.length === 0 && (
                  <tr>
                    <td colSpan={8} className="px-2 py-2" style={{ color: 'var(--text-muted)' }}>
                      Anomali yok.
                    </td>
                  </tr>
                )}
                {satirlar.map((b) => (
                  <tr
                    key={`${b.tip}|${b.uygulama}|${b.sunucular.join(',')}|${b.patchSet}`}
                    className="border-t align-top"
                    style={{ borderColor: 'var(--border-subtle)' }}
                  >
                    <td className="px-2 py-1">{b.uygulama}</td>
                    <td className="px-2 py-1 font-mono">{b.sunucular.join(', ')}</td>
                    <td className="px-2 py-1">{b.patchSet}</td>
                    <td className="px-2 py-1 font-mono">{b.tip}</td>
                    <td className="px-2 py-1">
                      <RiskRozeti risk={b.risk} />
                    </td>
                    <td className="px-2 py-1">
                      {b.aciklama}
                      {b.manuel && (
                        <span style={{ color: 'var(--text-muted)' }}> (manuel kontrol)</span>
                      )}
                    </td>
                    <td className="px-2 py-1">{b.snapshot}</td>
                    <td className="px-2 py-1">{b.aksiyon}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {(sonuc.idealDagilim || []).length > 0 && (
            <div className="space-y-1">
              <div className="text-xs font-semibold">İdeal patch dağılımı (öneri; uygulanmaz)</div>
              <table className="text-[11px]">
                <tbody>
                  {(sonuc.idealDagilim || []).map((d) => (
                    <tr key={`${d.uygulama}|${d.sunucu}`}>
                      <td className="pr-3">{d.uygulama}</td>
                      <td className="pr-3">{d.set}</td>
                      <td className="pr-3 font-mono">{d.sunucu}</td>
                      <td>{d.rol}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
