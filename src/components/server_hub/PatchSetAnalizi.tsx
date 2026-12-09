// src/components/server_hub/PatchSetAnalizi.tsx — Reboot Kontrolü › Patch Set Analizi (2026-12-09).
//
// Patch Remediation: yapıştırılan "sunucu;patch_set[;reboot_zamani]" listesi Server Hub ilişki grafiği (Web ↔ App)
// ve Reboot Kontrolü "önce" görüntüsüyle (snapshot) analiz edilir (server/server-hub/patch-analizi.cjs). SALT OKUNUR:
// hiçbir işi durdurmaz; yalnız anomali, risk ve önerilen aksiyon üretir. Doğrulanamayan başarılı sayılmaz.
import React, { useMemo, useState } from 'react';
import { rebootCheckApi, type PaBulgu, type PaSonuc, type RcKayit } from '@/api/rebootCheckApi';
import { toast } from '@/hooks/useToast';
import { fmtDateTime, fmtNumber } from '@/utils/datetime';
import { downloadCsv } from '@/utils/csv';

type PaRisk = PaBulgu['risk'];
type Suzgec = PaRisk | 'hepsi';

const SOLUK = 'var(--text-muted)';
const KENAR = 'var(--border)';
const ALT_KENAR = 'var(--border-subtle)';
const VURGU = 'var(--accent)';
const YUZEY = 'var(--bg-surface)';
const SUZGECLER: Suzgec[] = ['hepsi', 'CRITICAL', 'WARNING', 'INFO'];
const ORNEK =
  'sunucu;patch_set;reboot_zamani\nORAPP01;Set 1;2026-12-10 01:00\nORWEB01;Set 1\nORAPP02;Set 2';
const TABLO_BASLIK = [
  'Uygulama',
  'Etkilenen sunucular',
  'OS Patch Set',
  'Anomali tipi',
  'Risk',
  'Açıklama',
  'Snapshot uygunluğu',
  'Önerilen aksiyon'
];
const CSV_BASLIK = [...TABLO_BASLIK, 'Manuel kontrol'];

function riskStili(risk: PaRisk): { renk: string; isaret: string } {
  switch (risk) {
    case 'CRITICAL':
      return { renk: 'var(--status-danger)', isaret: '⛔' };
    case 'WARNING':
      return { renk: 'var(--status-warning)', isaret: '⚠' };
    default:
      return { renk: SOLUK, isaret: 'ℹ' };
  }
}

function RiskRozeti({ risk }: Readonly<{ risk: PaRisk }>) {
  const s = riskStili(risk);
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
  const parcalar = [`#${k.id}`, fmtDateTime(k.olusturuldu), `${k.hosts.length} sunucu`, k.not];
  return parcalar.filter(Boolean).join(' · ');
}

function hataMetni(e: unknown): string {
  if (e instanceof Error) {
    return e.message;
  }
  return String(e);
}

function snapshotKaynagi(kayit: PaSonuc['kayit']): string {
  if (kayit) {
    return `Reboot Kontrolü #${kayit.id}`;
  }
  return 'kayıt yok (snapshot doğrulanamadı)';
}

function manuelHucresi(manuel: boolean): string {
  if (manuel) {
    return 'evet';
  }
  return '';
}

function dugmeEtiketi(busy: boolean): string {
  if (busy) {
    return 'Analiz ediliyor…';
  }
  return 'Analiz et';
}

function suzgecEtiketi(r: Suzgec): string {
  if (r === 'hepsi') {
    return 'Hepsi';
  }
  return r;
}

function suzgecKenari(secili: boolean): string {
  if (secili) {
    return VURGU;
  }
  return KENAR;
}

function csvSatiri(b: PaBulgu): string[] {
  const hucreler = [b.uygulama, b.sunucular.join(' '), b.patchSet, b.tip, b.risk, b.aciklama];
  return [...hucreler, b.snapshot, b.aksiyon, manuelHucresi(b.manuel)];
}

function ozetMetni(o: NonNullable<PaSonuc['ozet']>): string {
  const parcalar = [
    `${fmtNumber(o.uygulama)} uygulama`,
    `${fmtNumber(o.sunucu)} sunucu`,
    `${fmtNumber(o.critical)} CRITICAL`,
    `${fmtNumber(o.warning)} WARNING`,
    `${fmtNumber(o.info)} INFO`,
    `${fmtNumber(o.manuel)} manuel kontrol`
  ];
  return parcalar.join(' · ');
}

function BulguSatiri({ b }: Readonly<{ b: PaBulgu }>) {
  return (
    <tr className="border-t align-top" style={{ borderColor: ALT_KENAR }}>
      <td className="px-2 py-1">{b.uygulama}</td>
      <td className="px-2 py-1 font-mono">{b.sunucular.join(', ')}</td>
      <td className="px-2 py-1">{b.patchSet}</td>
      <td className="px-2 py-1 font-mono">{b.tip}</td>
      <td className="px-2 py-1">
        <RiskRozeti risk={b.risk} />
      </td>
      <td className="px-2 py-1">
        {b.aciklama}
        {b.manuel && <span style={{ color: SOLUK }}> (manuel kontrol)</span>}
      </td>
      <td className="px-2 py-1">{b.snapshot}</td>
      <td className="px-2 py-1">{b.aksiyon}</td>
    </tr>
  );
}

function IdealDagilim({ satirlar }: Readonly<{ satirlar: NonNullable<PaSonuc['idealDagilim']> }>) {
  if (!satirlar.length) {
    return null;
  }
  return (
    <div className="space-y-1">
      <div className="text-xs font-semibold">İdeal patch dağılımı (öneri; uygulanmaz)</div>
      <table className="text-[11px]">
        <tbody>
          {satirlar.map((d) => (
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
  );
}

function SonucPaneli({ sonuc }: Readonly<{ sonuc: PaSonuc }>) {
  const [risk, setRisk] = useState<Suzgec>('hepsi');
  const bulgular = useMemo(() => sonuc.bulgular || [], [sonuc]);
  const satirlar = bulgular.filter((b) => risk === 'hepsi' || b.risk === risk);
  const o = sonuc.ozet;
  const csvIndir = () => downloadCsv('patch_set_analizi', CSV_BASLIK, bulgular.map(csvSatiri));
  return (
    <div className="space-y-3" data-testid="patch-analizi-sonuc">
      <div className="flex flex-wrap gap-2 text-xs">
        {o && <span>{ozetMetni(o)}</span>}
        <span style={{ color: SOLUK }}>· snapshot: {snapshotKaynagi(sonuc.kayit)}</span>
      </div>
      {o?.kesildi && (
        <output className="block text-xs" style={{ color: 'var(--status-warning)' }}>
          Liste sınırı aşıldı; fazlası analize alınmadı.
        </output>
      )}
      <fieldset className="flex flex-wrap items-center gap-2">
        <legend className="sr-only">Risk süzgeci</legend>
        {SUZGECLER.map((r) => (
          <button
            key={r}
            type="button"
            aria-pressed={risk === r}
            onClick={() => setRisk(r)}
            className="h-7 px-2 text-[11px] border rounded-lg"
            style={{ borderColor: suzgecKenari(risk === r) }}
          >
            {suzgecEtiketi(r)}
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
      </fieldset>
      <div className="overflow-x-auto">
        <table className="w-full text-[11px]">
          <thead>
            <tr className="text-left" style={{ color: SOLUK }}>
              {TABLO_BASLIK.map((b) => (
                <th key={b} className="px-2 py-1 font-semibold">
                  {b}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {satirlar.length === 0 && (
              <tr>
                <td colSpan={TABLO_BASLIK.length} className="px-2 py-2" style={{ color: SOLUK }}>
                  Anomali yok.
                </td>
              </tr>
            )}
            {satirlar.map((b) => (
              <BulguSatiri
                key={`${b.tip}|${b.uygulama}|${b.sunucular.join(',')}|${b.patchSet}`}
                b={b}
              />
            ))}
          </tbody>
        </table>
      </div>
      <IdealDagilim satirlar={sonuc.idealDagilim || []} />
    </div>
  );
}

export default function PatchSetAnalizi({ kayitlar }: Readonly<{ kayitlar: RcKayit[] }>) {
  const [metin, setMetin] = useState('');
  const [kayitId, setKayitId] = useState('');
  const [busy, setBusy] = useState(false);
  const [sonuc, setSonuc] = useState<PaSonuc | null>(null);
  const [hata, setHata] = useState<string | null>(null);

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
      toast.error(hataMetni(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section
      className="rounded-xl border p-4 space-y-3"
      style={{ borderColor: ALT_KENAR, background: YUZEY }}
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
          style={{ borderColor: KENAR, background: YUZEY }}
        />
        <div className="space-y-2">
          <label className="block text-xs">
            <span className="font-semibold">Snapshot kaynağı</span>
            <select
              value={kayitId}
              onChange={(e) => setKayitId(e.target.value)}
              aria-label="Snapshot kaynağı"
              className="mt-1 w-full h-8 px-2 text-xs border rounded-lg"
              style={{ borderColor: KENAR, background: YUZEY }}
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
            style={{ borderColor: VURGU, color: VURGU }}
          >
            {dugmeEtiketi(busy)}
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
      {sonuc && <SonucPaneli sonuc={sonuc} />}
    </section>
  );
}
