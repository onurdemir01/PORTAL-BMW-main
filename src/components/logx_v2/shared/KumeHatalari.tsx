// src/components/logx_v2/shared/KumeHatalari.tsx — OpenShift taramasında cluster başına hata.
//
// ÖNCE İNSAN DİLİ, SONRA HAM METİN: üretimde kullanıcıya "Missing or incomplete configuration
// info ... ~/.kube/config" duvarı gösteriliyordu; o mesaj gerçek hatanın iki adım sonrasının
// belirtisiydi ve kullanıcıyı yapacak hiçbir şeyin olmadığı bir yere yönlendiriyordu. Ham metin
// silinmez: operasyon ekibi onu okuyabilmeli.
import React, { useState } from 'react';
import { humanizeOcpError } from '@/utils/ocpError';

export interface KumeHatasi {
  cluster: string;
  /** Playbook'un yayınladığı ham metin. */
  error: string;
}

interface TaramaSonucu {
  cluster_name?: string;
  namespace?: string;
  status?: string;
  error?: string;
}

/** Uygulama taraması bu namespace'i hangi cluster'larda okuyamadı ve neden. */
export function uygulamaTaramaHatalari(artifacts: unknown, namespace: string | null): KumeHatasi[] {
  const sonuclar = (artifacts as { results?: TaramaSonucu[] } | null)?.results;
  if (!Array.isArray(sonuclar)) {
    return [];
  }
  const out: KumeHatasi[] = [];
  for (const s of sonuclar) {
    const error = String(s?.error || '').trim();
    // Bastion düştüğünde kayıt namespace taşımaz: cluster'ın bütün namespace'leri için geçerlidir.
    const buNamespace = !s?.namespace || s.namespace === namespace;
    if (error && s.status !== 'ok' && buNamespace) {
      out.push({ cluster: s.cluster_name || '?', error });
    }
  }
  return out;
}

export function KumeHatalari({ hatalar }: Readonly<{ hatalar: KumeHatasi[] }>) {
  const [acik, setAcik] = useState(false);
  return (
    <>
      <button
        onClick={() => setAcik((v) => !v)}
        aria-expanded={acik}
        className="underline underline-offset-2 hover:no-underline"
      >
        {acik ? 'Ayrıntıyı gizle' : 'Neden? Ayrıntıyı göster'}
      </button>
      {acik && (
        <ul className="mt-2 space-y-1.5">
          {hatalar.map((d) => {
            const h = humanizeOcpError(d.error);
            return (
              <li key={d.cluster}>
                <span className="font-mono font-medium">{d.cluster}</span>
                <p className="mt-0.5 text-[12px]">{h.text}</p>
                {h.translated && (
                  <pre className="mt-0.5 whitespace-pre-wrap font-mono text-[11px] opacity-60">
                    {h.raw}
                  </pre>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
