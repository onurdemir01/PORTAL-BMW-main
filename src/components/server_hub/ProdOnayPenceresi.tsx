// src/components/server_hub/ProdOnayPenceresi.tsx — Server Hub yazma eylemlerinin ORTAK prod ek onay penceresi
// (2026-12-02).
//
// İki kullanıcı: Toplu Auto-Start › host XML (TopluXmlKapat.tsx XmlOnayPenceresi; davranış aynen taşındı) ve
// Kopya Durumu › "Durdur + auto-start kapat" (KopyaKapatPaneli.tsx). Kalıp: Modal, backdrop'la kapanmaz; kapsamda
// prod varsa KIRMIZI çerçeveli onay kutusu işaretlenmeden onay düğmesi açılmaz. Kopya kapatmada ayrıca UYGULAMA
// ADI ELLE YAZILIR (adGerekli): yazılan ad birebir (boşluk, büyük / küçük harf dahil) eşleşmeden düğme pasif.
// Sunucu iki kapıyı da kendisi doğrular (prodOnay + onayAdi; 400 prod_onay / prod_ad): ekran yalnız ön kapı.
// İşaret ve yazılan ad pencere kapanınca (İptal ya da onay) sıfırlanır; sonraki açılışa taşınmaz.
import React, { useId, useState } from 'react';
import { Modal } from '@/components/common/Modal';

/** Düğmenin neden pasif olduğu (ipucu); açıksa undefined. Saf (test edilir). */
export function prodOnayEngeli(
  prodVar: boolean,
  isaret: boolean,
  adGerekli: string | undefined,
  yazilanAd: string,
  ifade = false
): string | undefined {
  if (!prodVar) {
    return undefined;
  }
  if (!isaret) {
    return 'Prod onayını işaretleyin';
  }
  if (adGerekli === undefined) {
    return undefined;
  }
  if (!adGerekli) {
    return 'Uygulama adı bilinmiyor: prod onayı verilemez';
  }
  if (yazilanAd === adGerekli) {
    return undefined;
  }
  return ifade ? 'Onay ifadesini birebir yazın' : 'Uygulama adını birebir yazın';
}

export function ProdOnayPenceresi({
  acik,
  baslik,
  onayMetni,
  prodVar,
  prodMetni,
  adGerekli,
  adIfade = false,
  aciklama,
  uyari,
  children,
  onIptal,
  onOnayla
}: Readonly<{
  acik: boolean;
  baslik: string;
  onayMetni: string;
  /** Kapsamda prod (ya da prod sayılan) hedef var: onay kutusu (ve adGerekli verildiyse ad) istenir. */
  prodVar: boolean;
  /** Onay kutusunun metni (kullanıcı onaylı cümle). */
  prodMetni: string;
  /** Verilirse prod onayında bu ad elle, birebir yazılır. */
  adGerekli?: string;
  /** adGerekli bir uygulama adı değil onay ifadesi (toplu iş: "<n> PROD GRUP"); etiket ve ipuçları buna göre. */
  adIfade?: boolean;
  aciklama: React.ReactNode;
  /** Sunucunun prod onayı reddinden sonra yeniden açılışta gösterilir. */
  uyari?: string;
  /** Kapsam (tablo vb.); uyarının altında. */
  children?: React.ReactNode;
  onIptal: () => void;
  /** prodOnay yalnız prod kapsamda true; onayAdi prod + adGerekli'de yazılan ad, aksi halde ''. */
  onOnayla: (prodOnay: boolean, onayAdi: string) => void;
}>) {
  const [prodIsaret, setProdIsaret] = useState(false);
  const [yazilanAd, setYazilanAd] = useState('');
  const adId = useId();
  const adIpucuId = useId();
  const engel = prodOnayEngeli(prodVar, prodIsaret, adGerekli, yazilanAd, adIfade);
  const neyi = adIfade ? 'ifade' : 'ad';
  const sifirla = () => {
    setProdIsaret(false);
    setYazilanAd('');
  };
  const kapat = () => {
    sifirla();
    onIptal();
  };
  const adIste = prodVar && adGerekli !== undefined;
  const adYanlis = adIste && yazilanAd !== '' && yazilanAd !== adGerekli;
  return (
    <Modal
      open={acik}
      onClose={kapat}
      title={baslik}
      size="xl"
      dismissOnBackdrop={false}
      footer={
        <>
          <button
            type="button"
            className="btn-danger"
            disabled={engel !== undefined}
            title={engel}
            onClick={() => {
              const p = prodVar && prodIsaret;
              const ad = p && adIste ? yazilanAd : '';
              sifirla();
              onOnayla(p, ad);
            }}
          >
            {onayMetni}
          </button>
          <button type="button" className="btn-secondary" onClick={kapat}>
            İptal
          </button>
        </>
      }
    >
      <div className="space-y-3 text-[13px]">
        {aciklama}
        {uyari && (
          <p
            className="rounded-lg border px-3 py-2 text-[12px]"
            role="alert"
            style={{ borderColor: 'var(--status-danger)', color: 'var(--status-danger)' }}
          >
            {uyari}
          </p>
        )}
        {children}
        {prodVar && (
          <label
            className="flex items-start gap-2 rounded-lg border px-3 py-2"
            style={{ borderColor: 'var(--status-danger)' }}
          >
            <input
              type="checkbox"
              className="mt-0.5"
              checked={prodIsaret}
              onChange={(e) => setProdIsaret(e.target.checked)}
            />
            <span>{prodMetni}</span>
          </label>
        )}
        {adIste && (
          <div
            className="rounded-lg border px-3 py-2 space-y-1"
            style={{ borderColor: 'var(--status-danger)' }}
          >
            <label htmlFor={adId} className="block">
              {adIfade
                ? 'Onay için şu ifadeyi elle, birebir yazın:'
                : 'Onay için uygulama adını elle, birebir yazın:'}{' '}
              <b className="font-mono">{adGerekli || '(bilinmiyor)'}</b>
            </label>
            <input
              id={adId}
              type="text"
              autoComplete="off"
              spellCheck={false}
              value={yazilanAd}
              onChange={(e) => setYazilanAd(e.target.value)}
              aria-invalid={adYanlis}
              aria-describedby={adIpucuId}
              className="h-8 w-full rounded-lg border px-2 font-mono text-xs"
              style={{
                background: 'var(--bg-surface)',
                borderColor: adYanlis ? 'var(--status-danger)' : 'var(--border)',
                color: 'var(--text-primary)'
              }}
            />
            <p
              id={adIpucuId}
              className="text-[11px]"
              aria-live="polite"
              style={{ color: adYanlis ? 'var(--status-danger)' : 'var(--text-muted)' }}
            >
              {adYanlis
                ? `Yazılan ${neyi} eşleşmiyor (boşluk ve büyük / küçük harf dahil).`
                : `${adIfade ? 'İfade' : 'Ad'} birebir eşleşmeden onay düğmesi açılmaz; sunucu da ayrıca doğrular.`}
            </p>
          </div>
        )}
      </div>
    </Modal>
  );
}
