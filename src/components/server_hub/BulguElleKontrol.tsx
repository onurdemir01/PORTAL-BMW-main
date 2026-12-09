// src/components/server_hub/BulguElleKontrol.tsx — Bulgular: "elle doğrulandı, burada bulgu yok" (2026-12-09).
//
// Kullanıcı: "Retirement Analizi sekmesinde bulguyu doğrulama var. Aynı şey Bulgular sekmesinde de olsun. Elle bu
// doğrulandı burada artık bulgu yok seçeneği çıksın." Sunucu: server/server-hub/bulgu-kontrol.cjs (kanıt imzalı).
// Doğrulanan bulgu sayılmaz ve varsayılan gizlidir ("Elle doğrulananlar" süzgeci); kanıt değişince işaret düşer,
// bulgu yeniden sayılır ve "önceki elle kontrol: veri değişti" notu görünür. Form deseni GrupKontrolu.tsx.
import React, { useState } from 'react';
import { Modal } from '@/components/common/Modal';
import { serverHubApi, type ShElleKontrolAlanlari } from '@/api/serverHubApi';
import { toast } from '@/hooks/useToast';
import { fmtDateTime } from '@/utils/datetime';

export type ElleSatir = ShElleKontrolAlanlari & { host: string; code: string; text: string };

const NOT_ALT = 5;
const KENAR = 'var(--border)';
const SOLUK: React.CSSProperties = { color: 'var(--text-muted)' };
const KUCUK_DUGME = 'px-1.5 py-0.5 text-[10px] border rounded';

/** Bulgular süzgeci: varsayılan görünümde elle doğrulananlar gizli; "Elle doğrulananlar" yalnız onları gösterir. */
export function elleSuzgec(f: ShElleKontrolAlanlari, elleGoster: boolean): boolean {
  return elleGoster === Boolean(f.elleKontrol);
}

function kimZaman(k: { kim: string | null; zaman: string | null }): string {
  const kim = k.kim || '?';
  if (!k.zaman) {
    return kim;
  }
  return `${kim} · ${fmtDateTime(k.zaman)}`;
}

function hataMetni(e: unknown): string {
  if (e instanceof Error) {
    return e.message;
  }
  return String(e);
}

/** Not penceresi: zorunlu not (en az 5 karakter) ile "burada bulgu yok" kaydı. */
export function ElleKontrolPenceresi({
  f,
  onClose,
  onKaydedildi
}: Readonly<{ f: ElleSatir; onClose: () => void; onKaydedildi: () => void }>) {
  const [not, setNot] = useState('');
  const [mesgul, setMesgul] = useState(false);
  const yeterli = not.trim().length >= NOT_ALT;
  const kaydet = async () => {
    if (!f.anahtar || !f.imza || !yeterli || mesgul) {
      return;
    }
    setMesgul(true);
    try {
      await serverHubApi.bulguKontrol({
        anahtar: f.anahtar,
        imza: f.imza,
        sonuc: 'BULGU_YOK',
        aciklama: not.trim()
      });
      toast.success('Elle doğrulandı: bu bulgu artık sayılmıyor.');
      onKaydedildi();
      onClose();
    } catch (e) {
      // 409 (bulgu kalktı / kanıt değişti) ve 424 (kayıtlar okunamadı) metni sunucudan gelir.
      toast.error(hataMetni(e));
    } finally {
      setMesgul(false);
    }
  };
  let kaydetMetni = 'Bulgu yok olarak kaydet';
  if (mesgul) {
    kaydetMetni = 'Kaydediliyor…';
  }
  return (
    <Modal
      open
      onClose={onClose}
      dismissOnBackdrop={false}
      size="md"
      title="Elle doğrulandı · burada bulgu yok"
      subtitle={`${f.host} · ${f.code}`}
      footer={
        <>
          <button
            type="button"
            className="px-3 py-1.5 text-xs font-semibold rounded-lg border disabled:opacity-50"
            style={{ borderColor: 'var(--accent)', color: 'var(--accent)' }}
            disabled={!yeterli || mesgul || !f.anahtar || !f.imza}
            onClick={kaydet}
          >
            {kaydetMetni}
          </button>
          <button
            type="button"
            className="px-3 py-1.5 text-xs rounded-lg border"
            style={{ borderColor: KENAR }}
            onClick={onClose}
          >
            İptal
          </button>
        </>
      }
    >
      <div className="space-y-2 text-xs">
        <p className="break-words" style={{ color: 'var(--text-secondary)' }}>
          {f.text}
        </p>
        <p style={SOLUK}>
          Bulgu bu sunucuda elle kontrol edildi ve sorun yoksa kaydedin: hiçbir sayaçta, kartta ya
          da sunucu durumunda sayılmaz, Bulgular'da "Elle doğrulananlar" süzgecinde görünür.
          Bulgunun verisi değişirse işaret kendiliğinden düşer ve bulgu yeniden sayılır.
        </p>
        <label className="block">
          <span className="font-semibold">Neye bakıldı, neden bulgu yok?</span>{' '}
          <span style={SOLUK}>(zorunlu, en az {NOT_ALT} karakter)</span>
          <textarea
            value={not}
            onChange={(e) => setNot(e.target.value)}
            rows={3}
            maxLength={1000}
            aria-label="Elle kontrol notu"
            className="mt-1 w-full px-2 py-1.5 border rounded-lg"
            style={{ borderColor: KENAR, background: 'var(--bg-surface)' }}
          />
        </label>
      </div>
    </Modal>
  );
}

/** "İşlem" hücresinin elle kontrol bölümü: düğme, doğrulandı rozeti + Geri al, ya da "veri değişti" notu. */
export function ElleKontrolHucresi<T extends ElleSatir>({
  f,
  onAc,
  onGeriAl
}: Readonly<{ f: T; onAc: (f: T) => void; onGeriAl: (f: T) => void }>) {
  if (!f.anahtar || !f.imza) {
    return null;
  }
  if (f.elleKontrol) {
    const k = f.elleKontrol;
    return (
      <span className="inline-flex items-center gap-1.5" data-testid="bulgu-elle-dogrulandi">
        <span title={`Not: ${k.aciklama}`} style={{ color: 'var(--status-success)' }}>
          ✓ elle doğrulandı · bulgu yok
        </span>
        <span className="text-[10px]" style={SOLUK}>
          {kimZaman(k)}
        </span>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onGeriAl(f);
          }}
          className={KUCUK_DUGME}
          style={{ borderColor: KENAR }}
        >
          Geri al
        </button>
      </span>
    );
  }
  return (
    <span className="inline-flex flex-col items-start gap-0.5">
      {f.elleKontrolGecersiz && (
        <span
          className="text-[10px]"
          style={SOLUK}
          data-testid="bulgu-elle-gecersiz"
          title={`Not: ${f.elleKontrolGecersiz.aciklama}`}
        >
          önceki elle kontrol: veri değişti ({kimZaman(f.elleKontrolGecersiz)})
        </span>
      )}
      <button
        type="button"
        onClick={(e) => {
          // Satır açılımını tetiklemesin.
          e.stopPropagation();
          onAc(f);
        }}
        title="Bu bulgu elle kontrol edildi ve sorun yok: sayılmasın (not zorunlu)"
        className={KUCUK_DUGME}
        style={{ borderColor: KENAR }}
      >
        Bulgu yok (elle)…
      </button>
    </span>
  );
}

/** Geri al: onay sonrası kaydı siler (geçmişte kalır); bulgu yeniden sayılır. */
export async function elleKontrolGeriAl(
  f: ElleSatir,
  onayla: (o: { baslik: string; metin: string; onayMetni: string }) => Promise<boolean>,
  sonra: () => void
): Promise<void> {
  if (!f.anahtar || !f.imza) {
    return;
  }
  if (
    !(await onayla({
      baslik: 'Elle kontrolü geri al',
      metin: `${f.host} · ${f.code}\n\nBulgu yeniden sayılacak ve listede görünecek. Devam edilsin mi?`,
      onayMetni: 'Geri al'
    }))
  ) {
    return;
  }
  try {
    await serverHubApi.bulguKontrol({
      anahtar: f.anahtar,
      imza: f.imza,
      sonuc: 'GERI_AL',
      aciklama: ''
    });
    toast.success('Elle kontrol geri alındı: bulgu yeniden sayılıyor.');
    sonra();
  } catch (e) {
    toast.error(hataMetni(e));
  }
}

/** Sunucu panelinin bulgu satırında kısa işaret: elle doğrulandı ya da önceki kontrol geçersiz. */
export function ElleKontrolIsareti({ f }: Readonly<{ f: ShElleKontrolAlanlari }>) {
  if (f.elleKontrol) {
    return (
      <span title={`Not: ${f.elleKontrol.aciklama}`} data-testid="panel-elle-dogrulandi">
        {' · '}✓ elle doğrulandı, bulgu yok ({kimZaman(f.elleKontrol)})
      </span>
    );
  }
  if (f.elleKontrolGecersiz) {
    return (
      <span title={`Not: ${f.elleKontrolGecersiz.aciklama}`}>
        {' · '}önceki elle kontrol: veri değişti ({kimZaman(f.elleKontrolGecersiz)})
      </span>
    );
  }
  return null;
}
