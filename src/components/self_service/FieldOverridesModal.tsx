// src/components/self_service/FieldOverridesModal.tsx — Admin: bir self-service Ansible
// item'ının AWX survey alanlarını inceleme/gizleme paneli. Hem `SelfServicePage.tsx`'in
// "Servis Ekle" akışından hem `AnsiblePage.tsx`'in "Self Service Olarak Ekle" akışından
// paylaşılan, tek bir bileşen olarak kullanılır — bir template self-service'e KAYDEDİLİR
// KAYDEDİLMEZ bu panel otomatik açılır (ayrı, sonradan erişilen bir aksiyon DEĞİL).
//
// Ayrıca launch anında ihtiyaç duyulan HER ŞEYİ burada, add-time'da soracak şekilde
// genişletildi: survey alanları (var olan davranış) + built-in launch seçenekleri
// (limit/forks/job_tags/skip_tags/verbosity/job_type — önceden yalnızca bilgi amaçlı
// salt-okunurdu, artık hidden/default admin tarafından ayarlanabiliyor) + serbest
// "Ek Değişkenler" bloğu (survey'de karşılığı olmayan, AWX'in ask_variables_on_launch
// desteklediği ama hiçbir yerde free-form giriş noktası olmayan boşluğu kapatır).
import React, { useCallback, useEffect, useId, useRef, useState, useMemo } from 'react';
import { useAsyncEffect } from '@/hooks/useAsyncEffect';
import { toast } from '@/hooks/useToast';
import { buildMetadataTemplate, SmartFieldsTable } from './smartMetadata';
import {
  LockClosedIcon,
  ShieldExclamationIcon,
  InformationCircleIcon,
  AdjustmentsHorizontalIcon,
  PlusIcon,
  TrashIcon,
  SparklesIcon,
  ArrowUpIcon,
  ArrowDownIcon
} from '@heroicons/react/24/outline';
import { Modal } from '@/components/common/Modal';
import { TextInput, Textarea, Select } from '@/components/ui/Form';
import {
  ansibleApi,
  type LaunchOptions,
  type FieldOverride,
  type LaunchOptionOverride,
  type OutputFilter,
  type SurveyField,
  type FieldCustomization,
  type SurveyFieldCondition,
  type SurveyFieldConditionGroup,
  type ChoicesSource,
  type ChoiceSourceInfo,
  type CustomizationHistoryItem,
  type AnsibleSsItem,
  type SsErisimModu
} from '@/api/ansibleApi';

import { fmtDateTime } from '@/utils/datetime';
import { SsErisimBolumu, ssErisimModu } from './SsErisimBolumu';

const fmtWhen = (iso: string) => fmtDateTime(iso);
import { buildSuggestions, type SurveySuggestion } from '@/utils/surveySuggestions';
import { LoadingLogo } from '@/components/common/LoadingLogo';
import LoadError from '@/components/common/LoadError';
import { useOnay } from '@/components/common/OnayPenceresi';

// OCO'nun istenebilecegi ortam etiketleri. Portalin cluster katalogundaki `env`
// degerleriyle ayni sozluk (`ocp_cluster_index.env`, `logx_env_suffix_map`).
// SERBEST METIN DEGIL, cunku yanlis yazilmis bir etiket kapiyi SESSIZCE kapatir:
// eslesmeyen etiket "bu ortamda OCO istenmiyor" demek olur ve kimse fark etmez.
const OCO_ENV_CHOICES = ['prod', 'production', 'preprod', 'test', 'dev', 'lab'] as const;

interface FieldOverridesModalItem {
  awxServerId: number;
  awxTemplateId: number;
  title: string;
}

interface LocalFieldState {
  name: string;
  label: string;
  type: string;
  required: boolean;
  description: string;
  defaultValue: string;
  hidden: boolean;
  /** Metin alanı envanterden beslenen seçim kutusuna çevrildiyse. */
  choicesSource?: ChoicesSource;
  /** Alan ayarı kodla verilmiş (ör. API Generator chosen_api): kaynak / görünürlük burada değiştirilemez. */
  kodlaBagli?: boolean;
}

// Hangi alan tipleri kaynağa bağlanabilir. AWX survey alanında yalnızca metin (AWX'in
// kendi seçim listesi olan alanı envanterle ezmek iki listeyi çeliştirir); Survey
// Tasarımcısı alanında metin VE seçim tipleri (kullanıcı bildirimi 2026-09-15: "Metin"
// alanlarda çıkmıyordu, asıl ihtiyaç namespace/uygulama gibi metin alanlarıydı).
const SOURCE_BINDABLE_AWX = new Set(['text', 'textarea', 'multiselect']);
const SOURCE_BINDABLE_CUSTOM = new Set(['text', 'textarea', 'multiplechoice', 'multiselect']);

// SEÇENEK KAYNAĞI EDİTÖRÜ (2026-09-15): serbest metin alanını veritabanından beslenen
// listeye bağlar. Hem AWX survey alanı override'ında hem Survey Tasarımcısı özel
// alanında aynı bileşen kullanılır; kaynak listesi sunucudan (/ss/choice-sources) gelir.
// Kaynağın parametreleri (ör. env) formdaki BAŞKA bir alana bağlanır — kullanıcı ortamı
// seçince liste o ortama göre çekilir.
function ChoicesSourceEditor({
  value,
  sources,
  fieldNames,
  selfName,
  onChange
}: Readonly<{
  value?: ChoicesSource;
  sources: ChoiceSourceInfo[];
  fieldNames: string[];
  selfName: string;
  onChange: (v: ChoicesSource | undefined) => void;
}>) {
  const info = sources.find((x) => x.name === value?.source);
  const others = fieldNames.filter((n) => n && n !== selfName);
  const kaynakId = useId();
  return (
    <div className="rounded-lg border border-dashed border-[var(--border)] p-2 space-y-1.5 bg-[var(--bg-elevated)]/40">
      <label
        htmlFor={kaynakId}
        className="block text-[11px] font-semibold text-[var(--text-secondary)]"
      >
        Seçenek kaynağı (serbest metin yerine envanterden liste)
      </label>
      <Select
        id={kaynakId}
        value={value?.source || ''}
        onChange={(e) => {
          const name = e.target.value;
          if (!name) {
            return onChange(undefined);
          }
          const src = sources.find((x) => x.name === name);
          // Parametre adı formda aynı adla varsa otomatik bağla (env -> env).
          const params: Record<string, string> = {};
          for (const p of src?.params || []) {
            params[p.name] = others.includes(p.name) ? p.name : '';
          }
          const optional = (src?.params || []).filter((p) => !p.required).map((p) => p.name);
          const options: Record<string, string> = {};
          for (const o of src?.options || []) {
            options[o.name] = o.default ?? '';
          }
          onChange({
            source: name,
            params,
            ...(optional.length ? { optional } : {}),
            ...(Object.keys(options).length ? { options } : {})
          });
        }}
      >
        <option value="">Kapalı — kullanıcı serbest metin girer</option>
        {sources.map((x) => (
          <option key={x.name} value={x.name}>
            {x.label}
          </option>
        ))}
      </Select>
      {info?.params.map((p) => {
        const bound = value?.params?.[p.name] || '';
        return (
          <div key={p.name} className="flex items-center gap-2">
            <span className="text-[11px] text-[var(--text-muted)] whitespace-nowrap">
              {p.label}
              {p.required ? ' *' : ''}
            </span>
            <Select
              value={bound}
              error={!!p.required && !bound}
              onChange={(e) =>
                onChange({
                  ...value!,
                  params: { ...value?.params, [p.name]: e.target.value }
                })
              }
            >
              <option value="">— form alanı seçin —</option>
              {others.map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </Select>
          </div>
        );
      })}
      {info &&
        (info.options || []).map((o) => (
          <div key={o.name} className="flex items-center gap-2">
            <span className="text-[11px] text-[var(--text-muted)] whitespace-nowrap">
              {o.label}
            </span>
            <TextInput
              value={value?.options?.[o.name] ?? o.default ?? ''}
              placeholder={o.default || ''}
              onChange={(e) =>
                onChange({
                  ...value!,
                  options: { ...value?.options, [o.name]: e.target.value }
                })
              }
            />
          </div>
        ))}
      {info && (
        <p className="text-[11px] text-[var(--text-muted)]">
          Kullanıcı listeden seçer; sunucu launch'ta değeri kaynağa karşı yeniden doğrular. Kaynak
          cevap vermezse iş başlamaz.
        </p>
      )}
    </div>
  );
}

// Survey Tasarımcısı'nda seçilebilecek alan tipleri — SurveyModal'ın (SelfServicePage.tsx)
// mevcut render anahtarıyla BİREBİR aynı: multiplechoice/multiselect → Select,
// textarea → Textarea, integer/float → number input, password → password input, diğer → text.
const CUSTOM_FIELD_TYPES: { value: string; label: string }[] = [
  { value: 'text', label: 'Metin' },
  { value: 'textarea', label: 'Uzun Metin' },
  { value: 'integer', label: 'Tam Sayı' },
  { value: 'float', label: 'Ondalıklı Sayı' },
  { value: 'password', label: 'Şifre/Gizli' },
  { value: 'multiplechoice', label: 'Tekli Seçim (liste)' },
  { value: 'multiselect', label: 'Çoklu Seçim (onay kutuları)' }
];

const EMPTY_CUSTOM_FIELD: SurveyField = {
  name: '',
  label: '',
  type: 'text',
  required: false,
  defaultValue: '',
  choices: [],
  hidden: false,
  description: ''
};

// Kaydedilmis customSurveyFields'i GUVENLI bir sekle sokar — eski (tek {field,equals})
// bicimden gecis sirasinda kaydedilmis satirlar olabilir; conditions dizisi eksik/bozuksa
// TypeError firlatmak (ve tum React agacini cokertip beyaz ekrana dusurmek) yerine
// sessizce ya yeni sekle tasir ya da kosulu tamamen kaldirir.
function normalizeConditions(raw: unknown): SurveyFieldCondition[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  return raw
    .filter((c): c is Record<string, unknown> => !!c && typeof c === 'object')
    .map((c) => ({
      field: String(c.field ?? ''),
      equals: String(c.equals ?? ''),
      operator: c.operator === 'notEmpty' ? ('notEmpty' as const) : ('equals' as const)
    }));
}

// Tasarimci HER ZAMAN grup bicimiyle calisir: boylece arayuzde tek bir kod yolu olur.
// Eski bicimlerin ikisi de KAYIPSIZ tasinir:
//   {mode:'any', conditions:[a,b]}  ->  {mode:'all', groups:[{mode:'any', conditions:[a,b]}]}
// Tek gruplu bir yapinin sonucu dis baglactan BAGIMSIZDIR, yani anlam birebir korunur.
function normalizeCustomField(f: SurveyField): SurveyField {
  const raw = f.dependsOn as unknown;
  if (!raw || typeof raw !== 'object') {
    return { ...f, dependsOn: undefined };
  }
  const dep = raw as {
    mode?: string;
    conditions?: unknown;
    groups?: unknown;
    field?: string;
    equals?: string;
  };

  if (Array.isArray(dep.groups) && dep.groups.length > 0) {
    const groups = dep.groups
      .filter((g): g is Record<string, unknown> => !!g && typeof g === 'object')
      .map((g) => ({
        mode: g.mode === 'all' ? ('all' as const) : ('any' as const),
        conditions: normalizeConditions(g.conditions)
      }));
    return {
      ...f,
      dependsOn: { mode: dep.mode === 'any' ? 'any' : 'all', groups }
    };
  }

  if (Array.isArray(dep.conditions)) {
    const conditions = normalizeConditions(dep.conditions);
    return {
      ...f,
      dependsOn: {
        mode: 'all',
        groups: [{ mode: dep.mode === 'all' ? 'all' : 'any', conditions }]
      }
    };
  }

  // En eski bicim: tek {field, equals}.
  if (typeof dep.field === 'string' && dep.field) {
    return {
      ...f,
      dependsOn: {
        mode: 'all',
        groups: [
          {
            mode: 'any',
            conditions: [
              { field: dep.field, equals: String(dep.equals ?? ''), operator: 'equals' as const }
            ]
          }
        ]
      }
    };
  }
  return { ...f, dependsOn: undefined };
}

/** Tasarimci icinde dependsOn her zaman normalize edilmistir; gruplari guvenle okur. */
function groupsOf(dep: SurveyField['dependsOn']): SurveyFieldConditionGroup[] {
  return dep && Array.isArray(dep.groups) ? dep.groups : [];
}

// Kurulan koşulu düz Türkçe bir cümleye çevirir. Boolean kurucularda en sık yapılan hata,
// kullanıcının kurduğu ifadenin sandığından farklı olmasıdır (VE/VEYA önceliği); bu özet
// admin'e ne kaydedeceğini kaydetmeden ÖNCE gösterir.
function describeDependsOn(dep: SurveyField['dependsOn'], allFields: SurveyField[]): string {
  const labelOf = (name: string) => {
    const trimmed = (name || '').trim();
    if (!trimmed) {
      return '(alan seçilmedi)';
    }
    const other = allFields.find((o) => o.name.trim() === trimmed);
    return other?.label?.trim() || trimmed;
  };
  const describeCond = (c: SurveyFieldCondition) =>
    c.operator === 'notEmpty'
      ? `${labelOf(c.field)} doldurulduysa`
      : `${labelOf(c.field)} = "${c.equals}"`;

  const groups = groupsOf(dep).filter((g) => g.conditions.length > 0);
  if (groups.length === 0) {
    return 'Henüz koşul yok — alan her zaman gösterilir.';
  }

  const parts = groups.map((g) => {
    const inner = g.conditions.map(describeCond).join(g.mode === 'any' ? ' VEYA ' : ' VE ');
    // Parantez yalnızca GEREKTİĞİNDE: tek koşullu grup ya da tek grup varsa gürültü olur.
    return groups.length > 1 && g.conditions.length > 1 ? `(${inner})` : inner;
  });
  return parts.join(dep?.mode === 'any' ? ' VEYA ' : ' VE ');
}

const LAUNCH_OPTION_KEYS = [
  'limit',
  'forks',
  'jobTags',
  'skipTags',
  'verbosity',
  'jobType'
] as const;
type LaunchOptionKey = (typeof LAUNCH_OPTION_KEYS)[number];
const LAUNCH_OPTION_LABELS: Record<LaunchOptionKey, string> = {
  limit: 'Limit',
  forks: 'Forks',
  jobTags: 'Job Tags',
  skipTags: 'Skip Tags',
  verbosity: 'Verbosity',
  jobType: 'Job Type'
};

export default function FieldOverridesModal({
  item,
  onClose,
  smartBaglami,
  ocoAyarYoksaAcik = false,
  ssErisimItem,
  onErisimKaydedildi
}: Readonly<{
  item: FieldOverridesModalItem;
  onClose: () => void;
  /**
   * Self Service servisi (SelfServicePage / AnsiblePage "Self Service olarak ekle"). Verilirse
   * pencerenin başında "Kimler kullanabilir?" bölümü çıkar ve Kaydet erişimi de yazar. ScaleX
   * gibi Self Service dışı çağıranlar vermez; onlarda bölüm yoktur.
   */
  ssErisimItem?: AnsibleSsItem;
  /** Erişim kaydedilince (liste yenilensin diye). */
  onErisimKaydedildi?: (item: AnsibleSsItem | null) => void;
  /**
   * Bir modülün SMART alan eşlemesine eklediği değişkenler, ÖRNEK değerleriyle
   * (ScaleX: `{{scalex.ozet}}` vb. — bkz. server/smart/metadata.cjs). Verilirse yardım
   * metninde listelenir ve "Önizle" bu bağlamla render edilir; verilmezse ekran aynen
   * bugünkü gibidir.
   */
  smartBaglami?: { ad: 'scalex'; degerler: Record<string, unknown> };
  /**
   * Kayıtta `ocoCheck` YOKSA OCO kutusu işaretli başlar. ScaleX sunucusu bu durumda kapıyı
   * AÇIK sayar (server/scalex/launch.cjs `cfg.enabled !== false`); pencere boş kutuyla açılıp
   * Kaydet'te `enabled: false` yazınca, SMART'ı tanımlamak için pencereyi açan admin prod OCO
   * kapısını farkında olmadan kapatıyordu (2026-10-16). Self Service'te ayar yoksa OCO kapalı
   * (runner `!!ocoCheck?.enabled`): orada verilmez.
   */
  ocoAyarYoksaAcik?: boolean;
}>) {
  const { onayla, onayPenceresi } = useOnay();
  const [fields, setFields] = useState<LocalFieldState[]>([]);
  const [choiceSources, setChoiceSources] = useState<ChoiceSourceInfo[]>([]);
  // Kodla bağlı alanlar (sunucu survey yanıtında kodlaBagli işaretli olanlar; ör. API Generator
  // chosen_api) — Survey Tasarımcısı'nda bunların kaynak / koşul editörü yerine not gösterilir.
  const [kodlaBagliAdlar, setKodlaBagliAdlar] = useState<Set<string>>(new Set());
  const [surveyEnabled, setSurveyEnabled] = useState(true);
  const [launchOptions, setLaunchOptions] = useState<LaunchOptions | null>(null);
  const [launchOptionOverrides, setLaunchOptionOverrides] = useState<
    Partial<Record<LaunchOptionKey, LaunchOptionOverride>>
  >({});
  const [askVariables, setAskVariables] = useState(false);
  const [rawExtraVars, setRawExtraVars] = useState('');
  const [outputFilter, setOutputFilter] = useState<OutputFilter>({ enabled: false, contains: '' });
  // Survey Tasarımcısı — yalnızca AWX'te survey KAPALIYKEN (!surveyEnabled) gösterilir.
  const [customFields, setCustomFields] = useState<SurveyField[]>([]);
  const alanId = useId();
  const [injectUserInfo, setInjectUserInfo] = useState({
    enabled: false,
    emailKey: 'email',
    usernameKey: 'username'
  });
  // Etkinse: bu servis çalıştırıldığında AWX job'ı HEMEN tetiklenmez — önce Smart'ta bir
  // talep açılır, onaylanana kadar kullanıcı "onay bekleniyor" ekranını görür (bkz.
  // server/ansible/runner.cjs POST /launch-ss ve server/smart/poller.cjs).
  const [smartApproval, setSmartApproval] = useState({
    enabled: false,
    flowKey: '',
    metadataFields: '',
    integrationKey: '',
    skipWhen: ''
  });
  // OCO Kontrolu: TEK anahtar. Production tespiti (env|ortam = prod|production) ve
  // 2 saatlik pencere kurali BILEREK kodda sabit - bir guvenlik kapisi admin ekranindan
  // gevsetilebilir olmamali (bkz. server/oco/prod-detect.cjs).
  // `environments`: OCO'nun hangi ortamlarda istenecegi.
  //   null  -> LISTE YOK: bugunku kural gecerli (yalnizca production)
  //   []    -> HICBIR ORTAM (liste yoklugundan FARKLI — admin bilerek bosaltti)
  //   [...] -> yalnizca bu ortamlar
  // Ikisini ayirmamak, hicbir ortam secmeyen bir admin'e sessizce "her prod"
  // davranisi vermek olurdu.
  const [ocoCheck, setOcoCheck] = useState<{ enabled: boolean; environments: string[] | null }>({
    enabled: false,
    environments: null
  });
  // REDDEDILEN ONERILER. Ayni oneriyi her acilista tekrar gostermek, yoneticinin
  // bilincli kararini gormezden gelmek olurdu. Sema degisikligi GEREKMEDI:
  // `ansible_ss_customizations.data` zaten serbest bicimli bir JSON blogu.
  const [dismissed, setDismissed] = useState<string[]>([]);
  const [smartMetaLoading, setSmartMetaLoading] = useState(false);
  const [smartMetaFields, setSmartMetaFields] = useState<Array<Record<string, unknown>> | null>(
    null
  );
  const [smartMetaErr, setSmartMetaErr] = useState('');
  // Onizleme (2026-09-18): ornek survey degerleri (satir basina alan: deger) -> render sonucu
  const [previewVars, setPreviewVars] = useState(
    'action: create\nenv: test\nservice: GLOMO\napplication: odeme-app-v1\nnamespace: digital-ch-test\ninput_path: /odeme/'
  );
  const [previewOut, setPreviewOut] = useState<Record<string, string> | null>(null);
  const [previewErr, setPreviewErr] = useState('');
  const [previewBusy, setPreviewBusy] = useState(false);
  async function runPreview() {
    setPreviewBusy(true);
    setPreviewErr('');
    setPreviewOut(null);
    try {
      const extraVars: Record<string, unknown> = {};
      for (const line of previewVars.split('\n')) {
        const i = line.indexOf(':');
        if (i < 0) {
          continue;
        }
        const k = line.slice(0, i).trim();
        const v = line.slice(i + 1).trim();
        if (k) {
          extraVars[k] = v.includes(',') && /path/i.test(k) ? v.split(',').map((x) => x.trim()) : v;
        }
      }
      const r = await ansibleApi.smartMetadataPreview({
        metadataFields: smartApproval.metadataFields,
        extraVars,
        templateName: item.title,
        ...(smartBaglami ? { [smartBaglami.ad]: smartBaglami.degerler } : {})
      });
      if (r.ok && r.metadata) {
        setPreviewOut(r.metadata);
      } else {
        setPreviewErr(r.message || 'Önizleme alınamadı.');
      }
    } catch (e: unknown) {
      setPreviewErr(e instanceof Error ? e.message : String(e));
    } finally {
      setPreviewBusy(false);
    }
  }
  const [loading, setLoading] = useState(true);
  // KAYIT KILIDI (2026-09-16 olayi): mevcut ayarlar okunamadiysa ekran BOS acilir ve
  // "Kaydet" o bos hali DB'ye yazar - ayarlar "kaybolur". Okuma basarisizsa kaydetme kapali.
  const [loadFailed, setLoadFailed] = useState(false);
  const [history, setHistory] = useState<CustomizationHistoryItem[] | null>(null);
  const [historyErr, setHistoryErr] = useState('');
  const [historyOpen, setHistoryOpen] = useState(false);
  const [restoring, setRestoring] = useState<number | null>(null);
  const [reloadTick, setReloadTick] = useState(0);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');
  // Erisim: acilistaki hal saklanir; Kaydet yalniz DEGISTIYSE erisim ucunu cagirir.
  const erisimIlk = useMemo(
    () =>
      ssErisimItem
        ? { mode: ssErisimModu(ssErisimItem), groups: ssErisimItem.accessGroups || [] }
        : null,
    [ssErisimItem]
  );
  const [erisim, setErisim] = useState<{ mode: SsErisimModu; groups: string[] } | null>(erisimIlk);
  const erisimDegisti =
    !!erisim &&
    !!erisimIlk &&
    (erisim.mode !== erisimIlk.mode || erisim.groups.join('\n') !== erisimIlk.groups.join('\n'));

  // Kaynak listesi okunamazsa bağlama kutusu sebepsiz kaybolmaz.
  const [kaynakHatasi, setKaynakHatasi] = useState<string | null>(null);
  const kaynaklariOku = useCallback(async () => {
    setKaynakHatasi(null);
    try {
      const r = await ansibleApi.choiceSources();
      if (!r.ok) {
        throw new Error(r.message || 'Sunucu hatası.');
      }
      setChoiceSources(r.sources || []);
    } catch (e: unknown) {
      setKaynakHatasi(e instanceof Error ? e.message : String(e));
    }
  }, []);
  useAsyncEffect(async () => {
    await kaynaklariOku();
  }, [kaynaklariOku]);

  useEffect(() => {
    Promise.all([
      ansibleApi.surveySpecAdmin(item.awxServerId, item.awxTemplateId),
      ansibleApi.getCustomization(item.awxServerId, item.awxTemplateId).catch((e: unknown) => ({
        ok: false,
        message: e instanceof Error ? e.message : String(e),
        customization: {
          fieldOverrides: [],
          rawExtraVars: '',
          launchOptionOverrides: {}
        } as FieldCustomization
      }))
    ])
      .then(([specRes, customRes]) => {
        if (!specRes.ok) {
          setErr(specRes.message || 'Alanlar yüklenemedi.');
          return;
        }
        if (customRes.ok) {
          setLoadFailed(false);
        } else {
          // Kaydetme KILITLI: bos ekranla mevcut ayari ezmek yerine kullaniciya soyle.
          setLoadFailed(true);
          setErr(
            `Mevcut ayarlar okunamadı (${customRes.message || 'sunucu hatası'}). Kaydetme kilitlendi — sayfayı yenileyip tekrar deneyin; mevcut ayarlar silinmedi.`
          );
        }
        setSurveyEnabled(specRes.surveyEnabled);
        setKodlaBagliAdlar(
          new Set((specRes.fields || []).filter((f) => f.kodlaBagli).map((f) => f.name))
        );
        setLaunchOptions(specRes.launchOptions);
        setAskVariables(specRes.askVariables);
        const existingOverrides = customRes.ok ? customRes.customization?.fieldOverrides || [] : [];
        setFields(
          (specRes.fields || []).map((f) => {
            const hasExistingOverride = existingOverrides.some((o) => o.fieldName === f.name);
            // Hassas (password-type) bir alan İLK KEZ yapılandırılıyorsa (henüz kayıtlı
            // override'ı yoksa) gizlemeyi ÖNERİRİZ (zorunlu kılmadan) — diğer tipler ve
            // zaten yapılandırılmış alanlar mevcut/varsayılan durumunu korur.
            const suggestHidden = f.type === 'password' && !hasExistingOverride;
            const existing = existingOverrides.find((o) => o.fieldName === f.name);
            return {
              name: f.name,
              label: f.label,
              // Kaynağa bağlı alan sunucudan 'multiplechoice' gelir; admin ekranı AWX'teki
              // asıl tipi (metin) bilmeli ki kaynak kapatılınca doğru davransın.
              type:
                (existing?.choicesSource?.source || f.kodlaBagli) && f.type === 'multiplechoice'
                  ? 'text'
                  : f.type,
              required: f.required,
              description: f.description,
              defaultValue: f.defaultValue || '',
              hidden: f.kodlaBagli ? false : suggestHidden ? true : f.hidden,
              choicesSource: existing?.choicesSource?.source ? existing.choicesSource : undefined,
              kodlaBagli: !!f.kodlaBagli
            };
          })
        );
        if (customRes.ok) {
          setRawExtraVars(customRes.customization?.rawExtraVars || '');
          setLaunchOptionOverrides(customRes.customization?.launchOptionOverrides || {});
          setOutputFilter(
            customRes.customization?.outputFilter || { enabled: false, contains: '' }
          );
          setCustomFields(
            (customRes.customization?.customSurveyFields || []).map(normalizeCustomField)
          );
          const inj = customRes.customization?.injectUserInfo;
          setInjectUserInfo({
            enabled: !!inj?.enabled,
            emailKey: inj?.emailKey || 'email',
            usernameKey: inj?.usernameKey || 'username'
          });
          setOcoCheck({
            enabled: ocoAyarYoksaAcik
              ? customRes.customization?.ocoCheck?.enabled !== false
              : !!customRes.customization?.ocoCheck?.enabled,
            environments: Array.isArray(customRes.customization?.ocoCheck?.environments)
              ? customRes.customization.ocoCheck.environments
              : null
          });
          setDismissed(
            Array.isArray(customRes.customization?.dismissedSuggestions)
              ? customRes.customization.dismissedSuggestions
              : []
          );
          const smartOv = customRes.customization?.smartApproval;
          setSmartApproval({
            enabled: !!smartOv?.enabled,
            flowKey: smartOv?.flowKey || '',
            metadataFields: smartOv?.metadataFields || '',
            integrationKey: smartOv?.integrationKey || '',
            skipWhen: smartOv?.skipWhen || ''
          });
        }
      })
      .catch((e) => setErr(e instanceof Error ? e.message : String(e)))
      .finally(() => setLoading(false));
  }, [item, reloadTick, ocoAyarYoksaAcik]);

  // OKUNAMADI != YOK: hata "kayıtlı geçmiş yok" diye gosterilmez (kaybolan ayarin yedegi yok sanilirdi).
  async function loadHistory() {
    setHistoryErr('');
    try {
      const r = await ansibleApi.customizationHistory(item.awxServerId, item.awxTemplateId);
      if (r.ok) {
        setHistory(r.items);
      } else {
        setHistoryErr(r.message || 'Geçmiş listesi alınamadı.');
      }
    } catch (e) {
      setHistoryErr(e instanceof Error ? e.message : String(e));
    }
  }
  async function restore(h: CustomizationHistoryItem) {
    if (
      !(await onayla({
        baslik: 'Sürümü geri yükle',
        metin: `${fmtWhen(h.savedAt)} tarihli sürümü geri yüklemek istiyor musunuz? Mevcut hâl de geçmişe yazılır.`,
        onayMetni: 'Geri yükle'
      }))
    ) {
      return;
    }
    setRestoring(h.id);
    setErr('');
    try {
      const r = await ansibleApi.restoreCustomization(item.awxServerId, item.awxTemplateId, h.id);
      if (!r.ok) {
        setErr(r.message || 'Geri yükleme başarısız.');
        return;
      }
      setHistory(null);
      setHistoryOpen(false);
      setLoading(true);
      setReloadTick((t) => t + 1);
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setRestoring(null);
    }
  }

  // ÖNERİLER — hesaplanır, ASLA kendiliğinden uygulanmaz.
  //
  // Şablon Self Service'e eklendiğinde bu panel zaten otomatik açılıyor ama içi
  // tamamen BOŞ geliyordu: hiçbir onay kapısı bağlanmamış oluyor ve bunu kimse fark
  // etmiyordu. Motor kanıta bakar (şablon adı, alan adları, mevcut yapılandırma) ve
  // her öneriyi GEREKÇESİYLE sunar.
  //
  // NEDEN OTOMATİK UYGULANMIYOR: `smartApproval`ı sessizce açmak prod'da `apply`
  // yolunu fail-closed KAPATIR (SMART yapılandırılmadan iş başlamaz) — "yardım"
  // niyetiyle çalışan bir akışı durdurmuş olurduk.
  const suggestions: SurveySuggestion[] = useMemo(
    () =>
      buildSuggestions({
        templateName: item.title,
        // AWX survey alanları ve tasarımcı alanları BİRLİKTE: şablonun hangisini
        // kullandığı önerinin geçerliliğini değiştirmez.
        fieldNames: [...fields.map((f) => f.name), ...customFields.map((f) => f.name)],
        visiblePasswordFields: [
          ...fields.filter((f) => f.type === 'password' && !f.hidden).map((f) => f.name),
          ...customFields.filter((f) => f.type === 'password' && !f.hidden).map((f) => f.name)
        ],
        ocoEnabled: ocoCheck.enabled,
        smartEnabled: smartApproval.enabled,
        injectUserInfoEnabled: injectUserInfo.enabled,
        dismissed
      }),
    [item.title, fields, customFields, ocoCheck, smartApproval, injectUserInfo, dismissed]
  );

  function applySuggestion(s: SurveySuggestion) {
    switch (s.patch.kind) {
      case 'ocoCheck':
        setOcoCheck((prev) => ({ ...prev, enabled: true }));
        break;
      case 'smartApproval':
        setSmartApproval((prev) => ({ ...prev, enabled: true }));
        break;
      case 'injectUserInfo':
        setInjectUserInfo((prev) => ({ ...prev, enabled: true }));
        break;
      case 'hideField': {
        const n = s.patch.fieldName;
        setFields((prev) => prev.map((f) => (f.name === n ? { ...f, hidden: true } : f)));
        setCustomFields((prev) => prev.map((f) => (f.name === n ? { ...f, hidden: true } : f)));
        break;
      }
    }
  }

  function dismissSuggestion(id: string) {
    setDismissed((prev) => (prev.includes(id) ? prev : [...prev, id]));
  }

  function updateField(name: string, patch: Partial<LocalFieldState>) {
    setFields((prev) => prev.map((f) => (f.name === name ? { ...f, ...patch } : f)));
  }

  function updateLaunchOption(key: LaunchOptionKey, patch: Partial<LaunchOptionOverride>) {
    setLaunchOptionOverrides((prev) => ({ ...prev, [key]: { ...prev[key], ...patch } }));
  }

  // "Alan Ekle" -> yeni bos alan gorunur alana kaydirilir ve ilk kutusu odaklanir
  // (kullanici, 2026-09-16: eklenen alan asagida kaliyor, bulmak icin kaydirmak gerekiyordu).
  const scrollToNewField = useRef(false);
  const lastFieldRef = useRef<HTMLDivElement | null>(null);
  function addCustomField() {
    scrollToNewField.current = true;
    setCustomFields((prev) => [...prev, { ...EMPTY_CUSTOM_FIELD }]);
  }
  useEffect(() => {
    if (!scrollToNewField.current) {
      return;
    }
    scrollToNewField.current = false;
    const el = lastFieldRef.current;
    if (!el) {
      return;
    }
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    const input = el.querySelector<HTMLInputElement>('input[type="text"], input:not([type])');
    if (input) {
      setTimeout(() => input.focus(), 250);
    }
  }, [customFields.length]);

  // HATALAR TOAST OLARAK (kullanici, 2026-09-16): pencerenin en ustundeki kirmizi kutu
  // asagida calisirken gorunmuyordu. Hata pencerenin ustunde ayri bir bildirim olarak
  // cikar ve kendiliginden kaybolur. Yalniz "kaydetme kilitli" uyarisi kalici kalir.
  useEffect(() => {
    if (err && !loadFailed) {
      toast.error(err, 8000);
    }
  }, [err, loadFailed]);
  function updateCustomField(index: number, patch: Partial<SurveyField>) {
    setCustomFields((prev) => prev.map((f, i) => (i === index ? { ...f, ...patch } : f)));
  }
  function removeCustomField(index: number) {
    setCustomFields((prev) => prev.filter((_, i) => i !== index));
  }
  // Alan sırası aynen render sırası (customFields dizisinin sırası) — sürükle-bırak yerine
  // basit yukarı/aşağı taşıma, komşu iki elemanı yer değiştirir.
  function moveCustomField(index: number, direction: -1 | 1) {
    setCustomFields((prev) => {
      const target = index + direction;
      if (target < 0 || target >= prev.length) {
        return prev;
      }
      const next = [...prev];
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  }

  function addChoice(fieldIndex: number) {
    setCustomFields((prev) =>
      prev.map((f, i) => (i === fieldIndex ? { ...f, choices: [...f.choices, ''] } : f))
    );
  }
  // Secenegin DEGERI degisirse, o degere bagli gorunen-ad kaydı da (choiceLabels'ta)
  // eski anahtardan yeni anahtara TASINIR — aksi halde kullanici deger'i duzeltince
  // girdigi gorunen ad sessizce kaybolurdu (choiceLabels degeri anahtar olarak kullanir).
  function updateChoiceValue(fieldIndex: number, choiceIndex: number, newValue: string) {
    setCustomFields((prev) =>
      prev.map((f, i) => {
        if (i !== fieldIndex) {
          return f;
        }
        const oldValue = f.choices[choiceIndex];
        const choices = f.choices.map((c, ci) => (ci === choiceIndex ? newValue : c));
        const choiceLabels = { ...f.choiceLabels };
        if (oldValue in choiceLabels) {
          choiceLabels[newValue] = choiceLabels[oldValue];
          delete choiceLabels[oldValue];
        }
        return { ...f, choices, choiceLabels };
      })
    );
  }
  function updateChoiceLabel(fieldIndex: number, choiceIndex: number, newLabel: string) {
    setCustomFields((prev) =>
      prev.map((f, i) => {
        if (i !== fieldIndex) {
          return f;
        }
        const value = f.choices[choiceIndex];
        return { ...f, choiceLabels: { ...f.choiceLabels, [value]: newLabel } };
      })
    );
  }
  function removeChoice(fieldIndex: number, choiceIndex: number) {
    setCustomFields((prev) =>
      prev.map((f, i) => {
        if (i !== fieldIndex) {
          return f;
        }
        const value = f.choices[choiceIndex];
        const choiceLabels = { ...f.choiceLabels };
        delete choiceLabels[value];
        return { ...f, choices: f.choices.filter((_, ci) => ci !== choiceIndex), choiceLabels };
      })
    );
  }

  // Backend'deki (POST /ss/custom) kurallarla BİREBİR aynı ön-doğrulama.
  const customFieldNames = customFields.map((f) => f.name.trim());
  const invalidCustomField = customFields.find((f) => !f.name.trim() || !f.label.trim());
  const invalidCustomName = customFields.find(
    (f) => f.name.trim() && !/^[A-Za-z_]\w*$/.test(f.name.trim())
  );
  const duplicateCustomName = customFieldNames.find(
    (n, i) => n && customFieldNames.indexOf(n) !== i
  );
  const invalidCustomHidden = customFields.find((f) => f.hidden && !f.defaultValue.trim());
  const invalidCustomChoices = customFields.find(
    (f) =>
      (f.type === 'multiplechoice' || f.type === 'multiselect') &&
      !f.choicesSource?.source &&
      f.choices.filter((c) => c.trim()).length === 0
  );
  // Kaynağa bağlı alanların zorunlu parametreleri bir form alanına bağlanmış olmalı.
  const unboundSourceParam = [...fields, ...customFields].find((f) => {
    const cs = f.choicesSource;
    if (!cs?.source) {
      return false;
    }
    const info = choiceSources.find((x) => x.name === cs.source);
    return (info?.params || []).some((p) => p.required && !(cs.params || {})[p.name]);
  });
  const invalidDependsOn = customFields.find((f) => {
    if (f.dependsOn === undefined) {
      return false;
    }
    const groups = groupsOf(f.dependsOn);
    // Bos bir grup tek basina "kosul var" saymaz — sunucu tarafi da ayni sekilde reddeder.
    const conditions = groups.flatMap((g) => g.conditions);
    if (conditions.length === 0) {
      return true;
    }
    if (groups.some((g) => g.conditions.length === 0)) {
      return true;
    }
    return conditions.some((c) => {
      const parentName = (c.field || '').trim();
      if (!parentName || parentName === f.name.trim()) {
        return true;
      }
      return !customFields.some((o) => o !== f && o.name.trim() === parentName);
    });
  });

  const EMPTY_CONDITION: SurveyFieldCondition = { field: '', equals: '', operator: 'equals' };

  /** Bir alanin gruplarini tek yerden gunceller — tum kosul islemleri buradan gecer. */
  function patchGroups(
    fieldIndex: number,
    fn: (groups: SurveyFieldConditionGroup[]) => SurveyFieldConditionGroup[]
  ) {
    setCustomFields((prev) =>
      prev.map((f, i) => {
        if (i !== fieldIndex || !f.dependsOn) {
          return f;
        }
        return { ...f, dependsOn: { ...f.dependsOn, groups: fn(groupsOf(f.dependsOn)) } };
      })
    );
  }

  function addCondition(fieldIndex: number, groupIndex: number) {
    patchGroups(fieldIndex, (gs) =>
      gs.map((g, gi) =>
        gi === groupIndex ? { ...g, conditions: [...g.conditions, { ...EMPTY_CONDITION }] } : g
      )
    );
  }
  function updateCondition(
    fieldIndex: number,
    groupIndex: number,
    condIndex: number,
    patch: Partial<SurveyFieldCondition>
  ) {
    patchGroups(fieldIndex, (gs) =>
      gs.map((g, gi) =>
        gi === groupIndex
          ? {
              ...g,
              conditions: g.conditions.map((c, ci) => (ci === condIndex ? { ...c, ...patch } : c))
            }
          : g
      )
    );
  }
  function removeCondition(fieldIndex: number, groupIndex: number, condIndex: number) {
    patchGroups(fieldIndex, (gs) =>
      gs
        .map((g, gi) =>
          gi === groupIndex
            ? { ...g, conditions: g.conditions.filter((_, ci) => ci !== condIndex) }
            : g
        )
        // Son kosulu silinen grup kendiliginden kalkar; tek grup kaldiysa korunur ki
        // "Koşullu göster" isaretliyken hic grup kalmasin.
        .filter((g, gi) => g.conditions.length > 0 || gs.length === 1 || gi !== groupIndex)
    );
  }
  function addGroup(fieldIndex: number) {
    patchGroups(fieldIndex, (gs) => [...gs, { mode: 'any', conditions: [{ ...EMPTY_CONDITION }] }]);
  }
  function removeGroup(fieldIndex: number, groupIndex: number) {
    patchGroups(fieldIndex, (gs) =>
      gs.length <= 1 ? gs : gs.filter((_, gi) => gi !== groupIndex)
    );
  }
  function setGroupMode(fieldIndex: number, groupIndex: number, mode: 'all' | 'any') {
    patchGroups(fieldIndex, (gs) => gs.map((g, gi) => (gi === groupIndex ? { ...g, mode } : g)));
  }

  function applyMetadataTemplate() {
    if (!smartMetaFields || smartMetaFields.length === 0) {
      return;
    }
    setSmartApproval((s) => ({ ...s, metadataFields: buildMetadataTemplate(smartMetaFields) }));
  }

  async function fetchSmartMetadata() {
    const flowKey = smartApproval.flowKey.trim();
    if (!flowKey) {
      return;
    }
    setSmartMetaLoading(true);
    setSmartMetaErr('');
    setSmartMetaFields(null);
    try {
      const res = await ansibleApi.smartFlowMetadata(flowKey);
      if (res.ok) {
        setSmartMetaFields(res.fields || []);
      } else {
        setSmartMetaErr(res.message || 'Metadata alınamadı.');
      }
    } catch (e) {
      setSmartMetaErr(e instanceof Error ? e.message : 'Metadata alınamadı.');
    } finally {
      setSmartMetaLoading(false);
    }
  }

  // Backend kuralıyla birebir aynı client-side ön-doğrulama: HANGİ ALAN OLURSA OLSUN
  // (zorunlu dahil) gizlenebilir, YETER Kİ çözümlenebilir (boş olmayan) bir varsayılan
  // değeri olsun. Aynı kural built-in launch seçenekleri için de geçerli.
  const invalidHidden = fields.find((f) => f.hidden && !f.defaultValue.trim());
  const invalidLaunchOption = LAUNCH_OPTION_KEYS.find((k) => {
    const ov = launchOptionOverrides[k];
    return ov?.hidden && !(ov.default || '').trim();
  });
  const invalidOutputFilter = outputFilter.enabled && !outputFilter.contains.trim();
  const invalidSmartApproval = smartApproval.enabled && !smartApproval.flowKey.trim();

  async function save() {
    if (erisim && erisim.mode === 'ekipler' && erisim.groups.length === 0) {
      setErr(
        '"Seçili ekipler" seçili ama hiç ekip eklenmedi — en az bir LDAP grubu ekleyin ya da başka bir seçenek seçin.'
      );
      return;
    }
    if (invalidHidden) {
      setErr(
        `"${invalidHidden.label}" gizli ama varsayılan değeri yok — önce bir varsayılan değer girin.`
      );
      return;
    }
    if (invalidLaunchOption) {
      setErr(
        `"${LAUNCH_OPTION_LABELS[invalidLaunchOption]}" gizli ama varsayılan değeri yok — önce bir varsayılan değer girin.`
      );
      return;
    }
    if (invalidOutputFilter) {
      setErr(
        'Çıktı filtresi etkin ama aranacak metin boş — bir metin girin veya filtreyi kapatın.'
      );
      return;
    }
    if (invalidSmartApproval) {
      setErr('Smart onayı etkin ama Flow Key boş — bir Flow Key girin veya Smart onayını kapatın.');
      return;
    }
    if (invalidCustomField) {
      setErr('Her özel survey alanının bir değişken adı ve görünen adı olmalı.');
      return;
    }
    if (invalidCustomName) {
      setErr(
        `Geçersiz değişken adı: "${invalidCustomName.name}" — yalnızca harf, rakam, alt çizgi içerebilir ve rakamla başlayamaz.`
      );
      return;
    }
    if (duplicateCustomName) {
      setErr(`Değişken adı tekrar ediyor: "${duplicateCustomName}"`);
      return;
    }
    if (invalidCustomHidden) {
      setErr(
        `"${invalidCustomHidden.label}" gizli ama varsayılan değeri yok — önce bir varsayılan değer girin.`
      );
      return;
    }
    if (invalidCustomChoices) {
      setErr(`"${invalidCustomChoices.label}" bir seçim alanı ama hiç seçeneği yok.`);
      return;
    }
    if (unboundSourceParam) {
      setErr(
        `"${unboundSourceParam.label || unboundSourceParam.name}" seçenek kaynağının zorunlu parametresi bir form alanına bağlanmamış.`
      );
      return;
    }
    if (invalidDependsOn) {
      setErr(
        `"${invalidDependsOn.label || invalidDependsOn.name}" için geçerli bir koşul alanı seçin.`
      );
      return;
    }
    setSaving(true);
    setErr('');
    try {
      const fieldOverrides: FieldOverride[] = fields.map((f) => ({
        fieldName: f.name,
        label: f.label,
        defaultValue: f.defaultValue,
        hidden: f.hidden,
        ...(f.choicesSource?.source ? { choicesSource: f.choicesSource } : {})
      }));
      const r = await ansibleApi.saveCustomization(item.awxServerId, item.awxTemplateId, {
        fieldOverrides,
        rawExtraVars: rawExtraVars.trim() || undefined,
        launchOptionOverrides,
        outputFilter: outputFilter.enabled ? outputFilter : { enabled: false, contains: '' },
        customSurveyFields: customFields.map((f) => ({
          ...f,
          name: f.name.trim(),
          label: f.label.trim()
        })),
        injectUserInfo: {
          enabled: injectUserInfo.enabled,
          emailKey: injectUserInfo.emailKey.trim() || 'email',
          usernameKey: injectUserInfo.usernameKey.trim() || 'username'
        },
        ocoCheck: {
          enabled: ocoCheck.enabled,
          // Liste YOKSA alani hic gondermiyoruz: `undefined` ile `[]` ayni sey
          // degil ve sunucu bu ikisini farkli yorumluyor.
          ...(ocoCheck.environments ? { environments: ocoCheck.environments } : {})
        },
        // Reddedilen oneriler de saklanir; aksi halde yoneticinin karari her
        // acilista sifirlanir ve panel gurultuye donusur.
        dismissedSuggestions: dismissed,
        smartApproval: {
          enabled: smartApproval.enabled,
          flowKey: smartApproval.flowKey.trim(),
          metadataFields: smartApproval.metadataFields.trim() || undefined,
          integrationKey: smartApproval.integrationKey.trim() || undefined,
          skipWhen: smartApproval.skipWhen.trim() || undefined
        }
      });
      if (!r.ok) {
        setErr(r.message || 'Kaydedilemedi.');
        return;
      }
      if (ssErisimItem && erisim && erisimDegisti) {
        // Alan ayarlari yazildi; erisim ayri uca gider. Duserse pencere ACIK kalir ve neyin
        // kaydedilip neyin kaydedilmedigi soylenir (yari kayit sessiz kalmasin).
        const a = await ansibleApi.saveSsAccess(ssErisimItem.id, erisim).catch((e: unknown) => ({
          ok: false,
          message: e instanceof Error ? e.message : String(e),
          item: null
        }));
        if (!a.ok) {
          setErr(
            `Alan ayarları kaydedildi, erişim kaydedilemedi: ${a.message || 'bilinmeyen hata'}`
          );
          return;
        }
        onErisimKaydedildi?.(a.item || null);
      }
      onClose();
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  }

  const enabledLaunchOptionKeys = launchOptions
    ? LAUNCH_OPTION_KEYS.filter((k) => launchOptions[k].enabled)
    : [];

  return (
    <Modal
      open
      onClose={onClose}
      title="Alanları Yönet"
      subtitle={item.title}
      icon={AdjustmentsHorizontalIcon}
      // Genis pencere (kullanici, 2026-09-18: "kucucuk bir alanda calisiyormus gibi") - alan
      // listesi, kosullar ve Smart eslemesi yan yana rahat siğsin
      size="wide"
      footer={
        <>
          <button onClick={onClose} className="btn-secondary">
            Kapat
          </button>
          {!loading && (
            <button
              onClick={save}
              disabled={saving || loadFailed}
              className="btn-primary"
              title={loadFailed ? 'Mevcut ayarlar okunamadığı için kaydetme kilitli' : undefined}
            >
              {saving ? 'Kaydediliyor...' : loadFailed ? 'Kaydet (kilitli)' : 'Kaydet'}
            </button>
          )}
        </>
      }
    >
      {onayPenceresi}
      <div className="space-y-4">
        {ssErisimItem && erisim && (
          <SsErisimBolumu
            mode={erisim.mode}
            groups={erisim.groups}
            onChange={setErisim}
            bozuk={!!ssErisimItem.accessGroupsBozuk}
          />
        )}
        {/* GECMIS SURUMLER (2026-09-16): her kayittan onceki hal saklanir; tek tikla geri yukleme. */}
        {!loading && (
          <details
            open={historyOpen}
            onToggle={(e) => {
              const o = e.currentTarget.open;
              setHistoryOpen(o);
              if (o && history === null) {
                void loadHistory();
              }
            }}
            className="rounded-xl border border-[var(--border)] px-3 py-2"
          >
            <summary className="cursor-pointer select-none text-xs font-semibold text-[var(--text-secondary)]">
              Geçmiş sürümler — bir ayar kaybolduysa buradan geri yükleyin
            </summary>
            <div className="mt-2 space-y-1">
              {historyErr && (
                <LoadError
                  compact
                  title="Geçmiş sürümler okunamadı"
                  message={historyErr}
                  onRetry={() => void loadHistory()}
                />
              )}
              {history === null && !historyErr && <LoadingLogo compact />}
              {history?.length === 0 && (
                <p className="text-[11px] text-[var(--text-muted)]">
                  Bu servis için kayıtlı geçmiş yok (geçmiş, bu sürümden sonraki her kayıtta
                  birikir).
                </p>
              )}
              {history?.map((h) => (
                <div
                  key={h.id}
                  className="flex items-center justify-between gap-2 text-[11px] border-t border-[var(--border-subtle)] py-1"
                >
                  <span className="min-w-0">
                    <b>{fmtWhen(h.savedAt)}</b>
                    {h.savedBy ? ` · ${h.savedBy}` : ''}
                    {h.reason && h.reason !== 'save' ? ` · ${h.reason}` : ''}
                    {' · '}
                    {h.customSurveyFields} tasarımcı alanı, {h.fieldOverrides} AWX alan ayarı
                    {h.smart ? ' · Smart' : ''}
                    {h.oco ? ' · OCO' : ''}
                    {h.customFieldNames.length > 0 && (
                      <span
                        className="block font-mono text-[10px] text-[var(--text-muted)] truncate"
                        title={h.customFieldNames.join(', ')}
                      >
                        {h.customFieldNames.join(', ')}
                      </span>
                    )}
                  </span>
                  <button
                    type="button"
                    onClick={() => restore(h)}
                    disabled={restoring !== null}
                    className="shrink-0 px-2 py-1 rounded-lg border border-[var(--border)] hover:bg-[var(--bg-elevated)]"
                  >
                    {restoring === h.id ? 'Yükleniyor…' : 'Geri yükle'}
                  </button>
                </div>
              ))}
            </div>
          </details>
        )}
        {err && loadFailed && (
          <div className="text-sm text-red-600 bg-red-50 border border-red-100 rounded-xl px-3 py-2">
            {err}
          </div>
        )}

        {/* ÖNERİ PANELİ. Kaydedilmeden hiçbir şey değişmez: "Uygula" yalnızca
            formu doldurur, yönetici yine Kaydet'e basar. */}
        {!loading && suggestions.length > 0 && (
          <div className="rounded-xl border border-[var(--accent)] bg-[var(--accent-bg)] p-3 space-y-2">
            <p className="text-xs font-semibold text-[var(--text-primary)] flex items-center gap-1.5">
              <SparklesIcon className="w-3.5 h-3.5" />
              {suggestions.length} yapılandırma önerisi
            </p>
            {suggestions.map((s) => (
              <div
                key={s.id}
                className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border)] p-2.5"
              >
                <p className="text-xs font-medium text-[var(--text-primary)]">{s.title}</p>
                {/* GEREKÇE ZORUNLU: "şuna benziyor" demek yetmez, yönetici kararı
                    kanıta bakarak verir. */}
                <p className="mt-0.5 text-xs text-[var(--text-muted)]">{s.why}</p>
                <div className="mt-1.5 flex gap-2">
                  <button
                    type="button"
                    onClick={() => applySuggestion(s)}
                    className="btn-secondary text-xs"
                  >
                    Uygula
                  </button>
                  <button
                    type="button"
                    onClick={() => dismissSuggestion(s.id)}
                    className="text-xs text-[var(--text-muted)] hover:underline"
                  >
                    Bu şablonda önerme
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {kaynakHatasi && (
          <LoadError
            compact
            title="Seçenek kaynakları okunamadı; kayıtlı bağlantılar korunur ama değiştirilemez"
            message={kaynakHatasi}
            onRetry={() => void kaynaklariOku()}
            testId="secenek-kaynagi-hatasi"
          />
        )}

        {loading ? (
          <div className="flex items-center justify-center h-20">
            <div className="w-5 h-5 border-2 border-[var(--accent)] border-t-transparent rounded-full animate-spin" />
          </div>
        ) : surveyEnabled ? (
          fields.length === 0 ? (
            <p className="text-sm text-[var(--text-secondary)] text-center py-4">
              Bu template için tanımlı bir alan yok.
            </p>
          ) : (
            <div className="space-y-3">
              {fields.map((f) => (
                <div key={f.name} className="border border-[var(--border)] rounded-xl p-3">
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <span className="text-sm font-semibold text-[var(--text-primary)] flex items-center gap-1.5">
                      {f.label}
                      {f.required && (
                        <span className="text-[10px] text-red-500 font-normal">zorunlu</span>
                      )}
                      {f.type === 'password' && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200 flex items-center gap-1">
                          <ShieldExclamationIcon className="w-3 h-3" /> Hassas
                        </span>
                      )}
                    </span>
                    <label className="flex items-center gap-2 text-xs text-[var(--text-secondary)] cursor-pointer flex-shrink-0">
                      <span>Kullanıcıya göster</span>
                      <input
                        type="checkbox"
                        checked={!f.hidden}
                        disabled={f.kodlaBagli}
                        onChange={(e) => updateField(f.name, { hidden: !e.target.checked })}
                      />
                    </label>
                  </div>
                  {f.description && (
                    <p className="text-xs text-[var(--text-muted)] mb-1.5">{f.description}</p>
                  )}
                  {f.kodlaBagli ? (
                    <p
                      className="text-xs text-[var(--text-secondary)]"
                      data-testid="kodla-bagli-alan"
                    >
                      Bu alan kodla bağlı: işlem rate limit değiştirme ya da okuma seçildiğinde
                      gösterilir ve API Generator envanterindeki API konfigürasyonlarından seçilir
                      (serbest metin girilemez). Seçenek kaynağı ve görünürlük burada
                      değiştirilemez.
                    </p>
                  ) : f.hidden ? (
                    <div>
                      <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1 flex items-center gap-1">
                        <LockClosedIcon className="w-3 h-3" />
                        Varsayılan Değer (zorunlu — kullanıcı bu alanı görmeyecek)
                      </label>
                      <TextInput
                        type={f.type === 'password' ? 'password' : 'text'}
                        error={!f.defaultValue.trim()}
                        value={f.defaultValue}
                        onChange={(e) => updateField(f.name, { defaultValue: e.target.value })}
                        autoComplete="off"
                      />
                      <p className="text-xs text-[var(--text-muted)] mt-1">
                        {f.required
                          ? "Bu alan AWX'te zorunlu — kullanıcı görmeyecek, launch bu değerle yapılacak."
                          : 'Kullanıcı bu alanı görmeyecek, launch bu değerle yapılacak.'}
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      <p className="text-xs text-emerald-600">
                        {f.required
                          ? 'Zorunlu bir alan — kullanıcıya gösterilecek, değer girmesi istenecek.'
                          : 'Bu alan kullanıcıya opsiyonel olarak gösterilecek.'}
                      </p>
                      {SOURCE_BINDABLE_AWX.has(f.type) && choiceSources.length > 0 && (
                        <ChoicesSourceEditor
                          value={f.choicesSource}
                          sources={choiceSources}
                          fieldNames={fields.map((x) => x.name)}
                          selfName={f.name}
                          onChange={(v) => updateField(f.name, { choicesSource: v })}
                        />
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )
        ) : (
          <div className="space-y-3">
            <div className="flex items-start gap-2 bg-amber-50 border border-amber-100 rounded-xl p-3 text-sm text-amber-800">
              <ShieldExclamationIcon className="w-4 h-4 flex-shrink-0 mt-0.5" />
              <span>
                Bu template'te AWX survey <strong>kapalı</strong> — AWX'in kendi soruları launch'ta
                sorulmaz. Aşağıda kendi survey'inizi tasarlayıp değerleri extra_vars üzerinden AWX'e
                iletebilirsiniz; hiçbir alan eklemezseniz (mevcut davranış) kullanıcıya hiçbir şey
                sorulmaz.
              </span>
            </div>

            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold text-[var(--text-secondary)] flex items-center gap-1.5">
                <SparklesIcon className="w-3.5 h-3.5" /> Survey Tasarımcısı
              </p>
              <button
                onClick={addCustomField}
                className="flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg bg-[var(--accent)] text-white hover:opacity-90 transition-opacity"
              >
                <PlusIcon className="w-3.5 h-3.5" /> Alan Ekle
              </button>
            </div>

            {customFields.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)] text-center py-3 border border-dashed border-[var(--border)] rounded-xl">
                Henüz özel alan yok — "Alan Ekle" ile başlayın.
              </p>
            ) : (
              customFields.map((f, i) => {
                const isChoiceType = f.type === 'multiplechoice' || f.type === 'multiselect';
                return (
                  <div
                    key={i}
                    ref={i === customFields.length - 1 ? lastFieldRef : undefined}
                    className="border border-[var(--border)] rounded-xl p-3 space-y-2"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-semibold text-[var(--text-muted)]">
                        Alan {i + 1}
                      </span>
                      <div className="flex items-center gap-1">
                        <button
                          onClick={() => moveCustomField(i, -1)}
                          disabled={i === 0}
                          className="p-1 rounded-lg border border-[var(--border)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-30 disabled:cursor-not-allowed"
                          title="Yukarı taşı"
                        >
                          <ArrowUpIcon className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => moveCustomField(i, 1)}
                          disabled={i === customFields.length - 1}
                          className="p-1 rounded-lg border border-[var(--border)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-30 disabled:cursor-not-allowed"
                          title="Aşağı taşı"
                        >
                          <ArrowDownIcon className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label
                          htmlFor={`${alanId}-ozel-${i}-ad`}
                          className="block text-[11px] font-semibold text-[var(--text-secondary)] mb-1"
                        >
                          Görünen Ad (label)
                        </label>
                        <TextInput
                          id={`${alanId}-ozel-${i}-ad`}
                          value={f.label}
                          error={!f.label.trim()}
                          placeholder="ör. Hedef Ortam"
                          onChange={(e) => updateCustomField(i, { label: e.target.value })}
                        />
                      </div>
                      <div>
                        <label
                          htmlFor={`${alanId}-ozel-${i}-degisken`}
                          className="block text-[11px] font-semibold text-[var(--text-secondary)] mb-1"
                        >
                          Değişken Adı (extra_vars key)
                        </label>
                        <TextInput
                          id={`${alanId}-ozel-${i}-degisken`}
                          value={f.name}
                          error={!f.name.trim() || !/^[A-Za-z_]\w*$/.test(f.name.trim() || 'x')}
                          placeholder="ör. target_env"
                          className="font-mono"
                          onChange={(e) => updateCustomField(i, { name: e.target.value })}
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label
                          htmlFor={`${alanId}-ozel-${i}-tip`}
                          className="block text-[11px] font-semibold text-[var(--text-secondary)] mb-1"
                        >
                          Tip
                        </label>
                        <Select
                          id={`${alanId}-ozel-${i}-tip`}
                          value={f.type}
                          onChange={(e) => updateCustomField(i, { type: e.target.value })}
                        >
                          {CUSTOM_FIELD_TYPES.map((t) => (
                            <option key={t.value} value={t.value}>
                              {t.label}
                            </option>
                          ))}
                        </Select>
                      </div>
                      <div className="flex items-end gap-4 pb-1.5">
                        <label className="flex items-center gap-1.5 text-xs text-[var(--text-secondary)] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={f.required}
                            onChange={(e) => updateCustomField(i, { required: e.target.checked })}
                          />
                          <span>Zorunlu</span>
                        </label>
                        <label className="flex items-center gap-1.5 text-xs text-[var(--text-secondary)] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={f.hidden}
                            onChange={(e) => updateCustomField(i, { hidden: e.target.checked })}
                          />
                          <span>Kullanıcıdan gizle</span>
                        </label>
                      </div>
                    </div>

                    {kodlaBagliAdlar.has(f.name.trim()) && (
                      <p
                        className="text-xs text-[var(--text-secondary)]"
                        data-testid="kodla-bagli-tasarimci-alani"
                      >
                        Bu alan kodla bağlı: işlem rate limit değiştirme ya da okuma seçildiğinde
                        gösterilir ve o zaman zorunludur; API Generator envanterindeki API
                        konfigürasyonlarından seçilir (serbest metin girilemez). Buradaki seçenek
                        kaynağı ve koşullu gösterim ayarları bu alan için kullanılmaz.
                      </p>
                    )}

                    {!kodlaBagliAdlar.has(f.name.trim()) &&
                      SOURCE_BINDABLE_CUSTOM.has(f.type) &&
                      choiceSources.length > 0 && (
                        <ChoicesSourceEditor
                          value={f.choicesSource}
                          sources={choiceSources}
                          fieldNames={customFields.map((x) => x.name.trim())}
                          selfName={f.name.trim()}
                          onChange={(v) => updateCustomField(i, { choicesSource: v })}
                        />
                      )}

                    {isChoiceType && !f.choicesSource?.source && (
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between">
                          {/* Satir listesinin basligi (tek bir alana bagli degil): etiket ogesi degil.
                              cursor-default etiketin tarayici varsayilani, gorunum ayni kalir. */}
                          <span className="text-[11px] font-semibold text-[var(--text-secondary)] cursor-default">
                            Seçenekler — değer (extra_vars'a giden) + görünen ad
                          </span>
                          <button
                            onClick={() => addChoice(i)}
                            className="flex items-center gap-0.5 text-[11px] font-medium text-[var(--accent)] hover:underline"
                          >
                            <PlusIcon className="w-3 h-3" /> Seçenek Ekle
                          </button>
                        </div>
                        {f.choices.length === 0 && (
                          <p className="text-[11px] text-[var(--text-muted)]">Henüz seçenek yok.</p>
                        )}
                        {f.choices.map((c, ci) => (
                          <div key={ci} className="flex items-center gap-1.5">
                            <TextInput
                              value={c}
                              placeholder="değer"
                              className="font-mono text-xs"
                              onChange={(e) => updateChoiceValue(i, ci, e.target.value)}
                            />
                            <TextInput
                              value={f.choiceLabels?.[c] ?? ''}
                              placeholder="görünen ad (opsiyonel)"
                              onChange={(e) => updateChoiceLabel(i, ci, e.target.value)}
                            />
                            <button
                              onClick={() => removeChoice(i, ci)}
                              className="text-red-400 hover:text-red-600 flex-shrink-0"
                              title="Seçeneği kaldır"
                            >
                              <TrashIcon className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}

                    <div>
                      <label className="block text-[11px] font-semibold text-[var(--text-secondary)] mb-1">
                        {f.hidden
                          ? 'Varsayılan Değer (zorunlu — kullanıcı görmeyecek)'
                          : 'Varsayılan Değer (opsiyonel)'}
                      </label>
                      <TextInput
                        type={f.type === 'password' ? 'password' : 'text'}
                        error={f.hidden && !f.defaultValue.trim()}
                        value={f.defaultValue}
                        onChange={(e) => updateCustomField(i, { defaultValue: e.target.value })}
                        autoComplete="off"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor={`${alanId}-ozel-${i}-aciklama`}
                        className="block text-[11px] font-semibold text-[var(--text-secondary)] mb-1"
                      >
                        Açıklama (opsiyonel)
                      </label>
                      {/* ÇOK SATIRLI: tek satırlık <input> iken alt alta örnek yazmak
                              mümkün değildi (Enter formu gönderiyordu). Satır sonları
                              olduğu gibi saklanır ve kullanıcıya Field'ın hint'inde
                              `whitespace-pre-line` ile aynen gösterilir. */}
                      <Textarea
                        id={`${alanId}-ozel-${i}-aciklama`}
                        rows={3}
                        value={f.description}
                        onChange={(e) => updateCustomField(i, { description: e.target.value })}
                        placeholder={
                          'Kullanıcıya gösterilecek ipucu. Alt alta örnek yazabilirsiniz:\nörn. /siparis/durum/v0\nörn. ORN.ABC.REST.SIPARIS_DURUM_V0'
                        }
                      />
                    </div>

                    {!kodlaBagliAdlar.has(f.name.trim()) && (
                      <div className="border-t border-[var(--border)] pt-2">
                        <label className="flex items-center gap-1.5 text-xs text-[var(--text-secondary)] cursor-pointer mb-1.5">
                          <input
                            type="checkbox"
                            checked={f.dependsOn !== undefined}
                            onChange={(e) =>
                              updateCustomField(i, {
                                dependsOn: e.target.checked
                                  ? {
                                      mode: 'all',
                                      groups: [
                                        {
                                          mode: 'any',
                                          conditions: [
                                            { field: '', equals: '', operator: 'equals' as const }
                                          ]
                                        }
                                      ]
                                    }
                                  : undefined
                              })
                            }
                          />
                          <span>Koşullu göster (başka alan(lar)ın değerine bağlı)</span>
                        </label>
                        {f.dependsOn !== undefined && (
                          <div className="space-y-2">
                            {groupsOf(f.dependsOn).length > 1 && (
                              <div className="flex items-center gap-3 pb-1">
                                <span className="text-[11px] font-semibold text-[var(--text-secondary)]">
                                  Gruplar arasi:
                                </span>
                                <label className="flex items-center gap-1.5 text-xs text-[var(--text-secondary)] cursor-pointer">
                                  <input
                                    type="radio"
                                    name={`depends-outer-${i}`}
                                    checked={f.dependsOn.mode === 'all'}
                                    onChange={() =>
                                      updateCustomField(i, {
                                        dependsOn: { ...f.dependsOn!, mode: 'all' }
                                      })
                                    }
                                  />
                                  <span>Tum gruplar (VE)</span>
                                </label>
                                <label className="flex items-center gap-1.5 text-xs text-[var(--text-secondary)] cursor-pointer">
                                  <input
                                    type="radio"
                                    name={`depends-outer-${i}`}
                                    checked={f.dependsOn.mode === 'any'}
                                    onChange={() =>
                                      updateCustomField(i, {
                                        dependsOn: { ...f.dependsOn!, mode: 'any' }
                                      })
                                    }
                                  />
                                  <span>Herhangi bir grup (VEYA)</span>
                                </label>
                              </div>
                            )}

                            {groupsOf(f.dependsOn).map((g, gi) => (
                              <div
                                key={gi}
                                className="rounded-lg border border-[var(--border)] p-2 space-y-2"
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <div className="flex items-center gap-3">
                                    <span className="text-[11px] font-semibold text-[var(--text-secondary)]">
                                      Grup {gi + 1}
                                    </span>
                                    <label className="flex items-center gap-1.5 text-[11px] text-[var(--text-secondary)] cursor-pointer">
                                      <input
                                        type="radio"
                                        name={`depends-mode-${i}-${gi}`}
                                        checked={g.mode === 'any'}
                                        onChange={() => setGroupMode(i, gi, 'any')}
                                      />
                                      <span>Herhangi biri (VEYA)</span>
                                    </label>
                                    <label className="flex items-center gap-1.5 text-[11px] text-[var(--text-secondary)] cursor-pointer">
                                      <input
                                        type="radio"
                                        name={`depends-mode-${i}-${gi}`}
                                        checked={g.mode === 'all'}
                                        onChange={() => setGroupMode(i, gi, 'all')}
                                      />
                                      <span>Hepsi (VE)</span>
                                    </label>
                                  </div>
                                  {groupsOf(f.dependsOn).length > 1 && (
                                    <button
                                      onClick={() => removeGroup(i, gi)}
                                      className="text-red-400 hover:text-red-600 flex-shrink-0"
                                      title="Grubu kaldır"
                                    >
                                      <TrashIcon className="w-3.5 h-3.5" />
                                    </button>
                                  )}
                                </div>

                                {g.conditions.map((c, ci) => {
                                  const operator =
                                    c.operator === 'notEmpty' ? 'notEmpty' : 'equals';
                                  return (
                                    <div
                                      key={ci}
                                      className="grid grid-cols-[1fr_auto_1fr_auto] gap-2 items-center"
                                    >
                                      <Select
                                        value={c.field}
                                        onChange={(e) =>
                                          updateCondition(i, gi, ci, { field: e.target.value })
                                        }
                                      >
                                        <option value="">Alan secin...</option>
                                        {customFields
                                          .filter((_, oi) => oi !== i)
                                          .map((other, oi) => (
                                            <option key={oi} value={other.name}>
                                              {other.label || other.name || `Alan ${oi + 1}`}
                                            </option>
                                          ))}
                                      </Select>
                                      <Select
                                        value={operator}
                                        onChange={(e) =>
                                          updateCondition(i, gi, ci, {
                                            operator:
                                              e.target.value === 'notEmpty' ? 'notEmpty' : 'equals'
                                          })
                                        }
                                      >
                                        <option value="equals">su degere esitse</option>
                                        <option value="notEmpty">
                                          herhangi bir deger secilirse
                                        </option>
                                      </Select>
                                      {operator === 'equals' ? (
                                        <TextInput
                                          value={c.equals}
                                          placeholder="or. deactive"
                                          onChange={(e) =>
                                            updateCondition(i, gi, ci, { equals: e.target.value })
                                          }
                                        />
                                      ) : (
                                        <span className="text-[11px] text-[var(--text-muted)] italic px-1">
                                          bos birakilmadikca
                                        </span>
                                      )}
                                      <button
                                        onClick={() => removeCondition(i, gi, ci)}
                                        className="text-red-400 hover:text-red-600 flex-shrink-0"
                                        title="Koşulu kaldır"
                                      >
                                        <TrashIcon className="w-3.5 h-3.5" />
                                      </button>
                                    </div>
                                  );
                                })}

                                <button
                                  onClick={() => addCondition(i, gi)}
                                  className="flex items-center gap-0.5 text-[11px] font-medium text-[var(--accent)] hover:underline"
                                >
                                  <PlusIcon className="w-3 h-3" /> Kosul Ekle
                                </button>
                              </div>
                            ))}

                            <button
                              onClick={() => addGroup(i)}
                              className="flex items-center gap-0.5 text-[11px] font-medium text-[var(--accent)] hover:underline"
                            >
                              <PlusIcon className="w-3 h-3" /> Grup Ekle
                            </button>

                            <p className="text-[11px] text-[var(--text-secondary)] rounded-md px-2 py-1.5 leading-relaxed border border-dashed border-[var(--border)]">
                              <span className="font-semibold">Su durumda gosterilir: </span>
                              {describeDependsOn(f.dependsOn, customFields)}
                            </p>
                          </div>
                        )}
                        <p className="text-[11px] text-[var(--text-muted)] mt-1">
                          Her grubun kendi bağlacı vardır; gruplar da yukarıdaki "Gruplar arası"
                          bağlacıyla birleşir. Örnek: "ortam X VEYA Y VEYA Z" bir gruba, "operasyon
                          = P" ikinci gruba yazılır ve gruplar arası "VE" seçilir. Koşul sağlanmazsa
                          alan kullanıcıya hiç sorulmaz ve extra_vars'a eklenmez.
                        </p>
                      </div>
                    )}

                    <div className="flex justify-end">
                      <button
                        onClick={() => removeCustomField(i)}
                        className="flex items-center gap-1 text-xs text-red-500 hover:text-red-700"
                      >
                        <TrashIcon className="w-3.5 h-3.5" /> Alanı Kaldır
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}

        {!loading && enabledLaunchOptionKeys.length > 0 && (
          <div className="space-y-2">
            <p className="text-xs font-semibold text-[var(--text-secondary)]">
              AWX'te açık built-in launch seçenekleri
            </p>
            {enabledLaunchOptionKeys.map((key) => {
              const ov = launchOptionOverrides[key] || {};
              return (
                <div key={key} className="border border-[var(--border)] rounded-xl p-3">
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <span className="text-sm font-semibold text-[var(--text-primary)]">
                      {LAUNCH_OPTION_LABELS[key]}
                    </span>
                    <label className="flex items-center gap-2 text-xs text-[var(--text-secondary)] cursor-pointer flex-shrink-0">
                      <span>Kullanıcıya göster</span>
                      <input
                        type="checkbox"
                        checked={!ov.hidden}
                        onChange={(e) => updateLaunchOption(key, { hidden: !e.target.checked })}
                      />
                    </label>
                  </div>
                  <TextInput
                    type="text"
                    placeholder={
                      ov.hidden
                        ? 'Varsayılan değer (zorunlu)'
                        : 'Varsayılan değer (opsiyonel ön-doldurma)'
                    }
                    error={!!ov.hidden && !(ov.default || '').trim()}
                    value={ov.default || ''}
                    onChange={(e) => updateLaunchOption(key, { default: e.target.value })}
                  />
                  <p className="text-xs text-[var(--text-muted)] mt-1">
                    {ov.hidden
                      ? 'Kullanıcı bu seçeneği görmeyecek, launch bu değerle yapılacak.'
                      : 'Kullanıcıya gösterilecek; burada girilen değer yalnızca ön-doldurma, kullanıcı değiştirebilir.'}
                  </p>
                </div>
              );
            })}
          </div>
        )}

        {!loading && (
          <div className="border border-[var(--border)] rounded-xl p-3">
            <div className="flex items-center justify-between gap-2 mb-1">
              <p className="text-xs font-semibold text-[var(--text-secondary)]">
                Çıktı Görünümü (opsiyonel)
              </p>
              <label className="flex items-center gap-2 text-xs text-[var(--text-secondary)] cursor-pointer flex-shrink-0">
                <span>Yalnızca belirli satırları göster</span>
                <input
                  type="checkbox"
                  checked={outputFilter.enabled}
                  onChange={(e) => setOutputFilter((f) => ({ ...f, enabled: e.target.checked }))}
                />
              </label>
            </div>
            <p className="text-xs text-[var(--text-muted)] mb-2">
              Kapalıyken (varsayılan) kullanıcı, çalıştırma ve geçmiş ekranlarında AWX'in ürettiği
              stdout'u <strong>olduğu gibi</strong> görür. Açılırsa yalnızca aşağıdaki metni{' '}
              <strong>içeren</strong> satırlar alt alta gösterilir, geri kalan satırlar ekrandan
              gizlenir — örneğin bir playbook özet satırlarını "——" ile işaretliyorsa, yalnızca o
              özet satırları göstermek için kullanılır. Gösterilen satırların baştaki/sondaki
              boşlukları da otomatik kırpılır (playbook girintisi filtrelenmiş görünümde anlamsız
              kaldığı için). Bu yalnızca <strong>görünümü</strong> değiştirir: AWX'e giden iş ve
              denetim kayıtlarındaki tam çıktı etkilenmez.
            </p>
            {outputFilter.enabled && (
              <TextInput
                type="text"
                placeholder="Aranacak metin (ör. ——)"
                error={invalidOutputFilter}
                value={outputFilter.contains}
                onChange={(e) => setOutputFilter((f) => ({ ...f, contains: e.target.value }))}
              />
            )}
          </div>
        )}

        {!loading && (
          <div className="border border-[var(--border)] rounded-xl p-3">
            <div className="flex items-center justify-between gap-2 mb-1">
              <p className="text-xs font-semibold text-[var(--text-secondary)]">
                Kullanıcı Bilgisi Ekle (opsiyonel)
              </p>
              <label className="flex items-center gap-2 text-xs text-[var(--text-secondary)] cursor-pointer flex-shrink-0">
                <span>Etkin</span>
                <input
                  type="checkbox"
                  checked={injectUserInfo.enabled}
                  onChange={(e) => setInjectUserInfo((s) => ({ ...s, enabled: e.target.checked }))}
                />
              </label>
            </div>
            <p className="text-xs text-[var(--text-muted)] mb-2">
              İşi başlatan kullanıcının oturumdaki e-posta ve kullanıcı adını aşağıdaki anahtarlarla
              extra_vars'a ekler. Kullanıcıya hiçbir zaman gösterilmez ve kullanıcının gönderdiği
              hiçbir değer bu iki anahtarın üzerine yazamaz — sunucu bunu launch'ın EN SON adımında
              oturumdan okuyarak enjekte eder.
            </p>
            {injectUserInfo.enabled && (
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label
                    htmlFor={`${alanId}-eposta`}
                    className="block text-[11px] font-semibold text-[var(--text-secondary)] mb-1"
                  >
                    E-posta anahtarı
                  </label>
                  <TextInput
                    id={`${alanId}-eposta`}
                    className="font-mono text-xs"
                    value={injectUserInfo.emailKey}
                    placeholder="email"
                    onChange={(e) => setInjectUserInfo((s) => ({ ...s, emailKey: e.target.value }))}
                  />
                </div>
                <div>
                  <label
                    htmlFor={`${alanId}-kullanici`}
                    className="block text-[11px] font-semibold text-[var(--text-secondary)] mb-1"
                  >
                    Kullanıcı adı anahtarı
                  </label>
                  <TextInput
                    id={`${alanId}-kullanici`}
                    className="font-mono text-xs"
                    value={injectUserInfo.usernameKey}
                    placeholder="username"
                    onChange={(e) =>
                      setInjectUserInfo((s) => ({ ...s, usernameKey: e.target.value }))
                    }
                  />
                </div>
              </div>
            )}
          </div>
        )}

        {!loading && (
          <div className="border border-[var(--border)] rounded-xl p-3">
            <div className="flex items-center justify-between gap-2 mb-1">
              <p className="text-xs font-semibold text-[var(--text-secondary)]">
                OCO Kontrolü (opsiyonel)
              </p>
              <label className="flex items-center gap-2 text-xs text-[var(--text-secondary)] cursor-pointer flex-shrink-0">
                <span>Etkin</span>
                <input
                  type="checkbox"
                  checked={ocoCheck.enabled}
                  onChange={(e) => setOcoCheck((s) => ({ ...s, enabled: e.target.checked }))}
                />
              </label>
            </div>
            <p className="text-xs text-[var(--text-muted)]">
              Etkinse ve talep <strong>PRODUCTION</strong> ise kullanıcıdan bir OCO numarası
              istenir; OCO'nun planlanan kesinti penceresi sorgulanır. Pencere açıksa iş normal
              akışına devam eder, henüz başlamadıysa kullanıcıya “kesinti saatinde otomatik tetikle”
              ya da “o saatte tekrar gel” seçeneği sunulur, pencere kapandıysa iş başlatılmaz.
            </p>
            <p className="text-[11px] text-[var(--text-muted)] mt-1.5">
              Ortam, extra_vars içindeki <code>env</code> ya da <code>ortam</code> alanından okunur.
              Başlangıç ve bitiş saati aynı verilmişse pencere 2 saattir; farklıysa OCO'daki aralık
              kullanılır.
            </p>

            {/* ORTAM SECIMI — varsayilan "yalnizca production".
                Liste ACILMADIGI surece bugunku davranis aynen surer; acildiginda
                secilen ortamlar gecerli olur. Bos birakmak "hicbir ortam" demektir
                ve bu, listeyi hic acmamaktan FARKLIDIR. */}
            {ocoCheck.enabled && (
              <div className="mt-3 border-t border-[var(--border)] pt-2.5">
                <div className="flex items-center gap-3 mb-1.5">
                  <span className="text-[10px] uppercase tracking-wide text-[var(--text-muted)]">
                    Hangi ortamlarda istensin
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setOcoCheck((s) => ({
                        ...s,
                        environments: s.environments ? null : [...OCO_ENV_CHOICES]
                      }))
                    }
                    className="text-[11px] underline decoration-dotted text-[var(--accent)]"
                  >
                    {ocoCheck.environments ? 'varsayılana dön (yalnızca production)' : 'ortam seç'}
                  </button>
                </div>
                {ocoCheck.environments ? (
                  <>
                    <div className="flex flex-wrap gap-2">
                      {OCO_ENV_CHOICES.map((envName) => {
                        const secili = ocoCheck.environments!.includes(envName);
                        return (
                          <label
                            key={envName}
                            className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs cursor-pointer ${
                              secili ? 'font-semibold' : ''
                            }`}
                            style={{
                              borderColor: secili ? 'var(--accent)' : 'var(--border-subtle)',
                              background: secili ? 'var(--bg-elevated)' : 'var(--bg-surface)'
                            }}
                          >
                            <input
                              type="checkbox"
                              checked={secili}
                              onChange={() =>
                                setOcoCheck((s) => ({
                                  ...s,
                                  environments: (s.environments || []).includes(envName)
                                    ? s.environments!.filter((x) => x !== envName)
                                    : [...(s.environments || []), envName]
                                }))
                              }
                            />
                            {envName}
                          </label>
                        );
                      })}
                    </div>
                    {!ocoCheck.environments.length && (
                      <p role="alert" className="mt-1.5 text-[11px] text-red-600">
                        Hiçbir ortam seçili değil — OCO <strong>hiçbir yerde</strong> istenmez.
                        Production dahil.
                      </p>
                    )}
                    {ocoCheck.environments.length > 0 &&
                      !ocoCheck.environments.some((e) =>
                        ['prod', 'production'].includes(e.toLowerCase())
                      ) && (
                        <p role="alert" className="mt-1.5 text-[11px] text-red-600">
                          Listede <strong>production yok</strong> — prod değişikliklerinde OCO
                          istenmeyecek.
                        </p>
                      )}
                  </>
                ) : (
                  <p className="text-[11px] text-[var(--text-muted)]">
                    Yalnızca <code>prod</code> / <code>production</code> talepleri. Diğer ortamlar
                    bu kontrolden hiç etkilenmez.
                  </p>
                )}
              </div>
            )}
          </div>
        )}

        {!loading && (
          <div className="border border-[var(--border)] rounded-xl p-3">
            <div className="flex items-center justify-between gap-2 mb-1">
              <p className="text-xs font-semibold text-[var(--text-secondary)]">
                Smart Onayı Gerekli (opsiyonel)
              </p>
              <label className="flex items-center gap-2 text-xs text-[var(--text-secondary)] cursor-pointer flex-shrink-0">
                <span>Etkin</span>
                <input
                  type="checkbox"
                  checked={smartApproval.enabled}
                  onChange={(e) => setSmartApproval((s) => ({ ...s, enabled: e.target.checked }))}
                />
              </label>
            </div>
            <p className="text-xs text-[var(--text-muted)] mb-2">
              Etkinse bu servis çalıştırıldığında AWX job'ı hemen tetiklenmez — önce Smart'ta bu
              Flow Key ile bir talep açılır. Kullanıcı talep onaylanana kadar "onay bekleniyor"
              ekranını görür; talep reddedilirse iş hiç başlatılmaz.
            </p>
            {smartApproval.enabled && (
              <div>
                <label
                  htmlFor={`${alanId}-flow`}
                  className="block text-[11px] font-semibold text-[var(--text-secondary)] mb-1"
                >
                  Smart Flow Key
                </label>
                <div className="flex items-center gap-2">
                  <TextInput
                    id={`${alanId}-flow`}
                    className="font-mono text-xs flex-1"
                    error={invalidSmartApproval}
                    value={smartApproval.flowKey}
                    placeholder="ör. VIRTUAL_SERVER_TICKET_FLOW"
                    disabled={smartMetaLoading}
                    onChange={(e) => {
                      setSmartApproval((s) => ({ ...s, flowKey: e.target.value }));
                      setSmartMetaFields(null); // onceki akisin alanlari bu akisin sablonuna yazilmasin
                    }}
                  />
                  <button
                    type="button"
                    disabled={!smartApproval.flowKey.trim() || smartMetaLoading}
                    onClick={fetchSmartMetadata}
                    className="text-xs px-2 py-1.5 rounded-lg border border-[var(--border)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-50 flex-shrink-0"
                    title="Smart'ın bu flow için beklediği metadata alanlarını sorgula"
                  >
                    {smartMetaLoading ? 'Sorgulanıyor…' : 'Alanları Getir'}
                  </button>
                </div>

                <label
                  htmlFor={`${alanId}-integration`}
                  className="block text-[11px] font-semibold text-[var(--text-secondary)] mt-3 mb-1"
                >
                  Integration Key (opsiyonel)
                </label>
                <TextInput
                  id={`${alanId}-integration`}
                  className="font-mono text-xs"
                  type="password"
                  value={smartApproval.integrationKey}
                  placeholder="Boşsa sistem geneli varsayılan (Admin › Sistem › Smart) kullanılır"
                  onChange={(e) =>
                    setSmartApproval((s) => ({ ...s, integrationKey: e.target.value }))
                  }
                />
                <p className="text-[11px] text-[var(--text-muted)] mt-1">
                  Smart Designer'da her flow ayrı bir "Integration Information" anahtarıyla
                  (rff-request-token) yayınlanmış olabilir. Bu servisin flow'u sistem geneli
                  anahtardan FARKLIYSA burayı doldurun — boş bırakılırsa mevcut davranış (tek, genel
                  anahtar) aynen sürer.
                </p>
                <p className="text-[11px] text-[var(--text-muted)] mt-1">
                  Talep açma şu an sabit <code className="font-mono">application</code>
                  <span>/</span>
                  <code className="font-mono">requestedBy</code> metadata'sı gönderir. "400 Invalid
                  Request" alırsanız aşağıdaki listeyle flow'un GERÇEKTEN beklediği alanları
                  karşılaştırın.
                </p>
                {smartMetaErr && <p className="text-[11px] text-red-500 mt-1">{smartMetaErr}</p>}
                {smartMetaFields && (
                  <div className="mt-2 border border-[var(--border)] rounded-lg overflow-x-auto">
                    <SmartFieldsTable fields={smartMetaFields} />
                  </div>
                )}
                <div className="flex items-center justify-between gap-2 mt-3 mb-1">
                  <label
                    htmlFor={`${alanId}-metadata`}
                    className="block text-[11px] font-semibold text-[var(--text-secondary)]"
                  >
                    Metadata Eşlemesi
                  </label>
                  <button
                    type="button"
                    disabled={!smartMetaFields || smartMetaFields.length === 0}
                    onClick={applyMetadataTemplate}
                    className="text-[11px] px-2 py-1 rounded-lg border border-[var(--border)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-50 flex-shrink-0"
                    title="Yukarıdaki alan listesinden genel bir taslak oluştur (serbest metin alanları doldurulur, Smart-tanımlı seçenek gerektiren alanlar yorum satırı olarak bırakılır)"
                  >
                    Otomatik Doldur
                  </button>
                </div>
                <p className="text-[11px] text-[var(--text-muted)] mb-1">
                  Her satıra bir tane, <code className="font-mono">ElementName: değer</code>{' '}
                  (yukarıdaki tablonun İLK sütunu — ComponentType TEKİL değil, aynı tipten birden
                  çok alan olabilir, bu yüzden eşleme ElementName'e göre yapılır). Değer,{' '}
                  <strong>nunjucks</strong> ile render edilir — Ansible'daki Jinja2 ile neredeyse
                  aynı sözdizimi: <code className="font-mono">{'{{username}}'}</code>,{' '}
                  <code className="font-mono">{'{{email}}'}</code>,{' '}
                  <code className="font-mono">{'{{templateName}}'}</code> (talebi açan
                  kişiye/servise göre sabit) ve{' '}
                  <code className="font-mono">{'{{extraVars.ALAN_ADI}}'}</code> (kullanıcının o
                  launch'ta survey'e girdiği/seçtiği GERÇEK değer —{' '}
                  <code className="font-mono">ALAN_ADI</code> survey'deki değişken adıyla birebir
                  aynı olmalı) kullanılabilir.
                </p>
                {smartBaglami && (
                  <div className="mb-1 rounded-lg border border-[var(--border)] bg-[var(--bg-inset)] p-2 text-[11px] text-[var(--text-secondary)]">
                    <p className="mb-1">
                      <strong>Bu modüle özel değişkenler</strong> — işlemin ne olduğunu taşır. Örnek
                      değerler aşağıda; "Önizle" bunlarla render eder.
                    </p>
                    <ul className="grid gap-x-4 gap-y-0.5 sm:grid-cols-2">
                      {Object.entries(smartBaglami.degerler).map(([k, v]) => (
                        <li key={k} className="flex min-w-0 items-baseline gap-1.5">
                          <code className="font-mono flex-shrink-0">{`{{${smartBaglami.ad}.${k}}}`}</code>
                          <span className="truncate text-[var(--text-muted)]" title={String(v)}>
                            {String(v)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                <p className="text-[11px] text-[var(--text-muted)] mb-1">
                  <strong>Koşul gerekiyorsa</strong> (örn. ortam Production ise farklı bir
                  metin/zorunlu alan) tek satırda{' '}
                  <code className="font-mono">
                    {'{% if extraVars.env == "Production" %}...{% else %}...{% endif %}'}
                  </code>{' '}
                  yazabilirsiniz — değer birden fazla satıra bölünemez, tüm koşul TEK satırda
                  kalmalı. Koşulda kullanılan bir değişken tanımsızsa (o dal hiç çalışmadıysa) sorun
                  olmaz; ama render sırasında GERÇEKTEN kullanılan bir değişken boşsa (örn.
                  Production dalına girildi ama <code className="font-mono">extraVars.oco</code> hiç
                  gönderilmemiş){' '}
                  <strong>launch net bir hatayla durur, Smart talebi hiç açılmaz</strong> — yanlış
                  yapılandırılmış bir talebin sessizce açılmasındansa önce durup söylemek tercih
                  edildi.
                </p>
                <p className="text-[11px] text-[var(--text-muted)] mb-1">
                  <code className="font-mono">#</code> ile başlayan satırlar YOK SAYILIR — "Otomatik
                  Doldur" gerçek bir değer TAHMİN EDEMEDİĞİ satırları (aşağıya bakın) bilerek yorum
                  satırı bırakır, siz gerçek değeri yazıp <code className="font-mono">#</code>'i
                  silmeden gönderilmez.{' '}
                  <strong>PARAMETER_DROPDOWN / CONFIGURATION_SELECT_CMS</strong>{' '}
                  <span>
                    tipindeki alanlar muhtemelen Smart'ta önceden tanımlı bir seçenek/kayıt adı
                    bekler, serbest metin kabul etmeyebilir. Boş bırakılırsa eski sabit (
                  </span>
                  <code className="font-mono">application</code>
                  <span>/</span>
                  <code className="font-mono">requestedBy</code>) gövde gönderilir.{' '}
                  <strong>Çok satırlı değer:</strong> <code className="font-mono">ALAN: |</code>{' '}
                  yazıp altına satırları <b>girintili</b> yazın (YAML blok); koşullu satırlar boş
                  kalınca ardışık boş satırlar tek satıra iner. Satır içinde{' '}
                  <code className="font-mono">\n</code> da satır sonu sayılır.
                </p>
                <Textarea
                  id={`${alanId}-metadata`}
                  rows={8}
                  className="text-xs font-mono"
                  value={smartApproval.metadataFields}
                  placeholder={
                    'KONU: {{templateName}} - Portal talebi\nINFO: {% if extraVars.env == "Production" %}{{extraVars.oco}} numaralı OCO ile{% else %}(OCO gerekmez){% endif %} {{extraVars.op_selection}} rica ederim.'
                  }
                  onChange={(e) =>
                    setSmartApproval((s) => ({ ...s, metadataFields: e.target.value }))
                  }
                />
                {/* ONIZLEME: eslemeyi ornek degerlerle render et, Smart'a TAM OLARAK ne gidecegini gor */}
                <div className="mt-2 rounded-lg border border-[var(--border)] p-2 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-[var(--text-secondary)]">
                      Önizleme — örnek survey değerleri (satır başına{' '}
                      <code className="font-mono">alan: değer</code>)
                    </span>
                    <button
                      type="button"
                      onClick={runPreview}
                      disabled={previewBusy || !smartApproval.metadataFields.trim()}
                      className="text-[11px] px-2 py-1 rounded-lg border border-[var(--border)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-50"
                    >
                      {previewBusy ? 'Render ediliyor…' : 'Önizle'}
                    </button>
                  </div>
                  <Textarea
                    rows={3}
                    className="text-xs font-mono"
                    value={previewVars}
                    onChange={(e) => setPreviewVars(e.target.value)}
                  />
                  {previewErr && <p className="text-[11px] text-red-500">{previewErr}</p>}
                  {previewOut && (
                    <div className="text-[11px] font-mono rounded bg-[var(--bg-elevated)] p-2 space-y-1">
                      {Object.entries(previewOut).map(([k, v]) => (
                        <div key={k}>
                          <span className="font-semibold">{k}</span>:{' '}
                          <span className="whitespace-pre-wrap">
                            {v === '' ? <i className="text-[var(--text-muted)]">(boş)</i> : v}
                          </span>
                        </div>
                      ))}
                      {Object.keys(previewOut).length === 0 && (
                        <i className="text-[var(--text-muted)]">
                          hiç alan yok (hepsi # ile yorumda?)
                        </i>
                      )}
                    </div>
                  )}
                  <p className="text-[10px] text-[var(--text-muted)]">
                    Gösterilen anahtar/değerler Smart'a birebir bu şekilde gider;{' '}
                    <code className="font-mono">#</code> ile yorumlanmış satırlar burada da
                    görünmez.
                  </p>
                </div>
              </div>
            )}

            {smartApproval.enabled && (
              <div className="mt-3 pt-3 border-t border-[var(--border)]">
                <label
                  htmlFor={`${alanId}-atla`}
                  className="block text-[11px] font-semibold text-[var(--text-secondary)] mb-1"
                >
                  Onay hangi durumlarda İSTENMESİN? (opsiyonel)
                </label>
                <Textarea
                  id={`${alanId}-atla`}
                  rows={3}
                  className="font-mono text-xs"
                  value={smartApproval.skipWhen}
                  placeholder={'op_selection: read\naction: read, list'}
                  onChange={(e) => setSmartApproval((s) => ({ ...s, skipWhen: e.target.value }))}
                />
                <p className="text-[11px] text-[var(--text-muted)] mt-1.5 leading-relaxed">
                  Her satır bir kural: <code>alan: değer</code>. Aynı satırda virgülle birden fazla
                  değer yazılabilir. Satırlar arasında <b>VEYA</b> — herhangi biri tutarsa o talep
                  için Smart kaydı <b>açılmaz</b>, iş doğrudan çalışır. Alan adı ve değer
                  büyük/küçük harf duyarsızdır.
                </p>
                <p className="text-[11px] text-[var(--text-muted)] mt-1 leading-relaxed">
                  Bu bir <b>istisna listesi</b>, izin listesi değil: boş bırakılırsa onay her
                  talepte istenir. Kuraldaki bir yazım hatası ya da talepte olmayan bir alan, olsa
                  olsa <b>gereksiz bir onay</b> isteğine yol açar — işi onaysız geçirmez.
                </p>
              </div>
            )}
          </div>
        )}

        {!loading && (
          <div className="border border-[var(--border)] rounded-xl p-3">
            <div className="flex items-center gap-1.5 mb-1">
              <p className="text-xs font-semibold text-[var(--text-secondary)]">
                Ek Değişkenler (opsiyonel)
              </p>
              {askVariables && (
                <span title="Bu template AWX'te 'Prompt on Launch → Variables' bayrağını açık tutuyor.">
                  <InformationCircleIcon className="w-3.5 h-3.5 text-blue-400" />
                </span>
              )}
            </div>
            <p className="text-xs text-[var(--text-muted)] mb-2">
              Survey'de karşılığı olmayan ek anahtar:değer çiftleri — her satıra bir tane
              ("host_group: web"). Kullanıcıya ASLA gösterilmez, her launch'a otomatik eklenir.
            </p>
            <Textarea
              rows={3}
              className="text-xs font-mono"
              placeholder={'anahtar: değer\nbaska_anahtar: baska_deger'}
              value={rawExtraVars}
              onChange={(e) => setRawExtraVars(e.target.value)}
            />
          </div>
        )}
      </div>
    </Modal>
  );
}
