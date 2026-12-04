// src/components/nginx_console/SpaPaketKurulum.tsx — Nginx Hub › SPA Uygulamaları › Nginx filoları › Intranet:
// "PROD paket kurulumu ve eşitleme" (yalnız Admin) ve Eşitle düğmesi (EsitleDugmesi).
//
// TAŞINDI (2026-12-04): Nginx ARK SPA › Intranet SPA sayfası silindi; akış ve davranış aynı (eski
// IntranetPaketKurulum.tsx). Adaylar SPA Envanter Özeti'nden (sunucu: spa-paket-kurulum.cjs); kurulum durumu
// Nginx Hub dökümünden gelir (eskiden gece dizin taraması).
//
// Kullanici (2026-11-23): "Intranet SPA'lerimdeki eksik paketlerin Nginx'lere gelmesinde maalesef yeterince
// hizli degiliz. o yuzden gecisleri beklemeden paketleri Artifactory'den sunucuya cekmek istiyorum."
// Kararlar: yalniz PROD intranet sunuculari, yalniz kurulum durumu 'yok' olan satirlar; surum OCP'de kosan
// imaj etiketi (Portal'in saatlik taramasi; 3 saatten eskiyse engel); application.json uygulamanin
// route'undaki /config'ten (bastionsuz, 2026-11-23 karar "A"); kapi Portal'da ACIK PROD ONAYI (onay
// kutusuna birebir "PROD" yazilir, Smart yok).
//
// AKIS: once PLAN (sunucuya hicbir sey yazilmaz; betikler, hedefin boslugu, paketin erisilebilirligi ve
// /config'in JSON nesnesi oldugu denetlenir),
// plan bitip en az bir PLAN_OK varsa UYGULA; uygulama plan {serverId, jobId} ile gider, yalniz PLAN_OK
// sunucusu olan kalemler secilir. Sunucu adaylari her istekte yeniden hesaplar (istemci verisine guvenmez),
// plani dogrular (ayni kullanici, en cok 2 saat, surum degismemis) ve yalniz PLAN_OK sunuculara kurar. Kurulum
// durumu Nginx Hub dokumunden gelir: kurulan paket sonraki dokumde kurulu gorunur.
//
// ESITLEME (2026-12-04, kullanici karari Q1 / I29 / I58): ikinci aday turu 'esitle' — kurulu ama Nginx surumu
// OpenShift'teki surumden (ya da filoda sunucular arasinda) farkli uygulama. Dogru surum OpenShift (sunucu okur;
// bayat ya da PROD cluster'lari farkliysa engel). Filo secilir (Intranet / Glomo / Non-Glomo); hedef = secilen
// filolarda surumu farkli ya da uygulamasi olmayan sunucular. Ayni plan -> 'PROD' onayi -> uygula akisi; adim duserse
// sunucu onceki surume doner (GERI_ALINDI). Internet filolari icin AWX sablonundaki izinli sunucu listesi
// (spi_allowed_hosts) sahada guncellenmeli: guncellenmezse plan girdi kapisinda durur (ekran soyler).
// Esitle dugmesi (EsitleDugmesi): Nginx filolari satirinda ve Uygulamalar satir acilimindan; akisi hedef uygulama ve
// filo on-secili bir pencerede acar.
//
// YALNIZ Admin: uclar Admin'e acik, bolum ve dugme de yalniz Admin'e cizilir (digerine hicbir sey).
import { memo, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowPathIcon } from '@heroicons/react/24/outline';
import {
  nginxConsoleApi,
  type PaketAday,
  type PaketAdaylarYanit,
  type PaketFilo,
  type PaketFiloId,
  type PaketIsYanit,
  type PaketKalem,
  type PaketOlculemeyen,
  type PaketSecim,
  type PaketSonDeneme,
  type PaketSonuc,
  type PaketSonucKalem,
  type PaketUyari,
  type SpaOzetSatir
} from '@/api/nginxConsoleApi';
import { AuthContext } from '@/contexts/AuthContext';
import { Pill, type Tone } from '@/components/denetim/ui';
import { Modal } from '@/components/common/Modal';
import { fmtDateTime, fmtRelative } from '@/utils/datetime';
import { useAsyncEffect } from '@/hooks/useAsyncEffect';
import { FILO_ADI } from './spaEnvanterOzetSaf';
import {
  esitleFilolari,
  hedefAdaylari,
  internetFilosuVar,
  mevcutSurumler,
  onSecim,
  secilebilirFilolar,
  secimAnahtari,
  secimHedefleri,
  sunucuGecisi,
  turOf,
  type EsitleHedefi
} from './spaPaketKurulumSaf';

/** Is basina en cok kalem (sunucu KALEM_TAVAN ile ayni). */
export const PAKET_EN_COK = 50;
/** Is durumu yoklama araligi. */
export const PAKET_YOKLAMA_MS = 5000;
/** Uygulamak icin yazilacak metin (birebir, buyuk harf). */
export const PAKET_ONAY_METNI = 'PROD';

const hataMetni = (r: { error?: string; message?: string }, varsayilan: string) =>
  r.error || r.message || varsayilan;

const DURUM_TON: Record<string, Tone> = {
  PLAN_OK: 'success',
  OK: 'success',
  SKIP: 'neutral',
  FAIL: 'danger',
  GERI_ALINDI: 'warning'
};
const durumTonu = (s: string): Tone => DURUM_TON[s] ?? 'warning';
const MOD_METNI: Record<string, string> = { plan: 'plan', apply: 'uygulama' };
/** Sunucunun HOST_TAVAN'ı: eşitleme işinde uygulama başına en çok sunucu. */
const HOST_EN_COK = 8;

/** Seçim: uygulama başına tek kayıt (kur ya da esitle + filolar). */
type Secim = Map<string, PaketSecim>;
const esitleMi = (s: PaketSecim | undefined) => s?.tur === 'esitle';

interface Takip {
  serverId: number | string;
  jobId: number | string;
  mod: 'plan' | 'apply';
  secim: PaketSecim[];
  items: PaketKalem[];
}

function Zaman({ v }: Readonly<{ v: string | null | undefined }>) {
  if (!v) {
    return <span style={{ color: 'var(--text-muted)' }}>—</span>;
  }
  return <span title={fmtDateTime(v)}>{fmtRelative(v)}</span>;
}

function UyariHaplari({ uyarilar }: Readonly<{ uyarilar: PaketUyari[] }>) {
  if (uyarilar.length === 0) {
    return <span style={{ color: 'var(--text-muted)' }}>—</span>;
  }
  return (
    <div className="flex flex-wrap gap-1">
      {uyarilar.map((u, i) => (
        <Pill key={`${u.kod}-${i}`} tone={u.engel ? 'danger' : 'neutral'} title={u.kod}>
          {u.metin}
        </Pill>
      ))}
    </div>
  );
}

function SonDenemeHucre({ d }: Readonly<{ d: PaketSonDeneme | null }>) {
  if (!d) {
    return <span style={{ color: 'var(--text-muted)' }}>—</span>;
  }
  return (
    <div className="space-y-0.5">
      <div>
        <Zaman v={d.zaman} /> · {MOD_METNI[d.mod] ?? d.mod}
        <span style={{ color: 'var(--text-muted)' }}>
          {' '}
          · #{d.jobId} · {d.kullanici}
        </span>
      </div>
      <div className="flex flex-wrap gap-1">
        {d.sunucular.map((s) => (
          <Pill key={s.host} tone={durumTonu(s.status)} title={s.message}>
            {s.host}: {s.status}
          </Pill>
        ))}
      </div>
    </div>
  );
}

function HedefHucre({ a }: Readonly<{ a: PaketAday }>) {
  return (
    <div>
      <div>{a.hedefler.length > 0 ? a.hedefler.join(', ') : '—'}</div>
      {a.taranmayan.length > 0 && (
        <div className="text-[10px]" style={{ color: 'var(--status-warning-text)' }}>
          ölçülemedi: {a.taranmayan.join(', ')}
        </div>
      )}
    </div>
  );
}

// memo: secimde yalniz durumu degisen satir yeniden cizilir. Tablo 50+ satirken her tik tum satirlari
// yeniden ciziyordu (PK3 tam suit yukunde 5 sn'yi asti). Prop'lar sabit: `a` durumdan, `degistir` useCallback.
const AdaySatiri = memo(function AdaySatiri({
  a,
  secili,
  secilebilir,
  degistir
}: {
  a: PaketAday;
  secili: boolean;
  secilebilir: boolean;
  degistir: (a: PaketAday) => void;
}) {
  return (
    <tr className="border-t align-top" style={{ borderColor: 'var(--border-subtle)' }}>
      <td className="px-2 py-1.5">
        <input
          type="checkbox"
          aria-label={`${a.application} (${a.namespace}) seç`}
          checked={secili}
          disabled={!secilebilir}
          onChange={() => degistir(a)}
        />
      </td>
      <td className="px-2 py-1.5">
        <div className="font-semibold">{a.application}</div>
        <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
          {a.namespace}
        </div>
      </td>
      <td className="px-2 py-1.5 font-mono" title={a.imaj ?? undefined}>
        {a.surum ?? '—'}
      </td>
      <td className="px-2 py-1.5" title={a.clusters.join(', ')}>
        {a.cluster ?? '—'}
      </td>
      <td className="px-2 py-1.5">
        <Zaman v={a.alinma} />
      </td>
      <td className="px-2 py-1.5">
        <HedefHucre a={a} />
      </td>
      <td className="px-2 py-1.5">
        <UyariHaplari uyarilar={a.uyarilar} />
      </td>
      <td className="px-2 py-1.5">
        <SonDenemeHucre d={a.sonDeneme} />
      </td>
    </tr>
  );
});

/** Seçili kaydın türü bu adayın türüyse seçili sayılır (aynı uygulama iki türde de aday olabilir). */
const seciliMi = (a: PaketAday, s: Secim) => {
  const x = s.get(secimAnahtari(a));
  return !!x && (x.tur ?? 'kur') === turOf(a);
};

function AdayTablosu({
  adaylar,
  secim,
  kilitli,
  degistir
}: Readonly<{
  adaylar: PaketAday[];
  secim: Secim;
  kilitli: boolean;
  degistir: (a: PaketAday) => void;
}>) {
  const dolu = secim.size >= PAKET_EN_COK;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-[11px]">
        <thead>
          <tr style={{ color: 'var(--text-muted)' }}>
            <th className="px-2 py-1 text-left font-semibold">
              <span className="sr-only">Seçim</span>
            </th>
            <th className="px-2 py-1 text-left font-semibold">Uygulama</th>
            <th className="px-2 py-1 text-left font-semibold">PROD sürümü</th>
            <th className="px-2 py-1 text-left font-semibold">OCP cluster</th>
            <th className="px-2 py-1 text-left font-semibold">Okuma</th>
            <th className="px-2 py-1 text-left font-semibold">Hedef sunucular</th>
            <th className="px-2 py-1 text-left font-semibold">Uyarılar</th>
            <th className="px-2 py-1 text-left font-semibold">Son deneme</th>
          </tr>
        </thead>
        <tbody>
          {adaylar.map((a) => {
            const secili = seciliMi(a, secim);
            const secilebilir = a.kurulabilir && !kilitli && (secili || !dolu);
            return (
              <AdaySatiri
                key={secimAnahtari(a)}
                a={a}
                secili={secili}
                secilebilir={secilebilir}
                degistir={degistir}
              />
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

// ── Eşitleme adayları ──────────────────────────────────────────────────────────

/** Filo kutusu + sunucu başına mevcut → hedef sürüm; eşitlenmeyen sunucular soluk, filo uyarıları altta. */
function FiloKutusu({
  a,
  f,
  secili,
  kilitli,
  filoDegistir
}: Readonly<{
  a: PaketAday;
  f: PaketFilo;
  secili: boolean;
  kilitli: boolean;
  filoDegistir: (a: PaketAday, id: PaketFiloId) => void;
}>) {
  const hedef = new Set(f.hedefler);
  return (
    <div className="space-y-0.5" data-testid={`esitle-filo-${f.id}`}>
      <label className="flex items-center gap-1 font-semibold">
        <input
          type="checkbox"
          aria-label={`${a.application} ${FILO_ADI[f.id]} filosu`}
          checked={secili}
          disabled={!f.kurulabilir || kilitli}
          onChange={() => filoDegistir(a, f.id)}
        />
        {FILO_ADI[f.id]}
        {f.beklenen && (
          <span className="font-normal" style={{ color: 'var(--text-muted)' }}>
            (beklenen filo)
          </span>
        )}
      </label>
      <ul className="pl-5 font-mono">
        {f.sunucular.map((s) => (
          <li
            key={s.host}
            style={{ color: hedef.has(s.host) ? 'var(--text-primary)' : 'var(--text-muted)' }}
          >
            {s.host}: {sunucuGecisi(s, a.surum, f.id)}
          </li>
        ))}
      </ul>
      {f.uyarilar.length > 0 && <UyariHaplari uyarilar={f.uyarilar} />}
    </div>
  );
}

function HedefSayisi({ sayi }: Readonly<{ sayi: number }>) {
  const fazla = sayi > HOST_EN_COK;
  return (
    <div
      className="text-[10px] mt-1"
      data-testid="esitle-hedef-sayisi"
      style={{ color: fazla ? 'var(--status-danger-text)' : 'var(--text-secondary)' }}
    >
      {sayi} sunucu eşitlenecek
      {fazla && ` · iş başına en çok ${HOST_EN_COK}: filo azaltın`}
    </div>
  );
}

const EsitleSatiri = memo(function EsitleSatiri({
  a,
  secim,
  kilitli,
  dolu,
  degistir,
  filoDegistir
}: {
  a: PaketAday;
  secim: PaketSecim | undefined;
  kilitli: boolean;
  dolu: boolean;
  degistir: (a: PaketAday) => void;
  filoDegistir: (a: PaketAday, id: PaketFiloId) => void;
}) {
  const secili = esitleMi(secim);
  const filolar = a.filolar ?? [];
  const seciliFilolar = secili ? (secim?.filolar ?? []) : [];
  const mevcut = mevcutSurumler(filolar);
  const kapali = kilitli || (!secili && dolu);
  return (
    <tr className="border-t align-top" style={{ borderColor: 'var(--border-subtle)' }}>
      <td className="px-2 py-1.5">
        <input
          type="checkbox"
          aria-label={`${a.application} (${a.namespace}) eşitle seç`}
          checked={secili}
          disabled={!a.kurulabilir || kapali}
          onChange={() => degistir(a)}
        />
      </td>
      <td className="px-2 py-1.5">
        <div className="font-semibold">{a.application}</div>
        <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
          {a.namespace}
        </div>
      </td>
      <td className="px-2 py-1.5 font-mono" title={a.imaj ?? undefined}>
        <span data-testid="esitle-gecis">
          {mevcut.length ? mevcut.join(', ') : '—'} → {a.surum ?? '?'}
        </span>
        <div className="font-sans text-[10px]" style={{ color: 'var(--text-muted)' }}>
          OpenShift: {a.cluster ?? '—'} · <Zaman v={a.alinma} />
        </div>
      </td>
      <td className="px-2 py-1.5">
        <div className="space-y-1.5">
          {filolar.map((f) => (
            <FiloKutusu
              key={f.id}
              a={a}
              f={f}
              secili={seciliFilolar.includes(f.id)}
              kilitli={kapali}
              filoDegistir={filoDegistir}
            />
          ))}
        </div>
        {secili && <HedefSayisi sayi={secimHedefleri(a, seciliFilolar).length} />}
      </td>
      <td className="px-2 py-1.5">
        <UyariHaplari uyarilar={a.uyarilar} />
      </td>
      <td className="px-2 py-1.5">
        <SonDenemeHucre d={a.sonDeneme} />
      </td>
    </tr>
  );
});

function EsitleTablosu({
  adaylar,
  secim,
  kilitli,
  degistir,
  filoDegistir
}: Readonly<{
  adaylar: PaketAday[];
  secim: Secim;
  kilitli: boolean;
  degistir: (a: PaketAday) => void;
  filoDegistir: (a: PaketAday, id: PaketFiloId) => void;
}>) {
  const dolu = secim.size >= PAKET_EN_COK;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-[11px]" aria-label="Eşitleme adayları">
        <thead>
          <tr style={{ color: 'var(--text-muted)' }}>
            <th className="px-2 py-1 text-left font-semibold">
              <span className="sr-only">Seçim</span>
            </th>
            <th className="px-2 py-1 text-left font-semibold">Uygulama</th>
            <th className="px-2 py-1 text-left font-semibold">Nginx sürümü → OpenShift sürümü</th>
            <th className="px-2 py-1 text-left font-semibold">Filo ve sunucular</th>
            <th className="px-2 py-1 text-left font-semibold">Uyarılar</th>
            <th className="px-2 py-1 text-left font-semibold">Son deneme</th>
          </tr>
        </thead>
        <tbody>
          {adaylar.map((a) => {
            const s = secim.get(secimAnahtari(a));
            return (
              <EsitleSatiri
                key={secimAnahtari(a)}
                a={a}
                secim={esitleMi(s) ? s : undefined}
                kilitli={kilitli}
                dolu={dolu}
                degistir={degistir}
                filoDegistir={filoDegistir}
              />
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

// ── Sonuç ve onay ──────────────────────────────────────────────────────────────

function SonucKalemi({ k }: Readonly<{ k: PaketSonucKalem }>) {
  return (
    <>
      <tr className="border-t" style={{ borderColor: 'var(--border-subtle)' }}>
        <td className="px-2 py-1 font-semibold" colSpan={4}>
          {k.application}{' '}
          <span className="font-normal" style={{ color: 'var(--text-muted)' }}>
            {k.namespace} · {k.op === 'upgrade' && 'eşitleme · '}
            {k.version}
          </span>
        </td>
      </tr>
      {k.hosts.map((h) => (
        <tr key={h.host}>
          <td className="px-2 py-0.5 pl-4">{h.host}</td>
          <td className="px-2 py-0.5">
            <Pill tone={durumTonu(h.status)}>{h.status}</Pill>
          </td>
          <td className="px-2 py-0.5 font-mono">{h.step}</td>
          <td className="px-2 py-0.5">{h.message}</td>
        </tr>
      ))}
    </>
  );
}

function SonucTablosu({ sonuc }: Readonly<{ sonuc: PaketSonuc }>) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-[11px]" aria-label="Kurulum sonucu">
        <thead>
          <tr style={{ color: 'var(--text-muted)' }}>
            <th className="px-2 py-1 text-left font-semibold">Sunucu</th>
            <th className="px-2 py-1 text-left font-semibold">Sonuç</th>
            <th className="px-2 py-1 text-left font-semibold">Adım</th>
            <th className="px-2 py-1 text-left font-semibold">Mesaj</th>
          </tr>
        </thead>
        <tbody>
          {sonuc.items.map((k) => (
            <SonucKalemi key={k.id} k={k} />
          ))}
        </tbody>
      </table>
    </div>
  );
}

function planOkSunuculari(sonuc: PaketSonuc | undefined, id: string): string[] {
  const k = sonuc?.items.find((x) => x.id === id);
  return k ? k.hosts.filter((h) => h.status === 'PLAN_OK').map((h) => h.host) : [];
}

/** Planin uygulanacak kalemleri: PLAN_OK sunucusu olanlar (sunucu da yalniz bunlari kurar). */
function uygulanacaklar(
  kalemler: PaketKalem[],
  plan: PaketSonuc | undefined
): { kalem: PaketKalem; sunucular: string[] }[] {
  return kalemler
    .map((kalem) => ({ kalem, sunucular: planOkSunuculari(plan, kalem.id) }))
    .filter((x) => x.sunucular.length > 0);
}

function OnayPenceresi({
  acik,
  kalemler,
  plan,
  kapat,
  onayla
}: Readonly<{
  acik: boolean;
  kalemler: PaketKalem[];
  plan: PaketSonuc | undefined;
  kapat: () => void;
  onayla: () => void;
}>) {
  // Pencere her acilista yeniden kurulur (cagiran yalniz acikken cizer): metin bos baslar.
  const [metin, setMetin] = useState('');
  const gecerli = metin === PAKET_ONAY_METNI;
  const kurulacak = uygulanacaklar(kalemler, plan);
  const ids = new Set(kurulacak.map((x) => x.kalem.id));
  const disarida = kalemler.filter((k) => !ids.has(k.id));
  const esitlemeVar = kurulacak.some((x) => x.kalem.op === 'upgrade');
  return (
    <Modal
      open={acik}
      onClose={kapat}
      title="PROD paket kurulumu"
      size="lg"
      dismissOnBackdrop={false}
      footer={
        <>
          <button type="button" className="btn-danger" disabled={!gecerli} onClick={onayla}>
            Onayla ve kur
          </button>
          <button type="button" className="btn-secondary" onClick={kapat}>
            İptal
          </button>
        </>
      }
    >
      <div className="space-y-2 text-[12px]">
        <p>Aşağıdaki paketler PROD Nginx sunucularına kurulacak:</p>
        <ul className="list-disc pl-5 space-y-0.5" aria-label="Kurulacaklar">
          {kurulacak.map(({ kalem: k, sunucular }) => (
            <li key={k.id}>
              <b>{k.application}</b> ({k.namespace}) ·{' '}
              {k.op === 'upgrade' && <span data-testid="onay-esitle">eşitle · </span>}
              <span className="font-mono">{k.version}</span> → {sunucular.join(', ')}
            </li>
          ))}
        </ul>
        {disarida.length > 0 && (
          <p aria-label="Kurulmayacaklar" style={{ color: 'var(--text-secondary)' }}>
            Planda PLAN_OK sunucusu olmadığı için gönderilmez:{' '}
            {disarida.map((k) => k.application).join(', ')}
          </p>
        )}
        {esitlemeVar && (
          <p style={{ color: 'var(--text-secondary)' }}>
            Eşitlemede bir adım düşerse sunucu önceki sürüme döner (nginx_rollback); uygulama
            silinmez.
          </p>
        )}
        <p style={{ color: 'var(--text-secondary)' }}>
          Yalnız planda PLAN_OK olan sunucular kurulur. Sürüm plandan sonra değiştiyse ya da plan 2
          saatten eskiyse sunucu uygulamayı reddeder; yeniden planlayın.
        </p>
        <label className="block">
          <span>
            Onaylamak için <b>{PAKET_ONAY_METNI}</b> yazın
          </span>
          <input
            type="text"
            aria-label="Onay metni"
            className="mt-1 block w-40 px-2 py-1 border rounded"
            style={{ borderColor: 'var(--border)' }}
            value={metin}
            onChange={(e) => setMetin(e.target.value)}
            autoComplete="off"
          />
        </label>
      </div>
    </Modal>
  );
}

/** Is durumunu yoklar: hemen bir kez, bitene kadar PAKET_YOKLAMA_MS'de bir. */
function useIsTakibi(takip: Takip | null, bitince: (r: PaketIsYanit, t: Takip) => void) {
  // Yanit hangi isin oldugunu tasir: yeni is baslayinca eski yanit gosterilmez (effect'te sifirlama yok).
  const [kayit, setKayit] = useState<{ takip: Takip; r: PaketIsYanit } | null>(null);
  useEffect(() => {
    if (!takip) {
      return undefined;
    }
    let iptal = false;
    let zaman: ReturnType<typeof setTimeout> | undefined;
    const sor = async () => {
      const r: PaketIsYanit = await nginxConsoleApi
        .paketIs(takip.serverId, takip.jobId)
        .catch(() => ({ ok: false, message: 'İş durumu alınamadı.' }));
      if (iptal) {
        return;
      }
      setKayit({ takip, r });
      if (r.ok && !r.finished) {
        zaman = setTimeout(sor, PAKET_YOKLAMA_MS);
      } else if (r.ok) {
        bitince(r, takip);
      }
    };
    void sor();
    return () => {
      iptal = true;
      clearTimeout(zaman);
    };
  }, [takip, bitince]);
  return kayit && kayit.takip === takip ? kayit.r : null;
}

function IsDurumu({ takip, durum }: Readonly<{ takip: Takip; durum: PaketIsYanit | null }>) {
  const bitti = !!durum?.finished;
  let metin = 'durum soruluyor…';
  if (durum?.ok) {
    metin = bitti ? `bitti (${durum.status ?? '—'})` : (durum.status ?? 'sürüyor');
  }
  return (
    <div className="space-y-2">
      <div className="text-[12px]" role="status">
        İş #{takip.jobId} ({MOD_METNI[takip.mod]}): {metin}
      </div>
      {durum && !durum.ok && (
        <div role="alert" className="text-[12px]" style={{ color: 'var(--status-danger-text)' }}>
          {hataMetni(durum, 'İş durumu alınamadı.')}
        </div>
      )}
      {durum?.finished && durum.error && (
        <div role="alert" className="text-[12px]" style={{ color: 'var(--status-danger-text)' }}>
          {durum.error}
        </div>
      )}
      {durum?.sonuc && <SonucTablosu sonuc={durum.sonuc} />}
    </div>
  );
}

const planUygulanabilir = (takip: Takip | null, durum: PaketIsYanit | null) =>
  takip?.mod === 'plan' &&
  !!durum?.finished &&
  !!durum.sonuc?.items.some((k) => k.hosts.some((h) => h.status === 'PLAN_OK'));

function UstBilgi({
  data,
  yukleniyor,
  yenile
}: Readonly<{
  data: PaketAdaylarYanit | null;
  yukleniyor: boolean;
  yenile: () => void;
}>) {
  return (
    <div className="flex items-start gap-2 flex-wrap">
      <div className="min-w-0 flex-1">
        <h2 className="text-sm font-semibold">PROD paket kurulumu ve eşitleme</h2>
        <p className="text-[11px] max-w-3xl" style={{ color: 'var(--text-secondary)' }}>
          Kur: PROD intranet Nginx sunucularında hiç olmayan intranet SPA’lar. Eşitle: Nginx’te
          kurulu ama sürümü OpenShift’tekinden ya da filoda sunucudan sunucuya farklı olanlar. Doğru
          sürüm, saatlik OCP taramasında koşan imaj etiketidir (3 saatten eski okuma kullanılmaz);
          paket Artifactory’den bu sürümle, application.json uygulamanın route’undaki /config’ten
          çekilir. Önce plan (sunucuya bir şey yazılmaz), sonra onaylı uygulama. Admin.
        </p>
      </div>
      <div className="flex items-center gap-2 text-[12px]">
        {data?.ozet && (
          <span>
            Toplam <b>{data.ozet.toplam}</b> · kurulabilir <b>{data.ozet.kurulabilir}</b>
          </span>
        )}
        <button
          type="button"
          onClick={yenile}
          className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs border rounded-lg"
          style={{ borderColor: 'var(--border)' }}
          disabled={yukleniyor}
        >
          <ArrowPathIcon className={`w-3.5 h-3.5 ${yukleniyor ? 'animate-spin' : ''}`} /> Yenile
        </button>
      </div>
    </div>
  );
}

const OLCULEMEYEN_SEBEP: Record<PaketOlculemeyen['sebep'], string> = {
  'ag-sinifi-olculemedi': 'ağ sınıfı ölçülemedi',
  'intranet-filosu-olculemedi': 'intranet Nginx sunucularında ölçülemedi',
  'nginx-surumu-olculemedi': 'Nginx sürümü ölçülemedi',
  'ocp-surumu-olculemedi': 'OpenShift sürümü ölçülemedi (eşit mi bilinmiyor)'
};

/**
 * Ölçülemedi ≠ yok: aday olup olmadığı bilinmeyen PROD SPA'lar ve networkDomain okunamadıysa sınıfın route'tan
 * çıkarıldığı ayrıca söylenir (boş aday listesi "hepsi kurulu" sanılmasın).
 */
function OlcumNotu({
  liste,
  ndOkunamadi
}: Readonly<{
  liste: PaketOlculemeyen[];
  ndOkunamadi: string | null | undefined;
}>) {
  if (!liste.length && !ndOkunamadi) {
    return null;
  }
  return (
    <div className="text-[12px] space-y-1" style={{ color: 'var(--status-warning-text)' }}>
      {ndOkunamadi && (
        <div data-testid="paket-nd-okunamadi">
          networkDomain okunamadı ({ndOkunamadi}); ağ sınıfı route türünden çıkarıldı, aday listesi
          eksik olabilir.
        </div>
      )}
      {liste.length > 0 && (
        <details data-testid="paket-olculemeyen">
          <summary className="cursor-pointer">
            {liste.length} PROD SPA için aday olup olmadığı ölçülemedi
          </summary>
          <ul className="mt-1 pl-4 list-disc font-mono" style={{ color: 'var(--text-secondary)' }}>
            {liste.map((x) => (
              <li key={`${x.namespace}/${x.application}/${x.sebep}`}>
                {x.namespace}/{x.application}{' '}
                <span className="font-sans">· {OLCULEMEYEN_SEBEP[x.sebep] ?? x.sebep}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

/** Hedef (Eşitle düğmesi) verildiyse yalnız hedef uygulamaların satırları. */
function hedefOlculemeyen(
  liste: PaketOlculemeyen[] | undefined,
  hedefler: EsitleHedefi[] | undefined
): PaketOlculemeyen[] {
  if (!hedefler?.length) {
    return liste ?? [];
  }
  const ix = new Set(hedefler.map(secimAnahtari));
  return (liste ?? []).filter((x) => ix.has(secimAnahtari(x)));
}

/** Ölçülemeyen filo ve sunucuları: "Glomo: <sunucu 1>, <sunucu 2>". */
const olcumYeri = (x: PaketOlculemeyen) =>
  x.filo
    ? ` · ${FILO_ADI[x.filo] ?? x.filo}${x.hosts?.length ? `: ${x.hosts.join(', ')}` : ''}`
    : '';

/**
 * Ölçülemedi ≠ eşit: eşitleme gerekip gerekmediği bilinmeyen PROD SPA'lar (Nginx ya da OpenShift sürümü yok); Nginx
 * sürümü okunamayan filo, uygulamanın başka filosu ölçülmüş olsa da ayrı satırdır.
 */
function EsitleOlcumNotu({ liste }: Readonly<{ liste: PaketOlculemeyen[] }>) {
  if (!liste.length) {
    return null;
  }
  return (
    <details
      className="text-[12px]"
      data-testid="paket-esitle-olculemeyen"
      style={{ color: 'var(--status-warning-text)' }}
    >
      <summary className="cursor-pointer">
        {new Set(liste.map(secimAnahtari)).size} PROD SPA için eşitleme gerekip gerekmediği
        ölçülemedi
      </summary>
      <ul className="mt-1 pl-4 list-disc font-mono" style={{ color: 'var(--text-secondary)' }}>
        {liste.map((x) => (
          <li key={`${x.namespace}/${x.application}/${x.sebep}/${x.filo ?? ''}`}>
            {x.namespace}/{x.application}{' '}
            <span className="font-sans">
              · {OLCULEMEYEN_SEBEP[x.sebep] ?? x.sebep}
              {olcumYeri(x)}
            </span>
          </li>
        ))}
      </ul>
    </details>
  );
}

/** Internet filosu seçiliyse: AWX izinli sunucu listesi sahada güncellenmemişse plan girdi kapısında durur. */
function InternetNotu() {
  return (
    <div
      className="text-[12px]"
      data-testid="paket-internet-notu"
      style={{ color: 'var(--status-warning-text)' }}
    >
      Internet filosu (Glomo / Glomo dışı) seçili: AWX şablonundaki izinli sunucu listesi bu
      sunucuları içermiyorsa plan girdi kapısında durur ve hiçbir sunucuya dokunulmaz; liste sahada
      güncellenir. Eşitleme yalnız uygulamanın kendi conf'larıyla kurulu sunucuları günceller:
      servis vhost'undaki tanıma ve uygulaması olmayan internet sunucusuna dokunmaz.
    </div>
  );
}

/** Adayın seçim kaydı: kur seçimi alan eklenmeden ({namespace, application}); esitle tür ve filolarla. */
const secimKaydi = (a: PaketAday, filolar: PaketFiloId[]): PaketSecim =>
  turOf(a) === 'esitle'
    ? { namespace: a.namespace, application: a.application, tur: 'esitle', filolar }
    : { namespace: a.namespace, application: a.application };

/** Seçim: uygulama başına tek kayıt; en çok PAKET_EN_COK uygulama. */
function useSecim() {
  const [secim, setSecim] = useState<Secim>(() => new Map());
  const degistir = useCallback((a: PaketAday) => {
    setSecim((eski) => {
      const yeni = new Map(eski);
      const k = secimAnahtari(a);
      if (seciliMi(a, eski)) {
        yeni.delete(k);
      } else if (yeni.size < PAKET_EN_COK || yeni.has(k)) {
        yeni.set(k, secimKaydi(a, secilebilirFilolar(a)));
      }
      return yeni;
    });
  }, []);
  const filoDegistir = useCallback((a: PaketAday, id: PaketFiloId) => {
    setSecim((eski) => {
      const yeni = new Map(eski);
      const k = secimAnahtari(a);
      const s = eski.get(k);
      const once = esitleMi(s) ? (s?.filolar ?? []) : [];
      const filolar = once.includes(id) ? once.filter((x) => x !== id) : [...once, id];
      if (!filolar.length) {
        yeni.delete(k);
      } else if (yeni.size < PAKET_EN_COK || yeni.has(k)) {
        yeni.set(k, secimKaydi(a, filolar));
      }
      return yeni;
    });
  }, []);
  return { secim, setSecim, degistir, filoDegistir };
}

/** Adaylar sırasıyla seçim listesi. */
function secimListesi(adaylar: PaketAday[], secim: Secim): PaketSecim[] {
  const out: PaketSecim[] = [];
  for (const a of adaylar) {
    const s = secim.get(secimAnahtari(a));
    if (s && seciliMi(a, secim)) {
      out.push(s);
    }
  }
  return out;
}

/** İş başlatma ve uygulama: plan / uygula isteği, iş takibi, onay. */
function useIs(yukle: (fresh: boolean) => Promise<void>) {
  const [takip, setTakip] = useState<Takip | null>(null);
  const [hata, setHata] = useState<string | null>(null);
  const [gonderiliyor, setGonderiliyor] = useState(false);
  const [kuruldu, setKuruldu] = useState(false);
  const bitince = useCallback(
    (r: PaketIsYanit, t: Takip) => {
      if (t.mod !== 'apply') {
        return;
      }
      if (r.sonuc?.items.some((k) => k.hosts.some((h) => h.status === 'OK'))) {
        setKuruldu(true);
      }
      void yukle(false);
    },
    [yukle]
  );
  const durum = useIsTakibi(takip, bitince);
  const gonder = async (s: PaketSecim[], plan: Takip | null) => {
    const apply = plan !== null;
    setHata(null);
    setGonderiliyor(true);
    try {
      const r = await nginxConsoleApi.paketKur(
        plan
          ? {
              secim: s,
              apply,
              onayMetni: PAKET_ONAY_METNI,
              plan: { serverId: plan.serverId, jobId: plan.jobId }
            }
          : { secim: s, apply }
      );
      if (r.ok && r.serverId != null && r.jobId != null) {
        setTakip({
          serverId: r.serverId,
          jobId: r.jobId,
          mod: r.mod ?? (apply ? 'apply' : 'plan'),
          secim: s,
          items: r.items ?? []
        });
        if (r.uyari) {
          setHata(r.uyari);
        }
      } else {
        setHata(hataMetni(r, 'İş başlatılamadı.'));
      }
    } catch {
      setHata('İş başlatılamadı.');
    } finally {
      setGonderiliyor(false);
    }
  };
  // Sabit kimlik: memo'lu satirlarin degistir prop'u her cizimde degismesin (PK3 yuku).
  const sifirla = useCallback(() => {
    setTakip(null);
    setKuruldu(false);
  }, []);
  const planla = (s: PaketSecim[]) => {
    setKuruldu(false);
    void gonder(s, null);
  };
  // Uygula plana baglidir: sunucu plan {serverId, jobId}'yi dogrular ve yalniz PLAN_OK sunuculara kurar; PLAN_OK
  // sunucusu olmayan kalem gonderilmez (sunucu da cikarir). Planin secim kaydi (tur ve filolar) aynen gider.
  const uygula = () => {
    if (takip?.mod !== 'plan') {
      return;
    }
    const ids = new Set(uygulanacaklar(takip.items, durum?.sonuc).map(({ kalem }) => kalem.id));
    const s = takip.secim.filter((x) => ids.has(secimAnahtari(x)));
    if (s.length > 0) {
      void gonder(s, takip);
    }
  };
  return { takip, durum, hata, gonderiliyor, kuruldu, sifirla, planla, uygula };
}

function PaketKurulumIcerik({ hedefler }: Readonly<{ hedefler?: EsitleHedefi[] }>) {
  const [data, setData] = useState<PaketAdaylarYanit | null>(null);
  const [yukleniyor, setYukleniyor] = useState(false);
  const { secim, setSecim, degistir, filoDegistir } = useSecim();
  const [onayAcik, setOnayAcik] = useState(false);
  // Hedef (Eşitle düğmesi) ön seçimi yalnız ilk yüklemede: sonraki yenilemeler kullanıcının seçimini bozmaz.
  const onSecildi = useRef(false);
  const hedefli = !!hedefler?.length;

  const yukle = useCallback(
    async (fresh: boolean) => {
      setYukleniyor(true);
      try {
        const r = await nginxConsoleApi.paketAdaylari(fresh);
        setData(r);
        if (hedefler?.length && r.ok && !onSecildi.current) {
          onSecildi.current = true;
          setSecim(onSecim(r.adaylar ?? [], hedefler));
        }
      } catch {
        setData({ ok: false, message: 'Adaylar alınamadı.' });
      } finally {
        setYukleniyor(false);
      }
    },
    [hedefler, setSecim]
  );
  useAsyncEffect(async () => {
    await yukle(false);
  }, [yukle]);

  const is = useIs(yukle);
  const calisiyor = !!is.takip && !is.durum?.finished && is.durum?.ok !== false;
  const kilitli = calisiyor || is.gonderiliyor;
  const adaylar = useMemo(() => hedefAdaylari(data?.adaylar ?? [], hedefler), [data, hedefler]);
  const kurAdaylari = useMemo(() => adaylar.filter((a) => turOf(a) === 'kur'), [adaylar]);
  const esitleAdaylari = useMemo(() => adaylar.filter((a) => turOf(a) === 'esitle'), [adaylar]);
  const olculemeyen = useMemo(
    () => hedefOlculemeyen(data?.olculemeyen, hedefler),
    [data, hedefler]
  );
  const esitleOlculemeyen = useMemo(
    () => hedefOlculemeyen(data?.esitleOlculemeyen, hedefler),
    [data, hedefler]
  );
  const seciliListe = useMemo(() => secimListesi(adaylar, secim), [adaylar, secim]);
  const internetSecili = seciliListe.some((s) => internetFilosuVar(s.filolar ?? []));

  const { sifirla } = is;
  const satirDegistir = useCallback(
    (a: PaketAday) => {
      degistir(a);
      sifirla();
    },
    [degistir, sifirla]
  );
  const filoSec = useCallback(
    (a: PaketAday, id: PaketFiloId) => {
      filoDegistir(a, id);
      sifirla();
    },
    [filoDegistir, sifirla]
  );

  return (
    <section
      className="rounded-lg border p-3 space-y-2"
      style={{ borderColor: 'var(--border-subtle)', background: 'var(--bg-surface)' }}
      aria-label="Paket kurulumu"
    >
      <UstBilgi data={data} yukleniyor={yukleniyor} yenile={() => void yukle(true)} />
      {data && !data.ok && (
        <div role="alert" className="text-[12px]" style={{ color: 'var(--status-danger-text)' }}>
          {hataMetni(data, 'Adaylar alınamadı.')}
        </div>
      )}
      {data?.ok && <OlcumNotu liste={olculemeyen} ndOkunamadi={data.ndOkunamadi} />}
      {data?.ok && <EsitleOlcumNotu liste={esitleOlculemeyen} />}
      {data?.ok && hedefli && adaylar.length === 0 && (
        <div
          className="text-[12px]"
          data-testid="paket-hedef-yok"
          style={{ color: 'var(--text-muted)' }}
        >
          Bu uygulama için kurulum ya da eşitleme adayı yok: Nginx sürümleri OpenShift ile aynı,
          ölçülemedi ya da aday listesi eski (Yenile).
        </div>
      )}
      {data?.ok && (!hedefli || kurAdaylari.length > 0) && (
        <KurBolumu
          data={data}
          adaylar={kurAdaylari}
          secim={secim}
          kilitli={kilitli}
          degistir={satirDegistir}
        />
      )}
      {data?.ok && (!hedefli || esitleAdaylari.length > 0) && (
        <EsitleBolumu
          data={data}
          adaylar={esitleAdaylari}
          secim={secim}
          kilitli={kilitli}
          degistir={satirDegistir}
          filoDegistir={filoSec}
        />
      )}
      {internetSecili && <InternetNotu />}
      <div className="flex items-center gap-2 flex-wrap text-[12px]">
        <button
          type="button"
          className="btn-primary"
          disabled={secim.size === 0 || kilitli}
          onClick={() => is.planla(seciliListe)}
        >
          Seçilenleri planla
        </button>
        {planUygulanabilir(is.takip, is.durum) && (
          <button
            type="button"
            className="btn-danger"
            disabled={is.gonderiliyor}
            onClick={() => setOnayAcik(true)}
          >
            Uygula
          </button>
        )}
        <span style={{ color: 'var(--text-muted)' }}>
          {secim.size} seçili · bir işte en çok {PAKET_EN_COK} uygulama seçilebilir
        </span>
      </div>
      {is.hata && (
        <div role="alert" className="text-[12px]" style={{ color: 'var(--status-danger-text)' }}>
          {is.hata}
        </div>
      )}
      {is.takip && <IsDurumu takip={is.takip} durum={is.durum} />}
      {is.kuruldu && (
        <div className="text-[12px]" role="status" style={{ color: 'var(--status-success)' }}>
          Kuruldu: kurulum durumu sonraki Nginx Hub dökümünde görünür.
        </div>
      )}
      {onayAcik && (
        <OnayPenceresi
          acik
          kalemler={is.takip?.items ?? []}
          plan={is.durum?.sonuc}
          kapat={() => setOnayAcik(false)}
          onayla={() => {
            setOnayAcik(false);
            is.uygula();
          }}
        />
      )}
    </section>
  );
}

/** Kur bölümü: Nginx'te hiç olmayan intranet SPA'lar (eski davranış). */
function KurBolumu({
  data,
  adaylar,
  secim,
  kilitli,
  degistir
}: Readonly<{
  data: PaketAdaylarYanit;
  adaylar: PaketAday[];
  secim: Secim;
  kilitli: boolean;
  degistir: (a: PaketAday) => void;
}>) {
  return (
    <div className="space-y-1" data-testid="paket-kur-bolumu">
      <h3 className="text-[12px] font-semibold">Kur · Nginx’e hiç gelmeyenler</h3>
      {data.kaynakOkunamadi && (
        <div role="alert" className="text-[12px]" style={{ color: 'var(--status-warning-text)' }}>
          Adaylar ölçülemedi: {data.kaynakOkunamadi}
        </div>
      )}
      {!data.kaynakOkunamadi && adaylar.length === 0 && (
        <div className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
          {(data.olculemeyen?.length ?? 0) > 0
            ? 'Ölçülen uygulamalar arasında PROD’da Nginx’e gelmeyen intranet SPA yok.'
            : 'PROD’da Nginx’e gelmeyen intranet SPA yok.'}
        </div>
      )}
      {adaylar.length > 0 && (
        <AdayTablosu adaylar={adaylar} secim={secim} kilitli={kilitli} degistir={degistir} />
      )}
    </div>
  );
}

/** Eşitle bölümü: kurulu ama sürümü farklı olanlar; filo seçimiyle. */
function EsitleBolumu({
  data,
  adaylar,
  secim,
  kilitli,
  degistir,
  filoDegistir
}: Readonly<{
  data: PaketAdaylarYanit;
  adaylar: PaketAday[];
  secim: Secim;
  kilitli: boolean;
  degistir: (a: PaketAday) => void;
  filoDegistir: (a: PaketAday, id: PaketFiloId) => void;
}>) {
  const t = data.turOzeti?.esitle;
  return (
    <div className="space-y-1" data-testid="paket-esitle-bolumu">
      <h3 className="text-[12px] font-semibold">
        Eşitle · sürümü OpenShift’ten ya da filoda farklı olanlar
        {t && (
          <span className="font-normal" style={{ color: 'var(--text-muted)' }}>
            {' '}
            · {t.toplam} aday, {t.kurulabilir} eşitlenebilir
          </span>
        )}
      </h3>
      {data.esitleOkunamadi && (
        <div role="alert" className="text-[12px]" style={{ color: 'var(--status-warning-text)' }}>
          Eşitleme adayları ölçülemedi: {data.esitleOkunamadi}
        </div>
      )}
      {!data.esitleOkunamadi && adaylar.length === 0 && (
        <div className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
          Ölçülen uygulamalar arasında eşitlenecek uygulama yok.
        </div>
      )}
      {adaylar.length > 0 && (
        <EsitleTablosu
          adaylar={adaylar}
          secim={secim}
          kilitli={kilitli}
          degistir={degistir}
          filoDegistir={filoDegistir}
        />
      )}
    </div>
  );
}

/** Kullanici Admin mi. useAuth DEGIL: saglayicisiz render'da (sayfanin kendi testleri) bolum sessizce cizilmez. */
export function useYonetici(): boolean {
  const { user } = useContext(AuthContext);
  return user?.role === 'Admin';
}

export default function SpaPaketKurulum() {
  if (!useYonetici()) {
    return null;
  }
  return <PaketKurulumIcerik />;
}

/**
 * Eşitle düğmesi (yalnız Admin; diğerine hiçbir şey çizilmez). Özet satırına göre eşitlenmesi gereken filo yoksa
 * çizilmez. `kapsam` verilirse (Nginx filoları sekmesi) yalnız o filolar; tıklanınca paket akışı uygulama ve filo
 * ön-seçili bir pencerede açılır.
 */
export function EsitleDugmesi({
  satir,
  kapsam
}: Readonly<{
  satir: SpaOzetSatir | null | undefined;
  kapsam?: readonly PaketFiloId[];
}>) {
  const yonetici = useYonetici();
  const [acik, setAcik] = useState(false);
  const kapsamAnahtari = (kapsam ?? []).join(',');
  const hedefler = useMemo<EsitleHedefi[]>(() => {
    const ic = kapsamAnahtari ? kapsamAnahtari.split(',') : null;
    const filolar = esitleFilolari(satir).filter((f) => !ic || ic.includes(f));
    return satir && filolar.length
      ? [{ namespace: satir.namespace, application: satir.uygulama, filolar }]
      : [];
  }, [satir, kapsamAnahtari]);
  if (!yonetici || !hedefler.length) {
    return null;
  }
  const h = hedefler[0];
  return (
    <>
      <button
        type="button"
        className="ml-1 px-1.5 py-0.5 text-[10px] border rounded font-sans"
        style={{ borderColor: 'var(--accent)', color: 'var(--accent)' }}
        data-testid="esitle-dugmesi"
        aria-label={`${h.application} eşitle`}
        title={`OpenShift sürümüne eşitle: ${h.filolar.map((f) => FILO_ADI[f]).join(', ')}`}
        onClick={(e) => {
          e.stopPropagation();
          setAcik(true);
        }}
      >
        Eşitle
      </button>
      {acik && (
        <Modal
          open
          onClose={() => setAcik(false)}
          title={`Eşitle · ${h.application}`}
          size="wide"
          dismissOnBackdrop={false}
        >
          <PaketKurulumIcerik hedefler={hedefler} />
        </Modal>
      )}
    </>
  );
}
