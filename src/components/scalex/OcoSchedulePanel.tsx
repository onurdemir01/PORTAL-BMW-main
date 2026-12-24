// src/components/scalex/OcoSchedulePanel.tsx — zamanlanmış OCO tetiklemeleri.
//
// NEDEN VAR: ScaleX'te OCO penceresi henüz açılmamışsa sunucu 200 OK dönüp
// SESSİZCE hiçbir şey yapmıyordu. Kullanıcı açısından: "numarayı girdim, hiçbir
// şey olmadı." Artık pencere açıldığında otomatik başlayacak bir kayıt
// oluşturuluyor ve o kayıt **her noktada** iptal edilebiliyor ya da
// güncellenebiliyor.
//
// GÖRÜNÜRLÜK: kullanıcı KENDİ ve GRUBUNUN kayıtlarını görür; Admin hepsini.
// Filtre sunucuda — istemciye fazla kayıt gönderip orada gizlemek, veriyi zaten
// sızdırmak olurdu.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useAsyncEffect } from '@/hooks/useAsyncEffect';
import { ClockIcon, XCircleIcon, PencilSquareIcon } from '@heroicons/react/24/outline';
import { scalexApi, type ScaleXOcoSchedule } from '@/api/scalexApi';
import { fmtDateTime } from '@/utils/datetime';

/** Beklemede olan — yani iptal/güncelleme yapılabilen durumlar. */
const ACIK = new Set(['SCHEDULED', 'AWX_SCHEDULED', 'PENDING_APPROVAL']);

/**
 * Zamanlanmış işin KAPSAMI — sunucu kaydın değişkenlerinden çıkarıp `kapsam` olarak
 * gönderir. Yoksa (eski sunucu) satır sessizce atlanır: bir ayrıntının okunamaması
 * panelin tamamını düşürmemeli.
 *
 * 2026-10-14: eskiden `pendingLaunch.detail` okunuyordu; ScaleX orada boş nesne tutar,
 * yani bu satır hiç görünmedi. Sunucu artık ham paketi göndermiyor.
 */
function kapsamCoz(it: ScaleXOcoSchedule) {
  const k = it.kapsam;
  if (!k || typeof k !== 'object') {
    return null;
  }
  const dizi = (v: unknown) => (Array.isArray(v) ? v.map(String) : []);
  return { ...k, clusters: dizi(k.clusters), apps: dizi(k.apps) };
}

/** Üstte gösterilen durumlar: henüz başlamamış ya da başlatılmakta olan. */
const BEKLEYEN = new Set([...ACIK, 'LAUNCHING']);
const GECMIS_GUN = 7;
const GUN_MS = 86_400_000;

const IS_ETIKET: Record<string, string> = {
  tamamlandi: 'Tamamlandı',
  kismi: 'Kısmen tamamlandı',
  basarisiz: 'Başarısız',
  iptal: 'İptal edildi',
  suruyor: 'Sürüyor',
  bilinmiyor: 'Sonuç bilinmiyor',
  okunamadi: 'Sonuç okunamadı'
};

const IS_RENK: Record<string, string> = {
  tamamlandi: 'text-green-800',
  suruyor: 'text-[var(--text-secondary)]'
};

/** Kayıt durumunun rozet rengi: açık (bekleyen) sarı, başlatılmış yeşil, diğerleri soluk. */
function rozetRengi(acik: boolean, status: string): string {
  if (acik) {
    return 'bg-amber-100 text-amber-900';
  }
  if (status === 'LAUNCHED') {
    return 'bg-green-100 text-green-800';
  }
  return 'bg-[var(--bg-inset)] text-[var(--text-muted)]';
}

/** Başlatılmış kaydın işinin GERÇEK sonucu (sunucu `is`); kayıt durumu "Başlatıldı"da kalır. */
function IsSonucu({ is, jobId }: Readonly<{ is: ScaleXOcoSchedule['is']; jobId: number | null }>) {
  const etiket = (is && IS_ETIKET[is.durum]) || 'Sonuç okunamadı';
  const renk = IS_RENK[is?.durum ?? 'okunamadi'] || 'text-amber-900';
  return (
    <span className={`text-xs ${renk}`} data-testid="oco-is-sonucu">
      → {etiket}
      {jobId ? ` (AWX #${jobId})` : ''}
      {is?.bitis ? ` · ${fmtDateTime(is.bitis)}` : ''}
    </span>
  );
}

const ISLEM_ADI: Record<string, string> = { stop: 'Durdur', scale: 'Ölçekle', restore: 'Geri Al' };

const DURUM_ETIKET: Record<string, string> = {
  SCHEDULED: 'Zamanlandı',
  AWX_SCHEDULED: 'AWX zamanlaması',
  LAUNCHING: 'Başlatılıyor',
  PENDING_APPROVAL: 'Onay bekliyor',
  LAUNCHED: 'Başlatıldı',
  CANCELLED: 'İptal edildi',
  EXPIRED: 'Penceresi kapandı',
  FAILED: 'Başarısız'
};

interface Props {
  /** Artırıldığında liste yeniden okunur (yeni kayıt, iptal, güncelleme). */
  reloadKey?: number;
  /**
   * Katlanır bir panelin İÇİNDE çiziliyor: kendi başlığını ve çerçevesini çizmez
   * (başlık ve sayaç dıştaki panelde).
   */
  gomulu?: boolean;
  /** Hâlâ bekleyen (açık) kayıt sayısı; okunamadıysa `null`. */
  onSayim?: (bekleyen: number | null) => void;
}

const OcoSchedulePanel: React.FC<Props> = ({ reloadKey = 0, gomulu = false, onSayim }) => {
  const [items, setItems] = useState<ScaleXOcoSchedule[]>([]);
  const [scope, setScope] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [duzenlenen, setDuzenlenen] = useState<number | null>(null);
  const [yeniNumara, setYeniNumara] = useState('');
  const [gecmisAcik, setGecmisAcik] = useState(false);
  const [gecmisTumu, setGecmisTumu] = useState(false);
  // Listenin okundugu an: "son 7 gun" esigi render'da degil yuklemede sabitlenir (saf render).
  const [okunduAn, setOkunduAn] = useState(0);

  const onSayimRef = useRef(onSayim);
  useEffect(() => {
    onSayimRef.current = onSayim;
  }, [onSayim]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const r = await scalexApi.ocoSchedules();
      // DIZI DEGILSE "OKUNAMADI" (2026-10-14 uretim olayi): sunucu Admin'e listeyi
      // `{ items, total }` nesnesi olarak gonderiyordu; `items.map` ScaleX ekraninin
      // TAMAMINI dusurdu. Beklenmeyen bicim bos liste de sayilmaz — "yok" yalan olurdu.
      if (r.ok && Array.isArray(r.items)) {
        setItems(r.items);
        setOkunduAn(Date.now());
        setScope(r.scope || '');
        setError(null);
        onSayimRef.current?.(r.items.filter((it) => ACIK.has(it.status)).length);
      } else if (r.ok) {
        setItems([]);
        setError('Zamanlanmış işlemler okunamadı: sunucu beklenmeyen biçimde yanıt verdi.');
        onSayimRef.current?.(null);
      } else {
        setError(`Zamanlanmış işlemler okunamadı: ${r.message || 'sunucu hata döndü'}`);
        // "Okunamadı" SIFIR değildir: sayaç "0" yazarsa kullanıcı bekleyen kaydı yok sanar.
        onSayimRef.current?.(null);
      }
    } catch (e) {
      setError(`Zamanlanmış işlemler okunamadı: ${(e as Error).message}`);
      onSayimRef.current?.(null);
    } finally {
      setLoading(false);
    }
  }, []);

  // `useAsyncEffect`: deponun bu is icin yazilmis hook'u. Yuklemeyi effect
  // flush'indan SONRAKI mikro-goreve erteler — yani `load`un ilk satirindaki
  // `setLoading(true)` effect govdesinde SENKRON degildir. Ayrica bilesen
  // sokulduysa `alive()` false doner ve cozulmus bir istek artik olmayan bir
  // bilesene yazmaz.
  useAsyncEffect(
    async (alive) => {
      if (alive()) {
        await load();
      }
    },
    [load, reloadKey]
  );

  async function iptal(id: number) {
    setBusyId(id);
    setError(null);
    try {
      const r = await scalexApi.ocoScheduleCancel(id);
      // SUNUCU "İPTAL EDİLEMEDİ" DİYEBİLİR (409): kayıt bu arada tetiklenmiş
      // olabilir. Bunu başarı gibi göstermek, kullanıcıya YALAN söylemek olurdu.
      if (!r.ok) {
        setError(r.message || 'İptal edilemedi.');
      }
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusyId(null);
    }
  }

  async function guncelle(id: number) {
    if (!yeniNumara.trim()) {
      return;
    }
    setBusyId(id);
    setError(null);
    try {
      const r = await scalexApi.ocoScheduleUpdate(id, { ocoNumber: yeniNumara.trim() });
      if (r.ok) {
        setDuzenlenen(null);
        setYeniNumara('');
      } else {
        setError(r.message || 'Güncellenemedi.');
      }
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusyId(null);
    }
  }

  if (loading && !items.length) {
    return <p className="text-sm text-[var(--text-muted)]">Zamanlanmış işlemler okunuyor…</p>;
  }
  // BOS LISTEDE HIC CIZMEMEK YANLISTI: kullanici "zamanlanmis isim var miydi?"
  // sorusuna ekrandan cevap alamiyordu. Artik kisa bir satir yaziliyor.
  if (!items.length && !error) {
    return (
      <p className="text-xs text-[var(--text-muted)]">
        Zamanlanmış işlem yok. OCO penceresi henüz açılmamışken bir işlem başlatırsanız, burada
        “pencere açılınca çalıştır” kaydı görünür.
      </p>
    );
  }

  // BEKLEYEN / GECMIS (2026-12-10): baslatilip biten kayit aylarca "Baslatildi" olarak bekleyenlerin arasinda
  // duruyordu. Ustte yalniz bekleyen ya da isi suren kayitlar; gerisi katlanir "Gecmis"te (varsayilan son 7 gun).
  const surenMi = (it: ScaleXOcoSchedule) =>
    BEKLEYEN.has(it.status) || (it.status === 'LAUNCHED' && it.is?.durum === 'suruyor');
  const bekleyen = items.filter(surenMi);
  const gecmis = items.filter((it) => !surenMi(it));
  const esik = okunduAn - GECMIS_GUN * GUN_MS;
  const gorunenGecmis = gecmisTumu
    ? gecmis
    : gecmis.filter((it) => Date.parse(it.runAt) >= esik || Number.isNaN(Date.parse(it.runAt)));
  const gizlenenGecmis = gecmis.length - gorunenGecmis.length;

  const satirCiz = (it: ScaleXOcoSchedule) => {
    const acik = ACIK.has(it.status);
    return (
      <div key={it.id} className="py-2.5 space-y-1.5">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="font-mono text-[var(--text-primary)]">OCO {it.ocoNumber}</span>
          <span
            className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${rozetRengi(acik, it.status)}`}
          >
            {DURUM_ETIKET[it.status] || it.status}
          </span>
          {it.status === 'LAUNCHED' && <IsSonucu is={it.is ?? null} jobId={it.awxJobId} />}
          <span className="text-xs text-[var(--text-muted)]">pencere {fmtDateTime(it.runAt)}</span>
          {/* SAHIBI HER ZAMAN YAZILIR: grubun kaydını görüyorsan kimin
                    açtığını bilmeden iptal etmek tehlikeli olurdu. */}
          <span className="text-xs text-[var(--text-muted)]">· {it.username}</span>
          {it.cancelledBy && it.cancelledBy !== it.username && (
            <span className="text-xs text-[var(--text-muted)]">· iptal: {it.cancelledBy}</span>
          )}
        </div>

        {it.ocoSubject && (
          <p className="text-xs text-[var(--text-muted)] truncate" title={it.ocoSubject}>
            {it.ocoSubject}
          </p>
        )}

        {/* NE ZAMANLANDI: iptal kararini verecek kisi neyi iptal ettigini
                  gormeli. Veri sunucuda ZATEN vardi, panel okumuyordu. */}
        {(() => {
          const k = kapsamCoz(it);
          if (!k) {
            return null;
          }
          const cl = (k.clusters || []).join(', ');
          const uy = k.apps || [];
          return (
            <p
              className="text-xs text-[var(--text-secondary)]"
              data-testid="scalex-zamanlama-kapsam"
            >
              <span className="font-semibold">
                {(k.action && ISLEM_ADI[k.action]) || k.action || 'işlem'}
              </span>
              {k.action === 'scale' && k.targetReplicas != null && ` → ${k.targetReplicas} replica`}
              {k.executionMode === 'dry_run' && ' (prova)'}
              {' · '}
              <span className="font-mono">{cl || '—'}</span>
              {k.namespace ? ` / ${k.namespace}` : ''}
              {uy.length ? ` · ${uy.length} uygulama` : ''}
              {(k.tenant || k.env) && ` · ${[k.tenant, k.env].filter(Boolean).join('/')}`}
              {uy.length > 0 && (
                <span className="block text-[var(--text-muted)] truncate" title={uy.join(', ')}>
                  {uy.join(', ')}
                </span>
              )}
            </p>
          );
        })()}
        {it.errorMessage && <p className="text-xs text-red-700">{it.errorMessage}</p>}

        {acik && (
          <div className="flex flex-wrap items-center gap-2">
            {duzenlenen === it.id ? (
              <>
                <input
                  value={yeniNumara}
                  onChange={(e) => setYeniNumara(e.target.value)}
                  inputMode="numeric"
                  placeholder="yeni OCO numarası"
                  className="w-44 px-2.5 py-1.5 text-xs rounded-lg border border-[var(--border)] bg-[var(--bg-surface)] text-[var(--text-primary)]"
                />
                <button
                  type="button"
                  className="btn-primary text-xs py-1.5"
                  disabled={busyId === it.id || !yeniNumara.trim()}
                  onClick={() => guncelle(it.id)}
                >
                  Kaydet
                </button>
                <button
                  type="button"
                  className="text-xs text-[var(--text-muted)] underline decoration-dotted"
                  onClick={() => {
                    setDuzenlenen(null);
                    setYeniNumara('');
                  }}
                >
                  vazgeç
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  className="inline-flex items-center gap-1 text-xs text-[var(--accent)] hover:underline"
                  onClick={() => {
                    setDuzenlenen(it.id);
                    setYeniNumara(it.ocoNumber);
                  }}
                >
                  <PencilSquareIcon aria-hidden="true" className="w-3.5 h-3.5" /> OCO numarasını
                  değiştir
                </button>
                <button
                  type="button"
                  className="inline-flex items-center gap-1 text-xs text-red-700 hover:underline disabled:opacity-50"
                  disabled={busyId === it.id}
                  onClick={() => iptal(it.id)}
                >
                  <XCircleIcon aria-hidden="true" className="w-3.5 h-3.5" />
                  {busyId === it.id ? 'İptal ediliyor…' : 'İptal et'}
                </button>
              </>
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <section
      className={gomulu ? 'space-y-3' : 'rounded-xl border border-[var(--border)] p-4 space-y-3'}
    >
      <div className="flex items-center gap-2">
        {!gomulu && (
          <>
            <ClockIcon aria-hidden="true" className="w-4 h-4 text-[var(--text-secondary)]" />
            <p className="text-sm font-semibold text-[var(--text-primary)]">Zamanlanmış işlemler</p>
          </>
        )}
        <span className="text-xs text-[var(--text-muted)]">
          {scope === 'all' ? 'tüm kullanıcılar' : 'siz ve grubunuz'}
        </span>
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-2.5 text-xs text-red-700"
        >
          <span className="flex-1">{error}</span>
          <button
            type="button"
            onClick={() => void load()}
            className="btn-secondary flex-shrink-0 !py-0.5 !px-2 text-xs"
          >
            Tekrar dene
          </button>
        </div>
      )}

      <div className="divide-y divide-[var(--border)]">{bekleyen.map(satirCiz)}</div>
      {bekleyen.length === 0 && !error && (
        <p className="text-xs text-[var(--text-muted)]">
          Bekleyen ya da süren zamanlanmış işlem yok.
        </p>
      )}
      {gecmis.length > 0 && (
        <div className="space-y-1" data-testid="oco-gecmis">
          <button
            type="button"
            aria-expanded={gecmisAcik}
            className="text-xs text-[var(--accent)] hover:underline"
            onClick={() => setGecmisAcik((x) => !x)}
          >
            Geçmiş ({gorunenGecmis.length}
            {gizlenenGecmis > 0 ? ` · ${gizlenenGecmis} kayıt ${GECMIS_GUN} günden eski` : ''}){' '}
            {gecmisAcik ? '▴' : '▾'}
          </button>
          {gecmisAcik && (
            <div className="divide-y divide-[var(--border)]">{gorunenGecmis.map(satirCiz)}</div>
          )}
          {gecmisAcik && gizlenenGecmis > 0 && (
            <button
              type="button"
              className="text-xs text-[var(--text-muted)] underline decoration-dotted"
              onClick={() => setGecmisTumu(true)}
            >
              Tümünü göster
            </button>
          )}
        </div>
      )}
    </section>
  );
};

export default OcoSchedulePanel;
