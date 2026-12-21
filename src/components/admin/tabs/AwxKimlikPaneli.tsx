// src/components/admin/tabs/AwxKimlikPaneli.tsx — Admin > Ansible > AWX Sunucuları: Portal'ın
// bağlandığı token (2026-12-21). Kullanıcı: "bu tabloda açık şifre duruyor, bunu token'a
// çevirebilir miyiz?" Sır ekrana hiç gelmez; yalnız durumu gösterilir. Token doğrulanınca
// şifreli yazılır, şifre ayrı ve geri alınamaz bir adımla silinir.
import React, { useState } from 'react';
import { ansibleApi, type AwxKimlikDurumu, type AwxKimlikYaniti } from '@/api/ansibleApi';
import { toast } from '@/hooks/useToast';
import { fmtDateTime } from '@/utils/datetime';
import { useOnay } from '@/components/common/OnayPenceresi';

const TOKEN_METNI: Record<AwxKimlikDurumu['token'], { metin: string; uyari: boolean }> = {
  sifreli: { metin: 'Token şifreli kayıtlı', uyari: false },
  acik: { metin: 'Token açık metin duruyor; yeniden girip şifreli kaydedin', uyari: true },
  env: { metin: "Token .env'den okunuyor", uyari: false },
  cozulemedi: {
    metin: 'Token çözülemiyor (şifreleme anahtarı eksik ya da değişmiş); yeniden girin',
    uyari: true
  },
  yok: { metin: 'Token yok', uyari: false }
};
const DUGME = 'px-2.5 py-1 rounded-lg border border-gray-200 hover:bg-gray-50 disabled:opacity-40';

export default function AwxKimlikPaneli({
  no,
  ad,
  kimlik,
  sifrelemeHazir,
  onDegisti
}: Readonly<{
  no: number;
  ad: string;
  kimlik: AwxKimlikDurumu;
  sifrelemeHazir: boolean;
  onDegisti: () => Promise<void>;
}>) {
  const { onayla, onayPenceresi } = useOnay();
  const [token, setToken] = useState('');
  const [sifreyiSil, setSifreyiSil] = useState(false);
  const [mesgul, setMesgul] = useState(false);
  const [hata, setHata] = useState('');
  const t = TOKEN_METNI[kimlik.token];
  const kayitli = kimlik.token !== 'yok' && kimlik.token !== 'env';

  async function calistir(istek: () => Promise<AwxKimlikYaniti>): Promise<AwxKimlikYaniti | null> {
    setMesgul(true);
    setHata('');
    try {
      const r = await istek();
      if (r.ok) {
        toast.success(
          [r.message || 'Kaydedildi.', r.sifreSilindi && r.sifreMesaji].filter(Boolean).join(' ')
        );
        setToken('');
        setSifreyiSil(false);
        if (r.sifreSilindi === false) {
          setHata(r.sifreMesaji || 'Token kaydedildi ama şifre silinmedi.');
        }
        await onDegisti();
      } else if (!r.onayGerekli) {
        setHata(r.message || 'İşlem yapılamadı.');
      }
      return r;
    } catch (e: unknown) {
      setHata(e instanceof Error ? e.message : String(e));
      return null;
    } finally {
      setMesgul(false);
    }
  }

  async function sifreSil() {
    const onay = await onayla({
      baslik: 'Şifreyi tablodan sil',
      metin: `#${no} ${ad} için kayıtlı şifre silinsin mi? Portal bundan sonra yalnız token kullanır. Geri alınamaz.`,
      onayMetni: 'Şifreyi sil',
      tehlikeli: true
    });
    if (!onay) {
      return;
    }
    const r = await calistir(() => ansibleApi.awxSifreSil(no, false));
    if (!r?.onayGerekli) {
      return;
    }
    const yine = await onayla({
      baslik: 'Şifre yine de silinsin mi?',
      metin: r.message || '',
      onayMetni: 'Yine de sil',
      tehlikeli: true
    });
    if (yine) {
      await calistir(() => ansibleApi.awxSifreSil(no, true));
    }
  }

  async function tokenKaldir() {
    const onay = await onayla({
      baslik: "Token'ı kaldır",
      metin: `#${no} ${ad} için kayıtlı token silinsin mi?`,
      onayMetni: "Token'ı kaldır",
      tehlikeli: true
    });
    if (onay) {
      await calistir(() => ansibleApi.awxTokenKaldir(no));
    }
  }

  return (
    <div
      className="border-t border-gray-100 px-3 py-2 space-y-1.5"
      data-testid={`awx-kimlik-${no}`}
    >
      {onayPenceresi}
      <p className="text-gray-600">
        <span className={t.uyari ? 'text-amber-800 font-semibold' : 'font-semibold'}>
          {t.metin}
        </span>
        {kimlik.kullanilan === 'sifre' && ' · Portal kullanıcı adı ve şifreyle bağlanıyor'}
        {kimlik.kullanici && ` · Hesap: ${kimlik.kullanici}`}
      </p>
      {kimlik.tokenReddi && (
        <p role="alert" className="text-red-700 font-semibold">
          AWX token&apos;ı reddetti ({fmtDateTime(kimlik.tokenReddi)}). Bu sunucudaki işler
          çalışmaz; yeni token girin.
        </p>
      )}
      {kimlik.sifreTabloda && (
        <p className="text-amber-800">
          Veritabanında hâlâ şifre kayıtlı.
          {kimlik.token !== 'sifreli' && ' Silmek için önce token kaydedin.'}
        </p>
      )}
      {kimlik.sifreEnvde && (
        <p className="text-amber-800">
          .env dosyasında da şifre var; token çalışınca AWX_{no}_PASSWORD ve AWX_{no}_CLIENT_SECRET
          satırlarını kaldırın.
        </p>
      )}
      {!sifrelemeHazir && (
        <p className="text-red-700">
          Token kaydedilemez: sunucuda ENV_OVERRIDES_ENCRYPTION_KEY tanımlı değil.
        </p>
      )}
      <form
        className="flex flex-wrap items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void calistir(() =>
            ansibleApi.awxTokenKaydet(no, token.trim(), kimlik.sifreTabloda && sifreyiSil)
          );
        }}
      >
        <input
          type="password"
          autoComplete="new-password"
          spellCheck={false}
          aria-label={`#${no} ${ad} token'ı`}
          placeholder="AWX token'ı (Write kapsamlı)"
          value={token}
          onChange={(e) => setToken(e.target.value)}
          disabled={!sifrelemeHazir || mesgul}
          className="flex-1 min-w-[14rem] px-2.5 py-1 rounded-lg border border-gray-200"
        />
        <button
          type="submit"
          disabled={!sifrelemeHazir || mesgul || !token.trim()}
          className={DUGME}
        >
          {mesgul ? 'Bekleyin…' : 'Doğrula ve kaydet'}
        </button>
        {kimlik.sifreTabloda && (
          <label className="inline-flex items-center gap-1.5 text-gray-700">
            <input
              type="checkbox"
              checked={sifreyiSil}
              onChange={(e) => setSifreyiSil(e.target.checked)}
              disabled={!sifrelemeHazir || mesgul}
            />{' '}
            Doğrulanınca şifreyi tablodan sil (geri alınamaz)
          </label>
        )}
        {kayitli && (
          <button
            type="button"
            onClick={() => void tokenKaldir()}
            disabled={mesgul}
            className={DUGME}
          >
            Token&apos;ı kaldır
          </button>
        )}
        {kimlik.sifreTabloda && kimlik.token === 'sifreli' && (
          <button
            type="button"
            onClick={() => void sifreSil()}
            disabled={mesgul}
            className="px-2.5 py-1 rounded-lg border border-red-200 text-red-700 hover:bg-red-50 disabled:opacity-40"
          >
            Şifreyi tablodan sil
          </button>
        )}
      </form>
      {hata && (
        <p role="alert" className="text-red-700">
          {hata}
        </p>
      )}
    </div>
  );
}
