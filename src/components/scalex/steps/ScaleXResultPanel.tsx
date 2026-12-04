// src/components/scalex/steps/ScaleXResultPanel.tsx — yapılandırılmış sonuç.
//
// TelnetResultPanel deseni. Üç şey bilinçli:
//   1. KISMİ BAŞARI GÖRÜNÜR — "6 hedeften 5'i tamam" bilgisi tek bir yeşil/kırmızı
//      rozetin arkasında kaybolmaz.
//   2. `strictBlocked` FAIL'DEN AYRI gösterilir: hiçbir şey uygulanmadı çünkü ön kontrol
//      düştü ve kısmi çalıştırma kapalıydı — cluster'da HİÇBİR değişiklik yok. Bu,
//      kullanıcı için kötü değil İYİ haber ve öyle sunulur.
//   3. `stage: validation` ayrı bir ekran: iş cluster'a hiç dokunmadı, sebebi de belli.
import React from 'react';
import {
  CheckCircleIcon,
  ExclamationTriangleIcon,
  XCircleIcon,
  ShieldExclamationIcon,
  InformationCircleIcon,
  ArrowUturnLeftIcon
} from '@heroicons/react/24/outline';
import type { ScaleXRunResult } from '@/api/scalexApi';
import { humanizeRunLog } from '@/utils/scalexLog';

const OVERALL: Record<string, { title: string; cls: string; Icon: typeof CheckCircleIcon }> = {
  OK: { title: 'Başarılı', cls: 'pf-label pf-label--green', Icon: CheckCircleIcon },
  WARN: { title: 'Uyarı', cls: 'pf-label pf-label--gold', Icon: ExclamationTriangleIcon },
  FAIL: { title: 'Başarısız', cls: 'pf-label pf-label--red', Icon: XCircleIcon }
};
const LOG_TONE: Record<string, string> = {
  ok: 'pf-label pf-label--green',
  warn: 'pf-label pf-label--gold',
  fail: 'pf-label pf-label--red',
  info: 'pf-label pf-label--grey'
};
const ROW: Record<string, string> = {
  OK: 'pf-label pf-label--green',
  WARN: 'pf-label pf-label--gold',
  FAIL: 'pf-label pf-label--red'
};

const ScaleXResultPanel: React.FC<{
  result: ScaleXRunResult;
  catalogWarning?: string | null;
  /** Verilirse `Durdur` sonucunda "Hemen geri al" kisayolu gosterilir. */
  onUndo?: (targets: { cluster: string; app: string; kind: string }[]) => void;
}> = ({ result, catalogWarning, onUndo }) => {
  const meta = OVERALL[result.overallStatus] || {
    title: result.overallStatus || 'Bilinmiyor',
    cls: 'pf-label pf-label--grey',
    Icon: InformationCircleIcon
  };
  const { Icon } = meta;

  if (result.stage === 'validation') {
    return (
      <div className="w-full space-y-3">
        <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 p-3">
          <ShieldExclamationIcon
            aria-hidden="true"
            className="w-5 h-5 flex-shrink-0 text-amber-700 mt-0.5"
          />
          <div className="min-w-0">
            <p className="text-sm font-semibold text-amber-900">
              Girdi doğrulaması başarısız — cluster'a hiç dokunulmadı.
            </p>
            {/* `validationError` null OLABILIR (tip: string | null) ve o durumda ekranda
                BOS BIR PARAGRAF kaliyordu — kullanici sebebi hic ogrenemiyordu. */}
            <p className="mt-1 text-xs text-amber-900 break-words">
              {result.validationError ||
                'Playbook bir sebep bildirmedi — ayrıntı için aşağıdaki AWX çıktısına bakın.'}
            </p>
            {result.failedTask && (
              <p className="mt-1 text-xs text-amber-800">
                Düşen adım: <span className="font-mono">{result.failedTask}</span>
              </p>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="w-full space-y-3">
      <div className="flex items-start gap-2.5">
        <Icon
          aria-hidden="true"
          className="w-5 h-5 flex-shrink-0 mt-0.5 text-[var(--text-secondary)]"
        />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-[var(--text-primary)]">
            {meta.title}
            <span className="ml-2 text-xs font-normal text-[var(--text-muted)] tabular-nums">
              {result.counts.ok} başarılı · {result.counts.warn} uyarı · {result.counts.fail}{' '}
              başarısız
              {result.counts.planned ? ` (${result.counts.planned} hedef)` : ''}
            </span>
          </p>
          {result.mode === 'dry_run' && (
            <p className="mt-0.5 text-xs text-[var(--text-muted)]">
              Ön kontrol çalıştırıldı — hiçbir şey değiştirilmedi.
            </p>
          )}
          {result.counts.hpaSeen > 0 && (
            <p className="mt-0.5 text-xs text-[var(--text-muted)]">
              {result.counts.hpaSeen} hedefte HPA görüldü; HPA üzerinde değişiklik yapılmadı.
            </p>
          )}
        </div>
      </div>

      {result.strictBlocked && (
        <div className="flex items-start gap-2 rounded-xl border border-blue-200 bg-blue-50 p-3 text-xs text-blue-900">
          <InformationCircleIcon aria-hidden="true" className="w-4 h-4 flex-shrink-0 mt-0.5" />
          <span>
            <strong>Hiçbir değişiklik uygulanmadı.</strong> Ön kontrol hata verdi ve “hepsi ya da
            hiçbiri” seçili olduğu için işlem tamamen durduruldu — cluster'ların hiçbirine
            dokunulmadı.
          </span>
        </div>
      )}

      {catalogWarning && (
        <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
          <ExclamationTriangleIcon aria-hidden="true" className="w-4 h-4 flex-shrink-0 mt-0.5" />
          <span>{catalogWarning}</span>
        </div>
      )}

      <div className="rounded-xl border border-[var(--border)] divide-y divide-[var(--border-subtle)] overflow-hidden">
        {result.targets.map((t, i) => (
          <div key={`${t.cluster}/${t.app}/${i}`} className="px-3 py-2 text-sm">
            <div className="flex items-center justify-between gap-3">
              <span className="min-w-0 flex items-center gap-2">
                <span
                  className="font-mono truncate text-[var(--text-primary)]"
                  title={`${t.cluster} / ${t.app}`}
                >
                  {t.app}
                </span>
                {/* `title` KESILEN OGENIN KENDISINDE olmali — ustteki kapsayiciya
                    koymak kesilen degeri okunamaz birakir (bkz. D7 bekcisi). */}
                <span className="text-xs text-[var(--text-muted)] truncate" title={t.cluster}>
                  {t.cluster}
                </span>
                {t.kind !== '-' && <span className="pf-label pf-label--grey">{t.kind}</span>}
              </span>
              <span className={ROW[t.status] || 'pf-label pf-label--grey'}>{t.status}</span>
            </div>
            {/* Ayrıntı YALNIZCA sorunlu satırlarda — başarılı satırlarda gürültü olurdu. */}
            {t.status !== 'OK' && t.detail && (
              <p className="mt-1 text-xs text-[var(--text-muted)] break-words">{t.detail}</p>
            )}
          </div>
        ))}
        {result.targets.length === 0 && (
          <p className="px-3 py-6 text-center text-sm text-[var(--text-muted)]">
            Hiçbir hedef sonucu üretilmedi.
          </p>
        )}
      </div>

      {result.targetsTruncated && (
        <p className="text-xs text-[var(--text-muted)]">
          Liste kırpıldı: {result.targets.length}/{result.targetsTotal} hedef gösteriliyor. Tamamı
          AWX job log'unda.
        </p>
      )}

      {/* ISLEM GUNLUGU — playbook'un adim satirlari, Turkce.
          `rows` uzun suredir sonuca dahildi ve `result_json`'a yaziliyordu ama EKRANDA
          HIC gosterilmiyordu: kullanici "ne oldu?" sorusunun cevabini ancak AWX job
          log'unun 360 satirini acarak bulabiliyordu. Kapali baslar — gurultu olmasin. */}
      {(() => {
        const entries = humanizeRunLog(result.rows);
        if (!entries.length) {
          return null;
        }
        return (
          <details className="rounded-xl border border-[var(--border)]">
            <summary className="cursor-pointer px-3 py-2 text-xs font-medium text-[var(--text-secondary)]">
              İşlem günlüğü ({entries.length} adım)
            </summary>
            <div className="divide-y divide-[var(--border-subtle)] border-t border-[var(--border-subtle)]">
              {entries.map((e, i) => (
                <div key={i} className="px-3 py-1.5 text-xs">
                  <div className="flex items-start gap-2">
                    <span className={LOG_TONE[e.tone]}>{e.step}</span>
                    <span className="min-w-0 flex-1 text-[var(--text-secondary)] break-words">
                      {e.app && (
                        <span className="font-mono text-[var(--text-primary)]">{e.app} · </span>
                      )}
                      {e.text}
                    </span>
                    <span className="whitespace-nowrap text-[var(--text-muted)]" title={e.cluster}>
                      {e.cluster}
                    </span>
                  </div>
                  {/* Ham metin KAYBOLMAZ: cevirinin eksik kaldigi yerde teknik ayrinti
                      hala elde olsun. */}
                  {e.raw && e.raw !== e.text && (
                    <p className="mt-0.5 font-mono text-[10px] text-[var(--text-muted)] break-all">
                      {e.raw}
                    </p>
                  )}
                </div>
              ))}
            </div>
          </details>
        );
      })()}

      {/* HIZLI GERI ALMA — yalnizca GERCEKTEN geri alinabilir bir sonucta.
          Kosullar birlikte gecerli olmali:
            * `stop`  — `scale` kayit BIRAKMAZ, geri alinacak bir durum yok
            * `apply` — `dry_run` cluster'a hic dokunmadi
            * en az bir OK hedef — portal aynasina yalnizca OK satirlar yaziliyor
              (bkz. finalizeOperation), yani yalnizca onlar geri alinabilir.
          Kirpilmis listede buton YINE gosterilir ama yalnizca GORUNEN OK hedefleri
          kapsar; asagidaki not bunu acikca soyler — sessizce eksik geri almak,
          kullaniciya "hepsi geri alindi" yalani soylemek olurdu. */}
      {(() => {
        if (!onUndo || result.action !== 'stop' || result.mode !== 'apply') {
          return null;
        }
        const okTargets = result.targets.filter((t) => t.status === 'OK');
        if (!okTargets.length) {
          return null;
        }
        return (
          <div className="flex items-start justify-between gap-3 rounded-xl border border-[var(--border)] bg-[var(--bg-inset)] p-3">
            <p className="text-xs text-[var(--text-muted)]">
              Durdurulan <strong>{okTargets.length}</strong> uygulamayı saklanan replica sayısına
              döndürebilirsiniz. Önizleme ekranı açılır; onay adımları geçerlidir.
              {result.targetsTruncated &&
                ' Liste kırpıldığı için yalnızca yukarıda görünen hedefler kapsanır.'}
            </p>
            <button
              type="button"
              className="btn-secondary whitespace-nowrap"
              onClick={() =>
                onUndo(okTargets.map((t) => ({ cluster: t.cluster, app: t.app, kind: t.kind })))
              }
            >
              <ArrowUturnLeftIcon aria-hidden="true" className="w-4 h-4 inline mr-1.5" />
              Hemen geri al
            </button>
          </div>
        );
      })()}
    </div>
  );
};

export default ScaleXResultPanel;
