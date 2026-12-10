// src/components/common/VeriKaynagi.tsx — "Bu ekrandaki veri nereden geldi, ne zaman, nasıl yeniden tetiklenir?"
//
// Kullanıcı (2026-12-09): portalın her yerindeki tarama verisini Ansible işleri yazıyor; her ekranda sade, modüler
// bir şerit olsun ve Admin istediği an yeniden tetikleyebilsin (örnek Server Hub). Her ekran aynı bileşeni kullanır:
// `<VeriKaynagi isler={['server_hub_scan']} />`. Bilgi Veri İşleri kataloğundan (server/katalog/veri-isleri.json)
// ve AWX'in son koşularından gelir; ekran kendi kaynak / tazelik metnini yazmaz.
//
// Satır başına bir iş: kaynak ve zamanlama · son başarılı koşu (bayatsa uyarı) · çalışıyor · nasıl tazelenir ·
// ayrıntı (tablolar, playbook, ekranlar). Admin'e "Şimdi çalıştır" (onaylı; son tam koşuyu yeniden başlatır).
// Ölçülemeyen "okunamadı" yazar, "yok" demez.
import React, { useState } from 'react';
import {
  ArrowPathIcon,
  CircleStackIcon,
  ExclamationTriangleIcon
} from '@heroicons/react/24/outline';
import { GuncellemeRozeti } from './GuncellemeRozeti';
import { useOnay } from './OnayPenceresi';
import { fmtDateTime } from '@/utils/datetime';
import { useVeriIsleri } from '@/hooks/useVeriIsleri';
import { tetikEngeli, useVeriIsiTetik, type TetikDurumu } from '@/hooks/useVeriIsiTetik';
import type { VeriIsi } from '@/api/veriIsleriApi';
import { tazelemeMetni } from './veriKaynagiSaf';

const SOLUK = 'var(--text-muted)';
const UYARI = 'var(--status-warning-text)';

export function SonKosu({ is }: Readonly<{ is: VeriIsi }>) {
  if (is.sablon?.durum !== 'hazir' || is.kosuOkunamadi) {
    return (
      <span style={{ color: UYARI }} title={is.kosuOkunamadi || is.sablon?.sebep || undefined}>
        son koşu okunamadı
      </span>
    );
  }
  const b = is.kosu?.sonBasarili;
  if (!b?.bitis) {
    return <span style={{ color: UYARI }}>başarılı koşu yok</span>;
  }
  return (
    <>
      <GuncellemeRozeti etiket="son başarılı koşu" tarih={fmtDateTime(b.bitis)} />
      {is.tazelik === 'bayat' ? (
        <span className="inline-flex items-center gap-0.5" style={{ color: UYARI }}>
          <ExclamationTriangleIcon aria-hidden="true" className="w-3.5 h-3.5" />
          bayat ({is.bayatSaat} saatten eski)
        </span>
      ) : null}
    </>
  );
}

function TetikNotu({ d }: Readonly<{ d: TetikDurumu }>) {
  if (d.tur === 'basliyor') {
    return <span>başlatılıyor…</span>;
  }
  if (d.tur === 'izleniyor') {
    return (
      <span>
        AWX #{d.jobId}: {d.awxDurum}…
      </span>
    );
  }
  if (d.tur === 'bitti') {
    return (
      <span style={{ color: d.awxDurum === 'successful' ? 'var(--status-success)' : UYARI }}>
        AWX #{d.jobId}: {d.awxDurum}
      </span>
    );
  }
  if (d.tur === 'hata') {
    return (
      <span role="alert" style={{ color: 'var(--status-danger-text)' }}>
        {d.mesaj}
      </span>
    );
  }
  return null;
}

export function Calistir({ is }: Readonly<{ is: VeriIsi }>) {
  const { onayla, onayPenceresi } = useOnay();
  const { durum, calistir } = useVeriIsiTetik(is, onayla);
  const engel = tetikEngeli(is);
  const mesgul = durum.tur === 'basliyor' || durum.tur === 'izleniyor';
  return (
    <>
      <button
        type="button"
        className="btn-secondary inline-flex items-center gap-1 px-2 py-0.5 text-[11px]"
        disabled={engel !== null || mesgul}
        title={engel || 'Son tam koşuyu aynı parametrelerle yeniden başlatır'}
        onClick={() => void calistir()}
      >
        <ArrowPathIcon
          aria-hidden="true"
          className={`w-3.5 h-3.5${mesgul ? ' animate-spin' : ''}`}
        />
        Şimdi çalıştır
      </button>
      <TetikNotu d={durum} />
      {onayPenceresi}
    </>
  );
}

function IsSatiri({ is, admin }: Readonly<{ is: VeriIsi; admin: boolean }>) {
  const [acik, setAcik] = useState(false);
  const calisan = is.kosu?.calisan;
  return (
    <div data-testid={`veri-kaynagi-${is.id}`}>
      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
        <CircleStackIcon aria-hidden="true" className="w-3.5 h-3.5 flex-shrink-0" />
        <b style={{ color: 'var(--text-secondary)' }}>Kaynak:</b>
        <span>
          {is.ad} ({is.zamanlama})
        </span>
        <span aria-hidden="true">·</span>
        <SonKosu is={is} />
        {calisan ? <span>· çalışıyor (AWX #{calisan.id})</span> : null}
        <span aria-hidden="true">·</span>
        <span>Tazelemek için: {tazelemeMetni(is, admin)}</span>
        <button
          type="button"
          className="underline"
          aria-expanded={acik}
          onClick={() => setAcik((x) => !x)}
        >
          {acik ? 'ayrıntıyı gizle' : 'ayrıntı'}
        </button>
        {admin && is.tetik.tur === 'awx' ? <Calistir is={is} /> : null}
      </div>
      {acik ? (
        <dl className="mt-1 ml-5 grid grid-cols-[auto_1fr] gap-x-2 gap-y-0.5">
          <dt>Tablolar</dt>
          <dd className="font-mono break-all">{is.tablolar.join(', ')}</dd>
          <dt>Playbook</dt>
          <dd className="font-mono break-all">{is.playbooklar.join(', ') || '—'}</dd>
          <dt>Ekranlar</dt>
          <dd>{is.ekranlar.map((e) => e.ad).join(', ') || '—'}</dd>
        </dl>
      ) : null}
    </div>
  );
}

export default function VeriKaynagi({
  isler,
  className = ''
}: Readonly<{ isler: readonly string[]; className?: string }>) {
  const { s } = useVeriIsleri();
  const kutu = `rounded-lg border px-2.5 py-1.5 text-[11px] space-y-1 ${className}`;
  const stil = {
    borderColor: 'var(--border-subtle)',
    background: 'var(--bg-elevated)',
    color: SOLUK
  };
  if (s.durum === 'yukleniyor') {
    return (
      <div className={kutu} style={stil}>
        Veri kaynağı okunuyor…
      </div>
    );
  }
  if (s.durum === 'hata') {
    return (
      <output className={`block ${kutu}`} style={stil}>
        Veri kaynağı okunamadı: {s.hata}
      </output>
    );
  }
  const satirlar = isler
    .map((id) => s.liste.isler.find((i) => i.id === id))
    .filter((i): i is VeriIsi => Boolean(i));
  if (!satirlar.length) {
    return null;
  }
  return (
    <div className={kutu} style={stil} data-testid="veri-kaynagi">
      {satirlar.map((is) => (
        <IsSatiri key={is.id} is={is} admin={s.liste.admin} />
      ))}
    </div>
  );
}
