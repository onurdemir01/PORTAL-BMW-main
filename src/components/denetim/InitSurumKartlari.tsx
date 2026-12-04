// src/components/denetim/InitSurumKartlari.tsx — Init Scripts surum (parmak izi) kartlari.
//
// Kok tablosunda bir script satiri acilinca ve "Sunucu geneli: appdomain.service" bolumunde
// ayni kartlar cizilir: her icerik surumu (referans / cogunluk / farkli surum N), hash,
// sunucu sayisi ve sunucu listesi, ayni icerigin bayt bicimi turevleri, CRLF, okunamayan ve
// dosyasi olmayan sunucular. Kullanici (2026-12-04): appdomain.service'te yalniz sayilar
// goruluyordu, hangi sunucuda hangi surum oldugu gorunmuyordu.
import React, { useState } from 'react';
import type { InitScriptStat } from '@/api/denetimApi';

const LISTE = 40;
const HAM_LISTE = 12;

function kirp(hosts: string[], n: number): string {
  return hosts.slice(0, n).join(', ') + (hosts.length > n ? ` … (+${hosts.length - n})` : '');
}

interface Props {
  stat: InitScriptStat;
  /** Verilirse "dosya yok" listesinin acikligini ust bilesen tutar; yoksa bilesen kendisi. */
  missingOpen?: boolean;
  onToggleMissing?: () => void;
}

/** Bir Init Scripts dosyasinin surum kartlari (variants + CRLF + okunamiyor + dosya yok). */
export default function InitSurumKartlari({
  stat: sc,
  missingOpen,
  onToggleMissing
}: Readonly<Props>) {
  const [yerelAcik, setYerelAcik] = useState(false);
  const yokAcik = missingOpen ?? yerelAcik;
  const yokDegistir = onToggleMissing ?? (() => setYerelAcik(!yerelAcik));
  return (
    <div className="space-y-2">
      {sc.variants.map((v, i) => {
        // isReference yoksa (eski yanit / Deployment) ilk surum cogunluktur.
        const isRef = v.isReference ?? i === 0;
        const refIdx = sc.variants.filter((x, j) => x.isReference ?? j === 0).length;
        return (
          <div
            key={v.hash}
            className="rounded-lg border border-[var(--border)] bg-[var(--bg-surface)] px-3 py-2"
          >
            <div className="flex items-center gap-2 flex-wrap">
              <span
                className={`text-[10px] px-1.5 py-0.5 rounded border ${
                  sc.perServer
                    ? 'bg-violet-50 text-violet-700 border-violet-200'
                    : isRef
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      : 'bg-amber-50 text-amber-700 border-amber-200'
                }`}
              >
                {sc.perServer
                  ? `sürüm ${i + 1}`
                  : isRef
                    ? sc.referenceSource === 'ekip'
                      ? 'ekip sürümü'
                      : 'çoğunluk'
                    : `farklı sürüm ${i + 1 - refIdx}`}
              </span>
              <span className="font-mono text-[11px] text-[var(--text-muted)] break-all">
                {v.hash.slice(0, 32)}…
              </span>
              <span className="text-xs text-[var(--text-muted)] tabular-nums ml-auto">
                {v.count} sunucu
              </span>
            </div>
            <div className="mt-1.5 text-[11px] text-[var(--text-secondary)] font-mono break-words">
              {kirp(v.hosts, LISTE)}
            </div>
            {(v.rawVariants || []).length > 1 && (
              <div className="mt-2 space-y-1 border-t border-[var(--border-subtle)] pt-1.5">
                <div className="text-[10px] text-[var(--text-muted)]">
                  Aynı içerik, {v.rawVariants!.length} farklı bayt biçimi (satır sonu / boşluk)
                  {!sc.perServer && isRef
                    ? ' — referansla aynı içerik, sapma sayılmaz:'
                    : sc.perServer
                      ? ':'
                      : ' — içerik referanstan farklı, bu sunucular sapan sayılır:'}
                </div>
                {v.rawVariants!.map((rv) => (
                  <div key={rv.hash} className="flex items-start gap-2 text-[11px]">
                    <span className="font-mono text-[var(--text-muted)] flex-shrink-0">
                      {rv.hash.slice(0, 16)}…
                    </span>
                    <span className="tabular-nums text-[var(--text-muted)] flex-shrink-0">
                      {rv.count} sunucu
                    </span>
                    <span className="font-mono text-[var(--text-secondary)] break-words">
                      {kirp(rv.hosts, HAM_LISTE)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        );
      })}
      {(sc.crlfHosts || []).length > 0 && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-800">
          <b>CRLF:</b> {kirp(sc.crlfHosts!, LISTE)}
          <span className="ml-1">
            — betikte Windows satır sonu var, #!/bin/bash\r ile çalışmayabilir.
          </span>
        </div>
      )}
      {(sc.unreadableHosts || []).length > 0 && (
        <div className="rounded-lg border border-[var(--border)] bg-[var(--bg-surface)] px-3 py-2 text-[11px]">
          <span className="text-[10px] px-1.5 py-0.5 rounded border bg-amber-50 text-amber-700 border-amber-200 mr-2">
            okunamıyor
          </span>
          <span className="font-mono text-[var(--text-secondary)] break-words">
            {kirp(sc.unreadableHosts!, LISTE)}
          </span>
        </div>
      )}
      {sc.missing > 0 && (
        <div className="rounded-lg border border-[var(--border)] bg-[var(--bg-surface)] px-3 py-2">
          <div className="flex items-center gap-2">
            <span className="text-[10px] px-1.5 py-0.5 rounded border bg-[var(--bg-elevated)] text-[var(--text-secondary)] border-[var(--border)]">
              dosya yok
            </span>
            <span className="text-xs text-[var(--text-muted)] tabular-nums ml-auto">
              {sc.missing} sunucu
            </span>
            <button
              type="button"
              onClick={(e) => {
                // Kok tablosunda bu blok ACILMIS satirin ICINDE; tiklama yukari
                // yayilirsa ust satir kapanir ve liste hic gorunmez.
                e.stopPropagation();
                yokDegistir();
              }}
              className="text-[10px] px-1.5 py-0.5 rounded border border-[var(--border)] text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)]"
            >
              {yokAcik ? 'sunucuları gizle' : 'sunucuları göster'}
            </button>
          </div>
          {yokAcik && (
            <div className="mt-1.5 text-[11px] text-[var(--text-secondary)] font-mono break-words">
              {kirp(sc.missingHosts, LISTE)}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
