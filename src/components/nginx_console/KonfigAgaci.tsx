// src/components/nginx_console/KonfigAgaci.tsx — Nginx Hub › Konfigürasyon: açık sunucunun conf dosyaları, iki görünümde.
//   UygulamaAgaci  namespace → uygulama → o uygulamanın conf dosyası, ardından onu yayınlayan vhost'lar
//                  (SPA dizini ya da proxy_pass hedefi)
//   DosyaAgaci     sunucudaki dizinler
//   BaglanamayanHedefler  uygulaması bulunamayan proxy_pass hedefleri
import React, { useMemo, useState } from 'react';
import {
  DocumentIcon,
  FolderIcon,
  FolderOpenIcon,
  MagnifyingGlassIcon
} from '@heroicons/react/24/outline';
import { kaydirmaKabi, ogeyeKaydir } from '@/components/admin/tabs/sistem/kaydir';
import type { NcHedef, NcTree, NcTreeDir, NcTreeFile } from '@/api/nginxConsoleApi';

export function fmtBytes(n: number | null | undefined): string {
  if (n == null) {
    return '—';
  }
  if (n >= 1048576) {
    return `${(n / 1048576).toFixed(1)} MB`;
  }
  return n >= 1024 ? `${(n / 1024).toFixed(1)} KB` : `${n} B`;
}
export const shortSha = (s: string | null | undefined) => (s ? s.slice(0, 10) : '—');

const SOLUK = 'var(--text-muted)';
const girinti = (derinlik: number) => derinlik * 12;

/** Adresle açılan uygulama uzun listede görünür yere gelir; tıklanan satır zaten görünür, yeri oynamaz. */
function gorunurYap(satir: HTMLElement | null) {
  const kap = satir && kaydirmaKabi(satir)?.getBoundingClientRect();
  const yer = satir?.getBoundingClientRect();
  if (kap && yer && (yer.top < kap.top || yer.bottom > kap.bottom)) {
    ogeyeKaydir(satir, null, true);
  }
}

/** Açılır-kapanır satır: dizin, namespace ya da uygulama. */
function Dal({
  ad,
  sayi,
  acik,
  derinlik,
  onClick,
  etiket,
  secili,
  children
}: Readonly<{
  ad: string;
  sayi: number;
  acik: boolean;
  derinlik: number;
  onClick: () => void;
  etiket?: React.ReactNode;
  /** Adresteki uygulama. */
  secili?: boolean;
  children: React.ReactNode;
}>) {
  const Simge = acik ? FolderOpenIcon : FolderIcon;
  return (
    <div>
      <button
        ref={secili ? gorunurYap : undefined}
        type="button"
        onClick={onClick}
        aria-expanded={acik}
        className="flex items-center gap-1 py-0.5 w-full text-left hover:underline"
        style={{ paddingLeft: girinti(derinlik) }}
      >
        <Simge className="w-3.5 h-3.5 flex-shrink-0 text-amber-600" />
        <span className="font-semibold">{ad}</span>
        <span className="text-[10px]" style={{ color: SOLUK }}>
          {sayi}
        </span>
        {etiket}
      </button>
      {acik && children}
    </div>
  );
}

function DosyaSatiri({
  f,
  derinlik,
  acik,
  onOpen
}: Readonly<{
  f: NcTreeFile;
  derinlik: number;
  acik: boolean;
  onOpen: (p: string) => void;
}>) {
  return (
    <button
      type="button"
      onClick={() => onOpen(f.path)}
      aria-current={acik ? 'true' : undefined}
      className={`flex items-center gap-1 py-0.5 w-full text-left rounded ${acik ? 'font-semibold' : ''}`}
      style={{
        paddingLeft: girinti(derinlik),
        background: acik ? 'var(--bg-elevated)' : undefined
      }}
    >
      <DocumentIcon className="w-3.5 h-3.5 flex-shrink-0" style={{ color: SOLUK }} />
      <span
        className="font-mono truncate"
        title={`${f.path} · ${fmtBytes(f.size)} · ${f.mtime} · sha ${shortSha(f.sha256)}`}
      >
        {f.name}
      </span>
      {f.yuklenmiyor && (
        <span
          className="text-[10px] font-normal whitespace-nowrap"
          style={{ color: 'var(--status-warning-text)' }}
          title="nginx -T bu dosyayı yüklemiyor: hiçbir yüklenen conf onu include etmiyor"
        >
          yüklenmiyor
        </span>
      )}
      <span className="ml-auto text-[10px] whitespace-nowrap" style={{ color: SOLUK }}>
        {fmtBytes(f.size)}
      </span>
    </button>
  );
}

export function DosyaAgaci({
  node,
  depth = 0,
  onOpen,
  current
}: Readonly<{
  node: NcTreeDir;
  depth?: number;
  onOpen: (p: string) => void;
  current: string | null;
}>) {
  const [open, setOpen] = useState(depth < 2);
  return (
    <Dal
      ad={node.name}
      sayi={node.files.length}
      acik={open}
      derinlik={depth}
      onClick={() => setOpen((o) => !o)}
    >
      {node.dirs.map((d) => (
        <DosyaAgaci key={d.path} node={d} depth={depth + 1} onOpen={onOpen} current={current} />
      ))}
      {node.files.map((f) => (
        <DosyaSatiri
          key={f.path}
          f={f}
          derinlik={depth + 1}
          acik={current === f.path}
          onOpen={onOpen}
        />
      ))}
    </Dal>
  );
}

/** Ağaçtaki bütün dosyalar: yol → dosya. */
function yolHaritasi(d: NcTreeDir, m = new Map<string, NcTreeFile>()): Map<string, NcTreeFile> {
  for (const f of d.files) {
    m.set(f.path, f);
  }
  for (const x of d.dirs) {
    yolHaritasi(x, m);
  }
  return m;
}

/** Uygulama SPA dizininden değil proxy_pass hedefinden bulundu; "-prod" eklenerek bulunduysa bu açıkça yazılır. */
function ProxyEtiketi({
  proxy
}: Readonly<{ proxy: NonNullable<NcTree['proxyler']>[string] | undefined }>) {
  return proxy ? (
    <span
      className="ml-auto pl-2 text-[10px] whitespace-nowrap"
      style={{ color: SOLUK }}
      title={`proxy_pass hedefi: ${proxy.hedefler.join(', ')}`}
    >
      proxy{proxy.ekli && ' · -prod eklendi'}
    </span>
  ) : null;
}

/** Uygulaması bulunamayan proxy_pass hedefleri: ad tahmin edilmez, hedef ve yazıldığı dosya gösterilir. */
export function BaglanamayanHedefler({
  hedefler,
  onOpen
}: Readonly<{ hedefler: NcHedef[]; onOpen: (h: NcHedef) => void }>) {
  return hedefler.length > 0 ? (
    <details className="mb-2">
      <summary className="cursor-pointer" style={{ color: SOLUK }}>
        Uygulamaya bağlanamayan proxy hedefi ({hedefler.length})
      </summary>
      {hedefler.map((h) => (
        <button
          key={h.hedef}
          type="button"
          onClick={() => onOpen(h)}
          title={h.dosyalar.join('\n')}
          className="block w-full py-0.5 pl-3 text-left hover:underline [overflow-wrap:anywhere]"
        >
          <span className="font-mono">{h.hedef}</span>
          {h.belirsiz.length > 0 && (
            <span style={{ color: SOLUK }}> · belirsiz: {h.belirsiz.join(', ')}</span>
          )}
        </button>
      ))}
    </details>
  ) : null;
}

/** Açık namespace ve uygulama ADRESTEN gelir (konfigAdresi): bir seferde bir namespace ve bir uygulama açık. */
export function UygulamaAgaci({
  uygulamalar,
  proxyler,
  agac,
  ns,
  app,
  onSec,
  onOpen,
  current
}: Readonly<{
  /** 'ns/app' → conf yolları (sunucu: servis-envanter dosyalar). */
  uygulamalar: Record<string, string[]>;
  proxyler: NcTree['proxyler'];
  agac: NcTreeDir;
  ns: string | null;
  app: string | null;
  onSec: (ns: string | null, app?: string) => void;
  onOpen: (p: string) => void;
  current: string | null;
}>) {
  const [ara, setAra] = useState('');
  const aranan = ara.trim().toLowerCase();
  const dosyalar = useMemo(() => yolHaritasi(agac), [agac]);
  const gruplar = useMemo(() => {
    const g = new Map<string, string[]>();
    for (const key of Object.keys(uygulamalar)) {
      if (key.toLowerCase().includes(aranan)) {
        const [n, a] = key.split('/');
        g.set(n, [...(g.get(n) || []), a]);
      }
    }
    return [...g];
  }, [uygulamalar, aranan]);
  return (
    <>
      <div className="relative mb-1">
        <MagnifyingGlassIcon
          className="w-4 h-4 absolute left-2.5 top-1/2 -translate-y-1/2"
          style={{ color: SOLUK }}
        />
        <input
          value={ara}
          onChange={(e) => setAra(e.target.value)}
          aria-label="Uygulama ara"
          placeholder="namespace / uygulama"
          className="w-full pl-8 pr-2 py-1.5 text-xs border rounded-lg"
          style={{ borderColor: 'var(--border)' }}
        />
      </div>
      {gruplar.map(([n, uygs]) => (
        <Dal
          key={n}
          ad={n}
          sayi={uygs.length}
          acik={n === ns || aranan !== ''}
          derinlik={0}
          onClick={() => onSec(n === ns ? null : n)}
        >
          {uygs.map((a) => {
            const yollar = uygulamalar[`${n}/${a}`];
            const acik = n === ns && a === app;
            return (
              <Dal
                key={a}
                ad={a}
                sayi={yollar.length}
                acik={acik}
                secili={acik}
                derinlik={1}
                onClick={() => onSec(n, acik ? undefined : a)}
                etiket={<ProxyEtiketi proxy={proxyler?.[`${n}/${a}`]} />}
              >
                {yollar
                  .flatMap((p) => dosyalar.get(p) ?? [])
                  .map((f) => (
                    <DosyaSatiri
                      key={f.path}
                      f={f}
                      derinlik={2}
                      acik={current === f.path}
                      onOpen={onOpen}
                    />
                  ))}
              </Dal>
            );
          })}
        </Dal>
      ))}
      {gruplar.length === 0 && <div style={{ color: SOLUK }}>Eşleşen uygulama yok.</div>}
    </>
  );
}
