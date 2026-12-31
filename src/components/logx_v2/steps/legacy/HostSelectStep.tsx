// src/components/logx_v2/steps/legacy/HostSelectStep.tsx — uygulama seçildikten SONRA,
// log taraması başlamadan ÖNCE gelen sunucu seçimi.
//
// NEDEN VAR: bir uygulamanın 30 sunucusu olabiliyor ve keşif bugüne kadar HEPSİNİ
// tarıyordu. Kullanıcı çoğu zaman tek bir sunucunun logunu istiyor; 30 sunucu taramak hem
// dakikalar sürüyor hem de sonuç ekranını (30 × ~300 dosya) kullanılamaz hale getiriyordu.
//
// VARSAYILAN HİÇBİRİ SEÇİLİ DEĞİL: tarama ancak kullanıcı bilinçli seçim yapınca başlar.
//
// Durum bilgisi CANLI SORGULANMAZ — envanterdeki `status` okunur (bkz. legacy.cjs
// listHostsForApp). Durmuş bir sunucuda log aramak yine de mümkündür (eski loglar orada
// durur), bu yüzden seçim ENGELLENMEZ, yalnızca rozetle gösterilir.
//
// ── AYNI SUNUCU İKİ KEZ GELEBİLİR ────────────────────────────────────────────
// Envanter aynı host için hem JBoss 7 hem JBoss 8 satırı döndürebiliyor. Satır kimliği
// eskiden yalnızca host adıydı (`key={h.host}`, `selected: Set<host>`) — iki satır tek
// onay kutusu durumunu paylaşıyor, birini işaretleyince diğeri de işaretleniyordu.
// Kimlik artık `(host, majör)` çifti (bkz. src/utils/jboss.ts).
//
// SUNUCUYA YİNE SADECE HOST ADI GİDER: LogX playbook'u JBoss majörünü hiç almıyor,
// host'un iki kurulumunun log dizinlerini de (`/vhosting`, `/vhosting8`) tarıyor ve bu
// DOĞRU davranış. Yani buradaki ayrıştırma bir ekran doğruluğu meselesidir; seçim
// gönderilirken host adları tekilleştirilir.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { MagnifyingGlassIcon, ServerIcon } from '@heroicons/react/24/outline';
import { logxV2Api, type LegacyHost } from '@/api/logxV2Api';
import {
  hostKey,
  jbossLabel,
  majorOfHost,
  normalizeJbossVersion,
  parseHostKey
} from '@/utils/jboss';
import JbossTag from '@/components/common/JbossTag';
import SureGecmisi from '@/components/logx_v2/shared/SureGecmisi';
import { taramaIsi } from '@/components/logx_v2/shared/sureMetni';
import { acilincaOdakla } from '@/components/common/pencereKlavye';

interface Props {
  app: string;
  busy?: boolean;
  /** `manual` = envanterde OLMAYAN, kullanicinin ELLE yazdigi sunucular.
   *  Sayfa bunu gorup sunucuya `allowManual` bayragini gonderir; bayrak
   *  gonderilmezse sunucu envanter disi her adi 400 ile REDDEDER (anti-TOCTOU
   *  kapisi BILEREK varsayilan-kapali). */
  onSubmit: (hosts: string[], opts: { manual: string[] }) => void;
  /** Daha once elle eklenmis sunucular (geri donuste korunur). */
  initialManual?: string[];
}

// Sunucu tarafindaki `SAFE_MANUAL_HOST_RE`nin AYNISI. Deger AWX'te `--limit`
// argumanina donusuyor; kullanici 400 almadan ONCE ekranda gorsun diye burada da
// denetlenir. SUNUCU YINE DE KENDI KAPISINI UYGULAR — bu yalnizca geri bildirim.
const SAFE_MANUAL_HOST_RE = /^[A-Za-z0-9._-]{1,64}$/;

const STATUS_META: Record<string, { label: string; className: string }> = {
  running: { label: 'ÇALIŞIYOR', className: 'bg-emerald-50 text-emerald-700 border-emerald-100' },
  stopped: { label: 'DURMUŞ', className: 'bg-red-50 text-red-700 border-red-100' }
};

const HostSelectStep: React.FC<Props> = ({ app, busy, onSubmit, initialManual = [] }) => {
  const [hosts, setHosts] = useState<LegacyHost[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  // Aktif hızlı filtreler (ortam veya JBoss sürümü). Boşsa filtre yok.
  const [facet, setFacet] = useState<string | null>(null);
  // ELLE GIRILEN sunucular ve o an yazilmakta olan ad.
  const [manual, setManual] = useState<string[]>(initialManual);
  const [manualInput, setManualInput] = useState('');
  // Ekledikten sonra odak elle giris kutusunda KALIR (eskiden ekran duzen degistirip
  // arama kutusuna `autoFocus` veriyordu; ikinci sunucu adi yanlis kutuya yaziliyordu).
  const manualInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    logxV2Api
      .legacyHosts(app)
      .then((r) => setHosts(r.hosts ?? []))
      .catch((e) => setError(e instanceof Error ? e.message : String(e)));
  }, [app]);

  const envs = useMemo(
    () =>
      [...new Set((hosts || []).map((h) => h.env).filter(Boolean))].sort((a, b) =>
        a.localeCompare(b)
      ),
    [hosts]
  );
  // ÇİPLER MAJÖR BAZINDA. Eskiden ham sürüm string'leri çip oluyordu ("7.3.10",
  // "8.0.7", "8.1.2", "NF" ayrı ayrı) — bir uygulamanın sunucuları birkaç yamaya
  // yayıldığında çip şeridi okunmaz hale geliyor ve "JBoss 8'leri göster" demek
  // imkânsızlaşıyordu.
  const majorFacets = useMemo(() => {
    const found = new Set((hosts || []).map(majorOfHost));
    return [...found]
      .sort((a, b) => {
        if (!a) {
          return 1;
        }
        if (!b) {
          return -1;
        }
        return a.localeCompare(b, undefined, { numeric: true });
      })
      .map((m) => ({ key: `major:${m}`, label: jbossLabel(m) }));
  }, [hosts]);

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (hosts || []).filter((h) => {
      if (facet) {
        if (facet.startsWith('major:')) {
          if (majorOfHost(h) !== facet.slice(6)) {
            return false;
          }
        } else if (h.env !== facet) {
          return false;
        }
      }
      if (!q) {
        return true;
      }
      return `${h.host} ${h.env} ${h.jbossVersion} ${jbossLabel(majorOfHost(h))}`
        .toLowerCase()
        .includes(q);
    });
  }, [hosts, search, facet]);

  function toggle(key: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });
  }

  // "Tümünü seç" GÖRÜNEN listeye uygulanır: arama/filtre varken beklenmedik şekilde
  // gizli sunucuları da seçmek kullanıcıyı şaşırtırdı.
  function toggleAllVisible() {
    const keys = visible.map((h) => hostKey(h.host, majorOfHost(h)));
    const allVisibleSelected = keys.length > 0 && keys.every((k) => selected.has(k));
    setSelected((prev) => {
      const next = new Set(prev);
      for (const k of keys) {
        if (allVisibleSelected) {
          next.delete(k);
        } else {
          next.add(k);
        }
      }
      return next;
    });
  }

  // Sunucuya BENZERSIZ HOST ADI gider (bkz. dosya başı notu) — aynı host'un iki
  // kurulumu da işaretlenmişse tek bir ad gönderilir, playbook ikisini de tarar.
  const selectedHostNames = useMemo(
    () => [...new Set([...selected].map((k) => parseHostKey(k).host))],
    [selected]
  );

  // ELLE GIRIS — turetilmis durum. Hepsi RENDER sirasinda hesaplanir ki geri
  // bildirim kullanici yazarken ANINDA guncellensin (bir `useEffect` gecikmesi,
  // "yazdim ama bir sey olmadi" hissi verirdi).
  //
  // COKLU EKLEME (2026-10-02): kutu bir LISTE kabul eder — virgul, bosluk ya da
  // noktali virgulle ayrilmis ("ORCJAP07, ORCJAP08"). Eskiden tek ad kabul ediyordu;
  // yapistirilan liste "Gecersiz karakter" ile reddediliyor ve kullanici sunuculari
  // TEK TEK girmek zorunda kaliyordu.
  const manualTyped = manualInput.trim().toUpperCase();
  const manualTokens = [...new Set(manualTyped.split(/[\s,;]+/).filter(Boolean))];
  const manualBad = manualTokens.filter((t) => !SAFE_MANUAL_HOST_RE.test(t) || t.length < 2);
  const manualFormatBad = manualBad.length > 0;
  const inventoryNames = new Set((hosts || []).map((h) => h.host.toUpperCase()));
  const manualInInventory = manualTokens.filter((t) => inventoryNames.has(t));
  const manualAlreadyAdded = manualTokens.filter((t) => manual.includes(t));
  const manualNew = manualTokens.filter(
    (t) => !manualBad.includes(t) && !inventoryNames.has(t) && !manual.includes(t)
  );
  const manualCanAdd = manualNew.length > 0 && !manualFormatBad;

  function addManual() {
    if (!manualCanAdd) {
      return;
    }
    setManual((prev) => [...prev, ...manualNew]);
    setManualInput('');
    manualInputRef.current?.focus();
  }

  // GONDERILECEK TOPLAM: listeden isaretlenen + elle eklenen. Dugme ESKIDEN yalnizca
  // listeden isaretlenenleri sayiyordu; envanterde sunucusu olmayan (elle girilen)
  // bir uygulamada dugme HICBIR ZAMAN acilmiyordu — akis burada kilitleniyordu.
  const toplam = selectedHostNames.length + manual.length;

  // Elle giris blogu TEK duzende her zaman cizilir (envanter dolu da bos da).
  // ── LISTEDE OLMAYAN SUNUCU ────────────────────────────────────────────
  // Sunucu SADECE envanter listesinden secilebiliyordu; envantere henuz
  // girmemis bir sunucu icin kullanicinin hicbir yolu yoktu.
  //
  // DORT SART BIRDEN KARSILANIR:
  // KONTROLLU  — sunucu tarafi kapisi varsayilan KAPALI; bu blok yalnizca
  // `allowManual` bayragini tetikler, kapiyi kaldirmaz.
  // ONGORULUR  — ne gonderilecegi (BUYUK HARF hali) yazmadan once gorunur.
  // ANLASILIR  — envanterde olmamanin ne demek oldugu acikca yazar.
  // GERI BILDIRIM — bicim hatasi ANINDA soylenir; kullanici 400 beklemez.
  const manualEntryBlock = (
    <div className="rounded-xl border border-dashed border-[var(--border-strong)] p-3 space-y-2">
      <p className="text-xs font-medium text-[var(--text-secondary)]">
        Sunucu listede yok mu? Elle ekleyin
      </p>
      {/* NE OLACAGINI SOYLE. Kullanici elle yazdigi sunucunun envantere KAYDEDILDIGINI
          sanabilir — hicbir yerde aksi yazmiyordu. Portal envanter tablosuna
          (MWAppsInventory, kurumsal DB) YAZMAZ; oraya duzenli tarama yazar. */}
      <p className="text-xs text-[var(--text-muted)]">
        Bu değer <strong>envantere kaydedilmez</strong>. Envanter düzenli taramayla güncellenir;
        sunucu eklendiğinde listede kendiliğinden görünür.
      </p>
      <div className="flex gap-2">
        <input
          ref={manualInputRef}
          value={manualInput}
          onChange={(e) => setManualInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && manualCanAdd) {
              e.preventDefault();
              addManual();
            }
          }}
          placeholder="ör. ORCJAP07, ORCJAP08"
          aria-label="Sunucu adını elle girin"
          disabled={busy}
          className="pf-input flex-1 text-sm font-mono"
        />
        <button
          type="button"
          onClick={addManual}
          disabled={busy || !manualCanAdd}
          className="btn-secondary text-sm"
        >
          {manualNew.length > 1 ? `${manualNew.length} sunucu ekle` : 'Ekle'}
        </button>
      </div>
      <p className="text-[11px] text-[var(--text-muted)]">
        Birden fazla sunucuyu virgül ya da boşlukla ayırarak tek seferde ekleyebilirsiniz; Enter da
        ekler.
      </p>

      {/* CANLI GERI BILDIRIM — yazarken. Once HATA, sonra BILGI. */}
      {manualTyped && manualFormatBad && (
        <p className="text-xs text-[var(--status-danger)]">
          Geçersiz karakter: <span className="font-mono">{manualBad.join(', ')}</span>. Yalnızca
          harf, rakam, nokta, tire ve alt çizgi (en az 2 karakter) — bu değer sunucuda da
          reddedilir.
        </p>
      )}
      {manualTyped && !manualFormatBad && manualInInventory.length > 0 && (
        <p className="text-xs text-[var(--text-muted)]">
          <span className="font-mono">{manualInInventory.join(', ')}</span> zaten listede —
          yukarıdan işaretleyin, elle eklemeye gerek yok.
        </p>
      )}
      {manualTyped && !manualFormatBad && manualAlreadyAdded.length > 0 && (
        <p className="text-xs text-[var(--text-muted)]">
          <span className="font-mono">{manualAlreadyAdded.join(', ')}</span> zaten eklendi.
        </p>
      )}
      {manualTyped && !manualFormatBad && manualNew.length > 0 && (
        <p className="text-xs text-[var(--text-muted)]">
          <span className="font-mono font-semibold text-[var(--text-primary)]">
            {manualNew.join(', ')}
          </span>{' '}
          olarak eklenecek. Bu ad(lar) <strong>{app}</strong> için envanterde yok; ortamı da
          bilinmiyor. Sunucu gerçekten yoksa tarama o ad için sonuç döndürmez.
        </p>
      )}

      {manual.length > 0 && (
        <div className="flex flex-wrap gap-1.5 pt-1">
          {manual.map((h) => (
            <span
              key={h}
              className="inline-flex items-center gap-1 rounded-lg border border-[var(--status-warning)] bg-[var(--status-warning-bg)] px-2 py-0.5 text-xs"
            >
              <span className="font-mono">{h}</span>
              <span className="text-[10px] text-[var(--text-muted)]">envanterde yok</span>
              <button
                type="button"
                onClick={() => setManual((prev) => prev.filter((x) => x !== h))}
                disabled={busy}
                aria-label={`${h} kaldır`}
                className="text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              >
                ✕
              </button>
            </span>
          ))}
        </div>
      )}
    </div>
  );

  if (!hosts && !error) {
    return (
      <div className="py-8 text-center text-sm text-[var(--text-muted)]">Sunucular yükleniyor…</div>
    );
  }

  const envanterVar = (hosts || []).length > 0;
  const allVisibleSelected =
    visible.length > 0 && visible.every((h) => selected.has(hostKey(h.host, majorOfHost(h))));

  // TEK DUZEN (2026-10-02). Eskiden uc ayri ekran vardi (hata / envanter bos / liste) ve
  // envanter bos ekranindan ilk "Ekle"de liste ekranina GECILIYORDU: bilesen yeniden
  // cizildigi icin odak kayboluyor, tarama dugmesi ise hic gorunmuyordu. Artik ayni
  // ekran; envanter listesi yalnizca envanterde sunucu VARSA cizilir, elle giris ve
  // tarama dugmesi HER ZAMAN oradadir. Liste OKUNAMASA bile (503/403) kullanici elle
  // ekleyip devam edebilir.
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <p className="text-sm text-[var(--text-secondary)]">Hangi sunucularda log aranacak?</p>
        <span className="text-xs text-[var(--text-muted)]" data-testid="logx-host-sayac">
          {toplam} seçili{envanterVar ? ` · envanterde ${(hosts || []).length}` : ''}
        </span>
      </div>

      {error && (
        <div className="bg-red-50 border border-red-100 rounded-xl p-3 text-sm text-red-700">
          <p>Sunucu listesi okunamadı: {error}</p>
          <p>Sunucu adlarını biliyorsanız aşağıdan elle ekleyip devam edebilirsiniz.</p>
        </div>
      )}

      {!error && !envanterVar && (
        <div className="bg-amber-50 border border-amber-100 rounded-xl p-3 text-sm text-amber-800">
          <span className="font-mono">{app}</span> için envanterde sunucu yok. Sunucu adlarını
          aşağıya yazıp <strong>Ekle</strong>&apos;ye basın, sonra <strong>Tara</strong>.
        </div>
      )}

      {envanterVar && (
        <>
          <div className="relative">
            <MagnifyingGlassIcon className="w-4 h-4 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              // Adim kullanici secimiyle acilir: odak arama kutusuna; sayfa ilk yuklenirken tasinmaz (autoFocus degil; bkz. pencereKlavye).
              ref={acilincaOdakla}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Sunucu ara… (ör. ORCJAP01)"
              className="w-full pl-9 pr-3 py-2.5 text-sm border border-[var(--border)] rounded-xl outline-none focus:border-[var(--accent)] focus:ring-1 focus:ring-[var(--accent)] transition font-mono"
            />
          </div>

          <div className="flex flex-wrap gap-1.5">
            <button
              onClick={toggleAllVisible}
              disabled={busy || visible.length === 0}
              className="px-3 py-1 text-xs rounded-full border border-[var(--border)] text-[var(--text-secondary)] hover:border-[var(--accent)] transition-colors disabled:opacity-50"
            >
              {allVisibleSelected
                ? 'Görünenlerin seçimini kaldır'
                : `Görünenleri seç (${visible.length})`}
            </button>
            {[...envs.map((e) => ({ key: e, label: e })), ...majorFacets].map((f) => (
              <button
                key={f.key}
                onClick={() => setFacet((cur) => (cur === f.key ? null : f.key))}
                className={`px-3 py-1 text-xs rounded-full border transition-colors ${
                  facet === f.key
                    ? 'bg-[var(--accent)] text-white border-[var(--accent)]'
                    : 'border-[var(--border)] text-[var(--text-secondary)] hover:border-[var(--text-muted)]'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          <div className="max-h-72 overflow-y-auto border border-[var(--border)] rounded-xl divide-y divide-[var(--border)]">
            {visible.length === 0 ? (
              <p className="text-sm text-[var(--text-muted)] text-center py-6">
                Eşleşen sunucu yok.
              </p>
            ) : (
              visible.map((h) => {
                const meta = STATUS_META[h.status];
                const major = majorOfHost(h);
                const key = hostKey(h.host, major);
                return (
                  <label
                    key={key}
                    className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 hover:bg-[var(--bg-elevated)] transition-colors cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={selected.has(key)}
                      onChange={() => toggle(key)}
                      className="rounded"
                    />
                    <ServerIcon
                      aria-hidden="true"
                      className="w-4 h-4 text-[var(--text-muted)] flex-shrink-0"
                    />
                    <span
                      className="text-sm font-mono text-[var(--text-primary)] flex-1 min-w-[12rem] truncate"
                      title={h.host}
                    >
                      {h.host}
                    </span>
                    {h.env && <span className="text-xs text-[var(--text-muted)]">{h.env}</span>}
                    <JbossTag major={major} version={normalizeJbossVersion(h.jbossVersion)} />
                    {meta ? (
                      <span
                        className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${meta.className}`}
                      >
                        {meta.label}
                      </span>
                    ) : (
                      <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full border bg-[var(--bg-elevated)] text-[var(--text-muted)] border-[var(--border)]">
                        BİLİNMİYOR
                      </span>
                    )}
                  </label>
                );
              })
            )}
          </div>
        </>
      )}

      {manualEntryBlock}

      <p className="text-xs text-[var(--text-muted)]">
        Yalnızca seçtiğiniz sunucular taranır — az sunucu, hızlı sonuç ve daha kısa liste.
        {/* Aynı host'un iki JBoss kurulumu da işaretlendiğinde sayıların neden
            farklı olduğunu SÖYLE — sessiz bir tekilleştirme kullanıcıya "iki
            seçtim ama biri gitti" hissi verirdi. */}
        {selectedHostNames.length !== selected.size && (
          <>
            {' '}
            Aynı sunucunun iki JBoss kurulumunu da seçtiniz; sunucu bir kez taranır ve log
            dizinlerinin ikisine de bakılır.
          </>
        )}
      </p>

      <button
        onClick={() => onSubmit([...selectedHostNames, ...manual], { manual })}
        disabled={busy || toplam === 0}
        className="btn-primary w-full"
      >
        {busy ? 'Başlatılıyor…' : `Seçilenleri Tara (${toplam})`}
      </button>
      {/* KAPALI DUGMENIN SEBEBI soylenir — sessizce kapali bir dugme "bozuk" gorunur. */}
      {!busy && toplam === 0 && (
        <p className="text-xs text-[var(--text-muted)] text-center" data-testid="logx-tara-sebep">
          {envanterVar
            ? 'Taramak için listeden en az bir sunucu işaretleyin ya da elle ekleyin.'
            : 'Taramak için en az bir sunucu adı ekleyin.'}
        </p>
      )}
      {/* Düğmenin ALTINDA: seçim değiştikçe düğme yerinden oynamasın. */}
      <SureGecmisi tur="tarama" is={taramaIsi(app, [...selectedHostNames, ...manual])} />
    </div>
  );
};

export default HostSelectStep;
