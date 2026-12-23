// src/api/filexApi.ts — FileX (Self Servis dosya listeleme) istemcisi.
//
// OpsX ile AYNI uygulama/sunucu kaynağını kullanır (backend bunları yeniden kullanır —
// bkz. server/filex/index.cjs) ama FileX hiçbir İŞLEM yapmaz, yalnızca seçilen
// uygulamanın .ear dizinini (logs hariç) salt-okunur listeler.
import { safeJson, okJson } from './http';
import type { AramaDurumu } from '@/components/common/sihirbaz/AramaListesiNotu';

const BASE = '/api/filex';

export interface FilexHost {
  host: string;
  env: string;
  jbossVersion: string;
  status: string;
}

export interface FilexFileEntry {
  path: string;
  size: number;
  // UNIX epoch saniye (ansible.builtin.stat çıktısı, ISO değil)
  mtime: number;
  mode: string;
  owner: string;
  group: string;
  sha512: string;
}

export interface FilexHostResult {
  host: string;
  status: 'ok' | 'unreachable' | 'error';
  error?: string;
  ear_dirs: string[];
  files: FilexFileEntry[];
}

export interface FilexResult {
  overall_status: 'success' | 'partial' | 'failed';
  hosts: FilexHostResult[];
  /** Kısıtlı bir uygulamanın klasöründe olduğu için gizlenen dosya sayısı (ad gönderilmez). */
  hiddenAppFiles?: number;
}

export interface FilexRunResult {
  ok: boolean;
  jobId: number | null;
  status: string | null;
  awxServerId: number;
  // ok:false ise backend'in ürettiği hata metni (bkz. OpsX/Telnet'teki AYNI desen/opsxApi.ts) —
  // ÇAĞIRAN BUNU KONTROL ETMELİ, safeJson() 4xx/5xx'te reddetmez.
  message?: string;
}

export interface FilexJobStatus {
  ok: boolean;
  status: string;
  finished: string | null;
  failed: boolean;
  result: FilexResult | null;
  message?: string;
  // ok:false yanıtlarında: safeJson'un eklediği HTTP durumu + sunucunun hata kodu
  // (örn. `filex_result_too_large`). Yoklama kalıcı/geçici ayrımını bunlarla yapar.
  code?: string;
  _httpStatus?: number;
}

export const filexApi = {
  searchApps: (search: string): Promise<{ ok: boolean; apps: string[] } & AramaDurumu> =>
    // LISTE uclari KATI ayristirilir (okJson): 500/403'te reddeder, adim sunucunun mesajini
    // gosterir. Eskiden `setApps(undefined)` sayfayi dusuruyordu (bkz. api/http.ts).
    fetch(`${BASE}/apps?search=${encodeURIComponent(search)}`).then(okJson),

  getHosts: (app: string): Promise<{ ok: boolean; hosts: FilexHost[] }> =>
    fetch(`${BASE}/hosts?app=${encodeURIComponent(app)}`).then(okJson),

  run: (application: string, hosts: string[]): Promise<FilexRunResult> =>
    fetch(`${BASE}/run`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ application, hosts })
    }).then(safeJson),

  jobStatus: (serverId: number, jobId: number): Promise<FilexJobStatus> =>
    fetch(`${BASE}/job-status/${serverId}/${jobId}`).then(safeJson)
};
