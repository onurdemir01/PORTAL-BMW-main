// src/components/admin/tabs/denetimIsTetikleme.ts — Denetim Kayitlari: AWX is tetikleme satirlarinin okunur ozeti (2026-12-08, kullanici: "kim hangi job'i
// tetiklemis gormek istiyorum; Self Servis Otomasyon'dan Nginx RVP Operations, LogX, OpsX ...").
// Sunucu (server/ansible/runner.cjs isTetiklemeDenetimi) ayrintiyi JSON yazar; burada tek satira cevrilir.
import { fmtDateTimeSeconds } from '@/utils/datetime';

export const IS_TETIKLEME_ETIKETI: Readonly<Record<string, string>> = {
  awx_job_launch: 'AWX işi başlatıldı',
  awx_job_schedule: 'AWX işi zamanlandı'
};
const HATA_ETIKETI: Readonly<Record<string, string>> = {
  awx_job_launch: 'AWX işi başlatılamadı',
  awx_job_schedule: 'AWX işi zamanlanamadı'
};

/**
 * Eylemin okunur etiketi; is tetikleme eylemi degilse null (yalniz KENDI anahtarlari: toString vb. degil).
 * Basarisiz kayit (result 'fail') "baslatildi" demez.
 */
export function isTetiklemeEtiketi(action: string, result?: string | null): string | null {
  if (!Object.hasOwn(IS_TETIKLEME_ETIKETI, action)) {
    return null;
  }
  return result === 'fail' ? HATA_ETIKETI[action] : IS_TETIKLEME_ETIKETI[action];
}

interface IsTetiklemeAyrinti {
  kaynak?: unknown;
  sablon?: unknown;
  ekranAdi?: unknown;
  templateId?: unknown;
  jobId?: unknown;
  scheduleId?: unknown;
  zaman?: unknown;
  awx?: unknown;
  hedef?: unknown;
  basarisiz?: unknown;
  sonucBelirsiz?: unknown;
  hataDurumu?: unknown;
  hataKodu?: unknown;
}

const metin = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');
const sayi = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) ? v : null;

function ayrintiOku(detail: string): IsTetiklemeAyrinti | null {
  try {
    const p: unknown = JSON.parse(detail);
    return p && typeof p === 'object' && !Array.isArray(p) ? (p as IsTetiklemeAyrinti) : null;
  } catch {
    return null;
  }
}

/** "kaynak › ekran adi (AWX: sablon)"; kaynak bir adla bitiyorsa o ad tekrar yazilmaz. */
function baslik(a: IsTetiklemeAyrinti): string {
  const kaynak = metin(a.kaynak) || 'bilinmiyor';
  const tid = sayi(a.templateId);
  const sablon = metin(a.sablon) || (tid == null ? '' : `şablon #${tid}`);
  const ekran = metin(a.ekranAdi);
  if (ekran && ekran !== sablon) {
    const bas = kaynak.endsWith(ekran) ? kaynak : `${kaynak} › ${ekran}`;
    return sablon ? `${bas} (AWX: ${sablon})` : bas;
  }
  return sablon && !kaynak.endsWith(sablon) ? `${kaynak} › ${sablon}` : kaynak;
}

function hataMetni(a: IsTetiklemeAyrinti): string {
  const durum = sayi(a.hataDurumu);
  const kod = metin(a.hataKodu);
  const neden = [durum == null ? '' : `HTTP ${durum}`, kod].filter(Boolean).join(', ');
  if (a.sonucBelirsiz === true) {
    return `sonuç belirsiz: AWX yanıtı alınamadı${neden ? ` (${neden})` : ''}, iş başlamış olabilir; AWX'ten bakın`;
  }
  return neden ? `başlatılamadı (${neden})` : 'başlatılamadı';
}

/**
 * AWX is tetikleme kaydinin tek satirlik ozeti; baska eylem ya da okunamayan ayrinti icin null (ekran ham
 * ayrintiyi gosterir). Basarisizlik ayrintidaki bayraktan, durum kodundan ya da kaydin sonucundan ('fail')
 * anlasilir: kodsuz hata (zaman asimi) "is no yok" diye basarili gibi okunmaz.
 */
export function isTetiklemeOzeti(
  action: string,
  detail: string | null | undefined,
  result?: string | null
): string | null {
  if (!isTetiklemeEtiketi(action) || !detail) {
    return null;
  }
  const a = ayrintiOku(detail);
  if (!a) {
    return null;
  }
  const parcalar = [baslik(a)];
  const basarisiz =
    a.basarisiz === true || sayi(a.hataDurumu) != null || !!metin(a.hataKodu) || result === 'fail';
  if (basarisiz) {
    parcalar.push(hataMetni(a));
  } else if (action === 'awx_job_schedule') {
    const zaman = metin(a.zaman);
    const sid = sayi(a.scheduleId);
    const ne = zaman ? `zamanlandı: ${fmtDateTimeSeconds(zaman)}` : 'zamanlandı';
    parcalar.push(sid == null ? ne : `${ne} (schedule #${sid})`);
  } else {
    const job = sayi(a.jobId);
    parcalar.push(job == null ? 'iş no yok' : `iş #${job}`);
  }
  const awx = metin(a.awx);
  if (awx) {
    parcalar.push(awx);
  }
  const hedef = metin(a.hedef);
  if (hedef) {
    parcalar.push(`hedef ${hedef}`);
  }
  return parcalar.join(' · ');
}
