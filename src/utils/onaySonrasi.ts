// src/utils/onaySonrasi.ts — Smart onayı gelmiş ama işi henüz başlamamış talep.
//
// PENDING talepte hata metni yalnız onaydan SONRA yazılır (server/smart/poller.cjs baslatilamadi): iş geçici bir
// sebeple başlatılamadı, yeniden denenecek. Bu talebe "onay bekleniyor" denirse kullanıcı Smart'ta onay arar.

interface Talep {
  status?: string | null;
  approvedAt?: string | null;
  errorMessage?: string | null;
}

export const ONAY_SONRASI = {
  pencere: 'Onaylandı, pencere bekleniyor',
  baslatiliyor: 'Onaylandı, iş başlatılıyor'
} as const;

export function onaySonrasi(t: Talep | null | undefined): keyof typeof ONAY_SONRASI | null {
  if (t?.status === 'LAUNCHING' || (t?.status === 'PENDING' && t.errorMessage)) {
    return 'baslatiliyor';
  }
  return t?.status === 'PENDING' && t.approvedAt ? 'pencere' : null;
}
