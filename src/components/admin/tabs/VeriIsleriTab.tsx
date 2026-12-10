// src/components/admin/tabs/VeriIsleriTab.tsx — Admin › Veri İşleri (2026-12-09).
//
// Ekranların okuduğu veriyi yazan bütün AWX işleri tek tabloda: alan, iş, zamanlama, tablolar, son başarılı koşu
// (bayat mı), çalışıyor mu, AWX şablonu nereden bulundu ve "Şimdi çalıştır". Şablon otomatik bulunamazsa (birden çok
// aday ya da hiç yok) buradan sabitlenir. Kaynak: GET /api/veri-isleri (server/audit/veri-isleri.cjs).
import React, { useMemo, useState } from 'react';
import { ArrowPathIcon } from '@heroicons/react/24/outline';
import LoadError from '@/components/common/LoadError';
import { Calistir, SonKosu } from '@/components/common/VeriKaynagi';
import { tazelemeMetni } from '@/components/common/veriKaynagiSaf';
import { useVeriIsleri } from '@/hooks/useVeriIsleri';
import { veriIsiSablonSabitle, type VeriIsi, type ViSablon } from '@/api/veriIsleriApi';
import { suzgecteMi, SUZGECLER, type Suzgec } from './veriIsleriSaf';

const KUCUK_DUGME = 'btn-secondary px-2 py-0.5 text-[11px]';

const KAYNAK_ETIKETI: Readonly<Record<string, string>> = {
  sabit: 'sabitlendi',
  kayit: 'Playbook Kayıtları',
  kesif: 'otomatik bulundu'
};

function SablonHucresi({ s }: Readonly<{ s: ViSablon | null }>) {
  if (!s) {
    return <span>—</span>;
  }
  if (s.durum === 'hazir') {
    return (
      <span>
        #{s.templateId} · {KAYNAK_ETIKETI[s.kaynak || ''] || s.kaynak}
        {s.ad ? <span className="block text-[10px] opacity-75">{s.ad}</span> : null}
      </span>
    );
  }
  const metin = {
    belirsiz: `belirsiz: ${s.adaylar?.length ?? 0} aday`,
    bulunamadi: 'AWX’te bulunamadı',
    okunamadi: 'okunamadı'
  }[s.durum];
  return (
    <span style={{ color: 'var(--status-warning-text)' }} title={s.sebep}>
      {metin}
    </span>
  );
}

function Sabitle({ is }: Readonly<{ is: VeriIsi }>) {
  const s = is.sablon;
  const [secim, setSecim] = useState('');
  const [hata, setHata] = useState<string | null>(null);
  const [mesgul, setMesgul] = useState(false);
  if (!s || is.tetik.tur !== 'awx') {
    return null;
  }
  const gonder = async (deger: { serverId: number; templateId: number } | null) => {
    setMesgul(true);
    setHata(null);
    try {
      await veriIsiSablonSabitle(is.id, deger);
    } catch (e) {
      setHata(e instanceof Error ? e.message : String(e));
    } finally {
      setMesgul(false);
    }
  };
  if (s.durum === 'hazir') {
    return s.kaynak === 'sabit' ? (
      <button
        type="button"
        className={KUCUK_DUGME}
        disabled={mesgul}
        onClick={() => void gonder(null)}
      >
        Sabiti kaldır
      </button>
    ) : null;
  }
  const adaylar = s.adaylar || [];
  const [serverId, templateId] = secim.split(':').map(Number);
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      {adaylar.length ? (
        <select
          aria-label={`${is.ad} için AWX şablonu`}
          className="input-modern py-0.5 text-[11px]"
          value={secim}
          onChange={(e) => setSecim(e.target.value)}
        >
          <option value="">Şablon seçin</option>
          {adaylar.map((a) => (
            <option key={`${a.serverId}:${a.templateId}`} value={`${a.serverId}:${a.templateId}`}>
              {a.serverAd} #{a.templateId} {a.ad}
            </option>
          ))}
        </select>
      ) : (
        <input
          aria-label={`${is.ad} için AWX sunucu no ve şablon ID (ör. 1:123)`}
          placeholder="sunucu:şablon"
          className="input-modern py-0.5 text-[11px] w-28"
          value={secim}
          onChange={(e) => setSecim(e.target.value.trim())}
        />
      )}
      <button
        type="button"
        className={KUCUK_DUGME}
        disabled={
          mesgul || !Number.isInteger(serverId) || !Number.isInteger(templateId) || templateId <= 0
        }
        onClick={() => void gonder({ serverId, templateId })}
      >
        Sabitle
      </button>
      {hata ? (
        <span role="alert" style={{ color: 'var(--status-danger-text)' }}>
          {hata}
        </span>
      ) : null}
    </span>
  );
}

function Satir({ is }: Readonly<{ is: VeriIsi }>) {
  return (
    <tr className="align-top border-t" style={{ borderColor: 'var(--border-subtle)' }}>
      <td className="py-1.5 pr-2 whitespace-nowrap">{is.alan}</td>
      <td className="py-1.5 pr-2">
        <b>{is.ad}</b>
        <span className="block text-[10px]" style={{ color: 'var(--text-muted)' }}>
          {is.zamanlama}
        </span>
      </td>
      <td className="py-1.5 pr-2" title={is.tablolar.join('\n')}>
        {is.tablolar.length} tablo
      </td>
      <td className="py-1.5 pr-2">
        <span className="inline-flex flex-wrap items-center gap-1">
          <SonKosu is={is} />
          {is.kosu?.calisan ? <span>çalışıyor (AWX #{is.kosu.calisan.id})</span> : null}
        </span>
      </td>
      <td className="py-1.5 pr-2">
        <SablonHucresi s={is.sablon} />
      </td>
      <td className="py-1.5">
        <span className="inline-flex flex-wrap items-center gap-1">
          {is.tetik.tur === 'awx' ? <Calistir is={is} /> : <span>{tazelemeMetni(is, true)}</span>}
          <Sabitle is={is} />
        </span>
      </td>
    </tr>
  );
}

export default function VeriIsleriTab() {
  const { s, yenile } = useVeriIsleri();
  const [suzgec, setSuzgec] = useState<Suzgec>('tum');
  const satirlar = useMemo(
    () =>
      s.durum === 'hazir'
        ? [...s.liste.isler]
            .filter((i) => suzgecteMi(i, suzgec))
            .sort((a, b) => a.alan.localeCompare(b.alan, 'tr') || a.ad.localeCompare(b.ad, 'tr'))
        : [],
    [s, suzgec]
  );
  return (
    <div className="space-y-3 text-[12px]" data-testid="veri-isleri-sekmesi">
      <p style={{ color: 'var(--text-muted)' }}>
        Ekranların okuduğu veriyi veritabanına yazan AWX işleri. “Şimdi çalıştır” son tam koşuyu
        (zamanlanmış ya da hedefsiz) aynı parametrelerle yeniden başlatır; Portal parametre kurmaz.
        Kendi parametreleriyle Portal’ın başlattığı işler kendi ekranlarından tetiklenir.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <fieldset className="inline-flex flex-wrap gap-1">
          <legend className="sr-only">Süzgeç</legend>
          {SUZGECLER.map((f) => (
            <button
              key={f.id}
              type="button"
              aria-pressed={suzgec === f.id}
              className={suzgec === f.id ? 'btn-primary px-2 py-0.5' : 'btn-secondary px-2 py-0.5'}
              onClick={() => setSuzgec(f.id)}
            >
              {f.etiket}
            </button>
          ))}
        </fieldset>
        <button
          type="button"
          className="btn-secondary inline-flex items-center gap-1 px-2 py-0.5"
          onClick={() => yenile(true)}
        >
          <ArrowPathIcon aria-hidden="true" className="w-3.5 h-3.5" />
          AWX’ten yeniden oku
        </button>
      </div>
      {s.durum === 'yukleniyor' ? <p>Yükleniyor…</p> : null}
      {s.durum === 'hata' ? (
        <LoadError title="Veri işleri okunamadı" message={s.hata} onRetry={() => yenile(true)} />
      ) : null}
      {s.durum === 'hazir' ? (
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead>
              <tr style={{ color: 'var(--text-muted)' }}>
                <th className="py-1 pr-2 font-medium">Alan</th>
                <th className="py-1 pr-2 font-medium">İş</th>
                <th className="py-1 pr-2 font-medium">Tablolar</th>
                <th className="py-1 pr-2 font-medium">Son başarılı koşu</th>
                <th className="py-1 pr-2 font-medium">AWX şablonu</th>
                <th className="py-1 font-medium">Tetik</th>
              </tr>
            </thead>
            <tbody>
              {satirlar.map((is) => (
                <Satir key={is.id} is={is} />
              ))}
            </tbody>
          </table>
          {satirlar.length ? null : <p className="py-2">Bu süzgeçte iş yok.</p>}
        </div>
      ) : null}
    </div>
  );
}
